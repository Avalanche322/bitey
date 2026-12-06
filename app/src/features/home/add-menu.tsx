/**
 * The round button at the right of the input bar, while the field is empty, opens this menu:
 * «Надиктувати» (record what you ate) or «Додати вручну» (the add screen: pick a product or
 * dish and type the amount, for the meal of this time of day). The choices rise out of the
 * button one after the other; a tap anywhere else closes the menu.
 */
import { BlurView } from 'expo-blur';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Icon, type IconName } from '@/shared/ui/icon';
import { TOUCH, useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

interface Choice {
  icon: IconName;
  glyph: string;
  label: string;
  run: () => void;
}

export function AddMenu({
  open,
  bottom,
  right,
  onClose,
  onVoice,
  onManual,
}: {
  open: boolean;
  /** From the screen's bottom edge to just above the round button. */
  bottom: number;
  right: number;
  onClose: () => void;
  /** No voice choice without it (no server to recognise speech). */
  onVoice?: () => void;
  onManual: () => void;
}) {
  const t = useTheme();
  const s = useStrings();
  const scheme = useColorScheme();
  const [progress] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);

  useEffect(() => {
    const anim = open
      ? Animated.spring(progress, { toValue: 1, damping: 16, stiffness: 240, mass: 0.8, useNativeDriver: true })
      : Animated.timing(progress, { toValue: 0, duration: 140, easing: Easing.in(Easing.cubic), useNativeDriver: true });
    anim.start(({ finished }) => {
      if (finished && !open) setShown(false);
    });
  }, [open, progress]);

  if (!shown) return null;

  // Closest to the button first: it appears first and sits lowest.
  const choices: Choice[] = [
    ...(onVoice ? [{ icon: 'mic', glyph: '🎙', label: s.home.voice, run: onVoice } as Choice] : []),
    { icon: 'square.and.pencil', glyph: '✎', label: s.home.manual, run: onManual },
  ];
  const appear = (k: number) => {
    const from = k * 0.25;
    const range = [from, Math.min(1, from + 0.75)];
    return {
      opacity: progress.interpolate({ inputRange: range, outputRange: [0, 1], extrapolate: 'clamp' }),
      transform: [
        { translateY: progress.interpolate({ inputRange: range, outputRange: [24 + k * 12, 0], extrapolate: 'clamp' }) },
        { scale: progress.interpolate({ inputRange: range, outputRange: [0.7, 1], extrapolate: 'clamp' }) },
      ],
    };
  };

  return (
    <>
      {/* The whole screen blurs behind the menu, as behind the side menu, so the choices stand out. */}
      <Animated.View
        style={[StyleSheet.absoluteFill, { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}
        pointerEvents={open ? 'auto' : 'none'}>
        <BlurView intensity={28} tint={scheme === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.dim]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={s.common.closeMenu} />
      </Animated.View>
      <View style={[styles.list, { bottom, right }]} pointerEvents={open ? 'box-none' : 'none'} accessibilityRole="menu">
        {[...choices].reverse().map((c) => {
          const k = choices.indexOf(c);
          return (
            <Animated.View key={c.label} style={appear(k)}>
              <Pressable
                onPress={() => {
                  onClose();
                  c.run();
                }}
                accessibilityRole="menuitem"
                accessibilityLabel={c.label}
                style={({ pressed }) => [
                  styles.item,
                  { backgroundColor: t.card, borderColor: t.border, opacity: pressed ? 0.75 : 1 },
                ]}>
                <Text style={{ color: t.text, fontSize: 16, fontWeight: '600' }}>{c.label}</Text>
                <View style={[styles.icon, { backgroundColor: t.track }]}>
                  <Icon name={c.icon} glyph={c.glyph} color={t.accent} size={18} />
                </View>
              </Pressable>
            </Animated.View>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  list: { position: 'absolute', alignItems: 'flex-end', gap: 10 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: TOUCH + 8,
    paddingLeft: 18,
    paddingRight: 6,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  dim: { backgroundColor: 'rgba(0,0,0,0.18)' },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
