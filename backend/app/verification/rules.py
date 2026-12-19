"""Deterministic verification rules for comparison findings (no LLM calls)."""

import re
from dataclasses import dataclass

from app.schemas import ChangeType, ComparisonType, Finding, Laterality

ALLOWED_CHANGE_TYPES: dict[ComparisonType, frozenset[ChangeType]] = {
    ComparisonType.CT_CT: frozenset(
        {
            ChangeType.NEW,
            ChangeType.LARGER,
            ChangeType.SMALLER,
            ChangeType.UNCHANGED,
            ChangeType.STILL_PRESENT,
            ChangeType.RESOLVED,
        }
    ),
    ComparisonType.XR_CT: frozenset(
        {
            ChangeType.NOT_SEEN_BEFORE,
            ChangeType.STILL_PRESENT,
            ChangeType.RESOLVED,
        }
    ),
}

MEASUREMENT_REQUIRED_CHANGE_TYPES: frozenset[ChangeType] = frozenset(
    {ChangeType.LARGER, ChangeType.SMALLER, ChangeType.UNCHANGED}
)

_SIZE_CLAIM_RE = re.compile(r"\b\d+(?:\.\d+)?\s*(?:mm|cm)\b", re.IGNORECASE)
_DIAGNOSTIC_WORDS_RE = re.compile(
    r"\b(?:malignant|cancer|benign|metastas\w*|tumou?r|carcinoma)\b",
    re.IGNORECASE,
)
_LEFT_RE = re.compile(r"\bleft\b", re.IGNORECASE)
_RIGHT_RE = re.compile(r"\bright\b", re.IGNORECASE)
_BILATERAL_RE = re.compile(r"\bbilateral\b", re.IGNORECASE)


@dataclass(frozen=True)
class RuleResult:
    rule: str
    passed: bool
    reason: str = ""


def evidence_exists(finding: Finding) -> RuleResult:
    """Every finding must cite at least one evidence ref with a non-empty study_id."""
    if not finding.evidence:
        return RuleResult("evidence_exists", False, "No evidence references provided")
    for ref in finding.evidence:
        if not ref.study_id or not ref.study_id.strip():
            return RuleResult("evidence_exists", False, "Evidence reference missing study_id")
    return RuleResult("evidence_exists", True)


def evidence_slices_in_range(
    finding: Finding,
    study_slice_counts: dict[str, int | None],
) -> RuleResult:
    """Verify each evidence slice_index falls inside the referenced study's slice range."""
    for ref in finding.evidence:
        if ref.study_id not in study_slice_counts:
            return RuleResult(
                "evidence_slices_in_range",
                False,
                f"Unknown study_id: {ref.study_id}",
            )
        count = study_slice_counts[ref.study_id]
        if count is None:
            if ref.slice_index is not None:
                return RuleResult(
                    "evidence_slices_in_range",
                    False,
                    f"Single-image study {ref.study_id} must not specify slice_index",
                )
            continue
        if ref.slice_index is None:
            return RuleResult(
                "evidence_slices_in_range",
                False,
                f"Missing slice_index for multi-slice study {ref.study_id}",
            )
        if ref.slice_index < 0 or ref.slice_index >= count:
            return RuleResult(
                "evidence_slices_in_range",
                False,
                f"slice_index {ref.slice_index} out of range for {ref.study_id} (0..{count - 1})",
            )
    return RuleResult("evidence_slices_in_range", True)


def laterality_consistent(finding: Finding) -> RuleResult:
    """Ensure declared laterality does not contradict region/title/detail text."""
    text = f"{finding.region} {finding.title} {finding.detail}"
    has_left = bool(_LEFT_RE.search(text))
    has_right = bool(_RIGHT_RE.search(text))
    has_bilateral = bool(_BILATERAL_RE.search(text))

    if finding.laterality == Laterality.RIGHT:
        if has_left or has_bilateral:
            return RuleResult(
                "laterality_consistent",
                False,
                "Laterality is 'right' but text mentions left/bilateral",
            )
    elif finding.laterality == Laterality.LEFT:
        if has_right or has_bilateral:
            return RuleResult(
                "laterality_consistent",
                False,
                "Laterality is 'left' but text mentions right/bilateral",
            )
    elif finding.laterality == Laterality.BILATERAL:
        if (has_left ^ has_right) and not has_bilateral:
            return RuleResult(
                "laterality_consistent",
                False,
                "Laterality is 'bilateral' but text mentions only one side",
            )
    elif finding.laterality == Laterality.MIDLINE and has_bilateral:
        return RuleResult(
            "laterality_consistent",
            False,
            "Laterality is 'midline' but text mentions bilateral",
        )
    return RuleResult("laterality_consistent", True)


