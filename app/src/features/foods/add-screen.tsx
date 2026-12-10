/**
 * «Додати»: pick a product or a dish (recent, mine, Open Food Facts, the web), then say how
 * much was really eaten, in grams or pieces. Values per 100 g stay as on the pack; the entry is scaled.
 * A dish of mine can be made another way this time (dish-variant.ts): logged once, or saved as a
 * new dish; the dish itself stays as it is.
 * The other way to add is the chat (text or voice) on the main screen.
 */
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, Text, View } from 'react-native';

import { searchCatalog } from '@/shared/api/catalog';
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
import { cookedFor, dishParts, logDishOnce, sameAs, saveDishVariant, variantPer100, type DishParts } from './dish-variant';
import { Ingredients, type IngredientForm } from './ingredients';
import { useSync } from '@/features/sync/provider';
import { grams, kcal, mealLabel, numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, Row, Screen, SectionHeader, Segmented, Separator } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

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
  const s = useStrings();
  const params = useLocalSearchParams<{ meal?: string; day?: string }>();
  const [meal, setMeal] = useState<Meal>(isMeal(params.meal) ? params.meal : 'snack');
  const day = params.day ?? localDay();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Picked | null>(null);

  return (
    <Screen edges={['bottom']}>
      <Stack.Screen options={{ title: s.add.title(mealLabel(meal)) }} />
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
  const s = useStrings();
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
      <Field placeholder={s.add.placeholder} value={query} onChangeText={onQuery} autoFocus clearButtonMode="while-editing" autoCorrect={false} />
      {!q && recent.length ? (
        <>
          <SectionHeader>{s.add.recent}</SectionHeader>
          <Card style={{ gap: 0 }}>
            {recent.map((r, i) => (
              <View key={r.food.id}>
                {i > 0 ? <Separator /> : null}
                <Row
                  title={r.food.name}
                  subtitle={s.add.lastTime(grams(r.grams), kcal(r.food.per100.kcal_100g))}
                  onPress={() => onPick({ food: r.food, grams: r.grams })}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {found.length ? (
        <>
          <SectionHeader>{s.titles.foods}</SectionHeader>
          <Card style={{ gap: 0 }}>
            {found.map((f, i) => (
              <View key={`${f.kind}/${f.id}`}>
                {i > 0 ? <Separator /> : null}
                <Row
                  title={f.name}
                  subtitle={`${f.kind === 'recipe' ? s.add.dish : ''}${s.add.per100(kcal(f.per100.kcal_100g), 'g')}`}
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
          {offs?.direct && sync.state !== 'local' ? <Text style={{ color: t.muted, paddingHorizontal: 4 }}>{s.catalog.directNote}</Text> : null}
          <Card style={{ gap: 0 }}>
            {!offs ? <ActivityIndicator style={{ alignSelf: 'flex-start' }} /> : null}
            {offs?.items.slice(0, 15).map((c, i) => (
              <View key={c.code}>
                {i > 0 ? <Separator /> : null}
                <Row
                  title={c.name_uk ?? c.name}
                  subtitle={`${c.brand ? `${c.brand} · ` : ''}${s.add.per100(kcal(c.kcal_100g), c.nutrition_per === '100ml' ? 'ml' : 'g')}`}
                  // The product's page first: photo, brand, values, to be sure it is this one.
                  onPress={() => openCatalog(c, () => onPick({ food: catalogFood(c), catalog: c, grams: 0 }))}
                />
              </View>
            ))}
            {offs && !offs.items.length ? <Text style={{ color: t.muted }}>{offs.error ?? s.common.nothingFound}</Text> : null}
          </Card>
          {/* A new query starts with the button again. */}
          <WebResults
            key={q}
            what={{ q }}
            onPick={(find) => checkWebFind({ find, said: q, onSaved: (food) => onPick({ food, grams: 0 }) })}
          />
        </>
      ) : null}
      <Button title={s.common.scanBarcode} kind="secondary" onPress={() => router.push('/scanner')} />
      <Button title={s.add.createProduct} kind="plain" onPress={() => router.push({ pathname: '/product', params: q ? { name: q } : {} })} />
      <Button title={s.add.createDish} kind="plain" onPress={() => router.push({ pathname: '/recipe', params: q ? { name: q } : {} })} />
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
  const s = useStrings();
  const db = useDb();
  const { food } = picked;
  // Last time's amount, else 100 g; the field is selected to retype, or switch to pieces.
  const [g, setG] = useState<number | null>(picked.grams || 100);
  // A dish of mine as stored, and its ingredients as made this time (null: as it is).
  const [base, setBase] = useState<DishParts | null>(null);
  const [items, setItems] = useState<IngredientForm[] | null>(null);
  const [cooked, setCooked] = useState('');
  const [newName, setNewName] = useState('');
  useEffect(() => {
    if (food.kind !== 'recipe' || picked.catalog) return;
    let live = true;
    void dishParts(db, food.id).then((d) => live && setBase(d));
    return () => {
      live = false;
    };
  }, [db, food.kind, food.id, picked.catalog]);
  const cookedG = (() => {
    const v = parseNumber(cooked);
    return v !== null && v > 0 ? v : null;
  })();
  const changed = base && items && !sameAs(base, items, cookedG) ? items : null;
  const variant = changed ? variantPer100(changed, cookedG) : null;
  const p = variant ?? food.per100;
  const n = g && g > 0 && (!changed || variant) ? rounded(forGrams(p, g)) : null;
  const [saving, setSaving] = useState(false);
  const made = changed && g ? { dish: food, items: changed, cooked: cookedG, grams: g, day, meal } : null;
  const nameOk = newName.trim() !== '' && newName.trim().toLocaleLowerCase('uk') !== food.name.toLocaleLowerCase('uk');

  const changeItems = (next: IngredientForm[]) => {
    setItems(next);
    const c = base ? cookedFor(base, next) : null;
    if (c) setCooked(numberText(c));
  };
  const startChange = () => {
    if (!base) return;
    setItems(base.items);
    setCooked(base.cooked ? numberText(base.cooked) : '');
    setNewName('');
  };

  const saveNew = async () => {
    if (!made || !nameOk || saving) return;
    setSaving(true);
    await saveDishVariant(db, made, newName.trim(), base?.piece ?? null);
    goBack('/');
  };

  const log = async () => {
    if (!g || g <= 0 || saving) return;
    setSaving(true);
    if (made) {
      await logDishOnce(db, made, s.dishVariant.onceName(food.name));
      goBack('/');
      return;
    }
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
          {s.add.fromOff(picked.catalog.brand)}
        </Text>
      ) : null}
      {picked.catalog ? <Button title={s.add.productPage} kind="plain" onPress={() => openCatalog(picked.catalog!)} /> : null}
      <Text style={{ color: t.muted }}>
        {s.add.per100Line(kcal(p.kcal_100g), s.macros(grams(p.protein_100g), grams(p.fat_100g), grams(p.carbs_100g)))}
      </Text>
      <AmountInput food={picked.catalog ? null : food} start={picked.grams || 100} pieces={!picked.grams} onGrams={setG} autoFocus onSubmit={log} />
      <Card>
        <Text style={{ color: t.text, fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'] }}>{n ? `${kcal(n.kcal)} ${s.u.kcal}` : '—'}</Text>
        <Text style={{ color: t.muted, fontSize: 15 }}>{n ? s.macros(grams(n.protein), grams(n.fat), grams(n.carbs)) : s.common.enterAmount}</Text>
      </Card>
      {base?.items.length && !items ? <Button title={s.dishVariant.change} kind="plain" onPress={startChange} /> : null}
      {items ? (
        <>
          <SectionHeader right={<Button title={s.dishVariant.reset} kind="plain" onPress={() => setItems(null)} />}>
            {s.dishVariant.title}
          </SectionHeader>
          <Ingredients items={items} onChange={changeItems} />
          <Card>
            <Field
              label={s.recipe.cookedWeight}
              value={cooked}
              onChangeText={setCooked}
              keyboardType="decimal-pad"
              placeholder={numberText(Math.round(items.reduce((sum, i) => sum + i.grams, 0)))}
            />
            <Label muted>{s.dishVariant.mainStays}</Label>
          </Card>
        </>
      ) : null}
      <Segmented value={meal} options={MEALS.map((m) => ({ value: m, label: mealLabel(m) }))} onChange={onMeal} />
      <Button title={made ? s.dishVariant.logOnce : s.common.log} onPress={log} disabled={!n || saving} />
      {made ? (
        <Card>
          <Field label={s.dishVariant.newName} value={newName} onChangeText={setNewName} placeholder={s.dishVariant.newNameHint(food.name)} />
          {newName.trim() && !nameOk ? <Label muted>{s.dishVariant.sameName}</Label> : null}
          <Button title={s.dishVariant.saveNew} kind="secondary" onPress={saveNew} disabled={!n || !nameOk || saving} />
        </Card>
      ) : null}
      <Button title={s.add.otherProduct} kind="plain" onPress={onBack} />
    </>
  );
}
