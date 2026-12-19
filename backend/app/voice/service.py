"""Voice transcription (16 kHz mono PCM16 WAV) and cached run-summary TTS synthesis."""

import asyncio
import io
import re
import time
import wave
from typing import Any

from app.agents.llm_client import ProviderUnavailableError, resolve_model_id
from app.api.limits import MAX_AUDIO_BYTES
from app.config import Settings
from app.prompts.loader import get_prompt
from app.storage.db import Database

REQUIRED_SAMPLE_RATE = 16000
REQUIRED_CHANNELS = 1
REQUIRED_SAMPLE_WIDTH = 2  # 16-bit PCM
MAX_DURATION_S = 15.05
DEFAULT_TTS_SAMPLE_RATE = 24000

_RATE_RE = re.compile(r"rate=(\d+)", re.IGNORECASE)


class InvalidAudioError(ValueError):
    """Raised when uploaded audio fails 16 kHz mono PCM16 WAV validation."""


def validate_wav_16k_mono(data: bytes) -> float:
    """Validate WAV header & bounds (16 kHz, mono, 16-bit PCM, <= 15 s, <= 1 MB).

    Returns audio duration in seconds.
    """
    if not data:
        raise InvalidAudioError("Empty audio payload")
    if len(data) > MAX_AUDIO_BYTES:
        raise InvalidAudioError("Audio exceeds 1 MB limit")
    if len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise InvalidAudioError("Payload is not a RIFF WAVE file")

    try:
        with wave.open(io.BytesIO(data), "rb") as wf:
            channels = wf.getnchannels()
            sampwidth = wf.getsampwidth()
            framerate = wf.getframerate()
            nframes = wf.getnframes()
            comptype = wf.getcomptype()
    except wave.Error as exc:
        raise InvalidAudioError(f"Malformed WAV header: {exc}") from exc

    if comptype != "NONE":
        raise InvalidAudioError(f"Unsupported WAV compression: {comptype}")
    if channels != REQUIRED_CHANNELS:
        raise InvalidAudioError(f"Expected mono WAV (1 channel), got {channels}")
    if sampwidth != REQUIRED_SAMPLE_WIDTH:
        raise InvalidAudioError(f"Expected 16-bit PCM WAV, got {sampwidth * 8}-bit")
    if framerate != REQUIRED_SAMPLE_RATE:
        raise InvalidAudioError(f"Expected 16000 Hz WAV, got {framerate} Hz")

    duration_s = nframes / float(framerate) if framerate > 0 else 0.0
    if duration_s <= 0.0:
        raise InvalidAudioError("WAV contains zero audio frames")
    if duration_s > MAX_DURATION_S:
        raise InvalidAudioError(f"Audio duration {duration_s:.2f}s exceeds 15s limit")
    return duration_s


def wrap_pcm16_as_wav(raw_audio: bytes, sample_rate: int = DEFAULT_TTS_SAMPLE_RATE) -> bytes:
    """Return ``raw_audio`` directly if already RIFF WAVE, else wrap mono PCM16 in a WAV header."""
    if len(raw_audio) >= 12 and raw_audio[:4] == b"RIFF" and raw_audio[8:12] == b"WAVE":
        return raw_audio
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(raw_audio)
    return buf.getvalue()


def _extract_sample_rate(mime_type: str | None) -> int:
    if not mime_type:
        return DEFAULT_TTS_SAMPLE_RATE
    match = _RATE_RE.search(mime_type)
    if match:
        return max(8000, int(match.group(1)))
    return DEFAULT_TTS_SAMPLE_RATE


