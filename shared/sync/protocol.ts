/** Protocol v1. No native modules: shared by the phone and Windows receiver. */
export const PROTOCOL_VERSION = 2;
export const MAX_TRANSACTIONS = 50_000;
export const MAX_BODY_BYTES = 20 * 1024 * 1024;
export const MAX_AMOUNT_MINOR = 99_999_999_999;
export type SyncTransactionType = 'income' | 'expense';
export interface SyncTransaction {
  id: string; amountMinor: number; type: SyncTransactionType; categoryId: string;
  categoryName: string; categoryIcon: string; note: string; tags: string[];
  date: number; createdAt: number; updatedAt: number; attachmentCount: number;
}
export interface SyncCategory {
  id: string; name: string; icon: string; type: SyncTransactionType; isVisible: boolean;
  sortOrder: number; createdAt: number; updatedAt: number;
}
export interface SyncBudget { id: string; month: string; amountMinor: number; createdAt: number; updatedAt: number }
export interface SnapshotCounts { transactions: number; categories: number; budgets: number }
export interface SyncAccount {id:string;name:string;balanceMinor:number;updatedAt:number}
export interface Snapshot {
  protocolVersion: 1|2; account?:SyncAccount; ledgerId: string; generationId: string; deviceId: string;
  revision: number; snapshotId: string; capturedAt: number; timezone: 'Asia/Shanghai'; currency: 'CNY';
  counts: SnapshotCounts; payloadHash: string; transactions: SyncTransaction[]; categories: SyncCategory[]; budgets: SyncBudget[];
}
export interface SyncReceipt { ledgerId: string; generationId: string; revision: number; snapshotId: string; payloadHash: string; receivedAt: number; counts: SnapshotCounts }
export interface SyncStatus { serverId: string; ledgerId: string | null; generationId: string | null; revision: number; payloadHash: string | null; lastSuccessAt: number | null; protocolVersion?:1|2; supportedProtocolVersions?:number[] }
export interface LedgerResponse { status: SyncStatus & { paired: boolean }; transactions: SyncTransaction[]; categories: SyncCategory[]; budgets: SyncBudget[]; account:SyncAccount|null;capturedAt:number|null }
export class ProtocolError extends Error {
  code: string;
  constructor(message: string, code = 'INVALID_SNAPSHOT') { super(message); this.name = 'ProtocolError'; this.code = code; }
}

