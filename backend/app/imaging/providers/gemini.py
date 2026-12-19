"""Gemini multimodal imaging provider (batches <= 6 images, <= 3 concurrent requests)."""

import asyncio
from typing import Any

from app.agents.llm_client import LlmGateway, ProviderUnavailableError
from app.agents.schemas import ImagingBatchOutput, SingleImageRead
from app.imaging.providers.base import ImagingProvider, PreparedImage
from app.prompts.loader import get_prompt
from app.schemas import StudyRole
from app.schemas.guard import SchemaError

MAX_IMAGES_PER_BATCH = 6
MAX_CONCURRENT_REQUESTS = 3


class GeminiImagingProvider(ImagingProvider):
    """Reads single-study slabs/X-rays via Gemini multimodal API without cross-study context."""

    provider_name = "gemini"

    def __init__(self, llm: LlmGateway, max_concurrent: int = MAX_CONCURRENT_REQUESTS) -> None:
        self._llm = llm
        self._max_concurrent = max_concurrent
        self._semaphore: asyncio.Semaphore | None = None

    def _get_semaphore(self) -> asyncio.Semaphore:
        if self._semaphore is None:
            self._semaphore = asyncio.Semaphore(self._max_concurrent)
        return self._semaphore

    async def _read_batch(
        self,
        batch: list[PreparedImage],
        semaphore: asyncio.Semaphore,
        run_id: str | None,
    ) -> list[SingleImageRead]:
        from google.genai import types

        prompt = get_prompt("imaging_gemini")
        contents: list[Any] = [
            "Read each labeled image from this single chest study independently:"
        ]
        for item in batch:
            contents.append(f"Image label: {item.label} (image_id={item.image_id})")
            contents.append(types.Part.from_bytes(data=item.jpeg_bytes, mime_type="image/jpeg"))

        async with semaphore:
            try:
                out = await self._llm.generate_structured(
                    prompt=prompt,
                    user_content=contents,
                    schema_cls=ImagingBatchOutput,
                    agent_name="imaging_gemini",
                    run_id=run_id,
                )
            except SchemaError:
                # Schema failure on an image batch marks those images unreadable
                return [
                    SingleImageRead(
                        image_id=img.image_id,
                        readable=False,
                        quality_note="Image could not be read reliably.",
                        observations=[],
                    )
                    for img in batch
                ]
            except ProviderUnavailableError:
                raise

        by_id = {item.image_id: item for item in out.images}
        ordered: list[SingleImageRead] = []
        for img in batch:
            if img.image_id in by_id:
                ordered.append(by_id[img.image_id])
            else:
                ordered.append(
                    SingleImageRead(
                        image_id=img.image_id,
                        readable=True,
                        quality_note=None,
                        observations=[],
                    )
                )
        return ordered

    async def read_study_images(
        self,
        *,
        role: StudyRole,
        images: list[PreparedImage],
        run_id: str | None = None,
    ) -> list[SingleImageRead]:
        del role  # Prior and current are invoked in separate calls by the dispatcher
        if not images:
            return []

        semaphore = self._get_semaphore()
        batches = [
            images[i : i + MAX_IMAGES_PER_BATCH]
            for i in range(0, len(images), MAX_IMAGES_PER_BATCH)
        ]
        results = await asyncio.gather(
            *(self._read_batch(batch, semaphore, run_id) for batch in batches)
        )
        flattened: list[SingleImageRead] = []
        for group in results:
            flattened.extend(group)
        return flattened
