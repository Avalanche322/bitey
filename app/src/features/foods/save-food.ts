/** Saving a product or recipe together with its aliases / items / portions. */
import type { CatalogProduct } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { newId } from '@/shared/db/ids';
import { aliasesFor, portionsFor, productFood, recipeItems, type Food } from '@/shared/db/queries';
import { getById, list, saveAll, softDelete, type Write } from '@/shared/db/repo';
import type { Per100, Product } from '@/shared/domain/types';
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
    is_favorite: false,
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

export interface RecipeItemForm {
  key: string;
  id?: string;
  productId: string;
  name: string;
  per100: Per100;
  grams: string;
}

export async function saveRecipe(
  db: Db,
  id: string | undefined,
  data: { name: string; cooked_weight_g: number | null; is_favorite: boolean },
  items: RecipeItemForm[],
  portions: PortionForm[],
): Promise<string> {
  const recipeId = id ?? newId();
  const valid = items.map((i) => ({ ...i, g: parseNumber(i.grams) })).filter((i) => i.g && i.g > 0);
  const stored = await recipeItems(db, recipeId);
  const keep = new Set(valid.map((i) => i.id).filter(Boolean));
  const itemWrites: Write[] = valid.map((i) => ({
    table: 'recipe_items',
    draft: { id: i.id, recipe_id: recipeId, product_id: i.productId, raw_grams: i.g! },
  }));
  const p = await portionWrites(db, { kind: 'recipe', id: recipeId }, portions);

  await saveAll(db, [{ table: 'recipes', draft: { ...data, id: recipeId } }, ...itemWrites, ...p.writes]);
  const removedItems = stored.filter((s) => !keep.has(s.id)).map((s) => s.id);
  if (removedItems.length) await softDelete(db, 'recipe_items', removedItems);
  if (p.removed.length) await softDelete(db, 'portions', p.removed);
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
