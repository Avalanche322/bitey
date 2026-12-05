/** "Мої продукти": my products and recipes, search, create, edit. */
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { list } from '@/shared/db/repo';
import { productFood, recipeFood, searchMine, type Food } from '@/shared/db/queries';
import { useData } from '@/shared/db/hooks';
import { kcal } from '@/shared/ui/format';
import { Icon } from '@/shared/ui/icon';
import { Card, Field, Row, Screen, Segmented, Separator } from '@/shared/ui/kit';
import { TOUCH, useTheme } from '@/shared/ui/theme';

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
    <Screen edges={['bottom']}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable
              onPress={() => open()}
              accessibilityRole="button"
              accessibilityLabel={kind === 'product' ? 'Створити продукт' : 'Створити страву'}
              style={{ width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="plus" glyph="+" color={t.accent} size={22} />
            </Pressable>
          ),
        }}
      />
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
