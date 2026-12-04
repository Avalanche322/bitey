/**
 * "Додати" sheet. One field takes either a phrase («2 яйця і вівсянка 60 г») or a search.
 * A phrase is matched against my catalog; a single word searches mine and Open Food Facts.
 * What is picked goes to the list below and is saved with one tap.
 */
import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import type { CatalogProduct } from "@/api/client";
import { forGrams, sum } from "@/domain/calc";
import { addDays } from "@/domain/dates";
import { isPhrase } from "@/domain/parse";
import { MEALS } from "@/domain/types";
import {
  defaultGrams,
  entriesForDay,
  entryAsFood,
  logItems,
  recentItems,
  searchMine,
  type Food,
} from "@/db/queries";
import { useDraft } from "@/features/draft";
import { useData, useDb } from "@/features/hooks";
import { amountFor, resolvePhrase, type ResolvedItem } from "@/features/phrase";
import { useSync } from "@/sync/provider";
import { choose } from "@/ui/choose";
import { grams, kcal, MEAL_LABEL } from "@/ui/format";
import { Icon } from "@/ui/icon";
import {
  Button,
  Card,
  Row,
  SectionHeader,
  Segmented,
  Separator,
} from "@/ui/kit";
import { TOUCH, useTheme } from "@/ui/theme";

const MEAL_OPTIONS = MEALS.map((m) => ({ value: m, label: MEAL_LABEL[m] }));

function useCatalogSearch(query: string) {
  const { api } = useSync();
  const q = query.trim();
  const active = api !== null && q.length >= 2;
  // Results remember which query they answer, so "loading" is derived instead of stored.
  const [result, setResult] = useState<{
    query: string;
    items: CatalogProduct[];
    error: string | null;
  }>({
    query: "",
    items: [],
    error: null,
  });
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const resp = await api.catalogSearch(q);
        if (alive)
          setResult({
            query: q,
            items: resp.items,
            error: resp.off_available
              ? null
              : "Open Food Facts недоступний, показано збережене",
          });
      } catch (e) {
        if (alive)
          setResult({ query: q, items: [], error: (e as Error).message });
      }
    }, 500); // OFF allows ~10 searches a minute: wait until typing stops
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [active, api, q]);

  if (!active) return { items: [], loading: false, error: null };
  const fresh = result.query === q;
  return {
    items: fresh ? result.items : [],
    loading: !fresh,
    error: fresh ? result.error : null,
  };
}

function AddIcon({ onPress, label }: { onPress: () => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityLabel={label}
      style={styles.iconButton}
    >
      <Icon name="plus.circle" glyph="⊕" size={24} color={t.accent} />
    </Pressable>
  );
}

/** A recognized piece of the phrase: matched food with grams, or the words in red. */
function ParsedRow({ r, onPick }: { r: ResolvedItem; onPick: () => void }) {
  const t = useTheme();
  if (!r.food) {
    return (
      <View style={styles.row}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: t.danger, fontSize: 16 }}>{r.item.words}</Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>
            Не знайдено серед моїх
          </Text>
        </View>
      </View>
    );
  }
  const n = forGrams(r.food.per100, r.grams);
  const amount =
    r.portion && r.item.qty !== null && r.item.unit !== "g"
      ? `${grams(r.item.qty)} × ${r.portion} · `
      : "";
  return (
    <Row
      title={r.food.name}
      subtitle={`${amount}${grams(r.grams)} г · ${kcal(n.kcal)} ккал${r.guessed ? " · перевірте грами" : ""}`}
      onPress={r.alternatives.length ? onPick : undefined}
      right={
        r.alternatives.length ? (
          <Icon
            name="chevron.up.chevron.down"
            glyph="⇅"
            size={16}
            color={t.muted}
          />
        ) : null
      }
    />
  );
}

