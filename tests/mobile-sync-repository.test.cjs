const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const ts=require('typescript');const Module=require('node:module');const {DatabaseSync}=require('node:sqlite');
require.extensions['.ts']=(m,n)=>m._compile(ts.transpileModule(fs.readFileSync(n,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,n);
let current;
const backupFiles = new Map();
class TestFile {
  constructor(directoryOrUri, name) { this.uri = name ?? directoryOrUri; this.name = this.uri; }
  write(contents) { backupFiles.set(this.uri, contents); }
  text() { return backupFiles.get(this.uri); }
  info() { return { modificationTime: Number(this.name.match(/_(\d+)\.json$/)?.[1] ?? 0) }; }
  delete() { backupFiles.delete(this.uri); }
}
class TestDirectory {
  exists = true;
  list() { return [...backupFiles.keys()].map(name => new TestFile(name)); }
}
const load=Module._load;Module._load=function(name,parent,...args){
 if(name==='react-native')return {Platform:{OS:'android'}};
 if(name==='./init')return {isWeb:false};
 if(name==='./native'||name==='../database/native')return {getNativeDatabase:()=>current.adapter,withNativeWriteTransaction:async fn=>{current.db.exec('BEGIN IMMEDIATE');try{const r=await fn(current.adapter);current.db.exec('COMMIT');return r;}catch(e){current.db.exec('ROLLBACK');throw e;}}};
 if(name==='expo-file-system')return {File:TestFile,Directory:TestDirectory,Paths:{document:'memory'}};
 if(name==='expo-sharing')return {isAvailableAsync:async()=>false};
 if(name==='expo-document-picker')return {};
 if(name==='@react-native-async-storage/async-storage')return {};
 if(name==='../utils/logger')return {logger:{debug(){},info(){},error(){},warn(){}}};
 return load.call(this,name,parent,...args);
};
const {TransactionRepository,BudgetRepository,AccountRepository}=require('../src/database/repository.ts');
const {BackupService}=require('../src/services/BackupService.ts');
const {SYNC_SCHEMA_SQL,SYNC_IDENTITY_SQL}=require('../src/services/sync/schema.ts');
function setup(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mobile-repo-'));const db=new DatabaseSync(path.join(dir,'test.db'));
 const source=fs.readFileSync(path.join(__dirname,'../src/database/native.ts'),'utf8');const schema=source.match(/await db\.execAsync\(`([\s\S]*?)`\);/)[1];db.exec(schema);db.exec(SYNC_SCHEMA_SQL+SYNC_IDENTITY_SQL);
 db.exec("INSERT INTO accounts VALUES('default','默认',100,100,500,1,1); INSERT INTO budgets VALUES('jan','2026-01',1000,0,1,1); INSERT INTO budgets VALUES('feb','2026-02',1000,0,1,1)");
 current={db,adapter:{getFirstAsync:async(s,p=[])=>db.prepare(s).get(...p)??null,getAllAsync:async(s,p=[])=>db.prepare(s).all(...p),runAsync:async(s,p=[])=>db.prepare(s).run(...p),execAsync:async s=>db.exec(s)}};
 return {db,close:()=>{db.close();fs.rmSync(dir,{recursive:true});}};
}
const tx={amount:12,type:'expense',categoryId:'c',categoryName:'餐饮',categoryIcon:'🍜',note:'',tags:[],attachments:[],date:new Date(2026,0,12).getTime()};
test('transaction create failure rolls back balance, rows, budget and dirty marker',async()=>{
 const c=setup();try{
   c.db.exec("CREATE TRIGGER reject_balance BEFORE UPDATE ON accounts BEGIN SELECT RAISE(ABORT,'injected failure');END");
   const seq=c.db.prepare('SELECT changeSeq FROM sync_meta').get().changeSeq;
   await assert.rejects(TransactionRepository.create(tx),/injected/);
   assert.equal(c.db.prepare('SELECT count(*) c FROM transactions').get().c,0);
   assert.equal(c.db.prepare('SELECT balance FROM accounts').get().balance,100);
   assert.equal(c.db.prepare('SELECT changeSeq FROM sync_meta').get().changeSeq,seq);
 }finally{c.close();}
});
test('cross-month edits and deletes update both budgets and balance in the same commit',async()=>{
 const c=setup();try{
   const t=await TransactionRepository.create(tx);assert.equal(c.db.prepare('SELECT balance FROM accounts').get().balance,88);assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='jan'").get().spent,12);
   await TransactionRepository.update(t.id,{amount:20,date:new Date(2026,1,12).getTime()});
   assert.equal(c.db.prepare('SELECT balance FROM accounts').get().balance,80);assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='jan'").get().spent,0);assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='feb'").get().spent,20);
   c.db.exec(`INSERT INTO event_logs(id,eventId,occurredAt,linkedTransactionId,createdAt) VALUES('l','e',1,'${t.id}',1)`);
   await TransactionRepository.delete(t.id);assert.equal(c.db.prepare('SELECT balance FROM accounts').get().balance,100);assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='feb'").get().spent,0);assert.equal(c.db.prepare('SELECT linkedTransactionId FROM event_logs').get().linkedTransactionId,null);
 }finally{c.close();}
});
test('restore and clear stop before data mutation if safety snapshot cannot be created',async()=>{
 const c=setup();try{
   const t=await TransactionRepository.create(tx);
   const old=BackupService.createSafetySnapshot;BackupService.createSafetySnapshot=async()=>false;
   try{
     const restored=await BackupService.restoreData({version:'1',transactions:[]},true);assert.equal(restored.success,false);
     const cleared=await BackupService.clearAllData();assert.equal(cleared.success,false);
     assert.ok(c.db.prepare('SELECT id FROM transactions WHERE id=?').get(t.id));
   }finally{BackupService.createSafetySnapshot=old;}
 }finally{c.close();}
});
test('Shanghai month boundaries are independent of the phone timezone for create and cross-month edit',async()=>{
 const priorTZ=process.env.TZ;process.env.TZ='UTC';const c=setup();try{
   c.db.exec("INSERT INTO budgets VALUES('sep','2026-09',1000,0,1,1);INSERT INTO budgets VALUES('oct','2026-10',1000,0,1,1)");
   const t=await TransactionRepository.create({...tx,date:Date.parse('2026-10-01T00:30:00+08:00')});
   await BudgetRepository.updateSpent('2026-09');
   assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='oct'").get().spent,12);assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='sep'").get().spent,0);
   await TransactionRepository.update(t.id,{date:Date.parse('2026-09-30T23:30:00+08:00')});
   assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='oct'").get().spent,0);assert.equal(c.db.prepare("SELECT spent FROM budgets WHERE id='sep'").get().spent,12);
 }finally{c.close();if(priorTZ===undefined)delete process.env.TZ;else process.env.TZ=priorTZ;}
});

