const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {AgyUsage}=require('../dist/agy-usage'),{Antigravity,parseAntigravitySummary}=require('../dist/antigravity'),{ProviderError}=require('../dist/model'),{headlineWindow}=require('../src/ui/presentation'),{Poller}=require('../dist/poller');
const agy=(kind,timeout,env={},signedIn)=>{const usage=new AgyUsage(()=>({file:process.execPath,args:[path.join(__dirname,'fixtures/agy.cjs'),kind],env:{...process.env,...env}}),timeout,signedIn);return {read:()=>usage.read(parseAntigravitySummary)};};
test('agy usage gives every group, with the Gemini pool as the main number',async()=>{
  const r=await agy('ok').read();
  assert.deepEqual(r.windows.map(w=>[w.id,w.usedPercent,w.resetsAt,!!w.scoped]),[['antigravity-group-gemini-weekly',24.08,'2027-01-04T16:32:07.000Z',false],['antigravity-group-gemini-5h',0,null,false],['antigravity-group-3p-weekly',90,null,true]]);
  assert.equal(headlineWindow(r.windows).usedPercent,24.08);assert.match(r.windows[0].label,/每週/);
});
test('a missing or old agy is never asked for usage',async()=>{
  assert.equal(await new AgyUsage(()=>null).read(),null);
  await assert.rejects(agy('old').read(),{code:'missing_cli'});await assert.rejects(agy('noversion').read(),{code:'network'});
});
test('agy is not started without a login, and never again after it asked a model',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agy-')),count=()=>fs.readdirSync(dir).length;
  assert.equal(await agy('model',undefined,{CALLS_DIR:dir},async()=>false).read(),null);assert.equal(count(),0);
  const asked=agy('model',undefined,{CALLS_DIR:dir});assert.equal(await asked.read(),null);assert.equal(count(),1);
  assert.equal(await asked.read(),null);assert.equal(count(),1);
});
test('agy failures say whether to sign in, wait or retry, without leaking its text',async()=>{
  await Promise.all([['not logged into Antigravity','auth'],['AGY_ERROR: {"status":"UNAUTHENTICATED"}','auth'],['AGY_ERROR: {"error_code":429}','rate_limit'],['AGY_ERROR: {"status":"PERMISSION_DENIED"}','schema'],['AGY_ERROR: {"error_code":503}','network'],['Please sign in to view account usage','network'],['No quota summary is available for this account','schema'],['strange','network'],['empty','schema']].map(([text,code])=>
    assert.rejects(agy(text).read(),e=>{assert.equal(e.code,code,text);assert.doesNotMatch(e.message,/example|strange/);return true;})));
});
test('a hanging agy is stopped',async()=>{const start=Date.now();await assert.rejects(agy('hang',3000).read(),{code:'network'});assert.ok(Date.now()-start<9000);});
test('programs agy leaves behind are closed, even while they hold its output open',async()=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'agy-')),'pid');await agy('leftover',20000,{LEFTOVER_FILE:file}).read();
  const pid=Number(fs.readFileSync(file,'utf8')),alive=()=>{try{process.kill(pid,0);return true;}catch{return false;}};
  for(let i=0;i<20&&alive();i++)await new Promise(r=>setTimeout(r,100));
  try{assert.equal(alive(),false);}finally{if(alive())process.kill(pid);}
});

