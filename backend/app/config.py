"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment settings matching docs/PROJECT_BRIEF.md §7."""

    model_config = SettingsConfigDict(
        env_file="../.env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["dev", "prod"] = "dev"
    demo_mode: bool = True
    auth_mode: Literal["firebase", "dev"] = "dev"

    # Secrets (never hardcode or expose)
    google_api_key: str = ""
    session_secret: str = ""

    # Model IDs (set from AI Studio; do not use "latest" aliases)
    model_fast: str = ""
    model_reasoning: str = ""
    model_escalation: str = ""
    model_transcribe: str = ""
    model_tts: str = ""

    # Imaging provider
    image_provider: Literal["gemini", "medgemma", "mock"] = "gemini"
    allow_mock_inference: bool = False

    # GCP / storage
    gcp_project_id: str = ""
    gcs_bucket: str = ""
    case_store: Literal["local", "gcs"] = "local"

    # Pipeline tuning
    medgemma_timeout_s: int = 90
    medgemma_heartbeat_max_age_s: int = 30
    slab_mm: int = 10
    max_slabs: int = 24
    growth_threshold_mm: float = 2.0
    run_max_steps: int = 8


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
