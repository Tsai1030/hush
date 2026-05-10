import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from src.conversations.conversation_service import ConversationNotAccessibleError, assert_member
from src.db.models import MediaObject
from src.media.storage_client import presigned_get_url, presigned_put_url
from utils.ids import new_id
from utils.time import utcnow


MAX_ENCRYPTED_SIZE_BYTES = 32 * 1024 * 1024  # 32 MiB


class MediaTooLargeError(Exception):
    pass


class MediaNotFoundError(Exception):
    pass


class MediaAccessDeniedError(Exception):
    pass


@dataclass
class UploadTicket:
    object_id: uuid.UUID
    storage_key: str
    upload_url: str
    expires_at: datetime


@dataclass
class DownloadTicket:
    object_id: uuid.UUID
    download_url: str
    mime: str
    encrypted_size: int
    expires_at: datetime


def _build_storage_key(object_id: uuid.UUID) -> str:
    now = utcnow()
    return f"media/{now:%Y/%m/%d}/{object_id}.bin"


async def create_upload(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    mime: str,
    encrypted_size: int,
) -> UploadTicket:
    if encrypted_size > MAX_ENCRYPTED_SIZE_BYTES:
        raise MediaTooLargeError(f"Encrypted size {encrypted_size} exceeds limit {MAX_ENCRYPTED_SIZE_BYTES}")

    await assert_member(session, conversation_id, owner_user_id)

    object_id = new_id()
    storage_key = _build_storage_key(object_id)
    media = MediaObject(
        id=object_id,
        owner_user_id=owner_user_id,
        conversation_id=conversation_id,
        storage_key=storage_key,
        mime=mime,
        encrypted_size=encrypted_size,
    )
    session.add(media)
    await session.commit()

    expires_in = 600
    upload_url = presigned_put_url(storage_key, mime, expires_in=expires_in)
    return UploadTicket(
        object_id=object_id,
        storage_key=storage_key,
        upload_url=upload_url,
        expires_at=utcnow() + timedelta(seconds=expires_in),
    )


async def finalize_upload(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
    object_id: uuid.UUID,
) -> None:
    media = await session.get(MediaObject, object_id)
    if media is None or media.owner_user_id != owner_user_id:
        raise MediaNotFoundError(f"Media object {object_id} not found")
    media.finalized_at = utcnow()
    await session.commit()


async def get_download(
    session: AsyncSession,
    object_id: uuid.UUID,
    requester_user_id: uuid.UUID,
) -> DownloadTicket:
    media = await session.get(MediaObject, object_id)
    if media is None:
        raise MediaNotFoundError(f"Media object {object_id} not found")

    if media.owner_user_id != requester_user_id:
        if media.conversation_id is None:
            raise MediaAccessDeniedError(f"Media object {object_id} not accessible")
        try:
            await assert_member(session, media.conversation_id, requester_user_id)
        except ConversationNotAccessibleError as exc:
            raise MediaAccessDeniedError(f"Media object {object_id} not accessible") from exc

    expires_in = 600
    download_url = presigned_get_url(media.storage_key, expires_in=expires_in)
    return DownloadTicket(
        object_id=media.id,
        download_url=download_url,
        mime=media.mime,
        encrypted_size=media.encrypted_size,
        expires_at=utcnow() + timedelta(seconds=expires_in),
    )
