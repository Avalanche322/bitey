"""Log of requests to the models (docs/adr/0008-local-llm-and-whisper.md)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, check_in, utcnow

# web: «Шукати в інтернеті» (docs/adr/0010-web-search.md), the query and what was found
AI_KINDS = ("parse", "transcribe", "web", "act")


class AiRequest(Base):
    """What was sent to the models and what came back, to see why a phrase was misread.

    Kept for AI_LOG_DAYS; not synced to the phone."""

    __tablename__ = "ai_requests"
    __table_args__ = (CheckConstraint(check_in("kind", AI_KINDS), name="kind"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[str] = mapped_column(Text)
    # parse: the phrase; transcribe: the recording's length and size
    input: Mapped[str] = mapped_column(Text)
    # parse: the items as JSON; transcribe: the text
    output: Mapped[str | None] = mapped_column(Text)
    error: Mapped[str | None] = mapped_column(Text)
    ms: Mapped[int] = mapped_column(Integer)
    # Which prompt answered: «qwen3:4b@1a2b3c4d» (app/modules/ai/version.py)
    prompt: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )
