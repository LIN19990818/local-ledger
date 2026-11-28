import React, { useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useTheme, spacing, radius, fontSize, fontWeight, typography } from '../../theme';
import { Transaction, Category } from '../../types';
import { formatCurrency } from '../../utils/helpers';

// ---------- CategoryGrid（记账分类九宫格） ----------
export const CategoryGrid: React.FC<{
  categories: Category[];
  selectedId?: string | null;
  onSelect: (c: Category) => void;
  columns?: number;
}> = ({ categories, selectedId, onSelect, columns = 4 }) => {
  const { c } = useTheme();
  return (
    <View style={styles.catGrid}>
      {categories.map((cat) => {
        const active = cat.id === selectedId;
        return (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={cat.name}
            accessibilityState={{ selected: active }}
            key={cat.id}
            activeOpacity={0.7}
            style={[
              styles.catCell, { width: `${100 / columns}%` },
              active && { backgroundColor: c.primarySoft, borderColor: c.primary },
            ]}
            onPress={() => onSelect(cat)}
          >
            <Text style={styles.catIcon}>{cat.icon}</Text>
            <Text
              style={{
                fontSize: fontSize.xs,
                color: active ? c.primary : c.textSecondary,
                marginTop: 2,
                fontWeight: active ? fontWeight.medium : fontWeight.normal,
              }}
            >
              {cat.name}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

// ---------- TransactionRow ----------
export const TransactionRow: React.FC<{
  transaction: Transaction;
  categoryName?: string; // 实时分类名（可选，覆盖快照显示）
  categoryIcon?: string;
  onPress?: () => void;
  style?: ViewStyle;
  showTime?: boolean;
}> = ({ transaction: t, categoryName, categoryIcon, onPress, style, showTime = true }) => {
  const { c } = useTheme();
  const income = t.type === 'income';
  const name = categoryName ?? t.categoryName;
  const icon = categoryIcon ?? t.categoryIcon;
  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.7 : 1}
      onPress={onPress}
      style={[styles.row, style]}
      disabled={!onPress}
    >
      <View style={[styles.rowIcon, { backgroundColor: income ? c.incomeSoft : c.expenseSoft }]}>
        <Text style={{ fontSize: 18 }}>{icon}</Text>
      </View>
      <View style={{ flex: 1, marginRight: spacing.sm }}>
        <Text
          numberOfLines={1}
          style={{ fontSize: fontSize.md, color: c.text, fontWeight: fontWeight.medium }}
        >
          {name}
        </Text>
        {t.note ? (
          <Text
            numberOfLines={1}
            style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 2 }}
          >
            {t.note}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text
          style={{
            fontSize: fontSize.md,
            fontWeight: fontWeight.semibold,
            color: income ? c.income : c.text,
            fontVariant: ['tabular-nums'],
          }}
        >
          {income ? '+' : '-'}
          {formatCurrency(t.amount)}
        </Text>
        {showTime ? (
          <Text style={{ fontSize: fontSize.xs, color: c.textTertiary, marginTop: 2 }}>
            {format(t.date, 'HH:mm')}
          </Text>
        ) : null}
      </View>
      {onPress ? (
        <Ionicons
          name="chevron-forward"
          size={15}
          color={c.textTertiary}
          style={{ marginLeft: 4 }}
        />
      ) : null}
    </TouchableOpacity>
  );
};

// ---------- TrendChart（SVG 月度/年度趋势柱状图） ----------
export const TrendChart: React.FC<{
  data: { label: string; income: number; expense: number }[];
  height?: number;
}> = ({ data, height = 150 }) => {
  const { c } = useTheme();
  const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.expense)));
  const gap = 2;
  const groupWidth = 100 / Math.max(1, data.length);

  const Bar = ({ v, color, w }: { v: number; color: string; w: string }) => (
    <View style={{ width: w as any, marginRight: 1 }}>
      <View
        style={{
          height: Math.max(v > 0 ? 3 : 0, (v / max) * (height - 34)),
          backgroundColor: color,
          borderRadius: 2,
          marginTop: 'auto',
        }}
      />
    </View>
  );

  return (
    <View>
      <View style={{ flexDirection: 'row', height, alignItems: 'flex-end' }}>
        {data.map((d, i) => (
          <View
            key={i}
            style={{
              width: `${groupWidth}%` as any,
              flexDirection: 'row',
              alignItems: 'flex-end',
              justifyContent: 'center',
              paddingHorizontal: gap,
            }}
          >
            <Bar v={d.income} color={c.income} w="48%" />
            <Bar v={d.expense} color={c.expense} w="48%" />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 6 }}>
        {data.map((d, i) => {
          // 标签最多显示 10 个，避免窄屏下被截断成「9.」
          const every = Math.ceil(data.length / 10);
          const show = i % every === 0;
          const label = show ? d.label.replace(/^\d+月\./, '') : '';
          return (
            <Text
              key={i}
              numberOfLines={1}
              style={{
                width: `${groupWidth}%` as any,
                textAlign: 'center',
                fontSize: 8.5,
                color: c.textTertiary,
              }}
            >
              {label}
            </Text>
          );
        })}
      </View>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'center',
          gap: spacing.md,
          marginTop: spacing.sm,
        }}
      >
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: c.income }]} />
          <Text style={{ fontSize: fontSize.xs, color: c.textSecondary }}>收入</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: c.expense }]} />
          <Text style={{ fontSize: fontSize.xs, color: c.textSecondary }}>支出</Text>
        </View>
      </View>
    </View>
  );
};

