import * as SQLite from 'expo-sqlite';
import { Transaction, Category, Account, Budget, Settings, QuickAmount, TrackedEvent, EventLog } from '../types';
import { logger } from '../utils/logger';
import { SYNC_SCHEMA_SQL, SYNC_IDENTITY_SQL, ACCOUNT_SYNC_SQL } from '../services/sync/schema';
import { queueNativeWrite } from '../services/sync/writeQueue';

let db: SQLite.SQLiteDatabase | null = null;
let initialized = false;
let queuedDatabase: SQLite.SQLiteDatabase | null = null;

// All application writes share this queue. Work inside a transaction must use the supplied
// connection; calling the queued public database from inside would deadlock.
export function withNativeWriteTransaction<T>(work: (connection: SQLite.SQLiteDatabase) => Promise<T>): Promise<T> {
  return queueNativeWrite(async () => {
    if (!db || !initialized) throw new Error('Database not initialized');
    let result!: T;
    await db.withExclusiveTransactionAsync(async connection => { result = await work(connection); });
    return result;
  });
}

export const initNativeDatabase = async (): Promise<void> => {
  initialized = false;
  db = await SQLite.openDatabaseAsync('local_ledger.db');

  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      type TEXT NOT NULL,
      isDefault INTEGER NOT NULL DEFAULT 0,
      isVisible INTEGER NOT NULL DEFAULT 1,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      amount REAL NOT NULL,
      type TEXT NOT NULL,
      categoryId TEXT NOT NULL,
      categoryName TEXT NOT NULL,
      categoryIcon TEXT NOT NULL,
      note TEXT,
      tags TEXT,
      attachments TEXT,
      date INTEGER NOT NULL,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      balance REAL NOT NULL DEFAULT 0,
      warningThreshold REAL NOT NULL DEFAULT 100,
      largeAmountThreshold REAL NOT NULL DEFAULT 500,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY,
      month TEXT NOT NULL,
      amount REAL NOT NULL,
      spent REAL NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id TEXT PRIMARY KEY,
      isAppLocked INTEGER NOT NULL DEFAULT 0,
      biometricEnabled INTEGER NOT NULL DEFAULT 0,
      paydayPlan TEXT,
      pinCode TEXT,
      operationPassword TEXT,
      theme TEXT NOT NULL DEFAULT 'system',
      defaultCategories INTEGER NOT NULL DEFAULT 1,
      autoBackup INTEGER NOT NULL DEFAULT 1,
      backupPath TEXT,
      lastBackupDate INTEGER,
      streakDays INTEGER NOT NULL DEFAULT 0,
      lastRecordDate INTEGER,
      unlockedThemes TEXT,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quick_amounts (
      id TEXT PRIMARY KEY,
      amount REAL NOT NULL,
      type TEXT NOT NULL,
      categoryId TEXT NOT NULL,
      categoryName TEXT NOT NULL,
      categoryIcon TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracked_events (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      suggestedIntervalDays INTEGER,
      notifyEnabled INTEGER NOT NULL DEFAULT 0,
      sortOrder INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_logs (
      id TEXT PRIMARY KEY,
      eventId TEXT NOT NULL,
      occurredAt INTEGER NOT NULL,
      note TEXT,
      amount REAL NOT NULL DEFAULT 0,
      linkedTransactionId TEXT,
      createdAt INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
    CREATE INDEX IF NOT EXISTS idx_transactions_categoryId ON transactions(categoryId);
    CREATE INDEX IF NOT EXISTS idx_budgets_month ON budgets(month);
    CREATE INDEX IF NOT EXISTS idx_event_logs_eventId ON event_logs(eventId);
    CREATE INDEX IF NOT EXISTS idx_event_logs_occurredAt ON event_logs(occurredAt);
  `);

  await runMigrations();

  // Historical builds may already use user_version >= 2 without the LAN-sync feature.
  // Repair this additive feature independently of that shared counter. IF NOT EXISTS /
  // INSERT OR IGNORE retain existing ledger identity and pending uploads on every reopen.
  await db.withExclusiveTransactionAsync(async connection => {
    await connection.execAsync(SYNC_SCHEMA_SQL);
    await connection.execAsync(SYNC_IDENTITY_SQL);
    await connection.execAsync(ACCOUNT_SYNC_SQL);
    const columns = await connection.getAllAsync<{ name: string }>('PRAGMA table_info(settings)');
    if (!columns.some(column => column.name === 'paydayPlan')) {
      await connection.execAsync('ALTER TABLE settings ADD COLUMN paydayPlan TEXT');
    }
  });

  await initDefaultData();
  await db.runAsync('UPDATE sync_meta SET initialized=1 WHERE singleton=1');
  initialized = true;
  queuedDatabase = new Proxy(db, {
    get(target, property) {
      if (property === 'runAsync' || property === 'execAsync') {
        return (...args: any[]) => queueNativeWrite(() => (target[property] as (...args: any[]) => Promise<any>)(...args));
      }
      const value = Reflect.get(target, property);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
};

const runMigrations = async (): Promise<void> => {
  if (!db) return;

  // 版本化迁移：v0 = 历史库（无版本号），此后每步迁移递增 user_version。
  // 规则：每步迁移事务执行、失败抛出（不再静默吞掉）、幂等可重入。
  const CURRENT_DB_VERSION = 2;

  const migrations: Record<number, (db: SQLite.SQLiteDatabase) => Promise<void>> = {
    // v0 -> v1：历史遗留的两个补列迁移（对已存在列幂等）
    1: async (db) => {
      const categoryCols = await db.getAllAsync<any>("PRAGMA table_info(categories)");
      const hasSortOrder = categoryCols.some((col: any) => col.name === 'sortOrder');
      if (!hasSortOrder) {
        await db.execAsync('ALTER TABLE categories ADD COLUMN sortOrder INTEGER NOT NULL DEFAULT 0');
      }

      const settingsCols = await db.getAllAsync<any>("PRAGMA table_info(settings)");
      const hasOperationPassword = settingsCols.some((col: any) => col.name === 'operationPassword');
      if (!hasOperationPassword) {
        await db.execAsync('ALTER TABLE settings ADD COLUMN operationPassword TEXT');
      }
    },
    2: async (connection) => {
      await connection.execAsync(SYNC_SCHEMA_SQL);
      await connection.execAsync(SYNC_IDENTITY_SQL);
    },
  };

  const currentVersion = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = currentVersion?.user_version ?? 0;

  while (version < CURRENT_DB_VERSION) {
    const next = version + 1;
    const migration = migrations[next];
    if (!migration) {
      throw new Error(`数据库迁移缺失：v${version} -> v${next}`);
    }
    await db.withExclusiveTransactionAsync(async connection => {
      await migration(connection);
      await connection.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
    logger.info(`数据库迁移完成: v${next}`);
  }
};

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

const initDefaultData = async (): Promise<void> => {
  if (!db) return;
  
  const settingsCount = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM settings');
  if (settingsCount?.count === 0) {
    const now = Date.now();
    await db.runAsync(
      `INSERT INTO settings (id, isAppLocked, biometricEnabled, theme, defaultCategories, autoBackup, streakDays, unlockedThemes, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['default', 0, 0, 'system', 1, 1, 0, '[]', now, now]
    );
  }
  
  const now = Date.now();
  for (const category of defaultCategoriesData) {
    const existing = await db.getFirstAsync<{ id: string }>('SELECT id FROM categories WHERE id = ?', [category.id]);
    if (!existing) {
      await db.runAsync(
        `INSERT INTO categories (id, name, icon, type, isDefault, isVisible, sortOrder, createdAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [category.id, category.name, category.icon, category.type, category.isDefault ? 1 : 0, category.isVisible ? 1 : 0, category.sortOrder ?? 0, now, now]
      );
    }
  }
  
  const accountsCount = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM accounts');
  if (accountsCount?.count === 0) {
    const now = Date.now();
    await db.runAsync(
      `INSERT INTO accounts (id, name, balance, warningThreshold, largeAmountThreshold, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['default', '默认账户', 0, 100, 500, now, now]
    );
  }
};

export const getNativeDatabase = (): SQLite.SQLiteDatabase => {
  if (!db || !initialized || !queuedDatabase) {
    throw new Error('Database not initialized');
  }
  return queuedDatabase;
};

export const closeNativeDatabase = async (): Promise<void> => {
  await queueNativeWrite(async () => {
    initialized = false;
    queuedDatabase = null;
    if (db) await db.closeAsync();
    db = null;
  });
};
