import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { useColorScheme } from 'react-native';

import { AuthProvider } from '@/auth/provider';
import type { Db } from '@/db/db';
import { migrate } from '@/db/schema';
import { DraftProvider } from '@/features/draft';
import { SyncProvider } from '@/sync/provider';

async function init(db: SQLiteDatabase) {
  await migrate(db as unknown as Db);
}

export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <SQLiteProvider databaseName="calories.db" onInit={init}>
        <AuthProvider>
          <SyncProvider>
            <DraftProvider>
              <Stack screenOptions={{ headerBackTitle: 'Назад' }}>
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                <Stack.Screen name="add" options={{ presentation: 'modal', title: 'Додати' }} />
                <Stack.Screen name="review" options={{ title: 'Перевірка запису' }} />
                <Stack.Screen name="scanner" options={{ presentation: 'fullScreenModal', headerShown: false }} />
                <Stack.Screen name="product" options={{ title: 'Продукт' }} />
                <Stack.Screen name="recipe" options={{ title: 'Страва' }} />
                <Stack.Screen name="entry/[id]" options={{ presentation: 'formSheet', title: 'Запис', sheetAllowedDetents: [0.5, 1] }} />
                <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
                <Stack.Screen name="login" options={{ headerShown: false, gestureEnabled: false }} />
              </Stack>
            </DraftProvider>
          </SyncProvider>
        </AuthProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
