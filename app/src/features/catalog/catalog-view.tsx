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
import { strings, useStrings } from '@/shared/i18n';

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

const countryName = (tag: string) => strings().catalog.countries[tag] ?? tag.replace(/^\w+:/, '').replace(/-/g, ' ');

/** OFF serves each photo in several sizes; the list's 200 px one is too small for a page. */
export const bigPhoto = (url: string) => url.replace(/\.(100|200)\.jpg$/, '.400.jpg');

export const offUrl = (code: string) => `https://world.openfoodfacts.org/product/${encodeURIComponent(code)}`;

export function CatalogDetails({ product: p }: { product: CatalogProduct }) {
  const t = useTheme();
  const s = useStrings();
  const per = s.u.per(p.nutrition_per === '100ml' ? 'ml' : 'g');
  const g = (n: number) => `${grams(n)} ${s.u.g}`;
  const names = [p.name_pl, p.name_uk, p.name_en].filter((n, i, all): n is string => !!n && n !== p.name && all.indexOf(n) === i);
  const rows: [string, string][] = [
    [s.nutrients.energy, `${kcal(p.kcal_100g)} ${s.u.kcal}`],
    [s.nutrients.protein, g(p.protein_100g)],
    [s.nutrients.fat, g(p.fat_100g)],
    [s.nutrients.carbs, g(p.carbs_100g)],
    ...(p.fiber_100g != null ? [[s.nutrients.fiber, g(p.fiber_100g)] as [string, string]] : []),
  ];

  return (
    <>
      {p.image_url ? (
        <Image source={{ uri: bigPhoto(p.image_url) }} placeholder={{ uri: p.image_url }} style={{ height: 240, borderRadius: 12 }} contentFit="contain" />
      ) : (
        <Text style={{ color: t.muted }}>{s.catalog.noPhoto}</Text>
      )}
      <View style={{ gap: 4 }}>
        <Text style={{ color: t.text, fontSize: 22, fontWeight: '700' }}>{p.name}</Text>
        {names.map((n) => (
          <Text key={n} style={{ color: t.muted, fontSize: 15 }}>
            {n}
          </Text>
        ))}
        {p.brand ? <Text style={{ color: t.text, fontSize: 15 }}>{s.catalog.brand(p.brand)}</Text> : null}
        <Text style={{ color: t.muted, fontSize: 13 }}>{s.catalog.barcode(p.code)}</Text>
        {p.countries.length ? <Text style={{ color: t.muted, fontSize: 13 }}>{s.catalog.soldIn(p.countries.map(countryName).join(', '))}</Text> : null}
      </View>
      <Card style={{ gap: 0 }}>
        <Text style={{ color: t.muted, fontSize: 13, paddingBottom: 6 }}>{s.catalog.per(per)}</Text>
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
      <Button title={s.catalog.openOff} kind="plain" onPress={() => void WebBrowser.openBrowserAsync(offUrl(p.code))} />
    </>
  );
}
