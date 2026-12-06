/**
 * «Моя норма»: the profile (sex, birth date, height, weight, activity) and the weight goal with
 * its pace. Shows how the norm is calculated (planGoal, docs/adr/0009-calorie-norm.md) and
 * applies it as today's goal.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DEFAULT_RATE, goalOn, planGoal } from '@/shared/domain/calc';
import { addDays, localDay, maskDate, parseBirthDate } from '@/shared/domain/dates';
import type { Activity, Draft, Profile, Sex, WeightGoal } from '@/shared/domain/types';
import { goals as loadGoals, profile as loadProfile, saveGoal } from '@/shared/db/queries';
import { save } from '@/shared/db/repo';
import { useData, useDb } from '@/shared/db/hooks';
import { decimal, kcal, numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, SectionHeader, Segmented } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { locale, useStrings } from '@/shared/i18n';

const SEXES: Sex[] = ['female', 'male'];

const ACTIVITIES: Activity[] = ['sedentary', 'light', 'moderate', 'active', 'very_active'];

const GOALS: WeightGoal[] = ['lose', 'maintain', 'gain'];

const RATES: Record<WeightGoal, number[]> = { lose: [0.25, 0.5, 0.75], maintain: [], gain: [0.25, 0.5] };


function birthText(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function dateInWeeks(today: string, weeks: number): string {
  const [y, m, d] = addDays(today, weeks * 7).split('-').map(Number);
  const sameYear = y === Number(today.slice(0, 4));
  return new Date(y, m - 1, d).toLocaleDateString(locale(), { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

interface Form {
  sex: Sex | null;
  birth: string;
  height: string;
  weight: string;
  activity: Activity | null;
  goal: WeightGoal;
  rate: number;
  target: string;
}

const EMPTY: Form = { sex: null, birth: '', height: '', weight: '', activity: null, goal: 'maintain', rate: 0, target: '' };

function fromProfile(p: Profile): Form {
  const goal = p.goal ?? 'maintain';
  return {
    sex: p.sex,
    birth: birthText(p.birth_date),
    height: numberText(p.height_cm),
    weight: numberText(p.weight_kg),
    activity: p.activity,
    goal,
    rate: p.rate_kg_week ?? DEFAULT_RATE[goal],
    target: numberText(p.target_weight_kg),
  };
}

/** A number in [min, max], or null. */
function within(text: string, min: number, max: number): number | null {
  const n = parseNumber(text);
  return n !== null && n >= min && n <= max ? n : null;
}

