/**
 * «Додати»: pick a product or a dish (recent, mine, Open Food Facts, the web), then say how
 * much was really eaten, in grams or pieces. Values per 100 g stay as on the pack; the entry is scaled.
 * The other way to add is the chat (text or voice) on the main screen.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, Text, View } from 'react-native';

import { DIRECT_NOTE, searchCatalog } from '@/shared/api/catalog';
import type { CatalogProduct } from '@/shared/api/client';
import { forGrams, rounded } from '@/shared/domain/calc';
import { localDay } from '@/shared/domain/dates';
import { MEALS, type Meal } from '@/shared/domain/types';
import { newId } from '@/shared/db/ids';
import { logItems, recentItems, searchMine, type Food } from '@/shared/db/queries';
import { AmountInput } from './amount-input';
import { openCatalog } from '@/features/catalog/catalog-view';
import { checkWebFind, WebResults } from '@/features/catalog/web-finds';
import { useData, useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { adoptCatalog } from './save-food';
import { useSync } from '@/features/sync/provider';
import { grams, kcal, MEAL_LABEL } from '@/shared/ui/format';
import { Button, Card, Field, Row, Screen, SectionHeader, Segmented, Separator } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';

/** A food to log: one of mine, or an Open Food Facts product saved to mine on logging. */
interface Picked {
  food: Food;
  catalog?: CatalogProduct;
  /** Last time's amount, or 0 when unknown. */
  grams: number;
}

const catalogFood = (c: CatalogProduct): Food => ({
  kind: 'product',
  id: newId(),
  name: c.name_uk ?? c.name,
  per100: { kcal_100g: c.kcal_100g, protein_100g: c.protein_100g, fat_100g: c.fat_100g, carbs_100g: c.carbs_100g, fiber_100g: c.fiber_100g },
});

const isMeal = (m: string | undefined): m is Meal => MEALS.includes(m as Meal);

export default function AddFood() {
  const params = useLocalSearchParams<{ meal?: string; day?: string }>();
  const [meal, setMeal] = useState<Meal>(isMeal(params.meal) ? params.meal : 'snack');
  const day = params.day ?? localDay();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: `Додати: ${MEAL_LABEL[meal].toLowerCase()}` }} />
      {picked ? (
        <Amount key={picked.food.id} picked={picked} meal={meal} day={day} said={query} onMeal={setMeal} onBack={() => setPicked(null)} />
      ) : (
        <Pick query={query} onQuery={setQuery} onPick={setPicked} />
      )}
    </Screen>
  );
}

