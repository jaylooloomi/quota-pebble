const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {AgyAccount,CodexAccount,agySignInAnswer,agySignInLink}=require('../dist/separate-accounts'),{separateEnvironment}=require('../dist/cli');
const {Accounts}=require('../dist/accounts');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'separate-')),remove=dir=>fs.promises.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100});
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
const agy=(home,env={},timeouts)=>new AgyAccount(home,()=>({file:process.execPath,args:[path.join(__dirname,'fixtures/agy-login.cjs')],env:{...process.env,GEMINI_API_KEY:'main',...env}}),timeouts);
const codex=(home,starts,finish='')=>new CodexAccount(home,()=>({file:process.execPath,args:[path.join(__dirname,'fixtures/codex-login.cjs')],env:{...process.env,OPENAI_API_KEY:'main',STARTS:starts,FINISH:finish}}));
const token=home=>path.join(home,'.gemini/antigravity-cli/antigravity-oauth-token');
// Signs in and answers with this code as soon as agy asks for one.
const signIn=(account,code,opened=[])=>account.login('gemini',async url=>{opened.push(url);},p=>{if(p.codeRequired)account.submitCode('gemini',code);});
test('a separate home replaces every spelling of the main one',()=>{
  assert.deepEqual(separateEnvironment({UserProfile:'main',Path:'p',openai_api_key:'k'},['OPENAI_API_KEY'],{USERPROFILE:'own'}),{Path:'p',USERPROFILE:'own'});
});
test('only the official Google sign-in is opened, and it asks which account',()=>{
  const link='https://accounts.google.com/o/oauth2/auth?prompt=consent&response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=s';
  assert.equal(new URL(agySignInLink('  '+link+'  ')).searchParams.get('prompt'),'select_account consent');
  for(const bad of [link.replace('accounts.google.com','accounts.google.com.evil.test'),link.replace('antigravity.google','evil.test'),link.replace('https:','http:'),link+'&redirect_uri=https%3A%2F%2Fevil.test',link.replace('&state=s',''),'see '+link])assert.equal(agySignInLink(bad),null,bad);
  assert.equal(agySignInAnswer(' 4/abc_- '),'4/abc_-');assert.ok(agySignInAnswer('https://antigravity.google/oauth-callback?code=4%2Fabc&state=s'));
  for(const bad of ['','a\nb','a b','https://evil.test/?code=a','https://antigravity.google/oauth-callback?error=x',null])assert.equal(agySignInAnswer(bad),null);
});
test('two Antigravity accounts sign in and show their own quota',async()=>{
  const homes=[temp(),temp()],[a,b]=homes.map(home=>agy(home)),opened=[];
  try{
    await assert.rejects(a.read('gemini'),{code:'auth'});
    await Promise.all([signIn(a,'20',opened),signIn(b,'70',opened)]);assert.equal(opened.length,2);
    assert.deepEqual((await Promise.all([a.read('gemini'),b.read('gemini')])).map(r=>Math.round(r.windows[0].usedPercent)),[20,70]);
    await a.logout();await assert.rejects(a.read('gemini'),{code:'auth'});assert.ok(await b.read('gemini'));
  }finally{await Promise.all(homes.map(remove));}
});
test('changing the Antigravity account keeps the old login until the new one is there',async()=>{
  const home=temp(),a=agy(home,{},{login:20000,code:300});
  try{
    await signIn(a,'20');
    await assert.rejects(signIn(a,'bad'),{message:'授權碼不正確或已過期，請重新登入'});assert.equal(fs.readFileSync(token(home),'utf8'),'20');
    await assert.rejects(signIn(a,'slow'),{message:/逾時/});assert.equal(fs.readFileSync(token(home),'utf8'),'20');
    await assert.rejects(a.login('gemini',async()=>{a.cancelLogin();}),{message:'登入已取消'});assert.equal(fs.readFileSync(token(home),'utf8'),'20');
    await signIn(a,'30');assert.equal(fs.readFileSync(token(home),'utf8'),'30');assert.deepEqual(fs.readdirSync(path.dirname(token(home))),['antigravity-oauth-token']);
    // Pebble ended while a sign-in was open.
    fs.renameSync(token(home),token(home)+'.kept');assert.equal(Math.round((await agy(home).read('gemini')).windows[0].usedPercent),30);
  }finally{await remove(home);}
});
test('signing out or in again waits for a running read, which could bring the old login back',async()=>{
  const home=temp(),mark=path.join(temp(),'mark'),started=async()=>{while(!fs.existsSync(mark))await new Promise(r=>setTimeout(r,20));};
  try{
    await signIn(agy(home),'20');const a=agy(home,{SLOW:mark});
    let reading=a.read('gemini');await started();const change=signIn(a,'30');await Promise.all([reading,change]);assert.equal(fs.readFileSync(token(home),'utf8'),'30');
    fs.rmSync(mark);reading=a.read('gemini');await started();await Promise.all([a.logout(),reading]);assert.equal(fs.existsSync(token(home)),false);
  }finally{await remove(home);}
});
test('each Antigravity sign-in has its own identity, so usage of two accounts is never mixed',async()=>{
  const home=temp(),a=agy(home),identity=async x=>(await x.read('gemini')).identityKey;
  try{
    await signIn(a,'20');const first=await identity(a);assert.ok(first);assert.equal(await identity(agy(home)),first);
    await assert.rejects(signIn(a,'bad'));assert.equal(await identity(a),first);
    await signIn(a,'30');assert.notEqual(await identity(a),first);
  }finally{await remove(home);}
});
test('closing an Antigravity account waits until its programs have ended',async()=>{
  const home=temp(),mark=path.join(temp(),'mark'),started=async()=>{while(!fs.existsSync(mark))await new Promise(r=>setTimeout(r,20));};
  try{
    await signIn(agy(home),'20');const a=agy(home,{SLOW:mark,STUBBORN:'1'});let ended=0;const count=()=>{ended++;};
    a.read('gemini').then(count,count);await started();await a.close();assert.equal(ended,1);
    const login=a.login('gemini',async()=>{void a.close();});
    await assert.rejects(login,{message:'登入已取消'});await a.close();assert.equal(fs.readFileSync(token(home),'utf8'),'20');
  }finally{await remove(home);}
});
test('an agy that cannot sign in says to update it, and an unasked code is refused',async()=>{
  const home=temp(),a=agy(home,{NO_LINK:'1'});
  try{await assert.rejects(signIn(a,'1'),{code:'missing_cli'});assert.throws(()=>a.submitCode('gemini','1'));await assert.rejects(new AgyAccount(home,()=>null).login('gemini',async()=>{}),{code:'missing_cli'});}finally{await remove(home);}
});
test('two Codex accounts sign in, show their own quota and leave no program behind',async()=>{
  const homes=[temp(),temp()],starts=path.join(temp(),'starts'),[a,b]=[codex(homes[0],starts,'aa'),codex(homes[1],starts,'bbbbb')];
  try{
    await assert.rejects(a.read('codex'),{code:'auth'});assert.equal(fs.existsSync(starts),false,'nothing starts without a login');
    const opened=[];await Promise.all([a,b].map(x=>x.login('codex',async url=>{opened.push(url);})));assert.equal(opened.length,2);
    const [ra,rb]=await Promise.all([a.read('codex'),b.read('codex')]);assert.deepEqual([ra.windows[0].usedPercent,rb.windows[0].usedPercent],[2,5]);assert.notEqual(ra.identityKey,rb.identityKey);
    await a.logout();await assert.rejects(a.read('codex'),{code:'auth'});assert.ok(await b.read('codex'));
    const pids=fs.readFileSync(starts,'utf8').trim().split('\n').map(Number);
    for(let i=0;i<30&&pids.some(alive);i++)await new Promise(r=>setTimeout(r,100));
    assert.deepEqual(pids.filter(alive),[]);
  }finally{await Promise.all(homes.map(remove));}
});
test('a Codex sign-in can be cancelled and started again',async()=>{
  const home=temp(),starts=path.join(temp(),'starts'),a=codex(home,starts);
  try{
    for(let i=0;i<2;i++)await assert.rejects(a.login('codex',async()=>{setTimeout(()=>a.cancelLogin(),20);}),{message:'登入已取消'});
    const closing=a.login('codex',async()=>{void a.close();});await assert.rejects(closing);
  }finally{await remove(home);}
});
test('accounts of every service keep their own kind, folder and login across restarts',async()=>{
  const root=temp(),made=[],factory=(dir,kind)=>{const s={dir,kind,read:async id=>{assert.equal(id,kind);s.reads=(s.reads??0)+1;return {provider:kind,plan:null,source:'x',windows:[{id:'w',label:'w',usedPercent:made.indexOf(s)+1,resetsAt:null}]};},login:async(id,open)=>{assert.equal(id,kind);if(s.hold)await s.hold;},submitCode(id){s.code=id;},cancelLogin(id){s.cancelled=id;},logout:async id=>{s.out=id;},close:async()=>{}};made.push(s);return s;};
  const create=()=>new Accounts(root,factory,async()=>{},()=>{},()=>{});let a=create();
  try{
    const ids=['claude','codex','gemini'].map(kind=>a.add('My '+kind,kind));assert.throws(()=>a.add('x','other'));
    await a.tick();let s=a.snapshot();
    assert.deepEqual(s.accounts.map(x=>[x.id.split('-')[0],x.provider]),[['claude','claude'],['codex','codex'],['gemini','gemini']]);
    assert.deepEqual(ids.map(id=>[s.providers[id].provider,s.providers[id].reading.windows[0].usedPercent]),[['claude',1],['codex',2],['gemini',3]]);
    let release;made[2].hold=new Promise(r=>release=r);const login=a.prepareLogin(ids[2]);assert.equal(a.snapshot().auth[ids[2]].pending,true);
    const before=made[2].reads;await a.tick(true);assert.equal(made[2].reads,before,'not read while signing in');
    a.submit(ids[2],'c');a.cancel(ids[2]);assert.deepEqual([made[2].code,made[2].cancelled],['gemini','gemini']);release();await login;assert.equal(a.snapshot().auth[ids[2]].phase,'ready');
    await assert.rejects(a.hello(ids[1],root));await a.logout(ids[1]);assert.equal(made[1].out,'codex');assert.equal(a.snapshot().enabled[ids[1]],false);
    await a.close();a=create();assert.deepEqual(a.snapshot().accounts.map(x=>x.provider),['claude','codex','gemini']);
    await a.remove(ids[2]);assert.equal(fs.existsSync(path.join(root,ids[2])),false);
  }finally{await a.close();await remove(root);}
});

