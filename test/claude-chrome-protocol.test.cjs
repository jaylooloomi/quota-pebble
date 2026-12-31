const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{EventEmitter}=require('node:events');
// A stand-in for Chrome that speaks its debugging protocol. No browser starts and nothing contacts Claude.
const processes=require('node:child_process'),{WebSocketServer}=require('ws'),existsSync=fs.existsSync,spawn=processes.spawn;
const electron={session:{fromPartition:()=>({clearStorageData:async()=>{},setPermissionRequestHandler(){},setUserAgent(){},cookies:{on(){},flushStore:async()=>{}},fetch(){throw Error('Only Chrome may be asked');}})}};
require('node:module')._load=(load=>function(name,...rest){return name==='electron'?electron:load.call(this,name,...rest);})(require('node:module')._load);
const {ClaudeChromeLogin}=require('../dist/claude-chrome-login'),{ClaudeWebSession}=require('../dist/claude-web-session');
const org='11111111-1111-4111-8111-111111111111',folder='22222222-2222-4222-8222-222222222222';
const answers={
  '/api/account':{uuid:'person',memberships:[{organization:{uuid:org,name:'Studio'}}]},
  '/api/organizations':[{uuid:org,name:'Studio'}],
  ['/api/organizations/'+org+'/usage']:{five_hour:{utilization:25,resets_at:null},seven_day:{utilization:40,resets_at:null}},
};
async function fakeChrome(run,overrides={}){
  const calls=[],children=[],servers=[];
  fs.existsSync=file=>/chrome/i.test(path.basename(String(file)))&&!/chrome-login/.test(String(file))||existsSync(file);
  processes.spawn=(file,args,options)=>{
    if(!args.some(a=>String(a).startsWith('--user-data-dir=')))return spawn(file,args,options);
    const child=Object.assign(new EventEmitter(),{exitCode:null,signalCode:null,pid:undefined,kill(){end();return true;}}),directory=args[0].slice('--user-data-dir='.length);
    const server=new WebSocketServer({host:'127.0.0.1',port:0}),end=()=>{if(child.exitCode!==null)return;child.exitCode=0;child.emit('exit',0);for(const c of server.clients)c.terminate();server.close();};
    children.push({args,end});servers.push(end);
    server.on('listening',()=>fs.writeFileSync(path.join(directory,'DevToolsActivePort'),server.address().port+'\n/devtools/browser/abc-1'));
    server.on('connection',socket=>socket.on('message',bytes=>{
      const {id,method,params}=JSON.parse(bytes);calls.push({method,params});
      const reply={'Browser.getBrowserCommandLine':{arguments:args},'Browser.getVersion':{userAgent:'Mozilla HeadlessChrome/150'},'Target.getTargets':{targetInfos:[{type:'page',url:'about:blank',targetId:'t'}]},'Target.attachToTarget':{sessionId:'s'},
        'Network.getCookies':{cookies:[{name:'sessionKey',value:'fixture',domain:'.claude.ai'},{name:'other',value:'x',domain:'example.com'}]},'Page.getFrameTree':{frameTree:{frame:{url:'https://claude.ai/robots.txt'}}},...overrides}[method]??{};
      let result=reply;
      if(method==='Runtime.evaluate'&&!reply.exceptionDetails){const route=params.expression.match(/fetch\("([^"]+)"/)?.[1];result={result:{value:route?{status:route in answers?200:404,headers:{'content-type':'application/json'},body:JSON.stringify(answers[route]??{})}:'https://claude.ai'}};}
      socket.send(JSON.stringify(reply.failed?{id,error:{message:'secret detail'}}:{id,result}));
      if(method==='Browser.close')end();
    }));
    return child;
  };
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pebble-fake-chrome-'));
  try{await run({root,calls,children});}finally{fs.existsSync=existsSync;processes.spawn=spawn;servers.forEach(end=>end());fs.rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
}
test('the hidden Chrome keeps the user agent of the sign-in and gives only Claude cookies',{timeout:30000},()=>fakeChrome(async({root,calls,children})=>{
  const login=new ClaudeChromeLogin(path.join(root,'chrome-login'),true);await login.start();
  assert.equal(login.alive,true);assert.ok(children[0].args.includes('--remote-debugging-address=127.0.0.1'));
  assert.equal(calls.find(c=>c.method==='Network.setUserAgentOverride').params.userAgent,'Mozilla Chrome/150');
  const captured=await login.capture();assert.deepEqual(captured.cookies.map(c=>c.name),['sessionKey']);await login.waitForLogin();
  await login.restore([{name:'a',value:'1',domain:'.claude.ai'},{name:'b',value:'2',domain:'example.com'}]);
  assert.deepEqual(calls.at(-1).params.cookies.map(c=>c.name),['a']);await login.focus();
  await login.close(false);assert.equal(login.alive,false);assert.ok(!calls.some(c=>c.method==='Storage.clearCookies'));assert.equal(calls.at(-1).method,'Browser.close');
  await assert.rejects(login.capture(),{code:'auth'});await assert.rejects(login.start(),{code:'auth'});
}));
test('the hidden Chrome only fetches the known Claude quota routes',{timeout:30000},()=>fakeChrome(async({root,calls})=>{
  const login=new ClaudeChromeLogin(path.join(root,'chrome-login'),true);await login.start();const before=calls.length;
  for(const [url,init] of [['https://example.com/api/account'],['https://claude.ai/api/other'],['https://claude.ai/api/account?x=1'],['https://claude.ai/api/account',{method:'POST'}]])await assert.rejects(login.fetch(url,init),{code:'schema'});
  assert.equal(calls.length,before);
  const response=await login.fetch('https://claude.ai/api/organizations');assert.equal(response.status,200);assert.deepEqual(await response.json(),answers['/api/organizations']);
  await login.close();assert.ok(calls.some(c=>c.method==='Storage.clearCookies'));
}));
test('an error from the hidden Chrome is reported without its text',{timeout:30000},()=>fakeChrome(async({root})=>{
  const login=new ClaudeChromeLogin(path.join(root,'chrome-login'),true);
  await assert.rejects(login.start(),error=>error.code==='network'&&!error.message.includes('secret'));await login.close(false);
},{'Browser.getVersion':{failed:true}}));
test('a saved web login reads through its own Chrome, and starts it again after it ended',{timeout:30000},()=>fakeChrome(async({root,children})=>{
  fs.writeFileSync(path.join(root,'web-quota.json'),JSON.stringify({version:1,partition:'persist:pebble-claude-web-'+org,org,chromeDirectory:folder}));
  const web=new ClaudeWebSession(root),reading=await web.read();
  assert.deepEqual(reading.windows.map(w=>w.usedPercent),[25,40]);assert.equal(web.account.org,org);assert.equal(web.account.identity,reading.identityKey);assert.equal(children.length,1);
  children[0].end();await new Promise(resolve=>setTimeout(resolve,50));await web.read();assert.equal(children.length,2);
  await web.close();await assert.rejects(web.read(),{code:'network'});
}));

test('an unrelated debugging endpoint never receives close or cookie commands',()=>fakeChrome(async({root,calls})=>{
  const login=new ClaudeChromeLogin(path.join(root,'chrome-login'),true);
  await assert.rejects(login.start());await login.close();
  assert.deepEqual(calls.map(c=>c.method),['Browser.getBrowserCommandLine']);
},{'Browser.getBrowserCommandLine':{arguments:['--headless=new']}}));
test('Chrome ownership timeout is distinct from a confirmed busy profile',{skip:process.platform!=='win32'},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ownership-')),dir=path.join(root,folder,'chrome-login');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'pebble-owner.json'),JSON.stringify({id:org,pid:1}));
  t.mock.method(fs,'existsSync',file=>String(file).endsWith('chrome.exe')||existsSync(file));
  let busy=false;
  const original=processes.execFile;t.after(()=>{processes.execFile=original;});
  processes.execFile=(_shell,_args,_opts,callback)=>{
    if(!busy)callback(Error('timeout'));else callback(null,{stdout:'busy'});
  };
  const remove=()=>require('../dist/claude-chrome-login').deleteChromeProfile(dir);
  await assert.rejects(remove(),/無法確認 Chrome 狀態/);busy=true;
  await assert.rejects(remove(),/仍在使用中/);assert.ok(existsSync(dir));
});
