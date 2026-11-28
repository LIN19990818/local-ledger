import AsyncStorage from '@react-native-async-storage/async-storage';
import { Transaction, Category, Account, Budget, Settings, QuickAmount, TrackedEvent, EventLog } from '../types';
import { format } from 'date-fns';
import {validateAccountBalance} from '../utils/accountBalance';

const STORAGE_KEYS = {
  TRANSACTIONS: 'ledger_transactions',
  CATEGORIES: 'ledger_categories',
  ACCOUNT: 'ledger_account',
  BUDGETS: 'ledger_budgets',
  SETTINGS: 'ledger_settings',
  QUICK_AMOUNTS: 'ledger_quick_amounts',
  TRACKED_EVENTS: 'ledger_tracked_events',
  EVENT_LOGS: 'ledger_event_logs'
};

const generateId = (): string => {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
};

let initialized = false;

const defaultCategoriesData: Omit<Category, 'createdAt' | 'updatedAt'>[] = [
  { id: 'food', name: '餐饮', icon: '🍜', type: 'expense', isDefault: true, isVisible: true, sortOrder: 0 },
  { id: 'transport', name: '交通', icon: '🚌', type: 'expense', isDefault: true, isVisible: true, sortOrder: 1 },
  { id: 'shopping', name: '购物', icon: '🛒', type: 'expense', isDefault: true, isVisible: true, sortOrder: 2 },
  { id: 'entertainment', name: '娱乐', icon: '🎮', type: 'expense', isDefault: true, isVisible: true, sortOrder: 3 },
  { id: 'medical', name: '医疗', icon: '💊', type: 'expense', isDefault: true, isVisible: true, sortOrder: 4 },
  { id: 'education', name: '教育', icon: '📚', type: 'expense', isDefault: true, isVisible: true, sortOrder: 5 },
  { id: 'housing', name: '住房', icon: '🏠', type: 'expense', isDefault: true, isVisible: true, sortOrder: 6 },
  { id: 'communication', name: '通讯', icon: '📱', type: 'expense', isDefault: true, isVisible: true, sortOrder: 7 },
  { id: 'other_expense', name: '其他支出', icon: '📦', type: 'expense', isDefault: true, isVisible: true, sortOrder: 8 },
  { id: 'salary', name: '工资', icon: '💰', type: 'income', isDefault: true, isVisible: true, sortOrder: 0 },
  { id: 'bonus', name: '奖金', icon: '🎁', type: 'income', isDefault: true, isVisible: true, sortOrder: 1 },
  { id: 'investment', name: '投资收益', icon: '📈', type: 'income', isDefault: true, isVisible: true, sortOrder: 2 },
  { id: 'parttime', name: '兼职', icon: '💼', type: 'income', isDefault: true, isVisible: true, sortOrder: 3 },
  { id: 'reimbursement', name: '报销', icon: '🧾', type: 'income', isDefault: true, isVisible: true, sortOrder: 4 },
  { id: 'other_income', name: '其他收入', icon: '💵', type: 'income', isDefault: true, isVisible: true, sortOrder: 5 },
];

