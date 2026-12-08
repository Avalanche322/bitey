import { amountInGrams, isPhrase, matchedWords, mealFromText, parsePhrase, stem } from './parse';

describe('parsePhrase', () => {
  it('splits items and reads amounts before or after the food', () => {
    expect(parsePhrase('2 яйця і вівсянка 60 г')).toEqual([
      { words: 'яйця', qty: 2, unit: null },
      { words: 'вівсянка', qty: 60, unit: 'g' },
    ]);
    expect(parsePhrase('200 г сиру, банан')).toEqual([
      { words: 'сиру', qty: 200, unit: 'g' },
      { words: 'банан', qty: null, unit: null },
    ]);
  });

  it('understands glued units, decimals with a comma, kilograms and millilitres', () => {
    expect(parsePhrase('рис 150г')).toEqual([{ words: 'рис', qty: 150, unit: 'g' }]);
    expect(parsePhrase('курка 0,25 кг')).toEqual([{ words: 'курка', qty: 0.25, unit: 'kg' }]);
    expect(parsePhrase('кава з молоком 250 мл')).toEqual([{ words: 'кава з молоком', qty: 250, unit: 'ml' }]);
  });

  it('understands number words, halves and pieces', () => {
    expect(parsePhrase('два яйця та пів банана')).toEqual([
      { words: 'яйця', qty: 2, unit: null },
      { words: 'банана', qty: 0.5, unit: null },
    ]);
    expect(parsePhrase('півтори порції борщу')).toEqual([{ words: 'борщу', qty: 1.5, unit: 'portion' }]);
    expect(parsePhrase('½ авокадо + 3 шт печива')).toEqual([
      { words: 'авокадо', qty: 0.5, unit: null },
      { words: 'печива', qty: 3, unit: 'pcs' },
    ]);
    expect(parsePhrase('1 ½ склянки молока')).toEqual([{ words: 'склянки молока', qty: 1.5, unit: null }]);
  });

  it('treats a unit without a number as one', () => {
    expect(parsePhrase('порція борщу')).toEqual([{ words: 'борщу', qty: 1, unit: 'portion' }]);
  });

  it('ignores empty pieces and apostrophe variants', () => {
    expect(parsePhrase(' , хліб,, ')).toEqual([{ words: 'хліб', qty: null, unit: null }]);
    expect(parsePhrase('п’ять горіхів')).toEqual([{ words: 'горіхів', qty: 5, unit: null }]);
    expect(parsePhrase('')).toEqual([]);
  });
});

describe('matching', () => {
  it('stems inflected words to a common prefix', () => {
    expect(stem('вівсянки')).toBe(stem('вівсянка'));
    expect('яйце'.startsWith(stem('яйця'))).toBe(true);
    expect(stem('рис')).toBe('рис');
  });

  it('counts query words found in a food name', () => {
    expect(matchedWords('вівсянки', 'Вівсянка (моя порція)')).toBe(1);
    expect(matchedWords('яйця', 'Яйце куряче')).toBe(1);
    expect(matchedWords('кава з молоком', 'Кава з молоком')).toBe(3);
    expect(matchedWords('борщу', 'Вівсянка')).toBe(0);
  });

  it('tells a description from a plain search', () => {
    expect(isPhrase('вівсянка')).toBe(false);
    expect(isPhrase('вівсянка 60 г')).toBe(true);
    expect(isPhrase('банан, яблуко')).toBe(true);
  });
});

