import {validateAccountBalance} from '../../src/utils/accountBalance';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Platform, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useAppStore } from '../../src/store';
import { useTheme, spacing, radius, fontSize, fontWeight, shadow } from '../../src/theme';
import { formatCurrency } from '../../src/utils/helpers';
import { TransactionRepository } from '../../src/database/repository';
import { PasswordModal } from '../../src/components/PasswordModal';
import { exportFile, shareExportedFile } from '../../src/utils/storageHelper';
import { PasswordManager } from '../../src/utils/passwordManager';
import { BackupService } from '../../src/services/BackupService';
import { IntegrityService, IntegrityReport } from '../../src/services/IntegrityService';
import { APP_VERSION } from '../../src/config/version';
import { logger } from '../../src/utils/logger';
import { Card, SectionHeader, Button, Badge, IconButton, Input } from '../../src/components/ui';
import { BottomSheet, CenterDialog } from '../../src/components/ui';
import { ConfirmService, ToastService } from '../../src/services/feedback';
import { format } from 'date-fns';

export default function SettingsScreen() {
  const router = useRouter();
  const { c, mode } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const stackedTheme = width < 380 || fontScale > 1.15;
  const { account, budget, settings, categories, updateAccount, updateSettings, setBudget, initialize } = useAppStore();

  const [modal, setModal] = useState<null | 'budget' | 'warning' | 'large' | 'balance'>(null);
  const [budgetAmount, setBudgetAmount] = useState('');
  const [warningThreshold, setWarningThreshold] = useState('');
  const [largeAmountThreshold, setLargeAmountThreshold] = useState('');
  const [balanceAmount, setBalanceAmount] = useState('');

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordMode, setPasswordMode] = useState<'danger' | 'setNew'>('danger');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [integrity, setIntegrity] = useState<IntegrityReport | null>(null);
  const [checkingIntegrity, setCheckingIntegrity] = useState(false);

  useEffect(() => {
    if (budget) setBudgetAmount(String(budget.amount));
  }, [budget]);

  // ---------- 阈值/余额 ----------
  const openModal = (m: 'budget' | 'warning' | 'large' | 'balance') => {
    if (m === 'warning') setWarningThreshold(String(account?.warningThreshold ?? 100));
    if (m === 'large') setLargeAmountThreshold(String(account?.largeAmountThreshold ?? 500));
    if (m === 'balance') setBalanceAmount(String(account?.balance ?? 0));
    if (m === 'budget') setBudgetAmount(budget ? String(budget.amount) : '');
    setModal(m);
  };

  const saveBudget = async () => {
    const amount = parseFloat(budgetAmount);
    if (isNaN(amount) || amount <= 0) { ToastService.show('请输入有效金额', 'error'); return; }
    await setBudget(format(new Date(), 'yyyy-MM'), amount);
    setModal(null);
    ToastService.show(`已设置本月预算 ${formatCurrency(amount)}`, 'success');
  };

  const saveThreshold = async () => {
    const warning = parseFloat(warningThreshold);
    if (isNaN(warning) || warning < 0) { ToastService.show('请输入有效的预警值', 'error'); return; }
    await updateAccount({ warningThreshold: warning });
    setModal(null);
    ToastService.show('余额预警阈值已更新', 'success');
  };

  const saveLarge = async () => {
    const large = parseFloat(largeAmountThreshold);
    if (isNaN(large) || large <= 0) { ToastService.show('请输入有效的大额阈值', 'error'); return; }
    await updateAccount({ largeAmountThreshold: large });
    setModal(null);
    ToastService.show('大额确认阈值已更新', 'success');
  };

  const saveBalance = async () => {
    const balance = Number(balanceAmount.trim());
    try {
      if(!balanceAmount.trim())throw new Error('请输入有效金额');
      validateAccountBalance(balance);
    } catch(error) { ToastService.show(error instanceof Error?error.message:'请输入有效金额','error');return; }
    // 手动改余额是校准点，需要密码保护
    setModal(null);
    askPasswordThen(async () => {
      await updateAccount({ balance });
      ToastService.show(`余额已设置为 ${formatCurrency(balance)}`, 'success');
    });
  };

  // ---------- 密码（统一 PasswordManager 入口） ----------
  const askPasswordThen = useCallback((action: () => void) => {
    PasswordManager.hasPassword().then(has => {
      if (!has) action();
      else {
        setPasswordError(false);
        setPasswordMode('danger');
        setPendingAction(() => action);
        setShowPasswordModal(true);
      }
    });
  }, []);

  const openSetPassword = useCallback(async () => {
    const has = await PasswordManager.hasPassword();
    if (has) {
      // 先验证原密码，再进入设置新密码
      setPasswordError(false);
      setPasswordMode('danger');
      setPendingAction(() => setPasswordMode('setNew'));
      setShowPasswordModal(true);
    } else {
      setPasswordMode('setNew');
      setNewPassword(''); setConfirmPassword(''); setPasswordError(false);
      setShowPasswordModal(true);
    }
  }, []);

  const handlePasswordConfirm = useCallback(async (pwd: string) => {
    if (passwordMode === 'setNew') {
      // 设置新密码流程
      const validation = await PasswordManager.validatePasswordStrength(pwd);
      if (!validation.valid) { setPasswordError(true); return; }
      if (pwd !== confirmPassword) { setPasswordError(true); return; }
      const ok = await PasswordManager.savePassword(pwd);
      if (ok) {
        await initialize();
        setShowPasswordModal(false);
        ToastService.show('操作密码已设置', 'success');
      } else {
        ToastService.show('密码保存失败，请重试', 'error');
      }
      return;
    }
    const ok = await PasswordManager.verifyPassword(pwd);
    if (ok) {
      setShowPasswordModal(false);
      setPasswordError(false);
      pendingAction?.();
      setPendingAction(null);
    } else {
      setPasswordError(true);
    }
  }, [passwordMode, confirmPassword, pendingAction, initialize]);

  const handleExportCSV = async () => {
    try {
      const transactions = await TransactionRepository.getAll();
      if (transactions.length === 0) {
        ToastService.show('暂无数据可导出', 'info');
        return;
      }
      const headers = ['日期', '类型', '分类', '金额', '备注', '标签'];
      const rows = transactions.map(t => [
        format(new Date(t.date), 'yyyy-MM-dd HH:mm'),
        t.type === 'income' ? '收入' : '支出',
        t.categoryName,
        t.amount.toFixed(2),
        (t.note || '').replace(/[,\n]/g, ' '),
        (t.tags || []).join(';')
      ]);
      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
      const fileName = `ledger_${format(new Date(), 'yyyy-MM-dd')}.csv`;

      if (Platform.OS === 'web') {
        const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        setTimeout(() => { URL.revokeObjectURL(url); }, 200);
        ToastService.show('CSV 已下载', 'success');
      } else {
        const result = await exportFile(fileName, csvContent);
        if (!result.success || !result.uri) {
          ToastService.show(`导出失败：${result.error || '未知错误'}`, 'error');
          return;
        }
        const shared = await shareExportedFile(result.uri, 'text/csv', '导出CSV文件');
        if (!shared) ToastService.show(`文件已保存到 ${result.uri}`, 'success');
      }
    } catch (error) {
      logger.error('CSV export error:', error as Error);
      ToastService.show('CSV 导出出现错误', 'error');
    }
  };

  // ---------- 危险区：清除数据 ----------
  const handleClearData = useCallback(() => {
    // 步骤 1：建议备份 + 明确警告
    ConfirmService.confirm({
      title: '清除全部数据？',
      message: '将删除所有账单、预算、快捷金额、事件与事件记录，余额归零，且无法撤销。\n建议先「导出数据」创建备份。',
      confirmText: '继续',
    }).then(step1 => {
      if (!step1) return;
      // 步骤 2：密码（若已设置）
      askPasswordThen(() => {
        // 步骤 3：最终确认
        ConfirmService.confirm({
          title: '最后确认',
          message: '真的要清除全部数据吗？此操作无法撤销。',
          confirmText: '确认清除',
          destructive: true,
        }).then(async step3 => {
          if (!step3) return;
          const result = await BackupService.clearAllData();
          if (result.success) {
            await initialize();
            ToastService.show('数据已清除', 'success');
          } else {
            ToastService.show(`清除失败：${result.message}`, 'error');
          }
        });
      });
    });
  }, [askPasswordThen, initialize]);

  // ---------- 完整性检查 ----------
  const runIntegrityCheck = useCallback(async () => {
    setCheckingIntegrity(true);
    try {
      const report = await IntegrityService.check();
      setIntegrity(report);
    } finally {
      setCheckingIntegrity(false);
    }
  }, []);

  // ---------- 主题 ----------
  const setTheme = (theme: 'light' | 'dark' | 'system') => updateSettings({ theme });

  const themeLabel = mode === 'dark' ? '深色' : '浅色';

  // ---------- 通用行 ----------
  const Row = ({ icon, title, subtitle, onPress, danger, right, last = false }: { icon: keyof typeof Ionicons.glyphMap; title: string; subtitle?: string; onPress?: () => void; danger?: boolean; right?: React.ReactNode; last?: boolean }) => (
    <TouchableOpacity style={[styles.row, { borderBottomColor: c.border, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth }]} onPress={onPress} disabled={!onPress}>
      <View style={[styles.rowIcon, { backgroundColor: danger ? c.dangerSoft : c.primarySoft }]}>
        <Ionicons name={icon} size={17} color={danger ? c.danger : c.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: fontSize.md, color: danger ? c.danger : c.text, fontWeight: fontWeight.medium }}>{title}</Text>
        {subtitle ? <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={16} color={c.textTertiary} /> : null)}
    </TouchableOpacity>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.bg }]} edges={[]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <SectionHeader title="账本设置" />
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          <Row icon="wallet-outline" title="调整当前余额" subtitle={formatCurrency(account?.balance ?? 0)} onPress={() => openModal('balance')} />
          <Row icon="pie-chart-outline" title="月度预算" subtitle={budget ? formatCurrency(budget.amount) : '未设置'} onPress={() => openModal('budget')} />
          <Row icon="calendar-outline" title="工资日预测" subtitle={settings?.paydayPlan ? `每月 ${settings.paydayPlan.day} 日 · 每天 ${formatCurrency(settings.paydayPlan.dailyCents / 100)}` : '设置发薪日和每天的预计支出'} onPress={() => router.push('/payday')} />
          <Row icon="alert-circle-outline" title="余额预警阈值" subtitle={`低于 ${formatCurrency(account?.warningThreshold ?? 100)} 时提醒`} onPress={() => openModal('warning')} />
          <Row last icon="list-outline" title="管理分类" subtitle={`共 ${categories.length} 个分类`} onPress={() => router.push('/category/manage')} />
        </Card>

        <SectionHeader title="操作保护" style={{ marginTop: spacing.md }} />
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          <Row icon="lock-closed-outline" title="操作密码" subtitle={settings?.operationPassword ? '已设置（修改需验证原密码）' : '未设置，保护编辑/删除等敏感操作'} onPress={openSetPassword} />
          <Row last icon="flash-outline" title="大额确认阈值" subtitle={`超过 ${formatCurrency(account?.largeAmountThreshold ?? 500)} 时需再次确认`} onPress={() => openModal('large')} />
        </Card>

        <SectionHeader title="外观" style={{ marginTop: spacing.md }} />
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          <View style={[styles.row, { borderBottomWidth: 0, flexWrap: 'wrap', gap: 8 }]}>
            <View style={[styles.rowIcon, { backgroundColor: c.primarySoft }]}>
              <Ionicons name={mode === 'dark' ? 'moon' : 'sunny-outline'} size={17} color={c.primary} />
            </View>
            <Text style={{ flex: 1, fontSize: fontSize.md, color: c.text, fontWeight: fontWeight.medium }}>外观主题</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, ...(stackedTheme ? { width: '100%', paddingLeft: 48 } : {}) }}>
              {(['light', 'dark', 'system'] as const).map(t => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setTheme(t)}
                  style={[styles.themeChip, { backgroundColor: mode === t ? c.primary : c.surface }]}
                >
                  <Text style={{ fontSize: fontSize.xs, color: mode === t ? c.onPrimary : c.textSecondary }}>
                    {t === 'light' ? '浅色' : t === 'dark' ? '深色' : '跟随系统'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </Card>

        <SectionHeader title="数据管理" style={{ marginTop: spacing.md }} />
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          <Row icon="desktop-outline" title="电脑分析与同步" subtitle="同一 Wi-Fi 下配对，手机前台自动更新电脑镜像" onPress={() => router.push('/sync')} />
          <Row icon="archive-outline" title="备份与恢复" subtitle="创建备份、导出文件或恢复账本" onPress={() => router.push('/backup')} />
          <Row last icon="document-text-outline" title="导出 CSV" subtitle="表格文件，适合查看/打印" onPress={handleExportCSV} />
        </Card>

        <SectionHeader title="数据健康" style={{ marginTop: spacing.md }} />
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0 }}>
          <Row
            icon="medkit-outline"
            title="数据完整性检查"
            subtitle="检查分类引用、余额、预算、事件关联等一致性（只检测，不修改）"
            onPress={runIntegrityCheck}
            right={checkingIntegrity ? <Text style={{ fontSize: fontSize.sm, color: c.textTertiary }}>检查中…</Text> : undefined}
          />
        </Card>

        <SectionHeader title="记账打卡" style={{ marginTop: spacing.md }} />
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Ionicons name="flame" size={26} color={c.warning} />
              <View>
                <Text style={{ fontSize: fontSize.md, color: c.textSecondary }}>连续记账</Text>
                <Text style={{ fontSize: fontSize.xxl, fontWeight: fontWeight.bold, color: c.warning }}>{settings?.streakDays || 0} 天</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Badge text="7天" tone={(settings?.unlockedThemes || []).includes('bronze') ? 'warning' : 'neutral'} />
              <Badge text="30天" tone={(settings?.unlockedThemes || []).includes('gold') ? 'warning' : 'neutral'} />
            </View>
          </View>
        </Card>

        <SectionHeader title="危险区" style={{ marginTop: spacing.md }} />
        <Card style={{ borderWidth: 1, borderColor: c.dangerSoft }}>
          <Row last icon="trash-outline" title="清除全部数据" subtitle="删除所有账单/预算/事件等，余额归零，无法撤销" danger onPress={handleClearData} />
        </Card>

        <SectionHeader title="关于" style={{ marginTop: spacing.md }} />
        <Card style={{ paddingVertical: 4, paddingHorizontal: 0, marginBottom: spacing.xl }}>
          <Row icon="information-circle-outline" title="版本" subtitle={APP_VERSION} />
          <Row icon="heart-outline" title="小林记账" subtitle="手机离线记账，可选局域网电脑分析" />
          <Row last icon="bug-outline" title="错误日志" subtitle="查看应用错误记录" onPress={() => router.push('/error-log')} />
        </Card>
      </ScrollView>

      {/* 数值输入弹窗 */}
      <CenterDialog visible={modal !== null} onClose={() => setModal(null)}
        title={modal === 'budget' ? '设置月度预算' : modal === 'warning' ? '余额预警阈值' : modal === 'large' ? '大额确认阈值' : '设置当前余额'}
        footer={<View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="取消" variant="secondary" style={{ flex: 1 }} onPress={() => setModal(null)} />
          <Button title="确定" style={{ flex: 1 }} onPress={() => {
            const task = modal === 'budget' ? saveBudget : modal === 'warning' ? saveThreshold : modal === 'large' ? saveLarge : saveBalance;
            task().catch(() => ToastService.show('设置未能保存，请重试', 'error'));
          }} />
        </View>}>
            <TextInput
              style={[styles.modalInput, { backgroundColor: c.surface, color: c.text }]}
              keyboardType="decimal-pad"
              value={modal === 'budget' ? budgetAmount : modal === 'warning' ? warningThreshold : modal === 'large' ? largeAmountThreshold : balanceAmount}
              onChangeText={t => {
                if (modal === 'budget') setBudgetAmount(t);
                else if (modal === 'warning') setWarningThreshold(t);
                else if (modal === 'large') setLargeAmountThreshold(t);
                else setBalanceAmount(t);
              }}
              autoFocus
              placeholder="0.00"
              placeholderTextColor={c.textTertiary}
            />
            {modal === 'balance' ? (
              <Text style={{ fontSize: fontSize.xs, color: c.textTertiary, textAlign: 'center', marginTop: 6 }}>
                直接设置当前余额（用于校准）。修改需要操作密码。
              </Text>
            ) : null}
      </CenterDialog>

      {/* 完整性检查结果 */}
      <BottomSheet visible={!!integrity} onClose={() => setIntegrity(null)} title="数据完整性检查" maxHeight="80%">
        {integrity ? (
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md }}>
              <Badge
                text={integrity.overall === 'ok' ? '整体正常' : integrity.overall === 'warning' ? '存在提醒项' : '存在异常'}
                tone={integrity.overall === 'ok' ? 'income' : integrity.overall === 'warning' ? 'warning' : 'danger'}
              />
              <Text style={{ fontSize: fontSize.xs, color: c.textTertiary }}>
                检查时间 {format(integrity.checkedAt, 'HH:mm:ss')} · 只检测，不修改数据
              </Text>
            </View>
            {integrity.items.map(item => (
              <View key={item.id} style={[styles.integrityItem, { borderBottomColor: c.border }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons
                    name={item.level === 'ok' ? 'checkmark-circle' : item.level === 'warning' ? 'warning' : 'alert-circle'}
                    size={15}
                    color={item.level === 'ok' ? c.income : item.level === 'warning' ? c.warning : c.danger}
                  />
                  <Text style={{ fontSize: fontSize.sm, fontWeight: fontWeight.medium, color: c.text }}>{item.title}</Text>
                </View>
                <Text style={{ fontSize: fontSize.sm, color: c.textSecondary, marginTop: 3, lineHeight: 19 }}>{item.message}</Text>
              </View>
            ))}
            <Button title="关闭" variant="secondary" style={{ marginTop: spacing.md }} onPress={() => setIntegrity(null)} />
          </ScrollView>
        ) : null}
      </BottomSheet>

      <PasswordModal
        key={passwordMode + (newPassword ? '-confirm' : '-new')}
        visible={showPasswordModal}
        title={passwordMode === 'setNew' ? (newPassword ? '确认新密码' : '设置操作密码') : '验证操作密码'}
        message={
          passwordMode === 'setNew'
            ? newPassword
              ? '请再次输入相同的新密码'
              : '请输入 4-6 位数字密码（修改余额、删除等操作时需要验证）'
            : pendingAction && passwordMode === 'danger'
              ? '请输入操作密码以继续'
              : '请输入原密码'
        }
        isError={passwordError}
        errorMessage={passwordMode === 'setNew' ? (newPassword && newPassword !== confirmPassword ? '两次输入不一致' : '密码需为 4-6 位数字') : '密码错误，请重试'}
        onClose={() => {
          setShowPasswordModal(false);
          setPasswordError(false);
          setPendingAction(null);
          if (passwordMode === 'setNew') { setNewPassword(''); setConfirmPassword(''); }
        }}
        onConfirm={async (pwd: string) => {
          if (passwordMode === 'setNew') {
            if (!newPassword) {
              const validation = await PasswordManager.validatePasswordStrength(pwd);
              if (!validation.valid) { setPasswordError(true); return; }
              setNewPassword(pwd);
              setPasswordError(false);
              return;
            }
            if (pwd !== newPassword) { setPasswordError(true); return; }
            const ok = await PasswordManager.savePassword(newPassword);
            if (ok) {
              await initialize();
              setShowPasswordModal(false);
              setNewPassword(''); setConfirmPassword('');
              ToastService.show('操作密码已设置', 'success');
            } else {
              ToastService.show('密码保存失败', 'error');
            }
            return;
          }
          const ok = await PasswordManager.verifyPassword(pwd);
          if (ok) {
            setShowPasswordModal(false);
            setPasswordError(false);
            const action = pendingAction;
            setPendingAction(null);
            action?.();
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
  content: {
    padding: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderBottomWidth: 1,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  themeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    minHeight: 44,
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  modalInput: {
    fontSize: fontSize.xl,
    textAlign: 'center',
    paddingVertical: 12,
    borderRadius: radius.md,
    fontVariant: ['tabular-nums'],
  },
  integrityItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
});
