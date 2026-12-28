import type {BrowserWindow} from 'electron';
export function toggleWindow(win:Pick<BrowserWindow,'isVisible'|'isFocused'|'isAlwaysOnTop'|'setAlwaysOnTop'|'showInactive'|'blur'|'hide'>){
  if(!win.isVisible()){
    win.showInactive();
    // An inactive window opens behind the active app; a brief topmost pass raises it without taking focus.
    if(!win.isAlwaysOnTop()){win.setAlwaysOnTop(true);win.setAlwaysOnTop(false);}
    return;
  }
  // Windows keeps a hidden window in the foreground unless it releases focus first.
  if(win.isFocused())win.blur();
  win.hide();
}
