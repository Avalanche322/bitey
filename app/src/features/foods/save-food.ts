/** Saving a product or dish together with its aliases and portions. */
import type { CatalogProduct } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { newId } from '@/shared/db/ids';
import { aliasesFor, portionsFor, productFood, recipeItems, type Food } from '@/shared/db/queries';
import { getById, list, saveAll, softDelete, type Write } from '@/shared/db/repo';
import type { Product } from '@/shared/domain/types';
import { parseNumber } from '@/shared/ui/format';

import type { PortionForm } from './portions-editor';

type Target = { kind: 'product' | 'recipe'; id: string };

async function portionWrites(db: Db, target: Target, forms: PortionForm[]) {
  const valid = forms
    .map((p) => ({ ...p, name: p.name.trim(), g: parseNumber(p.grams) }))
    .filter((p) => p.name && p.g && p.g > 0);
  const existing = await portionsFor(db, target);
  const keep = new Set(valid.map((p) => p.id).filter(Boolean));
  const writes: Write[] = valid.map((p) => ({
    table: 'portions',
    draft: {
      id: p.id,
      product_id: target.kind === 'product' ? target.id : null,
      recipe_id: target.kind === 'recipe' ? target.id : null,
      name: p.name,
      grams: p.g!,
    },
  }));
  return { writes, removed: existing.filter((p) => !keep.has(p.id)).map((p) => p.id) };
}

export type ProductData = Omit<Product, 'id' | 'created_at' | 'updated_at' | 'deleted_at' | 'server_seq'>;

export async function saveProduct(
  db: Db,
  id: string | undefined,
  data: ProductData,
  aliases: string[],
  portions: PortionForm[],
): Promise<string> {
  const productId = id ?? newId();
  const target = { kind: 'product' as const, id: productId };

  const wanted = [...new Set(aliases.map((a) => a.trim()).filter(Boolean))];
  const stored = await aliasesFor(db, productId);
  const aliasWrites: Write[] = wanted
    .filter((a) => !stored.some((s) => s.alias === a))
    .map((alias) => ({ table: 'product_aliases', draft: { product_id: productId, alias } }));
  const removedAliases = stored.filter((s) => !wanted.includes(s.alias)).map((s) => s.id);

  const p = await portionWrites(db, target, portions);
  await saveAll(db, [{ table: 'products', draft: { ...data, id: productId } }, ...aliasWrites, ...p.writes]);
  if (removedAliases.length) await softDelete(db, 'product_aliases', removedAliases);
  if (p.removed.length) await softDelete(db, 'portions', p.removed);
  return productId;
}

/** An Open Food Facts product as one of mine, the way its card would save it. */
export function catalogProductData(c: CatalogProduct): ProductData {
  return {
    name: c.name_uk ?? c.name,
    original_name: [c.name, c.brand].filter(Boolean).join(' · '),
    kcal_100g: c.kcal_100g,
    protein_100g: c.protein_100g,
    fat_100g: c.fat_100g,
    carbs_100g: c.carbs_100g,
    fiber_100g: c.fiber_100g,
    source: 'off',
    barcode: c.code,
    off_code: c.code,
    source_url: null,
  };
}

/**
 * Makes an Open Food Facts product one of mine (or finds the one I already have) under the id
 * the chat gave it. The words I used for it become an alias, so next time it is found offline.
 */
export async function adoptCatalog(db: Db, c: CatalogProduct, id: string, said: string): Promise<Food> {
  const [existing] = await list(db, 'products', { where: 'off_code = ?', params: [c.code] });
  if (existing) return productFood(existing);
  const data = catalogProductData(c);
  const alias = said.trim().toLocaleLowerCase('uk');
  const aliases = alias && alias !== data.name.toLocaleLowerCase('uk') ? [alias] : [];
  await saveProduct(db, id, data, aliases, []);
  return productFood((await getById(db, 'products', id))!);
}

/** A dish as the form gives it: values per 100 g of the dish (docs/screens.md, «Страва»). */
export interface DishData {
  name: string;
  kcal_100g: number;
  protein_100g: number;
  fat_100g: number;
  carbs_100g: number;
  /** Weight of the cooked dish, when it was put together from products and cooking changed it. */
  cooked_weight_g?: number | null;
}

/** The portion that says how much one piece weighs. */
export const PIECE_NAME = 'шт';
const isPiece = (name: string) => /^(1\s*)?(шт|штук|штука)/i.test(name.trim());

/** Grams of one piece of the dish, if given. */
export async function pieceOf(db: Db, recipeId: string) {
  return (await portionsFor(db, { kind: 'recipe', id: recipeId })).find((p) => isPiece(p.name)) ?? null;
}

/** An ingredient as the dish form gives it: a product of mine and its grams (id when stored). */
export interface IngredientData {
  id?: string;
  product_id: string;
  grams: number;
}

/**
 * Saves a dish: its values per 100 g and, optionally, the weight of one piece (a portion «шт»,
 * so the amount can be typed in pieces). `ingredients`, when given, replace the stored ones:
 * the products it was put together from (they only count the values, which stay as given).
 */
export async function saveDish(
  db: Db,
  id: string | undefined,
  data: DishData,
  pieceG: number | null,
  ingredients?: readonly IngredientData[],
): Promise<string> {
  const recipeId = id ?? newId();
  const piece = id ? await pieceOf(db, recipeId) : null;
  const stored = id && ingredients ? await recipeItems(db, recipeId) : [];

  const writes: Write[] = [
    {
      table: 'recipes',
      draft: {
        cooked_weight_g: null,
        ...data,
        id: recipeId,
        fiber_100g: null,
      },
    },
    ...(ingredients ?? []).map(
      (i): Write => ({ table: 'recipe_items', draft: { id: i.id, recipe_id: recipeId, product_id: i.product_id, grams: i.grams } }),
    ),
  ];
  if (pieceG && pieceG > 0) {
    writes.push({
      table: 'portions',
      draft: { id: piece?.id, product_id: null, recipe_id: recipeId, name: piece?.name ?? PIECE_NAME, grams: pieceG },
    });
  }
  await saveAll(db, writes);
  if (piece && !(pieceG && pieceG > 0)) await softDelete(db, 'portions', [piece.id]);
  const kept = new Set((ingredients ?? []).map((i) => i.id));
  const removed = stored.filter((i) => !kept.has(i.id)).map((i) => i.id);
  if (removed.length) await softDelete(db, 'recipe_items', removed);
  return recipeId;
}

/** Deleting a product or recipe also deletes what hangs off it (log entries keep snapshots). */
export async function deleteFood(db: Db, target: Target) {
  const portions = await portionsFor(db, target);
  if (target.kind === 'product') {
    const aliases = await aliasesFor(db, target.id);
    await softDelete(db, 'product_aliases', aliases.map((a) => a.id));
    await softDelete(db, 'products', [target.id]);
  } else {
    const items = await recipeItems(db, target.id);
    await softDelete(db, 'recipe_items', items.map((i) => i.id));
    await softDelete(db, 'recipes', [target.id]);
  }
  await softDelete(db, 'portions', portions.map((p) => p.id));
}
