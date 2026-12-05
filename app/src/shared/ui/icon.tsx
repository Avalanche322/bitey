/** SF Symbols on iOS; a plain glyph elsewhere (web preview), so icons never disappear. */
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Text } from 'react-native';

export type IconName = Extract<SymbolViewProps['name'], string>;

export function Icon({ name, glyph, size = 22, color }: { name: IconName; glyph: string; size?: number; color: string }) {
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color}
      weight="medium"
      fallback={<Text style={{ color, fontSize: size, lineHeight: size * 1.15 }}>{glyph}</Text>}
    />
  );
}
