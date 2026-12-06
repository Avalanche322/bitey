import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { AuthProvider } from '@/features/auth/provider';
import type { Db } from '@/shared/db/db';
import { migrate } from '@/shared/db/schema';
import { DraftProvider } from '@/shared/lib/draft';
import { SyncProvider } from '@/features/sync/provider';
import { restoreTheme } from '@/shared/ui/theme-preference';
import { useTheme } from '@/shared/ui/theme';

async function init(db: SQLiteDatabase) {
  await migrate(db as unknown as Db);
  await restoreTheme(db as unknown as Db);
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const t = useTheme();
  const nav = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider value={{ ...nav, colors: { ...nav.colors, primary: t.accent, background: t.bg, card: t.bg } }}>
      <SQLiteProvider databaseName="calories.db" onInit={init}>
        <AuthProvider>
          <SyncProvider>
            <DraftProvider>
              <Stack screenOptions={{ headerBackTitle: 'Назад', headerTintColor: t.accent, contentStyle: { backgroundColor: t.bg } }}>
                <Stack.Screen name="index" options={{ title: 'Bitey', headerShadowVisible: false }} />
                <Stack.Screen name="scanner" options={{ presentation: 'fullScreenModal', headerShown: false }} />
                <Stack.Screen name="add" options={{ title: 'Додати' }} />
                <Stack.Screen name="product" options={{ title: 'Продукт' }} />
                <Stack.Screen name="catalog" options={{ title: 'Open Food Facts' }} />
                <Stack.Screen name="web" options={{ title: 'Пошук в інтернеті' }} />
                <Stack.Screen name="recipe" options={{ title: 'Страва' }} />
                <Stack.Screen name="mine" options={{ title: 'Мої продукти й страви' }} />
                <Stack.Screen name="settings" options={{ title: 'Налаштування' }} />
                <Stack.Screen
                  name="entry/[id]"
                  options={{ presentation: 'formSheet', title: 'Запис', sheetAllowedDetents: [0.5, 1] }}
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
