import uuid
from dataclasses import dataclass

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    assert_member,
)
from src.db.models import Message, MessageReaction
from utils.time import utcnow


class MessageNotFoundError(Exception):
    pass


@dataclass
class ReactionToggleResult:
    action: str  # "added" | "removed"
    conversation_id: uuid.UUID


async def add_reaction(
    session: AsyncSession,
    user_id: uuid.UUID,
    message_id: uuid.UUID,
    emoji: str,
) -> ReactionToggleResult:
    msg = await session.get(Message, message_id)
    if msg is None:
        raise MessageNotFoundError(f"Message {message_id} not found")
    await assert_member(session, msg.conversation_id, user_id)

    existing = await session.scalar(
        select(MessageReaction).where(
            and_(
                MessageReaction.message_id == message_id,
                MessageReaction.user_id == user_id,
                MessageReaction.emoji == emoji,
            )
        )
    )
    if existing is None:
        session.add(
            MessageReaction(
                message_id=message_id,
                user_id=user_id,
                emoji=emoji,
                created_at=utcnow(),
            )
        )
        await session.commit()
    return ReactionToggleResult(action="added", conversation_id=msg.conversation_id)


async def remove_reaction(
    session: AsyncSession,
    user_id: uuid.UUID,
    message_id: uuid.UUID,
    emoji: str,
) -> ReactionToggleResult:
    msg = await session.get(Message, message_id)
    if msg is None:
        raise MessageNotFoundError(f"Message {message_id} not found")
    await assert_member(session, msg.conversation_id, user_id)

    existing = await session.scalar(
        select(MessageReaction).where(
            and_(
                MessageReaction.message_id == message_id,
                MessageReaction.user_id == user_id,
                MessageReaction.emoji == emoji,
            )
        )
    )
    if existing is not None:
        await session.delete(existing)
        await session.commit()
    return ReactionToggleResult(action="removed", conversation_id=msg.conversation_id)


@dataclass
class ReactionRow:
    message_id: uuid.UUID
    user_id: uuid.UUID
    emoji: str


async def list_for_conversation(
    session: AsyncSession,
    conversation_id: uuid.UUID,
    message_ids: list[uuid.UUID],
) -> list[ReactionRow]:
    if not message_ids:
        return []
    rows = await session.execute(
        select(MessageReaction).where(MessageReaction.message_id.in_(message_ids))
    )
    return [
        ReactionRow(
            message_id=r.message_id,
            user_id=r.user_id,
            emoji=r.emoji,
        )
        for r in rows.scalars()
    ]
