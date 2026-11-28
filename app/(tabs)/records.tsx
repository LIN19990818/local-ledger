import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useAppStore } from '../../src/store';
import { useTheme, spacing, radius, fontSize, fontWeight } from '../../src/theme';
import { Transaction } from '../../src/types';
import { formatCurrency, getDateRange } from '../../src/utils/helpers';
import { PasswordManager } from '../../src/utils/passwordManager';
import { Card, Chip, Button, EmptyState, IconButton, Input, Badge } from '../../src/components/ui';
import { BottomSheet, CenterDialog, DatePickerSheet } from '../../src/components/ui';
import { TransactionRow } from '../../src/components/ui';
import { RecordSheet } from '../../src/components/RecordSheet';
import { PasswordModal } from '../../src/components/PasswordModal';
import { ConfirmService, ToastService } from '../../src/services/feedback';

type TimeFilter = 'day' | 'week' | 'month' | 'year' | 'all' | 'custom';
type TypeFilter = 'all' | 'income' | 'expense';

const TIME_LABEL: Record<TimeFilter, string> = {
  day: '今日', week: '本周', month: '本月', year: '本年', all: '全部', custom: '自定义',
};

export default function RecordsScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ categoryId?: string; transactionId?: string }>();
  const { categories, deleteTransactions, settings, transactions: storeTransactions } = useAppStore();

  const [timeFilter, setTimeFilter] = useState<TimeFilter>('month');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(params.categoryId ?? null);
  const [searchText, setSearchText] = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [customStart, setCustomStart] = useState<Date | null>(null);
  const [customEnd, setCustomEnd] = useState<Date | null>(null);
  const [customPick, setCustomPick] = useState<'start' | 'end' | null>(null);
  const [prevFilter, setPrevFilter] = useState<TimeFilter>('month');

  const [actionTarget, setActionTarget] = useState<Transaction | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [passwordState, setPasswordState] = useState<{ pending: () => void } | null>(null);
  const [passwordError, setPasswordError] = useState(false);

  const categoryMap = useMemo(() => new Map(categories.map(x => [x.id, x])), [categories]);

  useEffect(() => {
    if (!params.transactionId) return;
    const transaction = storeTransactions.find(item => item.id === params.transactionId);
    if (transaction) setActionTarget(transaction);
    router.setParams({ transactionId: '' });
  }, [params.transactionId, storeTransactions, router]);

  useEffect(() => {
    if (params.categoryId) {
      setSelectedCategory(params.categoryId);
      router.setParams({ categoryId: '' });
    }
  }, [params.categoryId, router]);

  function clearFilters() {
    setTimeFilter('all');
    setCustomStart(null);
    setCustomEnd(null);
    setSelectedCategory(null);
    setTypeFilter('all');
    setSearchText('');
    setShowFilter(false);
  }

  const filtered = useMemo(() => {
    let start: number | undefined;
    let end: number | undefined;
    if (timeFilter === 'custom' && customStart && customEnd) {
      start = new Date(customStart.getFullYear(), customStart.getMonth(), customStart.getDate()).getTime();
      end = new Date(customEnd.getFullYear(), customEnd.getMonth(), customEnd.getDate(), 23, 59, 59, 999).getTime();
    } else if (timeFilter !== 'all' && timeFilter !== 'custom') {
      const range = getDateRange(timeFilter);
      start = range.start;
      end = range.end;
    }
    const kw = searchText.trim().toLowerCase();
    return storeTransactions
      .filter(t => {
        if (start !== undefined && t.date < start) return false;
        if (end !== undefined && t.date > end) return false;
        if (typeFilter !== 'all' && t.type !== typeFilter) return false;
        if (selectedCategory && t.categoryId !== selectedCategory) return false;
        if (kw) {
          const inNote = (t.note || '').toLowerCase().includes(kw);
          const inCategory = (categoryMap.get(t.categoryId)?.name ?? t.categoryName).toLowerCase().includes(kw);
          const inTags = (t.tags || []).some(tag => tag.toLowerCase().includes(kw));
          if (!inNote && !inCategory && !inTags) return false;
        }
        return true;
      })
      .sort((a, b) => b.date - a.date || b.createdAt - a.createdAt);
  }, [storeTransactions, timeFilter, typeFilter, selectedCategory, customStart, customEnd, searchText, categoryMap]);

  // 分组（含中文星期）
  const grouped = useMemo(() => {
    const groups: { key: string; label: string; sub: string; income: number; expense: number; items: Transaction[] }[] = [];
    const index = new Map<string, number>();
    for (const t of filtered) {
      const d = new Date(t.date);
      const key = format(d, 'yyyy-MM-dd');
      let gi = index.get(key);
      if (gi === undefined) {
        gi = groups.length;
        index.set(key, gi);
        groups.push({
          key,
          label: format(d, 'M月d日', { locale: zhCN }),
          sub: format(d, 'EEEE', { locale: zhCN }),
          income: 0,
          expense: 0,
          items: [],
        });
      }
      const g = groups[gi];
      if (t.type === 'income') g.income += t.amount;
      else g.expense += t.amount;
      g.items.push(t);
    }
    return groups;
  }, [filtered]);

  const rangeSummary = useMemo(() => {
    let income = 0, expense = 0;
    for (const t of filtered) {
      if (t.type === 'income') income += t.amount;
      else expense += t.amount;
    }
    return { income, expense };
  }, [filtered]);

  const askPasswordThen = useCallback((action: () => void) => {
    PasswordManager.hasPassword().then(has => {
      if (!has) {
        action();
      } else {
        setPasswordError(false);
        setPasswordState({ pending: action });
      }
    });
  }, []);

  const handleDelete = useCallback((t: Transaction) => {
    setActionTarget(null);
    ConfirmService.confirm({
      title: '删除这笔账单？',
      message: `${formatCurrency(t.amount)} · 删除后无法恢复。`,
      confirmText: '删除',
      destructive: true,
    }).then(ok => {
      if (!ok) return;
      askPasswordThen(async () => {
        await deleteTransactions([t.id]);
        ToastService.show('账单已删除', 'success');
      });
    });
  }, [askPasswordThen, deleteTransactions]);

  const handleEdit = useCallback((t: Transaction) => {
    setActionTarget(null);
    askPasswordThen(() => { setEditing(t); setSheetOpen(true); });
  }, [askPasswordThen]);

  const pickCustomStart = (r: { year: number; month: number; day: number }) => {
    const d = new Date(r.year, r.month, r.day);
    setCustomStart(d);
    setCustomEnd(null);
    setTimeFilter('custom');
    setCustomPick('end');
  };

  const pickCustomEnd = (r: { year: number; month: number; day: number }) => {
    const d = new Date(r.year, r.month, r.day);
    const start = customStart ?? d;
    setCustomEnd(d < start ? start : d);
    setCustomStart(d < start ? d : start);
    setCustomPick(null);
  };

  const listData = useMemo(
    () => grouped.flatMap(g => [{ type: 'header' as const, group: g }, ...g.items.map(t => ({ type: 'tx' as const, tx: t }))]),
    [grouped]
  );

  const renderItem = useCallback(({ item }: { item: (typeof listData)[number] }) => {
    if (item.type === 'header') {
      const g = item.group;
      return (
        <View style={[styles.dateHeader, { paddingHorizontal: spacing.xs }]}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text style={{ fontSize: fontSize.md, fontWeight: fontWeight.semibold, color: c.text }}>{g.label}</Text>
            <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }}>{g.sub}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            {g.income > 0 && <Text style={{ fontSize: fontSize.xs, color: c.income }}>收 {formatCurrency(g.income)}</Text>}
            {g.expense > 0 && <Text style={{ fontSize: fontSize.xs, color: c.text }}>支 {formatCurrency(g.expense)}</Text>}
          </View>
        </View>
      );
    }
    const t = item.tx;
    return (
      <View key={t.id}>
        <TransactionRow
          transaction={t}
          categoryName={categoryMap.get(t.categoryId)?.name}
          categoryIcon={categoryMap.get(t.categoryId)?.icon}
          onPress={() => setActionTarget(t)}
        />
      </View>
    );
  }, [c, categoryMap]);

  const activeFilterCount =
    (typeFilter !== 'all' ? 1 : 0) + (selectedCategory ? 1 : 0) + (searchText.trim() ? 1 : 0);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.bg }]} edges={['top']}>
      {/* 顶部：时间片 + 搜索 + 筛选 */}
      <View style={[styles.header, { backgroundColor: c.bg, borderBottomColor: c.border }]}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={Object.keys(TIME_LABEL) as TimeFilter[]}
          keyExtractor={i => i}
          style={{ flexGrow: 0 }}
          renderItem={({ item }) => {
            const activeLabel =
              item === 'custom' && customStart && customEnd
                ? `${format(customStart, 'M.d')}~${format(customEnd, 'M.d')}`
                : TIME_LABEL[item];
            return (
              <View style={{ marginRight: spacing.sm }}>
                <Chip
                  label={activeLabel}
                  active={timeFilter === item}
                  onPress={() => {
                    if (item === 'custom') {
                      setPrevFilter(timeFilter === 'custom' ? 'month' : timeFilter);
                      setCustomPick('start');
                    } else {
                      setTimeFilter(item);
                    }
                  }}
                />
              </View>
            );
          }}
        />
        <View style={styles.searchRow}>
          <View style={[styles.searchBox, { backgroundColor: c.surface }]}>
            <Ionicons name="search" size={16} color={c.textTertiary} />
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="搜索备注、分类、标签"
              placeholderTextColor={c.textTertiary}
              style={[styles.searchInput, { color: c.text }]}
              returnKeyType="search"
            />
            {searchText ? (
              <IconButton name="close-circle" size={16} color={c.textTertiary} onPress={() => setSearchText('')} />
            ) : null}
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="筛选账单"
            onPress={() => setShowFilter(true)}
            style={[styles.filterBtn, { backgroundColor: c.surface, borderColor: activeFilterCount ? c.primary : 'transparent' }]}
          >
            <Ionicons name="filter" size={17} color={activeFilterCount ? c.primary : c.textSecondary} />
            {activeFilterCount > 0 && (
              <View style={[styles.filterDot, { backgroundColor: c.primary }]}>
                <Text style={{ fontSize: 9, color: c.onPrimary }}>{activeFilterCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
        {(selectedCategory || typeFilter !== 'all') && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
          {typeFilter !== 'all' && <Chip label={`${typeFilter === 'income' ? '收入' : '支出'} ×`} active onPress={() => setTypeFilter('all')} />}
          {selectedCategory && <Chip label={`${categoryMap.get(selectedCategory)?.name ?? '历史分类'} ×`} active onPress={() => setSelectedCategory(null)} />}
        </View>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.xs, paddingTop: spacing.xs }}>
          <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }}>
            共 {filtered.length} 笔 · 收 {formatCurrency(rangeSummary.income)} · 支 {formatCurrency(rangeSummary.expense)}
          </Text>
        </View>
      </View>

      <FlatList
        data={listData}
        keyExtractor={(item, i) => (item.type === 'header' ? `h${item.group.key}` : `t${item.tx.id}`)}
        renderItem={renderItem}
        contentContainerStyle={styles.listContent}
        initialNumToRender={14}
        windowSize={10}
        ListEmptyComponent={
          storeTransactions.length > 0 ? (
            <EmptyState icon="search-outline" title="没有符合条件的账单" description="可以更换关键词或时间范围。" actionTitle="查看全部账单" onAction={clearFilters} />
          ) : (
            <EmptyState
              icon="receipt-outline"
              title={TIME_LABEL[timeFilter] === '全部' ? '还没有账单' : `${TIME_LABEL[timeFilter]}没有账单`}
              description="记录第一笔生活开销，这里就会开始形成你的消费记录。"
            />
          )
        }
      />

      {/* 时间选择（自定义区间：先选开始，再选结束） */}
      <DatePickerSheet
        visible={customPick === 'start'}
        title="选择开始日期"
        initial={customStart ?? undefined}
        onClose={() => {
          setCustomPick(null);
          if (!customEnd) setTimeFilter(prevFilter);
        }}
        onConfirm={pickCustomStart}
      />
      <DatePickerSheet
        visible={customPick === 'end'}
        title="选择结束日期"
        initial={customEnd ?? customStart ?? undefined}
        onClose={() => {
          setCustomPick(null);
          if (!customEnd && customStart) setCustomEnd(customStart);
        }}
        onConfirm={pickCustomEnd}
      />

      {/* 筛选弹窗 */}
      <CenterDialog visible={showFilter} onClose={() => setShowFilter(false)} title="筛选">
        <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: 6 }}>类型</Text>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          {(['all', 'income', 'expense'] as TypeFilter[]).map(t => (
            <Chip key={t} label={t === 'all' ? '全部' : t === 'income' ? '收入' : '支出'} active={typeFilter === t} onPress={() => setTypeFilter(t)} />
          ))}
        </View>
        <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: 6 }}>分类（全部 {categories.length} 个）</Text>
        <FlatList
          data={[{ id: '', name: '全部分类', icon: '🔘' } as any, ...categories]}
          keyExtractor={(x: any) => x.id || 'all'}
          numColumns={3}
          style={{ maxHeight: 260 }}
          renderItem={({ item }: { item: any }) => (
            <View style={{ width: '33.3%', padding: 4 }}>
              <Chip
                label={item.name}
                icon={item.icon}
                active={item.id ? selectedCategory === item.id : !selectedCategory}
                onPress={() => setSelectedCategory(item.id || null)}
              />
            </View>
          )}
        />
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
          <Button title="清除筛选" variant="secondary" style={{ flex: 1 }} onPress={clearFilters} />
          <Button title="应用" style={{ flex: 1 }} onPress={() => setShowFilter(false)} />
        </View>
      </CenterDialog>

      {/* 账单操作（点击行弹出，触控区域大） */}
      <BottomSheet visible={!!actionTarget} onClose={() => setActionTarget(null)} title="账单详情" maxHeight="70%">
        {actionTarget ? (
          <View>
            <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.semibold, color: c.text, marginBottom: 2 }}>
              {(categoryMap.get(actionTarget.categoryId)?.name ?? actionTarget.categoryName)}
              {'  '}
              <Text style={{ fontSize: fontSize.md, fontWeight: fontWeight.bold, color: actionTarget.type === 'income' ? c.income : c.text }}>
                {actionTarget.type === 'income' ? '+' : '-'}{formatCurrency(actionTarget.amount)}
              </Text>
            </Text>
            <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: spacing.md }}>
              {format(actionTarget.date, 'yyyy年M月d日 EEEE HH:mm', { locale: zhCN })}
              {actionTarget.note ? ` · ${actionTarget.note}` : ''}
            </Text>
            <Button title="编辑这笔账单" variant="secondary" icon="create-outline" onPress={() => handleEdit(actionTarget)} style={{ marginBottom: spacing.sm }} />
            <Button title="删除" variant="danger" icon="trash-outline" onPress={() => handleDelete(actionTarget)} />
          </View>
        ) : null}
      </BottomSheet>

      <RecordSheet visible={sheetOpen} editing={editing} onClose={() => { setSheetOpen(false); setEditing(null); }} />

      <PasswordModal
        visible={!!passwordState}
        title="验证操作密码"
        message="请输入操作密码以继续操作"
        isError={passwordError}
        errorMessage="密码错误，请重试"
        onClose={() => setPasswordState(null)}
        onConfirm={async (pwd: string) => {
          const ok = await PasswordManager.verifyPassword(pwd);
          if (ok) {
            setPasswordState(null);
            setPasswordError(false);
            passwordState?.pending();
          } else {
            setPasswordError(true);
          }
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
  },
  searchRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
    alignItems: 'center',
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: fontSize.md,
    paddingVertical: 0,
  },
  filterBtn: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  filterDot: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  dateHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: 4,
  },
});
