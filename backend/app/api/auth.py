"""Signed httpOnly session cookie auth, PBKDF2 password login/registration, and CSRF guard."""

import base64
import hashlib
import hmac
import json
import logging
import re
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.api.limits import RateLimitExceeded, SlidingWindowLimiter
from app.config import Settings
from app.schemas import (
    FailureMessageKey,
    LoginRequest,
    RegisterRequest,
    SessionRequest,
    SessionResponse,
)
from app.storage.db import Database

logger = logging.getLogger(__name__)

SESSION_COOKIE_NAME = "so_session"
SESSION_MAX_AGE_S = 28800  # 8 hours
CSRF_HEADER_NAME = "X-Requested-With"
CSRF_HEADER_VALUE = "SecondOpinion"
_EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")

TokenVerifier = Callable[[str], dict[str, Any]]


@dataclass(frozen=True)
class SessionUser:
    uid: str
    reviewer_name: str
    email: str | None = None
    role: str | None = None
    institution: str | None = None
    auth_method: str | None = None


class SessionManager:
    """Signs and verifies HMAC-SHA256 session cookies."""

    def __init__(self, settings: Settings, token_verifier: TokenVerifier | None = None) -> None:
        self._settings = settings
        self._token_verifier = token_verifier
        if settings.session_secret:
            self._secret = settings.session_secret.encode("utf-8")
        elif settings.app_env == "dev":
            logger.warning(
                "SESSION_SECRET is empty in dev mode; generating ephemeral in-memory secret."
            )
            self._secret = secrets.token_bytes(32)
        else:
            raise RuntimeError("SESSION_SECRET must be set when APP_ENV=prod")

    @property
    def cookie_secure(self) -> bool:
        return self._settings.app_env == "prod"

    def _b64e(self, raw: bytes) -> str:
        return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")

    def _b64d(self, text: str) -> bytes:
        padding = "=" * (-len(text) % 4)
        return base64.urlsafe_b64decode(text + padding)

    def _sign(self, payload_b64: str) -> str:
        digest = hmac.new(self._secret, payload_b64.encode("ascii"), hashlib.sha256).digest()
        return self._b64e(digest)

    def issue_cookie_value(self, user: SessionUser) -> str:
        payload = {
            "uid": user.uid,
            "reviewer_name": user.reviewer_name,
            "email": user.email,
            "role": user.role,
            "institution": user.institution,
            "auth_method": user.auth_method,
            "exp": int(time.time()) + SESSION_MAX_AGE_S,
        }
        payload_b64 = self._b64e(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
        sig_b64 = self._sign(payload_b64)
        return f"{payload_b64}.{sig_b64}"

    def verify_cookie_value(self, token: str | None) -> SessionUser | None:
        if not token or "." not in token:
            return None
        parts = token.split(".", 1)
        if len(parts) != 2:
            return None
        payload_b64, sig_b64 = parts
        expected = self._sign(payload_b64)
        if not hmac.compare_digest(sig_b64, expected):
            return None
        try:
            payload = json.loads(self._b64d(payload_b64).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None
        if int(payload.get("exp", 0)) <= int(time.time()):
            return None
        uid = payload.get("uid")
        reviewer_name = payload.get("reviewer_name")
        if not isinstance(uid, str) or not uid or not isinstance(reviewer_name, str):
            return None
        email = payload.get("email")
        role = payload.get("role")
        institution = payload.get("institution")
        auth_method = payload.get("auth_method")
        return SessionUser(
            uid=uid,
            reviewer_name=reviewer_name,
            email=email if isinstance(email, str) else None,
            role=role if isinstance(role, str) else None,
            institution=institution if isinstance(institution, str) else None,
            auth_method=auth_method if isinstance(auth_method, str) else None,
        )

    def set_session_cookie(self, response: Response, user: SessionUser) -> None:
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=self.issue_cookie_value(user),
            max_age=SESSION_MAX_AGE_S,
            httponly=True,
            secure=self.cookie_secure,
            samesite="strict",
            path="/",
        )

    def clear_session_cookie(self, response: Response) -> None:
        response.delete_cookie(
            key=SESSION_COOKIE_NAME,
            httponly=True,
            secure=self.cookie_secure,
            samesite="strict",
            path="/",
        )

    def _derive_reviewer_name(self, display_name: str | None, email: str | None) -> str:
        if display_name and display_name.strip():
            return display_name.strip()
        if email and "@" in email:
            local = email.split("@", 1)[0].strip()
            if local:
                return local
        return "Demo reviewer"

    def _verify_firebase_token(self, id_token: str) -> dict[str, Any]:
        if self._token_verifier is not None:
            return self._token_verifier(id_token)
        from firebase_admin import auth as firebase_auth  # lazy import

        return dict(firebase_auth.verify_id_token(id_token))

    def authenticate(self, payload: SessionRequest) -> SessionUser:
        mode = self._settings.auth_mode
        if mode == "dev":
            if self._settings.app_env != "dev":
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
            dev_user = (payload.dev_user or "").strip()
            if not dev_user:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
            email = dev_user if "@" in dev_user else None
            display_name = None if email else dev_user
            reviewer_name = self._derive_reviewer_name(display_name, email)
            uid = f"dev:{dev_user.lower()}"
            return SessionUser(
                uid=uid,
                reviewer_name=reviewer_name,
                email=email,
                role="Demo Clinician",
                institution="BioImAgent Sandbox",
                auth_method="demo",
            )

        # AUTH_MODE == "firebase"
        id_token = (payload.id_token or "").strip()
        if not id_token:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
        try:
            claims = self._verify_firebase_token(id_token)
        except Exception as exc:
            logger.warning("Firebase ID token verification failed")
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED) from exc

        firebase_claim = claims.get("firebase") or {}
        sign_in_provider = firebase_claim.get("sign_in_provider")
        if sign_in_provider == "anonymous" and not self._settings.demo_mode:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)

        uid = str(claims.get("uid") or claims.get("sub") or "").strip()
        if not uid:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
        email_raw = claims.get("email")
        email = str(email_raw).strip() if isinstance(email_raw, str) and email_raw.strip() else None
        name_raw = claims.get("name")
        display_name = str(name_raw).strip() if isinstance(name_raw, str) else None
        reviewer_name = self._derive_reviewer_name(display_name, email)
        return SessionUser(
            uid=uid,
            reviewer_name=reviewer_name,
            email=email,
            role="Radiologist",
            institution="Federated SSO",
            auth_method="firebase",
        )


