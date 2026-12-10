/** Row types mirror server/app/schemas.py (the *Read schemas). Timestamps are ISO 8601 UTC. */

export type Meal = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEALS: readonly Meal[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export type LogSource = 'manual' | 'barcode' | 'repeat' | 'voice';
/** web: values read from a web page and checked by the user (docs/adr/0010-web-search.md). */
export type ProductSource = 'manual' | 'off' | 'web';
export type Sex = 'male' | 'female';
export type Activity = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type WeightGoal = 'lose' | 'maintain' | 'gain';

export interface Nutrients {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number | null;
}

export interface Per100 {
  kcal_100g: number;
  protein_100g: number;
  fat_100g: number;
  carbs_100g: number;
  fiber_100g: number | null;
}

export interface SyncFields {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  server_seq: number | null;
}

export interface Product extends SyncFields, Per100 {
  name: string;
  original_name: string | null;
  source: ProductSource;
  barcode: string | null;
  off_code: string | null;
  /** The page the values were read from, for source 'web'. */
  source_url: string | null;
}

export interface ProductAlias extends SyncFields {
  product_id: string;
  alias: string;
}

/**
 * A dish: a name and its values per 100 g, which is what is logged. The weight of one piece is a
 * portion «шт». It may be put together from products (RecipeItem), which only count the values.
 */
export interface Recipe extends SyncFields {
  name: string;
  kcal_100g: number;
  protein_100g: number;
  fat_100g: number;
  carbs_100g: number;
  fiber_100g: number | null;
  /** Weight of the cooked dish when it differs from the sum of its ingredients; null: the sum. */
  cooked_weight_g: number | null;
}

/** An ingredient of a dish, optional: a product and how many grams of it go in. */
export interface RecipeItem extends SyncFields {
  recipe_id: string;
  product_id: string;
  grams: number;
}

export interface Portion extends SyncFields {
  product_id: string | null;
  recipe_id: string | null;
  name: string;
  grams: number;
}

export interface LogEntry extends SyncFields {
  day: string; // YYYY-MM-DD, local day
  meal: Meal;
  product_id: string | null;
  recipe_id: string | null;
  name_snapshot: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number | null;
  source: LogSource;
  /** A dish made another way this time: what it was made of, JSON of `EntryParts` (dish-variant.ts). */
  parts: string | null;
}

export interface Goal extends SyncFields {
  valid_from: string; // YYYY-MM-DD
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
}

export interface Profile extends SyncFields {
  sex: Sex | null;
  birth_date: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  activity: Activity | null;
  goal: WeightGoal | null;
  rate_kg_week: number | null; // kg a week, for lose and gain
  target_weight_kg: number | null;
}

export interface TableRows {
  products: Product;
  product_aliases: ProductAlias;
  recipes: Recipe;
  recipe_items: RecipeItem;
  portions: Portion;
  log_entries: LogEntry;
  goals: Goal;
  profile: Profile;
}

export type TableName = keyof TableRows;

/** Parents first: the order rows are pushed in (matches SYNC_MODELS on the server). */
export const SYNC_TABLES: readonly TableName[] = [
  'products',
  'product_aliases',
  'recipes',
  'recipe_items',
  'portions',
  'log_entries',
  'goals',
  'profile',
];

/** What a caller provides when saving: sync fields are filled in by the repository. */
export type Draft<T extends SyncFields> = Omit<T, keyof SyncFields> & { id?: string };
