"""
services/auth_service.py
-------------------------
Business logic for authentication: signup, login, Google login, profile and password reset.

Password reset: a random token is emailed (only its SHA-256 hash is stored, on the user as
`password_reset`), it expires after PASSWORD_RESET_MINUTES and works once. Using it sets
`sessions_valid_after`, which signs out every session issued before (dependencies/auth.py).
"""

import hashlib
import logging
import secrets
from datetime import timedelta
from typing import Optional

import firebase_admin
from firebase_admin import auth as firebase_auth, credentials

from app.core.config import get_settings
from app.core.exceptions import ConflictException, UnauthorizedException, BadRequestException
from app.core.security import hash_password, verify_password, create_access_token
from app.database import collections
from app.services import mail_service
from app.utils.id_generator import new_user_id
from app.utils.datetime_utils import as_utc, utcnow

settings = get_settings()

# ── Firebase Admin SDK initialisation (once) ─────────────────────────────────

_firebase_initialised = False


def _init_firebase() -> None:
    global _firebase_initialised
    if _firebase_initialised:
        return
    cred = credentials.Certificate(
        {
            "type": "service_account",
            "project_id": settings.firebase_project_id,
            "client_email": settings.firebase_client_email,
            "private_key": settings.firebase_private_key.replace("\\n", "\n"),
            "token_uri": "https://oauth2.googleapis.com/token",
        }
    )
    firebase_admin.initialize_app(cred)
    _firebase_initialised = True


# ── Helpers ───────────────────────────────────────────────────────────────────

def _build_token(user_doc: dict) -> str:
    return create_access_token(
        {"sub": user_doc["_id"], "email": user_doc["email"]}
    )


async def _find_user_by_email(email: str) -> Optional[dict]:
    return await collections.users().find_one({"email": email})


async def _find_user_by_id(user_id: str) -> Optional[dict]:
    return await collections.users().find_one({"_id": user_id})


# ── Public service functions ──────────────────────────────────────────────────

async def signup(name: str, email: str, password: str) -> dict:
    """
    Create a new account with email + password.
    Returns the new user document.
    Raises ConflictException if email is already taken.
    """
    existing = await _find_user_by_email(email)
    if existing:
        raise ConflictException("An account with this email already exists.")

    user_doc = {
        "_id": new_user_id(),
        "email": email,
        "name": name,
        "password_hash": hash_password(password),
        "google_uid": None,
        "created_at": utcnow(),
    }
    await collections.users().insert_one(user_doc)
    mail_service.welcome(user_doc)
    return user_doc


async def login(email: str, password: str) -> dict:
    """
    Verify email + password.
    Returns the user document.
    Raises UnauthorizedException on bad credentials.
    """
    user = await _find_user_by_email(email)
    if not user or not user.get("password_hash"):
        raise UnauthorizedException("Invalid email or password.")

    if not verify_password(password, user["password_hash"]):
        raise UnauthorizedException("Invalid email or password.")

    return user


async def google_login(id_token: str) -> dict:
    """
    Verify a Firebase ID token and find-or-create the user.
    Returns the user document.
    """
    _init_firebase()

    try:
        decoded = firebase_auth.verify_id_token(id_token)
    except Exception as e:
        raise UnauthorizedException(f"Invalid Google token: {e}")

    google_uid: str = decoded["uid"]
    email: str = decoded.get("email", "")
    name: str = decoded.get("name", email.split("@")[0])

    # Look for existing account by Google UID or email
    user = await collections.users().find_one(
        {"$or": [{"google_uid": google_uid}, {"email": email}]}
    )

    if user:
        # Update google_uid if missing
        if not user.get("google_uid"):
            await collections.users().update_one(
                {"_id": user["_id"]},
                {"$set": {"google_uid": google_uid}},
            )
        return user

    # Create new user
    user_doc = {
        "_id": new_user_id(),
        "email": email,
        "name": name,
        "password_hash": None,
        "google_uid": google_uid,
        "created_at": utcnow(),
    }
    await collections.users().insert_one(user_doc)
    mail_service.welcome(user_doc)
    return user_doc