export const initDatabase = async (): Promise<void> => {
  if (initialized) return;
  
  const accountStr = await AsyncStorage.getItem(STORAGE_KEYS.ACCOUNT);
  if (!accountStr) {
    const now = Date.now();
    await AsyncStorage.setItem(STORAGE_KEYS.ACCOUNT, JSON.stringify({
      id: 'default',
      name: '默认账户',
      balance: 0,
      warningThreshold: 100,
      largeAmountThreshold: 500,
      createdAt: now,
      updatedAt: now
    }));
  }
  
  const categoriesStr = await AsyncStorage.getItem(STORAGE_KEYS.CATEGORIES);
  const existingCategories: Category[] = categoriesStr ? JSON.parse(categoriesStr) : [];
  
  const now = Date.now();
  let needsUpdate = false;
  
  for (const defaultCat of defaultCategoriesData) {
    const exists = existingCategories.find(c => c.id === defaultCat.id);
    if (!exists) {
      existingCategories.push({
        ...defaultCat,
        createdAt: now,
        updatedAt: now
      });
      needsUpdate = true;
    }
  }
  
  if (needsUpdate) {
    await AsyncStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(existingCategories));
  }
  
  const settingsStr = await AsyncStorage.getItem(STORAGE_KEYS.SETTINGS);
  if (!settingsStr) {
    const now = Date.now();
    await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify({
      id: 'default',
      isAppLocked: false,
      biometricEnabled: false,
      pinCode: null,
      theme: 'system',
      defaultCategories: true,
      autoBackup: true,
      backupPath: null,
      lastBackupDate: null,
      streakDays: 0,
      lastRecordDate: null,
      unlockedThemes: [],
      createdAt: now,
      updatedAt: now
    }));
  }
  
  initialized = true;
};

export const getDatabase = () => {
  return { isWeb: true };
};

export const closeDatabase = async (): Promise<void> => {
  initialized = false;
};

const getTransactions = async (): Promise<Transaction[]> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.TRANSACTIONS);
  return str ? JSON.parse(str) : [];
};

const saveTransactions = async (transactions: Transaction[]) => {
  await AsyncStorage.setItem(STORAGE_KEYS.TRANSACTIONS, JSON.stringify(transactions));
};

const getCategories = async (): Promise<Category[]> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.CATEGORIES);
  return str ? JSON.parse(str) : [];
};

const saveCategories = async (categories: Category[]) => {
  await AsyncStorage.setItem(STORAGE_KEYS.CATEGORIES, JSON.stringify(categories));
};

const getAccount = async (): Promise<Account | null> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.ACCOUNT);
  return str ? JSON.parse(str) : null;
};

const saveAccount = async (account: Account) => {
  await AsyncStorage.setItem(STORAGE_KEYS.ACCOUNT, JSON.stringify(account));
};

const getBudgets = async (): Promise<Budget[]> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.BUDGETS);
  return str ? JSON.parse(str) : [];
};

const saveBudgets = async (budgets: Budget[]) => {
  await AsyncStorage.setItem(STORAGE_KEYS.BUDGETS, JSON.stringify(budgets));
};

const getSettings = async (): Promise<Settings | null> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.SETTINGS);
  if (str) {
    return JSON.parse(str);
  }
  
  const defaultSettings: Settings = {
    id: 'settings',
    isAppLocked: false,
    biometricEnabled: false,
    pinCode: null,
    operationPassword: null,
    theme: 'system',
    defaultCategories: true,
    autoBackup: false,
    backupPath: '',
    lastBackupDate: null,
    streakDays: 0,
    lastRecordDate: null,
    unlockedThemes: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(defaultSettings));
  return defaultSettings;
};

const saveSettings = async (settings: Settings) => {
  await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
};

const updateSettings = async (updates: Partial<Settings>): Promise<Settings | null> => {
  const settings = await getSettings();
  if (!settings) return null;
  
  const now = Date.now();
  const updated = { ...settings, ...updates, updatedAt: now };
  await AsyncStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updated));
  return updated;
};

const getQuickAmounts = async (): Promise<QuickAmount[]> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.QUICK_AMOUNTS);
  return str ? JSON.parse(str) : [];
};

const saveQuickAmounts = async (quickAmounts: QuickAmount[]) => {
  await AsyncStorage.setItem(STORAGE_KEYS.QUICK_AMOUNTS, JSON.stringify(quickAmounts));
};

