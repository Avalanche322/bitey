/**
 * Deterministic parsing of a food phrase, typed or spoken: «2 яйця і вівсянка 60 г» →
 * [{ words: "яйця", qty: 2, unit: null }, { words: "вівсянка", qty: 60, unit: "g" }].
 * No network and no LLM: a smarter parser replaces this in Phase 6, the add sheet stays.
 */

export type Unit = 'g' | 'kg' | 'ml' | 'l' | 'pcs' | 'portion';

export interface PhraseItem {
  /** The food words, lower case, without the amount. */
  words: string;
  qty: number | null;
  unit: Unit | null;
  /** Grams of one piece or portion as the server's LLM estimated it, used only without my portions. */
  each?: number | null;
}

const UNITS: [RegExp, Unit][] = [
  [/^(г|гр|грам|грамів|грама|грами|g|gr)\.?$/, 'g'],
  [/^(кг|кілограм|кілограми|кілограмів|kg)\.?$/, 'kg'],
  [/^(мл|мілілітр|мілілітрів|мілілітри|ml)\.?$/, 'ml'],
  [/^(л|літр|літри|літрів|l)\.?$/, 'l'],
  [/^(шт|штука|штуки|штук|штучки)\.?$/, 'pcs'],
  [/^(порція|порції|порцій|порцію|порцією)$/, 'portion'],
];

const NUMBER_WORDS: Record<string, number> = {
  один: 1, одна: 1, одне: 1, одну: 1, два: 2, дві: 2, три: 3, чотири: 4,
  "п'ять": 5, шість: 6, сім: 7, вісім: 8, "дев'ять": 9, десять: 10,
  пів: 0.5, половина: 0.5, половину: 0.5, півтора: 1.5, півтори: 1.5,
};

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

/** Words that join items: «і», «й», «та», «плюс», commas, pluses, new lines. */
const SEPARATOR = /\s*(?:(?<!\d),|,(?!\d)|[;+\n]|\s(?:і|й|та|і ще|ще|плюс|and)\s)\s*/; // «0,25» stays a number

function number(token: string): number | null {
  if (token in FRACTIONS) return FRACTIONS[token];
  if (token in NUMBER_WORDS) return NUMBER_WORDS[token];
  const frac = /^(\d+)\/(\d+)$/.exec(token);
  if (frac) return Number(frac[2]) > 0 ? Number(frac[1]) / Number(frac[2]) : null;
  const n = Number(token.replace(',', '.'));
  return token !== '' && Number.isFinite(n) && /^\d/.test(token) ? n : null;
}

function unitOf(token: string): Unit | null {
  return UNITS.find(([re]) => re.test(token))?.[1] ?? null;
}

