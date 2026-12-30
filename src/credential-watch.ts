import { stat } from 'node:fs/promises';
import { ProviderId } from './model';
// Watch only credential metadata. No credentials, URLs or OAuth codes are logged.
export class CredentialWatch {
  private scanning=false;
  private deferred=new Set<ProviderId>();
  private configStamp?:string;
  private identity='missing';
  private previous = new Map<ProviderId, string>();
  constructor(private files: Partial<Record<ProviderId, string[]>>, private changed: (id: ProviderId, modifiedAt: number, firstChanged:boolean) => Promise<void|false>, private configIdentity?:()=>Promise<string>) {}
  async scan() {
    if(this.scanning)return;this.scanning=true;
    try{for (const [id, paths] of Object.entries(this.files) as [ProviderId, string[]][]) {
      const values = await Promise.all(paths.map(async file => { try { const s = await stat(file); return { signature:`${s.mtimeMs}:${s.size}`, modifiedAt:s.mtimeMs }; } catch { return { signature:'missing', modifiedAt:0 }; } }));
      if(id==='claude'&&values[1]&&this.configIdentity){
        if(values[1].signature!==this.configStamp){
          this.identity=await this.configIdentity();this.configStamp=values[1].signature;
        }
        values[1].signature=this.identity;
      }
      const signature = values.map(value => value.signature).join('|');
      const before = this.previous.get(id);
      if(before!==undefined&&(before!==signature||this.deferred.has(id))){
        const accepted=await this.changed(id,Math.max(...values.map(value=>value.modifiedAt)),before.split('|')[0]!==values[0]?.signature);
        if(accepted===false){this.deferred.add(id);continue;}
        this.deferred.delete(id);
      }
      this.previous.set(id,signature);
    }}finally{this.scanning=false;}
  }
}
