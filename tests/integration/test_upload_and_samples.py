"""Exhaustive tests for the 8 TCIA sample cases, PatientSummary, and POST /api/cases/upload."""

from __future__ import annotations

import io
import zipfile
from pathlib import Path

import numpy as np
import pydicom
from fastapi.testclient import TestClient
from PIL import Image
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import CTImageStorage, ExplicitVRLittleEndian, generate_uid

from app.config import Settings
from app.main import create_app
from app.runs.engine import TestPipeline
from app.storage.case_store import CaseStore
from app.storage.db import Database
from app.tools.studies import get_prior_studies, validate_pair

CSRF = {"X-Requested-With": "SecondOpinion"}


def _make_dicom_ct_bytes(
    *,
    patient_id: str = "PT-TEST-01",
    study_date: str = "20240115",
    z_mm: float = -120.0,
    instance_num: int = 1,
    body_part: str = "CHEST",
) -> bytes:
    file_meta = FileMetaDataset()
    file_meta.MediaStorageSOPClassUID = CTImageStorage
    file_meta.MediaStorageSOPInstanceUID = generate_uid()
    file_meta.TransferSyntaxUID = ExplicitVRLittleEndian

    buf = io.BytesIO()
    ds = FileDataset(buf, {}, file_meta=file_meta, preamble=b"\0" * 128)
    ds.PatientID = patient_id
    ds.Modality = "CT"
    ds.StudyDate = study_date
    ds.BodyPartExamined = body_part
    ds.StudyInstanceUID = generate_uid()
    ds.SeriesInstanceUID = generate_uid()
    ds.SOPClassUID = file_meta.MediaStorageSOPClassUID
    ds.SOPInstanceUID = file_meta.MediaStorageSOPInstanceUID
    ds.InstanceNumber = instance_num
    ds.ImagePositionPatient = [0.0, 0.0, z_mm]
    ds.PixelSpacing = [0.72, 0.72]
    ds.SliceThickness = 2.0
    ds.Rows = 32
    ds.Columns = 32
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1
    ds.RescaleSlope = 1.0
    ds.RescaleIntercept = -1024.0

    arr = np.full((32, 32), 400, dtype=np.int16)
    arr[12:20, 12:20] = 950
    ds.PixelData = arr.tobytes()
    pydicom.dcmwrite(buf, ds)
    return buf.getvalue()


def _make_png_bytes(val: int = 140) -> bytes:
    arr = np.full((64, 64), val, dtype=np.uint8)
    buf = io.BytesIO()
    Image.fromarray(arr, mode="L").save(buf, format="PNG")
    return buf.getvalue()


def test_all_eight_prepared_tcia_cases_valid_and_comparable() -> None:
    store = CaseStore(mode="local")
    summaries = store.list_cases()
    case_ids = {c.case_id for c in summaries}
    expected = {
        "DEMO-CT-01",
        "DEMO-CT-02",
        "DEMO-CT-03",
        "DEMO-CT-04",
        "DEMO-MX-01",
        "DEMO-MX-02",
        "DEMO-MX-03",
        "DEMO-MX-04",
    }
    assert expected.issubset(case_ids)

    for cid in sorted(expected):
        pub = store.get_case(cid)
        assert pub.patient is not None
        assert pub.patient.display_id
        dumped = pub.model_dump()
        assert "ground_truth" not in dumped
        assert "demo_annotations" not in dumped

        priors = get_prior_studies(cid, store)
        assert len(priors) >= 1
        if cid == "DEMO-CT-02":
            assert len(priors) == 2

        internal = store.load_case_internal(cid)
        cur = next(s for s in internal.studies if s.study.study_id == internal.current_study_id)
        for p_item in internal.studies:
            if p_item.study.role.value == "prior":
                verdict = validate_pair(cur, p_item)
                assert verdict["ok"] is True, f"{cid} failed validate_pair: {verdict}"


