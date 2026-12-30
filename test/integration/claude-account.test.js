const path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const org='11111111-1111-4111-8111-111111111111';
if(process.versions.electron){
  if(!process.argv.includes('--test-mode')||!process.env.QUOTA_TEST_DATA)throw Error('Isolation required');
  const {Providers}=require('../../dist/providers'),{ProviderError}=require('../../dist/model');
  // Hold both sign-outs past the IPC deadline, without launching either CLI.
  const {CodexAccount,AgyAccount}=require('../../dist/separate-accounts');
  global.releaseSignOut=[];global.fixtureRequests=0;
  for(const Account of [CodexAccount,AgyAccount]){
    Account.prototype.login=async function(){this.fixtureReads=(this.fixtureReads??0)+1;};
    Account.prototype.logout=async function(){await new Promise(resolve=>global.releaseSignOut.push(resolve));};
    Account.prototype.read=async function(provider){
      return {provider,source:'Fixture',identityKey:'fixture-'+this.fixtureReads,windows:[{id:'weekly',label:'Weekly',usedPercent:this.fixtureReads===1?20:65}]};
    };
  }
  const loginProvider=Providers.prototype.login,logoutProvider=Providers.prototype.logout;
  Providers.prototype.login=async function(id,...args){
    if(id==='codex'){global.codexSignedIn=true;return;}
    return loginProvider.call(this,id,...args);
  };
  Providers.prototype.logout=async function(id){
    if(id==='codex'){await new Promise(resolve=>global.releaseSignOut.push(resolve));return;}
    return logoutProvider.call(this,id);
  };
  const {ClaudeWebSession}=require('../../dist/claude-web-session');
  const readWeb=ClaudeWebSession.prototype.read;
  ClaudeWebSession.prototype.read=async function(){
    if(this.account?.identity==='web-B')return {provider:'claude',identityKey:'web-B',source:'Fixture',windows:[{id:'weekly',label:'Weekly',usedPercent:65}]};
    return readWeb.call(this);
  };
  const original=Providers.prototype.read;
  Providers.prototype.read=async function(id){
    if(id==='claude'&&this.claudeWebBound&&this.claudeWeb.account.identity!=='web-B')throw new ProviderError('network','offline');
    if(id==='claude')return original.call(this,id);
    return {provider:id,source:'Fixture',windows:[{id:'weekly',label:'Weekly',usedPercent:30}]};
  };
  Providers.prototype.hello=async()=>{throw Error('Disabled in fixture');};
  require('../../dist/http').jsonRequest=async url=>{
    global.fixtureRequests++;
    const account=JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR,'.claude.json'))).oauthAccount;
    if(url.endsWith('/profile')){
      if(account.accountUuid==='offline')throw new ProviderError('network','offline');
      return {account:{uuid:account.accountUuid},organization:{uuid:org}};
    }
    if(account.accountUuid==='limited')throw new ProviderError('rate_limit','limited',60000);
    return {five_hour:{utilization:account.accountUuid==='A'?25:65}};
  };
  require('../../dist/main');
}else{
  const {test}=require('node:test'),assert=require('node:assert/strict'),{_electron}=require('playwright');
  for(const mode of ['logout','linked-logout','empty','damaged','junction','offline-web','switch','separate','timeout','upgrade'])test('isolated Claude startup and account changes: '+mode,async t=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-account-check-'));
    const config=path.join(dir,'fixture'),web=path.join(dir,'claude-web'),profile=path.join(web,'primary');
    fs.mkdirSync(config);
    const login=id=>{
      fs.writeFileSync(path.join(config,'.claude.json'),JSON.stringify({oauthAccount:{accountUuid:id,organizationUuid:org}}));
      fs.writeFileSync(path.join(config,'.credentials.json'),JSON.stringify({claudeAiOauth:{accessToken:'fixture-'+id,expiresAt:Date.now()+3600000}}));
    };
    login('A');
    const extra='claude-account-'+org,broken='claude-account-'+org.replace(/^1/,'2');
    const accountDir=path.join(dir,'claude-accounts');
    const damaged=['codex','gemini'].map(kind=>kind+'-account-'+org);
    if(mode==='upgrade'){
      for(const root of [profile,path.join(accountDir,extra,'web-quota')]){
        fs.mkdirSync(path.join(root,org,'chrome-login'),{recursive:true});
        fs.writeFileSync(path.join(root,'web-quota.json'),JSON.stringify({version:1,partition:'persist:pebble-claude-web-'+org.replace(/^1/,'3'),org,identity:'web-B'}));
        fs.writeFileSync(path.join(root,'web-quota.json.cleanup'),JSON.stringify([['persist:pebble-claude-web-'+org,org]]));
      }
      fs.mkdirSync(path.join(accountDir,broken,'web-quota'),{recursive:true});
      fs.writeFileSync(path.join(accountDir,broken,'web-quota','web-quota.json'),'[');
      for(const id of damaged){
        fs.mkdirSync(path.join(accountDir,id));
        fs.writeFileSync(path.join(accountDir,id,id.startsWith('codex')?'auth.json':'sign-in-switch.json'),'[');
      }
      fs.writeFileSync(path.join(accountDir,'accounts.json'),JSON.stringify([{id:extra,label:'Legacy'},{id:broken,label:'Damaged'},...damaged.map(id=>({id,label:id.split('-')[0]}))]));
    }else if(mode==='offline-web'){
      fs.mkdirSync(profile,{recursive:true});
      fs.writeFileSync(path.join(profile,'web-quota.json'),JSON.stringify({version:1,partition:'persist:pebble-claude-web-'+org,org,chromeDirectory:org}));
      fs.mkdirSync(path.join(profile,org,'chrome-login'),{recursive:true});
    }else if(mode==='junction'){
      const outside=path.join(dir,'outside');fs.mkdirSync(outside);fs.symlinkSync(outside,web,'junction');
    }else if(mode.endsWith('logout')){
      fs.mkdirSync(profile,{recursive:true});
    }else if(mode!=='switch'&&mode!=='separate'&&mode!=='timeout'){
      fs.mkdirSync(profile,{recursive:true});fs.writeFileSync(path.join(profile,'web-quota.json.cleanup'),mode==='empty'?'':'[');
    }
    fs.writeFileSync(path.join(dir,'preferences.json'),JSON.stringify({compactTaskSummary:false,taskCompletionNotifications:false,morningHelloEnabled:false}));
    const env={...process.env,QUOTA_TEST_DATA:dir,USERPROFILE:dir,HOME:dir,CODEX_HOME:config,CLAUDE_CONFIG_DIR:config};
    delete env.ELECTRON_RUN_AS_NODE;
    if(mode.endsWith('logout')){
      fs.writeFileSync(path.join(profile,'web-quota.json'),'null');
      if(mode==='linked-logout'){
        const alias=path.join(dir,'linked-settings'),target=path.join(dir,'settings');
        fs.mkdirSync(target);fs.renameSync(web,path.join(target,'claude-web'));
        fs.symlinkSync(target,alias,'junction');env.QUOTA_TEST_DATA=alias;
      }
      t.after(()=>fs.promises.rm(dir,{recursive:true,force:true,maxRetries:5}));
      for(let restart=0;restart<3;restart++){
        const instance=await _electron.launch({args:[__filename,'--test-mode'],env,timeout:15000});
        try{
          const page=await instance.firstWindow();
          await page.waitForFunction(async()=>{
            const {providers}=await quota.getState();
            return providers.codex.status==='ready'&&providers.claude.status==='signed_out';
          },null,{timeout:8000});
          assert.equal(await page.evaluate(async()=>!!(await quota.getState()).providers.claude.reading),false);
          assert.equal(await instance.evaluate(()=>global.fixtureRequests),0);
        }finally{await instance.close();}
      }
      return;
    }
    const app=await _electron.launch({args:[__filename,'--test-mode'],env,timeout:15000});
    t.after(async()=>{await app.close();await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:3});});
    const page=await app.firstWindow({timeout:15000});
    await page.waitForFunction(async()=> (await quota.getState()).providers.codex.status==='ready',null,{timeout:15000});
    const snapshot=()=>page.evaluate(()=>quota.getState());
    const expectClaude=async(predicate,label,timeout=13000)=>{
      const end=Date.now()+timeout;
      do{
        if(predicate((await snapshot()).providers.claude))return;
        await new Promise(resolve=>setTimeout(resolve,100));
      }while(Date.now()<end);
      assert.fail(label);
    };
    const waitForUsage=used=>expectClaude(c=>c.reading?.windows[0]?.usedPercent===used,'missing fixture quota '+used);
    if(mode==='offline-web'){
      assert.ok((await snapshot()).claudeWebBound);
      assert.equal((await snapshot()).providers.claude.reading,null);
      await page.locator('#toggle').click();await page.locator('#tab-accounts').click();
      await page.locator('.card.claude .account-logout').click({timeout:5000});
      await page.locator('.card.claude .confirm-logout').click();
      await page.locator('.card.claude .logout-confirm').waitFor({state:'hidden',timeout:9000});
      assert.equal((await snapshot()).claudeWebBound,false);
      await page.waitForFunction(async()=> (await quota.getState()).providers.claude.status==='signed_out',null,{timeout:9000});
      assert.equal(fs.existsSync(path.join(profile,org)),false);
      assert.ok(fs.readFileSync(path.join(profile,'web-quota.json'),'utf8')==='null');
      return;
    }
    if(mode==='upgrade'){
      await waitForUsage(65);
      await page.locator('#toggle').click();await page.locator('#tab-accounts').click();
      for(const id of ['claude',extra]){
        const card=page.locator('.card[data-provider="'+id+'"]');
        await card.locator('.cleanup-note').waitFor({timeout:5000});
        assert.ok(await card.locator('.account-switch').isEnabled());
        assert.ok(await card.locator('.account-logout').isEnabled());
        assert.equal((await snapshot()).providers[id].reading.windows[0].usedPercent,65);
      }
      for(const id of [...damaged,broken,extra]){
        const card=page.locator('.card[data-provider="'+id+'"]');
        await card.locator('.remove-account').click({timeout:5000});
        if(id===extra)assert.match(await card.locator('.remove-confirm p').textContent(),/claude-accounts.*web-quota/);
        if(id.startsWith('gemini-'))assert.match(await card.locator('.cleanup-note p').textContent(),/損壞/);
        await card.locator('.remove-confirm button').first().click();
        await card.waitFor({state:'detached',timeout:8000});
        assert.ok(!(await snapshot()).accounts.some(a=>a.id===id));
      }
      assert.ok(fs.existsSync(path.join(accountDir,extra,'web-quota',org)));
      return;
    }
    if(mode==='timeout'){
      await page.locator('#toggle').click();await page.locator('#tab-accounts').click();
      const id=await page.evaluate(async()=>{
        const {id}=await quota.addAccount('Fixture','codex');await quota.login(id);return id;
      });
      const card=page.locator('.card[data-provider="'+id+'"]');
      await card.locator('.account-logout').click();
      await card.locator('.confirm-logout').click();
      await card.locator('.logout-confirm [role=alert]').waitFor({timeout:11000});
      await app.evaluate(()=>{global.releaseSignOut.shift()();});
      await card.locator('.logout-confirm').waitFor({state:'hidden',timeout:5000});
      await page.evaluate(id=>quota.login(id),id);
      await card.locator('.account-logout').waitFor();
      assert.equal(await card.locator('.logout-confirm').isVisible(),false);
      await page.evaluate(()=>{void quota.logout('codex');});
      await app.evaluate(async()=>{for(let n=0;n<200&&!global.releaseSignOut.length;n++)await new Promise(r=>setTimeout(r,10));});
      await page.evaluate(()=>quota.login('codex'));
      assert.equal((await snapshot()).auth.codex.phase,'waiting');
      assert.equal(await app.evaluate(()=>!!global.codexSignedIn),false);
      await app.evaluate(()=>{global.releaseSignOut.shift()();});
      await page.waitForFunction(async()=> (await quota.getState()).auth.codex?.phase==='ready',null,{timeout:5000});
      assert.ok(await app.evaluate(()=>global.codexSignedIn));
      assert.equal((await page.evaluate(id=>quota.logout(id),id)).ok,false);
      await page.evaluate(id=>{window.removal=quota.removeAccount(id);},id);
      await app.evaluate(()=>{global.releaseSignOut.shift()();});
      assert.ok((await page.evaluate(()=>window.removal)).ok);
      assert.ok(!(await snapshot()).accounts.some(a=>a.id===id));return;
    }
    if(mode==='separate'){
      const ids=await page.evaluate(async()=>{
        const result=[];
        for(const kind of ['codex','gemini']){
          const {id}=await quota.addAccount(kind,kind);result.push(id);await quota.login(id);
        }
        return result;
      });
      const verify=async used=>{
        const end=Date.now()+8000;
        do{
          const s=await snapshot();
          if(ids.every(id=>s.settings.enabled[id]&&s.providers[id].reading?.windows[0]?.usedPercent===used))return;
          await new Promise(resolve=>setTimeout(resolve,100));
        }while(Date.now()<end);
        assert.fail('separate account sync');
      };
      await verify(20);
      const results=await page.evaluate(ids=>Promise.all(ids.map(id=>quota.logout(id))),ids);
      assert.deepEqual(results.map(result=>result.ok),[false,false]);
      await page.evaluate(ids=>Promise.all(ids.map(id=>quota.login(id))),ids);
      const waiting=await snapshot();
      assert.ok(ids.every(id=>waiting.auth[id]?.phase==='waiting'));
      await app.evaluate(()=>{for(const finish of global.releaseSignOut)finish();});
      await verify(65);
      return;
    }
    if(mode!=='switch'){
      const blocked=(await snapshot()).claudeBlocked;
      assert.match(blocked,mode==='junction'?/非連結/:/web-quota.json.cleanup/);
      await waitForUsage(25);
      await page.locator('#toggle').click();await page.locator('#tab-accounts').click();
      await page.locator('.card.claude .cleanup-note').waitFor({timeout:5000});
      assert.ok(await page.locator('.card.claude .account-switch').isDisabled());
      return;
    }

    await waitForUsage(25);login('B');await waitForUsage(65);
    for(const id of ['offline','limited']){
      login(id);
      const expected=id==='offline'?'network':'rate_limit';
      await expectClaude(c=>c.reading===null&&c.errorCode===expected,'missing fixture error '+expected);
      assert.equal(await page.evaluate(async()=> (await quota.historyQuery('claude','',1)).points.length),0);
    }
  });
}
