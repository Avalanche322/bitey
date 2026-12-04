/**
 * The main (and only top-level) screen: header with logo and ☰ menu, calendar, the day's
 * calories and Б/Ж/В, meals, and the pinned input for text or voice.
 */
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/auth/provider';
import { dailyGoal, totals } from '@/domain/calc';
import { localDay } from '@/domain/dates';
import type { Meal } from '@/domain/types';
import { entriesForDay, goals } from '@/db/queries';
import { useDraft } from '@/features/draft';
import { Calendar } from '@/features/home/calendar';
import { DaySummary } from '@/features/home/day-summary';
import { HeaderMenu } from '@/features/home/header-menu';
import { INPUT_BAR_HEIGHT, InputBar } from '@/features/home/input-bar';
import { MealList } from '@/features/home/meal-list';
import { SideMenu } from '@/features/home/side-menu';
import { useData } from '@/features/hooks';
import { useTheme } from '@/ui/theme';

/** The saved session was refused: data stays here, sync waits for a new sign-in. */
function SessionExpired() {
  const t = useTheme();
  return (
    <Pressable
      onPress={() => router.push('/login')}
      accessibilityRole="button"
      style={[styles.banner, { backgroundColor: t.accentSoft }]}>
      <Text style={{ color: t.text, fontWeight: '600' }}>Сесія завершилась</Text>
      <Text style={{ color: t.muted }}>Записи зберігаються на телефоні. Торкніться, щоб увійти й синхронізувати.</Text>
    </Pressable>
  );
}

export default function Home() {
  const t = useTheme();
  const { status } = useAuth();
  const draft = useDraft();
  const today = localDay();
  const [day, setDay] = useState(today);
  const [menuOpen, setMenuOpen] = useState(false);

  const entries = useData((d) => entriesForDay(d, day), [day]) ?? [];
  const goal = dailyGoal(useData(goals, []) ?? [], day);

  if (status === 'loading') return null;
  if (status === 'signed_out') return <Redirect href="/login" />;

  const add = (meal?: Meal) => {
    draft.start(day, meal);
    router.push('/add');
  };
  const voice = () =>
    Alert.alert('Голосом — скоро', 'Розпізнавання мовлення з’явиться в збірці через Xcode. Поки що опишіть їжу текстом.', [
      { text: 'Скасувати', style: 'cancel' },
      { text: 'Текстом', onPress: () => add() },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <HeaderMenu onOpen={() => setMenuOpen(true)} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, { paddingBottom: INPUT_BAR_HEIGHT + 48 }]}
        keyboardShouldPersistTaps="handled">
        {status === 'expired' ? <SessionExpired /> : null}
        <Calendar day={day} today={today} onChange={setDay} />
        <View style={[styles.card, { backgroundColor: t.card }]}>
          <DaySummary total={totals(entries)} goal={goal} />
        </View>
        <MealList day={day} entries={entries} onAdd={add} />
      </ScrollView>
      <InputBar onText={() => add()} onVoice={voice} />
      <SideMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 16 },
  card: { borderRadius: 20, padding: 20, gap: 12 },
  banner: { borderRadius: 14, padding: 14, gap: 2 },
});
