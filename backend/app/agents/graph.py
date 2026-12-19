"""Google ADK runtime comparison graph (Coordinator -> Parallel Read -> Verify -> Draft)."""

import asyncio
import io
import json
import re
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field
from typing import Any

import numpy as np
from google.adk.agents import (
    BaseAgent,
    InvocationContext,
    LoopAgent,
    ParallelAgent,
    SequentialAgent,
)
from google.adk.events import Event, EventActions
from google.adk.runners import InMemoryRunner
from google.genai import types as genai_types
from PIL import Image
from pydantic import PrivateAttr

from app.agents.llm_client import LlmGateway, ProviderUnavailableError
from app.agents.schemas import (
    CandidateFinding,
    ComparisonAgentOutput,
    DrafterOutput,
    ReportFindingItem,
    ReportReaderOutput,
    SingleImageRead,
    VerifierAgentOutput,
)
from app.config import Settings
from app.imaging.providers.base import ImagingProvider, PreparedImage
from app.prompts.loader import get_prompt
from app.runs.engine import Pipeline, PipelineContext, PipelineError
from app.schemas import (
    ChangeType,
    ComparisonResult,
    ComparisonType,
    EvidenceRef,
    FailureMessageKey,
    Finding,
    HeldBackItem,
    Laterality,
    Measurement,
    Modality,
    Point,
    PriorChoiceOption,
    RunEvent,
    RunStepKey,
    StudyRole,
)
from app.schemas.guard import SchemaError
from app.storage.case_store import CaseNotFoundError, CaseStore, InternalCase, InternalStudy
from app.tools.measure import measure_pair
from app.tools.studies import validate_pair
from app.verification.rules import (
    no_diagnostic_words,
    no_size_claims_for_xr_ct,
    verify_finding,
)

_FORBIDDEN_SCREEN_RE = re.compile(
    r"\b(?:Gemini|MedGemma|Colab|ADK|agent|model|provider|prompt|token|API|endpoint|"
    r"latency|Cloud\s+Run|bucket|queue|worker|JSON|LLM|confidence)\b",
    re.IGNORECASE,
)
_DIAG_WORDS_RE = re.compile(
    r"\b(?:malignant|cancer|benign|metastas\w*|tumou?r|carcinoma)\b",
    re.IGNORECASE,
)

PRIORITY_ORDER: dict[ChangeType, int] = {
    ChangeType.NEW: 0,
    ChangeType.LARGER: 0,
    ChangeType.NOT_SEEN_BEFORE: 0,
    ChangeType.RESOLVED: 1,
    ChangeType.SMALLER: 1,
    ChangeType.STILL_PRESENT: 2,
    ChangeType.UNCHANGED: 2,
}


def _plain_holdback_reason(raw_reason: str | None) -> str:
    default = "The available scan evidence wasn't clear enough to verify this item."
    if not raw_reason or not raw_reason.strip():
        return default
    cleaned = raw_reason.strip()
    if _FORBIDDEN_SCREEN_RE.search(cleaned) or _DIAG_WORDS_RE.search(cleaned):
        return default
    if "slice_index" in cleaned or "measure_tool" in cleaned or "change_type" in cleaned:
        return "Supporting scan measurements or slice references could not be confirmed."
    return cleaned[:160]


def _sanitize_screen_text(text: str, fallback: str) -> str:
    if _FORBIDDEN_SCREEN_RE.search(text) or _DIAG_WORDS_RE.search(text):
        return fallback
    return text.strip() or fallback


class StepBudget:
    """Hard per-run cap (`RUN_MAX_STEPS`) across tool and agent steps."""

    def __init__(self, max_steps: int) -> None:
        self._max = max_steps
        self.used = 0

    def tick(self, _step_name: str = "") -> None:
        self.used += 1
        if self.used > self._max:
            raise PipelineError(
                FailureMessageKey.TIMEOUT,
                f"Run exceeded RUN_MAX_STEPS ({self._max})",
            )