def check_password(user: dict, password: str) -> None:
    """Raise unless `password` is the account's current password."""
    if not user.get("password_hash"):
        raise BadRequestException("This account has no password yet. Set one instead.")
    if not password or not verify_password(password, user["password_hash"]):
        raise BadRequestException("Current password is incorrect.")


async def update_profile(
    user: dict,
    *,
    name: str | None = None,
    email: str | None = None,
    current_password: str | None = None,
    new_password: str | None = None,
    **details,
) -> dict:
    """
    Update the profile. `details` holds only the date_of_birth / phone / role keys the client
    sent (None clears one); phone_country is the dialling country of `phone`. Changing a password
    needs the current one; an account created with
    Google sign-in has none, so it sets its first password directly.
    """
    updates: dict = {}
    if name is not None and name.strip():
        updates["name"] = name.strip()
    if email is not None and email != user["email"]:
        if await _find_user_by_email(email):
            raise ConflictException("An account with this email already exists.")
        updates["email"] = email
    for key in ("date_of_birth", "phone", "phone_country", "role", "email_reports"):
        if key in details and not (key == "email_reports" and details[key] is None):
            value = details[key]
            updates[key] = value.isoformat() if hasattr(value, "isoformat") else value
    if new_password:
        if user.get("password_hash"):
            check_password(user, current_password or "")
        updates["password_hash"] = hash_password(new_password)
    if updates:
        await collections.users().update_one({"_id": user["_id"]}, {"$set": updates})
    updated = {**user, **updates}
    if new_password:
        mail_service.password_changed(updated, added=not user.get("password_hash"))
    return updated


# ── Password reset ────────────────────────────────────────────────────────────

_EXPIRED_LINK = "This reset link has expired or was already used. Request a new one."


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


async def request_password_reset(email: str) -> None:
    """Email a reset link when the account exists. Says nothing either way, so the form cannot
    be used to find out who has an account; a new request replaces the previous link."""
    user = await _find_user_by_email(email)
    if not user:
        return
    token = secrets.token_urlsafe(32)
    expires_at = utcnow() + timedelta(minutes=settings.password_reset_minutes)
    await collections.users().update_one({"_id": user["_id"]}, {"$set": {
        "password_reset": {"token_hash": _token_hash(token), "expires_at": expires_at}}})
    mail_service.password_reset(user, token)


async def reset_password(token: str, new_password: str) -> dict:
    """Set a new password with an emailed token; the token then stops working and every
    existing session is signed out."""
    token_hash = _token_hash(token)
    user = await collections.users().find_one({"password_reset.token_hash": token_hash})
    if not user or as_utc(user["password_reset"]["expires_at"]) <= utcnow():
        raise BadRequestException(_EXPIRED_LINK)
    had_password = bool(user.get("password_hash"))
    changes = {"password_hash": hash_password(new_password), "sessions_valid_after": utcnow()}
    result = await collections.users().update_one(
        {"_id": user["_id"], "password_reset.token_hash": token_hash},     # used once, even when raced
        {"$set": changes, "$unset": {"password_reset": ""}})
    if not result.modified_count:
        raise BadRequestException(_EXPIRED_LINK)
    updated = {**user, **changes}
    mail_service.password_changed(updated, added=not had_password)
    return updated


def delete_google_user(google_uid: str) -> None:
    """Remove the Firebase sign-in record of a deleted account. A failure is only logged:
    the Verito account and its data are what matter, and Firebase keeps no case data."""
    try:
        _init_firebase()
        firebase_auth.delete_user(google_uid)
    except firebase_auth.UserNotFoundError:
        pass
    except Exception:
        logging.getLogger(__name__).warning("Could not delete the Firebase user of a deleted account")


async def get_user_by_id(user_id: str) -> Optional[dict]:
    """Fetch a user document by ID."""
    return await _find_user_by_id(user_id)


def make_token_response(user_doc: dict) -> dict:
    """Build the token response payload from a user document."""
    return {
        "access_token": _build_token(user_doc),
        "token_type": "bearer",
        "user_id": user_doc["_id"],
        "name": user_doc["name"],
        "email": user_doc["email"],
    }
