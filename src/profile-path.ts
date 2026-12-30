import {lstatSync,realpathSync} from 'node:fs';
import path from 'node:path';

// Windows can reach a folder by its short name (RUNNER~1). That is still the same folder as
// long as it really lies in its real parent; a redirect leads somewhere else.
function redirected(current:string){
  if(process.platform!=='win32')return false;
  const parent=path.dirname(current),real=realpathSync.native(current);
  if(parent===current)return path.relative(current,real)!=='';
  if(path.relative(realpathSync.native(parent),path.dirname(real))!=='')return true;
  const at=lstatSync(current,{bigint:true}),to=lstatSync(real,{bigint:true});
  return at.ino!==to.ino||at.dev!==to.dev;
}
// Check before creating directories and again immediately before removal.
export function checkProfilePath(directory:string){
  let current=path.resolve(directory);
  while(true){
    const stat=lstatSync(current,{throwIfNoEntry:false});
    const parent=path.dirname(current);
    // macOS itself links /var and /tmp. Only the system can place a link of its own there.
    const system=process.platform!=='win32'&&stat?.isSymbolicLink()&&stat.uid===0&&path.dirname(parent)===parent;
    if(stat&&!system&&(!stat.isDirectory()||stat.isSymbolicLink()||redirected(current)))throw new Error('Redirected profile directory');
    if(parent===current)return;
    current=parent;
  }
}
