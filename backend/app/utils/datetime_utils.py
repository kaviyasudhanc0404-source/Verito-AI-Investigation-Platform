"""
utils/datetime_utils.py
------------------------
UTC datetime helpers used across the backend.
"""

from datetime import datetime, timezone


def utcnow() -> datetime:
    """Return the current UTC time as a timezone-aware datetime."""
    return datetime.now(tz=timezone.utc)


def as_utc(value: datetime) -> datetime:
    """MongoDB returns naive datetimes (stored as UTC); mark them as UTC so ISO strings carry +00:00."""
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value
