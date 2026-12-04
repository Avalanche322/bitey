import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { AuthProvider } from '@/auth/provider';
import type { Db } from '@/db/db';
import { migrate } from '@/db/schema';
import { DraftProvider } from '@/features/draft';
import { SyncProvider } from '@/sync/provider';
import { restoreTheme } from '@/ui/theme-preference';
import { useTheme } from '@/ui/theme';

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
                <Stack.Screen name="index" options={{ title: 'Калорії', headerShadowVisible: false }} />
                <Stack.Screen
                  name="add"
                  options={{ presentation: 'formSheet', title: 'Додати', sheetAllowedDetents: [0.6, 1], sheetGrabberVisible: true }}
                />
                <Stack.Screen name="review" options={{ title: 'Перевірка запису' }} />
                <Stack.Screen name="scanner" options={{ presentation: 'fullScreenModal', headerShown: false }} />
                <Stack.Screen name="product" options={{ title: 'Продукт' }} />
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