test('Antigravity can retry locked recovery without losing its active login',async t=>{
  const home=temp();t.after(()=>remove(home));
  const current=token(home),kept=current+'.kept';
  fs.mkdirSync(path.dirname(current),{recursive:true});
  fs.writeFileSync(current,'fixture');fs.writeFileSync(kept,'fixture');
  const next=require('node:crypto').randomUUID();
  fs.writeFileSync(path.join(home,'sign-in-id'),next);
  fs.writeFileSync(path.join(home,'sign-in-switch.json'),JSON.stringify({next,previous:[path.basename(current)]}));
  const locked=t.mock.method(fs,'rmSync',()=>{throw Error('busy');});
  const account=agy(home);
  assert.ok(account.cleanupPending);assert.ok(account.bound);
  await assert.rejects(account.retryCleanup());locked.mock.restore();
  await account.retryCleanup();assert.equal(account.cleanupPending,false);
  assert.ok(fs.existsSync(current));assert.equal(fs.existsSync(kept),false);
  await account.logout();assert.equal(account.bound,false);
});
test('Codex logout can be retried if the server left the login in place',async t=>{
  const home=temp();t.after(()=>remove(home));
  const file=path.join(home,'auth.json');fs.writeFileSync(file,'{}');
  const account=new CodexAccount(home,()=>{throw Error('fixture only');});
  account.rpc.call=async()=>({});
  await assert.rejects(account.logout(),{code:'auth'});assert.ok(account.bound);
  account.rpc.call=async()=>{fs.unlinkSync(file);};
  await account.logout();assert.equal(account.bound,false);
});