@dataclass
class AvailableMeasurement:
    measurement_id: str
    region: str
    laterality: Laterality
    slice_index_current: int
    slice_index_prior: int | None
    prior_mm: float
    current_mm: float
    current_point: Point | None = None
    prior_point: Point | None = None


@dataclass
class GraphRunState:
    ctx: PipelineContext
    settings: Settings
    llm: LlmGateway
    imaging_provider: ImagingProvider
    budget: StepBudget
    prior_hint_modality: str | None = None

    internal_case: InternalCase | None = None
    current_study: InternalStudy | None = None
    prior_study: InternalStudy | None = None
    comparison_type: ComparisonType | None = None

    report_findings: list[ReportFindingItem] = field(default_factory=list)
    prior_images: list[PreparedImage] = field(default_factory=list)
    current_images: list[PreparedImage] = field(default_factory=list)
    prior_reads: list[SingleImageRead] = field(default_factory=list)
    current_reads: list[SingleImageRead] = field(default_factory=list)
    image_lookup: dict[str, PreparedImage] = field(default_factory=dict)

    measurements: dict[str, AvailableMeasurement] = field(default_factory=dict)
    candidates: list[tuple[CandidateFinding, Finding | None, str | None]] = field(
        default_factory=list
    )
    verified_findings: list[tuple[str, Finding]] = field(default_factory=list)
    held_back: list[HeldBackItem] = field(default_factory=list)
    retry_feedback: list[str] = field(default_factory=list)
    loop_iteration: int = 0
    final_result: ComparisonResult | None = None


