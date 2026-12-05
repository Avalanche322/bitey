/**
 * "Перевірка запису": what is about to be logged. Every way of adding food (search, recent,
 * barcode, repeat, and later voice) fills this list; nothing reaches the log without it.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { localDay, mealForTime } from '@/shared/domain/dates';
import type { LogSource, Meal } from '@/shared/domain/types';
import type { DraftItem, Food } from '@/shared/db/queries';
import { newId } from '@/shared/db/ids';

interface DraftState {
  day: string;
  meal: Meal;
  source: LogSource;
  items: DraftItem[];
  start(day: string, meal?: Meal): void;
  setMeal(meal: Meal): void;
  add(food: Food, grams: number, source?: LogSource): void;
  update(key: string, grams: number): void;
  remove(key: string): void;
  clear(): void;
}

const DraftContext = createContext<DraftState | null>(null);

export function DraftProvider({ children }: { children: ReactNode }) {
  const [day, setDay] = useState(localDay());
  const [meal, setMeal] = useState<Meal>(mealForTime());
  const [source, setSource] = useState<LogSource>('manual');
  const [items, setItems] = useState<DraftItem[]>([]);

  const start = useCallback((d: string, m?: Meal) => {
    setDay(d);
    setMeal(m ?? mealForTime());
    setSource('manual');
    setItems([]);
  }, []);
  const add = useCallback((food: Food, grams: number, from: LogSource = 'manual') => {
    setItems((list) => [...list, { key: newId(), food, grams }]);
    if (from !== 'manual') setSource(from);
  }, []);
  const update = useCallback(
    (key: string, grams: number) => setItems((list) => list.map((i) => (i.key === key ? { ...i, grams } : i))),
    [],
  );
  const remove = useCallback((key: string) => setItems((list) => list.filter((i) => i.key !== key)), []);
  const clear = useCallback(() => setItems([]), []);

  const value = useMemo(
    () => ({ day, meal, source, items, start, setMeal, add, update, remove, clear }),
    [day, meal, source, items, start, add, update, remove, clear],
  );
  return <DraftContext.Provider value={value}>{children}</DraftContext.Provider>;
}

export function useDraft(): DraftState {
  const ctx = useContext(DraftContext);
  if (!ctx) throw new Error('useDraft outside DraftProvider');
  return ctx;
}