def change_type_allowed(finding: Finding, comparison_type: ComparisonType) -> RuleResult:
    """Ensure change_type is permitted for the given comparison type."""
    allowed = ALLOWED_CHANGE_TYPES[comparison_type]
    if finding.change_type not in allowed:
        return RuleResult(
            "change_type_allowed",
            False,
            f"change_type '{finding.change_type.value}' is not allowed for {comparison_type.value}",
        )
    return RuleResult("change_type_allowed", True)


def sizes_from_measure_tool(finding: Finding) -> RuleResult:
    """larger/smaller/unchanged require both sizes from ``measure_tool``."""
    m = finding.measurement
    if finding.change_type in MEASUREMENT_REQUIRED_CHANGE_TYPES:
        if m is None:
            return RuleResult(
                "sizes_from_measure_tool",
                False,
                f"change_type '{finding.change_type.value}' requires measure_tool sizes",
            )
        if m.source != "measure_tool":
            return RuleResult(
                "sizes_from_measure_tool",
                False,
                "Measurement source must be 'measure_tool'",
            )
        if m.prior_mm is None or m.current_mm is None:
            return RuleResult(
                "sizes_from_measure_tool",
                False,
                "Both prior_mm and current_mm are required for size-change labels",
            )
        if m.prior_mm <= 0 or m.current_mm <= 0:
            return RuleResult(
                "sizes_from_measure_tool",
                False,
                "Measured sizes must be positive",
            )
    elif m is not None and m.source != "measure_tool":
        return RuleResult(
            "sizes_from_measure_tool",
            False,
            "Measurement source must be 'measure_tool'",
        )
    return RuleResult("sizes_from_measure_tool", True)


def no_size_claims_for_xr_ct(finding: Finding, comparison_type: ComparisonType) -> RuleResult:
    """For xr_ct, disallow measurement objects and mm/cm text claims."""
    if comparison_type != ComparisonType.XR_CT:
        return RuleResult("no_size_claims_for_xr_ct", True)
    if finding.measurement is not None:
        return RuleResult(
            "no_size_claims_for_xr_ct",
            False,
            "Measurement object is not allowed for xr_ct comparisons",
        )
    for field_name, text in (("title", finding.title), ("detail", finding.detail)):
        match = _SIZE_CLAIM_RE.search(text)
        if match:
            return RuleResult(
                "no_size_claims_for_xr_ct",
                False,
                f"Numeric size claim '{match.group(0)}' not allowed in xr_ct {field_name}",
            )
    return RuleResult("no_size_claims_for_xr_ct", True)


def no_diagnostic_words(finding: Finding) -> RuleResult:
    """Block diagnostic words in finding title, detail, or region."""
    for field_name, text in (
        ("title", finding.title),
        ("detail", finding.detail),
        ("region", finding.region),
    ):
        match = _DIAGNOSTIC_WORDS_RE.search(text)
        if match:
            return RuleResult(
                "no_diagnostic_words",
                False,
                f"Diagnostic term '{match.group(0)}' not allowed in {field_name}",
            )
    return RuleResult("no_diagnostic_words", True)


def verify_finding(
    finding: Finding,
    comparison_type: ComparisonType,
    study_slice_counts: dict[str, int | None],
) -> list[RuleResult]:
    """Run all deterministic safety and evidence rules on ``finding``."""
    return [
        evidence_exists(finding),
        evidence_slices_in_range(finding, study_slice_counts),
        laterality_consistent(finding),
        change_type_allowed(finding, comparison_type),
        sizes_from_measure_tool(finding),
        no_size_claims_for_xr_ct(finding, comparison_type),
        no_diagnostic_words(finding),
    ]
