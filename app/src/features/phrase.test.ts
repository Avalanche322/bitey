/** @jest-environment node */
import type { Db } from '@/db/db';
import { save } from '@/db/repo';
import { openTestDb } from '@/db/testing';

import { resolvePhrase } from './phrase';

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const per100 = { protein_100g: 0, fat_100g: 0, carbs_100g: 0, fiber_100g: null, barcode: null, off_code: null };
const product = (name: string, kcal: number, is_favorite = false) =>
  save(db, 'products', { name, original_name: null, kcal_100g: kcal, source: 'manual' as const, is_favorite, ...per100 });

describe('resolvePhrase', () => {
  it('finds my foods by inflected words and converts amounts', async () => {
    const egg = await product('Яйце куряче', 155);
    await save(db, 'portions', { product_id: egg.id, recipe_id: null, name: '1 шт', grams: 55 });
    const oats = await product('Вівсянка', 370, true);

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

  it('prefers the closer and favourite match and keeps the rest as alternatives', async () => {
    await product('Сир твердий', 350);
    const cottage = await product('Сир кисломолочний', 120, true);
    const [cheese] = await resolvePhrase(db, '200 г сиру');
    expect(cheese.food?.id).toBe(cottage.id);
    expect(cheese.alternatives.map((f) => f.name)).toEqual(['Сир твердий']);
  });

  it('leaves unknown foods unmatched', async () => {
    const [x] = await resolvePhrase(db, 'банан');
    expect(x).toMatchObject({ food: null, guessed: true, alternatives: [] });
  });
});
