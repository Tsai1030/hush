"""Web Push (RFC 8030) sender via pywebpush + VAPID.

Notifications are content-free by design — the server cannot decrypt
end-to-end-encrypted messages, so the push payload is just a generic
"new message" cue. The client wakes up, fetches via WebSocket / REST,
and renders a real notification with whatever local data it has.
"""

import asyncio
import json
import logging
import uuid
from dataclasses import dataclass

from pywebpush import WebPushException, webpush
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.db.models import PushSubscription
from utils.time import utcnow

logger = logging.getLogger(__name__)


@dataclass
class PushSubscriptionInput:
    endpoint: str
    p256dh: str
    auth: str


async def upsert_subscription(
    session: AsyncSession,
    device_id: uuid.UUID,
    sub: PushSubscriptionInput,
) -> None:
    existing = await session.get(PushSubscription, device_id)
    if existing is None:
        session.add(
            PushSubscription(
                device_id=device_id,
                endpoint=sub.endpoint,
                p256dh=sub.p256dh,
                auth=sub.auth,
                created_at=utcnow(),
            )
        )
    else:
        existing.endpoint = sub.endpoint
        existing.p256dh = sub.p256dh
        existing.auth = sub.auth
    await session.commit()


async def remove_subscription(
    session: AsyncSession, device_id: uuid.UUID
) -> None:
    existing = await session.get(PushSubscription, device_id)
    if existing is not None:
        await session.delete(existing)
        await session.commit()


async def push_to_devices(
    session: AsyncSession,
    device_ids: list[uuid.UUID],
    *,
    body: str = "您有新訊息",
    conversation_id: uuid.UUID | None = None,
) -> int:
    """Send a generic Web Push payload to each subscribed device.

    Returns the count of devices we attempted to push (some may fail).
    The actual content is opaque — the SW will decide whether/how to
    surface it once the client has decrypted local state.
    """
    if not settings.vapid_private_key or not settings.vapid_public_key:
        return 0

    rows = await session.execute(
        select(PushSubscription).where(PushSubscription.device_id.in_(device_ids))
    )
    subs = list(rows.scalars())
    if not subs:
        return 0

    payload = json.dumps(
        {
            "body": body,
            "conversation_id": str(conversation_id) if conversation_id else None,
        }
    )

    loop = asyncio.get_running_loop()
    expired_ids: list[uuid.UUID] = []

    for sub in subs:
        try:
            await loop.run_in_executor(None, _send_one, sub, payload)
        except WebPushException as exc:  # noqa: PERF203
            status = getattr(exc.response, "status_code", None) if exc.response else None
            if status in (404, 410):
                expired_ids.append(sub.device_id)
            else:
                logger.warning("WebPush failed for device %s: %s", sub.device_id, exc)

    # Garbage-collect expired endpoints so we stop trying them.
    for did in expired_ids:
        gone = await session.get(PushSubscription, did)
        if gone is not None:
            await session.delete(gone)
    if expired_ids:
        await session.commit()

    return len(subs) - len(expired_ids)


def _send_one(sub: PushSubscription, payload: str) -> None:
    webpush(
        subscription_info={
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        },
        data=payload,
        vapid_private_key=settings.vapid_private_key,
        vapid_claims={"sub": settings.vapid_subject},
    )
