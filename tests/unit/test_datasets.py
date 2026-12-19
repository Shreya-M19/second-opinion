"""Unit tests for D1 dataset preparation and prepared demo case manifests."""

import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, generate_uid

from app.schemas import Case

REPO_ROOT = Path(__file__).resolve().parents[2]
PREPARE_SCRIPT = REPO_ROOT / "datasets" / "scripts" / "prepare_case.py"
CASES_DIR = REPO_ROOT / "datasets" / "cases"


def _load_prepare_module():
    spec = importlib.util.spec_from_file_location("prepare_case", PREPARE_SCRIPT)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _write_synthetic_dicom(
    path: Path,
    *,
    patient_id: str,
    study_uid: str,
    series_uid: str,
    modality: str,
    study_date: str,
    z_pos: float = 0.0,
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = generate_uid()
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian

    ds = FileDataset(str(path), {}, file_meta=meta, preamble=b"\0" * 128)
    ds.PatientID = patient_id
    ds.PatientName = "Anon^Test"
    ds.StudyInstanceUID = study_uid
    ds.SeriesInstanceUID = series_uid
    ds.SOPClassUID = meta.MediaStorageSOPClassUID
    ds.SOPInstanceUID = meta.MediaStorageSOPInstanceUID
    ds.Modality = modality
    ds.StudyDate = study_date
    ds.BodyPartExamined = "CHEST"
    ds.Rows = 32
    ds.Columns = 32
    ds.SamplesPerPixel = 1
    ds.PhotometricInterpretation = "MONOCHROME2"
    ds.BitsAllocated = 16
    ds.BitsStored = 16
    ds.HighBit = 15
    ds.PixelRepresentation = 1 if modality == "CT" else 0
    if modality == "CT":
        ds.PixelSpacing = [0.7, 0.7]
        ds.SliceThickness = 2.5
        ds.ImagePositionPatient = [0.0, 0.0, z_pos]
        ds.RescaleSlope = 1.0
        ds.RescaleIntercept = -1000.0
        arr = np.full((32, 32), 400, dtype=np.int16)
    else:
        arr = np.full((32, 32), 1000, dtype=np.uint16)
    ds.PixelData = arr.tobytes()
    ds.save_as(str(path), enforce_file_format=True)


def test_prepare_case_validates_schema_dates_patients_and_strips_exif(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    mod = _load_prepare_module()
    raw_dir = tmp_path / "raw"
    cases_dir = tmp_path / "cases"
    monkeypatch.setattr(mod, "RAW_DIR", raw_dir)
    monkeypatch.setattr(mod, "CASES_DIR", cases_dir)

    s_pri_uid, ser_pri_uid = generate_uid(), generate_uid()
    s_cur_uid, ser_cur_uid = generate_uid(), generate_uid()
    for i, z in enumerate([10.0, 7.5, 5.0]):
        _write_synthetic_dicom(
            raw_dir / "pri" / f"{i}.dcm",
            patient_id="TCIA-001",
            study_uid=s_pri_uid,
            series_uid=ser_pri_uid,
            modality="CT",
            study_date="20230510",
            z_pos=z,
        )
    for i, z in enumerate([10.0, 8.0, 6.0, 4.0]):
        _write_synthetic_dicom(
            raw_dir / "cur" / f"{i}.dcm",
            patient_id="TCIA-001",
            study_uid=s_cur_uid,
            series_uid=ser_cur_uid,
            modality="CT",
            study_date="20241118",
            z_pos=z,
        )

    cfg_path = tmp_path / "DEMO-CT-01.yaml"
    cfg_path.write_text(
        """
title: "Chest CT · Follow-up"
reason_for_exam: "Interval follow-up"
studies:
  - study_id: "ct-pri"
    role: prior
    modality: CT
    raw_path: "pri"
    description: "Baseline CT"
  - study_id: "ct-cur"
    role: current
    modality: CT
    raw_path: "cur"
    description: "Follow-up CT"
""",
        encoding="utf-8",
    )

    manifest_path = mod.build_case("DEMO-CT-01", cfg_path)
    raw_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    public_case = Case.model_validate(raw_manifest)
    assert public_case.case_id == "DEMO-CT-01"
    assert len(public_case.slice_map["ct-pri"]) == 4
    assert all(0 <= idx < 3 for idx in public_case.slice_map["ct-pri"])

    # Check image counts and zero EXIF metadata
    jpgs = list((cases_dir / "DEMO-CT-01" / "ct-cur" / "lung").glob("*.jpg"))
    assert len(jpgs) == 4
    with Image.open(jpgs[0]) as img:
        assert not img.getexif()

    # Wrong date order must fail loudly
    bad_cfg = tmp_path / "bad_dates.yaml"
    bad_cfg.write_text(
        """
title: "Invalid dates"
reason_for_exam: "Test"
studies:
  - study_id: "ct-pri"
    role: prior
    modality: CT
    raw_path: "cur"
    description: "Newer labeled as prior"
  - study_id: "ct-cur"
    role: current
    modality: CT
    raw_path: "pri"
    description: "Older labeled as current"
""",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="not earlier"):
        mod.build_case("DEMO-BAD", bad_cfg)


def test_real_manifests_if_present() -> None:
    if not CASES_DIR.exists():
        return
    for manifest_path in CASES_DIR.glob("*/manifest.json"):
        raw = json.loads(manifest_path.read_text(encoding="utf-8"))
        validated = Case.model_validate(raw)
        current = next(s for s in validated.studies if s.study_id == validated.current_study_id)
        for prior_id in validated.prior_study_ids:
            prior = next(s for s in validated.studies if s.study_id == prior_id)
            if raw.get("tcia_date_clamped") and prior.modality.value == "XR":
                assert prior.date <= current.date
            else:
                assert prior.date < current.date
            if prior.modality.value == "CT" and current.modality.value == "CT":
                assert len(validated.slice_map[prior_id]) == current.slice_count
