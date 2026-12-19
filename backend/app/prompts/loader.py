"""Prompt loader parsing header metadata and prepending _safety.md where required."""

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

PROMPTS_DIR = Path(__file__).resolve().parent
NO_SAFETY_PREAMBLE = frozenset({"stt", "tts", "_safety"})

_HEADER_FIELD_RE = re.compile(r"([a-zA-Z_]+)\s*:\s*([^·\n]+)")


@dataclass(frozen=True)
class PromptSpec:
    name: str
    model_env: str
    temperature: float
    version: str
    system_instruction: str
    body: str


def _parse_frontmatter(raw: str, fallback_name: str) -> tuple[dict[str, str], str]:
    stripped = raw.strip()
    if not stripped.startswith("---"):
        return {
            "name": fallback_name,
            "model_env": "MODEL_FAST",
            "temperature": "0",
            "version": "1.0",
        }, stripped

    parts = stripped.split("---", 2)
    if len(parts) < 3:
        return {
            "name": fallback_name,
            "model_env": "MODEL_FAST",
            "temperature": "0",
            "version": "1.0",
        }, stripped

    header_block = parts[1]
    body = parts[2].strip()
    meta: dict[str, str] = {}
    for match in _HEADER_FIELD_RE.finditer(header_block):
        meta[match.group(1).strip()] = match.group(2).strip()
    meta.setdefault("name", fallback_name)
    meta.setdefault("model_env", "MODEL_REASONING")
    meta.setdefault("temperature", "0.0")
    meta.setdefault("version", "1.0")
    return meta, body


@lru_cache(maxsize=1)
def load_all_prompts(prompts_dir: Path = PROMPTS_DIR) -> dict[str, PromptSpec]:
    """Load all runtime prompt files at startup and attach _safety.md preamble."""
    safety_path = prompts_dir / "_safety.md"
    safety_text = safety_path.read_text(encoding="utf-8").strip() if safety_path.is_file() else ""

    loaded: dict[str, PromptSpec] = {}
    for md_path in sorted(prompts_dir.glob("*.md")):
        stem = md_path.stem
        if stem == "_safety":
            continue
        raw = md_path.read_text(encoding="utf-8")
        meta, body = _parse_frontmatter(raw, stem)
        include_safety = stem not in NO_SAFETY_PREAMBLE
        system_instruction = f"{safety_text}\n\n{body}".strip() if include_safety else body
        loaded[stem] = PromptSpec(
            name=meta["name"],
            model_env=meta["model_env"],
            temperature=float(meta["temperature"]),
            version=meta["version"],
            system_instruction=system_instruction,
            body=body,
        )
    return loaded


def get_prompt(name: str) -> PromptSpec:
    prompts = load_all_prompts()
    if name not in prompts:
        raise KeyError(f"Runtime prompt not found: {name}")
    return prompts[name]