test('a locked Antigravity backup cannot undo a completed switch or revive the old login',async t=>{
  const home=temp();t.after(()=>remove(home));
  const account=agy(home);await signIn(account,'20');
  const original=fs.rmSync;
  const locked=t.mock.method(fs,'rmSync',(file,...args)=>{
    if(String(file).endsWith('.kept'))throw Error('busy');
    return original(file,...args);
  });
  await signIn(account,'70');assert.ok(account.cleanupPending);
  assert.equal(Math.round((await account.read('gemini')).windows[0].usedPercent),70);
  await assert.rejects(account.logout());
  locked.mock.restore();
  const recovered=agy(home);
  assert.equal(Math.round((await recovered.read('gemini')).windows[0].usedPercent),70);
  await recovered.logout();assert.equal(agy(home).bound,false);
});

test('legacy interrupted Antigravity switch never attributes B to A',async t=>{
  const home=temp();t.after(()=>remove(home));await signIn(agy(home),'15');
  const id=path.join(home,'sign-in-id'),old=fs.readFileSync(id,'utf8');
  fs.renameSync(token(home),token(home)+'.kept');fs.writeFileSync(token(home),'85');
  const reading=await agy(home).read('gemini');
  assert.equal(Math.round(reading.windows[0].usedPercent),15);
  assert.ok(reading.identityKey);assert.notEqual(reading.identityKey,old);
});
for(const phase of ['registered','backup','new-login','identity-temp','committed','backup-deleted']){
  test('Antigravity restart at '+phase+' keeps login and identity together',async t=>{
    const home=temp();t.after(()=>remove(home));
    const id=path.join(home,'sign-in-id'),journal=path.join(home,'sign-in-switch.json');
    const old=require('node:crypto').randomUUID(),next=require('node:crypto').randomUUID();
    const live=token(home),backup=live+'.kept';
    fs.mkdirSync(path.dirname(live),{recursive:true});fs.writeFileSync(id,old);fs.writeFileSync(live,'15');
    fs.writeFileSync(journal,JSON.stringify({next,previous:[path.basename(live)]}));
    if(phase!=='registered')fs.renameSync(live,backup);
    if(!['registered','backup'].includes(phase))fs.writeFileSync(live,'85');
    if(phase==='identity-temp')fs.writeFileSync(id+'.tmp',next);
    const committed=['committed','backup-deleted'].includes(phase);
    if(committed)fs.writeFileSync(id,next);
    if(phase==='backup-deleted')fs.unlinkSync(backup);
    for(let n=0;n<2;n++){
      const account=agy(home);assert.equal(account.cleanupPending,false);
      assert.equal(fs.existsSync(journal),false);
      assert.equal(fs.readFileSync(id,'utf8'),committed?next:old);
      assert.ok(fs.readFileSync(live,'utf8')===(committed?'85':'15'));
      assert.equal(fs.existsSync(backup),false);
    }
  });
}

