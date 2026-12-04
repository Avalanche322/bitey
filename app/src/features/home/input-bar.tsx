/**
 * Pinned to the bottom of the main screen: type what you ate here, or hold the mic and say it.
 * It rides up with the keyboard. While the add chat is open the bar
 * becomes the chat's own footer: no background or edge of its own, inside the panel.
 */
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useState, type Ref } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/ui/icon';
import { useTheme } from '@/ui/theme';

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

export function InputBar({
  value,
  onChangeText,
  onSend,
  onFocus,
  onVoiceStart,
  onVoiceEnd,
  recording,
  keyboard,
  embedded,
  inputRef,
}: {
  value: string;
  onChangeText: (text: string) => void;
  onSend: () => void;
  onFocus: () => void;
  /** Hold-to-talk: the mic button is pressed / released. */
  onVoiceStart: () => void;
  onVoiceEnd: () => void;
  recording: boolean;
  keyboard: number;
  embedded: boolean;
  inputRef?: Ref<TextInputInstance>;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const typed = value.trim().length > 0;
  return (
    <View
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
      <Pressable
        onPress={() => router.push('/scanner')}
        accessibilityRole="button"
        accessibilityLabel="Сканувати штрихкод"
        style={({ pressed }) => [styles.round, { backgroundColor: t.track, borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
        <Icon name="barcode.viewfinder" glyph="▦" color={t.text} size={22} />
      </Pressable>
      <View style={[styles.field, { backgroundColor: t.card, borderColor: t.border }]}>
        <Icon name="carrot" glyph="🥕" color={t.accent} size={20} />
        <TextInput
          ref={inputRef}
          value={value}
          onChangeText={onChangeText}
          onFocus={onFocus}
          onSubmitEditing={onSend}
          submitBehavior="submit"
          returnKeyType="send"
          editable={!recording}
          placeholder={recording ? 'Говоріть… відпустіть, щоб надіслати' : "Що ви з'їли?"}
          placeholderTextColor={t.muted}
          autoCorrect={false}
          accessibilityLabel="Що ви з'їли"
          style={{ flex: 1, color: t.text, fontSize: 17, paddingVertical: 12 }}
        />
      </View>
      <Pressable
        onPress={typed ? onSend : undefined}
        onPressIn={typed ? undefined : onVoiceStart}
        onPressOut={typed ? undefined : onVoiceEnd}
        accessibilityRole="button"
        accessibilityLabel={typed ? 'Надіслати' : 'Утримуйте й говоріть'}
        accessibilityState={{ busy: recording }}
        style={({ pressed }) => [
          styles.round,
          styles.mic,
          { opacity: pressed && !recording ? 0.8 : 1, transform: [{ scale: recording ? 1.15 : 1 }] },
        ]}>
        <LinearGradient
          colors={recording ? [t.danger, t.danger] : [t.accent, t.accentEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Icon name={typed ? 'arrow.up' : recording ? 'waveform' : 'mic'} glyph={typed ? '↑' : '🎙'} color={t.accentText} size={22} />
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
    alignItems: 'center',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  field: {
    flex: 1,
    height: 52,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  round: { width: 52, height: 52, borderRadius: 26, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  mic: { borderWidth: 0, overflow: 'hidden' },
});
