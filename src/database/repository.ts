import { Platform } from 'react-native';
import { Transaction, Category, Account, Budget, Settings, QuickAmount, TrackedEvent, EventLog } from '../types';
import { format } from 'date-fns';
import { isWeb } from './init';
import {validateAccountBalance} from '../utils/accountBalance';

const generateId = (): string => {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
};

const mapRowToTransaction = (row: any): Transaction => {
  return {
    id: row.id,
    amount: row.amount,
    type: row.type,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    categoryIcon: row.categoryIcon,
    note: row.note || '',
    tags: JSON.parse(row.tags || '[]'),
    attachments: JSON.parse(row.attachments || '[]'),
    date: row.date,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
};

const mapRowToCategory = (row: any): Category => {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    type: row.type,
    isDefault: row.isDefault === 1,
    isVisible: row.isVisible === 1,
    sortOrder: row.sortOrder ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
};

const mapRowToAccount = (row: any): Account => {
  return {
    id: row.id,
    name: row.name,
    balance: row.balance,
    warningThreshold: row.warningThreshold,
    largeAmountThreshold: row.largeAmountThreshold,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
};

const mapRowToBudget = (row: any): Budget => {
  return {
    id: row.id,
    month: row.month,
    amount: row.amount,
    spent: row.spent,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
};

const mapRowToSettings = (row: any): Settings => {
  return {
    id: row.id,
    paydayPlan: row.paydayPlan ? JSON.parse(row.paydayPlan) : null,
    isAppLocked: row.isAppLocked === 1,
    biometricEnabled: row.biometricEnabled === 1,
    pinCode: row.pinCode,
    operationPassword: row.operationPassword || null,
    theme: row.theme,
    defaultCategories: row.defaultCategories === 1,
    autoBackup: row.autoBackup === 1,
    backupPath: row.backupPath,
    lastBackupDate: row.lastBackupDate,
    streakDays: row.streakDays,
    lastRecordDate: row.lastRecordDate,
    unlockedThemes: JSON.parse(row.unlockedThemes || '[]'),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
};

const mapRowToTrackedEvent = (row: any): TrackedEvent => {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    suggestedIntervalDays: row.suggestedIntervalDays ?? null,
    notifyEnabled: row.notifyEnabled === 1,
    sortOrder: row.sortOrder ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
};

const mapRowToEventLog = (row: any): EventLog => {
  return {
    id: row.id,
    eventId: row.eventId,
    occurredAt: row.occurredAt,
    note: row.note || '',
    amount: row.amount || 0,
    linkedTransactionId: row.linkedTransactionId || null,
    createdAt: row.createdAt
  };
};

const getNativeDB = async () => {
  const { getNativeDatabase } = await import('./native');
  return getNativeDatabase();
};

const nativeTransaction = async <T>(work: (db: import('expo-sqlite').SQLiteDatabase) => Promise<T>): Promise<T> => {
  const { withNativeWriteTransaction } = await import('./native');
  return withNativeWriteTransaction(work);
};

// Keep account balance and all affected month totals consistent with each committed transaction.
export function shanghaiMonthWindow(date: number): {month: string; start: number; end: number} {
  const shifted = new Date(date + 8 * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear(), monthIndex = shifted.getUTCMonth();
  return {
    month: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
    start: Date.UTC(year, monthIndex, 1) - 8 * 60 * 60 * 1000,
    end: Date.UTC(year, monthIndex + 1, 1) - 8 * 60 * 60 * 1000,
  };
}
export async function refreshNativeBudget(db: import('expo-sqlite').SQLiteDatabase, date: number): Promise<void> {
  const {month, start, end} = shanghaiMonthWindow(date);
  await db.runAsync(
    "UPDATE budgets SET spent=(SELECT COALESCE(SUM(amount),0) FROM transactions WHERE type='expense' AND date>=? AND date<?),updatedAt=? WHERE month=?",
    [start,end,Date.now(),month]
  );
}

export const TransactionRepository = {
  async create(transaction: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>): Promise<Transaction> {
    if (isWeb) return (await import('./webStorage')).TransactionRepository.create(transaction);
    return nativeTransaction(async db => {
      const now=Date.now(), id=generateId();
      await db.runAsync(
        'INSERT INTO transactions (id,amount,type,categoryId,categoryName,categoryIcon,note,tags,attachments,date,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
        [id,transaction.amount,transaction.type,transaction.categoryId,transaction.categoryName,transaction.categoryIcon,transaction.note||'',JSON.stringify(transaction.tags||[]),JSON.stringify(transaction.attachments||[]),transaction.date,now,now]
      );
      await db.runAsync('UPDATE accounts SET balance=balance+?,updatedAt=? WHERE id=?',[transaction.type==='income'?transaction.amount:-transaction.amount,now,'default']);
      await refreshNativeBudget(db,transaction.date);
      return {...transaction,id,createdAt:now,updatedAt:now};
    });
  },
  async update(id: string, updates: Partial<Transaction>): Promise<Transaction | null> {
    if (isWeb) return (await import('./webStorage')).TransactionRepository.update(id,updates);
    return nativeTransaction(async db => {
      const row=await db.getFirstAsync<any>('SELECT * FROM transactions WHERE id=?',[id]);
      if(!row) return null;
      const existing=mapRowToTransaction(row),now=Date.now();
      const updated={...existing,...updates,id,createdAt:existing.createdAt,updatedAt:now};
      const oldAmount=existing.type==='expense'?-existing.amount:existing.amount;
      const newAmount=updated.type==='expense'?-updated.amount:updated.amount;
      await db.runAsync('UPDATE accounts SET balance=balance+?,updatedAt=? WHERE id=?',[newAmount-oldAmount,now,'default']);
      await db.runAsync('UPDATE transactions SET amount=?,type=?,categoryId=?,categoryName=?,categoryIcon=?,note=?,tags=?,attachments=?,date=?,updatedAt=? WHERE id=?',
        [updated.amount,updated.type,updated.categoryId,updated.categoryName,updated.categoryIcon,updated.note,JSON.stringify(updated.tags),JSON.stringify(updated.attachments),updated.date,now,id]);
      await refreshNativeBudget(db,existing.date);
      if(shanghaiMonthWindow(existing.date).month!==shanghaiMonthWindow(updated.date).month) await refreshNativeBudget(db,updated.date);
      return updated;
    });
  },
  async delete(id: string): Promise<boolean> {
    if (isWeb) return (await import('./webStorage')).TransactionRepository.delete(id);
    return nativeTransaction(async db => {
      const row=await db.getFirstAsync<any>('SELECT * FROM transactions WHERE id=?',[id]);
      if(!row) return false;
      await db.runAsync('UPDATE accounts SET balance=balance+?,updatedAt=? WHERE id=?',[row.type==='expense'?row.amount:-row.amount,Date.now(),'default']);
      await db.runAsync('DELETE FROM transactions WHERE id=?',[id]);
      await db.runAsync('UPDATE event_logs SET linkedTransactionId=NULL WHERE linkedTransactionId=?',[id]);
      await refreshNativeBudget(db,row.date);
      return true;
    });
  },
  
  async deleteMany(ids: string[]): Promise<number> {
    let count = 0;
    for (const id of ids) {
      if (await this.delete(id)) count++;
    }
    return count;
  },
  
  async getById(id: string): Promise<Transaction | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getById(id);
    }
    
    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM transactions WHERE id = ?', [id]);
    return row ? mapRowToTransaction(row) : null;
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
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getAll(options);
    }
    
    const db = await getNativeDB();
    let query = 'SELECT * FROM transactions WHERE 1=1';
    const params: any[] = [];
    
    if (options?.type) {
      query += ' AND type = ?';
      params.push(options.type);
    }
    if (options?.categoryId) {
      query += ' AND categoryId = ?';
      params.push(options.categoryId);
    }
    if (options?.startDate) {
      query += ' AND date >= ?';
      params.push(options.startDate);
    }
    if (options?.endDate) {
      query += ' AND date <= ?';
      params.push(options.endDate);
    }
    if (options?.tags && options.tags.length > 0) {
      query += ' AND (' + options.tags.map(() => 'tags LIKE ?').join(' OR ') + ')';
      params.push(...options.tags.map(tag => `%"${tag}"%`));
    }
    
    query += ' ORDER BY date DESC, createdAt DESC';
    
    if (options?.limit) {
      query += ' LIMIT ?';
      params.push(options.limit);
    }
    if (options?.offset) {
      query += ' OFFSET ?';
      params.push(options.offset);
    }
    
    const rows = await db.getAllAsync<any>(query, params);
    return rows.map(mapRowToTransaction);
  },
  
  async getDailyStats(date: number): Promise<{ income: number; expense: number; net: number }> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getDailyStats(date);
    }
    
    const db = await getNativeDB();
    const startOfDay = new Date(date).setHours(0, 0, 0, 0);
    const endOfDay = new Date(date).setHours(23, 59, 59, 999);
    
    const rows = await db.getAllAsync<any>(
      'SELECT type, SUM(amount) as total FROM transactions WHERE date >= ? AND date <= ? GROUP BY type',
      [startOfDay, endOfDay]
    );
    
    let income = 0;
    let expense = 0;
    
    for (const row of rows) {
      if (row.type === 'income') income = row.total || 0;
      else expense = row.total || 0;
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getWeeklyStats(date: number): Promise<{ income: number; expense: number; net: number }> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getWeeklyStats(date);
    }
    
    const db = await getNativeDB();
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const startOfWeek = new Date(d.setDate(diff)).setHours(0, 0, 0, 0);
    const endOfWeek = new Date(d.setDate(diff + 6)).setHours(23, 59, 59, 999);
    
    const rows = await db.getAllAsync<any>(
      'SELECT type, SUM(amount) as total FROM transactions WHERE date >= ? AND date <= ? GROUP BY type',
      [startOfWeek, endOfWeek]
    );
    
    let income = 0;
    let expense = 0;
    
    for (const row of rows) {
      if (row.type === 'income') income = row.total || 0;
      else expense = row.total || 0;
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getMonthlyStats(yearMonth: string): Promise<{ income: number; expense: number; net: number }> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getMonthlyStats(yearMonth);
    }
    
    const db = await getNativeDB();
    const [year, month] = yearMonth.split('-').map(Number);
    const startDate = new Date(year, month - 1, 1).getTime();
    const endDate = new Date(year, month, 0, 23, 59, 59, 999).getTime();
    
    const rows = await db.getAllAsync<any>(
      'SELECT type, SUM(amount) as total FROM transactions WHERE date >= ? AND date <= ? GROUP BY type',
      [startDate, endDate]
    );
    
    let income = 0;
    let expense = 0;
    
    for (const row of rows) {
      if (row.type === 'income') income = row.total || 0;
      else expense = row.total || 0;
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getYearlyStats(year: number): Promise<{ income: number; expense: number; net: number }> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getYearlyStats(year);
    }
    
    const db = await getNativeDB();
    const startDate = new Date(year, 0, 1).getTime();
    const endDate = new Date(year, 11, 31, 23, 59, 59, 999).getTime();
    
    return this.getCustomRangeStats(startDate, endDate);
  },
  
  async getCustomRangeStats(startDate: number, endDate: number): Promise<{ income: number; expense: number; net: number }> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getCustomRangeStats(startDate, endDate);
    }
    
    const db = await getNativeDB();
    
    const rows = await db.getAllAsync<any>(
      'SELECT type, SUM(amount) as total FROM transactions WHERE date >= ? AND date <= ? GROUP BY type',
      [startDate, endDate]
    );
    
    let income = 0;
    let expense = 0;
    
    for (const row of rows) {
      if (row.type === 'income') income = row.total || 0;
      else expense = row.total || 0;
    }
    
    return { income, expense, net: income - expense };
  },
  
  async getCategoryBreakdown(startDate: number, endDate: number, type: 'income' | 'expense' = 'expense'): Promise<{ categoryId: string; categoryName: string; categoryIcon: string; amount: number; count: number }[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getCategoryBreakdown(startDate, endDate, type);
    }

    const db = await getNativeDB();
    // P0-1 修复：categoryId 是分类唯一业务身份，统计按 categoryId 分组。
    // 分类仍存在 → 使用当前分类的名称/图标；分类已删除 → 保留交易中的历史快照，归入「历史分类」语义。
    const rows = await db.getAllAsync<any>(
      `SELECT t.categoryId,
              COALESCE(MAX(c.name), MAX(t.categoryName)) as categoryName,
              COALESCE(MAX(c.icon), MAX(t.categoryIcon)) as categoryIcon,
              SUM(t.amount) as amount, COUNT(*) as count
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.categoryId
       WHERE date >= ? AND date <= ? AND type = ?
       GROUP BY t.categoryId
       ORDER BY amount DESC`,
      [startDate, endDate, type]
    );

    return rows.map(row => ({
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      categoryIcon: row.categoryIcon,
      amount: row.amount || 0,
      count: row.count || 0
    }));
  },
  
  async getMonthlyTrend(year: number): Promise<{ month: string; income: number; expense: number }[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.TransactionRepository.getMonthlyTrend(year);
    }
    
    const db = await getNativeDB();
    const result: { month: string; income: number; expense: number }[] = [];
    
    for (let month = 0; month < 12; month++) {
      const startDate = new Date(year, month, 1).getTime();
      const endDate = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();
      
      const rows = await db.getAllAsync<any>(
        'SELECT type, SUM(amount) as total FROM transactions WHERE date >= ? AND date <= ? GROUP BY type',
        [startDate, endDate]
      );
      
      let income = 0;
      let expense = 0;
      
      for (const row of rows) {
        if (row.type === 'income') income = row.total || 0;
        else expense = row.total || 0;
      }
      
      result.push({
        month: format(new Date(year, month, 1), 'yyyy-MM'),
        income,
        expense
      });
    }
    
    return result;
  }
};

