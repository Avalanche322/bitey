/**
 * What the server's model decided a chat message asks for (`/act`), turned into something the
 * chat shows. Logging food goes the usual way, through an items card. Changing or removing a
 * logged entry, repeating a meal of another day and creating a product or a dish show a card first: nothing is written until the
 * user confirms it (`applyChange`). Without the server the chat only logs food, with the phone's
 * own rules (see use-chat).
 */
import type { ActResponse } from '@/shared/api/client';
import { dishFromParts, forGrams } from '@/shared/domain/calc';
import { matchedWords, type PhraseItem } from '@/shared/domain/parse';
import type { LogEntry, Meal, Per100 } from '@/shared/domain/types';
import type { Db } from '@/shared/db/db';
import { addDays } from '@/shared/domain/dates';
import { changeEntry, copyEntries, entriesForDay, entryAsFood } from '@/shared/db/queries';
import { getById, softDelete } from '@/shared/db/repo';
import { saveDish, saveProduct } from '@/features/foods/save-food';

import { amountFor, fromServer, resolveItems } from './phrase';

/**
 * The day's entry the model named («канапка»), found like foods in my catalog; the latest one
 * when several match as well (the one just logged is the one usually corrected).
 */
export function findEntry(entries: readonly LogEntry[], name: string, meal: Meal | null = null): LogEntry | undefined {
  let best: LogEntry | undefined;
  let score = 0;
  for (const e of entries) {
    if (meal && e.meal !== meal) continue;
    const s = matchedWords(name, e.name_snapshot);
    if (s > 0 && s >= score) [best, score] = [e, s];
  }
  return best;
}

export interface EntryLine {
  id: string;
  name: string;
  grams: number;
  kcal: number;
  meal: Meal;
}

export interface DishPart {
  productId: string;
  name: string;
  grams: number;
  per100: Per100;
}

/** An entry of a repeated meal: logged again with `newGrams` (its old ones, unless said otherwise). */
export interface RepeatLine extends EntryLine {
  newGrams: number;
  newKcal: number;
}

export type Change =
  | { type: 'edit'; entry: EntryLine; grams: number; meal: Meal; kcal: number }
  | { type: 'remove'; entries: EntryLine[] }
  /** The meal `fromMeal` of `fromDay` (`daysAgo` before `toDay`) logged again into `meal`. */
  | { type: 'repeat'; fromDay: string; fromMeal: Meal; daysAgo: number; toDay: string; meal: Meal; entries: RepeatLine[] }
  /** `macrosKcal`: what the protein, fat and carbs add up to, when far from the kcal said. */
  | { type: 'product'; name: string; per100: Per100; macrosKcal: number | null }
  | { type: 'dish'; name: string; cooked: number | null; parts: DishPart[]; missing: string[] };

/** Why nothing can be done; the chat says it in words. */
export type Refusal =
  | 'noEntry'
  | 'notSaid'
  | 'noChange'
  | 'tooMuch'
  | 'noMeal'
  | 'noSource'
  | 'noSourceEntry'
  | 'noProduct'
  | 'noDish'
  | 'noDishParts'
  | 'badCooked';

/** More than one entry can hold: a misheard number («1500 яєць»), not a meal. */
export const MAX_ENTRY_G = 5000;
/** Cooking changes a dish's weight, but not beyond this: water boils off, rice takes it up. */
export const COOKED_RANGE = [0.3, 4] as const;

/**
 * Calories the protein, fat and carbs add up to (4/9/4 kcal a gram), when the kcal said is far
 * from it: a value misheard or put in the wrong field. Alcohol and fibre move it a little.
 */
export function macrosMismatch(p: { kcal_100g: number; protein_100g: number | null; fat_100g: number | null; carbs_100g: number | null }) {
  if (p.protein_100g === null || p.fat_100g === null || p.carbs_100g === null) return null;
  const sum = 4 * p.protein_100g + 9 * p.fat_100g + 4 * p.carbs_100g;
  return Math.abs(sum - p.kcal_100g) > Math.max(25, p.kcal_100g * 0.25) ? sum : null;
}

export type Plan =
  | { kind: 'add'; meal: Meal | null; foods: PhraseItem[] }
  | { kind: 'confirm'; change: Change }
  | { kind: 'refuse'; why: Refusal };