def test_upload_dicom_and_zip_cases_plus_guardrails(tmp_path: Path) -> None:
    cases_dir = tmp_path / "cases"
    cases_dir.mkdir()
    settings = Settings(
        app_env="dev",
        demo_mode=True,
        auth_mode="dev",
        session_secret="upload-test-secret",
    )
    app = create_app(
        settings=settings,
        db=Database(tmp_path / "test.db"),
        case_store=CaseStore(mode="local", local_cases_dir=cases_dir),
        pipeline=TestPipeline(allow_mock_inference=True),
    )

    with TestClient(app) as client:
        # Unauthenticated rejected
        r_unauth = client.post("/api/cases/upload", headers=CSRF)
        assert r_unauth.status_code == 401

        # Sign in
        r_login = client.post("/api/session", json={"dev_user": "Dr. Shreya"}, headers=CSRF)
        assert r_login.status_code == 200

        # Missing CSRF rejected
        r_csrf = client.post("/api/cases/upload", data={"title": "No CSRF"})
        assert r_csrf.status_code == 403

        # 1. Valid DICOM CT-vs-CT upload + run comparison
        pri_s0 = _make_dicom_ct_bytes(study_date="20240210", z_mm=-50.0, instance_num=1)
        pri_s1 = _make_dicom_ct_bytes(study_date="20240210", z_mm=-52.0, instance_num=2)
        cur_s0 = _make_dicom_ct_bytes(study_date="20250210", z_mm=-50.0, instance_num=1)
        cur_s1 = _make_dicom_ct_bytes(study_date="20250210", z_mm=-52.0, instance_num=2)

        r_up = client.post(
            "/api/cases/upload",
            headers=CSRF,
            data={
                "title": "Uploaded Longitudinal CT",
                "patient_display_id": "PT-7788",
                "patient_label": "Thoracic Clinic Patient",
                "patient_age_sex": "61 yrs · M",
                "reason_for_exam": "Follow-up chest CT after 12 months.",
                "prior_modality": "CT",
                "current_modality": "CT",
                "prior_report_text": "Small 5 mm right upper lobe pulmonary nodule.",
            },
            files=[
                ("prior_files", ("pri_1.dcm", pri_s0, "application/dicom")),
                ("prior_files", ("pri_2.dcm", pri_s1, "application/dicom")),
                ("current_files", ("cur_1.dcm", cur_s0, "application/dicom")),
                ("current_files", ("cur_2.dcm", cur_s1, "application/dicom")),
            ],
        )
        assert r_up.status_code == 201, r_up.text
        created = r_up.json()
        assert created["case_id"].startswith("UPLOAD-")
        assert created["patient"]["display_id"] == "PT-7788"
        assert created["patient"]["age_sex"] == "61 yrs · M"
        assert created["prior_report"]["text"].startswith("Small 5 mm")

        # Fetch rendered JPEG slice (confirming clean image serving)
        cur_id = created["current_study_id"]
        r_slice = client.get(f"/api/studies/{cur_id}/slices/0?window=lung")
        assert r_slice.status_code == 200
        assert r_slice.headers["content-type"] == "image/jpeg"

        # Start comparison run on the uploaded case
        r_run = client.post("/api/runs", json={"case_id": created["case_id"]}, headers=CSRF)
        assert r_run.status_code == 200
        assert r_run.json()["run_id"].startswith("run-")

        # 2. Valid ZIP archive XR -> CT upload
        zip_buf = io.BytesIO()
        with zipfile.ZipFile(zip_buf, "w") as zf:
            zf.writestr("slice_01.png", _make_png_bytes(110))
            zf.writestr("slice_02.png", _make_png_bytes(160))

        r_zip = client.post(
            "/api/cases/upload",
            headers=CSRF,
            data={
                "title": "Uploaded XR to CT",
                "patient_display_id": "PT-8899",
                "prior_modality": "XR",
                "current_modality": "CT",
                "prior_date": "2024-03-01",
                "current_date": "2025-03-01",
            },
            files=[
                ("prior_files", ("cxr.png", _make_png_bytes(130), "image/png")),
                ("current_files", ("ct_slices.zip", zip_buf.getvalue(), "application/zip")),
            ],
        )
        assert r_zip.status_code == 201, r_zip.text
        xr_case = r_zip.json()
        pri_xr_id = xr_case["prior_study_ids"][0]
        assert client.get(f"/api/studies/{pri_xr_id}/image").status_code == 200

        # 3. Guardrail: Cross-patient DICOM mismatch rejected
        bad_cur = _make_dicom_ct_bytes(patient_id="DIFFERENT-PATIENT", study_date="20250501")
        r_mismatch = client.post(
            "/api/cases/upload",
            headers=CSRF,
            data={"prior_modality": "CT", "current_modality": "CT"},
            files=[
                ("prior_files", ("pri.dcm", pri_s0, "application/dicom")),
                ("current_files", ("cur.dcm", bad_cur, "application/dicom")),
            ],
        )
        assert r_mismatch.status_code == 400
        assert r_mismatch.json()["message_key"] == "not_comparable"

        # 4. Guardrail: Non-thoracic body part rejected
        brain_dcm = _make_dicom_ct_bytes(body_part="BRAIN", study_date="20250501")
        r_brain = client.post(
            "/api/cases/upload",
            headers=CSRF,
            data={"prior_modality": "CT", "current_modality": "CT"},
            files=[
                ("prior_files", ("pri.dcm", pri_s0, "application/dicom")),
                ("current_files", ("cur.dcm", brain_dcm, "application/dicom")),
            ],
        )
        assert r_brain.status_code == 400

        # 5. Guardrail: Prior CT date not earlier than current CT date rejected
        r_dates = client.post(
            "/api/cases/upload",
            headers=CSRF,
            data={
                "prior_modality": "CT",
                "current_modality": "CT",
                "prior_date": "2025-08-01",
                "current_date": "2025-01-01",
            },
            files=[
                ("prior_files", ("pri.png", _make_png_bytes(), "image/png")),
                ("current_files", ("cur.png", _make_png_bytes(), "image/png")),
            ],
        )
        assert r_dates.status_code == 400


