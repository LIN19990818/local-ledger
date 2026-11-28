const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const ts=require('typescript');const Module=require('node:module');const {DatabaseSync}=require('node:sqlite');
require.extensions['.ts']=(m,n)=>m._compile(ts.transpileModule(fs.readFileSync(n,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,n);
let current;
const load=Module._load;Module._load=function(name,parent,...args){
 if(name==='expo-sqlite')return {openDatabaseAsync:async()=>current.adapter};
 if(name==='../utils/logger')return {logger:{info(){}}};
 return load.call(this,name,parent,...args);
};
function setup(failMigration=false){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-native-'));const db=new DatabaseSync(path.join(dir,'legacy.db'));
 const source=fs.readFileSync(path.join(__dirname,'../src/database/native.ts'),'utf8');db.exec(source.match(/await db\.execAsync\(`([\s\S]*?)`\);/)[1]);
 db.exec("PRAGMA user_version=1; INSERT INTO transactions VALUES('legacy',12,'expense','deleted-cat','历史','🍜','','[]','[]',1,1,1)");
 const adapter={getFirstAsync:async(s,p=[])=>db.prepare(s).get(...p)??null,getAllAsync:async(s,p=[])=>db.prepare(s).all(...p),runAsync:async(s,p=[])=>db.prepare(s).run(...p),execAsync:async s=>{db.exec(s);if(failMigration&&s.includes('CREATE TRIGGER IF NOT EXISTS sync_'))throw Error('migration failure');},withExclusiveTransactionAsync:async fn=>{db.exec('BEGIN');try{await fn(adapter);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}},closeAsync:async()=>db.close()};
 current={db,adapter};
 const filename=require.resolve('../src/database/native.ts');delete require.cache[filename];const native=require(filename);
 return {db,native,allowMigration:()=>{failMigration=false;},close:async()=>{await native.closeNativeDatabase();fs.rmSync(dir,{recursive:true});}};
}
test('v1 migration retains legacy rows, creates stable identity and marks all three entity types dirty',async()=>{
 const c=setup();try{
   await c.native.initNativeDatabase();assert.equal(c.db.prepare('PRAGMA user_version').get().user_version,2);assert.equal(c.db.prepare('SELECT amount FROM transactions WHERE id=?').get('legacy').amount,12);
   const meta=c.db.prepare('SELECT * FROM sync_meta').get();assert.equal(meta.initialized,1);assert.equal(meta.ledgerId.length,32);
   const seq=meta.changeSeq;await c.native.getNativeDatabase().runAsync("INSERT INTO budgets VALUES('b','2026-01',10,0,1,1)");assert.equal(c.db.prepare('SELECT changeSeq FROM sync_meta').get().changeSeq,seq+1);
   await c.native.initNativeDatabase();assert.equal(c.db.prepare('SELECT ledgerId FROM sync_meta').get().ledgerId,meta.ledgerId);
 }finally{await c.close();}
});
test('migration failure rolls back sync tables and version and cannot expose an initialized database',async()=>{
 const c=setup(true);try{
   await assert.rejects(c.native.initNativeDatabase(),/migration failure/);assert.equal(c.db.prepare('PRAGMA user_version').get().user_version,1);assert.equal(c.db.prepare('SELECT count(*) c FROM transactions').get().c,1);
   assert.equal(c.db.prepare("SELECT count(*) c FROM sqlite_master WHERE name='sync_meta'").get().c,0);assert.throws(()=>c.native.getNativeDatabase(),/not initialized/);
 }finally{await c.close();}
});
test('public writes wait for exclusive snapshot/restore transaction and retain method binding',async()=>{
 const c=setup();try{
   await c.native.initNativeDatabase();let release;const gate=new Promise(resolve=>{release=resolve;});let entered;const ready=new Promise(resolve=>{entered=resolve;});
   const txn=c.native.withNativeWriteTransaction(async db=>{await db.runAsync("UPDATE accounts SET balance=10 WHERE id='default'");entered();await gate;});await ready;
   let complete=false;const write=c.native.getNativeDatabase().runAsync("UPDATE accounts SET balance=20 WHERE id='default'").then(()=>{complete=true;});
   await new Promise(resolve=>setImmediate(resolve));assert.equal(complete,false);release();await Promise.all([txn,write]);assert.equal(c.db.prepare('SELECT balance FROM accounts').get().balance,20);
 }finally{await c.close();}
});

for (const legacyVersion of [2, 7]) test(`legacy database version ${legacyVersion} without sync tables opens without losing rows or lowering version`,async()=>{
 const c=setup();try{
   c.db.exec(`PRAGMA user_version=${legacyVersion}`);
   await c.native.initNativeDatabase();
   assert.equal(c.db.prepare('PRAGMA user_version').get().user_version,legacyVersion);
   assert.equal(c.db.prepare("SELECT amount FROM transactions WHERE id='legacy'").get().amount,12);
   const meta=c.db.prepare('SELECT * FROM sync_meta').get();
   assert.equal(meta.initialized,1);assert.equal(meta.ledgerId.length,32);
   const identity=meta.ledgerId;
   await c.native.initNativeDatabase();
   assert.equal(c.db.prepare('SELECT ledgerId FROM sync_meta').get().ledgerId,identity);
 }finally{await c.close();}
});

test('first install creates a usable empty ledger and sync identity',async()=>{
 const c=setup();try{
   c.db.exec('DELETE FROM transactions; PRAGMA user_version=0');
   await c.native.initNativeDatabase();
   assert.equal(c.db.prepare('SELECT count(*) c FROM transactions').get().c,0);
   assert.equal(c.db.prepare('SELECT initialized FROM sync_meta').get().initialized,1);
   assert.ok(c.db.prepare('SELECT count(*) c FROM categories').get().c>0);
 }finally{await c.close();}
});

test('missing-sync repair failure preserves historical version and rows, then a retry succeeds',async()=>{
 const c=setup(true);try{
   c.db.exec('PRAGMA user_version=2');
   await assert.rejects(c.native.initNativeDatabase(),/migration failure/);
   assert.equal(c.db.prepare('PRAGMA user_version').get().user_version,2);
   assert.equal(c.db.prepare('SELECT count(*) c FROM transactions').get().c,1);
   assert.equal(c.db.prepare("SELECT count(*) c FROM sqlite_master WHERE name='sync_meta'").get().c,0);
   c.allowMigration();
   await c.native.initNativeDatabase();
   assert.equal(c.db.prepare('SELECT initialized FROM sync_meta').get().initialized,1);
   assert.equal(c.db.prepare('SELECT count(*) c FROM transactions').get().c,1);
 }finally{await c.close();}
});

test('v2 balance triggers repair on a current-version database preserves calibrated balance and rolls back dirty marks',async()=>{
 const c=setup();try{
  c.db.exec("PRAGMA user_version=2; INSERT INTO accounts VALUES('default','旧账本',234.56,100,500,1,1)");
  await c.native.initNativeDatabase();
  assert.equal(c.db.prepare("SELECT balance FROM accounts WHERE id='default'").get().balance,234.56);
  assert.equal(c.db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'sync_accounts_%'").get().n,3);
  const before=c.db.prepare('SELECT changeSeq FROM sync_meta').get().changeSeq;
  c.db.exec("BEGIN; UPDATE accounts SET balance=999 WHERE id='default'; ROLLBACK");
  assert.equal(c.db.prepare('SELECT changeSeq FROM sync_meta').get().changeSeq,before);
  await c.native.getNativeDatabase().runAsync("UPDATE accounts SET balance=236.78 WHERE id='default'");
  assert.ok(c.db.prepare('SELECT changeSeq FROM sync_meta').get().changeSeq>before);
  await c.native.initNativeDatabase();
  assert.equal(c.db.prepare("SELECT balance FROM accounts WHERE id='default'").get().balance,236.78);
  assert.equal(c.db.prepare('SELECT count(*) n FROM transactions').get().n,1);
 }finally{await c.close();}
});


test('opening an existing ledger adds payday settings without touching existing transactions', async () => {
  const c = setup();
  try {
    c.db.exec('ALTER TABLE settings DROP COLUMN paydayPlan; PRAGMA user_version=7');
    await c.native.initNativeDatabase();
    const columns = c.db.prepare('PRAGMA table_info(settings)').all();
    assert.ok(columns.some(column => column.name === 'paydayPlan'));
    assert.equal(c.db.prepare('SELECT paydayPlan FROM settings').get().paydayPlan, null);
    assert.equal(c.db.prepare("SELECT amount FROM transactions WHERE id='legacy'").get().amount, 12);
  } finally { await c.close(); }
});
