const {test}=require('node:test'),assert=require('node:assert/strict');
const {headlineWindow,afterReset,displayPercent,tone}=require('../src/ui/presentation');
const {parseClaude,parseCodex,iso}=require('../dist/model'),{parseAntigravitySummary}=require('../dist/antigravity');
const {Poller}=require('../dist/poller'),{ProviderError}=require('../dist/model'),{retryDelay}=require('../dist/http');
const MIN=60000;

test('the headline is the most used primary window, never a scoped one while a primary exists',()=>{
  const session={id:'five_hour',usedPercent:72},weekly={id:'seven_day',usedPercent:30},fable={id:'seven_day_fable',usedPercent:95,scoped:true};
  assert.equal(headlineWindow([session,weekly,fable]),session);
  assert.equal(headlineWindow([fable]),fable);assert.equal(headlineWindow([]),null);
  assert.equal(headlineWindow([{id:'bad',usedPercent:NaN}]),null);
  const past={id:'a',usedPercent:0,resetsAt:new Date(1000).toISOString()},live={id:'b',usedPercent:0,resetsAt:new Date(9000).toISOString()};
  assert.equal(headlineWindow([past,live],5000),live,'an equal window that has not reset yet wins');
});
test('used is rounded before it is turned into remaining, and is kept within 0 to 100',()=>{
  assert.equal(displayPercent(20.5,false),21);assert.equal(displayPercent(20.5,true),79);
  assert.equal(displayPercent(101,true),0);assert.equal(displayPercent(-3,false),0);assert.equal(displayPercent(NaN,true),0);
});
test('a window whose reset has passed shows as unused without changing the stored reading',()=>{
  const windows=[{id:'a',usedPercent:90,resetsAt:new Date(1000).toISOString()},{id:'b',usedPercent:40,resetsAt:new Date(9000).toISOString()},{id:'c',usedPercent:10,resetsAt:null}];
  assert.deepEqual(afterReset(windows,5000).map(w=>w.usedPercent),[0,40,10]);assert.equal(windows[0].usedPercent,90);
});
test('colours warn at 80 and turn red at 90 used',()=>{assert.deepEqual([79,80,89,90].map(usedPercent=>tone({usedPercent})),['','warning','warning','danger']);});
test('Claude main windows come from the top-level fields, scoped models from limits',()=>{
  const r=parseClaude({five_hour:{used_percentage:41,resets_at:1800000000},seven_day:{utilization:101},limits:[{kind:'session',percent:12},{kind:'weekly_all',percent:15},{kind:'weekly_scoped',percent:20,scope:{model:{display_name:'Fable'}}}]});
  assert.deepEqual(r.windows.map(w=>[w.id,w.usedPercent,!!w.scoped]),[['five_hour',41,false],['seven_day',100,false],['seven_day_fable',20,true]]);
});
test('Codex main limit is primary even when it is missing from the named limits',()=>{
  const r=parseCodex({rateLimitsByLimitId:{review:{limitName:'Review',primary:{usedPercent:90,windowDurationMins:10080}}},rateLimits:{primary:{usedPercent:8,windowDurationMins:300}}});
  assert.equal(headlineWindow(r.windows).usedPercent,8);assert.equal(r.windows.length,2);
});
test('Antigravity prefers the Gemini pool by raw id and accepts both fraction shapes',()=>{
  const r=parseAntigravitySummary({groups:[{displayName:'Claude and GPT models',buckets:[{bucketId:'3p-weekly',window:'weekly',remaining:{remainingFraction:.1}}]},
    {displayName:'Gemini Models',buckets:[{bucketId:'gemini-weekly',window:'weekly',remainingFraction:.7,resetTime:'1970-01-01T00:00:00Z'},{bucketId:'gemini-5h',window:'5h',remainingFraction:.4,disabled:true}]}]});
  assert.equal(r.windows.length,2);assert.equal(headlineWindow(r.windows).usedPercent,30);assert.equal(headlineWindow(r.windows).resetsAt,null);
});
test('reset times accept seconds, milliseconds and numeric text, and treat zero as unknown',()=>{
  const want='2027-01-15T08:00:00.000Z';for(const v of [1800000000,1800000000000,'1800000000',want])assert.equal(iso(v),want);
  assert.equal(iso(0),null);
});
test('a Retry-After header can never stop polling for more than a day',()=>{assert.equal(retryDelay('999999999'),86400000);assert.equal(retryDelay('120'),120000);});

function setup(){const clock={now:1e12},calls=[];let next;const p=new Poller(async id=>{calls.push(clock.now);if(next instanceof Error)throw next;return next;},()=>{},()=>clock.now);
  return {p,clock,calls,set:v=>{next=v;},reading:(...windows)=>({provider:'codex',plan:null,source:'t',windows})};}
test('one extra read follows a reset, at least five minutes after the last read',async()=>{
  const {p,clock,calls,set,reading}=setup();p.setMinimumInterval('codex',15*MIN);
  set(reading({id:'a',label:'a',usedPercent:80,resetsAt:new Date(clock.now+6*MIN).toISOString()}));await p.refresh('codex');
  assert.equal(p.states.codex.nextPollAt,clock.now+6*MIN+15000);
  clock.now+=6*MIN+15000;set(reading({id:'a',label:'a',usedPercent:1,resetsAt:new Date(clock.now+MIN).toISOString()}));await p.refresh('codex');
  assert.equal(calls.length,2);assert.equal(p.states.codex.nextPollAt,clock.now+5*MIN);
});
test('an old reading is dropped 30 minutes after an ordinary failure, or a day after a rate limit',async()=>{
  for(const [error,minutes] of [[new ProviderError('network','x'),30],[new ProviderError('rate_limit','x',MIN),1440],[new ProviderError('waiting','x'),1440]]){
    const {p,clock,set,reading}=setup();set(reading({id:'a',label:'a',usedPercent:8,resetsAt:null}));await p.refresh('codex');
    set(error);clock.now+=minutes*MIN;await p.refresh('codex');assert.equal(p.states.codex.status,'stale',error.code);assert.equal(p.states.codex.reading.windows.length,1);
    clock.now+=60*MIN;await p.refresh('codex');assert.equal(p.states.codex.status,'unavailable',error.code);assert.equal(p.states.codex.reading,null);
  }
});
test('a failed read drops only the windows that have already reset',async()=>{
  const {p,clock,set,reading}=setup();set(reading({id:'a',label:'a',usedPercent:80,resetsAt:new Date(clock.now+3*MIN).toISOString()},{id:'b',label:'b',usedPercent:20,resetsAt:null}));await p.refresh('codex');
  set(new ProviderError('network','x'));clock.now+=10*MIN;await p.refresh('codex');assert.deepEqual(p.states.codex.reading.windows.map(w=>w.id),['b']);
});
test('failures retry after 30 seconds, doubling to at most 15 minutes',async()=>{
  const {p,clock,set}=setup();set(new ProviderError('network','x'));const waits=[];
  for(let i=0;i<8;i++){await p.refresh('codex');waits.push((p.states.codex.nextPollAt-clock.now)/1000);clock.now=p.states.codex.nextPollAt;}
  assert.deepEqual(waits,[30,60,120,240,480,900,900,900]);
});
