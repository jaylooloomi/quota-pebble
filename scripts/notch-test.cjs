// Install diagnostics in the test main process before creating a renderer.
if(process.versions.electron){
  if(!process.argv.includes('--test-mode')||!process.env.QUOTA_TEST_DATA)throw Error('Test isolation required');
  const {app}=require('electron'),fs=require('node:fs'),path=require('node:path');
  const name=process.env.QUOTA_NOTCH_LOG;
  if(!/^\d+-\d+\.jsonl$/.test(name))throw Error('Missing diagnostics');
  const record=(event,details)=>fs.appendFileSync(path.join('test-results','notch-diagnostics',name),JSON.stringify({event,...details})+'\n');
  global.notchFailures=[];
  const gone=({type,reason,exitCode})=>{global.notchFailures.push({type,reason,exitCode});record('process-gone',{type,reason,exitCode});};
  app.on('render-process-gone',(_event,_contents,details)=>gone(details));
  app.on('child-process-gone',(_event,details)=>gone(details));
  process.on('exit',exitCode=>record('main-exit',{exitCode}));
  record('listening',{});
  app.getVersion=()=>require('../package.json').version;
  require('../dist/main');
  return;
}
const { _electron: electron } = require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-notch-'));
 const evidence=path.join('test-results','notch-diagnostics');
 fs.mkdirSync(evidence,{recursive:true});
 const log=path.join(evidence,Date.now()+'-'+process.pid+'.jsonl'),started=Date.now();
 let peakCpu=0,previous=os.cpus(),recent=[];
 const record=(event,extra={})=>fs.appendFileSync(log,JSON.stringify({event,elapsedMs:Date.now()-started,peakCpu,recent,...extra})+'\n');
 const sampling=setInterval(()=>{
   const current=os.cpus();let total=0,idle=0;
   current.forEach(({times},i)=>{
     const before=previous[i]?.times;if(!before)return;
     for(const key of Object.keys(times))total+=times[key]-before[key];
     idle+=times.idle-before.idle;
   });
   previous=current;
   const cpu=total>0?Math.round(100*(1-idle/total)):null;
   peakCpu=Math.max(peakCpu,cpu||0);
   recent.push({cpu,freeMiB:Math.round(os.freemem()/1048576)});recent=recent.slice(-5);
 },1000);
 sampling.unref();
 record('start');
 const launch=async()=>{
   let instance;
   try{instance=await electron.launch({args:[__filename,'--demo','--test-mode','--test-notch'],env:{...process.env,QUOTA_TEST_DATA:dir,QUOTA_NOTCH_LOG:path.basename(log)}});}
   catch(error){
     const exit=String(error.message).match(/exitCode=(-?\d+|null), signal=([A-Z]+|null)/);
     record('launch-failed',{exitCode:exit?.[1]??null,signal:exit?.[2]??null});
     throw error;
   }
   instance.process().once('exit',(exitCode,signal)=>record('electron-exit',{exitCode,signal}));
   return instance;
 };
 let app=await launch();
 const ready=async()=>{
   // Clicks before the first render are lost, and a real pointer over the window would collapse the panel.
   await page.waitForSelector('#app-version:not(:empty)',{state:'attached'});
   await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setIgnoreMouseEvents(true);win.setIgnoreMouseEvents=()=>{};});
 };
 let page;
 try{
 page=await app.firstWindow();const errors=[];
 page.on('crash',()=>record('renderer-crash'));
 page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
 await ready();
 if(process.argv.includes('--startup-only')){record('startup-only');console.log('Startup only, no notch regression run');return;}
 await app.evaluate(({ipcMain})=>{
   ipcMain.removeHandler('weather');
   ipcMain.handle('weather',(_,city)=>{
     if(city.language)return [{id:7,name:{'zh-TW':'倫敦',ja:'ロンドン',ko:'런던'}[city.language]??'London',latitude:51,longitude:0}];
     if(city.latitude===35.68)return null;
     const hours=Array.from({length:24},(_,i)=>'2026-05-11T'+String(i).padStart(2,'0')+':00');
     // Paris is already in the next day, half an hour after the forecast's last midnight.
     return {data:{...(Math.round(city.latitude)===49?{utc_offset_seconds:Math.round((Date.parse('2026-05-12T00:30:00Z')-Date.now())/1000)}:{}),current:{time:hours[11],temperature_2m:10,apparent_temperature:11,relative_humidity_2m:83,wind_speed_10m:7,weather_code:0,is_day:1},
       hourly:{time:hours,temperature_2m:hours.map((_,i)=>i),weather_code:hours.map(()=>0)},
       daily:{time:[11,12,13,14].map(n=>'2026-05-'+n),temperature_2m_max:[14,15,17,18],temperature_2m_min:[5,6,7,9],weather_code:[0,0,1,3]}}};
   });
 });
 await page.click('#toggle');await page.click('#settings-toggle');
 await page.click('#notch-mode');
 await page.evaluate(()=>window.quota.settings({locale:'en'}));
 await page.waitForSelector('#notch');await page.waitForTimeout(450);
 const shot=async name=>{const image=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(image,'base64'));};
 record('ready');
 // The compact notch is only as wide as its content: no empty middle, equal ends.
 const snug=()=>page.evaluate(()=>{const n=document.getElementById('notch').getBoundingClientRect(),p=document.querySelector('#notch .peek').getBoundingClientRect(),kids=[...document.querySelector('#notch .peek').children].filter(x=>x.getClientRects().length).map(x=>x.getBoundingClientRect());
   return [Math.abs(n.width-p.width-52)<=2,kids.every((r,i)=>!i||r.left-kids[i-1].right<=16)];});
 await shot('compact');
 assert.deepEqual(await snug(),[true,true]);
 for(const locale of ['zh-TW','ja','ko','en']){
   await page.evaluate(lang=>window.quota.settings({locale:lang}),locale);
   await page.waitForFunction(lang=>{
     const now=new Date(),clock=document.querySelector('#notch .peek time'),two=n=>String(n).padStart(2,'0');
     return clock?.textContent===now.toLocaleDateString(lang,{month:'short',day:'numeric',weekday:'short'}).replace('日週','日 週')+two(now.getHours())+':'+two(now.getMinutes());
   },locale);
   const gaps=await page.evaluate(()=>{
     const box=s=>document.querySelector('#notch .peek '+s).getBoundingClientRect(),clock=box('time');
     document.querySelectorAll('#notch .quota b').forEach(b=>b.textContent='100%');
     return [clock.left-box('.cat canvas').right,box('.quotas').left-clock.right,document.querySelector('#notch .peek').getBoundingClientRect().right-box('.quotas').right+6];
   }).catch(()=>null);
   assert.ok(gaps?.every(gap=>gap>=6),locale+' '+gaps);
 }
 // Every visible service has its own logo and reading, in the user's order.
 const quotas=()=>page.locator('#notch .quota').evaluateAll(all=>all.map(n=>[n.dataset.provider,n.querySelector('img').getAttribute('src'),n.querySelector('b').textContent,n.classList.contains('dim')]));
 const show=patch=>page.evaluate(async p=>{await window.quota.settings(p);await new Promise(r=>setTimeout(r,150));},patch);
 await show({locale:'zh-TW',order:['claude','codex','gemini']}); // A new language also redraws the forced 100% above.
 const shownQuotas=await quotas();console.log(JSON.stringify(shownQuotas));
 assert.deepEqual(shownQuotas.map(q=>q[0]),['claude','codex','gemini']);
 assert.deepEqual(shownQuotas.map(q=>q[1]),['icons/claude.svg','icons/codex.svg','icons/gemini.svg']);
 assert.equal(shownQuotas[0][2],await page.locator('#mini-claude').textContent());assert.equal(shownQuotas[0][3],false);
 await show({visible:{codex:false},order:['gemini','claude','codex']});assert.deepEqual((await quotas()).map(q=>q[0]),['gemini','claude']);
 await show({visible:{codex:true},order:['claude','codex','gemini'],enabled:{claude:false}});assert.deepEqual((await quotas())[0].slice(2),['–',true]);
 await show({enabled:{claude:true},locale:'en'});
 // Exercise the same rotation as the compact island with synthetic weekly readings.
 const rotations=await page.evaluate(()=>{
   const original=state,fixture=structuredClone(state),id='claude-account-demo';
   fixture.accounts=[{id,label:'Studio'}];
   fixture.settings.order.push(id);
   fixture.settings.visible[id]=fixture.settings.enabled[id]=true;
   fixture.providers[id]=structuredClone(fixture.providers.claude);
   for(const key of ['claude',id]){
     for(const w of fixture.providers[key].reading.windows)w.usedPercent=key===id?90:20;
   }
   const read=()=>[document.querySelector('#mini-claude').textContent,
     document.querySelector('#notch .quota[data-provider=claude] b').textContent,
     document.querySelector('#notch .peek').title.split('\n')[0]];
   try{
     render(fixture);
     const first=read();
     advanceCompact();
     const second=read();
     advanceCompact();
     return [first,second,read()];
   }finally{render(original);}
 });
 assert.deepEqual(rotations,[['80%','80%','Claude 1/2 · 80%'],['10%','10%','Claude 2/2 · Studio · 10%'],['80%','80%','Claude 1/2 · 80%']]);
 console.log('Claude rotation',rotations);
 await page.evaluate(()=>{window.framesMs=[];let prev;function collect(now){if(prev)framesMs.push(now-prev);prev=now;if(framesMs.length<1200)requestAnimationFrame(collect);}requestAnimationFrame(collect);});
 const move=(x,y)=>page.evaluate(([x,y])=>window.dispatchEvent(new MouseEvent('mousemove',{clientX:x,clientY:y})),[x,y]);
 const away=()=>page.locator('#notch.away').count(),wide=()=>page.locator('#notch.wide').count();
 const hits=()=>app.evaluate(()=>global.notchHits.slice());
 await app.evaluate(({ipcMain})=>{global.notchHits=[];ipcMain.removeHandler('notch-hit');ipcMain.handle('notch-hit',(_,v)=>{global.notchHits.push(v);});});
 // Work in progress is counted on the compact notch; a waiting task turns it orange.
 const push=tasks=>app.evaluate(({BrowserWindow},tasks)=>{global.testTasks=tasks;const win=BrowserWindow.getAllWindows()[0];
   if(!global.realSend){global.realSend=win.webContents.send.bind(win.webContents);win.webContents.send=(channel,value)=>global.realSend(channel,channel==='state'&&(value.tasks||global.testTasks)?{...value,tasks:{...value.tasks,...global.testTasks},providers:{...value.providers,...global.testProviders},auth:{...value.auth,...global.testAuth},...global.testRoot}:value);}
 },tasks).then(()=>page.evaluate(()=>window.quota.settings({remaining:true})));
 const chips=()=>page.locator('#notch .peek .task').allTextContents();
 const orange=()=>page.locator('#notch').evaluate(n=>[n.classList.contains('waiting'),getComputedStyle(n,'::after').backgroundImage.includes('255, 159, 67')]);
 assert.deepEqual(await chips(),[]);assert.deepEqual(await orange(),[false,false]);
 await page.locator('#notch').evaluate(n=>n.classList.remove('away'));
 for(const [locale,texts] of [['ja',['確認待ち 12*','実行中 34*']],['ko',['대기 12*','실행 중 34*']],['en',['Waiting 12*','Running 34*']],['zh-TW',['等待 12*','執行中 34*']]]){
   await push({liveCoverage:true,inferred:true,counts:{waiting:12,running:34},rows:[]});await show({locale});
   assert.deepEqual(await chips(),texts);await page.waitForTimeout(400);
   const gaps=await page.evaluate(()=>{const box=s=>document.querySelector('#notch .peek '+s).getBoundingClientRect();document.querySelectorAll('#notch .quota b').forEach(b=>b.textContent='100%');return [box('.tasks').left-box('time').right,box('.quotas').left-box('.tasks').right,document.querySelector('#notch .peek').getBoundingClientRect().right-box('.quotas').right+6];});
   assert.ok(gaps.every(gap=>gap>=6),locale+' '+gaps);
 }
 assert.deepEqual(await orange(),[true,true]);await shot('waiting');
 await push({liveCoverage:true,inferred:false,counts:{waiting:0,running:2},rows:[]});
 assert.deepEqual(await chips(),['執行中 2']);assert.deepEqual(await orange(),[false,false]);
 await push({liveCoverage:false,counts:{waiting:3,running:2},rows:[]});
 assert.deepEqual(await chips(),[]);assert.deepEqual(await orange(),[false,false]);
 await show({locale:'en'});await page.waitForTimeout(400);assert.deepEqual(await snug(),[true,true]);
 await page.locator('#notch').evaluate(n=>n.classList.add('away'));
 // Shown briefly after it is turned on, then out of the way.
 await page.waitForSelector('#notch.away',{state:'attached'});await page.waitForTimeout(350);
 assert.ok(await page.locator('#notch').evaluate(n=>n.getBoundingClientRect().bottom)<=-6);
 assert.equal((await hits()).at(-1)??false,false);
 // A thin light stays at the screen edge to show where the notch is.
 const edge=()=>page.locator('#notch').evaluate(n=>{const s=getComputedStyle(n,'::after');return {top:n.getBoundingClientRect().bottom+parseFloat(s.top)-n.offsetHeight,height:parseFloat(s.height),opacity:+s.opacity};});
 await page.waitForTimeout(300);assert.deepEqual(await edge(),{top:0,height:3,opacity:1});await shot('hidden');
 // Passing below, beside or quickly through the top edge leaves it hidden and never takes the pointer.
 // Keep the 40 ms crossing on the renderer clock, below the 90 ms dwell threshold.
 await page.evaluate(async()=>{
   const point=(x,y)=>window.dispatchEvent(new MouseEvent('mousemove',{clientX:x,clientY:y}));
   point(390,30);point(200,4);point(390,4);
   await new Promise(resolve=>setTimeout(resolve,40));
   point(390,60);
 });
 await page.waitForTimeout(250);
 assert.equal(await away(),1);assert.ok(!(await hits()).includes(true));
 // Resting there shows the compact notch, but does not expand it.
 await move(390,4);await page.waitForSelector('#notch:not(.away)');await page.waitForTimeout(600);
 // The cat is drawn, moves, and keeps to its place.
 // Sleep is a single pose. Showing the cat again selects a different action.
 await page.waitForSelector('#notch .cat[data-action]');
 if(await page.locator('#notch .cat[data-action=sleep]').count()){
   await move(390,200);await page.waitForSelector('#notch.away',{state:'attached'});
   await move(390,4);await page.waitForSelector('#notch:not(.away) .cat[data-action]:not([data-action=sleep])');
 }
 const motion=await page.locator('#notch .cat canvas').evaluate(async canvas=>{
   const ctx=canvas.getContext('2d'),draw=ctx.drawImage,frames=new Set(),left=canvas.getBoundingClientRect().left;
   const action=canvas.parentElement.dataset.action;
   // Count primary source tiles only. Breathing and blending cannot advance this count.
   ctx.drawImage=function(tile,...args){
     if(this.globalCompositeOperation==='source-over'&&canvas.parentElement.dataset.action===action)frames.add(tile);
     return draw.call(this,tile,...args);
   };
   try{await new Promise(resolve=>setTimeout(resolve,900));}finally{delete ctx.drawImage;}
   return {action,count:frames.size,stable:left===canvas.getBoundingClientRect().left,
     filled:ctx.getImageData(0,0,144,144).data.some((v,i)=>i%4===3&&v>200)};
 });
 assert.ok(motion.count>1,'Expected distinct action frames: '+JSON.stringify(motion));
 assert.ok(motion.filled&&motion.stable);
 assert.equal(await wide(),0);assert.equal((await edge()).opacity,0);assert.equal((await hits()).at(-1),true);await shot('peek');
 await page.locator('#notch .peek').hover();
 assert.equal(await page.locator('#notch .peek').evaluate(n=>n.matches(':hover')&&getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)');
 await move(390,30);await page.waitForTimeout(450);assert.equal(await away(),0);
 await move(390,200);await page.waitForTimeout(420);assert.equal(await away(),1);assert.equal((await hits()).at(-1),false);
 const expand=async()=>{
   // The away class is set before the previous panel has finished folding.
   await page.waitForFunction(()=>!document.querySelector('#notch').getAnimations().length);
   await page.mouse.move(2,312);
   await page.mouse.move(390,4);
   await page.waitForSelector('#notch:not(.away)');
   await page.waitForFunction(()=>!document.querySelector('#notch').getAnimations().length);
   await page.locator('#notch .peek').click();await page.waitForSelector('#notch.wide');
 };
 await push({liveCoverage:true,inferred:true,counts:{waiting:1,running:3},rows:[]});await page.waitForTimeout(400);
 assert.deepEqual(await orange(),[true,true]);await shot('hidden-waiting');
 // Opening the notch starts on the quota page.
 await expand();await page.waitForTimeout(550);
 const board=page.locator('#notch .quota-board'),weather=page.locator('#notch .weather-board'),tab=name=>page.locator('#notch [data-page='+name+']');
 assert.equal(await board.isVisible(),true);assert.equal(await weather.isVisible(),false);
 assert.equal(await page.locator('#notch .places').isVisible(),false);
 assert.deepEqual([await tab('quota').getAttribute('aria-selected'),await tab('weather').getAttribute('aria-selected')],['true','false']);
 const cards=()=>board.locator('.service').evaluateAll(all=>all.map(n=>({id:n.dataset.provider,values:[...n.querySelectorAll('.window:not(.unlimited) b')].map(b=>b.textContent),bars:[...n.querySelectorAll('.window:not(.unlimited) i')].map(i=>i.style.width),resets:[...n.querySelectorAll('.window small')].map(s=>s.textContent),advice:n.querySelector('.advice')?.textContent??''})));
 const panel=()=>page.evaluate(()=>[...document.querySelectorAll('#cards .card')].filter(c=>!c.hidden).map(c=>({id:c.dataset.provider,values:[...c.querySelectorAll('.quota-number')].map(b=>b.textContent)})));
 const numbers=list=>Object.fromEntries(list.map(c=>[c.id,c.values]));
 const shown=await cards();console.log(JSON.stringify(shown));
 assert.deepEqual(shown.map(c=>c.id),['claude','codex','gemini']);
 assert.deepEqual(numbers(shown),numbers(await panel()));
 for(const c of shown){assert.ok(c.values.length);assert.deepEqual(c.bars,c.values);assert.ok(c.resets.every(Boolean));}
 // Codex has no 5-hour limit in the demo: its row still lines up with the others.
 const lines=()=>board.locator('.service').evaluateAll(all=>all.map(n=>[...n.querySelectorAll('.meter')].map(m=>{const r=m.getBoundingClientRect();return [Math.round(r.left),Math.round(r.width)];})));
 const lined=await lines();assert.equal(lined.length,3);for(const line of lined)assert.deepEqual(line,lined[0]);
 assert.equal(await board.locator('.service[data-provider="codex"] .unlimited i').evaluate(n=>n.style.width),'100%');
 assert.equal(await board.locator('.unlimited').count(),1);await page.screenshot({path:path.join(dir,'codex-unlimited.png')});
 assert.ok(await board.locator('.meter').evaluateAll(all=>all.every(bar=>{const a=bar.getBoundingClientRect(),b=bar.firstElementChild.getBoundingClientRect();return Math.abs(a.left-b.left)<.5&&Math.abs(b.width/a.width*100-parseFloat(bar.firstElementChild.style.width))<1;})),'bars start at the left edge');
 assert.match(shown[0].advice,/^Suggested today: [\d.]+%$/);assert.match(shown[2].advice,/^Suggested per hour: [\d.]+%$/);
 await show({remaining:false});assert.deepEqual(numbers(await cards()),numbers(await panel()));
 assert.notDeepEqual(numbers(await cards()),numbers(shown));await show({remaining:true});
 const switchSizes=new Set();
 for(const locale of ['ja','ko','en','zh-TW']){
   await show({locale});
   const pageButtons=await page.locator('#notch .pages button').evaluateAll(all=>all.map(b=>{const r=b.getBoundingClientRect();return {box:[r.x,r.y,r.width,r.height].map(Math.round),cut:b.scrollWidth>b.clientWidth};}));
   assert.ok(pageButtons.every(b=>!b.cut),locale);switchSizes.add(JSON.stringify(pageButtons));
   assert.deepEqual(await board.evaluate(n=>[n,...n.querySelectorAll('*')].filter(x=>getComputedStyle(x).display!=='inline'&&(x.scrollWidth>x.clientWidth+1||x.scrollHeight>x.clientHeight+3)).map(x=>[x.tagName,x.textContent,x.scrollWidth-x.clientWidth,x.scrollHeight-x.clientHeight])),[],locale);
 }
 assert.equal(switchSizes.size,1,'the page switch keeps its size and place in every language: '+[...switchSizes]);
 assert.deepEqual(await page.locator('#notch nav .task').allTextContents(),['等待 1*','執行中 3*']);
 await shot('quota');
 const narrow=await page.context().newCDPSession(page);
 await narrow.send('Emulation.setDeviceMetricsOverride',{width:440,height:680,deviceScaleFactor:1,mobile:false});
 await page.waitForTimeout(450);
 for(const locale of ['zh-TW','en','ko','ja']){
   await show({locale});
   assert.equal(await page.evaluate(()=>innerWidth),440);
   await page.screenshot({path:path.join(dir,'quota-440-'+locale+'.png')});
   assert.deepEqual(await page.locator('#notch nav button,#notch .tools button,#notch .window>span,#notch .window small span').evaluateAll(nodes=>
     nodes.filter(n=>n.scrollWidth>n.clientWidth).map(n=>[n.textContent,n.scrollWidth,n.clientWidth])),[],locale);
 }
 const reset=new Date(Date.now()+2*864e5).toISOString();
 const sample=(id,label,usedPercent,group)=>({id,label,usedPercent,group,resetsAt:reset});
 const readyProvider=(provider,windows)=>({enabled:true,status:'ready',updatedAt:new Date().toISOString(),reading:{provider,windows}});
 await app.evaluate((_,providers)=>{global.testProviders=providers;},{
   claude:readyProvider('claude',[sample('five_hour','本次工作階段',20),sample('seven_day_fable','Fable · Code · 每週',100)]),
   codex:readyProvider('codex',[sample('spark5','GPT-5.3-Codex-Spark · 5 小時',40),sample('spark7','GPT-5.3-Codex-Spark · 7 天',80)]),
   gemini:readyProvider('gemini',[sample('g5','Claude · 5 小時',50,'Claude and GPT models'),sample('gw','Argon · 每週',60,'Gemini 4 Argon')])
 });
 // Antigravity: two quotas of two limits each, and a limit it leaves out keeps its place.
 for(const width of [784,710,600,440]){
   await narrow.send('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:false});
   await page.waitForTimeout(450);
   for(const locale of ['zh-TW','en','ja','ko']){
     await show({locale,paceWindows:{claude:'seven_day_fable'}});
     const key='quota-long-'+width+'-'+locale;
     assert.equal(await page.evaluate(()=>innerWidth),width);
     await page.screenshot({path:path.join(dir,key+'.png'),clip:{x:0,y:0,width,height:430}});
     const labels=board.locator('.window>span');
     assert.equal(await labels.count(),8,key);assert.equal(await board.locator('[data-provider=gemini] .window.idle').count(),2,key);
     assert.deepEqual(await labels.evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth||
       n.scrollHeight>n.clientHeight||n.closest('.window').offsetHeight>n.closest('.service').clientHeight).map(n=>[n.textContent,n.scrollWidth,n.clientWidth,n.scrollHeight,n.clientHeight])),[],key);
     const spark=await board.locator('[data-provider=codex] .window>span').allTextContents();
     assert.deepEqual(spark.map(t=>t.match(/Spark · (\d+)/)?.[1]),['5','7'],key);
     assert.deepEqual(await page.locator('#cards [data-provider=codex] .window-label').allTextContents(),
       spark.map(t=>'GPT-5.3-Codex-'+t),key);
     assert.equal(await board.locator('.danger b').first().evaluate(n=>getComputedStyle(n).color),'rgb(255, 133, 133)');
   }
 }
 const opusWindows=['five_hour','seven_day','seven_day_opus'].map((id,i)=>({
   id,label:['本次工作階段','每週 · 所有模型','Opus · 每週'][i],usedPercent:[20,40,100][i],resetsAt:new Date(Date.now()+864e5).toISOString()
 }));
 await app.evaluate((_,windows)=>{global.testProviders={claude:{enabled:true,status:'ready',updatedAt:new Date().toISOString(),reading:{provider:'claude',windows}}};},opusWindows);
 await show({locale:'zh-TW',paceWindows:{claude:'seven_day_opus'}});
 const claudeRow=board.locator('.service[data-provider=claude]');
 assert.match(await claudeRow.locator('.window').last().innerText(),/Opus.*\s+0%/);
 assert.match(await claudeRow.locator('.advice').innerText(),/ 0%$/);
 assert.equal(await claudeRow.locator('.more').count(),0,'no click is needed to see a model limit');
 for(const width of [440,784]){
   await narrow.send('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:false});await page.waitForTimeout(450);
   for(const locale of ['en','ja','ko','zh-TW']){
     await show({locale});await page.screenshot({path:path.join(dir,'claude-models-'+width+'-'+locale+'.png')});
     const boxes=await claudeRow.evaluate(n=>[...n.querySelectorAll('.window')].map(x=>{const r=x.getBoundingClientRect(),c=n.getBoundingClientRect();return {left:Math.round(r.left),top:r.top,bottom:r.bottom,inside:r.top>=c.top-.5&&r.bottom<=c.bottom+.5,cut:[...x.querySelectorAll('span')].some(s=>s.offsetWidth&&s.scrollWidth>s.clientWidth)};}));
     assert.equal(boxes.length,3);assert.ok(boxes.every(b=>b.inside&&!b.cut),width+locale+JSON.stringify(boxes));
     assert.ok(boxes[1].left===boxes[2].left&&boxes[0].left<boxes[1].left&&boxes[2].top>=boxes[1].bottom-1,'weekly limits stack beside the 5-hour one');
   }
 }
 await app.evaluate(()=>{for(const w of global.testProviders.claude.reading.windows)w.resetsAt=new Date(Date.now()-1000).toISOString();});
 await show({paceWindows:{claude:'seven_day_opus'}});
 for(const value of await claudeRow.locator('.window').allInnerTexts())assert.match(value,/100%/);
 await app.evaluate(()=>{global.testProviders=undefined;});
 await narrow.send('Emulation.clearDeviceMetricsOverride');await narrow.detach();await show({paceWindows:{claude:'seven_day'}});
 await show({enabled:{claude:false},visible:{codex:false}});
 assert.deepEqual((await cards()).map(c=>[c.id,c.values.length]),[['claude',0],['gemini',2]]);
 assert.equal(await board.locator('.service').first().locator('.note').textContent(),'已暫停');
 assert.deepEqual(await board.locator('.fix').allTextContents(),['前往處理']);await shot('quota-paused');
 await show({enabled:{claude:true},visible:{codex:true},locale:'en'});await push({liveCoverage:false});
 // Real shapes the demo lacks: grouped windows, extra limits, long or missing plan names, a signed-out service.
 const lasting=new Date(Date.now()+3*864e5).toISOString(),limit=(id,label,usedPercent,group)=>({id,label,usedPercent,resetsAt:lasting,group});
 await app.evaluate((_,providers)=>{global.testProviders=providers;},{
   claude:{enabled:true,status:'signed_out',reading:null,error:null,updatedAt:null},
   gemini:{enabled:true,status:'ready',updatedAt:new Date().toISOString(),reading:{provider:'gemini',plan:null,source:'t',windows:[limit('g5','Gemini · 5 小時',20,'Gemini Models'),limit('gw','Gemini · 每週',30,'Gemini Models')]}},
   codex:{enabled:true,status:'ready',updatedAt:new Date().toISOString(),reading:{provider:'codex',plan:'Enterprise Agreement Plan',source:'t',windows:[limit('5h','5 小時',60),limit('7d','7 天',40),limit('s5','GPT-5.3-Codex-Spark · 5 小時',50),limit('s7','GPT-5.3-Codex-Spark · 7 天',10)]}}});
 for(const locale of ['en','ko','zh-TW','ja']){
   await show({locale});
   const same=await page.evaluate(()=>{
     const card=id=>document.querySelector('#cards .card[data-provider='+id+']'),mine=id=>document.querySelector('#notch .service[data-provider='+id+']');
     return {note:[mine('claude').querySelector('.note').textContent,card('claude').querySelector('.status-label').textContent],
       labels:[[...mine('gemini').querySelectorAll('.window:not(.idle)>span')].map(n=>n.textContent).sort(),[...card('gemini').querySelectorAll('.window-label')].map(n=>n.textContent).sort()],
       peek:document.querySelector('#notch .peek').title.split('\n').find(line=>line.startsWith('Claude')),mini:document.querySelector('#mini-claude').textContent};
   });
   assert.equal(same.note[0],same.note[1],locale);assert.deepEqual(same.labels[0],same.labels[1],locale);assert.equal(same.peek,'Claude · '+same.mini,locale);
 }
 const tier=id=>board.locator('.service[data-provider='+id+'] .tier').evaluateAll(all=>all.map(n=>[n.textContent,n.title]));
 assert.deepEqual(await tier('gemini'),[]);assert.deepEqual(await tier('codex'),[['Enterprise Agreement Plan','Enterprise Agreement Plan']]);
 assert.ok(await board.locator('.service[data-provider=codex] h3').evaluate(n=>n.scrollWidth<=n.clientWidth+1),'a long plan never squeezes the name');
 assert.deepEqual((await cards()).find(c=>c.id==='codex').values,['40%','60%']);
 assert.equal(await board.locator('.service[data-provider=codex] .more').textContent(),'+2');await shot('quota-real');
 await show({locale:'en'});
 await board.locator('.service[data-provider=codex] .more').click();
 const details=page.locator('#quota-details');
 await details.waitFor();
 assert.equal(await details.locator('h2').textContent(),'Codex · All quota limits');
 assert.deepEqual(await details.locator('h3').allTextContents(),['Codex','GPT-5.3-Codex-Spark']);
 assert.deepEqual(await details.locator('.group-limit>span').allTextContents(),['5 hours','7 days','5 hours','7 days']);
 assert.equal(await details.locator('.quota-details-note').isVisible(),false);
 await shot('codex-limits');
 await page.click('#notch .back');await board.waitFor();await show({locale:'ja'});
 await app.evaluate(()=>{global.testProviders=undefined;});
 // With every service hidden there is still a way on.
 await show({visible:{claude:false,codex:false,gemini:false},locale:'zh-TW'});
 assert.match(await board.textContent(),/所有服務已隱藏/);assert.equal(await board.locator('.fix').count(),1);
 await show({visible:{claude:true,codex:true,gemini:true},locale:'en'});
 // More accounts make shorter rows, never a scroll bar, and none disappears without a word.
 const added=[],fits=()=>board.evaluate(n=>({over:[n,...n.querySelectorAll('*')].filter(x=>getComputedStyle(x).display!=='inline'&&(x.scrollWidth>x.clientWidth+1||x.scrollHeight>x.clientHeight+3)).map(x=>x.textContent),bar:n.offsetHeight-n.clientHeight,rows:[...n.children].map(x=>x.getBoundingClientRect()).every((r,i,all)=>!i||r.top>=all[i-1].bottom-1&&r.left===all[0].left),last:n.lastElementChild.textContent,inside:n.lastElementChild.getBoundingClientRect().bottom<=n.getBoundingClientRect().bottom}));
 for(let total=4;total<=8;total++){
   added.push(await page.evaluate(async ([name,kind])=>(await window.quota.addAccount(name,kind)).id,['個人 '+total,['claude','codex','gemini'][total%3]]));
   await page.waitForFunction(n=>[...document.querySelectorAll('#cards .card')].filter(c=>!c.hidden).length===n,total);
   for(const locale of ['en','ja','ko','zh-TW']){
     await show({locale});const f=await fits();
     assert.deepEqual([f.over,f.bar<=2,f.rows,f.inside],[[],true,true,true],total+' '+locale);
     assert.equal(await board.locator('.service').count(),total);
   }
   if(total!==5)await shot('quota-'+total);
   if(total<5)continue;
   const metrics=await page.context().newCDPSession(page);
   await app.evaluate((_,providers)=>{global.testProviders=providers;},{
     codex:readyProvider('codex',[sample('5h','5 小時',70),sample('7d','7 天',60),
       {...sample('spark5','GPT-5.3-Codex-Spark · 主要窗口',90),scoped:true},
       {...sample('spark7','GPT-5.3-Codex-Spark · 次要窗口',99),scoped:true}]),
     gemini:readyProvider('gemini',[sample('pro','gemini-3-pro-preview · REQUESTS',1),sample('flash','gemini-flash',10)]),
     claude:readyProvider('claude',[sample('five_hour','本次工作階段',15),sample('seven_day_scoped','模型專屬 · 每週',70)])
   });
   for(const width of [440,560,700,760,761,784]){
     await metrics.send('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:false});
     await show({locale:'en',paceWindows:{codex:'spark7',claude:'seven_day_scoped'}});
     await page.waitForTimeout(400);
     const key='quota-'+total+'-'+width;
     assert.deepEqual(await board.evaluate(n=>{
       const bad=[];
       if(n.scrollHeight>n.clientHeight)bad.push('scroll');
       for(const el of n.querySelectorAll('.window>span,.window b,.actions button')){
         const box=el.getBoundingClientRect(),row=el.closest('.service').getBoundingClientRect();
         if(el.scrollWidth>el.clientWidth||box.top<row.top-.5||box.bottom>row.bottom+.5)bad.push(el.textContent);
       }
       return bad;
     }),[],key);
     assert.match(await board.innerText(),/Spark · Secondary window/);
     assert.match(await board.innerText(),/Model-specific · Weekly/);
     if(total===5||total===8)await page.screenshot({path:path.join(dir,key+'.png')});
   }
   await metrics.send('Emulation.clearDeviceMetricsOverride');await metrics.detach();
   await app.evaluate(()=>{global.testProviders=undefined;});
   await show({locale:'zh-TW',paceWindows:{codex:'',claude:'seven_day'}});
 }
 // Added accounts of every service can be moved, and keep their place after a restart.
 assert.deepEqual(await page.evaluate(async order=>{await window.quota.settings({order});return (await window.quota.getState()).settings.order;},[...added,'claude','codex','gemini']),[...added,'claude','codex','gemini']);
 await show({order:['claude','codex','gemini',...added]});
 assert.equal(await page.evaluate(id=>{const own=state.providers.codex.status;state.providers.codex.status='stale';renderCompact(id,'codex');const healthy=document.querySelector('.compact-provider.codex .mini-logo').getAttribute('src');state.providers.codex.status=own;return healthy;},added[0]),'icons/codex.svg');
 // Two logins to one account are one row; the account page still has both, so that one can be removed.
 await app.evaluate((_,{copy,providers})=>{global.testProviders=providers;global.testRoot={duplicates:{[copy]:'gemini'}};},{copy:added[1],providers:{
   gemini:readyProvider('gemini',[sample('gw','Gemini Models · 每週',2,'Gemini Models'),sample('g5','Gemini Models · 5 小時',1,'Gemini Models'),sample('cw','Claude and GPT models · 每週',100,'Claude and GPT models')])}});
 for(const locale of ['en','ja','ko','zh-TW']){
   await show({locale});const f=await fits();assert.deepEqual([f.over,f.bar<=2,f.rows,f.inside],[[],true,true,true],'copy '+locale);
   assert.equal(await board.locator('.service').count(),7);assert.equal(await board.locator('[data-provider="'+added[1]+'"]').count(),0);
 }
 assert.deepEqual(await board.locator('[data-provider=gemini] .window').evaluateAll(all=>all.map(n=>[n.querySelector('span').textContent,n.querySelector('b').textContent])),
   [['Gemini · 5 小時','99%'],['Gemini · 每週','98%'],['Claude／GPT · 5 小時','–'],['Claude／GPT · 每週','0%']]);
 assert.match(await board.locator('[data-provider=gemini] .idle').getAttribute('title'),/每週額度用完/);
 assert.equal(await page.locator('.compact-provider.gemini .account-count').textContent(),'1/2');await shot('antigravity-lines');
 assert.equal(await page.evaluate(id=>cardNodes[id].hidden,added[1]),true,'the floating panel shows it once too');
 // A used-up account of which Google reports only one limit still has both lines.
 await app.evaluate(()=>{const all=global.testProviders.gemini.reading.windows;global.keptWindows=all;global.testProviders.gemini.reading.windows=[{...all[0],usedPercent:100}];});
 for(const locale of ['en','ja','ko','zh-TW']){await show({locale});const f=await fits();assert.deepEqual([f.over,f.bar<=2,f.rows,f.inside],[[],true,true,true],'one limit '+locale);}
 assert.deepEqual(await board.locator('[data-provider=gemini] .window').evaluateAll(all=>all.map(n=>[n.querySelector('span').textContent,n.querySelector('b').textContent])),
   [['Gemini · 5 小時','–'],['Gemini · 每週','0%'],['Claude／GPT · 5 小時','–'],['Claude／GPT · 每週','–']]);await shot('antigravity-one-limit');
 await app.evaluate(()=>{global.testProviders.gemini.reading.windows=global.keptWindows;});await show({locale:'zh-TW'});
 // With four services the reset times stay, also when one of them needs two lines.
 for(const locale of ['ko','zh-TW']){
   await show({locale,visible:{[added[2]]:false,[added[3]]:false,[added[4]]:false}});const f=await fits();
   assert.deepEqual([f.over,f.bar<=2,f.rows,f.inside],[[],true,true,true],'four '+locale);
   assert.equal(await board.locator('.service').count(),4);assert.equal(await board.locator('.window small').first().isVisible(),true);
 }
 await shot('antigravity-four');
 await show({pacing:true});assert.equal(await board.locator('[data-provider=gemini] .more').textContent(),'+1','the 5-hour limit has no pace bar, so the row says it is there');
 assert.deepEqual(await board.locator('[data-provider=gemini] .pace>span').allTextContents(),['Claude／GPT · 每週 · 保留 0%','Gemini · 每週 · 保留 10%']);
 for(const locale of ['en','ja','ko','zh-TW']){await show({locale});const f=await fits();assert.deepEqual([f.over,f.bar<=2,f.rows,f.inside],[[],true,true,true],'pace lines '+locale);}
 await shot('pace-lines');
 await show({pacing:false,visible:{[added[2]]:true,[added[3]]:true,[added[4]]:true}});
 await tab('accounts').click();const copyCard=page.locator('#cards .card[data-provider="'+added[1]+'"]');
 assert.equal(await copyCard.locator('.status-label').textContent(),'重複帳號');assert.match(await copyCard.locator('.connection-status').getAttribute('title'),/和 Antigravity 是同一個帳號/);
 assert.equal(await copyCard.locator('.remove-account').isVisible(),false,'seldom used actions wait in the menu');await shot('accounts-copy');
 // One menu per account, inside the notch: the same press opens and closes it.
 await copyCard.locator('.account-more').click();assert.equal(await copyCard.locator('.remove-account').isVisible(),true);assert.equal(await copyCard.locator('.account-logout').isVisible(),false,'removing covers signing out');
 assert.equal(await copyCard.locator('.account-menu').evaluate(n=>{const a=n.getBoundingClientRect(),b=document.getElementById('island').getBoundingClientRect();return a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom;}),true,'the menu stays inside');
 await shot('accounts-menu');await copyCard.locator('.account-more').click();assert.equal(await copyCard.locator('.remove-account').isVisible(),false);
 await copyCard.locator('.account-more').click();await page.keyboard.press('Escape');assert.equal(await copyCard.locator('.account-menu').isVisible(),false);assert.equal(await page.locator('#notch.wide').count(),1,'Escape closes only the menu');
 await copyCard.locator('.account-more').click();await copyCard.locator('.rename-account').click();assert.equal(await copyCard.locator('.account-menu').isVisible(),false);assert.equal(await copyCard.locator('.rename-input').isVisible(),true);await shot('accounts-rename');await copyCard.locator('.rename-editor button').last().click();
 for(const locale of ['en','ja','ko','zh-TW']){await show({locale});assert.deepEqual(await page.locator('#notch .grouped .card:not([hidden]),#notch .account-group').evaluateAll(all=>all.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent)),[],locale+': an account row fits');if(locale!=='zh-TW')await shot('accounts-'+locale);}
 await tab('quota').click();
 await app.evaluate(()=>{global.testProviders=undefined;global.testRoot=undefined;});await show({locale:'zh-TW'});
 // A long name stays clear of the buttons beside it.
 for(const [i,name] of ['Antigravity 個人','Personal account no. 1','很長很長的工作帳號名稱測試'].entries())assert.equal((await page.evaluate(([id,name])=>window.quota.renameAccount(id,name),[added[i],name])).ok,true);
 await tab('accounts').click();await page.waitForTimeout(430);await shot('accounts-long');
 assert.deepEqual(await page.locator('#notch .card').evaluateAll(cards=>cards.filter(c=>{const a=c.querySelector('h2').getBoundingClientRect();return [...c.querySelectorAll('.account-usage,.account-actions button')].map(b=>b.getBoundingClientRect()).some(b=>b.width&&a.right>b.left&&a.left<b.right&&a.bottom>b.top&&a.top<b.bottom);}).map(c=>c.querySelector('h2').textContent)),[]);
 await tab('quota').click();
 for(const id of added)await page.evaluate(id=>window.quota.removeAccount(id),id);
 await show({locale:'en'});assert.equal(await board.locator('.service').count(),3);
 // Arrow keys move between the pages, and weather is one click away.
 await tab('quota').focus();await page.keyboard.press('ArrowLeft');assert.equal(await tab('weather').getAttribute('aria-selected'),'true');
 assert.equal(await tab('weather').evaluate(n=>n===document.activeElement),true);
 await page.keyboard.press('ArrowRight');assert.equal(await board.isVisible(),true);
 await tab('weather').click();await page.waitForSelector('.weather-board h2');assert.equal(await board.isVisible(),false);await shot('weather-now');await page.waitForTimeout(250);await shot('wide');
 assert.equal(await page.locator('#notch .hours em').count(),8);
 assert.deepEqual(await page.locator('#notch .weather-board .days>div').evaluateAll(rows=>rows.map(r=>r.classList.contains('today'))),[true,false,false,false]);
 assert.equal(await page.locator('#notch .hours>div').count(),8);
 assert.equal(await page.locator('#notch .weather-board').evaluate(n=>n.scrollHeight<=n.clientHeight),true);
 assert.equal(await page.locator('#notch .today').getAttribute('aria-current'),'date');
 // The date is the largest thing on the page and stands to the left of everything else.
 assert.deepEqual(await page.locator('#notch .date').evaluate(n=>[...n.children].map(c=>c.textContent)),['May','11','Monday']);
 assert.equal(await page.locator('#notch .weather-board').evaluate(n=>{const left=n.querySelector('.date').getBoundingClientRect().right,size=e=>parseFloat(getComputedStyle(e).fontSize),day=size(n.querySelector('.date time'));return [...n.querySelectorAll('.now,.hours,.days')].every(e=>e.getBoundingClientRect().left>=left)&&[...n.querySelectorAll('h2,strong,b,span')].every(e=>size(e)<day);}),true);
 for(const locale of ['zh-TW','ja','ko','en']){
   await page.evaluate(lang=>window.quota.settings({locale:lang}),locale);
   await page.waitForSelector('#notch .weather-board h2');
   assert.equal(await page.locator('#notch .weather-board').evaluate(n=>n.scrollWidth<=n.clientWidth&&[...n.querySelectorAll('strong,small,dt,dd,.days span')].every(e=>e.scrollWidth<=e.clientWidth)),true,'cut-off text in '+locale);
   await shot('weather-'+locale);
 }
 // The hours keep apart and the page fits at every width.
 const sizes=await page.context().newCDPSession(page);
 for(const width of [784,783,710,560,440]){
   await sizes.send('Emulation.setDeviceMetricsOverride',{width,height:680,deviceScaleFactor:1,mobile:false});await page.waitForTimeout(250);
   assert.deepEqual(await page.locator('#notch .weather-board').evaluate(n=>{const hours=[...n.querySelectorAll('.hours span')].map(e=>e.getBoundingClientRect());return [n.scrollWidth<=n.clientWidth,n.scrollHeight<=n.clientHeight,hours.every((r,i)=>!i||r.left>=hours[i-1].right+3)];}),[true,true,true],'weather at '+width);
 }
 await sizes.send('Emulation.clearDeviceMetricsOverride');await sizes.detach();
 await show({locale:'en'});await page.locator('.places button').nth(1).click();
 await page.getByText('Tokyo · Offline').waitFor();
 assert.ok(await page.locator('#notch .weather-board').evaluate(n=>{const range=document.createRange();range.selectNodeContents(n);const text=range.getBoundingClientRect(),box=n.getBoundingClientRect();return Math.abs(text.left-box.left-(box.right-text.right))<4;}),'the offline message is centred');
 await page.locator('.places button').nth(2).click();await page.getByText('Paris · 11:00').waitFor();
 assert.equal(await page.locator('#notch .date time').textContent(),'12');
 assert.deepEqual(await page.locator('#notch .days>div').evaluateAll(rows=>rows.map(r=>r.classList.contains('today')&&r.getAttribute('aria-current')==='date')),[false,true,false,false]);
 await page.locator('.places button').last().click();await page.fill('#notch .sky input','London');await page.press('#notch .sky input','Enter');await page.click('#notch .sky form div button');
 await page.getByText('London · 11:00').waitFor();
 // City names follow the language, also those the user added.
 const cityNames=()=>page.locator('#notch .places button').allTextContents();
 for(const [locale,names] of [['zh-TW',['台北','東京','巴黎','紐約','倫敦']],['ja',['台北','東京','パリ','ニューヨーク','ロンドン']],['ko',['타이베이','도쿄','파리','뉴욕','런던']],['en',['Taipei','Tokyo','Paris','New York','London']]]){
   await show({locale});await page.waitForFunction(names=>names.every((n,i)=>document.querySelectorAll('#notch .places button')[i]?.textContent===n),names);
   assert.deepEqual((await cityNames()).slice(0,5),names);assert.match(await page.locator('#notch .weather-board strong').first().textContent(),new RegExp('^'+names[4]+' · 11:00'));
   if(locale==='zh-TW')await shot('weather-zh');
 }
 // On a narrow screen the task numbers never push the cat or the readings off it.
 await push({liveCoverage:true,inferred:true,counts:{waiting:12,running:34},rows:[]});await show({locale:'ja'});
 const cdp=await page.context().newCDPSession(page);
 await move(2,312);await page.waitForSelector('#notch.away',{state:'attached'});
 for(const width of [610,540,440]){
   await cdp.send('Emulation.setDeviceMetricsOverride',{width,height:318,deviceScaleFactor:0,mobile:false});await page.waitForTimeout(450);
   const room=await page.evaluate(()=>{const box=s=>document.querySelector('#notch .peek '+s).getBoundingClientRect(),n=document.getElementById('notch').getBoundingClientRect();return [innerWidth,n.left,innerWidth-n.right,box('.cat canvas').left,innerWidth-box('.quotas').right,box('.quotas').left-box('.tasks').right];});
   assert.equal(room[0],width);assert.ok(room.slice(1).every(v=>v>=-.5),'narrow '+room);
 }
 await cdp.send('Emulation.clearDeviceMetricsOverride');await push({liveCoverage:false});await show({locale:'en'});await page.waitForTimeout(400);
 // Re-enter while the width transition is still running, before the ordinary settled cycles.
 await expand();await page.waitForTimeout(450);
 // Observe both class changes in the renderer. Playwright round trips can outlast
 // the 360 ms transition on a busy host, even when the pointer arrived in time.
 await page.evaluate(()=>{
   const notch=document.getElementById('notch');
   window.reentry=null;
   let folded=false;
   const observer=new MutationObserver(()=>{
     if(notch.classList.contains('away')){
       if(!folded){
         folded=true;
         window.dispatchEvent(new MouseEvent('mousemove',{clientX:390,clientY:4}));
       }
     }else if(folded){
       observer.disconnect();
       window.reentry=notch.getAnimations().some(a=>a.transitionProperty==='width');
       notch.querySelector('.peek').click();
     }
   });
   observer.observe(notch,{attributes:true,attributeFilter:['class']});
 });
 await page.locator('#notch .fold').click();
 await page.waitForFunction(()=>window.reentry!==null);
 assert.equal(await page.evaluate(()=>window.reentry),true,'re-entry during width transition');
 assert.equal(await wide(),1);assert.equal(await board.isVisible(),true);
 for(let i=0;i<30;i++){
   await page.mouse.move(2,312);await page.waitForFunction(()=>document.getElementById('notch').classList.contains('away'),null,{timeout:1000});
   assert.equal(await wide(),0);
   await page.waitForFunction(()=>!document.querySelector('#notch').getAnimations().length);
   await page.mouse.move(390,10);await page.waitForFunction(()=>!document.getElementById('notch').classList.contains('away'),null,{timeout:1000});
   assert.equal(await wide(),0);
   await page.evaluate(()=>document.querySelector('#notch .peek').click());assert.equal(await wide(),1);
   assert.equal(await board.isVisible(),true); // Always opens on the quota page.
 }
 const times=await page.evaluate(()=>framesMs.slice().sort((a,b)=>a-b));
 console.log('Virtual display frames',times.length,'p95 ms',times[Math.floor(times.length*.95)]);
 if(process.env.NOTCH_FULL_CYCLES==='1'){
   const metrics=await page.evaluate(async()=>{
     const root=document.getElementById('notch'),intervals=[],compact=root.offsetWidth;
     let last,maxError=0,done=false;
     function sample(now){
       if(last)intervals.push(now-last);
       last=now;
       const rect=root.getBoundingClientRect();
       maxError=Math.max(maxError,Math.abs(rect.x+rect.width/2-innerWidth/2));
       if(!done)requestAnimationFrame(sample);
     }
     requestAnimationFrame(sample);
     for(let i=0;i<30;i++){
       for(const [x,y,wait,width,height] of [[2,312,800,compact,45],[390,10,480,784,0]]){
         window.dispatchEvent(new MouseEvent('mousemove',{clientX:x,clientY:y}));
         if(width===784){await new Promise(r=>setTimeout(r,140));root.querySelector('.peek').click();}
         await new Promise(r=>setTimeout(r,wait));
         if(root.getBoundingClientRect().top>(width===784?0:-51))throw Error('Wrong resting place at cycle '+i);
         if(root.offsetWidth!==width||height&&root.offsetHeight!==height)throw Error('Incomplete transition at cycle '+i);
       }
     }
     done=true;
     return {samples:intervals.length,p95:intervals.sort((a,b)=>a-b)[Math.floor(intervals.length*.95)],maxError};
   });
   console.log('Full cycles',metrics);
   assert.ok(metrics.maxError<=1);
   assert.ok(metrics.p95<=20);
 }
 // Every page of the panel is inside the notch: nothing cut off, no scroll bar, none of its old frame.
 const old=()=>page.evaluate(()=>['.panel-header','.context-line','.bar','#pet-stage'].filter(s=>{const n=document.querySelector(s);return n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden';}));
 const room=()=>page.evaluate(()=>{const n=document.getElementById('notch').getBoundingClientRect(),body=document.querySelector('.panel-body'),foot=document.querySelector('#notch footer').getBoundingClientRect(),fold=document.querySelector('#notch .fold').getBoundingClientRect();
   return {scroll:Math.max(0,body.scrollHeight-body.clientHeight),wide:Math.max(0,body.scrollWidth-body.clientWidth),inside:n.bottom<=innerHeight&&foot.height>0&&foot.bottom<=n.bottom-8,fold:[fold.x,fold.y,fold.width,fold.height].map(Math.round)+''};});
 const places=new Set();
 for(const locale of ['zh-TW','en','ja','ko']){
   await show({locale});
   for(const [name,content] of [['accounts','#cards'],['tasks','#task-panel'],['messages','#messages-panel'],['settings','#settings']]){
     await (name==='settings'?page.click('#notch #settings-toggle'):tab(name).click());await page.waitForSelector('#notch '+content);await page.waitForTimeout(430);
     const r=await room();places.add(r.fold);assert.deepEqual([r.scroll,r.wide,r.inside,await old()],[0,0,true,[]],locale+' '+name);
     if(name!=='settings')assert.equal(await tab(name).getAttribute('aria-selected'),'true');
     if(name==='settings')assert.equal(await page.locator('#notch .floating-only').evaluateAll(all=>all.length>0&&all.every(n=>!n.offsetParent)),true,'the notch lists only what it uses');
     if(locale==='zh-TW')await shot('page-'+name);
   }
   await page.click('#notch #settings-toggle');
 }
 assert.equal(places.size,1,'the fold button keeps its place');
 await show({locale:'zh-TW'});await tab('quota').click();
 // Trends, every limit and pacing open from a row, and lead back to the rows.
 await page.locator('#notch .service[data-provider=claude] .trend').click();await page.locator('#notch .card.alone .trend-chart').waitFor();await page.waitForTimeout(430);
 assert.equal(await page.locator('#notch .card').evaluateAll(all=>all.filter(c=>c.getClientRects().length).length),1);assert.equal((await room()).scroll,0);await shot('trend');
 await page.click('#notch .back');assert.equal(await board.isVisible(),true);
 await page.click('#notch [data-mode=pacing]');await page.locator('#notch .window.pace').first().waitFor();await shot('pacing');
 await page.locator('#notch .window .link').first().click();await page.waitForSelector('#notch #pace-details');await page.waitForTimeout(430);assert.equal((await room()).scroll,0);await shot('pacing-details');
 await page.click('#notch .back');await page.click('#notch [data-mode=used]');assert.equal(await page.locator('#notch [data-mode=used]').getAttribute('aria-pressed'),'true');
 await page.click('#notch [data-mode=remaining]');
 // A row can be moved with the keyboard, in the same order as everywhere else.
 await page.locator('#notch .service[data-provider=codex] .grip').focus();await page.keyboard.press('Alt+ArrowUp');
 await page.waitForFunction(()=>document.querySelector('#notch .service').dataset.provider==='codex');
 assert.equal((await page.evaluate(()=>window.quota.getState())).settings.order[0],'codex');await show({order:['claude','codex','gemini']});
 // Where tasks come from is one line of dots; a reason is a tooltip, never a code on the page.
 await app.evaluate(()=>{global.testTasks={liveCoverage:true,counts:{running:1,waiting:0,idle:2},rows:[],connection:'local',localSource:{available:true},remote:{enabled:true,connected:true,error:'PARTIAL_HOSTS',hosts:[{name:'Desk',state:'ready'},{name:'Laptop',state:'offline',error:'OFFLINE'}]},native:{claude:{available:true,count:1},antigravity:{available:false,count:0}},claudeRemote:{available:false,profiles:[{label:'Claude',error:'HTTP_401',count:0}]},antigravityRemote:{available:false,error:'HELPER_FAILED',hosts:[]}};});
 await tab('tasks').click();for(const locale of ['en','ja','ko','zh-TW']){await show({locale});await page.waitForTimeout(80);
   assert.deepEqual(await page.locator('.task-source-strip [data-state]').evaluateAll(all=>all.map(n=>n.dataset.state)),['on','on','on','problem','off','problem'],locale);
   assert.equal(await page.locator('#task-panel').evaluate(n=>/HTTP_401|HELPER_FAILED/.test(n.innerText)),false);assert.match(await page.locator('.task-source-strip [data-state=problem]').first().getAttribute('title'),/HTTP_401/);}
 assert.match(await page.locator('.task-source-strip [data-state]').nth(1).getAttribute('title'),/Laptop: OFFLINE/);
 await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('task-diagnostics-copy');ipcMain.handle('task-diagnostics-copy',()=>{global.copied=(global.copied??0)+1;return {ok:true};});});
 await page.click('.task-source-strip');await page.locator('.task-source-copied',{hasText:'已複製'}).waitFor();assert.equal(await app.evaluate(()=>global.copied),1);await page.waitForFunction(()=>!document.querySelector('.task-source-copied').textContent);
 await shot('tasks-sources');await app.evaluate(()=>{global.testTasks=undefined;});await tab('quota').click();
 // Typing keeps the notch open when the pointer leaves; without it the notch closes.
 await page.click('#notch .add');await page.waitForSelector('#account-label');
 // Every service can be chosen, in every language, and the choice decides what is added.
 for(const locale of ['en','ja','ko','zh-TW']){
   await show({locale});assert.equal(await page.locator('#add-account-form').evaluate(n=>[n,...n.querySelectorAll('.account-kind *')].every(x=>x.tagName==='INPUT'||x.scrollWidth<=x.clientWidth+1)),true,locale);
 }
 for(const kind of ['codex','gemini']){
   if(await page.locator('#add-account-form').isHidden())await page.click('.account-group[data-kind='+kind+'] .add-to-group');
   else await page.locator('.account-kind label',{hasText:kind==='codex'?'Codex':'Antigravity'}).click();
   assert.equal(await page.locator('#add-account-form [name=provider]:checked').inputValue(),kind);await shot('add-account-'+kind);
   await page.fill('#account-label','工作 '+kind);await page.press('#account-label','Enter');
   await page.waitForFunction(kind=>activeDetail?.startsWith(kind+'-account-'),kind);
   const id=await page.evaluate(()=>activeDetail);assert.equal(await page.locator('#notch .card[data-provider="'+id+'"] .provider-icon img').getAttribute('src'),'icons/'+kind+'.svg');
   await app.evaluate((_,id)=>{global.testAuth={[id]:{pending:true,phase:'code',message:'瀏覽器授權後，將頁面提供的授權碼貼在下方，App 會自動完成連接與同步。',codeRequired:true,canReopen:true}};},id);await show({locale:'zh-TW'});
   const card=page.locator('#notch .card[data-provider="'+id+'"]');assert.equal(await card.locator('.auth-code').isVisible(),true);assert.equal(await card.locator('.cancel-login').isVisible(),true);await page.waitForTimeout(430);await shot('sign-in-'+kind);
   await app.evaluate(()=>{global.testAuth=undefined;});await page.evaluate(id=>window.quota.removeAccount(id),id);await page.evaluate(()=>{activeDetail=null;});await show({locale:'zh-TW'});
 }
 await page.click('.account-group[data-kind=claude] .add-to-group');
 if(await page.evaluate(()=>document.hasFocus())){await move(2,670);await page.waitForTimeout(500);assert.equal(await wide(),1,'typing keeps it open');}
 // Tab on to the button beside it: the keyboard keeps it open as well.
 if(await page.evaluate(()=>document.hasFocus())){await page.keyboard.press('Tab');await page.waitForTimeout(500);assert.equal(await wide(),1,'the keyboard keeps it open');}
 await page.click('#cancel-add-account');await move(390,60);await move(2,670);await page.waitForSelector('#notch.away',{state:'attached'});assert.equal(await wide(),0);
 // A drag that leaves the notch does not close it before the button is released.
 await expand();await page.click('#notch [data-mode=pacing]');await page.locator('#notch .window .link').first().click();
 const slider=await page.locator('#notch #pace-details input[type=range]').boundingBox();
 await page.mouse.move(slider.x+20,slider.y+slider.height/2);await page.mouse.down();await page.mouse.move(2,675,{steps:3});await page.waitForTimeout(500);
 assert.equal(await wide(),1,'a drag keeps it open');await page.mouse.up();
 await page.evaluate(()=>document.activeElement.blur());await page.waitForSelector('#notch.away',{state:'attached'});
 await expand();await page.click('#notch [data-mode=remaining]');
 // Weather opens over an account's details, and a task opens over the weather.
 await tab('accounts').click();await page.locator('#notch .card.claude .connection-status').click();await page.locator('#notch .card.alone').waitFor();
 await tab('weather').click();assert.equal(await tab('weather').getAttribute('aria-selected'),'true');
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].webContents.send('task-focus','none'));
 await page.waitForFunction(()=>document.getElementById('notch').dataset.page==='tasks');
 // A sign-in that waits for a code is still there after folding.
 await app.evaluate(()=>{global.testAuth={claude:{pending:true,phase:'code',message:'',canSubmitCode:true}};});await show({locale:'zh-TW'});
 await page.evaluate(()=>{activeDetail='claude';settingsOpen=false;render(state);});
 await page.click('#notch .fold');await page.waitForSelector('#notch.away',{state:'attached'});await expand();
 assert.equal(await page.evaluate(()=>activeDetail),'claude','the sign-in in progress comes back');
 await app.evaluate(()=>{global.testAuth=undefined;});await show({locale:'zh-TW'});await page.evaluate(()=>{activeDetail=null;render(state);});await tab('quota').click();
 // The preview folds the panel and slides down; it stays under the pointer and leaves about eight seconds later.
 await tab('messages').click();await page.locator('#feed-recent p').waitFor();
 const pending=()=>page.evaluate(async()=>(await window.quota.getState()).petMessages.items.length);
 await page.click('#feed-preview');await page.waitForSelector('#notch.telling:not(.away):not(.wide)');const began=Date.now();
 const bubble=page.locator('#notch .bubble'),said=()=>bubble.evaluate(n=>[...n.children].map(x=>x.textContent));
 assert.deepEqual((await said()).filter((_,i)=>i!==1),['Quota Pebble','Hello 👋','']);assert.equal(await page.locator('#notch .news').textContent(),'1 則新訊息');
 assert.equal(await page.locator('#notch .quotas').isVisible(),false);await page.waitForTimeout(600);await shot('message');
 await page.waitForSelector('#notch.away',{state:'attached',timeout:10000});assert.ok(Date.now()-began>7000&&Date.now()-began<9500,'eight seconds');
 await page.waitForFunction(()=>!document.getElementById('notch').classList.contains('telling'));assert.equal(await pending(),0);assert.equal(await bubble.isVisible(),false);
 // Several at once are one message; a task that waits for the user and full screen come first.
 // The fixture replaces what the main process sends, so an ordinary update cannot wipe it.
 const article=(id,title,linked=true)=>({id,title,source:'www.nasa.gov',sourceId:'s',time:Date.now()-(+id+1)*3000000,linked,...(linked?{link:'https://example.com/'+id}:{})});
 const feed=async(items,recent=[],{waiting=0,covered=false}={})=>{
   await app.evaluate((_,[items,recent,waiting,covered])=>{global.testTasks={liveCoverage:true,counts:{waiting,running:0}};global.testRoot={petMessages:{muted:false,overflow:0,sources:[],items,recent},notchCovered:covered};},[items,recent,waiting,covered]);
   await show({remaining:true});return page.locator('#notch').evaluate(n=>n.classList.contains('telling')&&!n.classList.contains('away'));
 };
 const two=[article('0','First'),article('1','A long headline about a rocket that goes on and on, past the end of the compact notch and further')];
 assert.equal(await feed(two,[],{waiting:1}),false);assert.equal(await feed(two,[],{covered:true}),false);
 assert.equal(await feed(two),true);await page.waitForTimeout(450);await shot('message-long');
 assert.equal((await said())[2],two[1].title);assert.equal(await page.locator('#notch .news').textContent(),'2 則新訊息');
 const inside=()=>page.evaluate(()=>{const n=document.getElementById('notch').getBoundingClientRect(),b=document.querySelector('#notch .bubble'),r=b.getBoundingClientRect();return [r.top>=n.bottom,r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,Math.abs(r.left+r.width/2-innerWidth/2)<1,[...b.querySelectorAll('.from,time,small')].every(x=>x.scrollWidth<=x.clientWidth+1)];});
 assert.deepEqual(await inside(),[true,true,true,true]);
 assert.equal(await feed(two,[],{covered:true}),false,'full screen takes it away');await page.waitForTimeout(400);
 for(const locale of ['en','ja','ko','zh-TW']){
   await show({locale});assert.equal(await feed(two,[{...two[1]}]),true,locale);await page.waitForTimeout(560);assert.deepEqual(await inside(),[true,true,true,true],locale);assert.ok((await said())[3],locale);await shot('message-'+locale);
   await feed([]);await page.waitForSelector('#notch.away',{state:'attached'});await page.waitForTimeout(320);
 }
 // The pointer may rest on the bubble: it stays. A click opens the article, once, and puts it away.
 await app.evaluate(({ipcMain})=>{global.openedArticle=[];ipcMain.removeHandler('feed-open');ipcMain.handle('feed-open',(_,id)=>{global.openedArticle.push(id);});});
 assert.equal(await feed(two,[{...two[1]}]),true);await page.waitForTimeout(560);const spot=await bubble.boundingBox();
 await move(spot.x+spot.width/2,spot.y+spot.height/2);assert.deepEqual((await hits()).slice(-1),[true],'the bubble takes clicks');await page.waitForTimeout(8600);assert.equal(await bubble.isVisible(),true,'it waits for the pointer');
 await page.mouse.click(spot.x+spot.width/2,spot.y+spot.height/2);await page.waitForSelector('#notch.away',{state:'attached'});
 assert.deepEqual(await app.evaluate(()=>global.openedArticle),['1']);assert.deepEqual((await hits()).slice(-1),[false],'clicks go to the window below again');assert.equal(await page.locator('#notch.wide').count(),0);
 await feed([]);await page.waitForTimeout(320);
 assert.equal(await feed(two),true);await page.click('#notch .peek');await page.waitForFunction(()=>document.getElementById('notch').dataset.page==='messages');
 assert.equal(await page.evaluate(()=>document.getElementById('notch').classList.contains('wide')),true);await page.waitForTimeout(350);
 // The page lists the latest messages; a click opens the article.
 await app.evaluate(({ipcMain})=>{ipcMain.removeHandler('feed-open');ipcMain.handle('feed-open',(_,id)=>{global.openedArticle=id;});});
 await feed([],['Rocket','Space station','Moon base','Telescope','Launch','Crew'].map((title,i)=>article(String(i),title,i!==1)));
 assert.equal(await page.locator('#feed-recent .feed-article').count(),6);assert.equal(await page.locator('#feed-recent .feed-article').nth(1).isDisabled(),true);
 await page.waitForTimeout(400);await shot('messages-page');await page.locator('#feed-recent .feed-article').first().click();
 assert.equal(await app.evaluate(()=>global.openedArticle),'0');
 // Sources are small chips above the messages; a pause says what it does.
 await app.evaluate(()=>{const m=global.testRoot.petMessages;m.muted=true;m.sources=['www.nasa.gov','GitHub Blog','github.com'].map((label,i)=>({id:'s'+i,url:'https://example.com/'+i,label,enabled:true,checkedAt:1,error:i===2}));});
 for(const locale of ['en','ja','ko','zh-TW']){await show({locale});await page.waitForTimeout(80);assert.equal(await page.locator('#feed-pending').isVisible(),true);
   assert.deepEqual(await page.evaluate(()=>{const y=q=>document.querySelector(q).getBoundingClientRect();return [y('#feed-recent').top>=y('#feed-sources').bottom,...[...document.querySelectorAll('.messages-toolbar,.feed-source')].map(n=>n.scrollWidth<=n.clientWidth+1)];}),[true,true,true,true,true],locale);}
 await shot('messages-sources');
 await app.evaluate(()=>{global.testRoot=undefined;});await show({remaining:true});
 // Hiding the window keeps an unread message: it starts again when the window is back.
 await page.click('#feed-preview');await page.waitForSelector('#notch.telling:not(.away):not(.wide)');
 const visible=on=>app.evaluate(({BrowserWindow},on)=>{const win=BrowserWindow.getAllWindows()[0];on?win.showInactive():win.hide();},on);
 await visible(false);await page.waitForSelector('#notch.away',{state:'attached'});await new Promise(r=>setTimeout(r,8600));
 assert.equal(await pending(),1,'a message nobody could see is still unread');
 await visible(true);await page.waitForSelector('#notch.telling:not(.away)');
 await page.click('#notch .peek');await page.waitForFunction(()=>document.getElementById('notch').dataset.page==='messages');
 await tab('quota').click();
 // The floating island measures itself again after the notch is turned off.
 await page.locator('#notch .service[data-provider=claude] .trend').click();await page.locator('#notch .card.alone .trend-chart').waitFor();
 await show({notch:false});await page.evaluate(()=>{setView('accounts');return window.quota.expand(true);});await page.waitForTimeout(300);
 assert.deepEqual(await page.evaluate(()=>[document.getElementById('island').parentElement===document.body,UsageTrends.active,[...document.querySelectorAll('#cards .card:not([hidden])')].every(c=>parseFloat(c.style.minHeight)>=90&&c.offsetHeight>=90&&!c.style.getPropertyValue('--trend-base'))]),[true,null,true]);
 await page.evaluate(()=>window.quota.expand(false));await show({notch:true});await page.waitForSelector('#notch.away',{state:'attached'});
 // A service without numbers leads to its account, where it can be reconnected.
 await show({enabled:{claude:false}});await expand();await board.locator('.fix').click();await page.waitForSelector('#notch .account-actions');
 await show({enabled:{claude:true}});const before=(await hits()).length;
 await page.click('#notch .fold');await page.waitForSelector('#notch.away',{state:'attached'});assert.equal((await hits())[before],false);
 assert.equal((await page.evaluate(()=>window.quota.getState())).expanded,false);
 // Opened from elsewhere, such as the tray, it shows the notch as well.
 await page.evaluate(()=>window.quota.expand(true));await page.waitForSelector('#notch.wide:not(.away)');assert.deepEqual(await old(),[]);
 await page.waitForTimeout(500);assert.equal(await wide(),1,'stays open until it was visited');
 await page.keyboard.press('Escape');await page.waitForSelector('#notch.away',{state:'attached'});await show({locale:'en'});
 await app.close();
 app=await launch();
 page=await app.firstWindow();
 page.on('crash',()=>record('renderer-crash'));
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>errors.push(e.message));
 await ready();await page.waitForSelector('#notch');
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('notchCity')).name),'London');
 const layout=await app.evaluate(({BrowserWindow,screen})=>{
   const bounds=BrowserWindow.getAllWindows()[0].getBounds();
   return {bounds,area:screen.getDisplayMatching(bounds).workArea};
 });
 assert.equal(layout.bounds.y,layout.area.y);
 assert.ok(Math.abs(layout.bounds.x+layout.bounds.width/2-layout.area.x-layout.area.width/2)<=1);
 await expand();await page.click('#notch [data-page=weather]');await page.getByText('London · Offline').waitFor();
 await page.click('#notch #settings-toggle');await page.waitForSelector('#notch-mode');
 await page.click('#notch-mode');await page.waitForSelector('#toggle');
 assert.equal((await page.evaluate(()=>window.quota.getState())).settings.notch,false);
 assert.deepEqual(errors,[]);console.log('Notch checks passed');
 record('pass');
 }catch(error){
   const line=Number(error.stack?.match(/notch-test\.cjs:(\d+)/)?.[1]||0);
   const failures=await app.evaluate(()=>global.notchFailures).catch(()=>[]);
   record('failure',{line,failures,kind:error.name});
   throw new Error('Notch '+error.name+' at line '+line);
 }finally{clearInterval(sampling);await app.close();}
 // CI starts this file only. Elsewhere the two run side by side.
 if(process.env.CI&&!process.argv.includes('--startup-only'))require('./notch-claude-accounts-test.cjs');
})().catch(e=>{console.error(/^Notch \w+ at line \d+$/.test(e.message)?e.message:'Notch test failed');process.exitCode=1});