def _build_study_prepared_images(
    store: CaseStore,
    study_item: InternalStudy,
    role: StudyRole,
    *,
    slab_mm: int,
    max_slabs: int,
    target_indices: list[int] | None = None,
) -> list[PreparedImage]:
    study = study_item.study
    if study.modality == Modality.XR:
        jpeg = store.get_xray_jpeg(study.study_id)
        img_id = f"{role.value}_xr_00"
        return [
            PreparedImage(
                image_id=img_id,
                study_id=study.study_id,
                role=role,
                modality=Modality.XR,
                label=f"{img_id} · Chest X-ray ({role.value})",
                slice_index=None,
                jpeg_bytes=jpeg,
            )
        ]

    total = int(study.slice_count or 0)
    if total <= 0:
        raise ProviderUnavailableError(f"CT study {study.study_id} has no slices")

    indices = (
        sorted({max(0, min(total - 1, idx)) for idx in target_indices})
        if target_indices
        else list(range(total))
    )
    thickness = float(study.slice_thickness_mm or 1.5)
    slices_per_slab = max(1, round(slab_mm / max(thickness, 0.1)))
    groups = [indices[i : i + slices_per_slab] for i in range(0, len(indices), slices_per_slab)]
    if len(groups) > max_slabs:
        chunks = np.array_split(np.array(indices, dtype=int), max_slabs)
        groups = [c.tolist() for c in chunks if len(c) > 0]

    prepared: list[PreparedImage] = []
    for slab_idx, group in enumerate(groups):
        arrays: list[np.ndarray] = []
        for s_idx in group:
            raw_jpg = store.get_slice_jpeg(study.study_id, s_idx, window="lung")
            with Image.open(io.BytesIO(raw_jpg)) as im:
                arrays.append(np.asarray(im.convert("L"), dtype=np.uint8))
        mip = np.max(np.stack(arrays, axis=0), axis=0) if len(arrays) > 1 else arrays[0]
        pil_img = Image.fromarray(mip)
        if max(pil_img.size) > 512:
            pil_img.thumbnail((512, 512), Image.Resampling.BILINEAR)
        buf = io.BytesIO()
        pil_img.save(buf, format="JPEG", quality=85)
        center_slice = group[len(group) // 2]
        img_id = f"{role.value}_slab_{slab_idx:02d}"
        level_desc = (
            "upper"
            if slab_idx < len(groups) / 3
            else "mid"
            if slab_idx < 2 * len(groups) / 3
            else "lower"
        )
        prepared.append(
            PreparedImage(
                image_id=img_id,
                study_id=study.study_id,
                role=role,
                modality=Modality.CT,
                label=(
                    f"{img_id} · Chest CT {level_desc} thorax slab "
                    f"(slices {group[0] + 1}-{group[-1] + 1})"
                ),
                slice_index=center_slice,
                jpeg_bytes=buf.getvalue(),
            )
        )
    return prepared


class _StateAgent(BaseAgent):
    _gs: GraphRunState = PrivateAttr()

    def __init__(self, *, name: str, gs: GraphRunState) -> None:
        super().__init__(name=name)
        self._gs = gs


class CoordinatorNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.RECEIVED, status="active"))

        try:
            internal = gs.ctx.case_store.load_case_internal(gs.ctx.case_id)
        except CaseNotFoundError as exc:
            raise PipelineError(FailureMessageKey.INTERNAL, str(exc)) from exc

        current = next(
            (s for s in internal.studies if s.study.study_id == internal.current_study_id),
            None,
        )
        if current is None:
            raise PipelineError(FailureMessageKey.INTERNAL, "Current study missing")

        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.RECEIVED, status="complete"))
        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.PRIOR_FOUND, status="active"))

        gs.budget.tick("get_prior_studies")
        candidates = [s for s in internal.studies if s.study.study_id != current.study.study_id]
        if not candidates:
            raise PipelineError(FailureMessageKey.NO_PRIOR, "No earlier chest scan")

        valid_pairs: list[tuple[InternalStudy, ComparisonType]] = []
        for cand in candidates:
            res = validate_pair(current, cand)
            if res["ok"] and res["comparison_type"] is not None:
                valid_pairs.append((cand, res["comparison_type"]))

        if not valid_pairs:
            raise PipelineError(FailureMessageKey.NOT_COMPARABLE, "No valid comparable prior")

        valid_pairs.sort(key=lambda item: item[0].study.date, reverse=True)
        chosen: tuple[InternalStudy, ComparisonType] | None = None

        if gs.ctx.prior_study_id:
            chosen = next(
                (vp for vp in valid_pairs if vp[0].study.study_id == gs.ctx.prior_study_id),
                None,
            )
            if chosen is None:
                raise PipelineError(FailureMessageKey.NOT_COMPARABLE, "Selected prior invalid")
        elif gs.prior_hint_modality:
            hinted = [
                vp for vp in valid_pairs if vp[0].study.modality.value == gs.prior_hint_modality
            ]
            if len(hinted) == 1:
                chosen = hinted[0]

        if chosen is None:
            if len(valid_pairs) == 1:
                chosen = valid_pairs[0]
            else:
                options = [
                    PriorChoiceOption(
                        prior_study_id=vp[0].study.study_id,
                        label=(
                            f"{vp[0].study.modality.value} · "
                            f"{vp[0].study.date.isoformat()} · {vp[0].study.description}"
                        ),
                    )
                    for vp in valid_pairs
                ]
                chosen_id = await gs.ctx.wait_for_prior_choice(options)
                chosen = next(
                    (vp for vp in valid_pairs if vp[0].study.study_id == chosen_id),
                    None,
                )
                if chosen is None:
                    raise PipelineError(FailureMessageKey.NOT_COMPARABLE, "Chosen prior invalid")

        gs.internal_case = internal
        gs.current_study = current
        gs.prior_study = chosen[0]
        gs.comparison_type = chosen[1]

        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.PRIOR_FOUND, status="complete"))
        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.SCANS_READ, status="active"))
        yield Event(author=self.name)


class ReportReaderNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        assert gs.internal_case is not None and gs.prior_study is not None
        pr = gs.internal_case.prior_report
        if pr and pr.text.strip() and pr.study_id == gs.prior_study.study.study_id:
            gs.budget.tick("report_reader")
            prompt = get_prompt("report_reader")
            # Delimit untrusted report text strictly inside <report> tags
            user_input = f"<report>\n{pr.text.strip()}\n</report>"
            try:
                out = await gs.llm.generate_structured(
                    prompt=prompt,
                    user_content=user_input,
                    schema_cls=ReportReaderOutput,
                    agent_name="report_reader",
                    run_id=gs.ctx.run_id,
                )
                gs.report_findings = out.findings
            except SchemaError:
                gs.report_findings = []
        yield Event(author=self.name)


class ImagingDispatcherNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        assert gs.internal_case is not None
        assert gs.current_study is not None and gs.prior_study is not None

        gs.budget.tick("imaging_dispatcher")
        store = gs.ctx.case_store
        slab_mm = gs.settings.slab_mm
        max_slabs = gs.settings.max_slabs

        try:
            current_imgs = await asyncio.to_thread(
                _build_study_prepared_images,
                store,
                gs.current_study,
                StudyRole.CURRENT,
                slab_mm=slab_mm,
                max_slabs=max_slabs,
            )
            prior_slice_map = gs.internal_case.slice_map.get(gs.prior_study.study.study_id)
            prior_imgs = await asyncio.to_thread(
                _build_study_prepared_images,
                store,
                gs.prior_study,
                StudyRole.PRIOR,
                slab_mm=slab_mm,
                max_slabs=max_slabs,
                target_indices=prior_slice_map if prior_slice_map else None,
            )
        except Exception as exc:
            raise PipelineError(FailureMessageKey.ANALYSIS_UNAVAILABLE, str(exc)) from exc

        gs.current_images = current_imgs
        gs.prior_images = prior_imgs
        gs.image_lookup = {img.image_id: img for img in [*prior_imgs, *current_imgs]}

        # Separate independent calls for prior and current — NEVER cross-contaminate or fallback
        prior_reads, current_reads = await asyncio.gather(
            gs.imaging_provider.read_study_images(
                role=StudyRole.PRIOR,
                images=prior_imgs,
                run_id=gs.ctx.run_id,
            ),
            gs.imaging_provider.read_study_images(
                role=StudyRole.CURRENT,
                images=current_imgs,
                run_id=gs.ctx.run_id,
            ),
        )
        gs.prior_reads = prior_reads
        gs.current_reads = current_reads

        for read in [*prior_reads, *current_reads]:
            if not read.readable:
                gs.held_back.append(
                    HeldBackItem(
                        title="Limited image readability",
                        reason=_plain_holdback_reason(
                            read.quality_note or "Image could not be read reliably."
                        ),
                    )
                )
        yield Event(author=self.name)


class ScansReadCompleteAndMeasureNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.SCANS_READ, status="complete"))
        await gs.ctx.emit(RunEvent(type="step", step_key=RunStepKey.COMPARED, status="active"))

        assert gs.current_study is not None and gs.prior_study is not None
        if gs.comparison_type == ComparisonType.CT_CT:
            raw_anns = gs.ctx.case_store.load_demo_annotations(gs.ctx.case_id)
            ann_list = raw_anns if isinstance(raw_anns, list) else raw_anns.get("lesions", [])
            prior_spacing = gs.prior_study.study.pixel_spacing_mm
            curr_spacing = gs.current_study.study.pixel_spacing_mm
            prior_size = gs.prior_study.image_size or (512, 512)
            curr_size = gs.current_study.image_size or (512, 512)

            for idx, entry in enumerate(ann_list):
                if not isinstance(entry, dict):
                    continue
                p_pts = entry.get("prior_points")
                c_pts = entry.get("current_points")
                if not (
                    isinstance(p_pts, list)
                    and len(p_pts) == 2
                    and isinstance(c_pts, list)
                    and len(c_pts) == 2
                ):
                    continue
                try:
                    m = measure_pair(
                        prior_spacing,
                        prior_size,
                        p_pts[0],
                        p_pts[1],
                        curr_spacing,
                        curr_size,
                        c_pts[0],
                        c_pts[1],
                    )
                except ValueError:
                    continue
                if m.prior_mm is None or m.current_mm is None:
                    continue
                m_id = str(entry.get("measurement_id") or f"m{idx + 1}")
                lat_raw = str(entry.get("laterality") or "right").lower()
                laterality = (
                    Laterality(lat_raw)
                    if lat_raw in {"right", "left", "bilateral", "midline"}
                    else Laterality.RIGHT
                )
                c_mid = Point(
                    x=round((float(c_pts[0]["x"]) + float(c_pts[1]["x"])) / 2.0, 4),
                    y=round((float(c_pts[0]["y"]) + float(c_pts[1]["y"])) / 2.0, 4),
                )
                p_mid = Point(
                    x=round((float(p_pts[0]["x"]) + float(p_pts[1]["x"])) / 2.0, 4),
                    y=round((float(p_pts[0]["y"]) + float(p_pts[1]["y"])) / 2.0, 4),
                )
                gs.measurements[m_id] = AvailableMeasurement(
                    measurement_id=m_id,
                    region=str(entry.get("region") or "right upper lobe"),
                    laterality=laterality,
                    slice_index_current=int(entry.get("slice_index_current") or 0),
                    slice_index_prior=(
                        int(entry["slice_index_prior"])
                        if entry.get("slice_index_prior") is not None
                        else None
                    ),
                    prior_mm=m.prior_mm,
                    current_mm=m.current_mm,
                    current_point=c_mid,
                    prior_point=p_mid,
                )
        yield Event(author=self.name)


class ComparisonNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        assert gs.comparison_type is not None
        assert gs.current_study is not None and gs.prior_study is not None

        gs.budget.tick("comparison")
        prompt = get_prompt("comparison")

        meas_payload = [
            {
                "measurement_id": m.measurement_id,
                "region": m.region,
                "laterality": m.laterality.value,
                "slice_index_current": m.slice_index_current,
                "prior_mm": m.prior_mm,
                "current_mm": m.current_mm,
            }
            for m in gs.measurements.values()
        ]
        prior_obs_json = json.dumps([r.model_dump() for r in gs.prior_reads if r.readable])
        curr_obs_json = json.dumps([r.model_dump() for r in gs.current_reads if r.readable])
        rep_json = json.dumps([rf.model_dump() for rf in gs.report_findings])
        retry_section = (
            "\nPrevious verification feedback to fix:\n" + "\n".join(gs.retry_feedback)
            if gs.retry_feedback
            else ""
        )

        user_input = (
            f"comparison_type: {gs.comparison_type.value}\n"
            f'<observations role="prior">\n{prior_obs_json}\n</observations>\n'
            f'<observations role="current">\n{curr_obs_json}\n</observations>\n'
            f"prior_report_findings: {rep_json}\n"
            f"measurements_available: {json.dumps(meas_payload)}"
            f"{retry_section}"
        )

        out = await gs.llm.generate_structured(
            prompt=prompt,
            user_content=user_input,
            schema_cls=ComparisonAgentOutput,
            agent_name="comparison",
            run_id=gs.ctx.run_id,
        )

        threshold = gs.settings.growth_threshold_mm
        resolved_candidates: list[tuple[CandidateFinding, Finding | None, str | None]] = []

        for cand in out.candidates:
            ev_refs: list[EvidenceRef] = []
            matched_meas = (
                gs.measurements.get(cand.measurement_id)
                if cand.measurement_id and gs.comparison_type == ComparisonType.CT_CT
                else None
            )

            for ev_item in cand.evidence:
                prep = gs.image_lookup.get(ev_item.image_id)
                if prep is None:
                    continue
                slice_idx = prep.slice_index
                pt: Point | None = None
                if matched_meas is not None:
                    if ev_item.study_role == StudyRole.CURRENT:
                        slice_idx = matched_meas.slice_index_current
                        pt = matched_meas.current_point
                    elif (
                        ev_item.study_role == StudyRole.PRIOR
                        and matched_meas.slice_index_prior is not None
                    ):
                        slice_idx = matched_meas.slice_index_prior
                        pt = matched_meas.prior_point
                ev_refs.append(
                    EvidenceRef(
                        study_role=ev_item.study_role,
                        study_id=prep.study_id,
                        slice_index=slice_idx,
                        point=pt,
                    )
                )

            if not ev_refs:
                resolved_candidates.append(
                    (cand, None, "No valid scan slice reference supported this finding.")
                )
                continue

            effective_change = cand.change_type
            measurement_obj: Measurement | None = None
            if matched_meas is not None:
                measurement_obj = Measurement(
                    prior_mm=matched_meas.prior_mm,
                    current_mm=matched_meas.current_mm,
                    source="measure_tool",
                )
                delta = matched_meas.current_mm - matched_meas.prior_mm
                if delta >= threshold:
                    effective_change = ChangeType.LARGER
                elif delta <= -threshold:
                    effective_change = ChangeType.SMALLER
                else:
                    effective_change = ChangeType.UNCHANGED

            finding_obj = Finding(
                finding_id=cand.temp_id,
                title=cand.title,
                region=cand.region,
                laterality=cand.laterality,
                change_type=effective_change,
                detail=cand.detail,
                evidence=ev_refs,
                measurement=measurement_obj,
            )
            resolved_candidates.append((cand, finding_obj, None))

        if gs.loop_iteration == 0:
            for note in out.unmatched_notes:
                if note.strip():
                    gs.held_back.append(
                        HeldBackItem(
                            title="Uncertain observation",
                            reason=_plain_holdback_reason(note),
                        )
                    )
            await gs.ctx.emit(
                RunEvent(type="step", step_key=RunStepKey.COMPARED, status="complete")
            )
            await gs.ctx.emit(
                RunEvent(type="step", step_key=RunStepKey.EVIDENCE_CHECKED, status="active")
            )

        gs.candidates = resolved_candidates
        yield Event(author=self.name)


class VerifierNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        assert gs.comparison_type is not None
        assert gs.current_study is not None and gs.prior_study is not None

        if not gs.candidates:
            gs.verified_findings = []
            await gs.ctx.emit(
                RunEvent(type="step", step_key=RunStepKey.EVIDENCE_CHECKED, status="complete")
            )
            yield Event(author=self.name, actions=EventActions(escalate=True))
            return

        slice_counts = {
            gs.current_study.study.study_id: gs.current_study.study.slice_count,
            gs.prior_study.study.study_id: gs.prior_study.study.slice_count,
        }

        rule_map: dict[str, list[dict[str, Any]]] = {}
        hard_failures: dict[str, str] = {}

        for cand, finding_obj, pre_err in gs.candidates:
            if finding_obj is None:
                hard_failures[cand.temp_id] = pre_err or "Missing scan evidence."
                rule_map[cand.temp_id] = [
                    {
                        "rule": "evidence_exists",
                        "passed": False,
                        "reason": hard_failures[cand.temp_id],
                    }
                ]
                continue
            results = verify_finding(finding_obj, gs.comparison_type, slice_counts)
            rule_map[cand.temp_id] = [
                {"rule": r.rule, "passed": r.passed, "reason": r.reason} for r in results
            ]
            failed = [r for r in results if not r.passed]
            if failed:
                hard_failures[cand.temp_id] = failed[0].reason

        gs.budget.tick("verifier")
        prompt = get_prompt("verifier")
        verifier_input = json.dumps(
            {
                "candidates": [c[0].model_dump() for c in gs.candidates],
                "rule_results": rule_map,
                "prior_observations": [r.model_dump() for r in gs.prior_reads if r.readable],
                "current_observations": [r.model_dump() for r in gs.current_reads if r.readable],
                "prior_report_quotes": [rf.quote for rf in gs.report_findings],
            }
        )
        ver_out = await gs.llm.generate_structured(
            prompt=prompt,
            user_content=verifier_input,
            schema_cls=VerifierAgentOutput,
            agent_name="verifier",
            run_id=gs.ctx.run_id,
        )
        verdict_by_id = {v.temp_id: v for v in ver_out.verdicts}

        needs_retry: list[str] = []
        kept: list[tuple[str, Finding]] = []
        withheld_this_round: list[HeldBackItem] = []

        for cand, finding_obj, _ in gs.candidates:
            tid = cand.temp_id
            llm_v = verdict_by_id.get(tid)
            hard_reason = hard_failures.get(tid)

            # Authoritative code rules cannot be overruled by the LLM
            if hard_reason is not None or finding_obj is None:
                reason_txt = (llm_v.reason if llm_v and llm_v.reason else None) or hard_reason
                if gs.loop_iteration == 0:
                    needs_retry.append(f"{tid} ({cand.title}): {hard_reason}")
                withheld_this_round.append(
                    HeldBackItem(
                        title=_sanitize_screen_text(cand.title, "Unverified finding"),
                        reason=_plain_holdback_reason(reason_txt),
                    )
                )
                continue

            if llm_v is None or llm_v.verdict == "keep":
                kept.append((tid, finding_obj))
            elif llm_v.verdict == "retry":
                hint = (
                    llm_v.fix_hint or llm_v.reason or "Clarify wording against scan observations."
                )
                needs_retry.append(f"{tid} ({cand.title}): {hint}")
                withheld_this_round.append(
                    HeldBackItem(
                        title=_sanitize_screen_text(cand.title, "Unverified finding"),
                        reason=_plain_holdback_reason(llm_v.reason),
                    )
                )
            else:
                withheld_this_round.append(
                    HeldBackItem(
                        title=_sanitize_screen_text(cand.title, "Unverified finding"),
                        reason=_plain_holdback_reason(llm_v.reason),
                    )
                )

        if needs_retry and gs.loop_iteration == 0:
            gs.retry_feedback = needs_retry
            gs.loop_iteration += 1
            yield Event(author=self.name)
            return

        gs.verified_findings = kept
        gs.held_back.extend(withheld_this_round)
        await gs.ctx.emit(
            RunEvent(type="step", step_key=RunStepKey.EVIDENCE_CHECKED, status="complete")
        )
        yield Event(author=self.name, actions=EventActions(escalate=True))


