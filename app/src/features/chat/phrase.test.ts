/** @jest-environment node */
import type { Db } from '@/shared/db/db';
import { list, save } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { fromServer, resolveItems, resolvePhrase } from './phrase';
import { adoptCatalog } from '@/features/foods/save-food';

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const per100 = { protein_100g: 0, fat_100g: 0, carbs_100g: 0, fiber_100g: null, barcode: null, off_code: null, source_url: null };
const product = (name: string, kcal: number) =>
  save(db, 'products', { name, original_name: null, kcal_100g: kcal, source: 'manual' as const, ...per100 });

describe('resolvePhrase', () => {
  it('finds my foods by inflected words and converts amounts', async () => {
    const egg = await product('Яйце куряче', 155);
    await save(db, 'portions', { product_id: egg.id, recipe_id: null, name: '1 шт', grams: 55 });
    const oats = await product('Вівсянка', 370);

    const [eggs, porridge] = await resolvePhrase(db, '2 яйця і вівсянки 60 г');
    expect(eggs.food?.id).toBe(egg.id);
    expect(eggs).toMatchObject({ grams: 110, guessed: false, portion: '1 шт' });
    expect(porridge.food?.id).toBe(oats.id);
    expect(porridge).toMatchObject({ grams: 60, guessed: false });
  });

  it('matches aliases and a portion named in the phrase', async () => {
    const milk = await product('Молоко 2%', 50);
    await save(db, 'product_aliases', { product_id: milk.id, alias: 'mleko' });
    await save(db, 'portions', { product_id: milk.id, recipe_id: null, name: 'склянка', grams: 250 });

    const [m] = await resolvePhrase(db, 'півтори склянки молока');
    expect(m.food?.id).toBe(milk.id);
    expect(m.grams).toBe(375);
    expect((await resolvePhrase(db, 'mleko 200 мл'))[0]).toMatchObject({ grams: 200 });
  });

  it('prefers the closer match and keeps the rest as alternatives', async () => {
    const hard = await product('Сир твердий', 350);
    await product('Сир кисломолочний', 120);
    const [cheese] = await resolvePhrase(db, '200 г сиру');
    // Same words matched: the shorter name is closer.
    expect(cheese.food?.id).toBe(hard.id);
    expect(cheese.alternatives.map((f) => f.name)).toEqual(['Сир кисломолочний']);
  });

  it('leaves unknown foods unmatched', async () => {
    const [x] = await resolvePhrase(db, 'банан');
    expect(x).toMatchObject({ food: null, guessed: true, alternatives: [] });
  });
});

describe('fromServer (LLM items)', () => {
  it('keeps portions in the words and drops units without a number', () => {
    expect(
      fromServer([
        { food: 'Молоко', qty: 1, unit: 'portion', portion: 'Склянка', grams_each: null },
        { food: 'кава', qty: null, unit: 'g', portion: null, grams_each: null },
        { food: 'яйце', qty: 2, unit: 'pcs', portion: null, grams_each: null },
        { food: '  ', qty: 1, unit: 'g', portion: null, grams_each: null },
      ]),
    ).toEqual([
      { words: 'склянка молоко', qty: 1, unit: null, each: null },
      { words: 'кава', qty: null, unit: null, each: null },
      { words: 'яйце', qty: 2, unit: 'pcs', each: null },
    ]);
    expect(fromServer([{ food: 'тост', qty: 3, unit: 'pcs', portion: null, grams_each: 30 }])).toEqual([
      { words: 'тост', qty: 3, unit: 'pcs', each: 30 },
    ]);
  });

  it('resolves to my foods and grams like the local parser does', async () => {
    const milk = await product('Молоко 2%', 50);
    await save(db, 'portions', { product_id: milk.id, recipe_id: null, name: 'склянка', grams: 250 });
    const oats = await product('Вівсянка', 370);

    const [m, o] = await resolveItems(
      db,
      fromServer([
        { food: 'молоко', qty: 1, unit: 'portion', portion: 'склянка', grams_each: null },
        { food: 'вівсянка', qty: 150, unit: 'g', portion: null, grams_each: null },
      ]),
    );
    expect(m).toMatchObject({ food: { id: milk.id }, grams: 250, portion: 'склянка' });
    expect(o).toMatchObject({ food: { id: oats.id }, grams: 150, guessed: false });
  });
});

describe('adoptCatalog (Open Food Facts guess logged from the chat)', () => {
  const buldak = {
    code: '8801073113428', name: 'Buldak Hot Chicken Flavor Ramen', name_pl: null, name_uk: null, name_en: null,
    brand: 'Samyang', countries: ['pl'], country_rank: 0, kcal_100g: 377, protein_100g: 8.3, fat_100g: 11,
    carbs_100g: 61, fiber_100g: null, nutrition_per: '100g' as const, image_url: null, adopted_product_id: null,
  };

  it('saves it as my product with the words I said as an alias, once', async () => {
    const food = await adoptCatalog(db, buldak, 'p1', 'бульдак');
    expect(food).toMatchObject({ id: 'p1', name: 'Buldak Hot Chicken Flavor Ramen', per100: { kcal_100g: 377 } });
    expect(await list(db, 'product_aliases', {})).toMatchObject([{ product_id: 'p1', alias: 'бульдак' }]);
    expect((await resolvePhrase(db, 'бульдак'))[0].food?.id).toBe('p1');

    expect((await adoptCatalog(db, buldak, 'p2', 'бульдак')).id).toBe('p1');
    expect(await list(db, 'products', {})).toHaveLength(1);
  });
});