/** JSON primitives only. Object keys sort by UTF-16 code unit; array order is preserved. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  if (typeof value === 'object' && value !== null && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableStringify((value as Record<string, unknown>)[key])).join(',') + '}';
  }
  throw new ProtocolError('规范化 JSON 包含不支持的值');
}
const fail = (path: string): never => { throw new ProtocolError(`字段无效：${path}`); };
function object(value: unknown, keys: string[], path: string): asserts value is Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path);
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).length !== keys.length || keys.some(key => !Object.hasOwn(obj, key))) fail(path + '（字段白名单）');
}
const str = (v: unknown, p: string, max: number, min = 0) => { if (typeof v !== 'string' || v.length < min || v.length > max) fail(p); };
const integer = (v: unknown, p: string, max = Number.MAX_SAFE_INTEGER, min = 0) => { if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) fail(p); };
const timestamp = (v: unknown, p: string) => integer(v, p, 8_640_000_000_000_000);
const id = (v: unknown, p: string) => str(v, p, 128, 1);
function common(v: Record<string, any>, path: string) { id(v.id, path + '.id'); timestamp(v.createdAt, path + '.createdAt'); timestamp(v.updatedAt, path + '.updatedAt'); }
function type(v: unknown, path: string) { if (v !== 'income' && v !== 'expense') fail(path); }

/** Throws on unknown fields (including backup settings/passwords) and returns the validated value. */
export function validateSnapshot(value: unknown): Snapshot {
  const version=(value as any)?.protocolVersion;
  if(version!==1&&version!==2)throw new ProtocolError('不支持的同步协议版本', 'VERSION_UNSUPPORTED');
  object(value, ['protocolVersion', 'ledgerId', 'generationId', 'deviceId', 'revision', 'snapshotId', 'capturedAt', 'timezone', 'currency', 'counts', 'payloadHash', 'transactions', 'categories', 'budgets',...(version===2?['account']:[])], 'snapshot');
  if(version===2){
    object(value.account,['id','name','balanceMinor','updatedAt'],'account');
    id(value.account.id,'account.id');str(value.account.name,'account.name',512,1);
    integer(value.account.balanceMinor,'account.balanceMinor',Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER);timestamp(value.account.updatedAt,'account.updatedAt');
  }
  for (const key of ['ledgerId', 'generationId', 'deviceId', 'snapshotId']) id(value[key], key);
  integer(value.revision, 'revision', Number.MAX_SAFE_INTEGER, 1); timestamp(value.capturedAt, 'capturedAt');
  if (value.timezone !== 'Asia/Shanghai' || value.currency !== 'CNY') fail('timezone/currency');
  if (typeof value.payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.payloadHash)) fail('payloadHash');
  object(value.counts, ['transactions', 'categories', 'budgets'], 'counts');
  for (const key of ['transactions', 'categories', 'budgets']) {
    if (!Array.isArray(value[key]) || value[key].length > MAX_TRANSACTIONS) fail(key + '（上限50000）');
    integer(value.counts[key], 'counts.' + key, MAX_TRANSACTIONS);
    if (value.counts[key] !== value[key].length) fail('counts.' + key);
    const seen = new Set<string>();
    for (const row of value[key]) {
      if (!row || typeof row !== 'object' || seen.has(row.id)) fail(key + '.id（重复）');
      seen.add(row.id);
    }
  }
  value.transactions.forEach((v: unknown, i: number) => {
    const p = 'transactions[' + i + ']';
    object(v, ['id', 'amountMinor', 'type', 'categoryId', 'categoryName', 'categoryIcon', 'note', 'tags', 'date', 'createdAt', 'updatedAt', 'attachmentCount'], p);
    common(v, p); integer(v.amountMinor, p + '.amountMinor', MAX_AMOUNT_MINOR); type(v.type, p + '.type');
    str(v.categoryId, p + '.categoryId', 128); str(v.categoryName, p + '.categoryName', 512); str(v.categoryIcon, p + '.categoryIcon', 128);
    str(v.note, p + '.note', 100_000); timestamp(v.date, p + '.date'); integer(v.attachmentCount, p + '.attachmentCount', 100_000);
    if (!Array.isArray(v.tags) || v.tags.length > 1000) fail(p + '.tags');
    v.tags.forEach((tag: unknown) => str(tag, p + '.tags', 512));
  });
  value.categories.forEach((v: unknown, i: number) => {
    const p = 'categories[' + i + ']'; object(v, ['id', 'name', 'icon', 'type', 'isVisible', 'sortOrder', 'createdAt', 'updatedAt'], p);
    common(v, p); str(v.name, p + '.name', 512, 1); str(v.icon, p + '.icon', 128); type(v.type, p + '.type');
    if (typeof v.isVisible !== 'boolean') fail(p + '.isVisible'); integer(v.sortOrder, p + '.sortOrder', 1_000_000, -1_000_000);
  });
  const months = new Set<string>();
  value.budgets.forEach((v: unknown, i: number) => {
    const p = 'budgets[' + i + ']'; object(v, ['id', 'month', 'amountMinor', 'createdAt', 'updatedAt'], p); common(v, p);
    if (typeof v.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(v.month) || months.has(v.month)) fail(p + '.month');
    months.add(v.month); integer(v.amountMinor, p + '.amountMinor', MAX_AMOUNT_MINOR);
  });
  return value as unknown as Snapshot;
}
