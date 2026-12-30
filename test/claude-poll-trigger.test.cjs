const {test}=require('node:test'),assert=require('assert/strict'),fs=require('fs');test('browser quota polling has no legacy statusline snapshot watcher or Claude credential-watch bypass',()=>{const main=fs.readFileSync('src/main.ts','utf8'),accounts=fs.readFileSync('src/accounts.ts','utf8');assert.ok(!main.includes('quota-pebble-usage.json'));assert.ok(!accounts.includes('quota-pebble-usage.json'));const start=main.indexOf('credentialWatch = new CredentialWatch('),handler=main.slice(start,main.indexOf('poller.authenticated(id)',start));assert.match(handler,/poller.claudeLoginChanged/);assert.match(handler,/claudeCodePlaces\(\).config/);});
const {Poller}=require('../dist/poller'),{ProviderError}=require('../dist/model');
test('changed Claude login drops A before a limited or offline B, but keeps a verified renewal',async()=>{
  for(const failure of ['network','rate_limit','waiting']){
    let reads=0;
    const p=new Poller(async()=>{if(reads++)throw new ProviderError(failure,'fixture',60000);return {provider:'claude',identityKey:'A',via:'CLI',windows:[{usedPercent:55}]};},()=>{});
    p.setMinimumInterval('claude',900000);await p.refresh('claude');
    await p.claudeLoginChanged(async()=>true);assert.equal(reads,1);assert.equal(p.states.claude.reading.identityKey,'A');
    await p.claudeLoginChanged(async()=>false);
    assert.equal(p.states.claude.reading,null);assert.equal(reads,2);
  }
});

const {CredentialWatch}=require('../dist/credential-watch'),os=require('node:os'),path=require('node:path');
for(const mode of ['disabled','pending'])test('replay changed Claude credentials after '+mode,async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watch-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'fixture');fs.writeFileSync(file,'A');
  let pending=false,reads=0,boundaries=0;
  const p=new Poller(async()=>{if(reads++)throw new ProviderError('network','offline');return {via:'CLI',identityKey:'A',windows:[{}]};},()=>{});
  const w=new CredentialWatch({claude:[file]},()=>p.claudeLoginChanged(async()=>false,()=>boundaries++,pending));
  await w.scan();await p.refresh('claude');assert.equal(p.states.claude.reading.identityKey,'A');
  if(mode==='disabled')p.setEnabled('claude',false);else pending=true;
  fs.writeFileSync(file,'BB');await w.scan();assert.equal(reads,1);
  pending=false;p.setEnabled('claude',true);assert.equal(p.states.claude.reading,null);
  await w.scan();assert.equal(reads,2);assert.equal(boundaries,1);assert.equal(p.states.claude.reading,null);
});
test('late A refresh cannot invalidate B identity check',async()=>{
  let finish,verify,n=0;
  const a=()=>({identityKey:'A',via:'CLI',windows:[{}]});
  const p=new Poller(async()=>{if(++n===1)return a();if(n===2)return new Promise(r=>finish=r);throw new ProviderError('network','offline');},()=>{});
  await p.refresh('claude');
  p.lastRequest.clear();p.states.claude.nextPollAt=0;
  const old=p.refresh('claude'),check=p.claudeLoginChanged(()=>new Promise(r=>verify=r));
  finish(a());await old;verify(false);await check;
  assert.equal(p.states.claude.reading,null);assert.equal(n,3);
});
test('config churn during failed reads respects the retry interval until identity changes',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'watch-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const config=path.join(dir,'config');let identity='A',reads=0;
  const p=new Poller(async()=>{reads++;throw new ProviderError('network','offline');},()=>{});
  p.setMinimumInterval('claude',900000);
  const w=new CredentialWatch({claude:[path.join(dir,'login'),config]},()=>p.claudeLoginChanged(async()=>false),async()=>identity);
  fs.writeFileSync(config,'a');await w.scan();await p.refresh('claude');
  for(let i=0;i<7;i++){fs.appendFileSync(config,'x');await w.scan();await p.refresh('claude');}
  assert.equal(reads,1);identity='B';fs.appendFileSync(config,'y');await w.scan();assert.equal(reads,2);
});
