"""Unit and live-smoke tests for the P3 ADK runtime agent graph and Gemini imaging."""

import asyncio
import json
import time
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image
from pydantic import BaseModel

from app.agents.graph import AdkComparisonPipeline
from app.agents.llm_client import GenAiLlmGateway, LlmGateway, ProviderUnavailableError
from app.agents.schemas import SingleImageRead
from app.config import Settings, get_settings
from app.imaging.providers.base import ImagingProvider, PreparedImage
from app.imaging.providers.gemini import GeminiImagingProvider
from app.prompts.loader import PromptSpec, load_all_prompts
from app.runs.engine import PipelineContext, PipelineError, RunEngine
from app.schemas import (
    ChangeType,
    FailureMessageKey,
    PriorChoiceOption,
    RunEvent,
    RunStepKey,
    StudyRole,
)
from app.storage.case_store import CaseStore
from app.storage.db import Database

FIXTURE_PATH = Path(__file__).resolve().parents[1] / "fixtures" / "gemini" / "demo_ct_01.json"


class RecordedFixtureGateway(LlmGateway):
    """Replays sanitised recorded JSON fixtures per agent name."""

    def __init__(self, fixtures: dict[str, Any]) -> None:
        self._fixtures = fixtures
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
        del prompt, run_id
        self.calls.append(agent_name)
        if agent_name == "imaging_gemini":
            text_blob = " ".join(
                str(x) for x in (user_content if isinstance(user_content, list) else [user_content])
            )
            key = (
                "imaging_prior"
                if "prior_slab" in text_blob or "(prior)" in text_blob
                else "imaging_current"
            )
            return schema_cls.model_validate(self._fixtures[key])
        return schema_cls.model_validate(self._fixtures[agent_name])


