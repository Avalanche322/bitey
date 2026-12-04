from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, UploadFile, status

from app.ai import AiUnavailable
from app.ai.hints import my_food_names
from app.ai.llm import LlmClient, get_llm_client
from app.ai.stt import SttClient, get_stt_client
from app.api.deps import CurrentUser, SessionDep
from app.config import get_settings
from app.schemas import ParseRequest, ParseResponse, TranscribeResponse

router = APIRouter(tags=["ai"])

LlmDep = Annotated[LlmClient, Depends(get_llm_client)]
SttDep = Annotated[SttClient, Depends(get_stt_client)]

MAX_AUDIO_BYTES = 5 * 1024 * 1024  # ~5 min of AAC; a food phrase takes seconds


def _unavailable(exc: AiUnavailable) -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Model unavailable: {exc}")


@router.post("/parse", response_model=ParseResponse)
def parse(body: ParseRequest, user: CurrentUser, llm: LlmDep) -> Any:
    """Split a phrase into foods, amounts and units. 503 → the app parses it itself."""
    try:
        return {"items": llm.parse(body.text)}
    except AiUnavailable as exc:
        raise _unavailable(exc) from exc


@router.post("/transcribe", response_model=TranscribeResponse)
def transcribe(audio: UploadFile, session: SessionDep, user: CurrentUser, stt: SttDep) -> Any:
    """Speech (m4a/wav/…) to text, in Ukrainian."""
    data = audio.file.read(MAX_AUDIO_BYTES + 1)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Empty recording")
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Recording is too long")
    names = my_food_names(session, user.id, get_settings().ai_hint_names)
    try:
        text = stt.transcribe(
            data, audio.filename or "audio.m4a", audio.content_type or "audio/m4a", names
        )
    except AiUnavailable as exc:
        raise _unavailable(exc) from exc
    return {"text": text}
