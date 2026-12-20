"""Thread-safe SQLite storage with append-only audit triggers and optional GCS mirroring."""

import hashlib
import hmac
import json
import logging
import secrets
import sqlite3
import threading
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.schemas import ComparisonResult, ReviewDecision, RunEvent, SavedReport

logger = logging.getLogger(__name__)

# Callable(object_path, content_bytes, content_type) -> None
ReportUploader = Callable[[str, bytes, str], None]


class DuplicateReportError(Exception):
    """Raised when attempting to save a second report for the same run."""


@dataclass(frozen=True)
class RunRecord:
    run_id: str
    case_id: str
    prior_study_id: str | None
    comparison_type: str | None
    user_id: str
    status: str
    created_at: str
    updated_at: str
    error_key: str | None


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _make_gcs_uploader(bucket_name: str, gcs_client: Any | None = None) -> ReportUploader:
    """Create an uploader targeting ``gs://<bucket_name>/reports/...``."""

    def _upload(object_path: str, data: bytes, content_type: str = "application/json") -> None:
        client = gcs_client
        if client is None:
            from google.cloud import storage  # lazy import for optional GCP runtime

            client = storage.Client()
        bucket = client.bucket(bucket_name)
        blob = bucket.blob(object_path)
        blob.upload_from_string(data, content_type=content_type)

    return _upload


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS runs (
    run_id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL,
    prior_study_id TEXT,
    comparison_type TEXT,
    user_id TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    error_key TEXT
);

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_run_id ON events (run_id, id);

CREATE TABLE IF NOT EXISTS results (
    run_id TEXT PRIMARY KEY,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    finding_id TEXT NOT NULL,
    action TEXT NOT NULL,
    edited_text TEXT,
    reviewer_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(run_id, finding_id)
);

CREATE TABLE IF NOT EXISTS reports (
    report_id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL UNIQUE,
    case_id TEXT NOT NULL,
    reviewer_name TEXT NOT NULL,
    report_json TEXT NOT NULL,
    saved_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT,
    event_type TEXT NOT NULL,
    actor TEXT NOT NULL,
    detail_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS audit_no_update
BEFORE UPDATE ON audit
BEGIN
    SELECT RAISE(ABORT, 'audit is append-only');
END;

CREATE TRIGGER IF NOT EXISTS audit_no_delete
BEFORE DELETE ON audit
BEGIN
    SELECT RAISE(ABORT, 'audit is append-only');
END;

CREATE TABLE IF NOT EXISTS cost_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT,
    provider TEXT NOT NULL,
    model_id TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    estimated_cost_usd REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    reviewer_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Radiologist',
    institution TEXT NOT NULL DEFAULT 'Clinical Review',
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""

PBKDF2_ITERATIONS = 200_000
DEFAULT_SEEDED_EMAIL = "radiologist@bioimagent.med"
DEFAULT_SEEDED_PASSWORD = "BioImAgent2026"


def hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    """Return (salt_hex, pbkdf2_sha256_hex) using 200k iterations."""
    salt_bytes = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_bytes,
        PBKDF2_ITERATIONS,
    )
    return salt_bytes.hex(), digest.hex()


def verify_password_hash(password: str, salt_hex: str, expected_hash_hex: str) -> bool:
    _, computed = hash_password(password, salt_hex=salt_hex)
    return hmac.compare_digest(computed, expected_hash_hex)


