"""Unit tests for P2 backend tools, preprocessing, verification rules, guard, and SQLite audit."""

import sqlite3
from datetime import date
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from pydantic import BaseModel

from app.imaging.preprocess import build_slabs, load_xray_jpeg
from app.schemas import (
    ChangeType,
    ComparisonType,
    EvidenceRef,
    Finding,
    Laterality,
    Modality,
    Study,
    StudyRole,
)
from app.schemas.guard import SchemaError, parse_or_repair
from app.storage.case_store import InternalStudy
from app.storage.db import Database
from app.tools.measure import measure, measure_pair
from app.tools.studies import validate_pair
from app.verification.rules import (
    change_type_allowed,
    evidence_exists,
    evidence_slices_in_range,
    laterality_consistent,
    no_diagnostic_words,
    no_size_claims_for_xr_ct,
    sizes_from_measure_tool,
    verify_finding,
)


def _make_study(
    *,
    study_id: str = "s1",
    role: StudyRole = StudyRole.CURRENT,
    modality: Modality = Modality.CT,
    study_date: date = date(2025, 6, 1),
    patient_key: str = "pat123",
    body_part: str = "chest",
    spacing: tuple[float, float] | None = (0.7, 0.7),
) -> InternalStudy:
    return InternalStudy(
        study=Study(
            study_id=study_id,
            case_id="DEMO-CT-01",
            role=role,
            modality=modality,
            date=study_date,
            description="Chest scan",
            slice_count=64 if modality == Modality.CT else None,
            pixel_spacing_mm=spacing if modality == Modality.CT else None,
            slice_thickness_mm=1.25 if modality == Modality.CT else None,
        ),
        patient_key=patient_key,
        body_part=body_part,
    )


def test_validate_pair_ct_ct_and_xr_ct() -> None:
    cur = _make_study(study_id="cur", study_date=date(2025, 6, 1))
    prior_ct = _make_study(study_id="pri_ct", role=StudyRole.PRIOR, study_date=date(2024, 6, 1))
    prior_xr = _make_study(
        study_id="pri_xr",
        role=StudyRole.PRIOR,
        modality=Modality.XR,
        study_date=date(2024, 3, 1),
        spacing=None,
    )

    res_ct = validate_pair(cur, prior_ct)
    assert res_ct["ok"] is True
    assert res_ct["comparison_type"] == ComparisonType.CT_CT

    res_xr = validate_pair(cur, prior_xr)
    assert res_xr["ok"] is True
    assert res_xr["comparison_type"] == ComparisonType.XR_CT


def test_validate_pair_rejects_bad_patient_date_body_and_spacing() -> None:
    cur = _make_study(study_id="cur", study_date=date(2025, 6, 1))
    wrong_pat = _make_study(
        study_id="p1", role=StudyRole.PRIOR, study_date=date(2024, 1, 1), patient_key="other"
    )
    later_date = _make_study(study_id="p2", role=StudyRole.PRIOR, study_date=date(2025, 7, 1))
    non_chest = _make_study(
        study_id="p3", role=StudyRole.PRIOR, study_date=date(2024, 1, 1), body_part="abdomen"
    )
    no_spacing = InternalStudy(
        study=Study(
            study_id="p4",
            case_id="DEMO-CT-01",
            role=StudyRole.PRIOR,
            modality=Modality.CT,
            date=date(2024, 1, 1),
            description="No spacing CT",
            slice_count=30,
            pixel_spacing_mm=None,
        ),
        patient_key="pat123",
        body_part="chest",
    )

    assert "different_patient" in validate_pair(cur, wrong_pat)["reasons"]
    assert "prior_not_earlier" in validate_pair(cur, later_date)["reasons"]
    assert "not_chest" in validate_pair(cur, non_chest)["reasons"]
    assert "missing_pixel_spacing" in validate_pair(cur, no_spacing)["reasons"]


def test_measure_and_edge_cases() -> None:
    # 512 px * 0.5 mm/px = 256 mm full width; 0.1 delta = 25.6 mm
    m = measure((0.5, 0.5), (512, 512), (0.2, 0.5), (0.3, 0.5))
    assert m.source == "measure_tool"
    assert m.current_mm == pytest.approx(25.6, abs=0.05)

    paired = measure_pair(
        (0.5, 0.5),
        (512, 512),
        (0.2, 0.5),
        (0.22, 0.5),
        (0.5, 0.5),
        (512, 512),
        (0.2, 0.5),
        (0.24, 0.5),
    )
    assert paired.prior_mm == pytest.approx(5.12, abs=0.05)
    assert paired.current_mm == pytest.approx(10.24, abs=0.05)

    with pytest.raises(ValueError, match="within \\[0, 1\\]"):
        measure((0.5, 0.5), (512, 512), (-0.1, 0.5), (0.3, 0.5))

    with pytest.raises(ValueError, match="pixel_spacing_mm"):
        measure(None, (512, 512), (0.1, 0.1), (0.2, 0.2))


