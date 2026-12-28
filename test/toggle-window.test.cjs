const {test}=require('node:test'),assert=require('node:assert/strict');
const toggle=win=>require('../dist/toggle-window').toggleWindow(win);
const fake=(visible,focused,top=true)=>{const calls=[];return {calls,isVisible:()=>visible,isFocused:()=>focused,isAlwaysOnTop:()=>top,setAlwaysOnTop:value=>calls.push('top:'+value),show:()=>calls.push('show'),showInactive:()=>calls.push('showInactive'),blur:()=>calls.push('blur'),hide:()=>calls.push('hide')};};
test('shortcut shows the window on top without taking focus',()=>{const win=fake(false,false);toggle(win);assert.deepEqual(win.calls,['showInactive']);});
test('shortcut hides an unfocused window without disturbing the active app',()=>{const win=fake(true,false);toggle(win);assert.deepEqual(win.calls,['hide']);});
test('shortcut releases focus before hiding a focused window',()=>{const win=fake(true,true);toggle(win);assert.deepEqual(win.calls,['blur','hide']);});
test('shortcut raises a window that is not always on top above the active app',()=>{const win=fake(false,false,false);toggle(win);assert.deepEqual(win.calls,['showInactive','top:true','top:false']);});
