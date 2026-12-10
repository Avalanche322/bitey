/**
 * The add chat: the user describes food in words, the app answers with what it understood
 * (my foods, grams, kcal) and logs it once confirmed. With a server its LLM reads the whole
 * message and decides what it asks for (`/act`, see act.ts): log food, change or remove a logged
 * entry, create a product or a dish. Without one, or when it can't be reached, the phone's own
 * rules only log food (`sendLocally`). Speech goes to the server's Whisper first and then the
 * same way as typed text.
 *
 * The conversation is the user's history: it stays when the chat is closed and when the app
 * restarts (kept in the local `meta` table, wiped with the rest on sign-out), until «Видалити».
 */
import { useCallback, useEffect, useState } from 'react';

import { searchCatalog, serverUnreachable } from '@/shared/api/catalog';
import type { CatalogProduct } from '@/shared/api/client';
import { forGrams, sum } from '@/shared/domain/calc';
import { applyChange, planAction, type Change, type Plan } from './act';
import { mealForTime } from '@/shared/domain/dates';
import { amountInGrams, mealFromText, parsePhrase, type PhraseItem } from '@/shared/domain/parse';
import type { LogSource, Meal } from '@/shared/domain/types';
import { entriesForDay, foodById, logItems, searchMine, type Food } from '@/shared/db/queries';
import { getMeta, setMeta } from '@/shared/db/repo';
import { newId } from '@/shared/db/ids';
import { useDraft } from '@/shared/lib/draft';
import { useDb } from '@/shared/db/hooks';
import { amountFor, resolveItems } from './phrase';
import { adoptCatalog } from '@/features/foods/save-food';
import { useSync } from '@/features/sync/provider';
import { kcal, mealLabel } from '@/shared/ui/format';
import { strings } from '@/shared/i18n';

export interface ChatItem {
  key: string;
  item: PhraseItem;
  food: Food | null;
  grams: number;
  guessed: boolean;
  portion?: string;
  alternatives: Food[];
  /**
   * The food is Open Food Facts' best guess, not one of mine yet: the card says to check it,
   * and logging saves it into my products.
   */
  offer?: CatalogProduct;
}

export type Message =
  | { id: string; from: 'user'; text: string }
  | { id: string; from: 'bot'; kind: 'text'; text: string }
  /** The server is working on it («Розбираю…»); replaced by the answer. */
  | { id: string; from: 'bot'; kind: 'pending'; text: string }
  | { id: string; from: 'bot'; kind: 'items'; meal: Meal; source: LogSource; items: ChatItem[]; saved: boolean }
  /** A change to confirm: written only on «Так» (`status` done), or left (cancelled). */
  | {
      id: string;
      from: 'bot';
      kind: 'confirm';
      change: Change;
      status: 'ask' | 'done' | 'cancelled' | 'gone';
      /** Entries of a removal (or a repeat) the user tapped to leave as they are. */
      keep?: string[];
    }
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
export type ConfirmMessage = Extract<Message, { kind: 'confirm' }>;

export const HISTORY_KEY = 'chat_history';
/** The newest messages kept; older ones drop off. */
export const MAX_HISTORY = 200;

/**
 * What is kept of the conversation: no «Розбираю…» lines (their request is gone after a
 * restart) and no search still loading, only the last MAX_HISTORY messages.
 */
export function toHistory(list: readonly Message[]): Message[] {
  return list
    .filter((m) => !(m.from === 'bot' && m.kind === 'pending'))
    .map((m) => (m.from === 'bot' && m.kind === 'search' && m.loading ? { ...m, loading: false } : m))
    .slice(-MAX_HISTORY);
}

function readHistory(raw: string | null): Message[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    return Array.isArray(list) ? toHistory(list as Message[]) : [];
  } catch {
    return [];
  }
}

