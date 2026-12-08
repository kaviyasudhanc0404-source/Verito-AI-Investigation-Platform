"""
scripts/check_storage.py
------------------------
Check the configured evidence storage end to end: write, read back and delete a small file.

    cd verito_backend
    python -m scripts.check_storage

Prints which backend is active (local / s3) and whether the bucket accepts this key.
"""

import sys
import uuid

from app.core.config import get_settings
from app.services.storage import get_storage


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    settings = get_settings()
    storage = get_storage()
    print(f"STORAGE_BACKEND={settings.storage_backend} → using: {storage.name}")
    if storage.name == "s3":
        print(f"bucket: {settings.s3_bucket}  endpoint: {settings.s3_endpoint}")
    elif settings.storage_backend.lower() == "s3":
        print("✗ S3 is selected but not fully configured (see the warning above) — set S3_BUCKET and the keys.")
        raise SystemExit(1)
    key = f"healthcheck/{uuid.uuid4().hex}.txt"
    try:
        storage.save(key, b"verito ok", "text/plain")
        assert storage.read(key) == b"verito ok"
        storage.delete(key)
        left = storage.versions(key) if storage.name == "s3" else 0
    except Exception as exc:  # noqa: BLE001 — report any provider error plainly
        print(f"✗ storage check failed: {exc}")
        raise SystemExit(1)
    if left:
        print(f"✗ the file was hidden, not removed ({left} stored version(s) remain) — the key needs deleteFiles.")
        raise SystemExit(1)
    print("✅ storage is working (write, read, permanent delete)")


if __name__ == "__main__":
    main()
