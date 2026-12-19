"""Strict schema parsing with a single bounded repair attempt."""

from collections.abc import Callable

from pydantic import BaseModel, ValidationError


class SchemaError(Exception):
    """Raised when structured output fails validation even after one repair attempt."""


def _strip_code_fence(text: str) -> str:
    stripped = text.strip()
    if stripped.startswith("```") and stripped.endswith("```"):
        lines = stripped.splitlines()
        if len(lines) >= 2:
            return "\n".join(lines[1:-1]).strip()
    return stripped


def parse_or_repair[T: BaseModel](
    text: str,
    model_cls: type[T],
    repair_fn: Callable[[str, str], str],
) -> T:
    """Validate JSON text against ``model_cls``, allowing at most one repair call.

    Raises ``SchemaError`` if both the initial parse and the single repair fail.
    """
    cleaned = _strip_code_fence(text)
    try:
        return model_cls.model_validate_json(cleaned)
    except (ValidationError, ValueError) as first_err:
        repaired_raw = repair_fn(text, str(first_err))
        repaired_cleaned = _strip_code_fence(repaired_raw)
        try:
            return model_cls.model_validate_json(repaired_cleaned)
        except (ValidationError, ValueError) as second_err:
            raise SchemaError(
                f"Failed to validate {model_cls.__name__} after 1 repair attempt: {second_err}"
            ) from second_err