def require_csrf_header(request: Request) -> None:
    """Enforce ``X-Requested-With: SecondOpinion`` on every POST/DELETE request."""
    if request.headers.get(CSRF_HEADER_NAME) != CSRF_HEADER_VALUE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN)


def require_session(request: Request) -> SessionUser:
    """Validate the signed session cookie for protected ``/api`` routes."""
    manager: SessionManager = request.app.state.session_manager
    cookie_val = request.cookies.get(SESSION_COOKIE_NAME)
    user = manager.verify_cookie_value(cookie_val)
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
    return user


def _to_session_response(user: SessionUser) -> SessionResponse:
    return SessionResponse(
        reviewer_name=user.reviewer_name,
        email=user.email,
        role=user.role,
        institution=user.institution,
        auth_method=user.auth_method,
    )


router = APIRouter(tags=["auth"])


@router.get("/session", response_model=SessionResponse)
async def get_current_session(
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> SessionResponse:
    """Verify the signed httpOnly session cookie and return active clinician profile."""
    return _to_session_response(user)


@router.post(
    "/session",
    response_model=SessionResponse,
    dependencies=[Depends(require_csrf_header)],
)
async def create_session(
    payload: SessionRequest,
    request: Request,
    response: Response,
) -> SessionResponse:
    manager: SessionManager = request.app.state.session_manager
    user = manager.authenticate(payload)
    manager.set_session_cookie(response, user)
    request.app.state.db.append_audit(
        "session_created",
        user.uid,
        {"reviewer_name": user.reviewer_name, "auth_method": user.auth_method},
    )
    return _to_session_response(user)


@router.post(
    "/auth/login",
    response_model=SessionResponse,
    dependencies=[Depends(require_csrf_header)],
)
async def login_with_password(
    payload: LoginRequest,
    request: Request,
    response: Response,
) -> SessionResponse:
    """Verify work email + PBKDF2-SHA256 password hash and issue httpOnly session cookie."""
    limiter: SlidingWindowLimiter | None = getattr(request.app.state, "auth_limiter", None)
    client_key = f"login:{payload.email.strip().lower()}"
    if limiter is not None:
        try:
            limiter.check_and_record(client_key)
        except RateLimitExceeded as exc:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS) from exc

    email = payload.email.strip().lower()
    if not _EMAIL_RE.match(email):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)

    db: Database = request.app.state.db
    verified = db.authenticate_email_password(email, payload.password)
    if verified is None:
        db.append_audit("login_failed", email, {"reason": "invalid_credentials"})
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)

    user = SessionUser(
        uid=verified["uid"],
        reviewer_name=verified["reviewer_name"],
        email=verified["email"],
        role=verified["role"],
        institution=verified["institution"],
        auth_method="password",
    )
    manager: SessionManager = request.app.state.session_manager
    manager.set_session_cookie(response, user)
    db.append_audit(
        "session_created",
        user.uid,
        {
            "reviewer_name": user.reviewer_name,
            "role": user.role,
            "auth_method": "password",
        },
    )
    return _to_session_response(user)


