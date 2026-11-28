import { create } from 'zustand';
import { Transaction, Category, Account, Budget, Settings, QuickAmount, TrackedEvent, EventLog } from '../types';
import {
  TransactionRepository,
  CategoryRepository,
  AccountRepository,
  BudgetRepository,
  SettingsRepository,
  QuickAmountRepository,
  EventRepository,
  EventLogRepository
} from '../database/repository';
import { format } from 'date-fns';
import { logger } from '../utils/logger';
import { refreshCommittedTransaction } from '../utils/recordEditor';

interface AppState {
  isInitialized: boolean;
  isLoading: boolean;
  account: Account | null;
  categories: Category[];
  settings: Settings | null;
  transactions: Transaction[];
  budget: Budget | null;
  quickAmounts: QuickAmount[];
  trackedEvents: TrackedEvent[];
  eventLogs: EventLog[];
  transactionRefreshWarning: string | null;

  initialize: (options?: { keepPage?: boolean }) => Promise<void>;

  refreshAccount: () => Promise<void>;
  refreshCategories: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshTransactions: (options?: {
    type?: 'income' | 'expense';
    categoryId?: string;
    startDate?: number;
    endDate?: number;
    tags?: string[];
    limit?: number;
  }) => Promise<void>;
  refreshBudget: () => Promise<void>;
  refreshQuickAmounts: () => Promise<void>;
  refreshTrackedEvents: () => Promise<void>;
  refreshEventLogs: (eventId: string) => Promise<void>;

