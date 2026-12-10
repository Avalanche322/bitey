/**
 * The add chat above the pinned input: what the user said, what the app understood, and a
 * button to log it. Opens when the input gets focus; the input itself stays where it is.
 */
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { forGrams } from '@/shared/domain/calc';
import { openCatalog, scanInto } from '@/features/catalog/catalog-view';
import { checkWebFind, WebResults } from '@/features/catalog/web-finds';
import { choose } from '@/shared/ui/choose';
import { grams, kcal, mealLabel, parseNumber } from '@/shared/ui/format';
import { Icon } from '@/shared/ui/icon';
import { Button, KEYBOARD_DISMISS } from '@/shared/ui/kit';
import { TOUCH, useScheme, useTheme } from '@/shared/ui/theme';

import { dishValues } from './act';
import { itemsTotal, type Chat, type ChatItem, type ConfirmMessage, type ItemsMessage, type Message, type SearchMessage } from './use-chat';
import { useStrings } from '@/shared/i18n';

function Bubble({ mine, children }: { mine?: boolean; children: React.ReactNode }) {
  const t = useTheme();
  if (mine) {
    return (
      <LinearGradient
        colors={t.primary}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.bubble, styles.mine]}>
        {children}
      </LinearGradient>
    );
  }
  return <View style={[styles.bubble, styles.theirs, { backgroundColor: t.card, borderColor: t.border }]}>{children}</View>;
}

