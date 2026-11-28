import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  TouchableOpacity,
  ScrollView,
  ViewStyle,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  format,
  addDays,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  getDay,
  isSameDay,
  isToday,
} from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useTheme, spacing, radius, fontSize, fontWeight, typography, shadow } from '../../theme';
import type { DimensionValue } from 'react-native';
import { Button } from './primitives';

// ---------- BottomSheet ----------
export const BottomSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  maxHeight?: DimensionValue;
  footer?: React.ReactNode;
}> = ({ visible, onClose, title, children, footer, maxHeight = '88%' }) => {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <Pressable style={[styles.sheetOverlay, { backgroundColor: c.overlay }]} onPress={onClose}>
          <Pressable
            style={[styles.sheet, { backgroundColor: c.card, maxHeight, height: footer ? maxHeight : undefined,
              paddingBottom: Math.max(insets.bottom, spacing.md), ...shadow.floating }]}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.sheetGrabberWrap}>
              <View style={[styles.sheetGrabber, { backgroundColor: c.border }]} />
            </View>
            {title ? (
              <View style={styles.sheetHeader}>
                <Text style={[styles.sheetTitle, { color: c.text }]}>{title}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="关闭"
                  style={styles.iconControl}
                  onPress={onClose}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={22} color={c.textSecondary} />
                </TouchableOpacity>
              </View>
            ) : null}
            <ScrollView
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
              style={footer ? { flex: 1, minHeight: 0 } : { flexShrink: 1 }}
              contentContainerStyle={{ paddingBottom: spacing.sm }}
              showsVerticalScrollIndicator={false}
            >
              {children}
            </ScrollView>
            {footer ? <View style={{ flexShrink: 0, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>{footer}</View> : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
};

// ---------- CenterDialog（居中弹窗，用于筛选等） ----------
export const CenterDialog: React.FC<{
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}> = ({ visible, onClose, title, children, footer }) => {
  const { c } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
      <Pressable style={[styles.dialogOverlay, { backgroundColor: c.overlay }]} onPress={onClose}>
        <Pressable
          style={[styles.dialog, { backgroundColor: c.card }]}
          onPress={(e) => e.stopPropagation()}
        >
          {title ? (
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: c.text }]}>{title}</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="关闭"
                style={styles.iconControl}
                onPress={onClose}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color={c.textSecondary} />
              </TouchableOpacity>
            </View>
          ) : null}
          <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>{children}</ScrollView>
          {footer ? <View style={{ paddingTop: spacing.md, flexShrink: 0 }}>{footer}</View> : null}
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
};

// ---------- NumberPad ----------
export const NumberPad: React.FC<{
  value: string;
  onChange: (v: string) => void;
  onDone?: () => void;
  padKeyHeight?: number;
}> = ({ value, onChange, onDone, padKeyHeight = 14 }) => {
  const { c } = useTheme();
  const press = (key: string) => {
    if (key === 'del') {
      onChange(value.slice(0, -1));
      return;
    }
    if (key === '.') {
      if (value.includes('.')) return;
      onChange((value || '0') + '.');
      return;
    }
    // 限制：整数 8 位，小数 2 位
    const next = value === '0' && key !== '.' ? key : value + key;
    const [, dec] = next.split('.');
    if (!next.includes('.') && next.replace('-', '').length > 8) return;
    if (dec && dec.length > 2) return;
    onChange(next);
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];
  return (
    <View style={styles.padGrid}>
      {keys.map((k) => (
        <TouchableOpacity
          key={k}
          accessibilityRole="button"
          accessibilityLabel={k === 'del' ? '删除一位' : k === '.' ? '小数点' : k}
          activeOpacity={0.6}
          style={[
            styles.padKey,
            { backgroundColor: c.surface, paddingVertical: padKeyHeight },
            k === 'del' && { backgroundColor: c.primarySoft },
          ]}
          onPress={() => press(k)}
        >
          {k === 'del' ? (
            <Ionicons name="backspace-outline" size={24} color={c.primary} />
          ) : (
            <Text style={[styles.padKeyText, { color: c.text }]}>{k}</Text>
          )}
        </TouchableOpacity>
      ))}
    </View>
  );
};

