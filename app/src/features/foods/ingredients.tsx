/**
 * The optional ingredients of a dish: products of mine, or found in Open Food Facts, on the web or
 * by the barcode (saved as mine on the way), and how much of each goes in, in grams or pieces. They only count the dish's values per 100 g; the dish
 * screen shows the total and lets the user correct the values.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { searchCatalog } from '@/shared/api/catalog';
import type { CatalogProduct } from '@/shared/api/client';
import { forGrams } from '@/shared/domain/calc';
import { newId } from '@/shared/db/ids';
import { searchMine, type Food } from '@/shared/db/queries';
import { useData, useDb } from '@/shared/db/hooks';
import { scanInto } from '@/features/catalog/catalog-view';
import { checkWebFind, WebResults } from '@/features/catalog/web-finds';
import { useSync } from '@/features/sync/provider';
import { grams, kcal } from '@/shared/ui/format';
import { Icon } from '@/shared/ui/icon';
import { Button, Card, Field, Row, Separator } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

import { AmountInput } from './amount-input';
import { adoptCatalog } from './save-food';

export interface IngredientForm {
  /** A stable key for the list; the stored row's id once saved. */
  key: string;
  /** The stored row, when there is one. */
  id?: string;
  product: Food;
  grams: number;
}

/** Adding a new ingredient (search, then amount) or changing the amount of one in the list. */
type Editing = { step: 'search' } | { step: 'amount'; product: Food; key?: string; grams: number };

