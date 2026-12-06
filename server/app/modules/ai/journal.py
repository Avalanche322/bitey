"""What went to the models and what came back (docs/adr/0008-local-llm-and-whisper.md)."""

import time
import uuid
from datetime import timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.modules.ai.models import AiRequest


def remember(
    session: Session,
    user_id: uuid.UUID,
    kind: str,
    said: str,
    started: float,
    output: str | None = None,
    error: str | None = None,
    prompt: str | None = None,
) -> None:
    """Keeps a request (`started` is from time.monotonic()), so a misread phrase or a wrong
    web find can be looked into with `just ai-log`. `prompt` is the version of the prompt that
    answered (app/modules/ai/version.py). Rows older than AI_LOG_DAYS go."""
    ms = round((time.monotonic() - started) * 1000)
    row = AiRequest(
        user_id=user_id, kind=kind, input=said, output=output, error=error, ms=ms, prompt=prompt
    )
    session.add(row)
    old = utcnow() - timedelta(days=get_settings().ai_log_days)
    session.execute(delete(AiRequest).where(AiRequest.created_at < old))
    session.commit()
