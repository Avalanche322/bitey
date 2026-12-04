/**
 * Colour tokens. Pink accent; light and dark palettes. Which one applies follows the system,
 * or the user's choice in the menu (src/ui/theme-preference.ts sets Appearance for the app).
 * Soft, low-contrast neutrals; only the accent is strong. Accent text contrast is at least
 * 4.5:1 on both backgrounds.
 */
import { useColorScheme } from 'react-native';

const light = {
  bg: '#F6F3F5',
  card: '#FFFFFF',
  text: '#2B2629',
  muted: '#736C70', // 4.5:1 on the background
  border: '#ECE6E9',
  accent: '#CC2D69', // 5.1:1 on white
  accentEnd: '#F2789F', // gradient partner of accent
  accentSoft: '#FBEAF1',
  accentText: '#FFFFFF',
  danger: '#D14B3F',
  ok: '#3FA36B',
  warn: '#D9962B',
  track: '#F1ECEF',
  protein: '#4F8EF7', // blue
  fat: '#F2BE3C', // yellow
  carbs: '#3FBF7F', // green
  // The same hues dark enough for text (4.5:1 on white); bars keep the bright ones.
  proteinText: '#2F6BD0',
  fatText: '#8F6A00',
  carbsText: '#1B7F4C',
  // Screen background, top to bottom: a pink haze fading into a cool lilac.
  bgGradient: ['#FCE9F1', '#F6F3F5', '#EFEEF8'] as [string, string, string],
  // Cards: white with a faint warm tint towards the bottom right.
  cardGradient: ['#FFFFFF', '#FDF4F8'] as [string, string],
};

const dark: typeof light = {
  bg: '#161416',
  card: '#211E21',
  text: '#ECE7EA',
  muted: '#9A9498',
  border: '#2E2A2D',
  accent: '#FF6FA3', // 6.3:1 on the card colour
  accentEnd: '#FF9DBD',
  accentSoft: '#3A2230',
  accentText: '#1A0610',
  danger: '#F07A6E',
  ok: '#5CC98A',
  warn: '#E8B158',
  track: '#2D292C',
  protein: '#6EA4FF',
  fat: '#F5CB5C',
  carbs: '#5ED49A',
  proteinText: '#7FAFFF',
  fatText: '#F5CB5C',
  carbsText: '#6ADBA3',
  bgGradient: ['#2B1622', '#161416', '#13121A'],
  cardGradient: ['#2A2329', '#1E1B20'],
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

/** Minimum touch target (Apple HIG): every icon button is at least this big. */
export const TOUCH = 44;
