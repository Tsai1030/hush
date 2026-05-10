"""Single shared async Redis client. Lazily constructed, fail-open on errors.

Used by rate limiting and JWT denylist. Both treat Redis as best-effort: if it
is down, requests are allowed through rather than blocked, so an outage in
infrastructure doesn't take auth offline.
"""
import logging

from redis.asyncio import Redis

from src.config import settings

logger = logging.getLogger(__name__)

_client: Redis | None = None


def get_redis() -> Redis:
    global _client
    if _client is None:
        _client = Redis.from_url(settings.redis_url, decode_responses=True)
    return _client


async def close_redis() -> None:
    global _client
    if _client is not None:
        try:
            await _client.aclose()
        except Exception as exc:
            logger.warning("Redis close failed: %s", exc)
        _client = None
