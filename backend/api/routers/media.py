import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import (
    CreateUploadRequest,
    DownloadTicketResponse,
    FinalizeUploadRequest,
    UploadTicketResponse,
)
from src.auth.dependencies import CurrentSession, get_current_session
from src.db.session import get_session
from src.conversations.conversation_service import ConversationNotAccessibleError
from src.media.media_service import (
    MediaAccessDeniedError,
    MediaNotFoundError,
    MediaTooLargeError,
    create_upload,
    finalize_upload,
    get_download,
)

router = APIRouter(prefix="/media", tags=["media"])


@router.post("/upload-url", response_model=UploadTicketResponse)
async def request_upload_url(
    req: CreateUploadRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> UploadTicketResponse:
    try:
        ticket = await create_upload(
            db,
            current.user.id,
            conversation_id=req.conversation_id,
            mime=req.mime,
            encrypted_size=req.encrypted_size,
        )
    except MediaTooLargeError as exc:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)) from exc
    except ConversationNotAccessibleError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return UploadTicketResponse(
        object_id=ticket.object_id,
        storage_key=ticket.storage_key,
        upload_url=ticket.upload_url,
        expires_at=ticket.expires_at,
    )


@router.post("/finalize", status_code=status.HTTP_204_NO_CONTENT)
async def finalize_upload_endpoint(
    req: FinalizeUploadRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        await finalize_upload(db, current.user.id, req.object_id)
    except MediaNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/{object_id}/download-url", response_model=DownloadTicketResponse)
async def request_download_url(
    object_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> DownloadTicketResponse:
    try:
        ticket = await get_download(db, object_id, current.user.id)
    except MediaNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except MediaAccessDeniedError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    return DownloadTicketResponse(
        object_id=ticket.object_id,
        download_url=ticket.download_url,
        mime=ticket.mime,
        encrypted_size=ticket.encrypted_size,
        expires_at=ticket.expires_at,
    )
