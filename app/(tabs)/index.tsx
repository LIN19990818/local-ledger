import React, { useMemo, useState, useCallback } from 'react';
import { View, Text, ScrollView, StyleSheet, RefreshControl, Pressable, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useAppStore } from '../../src/store';
import { useTheme, spacing, radius, fontSize, fontWeight, shadow } from '../../src/theme';
import { Transaction, TransactionType } from '../../src/types';
import { formatCurrency, checkBalanceWarning, checkBudgetWarning } from '../../src/utils/helpers';
import { Card, SectionHeader, Button, EmptyState, Badge, IconButton } from '../../src/components/ui';
import { TransactionRow } from '../../src/components/ui';
import { RecordSheet } from '../../src/components/RecordSheet';
import { ToastService } from '../../src/services/feedback';
import { paydayForecast } from '../../src/utils/paydayForecast';
import { useLedgerDay } from '../../src/utils/useLedgerDay';
import { logger } from '../../src/utils/logger';

export default function HomeScreen() {
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const quickColumns = width / fontScale < 320 ? 2 : 3;
  const quickWidth = Math.floor((width - 2 * spacing.md - (quickColumns - 1) * spacing.sm) / quickColumns);
  const stackedStats = width / fontScale < 320;
  const { c } = useTheme();
  const {
    account, categories, budget, quickAmounts, settings, transactions,
    addTransaction, isInitialized, refreshAccount, refreshBudget, refreshTransactions,
  } = useAppStore();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetType, setSheetType] = useState<TransactionType>('expense');
  const [quickExpanded, setQuickExpanded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // 统一用 useMemo 派生统计，避免重复 state 与多余渲染
  const { monthIncome, monthExpense, todayExpense, recent } = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let monthIncome = 0, monthExpense = 0, todayExpense = 0;
    for (const t of transactions) {
      if (t.date >= monthStart) {
        if (t.type === 'income') monthIncome += t.amount;
        else monthExpense += t.amount;
      }
      if (t.date >= todayStart && t.type === 'expense') todayExpense += t.amount;
    }
    const recent = [...transactions].sort((a, b) => b.date - a.date).slice(0, 6);
    return { monthIncome, monthExpense, todayExpense, recent };
  }, [transactions]);

  // 分类实时名称解析（改名后账单列表显示当前名称，快照仅作历史回退）
  const categoryMap = useMemo(() => new Map(categories.map(x => [x.id, x])), [categories]);

  const balance = account?.balance ?? 0;
  const day = useLedgerDay();
  const plan = settings?.paydayPlan;
  const forecast = useMemo(() => plan ? paydayForecast(plan, balance, transactions, new Date(day)) : null,
    [plan, balance, transactions, day]);
  const isDebt = balance < 0;
  const isBalanceWarning = !isDebt && account ? checkBalanceWarning(balance, account.warningThreshold) : false;
  const budgetWarning = budget ? checkBudgetWarning(budget.spent, budget.amount) : { level: 'safe' as const };
  const budgetPct = budget && budget.amount > 0 ? Math.min(100, Math.round((budget.spent / budget.amount) * 100)) : 0;

  const openSheet = useCallback((type: TransactionType) => {
    setSheetType(type);
    setSheetOpen(true);
  }, []);

  const handleQuickAdd = useCallback(async (quick: { amount: number; type: 'income' | 'expense'; categoryId: string; categoryName: string; categoryIcon: string }) => {
    try {
      // 快捷金额同样以 categoryId 解析最新分类（P0-2）
      const live = categories.find(x => x.id === quick.categoryId);
      await addTransaction({
        amount: quick.amount,
        type: quick.type,
        categoryId: quick.categoryId,
        categoryName: live?.name ?? quick.categoryName,
        categoryIcon: live?.icon ?? quick.categoryIcon,
        note: '',
        tags: [],
        attachments: [],
        date: Date.now(),
      });
      const warning = useAppStore.getState().transactionRefreshWarning;
      ToastService.show(warning || `已记${quick.type === 'income' ? '收入' : '支出'} ${formatCurrency(quick.amount)} · ${live?.name ?? quick.categoryName}`, warning ? 'info' : 'success');
    } catch (e) {
      ToastService.show('快捷记账失败，请重试', 'error');
      logger.error('快捷记账失败', e as Error);
    }
  }, [addTransaction, categories]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshAccount(), refreshBudget(), refreshTransactions()]);
    } catch (error) {
      logger.error('Refresh failed:', error as Error);
    } finally {
      setRefreshing(false);
    }
  }, [refreshAccount, refreshBudget, refreshTransactions]);

  if (!isInitialized) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: c.bg }]} edges={['top']}>
        <View style={styles.loading}>
          <Text style={{ color: c.textSecondary }}>加载中…</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.bg }]} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[c.primary]} tintColor={c.primary} />}
      >
        {/* ① 本月财务概览 */}
        <View style={[styles.overview, { backgroundColor: c.card, ...shadow.card }]}>
          <View style={styles.overviewTop}>
            <Text style={{ fontSize: fontSize.sm, color: c.textSecondary }}>
              {format(new Date(), 'yyyy年M月', { locale: zhCN })}
            </Text>
            <IconButton name="settings-outline" size={20} color={c.textSecondary} onPress={() => router.push('/(tabs)/settings')} />
          </View>

          <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 2 }}>当前余额</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: spacing.sm }}>
            <Text style={{ fontSize: 34, fontWeight: fontWeight.bold, color: isDebt ? c.danger : c.text, fontVariant: ['tabular-nums'] }}>
              {formatCurrency(balance)}
            </Text>
            {isDebt ? <Badge text="负债中" tone="danger" /> : isBalanceWarning ? <Badge text="余额偏低" tone="warning" /> : null}
          </View>

          <View style={[styles.monthRow, { borderTopColor: c.border }, stackedStats && styles.stackedStats]}>
            {[
              { label: '本月收入', amount: monthIncome },
              { label: '本月支出', amount: monthExpense },
              { label: '今日支出', amount: todayExpense },
            ].map(({ label, amount }) => (
              <View key={label} style={stackedStats ? styles.statLine : styles.monthItem}>
                <Text style={{ fontSize: fontSize.sm, color: c.textSecondary }}>{label}</Text>
                <Text style={[styles.statValue, { color: c.text }]}>{formatCurrency(amount)}</Text>
              </View>
            ))}
          </View>

          {/* ④ 预算状态 */}
          {budget ? (
            <View style={{ marginTop: spacing.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                <Text style={{ fontSize: fontSize.sm, color: c.textSecondary }}>
                  本月预算 {formatCurrency(budget.amount)}
                </Text>
                <Text style={{ fontSize: fontSize.sm, color: budgetWarning.level === 'danger' ? c.danger : budgetWarning.level === 'warning' ? c.warning : c.textSecondary, fontWeight: fontWeight.medium }}>
                  已用 {budgetPct}%
                </Text>
              </View>
              <View style={[styles.budgetTrack, { backgroundColor: c.surface }]}>
                <View
                  style={{
                    height: '100%',
                    borderRadius: 99,
                    width: `${budgetPct}%` as any,
                    backgroundColor: budgetWarning.level === 'danger' ? c.danger : budgetWarning.level === 'warning' ? c.warning : c.primary,
                  }}
                />
              </View>
              {budgetWarning.level !== 'safe' ? (
                <Text style={{ fontSize: fontSize.xs, color: budgetWarning.level === 'danger' ? c.danger : c.warning, marginTop: 6 }}>
                  {budgetWarning.message}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* ② 记一笔 */}
        <View style={[styles.recordBtns, { marginTop: spacing.md }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => openSheet('expense')}
            style={[styles.recordBtn, { backgroundColor: c.primary, ...shadow.card }]}
          >
            <Ionicons name="remove" size={22} color={c.onPrimary} />
            <Text style={[styles.recordBtnText,{color:c.onPrimary}]}>记支出</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => openSheet('income')}
            style={[styles.recordBtn, { backgroundColor: c.card, borderWidth:1, borderColor:c.controlBorder, ...shadow.card }]}
          >
            <Ionicons name="add" size={22} color={c.income} />
            <Text style={[styles.recordBtnText,{color:c.text}]}>记收入</Text>
          </Pressable>
        </View>

        {forecast && (
          <Pressable accessibilityRole="button" accessibilityLabel="查看工资日预测"
            accessibilityHint={`${format(forecast.payday, 'M月d日')}发薪，预计还要花${formatCurrency(forecast.remaining / 100)}，点按可调整`}
            onPress={() => router.push('/payday')}
            style={({ pressed }) => [styles.forecast, { backgroundColor: c.card, borderColor: c.border, opacity: pressed ? 0.85 : 1 }]}>
            <View style={styles.forecastHeader}>
              <View style={styles.forecastTitle}>
                <Ionicons name="calendar-outline" size={17} color={c.primary} />
                <Text style={{ color: c.text, fontWeight: fontWeight.semibold }}>工资日预测</Text>
              </View>
              <View style={styles.forecastTitle}>
                <Text style={{ color: c.textSecondary, fontSize: fontSize.sm }}>
                  {forecast.days.length ? `${format(forecast.payday, 'M月d日')}发薪 · 还有${forecast.days.length}天` : '今天发薪'}
                </Text>
                <Ionicons name="chevron-forward" color={c.textTertiary} size={15} />
              </View>
            </View>
            {forecast.days.length ? (
              <View style={[styles.forecastAmounts, stackedStats && styles.stackedStats]}>
                <View style={styles.forecastMetric}>
                  <Text style={{ color: c.textSecondary, fontSize: fontSize.sm }}>发薪前预计还要花</Text>
                  <Text style={[styles.forecastValue, { color: c.text }]}>{formatCurrency(forecast.remaining / 100)}</Text>
                </View>
                <View style={styles.forecastMetric}>
                  <Text style={{ color: c.textSecondary, fontSize: fontSize.sm }}>
                    {forecast.projectedBalance < 0 ? '预计缺口' : '预计余款'}
                  </Text>
                  <Text style={[styles.forecastBalance, { color: forecast.projectedBalance < 0 ? c.danger : c.text }]}>
                    {formatCurrency(Math.abs(forecast.projectedBalance) / 100)}
                  </Text>
                </View>
              </View>
            ) : <Text style={{ color: c.textSecondary }}>本期预测已结束，明天开始计算下一期。</Text>}
          </Pressable>
        )}
        {/* 快捷金额：显性入口，不再依赖长按 */}
        {quickAmounts.length > 0 ? (
          <View style={{ marginTop: spacing.md }}>
            <SectionHeader
              title="快捷记账"
              action={quickAmounts.length > quickColumns ? <Button variant="ghost"
                title={quickExpanded ? '收起' : `展开全部 ${quickAmounts.length} 项`}
                accessibilityState={{ expanded: quickExpanded }} onPress={() => setQuickExpanded(value => !value)} /> : undefined}
            />
            <View style={styles.quickGrid}>
              {(quickExpanded ? quickAmounts : quickAmounts.slice(0, quickColumns)).map(q => (
                <Pressable
                  key={q.id}
                  onPress={() => handleQuickAdd(q)}
                  accessibilityRole="button"
                  accessibilityLabel={`${q.type === 'income' ? '收入' : '支出'}，${q.categoryName}，${formatCurrency(q.amount)}`}
                  style={[styles.quickItem, { width: quickWidth, backgroundColor: c.card, borderColor: c.border }]}
                >
                  <Text style={{ fontSize: 20 }}>{q.categoryIcon}</Text>
                  <Text style={{ fontSize: fontSize.sm, color: c.text, fontWeight: fontWeight.medium, marginTop: 2 }}>
                    {q.type === 'income' ? '+' : '−'}{formatCurrency(q.amount)}
                  </Text>
                  <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }} numberOfLines={1}>
                    {q.categoryName}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}

        {/* ③ 近期账单 */}
        <View style={{ marginTop: spacing.md }}>
          <SectionHeader
            title="近期账单"
            action={
              <Button title="全部" variant="ghost" onPress={() => router.push('/(tabs)/records')} />
            }
          />
          <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
            {recent.length === 0 ? (
              <EmptyState
                icon="receipt-outline"
                title="还没有账单"
                description="记录第一笔生活开销，这里就会开始形成你的消费记录。"
                actionTitle="记一笔"
                onAction={() => openSheet('expense')}
              />
            ) : (
              recent.map((t: Transaction) => (
                <TransactionRow
                  key={t.id}
                  transaction={t}
                  categoryName={categoryMap.get(t.categoryId)?.name}
                  categoryIcon={categoryMap.get(t.categoryId)?.icon}
                  onPress={() => router.push({ pathname: '/(tabs)/records', params: { transactionId: t.id } })}
                />
              ))
            )}
          </Card>
        </View>
      </ScrollView>

      <RecordSheet visible={sheetOpen} onClose={() => setSheetOpen(false)} initialType={sheetType} />
    </SafeAreaView>
  );
}



const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  overview: {
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  overviewTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  monthRow: {
    flexDirection: 'row',
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  monthItem: {
    flex: 1,
    gap: spacing.xs,
  },
  statValue: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  stackedStats: { flexDirection: 'column', gap: spacing.sm },
  statLine: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.xs },
  budgetTrack: {
    height: 6,
    borderRadius: 99,
    overflow: 'hidden',
  },
  forecast: {
    gap: spacing.md, marginTop: spacing.md, padding: spacing.md,
    borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth,
  },
  forecastHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
  forecastTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  forecastAmounts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  forecastMetric: { flexGrow: 1, flexShrink: 1, gap: spacing.xs },
  forecastValue: { fontSize: 24, fontWeight: fontWeight.bold, fontVariant: ['tabular-nums'] },
  forecastBalance: { fontSize: 21, fontWeight: fontWeight.semibold, fontVariant: ['tabular-nums'] },
  recordBtns: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  recordBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 15,
    borderRadius: radius.lg,
  },
  recordBtnText: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
  },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  quickItem: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
  },
});
