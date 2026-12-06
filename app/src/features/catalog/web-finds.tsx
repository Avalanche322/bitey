/**
 * «Шукати в інтернеті» (docs/adr/0010-web-search.md): a button that asks the server, the list
 * of what it read from web pages, each with its site, and the hand-off of a find to the
 * product form, where the user checks the numbers against the label before saving.
 */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useSync } from '@/features/sync/provider';
import type { Api, WebFind, WebSearchError } from '@/shared/api/client';
import { newId } from '@/shared/db/ids';
import type { Food } from '@/shared/db/queries';
import { grams, kcal } from '@/shared/ui/format';
import { Icon } from '@/shared/ui/icon';
import { useTheme } from '@/shared/ui/theme';

export const WEB_ERROR: Record<WebSearchError, string> = {
  too_many: 'Забагато пошуків поспіль — спробуйте за хвилину',
  search_unavailable: 'Пошук в інтернеті зараз недоступний',
  model_unavailable: 'Модель на сервері не відповідає — спробуйте пізніше',
  timeout: 'Сторінки читались задовго — спробуйте ще раз',
};

interface Handoff {
  find: WebFind;
  /** The words it was searched by: my name for the product (the page's name stays as the original). */
  said?: string;
  barcode?: string;
  /** Where the saved product goes (a chat item, the add screen); else the form's own `add`. */
  onSaved?: (food: Food) => void;
}

/** Finds on their way to the product form, by the key in its `web` param. */
const handoffs = new Map<string, Handoff>();

export const webFindFor = (key: string) => handoffs.get(key);

/**
 * Open the product form filled from a find. `replace`: instead of the current screen (the
 * scanner's results), so saving returns to where the scanner was opened from.
 */
export function checkWebFind(handoff: Handoff, opts: { add?: boolean; replace?: boolean } = {}) {
  const key = newId();
  handoffs.set(key, handoff);
  const params = { web: key, ...(opts.add ? { add: '1' } : {}) };
  if (opts.replace) router.replace({ pathname: '/product', params });
  else router.push({ pathname: '/product', params });
}

/** Who gets a product saved from the barcode search screen (a chat item), by its `key`. */
const scanTargets = new Map<string, (food: Food) => void>();

export const webSearchTarget = (key: string) => scanTargets.get(key);

/** Instead of the scanner: look the barcode up on the web (`onSaved`: the scan's target). */
export function searchBarcodeOnWeb(barcode: string, onSaved?: (food: Food) => void) {
  const key = newId();
  if (onSaved) scanTargets.set(key, onSaved);
  router.replace({ pathname: '/web', params: { barcode, key } });
}

/** «https://www.shop.pl/a/b» → «shop.pl», to name the source. */
export const siteOf = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').split(/[/?#:]/)[0];

const per = (f: WebFind) => (f.per === '100ml' ? '100 мл' : '100 г');

export function webFindSubtitle(f: WebFind) {
  return `${f.site} · Б ${grams(f.protein_100g)} · Ж ${grams(f.fat_100g)} · В ${grams(f.carbs_100g)}`;
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'done'; items: WebFind[]; error: string | null };

async function lookUp(api: Api | null, what: { q: string } | { barcode: string }): Promise<State> {
  if (!api) return { kind: 'done', items: [], error: 'Немає зв’язку із сервером' };
  try {
    const resp = await api.webSearch(what);
    return { kind: 'done', items: resp.items, error: resp.error ? WEB_ERROR[resp.error] : null };
  } catch (e) {
    return { kind: 'done', items: [], error: (e as Error).message };
  }
}

/**
 * The «Шукати в інтернеті» button and, once pressed, what was found. `auto`: start at once
 * (the scanner's «not in Open Food Facts» screen).
 */
export function WebResults({
  what,
  onPick,
  auto = false,
}: {
  what: { q: string } | { barcode: string };
  onPick: (find: WebFind) => void;
  auto?: boolean;
}) {
  const t = useTheme();
  const { api } = useSync();
  // With `auto` the screen shows the spinner from the start, not the button for a moment.
  const [state, setState] = useState<State>({ kind: auto ? 'loading' : 'idle' });

  const run = () => {
    setState({ kind: 'loading' });
    void lookUp(api, what).then(setState);
  };

  useEffect(() => {
    if (!auto) return;
    let live = true;
    void lookUp(api, what).then((s) => live && setState(s));
    return () => {
      live = false;
    };
    // Once, for what the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state.kind === 'idle') {
    return (
      <Pressable
        onPress={run}
        style={({ pressed }) => [styles.action, { borderColor: t.border, opacity: pressed ? 0.6 : 1 }]}>
        <Icon name="globe" glyph="🌐" size={16} color={t.accent} />
        <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>Шукати в інтернеті</Text>
      </Pressable>
    );
  }
  if (state.kind === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
        <Text style={{ color: t.muted, fontSize: 14, flex: 1 }}>Шукаю в інтернеті й читаю сторінки… до хвилини</Text>
      </View>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: t.muted, fontSize: 13 }}>З інтернету — звірте з етикеткою перед збереженням:</Text>
      {state.items.map((f) => (
        <Pressable
          key={f.url}
          onPress={() => onPick(f)}
          accessibilityHint="Відкриває форму продукту, заповнену з цієї сторінки"
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={2}>
              {[f.name ?? f.title, f.brand].filter(Boolean).join(' · ')}
            </Text>
            <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={1}>
              {webFindSubtitle(f)}
            </Text>
          </View>
          <Text style={{ color: t.muted, fontSize: 13 }}>{`${kcal(f.kcal_100g)} ккал/${per(f)}`}</Text>
        </Pressable>
      ))}
      {!state.items.length ? <Text style={{ color: t.muted }}>{state.error ?? 'В інтернеті нічого не знайдено'}</Text> : null}
      {state.items.length > 0 && state.error ?<Text style={{ color: t.warn, fontSize: 13 }}>{state.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingVertical: 6 },
});
