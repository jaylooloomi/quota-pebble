import {randomUUID} from 'node:crypto';
import {checkProfilePath} from './profile-path';
import {spawn,execFile,ChildProcess} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFileSync,renameSync,existsSync,mkdirSync,readFileSync,unlinkSync} from 'node:fs';
import {rm} from 'node:fs/promises';
import path from 'node:path';
import {homedir} from 'node:os';
const WebSocket=require('ws');
import {ProviderError} from './model';
import {ownedChromeHasSession,ownedChromeShowsSignedIn,closeOwnedChromeWindow} from './chrome-login-presence';

export function findChrome(){
  const candidates=process.platform==='win32'?[path.join(process.env.PROGRAMFILES||'C:/Program Files','Google/Chrome/Application/chrome.exe'),path.join(process.env['PROGRAMFILES(X86)']||'C:/Program Files (x86)','Google/Chrome/Application/chrome.exe'),path.join(process.env.LOCALAPPDATA||path.join(homedir(),'AppData/Local'),'Google/Chrome/Application/chrome.exe')]:process.platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']:['/usr/bin/google-chrome','/usr/bin/google-chrome-stable'];
  const executable=candidates.find(file=>existsSync(file));if(!executable)throw new ProviderError('auth','找不到 Google Chrome，請先安裝 Chrome');return executable;
}
export function chromeLoginArgs(directory:string,headless=false){
  const resolved=path.resolve(directory);
  checkProfilePath(resolved);
  if(path.basename(resolved)!=='chrome-login'||resolved===path.resolve(homedir())||/[\\/]google[\\/]chrome[\\/]user data(?:[\\/]|$)/i.test(resolved))throw new Error('Dedicated Chrome login directory required');
  return ['--user-data-dir='+resolved,...(headless?['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--headless=new']:[]),'--no-first-run','--no-default-browser-check','--new-window',headless?'about:blank':'https://claude.ai/new'];
}
// Pebble's own hidden Chrome for exactly this profile. A visible sign-in window never counts.
export function isLeftoverChrome(commandLine:string,directory:string){
  const value=commandLine.match(/"--user-data-dir=([^"]*)"|--user-data-dir=(?:"([^"]*)"|(.*?)(?= --|"|$))/),used=value?.[1]??value?.[2]??value?.[3];
  return !!used&&path.resolve(used.trim()).toLowerCase()===path.resolve(directory).toLowerCase()&&/ --headless/.test(commandLine)&&!/ --type=/.test(commandLine);
}
const endpointOf=(directory:string)=>{try{const lines=readFileSync(path.join(directory,'DevToolsActivePort'),'utf8').trim().split('\n');return /^\d+$/.test(lines[0]??'')&&/^\/devtools\/browser\/[a-f0-9-]+$/.test(lines[1]??'')?`ws://127.0.0.1:${Number(lines[0])}${lines[1]}`:'';}catch{return '';}};
// If Pebble was stopped, or Chrome started itself again after an update, a hidden Chrome that
// nobody controls keeps the profile locked.
const ownedBrowsers=new Map<string,ClaudeChromeLogin>();
async function closeLeftoverChrome(directory:string){
  const owned=ownedBrowsers.get(directory);
  if(owned){await owned.releaseProfile();return;}
  // Never connect to an endpoint left on disk. The launching process records a
  // per-launch identifier which must also appear in the hidden browser arguments.
  if(process.platform!=='win32')return;
  let owner;
  try{owner=JSON.parse(readFileSync(path.join(directory,'pebble-owner.json'),'utf8'));}catch{return;}
  if(!Number.isSafeInteger(owner?.pid)||owner.pid<=0||!/^[-a-f0-9]{36}$/.test(owner.id))return;
  const script=`
    if ($env:PEBBLE_PARENT -ne '${process.pid}') {
      $parent=Get-Process -Id $env:PEBBLE_PARENT -ErrorAction SilentlyContinue
      if ($parent -and (!$env:PEBBLE_STARTED -or [Math]::Abs(([DateTimeOffset]$parent.StartTime).ToUnixTimeMilliseconds()-[long]$env:PEBBLE_STARTED) -lt 2000)) { 'busy'; exit }
    }
    Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ForEach-Object {
      $line=$_.CommandLine
      if ($_.ExecutablePath -eq $env:PEBBLE_IMAGE -and
          $line.Contains("--pebble-owner=$env:PEBBLE_OWNER ") -and
          $line.Contains(' --headless=new ') -and !$line.Contains(' --type=') -and
          ($line.Contains('"--user-data-dir='+$env:PEBBLE_DIR+'" ') -or $line.Contains(' --user-data-dir='+$env:PEBBLE_DIR+' '))) {
        $proc=Get-Process -Id $_.ProcessId -ErrorAction Stop
        try {
          $null=$proc.Handle
          if ($proc.Path -eq $_.ExecutablePath -and
              ([DateTimeOffset]$proc.StartTime).ToUnixTimeMilliseconds() -eq ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()) {
            $proc.Kill()
            $null=$proc.WaitForExit(3000)
          }
        } finally { $proc.Dispose() }
      }
    }`;
  const shell=path.join(process.env.SystemRoot||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
  const result=await promisify(execFile)(shell,['-NoProfile','-NonInteractive','-Command',script],{
    windowsHide:true,timeout:20000,env:{...process.env,PEBBLE_DIR:path.resolve(directory),PEBBLE_OWNER:owner.id,
      PEBBLE_IMAGE:findChrome(),PEBBLE_PARENT:String(owner.pid),PEBBLE_STARTED:owner.started?String(owner.started):''}
  }).catch(()=>null);
  if(!result)throw new ProviderError('network','無法確認 Chrome 狀態，請稍後重試');
  if(result.stdout.trim()==='busy')throw new ProviderError('network','Chrome 登入資料仍在使用中');
}
// Deletes a profile Pebble made for one sign-in, and with it the session cookies.
export async function deleteChromeProfile(directory:string){
  chromeLoginArgs(directory);
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(path.basename(path.dirname(directory))))throw new Error('Invalid profile id');
  if(!existsSync(path.dirname(directory)))return;
  await closeLeftoverChrome(directory);checkProfilePath(directory);await rm(path.dirname(directory),{recursive:true,force:true,maxRetries:0});
}
export class ClaudeChromeLogin {
  private child?:ChildProcess;
  private ws:any;
  private target?:string;
  private targetSession?:string;
  private next=0;
  private jobs=new Map<number,{resolve:(value:any)=>void;reject:(error:Error)=>void;timer:NodeJS.Timeout}>();
  private verified=false;
  private closed=false;
  private ua='';
  private cancelled=false;
  private sameOrigin=false;
  constructor(private directory:string,private headless=false){}
  get alive(){return !this.closed&&this.ws?.readyState===WebSocket.OPEN;}
  private get ended(){return !!this.child&&(this.child.exitCode!==null||this.child.signalCode!==null);}
  get pid(){return this.child?.pid;}
  async releaseProfile(){
    // A closed debugging pipe can precede the child exit event.
    if(!this.alive&&this.child&&!this.ended)await new Promise<void>(resolve=>{
      const timer=setTimeout(resolve,500);
      this.child!.once('exit',()=>{clearTimeout(timer);resolve();});
    });
    if(!this.ended)await this.close(false);
    if(!this.ended)throw new ProviderError('network','Chrome 登入資料仍在使用中');
  }
  async start(){
    try{await this.launch();}catch(error){await this.close(false);throw error;}
  }
  private async launch(){
    if(this.cancelled)throw new ProviderError('auth','Chrome 登入視窗已關閉');
    const args=chromeLoginArgs(this.directory,this.headless),owner=randomUUID();
    mkdirSync(this.directory,{recursive:true,mode:0o700});
    if(this.headless)await closeLeftoverChrome(this.directory);
    if(this.cancelled)throw new ProviderError('auth','Chrome 登入視窗已關閉');
    if(this.headless){
      checkProfilePath(this.directory);
      const marker=path.join(this.directory,'pebble-owner.json'),tmp=marker+'.'+owner;
      writeFileSync(tmp,JSON.stringify({id:owner,pid:process.pid,started:Math.round(Date.now()-1000*process.uptime())}),{flag:'wx',mode:0o600});
      renameSync(tmp,marker);
      args.splice(1,0,'--pebble-owner='+owner,'--enable-automation');
      try{unlinkSync(path.join(this.directory,'DevToolsActivePort'));}catch(error:any){if(error.code!=='ENOENT')throw error;}
    }
    this.child=spawn(findChrome(),args,{windowsHide:!!this.headless,stdio:'ignore'});
    if(this.headless)ownedBrowsers.set(this.directory,this);
    const ended=()=>{
      if(ownedBrowsers.get(this.directory)===this)ownedBrowsers.delete(this.directory);
      this.closed=true;this.ws?.close();
      if(this.closing&&this.headless){
        const marker=path.join(this.directory,'pebble-owner.json');
        try{if(JSON.parse(readFileSync(marker,'utf8')).id===owner)unlinkSync(marker);}catch{/* Already removed. */}
      }
    };
    this.child.on('error',ended);this.child.on('exit',ended);
    if(!this.headless)return;
    let endpoint='';
    for(let n=0;n<100&&!this.closed;n++){
      endpoint=endpointOf(this.directory);if(endpoint)break;
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    if(!endpoint)throw new ProviderError('network','無法啟動 Chrome 登入工作階段');
    this.ws=new WebSocket(endpoint,{maxPayload:2*1024*1024});
    await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new ProviderError('network','Chrome 登入連線逾時')),10000);this.ws!.once('open',()=>{clearTimeout(timer);resolve();});this.ws!.once('error',()=>{clearTimeout(timer);reject(new ProviderError('network','Chrome 登入連線失敗'));});});
    this.ws.on('error',()=>{});this.ws.on('close',()=>{for(const job of this.jobs.values()){clearTimeout(job.timer);job.reject(new ProviderError('auth','Chrome 登入視窗已關閉'));}this.jobs.clear();});
    this.ws.on('message',(bytes:Buffer)=>{let value:any;try{value=JSON.parse(bytes.toString());}catch{return;}const job=this.jobs.get(value.id);if(!job)return;this.jobs.delete(value.id);clearTimeout(job.timer);value.error?job.reject(new ProviderError('network','Chrome 登入資料讀取失敗')):job.resolve(value.result);});
    const command=await this.call('Browser.getBrowserCommandLine');
    if(!Array.isArray(command.arguments)||!['--pebble-owner='+owner,'--headless=new',args[0]].every(arg=>command.arguments.includes(arg))){
      this.ws.close();throw new ProviderError('network','無法確認 Chrome 登入視窗');
    }
    this.verified=true;
    this.ua=(await this.call('Browser.getVersion')).userAgent;
    for(let n=0;n<50;n++){const list=await this.call('Target.getTargets');const target=list.targetInfos.find((t:any)=>t.type==='page'&&(this.headless?t.url==='about:blank':t.url.startsWith('https://claude.ai/')));if(target){this.target=target.targetId;break;}await new Promise(resolve=>setTimeout(resolve,100));}
    if(!this.target)throw new ProviderError('network','Chrome 尚未提供 Claude 登入頁');
    this.targetSession=(await this.call('Target.attachToTarget',{targetId:this.target,flatten:true})).sessionId;
    // Keep the same Chrome product UA as the user's interactive sign-in.
    // Session verification can be tied to this UA; do not copy a HeadlessChrome
    // UA into a separately authorized interactive session.
    this.ua=this.ua.replace('HeadlessChrome/','Chrome/');
    await this.call('Network.setUserAgentOverride',{userAgent:this.ua},true);
  }
  private call(method:string,params:Record<string,unknown>={},page=false):Promise<any>{
    if(this.ws?.readyState!==WebSocket.OPEN)return Promise.reject(new ProviderError('auth','Chrome 登入視窗已關閉'));
    const id=++this.next;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.jobs.delete(id);reject(new ProviderError('network','Chrome 登入資料讀取逾時'));},method==='Browser.close'||method==='Storage.clearCookies'?500:10000);this.jobs.set(id,{resolve,reject,timer});this.ws!.send(JSON.stringify({id,method,params,...(page?{sessionId:this.targetSession}:{})}),(error?:Error)=>{if(error){clearTimeout(timer);this.jobs.delete(id);reject(new ProviderError('network','Chrome 登入連線失敗'));}});});
  }
  async capture(){
    const result=await this.call('Network.getCookies',{urls:['https://claude.ai/']},true);
    return{userAgent:this.ua,cookies:(Array.isArray(result.cookies)?result.cookies:[]).filter((c:any)=>['claude.ai','.claude.ai'].includes(c.domain)).slice(0,100)};
  }
  async waitForLogin(){
    if(!this.headless){
      let observedAt=0,closeRequested=false;
      for(let n=0;this.child?.exitCode===null&&!this.closed&&!this.cancelled;n++){
        if(n>=300)throw new ProviderError('auth','Chrome 登入逾時，請重試');
        const loginSignal=!closeRequested&&(process.platform==='win32'&&this.child.pid?await ownedChromeShowsSignedIn(this.child.pid,this.directory,findChrome()):ownedChromeHasSession(this.directory));
        if(loginSignal){
          if(!observedAt)observedAt=Date.now();
          if(Date.now()-observedAt>=8000&&this.child.pid){closeRequested=true;await closeOwnedChromeWindow(this.child.pid,this.directory,findChrome());}
        }else if(!closeRequested)observedAt=0;
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
      if(this.cancelled)throw new ProviderError('auth','Chrome 登入視窗已關閉');this.closed=false;this.headless=true;await this.start();
    }
    for(let n=0;n<180&&!this.closed;n++){const {cookies}=await this.capture();if(cookies.some((cookie:any)=>cookie.name==='sessionKey'&&cookie.value))return;await new Promise(resolve=>setTimeout(resolve,2000));}
    throw new ProviderError('auth',this.closed?'Chrome 登入視窗已關閉':'Chrome 登入逾時，請重試');
  }
  async focus(){if(this.target)await this.call('Target.activateTarget',{targetId:this.target}).catch(()=>{});}
  async restore(cookies:any[]){
    const rows=cookies.filter(c=>['claude.ai','.claude.ai'].includes(c.domain)&&typeof c.name==='string'&&typeof c.value==='string').slice(0,100).map(c=>({name:c.name,value:c.value,domain:c.domain,path:c.path||'/',secure:true,httpOnly:!!c.httpOnly,...(typeof c.expirationDate==='number'?{expires:c.expirationDate}:{}),...(c.sameSite==='strict'?{sameSite:'Strict'}:c.sameSite==='lax'?{sameSite:'Lax'}:{sameSite:'None'})}));
    await this.call('Network.setCookies',{cookies:rows},true);
  }
  async fetch(url:string,init?:RequestInit):Promise<Response>{
    const parsed=new URL(url);if(parsed.origin!=='https://claude.ai'||!/^\/api\/(account|organizations(?:\/[a-f0-9-]{36}\/usage)?)$/.test(parsed.pathname)||parsed.search||parsed.hash||parsed.username||parsed.password||init?.method&&init.method!=='GET')throw new ProviderError('schema','Invalid Claude web route');
    if(!this.sameOrigin){await this.call('Page.navigate',{url:'https://claude.ai/robots.txt'},true);for(let n=0;n<40;n++){const frame=await this.call('Page.getFrameTree',{},true);if(frame.frameTree.frame.url.startsWith('https://claude.ai/')){this.sameOrigin=true;break;}await new Promise(resolve=>setTimeout(resolve,100));}}
    for(let n=0;n<40;n++){const origin=await this.call('Runtime.evaluate',{expression:'location.origin',returnByValue:true},true);if(origin.result?.value==='https://claude.ai')break;await new Promise(resolve=>setTimeout(resolve,100));}
    const expression=`(async()=>{const response=await fetch(${JSON.stringify(parsed.pathname)},{credentials:'include',redirect:'error',headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000)});const reader=response.body.getReader(),chunks=[];let size=0;for(;;){const row=await reader.read();if(row.done)break;size+=row.value.byteLength;if(size>1048576){await reader.cancel();throw Error('Response too large');}chunks.push(row.value);}const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return{status:response.status,headers:{'content-type':response.headers.get('content-type')||'','retry-after':response.headers.get('retry-after')||''},body:new TextDecoder().decode(bytes)};})()`;
    const result=await this.call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},true),response=result.result?.value;
    if(result.exceptionDetails||!response)throw new ProviderError('network','Claude 網頁配額連線失敗');
    return new Response(response.body,{status:response.status,headers:response.headers});
  }
  private closing?:Promise<void>;
  // Every caller waits for the same shutdown.
  close(clearCookies=true){return this.closing??=this.shutDown(clearCookies);}
  private async shutDown(clearCookies:boolean){
    this.cancelled=true;
    // `start` may still be looking for a leftover, or waiting for Chrome to answer.
    // Chrome starts itself again after an update, so an ended child can still have a successor.
    if(this.closed&&(!this.child||this.ended)){if(this.child&&this.headless)await closeLeftoverChrome(this.directory);return;}this.closed=true;
    // Clear only this newly owned profile, never the user's normal Chrome.
    if(this.verified&&clearCookies)await this.call('Storage.clearCookies').catch(()=>{});
    if(this.verified)await this.call('Browser.close').catch(()=>{});this.ws?.close();
    if(this.child&&!this.ended){await new Promise<void>(resolve=>{const timer=setTimeout(resolve,2000);this.child!.once('exit',()=>{clearTimeout(timer);resolve();});});if(!this.ended){const ended=new Promise<void>(resolve=>{this.child!.once('exit',()=>resolve());setTimeout(resolve,1500);});this.child.kill();await ended;}}
  }
}
