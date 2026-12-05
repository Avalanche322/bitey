/**
 * Turns a phrase («2 яйця і вівсянка 60 г») into foods and grams from my own catalog.
 * The server's LLM splits the phrase (`fromServer`); without the server the deterministic
 * parser does (`parsePhrase`). Either way the matching and grams below are the same.
 */
import type { ParsedItem } from '@/shared/api/client';
import { list } from '@/shared/db/repo';
import type { Db } from '@/shared/db/db';
import { foodById, portionsFor, type Food } from '@/shared/db/queries';
import { amountInGrams, matchedWords, parsePhrase, type PhraseItem } from '@/shared/domain/parse';

export interface ResolvedItem {
  item: PhraseItem;
  /** Best match in my catalog, or null when nothing matched. */
  food: Food | null;
  grams: number;
  /** The amount is a default (no amount given and no portion known) — worth checking. */
  guessed: boolean;
  portion?: string;
  /** Other close matches to offer instead of `food`. */
  alternatives: Food[];
}

interface Candidate {
  kind: Food['kind'];
  id: string;
  name: string;
  text: string;
  favorite: boolean;
}

async function candidates(db: Db): Promise<Candidate[]> {
  const [products, aliases, recipes] = await Promise.all([
    list(db, 'products', {}),
    list(db, 'product_aliases', {}),
    list(db, 'recipes', {}),
  ]);
  const aliasText = new Map<string, string>();
  for (const a of aliases) aliasText.set(a.product_id, `${aliasText.get(a.product_id) ?? ''} ${a.alias}`);
  return [
    ...products.map((p) => ({
      kind: 'product' as const,
      id: p.id,
      name: p.name,
      text: `${p.name} ${p.original_name ?? ''} ${aliasText.get(p.id) ?? ''}`,
      favorite: p.is_favorite,
    })),
    ...recipes.map((r) => ({ kind: 'recipe' as const, id: r.id, name: r.name, text: r.name, favorite: r.is_favorite })),
  ];
}

/** Words of the item that are not in the food's name: they may name a portion («склянки»). */
function leftover(words: string, text: string): string {
  return words
    .split(/\s+/)
    .filter((w) => w && matchedWords(w, text) === 0)
    .join(' ');
}

function rank(item: PhraseItem, all: readonly Candidate[]) {
  return all
    .map((c) => ({ c, score: matchedWords(item.words, c.text) }))
    .filter((x) => x.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(b.c.favorite) - Number(a.c.favorite) ||
        a.c.name.length - b.c.name.length,
    )
    .map((x) => x.c);
}

async function asFood(db: Db, c: Candidate): Promise<Food | null> {
  return foodById(db, c.kind, c.id);
}

/** Grams for an item once a food is chosen (also used when the user picks another match). */
export async function amountFor(db: Db, item: PhraseItem, food: Pick<Food, 'kind' | 'id' | 'name'>) {
  const portions = await portionsFor(db, food);
  return amountInGrams(item, leftover(item.words, food.name), portions);
}

/**
 * The LLM's items in the parser's shape. A named portion stays in the words («склянка молоко»),
 * where `amountInGrams` finds it among my portions, exactly like the parser's «склянка молока».
 */
export function fromServer(items: readonly ParsedItem[]): PhraseItem[] {
  return items
    .map((i): PhraseItem => {
      const food = i.food.trim().toLocaleLowerCase('uk');
      const portion = i.portion?.trim().toLocaleLowerCase('uk') || null;
      const qty = i.qty !== null && i.qty > 0 ? i.qty : null;
      const each = i.grams_each != null && i.grams_each > 0 ? i.grams_each : null;
      if (portion) return { words: `${portion} ${food}`, qty, unit: null, each };
      // A unit without a number says nothing about the amount («кава», unit g, qty null).
      return { words: food, qty, unit: qty === null ? null : i.unit, each };
    })
    .filter((i) => i.words);
}

export async function resolvePhrase(db: Db, phrase: string): Promise<ResolvedItem[]> {
  return resolveItems(db, parsePhrase(phrase));
}

export async function resolveItems(db: Db, items: readonly PhraseItem[]): Promise<ResolvedItem[]> {
  if (!items.length) return [];
  const all = await candidates(db);
  const result: ResolvedItem[] = [];
  for (const item of items) {
    const ranked = rank(item, all).slice(0, 6);
    const best = ranked[0];
    const food = best ? await asFood(db, best) : null;
    const alternatives: Food[] = [];
    for (const c of ranked.slice(1)) {
      const f = await asFood(db, c);
      if (f) alternatives.push(f);
    }
    if (!food) {
      result.push({ item, food: null, grams: 0, guessed: true, alternatives });
      continue;
    }
    const portions = await portionsFor(db, food);
    const amount = amountInGrams(item, leftover(item.words, best!.text), portions);
    result.push({ item, food, ...amount, alternatives });
  }
  return result;
}
