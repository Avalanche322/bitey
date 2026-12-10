/**
 * Change the amount or meal of a logged entry. Nutrients scale from the entry's own snapshot.
 * A dish's entry can also be changed in what it was made of (dish-variant.ts): an entry logged
 * once keeps its parts; one logged as the dish starts from the dish's ingredients. The dish itself
 * stays as it is; the changed one can be saved as a new dish instead.
 */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { forGrams, rounded } from '@/shared/domain/calc';
import { MEALS, type LogEntry, type Meal } from '@/shared/domain/types';
import { entryAsFood } from '@/shared/db/queries';
import { getById, save, softDelete } from '@/shared/db/repo';
import { AmountInput } from '@/features/foods/amount-input';
import { changeEntryParts, cookedFor, dishParts, entryParts, saveEntryAsDish, variantPer100 } from '@/features/foods/dish-variant';
import { Ingredients, type IngredientForm } from '@/features/foods/ingredients';
import { useData, useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { grams, kcal, mealLabel, numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, Screen, SectionHeader, Segmented } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

export default function EntryEdit() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const entry = useData((d) => getById(d, 'log_entries', id), [id]);
  return entry ? <EntryForm entry={entry} /> : null;
}

const rawOf = (items: readonly IngredientForm[]) => items.reduce((sum, i) => sum + i.grams, 0);

function EntryForm({ entry }: { entry: LogEntry }) {
  const t = useTheme();
  const s = useStrings();
  const db = useDb();
  const [g, setG] = useState<number | null>(entry.grams);
  const [meal, setMeal] = useState<Meal>(entry.meal);
  // What the dish was made of this time: the entry's own parts, or (once asked) the dish's.
  const [kept] = useState(() => entryParts(entry));
  const [items, setItems] = useState<IngredientForm[] | null>(kept?.items ?? null);
  const [cooked, setCooked] = useState(kept?.cooked ? numberText(kept.cooked) : '');
  // The parts the cooked weight was weighed for, to keep the cooking loss when they change.
  const [weighed, setWeighed] = useState(kept ? { items: kept.items, cooked: kept.cooked } : null);
  // The entry still carries the dish's own name: changed, it says it was made another way.
  const [rename, setRename] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const target = entry.product_id
    ? { kind: 'product' as const, id: entry.product_id }
    : entry.recipe_id
      ? { kind: 'recipe' as const, id: entry.recipe_id }
      : null;

  const cookedG = (() => {
    const v = parseNumber(cooked);
    return v !== null && v > 0 ? v : null;
  })();
  const per100 = items ? variantPer100(items, cookedG) : entryAsFood(entry).per100;
  const n = g && g > 0 && per100 ? rounded(forGrams(per100, g)) : null;
  const nameOk = newName.trim() !== '' && newName.trim().toLocaleLowerCase('uk') !== entry.name_snapshot.toLocaleLowerCase('uk');

  /** Start from the dish's ingredients (an entry logged as the dish keeps no parts). */
  const startChange = async () => {
    if (!entry.recipe_id) return;
    const base = await dishParts(db, entry.recipe_id);
    if (!base.items.length) return Alert.alert(s.dishVariant.noParts);
    const dish = await getById(db, 'recipes', entry.recipe_id);
    setRename(dish?.name === entry.name_snapshot);
    setItems(base.items);
    setCooked(base.cooked ? numberText(base.cooked) : '');
    setWeighed({ items: base.items, cooked: base.cooked });
  };
  const changeItems = (next: IngredientForm[]) => {
    setItems(next);
    const c = weighed ? cookedFor({ ...weighed, piece: null }, next) : null;
    if (c) setCooked(numberText(c));
  };

  const onSave = async () => {
    if (!n || !g || busy) return;
    setBusy(true);
    if (items) {
      const name = rename ? s.dishVariant.onceName(entry.name_snapshot) : undefined;
      await changeEntryParts(db, entry, { items, cooked: cookedG, grams: g, meal, name });
    } else {
      const { id: _i, created_at: _c, updated_at: _u, deleted_at: _d, server_seq: _s, ...data } = entry;
      await save(db, 'log_entries', { ...data, id: entry.id, meal, grams: g, kcal: n.kcal, protein: n.protein, fat: n.fat, carbs: n.carbs, fiber: n.fiber });
    }
    goBack('/');
  };

  const saveAsDish = async () => {
    if (!items || !g || !n || !nameOk || busy) return;
    setBusy(true);
    const made = await saveEntryAsDish(db, entry, { items, cooked: cookedG, grams: g, meal }, newName.trim());
    if (!made) {
      setBusy(false);
      return Alert.alert(s.dishVariant.productsGone);
    }
    goBack('/');
  };

  return (
    <Screen edges={[]}>
      <Text style={{ color: t.text, fontSize: 20, fontWeight: '600' }}>{entry.name_snapshot}</Text>
      <Segmented value={meal} options={MEALS.map((m) => ({ value: m, label: mealLabel(m) }))} onChange={setMeal} />
      <AmountInput food={target} start={entry.grams} onGrams={setG} autoFocus={!items} onSubmit={onSave} />
      <Text style={{ color: t.muted }}>{n ? `${kcal(n.kcal)} ${s.u.kcal} · ${s.macros(grams(n.protein), grams(n.fat), grams(n.carbs))}` : s.common.enterAmount}</Text>
      {entry.recipe_id && !items ? <Button title={s.dishVariant.changeEntry} kind="plain" onPress={startChange} /> : null}
      {items ? (
        <>
          <SectionHeader>{s.dishVariant.entryTitle}</SectionHeader>
          <Ingredients items={items} onChange={changeItems} />
          <Card>
            <Field
              label={s.recipe.cookedWeight}
              value={cooked}
              onChangeText={setCooked}
              keyboardType="decimal-pad"
              placeholder={numberText(Math.round(rawOf(items)))}
            />
            <Label muted>{s.dishVariant.mainStays}</Label>
          </Card>
        </>
      ) : null}
      <Button title={s.common.save} onPress={onSave} disabled={!n || busy} />
      {items ? (
        <Card>
          <Field label={s.dishVariant.newName} value={newName} onChangeText={setNewName} placeholder={s.dishVariant.newNameHint(entry.name_snapshot)} />
          {newName.trim() && !nameOk ? <Label muted>{s.dishVariant.sameName}</Label> : null}
          <Button title={s.dishVariant.saveEntryAsDish} kind="secondary" onPress={saveAsDish} disabled={!n || !nameOk || busy} />
        </Card>
      ) : null}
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
