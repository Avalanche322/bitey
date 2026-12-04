/** After the first sign-in: profile and goal, then a hint to add my products. */
import { router } from 'expo-router';
import { useState } from 'react';

import { setMeta } from '@/db/repo';
import { notifyChange } from '@/db/events';
import { GoalForm } from '@/features/goal-form';
import { useDb } from '@/features/hooks';
import { ONBOARDED_KEY } from '@/features/onboarding';
import { Button, Label, Screen, Title } from '@/ui/kit';

export default function Onboarding() {
  const db = useDb();
  const [step, setStep] = useState(1);
  const steps = 2;

  const finish = async () => {
    await setMeta(db, ONBOARDED_KEY, new Date().toISOString());
    notifyChange();
    router.replace('/mine');
  };

  return (
    <Screen>
      <Label muted>
        Крок {step} з {steps}
      </Label>
      {step === 1 ? (
        <>
          <Title>Профіль і ціль</Title>
          <GoalForm onSaved={() => setStep(2)} />
          <Button title="Пропустити" kind="plain" onPress={() => setStep(2)} />
        </>
      ) : (
        <>
          <Title>Мої продукти</Title>
          <Label>Додай 5–10 продуктів, які їси найчастіше: відскануй штрихкод, знайди в Open Food Facts або введи з етикетки. Потім запис їжі займатиме кілька дотиків.</Label>
          <Button title="Почати" onPress={finish} />
        </>
      )}
    </Screen>
  );
}
