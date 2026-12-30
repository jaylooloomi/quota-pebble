const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {ClaudeCodeUsage}=require('../dist/claude-code-usage'),{Providers}=require('../dist/providers'),{ProviderError}=require('../dist/model');
const org='11111111-1111-4111-8111-111111111111',key=createHash('sha256').update('user-1:'+org).digest('hex');
const usage={five_hour:{utilization:25,resets_at:null},seven_day:{utilization:40,resets_at:null}};
function home(token='first',expiresAt=Date.now()+3600000){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'claude-code-'));
  const login=(accessToken,at=Date.now()+3600000)=>fs.writeFileSync(path.join(dir,'.credentials.json'),JSON.stringify({claudeAiOauth:{accessToken,expiresAt:at,subscriptionType:'max'}}));
  const account=(accountUuid,organizationUuid=org)=>fs.writeFileSync(path.join(dir,'.claude.json'),JSON.stringify({oauthAccount:{accountUuid,organizationUuid}}));
  login(token,expiresAt);account('user-1');return {dir,login,account};
}
const answers=(...list)=>{const seen=[];const fetcher=async(url,init)=>{if(url.endsWith('/profile'))return Response.json({account:{uuid:'user-1'},organization:{uuid:org}});
  seen.push(init.headers.Authorization);const next=list.length>1?list.shift():list[0];return typeof next==='function'?next():new Response(JSON.stringify(next.body??usage),{status:next.status??200,headers:next.headers});};return {seen,fetcher};};
const make=(h,a,now)=>new ClaudeCodeUsage({directory:()=>h.dir,config:()=>path.join(h.dir,'.claude.json')},a.fetcher,now,()=>0);
test('the Claude Code login gives the quota and the same identity as the web login',async()=>{
  const reading=await make(home(),answers({})).read();
  assert.equal(reading.identityKey,key);assert.equal(reading.plan,'max');assert.equal(reading.windows.find(w=>w.id==='five_hour').usedPercent,25);
});
test('an expired login waits for Claude Code without a request or a change to its file',async()=>{
  const h=home('old',Date.now()-1000),a=answers({}),before=fs.readFileSync(path.join(h.dir,'.credentials.json'),'utf8');
  await assert.rejects(make(h,a).read(),e=>e.code==='waiting');assert.equal(a.seen.length,0);assert.equal(fs.readFileSync(path.join(h.dir,'.credentials.json'),'utf8'),before);
});
test('a rejected token is not sent again until the login changes',async()=>{
  const h=home(),a=answers({status:401},{}),source=make(h,a);
  await assert.rejects(source.read(),e=>e.code==='auth');await assert.rejects(source.read(),e=>e.code==='auth');assert.equal(a.seen.length,1);
  h.login('second');assert.ok(await source.read());assert.equal(a.seen.length,2);
});
test('repeated rate limits wait 5, 15, 30 and then 60 minutes, or longer when asked',async()=>{
  const a=answers({status:429}),source=make(home(),a),waits=[];
  for(let i=0;i<5;i++)await source.read().catch(e=>{assert.equal(e.code,'rate_limit');waits.push(e.retryAfterMs/60000);});
  assert.deepEqual(waits,[5,15,30,60,60]);
  await assert.rejects(make(home(),answers({status:429,headers:{'retry-after':'7200'}})).read(),e=>e.retryAfterMs===7200000);
});
test('a reading is dropped when the account changes while it is read',async()=>{
  const h=home(),a=answers(()=>{h.account('user-2');return new Response(JSON.stringify(usage));});
  await assert.rejects(make(h,a).read(),e=>e.code==='network');
});
const service=(code,web,dir)=>new Providers({close(){}},()=>'code_assist',dir,web,code);
const stub=(account,read)=>{const s={reads:0,account,read:async()=>{s.reads++;if(read instanceof Error)throw read;return read;},close(){}};return s;};
const reading=identityKey=>({provider:'claude',plan:'max',source:'web',identityKey,windows:[]});
const code=(result,account={org,identity:key})=>({calls:0,account:async()=>account,async read(){this.calls++;if(result instanceof Error)throw result;return result;}});
test('Claude Code comes first and the web login of the same account is the backup',async()=>{
  const good=code(reading(key)),web=stub({org,identity:key},reading(key));
  await service(good,web).read('claude');assert.equal(web.reads,0);
  const waiting=code(new ProviderError('waiting','w'));assert.equal((await service(waiting,web).read('claude')).source,'web');assert.equal(web.reads,1);
  await assert.rejects(service(code(new ProviderError('rate_limit','r')),web).read('claude'),e=>e.code==='rate_limit');assert.equal(web.reads,1);
  await assert.rejects(service(waiting,stub(undefined)).read('claude'),e=>e.code==='waiting');
  await assert.rejects(service(waiting,stub({org,identity:key},new ProviderError('network','n'))).read('claude'),e=>e.code==='waiting');
  const badWeb=()=>stub({org,identity:key},new ProviderError('auth','web'));
  await assert.rejects(service(code(new ProviderError('network','c')),badWeb()).read('claude'),e=>e.code==='network','a short failure must not sign the card out');
  await assert.rejects(service(code(new ProviderError('auth','c')),badWeb()).read('claude'),e=>e.message==='web');
});
test('a web login of another account is never mixed with Claude Code',async()=>{
  for(const account of [{org:'22222222-2222-4222-8222-222222222222'},{org,identity:'someone-else'},{org}]){
    const c=code(reading(key)),web=stub(account,reading('someone-else'));
    assert.equal((await service(c,web).read('claude')).identityKey,'someone-else');assert.equal(c.calls,0);
  }
  const extra=code(reading(key)),web=stub({org,identity:key},reading(key));await service(extra,web,'some-folder').read('claude');assert.equal(extra.calls,0);assert.equal(web.reads,1);
});
test('signing out is remembered, so Claude Code does not bring the card back',async()=>{
  const c=code(reading(key)),web=stub(undefined,new ProviderError('auth','signed out'));web.signedOut=true;
  await assert.rejects(service(c,web).read('claude'),e=>e.message==='signed out');assert.equal(c.calls,0);
});

