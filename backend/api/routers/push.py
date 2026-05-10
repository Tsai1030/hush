from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import (
    PushPublicKeyResponse,
    PushSubscribeRequest,
)
from src.auth.dependencies import CurrentSession, get_current_session
from src.config import settings
from src.db.session import get_session
from src.push.push_service import (
    PushSubscriptionInput,
    remove_subscription,
    upsert_subscription,
)

router = APIRouter(prefix="/push", tags=["push"])


@router.get("/public-key", response_model=PushPublicKeyResponse)
async def get_public_key() -> PushPublicKeyResponse:
    return PushPublicKeyResponse(public_key=settings.vapid_public_key)


@router.post("/subscribe", status_code=status.HTTP_204_NO_CONTENT)
async def subscribe(
    req: PushSubscribeRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    await upsert_subscription(
        db,
        current.device.id,
        PushSubscriptionInput(
            endpoint=req.endpoint, p256dh=req.p256dh, auth=req.auth
        ),
    )


@router.delete("/subscribe", status_code=status.HTTP_204_NO_CONTENT)
async def unsubscribe(
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    await remove_subscription(db, current.device.id)
