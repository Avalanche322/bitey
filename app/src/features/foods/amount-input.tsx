/**
 * «How much was eaten»: grams, or pieces / portions of my own («1,5 шт» of eggs = 1.5 × 55 g).
 * A product without a piece weight gets one through «+ шт», saved as its portion «1 шт».
 */
import { useState } from 'react';
import { Alert, View } from 'react-native';

import type { Food } from '@/shared/db/queries';
import { portionsFor } from '@/shared/db/queries';
import { save } from '@/shared/db/repo';
import { useData, useDb } from '@/shared/db/hooks';
import { grams, numberText, parseNumber } from '@/shared/ui/format';
import { Chip, Field } from '@/shared/ui/kit';

const PIECE = /^(1\s*)?(шт|штук|штука|piece)/i;

/** «1 шт» → «шт», «скибка» stays. */
const unitName = (portion: string) => portion.replace(/^1\s+/, '');

export function AmountInput({
  food,
  start,
  onGrams,
  autoFocus,
  onSubmit,
}: {
  /** null while the food is not one of mine yet (Open Food Facts): grams only. */
  food: Pick<Food, 'kind' | 'id'> | null;
  /** Grams to show first. */
  start: number;
  onGrams: (g: number | null) => void;
  autoFocus?: boolean;
  onSubmit?: () => void;
}) {
  const db = useDb();
  const portions = useData((d) => (food ? portionsFor(d, food) : Promise.resolve([])), [food?.kind, food?.id]) ?? [];
  const [unit, setUnit] = useState<string>('g'); // 'g' or a portion id
  const [text, setText] = useState(numberText(start));
  const portion = portions.find((p) => p.id === unit);

  const report = (t: string, p = portion) => {
    const n = parseNumber(t);
    onGrams(n && n > 0 ? (p ? n * p.grams : n) : null);
  };
  const change = (t: string) => {
    setText(t);
    report(t);
  };
  const choose = (id: string) => {
    const next = portions.find((p) => p.id === id);
    const n = parseNumber(text);
    // Keep the same amount when switching: 110 g → 2 шт (55 g), 2 шт → 110 g.
    const g = n && n > 0 ? (portion ? n * portion.grams : n) : null;
    const t = g === null ? text : numberText(Math.round((next ? g / next.grams : g) * 10) / 10);
    setUnit(id);
    setText(t);
    report(t, next);
  };
  const addPiece = () =>
    Alert.prompt(
      'Скільки важить 1 шт?',
      'Збережеться як порція продукту, наступного разу можна вводити в штуках.',
      async (value) => {
        const g = parseNumber(value ?? '');
        if (!food || !g || g <= 0) return;
        const saved = await save(db, 'portions', {
          product_id: food.kind === 'product' ? food.id : null,
          recipe_id: food.kind === 'recipe' ? food.id : null,
          name: '1 шт',
          grams: g,
        });
        setUnit(saved.id);
        setText('1');
        onGrams(g);
      },
      'plain-text',
      '',
      'decimal-pad',
    );

  return (
    <>
      <Field
        label={portion ? `Скільки з'їли, ${unitName(portion.name)} (1 = ${grams(portion.grams)} г)` : "Скільки з'їли, г"}
        value={text}
        onChangeText={change}
        keyboardType="decimal-pad"
        selectTextOnFocus
        autoFocus={autoFocus}
        returnKeyType="done"
        onSubmitEditing={onSubmit}
      />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Chip title="г" active={unit === 'g'} onPress={() => choose('g')} />
        {portions.map((p) => (
          <Chip key={p.id} title={`${unitName(p.name)} · ${grams(p.grams)} г`} active={unit === p.id} onPress={() => choose(p.id)} />
        ))}
        {food && !portions.some((p) => PIECE.test(p.name)) ? <Chip title="+ шт" onPress={addPiece} /> : null}
      </View>
    </>
  );
}