describe('amountInGrams', () => {
  const egg = [{ name: '1 шт', grams: 55 }];
  const milk = [{ name: 'склянка', grams: 250 }, { name: 'чашка', grams: 200 }];

  it('takes grams and litres as they are', () => {
    expect(amountInGrams({ words: 'рис', qty: 150, unit: 'g' }, '', [])).toEqual({ grams: 150, guessed: false });
    expect(amountInGrams({ words: 'кефір', qty: 0.5, unit: 'l' }, '', [])).toEqual({ grams: 500, guessed: false });
  });

  it('counts small numbers in portions and large ones in grams', () => {
    expect(amountInGrams({ words: 'яйця', qty: 2, unit: null }, '', egg)).toEqual({ grams: 110, guessed: false, portion: '1 шт' });
    expect(amountInGrams({ words: 'вівсянка', qty: 60, unit: null }, '', egg)).toEqual({ grams: 60, guessed: false });
  });

  it('uses a portion named in the phrase', () => {
    expect(amountInGrams({ words: 'склянки молока', qty: 1.5, unit: null }, 'склянки', milk)).toEqual({
      grams: 375,
      guessed: false,
      portion: 'склянка',
    });
    expect(amountInGrams({ words: 'борщу', qty: 2, unit: 'portion' }, '', [{ name: 'тарілка', grams: 350 }]).grams).toBe(700);
  });

  it('falls back to my first portion, then to a guess', () => {
    expect(amountInGrams({ words: 'молоко', qty: null, unit: null }, '', milk)).toEqual({ grams: 250, guessed: false, portion: 'склянка' });
    expect(amountInGrams({ words: 'банан', qty: null, unit: null }, '', [])).toEqual({ grams: 100, guessed: true });
    expect(amountInGrams({ words: 'банан', qty: 2, unit: null }, '', [])).toEqual({ grams: 200, guessed: true });
  });

  it("uses the model's estimate of one piece only when I have no portion", () => {
    const toast = { words: 'тост', qty: 3, unit: 'pcs' as const, each: 30 };
    expect(amountInGrams(toast, '', [])).toEqual({ grams: 90, guessed: true });
    expect(amountInGrams(toast, '', [{ name: '1 шт', grams: 25 }])).toEqual({ grams: 75, guessed: false, portion: '1 шт' });
    expect(amountInGrams({ words: 'масло', qty: null, unit: null, each: 5 }, '', [])).toEqual({ grams: 5, guessed: true });
    expect(amountInGrams({ words: 'борщ', qty: 1, unit: 'portion', each: 320 }, '', [])).toEqual({ grams: 320, guessed: true });
    expect(amountInGrams({ words: 'рис', qty: 150, unit: 'g', each: 200 }, '', [])).toEqual({ grams: 150, guessed: false });
  });

  it('counts whole dishes by their cooked weight when the dish has no portions', () => {
    const one = { words: 'канапка', qty: 1, unit: 'pcs' as const, each: 60 };
    expect(amountInGrams(one, '', [], 110)).toEqual({ grams: 110, guessed: false, portion: 'шт' });
    expect(amountInGrams({ words: 'канапки', qty: 2, unit: null, each: 60 }, '', [], 110).grams).toBe(220);
    // A portion of mine still wins, and no count means no whole pot of soup.
    expect(amountInGrams(one, '', [{ name: 'половинка', grams: 55 }], 110).grams).toBe(55);
    expect(amountInGrams({ words: 'борщ', qty: null, unit: null, each: 300 }, '', [], 3000)).toEqual({ grams: 300, guessed: true });
    expect(amountInGrams({ words: 'борщ', qty: 1, unit: 'portion', each: 300 }, '', [], 3000).grams).toBe(300);
  });
});

describe('mealFromText', () => {
  it('takes the meal out of the description', () => {
    expect(mealFromText('на обід 2 яйця і вівсянка')).toEqual({ meal: 'lunch', rest: '2 яйця і вівсянка' });
    expect(mealFromText('Сніданок: кава, банан')).toEqual({ meal: 'breakfast', rest: 'кава, банан' });
    expect(mealFromText('банан на перекус')).toEqual({ meal: 'snack', rest: 'банан' });
    expect(mealFromText('вечеряла рисом 150 г')).toEqual({ meal: 'dinner', rest: 'рисом 150 г' });
  });

  it('leaves text without a meal alone', () => {
    expect(mealFromText('2 яйця')).toEqual({ meal: null, rest: '2 яйця' });
    expect(mealFromText('обідній суп')).toEqual({ meal: null, rest: 'обідній суп' });
  });
});
