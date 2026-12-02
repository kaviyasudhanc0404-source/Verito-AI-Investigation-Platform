"""
api/auth.py
-----------
Authentication endpoints: signup, login, Google login, current user profile.
"""

from fastapi import APIRouter, Depends

from app.dependencies.auth import get_current_user
from app.schemas.auth import (
    GoogleLoginRequest,
    LoginRequest,
    SignupRequest,
    TokenResponse,
    UpdateProfileRequest,
    UserResponse,
    VerifyPasswordRequest,
)
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/signup", response_model=TokenResponse, status_code=201)
async def signup(body: SignupRequest) -> TokenResponse:
    """Create a new account and return a JWT."""
    user = await auth_service.signup(
        name=body.name,
        email=str(body.email),
        password=body.password,
    )
    return auth_service.make_token_response(user)


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest) -> TokenResponse:
    """Login with email and password, return a JWT."""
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


@router.get("/me", response_model=UserResponse)
async def me(current_user: dict = Depends(get_current_user)) -> UserResponse:
    """Return the currently authenticated user's profile."""
    return UserResponse.from_doc(current_user)


@router.patch("/me", response_model=UserResponse)
async def update_me(body: UpdateProfileRequest, current_user: dict = Depends(get_current_user)) -> UserResponse:
    """Update the profile; only the fields sent change. A new password needs the current one."""
    user = await auth_service.update_profile(current_user, **body.model_dump(exclude_unset=True))
    return UserResponse.from_doc(user)


@router.post("/me/verify-password", status_code=204)
async def verify_password(body: VerifyPasswordRequest, current_user: dict = Depends(get_current_user)) -> None:
    """Check the current password before the profile form offers a new one."""
    auth_service.check_password(current_user, body.password)
