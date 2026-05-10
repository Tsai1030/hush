import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import RecoveryBackup, User


class RecoveryNotConfiguredError(Exception):
    pass


@dataclass
class RecoveryPayload:
    kdf_salt: bytes
    kdf_params: dict
    verifier: bytes
    encrypted_blob: bytes | None
    version: int


async def setup_recovery(
    session: AsyncSession,
    user_id: uuid.UUID,
    kdf_salt: bytes,
    kdf_params: dict,
    verifier: bytes,
) -> None:
    backup = await session.get(RecoveryBackup, user_id)
    if backup is None:
        backup = RecoveryBackup(
            user_id=user_id,
            kdf_salt=kdf_salt,
            kdf_params=kdf_params,
            verifier=verifier,
        )
        session.add(backup)
    else:
        backup.kdf_salt = kdf_salt
        backup.kdf_params = kdf_params
        backup.verifier = verifier

    user = await session.get(User, user_id)
    if user is not None:
        user.recovery_setup_complete = True

    await session.commit()


async def update_backup_blob(
    session: AsyncSession,
    user_id: uuid.UUID,
    encrypted_blob: bytes,
) -> None:
    backup = await session.get(RecoveryBackup, user_id)
    if backup is None:
        raise RecoveryNotConfiguredError(
            f"Recovery not configured for user {user_id}; run setup first"
        )
    backup.encrypted_blob = encrypted_blob
    await session.commit()


async def get_recovery_payload(session: AsyncSession, user_id: uuid.UUID) -> RecoveryPayload:
    backup = await session.scalar(select(RecoveryBackup).where(RecoveryBackup.user_id == user_id))
    if backup is None:
        raise RecoveryNotConfiguredError(f"Recovery not configured for user {user_id}")
    return RecoveryPayload(
        kdf_salt=backup.kdf_salt,
        kdf_params=backup.kdf_params,
        verifier=backup.verifier,
        encrypted_blob=backup.encrypted_blob,
        version=backup.version,
    )
