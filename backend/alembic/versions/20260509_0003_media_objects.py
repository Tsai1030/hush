"""media_objects table for encrypted blob storage

Revision ID: 0003_media_objects
Revises: 0002_conversations_messages
Create Date: 2026-05-09

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_media_objects"
down_revision: Union[str, None] = "0002_conversations_messages"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "media_objects",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "owner_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("storage_key", sa.String(255), nullable=False, unique=True),
        sa.Column("mime", sa.String(127), nullable=False),
        sa.Column("encrypted_size", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finalized_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_media_objects_owner", "media_objects", ["owner_user_id"])


def downgrade() -> None:
    op.drop_index("ix_media_objects_owner", table_name="media_objects")
    op.drop_table("media_objects")