  addTransaction: (transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Transaction>;
  updateTransaction: (id: string, updates: Partial<Transaction>) => Promise<Transaction | null>;
  deleteTransaction: (id: string) => Promise<boolean>;
  deleteTransactions: (ids: string[]) => Promise<number>;

  addCategory: (category: Omit<Category, 'id' | 'createdAt' | 'updatedAt'>) => Promise<Category>;
  updateCategory: (id: string, updates: Partial<Category>) => Promise<Category | null>;
  deleteCategory: (id: string) => Promise<boolean>;

  updateAccount: (updates: Partial<Account>) => Promise<Account | null>;

  updateSettings: (updates: Partial<Settings>) => Promise<Settings | null>;

  setBudget: (month: string, amount: number) => Promise<Budget>;

  addQuickAmount: (quickAmount: Omit<QuickAmount, 'id'>) => Promise<QuickAmount>;
  deleteQuickAmount: (id: string) => Promise<void>;

  addEvent: (event: Omit<TrackedEvent, 'id' | 'createdAt' | 'updatedAt'>) => Promise<TrackedEvent>;
  updateEvent: (id: string, updates: Partial<TrackedEvent>) => Promise<TrackedEvent | null>;
  deleteEvent: (id: string) => Promise<boolean>;

  addEventLog: (log: Omit<EventLog, 'id' | 'createdAt'>) => Promise<EventLog>;
  deleteEventLog: (id: string, eventId: string) => Promise<boolean>;
}

export const useAppStore = create<AppState>((set, get) => ({
  isInitialized: false,
  isLoading: true,
  account: null,
  categories: [],
  settings: null,
  transactions: [],
  budget: null,
  quickAmounts: [],
  trackedEvents: [],
  eventLogs: [],
  transactionRefreshWarning: null,

  initialize: async (options) => {
    try {
      if (!options?.keepPage) set({ isLoading: true });

      const [account, categories, settings, budget, quickAmounts, transactions, trackedEvents] = await Promise.all([
        AccountRepository.get(),
        CategoryRepository.getAll(undefined, { includeHidden: true }),
        SettingsRepository.get(),
        BudgetRepository.getByMonth(format(new Date(), 'yyyy-MM')),
        QuickAmountRepository.getAll(),
        TransactionRepository.getAll(),
        EventRepository.getAll()
      ]);

      set({
        isInitialized: true,
        isLoading: false,
        account,
        categories,
        settings,
        budget,
        quickAmounts,
        transactions,
        trackedEvents
      });
    } catch (error) {
      logger.error('Failed to initialize:', error as Error);
      set({ isLoading: false });
      throw error;
    }
  },

  refreshAccount: async () => {
    const account = await AccountRepository.get();
    set({ account });
  },

  refreshCategories: async () => {
    const categories = await CategoryRepository.getAll(undefined, { includeHidden: true });
    set({ categories });
  },

  refreshSettings: async () => {
    const settings = await SettingsRepository.get();
    set({ settings });
  },

  refreshTransactions: async (options) => {
    const transactions = await TransactionRepository.getAll(options);
    set({ transactions });
  },

  refreshBudget: async () => {
    const budget = await BudgetRepository.getByMonth(format(new Date(), 'yyyy-MM'));
    set({ budget });
  },

  refreshQuickAmounts: async () => {
    const quickAmounts = await QuickAmountRepository.getAll();
    set({ quickAmounts });
  },

  refreshTrackedEvents: async () => {
    const trackedEvents = await EventRepository.getAll();
    set({ trackedEvents });
  },

  refreshEventLogs: async (eventId: string) => {
    const eventLogs = await EventLogRepository.getByEventId(eventId);
    set({ eventLogs });
  },

  addTransaction: async (transaction) => {
    set({ transactionRefreshWarning: null });
    const newTransaction = await TransactionRepository.create(transaction);
    await refreshCommittedTransaction([
      () => get().refreshAccount(), () => get().refreshTransactions(),
      () => SettingsRepository.updateStreak(), () => get().refreshSettings(),
      () => BudgetRepository.updateSpent(format(new Date(transaction.date), 'yyyy-MM')), () => get().refreshBudget(),
    ], error => {
      logger.error('账单已保存，但页面刷新失败', error as Error);
      set({ transactionRefreshWarning: '账单已保存，部分页面未刷新，请下拉刷新查看。' });
    });
    return newTransaction;
  },

  updateTransaction: async (id, updates) => {
    set({ transactionRefreshWarning: null });
    // 必须在写库前读取旧数据，否则跨月编辑无法得知旧月份
    const before = await TransactionRepository.getById(id);
    const updated = await TransactionRepository.update(id, updates);
    if (updated) {
      // 跨月编辑：旧月份 + 新月份的预算都要重算（如 9 月改到 10 月，两个月的 spent 都要刷新）
      const newMonth = format(new Date(updated.date), 'yyyy-MM');
      const oldMonth = before ? format(new Date(before.date), 'yyyy-MM') : null;
      const months = new Set<string>([newMonth]);
      if (oldMonth) months.add(oldMonth);
      await refreshCommittedTransaction([
        () => get().refreshAccount(), () => get().refreshTransactions(),
        ...[...months].map(month => () => BudgetRepository.updateSpent(month)), () => get().refreshBudget(),
      ], error => {
        logger.error('账单已更新，但页面刷新失败', error as Error);
        set({ transactionRefreshWarning: '账单已更新，部分页面未刷新，请下拉刷新查看。' });
      });
      // 编辑不改变打卡连续性（仅新增有效交易才推进 streak）
    }
    return updated;
  },

  deleteTransaction: async (id) => {
    const transaction = await TransactionRepository.getById(id);
    const success = await TransactionRepository.delete(id);
    if (success) {
      await get().refreshAccount();
      await get().refreshTransactions();
      // 删除交易不产生新的连续记账天数，也不重置 streak
      if (transaction) {
        await BudgetRepository.updateSpent(format(new Date(transaction.date), 'yyyy-MM'));
        await get().refreshBudget();
      }
    }
    return success;
  },

  deleteTransactions: async (ids) => {
    const months = new Set<string>();
    for (const id of ids) {
      const transaction = await TransactionRepository.getById(id);
      if (transaction) {
        months.add(format(new Date(transaction.date), 'yyyy-MM'));
      }
    }

    const count = await TransactionRepository.deleteMany(ids);
    await get().refreshAccount();
    await get().refreshTransactions();
    for (const month of months) {
      await BudgetRepository.updateSpent(month);
    }
    await get().refreshBudget();
    return count;
  },

  addCategory: async (category) => {
    const newCategory = await CategoryRepository.create(category);
    await get().refreshCategories();
    return newCategory;
  },

  updateCategory: async (id, updates) => {
    const updated = await CategoryRepository.update(id, updates);
    if (updated) {
      await get().refreshCategories();
    }
    return updated;
  },

  deleteCategory: async (id) => {
    const success = await CategoryRepository.delete(id);
    if (success) {
      await get().refreshCategories();
    }
    return success;
  },

  updateAccount: async (updates) => {
    const updated = await AccountRepository.update(updates);
    if (updated) {
      set({ account: updated });
    }
    return updated;
  },

  updateSettings: async (updates) => {
    const updated = await SettingsRepository.update(updates);
    if (updated) {
      set({ settings: updated });
    }
    return updated;
  },

  setBudget: async (month, amount) => {
    let budget = await BudgetRepository.getByMonth(month);

    if (budget) {
      budget = await BudgetRepository.update(budget.id, { amount });
    } else {
      budget = await BudgetRepository.create({ month, amount, spent: 0 });
    }

    await BudgetRepository.updateSpent(month);
    set({ budget: await BudgetRepository.getByMonth(month) });
    return budget!;
  },

  addQuickAmount: async (quickAmount) => {
    const newQuickAmount = await QuickAmountRepository.create(quickAmount);
    await get().refreshQuickAmounts();
    return newQuickAmount;
  },

  deleteQuickAmount: async (id) => {
    await QuickAmountRepository.delete(id);
    await get().refreshQuickAmounts();
  },

  addEvent: async (event) => {
    const newEvent = await EventRepository.create(event);
    await get().refreshTrackedEvents();
    return newEvent;
  },

  updateEvent: async (id, updates) => {
    const updated = await EventRepository.update(id, updates);
    if (updated) {
      await get().refreshTrackedEvents();
    }
    return updated;
  },

  deleteEvent: async (id) => {
    const success = await EventRepository.delete(id);
    if (success) {
      await get().refreshTrackedEvents();
      set({ eventLogs: [] });
    }
    return success;
  },

  addEventLog: async (log) => {
    const newLog = await EventLogRepository.create(log);
    await get().refreshEventLogs(log.eventId);
    return newLog;
  },

  deleteEventLog: async (id, eventId) => {
    const success = await EventLogRepository.delete(id);
    if (success) {
      await get().refreshEventLogs(eventId);
    }
    return success;
  }
}));
