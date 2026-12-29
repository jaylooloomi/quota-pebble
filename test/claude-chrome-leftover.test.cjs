const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {ClaudeChromeLogin,findChrome,isLeftoverChrome}=require('../dist/claude-chrome-login');
let chrome=true;try{findChrome();}catch{chrome=false;}
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
test('only a hidden Chrome that uses exactly this profile counts as left over',()=>{
  const dir=path.join(os.tmpdir(),'a','chrome-login'),line=(d,rest='--headless=new about:blank')=>`"C:\\chrome.exe" --user-data-dir=${d} --no-first-run ${rest}`;
  assert.equal(isLeftoverChrome(line(dir),dir),true);assert.equal(isLeftoverChrome(`chrome "--user-data-dir=${dir}" --headless=new`,dir),true);
  assert.equal(isLeftoverChrome(line(dir,'https://claude.ai/new'),dir),false,'a sign-in window stays open');
  assert.equal(isLeftoverChrome(line(dir+'-2'),dir),false);assert.equal(isLeftoverChrome(line(path.join(os.tmpdir(),'b','chrome-login')),dir),false);
  assert.equal(isLeftoverChrome(line(dir,'--headless=new --type=renderer'),dir),false);
});
test('a hidden Chrome left by an earlier run is closed so a new one can start',{skip:!chrome||process.platform!=='win32',timeout:60000},async()=>{
  const dir=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'pebble-chrome-')),'chrome-login'),open=[];
  try{
    for(const lost of [false,true]){
      const old=new ClaudeChromeLogin(dir,true);open.push(old);await old.start();assert.equal(old.alive,true);
      if(lost)fs.unlinkSync(path.join(dir,'DevToolsActivePort'));
      const next=new ClaudeChromeLogin(dir,true);open.push(next);await next.start();
      assert.equal(alive(old.pid),false);assert.equal(old.alive,false);assert.equal(next.alive,true);
      await next.close(false);assert.equal(alive(next.pid),false,'close waits until Chrome has ended');assert.equal(next.alive,false);
    }
  }finally{await Promise.all(open.map(c=>c.close(false).catch(()=>{})));fs.rmSync(path.dirname(dir),{recursive:true,force:true,maxRetries:10,retryDelay:300});}
});
