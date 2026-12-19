"""Unit tests for P5 Colab MedGemma GCS queue provider, atomic worker claim, and check_worker."""

import asyncio
import importlib.util
import json
import threading
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image
from pydantic import BaseModel

from app.agents.graph import AdkComparisonPipeline
from app.agents.llm_client import LlmGateway, ProviderUnavailableError
from app.config import Settings
from app.imaging.providers.base import PreparedImage
from app.imaging.providers.medgemma_queue import MedGemmaQueueProvider
from app.prompts.loader import PromptSpec
from app.runs.engine import RunEngine
from app.schemas import FailureMessageKey, Modality, StudyRole
from app.storage.case_store import CaseStore
from app.storage.db import Database

REPO_ROOT = Path(__file__).resolve().parents[2]


def _load_module(name: str, path: Path) -> Any:
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    import sys

    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


class FakeBlob:
    def __init__(self, store: dict[str, bytes], lock: threading.Lock, name: str) -> None:
        self._store = store
        self._lock = lock
        self.name = name

    def exists(self) -> bool:
        with self._lock:
            return self.name in self._store

    def upload_from_string(
        self,
        data: bytes | str,
        content_type: str = "application/octet-stream",
        if_generation_match: int | None = None,
    ) -> None:
        del content_type
        raw = data.encode("utf-8") if isinstance(data, str) else bytes(data)
        with self._lock:
            if if_generation_match == 0 and self.name in self._store:
                raise FileExistsError(f"Precondition failed (already exists): {self.name}")
            self._store[self.name] = raw

    def download_as_bytes(self) -> bytes:
        with self._lock:
            if self.name not in self._store:
                raise FileNotFoundError(self.name)
            return self._store[self.name]

    def delete(self) -> None:
        with self._lock:
            self._store.pop(self.name, None)


class FakeBucket:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self._lock = threading.Lock()

    def blob(self, name: str) -> FakeBlob:
        return FakeBlob(self.objects, self._lock, name)

    def list_blobs(self, prefix: str = "") -> list[FakeBlob]:
        with self._lock:
            names = sorted(k for k in self.objects if k.startswith(prefix))
        return [FakeBlob(self.objects, self._lock, n) for n in names]


class FakeGcsClient:
    def __init__(self, bucket: FakeBucket) -> None:
        self._bucket = bucket

    def bucket(self, _name: str) -> FakeBucket:
        return self._bucket


def _sample_image(image_id: str = "current_slab_00") -> PreparedImage:
    return PreparedImage(
        image_id=image_id,
        study_id="ct-cur",
        role=StudyRole.CURRENT,
        modality=Modality.CT,
        label=f"{image_id} · Chest CT",
        slice_index=0,
        jpeg_bytes=b"\xff\xd8\xff\xd9",
    )


def test_two_workers_claim_single_job_at_most_once() -> None:
    worker_mod = _load_module("colab_worker", REPO_ROOT / "colab" / "worker.py")
    check_mod = _load_module("check_worker", REPO_ROOT / "scripts" / "check_worker.py")

    bucket = FakeBucket()
    bucket.blob("medgemma/jobs/inputs/job-1/img1.jpg").upload_from_string(b"jpg-bytes")
    bucket.blob("medgemma/jobs/pending/job-1.json").upload_from_string(
        json.dumps(
            {
                "job_id": "job-1",
                "created_at": datetime.now(UTC).isoformat(),
                "role": "current",
                "images": [{"image_id": "img1", "path": "medgemma/jobs/inputs/job-1/img1.jpg"}],
                "prompt_version": "1.0",
            }
        )
    )

    infer_calls = 0

    def _infer(_img: bytes, _prompt: str) -> str:
        nonlocal infer_calls
        infer_calls += 1
        return "right upper lobe | right | Small rounded opacity | clear"

    w1 = worker_mod.MedGemmaWorker(bucket, _infer, worker_id="w1")
    w2 = worker_mod.MedGemmaWorker(bucket, _infer, worker_id="w2")
    w1.write_heartbeat("running")

    r1 = w1.process_one_pending_job()
    r2 = w2.process_one_pending_job()
    assert (r1 ^ r2) is True
    assert infer_calls == 1

    hb_info = check_mod.inspect_heartbeat(bucket)
    assert hb_info["state"] == "running"
    assert float(hb_info["age_s"]) < 5.0


