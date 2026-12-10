/**
 * A dish of mine as eaten this time: an ingredient swapped, more or less of one. The dish
 * itself stays as it is; the change is logged once, or saved as a new dish of mine and logged as
 * that. Logged once, the entry keeps what it was made of (`parts`, a snapshot like its values),
 * so it can be changed again later or still be saved as a dish.
 */
import { dishFromParts, forGrams, rounded } from '@/shared/domain/calc';
import type { LogEntry, LogSource, Meal, Per100 } from '@/shared/domain/types';
import type { Db } from '@/shared/db/db';
import { logItems, productFood, recipeItems, type Food } from '@/shared/db/queries';
import { getById, save } from '@/shared/db/repo';
import { newId } from '@/shared/db/ids';

import type { IngredientForm } from './ingredients';
import { pieceOf, saveDish } from './save-food';

/** What a dish logged once was made of, as stored in its entry (server: log/schemas.EntryParts). */
export interface EntryParts {
  items: {
    product_id: string | null;
    name: string;
    grams: number;
    kcal_100g: number;
    protein_100g: number;
    fat_100g: number;
    carbs_100g: number;
  }[];
  cooked_weight_g: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The parts of a dish made this way, as the entry keeps them. */
export function partsJson(items: readonly IngredientForm[], cooked: number | null): string {
  const parts: EntryParts = {
    items: items.map((i) => ({
      product_id: i.product.id,
      name: i.product.name,
      grams: round1(i.grams),
      kcal_100g: round1(i.product.per100.kcal_100g),
      protein_100g: round1(i.product.per100.protein_100g),
      fat_100g: round1(i.product.per100.fat_100g),
      carbs_100g: round1(i.product.per100.carbs_100g),
    })),
    cooked_weight_g: cooked,
  };
  return JSON.stringify(parts);
}

/** The parts an entry keeps, as ingredients to change; null for an entry without them. */
export function entryParts(entry: Pick<LogEntry, 'id' | 'parts'>): { items: IngredientForm[]; cooked: number | null } | null {
  if (!entry.parts) return null;
  try {
    const parts = JSON.parse(entry.parts) as EntryParts;
    const items = parts.items.map(
      (p, n): IngredientForm => ({
        key: `${entry.id}-${n}`,
        product: {
          kind: 'product',
          // A product gone from my catalog keeps its values here; it can't go into a new dish.
          id: p.product_id ?? '',
          name: p.name,
          per100: { kcal_100g: p.kcal_100g, protein_100g: p.protein_100g, fat_100g: p.fat_100g, carbs_100g: p.carbs_100g, fiber_100g: null },
        },
        grams: p.grams,
      }),
    );
    return items.length ? { items, cooked: parts.cooked_weight_g ?? null } : null;
  } catch {
    return null;
  }
}

export interface DishParts {
  items: IngredientForm[];
  /** The weight of the cooked dish, if the dish has one. */
  cooked: number | null;
  /** One piece of it, if it comes in pieces. */
  piece: number | null;
}

/** The dish's ingredients as stored; none for a dish that is only its values per 100 g. */
export async function dishParts(db: Db, recipeId: string): Promise<DishParts> {
  const recipe = await getById(db, 'recipes', recipeId);
  const items: IngredientForm[] = [];
  for (const item of await recipeItems(db, recipeId)) {
    const product = await getById(db, 'products', item.product_id);
    if (product && !product.deleted_at) items.push({ key: item.id, product: productFood(product), grams: item.grams });
  }
  return { items, cooked: recipe?.cooked_weight_g ?? null, piece: (await pieceOf(db, recipeId))?.grams ?? null };
}

const rawOf = (items: readonly IngredientForm[]) => items.reduce((g, i) => g + i.grams, 0);

/**
 * The cooked weight for other ingredients: what cooking did to the dish (water boiled off, rice
 * took it up) done to the new amounts. None when the dish has no cooked weight.
 */
export function cookedFor(base: DishParts, items: readonly IngredientForm[]): number | null {
  const raw = rawOf(base.items);
  if (!base.cooked || raw <= 0) return null;
  return Math.round((base.cooked * rawOf(items)) / raw);
}

/** Is this the dish as it is (same products, same grams, same cooked weight)? */
export function sameAs(base: DishParts, items: readonly IngredientForm[], cooked: number | null): boolean {
  if (items.length !== base.items.length || (cooked ?? null) !== (base.cooked ?? null)) return false;
  return items.every((i, n) => i.product.id === base.items[n].product.id && Math.abs(i.grams - base.items[n].grams) < 0.01);
}

/** The values per 100 g of the dish made this way; null while it weighs nothing. */
export function variantPer100(items: readonly IngredientForm[], cooked: number | null): Per100 | null {
  return dishFromParts(
    items.map((i) => ({ per100: i.product.per100, grams: i.grams })),
    cooked,
  ).per100;
}

interface Logged {
  dish: Food;
  items: readonly IngredientForm[];
  cooked: number | null;
  grams: number;
  day: string;
  meal: Meal;
  source?: LogSource;
}

/**
 * Log the dish made this way once: an entry of the dish, with this way's values and `name` (the
 * dish's name marked as changed). False when it weighs nothing.
 */
export async function logDishOnce(db: Db, { dish, items, cooked, grams, day, meal, source = 'manual' }: Logged, name: string) {
  const per100 = variantPer100(items, cooked);
  if (!per100) return false;
  await logItems(db, [{ key: newId(), food: { ...dish, name, per100 }, grams, parts: partsJson(items, cooked) }], day, meal, source);
  return true;
}

const withoutSync = (e: LogEntry) => {
  const { id: _i, created_at: _c, updated_at: _u, deleted_at: _d, server_seq: _s, ...data } = e;
  return data;
};

/** An entry's values for `grams` of a dish with these values per 100 g. */
const valuesFor = (per100: NonNullable<ReturnType<typeof variantPer100>>, grams: number) => {
  const n = rounded(forGrams(per100, grams));
  return { kcal: n.kcal, protein: n.protein, fat: n.fat, carbs: n.carbs, fiber: n.fiber };
};

/**
 * Change what an entry logged once was made of: its values are counted again for its grams (and
 * meal), the parts kept for the next time. False when it weighs nothing.
 */
export async function changeEntryParts(
  db: Db,
  entry: LogEntry,
  change: { items: readonly IngredientForm[]; cooked: number | null; grams: number; meal: Meal; name?: string },
): Promise<boolean> {
  const per100 = variantPer100(change.items, change.cooked);
  if (!per100) return false;
  await save(db, 'log_entries', {
    ...withoutSync(entry),
    id: entry.id,
    meal: change.meal,
    name_snapshot: change.name ?? entry.name_snapshot,
    grams: change.grams,
    ...valuesFor(per100, change.grams),
    parts: partsJson(change.items, change.cooked),
  });
  return true;
}

/**
 * Save what an entry logged once was made of as a new dish of mine; the entry becomes an entry of
 * that dish. Null when it weighs nothing or a product of it is no longer in my catalog.
 */
export async function saveEntryAsDish(
  db: Db,
  entry: LogEntry,
  change: { items: readonly IngredientForm[]; cooked: number | null; grams: number; meal: Meal },
  name: string,
): Promise<Food | null> {
  for (const i of change.items) {
    const product = i.product.id ? await getById(db, 'products', i.product.id) : null;
    if (!product || product.deleted_at) return null;
  }
  const per100 = variantPer100(change.items, change.cooked);
  if (!per100) return null;
  const piece = entry.recipe_id ? ((await pieceOf(db, entry.recipe_id))?.grams ?? null) : null;
  const id = await saveDish(
    db,
    undefined,
    {
      name,
      kcal_100g: per100.kcal_100g,
      protein_100g: per100.protein_100g,
      fat_100g: per100.fat_100g,
      carbs_100g: per100.carbs_100g,
      cooked_weight_g: change.cooked,
    },
    piece,
    change.items.map((i) => ({ product_id: i.product.id, grams: i.grams })),
  );
  await save(db, 'log_entries', {
    ...withoutSync(entry),
    id: entry.id,
    meal: change.meal,
    recipe_id: id,
    product_id: null,
    name_snapshot: name,
    grams: change.grams,
    ...valuesFor(per100, change.grams),
    parts: null,
  });
  return { kind: 'recipe', id, name, per100 };
}

/**
 * Save the dish made this way as a new dish of mine (the piece weight carried over) and log it.
 * Returns the new dish, or null when it weighs nothing.
 */
export async function saveDishVariant(
  db: Db,
  { dish, items, cooked, grams, day, meal, source = 'manual' }: Logged,
  name: string,
  piece: number | null,
): Promise<Food | null> {
  const per100 = variantPer100(items, cooked);
  if (!per100) return null;
  const id = await saveDish(
    db,
    undefined,
    {
      name,
      kcal_100g: per100.kcal_100g,
      protein_100g: per100.protein_100g,
      fat_100g: per100.fat_100g,
      carbs_100g: per100.carbs_100g,
      cooked_weight_g: cooked,
    },
    piece,
    items.map((i) => ({ product_id: i.product.id, grams: i.grams })),
  );
  const food: Food = { kind: 'recipe', id, name, per100 };
  await logItems(db, [{ key: newId(), food, grams }], day, meal, source);
  return food;
}
