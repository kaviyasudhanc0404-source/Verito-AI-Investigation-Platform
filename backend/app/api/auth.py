"""
api/auth.py
-----------
Authentication endpoints: signup, login, Google login, password reset, current user profile.
"""

from contextlib import nullcontext

from fastapi import APIRouter, Depends

from app.core.exceptions import BadRequestException
from app.dependencies.auth import client_ip, get_current_user
from app.schemas.auth import (
    DeleteAccountRequest,
    ForgotPasswordRequest,
    GoogleLoginRequest,
    LoginRequest,
    ResetPasswordRequest,
    SignupRequest,
    TokenResponse,
    UpdateProfileRequest,
    UserResponse,
    VerifyPasswordRequest,
)
from app.services import account_service, auth_service, throttle

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/signup", response_model=TokenResponse, status_code=201)
async def signup(body: SignupRequest, ip: str = Depends(client_ip)) -> TokenResponse:
    """Create a new account and return a JWT."""
    async with throttle.guard("signup", ip=ip):
        user = await auth_service.signup(
            name=body.name,
            email=str(body.email),
            password=body.password,
        )
    return auth_service.make_token_response(user)


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, ip: str = Depends(client_ip)) -> TokenResponse:
    """Login with email and password, return a JWT."""
    async with throttle.guard("login", email=str(body.email), ip=ip):
        user = await auth_service.login(
            email=str(body.email),
            password=body.password,
        )
    return auth_service.make_token_response(user)


@router.post("/google", response_model=TokenResponse)
async def google_login(body: GoogleLoginRequest) -> TokenResponse:
    """
    Verify a Firebase ID token from Google Sign-In.
    Find or create the user and return a VERITO JWT.
    """
    user = await auth_service.google_login(id_token=body.id_token)
    return auth_service.make_token_response(user)


@router.post("/forgot-password", status_code=202)
async def forgot_password(body: ForgotPasswordRequest, ip: str = Depends(client_ip)) -> dict:
    """Email a reset link if the account exists. The answer is the same either way."""
    async with throttle.guard("reset_request", email=str(body.email), ip=ip):
        await auth_service.request_password_reset(str(body.email))
    return {"detail": "If an account exists for that email, a reset link is on its way."}


@router.post("/reset-password", status_code=204)
async def reset_password(body: ResetPasswordRequest, ip: str = Depends(client_ip)) -> None:
    """Set a new password with the emailed token; every existing session is signed out."""
    async with throttle.guard("reset", ip=ip):
        await auth_service.reset_password(body.token, body.password)


@router.get("/me", response_model=UserResponse)
async def me(current_user: dict = Depends(get_current_user)) -> UserResponse:
    """Return the currently authenticated user's profile."""
    return UserResponse.from_doc(current_user)


@router.patch("/me", response_model=UserResponse)
async def update_me(body: UpdateProfileRequest, current_user: dict = Depends(get_current_user)) -> UserResponse:
    """Update the profile; only the fields sent change. A new password needs the current one."""
    async with throttle.guard("password", user=current_user["_id"]) if body.new_password else nullcontext():
        user = await auth_service.update_profile(current_user, **body.model_dump(exclude_unset=True))
    return UserResponse.from_doc(user)


@router.post("/me/verify-password", status_code=204)
async def verify_password(body: VerifyPasswordRequest, current_user: dict = Depends(get_current_user)) -> None:
    """Check the current password before the profile form offers a new one."""
    async with throttle.guard("password", user=current_user["_id"]):
        auth_service.check_password(current_user, body.password)


@router.delete("/me", status_code=204)
async def delete_me(body: DeleteAccountRequest, current_user: dict = Depends(get_current_user)) -> None:
    """Permanently delete the account and everything stored for it (account_service)."""
    if body.confirm.strip().lower() != current_user["email"].lower():
        raise BadRequestException("Type your email address exactly as shown to confirm.")
    if current_user.get("password_hash"):
        async with throttle.guard("password", user=current_user["_id"]):
            auth_service.check_password(current_user, body.password or "")
    await account_service.delete_account(current_user)