def test_pbkdf2_register_login_and_session_verification(tmp_path: Path) -> None:
    settings = Settings(
        app_env="dev",
        demo_mode=True,
        auth_mode="dev",
        session_secret="auth-layer-test-secret",
    )
    app = create_app(
        settings=settings,
        db=Database(tmp_path / "auth.db"),
        case_store=CaseStore(mode="local", local_cases_dir=tmp_path),
        pipeline=TestPipeline(allow_mock_inference=True),
    )

    with TestClient(app) as client:
        # Unauthenticated GET /api/session returns 401
        assert client.get("/api/session").status_code == 401

        # Seeded clinician account works with exact password, fails with wrong password
        r_bad = client.post(
            "/api/auth/login",
            headers=CSRF,
            json={"email": "radiologist@bioimagent.med", "password": "wrong-password"},
        )
        assert r_bad.status_code == 401

        r_seed = client.post(
            "/api/auth/login",
            headers=CSRF,
            json={"email": "radiologist@bioimagent.med", "password": "BioImAgent2026"},
        )
        assert r_seed.status_code == 200
        assert r_seed.json()["reviewer_name"] == "Dr. Meera Patel"
        assert r_seed.json()["auth_method"] == "password"

        # GET /api/session verifies signed httpOnly cookie
        r_me = client.get("/api/session")
        assert r_me.status_code == 200
        assert r_me.json()["email"] == "radiologist@bioimagent.med"

        # Register a brand-new clinician account
        r_reg = client.post(
            "/api/auth/register",
            headers=CSRF,
            json={
                "email": "dr.shreya@hospital.org",
                "password": "SecurePass99!",
                "reviewer_name": "Dr. Shreya Sancheti",
                "role": "Thoracic Radiologist",
                "institution": "Pune Medical Center",
            },
        )
        assert r_reg.status_code == 201, r_reg.text
        body = r_reg.json()
        assert body["reviewer_name"] == "Dr. Shreya Sancheti"
        assert body["role"] == "Thoracic Radiologist"

        # Duplicate registration rejected with 409
        r_dup = client.post(
            "/api/auth/register",
            headers=CSRF,
            json={
                "email": "dr.shreya@hospital.org",
                "password": "SecurePass99!",
                "reviewer_name": "Dr. Shreya Sancheti",
            },
        )
        assert r_dup.status_code == 409

        # Sign out clears session
        assert client.delete("/api/session", headers=CSRF).status_code == 200
        assert client.get("/api/session").status_code == 401

        # Sign back in with newly registered password
        r_login = client.post(
            "/api/auth/login",
            headers=CSRF,
            json={"email": "dr.shreya@hospital.org", "password": "SecurePass99!"},
        )
        assert r_login.status_code == 200
        assert r_login.json()["reviewer_name"] == "Dr. Shreya Sancheti"
