import { changeItem, type ChatItem } from './use-chat';

const item = (key: string, words: string, grams: number): ChatItem => ({
  key,
  item: { words, qty: null, unit: null },
  food: null,
  grams,
  guessed: true,
  alternatives: [],
});

describe('changeItem', () => {
  const items = [item('a', 'хліб', 30), item('b', 'ковбаса', 25), item('c', 'сир', 10)];

  it('changes only the item with that key', () => {
    // Real use (2026-12-05): the bread's catalog match landed on every food of the phrase.
    const out = changeItem(items, 'a', (i) => ({ ...i, grams: 60 }));
    expect(out.map((i) => i.grams)).toEqual([60, 25, 10]);
  });

  it('removes only the item with that key', () => {
    expect(changeItem(items, 'b', () => null).map((i) => i.key)).toEqual(['a', 'c']);
  });

  it('leaves the list as it is for an unknown key', () => {
    expect(changeItem(items, 'x', () => null)).toEqual(items);
  });
});
