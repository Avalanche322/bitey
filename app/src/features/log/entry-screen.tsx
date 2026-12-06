/** Change the amount or meal of a logged entry. Nutrients scale from the entry's own snapshot. */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { forGrams, rounded } from '@/shared/domain/calc';
import { MEALS, type LogEntry, type Meal } from '@/shared/domain/types';
import { entryAsFood } from '@/shared/db/queries';
import { getById, save, softDelete } from '@/shared/db/repo';
import { AmountInput } from '@/features/foods/amount-input';
import { useData, useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { grams, kcal, mealLabel } from '@/shared/ui/format';
import { Button, Screen, Segmented } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

export default function EntryEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const entry = useData((d) => getById(d, 'log_entries', id), [id]);
  return entry ? <EntryForm entry={entry} /> : null;
}

function EntryForm({ entry }: { entry: LogEntry }) {
  const t = useTheme();
  const s = useStrings();
  const db = useDb();
  const [g, setG] = useState<number | null>(entry.grams);
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const target = entry.product_id
    ? { kind: 'product' as const, id: entry.product_id }
    : entry.recipe_id
      ? { kind: 'recipe' as const, id: entry.recipe_id }
      : null;
  const n = g && g > 0 ? rounded(forGrams(entryAsFood(entry).per100, g)) : null;

  const onSave = async () => {
    if (!n || !g) return;
    const { id: _i, created_at: _c, updated_at: _u, deleted_at: _d, server_seq: _s, ...data } = entry;
    await save(db, 'log_entries', { ...data, id: entry.id, meal, grams: g, kcal: n.kcal, protein: n.protein, fat: n.fat, carbs: n.carbs, fiber: n.fiber });
    goBack('/');
  };

  return (
    <Screen edges={[]}>
      <Text style={{ color: t.text, fontSize: 20, fontWeight: '600' }}>{entry.name_snapshot}</Text>
      <Segmented value={meal} options={MEALS.map((m) => ({ value: m, label: mealLabel(m) }))} onChange={setMeal} />
      <AmountInput food={target} start={entry.grams} onGrams={setG} autoFocus onSubmit={onSave} />
      <Text style={{ color: t.muted }}>{n ? `${kcal(n.kcal)} ${s.u.kcal} · ${s.macros(grams(n.protein), grams(n.fat), grams(n.carbs))}` : s.common.enterAmount}</Text>
      <Button title={s.common.save} onPress={onSave} disabled={!n} />
      <Button
        title={s.entry.deleteEntry}
        kind="danger"
        onPress={async () => {
          await softDelete(db, 'log_entries', [entry.id]);
          goBack('/');
        }}
      />
    </Screen>
  );
}
