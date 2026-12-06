/** @jest-environment node */
import type { Db } from '@/shared/db/db';
import { foodById, logItems, entriesForDay, portionsFor, recipeItems, searchMine } from '@/shared/db/queries';
import { getById, save } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { pieceOf, saveDish } from './save-food';

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const syrnyky = { name: 'Сирники', kcal_100g: 220, protein_100g: 14, fat_100g: 9, carbs_100g: 21 };

describe('a dish: values per 100 g and the weight of one piece', () => {
  it('is found with its own values and can be logged in pieces', async () => {
    const id = await saveDish(db, undefined, syrnyky, 40);

    const [food] = await searchMine(db, 'сирн');
    expect(food).toMatchObject({ kind: 'recipe', id, per100: { kcal_100g: 220, protein_100g: 14, fiber_100g: null } });
    expect((await pieceOf(db, id))?.grams).toBe(40);

    // 2 шт = 80 g → 176 kcal.
    await logItems(db, [{ key: 'a', food: food, grams: 2 * 40 }], '2026-12-06', 'breakfast', 'manual');
    const [entry] = await entriesForDay(db, '2026-12-06');
    expect(entry).toMatchObject({ recipe_id: id, grams: 80, kcal: 176, name_snapshot: 'Сирники' });
  });

  it('without a piece weight has no portion; clearing it later removes the portion', async () => {
    const plain = await saveDish(db, undefined, { ...syrnyky, name: 'Борщ' }, null);
    expect(await portionsFor(db, { kind: 'recipe', id: plain })).toEqual([]);

    const id = await saveDish(db, undefined, syrnyky, 40);
    await saveDish(db, id, { ...syrnyky, kcal_100g: 230 }, 45);
    expect((await portionsFor(db, { kind: 'recipe', id })).map((p) => [p.name, p.grams])).toEqual([['шт', 45]]);

    await saveDish(db, id, syrnyky, null);
    expect(await portionsFor(db, { kind: 'recipe', id })).toEqual([]);
  });

  it('a dish made of ingredients before keeps their values once saved, without the ingredients', async () => {
    const oats = await save(db, 'products', {
      name: 'Вівсянка', original_name: null, kcal_100g: 370, protein_100g: 13, fat_100g: 7, carbs_100g: 60,
      fiber_100g: 10, source: 'manual', barcode: null, off_code: null, source_url: null, is_favorite: false,
    });  // prettier-ignore
    const old = await save(db, 'recipes', {
      name: 'Каша', cooked_weight_g: 300, is_favorite: true,
      kcal_100g: null, protein_100g: null, fat_100g: null, carbs_100g: null, fiber_100g: null,
    });  // prettier-ignore
    await save(db, 'recipe_items', { recipe_id: old.id, product_id: oats.id, raw_grams: 100 });
    expect((await foodById(db, 'recipe', old.id))?.per100.kcal_100g).toBeCloseTo(370 / 3);

    await saveDish(db, old.id, { name: 'Каша', kcal_100g: 123, protein_100g: 4.3, fat_100g: 2.3, carbs_100g: 20 }, null);
    expect(await recipeItems(db, old.id)).toEqual([]);
    expect(await getById(db, 'recipes', old.id)).toMatchObject({ kcal_100g: 123, cooked_weight_g: null, is_favorite: true });
    expect((await foodById(db, 'recipe', old.id))?.per100.kcal_100g).toBe(123);
  });
});
