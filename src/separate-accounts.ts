import { ChildProcess, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AgyCommand, AgyUsage, checkAgyVersion, findAgy } from './agy-usage';
import { parseAntigravitySummary } from './antigravity';
import type { LoginProgress } from './claude-login';
import { findCli } from './cli';
import { codexLogin } from './codex-login';
import { CodexUsage } from './codex-usage';
import { ProviderError, ProviderId, Reading } from './model';
import { checkProfilePath } from './profile-path';
import { CodexRpc } from './rpc';
// One more Codex or Antigravity account. The official command signs in with a folder of its
// own as its home, so the login the user already has is neither read nor changed. The
// folder, the environment and agy's sign-in follow Orca (MIT); see THIRD_PARTY_NOTICES.md.
type Open = (url: string) => Promise<void>;
export function separateEnvironment(env: NodeJS.ProcessEnv, drop: string[], set: Record<string, string>): NodeJS.ProcessEnv {
  const gone = new Set([...drop, ...Object.keys(set)].map(key => key.toUpperCase()));
  return { ...Object.fromEntries(Object.entries(env).filter(([key]) => !gone.has(key.toUpperCase()))), ...set };
}
const signedOut = () => new ProviderError('auth', '請登入以讀取配額');
const cancelled = () => new ProviderError('auth', '登入已取消');

