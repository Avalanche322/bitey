/**
 * Daily goal: kcal and Б/Ж/В. Usually applied from «Моя норма» (ProfileForm), but can be set
 * by hand. Without one the app uses 2000 kcal (DEFAULT_GOAL).
 */
import { useState } from 'react';
import { Text, View } from 'react-native';

import { dailyGoal, goalOn, planGoal } from '@/shared/domain/calc';
import { localDay } from '@/shared/domain/dates';
import { goals as loadGoals, profile as loadProfile, saveGoal } from '@/shared/db/queries';
import { useData, useDb } from '@/shared/db/hooks';
import { kcal as kcalText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, SectionHeader } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

export function GoalForm({ onSaved }: { onSaved?: () => void }) {
  const t = useTheme();
  const s = useStrings();
  const db = useDb();
  const today = localDay();
  const allGoals = useData(loadGoals, []);
  const plan = planGoal(useData(loadProfile, []) ?? null, today);
  const own = allGoals ? goalOn(allGoals, today) : null;
  const current = dailyGoal(allGoals ?? [], today);
  const [goal, setGoal] = useState({ kcal: '', protein: '', fat: '', carbs: '' });
  const [saved, setSaved] = useState(false);

  // Fill the fields from the goal in force, again whenever it changes (e.g. «Застосувати»).
  const key = allGoals ? `${current.kcal}/${current.protein_g}/${current.fat_g}/${current.carbs_g}` : null;
  const [shown, setShown] = useState<string | null>(null);
  if (key !== null && key !== shown) {
    setShown(key);
    setGoal({ kcal: String(current.kcal), protein: String(current.protein_g), fat: String(current.fat_g), carbs: String(current.carbs_g) });
  }

  const g = { kcal: parseNumber(goal.kcal), protein: parseNumber(goal.protein), fat: parseNumber(goal.fat), carbs: parseNumber(goal.carbs) };
  const valid = g.kcal !== null && g.kcal > 0 && [g.protein, g.fat, g.carbs].every((v) => v !== null && v >= 0);
  const edit = (patch: Partial<typeof goal>) => {
    setGoal({ ...goal, ...patch });
    setSaved(false);
  };

  const onSave = async () => {
    if (!valid) return;
    await saveGoal(db, today, { kcal: g.kcal!, protein_g: g.protein!, fat_g: g.fat!, carbs_g: g.carbs! });
    setSaved(true);
    onSaved?.();
  };

  const source = !allGoals
    ? null
    : !own
      ? s.goal.defaultGoal
      : plan && plan.kcal !== own.kcal
        ? s.goal.manual(kcalText(plan.kcal))
        : null;

  return (
    <View style={{ gap: 12 }}>
      <SectionHeader>{s.goal.title}</SectionHeader>
      <Card>
        {source ? <Text style={{ color: t.muted, fontSize: 13 }}>{source}</Text> : null}
        <Field label={s.fields.kcal} value={goal.kcal} onChangeText={(kcal) => edit({ kcal })} keyboardType="number-pad" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label={s.fields.protein} value={goal.protein} onChangeText={(protein) => edit({ protein })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label={s.fields.fat} value={goal.fat} onChangeText={(fat) => edit({ fat })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label={s.fields.carbs} value={goal.carbs} onChangeText={(carbs) => edit({ carbs })} keyboardType="number-pad" />
        </View>
        {g.kcal && g.protein !== null && g.fat !== null && g.carbs !== null ? (
          <Text style={{ color: t.muted, fontSize: 13 }}>
            {s.goal.fromMacros(Math.round(g.protein * 4 + g.fat * 9 + g.carbs * 4))}
          </Text>
        ) : null}
        <Button title={saved ? s.goal.saved : s.goal.save} onPress={onSave} disabled={!valid} />
      </Card>
    </View>
  );
}
