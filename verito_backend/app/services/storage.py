"""
services/storage.py
-------------------
Where original evidence files live.

  LocalStorage — files under UPLOAD_DIR (development; a cloud server's disk is temporary)
  S3Storage    — any S3-compatible bucket: Backblaze B2, Cloudflare R2, AWS S3

Both expose the same small interface, keyed by a storage key such as
"usr_1/inv_2/3f9c….pdf". Evidence documents store that key; nothing else in the
app knows which backend is in use. The client's filename is never part of a key,
so an upload can never escape its folder or overwrite another upload.
"""

from __future__ import annotations

import logging
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class Storage(Protocol):
    name: str

    def save(self, key: str, data: bytes, content_type: str = "") -> None: ...
    def read(self, key: str) -> bytes: ...
    def delete(self, key: str) -> None: ...
    def delete_prefix(self, prefix: str) -> None: ...
    def download_url(self, key: str, filename: str, seconds: int = 300) -> str | None: ...


def new_key(user_id: str, investigation_id: str, filename: str) -> str:
    return f"{user_id}/{investigation_id}/{uuid.uuid4().hex}{Path(filename).suffix.lower()}"


class LocalStorage:
    name = "local"

    def __init__(self, root: str) -> None:
        self.root = Path(root).resolve()

    def _path(self, key: str) -> Path:
        path = (self.root / key).resolve()
        if self.root not in path.parents:
            raise ValueError("storage key escapes the upload folder")
        return path

    def save(self, key: str, data: bytes, content_type: str = "") -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def read(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)

    def delete_prefix(self, prefix: str) -> None:
        folder = self._path(prefix.rstrip("/"))
        if folder.is_dir():
            for path in sorted(folder.rglob("*"), reverse=True):
                path.unlink() if path.is_file() else path.rmdir()
            folder.rmdir()

    def download_url(self, key: str, filename: str, seconds: int = 300) -> str | None:
        return None                     # served by the API instead


class S3Storage:
    name = "s3"

    def __init__(self, endpoint: str, region: str, bucket: str, key_id: str, secret: str) -> None:
        import boto3
        from botocore.config import Config

        self.bucket = bucket
        self.client = boto3.client(
            "s3", endpoint_url=endpoint, region_name=region or "auto",
            aws_access_key_id=key_id, aws_secret_access_key=secret,
            config=Config(signature_version="s3v4", retries={"max_attempts": 4, "mode": "standard"},
                          connect_timeout=10, read_timeout=60),
        )

    def save(self, key: str, data: bytes, content_type: str = "") -> None:
        extra = {"ContentType": content_type} if content_type else {}
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, **extra)

    def read(self, key: str) -> bytes:
        return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def delete(self, key: str) -> None:
        self._purge(key, only=key)

    def delete_prefix(self, prefix: str) -> None:
        self._purge(prefix.rstrip("/") + "/")

    def _purge(self, prefix: str, only: str | None = None) -> None:
        """Permanently remove every version of the matching files.

        A plain delete on a versioned bucket (Backblaze B2 keeps versions) only hides the
        file, and it keeps using storage until a lifecycle rule runs. Deleting each version
        by ID frees the space at once.
        """
        paginator = self.client.get_paginator("list_object_versions")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
            objects = [{"Key": v["Key"], "VersionId": v["VersionId"]}
                       for v in page.get("Versions", []) + page.get("DeleteMarkers", [])
                       if only is None or v["Key"] == only]
            if objects:
                self.client.delete_objects(Bucket=self.bucket, Delete={"Objects": objects, "Quiet": True})

    def list_keys(self, prefix: str) -> list[dict]:
        """The current files under a prefix: [{"key", "size"}] (used by scripts/backup_db)."""
        paginator = self.client.get_paginator("list_objects_v2")
        return [{"key": item["Key"], "size": item["Size"]}
                for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix)
                for item in page.get("Contents", [])]

    def versions(self, prefix: str) -> int:
        """How many stored versions remain under a prefix (used by scripts/check_storage)."""
        page = self.client.list_object_versions(Bucket=self.bucket, Prefix=prefix)
        return len(page.get("Versions", [])) + len(page.get("DeleteMarkers", []))

    def download_url(self, key: str, filename: str, seconds: int = 300) -> str | None:
        safe = filename.replace('"', "")
        return self.client.generate_presigned_url(
            "get_object", ExpiresIn=seconds,
            Params={"Bucket": self.bucket, "Key": key, "ResponseContentDisposition": f'attachment; filename="{safe}"'},
        )


@lru_cache
def get_storage() -> Storage:
    settings = get_settings()
    if settings.storage_backend.lower() == "s3":
        missing = [name for name, value in (("S3_ENDPOINT", settings.s3_endpoint), ("S3_BUCKET", settings.s3_bucket),
                                            ("S3_ACCESS_KEY_ID", settings.s3_access_key_id),
                                            ("S3_SECRET_ACCESS_KEY", settings.s3_secret_access_key)) if not value]
        if not missing:
            return S3Storage(settings.s3_endpoint, settings.s3_region, settings.s3_bucket,
                             settings.s3_access_key_id, settings.s3_secret_access_key)
        logger.warning("STORAGE_BACKEND=s3 but %s not set — using local storage in %s",
                       ", ".join(missing), settings.upload_dir)
    return LocalStorage(settings.upload_dir)


def read_evidence_bytes(doc: dict) -> bytes:
    """Bytes of an evidence document's original file (new storage keys and older local file paths)."""
    if doc.get("storage_key"):
        backend = doc.get("storage_backend", "local")
        storage = get_storage()
        if backend != storage.name and backend == "local":
            return LocalStorage(get_settings().upload_dir).read(doc["storage_key"])
        return storage.read(doc["storage_key"])
    path = Path(doc.get("file_path", ""))
    if not doc.get("file_path") or not path.exists():
        raise FileNotFoundError("the original file is no longer available")
    return path.read_bytes()
