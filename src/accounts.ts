import {mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {checkProfilePath} from './profile-path';
import {rm} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Poller} from './poller';
import {Connections} from './connections';
import {Providers} from './providers';
import {ProviderError,ProviderId,Reading,providerIds} from './model';
type Profile={removing?:boolean;id:string;label:string;enabled:boolean;visible:boolean;reserve:number;window:string;limits?:unknown};
type Service={readonly bound?:boolean;readonly blocked?:string;readonly cleanupPending?:boolean;readonly cleanupWarning?:string;retryCleanup?():Promise<void>;cancelLogin(id:ProviderId):void|Promise<void>;close():void|Promise<void>}&Pick<Providers,'read'|'login'|'submitCode'|'logout'>&Partial<Pick<Providers,'hello'>>;
type Entry={profile:Profile;kind:ProviderId;service:Service;poller:Poller;connections:Connections;removed:boolean};
const validId=(id:unknown):id is string=>typeof id==='string'&&/^(claude|codex|gemini)-account-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export const accountKind=(id:string)=>id.slice(0,id.indexOf('-')) as ProviderId;
export class Accounts {
  private entries=new Map<string,Entry>();
  private file:string;
  blocked?:string;
  constructor(private root:string,private factory:(directory:string,kind:ProviderId)=>Service,private open:(url:string)=>Promise<void>,private changed:()=>void,private focus:()=>void,private observed?:(id:string,reading:Reading,time:string)=>void){
    this.file=path.join(root,'accounts.json');
    try{checkProfilePath(root);mkdirSync(root,{recursive:true,mode:0o700});}
    catch{this.blocked='登入資料夾無法安全存取，請還原為非連結資料夾後重開';return;}
    let saved:any=[];try{saved=JSON.parse(readFileSync(this.file,'utf8'));}catch{}
    if(Array.isArray(saved))for(const raw of saved.slice(0,20)){
      if(!validId(raw?.id)||typeof raw.label!=='string'||!raw.label.trim()||raw.label.length>24||this.entries.has(raw.id))continue;
      this.attach({id:raw.id,label:raw.label,removing:raw.removing===true,enabled:!raw.removing&&raw.enabled!==false,visible:raw.visible!==false,reserve:typeof raw.reserve==='number'&&Number.isFinite(raw.reserve)&&raw.reserve>=0&&raw.reserve<=100?(raw.reserveDefaultsVersion!==3&&raw.reserve===5?10:raw.reserve):10,window:typeof raw.window==='string'?raw.window.slice(0,160):'',limits:raw.limits});
    }
  }
  private directory(id:string){if(!validId(id))throw new ProviderError('auth','帳號不存在');const dir=path.resolve(this.root,id);if(path.dirname(dir)!==path.resolve(this.root))throw new ProviderError('auth','帳號不存在');return dir;}
  private attach(profile:Profile){
    const dir=this.directory(profile.id);
    const kind=accountKind(profile.id);
    let service:Service;
    try{
      checkProfilePath(dir);mkdirSync(dir,{recursive:true,mode:0o700});
      service=this.factory(dir,kind);
    }catch{
      const blocked='登入資料夾無法安全存取，請還原為非連結資料夾後重開';
      const reject=async()=>{throw new ProviderError('auth',blocked);};
      service={blocked,read:reject,login:reject,logout:reject,cancelLogin(){},close(){},submitCode(){}};
      profile.enabled=false;
    }
    const poller=new Poller(id=>service.read(id),()=>{if(this.entries.has(profile.id)){this.save();this.changed();}},Date.now,(_id,reading,time)=>this.observed?.(profile.id,reading,time));
    if(kind!=='claude')poller.setMinimumInterval(kind,kind==='gemini'?900000:300000,false);
    else if(service instanceof Providers)poller.setMinimumInterval('claude',900000);
    for(const id of providerIds)poller.states[id].enabled=id===kind&&profile.enabled;
    const limits:any=profile.limits;if(service instanceof Providers&&service.readsClaudeWeb!==(limits?.claude?.source==='claude-web-v1'))poller.restoreRateLimits({});else poller.restoreRateLimits(limits);
    let fromWeb=service instanceof Providers&&service.readsClaudeWeb;
    const connections=new Connections(service,poller,this.open,()=>{if(this.entries.has(profile.id))this.changed();},this.focus,()=>{
      if(profile.removing)return;
      // A limit on the Chrome login says nothing about the Claude Code login that replaces it.
      if(fromWeb&&service instanceof Providers&&!service.readsClaudeWeb){fromWeb=false;poller.clearRateLimit(kind);}
      profile.enabled=true;poller.setEnabled(kind,true);this.save();
    });
    this.entries.set(profile.id,{profile,kind,service,poller,connections,removed:false});
  }
  private save(){
    if(this.blocked)return;
    checkProfilePath(this.root);
    const profiles=[...this.entries.values()].map(e=>{const limits:any=e.poller.rateLimits();if(limits.claude&&e.service instanceof Providers&&e.service.readsClaudeWeb)limits.claude.source='claude-web-v1';return{...e.profile,reserveDefaultsVersion:3,limits};});
    writeFileSync(this.file+'.tmp',JSON.stringify(profiles),{mode:0o600});renameSync(this.file+'.tmp',this.file);
  }
  has(id:unknown):id is string{return typeof id==='string'&&this.entries.has(id);}
  private entry(id:unknown){if(!this.has(id))throw new ProviderError('auth','帳號不存在');return this.entries.get(id)!;}
  add(raw:unknown,kind:unknown='claude'){
    if(!providerIds.includes(kind as ProviderId))throw new ProviderError('auth','無法新增帳號');
    if(this.blocked)throw new ProviderError('auth',this.blocked);
    if(typeof raw!=='string'||!raw.trim()||raw.trim().length>24||/[\x00-\x1f]/.test(raw))throw new ProviderError('auth','請輸入 1 至 24 字的帳號名稱');
    if([...this.entries.values()].some(e=>e.profile.label===raw.trim()))throw new ProviderError('auth','帳號名稱已使用，請換個名稱');
    if(this.entries.size>=20)throw new ProviderError('auth','最多可新增 20 個獨立帳號');
    const profile:Profile={id:`${kind}-account-${randomUUID()}`,label:raw.trim(),enabled:true,visible:true,reserve:10,window:''};
    this.attach(profile);this.save();this.changed();return profile.id;
  }
  rename(id:unknown,raw:unknown){
    const e=this.entry(id);
    if(typeof raw!=='string'||!raw.trim()||raw.trim().length>24||/[\x00-\x1f]/.test(raw))throw new ProviderError('auth','請輸入 1 至 24 字的帳號名稱');
    if([...this.entries.values()].some(other=>other!==e&&other.profile.label===raw.trim()))throw new ProviderError('auth','帳號名稱已使用，請換個名稱');
    e.profile.label=raw.trim();this.save();this.changed();
  }
  snapshot(){
    const accounts:any[]=[],providers:Record<string,unknown>={},auth:Record<string,unknown>={},enabled:Record<string,boolean>={},visible:Record<string,boolean>={},reservePercent:Record<string,number>={},paceWindows:Record<string,string>={};
    for(const e of this.entries.values()){
      const p=e.profile;accounts.push({id:p.id,label:p.label,provider:e.kind,...(e.service instanceof Providers?{bound:e.service.claudeBound,web:e.service.readsClaudeWeb,blocked:e.service.claudeBlocked,damagedRecord:e.service.claudeDamagedRecord,cleanupWarning:e.service.claudeCleanupWarning}:{bound:e.service.bound,blocked:e.service.blocked,cleanupWarning:e.service.cleanupWarning}),...(p.removing?{removing:true}:{}),...((e.service instanceof Providers?e.service.claudeCleanupPending:e.service.cleanupPending)?{cleanupPending:true}:{})});providers[p.id]=e.poller.states[e.kind];auth[p.id]=e.connections.states[e.kind];
      enabled[p.id]=p.enabled;visible[p.id]=p.visible;reservePercent[p.id]=p.reserve;paceWindows[p.id]=p.window;
    }
    return {accounts,providers,auth,enabled,visible,reservePercent,paceWindows};
  }
  /** Where Claude Code keeps the login of an added account. */
  claudeHome(id:string){const e=this.entries.get(id);return e?.service instanceof Providers?e.service.claudeHome:undefined;}
  // A sign-in in progress has no login to read yet.
  async tick(manual=false){await Promise.all([...this.entries.values()].filter(e=>!e.connections.states[e.kind]?.pending).map(e=>e.poller.refresh(e.kind,manual)));}
  async hello(id:string,cwd:string){const e=this.entry(id);if(e.kind!=='claude'||!e.profile.enabled||e.connections.states.claude?.pending||!e.service.hello)throw new ProviderError('auth','此帳號暫時無法執行 Hello');await e.service.hello(cwd);}
  async helloWouldRenew(id:string){const e=this.entry(id);return e.service instanceof Providers&&await e.service.helloWouldRenew();}
  // Only Claude Code renews its login, and only when the user asks for a run of it.
  async renewClaude(id:unknown,cwd:string){
    const e=this.entry(id),service=e.service;let failed:unknown;
    if(!(service instanceof Providers))throw new ProviderError('auth','此帳號暫時無法執行 Hello');
    // The login can be renewed although the message itself was refused, such as with no quota left.
    try{await this.hello(e.profile.id,cwd);}catch(error){failed=error;}
    if(e.removed||!e.profile.enabled||e.connections.states.claude?.pending)return;
    if(await service.claudeExpired())throw failed??new ProviderError('auth','登入無法更新，請重新登入');
    if(failed instanceof ProviderError&&failed.code==='missing_cli')throw failed;
    await e.poller.authenticated(e.kind);
  }
  refreshAccount(id:string){if(this.has(id)){const e=this.entry(id);return e.poller.refresh(e.kind,true);};}
  prepareLogin(id:unknown){const e=this.entry(id);if(e.profile.removing)return Promise.resolve();e.poller.identityChanged(e.kind);return this.login(id);}
  login(id:unknown){const e=this.entry(id);if(e.profile.removing)return Promise.resolve();return e.connections.login(e.kind);}
  submit(id:unknown,code:unknown){const e=this.entry(id);e.connections.submitCode(e.kind,code);}
  reopen(id:unknown){const e=this.entry(id);return e.connections.reopen(e.kind);}
  cancel(id:unknown){const e=this.entry(id);if(e.connections.cancelWaiting(e.kind))return;return e.connections.cancelPreparation()?e.connections.cancellation:e.service.cancelLogin(e.kind);}
  retryCleanup(id:unknown){const service=this.entry(id).service;if(service instanceof Providers)return service.retryClaudeCleanup();return service.retryCleanup?.();}
  async logout(id:unknown){const e=this.entry(id);if(e.connections.states[e.kind]?.pending)throw new ProviderError('auth','請先取消或完成目前的登入');return e.connections.finishLogout(async()=>{
      await e.service.logout(e.kind);
      e.profile.enabled=false;e.poller.setEnabled(e.kind,false);await e.poller.signedOut(e.kind);
      if(!e.connections.states[e.kind]?.pending)delete e.connections.states[e.kind];
      this.save();this.changed();
    },e.kind);
  }
  async remove(id:unknown){
    const e=this.entry(id);
    if(e.service.blocked)throw new ProviderError('auth',e.service.blocked);
    if(e.service instanceof Providers&&e.service.claudeBlocked&&!e.service.claudeDamagedRecord)throw new ProviderError('auth',e.service.claudeBlocked);
    e.profile.removing=true;e.profile.enabled=false;this.save();
    const preserveUnknown=e.service instanceof Providers&&!!e.service.claudeCleanupWarning;
    await this.cancel(id);
    if(preserveUnknown&&e.service instanceof Providers&&!e.service.claudeBlocked)await e.service.logout(e.kind);
    e.poller.setEnabled(e.kind,false);await e.poller.signedOut(e.kind);
    if(e.service instanceof Providers)await e.service.stopHello();
    await e.service.close();
    const directory=this.directory(e.profile.id);checkProfilePath(directory);
    if(e.service instanceof Providers)await e.service.forgetClaudeKeychain();
    if(!preserveUnknown)await rm(directory,{recursive:true,force:true,maxRetries:0});
    e.removed=true;this.entries.delete(e.profile.id);this.save();this.changed();
  }
  patch(patch:any){
    for(const [id,e] of this.entries){
      if(typeof patch.visible?.[id]==='boolean')e.profile.visible=patch.visible[id];
      if(!e.profile.removing&&typeof patch.enabled?.[id]==='boolean'){e.profile.enabled=patch.enabled[id];e.poller.setEnabled(e.kind,e.profile.enabled);}
      const reserve=patch.reservePercent?.[id];if(typeof reserve==='number'&&Number.isFinite(reserve)&&reserve>=0&&reserve<=100)e.profile.reserve=reserve;
      if(typeof patch.paceWindows?.[id]==='string'&&patch.paceWindows[id].length<=160)e.profile.window=patch.paceWindows[id];
    }
    this.save();
  }
  close(){const closing=[...this.entries.values()].map(e=>e.service.close());this.save();return Promise.all(closing);}
}
