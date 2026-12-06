"""Speech to text with Whisper, served by speaches (OpenAI-compatible API) next to the API.

The prompt lists meal words and my food names: in the benchmark it turned «вівсенка»,
«яблоко», «на перекосі» into «вівсянка», «яблуко», «на перекус».
"""

import logging
from functools import lru_cache

import httpx

from app.core.config import Settings, get_settings
from app.modules.ai.errors import AiUnavailable
from app.modules.ai.version import prompt_version

log = logging.getLogger(__name__)

BASE_PROMPT = (
    "Сніданок, обід, вечеря, перекус. Снідала, обідав, вечеряла. "
    "Грам, мілілітр, склянка, тарілка, ложка, шматок, скибка, пів, півтора. "
)


class SttClient:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None):
        self._settings = settings
        self._http = httpx.Client(timeout=settings.stt_timeout_s, transport=transport)

    def version(self) -> str:
        """The fixed part of the prompt; the food names in it change with the base."""
        return prompt_version(self._settings.stt_model, BASE_PROMPT)

    def transcribe(
        self, audio: bytes, filename: str, content_type: str, my_foods: list[str]
    ) -> str:
        prompt = BASE_PROMPT + (f" {', '.join(my_foods)}." if my_foods else "")
        try:
            resp = self._http.post(
                f"{self._settings.whisper_url}/v1/audio/transcriptions",
                files={"file": (filename, audio, content_type)},
                data={
                    "model": self._settings.stt_model,
                    "language": "uk",
                    "prompt": prompt[:800],  # Whisper reads at most ~224 tokens of prompt
                    "response_format": "json",
                },
            )
        except httpx.HTTPError as exc:
            log.warning("Whisper request failed: %s", exc)
            raise AiUnavailable(str(exc)) from exc
        if resp.status_code != 200:
            log.warning("Whisper returned HTTP %s: %s", resp.status_code, resp.text[:200])
            raise AiUnavailable(f"HTTP {resp.status_code}")
        try:
            text = resp.json()["text"]
        except (ValueError, KeyError, TypeError) as exc:
            raise AiUnavailable("bad answer from Whisper") from exc
        return " ".join(str(text).split())


@lru_cache
def get_stt_client() -> SttClient:
    return SttClient(get_settings())
