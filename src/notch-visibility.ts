import type {BrowserWindow} from 'electron';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {createInterface} from 'node:readline';

export function watchFullscreen(win:BrowserWindow,change:(hidden:boolean)=>void){
  const exe=path.join(__dirname,'native','notch-fullscreen.exe').replace(/app\.asar([\\/])/,'app.asar.unpacked$1');
  const handle=win.getNativeWindowHandle().readBigUInt64LE().toString();
  const child=spawn(exe,[handle],{windowsHide:true,stdio:['ignore','pipe','ignore']});
  const reader=createInterface({input:child.stdout});
  let stopped=false;
  reader.on('line',line=>{if(!stopped&&!win.isDestroyed())change(line==='1');});
  child.on('error',()=>{}); // Missing helper should leave the island usable.
  child.on('close',()=>{if(!stopped&&!win.isDestroyed())change(false);});
  return ()=>{stopped=true;reader.close();child.kill();};
}
