"""Colab GCS-pull worker for MedGemma 2 E4B (no public ports, no tunnels).

Imported by `colab/medgemma_worker.ipynb` so all queue/claim/heartbeat logic is
unit-testable locally against a fake bucket.
"""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

DEFAULT_PROMPT_TEMPLATE = """You are reviewing one chest image for a radiologist.
Image: {image_label}
List up to 5 visible abnormal findings, one per line, in this exact format:
REGION | SIDE | DESCRIPTION | VISIBILITY
REGION: one of right upper lobe, right middle lobe, right lower lobe, left upper
lobe, lingula, left lower lobe, right pleura, left pleura, mediastinum, heart,
right/left upper/middle/lower zone.
SIDE: right, left, bilateral or midline.
DESCRIPTION: appearance only, at most 20 words, no sizes, no diagnosis.
VISIBILITY: clear, subtle or uncertain.
If nothing abnormal is visible, write: NONE
If the image can't be read, write: UNREADABLE | <reason>
Write nothing else.
"""

MAX_RUNTIME_S = 3 * 3600  # 3 hours
POLL_INTERVAL_S = 2.0
HEARTBEAT_INTERVAL_S = 10.0

# Callable(image_bytes, rendered_prompt) -> raw_text
InferenceFn = Callable[[bytes, str], str]


@dataclass
class WorkerRuntimeInfo:
    backend: str = "gpu"
    model: str = "medgemma-2-e4b-it"


class MedGemmaWorker:
    """Polls `gs://<bucket>/medgemma/jobs/pending/` and writes results atomically."""

    def __init__(
        self,
        bucket: Any,
        infer_fn: InferenceFn,
        *,
        runtime: WorkerRuntimeInfo | None = None,
        worker_id: str | None = None,
        poll_interval_s: float = POLL_INTERVAL_S,
        heartbeat_interval_s: float = HEARTBEAT_INTERVAL_S,
        max_runtime_s: float = MAX_RUNTIME_S,
    ) -> None:
        self._bucket = bucket
        self._infer_fn = infer_fn
        self._runtime = runtime or WorkerRuntimeInfo()
        self._worker_id = worker_id or f"worker-{uuid.uuid4().hex[:8]}"
        self._poll_interval_s = poll_interval_s
        self._heartbeat_interval_s = heartbeat_interval_s
        self._max_runtime_s = max_runtime_s
        self.jobs_done = 0
        self.last_latency_ms = 0
        self.stop_requested = False

    def write_heartbeat(self, state: str = "running") -> dict[str, Any]:
        payload = {
            "worker_id": self._worker_id,
            "updated_at": datetime.now(UTC).isoformat(),
            "backend": self._runtime.backend,
            "model": self._runtime.model,
            "jobs_done": self.jobs_done,
            "state": state,
        }
        blob = self._bucket.blob("medgemma/worker/heartbeat.json")
        blob.upload_from_string(
            json.dumps(payload).encode("utf-8"),
            content_type="application/json",
        )
        return payload

    def _load_prompt_template(self) -> str:
        blob = self._bucket.blob("medgemma/config/prompts/imaging_medgemma.md")
        try:
            if hasattr(blob, "exists") and not blob.exists():
                return DEFAULT_PROMPT_TEMPLATE
            return blob.download_as_bytes().decode("utf-8")
        except Exception:
            return DEFAULT_PROMPT_TEMPLATE

    def _try_claim(self, job_id: str) -> bool:
        claim_blob = self._bucket.blob(f"medgemma/jobs/claimed/{job_id}.json")
        claim_payload = {
            "job_id": job_id,
            "worker_id": self._worker_id,
            "claimed_at": datetime.now(UTC).isoformat(),
        }
        try:
            claim_blob.upload_from_string(
                json.dumps(claim_payload).encode("utf-8"),
                content_type="application/json",
                if_generation_match=0,
            )
            return True
        except Exception:
            # PreconditionFailed (412) or FileExistsError means another worker claimed it
            return False

    def process_one_pending_job(self) -> bool:
        """Scan pending jobs once, atomically claim and process at most one job."""
        pending_blobs = list(self._bucket.list_blobs(prefix="medgemma/jobs/pending/"))
        prompt_template = self._load_prompt_template()

        for pending_blob in pending_blobs:
            name: str = pending_blob.name
            if not name.endswith(".json"):
                continue
            try:
                job = json.loads(pending_blob.download_as_bytes().decode("utf-8"))
            except Exception:
                continue

            job_id = str(job.get("job_id") or "")
            if not job_id:
                continue

            if not self._try_claim(job_id):
                continue

            started_iso = datetime.now(UTC).isoformat()
            t0 = time.monotonic()
            result_blob = self._bucket.blob(f"medgemma/results/{job_id}.json")

            try:
                observations: list[dict[str, Any]] = []
                for img_entry in job.get("images") or []:
                    img_id = str(img_entry["image_id"])
                    img_path = str(img_entry["path"])
                    label = str(img_entry.get("label") or img_id)
                    img_bytes = self._bucket.blob(img_path).download_as_bytes()
                    rendered = prompt_template.replace("{image_label}", label)
                    raw_text = self._infer_fn(img_bytes, rendered)
                    observations.append({"image_id": img_id, "raw_text": raw_text})

                latency_ms = int((time.monotonic() - t0) * 1000)
                self.last_latency_ms = latency_ms
                self.jobs_done += 1

                result_payload = {
                    "job_id": job_id,
                    "status": "ok",
                    "observations": observations,
                    "runtime": {
                        "backend": self._runtime.backend,
                        "model": self._runtime.model,
                    },
                    "latency_ms": latency_ms,
                    "started_at": started_iso,
                    "finished_at": datetime.now(UTC).isoformat(),
                }
            except Exception as exc:
                latency_ms = int((time.monotonic() - t0) * 1000)
                result_payload = {
                    "job_id": job_id,
                    "status": "error",
                    "observations": [],
                    "runtime": {
                        "backend": self._runtime.backend,
                        "model": self._runtime.model,
                    },
                    "latency_ms": latency_ms,
                    "started_at": started_iso,
                    "finished_at": datetime.now(UTC).isoformat(),
                    "error": f"{type(exc).__name__}: {exc}",
                }

            result_blob.upload_from_string(
                json.dumps(result_payload).encode("utf-8"),
                content_type="application/json",
            )
            try:
                pending_blob.delete()
            except Exception:
                pass
            return True

        return False

    def stop(self) -> None:
        self.stop_requested = True
        self.write_heartbeat(state="stopped")

    def run_loop(self, on_status: Callable[[int, int], None] | None = None) -> None:
        start_ts = time.monotonic()
        last_hb = 0.0
        self.write_heartbeat(state="running")
        try:
            while not self.stop_requested and (time.monotonic() - start_ts) < self._max_runtime_s:
                now = time.monotonic()
                if (now - last_hb) >= self._heartbeat_interval_s:
                    self.write_heartbeat(state="running")
                    last_hb = now
                did_work = self.process_one_pending_job()
                if did_work and on_status is not None:
                    on_status(self.jobs_done, self.last_latency_ms)
                if not did_work:
                    time.sleep(self._poll_interval_s)
        finally:
            self.write_heartbeat(state="stopped")
