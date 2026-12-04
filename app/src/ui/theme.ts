import { useColorScheme } from 'react-native';

const light = {
  bg: '#F2F2F7',
  card: '#FFFFFF',
  text: '#1C1C1E',
  muted: '#6E6E73',
  border: '#D1D1D6',
  accent: '#0A84FF',
  accentText: '#FFFFFF',
  danger: '#FF3B30',
  ok: '#34C759',
  warn: '#FF9500',
  track: '#E5E5EA',
  protein: '#5E5CE6',
  fat: '#FF9F0A',
  carbs: '#30B0C7',
};

const dark: typeof light = {
  bg: '#000000',
  card: '#1C1C1E',
  text: '#F2F2F7',
  muted: '#98989F',
  border: '#38383A',
  accent: '#0A84FF',
  accentText: '#FFFFFF',
  danger: '#FF453A',
  ok: '#30D158',
  warn: '#FF9F0A',
  track: '#2C2C2E',
  protein: '#7D7AFF',
  fat: '#FFB340',
  carbs: '#5AC8DC',
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}
