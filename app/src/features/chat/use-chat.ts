/**
 * The add chat: the user describes food in words, the app answers with what it understood
 * (my foods, grams, kcal) and logs it once confirmed. The server's LLM splits the phrase into
 * foods; when the server is out of reach or too slow, the app's own parser does. Speech goes
 * to the server's Whisper first and then the same way as typed text.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { CatalogProduct } from '@/api/client';
import { forGrams, sum } from '@/domain/calc';
import { mealForTime } from '@/domain/dates';
import { mealFromText, parsePhrase, type PhraseItem } from '@/domain/parse';
import type { LogSource, Meal } from '@/domain/types';
import { logItems, searchMine, type Food } from '@/db/queries';
import { newId } from '@/db/ids';
import { useDraft } from '@/features/draft';
import { useDb } from '@/features/hooks';
import { amountFor, fromServer, resolveItems } from '@/features/phrase';
import { useSync } from '@/sync/provider';
import { kcal, MEAL_LABEL } from '@/ui/format';

export interface ChatItem {
  key: string;
  item: PhraseItem;
  food: Food | null;
  grams: number;
  guessed: boolean;
  portion?: string;
  alternatives: Food[];
}

export type Message =
  | { id: string; from: 'user'; text: string }
  | { id: string; from: 'bot'; kind: 'text'; text: string }
  /** The server is working on it («Розбираю…»); replaced by the answer. */
  | { id: string; from: 'bot'; kind: 'pending'; text: string }
  | { id: string; from: 'bot'; kind: 'items'; meal: Meal; source: LogSource; items: ChatItem[]; saved: boolean }
  | {
      id: string;
      from: 'bot';
      kind: 'search';
      replyId: string;
      itemKey: string;
      query: string;
      mine: Food[];
      catalog: CatalogProduct[];
      loading: boolean;
      error: string | null;
      done: boolean;
    };

export type ItemsMessage = Extract<Message, { kind: 'items' }>;
export type SearchMessage = Extract<Message, { kind: 'search' }>;

export function itemsTotal(items: readonly ChatItem[]) {
  return sum(items.filter((i) => i.food).map((i) => forGrams(i.food!.per100, i.grams)));
}

const wholeItem = (food: Food): PhraseItem => ({ words: food.name, qty: null, unit: null });