export const CategoryRepository = {
  async create(category: Omit<Category, 'id' | 'createdAt' | 'updatedAt'>): Promise<Category> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.CategoryRepository.create(category);
    }
    
    const db = await getNativeDB();
    const now = Date.now();
    const id = generateId();
    const sortOrder = category.sortOrder ?? 0;
    
    await db.runAsync(
      `INSERT INTO categories (id, name, icon, type, isDefault, isVisible, sortOrder, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, category.name, category.icon, category.type, category.isDefault ? 1 : 0, category.isVisible ? 1 : 0, sortOrder, now, now]
    );
    
    return { ...category, id, sortOrder, createdAt: now, updatedAt: now };
  },
  
  async update(id: string, updates: Partial<Category>): Promise<Category | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.CategoryRepository.update(id, updates);
    }
    
    const db = await getNativeDB();
    const existing = await this.getById(id);
    if (!existing) return null;
    
    const now = Date.now();
    const updated = { ...existing, ...updates, updatedAt: now };
    
    await db.runAsync(
      `UPDATE categories SET name = ?, icon = ?, type = ?, isDefault = ?, isVisible = ?, sortOrder = ?, updatedAt = ? WHERE id = ?`,
      [updated.name, updated.icon, updated.type, updated.isDefault ? 1 : 0, updated.isVisible ? 1 : 0, updated.sortOrder ?? 0, now, id]
    );
    
    return updated;
  },
  
  async delete(id: string): Promise<boolean> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.CategoryRepository.delete(id);
    }
    
    const db = await getNativeDB();
    const category = await this.getById(id);
    if (!category || category.isDefault) return false;
    
    await db.runAsync('DELETE FROM categories WHERE id = ?', [id]);
    return true;
  },
  
  async getById(id: string): Promise<Category | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.CategoryRepository.getById(id);
    }
    
    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM categories WHERE id = ?', [id]);
    return row ? mapRowToCategory(row) : null;
  },
  
  async getAll(type?: 'income' | 'expense', options?: { includeHidden?: boolean }): Promise<Category[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.CategoryRepository.getAll(type, options);
    }

    const db = await getNativeDB();
    let query = 'SELECT * FROM categories';
    if (!options?.includeHidden) {
      query += ' WHERE isVisible = 1';
    }
    const params: any[] = [];

    if (type) {
      query += options?.includeHidden ? ' WHERE type = ?' : ' AND type = ?';
      params.push(type);
    }
    
    query += ' ORDER BY sortOrder ASC, isDefault DESC, name ASC';
    
    const rows = await db.getAllAsync<any>(query, params);
    return rows.map(mapRowToCategory);
  },
  
  async updateSortOrder(categoryIds: string[]): Promise<void> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.CategoryRepository.updateSortOrder(categoryIds);
    }
    
    const db = await getNativeDB();
    const now = Date.now();
    
    for (let i = 0; i < categoryIds.length; i++) {
      await db.runAsync(
        'UPDATE categories SET sortOrder = ?, updatedAt = ? WHERE id = ?',
        [i, now, categoryIds[i]]
      );
    }
  }
};

export const AccountRepository = {
  async get(): Promise<Account | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.AccountRepository.get();
    }
    
    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM accounts WHERE id = ?', ['default']);
    return row ? mapRowToAccount(row) : null;
  },
  
  async update(updates: Partial<Account>): Promise<Account | null> {
    if(updates.balance!==undefined)validateAccountBalance(updates.balance);
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.AccountRepository.update(updates);
    }
    
    const db = await getNativeDB();
    const existing = await this.get();
    if (!existing) return null;
    
    const now = Date.now();
    const updated = { ...existing, ...updates, updatedAt: now };
    
    await db.runAsync(
      `UPDATE accounts SET name = ?, balance = ?, warningThreshold = ?, largeAmountThreshold = ?, updatedAt = ? WHERE id = ?`,
      [updated.name, updated.balance, updated.warningThreshold, updated.largeAmountThreshold, now, 'default']
    );
    
    return updated;
  }
};

export const BudgetRepository = {
  async create(budget: Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>): Promise<Budget> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.BudgetRepository.create(budget);
    }
    
    const db = await getNativeDB();
    const now = Date.now();
    const id = generateId();
    
    await db.runAsync(
      `INSERT INTO budgets (id, month, amount, spent, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, budget.month, budget.amount, budget.spent || 0, now, now]
    );
    
    return { ...budget, id, createdAt: now, updatedAt: now };
  },
  
  async getByMonth(month: string): Promise<Budget | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.BudgetRepository.getByMonth(month);
    }
    
    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM budgets WHERE month = ?', [month]);
    return row ? mapRowToBudget(row) : null;
  },
  
  async getAll(): Promise<Budget[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.BudgetRepository.getAll();
    }
    
    const db = await getNativeDB();
    const rows = await db.getAllAsync<any>('SELECT * FROM budgets ORDER BY month ASC');
    return rows.map(mapRowToBudget);
  },
  
  async update(id: string, updates: Partial<Budget>): Promise<Budget | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.BudgetRepository.update(id, updates);
    }
    
    const db = await getNativeDB();
    const existing = await db.getFirstAsync<any>('SELECT * FROM budgets WHERE id = ?', [id]);
    if (!existing) return null;
    
    const now = Date.now();
    const updated = { ...mapRowToBudget(existing), ...updates, updatedAt: now };
    
    await db.runAsync(
      `UPDATE budgets SET month = ?, amount = ?, spent = ?, updatedAt = ? WHERE id = ?`,
      [updated.month, updated.amount, updated.spent, now, id]
    );
    
    return updated;
  },
  
  async updateSpent(month: string): Promise<void> {
    if (!isWeb) {
      return nativeTransaction(async db => refreshNativeBudget(db, Date.parse(`${month}-01T00:00:00+08:00`)));
    }
    const stats = await TransactionRepository.getMonthlyStats(month);
    const budget = await this.getByMonth(month);
    
    if (budget) {
      await this.update(budget.id, { spent: stats.expense });
    }
  }
};

