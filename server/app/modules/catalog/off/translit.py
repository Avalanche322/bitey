"""Ukrainian → Latin transliteration for searching Open Food Facts.

Imported products are named in Latin letters there («Buldak», «Gouda»), so a Cyrillic query
(«бульдак») finds nothing. Rules follow the official Ukrainian system (KMU 2010): є, ї, й, ю, я
spell Ye/Yi/Y/Yu/Ya at the start of a word and ie/i/i/iu/ia inside it; ь and apostrophes go.
"""

import re

from app.modules.catalog.off.rules import RULES

# The tables live in contracts/off/rules.json, shared with the app (docs/adr/0012).
_LATIN = RULES["latin"]
_INSIDE: dict[str, str] = _LATIN["inside"]
_WORD_START: dict[str, str] = _LATIN["word_start"]
_APOSTROPHES: str = _LATIN["apostrophes"]
_G: str = _LATIN["g_letter"]
_CYRILLIC = re.compile(_LATIN["cyrillic"], re.IGNORECASE)


def has_cyrillic(text: str) -> bool:
    return bool(_CYRILLIC.search(text))


def to_latin(text: str, h: str = "h") -> str:
    """«бульдак» → «buldak». `h="g"` spells г as g, as brands often do («гауда» → «gauda»)."""
    out: list[str] = []
    in_word = False
    for ch in text.lower():
        if ch in _INSIDE:
            if ch == _G:
                out.append(h)
            elif not in_word and ch in _WORD_START:
                out.append(_WORD_START[ch])
            else:
                out.append(_INSIDE[ch])
            in_word = in_word or ch not in _APOSTROPHES
        else:
            out.append(ch)
            in_word = ch.isalnum()
    return "".join(out)


def latin_variants(text: str) -> list[str]:
    """Latin spellings worth searching for a Cyrillic query, most likely first."""
    if not has_cyrillic(text):
        return []
    variants = [to_latin(text)]
    if _G in text.lower():
        variants.append(to_latin(text, h=_LATIN["g_as"]))
    return variants
