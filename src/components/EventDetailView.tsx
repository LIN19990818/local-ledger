import React, { useState, useCallback, useEffect } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useAppStore } from '../store';
import { EventRepository, EventLogRepository, TransactionRepository } from '../database/repository';
import { NotificationService } from '../services/NotificationService';
import { TrackedEvent, Transaction } from '../types';
import { useTheme, spacing, radius, fontSize, fontWeight, shadow } from '../theme';
import { formatCurrency, formatDate } from '../utils/helpers';
import { Card, SectionHeader, Button, IconButton, Input, EmptyState } from './ui';
import { BottomSheet, DateQuickBar, DatePickerSheet } from './ui';
import { ConfirmService, ToastService } from '../services/feedback';

/**
 * 事件详情视图（共享组件）。
 * Android: 由 app/event/[id].tsx 路由承载；Web: 由事件 Tab 内覆盖层承载
 * （Web 端 react-navigation push 后的屏幕存在不响应指针事件的问题，故在 Tab 内以覆盖层实现）。
 */
export function EventDetailView({ id, onBack }: { id: string; onBack?: () => void }) {
  const { c } = useTheme();
  const { eventLogs, refreshEventLogs, addEventLog, deleteEventLog, deleteEvent } = useAppStore();

  const [event, setEvent] = useState<TrackedEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [showLog, setShowLog] = useState(false);
  const [stats, setStats] = useState<{ count: number; avgInterval: number; totalAmount: number }>({ count: 0, avgInterval: 0, totalAmount: 0 });
  const [recentTransactions, setRecentTransactions] = useState<Transaction[]>([]);

  const loadData = useCallback(async () => {
    if (!id) return;
    const ev = await EventRepository.getById(id);
    setEvent(ev);
    if (ev) {
      await refreshEventLogs(id);
      setStats(await EventLogRepository.getStats(id));
    }
    setLoading(false);
  }, [id, refreshEventLogs]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    (async () => {
      const now = Date.now();
      const txs = await TransactionRepository.getAll({ startDate: now - 7 * 86400000, endDate: now, limit: 50 });
      setRecentTransactions(txs);
    })();
  }, []);

  const handleDeleteEvent = useCallback(() => {
    if (!event) return;
    ConfirmService.confirm({
      title: `删除「${event.name}」？`,
      message: '所有历史记录将一并删除，此操作无法撤销。',
      confirmText: '删除',
      destructive: true,
    }).then(async ok => {
      if (!ok || !event) return;
      await NotificationService.cancelEventReminder(event.id);
      await deleteEvent(event.id);
      if (onBack) onBack();
    });
  }, [event, deleteEvent, onBack]);

  const handleDeleteLog = useCallback((logId: string) => {
    if (!event) return;
    ConfirmService.confirm({
      title: '删除这条记录？',
      message: '仅删除这条事件发生记录，不影响账单。',
      confirmText: '删除',
      destructive: true,
    }).then(async ok => {
      if (!ok || !event) return;
      await deleteEventLog(logId, event.id);
      setStats(await EventLogRepository.getStats(event.id));
      ToastService.show('记录已删除', 'success');
    });
  }, [event, deleteEventLog]);

  const lastLog = eventLogs[0];
  const daysSince = lastLog ? Math.floor((Date.now() - lastLog.occurredAt) / 86400000) : null;

  if (loading) {
    return <View style={[styles.center, { backgroundColor: c.bg }]}><ActivityIndicator color={c.primary} /></View>;
  }

  if (!event) {
    return (
      <View style={[styles.center, { backgroundColor: c.bg }]}>
        <EmptyState icon="help-circle-outline" title="事件不存在" description="它可能已被删除。" actionTitle="返回" onAction={() => onBack?.()} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: c.bg }]}>
      {/* 返回行（Web 覆盖层 / 详情页均需要显式返回按钮） */}
      {onBack ? (
        <View style={[styles.backRow, { backgroundColor: c.header, borderBottomColor: c.border }]}>
          <IconButton name="arrow-back" size={22} onPress={onBack} accessibilityLabel="返回" />
          <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.semibold, color: c.text, flex: 1, textAlign: 'center' }}>事件详情</Text>
          <View style={{ width: 38 }} />
        </View>
      ) : null}
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            <View style={[styles.iconBox, { backgroundColor: c.surface }]}>
              <Text style={{ fontSize: 28 }}>{event.icon}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: fontSize.xl, fontWeight: fontWeight.bold, color: c.text }}>{event.name}</Text>
              <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 2 }}>
                {event.suggestedIntervalDays ? `建议间隔 ${event.suggestedIntervalDays} 天` : '仅记录'}
              </Text>
            </View>
            <IconButton name="trash-outline" size={19} color={c.danger} onPress={handleDeleteEvent} accessibilityLabel="删除事件" />
          </View>

          <View style={[styles.lastBox, { backgroundColor: c.surface, marginTop: spacing.md }]}>
            {lastLog ? (
              <>
                <Text style={{ fontSize: fontSize.sm, color: c.textSecondary }}>上次记录</Text>
                <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.semibold, color: c.text, marginTop: 2 }}>
                  {format(lastLog.occurredAt, 'yyyy年M月d日', { locale: zhCN })}
                </Text>
                <Text style={{ fontSize: fontSize.sm, color: c.textTertiary, marginTop: 2 }}>{daysSince} 天前</Text>
              </>
            ) : (
              <Text style={{ fontSize: fontSize.md, color: c.textSecondary }}>暂无记录，点击下方按钮开始</Text>
            )}
          </View>

          <Button title="记录一次" size="lg" icon="add" onPress={() => setShowLog(true)} style={{ marginTop: spacing.md }} />
        </Card>

        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
          <Card style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontSize: fontSize.xl, fontWeight: fontWeight.bold, color: c.text }}>{stats.count}</Text>
            <Text style={{ fontSize: fontSize.xs, color: c.textSecondary, marginTop: 2 }}>总次数</Text>
          </Card>
          <Card style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontSize: fontSize.xl, fontWeight: fontWeight.bold, color: c.text }}>{stats.avgInterval || '-'}</Text>
            <Text style={{ fontSize: fontSize.xs, color: c.textSecondary, marginTop: 2 }}>平均间隔(天)</Text>
          </Card>
          <Card style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ fontSize: fontSize.xl, fontWeight: fontWeight.bold, color: c.text }}>
              {stats.totalAmount > 0 ? formatCurrency(stats.totalAmount) : '-'}
            </Text>
            <Text style={{ fontSize: fontSize.xs, color: c.textSecondary, marginTop: 2 }}>总花费</Text>
          </Card>
        </View>

        <View style={{ marginTop: spacing.md }}>
          <SectionHeader title="历史记录" />
          {eventLogs.length === 0 ? (
            <Card>
              <Text style={{ fontSize: fontSize.sm, color: c.textTertiary, textAlign: 'center', paddingVertical: spacing.md }}>
                暂无历史记录
              </Text>
            </Card>
          ) : (
            eventLogs.map(log => (
              <Card key={log.id} style={{ marginBottom: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flex: 1, marginRight: spacing.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                      <Text style={{ fontSize: fontSize.md, fontWeight: fontWeight.semibold, color: c.text }}>
                        {format(log.occurredAt, 'yyyy年M月d日 EEEE', { locale: zhCN })}
                      </Text>
                      {log.amount > 0 ? (
                        <Text style={{ fontSize: fontSize.sm, fontWeight: fontWeight.semibold, color: c.expense }}>
                          {formatCurrency(log.amount)}
                        </Text>
                      ) : null}
                    </View>
                    {log.note ? <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 2 }}>{log.note}</Text> : null}
                    {log.linkedTransactionId ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4 }}>
                        <Ionicons name="link" size={11} color={c.primary} />
                        <Text style={{ fontSize: fontSize.xs, color: c.primary }}>已关联交易</Text>
                      </View>
                    ) : null}
                  </View>
                  <IconButton name="close" size={15} color={c.textTertiary} onPress={() => handleDeleteLog(log.id)} accessibilityLabel="删除这条记录" />
                </View>
              </Card>
            ))
          )}
        </View>
      </ScrollView>

      <EventLogSheet
        visible={showLog}
        event={event}
        recentTransactions={recentTransactions}
        onClose={() => setShowLog(false)}
        onSaved={async () => {
          setShowLog(false);
          await refreshEventLogs(event.id);
          setStats(await EventLogRepository.getStats(event.id));
          await NotificationService.scheduleEventReminder(event);
        }}
      />
    </View>
  );
}

