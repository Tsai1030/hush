import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.db.models import Contact, User
from src.users.user_search_service import find_by_email
from utils.time import utcnow


class ContactNotFoundError(Exception):
    pass


class SelfContactError(Exception):
    pass


class UserNotFoundError(Exception):
    pass


@dataclass
class ContactRecord:
    user: User
    alias: str | None
    added_at: datetime


async def add_by_email(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
    email: str,
    alias: str | None = None,
) -> ContactRecord:
    target = await find_by_email(session, email)
    if target is None:
        raise UserNotFoundError(f"User {email} not found")
    return await _add_user(session, owner_user_id, target, alias)


async def add_by_user_id(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
    target_user_id: uuid.UUID,
    alias: str | None = None,
) -> ContactRecord:
    target = await session.get(User, target_user_id)
    if target is None:
        raise UserNotFoundError(f"User {target_user_id} not found")
    return await _add_user(session, owner_user_id, target, alias)


async def _add_user(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
    target: User,
    alias: str | None,
) -> ContactRecord:
    if target.id == owner_user_id:
        raise SelfContactError("Cannot add yourself as a contact")

    existing = await session.scalar(
        select(Contact).where(
            and_(
                Contact.owner_user_id == owner_user_id,
                Contact.contact_user_id == target.id,
            )
        )
    )
    if existing is not None:
        if alias is not None:
            existing.alias = alias
            await session.commit()
        return ContactRecord(user=target, alias=existing.alias, added_at=existing.added_at)

    contact = Contact(
        owner_user_id=owner_user_id,
        contact_user_id=target.id,
        alias=alias,
        added_at=utcnow(),
    )
    session.add(contact)
    await session.commit()
    return ContactRecord(user=target, alias=contact.alias, added_at=contact.added_at)


async def list_for_user(
    session: AsyncSession, owner_user_id: uuid.UUID
) -> list[ContactRecord]:
    rows = await session.execute(
        select(Contact, User)
        .join(User, User.id == Contact.contact_user_id)
        .where(Contact.owner_user_id == owner_user_id)
        .order_by(Contact.added_at.asc())
    )
    return [
        ContactRecord(user=user, alias=contact.alias, added_at=contact.added_at)
        for contact, user in rows.all()
    ]


async def remove(
    session: AsyncSession,
    owner_user_id: uuid.UUID,
    contact_user_id: uuid.UUID,
) -> None:
    existing = await session.scalar(
        select(Contact).where(
            and_(
                Contact.owner_user_id == owner_user_id,
                Contact.contact_user_id == contact_user_id,
            )
        )
    )
    if existing is None:
        raise ContactNotFoundError(f"Contact {contact_user_id} not found")
    await session.delete(existing)
    await session.commit()
