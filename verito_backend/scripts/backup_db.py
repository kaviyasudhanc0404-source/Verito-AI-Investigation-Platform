"""
scripts/backup_db.py
--------------------
Backs up the MongoDB database into the private storage bucket. Run weekly by GitHub Actions
(.github/workflows/backup.yml):

    python -m scripts.backup_db                                     # back up now, keep the newest 8
    python -m scripts.backup_db list                                # the stored backups
    python -m scripts.backup_db restore <key> --into <database> --yes

A backup is one gzip file of Extended JSON lines, {"c": collection, "d": document}, so every
value type (ObjectId, dates, binary) comes back exactly. Caches and short-lived counters
(llm_cache, usage_events) are left out. Backups live under backups/mongodb/ in the bucket and
are deleted with all their stored versions, so B2 does not keep paying for old copies.

Restore never touches the live database: it only fills a new, empty one. Check it, then point
the app at it with MONGODB_DATABASE; the app recreates its indexes when it starts.

Settings (GitHub repository secrets; for a local run they are read from verito_backend/.env):
  MONGODB_URI, MONGODB_DATABASE (default "verito")
  S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY   the app's bucket
  BREVO_API_KEY, ALERT_EMAIL      a failed scheduled backup is emailed (see scripts/notify.py)
"""

from __future__ import annotations

import argparse
import gzip
import io
import sys
from datetime import datetime, timezone

from scripts.notify import TIMEOUT, env, load_local_env, run_log_link, send_email

PREFIX = "backups/mongodb/"
KEEP = 8                                    # weekly backups → about two months
SKIP = {"llm_cache", "usage_events"}        # rebuilt on demand / expire within two days
BATCH = 500                                 # documents per insert when restoring


# ── Connections ──────────────────────────────────────────────────────────────

def database_name() -> str:
    return env("MONGODB_DATABASE") or "verito"


def connect():
    uri = env("MONGODB_URI")
    if not uri:
        raise LookupError("MONGODB_URI not set")
    from pymongo import MongoClient

    return MongoClient(uri, serverSelectionTimeoutMS=TIMEOUT * 1000, appname="verito-backup")


def bucket():
    """The app's own S3 storage class, so deletes remove every stored version."""
    names = ("S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY")
    missing = [name for name in names if not env(name)]
    if missing:
        raise LookupError(", ".join(missing) + " not set")
    from app.services.storage import S3Storage

    return S3Storage(*(env(name) for name in ("S3_ENDPOINT", "S3_REGION", "S3_BUCKET",
                                              "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY")))


# ── Export and import ────────────────────────────────────────────────────────

def export(db) -> tuple[bytes, dict[str, int]]:
    """Every kept collection as gzip Extended JSON lines; returns (data, documents per collection)."""
    from bson import json_util

    buffer, counts = io.BytesIO(), {}
    with gzip.GzipFile(fileobj=buffer, mode="wb") as out:
        for name in sorted(db.list_collection_names()):
            if name in SKIP or name.startswith("system."):
                continue
            counts[name] = 0
            for doc in db[name].find():
                line = json_util.dumps({"c": name, "d": doc}, json_options=json_util.CANONICAL_JSON_OPTIONS)
                out.write(line.encode() + b"\n")
                counts[name] += 1
    return buffer.getvalue(), counts


def import_into(db, data: bytes) -> dict[str, int]:
    """Insert a backup's documents into db; returns documents per collection."""
    from bson import json_util

    counts: dict[str, int] = {}
    pending: dict[str, list] = {}

    def flush(name: str) -> None:
        if pending.get(name):
            db[name].insert_many(pending[name], ordered=False)
            counts[name] = counts.get(name, 0) + len(pending[name])
            pending[name] = []

    for line in gzip.decompress(data).splitlines():
        if line.strip():
            row = json_util.loads(line)
            pending.setdefault(row["c"], []).append(row["d"])
            if len(pending[row["c"]]) >= BATCH:
                flush(row["c"])
    for name in list(pending):
        flush(name)
    return counts


# ── Backups in the bucket ────────────────────────────────────────────────────

def stored_backups(store) -> list[dict]:
    """Newest first (keys carry a UTC timestamp, so name order is time order)."""
    return sorted(store.list_keys(PREFIX), key=lambda item: item["key"], reverse=True)


def back_up() -> str:
    store = bucket()                                # settings are checked before any data is read
    client = connect()
    try:
        data, counts = export(client[database_name()])
    finally:
        client.close()
    total = sum(counts.values())
    if not total:                                   # a wrong database name must not push out real backups
        raise RuntimeError(f'database "{database_name()}" is empty: nothing saved, older backups kept')

    key = f"{PREFIX}{database_name()}-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}.jsonl.gz"
    store.save(key, data, "application/gzip")
    old = stored_backups(store)[KEEP:]
    for item in old:
        store.delete(item["key"])
    return (f"saved {key} — {total} documents in {len(counts)} collections, {len(data) / 1e6:.2f} MB; "
            f"removed {len(old)} older backup(s)")


def restore(key: str, into: str, confirmed: bool) -> str:
    if not key.startswith(PREFIX):
        raise ValueError(f"not a backup key (they start with {PREFIX}); see: python -m scripts.backup_db list")
    if into == database_name():
        raise ValueError(f'refusing to restore into the live database "{into}": choose a new name')
    if not confirmed:
        raise ValueError(f'this will fill the empty database "{into}" from {key}; add --yes to go ahead')
    client = connect()
    try:
        db = client[into]
        if any(db[name].estimated_document_count() for name in db.list_collection_names()):
            raise ValueError(f'database "{into}" already has data: restore only into an empty one')
        counts = import_into(db, bucket().read(key))
    finally:
        client.close()
    return f'restored {sum(counts.values())} documents in {len(counts)} collections into "{into}"'


# ── Main ─────────────────────────────────────────────────────────────────────

def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="python -m scripts.backup_db",
                                     description="Back up the MongoDB database into the storage bucket.")
    commands = parser.add_subparsers(dest="command")
    commands.add_parser("list", help="show the stored backups")
    restore_args = commands.add_parser("restore", help="restore a backup into a new, empty database")
    restore_args.add_argument("key", help="a key from the list command")
    restore_args.add_argument("--into", required=True, help="the new database's name")
    restore_args.add_argument("--yes", action="store_true", help="confirm")
    args = parser.parse_args(argv)
    load_local_env()

    if args.command == "list":
        try:
            for item in stored_backups(bucket()):
                print(f"{item['key']}  {item['size'] / 1e6:.2f} MB")
            return 0
        except LookupError as exc:
            print("Could not list backups:", exc)
            return 1
    if args.command == "restore":
        try:
            print("Restore:", restore(args.key, args.into, args.yes))
            return 0
        except (LookupError, ValueError) as exc:
            print("Restore stopped:", exc)
            return 1

    try:
        print("Backup:", back_up())
        return 0
    except Exception as exc:                        # messages carry no credentials
        problem = str(exc) or type(exc).__name__
        print("Backup failed:", problem)
        text = "\n".join(filter(None, [f"The weekly database backup failed: {problem}",
                                       "Older backups are untouched.", run_log_link()]))
        try:
            print("Alert email:", send_email("Verito monitor: database backup failed", text))
        except RuntimeError as mail_exc:
            print("Alert email failed:", mail_exc)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
