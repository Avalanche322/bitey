import { Tabs } from 'expo-router';

/** Web (development preview): JavaScript tabs, since native tabs are iOS/Android only. */
export function AppTabs() {
  return (
    <Tabs screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Сьогодні' }} />
      <Tabs.Screen name="mine" options={{ title: 'Мої продукти' }} />
      <Tabs.Screen name="settings" options={{ title: 'Налаштування' }} />
    </Tabs>
  );
}
