import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Device


class DeviceNotOwnedError(Exception):
    pass


async def list_user_devices(session: AsyncSession, user_id: uuid.UUID) -> list[Device]:
    result = await session.scalars(
        select(Device).where(Device.user_id == user_id).order_by(Device.last_seen_at.desc())
    )
    return list(result)


async def revoke_device(session: AsyncSession, user_id: uuid.UUID, device_id: uuid.UUID) -> None:
    device = await session.get(Device, device_id)
    if device is None or device.user_id != user_id:
        raise DeviceNotOwnedError(f"Device {device_id} not owned by user {user_id}")
    await session.delete(device)
    await session.commit()


async def update_mls_credential(
    session: AsyncSession,
    device_id: uuid.UUID,
    credential: bytes,
    signature_key_pub: bytes,
) -> None:
    device = await session.get(Device, device_id)
    if device is None:
        raise DeviceNotOwnedError(f"Device {device_id} not found")
    device.mls_credential = credential
    device.mls_signature_key_pub = signature_key_pub
    await session.commit()
