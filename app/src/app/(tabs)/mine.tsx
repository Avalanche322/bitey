/** "Мої продукти": my products and recipes, search, create, edit. */
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { list } from '@/db/repo';
import { productFood, recipeFood, searchMine, type Food } from '@/db/queries';
import { useData } from '@/features/hooks';
import { kcal } from '@/ui/format';
import { Button, Card, Field, Row, Screen, Segmented, Separator, Title } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

type Kind = Food['kind'];

export default function Mine() {
  const t = useTheme();
  const [kind, setKind] = useState<Kind>('product');
  const [query, setQuery] = useState('');

  const foods =
    useData(
      async (db) => {
        if (query.trim()) return (await searchMine(db, query)).filter((f) => f.kind === kind);
        if (kind === 'product') return (await list(db, 'products', { orderBy: 'is_favorite DESC, name' })).map(productFood);
        const recipes = await list(db, 'recipes', { orderBy: 'is_favorite DESC, name' });
        return Promise.all(recipes.map((r) => recipeFood(db, r)));
      },
      [kind, query],
    ) ?? [];

  const open = (f?: Food) =>
    kind === 'product'
      ? router.push(f ? { pathname: '/product', params: { id: f.id } } : '/product')
      : router.push(f ? { pathname: '/recipe', params: { id: f.id } } : '/recipe');

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Title>Мої</Title>
        <Button title="+ Створити" kind="plain" onPress={() => open()} />
      </View>
      <Segmented
        value={kind}
        options={[
          { value: 'product', label: 'Продукти' },
          { value: 'recipe', label: 'Страви' },
        ]}
        onChange={setKind}
      />
      <Field placeholder="Пошук" value={query} onChangeText={setQuery} clearButtonMode="while-editing" autoCorrect={false} />
      <Card style={{ gap: 0 }}>
        {foods.length === 0 ? (
          <Text style={{ color: t.muted }}>
            {kind === 'product'
              ? 'Додай 5–10 продуктів, які їси найчастіше: через сканер, пошук в Open Food Facts або вручну.'
              : 'Страва — це кілька продуктів і вага готового. Наприклад, борщ на всю каструлю.'}
          </Text>
        ) : (
          foods.map((f, i) => (
            <View key={f.id}>
              {i > 0 ? <Separator /> : null}
              <Row title={`${f.isFavorite ? '★ ' : ''}${f.name}`} subtitle={`${kcal(f.per100.kcal_100g)} ккал / 100 г`} onPress={() => open(f)} />
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}
