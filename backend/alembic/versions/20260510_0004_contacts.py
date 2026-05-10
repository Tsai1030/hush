"""contacts table for friend list

Revision ID: 0004_contacts
Revises: 0003_media_objects
Create Date: 2026-05-10

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004_contacts"
down_revision: Union[str, None] = "0003_media_objects"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "contacts",
        sa.Column(
            "owner_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "contact_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("alias", sa.String(64), nullable=True),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "owner_user_id <> contact_user_id", name="contacts_no_self"
        ),
    )
    op.create_index("ix_contacts_owner", "contacts", ["owner_user_id"])


def downgrade() -> None:
    op.drop_index("ix_contacts_owner", table_name="contacts")
    op.drop_table("contacts")
