/** Daily goal: kcal and Б/Ж/В, set by hand. Without one the app uses 2000 kcal (DEFAULT_GOAL). */
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { dailyGoal } from '@/domain/calc';
import { localDay } from '@/domain/dates';
import { goals as loadGoals } from '@/db/queries';
import { list, save } from '@/db/repo';
import { useDb } from '@/features/hooks';
import { parseNumber } from '@/ui/format';
import { Button, Card, Field, SectionHeader } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

export function GoalForm({ onSaved }: { onSaved?: () => void }) {
  const t = useTheme();
  const db = useDb();
  const today = localDay();
  const [goal, setGoal] = useState({ kcal: '', protein: '', fat: '', carbs: '' });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const g = dailyGoal(await loadGoals(db), today);
      setGoal({ kcal: String(g.kcal), protein: String(g.protein_g), fat: String(g.fat_g), carbs: String(g.carbs_g) });
    })();
  }, [db, today]);

  const g = { kcal: parseNumber(goal.kcal), protein: parseNumber(goal.protein), fat: parseNumber(goal.fat), carbs: parseNumber(goal.carbs) };
  const valid = g.kcal !== null && g.kcal > 0 && [g.protein, g.fat, g.carbs].every((v) => v !== null && v >= 0);
  const edit = (patch: Partial<typeof goal>) => {
    setGoal({ ...goal, ...patch });
    setSaved(false);
  };

  const onSave = async () => {
    if (!valid) return;
    // One goal per start date: editing today's goal updates it, a new day starts a new one.
    const existing = (await list(db, 'goals', { where: 'valid_from = ?', params: [today] }))[0];
    await save(db, 'goals', {
      id: existing?.id,
      valid_from: today,
      kcal: Math.round(g.kcal!),
      protein_g: Math.round(g.protein!),
      fat_g: Math.round(g.fat!),
      carbs_g: Math.round(g.carbs!),
    });
    setSaved(true);
    onSaved?.();
  };

  return (
    <View style={{ gap: 12 }}>
      <SectionHeader>Ціль на день</SectionHeader>
      <Card>
        <Field label="Калорії, ккал" value={goal.kcal} onChangeText={(kcal) => edit({ kcal })} keyboardType="number-pad" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label="Білки, г" value={goal.protein} onChangeText={(protein) => edit({ protein })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label="Жири, г" value={goal.fat} onChangeText={(fat) => edit({ fat })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label="Вугл., г" value={goal.carbs} onChangeText={(carbs) => edit({ carbs })} keyboardType="number-pad" />
        </View>
        {g.kcal && g.protein !== null && g.fat !== null && g.carbs !== null ? (
          <Text style={{ color: t.muted, fontSize: 13 }}>
            З макросів виходить {Math.round(g.protein * 4 + g.fat * 9 + g.carbs * 4)} ккал
          </Text>
        ) : null}
        <Button title={saved ? 'Збережено ✓' : 'Зберегти ціль'} onPress={onSave} disabled={!valid} />
      </Card>
    </View>
  );
}
