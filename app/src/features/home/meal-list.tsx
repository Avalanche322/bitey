/**
 * Breakfast, lunch, dinner, snacks as an accordion. Tap a meal to open it: its entries (tap
 * to change grams, the bin to remove) and two ways to add: «Додати» (a product or a dish:
 * search and type the grams or pieces) or «Описати» (the chat, text or voice). Long-press a meal to repeat
 * yesterday's or copy it to tomorrow.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';

import { totals } from '@/shared/domain/calc';
import { addDays } from '@/shared/domain/dates';
import { MEALS, type LogEntry, type Meal } from '@/shared/domain/types';
import { copyMeal } from '@/shared/db/queries';
import { softDelete } from '@/shared/db/repo';
import { useDb } from '@/shared/db/hooks';
import { choose } from '@/shared/ui/choose';
import { grams, kcal, mealLabel } from '@/shared/ui/format';
import { Icon, type IconName } from '@/shared/ui/icon';
import { Card, Separator } from '@/shared/ui/kit';
import { TOUCH, useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

const MEAL_ICON: Record<Meal, { name: IconName; glyph: string }> = {
  breakfast: { name: 'sunrise', glyph: '◒' },
  lunch: { name: 'sun.max', glyph: '☀' },
  dinner: { name: 'moon.stars', glyph: '☾' },
  snack: { name: 'carrot', glyph: '◇' },
};

function EntryRow({ entry, onRemove }: { entry: LogEntry; onRemove: () => void }) {
  const t = useTheme();
  const s = useStrings();
  return (
    <View style={styles.entry}>
      <Pressable
        onPress={() => router.push({ pathname: '/entry/[id]', params: { id: entry.id } })}
        accessibilityRole="button"
        accessibilityHint={s.meal.changeAmount}
        style={({ pressed }) => [styles.entryText, { opacity: pressed ? 0.6 : 1 }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={1}>
            {entry.name_snapshot}
          </Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>{`${grams(entry.grams)} ${s.u.g}`}</Text>
        </View>
        <Text style={{ color: t.text, fontSize: 16, fontVariant: ['tabular-nums'] }}>{kcal(entry.kcal)}</Text>
      </Pressable>
      <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={s.meal.remove(entry.name_snapshot)} style={styles.icon}>
        <Icon name="trash" glyph="✕" color={t.muted} size={18} />
      </Pressable>
    </View>
  );
}

export function MealList({ day, entries, onAdd }: { day: string; entries: LogEntry[]; onAdd: (meal: Meal) => void }) {
  const t = useTheme();
  const s = useStrings();
  const db = useDb();
  const [open, setOpen] = useState<Meal | null>(null);

  const toggle = (meal: Meal) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen(open === meal ? null : meal);
  };

  const mealActions = (meal: Meal) =>
    choose(mealLabel(meal), [
      {
        label: s.meal.repeatYesterday,
        run: async () => {
          if ((await copyMeal(db, addDays(day, -1), meal, day)) === 0) Alert.alert(s.meal.yesterdayEmpty);
        },
      },
      { label: s.meal.copyTomorrow, run: () => void copyMeal(db, day, meal, addDays(day, 1)) },
    ]);

  const remove = (e: LogEntry) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    softDelete(db, 'log_entries', [e.id]);
  };

  return (
    <View style={{ gap: 8 }}>
      {MEALS.map((meal) => {
        const list = entries.filter((e) => e.meal === meal);
        const sum = totals(list).kcal;
        const expanded = open === meal;
        return (
          <Card key={meal} style={styles.card}>
            <Pressable
              onPress={() => toggle(meal)}
              onLongPress={() => mealActions(meal)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={`${mealLabel(meal)}, ${kcal(sum)} ${s.u.kcal}`}
              accessibilityHint={s.meal.hint}
              style={styles.header}>
              {/* One tone for all meals: the text colour on a neutral chip with a hairline edge. */}
              <View style={[styles.mealIcon, { backgroundColor: t.track, borderColor: t.border }]}>
                <Icon name={MEAL_ICON[meal].name} glyph={MEAL_ICON[meal].glyph} color={t.text} size={17} />
              </View>
              <Text style={{ flex: 1, color: t.text, fontSize: 16, fontWeight: '600' }}>{mealLabel(meal)}</Text>
              <Text style={{ color: list.length ? t.text : t.muted, fontSize: 15, fontWeight: '500', fontVariant: ['tabular-nums'] }}>
                {`${kcal(sum)} ${s.u.kcal}`}
              </Text>
              <Icon name={expanded ? 'chevron.up' : 'chevron.down'} glyph={expanded ? '˄' : '˅'} color={t.muted} size={13} />
            </Pressable>
            {expanded ? (
              <View>
                {list.map((e) => (
                  <View key={e.id}>
                    <Separator />
                    <EntryRow entry={e} onRemove={() => remove(e)} />
                  </View>
                ))}
                <Separator />
                {/* Two ways to add: pick a product or a dish and say how much, or describe it in the chat. */}
                <View style={styles.addRow}>
                  <Pressable
                    onPress={() => router.push({ pathname: '/add', params: { meal, day } })}
                    accessibilityRole="button"
                    accessibilityLabel={s.meal.addA11y(mealLabel(meal))}
                    style={({ pressed }) => [styles.addButton, { opacity: pressed ? 0.6 : 1 }]}>
                    <Icon name="plus.circle" glyph="⊕" color={t.text} size={20} />
                    <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{s.meal.add}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onAdd(meal)}
                    accessibilityRole="button"
                    accessibilityLabel={s.meal.describeA11y(mealLabel(meal))}
                    style={({ pressed }) => [styles.addButton, { opacity: pressed ? 0.6 : 1 }]}>
                    <Icon name="mic" glyph="🎙" color={t.text} size={18} />
                    <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{s.meal.describe}</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </Card>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 0, gap: 0, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH, paddingVertical: 12 },
  mealIcon: { width: 32, height: 32, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  entry: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  entryText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 42 },
  icon: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 20, minHeight: 52, paddingLeft: 42 },
  addButton: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: TOUCH },
});
