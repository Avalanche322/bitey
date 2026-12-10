/** Small set of shared building blocks, so screens stay short and consistent. */
import { LinearGradient } from 'expo-linear-gradient';
import { useId, useState, type ReactNode } from 'react';
import {
  InputAccessoryView,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon, type IconName } from './icon';
import { TOUCH, useTheme } from './theme';
import { useStrings } from '@/shared/i18n';

/**
 * Scrolling down takes the keyboard away with the finger, as in Messages (iOS); elsewhere it
 * goes once the list is dragged. For every scrolling screen with a field.
 */
export const KEYBOARD_DISMISS = Platform.OS === 'ios' ? 'interactive' : 'on-drag';

/** The number keyboards of iOS have no Return key: a bar above them with «Готово» (`DoneBar`). */
const NUMBER_KEYBOARDS = new Set(['decimal-pad', 'number-pad', 'numeric', 'phone-pad']);

/** Whether a field with this keyboard needs `DoneBar` (iOS number keyboards). */
export const needsDoneBar = (keyboardType: string | undefined) => Platform.OS === 'ios' && NUMBER_KEYBOARDS.has(keyboardType ?? '');

/**
 * The bar above an iOS number keyboard, rendered next to its field (`inputAccessoryViewID` = `id`).
 * Next to the field, not once for the app: a screen shown as a modal is a window of its own.
 */
export function DoneBar({ id }: { id: string }) {
  const t = useTheme();
  const s = useStrings();
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={id} backgroundColor={t.card}>
      <View style={[styles.doneBar, { borderTopColor: t.border }]}>
        <Pressable
          onPress={() => Keyboard.dismiss()}
          accessibilityRole="button"
          hitSlop={8}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 16 })}>
          <Text style={{ color: t.accent, fontSize: 17, fontWeight: '600' }}>{s.input.done}</Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

export function Screen({ children, scroll = true, edges }: { children: ReactNode; scroll?: boolean; edges?: ('top' | 'bottom')[] }) {
  const t = useTheme();
  const body = scroll ? (
    // "automatic": content starts below a (translucent) navigation header instead of under it.
    <ScrollView
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={KEYBOARD_DISMISS}
      contentInsetAdjustmentBehavior="automatic">
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.screen, { flex: 1 }]}>{children}</View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={edges ?? ['top']}>
      <Backdrop />
      {body}
    </SafeAreaView>
  );
}

/** The screen's gradient background; put it first inside a screen's root view. */
export function Backdrop() {
  const t = useTheme();
  return <LinearGradient colors={t.bgGradient} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <LinearGradient colors={t.cardGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.card, style]}>
      {children}
    </LinearGradient>
  );
}

