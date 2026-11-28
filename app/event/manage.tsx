import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Modal,
  TextInput,
  Pressable,
  Switch,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../../src/store';
import { NotificationService } from '../../src/services/NotificationService';
import { TrackedEvent } from '../../src/types';
import {
  spacing,
  radius as borderRadius,
  fontSize,
  shadow as shadows,
  useTheme,
  Palette,
} from '../../src/theme';
import { showAlert } from '../../src/utils/helpers';

export default function EventManageScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const styles = createStyles(c);
  const { trackedEvents, refreshTrackedEvents, updateEvent, deleteEvent } = useAppStore();
  const [editingEvent, setEditingEvent] = useState<TrackedEvent | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);

  useFocusEffect(
    useCallback(() => {
      refreshTrackedEvents();
    }, [refreshTrackedEvents])
  );

  const handleEdit = (event: TrackedEvent) => {
    setEditingEvent(event);
    setShowEditModal(true);
  };

  const handleDelete = (event: TrackedEvent) => {
    Alert.alert('删除事件', `确定删除「${event.name}」？所有历史记录将一并删除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '删除',
        style: 'destructive',
        onPress: async () => {
          await NotificationService.cancelEventReminder(event.id);
          await deleteEvent(event.id);
        },
      },
    ]);
  };

  const renderItem = ({ item }: { item: TrackedEvent }) => (
    <View style={styles.itemCard}>
      <View style={styles.itemHeader}>
        <Text style={styles.itemIcon}>{item.icon}</Text>
        <View style={styles.itemInfo}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.itemMeta}>
            {item.suggestedIntervalDays ? `每 ${item.suggestedIntervalDays} 天` : '仅记录'}
            {item.notifyEnabled ? ' · 推送' : ''}
          </Text>
        </View>
        <View style={styles.itemActions}>
          <TouchableOpacity style={styles.itemBtn} onPress={() => handleEdit(item)}>
            <Ionicons name="create-outline" size={18} color={c.primary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.itemBtn} onPress={() => handleDelete(item)}>
            <Ionicons name="trash-outline" size={18} color={c.danger} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={c.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>事件管理</Text>
        <View style={{ width: 24 }} />
      </View>

      {trackedEvents.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>暂无事件</Text>
        </View>
      ) : (
        <FlatList
          data={trackedEvents}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContainer}
        />
      )}

      <EditEventModal
        visible={showEditModal}
        event={editingEvent}
        onClose={() => {
          setShowEditModal(false);
          setEditingEvent(null);
        }}
        onSaved={async () => {
          setShowEditModal(false);
          setEditingEvent(null);
          await refreshTrackedEvents();
        }}
      />
    </SafeAreaView>
  );
}

interface EditEventModalProps {
  visible: boolean;
  event: TrackedEvent | null;
  onClose: () => void;
  onSaved: () => void;
}

function EditEventModal({ visible, event, onClose, onSaved }: EditEventModalProps) {
  const { c } = useTheme();
  const styles = createStyles(c);
  const { updateEvent } = useAppStore();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('📌');
  const [interval, setInterval] = useState('');
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    if (event) {
      setName(event.name);
      setIcon(event.icon);
      setInterval(event.suggestedIntervalDays ? String(event.suggestedIntervalDays) : '');
      setNotifyEnabled(event.notifyEnabled);
    }
  }, [event]);

  const ICONS = [
    '💇',
    '🪥',
    '🏥',
    '🚗',
    '🐶',
    '🌿',
    '💊',
    '📚',
    '🏠',
    '📱',
    '🎮',
    '🛒',
    '💼',
    '⏰',
    '📌',
    '✂️',
  ];

  const handleSave = async () => {
    if (!event) return;
    if (!name.trim()) {
      showAlert('提示', '请输入事件名称');
      return;
    }

    const intervalNum = interval.trim() ? parseInt(interval, 10) : null;
    if (intervalNum !== null && (isNaN(intervalNum) || intervalNum <= 0)) {
      showAlert('提示', '间隔天数需为正整数');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateEvent(event.id, {
        name: name.trim(),
        icon,
        suggestedIntervalDays: intervalNum,
        notifyEnabled,
      });

      if (updated) {
        if (notifyEnabled && intervalNum) {
          await NotificationService.requestPermissions();
          await NotificationService.scheduleEventReminder(updated);
        } else {
          await NotificationService.cancelEventReminder(updated.id);
        }
      }

      onSaved();
    } catch (error) {
      showAlert('错误', '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.modalOverlay} onPress={onClose}>
        <Pressable style={styles.modalContent} onPress={(e) => e.stopPropagation()}>
          <Text style={styles.modalTitle}>编辑事件</Text>

          <Text style={styles.label}>图标</Text>
          <View style={styles.iconGrid}>
            {ICONS.map((ic) => (
              <TouchableOpacity
                key={ic}
                style={[styles.iconOption, icon === ic && styles.iconOptionActive]}
                onPress={() => setIcon(ic)}
              >
                <Text style={styles.iconOptionText}>{ic}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>名称</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="如：剪头发"
            placeholderTextColor={c.textTertiary}
            maxLength={20}
          />

          <Text style={styles.label}>建议间隔天数（可选）</Text>
          <TextInput
            style={styles.input}
            value={interval}
            onChangeText={setInterval}
            placeholder="如：30，留空则仅记录"
            placeholderTextColor={c.textTertiary}
            keyboardType="numeric"
            maxLength={5}
          />

          <View style={styles.toggleRow}>
            <Ionicons name="notifications-outline" size={20} color={c.primary} />
            <Text style={styles.toggleText}>推送提醒</Text>
            <Switch
              value={notifyEnabled}
              onValueChange={setNotifyEnabled}
              trackColor={{ false: c.border, true: c.primary }}
              thumbColor={c.onPrimary}
            />
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelBtnText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving}>
              <Text style={styles.saveBtnText}>{saving ? '保存中...' : '保存'}</Text>
            </TouchableOpacity>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const createStyles = (c: Palette) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.surface,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      backgroundColor: c.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    backBtn: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xs,
    },
    headerTitle: {
      fontSize: fontSize.xl,
      fontWeight: '600',
      color: c.text,
    },
    listContainer: {
      padding: spacing.md,
      gap: spacing.md,
    },
    itemCard: {
      backgroundColor: c.card,
      borderRadius: borderRadius.lg,
      padding: spacing.md,
      ...shadows.card,
    },
    itemHeader: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    itemIcon: {
      fontSize: 28,
      marginRight: spacing.md,
    },
    itemInfo: {
      flex: 1,
    },
    itemName: {
      fontSize: fontSize.lg,
      fontWeight: '600',
      color: c.text,
    },
    itemMeta: {
      fontSize: fontSize.sm,
      color: c.textSecondary,
      marginTop: 2,
    },
    itemActions: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    itemBtn: {
      padding: spacing.xs,
    },
    emptyContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    emptyText: {
      fontSize: fontSize.md,
      color: c.textTertiary,
    },
    modalOverlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: 'rgba(0,0,0,0.5)',
    },
    modalContent: {
      backgroundColor: c.bg,
      borderTopLeftRadius: borderRadius.xl,
      borderTopRightRadius: borderRadius.xl,
      padding: spacing.lg,
      maxHeight: '85%',
    },
    modalTitle: {
      fontSize: fontSize.xl,
      fontWeight: '600',
      color: c.text,
      marginBottom: spacing.xs,
    },
    label: {
      fontSize: fontSize.md,
      fontWeight: '600',
      color: c.text,
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
    },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: borderRadius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      fontSize: fontSize.md,
      color: c.text,
    },
    iconGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    iconOption: {
      width: 40,
      minHeight: 44,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: borderRadius.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: 'transparent',
    },
    iconOptionActive: {
      borderColor: c.primary,
      backgroundColor: c.primarySoft,
    },
    iconOptionText: {
      fontSize: 20,
    },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      marginTop: spacing.sm,
    },
    toggleText: {
      flex: 1,
      fontSize: fontSize.md,
      color: c.text,
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.md,
      marginTop: spacing.lg,
    },
    cancelBtn: {
      flex: 1,
      paddingVertical: spacing.md,
      borderRadius: borderRadius.md,
      backgroundColor: c.surface,
      alignItems: 'center',
    },
    cancelBtnText: {
      color: c.textSecondary,
      fontSize: fontSize.md,
      fontWeight: '500',
    },
    saveBtn: {
      flex: 1,
      paddingVertical: spacing.md,
      borderRadius: borderRadius.md,
      backgroundColor: c.primary,
      alignItems: 'center',
    },
    saveBtnText: {
      color: c.onPrimary,
      fontSize: fontSize.md,
      fontWeight: '600',
    },
  });