export function useChat(day: string) {
  const db = useDb();
  const draft = useDraft();
  const { api } = useSync();
  const [messages, setMessages] = useState<Message[]>([]);
  const [meal, setMeal] = useState<Meal>(mealForTime());
  // The latest messages for callbacks that run later (after another screen returns).
  const latest = useRef<Message[]>([]);
  useEffect(() => {
    latest.current = messages;
  }, [messages]);
  // Where a food picked on another screen (Open Food Facts card) should go.
  const target = useRef<{ replyId: string; itemKey: string } | null>(null);

  const patch = useCallback((id: string, change: (m: Message) => Message) => {
    setMessages((list) => list.map((m) => (m.id === id ? change(m) : m)));
  }, []);

  const patchItem = useCallback(
    (replyId: string, key: string, change: (i: ChatItem) => ChatItem | null) =>
      patch(replyId, (m) =>
        m.from === 'bot' && m.kind === 'items'
          ? { ...m, items: m.items.map(change).filter((i): i is ChatItem => i !== null) }
          : m,
      ),
    [patch],
  );

  const search = useCallback(
    async (replyId: string, itemKey: string, query: string) => {
      const id = newId();
      setMessages((list) => [
        ...list,
        { id, from: 'bot', kind: 'search', replyId, itemKey, query, mine: [], catalog: [], loading: true, error: null, done: false },
      ]);
      const mine = await searchMine(db, query);
      let catalog: CatalogProduct[] = [];
      let error: string | null = null;
      if (!api) error = 'Немає зв’язку із сервером — показано лише ваші продукти';
      else {
        try {
          const resp = await api.catalogSearch(query);
          catalog = resp.items;
          if (!resp.off_available) error = 'Open Food Facts недоступний — показано збережене';
        } catch (e) {
          error = (e as Error).message;
        }
      }
      patch(id, (m) => (m.from === 'bot' && m.kind === 'search' ? { ...m, mine, catalog, loading: false, error } : m));
    },
    [api, db, patch],
  );

  const pending = useCallback((text: string) => {
    const id = newId();
    setMessages((list) => [...list, { id, from: 'bot', kind: 'pending', text }]);
    return () => setMessages((list) => list.filter((m) => m.id !== id));
  }, []);

  /** Foods of a phrase: the server's LLM, or the local parser if the server can't answer. */
  const split = useCallback(
    async (phrase: string): Promise<PhraseItem[]> => {
      if (!api || !phrase) return parsePhrase(phrase);
      const done = pending('Розбираю…');
      try {
        const items = fromServer((await api.parse(phrase)).items);
        return items.length ? items : parsePhrase(phrase);
      } catch {
        return parsePhrase(phrase);
      } finally {
        done();
      }
    },
    [api, pending],
  );

  const send = useCallback(
    async (raw: string, source: LogSource = 'manual') => {
      const text = raw.trim();
      if (!text) return;
      const said = mealFromText(text);
      const replyMeal = said.meal ?? meal;
      if (said.meal) setMeal(said.meal);
      setMessages((list) => [...list, { id: newId(), from: 'user', text }]);
      const resolved = await resolveItems(db, await split(said.rest));
      if (!resolved.length) {
        setMessages((list) => [
          ...list,
          { id: newId(), from: 'bot', kind: 'text', text: 'Не зрозумів, що саме. Напишіть продукт і кількість, напр. «2 яйця».' },
        ]);
        return;
      }
      const replyId = newId();
      const items: ChatItem[] = resolved.map((r) => ({ key: newId(), ...r }));
      setMessages((list) => [...list, { id: replyId, from: 'bot', kind: 'items', meal: replyMeal, source, items, saved: false }]);
      // Unknown words: look them up right away, mine first, then Open Food Facts.
      for (const i of items.filter((x) => !x.food)) await search(replyId, i.key, i.item.words);
    },
    [db, meal, search, split],
  );

  /** A recording (local m4a): the server turns it into text, then it is sent like typed text. */
  const sendVoice = useCallback(
    async (uri: string) => {
      const say = (text: string) => setMessages((list) => [...list, { id: newId(), from: 'bot', kind: 'text', text }]);
      if (!api) {
        say('Голос розпізнає сервер, а зв’язку з ним немає. Опишіть їжу текстом.');
        return;
      }
      const done = pending('Слухаю…');
      let text: string;
      try {
        text = (await api.transcribe(uri)).text;
      } catch (e) {
        done();
        say(`Не вдалося розпізнати голос: ${(e as Error).message}`);
        return;
      }
      done();
      if (!text.trim()) say('Нічого не почув. Спробуйте ще раз ближче до мікрофона.');
      else await send(text, 'voice');
    },
    [api, pending, send],
  );

  /** Put `food` in place of an item, keeping the amount the user said. */
  const pick = useCallback(
    async (replyId: string, key: string, food: Food, item: PhraseItem) => {
      const amount = await amountFor(db, item, food);
      patchItem(replyId, key, (i) => {
        const others = [i.food, ...i.alternatives].filter((f): f is Food => !!f && f.id !== food.id);
        return { ...i, food, ...amount, alternatives: others };
      });
      setMessages((list) =>
        list.map((m) =>
          m.from === 'bot' && m.kind === 'search' && m.replyId === replyId && m.itemKey === key ? { ...m, done: true } : m,
        ),
      );
    },
    [db, patchItem],
  );

  const openCatalog = useCallback((replyId: string, itemKey: string, p: CatalogProduct) => {
    target.current = { replyId, itemKey };
    router.push({
      pathname: '/product',
      params: p.adopted_product_id ? { id: p.adopted_product_id, add: '1' } : { code: p.code, add: '1' },
    });
  }, []);

  const save = useCallback(
    async (reply: ItemsMessage) => {
      const items = reply.items.filter((i) => i.food && i.grams > 0);
      if (!items.length) return;
      await logItems(
        db,
        items.map((i) => ({ key: i.key, food: i.food!, grams: i.grams })),
        day,
        reply.meal,
        reply.source,
      );
      patch(reply.id, (m) => (m.from === 'bot' && m.kind === 'items' ? { ...m, saved: true } : m));
      const total = itemsTotal(items).kcal;
      setMessages((list) => [
        ...list,
        { id: newId(), from: 'bot', kind: 'text', text: `Записано: ${MEAL_LABEL[reply.meal].toLowerCase()}, ${kcal(total)} ккал.` },
      ]);
    },
    [day, db, patch],
  );

  // Foods that other screens put into the draft (product card, scanner) come back here:
  // into the item they were searched for, or as a new answer to confirm.
  const { items: incoming, source: incomingSource, clear: clearDraft } = draft;
  useEffect(() => {
    if (!incoming.length) return;
    clearDraft();
    const to = target.current;
    target.current = null;
    const reply = to && latest.current.find((m): m is ItemsMessage => m.id === to.replyId && m.from === 'bot' && m.kind === 'items');
    const item = to && reply?.items.find((i) => i.key === to.itemKey);
    if (to && item) {
      void pick(to.replyId, to.itemKey, incoming[0].food, item.item);
      return;
    }
    setMessages((list) => [
      ...list,
      {
        id: newId(),
        from: 'bot',
        kind: 'items',
        meal,
        source: incomingSource,
        saved: false,
        items: incoming.map((d) => ({
          key: newId(),
          item: wholeItem(d.food),
          food: d.food,
          grams: d.grams,
          guessed: false,
          alternatives: [],
        })),
      },
    ]);
  }, [incoming, incomingSource, clearDraft, meal, pick]);

  const reset = useCallback((nextMeal?: Meal) => {
    setMessages([]);
    setMeal(nextMeal ?? mealForTime());
    target.current = null;
  }, []);

  const setGrams = useCallback(
    (replyId: string, key: string, grams: number) =>
      patchItem(replyId, key, (i) => ({ ...i, grams, guessed: false, portion: undefined })),
    [patchItem],
  );
  const remove = useCallback((replyId: string, key: string) => patchItem(replyId, key, () => null), [patchItem]);

  return { messages, meal, send, sendVoice, search, pick, openCatalog, save, reset, setGrams, remove };
}

export type Chat = ReturnType<typeof useChat>;
