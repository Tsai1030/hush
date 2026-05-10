import uuid
from datetime import timedelta
from typing import Literal

from jose import JWTError, jwt
from pydantic import BaseModel

from src.config import settings
from utils.ids import new_id
from utils.time import utcnow

ALGORITHM = "HS256"
TokenType = Literal["access", "refresh"]


class TokenClaims(BaseModel):
    sub: str
    device_id: str
    type: TokenType
    jti: str
    exp: int
    iat: int


class InvalidTokenError(Exception):
    pass


def issue_access_token(user_id: uuid.UUID, device_id: uuid.UUID) -> str:
    return _encode(user_id, device_id, "access", settings.access_token_ttl_seconds, jti=new_id())


def issue_refresh_token(user_id: uuid.UUID, device_id: uuid.UUID, jti: uuid.UUID) -> str:
    return _encode(user_id, device_id, "refresh", settings.refresh_token_ttl_seconds, jti=jti)


def decode_token(token: str, expected_type: TokenType) -> TokenClaims:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[ALGORITHM])
    except JWTError as exc:
        raise InvalidTokenError(f"Token decode failed: {exc}") from exc

    claims = TokenClaims(**payload)
    if claims.type != expected_type:
        raise InvalidTokenError(f"Expected token type {expected_type}, got {claims.type}")
    return claims


def _encode(
    user_id: uuid.UUID, device_id: uuid.UUID, token_type: TokenType, ttl_seconds: int, jti: uuid.UUID
) -> str:
    now = utcnow()
    payload = {
        "sub": str(user_id),
        "device_id": str(device_id),
        "type": token_type,
        "jti": str(jti),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl_seconds)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGORITHM)