export function Title({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={[styles.title, { color: t.text }]}>{children}</Text>;
}

export function Label({ children, muted }: { children: ReactNode; muted?: boolean }) {
  const t = useTheme();
  return <Text style={{ color: muted ? t.muted : t.text, fontSize: muted ? 13 : 16 }}>{children}</Text>;
}

export function SectionHeader({ children, right }: { children: ReactNode; right?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <Text style={{ color: t.muted, fontSize: 13, fontWeight: '600', textTransform: 'uppercase' }}>{children}</Text>
      {right}
    </View>
  );
}

/**
 * The app's text buttons, one look each:
 * - primary: the main action of a screen or card, pink gradient fill with white text;
 * - secondary: other actions, the same filled circle look as the round icon buttons
 *   (theme `control*`), text in the control colour;
 * - danger: destructive actions, like secondary with red text;
 * - plain: a text link (Later, Close), no fill.
 * Round icon-only buttons are `IconButton`.
 */
type ButtonKind = 'primary' | 'secondary' | 'danger' | 'plain';

export function Button({
  title,
  onPress,
  kind = 'primary',
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const filled = kind === 'secondary' || kind === 'danger';
  const fg = { primary: t.onPrimary, secondary: t.controlIcon, danger: t.danger, plain: t.accent }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        filled && { backgroundColor: t.control, borderColor: t.controlBorder, borderWidth: StyleSheet.hairlineWidth },
        kind === 'primary' && { overflow: 'hidden' },
        kind === 'plain' && { paddingHorizontal: 0, minHeight: TOUCH },
        { opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        style,
      ]}>
      {kind === 'primary' ? (
        <LinearGradient colors={t.primary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      ) : null}
      <Text style={{ color: fg, fontSize: 17, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

/**
 * The one round icon button: a filled circle with a hairline rim and an icon (theme `control*`:
 * accent on light, light on dark; as ☰ in the header), or the accent gradient for the main action. 44 pt in headers, 52 pt in
 * the input bar.
 */
export function IconButton({
  icon,
  glyph,
  label,
  onPress,
  size = TOUCH,
  iconSize,
}: {
  icon: IconName;
  glyph: string;
  label: string;
  onPress: () => void;
  size?: number;
  iconSize?: number;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: t.control, borderColor: t.controlBorder, opacity: pressed ? 0.7 : 1 },
      ]}>
      <Icon name={icon} glyph={glyph} color={t.controlIcon} size={iconSize ?? Math.round(size * 0.42)} />
    </Pressable>
  );
}

export function Field({ label, style, ...input }: TextInputProps & { label?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const barId = `done-${useId()}`;
  const bar = needsDoneBar(input.keyboardType);
  return (
    <View style={[{ gap: 4 }, style]}>
      {label ? <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={t.muted}
        // Return hides the keyboard of a one-line field; say so, unless the field does more.
        returnKeyType={input.multiline ? undefined : 'done'}
        inputAccessoryViewID={bar ? barId : undefined}
        {...input}
        style={[styles.input, { color: t.text, backgroundColor: t.card, borderColor: t.border }]}
      />
      {bar ? <DoneBar id={barId} /> : null}
    </View>
  );
}

/**
 * A dropdown: the chosen option in a field like `Field`, tap → the options open right under it
 * (over what follows), tap one → closed. Give its parent a zIndex above the next siblings.
 */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  style,
  accessibilityLabel,
}: {
  label?: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={[{ gap: 4, zIndex: open ? 10 : 0 }, style]}>
      {label ? <Text style={{ color: t.muted, fontSize: 13 }}>{label}</Text> : null}
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ text: current?.label }}
        accessibilityState={{ expanded: open }}
        style={[styles.input, styles.select, { backgroundColor: t.card, borderColor: open ? t.accent : t.border }]}>
        <Text style={{ color: t.text, fontSize: 17, flexShrink: 1 }} numberOfLines={1}>
          {current?.label ?? ''}
        </Text>
        <Text style={{ color: t.muted, fontSize: 13 }}>{open ? '▲' : '▼'}</Text>
      </Pressable>
      {open ? (
        <View style={[styles.selectList, { backgroundColor: t.card, borderColor: t.border }]} accessibilityRole="menu">
          {options.map((o) => (
            <Pressable
              key={o.value}
              onPress={() => {
                setOpen(false);
                onChange(o.value);
              }}
              accessibilityRole="menuitem"
              accessibilityState={{ selected: o.value === value }}
              style={({ pressed }) => [styles.selectItem, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={{ color: o.value === value ? t.accent : t.text, fontSize: 17, fontWeight: o.value === value ? '600' : '400' }}>
                {o.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T | null;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const t = useTheme();
  return (
    <View style={[styles.segmented, { backgroundColor: t.track }]}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(o.value)}
            hitSlop={{ top: 2, bottom: 2 }}
            style={[styles.segment, active && { backgroundColor: t.card }]}>
            <Text style={{ color: t.text, fontWeight: active ? '600' : '400', fontSize: 14 }} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ProgressBar({ value, max, color }: { value: number; max: number; color?: string }) {
  const t = useTheme();
  const share = max > 0 ? Math.min(1, value / max) : 0;
  const over = max > 0 && value > max;
  return (
    <View style={[styles.track, { backgroundColor: t.track }]}>
      <View style={{ width: `${share * 100}%`, height: '100%', borderRadius: 4, backgroundColor: over ? t.danger : (color ?? t.accent) }} />
    </View>
  );
}

export function Row({
  title,
  subtitle,
  right,
  onPress,
  onLongPress,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: t.text, fontSize: 16 }} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ color: t.muted, fontSize: 13 }} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Chip({ title, onPress, active }: { title: string; onPress: () => void; active?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      hitSlop={{ top: 6, bottom: 6 }}
      style={[styles.chip, { borderColor: active ? t.primary[0] : t.border, backgroundColor: active ? t.primary[0] : 'transparent' }]}>
      <Text style={{ color: active ? t.onPrimary : t.text, fontSize: 14 }}>{title}</Text>
    </Pressable>
  );
}

export function Separator() {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border }} />;
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12, paddingBottom: 48 },
  card: { borderRadius: 14, padding: 14, gap: 10 },
  title: { fontSize: 28, fontWeight: '700' },
  doneBar: { flexDirection: 'row', justifyContent: 'flex-end', borderTopWidth: StyleSheet.hairlineWidth },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  button: { minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  iconButton: { borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 17 },
  // The selected segment sits inside the track with a visible gap all round.
  segmented: { flexDirection: 'row', borderRadius: 14, padding: 6, gap: 6 },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: TOUCH },
  selectList: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    marginTop: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  selectItem: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: 12 },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: TOUCH - 8, borderRadius: 8 },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 44 },
  // 32 pt tall plus 6 pt of touch slop above and below: a 44 pt target without a bulky chip.
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, minHeight: 32, justifyContent: 'center' },
});
