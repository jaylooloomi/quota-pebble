const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {checkProfilePath}=require('../dist/profile-path');
const folder=t=>{const dir=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'pebble-profile-path-')));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
test('ordinary folders pass, also before they exist',t=>{
  const dir=folder(t);
  checkProfilePath(dir);checkProfilePath(path.join(dir,'not','there','yet'));
});
test('a short Windows name is the same folder, not a redirect',{skip:process.platform!=='win32'},t=>{
  const long=path.join(folder(t),'a long folder name');fs.mkdirSync(path.join(long,'inside'),{recursive:true});
  const short=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:LONG_PATH).ShortPath'],{env:{...process.env,LONG_PATH:long},encoding:'utf8',windowsHide:true}).trim();
  if(!short.includes('~'))return t.skip('short names are off on this drive');
  checkProfilePath(short);checkProfilePath(path.join(short,'inside'));checkProfilePath(path.join(short,'later'));
});
test('links, junctions and files are refused at any level',t=>{
  const dir=folder(t),real=path.join(dir,'real'),link=path.join(dir,'link'),file=path.join(dir,'file');
  fs.mkdirSync(path.join(real,'inside'),{recursive:true});fs.symlinkSync(real,link,'junction');fs.writeFileSync(file,'');
  for(const bad of [link,path.join(link,'inside'),path.join(link,'later'),file])assert.throws(()=>checkProfilePath(bad),/Redirected/,bad);
});
test('the links macOS itself has at the top of the disk are accepted',{skip:process.platform!=='darwin'},t=>{
  assert.ok(fs.lstatSync('/var').isSymbolicLink());
  const dir=fs.mkdtempSync('/var/tmp/pebble-profile-path-');t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  checkProfilePath(dir);
  const link=path.join(dir,'link');fs.symlinkSync(os.homedir(),link);assert.throws(()=>checkProfilePath(link),/Redirected/);
});
