import json
import time
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Form, HTTPException, UploadFile, status

from app.core.config import get_settings
from app.core.deps import SessionDep
from app.modules.ai import act
from app.modules.ai.errors import AiUnavailable
from app.modules.ai.hints import food_names
from app.modules.ai.journal import remember as _remember
from app.modules.ai.llm import LlmClient, get_llm_client
from app.modules.ai.schemas import (
    ActRequest,
    ActResponse,
    ParseRequest,
    ParseResponse,
    TranscribeResponse,
)
from app.modules.ai.stt import SpeechLanguage, SttClient, get_stt_client
from app.modules.auth.deps import CurrentUser

router = APIRouter(tags=["ai"])

LlmDep = Annotated[LlmClient, Depends(get_llm_client)]
SttDep = Annotated[SttClient, Depends(get_stt_client)]

MAX_AUDIO_BYTES = 5 * 1024 * 1024  # ~5 min of AAC; a food phrase takes seconds


def _unavailable(exc: AiUnavailable) -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Model unavailable: {exc}")


@router.post("/parse", response_model=ParseResponse)
def parse(body: ParseRequest, session: SessionDep, user: CurrentUser, llm: LlmDep) -> Any:
    """Split a phrase into foods, amounts and units. 503 if the model is down or too slow."""
    started, prompt = time.monotonic(), llm.version()
    try:
        items = llm.parse(body.text)
    except AiUnavailable as exc:
        _remember(session, user.id, "parse", body.text, started, error=str(exc), prompt=prompt)
        raise _unavailable(exc) from exc
    answer = json.dumps([i.model_dump(exclude_none=True) for i in items], ensure_ascii=False)
    _remember(session, user.id, "parse", body.text, started, output=answer, prompt=prompt)
    return {"items": items}


@router.post("/act", response_model=ActResponse)
def act_on(body: ActRequest, session: SessionDep, user: CurrentUser, llm: LlmDep) -> Any:
    """What a chat message asks for: log food, change or remove a logged entry (named in
    `target`, one of `entries`), create a product or a dish. 503 if the model is down or too
    slow."""
    started, prompt = time.monotonic(), act.version(llm)
    try:
        decision = act.decide(llm, body.text, body.entries)
    except AiUnavailable as exc:
        _remember(session, user.id, "act", body.text, started, error=str(exc), prompt=prompt)
        raise _unavailable(exc) from exc
    answer = decision.model_dump_json(exclude_none=True)
    _remember(session, user.id, "act", body.text, started, output=answer, prompt=prompt)
    return decision.model_dump()


@router.post("/transcribe", response_model=TranscribeResponse)
def transcribe(
    audio: UploadFile,
    session: SessionDep,
    user: CurrentUser,
    stt: SttDep,
    language: Annotated[SpeechLanguage, Form()] = "uk",
) -> Any:
    """Speech (m4a/wav/…) to text in the app's language (Ukrainian unless told otherwise)."""
    data = audio.file.read(MAX_AUDIO_BYTES + 1)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Empty recording")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Recording is too long")
    names = food_names(session, get_settings().ai_hint_names)
    session.rollback()  # don't hold a database connection while Whisper listens
    said = f"{len(data) // 1024} KB {audio.content_type or ''}".strip()
    started = time.monotonic()
    try:
        text = stt.transcribe(
            data,
            audio.filename or "audio.m4a",
            audio.content_type or "audio/m4a",
            names,
            language,
        )
    except AiUnavailable as exc:
        _remember(
            session,
            user.id,
            "transcribe",
            said,
            started,
            error=str(exc),
            prompt=stt.version(language),
        )
        raise _unavailable(exc) from exc
    _remember(
        session, user.id, "transcribe", said, started, output=text, prompt=stt.version(language)
    )
    return {"text": text}
