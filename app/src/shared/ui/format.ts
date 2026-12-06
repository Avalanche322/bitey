import type { Meal } from '@/shared/domain/types';
import { locale, strings } from '@/shared/i18n';

export const mealLabel = (meal: Meal): string => strings().meals[meal];

const formats = new Map<string, Intl.NumberFormat>();
/** A number in the current language's style, with at most `digits` decimals. */
export function decimal(n: number, digits = 1): string {
  const key = `${locale()}/${digits}`;
  let nf = formats.get(key);
  if (!nf) formats.set(key, (nf = new Intl.NumberFormat(locale(), { maximumFractionDigits: digits })));
  return nf.format(n);
}

export const kcal = (n: number) => decimal(Math.round(n), 0);
export const grams = (n: number) => decimal(n, 1);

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
  const label = date.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'long' });
  return day === today ? strings().today(label) : label;
}
