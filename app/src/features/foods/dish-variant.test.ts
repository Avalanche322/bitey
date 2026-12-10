/** @jest-environment node */
import type { Db } from '@/shared/db/db';
import { entriesForDay, productFood, recipeItems } from '@/shared/db/queries';
import { getById, save, softDelete } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { changeEntryParts, cookedFor, dishParts, entryParts, logDishOnce, sameAs, saveDishVariant, saveEntryAsDish } from './dish-variant';
import { saveDish } from './save-food';

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const DAY = '2026-12-10';
const values = { fiber_100g: null, barcode: null, off_code: null, source_url: null, original_name: null, source: 'manual' as const };
const product = (name: string, kcal: number, protein: number) =>
  save(db, 'products', { name, kcal_100g: kcal, protein_100g: protein, fat_100g: 0, carbs_100g: 0, ...values });

/** Омлет: 2 eggs (110 g) and milk 50 g, 150 g cooked, a piece of 75 g. */
async function omelette() {
  const egg = await product('Яйце', 150, 12);
  const milk = await product('Молоко', 50, 3);
  const id = await saveDish(
    db,
    undefined,
    { name: 'Омлет', kcal_100g: 126.7, protein_100g: 9.8, fat_100g: 0, carbs_100g: 0, cooked_weight_g: 150 },
    75,
    [
      { product_id: egg.id, grams: 110 },
      { product_id: milk.id, grams: 50 },
    ],
  );
  const dish = { kind: 'recipe' as const, id, name: 'Омлет', per100: (await getById(db, 'recipes', id))! };
  return { id, dish, egg, milk };
}

describe('a dish made another way', () => {
  it('reads the dish as stored and keeps the cooking loss for other amounts', async () => {
    const { id } = await omelette();
    const base = await dishParts(db, id);
    expect(base.items.map((i) => [i.product.name, i.grams])).toEqual([
      ['Яйце', 110],
      ['Молоко', 50],
    ]);
    expect(base).toMatchObject({ cooked: 150, piece: 75 });
    expect(sameAs(base, base.items, 150)).toBe(true);

    const more = base.items.map((i) => (i.product.name === 'Яйце' ? { ...i, grams: 165 } : i));
    // 160 g raw became 150 g; 215 g raw becomes ~202 g.
    expect(cookedFor(base, more)).toBe(202);
    expect(sameAs(base, more, 202)).toBe(false);
  });

  it('is logged once with its own values, the dish left as it was', async () => {
    const { id, dish } = await omelette();
    const base = await dishParts(db, id);
    const noMilk = base.items.filter((i) => i.product.name === 'Яйце');
    // 110 g of eggs, no cooked weight said: 165 kcal in 110 g → 150 kcal / 100 g.
    await logDishOnce(db, { dish, items: noMilk, cooked: null, grams: 100, day: DAY, meal: 'breakfast' }, 'Омлет (інший склад)');

    const [entry] = await entriesForDay(db, DAY);
    expect(entry).toMatchObject({ recipe_id: id, name_snapshot: 'Омлет (інший склад)', grams: 100, kcal: 150, protein: 12 });
    expect(await getById(db, 'recipes', id)).toMatchObject({ name: 'Омлет', cooked_weight_g: 150 });
    expect(await recipeItems(db, id)).toHaveLength(2);
  });

  it('is saved as a new dish of mine with its piece and logged as that', async () => {
    const { id, dish, egg } = await omelette();
    const base = await dishParts(db, id);
    const cheese = productFood(await product('Сир', 350, 25));
    const items = [...base.items, { key: 'c', product: cheese, grams: 20 }];

    const made = await saveDishVariant(db, { dish, items, cooked: 170, grams: 75, day: DAY, meal: 'dinner' }, 'Омлет із сиром', 75);

    expect(made).toMatchObject({ kind: 'recipe', name: 'Омлет із сиром' });
    expect(made!.id).not.toBe(id);
    // 165 + 25 + 70 = 260 kcal in 170 g.
    expect((await getById(db, 'recipes', made!.id))?.kcal_100g).toBeCloseTo(152.9, 1);
    expect((await recipeItems(db, made!.id)).map((i) => i.product_id)).toEqual([egg.id, base.items[1].product.id, cheese.id]);
    expect(await recipeItems(db, id)).toHaveLength(2);
    const [entry] = await entriesForDay(db, DAY);
    expect(entry).toMatchObject({ recipe_id: made!.id, name_snapshot: 'Омлет із сиром', grams: 75 });
  });

  it('is not logged while it weighs nothing', async () => {
    const { dish } = await omelette();
    expect(await logDishOnce(db, { dish, items: [], cooked: null, grams: 100, day: DAY, meal: 'lunch' }, 'Омлет')).toBe(false);
    expect(await entriesForDay(db, DAY)).toEqual([]);
  });
});

