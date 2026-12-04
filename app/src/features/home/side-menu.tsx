/**
 * The ☰ side menu: slides in from the right over a dimmed screen. Holds the theme and every
 * section other than the main screen (new sections are added here, not as tabs).
 */
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/provider';
import { Icon, type IconName } from '@/ui/icon';
import { TOUCH, useTheme } from '@/ui/theme';
import { THEME_LABEL, useThemePreference, type ThemePreference } from '@/ui/theme-preference';

import { Logo } from './logo';
import { useSyncProblem } from './menu-state';

const THEMES: { value: ThemePreference; icon: IconName; glyph: string }[] = [
  { value: 'light', icon: 'sun.max', glyph: '☀' },
  { value: 'dark', icon: 'moon', glyph: '☾' },
  { value: 'system', icon: 'circle.lefthalf.filled', glyph: '◐' },
];

function Item({ icon, glyph, label, onPress, right, color }: { icon: IconName; glyph: string; label: string; onPress: () => void; right?: React.ReactNode; color?: string }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.item, { backgroundColor: pressed ? t.track : 'transparent' }]}>
      <Icon name={icon} glyph={glyph} color={color ?? t.muted} size={20} />
      <Text style={{ flex: 1, color: color ?? t.text, fontSize: 17 }} numberOfLines={2}>
        {label}
      </Text>
      {right}
    </Pressable>
  );
}

export function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panel = Math.min(320, width * 0.82);
  const [theme, chooseTheme] = useThemePreference();
  const { account } = useAuth();
  const problem = useSyncProblem();
  const [progress] = useState(() => new Animated.Value(0));
  const [visible, setVisible] = useState(open);

  if (open && !visible) setVisible(true);

  useEffect(() => {
    if (!visible) return;
    Animated.timing(progress, {
      toValue: open ? 1 : 0,
      duration: open ? 260 : 200,
      easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !open) setVisible(false);
    });
  }, [open, visible, progress]);

  const go = (href: Href) => {
    onClose();
    router.push(href);
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Закрити меню" />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.panel,
          {
            width: panel,
            backgroundColor: t.bg,
            paddingTop: insets.top + 8,
            paddingBottom: insets.bottom + 12,
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [panel, 0] }) }],
          },
        ]}>
        <View style={styles.head}>
          <Logo size={44} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>Калорії</Text>
            {account ? <Text style={{ color: t.muted, fontSize: 14 }}>{account.username}</Text> : null}
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Закрити меню" style={styles.close}>
            <Icon name="xmark" glyph="✕" color={t.muted} size={18} />
          </Pressable>
        </View>

        {problem ? <Item icon="exclamationmark.triangle" glyph="⚠" label={problem} color={t.danger} onPress={() => go('/settings')} /> : null}

        <Item icon="fork.knife" glyph="◍" label="Мої продукти й страви" onPress={() => go('/mine')} />
        <Item icon="gearshape" glyph="⚙" label="Налаштування" onPress={() => go('/settings')} />

        <Text style={[styles.section, { color: t.muted }]}>Тема</Text>
        {THEMES.map((o) => (
          <Item
            key={o.value}
            icon={o.icon}
            glyph={o.glyph}
            label={THEME_LABEL[o.value]}
            onPress={() => chooseTheme(o.value)}
            right={theme === o.value ? <Icon name="checkmark" glyph="✓" color={t.accent} size={17} /> : null}
          />
        ))}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.35)' },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    paddingHorizontal: 12,
    gap: 2,
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingBottom: 16 },
  close: { width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingHorizontal: 12, borderRadius: 12 },
  section: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', paddingHorizontal: 12, marginTop: 20, marginBottom: 4 },
});
