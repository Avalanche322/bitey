import {
  bmr,
  forGrams,
  dailyGoal,
  DEFAULT_GOAL,
  goalOn,
  recipePer100,
  round1,
  rounded,
  suggestGoal,
  sum,
  totals,
} from './calc';
import { addDays, ageOn, localDay, mealForTime } from './dates';
import type { Goal, LogEntry, Per100, Profile } from './types';

const oats: Per100 = { kcal_100g: 370, protein_100g: 13, fat_100g: 7, carbs_100g: 60, fiber_100g: 10 };
const milk: Per100 = { kcal_100g: 60, protein_100g: 3.2, fat_100g: 3.2, carbs_100g: 4.7, fiber_100g: null };
const sync = { created_at: '', updated_at: '', deleted_at: null, server_seq: null };

describe('forGrams', () => {
  it('scales per-100 g values', () => {
    expect(forGrams(oats, 60)).toEqual({ kcal: 222, protein: 7.8, fat: 4.2, carbs: 36, fiber: 6 });
  });
  it('keeps unknown fiber unknown', () => {
    expect(forGrams(milk, 250).fiber).toBeNull();
  });
  it('zero grams is zero', () => {
    expect(forGrams(oats, 0).kcal).toBe(0);
  });
});

describe('sum', () => {
  it('adds nutrients and fiber that is known', () => {
    const total = sum([forGrams(oats, 60), forGrams(milk, 200)]);
    expect(rounded(total)).toEqual({ kcal: 342, protein: 14.2, fat: 10.6, carbs: 45.4, fiber: 6 });
  });
  it('is empty-safe', () => {
    expect(sum([])).toEqual({ kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: null });
  });
});

describe('recipePer100', () => {
  const parts = [
    { per100: oats, rawGrams: 100 },
    { per100: milk, rawGrams: 300 },
  ];
  it('divides by the cooked weight', () => {
    // 370 + 180 = 550 kcal in a 500 g pot
    expect(recipePer100(parts, 500).kcal_100g).toBeCloseTo(110);
  });
  it('falls back to the raw total weight', () => {
    expect(recipePer100(parts, null).kcal_100g).toBeCloseTo(137.5);
  });
  it('fiber of known parts only', () => {
    expect(recipePer100(parts, 500).fiber_100g).toBeCloseTo(2);
  });
  it('empty recipe is zero, not NaN', () => {
    expect(recipePer100([], null).kcal_100g).toBe(0);
  });
});

describe('totals', () => {
  const entry = (kcal: number, deleted: string | null = null): LogEntry => ({
    ...sync,
    deleted_at: deleted,
    id: String(kcal),
    day: '2026-12-04',
    meal: 'lunch',
    product_id: 'p',
    recipe_id: null,
    name_snapshot: 'x',
    grams: 100,
    kcal,
    protein: 1,
    fat: 1,
    carbs: 1,
    fiber: null,
    source: 'manual',
  });
  it('skips deleted entries', () => {
    expect(totals([entry(100), entry(250), entry(999, '2026-12-04T10:00:00Z')]).kcal).toBe(350);
  });
});

describe('goals', () => {
  it('Mifflin–St Jeor', () => {
    expect(bmr('male', 80, 180, 30)).toBe(1780);
    expect(bmr('female', 60, 165, 30)).toBeCloseTo(1320.25);
  });

  const profile: Profile = {
    ...sync,
    id: 'me',
    sex: 'male',
    birth_date: '1996-06-15',
    height_cm: 180,
    weight_kg: 80,
    activity: 'moderate',
  };
  it('suggests maintenance calories and macros', () => {
    const goal = suggestGoal(profile, '2026-12-04')!; // 30 years old
    expect(goal.kcal).toBe(Math.round(1780 * 1.55));
    expect(goal.protein_g).toBe(128);
    expect(goal.fat_g).toBe(Math.round((goal.kcal * 0.3) / 9));
    expect(goal.protein_g * 4 + goal.fat_g * 9 + goal.carbs_g * 4).toBeCloseTo(goal.kcal, -1);
  });
  it('needs a complete profile', () => {
    expect(suggestGoal({ ...profile, weight_kg: null }, '2026-12-04')).toBeNull();
    expect(suggestGoal(null, '2026-12-04')).toBeNull();
  });

  const goal = (id: string, valid_from: string, deleted_at: string | null = null): Goal => ({
    ...sync,
    id,
    deleted_at,
    valid_from,
    kcal: 2000,
    protein_g: 100,
    fat_g: 70,
    carbs_g: 250,
  });
  it('picks the latest goal that started by that day', () => {
    const goals = [goal('a', '2026-01-01'), goal('b', '2026-11-01'), goal('c', '2026-12-10'), goal('d', '2026-11-20', 'x')];
    expect(goalOn(goals, '2026-12-04')?.id).toBe('b');
    expect(goalOn(goals, '2026-12-10')?.id).toBe('c');
    expect(goalOn(goals, '2025-12-31')).toBeNull();
    expect(dailyGoal(goals, '2025-12-31')).toEqual(DEFAULT_GOAL);
    expect(dailyGoal(goals, '2026-12-04').kcal).toBe(goalOn(goals, '2026-12-04')!.kcal);
    expect(DEFAULT_GOAL.kcal).toBe(2000);
  });
});

describe('dates', () => {
  it('local day and arithmetic across month and year ends', () => {
    expect(localDay(new Date(2026, 11, 4, 23, 59))).toBe('2026-12-04');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('age has a birthday boundary', () => {
    expect(ageOn('1996-12-05', '2026-12-04')).toBe(29);
    expect(ageOn('1996-12-04', '2026-12-04')).toBe(30);
  });
  it('meal by time of day', () => {
    const at = (h: number) => mealForTime(new Date(2026, 0, 1, h));
    expect([at(7), at(12), at(18), at(23), at(2)]).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'snack']);
  });
  it('round1', () => {
    expect(round1(2.25)).toBe(2.3);
  });
});
