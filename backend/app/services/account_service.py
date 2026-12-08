"""
services/account_service.py
---------------------------
Deleting an account and everything stored for it:

  every case       Qdrant vectors, stored evidence files, reports, chat, activity, links
                   (investigation_service.delete_case — the same path as deleting one case)
  usage records    daily allowances, token use, sign-in attempts
  Google sign-in   the Firebase user, when the account was created with Google
  the account      the user document itself, last; then a confirmation email

Cases go one at a time, before anything else: if one cannot be deleted (storage or Qdrant
unreachable) the account and what remains are kept, so the user can simply try again.
"""

import asyncio

from app.core.exceptions import BadRequestException
from app.database import collections
from app.services import auth_service, investigation_service, mail_service
from app.workflows import runs


async def delete_account(user: dict) -> None:
    user_id = user["_id"]
    cases = await collections.investigations().find({"user_id": user_id}).to_list(length=None)
    if any(runs.run_state(case) == "running" for case in cases):
        raise BadRequestException("Stop the running investigation before deleting your account.")

    for case in cases:
        await investigation_service.delete_case(case)

    await collections.chat_messages().delete_many({"user_id": user_id})
    await collections.usage_events().delete_many({"$or": [
        {"user_id": user_id},
        {"key.user": user_id.lower()},
        {"key.email": user["email"].lower()},
    ]})
    if user.get("google_uid"):
        await asyncio.to_thread(auth_service.delete_google_user, user["google_uid"])
    await collections.users().delete_one({"_id": user_id})
    mail_service.account_deleted(user)
