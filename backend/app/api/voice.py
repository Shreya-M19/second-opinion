"""Voice routes: `POST /api/voice/transcribe` and `POST /api/runs/{run_id}/speak`."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from app.agents.llm_client import ProviderUnavailableError
from app.api.auth import SessionUser, require_csrf_header, require_session
from app.api.limits import MAX_AUDIO_BYTES
from app.schemas import Transcript
from app.storage.db import Database
from app.voice.service import InvalidAudioError, VoiceService

router = APIRouter(
    tags=["voice"],
    dependencies=[Depends(require_session), Depends(require_csrf_header)],
)


@router.post("/voice/transcribe", response_model=Transcript)
async def transcribe_voice(
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> Transcript:
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_AUDIO_BYTES:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)
        except ValueError:
            pass

    body = await request.body()
    if len(body) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)

    voice_service: VoiceService = request.app.state.voice_service
    try:
        text = await voice_service.transcribe(body, actor=user.uid)
    except InvalidAudioError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST) from exc
    except ProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE) from exc

    return Transcript(text=text)


@router.post(
    "/runs/{run_id}/speak",
    responses={200: {"content": {"audio/wav": {}}}},
)
async def speak_run(
    run_id: str,
    request: Request,
    user: SessionUser = Depends(require_session),  # noqa: B008
) -> Response:
    # Client must never supply arbitrary text to synthesize
    raw_body = await request.body()
    if raw_body and raw_body.strip() not in {b"", b"{}"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST)

    db: Database = request.app.state.db
    run_record = db.get_run(run_id)
    if run_record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    if run_record.status != "done":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT)

    result = db.get_result(run_id)
    if result is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT)

    voice_service: VoiceService = request.app.state.voice_service
    try:
        wav_bytes = await voice_service.synthesize_run_summary(
            run_id=run_id,
            spoken_summary=result.spoken_summary,
            actor=user.uid,
        )
    except ProviderUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE) from exc

    return Response(
        content=wav_bytes,
        media_type="audio/wav",
        headers={"Cache-Control": "private, max-age=3600"},
    )
