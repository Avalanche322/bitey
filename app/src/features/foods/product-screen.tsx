/**
 * Product card. Opens as:
 *   ?id=…       edit one of my products
 *   ?code=…     an Open Food Facts product → "Зберегти в мої продукти" (adopt, done locally)
 *   ?barcode=…  new product typed from the label, barcode prefilled
 *   ?web=…      new product filled from a web find, to check against the label
 *               (docs/adr/0010-web-search.md); saving hands it to whoever asked for it
 *   &add=1      after saving, put it into the review list
 */
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Switch, Text, View } from 'react-native';

import { siteOf, webFindFor } from '@/features/catalog/web-finds';
import { defaultGrams, aliasesFor, portionsFor, productFood } from '@/shared/db/queries';
import { getById } from '@/shared/db/repo';
import { useDraft } from '@/shared/lib/draft';
import { useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { PortionsEditor, newPortion, type PortionForm } from './portions-editor';
import { deleteFood, saveProduct } from './save-food';
import type { ProductSource } from '@/shared/domain/types';
import { useSync } from '@/features/sync/provider';
import { numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, Screen, SectionHeader } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';

interface Form {
  name: string;
  original_name: string | null;
  kcal: string;
  protein: string;
  fat: string;
  carbs: string;
  fiber: string;
  barcode: string;
  off_code: string | null;
  source: ProductSource;
  source_url: string | null;
  is_favorite: boolean;
  aliases: string;
  image_url: string | null;
  per_ml: boolean;
}

const empty: Form = {
  name: '',
  original_name: null,
  kcal: '',
  protein: '',
  fat: '',
  carbs: '',
  fiber: '',
  barcode: '',
  off_code: null,
  source: 'manual',
  source_url: null,
  is_favorite: false,
  aliases: '',
  image_url: null,
  per_ml: false,
};

export default function ProductScreen() {
  const t = useTheme();
  const db = useDb();
  const draft = useDraft();
  const { api } = useSync();
  const params = useLocalSearchParams<{ id?: string; code?: string; barcode?: string; name?: string; web?: string; add?: string }>();
  const handoff = params.web ? webFindFor(params.web) : undefined;
  const [form, setForm] = useState<Form | null>(null);
  const [portions, setPortions] = useState<PortionForm[]>([]);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  useEffect(() => {
    (async () => {
      try {
        if (params.id) {
          const p = await getById(db, 'products', params.id);
          if (!p || p.deleted_at) throw new Error('Продукт ще не синхронізовано на цей пристрій');
          const aliases = await aliasesFor(db, p.id);
          const stored = await portionsFor(db, { kind: 'product', id: p.id });
          setForm({
            ...empty,
            name: p.name,
            original_name: p.original_name,
            kcal: numberText(p.kcal_100g),
            protein: numberText(p.protein_100g),
            fat: numberText(p.fat_100g),
            carbs: numberText(p.carbs_100g),
            fiber: numberText(p.fiber_100g),
            barcode: p.barcode ?? '',
            off_code: p.off_code,
            source: p.source,
            source_url: p.source_url,
            is_favorite: p.is_favorite,
            aliases: aliases.map((a) => a.alias).join(', '),
          });
          setPortions(stored.map((s) => ({ key: s.id, id: s.id, name: s.name, grams: numberText(s.grams) })));
        } else if (params.code) {
          if (!api) throw new Error('Сервер не налаштований');
          const c = await api.catalogBarcode(params.code);
          setForm({
            ...empty,
            name: c.name_uk ?? c.name,
            original_name: [c.name, c.brand].filter(Boolean).join(' · '),
            kcal: numberText(c.kcal_100g),
            protein: numberText(c.protein_100g),
            fat: numberText(c.fat_100g),
            carbs: numberText(c.carbs_100g),
            fiber: numberText(c.fiber_100g),
            barcode: c.code,
            off_code: c.code,
            source: 'off',
            image_url: c.image_url,
            per_ml: c.nutrition_per === '100ml',
          });
          setPortions([newPortion()]);
        } else if (params.web) {
          if (!handoff) throw new Error('Знахідка вже недоступна — пошукайте ще раз');
          const f = handoff.find;
          setForm({
            ...empty,
            name: handoff.said ?? f.name ?? '',
            original_name: [f.name ?? f.title, f.brand].filter(Boolean).join(' · ') || null,
            kcal: numberText(f.kcal_100g),
            protein: numberText(f.protein_100g),
            fat: numberText(f.fat_100g),
            carbs: numberText(f.carbs_100g),
            fiber: numberText(f.fiber_100g),
            barcode: handoff.barcode ?? '',
            source: 'web',
            source_url: f.url,
            per_ml: f.per === '100ml',
          });
          setPortions([newPortion()]);
        } else {
          setForm({ ...empty, name: params.name ?? '', barcode: params.barcode ?? '' });
          setPortions([newPortion()]);
        }
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [db, api, params.id, params.code, params.barcode, params.name, params.web, handoff]);

  if (error) {
    return (
      <Screen edges={[]}>
        <Text style={{ color: t.danger }}>{error}</Text>
        <Button title="Назад" kind="secondary" onPress={() => goBack('/mine')} />
      </Screen>
    );
  }
  if (!form) return <ActivityIndicator style={{ marginTop: 40 }} />;

  const kcal = parseNumber(form.kcal);
  const valid = form.name.trim() !== '' && kcal !== null && kcal >= 0;
  const num = (s: string) => Math.max(0, parseNumber(s) ?? 0);

  const save = async () => {
    if (!valid) return;
    const id = await saveProduct(
      db,
      params.id,
      {
        name: form.name.trim(),
        original_name: form.original_name,
        kcal_100g: kcal!,
        protein_100g: num(form.protein),
        fat_100g: num(form.fat),
        carbs_100g: num(form.carbs),
        fiber_100g: parseNumber(form.fiber),
        source: form.source,
        barcode: form.barcode.trim() || null,
        off_code: form.off_code,
        source_url: form.source_url,
        is_favorite: form.is_favorite,
      },
      form.aliases.split(','),
      portions,
    );
    if (handoff?.onSaved) {
      const p = await getById(db, 'products', id);
      handoff.onSaved(productFood(p!));
    } else if (params.add) {
      const p = await getById(db, 'products', id);
      const food = productFood(p!);
      draft.add(food, await defaultGrams(db, food), form.source === 'off' || (form.source === 'web' && handoff?.barcode) ? 'barcode' : 'manual');
    }
    goBack('/mine');
  };

  const remove = () =>
    Alert.alert('Видалити продукт?', 'Записи в журналі залишаться.', [
      { text: 'Скасувати', style: 'cancel' },
      {
        text: 'Видалити',
        style: 'destructive',
        onPress: async () => {
          await deleteFood(db, { kind: 'product', id: params.id! });
          goBack('/mine');
        },
      },
    ]);

  const unit = form.per_ml ? '100 мл' : '100 г';
  return (
    <Screen edges={[]}>
      <Stack.Screen
        options={{ title: params.id ? 'Мій продукт' : params.code ? 'Open Food Facts' : params.web ? 'З інтернету' : 'Новий продукт' }}
      />
      {params.web ? (
        <Text style={{ color: t.warn, fontSize: 14 }}>
          Значення прочитані зі сторінки автоматично. Звірте їх з етикеткою й виправте, якщо треба.
        </Text>
      ) : null}
      {form.image_url ? (
        <Image source={{ uri: form.image_url }} style={{ height: 160, borderRadius: 12 }} contentFit="contain" />
      ) : null}
      {form.original_name ? <Label muted>{form.original_name}</Label> : null}
      <Card>
        <Field label="Моя назва" value={form.name} onChangeText={(name) => set({ name })} placeholder="Молоко 2%" />
        <Field
          label="Синоніми через кому (для пошуку, пізніше — для голосу)"
          value={form.aliases}
          onChangeText={(aliases) => set({ aliases })}
          placeholder="молоко, молочко"
        />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Label>Улюблений</Label>
          <Switch value={form.is_favorite} onValueChange={(is_favorite) => set({ is_favorite })} />
        </View>
      </Card>

      <SectionHeader>На {unit}</SectionHeader>
      <Card>
        <Field label="Калорії, ккал" value={form.kcal} onChangeText={(v) => set({ kcal: v })} keyboardType="decimal-pad" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label="Білки, г" value={form.protein} onChangeText={(v) => set({ protein: v })} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Жири, г" value={form.fat} onChangeText={(v) => set({ fat: v })} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Вугл., г" value={form.carbs} onChangeText={(v) => set({ carbs: v })} keyboardType="decimal-pad" />
        </View>
        <Field label="Клітковина, г (необов'язково)" value={form.fiber} onChangeText={(v) => set({ fiber: v })} keyboardType="decimal-pad" />
        <Field label="Штрихкод" value={form.barcode} onChangeText={(barcode) => set({ barcode })} keyboardType="number-pad" />
        {form.per_ml ? <Label muted>Значення на 100 мл: у записі 1 мл рахується як 1 г.</Label> : null}
      </Card>

      <SectionHeader>Мої порції</SectionHeader>
      <Card>
        <PortionsEditor value={portions} onChange={setPortions} />
      </Card>

      <Button title={params.id ? 'Зберегти' : 'Зберегти в мої продукти'} onPress={save} disabled={!valid} />
      {params.id ? <Button title="Видалити продукт" kind="danger" onPress={remove} /> : null}
      {form.source === 'off' ? <Label muted>Дані: Open Food Facts (ODbL)</Label> : null}
      {form.source === 'web' && form.source_url ? (
        <Pressable
          onPress={() => void WebBrowser.openBrowserAsync(form.source_url!)}
          accessibilityRole="link"
          style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ color: t.accent, fontSize: 15 }} numberOfLines={1}>
            {`Джерело: ${siteOf(form.source_url)} ↗`}
          </Text>
        </Pressable>
      ) : null}
    </Screen>
  );
}
