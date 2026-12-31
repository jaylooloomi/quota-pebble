const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Accounts}=require('../dist/accounts'),{ProviderError}=require('../dist/model');
function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-accounts-')),services=new Map();
  const factory=dir=>{const s={dir,value:20,reads:0,signedOut:false,limited:false,read:async()=>{s.reads++;if(s.signedOut)throw new ProviderError('auth','signed out');if(s.limited)throw new ProviderError('rate_limit','cooldown',60000);return {provider:'claude',plan:'Pro',source:'fixture',windows:[{id:'seven_day',label:'每週',usedPercent:s.value,resetsAt:'2099-01-01T00:00:00Z'}]};},login:async(_id,_open,progress)=>{progress({codeRequired:true});s.signedOut=false;},submitCode:()=>{s.submitted=true;},cancelLogin:()=>{s.cancelled=true;},logout:async()=>{s.signedOut=true;},close:()=>{s.closed=true;}};services.set(path.basename(dir),s);return s;};
  const create=()=>new Accounts(root,factory,async()=>{},()=>{},()=>{});return {root,services,create,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('independent Claude profiles poll in parallel and preserve per-account settings across restart',async()=>{
  const f=fixture();let a=f.create();try{
    const x=a.add('Claude 工作'),y=a.add('Claude 個人');assert.notEqual(x,y);assert.notEqual(f.services.get(x).dir,f.services.get(y).dir);
    assert.throws(()=>a.add('Claude 工作'));
    f.services.get(x).value=12;f.services.get(y).value=45;await a.tick();
    let state=a.snapshot();assert.equal(state.providers[x].reading.windows[0].usedPercent,12);assert.equal(state.providers[y].reading.windows[0].usedPercent,45);
    assert.equal(state.reservePercent[x],10);assert.equal(state.reservePercent[y],10);
    assert.throws(()=>a.rename(x,''));assert.throws(()=>a.rename(x,'Claude 個人'));assert.throws(()=>a.rename('../outside','改名'));
    a.rename(x,'工作改名');assert.equal(a.snapshot().accounts.find(p=>p.id===x).label,'工作改名');
    a.patch({reservePercent:{[x]:20,[y]:-1},visible:{[y]:false},paceWindows:{[x]:'seven_day'}});a.close();a=f.create();state=a.snapshot();
    assert.equal(state.accounts.find(p=>p.id===x).label,'工作改名');
    assert.equal(state.accounts.length,2);assert.equal(state.reservePercent[x],20);assert.equal(state.reservePercent[y],10);assert.equal(state.visible[y],false);assert.equal(state.paceWindows[x],'seven_day');
    await a.login(x);a.submit(x,'TEST');await a.reopen(x);a.cancel(x);assert.equal(f.services.get(x).submitted,true);assert.equal(f.services.get(x).cancelled,true);
    await a.logout(x);assert.equal(a.snapshot().providers[x].reading,null);assert.equal(a.snapshot().enabled[x],false);assert.equal(a.snapshot().enabled[y],true);
    await a.tick(true);assert.equal(a.snapshot().providers[x].reading,null);await a.login(x);assert.equal(a.snapshot().enabled[x],true);
    await a.remove(x);assert.equal(a.has(x),false);assert.equal(fs.existsSync(f.services.get(x).dir),false);assert.equal(a.has(y),true);
    assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(path.join(f.root,'accounts.json'),'utf8'))).includes('accessToken'),false);
  }finally{a.close();f.cleanup();}
});
test('rate limits remain isolated per account and survive restarting monitoring',async()=>{
  const f=fixture();let a=f.create();try{
    const x=a.add('limited'),y=a.add('working');f.services.get(x).limited=true;await a.tick();
    assert.equal(a.snapshot().providers[x].status,'unavailable');assert.equal(a.snapshot().providers[y].status,'ready');
    a.close();a=f.create();await a.tick(true);assert.equal(f.services.get(x).reads,0);assert.equal(f.services.get(y).reads,1);
    a.patch({enabled:{[y]:false}});assert.equal(a.snapshot().enabled[y],false);
  }finally{a.close();f.cleanup();}
});
test('legacy added accounts migrate five percent once while explicit later choices persist',()=>{
  const f=fixture();let a=f.create();try{
    const x=a.add('old'),y=a.add('custom');a.patch({reservePercent:{[x]:5,[y]:20}});a.close();
    const file=path.join(f.root,'accounts.json'),saved=JSON.parse(fs.readFileSync(file,'utf8'));for(const p of saved)delete p.reserveDefaultsVersion;fs.writeFileSync(file,JSON.stringify(saved));
    a=f.create();assert.equal(a.snapshot().reservePercent[x],10);assert.equal(a.snapshot().reservePercent[y],20);
    a.patch({reservePercent:{[x]:5}});a.close();a=f.create();assert.equal(a.snapshot().reservePercent[x],5);
    const added=a.add('new');assert.equal(a.snapshot().reservePercent[added],10);
  }finally{a.close();f.cleanup();}
});
test('profile input never chooses arbitrary filesystem paths',async()=>{
  const f=fixture();let a=f.create();try{
    for(const value of ['',null,'x'.repeat(25),'bad\nname'])assert.throws(()=>a.add(value));
    assert.equal(a.has('../outside'),false);await assert.rejects(a.remove('../outside'));
    a.close();fs.writeFileSync(path.join(f.root,'accounts.json'),JSON.stringify([{id:'../outside',label:'evil'},{id:'claude-account-00000000-0000-0000-0000-000000000000',label:''}]));a=f.create();assert.equal(a.snapshot().accounts.length,0);
  }finally{a.close();f.cleanup();}
});

