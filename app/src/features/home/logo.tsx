import { LinearGradient } from 'expo-linear-gradient';

import { Icon } from '@/ui/icon';
import { useTheme } from '@/ui/theme';

/** The app mark: a pink circle with a leaf. */
export function Logo({ size = 38 }: { size?: number }) {
  const t = useTheme();
  return (
    <LinearGradient
      colors={[t.accent, t.accentEnd]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Калорії"
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name="leaf" glyph="❦" color={t.accentText} size={size * 0.5} />
    </LinearGradient>
  );
}
