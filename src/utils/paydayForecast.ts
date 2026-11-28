import { addDays, format, getDaysInMonth, startOfDay } from 'date-fns';
import type { Transaction } from '../types';

export interface PaydayPlan {
  day: number;
  dailyCents: number;
  overrides: Record<string, number>;
}

const validCents = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 9999999999;

export function isPaydayPlan(value: unknown): value is PaydayPlan {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<PaydayPlan>;
  return Number.isInteger(p.day) && p.day! >= 1 && p.day! <= 31 && validCents(p.dailyCents)
    && !!p.overrides && typeof p.overrides === 'object' && !Array.isArray(p.overrides)
    && Object.entries(p.overrides).every(([date, cents]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && validCents(cents));
}

export function parseDailyAmount(input: string): number | null {
  const text = input.trim();
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text)) return null;
  const [yuan, fraction = ''] = text.split('.');
  return Number(yuan) * 100 + Number(fraction.padEnd(2, '0'));
}

export function nextPayday(day: number, date: Date) {
  const today = startOfDay(date);
  function payDate(offset: number) {
    const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    return new Date(first.getFullYear(), first.getMonth(), Math.min(day, getDaysInMonth(first)));
  }
  const current = payDate(0);
  return current < today ? payDate(1) : current;
}

export function paydayForecast(plan: PaydayPlan, balance: number, transactions: Transaction[], now: Date) {
  const today = startOfDay(now);
  const payday = nextPayday(plan.day, today);
  const tomorrow = addDays(today, 1).getTime();
  const spentToday = transactions.reduce((sum, t) =>
    t.type === 'expense' && t.date >= today.getTime() && t.date < tomorrow ? sum + Math.round(t.amount * 100) : sum, 0);
  const days = [];
  let remaining = 0;
  for (let date = today; date < payday; date = addDays(date, 1)) {
    const key = format(date, 'yyyy-MM-dd');
    const planned = plan.overrides[key] ?? plan.dailyCents;
    const expected = date.getTime() === today.getTime() ? Math.max(0, planned - spentToday) : planned;
    days.push({ key, date, planned, expected });
    remaining += expected;
  }
  return { payday, days, remaining, spentToday, projectedBalance: Math.round(balance * 100) - remaining };
}

