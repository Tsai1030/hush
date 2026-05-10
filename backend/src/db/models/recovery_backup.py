import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from src.db.models import Base
from utils.time import utcnow


class RecoveryBackup(Base):
    __tablename__ = "recovery_backups"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    kdf_salt: Mapped[bytes] = mapped_column(nullable=False)
    kdf_params: Mapped[dict] = mapped_column(JSONB, nullable=False)
    verifier: Mapped[bytes] = mapped_column(nullable=False)
    encrypted_blob: Mapped[bytes | None] = mapped_column(nullable=True)
    version: Mapped[int] = mapped_column(default=1, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
