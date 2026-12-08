"""
schemas/auth.py
---------------
Request and response schemas for authentication endpoints.
"""

import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, EmailStr, field_validator

# Who uses Verito; the profile dropdown offers exactly these.
Role = Literal[
    "Fraud investigator", "Forensic accountant", "Internal auditor", "Compliance officer",
    "Risk analyst", "Legal counsel", "HR investigator", "Law enforcement",
    "Journalist or researcher", "Student", "Other",
]
_PHONE = re.compile(r"^\+?[\d\s().-]{7,24}$")
MIN_PASSWORD = 8


def _strong_enough(password: str | None) -> str | None:
    if password is not None and len(password) < MIN_PASSWORD:
        raise ValueError(f"Password must be at least {MIN_PASSWORD} characters")
    return password


class SignupRequest(BaseModel):
    name: str
    email: EmailStr
    password: str

    _password = field_validator("password")(_strong_enough)

    @field_validator("name")
    @classmethod
    def name_not_empty(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Name cannot be empty")
        return v.strip()


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class GoogleLoginRequest(BaseModel):
    """Firebase ID token sent from the frontend after Google sign-in."""
    id_token: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: str
    name: str
    email: str


class UpdateProfileRequest(BaseModel):
    """Only the fields sent are changed; send null (or "") to clear date of birth, phone or role."""
    name: str | None = None
    email: EmailStr | None = None
    date_of_birth: date | None = None
    phone: str | None = None
    phone_country: str | None = None    # ISO 3166 alpha-2 code of the dialling country, e.g. "MY"
    role: Role | None = None
    current_password: str | None = None
    new_password: str | None = None
    email_reports: bool | None = None   # email me when a report is ready

    _new_password = field_validator("new_password")(_strong_enough)

    @field_validator("date_of_birth", "role", "phone_country", mode="before")
    @classmethod
    def blank_is_none(cls, v):
        return None if v == "" else v

    @field_validator("phone_country")
    @classmethod
    def country_code(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if not re.fullmatch(r"[A-Za-z]{2}", v):
            raise ValueError("Choose a country from the list")
        return v.upper()

    @field_validator("date_of_birth")
    @classmethod
    def plausible_birth_date(cls, v: date | None) -> date | None:
        if v is None:
            return v
        today = date.today()
        age = today.year - v.year - ((today.month, today.day) < (v.month, v.day))
        if not 13 <= age <= 120:
            raise ValueError("Date of birth must give an age between 13 and 120")
        return v

    @field_validator("phone")
    @classmethod
    def valid_phone(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        if not v:
            return None
        digits = sum(ch.isdigit() for ch in v)
        if not _PHONE.match(v) or not 7 <= digits <= 15:
            raise ValueError("Enter a valid mobile number (7 to 15 digits, + allowed)")
        return v


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    """The token from the emailed link and the new password."""
    token: str
    password: str

    _password = field_validator("password")(_strong_enough)


class VerifyPasswordRequest(BaseModel):
    password: str


class DeleteAccountRequest(BaseModel):
    """The user types their email to confirm; an account with a password also gives it."""
    confirm: str
    password: str | None = None


class UserResponse(BaseModel):
    user_id: str
    name: str
    email: str
    date_of_birth: date | None = None
    phone: str | None = None
    phone_country: str | None = None
    role: str | None = None
    has_password: bool = True          # False for Google sign-ups that have not set one
    google_linked: bool = False
    email_reports: bool = True         # "report ready" emails

    @classmethod
    def from_doc(cls, user: dict) -> "UserResponse":
        return cls(
            user_id=user["_id"], name=user["name"], email=user["email"],
            date_of_birth=user.get("date_of_birth"), phone=user.get("phone"),
            phone_country=user.get("phone_country"), role=user.get("role"),
            has_password=bool(user.get("password_hash")), google_linked=bool(user.get("google_uid")),
            email_reports=user.get("email_reports", True),
        )
