const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {ClaudeChromeLogin,findChrome,isLeftoverChrome}=require('../dist/claude-chrome-login');
let chrome=true;try{findChrome();}catch{chrome=false;}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
test('only a hidden Chrome that uses exactly this profile counts as left over',()=>{
  const dir=path.join(os.tmpdir(),'a','chrome-login'),line=(d,rest='--headless=new about:blank')=>`"C:\\chrome.exe" --user-data-dir=${d} --no-first-run ${rest}`;
  assert.equal(isLeftoverChrome(line(dir),dir),true);assert.equal(isLeftoverChrome(`chrome "--user-data-dir=${dir}" --headless=new`,dir),true);
  assert.equal(isLeftoverChrome(`"C:\\chrome.exe" --no-startup-window --headless=new --user-data-dir="${dir}" /prefetch:5`,dir),true,'how Chrome starts itself again after an update');
  assert.equal(isLeftoverChrome(`chrome --headless=new --user-data-dir="${dir}-2"`,dir),false);
  assert.equal(isLeftoverChrome(line(dir,'https://claude.ai/new'),dir),false,'a sign-in window stays open');
  assert.equal(isLeftoverChrome(line(dir+'-2'),dir),false);assert.equal(isLeftoverChrome(line(path.join(os.tmpdir(),'b','chrome-login')),dir),false);
  assert.equal(isLeftoverChrome(line(dir,'--headless=new --type=renderer'),dir),false);
});
test('a hidden Chrome left by an earlier run is closed so a new one can start',{skip:!chrome||process.platform!=='win32',timeout:60000},async()=>{
  const dir=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'pebble-chrome-')),'chrome-login'),open=[];
  try{
    for(const lost of [false,true]){
      const old=new ClaudeChromeLogin(dir,true);open.push(old);await old.start();assert.equal(old.alive,true);
      if(lost)fs.unlinkSync(path.join(dir,'DevToolsActivePort'));
      const next=new ClaudeChromeLogin(dir,true);open.push(next);await next.start();
      assert.equal(alive(old.pid),false);for(let n=0;n<100&&old.alive;n++)await new Promise(r=>setTimeout(r,20));assert.equal(old.alive,false);assert.equal(next.alive,true);
      await next.close(false);assert.equal(alive(next.pid),false,'close waits until Chrome has ended');assert.equal(next.alive,false);
    }
  }finally{await Promise.all(open.map(c=>c.close(false).catch(()=>{})));await fs.promises.rm(path.dirname(dir),{recursive:true,force:true,maxRetries:10,retryDelay:300});}
});

// ClaudeWebSession needs only these parts of Electron here. Nothing contacts Claude.
require('node:module')._load=(load=>function(name,...rest){return name==='electron'?{session:{fromPartition:()=>({clearStorageData:async()=>{},setPermissionRequestHandler(){},setUserAgent(){},cookies:{on(){}},fetch(){}})}}:load.call(this,name,...rest);})(require('node:module')._load);
const {ClaudeWebSession}=require('../dist/claude-web-session'),uuid='11111111-1111-4111-8111-111111111111';
const folder=saved=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-web-'));if(saved!==undefined)fs.writeFileSync(path.join(root,'web-quota.json'),JSON.stringify(saved));return root;};
test('a finished sign-out is remembered and a card never connected is not signed out',()=>{
  assert.equal(new ClaudeWebSession(folder(null)).signedOut,true);assert.equal(new ClaudeWebSession(folder()).signedOut,false);
});
test('quitting closes a hidden Chrome that is still starting, and none starts afterwards',{skip:!chrome||process.platform!=='win32',timeout:60000},async()=>{
  const root=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid,chromeDirectory:uuid}),web=new ClaudeWebSession(root),started=[];
  const start=ClaudeChromeLogin.prototype.start;ClaudeChromeLogin.prototype.start=function(){started.push(this);return start.call(this);};
  try{
    const read=assert.rejects(web.read());while(!started[0]?.pid)await new Promise(r=>setTimeout(r,20));
    await web.close();assert.equal(alive(started[0].pid),false);await read;
    await assert.rejects(web.read());assert.equal(started.length,1);
  }finally{ClaudeChromeLogin.prototype.start=start;await fs.promises.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:300});}
});
test('closing also ends a Chrome that started itself again',{skip:!chrome||process.platform!=='win32',timeout:60000},async()=>{
  const dir=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'pebble-chrome-')),'chrome-login'),login=new ClaudeChromeLogin(dir,true);await login.start();
  const first=login.pid;process.kill(first);while(login.alive)await new Promise(r=>setTimeout(r,20));
  const again=new ClaudeChromeLogin(dir,true);await again.start();
  try{await login.close(false);assert.equal(alive(again.pid),false);}finally{await again.close(false);await fs.promises.rm(path.dirname(dir),{recursive:true,force:true,maxRetries:10,retryDelay:300});}
});
test('closing twice waits for the same shutdown',{skip:!chrome||process.platform!=='win32',timeout:60000},async()=>{
  const dir=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'pebble-chrome-')),'chrome-login'),login=new ClaudeChromeLogin(dir,true);
  await login.start();void login.close();await login.close();assert.equal(alive(login.pid),false);await fs.promises.rm(path.dirname(dir),{recursive:true,force:true,maxRetries:10,retryDelay:300});
});

