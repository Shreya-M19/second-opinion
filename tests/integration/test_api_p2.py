"""Integration tests for P2 backend routes, auth/CSRF, SSE replay, prior-choice, and review gate."""

import json
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api.auth import CSRF_HEADER_NAME, CSRF_HEADER_VALUE
from app.config import Settings
from app.main import create_app
from app.runs import TestPipeline
from app.storage.case_store import CaseStore
from app.storage.db import Database


def _seed_test_cases(cases_dir: Path) -> None:
    # Case 1: CT vs CT with TWO valid priors (exercises needs_choice + resume)
    ct_case = cases_dir / "DEMO-CT-01"
    for study_id in ("ct-pri-1", "ct-pri-2", "ct-cur"):
        for win in ("lung", "soft"):
            win_dir = ct_case / study_id / win
            win_dir.mkdir(parents=True, exist_ok=True)
            for idx in range(3):
                arr = np.full((32, 32), 60 + idx * 20, dtype=np.uint8)
                Image.fromarray(arr).save(win_dir / f"{idx:04d}.jpg", format="JPEG")

    (ct_case / "manifest.json").write_text(
        json.dumps(
            {
                "case_id": "DEMO-CT-01",
                "title": "Chest CT · Demo case",
                "current_study_id": "ct-cur",
                "prior_study_ids": ["ct-pri-2", "ct-pri-1"],
                "reason_for_exam": "Follow-up of pulmonary nodule.",
                "patient_key": "pat-ct-01",
                "body_part": "chest",
                "studies": [
                    {
                        "study_id": "ct-pri-1",
                        "case_id": "DEMO-CT-01",
                        "role": "prior",
                        "modality": "CT",
                        "date": "2023-05-10",
                        "description": "Baseline Chest CT",
                        "slice_count": 3,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 1.5,
                    },
                    {
                        "study_id": "ct-pri-2",
                        "case_id": "DEMO-CT-01",
                        "role": "prior",
                        "modality": "CT",
                        "date": "2024-02-14",
                        "description": "Interim Chest CT",
                        "slice_count": 3,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 1.5,
                    },
                    {
                        "study_id": "ct-cur",
                        "case_id": "DEMO-CT-01",
                        "role": "current",
                        "modality": "CT",
                        "date": "2024-11-18",
                        "description": "Follow-up Chest CT",
                        "slice_count": 3,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 1.5,
                    },
                ],
                "prior_report": None,
                "slice_map": {"ct-pri-1": [0, 1, 2], "ct-pri-2": [0, 1, 2]},
                "ground_truth": [{"secret_lesion": "MUST_NEVER_LEAK"}],
                "demo_annotations": [{"secret_points": "MUST_NEVER_LEAK"}],
            }
        ),
        encoding="utf-8",
    )

    # Case 2: Prior X-ray vs Current CT
    mx_case = cases_dir / "DEMO-MX-01"
    (mx_case / "xr-pri").mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.full((64, 64), 120, dtype=np.uint8)).save(
        mx_case / "xr-pri" / "image.jpg", format="JPEG"
    )
    for win in ("lung", "soft"):
        win_dir = mx_case / "ct-mx-cur" / win
        win_dir.mkdir(parents=True, exist_ok=True)
        for idx in range(2):
            Image.fromarray(np.full((32, 32), 90, dtype=np.uint8)).save(
                win_dir / f"{idx:04d}.jpg", format="JPEG"
            )
    (mx_case / "manifest.json").write_text(
        json.dumps(
            {
                "case_id": "DEMO-MX-01",
                "title": "Prior X-ray vs Chest CT",
                "current_study_id": "ct-mx-cur",
                "prior_study_ids": ["xr-pri"],
                "reason_for_exam": "Follow-up chest opacity.",
                "patient_key": "pat-mx-01",
                "body_part": "chest",
                "studies": [
                    {
                        "study_id": "xr-pri",
                        "case_id": "DEMO-MX-01",
                        "role": "prior",
                        "modality": "XR",
                        "date": "2024-01-12",
                        "description": "Frontal Chest X-ray",
                    },
                    {
                        "study_id": "ct-mx-cur",
                        "case_id": "DEMO-MX-01",
                        "role": "current",
                        "modality": "CT",
                        "date": "2024-10-05",
                        "description": "Chest CT",
                        "slice_count": 2,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 1.5,
                    },
                ],
                "prior_report": None,
                "slice_map": {},
                "ground_truth": [{"secret_xr": "MUST_NEVER_LEAK"}],
                "demo_annotations": [],
            }
        ),
        encoding="utf-8",
    )


