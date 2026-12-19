"""Guardrail test preventing secrets or private keys from entering tracked files."""

import re
import subprocess
from pathlib import Path

SECRET_PATTERNS = [
    re.compile(r"AIza[0-9A-Za-z_-]{35}"),
    re.compile(r"BEGIN PRIVATE KEY"),
]

REPO_ROOT = Path(__file__).resolve().parents[2]


def _tracked_files() -> list[Path]:
    result = subprocess.run(
        ["git", "ls-files"],
        cwd=REPO_ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return [REPO_ROOT / line for line in result.stdout.splitlines() if line.strip()]


def test_no_secrets_in_tracked_files() -> None:
    hits: list[str] = []
    for path in _tracked_files():
        if not path.is_file() or path.name == "test_no_secrets.py":
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for pattern in SECRET_PATTERNS:
            if pattern.search(content):
                hits.append(f"{path.relative_to(REPO_ROOT)}: matched {pattern.pattern}")
    assert not hits, "Potential secret detected:\n" + "\n".join(hits)
