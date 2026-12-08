"""
tests/test_backup_db.py
-----------------------
The database backup: a lossless round trip, the newest 8 kept, nothing pruned by an empty
export, restore only into a new empty database, and an alert when a backup fails.
MongoDB and the bucket are in-memory stand-ins: no network calls.
"""

from datetime import datetime

import pytest
from bson import ObjectId

from scripts import backup_db


class FakeCollection(list):
    def find(self):
        return iter(self)

    def insert_many(self, docs, ordered=True):
        self.extend(docs)

    def estimated_document_count(self):
        return len(self)


class FakeDatabase(dict):
    def __missing__(self, name):
        self[name] = FakeCollection()
        return self[name]

    def list_collection_names(self):
        return list(self)


class FakeClient(dict):
    def __missing__(self, name):
        self[name] = FakeDatabase()
        return self[name]

    def close(self):
        pass


class FakeBucket(dict):
    def save(self, key, data, content_type=""):
        self[key] = data

    def read(self, key):
        return self[key]

    def delete(self, key):
        del self[key]

    def list_keys(self, prefix):
        return [{"key": k, "size": len(v)} for k, v in self.items() if k.startswith(prefix)]


CASE = {"_id": ObjectId(), "title": "Warehouse fire", "created_at": datetime(2026, 11, 2, 9, 30),  # pymongo returns naive UTC
        "scores": [0.25, 3], "blob": b"\x00\x01"}


@pytest.fixture
def world(monkeypatch):
    for name in ("MONGODB_DATABASE", "BREVO_API_KEY", "ALERT_EMAIL", "GITHUB_REPOSITORY", "GITHUB_RUN_ID"):
        monkeypatch.setenv(name, "")
    client, store, sent = FakeClient(), FakeBucket(), []
    client["verito"]["investigations"].append(CASE)
    client["verito"]["llm_cache"].append({"_id": 1, "answer": "cached"})
    monkeypatch.setattr(backup_db, "connect", lambda: client)
    monkeypatch.setattr(backup_db, "bucket", lambda: store)
    monkeypatch.setattr(backup_db, "load_local_env", lambda: None)
    monkeypatch.setattr(backup_db, "send_email", lambda subject, text: sent.append((subject, text)) or "sent")
    return client, store, sent


def test_backup_round_trip_keeps_every_type_and_skips_caches(world):
    client, store, _ = world
    assert backup_db.main([]) == 0
    (key,) = store
    assert key.startswith("backups/mongodb/verito-") and key.endswith(".jsonl.gz")

    assert backup_db.main(["restore", key, "--into", "verito_restored", "--yes"]) == 0
    restored = client["verito_restored"]
    assert list(restored) == ["investigations"]                    # llm_cache left out
    assert restored["investigations"] == [CASE]                    # ObjectId, datetime, bytes intact


def test_only_the_newest_eight_are_kept(world):
    _, store, _ = world
    for day in range(1, 11):
        store[f"backups/mongodb/verito-202610{day:02d}T000000Z.jsonl.gz"] = b"old"
    store["usr_1/inv_2/evidence.pdf"] = b"evidence"
    assert backup_db.main([]) == 0
    kept = sorted(k for k in store if k.startswith("backups/"))
    assert len(kept) == 8 and kept[0] == "backups/mongodb/verito-20261004T000000Z.jsonl.gz"
    assert "usr_1/inv_2/evidence.pdf" in store                     # other files are never touched


def test_an_empty_export_saves_nothing_and_keeps_old_backups(world):
    client, store, sent = world
    client["verito"]["investigations"].clear()
    store["backups/mongodb/verito-20261001T000000Z.jsonl.gz"] = b"old"
    assert backup_db.main([]) == 1
    assert list(store) == ["backups/mongodb/verito-20261001T000000Z.jsonl.gz"]
    (subject, text), = sent
    assert subject == "Verito monitor: database backup failed" and "is empty" in text


def test_missing_settings_fail_with_an_alert(monkeypatch, world):
    _, _, sent = world
    monkeypatch.setattr(backup_db, "bucket", lambda: (_ for _ in ()).throw(LookupError("S3_BUCKET not set")))
    assert backup_db.main([]) == 1
    assert "S3_BUCKET not set" in sent[0][1]


@pytest.mark.parametrize("args, reason", [
    (["--into", "verito", "--yes"], "live database"),
    (["--into", "verito_copy"], "--yes"),
])
def test_restore_guards(world, capsys, args, reason):
    _, store, _ = world
    backup_db.main([])
    assert backup_db.main(["restore", next(iter(store)), *args]) == 1
    assert reason in capsys.readouterr().out


def test_restore_refuses_a_database_with_data(world, capsys):
    client, store, _ = world
    backup_db.main([])
    client["verito_copy"]["users"].append({"_id": 1})
    assert backup_db.main(["restore", next(iter(store)), "--into", "verito_copy", "--yes"]) == 1
    assert "already has data" in capsys.readouterr().out
    assert client["verito_copy"]["users"] == [{"_id": 1}]


def test_restore_only_reads_backup_keys(world, capsys):
    assert backup_db.main(["restore", "usr_1/inv_2/evidence.pdf", "--into", "x", "--yes"]) == 1
    assert "not a backup key" in capsys.readouterr().out


def test_list_shows_newest_first(world, capsys):
    _, store, _ = world
    store["backups/mongodb/verito-20261001T000000Z.jsonl.gz"] = b"a"
    store["backups/mongodb/verito-20261008T000000Z.jsonl.gz"] = b"b"
    assert backup_db.main(["list"]) == 0
    lines = capsys.readouterr().out.splitlines()
    assert lines[0].startswith("backups/mongodb/verito-20261008")
