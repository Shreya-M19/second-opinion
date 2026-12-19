"""Unit and API tests for P4 Voice (transcribe and speak endpoints)."""

import io
import wave
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api.auth import CSRF_HEADER_NAME, CSRF_HEADER_VALUE
from app.config import Settings, get_settings
from app.main import create_app
from app.schemas import (
    ChangeType,
    ComparisonResult,
    ComparisonType,
    EvidenceRef,
    Finding,
    Laterality,
    StudyRole,
)
from app.storage.db import Database
from app.voice.service import InvalidAudioError, VoiceService, validate_wav_16k_mono


def _make_wav_bytes(
    *,
    sample_rate: int = 16000,
    channels: int = 1,
    sampwidth: int = 2,
    duration_s: float = 1.0,
) -> bytes:
    nframes = int(sample_rate * duration_s)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sampwidth)
        wf.setframerate(sample_rate)
        dtype = np.int16 if sampwidth == 2 else np.uint8
        samples = np.zeros(nframes * channels, dtype=dtype)
        wf.writeframes(samples.tobytes())
    return buf.getvalue()


class _FakeGenAiModels:
    def __init__(self, *, fail_tts: bool = False) -> None:
        self.fail_tts = fail_tts
        self.calls: list[str] = []

    def generate_content(self, *, model: str, contents: object, config: object) -> object:
        del contents, config
        self.calls.append(model)
        if "tts" in model:
            if self.fail_tts:
                raise RuntimeError("TTS unavailable")
            raw_pcm = np.zeros(2400, dtype=np.int16).tobytes()
            part = SimpleNamespace(
                inline_data=SimpleNamespace(data=raw_pcm, mime_type="audio/L16;rate=24000")
            )
            cand = SimpleNamespace(content=SimpleNamespace(parts=[part]))
            return SimpleNamespace(
                candidates=[cand],
                usage_metadata=SimpleNamespace(prompt_token_count=12, candidates_token_count=40),
            )
        return SimpleNamespace(
            text="What changed since the last scan?",
            usage_metadata=SimpleNamespace(prompt_token_count=30, candidates_token_count=8),
        )


def test_wav_validation_rejects_bad_rate_channels_duration_size_and_non_wav() -> None:
    good = _make_wav_bytes(sample_rate=16000, channels=1, duration_s=1.5)
    assert validate_wav_16k_mono(good) == pytest.approx(1.5, abs=0.05)

    with pytest.raises(InvalidAudioError, match="RIFF WAVE"):
        validate_wav_16k_mono(b"not-a-wav-file")

    with pytest.raises(InvalidAudioError, match="16000 Hz"):
        validate_wav_16k_mono(_make_wav_bytes(sample_rate=44100))

    with pytest.raises(InvalidAudioError, match="mono"):
        validate_wav_16k_mono(_make_wav_bytes(channels=2))

    with pytest.raises(InvalidAudioError, match="15s limit"):
        validate_wav_16k_mono(_make_wav_bytes(duration_s=16.0))

    with pytest.raises(InvalidAudioError, match="1 MB"):
        validate_wav_16k_mono(b"RIFF" + b"\0" * 1_000_010)


