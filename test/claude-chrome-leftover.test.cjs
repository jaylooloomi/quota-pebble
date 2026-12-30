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
  const a=prepare();await web.login();const b=prepare();await web.login();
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