"""messages.reply_to_message_id for quote replies

Revision ID: 0005_message_reply
Revises: 0004_contacts
Create Date: 2026-05-10

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005_message_reply"
down_revision: Union[str, None] = "0004_contacts"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "messages",
        sa.Column("reply_to_message_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_foreign_key(
        "messages_reply_to_fk",
        "messages",
        "messages",
        ["reply_to_message_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_messages_reply_to", "messages", ["reply_to_message_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_messages_reply_to", table_name="messages")
    op.drop_constraint("messages_reply_to_fk", "messages", type_="foreignkey")
    op.drop_column("messages", "reply_to_message_id")
