import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Button, Card, SectionHeader } from '../src/components/ui';
import { BackupService, type BackupData } from '../src/services/BackupService';
import { ToastService } from '../src/services/feedback';
import { useAppStore } from '../src/store';
import { spacing, typography, useTheme } from '../src/theme';
import { formatCurrency } from '../src/utils/helpers';

type BackupFile = Awaited<ReturnType<typeof BackupService.getBackupFiles>>[number];
type Preview = Awaited<ReturnType<typeof BackupService.previewImport>>;
type Selection = { data: BackupData; name: string; preview: Preview };

function fileKind(name: string) {
  if (name.startsWith('manual_backup_')) return '手动备份';
  if (name.startsWith('auto_backup_')) return '自动备份';
  if (name.startsWith('pre_restore_')) return '恢复前快照';
  if (name.startsWith('xiaolin_backup_')) return '导出备份';
  return '备份文件';
}

export default function BackupScreen() {
  const { c } = useTheme();
  const router = useRouter();
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < 330;
  const { settings, updateSettings, initialize } = useAppStore();
  const [files, setFiles] = useState<BackupFile[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [overwrite, setOverwrite] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const native = Platform.OS !== 'web';
  const refresh = useCallback(async () => setFiles(await BackupService.getBackupFiles()), []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function run(work: () => Promise<unknown>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function select(uri?: string) {
    void run(async () => {
      const result = await BackupService.importData(uri);
      if (!result.success || !result.data) {
        if (result.message !== '用户取消') throw new Error(result.message);
        return;
      }
      const preview = await BackupService.previewImport(result.data);
      setOverwrite(false);
      setConfirming(false);
      setSelection({ data: result.data, name: result.name ?? '所选备份', preview });
    });
  }

  function save(exportFile: boolean) {
    void run(async () => {
      const result = exportFile ? await BackupService.exportData() : await BackupService.saveLocalBackup('manual');
      if (!result.success) throw new Error(result.message);
      await refresh();
      ToastService.show(exportFile ? result.message : '手动备份已保存', 'success');
    });
  }

  function closePreview() {
    if (locked.current) return;
    setSelection(null);
    setError('');
  }

  function restore() {
    if (!selection) return;
    if (overwrite && !confirming) {
      setConfirming(true);
      return;
    }
    void run(async () => {
      const result = await BackupService.restoreData(selection.data, overwrite);
      if (!result.success) throw new Error(result.message);
      setSelection(null);
      ToastService.show(overwrite ? '已覆盖恢复账本' : '已合并备份', 'success');
      await refresh();
      try { await initialize({ keepPage: true }); } catch { throw new Error('恢复已完成，请重新打开账本刷新页面'); }
    });
  }

  const helper = [typography.body, { color: c.textSecondary }];
  const title = [typography.pageTitle, { color: c.text }];
  const errorMessage = error ? <Text accessibilityRole="alert" style={{ color: c.danger }}>{error}</Text> : null;
  const newest = files.find(file => !file.name.startsWith('pre_restore_'));
  const preview = selection?.preview;
  const after = preview && (overwrite ? preview.replacedBalance : preview.mergedBalance);
  return <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
    <ScrollView contentContainerStyle={styles.content}>
      <Button title="返回设置" icon="chevron-back" variant="ghost" style={styles.back} disabled={busy} onPress={() => router.back()} />
      <Text accessibilityRole="header" style={title}>备份与恢复</Text>
      {native && <Card style={styles.card}><Text style={helper}>最近一次本机备份</Text>
        <Text style={[typography.sectionTitle, { color: c.text }]}>{newest ? BackupService.formatDate(newest.date) : '暂无备份'}</Text>
        <View style={styles.row}><Text style={[typography.body, { color: c.text }]}>自动备份</Text>
          <Switch accessibilityLabel="自动备份" disabled={busy || !settings} value={!!settings?.autoBackup}
            onValueChange={value => void run(() => updateSettings({ autoBackup: value }))} /></View>
        <Text style={helper}>自动备份保留最近 2 份。手动备份单独保留。</Text>
      </Card>}
      {native && <Button title="立即备份" icon="save-outline" disabled={busy} onPress={() => save(false)} />}
      <Button title="导出到其他位置" icon="share-outline" variant="secondary" disabled={busy} onPress={() => save(true)} />
      {native && <Text style={helper}>卸载应用会清除本机备份。换机前请导出一份到其他位置。</Text>}
      <Button title="从文件恢复" icon="folder-open-outline" variant="secondary" disabled={busy} onPress={() => select()} />
      {!selection && errorMessage}
      {native && <SectionHeader title="本机备份文件" />}
      {native && !files.length && <Text style={helper}>创建的备份会显示在这里。</Text>}
      {files.map(file => <Card key={file.uri} style={styles.card}>
        <Text style={[typography.sectionTitle, { color: c.text }]}>{fileKind(file.name)}</Text>
        <Text style={helper}>{BackupService.formatDate(file.date)} · {BackupService.formatSize(file.size)}</Text>
        <Button title="查看恢复预览" variant="ghost" disabled={busy} onPress={() => select(file.uri)} />
      </Card>)}
    </ScrollView>
    <Modal visible={!!selection} animationType="slide" onRequestClose={closePreview}>
      <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
        {selection && preview && after !== undefined && <ScrollView contentContainerStyle={styles.content}>
          <Text accessibilityRole="header" style={title}>{confirming ? '确认覆盖当前账本？' : '恢复预览'}</Text>
          <Text selectable style={helper}>{selection.name}</Text>
          {!confirming && <View style={[styles.modes, !stacked && styles.inline]}>
            <Button title="合并导入" style={stacked ? undefined : styles.flex} accessibilityState={{ selected: !overwrite }} variant={overwrite ? 'secondary' : 'primary'}
              disabled={busy} onPress={() => setOverwrite(false)} />
            <Button title="覆盖导入" style={stacked ? undefined : styles.flex} accessibilityState={{ selected: overwrite }} variant={overwrite ? 'primary' : 'secondary'}
              disabled={busy} onPress={() => setOverwrite(true)} />
          </View>}
          <Card style={styles.card}>
            <Text style={[typography.sectionTitle, { color: c.text }]}>{overwrite ? '覆盖后的账本' : '合并后的账本'}</Text>
            <Text style={helper}>{overwrite
              ? `当前 ${preview.currentCount} 笔 → 恢复后 ${preview.incomingCount} 笔\n其中 ${preview.removed} 笔仅在当前账本中，覆盖后将移除。`
              : `新增 ${preview.added} 笔 · 跳过重复 ${preview.duplicates} 笔\n当前 ${preview.currentCount} 笔 → 合并后 ${preview.currentCount + preview.added} 笔`}</Text>
            <View style={[styles.balances, { borderTopColor: c.border }, !stacked && styles.inline]}>
              <View style={styles.flex}>
                <Text style={helper}>当前余额</Text>
                <Text style={[styles.amount, { color: c.textSecondary }]}>{formatCurrency(preview.balance)}</Text>
              </View>
              <View style={styles.flex}>
                <Text style={helper}>预计余额</Text>
                <Text style={[styles.amount, { color: c.text }]}>{formatCurrency(after)}</Text>
              </View>
            </View>
            <Text style={helper}>余额变化　{after > preview.balance ? '+' : ''}{formatCurrency(after - preview.balance)}</Text>
          </Card>
          <Text style={helper}>{overwrite
            ? '覆盖将替换账单、分类、预算和事件等数据。执行前会保存当前账本的恢复前快照。'
            : '已有账单保留原内容，同时补入备份中缺少的分类、预算和事件等数据。'}</Text>
          {errorMessage}
          <Button title={busy ? '正在恢复…' : confirming ? '确认覆盖并恢复' : overwrite ? '继续确认覆盖' : '确认合并'}
            variant={overwrite ? 'danger' : 'primary'} disabled={busy} onPress={restore} />
          <Button title="取消" variant="secondary" disabled={busy} onPress={closePreview} />
        </ScrollView>}
      </SafeAreaView>
    </Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', gap: spacing.md, padding: spacing.md, paddingBottom: spacing.xl },
  back: { alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48 },
  inline: { flexDirection: 'row' },
  flex: { flex: 1 },
  balances: { gap: spacing.md, paddingTop: spacing.md, marginTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth },
  amount: { fontSize: 21, fontWeight: '600', fontVariant: ['tabular-nums'] },
  card: { gap: spacing.sm },
  modes: { gap: spacing.sm }
});