class DrafterNode(_StateAgent):
    async def _run_async_impl(self, ctx: InvocationContext) -> AsyncGenerator[Event, None]:
        del ctx
        gs = self._gs
        assert gs.comparison_type is not None
        assert gs.current_study is not None and gs.prior_study is not None

        default_comp_note = (
            "Same scan type · slices matched"
            if gs.comparison_type == ComparisonType.CT_CT
            else "Different scan types · sizes not compared"
        )

        # Sort verified findings in canonical priority order BEFORE assigning A, B, C...
        ordered = sorted(
            gs.verified_findings,
            key=lambda pair: PRIORITY_ORDER.get(pair[1].change_type, 9),
        )

        draft_cards_by_id: dict[str, tuple[str, str]] = {}
        drafted_held_back = list(gs.held_back)
        comp_note = default_comp_note
        spoken = (
            f"{len(ordered)} change(s) ready for your review."
            if ordered
            else "No verified interval changes found between these scans."
        )

        if ordered or gs.held_back:
            gs.budget.tick("drafter")
            prompt = get_prompt("drafter")
            drafter_input = json.dumps(
                {
                    "comparison_type": gs.comparison_type.value,
                    "verified_findings": [
                        {
                            "temp_id": tid,
                            "title": f.title,
                            "region": f.region,
                            "laterality": f.laterality.value,
                            "change_type": f.change_type.value,
                            "detail": f.detail,
                            "measurement": f.measurement.model_dump() if f.measurement else None,
                        }
                        for tid, f in ordered
                    ],
                    "held_back": [h.model_dump() for h in gs.held_back],
                }
            )
            try:
                draft_out = await gs.llm.generate_structured(
                    prompt=prompt,
                    user_content=drafter_input,
                    schema_cls=DrafterOutput,
                    agent_name="drafter",
                    run_id=gs.ctx.run_id,
                )
                draft_cards_by_id = {c.temp_id: (c.title, c.detail) for c in draft_out.cards}
                if draft_out.held_back:
                    drafted_held_back = [
                        HeldBackItem(
                            title=_sanitize_screen_text(h.title, "Held-back item"),
                            reason=_plain_holdback_reason(h.reason),
                        )
                        for h in draft_out.held_back
                    ]
                comp_note = _sanitize_screen_text(draft_out.comparability_note, default_comp_note)
                spoken = _sanitize_screen_text(draft_out.spoken_summary, spoken)
            except SchemaError:
                pass

        final_findings: list[Finding] = []
        for tid, finding_obj in ordered:
            letter = chr(ord("A") + len(final_findings))
            drafted_title, drafted_detail = draft_cards_by_id.get(
                tid, (finding_obj.title, finding_obj.detail)
            )
            candidate = finding_obj.model_copy(
                update={
                    "finding_id": letter,
                    "title": _sanitize_screen_text(drafted_title, finding_obj.title),
                    "detail": _sanitize_screen_text(drafted_detail, finding_obj.detail),
                }
            )
            # Final post-draft safety gate
            if (
                not no_diagnostic_words(candidate).passed
                or not no_size_claims_for_xr_ct(candidate, gs.comparison_type).passed
            ):
                candidate = finding_obj.model_copy(update={"finding_id": letter})
                if (
                    not no_diagnostic_words(candidate).passed
                    or not no_size_claims_for_xr_ct(candidate, gs.comparison_type).passed
                ):
                    drafted_held_back.append(
                        HeldBackItem(
                            title="Withheld finding",
                            reason="Item did not pass safety checks.",
                        )
                    )
                    continue
            final_findings.append(candidate)

        gs.final_result = ComparisonResult(
            run_id=gs.ctx.run_id,
            case_id=gs.ctx.case_id,
            comparison_type=gs.comparison_type,
            current_study_id=gs.current_study.study.study_id,
            prior_study_id=gs.prior_study.study.study_id,
            findings=final_findings,
            held_back=drafted_held_back,
            comparability_note=comp_note,
            spoken_summary=spoken,
        )
        yield Event(author=self.name)


