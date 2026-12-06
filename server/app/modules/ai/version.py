"""Which prompt answered: the model and a short hash of what it was told.

Stored with every request in ai_requests and with every benchmark run (tools/bench.py), so a
misread phrase and a score can be tied to the exact prompt, and two prompts compared.
"""

import hashlib
import json
from typing import Any


def prompt_version(model: str, *parts: Any) -> str:
    """«qwen3:4b@1a2b3c4d»: the same model, system prompt and schema give the same version."""
    text = "\n".join(p if isinstance(p, str) else json.dumps(p, sort_keys=True) for p in parts)
    return f"{model}@{hashlib.sha256(text.encode()).hexdigest()[:8]}"
