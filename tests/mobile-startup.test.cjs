const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
require.extensions['.ts'] = (m, n) => m._compile(ts.transpileModule(fs.readFileSync(n, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,n);
let failure = new Error('startup read failed');
const read = async () => { if (failure) throw failure; return null; };
const repositories = new Proxy({}, {get:()=>({get:read,getAll:read,getByMonth:read})});
const originalLoad = Module._load;
Module._load = function(name,parent,...args) {
  if (name==='../database/repository') return repositories;
  if (name==='../utils/logger') return {logger:{error(){},info(){}}};
  return originalLoad.call(this,name,parent,...args);
};
const {useAppStore} = require('../src/store/index.ts');
test('startup read error reaches the root screen and a retry can finish', async () => {
  await assert.rejects(useAppStore.getState().initialize(), /startup read failed/);
  assert.equal(useAppStore.getState().isInitialized,false);
  assert.equal(useAppStore.getState().isLoading,false);
  failure=null;
  await useAppStore.getState().initialize();
  assert.equal(useAppStore.getState().isInitialized,true);
  assert.equal(useAppStore.getState().isLoading,false);
});
