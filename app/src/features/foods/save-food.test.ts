/** @jest-environment node */
import type { Db } from '@/shared/db/db';
import { logItems, entriesForDay, portionsFor, searchMine } from '@/shared/db/queries';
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
});
