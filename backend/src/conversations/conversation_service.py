import uuid
from dataclasses import dataclass

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Conversation, ConversationMember, Device, Message, User


class ConversationNotAccessibleError(Exception):
    pass


class PeerNotFoundError(Exception):
    pass


@dataclass
class PeerDevice:
    device_id: uuid.UUID
    user_id: uuid.UUID
    device_name: str
    public_key: bytes


@dataclass
class ConversationSummary:
    conversation: Conversation
    member_user_ids: list[uuid.UUID]
    last_message_seq: int | None


async def find_or_create_direct(
    session: AsyncSession, user_id: uuid.UUID, peer_user_id: uuid.UUID
) -> Conversation:
    if user_id == peer_user_id:
        raise PeerNotFoundError("Cannot create direct conversation with yourself")

    peer = await session.get(User, peer_user_id)
    if peer is None:
        raise PeerNotFoundError(f"User {peer_user_id} not found")

    existing = await _find_direct_between(session, user_id, peer_user_id)
    if existing is not None:
        return existing

    conv = Conversation(type="direct")
    session.add(conv)
    await session.flush()

    session.add(ConversationMember(conversation_id=conv.id, user_id=user_id, role="member"))
    session.add(ConversationMember(conversation_id=conv.id, user_id=peer_user_id, role="member"))
    await session.commit()
    return conv


async def list_for_user(
    session: AsyncSession, user_id: uuid.UUID
) -> list[ConversationSummary]:
    member_rows = await session.scalars(
        select(ConversationMember.conversation_id).where(ConversationMember.user_id == user_id)
    )
    conversation_ids = list(member_rows)
    if not conversation_ids:
        return []

    convs = await session.scalars(
        select(Conversation)
        .where(Conversation.id.in_(conversation_ids))
        .order_by(Conversation.updated_at.desc())
    )
    convs_list = list(convs)

    member_rows = await session.execute(
        select(ConversationMember.conversation_id, ConversationMember.user_id).where(
            ConversationMember.conversation_id.in_(conversation_ids)
        )
    )
    by_conv: dict[uuid.UUID, list[uuid.UUID]] = {cid: [] for cid in conversation_ids}
    for cid, uid in member_rows.all():
        by_conv[cid].append(uid)

    last_seq_rows = await session.execute(
        select(Message.conversation_id, func.max(Message.seq))
        .where(Message.conversation_id.in_(conversation_ids))
        .group_by(Message.conversation_id)
    )
    last_seq = {cid: seq for cid, seq in last_seq_rows.all()}

    return [
        ConversationSummary(
            conversation=c,
            member_user_ids=by_conv.get(c.id, []),
            last_message_seq=last_seq.get(c.id),
        )
        for c in convs_list
    ]


async def assert_member(
    session: AsyncSession, conversation_id: uuid.UUID, user_id: uuid.UUID
) -> Conversation:
    conv = await session.get(Conversation, conversation_id)
    if conv is None:
        raise ConversationNotAccessibleError(f"Conversation {conversation_id} not found")

    member = await session.scalar(
        select(ConversationMember).where(
            and_(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == user_id,
            )
        )
    )
    if member is None:
        raise ConversationNotAccessibleError(
            f"User {user_id} is not a member of conversation {conversation_id}"
        )
    return conv


async def list_member_user_ids(
    session: AsyncSession, conversation_id: uuid.UUID
) -> list[uuid.UUID]:
    rows = await session.scalars(
        select(ConversationMember.user_id).where(
            ConversationMember.conversation_id == conversation_id
        )
    )
    return list(rows)


async def list_recipient_devices(
    session: AsyncSession, conversation_id: uuid.UUID
) -> list[PeerDevice]:
    """Returns ALL devices of all members (including the requester's own).

    Sender encrypts the same message N times — once per device, including their own
    other devices, so multi-device sync works.
    """
    member_user_ids = await list_member_user_ids(session, conversation_id)
    if not member_user_ids:
        return []

    rows = await session.execute(
        select(Device).where(Device.user_id.in_(member_user_ids))
    )
    return [
        PeerDevice(
            device_id=d.id,
            user_id=d.user_id,
            device_name=d.device_name,
            public_key=d.mls_credential or b"",
        )
        for d in rows.scalars()
        if d.mls_credential is not None
    ]


async def list_member_device_ids(
    session: AsyncSession, conversation_id: uuid.UUID
) -> set[uuid.UUID]:
    member_user_ids = await list_member_user_ids(session, conversation_id)
    if not member_user_ids:
        return set()
    rows = await session.scalars(
        select(Device.id).where(Device.user_id.in_(member_user_ids))
    )
    return set(rows)


async def _find_direct_between(
    session: AsyncSession, user_a: uuid.UUID, user_b: uuid.UUID
) -> Conversation | None:
    a_conversations = select(ConversationMember.conversation_id).where(
        ConversationMember.user_id == user_a
    )
    candidate_ids = await session.scalars(
        select(ConversationMember.conversation_id)
        .where(
            and_(
                ConversationMember.user_id == user_b,
                ConversationMember.conversation_id.in_(a_conversations),
            )
        )
    )
    for conv_id in candidate_ids:
        conv = await session.get(Conversation, conv_id)
        if conv is not None and conv.type == "direct":
            return conv
    return None