export const SettingsRepository = {
  async get(): Promise<Settings | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.SettingsRepository.get();
    }
    
    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM settings WHERE id = ?', ['default']);
    return row ? mapRowToSettings(row) : null;
  },
  
  async update(updates: Partial<Settings>): Promise<Settings | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.SettingsRepository.update(updates);
    }
    
    const db = await getNativeDB();
    if (updates.paydayPlan !== undefined && Object.keys(updates).length === 1) {
      await db.runAsync('UPDATE settings SET paydayPlan = ?, updatedAt = ? WHERE id = ?',
        [updates.paydayPlan ? JSON.stringify(updates.paydayPlan) : null, Date.now(), 'default']);
      return this.get();
    }
    const existing = await this.get();
    if (!existing) return null;
    
    const now = Date.now();
    const updated = { ...existing, ...updates, updatedAt: now };
    
    await db.runAsync(
      `UPDATE settings SET paydayPlan = CASE WHEN ? THEN ? ELSE paydayPlan END, isAppLocked = ?, biometricEnabled = ?, pinCode = ?, operationPassword = ?, theme = ?, defaultCategories = ?, autoBackup = ?, backupPath = ?, lastBackupDate = ?, streakDays = ?, lastRecordDate = ?, unlockedThemes = ?, updatedAt = ? WHERE id = ?`,
      [
        updates.paydayPlan !== undefined ? 1 : 0,
        updates.paydayPlan ? JSON.stringify(updates.paydayPlan) : null,
        updated.isAppLocked ? 1 : 0,
        updated.biometricEnabled ? 1 : 0,
        updated.pinCode,
        updated.operationPassword,
        updated.theme,
        updated.defaultCategories ? 1 : 0,
        updated.autoBackup ? 1 : 0,
        updated.backupPath,
        updated.lastBackupDate,
        updated.streakDays,
        updated.lastRecordDate,
        JSON.stringify(updated.unlockedThemes),
        now,
        'default'
      ]
    );
    
    return updated;
  },
  
  async updateStreak(): Promise<number> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.SettingsRepository.updateStreak();
    }
    
    const settings = await this.get();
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
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.SettingsRepository.unlockTheme(theme);
    }
    
    const settings = await this.get();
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
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.QuickAmountRepository.getAll();
    }

    const db = await getNativeDB();
    const rows = await db.getAllAsync<any>('SELECT * FROM quick_amounts');
    return rows.map(row => ({
      id: row.id,
      amount: row.amount,
      type: row.type,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      categoryIcon: row.categoryIcon
    }));
  },

  async create(quickAmount: Omit<QuickAmount, 'id'>): Promise<QuickAmount> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.QuickAmountRepository.create(quickAmount);
    }

    const db = await getNativeDB();
    const id = generateId();

    await db.runAsync(
      `INSERT INTO quick_amounts (id, amount, type, categoryId, categoryName, categoryIcon)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, quickAmount.amount, quickAmount.type, quickAmount.categoryId, quickAmount.categoryName, quickAmount.categoryIcon]
    );

    return { ...quickAmount, id };
  },

  async delete(id: string): Promise<void> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.QuickAmountRepository.delete(id);
    }

    const db = await getNativeDB();
    await db.runAsync('DELETE FROM quick_amounts WHERE id = ?', [id]);
  }
};

export const EventRepository = {
  async create(event: Omit<TrackedEvent, 'id' | 'createdAt' | 'updatedAt'>): Promise<TrackedEvent> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventRepository.create(event);
    }

    const db = await getNativeDB();
    const now = Date.now();
    const id = generateId();
    const sortOrder = event.sortOrder ?? 0;

    await db.runAsync(
      `INSERT INTO tracked_events (id, name, icon, suggestedIntervalDays, notifyEnabled, sortOrder, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, event.name, event.icon, event.suggestedIntervalDays, event.notifyEnabled ? 1 : 0, sortOrder, now, now]
    );

    return { ...event, id, sortOrder, createdAt: now, updatedAt: now };
  },

  async update(id: string, updates: Partial<TrackedEvent>): Promise<TrackedEvent | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventRepository.update(id, updates);
    }

    const db = await getNativeDB();
    const existing = await this.getById(id);
    if (!existing) return null;

    const now = Date.now();
    const updated = { ...existing, ...updates, updatedAt: now };

    await db.runAsync(
      `UPDATE tracked_events SET name = ?, icon = ?, suggestedIntervalDays = ?, notifyEnabled = ?, sortOrder = ?, updatedAt = ? WHERE id = ?`,
      [updated.name, updated.icon, updated.suggestedIntervalDays, updated.notifyEnabled ? 1 : 0, updated.sortOrder ?? 0, now, id]
    );

    return updated;
  },

  async delete(id: string): Promise<boolean> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventRepository.delete(id);
    }

    const db = await getNativeDB();
    await db.runAsync('DELETE FROM event_logs WHERE eventId = ?', [id]);
    await db.runAsync('DELETE FROM tracked_events WHERE id = ?', [id]);
    return true;
  },

  async getById(id: string): Promise<TrackedEvent | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventRepository.getById(id);
    }

    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM tracked_events WHERE id = ?', [id]);
    return row ? mapRowToTrackedEvent(row) : null;
  },

  async getAll(): Promise<TrackedEvent[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventRepository.getAll();
    }

    const db = await getNativeDB();
    const rows = await db.getAllAsync<any>('SELECT * FROM tracked_events ORDER BY sortOrder ASC, createdAt ASC');
    return rows.map(mapRowToTrackedEvent);
  },

  async updateSortOrder(eventIds: string[]): Promise<void> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventRepository.updateSortOrder(eventIds);
    }

    const db = await getNativeDB();
    const now = Date.now();

    for (let i = 0; i < eventIds.length; i++) {
      await db.runAsync(
        'UPDATE tracked_events SET sortOrder = ?, updatedAt = ? WHERE id = ?',
        [i, now, eventIds[i]]
      );
    }
  }
};