test('signing out closes a leftover Chrome and deletes its profile, and quitting waits for that',{skip:!chrome||process.platform!=='win32',timeout:60000},async()=>{
  const root=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid,chromeDirectory:uuid}),web=new ClaudeWebSession(root);
  const old=new ClaudeChromeLogin(path.join(root,uuid,'chrome-login'),true);await old.start();
  const out=web.logout();await web.close();assert.equal(alive(old.pid),false);assert.equal(fs.existsSync(path.join(root,uuid)),false);await out;
  assert.equal(fs.readFileSync(path.join(root,'web-quota.json'),'utf8'),'null');assert.equal(web.signedOut,true);assert.equal(web.account,undefined);fs.rmSync(root,{recursive:true,force:true});
});
test('removing an account waits for its Chrome before deleting the folder',async()=>{
  const {Accounts}=require('../dist/accounts'),root=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-accounts-'));let folderAtClose,dir;
  const accounts=new Accounts(root,d=>{dir=d;return {read:async()=>({}),cancelLogin(){},login:async()=>{},logout:async()=>{},submitCode(){},close:async()=>{await new Promise(r=>setTimeout(r,50));folderAtClose=fs.existsSync(d);}};},async()=>{},()=>{},()=>{});
  await accounts.remove(accounts.add('Extra'));assert.equal(folderAtClose,true);assert.equal(fs.existsSync(dir),false);fs.rmSync(root,{recursive:true,force:true});
});

