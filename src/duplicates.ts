import type {ProviderState} from './model';
/** Logins that show the quota of an account already in the list: `{copy: original}`. Nothing is
 * signed out or removed. Without proof of the account a login is never called a copy. */
export function duplicateAccounts(providers:Record<string,ProviderState>,order:string[],visible:Record<string,boolean>):Record<string,string>{
  const known=order.filter(id=>{const s=providers[id];return !!s?.enabled&&!!s.reading?.accountKey&&s.status!=='signed_out'&&visible[id]!==false;});
  // One that still updates goes before one that failed, so merging never hides the better number.
  const ranked=[...known.filter(id=>providers[id]!.status==='ready'),...known.filter(id=>providers[id]!.status!=='ready')];
  const first=new Map<string,string>(),copies:Record<string,string>={};
  for(const id of ranked){
    const s=providers[id]!,key=s.provider+':'+s.reading!.accountKey;
    if(first.has(key))copies[id]=first.get(key)!;else first.set(key,id);
  }
  return copies;
}
