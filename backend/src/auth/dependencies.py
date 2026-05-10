import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt_service import InvalidTokenError, decode_token
from src.db.models import Device, User
from src.db.session import get_session
from src.security.token_denylist import is_revoked


@dataclass
class CurrentSession:
    user: User
    device: Device
    access_jti: str
    access_exp: int


async def get_current_session(
    authorization: Annotated[str | None, Header()] = None,
    db: AsyncSession = Depends(get_session),
) -> CurrentSession:
    token = _extract_bearer(authorization)
    try:
        claims = decode_token(token, expected_type="access")
    except InvalidTokenError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    if await is_revoked(claims.jti):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Token revoked")

    user = await db.get(User, uuid.UUID(claims.sub))
    device = await db.get(Device, uuid.UUID(claims.device_id))
    if user is None or device is None or device.user_id != user.id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="User or device not found")
    return CurrentSession(user=user, device=device, access_jti=claims.jti, access_exp=claims.exp)


def _extract_bearer(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token")
    return authorization.split(" ", 1)[1].strip()
