"""Signed httpOnly session cookie auth and CSRF header enforcement."""

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.config import Settings
from app.schemas import SessionRequest, SessionResponse

logger = logging.getLogger(__name__)

SESSION_COOKIE_NAME = "so_session"
SESSION_MAX_AGE_S = 28800  # 8 hours
CSRF_HEADER_NAME = "X-Requested-With"
CSRF_HEADER_VALUE = "SecondOpinion"

TokenVerifier = Callable[[str], dict[str, Any]]


@dataclass(frozen=True)
class SessionUser:
    uid: str
    reviewer_name: str
    email: str | None = None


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
        return SessionUser(
            uid=uid,
            reviewer_name=reviewer_name,
            email=email if isinstance(email, str) else None,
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
            return SessionUser(uid=uid, reviewer_name=reviewer_name, email=email)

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
        return SessionUser(uid=uid, reviewer_name=reviewer_name, email=email)


def require_csrf_header(request: Request) -> None:
    """Enforce ``X-Requested-With: SecondOpinion`` on every POST request."""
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


router = APIRouter(tags=["auth"])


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
        {"reviewer_name": user.reviewer_name},
    )
    return SessionResponse(reviewer_name=user.reviewer_name, email=user.email)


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