def _sample_finding(**overrides: object) -> Finding:
    base: dict[str, object] = {
        "finding_id": "A",
        "title": "Right upper lobe nodule",
        "region": "right upper lobe",
        "laterality": Laterality.RIGHT,
        "change_type": ChangeType.NEW,
        "detail": "New solid nodular opacity in the right upper lobe.",
        "evidence": [EvidenceRef(study_role=StudyRole.CURRENT, study_id="ct_cur", slice_index=12)],
        "measurement": None,
    }
    base.update(overrides)
    return Finding(**base)  # type: ignore[arg-type]


def test_verification_rules_comprehensive() -> None:
    slices = {"ct_cur": 40, "ct_pri": 40, "xr_pri": None}
    valid = _sample_finding()
    assert all(r.passed for r in verify_finding(valid, ComparisonType.CT_CT, slices))

    # Out-of-range slice
    bad_slice = _sample_finding(
        evidence=[EvidenceRef(study_role=StudyRole.CURRENT, study_id="ct_cur", slice_index=99)]
    )
    assert not evidence_slices_in_range(bad_slice, slices).passed

    # Laterality mismatch
    bad_lat = _sample_finding(laterality=Laterality.RIGHT, detail="Opacity in the left lower lobe.")
    assert not laterality_consistent(bad_lat).passed

    # Larger without measurement
    unmeasured_larger = _sample_finding(change_type=ChangeType.LARGER, measurement=None)
    assert not sizes_from_measure_tool(unmeasured_larger).passed

    # xr_ct rules
    xr_finding = _sample_finding(
        change_type=ChangeType.NOT_SEEN_BEFORE,
        detail="Opacity is 7 mm in the right upper zone.",
        evidence=[EvidenceRef(study_role=StudyRole.PRIOR, study_id="xr_pri", slice_index=None)],
    )
    assert change_type_allowed(xr_finding, ComparisonType.XR_CT).passed
    assert not no_size_claims_for_xr_ct(xr_finding, ComparisonType.XR_CT).passed
    assert not change_type_allowed(valid, ComparisonType.XR_CT).passed

    # Diagnostic words blocked
    diag = _sample_finding(detail="Suspicious for malignant carcinoma in right upper lobe.")
    assert not no_diagnostic_words(diag).passed
    assert evidence_exists(valid).passed


class _DummyOut(BaseModel):
    count: int


def test_parse_or_repair_single_attempt() -> None:
    calls = 0

    def _repair_ok(_raw: str, _err: str) -> str:
        nonlocal calls
        calls += 1
        return '{"count": 3}'

    out = parse_or_repair("not json", _DummyOut, _repair_ok)
    assert out.count == 3
    assert calls == 1

    def _repair_bad(_raw: str, _err: str) -> str:
        return "still broken"

    with pytest.raises(SchemaError):
        parse_or_repair("bad", _DummyOut, _repair_bad)


def test_preprocess_slabs_and_xray(tmp_path: Path) -> None:
    slice_dir = tmp_path / "ct_study"
    slice_dir.mkdir()
    for idx in range(12):
        arr = np.full((64, 64), idx * 10, dtype=np.uint8)
        Image.fromarray(arr).save(slice_dir / f"{idx:04d}.jpg", format="JPEG")

    slabs = build_slabs(
        slice_dir, slab_mm=10, max_slabs=4, study_id="ct_cur", slice_thickness_mm=2.5
    )
    assert 1 <= len(slabs) <= 4
    assert slabs[0].image_id == "ct_cur_slab_00"
    assert slabs[0].jpeg_bytes[:2] == b"\xff\xd8"

    xr_path = tmp_path / "xray.jpg"
    Image.fromarray(np.full((800, 600), 128, dtype=np.uint8)).save(xr_path, format="JPEG")
    xr = load_xray_jpeg(xr_path, image_id="xr_01")
    assert xr.image_id == "xr_01"
    assert max(xr.width, xr.height) <= 1024


def test_sqlite_audit_is_append_only_and_mirrors_to_gcs() -> None:
    mirrored: list[str] = []

    def _fake_uploader(path: str, _data: bytes, _ctype: str) -> None:
        mirrored.append(path)

    db = Database(":memory:", report_uploader=_fake_uploader)
    audit_id = db.append_audit("unit_test", "dr.test", {"ok": True}, run_id="run-1")
    assert audit_id == 1
    assert any(p.startswith("reports/audit/run-1_") for p in mirrored)

    with pytest.raises(sqlite3.IntegrityError, match="audit is append-only"):
        db.execute_raw("UPDATE audit SET actor = 'tampered' WHERE id = ?", (audit_id,))

    with pytest.raises(sqlite3.IntegrityError, match="audit is append-only"):
        db.execute_raw("DELETE FROM audit WHERE id = ?", (audit_id,))
