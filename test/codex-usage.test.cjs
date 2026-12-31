const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {CodexRpc}=require('../dist/rpc'),{CodexUsage}=require('../dist/codex-usage'),{ProviderError}=require('../dist/model');
const fixture=path.join(__dirname,'fixtures/rpc-errors.cjs'),rpcFor=(kind,timeout)=>new CodexRpc(()=>({file:process.execPath,args:[fixture,kind]}),'standalone',timeout);
const SECRET='SECRET-DETAIL';
test('an app-server error says whether to sign in, wait, or retry, without leaking its text',async()=>{
  for(const [message,code] of [
    ['failed to fetch codex rate limits: GET https://chatgpt.com/backend-api/wham/usage failed: 401 Unauthorized','auth'],
    ['Your access token could not be refreshed because you have since logged out','auth'],
    ['chatgpt authentication required to read rate limits','auth'],
    ['failed to fetch codex rate limits: GET https://chatgpt.com/backend-api/wham/usage failed: 429 Too Many Requests','rate_limit'],
    ['failed to fetch codex rate limits: GET https://chatgpt.com/backend-api/wham/usage failed: 503 Unavailable','network'],
    ['error sending request for url','network'],['something new','network']]){
    const rpc=rpcFor(message+' '+SECRET);
    try{await assert.rejects(rpc.call('account/rateLimits/read'),e=>{assert.equal(e.code,code,message);assert.doesNotMatch(e.message,new RegExp(SECRET));return true;});}finally{rpc.close();}
  }
});
test('the quota app-server starts without plugins and never auto-approves',async()=>{
  const rpc=rpcFor('pid');try{assert.deepEqual((await rpc.call('x')).args,['-c','approval_policy=on-request','-c','features.plugins=false','app-server']);}finally{rpc.close();}
});
test('a silent app-server is replaced after a timeout, unless a sign-in is using it',async()=>{
  let kind='silent';const rpc=new CodexRpc(()=>({file:process.execPath,args:[fixture,kind]}),'standalone',150);
  try{
    rpc.keepAlive=true;await assert.rejects(rpc.call('x'),{code:'network'});kind='pid';await assert.rejects(rpc.call('x'),{code:'network'});
    rpc.keepAlive=false;await assert.rejects(rpc.call('x'),{code:'network'});await new Promise(r=>setTimeout(r,50));
    rpc.timeout=5000;assert.ok((await rpc.call('x')).pid);
  }finally{rpc.close();}
});

