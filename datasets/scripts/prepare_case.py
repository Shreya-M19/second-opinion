#!/usr/bin/env python3
"""Prepare a de-identified demo case (DEMO-CT-01 or DEMO-MX-01) from TCIA DICOM.

Usage:
  uv run --directory backend python ../datasets/scripts/prepare_case.py \\
    DEMO-CT-01 --config ../datasets/annotations/DEMO-CT-01.yaml

The YAML config must explicitly specify confirmed study series paths, roles,
descriptions, reason_for_exam, and optional demo_annotations / ground_truth.
Refuses to pair different patients, refuses non-earlier priors, and strips all
DICOM metadata from output JPEGs.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np
import pydicom
import yaml
from PIL import Image
from pydicom.pixels import apply_voi_lut

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = REPO_ROOT / "datasets" / "raw"
CASES_DIR = REPO_ROOT / "datasets" / "cases"

CT_WINDOWS = {
    "lung": (1500.0, -600.0),
    "soft": (400.0, 40.0),
}


def _patient_key(ds: pydicom.Dataset) -> str:
    return hashlib.sha256(str(getattr(ds, "PatientID", "")).encode("utf-8")).hexdigest()[:12]


def _parse_date(date_str: str) -> str:
    dt = datetime.strptime(date_str, "%Y%m%d")
    return dt.strftime("%Y-%m-%d")


def _window_hu(arr: np.ndarray, width: float, level: float) -> np.ndarray:
    low = level - width / 2.0
    high = level + width / 2.0
    clipped = np.clip(arr, low, high)
    scaled = (clipped - low) / (high - low) * 255.0
    return np.clip(scaled, 0, 255).astype(np.uint8)


def _save_jpeg_clean(img: Image.Image, path: Path, quality: int = 90) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # Converting via fresh RGB/L array guarantees zero EXIF/DICOM metadata
    clean = Image.fromarray(np.asarray(img.convert("L")))
    clean.save(path, format="JPEG", quality=quality)


def _load_series_datasets(series_dir: Path) -> list[pydicom.Dataset]:
    datasets: list[pydicom.Dataset] = []
    for f in sorted(series_dir.iterdir()):
        if not f.is_file() or f.name.startswith(".") or f.suffix.lower() == ".xml":
            continue
        try:
            ds = pydicom.dcmread(f, force=True)
            if "PixelData" in ds:
                datasets.append(ds)
        except Exception:
            continue
    if not datasets:
        raise ValueError(f"No readable DICOM images found in {series_dir}")
    return datasets


def _prepare_ct(series_dir: Path, study_out: Path) -> tuple[dict[str, Any], list[float], str]:
    datasets = _load_series_datasets(series_dir)

    def _z(ds: pydicom.Dataset) -> float:
        ipp = getattr(ds, "ImagePositionPatient", None)
        if ipp is not None and len(ipp) >= 3:
            return float(ipp[2])
        return float(getattr(ds, "InstanceNumber", 0))

    # Superior -> inferior (descending z)
    datasets.sort(key=_z, reverse=True)
    z_positions = [_z(ds) for ds in datasets]
    first = datasets[0]
    patient_key = _patient_key(first)

    body_part = str(getattr(first, "BodyPartExamined", "")).upper()
    if (
        body_part
        and "CHEST" not in body_part
        and "THORAX" not in body_part
        and "LUNG" not in body_part
    ):
        raise ValueError(f"Expected chest CT in {series_dir}, got BodyPartExamined={body_part!r}")

    spacing = getattr(first, "PixelSpacing", None)
    if spacing is None or len(spacing) < 2:
        raise ValueError(f"Missing PixelSpacing in CT series {series_dir}")

    for idx, ds in enumerate(datasets):
        slope = float(getattr(ds, "RescaleSlope", 1.0))
        intercept = float(getattr(ds, "RescaleIntercept", 0.0))
        hu = ds.pixel_array.astype(np.float32) * slope + intercept
        for win_name, (width, level) in CT_WINDOWS.items():
            img_arr = _window_hu(hu, width, level)
            img = Image.fromarray(img_arr).resize((512, 512), Image.Resampling.BILINEAR)
            _save_jpeg_clean(img, study_out / win_name / f"{idx:04d}.jpg", quality=90)

    meta = {
        "modality": "CT",
        "date": _parse_date(str(first.StudyDate)),
        "slice_count": len(datasets),
        "pixel_spacing_mm": [float(spacing[0]), float(spacing[1])],
        "slice_thickness_mm": float(getattr(first, "SliceThickness", 1.0)),
    }
    return meta, z_positions, patient_key


def _prepare_xr(series_dir: Path, study_out: Path) -> tuple[dict[str, Any], str]:
    datasets = _load_series_datasets(series_dir)
    if len(datasets) > 1:
        frontal = [
            d
            for d in datasets
            if str(getattr(d, "ViewPosition", "")).upper() in {"PA", "AP"}
        ]
        pool = frontal if frontal else datasets
        pool.sort(key=lambda d: int(getattr(d, "InstanceNumber", 1) or 1))
        ds = pool[0]
    else:
        ds = datasets[0]
    patient_key = _patient_key(ds)
    arr = apply_voi_lut(ds.pixel_array, ds).astype(np.float32)
    arr -= arr.min()
    max_val = arr.max()
    if max_val > 0:
        arr = arr / max_val * 255.0
    if str(getattr(ds, "PhotometricInterpretation", "")).upper() == "MONOCHROME1":
        arr = 255.0 - arr
    img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    img.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
    _save_jpeg_clean(img, study_out / "image.jpg", quality=90)
    meta = {
        "modality": "XR",
        "date": _parse_date(str(ds.StudyDate)),
        "slice_count": None,
        "pixel_spacing_mm": None,
        "slice_thickness_mm": None,
    }
    return meta, patient_key


def _nearest_z_map(current_z: list[float], prior_z: list[float]) -> list[int]:
    prior_arr = np.array(prior_z, dtype=np.float64)
    return [int(np.argmin(np.abs(prior_arr - cz))) for cz in current_z]


def build_case(case_id: str, config_path: Path) -> Path:
    cfg = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    case_out = CASES_DIR / case_id
    case_out.mkdir(parents=True, exist_ok=True)

    studies_out: list[dict[str, Any]] = []
    patient_keys: set[str] = set()
    z_by_study: dict[str, list[float]] = {}
    current_study: dict[str, Any] | None = None
    prior_ids: list[str] = []

    for entry in cfg["studies"]:
        study_id = entry["study_id"]
        role = entry["role"]
        modality = entry["modality"].upper()
        series_dir = (RAW_DIR / entry["raw_path"]).resolve()
        study_dir = case_out / study_id

        if modality == "CT":
            meta, z_pos, pkey = _prepare_ct(series_dir, study_dir)
            z_by_study[study_id] = z_pos
        elif modality == "XR":
            meta, pkey = _prepare_xr(series_dir, study_dir)
        else:
            raise ValueError(f"Unsupported modality: {modality}")

        patient_keys.add(pkey)
        record = {
            "study_id": study_id,
            "case_id": case_id,
            "role": role,
            "modality": meta["modality"],
            "date": meta["date"],
            "description": entry["description"],
            "slice_count": meta["slice_count"],
            "pixel_spacing_mm": meta["pixel_spacing_mm"],
            "slice_thickness_mm": meta["slice_thickness_mm"],
        }
        studies_out.append(record)
        if role == "current":
            current_study = record
        elif role == "prior":
            prior_ids.append(study_id)
        else:
            raise ValueError(f"Invalid role: {role}")

    if len(patient_keys) != 1:
        raise ValueError(f"Patient key mismatch across studies: {patient_keys}")
    if current_study is None:
        raise ValueError("Case config must define exactly one current study")
    if not prior_ids:
        raise ValueError("Case config must define at least one prior study")

    tcia_clamped = bool(cfg.get("tcia_date_clamped", False))
    slice_map: dict[str, list[int]] = {}
    for st in studies_out:
        if st["role"] == "prior":
            same_day_xr_ct_clamped = (
                tcia_clamped
                and st["modality"] == "XR"
                and current_study["modality"] == "CT"
                and st["date"] == current_study["date"]
            )
            if not same_day_xr_ct_clamped and st["date"] >= current_study["date"]:
                raise ValueError(
                    f"Prior study {st['study_id']} date {st['date']} is not earlier than "
                    f"current date {current_study['date']}"
                )
            if st["modality"] == "CT" and current_study["modality"] == "CT":
                slice_map[st["study_id"]] = _nearest_z_map(
                    z_by_study[current_study["study_id"]],
                    z_by_study[st["study_id"]],
                )

    manifest = {
        "case_id": case_id,
        "title": cfg["title"],
        "current_study_id": current_study["study_id"],
        "prior_study_ids": prior_ids,
        "reason_for_exam": cfg["reason_for_exam"],
        "patient": cfg.get("patient"),
        "studies": studies_out,
        "prior_report": cfg.get("prior_report"),
        "slice_map": slice_map,
        "slice_map_method": "nearest_z" if slice_map else None,
        "body_part": "chest",
        "patient_key": next(iter(patient_keys)),
        "tcia_date_clamped": tcia_clamped,
        "ground_truth": cfg.get("ground_truth", []),
        "demo_annotations": cfg.get("demo_annotations", []),
    }
    manifest_path = case_out / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare a demo case from TCIA DICOMs.")
    parser.add_argument("case_id", help="Canonical case ID (DEMO-CT-01 or DEMO-MX-01)")
    parser.add_argument("--config", required=True, type=Path, help="Path to YAML case config")
    args = parser.parse_args()
    out = build_case(args.case_id, args.config)
    print(f"Wrote {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
