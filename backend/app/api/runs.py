"""Run lifecycle, SSE streaming/replay, prior selection, and review gate endpoints."""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.api.auth import SessionUser, require_csrf_header, require_session
from app.api.limits import RateLimitExceeded, SlidingWindowLimiter
from app.runs import (
    InvalidPriorChoiceError,
    RunConflictError,
    RunEngine,
    RunNotFoundError,
)
from app.schemas import (
    ChangeType,
    ComparisonResult,
    IncludedFinding,
    PriorChoice,
    ReviewRequest,
    RunCreateRequest,
    RunEvent,
    RunStarted,
    SavedReport,
    SavedReportStudies,
    SavedReportStudy,
)
from app.storage.case_store import CaseStore
from app.storage.db import Database, DuplicateReportError


def format_report_disclaimer(reviewer_name: str) -> str:
    return (
        f"Prepared with AI assistance and reviewed by {reviewer_name}. "
        "Research prototype using public, de-identified images. Not for clinical decisions."
    )


CHANGE_LABELS: dict[ChangeType, str] = {
    ChangeType.NEW: "New",
    ChangeType.LARGER: "Larger",
    ChangeType.SMALLER: "Smaller",
    ChangeType.UNCHANGED: "Unchanged",
    ChangeType.STILL_PRESENT: "Still present",
    ChangeType.RESOLVED: "Resolved",
    ChangeType.NOT_SEEN_BEFORE: "Not seen before",
}

router = APIRouter(tags=["runs"], dependencies=[Depends(require_session)])


def _parse_last_event_id(raw: str | None) -> int:
    if not raw:
        return 0
    try:
        value = int(raw.strip())
    except ValueError:
        return 0
    return max(0, value)


@router.post(
    "/runs",
    response_model=RunStarted,
    dependencies=[Depends(require_csrf_header)],
)
async def start_run(
    payload: RunCreateRequest,
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> RunStarted:
    limiter: SlidingWindowLimiter = request.app.state.runs_limiter
    try:
        limiter.check_and_record(user.uid)
    except RateLimitExceeded as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS) from exc

    engine: RunEngine = request.app.state.run_engine
    if not engine.has_pipeline():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE)

    run_id = await engine.start(
        payload.case_id,
        payload.prior_study_id,
        user_id=user.uid,
    )
    return RunStarted(run_id=run_id)


@router.get(
    "/runs/{run_id}/events",
    response_model=RunEvent,
    responses={200: {"content": {"text/event-stream": {}}}},
)
async def run_events(run_id: str, request: Request) -> StreamingResponse:
    db: Database = request.app.state.db
    if db.get_run(run_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)

    last_event_id = _parse_last_event_id(request.headers.get("Last-Event-ID"))
    engine: RunEngine = request.app.state.run_engine

    async def event_stream() -> AsyncIterator[str]:
        async for event_id, event in engine.subscribe(run_id, last_event_id=last_event_id):
            data = event.model_dump_json(exclude_none=True)
            yield f"id: {event_id}\ndata: {data}\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/runs/{run_id}/prior-choice",
    response_model=RunStarted,
    dependencies=[Depends(require_csrf_header)],
)
async def choose_prior(
    run_id: str,
    payload: PriorChoice,
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> RunStarted:
    engine: RunEngine = request.app.state.run_engine
    try:
        engine.choose_prior(run_id, payload.prior_study_id)
    except RunNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND) from exc
    except RunConflictError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT) from exc
    except InvalidPriorChoiceError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST) from exc

    request.app.state.db.append_audit(
        "prior_chosen",
        user.uid,
        {"prior_study_id": payload.prior_study_id},
        run_id=run_id,
    )
    return RunStarted(run_id=run_id)


@router.get("/runs/{run_id}/result", response_model=ComparisonResult)
async def get_run_result(run_id: str, request: Request) -> ComparisonResult:
    db: Database = request.app.state.db
    if db.get_run(run_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    result = db.get_result(run_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return result


@router.post(
    "/runs/{run_id}/review",
    response_model=SavedReport,
    dependencies=[Depends(require_csrf_header)],
)
async def submit_review(
    run_id: str,
    payload: ReviewRequest,
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> SavedReport:
    db: Database = request.app.state.db
    if db.get_run(run_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)

    result = db.get_result(run_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT)

    if db.get_report_by_run(run_id) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT)

    expected_ids = {f.finding_id for f in result.findings}
    by_finding: dict[str, object] = {}
    decision_map = {}
    for decision in payload.decisions:
        if decision.finding_id in decision_map:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)
        if decision.finding_id not in expected_ids:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)
        decision_map[decision.finding_id] = decision
        by_finding[decision.finding_id] = decision

    if set(decision_map.keys()) != expected_ids:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)

    included: list[IncludedFinding] = []
    rejected_count = 0
    for finding in result.findings:
        decision = decision_map[finding.finding_id]
        if decision.action == "reject":
            rejected_count += 1
            continue
        if decision.action == "edit":
            edited = (decision.edited_text or "").strip()
            if not edited:
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY)
            action_label = "edited"
            final_text = edited
        else:
            action_label = "accepted"
            final_text = finding.detail

        included.append(
            IncludedFinding(
                finding_id=finding.finding_id,
                title=finding.title,
                change_type=finding.change_type,
                change_label=CHANGE_LABELS[finding.change_type],
                action=action_label,
                final_text=final_text,
                evidence=finding.evidence,
                measurement=finding.measurement,
            )
        )

    store: CaseStore = request.app.state.case_store
    case_obj = store.get_case(result.case_id)
    current_study = next(s for s in case_obj.studies if s.study_id == result.current_study_id)
    prior_study = next(s for s in case_obj.studies if s.study_id == result.prior_study_id)

    report = SavedReport(
        report_id=f"rep-{uuid.uuid4().hex[:12]}",
        run_id=run_id,
        case_id=result.case_id,
        saved_at=datetime.now(UTC),
        reviewer_name=user.reviewer_name,
        comparison_type=result.comparison_type,
        studies=SavedReportStudies(
            current=SavedReportStudy(
                type=current_study.modality.value,
                date=current_study.date.isoformat(),
            ),
            prior=SavedReportStudy(
                type=prior_study.modality.value,
                date=prior_study.date.isoformat(),
            ),
        ),
        comparability_note=result.comparability_note,
        included=included,
        rejected_count=rejected_count,
        held_back=result.held_back,
        disclaimer=format_report_disclaimer(user.reviewer_name),
    )

    try:
        db.save_report_with_decisions(report, payload.decisions)
    except DuplicateReportError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT) from exc

    return report
