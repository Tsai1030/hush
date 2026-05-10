"""add conversation_id to media_objects + relax sender_device cascade

Revision ID: 0008_media_conversation_id
Revises: 0007_push_subscriptions
Create Date: 2026-05-10

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_media_conversation_id"
down_revision: Union[str, None] = "0007_push_subscriptions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "media_objects",
        sa.Column("conversation_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_media_objects_conversation_id",
        "media_objects",
        "conversations",
        ["conversation_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index(
        "ix_media_objects_conversation_id",
        "media_objects",
        ["conversation_id"],
    )

    op.drop_constraint("messages_sender_device_id_fkey", "messages", type_="foreignkey")
    op.alter_column("messages", "sender_device_id", existing_type=postgresql.UUID(as_uuid=True), nullable=True)
    op.create_foreign_key(
        "messages_sender_device_id_fkey",
        "messages",
        "devices",
        ["sender_device_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint("messages_sender_device_id_fkey", "messages", type_="foreignkey")
    op.alter_column("messages", "sender_device_id", existing_type=postgresql.UUID(as_uuid=True), nullable=False)
    op.create_foreign_key(
        "messages_sender_device_id_fkey",
        "messages",
        "devices",
        ["sender_device_id"],
        ["id"],
        ondelete="CASCADE",
    )

    op.drop_index("ix_media_objects_conversation_id", table_name="media_objects")
    op.drop_constraint("fk_media_objects_conversation_id", "media_objects", type_="foreignkey")
    op.drop_column("media_objects", "conversation_id")
