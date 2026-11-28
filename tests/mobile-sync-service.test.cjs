const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');const ts=require('typescript');
function harness(){
 let now=100000,id=0,listener,mode='ok',pairWrites=0;const timers=new Map(),calls=[];
 const saved={address:'http://192.168.1.2:47831',token:'private-token',serverId:'server',generationId:'generation'};
 let credentials=JSON.stringify(saved);
 const app={currentState:'active',addEventListener:(_,fn)=>{listener=fn;return {remove(){listener=undefined;}};}};
 const meta={changeSeq:2,ackSeq:2,lastSuccessAt:100,lastRevision:1,ledgerId:'ledger',deviceId:'device'};
 class FakeStorage{async readMeta(){return {...meta};}async reconcile(){}async capture(){return null;}async acknowledge(){}async pair(){pairWrites++;}}
 const secure={getItemAsync:async()=>credentials,setItemAsync:async(_,v)=>{if(mode==='secureFail')throw Error('secure store unavailable');credentials=v;},deleteItemAsync:async()=>{credentials=null;}};
 const fetch=async(url,options)=>{
   calls.push({url,options});
   if(mode==='hold')return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}));
   const isPair=url.endsWith('/v1/pair');
   if(mode==='revoke'&&!isPair)return {ok:false,url,json:async()=>({error:{code:'AUTH_REVOKED',message:'设备令牌已撤销，请重新配对'}})};
   if(mode==='pairFail'&&isPair)return {ok:false,url,json:async()=>({error:{code:'INVALID_CODE',message:'配对码无效'}})};
   if(mode==='network')throw Error('offline');
   return {ok:true,url,json:async()=>isPair?{token:'new-token',serverId:'server',generationId:'generation'}:{serverId:'server',ledgerId:'ledger',generationId:'generation',revision:1,payloadHash:'hash',lastSuccessAt:100}};
 };
 const add=(fn,ms,repeat)=>{const n=++id;timers.set(n,{fn,at:now+ms,ms,repeat});return n;};
 const requireLocal=name=>{
   if(name==='react-native')return {AppState:app,Platform:{OS:'android'}};
   if(name==='expo-secure-store')return secure;
   if(name.endsWith('database/native'))return {withNativeWriteTransaction:async fn=>fn({})};
   if(name==='./storage')return {SyncStorage:FakeStorage};
   if(name==='./core')return {normalizeLanAddress:address=>{if(!/^http:\/\/192\.168\./.test(address))throw Error('bad address');return address.replace(/\/$/,'');}};
   return {};
 };
 const code=ts.transpileModule(fs.readFileSync(path.join(__dirname,'../src/services/sync/service.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};const sandbox={exports,require:requireLocal,URL,AbortController,console,fetch,Date:class extends Date{static now(){return now;}},setTimeout:(f,ms)=>add(f,ms,false),setInterval:(f,ms)=>add(f,ms,true),clearTimeout:n=>timers.delete(n),clearInterval:n=>timers.delete(n)};
 vm.runInNewContext(code,sandbox);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const tick=async ms=>{const end=now+ms;while(true){const next=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;const [key,t]=next;now=t.at;if(t.repeat)t.at+=t.ms;else timers.delete(key);t.fn();await flush();}now=end;await flush();};
 return {service:exports.PhoneSyncService,calls,flush,tick,setMode:v=>{mode=v;},state:v=>{app.currentState=v;listener?.(v);},getCredentials:()=>credentials,getPairWrites:()=>pairWrites,timers};
}
test('background pauses requests; foreground resumes; revoked credentials do not poll or retry',async()=>{
 const c=harness();await c.service.start();await c.flush();assert.equal(c.calls.length,1);
 c.state('background');await c.tick(60000);assert.equal(c.calls.length,1);
 c.state('active');await c.flush();assert.equal(c.calls.length,2);
 c.setMode('revoke');await c.service.syncNow();const count=c.calls.length;assert.match(c.service.getState().message,/撤销/);
 await c.tick(180000);assert.equal(c.calls.length,count);
 c.service.stop();
});
test('failed re-pair leaves existing stored credentials and visible pairing intact',async()=>{
 const c=harness();await c.service.start();await c.flush();const old=c.getCredentials();c.setMode('pairFail');
 await assert.rejects(c.service.pair('http://192.168.1.9:47831','000000'),/无效/);
 assert.equal(c.getCredentials(),old);assert.equal(c.service.getState().paired,true);assert.equal(c.service.getState().address,'http://192.168.1.2:47831');c.service.stop();
});
test('disconnect aborts an upload/check and leaves no delayed retries',async()=>{
 const c=harness();await c.service.start();await c.flush();c.setMode('hold');const syncing=c.service.syncNow();await c.flush();
 const count=c.calls.length;await c.service.disconnect();await syncing;
 assert.equal(c.service.getState().paired,false);assert.equal(c.getCredentials(),null);
 await c.tick(180000);assert.equal(c.calls.length,count);assert.equal([...c.timers.values()].some(t=>!t.repeat),false);c.service.stop();
});
test('secure storage failure cannot mutate the local generation or discard pending snapshot',async()=>{
 const c=harness();await c.service.start();await c.flush();const old=c.getCredentials();c.setMode('secureFail');
 await assert.rejects(c.service.pair('http://192.168.1.9:47831','123456'),/secure store/);
 assert.equal(c.getPairWrites(),0);assert.equal(c.getCredentials(),old);assert.equal(c.service.getState().address,'http://192.168.1.2:47831');c.service.stop();
});
test('network failure preserves pairing and follows bounded retry backoff',async()=>{
 const c=harness();await c.service.start();await c.flush();c.setMode('network');await c.service.syncNow();let count=c.calls.length;
 await c.tick(4999);assert.equal(c.calls.length,count);await c.tick(1);assert.equal(c.calls.length,++count);
 await c.tick(14999);assert.equal(c.calls.length,count);await c.tick(1);assert.equal(c.calls.length,++count);
 c.state('background');await c.tick(120000);assert.equal(c.calls.length,count);c.service.stop();
});
test('explicit address change probes the new computer after an authorization block',async()=>{
 const c=harness();await c.service.start();await c.flush();c.setMode('revoke');await c.service.syncNow();const count=c.calls.length;
 c.setMode('ok');await c.service.updateAddress('http://192.168.1.9:47831');
 assert.equal(c.calls.length,count+1);assert.equal(c.calls.at(-1).url,'http://192.168.1.9:47831/v1/sync/status');c.service.stop();
});
