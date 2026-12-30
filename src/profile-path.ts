import {lstatSync,realpathSync} from 'node:fs';
import path from 'node:path';

// Check before creating directories and again immediately before removal.
export function checkProfilePath(directory:string){
  let current=path.resolve(directory);
  while(true){
    const stat=lstatSync(current,{throwIfNoEntry:false});
    if(stat && (!stat.isDirectory() || stat.isSymbolicLink() ||
       (process.platform==='win32' && path.relative(current,realpathSync.native(current))!=='')))
      throw new Error('Redirected profile directory');
    const parent=path.dirname(current);
    if(parent===current)return;
    current=parent;
  }
}
