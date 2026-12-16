"""Loads the chat's model after the server starts (docker-entrypoint.sh runs it in the background).

The server is switched off every night, and Ollama loads a model only when asked. Without this
the first message of the day waits for the load and for the model to read the instructions
(~90 s); after it Ollama keeps both in memory. One food phrase reads the two prompts that
logging food needs: the action and the foods.
"""

import logging
import sys
import time

from app.modules.ai.act import decide
from app.modules.ai.errors import AiUnavailable
from app.modules.ai.llm import LlmClient, get_llm_client

log = logging.getLogger(__name__)

PHRASE = "банан"


def warm(llm: LlmClient, attempts: int = 20, pause_s: float = 15.0) -> bool:
    """Try until the model answers: Ollama may start later than the API."""
    for attempt in range(attempts):
        if attempt:
            time.sleep(pause_s)
        start = time.monotonic()
        try:
            decide(llm, PHRASE)
        except AiUnavailable:
            continue
        log.info("Chat model is warm (%.0f s)", time.monotonic() - start)
        return True
    log.warning("Chat model did not answer, the first message will be slow")
    return False


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    sys.exit(0 if warm(get_llm_client()) else 1)
