const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, name) => module._compile(ts.transpileModule(fs.readFileSync(name, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, name);
const { buildSnapshot, sha256, normalizeLanAddress, receiptMatches } = require('../src/services/sync/core.ts');

const identity = { ledgerId: 'ledger-a', generationId: 'generation-a', deviceId: 'device-a', revision: 7, snapshotId: 'snapshot-a', capturedAt: 12 };
const transaction = { id: 't', amount: 0.29, type: 'expense', categoryId: 'c', categoryName: '餐饮', categoryIcon: '🍜', note: '', tags: '["午餐"]', attachments: '["file:///private.jpg"]', date: 1, createdAt: 1, updatedAt: 2, pinCode: 'secret' };
const category = { id: 'c', name: '餐饮', icon: '🍜', type: 'expense', isVisible: 0, sortOrder: 0, createdAt: 1, updatedAt: 2 };
test('SHA256 standard UTF8 vectors', () => {
  const { createHash } = require('node:crypto');
  for (const input of ['', 'abc', '账本🍜', 'a'.repeat(1000)]) assert.equal(sha256(input), createHash('sha256').update(input).digest('hex'));
});
test('snapshot is a stable sorted whitelist; hidden categories and attachment count survive', () => {
  const snapshot = buildSnapshot(identity, [transaction], [category], []);
  assert.equal(snapshot.transactions[0].amountMinor, 29);
  assert.equal(snapshot.categories[0].isVisible, false);
  assert.equal(snapshot.transactions[0].attachmentCount, 1);
  assert.equal(JSON.stringify(snapshot).includes('private.jpg'), false);
  assert.equal(JSON.stringify(snapshot).includes('secret'), false);
  const { createHash } = require('node:crypto');
  const { stableStringify } = require('../shared/sync/protocol.ts');
  const { payloadHash, ...unsigned } = snapshot;
  assert.equal(payloadHash, createHash('sha256').update(stableStringify(unsigned)).digest('hex'));
  assert.equal(buildSnapshot(identity, [transaction, {...transaction, id:'a'}], [category], []).transactions[0].id, 'a');
});
test('invalid money and malformed arrays abort entire capture', () => {
  for (const amount of [NaN, Infinity, -1, 1.001, 1000000000]) assert.throws(() => buildSnapshot(identity, [{...transaction, amount}], [], []), /t/);
  assert.throws(() => buildSnapshot(identity, [{...transaction, tags: '{}'}], [], []));
});
test('receipt checks every identity, version, hash and count before acknowledgement', () => {
  const s = buildSnapshot(identity, [transaction], [category], []);
  const receipt = {...identity, payloadHash: s.payloadHash, counts: s.counts, receivedAt: 13};
  assert.equal(receiptMatches(s, receipt), true);
  for (const key of ['ledgerId','generationId','revision','snapshotId','payloadHash']) assert.equal(receiptMatches(s, {...receipt,[key]: 'wrong'}), false);
  assert.equal(receiptMatches(s, {...receipt,counts:{...s.counts,transactions:0}}), false);
});
test('only literal private IPv4 HTTP endpoints accepted', () => {
  assert.equal(normalizeLanAddress('http://192.168.1.20:47831/'), 'http://192.168.1.20:47831');
  for (const address of ['http://example.com:47831','http://127.0.0.1:47831','http://8.8.8.8','http://192.168.1.1.evil.com','http://192.168.1.1/a','https://192.168.1.1','http://user:pass@192.168.1.1','http://2130706433','http://0xc0a80101','http://192.168.001.1']) assert.throws(() => normalizeLanAddress(address));
});

test('legacy calibrated balances round to cents without blocking the new snapshot or mutating source',()=>{
 const {buildSnapshot}=require('../src/services/sync/core.ts');
 const identity={ledgerId:'a',generationId:'g',deviceId:'d',revision:1,snapshotId:'s',capturedAt:1};
 const account={id:'default',name:'账本',balance:100.001,updatedAt:1};
 assert.equal(buildSnapshot(identity,[],[],[],account,2).account.balanceMinor,10000);assert.equal(account.balance,100.001);
 account.balance=1500000000;assert.equal(buildSnapshot(identity,[],[],[],account,2).account.balanceMinor,150000000000);
});
