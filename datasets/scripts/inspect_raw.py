#!/usr/bin/env python3
"""Inspect raw TCIA DICOM series in datasets/raw/ before preparing demo cases.

Prints a summary table per series with hashed patient key, modality, study date,
body part, series description, slice count, pixel spacing, and slice thickness.
Never writes or modifies files.
"""

from __future__ import annotations

import hashlib
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import pydicom

RAW_DIR = Path(__file__).resolve().parents[1] / "raw"


def _hash_patient_id(raw_id: str) -> str:
    return hashlib.sha256(raw_id.encode("utf-8")).hexdigest()[:12]


@dataclass
class SeriesSummary:
    patient_key: str
    study_uid: str
    series_uid: str
    modality: str
    study_date: str
    body_part: str
    description: str
    pixel_spacing: str
    slice_thickness: str
    count: int = 0
    sample_dir: str = ""
    extra_notes: list[str] = field(default_factory=list)


def scan_raw_dir(raw_dir: Path) -> list[SeriesSummary]:
    groups: dict[tuple[str, str], SeriesSummary] = {}
    for path in sorted(raw_dir.rglob("*")):
        if not path.is_file() or path.name.startswith("."):
            continue
        try:
            ds = pydicom.dcmread(path, stop_before_pixels=True, force=True)
        except Exception:
            continue
        study_uid = str(getattr(ds, "StudyInstanceUID", ""))
        series_uid = str(getattr(ds, "SeriesInstanceUID", ""))
        if not study_uid or not series_uid:
            continue
        key = (study_uid, series_uid)
        if key not in groups:
            raw_patient = str(getattr(ds, "PatientID", "unknown"))
            spacing = getattr(ds, "PixelSpacing", None)
            spacing_str = (
                f"{float(spacing[0]):.3f}x{float(spacing[1]):.3f}"
                if spacing and len(spacing) >= 2
                else "-"
            )
            thickness = getattr(ds, "SliceThickness", None)
            thickness_str = f"{float(thickness):.2f}" if thickness is not None else "-"
            groups[key] = SeriesSummary(
                patient_key=_hash_patient_id(raw_patient),
                study_uid=study_uid,
                series_uid=series_uid,
                modality=str(getattr(ds, "Modality", "?")),
                study_date=str(getattr(ds, "StudyDate", "?")),
                body_part=str(getattr(ds, "BodyPartExamined", "?")),
                description=str(getattr(ds, "SeriesDescription", ""))[:40],
                pixel_spacing=spacing_str,
                slice_thickness=thickness_str,
                sample_dir=str(path.parent.relative_to(raw_dir)),
            )
        groups[key].count += 1

    rows = sorted(
        groups.values(),
        key=lambda r: (r.patient_key, r.study_date, r.modality, r.series_uid),
    )
    return rows


def main() -> int:
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else RAW_DIR
    if not target.exists():
        print(f"Raw directory does not exist: {target}")
        return 1
    rows = scan_raw_dir(target)
    if not rows:
        print(f"No DICOM series found under {target}. Download TCIA subjects there first.")
        return 0
    by_patient: dict[str, int] = defaultdict(int)
    for r in rows:
        by_patient[r.patient_key] += 1

    header = (
        f"{'PATIENT_KEY':<13} {'MOD':<4} {'DATE':<10} {'BODY':<8} "
        f"{'SLICES':>6} {'SPACING':<14} {'THICK':>6} {'DESCRIPTION':<40} PATH"
    )
    print(header)
    print("-" * len(header))
    for r in rows:
        print(
            f"{r.patient_key:<13} {r.modality:<4} {r.study_date:<10} {r.body_part:<8} "
            f"{r.count:>6} {r.pixel_spacing:<14} {r.slice_thickness:>6} "
            f"{r.description:<40} {r.sample_dir}"
        )
    print(f"\nFound {len(rows)} series across {len(by_patient)} patient key(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
