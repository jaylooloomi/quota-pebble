// Only run on an isolated CI desktop. Moves the OS cursor without clicking.
const { _electron: electron } = require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const windows=process.platform==='win32';
if(process.env.NOTCH_ISOLATED_DISPLAY!=='1')throw Error('Use a dedicated virtual desktop');
function move(x,y){
  if(!Number.isInteger(x)||!Number.isInteger(y))throw Error('Invalid cursor point');
  if(windows){
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Cursor]::Position = [System.Drawing.Point]::new(${x},${y})`],{windowsHide:true});
  }else{
    execFileSync('python3',['-c',`
from ctypes import CDLL,c_void_p
lib=CDLL('libX11.so.6')
lib.XOpenDisplay.restype=c_void_p
display=c_void_p(lib.XOpenDisplay(None))
assert display.value
CDLL("libXtst.so.6").XTestFakeMotionEvent(display,0,${x},${y},0)
lib.XSync(display,0)
`]);
  }
}
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-notch-'));
  const app=await electron.launch({args:['.','--demo','--test-mode','--test-notch','--test-native-notch'],env:{...process.env,QUOTA_TEST_DATA:dir}});
  let original;
  try{
    const page=await app.firstWindow();
    page.setDefaultTimeout(6000);
    await page.waitForSelector('#mini-claude');
    original=await app.evaluate(({screen})=>screen.dipToScreenPoint(screen.getCursorScreenPoint()));
    await page.evaluate(()=>window.quota.settings({notch:true,alwaysOnTop:true}));
    await page.waitForSelector('#notch');
    const {id,under,center,corner,out}=await app.evaluate(async({BrowserWindow,screen})=>{
      const owner=BrowserWindow.getAllWindows()[0],bounds=owner.getBounds();
      const target=new BrowserWindow({...bounds,frame:false,show:false,backgroundColor:'#444444'});
      await target.loadURL('data:text/html,<body style="margin:0;height:100vh">Pointer target</body>');
      target.show();owner.moveTop();
      const at=(x,y)=>screen.dipToScreenPoint({x:bounds.x+x,y:bounds.y+y});
      return {id:owner.id,under:target.id,center:at(Math.floor(bounds.width/2),6),corner:at(4,260),out:at(25,355)};
    });
    const target=app.windows().find(p=>p.url().startsWith('data:'));
    assert.ok(target);
    // Xvfb has no window manager to honor the always-on-top flag.
    const ownerHandle=await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).getNativeWindowHandle().readUInt32LE(),id);
    if(!windows)execFileSync('python3',['-c',`
from ctypes import CDLL,c_void_p
lib=CDLL('libX11.so.6')
lib.XOpenDisplay.restype=c_void_p
d=c_void_p(lib.XOpenDisplay(None))
lib.XRaiseWindow(d,${ownerHandle})
lib.XSync(d,0)
`]);
    const point=p=>move(p.x,p.y);
    point(out);await page.waitForTimeout(800);
    point(corner);point({x:corner.x+2,y:corner.y});
    await page.waitForTimeout(300);
    const recipient=async()=>app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).getNativeWindowHandle().readUInt32LE(),under);
    let windowAtPointer;
    if(windows)await target.waitForFunction(()=>document.body.matches(':hover'),null,{timeout:4000});
    else{
      windowAtPointer=()=>Number(execFileSync('python3',['-c',`
from ctypes import CDLL,c_void_p,c_ulong,c_int,byref
lib=CDLL('libX11.so.6')
lib.XOpenDisplay.restype=c_void_p
d=c_void_p(lib.XOpenDisplay(None))
root,child=c_ulong(),c_ulong()
lib.XQueryPointer(d,lib.XDefaultRootWindow(d),byref(root),byref(child),*[byref(c_int()) for _ in range(5)])
print(child.value)
`]));
      console.log('window',windowAtPointer(),await recipient());
      assert.equal(windowAtPointer(),await recipient());
    }
    assert.equal(await page.locator('#notch.wide').count(),0);
    const focused=await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).isFocused(),id);
    point(center);
    await page.waitForSelector('#notch:not(.away)');
    await page.waitForTimeout(450);
    assert.equal(await page.locator('#notch.wide').count(),0);
    if(!windows)assert.equal(windowAtPointer(),ownerHandle);
    assert.equal(await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).isFocused(),id),focused);
    point(out);await page.waitForSelector('#notch.away',{state:'attached'});
    await page.waitForTimeout(420);
    point(corner);await page.waitForTimeout(180);
    if(!windows)assert.equal(windowAtPointer(),await recipient());
    assert.equal(await page.locator('#notch.wide').count(),0);
    point(out);
    if(windows){
      await app.evaluate(({BrowserWindow},under)=>{
        const target=BrowserWindow.fromId(under);target.focus();target.setFullScreen(true);
      },under);
      for(const expected of [0,1]){
        if(expected)await app.evaluate(({BrowserWindow},under)=>BrowserWindow.fromId(under).setFullScreen(false),under);
        await page.waitForTimeout(1200);
        assert.equal(await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id).getOpacity(),id),expected);
      }
    }
    console.log('OS pointer and transparent corner passed. Fullscreen:',windows?'passed':'Windows only');
  }finally{
    try{if(original)move(original.x,original.y);}finally{await app.close();}
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