export const EventLogRepository = {
  async create(log: Omit<EventLog, 'id' | 'createdAt'>): Promise<EventLog> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.create(log);
    }

    const db = await getNativeDB();
    const id = generateId();
    const now = Date.now();

    await db.runAsync(
      `INSERT INTO event_logs (id, eventId, occurredAt, note, amount, linkedTransactionId, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, log.eventId, log.occurredAt, log.note || '', log.amount, log.linkedTransactionId, now]
    );

    return { ...log, id, createdAt: now };
  },

  async delete(id: string): Promise<boolean> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.delete(id);
    }

    const db = await getNativeDB();
    const result = await db.runAsync('DELETE FROM event_logs WHERE id = ?', [id]);
    return result.changes > 0;
  },

  async getById(id: string): Promise<EventLog | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.getById(id);
    }

    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>('SELECT * FROM event_logs WHERE id = ?', [id]);
    return row ? mapRowToEventLog(row) : null;
  },

  async getByEventId(eventId: string): Promise<EventLog[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.getByEventId(eventId);
    }

    const db = await getNativeDB();
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM event_logs WHERE eventId = ? ORDER BY occurredAt DESC',
      [eventId]
    );
    return rows.map(mapRowToEventLog);
  },

  async getAll(): Promise<EventLog[]> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.getAll();
    }

    const db = await getNativeDB();
    const rows = await db.getAllAsync<any>('SELECT * FROM event_logs ORDER BY occurredAt DESC');
    return rows.map(mapRowToEventLog);
  },

  async getLastLog(eventId: string): Promise<EventLog | null> {
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.getLastLog(eventId);
    }

    const db = await getNativeDB();
    const row = await db.getFirstAsync<any>(
      'SELECT * FROM event_logs WHERE eventId = ? ORDER BY occurredAt DESC LIMIT 1',
      [eventId]
    );
    return row ? mapRowToEventLog(row) : null;
  },

  async getLastLogs(eventIds: string[]): Promise<Record<string, EventLog | null>> {
    if (eventIds.length === 0) return {};
    if (isWeb) {
      const webRepo = await import('./webStorage');
      return webRepo.EventLogRepository.getLastLogs(eventIds);
    }

    const db = await getNativeDB();
    // 批量查询每个事件的最近一条记录，避免列表页 N+1
    const placeholders = eventIds.map(() => '?').join(',');
    const rows = await db.getAllAsync<any>(
      `SELECT * FROM event_logs WHERE eventId IN (${placeholders}) ORDER BY occurredAt ASC`,
      eventIds
    );
    const latest: Record<string, EventLog | null> = {};
    for (const id of eventIds) latest[id] = null;
    for (const row of rows) {
      latest[row.eventId] = mapRowToEventLog(row);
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
