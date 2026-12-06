/**
 * All nutrition math lives here (docs/adr/0003-calculation-in-client.md): deterministic,
 * offline, covered by unit tests. Values are kept unrounded; round only for display or
 * when storing a snapshot.
 */
import { ageOn } from './dates';
import type { Activity, Goal, LogEntry, Nutrients, Per100, Profile, Recipe, Sex, WeightGoal } from './types';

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

/** Values a dish was given by hand, per 100 g, or null when they are counted from ingredients. */
export function typedPer100(
  r: Pick<Recipe, 'kcal_100g' | 'protein_100g' | 'fat_100g' | 'carbs_100g' | 'fiber_100g'>,
): Per100 | null {
  if (r.kcal_100g === null) return null;
  return {
    kcal_100g: r.kcal_100g,
    protein_100g: r.protein_100g ?? 0,
    fat_100g: r.fat_100g ?? 0,
    carbs_100g: r.carbs_100g ?? 0,
    fiber_100g: r.fiber_100g,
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

// ---------- personal norm (docs/adr/0009-calorie-norm.md) ----------

/** ~7700 kcal per kg of body fat (Wishnofsky). Overstates long-term loss; fine as a start. */
export const KCAL_PER_KG = 7700;
/** Lowest daily norm without medical supervision (NIH/NHLBI 1998). */
export const KCAL_FLOOR: Record<Sex, number> = { female: 1200, male: 1500 };
/** Deficit is at most this share of maintenance calories. */
export const MAX_DEFICIT_SHARE = 0.25;
/** Pace is at most this share of body weight a week (Helms et al. 2014). */
export const MAX_WEEKLY_LOSS_SHARE = 0.01;
/** Default pace when the profile has a goal but no pace yet. */
export const DEFAULT_RATE: Record<WeightGoal, number> = { lose: 0.5, maintain: 0, gain: 0.25 };
/** Protein, g per kg of reference weight (ISSN 2017: 1.4–2.0 g/kg). */
export const PROTEIN_G_PER_KG: Record<WeightGoal, number> = { lose: 1.8, maintain: 1.4, gain: 1.6 };
/** Fat: a share of calories (AMDR 20–35 %), but not below FAT_MIN_G_PER_KG. */
export const FAT_SHARE = 0.27;
export const FAT_MIN_G_PER_KG = 0.7;
/** Carbohydrates below the RDA (130 g, the brain's glucose need) get a warning. */
export const CARBS_MIN_G = 130;
/** Fiber: 14 g per 1000 kcal (IOM adequate intake). */
export const FIBER_G_PER_1000_KCAL = 14;
/** BMI thresholds (WHO): below UNDERWEIGHT losing is not offered; above OBESE protein uses
 * the weight at REFERENCE_BMI, so it is not inflated by fat mass. */
export const BMI_UNDERWEIGHT = 18.5;
export const BMI_OBESE = 30;
export const REFERENCE_BMI = 25;
export const ADULT_AGE = 18;

/** Why the plan differs from what was asked: shown to the user next to the result. */
export type PlanWarning =
  | 'minor' // under 18: the formulas are for adults, only maintenance
  | 'underweight' // BMI < 18.5: no losing
  | 'rate_capped' // pace above 1 % of body weight a week
  | 'deficit_capped' // deficit above 25 % of maintenance
  | 'floor' // the norm was raised to the safe minimum
  | 'low_carbs'; // carbohydrates below 130 g

export interface GoalPlan {
  age: number;
  bmi: number;
  bmr: number;
  tdee: number;
  goal: WeightGoal; // after the safety rules
  /** kcal a day below (negative) or above maintenance, after the limits. */
  delta: number;
  /** The pace the norm actually gives, kg a week. */
  rateKgWeek: number;
  kcal: number;
  protein_g: number;
  fat_g: number;
  carbs_g: number;
  fiber_g: number;
  /** Weeks to the target weight at this pace, or null without one. */
  weeksToTarget: number | null;
  warnings: PlanWarning[];
}

const round10 = (v: number) => Math.round(v / 10) * 10;

/**
 * The daily norm for the profile: Mifflin–St Jeor BMR × activity, minus or plus the pace in
 * kcal, kept within safe limits, and the Б/Ж/В split for the goal.
 * Returns null while the profile lacks sex, birth date, height, weight or activity.
 */
export function planGoal(profile: Profile | null, day: string): GoalPlan | null {
  if (!profile) return null;
  const { sex, birth_date, height_cm, weight_kg, activity } = profile;
  if (!sex || !birth_date || !height_cm || !weight_kg || !activity) return null;

  const warnings: PlanWarning[] = [];
  const age = ageOn(birth_date, day);
  const heightM = height_cm / 100;
  const bmi = weight_kg / (heightM * heightM);
  const base = bmr(sex, weight_kg, height_cm, age);
  const tdee = base * ACTIVITY_FACTOR[activity];

  let goal: WeightGoal = profile.goal ?? 'maintain';
  if (goal !== 'maintain' && age < ADULT_AGE) {
    goal = 'maintain';
    warnings.push('minor');
  } else if (goal === 'lose' && bmi < BMI_UNDERWEIGHT) {
    goal = 'maintain';
    warnings.push('underweight');
  }

  let rate = goal === 'maintain' ? 0 : (profile.rate_kg_week ?? DEFAULT_RATE[goal]);
  if (rate > weight_kg * MAX_WEEKLY_LOSS_SHARE) {
    rate = weight_kg * MAX_WEEKLY_LOSS_SHARE;
    warnings.push('rate_capped');
  }
  let change = (rate * KCAL_PER_KG) / 7;

  let kcal = tdee;
  if (goal === 'gain') {
    kcal = tdee + change;
  } else if (goal === 'lose') {
    if (change > tdee * MAX_DEFICIT_SHARE) {
      change = tdee * MAX_DEFICIT_SHARE;
      warnings.push('deficit_capped');
    }
    // Never below BMR or the absolute minimum, but never above maintenance either.
    const floor = Math.min(Math.max(base, KCAL_FLOOR[sex]), tdee);
    kcal = tdee - change;
    if (kcal < floor) {
      kcal = floor;
      warnings.push('floor');
    }
  }
  // The pace comes from the exact norm: rounding to 10 kcal should not move the target date.
  const delta = goal === 'maintain' ? 0 : kcal - tdee;
  const rateKgWeek = (Math.abs(delta) * 7) / KCAL_PER_KG;
  kcal = round10(kcal);

  const refWeight = bmi > BMI_OBESE ? REFERENCE_BMI * heightM * heightM : weight_kg;
  const protein_g = Math.round(PROTEIN_G_PER_KG[goal] * refWeight);
  const fat_g = Math.round(Math.max((kcal * FAT_SHARE) / 9, FAT_MIN_G_PER_KG * refWeight));
  const carbs_g = Math.max(0, Math.round((kcal - protein_g * 4 - fat_g * 9) / 4));
  if (carbs_g < CARBS_MIN_G) warnings.push('low_carbs');
  const fiber_g = Math.round((kcal * FIBER_G_PER_1000_KCAL) / 1000);

  const target = profile.target_weight_kg;
  const toGo = target === null ? 0 : goal === 'lose' ? weight_kg - target : goal === 'gain' ? target - weight_kg : 0;
  const weeksToTarget = toGo > 0 && rateKgWeek > 0 ? Math.ceil(toGo / rateKgWeek) : null;

  return {
    age, bmi, bmr: base, tdee, goal, delta, rateKgWeek,
    kcal, protein_g, fat_g, carbs_g, fiber_g, weeksToTarget, warnings,
  };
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
