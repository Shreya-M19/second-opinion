"""Canonical Pydantic v2 schemas for Second Opinion (docs/PROJECT_BRIEF.md §7)."""

from datetime import date as DateType
from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class ComparisonType(StrEnum):
    CT_CT = "ct_ct"
    XR_CT = "xr_ct"


class ChangeType(StrEnum):
    NEW = "new"
    LARGER = "larger"
    SMALLER = "smaller"
    UNCHANGED = "unchanged"
    STILL_PRESENT = "still_present"
    RESOLVED = "resolved"
    NOT_SEEN_BEFORE = "not_seen_before"


class RunStepKey(StrEnum):
    RECEIVED = "received"
    PRIOR_FOUND = "prior_found"
    SCANS_READ = "scans_read"
    COMPARED = "compared"
    EVIDENCE_CHECKED = "evidence_checked"


class FailureMessageKey(StrEnum):
    ANALYSIS_UNAVAILABLE = "analysis_unavailable"
    NO_PRIOR = "no_prior"
    NOT_COMPARABLE = "not_comparable"
    TIMEOUT = "timeout"
    INTERNAL = "internal"


class StudyRole(StrEnum):
    CURRENT = "current"
    PRIOR = "prior"


class Modality(StrEnum):
    CT = "CT"
    XR = "XR"


class Laterality(StrEnum):
    RIGHT = "right"
    LEFT = "left"
    BILATERAL = "bilateral"
    MIDLINE = "midline"


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"


class ErrorResponse(BaseModel):
    message_key: FailureMessageKey


class SessionRequest(BaseModel):
    id_token: str | None = None
    dev_user: str | None = None


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=6, max_length=128)


class RegisterRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=6, max_length=128)
    reviewer_name: str = Field(min_length=2, max_length=100)
    role: str = Field(default="Thoracic Radiologist", max_length=80)
    institution: str = Field(default="Clinical Imaging", max_length=120)


class SessionResponse(BaseModel):
    reviewer_name: str
    email: str | None = None
    role: str | None = None
    institution: str | None = None
    auth_method: str | None = None


class Study(BaseModel):
    study_id: str
    case_id: str
    role: StudyRole
    modality: Modality
    date: DateType
    description: str
    slice_count: int | None = None
    pixel_spacing_mm: tuple[float, float] | None = None
    slice_thickness_mm: float | None = None


class PatientSummary(BaseModel):
    display_id: str
    label: str
    age_sex: str | None = None
    cohort: str | None = None
    clinical_note: str | None = None


class CaseSummary(BaseModel):
    case_id: str
    title: str
    current_study_id: str
    prior_study_ids: list[str]
    reason_for_exam: str
    patient: PatientSummary | None = None


class PriorReport(BaseModel):
    study_id: str
    text: str
    source: str


class Case(CaseSummary):
    studies: list[Study]
    prior_report: PriorReport | None = None
    slice_map: dict[str, list[int]] = Field(default_factory=dict)


class Point(BaseModel):
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)


class EvidenceRef(BaseModel):
    study_role: StudyRole
    study_id: str
    slice_index: int | None = None
    point: Point | None = None


class Measurement(BaseModel):
    prior_mm: float | None = None
    current_mm: float | None = None
    source: Literal["measure_tool"] = "measure_tool"


class Finding(BaseModel):
    finding_id: str
    title: str
    region: str
    laterality: Laterality
    change_type: ChangeType
    detail: str
    evidence: list[EvidenceRef] = Field(min_length=1)
    measurement: Measurement | None = None


class HeldBackItem(BaseModel):
    title: str
    reason: str


class ComparisonResult(BaseModel):
    run_id: str
    case_id: str
    comparison_type: ComparisonType
    current_study_id: str
    prior_study_id: str
    findings: list[Finding]
    held_back: list[HeldBackItem]
    comparability_note: str
    spoken_summary: str


class RunCreateRequest(BaseModel):
    case_id: str
    prior_study_id: str | None = None


class RunStarted(BaseModel):
    run_id: str


class PriorChoiceOption(BaseModel):
    prior_study_id: str
    label: str


class RunEvent(BaseModel):
    type: Literal["step", "needs_choice", "done", "failed"]
    step_key: RunStepKey | None = None
    status: Literal["active", "complete"] | None = None
    options: list[PriorChoiceOption] | None = None
    message_key: FailureMessageKey | None = None


class PriorChoice(BaseModel):
    prior_study_id: str


class ReviewDecision(BaseModel):
    finding_id: str
    action: Literal["accept", "edit", "reject"]
    edited_text: str | None = Field(default=None, min_length=1, max_length=300)

    @model_validator(mode="after")
    def require_edited_text_for_edit(self) -> "ReviewDecision":
        if self.action == "edit" and not (self.edited_text and self.edited_text.strip()):
            raise ValueError("edited_text is required when action is 'edit'")
        return self


class ReviewRequest(BaseModel):
    decisions: list[ReviewDecision]


class SavedReportStudy(BaseModel):
    type: str
    date: str


class SavedReportStudies(BaseModel):
    current: SavedReportStudy
    prior: SavedReportStudy


class IncludedFinding(BaseModel):
    finding_id: str
    title: str
    change_type: ChangeType
    change_label: str
    action: Literal["accepted", "edited"]
    final_text: str
    evidence: list[EvidenceRef]
    measurement: Measurement | None = None


class SavedReport(BaseModel):
    report_id: str
    run_id: str
    case_id: str
    saved_at: datetime
    reviewer_name: str
    comparison_type: ComparisonType
    studies: SavedReportStudies
    comparability_note: str
    included: list[IncludedFinding]
    rejected_count: int
    held_back: list[HeldBackItem]
    disclaimer: str


class AskRequest(BaseModel):
    case_id: str
    run_id: str | None = None
    question: str = Field(min_length=1, max_length=200)


class AskResponse(BaseModel):
    kind: Literal["run_started", "answer", "rephrase"]
    run_id: str | None = None
    answer: str | None = None
    refs: list[str] | None = None
    message: str | None = None


class Transcript(BaseModel):
    text: str
