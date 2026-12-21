"""Sliding-window rate limiter (5 messages / 10 seconds per user for fan chat)."""

from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window rate limiter with optional Redis backing."""

    def __init__(self, max_requests: int = 5, window_sec: float = 10.0, redis_url: str = "") -> None:
        self.max_requests = max_requests
        self.window_sec = window_sec
        self.redis_url = redis_url
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}
        self._redis: Any = None

    async def connect(self) -> None:
        if not self.redis_url:
            return
        try:
            import redis.asyncio as aioredis

            self._redis = aioredis.from_url(self.redis_url, decode_responses=True)
        except Exception:
            self._redis = None

    async def close(self) -> None:
        if self._redis:
            await self._redis.aclose()

    async def check(self, key: str) -> tuple[bool, float]:
        """Return (allowed, retry_after_sec)."""
        if self._redis is not None:
            try:
                now = time.time()
                window_start = now - self.window_sec
                rkey = f"krikbuzz:rl:{key}"
                pipe = self._redis.pipeline()
                pipe.zremrangebyscore(rkey, 0, window_start)
                pipe.zcard(rkey)
                _, count = await pipe.execute()
                if count >= self.max_requests:
                    oldest = await self._redis.zrange(rkey, 0, 0, withscores=True)
                    retry = max(0.5, self.window_sec - (now - oldest[0][1])) if oldest else self.window_sec
                    return False, round(retry, 2)
                await self._redis.zadd(rkey, {f"{now}:{time.monotonic_ns()}": now})
                await self._redis.expire(rkey, int(self.window_sec) + 2)
                return True, 0.0
            except Exception:
                pass  # Fallback to in-process limiter if Redis hiccups

        now = time.monotonic()
        cutoff = now - self.window_sec
        with self._lock:
            q = self._buckets.setdefault(key, deque())
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= self.max_requests:
                retry = max(0.5, self.window_sec - (now - q[0]))
                return False, round(retry, 2)
            q.append(now)
            return True, 0.0