class VoiceService:
    """Handles STT (`MODEL_TRANSCRIBE` / `MODEL_FAST`) and per-run cached TTS (`MODEL_TTS`)."""

    def __init__(
        self,
        settings: Settings,
        db: Database,
        *,
        genai_client: Any | None = None,
        timeout_s: float = 45.0,
    ) -> None:
        self._settings = settings
        self._db = db
        self._client = genai_client
        self._timeout_s = timeout_s
        self._tts_cache: dict[str, bytes] = {}

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        api_key = (self._settings.google_api_key or "").strip()
        if not api_key or api_key.startswith("REPLACE_WITH_"):
            raise ProviderUnavailableError("GOOGLE_API_KEY is not configured")
        from google import genai

        self._client = genai.Client(api_key=api_key)
        return self._client

    async def transcribe(self, wav_bytes: bytes, *, actor: str) -> str:
        """Validate 16 kHz mono WAV and transcribe via `stt.md` without storing audio."""
        duration_s = validate_wav_16k_mono(wav_bytes)
        model_id = resolve_model_id(self._settings, "MODEL_TRANSCRIBE")
        prompt = get_prompt("stt")

        from google.genai import types

        client = self._get_client()
        config = types.GenerateContentConfig(
            system_instruction=prompt.system_instruction,
            temperature=0.0,
        )
        contents = [
            prompt.body,
            types.Part.from_bytes(data=wav_bytes, mime_type="audio/wav"),
        ]

        t0 = time.monotonic()
        try:
            if hasattr(client, "aio") and hasattr(client.aio, "models"):
                coro = client.aio.models.generate_content(
                    model=model_id,
                    contents=contents,
                    config=config,
                )
            else:
                coro = asyncio.to_thread(
                    client.models.generate_content,
                    model=model_id,
                    contents=contents,
                    config=config,
                )
            response = await asyncio.wait_for(coro, timeout=self._timeout_s)
        except Exception as exc:
            raise ProviderUnavailableError("STT call failed") from exc

        latency_ms = int((time.monotonic() - t0) * 1000)
        usage = getattr(response, "usage_metadata", None)
        in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
        out_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
        transcript = (getattr(response, "text", None) or "").strip()

        self._db.record_cost(
            provider="gemini",
            model_id=model_id,
            input_tokens=in_tok,
            output_tokens=out_tok,
            latency_ms=latency_ms,
        )
        self._db.append_audit(
            "voice_transcribe",
            actor,
            {
                "provider": "gemini",
                "model_id": model_id,
                "prompt_version": prompt.version,
                "duration_s": round(duration_s, 2),
                "latency_ms": latency_ms,
            },
        )
        return transcript

    async def synthesize_run_summary(
        self,
        *,
        run_id: str,
        spoken_summary: str,
        actor: str,
    ) -> bytes:
        """Synthesize WAV audio for a completed run's `spoken_summary` (cached per run)."""
        cached = self._tts_cache.get(run_id)
        if cached is not None:
            return cached

        summary = spoken_summary.strip()
        if not summary:
            raise ProviderUnavailableError("Run has empty spoken_summary")

        model_id = resolve_model_id(self._settings, "MODEL_TTS")
        prompt = get_prompt("tts")
        rendered_prompt = prompt.body.replace("{spoken_summary}", summary)

        from google.genai import types

        client = self._get_client()
        config = types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name="Kore")
                )
            ),
        )

        t0 = time.monotonic()
        try:
            if hasattr(client, "aio") and hasattr(client.aio, "models"):
                coro = client.aio.models.generate_content(
                    model=model_id,
                    contents=rendered_prompt,
                    config=config,
                )
            else:
                coro = asyncio.to_thread(
                    client.models.generate_content,
                    model=model_id,
                    contents=rendered_prompt,
                    config=config,
                )
            response = await asyncio.wait_for(coro, timeout=self._timeout_s)
        except Exception as exc:
            raise ProviderUnavailableError("TTS call failed") from exc

        latency_ms = int((time.monotonic() - t0) * 1000)
        audio_bytes: bytes | None = None
        mime_type: str | None = None

        candidates = getattr(response, "candidates", None) or []
        for cand in candidates:
            content = getattr(cand, "content", None)
            for part in getattr(content, "parts", None) or []:
                inline = getattr(part, "inline_data", None)
                data = getattr(inline, "data", None) if inline else None
                if isinstance(data, (bytes, bytearray)) and len(data) > 0:
                    audio_bytes = bytes(data)
                    mime_type = getattr(inline, "mime_type", None)
                    break
            if audio_bytes:
                break

        if not audio_bytes:
            raise ProviderUnavailableError("TTS returned no audio data")

        wav_bytes = wrap_pcm16_as_wav(audio_bytes, sample_rate=_extract_sample_rate(mime_type))
        self._tts_cache[run_id] = wav_bytes

        usage = getattr(response, "usage_metadata", None)
        in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
        out_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
        self._db.record_cost(
            provider="gemini",
            model_id=model_id,
            input_tokens=in_tok,
            output_tokens=out_tok,
            latency_ms=latency_ms,
            run_id=run_id,
        )
        self._db.append_audit(
            "voice_speak",
            actor,
            {
                "provider": "gemini",
                "model_id": model_id,
                "prompt_version": prompt.version,
                "latency_ms": latency_ms,
            },
            run_id=run_id,
        )
        return wav_bytes
