/** @jest-environment node */
import type { Db } from '@/shared/db/db';
import { logItems, entriesForDay, portionsFor, recipeItems, searchMine } from '@/shared/db/queries';
import { getById, save } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { deleteFood, pieceOf, saveDish } from './save-food';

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
});

describe('a dish put together from products', () => {
  const product = (name: string) =>
    save(db, 'products', {
      name, original_name: null, kcal_100g: 100, protein_100g: 5, fat_100g: 5, carbs_100g: 10, fiber_100g: null,
      source: 'manual', barcode: null, off_code: null, source_url: null,
    });

  it('keeps its ingredients and cooked weight; the values stay as given', async () => {
    const curd = await product('Сир');
    const egg = await product('Яйце');
    const id = await saveDish(db, undefined, { ...syrnyky, cooked_weight_g: 400 }, null, [
      { product_id: curd.id, grams: 400 },
      { product_id: egg.id, grams: 55 },
    ]);
    expect((await recipeItems(db, id)).map((i) => [i.product_id, i.grams])).toEqual([[curd.id, 400], [egg.id, 55]]);
    expect(await getById(db, 'recipes', id)).toMatchObject({ kcal_100g: 220, cooked_weight_g: 400 });

    // Changing one, dropping the other.
    const [first] = await recipeItems(db, id);
    await saveDish(db, id, syrnyky, null, [{ id: first.id, product_id: curd.id, grams: 450 }]);
    expect((await recipeItems(db, id)).map((i) => [i.id, i.grams])).toEqual([[first.id, 450]]);
    expect((await getById(db, 'recipes', id))?.cooked_weight_g).toBeNull();

    // Saving without the ingredients argument leaves them; deleting the dish removes them.
    await saveDish(db, id, syrnyky, null);
    expect(await recipeItems(db, id)).toHaveLength(1);
    await deleteFood(db, { kind: 'recipe', id });
    expect(await recipeItems(db, id)).toEqual([]);
  });
});