export function ProfileForm() {
  const t = useTheme();
  const s = useStrings();
  const sp = s.profile;
  const db = useDb();
  const today = localDay();
  const stored = useData(loadProfile, []);
  const goals = useData(loadGoals, []);
  const [form, setForm] = useState<Form>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  // The form is filled once from the saved profile; after that it is the user's draft.
  if (stored !== undefined && !loaded) {
    setLoaded(true);
    if (stored) setForm(fromProfile(stored));
  }

  const edit = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  const chooseGoal = (goal: WeightGoal) =>
    edit({ goal, rate: RATES[goal].includes(form.rate) ? form.rate : DEFAULT_RATE[goal] });

  const birthDate = parseBirthDate(form.birth);
  const target = form.goal === 'maintain' ? null : within(form.target, 30, 300);
  const draft: Draft<Profile> = {
    id: stored?.id,
    sex: form.sex,
    birth_date: birthDate,
    height_cm: within(form.height, 100, 250),
    weight_kg: within(form.weight, 30, 300),
    activity: form.activity,
    goal: form.goal,
    rate_kg_week: form.goal === 'maintain' ? null : form.rate,
    target_weight_kg: target,
  };
  const plan = planGoal({ ...draft, id: '', created_at: '', updated_at: '', deleted_at: null, server_seq: null }, today);
  const own = goals ? goalOn(goals, today) : null;
  const applied =
    !!plan && !!own && own.kcal === plan.kcal && own.protein_g === plan.protein_g && own.fat_g === plan.fat_g && own.carbs_g === plan.carbs_g;

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    try {
      await save(db, 'profile', draft);
      await saveGoal(db, today, plan);
    } finally {
      setBusy(false);
    }
  };

  const missing = [
    !form.sex && sp.missing.sex,
    !birthDate && sp.missing.birth,
    !draft.height_cm && sp.missing.height,
    !draft.weight_kg && sp.missing.weight,
    !form.activity && sp.missing.activity,
  ].filter(Boolean);

  return (
    <View style={{ gap: 12 }}>
      <SectionHeader>{sp.title}</SectionHeader>
      <Card>
        <Segmented value={form.sex} options={SEXES.map((value) => ({ value, label: sp[value] }))} onChange={(sex) => edit({ sex })} />
        <Field
          label={sp.birthDate}
          placeholder={sp.birthPlaceholder}
          value={form.birth}
          onChangeText={(birth) => edit({ birth: maskDate(birth) })}
          keyboardType="number-pad"
          maxLength={10}
        />
        {form.birth.length >= 10 && !birthDate ? <Text style={{ color: t.danger, fontSize: 13 }}>{sp.birthFormat}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label={sp.height} value={form.height} onChangeText={(height) => edit({ height })} keyboardType="number-pad" />
          <Field style={{ flex: 1 }} label={sp.weight} value={form.weight} onChangeText={(weight) => edit({ weight })} keyboardType="decimal-pad" />
        </View>

        <Label muted>{sp.activityLabel}</Label>
        <View accessibilityRole="radiogroup" style={{ gap: 6 }}>
          {ACTIVITIES.map((value) => {
            const a = { value, ...sp.activity[value] };
            const active = form.activity === a.value;
            return (
              <Pressable
                key={a.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                onPress={() => edit({ activity: a.value })}
                style={[styles.option, { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accentSoft : 'transparent' }]}>
                <Text style={{ color: t.text, fontWeight: active ? '600' : '400' }}>{a.label}</Text>
                <Text style={{ color: t.muted, fontSize: 13 }}>{a.hint}</Text>
              </Pressable>
            );
          })}
        </View>

        <Label muted>{sp.goalLabel}</Label>
        <Segmented value={form.goal} options={GOALS.map((value) => ({ value, label: sp.goals[value] }))} onChange={chooseGoal} />
        {form.goal !== 'maintain' ? (
          <>
            <Label muted>{sp.pace}</Label>
            <Segmented
              value={String(form.rate)}
              options={RATES[form.goal].map((r) => ({ value: String(r), label: `${decimal(r, 2)} ${s.u.kg}` }))}
              onChange={(r) => edit({ rate: Number(r) })}
            />
            <Field
              label={sp.target}
              value={form.target}
              onChangeText={(text) => edit({ target: text })}
              keyboardType="decimal-pad"
            />
          </>
        ) : null}
      </Card>

      <Card>
        {plan ? (
          <>
            <Line label={sp.bmr} value={`${kcal(plan.bmr)} ${s.u.kcal}`} />
            <Line label={sp.tdee} value={`${kcal(plan.tdee)} ${s.u.kcal}`} />
            {plan.goal !== 'maintain' ? (
              <Line
                label={sp.change(plan.goal === 'lose', decimal(plan.rateKgWeek, 2))}
                value={`${plan.delta > 0 ? '+' : '−'}${kcal(Math.abs(plan.delta))} ${s.u.kcal}`}
              />
            ) : null}
            <Line label={sp.norm} value={`${kcal(plan.kcal)} ${s.u.kcal}`} strong />
            <Text style={{ color: t.text }}>
              {sp.macros(plan.protein_g, plan.fat_g, plan.carbs_g, plan.fiber_g)}
            </Text>
            {plan.weeksToTarget !== null && target !== null ? (
              <Text style={{ color: t.text }}>
                {sp.toTarget(decimal(target, 1), plan.weeksToTarget, dateInWeeks(today, plan.weeksToTarget))}
              </Text>
            ) : null}
            {plan.warnings.map((w) => (
              <Text key={w} style={{ color: t.warn, fontSize: 13 }}>
                {sp.warnings[w]}
              </Text>
            ))}
            <Button
              title={applied ? sp.applied : busy ? sp.saving : sp.apply}
              onPress={apply}
              disabled={applied || busy}
            />
          </>
        ) : (
          <Label muted>{sp.needs(missing.join(', '))}</Label>
        )}
        <Text style={{ color: t.muted, fontSize: 12 }}>
          {sp.disclaimer}
        </Text>
      </Card>
    </View>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const t = useTheme();
  const weight = strong ? '700' : '400';
  return (
    <View style={styles.line}>
      <Text style={{ color: t.text, fontWeight: weight, flex: 1 }}>{label}</Text>
      <Text style={{ color: strong ? t.accent : t.text, fontWeight: weight, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  option: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, minHeight: 44, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
});
