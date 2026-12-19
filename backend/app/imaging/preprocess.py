"""Imaging preprocessing helpers: axial MIP CT slabs and normalized X-ray JPEGs.

Never fabricates anatomy: missing directories or unreadable images raise explicit errors.
"""

import io
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

WINDOWS: dict[str, tuple[float, float]] = {
    "lung": (-600.0, 1500.0),  # (window_level, window_width)
    "soft": (40.0, 400.0),
}


@dataclass(frozen=True)
class SlabData:
    image_id: str
    slab_index: int
    center_slice_index: int
    start_slice: int
    end_slice: int
    slice_indices: list[int]
    width: int
    height: int
    jpeg_bytes: bytes


@dataclass(frozen=True)
class XrayImage:
    image_id: str
    width: int
    height: int
    jpeg_bytes: bytes


def window_to_uint8(hu: np.ndarray, window: str = "lung") -> np.ndarray:
    """Apply CT windowing (``lung`` or ``soft``) and convert to ``uint8``."""
    if window not in WINDOWS:
        raise ValueError(f"Unsupported CT window: {window}")
    level, width = WINDOWS[window]
    lower = level - width / 2.0
    upper = level + width / 2.0
    clipped = np.clip(hu.astype(np.float32), lower, upper)
    scaled = (clipped - lower) / (upper - lower) * 255.0
    return np.clip(scaled, 0.0, 255.0).astype(np.uint8)