const reading={provider:'gemini',plan:null,windows:[{id:'x',label:'x',usedPercent:1,resetsAt:null}],source:'agy'};
const local={groups:[{displayName:'Gemini Models',buckets:[{bucketId:'gemini-weekly',window:'weekly',remainingFraction:.6}]}]};
const make=(answer,candidates=[{pid:1,token:'t',ports:[1]}])=>{let asked=0;const a=new Antigravity(async()=>{asked++;return candidates;},async(_c,_p,method)=>{if(method==='RetrieveUserQuotaSummary')return local;throw Error();},{read:async()=>{if(answer instanceof Error)throw answer;return answer;}});return {a,asked:()=>asked};};
test('agy comes first and the local service is the backup',async()=>{
  const first=make(reading);assert.equal((await first.a.read()).source,'agy');assert.equal(first.asked(),0);
  for(const answer of [null,new ProviderError('missing_cli','old'),new ProviderError('auth','out'),new ProviderError('network','x')])
    assert.equal((await make(answer).a.read()).windows[0].usedPercent,40);
});
test('a rate limit is not worked around, and agy explains the failure when both fail',async()=>{
  const limited=make(new ProviderError('rate_limit','x',5));await assert.rejects(limited.a.read(),{code:'rate_limit'});assert.equal(limited.asked(),0);
  await assert.rejects(make(new ProviderError('network','from agy'),[]).a.read(),{message:'from agy'});
  await assert.rejects(make(null,[]).a.read(),{code:'auth'});
});
test('a slow automatic pace does not hold back a manual refresh',async()=>{
  let now=1e12,calls=0;const p=new Poller(async()=>{calls++;return reading;},()=>{},()=>now);p.setMinimumInterval('gemini',900000,false);
  await p.refresh('gemini');now+=600000;await p.refresh('gemini');assert.equal(calls,1);
  await p.refresh('gemini',true);assert.equal(calls,2);now+=9000;await p.refresh('gemini',true);assert.equal(calls,2);now+=2000;await p.refresh('gemini',true);assert.equal(calls,3);
});

const app=(email,calls={n:0})=>[async()=>[{pid:1,token:'t',ports:[1]}],async(_c,_p,method)=>{calls.n++;if(typeof email.value==='object')throw email.value;return method==='GetUserStatus'?{userStatus:{email:email.value}}:{groups:[{displayName:'Gemini Models',buckets:[{bucketId:'gemini-weekly',window:'weekly',remainingFraction:.5}]}]};}];
const fake=(result,shared=false)=>({asked:0,sharedLogin:()=>shared,async read(){this.asked++;if(result instanceof Error)throw result;return result;}});
const fromAgy={provider:'gemini',plan:null,source:'agy',windows:[]};
test('switching accounts waits for another account even when only agy was read before',async()=>{
  const email={value:'old@example.test'},adapter=new Antigravity(...app(email),fake(fromAgy));
  await adapter.read();adapter.beginSwitch();
  await assert.rejects(adapter.read(),e=>e.code==='auth');assert.equal(adapter.waitingForAccount,true);
  email.value='new@example.test';assert.ok(await adapter.read());assert.equal(adapter.waitingForAccount,false);
});
test('signing out in the app first counts as leaving the old account',async()=>{
  const email={value:undefined},adapter=new Antigravity(...app(email),fake(fromAgy));adapter.beginSwitch();
  await assert.rejects(adapter.read(),e=>e.code==='auth');email.value='new@example.test';assert.ok(await adapter.read());assert.equal(adapter.waitingForAccount,false);
});
test('waiting for another account ends after ten minutes',async()=>{
  let now=0;const adapter=new Antigravity(async()=>[],undefined,fake(fromAgy),()=>now);adapter.beginSwitch();
  await assert.rejects(adapter.read());now=600001;assert.equal(adapter.waitingForAccount,false);await assert.rejects(adapter.read());assert.equal(adapter.preferApp,true);
});
test('after a switch agy is asked only when it shares the login of the app',async()=>{
  for(const shared of [false,true]){
    const email={value:'old@example.test'},usage=fake(fromAgy,shared),adapter=new Antigravity(...app(email),usage);
    adapter.beginSwitch();await assert.rejects(adapter.read());email.value='new@example.test';await adapter.read();
    const asked=usage.asked;assert.equal((await adapter.read()).source==='agy',shared);assert.equal(usage.asked>asked,shared);
  }
});
test('connecting stops at a rate limit, and agy itself waits until the limit has passed',async()=>{
  const limited=fake(new ProviderError('rate_limit','r',900000));
  await assert.rejects(new Antigravity(async()=>[],undefined,limited).connect(),e=>e.code==='rate_limit');assert.equal(limited.asked,1);
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'agy-')),usage=agy('limited',undefined,{CALLS_DIR:dir});
  for(let i=0;i<2;i++)await assert.rejects(usage.read(),e=>e.code==='rate_limit'&&e.retryAfterMs>800000);assert.equal(fs.readdirSync(dir).length,1);
});