const normalize = (s: string) =>
  s
    .toLocaleLowerCase('uk')
    .normalize('NFC')
    .replace(/[’`ʼ]/g, "'")
    // "60г", "1.5кг", "2шт": split the number from a glued unit
    .replace(/(\d)([a-zа-яіїєґ])/giu, '$1 $2');

function parseChunk(chunk: string): PhraseItem | null {
  const tokens = chunk.split(/\s+/).filter(Boolean);
  let qty: number | null = null;
  let unit: Unit | null = null;
  const words: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const n: number | null = qty === null ? number(tokens[i]) : null;
    if (n !== null) {
      // "1 ½" → 1.5
      const next: number | undefined = tokens[i + 1] ? FRACTIONS[tokens[i + 1]] : undefined;
      qty = n + (next ?? 0);
      if (next) i++;
      const after: Unit | null = tokens[i + 1] ? unitOf(tokens[i + 1]) : null;
      if (after) {
        unit = after;
        i++;
      }
      continue;
    }
    const lead: Unit | null = unit === null ? unitOf(tokens[i]) : null;
    if (lead && qty === null && words.length === 0) {
      unit = lead; // «порція борщу» = 1 portion
      qty = 1;
      continue;
    }
    words.push(tokens[i]);
  }
  const text = words.join(' ').replace(/^[-–—:.]+|[-–—:.]+$/g, '').trim();
  if (!text) return null;
  return { words: text, qty, unit };
}

export function parsePhrase(phrase: string): PhraseItem[] {
  return normalize(phrase)
    .split(SEPARATOR)
    .map((c) => c.trim())
    .filter(Boolean)
    .map(parseChunk)
    .filter((i): i is PhraseItem => i !== null);
}

/**
 * Rough stem for matching inflected Ukrainian words: «яйця» ~ «яйце», «вівсянки» ~
 * «вівсянка». Keeps at least 3 letters.
 */
export function stem(word: string): string {
  const w = word.toLocaleLowerCase('uk');
  if (w.length <= 3) return w;
  const cut = w.length >= 6 ? 2 : 1;
  return w.slice(0, Math.max(3, w.length - cut));
}

/** How many of the query words appear (by stem) in the text. */
export function matchedWords(query: string, text: string): number {
  const hay = text.toLocaleLowerCase('uk').split(/[^\p{L}\p{N}']+/u).filter(Boolean);
  return query
    .split(/\s+/)
    .filter(Boolean)
    .filter((q) => hay.some((h) => h.startsWith(stem(q)) || stem(h) === stem(q))).length;
}

/** True for input that is a description with amounts or several items, not a plain search. */
export function isPhrase(text: string): boolean {
  const items = parsePhrase(text);
  return items.length > 1 || items.some((i) => i.qty !== null);
}

export interface NamedPortion {
  name: string;
  grams: number;
}

export interface Amount {
  grams: number;
  /** True when the phrase gave no usable amount and grams is a default to check. */
  guessed: boolean;
  /** The portion used, if any (for display: «2 × яйце»). */
  portion?: string;
}

const PIECE = /^(1\s*)?(шт|штук|штука|piece)/i;

/**
 * Grams for a parsed item and a found food. `extraWords` are the item's words that did not
 * match the food name (e.g. «склянки» in «склянки молока»); they may name a portion.
 * Without a unit, small numbers count portions (2 яйця) and large ones grams (вівсянка 60).
 * `whole` is the weight of a whole cooked dish of mine: when it has no portions, a counted
 * amount («одна канапка») is that many whole dishes rather than the model's estimate.
 */
/** No portion of mine: an estimate, which the review marks «(приблизно)». */
const guess = (each: number, k: number): Amount => ({ grams: Math.round(each * k), guessed: true });

export function amountInGrams(
  item: PhraseItem,
  extraWords: string,
  portions: readonly NamedPortion[],
  whole: number | null = null,
): Amount {
  const { qty, unit } = item;
  const named = extraWords
    ? portions.find((p) => matchedWords(extraWords, p.name) > 0)
    : undefined;
  const first = portions[0];
  const dish = whole && whole > 0 ? { name: 'шт', grams: whole } : undefined;
  const times = (p: NamedPortion | undefined, k: number): Amount | null =>
    p ? { grams: p.grams * k, guessed: false, portion: p.name } : null;

  switch (unit) {
    case 'g':
    case 'ml':
      return { grams: qty!, guessed: false };
    case 'kg':
    case 'l':
      return { grams: qty! * 1000, guessed: false };
    case 'pcs':
      return times(portions.find((p) => PIECE.test(p.name)) ?? named ?? first ?? dish, qty!) ?? guess(item.each ?? 100, qty!);
    case 'portion':
      return times(named ?? first, qty!) ?? guess(item.each ?? 300, qty!);
  }
  if (named) return times(named, qty ?? 1)!;
  if (qty !== null && qty >= 20) return { grams: qty, guessed: false };
  return times(first ?? (qty !== null ? dish : undefined), qty ?? 1) ?? guess(item.each ?? 100, qty ?? 1);
}

const MEAL_WORDS: [RegExp, 'breakfast' | 'lunch' | 'dinner' | 'snack'][] = [
  [/сніданок|сніданку|сніданком|снідав|снідала/, 'breakfast'],
  [/обід|обіду|обіді|обідом|обідав|обідала/, 'lunch'],
  [/вечеря|вечерю|вечері|вечерею|вечеряв|вечеряла/, 'dinner'],
  [/перекус|перекуси|перекусі|перекусом|перекусив|перекусила/, 'snack'],
];

/**
 * Which meal the text names («на обід 2 яйця»), and the text without those words. The meal is
 * part of the description rather than a separate control; Phase 6's LLM will do the same.
 */
export function mealFromText(text: string): { meal: 'breakfast' | 'lunch' | 'dinner' | 'snack' | null; rest: string } {
  for (const [re, meal] of MEAL_WORDS) {
    const whole = new RegExp(`(^|[\\s,;])(?:(?:на|в|у|до)\\s+)?(?:${re.source})(?=$|[\\s,;:.])[:]?`, 'iu');
    if (whole.test(text)) {
      return { meal, rest: text.replace(whole, '$1').replace(/\s{2,}/g, ' ').replace(/^[\s,;:]+/, '').trim() };
    }
  }
  return { meal: null, rest: text };
}
