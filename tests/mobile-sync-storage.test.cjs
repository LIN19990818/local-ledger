const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
require.extensions['.ts'] = (module, name) => module._compile(ts.transpileModule(fs.readFileSync(name, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, name);
const { SyncStorage } = require('../src/services/sync/storage.ts');
const { SYNC_SCHEMA_SQL, SYNC_IDENTITY_SQL } = require('../src/services/sync/schema.ts');
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'mobile-sync-'));
  const filename = path.join(dir,'test.db');
  const db = new DatabaseSync(filename);
  db.exec(`CREATE TABLE transactions(id TEXT PRIMARY KEY,amount REAL,type TEXT,categoryId TEXT,categoryName TEXT,categoryIcon TEXT,note TEXT,tags TEXT,attachments TEXT,date INTEGER,createdAt INTEGER,updatedAt INTEGER);
    CREATE TABLE categories(id TEXT PRIMARY KEY,name TEXT,icon TEXT,type TEXT,isVisible INTEGER,sortOrder INTEGER,createdAt INTEGER,updatedAt INTEGER);
    CREATE TABLE budgets(id TEXT PRIMARY KEY,month TEXT,amount REAL,spent REAL,createdAt INTEGER,updatedAt INTEGER);`);
  db.exec(SYNC_SCHEMA_SQL + SYNC_IDENTITY_SQL);
  const adapter = {getFirstAsync: async(s,p=[])=>db.prepare(s).get(...p)??null,getAllAsync:async(s,p=[])=>db.prepare(s).all(...p),runAsync:async(s,p=[])=>db.prepare(s).run(...p),execAsync:async s=>db.exec(s)};
  const storage = new SyncStorage(async work=>{db.exec('BEGIN IMMEDIATE');try{const r=await work(adapter);db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}});
  const close = ()=>{db.close();fs.rmSync(dir,{recursive:true});};
  const insert = (id,amount=12.34)=>db.prepare("INSERT INTO transactions VALUES(?,?,'expense','cat','餐饮','🍜','','[]','[]',1,1,1)").run(id,amount);
  const activate = async()=>{db.exec('UPDATE sync_meta SET initialized=1');await storage.pair('server-a','generation-a');};
  const receipt = p=>{const s=JSON.parse(p.payloadJson);return {ledgerId:s.ledgerId,generationId:s.generationId,revision:s.revision,snapshotId:s.snapshotId,payloadHash:s.payloadHash,counts:s.counts,receivedAt:100};};
  return {dir,filename,db,storage,close,insert,activate,receipt};
}
test('uninitialized database never creates an empty snapshot', async()=>{
  const c=setup();try {await assert.rejects(c.storage.capture(),/初始化/);assert.equal(c.db.prepare('SELECT count(*) c FROM sync_pending').get().c,0);}finally{c.close();}
});
test('capture is durable; changes during upload remain dirty after matching receipt', async()=>{
  const c=setup();try {
    await c.activate();c.insert('one');
    const p=await c.storage.capture();
    c.insert('two');
    assert.equal((await c.storage.capture()).payloadJson,p.payloadJson);
    const probe=new DatabaseSync(c.filename);assert.equal(probe.prepare('SELECT payloadJson FROM sync_pending').get().payloadJson,p.payloadJson);probe.close();
    await assert.rejects(c.storage.acknowledge(p,{...c.receipt(p),revision:999}),/回执/);
    assert.equal(c.db.prepare('SELECT count(*) c FROM sync_pending').get().c,1);
    await c.storage.acknowledge(p,c.receipt(p));
    const meta=await c.storage.readMeta();assert.equal(meta.ackSeq,p.capturedChangeSeq);assert.ok(meta.changeSeq>meta.ackSeq);
    const newer=await c.storage.capture();assert.equal(JSON.parse(newer.payloadJson).transactions.length,2);assert.ok(newer.revision>p.revision);
  }finally{c.close();}
});
test('invalid source rows roll back revision and pending; trigger markers roll back with writes', async()=>{
  const c=setup();try{
    await c.activate();c.insert('bad',1.001);const before=await c.storage.readMeta();
    await assert.rejects(c.storage.capture(),/bad/);const after=await c.storage.readMeta();assert.equal(after.nextRevision,before.nextRevision);
    c.db.exec('BEGIN');c.db.exec("DELETE FROM transactions");c.db.exec('ROLLBACK');assert.equal((await c.storage.readMeta()).changeSeq,before.changeSeq);
  }finally{c.close();}
});
test('mirror rollback forces a newer snapshot; re-pair same ledger preserves generation and pending',async()=>{
  const c=setup();try{
    await c.activate();const p=await c.storage.capture();await c.storage.pair('server-a','generation-a');assert.equal((await c.storage.capture()).payloadJson,p.payloadJson);
    await c.storage.acknowledge(p,c.receipt(p));assert.equal(await c.storage.capture(),null);
    const meta=await c.storage.readMeta();
    await c.storage.reconcile({serverId:'server-a',ledgerId:meta.ledgerId,generationId:'generation-a',revision:0,payloadHash:null,lastSuccessAt:null});
    const newer=await c.storage.capture();assert.ok(newer.revision>p.revision);
    await assert.rejects(c.storage.reconcile({serverId:'other',ledgerId:meta.ledgerId,generationId:'generation-a',revision:0,payloadHash:null,lastSuccessAt:null}),/身份/);
  }finally{c.close();}
});
test('restore and empty ledger trigger new full snapshot while identity survives',async()=>{
 const c=setup();try{
   await c.activate();c.insert('old');const p=await c.storage.capture();await c.storage.acknowledge(p,c.receipt(p));const identity=await c.storage.readMeta();
   c.db.exec('DELETE FROM transactions');const empty=await c.storage.capture();assert.deepEqual(JSON.parse(empty.payloadJson).transactions,[]);
   const now=await c.storage.readMeta();assert.equal(now.ledgerId,identity.ledgerId);assert.equal(now.generationId,identity.generationId);assert.equal(now.deviceId,identity.deviceId);
 }finally{c.close();}
});
