import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { withNativeWriteTransaction } from '../../database/native';
import { SyncStatus } from '../../../shared/sync/protocol';
import { normalizeLanAddress } from './core';
import { SyncStorage } from './storage';

const PAIR_KEY = 'xiaolin.lan.pair.v1';
interface Pairing {address: string; token: string; serverId: string; generationId: string}
export interface PhoneSyncView {
  paired: boolean; address: string; busy: boolean; message: string;
  lastSuccessAt: number | null; revision: number; pending: boolean;
}
let view: PhoneSyncView = {paired:false,address:'',busy:false,message:'尚未连接电脑',lastSuccessAt:null,revision:0,pending:false};
const listeners = new Set<(state: PhoneSyncView) => void>();
const publish = (updates: Partial<PhoneSyncView>) => { view={...view,...updates}; listeners.forEach(fn=>fn(view)); };
const storage = new SyncStorage(work => withNativeWriteTransaction(work));
let pairing: Pairing | null = null;
let active = false;
let started = false;
let poll: ReturnType<typeof setInterval> | undefined;
let debounce: ReturnType<typeof setTimeout> | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
let operation: Promise<void> | null = null;
let observedSeq = -1;
let lastProbe = 0;
let controller: AbortController | null = null;
let removeAppListener: (()=>void) | undefined;
let authorizationBlocked = false;
let disconnecting = false;

class SyncRequestError extends Error { constructor(message: string, public code: string) {super(message);} }
async function request(address: string, path: string, body?: string, token?: string, method = 'GET'): Promise<any> {
  const base = normalizeLanAddress(address);
  const abort = new AbortController(); controller=abort;
  const timeout = setTimeout(()=>abort.abort(),30000);
  try {
    const response=await fetch(base+path,{method,body,signal:abort.signal,redirect:'error',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})}});
    if (response.url && new URL(response.url).origin !== new URL(base).origin) throw new Error('电脑返回了非局域网目标，连接已停止');
    const data = await response.json();
    if (!response.ok) throw new SyncRequestError(data?.error?.message ?? `电脑响应失败（${response.status}）`,data?.error?.code ?? 'NETWORK');
    return data;
  } catch (e) {
    if (e instanceof SyncRequestError) throw e;
    throw new Error(e instanceof Error && e.message.includes('非局域网') ? e.message : '无法连接电脑，请检查电脑服务、Wi-Fi 和连接地址');
  } finally {clearTimeout(timeout);if(controller===abort)controller=null;}
}
const cancelTimers = () => {if(debounce)clearTimeout(debounce);if(retry)clearTimeout(retry);debounce=undefined;retry=undefined;};

async function pump(): Promise<void> {
  if (!active || !pairing || operation || authorizationBlocked || disconnecting) return;
  const currentPairing=pairing;
  operation=(async()=>{
    publish({busy:true,message:'正在检查电脑镜像…'});
    try {
      const status = await request(currentPairing.address,'/v1/sync/status',undefined,currentPairing.token) as SyncStatus;
      const version=status.supportedProtocolVersions?.includes(2)?2:1;
      await storage.reconcile(status,version);
      lastProbe=Date.now();
      do {
        const pending=await storage.capture(version);
        if (!pending || !active) break;
        if(version===1&&JSON.parse(pending.payloadJson).protocolVersion===2)throw new SyncRequestError('待发快照包含余额，请先更新电脑版后再同步','VERSION_UNSUPPORTED');
        publish({message:'正在同步手机账本…',pending:true});
        const receipt=await request(currentPairing.address,`/v1/snapshots/${encodeURIComponent(pending.snapshotId)}`,pending.payloadJson,currentPairing.token,'PUT');
        await storage.acknowledge(pending,receipt,version);
      } while(active && pairing===currentPairing);
      const meta=await storage.readMeta();
      observedSeq=meta.changeSeq;
      failures=0;
      publish({message:meta.changeSeq>meta.ackSeq?'变更已保留，等待下次同步':version===2?'电脑镜像及余额已更新':'账单已同步；余额显示需要更新电脑版',lastSuccessAt:meta.lastSuccessAt,revision:meta.lastRevision,pending:meta.changeSeq>meta.ackSeq});
    } catch(error) {
      const message=error instanceof Error?error.message:'同步失败，待发快照已保留';
      authorizationBlocked = error instanceof SyncRequestError && ['AUTH_REVOKED','UNPAIRED','GENERATION_MISMATCH'].includes(error.code) || message.includes('身份已变化');
      publish({message});
      if (active && !authorizationBlocked && !disconnecting && pairing===currentPairing) {
        const delay=[5000,15000,30000,60000][Math.min(failures++,3)];
        retry=setTimeout(()=>{retry=undefined;void pump();},delay);
      }
    } finally {publish({busy:false});operation=null;}
  })();
  await operation;
}