const line = (e: LogEntry): EntryLine => ({ id: e.id, name: e.name_snapshot, grams: e.grams, kcal: e.kcal, meal: e.meal });

type Amount = Pick<ActResponse, 'unit' | 'grams_each'> & { qty: number };

/** The new grams of a logged entry, counted with my portions like a new one would be. */
async function newGrams(db: Db, entry: LogEntry, amount: Amount): Promise<number> {
  const { qty, unit, grams_each: each } = amount;
  const item: PhraseItem = { words: entry.name_snapshot.toLocaleLowerCase('uk'), qty, unit, each };
  return (await amountFor(db, item, entryAsFood(entry))).grams;
}

/** Grams in a weight or volume said («200 грам», «0,2 кг»); null for pieces and portions. */
function gramsSaid(qty: number, unit: ActResponse['unit']): number | null {
  if (unit === null || unit === 'g' || unit === 'ml') return qty;
  if (unit === 'kg' || unit === 'l') return qty * 1000;
  return null;
}

type RepeatChange = ActResponse['changes'][number];

/**
 * The entry of the repeated meal a change is about: by the food named («вівсянки 80 грам»), or
 * else by the amount it had («заміни 200 грам на 150»). A name that was never said is no name.
 */
function changedEntry(source: readonly LogEntry[], c: RepeatChange, said: string): LogEntry | undefined {
  if (c.target && matchedWords(c.target, said) > 0) return findEntry(source, c.target);
  const old = c.old_qty === null ? null : gramsSaid(c.old_qty, c.unit);
  return old === null ? undefined : source.find((e) => Math.abs(e.grams - old) < 0.5);
}

async function planRepeat(db: Db, answer: ActResponse, day: string, said: string): Promise<Plan> {
  if (!answer.from_meal) return { kind: 'refuse', why: 'noMeal' };
  const daysAgo = answer.days_ago ?? 1;
  const fromDay = addDays(day, -daysAgo);
  const source = (await entriesForDay(db, fromDay)).filter((e) => e.meal === answer.from_meal);
  if (!source.length) return { kind: 'refuse', why: 'noSource' };
  const grams = new Map<string, number>();
  for (const c of answer.changes) {
    const entry = changedEntry(source, c, said);
    if (!entry) return { kind: 'refuse', why: 'noSourceEntry' };
    const g = await newGrams(db, entry, c);
    if (!(g > 0 && g <= MAX_ENTRY_G)) return { kind: 'refuse', why: 'tooMuch' };
    grams.set(entry.id, g);
  }
  const entries = source.map((e): RepeatLine => {
    const g = grams.get(e.id) ?? e.grams;
    return { ...line(e), newGrams: g, newKcal: g === e.grams ? e.kcal : forGrams(entryAsFood(e).per100, g).kcal };
  });
  const meal = answer.meal ?? answer.from_meal;
  return { kind: 'confirm', change: { type: 'repeat', fromDay, fromMeal: answer.from_meal, daysAgo, toDay: day, meal, entries } };
}

/**
 * `entries`: the day's logged entries, where a change or a removal looks for its food; `said`:
 * the message, where that food's name must be (the model may name one that was never said);
 * `day`: the chat's day, where a repeated meal goes.
 */
