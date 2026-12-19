"""Async run engine with SQLite event persistence, SSE replay, and prior-choice pause/resume."""

import asyncio
import logging
import uuid
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Any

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
    PriorChoiceOption,
    RunEvent,
    RunStepKey,
    StudyRole,
)
from app.storage.case_store import CaseNotFoundError, CaseStore
from app.storage.db import Database
from app.tools.studies import get_prior_studies, validate_pair

logger = logging.getLogger(__name__)

DEFAULT_RUN_TIMEOUT_S = 180.0


class RunNotFoundError(KeyError):
    """Raised when a run_id does not exist."""


class RunConflictError(RuntimeError):
    """Raised when an operation is invalid for the run's current state."""


class InvalidPriorChoiceError(ValueError):
    """Raised when a chosen prior_study_id is not among the offered options."""


class PipelineError(Exception):
    """Controlled pipeline failure carrying a canonical ``FailureMessageKey``."""

    def __init__(self, message_key: FailureMessageKey, detail: str = "") -> None:
        super().__init__(detail or message_key.value)
        self.message_key = message_key


@dataclass
class PipelineContext:
    """Runtime interface passed to every ``Pipeline`` implementation."""

    run_id: str
    case_id: str
    prior_study_id: str | None
    user_id: str
    case_store: CaseStore
    emit: Callable[[RunEvent], Awaitable[int]]
    wait_for_prior_choice: Callable[[list[PriorChoiceOption]], Awaitable[str]]
    save_result: Callable[[ComparisonResult], None]
    audit: Callable[[str, dict[str, Any]], int]


class Pipeline(ABC):
    """Interface implemented by the P3 ADK agent graph (and ``TestPipeline`` in tests)."""

    @abstractmethod
    async def run(self, ctx: PipelineContext) -> ComparisonResult:
        """Execute the comparison pipeline and return the final ``ComparisonResult``."""


class _ActiveRun:
    def __init__(self) -> None:
        self.task: asyncio.Task[None] | None = None
        self.subscribers: set[asyncio.Queue[tuple[int, RunEvent]]] = set()
        self.pending_choice: asyncio.Future[str] | None = None
        self.allowed_prior_ids: set[str] = set()
        self.finished: bool = False