def _seed_ct_case(
    cases_dir: Path,
    *,
    case_id: str = "DEMO-CT-01",
    two_priors: bool = False,
    no_priors: bool = False,
    bad_patient: bool = False,
    prior_report_text: str | None = "Stable linear opacity in the left lower lobe.",
) -> None:
    case_dir = cases_dir / case_id
    study_ids = (
        ["ct-cur"]
        if no_priors
        else (["ct-pri-1", "ct-pri-2", "ct-cur"] if two_priors else ["ct-pri-1", "ct-cur"])
    )
    for sid in study_ids:
        win_dir = case_dir / sid / "lung"
        win_dir.mkdir(parents=True, exist_ok=True)
        for i in range(4):
            Image.fromarray(np.full((64, 64), 80 + i * 10, dtype=np.uint8)).save(
                win_dir / f"{i:04d}.jpg", format="JPEG"
            )

    studies: list[dict[str, Any]] = [
        {
            "study_id": "ct-cur",
            "case_id": case_id,
            "role": "current",
            "modality": "CT",
            "date": "2025-11-12",
            "description": "Follow-up Chest CT",
            "slice_count": 4,
            "pixel_spacing_mm": [0.5, 0.5],
            "slice_thickness_mm": 5.0,
        }
    ]
    prior_ids: list[str] = []
    if not no_priors:
        studies.append(
            {
                "study_id": "ct-pri-1",
                "case_id": case_id,
                "role": "prior",
                "modality": "CT",
                "date": "2024-10-03",
                "description": "Baseline Chest CT",
                "slice_count": 4,
                "pixel_spacing_mm": [0.5, 0.5],
                "slice_thickness_mm": 5.0,
                "patient_key": "other-patient" if bad_patient else "pat-1",
            }
        )
        prior_ids.append("ct-pri-1")
    if two_priors:
        studies.append(
            {
                "study_id": "ct-pri-2",
                "case_id": case_id,
                "role": "prior",
                "modality": "CT",
                "date": "2023-08-01",
                "description": "Earlier Chest CT",
                "slice_count": 4,
                "pixel_spacing_mm": [0.5, 0.5],
                "slice_thickness_mm": 5.0,
                "patient_key": "pat-1",
            }
        )
        prior_ids.append("ct-pri-2")

    manifest = {
        "case_id": case_id,
        "title": "Chest CT · Demo case",
        "current_study_id": "ct-cur",
        "prior_study_ids": prior_ids,
        "reason_for_exam": "Follow-up nodule.",
        "patient_key": "pat-1",
        "body_part": "chest",
        "studies": studies,
        "prior_report": (
            {"study_id": "ct-pri-1", "text": prior_report_text, "source": "fixture"}
            if (prior_report_text and not no_priors)
            else None
        ),
        "slice_map": {pid: [0, 1, 2, 3] for pid in prior_ids},
        "demo_annotations": [
            {
                "measurement_id": "m1",
                "region": "right upper lobe",
                "laterality": "right",
                "slice_index_current": 1,
                "slice_index_prior": 1,
                # 512 * 0.5 = 256 mm full width -> 0.02 = 5.12 mm, 0.0332 = 8.50 mm
                "prior_points": [{"x": 0.30, "y": 0.40}, {"x": 0.32, "y": 0.40}],
                "current_points": [{"x": 0.30, "y": 0.40}, {"x": 0.3332, "y": 0.40}],
            }
        ],
    }
    (case_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_prompts_loaded_with_safety_preamble() -> None:
    prompts = load_all_prompts()
    assert {
        "router",
        "coordinator",
        "report_reader",
        "imaging_gemini",
        "comparison",
        "verifier",
        "drafter",
        "case_qa",
        "stt",
        "tts",
    } <= set(prompts.keys())
    assert "malignant" in prompts["comparison"].system_instruction
    assert "malignant" not in prompts["stt"].system_instruction
    assert "malignant" not in prompts["tts"].system_instruction


def test_adk_graph_order_measurements_and_events(tmp_path: Path) -> None:
    async def _run() -> None:
        _seed_ct_case(tmp_path)
        fixtures = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        gateway = RecordedFixtureGateway(fixtures)
        provider = GeminiImagingProvider(gateway)
        settings = Settings(slab_mm=10, max_slabs=24, growth_threshold_mm=2.0, run_max_steps=8)
        pipeline = AdkComparisonPipeline(settings=settings, llm=gateway, imaging_provider=provider)
        store = CaseStore(mode="local", local_cases_dir=tmp_path)
        db = Database(":memory:")
        engine = RunEngine(db=db, case_store=store, pipeline=pipeline)

        run_id = await engine.start("DEMO-CT-01", user_id="dr.rao")
        events: list[RunEvent] = []
        async for _, ev in engine.subscribe(run_id):
            events.append(ev)

        completed_steps = [
            ev.step_key for ev in events if ev.type == "step" and ev.status == "complete"
        ]
        assert completed_steps == [
            RunStepKey.RECEIVED,
            RunStepKey.PRIOR_FOUND,
            RunStepKey.SCANS_READ,
            RunStepKey.COMPARED,
            RunStepKey.EVIDENCE_CHECKED,
        ]
        assert events[-1].type == "done"

        result = db.get_result(run_id)
        assert result is not None
        assert [f.finding_id for f in result.findings] == ["A", "B", "C"]
        # Code overrode c2 change_type from still_present -> larger via measure_tool
        larger_item = next(f for f in result.findings if f.measurement is not None)
        assert larger_item.change_type == ChangeType.LARGER
        assert larger_item.measurement is not None
        assert larger_item.measurement.source == "measure_tool"

    asyncio.run(_run())


def test_adk_graph_needs_choice_no_prior_not_comparable_and_no_fallback(tmp_path: Path) -> None:
    async def _run() -> None:
        fixtures = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        settings = Settings(run_max_steps=8)

        # 1. no_prior
        _seed_ct_case(tmp_path / "c_noprior", no_priors=True)
        store_np = CaseStore(mode="local", local_cases_dir=tmp_path / "c_noprior")
        gw = RecordedFixtureGateway(fixtures)
        pipe = AdkComparisonPipeline(
            settings=settings, llm=gw, imaging_provider=GeminiImagingProvider(gw)
        )
        events_np: list[RunEvent] = []

        async def _emit_np(ev: RunEvent) -> int:
            events_np.append(ev)
            return len(events_np)

        async def _unused_choice(_opts: list[PriorChoiceOption]) -> str:
            raise AssertionError("Should not request choice")

        ctx_np = PipelineContext(
            run_id="r-np",
            case_id="DEMO-CT-01",
            prior_study_id=None,
            user_id="u1",
            case_store=store_np,
            emit=_emit_np,
            wait_for_prior_choice=_unused_choice,
            save_result=lambda _r: None,
            audit=lambda _t, _d: 1,
        )
        with pytest.raises(PipelineError) as exc_info:
            await pipe.run(ctx_np)
        assert exc_info.value.message_key == FailureMessageKey.NO_PRIOR

        # 2. not_comparable (different patient)
        _seed_ct_case(tmp_path / "c_badpat", bad_patient=True)
        store_bp = CaseStore(mode="local", local_cases_dir=tmp_path / "c_badpat")
        ctx_bp = PipelineContext(
            run_id="r-bp",
            case_id="DEMO-CT-01",
            prior_study_id=None,
            user_id="u1",
            case_store=store_bp,
            emit=_emit_np,
            wait_for_prior_choice=_unused_choice,
            save_result=lambda _r: None,
            audit=lambda _t, _d: 1,
        )
        with pytest.raises(PipelineError) as exc_bp:
            await pipe.run(ctx_bp)
        assert exc_bp.value.message_key == FailureMessageKey.NOT_COMPARABLE

        # 3. ProviderUnavailable -> analysis_unavailable, and Gemini spy NEVER called
        class FailingProvider(ImagingProvider):
            provider_name = "medgemma"

            async def read_study_images(
                self, *, role: StudyRole, images: list[PreparedImage], run_id: str | None = None
            ) -> list[SingleImageRead]:
                del role, images, run_id
                raise ProviderUnavailableError("Worker offline")

        _seed_ct_case(tmp_path / "c_ok", prior_report_text=None)
        spy_gw = RecordedFixtureGateway(fixtures)
        fail_pipe = AdkComparisonPipeline(
            settings=settings,
            llm=spy_gw,
            imaging_provider=FailingProvider(),
        )
        ctx_fail = PipelineContext(
            run_id="r-fail",
            case_id="DEMO-CT-01",
            prior_study_id="ct-pri-1",
            user_id="u1",
            case_store=CaseStore(mode="local", local_cases_dir=tmp_path / "c_ok"),
            emit=_emit_np,
            wait_for_prior_choice=_unused_choice,
            save_result=lambda _r: None,
            audit=lambda _t, _d: 1,
        )
        with pytest.raises(PipelineError) as exc_unavail:
            await fail_pipe.run(ctx_fail)
        assert exc_unavail.value.message_key == FailureMessageKey.ANALYSIS_UNAVAILABLE
        assert "imaging_gemini" not in spy_gw.calls

        # 4. needs_choice pause & resume
        _seed_ct_case(tmp_path / "c_two", two_priors=True)
        db_two = Database(":memory:")
        engine_two = RunEngine(
            db=db_two,
            case_store=CaseStore(mode="local", local_cases_dir=tmp_path / "c_two"),
            pipeline=pipe,
        )
        run_two = await engine_two.start("DEMO-CT-01", user_id="dr.rao")
        for _ in range(40):
            if any(ev.type == "needs_choice" for _, ev in db_two.list_events(run_two)):
                break
            await asyncio.sleep(0.02)
        engine_two.choose_prior(run_two, "ct-pri-1")
        async for _, ev in engine_two.subscribe(run_two):
            if ev.type == "done":
                break
        assert db_two.get_result(run_two) is not None

    asyncio.run(_run())


@pytest.mark.live
def test_live_gemini_smoke_demo_ct_01() -> None:
    cfg = get_settings()
    if not cfg.google_api_key or cfg.google_api_key.startswith("REPLACE_WITH_"):
        pytest.skip("GOOGLE_API_KEY not configured for live smoke test")
    store = CaseStore(mode="local")
    if "DEMO-CT-01" not in [c.case_id for c in store.list_cases()]:
        pytest.skip("DEMO-CT-01 not prepared in datasets/cases yet")

    async def _smoke() -> None:
        db = Database(":memory:")
        llm = GenAiLlmGateway(cfg, db)
        pipeline = AdkComparisonPipeline(
            settings=cfg,
            llm=llm,
            imaging_provider=GeminiImagingProvider(llm),
        )
        engine = RunEngine(db=db, case_store=store, pipeline=pipeline)
        t0 = time.monotonic()
        run_id = await engine.start("DEMO-CT-01", user_id="live-smoke")
        async for _, ev in engine.subscribe(run_id):
            if ev.type in {"done", "failed"}:
                break
        wall_s = time.monotonic() - t0
        result = db.get_result(run_id)
        assert result is not None, f"Live run failed: {db.get_run(run_id)}"
        print(f"LIVE SMOKE wall_time={wall_s:.2f}s findings={len(result.findings)}")

    asyncio.run(_smoke())
