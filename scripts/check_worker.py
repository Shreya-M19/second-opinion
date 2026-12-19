#!/usr/bin/env python3
"""Check the Colab MedGemma worker heartbeat in Cloud Storage."""

import json
import sys
from datetime import UTC, datetime

from app.config import get_settings


def inspect_heartbeat(bucket: object) -> dict[str, object]:
    blob = bucket.blob("medgemma/worker/heartbeat.json")  # type: ignore[attr-defined]
    if hasattr(blob, "exists") and not blob.exists():
        raise FileNotFoundError("No heartbeat found at medgemma/worker/heartbeat.json")
    data = json.loads(blob.download_as_bytes().decode("utf-8"))
    updated = datetime.fromisoformat(str(data["updated_at"]).replace("Z", "+00:00"))
    if updated.tzinfo is None:
        updated = updated.replace(tzinfo=UTC)
    age_s = round((datetime.now(UTC) - updated).total_seconds(), 1)
    return {
        "worker_id": data.get("worker_id"),
        "state": data.get("state"),
        "age_s": age_s,
        "backend": data.get("backend"),
        "model": data.get("model"),
        "jobs_done": data.get("jobs_done", 0),
    }


def main() -> int:
    cfg = get_settings()
    if not cfg.gcs_bucket or cfg.gcs_bucket.startswith("REPLACE_WITH_"):
        print("GCS_BUCKET is not set in .env", file=sys.stderr)
        return 1
    from google.cloud import storage

    client = storage.Client(project=cfg.gcp_project_id or None)
    bucket = client.bucket(cfg.gcs_bucket)
    try:
        info = inspect_heartbeat(bucket)
    except Exception as exc:
        print(f"Worker check failed: {exc}", file=sys.stderr)
        return 1

    print(
        f"state={info['state']} | age={info['age_s']}s | "
        f"backend={info['backend']} | model={info['model']} | jobs_done={info['jobs_done']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
