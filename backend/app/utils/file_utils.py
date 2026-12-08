"""
utils/file_utils.py
-------------------
Safe display names for uploaded files.

Files are stored under server-generated keys (services/storage.py); the client's
filename is kept only as metadata, cleaned here so it can never carry a path or
unsafe characters.
"""

import re
from pathlib import Path

_UNSAFE_CHARS = re.compile(r"[^A-Za-z0-9._ -]+")


def safe_display_name(filename: str | None) -> str:
    """Strip any directory parts and unsafe characters from a client filename."""
    name = Path((filename or "").replace("\\", "/")).name
    name = _UNSAFE_CHARS.sub("_", name).strip(" .")
    return name[:180] or "unnamed_file"
