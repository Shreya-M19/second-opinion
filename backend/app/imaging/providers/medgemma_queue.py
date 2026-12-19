"""GCS-queued MedGemma 2 E4B imaging provider (zero silent fallback to Gemini)."""

import asyncio
import json
import time
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from app.agents.llm_client import ProviderUnavailableError
from app.agents.schemas import ImageObservation, SingleImageRead
from app.config import Settings
from app.imaging.providers.base import ImagingProvider, PreparedImage
from app.prompts.loader import get_prompt
from app.schemas import Laterality, StudyRole
from app.storage.db import Database

VALID_LATERALITY = {"right", "left", "bilateral", "midline"}
VALID_VISIBILITY = {"clear", "subtle", "uncertain"}


def parse_medgemma_lines(image_id: str, raw_text: str) -> SingleImageRead:
    """Parse MedGemma pipe-delimited output (`REGION | SIDE | DESCRIPTION | VISIBILITY`)."""
    cleaned = raw_text.strip()
    if not cleaned:
        raise ValueError("Empty MedGemma output")

    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    if len(lines) == 1 and lines[0].upper() == "NONE":
        return SingleImageRead(image_id=image_id, readable=True, observations=[])

    if lines[0].upper().startswith("UNREADABLE"):
        parts = lines[0].split("|", 1)
        reason = parts[1].strip() if len(parts) > 1 and parts[1].strip() else "Image unreadable."
        return SingleImageRead(
            image_id=image_id, readable=False, quality_note=reason, observations=[]
        )

    observations: list[ImageObservation] = []
    for line in lines[:5]:
        if line.upper() == "NONE":
            continue
        parts = [p.strip() for p in line.split("|")]
        if len(parts) != 4:
            raise ValueError(f"Expected 4 pipe-separated fields, got {len(parts)} in {line!r}")
        region, side_raw, desc, vis_raw = parts
        side = side_raw.lower()
        vis = vis_raw.lower()
        if side not in VALID_LATERALITY:
            raise ValueError(f"Invalid side: {side_raw!r}")
        if vis not in VALID_VISIBILITY:
            raise ValueError(f"Invalid visibility: {vis_raw!r}")
        if not region or not desc:
            raise ValueError("Empty region or description")
        observations.append(
            ImageObservation(
                region=region.lower(),
                laterality=Laterality(side),
                description=desc,
                visibility=vis,  # type: ignore[arg-type]
            )
        )
    return SingleImageRead(image_id=image_id, readable=True, observations=observations)


def _repair_medgemma_text(raw_text: str) -> str:
    """Deterministic structural cleanup (strip markdown bullets/fences, normalize separators)."""
    out_lines: list[str] = []
    for line in raw_text.splitlines():
        s = line.strip().lstrip("-*•0123456789. ").strip()
        if not s or s.startswith("```"):
            continue
        if s.upper() in {"NONE", "NO ABNORMALITIES"}:
            return "NONE"
        if "|" in s:
            out_lines.append(s)
    return "\n".join(out_lines)