class RunEngine:
    """Coordinates async comparison runs, event persistence, SSE fanout, and pause/resume."""

    def __init__(
        self,
        *,
        db: Database,
        case_store: CaseStore,
        pipeline: Pipeline | None = None,
        timeout_s: float = DEFAULT_RUN_TIMEOUT_S,
    ) -> None:
        self._db = db
        self._case_store = case_store
        self._pipeline = pipeline
        self._timeout_s = timeout_s
        self._active: dict[str, _ActiveRun] = {}

    def set_pipeline(self, pipeline: Pipeline) -> None:
        self._pipeline = pipeline

    def has_pipeline(self) -> bool:
        return self._pipeline is not None

    async def start(
        self,
        case_id: str,
        prior_study_id: str | None = None,
        *,
        user_id: str = "anonymous",
    ) -> str:
        if self._pipeline is None:
            raise RuntimeError("No comparison pipeline configured")

        run_id = f"run-{uuid.uuid4().hex[:12]}"
        self._db.create_run(
            run_id=run_id,
            case_id=case_id,
            prior_study_id=prior_study_id,
            user_id=user_id,
            status="running",
        )
        self._db.append_audit(
            "run_started",
            user_id,
            {"case_id": case_id, "prior_study_id": prior_study_id},
            run_id=run_id,
        )

        state = _ActiveRun()
        self._active[run_id] = state
        state.task = asyncio.create_task(
            self._execute_run(run_id, case_id, prior_study_id, user_id, state),
            name=f"second-opinion-{run_id}",
        )
        return run_id

    async def _emit(self, run_id: str, state: _ActiveRun, event: RunEvent) -> int:
        event_id = self._db.append_event(run_id, event)
        for queue in list(state.subscribers):
            queue.put_nowait((event_id, event))
        return event_id

    async def _wait_for_prior_choice(
        self,
        run_id: str,
        state: _ActiveRun,
        options: list[PriorChoiceOption],
    ) -> str:
        if not options:
            raise PipelineError(FailureMessageKey.NO_PRIOR, "No prior options available")
        loop = asyncio.get_running_loop()
        future: asyncio.Future[str] = loop.create_future()
        state.allowed_prior_ids = {opt.prior_study_id for opt in options}
        state.pending_choice = future
        self._db.update_run(run_id, status="waiting_choice")
        await self._emit(
            run_id,
            state,
            RunEvent(type="needs_choice", options=options),
        )
        try:
            chosen = await future
        finally:
            state.pending_choice = None
            state.allowed_prior_ids.clear()
        self._db.update_run(run_id, status="running", prior_study_id=chosen)
        return chosen

    async def _execute_run(
        self,
        run_id: str,
        case_id: str,
        prior_study_id: str | None,
        user_id: str,
        state: _ActiveRun,
    ) -> None:
        assert self._pipeline is not None
        ctx = PipelineContext(
            run_id=run_id,
            case_id=case_id,
            prior_study_id=prior_study_id,
            user_id=user_id,
            case_store=self._case_store,
            emit=lambda ev: self._emit(run_id, state, ev),
            wait_for_prior_choice=lambda opts: self._wait_for_prior_choice(run_id, state, opts),
            save_result=lambda res: self._db.save_result(run_id, res),
            audit=lambda ev_type, detail: self._db.append_audit(
                ev_type, user_id, detail, run_id=run_id
            ),
        )
        try:
            result = await asyncio.wait_for(self._pipeline.run(ctx), timeout=self._timeout_s)
            if self._db.get_result(run_id) is None:
                self._db.save_result(run_id, result)
            self._db.update_run(
                run_id,
                status="done",
                prior_study_id=result.prior_study_id,
                comparison_type=result.comparison_type.value,
            )
            await self._emit(run_id, state, RunEvent(type="done"))
            self._db.append_audit(
                "run_completed",
                user_id,
                {"case_id": case_id, "comparison_type": result.comparison_type.value},
                run_id=run_id,
            )
        except TimeoutError:
            logger.warning("Run %s timed out after %ss", run_id, self._timeout_s)
            self._db.update_run(run_id, status="failed", error_key=FailureMessageKey.TIMEOUT.value)
            await self._emit(
                run_id,
                state,
                RunEvent(type="failed", message_key=FailureMessageKey.TIMEOUT),
            )
            self._db.append_audit(
                "run_failed",
                user_id,
                {"reason": FailureMessageKey.TIMEOUT.value},
                run_id=run_id,
            )
        except PipelineError as exc:
            logger.warning("Run %s failed with key=%s", run_id, exc.message_key.value)
            self._db.update_run(run_id, status="failed", error_key=exc.message_key.value)
            await self._emit(
                run_id,
                state,
                RunEvent(type="failed", message_key=exc.message_key),
            )
            self._db.append_audit(
                "run_failed",
                user_id,
                {"reason": exc.message_key.value},
                run_id=run_id,
            )
        except asyncio.CancelledError:
            self._db.update_run(run_id, status="failed", error_key=FailureMessageKey.INTERNAL.value)
            raise
        except Exception:
            logger.exception("Unhandled error in run %s", run_id)
            self._db.update_run(run_id, status="failed", error_key=FailureMessageKey.INTERNAL.value)
            await self._emit(
                run_id,
                state,
                RunEvent(type="failed", message_key=FailureMessageKey.INTERNAL),
            )
            self._db.append_audit(
                "run_failed",
                user_id,
                {"reason": FailureMessageKey.INTERNAL.value},
                run_id=run_id,
            )
        finally:
            state.finished = True

    def choose_prior(self, run_id: str, prior_study_id: str) -> None:
        if self._db.get_run(run_id) is None:
            raise RunNotFoundError(f"Run not found: {run_id}")
        state = self._active.get(run_id)
        if state is None or state.pending_choice is None or state.pending_choice.done():
            raise RunConflictError(f"Run {run_id} is not waiting for a prior choice")
        if prior_study_id not in state.allowed_prior_ids:
            raise InvalidPriorChoiceError(f"Invalid prior_study_id: {prior_study_id}")
        state.pending_choice.set_result(prior_study_id)

    async def subscribe(
        self,
        run_id: str,
        *,
        last_event_id: int = 0,
    ) -> AsyncIterator[tuple[int, RunEvent]]:
        if self._db.get_run(run_id) is None:
            raise RunNotFoundError(f"Run not found: {run_id}")

        queue: asyncio.Queue[tuple[int, RunEvent]] = asyncio.Queue()
        state = self._active.get(run_id)
        if state is not None and not state.finished:
            state.subscribers.add(queue)

        last_sent = last_event_id
        try:
            # Replay all persisted events after last_event_id.
            replayed = self._db.list_events(run_id, after_id=last_sent)
            for event_id, event in replayed:
                last_sent = event_id
                yield event_id, event
                if event.type in {"done", "failed"}:
                    return

            if state is None or state.finished:
                # Re-read once in case final events landed before checking finished flag.
                for event_id, event in self._db.list_events(run_id, after_id=last_sent):
                    last_sent = event_id
                    yield event_id, event
                return

            while True:
                event_id, event = await queue.get()
                if event_id <= last_sent:
                    continue
                last_sent = event_id
                yield event_id, event
                if event.type in {"done", "failed"}:
                    return
        finally:
            if state is not None:
                state.subscribers.discard(queue)

    async def shutdown(self) -> None:
        tasks = [
            state.task
            for state in self._active.values()
            if state.task is not None and not state.task.done()
        ]
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)


