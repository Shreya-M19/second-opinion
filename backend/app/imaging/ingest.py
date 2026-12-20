"""Safe DICOM (.dcm / .zip) and chest scan image (.png / .jpg) upload processor.

Strips all DICOM / EXIF headers by re-encoding raw pixel arrays to clean JPEGs,
validates thoracic modality & dates, computes z-slice alignment for CT-vs-CT,
and builds a ready-to-compare case manifest + asset map.
"""

from __future__ import annotations

import hashlib
import io
import uuid
import zipfile
from datetime import UTC, datetime
from datetime import date as DateType
from pathlib import Path
from typing import Any

import numpy as np
import pydicom
from PIL import Image
from pydicom.pixels import apply_voi_lut

MAX_FILES_PER_STUDY = 400
MAX_TOTAL_BYTES_PER_STUDY = 250 * 1024 * 1024  # 250 MB

CT_WINDOWS: dict[str, tuple[float, float]] = {
    "lung": (1500.0, -600.0),
    "soft": (400.0, 40.0),
}

_NON_CHEST_BODY_PARTS = {
    "BRAIN",
    "HEAD",
    "SKULL",
    "KNEE",
    "ANKLE",
    "FOOT",
    "WRIST",
    "HAND",
    "PELVIS",
    "PROSTATE",
}


class UploadValidationError(ValueError):
    """Raised when uploaded study files or metadata fail validation."""


def _encode_clean_jpeg(
    arr_u8: np.ndarray, size: tuple[int, int] | None = None, quality: int = 90
) -> bytes:
    img = Image.fromarray(np.asarray(arr_u8, dtype=np.uint8), mode="L")
    if size is not None and img.size != size:
        img = img.resize(size, Image.Resampling.BILINEAR)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return buf.getvalue()


def _window_hu(arr: np.ndarray, width: float, level: float) -> np.ndarray:
    low = level - width / 2.0
    high = level + width / 2.0
    clipped = np.clip(arr, low, high)
    scaled = (clipped - low) / (high - low) * 255.0
    return np.clip(scaled, 0, 255).astype(np.uint8)


def _expand_uploaded_blobs(raw_files: list[tuple[str, bytes]]) -> list[tuple[str, bytes]]:
    """Expand any .zip archives in memory while enforcing count and byte caps."""
    if not raw_files:
        raise UploadValidationError("No study files were provided.")

    expanded: list[tuple[str, bytes]] = []
    total_bytes = 0

    for filename, data in raw_files:
        if not data:
            continue
        name_lower = (filename or "file").lower()
        if name_lower.endswith(".zip"):
            try:
                zf = zipfile.ZipFile(io.BytesIO(data))
            except zipfile.BadZipFile as exc:
                raise UploadValidationError("Uploaded ZIP archive could not be read.") from exc
            for info in sorted(zf.infolist(), key=lambda i: i.filename):
                if info.is_dir():
                    continue
                parts = Path(info.filename).parts
                if any(p.startswith(".") or p == "__MACOSX" for p in parts):
                    continue
                base = Path(info.filename).name
                if base.lower().endswith((".xml", ".txt", ".csv", ".json", ".ds_store")):
                    continue
                if len(expanded) >= MAX_FILES_PER_STUDY:
                    raise UploadValidationError(
                        f"Too many slices in study (maximum {MAX_FILES_PER_STUDY})."
                    )
                total_bytes += info.file_size
                if total_bytes > MAX_TOTAL_BYTES_PER_STUDY:
                    raise UploadValidationError("Uploaded study exceeds maximum size limit.")
                expanded.append((base, zf.read(info.filename)))
        else:
            base = Path(filename or "slice").name
            if base.startswith(".") or base.lower().endswith(".xml"):
                continue
            if len(expanded) >= MAX_FILES_PER_STUDY:
                raise UploadValidationError(
                    f"Too many slices in study (maximum {MAX_FILES_PER_STUDY})."
                )
            total_bytes += len(data)
            if total_bytes > MAX_TOTAL_BYTES_PER_STUDY:
                raise UploadValidationError("Uploaded study exceeds maximum size limit.")
            expanded.append((base, data))

    if not expanded:
        raise UploadValidationError("No readable DICOM or image files found in upload.")
    return expanded


def _try_read_dicom(blob: bytes) -> pydicom.Dataset | None:
    try:
        ds = pydicom.dcmread(io.BytesIO(blob), force=True)
        if "PixelData" in ds:
            return ds
    except Exception:
        return None
    return None


