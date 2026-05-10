import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from model import AddContactRequest, ContactView, UserResponse
from src.auth.dependencies import CurrentSession, get_current_session
from src.contacts.contact_service import (
    ContactNotFoundError,
    SelfContactError,
    UserNotFoundError,
    add_by_email,
    add_by_user_id,
    list_for_user,
    remove,
)
from src.db.session import get_session

router = APIRouter(prefix="/contacts", tags=["contacts"])


@router.post("", response_model=ContactView, status_code=status.HTTP_201_CREATED)
async def add_contact(
    req: AddContactRequest,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> ContactView:
    if not req.email and not req.user_id:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Either email or user_id must be provided",
        )

    try:
        if req.email:
            record = await add_by_email(db, current.user.id, req.email, req.alias)
        else:
            assert req.user_id is not None
            record = await add_by_user_id(db, current.user.id, req.user_id, req.alias)
    except UserNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except SelfContactError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    return ContactView(
        user=UserResponse.model_validate(record.user),
        alias=record.alias,
        added_at=record.added_at,
    )


@router.get("", response_model=list[ContactView])
async def list_contacts(
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> list[ContactView]:
    records = await list_for_user(db, current.user.id)
    return [
        ContactView(
            user=UserResponse.model_validate(r.user),
            alias=r.alias,
            added_at=r.added_at,
        )
        for r in records
    ]


@router.delete("/{contact_user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_contact(
    contact_user_id: uuid.UUID,
    current: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_session),
) -> None:
    try:
        await remove(db, current.user.id, contact_user_id)
    except ContactNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
