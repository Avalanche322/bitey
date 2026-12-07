/**
 * The ☰ side menu: slides in from the right over the blurred screen but under the header, whose
 * ☰ turns into ✕ and stays where it was; the panel fades into the header at the top. Holds the
 * theme and every section other than the main screen (new sections are added here, not as tabs).
 */
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/features/auth/provider';
import { Icon, type IconName } from '@/shared/ui/icon';
import { useScheme, useTheme } from '@/shared/ui/theme';
import { useThemePreference, type ThemePreference } from '@/shared/ui/theme-preference';
import { LANG_NAME, useStrings, type Lang } from '@/shared/i18n';
import { useLanguagePreference } from '@/shared/i18n/language';

import { useSyncProblem } from './menu-state';

/** Height of the main screen's header (status bar + navigation bar). */
export const headerHeight = (top: number) => top + 48;

const THEMES: { value: ThemePreference; icon: IconName; glyph: string }[] = [
  { value: 'light', icon: 'sun.max', glyph: '☀' },
  { value: 'dark', icon: 'moon', glyph: '☾' },
  { value: 'system', icon: 'circle.lefthalf.filled', glyph: '◐' },
];

const LANGS: Lang[] = ['uk', 'en'];

/** A row of the menu; the chosen theme or language is a rounded accent pill, like a selected segment. */
function Item({
  icon,
  glyph,
  label,
  onPress,
  color,
  selected,
}: {
  icon: IconName;
  glyph: string;
  label: string;
  onPress: () => void;
  color?: string;
  selected?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [
        styles.item,
        { backgroundColor: selected ? t.accentSoft : pressed ? t.track : 'transparent' },
      ]}>
      <Icon name={icon} glyph={glyph} color={color ?? (selected ? t.accent : t.muted)} size={17} />
      <Text style={{ flex: 1, color: color ?? t.text, fontSize: 15, fontWeight: selected ? '600' : '400' }} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export function SideMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStrings();
  const [lang, chooseLang] = useLanguagePreference();
  const scheme = useScheme();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const header = headerHeight(insets.top);
  const panel = Math.min(272, width * 0.7); // 15% narrower than the first 320 pt / 82%
  const [theme, chooseTheme] = useThemePreference();
  const { account, status } = useAuth();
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

  if (!visible) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={open ? 'box-none' : 'none'}>
      {/* The screen behind blurs in as the panel slides out. */}
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        <BlurView intensity={28} tint={scheme === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.dim]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={s.common.closeMenu} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.panel,
          {
            width: panel,
            paddingTop: header + 12,
            paddingBottom: insets.bottom + 12,
            transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [panel, 0] }) }],
          },
        ]}>
        {/* Clear behind the header, solid below it: the panel grows out of the header. */}
        <LinearGradient
          colors={[`${t.bg}00`, `${t.bg}F2`, t.bg]}
          locations={[0, Math.min(0.9, header / height), Math.min(0.95, (header + 40) / height)]}
          style={[StyleSheet.absoluteFill, styles.panelBg]}
          pointerEvents="none"
        />
        {account || status === 'local' ? (
          <Text style={[styles.account, { color: t.muted }]}>{account?.username ?? s.home.withoutServer}</Text>
        ) : null}

        {problem ? <Item icon="exclamationmark.triangle" glyph="⚠" label={problem} color={t.danger} onPress={() => go('/settings')} /> : null}

        <Item icon="fork.knife" glyph="◍" label={s.titles.foods} onPress={() => go('/mine')} />
        <Item icon="gearshape" glyph="⚙" label={s.titles.settings} onPress={() => go('/settings')} />

        <Text style={[styles.section, { color: t.muted }]}>{s.home.theme}</Text>
        {THEMES.map((o) => (
          <Item
            key={o.value}
            icon={o.icon}
            glyph={o.glyph}
            label={s.theme[o.value]}
            onPress={() => chooseTheme(o.value)}
            selected={theme === o.value}
          />
        ))}

        <Text style={[styles.section, { color: t.muted }]}>{s.home.language}</Text>
        {LANGS.map((value) => (
          <Item
            key={value}
            icon="globe"
            glyph="◎"
            label={LANG_NAME[value]}
            onPress={() => chooseLang(value)}
            selected={lang === value}
          />
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: 'rgba(0,0,0,0.18)' },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    paddingHorizontal: 12,
    gap: 2,
  },
  panelBg: { borderBottomLeftRadius: 24 },
  account: { fontSize: 13, fontWeight: '600', paddingHorizontal: 12, paddingBottom: 8 },
  // 15% smaller than before: 42 pt rows, 2 pt apart.
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 42, paddingHorizontal: 12, borderRadius: 21 },
  section: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', paddingHorizontal: 12, marginTop: 20, marginBottom: 4 },
});
