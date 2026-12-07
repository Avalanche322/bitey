/**
 * Colour tokens. Pink accent; light and dark palettes. Which one applies follows the system,
 * or the user's choice in the menu (src/ui/theme-preference.ts sets Appearance for the app).
 * Soft, low-contrast neutrals; only the accent is strong. Accent text contrast is at least
 * 4.5:1 on both backgrounds.
 */
import { createContext, useContext } from 'react';
import { useColorScheme } from 'react-native';

// Light: muted, slightly warm greys instead of bright white, so the screen does not glare.
const light = {
  bg: '#EDE8EB',
  card: '#F8F5F7',
  text: '#2B2629',
  muted: '#6A6367', // 4.8:1 on the background
  border: '#DDD5DA',
  accent: '#C02762', // 4.7:1 on the background, 5.2:1 on cards
  accentSoft: '#F4DEE8',
  // Filled pink surfaces (primary buttons, my chat messages, the chosen day): a deeper gradient
  // than the accent, so white text on it is at least 4.5:1 everywhere.
  primary: ['#B8245E', '#D23A75'] as [string, string],
  onPrimary: '#FFFFFF',
  // The calorie ring: no text on it, so it keeps the bright accent.
  ring: ['#C02762', '#EE7099'] as [string, string],
  danger: '#C4433A',
  ok: '#3FA36B',
  warn: '#D9962B',
  track: '#E4DEE2',
  protein: '#4F8EF7', // blue
  fat: '#F2BE3C', // yellow
  carbs: '#3FBF7F', // green
  // The same hues dark enough for text (4.5:1 on white); bars keep the bright ones.
  proteinText: '#2F6BD0',
  fatText: '#8F6A00',
  carbsText: '#1B7F4C',
  // Screen background, top to bottom: a pink haze fading into a cool lilac.
  bgGradient: ['#F3DFE8', '#EDE8EB', '#E6E4EF'] as [string, string, string],
  // Round icon buttons (back, ☰, scanner, +): fill, rim and icon.
  control: '#F8F5F7',
  controlBorder: '#DDD5DA',
  controlIcon: '#C02762',
  // Cards: off-white with a faint warm tint towards the bottom right.
  cardGradient: ['#FAF7F9', '#F5EDF1'] as [string, string],
};

const dark: typeof light = {
  bg: '#161416',
  card: '#211E21',
  text: '#ECE7EA',
  muted: '#9A9498',
  border: '#2E2A2D',
  accent: '#FF6FA3', // 6.3:1 on the card colour
  accentSoft: '#3A2230',
  // The same fill as in the light theme: dark text on light pink was hard to read.
  primary: ['#B8245E', '#D23A75'],
  onPrimary: '#FFFFFF',
  ring: ['#FF6FA3', '#FF9DBD'],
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
  // Lighter than the header behind them and with light icons, like the text: pink on near-black
  // was hard to see.
  control: '#353035',
  controlBorder: '#4A4349',
  controlIcon: '#ECE7EA',
  cardGradient: ['#2A2329', '#1E1B20'],
};

export type Theme = typeof light;

export type Scheme = 'light' | 'dark';

/**
 * The scheme of the whole app, read once at the root (src/app/_layout.tsx) and passed down.
 * Components that read it themselves could disagree with the root: after the saved theme is
 * applied at start, cells mounted later in a list sometimes kept the other scheme (dark text
 * on the light theme, the week strip looked empty).
 */
export const SchemeContext = createContext<Scheme | null>(null);

export function useScheme(): Scheme {
  const root = useContext(SchemeContext);
  const own = useColorScheme();
  return root ?? (own === 'dark' ? 'dark' : 'light');
}

export function useTheme(): Theme {
  return useScheme() === 'dark' ? dark : light;
}

/** Minimum touch target (Apple HIG): every icon button is at least this big. */
export const TOUCH = 44;
