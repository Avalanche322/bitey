/**
 * Pinned to the bottom of the main screen: "Що ви з'їли?" opens the add sheet; the mic opens
 * the same sheet after speaking (voice arrives with the development build, Phase 4в step 5).
 */
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/ui/icon';
import { useTheme } from '@/ui/theme';

export const INPUT_BAR_HEIGHT = 76;

export function InputBar({ onText, onVoice }: { onText: () => void; onVoice: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: t.bg, borderTopColor: t.border, paddingBottom: Math.max(insets.bottom, 12) },
      ]}>
      <Pressable
        onPress={onText}
        accessibilityRole="search"
        accessibilityLabel="Що ви з'їли? Пошук або опис їжі"
        style={({ pressed }) => [styles.field, { backgroundColor: t.card, borderColor: t.border, opacity: pressed ? 0.7 : 1 }]}>
        <Icon name="magnifyingglass" glyph="⌕" color={t.muted} size={18} />
        <Text style={{ color: t.muted, fontSize: 17 }} numberOfLines={1}>
          Що ви з&apos;їли?
        </Text>
      </Pressable>
      <Pressable
        onPress={onVoice}
        accessibilityRole="button"
        accessibilityLabel="Сказати голосом"
        style={({ pressed }) => [styles.mic, { opacity: pressed ? 0.8 : 1 }]}>
        <LinearGradient colors={[t.accent, t.accentEnd]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Icon name="mic" glyph="🎙" color={t.accentText} size={22} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
    paddingHorizontal: 16,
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
  mic: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
