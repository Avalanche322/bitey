/**
 * An Open Food Facts product as a page: photo, names, brand, barcode and values per 100 g, to
 * make sure it is the product in my hands before choosing it (screen `/catalog`).
 */
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Text, View } from 'react-native';

import type { CatalogProduct } from '@/shared/api/client';
import type { Food } from '@/shared/db/queries';
import { grams, kcal } from '@/shared/ui/format';
import { Button, Card, Separator } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';

/** Products already shown in a list, so the page opens at once, even offline. */
const seen = new Map<string, CatalogProduct>();
/** What «Вибрати» does for a product opened from a list; absent: the page only shows it. */
const choosers = new Map<string, () => void>();

export const seenCatalog = (code: string) => seen.get(code);
export const chooserFor = (code: string) => choosers.get(code);

/** Found by the barcode scanner: one of my products, or an Open Food Facts one. */
export type Scanned = { food: Food; catalog?: undefined } | { food?: undefined; catalog: CatalogProduct };
let scanTarget: ((found: Scanned) => void) | null = null;

/** Open the scanner for one chat item: what it finds replaces that item, not a new list. */
export function scanInto(onFound: (found: Scanned) => void) {
  scanTarget = onFound;
  router.push('/scanner');
}

/** The scanner takes its target once; opened from the menu, it has none. */
export function takeScanTarget() {
  const target = scanTarget;
  scanTarget = null;
  return target;
}

export function openCatalog(product: CatalogProduct, onChoose?: () => void) {
  seen.set(product.code, product);
  if (onChoose) choosers.set(product.code, onChoose);
  else choosers.delete(product.code);
  router.push({ pathname: '/catalog', params: { code: product.code } });
}

const COUNTRY: Record<string, string> = {
  'en:poland': 'Польща',
  'en:ukraine': 'Україна',
  'en:germany': 'Німеччина',
  'en:france': 'Франція',
  'en:czech-republic': 'Чехія',
  'en:italy': 'Італія',
  'en:spain': 'Іспанія',
  'en:united-kingdom': 'Велика Британія',
};
const countryName = (tag: string) => COUNTRY[tag] ?? tag.replace(/^\w+:/, '').replace(/-/g, ' ');

/** OFF serves each photo in several sizes; the list's 200 px one is too small for a page. */
export const bigPhoto = (url: string) => url.replace(/\.(100|200)\.jpg$/, '.400.jpg');

export const offUrl = (code: string) => `https://world.openfoodfacts.org/product/${encodeURIComponent(code)}`;

export function CatalogDetails({ product: p }: { product: CatalogProduct }) {
  const t = useTheme();
  const per = p.nutrition_per === '100ml' ? '100 мл' : '100 г';
  const names = [p.name_pl, p.name_uk, p.name_en].filter((n, i, all): n is string => !!n && n !== p.name && all.indexOf(n) === i);
  const rows: [string, string][] = [
    ['Енергія', `${kcal(p.kcal_100g)} ккал`],
    ['Білки', `${grams(p.protein_100g)} г`],
    ['Жири', `${grams(p.fat_100g)} г`],
    ['Вуглеводи', `${grams(p.carbs_100g)} г`],
    ...(p.fiber_100g != null ? [['Клітковина', `${grams(p.fiber_100g)} г`] as [string, string]] : []),
  ];

  return (
    <>
      {p.image_url ? (
        <Image source={{ uri: bigPhoto(p.image_url) }} placeholder={{ uri: p.image_url }} style={{ height: 240, borderRadius: 12 }} contentFit="contain" />
      ) : (
        <Text style={{ color: t.muted }}>Фото в Open Food Facts немає</Text>
      )}
      <View style={{ gap: 4 }}>
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '700' }}>{p.name}</Text>
        {names.map((n) => (
          <Text key={n} style={{ color: t.muted, fontSize: 15 }}>
            {n}
          </Text>
        ))}
        {p.brand ? <Text style={{ color: t.text, fontSize: 15 }}>{`Бренд: ${p.brand}`}</Text> : null}
        <Text style={{ color: t.muted, fontSize: 13 }}>{`Штрихкод ${p.code}`}</Text>
        {p.countries.length ? <Text style={{ color: t.muted, fontSize: 13 }}>{`Продається: ${p.countries.map(countryName).join(', ')}`}</Text> : null}
      </View>
      <Card style={{ gap: 0 }}>
        <Text style={{ color: t.muted, fontSize: 13, paddingBottom: 6 }}>{`На ${per}`}</Text>
        {rows.map(([label, value], i) => (
          <View key={label}>
            {i > 0 ? <Separator /> : null}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 }}>
              <Text style={{ color: t.text, fontSize: 16 }}>{label}</Text>
              <Text style={{ color: t.text, fontSize: 16, fontVariant: ['tabular-nums'] }}>{value}</Text>
            </View>
          </View>
        ))}
      </Card>
      <Button title="Відкрити в Open Food Facts" kind="plain" onPress={() => void WebBrowser.openBrowserAsync(offUrl(p.code))} />
    </>
  );
}