describe('an entry logged once keeps what it was made of', () => {
  async function loggedOnce() {
    const { id, dish } = await omelette();
    const base = await dishParts(db, id);
    const more = base.items.map((i) => (i.product.name === 'Яйце' ? { ...i, grams: 165 } : i));
    await logDishOnce(db, { dish, items: more, cooked: 200, grams: 100, day: DAY, meal: 'breakfast' }, 'Омлет (інший склад)');
    const [entry] = await entriesForDay(db, DAY);
    return { id, entry };
  }

  it('reads its parts back with their values then', async () => {
    const { entry } = await loggedOnce();
    const kept = entryParts(entry)!;
    expect(kept.cooked).toBe(200);
    expect(kept.items.map((i) => [i.product.name, i.grams, i.product.per100.kcal_100g])).toEqual([
      ['Яйце', 165, 150],
      ['Молоко', 50, 50],
    ]);
    expect(entryParts({ id: 'x', parts: null })).toBeNull();
    expect(entryParts({ id: 'x', parts: 'зламано' })).toBeNull();
  });

  it('is changed again: values counted for its grams, the parts kept, the dish as it was', async () => {
    const { id, entry } = await loggedOnce();
    const kept = entryParts(entry)!;
    const eggsOnly = kept.items.filter((i) => i.product.name === 'Яйце');
    await changeEntryParts(db, entry, { items: eggsOnly, cooked: null, grams: 50, meal: 'lunch' });

    const [changed] = await entriesForDay(db, DAY);
    // 165 g of eggs, 247.5 kcal: 75 kcal in 50 g.
    expect(changed).toMatchObject({ id: entry.id, meal: 'lunch', grams: 50, kcal: 75, name_snapshot: 'Омлет (інший склад)' });
    expect(entryParts(changed)!.items).toHaveLength(1);
    expect(await recipeItems(db, id)).toHaveLength(2);
  });

  it('is saved as a new dish later, the entry becoming one of it', async () => {
    const { id, entry } = await loggedOnce();
    const kept = entryParts(entry)!;
    const made = await saveEntryAsDish(db, entry, { ...kept, grams: 100, meal: 'breakfast' }, 'Омлет на трьох яйцях');

    expect(made).toMatchObject({ kind: 'recipe', name: 'Омлет на трьох яйцях' });
    expect(made!.id).not.toBe(id);
    expect(await recipeItems(db, made!.id)).toHaveLength(2);
    const [now] = await entriesForDay(db, DAY);
    expect(now).toMatchObject({ id: entry.id, recipe_id: made!.id, name_snapshot: 'Омлет на трьох яйцях', parts: null });
  });

  it('is not saved as a dish when a product of it is gone', async () => {
    const { entry } = await loggedOnce();
    const kept = entryParts(entry)!;
    await softDelete(db, 'products', [kept.items[1].product.id]);
    expect(await saveEntryAsDish(db, entry, { ...kept, grams: 100, meal: 'breakfast' }, 'Омлет 2')).toBeNull();
    expect((await entriesForDay(db, DAY))[0].parts).toBe(entry.parts);
  });
});
