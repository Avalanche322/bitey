/**
 * The app icon on the home screen: the usual one or the New Year one. iOS itself tells the
 * user the icon changed; the choice lives in the system, so nothing is stored here.
 */
import { getAppIconName, setAlternateAppIcon, supportsAlternateIcons } from 'expo-alternate-app-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SectionHeader } from '@/shared/ui/kit';
import { useTheme } from '@/shared/ui/theme';
import { useStrings } from '@/shared/i18n';

type IconName = 'NewYear' | null;

const ICONS: { name: IconName; key: 'default' | 'newYear'; image: number }[] = [
  { name: null, key: 'default', image: require('../../../assets/images/icon.png') },
  { name: 'NewYear', key: 'newYear', image: require('../../../assets/images/icon-newyear.png') },
];

export function IconPicker() {
  const t = useTheme();
  const s = useStrings().settings;
  const [current, setCurrent] = useState<IconName>(() => (supportsAlternateIcons ? (getAppIconName() as IconName) : null));
  if (!supportsAlternateIcons) return null;

  const choose = async (name: IconName) => {
    if (name === current) return;
    try {
      await setAlternateAppIcon(name);
      setCurrent(name);
    } catch {
      setCurrent(getAppIconName() as IconName);
    }
  };

  return (
    <>
      <SectionHeader>{s.icon}</SectionHeader>
      <View style={styles.row} accessibilityRole="radiogroup">
        {ICONS.map((icon) => {
          const active = icon.name === current;
          return (
            <Pressable
              key={icon.key}
              onPress={() => void choose(icon.name)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={s.icons[icon.key]}
              style={({ pressed }) => [
                styles.tile,
                { backgroundColor: t.card, borderColor: active ? t.accent : t.border, opacity: pressed ? 0.8 : 1 },
              ]}>
              <Image source={icon.image} style={styles.image} />
              <Text style={{ color: t.text, fontWeight: active ? '600' : '400', fontSize: 14 }}>{s.icons[icon.key]}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  tile: { flex: 1, alignItems: 'center', gap: 8, paddingVertical: 14, borderRadius: 20, borderWidth: 2 },
  // iOS rounds app icons at about 22% of their size.
  image: { width: 64, height: 64, borderRadius: 14 },
});
