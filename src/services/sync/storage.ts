import { Snapshot, SyncStatus } from '../../../shared/sync/protocol';
import { buildSnapshot, receiptMatches } from './core';

export interface SqlConnection {
  getFirstAsync<T>(sql: string): Promise<T | null>;
  getFirstAsync<T>(sql: string, params: any[]): Promise<T | null>;
  getAllAsync<T>(sql: string): Promise<T[]>;
  getAllAsync<T>(sql: string, params: any[]): Promise<T[]>;
  runAsync(sql: string): Promise<unknown>;
  runAsync(sql: string, params: any[]): Promise<unknown>;
  execAsync(sql: string): Promise<void>;
}
export interface SyncMeta {
  ledgerId: string; deviceId: string; generationId: string | null; serverId: string | null;
  changeSeq: number; ackSeq: number; nextRevision: number; lastRevision: number;
  lastPayloadHash: string | null; lastSuccessAt: number | null; initialized: number;
}
export interface PendingSnapshot {snapshotId: string; revision: number; capturedChangeSeq: number; payloadHash: string; payloadJson: string}
type TransactionRunner = <T>(work: (db: SqlConnection) => Promise<T>) => Promise<T>;

export class SyncStorage {
  constructor(private transaction: TransactionRunner) {}
  async readMeta(): Promise<SyncMeta> {
    return this.transaction(async db => {
      const meta = await db.getFirstAsync<SyncMeta>('SELECT * FROM sync_meta WHERE singleton = 1');
      if (!meta?.initialized) throw new Error('账本尚未成功初始化，已停止同步');
      return meta;
    });
  }
  async pair(serverId: string, generationId: string): Promise<void> {
    await this.transaction(async db => {
      const meta = await db.getFirstAsync<SyncMeta>('SELECT * FROM sync_meta WHERE singleton = 1');
      if (!meta?.initialized) throw new Error('账本尚未成功初始化');
      if (meta.generationId !== generationId || meta.serverId !== serverId) {
        await db.runAsync('DELETE FROM sync_pending');
        await db.runAsync('UPDATE sync_meta SET generationId=?, serverId=?, ackSeq=0, lastRevision=0, lastPayloadHash=NULL, lastSuccessAt=NULL, changeSeq=changeSeq+1 WHERE singleton=1', [generationId,serverId]);
      }
    });
  }
  // A rollback/lost mirror must create a fresh snapshot even when local business changes are already acked.
  async reconcile(status: SyncStatus,version:1|2=1): Promise<void> {
    await this.transaction(async db => {
      const meta = await db.getFirstAsync<SyncMeta>('SELECT * FROM sync_meta WHERE singleton=1');
      if (!meta?.initialized) throw new Error('账本尚未成功初始化');
      if (status.ledgerId !== meta.ledgerId || status.generationId !== meta.generationId || status.serverId !== meta.serverId) throw new Error('电脑账本身份已变化，请重新配对后重建镜像');
      if (!Number.isSafeInteger(status.revision) || status.revision < 0) throw new Error('电脑返回了无效的同步版本');
      const pending = await db.getFirstAsync<PendingSnapshot>('SELECT * FROM sync_pending WHERE singleton=1');
      if(!pending&&version===2&&status.protocolVersion!==2)await db.runAsync('UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1');
      if (pending && (status.revision > pending.revision || status.revision === pending.revision && status.payloadHash !== pending.payloadHash)) {
        await db.runAsync('DELETE FROM sync_pending');
        await db.runAsync('UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1');
      } else if (!pending && (status.revision !== meta.lastRevision || status.payloadHash !== meta.lastPayloadHash)) {
        await db.runAsync('UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1');
      }
      await db.runAsync('UPDATE sync_meta SET nextRevision=MAX(nextRevision,?) WHERE singleton=1',[status.revision+1]);
    });
  }
  async capture(version:1|2=1): Promise<PendingSnapshot | null> {
    return this.transaction(async db => {
      const existing = await db.getFirstAsync<PendingSnapshot>('SELECT * FROM sync_pending WHERE singleton=1');
      if (existing) return existing;
      const meta = await db.getFirstAsync<SyncMeta>('SELECT * FROM sync_meta WHERE singleton=1');
      if (!meta?.initialized) throw new Error('账本尚未成功初始化，禁止发送空快照');
      if (!meta.generationId) throw new Error('尚未配对电脑');
      if (meta.changeSeq <= meta.ackSeq) return null;
      const rows = await db.getAllAsync<any>('SELECT * FROM transactions ORDER BY id');
      const categories = await db.getAllAsync<any>('SELECT * FROM categories ORDER BY id');
      const budgets = await db.getAllAsync<any>('SELECT * FROM budgets ORDER BY id');
      const account=version===2?await db.getFirstAsync<any>("SELECT id,name,balance,updatedAt FROM accounts WHERE id='default'"):undefined;
      const id = await db.getFirstAsync<{id:string}>('SELECT lower(hex(randomblob(16))) AS id');
      if (!id || !Number.isSafeInteger(meta.nextRevision)) throw new Error('无法分配同步版本');
      const snapshot = buildSnapshot({ledgerId:meta.ledgerId,deviceId:meta.deviceId,generationId:meta.generationId,revision:meta.nextRevision,snapshotId:id.id,capturedAt:Date.now()},rows,categories,budgets,account,version);
      const payloadJson = JSON.stringify(snapshot);
      // UTF-8 bytes (surrogate pairs represented correctly); avoid relying on Hermes TextEncoder.
      let bytes = 0;
      for (const char of payloadJson) { const cp=char.codePointAt(0)!; bytes += cp<128?1:cp<2048?2:cp<65536?3:4; }
      if (bytes > 20*1024*1024) throw new Error('快照超过 20 MiB，保留手机账本，请联系维护者');
      await db.runAsync('INSERT INTO sync_pending(singleton,snapshotId,revision,capturedChangeSeq,payloadHash,payloadJson) VALUES(1,?,?,?,?,?)',[snapshot.snapshotId,snapshot.revision,meta.changeSeq,snapshot.payloadHash,payloadJson]);
      await db.runAsync('UPDATE sync_meta SET nextRevision=nextRevision+1 WHERE singleton=1');
      return {snapshotId:snapshot.snapshotId,revision:snapshot.revision,capturedChangeSeq:meta.changeSeq,payloadHash:snapshot.payloadHash,payloadJson};
    });
  }
  async acknowledge(pending: PendingSnapshot, receipt: unknown,version:1|2=1): Promise<void> {
    const snapshot = JSON.parse(pending.payloadJson) as Snapshot;
    if (!receiptMatches(snapshot,receipt)) throw new Error('电脑同步回执不匹配，已保留待发快照');
    await this.transaction(async db => {
      const current = await db.getFirstAsync<PendingSnapshot>('SELECT * FROM sync_pending WHERE singleton=1');
      if (!current || current.snapshotId !== pending.snapshotId || current.payloadHash !== pending.payloadHash || current.capturedChangeSeq !== pending.capturedChangeSeq) throw new Error('待发快照已变化，不能确认旧回执');
      await db.runAsync('UPDATE sync_meta SET ackSeq=MAX(ackSeq,?),lastRevision=?,lastPayloadHash=?,lastSuccessAt=? WHERE singleton=1',[pending.capturedChangeSeq,pending.revision,pending.payloadHash,(receipt as {receivedAt:number}).receivedAt]);
      await db.runAsync('DELETE FROM sync_pending WHERE singleton=1');
      if(version===2&&snapshot.protocolVersion!==2)await db.runAsync('UPDATE sync_meta SET changeSeq=changeSeq+1 WHERE singleton=1');
    });
  }
}
