import { File, Directory, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { shanghaiMonthWindow, refreshNativeBudget, TransactionRepository, CategoryRepository, AccountRepository, BudgetRepository, SettingsRepository, QuickAmountRepository, EventRepository, EventLogRepository } from '../database/repository';
import { getNativeDatabase, withNativeWriteTransaction } from '../database/native';
import { Transaction, Category, Account, Budget, Settings, QuickAmount, TrackedEvent, EventLog } from '../types';
import { APP_VERSION } from '../config/version';
import { isPaydayPlan } from '../utils/paydayForecast';
import { logger } from '../utils/logger';

const BACKUP_VERSION = '1.0.0';
const WEB_SAFETY_SNAPSHOT_KEY = 'ledger_pre_restore_snapshot';

type BackupSettings = Omit<Settings, 'pinCode' | 'operationPassword' | 'isAppLocked' | 'biometricEnabled'>;

function portableSettings(settings: Settings | BackupSettings | null): BackupSettings | null {
  if (!settings) return null;
  const { id, theme, defaultCategories, autoBackup, backupPath, lastBackupDate,
    streakDays, lastRecordDate, unlockedThemes, createdAt, updatedAt } = settings;
  return { paydayPlan: settings.paydayPlan ?? null, id, theme, defaultCategories, autoBackup, backupPath, lastBackupDate,
    streakDays, lastRecordDate, unlockedThemes, createdAt, updatedAt };
}

export interface BackupData {
  version: string;
  exportedAt: number;
  appVersion: string;
  transactions: Transaction[];
  categories: Category[];
  account: Account | null;
  budgets: Budget[];
  settings: BackupSettings | null;
  trackedEvents?: TrackedEvent[];
  eventLogs?: EventLog[];
  // V2 新增：旧备份无此字段时按 [] 处理，向后兼容
  quickAmounts?: QuickAmount[];
}

export interface BackupResult {
  success: boolean;
  message: string;
  uri?: string;
}

async function ensureBackupDir(): Promise<Directory | null> {
  try {
    logger.debug('确保备份目录存在');
    logger.debug('Platform:', Platform.OS);

    if (Platform.OS === 'web') {
      logger.debug('Web平台，无需创建备份目录');
      return null;
    }

    if (!Paths.document) {
      logger.error('document目录不可用');
      return null;
    }

    const backupDir = new Directory(Paths.document, 'backups');
    logger.debug('备份目录路径:', backupDir.uri);

    if (backupDir.exists) {
      logger.debug('备份目录已存在');
      return backupDir;
    }

    logger.debug('创建备份目录...');
    try {
      await backupDir.create({ intermediates: true });
      logger.debug('备份目录创建成功');

      if (backupDir.exists) {
        logger.debug('验证：备份目录确实存在');
        return backupDir;
      } else {
        logger.error('验证失败：备份目录创建后仍不存在');
        return null;
      }
    } catch (createError) {
      logger.error('创建目录时出错:', createError as Error);

      if (backupDir.exists) {
        logger.debug('尽管创建失败，但目录存在，继续使用');
        return backupDir;
      }

      return null;
    }
  } catch (e) {
    logger.error('创建备份目录失败:', e as Error);
    return null;
  }
}

async function collectBackup(): Promise<BackupData> {
  const [transactions, categories, account, budgets, settings, quickAmounts, trackedEvents, eventLogs] = await Promise.all([
    TransactionRepository.getAll(),
    CategoryRepository.getAll(undefined, { includeHidden: true }),
    AccountRepository.get(), BudgetRepository.getAll(), SettingsRepository.get(),
    QuickAmountRepository.getAll(), EventRepository.getAll(), EventLogRepository.getAll()
  ]);
  return {
    version: BACKUP_VERSION, exportedAt: Date.now(), appVersion: APP_VERSION,
    transactions, categories, account, budgets, settings: portableSettings(settings),
    quickAmounts, trackedEvents, eventLogs
  };
}

export const BackupService = {
  async exportData(): Promise<BackupResult> {
    try {
      logger.debug('开始导出数据');

      const backupData = await collectBackup();
      const jsonString = JSON.stringify(backupData, null, 2);
      const fileName = `xiaolin_backup_${new Date().toISOString().slice(0,10)}_${Date.now()}.json`;

      if (Platform.OS === 'web') {
        logger.debug('Web平台，使用浏览器下载');
        try {
          const blob = new Blob([jsonString], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          a.style.display = 'none';
          document.body.appendChild(a);
          a.click();
          setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          }, 100);
          logger.info('Web下载成功');
          return { success: true, message: '备份文件已下载' };
        } catch (webError) {
          logger.error('Web下载失败:', webError as Error);
          return { success: false, message: '下载失败，请重试' };
        }
      }

      const backupDir = await ensureBackupDir();
      if (!backupDir) {
        return { success: false, message: '无法创建备份目录' };
      }

      const file = new File(backupDir, fileName);
      logger.debug('写入文件:', file.uri);

      await file.write(jsonString, { encoding: 'utf8' });
      logger.debug('文件写入成功');

      const shareAvailable = await Sharing.isAvailableAsync();
      if (shareAvailable) {
        logger.debug('启动分享...');
        await Sharing.shareAsync(file.uri, {
          mimeType: 'application/json',
          dialogTitle: '保存备份文件',
          UTI: 'public.json'
        });
        return { success: true, message: '请选择保存位置', uri: file.uri };
      }

      return { success: true, message: `备份已保存: ${fileName}`, uri: file.uri };
    } catch (error) {
      logger.error('导出失败:', error as Error);
      return {
        success: false,
        message: error instanceof Error ? error.message : '导出失败'
      };
    }
  },

  async previewImport(data: BackupData) {
    const [current, account] = await Promise.all([TransactionRepository.getAll(), AccountRepository.get()]);
    const existing = new Set(current.map(row => row.id));
    const incoming = new Set<string>();
    let added = 0;
    let delta = 0;
    for (const row of data.transactions) {
      if (!row || typeof row.id !== 'string' || !row.id || !Number.isFinite(row.amount)
        || (row.type !== 'income' && row.type !== 'expense')) throw new Error('备份中有无效的账单，请检查文件');
      if (incoming.has(row.id)) throw new Error('备份内有重复的账单编号，请检查文件');
      incoming.add(row.id);
      if (!existing.has(row.id)) {
        added++;
        delta += row.type === 'income' ? row.amount : -row.amount;
      }
    }
    const balance = account?.balance ?? 0;
    return {
      currentCount: current.length, incomingCount: incoming.size, added, duplicates: incoming.size - added,
      removed: current.length - (incoming.size - added), balance,
      mergedBalance: Platform.OS === 'web' ? balance : balance + delta,
      replacedBalance: data.account?.balance ?? balance
    };
  },

  async importData(uri?: string): Promise<{ success: boolean; data?: BackupData; name?: string; message: string }> {
    try {
      logger.debug('开始导入数据');

      let fileUri = uri;
      let name = uri?.split('/').pop();
      let pickedFile: Blob | undefined;
      if (!fileUri) {
        const result = await DocumentPicker.getDocumentAsync({
          type: 'application/json', copyToCacheDirectory: true
        });
        if (result.canceled) return { success: false, message: '用户取消' };
        const asset = result.assets?.[0];
        fileUri = asset?.uri;
        name = asset?.name;
        pickedFile = asset?.file;
      }
      if (!fileUri) {
        return { success: false, message: '未选择文件' };
      }

      logger.debug('选择文件:', fileUri);

      const content = pickedFile ? await pickedFile.text() : await new File(fileUri).text();
      logger.debug('文件内容读取成功，长度:', content.length);

      const data: BackupData = JSON.parse(content);

      const validation = BackupService.validateBackupData(data);
      if (!validation.valid) {
        return { success: false, message: validation.message || '无效的备份文件格式' };
      }

      logger.debug('备份验证通过:', {
        version: data.version,
        transactions: data.transactions.length,
        categories: data.categories?.length || 0
      });

      return { success: true, data, name, message: '文件读取成功' };
    } catch (error) {
      logger.error('导入失败:', error as Error);
      return {
        success: false,
        message: error instanceof Error ? error.message : '导入失败'
      };
    }
  },

  validateBackupData(data: any): { valid: boolean; message?: string } {
    if (!data || typeof data !== 'object') return { valid: false, message: '备份文件不是有效的 JSON 对象' };
    const legacySnapshot = data.version === undefined && Number.isFinite(data.savedAt)
      && ['transactions', 'categories', 'budgets', 'quickAmounts', 'trackedEvents', 'eventLogs']
        .every(key => Array.isArray(data[key])) && 'account' in data && 'settings' in data;
    if (!data.version && !legacySnapshot) return { valid: false, message: '备份文件缺少版本信息' };
    if (!Array.isArray(data.transactions)) return { valid: false, message: '备份文件缺少交易数据' };
    if (data.categories && !Array.isArray(data.categories)) return { valid: false, message: '备份文件分类数据格式错误' };
    if (data.budgets && !Array.isArray(data.budgets)) return { valid: false, message: '备份文件预算数据格式错误' };
    if (data.quickAmounts && !Array.isArray(data.quickAmounts)) return { valid: false, message: '备份文件快捷金额数据格式错误' };
    if (data.settings?.paydayPlan != null && !isPaydayPlan(data.settings.paydayPlan)) {
      return { valid: false, message: '工资日预测设置格式有误' };
    }
    return { valid: true };
  },

  // 恢复前的安全快照：原生端写入备份目录文件，Web 端写入 AsyncStorage。
  // 恢复失败时可由此快照回滚，避免出现"半恢复"状态。
  async createSafetySnapshot(): Promise<boolean> {
    try {
      const snapshot = await collectBackup();
      if (Platform.OS === 'web') {
        await AsyncStorage.setItem(WEB_SAFETY_SNAPSHOT_KEY, JSON.stringify(snapshot));
      } else {
        const backupDir = await ensureBackupDir();
        if (!backupDir) return false;
        const file = new File(backupDir, `pre_restore_${Date.now()}.json`);
        await file.write(JSON.stringify(snapshot), { encoding: 'utf8' });
      }
      logger.info('恢复前安全快照已创建');
      return true;
    } catch (error) {
      logger.error('创建安全快照失败:', error as Error);
      return false;
    }
  },

  async restoreData(data: BackupData, overwrite: boolean): Promise<BackupResult> {
    try {
      logger.debug('开始恢复数据:', { overwrite });

      const validation = this.validateBackupData(data);
      if (!validation.valid) {
        return { success: false, message: validation.message || '无效的备份文件' };
      }

      // 1. 恢复前先创建当前数据的安全快照
      if (!await this.createSafetySnapshot()) return { success: false, message: '安全快照创建失败，已中止操作，原数据保留' };

      const quickAmounts: QuickAmount[] = data.quickAmounts ?? [];
      const trackedEvents: TrackedEvent[] = data.trackedEvents ?? [];
      const eventLogs: EventLog[] = data.eventLogs ?? [];
      const categories: Category[] = data.categories ?? [];
      const budgets: Budget[] = data.budgets ?? [];

      if (Platform.OS === 'web') {
        return await this.restoreWeb(data, quickAmounts, categories, budgets, trackedEvents, eventLogs, overwrite);
      }

      // 2. 原生端：整体置于一个事务，任何一步失败整体回滚，不会留下半恢复状态。
      //    注意：直接按原始 id 写入（历史上曾用 Repository.create 导致 id/时间戳被重新生成、事件关联失效）。
      await withNativeWriteTransaction(async db => {
        if (overwrite) {
          await db.execAsync(`
            DELETE FROM transactions;
            DELETE FROM budgets;
            DELETE FROM categories;
            DELETE FROM quick_amounts;
            DELETE FROM tracked_events;
            DELETE FROM event_logs;
          `);
        }

        const now = Date.now();
        let balanceDelta = 0;
        const affectedMonths = new Set<string>();
        for (const t of data.transactions) {
          const inserted = await db.runAsync(
            `INSERT INTO transactions (id, amount, type, categoryId, categoryName, categoryIcon, note, tags, attachments, date, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
            [t.id, t.amount, t.type, t.categoryId, t.categoryName, t.categoryIcon, t.note || '', JSON.stringify(t.tags || []), JSON.stringify(t.attachments || []), t.date, t.createdAt || now, t.updatedAt || now]
          );
          if (!overwrite && inserted.changes > 0) {
            if (!Number.isFinite(t.amount) || (t.type !== 'income' && t.type !== 'expense')) {
              throw new Error('备份中的交易金额或收支类型无效');
            }
            balanceDelta += t.type === 'income' ? t.amount : -t.amount;
            if (t.type === 'expense') affectedMonths.add(shanghaiMonthWindow(t.date).month);
          }
        }

        for (const c of categories) {
          await db.runAsync(
            `INSERT OR IGNORE INTO categories (id, name, icon, type, isDefault, isVisible, sortOrder, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [c.id, c.name, c.icon, c.type, c.isDefault ? 1 : 0, c.isVisible ? 1 : 0, c.sortOrder ?? 0, c.createdAt || now, c.updatedAt || now]
          );
        }

        for (const q of quickAmounts) {
          await db.runAsync(
            `INSERT OR IGNORE INTO quick_amounts (id, amount, type, categoryId, categoryName, categoryIcon)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [q.id, q.amount, q.type, q.categoryId, q.categoryName, q.categoryIcon]
          );
        }

        for (const e of trackedEvents) {
          await db.runAsync(
            `INSERT OR IGNORE INTO tracked_events (id, name, icon, suggestedIntervalDays, notifyEnabled, sortOrder, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [e.id, e.name, e.icon, e.suggestedIntervalDays, e.notifyEnabled ? 1 : 0, e.sortOrder ?? 0, e.createdAt || now, e.updatedAt || now]
          );
        }

        for (const l of eventLogs) {
          await db.runAsync(
            `INSERT OR IGNORE INTO event_logs (id, eventId, occurredAt, note, amount, linkedTransactionId, createdAt)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [l.id, l.eventId, l.occurredAt, l.note || '', l.amount || 0, l.linkedTransactionId, l.createdAt || now]
          );
        }

        for (const b of budgets) {
          if (overwrite) {
            await db.runAsync(
              `INSERT INTO budgets (id, month, amount, spent, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`,
              [b.id, b.month, b.amount, b.spent || 0, b.createdAt || now, b.updatedAt || now]
            );
          } else {
            const existing = await db.getFirstAsync<any>('SELECT id FROM budgets WHERE month = ?', [b.month]);
            if (!existing) {
              affectedMonths.add(b.month);
              await db.runAsync(
                `INSERT INTO budgets (id, month, amount, spent, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`,
                [b.id, b.month, b.amount, b.spent || 0, b.createdAt || now, b.updatedAt || now]
              );
            }
          }
        }

        if (overwrite && data.account) {
          await db.runAsync(
            `INSERT OR REPLACE INTO accounts (id, name, balance, warningThreshold, largeAmountThreshold, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [data.account.id || 'default', data.account.name, data.account.balance, data.account.warningThreshold ?? 100, data.account.largeAmountThreshold ?? 500, data.account.createdAt || now, now]
          );
        } else if (!overwrite && balanceDelta !== 0) {
          await db.runAsync('UPDATE accounts SET balance = balance + ?, updatedAt = ? WHERE id = ?',
            [balanceDelta, now, 'default']);
        }
        for (const month of affectedMonths) {
          const monthDate = Date.parse(month + '-01T00:00:00+08:00');
          await refreshNativeBudget(db, monthDate);
        }

        if (data.settings && overwrite) {
          await db.runAsync(
            `UPDATE settings SET paydayPlan = ?, theme = ?, defaultCategories = ?, autoBackup = ?, backupPath = ?, lastBackupDate = ?, streakDays = ?, lastRecordDate = ?, unlockedThemes = ?, updatedAt = ? WHERE id = ?`,
            [
              data.settings.paydayPlan ? JSON.stringify(data.settings.paydayPlan) : null,
              data.settings.theme || 'system',
              data.settings.defaultCategories ? 1 : 0,
              data.settings.autoBackup ? 1 : 0,
              data.settings.backupPath,
              data.settings.lastBackupDate,
              data.settings.streakDays || 0,
              data.settings.lastRecordDate,
              JSON.stringify(data.settings.unlockedThemes || []),
              now,
              'default'
            ]
          );
        }

        // 校验：交易条数必须与备份一致，否则抛错触发整体回滚
        const count = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM transactions');
        if (overwrite && (count?.count ?? 0) < data.transactions.length) {
          throw new Error(`恢复校验失败：交易条数 ${count?.count} < 备份 ${data.transactions.length}`);
        }
      });

      logger.info('数据恢复完成（事务已提交）');
      return { success: true, message: '数据恢复成功' };
    } catch (error) {
      logger.error('恢复失败（已回滚）:', error as Error);
      return {
        success: false,
        message: error instanceof Error ? error.message : '恢复失败'
      };
    }
  },

  // Web 端恢复：AsyncStorage 无事务，采用「安全快照 + 失败回写」策略
  async restoreWeb(
    data: BackupData,
    quickAmounts: QuickAmount[],
    categories: Category[],
    budgets: Budget[],
    trackedEvents: TrackedEvent[],
    eventLogs: EventLog[],
    overwrite: boolean
  ): Promise<BackupResult> {
    const webRepo = await import('../database/webStorage');
    try {
      if (overwrite) {
        await webRepo.restoreFromBackup(
          data.transactions,
          categories,
          budgets,
          quickAmounts,
          trackedEvents,
          eventLogs,
          data.account,
          portableSettings(data.settings)
        );
      } else {
        await webRepo.mergeFromBackup(
          data.transactions,
          categories,
          budgets,
          quickAmounts,
          trackedEvents,
          eventLogs
        );
      }
      return { success: true, message: '数据恢复成功' };
    } catch (error) {
      logger.error('Web恢复失败，尝试回滚安全快照:', error as Error);
      try {
        const snapshotStr = await AsyncStorage.getItem(WEB_SAFETY_SNAPSHOT_KEY);
        if (snapshotStr) {
          const snap = JSON.parse(snapshotStr);
          await webRepo.restoreFromBackup(
            snap.transactions || [], snap.categories || [], snap.budgets || [],
            snap.quickAmounts || [], snap.trackedEvents || [], snap.eventLogs || [],
            snap.account, portableSettings(snap.settings)
          );
          logger.info('Web安全快照回滚完成');
        }
      } catch (rollbackError) {
        logger.error('Web快照回滚也失败:', rollbackError as Error);
      }
      return { success: false, message: error instanceof Error ? error.message : '恢复失败，已尝试回滚' };
    }
  },

  // 清除全部数据（设置页「危险区」唯一入口，统一走数据层）
  async clearAllData(): Promise<{ success: boolean; message: string }> {
    try {
      if (!await this.createSafetySnapshot()) return { success: false, message: '安全快照创建失败，已中止操作，原数据保留' };
      if (Platform.OS === 'web') {
        const { clearAllData: webClear } = await import('../database/webStorage');
        await webClear();
      } else {
        await withNativeWriteTransaction(async db => {
          await db.execAsync(`
            DELETE FROM transactions;
            DELETE FROM budgets;
            DELETE FROM quick_amounts;
            DELETE FROM tracked_events;
            DELETE FROM event_logs;
          `);
          await db.runAsync('UPDATE accounts SET balance = 0, updatedAt = ? WHERE id = ?', [Date.now(), 'default']);
        });
        const check = await getNativeDatabase().getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM transactions');
        if ((check?.count ?? 0) > 0) throw new Error('清除数据校验失败');
      }
      logger.info('全部数据已清除');
      return { success: true, message: '数据已清除' };
    } catch (error) {
      logger.error('清除数据失败:', error as Error);
      return { success: false, message: error instanceof Error ? error.message : '清除数据失败' };
    }
  },

  async autoBackup(): Promise<BackupResult> {
    return this.saveLocalBackup('auto');
  },

  async saveLocalBackup(kind: 'auto' | 'manual'): Promise<BackupResult> {
    try {
      logger.debug('自动备份');

      if (Platform.OS === 'web') {
        logger.debug('Web平台，跳过自动备份');
        return { success: true, message: 'Web平台无需自动备份' };
      }

      const backupDir = await ensureBackupDir();
      if (!backupDir) {
        return { success: false, message: '无法创建备份目录' };
      }

      const backupData = await collectBackup();
      const fileName = `${kind}_backup_${new Date().toISOString().slice(0,10)}_${Date.now()}.json`;
      const file = new File(backupDir, fileName);

      await file.write(JSON.stringify(backupData), { encoding: 'utf8' });
      if (kind === 'auto') {
        await this.cleanupOldBackups(backupDir, 2);
        await SettingsRepository.update({ lastBackupDate: Date.now() });
      }
      return { success: true, message: '备份已创建', uri: file.uri };
    } catch (error) {
      logger.error('自动备份失败:', error as Error);
      return {
        success: false,
        message: error instanceof Error ? error.message : '自动备份失败'
      };
    }
  },

  async cleanupOldBackups(backupDir: Directory, maxCount: number): Promise<void> {
    try {
      logger.debug(`清理旧备份，保留最新${maxCount}份`);

      const autoBackups: { name: string; file: File; date: number }[] = [];

      const files = backupDir.list();
      for (const item of files) {
        if (item instanceof File && item.name.startsWith('auto_backup_') && item.name.endsWith('.json')) {
          try {
            const info = item.info();
            autoBackups.push({
              name: item.name,
              file: item,
              date: info.modificationTime || 0
            });
          } catch (e) {
            logger.warn('获取文件信息失败:', { name: item.name, error: e });
          }
        }
      }

      autoBackups.sort((a, b) => b.date - a.date);
      logger.debug(`找到${autoBackups.length}个自动备份文件`);

      if (autoBackups.length > maxCount) {
        const toDelete = autoBackups.slice(maxCount);
        logger.debug(`需要删除${toDelete.length}个旧备份`);

        for (const backup of toDelete) {
          try {
            await backup.file.delete();
            logger.debug('已删除旧备份:', backup.name);
          } catch (e) {
            logger.warn('删除旧备份失败:', { name: backup.name, error: e });
          }
        }
      }
    } catch (error) {
      logger.error('清理旧备份失败:', error as Error);
    }
  },

  async shouldAutoBackup(): Promise<boolean> {
    try {
      const settings = await SettingsRepository.get();
      if (!settings?.autoBackup) return false;

      const lastBackup = settings.lastBackupDate || 0;
      const oneDayMs = 24 * 60 * 60 * 1000;

      return Date.now() - lastBackup >= oneDayMs;
    } catch {
      return false;
    }
  },

  async getBackupFiles(): Promise<{ name: string; uri: string; date: number; size: number }[]> {
    try {
      if (Platform.OS === 'web') {
        logger.debug('Web平台，无备份文件列表');
        return [];
      }

      if (!Paths.document) {
        logger.debug('document目录不可用');
        return [];
      }

      const backupDir = new Directory(Paths.document, 'backups');

      if (!backupDir.exists) {
        logger.debug('备份目录不存在');
        return [];
      }

      const backups: { name: string; uri: string; date: number; size: number }[] = [];

      try {
        const files = backupDir.list();

        for (const file of files) {
          if (file.name.endsWith('.json')) {
            try {
              const info = file.info();
              backups.push({
                name: file.name,
                uri: file.uri,
                date: info.modificationTime || 0,
                size: info.size || 0
              });
            } catch (e) {
              logger.warn('获取文件信息失败:', { name: file.name, error: e });
            }
          }
        }
      } catch (listError) {
        logger.error('列出备份文件失败:', listError as Error);
        return [];
      }

      return backups.sort((a, b) => b.date - a.date);
    } catch (error) {
      logger.error('获取备份文件列表失败:', error as Error);
      return [];
    }
  },

  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  },

  formatDate(timestamp: number): string {
    if (!timestamp) return '未知';
    return new Date(timestamp).toLocaleString('zh-CN');
  }
};
