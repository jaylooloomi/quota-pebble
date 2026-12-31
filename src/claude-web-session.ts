import {checkProfilePath} from './profile-path';
import {BrowserWindow,dialog,session,safeStorage,Session} from 'electron';
import {lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,unlinkSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {ClaudeWebQuota} from './claude-web-quota';
import {ProviderError,Reading} from './model';
import {sessionTransfer} from './web-session-transfer';
import {ClaudeChromeLogin,deleteChromeProfile} from './claude-chrome-login';

type Binding={version:1;partition:string;org:string;userAgent?:string;chromeDirectory?:string;identity?:string};
const uuid=/^[a-f0-9-]{36}$/;
const loginHosts=new Set(['claude.ai','accounts.google.com','appleid.apple.com','auth.anthropic.com','platform.claude.com']);
export const allowedClaudeLoginUrl=(url:string)=>{try{const u=new URL(url);return u.protocol==='https:'&&loginHosts.has(u.hostname)&&!u.username&&!u.password;}catch{return false;}};
// A redirected profile may be inspected for a prior sign-out, never opened
// for login or deletion. Only confirmed absence permits local CLI fallback.
function redirectedLoginChoice(file:string):'signed-out'|'absent'|'unknown'{
  try{
    let parent=path.dirname(file);
    while(!lstatSync(parent,{throwIfNoEntry:false})){
      const next=path.dirname(parent);
      if(next===parent)return 'unknown';
      parent=next;
    }
    const resolved=path.join(realpathSync.native(parent),path.relative(parent,file));
    const marker=lstatSync(resolved,{throwIfNoEntry:false});
    if(!marker)return 'absent';
    if(!marker.isFile()||marker.size>128)return 'unknown';
    return readFileSync(resolved,'utf8').trim()==='null'?'signed-out':'unknown';
  }catch{return 'unknown';}
}
export class ClaudeWebSession {
  private binding?:Binding;
  private active?:{partition:string;session:Session;source:ClaudeWebQuota;chrome?:ClaudeChromeLogin};
  private pending?:{partition:string;session:Session;source:ClaudeWebQuota;window?:BrowserWindow;chrome?:ClaudeChromeLogin;userAgent?:string;chromeDirectory?:string};
  private file:string;
  private starting?:ClaudeChromeLogin;
  private closed=false;
  /** True after a sign-out, until the next sign-in. */
  signedOut=false;
  loginChoiceUnknown=false;
  constructor(private root:string,private text:(value:string)=>string=value=>value,private useChrome=true){
    this.file=path.join(root,'web-quota.json');
    try{checkProfilePath(root);mkdirSync(root,{recursive:true,mode:0o700});}
    catch{
      const choice=redirectedLoginChoice(this.file);
      this.signedOut=choice==='signed-out';
      this.loginChoiceUnknown=choice==='unknown';
      this.blocked='登入資料夾無法安全存取，請還原為非連結資料夾後重開';return;
    }
    let record='web-quota.json';
    try{
      const marker=lstatSync(this.file,{throwIfNoEntry:false});
      if(marker){
        if(!marker.isFile())throw Error();
        const b=JSON.parse(readFileSync(this.file,'utf8'));
        this.signedOut=b===null;
        if(b!==null){
          if(b.version!==1||!this.valid(b.partition,b.chromeDirectory??null)||!uuid.test(b.org))throw Error();
          this.binding=b;
        }
      }
      record='web-quota.json.cleanup';
      if(existsSync(this.file+'.cleanup')){
        const rows=JSON.parse(readFileSync(this.file+'.cleanup','utf8'));
        if(!Array.isArray(rows))throw Error();
        for(const row of rows){
          if(!Array.isArray(row)||row.length!==2||!this.valid(row[0],row[1]))throw Error();
          const [partition,dir]=row;
          if(partition===this.binding?.partition&&dir===(this.binding?.chromeDirectory??null))continue;
          // v1.34.0 wrote pairs without ownership markers. Keep them inert
          // across queue rewrites, including records copied from another card.
          if(!this.owned(partition,dir)){this.unverified.push([partition,dir]);continue;}
          this.retired.set(partition,dir??undefined);
        }
      }
    }catch{this.loginChoiceUnknown=record==='web-quota.json';this.damagedRecord=true;this.blocked=record==='web-quota.json'?'web-quota.json 損壞，請還原備份後重開':'web-quota.json.cleanup 損壞，請還原備份後重開';}
  }
  blocked?:string;
  private unverified:[string,string|null][]=[];
  get cleanupWarning(){return this.unverified.length?'部分舊登入資料無法確認歸屬，已保留':undefined;}
  damagedRecord=false;
  private guard(){
    if(this.blocked)throw new ProviderError('auth',this.blocked);
    checkProfilePath(this.root);
  }
  private valid(partition:unknown,dir:unknown){
    return typeof partition==='string'&&/^persist:pebble-claude-web-[a-f0-9-]{36}$/.test(partition)&&
      (dir===null||typeof dir==='string'&&uuid.test(dir));
  }
  private marker(partition:string){return this.file+'.owner-'+partition.slice(-36);}
  private owned(partition:string,dir?:string|null){
    try{return readFileSync(this.marker(partition),'utf8')===JSON.stringify([path.resolve(this.root),partition,dir??null]);}catch{return false;}
  }
  retryCleanup(){this.guard();return this.track(this.clean());}
  private context(partition:string){
    const sess=session.fromPartition(partition,{cache:false});
    sess.setPermissionRequestHandler((_web,_permission,callback)=>callback(false));
    const source=new ClaudeWebQuota(sess.fetch.bind(sess) as typeof fetch);
    sess.cookies.on('changed',(_event,cookie)=>{if(['sessionKey','lastActiveOrg'].includes(cookie.name))source.invalidate();});
    return{partition,session:sess,source};
  }
  private save(binding:Binding){checkProfilePath(this.root);writeFileSync(this.file+'.tmp',JSON.stringify(binding),{mode:0o600});renameSync(this.file+'.tmp',this.file);this.binding=binding;this.signedOut=false;}
  // Imports only an encrypted transfer from Pebble's own explicit validation window.
  // It never reads another application's cookie database.
  async importValidation(file:string){
    if(this.blocked||this.binding||this.signedOut)return 'already-bound';if(!existsSync(file))return 'missing-transfer';
    const bytes=readFileSync(file);if(bytes.length>256*1024)return 'invalid-transfer';
    let transfer:any;try{transfer=JSON.parse(bytes.subarray(0,6).toString()==='DPAPI1'?(await sessionTransfer('unprotect',bytes.subarray(6))).toString('utf8'):safeStorage.decryptString(bytes));}catch{return 'decrypt-failed';}
    const cookies=Array.isArray(transfer)?transfer:transfer?.cookies;
    if(!Array.isArray(cookies)||cookies.length>100)return 'invalid-transfer';
    const org=typeof transfer?.org==='string'?transfer.org:cookies.find(c=>c.name==='lastActiveOrg')?.value;
    if(typeof org!=='string'||!uuid.test(org)||!cookies.some(c=>c.name==='sessionKey'&&typeof c.value==='string'&&c.value))return 'invalid-transfer';
    const context=this.context('persist:pebble-claude-web-'+randomUUID());
    for(const c of cookies){if(typeof c.name!=='string'||typeof c.value!=='string'||!['claude.ai','.claude.ai'].includes(c.domain))continue;
      await context.session.cookies.set({url:'https://claude.ai',name:c.name,value:c.value,domain:c.domain,path:typeof c.path==='string'?c.path:'/',secure:true,httpOnly:!!c.httpOnly,...(typeof c.expirationDate==='number'?{expirationDate:c.expirationDate}:{}),...(typeof c.sameSite==='string'?{sameSite:c.sameSite}:{})});
    }
    await context.session.cookies.flushStore();
    this.active=context;this.save({version:1,partition:context.partition,org});return 'imported';
  }
  get cleanupPending(){return [...this.retired.keys()].some(key=>key!==this.pending?.partition&&key!==this.binding?.partition);}
  get account(){return this.binding&&{org:this.binding.org,identity:this.binding.identity};}
  async read():Promise<Reading>{
    this.guard();
    if(this.closed)throw new ProviderError('network','Pebble 正在結束');
    if(!this.binding)throw new ProviderError('auth','請在獨立的 Claude 登入視窗登入');
    // Chrome may have ended by itself. Start it again instead of failing from then on.
    if(this.active?.chrome&&!this.active.chrome.alive){await this.active.chrome.close(false);this.active=undefined;}
    if(!this.active){const context=this.context(this.binding.partition);if(this.binding.chromeDirectory){const binding=this.binding,chrome=this.starting=new ClaudeChromeLogin(path.join(this.root,this.binding.chromeDirectory,'chrome-login'),true);try{await chrome.start();if(this.closed||this.binding!==binding)throw new ProviderError('network','Claude 帳號剛切換，稍後會自動重試');}catch(error){await chrome.close(false);throw error;}finally{this.starting=undefined;}this.active={...context,chrome,source:new ClaudeWebQuota(chrome.fetch.bind(chrome) as typeof fetch)};}else this.active=context;}
    if(this.binding.userAgent)this.active.session.setUserAgent(this.binding.userAgent);
    const binding=this.binding,reading=await this.active.source.read(binding.org);
    if(this.binding!==binding||!reading.identityKey||(binding.identity&&binding.identity!==reading.identityKey))
      throw new ProviderError('auth','Claude 帳號已變更，請重新登入');
    if(!binding.identity)this.save({...binding,identity:reading.identityKey});
    return reading;
  }
  private preparation=0;
  private signingOut?:Promise<void>;
  async prepare(){
    const request=++this.preparation;
    if(this.signingOut)await this.signingOut.catch(()=>{});
    if(request!==this.preparation||this.closed)return;
    this.guard();
    if(this.pending){this.reopen();return;}
    if(this.retired.size){
      try{await this.retryCleanup();}
      catch{throw new ProviderError('network','舊登入資料清理失敗，請解除鎖定後重試');}
    }
    if(request!==this.preparation||this.closed||this.pending)return;
    const partition='persist:pebble-claude-web-'+randomUUID(),chromeDirectory=this.useChrome?randomUUID():undefined;
    this.queue({partition,chromeDirectory});
    const context=this.context(partition);
    if(chromeDirectory){
      const chrome=new ClaudeChromeLogin(path.join(this.root,chromeDirectory,'chrome-login'));this.pending={...context,chrome,chromeDirectory};
      try{await chrome.start();}catch(error){if(this.pending?.chrome===chrome)await this.cancel();throw error;}return;
    }
    const win=new BrowserWindow({width:1000,height:760,title:this.text('Claude 網頁登入'),autoHideMenuBar:true,webPreferences:{partition:context.partition,sandbox:true,nodeIntegration:false,contextIsolation:true}});
    const protect=(window:BrowserWindow)=>{
      window.webContents.setWindowOpenHandler(({url})=>allowedClaudeLoginUrl(url)?{action:'allow',overrideBrowserWindowOptions:{webPreferences:{partition:context.partition,sandbox:true,nodeIntegration:false,contextIsolation:true}}}:{action:'deny'});
      window.webContents.on('will-navigate',(event,url)=>{if(!allowedClaudeLoginUrl(url))event.preventDefault();});
      window.webContents.on('will-attach-webview',event=>event.preventDefault());
      window.webContents.on('did-create-window',child=>protect(child));
    };protect(win);this.pending={...context,window:win};
    await win.loadURL('https://claude.ai/new');
  }
  waitForChromeLogin(){
    const current=this.pending;
    return current?.chrome?.waitForLogin().catch(async error=>{
      if(this.pending===current)await this.cancel();
      throw error;
    });
  }
  async login(){
    const current=this.pending;
    try{await this.acceptLogin();}
    catch(error){if(current&&this.pending===current)await this.cancel();throw error;}
  }
  private async acceptLogin(){
    const pending=this.pending;
    if(!pending)throw new ProviderError('auth','請先開啟 Claude 網頁登入視窗');
    let chromeOrg:string|undefined;
    if(pending.chrome){const captured=await pending.chrome.capture();
      if(!captured.cookies.some((c:any)=>c.name==='sessionKey'))throw new ProviderError('auth','請先在 Chrome 完成 Claude 登入');
      chromeOrg=captured.cookies.find((c:any)=>c.name==='lastActiveOrg')?.value;
      pending.source=new ClaudeWebQuota(pending.chrome.fetch.bind(pending.chrome) as typeof fetch);
    }
    const orgs=await pending.source.organizations();if(!orgs.length)throw new ProviderError('auth','此 Claude 帳號未提供可用組織');
    const choices=orgs.slice(0,20);
    const active=chromeOrg??(await pending.session.cookies.get({url:'https://claude.ai',name:'lastActiveOrg'}))[0]?.value;
    let index=choices.findIndex(org=>org.id===active);if(choices.length===1)index=0;
    // Honor the organization selected in Chrome; ask only when it is ambiguous.
    const options={type:'question' as const,message:this.text('選擇要監控的 Claude 組織'),buttons:[...choices.map(o=>o.name),this.text('取消')],defaultId:index>=0?index:0,cancelId:choices.length,noLink:true};
    const selected=choices.length===1||index>=0?{response:index>=0?index:0}:await (!pending.window||pending.window.isDestroyed()?dialog.showMessageBox(options):dialog.showMessageBox(pending.window,options));
    if(selected.response>=choices.length)throw new ProviderError('auth','已取消組織選擇');
    const org=choices[selected.response]!.id;
    const {identityKey:identity}=await pending.source.read(org);await pending.session.cookies.flushStore();
    if(!identity||this.pending!==pending||this.closed)throw new ProviderError('auth','已取消組織選擇');
    const previous=this.active,old=this.binding;
    if(old)this.queue(old);
    this.save({version:1,partition:pending.partition,org,identity,...(pending.chromeDirectory?{chromeDirectory:pending.chromeDirectory}:{})});this.active=pending;this.pending=undefined;
    this.retired.delete(pending.partition);
    if(pending.window&&!pending.window.isDestroyed())pending.window.close();
    // The new binding is committed. Retiring the previous one must not undo sign-in.
    try{this.persistQueue();}catch{/* On restart the active partition is excluded. */}
    const retire=async()=>{await previous?.chrome?.close(true);await this.clean();};
    if(old)void this.track(retire());

  }
  reopen(){if(this.pending?.chrome)void this.pending.chrome.focus();if(this.pending?.window&&!this.pending.window.isDestroyed()){this.pending.window.show();this.pending.window.focus();}}
  private retired=new Map<string,string|undefined>();
  private persistQueue(){
    checkProfilePath(this.root);
    const file=this.file+'.cleanup';
    writeFileSync(file+'.tmp',JSON.stringify([...this.unverified,...this.retired]),{mode:0o600});
    renameSync(file+'.tmp',file);
  }
  private queue(item:{partition:string;chromeDirectory?:string}){
    this.guard();
    if(!this.valid(item.partition,item.chromeDirectory??null))throw Error('Invalid login directory');
    const marker=this.marker(item.partition);
    if(!existsSync(marker))writeFileSync(marker,JSON.stringify([path.resolve(this.root),item.partition,item.chromeDirectory??null]),{mode:0o600,flag:'wx'});
    if(!this.owned(item.partition,item.chromeDirectory))throw Error('Login owner mismatch');
    this.retired.set(item.partition,item.chromeDirectory);this.persistQueue();
  }
  private cleaning=Promise.resolve();
  private clean(){
    const work=this.cleaning.then(async()=>{
      for(const [partition,dir] of this.retired){
        this.guard();
        if(partition===this.pending?.partition||partition===this.binding?.partition||dir&&dir===this.binding?.chromeDirectory)continue;
        if(!this.owned(partition,dir)){
          this.unverified.push([partition,dir??null]);
          this.retired.delete(partition);
          continue;
        }
        if(dir)await deleteChromeProfile(path.join(this.root,dir,'chrome-login'));
        await session.fromPartition(partition).clearStorageData();
        this.retired.delete(partition);
        try{this.persistQueue();}catch(error){this.retired.set(partition,dir);throw error;}
        try{unlinkSync(this.marker(partition));}catch{/* No login data in the marker. */}
      }
    });
    this.cleaning=work.catch(()=>{});return work;
  }
  cancel(){
    ++this.preparation;
    const pending=this.pending;if(!pending)return;
    this.pending=undefined;
    if(!this.retired.has(pending.partition))this.queue(pending);
    if(pending.window&&!pending.window.isDestroyed())pending.window.close();
    return this.track((async()=>{await pending.chrome?.close(true);await this.clean();})());
  }
  logout(){
    if(!this.signingOut)this.signingOut=this.track(this.signOut().finally(()=>{this.signingOut=undefined;}));
    return this.signingOut;
  }
  private async signOut(){
    this.guard();await this.cancel();const binding=this.binding,active=this.active;
    if(binding)this.queue(binding);
    this.binding=undefined;this.active=undefined;
    try{
      await Promise.all([this.starting?.close(false),active?.chrome?.close(true)]);
      await this.clean();
      checkProfilePath(this.root);
      writeFileSync(this.file+'.tmp','null',{mode:0o600});renameSync(this.file+'.tmp',this.file);this.signedOut=true;
    }catch(error){this.binding=binding;throw error;}
  }
  // Quitting waits for every Chrome that is being closed.
  private closing=new Set<Promise<unknown>>();
  private track<T>(work:Promise<T>){const done=work.catch(()=>{}).finally(()=>this.closing.delete(done));this.closing.add(done);return work;}
  async close(){this.closed=true;await this.cancel()?.catch(()=>{});await Promise.all([...this.closing,this.starting?.close(false),this.active?.chrome?.close(false)]);}
}
