import json
import time
import uuid
from datetime import timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.db import utcnow
from app.core.deps import SessionDep
from app.modules.ai.errors import AiUnavailable
from app.modules.ai.hints import my_food_names
from app.modules.ai.llm import LlmClient, get_llm_client
from app.modules.ai.models import AiRequest
from app.modules.ai.schemas import ParseRequest, ParseResponse, TranscribeResponse
from app.modules.ai.stt import SttClient, get_stt_client
from app.modules.auth.deps import CurrentUser

router = APIRouter(tags=["ai"])

LlmDep = Annotated[LlmClient, Depends(get_llm_client)]
SttDep = Annotated[SttClient, Depends(get_stt_client)]

MAX_AUDIO_BYTES = 5 * 1024 * 1024  # ~5 min of AAC; a food phrase takes seconds


def _remember(
    session: Session,
    user_id: uuid.UUID,
    kind: str,
    said: str,
    started: float,
    output: str | None = None,
    error: str | None = None,
) -> None:
    """Keeps what went in and out (docs/adr/0008), so a misread phrase can be looked into."""
    ms = round((time.monotonic() - started) * 1000)
    row = AiRequest(user_id=user_id, kind=kind, input=said, output=output, error=error, ms=ms)
    session.add(row)
    old = utcnow() - timedelta(days=get_settings().ai_log_days)
    session.execute(delete(AiRequest).where(AiRequest.created_at < old))
    session.commit()


def _unavailable(exc: AiUnavailable) -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Model unavailable: {exc}")


@router.post("/parse", response_model=ParseResponse)
def parse(body: ParseRequest, session: SessionDep, user: CurrentUser, llm: LlmDep) -> Any:
    """Split a phrase into foods, amounts and units. 503 if the model is down or too slow."""
    started = time.monotonic()
    try:
        items = llm.parse(body.text)
    except AiUnavailable as exc:
        _remember(session, user.id, "parse", body.text, started, error=str(exc))
        raise _unavailable(exc) from exc
    answer = json.dumps([i.model_dump(exclude_none=True) for i in items], ensure_ascii=False)
    _remember(session, user.id, "parse", body.text, started, output=answer)
    return {"items": items}


@router.post("/transcribe", response_model=TranscribeResponse)
def transcribe(audio: UploadFile, session: SessionDep, user: CurrentUser, stt: SttDep) -> Any:
    """Speech (m4a/wav/…) to text, in Ukrainian."""
    data = audio.file.read(MAX_AUDIO_BYTES + 1)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Empty recording")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Recording is too long")
    names = my_food_names(session, user.id, get_settings().ai_hint_names)
    session.rollback()  # don't hold a database connection while Whisper listens
    said = f"{len(data) // 1024} KB {audio.content_type or ''}".strip()
    started = time.monotonic()
    try:
        text = stt.transcribe(
            data, audio.filename or "audio.m4a", audio.content_type or "audio/m4a", names
        )
    except AiUnavailable as exc:
        _remember(session, user.id, "transcribe", said, started, error=str(exc))
        raise _unavailable(exc) from exc
    _remember(session, user.id, "transcribe", said, started, output=text)
    return {"text": text}
