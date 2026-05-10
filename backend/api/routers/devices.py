import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import (
    DeviceMlsRegisterRequest,
    DeviceResponse,
    KeyPackageClaimResponse,
    KeyPackageUploadRequest,
    KeyPackageUploadResponse,
)
from src.auth.dependencies import CurrentSession, get_current_session
from src.db.session import get_session
from src.devices.device_service import (
    DeviceNotOwnedError,
    list_user_devices,
    revoke_device,
    update_mls_credential,
)
from src.devices.key_package_service import (
    KeyPackageAccessDeniedError,
    NoKeyPackageAvailableError,
    claim_key_package,
    count_unused_key_packages,
    upload_key_packages,
)

router = APIRouter(prefix="/devices", tags=["devices"])


@router.get("", response_model=list[DeviceResponse])
async def list_devices(
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> list[DeviceResponse]:
    devices = await list_user_devices(db, current.user.id)
    return [
        DeviceResponse(
            id=d.id,
            device_name=d.device_name,
            last_seen_at=d.last_seen_at,
            created_at=d.created_at,
            has_mls_credential=d.mls_credential is not None,
        )
        for d in devices
    ]


@router.delete("/{device_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_device(
    device_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        await revoke_device(db, current.user.id, device_id)
    except DeviceNotOwnedError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/me/mls-credential", status_code=status.HTTP_204_NO_CONTENT)
async def register_mls_credential(
    req: DeviceMlsRegisterRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    await update_mls_credential(db, current.device.id, req.mls_credential, req.mls_signature_key_pub)


@router.post("/me/key-packages", response_model=KeyPackageUploadResponse)
async def upload_my_key_packages(
    req: KeyPackageUploadRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> KeyPackageUploadResponse:
    accepted = await upload_key_packages(db, current.device.id, current.user.id, req.packages)
    unused_total = await count_unused_key_packages(db, current.device.id)
    return KeyPackageUploadResponse(accepted=accepted, unused_total=unused_total)


@router.get("/{device_id}/key-package", response_model=KeyPackageClaimResponse)
async def claim_one_key_package(
    device_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> KeyPackageClaimResponse:
    try:
        package = await claim_key_package(db, device_id, current.user.id)
    except KeyPackageAccessDeniedError as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except NoKeyPackageAvailableError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return KeyPackageClaimResponse(key_package=package)
