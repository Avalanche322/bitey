/** @jest-environment node */
import type { Db } from './db';
import {
  copyMeal,
  entriesForDay,
  goals,
  logItems,
  productByBarcode,
  productFood,
  profile,
  recentItems,
  saveGoal,
  searchMine,
} from './queries';
import {
  applyRemote,
  countDirty,
  dirtyRows,
  getById,
  getMeta,
  list,
  markPushed,
  nextTimestamp,
  save,
  saveAll,
  setMeta,
  softDelete,
} from './repo';
import { MIGRATIONS, migrate } from './schema';
import { openTestDb } from './testing';

const dish = { kcal_100g: 120, protein_100g: 4, fat_100g: 2, carbs_100g: 20, fiber_100g: null, cooked_weight_g: null };

let db: Db & { close(): void };
beforeEach(async () => {
  db = await openTestDb();
});
afterEach(() => db.close());

const oats = {
  name: 'Вівсянка',
  original_name: 'Płatki owsiane',
  kcal_100g: 370,
  protein_100g: 13,
  fat_100g: 7,
  carbs_100g: 60,
  fiber_100g: 10,
  source: 'manual' as const,
  barcode: '5900000000001',
  off_code: null, source_url: null,
};

describe('local writes', () => {
  it('save creates a dirty row with client id and timestamps', async () => {
    const p = await save(db, 'products', oats, new Date('2026-12-04T08:00:00Z'));
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(p.created_at).toBe('2026-12-04T08:00:00.000Z');
    expect(p.barcode).toBe('5900000000001');
    expect(await countDirty(db)).toBe(1);
  });

  it('an edit gets a strictly later updated_at even with a clock behind', async () => {
    const p = await save(db, 'products', oats, new Date('2026-12-04T08:00:00Z'));
    const edited = await save(db, 'products', { ...oats, id: p.id, name: 'Овес' }, new Date('2026-12-04T07:00:00Z'));
    expect(edited.updated_at > p.updated_at).toBe(true);
    expect(edited.created_at).toBe(p.created_at);
  });

  it('soft delete hides the row but keeps it for sync', async () => {
    const p = await save(db, 'products', oats);
    await softDelete(db, 'products', [p.id]);
    expect(await list(db, 'products')).toEqual([]);
    expect((await getById(db, 'products', p.id))?.deleted_at).not.toBeNull();
  });

  it('saveAll is atomic', async () => {
    await expect(
      saveAll(db, [
        { table: 'products', draft: oats },
        { table: 'products', draft: { ...oats, name: null as unknown as string } }, // NOT NULL
      ]),
    ).rejects.toThrow();
    expect(await list(db, 'products')).toEqual([]);
  });

  it('nextTimestamp', () => {
    expect(nextTimestamp(null, new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:00.000Z');
    expect(nextTimestamp('2026-01-01T00:00:05.000Z', new Date('2026-01-01T00:00:00Z'))).toBe('2026-01-01T00:00:05.001Z');
  });
});

describe('sync bookkeeping', () => {
  it('pulls everything again once after foods became shared (migration 5)', async () => {
    await setMeta(db, 'sync_cursor', '120');
    await db.execAsync(MIGRATIONS[4]);
    expect(await getMeta(db, 'sync_cursor')).toBeNull();

    await setMeta(db, 'sync_cursor', '130');
    await migrate(db); // already applied: kept
    expect(await getMeta(db, 'sync_cursor')).toBe('130');
  });

  it('markPushed clears dirty only for the version that was pushed', async () => {
    const p = await save(db, 'products', oats);
    const pushed = (await dirtyRows(db, 'products', 10))[0];
    await save(db, 'products', { ...oats, id: p.id, name: 'Змінено під час push' });
    await markPushed(db, 'products', p.id, pushed.updated_at, 7);
    expect(await countDirty(db)).toBe(1);

    const latest = (await dirtyRows(db, 'products', 10))[0];
    await markPushed(db, 'products', p.id, latest.updated_at, 8);
    expect(await countDirty(db)).toBe(0);
    expect((await getById(db, 'products', p.id))?.server_seq).toBe(8);
  });

  const remote = (over: Record<string, unknown> = {}) => ({
    id: '11111111-1111-4111-8111-111111111111',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00.123456Z',
    deleted_at: null,
    server_seq: 5,
    ...oats,
    ...over,
  });

  it('applyRemote inserts and normalizes timestamps', async () => {
    expect(await applyRemote(db, 'products', remote())).toBe('inserted');
    const p = await getById(db, 'products', remote().id);
    expect(p?.updated_at).toBe('2026-12-01T10:00:00.123Z');
    expect(p?.barcode).toBe('5900000000001');
    expect(await countDirty(db)).toBe(0);
  });

  it('a newer unsynced local edit beats an older server row', async () => {
    await applyRemote(db, 'products', remote());
    await save(db, 'products', { ...oats, id: remote().id, name: 'Моє' });
    expect(await applyRemote(db, 'products', remote({ name: 'Сервер' }))).toBe('kept_local');
    expect((await getById(db, 'products', remote().id))?.name).toBe('Моє');
  });

  it('a newer server row beats a local edit', async () => {
    await save(db, 'products', { ...oats, id: remote().id, name: 'Моє' }, new Date('2026-12-01T09:00:00Z'));
    expect(await applyRemote(db, 'products', remote({ name: 'Сервер' }))).toBe('updated');
    expect((await getById(db, 'products', remote().id))?.name).toBe('Сервер');
    expect(await countDirty(db)).toBe(0);
  });
});

describe('queries', () => {
  it('searches names, original names and aliases case-insensitively in Cyrillic', async () => {
    const p = await save(db, 'products', oats);
    await save(db, 'product_aliases', { product_id: p.id, alias: 'геркулес' });
    await save(db, 'products', { ...oats, name: 'Молоко 2%', original_name: 'Mleko', barcode: null });
    await save(db, 'recipes', { name: 'Вівсяна каша', ...dish });

    expect((await searchMine(db, 'ГЕРКУЛЕС')).map((f) => f.name)).toEqual(['Вівсянка']);
    expect((await searchMine(db, 'mleko')).map((f) => f.name)).toEqual(['Молоко 2%']);
    expect((await searchMine(db, 'вівся')).map((f) => f.kind)).toEqual(['product', 'recipe']);
  });

  it('logs items with a nutrient snapshot and lists them by day', async () => {
    const p = await save(db, 'products', oats);
    await logItems(db, [{ key: 'a', food: productFood(p), grams: 60 }], '2026-12-04', 'breakfast', 'manual');
    const [entry] = await entriesForDay(db, '2026-12-04');
    expect(entry).toMatchObject({ product_id: p.id, kcal: 222, protein: 7.8, name_snapshot: 'Вівсянка' });

    // Editing the product later does not change what was eaten.
    await save(db, 'products', { ...oats, id: p.id, kcal_100g: 999 });
    expect((await entriesForDay(db, '2026-12-04'))[0].kcal).toBe(222);
  });

  it('a dish is found with its own values per 100 g', async () => {
    await save(db, 'recipes', { name: 'Каша', ...dish });
    const [food] = await searchMine(db, 'каша');
    expect(food).toMatchObject({ kind: 'recipe', per100: { kcal_100g: 120, carbs_100g: 20 } });
  });

  it('recent items, barcode lookup and copying a meal', async () => {
    const p = await save(db, 'products', oats);
    await logItems(db, [{ key: 'a', food: productFood(p), grams: 60 }], '2026-12-03', 'breakfast', 'manual');
    await logItems(db, [{ key: 'b', food: productFood(p), grams: 80 }], '2026-12-04', 'breakfast', 'manual');

    expect((await recentItems(db)).map((r) => r.grams)).toEqual([80]);
    expect((await productByBarcode(db, '5900000000001'))?.id).toBe(p.id);

    expect(await copyMeal(db, '2026-12-03', 'breakfast', '2026-12-05')).toBe(1);
    const [copy] = await entriesForDay(db, '2026-12-05');
    expect(copy).toMatchObject({ grams: 60, source: 'repeat', meal: 'breakfast' });
  });
});

describe('norm', () => {
  it('keeps the weight goal, pace and target in the profile', async () => {
    await save(db, 'profile', {
      sex: 'female', birth_date: '1996-06-15', height_cm: 165, weight_kg: 70, activity: 'moderate',
      goal: 'lose', rate_kg_week: 0.5, target_weight_kg: 63,
    });
    const me = (await profile(db))!;
    expect([me.goal, me.rate_kg_week, me.target_weight_kg]).toEqual(['lose', 0.5, 63]);
    expect((await dirtyRows(db, 'profile', 10))[0]).toMatchObject({ goal: 'lose', rate_kg_week: 0.5 });
  });

  it('saveGoal keeps one goal per start day and rounds it', async () => {
    await saveGoal(db, '2026-12-05', { kcal: 1650, protein_g: 126, fat_g: 50, carbs_g: 174 });
    await saveGoal(db, '2026-12-05', { kcal: 1700.4, protein_g: 120, fat_g: 55, carbs_g: 180 });
    await saveGoal(db, '2026-12-06', { kcal: 1800, protein_g: 120, fat_g: 55, carbs_g: 200 });
    const all = await goals(db);
    expect(all.map((g) => [g.valid_from, g.kcal])).toEqual([['2026-12-05', 1700], ['2026-12-06', 1800]]);
  });
});

describe('web finds', () => {
  it('a product read from a web page keeps its address and syncs it', async () => {
    const p = await save(db, 'products', {
      ...oats,
      name: 'Скір ванільний',
      source: 'web',
      source_url: 'https://maker.example/skyr',
    });
    expect((await getById(db, 'products', p.id))!.source_url).toBe('https://maker.example/skyr');
    expect((await dirtyRows(db, 'products', 10))[0]).toMatchObject({ source: 'web', source_url: 'https://maker.example/skyr' });
  });
});
