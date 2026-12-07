/**
 * A dish: a name, its values per 100 g and, if it comes in pieces, how much one piece weighs.
 * Optionally it is put together from products (grams or pieces of each) and the weight of the
 * cooked dish: then the total is shown and the values per 100 g are counted from it each time the
 * ingredients change. They stay editable: what is saved and logged is what the fields say.
 */
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { dishFromParts, forGrams, rounded } from '@/shared/domain/calc';
import { productFood, recipeFood, recipeItems } from '@/shared/db/queries';
import { getById } from '@/shared/db/repo';
import { useDb } from '@/shared/db/hooks';
import { goBack } from '@/shared/lib/nav';
import { deleteFood, pieceOf, saveDish } from './save-food';
import { Ingredients, type IngredientForm } from './ingredients';
import { grams, kcal as kcalText, numberText, parseNumber } from '@/shared/ui/format';
import { Button, Card, Field, Label, Screen, SectionHeader } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

interface Form {
  name: string;
  piece: string;
  cooked: string;
  kcal: string;
  protein: string;
  fat: string;
  carbs: string;
}

const empty: Form = { name: '', piece: '', cooked: '', kcal: '', protein: '', fat: '', carbs: '' };

const oneDecimal = (n: number) => numberText(Math.round(n * 10) / 10);

/** A field that is empty or a number above zero; its value, or null when empty. */
const optionalPositive = (text: string) => {
  const n = parseNumber(text);
  return { ok: text.trim() === '' || (n !== null && n > 0), value: n !== null && n > 0 ? n : null };
};

const dishOf = (items: IngredientForm[], cooked: string) =>
  dishFromParts(
    items.map((i) => ({ per100: i.product.per100, grams: i.grams })),
    optionalPositive(cooked).value,
  );