test('web identity drift never replaces the saved binding',async()=>{
  const root=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid,identity:'A'});
  const web=new ClaudeWebSession(root);web.active={source:{read:async()=>({identityKey:'B'})}};
  await assert.rejects(web.read(),{code:'auth'});assert.equal(new ClaudeWebSession(root).account.identity,'A');
});
test('switch, cancel and sign out delete every retired profile',async()=>{
  const root=folder(),web=new ClaudeWebSession(root);
  function prepare(){
    const id=require('node:crypto').randomUUID(),dir=path.join(root,id,'chrome-login');
    fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'marker'),'fixture');
    web.pending={partition:'persist:pebble-claude-web-'+id,chromeDirectory:id,
      source:{organizations:async()=>[{id:uuid}],read:async()=>({identityKey:id})},
      session:{cookies:{get:async()=>[],flushStore:async()=>{}}}};
    return dir;
  }
  const a=prepare();await web.login();const b=prepare();await web.login();await web.retryCleanup();
  assert.equal(fs.existsSync(a),false);assert.equal(fs.existsSync(b),true);
  const c=prepare();await web.cancel();assert.equal(fs.existsSync(c),false);
  await web.logout();assert.equal(fs.existsSync(b),false);
});
test('locked removal and logout retain retry records across restart',async t=>{
  const {Accounts}=require('../dist/accounts'),root=folder(),create=()=>new Accounts(root,()=>({cancelLogin(){},async close(){}}),async()=>{},()=>{},()=>{});
  const accounts=create(),id=accounts.add('Fixture');
  const saved=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid,chromeDirectory:uuid});
  fs.mkdirSync(path.join(saved,uuid,'chrome-login'),{recursive:true});
  const lock=t.mock.method(require('node:fs/promises'),'rm',async()=>{throw Error('locked');});
  await assert.rejects(accounts.remove(id));await assert.rejects(new ClaudeWebSession(saved).logout());
  const retry=create(),web=new ClaudeWebSession(saved);assert.ok(retry.has(id));assert.ok(web.account);
  assert.ok(fs.existsSync(path.join(saved,'web-quota.json.cleanup')));
  lock.mock.restore();await retry.remove(id);await web.logout();
  assert.equal(create().has(id),false);assert.equal(fs.existsSync(path.join(saved,uuid)),false);
});
test('a redirected profile and a Chrome User Data descendant are rejected',async()=>{
  const {deleteChromeProfile,chromeLoginArgs}=require('../dist/claude-chrome-login');
  const root=folder(),outside=folder();fs.mkdirSync(path.join(outside,'chrome-login'));
  fs.symlinkSync(outside,path.join(root,uuid),'junction');
  await assert.rejects(deleteChromeProfile(path.join(root,uuid,'chrome-login')));
  assert.ok(fs.existsSync(path.join(outside,'chrome-login')));
  assert.throws(()=>chromeLoginArgs(path.join(root,'Google','Chrome','User Data',uuid,'chrome-login')));
});
test('damaged cleanup files and redirected parents isolate one account',async()=>{
  for(const content of ['', '[', '{}',JSON.stringify([['invalid',null]])]){
    const root=folder(),file=path.join(root,'web-quota.json.cleanup');fs.writeFileSync(file,content);
    const bad=new ClaudeWebSession(root);assert.ok(bad.blocked);
    await assert.rejects(bad.prepare());await assert.rejects(bad.logout());assert.equal(fs.readFileSync(file,'utf8'),content);
    assert.equal(new ClaudeWebSession(folder()).blocked,undefined);
  }
  const root=folder(),outside=folder(),link=path.join(root,'redirect');fs.symlinkSync(outside,link,'junction');
  const blocked=new ClaudeWebSession(path.join(link,'primary'));assert.ok(blocked.blocked);await assert.rejects(blocked.prepare());
  const {Accounts}=require('../dist/accounts'),cards=new Accounts(path.join(link,'extra'),()=>{throw Error();},async()=>{},()=>{},()=>{});
  assert.ok(cards.blocked);assert.deepEqual(cards.snapshot().accounts,[]);assert.deepEqual(fs.readdirSync(outside),[]);
});
test('registration precedes opening, survives interruption and protects foreign partitions',async t=>{
  let opened=0,closed=0;
  t.mock.method(ClaudeChromeLogin.prototype,'start',async function(){
    opened++;fs.mkdirSync(this.directory,{recursive:true});fs.writeFileSync(path.join(this.directory,'marker'),'fixture');
  });
  t.mock.method(ClaudeChromeLogin.prototype,'close',async()=>{closed++;});
  const root=folder(),first=new ClaudeWebSession(root),file=path.join(root,'web-quota.json.cleanup');
  fs.mkdirSync(file+'.tmp');await assert.rejects(first.prepare());assert.equal(opened,0);fs.rmdirSync(file+'.tmp');
  const next=new ClaudeWebSession(root);await next.prepare();const dir=next.pending.chrome.directory;
  assert.ok(fs.existsSync(dir));const restarted=new ClaudeWebSession(root);assert.ok(restarted.cleanupPending);
  const foreign=folder();fs.copyFileSync(file,path.join(foreign,'web-quota.json.cleanup'));
  const copied=new ClaudeWebSession(foreign);assert.ok(copied.cleanupWarning);await copied.retryCleanup();assert.ok(fs.existsSync(dir));
  await restarted.retryCleanup();assert.equal(fs.existsSync(dir),false);
  const fresh=new ClaudeWebSession(root);await fresh.prepare();fs.mkdirSync(file+'.tmp');
  await assert.rejects(fresh.cancel());assert.equal(closed,1);assert.ok(JSON.parse(fs.readFileSync(file)).length);
  fs.rmdirSync(file+'.tmp');await new ClaudeWebSession(root).retryCleanup();
});
async function withLockedFile(dir,run){
  const {spawn}=require('node:child_process'),{once}=require('node:events');
  const nested=path.join(dir,'Default','Network');fs.mkdirSync(nested,{recursive:true});
  const file=path.join(nested,'marker');fs.writeFileSync(file,'fixture');
  const locker=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    '$f=[IO.File]::Open($env:LOCK_FIXTURE,"Open","ReadWrite","None");try{[Console]::WriteLine("locked");[Console]::ReadLine()|Out-Null}finally{$f.Dispose()}'],
    {windowsHide:true,env:{...process.env,LOCK_FIXTURE:file},stdio:['pipe','pipe','ignore']});
  const exit=once(locker,'exit');
  try{
    const [signal]=await Promise.race([once(locker.stdout,'data'),exit]);assert.equal(String(signal).trim(),'locked');
    const before=Date.now();await run();assert.ok(Date.now()-before<10000);assert.ok(fs.existsSync(file));
  }finally{locker.stdin.end('release\n');await exit;}
}
test('Windows exclusive locks allow prompt logout, removal and switch cleanup retries',{skip:process.platform!=='win32',timeout:35000},async()=>{
  const {Accounts}=require('../dist/accounts'),root=folder();
  const cards=new Accounts(root,()=>({cancelLogin(){},async close(){}}),async()=>{},()=>{},()=>{});
  const id=cards.add('Fixture');await withLockedFile(path.join(root,id),()=>assert.rejects(cards.remove(id)));
  assert.ok(cards.has(id));await cards.remove(id);assert.ok(!cards.has(id));
  for(const swap of [false,true]){
    const saved=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid,chromeDirectory:uuid});
    const web=new ClaudeWebSession(saved),dir=path.join(saved,uuid,'chrome-login');
    await withLockedFile(dir,async()=>{
      if(!swap){await assert.rejects(web.logout());return;}
      web.pending={partition:'persist:pebble-claude-web-'+require('node:crypto').randomUUID(),
        source:{organizations:async()=>[{id:uuid}],read:async()=>({identityKey:'B'})},session:{cookies:{get:async()=>[],flushStore:async()=>{}}}};
      await web.login();assert.equal(web.account.identity,'B');
      await assert.rejects(web.retryCleanup());assert.ok(web.cleanupPending);
    });
    if(swap){await web.retryCleanup();assert.equal(web.account.identity,'B');}else await web.logout();
    assert.ok(!fs.existsSync(dir));
  }
});

