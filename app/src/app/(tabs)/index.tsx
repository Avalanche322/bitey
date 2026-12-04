/** "Сьогодні": the day's total against the goal, entries by meal, and the big "+". */
import { router } from 'expo-router';
import { useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { goalOn, totals } from '@/domain/calc';
import { addDays, localDay } from '@/domain/dates';
import { MEALS, type LogEntry, type Meal } from '@/domain/types';
import { copyMeal, entriesForDay, goals } from '@/db/queries';
import { softDelete } from '@/db/repo';
import { useDraft } from '@/features/draft';
import { useData, useDb } from '@/features/hooks';
import { useAuth } from '@/auth/provider';
import { useSync } from '@/sync/provider';
import { dayTitle, grams, kcal, MEAL_LABEL } from '@/ui/format';
import { Card, ProgressBar, Row, Screen, Separator } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

function choose(title: string, options: { label: string; destructive?: boolean; run: () => void }[]) {
  if (Platform.OS === 'ios') {
    const labels = [...options.map((o) => o.label), 'Скасувати'];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title,
        options: labels,
        cancelButtonIndex: labels.length - 1,
        destructiveButtonIndex: options.findIndex((o) => o.destructive),
      },
      (i) => options[i]?.run(),
    );
  } else {
    Alert.alert(title, undefined, [
      ...options.map((o) => ({ text: o.label, onPress: o.run, style: o.destructive ? ('destructive' as const) : undefined })),
      { text: 'Скасувати', style: 'cancel' as const },
    ]);
  }
}

function SyncDot() {
  const t = useTheme();
  const sync = useSync();
  const color =
    sync.state === 'syncing' ? t.warn : sync.state === 'idle' && sync.pending === 0 ? t.ok : t.danger;
  return (
    <Pressable onPress={() => router.push('/settings')} hitSlop={12} accessibilityLabel="Стан синхронізації">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
        {sync.pending > 0 ? <Text style={{ color: t.muted, fontSize: 13 }}>{sync.pending}</Text> : null}
      </View>
    </Pressable>
  );
}

/** The saved session was refused: data stays here, sync waits for a new sign-in. */
function SessionExpired() {
  const t = useTheme();
  const { status } = useAuth();
  if (status !== 'expired') return null;
  return (
    <Pressable onPress={() => router.push('/login')} accessibilityRole="button">
      <Card>
        <Text style={{ color: t.danger, fontWeight: '600' }}>Сесія завершилась</Text>
        <Text style={{ color: t.muted }}>Записи зберігаються на телефоні. Увійдіть, щоб синхронізувати.</Text>
      </Card>
    </Pressable>
  );
}

function Macro({ label, value, goal, color }: { label: string; value: number; goal: number | undefined; color: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ color: t.muted, fontSize: 12 }}>
        {label} {Math.round(value)}
        {goal ? `/${goal}` : ''}
      </Text>
      <ProgressBar value={value} max={goal ?? 0} color={color} />
    </View>
  );
}