def test_voice_endpoints_stt_speak_caching_and_503_fallback() -> None:
    settings = Settings(
        app_env="dev",
        auth_mode="dev",
        session_secret="voice-secret",
        model_fast="gemini-fast-test",
        model_transcribe="",  # Explicit fallback to MODEL_FAST
        model_tts="gemini-tts-test",
    )
    db = Database(":memory:")
    fake_models = _FakeGenAiModels(fail_tts=False)
    fake_client = SimpleNamespace(models=fake_models)
    voice_svc = VoiceService(settings, db, genai_client=fake_client)
    app = create_app(settings=settings, db=db, voice_service=voice_svc)

    csrf = {CSRF_HEADER_NAME: CSRF_HEADER_VALUE}
    with TestClient(app) as client:
        client.post("/api/session", json={"dev_user": "Dr. Voice"}, headers=csrf)

        # 1. Invalid WAV -> 400 internal
        bad_stt = client.post(
            "/api/voice/transcribe",
            content=b"invalid-audio",
            headers={**csrf, "Content-Type": "audio/wav"},
        )
        assert bad_stt.status_code == 400
        assert bad_stt.json() == {"message_key": "internal"}

        # 2. Valid 16 kHz mono WAV -> transcript, uses MODEL_FAST when MODEL_TRANSCRIBE unset
        good_wav = _make_wav_bytes(duration_s=1.0)
        ok_stt = client.post(
            "/api/voice/transcribe",
            content=good_wav,
            headers={**csrf, "Content-Type": "audio/wav"},
        )
        assert ok_stt.status_code == 200
        assert ok_stt.json() == {"text": "What changed since the last scan?"}
        assert fake_models.calls[-1] == "gemini-fast-test"

        # 3. Speak refuses unfinished runs and rejects client-supplied text
        db.create_run(
            run_id="run-running",
            case_id="DEMO-CT-01",
            prior_study_id=None,
            user_id="u1",
            status="running",
        )
        unfinished = client.post("/api/runs/run-running/speak", headers=csrf)
        assert unfinished.status_code == 409

        db.create_run(
            run_id="run-done",
            case_id="DEMO-CT-01",
            prior_study_id="p1",
            user_id="u1",
            status="done",
        )
        db.save_result(
            "run-done",
            ComparisonResult(
                run_id="run-done",
                case_id="DEMO-CT-01",
                comparison_type=ComparisonType.CT_CT,
                current_study_id="c1",
                prior_study_id="p1",
                findings=[
                    Finding(
                        finding_id="A",
                        title="Right upper lobe nodule",
                        region="right upper lobe",
                        laterality=Laterality.RIGHT,
                        change_type=ChangeType.NEW,
                        detail="New nodule.",
                        evidence=[
                            EvidenceRef(study_role=StudyRole.CURRENT, study_id="c1", slice_index=0)
                        ],
                    )
                ],
                held_back=[],
                comparability_note="Same scan type · slices matched",
                spoken_summary="One change to review: a new nodule in the right upper lobe.",
            ),
        )

        # Reject non-empty client payload
        client_text_attempt = client.post(
            "/api/runs/run-done/speak",
            json={"text": "Speak arbitrary text"},
            headers=csrf,
        )
        assert client_text_attempt.status_code == 400

        # Valid speak synthesizes WAV header around raw PCM and caches per run
        speak_1 = client.post("/api/runs/run-done/speak", headers=csrf)
        assert speak_1.status_code == 200
        assert speak_1.headers["content-type"] == "audio/wav"
        assert speak_1.content[:4] == b"RIFF"
        tts_calls_before = sum(1 for c in fake_models.calls if c == "gemini-tts-test")
        speak_2 = client.post("/api/runs/run-done/speak", headers=csrf)
        assert speak_2.status_code == 200
        assert sum(1 for c in fake_models.calls if c == "gemini-tts-test") == tts_calls_before

    # 4. Failing TTS returns 503 with message_key analysis_unavailable
    fail_svc = VoiceService(
        settings, db, genai_client=SimpleNamespace(models=_FakeGenAiModels(fail_tts=True))
    )
    app_fail = create_app(settings=settings, db=db, voice_service=fail_svc)
    with TestClient(app_fail) as client_fail:
        client_fail.post("/api/session", json={"dev_user": "Dr. Voice"}, headers=csrf)
        res_503 = client_fail.post("/api/runs/run-done/speak", headers=csrf)
        assert res_503.status_code == 503
        assert res_503.json() == {"message_key": "analysis_unavailable"}


@pytest.mark.live
def test_live_stt_transcribe() -> None:
    cfg = get_settings()
    if not cfg.google_api_key or cfg.google_api_key.startswith("REPLACE_WITH_"):
        pytest.skip("GOOGLE_API_KEY not configured for live STT test")
    db = Database(":memory:")
    svc = VoiceService(cfg, db)
    import asyncio

    wav = _make_wav_bytes(duration_s=1.0)
    out = asyncio.run(svc.transcribe(wav, actor="live-test"))
    assert isinstance(out, str)
