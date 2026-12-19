"""Deterministic millimeter measurement tool using DICOM pixel spacing."""

import math
from typing import Any, Literal

from app.schemas import Measurement, Point


def _coerce_point(
    value: Point | tuple[float, float] | dict[str, Any], label: str
) -> tuple[float, float]:
    if isinstance(value, Point):
        x, y = value.x, value.y
    elif isinstance(value, dict):
        x, y = value.get("x"), value.get("y")
    elif isinstance(value, (tuple, list)) and len(value) == 2:
        x, y = value[0], value[1]
    else:
        raise ValueError(f"{label} must be a Point, (x, y) tuple, or dict with x/y")

    if x is None or y is None:
        raise ValueError(f"{label} coordinates must be finite numbers")
    fx, fy = float(x), float(y)
    if not (math.isfinite(fx) and math.isfinite(fy)):
        raise ValueError(f"{label} coordinates must be finite numbers")
    if not (0.0 <= fx <= 1.0 and 0.0 <= fy <= 1.0):
        raise ValueError(f"{label} coordinates must be within [0, 1], got ({fx}, {fy})")
    return fx, fy


def _validate_spacing(
    pixel_spacing_mm: tuple[float, float] | list[float] | None,
) -> tuple[float, float]:
    if pixel_spacing_mm is None:
        raise ValueError("pixel_spacing_mm is required for measurement")
    if not isinstance(pixel_spacing_mm, (tuple, list)) or len(pixel_spacing_mm) != 2:
        raise ValueError("pixel_spacing_mm must contain (row_mm, col_mm)")
    row_mm, col_mm = float(pixel_spacing_mm[0]), float(pixel_spacing_mm[1])
    if not (math.isfinite(row_mm) and math.isfinite(col_mm) and row_mm > 0 and col_mm > 0):
        raise ValueError("pixel_spacing_mm values must be finite positive numbers")
    return row_mm, col_mm


def _validate_image_size(image_size: tuple[int, int] | list[int]) -> tuple[int, int]:
    if not isinstance(image_size, (tuple, list)) or len(image_size) != 2:
        raise ValueError("image_size must be (width, height)")
    width, height = int(image_size[0]), int(image_size[1])
    if width <= 0 or height <= 0:
        raise ValueError("image_size dimensions must be positive")
    return width, height


def compute_distance_mm(
    pixel_spacing_mm: tuple[float, float] | list[float] | None,
    image_size: tuple[int, int] | list[int],
    p1: Point | tuple[float, float] | dict[str, Any],
    p2: Point | tuple[float, float] | dict[str, Any],
) -> float:
    """Compute Euclidean distance in millimeters between two normalized ``[0, 1]`` points.

    Uses DICOM ``(row_spacing_mm, col_spacing_mm)`` convention where ``x`` scales by
    ``width * col_spacing_mm`` and ``y`` scales by ``height * row_spacing_mm``.
    """
    row_mm, col_mm = _validate_spacing(pixel_spacing_mm)
    width, height = _validate_image_size(image_size)
    x1, y1 = _coerce_point(p1, "p1")
    x2, y2 = _coerce_point(p2, "p2")

    dx_mm = (x2 - x1) * width * col_mm
    dy_mm = (y2 - y1) * height * row_mm
    return round(math.hypot(dx_mm, dy_mm), 2)


def measure(
    pixel_spacing_mm: tuple[float, float] | list[float] | None,
    image_size: tuple[int, int] | list[int],
    p1: Point | tuple[float, float] | dict[str, Any],
    p2: Point | tuple[float, float] | dict[str, Any],
    *,
    role: Literal["current", "prior"] = "current",
) -> Measurement:
    """Measure one lesion diameter in mm and return a canonical ``Measurement``."""
    distance_mm = compute_distance_mm(pixel_spacing_mm, image_size, p1, p2)
    if role == "prior":
        return Measurement(prior_mm=distance_mm, current_mm=None, source="measure_tool")
    return Measurement(prior_mm=None, current_mm=distance_mm, source="measure_tool")


def measure_pair(
    prior_spacing_mm: tuple[float, float] | list[float] | None,
    prior_image_size: tuple[int, int] | list[int],
    prior_p1: Point | tuple[float, float] | dict[str, Any],
    prior_p2: Point | tuple[float, float] | dict[str, Any],
    current_spacing_mm: tuple[float, float] | list[float] | None,
    current_image_size: tuple[int, int] | list[int],
    current_p1: Point | tuple[float, float] | dict[str, Any],
    current_p2: Point | tuple[float, float] | dict[str, Any],
) -> Measurement:
    """Measure paired prior and current diameters strictly via ``measure_tool``."""
    prior_mm = compute_distance_mm(prior_spacing_mm, prior_image_size, prior_p1, prior_p2)
    current_mm = compute_distance_mm(current_spacing_mm, current_image_size, current_p1, current_p2)
    return Measurement(prior_mm=prior_mm, current_mm=current_mm, source="measure_tool")
