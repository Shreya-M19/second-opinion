"""FastAPI application entrypoint (P0 scaffold — stub routes)."""

from fastapi import APIRouter, FastAPI, Query, status
from fastapi.responses import JSONResponse, Response

from app.schemas import (
    AskRequest,
    AskResponse,
    Case,
    CaseSummary,
    ComparisonResult,
    ErrorResponse,
    FailureMessageKey,
    HealthResponse,
    PriorChoice,
    ReviewRequest,
    RunCreateRequest,
    RunEvent,
    RunStarted,
    SavedReport,
    SessionRequest,
    SessionResponse,
    Transcript,
)


def _not_implemented() -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        content=ErrorResponse(message_key=FailureMessageKey.INTERNAL).model_dump(),
    )


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    app = FastAPI(
        title="Second Opinion API",
        version="0.1.0",
        description="Follow-up chest scan comparison API (scaffold).",
    )

    api = APIRouter(prefix="/api")

    @api.get("/health", response_model=HealthResponse, tags=["health"])
    async def health() -> HealthResponse:
        return HealthResponse(status="ok")

    @api.post("/session", response_model=SessionResponse, tags=["auth"])
    async def create_session(payload: SessionRequest) -> JSONResponse:
        del payload
        return _not_implemented()

    @api.delete("/session", tags=["auth"])
    async def delete_session() -> JSONResponse:
        return _not_implemented()

    @api.get("/cases", response_model=list[CaseSummary], tags=["cases"])
    async def list_cases() -> JSONResponse:
        return _not_implemented()

    @api.get("/cases/{case_id}", response_model=Case, tags=["cases"])
    async def get_case(case_id: str) -> JSONResponse:
        del case_id
        return _not_implemented()

    @api.get(
        "/studies/{study_id}/slices/{index}",
        responses={200: {"content": {"image/jpeg": {}}}},
        tags=["studies"],
    )
    async def get_slice(
        study_id: str,
        index: int,
        window: str = Query(default="lung", pattern="^(lung|soft)$"),
    ) -> Response:
        del study_id, index, window
        return _not_implemented()

    @api.get(
        "/studies/{study_id}/image",
        responses={200: {"content": {"image/jpeg": {}}}},
        tags=["studies"],
    )
    async def get_xray_image(study_id: str) -> Response:
        del study_id
        return _not_implemented()

    @api.post("/runs", response_model=RunStarted, tags=["runs"])
    async def start_run(payload: RunCreateRequest) -> JSONResponse:
        del payload
        return _not_implemented()

    @api.get(
        "/runs/{run_id}/events",
        response_model=RunEvent,
        responses={200: {"content": {"text/event-stream": {}}}},
        tags=["runs"],
    )
    async def run_events(run_id: str) -> JSONResponse:
        del run_id
        return _not_implemented()

    @api.post("/runs/{run_id}/prior-choice", response_model=RunStarted, tags=["runs"])
    async def choose_prior(run_id: str, payload: PriorChoice) -> JSONResponse:
        del run_id, payload
        return _not_implemented()

    @api.get("/runs/{run_id}/result", response_model=ComparisonResult, tags=["runs"])
    async def get_run_result(run_id: str) -> JSONResponse:
        del run_id
        return _not_implemented()

    @api.post("/runs/{run_id}/review", response_model=SavedReport, tags=["runs"])
    async def submit_review(run_id: str, payload: ReviewRequest) -> JSONResponse:
        del run_id, payload
        return _not_implemented()

    @api.post(
        "/runs/{run_id}/speak",
        responses={200: {"content": {"audio/wav": {}}}},
        tags=["voice"],
    )
    async def speak_run(run_id: str) -> Response:
        del run_id
        return _not_implemented()

    @api.get("/reports/{report_id}", response_model=SavedReport, tags=["reports"])
    async def get_report(report_id: str) -> JSONResponse:
        del report_id
        return _not_implemented()

    @api.post("/ask", response_model=AskResponse, tags=["ask"])
    async def ask(payload: AskRequest) -> JSONResponse:
        del payload
        return _not_implemented()

    @api.post("/voice/transcribe", response_model=Transcript, tags=["voice"])
    async def transcribe_voice() -> JSONResponse:
        return _not_implemented()

    app.include_router(api)
    return app


app = create_app()
