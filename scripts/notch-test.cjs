const { _electron: electron } = require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-notch-'));
 const launch=()=>electron.launch({args:['.','--demo','--test-mode','--test-notch'],env:{...process.env,QUOTA_TEST_DATA:dir}});
 let app=await launch();
 const ready=async()=>{
   // Clicks before the first render are lost, and a real pointer over the window would collapse the panel.
   await page.waitForSelector('#app-version:not(:empty)',{state:'attached'});
   await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.setIgnoreMouseEvents(true);win.setIgnoreMouseEvents=()=>{};});
 };
 let page;
 try{
 page=await app.firstWindow();const errors=[];
 page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
 await ready();
 await app.evaluate(({ipcMain})=>{
   ipcMain.removeHandler('weather');
   ipcMain.handle('weather',(_,city)=>{
     if(typeof city==='string')return [{name:'London',latitude:51,longitude:0}];
     if(city.name==='Tokyo')return null;
     const hours=Array.from({length:24},(_,i)=>'2026-05-11T'+String(i).padStart(2,'0')+':00');
     return {data:{current:{time:hours[11],temperature_2m:10,apparent_temperature:11,relative_humidity_2m:83,wind_speed_10m:7,weather_code:0,is_day:1},
       hourly:{time:hours,temperature_2m:hours.map((_,i)=>i),weather_code:hours.map(()=>0)},
       daily:{time:[11,12,13,14].map(n=>'2026-05-'+n),temperature_2m_max:[14,15,17,18],temperature_2m_min:[5,6,7,9],weather_code:[0,0,1,3]}}};
   });
 });
 await page.click('#toggle');await page.click('#settings-toggle');
 await page.click('#notch-mode');
 await page.evaluate(()=>window.quota.settings({locale:'en'}));
 await page.waitForSelector('#notch');await page.waitForTimeout(450);
 const shot=async name=>{const image=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));fs.writeFileSync(path.join(dir,name+'.png'),Buffer.from(image,'base64'));};
 console.log(dir);
 await shot('compact');
 assert.equal(await page.locator('#notch').evaluate(n=>n.offsetWidth),426);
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
 await page.evaluate(()=>{window.framesMs=[];let prev;function collect(now){if(prev)framesMs.push(now-prev);prev=now;if(framesMs.length<1200)requestAnimationFrame(collect);}requestAnimationFrame(collect);});
 const move=(x,y)=>page.evaluate(([x,y])=>window.dispatchEvent(new MouseEvent('mousemove',{clientX:x,clientY:y})),[x,y]);
 const away=()=>page.locator('#notch.away').count(),wide=()=>page.locator('#notch.wide').count();
 const hits=()=>app.evaluate(()=>global.notchHits.slice());
 await app.evaluate(({ipcMain})=>{global.notchHits=[];ipcMain.removeHandler('notch-hit');ipcMain.handle('notch-hit',(_,v)=>{global.notchHits.push(v);});});
 // Shown briefly after it is turned on, then out of the way.
 await page.waitForSelector('#notch.away',{state:'attached'});await page.waitForTimeout(350);
 assert.ok(await page.locator('#notch').evaluate(n=>n.getBoundingClientRect().bottom)<=-6);
 assert.equal((await hits()).at(-1)??false,false);
 // A thin light stays at the screen edge to show where the notch is.
 const edge=()=>page.locator('#notch').evaluate(n=>{const s=getComputedStyle(n,'::after');return {top:n.getBoundingClientRect().bottom+parseFloat(s.top)-n.offsetHeight,height:parseFloat(s.height),opacity:+s.opacity};});
 await page.waitForTimeout(300);assert.deepEqual(await edge(),{top:0,height:3,opacity:1});await shot('hidden');
 // Passing below, beside or quickly through the top edge leaves it hidden and never takes the pointer.
 for(const [x,y] of [[390,30],[200,4],[390,4]])await move(x,y);
 await page.waitForTimeout(40);await move(390,60);await page.waitForTimeout(250);
 assert.equal(await away(),1);assert.ok(!(await hits()).includes(true));
 // Resting there shows the compact notch, but does not expand it.
 await move(390,4);await page.waitForSelector('#notch:not(.away)');await page.waitForTimeout(600);
 // The cat is drawn, moves, and keeps to its place.
 await page.waitForSelector('#notch .cat[data-action]');
 const cat=()=>page.locator('#notch .cat canvas').evaluate(c=>({pixels:c.getContext('2d').getImageData(0,0,144,144).data.reduce((sum,v,i)=>(sum*31+v)%1e9,0),filled:c.getContext('2d').getImageData(0,0,144,144).data.some((v,i)=>i%4===3&&v>200),left:c.getBoundingClientRect().left}));
 const cat1=await cat();await page.waitForTimeout(400);const cat2=await cat();
 assert.ok(cat1.filled);assert.notEqual(cat1.pixels,cat2.pixels);assert.equal(cat1.left,cat2.left);
 assert.equal(await wide(),0);assert.equal((await edge()).opacity,0);assert.equal((await hits()).at(-1),true);await shot('peek');
 await page.locator('#notch .peek').hover();
 assert.equal(await page.locator('#notch .peek').evaluate(n=>n.matches(':hover')&&getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)');
 await move(390,30);await page.waitForTimeout(450);assert.equal(await away(),0);
 await move(390,200);await page.waitForTimeout(420);assert.equal(await away(),1);assert.equal((await hits()).at(-1),false);
 const expand=async()=>{await move(390,4);await page.waitForSelector('#notch:not(.away)');await page.locator('#notch .peek').click();await page.waitForSelector('#notch.wide');};
 await expand();await page.waitForSelector('.weather-board h2');await page.waitForTimeout(550);await shot('wide');
 assert.equal(await page.locator('#notch em').count(),8);
 assert.deepEqual(await page.locator('#notch .weather-board>div:last-child>div').evaluateAll(rows=>rows.map(r=>r.classList.contains('today'))),[true,false,false,false]);
 assert.equal(await page.locator('#notch .hours>div').count(),8);
 assert.equal(await page.locator('#notch .weather-board').evaluate(n=>n.scrollHeight<=n.clientHeight),true);
 assert.equal(await page.locator('#notch .today').getAttribute('aria-current'),'date');
 for(const locale of ['zh-TW','ja','ko','en']){
   await page.evaluate(lang=>window.quota.settings({locale:lang}),locale);
   await page.waitForSelector('#notch h2');
   assert.equal(await page.locator('#notch .weather-board').evaluate(n=>n.scrollWidth<=n.clientWidth),true);
 }
 await page.locator('.places button').nth(1).click();
 await page.getByText('Tokyo · Offline').waitFor();
 await page.locator('.places button').last().click();await page.fill('#notch input','London');await page.press('#notch input','Enter');await page.click('#notch form div button');
 await page.getByText('London · 11:00').waitFor();
 for(let i=0;i<30;i++){
   await move(2,312);await page.waitForSelector('#notch.away',{state:'attached',timeout:1000});
   assert.equal(await wide(),0);
   await move(390,10);await page.waitForSelector('#notch:not(.away)',{timeout:1000});
   assert.equal(await wide(),0);
   await page.evaluate(()=>document.querySelector('#notch .peek').click());assert.equal(await wide(),1);
 }
 const times=await page.evaluate(()=>framesMs.slice().sort((a,b)=>a-b));
 console.log('Virtual display frames',times.length,'p95 ms',times[Math.floor(times.length*.95)]);
 if(process.env.NOTCH_FULL_CYCLES==='1'){
   const metrics=await page.evaluate(async()=>{
     const root=document.getElementById('notch'),intervals=[];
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
       for(const [x,y,wait,width,height] of [[2,312,800,426,45],[390,10,480,784,310]]){
         window.dispatchEvent(new MouseEvent('mousemove',{clientX:x,clientY:y}));
         if(width===784){await new Promise(r=>setTimeout(r,140));root.querySelector('.peek').click();}
         await new Promise(r=>setTimeout(r,wait));
         if(root.getBoundingClientRect().top>(width===784?0:-51))throw Error('Wrong resting place at cycle '+i);
         if(root.offsetWidth!==width||root.offsetHeight!==height)throw Error('Incomplete transition at cycle '+i);
       }
     }
     done=true;
     return {samples:intervals.length,p95:intervals.sort((a,b)=>a-b)[Math.floor(intervals.length*.95)],maxError};
   });
   console.log('Full cycles',metrics);
   assert.ok(metrics.maxError<=1);
   assert.ok(metrics.p95<=20);
 }
 await page.click('#notch [data-view=quota]');await page.waitForSelector('#cards');
 const before=(await hits()).length;
 await page.click('#collapse');await page.waitForSelector('#notch');await page.waitForTimeout(100);
 // The main process must be told on every start, or the hidden area would swallow clicks.
 assert.equal((await hits())[before],false);await expand();
 await page.click('#notch [data-view=tasks]');await page.waitForSelector('#task-panel');
 await page.click('#collapse');await page.waitForSelector('#notch');
 await app.close();
 app=await launch();
 page=await app.firstWindow();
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
 await expand();await page.getByText('London · Offline').waitFor();
 await page.click('#notch [data-view=settings]');await page.waitForSelector('#notch-mode');
 await page.click('#notch-mode');await page.waitForSelector('#toggle');
 assert.equal((await page.evaluate(()=>window.quota.getState())).settings.notch,false);
 assert.deepEqual(errors,[]);console.log('Notch checks passed');
 }finally{await app.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
