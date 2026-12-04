"""
Configurable In-Memory Sliding-Window Rate Limiter for ResearchMind AI.

Protects expensive AI synthesis, multi-source academic search, PDF upload/parsing,
and DOI verification endpoints against abuse and accidental bursts.

LIMITATION: This implementation stores per-IP request timestamps in process memory.
It accurately enforces limits for a single FastAPI worker process, but counters are
not shared across multiple Uvicorn/Gunicorn workers or horizontally scaled containers.
For multi-worker production deployments, replace the backing store with Redis.
"""

import logging
import os
import threading
import time
from collections import deque
from dataclasses import dataclass
from typing import Callable, Deque, Dict, Optional, Tuple

from fastapi import HTTPException, Request, Response

logger = logging.getLogger("researchmind.ratelimit")


def _env_int(name: str, default: int, minimum: int = 1, maximum: int = 10000) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        val = int(raw)
        return max(minimum, min(val, maximum))
    except ValueError:
        return default


def _env_bool(name: str, default: bool = True) -> bool:
    raw = os.getenv(name, "").strip().lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "on")


@dataclass(frozen=True)
class RateLimitRule:
    bucket: str
    requests_per_window: int
    window_seconds: int = 60


class SlidingWindowRateLimiter:
    """Thread-safe per-(bucket, client_ip) sliding window rate limiter."""

    def __init__(self, cleanup_interval_seconds: float = 120.0):
        self._lock = threading.Lock()
        self._buckets: Dict[Tuple[str, str], Deque[float]] = {}
        self._cleanup_interval = cleanup_interval_seconds
        self._last_cleanup = time.monotonic()

    def clear(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._last_cleanup = time.monotonic()

    def _prune_stale_unlocked(self, now: float, max_window: int) -> None:
        if now - self._last_cleanup < self._cleanup_interval:
            return
        cutoff = now - max_window
        stale_keys = [
            key
            for key, queue in self._buckets.items()
            if not queue or queue[-1] <= cutoff
        ]
        for key in stale_keys:
            del self._buckets[key]
        self._last_cleanup = now

    def check(
        self, bucket: str, identity: str, limit: int, window_seconds: int = 60
    ) -> Tuple[bool, int, int]:
        """
        Records a hit if within limit.
        Returns (allowed, remaining, retry_after_seconds).
        """
        now = time.monotonic()
        cutoff = now - window_seconds
        key = (bucket, identity)

        with self._lock:
            self._prune_stale_unlocked(now, window_seconds)
            timestamps = self._buckets.setdefault(key, deque())
            while timestamps and timestamps[0] <= cutoff:
                timestamps.popleft()

            if len(timestamps) >= limit:
                oldest = timestamps[0]
                retry_after = max(1, int(window_seconds - (now - oldest) + 0.999))
                return False, 0, retry_after

            timestamps.append(now)
            remaining = max(0, limit - len(timestamps))
            return True, remaining, 0


def get_client_ip(request: Request) -> str:
    """
    Resolves client IP from connection metadata.
    Never trusts client-supplied user IDs, workspace IDs, or X-User-* headers.
    Honors X-Forwarded-For only when TRUST_PROXY_HEADERS=true is explicitly configured.
    """
    if _env_bool("TRUST_PROXY_HEADERS", default=False):
        xff = request.headers.get("x-forwarded-for", "").strip()
        if xff:
            first_hop = xff.split(",")[0].strip()
            if first_hop:
                return first_hop

    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def get_rule_for_bucket(bucket: str) -> RateLimitRule:
    defaults: Dict[str, Tuple[str, int]] = {
        "chat": ("RATE_LIMIT_CHAT_PER_MIN", 20),
        "search": ("RATE_LIMIT_SEARCH_PER_MIN", 30),
        "pdf_upload": ("RATE_LIMIT_PDF_UPLOAD_PER_MIN", 5),
        "pdf_ask": ("RATE_LIMIT_PDF_ASK_PER_MIN", 20),
        "verify": ("RATE_LIMIT_VERIFY_PER_MIN", 30),
    }
    env_var, default_limit = defaults.get(bucket, ("RATE_LIMIT_DEFAULT_PER_MIN", 60))
    return RateLimitRule(
        bucket=bucket,
        requests_per_window=_env_int(env_var, default_limit),
        window_seconds=60,
    )


# Global singleton limiter used across FastAPI dependencies
rate_limiter = SlidingWindowRateLimiter()


def rate_limit_dependency(bucket: str) -> Callable[..., None]:
    """
    Creates a FastAPI dependency enforcing configurable rate limits for the given endpoint bucket.
    """

    async def _enforce_rate_limit(request: Request, response: Response) -> None:
        if not _env_bool("RATE_LIMIT_ENABLED", default=True):
            return

        rule = get_rule_for_bucket(bucket)
        client_ip = get_client_ip(request)
        allowed, remaining, retry_after = rate_limiter.check(
            bucket=rule.bucket,
            identity=client_ip,
            limit=rule.requests_per_window,
            window_seconds=rule.window_seconds,
        )

        response.headers["X-RateLimit-Limit"] = str(rule.requests_per_window)
        response.headers["X-RateLimit-Remaining"] = str(remaining)

        if not allowed:
            logger.warning(
                "Rate limit exceeded for bucket=%s client=%s limit=%d/min retry_after=%ds",
                rule.bucket,
                client_ip,
                rule.requests_per_window,
                retry_after,
            )
            raise HTTPException(
                status_code=429,
                detail=(
                    f"Rate limit exceeded for {bucket.replace('_', ' ')} "
                    f"({rule.requests_per_window} requests per minute). "
                    f"Please retry in {retry_after} seconds."
                ),
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(rule.requests_per_window),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Reset": str(retry_after),
                },
            )

    return _enforce_rate_limit