test('balance calibration rejects fractional cents and nonfinite values before updating account',async()=>{
 const c=setup();try{
  for(const balance of [1.001,NaN,Infinity])await assert.rejects(AccountRepository.update({balance}));
  assert.equal(c.db.prepare("SELECT balance FROM accounts WHERE id='default'").get().balance,100);
  await AccountRepository.update({balance:-12.34});assert.equal(c.db.prepare("SELECT balance FROM accounts WHERE id='default'").get().balance,-12.34);
 }finally{c.close();}
});


test('merge applies only newly inserted transactions to the calibrated balance and monthly budget', async () => {
  const ledger = setup();
  try {
    const balance = async () => (await AccountRepository.get()).balance;
    const stale = { version: '1', transactions: [], account: { balance: 600 } };
    assert.equal((await BackupService.restoreData(stale, false)).success, true);
    assert.equal(await balance(), 100);

    const existing = await TransactionRepository.create(tx);
    const incoming = { ...stale, transactions: [existing,
      { ...tx, id: 'expense', amount: 5 }, { ...tx, id: 'income', type: 'income', amount: 30 }] };
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.equal((await BackupService.restoreData(incoming, false)).success, true);
      assert.equal(await balance(), 113);
      assert.equal((await BudgetRepository.getByMonth('2026-01')).spent, 17);
      assert.equal((await TransactionRepository.getAll()).length, 3);
    }
    const malformed = { ...stale, transactions: [{ ...tx, id: 'invalid', categoryId: null }] };
    assert.equal((await BackupService.restoreData(malformed, false)).success, false);
    assert.equal(await balance(), 113);
  } finally {
    ledger.close();
  }
});

test('all generated backups omit device credentials and can be imported; historical snapshots keep local protection', async () => {
  const ledger = setup();
  try {
    backupFiles.clear();
    ledger.db.exec("INSERT INTO settings (id,theme,operationPassword,pinCode,createdAt,updatedAt) VALUES ('default','dark','device-pass','device-pin',1,1)");
    await TransactionRepository.create(tx);
    assert.equal((await BackupService.exportData()).success, true);
    assert.equal((await BackupService.autoBackup()).success, true);
    assert.equal(await BackupService.createSafetySnapshot(), true);
    assert.equal(backupFiles.size, 3);
    for (const [uri, contents] of backupFiles) {
      const { data, success } = await BackupService.importData(uri);
      assert.equal(success, true);
      assert.equal(data.transactions.length, 1);
      assert.ok(data.version);
      assert.doesNotMatch(contents, /operationPassword|pinCode|device-pass|device-pin/);
    }
    const original = JSON.parse([...backupFiles.values()][0]);
    const legacy = { ...original, savedAt: original.exportedAt };
    delete legacy.version;
    delete legacy.exportedAt;
    delete legacy.appVersion;
    legacy.settings.operationPassword = 'old-pass';
    legacy.settings.pinCode = 'old-pin';
    legacy.settings.theme = 'light';
    backupFiles.set('old-snapshot', JSON.stringify(legacy));
    const selected = await BackupService.importData('old-snapshot');
    assert.equal(selected.success, true);
    await AccountRepository.update({balance:999});
    assert.equal((await BackupService.restoreData(selected.data, true)).success, true);
    assert.equal((await AccountRepository.get()).balance, 88);
    const local = ledger.db.prepare('SELECT * FROM settings').get();
    assert.equal(local.theme, 'light');
    assert.equal(local.operationPassword, 'device-pass');
    assert.equal(local.pinCode, 'device-pin');
    assert.equal(BackupService.validateBackupData({ savedAt: 1, transactions: [] }).valid, false);
  } finally {
    backupFiles.clear();
    ledger.close();
  }
});

