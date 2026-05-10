from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import (
    LoginRequest,
    RecoveryBlobUpdateRequest,
    RecoveryPayloadResponse,
    RecoverySetupRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
)
from src.auth.auth_service import (
    EmailAlreadyTakenError,
    InvalidCredentialsError,
    AuthSession,
    login_user,
    logout_device,
    refresh_session,
    register_user,
)
from src.auth.dependencies import CurrentSession, get_current_session
from src.auth.recovery_service import (
    RecoveryNotConfiguredError,
    get_recovery_payload,
    setup_recovery,
    update_backup_blob,
)
from src.config import settings
from src.db.session import get_session
from src.security.rate_limit import rate_limit_per_ip
from src.security.token_denylist import revoke as revoke_jti

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit_per_ip("auth_register", limit=30, window_seconds=60))],
)
async def register(req: RegisterRequest, db: AsyncSession = Depends(get_session)) -> TokenResponse:
    try:
        result = await register_user(
            db, req.email, req.password, req.display_name, req.device_name
        )
    except EmailAlreadyTakenError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return _build_token_response(result)


@router.post(
    "/login",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit_per_ip("auth_login", limit=30, window_seconds=60))],
)
async def login(req: LoginRequest, db: AsyncSession = Depends(get_session)) -> TokenResponse:
    try:
        result = await login_user(db, req.email, req.password, req.device_id, req.device_name)
    except InvalidCredentialsError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    return _build_token_response(result)


@router.post(
    "/refresh",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit_per_ip("auth_refresh", limit=60, window_seconds=60))],
)
async def refresh(req: RefreshRequest, db: AsyncSession = Depends(get_session)) -> TokenResponse:
    try:
        result = await refresh_session(db, req.refresh_token)
    except InvalidCredentialsError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    return _build_token_response(result)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    await logout_device(db, current.device.id)
    await revoke_jti(current.access_jti, current.access_exp)


@router.post("/recovery", status_code=status.HTTP_204_NO_CONTENT)
async def configure_recovery(
    req: RecoverySetupRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    await setup_recovery(db, current.user.id, req.kdf_salt, req.kdf_params, req.verifier)


@router.put("/recovery/blob", status_code=status.HTTP_204_NO_CONTENT)
async def upload_backup_blob(
    req: RecoveryBlobUpdateRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        await update_backup_blob(db, current.user.id, req.encrypted_blob)
    except RecoveryNotConfiguredError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/recovery", response_model=RecoveryPayloadResponse)
async def fetch_recovery(
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> RecoveryPayloadResponse:
    try:
        payload = await get_recovery_payload(db, current.user.id)
    except RecoveryNotConfiguredError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return RecoveryPayloadResponse(
        kdf_salt=payload.kdf_salt,
        kdf_params=payload.kdf_params,
        verifier=payload.verifier,
        encrypted_blob=payload.encrypted_blob,
        version=payload.version,
    )


def _build_token_response(result: AuthSession) -> TokenResponse:
    return TokenResponse(
        access_token=result.tokens.access_token,
        refresh_token=result.tokens.refresh_token,
        expires_in=settings.access_token_ttl_seconds,
        device_id=result.device.id,
        user_id=result.user.id,
        recovery_setup_complete=result.user.recovery_setup_complete,
    )
