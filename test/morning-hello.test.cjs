const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {MorningHello,taipeiClock}=require('../dist/morning-hello'),{helloCommand,sendClaudeHello}=require('../dist/hello-command');
const {ProviderError}=require('../dist/model'),{Poller}=require('../dist/poller');
function setup(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble hello '));let now=Date.parse('2026-11-01T00:00:00Z'),sent=[];const file=path.join(dir,'runs.json');const create=(send=async id=>{sent.push(id);})=>new MorningHello(file,send,()=>{},()=>now);const state=()=>({enabled:true,status:'ready',reading:{via:'Claude Code',windows:[{id:'five_hour',usedPercent:0,resetsAt:null},{id:'seven_day',usedPercent:15,resetsAt:'2026-11-04T00:00:00Z'}]},updatedAt:new Date(now).toISOString(),nextPollAt:now+120000});return {dir,file,sent,create,state,get now(){return now;},set now(v){now=v;},close:()=>fs.rmSync(dir,{recursive:true,force:true})};}

test('idle windows trigger at any hour and again after five hours on the same day',async()=>{
 const f=setup();try{f.now=Date.parse('2026-11-01T07:00:00Z');const a=f.create();await a.tick(true,'08:00',[{id:'claude',state:f.state()}]);assert.equal(f.sent.length,1);await a.tick(true,'08:00',[{id:'claude',state:f.state()}]);assert.equal(f.sent.length,1);f.now+=5*3600000;await a.tick(true,'08:00',[{id:'claude',state:f.state()}]);assert.equal(f.sent.length,2);}finally{f.close();}
});
test('zero percent in an active window does not send, expiry allows a new window',async()=>{
 const f=setup();try{const a=f.create(),active=f.state();active.reading.windows[0].resetsAt=new Date(f.now+3600000).toISOString();await a.tick(true,'ignored',[{id:'claude',state:active}]);assert.equal(f.sent.length,0);f.now+=3600001;await a.tick(true,'ignored',[{id:'claude',state:f.state()}]);assert.equal(f.sent.length,1);}finally{f.close();}
});
test('each account is independent; failures and restarts cannot duplicate attempts',async()=>{
 const f=setup();try{const id='claude-account-00000000-0000-0000-0000-000000000001',c=()=>[{id:'claude',state:f.state()},{id,state:f.state()}];const a=f.create(async key=>{f.sent.push(key);if(key===id)throw new ProviderError('network','private');});await Promise.all([a.tick(true,'',c()),a.tick(true,'',c())]);assert.equal(f.sent.length,2);await f.create().tick(true,'',c());assert.equal(f.sent.length,2);assert.equal(a.snapshot()[id].status,'error');fs.writeFileSync(f.file,JSON.stringify({claude:{day:'2026-11-01',status:'sending',at:new Date(f.now).toISOString()}}));const b=f.create();await b.tick(true,'',[{id:'claude',state:f.state()}]);assert.equal(b.snapshot().claude.status,'uncertain');assert.equal(f.sent.length,2);}finally{f.close();}
});
test('missing data, nonzero usage, stale data, disabled, paused, auth and limits suppress Hello',async()=>{
 const f=setup();try{const a=f.create();let i=10;for(const patch of [{enabled:false},{status:'signed_out'},{status:'unavailable'},{status:'stale'},{refreshing:true},{updatedAt:'invalid'},{updatedAt:new Date(f.now-11*60000).toISOString()},{reading:{windows:[]}},{reading:{windows:[{id:'five_hour',usedPercent:1,resetsAt:null}]}},{reading:{windows:[{id:'five_hour',usedPercent:0,resetsAt:'invalid'}]}},{reading:{windows:[{id:'five_hour',usedPercent:0,resetsAt:null},{id:'seven_day',usedPercent:100}]}}]){await a.tick(true,'',[{id:'claude-account-00000000-0000-0000-0000-'+String(i++).padStart(12,'0'),state:{...f.state(),...patch}}]);}await a.tick(false,'',[{id:'claude',state:f.state()}]);await a.tick(true,'',[{id:'claude',state:f.state()}],true);assert.equal(f.sent.length,0);}finally{f.close();}
});
test('successful send needs a fresh server reset to confirm and durable failure never sends',async()=>{
 const f=setup();try{const a=f.create();await a.tick(true,'',[{id:'claude',state:f.state()}]);assert.equal(a.snapshot().claude.status,'sent');const fresh=f.state();fresh.updatedAt=new Date(f.now+1000).toISOString();fresh.reading.windows[0].resetsAt=new Date(f.now+5*3600000).toISOString();await a.tick(true,'',[{id:'claude',state:fresh}]);assert.equal(a.snapshot().claude.status,'confirmed');const blocked=new MorningHello(path.join(f.file,'child'),async()=>{throw Error('must not send')},()=>{},()=>f.now);await blocked.tick(true,'',[{id:'claude',state:f.state()}]);assert.equal(blocked.snapshot().claude.code,'storage');}finally{f.close();}
});
test('Hello CLI uses subscription profile, no tools, no hooks, no MCP and no API key fallback',async()=>{
 const f=setup();try{const cmd={file:process.execPath,args:[path.join(__dirname,'fixtures/hello-cli.cjs')],env:{...process.env,CLAUDE_CONFIG_DIR:f.dir,ANTHROPIC_API_KEY:'SECRET',CLAUDE_CODE_OAUTH_TOKEN:'SECRET',CLAUDECODE:'1'}},spec=helloCommand(cmd,path.join(f.dir,'work'));
 assert.equal(spec.options.windowsHide,true);assert.equal(spec.options.env.ANTHROPIC_API_KEY,undefined);assert.equal(spec.options.env.CLAUDE_CODE_OAUTH_TOKEN,undefined);assert.equal(spec.options.env.CLAUDE_CONFIG_DIR,f.dir);assert.ok(spec.args.includes('--no-session-persistence'));assert.equal(spec.args[spec.args.indexOf('--tools')+1],'');
 await assert.rejects(sendClaudeHello(cmd,f.dir,spec.options.cwd),{code:'auth'});fs.writeFileSync(path.join(f.dir,'.credentials.json'),JSON.stringify({claudeAiOauth:{accessToken:'fake-test-token'}}));await sendClaudeHello(cmd,f.dir,spec.options.cwd);assert.deepEqual(fs.readdirSync(spec.options.cwd),[]);
 }finally{f.close();}
});
// Same wiring as the app: a check every five seconds, a Claude poll every fifteen minutes.
const accountId='claude-account-00000000-0000-0000-0000-000000000001';
function polled(f,ids,read){
 const hello=f.create(),pollers=ids.map(id=>{const p=new Poller(()=>read(id),()=>{},()=>f.now);p.setMinimumInterval('claude',900000);return p;});
 return {hello,pollers,run:async minutes=>{for(const end=f.now+minutes*60000;f.now<end;f.now+=5000){
  await Promise.all(pollers.map(p=>p.refresh('claude')));
  await hello.tick(true,'',ids.map((id,i)=>({id,state:pollers[i].states.claude})));
 }}};
}
const idle=()=>({provider:'claude',plan:null,source:'test',via:'Claude Code',windows:[{id:'five_hour',label:'session',usedPercent:0,resetsAt:null}]});
test('Hello fires for the main card and an added account with the fifteen-minute Claude poll',async()=>{
 const f=setup();try{let reads=0;const p=polled(f,['claude',accountId],async()=>{reads++;return idle();});await p.run(46);assert.equal(reads,8);assert.deepEqual(f.sent,['claude',accountId]);}finally{f.close();}
});
test('an expired login never gets a Hello, also when the web login still gives the quota',async()=>{
 const f=setup();try{
  const p=polled(f,['claude',accountId],async id=>{if(id===accountId)throw new ProviderError('waiting','expired');const {via,...web}=idle();return web;});
  await p.run(46);assert.equal(p.pollers[0].states.claude.status,'ready');assert.deepEqual(f.sent,[]);assert.deepEqual(p.hello.snapshot(),{});
 }finally{f.close();}
});
test('an account that was read before its login expired is left alone until it is renewed',async()=>{
 const f=setup();try{
  let expired=false,active=true;const p=polled(f,[accountId],async()=>{if(expired)throw new ProviderError('waiting','expired');const r=idle();if(active)r.windows[0].resetsAt=new Date(f.now+3*3600000).toISOString();return r;});
  await p.run(1);active=false;expired=true;await p.run(200);assert.deepEqual(f.sent,[]);
  expired=false;await p.run(16);assert.deepEqual(f.sent,[accountId]);
 }finally{f.close();}
});
test('a reading from minutes ago does not prove that the login is still valid',async()=>{
 const f=setup();try{const a=f.create(),old=f.state();f.now+=3*60000;await a.tick(true,'',[{id:'claude',state:old}]);assert.deepEqual(f.sent,[]);}finally{f.close();}
});
test('a login that is about to expire is not renewed by a Hello, and nothing is recorded',async()=>{
 const f=setup();try{
  const {ClaudeCodeUsage}=require('../dist/claude-code-usage'),usage=new ClaudeCodeUsage({directory:()=>f.dir,config:()=>path.join(f.dir,'.claude.json')},fetch,()=>f.now);
  const until=ms=>fs.writeFileSync(path.join(f.dir,'.credentials.json'),JSON.stringify({claudeAiOauth:{accessToken:'fake-test-token',expiresAt:f.now+ms}}));
  let login=()=>usage.expired(10*60000);const a=new MorningHello(f.file,async id=>{f.sent.push(id);},()=>{},()=>f.now,()=>login());
  const tick=()=>a.tick(true,'',[{id:'claude',state:f.state()}]);
  until(5*60000);assert.equal(await usage.expired(),false);await tick();assert.deepEqual([f.sent,a.snapshot()],[[],{}]);
  const real=login;login=async()=>{throw Error('unreadable');};await tick();assert.deepEqual(f.sent,[]);login=real;
  until(60*60000);await tick();assert.deepEqual(f.sent,['claude']);
 }finally{f.close();}
});
test('an account that is signed in twice gets one Hello, from a login that can send it',async()=>{
 const f=setup();try{
  let blocked='claude';const a=new MorningHello(f.file,async id=>{f.sent.push(id);},()=>{},()=>f.now,async id=>id===blocked);
  const twice=()=>['claude',accountId].map(id=>{const state=f.state();state.reading.accountKey='same';return {id,state};});
  await a.tick(true,'',twice());assert.deepEqual(f.sent,[accountId]);
  blocked='';await a.tick(true,'',twice());assert.deepEqual(f.sent,[accountId]);
  f.now+=5*3600000;await a.tick(true,'',twice());assert.deepEqual(f.sent,[accountId,'claude']);
 }finally{f.close();}
});
