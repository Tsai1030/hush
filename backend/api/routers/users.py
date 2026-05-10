import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import UserResponse, UserSearchResponse, UserUpdateRequest
from src.auth.dependencies import CurrentSession, get_current_session
from src.db.models import User
from src.db.session import get_session
from src.security.rate_limit import rate_limit_per_user
from src.users.user_search_service import find_by_email

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserResponse)
async def get_me(current: CurrentSession = Depends(get_current_session)) -> UserResponse:
    return UserResponse.model_validate(current.user)


@router.patch("/me", response_model=UserResponse)
async def update_me(
    req: UserUpdateRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> UserResponse:
    if req.display_name is not None:
        current.user.display_name = req.display_name
    if req.avatar_url is not None:
        current.user.avatar_url = req.avatar_url
    await db.commit()
    await db.refresh(current.user)
    return UserResponse.model_validate(current.user)


@router.get(
    "/search",
    response_model=UserSearchResponse,
    dependencies=[Depends(rate_limit_per_user("user_search", limit=20, window_seconds=60))],
)
async def search_user(
    email: str = Query(..., min_length=3, max_length=255),
    _current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> UserSearchResponse:
    user = await find_by_email(db, email)
    if user is None:
        return UserSearchResponse(found=False, user=None)
    return UserSearchResponse(found=True, user=UserResponse.model_validate(user))


@router.get("/{user_id}", response_model=UserResponse)
async def get_user_by_id(
    user_id: uuid.UUID,
    _current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> UserResponse:
    user = await db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"User {user_id} not found")
    return UserResponse.model_validate(user)