@router.post(
    "/auth/register",
    response_model=SessionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_csrf_header)],
)
async def register_clinician_account(
    payload: RegisterRequest,
    request: Request,
    response: Response,
) -> SessionResponse:
    """Create a PBKDF2-hashed clinician account and issue an authenticated session cookie."""
    limiter: SlidingWindowLimiter | None = getattr(request.app.state, "auth_limiter", None)
    client_host = request.client.host if request.client else "local"
    if limiter is not None:
        try:
            limiter.check_and_record(f"register:{client_host}")
        except RateLimitExceeded as exc:
            raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS) from exc

    email = payload.email.strip().lower()
    if not _EMAIL_RE.match(email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message_key": FailureMessageKey.INTERNAL.value,
                "reason": "Enter a valid work email.",
            },
        )
    if len(payload.password) < 6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message_key": FailureMessageKey.INTERNAL.value,
                "reason": "Password must be at least 6 characters.",
            },
        )

    db: Database = request.app.state.db
    try:
        created = db.create_user(
            email=email,
            password=payload.password,
            reviewer_name=payload.reviewer_name,
            role=payload.role,
            institution=payload.institution,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message_key": FailureMessageKey.INTERNAL.value,
                "reason": str(exc),
            },
        ) from exc

    user = SessionUser(
        uid=created["uid"],
        reviewer_name=created["reviewer_name"],
        email=created["email"],
        role=created["role"],
        institution=created["institution"],
        auth_method="password",
    )
    manager: SessionManager = request.app.state.session_manager
    manager.set_session_cookie(response, user)
    db.append_audit(
        "user_registered",
        user.uid,
        {
            "email": user.email,
            "reviewer_name": user.reviewer_name,
            "role": user.role,
            "institution": user.institution,
        },
    )
    return _to_session_response(user)


@router.delete("/session")
async def delete_session(
    request: Request,
    response: Response,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> dict[str, str]:
    manager: SessionManager = request.app.state.session_manager
    manager.clear_session_cookie(response)
    request.app.state.db.append_audit("session_deleted", user.uid, {})
    return {"status": "ok"}
