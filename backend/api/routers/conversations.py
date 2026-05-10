import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import (
    ConversationDeviceView,
    ConversationView,
    CreateDirectConversationRequest,
    MessageView,
    ReactionView,
)
from src.auth.dependencies import CurrentSession, get_current_session
from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    PeerNotFoundError,
    assert_member,
    find_or_create_direct,
    list_for_user,
    list_recipient_devices,
)
from src.db.session import get_session
from src.messaging.message_service import list_for_device, mark_read
from src.messaging.reaction_service import list_for_conversation as list_reactions

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.post("", response_model=ConversationView, status_code=status.HTTP_200_OK)
async def create_or_get_direct(
    req: CreateDirectConversationRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> ConversationView:
    try:
        conv = await find_or_create_direct(db, current.user.id, req.peer_user_id)
    except PeerNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    member_ids = [m.user_id for m in await _fetch_members(db, conv.id)]
    return ConversationView(
        id=conv.id,
        type=conv.type,
        title=conv.title,
        avatar_url=conv.avatar_url,
        member_user_ids=member_ids,
        last_message_seq=None,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
    )


@router.get("", response_model=list[ConversationView])
async def list_conversations(
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> list[ConversationView]:
    summaries = await list_for_user(db, current.user.id)
    return [
        ConversationView(
            id=s.conversation.id,
            type=s.conversation.type,
            title=s.conversation.title,
            avatar_url=s.conversation.avatar_url,
            member_user_ids=s.member_user_ids,
            last_message_seq=s.last_message_seq,
            created_at=s.conversation.created_at,
            updated_at=s.conversation.updated_at,
        )
        for s in summaries
    ]


@router.get("/{conversation_id}/devices", response_model=list[ConversationDeviceView])
async def list_devices_for_conversation(
    conversation_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> list[ConversationDeviceView]:
    try:
        await assert_member(db, conversation_id, current.user.id)
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    devices = await list_recipient_devices(db, conversation_id)
    return [
        ConversationDeviceView(
            device_id=d.device_id,
            user_id=d.user_id,
            device_name=d.device_name,
            public_key=d.public_key,
        )
        for d in devices
    ]


@router.get("/{conversation_id}/messages", response_model=list[MessageView])
async def list_messages(
    conversation_id: uuid.UUID,
    before_seq: int | None = Query(default=None, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> list[MessageView]:
    try:
        messages = await list_for_device(
            db, conversation_id, current.device.id, current.user.id, before_seq, limit
        )
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    reactions = await list_reactions(
        db, conversation_id, [m.id for m in messages]
    )
    by_message: dict[uuid.UUID, list[ReactionView]] = {}
    for r in reactions:
        by_message.setdefault(r.message_id, []).append(
            ReactionView(user_id=r.user_id, emoji=r.emoji)
        )

    return [
        MessageView(
            id=m.id,
            seq=m.seq,
            conversation_id=m.conversation_id,
            sender_user_id=m.sender_user_id,
            sender_device_id=m.sender_device_id,
            content_type=m.content_type,
            ciphertext=m.ciphertext,
            reply_to_message_id=m.reply_to_message_id,
            reactions=by_message.get(m.id, []),
            created_at=m.created_at,
            server_received_at=m.server_received_at,
        )
        for m in messages
    ]


@router.post(
    "/{conversation_id}/messages/{message_id}/read",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def mark_message_read(
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        await mark_read(db, current.user.id, conversation_id, message_id)
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


async def _fetch_members(db: AsyncSession, conversation_id: uuid.UUID):
    from sqlalchemy import select

    from src.db.models import ConversationMember

    rows = await db.scalars(
        select(ConversationMember).where(ConversationMember.conversation_id == conversation_id)
    )
    return list(rows)
