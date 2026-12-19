"""Structured Gemini gateway enforcing env model IDs, timeouts, retries, and audit logging."""

import asyncio
import logging
import random
import time
from abc import ABC, abstractmethod
from typing import Any

from pydantic import BaseModel

from app.config import Settings
from app.prompts.loader import PromptSpec
from app.schemas.guard import parse_or_repair
from app.storage.db import Database

logger = logging.getLogger(__name__)

LLM_TIMEOUT_S = 60.0


class ProviderUnavailableError(Exception):
    """Raised when the configured model/imaging provider is unavailable or misconfigured."""


def resolve_model_id(settings: Settings, model_env: str) -> str:
    mapping = {
        "MODEL_FAST": settings.model_fast,
        "MODEL_REASONING": settings.model_reasoning,
        "MODEL_ESCALATION": settings.model_escalation,
        "MODEL_TRANSCRIBE": settings.model_transcribe or settings.model_fast,
        "MODEL_TTS": settings.model_tts,
    }
    model_id = (mapping.get(model_env) or "").strip()
    if not model_id or model_id.startswith("REPLACE_WITH_"):
        raise ProviderUnavailableError(f"Model env var {model_env} is not configured")
    return model_id


def _is_retryable_exc(exc: Exception) -> bool:
    code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if isinstance(code, int) and (code == 429 or 500 <= code < 600):
        return True
    name = type(exc).__name__.lower()
    if any(tok in name for tok in ("connect", "timeout", "protocol", "network", "ssl")):
        return True
    msg = str(exc).lower()
    return any(
        tok in msg
        for tok in ("429", "rate limit", "503", "unavailable", "eof", "connection", "timed out")
    )


class LlmGateway(ABC):
    """Interface for structured JSON + multimodal Gemini calls (mockable with recorded fixtures)."""

    @abstractmethod
    async def generate_structured[T: BaseModel](
        self,
        *,
        prompt: PromptSpec,
        user_content: str | list[Any],
        schema_cls: type[T],
        agent_name: str,
        run_id: str | None = None,
    ) -> T:
        """Generate and validate structured JSON output matching ``schema_cls``."""


class GenAiLlmGateway(LlmGateway):
    """Live Google GenAI SDK implementation."""

    def __init__(
        self,
        settings: Settings,
        db: Database,
        *,
        genai_client: Any | None = None,
        timeout_s: float = LLM_TIMEOUT_S,
    ) -> None:
        self._settings = settings
        self._db = db
        self._client = genai_client
        self._timeout_s = timeout_s

    def _get_client(self) -> Any:
        if self._client is not None:
            return self._client
        api_key = (self._settings.google_api_key or "").strip()
        if not api_key or api_key.startswith("REPLACE_WITH_"):
            raise ProviderUnavailableError("GOOGLE_API_KEY is not configured")
        from google import genai

        self._client = genai.Client(api_key=api_key)
        return self._client

    async def _raw_call(
        self,
        *,
        model_id: str,
        system_instruction: str,
        temperature: float,
        contents: Any,
        schema_cls: type[BaseModel],
    ) -> tuple[str, int, int, int]:
        from google.genai import types

        client = self._get_client()
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=temperature,
            response_mime_type="application/json",
            response_schema=schema_cls,
        )

        last_exc: Exception | None = None
        for attempt in range(3):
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
                latency_ms = int((time.monotonic() - t0) * 1000)
                usage = getattr(response, "usage_metadata", None)
                in_tok = int(getattr(usage, "prompt_token_count", 0) or 0)
                out_tok = int(getattr(usage, "candidates_token_count", 0) or 0)
                text = getattr(response, "text", None) or ""
                return text, in_tok, out_tok, latency_ms
            except TimeoutError as exc:
                last_exc = exc
                break
            except Exception as exc:
                last_exc = exc
                if attempt < 2 and _is_retryable_exc(exc):
                    logger.warning(
                        "Retryable LLM error on model=%s attempt=%d (%s); retrying",
                        model_id,
                        attempt + 1,
                        type(exc).__name__,
                    )
                    await asyncio.sleep(1.2 * (attempt + 1) + random.uniform(0.1, 0.8))
                    continue
                logger.warning(
                    "LLM call failed on model=%s: %s: %s",
                    model_id,
                    type(exc).__name__,
                    str(exc)[:200],
                )
                break

        raise ProviderUnavailableError(f"LLM call failed ({type(last_exc).__name__})") from last_exc

    async def generate_structured[T: BaseModel](
        self,
        *,
        prompt: PromptSpec,
        user_content: str | list[Any],
        schema_cls: type[T],
        agent_name: str,
        run_id: str | None = None,
    ) -> T:
        model_id = resolve_model_id(self._settings, prompt.model_env)
        raw_text, in_tok, out_tok, latency_ms = await self._raw_call(
            model_id=model_id,
            system_instruction=prompt.system_instruction,
            temperature=prompt.temperature,
            contents=user_content,
            schema_cls=schema_cls,
        )

        self._db.record_cost(
            provider="gemini",
            model_id=model_id,
            input_tokens=in_tok,
            output_tokens=out_tok,
            latency_ms=latency_ms,
            run_id=run_id,
        )
        self._db.append_audit(
            "llm_call",
            agent_name,
            {
                "agent": agent_name,
                "provider": "gemini",
                "model_id": model_id,
                "prompt_name": prompt.name,
                "prompt_version": prompt.version,
                "latency_ms": latency_ms,
                "input_tokens": in_tok,
                "output_tokens": out_tok,
            },
            run_id=run_id,
        )

        repair_text_holder: dict[str, str] = {}

        try:
            return schema_cls.model_validate_json(raw_text.strip())
        except Exception as first_err:
            # Single repair call via parse_or_repair contract
            repair_prompt = (
                f"Fix the following malformed JSON so it matches {schema_cls.__name__} exactly. "
                f"Validation error: {first_err}\n\nMalformed JSON:\n{raw_text}"
            )
            rep_raw, rep_in, rep_out, rep_lat = await self._raw_call(
                model_id=model_id,
                system_instruction="Return only valid JSON matching the requested schema.",
                temperature=0.0,
                contents=repair_prompt,
                schema_cls=schema_cls,
            )
            repair_text_holder["repaired"] = rep_raw
            self._db.record_cost(
                provider="gemini",
                model_id=model_id,
                input_tokens=rep_in,
                output_tokens=rep_out,
                latency_ms=rep_lat,
                run_id=run_id,
            )
            self._db.append_audit(
                "llm_repair",
                agent_name,
                {
                    "agent": agent_name,
                    "provider": "gemini",
                    "model_id": model_id,
                    "prompt_version": prompt.version,
                    "latency_ms": rep_lat,
                },
                run_id=run_id,
            )
            return parse_or_repair(
                raw_text, schema_cls, lambda _orig, _err: repair_text_holder["repaired"]
            )
