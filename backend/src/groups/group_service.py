import json
import uuid
from dataclasses import dataclass

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    PeerNotFoundError,
    assert_member,
    list_recipient_devices,
)
from src.db.models import Conversation, ConversationMember, User
from src.messaging.message_service import EnvelopeInput, store_message


class NotAGroupError(Exception):
    pass


class MemberAlreadyExistsError(Exception):
    pass


class MemberNotFoundError(Exception):
    pass


@dataclass
class GroupMutation:
    conversation: Conversation
    system_message_id: uuid.UUID | None


async def create_group(
    session: AsyncSession,
    creator_user_id: uuid.UUID,
    creator_device_id: uuid.UUID,
    title: str,
    member_user_ids: list[uuid.UUID],
) -> GroupMutation:
    member_ids: list[uuid.UUID] = list({*member_user_ids, creator_user_id})

    found_users = await session.scalars(select(User).where(User.id.in_(member_ids)))
    found_ids = {u.id for u in found_users}
    missing = set(member_ids) - found_ids
    if missing:
        raise PeerNotFoundError(f"Users not found: {sorted(str(u) for u in missing)}")

    conv = Conversation(type="group", title=title)
    session.add(conv)
    await session.flush()

    for uid in member_ids:
        role = "admin" if uid == creator_user_id else "member"
        session.add(ConversationMember(conversation_id=conv.id, user_id=uid, role=role))
    await session.commit()

    system_id = await _emit_system(
        session,
        conversation_id=conv.id,
        sender_user_id=creator_user_id,
        sender_device_id=creator_device_id,
        payload={
            "event": "group_created",
            "actor_user_id": str(creator_user_id),
            "title": title,
            "member_user_ids": [str(uid) for uid in member_ids],
        },
    )
    return GroupMutation(conversation=conv, system_message_id=system_id)


async def add_members(
    session: AsyncSession,
    actor_user_id: uuid.UUID,
    actor_device_id: uuid.UUID,
    conversation_id: uuid.UUID,
    user_ids: list[uuid.UUID],
) -> GroupMutation:
    conv = await assert_member(session, conversation_id, actor_user_id)
    if conv.type != "group":
        raise NotAGroupError(f"Conversation {conversation_id} is not a group")

    found_users = await session.scalars(select(User).where(User.id.in_(user_ids)))
    found_ids = {u.id for u in found_users}
    missing = set(user_ids) - found_ids
    if missing:
        raise PeerNotFoundError(f"Users not found: {sorted(str(u) for u in missing)}")

    existing = await session.scalars(
        select(ConversationMember.user_id).where(
            ConversationMember.conversation_id == conversation_id
        )
    )
    existing_ids = set(existing)
    new_ids = [uid for uid in user_ids if uid not in existing_ids]

    if not new_ids:
        raise MemberAlreadyExistsError("All requested users are already members")

    for uid in new_ids:
        session.add(
            ConversationMember(conversation_id=conversation_id, user_id=uid, role="member")
        )
    await session.commit()

    system_id = await _emit_system(
        session,
        conversation_id=conversation_id,
        sender_user_id=actor_user_id,
        sender_device_id=actor_device_id,
        payload={
            "event": "members_added",
            "actor_user_id": str(actor_user_id),
            "added_user_ids": [str(uid) for uid in new_ids],
        },
    )
    return GroupMutation(conversation=conv, system_message_id=system_id)


async def remove_member(
    session: AsyncSession,
    actor_user_id: uuid.UUID,
    actor_device_id: uuid.UUID,
    conversation_id: uuid.UUID,
    target_user_id: uuid.UUID,
) -> GroupMutation:
    conv = await assert_member(session, conversation_id, actor_user_id)
    if conv.type != "group":
        raise NotAGroupError(f"Conversation {conversation_id} is not a group")

    target_member = await session.scalar(
        select(ConversationMember).where(
            and_(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == target_user_id,
            )
        )
    )
    if target_member is None:
        raise MemberNotFoundError(f"User {target_user_id} is not a member")

    system_id = await _emit_system(
        session,
        conversation_id=conversation_id,
        sender_user_id=actor_user_id,
        sender_device_id=actor_device_id,
        payload={
            "event": "member_removed",
            "actor_user_id": str(actor_user_id),
            "target_user_id": str(target_user_id),
            "self_left": actor_user_id == target_user_id,
        },
    )

    await session.delete(target_member)
    await session.commit()
    return GroupMutation(conversation=conv, system_message_id=system_id)


async def update_group_title(
    session: AsyncSession,
    actor_user_id: uuid.UUID,
    actor_device_id: uuid.UUID,
    conversation_id: uuid.UUID,
    title: str,
) -> GroupMutation:
    conv = await assert_member(session, conversation_id, actor_user_id)
    if conv.type != "group":
        raise NotAGroupError(f"Conversation {conversation_id} is not a group")

    conv.title = title
    await session.commit()

    system_id = await _emit_system(
        session,
        conversation_id=conversation_id,
        sender_user_id=actor_user_id,
        sender_device_id=actor_device_id,
        payload={
            "event": "group_renamed",
            "actor_user_id": str(actor_user_id),
            "title": title,
        },
    )
    return GroupMutation(conversation=conv, system_message_id=system_id)


async def _emit_system(
    session: AsyncSession,
    conversation_id: uuid.UUID,
    sender_user_id: uuid.UUID,
    sender_device_id: uuid.UUID,
    payload: dict,
) -> uuid.UUID | None:
    """Persist a system-event message visible to all current member devices.

    System messages bypass E2EE (membership changes are not secret) — the
    `ciphertext` column holds plaintext UTF-8 JSON. Frontend must check
    `content_type == "system"` and parse accordingly without decryption.
    """
    devices = await list_recipient_devices(session, conversation_id)
    if not devices:
        return None

    plaintext = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    envelopes = [
        EnvelopeInput(recipient_device_id=d.device_id, ciphertext=plaintext) for d in devices
    ]
    message = await store_message(
        session,
        conversation_id=conversation_id,
        sender_user_id=sender_user_id,
        sender_device_id=sender_device_id,
        content_type="system",
        envelopes=envelopes,
    )
    return message.id
