import { changeItem, MAX_HISTORY, toHistory, type ChatItem, type Message } from './use-chat';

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

describe('toHistory', () => {
  it('keeps the conversation without «Розбираю…» lines and loading searches', () => {
    const list: Message[] = [
      { id: '1', from: 'user', text: '2 яйця' },
      { id: '2', from: 'bot', kind: 'pending', text: 'Розбираю…' },
      { id: '3', from: 'bot', kind: 'search', replyId: 'r', itemKey: 'k', query: 'сир', mine: [], catalog: [], loading: true, error: null, done: false },
    ];
    expect(toHistory(list)).toEqual([list[0], { ...list[2], loading: false }]);
  });

  it('keeps only the newest messages', () => {
    const many: Message[] = Array.from({ length: MAX_HISTORY + 5 }, (_, k) => ({ id: String(k), from: 'user' as const, text: 'x' }));
    const kept = toHistory(many);
    expect(kept).toHaveLength(MAX_HISTORY);
    expect(kept[0].id).toBe('5');
  });
});