test('restore preview matches Android merge and overwrite outcomes and reads without changing the ledger', async () => {
  const ledger = setup();
  try {
    const existing = await TransactionRepository.create(tx);
    const data = { version: '1', account: { ...(await AccountRepository.get()), balance: 200 },
      transactions: [existing, { ...tx, id: 'extra', amount: 4 }] };
    const preview = await BackupService.previewImport(data);
    assert.deepEqual(preview, { currentCount:1, incomingCount:2, added:1, duplicates:1, removed:0,
      balance:88, mergedBalance:84, replacedBalance:200 });
    assert.equal((await AccountRepository.get()).balance, 88);
    assert.equal((await BackupService.restoreData(data, false)).success, true);
    assert.equal((await AccountRepository.get()).balance, preview.mergedBalance);
    assert.equal((await BackupService.previewImport({...data,transactions:[]})).removed, 2);
    assert.equal((await BackupService.restoreData(data, true)).success, true);
    assert.equal((await AccountRepository.get()).balance, preview.replacedBalance);
    await assert.rejects(BackupService.previewImport({...data,transactions:[existing,existing]}), /重复/);
  } finally { backupFiles.clear(); ledger.close(); }
});

test('automatic retention preserves manual backups and safety snapshots', async () => {
  const ledger = setup();
  backupFiles.clear();
  try {
    for (const name of ['auto_backup_1.json','auto_backup_2.json','auto_backup_3.json','pre_restore_1.json'])
      backupFiles.set(name, '{}');
    const manual = await BackupService.saveLocalBackup('manual');
    assert.equal(manual.success, true);
    assert.match(manual.uri, /^manual_backup_/);
    assert.equal((await BackupService.autoBackup()).success, true);
    assert.equal([...backupFiles.keys()].filter(name => name.startsWith('auto_backup_')).length, 2);
    assert.ok(backupFiles.has(manual.uri));
    assert.ok(backupFiles.has('pre_restore_1.json'));
  } finally { backupFiles.clear(); ledger.close(); }
});


test('payday forecasts use calendar days and cents, including short months and rollover', () => {
  const { paydayForecast, parseDailyAmount } = require('../src/utils/paydayForecast.ts');
  const plan = { day: 1, dailyCents: 5000, overrides: { '2026-11-29': 8000 } };
  const now = new Date(2026, 10, 28, 13);
  const today = [{ ...tx, amount: 20, date: now.getTime() }, { ...tx, type: 'income', amount: 50, date: now.getTime() }];
  const result = paydayForecast(plan, 100, today, now);
  assert.equal(result.days.length, 3);
  assert.equal(result.remaining, 16000);
  assert.equal(result.projectedBalance, -6000);
  assert.equal(paydayForecast(plan, 40, [{...tx, amount: 99, date: now.getTime()}], now).remaining, 13000);
  assert.equal(paydayForecast(plan, 100, [], new Date(2026,11,1)).remaining, 0);
  assert.equal(paydayForecast(plan, 100, [], new Date(2026,11,2)).payday.getFullYear(), 2027);
  for (const [year, end] of [[2028,29], [2027,28]]) {
    assert.equal(paydayForecast({...plan,day:31}, 0, [], new Date(year,1,20)).payday.getDate(), end);
  }
  assert.equal(parseDailyAmount('0'),0);
  assert.equal(parseDailyAmount('19.90'),1990);
  for (const invalid of ['-1','','0.001','1e3','Infinity']) assert.equal(parseDailyAmount(invalid), null);
});

test('payday plan persists with settings and survives a full backup round trip', async () => {
  const { SettingsRepository } = require('../src/database/repository.ts');
  const c = setup();
  try {
    c.db.exec("INSERT INTO settings (id,theme,createdAt,updatedAt) VALUES ('default','dark',1,1)");
    const plan = {day:15,dailyCents:3200,overrides:{'2027-01-13':0}};
    await SettingsRepository.update({paydayPlan:plan});
    await SettingsRepository.update({theme:'light'});
    assert.deepEqual((await SettingsRepository.get()).paydayPlan,plan);
    const exported = await BackupService.exportData();
    const payload = (await BackupService.importData(exported.uri)).data;
    assert.deepEqual(payload.settings.paydayPlan,plan);
    await SettingsRepository.update({paydayPlan:null});
    assert.equal((await BackupService.restoreData(payload,true)).success,true);
    assert.deepEqual((await SettingsRepository.get()).paydayPlan,plan);
  } finally { backupFiles.clear(); c.close(); }
});