// ---------- 记录一次 ----------
export function EventLogSheet({
  visible, event, recentTransactions, onClose, onSaved,
}: {
  visible: boolean;
  event: TrackedEvent;
  recentTransactions: Transaction[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { c } = useTheme();
  const { addEventLog } = useAppStore();
  const [occurredAt, setOccurredAt] = useState(new Date());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [linkedId, setLinkedId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (visible) {
      setOccurredAt(new Date());
      setAmount(''); setNote(''); setLinkedId(null); setError(null);
    }
  }, [visible]);

  const linkedTx = recentTransactions.find(t => t.id === linkedId);

  const handleSave = async () => {
    // 金额必填：留空禁止提交（文案明确允许 0 表示无花费）
    const num = parseFloat(amount);
    if (amount.trim() === '' || isNaN(num) || num < 0) {
      setError('金额必填（可填 0 表示无花费）');
      return;
    }
    setSaving(true);
    try {
      await addEventLog({
        eventId: event.id,
        occurredAt: occurredAt.getTime(),
        note: note.trim(),
        amount: num,
        linkedTransactionId: linkedId,
      });
      onSaved();
    } catch {
      setError('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title={`记录「${event.name}」`} footer={
      <Button title={saving ? '保存中…' : '保存记录'} size="lg" onPress={handleSave} disabled={saving} />
    }>
        <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: 6 }}>发生时间</Text>
        <DateQuickBar value={occurredAt} onChange={setOccurredAt} />
        <TouchableOpacity style={{ marginTop: spacing.sm }} onPress={() => setShowPicker(true)}>
          <Text style={{ fontSize: fontSize.sm, color: c.primary }}>
            当前：{format(occurredAt, 'yyyy年M月d日 EEEE HH:mm', { locale: zhCN })}（点此选更早日期）
          </Text>
        </TouchableOpacity>

        <View style={{ marginTop: spacing.md }}>
          <Input
            label="金额（必填，可填 0 表示无花费）"
            value={amount}
            onChangeText={v => { setAmount(v); setError(null); }}
            placeholder="0.00"
            keyboardType="decimal-pad"
            error={!!error}
          />
        </View>
        {error ? <Text style={{ fontSize: fontSize.sm, color: c.danger, marginTop: 6 }}>{error}</Text> : null}

        <View style={{ marginTop: spacing.sm }}>
          <Input label="备注（可选）" value={note} onChangeText={setNote} placeholder="如：在小区门口理发店" maxLength={100} multiline />
        </View>

        <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: spacing.md, marginBottom: 6 }}>关联交易（可选，仅记录关联，不会重复记账）</Text>
        {linkedTx ? (
          <View style={[styles.linkCard, { backgroundColor: c.surface }]}>
            <Text style={{ flex: 1, fontSize: fontSize.sm, color: c.text }}>
              {linkedTx.categoryIcon} {linkedTx.categoryName} {formatCurrency(linkedTx.amount)}
            </Text>
            <IconButton name="close-circle" size={17} color={c.textTertiary} onPress={() => setLinkedId(null)} accessibilityLabel="取消关联" />
          </View>
        ) : (
          <>
            {recentTransactions.slice(0, 8).map(tx => (
              <TouchableOpacity
                key={tx.id}
                style={[styles.linkCard, { backgroundColor: c.surface, marginBottom: 6 }]}
                onPress={() => {
                  setLinkedId(tx.id);
                  if (!amount) setAmount(String(tx.amount));
                }}
              >
                <Text style={{ flex: 1, fontSize: fontSize.sm, color: c.text }} numberOfLines={1}>
                  {tx.categoryIcon} {tx.categoryName} · {formatDate(tx.date, 'M月d日')}
                </Text>
                <Text style={{ fontSize: fontSize.sm, fontWeight: fontWeight.medium, color: c.text }}>{formatCurrency(tx.amount)}</Text>
              </TouchableOpacity>
            ))}
            {recentTransactions.length === 0 ? (
              <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }}>最近 7 天没有账单</Text>
            ) : null}
          </>
        )}

      <DatePickerSheet visible={showPicker} onClose={() => setShowPicker(false)} initial={occurredAt}
        onConfirm={({year,month,day}) => { setOccurredAt(new Date(year,month,day,occurredAt.getHours(),occurredAt.getMinutes())); setShowPicker(false); }} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  content: {
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  iconBox: {
    width: 52,
    height: 52,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lastBox: {
    borderRadius: radius.md,
    padding: spacing.md,
  },
  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
});
