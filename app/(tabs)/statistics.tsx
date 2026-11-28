import React, { useMemo, useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { format, startOfDay, endOfDay, startOfMonth, endOfMonth, startOfWeek, endOfWeek, startOfYear, endOfYear, eachDayOfInterval, eachMonthOfInterval, getDay, isToday, isSameDay } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useAppStore } from '../../src/store';
import { useTheme, spacing, radius, fontSize, fontWeight, shadow } from '../../src/theme';
import { Transaction, TransactionType } from '../../src/types';
import { formatCurrency, getDateRange } from '../../src/utils/helpers';
import { Card, SectionHeader, Chip, StatCard, EmptyState } from '../../src/components/ui';
import { CenterDialog, DatePickerSheet } from '../../src/components/ui';
import { TrendChart, CategoryBars, CategoryStat } from '../../src/components/ui';

type TimeRange = 'day' | 'week' | 'month' | 'year' | 'custom';
type BreakdownType = TransactionType;

const RANGE_LABEL: Record<TimeRange, string> = {
  day: '今日', week: '本周', month: '本月', year: '本年', custom: '自定义',
};

export default function StatisticsScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const { transactions, categories } = useAppStore();

  const [timeRange, setTimeRange] = useState<TimeRange>('month');
  const [breakdownType, setBreakdownType] = useState<BreakdownType>('expense');
  const [showPicker, setShowPicker] = useState(false);
  const [showPickerEnd, setShowPickerEnd] = useState(false);
  const [customStart, setCustomStart] = useState<Date>(startOfMonth(new Date()));
  const [customEnd, setCustomEnd] = useState<Date>(new Date());

  const categoryMap = useMemo(() => new Map(categories.map(x => [x.id, x])), [categories]);

  const range = useMemo<{ start: number; end: number }>(() => {
    if (timeRange === 'custom') {
      return { start: startOfDay(customStart).getTime(), end: endOfDay(customEnd).getTime() };
    }
    return getDateRange(timeRange);
  }, [timeRange, customStart, customEnd]);

  // 统一计算：收入/支出/净额 + 按 categoryId 的分类明细（统计口径：categoryId 为分类身份）
  const { stats, breakdown, others } = useMemo(() => {
    let income = 0, expense = 0;
    const dates = new Set<number>();
    const map = new Map<string, { categoryId: string; amount: number; count: number }>();
    for (const t of transactions) {
      if (t.date < range.start || t.date > range.end) continue;
      dates.add(startOfDay(t.date).getTime());
      if (t.type === 'income') income += t.amount;
      else expense += t.amount;
      if (t.type === breakdownType) {
        const cur = map.get(t.categoryId);
        if (cur) {
          cur.amount += t.amount;
          cur.count += 1;
        } else {
          map.set(t.categoryId, { categoryId: t.categoryId, amount: t.amount, count: 1 });
        }
      }
    }
    const total = breakdownType === 'expense' ? expense : income;
    const all: CategoryStat[] = [...map.values()]
      .map(v => {
        const live = categoryMap.get(v.categoryId);
        const sample = transactions.find(t => t.categoryId === v.categoryId);
        return {
          categoryId: v.categoryId,
          categoryName: live?.name ?? sample?.categoryName ?? '历史分类',
          categoryIcon: live?.icon ?? sample?.categoryIcon ?? '🕘',
          amount: v.amount,
          count: v.count,
        };
      })
      .sort((a, b) => b.amount - a.amount);

    const TOP = 8;
    let breakdown: CategoryStat[] = all;
    let others: CategoryStat | null = null;
    if (all.length > TOP) {
      breakdown = all.slice(0, TOP);
      const restAmount = all.slice(TOP).reduce((s, x) => s + x.amount, 0);
      const restCount = all.slice(TOP).reduce((s, x) => s + x.count, 0);
      others = { categoryId: '__others__', categoryName: `其他 ${all.length - TOP} 类`, categoryIcon: '···', amount: restAmount, count: restCount };
    }
    return { stats: { income, expense, net: income - expense, days: dates.size }, breakdown, others };
  }, [transactions, range, breakdownType, categoryMap]);

  // 趋势：日/周粒度按天，年粒度按月
  const trend = useMemo(() => {
    if (timeRange === 'year') {
      const y = new Date().getFullYear();
      return eachMonthOfInterval({ start: new Date(y, 0, 1), end: new Date(y, 11, 31) }).map(m => {
        const ms = startOfMonth(m).getTime();
        const me = endOfMonth(m).getTime();
        let income = 0, expense = 0;
        for (const t of transactions) {
          if (t.date >= ms && t.date <= me) {
            if (t.type === 'income') income += t.amount;
            else expense += t.amount;
          }
        }
        return { label: `${m.getMonth() + 1}月`, income, expense };
      });
    }
    const days = eachDayOfInterval({ start: new Date(range.start), end: new Date(range.end) });
    const step = days.length > 31 ? Math.ceil(days.length / 31) : 1;
    const cells: { label: string; income: number; expense: number }[] = [];
    for (let i = 0; i < days.length; i += step) {
      const slice = days.slice(i, i + step);
      const s = startOfDay(slice[0]).getTime();
      const e = endOfDay(slice[slice.length - 1]).getTime();
      let income = 0, expense = 0;
      for (const t of transactions) {
        if (t.date >= s && t.date <= e) {
          if (t.type === 'income') income += t.amount;
          else expense += t.amount;
        }
      }
      cells.push({ label: slice.length > 1 ? `${format(slice[0], 'M.d')}-${format(slice[slice.length-1], 'd')}` : format(slice[0], 'd'), income, expense });
    }
    return cells;
  }, [transactions, range, timeRange]);

  // 消费日历（本月）
  const [calendarMonth, setCalendarMonth] = useState(() => startOfMonth(new Date()));
  const calendarData = useMemo(() => {
    const map = new Map<string, { expense: number; count: number }>();
    const ms = startOfMonth(calendarMonth).getTime();
    const me = endOfMonth(calendarMonth).getTime();
    for (const t of transactions) {
      if (t.type !== 'expense' || t.date < ms || t.date > me) continue;
      const key = format(t.date, 'yyyy-MM-dd');
      const cur = map.get(key) ?? { expense: 0, count: 0 };
      cur.expense += t.amount;
      cur.count += 1;
      map.set(key, cur);
    }
    return map;
  }, [transactions, calendarMonth]);

  const [selectedDay, setSelectedDay] = useState<Date>(new Date());
  const selectedDayTx = useMemo(() => {
    const s = startOfDay(selectedDay).getTime();
    const e = endOfDay(selectedDay).getTime();
    return transactions.filter(t => t.date >= s && t.date <= e).sort((a, b) => b.date - a.date);
  }, [transactions, selectedDay]);

  const calendarCells = useMemo(() => {
    const start = startOfMonth(calendarMonth);
    const end = endOfMonth(start);
    const leading = getDay(start) === 0 ? 6 : getDay(start) - 1;
    const cells: (Date | null)[] = Array.from({ length: leading }, () => null);
    cells.push(...eachDayOfInterval({ start, end }));
    return cells;
  }, [calendarMonth]);

  const maxDayExpense = useMemo(() => Math.max(1, ...[...calendarData.values()].map(v => v.expense)), [calendarData]);

  const onCategoryPress = useCallback((item: CategoryStat) => {
    if (item.categoryId === '__others__') return;
    router.push({ pathname: '/(tabs)/records', params: { categoryId: item.categoryId } });
  }, [router]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* 时间范围 */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
          {(Object.keys(RANGE_LABEL) as TimeRange[]).map(r => (
            <View key={r} style={{ marginRight: spacing.sm }}>
              <Chip
                label={r === 'custom' && timeRange === 'custom' ? `${format(customStart, 'M.d')}~${format(customEnd, 'M.d')}` : RANGE_LABEL[r]}
                active={timeRange === r}
                onPress={() => (r === 'custom' ? setShowPicker(true) : setTimeRange(r))}
              />
            </View>
          ))}
        </ScrollView>

        {/* 概览 */}
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
          <StatCard label="收入" value={`+${formatCurrency(stats.income)}`} tone="income" icon="arrow-down" />
          <StatCard label="支出" value={`−${formatCurrency(stats.expense)}`} tone="expense" icon="arrow-up" />
          <StatCard
            label="结余"
            value={formatCurrency(stats.net)}
            tone={stats.net >= 0 ? 'income' : 'expense'}
            icon={stats.net >= 0 ? 'trending-up' : 'trending-down'}
          />
        </View>

        {stats.days > 2 && <Card style={{ marginTop: spacing.md }}>
          <SectionHeader title="收支趋势" />
          {stats.income === 0 && stats.expense === 0 ? (
            <Text style={{ fontSize: fontSize.sm, color: c.textTertiary, textAlign: 'center', paddingVertical: spacing.lg }}>
              这个时间段还没有收支记录
            </Text>
          ) : (
            <TrendChart data={trend} />
          )}
        </Card>}

        {/* 分类明细（categoryId 口径，可点击跳转） */}
        <Card style={{ marginTop: spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
            <Text style={{ fontSize: fontSize.md, fontWeight: fontWeight.semibold, color: c.text }}>分类明细</Text>
            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              <Chip label="支出" active={breakdownType === 'expense'} onPress={() => setBreakdownType('expense')} />
              <Chip label="收入" active={breakdownType === 'income'} onPress={() => setBreakdownType('income')} />
            </View>
          </View>
          {breakdown.length === 0 ? (
            <Text style={{ fontSize: fontSize.sm, color: c.textTertiary, textAlign: 'center', paddingVertical: spacing.lg }}>
              暂无{breakdownType === 'expense' ? '支出' : '收入'}记录
            </Text>
          ) : (
            <>
              <CategoryBars items={breakdown} total={breakdownType === 'expense' ? stats.expense : stats.income} onPress={onCategoryPress} />
              {others ? (
                <CategoryBars items={[others]} total={breakdownType === 'expense' ? stats.expense : stats.income} />
              ) : null}
              {breakdown.length > 0 ? (
                <Text style={{ fontSize: fontSize.xs, color: c.textTertiary, marginTop: spacing.xs }}>
                  点击分类可查看对应账单
                </Text>
              ) : null}
            </>
          )}
        </Card>

        {stats.days <= 2 && <Text style={{ color: c.textSecondary, marginTop: spacing.md }}>
          {stats.days ? `所选时段有 ${stats.days} 天记过账` : '所选时段暂无账单'}
        </Text>}

        {/* 消费日历（从首页迁移至此，低频功能降级） */}
        <Card style={{ marginTop: spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: fontSize.md, fontWeight: fontWeight.semibold, color: c.text }}>消费日历</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Ionicons name="chevron-back" size={17} color={c.textSecondary} onPress={() => setCalendarMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))} />
              <Text style={{ fontSize: fontSize.sm, color: c.textSecondary }}>{format(calendarMonth, 'yyyy年M月', { locale: zhCN })}</Text>
              <Ionicons name="chevron-forward" size={17} color={c.textSecondary} onPress={() => setCalendarMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', marginTop: spacing.sm }}>
            {['一', '二', '三', '四', '五', '六', '日'].map(d => (
              <Text key={d} style={{ flex: 1, textAlign: 'center', fontSize: fontSize.xs, color: c.textTertiary }}>{d}</Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {calendarCells.map((d, i) => {
              if (!d) return <View key={`e${i}`} style={styles.calCell} />;
              const key = format(d, 'yyyy-MM-dd');
              const dayData = calendarData.get(key);
              const selected = isSameDay(d, selectedDay);
              return (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.calCell,
                    selected && { backgroundColor: c.primary },
                    !selected && isToday(d) && { borderWidth: 1.5, borderColor: c.primary },
                  ]}
                  onPress={() => setSelectedDay(d)}
                >
                  <Text style={{ fontSize: fontSize.xs, color: selected ? c.onPrimary : c.text }}>{format(d, 'd')}</Text>
                  {dayData ? (
                    <View
                      style={{
                        width: 5, height: 5, borderRadius: 3, marginTop: 2,
                        backgroundColor: selected ? c.onPrimary : c.expense,
                        opacity: selected ? 1 : 0.25 + (dayData.expense / maxDayExpense) * 0.75,
                      }}
                    />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={{ borderTopWidth: 1, borderTopColor: c.border, marginTop: spacing.sm, paddingTop: spacing.sm }}>
            <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: 4 }}>
              {format(selectedDay, 'M月d日 EEEE', { locale: zhCN })} · {selectedDayTx.length} 笔
            </Text>
            {selectedDayTx.length === 0 ? (
              <Text style={{ fontSize: fontSize.sm, color: c.textTertiary }}>这一天没有账单</Text>
            ) : (
              selectedDayTx.slice(0, 5).map(t => (
                <View key={t.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}>
                  <Text style={{ fontSize: fontSize.sm, color: c.textSecondary }}>
                    {categoryMap.get(t.categoryId)?.icon ?? t.categoryIcon} {categoryMap.get(t.categoryId)?.name ?? t.categoryName}
                    {t.note ? ` · ${t.note}` : ''}
                  </Text>
                  <Text style={{ fontSize: fontSize.sm, fontWeight: fontWeight.medium, color: c.text, fontVariant: ['tabular-nums'] }}>
                    {t.type === 'income' ? '+' : '-'}{formatCurrency(t.amount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        </Card>
      </ScrollView>

      <DatePickerSheet
        visible={showPicker}
        title="选择开始日期"
        initial={customStart}
        onClose={() => setShowPicker(false)}
        onConfirm={r => {
          const d = new Date(r.year, r.month, r.day);
          setCustomStart(d);
          if (d > customEnd) setCustomEnd(d);
          // 选完开始后紧接着选结束
          setShowPicker(false);
          setTimeout(() => setShowPickerEnd(true), 220);
        }}
      />
      <DatePickerSheet
        visible={showPickerEnd}
        title="选择结束日期"
        initial={customEnd}
        onClose={() => { setShowPickerEnd(false); }}
        onConfirm={r => {
          const d = new Date(r.year, r.month, r.day);
          const start = customStart;
          setCustomEnd(d < start ? start : d);
          setCustomStart(d < start ? d : start);
          setTimeRange('custom');
          setShowPickerEnd(false);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  calCell: {
    width: `${100 / 7}%` as any,
    aspectRatio: 1.3,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
});
