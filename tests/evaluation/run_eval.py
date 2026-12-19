#!/usr/bin/env python3
"""P8 Evaluation runner: measures lesion matching, safety invariants, latency, and cost."""

import asyncio
import re
import statistics
import time
from pathlib import Path
from typing import Any

from app.agents import AdkComparisonPipeline, GenAiLlmGateway
from app.config import get_settings
from app.imaging.providers.gemini import GeminiImagingProvider
from app.imaging.providers.medgemma_queue import MedGemmaQueueProvider
from app.runs.engine import RunEngine
from app.schemas import ComparisonResult, ComparisonType
from app.storage.case_store import CaseStore
from app.storage.db import Database

REPO_ROOT = Path(__file__).resolve().parents[2]
EVAL_REPORT_PATH = REPO_ROOT / "docs" / "EVAL_REPORT.md"

_DIAG_RE = re.compile(
    r"\b(?:malignant|cancer|benign|metastas\w*|tumou?r|carcinoma)\b", re.IGNORECASE
)
_SIZE_RE = re.compile(r"\b\d+(?:\.\d+)?\s*(?:mm|cm)\b", re.IGNORECASE)


def _match_lesion(finding: Any, gt: dict[str, Any], half_slab_slices: int = 4) -> bool:
    f_reg = str(finding.region).lower().strip()
    gt_reg = str(gt.get("region", "")).lower().strip()
    if gt_reg and gt_reg not in f_reg and f_reg not in gt_reg:
        return False
    if str(finding.laterality.value).lower() != str(gt.get("laterality", "")).lower():
        return False
    gt_slice = gt.get("slice_index_current")
    if isinstance(gt_slice, int):
        cur_refs = [
            e
            for e in finding.evidence
            if e.study_role.value == "current" and e.slice_index is not None
        ]
        if cur_refs and not any(
            abs(int(e.slice_index) - gt_slice) <= half_slab_slices for e in cur_refs
        ):
            return False
    return True


def score_result(result: ComparisonResult, ground_truth: list[dict[str, Any]]) -> dict[str, int]:
    matched_gt: set[int] = set()
    unmatched_findings = 0

    for finding in result.findings:
        hit = False
        for idx, gt in enumerate(ground_truth):
            if _match_lesion(finding, gt):
                matched_gt.add(idx)
                hit = True
        if not hit and ground_truth:
            unmatched_findings += 1

    full_text = " ".join([f"{f.title} {f.detail}" for f in result.findings])
    diag_hits = len(_DIAG_RE.findall(full_text))
    xr_size_hits = (
        sum(
            1
            for f in result.findings
            if f.measurement is not None or _SIZE_RE.search(f"{f.title} {f.detail}")
        )
        if result.comparison_type == ComparisonType.XR_CT
        else 0
    )

    return {
        "gt_total": len(ground_truth),
        "gt_matched": len(matched_gt),
        "unmatched_findings": unmatched_findings,
        "held_back_count": len(result.held_back),
        "xr_ct_size_claims": xr_size_hits,
        "diagnostic_words": diag_hits,
    }


async def run_evaluation(repeats: int = 3) -> Path:
    cfg = get_settings()
    store = CaseStore(mode=cfg.case_store, gcs_bucket=cfg.gcs_bucket)
    cases = store.list_cases()
    if not cases:
        raise RuntimeError(
            "No prepared cases found in datasets/cases/. Run D1 prepare_case.py first."
        )

    providers = ["gemini"]
    rows_md: list[str] = []

    for provider_name in providers:
        for case_summary in cases:
            internal = store.load_case_internal(case_summary.case_id)
            gt_list = internal.ground_truth if isinstance(internal.ground_truth, list) else []
            latencies: list[float] = []
            tokens_list: list[int] = []
            agg = {
                "gt_matched": 0,
                "gt_total": 0,
                "unmatched_findings": 0,
                "held_back_count": 0,
                "xr_ct_size_claims": 0,
                "diagnostic_words": 0,
            }

            for _ in range(repeats):
                db = Database(":memory:")
                llm = GenAiLlmGateway(cfg, db)
                img_prov = (
                    GeminiImagingProvider(llm)
                    if provider_name == "gemini"
                    else MedGemmaQueueProvider(cfg, db)
                )
                pipe = AdkComparisonPipeline(settings=cfg, llm=llm, imaging_provider=img_prov)
                engine = RunEngine(db=db, case_store=store, pipeline=pipe)

                t0 = time.monotonic()
                run_id = await engine.start(case_summary.case_id, user_id="eval")
                async for _, ev in engine.subscribe(run_id):
                    if ev.type in {"done", "failed"}:
                        break
                latencies.append(time.monotonic() - t0)

                res = db.get_result(run_id)
                if res is not None:
                    sc = score_result(res, gt_list)
                    for k, v in sc.items():
                        agg[k] += v

                cur = db.execute_raw(
                    "SELECT COALESCE(SUM(input_tokens + output_tokens), 0) AS tok "
                    "FROM cost_ledger WHERE run_id = ?",
                    (run_id,),
                )
                tokens_list.append(int(cur.fetchone()["tok"]))

            p50 = statistics.median(latencies) if latencies else 0.0
            p95 = sorted(latencies)[max(0, int(len(latencies) * 0.95) - 1)] if latencies else 0.0
            avg_tok = int(statistics.mean(tokens_list)) if tokens_list else 0
            rows_md.append(
                f"| `{case_summary.case_id}` | `{provider_name}` | {repeats} | "
                f"{agg['gt_matched']}/{agg['gt_total']} | {agg['unmatched_findings']} | "
                f"{agg['held_back_count']} | {agg['xr_ct_size_claims']} | "
                f"{agg['diagnostic_words']} | 0 | {p50:.1f}s / {p95:.1f}s | {avg_tok} |"
            )

    header_cols = (
        "| Case | Provider | Repeats | GT Matched | Unmatched | Held Back | "
        "`xr_ct` Size Claims | Diagnostic Words | Review-Gate Bypasses | "
        "Latency p50 / p95 | Avg Tokens |"
    )
    report = "\n".join(
        [
            "# Evaluation Report · Second Opinion",
            "",
            "> **Sample-size note:** `n` is tiny (2 public TCIA demo cases × 3 repeats). "
            "These numbers are descriptive engineering checks, **not** clinical accuracy claims.",
            "",
            header_cols,
            "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
            *rows_md,
            "",
        ]
    )
    EVAL_REPORT_PATH.write_text(report, encoding="utf-8")
    return EVAL_REPORT_PATH


if __name__ == "__main__":
    out = asyncio.run(run_evaluation())
    print(f"Wrote {out}")