export async function planAction(db: Db, answer: ActResponse, entries: readonly LogEntry[], said: string, day: string): Promise<Plan> {
  if (answer.target && matchedWords(answer.target, said) === 0) return { kind: 'refuse', why: 'notSaid' };
  switch (answer.action) {
    case 'add_food':
      return { kind: 'add', meal: answer.meal, foods: fromServer(answer.items) };
    case 'edit_entry': {
      // The meal here is where it moves to, so the food is looked for in every meal.
      const target = answer.target ? findEntry(entries, answer.target) : undefined;
      if (!target) return { kind: 'refuse', why: 'noEntry' };
      const grams = answer.qty ? await newGrams(db, target, { ...answer, qty: answer.qty }) : target.grams;
      const meal = answer.meal ?? target.meal;
      if (grams === target.grams && meal === target.meal) return { kind: 'refuse', why: 'noChange' };
      if (!(grams > 0 && grams <= MAX_ENTRY_G)) return { kind: 'refuse', why: 'tooMuch' };
      const kcal = forGrams(entryAsFood(target).per100, grams).kcal;
      return { kind: 'confirm', change: { type: 'edit', entry: line(target), grams, meal, kcal } };
    }
    case 'remove_entry': {
      // One entry, or everything of a meal («видали обід»).
      const target = answer.target ? findEntry(entries, answer.target, answer.meal) : undefined;
      const gone = target ? [target] : !answer.target && answer.meal ? entries.filter((e) => e.meal === answer.meal) : [];
      if (!gone.length) return { kind: 'refuse', why: 'noEntry' };
      return { kind: 'confirm', change: { type: 'remove', entries: gone.map(line) } };
    }
    case 'repeat_meal':
      return planRepeat(db, answer, day, said);
    case 'new_product': {
      const p = answer.product;
      if (!p) return { kind: 'refuse', why: 'noProduct' };
      const per100: Per100 = {
        kcal_100g: p.kcal_100g,
        protein_100g: p.protein_100g ?? 0,
        fat_100g: p.fat_100g ?? 0,
        carbs_100g: p.carbs_100g ?? 0,
        fiber_100g: null,
      };
      return { kind: 'confirm', change: { type: 'product', name: p.name, per100, macrosKcal: macrosMismatch(p) } };
    }
    case 'new_dish': {
      if (!answer.dish_name) return { kind: 'refuse', why: 'noDish' };
      // A dish is put together from my products only, by their grams.
      const resolved = await resolveItems(db, fromServer(answer.items));
      const parts: DishPart[] = [];
      const missing: string[] = [];
      for (const r of resolved) {
        if (r.food?.kind === 'product' && r.grams > 0) {
          parts.push({ productId: r.food.id, name: r.food.name, grams: r.grams, per100: r.food.per100 });
        } else {
          missing.push(r.item.words);
        }
      }
      if (!parts.length) return { kind: 'refuse', why: resolved.length ? 'noDishParts' : 'noDish' };
      const raw = parts.reduce((g, p) => g + p.grams, 0);
      const cooked = answer.cooked_weight_g;
      if (cooked && (cooked < raw * COOKED_RANGE[0] || cooked > raw * COOKED_RANGE[1])) return { kind: 'refuse', why: 'badCooked' };
      return { kind: 'confirm', change: { type: 'dish', name: answer.dish_name, cooked, parts, missing } };
    }
  }
}

/** The dish's values: per 100 g of the cooked dish (or of the raw total, if no weight was said). */
export const dishValues = (c: Extract<Change, { type: 'dish' }>) =>
  dishFromParts(
    c.parts.map((p) => ({ per100: p.per100, grams: p.grams })),
    c.cooked,
  );

/** Does what the card asked; false when an entry it changes is gone by now. */
export async function applyChange(db: Db, change: Change): Promise<boolean> {
  switch (change.type) {
    case 'edit': {
      const entry = await getById(db, 'log_entries', change.entry.id);
      if (!entry || entry.deleted_at) return false;
      await changeEntry(db, entry, change.grams, change.meal);
      return true;
    }
    case 'remove':
      await softDelete(
        db,
        'log_entries',
        change.entries.map((e) => e.id),
      );
      return true;
    case 'repeat': {
      // Entries removed since the card was shown are not repeated.
      const source = (await entriesForDay(db, change.fromDay)).filter((e) => change.entries.some((l) => l.id === e.id));
      if (!source.length) return false;
      const grams = Object.fromEntries(change.entries.map((l) => [l.id, l.newGrams]));
      await copyEntries(db, source, change.toDay, change.meal, grams);
      return true;
    }
    case 'product':
      await saveProduct(
        db,
        undefined,
        { name: change.name, original_name: null, ...change.per100, source: 'manual', barcode: null, off_code: null, source_url: null },
        [],
        [],
      );
      return true;
    case 'dish': {
      const { per100 } = dishValues(change);
      if (!per100) return false;
      await saveDish(
        db,
        undefined,
        {
          name: change.name,
          kcal_100g: per100.kcal_100g,
          protein_100g: per100.protein_100g,
          fat_100g: per100.fat_100g,
          carbs_100g: per100.carbs_100g,
          cooked_weight_g: change.cooked,
        },
        null,
        change.parts.map((p) => ({ product_id: p.productId, grams: p.grams })),
      );
      return true;
    }
  }
}
