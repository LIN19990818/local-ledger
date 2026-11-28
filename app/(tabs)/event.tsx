import React, { useState, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, TextInput, RefreshControl, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { format } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import { useAppStore } from '../../src/store';
import { EventLogRepository } from '../../src/database/repository';
import { NotificationService } from '../../src/services/NotificationService';
import { TrackedEvent } from '../../src/types';
import { Platform } from 'react-native';
import { EventDetailView, EventLogSheet } from '../../src/components/EventDetailView';
import { useTheme, spacing, radius, fontSize, fontWeight, shadow } from '../../src/theme';
import { formatDate } from '../../src/utils/helpers';
import { Button, EmptyState, Badge, IconButton, Input } from '../../src/components/ui';
import { BottomSheet } from '../../src/components/ui';
import { ConfirmService, ToastService } from '../../src/services/feedback';

const PRESET_EVENTS: Omit<TrackedEvent, 'id' | 'createdAt' | 'updatedAt'>[] = [
  { name: '剪头发', icon: '💇', suggestedIntervalDays: 30, notifyEnabled: false, sortOrder: 0 },
  { name: '换牙刷', icon: '🪥', suggestedIntervalDays: 90, notifyEnabled: false, sortOrder: 1 },
  { name: '体检', icon: '🏥', suggestedIntervalDays: 365, notifyEnabled: false, sortOrder: 2 },
  { name: '汽车保养', icon: '🚗', suggestedIntervalDays: 180, notifyEnabled: false, sortOrder: 3 },
  { name: '宠物驱虫', icon: '🐶', suggestedIntervalDays: 30, notifyEnabled: false, sortOrder: 4 },
  { name: '换滤芯', icon: '🌿', suggestedIntervalDays: 90, notifyEnabled: false, sortOrder: 5 },
];

const EVENT_ICONS = ['💇', '🪥', '🏥', '🚗', '🐶', '🌿', '💊', '📚', '🏠', '📱', '🎮', '🛒', '💼', '⏰', '📌', '✂️'];

interface EventWithStatus extends TrackedEvent {
  lastLogAt: number | null;
  daysSince: number | null;
  status: 'overdue' | 'soon' | 'ok' | 'none';
}

export default function EventListScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const { trackedEvents, refreshTrackedEvents, addEvent } = useAppStore();
  const [events, setEvents] = useState<EventWithStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showPreset, setShowPreset] = useState(false);
  // Web 覆盖层：当前打开详情的事件 id（null = 列表）
  const [webDetailId, setWebDetailId] = useState<string | null>(null);
  // 列表直接记录：当前正在记录的事件
  const [logEvent, setLogEvent] = useState<TrackedEvent | null>(null);

  // 批量查询最近记录（替代逐事件 N+1 查询）
  const loadStatuses = useCallback(async () => {
    const lastLogs = await EventLogRepository.getLastLogs(trackedEvents.map(e => e.id));
    const result = trackedEvents.map(event => {
      const lastLog = lastLogs[event.id] ?? null;
      const daysSince = lastLog ? Math.floor((Date.now() - lastLog.occurredAt) / 86400000) : null;
      let status: EventWithStatus['status'] = 'none';
      if (daysSince !== null && event.suggestedIntervalDays) {
        if (daysSince >= event.suggestedIntervalDays) status = 'overdue';
        else if (daysSince >= event.suggestedIntervalDays * 0.8) status = 'soon';
        else status = 'ok';
      } else if (daysSince !== null) {
        status = 'ok';
      }
      return { ...event, lastLogAt: lastLog?.occurredAt ?? null, daysSince, status };
    });
    setEvents(result);
  }, [trackedEvents]);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        setLoading(true);
        await refreshTrackedEvents();
        setLoading(false);
      })();
    }, [refreshTrackedEvents])
  );

  useFocusEffect(
    useCallback(() => {
      if (trackedEvents.length > 0) {
        loadStatuses();
      } else {
        setEvents([]);
      }
    }, [trackedEvents, loadStatuses])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshTrackedEvents();
    await loadStatuses();
    setRefreshing(false);
  }, [refreshTrackedEvents, loadStatuses]);

  const addingPreset = useRef(false);
  async function addPreset(preset: typeof PRESET_EVENTS[number]) {
    if (addingPreset.current || trackedEvents.some(event => event.name === preset.name)) return;
    addingPreset.current = true;
    try {
      await addEvent(preset);
      ToastService.show(`已添加「${preset.name}」`, 'success');
      setShowPreset(false);
    } catch {
      ToastService.show('添加失败，请重试', 'error');
    } finally {
      addingPreset.current = false;
    }
  }

  const statusBadge = (status: EventWithStatus['status'], daysSince: number | null, interval: number | null) => {
    switch (status) {
      case 'overdue': {
        const overdueDays = interval && daysSince !== null ? daysSince - interval : 0;
        return <Badge text={overdueDays > 0 ? `超期 ${overdueDays} 天` : '已到期'} tone="danger" />;
      }
      case 'soon': return <Badge text="即将到期" tone="warning" />;
      case 'ok': return <Badge text="正常" tone="income" />;
      default: return <Badge text="未记录" tone="neutral" />;
    }
  };

  const renderItem = useCallback(({ item }: { item: EventWithStatus }) => (
    <View style={[styles.card, { backgroundColor: c.card, ...shadow.card }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={[styles.iconBox, { backgroundColor: c.surface }]}>
          <Text style={{ fontSize: 24 }}>{item.icon}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.semibold, color: c.text }}>{item.name}</Text>
          <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 2 }}>
            {item.suggestedIntervalDays ? `建议间隔 ${item.suggestedIntervalDays} 天` : '仅记录'}
          </Text>
        </View>
        {statusBadge(item.status, item.daysSince, item.suggestedIntervalDays)}
        <IconButton name="chevron-forward" size={16} color={c.textTertiary} onPress={() => (Platform.OS === "web" ? setWebDetailId(item.id) : router.push(`/event/${item.id}` as any))} />
      </View>
      {item.daysSince !== null && <Text style={{ color: c.text, fontSize: fontSize.xxl, fontWeight: fontWeight.semibold, marginTop: spacing.sm }}>
        {item.daysSince === 0 ? '今天已记录' : `距上次 ${item.daysSince} 天`}
      </Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: c.border }}>
        <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, flex: 1 }}>
          {item.lastLogAt
            ? `上次：${format(item.lastLogAt, 'yyyy年M月d日', { locale: zhCN })}`
            : '暂无记录'}
        </Text>
        {item.notifyEnabled ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <Ionicons name="notifications" size={11} color={c.primary} />
            <Text style={{ fontSize: fontSize.xs, color: c.primary }}>提醒</Text>
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
        <Button title="记录一次" variant="secondary" icon="add" style={{ flex: 1 }} onPress={() => setLogEvent(item)} />
      </View>
    </View>
  ), [c, router]);

  if (loading) {
    return <View style={[styles.center, { backgroundColor: c.bg }]}><Text style={{ color: c.textTertiary }}>加载中…</Text></View>;
  }

  return (
    <View style={[styles.container, { backgroundColor: c.bg }]}>
      <FlatList
        data={events}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[c.primary]} tintColor={c.primary} />}
        ListEmptyComponent={
          <View style={{ gap: spacing.sm, paddingVertical: spacing.lg }}>
            <Text style={{ color: c.text, fontWeight: fontWeight.semibold, fontSize: fontSize.xl }}>想记住哪件事的间隔？</Text>
            <Text style={{ color: c.textSecondary, marginBottom: spacing.sm }}>选择一个事件，记录上次发生的时间。</Text>
            {PRESET_EVENTS.slice(0, 2).map(preset => <Button key={preset.name}
              title={`添加${preset.name}　·　${preset.suggestedIntervalDays} 天`} variant="secondary"
              onPress={() => void addPreset(preset)} />)}
            <Button title="更多模板" variant="ghost" onPress={() => setShowPreset(true)} />
            <Button title="自定义事件" variant="ghost" onPress={() => setShowAdd(true)} />
          </View>
        }
        ListHeaderComponent={
          events.length > 0 ? (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginBottom: spacing.sm }}>
              <Button title="管理" variant="ghost" icon="settings-outline" onPress={() => router.push('/event/manage' as any)} />
              <Button title="新建" variant="ghost" icon="add" onPress={() => setShowAdd(true)} />
            </View>
          ) : null
        }
      />

      {/* 悬浮新建 */}
      {events.length > 0 ? (
        <View style={styles.fabWrap}>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <View style={[styles.fab, { backgroundColor: c.card, ...shadow.floating }]}>
              <IconButton name="settings-outline" size={22} color={c.textSecondary} onPress={() => router.push('/event/manage' as any)} accessibilityLabel="管理事件" />
            </View>
            <View style={[styles.fab, { backgroundColor: c.primary, ...shadow.floating }]}>
              <IconButton name="add" size={26} color={c.onPrimary} onPress={() => setShowAdd(true)} accessibilityLabel="新建事件" />
            </View>
          </View>
        </View>
      ) : null}

      {/* Web：事件详情覆盖层（替代路由 push） */}
      {Platform.OS === 'web' && webDetailId ? (
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 10 }}>
          <EventDetailView id={webDetailId} onBack={() => setWebDetailId(null)} />
        </View>
      ) : null}

      {/* 列表快速记录弹窗 */}
      {logEvent ? (
        <EventLogSheet
          visible={!!logEvent}
          event={logEvent}
          recentTransactions={[]}
          onClose={() => setLogEvent(null)}
          onSaved={async () => {
            setLogEvent(null);
            await refreshTrackedEvents();
            await loadStatuses();
          }}
        />
      ) : null}

      <AddEventSheet visible={showAdd} onClose={() => setShowAdd(false)} onSaved={async () => { setShowAdd(false); await refreshTrackedEvents(); }} />

      <BottomSheet visible={showPreset} onClose={() => setShowPreset(false)} title="从模板添加">
        <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: spacing.md }}>
          选择常用事件快速创建，已添加的模板不可重复添加。
        </Text>
        <View style={styles.presetGrid}>
          {PRESET_EVENTS.map(preset => {
            const exists = trackedEvents.some(e => e.name === preset.name);
            return (
              <TouchableOpacity
                key={preset.name}
                style={[styles.presetItem, { backgroundColor: c.surface }, exists && { opacity: 0.4 }]}
                disabled={exists}
                onPress={() => void addPreset(preset)}
              >
                <Text style={{ fontSize: 26 }}>{preset.icon}</Text>
                <Text style={{ fontSize: fontSize.sm, color: c.text, fontWeight: fontWeight.medium, marginTop: 4 }}>{preset.name}</Text>
                <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }}>{preset.suggestedIntervalDays}天</Text>
                {exists ? <Ionicons name="checkmark" size={12} color={c.income} style={{ position: 'absolute', top: 6, right: 8 }} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}

// ---------- 新建事件 ----------
function AddEventSheet({ visible, onClose, onSaved }: { visible: boolean; onClose: () => void; onSaved: () => void }) {
  const { c } = useTheme();
  const { addEvent } = useAppStore();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('📌');
  const [interval, setInterval] = useState('');
  const [notify, setNotify] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (visible) {
      setName(''); setIcon('📌'); setInterval(''); setNotify(false); setError(null);
    }
  }, [visible]);

  const handleSave = async () => {
    if (!name.trim()) { setError('请输入事件名称'); return; }
    const intervalNum = interval.trim() ? parseInt(interval, 10) : null;
    if (intervalNum !== null && (isNaN(intervalNum) || intervalNum <= 0)) { setError('间隔天数需为正整数'); return; }
    setSaving(true);
    try {
      const newEvent = await addEvent({
        name: name.trim(),
        icon,
        suggestedIntervalDays: intervalNum,
        notifyEnabled: notify,
        sortOrder: 0,
      });
      if (notify && intervalNum) {
        await NotificationService.requestPermissions();
        await NotificationService.scheduleEventReminder(newEvent);
      }
      onSaved();
    } catch {
      setError('保存失败，请重试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheet visible={visible} onClose={onClose} title="新建事件" footer={
      <Button title={saving ? '保存中…' : '保存'} size="lg" onPress={handleSave} disabled={saving} />
    }>
      <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: 6 }}>图标</Text>
      <View style={styles.presetGrid}>
        {EVENT_ICONS.map(ic => (
          <TouchableOpacity
            key={ic}
            style={[styles.iconOption, { backgroundColor: icon === ic ? c.primarySoft : c.surface }, icon === ic && { borderColor: c.primary, borderWidth: 1.5 }]}
            onPress={() => setIcon(ic)}
          >
            <Text style={{ fontSize: 20 }}>{ic}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={{ marginTop: spacing.md }}>
        <Input label="名称" value={name} onChangeText={setName} placeholder="如：剪头发" maxLength={20} error={!!error} />
      </View>
      <View style={{ marginTop: spacing.sm }}>
        <Input label="建议间隔天数（可选，留空则仅记录）" value={interval} onChangeText={setInterval} placeholder="如：30" keyboardType="numeric" maxLength={5} />
      </View>
      <TouchableOpacity style={styles.notifyRow} onPress={() => setNotify(!notify)}>
        <Ionicons name="notifications-outline" size={18} color={c.primary} />
        <Text style={{ flex: 1, fontSize: fontSize.md, color: c.text, marginLeft: 6 }}>到期推送提醒</Text>
        <View style={[styles.toggle, { backgroundColor: notify ? c.primary : c.border }]}>
          <View style={[styles.toggleThumb, notify && { alignSelf: 'flex-end' }]} />
        </View>
      </TouchableOpacity>
      {error ? (
        <Text style={{ fontSize: fontSize.sm, color: c.danger, marginTop: spacing.sm }}>{error}</Text>
      ) : null}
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
  list: {
    padding: spacing.md,
    paddingBottom: 120,
  },
  card: {
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabWrap: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.lg,
  },
  fab: {
    width: 48,
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  presetItem: {
    width: '30.5%',
    flexGrow: 1,
    aspectRatio: 0.95,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconOption: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: 'transparent',
  },
  notifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
  },
  toggle: {
    width: 42,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
});
