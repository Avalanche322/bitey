/** Reads the screens need, built on the generic repository. */
import { forGrams, rounded } from '@/shared/domain/calc';
import type {
  Goal,
  LogEntry,
  LogSource,
  Meal,
  Per100,
  Portion,
  Product,
  Profile,
  Recipe,
  RecipeItem,
} from '@/shared/domain/types';
import { matchedWords } from '@/shared/domain/parse';

import type { Db } from './db';
import { getById, list, save, saveAll, type Write } from './repo';

/** Something that can be logged: one of my products or recipes, with nutrients per 100 g. */
export interface Food {
  kind: 'product' | 'recipe';
  id: string;
  name: string;
  per100: Per100;
}

export function productFood(p: Product): Food {
  return { kind: 'product', id: p.id, name: p.name, per100: p };
}

export async function entriesForDay(db: Db, day: string): Promise<LogEntry[]> {
  return list(db, 'log_entries', { where: 'day = ?', params: [day], orderBy: 'created_at, rowid' });
}

export async function goals(db: Db): Promise<Goal[]> {
  return list(db, 'goals', { orderBy: 'valid_from' });
}

export type GoalValues = Pick<Goal, 'kcal' | 'protein_g' | 'fat_g' | 'carbs_g'>;

/** One goal per start date: setting today's goal again updates it, a new day starts a new one. */
export async function saveGoal(db: Db, day: string, goal: GoalValues): Promise<void> {
  const existing = (await list(db, 'goals', { where: 'valid_from = ?', params: [day] }))[0];
  await save(db, 'goals', {
    id: existing?.id,
    valid_from: day,
    kcal: Math.round(goal.kcal),
    protein_g: Math.round(goal.protein_g),
    fat_g: Math.round(goal.fat_g),
    carbs_g: Math.round(goal.carbs_g),
  });
}

export async function profile(db: Db): Promise<Profile | null> {
  return (await list(db, 'profile', { orderBy: 'updated_at DESC', limit: 1 }))[0] ?? null;
}

export async function productByBarcode(db: Db, code: string): Promise<Product | null> {
  const rows = await list(db, 'products', { where: 'barcode = ? OR off_code = ?', params: [code, code], limit: 1 });
  return rows[0] ?? null;
}

export async function recipeItems(db: Db, recipeId: string): Promise<RecipeItem[]> {
  return list(db, 'recipe_items', { where: 'recipe_id = ?', params: [recipeId], orderBy: 'created_at' });
}

export function recipeFood(recipe: Recipe): Food {
  return { kind: 'recipe', id: recipe.id, name: recipe.name, per100: recipe };
}

export async function foodById(db: Db, kind: Food['kind'], id: string): Promise<Food | null> {
  if (kind === 'product') {
    const p = await getById(db, 'products', id);
    return p ? productFood(p) : null;
  }
  const r = await getById(db, 'recipes', id);
  return r ? recipeFood(r) : null;
}

export async function portionsFor(db: Db, food: Pick<Food, 'kind' | 'id'>): Promise<Portion[]> {
  const col = food.kind === 'product' ? 'product_id' : 'recipe_id';
  return list(db, 'portions', { where: `${col} = ?`, params: [food.id], orderBy: 'grams' });
}

export async function aliasesFor(db: Db, productId: string) {
  return list(db, 'product_aliases', { where: 'product_id = ?', params: [productId], orderBy: 'created_at' });
}

const norm = (s: string) => s.toLocaleLowerCase('uk').normalize('NFC').trim();

/**
 * Search my products (by name, original name and aliases) and recipes. Done in JS rather than
 * SQL LIKE, which is case-insensitive only for ASCII; a personal catalog is small.
 */
export async function searchMine(db: Db, query: string): Promise<Food[]> {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const [products, aliases, recipes] = await Promise.all([
    list(db, 'products', { orderBy: 'name' }),
    list(db, 'product_aliases', {}),
    list(db, 'recipes', { orderBy: 'name' }),
  ]);
  const aliasText = new Map<string, string>();
  for (const a of aliases) aliasText.set(a.product_id, `${aliasText.get(a.product_id) ?? ''} ${a.alias}`);

  // Substring or same stem, so «яйця» finds «Яйце» and «вівся» finds «Вівсянка».
  const matches = (text: string) => {
    const t = norm(text);
    return words.every((w) => t.includes(w) || matchedWords(w, t) > 0);
  };
  const foods: Food[] = products
    .filter((p) => matches(`${p.name} ${p.original_name ?? ''} ${aliasText.get(p.id) ?? ''}`))
    .map(productFood);
  for (const r of recipes.filter((r) => matches(r.name))) foods.push(recipeFood(r));
  // Names that start with the query first.
  return foods.sort((a, b) => Number(!norm(a.name).startsWith(words[0] ?? '')) - Number(!norm(b.name).startsWith(words[0] ?? '')));
}

