const {test}=require('node:test'),assert=require('node:assert/strict'),{events,claim}=require('../src/ui/pet-policy');
const now=Date.now(),snapshot=()=>({settings:{petAlerts:true,visible:{}},providers:{claude:{enabled:true,status:'ready',updatedAt:new Date(now).toISOString(),reading:{windows:[{id:'weekly',label:'每週',usedPercent:85,resetsAt:new Date(now+86400000).toISOString()}]}}}});
test('pet warning deduplicates account, quota cycle and severity without using display mode',()=>{const s=snapshot();let seen={};let e=events(s,seen,now)[0];assert.equal(e.level,1);seen=claim(seen,e);assert.equal(events(s,seen,now).length,0);s.providers.claude.reading.windows[0].usedPercent=100;e=events(s,seen,now)[0];assert.equal(e.level,3);seen=claim(seen,e);s.providers.claude.reading.windows[0].usedPercent=96;assert.equal(events(s,seen,now).length,0);s.providers.claude.reading.windows[0].resetsAt=new Date(now+2*86400000).toISOString();assert.equal(events(s,seen,now).length,1);});
test('pet alerts require fresh real quotas and distinguish failed reads from exhaustion',()=>{for(const patch of [{enabled:false},{status:'stale'},{status:'signed_out'},{status:'unavailable'},{updatedAt:new Date(now-11*60000).toISOString()}]){const s=snapshot();Object.assign(s.providers.claude,patch);assert.equal(events(s,{},now).length,0);}const s=snapshot();s.settings.petAlerts=false;assert.equal(events(s,{},now).length,0);s.settings.petAlerts=true;s.paused=true;assert.equal(events(s,{},now).length,0);s.paused=false;s.providers.claude.reading.windows[0].resetsAt=null;assert.equal(events(s,{},now).length,0);});
test('multiple Claude accounts remain independent and hidden accounts do not trigger',()=>{const s=snapshot(),id='claude-account-test';s.providers[id]=structuredClone(s.providers.claude);const initial=events(s,{},now);assert.equal(initial.length,2);const seen=claim({},initial[0]);assert.equal(events(s,seen,now).length,1);s.settings.visible[id]=false;assert.equal(events(s,seen,now).length,0);});

test('desktop and pet alerts separate two identities on the same card and cycle',()=>{
  const {quotaWarningDue}=require('../dist/model'),warned=new Map(),s=snapshot(),reading=s.providers.claude.reading;
  const w=reading.windows[0];w.usedPercent=95;let seen={};
  for(const [identity,expected] of [['A',true],['A',false],['B',true],['A',false]]){
    reading.identityKey=identity;
    assert.equal(quotaWarningDue(warned,'claude',identity,w),expected);
    const [event]=events(s,seen,now);assert.equal(!!event,expected);if(event)seen=claim(seen,event);
  }
  assert.ok(quotaWarningDue(warned,'claude-account-other','A',w));
});