def _try_read_greyscale_image(blob: bytes) -> np.ndarray | None:
    try:
        with Image.open(io.BytesIO(blob)) as im:
            return np.asarray(im.convert("L"), dtype=np.uint8)
    except Exception:
        return None


def _parse_dicom_date(raw_date: str | None) -> str | None:
    if not raw_date:
        return None
    cleaned = raw_date.strip()
    for fmt in ("%Y%m%d", "%Y-%m-%d"):
        try:
            return datetime.strptime(cleaned, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _nearest_z_map(current_z: list[float], prior_z: list[float]) -> list[int]:
    prior_arr = np.array(prior_z, dtype=np.float64)
    return [int(np.argmin(np.abs(prior_arr - cz))) for cz in current_z]


def _process_study_files(
    *,
    study_id: str,
    case_id: str,
    role: str,
    expected_modality: str,
    description: str,
    fallback_date: str | None,
    fallback_spacing_mm: float,
    fallback_thickness_mm: float,
    raw_files: list[tuple[str, bytes]],
) -> tuple[dict[str, Any], dict[str, bytes], list[float], str | None]:
    """Process one study and return (study_meta, asset_map, z_positions, dicom_patient_id)."""
    items = _expand_uploaded_blobs(raw_files)
    dicoms: list[pydicom.Dataset] = []
    rasters: list[tuple[str, np.ndarray]] = []

    for fname, blob in items:
        # Try raster image first if common image extension, otherwise try DICOM first
        ext = Path(fname).suffix.lower()
        if ext in {".png", ".jpg", ".jpeg", ".webp"}:
            arr = _try_read_greyscale_image(blob)
            if arr is not None:
                rasters.append((fname, arr))
                continue
        ds = _try_read_dicom(blob)
        if ds is not None:
            dicoms.append(ds)
            continue
        arr = _try_read_greyscale_image(blob)
        if arr is not None:
            rasters.append((fname, arr))

    if not dicoms and not rasters:
        raise UploadValidationError(
            f"Could not decode {role} study files as DICOM (.dcm) or standard images (.png/.jpg)."
        )

    assets: dict[str, bytes] = {}
    modality = expected_modality.upper()
    dicom_patient_id: str | None = None
    detected_date: str | None = None

    if dicoms:
        first_body = str(getattr(dicoms[0], "BodyPartExamined", "") or "").strip().upper()
        if first_body in _NON_CHEST_BODY_PARTS:
            raise UploadValidationError(f"Unsupported non-thoracic body part: {first_body}")

        raw_pid = str(getattr(dicoms[0], "PatientID", "") or "").strip()
        if raw_pid:
            dicom_patient_id = raw_pid
        detected_date = _parse_dicom_date(str(getattr(dicoms[0], "StudyDate", "") or ""))

        if modality == "XR":
            frontal = [
                d
                for d in dicoms
                if str(getattr(d, "ViewPosition", "")).upper() in {"PA", "AP"}
            ]
            pool = frontal if frontal else dicoms
            pool.sort(key=lambda d: int(getattr(d, "InstanceNumber", 1) or 1))
            ds = pool[0]
            arr_f = apply_voi_lut(ds.pixel_array, ds).astype(np.float32)
            arr_f -= arr_f.min()
            max_v = float(arr_f.max())
            if max_v > 0:
                arr_f = arr_f / max_v * 255.0
            if str(getattr(ds, "PhotometricInterpretation", "")).upper() == "MONOCHROME1":
                arr_f = 255.0 - arr_f
            pil = Image.fromarray(np.clip(arr_f, 0, 255).astype(np.uint8), mode="L")
            pil.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            assets[f"{study_id}/image.jpg"] = _encode_clean_jpeg(np.asarray(pil, dtype=np.uint8))
            study_date = fallback_date or detected_date or DateType.today().isoformat()
            meta = {
                "study_id": study_id,
                "case_id": case_id,
                "role": role,
                "modality": "XR",
                "date": study_date,
                "description": description,
                "slice_count": None,
                "pixel_spacing_mm": None,
                "slice_thickness_mm": None,
            }
            return meta, assets, [], dicom_patient_id

        # DICOM CT series
        def _z(d: pydicom.Dataset) -> float:
            ipp = getattr(d, "ImagePositionPatient", None)
            if ipp is not None and len(ipp) >= 3:
                return float(ipp[2])
            return -float(getattr(d, "InstanceNumber", 0) or 0)

        dicoms.sort(key=_z, reverse=True)
        z_positions = [_z(d) for d in dicoms]
        first = dicoms[0]
        spacing = getattr(first, "PixelSpacing", None)
        px_mm = (
            [float(spacing[0]), float(spacing[1])]
            if spacing is not None and len(spacing) >= 2
            else [fallback_spacing_mm, fallback_spacing_mm]
        )
        thick_mm = float(
            getattr(first, "SliceThickness", fallback_thickness_mm) or fallback_thickness_mm
        )

        for idx, ds in enumerate(dicoms):
            slope = float(getattr(ds, "RescaleSlope", 1.0))
            intercept = float(getattr(ds, "RescaleIntercept", 0.0))
            hu = ds.pixel_array.astype(np.float32) * slope + intercept
            for win_name, (width, level) in CT_WINDOWS.items():
                win_u8 = _window_hu(hu, width, level)
                assets[f"{study_id}/{win_name}/{idx:04d}.jpg"] = _encode_clean_jpeg(
                    win_u8, size=(512, 512)
                )

        study_date = fallback_date or detected_date or DateType.today().isoformat()
        meta = {
            "study_id": study_id,
            "case_id": case_id,
            "role": role,
            "modality": "CT",
            "date": study_date,
            "description": description,
            "slice_count": len(dicoms),
            "pixel_spacing_mm": px_mm,
            "slice_thickness_mm": thick_mm,
        }
        return meta, assets, z_positions, dicom_patient_id

    # Raster PNG/JPG fallback path
    rasters.sort(key=lambda item: item[0])
    study_date = fallback_date or DateType.today().isoformat()
    if modality == "XR":
        arr0 = rasters[0][1]
        pil = Image.fromarray(arr0, mode="L")
        pil.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
        assets[f"{study_id}/image.jpg"] = _encode_clean_jpeg(np.asarray(pil, dtype=np.uint8))
        meta = {
            "study_id": study_id,
            "case_id": case_id,
            "role": role,
            "modality": "XR",
            "date": study_date,
            "description": description,
            "slice_count": None,
            "pixel_spacing_mm": None,
            "slice_thickness_mm": None,
        }
        return meta, assets, [], None

    # Raster CT stack
    z_positions = [float(-i * fallback_thickness_mm) for i in range(len(rasters))]
    for idx, (_, arr_u8) in enumerate(rasters):
        lung_bytes = _encode_clean_jpeg(arr_u8, size=(512, 512))
        # Slightly higher contrast soft-tissue approximation for pre-rendered PNG/JPG slices
        arr_f = np.clip((arr_u8.astype(np.float32) - 128.0) * 1.25 + 120.0, 0, 255).astype(np.uint8)
        soft_bytes = _encode_clean_jpeg(arr_f, size=(512, 512))
        assets[f"{study_id}/lung/{idx:04d}.jpg"] = lung_bytes
        assets[f"{study_id}/soft/{idx:04d}.jpg"] = soft_bytes

    meta = {
        "study_id": study_id,
        "case_id": case_id,
        "role": role,
        "modality": "CT",
        "date": study_date,
        "description": description,
        "slice_count": len(rasters),
        "pixel_spacing_mm": [fallback_spacing_mm, fallback_spacing_mm],
        "slice_thickness_mm": fallback_thickness_mm,
    }
    return meta, assets, z_positions, None


def build_uploaded_case_bundle(
    *,
    title: str,
    patient_display_id: str,
    patient_label: str | None,
    patient_age_sex: str | None,
    reason_for_exam: str,
    prior_modality: str,
    current_modality: str,
    prior_date: str | None,
    current_date: str | None,
    prior_description: str | None,
    current_description: str | None,
    prior_report_text: str | None,
    pixel_spacing_mm: float = 0.70,
    slice_thickness_mm: float = 2.5,
    prior_files: list[tuple[str, bytes]],
    current_files: list[tuple[str, bytes]],
) -> tuple[str, dict[str, Any], dict[str, bytes]]:
    """Validate and process uploaded prior + current studies into (case_id, manifest, assets)."""
    p_mod = prior_modality.strip().upper()
    c_mod = current_modality.strip().upper()
    if c_mod != "CT" or p_mod not in {"CT", "XR"}:
        raise UploadValidationError(
            "Supported pairs are Chest CT vs Chest CT or Prior Chest X-ray vs Chest CT."
        )

    if pixel_spacing_mm <= 0 or slice_thickness_mm <= 0:
        raise UploadValidationError("Pixel spacing and slice thickness must be positive numbers.")

    short_id = uuid.uuid4().hex[:6].upper()
    stamp = datetime.now(UTC).strftime("%Y%m%d")
    case_id = f"UPLOAD-{stamp}-{short_id}"
    prior_study_id = f"{case_id.lower()}-pri"
    current_study_id = f"{case_id.lower()}-cur"

    p_date_clean = _parse_dicom_date(prior_date) if prior_date else None
    c_date_clean = _parse_dicom_date(current_date) if current_date else None
    if prior_date and not p_date_clean:
        raise UploadValidationError("Invalid prior study date format (expected YYYY-MM-DD).")
    if current_date and not c_date_clean:
        raise UploadValidationError("Invalid current study date format (expected YYYY-MM-DD).")

    prior_meta, prior_assets, prior_z, prior_dcm_pid = _process_study_files(
        study_id=prior_study_id,
        case_id=case_id,
        role="prior",
        expected_modality=p_mod,
        description=(prior_description or "").strip()
        or ("Prior Chest X-ray" if p_mod == "XR" else "Prior Chest CT"),
        fallback_date=p_date_clean,
        fallback_spacing_mm=pixel_spacing_mm,
        fallback_thickness_mm=slice_thickness_mm,
        raw_files=prior_files,
    )
    current_meta, current_assets, current_z, current_dcm_pid = _process_study_files(
        study_id=current_study_id,
        case_id=case_id,
        role="current",
        expected_modality=c_mod,
        description=(current_description or "").strip() or "Follow-up Chest CT",
        fallback_date=c_date_clean,
        fallback_spacing_mm=pixel_spacing_mm,
        fallback_thickness_mm=slice_thickness_mm,
        raw_files=current_files,
    )

    # Guard against accidental cross-patient DICOM pairing
    if prior_dcm_pid and current_dcm_pid and prior_dcm_pid != current_dcm_pid:
        raise UploadValidationError(
            "Uploaded prior and current DICOM series belong to different PatientID records."
        )

    p_dt = DateType.fromisoformat(prior_meta["date"])
    c_dt = DateType.fromisoformat(current_meta["date"])
    tcia_clamped = False
    if p_dt == c_dt and p_mod == "XR" and c_mod == "CT":
        tcia_clamped = True
    elif p_dt >= c_dt:
        raise UploadValidationError(
            f"Prior study date ({prior_meta['date']}) must be earlier than "
            f"current study date ({current_meta['date']})."
        )

    slice_map: dict[str, list[int]] = {}
    if p_mod == "CT" and c_mod == "CT" and current_z and prior_z:
        slice_map[prior_study_id] = _nearest_z_map(current_z, prior_z)

    clean_display_id = patient_display_id.strip()[:40] or f"PT-{short_id}"
    raw_key_seed = prior_dcm_pid or current_dcm_pid or clean_display_id
    patient_key = hashlib.sha256(raw_key_seed.encode("utf-8")).hexdigest()[:12]

    prior_report_obj: dict[str, str] | None = None
    if prior_report_text and prior_report_text.strip():
        prior_report_obj = {
            "study_id": prior_study_id,
            "text": prior_report_text.strip()[:2000],
            "source": "Uploaded prior report",
        }

    manifest: dict[str, Any] = {
        "case_id": case_id,
        "title": title.strip()[:120] or f"Uploaded Chest Follow-up ({clean_display_id})",
        "current_study_id": current_study_id,
        "prior_study_ids": [prior_study_id],
        "reason_for_exam": reason_for_exam.strip()[:300]
        or "Follow-up chest scan uploaded for longitudinal comparison.",
        "patient": {
            "display_id": clean_display_id,
            "label": (patient_label or "").strip()[:80] or f"Patient {clean_display_id}",
            "age_sex": (patient_age_sex or "").strip()[:40] or "De-identified",
            "cohort": "Uploaded Study Pair",
            "clinical_note": reason_for_exam.strip()[:160] or None,
        },
        "studies": [prior_meta, current_meta],
        "prior_report": prior_report_obj,
        "slice_map": slice_map,
        "slice_map_method": "nearest_z" if slice_map else None,
        "body_part": "chest",
        "patient_key": patient_key,
        "tcia_date_clamped": tcia_clamped,
        "ground_truth": [],
        "demo_annotations": [],
    }

    merged_assets = {**prior_assets, **current_assets}
    return case_id, manifest, merged_assets
