import { Snapshot, stableStringify, validateSnapshot } from '../../../shared/sync/protocol';
import {accountBalanceMinor} from '../../utils/accountBalance';

// Small dependency-free SHA-256 for Hermes and Node; inputs are UTF-8, including surrogate pairs.
export function sha256(text: string): string {
  let length = 0;
  for (const char of text) {const cp=char.codePointAt(0)!;length+=cp<128?1:cp<2048?2:cp<65536?3:4;}
  const bytes = new Uint8Array(Math.ceil((length + 9) / 64) * 64);
  let cursor = 0;
  const put = (...values: number[]) => {for(const value of values)bytes[cursor++]=value;};
  for (const char of text) {
    const cp = char.codePointAt(0)!;
    if (cp < 0x80) put(cp);
    else if (cp < 0x800) put(0xc0 | cp >> 6, 0x80 | cp & 63);
    else if (cp >= 0xd800 && cp <= 0xdfff) put(0xef, 0xbf, 0xbd);
    else if (cp < 0x10000) put(0xe0 | cp >> 12, 0x80 | cp >> 6 & 63, 0x80 | cp & 63);
    else put(0xf0 | cp >> 18, 0x80 | cp >> 12 & 63, 0x80 | cp >> 6 & 63, 0x80 | cp & 63);
  }
  const bitLength = length * 8;
  bytes[cursor]=0x80;
  for (let i = 7; i >= 0; i--) bytes[bytes.length-8+(7-i)]=Math.floor(bitLength / 2 ** (i * 8)) & 255;
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const r = (v: number, n: number) => v >>> n | v << 32 - n;
  const w = new Array<number>(64);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = bytes[offset+i*4]<<24 | bytes[offset+i*4+1]<<16 | bytes[offset+i*4+2]<<8 | bytes[offset+i*4+3];
    for (let i = 16; i < 64; i++) w[i] = (w[i-16] + (r(w[i-15],7)^r(w[i-15],18)^w[i-15]>>>3) + w[i-7] + (r(w[i-2],17)^r(w[i-2],19)^w[i-2]>>>10)) | 0;
    let [a,b,c,d,e,f,g,j] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (j + (r(e,6)^r(e,11)^r(e,25)) + (e&f ^ ~e&g) + k[i] + w[i]) | 0;
      const t2 = ((r(a,2)^r(a,13)^r(a,22)) + (a&b ^ a&c ^ b&c)) | 0;
      j=g; g=f; f=e; e=(d+t1)|0; d=c; c=b; b=a; a=(t1+t2)|0;
    }
    [a,b,c,d,e,f,g,j].forEach((v,i) => h[i] = (h[i]+v)|0);
  }
  return h.map(v => (v>>>0).toString(16).padStart(8,'0')).join('');
}

export function normalizeLanAddress(input: string): string {
  const match = /^http:\/\/((?:\d{1,3}\.){3}\d{1,3})(?::(\d{1,5}))?\/?$/.exec(input.trim());
  if (!match) throw new Error('请输入电脑显示的局域网 HTTP 地址，例如 http://192.168.1.20:47831');
  const parts = match[1].split('.');
  const ip = parts.map(Number);
  const privateIp = ip[0] === 10 || ip[0] === 192 && ip[1] === 168 || ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31;
  const port = match[2] ? Number(match[2]) : 80;
  if (!privateIp || ip.some(v => v > 255) || parts.some(v => String(Number(v)) !== v) || port < 1 || port > 65535) throw new Error('仅支持同一 Wi-Fi 下的私有 IPv4 地址');
  return `http://${match[1]}${port === 80 ? '' : `:${port}`}`;
}

const asArray = (value: unknown, id: string): unknown[] => {
  const parsed = typeof value === 'string' ? JSON.parse(value || '[]') : value ?? [];
  if (!Array.isArray(parsed)) throw new Error(`记录 ${id} 的数组字段无效`);
  return parsed;
};
export function amountMinor(value: number, id: string): number {
  const minor = Math.round(value * 100);
  if (!Number.isFinite(value) || value < 0 || value > 999999999.99 || Math.abs(value * 100 - minor) > 0.0001 || !Number.isSafeInteger(minor)) throw new Error(`记录 ${id} 的金额无效或超过两位小数`);
  return minor;
}

export function buildSnapshot(identity: Pick<Snapshot, 'ledgerId'|'generationId'|'deviceId'|'revision'|'snapshotId'|'capturedAt'>, transactions: any[], categories: any[], budgets: any[], account?:any,version:1|2=1): Snapshot {
  if (transactions.length > 50000) throw new Error('超过 50,000 笔同步上限，请保留手机数据并联系维护者');
  const sorted = <T extends {id: string}>(rows: T[]) => rows.sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const body = {
    protocolVersion: version, ...identity, timezone: 'Asia/Shanghai' as const, currency: 'CNY' as const,
    ...(version===2?{account:account?{id:account.id,name:account.name,balanceMinor:accountBalanceMinor(account.balance),updatedAt:account.updatedAt}:null}:{}),
    counts: {transactions: transactions.length, categories: categories.length, budgets: budgets.length},
    transactions: sorted(transactions.map(t => ({id:t.id,amountMinor:amountMinor(t.amount,t.id),type:t.type,categoryId:t.categoryId,categoryName:t.categoryName,categoryIcon:t.categoryIcon,note:t.note ?? '',tags:asArray(t.tags,t.id) as string[],date:t.date,createdAt:t.createdAt,updatedAt:t.updatedAt,attachmentCount:asArray(t.attachments,t.id).length}))),
    categories: sorted(categories.map(c => ({id:c.id,name:c.name,icon:c.icon,type:c.type,isVisible:c.isVisible === true || c.isVisible === 1,sortOrder:c.sortOrder ?? 0,createdAt:c.createdAt,updatedAt:c.updatedAt}))),
    budgets: sorted(budgets.map(b => ({id:b.id,month:b.month,amountMinor:amountMinor(b.amount,b.id),createdAt:b.createdAt,updatedAt:b.updatedAt}))),
  };
  return validateSnapshot({...body,payloadHash:sha256(stableStringify(body))});
}

export function receiptMatches(snapshot: Snapshot, receipt: any): boolean {
  return !!receipt && ['ledgerId','generationId','revision','snapshotId','payloadHash'].every(key => receipt[key] === snapshot[key as keyof Snapshot]) && Number.isFinite(receipt.receivedAt) && ['transactions','categories','budgets'].every(key => receipt.counts?.[key] === snapshot.counts[key as keyof Snapshot['counts']]);
}
