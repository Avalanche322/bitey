/** Barcode scanner: my product → straight into the review list; else Open Food Facts card. */
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { catalogByBarcode } from '@/shared/api/catalog';
import { ApiError } from '@/shared/api/client';
import { defaultGrams, productByBarcode, productFood } from '@/shared/db/queries';
import { takeScanTarget } from './catalog-view';
import { searchBarcodeOnWeb } from './web-finds';
import { useDraft } from '@/shared/lib/draft';
import { useDb } from '@/shared/db/hooks';
import { useSync } from '@/features/sync/provider';
import { Button } from '@/shared/ui/kit';

export default function Scanner() {
  const db = useDb();
  const draft = useDraft();
  const { api } = useSync();
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);
  // Opened for a chat item («Сканувати штрихкод» in its search card): the find goes there.
  const [target] = useState(takeScanTarget);

  const onScanned = async ({ data }: BarcodeScanningResult) => {
    if (handled.current) return;
    handled.current = true;
    setBusy(true);
    const code = data.trim();
    try {
      const mine = await productByBarcode(db, code);
      if (mine && target) {
        target({ food: productFood(mine) });
        router.back();
        return;
      }
      if (mine) {
        const food = productFood(mine);
        draft.add(food, await defaultGrams(db, food), 'barcode');
        router.back(); // the add chat on the main screen picks it up
        return;
      }
      // Through the server (warms its cache; the card loads it again), or OFF straight away.
      const catalog = await catalogByBarcode(db, api, code);
      if (target) {
        target({ catalog });
        router.back();
        return;
      }
      router.replace({ pathname: '/product', params: { code, add: '1' } });
    } catch (e) {
      const notFound = e instanceof ApiError && e.status === 404;
      Alert.alert(
        notFound ? 'Продукт не знайдено' : 'Не вдалося знайти продукт',
        notFound ? `Штрихкоду ${code} немає в Open Food Facts. Можна пошукати сторінки з ним в інтернеті.` : (e as Error).message,
        [
          ...(notFound && api
            ? [{ text: 'Шукати в інтернеті', onPress: () => searchBarcodeOnWeb(code, target ? (food) => target({ food }) : undefined) }]
            : []),
          { text: 'Створити вручну', onPress: () => router.replace({ pathname: '/product', params: { barcode: code, add: '1' } }) },
          { text: 'Сканувати ще', style: 'cancel', onPress: () => ((handled.current = false), setBusy(false)) },
        ],
      );
    }
  };

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.hint}>Потрібен доступ до камери, щоб читати штрихкоди.</Text>
        <Button title="Дозволити камеру" onPress={requestPermission} />
        <Button title="Закрити" kind="plain" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        onBarcodeScanned={busy ? undefined : onScanned}
      />
      <SafeAreaView style={styles.overlay} pointerEvents="box-none">
        <Text style={styles.hint}>Наведіть на штрихкод</Text>
        <View style={styles.frame} />
        {busy ? <ActivityIndicator color="#fff" size="large" /> : <View style={{ height: 36 }} />}
        <Button title="Закрити" kind="secondary" onPress={() => router.back()} style={{ alignSelf: 'stretch', marginHorizontal: 32 }} />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: '#000' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'space-evenly' },
  hint: { color: '#fff', fontSize: 17, textAlign: 'center' },
  frame: { width: 280, height: 160, borderWidth: 3, borderColor: '#fff', borderRadius: 16 },
});
