"""Open Food Facts rules shared with the app: contracts/off/rules.json (docs/adr/0012).

The file sits at the repo root in a checkout and at /srv/contracts in the image, so it is
looked up in the folders above this one.
"""

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

_RELATIVE = Path("contracts") / "off"


@lru_cache
def contracts_dir() -> Path:
    for folder in Path(__file__).resolve().parents:
        if (folder / _RELATIVE / "rules.json").is_file():
            return folder / _RELATIVE
    raise FileNotFoundError(f"{_RELATIVE / 'rules.json'} not found above {__file__}")


@lru_cache
def rules() -> dict[str, Any]:
    return json.loads((contracts_dir() / "rules.json").read_text(encoding="utf-8"))


RULES = rules()