function Pick({ query, onQuery, onPick }: { query: string; onQuery: (q: string) => void; onPick: (p: Picked) => void }) {
  const t = useTheme();
  const sync = useSync();
  // The last sync found the server out of reach: don't wait for its timeout (a phrase's is
  // minutes), go straight to the offline way. The next sync that gets through brings it back.
  const api = sync.state === 'offline' ? null : sync.api;
  const db = useDb();
  const q = query.trim();
  const recent = useData((db) => recentItems(db, 10), []) ?? [];
  const mine = useData((db) => searchMine(db, q), [q]) ?? [];
  const [catalog, setCatalog] = useState<{ query: string; items: CatalogProduct[]; error: string | null; direct?: boolean } | null>(null);

  // Open Food Facts after a pause in typing (800 ms: each search costs OFF requests, 10 a
  // minute in all); products already mine are shown above.
  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        // Through the server, or straight to Open Food Facts when it is out of reach.
        const resp = await searchCatalog(db, api, q);
        if (live) setCatalog({ query: q, items: resp.items.filter((c) => !c.adopted_product_id), error: null, direct: resp.direct });
      } catch (e) {
        if (live) setCatalog({ query: q, items: [], error: (e as Error).message });
      }
    }, 800);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, db, q]);

  const recentIds = new Set(recent.map((r) => r.food.id));
  const found = q ? mine : mine.filter((f) => !recentIds.has(f.id));
  const offs = catalog && catalog.query === q ? catalog : null;

  return (
    <>
      <Field placeholder="Пошук продукту чи страви" value={query} onChangeText={onQuery} autoFocus clearButtonMode="while-editing" autoCorrect={false} />
      {!q && recent.length ? (
        <>
          <SectionHeader>Нещодавні</SectionHeader>
          <Card style={{ gap: 0 }}>
            {recent.map((r, i) => (
              <View key={r.food.id}>
                {i > 0 ? <Separator /> : null}
                <Row
                  title={r.food.name}
                  subtitle={`минулого разу ${grams(r.grams)} г · ${kcal(r.food.per100.kcal_100g)} ккал / 100 г`}
                  onPress={() => onPick({ food: r.food, grams: r.grams })}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {found.length ? (
        <>
          <SectionHeader>Продукти й страви</SectionHeader>
          <Card style={{ gap: 0 }}>
            {found.map((f, i) => (
              <View key={`${f.kind}/${f.id}`}>
                {i > 0 ? <Separator /> : null}
                <Row
                  title={f.name}
                  subtitle={`${f.kind === 'recipe' ? 'страва · ' : ''}${kcal(f.per100.kcal_100g)} ккал / 100 г`}
                  onPress={() => onPick({ food: f, grams: 0 })}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {q.length >= 2 ? (
        <>
          <SectionHeader>Open Food Facts</SectionHeader>
          {offs?.direct ? <Text style={{ color: t.muted, paddingHorizontal: 4 }}>{DIRECT_NOTE}</Text> : null}
          <Card style={{ gap: 0 }}>
            {!offs ? <ActivityIndicator style={{ alignSelf: 'flex-start' }} /> : null}
            {offs?.items.slice(0, 15).map((c, i) => (
              <View key={c.code}>
                {i > 0 ? <Separator /> : null}
                <Row
                  title={c.name_uk ?? c.name}
                  subtitle={`${c.brand ? `${c.brand} · ` : ''}${kcal(c.kcal_100g)} ккал / 100 ${c.nutrition_per === '100ml' ? 'мл' : 'г'}`}
                  // The product's page first: photo, brand, values, to be sure it is this one.
                  onPress={() => openCatalog(c, () => onPick({ food: catalogFood(c), catalog: c, grams: 0 }))}
                />
              </View>
            ))}
            {offs && !offs.items.length ? <Text style={{ color: t.muted }}>{offs.error ?? 'Нічого не знайдено'}</Text> : null}
          </Card>
          {/* A new query starts with the button again. */}
          <WebResults
            key={q}
            what={{ q }}
            onPick={(find) => checkWebFind({ find, said: q, onSaved: (food) => onPick({ food, grams: 0 }) })}
          />
        </>
      ) : null}
      <Button title="Сканувати штрихкод" kind="secondary" onPress={() => router.push('/scanner')} />
      <Button title="Створити свій продукт" kind="plain" onPress={() => router.push({ pathname: '/product', params: q ? { name: q } : {} })} />
      <Button title="Створити страву" kind="plain" onPress={() => router.push({ pathname: '/recipe', params: q ? { name: q } : {} })} />
    </>
  );
}

function Amount({
  picked,
  meal,
  day,
  said,
  onMeal,
  onBack,
}: {
  picked: Picked;
  meal: Meal;
  day: string;
  said: string;
  onMeal: (m: Meal) => void;
  onBack: () => void;
}) {
  const t = useTheme();
  const db = useDb();
  const { food } = picked;
  // Last time's amount, else 100 g; the field is selected to retype, or switch to pieces.
  const [g, setG] = useState<number | null>(picked.grams || 100);
  const n = g && g > 0 ? rounded(forGrams(food.per100, g)) : null;
  const p = food.per100;
  const [saving, setSaving] = useState(false);

  const log = async () => {
    if (!g || g <= 0 || saving) return;
    setSaving(true);
    const real = picked.catalog ? await adoptCatalog(db, picked.catalog, food.id, said) : food;
    await logItems(db, [{ key: newId(), food: real, grams: g }], day, meal, 'manual');
    goBack('/');
  };

  return (
    <>
      {picked.catalog?.image_url ? (
        <Image source={{ uri: picked.catalog.image_url }} style={{ height: 120, borderRadius: 12 }} contentFit="contain" />
      ) : null}
      <Text style={{ color: t.text, fontSize: 20, fontWeight: '600' }}>{food.name}</Text>
      {picked.catalog ? (
        <Text style={{ color: t.warn, fontSize: 13 }}>
          {`з Open Food Facts${picked.catalog.brand ? ` · ${picked.catalog.brand}` : ''}; збережеться в «Продукти й страви»`}
        </Text>
      ) : null}
      {picked.catalog ? <Button title="Сторінка продукту" kind="plain" onPress={() => openCatalog(picked.catalog!)} /> : null}
      <Text style={{ color: t.muted }}>
        {`На 100 г: ${kcal(p.kcal_100g)} ккал · Б ${grams(p.protein_100g)} · Ж ${grams(p.fat_100g)} · В ${grams(p.carbs_100g)}`}
      </Text>
      <AmountInput food={picked.catalog ? null : food} start={picked.grams || 100} pieces={!picked.grams} onGrams={setG} autoFocus onSubmit={log} />
      <Card>
        <Text style={{ color: t.text, fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{n ? `${kcal(n.kcal)} ккал` : '—'}</Text>
        <Text style={{ color: t.muted, fontSize: 15 }}>{n ? `Б ${grams(n.protein)} · Ж ${grams(n.fat)} · В ${grams(n.carbs)}` : 'Вкажіть кількість'}</Text>
      </Card>
      <Segmented value={meal} options={MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m] }))} onChange={onMeal} />
      <Button title="Записати" onPress={log} disabled={!n || saving} />
      <Button title="Інший продукт" kind="plain" onPress={onBack} />
    </>
  );
}
