/** @jest-environment node */
import type { ActResponse } from '@/shared/api/client';
import type { Db } from '@/shared/db/db';
import { entriesForDay, logItems, productFood, recipeItems } from '@/shared/db/queries';
import { list, save, softDelete } from '@/shared/db/repo';
import { openTestDb } from '@/shared/db/testing';

import { applyChange, macrosMismatch, planAction, type Plan } from './act';

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const DAY = '2026-12-08';
const values = { protein_100g: 10, fat_100g: 5, carbs_100g: 20, fiber_100g: null, barcode: null, off_code: null, source_url: null };
const product = (name: string, kcal: number) =>
  save(db, 'products', { name, original_name: null, kcal_100g: kcal, source: 'manual' as const, ...values });

const answer = (a: Partial<ActResponse> & Pick<ActResponse, 'action'>): ActResponse => ({
  meal: null,
  items: [],
  target: null,
  qty: null,
  unit: null,
  grams_each: null,
  product: null,
  dish_name: null,
  cooked_weight_g: null,
  days_ago: null,
  from_meal: null,
  changes: [],
  ...a,
});

/** The message said the target's name, unless a test says otherwise. */
const decide = (d: Db, a: ActResponse, entries: Parameters<typeof planAction>[2], said?: string) =>
  planAction(d, a, entries, said ?? a.target ?? '', DAY);

function changeOf(plan: Plan) {
  if (plan.kind !== 'confirm') throw new Error(`no change: ${JSON.stringify(plan)}`);
  return plan.change;
}

async function logged() {
  const sandwich = await product('Канапка', 200);
  await save(db, 'portions', { product_id: sandwich.id, recipe_id: null, name: 'шт', grams: 60 });
  const coffee = await product('Кава з молоком', 40);
  await logItems(db, [{ key: 'a', food: productFood(sandwich), grams: 60 }], DAY, 'breakfast', 'manual');
  await logItems(db, [{ key: 'b', food: productFood(coffee), grams: 250 }], DAY, 'lunch', 'manual');
  return entriesForDay(db, DAY);
}

