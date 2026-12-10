import type { TableName } from '@/shared/domain/types';

/** Data columns per table (besides the sync columns). */
export const COLUMNS: Record<TableName, readonly string[]> = {
  products: ['name', 'original_name', 'kcal_100g', 'protein_100g', 'fat_100g', 'carbs_100g',
    'fiber_100g', 'source', 'barcode', 'off_code', 'source_url'],
  product_aliases: ['product_id', 'alias'],
  recipes: ['name', 'kcal_100g', 'protein_100g', 'fat_100g', 'carbs_100g',
    'fiber_100g', 'cooked_weight_g'],
  recipe_items: ['recipe_id', 'product_id', 'grams'],
  portions: ['product_id', 'recipe_id', 'name', 'grams'],
  log_entries: ['day', 'meal', 'product_id', 'recipe_id', 'name_snapshot', 'grams', 'kcal',
    'protein', 'fat', 'carbs', 'fiber', 'source', 'parts'],
  goals: ['valid_from', 'kcal', 'protein_g', 'fat_g', 'carbs_g'],
  profile: ['sex', 'birth_date', 'height_cm', 'weight_kg', 'activity', 'goal', 'rate_kg_week',
    'target_weight_kg'],
};

export const SYNC_COLUMNS = ['id', 'created_at', 'updated_at', 'deleted_at', 'server_seq'] as const;