/** A user message and everything that answered it, up to the next user message. */
function exchange(list: readonly Message[], userId: string): Message[] {
  const from = list.findIndex((m) => m.id === userId);
  if (from < 0) return [];
  const next = list.findIndex((m, k) => k > from && m.from === 'user');
  const part = list.slice(from, next < 0 ? undefined : next);
  // Search cards answer an item of this exchange even when they come later.
  const replies = new Set(part.map((m) => m.id));
  return [...part, ...list.filter((m) => m.from === 'bot' && m.kind === 'search' && replies.has(m.replyId) && !part.includes(m))];
}

const withoutExchange = (list: readonly Message[], userId: string) => {
  const gone = new Set(exchange(list, userId).map((m) => m.id));
  return list.filter((m) => !gone.has(m.id));
};

/** The items with the one under `key` changed (or removed, when `change` gives null). */
export function changeItem(items: readonly ChatItem[], key: string, change: (i: ChatItem) => ChatItem | null): ChatItem[] {
  return items.flatMap((i) => {
    if (i.key !== key) return [i];
    const changed = change(i);
    return changed ? [changed] : [];
  });
}

export function itemsTotal(items: readonly ChatItem[]) {
  return sum(items.filter((i) => i.food).map((i) => forGrams(i.food!.per100, i.grams)));
}

const wholeItem = (food: Food): PhraseItem => ({ words: food.name, qty: null, unit: null });

/** A catalog product shown in the chat before it is saved; `id` is the one it will get. */
function offeredFood(c: CatalogProduct, id = newId()): Food {
  return {
    kind: 'product',
    id,
    name: c.name_uk ?? c.name,
    per100: {
      kcal_100g: c.kcal_100g,
      protein_100g: c.protein_100g,
      fat_100g: c.fat_100g,
      carbs_100g: c.carbs_100g,
      fiber_100g: c.fiber_100g,
    },
  };
}

