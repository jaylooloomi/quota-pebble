const {test}=require('node:test'),assert=require('node:assert/strict');
const {pickWindows,groupLines,modelLines,noShortLimit,text,resetText,resetTime,taskSummary}=require('../src/ui/notch-panel');
const w=(id,usedPercent,more)=>({id,label:id,usedPercent,resetsAt:null,...more}),ids=list=>list.map(x=>x.id);
test('the quota page shows the same windows as the panel card, two at most',()=>{
  assert.deepEqual(ids(pickWindows('claude',[w('five_hour',10),w('seven_day',20),w('seven_day_opus',90)])),['five_hour','seven_day']);
  assert.deepEqual(ids(pickWindows('claude',[w('seven_day_opus',90),w('seven_day_sonnet',5)])),['seven_day_opus']);
  assert.deepEqual(ids(pickWindows('gemini',[w('a',10,{group:'Gemini Models'}),w('b',70,{group:'Gemini Models'}),w('c',40,{group:'Claude and GPT models'})])),['b','c']);
  assert.deepEqual(ids(pickWindows('codex',[w('a',1)])),['a']);
  // With more than two, keep the most used ones in their usual order.
  assert.deepEqual(ids(pickWindows('codex',[w('a',50),w('b',10),w('c',90)])),['a','c']);
  // The window behind the suggestion always has its own row.
  const codex=[w('5h',60),w('7d',40),w('spark5h',50),w('spark7d',10)];
  assert.deepEqual(ids(pickWindows('codex',codex,codex[1])),['5h','7d']);
  assert.deepEqual(ids(pickWindows('codex',codex,codex[0])),['5h','spark5h']);
  const grouped=[w('a',90,{group:'G'}),w('b',80,{group:'G'}),w('c',30,{group:'G'})];
  assert.deepEqual(ids(pickWindows('gemini',grouped,grouped[2])),['a','c']);
  assert.deepEqual(pickWindows('codex',[]),[]);
});
test('a reset is a clock time today and a date otherwise',()=>{
  const now=new Date(2026,11,29,10,0).getTime(),at=(...d)=>new Date(...d).toISOString();
  assert.equal(resetText(at(2026,11,29,14,5),'zh-TW',now),'14:05 重置');
  assert.equal(resetText(at(2027,0,5,8,11),'zh-TW',now),'1/5 週二 08:11 重置');
  assert.equal(resetText(at(2026,11,29,14,5),'en',now),'Resets 14:05');
  for(const locale of ['ja','ko'])assert.match(resetText(at(2026,11,29,14,5),locale,now),/14:05/);
  assert.equal(resetText(at(2026,11,29,9,0),'zh-TW',now),'已重置，等待更新');
  assert.equal(resetText(at(2026,11,29,10,0),'zh-TW',now),'已重置，等待更新');
  assert.equal(resetTime(at(2027,0,5,8,11),'zh-TW',now),'1/5 週二 08:11');assert.equal(resetTime(at(2026,11,29,9,0),'zh-TW',now),'');assert.equal(resetTime(null,'en',now),'');
  for(const bad of [null,undefined,'x'])assert.equal(resetText(bad,'zh-TW',now),'重置時間未提供');
});
test('task numbers appear only when there is current evidence of work',()=>{
  const tasks=(waiting,running,more)=>({liveCoverage:true,inferred:false,counts:{waiting,running},...more});
  assert.deepEqual(taskSummary(tasks(1,3),'zh-TW').map(p=>[p.kind,p.text]),[['waiting','等待 1'],['running','執行中 3']]);
  assert.deepEqual(taskSummary(tasks(0,3),'en').map(p=>p.text),['Running 3']);
  assert.deepEqual(taskSummary(tasks(2,0),'en').map(p=>p.text),['Waiting 2']);
  // Derived states carry the same mark as in the task list.
  assert.deepEqual(taskSummary(tasks(1,0,{inferred:true}),'zh-TW').map(p=>p.text),['等待 1*']);
  assert.deepEqual(taskSummary(tasks(0,0),'zh-TW'),[]);
  assert.deepEqual(taskSummary(tasks(1,3,{liveCoverage:false}),'zh-TW'),[]);
  for(const none of [undefined,null,{liveCoverage:true}])assert.deepEqual(taskSummary(none,'zh-TW'),[]);
});
test('Codex defaults to main limits while retaining an explicitly selected Spark limit',()=>{
  const {paceWindow}=require('../src/ui/presentation');
  const limits=[w('5h',40),w('7 天',20),w('spark5',95,{scoped:true}),w('spark7 天',99,{scoped:true})];
  assert.equal(paceWindow(limits),limits[1]);
  assert.deepEqual(pickWindows('codex',limits,paceWindow(limits)),limits.slice(0,2));
  assert.deepEqual(pickWindows('codex',limits,paceWindow(limits,'spark5')),[limits[0],limits[2]]);
});
test('Codex without a 5-hour limit says so instead of leaving a gap',()=>{
  const week=w('codex-primary',70,{label:'7 天'}),short=w('codex-primary',10,{label:'5 小時'});
  for(const id of ['codex','codex-account-2'])assert.equal(noShortLimit(id,[week]),true);
  // Only a reported weekly limit on its own tells us that.
  for(const list of [[],[short],[short,week],[week,w('spark',5,{label:'GPT-5-Codex-Spark · 5 小時',scoped:true})]])assert.equal(noShortLimit('codex',list),false);
  assert.equal(noShortLimit('claude',[week]),false);
  for(const locale of ['zh-TW','en','ja','ko'])assert.ok(text(locale).noLimit&&text(locale).noShortLimit);
});
test('Claude shows the selected model limit even when exhausted',()=>{
  for(const id of ['claude','claude-account-2'])for(const used of [5,100]){
    const limits=[w('five_hour',20),w('seven_day',40),w('seven_day_opus',used)];
    assert.deepEqual(ids(pickWindows(id,limits,limits[2])),['five_hour','seven_day_opus']);
    assert.deepEqual(ids(pickWindows(id,limits,limits[1])),['five_hour','seven_day']);
  }
});
test('Claude shows every weekly model limit beside its 5-hour limit',()=>{
  const short=w('five_hour',1),week=w('seven_day',2),fable=w('seven_day_fable',3),opus=w('seven_day_opus',4);
  for(const id of ['claude','claude-account-x'])assert.deepEqual(modelLines(id,[fable,short,week,opus]),{short,weeks:[week,fable,opus]});
  for(const list of [[],[short,week],[short,fable],[week,fable],[short,week,fable,w('other',5)]])assert.equal(modelLines('claude',list),null);
  assert.equal(modelLines('codex',[short,week,fable]),null);
});
test('Antigravity gets one line per quota, 5 hours before the week',()=>{
  const g=(id,group,period)=>w(id,1,{group,label:group+' · '+period});
  const week=g('a','Gemini Models','每週'),short=g('b','Gemini Models','5 小時'),other=g('c','Claude and GPT models','每週');
  assert.deepEqual(groupLines([week,short,other]),[{group:'Gemini Models',week,short},{group:'Claude and GPT models',week:other}]);
  assert.deepEqual(groupLines([week],true),[{group:'Gemini Models',week},{group:'Claude and GPT models'}]);
  assert.deepEqual(groupLines([other],true),[{group:'Gemini Models'},{group:'Claude and GPT models',week:other}]);assert.equal(groupLines([week]).length,1);
  assert.equal(groupLines([week,short,g('d','Gemini Models','每週')]),null);
  assert.equal(groupLines([week,w('plain',1)]),null);assert.equal(groupLines([g('e','Gemini Models','Daily')]),null);assert.equal(groupLines([]),null);
});