async function observe(): Promise<void> {
  if (!active || !pairing || operation || retry || authorizationBlocked || disconnecting) return;
  try {
    const meta=await storage.readMeta();
    const changed=observedSeq!==meta.changeSeq;
    publish({pending:meta.changeSeq>meta.ackSeq,lastSuccessAt:meta.lastSuccessAt,revision:meta.lastRevision});
    if (changed && meta.changeSeq>meta.ackSeq) {
      observedSeq=meta.changeSeq;
      if(debounce)clearTimeout(debounce);
      debounce=setTimeout(()=>{debounce=undefined;void pump();},2000);
    } else if(!debounce && Date.now()-lastProbe>=30000) {lastProbe=Date.now();void pump();}
  } catch(error) {publish({message:error instanceof Error?error.message:'账本初始化失败'});}
}

export const PhoneSyncService = {
  getState: () => view,
  subscribe(fn: (state: PhoneSyncView)=>void) {listeners.add(fn);return ()=>{listeners.delete(fn);};},
  async start(): Promise<void> {
    if(Platform.OS==='web'||started)return;
    started=true;
    try {
      const saved=await SecureStore.getItemAsync(PAIR_KEY);
      if(saved) {
        const parsed=JSON.parse(saved) as Pairing;
        normalizeLanAddress(parsed.address);
        if(!parsed.token||!parsed.serverId||!parsed.generationId)throw new Error('连接资料无效，请重新配对');
        pairing=parsed;publish({paired:true,address:parsed.address,message:'等待检查电脑镜像'});
      }
      active=AppState.currentState==='active';
      const subscription=AppState.addEventListener('change',state=>{
        active=state==='active';cancelTimers();
        if(active){lastProbe=0;failures=0;void pump();}else controller?.abort();
      });
      removeAppListener=()=>subscription.remove();
      poll=setInterval(()=>{void observe();},1000);
      if(active)void pump();
    } catch(error) {started=false;publish({message:error instanceof Error?error.message:'无法读取安全连接资料，请重新配对'});}
  },
  stop() {active=false;started=false;cancelTimers();if(poll)clearInterval(poll);removeAppListener?.();controller?.abort();},
  async pair(address: string, code: string): Promise<void> {
    if(Platform.OS==='web')throw new Error('请在 Android 手机上配对，浏览器本地账本不参与同步');
    if(operation)throw new Error('正在同步，请完成后再修改连接');
    const normalized=normalizeLanAddress(address);
    if(!/^\d{6}$/.test(code.trim()))throw new Error('请输入电脑显示的 6 位配对码');
    cancelTimers();
    operation=(async()=>{
      publish({busy:true,message:'正在配对…'});
      const meta=await storage.readMeta();
      const result=await request(normalized,'/v1/pair',JSON.stringify({code:code.trim(),ledgerId:meta.ledgerId,deviceId:meta.deviceId}),undefined,'POST');
      if(typeof result.token!=='string'||!result.token||typeof result.serverId!=='string'||!result.serverId||typeof result.generationId!=='string'||!result.generationId)throw new Error('电脑配对响应无效');
      const next={address:normalized,token:result.token,serverId:result.serverId,generationId:result.generationId};
      await SecureStore.setItemAsync(PAIR_KEY,JSON.stringify(next));
      try {await storage.pair(result.serverId,result.generationId);} catch(error) {
        if(pairing)await SecureStore.setItemAsync(PAIR_KEY,JSON.stringify(pairing));
        else await SecureStore.deleteItemAsync(PAIR_KEY);
        throw error;
      }
      pairing=next;failures=0;lastProbe=0;observedSeq=-1;authorizationBlocked=false;
      publish({paired:true,address:normalized,message:'配对成功，正在准备同步'});
    })();
    try{await operation;}catch(error){publish({message:error instanceof Error?error.message:'配对失败'});throw error;}finally{operation=null;publish({busy:false});}
    if(!started)await this.start();
    await this.syncNow();
  },
  async syncNow(): Promise<void> {
    cancelTimers();failures=0;
    if(!pairing){publish({message:'请先配对电脑'});return;}
    if(Platform.OS!=='web')active=AppState.currentState==='active';
    if(operation){await operation;return;}
    await pump();
  },
  async updateAddress(address: string): Promise<void> {
    if(operation)throw new Error('正在同步，请稍后再修改地址');
    if(!pairing)throw new Error('请先配对电脑');
    const next={...pairing,address:normalizeLanAddress(address)};
    await SecureStore.setItemAsync(PAIR_KEY,JSON.stringify(next));pairing=next;authorizationBlocked=false;lastProbe=0;publish({address:next.address});
    await this.syncNow();
  },
  async disconnect(): Promise<void> {
    disconnecting=true;cancelTimers();controller?.abort();
    try {
      if(operation)await operation.catch(()=>undefined);
      cancelTimers();
      await SecureStore.deleteItemAsync(PAIR_KEY);pairing=null;authorizationBlocked=false;
      publish({paired:false,address:'',busy:false,message:'已停止向电脑同步，电脑现有镜像仍保留'});
    } finally {disconnecting=false;}
  },
};
