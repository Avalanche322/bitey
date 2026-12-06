/**
 * A dish: a name, its values per 100 g (from a menu, a label or the web) and, if it comes in
 * pieces, how much one piece weighs. No ingredients: a dish made of them earlier opens with
 * the values they gave and keeps those from the next save on.
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { forGrams } from '@/shared/domain/calc';
import { recipeFood } from '@/shared/db/queries';
import { getById } from '@/shared/db/repo';
import { useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { deleteFood, pieceOf, saveDish } from './save-food';
import { grams, kcal as kcalText, numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, Screen, SectionHeader } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';

interface Form {
  name: string;
  piece: string;
  kcal: string;
  protein: string;
  fat: string;
  carbs: string;
}

const empty: Form = { name: '', piece: '', kcal: '', protein: '', fat: '', carbs: '' };

const oneDecimal = (n: number) => numberText(Math.round(n * 10) / 10);

export default function RecipeScreen() {
  const t = useTheme();
  const db = useDb();
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const [form, setForm] = useState<Form | null>(id ? null : { ...empty, name: name ?? '' });
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  useEffect(() => {
    if (!id) return;
    (async () => {
      const r = await getById(db, 'recipes', id);
      if (!r) return;
      const { per100 } = await recipeFood(db, r);
      const piece = await pieceOf(db, id);
      setForm({
        name: r.name,
        piece: piece ? numberText(piece.grams) : '',
        kcal: oneDecimal(per100.kcal_100g),
        protein: oneDecimal(per100.protein_100g),
        fat: oneDecimal(per100.fat_100g),
        carbs: oneDecimal(per100.carbs_100g),
      });
    })();
  }, [db, id]);

  if (!form) return null;

  const kcal = parseNumber(form.kcal);
  const piece = parseNumber(form.piece);
  const pieceOk = form.piece.trim() === '' || (piece !== null && piece > 0);
  const num = (s: string) => Math.max(0, parseNumber(s) ?? 0);
  const data = { name: form.name.trim(), kcal_100g: kcal ?? 0, protein_100g: num(form.protein), fat_100g: num(form.fat), carbs_100g: num(form.carbs) };
  const valid = data.name !== '' && kcal !== null && kcal >= 0 && pieceOk;
  const perPiece = valid && piece && piece > 0 ? forGrams({ ...data, fiber_100g: null }, piece) : null;

  const save = async () => {
    if (!valid) return;
    await saveDish(db, id, data, piece && piece > 0 ? piece : null);
    goBack('/mine');
  };

  const remove = () =>
    Alert.alert('Видалити страву?', 'Записи в журналі залишаться.', [
      { text: 'Скасувати', style: 'cancel' },
      {
        text: 'Видалити',
        style: 'destructive',
        onPress: async () => {
          await deleteFood(db, { kind: 'recipe', id: id! });
          goBack('/mine');
        },
      },
    ]);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: id ? 'Моя страва' : 'Нова страва' }} />
      <Card>
        <Field label="Назва" value={form.name} onChangeText={(v) => set({ name: v })} placeholder="Сирники" />
        <Field
          label="Одна штука, г (необов'язково)"
          value={form.piece}
          onChangeText={(v) => set({ piece: v })}
          keyboardType="decimal-pad"
          placeholder="40"
        />
      </Card>

      <SectionHeader>На 100 г</SectionHeader>
      <Card>
        <Field label="Калорії, ккал" value={form.kcal} onChangeText={(v) => set({ kcal: v })} keyboardType="decimal-pad" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label="Білки, г" value={form.protein} onChangeText={(v) => set({ protein: v })} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Жири, г" value={form.fat} onChangeText={(v) => set({ fat: v })} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Вугл., г" value={form.carbs} onChangeText={(v) => set({ carbs: v })} keyboardType="decimal-pad" />
        </View>
      </Card>

      {perPiece ? (
        <Text style={{ color: t.muted, fontSize: 15 }}>
          {`1 шт (${grams(piece!)} г): ${kcalText(perPiece.kcal)} ккал · Б ${grams(perPiece.protein)} · Ж ${grams(perPiece.fat)} · В ${grams(perPiece.carbs)}`}
        </Text>
      ) : null}
      {!pieceOk ? <Label muted>Вага штуки — число більше нуля, або залиште поле порожнім.</Label> : null}

      <Button title="Зберегти" onPress={save} disabled={!valid} />
      {id ? <Button title="Видалити страву" kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}
