import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    assert_member,
    list_member_device_ids,
)
from src.db.models import Conversation, Message, MessageEnvelope, MessageReceipt
from src.messaging.ws_manager import registry
from src.messaging.ws_protocol import WsOutMessage
from utils.time import utcnow


class EnvelopeForRecipientNotFoundError(Exception):
    pass


class InvalidEnvelopeRecipientError(Exception):
    pass


@dataclass
class EnvelopeInput:
    recipient_device_id: uuid.UUID
    ciphertext: bytes


@dataclass
class StoredMessage:
    id: uuid.UUID
    seq: int
    conversation_id: uuid.UUID
    sender_user_id: uuid.UUID
    sender_device_id: uuid.UUID | None
    content_type: str
    reply_to_message_id: uuid.UUID | None
    created_at: datetime
    server_received_at: datetime
    ciphertext: bytes  # the recipient-specific envelope


async def store_message(
    session: AsyncSession,
    conversation_id: uuid.UUID,
    sender_user_id: uuid.UUID,
    sender_device_id: uuid.UUID,
    content_type: str,
    envelopes: list[EnvelopeInput],
    reply_to_message_id: uuid.UUID | None = None,
    client_created_at: datetime | None = None,
) -> Message:
    await assert_member(session, conversation_id, sender_user_id)

    if not envelopes:
        raise EnvelopeForRecipientNotFoundError("Message must include at least one envelope")

    legitimate_ids = await list_member_device_ids(session, conversation_id)
    for env in envelopes:
        if env.recipient_device_id not in legitimate_ids:
            raise InvalidEnvelopeRecipientError(f"Device {env.recipient_device_id} is not a recipient of conversation {conversation_id}")

    now = utcnow()
    message = Message(
        conversation_id=conversation_id,
        sender_user_id=sender_user_id,
        sender_device_id=sender_device_id,
        content_type=content_type,
        reply_to_message_id=reply_to_message_id,
        created_at=client_created_at or now,
        server_received_at=now,
    )
    session.add(message)
    await session.flush()

    for env in envelopes:
        session.add(
            MessageEnvelope(
                message_id=message.id,
                recipient_device_id=env.recipient_device_id,
                ciphertext=env.ciphertext,
            )
        )

    conv = await session.get(Conversation, conversation_id)
    if conv is not None:
        conv.updated_at = now

    await session.commit()
    await session.refresh(message)
    return message


async def list_for_device(
    session: AsyncSession,
    conversation_id: uuid.UUID,
    device_id: uuid.UUID,
    user_id: uuid.UUID,
    before_seq: int | None,
    limit: int,
) -> list[StoredMessage]:
    await assert_member(session, conversation_id, user_id)

    stmt = (
        select(Message, MessageEnvelope.ciphertext)
        .join(
            MessageEnvelope,
            and_(
                MessageEnvelope.message_id == Message.id,
                MessageEnvelope.recipient_device_id == device_id,
            ),
        )
        .where(Message.conversation_id == conversation_id)
        .order_by(Message.seq.desc())
        .limit(limit)
    )
    if before_seq is not None:
        stmt = stmt.where(Message.seq < before_seq)

    rows = (await session.execute(stmt)).all()
    return [
        StoredMessage(
            id=m.id,
            seq=m.seq,
            conversation_id=m.conversation_id,
            sender_user_id=m.sender_user_id,
            sender_device_id=m.sender_device_id,
            content_type=m.content_type,
            reply_to_message_id=m.reply_to_message_id,
            created_at=m.created_at,
            server_received_at=m.server_received_at,
            ciphertext=ciphertext,
        )
        for m, ciphertext in rows
    ]


async def get_envelope_for_device(
    session: AsyncSession, message_id: uuid.UUID, recipient_device_id: uuid.UUID
) -> bytes:
    row = await session.scalar(
        select(MessageEnvelope.ciphertext).where(
            and_(
                MessageEnvelope.message_id == message_id,
                MessageEnvelope.recipient_device_id == recipient_device_id,
            )
        )
    )
    if row is None:
        raise EnvelopeForRecipientNotFoundError(
            f"No envelope for message {message_id} → device {recipient_device_id}"
        )
    return row


async def broadcast_message(session: AsyncSession, message_id: uuid.UUID) -> int:
    """Push the stored message to every connected recipient device.

    Each recipient receives only its own envelope via WS if they're online.
    For devices that are offline at this moment, schedule a Web Push
    notification (content-free; client wakes and pulls via REST/WS).
    Returns the count of devices reached over WS.
    """
    from src.push.push_service import push_to_devices  # local import to avoid circular

    message = await session.get(Message, message_id)
    if message is None or message.sender_device_id is None:
        return 0

    rows = await session.execute(
        select(MessageEnvelope).where(MessageEnvelope.message_id == message_id)
    )
    delivered = 0
    offline_recipients: list[uuid.UUID] = []
    for envelope in rows.scalars():
        payload = WsOutMessage(
            id=message.id,
            seq=message.seq,
            conversation_id=message.conversation_id,
            sender_user_id=message.sender_user_id,
            sender_device_id=message.sender_device_id,
            content_type=message.content_type,
            ciphertext=envelope.ciphertext,
            reply_to_message_id=message.reply_to_message_id,
            created_at=message.created_at,
            server_received_at=message.server_received_at,
        )
        if await registry.send_to_device(envelope.recipient_device_id, payload):
            delivered += 1
        else:
            # Skip the sender's own device — they obviously don't need a notification.
            if envelope.recipient_device_id != message.sender_device_id:
                offline_recipients.append(envelope.recipient_device_id)

    if offline_recipients:
        try:
            await push_to_devices(
                session,
                offline_recipients,
                conversation_id=message.conversation_id,
            )
        except Exception as exc:  # noqa: BLE001
            # Push failures shouldn't break message delivery
            import logging

            logging.getLogger(__name__).warning("Web Push fan-out failed: %s", exc)

    return delivered


async def mark_read(
    session: AsyncSession,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
) -> None:
    await assert_member(session, conversation_id, user_id)

    message = await session.scalar(
        select(Message).where(
            and_(Message.id == message_id, Message.conversation_id == conversation_id)
        )
    )
    if message is None:
        raise ConversationNotAccessibleError(f"Message {message_id} is not in conversation {conversation_id}")

    receipt = await session.scalar(
        select(MessageReceipt).where(
            and_(
                MessageReceipt.message_id == message_id,
                MessageReceipt.user_id == user_id,
            )
        )
    )
    if receipt is None:
        session.add(
            MessageReceipt(
                message_id=message_id,
                user_id=user_id,
                status="read",
                updated_at=utcnow(),
            )
        )
    else:
        receipt.status = "read"
        receipt.updated_at = utcnow()
    await session.commit()
