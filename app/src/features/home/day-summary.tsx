/** The day at a glance: a pink ring with what is left, eaten and goal, and Б/Ж/В bars. */
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import type { DayGoal } from '@/shared/domain/calc';
import { kcal } from '@/shared/ui/format';
import { ProgressBar } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';

type Totals = { kcal: number; protein: number; fat: number; carbs: number };

const SIZE = 132;
const STROKE = 12;

function Ring({ share, over }: { share: number; over: boolean }) {
  const t = useTheme();
  const r = (SIZE - STROKE) / 2;
  const length = 2 * Math.PI * r;
  return (
    <Svg width={SIZE} height={SIZE} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={t.accent} />
          <Stop offset="1" stopColor={t.accentEnd} />
        </LinearGradient>
      </Defs>
      <Circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke={t.track} strokeWidth={STROKE} fill="none" />
      <Circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={r}
        stroke={over ? t.danger : 'url(#ring)'}
        strokeWidth={STROKE}
        fill="none"
        strokeLinecap="round"
        strokeDasharray={`${length} ${length}`}
        strokeDashoffset={length * (1 - share)}
        transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
      />
    </Svg>
  );
}

function Macro({
  label,
  value,
  goal,
  color,
  textColor,
}: {
  label: string;
  value: number;
  goal: number;
  color: string;
  textColor: string;
}) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, gap: 6 }} accessible accessibilityLabel={`${label}: ${Math.round(value)} з ${goal} г`}>
      <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text>
      <Text style={{ color: textColor, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
        {Math.round(value)}
        <Text style={{ color: t.muted, fontWeight: '400' }}>{` / ${goal} г`}</Text>
      </Text>
      <ProgressBar value={value} max={goal} color={color} />
    </View>
  );
}

export function DaySummary({ total, goal }: { total: Totals; goal: DayGoal }) {
  const t = useTheme();
  const left = goal.kcal - total.kcal;
  const share = goal.kcal > 0 ? Math.min(1, total.kcal / goal.kcal) : 0;
  const over = left < 0;
  return (
    <View style={{ gap: 20 }}>
      <View style={styles.top}>
        <View
          style={styles.ring}
          accessible
          accessibilityLabel={over ? `Перевищено на ${kcal(-left)} ккал` : `Лишилось ${kcal(left)} ккал`}>
          <Ring share={share} over={over} />
          <Text style={[styles.ringNumber, { color: over ? t.danger : t.text }]}>{kcal(Math.abs(left))}</Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>{over ? 'понад ціль' : 'лишилось'}</Text>
        </View>
        <View style={{ flex: 1, gap: 12 }}>
          <View>
            <Text style={{ color: t.muted, fontSize: 13 }}>З&apos;їдено</Text>
            <Text style={[styles.value, { color: t.text }]}>{kcal(total.kcal)} ккал</Text>
          </View>
          <View>
            <Text style={{ color: t.muted, fontSize: 13 }}>Ціль</Text>
            <Text style={[styles.value, { color: t.text }]}>{kcal(goal.kcal)} ккал</Text>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 16 }}>
        <Macro label="Білки" value={total.protein} goal={goal.protein_g} color={t.protein} textColor={t.proteinText} />
        <Macro label="Жири" value={total.fat} goal={goal.fat_g} color={t.fat} textColor={t.fatText} />
        <Macro label="Вуглеводи" value={total.carbs} goal={goal.carbs_g} color={t.carbs} textColor={t.carbsText} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 24 },
  ring: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  ringNumber: { fontSize: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  value: { fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
