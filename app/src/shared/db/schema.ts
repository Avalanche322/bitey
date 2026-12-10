/**
 * Local SQLite schema: a mirror of the synced server tables plus a `dirty` flag (changed
 * here, not yet accepted by the server) and a key/value `meta` table (sync cursor, settings).
 *
 * No FOREIGN KEY clauses on purpose: pull delivers rows in server_seq order, so a child can
 * arrive before its parent (docs/adr/0002-offline-first-sync.md).
 *
 * Migrations are append-only; PRAGMA user_version stores how many have been applied.
 */
import type { Db } from './db';

const SYNC = `id TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  server_seq INTEGER,
  dirty INTEGER NOT NULL DEFAULT 0`;

export const MIGRATIONS: readonly string[] = [
  `
CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);

CREATE TABLE products (${SYNC},
  name TEXT NOT NULL,
  original_name TEXT,
  kcal_100g REAL NOT NULL,
  protein_100g REAL NOT NULL DEFAULT 0,
  fat_100g REAL NOT NULL DEFAULT 0,
  carbs_100g REAL NOT NULL DEFAULT 0,
  fiber_100g REAL,
  source TEXT NOT NULL DEFAULT 'manual',
  barcode TEXT,
  off_code TEXT,
  is_favorite INTEGER NOT NULL DEFAULT 0);
CREATE INDEX ix_products_barcode ON products (barcode);

CREATE TABLE product_aliases (${SYNC},
  product_id TEXT NOT NULL,
  alias TEXT NOT NULL);
CREATE INDEX ix_product_aliases_product_id ON product_aliases (product_id);

CREATE TABLE recipes (${SYNC},
  name TEXT NOT NULL,
  cooked_weight_g REAL,
  is_favorite INTEGER NOT NULL DEFAULT 0);

CREATE TABLE recipe_items (${SYNC},
  recipe_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  raw_grams REAL NOT NULL);
CREATE INDEX ix_recipe_items_recipe_id ON recipe_items (recipe_id);

CREATE TABLE portions (${SYNC},
  product_id TEXT,
  recipe_id TEXT,
  name TEXT NOT NULL,
  grams REAL NOT NULL);
CREATE INDEX ix_portions_product_id ON portions (product_id);
CREATE INDEX ix_portions_recipe_id ON portions (recipe_id);

CREATE TABLE log_entries (${SYNC},
  day TEXT NOT NULL,
  meal TEXT NOT NULL,
  product_id TEXT,
  recipe_id TEXT,
  name_snapshot TEXT NOT NULL,
  grams REAL NOT NULL,
  kcal REAL NOT NULL,
  protein REAL NOT NULL,
  fat REAL NOT NULL,
  carbs REAL NOT NULL,
  fiber REAL,
  source TEXT NOT NULL DEFAULT 'manual');
CREATE INDEX ix_log_entries_day ON log_entries (day);

CREATE TABLE goals (${SYNC},
  valid_from TEXT NOT NULL,
  kcal INTEGER NOT NULL,
  protein_g INTEGER NOT NULL,
  fat_g INTEGER NOT NULL,
  carbs_g INTEGER NOT NULL);

CREATE TABLE profile (${SYNC},
  sex TEXT,
  birth_date TEXT,
  height_cm REAL,
  weight_kg REAL,
  activity TEXT);
`,
  // 2: what the personal calorie norm aims for (docs/adr/0009-calorie-norm.md).
  `
ALTER TABLE profile ADD COLUMN goal TEXT;
ALTER TABLE profile ADD COLUMN rate_kg_week REAL;
ALTER TABLE profile ADD COLUMN target_weight_kg REAL;
`,
  // 3: where the values of a product found on the web were read (docs/adr/0010-web-search.md).
  `
ALTER TABLE products ADD COLUMN source_url TEXT;
`,
  // 4: a dish typed with its values per 100 g, without ingredients.
  `
ALTER TABLE recipes ADD COLUMN kcal_100g REAL;
ALTER TABLE recipes ADD COLUMN protein_100g REAL;
ALTER TABLE recipes ADD COLUMN fat_100g REAL;
ALTER TABLE recipes ADD COLUMN carbs_100g REAL;
ALTER TABLE recipes ADD COLUMN fiber_100g REAL;
`,
  // 5: products and dishes became one base for all users (docs/adr/0011-shared-foods.md): pull
  // everything again once, to get what others added before this version.
  `
DELETE FROM meta WHERE key = 'sync_cursor';
`,
  // 6: favorites removed: in a shared base they were everyone's at once.
  `
ALTER TABLE products DROP COLUMN is_favorite;
ALTER TABLE recipes DROP COLUMN is_favorite;
`,
  // 7: a dish is a name and its values per 100 g; ingredients and the cooked weight go.
  `
DROP TABLE recipe_items;
ALTER TABLE recipes DROP COLUMN cooked_weight_g;
UPDATE recipes SET kcal_100g = COALESCE(kcal_100g, 0), protein_100g = COALESCE(protein_100g, 0),
  fat_100g = COALESCE(fat_100g, 0), carbs_100g = COALESCE(carbs_100g, 0)
  WHERE kcal_100g IS NULL OR protein_100g IS NULL OR fat_100g IS NULL OR carbs_100g IS NULL;
`,
  // 8: a dish may be put together from products, optionally (server migration 0014): its
  // ingredients and the weight of the cooked dish. The values per 100 g stay what is logged.
  `
ALTER TABLE recipes ADD COLUMN cooked_weight_g REAL;
CREATE TABLE recipe_items (${SYNC},
  recipe_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  grams REAL NOT NULL);
CREATE INDEX ix_recipe_items_recipe_id ON recipe_items (recipe_id);
`,
  // 9: a dish logged once with other ingredients keeps them (server migration 0015), as JSON.
  `
ALTER TABLE log_entries ADD COLUMN parts TEXT;
`,
];

export async function migrate(db: Db): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  const applied = row?.user_version ?? 0;
  for (let i = applied; i < MIGRATIONS.length; i++) {
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[i]);
      await db.execAsync(`PRAGMA user_version = ${i + 1}`);
    });
  }
}
