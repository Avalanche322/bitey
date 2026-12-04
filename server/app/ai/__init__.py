"""Phrase parsing (Ollama LLM) and speech to text (Whisper), both self-hosted on the server.

See docs/adr/0008-local-llm-and-whisper.md. Every failure becomes `AiUnavailable`, so the
API answers 503 and the app falls back to its own deterministic parser.
"""


class AiUnavailable(Exception):
    """The LLM or the speech model could not answer (down, too slow, bad output)."""
