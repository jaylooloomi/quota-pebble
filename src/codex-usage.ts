import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { apiKeyError, signInError } from './codex-errors';
import { retryDelay } from './http';
import { parseCodex, ProviderError, Reading } from './model';
// The app-server stays the main source. When it cannot connect, ask the address it
// uses itself, with the same login. The order and limits follow Orca (MIT); see
// THIRD_PARTY_NOTICES.md.
const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';
const TIMEOUT_MS = 10_000, MAX_REJECTIONS = 3, MAX_FILE = 262_144;
type Token = { access: string; account: string | null; email: string | null; key: string };
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
function claims(jwt: unknown): any {
  try { return JSON.parse(Buffer.from(String(jwt).split('.')[1]!, 'base64url').toString('utf8')) ?? {}; } catch { return {}; }
}
async function readSmall(file: string): Promise<string | null> {
  try {
    if ((await stat(file)).size > MAX_FILE) throw new Error('Too large');
    return await readFile(file, 'utf8');
  } catch (error: any) { if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null; throw error; }
}
export class CodexUsage {
  private rejected = { key: '', count: 0 };
  private loaded?: string | null;
  constructor(private rpc: { call(method: string, params?: any): Promise<any>; close?(): void; keepAlive?: boolean }, private home: () => string, private fetcher: typeof fetch = fetch) {}
  async read(): Promise<Reading> {
    // The app-server keeps the login it started with. After a sign-in elsewhere to another
    // workspace, start it again; otherwise the old quota would carry the new account's name.
    const workspace = await this.workspace();
    if (this.loaded !== undefined && this.loaded !== workspace && !this.rpc.keepAlive) this.rpc.close?.();
    if (!this.rpc.keepAlive) this.loaded = workspace;
    try {
      const { account } = await this.rpc.call('account/read', { refreshToken: false }) ?? {};
      if (account?.type !== 'chatgpt') throw apiKeyError();
      const data = await this.rpc.call('account/rateLimits/read');
      return { ...parseCodex(data, account.planType ?? null), identityKey: sha(String(account.id ?? account.email ?? 'codex-local')), ...await this.accountKey(account.email, this.loaded) };
    } catch (error) {
      if (!(error instanceof ProviderError) || error.code !== 'network') throw error;
      const reading = await this.direct();
      if (!reading) throw error;
      return {...reading,via:'ChatGPT · Codex usage API'};
    }
  }
  // One person can have a personal and a team quota under one address, so the workspace counts too.
  // `used` is the workspace the quota was asked for; no key when it changed meanwhile.
  private async accountKey(email: unknown, used?: string | null): Promise<{ accountKey?: string }> {
    return typeof email === 'string' && email && used && used === await this.workspace() ? { accountKey: sha(JSON.stringify([email.trim().toLowerCase(), used])) } : {};
  }
  private async workspace(): Promise<string | null> {
    try {
      const id = JSON.parse(await readSmall(path.join(this.home(), 'auth.json')) ?? '{}').tokens?.account_id;
      return typeof id === 'string' && id ? id : null;
    } catch { return null; }
  }
  private async direct(): Promise<Reading | null> {
    const token = await this.token().catch(() => null);
    if (!token) return null;
    if (this.rejected.key !== token.key) this.rejected = { key: token.key, count: 0 };
    if (this.rejected.count >= MAX_REJECTIONS) throw signInError();
    let response: Response, data: any;
    try {
      response = await this.fetcher(USAGE_URL, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), headers: {
        Authorization: `Bearer ${token.access}`, Accept: 'application/json', 'User-Agent': 'Quota-Pebble', originator: 'quota_pebble',
        ...(token.account ? { 'ChatGPT-Account-Id': token.account } : {}),
      } });
      if (response.ok) data = await response.json(); else await response.body?.cancel();
    } catch { return null; }
    if (response.status === 429) throw new ProviderError('rate_limit', '服務暫時限制查詢頻率，等待後將自動重試', retryDelay(response.headers.get('retry-after')));
    if (response.status === 401 && ++this.rejected.count >= MAX_REJECTIONS) throw signInError();
    if (!response.ok || typeof data?.plan_type !== 'string') return null;
    this.rejected.count = 0;
    const window = (raw: any) => raw && {
      usedPercent: raw.used_percent, resetsAt: raw.reset_at,
      windowDurationMins: raw.limit_window_seconds > 0 ? Math.ceil(raw.limit_window_seconds / 60) : undefined,
    };
    try {
      const reading = parseCodex({ rateLimits: { limitId: 'codex', primary: window(data.rate_limit?.primary_window), secondary: window(data.rate_limit?.secondary_window) } }, data.plan_type);
      return token.email ? { ...reading, identityKey: sha(token.email), ...await this.accountKey(token.email, token.account) } : reading;
    } catch { return null; }
  }
  // Null when there is no login file, the token has expired, or the user's settings
  // point Codex at another server, which must not be bypassed.
  private async token(): Promise<Token | null> {
    const home = this.home(), system = process.platform === 'win32' ? path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'OpenAI', 'Codex') : '/etc/codex';
    for (const file of [path.join(home, 'config.toml'), path.join(system, 'config.toml'), path.join(system, 'requirements.toml'), path.join(system, 'managed_config.toml')]) {
      const rest = (await readSmall(file) ?? '').replace(/^\s*chatgpt_base_url\s*=\s*(["'])https:\/\/chatgpt\.com\/backend-api\/?\1\s*(?:#.*)?$/gm, '');
      if (/chatgpt_base_url|^\s*["']?profile["']?\s*=/m.test(rest)) return null;
    }
    const tokens = JSON.parse(await readSmall(path.join(home, 'auth.json')) ?? '{}').tokens;
    const access = tokens?.access_token;
    if (typeof access !== 'string' || !access) return null;
    const claim = claims(access);
    if (typeof claim.exp === 'number' && claim.exp * 1000 <= Date.now()) return null;
    const email = claim['https://api.openai.com/profile']?.email ?? claims(tokens.id_token).email;
    return { access, account: typeof tokens.account_id === 'string' ? tokens.account_id : null, email: typeof email === 'string' ? email : null, key: sha(access) };
  }
}
