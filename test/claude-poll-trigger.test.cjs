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
