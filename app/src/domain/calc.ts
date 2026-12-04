/**
 * All nutrition math lives here (docs/adr/0003-calculation-in-client.md): deterministic,
 * offline, covered by unit tests. Values are kept unrounded; round only for display or
 * when storing a snapshot.
 */
import { ageOn } from './dates';
import type { Activity, Goal, LogEntry, Nutrients, Per100, Profile, Sex } from './types';

export const ZERO: Nutrients = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: null };

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function forGrams(per100: Per100, grams: number): Nutrients {
  const k = grams / 100;
  return {
    kcal: per100.kcal_100g * k,
    protein: per100.protein_100g * k,
    fat: per100.fat_100g * k,
    carbs: per100.carbs_100g * k,
    fiber: per100.fiber_100g === null ? null : per100.fiber_100g * k,
  };
}

/** Fiber stays null only if no part has it: an unknown part is not counted as zero fiber. */
export function sum(parts: readonly Nutrients[]): Nutrients {
  return parts.reduce<Nutrients>(
    (acc, n) => ({
      kcal: acc.kcal + n.kcal,
      protein: acc.protein + n.protein,
      fat: acc.fat + n.fat,
      carbs: acc.carbs + n.carbs,
      fiber: n.fiber === null ? acc.fiber : (acc.fiber ?? 0) + n.fiber,
    }),
    ZERO,
  );
}

export function rounded(n: Nutrients): Nutrients {
  return {
    kcal: round1(n.kcal),
    protein: round1(n.protein),
    fat: round1(n.fat),
    carbs: round1(n.carbs),
    fiber: n.fiber === null ? null : round1(n.fiber),
  };
}

export interface RecipePart {
  per100: Per100;
  rawGrams: number;
}

/**
 * Nutrients per 100 g of the cooked dish. Cooking changes weight (water boils off), so the
 * whole pot's nutrients are divided by its cooked weight; without one, by the raw total.
 */
export function recipePer100(parts: readonly RecipePart[], cookedWeightG: number | null): Per100 {
  const total = sum(parts.map((p) => forGrams(p.per100, p.rawGrams)));
  const weight = cookedWeightG ?? parts.reduce((acc, p) => acc + p.rawGrams, 0);
  if (!(weight > 0)) {
    return { kcal_100g: 0, protein_100g: 0, fat_100g: 0, carbs_100g: 0, fiber_100g: null };
  }
  const k = 100 / weight;
  return {
    kcal_100g: total.kcal * k,
    protein_100g: total.protein * k,
    fat_100g: total.fat * k,
    carbs_100g: total.carbs * k,
    fiber_100g: total.fiber === null ? null : total.fiber * k,
  };
}

export function entryNutrients(e: Pick<LogEntry, 'kcal' | 'protein' | 'fat' | 'carbs' | 'fiber'>) {
  return { kcal: e.kcal, protein: e.protein, fat: e.fat, carbs: e.carbs, fiber: e.fiber };
}

export function totals(entries: readonly LogEntry[]): Nutrients {
  return sum(entries.filter((e) => e.deleted_at === null).map(entryNutrients));
}

// ---------- daily goal ----------

export const ACTIVITY_FACTOR: Record<Activity, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

/** Mifflin–St Jeor basal metabolic rate, kcal/day. */
export function bmr(sex: Sex, weightKg: number, heightCm: number, age: number): number {
  return 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === 'male' ? 5 : -161);
}

export const PROTEIN_G_PER_KG = 1.6;
export const FAT_SHARE = 0.3;

export interface GoalSuggestion {
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
}

/**
 * Maintenance calories (BMR × activity) and a simple macro split: protein 1.6 g/kg, fat 30 %
 * of calories, the rest carbohydrates. A starting point the user can edit.
 * Returns null while the profile is incomplete.
 */
export function suggestGoal(profile: Profile | null, day: string): GoalSuggestion | null {
  if (!profile) return null;
  const { sex, birth_date, height_cm, weight_kg, activity } = profile;
  if (!sex || !birth_date || !height_cm || !weight_kg || !activity) return null;

  const kcal = Math.round(bmr(sex, weight_kg, height_cm, ageOn(birth_date, day)) * ACTIVITY_FACTOR[activity]);
  const protein_g = Math.round(PROTEIN_G_PER_KG * weight_kg);
  const fat_g = Math.round((kcal * FAT_SHARE) / 9);
  const carbs_g = Math.max(0, Math.round((kcal - protein_g * 4 - fat_g * 9) / 4));
  return { kcal, protein_g, fat_g, carbs_g };
}

/** The goal in force on a day: the latest one that started on or before it. */
export function goalOn(goals: readonly Goal[], day: string): Goal | null {
  let best: Goal | null = null;
  for (const g of goals) {
    if (g.deleted_at !== null || g.valid_from > day) continue;
    if (best === null || g.valid_from > best.valid_from) best = g;
  }
  return best;
}

/** Used until the user sets their own goal in Settings: 2000 kcal, ~20/30/50 % Б/Ж/В. */
export const DEFAULT_GOAL = { kcal: 2000, protein_g: 100, fat_g: 67, carbs_g: 250 } as const;

export type DayGoal = Pick<Goal, 'kcal' | 'protein_g' | 'fat_g' | 'carbs_g'>;

/** The goal for a day: the user's own, or the default one. */
export function dailyGoal(goals: readonly Goal[], day: string): DayGoal {
  return goalOn(goals, day) ?? DEFAULT_GOAL;
}
