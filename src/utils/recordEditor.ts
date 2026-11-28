import type { Category, Transaction, TransactionType } from '../types';

export function getRecordRisk({ amount, type, balance, largeThreshold, editing }: {
  amount: number; type: TransactionType; balance: number; largeThreshold: number;
  editing?: Pick<Transaction, 'amount' | 'type'> | null;
}) {
  const oldEffect = editing ? (editing.type === 'income' ? editing.amount : -editing.amount) : 0;
  const newEffect = type === 'income' ? amount : -amount;
  const projectedBalance = balance - oldEffect + newEffect;
  return {
    projectedBalance,
    negativeBalance: type === 'expense' && projectedBalance < 0,
    requiresConfirmation: type === 'expense' && amount >= largeThreshold &&
      (!editing || editing.type !== 'expense' || amount > editing.amount),
  };
}

export function getRecordCategories(categories: Category[], type: TransactionType, editing?: Transaction | null): Category[] {
  const result = categories.filter(c => c.type === type && (c.isVisible || c.id === editing?.categoryId));
  if (editing && editing.type === type && !result.some(c => c.id === editing.categoryId)) {
    result.push({id: editing.categoryId, name: editing.categoryName || '历史分类', icon: editing.categoryIcon || '📦',
      type, isVisible: false, isDefault: false, sortOrder: 0, createdAt: editing.createdAt, updatedAt: editing.updatedAt});
  }
  return result;
}

/** A committed write is successful even if its subsequent UI refresh fails. */
export async function refreshCommittedTransaction(tasks: (() => Promise<unknown>)[], onFailure: (error: unknown) => void) {
  for (const task of tasks) {
    try { await task(); } catch (error) { onFailure(error); }
  }
}
