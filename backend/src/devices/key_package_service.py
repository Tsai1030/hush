import uuid

from sqlalchemy import and_, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Contact, ConversationMember, Device, KeyPackage


class NoKeyPackageAvailableError(Exception):
    pass


class DeviceNotOwnedError(Exception):
    pass


class KeyPackageAccessDeniedError(Exception):
    pass


async def upload_key_packages(
    session: AsyncSession, device_id: uuid.UUID, owner_user_id: uuid.UUID, packages: list[bytes]
) -> int:
    device = await session.get(Device, device_id)
    if device is None or device.user_id != owner_user_id:
        raise DeviceNotOwnedError(f"Device {device_id} not owned by user {owner_user_id}")

    for blob in packages:
        session.add(KeyPackage(device_id=device_id, key_package=blob))
    await session.commit()
    return len(packages)


async def claim_key_package(
    session: AsyncSession, device_id: uuid.UUID, requester_user_id: uuid.UUID
) -> bytes:
    device = await session.get(Device, device_id)
    if device is None:
        raise NoKeyPackageAvailableError(f"No KeyPackage available for device {device_id}")

    if device.user_id != requester_user_id:
        if not await _shares_relationship(session, requester_user_id, device.user_id):
            raise KeyPackageAccessDeniedError(f"Not authorized to claim KeyPackage for device {device_id}")

    package = await session.scalar(
        select(KeyPackage)
        .where(KeyPackage.device_id == device_id, KeyPackage.used.is_(False))
        .order_by(KeyPackage.created_at)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if package is None:
        raise NoKeyPackageAvailableError(f"No KeyPackage available for device {device_id}")

    await session.execute(update(KeyPackage).where(KeyPackage.id == package.id).values(used=True))
    await session.commit()
    return package.key_package


async def _shares_relationship(
    session: AsyncSession, requester_user_id: uuid.UUID, target_user_id: uuid.UUID
) -> bool:
    contact = await session.scalar(
        select(Contact.owner_user_id).where(
            and_(
                Contact.owner_user_id == requester_user_id,
                Contact.contact_user_id == target_user_id,
            )
        )
    )
    if contact is not None:
        return True

    requester_convs = select(ConversationMember.conversation_id).where(
        ConversationMember.user_id == requester_user_id
    )
    shared = await session.scalar(
        select(ConversationMember.conversation_id).where(
            and_(
                ConversationMember.user_id == target_user_id,
                ConversationMember.conversation_id.in_(requester_convs),
            )
        ).limit(1)
    )
    return shared is not None


async def count_unused_key_packages(session: AsyncSession, device_id: uuid.UUID) -> int:
    count = await session.scalar(
        select(func.count())
        .select_from(KeyPackage)
        .where(KeyPackage.device_id == device_id, KeyPackage.used.is_(False))
    )
    return int(count or 0)