test('Codex queues sign-out behind a running quota read',async t=>{
  const home=temp();t.after(()=>remove(home));
  const file=path.join(home,'auth.json');fs.writeFileSync(file,'{}');
  const account=new CodexAccount(home,()=>{throw Error('fixture only');});
  let release,loggedOut=false;
  account.usage.read=()=>new Promise(resolve=>release=resolve);
  account.rpc.call=async()=>{loggedOut=true;fs.unlinkSync(file);};
  const reading=account.read('codex');await new Promise(r=>setImmediate(r));
  const logout=account.logout();await new Promise(r=>setImmediate(r));
  assert.equal(loggedOut,false);release({});await Promise.all([reading,logout]);assert.ok(loggedOut);
});
test('late Antigravity URL after cancel does not open a browser',async t=>{
  const {EventEmitter}=require('node:events'),{PassThrough}=require('node:stream');
  const home=temp();t.after(()=>remove(home));
  const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),kill(){}});
  t.mock.method(require('node:child_process'),'spawn',()=>child);
  const account=agy(home);let opens=0;
  const result=account.signIn({file:'fixture',args:[],env:{}},async()=>{opens++;},()=>{});
  account.cancelLogin();
  child.stdout.write('https://accounts.google.com/o/oauth2/auth?response_type=code&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=s\n');
  child.emit('exit',1);await assert.rejects(result,{code:'auth'});assert.equal(opens,0);
});
test('identity rename failure restores previous Antigravity login and identity',async t=>{
  const home=temp();t.after(()=>remove(home));const account=agy(home);
  await signIn(account,'15');const old=(await account.read('gemini')).identityKey;
  const rename=fs.renameSync;
  const locked=t.mock.method(fs,'renameSync',(from,to)=>{
    if(to===path.join(home,'sign-in-id'))throw Error('interrupted');
    return rename(from,to);
  });
  await assert.rejects(signIn(account,'85'));locked.mock.restore();
  const reading=await agy(home).read('gemini');assert.equal(reading.identityKey,old);
  assert.equal(Math.round(reading.windows[0].usedPercent),15);
});

