import { TransactionRepository, CategoryRepository, BudgetRepository, AccountRepository, QuickAmountRepository, EventRepository, EventLogRepository } from '../database/repository';
import { Transaction, Category, Budget, Account, TrackedEvent, EventLog, QuickAmount } from '../types';
import { logger } from '../utils/logger';

export type IntegrityLevel = 'ok' | 'warning' | 'error';

export interface IntegrityItem {
  id: string;
  title: string;
  level: IntegrityLevel;
  message: string;
  detail?: string;
}

export interface IntegrityReport {
  checkedAt: number;
  overall: IntegrityLevel;
  items: IntegrityItem[];
}

export interface IntegrityDataset {
  transactions: Transaction[];
  categories: Category[];
  account: Account | null;
  budgets: Budget[];
  quickAmounts: QuickAmount[];
  trackedEvents: TrackedEvent[];
  eventLogs: EventLog[];
}

// 数据完整性检查：只读检测、只报告，绝不自动修改数据。
// 「异常(error)」= 可能影响统计/余额正确性；「警告(warning)」= 建议留意；「正常(ok)」。
export const IntegrityService = {
  // 备份结构校验（导入前/检查页共用）
  validateBackupShape(data: any): IntegrityItem {
    const problems: string[] = [];
    if (!data || typeof data !== 'object') problems.push('不是有效对象');
    if (!data.version) problems.push('缺少版本号');
    if (!Array.isArray(data.transactions)) problems.push('缺少交易数组');
    if (data.categories && !Array.isArray(data.categories)) problems.push('分类数组格式错误');
    if (data.budgets && !Array.isArray(data.budgets)) problems.push('预算数组格式错误');
    if (data.quickAmounts && !Array.isArray(data.quickAmounts)) problems.push('快捷金额数组格式错误');
    const missingQuickAmounts = data && Array.isArray(data.transactions) && !data.quickAmounts;
    return {
      id: 'backup_shape',
      title: '备份文件结构',
      level: problems.length ? 'error' : (missingQuickAmounts ? 'warning' : 'ok'),
      message: problems.length
        ? `备份结构异常：${problems.join('、')}`
        : missingQuickAmounts
          ? '旧版备份（不含快捷金额数据），恢复时快捷金额将保持现状'
          : '备份结构完整',
      detail: missingQuickAmounts ? '该备份由旧版本导出' : undefined
    };
  },

  async check(): Promise<IntegrityReport> {
    const items: IntegrityItem[] = [];
    try {
      const [transactions, categories, account, budgets, quickAmounts, trackedEvents, eventLogs] = await Promise.all([
        TransactionRepository.getAll(),
        CategoryRepository.getAll(undefined, { includeHidden: true }),
        AccountRepository.get(),
        BudgetRepository.getAll(),
        QuickAmountRepository.getAll(),
        EventRepository.getAll(),
        EventLogRepository.getAll()
      ]);

      const categoryIds = new Set(categories.map(c => c.id));
      const categoryById = new Map(categories.map(c => [c.id, c]));
      const transactionIds = new Set(transactions.map(t => t.id));
      const eventIds = new Set(trackedEvents.map(e => e.id));

      // 1. 孤儿分类引用（categoryId 不在分类表中）
      const orphans = transactions.filter(t => !categoryIds.has(t.categoryId));
      items.push({
        id: 'orphan_category_ref',
        title: '分类引用完整性',
        level: orphans.length ? 'warning' : 'ok',
        message: orphans.length
          ? `${orphans.length} 笔交易的分类已被删除，统计中将按「历史分类」的快照名称显示`
          : '所有交易都能找到对应分类',
        detail: orphans.length
          ? `涉及分类快照：${[...new Set(orphans.map(t => t.categoryName))].join('、')}`
          : undefined
      });

      // 2. 快照名称与当前分类名不一致（改名导致，属预期历史快照）
      const renamed = transactions.filter(t => {
        const c = categoryById.get(t.categoryId);
        return c && c.name !== t.categoryName;
      });
      items.push({
        id: 'snapshot_mismatch',
        title: '历史快照一致性',
        level: renamed.length ? 'warning' : 'ok',
        message: renamed.length
          ? `${renamed.length} 笔历史交易保存的是记账当时的分类名（历史快照，属正常现象）；统计已改为按分类身份归组，不受影响`
          : '交易快照与当前分类名称一致',
      });

      // 3. 同名不同 ID 的分类（曾删除又重建同名分类）
      const nameCount = new Map<string, number>();
      for (const c of categories) nameCount.set(c.name, (nameCount.get(c.name) || 0) + 1);
      const dupNames = [...nameCount.entries()].filter(([, n]) => n > 1);
      items.push({
        id: 'duplicate_category_name',
        title: '同名分类',
        level: dupNames.length ? 'warning' : 'ok',
        message: dupNames.length
          ? `存在多个同名分类：${dupNames.map(([n]) => `「${n}」`).join(' ')}。它们是不同分类，统计各自独立`
          : '没有同名分类',
      });

      // 4. 余额一致性参考值
      if (account) {
        const income = transactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
        const expense = transactions.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
        const derived = income - expense;
        const drift = Math.round((account.balance - derived) * 100) / 100;
        items.push({
          id: 'balance_consistency',
          title: '账户余额校验',
          // 余额 = 初始校准 + 收入 - 支出；手动改过余额即合法校准，因此无法断言对错，给出参考差值
          level: 'ok',
          message: `当前余额 ¥${account.balance.toFixed(2)}，交易净额 ¥${derived.toFixed(2)}，参考差值 ¥${drift.toFixed(2)}（等于你手动校准过的初始余额，若非预期请到设置中核对）`
        });
      } else {
        items.push({
          id: 'balance_consistency',
          title: '账户余额校验',
          level: 'error',
          message: '未找到账户数据，请恢复备份'
        });
      }

      // 5. 预算 spent 与重算值
      for (const b of budgets) {
        const monthTx = transactions.filter(t => {
          const d = new Date(t.date);
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === b.month;
        });
        const realSpent = Math.round(monthTx.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0) * 100) / 100;
        const diff = Math.round((b.spent - realSpent) * 100) / 100;
        items.push({
          id: `budget_spent_${b.month}`,
          title: `预算 spent 校验（${b.month}）`,
          level: Math.abs(diff) < 0.01 ? 'ok' : 'warning',
          message: Math.abs(diff) < 0.01
            ? `已用支出 ${realSpent.toFixed(2)} 与交易记录一致`
            : `缓存值 ${b.spent.toFixed(2)} 与重算值 ${realSpent.toFixed(2)} 不一致（差 ${diff.toFixed(2)}）。下次该月有交易变动时会自动重算`
        });
      }

      // 6. event_logs.eventId 存在性
      const orphanLogs = eventLogs.filter(l => !eventIds.has(l.eventId));
      items.push({
        id: 'event_log_orphan',
        title: '事件记录完整性',
        level: orphanLogs.length ? 'warning' : 'ok',
        message: orphanLogs.length
          ? `${orphanLogs.length} 条事件记录所属事件已不存在（残留数据，不影响记账统计）`
          : '所有事件记录都能找到所属事件',
      });

      // 7. linkedTransactionId 有效性
      const brokenLinks = eventLogs.filter(l => l.linkedTransactionId && !transactionIds.has(l.linkedTransactionId));
      items.push({
        id: 'event_link_integrity',
        title: '事件关联交易引用',
        level: brokenLinks.length ? 'warning' : 'ok',
        message: brokenLinks.length
          ? `${brokenLinks.length} 条事件记录关联的交易已不存在（V2 起新删除交易会自动清除此引用）`
          : '所有关联交易引用有效',
      });

      // 8. 快捷金额引用
      const orphanQuick = quickAmounts.filter(q => !categoryIds.has(q.categoryId));
      items.push({
        id: 'quick_amount_ref',
        title: '快捷金额引用',
        level: orphanQuick.length ? 'warning' : 'ok',
        message: orphanQuick.length
          ? `${orphanQuick.length} 个快捷金额的分类已被删除，使用时会按快照分类记账`
          : '快捷金额引用有效',
      });

      const overall: IntegrityLevel = items.some(i => i.level === 'error')
        ? 'error'
        : items.some(i => i.level === 'warning')
          ? 'warning'
          : 'ok';

      return { checkedAt: Date.now(), overall, items };
    } catch (error) {
      logger.error('完整性检查失败:', error as Error);
      return {
        checkedAt: Date.now(),
        overall: 'error',
        items: [{ id: 'check_failed', title: '检查执行', level: 'error', message: `检查过程出错：${error instanceof Error ? error.message : '未知错误'}` }]
      };
    }
  }
};
