import type { Meal } from '@/shared/domain/types';

export const MEAL_LABEL: Record<Meal, string> = {
  breakfast: 'Сніданок',
  lunch: 'Обід',
  dinner: 'Вечеря',
  snack: 'Перекуси',
};

const nf = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });

export const kcal = (n: number) => nf.format(Math.round(n));
export const grams = (n: number) => nf1.format(n);

/** "2,5" and "2.5" both mean 2.5; empty or invalid is null. */
export function parseNumber(text: string): number | null {
  const n = Number(text.replace(',', '.').replace(/\s/g, ''));
  return text.trim() !== '' && Number.isFinite(n) ? n : null;
}

export function numberText(n: number | null | undefined): string {
  return n === null || n === undefined ? '' : String(Math.round(n * 10) / 10);
}

export function dayTitle(day: string, today: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const label = date.toLocaleDateString('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' });
  return day === today ? `Сьогодні, ${label}` : label;
}