function ItemRow({ chat, reply, i }: { chat: Chat; reply: ItemsMessage; i: ChatItem }) {
  const t = useTheme();
  const s = useStrings();
  if (!i.food) {
    return (
      <View style={styles.row}>
        <Text style={{ flex: 1, color: t.danger, fontSize: 16 }}>{i.item.words}</Text>
        <Text style={{ color: t.muted, fontSize: 13 }}>{s.chat.notFound}</Text>
      </View>
    );
  }
  const n = forGrams(i.food.per100, i.grams);
  const amount = i.portion && i.item.qty !== null ? `${grams(i.item.qty)} × ${i.portion === 'шт' ? s.amount.piece : i.portion} · ` : '';
  const edit = () => {
    if (reply.saved) return;
    choose(i.food!.name, [
      {
        label: s.chat.changeGrams,
        run: () =>
          Alert.prompt(
            s.chat.howManyGrams,
            i.food!.name,
            (text) => {
              const g = parseNumber(text ?? '');
              if (g && g > 0) chat.setGrams(reply.id, i.key, g);
            },
            'plain-text',
            String(Math.round(i.grams)),
            'decimal-pad',
          ),
      },
      ...(i.offer ? [{ label: s.chat.viewProduct, run: () => openCatalog(i.offer!) }] : []),
      // Mine, then Open Food Facts, and «Шукати в інтернеті» only when asked.
      {
        label: s.chat.otherOptions,
        run: () => (i.offer ? chat.showOptions(reply.id, i.key) : void chat.search(reply.id, i.key, i.item.words, false)),
      },
      ...i.alternatives.map((food) => ({ label: s.chat.replaceWith(food.name), run: () => chat.pick(reply.id, i.key, food, i.item) })),
      { label: s.common.remove, destructive: true, run: () => chat.remove(reply.id, i.key) },
    ]);
  };
  return (
    <Pressable onPress={edit} disabled={reply.saved} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={2}>
          {i.food.name}
        </Text>
        {i.offer ? (
          <Text style={{ color: t.warn, fontSize: 13 }} numberOfLines={1}>
            {s.chat.fromOff(i.offer.brand)}
          </Text>
        ) : null}
        <Text style={{ color: i.guessed ? t.warn : t.muted, fontSize: 13 }}>
          {`${amount}${grams(i.grams)} ${s.u.g}${i.guessed ? s.chat.approx : ''}`}
        </Text>
      </View>
      <Text style={{ color: t.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{kcal(n.kcal)}</Text>
    </Pressable>
  );
}

function ItemsCard({ chat, reply }: { chat: Chat; reply: ItemsMessage }) {
  const t = useTheme();
  const s = useStrings();
  const total = itemsTotal(reply.items);
  const ready = reply.items.some((i) => i.food);
  return (
    <Bubble>
      <Text style={[styles.cardTitle, { color: t.muted }]}>{`${mealLabel(reply.meal)} · ${kcal(total.kcal)} ${s.u.kcal}`}</Text>
      {reply.items.map((i, k) => (
        <View key={i.key}>
          {k > 0 ? <View style={[styles.sep, { backgroundColor: t.border }]} /> : null}
          <ItemRow chat={chat} reply={reply} i={i} />
        </View>
      ))}
      <Text style={{ color: t.muted, fontSize: 13 }}>
        <Text style={{ color: t.proteinText }}>{`${s.m.p} ${grams(total.protein)}`}</Text>
        {'  '}
        <Text style={{ color: t.fatText }}>{`${s.m.f} ${grams(total.fat)}`}</Text>
        {'  '}
        <Text style={{ color: t.carbsText }}>{`${s.m.c} ${grams(total.carbs)}`}</Text>
      </Text>
      {reply.saved ? (
        <View style={styles.savedRow}>
          <Icon name="checkmark.circle" glyph="✓" color={t.ok} size={18} />
          <Text style={{ color: t.ok, fontWeight: '600' }}>{s.chat.logged}</Text>
        </View>
      ) : (
        <Button title={s.common.log} onPress={() => chat.save(reply)} disabled={!ready} />
      )}
    </Bubble>
  );
}

/** Changing, removing or creating: what will happen, written only on the button. */
function ConfirmCard({ chat, m }: { chat: Chat; m: ConfirmMessage }) {
  const t = useTheme();
  const s = useStrings();
  const a = s.chat.act;
  const c = m.change;
  const row = (key: string, name: string, right: string, strike = false) => (
    <View key={key} style={styles.row}>
      <Text style={{ flex: 1, color: t.text, fontSize: 16, textDecorationLine: strike ? 'line-through' : 'none' }} numberOfLines={2}>
        {name}
      </Text>
      <Text style={{ color: t.muted, fontSize: 15, fontVariant: ['tabular-nums'] }}>{right}</Text>
    </View>
  );
  const per100 = (p: { kcal_100g: number; protein_100g: number; fat_100g: number; carbs_100g: number }) =>
    `${a.per100}: ${kcal(p.kcal_100g)} ${s.u.kcal} · ${s.macros(grams(p.protein_100g), grams(p.fat_100g), grams(p.carbs_100g))}`;

  let body: React.ReactNode;
  if (c.type === 'edit') {
    const meal = c.meal !== c.entry.meal ? ` · ${mealLabel(c.entry.meal)} → ${mealLabel(c.meal)}` : ` · ${mealLabel(c.meal)}`;
    body = (
      <>
        <Text style={{ color: t.text, fontSize: 16 }}>{c.entry.name}</Text>
        <Text style={{ color: t.muted, fontSize: 15 }}>
          {`${grams(c.entry.grams)} → ${grams(c.grams)} ${s.u.g} · ${kcal(c.entry.kcal)} → ${kcal(c.kcal)} ${s.u.kcal}${meal}`}
        </Text>
      </>
    );
  } else if (c.type === 'remove') {
    // Several entries (a whole meal): each can be kept by a tap before removing the rest.
    const many = c.entries.length > 1 && m.status === 'ask';
    body = (
      <>
        {many ? <Text style={{ color: t.muted, fontSize: 13 }}>{a.keepHint}</Text> : null}
        {c.entries.map((e) => {
          const kept = !!m.keep?.includes(e.id);
          const text = `${e.name} · ${mealLabel(e.meal).toLowerCase()}`;
          const right = `${grams(e.grams)} ${s.u.g} · ${kcal(e.kcal)}`;
          if (!many) return row(e.id, text, right, m.status === 'done' && !kept);
          return (
            <Pressable
              key={e.id}
              onPress={() => chat.toggleKeep(m, e.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !kept }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : kept ? 0.5 : 1 })}>
              <Icon name={kept ? 'circle' : 'checkmark.circle.fill'} glyph={kept ? '○' : '●'} color={kept ? t.muted : t.danger} size={20} />
              <View style={{ flex: 1 }}>{row(e.id, text, right)}</View>
            </Pressable>
          );
        })}
      </>
    );
  } else if (c.type === 'repeat') {
    // Each food can be left out by a tap; an amount said otherwise shows old → new.
    const many = c.entries.length > 1 && m.status === 'ask';
    const where = a.repeatFrom(mealLabel(c.fromMeal), c.daysAgo) + (c.meal !== c.fromMeal ? ` → ${mealLabel(c.meal)}` : '');
    body = (
      <>
        <Text style={{ color: t.text, fontSize: 16 }}>{where}</Text>
        {many ? <Text style={{ color: t.muted, fontSize: 13 }}>{a.skipHint}</Text> : null}
        {c.entries.map((e) => {
          const skipped = !!m.keep?.includes(e.id);
          const g = e.newGrams === e.grams ? grams(e.grams) : `${grams(e.grams)} → ${grams(e.newGrams)}`;
          const right = `${g} ${s.u.g} · ${kcal(e.newKcal)}`;
          if (!many) return row(e.id, e.name, right);
          return (
            <Pressable
              key={e.id}
              onPress={() => chat.toggleKeep(m, e.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: !skipped }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : skipped ? 0.5 : 1 })}>
              <Icon name={skipped ? 'circle' : 'checkmark.circle.fill'} glyph={skipped ? '○' : '●'} color={skipped ? t.muted : t.accent} size={20} />
              <View style={{ flex: 1 }}>{row(e.id, e.name, right, skipped)}</View>
            </Pressable>
          );
        })}
      </>
    );
  } else if (c.type === 'product') {
    body = (
      <>
        <Text style={{ color: t.text, fontSize: 16 }}>{c.name}</Text>
        <Text style={{ color: t.muted, fontSize: 15 }}>{per100(c.per100)}</Text>
        {c.macrosKcal !== null ? <Text style={{ color: t.warn, fontSize: 13 }}>{a.macrosOff(kcal(c.macrosKcal))}</Text> : null}
      </>
    );
  } else {
    const values = dishValues(c).per100;
    body = (
      <>
        <Text style={{ color: t.text, fontSize: 16 }}>{c.name}</Text>
        {c.parts.map((p) => row(p.productId, p.name, `${grams(p.grams)} ${s.u.g}`))}
        {c.cooked ? <Text style={{ color: t.muted, fontSize: 15 }}>{a.cooked(grams(c.cooked))}</Text> : null}
        {values ? <Text style={{ color: t.muted, fontSize: 15 }}>{per100(values)}</Text> : null}
        {c.missing.length ? <Text style={{ color: t.warn, fontSize: 13 }}>{a.missing(c.missing.join(', '))}</Text> : null}
      </>
    );
  }

  const status = m.status === 'done' ? a.done[c.type] : m.status === 'cancelled' ? a.cancelled : m.status === 'gone' ? a.gone : null;
  return (
    <Bubble>
      <Text style={[styles.cardTitle, { color: t.muted }]}>{a.title[c.type]}</Text>
      {body}
      {status ? (
        <View style={styles.savedRow}>
          {m.status === 'done' ? <Icon name="checkmark.circle" glyph="✓" color={t.ok} size={18} /> : null}
          <Text style={{ color: m.status === 'done' ? t.ok : t.muted, fontWeight: '600' }}>{status}</Text>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title={s.common.cancel} kind="secondary" onPress={() => chat.cancel(m)} style={{ flex: 1 }} />
          <Button
            title={
              (c.type === 'remove' || c.type === 'repeat') && c.entries.length > 1
                ? (c.type === 'remove' ? a.removeCount : a.repeatCount)(c.entries.length - (m.keep?.length ?? 0))
                : a.apply[c.type]
            }
            kind={c.type === 'remove' ? 'danger' : 'primary'}
            disabled={(c.type === 'remove' || c.type === 'repeat') && c.entries.length === (m.keep?.length ?? 0)}
            onPress={() => void chat.confirm(m)}
            style={{ flex: 1 }}
          />
        </View>
      )}
    </Bubble>
  );
}

