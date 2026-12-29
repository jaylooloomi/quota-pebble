// Moves the notch across every connected screen; with one screen only the fallback is checked.
const {_electron:electron}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-display-')),file=path.join(dir,'preferences.json');
 const env={...process.env,QUOTA_TEST_DATA:dir};delete env.ELECTRON_RUN_AS_NODE;
 const packaged=process.env.QUOTA_PACKAGED_EXE;
 const launch=()=>electron.launch({...(packaged?{executablePath:packaged}:{}),args:[...(packaged?[]:['.']),'--demo','--test-mode','--test-notch'],env});
 let app=await launch(),page;
 const open=async()=>{page=await app.firstWindow();page.setDefaultTimeout(5000);await page.waitForSelector('#app-version:not(:empty)',{state:'attached'});};
 const where=()=>app.evaluate(({BrowserWindow,screen})=>{
   const b=BrowserWindow.getAllWindows()[0].getBounds(),d=screen.getDisplayMatching(b);
   return {b,id:String(d.id),area:d.workArea,scale:d.scaleFactor};
 });
 const settled=async(id,width)=>{
   await page.waitForTimeout(500);const r=await where();
   assert.equal(r.id,id);assert.equal(r.b.y,r.area.y);assert.equal(r.b.width,Math.min(width,r.area.width));
   assert.ok(Math.abs(r.b.x+r.b.width/2-r.area.x-r.area.width/2)<=1,JSON.stringify(r));return r;
 };
 try{
   await open();
   const ids=await app.evaluate(({screen})=>screen.getAllDisplays().map(d=>String(d.id)));
   const home=(await where()).id;
   await page.click('#toggle');await page.click('#settings-toggle');
   assert.equal(await page.locator('#notch-display-option').isVisible(),false);
   await page.click('#notch-mode');await page.waitForSelector('#notch');await settled(home,784);
   await page.evaluate(()=>window.quota.expand(true));
   if(await page.locator('#settings').isHidden())await page.click('#settings-toggle');
   assert.equal(await page.locator('#notch-display-option').isVisible(),ids.length>1);
   if(ids.length>1){
     for(const locale of ['en','ja','ko','zh-TW']){
       await page.evaluate(locale=>window.quota.settings({locale}),locale);await page.waitForTimeout(150);
       const names=await page.locator('#notch-display option').allTextContents();
       assert.equal(names.length,ids.length+1);assert.equal(new Set(names).size,names.length);console.log(locale,names.join(' | '));
       assert.equal(await page.locator('#notch-display-option').evaluate(n=>n.scrollWidth<=n.clientWidth),true);
     }
     if(process.env.SHOT)await page.screenshot({path:process.env.SHOT,omitBackground:true});
     for(const id of [...ids,...ids.slice().reverse()]){
       await page.selectOption('#notch-display',id);const wide=await settled(id,464);
       await page.evaluate(()=>window.quota.expand(false));const small=await settled(id,784);
       console.log(id,'scale',small.scale,JSON.stringify(small.b));
       await page.evaluate(()=>window.quota.expand(true));await settled(id,464);assert.ok(wide.b.height>=Math.min(480,wide.area.height));
     }
     const away=ids.find(id=>id!==home);
     await page.selectOption('#notch-display',away);await settled(away,464);
     await app.close();app=await launch();await open();await page.waitForSelector('#notch');await settled(away,784);
     await page.evaluate(()=>window.quota.settings({notchDisplay:''}));await settled(home,784);
     await page.evaluate(id=>window.quota.settings({notchDisplay:id}),away);await settled(away,784);
     const plug=on=>app.evaluate(({screen},[id,on])=>{
       if(on)screen.getAllDisplays=global.realDisplays;
       else{const real=global.realDisplays=screen.getAllDisplays,left=real.call(screen).filter(d=>String(d.id)!==id);screen.getAllDisplays=()=>left;}
       screen.emit(on?'display-added':'display-removed');
     },[away,on]);
     await plug(false);await settled(home,784);
     await page.waitForFunction(()=>document.getElementById('notch-display').value==='missing');
     await plug(true);await settled(away,784);
     await page.evaluate(()=>window.quota.settings({notch:false}));await page.waitForSelector('#toggle');
     await page.evaluate(()=>window.quota.settings({notch:true}));await settled(away,784);
   }
   await app.close();
   const saved=JSON.parse(fs.readFileSync(file,'utf8'));
   saved.notch=true;saved.notchDisplay={id:'unplugged',x:99999,y:0,width:800,height:600};fs.writeFileSync(file,JSON.stringify(saved));
   app=await launch();await open();await page.waitForSelector('#notch');await settled(home,784);
   await page.waitForFunction(()=>document.getElementById('notch-display').value==='missing');
   await page.evaluate(()=>window.quota.settings({locale:'en'}));
   assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).notchDisplay.id,'unplugged');
   console.log('Notch display checks passed on',ids.length,'screens');
 }finally{await app.close().catch(()=>{});fs.rmSync(dir,{recursive:true,force:true,maxRetries:5});}
})().catch(e=>{console.error(e);process.exitCode=1;});