test('automatic web login re-enables a signed-out independent card across restart',async t=>{
  const f=fixture();t.after(f.cleanup);
  const a=f.create(),id=a.add('Fixture'),service=f.services.get(id);
  await a.logout(id);
  Object.assign(service,{usesClaudeWeb:true,prepareClaudeWeb:async()=>true,waitClaudeWeb:async()=>{},value:65});
  await a.prepareLogin(id);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(a.snapshot().enabled[id],true);
  assert.equal(a.snapshot().providers[id].reading.windows[0].usedPercent,65);
  await a.close();const restarted=f.create();await restarted.tick();
  assert.equal(restarted.snapshot().providers[id].status,'ready');
});

for(const cancel of [false,true])test('independent card waits for logout before '+(cancel?'cancel':'automatic sign-in'),async t=>{
  const f=fixture();t.after(f.cleanup);
  const a=f.create(),id=a.add('Fixture'),s=f.services.get(id);let finish,opened=0;
  Object.assign(s,{usesClaudeWeb:true,logout:()=>new Promise(r=>finish=r),prepareClaudeWeb:async()=>{opened++;return true;},waitClaudeWeb:async()=>{}});
  const logout=a.logout(id),opening=a.prepareLogin(id);
  await new Promise(r=>setImmediate(r));assert.equal(opened,0);
  if(cancel)await a.cancel(id);
  finish();await logout;await opening;await new Promise(r=>setImmediate(r));
  assert.equal(opened,cancel?0:1);
  assert.equal(a.snapshot().enabled[id],!cancel);
  await a.close();assert.equal(f.create().snapshot().enabled[id],!cancel);
});

for(const kind of ['codex','gemini']){
  test(kind+' waits for sign-out, supports cancellation and resumes after restart',async t=>{
    const f=fixture();t.after(f.cleanup);
    const a=f.create(),id=a.add('Fixture',kind),s=f.services.get(id);let finish,opens=0;
    Object.assign(s,{login:async()=>{opens++;},logout:()=>new Promise(r=>finish=r)});
    const logout=a.logout(id),waiting=a.prepareLogin(id);
    assert.equal(a.snapshot().auth[id].phase,'waiting');
    await a.cancel(id);finish();await Promise.all([logout,waiting]);assert.equal(opens,0);
    assert.equal(a.snapshot().enabled[id],false);
    await a.prepareLogin(id);assert.equal(opens,1);
    assert.equal(a.snapshot().providers[id].status,'ready');
    await a.close();const next=f.create();await next.tick();
    assert.equal(next.snapshot().providers[id].status,'ready');
  });
  test(kind+' rejects late quota after sign-in and retains removal retry across restart',async t=>{
    const f=fixture();t.after(f.cleanup);
    const a=f.create(),id=a.add('Fixture',kind),s=f.services.get(id);
    let release;
    s.read=()=>new Promise(r=>release=r);
    const old=a.tick();s.read=async()=>{throw new ProviderError('network','offline');};
    const login=a.prepareLogin(id);
    release({provider:kind,identityKey:'A',windows:[{usedPercent:25}]});
    await Promise.all([old,login]);assert.equal(a.snapshot().providers[id].reading,null);
    const locked=t.mock.method(fs.promises,'rm',async()=>{throw Error('busy');});
    await assert.rejects(a.remove(id));assert.ok(a.snapshot().accounts[0].removing);
    locked.mock.restore();const next=f.create();assert.ok(next.snapshot().accounts[0].removing);
    await next.remove(id);assert.equal(f.create().has(id),false);
  });
}

for(const kind of ['codex','gemini']){
  test(kind+' isolates a redirected home and observes cooldown with no reading',async t=>{
    const f=fixture();t.after(f.cleanup);
    const cards=f.create(),id=cards.add('Fixture',kind),other=cards.add('Other',kind);
    const s=f.services.get(id);
    s.limited=true;
    await cards.tick();
    for(let n=0;n<7;n++)await cards.tick(true);
    assert.equal(s.reads,1);assert.equal(cards.snapshot().providers[id].reading,null);
    await cards.close();
    const outside=fs.mkdtempSync(path.join(os.tmpdir(),'isolated-'));
    t.after(()=>fs.rmSync(outside,{recursive:true,force:true}));
    fs.rmdirSync(s.dir);fs.symlinkSync(outside,s.dir,'junction');
    f.services.delete(id);
    const restarted=f.create();await restarted.tick();
    assert.ok(restarted.snapshot().accounts.find(a=>a.id===id).blocked);
    assert.equal(restarted.snapshot().providers[other].status,'ready');
    assert.equal(f.services.has(id),false);await assert.rejects(restarted.remove(id));
    assert.deepEqual(fs.readdirSync(outside),[]);
  });
}
