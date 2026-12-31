// Takes the README pictures of the top notch, in both languages, from the built app with demo data.
// Run `npm run build` first. No account service is contacted. `scripts/readme-hero.cjs` then makes
// the picture at the top of the READMEs out of the two sharp ones in docs/readme-notch/hero.
const {_electron}=require('playwright'),fs=require('fs'),os=require('os'),path=require('path');
const out=path.resolve('docs/readme-notch'),labels={'zh-TW':['工作','工作','個人'],en:['Work','Work','Personal']};
async function capture(locale){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'readme-notch-')),env={...process.env,QUOTA_TEST_DATA:dir};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({args:['.','--demo','--test-mode','--test-notch'],env});
  try{
    const page=await app.firstWindow();page.setDefaultTimeout(8000);
    await page.waitForSelector('#app-version:not(:empty)',{state:'attached'});
    await app.evaluate(({BrowserWindow,ipcMain})=>{
      const win=BrowserWindow.getAllWindows()[0];win.setIgnoreMouseEvents(true);win.setIgnoreMouseEvents=()=>{};
      ipcMain.removeHandler('weather');ipcMain.handle('weather',()=>{
        const hours=Array.from({length:24},(_,i)=>'2026-05-11T'+String(i).padStart(2,'0')+':00');
        return {data:{current:{time:hours[11],temperature_2m:24,apparent_temperature:25,relative_humidity_2m:63,wind_speed_10m:7,weather_code:1,is_day:1},
          hourly:{time:hours,temperature_2m:hours.map((_,i)=>Math.round(22+5*Math.sin((i-8)/24*2*Math.PI))),weather_code:hours.map((_,i)=>i>15?2:1)},
          daily:{time:[11,12,13,14].map(n=>'2026-05-'+n),temperature_2m_max:[27,26,24,28],temperature_2m_min:[18,19,18,20],weather_code:[1,2,61,0]}}};});
    });
    const show=patch=>page.evaluate(async p=>{await window.quota.settings(p);await new Promise(r=>setTimeout(r,200));},patch);
    await page.click('#toggle');await page.click('#settings-toggle');await page.click('#notch-mode');await page.waitForSelector('#notch');
    const extra=await page.evaluate(async names=>{const ids=[];for(const [i,kind] of ['claude','codex','gemini'].entries())ids.push((await window.quota.addAccount((kind==='gemini'?'Antigravity':kind[0].toUpperCase()+kind.slice(1))+' '+names[i],kind)).id);return ids;},labels[locale]);
    await show({locale,remaining:true,pacing:false,order:['claude',extra[0],'codex',extra[1],'gemini',extra[2]]});
    // Synthetic readings, put in place of what main sends.
    await app.evaluate(({BrowserWindow},ids)=>{
      const later=h=>new Date(Date.now()+h*3600000).toISOString(),w=(id,label,left,hours,group)=>({id,label,usedPercent:100-left,resetsAt:later(hours),...(group?{group}:{})});
      const claude=(five,week,fable)=>[w('five_hour','本次工作階段',five,2.4),w('seven_day','每週 · 所有模型',week,72),...(fable?[w('seven_day_fable','Fable · 每週',fable,72)]:[])],codex=(five,week)=>[w('codex-primary','5 小時',five,3.5),w('codex-secondary','7 天',week,96)];
      const agy=(week,five,otherWeek,otherFive)=>[w('gemini-weekly','Gemini Models · 每週',week,80,'Gemini Models'),w('gemini-5h','Gemini Models · 5 小時',five,4,'Gemini Models'),{...w('3p-weekly','Claude and GPT models · 每週',otherWeek,60,'Claude and GPT models'),scoped:true},{...w('3p-5h','Claude and GPT models · 5 小時',otherFive,3,'Claude and GPT models'),scoped:true}];
      const plans={claude:'Max',codex:'Plus',gemini:null},all={claude:['claude',claude(64,57,86)],[ids[0]]:['claude',claude(91,34)],codex:['codex',codex(82,69)],[ids[1]]:['codex',codex(48,76)],gemini:['gemini',agy(25,100,58,83)],[ids[2]]:['gemini',agy(73,88,41,96)]};
      const providers=Object.fromEntries(Object.entries(all).map(([id,[provider,windows]])=>[id,{provider,status:'ready',enabled:true,error:null,nextPollAt:0,updatedAt:new Date().toISOString(),reading:{provider,plan:plans[provider],source:'Screenshot fixture · demonstration data',windows}}]));
      const contents=BrowserWindow.getAllWindows()[0].webContents,send=contents.send.bind(contents);
      contents.send=(channel,value)=>send(channel,channel==='state'?{...value,providers,auth:{...value.auth,...global.shotAuth}}:value);
    },extra);
    await show({locale});
    const shot=async name=>{
      await page.waitForTimeout(500);
      const box=await page.evaluate(()=>{const n=document.getElementById('notch').getBoundingClientRect(),edge=n.width<700?6:2,x=Math.max(0,n.left-edge);return {x,y:0,width:Math.min(innerWidth,n.right+edge)-x,height:Math.min(innerHeight,n.bottom+10)};});
      const image=await app.evaluate(async({BrowserWindow},b)=>(await BrowserWindow.getAllWindows()[0].capturePage(Object.fromEntries(Object.entries(b).map(([k,v])=>[k,Math.round(v)])))).toPNG().toString('base64'),box);
      fs.writeFileSync(path.join(out,name+'-'+locale+'.png'),Buffer.from(image,'base64'));
    };
    // Twice as sharp and without a background, for the picture at the top of the READMEs.
    const sharp=async(name,scale)=>{
      const cdp=await page.context().newCDPSession(page);await page.waitForTimeout(500);
      const clip=await page.evaluate(()=>{const n=document.getElementById('notch').getBoundingClientRect(),edge=n.width<700?6:2,x=Math.max(0,n.left-edge);return {x,y:0,width:Math.min(innerWidth,n.right+edge)-x,height:Math.min(innerHeight,n.bottom+10)};});
      await cdp.send('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}});
      const {data}=await cdp.send('Page.captureScreenshot',{format:'png',clip:{...clip,scale}});
      await cdp.send('Emulation.setDefaultBackgroundColorOverride',{});await cdp.detach();
      fs.mkdirSync(path.join(out,'hero'),{recursive:true});fs.writeFileSync(path.join(out,'hero',name+'-'+locale+'.png'),Buffer.from(data,'base64'));
    };
    const tab=name=>page.click('#notch [data-page='+name+']');
    await page.evaluate(()=>window.quota.expand(false)).catch(()=>{});
    await page.waitForFunction(()=>!document.querySelector('#notch.wide'));
    await page.mouse.move(await page.evaluate(()=>innerWidth/2),4);await page.waitForSelector('#notch:not(.away)');await page.waitForTimeout(500);
    // The cat may be asleep, with its z cut off: wait for another action.
    await page.waitForFunction(()=>!/sleep/.test(document.querySelector('#notch .cat').dataset.action??'sleep'),null,{timeout:30000,polling:200});await sharp('compact',3);
    if(!await page.locator('#notch.wide').count())await page.evaluate(()=>document.querySelector('#notch .peek').click());
    await page.waitForSelector('#notch.wide');await tab('quota');await shot('quota');await sharp('quota',2);
    await page.click('#notch [data-mode=pacing]');await shot('pacing');await page.click('#notch [data-mode=remaining]');
    await tab('accounts');await shot('accounts');
    await page.click('.account-group[data-kind=gemini] .add-to-group');await page.fill('#account-label',labels[locale][2]);
    await page.evaluate(()=>{document.activeElement.blur();for(const c of document.querySelectorAll('#cards .card,#cards .account-group'))c.style.display='none';});await shot('add-account');
    await page.evaluate(()=>{for(const c of document.querySelectorAll('#cards .card,#cards .account-group'))c.style.display='';});await page.click('#cancel-add-account');
    await tab('weather');await page.waitForSelector('.weather-board h2');await shot('weather');
  }finally{await app.close();await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:200}).catch(()=>{});}
}
(async()=>{fs.mkdirSync(out,{recursive:true});for(const locale of ['zh-TW','en'])await capture(locale);console.log(fs.readdirSync(out).join(' '));})().catch(error=>{console.error(error);process.exitCode=1;});
