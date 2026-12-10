/**
 * A scanned barcode Open Food Facts doesn't know, looked up on the web (screen `/web`). The
 * code alone finds shops' listings of other products, and its name is not known, so the user
 * types the name from the pack and the web is searched by it. A find opens the product form
 * in place of this screen, with the barcode, to check it against the label.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { Button, Card, Field, Screen } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { checkWebFind, WebResults, webSearchTarget } from './web-finds';
import { useStrings } from '@/shared/i18n';

export default function WebSearchScreen() {
  const t = useTheme();
  const s = useStrings();
  const { barcode, key } = useLocalSearchParams<{ barcode: string; key?: string }>();
  const onSaved = key ? webSearchTarget(key) : undefined;
  const [name, setName] = useState('');
  // What was searched: a new name starts a new search.
  const [q, setQ] = useState('');
  const search = () => setQ(name.trim());

  return (
    <Screen edges={['bottom']}>
      <Text style={{ color: t.muted, fontSize: 15 }}>{s.web.barcodeByName(barcode)}</Text>
      <Field
        label={s.web.packName}
        placeholder={s.web.packNameHint}
        value={name}
        onChangeText={setName}
        autoFocus
        returnKeyType="search"
        onSubmitEditing={search}
      />
      {q ? (
        <Card>
          <WebResults
            key={q}
            auto
            what={{ q }}
            onPick={(find) => checkWebFind({ find, said: q, barcode, onSaved }, { add: !onSaved, replace: true })}
          />
        </Card>
      ) : (
        <Button title={s.common.searchWeb} disabled={!name.trim()} onPress={search} />
      )}
      <Button
        title={s.common.createManually}
        kind="secondary"
        onPress={() => router.replace({ pathname: '/product', params: { barcode, add: '1', ...(name.trim() ? { name: name.trim() } : {}) } })}
      />
    </Screen>
  );
}
