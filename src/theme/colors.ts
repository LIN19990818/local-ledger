import {
  light,
  dark,
  spacing,
  radius,
  fontSize as mobileFontSize,
  fontWeight,
  shadow,
} from './index';
export { spacing, fontWeight };
export const colors = {
  primary: light.primary,
  primaryLight: dark.primary,
  primaryDark: light.primaryPressed,
  success: light.income,
  successLight: dark.income,
  danger: light.danger,
  dangerLight: dark.danger,
  warning: light.warning,
  warningLight: dark.warning,
  background: { light: light.bg, dark: dark.bg },
  surface: { light: light.surface, dark: dark.surface },
  card: { light: light.card, dark: dark.card },
  text: {
    primary: { light: light.text, dark: dark.text },
    secondary: { light: light.textSecondary, dark: dark.textSecondary },
    tertiary: { light: light.textTertiary, dark: dark.textTertiary },
    disabled: { light: light.textTertiary, dark: dark.textTertiary },
  },
  border: { light: light.border, dark: dark.border },
  white: light.onPrimary,
};
export const borderRadius = radius;
export const fontSize = { ...mobileFontSize, xxxl: mobileFontSize.display };
export const shadows = { sm: shadow.card, md: shadow.card, lg: shadow.floating };
export const animation = {
  duration: { fast: 110, normal: 180, slow: 240 },
  easing: {
    ease: 'ease' as const,
    easeIn: 'ease-in' as const,
    easeOut: 'ease-out' as const,
    easeInOut: 'ease-in-out' as const,
  },
};