export default function Add() {
  const t = useTheme();
  const db = useDb();
  const draft = useDraft();
  const [query, setQuery] = useState("");
  // A different food picked for a phrase item, remembered only for the phrase it belongs to.
  const [picked, setPicked] = useState<{
    query: string;
    items: Record<number, ResolvedItem>;
  }>({ query: "", items: {} });

  const text = query.trim();
  const phrase = isPhrase(text);
  const resolved =
    useData(
      (d) => (phrase ? resolvePhrase(d, text) : Promise.resolve([])),
      [text, phrase],
    ) ?? [];
  const parsed = resolved.map((r, i) =>
    picked.query === text ? (picked.items[i] ?? r) : r,
  );
  const matched = parsed.filter((r) => r.food);

  const mine =
    useData(
      (d) => (text && !phrase ? searchMine(d, text) : Promise.resolve([])),
      [text, phrase],
    ) ?? [];
  const catalog = useCatalogSearch(phrase ? "" : text);
  const recent = useData((d) => recentItems(d), []) ?? [];
  const yesterday =
    useData((d) => entriesForDay(d, addDays(draft.day, -1)), [draft.day]) ?? [];
  const yesterdayMeal = yesterday.filter((e) => e.meal === draft.meal);
  const total = sum(draft.items.map((i) => forGrams(i.food.per100, i.grams)));

  const addFood = async (food: Food, g?: number) => {
    draft.add(food, g ?? (await defaultGrams(db, food)));
    setQuery("");
  };

  const pick = (index: number) => {
    const r = parsed[index];
    choose(
      r.item.words,
      [r.food!, ...r.alternatives].map((food) => ({
        label: food.name,
        run: async () => {
          const amount = await amountFor(db, r.item, food);
          const others = [r.food!, ...r.alternatives].filter((f) => f !== food);
          setPicked((p) => ({
            query: text,
            items: {
              ...(p.query === text ? p.items : {}),
              [index]: { ...r, food, ...amount, alternatives: others },
            },
          }));
        },
      })),
    );
  };

  // Matched items go to the list; unknown words stay in the field to search for them.
  const addParsed = () => {
    for (const r of matched) draft.add(r.food!, r.grams);
    setQuery(
      parsed
        .filter((r) => !r.food)
        .map((r) => r.item.words)
        .join(", "),
    );
  };

  const save = async () => {
    await logItems(db, draft.items, draft.day, draft.meal, draft.source);
    draft.clear();
    router.dismissTo("/");
  };

  return (
    <>
      {/* "Зберегти" sits in the sheet's own bar, so the keyboard and sheet height never hide it. */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <Button
              title={
                draft.items.length
                  ? `Зберегти · ${kcal(total.kcal)}`
                  : "Зберегти"
              }
              kind="plain"
              disabled={draft.items.length === 0}
              onPress={save}
            />
          ),
        }}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: t.bg }}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
      >
        <Segmented
          value={draft.meal}
          options={MEAL_OPTIONS}
          onChange={draft.setMeal}
        />
        <View
          style={[
            styles.field,
            { backgroundColor: t.card, borderColor: t.border },
          ]}
        >
          <Icon name="magnifyingglass" glyph="⌕" size={18} color={t.muted} />
          <TextInput
            style={{
              flex: 1,
              color: t.text,
              fontSize: 17,
              paddingVertical: 12,
            }}
            placeholder="Що ви з'їли?"
            placeholderTextColor={t.muted}
            value={query}
            onChangeText={setQuery}
            autoFocus
            autoCorrect={false}
            clearButtonMode="while-editing"
            returnKeyType="done"
            onSubmitEditing={() =>
              phrase && matched.length ? addParsed() : undefined
            }
            accessibilityLabel="Що ви з'їли"
          />
          <Pressable
            onPress={() => router.push("/scanner")}
            hitSlop={6}
            accessibilityLabel="Сканувати штрихкод"
            style={styles.iconButton}
          >
            <Icon
              name="barcode.viewfinder"
              glyph="▦"
              size={22}
              color={t.accent}
            />
          </Pressable>
        </View>

        {phrase ? (
          <>
            <SectionHeader>Розпізнано</SectionHeader>
            <Card style={{ gap: 0 }}>
              {parsed.map((r, i) => (
                <View key={`${i}-${r.item.words}`}>
                  {i > 0 ? <Separator /> : null}
                  <ParsedRow r={r} onPick={() => pick(i)} />
                </View>
              ))}
            </Card>
            <Button
              title={
                matched.length === 0
                  ? "Нічого не знайдено серед моїх"
                  : matched.length < parsed.length
                    ? `Додати знайдене (${matched.length}), решту шукати`
                    : `Додати (${matched.length})`
              }
              disabled={matched.length === 0}
              onPress={addParsed}
            />
          </>
        ) : text ? (
          <>
            <SectionHeader
              right={
                <Button
                  title="Новий продукт"
                  kind="plain"
                  onPress={() =>
                    router.push({
                      pathname: "/product",
                      params: { name: text, add: "1" },
                    })
                  }
                />
              }
            >
              Мої
            </SectionHeader>
            <Card style={{ gap: 0 }}>
              {mine.length === 0 ? (
                <Text style={{ color: t.muted, paddingVertical: 8 }}>
                  Серед моїх нічого не знайдено
                </Text>
              ) : (
                mine.map((f, i) => (
                  <View key={`${f.kind}/${f.id}`}>
                    {i > 0 ? <Separator /> : null}
                    <Row
                      title={f.name}
                      subtitle={`${f.kind === "recipe" ? "Страва · " : ""}${kcal(f.per100.kcal_100g)} ккал / 100 г`}
                      onPress={() => addFood(f)}
                      right={
                        <AddIcon
                          label={`Додати ${f.name}`}
                          onPress={() => addFood(f)}
                        />
                      }
                    />
                  </View>
                ))
              )}
            </Card>
            {text.length >= 2 &&
            (catalog.items.length > 0 || catalog.loading || catalog.error) ? (
              <>
                <SectionHeader
                  right={catalog.loading ? <ActivityIndicator /> : null}
                >
                  Open Food Facts
                </SectionHeader>
                <Card style={{ gap: 0 }}>
                  {catalog.error ? (
                    <Text style={{ color: t.warn, paddingVertical: 8 }}>
                      {catalog.error}
                    </Text>
                  ) : null}
                  {catalog.items.map((p, i) => (
                    <View key={p.code}>
                      {i > 0 || catalog.error ? <Separator /> : null}
                      <Row
                        title={p.name_uk ?? p.name}
                        subtitle={[
                          p.brand,
                          `${kcal(p.kcal_100g)} ккал / ${p.nutrition_per === "100ml" ? "100 мл" : "100 г"}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        onPress={() =>
                          router.push({
                            pathname: "/product",
                            params: p.adopted_product_id
                              ? { id: p.adopted_product_id, add: "1" }
                              : { code: p.code, add: "1" },
                          })
                        }
                      />
                    </View>
                  ))}
                </Card>
              </>
            ) : null}
          </>
        ) : (
          <>
            {yesterdayMeal.length > 0 ? (
              <Card>
                <Row
                  title={`Як учора: ${MEAL_LABEL[draft.meal].toLowerCase()}`}
                  subtitle={yesterdayMeal
                    .map((e) => e.name_snapshot)
                    .join(", ")}
                  onPress={() =>
                    yesterdayMeal.forEach((e) =>
                      draft.add(entryAsFood(e), e.grams, "repeat"),
                    )
                  }
                  right={
                    <Icon
                      name="arrow.clockwise"
                      glyph="↻"
                      size={20}
                      color={t.accent}
                    />
                  }
                />
              </Card>
            ) : null}
            {recent.length > 0 ? (
              <>
                <SectionHeader>Недавні</SectionHeader>
                <Card style={{ gap: 0 }}>
                  {recent.map((r, i) => (
                    <View key={r.food.id}>
                      {i > 0 ? <Separator /> : null}
                      <Row
                        title={r.food.name}
                        subtitle={`${grams(r.grams)} г · ${kcal(forGrams(r.food.per100, r.grams).kcal)} ккал`}
                        onPress={() => addFood(r.food, r.grams)}
                        right={
                          <AddIcon
                            label={`Додати ${r.food.name}`}
                            onPress={() => addFood(r.food, r.grams)}
                          />
                        }
                      />
                    </View>
                  ))}
                </Card>
              </>
            ) : draft.items.length === 0 ? (
              <Text style={{ color: t.muted }}>
                Напишіть кількома словами, напр. «2 яйця і вівсянка 60 г»,
                знайдіть продукт або відскануйте штрихкод.
              </Text>
            ) : null}
          </>
        )}

        {draft.items.length > 0 ? (
          <>
            <SectionHeader
              right={
                <Button
                  title="Грами"
                  kind="plain"
                  onPress={() => router.push("/review")}
                />
              }
            >
              {`У записі · ${kcal(total.kcal)} ккал`}
            </SectionHeader>
            <Card style={{ gap: 0 }}>
              {draft.items.map((item, i) => (
                <View key={item.key}>
                  {i > 0 ? <Separator /> : null}
                  <Row
                    title={item.food.name}
                    subtitle={`${grams(item.grams)} г · ${kcal(forGrams(item.food.per100, item.grams).kcal)} ккал`}
                    onPress={() => router.push("/review")}
                    right={
                      <Pressable
                        onPress={() => draft.remove(item.key)}
                        hitSlop={8}
                        accessibilityLabel={`Прибрати ${item.food.name}`}
                        style={styles.iconButton}
                      >
                        <Icon
                          name="xmark.circle"
                          glyph="✕"
                          size={22}
                          color={t.muted}
                        />
                      </Pressable>
                    }
                  />
                </View>
              ))}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, paddingBottom: 48, gap: 12 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  iconButton: {
    minWidth: TOUCH,
    minHeight: TOUCH,
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: TOUCH,
    paddingVertical: 10,
  },
});
