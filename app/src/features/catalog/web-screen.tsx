/**
 * A scanned barcode Open Food Facts doesn't know, looked up on the web (screen `/web`). A
 * find opens the product form in place of this screen, to check it against the label.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';

import { Button, Card, Screen } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { checkWebFind, WebResults, webSearchTarget } from './web-finds';
import { useStrings } from '@/shared/i18n';

export default function WebSearchScreen() {
  const t = useTheme();
  const s = useStrings();
  const { barcode, key } = useLocalSearchParams<{ barcode: string; key?: string }>();
  const onSaved = key ? webSearchTarget(key) : undefined;

  return (
    <Screen edges={['bottom']}>
      <Text style={{ color: t.muted, fontSize: 15 }}>
        {s.web.barcodeSearching(barcode)}
      </Text>
      <Card>
        <WebResults
          auto
          what={{ barcode }}
          onPick={(find) => checkWebFind({ find, barcode, onSaved }, { add: !onSaved, replace: true })}
        />
      </Card>
      <Button
        title={s.common.createManually}
        kind="secondary"
        onPress={() => router.replace({ pathname: '/product', params: { barcode, add: '1' } })}
      />
    </Screen>
  );
}