// ---------- CategoryBars（分类占比条，可点击） ----------
export interface CategoryStat {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  amount: number;
  count: number;
}

export const CategoryBars: React.FC<{
  items: CategoryStat[];
  total: number;
  onPress?: (item: CategoryStat) => void;
}> = ({ items, total, onPress }) => {
  const { c } = useTheme();
  const palette = [c.primary, c.income, c.warning, c.expense];
  return (
    <View>
      {items.map((item, index) => {
        const pct = total > 0 ? Math.round((item.amount / total) * 100) : 0;
        return (
          <TouchableOpacity
            key={item.categoryId}
            onPress={() => onPress?.(item)}
            activeOpacity={0.7}
            style={styles.catBarRow}
          >
            <Text style={{ fontSize: 18 }}>{item.categoryIcon}</Text>
            <View style={{ flex: 1, marginHorizontal: spacing.sm }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: fontSize.md,
                    color: c.text,
                    fontWeight: fontWeight.medium,
                    flex: 1,
                  }}
                >
                  {item.categoryName}
                </Text>
                <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginLeft: 8 }}>
                  {item.count}笔
                </Text>
              </View>
              <View style={[styles.catBarTrack, { backgroundColor: c.surface }]}>
                <View
                  style={{
                    height: '100%',
                    width: `${pct}%` as any,
                    backgroundColor: palette[index % palette.length],
                    borderRadius: 99,
                  }}
                />
              </View>
            </View>
            <View style={{ alignItems: 'flex-end', minWidth: 76 }}>
              <Text
                style={{
                  fontSize: fontSize.md,
                  fontWeight: fontWeight.semibold,
                  color: c.text,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatCurrency(item.amount)}
              </Text>
              <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }}>{pct}%</Text>
            </View>
            {onPress ? (
              <Ionicons
                name="chevron-forward"
                size={14}
                color={c.textTertiary}
                style={{ marginLeft: 2 }}
              />
            ) : null}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  catGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  catCell: {
    minHeight: 44,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  catIcon: { fontSize: 24 },
  row: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
  },
  rowIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  catBarRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
  },
  catBarTrack: {
    height: 5,
    borderRadius: 99,
    marginTop: 6,
    overflow: 'hidden',
  },
});
