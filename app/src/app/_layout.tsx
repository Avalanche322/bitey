import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { AuthProvider } from '@/features/auth/provider';
import type { Db } from '@/shared/db/db';
import { migrate } from '@/shared/db/schema';
import { DraftProvider } from '@/shared/lib/draft';
import { SyncProvider } from '@/features/sync/provider';
import { restoreTheme } from '@/shared/ui/theme-preference';
import { useStrings } from '@/shared/i18n';
import { restoreLanguage } from '@/shared/i18n/language';
import { useTheme } from '@/shared/ui/theme';

async function init(db: SQLiteDatabase) {
  await migrate(db as unknown as Db);
  await restoreTheme(db as unknown as Db);
  await restoreLanguage(db as unknown as Db);
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const t = useTheme();
  const s = useStrings();
  const nav = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider value={{ ...nav, colors: { ...nav.colors, primary: t.accent, background: t.bg, card: t.bg } }}>
      <SQLiteProvider databaseName="calories.db" onInit={init}>
        <AuthProvider>
          <SyncProvider>
            <DraftProvider>
              <Stack screenOptions={{ headerBackTitle: s.common.back, headerTintColor: t.accent, contentStyle: { backgroundColor: t.bg } }}>
                <Stack.Screen name="index" options={{ title: 'Bitey', headerShadowVisible: false }} />
                <Stack.Screen name="scanner" options={{ presentation: 'fullScreenModal', headerShown: false }} />
                <Stack.Screen name="add" options={{ title: s.titles.add }} />
                <Stack.Screen name="product" options={{ title: s.titles.product }} />
                <Stack.Screen name="catalog" options={{ title: 'Open Food Facts' }} />
                <Stack.Screen name="web" options={{ title: s.titles.web }} />
                <Stack.Screen name="recipe" options={{ title: s.titles.recipe }} />
                <Stack.Screen name="mine" options={{ title: s.titles.foods }} />
                <Stack.Screen name="settings" options={{ title: s.titles.settings }} />
                <Stack.Screen
                  name="entry/[id]"
                  options={{ presentation: 'formSheet', title: s.titles.entry, sheetAllowedDetents: [0.5, 1] }}
                />
                <Stack.Screen name="login" options={{ headerShown: false, gestureEnabled: false }} />
              </Stack>
            </DraftProvider>
          </SyncProvider>
        </AuthProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