def _parse_sse(raw_body: str) -> list[tuple[int, dict[str, object]]]:
    events: list[tuple[int, dict[str, object]]] = []
    for block in raw_body.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_id = 0
        data_obj: dict[str, object] = {}
        for line in block.splitlines():
            if line.startswith("id: "):
                ev_id = int(line[4:].strip())
            elif line.startswith("data: "):
                data_obj = json.loads(line[6:])
        events.append((ev_id, data_obj))
    return events


@pytest.fixture()
def test_env(tmp_path: Path):
    cases_dir = tmp_path / "cases"
    _seed_test_cases(cases_dir)
    settings = Settings(
        app_env="dev",
        demo_mode=True,
        auth_mode="dev",
        session_secret="integration-secret-32-bytes-long!!",
        image_provider="mock",
        allow_mock_inference=True,
    )
    store = CaseStore(mode="local", local_cases_dir=cases_dir)
    db = Database(":memory:")
    pipeline = TestPipeline(allow_mock_inference=True)
    app = create_app(settings=settings, case_store=store, db=db, pipeline=pipeline)
    with TestClient(app) as client:
        yield client, db


def test_startup_refuses_mock_without_flag() -> None:
    bad_settings = Settings(
        app_env="prod",
        auth_mode="firebase",
        session_secret="prod-secret",
        image_provider="mock",
        allow_mock_inference=False,
    )
    with pytest.raises(RuntimeError, match="ALLOW_MOCK_INFERENCE=true"):
        create_app(settings=bad_settings)


def test_session_required_csrf_and_cookie_flags(test_env) -> None:
    client, _ = test_env
    csrf = {CSRF_HEADER_NAME: CSRF_HEADER_VALUE}

    # Public health ok
    assert client.get("/api/health").status_code == 200

    # Every protected route rejects unauthenticated calls
    for method, path in [
        ("GET", "/api/cases"),
        ("GET", "/api/cases/DEMO-CT-01"),
        ("GET", "/api/studies/ct-cur/slices/0"),
        ("GET", "/api/studies/xr-pri/image"),
        ("POST", "/api/runs"),
        ("GET", "/api/runs/r1/events"),
        ("POST", "/api/runs/r1/prior-choice"),
        ("GET", "/api/runs/r1/result"),
        ("POST", "/api/runs/r1/review"),
        ("POST", "/api/runs/r1/speak"),
        ("GET", "/api/reports/rep1"),
        ("POST", "/api/ask"),
        ("POST", "/api/voice/transcribe"),
        ("DELETE", "/api/session"),
    ]:
        res = client.request(
            method,
            path,
            headers=csrf if method == "POST" else None,
            json={} if method == "POST" else None,
        )
        assert res.status_code == 401, f"Expected 401 on {method} {path}, got {res.status_code}"

    # POST /api/session without CSRF header -> 403
    no_csrf = client.post("/api/session", json={"dev_user": "Alice"})
    assert no_csrf.status_code == 403

    # Valid login sets HttpOnly + SameSite=strict cookie
    login = client.post("/api/session", json={"dev_user": "Alice"}, headers=csrf)
    assert login.status_code == 200
    assert login.json()["reviewer_name"] == "Alice"
    set_cookie = login.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie
    assert "samesite=strict" in set_cookie

    # Authenticated POST without CSRF still 403
    assert client.post("/api/runs", json={"case_id": "DEMO-CT-01"}).status_code == 403


def test_private_fields_stripped_and_images_cached(test_env) -> None:
    client, _ = test_env
    csrf = {CSRF_HEADER_NAME: CSRF_HEADER_VALUE}
    client.post("/api/session", json={"dev_user": "dr.patel@hospital.org"}, headers=csrf)

    cases_res = client.get("/api/cases")
    assert cases_res.status_code == 200
    assert "MUST_NEVER_LEAK" not in cases_res.text
    assert "ground_truth" not in cases_res.text
    assert "demo_annotations" not in cases_res.text

    detail_res = client.get("/api/cases/DEMO-CT-01")
    assert detail_res.status_code == 200
    assert "MUST_NEVER_LEAK" not in detail_res.text
    assert "ground_truth" not in detail_res.text
    assert "demo_annotations" not in detail_res.text

    slice_res = client.get("/api/studies/ct-cur/slices/0?window=lung")
    assert slice_res.status_code == 200
    assert slice_res.headers["content-type"] == "image/jpeg"
    assert slice_res.headers["cache-control"] == "private, max-age=3600"

    xr_res = client.get("/api/studies/xr-pri/image")
    assert xr_res.status_code == 200
    assert xr_res.headers["content-type"] == "image/jpeg"

    missing_res = client.get("/api/studies/ct-cur/slices/99")
    assert missing_res.status_code == 404
    assert missing_res.json() == {"message_key": "internal"}


