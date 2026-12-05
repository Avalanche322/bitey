/** An Open Food Facts product as a page, opened from a search list to check it before choosing. */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';

import type { CatalogProduct } from '@/shared/api/client';
import { CatalogDetails, chooserFor, seenCatalog } from './catalog-view';
import { goBack } from '@/shared/lib/nav';
import { useSync } from '@/features/sync/provider';
import { Button, Screen } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';

export default function CatalogPage() {
  const t = useTheme();
  const { code = '' } = useLocalSearchParams<{ code?: string }>();
  const { api } = useSync();
  const [product, setProduct] = useState<CatalogProduct | null>(() => seenCatalog(code) ?? null);
  const [error, setError] = useState<string | null>(null);
  const choose = chooserFor(code);

  // Not seen in a list in this run of the app: the server has it cached.
  useEffect(() => {
    if (product || !code || !api) return;
    let live = true;
    api
      .catalogBarcode(code)
      .then((p) => live && setProduct(p))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [api, code, product]);

  const failed = error ?? (!product && !api ? 'Немає зв’язку із сервером' : null);
  return (
    <Screen edges={['bottom']}>
      {product ? <CatalogDetails product={product} /> : failed ? <Text style={{ color: t.warn }}>{failed}</Text> : <ActivityIndicator />}
      {product && choose ? (
        <Button
          title="Вибрати цей продукт"
          onPress={() => {
            goBack('/');
            choose();
          }}
        />
      ) : null}
    </Screen>
  );
}