test('slow logout finishes before a replacement login survives restart',async t=>{
  const root=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid});
  const web=new ClaudeWebSession(root);let release,opened=0;
  web.active={chrome:{close:()=>new Promise(resolve=>release=resolve)}};
  t.mock.method(ClaudeChromeLogin.prototype,'start',async()=>{opened++;});
  const logout=web.logout();await new Promise(r=>setImmediate(r));
  const prepare=web.prepare();await new Promise(r=>setImmediate(r));assert.equal(opened,0);
  release();await logout;await prepare;assert.equal(opened,1);
  const partition=web.pending.partition;
  web.pending={partition,source:{organizations:async()=>[{id:uuid}],read:async()=>({identityKey:'B'})},session:{cookies:{get:async()=>[],flushStore:async()=>{}}}};
  await web.login();const restarted=new ClaudeWebSession(root);assert.equal(restarted.account.identity,'B');
  await restarted.retryCleanup();assert.equal(new ClaudeWebSession(root).account.identity,'B');
});
test('cancel during previous cleanup never opens a login window',async t=>{
  const root=folder(),web=new ClaudeWebSession(root);let release,opened=0;
  t.mock.method(ClaudeChromeLogin.prototype,'start',async()=>{opened++;});
  web.queue({partition:'persist:pebble-claude-web-'+uuid});
  web.retryCleanup=()=>new Promise(r=>release=r);
  const opening=web.prepare();await web.cancel();release();await opening;
  assert.equal(opened,0);const restarted=new ClaudeWebSession(root);await restarted.retryCleanup();
  assert.equal(new ClaudeWebSession(root).cleanupPending,false);
});

for(const separate of [false,true])test('v1.34.0 cleanup without owners keeps web account and skips only unknown rows '+(separate?'separate':'primary'),async t=>{
  const {Providers}=require('../dist/providers');
  const root=folder({version:1,partition:'persist:pebble-claude-web-'+uuid,org:uuid,identity:'web-B'});
  const old=require('node:crypto').randomUUID(),partition='persist:pebble-claude-web-'+old;
  const legacy=[[partition,old],['persist:pebble-claude-web-'+require('node:crypto').randomUUID(),null]];
  const file=path.join(root,'web-quota.json.cleanup');
  fs.writeFileSync(file,JSON.stringify(legacy));fs.mkdirSync(path.join(root,old,'chrome-login'),{recursive:true});
  const web=new ClaudeWebSession(root);
  assert.equal(web.blocked,undefined);assert.ok(web.cleanupWarning);
  web.active={source:{read:async()=>({identityKey:'web-B'})}};
  const service=new Providers({close(){}},()=> 'code_assist',separate?root:undefined,web,{account:async()=>null,read:async()=>({identityKey:'local-A'})});
  assert.equal((await service.read('claude')).identityKey,'web-B');
  t.mock.method(ClaudeChromeLogin.prototype,'start',async()=>{});
  t.mock.method(ClaudeChromeLogin.prototype,'close',async()=>{});
  await web.prepare();assert.ok(web.pending);await web.cancel();await web.logout();
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),legacy);
  assert.ok(fs.existsSync(path.join(root,old)));assert.ok(new ClaudeWebSession(root).signedOut);
});
test('explicit Claude logout survives a damaged cleanup file while a never-bound card uses CLI',async()=>{
  const {Providers}=require('../dist/providers');
  for(const saved of [null,undefined]){
    const root=folder(saved);fs.writeFileSync(path.join(root,'web-quota.json.cleanup'),'[');
    const web=new ClaudeWebSession(root);let reads=0;
    const service=new Providers({close(){}},()=> 'code_assist',undefined,web,{read:async()=>{reads++;return {identityKey:'local'};}});
    if(saved===null){await assert.rejects(service.read('claude'),{code:'auth'});assert.equal(reads,0);}
    else assert.equal((await service.read('claude')).identityKey,'local');
  }
});