const CODEX_KEYS = ['OPENAI_API_KEY', 'OPENAI_BASE_URL', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_SQLITE_HOME'];
export class CodexAccount {
  private rpc: CodexRpc;
  private usage: CodexUsage;
  private last:Promise<unknown>=Promise.resolve();
  private signingIn: AbortController | null = null;
  constructor(private home: string, find: () => { file: string; args: string[]; env: NodeJS.ProcessEnv } = () => findCli('codex')) {
    this.rpc = new CodexRpc(() => {
      const command = find();
      // In the folder, never in the system's credential store that every account shares.
      return { ...command, args: [...command.args, '-c', 'cli_auth_credentials_store=file'], env: separateEnvironment(command.env, CODEX_KEYS, { CODEX_HOME: home }) };
    });
    this.usage = new CodexUsage(this.rpc, () => home);
  }
  // Codex runs only while it is needed, so many accounts do not mean many programs.
  private async using<T>(job: () => Promise<T>): Promise<T> {
    const work=this.last.then(job).finally(()=>this.rpc.close());
    this.last=work.catch(()=>{});
    return work;
  }
  get bound(){try{checkProfilePath(this.home);return existsSync(path.join(this.home,'auth.json'));}catch{return false;}}
  async read(_id: ProviderId): Promise<Reading> {
    return this.using(async()=>{if(!this.bound)throw signedOut();return this.usage.read();});
  }
  async login(_id: ProviderId, open: Open): Promise<void> {
    if (this.signingIn) throw new ProviderError('auth', '登入正在進行中');
    checkProfilePath(this.home);
    const signingIn = this.signingIn = new AbortController();
    try { await this.using(()=>{if(signingIn.signal.aborted)throw cancelled();return codexLogin(this.rpc,open,signingIn.signal);}); } finally { this.signingIn = null; }
  }
  submitCode(): void { throw new ProviderError('auth', '此來源不接受授權碼'); }
  cancelLogin(): void { this.signingIn?.abort(); }
  async logout(): Promise<void> {
    checkProfilePath(this.home);
    await this.using(async()=>{
      await this.rpc.call('account/logout');
      if(this.bound)throw new ProviderError('auth','登出未完成，請稍後重試');
    });
  }
  async close(): Promise<void> { this.cancelLogin(); this.rpc.close(); await this.last; }
}

const AGY_KEYS = ['AGY_ADC_AUTH', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION', 'GOOGLE_CLOUD_QUOTA_PROJECT',
  'GOOGLE_GENAI_USE_VERTEXAI', 'GCLOUD_PROJECT', 'CLOUDSDK_CORE_PROJECT', 'AGY_ACP_CCPA_PROJECT', 'AGY_ACP_ENABLE_OAUTH', 'GEMINI_HOME', 'GEMINI_DIR', 'AGY_ACP_FORCE_FILE_STORAGE',
  'AGY_UNIFIED_LOGIN', 'AGY_ENABLE_SHARED_SERVER', 'AGY_CLI_EMBEDDED', 'AGY_CLI_TOKEN_SEEDED', 'AGY_ACCOUNT', 'ANTIGRAVITY_APP_DATA_DIR', 'ANTIGRAVITY_CONFIG_REL_DIR',
  'ANTIGRAVITY_GEMINI_DIR', 'JETSKI_APP_DATA_DIR', 'JETSKI_OAUTH_TOKEN', 'XDG_CONFIG_HOME', 'BROWSER', 'ELECTRON_RUN_AS_NODE'];
const CALLBACK = 'https://antigravity.google/oauth-callback';
/** Google's own sign-in link back to agy, or null. It always lets the user choose the account. */
export function agySignInLink(line: string): string | null {
  const text = line.trim();
  if (text.length > 16_384 || /\s/.test(text) || !URL.canParse(text)) return null;
  const url = new URL(text), one = (name: string) => url.searchParams.getAll(name).length === 1 ? url.searchParams.get(name)! : '';
  if (url.origin !== 'https://accounts.google.com' || !['/o/oauth2/auth', '/o/oauth2/v2/auth'].includes(url.pathname) || url.username || url.password || url.hash
    || one('response_type') !== 'code' || one('redirect_uri') !== CALLBACK || !one('state')) return null;
  url.searchParams.set('prompt', 'select_account consent');
  return url.href;
}
/** The one line agy reads: a code, or the address of the page Google ends on. */
export function agySignInAnswer(raw: unknown): string | null {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > 16_384 || /[\s\x00-\x1f\x7f]/.test(text)) return null;
  if (!URL.canParse(text)) return text;
  const url = new URL(text);
  return url.origin + url.pathname === CALLBACK && url.searchParams.get('code') ? text : null;
}
export class AgyAccount {
  private usage: AgyUsage;
  private command: () => AgyCommand | null;
  private child: ChildProcess | null = null;
  private signingIn: ((error: Error) => void) | null = null;
  private answered: (() => void) | null = null;
  private last: Promise<unknown> = Promise.resolve();
  // One at a time: a running read could otherwise save its old login over a new or removed one.
  private alone<T>(job: () => Promise<T>): Promise<T> {
    const next = this.last.then(job);
    this.last = next.catch(() => {});
    return next;
  }
  constructor(private home: string, find: () => AgyCommand | null = findAgy, private timeouts = { login: 300_000, code: 60_000 }) {
    this.command = () => {
      const command = find();
      return command && { ...command, cwd: home, env: separateEnvironment(command.env, AGY_KEYS, { HOME: home, USERPROFILE: home, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: 'true' }) };
    };
    this.usage = new AgyUsage(this.command, undefined, async () => this.logins().length > 0);
    // A locked backup must not prevent other accounts from starting.
    try{this.settle();}catch{this.cleanupPending=true;}
  }
  private get store() { return path.join(this.home, '.gemini', 'antigravity-cli'); }
  private files(kept: boolean): string[] {
    checkProfilePath(this.store);
    try { return readdirSync(this.store).filter(name => /^antigravity-oauth-token(-unified)?(\.kept)?$/.test(name) && name.endsWith('.kept') === kept).map(name => path.join(this.store, name)); } catch(error) {
      if((error as NodeJS.ErrnoException).code==='ENOENT')return [];
      throw new ProviderError('network','舊登入資料清理失敗，請解除鎖定後重試');
    }
  }
  cleanupPending=false;
  async retryCleanup(){await this.alone(async()=>this.settle());}
  get bound(){try{return this.logins().length>0||this.files(true).length>0;}catch{return false;}}
  private logins() { return this.files(false); }
  // agy does not say whose quota it shows, so each sign-in counts as another account. That
  // keeps the usage history of two accounts apart.
  private get identityFile() { return path.join(this.home, 'sign-in-id'); }
  private identity() { try { return readFileSync(this.identityFile, 'utf8') || undefined; } catch { return undefined; } }
  private get journal(){return path.join(this.home,'sign-in-switch.json');}
  private atomic(file:string,value:string){
    writeFileSync(file+'.tmp',value,{mode:0o600,flush:true});
    renameSync(file+'.tmp',file);
  }
  private setAside(){
    const next=randomUUID(),files=this.logins();
    const previous=files.map(file=>path.basename(file)),prior=this.identity()??null;
    const checksum=this.switchChecksum(next,previous,prior);
    this.atomic(this.journal,JSON.stringify({next,previous,prior,checksum}));
    try{for(const file of files)renameSync(file,file+'.kept');}
    catch{throw new ProviderError('network','Antigravity 登入檔無法移動，請解除鎖定後重試');}
    return next;
  }
  cleanupWarning?:string;
  private switchChecksum(next:string,previous:string[],prior:string|null){
    return createHash('sha256').update(JSON.stringify([next,previous,prior])).digest('hex');
  }
  private corrupt():never{
    this.cleanupWarning='帳號切換紀錄損壞，請登出後再登入';
    throw new ProviderError('auth',this.cleanupWarning);
  }
  private recovering=false;
  private settle(){
    this.cleanupPending=true;this.cleanupWarning=undefined;
    this.recovering=true;
    const active=this.logins(),kept=this.files(true);
    if(existsSync(this.journal)){
      let record;
      try{record=JSON.parse(readFileSync(this.journal,'utf8'));}catch{return this.corrupt();}
      const {next,previous,prior,checksum}=record??{};
      if(typeof next!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(next)||!Array.isArray(previous)||
        previous.length!==new Set(previous).size||
        !previous.every(name=>typeof name==='string'&&/^antigravity-oauth-token(-unified)?$/.test(name))||
        kept.some(file=>!previous.includes(path.basename(file).slice(0,-5))))return this.corrupt();
      // The atomic identity rename is the commit point. Until then, restore
      // every original file, including a partially completed set-aside.
      const current=existsSync(this.identityFile)?readFileSync(this.identityFile,'utf8'):undefined;
      const verified=checksum!==undefined&&checksum===this.switchChecksum(next,previous,prior);
      if((checksum!==undefined||prior!==undefined)&&(!verified||current!==next&&(current??null)!==prior))return this.corrupt();
      if(current===next){
        if(!active.length)return this.corrupt();
        this.recovering=false;
        for(const file of kept)rmSync(file,{force:true});
      }else{
        const originals=new Set([...active,...kept.map(file=>file.slice(0,-5))].map(file=>path.basename(file)));
        if(previous.some(name=>!originals.has(name)))return this.corrupt();
        const added=active.filter(file=>!previous.includes(path.basename(file)));
        if(!verified&&added.length)return this.corrupt();
        for(const file of added)rmSync(file,{force:true});
        for(const file of kept)renameSync(file,file.slice(0,-5));
      }
      rmSync(this.journal,{force:true});
    }else if(kept.length){
      // Older releases left no commit evidence. Recover the backed-up login
      // under a fresh history identity when both generations are present.
      if(active.length){
        this.atomic(this.identityFile,randomUUID());
        // A legacy switch may have stopped halfway through moving two files.
        // Keep unpaired originals, including files already restored on an earlier run.
      }
      for(const file of kept)renameSync(file,file.slice(0,-5));
    }
    this.recovering=false;
    this.cleanupPending=false;
  }
  read(_id: ProviderId): Promise<Reading> { return this.alone(() => this.readUsage()); }
  private async readUsage(): Promise<Reading> {
    if(this.recovering)this.settle();
    if (!this.logins().length) throw signedOut();
    if (!this.command()) throw new ProviderError('missing_cli', '找不到 Antigravity 指令，請先安裝 agy');
    const reading = await this.usage.read(parseAntigravitySummary);
    if (!reading) throw new ProviderError('network', 'Antigravity 暫時沒有提供配額，稍後會自動重試');
    return { ...reading, identityKey: this.identity() };
  }
  async login(_id: ProviderId, open: Open, progress: (value: LoginProgress) => void = () => {}): Promise<void> {
    if (this.signingIn) throw new ProviderError('auth', '登入正在進行中');
    let stopped: Error | undefined;
    this.signingIn = error => { stopped = error; };
    try {
      await this.alone(async () => {
        if (stopped) throw stopped;
        const command = this.command();
        if (!command) throw new ProviderError('missing_cli', '找不到 Antigravity 指令，請先安裝 agy');
        await checkAgyVersion(command);
        if (stopped) throw stopped;
        if(this.cleanupPending){
          try{this.settle();}catch(error){if(error instanceof ProviderError)throw error;throw new ProviderError('network','舊登入資料清理失敗，請解除鎖定後重試');}
        }
        let committed=false;
        try {
          const next=this.setAside();
          await this.signIn(command, open, progress);
          if (!this.logins().length) throw new ProviderError('auth', '登入未完成，請重試');
          this.atomic(this.identityFile,next);
          committed=true;
        } finally {
          // A locked backup must not make a successful switch look like a failed one.
          try{this.settle();}catch{if(!committed)throw new ProviderError('network','舊登入資料清理失敗，請解除鎖定後重試');}
        }
      });
    } finally { this.signingIn = null; this.answered = null; }
  }
  private signIn(command: AgyCommand, open: Open, progress: (value: LoginProgress) => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = this.child = spawn(command.file, [...command.args, 'login', '--no-browser'], { cwd: this.home, env: command.env, windowsHide: true, stdio: 'pipe' });
      let codeTimer: NodeJS.Timeout | undefined, forceTimer: NodeJS.Timeout | undefined;
      let ended: Error | null | undefined, link = '', output = '', line = '';
      const finish = () => { clearTimeout(timer); clearTimeout(codeTimer); clearTimeout(forceTimer); this.child = null; ended ? reject(ended) : resolve(); };
      // Wait for agy to be gone, so that it cannot write a login afterwards.
      const stop = (error: Error) => { if (ended !== undefined) return; ended = error; child.kill(); forceTimer = setTimeout(() => child.kill('SIGKILL'), 2000); };
      const timer = setTimeout(() => stop(new ProviderError('auth', '登入逾時，請重試')), this.timeouts.login);
      this.signingIn = stop;
      this.answered = () => { codeTimer = setTimeout(() => stop(new ProviderError('auth', '授權碼驗證逾時，請重新登入取得新授權碼。')), this.timeouts.code); };
      child.stdout.setEncoding('utf8').on('data', (text: string) => {
        if(ended!==undefined)return;
        const lines = (line + text).split(/\r?\n/); line = lines.pop()!.slice(-16_384);
        for (const one of lines) {
          const found = link ? null : agySignInLink(one);
          if (found) { link = found; void open(found).then(() => { if (ended === undefined) progress({ codeRequired: true }); }, stop); }
        }
        output = (output + text).slice(-4000);
      });
      child.stderr.setEncoding('utf8').on('data', (text: string) => { output = (output + text).slice(-4000); });
      child.stdin.on('error', () => {});
      child.on('error', () => { ended ??= new ProviderError('network', '無法啟動 Antigravity 指令，稍後會自動重試'); finish(); });
      child.on('exit', code => {
        if (ended === undefined) ended = code === 0 ? null
          : !link ? new ProviderError('missing_cli', 'Antigravity 指令沒有提供登入網址，請更新 agy')
          : new ProviderError('auth', /invalid_grant|malformed auth code|token exchange/i.test(output) ? '授權碼不正確或已過期，請重新登入' : '登入未完成，請重試');
        finish();
      });
    });
  }
  submitCode(_id: ProviderId, raw: unknown): void {
    if (!this.child?.stdin || !this.answered) throw new ProviderError('auth', '目前沒有等待授權碼的登入');
    const answer = agySignInAnswer(raw);
    if (!answer) throw new ProviderError('auth', '請貼上授權頁提供的完整授權碼');
    this.child.stdin.write(answer + '\n');
    this.answered(); this.answered = null;
  }
  cancelLogin(): void { this.signingIn?.(cancelled()); }
  // Not `agy logout`: it may also clear the login in the system's credential store.
  logout(): Promise<void> {
    return this.alone(async()=>{
      // Delete backups first. Otherwise a restart could restore a retired login.
      for(const file of [...this.files(true),...this.logins()])rmSync(file,{force:true});
      rmSync(this.journal,{force:true});
      this.cleanupPending=false;this.recovering=false;this.cleanupWarning=undefined;
    });
  }
  // Resolves once agy is gone, so that it cannot write into a folder that is being removed.
  async close(): Promise<void> { this.cancelLogin(); await this.last; }
}
