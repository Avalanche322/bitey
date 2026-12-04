/** "Перевірка запису": adjust grams, remove items, see the total, then save to the log. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { forGrams, sum } from '@/domain/calc';
import { MEALS, type Portion } from '@/domain/types';
import { logItems, portionsFor, type DraftItem } from '@/db/queries';
import { useDraft } from '@/features/draft';
import { useData, useDb } from '@/features/hooks';
import { grams, kcal, MEAL_LABEL, numberText, parseNumber } from '@/ui/format';
import { Button, Card, Chip, Screen, Segmented } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

function ItemRow({ item }: { item: DraftItem }) {
  const t = useTheme();
  const draft = useDraft();
  const [text, setText] = useState(numberText(item.grams));
  const portions: Portion[] = useData((d) => portionsFor(d, item.food), [item.food.id]) ?? [];
  const n = forGrams(item.food.per100, item.grams);

  const setGrams = (g: number) => {
    draft.update(item.key, g);
    setText(numberText(g));
  };

  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ flex: 1, color: t.text, fontSize: 17 }} numberOfLines={2}>
          {item.food.name}
        </Text>
        <TextInput
          value={text}
          onChangeText={(s) => {
            setText(s);
            const g = parseNumber(s);
            if (g !== null && g > 0) draft.update(item.key, g);
          }}
          keyboardType="decimal-pad"
          selectTextOnFocus
          accessibilityLabel={`Грами: ${item.food.name}`}
          style={{ minWidth: 72, textAlign: 'right', fontSize: 17, color: t.text, borderBottomWidth: 1, borderColor: t.border, paddingVertical: 4 }}
        />
        <Text style={{ color: t.muted }}>г</Text>
        <Text style={{ width: 56, textAlign: 'right', color: t.text, fontWeight: '600' }}>{kcal(n.kcal)}</Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {portions.slice(0, 2).flatMap((p) =>
          [0.5, 1, 1.5].map((k) => (
            <Chip
              key={`${p.id}/${k}`}
              title={`${k === 1 ? '' : `${k === 0.5 ? '½' : '1½'} × `}${p.name}`}
              active={Math.abs(item.grams - p.grams * k) < 0.01}
              onPress={() => setGrams(p.grams * k)}
            />
          )),
        )}
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => draft.remove(item.key)} hitSlop={8} accessibilityLabel="Прибрати">
          <Text style={{ color: t.danger }}>Прибрати</Text>
        </Pressable>
      </View>
    </Card>
  );
}

export default function Review() {
  const t = useTheme();
  const db = useDb();
  const draft = useDraft();
  const total = sum(draft.items.map((i) => forGrams(i.food.per100, i.grams)));

  const save = async () => {
    if (draft.items.some((i) => !(i.grams > 0))) {
      Alert.alert('Вкажіть грами для кожної позиції');
      return;
    }
    await logItems(db, draft.items, draft.day, draft.meal, draft.source);
    draft.clear();
    router.dismissTo('/');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['bottom']}>
      <Screen edges={[]}>
        <Segmented value={draft.meal} options={MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m] }))} onChange={draft.setMeal} />
        {draft.items.length === 0 ? <Text style={{ color: t.muted }}>Список порожній</Text> : null}
        {draft.items.map((item) => (
          <ItemRow key={item.key} item={item} />
        ))}
        <Button title="+ Додати ще" kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.push('/add'))} />
      </Screen>
      <View style={{ padding: 16, gap: 8, borderTopWidth: 0.5, borderColor: t.border }}>
        <Text style={{ color: t.text, fontSize: 17 }}>
          Разом: <Text style={{ fontWeight: '700' }}>{kcal(total.kcal)} ккал</Text>
          <Text style={{ color: t.muted }}>
            {'  '}Б {grams(total.protein)} · Ж {grams(total.fat)} · В {grams(total.carbs)}
          </Text>
        </Text>
        <Button title="Зберегти" onPress={save} disabled={draft.items.length === 0} />
      </View>
    </SafeAreaView>
  );
}