export const TransactionRepository = {
  async create(transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Promise<Transaction> {
    const transactions = await getTransactions();
    const now = Date.now();
    const id = generateId();
    const newTransaction: Transaction = { ...transaction, id, createdAt: now, updatedAt: now };
    transactions.push(newTransaction);
    await saveTransactions(transactions);
    
    const account = await getAccount();
    if (account) {
      account.balance += transaction.type === 'income' ? transaction.amount : -transaction.amount;
      account.updatedAt = now;
      await saveAccount(account);
    }
    
    return newTransaction;
  },
  
  async update(id: string, updates: Partial<Transaction>): Promise<Transaction | null> {
    const transactions = await getTransactions();
    const index = transactions.findIndex(t => t.id === id);
    if (index === -1) return null;
    
    const oldTransaction = transactions[index];
    const now = Date.now();
    const updated = { ...oldTransaction, ...updates, updatedAt: now };
    transactions[index] = updated;
    await saveTransactions(transactions);
    
    const account = await getAccount();
    if (account && (updates.amount !== undefined || updates.type !== undefined)) {
      const oldAmount = oldTransaction.type === 'expense' ? -oldTransaction.amount : oldTransaction.amount;
      const newAmount = updated.type === 'expense' ? -updated.amount : updated.amount;
      account.balance += newAmount - oldAmount;
      account.updatedAt = now;
      await saveAccount(account);
    }
    
    return updated;
  },
  
  async delete(id: string): Promise<boolean> {
    const transactions = await getTransactions();
    const index = transactions.findIndex(t => t.id === id);
    if (index === -1) return false;
    
    const transaction = transactions[index];
    const now = Date.now();
    
    const account = await getAccount();
    if (account) {
      account.balance += transaction.type === 'expense' ? transaction.amount : -transaction.amount;
      account.updatedAt = now;
      await saveAccount(account);
    }
    
    transactions.splice(index, 1);
    await saveTransactions(transactions);

    // 事件关联安全策略：保留 event_log，仅清除对已删除交易的引用
    const logs = await getEventLogs();
    let logsDirty = false;
    for (const l of logs) {
      if (l.linkedTransactionId === id) {
        l.linkedTransactionId = null;
        logsDirty = true;
      }
    }
    if (logsDirty) await saveEventLogs(logs);

    return true;
  },
  
  async getById(id: string): Promise<Transaction | null> {
    const transactions = await getTransactions();
    return transactions.find(t => t.id === id) || null;
  },
  
  async getAll(options?: {
    type?: 'income' | 'expense';
    categoryId?: string;
    startDate?: number;
    endDate?: number;
    tags?: string[];
    limit?: number;
    offset?: number;
  }): Promise<Transaction[]> {
    let transactions = await getTransactions();
    
    if (options?.type) {
      transactions = transactions.filter(t => t.type === options.type);
    }
    if (options?.categoryId) {
      transactions = transactions.filter(t => t.categoryId === options.categoryId);
    }
    if (options?.startDate) {
      transactions = transactions.filter(t => t.date >= options.startDate!);
    }
    if (options?.endDate) {
      transactions = transactions.filter(t => t.date <= options.endDate!);
    }
    if (options?.tags && options.tags.length > 0) {
      transactions = transactions.filter(t => 
        options.tags!.some(tag => t.tags?.includes(tag))
      );
    }
    
    transactions.sort((a, b) => b.date - a.date);
    
    if (options?.offset) {
      transactions = transactions.slice(options.offset);
    }
    if (options?.limit) {
      transactions = transactions.slice(0, options.limit);
    }
    
    return transactions;
  },
  
  async getDailyStats(date: number): Promise<{ income: number; expense: number; net: number }> {
    const startOfDay = new Date(date).setHours(0, 0, 0, 0);
    const endOfDay = new Date(date).setHours(23, 59, 59, 999);
    const transactions = await getTransactions();
    
    let income = 0;
    let expense = 0;
    
    for (const t of transactions) {
      if (t.date >= startOfDay && t.date <= endOfDay) {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
      }
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getWeeklyStats(date: number): Promise<{ income: number; expense: number; net: number }> {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const startOfWeek = new Date(d.getFullYear(), d.getMonth(), diff).setHours(0, 0, 0, 0);
    const endOfWeek = new Date(d.getFullYear(), d.getMonth(), diff + 6).setHours(23, 59, 59, 999);
    const transactions = await getTransactions();
    
    let income = 0;
    let expense = 0;
    
    for (const t of transactions) {
      if (t.date >= startOfWeek && t.date <= endOfWeek) {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
      }
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getMonthlyStats(yearMonth: string): Promise<{ income: number; expense: number; net: number }> {
    const [year, month] = yearMonth.split('-').map(Number);
    const startDate = new Date(year, month - 1, 1).getTime();
    const endDate = new Date(year, month, 0, 23, 59, 59, 999).getTime();
    const transactions = await getTransactions();
    
    let income = 0;
    let expense = 0;
    
    for (const t of transactions) {
      if (t.date >= startDate && t.date <= endDate) {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
      }
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getYearlyStats(year: number): Promise<{ income: number; expense: number; net: number }> {
    const startDate = new Date(year, 0, 1).getTime();
    const endDate = new Date(year, 11, 31, 23, 59, 59, 999).getTime();
    return this.getCustomRangeStats(startDate, endDate);
  },
  
  async getCustomRangeStats(startDate: number, endDate: number): Promise<{ income: number; expense: number; net: number }> {
    const transactions = await getTransactions();
    
    let income = 0;
    let expense = 0;
    
    for (const t of transactions) {
      if (t.date >= startDate && t.date <= endDate) {
        if (t.type === 'income') income += t.amount;
        else expense += t.amount;
      }
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getCategoryBreakdown(startDate: number, endDate: number, type: 'income' | 'expense' = 'expense'): Promise<{ categoryId: string; categoryName: string; categoryIcon: string; amount: number; count: number }[]> {
    const [transactions, categories] = await Promise.all([getTransactions(), getCategories()]);
    const categoryMap = new Map(categories.map(c => [c.id, c]));
    // P0-1 修复：按 categoryId 分组；分类仍存在用当前名称，已删除用历史快照
    const breakdown: { [key: string]: { categoryId: string; categoryName: string; categoryIcon: string; amount: number; count: number } } = {};

    for (const t of transactions) {
      if (t.date >= startDate && t.date <= endDate && t.type === type) {
        const key = t.categoryId;
        const current = categoryMap.get(t.categoryId);
        if (!breakdown[key]) {
          breakdown[key] = {
            categoryId: t.categoryId,
            categoryName: current?.name ?? t.categoryName,
            categoryIcon: current?.icon ?? t.categoryIcon,
            amount: 0,
            count: 0
          };
        }
        breakdown[key].amount += t.amount;
        breakdown[key].count++;
      }
    }

    return Object.values(breakdown).sort((a, b) => b.amount - a.amount);
  },
  
  async getMonthlyTrend(year: number): Promise<{ month: string; income: number; expense: number }[]> {
    const result: { month: string; income: number; expense: number }[] = [];
    
    for (let month = 0; month < 12; month++) {
      const stats = await this.getMonthlyStats(`${year}-${String(month + 1).padStart(2, '0')}`);
      result.push({
        month: `${year}-${String(month + 1).padStart(2, '0')}`,
        income: stats.income,
        expense: stats.expense
      });
    }
    
    return result;
  }
};

export const CategoryRepository = {
  async create(category: Omit<Category, 'id' | 'createdAt' | 'updatedAt'>): Promise<Category> {
    const categories = await getCategories();
    const now = Date.now();
    const id = generateId();
    const sortOrder = category.sortOrder ?? categories.length;
    const newCategory: Category = { ...category, id, sortOrder, createdAt: now, updatedAt: now };
    categories.push(newCategory);
    await saveCategories(categories);
    return newCategory;
  },
  
  async update(id: string, updates: Partial<Category>): Promise<Category | null> {
    const categories = await getCategories();
    const index = categories.findIndex(c => c.id === id);
    if (index === -1) return null;
    
    const now = Date.now();
    categories[index] = { ...categories[index], ...updates, updatedAt: now };
    await saveCategories(categories);
    return categories[index];
  },
  
  async delete(id: string): Promise<boolean> {
    const categories = await getCategories();
    const index = categories.findIndex(c => c.id === id);
    if (index === -1 || categories[index].isDefault) return false;
    
    categories.splice(index, 1);
    await saveCategories(categories);
    return true;
  },
  
  async getById(id: string): Promise<Category | null> {
    const categories = await getCategories();
    return categories.find(c => c.id === id) || null;
  },
  
  async getAll(type?: 'income' | 'expense', options?: { includeHidden?: boolean }): Promise<Category[]> {
    let categories = await getCategories();
    if (!options?.includeHidden) {
      categories = categories.filter(c => c.isVisible);
    }
    if (type) {
      categories = categories.filter(c => c.type === type);
    }
    return categories.sort((a, b) => {
      if ((a.sortOrder ?? 0) !== (b.sortOrder ?? 0)) {
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      }
      if (a.isDefault !== b.isDefault) return b.isDefault ? 1 : -1;
      return a.name.localeCompare(b.name);
    });
  },
  
  async updateSortOrder(categoryIds: string[]): Promise<void> {
    const categories = await getCategories();
    const now = Date.now();
    
    for (let i = 0; i < categoryIds.length; i++) {
      const index = categories.findIndex(c => c.id === categoryIds[i]);
      if (index !== -1) {
        categories[index].sortOrder = i;
        categories[index].updatedAt = now;
      }
    }
    
    await saveCategories(categories);
  }
};

export const AccountRepository = {
  async get(): Promise<Account | null> {
    return getAccount();
  },
  
  async update(updates: Partial<Account>): Promise<Account | null> {
    if(updates.balance!==undefined)validateAccountBalance(updates.balance);
    const account = await getAccount();
    if (!account) return null;
    
    const now = Date.now();
    const updated = { ...account, ...updates, updatedAt: now };
    await saveAccount(updated);
    return updated;
  }
};

export const BudgetRepository = {
  async create(budget: Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>): Promise<Budget> {
    const budgets = await getBudgets();
    const now = Date.now();
    const id = generateId();
    const newBudget: Budget = { ...budget, id, createdAt: now, updatedAt: now };
    budgets.push(newBudget);
    await saveBudgets(budgets);
    return newBudget;
  },
  
  async getByMonth(month: string): Promise<Budget | null> {
    const budgets = await getBudgets();
    return budgets.find(b => b.month === month) || null;
  },
  
  async getAll(): Promise<Budget[]> {
    return getBudgets();
  },
  
  async update(id: string, updates: Partial<Budget>): Promise<Budget | null> {
    const budgets = await getBudgets();
    const index = budgets.findIndex(b => b.id === id);
    if (index === -1) return null;
    
    const now = Date.now();
    budgets[index] = { ...budgets[index], ...updates, updatedAt: now };
    await saveBudgets(budgets);
    return budgets[index];
  },
  
  async updateSpent(month: string): Promise<void> {
    const stats = await TransactionRepository.getMonthlyStats(month);
    const budget = await this.getByMonth(month);
    
    if (budget) {
      await this.update(budget.id, { spent: stats.expense });
    }
  }
};

export const SettingsRepository = {
  async get(): Promise<Settings | null> {
    return getSettings();
  },
  
  async update(updates: Partial<Settings>): Promise<Settings | null> {
    const settings = await getSettings();
    if (!settings) return null;
    
    const now = Date.now();
    const updated = { ...settings, ...updates, updatedAt: now };
    await saveSettings(updated);
    return updated;
  },
  
  async updateStreak(): Promise<number> {
    const settings = await getSettings();
    if (!settings) return 0;
    
    const today = new Date().setHours(0, 0, 0, 0);
    const lastRecord = settings.lastRecordDate ? new Date(settings.lastRecordDate).setHours(0, 0, 0, 0) : null;
    
    let newStreak = settings.streakDays;
    
    if (!lastRecord) {
      newStreak = 1;
    } else if (lastRecord === today) {
    } else if (today - lastRecord === 86400000) {
      newStreak = settings.streakDays + 1;
    } else {
      newStreak = 1;
    }
    
    await this.update({ streakDays: newStreak, lastRecordDate: Date.now() });
    
    if (newStreak >= 7 && !settings.unlockedThemes.includes('bronze')) {
      await this.unlockTheme('bronze');
    }
    if (newStreak >= 30 && !settings.unlockedThemes.includes('gold')) {
      await this.unlockTheme('gold');
    }
    
    return newStreak;
  },
  
  async unlockTheme(theme: string): Promise<void> {
    const settings = await getSettings();
    if (!settings) return;
    
    const unlockedThemes = [...settings.unlockedThemes];
    if (!unlockedThemes.includes(theme)) {
      unlockedThemes.push(theme);
      await this.update({ unlockedThemes });
    }
  }
};

export const QuickAmountRepository = {
  async getAll(): Promise<QuickAmount[]> {
    return getQuickAmounts();
  },

  async create(quickAmount: Omit<QuickAmount, 'id'>): Promise<QuickAmount> {
    const quickAmounts = await getQuickAmounts();
    const id = generateId();
    const newQuickAmount: QuickAmount = { ...quickAmount, id };
    quickAmounts.push(newQuickAmount);
    await saveQuickAmounts(quickAmounts);
    return newQuickAmount;
  },

  async delete(id: string): Promise<void> {
    const quickAmounts = await getQuickAmounts();
    const index = quickAmounts.findIndex(q => q.id === id);
    if (index !== -1) {
      quickAmounts.splice(index, 1);
      await saveQuickAmounts(quickAmounts);
    }
  }
};

const getTrackedEvents = async (): Promise<TrackedEvent[]> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.TRACKED_EVENTS);
  return str ? JSON.parse(str) : [];
};

const saveTrackedEvents = async (events: TrackedEvent[]) => {
  await AsyncStorage.setItem(STORAGE_KEYS.TRACKED_EVENTS, JSON.stringify(events));
};

const getEventLogs = async (): Promise<EventLog[]> => {
  const str = await AsyncStorage.getItem(STORAGE_KEYS.EVENT_LOGS);
  return str ? JSON.parse(str) : [];
};

const saveEventLogs = async (logs: EventLog[]) => {
  await AsyncStorage.setItem(STORAGE_KEYS.EVENT_LOGS, JSON.stringify(logs));
};

export const EventRepository = {
  async create(event: Omit<TrackedEvent, 'id' | 'createdAt' | 'updatedAt'>): Promise<TrackedEvent> {
    const events = await getTrackedEvents();
    const now = Date.now();
    const id = generateId();
    const sortOrder = event.sortOrder ?? events.length;
    const newEvent: TrackedEvent = { ...event, id, sortOrder, createdAt: now, updatedAt: now };
    events.push(newEvent);
    await saveTrackedEvents(events);
    return newEvent;
  },

  async update(id: string, updates: Partial<TrackedEvent>): Promise<TrackedEvent | null> {
    const events = await getTrackedEvents();
    const index = events.findIndex(e => e.id === id);
    if (index === -1) return null;

    const now = Date.now();
    events[index] = { ...events[index], ...updates, updatedAt: now };
    await saveTrackedEvents(events);
    return events[index];
  },

  async delete(id: string): Promise<boolean> {
    const events = await getTrackedEvents();
    const index = events.findIndex(e => e.id === id);
    if (index === -1) return false;

    events.splice(index, 1);
    await saveTrackedEvents(events);

    const logs = await getEventLogs();
    const filteredLogs = logs.filter(l => l.eventId !== id);
    await saveEventLogs(filteredLogs);
    return true;
  },

  async getById(id: string): Promise<TrackedEvent | null> {
    const events = await getTrackedEvents();
    return events.find(e => e.id === id) || null;
  },

  async getAll(): Promise<TrackedEvent[]> {
    const events = await getTrackedEvents();
    return events.sort((a, b) => {
      if ((a.sortOrder ?? 0) !== (b.sortOrder ?? 0)) {
        return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
      }
      return a.createdAt - b.createdAt;
    });
  },

  async updateSortOrder(eventIds: string[]): Promise<void> {
    const events = await getTrackedEvents();
    const now = Date.now();

    for (let i = 0; i < eventIds.length; i++) {
      const index = events.findIndex(e => e.id === eventIds[i]);
      if (index !== -1) {
        events[index].sortOrder = i;
        events[index].updatedAt = now;
      }
    }

    await saveTrackedEvents(events);
  }
};

export const EventLogRepository = {
  async create(log: Omit<EventLog, 'id' | 'createdAt'>): Promise<EventLog> {
    const logs = await getEventLogs();
    const id = generateId();
    const now = Date.now();
    const newLog: EventLog = { ...log, id, createdAt: now };
    logs.push(newLog);
    await saveEventLogs(logs);
    return newLog;
  },

  async delete(id: string): Promise<boolean> {
    const logs = await getEventLogs();
    const index = logs.findIndex(l => l.id === id);
    if (index === -1) return false;
    logs.splice(index, 1);
    await saveEventLogs(logs);
    return true;
  },

  async getById(id: string): Promise<EventLog | null> {
    const logs = await getEventLogs();
    return logs.find(l => l.id === id) || null;
  },

  async getByEventId(eventId: string): Promise<EventLog[]> {
    const logs = await getEventLogs();
    return logs.filter(l => l.eventId === eventId).sort((a, b) => b.occurredAt - a.occurredAt);
  },

  async getAll(): Promise<EventLog[]> {
    const logs = await getEventLogs();
    return logs.sort((a, b) => b.occurredAt - a.occurredAt);
  },

  async getLastLog(eventId: string): Promise<EventLog | null> {
    const logs = await this.getByEventId(eventId);
    return logs.length > 0 ? logs[0] : null;
  },

  async getLastLogs(eventIds: string[]): Promise<Record<string, EventLog | null>> {
    const logs = await getEventLogs();
    const latest: Record<string, EventLog | null> = {};
    for (const id of eventIds) latest[id] = null;
    for (const log of logs) {
      if (latest.hasOwnProperty(log.eventId)) {
        const current = latest[log.eventId];
        if (!current || log.occurredAt >= current.occurredAt) {
          latest[log.eventId] = log;
        }
      }
    }
    return latest;
  },

  async getDaysSinceLast(eventId: string): Promise<number | null> {
    const lastLog = await this.getLastLog(eventId);
    if (!lastLog) return null;
    return Math.floor((Date.now() - lastLog.occurredAt) / 86400000);
  },

  async getEventStatus(eventId: string, suggestedIntervalDays: number | null): Promise<'overdue' | 'soon' | 'ok' | 'none'> {
    if (!suggestedIntervalDays) {
      const lastLog = await this.getLastLog(eventId);
      return lastLog ? 'ok' : 'none';
    }

    const daysSince = await this.getDaysSinceLast(eventId);
    if (daysSince === null) return 'none';
    if (daysSince >= suggestedIntervalDays) return 'overdue';
    if (daysSince >= suggestedIntervalDays * 0.8) return 'soon';
    return 'ok';
  },

  async getStats(eventId: string): Promise<{ count: number; avgInterval: number; totalAmount: number }> {
    const logs = await this.getByEventId(eventId);

    if (logs.length === 0) {
      return { count: 0, avgInterval: 0, totalAmount: 0 };
    }

    const count = logs.length;
    const totalAmount = logs.reduce((sum, log) => sum + log.amount, 0);

    let avgInterval = 0;
    if (logs.length >= 2) {
      const sorted = [...logs].sort((a, b) => a.occurredAt - b.occurredAt);
      let totalDiff = 0;
      for (let i = 1; i < sorted.length; i++) {
        totalDiff += sorted[i].occurredAt - sorted[i - 1].occurredAt;
      }
      avgInterval = Math.floor(totalDiff / (sorted.length - 1) / 86400000);
    }

    return { count, avgInterval, totalAmount };
  }
};

// ===== V2：备份恢复专用（保留原始 id/时间戳，整体写回；失败由 BackupService 回滚安全快照） =====
const writeAccount = saveAccount;

export const restoreFromBackup = async (
  transactions: Transaction[],
  categories: Category[],
  budgets: Budget[],
  quickAmounts: QuickAmount[],
  trackedEvents: TrackedEvent[],
  eventLogs: EventLog[],
  account: Account | null,
  settings: Partial<Settings> | null
): Promise<void> => {
  await saveTransactions(transactions);
  await saveCategories(categories);
  await saveBudgets(budgets);
  await saveQuickAmounts(quickAmounts);
  await saveTrackedEvents(trackedEvents);
  await saveEventLogs(eventLogs);
  if (account) await writeAccount(account);
  if (settings) await updateSettings(settings);
};

export const mergeFromBackup = async (
  transactions: Transaction[],
  categories: Category[],
  budgets: Budget[],
  quickAmounts: QuickAmount[],
  trackedEvents: TrackedEvent[],
  eventLogs: EventLog[]
): Promise<void> => {
  const existingTx = await getTransactions();
  const existingCat = await getCategories();
  const existingBudgets = await getBudgets();
  const existingQuick = await getQuickAmounts();
  const existingEvents = await getTrackedEvents();
  const existingLogs = await getEventLogs();

  const byId = <T extends { id: string }>(arr: T[]) => new Set(arr.map(x => x.id));
  const txIds = byId(existingTx);
  const catIds = byId(existingCat);
  const budgetMonths = new Set(existingBudgets.map(b => b.month));
  const quickIds = byId(existingQuick);
  const eventIds = byId(existingEvents);
  const logIds = byId(existingLogs);

  await saveTransactions([...existingTx, ...transactions.filter(t => !txIds.has(t.id))]);
  await saveCategories([...existingCat, ...categories.filter(c => !catIds.has(c.id))]);
  await saveBudgets([...existingBudgets, ...budgets.filter(b => !budgetMonths.has(b.month))]);
  await saveQuickAmounts([...existingQuick, ...quickAmounts.filter(q => !quickIds.has(q.id))]);
  await saveTrackedEvents([...existingEvents, ...trackedEvents.filter(e => !eventIds.has(e.id))]);
  await saveEventLogs([...existingLogs, ...eventLogs.filter(l => !logIds.has(l.id))]);
};

export const clearAllData = async (): Promise<void> => {
  await AsyncStorage.multiRemove([
    STORAGE_KEYS.TRANSACTIONS,
    STORAGE_KEYS.CATEGORIES,
    STORAGE_KEYS.BUDGETS,
    STORAGE_KEYS.SETTINGS,
    STORAGE_KEYS.QUICK_AMOUNTS,
    STORAGE_KEYS.TRACKED_EVENTS,
    STORAGE_KEYS.EVENT_LOGS
  ]);

  const accountStr = await AsyncStorage.getItem(STORAGE_KEYS.ACCOUNT);
  if (accountStr) {
    const account = JSON.parse(accountStr);
    account.balance = 0;
    account.updatedAt = Date.now();
    await AsyncStorage.setItem(STORAGE_KEYS.ACCOUNT, JSON.stringify(account));
  }
};
