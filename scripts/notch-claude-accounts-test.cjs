// The row of an added Claude account in the notch. Runs apart from notch-test.cjs, so both can run at once.
if(process.versions.electron){
  if(!process.argv.includes('--test-mode')||!process.env.QUOTA_TEST_DATA)throw Error('Test isolation required');
  require('electron').app.getVersion=()=>require('../package.json').version;
  require('../dist/main');
  return;
}
const {_electron:electron}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-notch-claude-')),env={...process.env,QUOTA_TEST_DATA:dir};delete env.ELECTRON_RUN_AS_NODE;
  const app=await electron.launch({args:[__filename,'--demo','--test-mode','--test-notch'],env});
  try{
    const page=await app.firstWindow(),errors=[];page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.message));
    await page.waitForSelector('#app-version:not(:empty)',{state:'attached'});
    await app.evaluate(({BrowserWindow,ipcMain})=>{
      const win=BrowserWindow.getAllWindows()[0];win.setIgnoreMouseEvents(true);win.setIgnoreMouseEvents=()=>{};
      const patch=value=>global.fixture?{...value,accounts:global.fixture.accounts,providers:{...value.providers,...global.fixture.providers},auth:{...value.auth,...global.fixture.auth}}:value;
      const state=ipcMain._invokeHandlers.get('get-state');ipcMain.removeHandler('get-state');ipcMain.handle('get-state',async(...args)=>patch(await state(...args)));
      const send=win.webContents.send.bind(win.webContents);
      win.webContents.send=(channel,value)=>send(channel,channel==='state'?patch(value):value);
    });
    await page.evaluate(()=>window.quota.settings({notch:true,locale:'zh-TW'}));await page.waitForSelector('#notch');await page.locator('#notch').evaluate(n=>n.classList.remove('away'));
    const id=(await page.evaluate(()=>window.quota.addAccount('Claude 個人','claude'))).id;
    if(!await page.locator('#notch.wide').count())await page.locator('#notch .peek').click();
    await page.locator('#notch [data-page=accounts]').click();
    const card=page.locator('#cards .card[data-provider="'+id+'"]'),press=card.locator('.account-signin'),text=name=>card.locator(name).textContent();
    const shot=async name=>{await page.waitForTimeout(430);await page.screenshot({path:path.join(dir,name+'.png')});};
    const as=async(web,extra={},auth)=>{
      await app.evaluate((_,{id,web,extra,auth})=>{
        const reading={provider:'claude',identityKey:'x',plan:'Pro',source:'t',windows:[{id:'seven_day',label:'每週',usedPercent:40,resetsAt:new Date(Date.now()+2*864e5).toISOString()}]};
        global.fixture={accounts:[{id,label:'Claude 個人',kind:'claude',bound:true,web}],providers:{[id]:{enabled:true,status:'ready',reading,updatedAt:new Date().toISOString(),...extra}},auth:auth&&{[id]:auth}};
      },{id,web,extra,auth});
      await page.evaluate(()=>window.quota.settings({remaining:true}));await page.waitForTimeout(150);
    };
    const row=async()=>[await text('.account-origin'),await press.isVisible()?await press.textContent():null,await text('.status-label')];
    await as(true);assert.deepEqual((await row()).slice(0,2),['Chrome 登入','改用獨立登入']);await shot('chrome');
    await as(false);assert.deepEqual((await row()).slice(0,2),['獨立登入',null]);await shot('own');
    await as(false,{status:'stale',errorCode:'waiting',error:'Claude Code 登入已過期，下次使用 Claude Code 時會自動更新'});
    assert.deepEqual(await row(),['獨立登入','更新登入','登入已過期']);assert.match(await press.getAttribute('title'),/送出一句 Hello/);await shot('expired');
    for(const locale of ['en','ja','ko','zh-TW']){
      await page.evaluate(locale=>window.quota.settings({locale}),locale);await page.waitForTimeout(150);
      assert.deepEqual(await card.evaluate(n=>[n,...n.querySelectorAll('.account-signin,.status-label,.account-origin')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent)),[],locale+': the renewal fits');
      assert.match(await press.getAttribute('title'),/Hello/,locale);
      if(locale!=='zh-TW')assert.doesNotMatch((await row()).join(),/更新登入|獨立登入|登入已過期/,locale+' is translated');
    }
    // The demo sends nothing, so the renewal fails and signing in again is offered.
    await press.click();await page.waitForFunction(id=>document.querySelector('#cards .card[data-provider="'+id+'"] .account-signin').textContent==='重新登入',id);assert.equal(await press.isVisible(),true);assert.equal(await press.getAttribute('data-action'),'login');assert.match(await press.getAttribute('title'),/展示模式/);await shot('renewal-failed');
    await as(false,{},{pending:true,phase:'authorizing',canReopen:true,codeRequired:true,message:'請在瀏覽器確認要加入的 Claude 帳號並授權；頁面若顯示授權碼，再貼到下方。'});assert.equal(await card.locator('.auth-code-form').isVisible(),true);await shot('signing-in');
    assert.deepEqual(errors,[]);console.log('Notch Claude account checks passed');
  }catch(e){console.error(e.message,e.stack.match(/accounts-test\.cjs:\d+/)?.[0]);process.exitCode=1;}
  finally{await app.close();console.log(dir);}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
