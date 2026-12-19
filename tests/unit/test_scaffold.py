"""Scaffold smoke tests verifying /api/health, 501 stubs, and canonical schemas."""

from fastapi.testclient import TestClient

from app.main import app
from app.schemas import ReviewDecision

client = TestClient(app)


def test_health_returns_ok() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_stub_routes_return_501_with_internal_key() -> None:
    response = client.get("/api/cases")
    assert response.status_code == 501
    assert response.json() == {"message_key": "internal"}


def test_review_decision_edit_requires_text() -> None:
    try:
        ReviewDecision(finding_id="A", action="edit", edited_text=None)
    except ValueError:
        return
    raise AssertionError("Expected ValueError when action='edit' without edited_text")