// ---------- DatePickerSheet ----------
export interface DatePickerResult {
  year: number;
  month: number; // 0-based
  day: number;
}

export const DatePickerSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  onConfirm: (r: DatePickerResult) => void;
  initial?: Date;
  title?: string;
}> = ({ visible, onClose, onConfirm, initial, title = '选择日期' }) => {
  const { c } = useTheme();
  const base = initial ?? new Date();
  const [viewYear, setViewYear] = useState(base.getFullYear());
  const [viewMonth, setViewMonth] = useState(base.getMonth()); // 0-based
  const [selected, setSelected] = useState<Date>(base);

  useEffect(() => {
    if (visible) {
      const d = initial ?? new Date();
      setViewYear(d.getFullYear());
      setViewMonth(d.getMonth());
      setSelected(d);
    }
  }, [visible, initial]);

  const days = useMemo(() => {
    const start = startOfMonth(new Date(viewYear, viewMonth, 1));
    const end = endOfMonth(start);
    const leading = getDay(start) === 0 ? 6 : getDay(start) - 1; // 周一为一周开始
    const cells: (Date | null)[] = Array.from({ length: leading }, () => null);
    cells.push(...eachDayOfInterval({ start, end }));
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const years = useMemo(() => {
    const y = new Date().getFullYear();
    return Array.from({ length: 11 }, (_, i) => y - 5 + i);
  }, []);

  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} maxHeight="90%" footer={
      <View style={styles.sheetFooter}>
        <Button title="取消" variant="secondary" onPress={onClose} style={{ flex: 1 }} />
        <Button title="确定" onPress={() => {
          onConfirm({year: selected.getFullYear(), month: selected.getMonth(), day: selected.getDate()}); onClose();
        }} style={{ flex: 1 }} />
      </View>
    }>
        <View style={styles.calNav}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="上个月"
            style={styles.iconControl}
            onPress={() => shiftMonth(-1)}
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={20} color={c.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={{ minHeight: 44, justifyContent: 'center' }}
            onPress={() => {
              const y = new Date().getFullYear();
              setViewYear(y);
              setViewMonth(new Date().getMonth());
            }}
          >
            <Text style={[styles.calTitle, { color: c.text }]}>
              {viewYear}年{viewMonth + 1}月
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="下个月"
            style={styles.iconControl}
            onPress={() => shiftMonth(1)}
            hitSlop={8}
          >
            <Ionicons name="chevron-forward" size={20} color={c.textSecondary} />
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.yearRow}>
          {years.map((y) => (
            <TouchableOpacity
              key={y}
              onPress={() => setViewYear(y)}
              style={[styles.yearChip, { backgroundColor: y === viewYear ? c.primary : c.surface }]}
            >
              <Text
                style={{
                  color: y === viewYear ? c.onPrimary : c.textSecondary,
                  fontSize: fontSize.sm,
                }}
              >
                {y}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ minWidth: 308, flex: 1 }}>
            <View style={styles.weekRow}>
              {['一', '二', '三', '四', '五', '六', '日'].map((d) => (
                <Text key={d} style={[styles.weekCell, { color: c.textTertiary }]}>
                  {d}
                </Text>
              ))}
            </View>
            <View style={styles.dayGrid}>
              {days.map((d, i) =>
                d ? (
                  <TouchableOpacity
                    key={i}
                    onPress={() => setSelected(d)}
                    style={[
                      styles.dayCell,
                      isSameDay(d, selected) && { backgroundColor: c.primary },
                      !isSameDay(d, selected) &&
                        isToday(d) && { borderWidth: 1.5, borderColor: c.primary },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: fontSize.md,
                        color: isSameDay(d, selected) ? c.onPrimary : c.text,
                        fontWeight: isSameDay(d, selected)
                          ? fontWeight.semibold
                          : fontWeight.normal,
                      }}
                    >
                      {format(d, 'd')}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View key={`e${i}`} style={styles.dayCell} />
                )
              )}
            </View>
          </View>
        </ScrollView>
    </BottomSheet>
  );
};

// ---------- DateQuickBar（今天 / 昨天 / 选择日期） ----------
export const DateQuickBar: React.FC<{ value: Date; onChange: (d: Date) => void; compact?: boolean }> = ({
  value,
  onChange,
  compact = false,
}) => {
  const { c } = useTheme();
  const [pickerOpen, setPickerOpen] = useState(false);
  const isTodaySel = isToday(value);
  const isYesterdaySel = isSameDay(value, addDays(new Date(), -1));

  const setTo = (d: Date) =>
    onChange(
      new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate(),
        new Date().getHours(),
        new Date().getMinutes()
      )
    );

  return (
    <View>
      <View style={styles.dateQuickRow}>
        <TouchableOpacity
          style={[styles.dateQuickBtn, { backgroundColor: isTodaySel ? c.primary : c.surface }]}
          onPress={() => setTo(new Date())}
        >
          <Text
            style={{ color: isTodaySel ? c.onPrimary : c.textSecondary, fontSize: fontSize.sm }}
          >
            今天
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.dateQuickBtn, { backgroundColor: isYesterdaySel ? c.primary : c.surface }]}
          onPress={() => setTo(addDays(new Date(), -1))}
        >
          <Text
            style={{ color: isYesterdaySel ? c.onPrimary : c.textSecondary, fontSize: fontSize.sm }}
          >
            昨天
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="选择日期"
          style={[
            styles.dateQuickBtn,
            { backgroundColor: !isTodaySel && !isYesterdaySel ? c.primary : c.surface },
          ]}
          onPress={() => setPickerOpen(true)}
        >
          <Ionicons
            name="calendar-outline"
            size={13}
            color={!isTodaySel && !isYesterdaySel ? c.onPrimary : c.textSecondary}
          />
          <Text
            style={{
              color: !isTodaySel && !isYesterdaySel ? c.onPrimary : c.textSecondary,
              fontSize: fontSize.sm,
            }}
            numberOfLines={1}
          >
            {isTodaySel || isYesterdaySel ? (compact ? '日期' : '选择日期') : format(value, compact ? 'M/d' : 'M月d日', { locale: zhCN })}
          </Text>
        </TouchableOpacity>
      </View>
      <DatePickerSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        initial={value}
        onConfirm={({ year, month, day }) =>
          onChange(new Date(year, month, day, new Date().getHours(), new Date().getMinutes()))
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  iconControl: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  sheetGrabberWrap: {
    alignItems: 'center',
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  sheetGrabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sheetTitle: {
    ...typography.sheetHeading,
    flex: 1,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  dialogOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    borderRadius: radius.xl,
    padding: spacing.lg,
    maxHeight: '85%',
  },
  padGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  padKey: {
    minHeight: 44,
    width: '31.5%',
    flexGrow: 1,
    paddingVertical: 14,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  padKeyText: {
    fontSize: fontSize.xl,
    fontWeight: fontWeight.medium,
  },
  calNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  calTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
  },
  yearRow: {
    marginBottom: spacing.sm,
  },
  yearChip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    marginRight: spacing.xs,
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekCell: {
    flex: 1,
    textAlign: 'center',
    fontSize: fontSize.xs,
    paddingVertical: 4,
  },
  dayGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: `${100 / 7}%` as any,
    minWidth: 44,
    minHeight: 44,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  dateQuickRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  dateQuickBtn: {
    minHeight: 44,
    flex: 1,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.full,
  },
});
