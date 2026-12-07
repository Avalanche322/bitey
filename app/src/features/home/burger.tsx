/**
 * The ☰ button of the main screen's header. Its three lines fold into ✕ while the side menu is
 * open and unfold back when it closes. A red dot marks a sync problem.
 */
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';

import { TOUCH, useTheme } from '@/shared/ui/theme';

const LINE = 18; // line length
const GAP = 6; // distance between lines

export function Burger({ open, problem, onPress, label }: { open: boolean; problem: boolean; onPress: () => void; label: string }) {
  const t = useTheme();
  const [progress] = useState(() => new Animated.Value(open ? 1 : 0));

  useEffect(() => {
    Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: 260,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [open, progress]);

  // Outer lines slide to the middle, then turn; the middle one fades out.
  const outer = (dir: 1 | -1) => ({
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-GAP * dir, 0] }) },
      { rotate: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: ['0deg', '0deg', `${45 * dir}deg`] }) },
    ],
  });
  const middle = {
    opacity: progress.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0], extrapolate: 'clamp' }),
    transform: [{ scaleX: progress.interpolate({ inputRange: [0, 0.4], outputRange: [1, 0.2], extrapolate: 'clamp' }) }],
  };

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      hitSlop={6}
      style={({ pressed }) => [styles.button, { backgroundColor: t.control, borderColor: t.controlBorder, opacity: pressed ? 0.7 : 1 }]}>
      <Animated.View style={[styles.line, { backgroundColor: t.controlIcon }, outer(1)]} />
      <Animated.View style={[styles.line, { backgroundColor: t.controlIcon }, middle]} />
      <Animated.View style={[styles.line, { backgroundColor: t.controlIcon }, outer(-1)]} />
      {problem && !open ? <View style={[styles.badge, { backgroundColor: t.danger, borderColor: t.bg }]} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: TOUCH,
    height: TOUCH,
    borderRadius: TOUCH / 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // All three lines sit in the centre; the transforms above spread them into ☰.
  line: { position: 'absolute', width: LINE, height: 2, borderRadius: 1 },
  badge: { position: 'absolute', top: 2, right: 2, width: 10, height: 10, borderRadius: 5, borderWidth: 1.5 },
});