export interface RecentItem {
  food: Food;
  grams: number;
}

/** Recently logged foods with the amount used last time, most recent first. */
export async function recentItems(db: Db, limit = 15): Promise<RecentItem[]> {
  const entries = await list(db, 'log_entries', { orderBy: 'created_at DESC, rowid DESC', limit: 200 });
  const seen = new Set<string>();
  const result: RecentItem[] = [];
  for (const e of entries) {
    const kind = e.product_id ? 'product' : 'recipe';
    const id = (e.product_id ?? e.recipe_id)!;
    if (seen.has(id)) continue;
    seen.add(id);
    const food = await foodById(db, kind, id);
    if (food) result.push({ food, grams: e.grams });
    if (result.length >= limit) break;
  }
  return result;
}

// ---------- writes that span tables ----------

export interface DraftItem {
  key: string; // UI identity
  food: Food;
  grams: number;
  /** A dish made another way this time: what it was made of (dish-variant.ts). */
  parts?: string | null;
}

export function logEntryDraft(item: DraftItem, day: string, meal: Meal, source: LogSource) {
  const n = rounded(forGrams(item.food.per100, item.grams));
  return {
    day,
    meal,
    product_id: item.food.kind === 'product' ? item.food.id : null,
    recipe_id: item.food.kind === 'recipe' ? item.food.id : null,
    name_snapshot: item.food.name,
    grams: item.grams,
    kcal: n.kcal,
    protein: n.protein,
    fat: n.fat,
    carbs: n.carbs,
    fiber: n.fiber,
    source,
    parts: item.parts ?? null,
  };
}

/** Save the "Перевірка запису" list into the log: nutrients are snapshotted now. */
export async function logItems(db: Db, items: readonly DraftItem[], day: string, meal: Meal, source: LogSource) {
  await saveAll(
    db,
    items.map((item) => ({ table: 'log_entries', draft: logEntryDraft(item, day, meal, source) }) as Write),
  );
}

/** Copy a meal's entries to another day/meal as new entries (snapshots kept as they were). */
export async function copyMeal(db: Db, fromDay: string, meal: Meal, toDay: string, toMeal: Meal = meal) {
  const entries = (await entriesForDay(db, fromDay)).filter((e) => e.meal === meal);
  return copyEntries(db, entries, toDay, toMeal);
}

/**
 * Entries logged again as new ones on `toDay`, in `toMeal`; `grams` gives some of them another
 * amount (by entry id), their nutrients scaled from the entry's own snapshot.
 */
export async function copyEntries(db: Db, entries: readonly LogEntry[], toDay: string, toMeal: Meal, grams: Record<string, number> = {}) {
  const writes: Write[] = entries.map((e) => {
    const { id: _id, created_at: _c, updated_at: _u, deleted_at: _d, server_seq: _s, ...data } = e;
    const g = grams[e.id];
    const n = g !== undefined && g !== e.grams ? { grams: g, ...rounded(forGrams(entryAsFood(e).per100, g)) } : {};
    return { table: 'log_entries', draft: { ...data, ...n, day: toDay, meal: toMeal, source: 'repeat' } };
  });
  if (writes.length) await saveAll(db, writes);
  return writes.length;
}

/** Grams to start with: my first portion, else 100 g. */
export async function defaultGrams(db: Db, food: Pick<Food, 'kind' | 'id'>): Promise<number> {
  const portions = await portionsFor(db, food);
  return portions[0]?.grams ?? 100;
}

/** A log entry as a Food, using its own snapshot (so "repeat" logs exactly the same thing). */
export function entryAsFood(e: LogEntry): Food {
  const k = e.grams > 0 ? 100 / e.grams : 0;
  return {
    kind: e.product_id ? 'product' : 'recipe',
    id: (e.product_id ?? e.recipe_id)!,
    name: e.name_snapshot,
    per100: {
      kcal_100g: e.kcal * k,
      protein_100g: e.protein * k,
      fat_100g: e.fat * k,
      carbs_100g: e.carbs * k,
      fiber_100g: e.fiber === null ? null : e.fiber * k,
    },
  };
}

/** A logged entry with another amount or meal; nutrients scale from its own snapshot. */
export async function changeEntry(db: Db, entry: LogEntry, grams: number, meal: Meal): Promise<void> {
  const n = rounded(forGrams(entryAsFood(entry).per100, grams));
  const { id: _i, created_at: _c, updated_at: _u, deleted_at: _d, server_seq: _s, ...data } = entry;
  await save(db, 'log_entries', { ...data, id: entry.id, meal, grams, kcal: n.kcal, protein: n.protein, fat: n.fat, carbs: n.carbs, fiber: n.fiber });
}