class MedGemmaQueueProvider(ImagingProvider):
    """Enqueues image jobs to `gs://$GCS_BUCKET/medgemma/` for the Colab T4 worker."""

    provider_name = "medgemma"

    def __init__(
        self,
        settings: Settings,
        db: Database,
        *,
        gcs_client: Any | None = None,
        poll_interval_s: float = 1.5,
        repair_fn: Callable[[str], str] | None = None,
    ) -> None:
        self._settings = settings
        self._db = db
        self._gcs_client = gcs_client
        self._poll_interval_s = poll_interval_s
        self._repair_fn = repair_fn or _repair_medgemma_text

    def _get_bucket(self) -> Any:
        bucket_name = (self._settings.gcs_bucket or "").strip()
        if not bucket_name or bucket_name.startswith("REPLACE_WITH_"):
            raise ProviderUnavailableError("GCS_BUCKET is not configured for MedGemma queue")
        client = self._gcs_client
        if client is None:
            from google.cloud import storage

            client = storage.Client(project=self._settings.gcp_project_id or None)
            self._gcs_client = client
        return client.bucket(bucket_name)

    def sync_prompt_to_bucket(self) -> None:
        """Upload `imaging_medgemma.md` to `medgemma/config/prompts/imaging_medgemma.md`."""
        prompt = get_prompt("imaging_medgemma")
        bucket = self._get_bucket()
        blob = bucket.blob("medgemma/config/prompts/imaging_medgemma.md")
        blob.upload_from_string(prompt.body.encode("utf-8"), content_type="text/markdown")

    def _check_heartbeat(self, bucket: Any) -> dict[str, Any]:
        hb_blob = bucket.blob("medgemma/worker/heartbeat.json")
        if hasattr(hb_blob, "exists") and not hb_blob.exists():
            raise ProviderUnavailableError("MedGemma worker heartbeat missing")
        try:
            raw = hb_blob.download_as_bytes()
            hb = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise ProviderUnavailableError("Failed to read MedGemma worker heartbeat") from exc

        if hb.get("state") != "running":
            raise ProviderUnavailableError(f"MedGemma worker state is {hb.get('state')!r}")

        updated_str = hb.get("updated_at")
        if not isinstance(updated_str, str):
            raise ProviderUnavailableError("Heartbeat missing updated_at")
        updated_dt = datetime.fromisoformat(updated_str.replace("Z", "+00:00"))
        if updated_dt.tzinfo is None:
            updated_dt = updated_dt.replace(tzinfo=UTC)
        age_s = (datetime.now(UTC) - updated_dt).total_seconds()
        max_age = self._settings.medgemma_heartbeat_max_age_s
        if age_s > max_age:
            raise ProviderUnavailableError(
                f"MedGemma worker heartbeat stale ({age_s:.1f}s > {max_age}s)"
            )
        return hb

    async def read_study_images(
        self,
        *,
        role: StudyRole,
        images: list[PreparedImage],
        run_id: str | None = None,
    ) -> list[SingleImageRead]:
        if not images:
            return []

        bucket = await asyncio.to_thread(self._get_bucket)
        # 1. Verify fresh running heartbeat BEFORE uploading any inputs
        await asyncio.to_thread(self._check_heartbeat, bucket)

        prompt = get_prompt("imaging_medgemma")
        job_id = f"job-{uuid.uuid4().hex[:12]}"

        # 2. Upload image inputs, then write pending job descriptor
        manifest_images: list[dict[str, str]] = []
        for item in images:
            obj_path = f"medgemma/jobs/inputs/{job_id}/{item.image_id}.jpg"
            await asyncio.to_thread(
                bucket.blob(obj_path).upload_from_string,
                item.jpeg_bytes,
                content_type="image/jpeg",
            )
            manifest_images.append(
                {
                    "image_id": item.image_id,
                    "path": obj_path,
                    "label": item.label,
                }
            )

        pending_payload = {
            "job_id": job_id,
            "created_at": datetime.now(UTC).isoformat(),
            "role": role.value,
            "images": manifest_images,
            "prompt_version": prompt.version,
        }
        pending_path = f"medgemma/jobs/pending/{job_id}.json"
        await asyncio.to_thread(
            bucket.blob(pending_path).upload_from_string,
            json.dumps(pending_payload).encode("utf-8"),
            content_type="application/json",
        )

        # 3. Poll results/<job_id>.json up to MEDGEMMA_TIMEOUT_S
        result_path = f"medgemma/results/{job_id}.json"
        deadline = time.monotonic() + float(self._settings.medgemma_timeout_s)
        result_data: dict[str, Any] | None = None

        while time.monotonic() < deadline:
            res_blob = bucket.blob(result_path)
            exists = await asyncio.to_thread(res_blob.exists)
            if exists:
                raw_bytes = await asyncio.to_thread(res_blob.download_as_bytes)
                result_data = json.loads(raw_bytes.decode("utf-8"))
                break
            await asyncio.sleep(self._poll_interval_s)

        if result_data is None:
            raise ProviderUnavailableError(f"MedGemma job {job_id} timed out")

        if result_data.get("status") != "ok":
            raise ProviderUnavailableError(
                f"MedGemma worker returned error for job {job_id}: {result_data.get('error')}"
            )

        runtime = result_data.get("runtime") or {}
        latency_ms = int(result_data.get("latency_ms") or 0)
        model_name = str(runtime.get("model") or "medgemma-2-e4b-it")
        backend_kind = str(runtime.get("backend") or "unknown")

        # 5. Record provenance strictly to audit & cost_ledger (never in API responses)
        self._db.record_cost(
            provider="medgemma",
            model_id=model_name,
            latency_ms=latency_ms,
            run_id=run_id,
        )
        self._db.append_audit(
            "imaging_medgemma_job",
            "imaging_dispatcher",
            {
                "job_id": job_id,
                "provider": "medgemma",
                "model_id": model_name,
                "runtime_backend": backend_kind,
                "prompt_version": prompt.version,
                "latency_ms": latency_ms,
                "image_count": len(images),
            },
            run_id=run_id,
        )

        # 4. Parse each observation with 1 repair attempt; unparseable -> withheld reason
        obs_by_id = {
            str(entry.get("image_id")): entry
            for entry in (result_data.get("observations") or [])
            if isinstance(entry, dict)
        }

        parsed_results: list[SingleImageRead] = []
        for item in images:
            entry = obs_by_id.get(item.image_id)
            if entry is None:
                parsed_results.append(
                    SingleImageRead(
                        image_id=item.image_id,
                        readable=False,
                        quality_note="Image could not be read reliably.",
                        observations=[],
                    )
                )
                continue
            raw_text = str(entry.get("raw_text") or "")
            try:
                parsed_results.append(parse_medgemma_lines(item.image_id, raw_text))
            except ValueError:
                repaired = self._repair_fn(raw_text)
                try:
                    parsed_results.append(parse_medgemma_lines(item.image_id, repaired))
                except ValueError:
                    parsed_results.append(
                        SingleImageRead(
                            image_id=item.image_id,
                            readable=False,
                            quality_note="Image could not be read reliably.",
                            observations=[],
                        )
                    )
        return parsed_results
