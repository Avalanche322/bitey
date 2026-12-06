/**
 * Pinned to the bottom of the main screen: type what you ate here. With the field empty the
 * round button on the right is «+»: it opens the add menu (AddMenu: say it, or add by hand)
 * and turns into ✕ while that is open. While recording, ✕ on the left throws the recording
 * away and ✓ sends it to be turned into text you can check.
 * It rides up with the keyboard. While the add chat is open the bar
 * becomes the chat's own footer: no background or edge of its own, inside the panel.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState, type Ref } from 'react';
import { Animated, Easing, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/shared/ui/icon';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

export const INPUT_BAR_HEIGHT = 76;

/** Space under the field: above the keyboard, or above the home indicator. */
export const inputBarBottom = (keyboard: number, embedded: boolean, safeBottom: number) =>
  keyboard ? (embedded ? 20 : 10) : Math.max(safeBottom, 12) + (embedded ? 4 : 0);

/** Height of the on-screen keyboard, 0 when hidden. */
export function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

const LINE = 22;
const PAD = 14;
const MAX_LINES = 6;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function InputBar({
  value,
  onChangeText,
  onSend,
  onFocus,
  onMenu,
  menuOpen,
  voice,
  keyboard,
  embedded,
  inputRef,
  onHeight,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onFocus: () => void;
  /** Tap on «+» with the field empty: open or close the add menu. */
  onMenu: () => void;
  menuOpen: boolean;
  /** Recording state and its controls; `active` while preparing or recording. */
  voice: { active: boolean; recording: boolean; seconds: number; max: number; done: () => void; cancel: () => void };
  keyboard: number;
  embedded: boolean;
  inputRef?: Ref<TextInputInstance>;
  /** The bar's height as it grows with the text, so the chat keeps its last message above it. */
  onHeight?: (height: number) => void;
}) {
  const t = useTheme();
  const s = useStrings();
  const insets = useSafeAreaInsets();
  const typed = value.trim().length > 0;
  const [lines, setLines] = useState(1);
  const shown = Math.min(Math.max(lines, 1), MAX_LINES);
  // «+» turns into ✕ while the add menu is open.
  const [turn] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(turn, {
      toValue: menuOpen ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [menuOpen, turn]);
  const idle = !voice.active && !typed;
  return (
    <View
      onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}
      style={[
        styles.bar,
        {
          bottom: keyboard,
          backgroundColor: embedded ? 'transparent' : t.bgGradient[2],
          borderTopColor: embedded ? 'transparent' : t.border,
          paddingHorizontal: embedded ? 20 : 16,
          paddingBottom: inputBarBottom(keyboard, embedded, insets.bottom),
        },
      ]}>
      {voice.active ? (
        <Pressable
          onPress={voice.cancel}
          accessibilityRole="button"
          accessibilityLabel={s.input.cancelRecording}
          style={({ pressed }) => [styles.round, { backgroundColor: t.track, borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="xmark" glyph="✕" color={t.text} size={20} />
        </Pressable>
      ) : (
        <Pressable
          onPress={() => router.push('/scanner')}
          accessibilityRole="button"
          accessibilityLabel={s.common.scanBarcode}
          style={({ pressed }) => [styles.round, { backgroundColor: t.track, borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="barcode.viewfinder" glyph="▦" color={t.text} size={22} />
        </Pressable>
      )}
      <View style={[styles.field, { backgroundColor: t.card, borderColor: voice.recording ? t.danger : t.border }]}>
        {voice.active ? (
          <View style={styles.recording} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: voice.recording ? t.danger : t.muted }]} />
            <Text style={{ flex: 1, color: t.text, fontSize: 17 }} numberOfLines={1}>
              {voice.recording ? s.input.listening : s.input.micStarting}
            </Text>
            <Text style={{ color: t.muted, fontSize: 15, fontVariant: ['tabular-nums'] }}>
              {`${clock(voice.seconds)} / ${clock(voice.max)}`}
            </Text>
          </View>
        ) : (
          <View style={styles.carrot}>
            <Icon name="carrot" glyph="🥕" color={t.accent} size={20} />
          </View>
        )}
        {/* Stays mounted while recording: a new field would reset the keyboard language. */}
        <View style={[styles.inputBox, { display: voice.active ? 'none' : 'flex' }]}>
          {/* An invisible copy of the text measures how many lines it takes. iOS doesn't resize a
              multiline field when its text is set from code (voice) or cleared after sending. */}
          <View style={styles.mirror} pointerEvents="none">
            <Text
              style={styles.input}
              onLayout={(e) => setLines(Math.round((e.nativeEvent.layout.height - PAD * 2) / LINE))}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants">
              {`${value || ' '}`}
            </Text>
          </View>
          <TextInput
            ref={inputRef}
            value={value}
            onChangeText={onChangeText}
            onFocus={onFocus}
            onSubmitEditing={onSend}
            submitBehavior="submit"
            returnKeyType="send"
            multiline
            scrollEnabled={shown < lines}
            placeholder={s.input.placeholder}
            placeholderTextColor={t.muted}
            autoCorrect={false}
            accessibilityLabel={s.input.a11y}
            style={[styles.input, { color: t.text, height: shown * LINE + PAD * 2 }]}
          />
        </View>
      </View>
      <Pressable
        onPress={voice.active ? voice.done : typed ? onSend : onMenu}
        accessibilityRole="button"
        accessibilityLabel={voice.active ? s.input.done : typed ? s.input.send : s.input.addMenu}
        accessibilityState={idle ? { expanded: menuOpen } : undefined}
        style={({ pressed }) => [styles.round, styles.mic, { opacity: pressed ? 0.8 : 1 }]}>
        <LinearGradient
          colors={voice.active ? [t.danger, t.danger] : [t.accent, t.accentEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {idle ? (
          <Animated.View style={{ transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '45deg'] }) }] }}>
            <Icon name="plus" glyph="+" color={t.accentText} size={24} />
          </Animated.View>
        ) : (
          <Icon
            name={voice.active ? 'checkmark' : 'arrow.up'}
            glyph={voice.active ? '✓' : '↑'}
            color={t.accentText}
            size={22}
          />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  field: {
    flex: 1,
    minHeight: 52,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  inputBox: { flex: 1 },
  // Grows with the text up to MAX_LINES, then scrolls; the bar grows upwards.
  input: { fontSize: 17, lineHeight: LINE, paddingTop: PAD, paddingBottom: PAD, paddingHorizontal: 0 },
  // Same font and width as the field, a little narrower for iOS's inner text padding.
  mirror: { position: 'absolute', left: 0, right: 10, opacity: 0 },
  carrot: { height: 50, justifyContent: 'center' },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  mic: { borderWidth: 0, overflow: 'hidden' },
  recording: { flex: 1, height: 50, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