class TestPipeline(Pipeline):
    """Deterministic fixture pipeline for tests ONLY (requires ALLOW_MOCK_INFERENCE=true)."""

    __test__ = False

    def __init__(
        self,
        *,
        allow_mock_inference: bool,
        step_delay_s: float = 0.0,
        fail_with: FailureMessageKey | None = None,
    ) -> None:
        if not allow_mock_inference:
            raise RuntimeError("TestPipeline requires ALLOW_MOCK_INFERENCE=true")
        self._step_delay_s = step_delay_s
        self._fail_with = fail_with

    async def _emit_step(
        self,
        ctx: PipelineContext,
        step_key: RunStepKey,
    ) -> None:
        await ctx.emit(RunEvent(type="step", step_key=step_key, status="active"))
        if self._step_delay_s > 0:
            await asyncio.sleep(self._step_delay_s)
        await ctx.emit(RunEvent(type="step", step_key=step_key, status="complete"))

    async def run(self, ctx: PipelineContext) -> ComparisonResult:
        if self._fail_with is not None:
            raise PipelineError(self._fail_with, "Configured test failure")

        await self._emit_step(ctx, RunStepKey.RECEIVED)

        try:
            internal_case = ctx.case_store.load_case_internal(ctx.case_id)
        except CaseNotFoundError as exc:
            raise PipelineError(FailureMessageKey.INTERNAL, str(exc)) from exc

        current_item = next(
            (
                s
                for s in internal_case.studies
                if s.study.study_id == internal_case.current_study_id
            ),
            None,
        )
        if current_item is None:
            raise PipelineError(FailureMessageKey.INTERNAL, "Current study missing")

        priors = get_prior_studies(ctx.case_id, ctx.case_store)
        if not priors:
            raise PipelineError(FailureMessageKey.NO_PRIOR, "No earlier chest scan")

        chosen_prior_id = ctx.prior_study_id
        if chosen_prior_id is None:
            if len(priors) > 1:
                options = [
                    PriorChoiceOption(
                        prior_study_id=p.study_id,
                        label=f"{p.modality.value} · {p.date.isoformat()} · {p.description}",
                    )
                    for p in priors
                ]
                chosen_prior_id = await ctx.wait_for_prior_choice(options)
            else:
                chosen_prior_id = priors[0].study_id

        prior_item = next(
            (s for s in internal_case.studies if s.study.study_id == chosen_prior_id),
            None,
        )
        if prior_item is None:
            raise PipelineError(FailureMessageKey.NOT_COMPARABLE, "Prior study not found")

        validation = validate_pair(current_item, prior_item)
        if not validation["ok"] or validation["comparison_type"] is None:
            raise PipelineError(FailureMessageKey.NOT_COMPARABLE, ",".join(validation["reasons"]))

        comparison_type: ComparisonType = validation["comparison_type"]
        await self._emit_step(ctx, RunStepKey.PRIOR_FOUND)
        await self._emit_step(ctx, RunStepKey.SCANS_READ)
        await self._emit_step(ctx, RunStepKey.COMPARED)
        await self._emit_step(ctx, RunStepKey.EVIDENCE_CHECKED)

        current_slice = 0 if (current_item.study.slice_count or 0) > 0 else None
        prior_slice = (
            0
            if (prior_item.study.modality.value == "CT" and (prior_item.study.slice_count or 0) > 0)
            else None
        )

        if comparison_type == ComparisonType.CT_CT:
            findings = [
                Finding(
                    finding_id="A",
                    title="Right upper lobe nodule",
                    region="right upper lobe",
                    laterality=Laterality.RIGHT,
                    change_type=ChangeType.LARGER,
                    detail="Nodular opacity in the right upper lobe appears larger than prior.",
                    evidence=[
                        EvidenceRef(
                            study_role=StudyRole.PRIOR,
                            study_id=prior_item.study.study_id,
                            slice_index=prior_slice,
                        ),
                        EvidenceRef(
                            study_role=StudyRole.CURRENT,
                            study_id=current_item.study.study_id,
                            slice_index=current_slice,
                        ),
                    ],
                    measurement=Measurement(prior_mm=5.0, current_mm=8.0, source="measure_tool"),
                ),
                Finding(
                    finding_id="B",
                    title="Left lower lobe linear band",
                    region="left lower lobe",
                    laterality=Laterality.LEFT,
                    change_type=ChangeType.STILL_PRESENT,
                    detail="Stable linear opacity in the left lower lobe remains visible.",
                    evidence=[
                        EvidenceRef(
                            study_role=StudyRole.CURRENT,
                            study_id=current_item.study.study_id,
                            slice_index=current_slice,
                        ),
                    ],
                    measurement=None,
                ),
            ]
            comparability_note = "Prior and current chest CT scans are comparable."
            spoken_summary = (
                "Two chest CT findings are ready for review: one right upper lobe nodule "
                "appears larger, and one left lower lobe linear band is still present."
            )
        else:
            findings = [
                Finding(
                    finding_id="A",
                    title="Right upper lobe opacity",
                    region="right upper lobe",
                    laterality=Laterality.RIGHT,
                    change_type=ChangeType.NOT_SEEN_BEFORE,
                    detail=(
                        "Focal opacity on current CT was not clearly seen on the prior chest X-ray."
                    ),
                    evidence=[
                        EvidenceRef(
                            study_role=StudyRole.PRIOR,
                            study_id=prior_item.study.study_id,
                            slice_index=None,
                        ),
                        EvidenceRef(
                            study_role=StudyRole.CURRENT,
                            study_id=current_item.study.study_id,
                            slice_index=current_slice,
                        ),
                    ],
                    measurement=None,
                ),
                Finding(
                    finding_id="B",
                    title="Left basal band",
                    region="left lower lobe",
                    laterality=Laterality.LEFT,
                    change_type=ChangeType.STILL_PRESENT,
                    detail="Linear opacity at the left base remains present qualitatively.",
                    evidence=[
                        EvidenceRef(
                            study_role=StudyRole.CURRENT,
                            study_id=current_item.study.study_id,
                            slice_index=current_slice,
                        ),
                    ],
                    measurement=None,
                ),
            ]
            comparability_note = (
                "Qualitative comparison only: prior chest X-ray and current chest CT "
                "use different imaging types, so sizes are not compared."
            )
            spoken_summary = (
                "Qualitative review ready: one right upper lobe opacity was not seen before "
                "on the prior chest X-ray, and one left basal band is still present."
            )

        held_back = [
            HeldBackItem(
                title="Peripheral subpleural shadow",
                reason="Not clearly matched across both scans; held back for manual review.",
            )
        ]

        return ComparisonResult(
            run_id=ctx.run_id,
            case_id=ctx.case_id,
            comparison_type=comparison_type,
            current_study_id=current_item.study.study_id,
            prior_study_id=prior_item.study.study_id,
            findings=findings,
            held_back=held_back,
            comparability_note=comparability_note,
            spoken_summary=spoken_summary,
        )
