import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme, TextStyle } from 'react-native';
import { useAppStore } from '../store';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface Palette {
  bg: string;
  card: string;
  surface: string;
  border: string;
  controlBorder: string;
  textBody: string;
  primaryPressed: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  primary: string;
  primarySoft: string;
  onPrimary: string;
  income: string;
  incomeSoft: string;
  expense: string;
  expenseSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  overlay: string;
  tabBar: string;
  header: string;
}

// Soft Float 1.17.1 native mobile branch. Status backgrounds use neutral subtle.
export const light: Palette = {
  bg: '#F3F4F6',
  card: '#FCFCFD',
  surface: '#F8F9FB',
  border: '#D9DDE4',
  controlBorder: '#737A85',
  text: '#20242A',
  textBody: '#505762',
  textSecondary: '#505762',
  textTertiary: '#646B75',
  primary: '#3B5CCC',
  primaryPressed: '#293F96',
  primarySoft: '#E7EAF8',
  onPrimary: '#FFFFFF',
  income: '#276A49',
  incomeSoft: '#F8F9FB',
  expense: '#44546A',
  expenseSoft: '#F8F9FB',
  warning: '#8A651E',
  warningSoft: '#F8F9FB',
  danger: '#B64545',
  dangerSoft: '#F8F9FB',
  overlay: 'rgba(32,36,42,0.32)',
  tabBar: '#FCFCFD',
  header: '#FCFCFD',
};
export const dark: Palette = {
  bg: '#12151A',
  card: '#1A1E25',
  surface: '#212630',
  border: '#333B47',
  controlBorder: '#636F81',
  text: '#F2F5FA',
  textBody: '#DCE2EC',
  textSecondary: '#DCE2EC',
  textTertiary: '#A3ACBB',
  primary: '#7FA6FF',
  primaryPressed: '#6B93F0',
  primarySoft: '#232B45',
  onPrimary: '#10141B',
  income: '#63D69B',
  incomeSoft: '#212630',
  expense: '#B4C3D8',
  expenseSoft: '#212630',
  warning: '#E0B45C',
  warningSoft: '#212630',
  danger: '#FF9E93',
  dangerSoft: '#212630',
  overlay: 'rgba(0,0,0,0.6)',
  tabBar: '#1A1E25',
  header: '#1A1E25',
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 22, full: 999 } as const;
// Compatibility sizes inherit mobile roles; amounts retain a larger display role.
export const fontSize = { xs: 12, sm: 13, md: 14, lg: 15, xl: 17, xxl: 19, display: 32 } as const;
export const fontWeight = {
  normal: '400' as const,
  medium: '400' as const,
  semibold: '600' as const,
  bold: '600' as const,
};
// RN lineHeight is dp: font size times the token ratio. Text scales both with the system.
export const typography = {
  body: { fontSize: 14, fontWeight: '400', lineHeight: 14 * 1.6 },
  pageTitle: { fontSize: 19, fontWeight: '600', lineHeight: 19 * 1.35 },
  sectionTitle: { fontSize: 15, fontWeight: '600', lineHeight: 15 * 1.4 },
  itemTitle: { fontSize: 14, fontWeight: '400', lineHeight: 14 * 1.5 },
  caption: { fontSize: 12, fontWeight: '400', lineHeight: 12 * 1.45 },
  label: { fontSize: 13, fontWeight: '400', lineHeight: 13 * 1.5 },
  button: { fontSize: 14, fontWeight: '600', lineHeight: 14 * 1.45 },
  buttonSecondary: { fontSize: 13, fontWeight: '400', lineHeight: 13 * 1.5 },
  navigation: { fontSize: 12, fontWeight: '400', lineHeight: 12 * 1.35 },
  sheetHeading: { fontSize: 19, fontWeight: '600', lineHeight: 19 * 1.35 },
} satisfies Record<string, TextStyle>;

// Native approximation of content / overlay elevations, without web inset shadows.
export const shadow = {
  card: {
    shadowColor: '#20242A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.045,
    shadowRadius: 8,
    elevation: 1,
  },
  floating: {
    shadowColor: '#20242A',
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 5,
  },
} as const;

interface ThemeContextValue {
  mode: ThemeMode;
  isDark: boolean;
  c: Palette;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  isDark: false,
  c: light,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const settingsTheme = useAppStore((s) => s.settings?.theme) as ThemeMode | undefined;
  const systemScheme = useColorScheme();
  const mode: ThemeMode = settingsTheme ?? 'system';
  const isDark = mode === 'dark' || (mode === 'system' && systemScheme === 'dark');
  const value = useMemo(() => ({ mode, isDark, c: isDark ? dark : light }), [mode, isDark]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
