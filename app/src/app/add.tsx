/** "Додати": find food (mine first, then Open Food Facts), collect it into the review list. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { CatalogProduct } from '@/api/client';
import { forGrams } from '@/domain/calc';
import { addDays } from '@/domain/dates';
import { MEALS } from '@/domain/types';
import { defaultGrams, entriesForDay, entryAsFood, recentItems, searchMine, type Food } from '@/db/queries';
import { useDraft } from '@/features/draft';
import { useData, useDb } from '@/features/hooks';
import { useSync } from '@/sync/provider';
import { grams, kcal, MEAL_LABEL } from '@/ui/format';
import { Button, Card, Field, Row, Screen, SectionHeader, Segmented, Separator } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const MEAL_OPTIONS = MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m] }));

function AddButton({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityLabel="Додати до запису">
      <Text style={{ color: t.accent, fontSize: 28, lineHeight: 30 }}>⊕</Text>
    </Pressable>
  );
}

function useCatalogSearch(query: string) {
  const { api } = useSync();
  const q = query.trim();
  const active = api !== null && q.length >= 2;
  // Results remember which query they answer, so "loading" is derived instead of stored.
  const [result, setResult] = useState<{ query: string; items: CatalogProduct[]; error: string | null }>({
    query: '',
    items: [],
    error: null,
  });
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const resp = await api.catalogSearch(q);
        if (alive)
          setResult({ query: q, items: resp.items, error: resp.off_available ? null : 'Open Food Facts недоступний, показано збережене' });
      } catch (e) {
        if (alive) setResult({ query: q, items: [], error: (e as Error).message });
      }
    }, 500); // OFF allows ~10 searches a minute: wait until typing stops
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [active, api, q]);

  if (!active) return { items: [], loading: false, error: null };
  const fresh = result.query === q;
  return { items: fresh ? result.items : [], loading: !fresh, error: fresh ? result.error : null };
}

export default function Add() {
  const t = useTheme();
  const db = useDb();
  const draft = useDraft();
  const [query, setQuery] = useState('');

  const mine = useData((d) => (query.trim() ? searchMine(d, query) : Promise.resolve([])), [query]) ?? [];
  const recent = useData((d) => recentItems(d), []) ?? [];
  const yesterday = useData((d) => entriesForDay(d, addDays(draft.day, -1)), [draft.day]) ?? [];
  const catalog = useCatalogSearch(query);
  const yesterdayMeal = yesterday.filter((e) => e.meal === draft.meal);
  const showCatalog = query.trim().length >= 2 && (catalog.items.length > 0 || catalog.loading || catalog.error);

  const addFood = async (food: Food, g?: number) => draft.add(food, g ?? (await defaultGrams(db, food)));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['bottom']}>
      <Screen edges={[]}>
        <Segmented value={draft.meal} options={MEAL_OPTIONS} onChange={draft.setMeal} />
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <Field
            style={{ flex: 1 }}
            placeholder="Пошук: продукт, страва, синонім"
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            clearButtonMode="while-editing"
            returnKeyType="search"
          />
          <Button title="▦ Скан" kind="secondary" onPress={() => router.push('/scanner')} />
        </View>

        {query.trim() === '' ? (
          <>
            {yesterdayMeal.length > 0 ? (
              <Card>
                <Row
                  title={`↻ Повторити вчорашній: ${MEAL_LABEL[draft.meal].toLowerCase()}`}
                  subtitle={yesterdayMeal.map((e) => e.name_snapshot).join(', ')}
                  onPress={() => {
                    yesterdayMeal.forEach((e) => draft.add(entryAsFood(e), e.grams, 'repeat'));
                    router.push('/review');
                  }}
                />
              </Card>
            ) : null}
            <SectionHeader>Недавні</SectionHeader>
            <Card style={{ gap: 0 }}>
              {recent.length === 0 ? (
                <Text style={{ color: t.muted }}>{"Тут з'являться продукти, які ти записуєш. Почни з пошуку або сканера."}</Text>
              ) : (
                recent.map((r, i) => (
                  <View key={r.food.id}>
                    {i > 0 ? <Separator /> : null}
                    <Row
                      title={r.food.name}
                      subtitle={`${grams(r.grams)} г · ${kcal(forGrams(r.food.per100, r.grams).kcal)} ккал`}
                      onPress={() => addFood(r.food, r.grams)}
                      right={<AddButton onPress={() => addFood(r.food, r.grams)} />}
                    />
                  </View>
                ))
              )}
            </Card>
          </>
        ) : (
          <>
            <SectionHeader right={<Button title="+ Новий продукт" kind="plain" onPress={() => router.push({ pathname: '/product', params: { name: query, add: '1' } })} />}>
              Мої
            </SectionHeader>
            <Card style={{ gap: 0 }}>
              {mine.length === 0 ? (
                <Text style={{ color: t.muted }}>Серед моїх нічого не знайдено</Text>
              ) : (
                mine.map((f, i) => (
                  <View key={`${f.kind}/${f.id}`}>
                    {i > 0 ? <Separator /> : null}
                    <Row
                      title={`${f.kind === 'recipe' ? '🍲 ' : ''}${f.name}`}
                      subtitle={`${kcal(f.per100.kcal_100g)} ккал / 100 г`}
                      onPress={() => addFood(f)}
                      right={<AddButton onPress={() => addFood(f)} />}
                    />
                  </View>
                ))
              )}
            </Card>
            {showCatalog ? (
              <>
                <SectionHeader right={catalog.loading ? <ActivityIndicator /> : null}>Open Food Facts</SectionHeader>
                <Card style={{ gap: 0 }}>
                  {catalog.error ? <Text style={{ color: t.warn }}>{catalog.error}</Text> : null}
                  {catalog.items.map((p, i) => (
                    <View key={p.code}>
                      {i > 0 || catalog.error ? <Separator /> : null}
                      <Row
                        title={p.name_uk ?? p.name}
                        subtitle={`${[p.brand, `${kcal(p.kcal_100g)} ккал / ${p.nutrition_per === '100ml' ? '100 мл' : '100 г'}`].filter(Boolean).join(' · ')}`}
                        onPress={() =>
                          p.adopted_product_id
                            ? router.push({ pathname: '/product', params: { id: p.adopted_product_id, add: '1' } })
                            : router.push({ pathname: '/product', params: { code: p.code, add: '1' } })
                        }
                      />
                    </View>
                  ))}
                </Card>
              </>
            ) : null}
          </>
        )}
      </Screen>
      <View style={{ padding: 16, paddingTop: 8 }}>
        <Button
          title={draft.items.length ? `Перевірка (${draft.items.length}) →` : 'Оберіть продукти'}
          disabled={draft.items.length === 0}
          onPress={() => router.push('/review')}
        />
      </View>
    </SafeAreaView>
  );
}
