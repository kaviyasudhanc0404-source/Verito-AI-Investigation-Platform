"""
api/usage.py
------------
GET /usage — the signed-in user's daily allowance (runs, questions) and storage use, so the
UI can show "2 of 3 runs left today" and the storage meter before anything is refused.
"""

from fastapi import APIRouter, Depends

from app.dependencies.auth import get_current_user
from app.services import usage

router = APIRouter(prefix="/usage", tags=["Usage"])


@router.get("")
async def get_usage(user: dict = Depends(get_current_user)) -> dict:
    return await usage.summary(user)
