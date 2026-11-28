import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAppStore } from '../../src/store';
import { useTheme, spacing, radius, fontSize, fontWeight, shadow } from '../../src/theme';
import { Category } from '../../src/types';
import { Button, IconButton, Input, Badge, EmptyState } from '../../src/components/ui';
import { ToastService, ConfirmService } from '../../src/services/feedback';

const ICON_OPTIONS = ['🍜', '🚌', '🛒', '🎮', '💊', '📚', '🏠', '📱', '📦', '💰', '🎁', '📈', '💼', '🧾', '💵', '📝', '🎯', '☕', '🐾', '✈️', '🎓', '⛽'];

export default function CategoryManageScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const { categories, addCategory, updateCategory, deleteCategory } = useAppStore();

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('📝');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [showHelp, setShowHelp] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // 操作说明只在首次进入时短暂提示（代替常驻说明卡）
    setShowHelp(true);
    const t = setTimeout(() => setShowHelp(false), 5000);
    return () => clearTimeout(t);
  }, []);

  const list = filter === 'all' ? categories : categories.filter(x => x.type === filter);

  const openAdd = () => {
    setEditing(null);
    setName(''); setIcon('📝'); setType('expense'); setError(null);
    setShowModal(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name); setIcon(cat.icon); setType(cat.type); setError(null);
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!name.trim()) { setError('请输入分类名称'); return; }
    if (editing) {
      await updateCategory(editing.id, { name: name.trim(), icon, type });
      ToastService.show('分类已更新', 'success');
    } else {
      await addCategory({
        name: name.trim(),
        icon,
        type,
        isDefault: false,
        isVisible: true,
        sortOrder: categories.length,
      });
      ToastService.show('分类已添加', 'success');
    }
    setShowModal(false);
  };

  const handleDelete = (cat: Category) => {
    if (cat.isDefault) {
      ToastService.show('默认分类不能删除', 'info');
      return;
    }
    ConfirmService.confirm({
      title: `删除「${cat.name}」分类？`,
      message: '删除后无法恢复。已有账单会保留原来的分类名称，统计将按「历史分类」展示。',
      confirmText: '删除',
      destructive: true,
    }).then(async ok => {
      if (!ok) return;
      await deleteCategory(cat.id);
      ToastService.show('分类已删除', 'success');
    });
  };

  const handleMove = async (cat: Category, dir: -1 | 1) => {
    const idx = list.findIndex(x => x.id === cat.id);
    const target = list[idx + dir];
    if (!target) return;
    await updateCategory(cat.id, { sortOrder: target.sortOrder });
    await updateCategory(target.id, { sortOrder: cat.sortOrder });
  };

  const handleSetDefault = async (cat: Category) => {
    if (cat.isDefault) return;
    const sameType = categories.filter(x => x.type === cat.type && x.isDefault);
    for (const x of sameType) await updateCategory(x.id, { isDefault: false });
    await updateCategory(cat.id, { isDefault: true });
    ToastService.show(`已将「${cat.name}」设为默认${cat.type === 'expense' ? '支出' : '收入'}分类`, 'success');
  };

  const renderItem = ({ item, index }: { item: Category; index: number }) => (
    <View style={[styles.item, { backgroundColor: c.card, ...shadow.card }, !item.isVisible && { opacity: 0.55 }]}>
      <View style={{ flexDirection: 'column', marginRight: 2 }}>
        <IconButton
          name="chevron-up"
          size={16}
          color={index === 0 ? c.border : c.textTertiary}
          onPress={() => handleMove(item, -1)}
          accessibilityLabel="上移"
        />
        <IconButton
          name="chevron-down"
          size={16}
          color={index === list.length - 1 ? c.border : c.textTertiary}
          onPress={() => handleMove(item, 1)}
          accessibilityLabel="下移"
        />
      </View>
      <View style={[styles.iconBox, { backgroundColor: c.surface }]}>
        <Text style={{ fontSize: 20 }}>{item.icon}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ fontSize: fontSize.md, fontWeight: fontWeight.medium, color: c.text }}>{item.name}</Text>
          {item.isDefault ? <Badge text="默认" tone="warning" /> : null}
          {!item.isVisible ? <Badge text="已隐藏" tone="neutral" /> : null}
        </View>
        <Text style={{ fontSize: fontSize.xs, color: c.textTertiary, marginTop: 2 }}>
          {item.type === 'income' ? '收入分类' : '支出分类'}
        </Text>
      </View>
      <View style={{ flexDirection: 'row' }}>
        <IconButton name={item.isDefault ? 'star' : 'star-outline'} size={19} color={item.isDefault ? c.warning : c.textTertiary} onPress={() => handleSetDefault(item)} accessibilityLabel="设为默认" />
        <IconButton name={item.isVisible ? 'eye-outline' : 'eye-off-outline'} size={19} color={c.textSecondary} onPress={async () => {
          await updateCategory(item.id, { isVisible: !item.isVisible });
        }} accessibilityLabel="显示/隐藏" />
        <IconButton name="create-outline" size={19} color={c.primary} onPress={() => openEdit(item)} accessibilityLabel="编辑" />
        {!item.isDefault ? (
          <IconButton name="trash-outline" size={19} color={c.danger} onPress={() => handleDelete(item)} accessibilityLabel="删除" />
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.bg }]} edges={['top']}>
      {/* 页头 */}
      <View style={[styles.header, { backgroundColor: c.card, borderBottomColor: c.border }]}>
        <IconButton name="arrow-back" size={22} onPress={() => router.back()} accessibilityLabel="返回" />
        <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.semibold, color: c.text }}>分类管理</Text>
        <IconButton name="add" size={24} color={c.primary} onPress={openAdd} accessibilityLabel="添加分类" />
      </View>

      {showHelp ? (
        <View style={[styles.help, { backgroundColor: c.primarySoft }]}>
          <Ionicons name="information-circle" size={14} color={c.primary} />
          <Text style={{ flex: 1, fontSize: fontSize.xs, color: c.primary, lineHeight: 17 }}>
            箭头调整顺序 · 星标设为默认 · 眼睛控制显示 · 分类改名后，新账单用新名字，旧账单保留历史名
          </Text>
          <IconButton name="close" size={13} color={c.primary} onPress={() => setShowHelp(false)} />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}>
        {(['all', 'expense', 'income'] as const).map(f => (
          <TouchableOpacity
            key={f}
            onPress={() => setFilter(f)}
            style={[styles.filterChip, { backgroundColor: filter === f ? c.primary : c.surface }]}
          >
            <Text style={{ fontSize: fontSize.sm, color: filter === f ? c.onPrimary : c.textSecondary }}>
              {f === 'all' ? '全部' : f === 'income' ? '收入' : '支出'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={list}
        keyExtractor={item => item.id}
        renderItem={renderItem}
        contentContainerStyle={{ padding: spacing.md, paddingTop: spacing.xs }}
        ListEmptyComponent={<EmptyState icon="list-outline" title="暂无分类" description="点右上角 + 创建你自己的分类。" />}
      />

      <Modal visible={showModal} transparent animationType="fade" onRequestClose={() => setShowModal(false)}>
        <View style={[styles.modalOverlay, { backgroundColor: c.overlay }]}>
          <View style={[styles.modalCard, { backgroundColor: c.card }]}>
            <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.semibold, color: c.text, textAlign: 'center', marginBottom: spacing.md }}>
              {editing ? '编辑分类' : '添加分类'}
            </Text>
            <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginBottom: 6 }}>图标</Text>
            <View style={styles.iconGrid}>
              {ICON_OPTIONS.map(ic => (
                <TouchableOpacity
                  key={ic}
                  style={[styles.iconOption, { backgroundColor: icon === ic ? c.primarySoft : c.surface }, icon === ic && { borderColor: c.primary, borderWidth: 1.5 }]}
                  onPress={() => setIcon(ic)}
                >
                  <Text style={{ fontSize: 20 }}>{ic}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ marginTop: spacing.sm }}>
              <Input label="分类名称" value={name} onChangeText={setName} placeholder="如：宠物" maxLength={10} error={!!error} />
            </View>
            {error ? <Text style={{ fontSize: fontSize.xs, color: c.danger, marginTop: 4 }}>{error}</Text> : null}
            <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: spacing.sm, marginBottom: 6 }}>类型</Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button title="支出" variant={type === 'expense' ? 'danger' : 'secondary'} style={{ flex: 1 }} onPress={() => setType('expense')} />
              <Button title="收入" variant={type === 'income' ? 'primary' : 'secondary'} style={{ flex: 1 }} onPress={() => setType('income')} />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
              <Button title="取消" variant="secondary" style={{ flex: 1 }} onPress={() => setShowModal(false)} />
              <Button title="保存" style={{ flex: 1 }} onPress={handleSave} />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  help: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  filterChip: {
    minHeight:44,justifyContent:'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    paddingLeft: 0,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: radius.xl,
    padding: spacing.lg,
    maxHeight: '85%',
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  iconOption: {
    minWidth: 44,
    minHeight: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderColor: 'transparent',
  },
});
