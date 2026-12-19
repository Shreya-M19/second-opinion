"""Structured Pydantic schemas for runtime LLM agent inputs and outputs."""

from typing import Literal

from pydantic import BaseModel, Field

from app.schemas import ChangeType, ComparisonType, Laterality, StudyRole


class PriorHint(BaseModel):
    modality: Literal["CT", "XR"] | None = None
    date_text: str | None = None


class RouterOutput(BaseModel):
    intent: Literal["compare", "choose_prior", "question", "unsupported"]
    prior_hint: PriorHint = Field(default_factory=PriorHint)
    question: str | None = None


class CoordinatorOutput(BaseModel):
    prior_study_id: str | None = None
    comparison_type: ComparisonType | None = None
    needs_choice: bool = False
    stop_reason: Literal["no_prior", "not_comparable"] | None = None
    reason: str = ""


class ReportFindingItem(BaseModel):
    title: str
    region: str
    laterality: Laterality
    status: Literal["present", "absent"]
    stated_size_mm: float | None = None
    quote: str


class ReportReaderOutput(BaseModel):
    findings: list[ReportFindingItem] = Field(default_factory=list)


class ImageObservation(BaseModel):
    region: str
    laterality: Laterality
    description: str
    visibility: Literal["clear", "subtle", "uncertain"]


class SingleImageRead(BaseModel):
    image_id: str
    readable: bool = True
    quality_note: str | None = None
    observations: list[ImageObservation] = Field(default_factory=list)


class ImagingBatchOutput(BaseModel):
    images: list[SingleImageRead] = Field(default_factory=list)


class CandidateEvidenceItem(BaseModel):
    study_role: StudyRole
    image_id: str


class CandidateFinding(BaseModel):
    temp_id: str
    title: str
    region: str
    laterality: Laterality
    change_type: ChangeType
    detail: str
    evidence: list[CandidateEvidenceItem] = Field(default_factory=list)
    measurement_id: str | None = None
    basis: Literal["image", "report", "both"] = "image"


class ComparisonAgentOutput(BaseModel):
    candidates: list[CandidateFinding] = Field(default_factory=list)
    unmatched_notes: list[str] = Field(default_factory=list)


class VerifierItemVerdict(BaseModel):
    temp_id: str
    verdict: Literal["keep", "retry", "withhold"]
    reason: str | None = None
    fix_hint: str | None = None


class VerifierAgentOutput(BaseModel):
    verdicts: list[VerifierItemVerdict] = Field(default_factory=list)


class DraftedCard(BaseModel):
    temp_id: str
    title: str
    detail: str


class DraftedHeldBack(BaseModel):
    title: str
    reason: str


class DrafterOutput(BaseModel):
    cards: list[DraftedCard] = Field(default_factory=list)
    held_back: list[DraftedHeldBack] = Field(default_factory=list)
    comparability_note: str
    spoken_summary: str


class CaseQaOutput(BaseModel):
    answerable: bool
    answer: str
    refs: list[str] = Field(default_factory=list)
