const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const cli=require('../dist/cli'),http=require('../dist/http'),{ProviderError}=require('../dist/model');
cli.findCli=()=>({file:process.execPath,args:[path.join(__dirname,'fixtures/claude-multi-auth.cjs')],env:{...process.env,ANTHROPIC_API_KEY:'must not reach the CLI',CLAUDE_CODE_OAUTH_REFRESH_TOKEN:'nor this',CLAUDE_CODE_OAUTH_SCOPES:'x'}});
const used={A:10,B:40};let requests=[];
http.jsonRequest=async(url,headers)=>{
  const token=headers.Authorization.slice('Bearer TEST-'.length),user=token[0];requests.push(token);
  return url.endsWith('/profile')?{account:{uuid:user},organization:{uuid:'org'}}:{seven_day:{utilization:used[user],resets_at:'2099-01-01T00:00:00Z'}};
};
const {Providers}=require('../dist/providers'),{Accounts}=require('../dist/accounts'),{ClaudeOwnLogin}=require('../dist/claude-own-login');
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'own-claude-'));
const folders=dir=>fs.readdirSync(dir).filter(name=>/^claude-code-.{36}$/.test(name));
const web=(identity)=>({account:identity&&{org:'org',identity},signedOut:!identity,reads:0,logouts:0,
  async read(){this.reads++;if(!this.account)throw new ProviderError('auth','signed out');return {provider:'claude',plan:null,source:'web',identityKey:identity,windows:[{id:'seven_day',label:'每週',usedPercent:77,resetsAt:'2099-01-01T00:00:00Z'}]};},
  async logout(){this.logouts++;if(this.locked)throw Error('locked');this.account=undefined;},async retryCleanup(){},cancel(){},async close(){}});