test('a status that fails while the app starts says nothing about the account',async()=>{
  const [find,status]=app({value:'old@example.test'});let broken=true;
  const adapter=new Antigravity(find,async(c,p,method)=>{if(broken&&method==='GetUserStatus')throw Error('starting');return status(c,p,method);},fake(fromAgy));adapter.beginSwitch();
  await assert.rejects(adapter.read());broken=false;await assert.rejects(adapter.read());assert.equal(adapter.waitingForAccount,true);
});
test('an app that is signed out and has no quota still counts as leaving the old account',async()=>{
  const [find,status]=app({value:'new@example.test'});let signedOut=true;
  const adapter=new Antigravity(find,async(c,p,method)=>{if(signedOut){if(method==='GetUserStatus'||!method)return {};throw Error('no quota');}return status(c,p,method);},fake(fromAgy));adapter.beginSwitch();
  await assert.rejects(adapter.read());signedOut=false;assert.ok(await adapter.read());assert.equal(adapter.waitingForAccount,false);
});
test('the choice for the account of the app is kept, and connecting respects it',async()=>{
  const usage=fake(fromAgy);let saved=0;const first=new Antigravity(...app({value:'new@example.test'}),usage);first.onPreferApp=()=>saved++;
  first.beginSwitch();first.identity='old@example.test';await first.read();assert.equal(saved,1);
  const next=new Antigravity(...app({value:'new@example.test'}),usage);next.preferApp=true;await next.read();await next.connect();assert.equal(usage.asked,0);
});

test('a hanging agy settles even when termination fails and no exit arrives',async t=>{
  const {PassThrough}=require('node:stream'),{EventEmitter}=require('node:events');
  const spawn=t.mock.method(require('node:child_process'),'spawn',()=>Object.assign(new EventEmitter(),{
    stdout:new PassThrough(),stderr:new PassThrough(),kill(){throw Error('denied');}
  }));
  const source=agy('hang',5);
  for(let i=0;i<2;i++){
    let timer;
    try{await assert.rejects(Promise.race([source.read(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('no timeout response')),300);})]),{code:'network'});}
    finally{clearTimeout(timer);}
  }
  assert.equal(spawn.mock.callCount(),2);
});
test('switch captures the original app before the first new account response',async()=>{
  const email={value:'old@example.test'},adapter=new Antigravity(...app(email),fake(fromAgy,false));
  assert.ok(await adapter.captureSwitchBaseline());email.value='new@example.test';adapter.beginSwitch();
  assert.notEqual((await adapter.read()).source,'agy');assert.equal(adapter.waitingForAccount,false);
  const fresh=new Antigravity(...app(email),fake(fromAgy,false));fresh.beginSwitch(true);
  assert.notEqual((await fresh.read()).source,'agy');assert.ok(fresh.preferApp);
});
test('agy and the app name one Google account alike, and keep only its fingerprint',async()=>{
  const key=async email=>(await agy('ok',undefined,{AGY_EMAIL:email}).read()).accountKey;
  const [one,same,other,none]=await Promise.all([key('Person@example.test'),key('person@example.test'),key('other@example.test'),agy('ok').read()]);
  assert.match(one,/^[0-9a-f]{64}$/);assert.equal(same,one);assert.notEqual(other,one);
  const mark=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'agy-')),'mark');
  assert.equal((await agy('ok',undefined,{AGY_EMAIL:'person@example.test',SWITCH_FILE:mark}).read()).accountKey,undefined,'switched while reading');
  assert.equal(none.accountKey,undefined);assert.equal(none.windows.length>0,true);
  assert.equal((await new Antigravity(...app({value:'person@example.test'})).read()).accountKey,one);
});