class Database:
    """Thread-safe SQLite wrapper backing runs, events, results, reviews, reports, audit, costs."""

    def __init__(
        self,
        db_path: str | Path = ":memory:",
        *,
        mirror_to_gcs: bool = False,
        gcs_bucket: str = "",
        gcs_client: Any | None = None,
        report_uploader: ReportUploader | None = None,
    ) -> None:
        self._db_path = str(db_path)
        if self._db_path != ":memory:":
            Path(self._db_path).parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            if self._db_path != ":memory:":
                self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA foreign_keys=ON;")
            self._conn.executescript(SCHEMA_SQL)
            self._conn.commit()
        self._ensure_seeded_clinician()

        if report_uploader is not None:
            self._uploader: ReportUploader | None = report_uploader
        elif mirror_to_gcs and gcs_bucket:
            self._uploader = _make_gcs_uploader(gcs_bucket, gcs_client=gcs_client)
        else:
            self._uploader = None

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def execute_raw(self, sql: str, params: tuple[Any, ...] = ()) -> sqlite3.Cursor:
        """Internal/test helper to run a SQL statement under the connection lock."""
        with self._lock:
            cur = self._conn.execute(sql, params)
            self._conn.commit()
            return cur

    # --- Runs ---

    def create_run(
        self,
        *,
        run_id: str,
        case_id: str,
        prior_study_id: str | None,
        user_id: str,
        status: str = "running",
    ) -> None:
        now = _utc_now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO runs (
                    run_id, case_id, prior_study_id, comparison_type,
                    user_id, status, created_at, updated_at, error_key
                ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, NULL)
                """,
                (run_id, case_id, prior_study_id, user_id, status, now, now),
            )
            self._conn.commit()

    def update_run(
        self,
        run_id: str,
        *,
        status: str | None = None,
        prior_study_id: str | None = None,
        comparison_type: str | None = None,
        error_key: str | None = None,
    ) -> None:
        fields: list[str] = ["updated_at = ?"]
        params: list[Any] = [_utc_now_iso()]
        if status is not None:
            fields.append("status = ?")
            params.append(status)
        if prior_study_id is not None:
            fields.append("prior_study_id = ?")
            params.append(prior_study_id)
        if comparison_type is not None:
            fields.append("comparison_type = ?")
            params.append(comparison_type)
        if error_key is not None:
            fields.append("error_key = ?")
            params.append(error_key)
        params.append(run_id)
        with self._lock:
            self._conn.execute(
                f"UPDATE runs SET {', '.join(fields)} WHERE run_id = ?",
                tuple(params),
            )
            self._conn.commit()

    def get_run(self, run_id: str) -> RunRecord | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM runs WHERE run_id = ?",
                (run_id,),
            ).fetchone()
        if row is None:
            return None
        return RunRecord(
            run_id=row["run_id"],
            case_id=row["case_id"],
            prior_study_id=row["prior_study_id"],
            comparison_type=row["comparison_type"],
            user_id=row["user_id"],
            status=row["status"],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
            error_key=row["error_key"],
        )

    # --- Events ---

    def append_event(self, run_id: str, event: RunEvent) -> int:
        payload = event.model_dump_json(exclude_none=True)
        now = _utc_now_iso()
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO events (run_id, payload_json, created_at) VALUES (?, ?, ?)",
                (run_id, payload, now),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def list_events(self, run_id: str, after_id: int = 0) -> list[tuple[int, RunEvent]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT id, payload_json FROM events WHERE run_id = ? AND id > ? ORDER BY id ASC",
                (run_id, after_id),
            ).fetchall()
        return [(int(row["id"]), RunEvent.model_validate_json(row["payload_json"])) for row in rows]

    # --- Results ---

    def save_result(self, run_id: str, result: ComparisonResult) -> None:
        now = _utc_now_iso()
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO results (run_id, result_json, created_at)
                VALUES (?, ?, ?)
                ON CONFLICT(run_id) DO UPDATE SET result_json = excluded.result_json
                """,
                (run_id, result.model_dump_json(), now),
            )
            self._conn.execute(
                "UPDATE runs SET comparison_type = ?, updated_at = ? WHERE run_id = ?",
                (result.comparison_type.value, now, run_id),
            )
            self._conn.commit()

    def get_result(self, run_id: str) -> ComparisonResult | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT result_json FROM results WHERE run_id = ?",
                (run_id,),
            ).fetchone()
        if row is None:
            return None
        return ComparisonResult.model_validate_json(row["result_json"])

    # --- Decisions & Reports ---

    def _mirror_object(self, object_path: str, payload: dict[str, Any]) -> None:
        if self._uploader is None:
            return
        data = json.dumps(payload, sort_keys=True).encode("utf-8")
        try:
            self._uploader(object_path, data, "application/json")
        except Exception:
            logger.exception("Failed to mirror %s to GCS", object_path)
            raise

    def save_report_with_decisions(
        self,
        report: SavedReport,
        decisions: list[ReviewDecision],
    ) -> None:
        now = _utc_now_iso()
        report_json = report.model_dump_json()
        audit_detail = {
            "report_id": report.report_id,
            "case_id": report.case_id,
            "included_count": len(report.included),
            "rejected_count": report.rejected_count,
            "held_back_count": len(report.held_back),
        }
        with self._lock:
            try:
                self._conn.execute("BEGIN IMMEDIATE")
                existing = self._conn.execute(
                    "SELECT report_id FROM reports WHERE run_id = ?",
                    (report.run_id,),
                ).fetchone()
                if existing is not None:
                    self._conn.rollback()
                    raise DuplicateReportError(f"Report already saved for run {report.run_id}")

                for decision in decisions:
                    self._conn.execute(
                        """
                        INSERT INTO decisions (
                            run_id, finding_id, action, edited_text, reviewer_name, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            report.run_id,
                            decision.finding_id,
                            decision.action,
                            decision.edited_text,
                            report.reviewer_name,
                            now,
                        ),
                    )
                self._conn.execute(
                    """
                    INSERT INTO reports (
                        report_id, run_id, case_id, reviewer_name, report_json, saved_at
                    ) VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        report.report_id,
                        report.run_id,
                        report.case_id,
                        report.reviewer_name,
                        report_json,
                        report.saved_at.isoformat(),
                    ),
                )
                cur = self._conn.execute(
                    """
                    INSERT INTO audit (run_id, event_type, actor, detail_json, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        report.run_id,
                        "report_saved",
                        report.reviewer_name,
                        json.dumps(audit_detail, sort_keys=True),
                        now,
                    ),
                )
                audit_id = int(cur.lastrowid)
                self._conn.commit()
            except sqlite3.IntegrityError as exc:
                self._conn.rollback()
                raise DuplicateReportError(f"Report already saved for run {report.run_id}") from exc
            except DuplicateReportError:
                raise
            except Exception:
                self._conn.rollback()
                raise

        # Mirror saved report JSON and audit row when GCS mirroring is enabled.
        self._mirror_object(f"reports/{report.report_id}.json", report.model_dump(mode="json"))
        self._mirror_object(
            f"reports/audit/{report.run_id}_{audit_id}.json",
            {
                "id": audit_id,
                "run_id": report.run_id,
                "event_type": "report_saved",
                "actor": report.reviewer_name,
                "detail": audit_detail,
                "created_at": now,
            },
        )

    def get_report(self, report_id: str) -> SavedReport | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT report_json FROM reports WHERE report_id = ?",
                (report_id,),
            ).fetchone()
        if row is None:
            return None
        return SavedReport.model_validate_json(row["report_json"])

    def get_report_by_run(self, run_id: str) -> SavedReport | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT report_json FROM reports WHERE run_id = ?",
                (run_id,),
            ).fetchone()
        if row is None:
            return None
        return SavedReport.model_validate_json(row["report_json"])

    # --- Append-only Audit ---

    def append_audit(
        self,
        event_type: str,
        actor: str,
        detail: dict[str, Any],
        *,
        run_id: str | None = None,
    ) -> int:
        now = _utc_now_iso()
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO audit (run_id, event_type, actor, detail_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (run_id, event_type, actor, json.dumps(detail, sort_keys=True), now),
            )
            self._conn.commit()
            audit_id = int(cur.lastrowid)

        self._mirror_object(
            f"reports/audit/{run_id or 'global'}_{audit_id}.json",
            {
                "id": audit_id,
                "run_id": run_id,
                "event_type": event_type,
                "actor": actor,
                "detail": detail,
                "created_at": now,
            },
        )
        return audit_id

    def list_audit(self, run_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if run_id is None:
                rows = self._conn.execute("SELECT * FROM audit ORDER BY id ASC").fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM audit WHERE run_id = ? ORDER BY id ASC",
                    (run_id,),
                ).fetchall()
        return [
            {
                "id": int(row["id"]),
                "run_id": row["run_id"],
                "event_type": row["event_type"],
                "actor": row["actor"],
                "detail": json.loads(row["detail_json"]),
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    # --- Cost Ledger ---

    def record_cost(
        self,
        *,
        provider: str,
        model_id: str,
        input_tokens: int = 0,
        output_tokens: int = 0,
        latency_ms: int = 0,
        estimated_cost_usd: float = 0.0,
        run_id: str | None = None,
    ) -> int:
        now = _utc_now_iso()
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO cost_ledger (
                    run_id, provider, model_id, input_tokens, output_tokens,
                    latency_ms, estimated_cost_usd, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run_id,
                    provider,
                    model_id,
                    input_tokens,
                    output_tokens,
                    latency_ms,
                    estimated_cost_usd,
                    now,
                ),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    # --- Authenticated Users (PBKDF2-HMAC-SHA256) ---

    def _ensure_seeded_clinician(self) -> None:
        existing = self.get_user_by_email(DEFAULT_SEEDED_EMAIL)
        if existing is not None:
            return
        salt_hex, pw_hash = hash_password(DEFAULT_SEEDED_PASSWORD)
        with self._lock:
            self._conn.execute(
                """
                INSERT OR IGNORE INTO users (
                    uid, email, reviewer_name, role, institution,
                    password_salt, password_hash, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    "usr-seeded-clinician",
                    DEFAULT_SEEDED_EMAIL,
                    "Dr. Meera Patel",
                    "Thoracic Radiologist",
                    "BioImAgent Thoracic Center",
                    salt_hex,
                    pw_hash,
                    _utc_now_iso(),
                ),
            )
            self._conn.commit()

    def create_user(
        self,
        *,
        email: str,
        password: str,
        reviewer_name: str,
        role: str = "Thoracic Radiologist",
        institution: str = "Clinical Review",
    ) -> dict[str, str]:
        norm_email = email.strip().lower()
        salt_hex, pw_hash = hash_password(password)
        uid = f"usr-{uuid.uuid4().hex[:12]}"
        now = _utc_now_iso()
        with self._lock:
            try:
                self._conn.execute(
                    """
                    INSERT INTO users (
                        uid, email, reviewer_name, role, institution,
                        password_salt, password_hash, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        uid,
                        norm_email,
                        reviewer_name.strip(),
                        role.strip() or "Radiologist",
                        institution.strip() or "Clinical Review",
                        salt_hex,
                        pw_hash,
                        now,
                    ),
                )
                self._conn.commit()
            except sqlite3.IntegrityError as exc:
                raise ValueError("An account with this work email already exists.") from exc
        return {
            "uid": uid,
            "email": norm_email,
            "reviewer_name": reviewer_name.strip(),
            "role": role.strip() or "Radiologist",
            "institution": institution.strip() or "Clinical Review",
        }

    def get_user_by_email(self, email: str) -> dict[str, str] | None:
        norm_email = email.strip().lower()
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM users WHERE email = ?",
                (norm_email,),
            ).fetchone()
        if row is None:
            return None
        return {
            "uid": str(row["uid"]),
            "email": str(row["email"]),
            "reviewer_name": str(row["reviewer_name"]),
            "role": str(row["role"]),
            "institution": str(row["institution"]),
            "password_salt": str(row["password_salt"]),
            "password_hash": str(row["password_hash"]),
        }

    def authenticate_email_password(self, email: str, password: str) -> dict[str, str] | None:
        record = self.get_user_by_email(email)
        if record is None:
            # Perform dummy PBKDF2 hash to prevent user-enumeration timing leaks
            hash_password(password, salt_hex="00" * 16)
            return None
        if not verify_password_hash(password, record["password_salt"], record["password_hash"]):
            return None
        return {
            "uid": record["uid"],
            "email": record["email"],
            "reviewer_name": record["reviewer_name"],
            "role": record["role"],
            "institution": record["institution"],
        }
