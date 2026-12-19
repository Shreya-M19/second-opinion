"""Full-stack integration test (P6): SPA serving, live API flow, contracts, and bundle hygiene."""

import json
import re
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.api.auth import CSRF_HEADER_NAME, CSRF_HEADER_VALUE
from app.config import Settings
from app.main import create_app
from app.runs import TestPipeline
from app.storage.case_store import CaseStore
from app.storage.db import Database

REPO_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST = REPO_ROOT / "frontend" / "dist"


def test_spa_serving_and_full_api_flow_end_to_end(tmp_path: Path) -> None:
    case_dir = tmp_path / "DEMO-CT-01"
    for sid in ("ct-pri", "ct-cur"):
        (case_dir / sid / "lung").mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.full((32, 32), 100, dtype=np.uint8)).save(
            case_dir / sid / "lung" / "0000.jpg", format="JPEG"
        )
    (case_dir / "manifest.json").write_text(
        json.dumps(
            {
                "case_id": "DEMO-CT-01",
                "title": "Chest CT · Demo case",
                "current_study_id": "ct-cur",
                "prior_study_ids": ["ct-pri"],
                "reason_for_exam": "Follow-up",
                "patient_key": "p1",
                "body_part": "chest",
                "studies": [
                    {
                        "study_id": "ct-pri",
                        "case_id": "DEMO-CT-01",
                        "role": "prior",
                        "modality": "CT",
                        "date": "2024-05-01",
                        "description": "Baseline CT",
                        "slice_count": 1,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 1.5,
                    },
                    {
                        "study_id": "ct-cur",
                        "case_id": "DEMO-CT-01",
                        "role": "current",
                        "modality": "CT",
                        "date": "2025-05-01",
                        "description": "Follow-up CT",
                        "slice_count": 1,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 1.5,
                    },
                ],
                "prior_report": None,
                "slice_map": {"ct-pri": [0]},
                "demo_annotations": [],
            }
        ),
        encoding="utf-8",
    )

    settings = Settings(
        app_env="dev",
        demo_mode=True,
        auth_mode="dev",
        session_secret="p6-full-stack-secret",
        image_provider="mock",
        allow_mock_inference=True,
    )
    app = create_app(
        settings=settings,
        case_store=CaseStore(mode="local", local_cases_dir=tmp_path),
        db=Database(":memory:"),
        pipeline=TestPipeline(allow_mock_inference=True),
        frontend_dist=FRONTEND_DIST if (FRONTEND_DIST / "index.html").is_file() else None,
    )

    csrf = {CSRF_HEADER_NAME: CSRF_HEADER_VALUE}
    with TestClient(app) as client:
        if (FRONTEND_DIST / "index.html").is_file():
            root_html = client.get("/")
            assert root_html.status_code == 200
            assert "Second Opinion" in root_html.text
            assert not re.search(r"AIza[0-9A-Za-z_-]{35}", root_html.text)

            spa_login = client.get("/login")
            assert spa_login.status_code == 200
            assert "Second Opinion" in spa_login.text

        # Unauthenticated API still returns 401
        assert client.get("/api/cases").status_code == 401

        # Full authenticated flow: session -> cases -> run -> SSE -> review -> signout
        assert (
            client.post(
                "/api/session", json={"dev_user": "Dr. Meera Patel"}, headers=csrf
            ).status_code
            == 200
        )
        assert len(client.get("/api/cases").json()) == 1
        run_id = client.post("/api/runs", json={"case_id": "DEMO-CT-01"}, headers=csrf).json()[
            "run_id"
        ]
        sse = client.get(f"/api/runs/{run_id}/events")
        assert sse.status_code == 200
        assert '"type":"done"' in sse.text.replace(" ", "")

        res = client.get(f"/api/runs/{run_id}/result").json()
        decisions = [{"finding_id": f["finding_id"], "action": "accept"} for f in res["findings"]]
        saved = client.post(
            f"/api/runs/{run_id}/review",
            json={"decisions": decisions},
            headers=csrf,
        )
        assert saved.status_code == 200
        assert client.delete("/api/session", headers=csrf).status_code == 200
        assert client.get("/api/cases").status_code == 401