function SearchCard({ chat, m, reply }: { chat: Chat; m: SearchMessage; reply: ItemsMessage | undefined }) {
  const t = useTheme();
  const s = useStrings();
  const item = reply?.items.find((i) => i.key === m.itemKey);
  if (m.done || !item || reply?.saved) return null;
  return (
    <Bubble>
      <Text style={[styles.cardTitle, { color: t.muted }]}>{`«${m.query}»`}</Text>
      {m.loading ? <ActivityIndicator style={{ alignSelf: 'flex-start' }} /> : null}
      {m.mine.map((food) => (
        <Pressable
          key={`${food.kind}/${food.id}`}
          onPress={() => chat.pick(m.replyId, m.itemKey, food, item.item)}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={{ flex: 1, color: t.text, fontSize: 16 }} numberOfLines={2}>
            {food.name}
          </Text>
          <Text style={{ color: t.muted, fontSize: 13 }}>{`${kcal(food.per100.kcal_100g)} ${s.u.kcal}/${s.u.per('g')}`}</Text>
        </Pressable>
      ))}
      {m.catalog.slice(0, 8).map((p) => (
        <Pressable
          key={p.code}
          // The product's page first: photo, brand, values, to be sure it is this one.
          onPress={() => openCatalog(p, () => chat.pickCatalog(m.replyId, m.itemKey, p, item.item))}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={2}>
              {p.name_uk ?? p.name}
            </Text>
            {p.brand ? <Text style={{ color: t.muted, fontSize: 13 }}>{p.brand}</Text> : null}
          </View>
          <Text style={{ color: t.muted, fontSize: 13 }}>{`${kcal(p.kcal_100g)} ${s.u.kcal}/${s.u.per(p.nutrition_per === '100ml' ? 'ml' : 'g')}`}</Text>
        </Pressable>
      ))}
      {!m.loading && !m.mine.length && !m.catalog.length ? <Text style={{ color: t.muted }}>{s.common.nothingFound}</Text> : null}
      {m.error ? <Text style={{ color: t.warn, fontSize: 13 }}>{m.error}</Text> : null}
      {/* Not in Open Food Facts: the web, checked in the product form before it is used. */}
      {!m.loading ? (
        <WebResults
          what={{ q: m.query }}
          onPick={(find) => checkWebFind({ find, said: m.query, onSaved: (food) => void chat.pick(m.replyId, m.itemKey, food, item.item) })}
        />
      ) : null}
      {/* Find it myself first: other words, a brand, or the barcode on the pack. */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable
          onPress={() =>
            Alert.prompt(
              s.chat.whatToSearch,
              s.chat.searchHint,
              (text) => {
                const q = (text ?? '').trim();
                if (q) void chat.search(m.replyId, m.itemKey, q, false);
              },
              'plain-text',
              m.query,
            )
          }
          style={({ pressed }) => [styles.action, { borderColor: t.border, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="magnifyingglass" glyph="⌕" size={16} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>{s.chat.searchOther}</Text>
        </Pressable>
        <Pressable
          onPress={() =>
            scanInto((found) =>
              found.food
                ? void chat.pick(m.replyId, m.itemKey, found.food, item.item)
                : void chat.pickCatalog(m.replyId, m.itemKey, found.catalog, item.item),
            )
          }
          style={({ pressed }) => [styles.action, { borderColor: t.border, opacity: pressed ? 0.6 : 1 }]}>
          <Icon name="barcode.viewfinder" glyph="▥" size={16} color={t.accent} />
          <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>{s.chat.scan}</Text>
        </Pressable>
      </View>
      <Pressable
        onPress={() => router.push({ pathname: '/product', params: { name: m.query, add: '1' } })}
        style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
        <Text style={{ color: t.muted, fontSize: 15 }}>{s.chat.createOwn}</Text>
      </Pressable>
    </Bubble>
  );
}

function MessageView({ chat, m, onEdit }: { chat: Chat; m: Message; onEdit: (id: string, text: string) => void }) {
  const t = useTheme();
  const s = useStrings();
  if (m.from === 'user') {
    const editable = chat.canEdit(m.id);
    return (
      <Pressable
        disabled={!editable}
        onPress={() => choose(m.text, [{ label: s.chat.edit, run: () => onEdit(m.id, m.text) }])}
        accessibilityHint={editable ? s.chat.editHint : undefined}
        style={({ pressed }) => ({ alignSelf: 'flex-end', maxWidth: '92%', opacity: chat.editing === m.id ? 0.5 : pressed ? 0.8 : 1 })}>
        <Bubble mine>
          <Text style={{ color: t.onPrimary, fontSize: 16 }}>{m.text}</Text>
        </Bubble>
      </Pressable>
    );
  }
  if (m.kind === 'text') {
    return (
      <Bubble>
        <Text style={{ color: t.text, fontSize: 16 }}>{m.text}</Text>
      </Bubble>
    );
  }
  if (m.kind === 'pending') {
    return (
      <Bubble>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={t.muted} />
          <Text style={{ color: t.muted, fontSize: 16 }}>{m.text}</Text>
        </View>
      </Bubble>
    );
  }
  if (m.kind === 'items') return <ItemsCard chat={chat} reply={m} />;
  if (m.kind === 'confirm') return <ConfirmCard chat={chat} m={m} />;
  const reply = chat.messages.find((x): x is ItemsMessage => x.id === m.replyId && x.from === 'bot' && x.kind === 'items');
  return <SearchCard chat={chat} m={m} reply={reply} />;
}

export function ChatPanel({
  chat,
  open,
  top,
  bottom,
  footer,
  onClose,
  onEdit,
}: {
  chat: Chat;
  open: boolean;
  top: number;
  bottom: number;
  /** Height of the input bar that sits inside the panel's bottom edge. */
  footer: number;
  onClose: () => void;
  /** «Виправити» on one of my messages. */
  onEdit: (id: string, text: string) => void;
}) {
  const t = useTheme();
  const s = useStrings();
  const scheme = useScheme();
  const [progress] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(open);
  const scroll = useRef<ScrollViewInstance>(null);
  // Pulling the panel down by its top edge (grabber) closes it, like an iOS sheet.
  const [drag] = useState(() => new Animated.Value(0));
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 120 || g.vy > 0.9) onClose();
          else Animated.spring(drag, { toValue: 0, damping: 18, stiffness: 260, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () =>
          Animated.spring(drag, { toValue: 0, damping: 18, stiffness: 260, useNativeDriver: true }).start(),
      }),
    [drag, onClose],
  );

  if (open && !shown) setShown(true);
  // Opens with a spring, growing up out of the input bar; closes with a quick ease back into it.
  useEffect(() => {
    const anim = open
      ? Animated.spring(progress, { toValue: 1, damping: 20, stiffness: 220, mass: 0.9, useNativeDriver: true })
      : Animated.timing(progress, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true });
    anim.start(({ finished }) => {
      if (finished && !open) {
        setShown(false);
        drag.setValue(0);
      }
    });
  }, [open, progress, drag]);

  if (!shown) return null;
  return (
    <>
      <Animated.View
        style={[StyleSheet.absoluteFill, { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
        pointerEvents={open ? 'auto' : 'none'}>
        <BlurView intensity={24} tint={scheme === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={s.common.close} />
      </Animated.View>
      <Animated.View
        pointerEvents={open ? 'auto' : 'none'}
        style={[
          styles.panel,
          {
            top,
            bottom,
            transformOrigin: 'bottom',
            opacity: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
            transform: [
              { translateY: Animated.add(progress.interpolate({ inputRange: [0, 1], outputRange: [120, 0] }), drag) },
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
            ],
          },
        ]}>
        <LinearGradient colors={t.cardGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.panelBg]} />
        <View style={styles.head} {...pan.panHandlers}>
          <View style={[styles.grabber, { backgroundColor: t.muted }]} accessibilityLabel={s.chat.grabber} />
          {chat.messages.length ? (
            <Pressable
              onPress={() =>
                Alert.alert(s.chat.clearTitle, s.common.goneForAll, [
                  { text: s.common.cancel, style: 'cancel' },
                  { text: s.common.delete, style: 'destructive', onPress: chat.clear },
                ])
              }
              accessibilityRole="button"
              accessibilityLabel={s.chat.clearA11y}
              style={({ pressed }) => [styles.headButton, { borderColor: t.border, opacity: pressed ? 0.6 : 1 }]}>
              <Icon name="trash" glyph="🗑" color={t.danger} size={16} />
              <Text style={{ color: t.danger, fontSize: 15, fontWeight: '600' }}>{s.common.delete}</Text>
            </Pressable>
          ) : null}
          {/* Only closes: the history stays for next time. */}
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={s.common.close}
            style={({ pressed }) => [styles.headButton, { borderColor: t.border, opacity: pressed ? 0.6 : 1 }]}>
            <Text style={{ color: t.accent, fontSize: 15, fontWeight: '600' }}>{s.common.close}</Text>
          </Pressable>
        </View>
        <ScrollView
          ref={scroll}
          contentContainerStyle={[styles.messages, { paddingBottom: footer + 4 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={KEYBOARD_DISMISS}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {chat.messages.length ? (
            chat.messages.map((m) => <MessageView key={m.id} chat={chat} m={m} onEdit={onEdit} />)
          ) : (
            <Text style={{ color: t.muted, fontSize: 15, textAlign: 'center' }}>
              {s.chat.empty}
            </Text>
          )}
        </ScrollView>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  panel: { position: 'absolute', left: 8, right: 8, borderRadius: 24, overflow: 'hidden' },
  panelBg: { borderRadius: 24 },
  head: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 16, paddingBottom: 8 },
  grabber: { position: 'absolute', top: 8, alignSelf: 'center', left: '50%', marginLeft: -20, width: 40, height: 5, borderRadius: 3, opacity: 0.5 },
  headButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
  messages: { padding: 12, paddingTop: 0, gap: 10, flexGrow: 1, justifyContent: 'flex-end' },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, gap: 8, maxWidth: '92%' },
  mine: { alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', width: '92%', borderBottomLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  cardTitle: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: TOUCH, paddingVertical: 6 },
  sep: { height: StyleSheet.hairlineWidth },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: TOUCH, borderRadius: 12, borderWidth: 1 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
});
