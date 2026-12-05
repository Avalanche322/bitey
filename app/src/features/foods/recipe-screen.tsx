/** A recipe: raw ingredients and the cooked weight give nutrients per 100 g of the dish. */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';

import { recipePer100 } from '@/shared/domain/calc';
import { newId } from '@/shared/db/ids';
import { portionsFor, recipeItems, searchMine } from '@/shared/db/queries';
import { getById } from '@/shared/db/repo';
import { useData, useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { PortionsEditor, newPortion, type PortionForm } from './portions-editor';
import { deleteFood, saveRecipe, type RecipeItemForm } from './save-food';
import { grams, kcal, numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, Row, Screen, SectionHeader, Separator } from '@/shared/ui/kit';
import { TOUCH, useTheme } from '@/shared/ui/theme';

export default function RecipeScreen() {
  const t = useTheme();
  const db = useDb();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [name, setName] = useState('');
  const [cooked, setCooked] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [items, setItems] = useState<RecipeItemForm[]>([]);
  const [portions, setPortions] = useState<PortionForm[]>([newPortion()]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!id) return;
    (async () => {
      const r = await getById(db, 'recipes', id);
      if (!r) return;
      setName(r.name);
      setCooked(numberText(r.cooked_weight_g));
      setFavorite(r.is_favorite);
      const forms: RecipeItemForm[] = [];
      for (const i of await recipeItems(db, id)) {
        const p = await getById(db, 'products', i.product_id);
        if (p) forms.push({ key: i.id, id: i.id, productId: p.id, name: p.name, per100: p, grams: numberText(i.raw_grams) });
      }
      setItems(forms);
      const stored = await portionsFor(db, { kind: 'recipe', id });
      setPortions(stored.map((s) => ({ key: s.id, id: s.id, name: s.name, grams: numberText(s.grams) })));
    })();
  }, [db, id]);

  const matches = useData((d) => (query.trim() ? searchMine(d, query) : Promise.resolve([])), [query]) ?? [];
  const products = matches.filter((f) => f.kind === 'product').slice(0, 6);

  const parts = items
    .map((i) => ({ per100: i.per100, rawGrams: parseNumber(i.grams) ?? 0 }))
    .filter((p) => p.rawGrams > 0);
  const rawTotal = parts.reduce((a, p) => a + p.rawGrams, 0);
  const cookedG = parseNumber(cooked);
  const per100 = recipePer100(parts, cookedG && cookedG > 0 ? cookedG : null);
  const valid = name.trim() !== '' && parts.length > 0;

  const save = async () => {
    await saveRecipe(db, id, { name: name.trim(), cooked_weight_g: cookedG && cookedG > 0 ? cookedG : null, is_favorite: favorite }, items, portions);
    goBack('/mine');
  };

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: id ? 'Моя страва' : 'Нова страва' }} />
      <Card>
        <Field label="Назва" value={name} onChangeText={setName} placeholder="Борщ мій" />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label>Улюблена</Label>
          <Switch value={favorite} onValueChange={setFavorite} />
        </View>
      </Card>

      <SectionHeader>Інгредієнти (сирі, г)</SectionHeader>
      <Card style={{ gap: 6 }}>
        {items.map((i) => (
          <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: t.text }} numberOfLines={1}>
              {i.name}
            </Text>
            <Field
              style={{ width: 90 }}
              value={i.grams}
              onChangeText={(g) => setItems((list) => list.map((x) => (x.key === i.key ? { ...x, grams: g } : x)))}
              keyboardType="decimal-pad"
              placeholder="г"
            />
            <Pressable
              onPress={() => setItems((list) => list.filter((x) => x.key !== i.key))}
              accessibilityRole="button"
              accessibilityLabel="Прибрати інгредієнт"
              style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: t.danger, fontSize: 20 }}>✕</Text>
            </Pressable>
          </View>
        ))}
        <Field placeholder="+ Додати інгредієнт: пошук серед моїх продуктів" value={query} onChangeText={setQuery} />
        {products.map((f, n) => (
          <View key={f.id}>
            {n > 0 ? <Separator /> : null}
            <Row
              title={f.name}
              subtitle={`${kcal(f.per100.kcal_100g)} ккал / 100 г`}
              onPress={() => {
                setItems((list) => [...list, { key: newId(), productId: f.id, name: f.name, per100: f.per100, grams: '' }]);
                setQuery('');
              }}
            />
          </View>
        ))}
      </Card>

      <Card>
        <Field
          label={`Вага готової страви, г (сирих разом: ${grams(rawTotal)} г)`}
          value={cooked}
          onChangeText={setCooked}
          keyboardType="decimal-pad"
          placeholder="зважте каструлю після варіння"
        />
        <Text style={{ color: t.text, fontSize: 17 }}>
          На 100 г готової: <Text style={{ fontWeight: '700' }}>{kcal(per100.kcal_100g)} ккал</Text>
        </Text>
        <Label muted>
          Б {grams(per100.protein_100g)} · Ж {grams(per100.fat_100g)} · В {grams(per100.carbs_100g)}
        </Label>
      </Card>

      <SectionHeader>Порції</SectionHeader>
      <Card>
        <PortionsEditor value={portions} onChange={setPortions} />
      </Card>

      <Button title="Зберегти" onPress={save} disabled={!valid} />
      {id ? (
        <Button
          title="Видалити страву"
          kind="danger"
          onPress={() =>
            Alert.alert('Видалити страву?', 'Записи в журналі залишаться.', [
              { text: 'Скасувати', style: 'cancel' },
              {
                text: 'Видалити',
                style: 'destructive',
                onPress: async () => {
                  await deleteFood(db, { kind: 'recipe', id });
                  goBack('/mine');
                },
              },
            ])
          }
        />
      ) : null}
    </Screen>
  );
}
