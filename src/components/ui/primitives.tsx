import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ViewStyle,
  TextStyle,
  TextInputProps,
  TouchableOpacityProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useTheme,
  spacing,
  radius,
  fontSize,
  fontWeight,
  shadow,
  Palette,
  typography,
} from '../../theme';

// ---------- Card ----------
export const Card: React.FC<{
  children: React.ReactNode;
  style?: ViewStyle | (ViewStyle | undefined)[];
  onPress?: () => void;
}> = ({ children, style, onPress }) => {
  const { c } = useTheme();
  const body = (
    <View
      style={[styles.card, { backgroundColor: c.card, borderColor: c.border }, style as ViewStyle]}
    >
      {children}
    </View>
  );
  if (onPress) {
    return (
      <TouchableOpacity activeOpacity={0.75} onPress={onPress}>
        {body}
      </TouchableOpacity>
    );
  }
  return body;
};

// ---------- SectionHeader ----------
export const SectionHeader: React.FC<{
  title: string;
  action?: React.ReactNode;
  style?: ViewStyle;
}> = ({ title, action, style }) => {
  const { c } = useTheme();
  return (
    <View style={[styles.sectionHeader, style]}>
      <Text style={[styles.sectionTitle, { color: c.text }]}>{title}</Text>
      {action}
    </View>
  );
};

// ---------- Button ----------
interface ButtonProps extends TouchableOpacityProps {
  title: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'md' | 'lg';
  icon?: keyof typeof Ionicons.glyphMap;
}

export const Button: React.FC<ButtonProps> = ({
  title,
  variant = 'primary',
  size = 'md',
  icon,
  style,
  disabled,
  ...rest
}) => {
  const { c } = useTheme();
  const bg =
    variant === 'primary'
      ? c.primary
      : variant === 'danger'
        ? c.surface
        : variant === 'secondary'
          ? c.surface
          : 'transparent';
  const fg =
    variant === 'danger'
      ? c.danger
      : variant === 'secondary'
        ? c.text
        : variant === 'ghost'
          ? c.primary
          : c.onPrimary;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      activeOpacity={0.8}
      style={[
        styles.button,
        size === 'lg' ? styles.buttonLg : styles.buttonMd,
        {
          backgroundColor: bg,
          borderColor:
            variant === 'secondary'
              ? c.controlBorder
              : variant === 'danger'
                ? c.danger
                : 'transparent',
          opacity: disabled ? 0.55 : 1,
        },
        variant === 'ghost' && { paddingHorizontal: spacing.sm },
        style as ViewStyle,
      ]}
      {...rest}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={size === 'lg' ? 20 : 17}
          color={fg}
          style={{ marginRight: 6 }}
        />
      ) : null}
      <Text style={[styles.buttonText, { color: fg }, size === 'lg' && { fontSize: fontSize.lg }]}>
        {title}
      </Text>
    </TouchableOpacity>
  );
};

// ---------- IconButton ----------
export const IconButton: React.FC<{
  name: keyof typeof Ionicons.glyphMap;
  size?: number;
  color?: string;
  onPress?: () => void;
  style?: ViewStyle;
  accessibilityLabel?: string;
}> = ({ name, size = 20, color, onPress, style, accessibilityLabel }) => {
  const { c } = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      style={[styles.iconButton, style]}
      accessibilityLabel={accessibilityLabel}
    >
      <Ionicons name={name} size={size} color={color ?? c.text} />
    </TouchableOpacity>
  );
};

// ---------- Chip ----------
export const Chip: React.FC<{
  label: string;
  active?: boolean;
  onPress?: () => void;
  icon?: string;
  style?: ViewStyle;
}> = ({ label, active, onPress, icon, style }) => {
  const { c } = useTheme();
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      onPress={onPress}
      activeOpacity={0.7}
      style={[
        styles.chip,
        { backgroundColor: active ? c.primarySoft : c.surface },
        style as ViewStyle,
      ]}
    >
      {icon ? <Text style={{ fontSize: 14, marginRight: 4 }}>{icon}</Text> : null}
      <Text
        style={[
          styles.chipText,
          { color: active ? c.primary : c.textSecondary },
          active && { color: c.primary, fontWeight: fontWeight.semibold },
        ]}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
};

// ---------- Input ----------
export const Input: React.FC<
  TextInputProps & { label?: string; error?: boolean; containerStyle?: ViewStyle }