test('a credential swap during the usage request discards the response',async()=>{
  const h=home(),a=answers(()=>{h.login('replacement');return Response.json(usage);});
  await assert.rejects(make(h,a).read(),{code:'network'});
});
test('stable config B cannot label credentials A or an unknown profile',async()=>{
  const h=home(),a=answers({});h.account('user-2');
  await assert.rejects(make(h,a).read(),{code:'waiting'});assert.equal(a.seen.length,0);
  await assert.rejects(make(h,{fetcher:async()=>Response.json({})}).read(),{code:'waiting'});
  const web=stub({org,identity:key},reading(key));
  assert.equal((await service(code(reading('other')),web).read('claude')).identityKey,key);
});
test('web fallback cooldown survives poller restart',async()=>{
  const {Poller}=require('../dist/poller'),web=stub({org,identity:key},new ProviderError('rate_limit','wait',3600000));
  const create=now=>new Poller(id=>service(code(new ProviderError('waiting','expired')),web).read(id),()=>{},()=>now);
  const first=create(100000);await first.refresh('claude');
  const next=create(110000);next.restoreRateLimits(JSON.parse(JSON.stringify(first.rateLimits())));
  await next.refresh('claude',true);assert.equal(web.reads,1);assert.equal(next.states.claude.nextPollAt,3700000);
});
test('credential verification checks the authenticated profile and local account independently',async()=>{
 const h=home(),a=answers({}),source=make(h,a);h.login('renewed');
 assert.equal(await source.matches(key,true),true);h.account('another');assert.equal(await source.matches(key,false),false);
});

test('damaged web storage still permits primary CLI quota but isolates other cards',async()=>{
  const code={read:async()=>({identityKey:'fixture'})};
  const web={blocked:'fixture',account:{identity:'old'},read:async()=>{throw new ProviderError('auth','blocked');}};
  const primary=service(code,web);
  assert.equal(primary.claudeWebBound,false);
  assert.equal((await primary.read('claude')).identityKey,'fixture');
  await assert.rejects(service(code,web,'fixture').read('claude'),/blocked/);
});
