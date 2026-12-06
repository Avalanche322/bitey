"""Turn raw Open Food Facts products into `catalog_products` rows."""

from typing import Any

from app.modules.catalog.off.rules import RULES

# Shared with the app: contracts/off/rules.json (docs/adr/0012).
KJ_PER_KCAL: float = RULES["kj_per_kcal"]
COUNTRY_RANK: dict[str, int] = RULES["country_rank"]
EU_COUNTRIES = frozenset(RULES["eu_countries"])
_EU_RANK: int = RULES["eu_rank"]
_OTHER_RANK: int = RULES["other_rank"]


def country_rank(countries: list[str]) -> int:
    """0 = Poland, 1 = Ukraine, 2 = other EU, 3 = elsewhere / unknown."""
    ranks = [COUNTRY_RANK.get(c, _EU_RANK if c in EU_COUNTRIES else _OTHER_RANK) for c in countries]
    return min(ranks, default=_OTHER_RANK)


def _number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number >= 0 else None


def _text(value: Any) -> str | None:
    if isinstance(value, str) and value.strip():
        return value.strip()
    return None


def _brand(value: Any) -> str | None:
    # Search-a-licious returns ["xx:Łowicz"], the product API returns "Mlekpol, Łaciate".
    if isinstance(value, list):
        names = [v.split(":", 1)[-1] for v in value if isinstance(v, str)]
        return _text(", ".join(n for n in names if n))
    return _text(value)


def _countries(raw: dict[str, Any]) -> list[str]:
    value = raw.get("countries_tags") or raw.get("countries") or []
    if isinstance(value, str):
        value = [c.strip() for c in value.split(",")]
    return [c for c in value if isinstance(c, str) and c]


def to_catalog_row(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Mapped fields, or None if the product is unusable (no code, name or energy value)."""
    code = _text(raw.get("code"))
    nutriments = raw.get("nutriments") if isinstance(raw.get("nutriments"), dict) else {}

    kcal = _number(nutriments.get("energy-kcal_100g"))
    if kcal is None:
        kj = _number(nutriments.get("energy-kj_100g"))
        kcal = round(kj / KJ_PER_KCAL, 1) if kj is not None else None

    name_pl = _text(raw.get("product_name_pl"))
    name_uk = _text(raw.get("product_name_uk"))
    name_en = _text(raw.get("product_name_en"))
    name = _text(raw.get("product_name")) or name_pl or name_uk or name_en
    if not code or not name or kcal is None:
        return None

    countries = _countries(raw)
    per = raw.get("nutrition_data_per")
    return {
        "code": code,
        "name": name,
        "name_pl": name_pl,
        "name_uk": name_uk,
        "name_en": name_en,
        "brand": _brand(raw.get("brands")),
        "countries": countries,
        "country_rank": country_rank(countries),
        "kcal_100g": kcal,
        "protein_100g": _number(nutriments.get("proteins_100g")) or 0.0,
        "fat_100g": _number(nutriments.get("fat_100g")) or 0.0,
        "carbs_100g": _number(nutriments.get("carbohydrates_100g")) or 0.0,
        "fiber_100g": _number(nutriments.get("fiber_100g")),
        "nutrition_per": "100ml" if per == "100ml" else "100g",
        "image_url": _text(raw.get("image_front_small_url")),
    }
