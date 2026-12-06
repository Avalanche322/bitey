/**
 * «How much was eaten»: the number, and next to it a dropdown with what it counts: grams,
 * pieces, or another portion of my own («склянка»). In pieces the grams it makes are shown in
 * brackets («Кількість (80 г)»), so the user always sees what is logged. A food without a piece
 * weight asks for it right here («1 шт важить, г»); for one of mine it is kept as the portion «шт».
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import type { Food } from '@/shared/db/queries';
import { portionsFor } from '@/shared/db/queries';
import { save } from '@/shared/db/repo';
import { useData, useDb } from '@/shared/db/hooks';
import { grams, numberText, parseNumber } from '@/shared/ui/format';
import { Field, Select } from '@/shared/ui/kit';
import { useStrings } from '@/shared/i18n';

const PIECE = /^(1\s*)?(шт|штук|штука|piece|pc)/i;

/** «1 шт» → «шт», «скибка» stays. */
const unitName = (portion: string) => portion.replace(/^1\s+/, '');

/** 'g', 'piece', or the id of another portion. */
type Unit = string;

const tenths = (n: number) => Math.round(n * 10) / 10;

export function AmountInput({
  food,
  start,
  onGrams,
  autoFocus,
  onSubmit,
  pieces = false,
}: {
  /** null while the food is not one of mine yet (Open Food Facts): its piece weight is not kept. */
  food: Pick<Food, 'kind' | 'id'> | null;
  /** Grams to show first. */
  start: number;
  onGrams: (g: number | null) => void;
  autoFocus?: boolean;
  onSubmit?: () => void;
  /** Start at «1 шт» when the food has a piece weight (nothing eaten before to start from). */
  pieces?: boolean;
}) {
  const s = useStrings();
  const db = useDb();
  const portions = useData((d) => (food ? portionsFor(d, food) : Promise.resolve([])), [food?.kind, food?.id]) ?? [];
  const piece = portions.find((p) => PIECE.test(p.name));
  const others = portions.filter((p) => p !== piece);

  const [unit, setUnit] = useState<Unit>('g');
  const [text, setText] = useState(numberText(start));
  // null: the stored piece weight, until the user types another one.
  const [typedPiece, setPieceText] = useState<string | null>(null);
  const pieceText = typedPiece ?? (piece ? numberText(piece.grams) : '');
  const touched = useRef(false);

  // «1 шт» first when asked for, once the stored piece weight arrives.
  useEffect(() => {
    if (!pieces || !piece || touched.current) return;
    touched.current = true;
    setUnit('piece');
    setText('1');
    onGrams(piece.grams);
    // Once, when the portions arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [piece?.id]);

  /** Grams in one of `u`, or null while a piece weight is missing. */
  const gramsPer = (u: Unit, pt = pieceText): number | null => {
    if (u === 'g') return 1;
    if (u === 'piece') {
      const g = parseNumber(pt);
      return g && g > 0 ? g : null;
    }
    return others.find((p) => p.id === u)?.grams ?? null;
  };
  const total = (t: string, u: Unit, pt = pieceText) => {
    const n = parseNumber(t);
    const per = gramsPer(u, pt);
    return n && n > 0 && per ? n * per : null;
  };

  const change = (t: string) => {
    touched.current = true;
    setText(t);
    onGrams(total(t, unit));
  };
  const choose = (next: Unit) => {
    touched.current = true;
    // Keep the same amount when switching: 110 g → 2 шт (55 g), 2 шт → 110 g.
    const g = total(text, unit);
    const per = gramsPer(next);
    const t = g !== null && per ? numberText(tenths(g / per)) : next === 'piece' && !per ? '1' : text;
    setUnit(next);
    setText(t);
    onGrams(total(t, next));
  };
  const changePiece = (pt: string) => {
    setPieceText(pt);
    onGrams(total(text, unit, pt));
  };
  /** A typed piece weight of one of my foods is kept for next time. */
  const keepPiece = async () => {
    const g = parseNumber(pieceText);
    if (!food || !g || g <= 0 || piece?.grams === g) return;
    await save(db, 'portions', {
      id: piece?.id,
      product_id: food.kind === 'product' ? food.id : null,
      recipe_id: food.kind === 'recipe' ? food.id : null,
      name: piece?.name ?? 'шт',
      grams: g,
    });
  };

  const g = total(text, unit);
  const label = s.amount.label(unit !== 'g' && g !== null ? grams(g) : null);
  const options = [
    { value: 'g', label: s.amount.grams },
    { value: 'piece', label: s.amount.pieces },
    ...others.map((p) => ({ value: p.id, label: unitName(p.name) === 'шт' ? s.amount.piece : unitName(p.name) })),
  ];

  return (
    <>
      {/* Above what follows, so the open dropdown covers it. */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, zIndex: 10 }}>
        <Field
          style={{ flex: 1 }}
          label={label}
          value={text}
          onChangeText={change}
          keyboardType="decimal-pad"
          selectTextOnFocus
          autoFocus={autoFocus}
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          accessibilityLabel={s.amount.a11y}
        />
        <Select style={{ width: 130 }} value={unit} options={options} onChange={choose} accessibilityLabel={s.amount.unitA11y} />
      </View>
      {unit === 'piece' ? (
        <Field
          label={s.amount.pieceWeight}
          value={pieceText}
          onChangeText={changePiece}
          onBlur={() => void keepPiece()}
          onSubmitEditing={() => void keepPiece()}
          keyboardType="decimal-pad"
          placeholder={s.amount.example}
          selectTextOnFocus
        />
      ) : null}
    </>
  );
}