export default function Today() {
  const t = useTheme();
  const db = useDb();
  const draft = useDraft();
  const today = localDay();
  const [day, setDay] = useState(today);

  const entries = useData((d) => entriesForDay(d, day), [day]) ?? [];
  const goal = goalOn(useData(goals, []) ?? [], day);
  const total = totals(entries);
  const left = goal ? goal.kcal - total.kcal : null;

  const startAdding = (meal?: Meal) => {
    draft.start(day, meal);
    router.push('/add');
  };

  const mealActions = (meal: Meal) =>
    choose(MEAL_LABEL[meal], [
      { label: 'Додати', run: () => startAdding(meal) },
      {
        label: 'Повторити з учора',
        run: async () => {
          const n = await copyMeal(db, addDays(day, -1), meal, day);
          if (n === 0) Alert.alert('Учора цей прийом їжі порожній');
        },
      },
      {
        label: 'Копіювати на завтра',
        run: async () => {
          await copyMeal(db, day, meal, addDays(day, 1));
        },
      },
    ]);

  const entryActions = (e: LogEntry) =>
    choose(e.name_snapshot, [
      { label: 'Змінити', run: () => router.push({ pathname: '/entry/[id]', params: { id: e.id } }) },
      { label: 'Видалити', destructive: true, run: () => softDelete(db, 'log_entries', [e.id]) },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Screen>
        <View style={styles.dayRow}>
          <Pressable onPress={() => setDay(addDays(day, -1))} hitSlop={16} accessibilityLabel="Попередній день">
            <Text style={[styles.arrow, { color: t.accent }]}>‹</Text>
          </Pressable>
          <Pressable onPress={() => setDay(today)} style={{ flex: 1 }}>
            <Text style={[styles.dayTitle, { color: t.text }]} numberOfLines={1}>
              {dayTitle(day, today)}
            </Text>
          </Pressable>
          <Pressable onPress={() => setDay(addDays(day, 1))} hitSlop={16} accessibilityLabel="Наступний день">
            <Text style={[styles.arrow, { color: t.accent }]}>›</Text>
          </Pressable>
          <SyncDot />
        </View>
        <SessionExpired />

        <Card>
          <Text style={[styles.big, { color: t.text }]}>
            {kcal(total.kcal)}
            <Text style={{ color: t.muted, fontSize: 22 }}> / {goal ? kcal(goal.kcal) : '—'} ккал</Text>
          </Text>
          <ProgressBar value={total.kcal} max={goal?.kcal ?? 0} />
          <Text style={{ color: left !== null && left < 0 ? t.danger : t.muted }}>
            {left === null ? 'Ціль не задана — Налаштування' : left >= 0 ? `Лишилось ${kcal(left)} ккал` : `Перевищено на ${kcal(-left)} ккал`}
          </Text>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Macro label="Б" value={total.protein} goal={goal?.protein_g} color={t.protein} />
            <Macro label="Ж" value={total.fat} goal={goal?.fat_g} color={t.fat} />
            <Macro label="В" value={total.carbs} goal={goal?.carbs_g} color={t.carbs} />
          </View>
        </Card>

        {MEALS.map((meal) => {
          const list = entries.filter((e) => e.meal === meal);
          const sum = totals(list).kcal;
          return (
            <Card key={meal} style={{ gap: 0 }}>
              <Pressable onPress={() => startAdding(meal)} onLongPress={() => mealActions(meal)} style={styles.mealHeader}>
                <Text style={{ color: t.text, fontSize: 17, fontWeight: '600' }}>{MEAL_LABEL[meal]}</Text>
                <Text style={{ color: t.muted }}>{list.length ? `${kcal(sum)} ккал` : '+'}</Text>
              </Pressable>
              {list.map((e) => (
                <View key={e.id}>
                  <Separator />
                  <Row
                    title={e.name_snapshot}
                    subtitle={`${grams(e.grams)} г`}
                    right={<Text style={{ color: t.text }}>{kcal(e.kcal)}</Text>}
                    onPress={() => router.push({ pathname: '/entry/[id]', params: { id: e.id } })}
                    onLongPress={() => entryActions(e)}
                  />
                </View>
              ))}
            </Card>
          );
        })}
        <Text style={{ color: t.muted, fontSize: 12, textAlign: 'center' }}>
          Тап по прийому їжі — додати, довгий тап — повторити з учора
        </Text>
      </Screen>

      <Pressable
        onPress={() => startAdding()}
        accessibilityRole="button"
        accessibilityLabel="Додати їжу"
        style={({ pressed }) => [styles.fab, { backgroundColor: t.accent, opacity: pressed ? 0.8 : 1 }]}>
        <Text style={{ color: t.accentText, fontSize: 34, lineHeight: 36 }}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  arrow: { fontSize: 34, lineHeight: 36, paddingHorizontal: 4 },
  dayTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  big: { fontSize: 40, fontWeight: '700' },
  mealHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4, minHeight: 36 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 100,
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
});
