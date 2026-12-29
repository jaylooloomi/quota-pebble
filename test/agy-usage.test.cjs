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