def _encode_jpeg(array_u8: np.ndarray, max_px: int, quality: int = 85) -> tuple[int, int, bytes]:
    img = Image.fromarray(array_u8)
    if img.mode not in {"L", "RGB"}:
        img = img.convert("L")
    w, h = img.size
    if max(w, h) > max_px:
        scale = max_px / float(max(w, h))
        new_size = (max(1, round(w * scale)), max(1, round(h * scale)))
        img = img.resize(new_size, Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return img.size[0], img.size[1], buf.getvalue()


def _load_dicom_hu(path: Path) -> tuple[np.ndarray, float, int]:
    import pydicom

    ds = pydicom.dcmread(str(path))
    arr = ds.pixel_array.astype(np.float32)
    slope = float(getattr(ds, "RescaleSlope", 1.0))
    intercept = float(getattr(ds, "RescaleIntercept", 0.0))
    hu = arr * slope + intercept
    thickness = float(getattr(ds, "SliceThickness", 1.0) or 1.0)
    instance_num = int(getattr(ds, "InstanceNumber", 0) or 0)
    return hu, thickness, instance_num


def _resolve_indices(
    slice_map_or_indices: dict[str, list[int]] | list[int] | None, total: int
) -> list[int]:
    if slice_map_or_indices is None:
        return list(range(total))
    if isinstance(slice_map_or_indices, dict):
        indices = sorted({int(idx) for group in slice_map_or_indices.values() for idx in group})
    else:
        indices = sorted({int(idx) for idx in slice_map_or_indices})
    if not indices:
        return list(range(total))
    for idx in indices:
        if idx < 0 or idx >= total:
            raise IndexError(f"Slice index {idx} out of range (0..{total - 1})")
    return indices


def _group_into_slabs(indices: list[int], slices_per_slab: int, max_slabs: int) -> list[list[int]]:
    step = max(1, slices_per_slab)
    groups = [indices[i : i + step] for i in range(0, len(indices), step)]
    if len(groups) <= max_slabs:
        return groups
    # Merge evenly to respect max_slabs while preserving slice order.
    chunks = np.array_split(np.array(indices, dtype=int), max_slabs)
    return [chunk.tolist() for chunk in chunks if len(chunk) > 0]


def build_slabs(
    study_dir: Path | str,
    slice_map_or_indices: dict[str, list[int]] | list[int] | None = None,
    slab_mm: int = 10,
    max_slabs: int = 24,
    *,
    study_id: str | None = None,
    slice_thickness_mm: float | None = None,
    window: str = "lung",
    max_px: int = 512,
) -> list[SlabData]:
    """Build axial MIP slabs as metadata + 512 px JPEG bytes (lung window by default).

    Supports DICOM directories (``*.dcm``) and pre-rendered slice image directories
    (``*.jpg`` / ``*.jpeg`` / ``*.png``). Raises explicit errors when real images are missing.
    """
    if slab_mm <= 0:
        raise ValueError("slab_mm must be positive")
    if max_slabs <= 0:
        raise ValueError("max_slabs must be positive")
    if window not in WINDOWS:
        raise ValueError(f"Unsupported CT window: {window}")

    root = Path(study_dir)
    if not root.is_dir():
        raise FileNotFoundError(f"Study directory not found: {root}")

    dcm_files = sorted(root.glob("*.dcm"))
    if dcm_files:
        loaded: list[tuple[int, float, np.ndarray]] = []
        for path in dcm_files:
            hu, thickness, inst = _load_dicom_hu(path)
            loaded.append((inst, thickness, hu))
        loaded.sort(key=lambda item: item[0])
        selected = _resolve_indices(slice_map_or_indices, len(loaded))
        effective_thickness = slice_thickness_mm or loaded[0][1] or 1.0
        slices_per_slab = max(1, round(slab_mm / max(effective_thickness, 0.1)))
        groups = _group_into_slabs(selected, slices_per_slab, max_slabs)

        prefix = study_id or root.name
        slabs: list[SlabData] = []
        for slab_idx, group in enumerate(groups):
            stack = np.stack([loaded[i][2] for i in group], axis=0)
            mip_hu = np.max(stack, axis=0)
            u8 = window_to_uint8(mip_hu, window=window)
            w, h, jpeg = _encode_jpeg(u8, max_px=max_px)
            slabs.append(
                SlabData(
                    image_id=f"{prefix}_slab_{slab_idx:02d}",
                    slab_index=slab_idx,
                    center_slice_index=group[len(group) // 2],
                    start_slice=group[0],
                    end_slice=group[-1],
                    slice_indices=group,
                    width=w,
                    height=h,
                    jpeg_bytes=jpeg,
                )
            )
        return slabs

    image_files = sorted(
        p for p in root.iterdir() if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png"}
    )
    if not image_files:
        raise FileNotFoundError(f"No DICOM or slice image files found in: {root}")

    selected = _resolve_indices(slice_map_or_indices, len(image_files))
    effective_thickness = slice_thickness_mm or 1.0
    slices_per_slab = max(1, round(slab_mm / max(effective_thickness, 0.1)))
    groups = _group_into_slabs(selected, slices_per_slab, max_slabs)

    prefix = study_id or root.name
    slabs = []
    for slab_idx, group in enumerate(groups):
        arrays: list[np.ndarray] = []
        for i in group:
            with Image.open(image_files[i]) as img:
                arrays.append(np.asarray(img.convert("L"), dtype=np.uint8))
        mip_u8 = np.max(np.stack(arrays, axis=0), axis=0)
        w, h, jpeg = _encode_jpeg(mip_u8, max_px=max_px)
        slabs.append(
            SlabData(
                image_id=f"{prefix}_slab_{slab_idx:02d}",
                slab_index=slab_idx,
                center_slice_index=group[len(group) // 2],
                start_slice=group[0],
                end_slice=group[-1],
                slice_indices=group,
                width=w,
                height=h,
                jpeg_bytes=jpeg,
            )
        )
    return slabs


def _dicom_xray_to_uint8(ds: Any) -> np.ndarray:
    arr = ds.pixel_array.astype(np.float32)
    photometric = str(getattr(ds, "PhotometricInterpretation", "")).upper()
    if photometric == "MONOCHROME1":
        arr = arr.max() - arr
    lo, hi = float(np.percentile(arr, 1)), float(np.percentile(arr, 99))
    if hi <= lo:
        lo, hi = float(arr.min()), float(arr.max())
    if hi <= lo:
        return np.zeros(arr.shape, dtype=np.uint8)
    scaled = np.clip((arr - lo) / (hi - lo), 0.0, 1.0) * 255.0
    return scaled.astype(np.uint8)


def load_xray_jpeg(image_path: Path | str, image_id: str, *, max_px: int = 1024) -> XrayImage:
    """Load an X-ray (JPEG/PNG or DICOM) and return 1024 px max JPEG bytes with ``image_id``."""
    path = Path(image_path)
    if not path.is_file():
        raise FileNotFoundError(f"X-ray image not found: {path}")

    if path.suffix.lower() == ".dcm":
        import pydicom

        ds = pydicom.dcmread(str(path))
        u8 = _dicom_xray_to_uint8(ds)
    else:
        with Image.open(path) as img:
            u8 = np.asarray(img.convert("L"), dtype=np.uint8)

    w, h, jpeg = _encode_jpeg(u8, max_px=max_px)
    return XrayImage(image_id=image_id, width=w, height=h, jpeg_bytes=jpeg)
