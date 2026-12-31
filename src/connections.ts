import { ProviderError, ProviderId } from './model';
import { Poller } from './poller';
import { LoginProgress } from './claude-login';
export interface ConnectionState {
  pending: boolean; phase: 'web_login' | 'authorizing' | 'connecting' | 'code' | 'verifying' | 'syncing' | 'cooldown' | 'waiting' | 'ready' | 'error'; message: string;
  codeRequired?: boolean; canReopen?: boolean; automatic?:boolean;
}
export class Connections {
  states: Partial<Record<ProviderId, ConnectionState>> = {};
  private urls = new Map<ProviderId, string>();
  constructor(private service: { usesClaudeWeb?:boolean;prepareClaudeWeb?():Promise<boolean>;reopenClaudeWeb?():void;waitClaudeWeb?():Promise<void>|undefined;cancelLogin?(id:ProviderId):void|Promise<void>;login(id: ProviderId, open: (url: string) => Promise<void>, progress: (value: LoginProgress) => void): Promise<void>; submitCode(id: ProviderId, code: unknown): void },
    private poller: Poller, private open: (url: string) => Promise<void>, private changed: () => void, private focus: () => void, private connected?:()=>void) {}
  private logoutJobs=new Map<ProviderId,Promise<void>>();
  finishLogout(work:()=>Promise<void>,id:ProviderId='claude'){
    let job=this.logoutJobs.get(id);
    if(!job){
      job=work().finally(()=>this.logoutJobs.delete(id));
      this.logoutJobs.set(id,job);
    }
    return job;
  }
  async prepareClaude(){
    if(this.states.claude?.pending){this.service.reopenClaudeWeb?.();return;}
    this.states.claude={pending:true,phase:'web_login',canReopen:true,automatic:!!this.service.usesClaudeWeb,message:this.service.usesClaudeWeb?'請在 Chrome 登入 Claude；完成後會自動關閉專用視窗並同步配額。若未自動關閉，可手動關窗。':'先在 Claude 網頁登入要監控的帳號，再按「已登入正確帳號，繼續授權」。'};const preparation=this.states.claude;this.changed();
    try{if(this.service.usesClaudeWeb){
      const logout=this.logoutJobs.get('claude');
      if(logout)await logout.catch(()=>{});
      if(this.cancellation)await this.cancellation;
      if(this.states.claude!==preparation)return;
      await this.service.prepareClaudeWeb?.();
      if(this.states.claude!==preparation)return;
      void this.service.waitClaudeWeb?.()?.then(()=>{if(this.states.claude===preparation&&preparation?.phase==='web_login')return this.continueClaude();}).catch(error=>{if(this.states.claude!==preparation||preparation?.phase!=='web_login')return;this.states.claude={pending:false,phase:'error',message:error instanceof ProviderError?error.message:'Chrome 登入未完成，請重試'};this.changed();});return;}this.urls.set('claude','https://claude.ai/new');await this.open('https://claude.ai/new');}catch(error){
      if(this.states.claude!==preparation)return;
      try{await this.service.cancelLogin?.('claude');}catch{error=new ProviderError('network','清理未完成，請稍後重試');}
      if(this.states.claude!==preparation)return;
      this.states.claude={pending:false,phase:'error',message:error instanceof ProviderError?error.message:'Chrome 登入未完成，請重試'};this.changed();}}
  continueClaude(){if(this.states.claude?.phase!=='web_login')return;this.states.claude.pending=false;return this.login('claude');}
  cancellation?:Promise<void>;
  cancelWaiting(id:ProviderId){
    if(this.states[id]?.phase!=='waiting')return false;
    delete this.states[id];this.changed();return true;
  }
  cancelPreparation(){
    if(this.states.claude?.phase!=='web_login')return false;
    if(this.service.usesClaudeWeb){
      this.cancellation=(async()=>this.service.cancelLogin?.('claude'))().catch(()=>{
        if(this.states.claude)return;
        this.states.claude={pending:false,phase:'error',message:'清理未完成，請稍後重試'};
      }).finally(()=>this.changed());
    }
    delete this.states.claude;this.urls.delete('claude');this.changed();return true;
  }
  async login(id: ProviderId) {
    if (this.states[id]?.pending) return;
    const logout=this.logoutJobs.get(id);
    if(logout){
      const waiting:ConnectionState={pending:true,phase:'waiting',message:'正在等待登出完成'};
      this.states[id]=waiting;this.changed();
      await logout.catch(()=>{});
      if(this.states[id]!==waiting)return;
    }
    this.states[id] = { pending: true, phase: 'authorizing', message: '等待瀏覽器授權，完成後會自動同步配額…' };
    this.changed();
    const progress = (info: LoginProgress) => {
      const s = this.states[id]; if (!s?.pending) return;
      if (info.connecting) s.phase = 'connecting';
      if (info.message) s.message = info.message;
      if (info.browserUrl) { this.urls.set(id, info.browserUrl); s.canReopen = true; }
      if (info.codeRequired) { s.codeRequired = true; s.phase = 'code'; s.message = info.message ?? '瀏覽器授權後，將頁面提供的授權碼貼在下方，App 會自動完成連接與同步。'; }
      this.changed();
    };
    try {
      await this.service.login(id, async url => { progress({ browserUrl: url }); await this.open(url); }, progress);
      this.connected?.();
      this.states[id] = { pending: true, phase: 'syncing', message: '授權完成，正在自動同步配額…' };
      this.changed(); this.focus();
      await this.poller.authenticated(id);
      const s = this.poller.states[id];
      this.states[id] = s.status === 'ready'
        ? { pending: false, phase: 'ready', message: '已連接，配額已自動同步' }
        : this.poller.rateLimits()[id]
        ? { pending: false, phase: 'cooldown', message: '帳號授權已完成；配額查詢仍在冷卻，期滿後會自動同步。' }
        : { pending: false, phase: 'error', message: `授權流程已完成，但配額同步失敗：${s.error ?? '服務尚未提供配額'}。App 會自動重試。` };
    } catch (e) {
      this.states[id] = { pending: false, phase: 'error', message: e instanceof ProviderError ? e.message : '登入未完成，請重試' };
      this.focus();
    } finally { this.urls.delete(id); this.changed(); }
  }
  async reopen(id: ProviderId) {if(id==='claude'&&this.service.usesClaudeWeb){this.service.reopenClaudeWeb?.();return;}const url = this.urls.get(id); if (url && this.states[id]?.pending) await this.open(url); }
  submitCode(id: ProviderId, code: unknown) {
    try { this.service.submitCode(id, code); const s = this.states[id]; if (s) { s.codeRequired = false; s.phase = 'verifying'; s.message = '正在驗證授權碼，最多等待 60 秒；可取消後重新登入。'; } }
    catch (e) { const s = this.states[id]; if (s) s.message = e instanceof ProviderError ? e.message : '授權碼無法送出'; }
    this.changed();
  }
}
