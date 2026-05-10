"""Tiny Redis-backed fixed-window rate limiter.

Each call increments a counter keyed by `(scope, identifier)` and sets a TTL on
first hit. If the counter exceeds `limit` within the window, the call is
rejected. Redis errors fail open (request allowed) so an infra outage does not
lock users out.
"""
import logging
from collections.abc import Callable
from typing import Awaitable

from fastapi import Depends, HTTPException, Request, status

from src.auth.dependencies import CurrentSession, get_current_session
from src.security.redis_client import get_redis

logger = logging.getLogger(__name__)


async def _hit(key: str, limit: int, window_seconds: int) -> bool:
    try:
        client = get_redis()
        pipe = client.pipeline()
        pipe.incr(key)
        pipe.expire(key, window_seconds, nx=True)
        count, _ = await pipe.execute()
        return int(count) <= limit
    except Exception as exc:
        logger.warning("Rate limit check failed (allowing request): %s", exc)
        return True


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def rate_limit_per_ip(scope: str, limit: int, window_seconds: int) -> Callable[..., Awaitable[None]]:
    async def dependency(request: Request) -> None:
        ip = _client_ip(request)
        key = f"rl:{scope}:ip:{ip}"
        if not await _hit(key, limit, window_seconds):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail=f"Rate limit exceeded for {scope}")

    return dependency


def rate_limit_per_user(scope: str, limit: int, window_seconds: int) -> Callable[..., Awaitable[None]]:
    async def dependency(current: CurrentSession = Depends(get_current_session)) -> None:
        key = f"rl:{scope}:user:{current.user.id}"
        if not await _hit(key, limit, window_seconds):
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail=f"Rate limit exceeded for {scope}")

    return dependency
