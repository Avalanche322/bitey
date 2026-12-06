import { kcal, mealLabel } from '@/shared/ui/format';

import { LANGS, language, setLanguage, strings } from './index';

/** Every leaf of a dictionary, as "path: value", functions called with sample arguments. */
function leaves(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') return [[path, String(value('x', 'y', 'z', 'w'))]];
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => leaves(v, `${path}.${k}`));
  return [];
}

afterEach(() => setLanguage('uk'));

describe('languages', () => {
  it('starts in Ukrainian', () => {
    expect(language()).toBe('uk');
    expect(strings().meals.breakfast).toBe('Сніданок');
  });

  it.each(Object.keys(LANGS) as (keyof typeof LANGS)[])('%s has the same keys and no empty text', (lang) => {
    const own = leaves(LANGS[lang]);
    expect(own.map(([p]) => p)).toEqual(leaves(LANGS.uk).map(([p]) => p));
    expect(own.filter(([, text]) => !text.trim())).toEqual([]);
  });

  it('switches labels and number format', () => {
    expect(kcal(1128)).toMatch(/^1\s128$/);
    setLanguage('en');
    expect(mealLabel('breakfast')).toBe('Breakfast');
    expect(kcal(1128)).toBe('1,128');
  });
});
