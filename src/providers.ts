import { stat } from 'node:fs/promises';
import { execFile, type ChildProcess } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { CodexRpc } from './rpc';
import { CodexUsage } from './codex-usage';
import { codexLogin } from './codex-login';
import { findCli, separateEnvironment } from './cli';
import { Gemini } from './gemini';
import { ClaudeLogin, LoginProgress } from './claude-login';
import { Antigravity } from './antigravity';
import { ClaudeCodeUsage, claudeCodePlaces, claudeKeychainService } from './claude-code-usage';
import { AgyUsage, agySignedIn } from './agy-usage';
import { ProviderError, ProviderId, Reading } from './model';
import {sendClaudeHello} from './hello-command';
import {ClaudeOwnLogin} from './claude-own-login';
import type {ClaudeWebSession} from './claude-web-session';
const exec = promisify(execFile);
export class Providers {
  rpc = new CodexRpc(() => findCli('codex'));
  private codexUsage = new CodexUsage(this.rpc, () => process.env.CODEX_HOME || path.join(homedir(), '.codex'));
  private claudeLogin = new ClaudeLogin();
  private authJobs = new Map<ProviderId, Promise<void>>();
  private antigravity = new Antigravity(undefined, undefined, new AgyUsage(undefined, undefined, agySignedIn));
  /** Restores the choice of an earlier run and reports a new one. */
  keepAntigravityChoice(preferApp:boolean,chosen:()=>void){this.antigravity.preferApp=preferApp;this.antigravity.onPreferApp=chosen;}
  captureAntigravityBaseline(){return this.antigravity.captureSwitchBaseline();}
  beginAntigravitySwitch(confirmedUnknown=false){this.antigravity.beginSwitch(confirmedUnknown);}
  cancelAntigravitySwitch(){this.antigravity.cancelSwitch();}
  get waitingForAntigravityAccount(){return this.antigravity.waitingForAccount;}
  // Set for an added Claude account. It follows Orca: Claude Code signs in with a folder of
  // its own and alone renews that login. A Chrome login from before is read until then.
  private own?:ClaudeOwnLogin;
  constructor(private gemini: Gemini, private googleSource: () => 'antigravity' | 'code_assist' = () => 'code_assist', private claudeConfigDir?:string, private claudeWeb?:ClaudeWebSession, private claudeCode:Pick<ClaudeCodeUsage,'account'|'read'|'matches'>&Partial<Pick<ClaudeCodeUsage,'signedIn'|'expired'>>=new ClaudeCodeUsage(claudeCodePlaces(()=>this.claudeHome))) {
    if(claudeConfigDir)this.own=new ClaudeOwnLogin(claudeConfigDir);
  }
  /** Signing in happens in Chrome. */
  get usesClaudeWeb(){return !!this.claudeWeb&&!this.own;}
  /** The quota comes from a Chrome login. */
  get readsClaudeWeb(){return !!this.claudeWeb&&(!this.own||!!this.claudeWeb.blocked||!this.own.directory&&!!this.claudeWeb.account);}
  /** The folder with the Claude Code login, or undefined for the usual one. */
  get claudeHome(){return this.own?.directory??this.claudeConfigDir;}
  get claudeBound(){return this.claudeWebBound||!!this.own?.directory;}
  async claudeConfigIdentity(){return (await this.claudeCode.account())?.identity??'missing';}
  async matchesClaudeLogin(identity:string,credentialsChanged:boolean){
    return this.claudeCode.matches(identity,credentialsChanged);
  }
  get claudeCleanupWarning(){return this.claudeWeb?.cleanupWarning;}
  get claudeDamagedRecord(){return this.claudeWeb?.damagedRecord;}
  get claudeBlocked(){return this.claudeWeb?.blocked;}
  async retryClaudeCleanup(){
    // The Chrome login that a Claude Code login replaced goes as a whole.
    try{if(this.own?.directory&&this.claudeWeb?.account)await this.claudeWeb.logout();else await this.claudeWeb?.retryCleanup();}
    finally{await this.own?.clean(directory=>this.forgetKeychain(directory));}
  }
  get claudeCleanupPending(){return !!this.claudeWeb?.cleanupPending||!!this.own?.cleanupPending||!!this.own?.directory&&!!this.claudeWeb?.account;}
  async forgetClaudeKeychain(){for(const directory of this.own?.all()??[])await this.forgetKeychain(directory);}
  // Only macOS keeps a login outside its folder.
  private async forgetKeychain(directory:string){
    if(process.platform==='darwin')await exec('/usr/bin/security',['delete-generic-password','-s',claudeKeychainService(directory)],{timeout:10_000}).catch(()=>{});
  }
  get claudeWebBound(){return !this.claudeBlocked&&!!this.claudeWeb?.account;}
  async prepareClaudeWeb(){if(!this.claudeWeb)return false;await this.claudeWeb.prepare();return true;}
  reopenClaudeWeb(){this.claudeWeb?.reopen();}
  waitClaudeWeb(){return this.claudeWeb?.waitForChromeLogin?.();}
  private claudeCommand(home=this.claudeHome){
    const command=findCli('claude');if(!home)return command;
    return {...command,env:separateEnvironment(command.env,['CLAUDE_CODE_OAUTH_TOKEN','ANTHROPIC_API_KEY','ANTHROPIC_AUTH_TOKEN','AWS_BEARER_TOKEN_BEDROCK','CLAUDE_CODE_OAUTH_REFRESH_TOKEN','CLAUDE_CODE_OAUTH_SCOPES','CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR','CLAUDE_SECURESTORAGE_CONFIG_DIR'],{CLAUDE_CONFIG_DIR:home})};
  }
  // While Claude Code runs with an added account it may write its login, so the folder has to stay.
  private helloChild?:ChildProcess;
  /** Quitting waits for a renewal instead of cutting it off, which could lose the login. */
  private helloEnd(){
    const child=this.helloChild;if(!this.own||!child||child.exitCode!==null||child.signalCode!==null)return;
    return new Promise<void>(resolve=>{child.once('exit',()=>resolve());});
  }
  async stopHello(){
    const child=this.helloChild;if(!this.own||!child||child.exitCode!==null||child.signalCode!==null)return;
    await new Promise<void>(resolve=>{const force=setTimeout(()=>child.kill('SIGKILL'),2000);child.once('exit',()=>{clearTimeout(force);resolve();});child.kill();});
  }
  /** Whether the login of an added account is past its time. */
  async claudeExpired(){return !!this.own?.directory&&!!await this.claudeCode.expired?.();}
  /** Claude Code renews a login some minutes early. Only a click may cause that, so an automatic Hello waits. */
  async helloWouldRenew(){return !!await this.claudeCode.expired?.(10*60_000);}
  async hello(cwd:string){const dir=this.claudeHome||process.env.CLAUDE_CONFIG_DIR||path.join(homedir(),'.claude');return sendClaudeHello(this.claudeCommand(),dir,cwd,child=>{this.helloChild=child;},this.own&&this.claudeCode.signedIn&&(()=>this.claudeCode.signedIn!()));}
  async read(id: ProviderId): Promise<Reading> {
    if (id === 'codex') return this.codexUsage.read();
    if (id === 'gemini') {
      return this.googleSource() === 'antigravity' ? this.antigravity.read() : this.gemini.read();
    }
    return this.readClaude();
  }
  // The main card uses the Claude Code login, with the web login of the same account as the
  // backup. A web login of another account was the user's choice, so it is used alone; until
  // its account is known, it is read first.
  private async readClaude(): Promise<Reading> {
    const web = this.claudeWeb;
    if (!web) return this.claudeCode.read();
    if(this.own){
      if(this.readsClaudeWeb)return web.read();
      if(!this.own.directory)throw new ProviderError('auth','請登入以讀取配額');
      try{return await this.claudeCode.read();}
      // Another Claude Code never opens this folder, so it does not renew by itself.
      catch(error){if(await this.claudeExpired())throw new ProviderError('waiting','登入已過期，請在帳號頁按「更新登入」');throw error;}
    }
    if(web.signedOut||web.loginChoiceUnknown)return web.read();
    if(web.blocked)return this.claudeCode.read();
    const own = await this.claudeCode.account(), bound = web.account;
    if (bound && (!bound.identity || !own || bound.org !== own.org || bound.identity !== own.identity)) return web.read();
    try {
      const reading = await this.claudeCode.read();
      if (bound && reading.identityKey !== bound.identity) throw new ProviderError('auth','Claude 帳號已變更，請重新登入');
      return reading;
    }
    catch (error) {
      const code = error instanceof ProviderError ? error.code : 'network';
      if (!bound || code === 'rate_limit') throw error;
      // A web login that ended matters only when Claude Code needs a new sign-in too.
      try { return await web.read(); } catch (webError) { throw code === 'auth' || (webError instanceof ProviderError && webError.code === 'rate_limit') ? webError : error; }
    }
  }
  async login(id: ProviderId, openUrl: (url: string) => Promise<void>, progress: (value: LoginProgress) => void = () => {}) {
    if (this.authJobs.has(id)) return this.authJobs.get(id)!;
    const job = this.performLogin(id, openUrl, progress).finally(() => this.authJobs.delete(id));
    this.authJobs.set(id, job);
    return job;
  }
  private async performLogin(id: ProviderId, openUrl: (url: string) => Promise<void>, progress: (value: LoginProgress) => void) {
    if (id === 'gemini') {
      if (this.googleSource() === 'antigravity') { progress({ connecting:true, message:'正在連接 Antigravity，本機帳號就緒後會自動同步配額…' }); await this.antigravity.connect(); }
      else await this.gemini.login(openUrl);
      return;
    }
    if (id === 'codex') {
      await codexLogin(this.rpc, openUrl);
      return;
    }
    if(this.own)return this.ownClaudeLogin(this.own,progress);
    if(this.claudeWeb){progress({connecting:true,message:'正在驗證 Claude 網頁帳號與配額…'});await this.claudeWeb.login();return;}
    const configDir=process.env.CLAUDE_CONFIG_DIR||path.join(homedir(),'.claude'),credentialFile=path.join(configDir,'.credentials.json');
    const before=await stat(credentialFile).then(s=>s.mtimeMs).catch(()=>0);
    try{await this.claudeLogin.start(info => {
      progress(info);
      // Official CLI opens the browser. Keep the URL only for explicit Reopen.
    },300000,async()=>{const stamp=await stat(credentialFile).then(s=>s.mtimeMs).catch(()=>0);if(stamp<=before)return false;const cmd=this.claudeCommand();const r=await exec(cmd.file,[...cmd.args,'auth','status','--json'],{env:cmd.env,windowsHide:true,timeout:10000,maxBuffer:65536});return JSON.parse(r.stdout).loggedIn===true;});}catch(error){const after=await stat(credentialFile).then(s=>s.mtimeMs).catch(()=>0);let verified=false;if(after>before){try{const cmd=this.claudeCommand();const result=await exec(cmd.file,[...cmd.args,'auth','status','--json'],{env:cmd.env,windowsHide:true,timeout:15000,maxBuffer:65536});verified=JSON.parse(result.stdout).loggedIn===true;}catch{}}if(!verified)throw error;}
  }
  private async ownClaudeLogin(own:ClaudeOwnLogin,progress:(value:LoginProgress)=>void){
    if(this.claudeBlocked)throw new ProviderError('auth',this.claudeBlocked);
    const directory=own.begin(),login=new ClaudeCodeUsage(claudeCodePlaces(()=>directory));
    const complete=async()=>!!await login.account()&&await login.signedIn();
    let seen=0;
    try{
      const signIn=this.claudeLogin=new ClaudeLogin(()=>this.claudeCommand(directory),undefined,true);
      // Claude Code opens the browser itself. Once the login is there twice in a row, it has been written.
      try{await signIn.start(info=>progress({...info,message:'請在瀏覽器確認要加入的 Claude 帳號並授權；頁面若顯示授權碼，再貼到下方。'}),600_000,async()=>{seen=await complete()?seen+1:0;return seen>1;});}
      catch(error){if(signIn.cancelled||!await complete())throw error;}
      if(!await complete())throw new ProviderError('auth','登入未完成，請重試');
      await this.stopHello();own.commit();
    }finally{
      own.abandon();
      // What is left of an earlier login can be removed later; it must not undo this one.
      await this.retryClaudeCleanup().catch(()=>{});
    }
  }
  submitCode(id: ProviderId, code: unknown) { if (id !== 'claude') throw new ProviderError('auth', '此來源不接受授權碼'); this.claudeLogin.submitCode(code); }
  cancelLogin(id: ProviderId):void|Promise<void> { if (id === 'claude'){this.claudeLogin.close();return this.own?this.authJobs.get('claude')?.catch(()=>{}):this.claudeWeb?.cancel();} }
  async logout(id: ProviderId) {
    if (this.authJobs.has(id)) throw new ProviderError('auth','請先取消或完成目前的登入');
    if (id === 'codex') { await this.rpc.call('account/logout'); return; }
    if (id === 'claude') {
      if(this.own){
        if(this.claudeBlocked)throw new ProviderError('auth',this.claudeBlocked);
        await this.stopHello();
        // The Chrome login goes first. If it cannot, it must not come back in place of this one.
        try{if(this.claudeWeb?.account)await this.claudeWeb.logout();}catch{throw new ProviderError('auth','登出未完成，請稍後重試');}
        // Deleting the folder is what signs out. The command only tells Anthropic as well.
        if(this.own.directory){try{const command=this.claudeCommand();await exec(command.file,[...command.args,'auth','logout'],{env:command.env,windowsHide:true,timeout:15_000,maxBuffer:128*1024});}catch{/* Offline or not installed. */}}
        this.own.forget();
        try{await this.own.clean(directory=>this.forgetKeychain(directory));}
        catch{throw new ProviderError('auth','登出未完成，請稍後重試');}
        return;
      }
      if(this.claudeWeb){await this.claudeWeb.logout();return;}
      const command=this.claudeCommand();
      try { await exec(command.file,[...command.args,'auth','logout'],{env:command.env,windowsHide:true,timeout:15_000,maxBuffer:128*1024}); }
      catch { throw new ProviderError('auth','登出未完成，請稍後重試'); }
      return;
    }
    throw new ProviderError('auth','請在 Antigravity 或 Google 帳號中管理授權');
  }
  close() { this.rpc.close(); this.gemini.close(); this.claudeLogin.close(); return Promise.all([this.claudeWeb?.close(),this.own&&this.authJobs.get('claude')?.catch(()=>{}),this.helloEnd()]).then(()=>{}); }
}