const jwt=claims=>'h.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.s';
function setup({rpc={},auth,config,respond}={}){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'codex-usage-')),calls=[];
  const access=jwt({exp:4e9,'https://api.openai.com/profile':{email:'person@example.test'}});
  if(auth!==null)fs.writeFileSync(path.join(home,'auth.json'),JSON.stringify(auth??{tokens:{access_token:access,account_id:'acc'}}));
  if(config)fs.writeFileSync(path.join(home,'config.toml'),config);
  const usage=new CodexUsage({call:async method=>{const value=rpc[method];if(value instanceof Error)throw value;return value;}},()=>home,
    async(url,init)=>{calls.push({url,init});return respond?respond(calls.length):Response.json({plan_type:'pro',rate_limit:{primary_window:{used_percent:20,limit_window_seconds:18000,reset_at:1800000000},secondary_window:{used_percent:61,limit_window_seconds:604800,reset_at:1800500000}}});});
  return {usage,calls,access,home};
}
const offline=()=>new ProviderError('network','offline'),account={account:{type:'chatgpt',email:'person@example.test',planType:'pro'}};
const limits={rateLimits:{limitId:'codex',primary:{usedPercent:20,windowDurationMins:300,resetsAt:1800000000},secondary:{usedPercent:61,windowDurationMins:10080,resetsAt:1800500000}}};
test('an immediate app-server exit reaches the direct fallback',async()=>{
  const {CodexRpc}=require('../dist/rpc');
  const {usage,calls}=setup();
  const rpc=new CodexRpc(()=>({file:process.execPath,args:['-e','process.exit(0)']}));
  usage.rpc=rpc;
  try{assert.equal((await usage.read()).via,'ChatGPT · Codex usage API');assert.equal(calls.length,1);}
  finally{rpc.close();}
});
test('a working app-server is the only source',async()=>{
  const {usage,calls}=setup({rpc:{'account/read':account,'account/rateLimits/read':limits}});
  assert.deepEqual((await usage.read()).windows.map(w=>w.usedPercent),[20,61]);assert.equal(calls.length,0);
});
test('after a connection failure the official usage address gives the very same reading',async()=>{
  const direct=await setup({rpc:{'account/read':account,'account/rateLimits/read':limits}}).usage.read();
  const {usage,calls,access}=setup({rpc:{'account/read':account,'account/rateLimits/read':offline()}});
  assert.deepEqual(await usage.read(),{...direct,via:'ChatGPT · Codex usage API'});
  assert.equal(calls[0].url,'https://chatgpt.com/backend-api/wham/usage');assert.equal(calls[0].init.redirect,'error');
  assert.equal(calls[0].init.headers.Authorization,'Bearer '+access);assert.equal(calls[0].init.headers['ChatGPT-Account-Id'],'acc');
  assert.doesNotMatch(JSON.stringify(calls[0].init.headers),/orca/i,'never pretends to be another app');
});
test('no direct request is sent when it could not help or must not leave the official service',async()=>{
  const dead={tokens:{access_token:jwt({exp:1})}};
  for(const [name,options,code] of [
    ['CLI missing',{rpc:{'account/read':new ProviderError('missing_cli','x')}},'missing_cli'],
    ['signed out',{rpc:{'account/read':new ProviderError('auth','x')}},'auth'],
    ['rate limited',{rpc:{'account/read':account,'account/rateLimits/read':new ProviderError('rate_limit','x',5)}},'rate_limit'],
    ['API key',{rpc:{'account/read':{account:{type:'apiKey'}}}},'auth'],
    ['login kept in the system keyring',{rpc:{'account/read':offline()},auth:null},'network'],
    ['expired token',{rpc:{'account/read':offline()},auth:dead},'network'],
    ['custom server',{rpc:{'account/read':offline()},config:'chatgpt_base_url = "https://proxy.example.test"\n'},'network']]){
    const {usage,calls}=setup(options);await assert.rejects(usage.read(),e=>{assert.equal(e.code,code,name);return true;});assert.equal(calls.length,0,name);
  }
});
test('a rejected token is tried three times at most, and a new one starts over',async()=>{
  const {usage,calls,home}=setup({rpc:{'account/read':offline()},respond:()=>new Response('',{status:401})});
  for(let i=0;i<2;i++)await assert.rejects(usage.read(),{code:'network'});
  for(let i=0;i<3;i++)await assert.rejects(usage.read(),{code:'auth'});assert.equal(calls.length,3);
  fs.writeFileSync(path.join(home,'auth.json'),JSON.stringify({tokens:{access_token:jwt({exp:4e9,n:2})}}));
  await assert.rejects(usage.read(),{code:'network'});assert.equal(calls.length,4);
});
test('a rate limit on the direct request is respected, other failures keep the first error',async()=>{
  const limited=setup({rpc:{'account/read':offline()},respond:()=>new Response('',{status:429,headers:{'retry-after':'600'}})});
  await assert.rejects(limited.usage.read(),{code:'rate_limit',retryAfterMs:600000});
  for(const respond of [()=>new Response('',{status:500}),()=>new Response('<html>'),()=>Response.json({}),()=>{throw Error('down');}])
    await assert.rejects(setup({rpc:{'account/read':offline()},respond}).usage.read(),{code:'network',message:'offline'});
});
test('one Codex account is known by its address and workspace together',async()=>{
  const rpc={'account/read':account,'account/rateLimits/read':limits},key=async(auth,more=rpc)=>(await setup({rpc:more,auth}).usage.read()).accountKey;
  const login=id=>({tokens:{access_token:jwt({exp:4e9,'https://api.openai.com/profile':{email:'person@example.test'}}),account_id:id}});
  const one=await key(login('personal'));assert.ok(one);assert.equal(await key(login('personal')),one);
  assert.equal(await key(login('personal'),{'account/read':offline()}),one,'the backup route agrees');
  assert.notEqual(await key(login('team')),one);assert.equal(await key(null),undefined);
});
test('a sign-in elsewhere restarts the app-server, so a quota never gets another workspace',async()=>{
  const login=id=>JSON.stringify({tokens:{access_token:'x',account_id:id}}),{home,usage}=setup({auth:JSON.parse(login('personal'))});
  const file=path.join(home,'auth.json');let served=null,closed=0,during=()=>{};
  usage.rpc={call:async method=>{served??=JSON.parse(fs.readFileSync(file)).tokens.account_id;during();return method==='account/read'?account:limits;},close:()=>{closed++;served=null;}};
  const first=(await usage.read()).accountKey;assert.ok(first);assert.equal((await usage.read()).accountKey,first);assert.equal(closed,0);
  fs.writeFileSync(file,login('team'));assert.notEqual((await usage.read()).accountKey,first);assert.deepEqual([closed,served],[1,'team']);
  during=()=>fs.writeFileSync(file,login('personal'));assert.equal((await usage.read()).accountKey,undefined,'changed while reading');
  usage.rpc.keepAlive=true;during=()=>{};await usage.read();assert.equal(closed,1,'a waiting sign-in is left alone');
});
