import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Keyboard, Pressable, useWindowDimensions } from 'react-native';
import { useAppStore } from '../store';
import { useTheme, spacing, radius, fontSize, fontWeight } from '../theme';
import { Transaction, TransactionType } from '../types';
import { formatCurrency } from '../utils/helpers';
import { getRecordCategories, getRecordRisk } from '../utils/recordEditor';
import { BottomSheet, NumberPad, DateQuickBar } from './ui/sheets';
import { CategoryGrid } from './ui/rows';
import { Button, InlineNotice, Chip } from './ui/primitives';
import { ToastService } from '../services/feedback';

interface RecordSheetProps {
  visible: boolean;
  onClose: () => void;
  /** 传入则为编辑模式 */
  editing?: Transaction | null;
  /** 打开时预设的类型 */
  initialType?: TransactionType;
}

export const RecordSheet: React.FC<RecordSheetProps> = ({ visible, onClose, editing, initialType = 'expense' }) => {
  const { c } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const compact = height < 700 || (width < 380 && fontScale > 1.3);
  const { categories, account, addTransaction, updateTransaction } = useAppStore();

  const [type, setType] = useState<TransactionType>(initialType);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(new Date());
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needConfirm, setNeedConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [noteFocused, setNoteFocused] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [showDate, setShowDate] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const submitting = useRef(false);
  const noteInput = useRef<TextInput>(null);

  const typedCategories = useMemo(() => getRecordCategories(categories, type, editing), [categories, type, editing]);

  // 打开时初始化（编辑模式：从最新分类表中解析实时名称）
  useEffect(() => {
    if (!visible) return;
    setError(null);
    setNeedConfirm(false);
    setSaving(false);
    setShowCategories(false);
    setShowNote(!!editing?.note);
    setShowDate(false);
    submitting.current = false;
    setNoteFocused(false);
    if (editing) {
      setType(editing.type);
      setAmount(String(editing.amount));
      setNote(editing.note || '');
      setDate(new Date(editing.date));
      setCategoryId(editing.categoryId);
    } else {
      setType(initialType);
      setAmount('');
      setNote('');
      setDate(new Date());
      const choices = getRecordCategories(categories, initialType);
      setCategoryId((choices.find(x => x.isDefault) ?? choices[0])?.id ?? null);
    }
  }, [visible, editing, initialType]);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardVisible(false); setNoteFocused(false); noteInput.current?.blur();
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  // Initialize once above; changing type is an explicit action, not a competing
  // mount effect that can overwrite an edit's original category.
  const changeType = (next: TransactionType) => {
    if (next === type) return;
    setType(next);
    setShowCategories(false);
    const choices = getRecordCategories(categories, next, editing);
    const original = editing?.type === next ? choices.find(x => x.id === editing.categoryId) : null;
    setCategoryId((original ?? choices.find(x => x.isDefault && x.isVisible) ?? choices.find(x => x.isVisible))?.id ?? null);
  };

  // 普通备注只保存原文，不能覆盖用户手动选择的金额和分类。
  const handleNoteChange = (text: string) => {
    setNote(text);
  };

  const selectedCategory = typedCategories.find(x => x.id === categoryId) ?? null;

  const columns = width / fontScale < 320 ? 3 : 4;
  const firstRow = typedCategories.slice(0, columns);
  if (selectedCategory && !firstRow.some(item => item.id === selectedCategory.id)) {
    firstRow[firstRow.length - 1] = selectedCategory;
  }
  const dateLabel = date.toDateString() === new Date().toDateString()
    ? '今天' : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;

  const resolveLiveCategory = () => {
    if (!categoryId) return null;
    return categories.find(x => x.id === categoryId) ?? selectedCategory;
  };

  const warnings = useMemo(() => {
    const num = parseFloat(amount);
    if (!num || num <= 0) return null;
    return getRecordRisk({ amount: num, type, balance: account?.balance ?? 0,
      largeThreshold: account?.largeAmountThreshold ?? 500, editing });
  }, [amount, type, account, editing]);

  const warningText = warnings?.requiresConfirmation
    ? `大额支出 ${formatCurrency(Number(amount))}，请核对后确认保存。`
    : warnings?.negativeBalance ? `保存后余额为 ${formatCurrency(warnings.projectedBalance)}，仍可正常记账。` : null;

  useEffect(() => {
    // 风险条件变化时重置确认状态
    setNeedConfirm(false);
  }, [amount, type, editing]);

  const handleSubmit = async () => {
    if (submitting.current) return;
    const num = parseFloat(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('请输入有效金额');
      return;
    }
    const live = resolveLiveCategory();
    if (!live) {
      setError('请选择分类');
      return;
    }
    if (num > 999999999) {
      setError('金额超出限制');
      return;
    }
    if (warnings?.requiresConfirmation && !needConfirm) {
      setNeedConfirm(true);
      return;
    }

    submitting.current = true;
    setSaving(true);
    try {
      const ts = date.getTime();
      if (editing) {
        const updated = await updateTransaction(editing.id, {
          amount: num,
          type,
          categoryId: live.id,
          categoryName: live.name,
          categoryIcon: live.icon,
          note: note.trim(),
          date: ts,
        });
        if (!updated) { setError('这笔账单已不存在，请关闭后刷新列表。'); return; }
        ToastService.show('账单已更新', 'success');
      } else {
        await addTransaction({
          amount: num,
          type,
          categoryId: live.id,
          categoryName: live.name,
          categoryIcon: live.icon,
          note: note.trim(),
          tags: [],
          attachments: [],
          date: ts,
        });
        ToastService.show(`${type === 'income' ? '收入' : '支出'} ${formatCurrency(num)}`, 'success');
      }
      const refreshWarning = useAppStore.getState().transactionRefreshWarning;
      if (refreshWarning) ToastService.show(refreshWarning, 'info');
      Keyboard.dismiss();
      onClose();
    } catch (e) {
      setError('保存失败，请重试');
    } finally {
      setSaving(false);
      submitting.current = false;
    }
  };

  const isEdit = !!editing;

  return (
    <BottomSheet visible={visible} onClose={() => { if (!submitting.current) { Keyboard.dismiss(); onClose(); } }}
      title={isEdit ? '编辑账单' : type === 'income' ? '记一笔收入' : '记一笔支出'} maxHeight="96%"
      footer={
        <View>
          {!compact && !noteFocused && !keyboardVisible ? (
            <NumberPad value={amount} onChange={v => { setAmount(v); setError(null); }} padKeyHeight={7} />
          ) : null}
          {warningText && <InlineNotice tone="warning" text={warningText} />}
          {error ? <View style={{ marginTop: spacing.sm }}><InlineNotice tone="danger" text={error} /></View> : null}
          <Button title={saving ? '保存中…' : needConfirm ? '确认保存' : isEdit ? '保存修改' : type === 'income' ? '保存收入' : '保存支出'}
            size="lg" variant={needConfirm ? 'danger' : 'primary'} icon={needConfirm ? 'alert-circle' : 'checkmark'}
            onPress={handleSubmit} disabled={saving} style={{ marginTop: spacing.sm }} />
        </View>
      }>
      <View style={styles.typeRow}>
        <Chip label="支出" active={type === 'expense'} onPress={() => changeType('expense')} />
        <Chip label="收入" active={type === 'income'} onPress={() => changeType('income')} />
      </View>

      <Pressable accessibilityRole={compact ? undefined : 'button'} accessibilityLabel={compact ? undefined : '金额，点击使用数字键盘'}
        onPress={compact ? undefined : () => { noteInput.current?.blur(); setNoteFocused(false); Keyboard.dismiss(); }}
        style={[styles.amountBox, { backgroundColor: c.surface }]}>
        <Text style={[styles.amountCurrency, { color: c.text }]}>¥</Text>
        {compact ? <TextInput accessibilityLabel="金额" value={amount} placeholder="0" placeholderTextColor={c.textTertiary}
          keyboardType="decimal-pad" selectTextOnFocus style={[styles.amountText, { color: c.text, paddingVertical: 0, minWidth: 48, maxWidth: '85%', width: Math.max(48, (amount.length + 1) * 21 * fontScale) }]}
          onChangeText={value => { if (/^\d{0,8}(\.\d{0,2})?$/.test(value)) { setAmount(value); setError(null); } }}
          returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()} /> :
        <Text style={[styles.amountText, { color: c.text }]} adjustsFontSizeToFit numberOfLines={1}>
          {amount || '0'}
        </Text>}
      </Pressable>

      <View style={{ marginTop: spacing.md }}>
        <View style={styles.sectionHeading}>
          <Text style={{ color: c.text, fontWeight: fontWeight.semibold }}>分类</Text>
          {typedCategories.length > columns && <Button variant="ghost" title={showCategories ? '收起分类' : '全部分类'}
            accessibilityState={{ expanded: showCategories }} onPress={() => setShowCategories(value => !value)} />}
        </View>
        <CategoryGrid columns={columns} categories={showCategories ? typedCategories : firstRow} selectedId={categoryId}
          onSelect={cat => { setCategoryId(cat.id); setShowCategories(false); }} />
        {selectedCategory && !selectedCategory.isVisible &&
          <Text style={{ color: c.textSecondary }}>保留原分类：{selectedCategory.name}</Text>}
      </View>
      <View style={styles.options}>
        <Button variant="ghost" icon="calendar-outline" title={dateLabel}
          accessibilityState={{ expanded: showDate }} onPress={() => setShowDate(value => !value)} />
        <Button variant="ghost" icon="create-outline" title={showNote ? '收起备注' : note ? '查看备注' : '添加备注'}
          accessibilityState={{ expanded: showNote }} onPress={() => { Keyboard.dismiss(); setShowNote(value => !value); }} />
      </View>
      {showDate && <DateQuickBar value={date} onChange={value => { setDate(value); setShowDate(false); }} compact={compact} />}
      {showNote && (<View style={styles.noteWrap}>
        <Text style={{ color: c.textSecondary, fontSize: fontSize.sm, marginBottom: 4 }}>备注（可选）</Text>
        <View style={[styles.noteBox, { backgroundColor: c.surface, borderColor: noteFocused ? c.primary : c.border }]}>
          <TextInput ref={noteInput} value={note} onChangeText={handleNoteChange}
            accessibilityLabel="备注（可选）" placeholder="如：地铁2号线"
            placeholderTextColor={c.textTertiary} style={[styles.noteInput, { color: c.text }]}
            onFocus={() => setNoteFocused(true)} onBlur={() => setNoteFocused(false)}
            returnKeyType="done" onSubmitEditing={() => Keyboard.dismiss()} maxLength={120} />
        </View>
      </View>)}



    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  options: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.sm },
  noteWrap: { marginTop: spacing.sm },
  typeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.lg,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: 4,
  },
  amountCurrency: {
    fontSize: fontSize.xl,
    fontWeight: fontWeight.semibold,
  },
  amountText: {
    fontSize: 34,
    fontWeight: fontWeight.bold,
    flexShrink: 1,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  dateWrap: {
    marginTop: spacing.sm,
  },
  noteBox: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
  },
  noteInput: {
    fontSize: fontSize.md,
    paddingVertical: 10,
    minHeight: 44,
  },
});