export default function RecipeScreen() {
  const t = useTheme();
  const s = useStrings();
  const db = useDb();
  const { id, name } = useLocalSearchParams<{ id?: string; name?: string }>();
  const [form, setForm] = useState<Form | null>(id ? null : { ...empty, name: name ?? '' });
  const [items, setItems] = useState<IngredientForm[]>([]);
  // The values per 100 g were last filled from the ingredients (until the user types over them).
  const [counted, setCounted] = useState(false);
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  useEffect(() => {
    if (!id) return;
    (async () => {
      const r = await getById(db, 'recipes', id);
      if (!r) return;
      const { per100 } = recipeFood(r);
      const piece = await pieceOf(db, id);
      const stored: IngredientForm[] = [];
      for (const item of await recipeItems(db, id)) {
        const product = await getById(db, 'products', item.product_id);
        if (product) stored.push({ key: item.id, id: item.id, product: productFood(product), grams: item.grams });
      }
      setItems(stored);
      setForm({
        name: r.name,
        piece: piece ? numberText(piece.grams) : '',
        cooked: r.cooked_weight_g ? numberText(r.cooked_weight_g) : '',
        kcal: oneDecimal(per100.kcal_100g),
        protein: oneDecimal(per100.protein_100g),
        fat: oneDecimal(per100.fat_100g),
        carbs: oneDecimal(per100.carbs_100g),
      });
    })();
  }, [db, id]);

  if (!form) return null;

  /** The ingredients or the cooked weight changed: count the values per 100 g again. */
  const recount = (nextItems: IngredientForm[], cooked: string) => {
    const { per100 } = dishOf(nextItems, cooked);
    if (!per100) return;
    set({
      kcal: oneDecimal(per100.kcal_100g),
      protein: oneDecimal(per100.protein_100g),
      fat: oneDecimal(per100.fat_100g),
      carbs: oneDecimal(per100.carbs_100g),
    });
    setCounted(true);
  };
  const changeItems = (next: IngredientForm[]) => {
    setItems(next);
    recount(next, form.cooked);
  };
  const changeCooked = (cooked: string) => {
    set({ cooked });
    if (items.length) recount(items, cooked);
  };
  /** A value per 100 g typed by hand. */
  const setValue = (patch: Partial<Form>) => {
    set(patch);
    setCounted(false);
  };

  const dish = dishOf(items, form.cooked);
  const total = items.length ? rounded(dish.total) : null;
  const kcal = parseNumber(form.kcal);
  const piece = optionalPositive(form.piece);
  const cooked = optionalPositive(form.cooked);
  const num = (s: string) => Math.max(0, parseNumber(s) ?? 0);
  const data = {
    name: form.name.trim(),
    kcal_100g: kcal ?? 0,
    protein_100g: num(form.protein),
    fat_100g: num(form.fat),
    carbs_100g: num(form.carbs),
    cooked_weight_g: items.length ? cooked.value : null,
  };
  const valid = data.name !== '' && kcal !== null && kcal >= 0 && piece.ok && (!items.length || cooked.ok);
  const perPiece = valid && piece.value ? forGrams({ ...data, fiber_100g: null }, piece.value) : null;

  const save = async () => {
    if (!valid) return;
    const ingredients = items.map((i) => ({ id: i.id, product_id: i.product.id, grams: i.grams }));
    await saveDish(db, id, data, piece.value, ingredients);
    goBack('/mine');
  };

  const remove = () =>
    Alert.alert(s.recipe.deleteTitle, s.recipe.deleteBody, [
      { text: s.common.cancel, style: 'cancel' },
      {
        text: s.common.delete,
        style: 'destructive',
        onPress: async () => {
          await deleteFood(db, { kind: 'recipe', id: id! });
          goBack('/mine');
        },
      },
    ]);

  return (
    <Screen edges={[]}>
      <Stack.Screen options={{ title: id ? s.titles.recipe : s.recipe.newDish }} />
      <Card>
        <Field label={s.fields.name} value={form.name} onChangeText={(v) => set({ name: v })} placeholder={s.recipe.namePlaceholder} />
        <Field
          label={s.recipe.piece}
          value={form.piece}
          onChangeText={(v) => set({ piece: v })}
          keyboardType="decimal-pad"
          placeholder="40"
        />
      </Card>

      <SectionHeader>{s.recipe.ingredients}</SectionHeader>
      {!items.length ? <Text style={{ color: t.muted, fontSize: 13, paddingHorizontal: 4 }}>{s.recipe.ingredientsHint}</Text> : null}
      <Ingredients items={items} onChange={changeItems} />
      {items.length ? (
        <Card>
          <Field
            label={s.recipe.cookedWeight}
            value={form.cooked}
            onChangeText={changeCooked}
            keyboardType="decimal-pad"
            placeholder={numberText(Math.round(dish.rawGrams))}
          />
          {total ? (
            <Text style={{ color: t.text, fontSize: 15 }}>
              {s.recipe.total(
                grams(dish.weight),
                kcalText(total.kcal),
                s.macros(grams(total.protein), grams(total.fat), grams(total.carbs)),
              )}
            </Text>
          ) : null}
          {!cooked.ok ? <Label muted>{s.recipe.cookedInvalid}</Label> : null}
        </Card>
      ) : null}

      <SectionHeader>{s.recipe.per100}</SectionHeader>
      <Card>
        <Field label={s.fields.kcal} value={form.kcal} onChangeText={(v) => setValue({ kcal: v })} keyboardType="decimal-pad" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field style={{ flex: 1 }} label={s.fields.protein} value={form.protein} onChangeText={(v) => setValue({ protein: v })} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label={s.fields.fat} value={form.fat} onChangeText={(v) => setValue({ fat: v })} keyboardType="decimal-pad" />
          <Field style={{ flex: 1 }} label={s.fields.carbs} value={form.carbs} onChangeText={(v) => setValue({ carbs: v })} keyboardType="decimal-pad" />
        </View>
        {counted ? <Label muted>{s.recipe.fromIngredients}</Label> : null}
      </Card>

      {perPiece ? (
        <Text style={{ color: t.muted, fontSize: 15 }}>
          {s.recipe.perPiece(grams(piece.value!), kcalText(perPiece.kcal), s.macros(grams(perPiece.protein), grams(perPiece.fat), grams(perPiece.carbs)))}
        </Text>
      ) : null}
      {!piece.ok ? <Label muted>{s.recipe.pieceInvalid}</Label> : null}

      <Button title={s.common.save} onPress={save} disabled={!valid} />
      {id ? <Button title={s.recipe.deleteDish} kind="danger" onPress={remove} /> : null}
    </Screen>
  );
}