def test_stale_heartbeat_timeout_and_malformed_repair() -> None:
    worker_mod = _load_module("colab_worker_2", REPO_ROOT / "colab" / "worker.py")

    async def _run() -> None:
        bucket = FakeBucket()
        gcs = FakeGcsClient(bucket)
        db = Database(":memory:")
        settings = Settings(
            gcs_bucket="test-bucket",
            medgemma_heartbeat_max_age_s=30,
            medgemma_timeout_s=1,
        )
        provider = MedGemmaQueueProvider(settings, db, gcs_client=gcs, poll_interval_s=0.05)

        # 1. Stale heartbeat fails BEFORE uploading any job inputs
        stale_ts = (datetime.now(UTC) - timedelta(seconds=120)).isoformat()
        bucket.blob("medgemma/worker/heartbeat.json").upload_from_string(
            json.dumps({"worker_id": "w1", "updated_at": stale_ts, "state": "running"})
        )
        with pytest.raises(ProviderUnavailableError, match="stale"):
            await provider.read_study_images(role=StudyRole.CURRENT, images=[_sample_image()])
        assert not any(k.startswith("medgemma/jobs/inputs/") for k in bucket.objects)

        # 2. Fresh heartbeat, no worker consuming -> Timeout -> ProviderUnavailableError
        bucket.blob("medgemma/worker/heartbeat.json").upload_from_string(
            json.dumps(
                {"worker_id": "w1", "updated_at": datetime.now(UTC).isoformat(), "state": "running"}
            )
        )
        with pytest.raises(ProviderUnavailableError, match="timed out"):
            await provider.read_study_images(role=StudyRole.CURRENT, images=[_sample_image()])

        # Clear old pending job before testing repair + unparseable withhold
        for key in [k for k in list(bucket.objects) if "/pending/" in k]:
            bucket.objects.pop(key, None)

        # 3. Malformed output repaired once; completely unparseable withheld with plain reason
        responses = {
            "img_repaired": "- right upper lobe | right | Nodular opacity | clear",
            "img_broken": "completely invalid free text without pipes",
        }

        def _worker_infer(_bytes: bytes, prompt_txt: str) -> str:
            if "img_repaired" in prompt_txt:
                return responses["img_repaired"]
            return responses["img_broken"]

        worker = worker_mod.MedGemmaWorker(bucket, _worker_infer, worker_id="w-live")
        worker.write_heartbeat("running")

        async def _drive_worker() -> None:
            for _ in range(20):
                if worker.process_one_pending_job():
                    return
                await asyncio.sleep(0.02)

        settings_fast = Settings(
            gcs_bucket="test-bucket",
            medgemma_heartbeat_max_age_s=30,
            medgemma_timeout_s=3,
        )
        provider_ok = MedGemmaQueueProvider(settings_fast, db, gcs_client=gcs, poll_interval_s=0.02)
        bg = asyncio.create_task(_drive_worker())
        reads = await provider_ok.read_study_images(
            role=StudyRole.CURRENT,
            images=[_sample_image("img_repaired"), _sample_image("img_broken")],
        )
        await bg

        assert reads[0].readable is True
        assert len(reads[0].observations) == 1
        assert reads[1].readable is False
        assert reads[1].quality_note == "Image could not be read reliably."

    asyncio.run(_run())


def test_medgemma_unavailable_fails_run_without_calling_gemini(tmp_path: Path) -> None:
    case_dir = tmp_path / "DEMO-CT-01"
    for sid in ("ct-pri", "ct-cur"):
        (case_dir / sid / "lung").mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.full((32, 32), 90, dtype=np.uint8)).save(
            case_dir / sid / "lung" / "0000.jpg", format="JPEG"
        )
    (case_dir / "manifest.json").write_text(
        json.dumps(
            {
                "case_id": "DEMO-CT-01",
                "title": "CT Case",
                "current_study_id": "ct-cur",
                "prior_study_ids": ["ct-pri"],
                "reason_for_exam": "Follow-up",
                "patient_key": "p1",
                "body_part": "chest",
                "studies": [
                    {
                        "study_id": "ct-pri",
                        "case_id": "DEMO-CT-01",
                        "role": "prior",
                        "modality": "CT",
                        "date": "2024-01-01",
                        "description": "Prior",
                        "slice_count": 1,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 2.5,
                    },
                    {
                        "study_id": "ct-cur",
                        "case_id": "DEMO-CT-01",
                        "role": "current",
                        "modality": "CT",
                        "date": "2025-01-01",
                        "description": "Current",
                        "slice_count": 1,
                        "pixel_spacing_mm": [0.7, 0.7],
                        "slice_thickness_mm": 2.5,
                    },
                ],
                "prior_report": None,
                "slice_map": {"ct-pri": [0]},
                "demo_annotations": [],
            }
        ),
        encoding="utf-8",
    )

    class GeminiSpyGateway(LlmGateway):
        def __init__(self) -> None:
            self.calls: list[str] = []

        async def generate_structured[T: BaseModel](
            self,
            *,
            prompt: PromptSpec,
            user_content: str | list[Any],
            schema_cls: type[T],
            agent_name: str,
            run_id: str | None = None,
        ) -> T:
            del prompt, user_content, schema_cls, run_id
            self.calls.append(agent_name)
            raise AssertionError(
                "Gemini must NEVER be called when MedGemma is selected and unavailable!"
            )

    async def _run() -> None:
        bucket = FakeBucket()  # No worker heartbeat present
        db = Database(":memory:")
        spy = GeminiSpyGateway()
        settings = Settings(image_provider="medgemma", gcs_bucket="test-bucket", run_max_steps=8)
        medgemma_provider = MedGemmaQueueProvider(settings, db, gcs_client=FakeGcsClient(bucket))
        pipeline = AdkComparisonPipeline(
            settings=settings,
            llm=spy,
            imaging_provider=medgemma_provider,
        )
        engine = RunEngine(
            db=db,
            case_store=CaseStore(mode="local", local_cases_dir=tmp_path),
            pipeline=pipeline,
        )
        run_id = await engine.start("DEMO-CT-01", user_id="dr.spy")
        final_event = None
        async for _, ev in engine.subscribe(run_id):
            final_event = ev
        assert final_event is not None
        assert final_event.type == "failed"
        assert final_event.message_key == FailureMessageKey.ANALYSIS_UNAVAILABLE
        assert spy.calls == []

    asyncio.run(_run())
