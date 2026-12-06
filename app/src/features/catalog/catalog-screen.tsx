/** An Open Food Facts product as a page, opened from a search list to check it before choosing. */
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text } from 'react-native';

import { catalogByBarcode } from '@/shared/api/catalog';
import type { CatalogProduct } from '@/shared/api/client';
import { useDb } from '@/shared/db/hooks';
import { CatalogDetails, chooserFor, seenCatalog } from './catalog-view';
import { goBack } from '@/shared/lib/nav';
import { useSync } from '@/features/sync/provider';
import { Button, Screen } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

export default function CatalogPage() {
  const t = useTheme();
  const s = useStrings();
  const { code = '' } = useLocalSearchParams<{ code?: string }>();
  const { api } = useSync();
  const db = useDb();
  const [product, setProduct] = useState<CatalogProduct | null>(() => seenCatalog(code) ?? null);
  const [error, setError] = useState<string | null>(null);
  const choose = chooserFor(code);

  // Not seen in a list in this run of the app: the server has it cached, or OFF straight away.
  useEffect(() => {
    if (product || !code) return;
    let live = true;
    catalogByBarcode(db, api, code)
      .then((p) => live && setProduct(p))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [api, code, db, product]);

  const failed = error;
  return (
    <Screen edges={['bottom']}>
      {product ? <CatalogDetails product={product} /> : failed ? <Text style={{ color: t.warn }}>{failed}</Text> : <ActivityIndicator />}
      {product && choose ? (
        <Button
          title={s.catalog.choose}
          onPress={() => {
            goBack('/');
            choose();
          }}
        />
      ) : null}
    </Screen>
  );
}