> = ({ label, error, containerStyle, style, ...rest }) => {
  const { c } = useTheme();
  return (
    <View style={containerStyle}>
      {label ? <Text style={[styles.inputLabel, { color: c.textSecondary }]}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={c.textTertiary}
        style={[
          styles.input,
          {
            backgroundColor: c.surface,
            color: c.text,
            borderColor: error ? c.danger : c.controlBorder,
          },
          style as TextStyle,
        ]}
        {...rest}
      />
    </View>
  );
};

// ---------- StatCard ----------
export const StatCard: React.FC<{
  label: string;
  value: string;
  tone?: 'income' | 'expense' | 'neutral';
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
}> = ({ label, value, tone = 'neutral', icon, style }) => {
  const { c } = useTheme();
  const color = tone === 'income' ? c.income : tone === 'expense' ? c.expense : c.text;
  return (
    <View style={[styles.statCard, { backgroundColor: c.card }, style as ViewStyle]}>
      {icon ? (
        <View
          style={[
            styles.statIconWrap,
            {
              backgroundColor:
                tone === 'income' ? c.incomeSoft : tone === 'expense' ? c.expenseSoft : c.surface,
            },
          ]}
        >
          <Ionicons name={icon} size={16} color={color} />
        </View>
      ) : null}
      <Text style={[styles.statLabel, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  );
};

// ---------- EmptyState ----------
export const EmptyState: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description?: string;
  actionTitle?: string;
  onAction?: () => void;
}> = ({ icon, title, description, actionTitle, onAction }) => {
  const { c } = useTheme();
  return (
    <View style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: c.surface }]}>
        <Ionicons name={icon} size={30} color={c.textTertiary} />
      </View>
      <Text style={[styles.emptyTitle, { color: c.text }]}>{title}</Text>
      {description ? (
        <Text style={[styles.emptyDesc, { color: c.textSecondary }]}>{description}</Text>
      ) : null}
      {actionTitle && onAction ? (
        <Button title={actionTitle} onPress={onAction} style={{ marginTop: spacing.md }} />
      ) : null}
    </View>
  );
};

// ---------- InlineNotice（内联风险/提示条，替代连环 Alert） ----------
export const InlineNotice: React.FC<{ tone: 'warning' | 'danger' | 'info'; text: string }> = ({
  tone,
  text,
}) => {
  const { c } = useTheme();
  const color = tone === 'warning' ? c.warning : tone === 'danger' ? c.danger : c.primary;
  const bg = c.surface;
  const icon = tone === 'info' ? 'information-circle' : 'warning';
  return (
    <View style={[styles.notice, { backgroundColor: bg, borderLeftColor: color }]}>
      <Ionicons name={icon as any} size={15} color={color} />
      <Text style={[styles.noticeText, { color }]}>{text}</Text>
    </View>
  );
};

// ---------- AmountText ----------
export const AmountText: React.FC<{
  value: number;
  sign?: boolean;
  size?: number;
  style?: TextStyle;
}> = ({ value, sign, size = fontSize.lg, style }) => {
  const { c } = useTheme();
  const positive = value >= 0;
  return (
    <Text
      style={[
        {
          fontSize: size,
          fontWeight: fontWeight.semibold,
          color: positive ? c.income : c.expense,
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}
    >
      {sign ? (positive ? '+' : '') : ''}¥{Math.abs(value).toFixed(2)}
    </Text>
  );
};

// ---------- Badge ----------
export const Badge: React.FC<{
  text: string;
  tone?: 'primary' | 'warning' | 'danger' | 'neutral' | 'income';
}> = ({ text, tone = 'neutral' }) => {
  const { c } = useTheme();
  const map: Record<string, { bg: string; fg: string }> = {
    primary: { bg: c.primarySoft, fg: c.primary },
    warning: { bg: c.warningSoft, fg: c.warning },
    danger: { bg: c.dangerSoft, fg: c.danger },
    income: { bg: c.incomeSoft, fg: c.income },
    neutral: { bg: c.surface, fg: c.textSecondary },
  };
  const { bg, fg } = map[tone];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{text}</Text>
    </View>
  );
};

// ---------- CategoryIcon ----------
export const CategoryIcon: React.FC<{ icon: string; size?: number; bg?: string; fg?: string }> = ({
  icon,
  size = 40,
  bg,
  fg,
}) => {
  const { c } = useTheme();
  return (
    <View
      style={[
        styles.categoryIcon,
        { width: size, height: size, borderRadius: size / 3, backgroundColor: bg ?? c.surface },
      ]}
    >
      <Text style={{ fontSize: size * 0.5 }}>
        {fg ? <Text style={{ color: fg }}>{icon}</Text> : icon}
      </Text>
    </View>
  );
};

export const barColor = (c: Palette) => c.primary;

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    ...shadow.card,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  sectionTitle: {
    ...typography.sectionTitle,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    minHeight: 44,
  },
  buttonMd: {
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  buttonLg: {
    paddingVertical: 14,
    paddingHorizontal: spacing.lg,
  },
  buttonText: {
    ...typography.button,
    textAlign: 'center',
    flexShrink: 1,
  },
  iconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  chip: {
    minHeight: 44,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
  chipText: {
    ...typography.buttonSecondary,
  },
  inputLabel: {
    ...typography.label,
    marginBottom: 6,
  },
  input: {
    ...typography.body,
    minHeight: 44,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  statCard: {
    flex: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    alignItems: 'center',
    ...shadow.card,
  },
  statIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  statLabel: {
    fontSize: fontSize.xs,
    marginBottom: 4,
  },
  statValue: {
    fontVariant: ['tabular-nums'],
    fontSize: fontSize.lg,
    fontWeight: fontWeight.bold,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.lg,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
  },
  emptyDesc: {
    fontSize: fontSize.md,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: typography.body.lineHeight,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: radius.sm,
    borderLeftWidth: 3,
  },
  noticeText: {
    flex: 1,
    ...typography.body,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: fontSize.xs,
    fontWeight: fontWeight.medium,
  },
  categoryIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
