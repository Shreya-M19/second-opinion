"""Study pairing validation and prior-study lookup."""

from typing import Any

from app.schemas import ComparisonType, Modality, Study
from app.storage.case_store import CaseStore, InternalStudy


def _extract_field(
    item: InternalStudy | Study | dict[str, Any], name: str, default: Any = None
) -> Any:
    if isinstance(item, InternalStudy):
        if name in {"patient_key", "body_part", "tcia_date_clamped"}:
            return getattr(item, name)
        return getattr(item.study, name, default)
    if isinstance(item, dict):
        return item.get(name, default)
    return getattr(item, name, default)


def _has_valid_spacing(spacing: Any) -> bool:
    if not isinstance(spacing, (list, tuple)) or len(spacing) != 2:
        return False
    row_mm, col_mm = spacing
    try:
        return float(row_mm) > 0 and float(col_mm) > 0
    except (TypeError, ValueError):
        return False


def _normalize_modality(value: Any) -> str:
    if isinstance(value, Modality):
        return value.value
    return str(value or "").strip().upper()


def validate_pair(
    current: InternalStudy | Study | dict[str, Any],
    prior: InternalStudy | Study | dict[str, Any],
) -> dict[str, Any]:
    """Validate whether ``prior`` can be reliably compared against ``current``.

    Returns ``{"ok": bool, "comparison_type": ComparisonType | None, "reasons": list[str]}``.
    """
    reasons: list[str] = []

    current_patient = str(_extract_field(current, "patient_key", "") or "").strip()
    prior_patient = str(_extract_field(prior, "patient_key", "") or "").strip()
    if not current_patient or not prior_patient:
        reasons.append("missing_patient_key")
    elif current_patient != prior_patient:
        reasons.append("different_patient")

    current_mod = _normalize_modality(_extract_field(current, "modality"))
    prior_mod = _normalize_modality(_extract_field(prior, "modality"))

    current_date = _extract_field(current, "date")
    prior_date = _extract_field(prior, "date")
    same_day_clamped_xr_ct = (
        bool(_extract_field(prior, "tcia_date_clamped", False))
        and current_mod == "CT"
        and prior_mod == "XR"
        and current_date is not None
        and prior_date == current_date
    )
    if (
        current_date is None
        or prior_date is None
        or (not same_day_clamped_xr_ct and not (prior_date < current_date))
    ):
        reasons.append("prior_not_earlier")

    current_body = str(_extract_field(current, "body_part", "") or "").strip().lower()
    prior_body = str(_extract_field(prior, "body_part", "") or "").strip().lower()
    if current_body != "chest" or prior_body != "chest":
        reasons.append("not_chest")

    comparison_type: ComparisonType | None = None
    if current_mod == "CT" and prior_mod == "CT":
        comparison_type = ComparisonType.CT_CT
    elif current_mod == "CT" and prior_mod == "XR":
        comparison_type = ComparisonType.XR_CT
    else:
        reasons.append("unsupported_modality_pair")

    if current_mod == "CT" and not _has_valid_spacing(_extract_field(current, "pixel_spacing_mm")):
        reasons.append("missing_pixel_spacing")
    if prior_mod == "CT" and not _has_valid_spacing(_extract_field(prior, "pixel_spacing_mm")):
        reasons.append("missing_pixel_spacing")

    # Deduplicate reasons while preserving order.
    deduped = list(dict.fromkeys(reasons))
    return {
        "ok": len(deduped) == 0 and comparison_type is not None,
        "comparison_type": comparison_type if len(deduped) == 0 else None,
        "reasons": deduped,
    }


def get_prior_studies(case_id: str, store: CaseStore) -> list[Study]:
    """Return earlier chest studies belonging to the same patient as the current study.

    Results are ordered most-recent-first.
    """
    internal = store.load_case_internal(case_id)
    current = next(
        (item for item in internal.studies if item.study.study_id == internal.current_study_id),
        None,
    )
    if current is None:
        return []

    priors: list[Study] = []
    for candidate in internal.studies:
        if candidate.study.study_id == current.study.study_id:
            continue
        same_day_clamped_xr_ct = (
            candidate.tcia_date_clamped
            and current.study.modality == Modality.CT
            and candidate.study.modality == Modality.XR
            and candidate.study.date == current.study.date
        )
        if (
            candidate.patient_key
            and candidate.patient_key == current.patient_key
            and (candidate.study.date < current.study.date or same_day_clamped_xr_ct)
        ):
            priors.append(candidate.study.model_copy(deep=True))

    priors.sort(key=lambda s: s.date, reverse=True)
    return priors
