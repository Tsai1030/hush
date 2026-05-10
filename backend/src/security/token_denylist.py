"""Redis-backed access-token JWT denylist.

When a user logs out we have ~15 minutes of access-token life still floating in
the wild. Adding the access token's jti here makes those tokens unusable
immediately. The key auto-expires when the token would have expired anyway,
so the set never grows unbounded.

Like the rate limiter, Redis errors fail open — checking the denylist when
Redis is down lets requests through (Redis is best-effort hardening).
"""
import logging
from datetime import datetime, timezone

from src.security.redis_client import get_redis

logger = logging.getLogger(__name__)


def _key(jti: str) -> str:
    return f"jwt:revoked:{jti}"


async def revoke(jti: str, exp_unix: int) -> None:
    ttl = max(exp_unix - int(datetime.now(timezone.utc).timestamp()), 0)
    if ttl <= 0:
        return
    try:
        await get_redis().set(_key(jti), "1", ex=ttl)
    except Exception as exc:
        logger.warning("Failed to revoke jti %s: %s", jti, exc)


async def is_revoked(jti: str) -> bool:
    try:
        return await get_redis().exists(_key(jti)) > 0
    except Exception as exc:
        logger.warning("Denylist check failed for jti %s (allowing): %s", jti, exc)
        return False
