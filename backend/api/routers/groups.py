import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import (
    AddMembersRequest,
    ConversationView,
    CreateGroupRequest,
    UpdateGroupRequest,
)
from src.auth.dependencies import CurrentSession, get_current_session
from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    PeerNotFoundError,
    list_member_user_ids,
)
from src.db.models import ConversationMember
from src.db.session import get_session
from src.groups.group_service import (
    MemberAlreadyExistsError,
    MemberNotFoundError,
    NotAGroupError,
    add_members,
    create_group,
    remove_member,
    update_group_title,
)
from src.messaging.message_service import broadcast_message

router = APIRouter(prefix="/groups", tags=["groups"])


@router.post("", response_model=ConversationView, status_code=status.HTTP_201_CREATED)
async def create_group_endpoint(
    req: CreateGroupRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> ConversationView:
    try:
        result = await create_group(
            db,
            creator_user_id=current.user.id,
            creator_device_id=current.device.id,
            title=req.title,
            member_user_ids=req.member_user_ids,
        )
    except PeerNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    if result.system_message_id is not None:
        await broadcast_message(db, result.system_message_id)

    member_ids = await list_member_user_ids(db, result.conversation.id)
    return ConversationView(
        id=result.conversation.id,
        type=result.conversation.type,
        title=result.conversation.title,
        avatar_url=result.conversation.avatar_url,
        member_user_ids=member_ids,
        last_message_seq=None,
        created_at=result.conversation.created_at,
        updated_at=result.conversation.updated_at,
    )


@router.post("/{conversation_id}/members", status_code=status.HTTP_204_NO_CONTENT)
async def add_members_endpoint(
    conversation_id: uuid.UUID,
    req: AddMembersRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        result = await add_members(
            db,
            actor_user_id=current.user.id,
            actor_device_id=current.device.id,
            conversation_id=conversation_id,
            user_ids=req.user_ids,
        )
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except NotAGroupError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except PeerNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except MemberAlreadyExistsError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc

    if result.system_message_id is not None:
        await broadcast_message(db, result.system_message_id)


@router.delete(
    "/{conversation_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def remove_member_endpoint(
    conversation_id: uuid.UUID,
    user_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        result = await remove_member(
            db,
            actor_user_id=current.user.id,
            actor_device_id=current.device.id,
            conversation_id=conversation_id,
            target_user_id=user_id,
        )
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except NotAGroupError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except MemberNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    if result.system_message_id is not None:
        await broadcast_message(db, result.system_message_id)


@router.patch("/{conversation_id}", response_model=ConversationView)
async def update_group_endpoint(
    conversation_id: uuid.UUID,
    req: UpdateGroupRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> ConversationView:
    try:
        result = await update_group_title(
            db,
            actor_user_id=current.user.id,
            actor_device_id=current.device.id,
            conversation_id=conversation_id,
            title=req.title,
        )
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except NotAGroupError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if result.system_message_id is not None:
        await broadcast_message(db, result.system_message_id)

    member_ids = await list_member_user_ids(db, conversation_id)
    return ConversationView(
        id=result.conversation.id,
        type=result.conversation.type,
        title=result.conversation.title,
        avatar_url=result.conversation.avatar_url,
        member_user_ids=member_ids,
        last_message_seq=None,
        created_at=result.conversation.created_at,
        updated_at=result.conversation.updated_at,
    )
