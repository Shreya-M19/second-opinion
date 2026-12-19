#!/usr/bin/env python3
"""Human-in-the-loop development harness (`so`) for Second Opinion.

Manages tickets, file locks, human approval gates, test-driven ticket reopening,
daily token budget caps, and factual progress reports backed by SQLite.
Never edits application code, pushes git branches, or deploys cloud resources.
"""

from __future__ import annotations

import argparse
import json
import sqlite3
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

HARNESS_DIR = Path(__file__).resolve().parent
REPO_ROOT = HARNESS_DIR.parent
DEFAULT_DB_PATH = HARNESS_DIR / "store.db"
PROMPTS_DIR = HARNESS_DIR / "prompts"
PROGRESS_DIR = REPO_ROOT / "docs" / "progress"

VALID_OWNERS = {
    "architect",
    "uiux",
    "frontend",
    "backend",
    "integration",
    "security",
    "data",
    "cloud",
    "qa",
    "human",
}
VALID_STATUSES = {"open", "in_progress", "blocked", "needs_approval", "done", "reopened"}
VALID_PRIORITIES = {"P0": 0, "P1": 1, "P2": 2}
DEFAULT_DAILY_TOKEN_CAP = 200_000

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    owner TEXT NOT NULL,
    status TEXT NOT NULL,
    priority TEXT NOT NULL,
    acceptance_json TEXT NOT NULL,
    files_allowed_json TEXT NOT NULL,
    depends_on_json TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    approval_note TEXT,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locks (
    path TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    locked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS test_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    passed INTEGER NOT NULL,
    summary TEXT NOT NULL,
    failed_files_json TEXT NOT NULL,
    ran_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS token_spend (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day TEXT NOT NULL,
    agent TEXT NOT NULL,
    tokens INTEGER NOT NULL,
    cost_usd REAL NOT NULL DEFAULT 0.0,
    recorded_at TEXT NOT NULL
);
"""


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _today_utc() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%d")


class HarnessStore:
    """SQLite state store for tickets, file locks, approvals, test runs, and token spend."""

    def __init__(
        self,
        db_path: Path | str = DEFAULT_DB_PATH,
        *,
        daily_token_cap: int = DEFAULT_DAILY_TOKEN_CAP,
    ) -> None:
        self._db_path = str(db_path)
        self._daily_token_cap = daily_token_cap
        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self._db_path)
        self._conn.row_factory = sqlite3.Row
        self._conn.executescript(SCHEMA_SQL)
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()

    # --- Tickets ---

    def _next_id(self) -> str:
        rows = self._conn.execute("SELECT id FROM tickets").fetchall()
        nums = []
        for r in rows:
            tid = str(r["id"])
            if tid.startswith("SO-") and tid[3:].isdigit():
                nums.append(int(tid[3:]))
        nxt = (max(nums) + 1) if nums else 1
        return f"SO-{nxt:03d}"

    def add_ticket(
        self,
        *,
        title: str,
        owner: str,
        priority: str = "P1",
        status: str = "open",
        acceptance: list[str] | None = None,
        files_allowed: list[str] | None = None,
        depends_on: list[str] | None = None,
        ticket_id: str | None = None,
    ) -> str:
        if owner not in VALID_OWNERS:
            raise ValueError(f"Invalid owner {owner!r}; expected one of {sorted(VALID_OWNERS)}")
        if priority not in VALID_PRIORITIES:
            raise ValueError(f"Invalid priority {priority!r}")
        if status not in VALID_STATUSES:
            raise ValueError(f"Invalid status {status!r}")
        tid = ticket_id or self._next_id()
        self._conn.execute(
            """
            INSERT INTO tickets (
                id, title, owner, status, priority,
                acceptance_json, files_allowed_json, depends_on_json, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                tid,
                title.strip(),
                owner,
                status,
                priority,
                json.dumps(acceptance or []),
                json.dumps(files_allowed or []),
                json.dumps(depends_on or []),
                _now_iso(),
            ),
        )
        self._conn.commit()
        return tid

    def get_ticket(self, ticket_id: str) -> dict[str, Any] | None:
        row = self._conn.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
        return self._row_to_ticket(row) if row else None

    def list_tickets(self, status: str | None = None) -> list[dict[str, Any]]:
        if status:
            rows = self._conn.execute(
                "SELECT * FROM tickets WHERE status = ? ORDER BY id ASC", (status,)
            ).fetchall()
        else:
            rows = self._conn.execute("SELECT * FROM tickets ORDER BY id ASC").fetchall()
        return [self._row_to_ticket(r) for r in rows]

    def update_ticket(
        self,
        ticket_id: str,
        *,
        status: str | None = None,
        approval_note: str | None = None,
        increment_attempts: bool = False,
    ) -> None:
        existing = self.get_ticket(ticket_id)
        if existing is None:
            raise KeyError(f"Ticket not found: {ticket_id}")
        if status is not None and status not in VALID_STATUSES:
            raise ValueError(f"Invalid status: {status}")
        new_status = status or existing["status"]
        new_attempts = int(existing["attempts"]) + (1 if increment_attempts else 0)
        note = approval_note if approval_note is not None else existing["approval_note"]
        self._conn.execute(
            """
            UPDATE tickets
            SET status = ?, attempts = ?, approval_note = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_status, new_attempts, note, _now_iso(), ticket_id),
        )
        self._conn.commit()

    @staticmethod
    def _row_to_ticket(row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "title": row["title"],
            "owner": row["owner"],
            "status": row["status"],
            "priority": row["priority"],
            "acceptance": json.loads(row["acceptance_json"]),
            "files_allowed": json.loads(row["files_allowed_json"]),
            "depends_on": json.loads(row["depends_on_json"]),
            "attempts": int(row["attempts"]),
            "approval_note": row["approval_note"],
            "updated_at": row["updated_at"],
        }

    # --- File Locks ---

    def lock_file(self, path: str, owner: str) -> None:
        existing = self._conn.execute("SELECT owner FROM locks WHERE path = ?", (path,)).fetchone()
        if existing is not None and existing["owner"] != owner:
            raise RuntimeError(f"Lock conflict on {path}: already locked by {existing['owner']}")
        self._conn.execute(
            "INSERT OR REPLACE INTO locks (path, owner, locked_at) VALUES (?, ?, ?)",
            (path, owner, _now_iso()),
        )
        self._conn.commit()

    def unlock_file(self, path: str) -> None:
        self._conn.execute("DELETE FROM locks WHERE path = ?", (path,))
        self._conn.commit()

    def list_locks(self) -> list[dict[str, str]]:
        rows = self._conn.execute("SELECT * FROM locks ORDER BY path ASC").fetchall()
        return [{"path": r["path"], "owner": r["owner"], "locked_at": r["locked_at"]} for r in rows]

    # --- Approvals ---

    def approve(self, ticket_id: str) -> None:
        self.update_ticket(ticket_id, status="open", approval_note="APPROVED")

    def reject(self, ticket_id: str, reason: str) -> None:
        self.update_ticket(ticket_id, status="blocked", approval_note=f"REJECTED: {reason}")

    # --- Tests & Automatic Reopen ---

    def record_test_run(self, *, passed: bool, summary: str, failed_files: list[str]) -> list[str]:
        self._conn.execute(
            "INSERT INTO test_runs (passed, summary, failed_files_json, ran_at) "
            "VALUES (?, ?, ?, ?)",
            (1 if passed else 0, summary, json.dumps(failed_files), _now_iso()),
        )
        reopened: list[str] = []
        if not passed and failed_files:
            for ticket in self.list_tickets():
                if ticket["status"] != "done":
                    continue
                allowed: list[str] = ticket["files_allowed"]
                if any(
                    f == pat or f.startswith(pat.rstrip("*"))
                    for f in failed_files
                    for pat in allowed
                ):
                    self.update_ticket(ticket["id"], status="reopened", increment_attempts=True)
                    reopened.append(ticket["id"])
        self._conn.commit()
        return reopened

    def latest_test_run(self) -> dict[str, Any] | None:
        row = self._conn.execute("SELECT * FROM test_runs ORDER BY id DESC LIMIT 1").fetchone()
        if row is None:
            return None
        return {
            "passed": bool(row["passed"]),
            "summary": row["summary"],
            "failed_files": json.loads(row["failed_files_json"]),
            "ran_at": row["ran_at"],
        }

    # --- Token Budget ---

    def record_tokens(self, agent: str, tokens: int, cost_usd: float = 0.0) -> None:
        spent_today = self.tokens_spent_today()
        if spent_today + tokens > self._daily_token_cap:
            cap = self._daily_token_cap
            raise RuntimeError(
                f"Daily harness token budget cap exceeded ({spent_today + tokens} > {cap})"
            )
        self._conn.execute(
            "INSERT INTO token_spend (day, agent, tokens, cost_usd, recorded_at) "
            "VALUES (?, ?, ?, ?, ?)",
            (_today_utc(), agent, tokens, cost_usd, _now_iso()),
        )
        self._conn.commit()

    def tokens_spent_today(self) -> int:
        row = self._conn.execute(
            "SELECT COALESCE(SUM(tokens), 0) AS t FROM token_spend WHERE day = ?",
            (_today_utc(),),
        ).fetchone()
        return int(row["t"])

    def cost_today(self) -> float:
        row = self._conn.execute(
            "SELECT COALESCE(SUM(cost_usd), 0.0) AS c FROM token_spend WHERE day = ?",
            (_today_utc(),),
        ).fetchone()
        return float(row["c"])

    # --- Next Assignment & Factual Progress Report ---

    def propose_next_assignment(self) -> dict[str, Any]:
        tickets = self.list_tickets()
        done_ids = {t["id"] for t in tickets if t["status"] == "done"}
        locks = {lk["path"]: lk["owner"] for lk in self.list_locks()}
        last_test = self.latest_test_run()

        candidates = [
            t
            for t in tickets
            if t["status"]
            in ({"reopened"} if (last_test and not last_test["passed"]) else {"reopened", "open"})
        ]
        if not candidates and last_test and not last_test["passed"]:
            candidates = [t for t in tickets if t["status"] in {"reopened", "open"}]

        candidates.sort(
            key=lambda t: (
                0 if t["status"] == "reopened" else 1,
                VALID_PRIORITIES.get(t["priority"], 9),
                t["id"],
            )
        )

        for t in candidates:
            if any(dep not in done_ids for dep in t["depends_on"]):
                continue
            conflict = any(
                lk_owner != t["owner"]
                and any(
                    lk_path == pat or lk_path.startswith(pat.rstrip("*"))
                    for pat in t["files_allowed"]
                )
                for lk_path, lk_owner in locks.items()
            )
            if conflict:
                continue
            escalate = t["attempts"] >= 2
            return {
                "ticket_id": t["id"],
                "assign_to": t["owner"],
                "model_tier": "MODEL_ESCALATION" if escalate else "MODEL_REASONING",
                "title": t["title"],
                "files_allowed": t["files_allowed"],
                "acceptance": t["acceptance"],
                "approval_needed": t["status"] == "needs_approval",
            }
        return {"assign_to": "none", "why_now": "No unblocked unlocked tickets available."}

    def build_progress_report(self) -> str:
        tickets = self.list_tickets()
        approvals = [t["id"] for t in tickets if t["status"] == "needs_approval"]
        done = [t["id"] for t in tickets if t["status"] == "done"]
        in_prog = [
            f"{t['id']} ({t['owner']})"
            for t in tickets
            if t["status"] in {"in_progress", "reopened"}
        ]
        last_test = self.latest_test_run()
        nxt = self.propose_next_assignment()
        tokens = self.tokens_spent_today()
        cost = self.cost_today()

        test_line = (
            "not run yet"
            if last_test is None
            else (
                "PASS"
                if last_test["passed"]
                else f"FAIL ({', '.join(last_test['failed_files']) or last_test['summary']})"
            )
        )
        next_line = nxt.get("ticket_id") or "none"

        lines = [
            f"Needs your decision: {', '.join(approvals) if approvals else 'none'}",
            f"Done: {', '.join(done) if done else 'none'}",
            f"In progress: {', '.join(in_prog) if in_prog else 'none'}",
            f"Tests: {test_line}",
            f"Next: {next_line}",
            f"Spend today: {tokens} tokens (~${cost:.4f})",
        ]
        return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="so", description="Second Opinion dev harness CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)

    t_parser = sub.add_parser("ticket")
    t_sub = t_parser.add_subparsers(dest="t_cmd", required=True)
    t_add = t_sub.add_parser("add")
    t_add.add_argument("--title", required=True)
    t_add.add_argument("--owner", required=True)
    t_add.add_argument("--priority", default="P1")
    t_add.add_argument("--status", default="open")
    t_add.add_argument("--files", nargs="*", default=[])
    t_add.add_argument("--acceptance", nargs="*", default=[])
    t_sub.add_parser("list")

    lk_p = sub.add_parser("lock")
    lk_p.add_argument("path")
    lk_p.add_argument("--owner", required=True)
    ulk_p = sub.add_parser("unlock")
    ulk_p.add_argument("path")
    sub.add_parser("locks")

    ap_p = sub.add_parser("approve")
    ap_p.add_argument("id")
    rj_p = sub.add_parser("reject")
    rj_p.add_argument("id")
    rj_p.add_argument("--reason", required=True)
    sub.add_parser("approvals")

    sub.add_parser("next")
    sub.add_parser("test")
    sub.add_parser("report")
    sub.add_parser("cost")

    args = parser.parse_args(argv)
    store = HarnessStore()
    try:
        if args.cmd == "ticket":
            if args.t_cmd == "add":
                tid = store.add_ticket(
                    title=args.title,
                    owner=args.owner,
                    priority=args.priority,
                    status=args.status,
                    files_allowed=args.files,
                    acceptance=args.acceptance,
                )
                print(tid)
            elif args.t_cmd == "list":
                for t in store.list_tickets():
                    st = t["status"]
                    ow = t["owner"]
                    print(f"{t['id']} [{t['priority']}] {st:<14} {ow:<11} {t['title']}")
        elif args.cmd == "lock":
            store.lock_file(args.path, args.owner)
            print(f"Locked {args.path} for {args.owner}")
        elif args.cmd == "unlock":
            store.unlock_file(args.path)
            print(f"Unlocked {args.path}")
        elif args.cmd == "locks":
            print(json.dumps(store.list_locks(), indent=2))
        elif args.cmd == "approve":
            store.approve(args.id)
            print(f"Approved {args.id}")
        elif args.cmd == "reject":
            store.reject(args.id, args.reason)
            print(f"Rejected {args.id}")
        elif args.cmd == "approvals":
            for t in store.list_tickets(status="needs_approval"):
                print(f"{t['id']} ({t['owner']}): {t['title']}")
        elif args.cmd == "next":
            assignment = store.propose_next_assignment()
            print(json.dumps(assignment, indent=2))
        elif args.cmd == "test":
            proc = subprocess.run(
                ["make", "test"],
                cwd=REPO_ROOT,
                capture_output=True,
                text=True,
                check=False,
            )
            passed = proc.returncode == 0
            reopened = store.record_test_run(
                passed=passed,
                summary="make test passed" if passed else "make test failed",
                failed_files=[],
            )
            print(f"passed={passed} reopened={reopened}")
            return 0 if passed else 1
        elif args.cmd == "report":
            report = store.build_progress_report()
            PROGRESS_DIR.mkdir(parents=True, exist_ok=True)
            stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
            (PROGRESS_DIR / f"{stamp}.md").write_text(report + "\n", encoding="utf-8")
            print(report)
        elif args.cmd == "cost":
            print(f"Today: {store.tokens_spent_today()} tokens (~${store.cost_today():.4f})")
    finally:
        store.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