def test_sse_order_replay_prior_choice_and_review_gate(test_env) -> None:
    client, _ = test_env
    csrf = {CSRF_HEADER_NAME: CSRF_HEADER_VALUE}
    client.post("/api/session", json={"dev_user": "Dr. Meera"}, headers=csrf)

    # 1. Start DEMO-CT-01 WITHOUT prior_study_id -> pauses at needs_choice (2 priors)
    start = client.post("/api/runs", json={"case_id": "DEMO-CT-01"}, headers=csrf)
    assert start.status_code == 200
    run_id = start.json()["run_id"]

    # Wait briefly for background task to reach waiting_choice
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline:
        events = client.app.state.db.list_events(run_id)  # type: ignore[attr-defined]
        if any(ev.type == "needs_choice" for _, ev in events):
            break
        time.sleep(0.02)

    choice_res = client.post(
        f"/api/runs/{run_id}/prior-choice",
        json={"prior_study_id": "ct-pri-2"},
        headers=csrf,
    )
    assert choice_res.status_code == 200

    # Consume full SSE stream
    sse_res = client.get(f"/api/runs/{run_id}/events")
    assert sse_res.status_code == 200
    events = _parse_sse(sse_res.text)
    ids = [eid for eid, _ in events]
    assert ids == sorted(ids)
    types = [e["type"] for _, e in events]
    assert "needs_choice" in types
    assert types[-1] == "done"

    # Reconnect with Last-Event-ID replays only events strictly after that ID
    mid_id = ids[len(ids) // 2]
    replay_res = client.get(
        f"/api/runs/{run_id}/events",
        headers={"Last-Event-ID": str(mid_id)},
    )
    replayed = _parse_sse(replay_res.text)
    assert all(eid > mid_id for eid, _ in replayed)
    assert replayed[-1][1]["type"] == "done"

    # Result available
    result_res = client.get(f"/api/runs/{run_id}/result")
    assert result_res.status_code == 200
    findings = result_res.json()["findings"]
    assert [f["finding_id"] for f in findings] == ["A", "B"]

    # Review gate: incomplete decisions rejected (400)
    bad_review = client.post(
        f"/api/runs/{run_id}/review",
        json={"decisions": [{"finding_id": "A", "action": "accept"}]},
        headers=csrf,
    )
    assert bad_review.status_code == 400

    # Valid review: edit A, reject B -> B absent from included, rejected_count == 1
    good_review = client.post(
        f"/api/runs/{run_id}/review",
        json={
            "decisions": [
                {
                    "finding_id": "A",
                    "action": "edit",
                    "edited_text": "Right upper lobe nodule, confirmed larger.",
                },
                {"finding_id": "B", "action": "reject"},
            ]
        },
        headers=csrf,
    )
    assert good_review.status_code == 200
    saved = good_review.json()
    assert saved["rejected_count"] == 1
    assert len(saved["included"]) == 1
    assert saved["included"][0]["finding_id"] == "A"
    assert saved["included"][0]["final_text"] == "Right upper lobe nodule, confirmed larger."
    assert "Prepared with AI assistance and reviewed by Dr. Meera." in saved["disclaimer"]

    # Second save returns 409
    dup_review = client.post(
        f"/api/runs/{run_id}/review",
        json={
            "decisions": [
                {"finding_id": "A", "action": "accept"},
                {"finding_id": "B", "action": "accept"},
            ]
        },
        headers=csrf,
    )
    assert dup_review.status_code == 409
    assert dup_review.json() == {"message_key": "internal"}

    # Report fetchable via GET /api/reports/{report_id}
    fetched = client.get(f"/api/reports/{saved['report_id']}")
    assert fetched.status_code == 200
    assert fetched.json()["report_id"] == saved["report_id"]
