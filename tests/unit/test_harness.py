"""Unit tests for H0 development harness (tickets, locks, reopen, report, budget)."""

import importlib.util
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]


def _load_harness() -> Any:
    spec = importlib.util.spec_from_file_location(
        "dev_harness_cli", REPO_ROOT / "dev_harness" / "cli.py"
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    import sys

    sys.modules["dev_harness_cli"] = mod
    spec.loader.exec_module(mod)
    return mod


def test_harness_ticket_lifecycle_locks_reopen_factual_report_and_budget() -> None:
    mod = _load_harness()
    store = mod.HarnessStore(":memory:", daily_token_cap=1000)

    # 1. Ticket lifecycle & approval gate
    t1 = store.add_ticket(
        title="Approve DICOMweb architecture",
        owner="architect",
        priority="P0",
        status="needs_approval",
        files_allowed=["docs/TRD.md"],
        acceptance=["ADR approved"],
    )
    t2 = store.add_ticket(
        title="Implement slice preloader",
        owner="frontend",
        priority="P1",
        status="open",
        files_allowed=["frontend/src/components/ScanViewer.tsx"],
        depends_on=[t1],
    )
    # t2 is blocked on t1, and t1 is needs_approval -> no open unblocked assignment yet
    assert store.propose_next_assignment()["assign_to"] == "none"

    store.approve(t1)
    nxt = store.propose_next_assignment()
    assert nxt["ticket_id"] == t1
    assert nxt["assign_to"] == "architect"

    # 2. File lock conflict blocks conflicting owner
    store.update_ticket(t1, status="done")
    store.lock_file("frontend/src/components/ScanViewer.tsx", "uiux")
    with pytest.raises(RuntimeError, match="Lock conflict"):
        store.lock_file("frontend/src/components/ScanViewer.tsx", "frontend")
    assert store.propose_next_assignment()["assign_to"] == "none"

    store.unlock_file("frontend/src/components/ScanViewer.tsx")
    assert store.propose_next_assignment()["ticket_id"] == t2

    # 3. Failing test reopens matching done ticket and prioritizes fixing it
    store.update_ticket(t2, status="done")
    reopened = store.record_test_run(
        passed=False,
        summary="ScanViewer test failed",
        failed_files=["frontend/src/components/ScanViewer.tsx"],
    )
    assert reopened == [t2]
    assert store.get_ticket(t2)["status"] == "reopened"
    assert store.propose_next_assignment()["ticket_id"] == t2

    # 4. Progress report contains ONLY seeded store facts (<= 120 words)
    store.record_tokens("orchestrator", 450, cost_usd=0.0012)
    report = store.build_progress_report()
    assert len(report.split()) <= 120
    assert t1 in report
    assert t2 in report
    assert "450 tokens" in report

    # 5. Budget cap stops calls above limit
    with pytest.raises(RuntimeError, match="budget cap exceeded"):
        store.record_tokens("orchestrator", 600, cost_usd=0.0020)

    store.close()