test('explicit removal works for damaged Claude records and preserves unowned legacy data',async t=>{
  const {Accounts}=require('../dist/accounts'),{Providers}=require('../dist/providers');
  for(const damaged of [false,true]){
    const root=folder(),create=()=>new Accounts(root,dir=>new Providers({close(){}},()=> 'code_assist',dir,new ClaudeWebSession(path.join(dir,'web-quota'))),async()=>{},()=>{},()=>{});
    const id=create().add('Fixture'),web=path.join(root,id,'web-quota'),unknown=path.join(web,uuid);
    fs.mkdirSync(unknown);
    fs.writeFileSync(path.join(web,'web-quota.json.cleanup'),damaged?'[':JSON.stringify([['persist:pebble-claude-web-'+uuid,uuid]]));
    const restored=create();await restored.remove(id);
    assert.equal(create().has(id),false);assert.equal(fs.existsSync(unknown),!damaged);
  }
});

test('a missing owner at cleanup time only skips that row and survives restart',async()=>{
  const root=folder(),web=new ClaudeWebSession(root);
  const id=()=>require('node:crypto').randomUUID();
  const partitions=[id(),id()];
  for(const value of partitions){
    fs.mkdirSync(path.join(root,value,'chrome-login'),{recursive:true});
    web.queue({partition:'persist:pebble-claude-web-'+value,chromeDirectory:value});
  }
  fs.unlinkSync(path.join(root,'web-quota.json.owner-'+partitions[0]));
  await web.retryCleanup();
  assert.ok(fs.existsSync(path.join(root,partitions[0])));assert.equal(fs.existsSync(path.join(root,partitions[1])),false);
  assert.ok(new ClaudeWebSession(root).cleanupWarning);
});

for(const link of ['plain','junction','dir'])test('explicit logout survives three restarts through '+link,async t=>{
  const {Providers}=require('../dist/providers'),root=folder(),actual=path.join(root,'data'),alias=path.join(root,'alias');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(actual,'web','primary'),{recursive:true});
  if(link!=='plain'){
    try{fs.symlinkSync(actual,alias,link);}catch(e){if(link==='dir'&&e.code==='EPERM')return t.skip('directory symlink privilege unavailable');throw e;}
  }
  const file=path.join(actual,'web','primary','web-quota.json');
  fs.writeFileSync(file,'null');
  let calls=0;
  for(let n=0;n<3;n++){
    const web=new ClaudeWebSession(path.join(link==='plain'?actual:alias,'web','primary'));
    const service=new Providers({close(){}},()=> 'code_assist',undefined,web,{read:async()=>{calls++;return {identityKey:'fixture'};}});
    assert.ok(web.signedOut);
    await assert.rejects(service.read('claude'),{code:'auth'});
    if(link!=='plain'){assert.ok(web.blocked);await assert.rejects(web.logout());}
    assert.equal(calls,0);assert.equal(fs.readFileSync(file,'utf8'),'null');
  }
});

test('an unreadable login choice never authorizes local fallback',async t=>{
  const {Providers}=require('../dist/providers'),root=folder();
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'web-quota.json'));
  const web=new ClaudeWebSession(root);let reads=0;
  const service=new Providers({close(){}},()=> 'code_assist',undefined,web,{read:async()=>{reads++;}});
  await assert.rejects(service.read('claude'),{code:'auth'});assert.equal(reads,0);
});
