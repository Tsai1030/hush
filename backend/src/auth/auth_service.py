import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.jwt_service import (
    InvalidTokenError,
    decode_token,
    issue_access_token,
    issue_refresh_token,
)
from src.auth.password_service import dummy_verify, hash_password, verify_password
from src.db.models import Device, User
from utils.ids import new_id
from utils.time import utcnow


class AuthError(Exception):
    pass


class EmailAlreadyTakenError(AuthError):
    pass


class InvalidCredentialsError(AuthError):
    pass


class DeviceNotFoundError(AuthError):
    pass


@dataclass
class IssuedTokens:
    access_token: str
    refresh_token: str


@dataclass
class AuthSession:
    user: User
    device: Device
    tokens: IssuedTokens


async def register_user(
    session: AsyncSession,
    email: str,
    password: str,
    display_name: str,
    device_name: str,
) -> AuthSession:
    existing = await session.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise EmailAlreadyTakenError("Email already registered")

    user = User(email=email, password_hash=hash_password(password), display_name=display_name)
    session.add(user)
    await session.flush()

    device = await _create_device(session, user.id, device_name)
    tokens = _rotate_tokens(user.id, device)
    await session.commit()
    return AuthSession(user=user, device=device, tokens=tokens)


async def login_user(
    session: AsyncSession,
    email: str,
    password: str,
    device_id: uuid.UUID | None,
    device_name: str,
) -> AuthSession:
    user = await session.scalar(select(User).where(User.email == email))
    if user is None:
        dummy_verify()
        raise InvalidCredentialsError("Invalid email or password")
    if not verify_password(password, user.password_hash):
        raise InvalidCredentialsError("Invalid email or password")

    device = await _resolve_device(session, user.id, device_id, device_name)
    tokens = _rotate_tokens(user.id, device)
    device.last_seen_at = utcnow()
    await session.commit()
    return AuthSession(user=user, device=device, tokens=tokens)


async def refresh_session(session: AsyncSession, refresh_token: str) -> AuthSession:
    try:
        claims = decode_token(refresh_token, expected_type="refresh")
    except InvalidTokenError as exc:
        raise InvalidCredentialsError(str(exc)) from exc

    device = await session.get(Device, uuid.UUID(claims.device_id))
    if device is None or device.refresh_token_jti != uuid.UUID(claims.jti):
        raise InvalidCredentialsError("Refresh token revoked or rotated")

    user = await session.get(User, device.user_id)
    if user is None:
        raise InvalidCredentialsError("User not found for refresh token")

    tokens = _rotate_tokens(user.id, device)
    device.last_seen_at = utcnow()
    await session.commit()
    return AuthSession(user=user, device=device, tokens=tokens)


async def logout_device(session: AsyncSession, device_id: uuid.UUID) -> None:
    device = await session.get(Device, device_id)
    if device is None:
        raise DeviceNotFoundError(f"Device {device_id} not found")
    device.refresh_token_jti = None
    await session.commit()


async def _create_device(session: AsyncSession, user_id: uuid.UUID, device_name: str) -> Device:
    device = Device(user_id=user_id, device_name=device_name)
    session.add(device)
    await session.flush()
    return device


async def _resolve_device(
    session: AsyncSession,
    user_id: uuid.UUID,
    device_id: uuid.UUID | None,
    device_name: str,
) -> Device:
    if device_id is not None:
        device = await session.get(Device, device_id)
        if device is not None and device.user_id == user_id:
            return device
    return await _create_device(session, user_id, device_name)


def _rotate_tokens(user_id: uuid.UUID, device: Device) -> IssuedTokens:
    new_jti = new_id()
    device.refresh_token_jti = new_jti
    return IssuedTokens(
        access_token=issue_access_token(user_id, device.id),
        refresh_token=issue_refresh_token(user_id, device.id, new_jti),
    )
