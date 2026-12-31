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
/** The original shows the newest reading of all its logins, so a merged row is never behind. Its
 * name, place and `identityKey` stay its own: warnings then count as one account. */
export function withFreshest(providers:Record<string,ProviderState>,copies:Record<string,string>):Record<string,ProviderState>{
  const merged={...providers};
  for(const [copy,original] of Object.entries(copies)){
    const from=merged[copy]!,to=merged[original]!;
    if(from.status!=='ready'||to.status!=='ready'||!(Date.parse(from.updatedAt??'')>Date.parse(to.updatedAt??'')))continue;
    merged[original]={...to,updatedAt:from.updatedAt,reading:{...from.reading!,plan:to.reading!.plan??from.reading!.plan,identityKey:to.reading!.identityKey}};
  }
  return merged;
}
