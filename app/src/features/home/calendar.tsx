/**
 * Week slider: one week per page, swipe left or right to move by a week (the page follows the
 * finger). Tap a day to choose it; after a swipe the same weekday of the new week is chosen.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { addDays, parseDay, weekOf, weekStart } from '@/shared/domain/dates';
import { TOUCH, useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

const WEEKS_BACK = 104; // two years of history
const WEEKS_AHEAD = 4;

function DayCell({ day, selected, today, onPress }: { day: string; selected: boolean; today: boolean; onPress: () => void }) {
  const t = useTheme();
  const s = useStrings();
  const date = parseDay(day);
  const weekday = s.weekdays[(date.getDay() + 6) % 7];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={date.toLocaleDateString(s.locale, { weekday: 'long', day: 'numeric', month: 'long' })}
      style={styles.cell}>
      <Text style={[styles.weekday, { color: selected ? t.accent : t.muted }]}>{weekday}</Text>
      <View style={styles.dot}>
        {selected ? (
          <LinearGradient colors={t.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        ) : null}
        <Text
          style={{
            fontSize: 17,
            fontWeight: selected || today ? '700' : '400',
            color: selected ? t.onPrimary : today ? t.accent : t.text,
            fontVariant: ['tabular-nums'],
          }}>
          {date.getDate()}
        </Text>
      </View>
      <View style={[styles.todayMark, { backgroundColor: today && !selected ? t.accent : 'transparent' }]} />
    </Pressable>
  );
}

export function Calendar({ day, today, onChange }: { day: string; today: string; onChange: (day: string) => void }) {
  const t = useTheme();
  const s = useStrings();
  const list = useRef<FlatList<string>>(null);
  const dragging = useRef(false); // only a finger swipe changes the day, not scrollToIndex
  const [width, setWidth] = useState(0);

  const weeks = useMemo(() => {
    const first = addDays(weekStart(today), -7 * WEEKS_BACK);
    return Array.from({ length: WEEKS_BACK + WEEKS_AHEAD + 1 }, (_, i) => addDays(first, 7 * i));
  }, [today]);
  const indexOf = useCallback((d: string) => weeks.indexOf(weekStart(d)), [weeks]);

  // Follow the chosen day when it changes from outside (e.g. "До сьогодні").
  useEffect(() => {
    const i = indexOf(day);
    if (width > 0 && i >= 0) list.current?.scrollToIndex({ index: i, animated: true });
  }, [day, width, indexOf]);

  const onSwiped = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width || !dragging.current) return;
    dragging.current = false;
    const page = Math.round(e.nativeEvent.contentOffset.x / width);
    const monday = weeks[page];
    if (!monday || monday === weekStart(day)) return;
    const weekday = (parseDay(day).getDay() + 6) % 7;
    onChange(addDays(monday, weekday));
  };

  return (
    <View onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <FlatList
          ref={list}
          data={weeks}
          extraData={t} // a theme change redraws the cells too
          keyExtractor={(w) => w}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={Math.max(0, indexOf(day))}
          contentInsetAdjustmentBehavior="never"
          onScrollBeginDrag={() => {
            dragging.current = true;
          }}
          getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
          onMomentumScrollEnd={onSwiped}
          windowSize={3}
          initialNumToRender={1}
          renderItem={({ item }) => (
            <View style={[styles.row, { width }]}>
              {weekOf(item).map((d) => (
                <DayCell key={d} day={d} selected={d === day} today={d === today} onPress={() => onChange(d)} />
              ))}
            </View>
          )}
        />
      ) : (
        <View style={styles.placeholder} />
      )}
      {day !== today ? (
        <Pressable onPress={() => onChange(today)} style={styles.todayLink} accessibilityRole="button">
          <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>{s.home.backToToday}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 4, minHeight: TOUCH },
  weekday: { fontSize: 12, fontWeight: '500' },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  todayMark: { width: 5, height: 5, borderRadius: 3 },
  placeholder: { height: 84 },
  todayLink: { alignSelf: 'center', minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 16 },
});
