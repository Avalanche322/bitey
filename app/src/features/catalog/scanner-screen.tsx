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
import { Button, IconButton } from '@/shared/ui/kit';
import { strings } from '@/shared/i18n';

export default function Scanner() {
  const db = useDb();
  const draft = useDraft();
  const { api } = useSync();
  const [permission, requestPermission] = useCameraPermissions();
  const [busy, setBusy] = useState(false);
  // The flash stays on while it is on: for a barcode in a dim kitchen or a shop shelf.
  const [torch, setTorch] = useState(false);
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
      const s = strings();
      Alert.alert(
        notFound ? s.scanner.notFound : s.scanner.failed,
        notFound ? s.scanner.notInOff(code) : (e as Error).message,
        [
          ...(notFound && api
            ? [{ text: s.scanner.searchByName, onPress: () => searchBarcodeOnWeb(code, target ? (food) => target({ food }) : undefined) }]
            : []),
          { text: s.common.createManually, onPress: () => router.replace({ pathname: '/product', params: { barcode: code, add: '1' } }) },
          { text: s.scanner.again, style: 'cancel', onPress: () => ((handled.current = false), setBusy(false)) },
        ],
      );
    }
  };

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.center}>
        <Text style={styles.hint}>{strings().scanner.cameraNeeded}</Text>
        <Button title={strings().scanner.allowCamera} onPress={requestPermission} />
        <Button title={strings().common.close} kind="plain" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        enableTorch={torch}
        onBarcodeScanned={busy ? undefined : onScanned}
      />
      <SafeAreaView style={{ flex: 1 }} pointerEvents="box-none">
        {/* A header like the app's: close on the left, the flash on the right. */}
        <View style={styles.header}>
          <IconButton icon="xmark" glyph="✕" label={strings().common.close} onPress={() => router.back()} iconSize={19} />
          <IconButton
            icon={torch ? 'flashlight.on.fill' : 'flashlight.off.fill'}
            glyph="ϟ"
            label={torch ? strings().scanner.torchOff : strings().scanner.torchOn}
            onPress={() => setTorch((on) => !on)}
            iconSize={20}
          />
        </View>
        <View style={styles.body} pointerEvents="none">
          <Text style={styles.hint}>{strings().scanner.pointAt}</Text>
          <View style={styles.frame} />
          {busy ? <ActivityIndicator color="#fff" size="large" /> : <View style={{ height: 36 }} />}
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: '#000' },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8 },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 32 },
  hint: { color: '#fff', fontSize: 17, textAlign: 'center' },
  frame: { width: 280, height: 160, borderWidth: 3, borderColor: '#fff', borderRadius: 16 },
});