function setup(t,session=()=>web()){
  const root=temp(),services=new Map();t.after(()=>fs.promises.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}));
  const create=()=>new Accounts(root,dir=>{const s=new Providers({close(){}},()=>'antigravity',dir,session(dir));services.set(path.basename(dir),s);return s;},async()=>{},()=>{},()=>{},()=>{});
  return {root,services,create};
}
const until=async(check,label)=>{for(let n=0;n<400;n++){if(check())return;await new Promise(r=>setTimeout(r,25));}assert.fail(label);};
async function signIn(accounts,id,code){
  const job=accounts.prepareLogin(id);
  await until(()=>accounts.snapshot().auth[id]?.codeRequired,'code');
  assert.match(accounts.snapshot().auth[id].message,/確認要加入的 Claude 帳號/);
  accounts.submit(id,code);await job;
}
test('each added account signs in with Claude Code in a folder of its own, across a restart',async t=>{
  const f=setup(t);let a=f.create();const x=a.add('Work'),y=a.add('Personal');
  await a.tick();assert.equal(a.snapshot().providers[x].status,'signed_out');
  await signIn(a,x,'CODE-A');await signIn(a,y,'CODE-B');
  const s=a.snapshot();assert.deepEqual([x,y].map(id=>s.providers[id].reading.windows[0].usedPercent),[10,40]);
  assert.deepEqual(s.accounts.map(p=>[p.bound,p.web]),[[true,false],[true,false]]);
  assert.notEqual(s.providers[x].reading.identityKey,s.providers[y].reading.identityKey);
  assert.equal(JSON.stringify(s).includes('TEST-'),false);
  await a.close();a=f.create();await a.tick();assert.equal(a.snapshot().providers[y].reading.windows[0].usedPercent,40);
  await a.logout(x);assert.equal(a.snapshot().providers[x].reading,null);assert.deepEqual(folders(path.join(f.root,x)),[]);
  assert.equal(a.snapshot().accounts[0].bound,false);assert.equal(folders(path.join(f.root,y)).length,1);
  await a.remove(y);assert.equal(fs.existsSync(path.join(f.root,y)),false);await a.close();
});
test('a cancelled or wrong sign-in keeps the login before it',async t=>{
  const f=setup(t),a=f.create(),id=a.add('Work');await signIn(a,id,'CODE-A');
  const before=folders(path.join(f.root,id));
  const job=a.prepareLogin(id);await until(()=>a.snapshot().auth[id]?.codeRequired,'code');await a.cancel(id);await job;
  assert.deepEqual(folders(path.join(f.root,id)),before);assert.equal(a.snapshot().auth[id].phase,'error');
  await signIn(a,id,'WRONG');assert.deepEqual(folders(path.join(f.root,id)),before);
  a.refreshAccount(id);await a.tick();assert.equal((await f.services.get(id).read('claude')).windows[0].usedPercent,10);
  await signIn(a,id,'CODE-B');assert.equal(a.snapshot().providers[id].reading.windows[0].usedPercent,40);
  const after=folders(path.join(f.root,id));assert.equal(after.length,1);assert.notDeepEqual(after,before);await a.close();
});
test('a Chrome login is read until Claude Code signs in, and then goes away',async t=>{
  const session=web('same');const f=setup(t,()=>session),a=f.create(),id=a.add('Work');
  await a.tick();assert.equal(a.snapshot().providers[id].reading.windows[0].usedPercent,77);assert.equal(a.snapshot().accounts[0].web,true);
  const job=a.prepareLogin(id);await until(()=>a.snapshot().auth[id]?.codeRequired,'code');await a.cancel(id);await job;
  assert.equal(session.logouts,0);assert.equal((await f.services.get(id).read('claude')).source,'web');
  session.locked=true;await signIn(a,id,'CODE-A');
  assert.equal(a.snapshot().providers[id].reading.windows[0].usedPercent,10,'the new login counts although the old data is locked');
  assert.deepEqual([a.snapshot().accounts[0].web,a.snapshot().accounts[0].cleanupPending],[false,true]);
  session.locked=false;await a.retryCleanup(id);assert.equal(session.account,undefined);assert.equal(a.snapshot().accounts[0].cleanupPending,undefined);await a.close();
});
test('a limit on the Chrome login does not hold back the login that replaces it',async t=>{
  const session=web('same');session.read=async()=>{throw new ProviderError('rate_limit','limited',3600000);};
  const f=setup(t,()=>session),a=f.create(),id=a.add('Work');await a.tick();assert.equal(a.snapshot().providers[id].errorCode,'rate_limit');
  await signIn(a,id,'CODE-A');assert.equal(a.snapshot().providers[id].status,'ready');await a.close();
});
test('an expired login is not sent; one Hello that the user asks for lets Claude Code renew it',async t=>{
  const f=setup(t),a=f.create(),id=a.add('Work');await signIn(a,id,'CODE-A');
  const file=path.join(a.claudeHome(id),'.credentials.json'),login=JSON.parse(fs.readFileSync(file));login.claudeAiOauth.expiresAt=1;fs.writeFileSync(file,JSON.stringify(login));
  requests=[];await a.close();const b=f.create();await b.tick();
  assert.deepEqual([b.snapshot().providers[id].errorCode,requests.length],['waiting',0]);assert.match(b.snapshot().providers[id].error,/已過期.*更新登入/);
  await b.renewClaude(id,path.join(f.root,'hello'));assert.equal(b.snapshot().providers[id].status,'ready');assert.ok(requests.every(token=>token==='A-renewed'));await b.close();
});
const expire=(a,id,mark)=>{
  const file=path.join(a.claudeHome(id),'.credentials.json'),login=JSON.parse(fs.readFileSync(file));login.claudeAiOauth.expiresAt=1;fs.writeFileSync(file,JSON.stringify(login));
  if(mark)fs.writeFileSync(path.join(a.claudeHome(id),mark),'');
};
test('a refused Hello still counts when the login was renewed, and fails when it was not',async t=>{
  const f=setup(t),a=f.create(),id=a.add('Work');await signIn(a,id,'CODE-A');
  expire(a,id,'refused');await a.renewClaude(id,path.join(f.root,'hello'));assert.equal(a.snapshot().providers[id].status,'ready');
  expire(a,id,'broken');await assert.rejects(a.renewClaude(id,path.join(f.root,'hello')));
  assert.equal(a.snapshot().providers[id].reading.windows[0].usedPercent,10,'the last reading stays');await a.close();
});
test('signing out and removing stop a Hello that still runs with the login',async t=>{
  const f=setup(t),a=f.create(),x=a.add('Work'),y=a.add('Other');await signIn(a,x,'CODE-A');await signIn(a,y,'CODE-B');
  for(const [id,end] of [[x,()=>a.logout(x)],[y,()=>a.remove(y)]]){
    const home=a.claudeHome(id);expire(a,id,'hang');const hello=a.renewClaude(id,path.join(f.root,'hello')).catch(()=>{});
    await until(()=>fs.existsSync(path.join(home,'hanging')),'hello');await end();await hello;
    assert.equal(fs.existsSync(home),false);
  }
  assert.deepEqual([a.snapshot().providers[x].status,a.snapshot().enabled[x],a.has(y)],['signed_out',false,false]);await a.close();
});
test('signing out never falls back to the Chrome login that was replaced',async t=>{
  const session=web('same'),f=setup(t,()=>session),a=f.create(),id=a.add('Work');session.locked=true;await signIn(a,id,'CODE-A');
  await assert.rejects(a.logout(id));assert.equal(a.snapshot().accounts[0].web,false);
  assert.equal((await f.services.get(id).read('claude')).windows[0].usedPercent,10);
  session.locked=false;await a.logout(id);assert.deepEqual([session.account,folders(path.join(f.root,id)).length],[undefined,0]);await a.close();
});
test('an account with unverified old Chrome data can be removed during a sign-in',async t=>{
  const session=web();session.cleanupWarning='kept';const f=setup(t,()=>session),a=f.create(),id=a.add('Work');
  const job=a.prepareLogin(id);await until(()=>a.snapshot().auth[id]?.codeRequired,'code');await a.remove(id);await job;assert.equal(a.has(id),false);
});
test('an old Claude Code login in the account folder is never picked up',async t=>{
  const f=setup(t),a=f.create(),id=a.add('Work'),dir=path.join(f.root,id);
  fs.writeFileSync(path.join(dir,'.claude.json'),JSON.stringify({oauthAccount:{accountUuid:'A',organizationUuid:'org'}}));
  fs.writeFileSync(path.join(dir,'.credentials.json'),JSON.stringify({claudeAiOauth:{accessToken:'TEST-A',expiresAt:Date.now()+3600000}}));
  await a.tick();assert.equal(a.snapshot().providers[id].status,'signed_out');await a.close();
});
test('leftover folders are removed, but none when the record cannot be read',async t=>{
  const root=temp();t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const own=new ClaudeOwnLogin(root);own.begin();own.commit();const kept=path.basename(own.directory);own.begin();own.abandon();
  fs.mkdirSync(path.join(root,'web-quota'));
  const next=new ClaudeOwnLogin(root);assert.equal(next.cleanupPending,true);await next.clean();
  assert.deepEqual(folders(root),[kept]);assert.equal(fs.existsSync(path.join(root,'web-quota')),true);
  fs.writeFileSync(path.join(root,'claude-code-login.json'),'{');const broken=new ClaudeOwnLogin(root);
  assert.equal(broken.directory,undefined);await broken.clean();assert.deepEqual(folders(root),[kept]);
});
test('what an added account says is translated, not replaced by a hint about a browser code',()=>{
  const {translate}=require('../src/ui/i18n.js');
  for(const locale of ['en','ja','ko'])for(const text of ['登入已過期，請在帳號頁按「更新登入」','找不到 Claude Code CLI，請先安裝官方 CLI 後重新整理','無法啟動 Claude Code，請確認已安裝官方 CLI','改用獨立登入','更新登入','登入已過期','登入無法更新，請重新登入'])
    assert.doesNotMatch(translate(text,locale),/[「]?更新登入|browser code|ブラウザーのコード|브라우저 코드/,locale+text);
});
