/** Profile → suggested norm → editable goal. Used in Settings and onboarding. */
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { goalOn, suggestGoal } from '@/domain/calc';
import { localDay } from '@/domain/dates';
import type { Activity, Profile, Sex } from '@/domain/types';
import { goals as loadGoals, profile as loadProfile } from '@/db/queries';
import { list, save } from '@/db/repo';
import { useDb } from '@/features/hooks';
import { numberText, parseNumber } from '@/ui/format';
import { Button, Card, Field, Label, SectionHeader, Segmented } from '@/ui/kit';
import { useTheme } from '@/ui/theme';

const ACTIVITY: { value: Activity; label: string }[] = [
  { value: 'sedentary', label: 'Мінімум' },
  { value: 'light', label: 'Легка' },
  { value: 'moderate', label: 'Середня' },
  { value: 'active', label: 'Висока' },
  { value: 'very_active', label: 'Дуже' },
];

export function GoalForm({ onSaved }: { onSaved?: () => void }) {
  const t = useTheme();
  const db = useDb();
  const today = localDay();
  const [profileId, setProfileId] = useState<string>();
  const [sex, setSex] = useState<Sex | null>(null);
  const [birth, setBirth] = useState('');
  const [height, setHeight] = useState('');
  const [weight, setWeight] = useState('');
  const [activity, setActivity] = useState<Activity | null>(null);
  const [goal, setGoal] = useState({ kcal: '', protein: '', fat: '', carbs: '' });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      const p = await loadProfile(db);
      if (p) {
        setProfileId(p.id);
        setSex(p.sex);
        setBirth(p.birth_date ?? '');
        setHeight(numberText(p.height_cm));
        setWeight(numberText(p.weight_kg));
        setActivity(p.activity);
      }
      const g = goalOn(await loadGoals(db), today);
      if (g) setGoal({ kcal: String(g.kcal), protein: String(g.protein_g), fat: String(g.fat_g), carbs: String(g.carbs_g) });
    })();
  }, [db, today]);

  const birthValid = /^\d{4}-\d{2}-\d{2}$/.test(birth) && !Number.isNaN(Date.parse(birth));
  const profileDraft = {
    sex,
    birth_date: birthValid ? birth : null,
    height_cm: parseNumber(height),
    weight_kg: parseNumber(weight),
    activity,
  };
  const suggestion = suggestGoal({ ...profileDraft, id: '', created_at: '', updated_at: '', deleted_at: null, server_seq: null } as Profile, today);
  const g = { kcal: parseNumber(goal.kcal), protein: parseNumber(goal.protein), fat: parseNumber(goal.fat), carbs: parseNumber(goal.carbs) };
  const goalValid = g.kcal !== null && g.kcal > 0 && [g.protein, g.fat, g.carbs].every((v) => v !== null && v >= 0);

  const onSave = async () => {
    await save(db, 'profile', { ...profileDraft, id: profileId });
    if (goalValid) {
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
    }
    setSaved(true);
    onSaved?.();
  };

  return (
    <View style={{ gap: 12 }}>
      <SectionHeader>Профіль</SectionHeader>
      <Card>
        <Segmented value={sex} options={[{ value: 'male', label: 'Чоловік' }, { value: 'female', label: 'Жінка' }]} onChange={setSex} />
        <Field label="Дата народження (РРРР-ММ-ДД)" value={birth} onChangeText={setBirth} placeholder="1995-06-15" keyboardType="numbers-and-punctuation" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label="Зріст, см" value={height} onChangeText={setHeight} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label="Вага, кг" value={weight} onChangeText={setWeight} keyboardType="decimal-pad" />
        </View>
        <Label muted>Активність</Label>
        <Segmented value={activity} options={ACTIVITY} onChange={setActivity} />
        <Button
          title={suggestion ? `Розрахувати норму: ${suggestion.kcal} ккал` : 'Заповніть профіль, щоб розрахувати'}
          kind="secondary"
          disabled={!suggestion}
          onPress={() =>
            suggestion &&
            setGoal({ kcal: String(suggestion.kcal), protein: String(suggestion.protein_g), fat: String(suggestion.fat_g), carbs: String(suggestion.carbs_g) })
          }
        />
        <Label muted>Формула Міффліна–Сан Жеора × активність. Білки 1,6 г/кг, жири 30 % калорій, решта — вуглеводи.</Label>
      </Card>

      <SectionHeader>Ціль на день</SectionHeader>
      <Card>
        <Field label="Калорії, ккал" value={goal.kcal} onChangeText={(kcal) => setGoal({ ...goal, kcal })} keyboardType="number-pad" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label="Білки, г" value={goal.protein} onChangeText={(protein) => setGoal({ ...goal, protein })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label="Жири, г" value={goal.fat} onChangeText={(fat) => setGoal({ ...goal, fat })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label="Вугл., г" value={goal.carbs} onChangeText={(carbs) => setGoal({ ...goal, carbs })} keyboardType="number-pad" />
        </View>
        {g.kcal && g.protein !== null && g.fat !== null && g.carbs !== null ? (
          <Text style={{ color: t.muted, fontSize: 13 }}>
            З макросів виходить {Math.round(g.protein * 4 + g.fat * 9 + g.carbs * 4)} ккал
          </Text>
        ) : null}
      </Card>
      <Button title={saved ? 'Збережено ✓' : 'Зберегти профіль і ціль'} onPress={onSave} />
    </View>
  );
}
