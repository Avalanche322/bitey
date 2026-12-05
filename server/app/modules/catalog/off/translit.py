"""Ukrainian → Latin transliteration for searching Open Food Facts.

Imported products are named in Latin letters there («Buldak», «Gouda»), so a Cyrillic query
(«бульдак») finds nothing. Rules follow the official Ukrainian system (KMU 2010): є, ї, й, ю, я
spell Ye/Yi/Y/Yu/Ya at the start of a word and ie/i/i/iu/ia inside it; ь and apostrophes go.
"""

import re

_INSIDE = {
    "а": "a", "б": "b", "в": "v", "г": "h", "ґ": "g", "д": "d", "е": "e", "є": "ie", "ж": "zh",
    "з": "z", "и": "y", "і": "i", "ї": "i", "й": "i", "к": "k", "л": "l", "м": "m", "н": "n",
    "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "kh", "ц": "ts",
    "ч": "ch", "ш": "sh", "щ": "shch", "ь": "", "ю": "iu", "я": "ia", "'": "", "’": "", "ʼ": "",
    # Russian letters, which turn up in product names and speech too
    "ы": "y", "э": "e", "ё": "io", "ъ": "",
}  # fmt: skip
_WORD_START = {"є": "ye", "ї": "yi", "й": "y", "ю": "yu", "я": "ya"}
_APOSTROPHES = "'’ʼ"

_CYRILLIC = re.compile(r"[а-яіїєґёыэъ]", re.IGNORECASE)


def has_cyrillic(text: str) -> bool:
    return bool(_CYRILLIC.search(text))


def to_latin(text: str, h: str = "h") -> str:
    """«бульдак» → «buldak». `h="g"` spells г as g, as brands often do («гауда» → «gauda»)."""
    out: list[str] = []
    in_word = False
    for ch in text.lower():
        if ch in _INSIDE:
            if ch == "г":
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
    if "г" in text.lower():
        variants.append(to_latin(text, h="g"))
    return variants