describe('planAction', () => {
  it('finds the entry the model named by its inflected words, the latest of equals', async () => {
    const day = await logged();
    const coffee = changeOf(await decide(db, answer({ action: 'remove_entry', target: 'кави' }), day));
    expect(coffee).toMatchObject({ entries: [{ name: 'Кава з молоком' }] });
    const [sandwich] = await list(db, 'products', { where: 'name = ?', params: ['Канапка'] });
    await logItems(db, [{ key: 'c', food: productFood(sandwich), grams: 30 }], DAY, 'snack', 'manual');
    const latest = changeOf(await decide(db, answer({ action: 'remove_entry', target: 'канапка' }), await entriesForDay(db, DAY)));
    expect(latest).toMatchObject({ entries: [{ name: 'Канапка', meal: 'snack' }] });
    const fromBreakfast = await decide(db, answer({ action: 'remove_entry', target: 'канапка', meal: 'breakfast' }), await entriesForDay(db, DAY));
    expect(changeOf(fromBreakfast)).toMatchObject({ entries: [{ meal: 'breakfast' }] });
    expect(await decide(db, answer({ action: 'remove_entry', target: 'борщ' }), day)).toEqual({ kind: 'refuse', why: 'noEntry' });
  });

  it('changes an entry in pieces through my portion, and writes it only when applied', async () => {
    const day = await logged();
    const change = changeOf(await decide(db, answer({ action: 'edit_entry', target: 'канапка', qty: 2, unit: 'pcs' }), day));
    expect(change).toMatchObject({ type: 'edit', grams: 120, meal: 'breakfast', kcal: 240 });
    expect((await entriesForDay(db, DAY))[0].grams).toBe(60);

    expect(await applyChange(db, change)).toBe(true);
    expect((await entriesForDay(db, DAY))[0]).toMatchObject({ grams: 120, kcal: 240, meal: 'breakfast' });
  });

  it('counts pieces of a food without my portions by the model’s guess of one', async () => {
    const day = await logged();
    const coffee = answer({ action: 'edit_entry', target: 'кава', qty: 2, unit: 'pcs', grams_each: 200 });
    expect(changeOf(await decide(db, coffee, day))).toMatchObject({ type: 'edit', grams: 400 });
  });

  it('moves an entry to another meal', async () => {
    const plan = await decide(db, answer({ action: 'edit_entry', target: 'кава', meal: 'breakfast' }), await logged());
    expect(changeOf(plan)).toMatchObject({ type: 'edit', grams: 250, meal: 'breakfast' });
  });

  it('refuses an entry that is not there and a change that changes nothing', async () => {
    const day = await logged();
    expect(await decide(db, answer({ action: 'remove_entry' }), day)).toEqual({ kind: 'refuse', why: 'noEntry' });
    expect(await decide(db, answer({ action: 'edit_entry', target: 'канапка', qty: 60, unit: 'g' }), day)).toEqual({
      kind: 'refuse',
      why: 'noChange',
    });
  });

  it('removes everything of a meal', async () => {
    const change = changeOf(await decide(db, answer({ action: 'remove_entry', meal: 'lunch' }), await logged()));
    expect(change).toMatchObject({ type: 'remove', entries: [{ name: 'Кава з молоком' }] });
    await applyChange(db, change);
    expect((await entriesForDay(db, DAY)).map((e) => e.name_snapshot)).toEqual(['Канапка']);
  });

  it('logs food with the meal the model heard', async () => {
    const egg = { food: 'яйце', qty: 2, unit: 'pcs' as const, portion: null, grams_each: 55 };
    const plan = await decide(db, answer({ action: 'add_food', meal: 'breakfast', items: [egg] }), await logged());
    expect(plan).toEqual({ kind: 'add', meal: 'breakfast', foods: [{ words: 'яйце', qty: 2, unit: 'pcs', each: 55 }] });
  });

  it('creates a product', async () => {
    const hummus = { name: 'Хумус', kcal_100g: 166, protein_100g: 8, fat_100g: null, carbs_100g: 14 };
    await applyChange(db, changeOf(await decide(db, answer({ action: 'new_product', product: hummus }), await logged())));
    const [saved] = await list(db, 'products', { where: 'name = ?', params: ['Хумус'] });
    expect(saved).toMatchObject({ kcal_100g: 166, protein_100g: 8, fat_100g: 0, carbs_100g: 14, source: 'manual' });
  });

  it('creates a dish from my products, per 100 g of the cooked dish', async () => {
    const bread = await product('Хліб', 250);
    await product('Сир', 350);
    const item = (food: string, qty: number) => ({ food, qty, unit: 'g' as const, portion: null, grams_each: null });
    const items = [item('хліб', 40), item('сир', 20), item('ікра', 10)];
    const plan = await decide(db,
      answer({ action: 'new_dish', dish_name: 'канапка з сиром', items, cooked_weight_g: 50 }),
      await entriesForDay(db, DAY),
    );
    const change = changeOf(plan);
    expect(change).toMatchObject({ type: 'dish', missing: ['ікра'], parts: [{ name: 'Хліб', grams: 40 }, { name: 'Сир', grams: 20 }] });
    await applyChange(db, change);
    const [dish] = await list(db, 'recipes', { where: 'name = ?', params: ['канапка з сиром'] });
    // 100 + 70 kcal in 50 g of the cooked dish.
    expect(dish).toMatchObject({ kcal_100g: 340, cooked_weight_g: 50 });
    expect((await recipeItems(db, dish.id)).map((i) => i.product_id)).toContain(bread.id);
  });

  it('refuses a dish with none of my products', async () => {
    const item = { food: 'ікра', qty: 10, unit: 'g' as const, portion: null, grams_each: null };
    const plan = await decide(db, answer({ action: 'new_dish', dish_name: 'бутерброд', items: [item] }), await entriesForDay(db, DAY));
    expect(plan).toEqual({ kind: 'refuse', why: 'noDishParts' });
  });

  describe('repeat_meal', () => {
    const TODAY = '2026-12-09';
    const repeat = (a: Partial<ActResponse>, said = 'повтори вчорашній сніданок') =>
      planAction(db, answer({ action: 'repeat_meal', from_meal: 'breakfast', days_ago: 1, ...a }), [], said, TODAY);
    const change = (c: Partial<ActResponse['changes'][number]> & { qty: number }) => ({ target: null, old_qty: null, unit: null, grams_each: null, ...c });

    async function breakfast() {
      const sandwich = await product('Канапка', 200);
      await save(db, 'portions', { product_id: sandwich.id, recipe_id: null, name: 'шт', grams: 60 });
      const coffee = await product('Кава з молоком', 40);
      const items = [
        { key: 'a', food: productFood(sandwich), grams: 60 },
        { key: 'b', food: productFood(coffee), grams: 250 },
      ];
      await logItems(db, items, DAY, 'breakfast', 'manual');
    }

    it('logs yesterday’s meal again, an amount changed by the food or by its old amount', async () => {
      await breakfast();
      const plan = await repeat(
        { meal: 'lunch', changes: [change({ target: 'канапка', qty: 2, unit: 'pcs' }), change({ old_qty: 250, qty: 200, unit: 'ml' })] },
        'повтори вчорашній сніданок на обід, але канапки дві і заміни 250 на 200',
      );
      const c = changeOf(plan);
      expect(c).toMatchObject({ type: 'repeat', fromDay: DAY, toDay: TODAY, fromMeal: 'breakfast', meal: 'lunch', daysAgo: 1 });
      if (c.type !== 'repeat') throw new Error('no repeat');
      expect(c.entries.map((e) => [e.name, e.grams, e.newGrams, e.newKcal])).toEqual([
        ['Канапка', 60, 120, 240],
        ['Кава з молоком', 250, 200, 80],
      ]);
      expect(await entriesForDay(db, TODAY)).toEqual([]);

      expect(await applyChange(db, c)).toBe(true);
      const today = await entriesForDay(db, TODAY);
      expect(today.map((e) => [e.name_snapshot, e.grams, e.kcal, e.meal, e.source])).toEqual([
        ['Канапка', 120, 240, 'lunch', 'repeat'],
        ['Кава з молоком', 200, 80, 'lunch', 'repeat'],
      ]);
      expect((await entriesForDay(db, DAY)).map((e) => e.grams)).toEqual([60, 250]);
    });

    it('repeats into the same meal as it was, and leaves out what was tapped away', async () => {
      await breakfast();
      const c = changeOf(await repeat({}));
      if (c.type !== 'repeat') throw new Error('no repeat');
      expect(c.meal).toBe('breakfast');
      expect(await applyChange(db, { ...c, entries: c.entries.slice(1) })).toBe(true);
      expect((await entriesForDay(db, TODAY)).map((e) => [e.name_snapshot, e.grams, e.meal])).toEqual([['Кава з молоком', 250, 'breakfast']]);
    });

    it('refuses a meal not named, an empty one, and a change it cannot find', async () => {
      await breakfast();
      expect(await repeat({ from_meal: null })).toEqual({ kind: 'refuse', why: 'noMeal' });
      expect(await repeat({ days_ago: 2 }, 'повтори позавчорашній сніданок')).toEqual({ kind: 'refuse', why: 'noSource' });
      expect(await repeat({ changes: [change({ target: 'борщ', qty: 200 })] }, 'повтори сніданок, але борщу 200')).toEqual({
        kind: 'refuse',
        why: 'noSourceEntry',
      });
      // A food the message never named is not looked for; nor an amount no entry had.
      expect(await repeat({ changes: [change({ target: 'канапка', qty: 2 })] }, 'повтори сніданок, але двічі')).toEqual({
        kind: 'refuse',
        why: 'noSourceEntry',
      });
      expect(await repeat({ changes: [change({ old_qty: 300, qty: 200 })] })).toEqual({ kind: 'refuse', why: 'noSourceEntry' });
    });
  });

  it('does not change an entry removed meanwhile', async () => {
    const change = changeOf(await decide(db, answer({ action: 'edit_entry', target: 'канапка', qty: 100, unit: 'g' }), await logged()));
    if (change.type !== 'edit') throw new Error('not an edit');
    await softDelete(db, 'log_entries', [change.entry.id]);
    expect(await applyChange(db, change)).toBe(false);
  });

  it('refuses a food the model named but the message never said', async () => {
    const day = await logged();
    const made = await decide(db, answer({ action: 'remove_entry', target: 'кава' }), day, 'видали');
    expect(made).toEqual({ kind: 'refuse', why: 'notSaid' });
    const inflected = await decide(db, answer({ action: 'remove_entry', target: 'кава' }), day, 'кави сьогодні не було');
    expect(inflected.kind).toBe('confirm');
  });

  it('refuses an amount no entry can hold', async () => {
    const eggs = answer({ action: 'edit_entry', target: 'канапка', qty: 1500, unit: 'pcs' });
    expect(await decide(db, eggs, await logged())).toEqual({ kind: 'refuse', why: 'tooMuch' });
  });

  it('refuses a cooked weight that does not fit the products', async () => {
    await product('Хліб', 250);
    const bread = { food: 'хліб', qty: 40, unit: 'g' as const, portion: null, grams_each: null };
    const dish = (cooked: number) => answer({ action: 'new_dish', dish_name: 'тост', items: [bread], cooked_weight_g: cooked });
    expect(await decide(db, dish(1100), [])).toEqual({ kind: 'refuse', why: 'badCooked' });
    expect(await decide(db, dish(5), [])).toEqual({ kind: 'refuse', why: 'badCooked' });
    expect((await decide(db, dish(35), [])).kind).toBe('confirm');
  });

  it('flags calories that the protein, fat and carbs do not add up to', () => {
    const values = (kcal: number) => ({ kcal_100g: kcal, protein_100g: 8, fat_100g: 10, carbs_100g: 14 });
    expect(macrosMismatch(values(166))).toBeNull(); // hummus: 178 from the macros
    expect(macrosMismatch(values(1660))).toBe(178);
    expect(macrosMismatch({ ...values(1660), fat_100g: null })).toBeNull();
  });
});
