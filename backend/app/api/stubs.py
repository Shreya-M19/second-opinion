"""Protected stub routes reserved for P3 (ask) and P4 (voice transcribe/speak)."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse

from app.api.auth import SessionUser, require_csrf_header, require_session
from app.api.limits import MAX_AUDIO_BYTES, RateLimitExceeded, SlidingWindowLimiter
from app.schemas import AskRequest, AskResponse, ErrorResponse, FailureMessageKey, Transcript

router = APIRouter(dependencies=[Depends(require_session), Depends(require_csrf_header)])


def _not_implemented() -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        content=ErrorResponse(message_key=FailureMessageKey.INTERNAL).model_dump(),
    )


@router.post("/ask", response_model=AskResponse, tags=["ask"])
async def ask(
    payload: AskRequest,
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> JSONResponse:
    del payload
    limiter: SlidingWindowLimiter = request.app.state.asks_limiter
    try:
        limiter.check_and_record(user.uid)
    except RateLimitExceeded as exc:
        raise HTTPException(status_code=status.HTTP_429_TOO_MANY_REQUESTS) from exc
    return _not_implemented()


@router.post("/voice/transcribe", response_model=Transcript, tags=["voice"])
async def transcribe_voice(request: Request) -> JSONResponse:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_AUDIO_BYTES:
                raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE)
        except ValueError:
            pass
    body = await request.body()
    if len(body) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=status.HTTP_413_CONTENT_TOO_LARGE)
    return _not_implemented()


@router.post(
    "/runs/{run_id}/speak",
    responses={200: {"content": {"audio/wav": {}}}},
    tags=["voice"],
)
async def speak_run(run_id: str) -> Response:
    del run_id
    return _not_implemented()
