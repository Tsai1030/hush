import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.dependencies import CurrentSession, get_current_session
from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    list_recipient_devices,
)
from src.db.session import get_session
from src.messaging.reaction_service import (
    MessageNotFoundError,
    add_reaction,
    remove_reaction,
)
from src.messaging.ws_manager import registry
from src.messaging.ws_protocol import WsOutReaction

router = APIRouter(prefix="/messages", tags=["reactions"])


@router.put(
    "/{message_id}/reactions/{emoji}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def add_reaction_endpoint(
    message_id: uuid.UUID,
    emoji: str,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        result = await add_reaction(db, current.user.id, message_id, emoji)
    except MessageNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    await _broadcast(
        db, result.conversation_id, message_id, current.user.id, emoji, "added"
    )


@router.delete(
    "/{message_id}/reactions/{emoji}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_reaction_endpoint(
    message_id: uuid.UUID,
    emoji: str,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        result = await remove_reaction(db, current.user.id, message_id, emoji)
    except MessageNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc

    await _broadcast(
        db, result.conversation_id, message_id, current.user.id, emoji, "removed"
    )


async def _broadcast(
    db: AsyncSession,
    conversation_id: uuid.UUID,
    message_id: uuid.UUID,
    user_id: uuid.UUID,
    emoji: str,
    action: str,
) -> None:
    devices = await list_recipient_devices(db, conversation_id)
    payload = WsOutReaction(
        conversation_id=conversation_id,
        message_id=message_id,
        user_id=user_id,
        emoji=emoji,
        action=action,  # type: ignore[arg-type]
    )
    for d in devices:
        await registry.send_to_device(d.device_id, payload)
