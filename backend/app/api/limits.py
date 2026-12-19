"""In-memory sliding-window rate limits and input size bounds."""

import threading
import time
from collections import deque

RUNS_PER_USER_PER_HOUR = 10
ASKS_PER_USER_PER_HOUR = 30
WINDOW_SECONDS = 3600.0

MAX_QUESTION_CHARS = 200
MAX_AUDIO_BYTES = 1_000_000  # 1 MB
MAX_EDITED_TEXT_CHARS = 300


class RateLimitExceeded(Exception):
    """Raised when a user exceeds an endpoint's sliding-window quota."""


class SlidingWindowLimiter:
    """Thread-safe per-key sliding-window rate limiter."""

    def __init__(self, limit: int, window_seconds: float = WINDOW_SECONDS) -> None:
        if limit <= 0:
            raise ValueError("limit must be positive")
        self._limit = limit
        self._window_seconds = window_seconds
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}

    def check_and_record(self, key: str, now: float | None = None) -> None:
        """Record one hit for ``key`` or raise ``RateLimitExceeded``."""
        ts = time.monotonic() if now is None else now
        cutoff = ts - self._window_seconds
        with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self._limit:
                raise RateLimitExceeded(
                    f"Rate limit exceeded ({self._limit}/{self._window_seconds}s)"
                )
            bucket.append(ts)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
