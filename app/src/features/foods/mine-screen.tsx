/** «Продукти й страви»: the products and dishes shared by all users (docs/adr/0011), search, create, edit. */
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { list } from '@/shared/db/repo';
import { productFood, recipeFood, searchMine, type Food } from '@/shared/db/queries';
import { useData } from '@/shared/db/hooks';
import { kcal } from '@/shared/ui/format';
import { Card, Field, IconButton, Row, Screen, Segmented, Separator } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

type Kind = Food['kind'];

export default function Mine() {
  const t = useTheme();
  const s = useStrings();
  const [kind, setKind] = useState<Kind>('product');
  const [query, setQuery] = useState('');

  const foods =
    useData(
      async (db) => {
        if (query.trim()) return (await searchMine(db, query)).filter((f) => f.kind === kind);
        if (kind === 'product') return (await list(db, 'products', { orderBy: 'name' })).map(productFood);
        const recipes = await list(db, 'recipes', { orderBy: 'name' });
        return recipes.map((r) => recipeFood(r));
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
          // Without iOS 26's glass capsule, the same round button as everywhere else.
          unstable_headerRightItems: () => [
            {
              type: 'custom',
              hidesSharedBackground: true,
              element: (
                <IconButton
                  icon="plus"
                  glyph="+"
                  label={kind === 'product' ? s.foods.createProduct : s.foods.createDish}
                  onPress={() => open()}
                />
              ),
            },
          ],
          // The web preview has no header items: the same button as a plain header element.
          headerRight: () => (
            <IconButton
              icon="plus"
              glyph="+"
              label={kind === 'product' ? s.foods.createProduct : s.foods.createDish}
              onPress={() => open()}
            />
          ),
        }}
      />
      <Segmented
        value={kind}
        options={[
          { value: 'product', label: s.foods.products },
          { value: 'recipe', label: s.foods.dishes },
        ]}
        onChange={setKind}
      />
      <Field placeholder={s.common.search} value={query} onChangeText={setQuery} clearButtonMode="while-editing" autoCorrect={false} />
      <Card style={{ gap: 0 }}>
        {foods.length === 0 ? (
          <Text style={{ color: t.muted }}>
            {kind === 'product'
              ? s.foods.emptyProducts
              : s.foods.emptyDishes}
          </Text>
        ) : (
          foods.map((f, i) => (
            <View key={f.id}>
              {i > 0 ? <Separator /> : null}
              <Row title={f.name} subtitle={s.add.per100(kcal(f.per100.kcal_100g), 'g')} onPress={() => open(f)} />
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}
