import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import CallTokenResponse
from src.auth.dependencies import CurrentSession, get_current_session
from src.calls.token_service import build_call_token
from src.conversations.conversation_service import (
    ConversationNotAccessibleError,
    assert_member,
)
from src.db.session import get_session

router = APIRouter(prefix="/calls", tags=["calls"])


@router.post("/{conversation_id}/token", response_model=CallTokenResponse)
async def issue_call_token(
    conversation_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> CallTokenResponse:
    try:
        await assert_member(db, conversation_id, current.user.id)
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    call = build_call_token(
        user_id=current.user.id,
        conversation_id=conversation_id,
        display_name=current.user.display_name,
    )
    return CallTokenResponse(
        url=call.url,
        token=call.token,
        room_name=call.room_name,
        identity=call.identity,
    )
