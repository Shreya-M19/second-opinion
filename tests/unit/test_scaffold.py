"""Smoke tests verifying /api/health, auth protection, and schema rules."""

from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.schemas import ReviewDecision


def test_health_returns_ok() -> None:
    app = create_app(
        settings=Settings(app_env="dev", auth_mode="dev", session_secret="test-secret")
    )
    client = TestClient(app)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_unauthenticated_cases_returns_401() -> None:
    app = create_app(
        settings=Settings(app_env="dev", auth_mode="dev", session_secret="test-secret")
    )
    client = TestClient(app)
    unauth = client.get("/api/cases")
    assert unauth.status_code == 401
    assert unauth.json() == {"message_key": "internal"}


def test_review_decision_edit_requires_text() -> None:
    try:
        ReviewDecision(finding_id="A", action="edit", edited_text=None)
    except ValueError:
        return
    raise AssertionError("Expected ValueError when action='edit' without edited_text")