export function Ingredients({ items, onChange }: { items: IngredientForm[]; onChange: (next: IngredientForm[]) => void }) {
  const t = useTheme();
  const s = useStrings();
  const [editing, setEditing] = useState<Editing | null>(null);

  const put = (product: Food, g: number, key?: string) => {
    const next = key
      ? items.map((i) => (i.key === key ? { ...i, product, grams: g } : i))
      : [...items, { key: newId(), product, grams: g }];
    onChange(next);
    setEditing(null);
  };

  return (
    <>
      {items.length ? (
        <Card style={{ gap: 0 }}>
          {items.map((i, n) => (
            <View key={i.key}>
              {n > 0 ? <Separator /> : null}
              <View style={styles.item}>
                <Pressable
                  onPress={() => setEditing({ step: 'amount', product: i.product, key: i.key, grams: i.grams })}
                  accessibilityRole="button"
                  style={({ pressed }) => [{ flex: 1, gap: 2, opacity: pressed ? 0.6 : 1 }]}>
                  <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={2}>
                    {i.product.name}
                  </Text>
                  <Text style={{ color: t.muted, fontSize: 13 }}>
                    {s.recipe.ingredientLine(grams(i.grams), kcal(forGrams(i.product.per100, i.grams).kcal))}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => onChange(items.filter((x) => x.key !== i.key))}
                  accessibilityRole="button"
                  accessibilityLabel={s.recipe.removeIngredient(i.product.name)}
                  style={styles.icon}>
                  <Icon name="trash" glyph="✕" color={t.muted} size={18} />
                </Pressable>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {editing?.step === 'search' ? (
        <Search onPick={(product) => setEditing({ step: 'amount', product, grams: 0 })} onCancel={() => setEditing(null)} />
      ) : null}
      {editing?.step === 'amount' ? (
        <Amount
          key={editing.key ?? editing.product.id}
          product={editing.product}
          start={editing.grams}
          isNew={!editing.key}
          onDone={(g) => put(editing.product, g, editing.key)}
          onCancel={() => setEditing(null)}
        />
      ) : null}
      {!editing ? <Button title={s.recipe.addIngredient} kind="secondary" onPress={() => setEditing({ step: 'search' })} /> : null}
    </>
  );
}

/**
 * Products of mine first, then Open Food Facts (adopted as one of mine when picked), the web
 * (checked in the product form first) and the barcode scanner, like the add screen.
 */
function Search({ onPick, onCancel }: { onPick: (product: Food) => void; onCancel: () => void }) {
  const t = useTheme();
  const s = useStrings();
  const db = useDb();
  const sync = useSync();
  // Out of reach at the last sync: straight to Open Food Facts, as on the add screen.
  const api = sync.state === 'offline' ? null : sync.api;
  const [query, setQuery] = useState('');
  const q = query.trim();
  const mine = (useData((d) => searchMine(d, q), [q]) ?? []).filter((f) => f.kind === 'product');
  const [catalog, setCatalog] = useState<{ query: string; items: CatalogProduct[]; error: string | null } | null>(null);
  const [adopting, setAdopting] = useState(false);

  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const resp = await searchCatalog(db, api, q);
        if (live) setCatalog({ query: q, items: resp.items.filter((c) => !c.adopted_product_id), error: null });
      } catch (e) {
        if (live) setCatalog({ query: q, items: [], error: (e as Error).message });
      }
    }, 800);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, db, q]);

  const offs = catalog && catalog.query === q ? catalog : null;
  const pickCatalog = async (c: CatalogProduct) => {
    if (adopting) return;
    setAdopting(true);
    try {
      onPick(await adoptCatalog(db, c, newId(), q));
    } finally {
      setAdopting(false);
    }
  };
  // The dish screen stays open under the scanner and the product form, so the find comes back here.
  const scan = () => scanInto((found) => (found.food ? onPick(found.food) : void pickCatalog(found.catalog)));

  return (
    <Card>
      <Field
        placeholder={s.recipe.findProduct}
        value={query}
        onChangeText={setQuery}
        autoFocus
        clearButtonMode="while-editing"
        autoCorrect={false}
      />
      {(q ? mine : mine.slice(0, 8)).map((f) => (
        <Row key={f.id} title={f.name} subtitle={s.add.per100(kcal(f.per100.kcal_100g), 'g')} onPress={() => onPick(f)} />
      ))}
      {q.length >= 2 ? (
        <>
          <Text style={{ color: t.muted, fontSize: 13, fontWeight: '600' }}>Open Food Facts</Text>
          {!offs ? <ActivityIndicator style={{ alignSelf: 'flex-start' }} /> : null}
          {offs?.items.slice(0, 10).map((c) => (
            <Row
              key={c.code}
              title={c.name_uk ?? c.name}
              subtitle={`${c.brand ? `${c.brand} · ` : ''}${s.add.per100(kcal(c.kcal_100g), c.nutrition_per === '100ml' ? 'ml' : 'g')}`}
              onPress={() => void pickCatalog(c)}
            />
          ))}
          {offs && !offs.items.length ? <Text style={{ color: t.muted }}>{offs.error ?? s.common.nothingFound}</Text> : null}
          {/* A new query starts with the button again. */}
          <WebResults key={q} what={{ q }} onPick={(find) => checkWebFind({ find, said: q, onSaved: onPick })} />
        </>
      ) : null}
      <Button title={s.common.scanBarcode} kind="secondary" onPress={scan} />
      <Button title={s.common.cancel} kind="plain" onPress={onCancel} />
    </Card>
  );
}

/** How much of the product goes in: grams, pieces or a portion of my own. */
function Amount({
  product,
  start,
  isNew,
  onDone,
  onCancel,
}: {
  product: Food;
  start: number;
  isNew: boolean;
  onDone: (grams: number) => void;
  onCancel: () => void;
}) {
  const t = useTheme();
  const s = useStrings();
  const [g, setG] = useState<number | null>(start || 100);
  const ok = g !== null && g > 0;
  const done = () => ok && onDone(g);

  return (
    <Card>
      <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{product.name}</Text>
      <AmountInput food={product} start={start || 100} pieces={isNew} onGrams={setG} autoFocus onSubmit={done} />
      <Text style={{ color: t.muted, fontSize: 15 }}>
        {ok ? s.recipe.ingredientLine(grams(g), kcal(forGrams(product.per100, g).kcal)) : s.common.enterAmount}
      </Text>
      <Button title={isNew ? s.recipe.addToDish : s.common.save} onPress={done} disabled={!ok} />
      <Button title={s.common.cancel} kind="plain" onPress={onCancel} />
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  icon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});
