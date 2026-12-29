import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { jsonRequest } from './http';
import { parseClaude, ProviderError, Reading } from './model';
// Reads the quota with the login Claude Code already has. As in Orca (MIT, see
// THIRD_PARTY_NOTICES.md) the login is only read: Claude Code alone renews it.
const exec = promisify(execFile);
const HOLDS = [5, 15, 30, 60].map(minutes => minutes * 60_000);
const sha = (value: string) => createHash('sha256').update(value).digest('hex');
/** `identity` is the fingerprint of account and organization, the same for every login route. */
export type ClaudeAccount = { org: string; identity?: string };
type Places = { directory: () => string; config: () => string; keychain?: boolean };
export function claudeCodePlaces(configDir?: string): Places {
  const custom = () => configDir || process.env.CLAUDE_CONFIG_DIR;
  return { directory: () => custom() || path.join(homedir(), '.claude'), config: () => path.join(custom() || homedir(), '.claude.json'), keychain: !configDir && process.platform === 'darwin' };
}
export class ClaudeCodeUsage {
  private rejected?: string;
  private strikes = 0;
  constructor(private places: Places = claudeCodePlaces(), private fetcher: typeof fetch = fetch, private now = Date.now, private random = Math.random) {}
  async account(): Promise<ClaudeAccount | null> {
    try {
      const { accountUuid, organizationUuid } = JSON.parse(await readFile(this.places.config(), 'utf8')).oauthAccount;
      return typeof accountUuid === 'string' && typeof organizationUuid === 'string' ? { org: organizationUuid, identity: sha(`${accountUuid}:${organizationUuid}`) } : null;
    } catch { return null; }
  }
  private async login(): Promise<any> {
    try { const login = JSON.parse(await readFile(path.join(this.places.directory(), '.credentials.json'), 'utf8')).claudeAiOauth; if (login?.accessToken) return login; } catch { /* Keychain below. */ }
    if (!this.places.keychain) return null;
    try {
      const { stdout } = await exec('/usr/bin/security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w'], { timeout: 10_000, maxBuffer: 128 * 1024 });
      const text = stdout.trim();
      return JSON.parse(text.startsWith('{') ? text : Buffer.from(text.replace(/^0x/, ''), 'hex').toString('utf8')).claudeAiOauth;
    } catch { return null; }
  }
  async read(): Promise<Reading> {
    const login = await this.login(), account = await this.account();
    if (typeof login?.accessToken !== 'string' || !login.accessToken) throw new ProviderError('auth', '請先登入 Claude Code，以讀取訂閱配額');
    // The endpoint can answer an expired login with 429, so do not ask with one.
    if (Number.isFinite(login.expiresAt) && login.expiresAt <= this.now()) throw new ProviderError('waiting', 'Claude Code 登入已過期，下次使用 Claude Code 時會自動更新');
    const token = sha(login.accessToken);
    if (this.rejected === token) throw new ProviderError('auth', '授權過期或沒有用量權限，請重新登入');
    let data: any;
    try {
      data = await jsonRequest('https://api.anthropic.com/api/oauth/usage', {
        Authorization: `Bearer ${login.accessToken}`, Accept: 'application/json', 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'quota-island/0.1.0'
      }, this.fetcher);
    } catch (e) {
      if (e instanceof ProviderError && e.code === 'auth') this.rejected = token;
      if (e instanceof ProviderError && e.code === 'rate_limit') {
        const hold = Math.max(e.retryAfterMs, HOLDS[Math.min(this.strikes++, HOLDS.length - 1)]!);
        throw new ProviderError('rate_limit', e.message, hold + Math.floor(this.random() * Math.min(hold * .2, 120_000)));
      }
      throw e;
    }
    this.strikes = Math.max(0, this.strikes - 1);
    if ((await this.account())?.identity !== account?.identity) throw new ProviderError('network', 'Claude 帳號剛切換，稍後會自動重試');
    // One `source` for both login routes keeps the trend in one line; `via` is what people see.
    return { ...parseClaude(data, typeof login.subscriptionType === 'string' ? login.subscriptionType : null), source: CLAUDE_SOURCE, via: 'Claude Code 登入 · 官方用量端點', identityKey: account?.identity ?? token };
  }
}
export const CLAUDE_SOURCE = 'Claude 網頁 · 非公開配額端點';
