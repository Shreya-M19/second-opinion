"""FastAPI application entrypoint (P2 foundation + P3 ADK runtime graph)."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.agents import AdkComparisonPipeline, GenAiLlmGateway, LlmGateway
from app.api import ask, auth, cases, reports, runs, voice
from app.api.limits import ASKS_PER_USER_PER_HOUR, RUNS_PER_USER_PER_HOUR, SlidingWindowLimiter
from app.config import Settings, get_settings
from app.imaging.providers.base import ImagingProvider
from app.imaging.providers.gemini import GeminiImagingProvider
from app.imaging.providers.medgemma_queue import MedGemmaQueueProvider
from app.prompts.loader import load_all_prompts
from app.runs import Pipeline, RunEngine, TestPipeline
from app.schemas import ErrorResponse, FailureMessageKey, HealthResponse
from app.storage.case_store import CaseStore
from app.storage.db import Database, ReportUploader
from app.voice import VoiceService

logger = logging.getLogger(__name__)

_DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / "data" / "second_opinion.db"
_DEFAULT_FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
_DEV_CORS_ORIGINS = ["http://localhost:5173"]


def _error_response(
    status_code: int, key: FailureMessageKey = FailureMessageKey.INTERNAL
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content=ErrorResponse(message_key=key).model_dump(),
    )


def _build_default_pipeline(
    cfg: Settings,
    db: Database,
    llm_gateway: LlmGateway,
    imaging_provider: ImagingProvider | None,
    gcs_client: Any | None,
) -> Pipeline:
    if cfg.image_provider == "mock":
        return TestPipeline(allow_mock_inference=cfg.allow_mock_inference)

    resolved_imaging = imaging_provider
    if resolved_imaging is None:
        if cfg.image_provider == "gemini":
            resolved_imaging = GeminiImagingProvider(llm_gateway)
        elif cfg.image_provider == "medgemma":
            resolved_imaging = MedGemmaQueueProvider(cfg, db, gcs_client=gcs_client)
        else:
            raise ValueError(f"Unsupported IMAGE_PROVIDER: {cfg.image_provider}")

    return AdkComparisonPipeline(
        settings=cfg,
        llm=llm_gateway,
        imaging_provider=resolved_imaging,
    )


def create_app(
    *,
    settings: Settings | None = None,
    case_store: CaseStore | None = None,
    db: Database | None = None,
    pipeline: Pipeline | None = None,
    llm_gateway: LlmGateway | None = None,
    imaging_provider: ImagingProvider | None = None,
    voice_service: VoiceService | None = None,
    token_verifier: auth.TokenVerifier | None = None,
    report_uploader: ReportUploader | None = None,
    gcs_client: Any | None = None,
    run_timeout_s: float = 180.0,
    frontend_dist: Path | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application."""
    cfg = settings or get_settings()

    if cfg.image_provider == "mock" and not cfg.allow_mock_inference:
        raise RuntimeError(
            "Refusing to start: IMAGE_PROVIDER=mock requires ALLOW_MOCK_INFERENCE=true"
        )
    if cfg.app_env == "prod" and cfg.auth_mode == "dev":
        raise RuntimeError("Refusing to start: AUTH_MODE=dev is not allowed when APP_ENV=prod")

    # Load all runtime prompts at startup so missing/corrupt prompt files fail early
    load_all_prompts()

    session_manager = auth.SessionManager(cfg, token_verifier=token_verifier)
    resolved_store = case_store or CaseStore(
        mode=cfg.case_store,
        gcs_bucket=cfg.gcs_bucket,
        gcs_client=gcs_client,
    )
    resolved_db = db or Database(
        db_path=_DEFAULT_DB_PATH,
        mirror_to_gcs=(cfg.case_store == "gcs"),
        gcs_bucket=cfg.gcs_bucket,
        gcs_client=gcs_client,
        report_uploader=report_uploader,
    )
    resolved_llm = llm_gateway or GenAiLlmGateway(cfg, resolved_db)
    resolved_voice = voice_service or VoiceService(cfg, resolved_db)
    resolved_pipeline = pipeline or _build_default_pipeline(
        cfg, resolved_db, resolved_llm, imaging_provider, gcs_client
    )
    run_engine = RunEngine(
        db=resolved_db,
        case_store=resolved_store,
        pipeline=resolved_pipeline,
        timeout_s=run_timeout_s,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        try:
            yield
        finally:
            await run_engine.shutdown()

    app = FastAPI(
        title="Second Opinion API",
        version="0.1.0",
        description="Follow-up chest scan comparison API.",
        lifespan=lifespan,
    )

    app.state.settings = cfg
    app.state.session_manager = session_manager
    app.state.case_store = resolved_store
    app.state.db = resolved_db
    app.state.llm_gateway = resolved_llm
    app.state.voice_service = resolved_voice
    app.state.run_engine = run_engine
    app.state.runs_limiter = SlidingWindowLimiter(RUNS_PER_USER_PER_HOUR)
    app.state.asks_limiter = SlidingWindowLimiter(ASKS_PER_USER_PER_HOUR)
    app.state.auth_limiter = SlidingWindowLimiter(25)

    if cfg.app_env == "dev":
        app.add_middleware(
            CORSMiddleware,
            allow_origins=_DEV_CORS_ORIGINS,
            allow_credentials=True,
            allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
            allow_headers=["*"],
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        del request
        if isinstance(exc.detail, dict) and "message_key" in exc.detail:
            return JSONResponse(status_code=exc.status_code, content=exc.detail)
        key = (
            FailureMessageKey.ANALYSIS_UNAVAILABLE
            if exc.status_code == status.HTTP_503_SERVICE_UNAVAILABLE
            else FailureMessageKey.INTERNAL
        )
        return _error_response(exc.status_code, key)

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        del request, exc
        return _error_response(status.HTTP_422_UNPROCESSABLE_ENTITY)

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        run_id = request.path_params.get("run_id")
        if run_id:
            logger.exception("Unhandled exception on %s (run_id=%s)", request.url.path, run_id)
        else:
            logger.exception("Unhandled exception on %s", request.url.path)
        del exc
        return _error_response(status.HTTP_500_INTERNAL_SERVER_ERROR)

    api = APIRouter(prefix="/api")

    @api.get("/health", response_model=HealthResponse, tags=["health"])
    async def health() -> HealthResponse:
        return HealthResponse(status="ok")

    api.include_router(auth.router)
    api.include_router(cases.router)
    api.include_router(runs.router)
    api.include_router(reports.router)
    api.include_router(ask.router)
    api.include_router(voice.router)

    app.include_router(api)

    dist_dir = frontend_dist if frontend_dist is not None else _DEFAULT_FRONTEND_DIST
    index_file = dist_dir / "index.html"
    if (cfg.app_env == "prod" or frontend_dist is not None) and index_file.is_file():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/") or full_path == "api":
                raise StarletteHTTPException(status_code=status.HTTP_404_NOT_FOUND)
            candidate = (dist_dir / full_path).resolve()
            if dist_dir.resolve() in candidate.parents and candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(index_file))

    return app


app = create_app()
