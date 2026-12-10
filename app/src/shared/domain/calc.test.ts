import {
  bmr,
  dishFromParts,
  forGrams,
  dailyGoal,
  DEFAULT_GOAL,
  goalOn,
  round1,
  rounded,
  planGoal,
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

describe('dishFromParts', () => {
  const parts = [{ per100: oats, grams: 60 }, { per100: milk, grams: 200 }];
  it('divides the pot by the sum of the ingredients', () => {
    const dish = dishFromParts(parts, null);
    expect(dish.rawGrams).toBe(260);
    expect(dish.weight).toBe(260);
    expect(Math.round(dish.total.kcal)).toBe(342);
    expect(round1(dish.per100!.kcal_100g)).toBe(131.5);
  });
  it('divides by the cooked weight when given', () => {
    const dish = dishFromParts(parts, 300);
    expect(dish.weight).toBe(300);
    expect(round1(dish.per100!.kcal_100g)).toBe(114);
    expect(round1(dish.per100!.fiber_100g!)).toBe(2);
  });
  it('has no values per 100 g without ingredients', () => {
    expect(dishFromParts([], null).per100).toBeNull();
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
    parts: null,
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

  const woman: Profile = {
    ...sync,
    id: 'me',
    sex: 'female',
    birth_date: '1996-06-15', // 30 on the day below
    height_cm: 165,
    weight_kg: 70,
    activity: 'moderate',
    goal: 'lose',
    rate_kg_week: 0.5,
    target_weight_kg: 63,
  };
  const day = '2026-12-04';

  it('plans losing 0.5 kg a week: BMR × activity − 550 kcal, and Б/Ж/В for losing', () => {
    const plan = planGoal(woman, day)!;
    expect(plan.age).toBe(30);
    expect(plan.bmr).toBeCloseTo(1420.25); // 700 + 1031.25 − 150 − 161
    expect(plan.tdee).toBeCloseTo(2201.39, 1); // × 1.55
    expect(plan.kcal).toBe(1650); // 2201 − 550, rounded to 10
    expect(plan.protein_g).toBe(126); // 1.8 g/kg
    expect(plan.fat_g).toBe(50); // 27 % of calories
    expect(plan.carbs_g).toBe(174); // the rest
    expect(plan.fiber_g).toBe(23); // 14 g per 1000 kcal
    expect(plan.rateKgWeek).toBeCloseTo(0.5, 1);
    expect(plan.weeksToTarget).toBe(14); // 7 kg at 0.5 kg a week
    expect(plan.warnings).toEqual([]);
  });

  const man: Profile = { ...woman, sex: 'male', height_cm: 180, weight_kg: 80, goal: 'maintain', rate_kg_week: null, target_weight_kg: null };

  it('maintenance is BMR × activity with 1.4 g/kg protein', () => {
    const plan = planGoal(man, day)!;
    expect(plan.kcal).toBe(2760); // 1780 × 1.55 = 2759
    expect(plan.delta).toBe(0);
    expect(plan.protein_g).toBe(112);
    expect(plan.fat_g).toBe(83);
    expect(plan.carbs_g).toBe(391);
    expect(plan.weeksToTarget).toBeNull();
  });

  it('gaining adds the pace in kcal and uses 1.6 g/kg protein', () => {
    const plan = planGoal({ ...man, goal: 'gain', rate_kg_week: 0.25, target_weight_kg: 85 }, day)!;
    expect(plan.kcal).toBe(3030); // 2759 + 275
    expect(plan.protein_g).toBe(128);
    expect(plan.weeksToTarget).toBe(20);
  });

  it('a missing goal means maintenance, a missing pace the default one', () => {
    expect(planGoal({ ...man, goal: null }, day)!.kcal).toBe(2760);
    expect(planGoal({ ...woman, rate_kg_week: null }, day)!.kcal).toBe(1650);
  });

  it('caps the pace at 1 % of body weight a week', () => {
    const plan = planGoal({ ...man, weight_kg: 70, activity: 'very_active', goal: 'lose', rate_kg_week: 0.75 }, day)!;
    expect(plan.warnings).toEqual(['rate_capped']);
    expect(plan.rateKgWeek).toBeCloseTo(0.7); // 770 kcal a day
  });

  it('caps the deficit at 25 % of maintenance and never goes below the floor', () => {
    // 50 years, 160 cm, 60 kg, sitting: BMR 1189, maintenance 1427, 1 % = 0.6 kg a week
    const small: Profile = { ...woman, birth_date: '1976-01-01', height_cm: 160, weight_kg: 60, activity: 'sedentary', rate_kg_week: 0.75 };
    const plan = planGoal(small, day)!;
    expect(plan.warnings).toEqual(expect.arrayContaining(['rate_capped', 'deficit_capped', 'floor']));
    expect(plan.kcal).toBe(1200);
    expect(plan.fat_g).toBe(42); // 0.7 g/kg beats 27 % of 1200 kcal
    expect(plan.warnings).toContain('low_carbs'); // 98 g
  });

  it('men never go below 1500 kcal', () => {
    const plan = planGoal({ ...man, birth_date: '1966-01-01', weight_kg: 70, height_cm: 170, activity: 'sedentary', goal: 'lose', rate_kg_week: 0.5 }, day)!;
    expect(plan.kcal).toBe(1500);
    expect(plan.warnings).toContain('floor');
  });

  it('never plans above maintenance when maintenance is under the floor', () => {
    const tiny: Profile = { ...woman, birth_date: '1966-01-01', height_cm: 150, weight_kg: 48, activity: 'sedentary' };
    const plan = planGoal(tiny, day)!;
    expect(plan.kcal).toBe(Math.round(plan.tdee / 10) * 10);
    expect(plan.kcal).toBeLessThan(1200);
  });

  it('does not offer losing to an underweight person or anyone under 18', () => {
    const thin = planGoal({ ...woman, weight_kg: 48 }, day)!; // BMI 17.6
    expect(thin.goal).toBe('maintain');
    expect(thin.warnings).toContain('underweight');
    const teen = planGoal({ ...woman, birth_date: '2010-01-01' }, day)!;
    expect(teen.goal).toBe('maintain');
    expect(teen.warnings).toContain('minor');
  });

  it('with BMI over 30 protein is for the weight at BMI 25', () => {
    const plan = planGoal({ ...man, weight_kg: 120, height_cm: 170, goal: 'lose' }, day)!;
    expect(plan.protein_g).toBe(130); // 1.8 × 72.25 kg, not × 120
  });

  it('needs a complete profile', () => {
    expect(planGoal({ ...woman, weight_kg: null }, day)).toBeNull();
    expect(planGoal(null, day)).toBeNull();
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