export function useChat(day: string) {
  const db = useDb();
  const draft = useDraft();
  const sync = useSync();
  // The last sync found the server out of reach: don't wait for its timeout (a phrase's is
  // minutes), go straight to the offline way. The next sync that gets through brings it back.
  const api = sync.state === 'offline' ? null : sync.api;
  /** Used without a server: working on the phone is the normal way, not worth a note. */
  const local = sync.state === 'local';
  const [messages, setMessages] = useState<Message[]>([]);
  const [meal, setMeal] = useState<Meal>(mealForTime());
  /** The user message being corrected: the next send replaces it and its answer. */
  const [editing, setEditing] = useState<string | null>(null);
  /** The history is read once; nothing is written back before that. */
  const [loaded, setLoaded] = useState(false);
  /** Counts foods put into the chat by other screens (scanner, product card): each opens it. */
  const [arrived, setArrived] = useState(0);

  useEffect(() => {
    let live = true;
    void getMeta(db, HISTORY_KEY).then((raw) => {
      if (!live) return;
      // Anything said while the history was being read goes after it.
      setMessages((now) => [...readHistory(raw), ...now]);
      setLoaded(true);
    });
    return () => {
      live = false;
    };
  }, [db]);

  useEffect(() => {
    if (loaded) void setMeta(db, HISTORY_KEY, JSON.stringify(toHistory(messages)));
  }, [db, loaded, messages]);

  const patch = useCallback((id: string, change: (m: Message) => Message) => {
    setMessages((list) => list.map((m) => (m.id === id ? change(m) : m)));
  }, []);

  const patchItem = useCallback(
    (replyId: string, key: string, change: (i: ChatItem) => ChatItem | null) =>
      patch(replyId, (m) =>
        m.from === 'bot' && m.kind === 'items'
          ? { ...m, items: changeItem(m.items, key, change) }
          : m,
      ),
    [patch],
  );

  /** Look a food up and show the options; `auto`: take Open Food Facts' best match at once. */
  const search = useCallback(
    async (replyId: string, itemKey: string, query: string, auto = true) => {
      const id = newId();
      setMessages((list) => [
        // A new search for the item replaces its old card.
        ...list.filter((m) => !(m.from === 'bot' && m.kind === 'search' && m.replyId === replyId && m.itemKey === itemKey)),
        { id, from: 'bot', kind: 'search', replyId, itemKey, query, mine: [], catalog: [], loading: true, error: null, done: false },
      ]);
      const mine = await searchMine(db, query);
      let catalog: CatalogProduct[] = [];
      let error: string | null = null;
      try {
        // Through the server, or straight to Open Food Facts when it is out of reach.
        const resp = await searchCatalog(db, api, query);
        catalog = resp.items;
        if (resp.direct && !local) error = strings().catalog.directNote;
        else if (!resp.off_available) error = strings().chat.offUnavailable;
      } catch (e) {
        error = (e as Error).message;
      }
      // Nothing of mine: take Open Food Facts' best match right away, marked to check. The
      // search card stays hidden until the user asks for other options.
      const best = auto && !mine.length ? catalog.find((c) => !c.adopted_product_id) : undefined;
      patch(id, (m) =>
        m.from === 'bot' && m.kind === 'search' ? { ...m, mine, catalog, loading: false, error, done: !!best } : m,
      );
      if (best) {
        patchItem(replyId, itemKey, (i) =>
          i.food ? i : { ...i, food: offeredFood(best), offer: best, ...amountInGrams(i.item, '', []) },
        );
      }
    },
    [api, db, local, patch, patchItem],
  );

  /** Show the search results for an item again, to pick something else. */
  const showOptions = useCallback(
    (replyId: string, itemKey: string) =>
      setMessages((list) => {
        const card = list.find(
          (m): m is SearchMessage => m.from === 'bot' && m.kind === 'search' && m.replyId === replyId && m.itemKey === itemKey,
        );
        // Move it to the end, where the user is looking.
        return card ? [...list.filter((m) => m !== card), { ...card, done: false }] : list;
      }),
    [],
  );

  const pending = useCallback((text: string) => {
    const id = newId();
    setMessages((list) => [...list, { id, from: 'bot', kind: 'pending', text }]);
    return () => setMessages((list) => list.filter((m) => m.id !== id));
  }, []);

  const say = useCallback(
    (text: string) => setMessages((list) => [...list, { id: newId(), from: 'bot', kind: 'text', text }]),
    [],
  );

  /** Foods as an items card to check and log; unknown words are looked up right away. */
  const showFoods = useCallback(
    async (foods: PhraseItem[], replyMeal: Meal, source: LogSource) => {
      const resolved = await resolveItems(db, foods);
      if (!resolved.length) return say(strings().chat.notUnderstood);
      const replyId = newId();
      const items: ChatItem[] = resolved.map((r) => ({ key: newId(), ...r }));
      setMessages((list) => [...list, { id: replyId, from: 'bot', kind: 'items', meal: replyMeal, source, items, saved: false }]);
      // Mine first, then Open Food Facts.
      for (const i of items.filter((x) => !x.food)) await search(replyId, i.key, i.item.words);
    },
    [db, say, search],
  );

  /**
   * Without the server the phone's own rules read the message, and only to log food: the meal
   * words, then the parser. When there should be a server, it says so: its guesses on long
   * phrases are worse than the model's.
   */
  const sendLocally = useCallback(
    async (text: string, source: LogSource) => {
      if (!local) say(strings().chat.parsedLocally);
      const said = mealFromText(text);
      if (said.meal) setMeal(said.meal);
      await showFoods(parsePhrase(said.rest), said.meal ?? meal, source);
    },
    [local, meal, say, showFoods],
  );

  /**
   * The server's model reads the message with the day's entries and decides. A model that
   * answered with an error is not replaced by the phone's rules (2026-12-05: waiting for the
   * model is better); only a server out of reach is.
   */
  const send = useCallback(
    async (raw: string, source: LogSource = 'manual') => {
      const text = raw.trim();
      if (!text) return;
      setMessages((list) => [...(editing ? withoutExchange(list, editing) : list), { id: newId(), from: 'user', text }]);
      setEditing(null);
      if (!api) return sendLocally(text, source);
      const done = pending(strings().chat.parsing);
      let plan: Plan;
      try {
        // The day's entries, also those not synced yet: what a change or a removal may name.
        const entries = await entriesForDay(db, day);
        const answer = await api.act(text, entries.map((e) => e.name_snapshot));
        plan = await planAction(db, answer, entries, text, day);
      } catch (e) {
        done();
        if (serverUnreachable(e)) return sendLocally(text, source);
        return say(strings().chat.modelFailed((e as Error).message));
      }
      done();
      if (plan.kind === 'refuse') return say(strings().chat.act.refused[plan.why]);
      if (plan.kind === 'confirm') {
        const change = plan.change;
        setMessages((list) => [...list, { id: newId(), from: 'bot', kind: 'confirm', change, status: 'ask' }]);
        return;
      }
      if (plan.meal) setMeal(plan.meal);
      await showFoods(plan.foods, plan.meal ?? meal, source);
    },
    [api, day, db, editing, meal, pending, say, sendLocally, showFoods],
  );

  /** «Так» on a change card: it is written now. */
  const confirm = useCallback(
    async (m: ConfirmMessage) => {
      if (m.status !== 'ask') return;
      // Entries tapped out of a removal or a repeat are left as they are.
      const c = m.change;
      const left = (e: { id: string }) => !m.keep?.includes(e.id);
      const change = c.type === 'remove' ? { ...c, entries: c.entries.filter(left) } : c.type === 'repeat' ? { ...c, entries: c.entries.filter(left) } : c;
      if ((change.type === 'remove' || change.type === 'repeat') && !change.entries.length) return;
      const ok = await applyChange(db, change);
      patch(m.id, (x) => (x.from === 'bot' && x.kind === 'confirm' ? { ...x, status: ok ? 'done' : 'gone' } : x));
    },
    [db, patch],
  );

  /** A removal or a repeat of several entries: tap one to leave it out, again to take it back. */
  const toggleKeep = useCallback(
    (m: ConfirmMessage, entryId: string) =>
      patch(m.id, (x) => {
        if (x.from !== 'bot' || x.kind !== 'confirm' || x.status !== 'ask') return x;
        const keep = x.keep ?? [];
        return { ...x, keep: keep.includes(entryId) ? keep.filter((k) => k !== entryId) : [...keep, entryId] };
      }),
    [patch],
  );

  const cancel = useCallback(
    (m: ConfirmMessage) =>
      patch(m.id, (x) => (x.from === 'bot' && x.kind === 'confirm' && x.status === 'ask' ? { ...x, status: 'cancelled' } : x)),
    [patch],
  );

  /** Whether a user message can still be corrected: nothing from its answer is logged yet. */
  const canEdit = useCallback(
    (id: string) =>
      !exchange(messages, id).some(
        (m) => m.from === 'bot' && ((m.kind === 'items' && m.saved) || (m.kind === 'confirm' && m.status === 'done')),
      ),
    [messages],
  );

  /**
   * A recording (local m4a) as text, or null. The text goes into the input field to check and
   * correct before sending: speech recognition does mishear food names.
   */
  const transcribe = useCallback(
    async (uri: string): Promise<string | null> => {
      if (!api) {
        say(strings().chat.voiceNeedsServer);
        return null;
      }
      const done = pending(strings().chat.recognizing);
      try {
        const text = (await api.transcribe(uri)).text.trim();
        if (!text) say(strings().chat.heardNothing);
        return text || null;
      } catch (e) {
        say(strings().chat.voiceFailed((e as Error).message));
        return null;
      } finally {
        done();
      }
    },
    [api, pending, say],
  );

  /** Put `food` in place of an item, keeping the amount the user said. */
  const pick = useCallback(
    async (replyId: string, key: string, food: Food, item: PhraseItem) => {
      const amount = await amountFor(db, item, food);
      patchItem(replyId, key, (i) => {
        const others = [i.offer ? null : i.food, ...i.alternatives].filter((f): f is Food => !!f && f.id !== food.id);
        return { ...i, food, ...amount, alternatives: others, offer: undefined };
      });
      setMessages((list) =>
        list.map((m) =>
          m.from === 'bot' && m.kind === 'search' && m.replyId === replyId && m.itemKey === key ? { ...m, done: true } : m,
        ),
      );
    },
    [db, patchItem],
  );

  /** Another Open Food Facts product for an item: shown right away, saved on «Записати». */
  const pickCatalog = useCallback(
    async (replyId: string, key: string, c: CatalogProduct, item: PhraseItem) => {
      if (c.adopted_product_id) {
        const mine = await foodById(db, 'product', c.adopted_product_id);
        if (mine) return pick(replyId, key, mine, item);
      }
      patchItem(replyId, key, (i) => ({
        ...i,
        food: offeredFood(c),
        offer: c,
        ...amountInGrams(i.item, '', []),
        alternatives: i.offer ? i.alternatives : [i.food, ...i.alternatives].filter((f): f is Food => !!f),
      }));
      setMessages((list) =>
        list.map((m) =>
          m.from === 'bot' && m.kind === 'search' && m.replyId === replyId && m.itemKey === key ? { ...m, done: true } : m,
        ),
      );
    },
    [db, patchItem, pick],
  );

  const save = useCallback(
    async (reply: ItemsMessage) => {
      const items: ChatItem[] = [];
      // Open Food Facts guesses become my products now, so the log points at something real.
      for (const i of reply.items.filter((x) => x.food && x.grams > 0)) {
        items.push(i.offer ? { ...i, food: await adoptCatalog(db, i.offer, i.food!.id, i.item.words) } : i);
      }
      if (!items.length) return;
      await logItems(
        db,
        items.map((i) => ({ key: i.key, food: i.food!, grams: i.grams })),
        day,
        reply.meal,
        reply.source,
      );
      patch(reply.id, (m) =>
        m.from === 'bot' && m.kind === 'items'
          ? { ...m, saved: true, items: m.items.map((i) => ({ ...i, offer: undefined })) }
          : m,
      );
      const total = itemsTotal(items).kcal;
      setMessages((list) => [
        ...list,
        { id: newId(), from: 'bot', kind: 'text', text: strings().chat.loggedTo(mealLabel(reply.meal), kcal(total)) },
      ]);
    },
    [day, db, patch],
  );

  // Foods that other screens put into the draft (product card, scanner) come back here as a
  // new answer to confirm.
  const { items: incoming, source: incomingSource, clear: clearDraft } = draft;
  useEffect(() => {
    if (!incoming.length) return;
    clearDraft();
    // The draft is filled by another screen; it is drained into the chat once, then cleared.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setArrived((n) => n + 1);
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
  }, [incoming, incomingSource, clearDraft, meal]);

  /** Opening or closing the chat: the meal for new answers; the history stays. */
  const start = useCallback((nextMeal?: Meal) => {
    setEditing(null);
    setMeal(nextMeal ?? mealForTime());
  }, []);

  /** «Видалити»: the whole history goes (logged food stays in the diary). */
  const clear = useCallback(() => {
    setMessages([]);
    setEditing(null);
  }, []);

  const setGrams = useCallback(
    (replyId: string, key: string, grams: number) =>
      patchItem(replyId, key, (i) => ({ ...i, grams, guessed: false, portion: undefined })),
    [patchItem],
  );
  const remove = useCallback((replyId: string, key: string) => patchItem(replyId, key, () => null), [patchItem]);

  return { messages, arrived, meal, editing, setEditing, canEdit, send, confirm, cancel, toggleKeep, transcribe, search, showOptions, pick, pickCatalog, save, start, clear, setGrams, remove };
}

export type Chat = ReturnType<typeof useChat>;