class AdkComparisonPipeline(Pipeline):
    """Production ADK pipeline coordinating sequential, parallel, and loop agents."""

    def __init__(
        self,
        *,
        settings: Settings,
        llm: LlmGateway,
        imaging_provider: ImagingProvider,
    ) -> None:
        self._settings = settings
        self._llm = llm
        self._imaging_provider = imaging_provider

    async def run(self, ctx: PipelineContext) -> ComparisonResult:
        gs = GraphRunState(
            ctx=ctx,
            settings=self._settings,
            llm=self._llm,
            imaging_provider=self._imaging_provider,
            budget=StepBudget(self._settings.run_max_steps),
        )

        root_agent = SequentialAgent(
            name="second_opinion_pipeline",
            sub_agents=[
                CoordinatorNode(name="coordinator", gs=gs),
                ParallelAgent(
                    name="parallel_read_stage",
                    sub_agents=[
                        ReportReaderNode(name="report_reader", gs=gs),
                        ImagingDispatcherNode(name="imaging_dispatcher", gs=gs),
                    ],
                ),
                ScansReadCompleteAndMeasureNode(name="measure_stage", gs=gs),
                LoopAgent(
                    name="compare_and_verify_loop",
                    max_iterations=2,
                    sub_agents=[
                        ComparisonNode(name="comparison", gs=gs),
                        VerifierNode(name="verifier", gs=gs),
                    ],
                ),
                DrafterNode(name="drafter", gs=gs),
            ],
        )

        runner = InMemoryRunner(agent=root_agent, app_name="second_opinion")
        session = await runner.session_service.create_session(
            app_name="second_opinion",
            user_id=ctx.user_id,
            session_id=ctx.run_id,
        )

        try:
            async for _event in runner.run_async(
                user_id=ctx.user_id,
                session_id=session.id,
                new_message=genai_types.Content(
                    role="user",
                    parts=[genai_types.Part.from_text(text=f"Compare case {ctx.case_id}")],
                ),
            ):
                pass
        except PipelineError:
            raise
        except ProviderUnavailableError as exc:
            raise PipelineError(FailureMessageKey.ANALYSIS_UNAVAILABLE, str(exc)) from exc
        except SchemaError as exc:
            raise PipelineError(FailureMessageKey.ANALYSIS_UNAVAILABLE, str(exc)) from exc

        if gs.final_result is None:
            raise PipelineError(FailureMessageKey.INTERNAL, "Pipeline produced no result")
        return gs.final_result
