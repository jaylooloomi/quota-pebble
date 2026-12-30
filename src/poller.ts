import { ProviderError, ProviderId, ProviderState, Reading, providerIds } from './model';
// These limits follow Orca (MIT), so both apps drop old numbers at the same time.
// See THIRD_PARTY_NOTICES.md.
const STALE_MS = 30 * 60_000, LONG_STALE_MS = 24 * 60 * 60_000;
const RETRY_MS = 30_000, MAX_RETRY_MS = 15 * 60_000;
const RESET_DELAY_MS = 15_000, RESET_FLOOR_MS = 5 * 60_000;
type Fetcher = (id: ProviderId) => Promise<Reading>;
export class Poller {
  states: Record<ProviderId, ProviderState>;
  private minimum=new Map<ProviderId,number>();
  private observationEpoch=new Map<ProviderId,number>();
  identityChanged(id:ProviderId){this.observationEpoch.set(id,(this.observationEpoch.get(id)??0)+1);}
  // With `strict` off, only automatic reads wait this long; a manual refresh may come after 10 seconds.
  setMinimumInterval(id:ProviderId,ms:number,strict:boolean|(()=>boolean)=true){this.minimum.set(id,ms);this.strict.set(id,typeof strict==='function'?strict:()=>strict);}
  private strict=new Map<ProviderId,()=>boolean>();
  private inFlight = new Map<ProviderId, Promise<void>>();
  private failures = new Map<ProviderId, number>();
  private lastRequest = new Map<ProviderId, number>();
  private rateLimitUntil = new Map<ProviderId, number>();
  private resetPoll = new Map<ProviderId, number>();
  constructor(private fetcher: Fetcher, private changed: () => void, private now = Date.now, private observed?: (id:ProviderId,reading:Reading,time:string)=>void) {
    this.states = Object.fromEntries(providerIds.map(provider => [provider, { provider, status: 'loading', reading: null, updatedAt: null, error: null, nextPollAt: 0, enabled: true }])) as Record<ProviderId, ProviderState>;
  }
  setEnabled(id: ProviderId, enabled: boolean) { this.states[id].enabled = enabled; this.changed(); }
  clearRateLimit(id: ProviderId) { this.rateLimitUntil.delete(id); this.states[id].nextPollAt = 0; }
  restoreRateLimits(input: any) {
    for (const id of providerIds) {
      const value=input?.[id];
      if (typeof value?.until !== 'number' || !Number.isFinite(value.until) || value.until<=this.now()) continue;
      this.rateLimitUntil.set(id,value.until);
      this.states[id].errorCode='rate_limit';
      this.states[id].nextPollAt=value.until;this.states[id].status='unavailable';
      this.states[id].error=typeof value.message==='string'?value.message:'服務暫時限制查詢頻率，冷卻後會自動恢復';
    }
  }
  rateLimits() {
    return Object.fromEntries([...this.rateLimitUntil].filter(([,until])=>until>this.now()).map(([id,until])=>[id,{until,message:this.states[id].error}]));
  }
  refresh(id: ProviderId, manual = false): Promise<void> {
    if (this.inFlight.has(id)) return this.inFlight.get(id)!;
    const s = this.states[id];
    const now = this.now();
    if (!s.enabled || now < (this.rateLimitUntil.get(id) ?? 0)) return Promise.resolve();
    const afterReset = now >= (this.resetPoll.get(id) ?? Infinity);
    const soft = manual && this.strict.get(id)?.() === false;
    if(!afterReset&&!soft&&now-(this.lastRequest.get(id)??-Infinity)<(this.minimum.get(id)??0))return Promise.resolve();
    if (manual ? now - (this.lastRequest.get(id) ?? -Infinity) < (soft ? 10_000 : 5000) : now < s.nextPollAt) return Promise.resolve();
    this.lastRequest.set(id, now);
    this.resetPoll.delete(id);
    const job = this.run(id).finally(() => this.inFlight.delete(id));
    this.inFlight.set(id, job);
    return job;
  }
  private loginCheck=0;
  private deferClaudeLogin(){
    const s=this.states.claude;
    if(s.reading&&!s.reading.via)return;
    this.identityChanged('claude');
    if(s.reading){Object.assign(s,{reading:null,updatedAt:null,status:'loading'});this.changed();}
  }
  async claudeLoginChanged(matches:(identity:string)=>Promise<boolean>,separateHistory:()=>void=()=>{},pending=false){
    if(!this.states.claude.enabled||pending){
      this.deferClaudeLogin();
      return false as const;
    }
    const s=this.states.claude,previous=s.reading,check=++this.loginCheck;
    const epoch=this.observationEpoch.get('claude');
    // An explicit web binding is independent of the CLI login.
    if(previous&&!previous.via)return;
    let failure:unknown;
    if(previous?.identityKey){
      try{if(await matches(previous.identityKey))return;}catch(error){failure=error;}
      if(check!==this.loginCheck||epoch!==this.observationEpoch.get('claude'))return false as const;
    }
    separateHistory();
    Object.assign(s,{reading:null,updatedAt:null,status:'loading',error:null});
    if(failure instanceof ProviderError&&failure.code==='rate_limit'){
      this.rateLimitUntil.set('claude',this.now()+failure.retryAfterMs);
    }
    const until=this.rateLimitUntil.get('claude')??0;
    if(until>this.now())Object.assign(s,{status:'unavailable',errorCode:'rate_limit',nextPollAt:until,error:'服務暫時限制查詢頻率，等待後將自動重試'});
    this.changed();
    await this.authenticated('claude');
  }
  private async run(id: ProviderId) {
    const s = this.states[id];
    const epoch=this.observationEpoch.get(id)??0;
    if (!s.reading) s.status = 'loading';
    s.refreshing = true;
    this.changed();
    try {
      const reading = await this.fetcher(id);
      if (!s.enabled||epoch!==(this.observationEpoch.get(id)??0)) return;
      s.reading = reading; s.status = 'ready'; s.updatedAt = reading.readAt ?? new Date(this.now()).toISOString(); s.error = null;
      try{if(epoch===(this.observationEpoch.get(id)??0))this.observed?.(id,reading,s.updatedAt);}catch{/* History must never break quota polling. */}
      delete s.errorCode;
      this.failures.delete(id); s.nextPollAt = Math.max(this.now() + 30_000, Date.parse(s.updatedAt) + Math.max(120_000,this.minimum.get(id)??0));
      this.planResetPoll(id, reading);
      this.rateLimitUntil.delete(id);
    } catch (e) {
      if(epoch!==(this.observationEpoch.get(id)??0))return;
      const err = e instanceof ProviderError ? e : new ProviderError('network', '連線失敗，將自動重試');
      const n = (this.failures.get(id) ?? 0) + 1;
      this.failures.set(id, n);
      if (err.code === 'auth') { s.reading = null; s.updatedAt = null; s.status = 'signed_out'; }
      else { this.expire(s, err.code); s.status = s.reading ? 'stale' : 'unavailable'; }
      s.error = err.message;
      s.errorCode=err.code;
      s.nextPollAt = this.now() + Math.max(err.retryAfterMs,this.minimum.get(id)??0, Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** Math.min(n - 1, 5)));
      if (err.code === 'rate_limit') this.rateLimitUntil.set(id, s.nextPollAt);
    } finally { s.refreshing = false; this.changed(); }
  }
  // Read once more shortly after a limit resets, so the old number does not linger.
  private planResetPoll(id: ProviderId, reading: Reading) {
    const now = this.now(), s = this.states[id];
    const resets = reading.windows.map(w => Date.parse(w.resetsAt ?? '')).filter(at => at > now);
    if (!resets.length) return;
    const at = Math.max(Math.min(...resets) + RESET_DELAY_MS, now + RESET_FLOOR_MS);
    if (at < s.nextPollAt) { s.nextPollAt = at; this.resetPoll.set(id, at); }
  }
  // An old reading says nothing about a window that has reset since.
  private expire(s: ProviderState, code: ProviderError['code']) {
    if (!s.reading) return;
    const now = this.now(), limit = code === 'rate_limit' || code === 'waiting' ? LONG_STALE_MS : STALE_MS;
    const windows = s.reading.windows.filter(w => !(Date.parse(w.resetsAt ?? '') <= now));
    if (now - Date.parse(s.updatedAt ?? '') > limit || !windows.length) { s.reading = null; s.updatedAt = null; }
    else if (windows.length < s.reading.windows.length) s.reading = { ...s.reading, windows };
  }
  // A changed login invalidates the old request without bypassing a rate limit.
  async authenticated(id: ProviderId) {
    this.identityChanged(id);
    const state=this.states[id];
    state.reading=null;state.updatedAt=null;
    if((this.rateLimitUntil.get(id)??0)<=this.now())state.status='loading';
    this.changed();
    await this.inFlight.get(id);
    this.states[id].nextPollAt = Math.max(0, this.rateLimitUntil.get(id) ?? 0); this.failures.delete(id);
    this.lastRequest.delete(id);
    return this.refresh(id);
  }
  tick(manual = false) { return Promise.all(providerIds.map(id => this.refresh(id, manual))); }
  async signedOut(id: ProviderId) {
    this.identityChanged(id);
    Object.assign(this.states[id],{reading:null,updatedAt:null,status:'signed_out',error:'請登入以讀取配額',nextPollAt:this.now()+120_000});
    this.changed();
  }
}