test('legacy partial switch preserves both files across restarts in either order',async t=>{
  for(const reverse of [false,true]){
    const home=temp();t.after(()=>remove(home));
    const one=token(home),two=one+'-unified';fs.mkdirSync(path.dirname(one),{recursive:true});
    fs.writeFileSync(one+(reverse?'':'.kept'),'15');fs.writeFileSync(two+(reverse?'.kept':''),'25');
    for(let i=0;i<2;i++){
      assert.equal(agy(home).cleanupPending,false);
      assert.ok(fs.readFileSync(one,'utf8')==='15'&&fs.readFileSync(two,'utf8')==='25');
    }
  }
});
test('damaged or contradictory switch records preserve logins and explain recovery',async t=>{
  for(const variant of ['syntax','unexpected','edited']){
    const home=temp();t.after(()=>remove(home));
    const file=token(home),journal=path.join(home,'sign-in-switch.json');
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'15');
    if(variant==='edited')agy(home).setAside();
    const record=variant==='edited'?JSON.parse(fs.readFileSync(journal,'utf8')):{previous:[]};
    record.next=require('node:crypto').randomUUID();
    fs.writeFileSync(journal,variant==='syntax'?'[':JSON.stringify(record));
    const account=agy(home);
    assert.ok(account.cleanupPending);assert.match(account.cleanupWarning,/損壞/);
    await assert.rejects(signIn(account,'25'),/損壞/);
    assert.ok(fs.readFileSync(file+(variant==='edited'?'.kept':''),'utf8')==='15');
    await account.logout('gemini');assert.ok(!fs.existsSync(journal));
  }
});
test('locked Antigravity login gives actionable message and preserves the original',async t=>{
  const home=temp();t.after(()=>remove(home));const file=token(home);
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'15');
  const rename=fs.renameSync;
  t.mock.method(fs,'renameSync',(from,to)=>{if(from===file)throw Object.assign(Error(),{code:'EBUSY'});return rename(from,to);});
  await assert.rejects(signIn(agy(home),'25'),/解除鎖定/);
  assert.ok(fs.readFileSync(file,'utf8')==='15');
});
test('two Antigravity folders with one Google account are recognised as the same',async()=>{
  const homes=[temp(),temp(),temp()],accounts=homes.map(home=>agy(home));
  try{
    await Promise.all(accounts.map((a,i)=>signIn(a,['20','20','30'][i])));
    const [a,b,c]=await Promise.all(accounts.map(x=>x.read('gemini')));
    assert.ok(a.accountKey);assert.equal(a.accountKey,b.accountKey);assert.notEqual(a.accountKey,c.accountKey);
    assert.notEqual(a.identityKey,b.identityKey,'their history stays apart');
  }finally{await Promise.all(homes.map(remove));}
});
