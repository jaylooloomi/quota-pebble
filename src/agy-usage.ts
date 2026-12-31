import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { cliEnvironment } from './cli';
import { ProviderError, Reading } from './model';
// Asks the official `agy` command for quotas, with the login it already has. The command,
// version gate, safety stop and error meanings follow Orca (MIT); see THIRD_PARTY_NOTICES.md.
const exec = promisify(execFile);
const MIN_VERSION = [1, 5, 22]; // Older versions answer usage as a prompt, which would spend quota.
const MAX_OUTPUT = 512 * 1024;
export type AgyCommand = { file: string; args: string[]; env: NodeJS.ProcessEnv; cwd?: string };
type Result = { code: number | null; stdout: string; stderr: string };

export function findAgy(): AgyCommand | null {
  const env = cliEnvironment(), name = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const known = process.platform === 'win32' ? [path.join(process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local'), 'agy', 'bin')] : [];
  const file = [...known, ...(env.PATH || '').split(path.delimiter).filter(Boolean)].map(dir => path.join(dir, name)).find(existsSync);
  return file ? { file, args: [], env } : null;
}
// agy keeps two logins and uses the one this marker selects. The "unified" one is shared with
// the Antigravity app.
export const agySharesLogin = () => existsSync(path.join(homedir(), '.gemini', 'antigravity-unified-session'));
// Without a login agy opens a browser, so it only starts when one is stored. This looks for
// the entry's name and never reads its content.
export async function agySignedIn(): Promise<boolean> {
  const account = agySharesLogin() ? 'antigravity-unified' : 'antigravity';
  const file = account === 'antigravity' ? 'antigravity-oauth-token' : 'antigravity-oauth-token-unified';
  if (existsSync(path.join(homedir(), '.gemini', 'antigravity-cli', file))) return true;
  try {
    if (process.platform === 'win32') {
      const { stdout } = await exec(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmdkey.exe'), ['/list'], { windowsHide: true, timeout: 5000 });
      return new RegExp(`target=gemini:${account}\\s`, 'i').test(stdout + '\n');
    }
    if (process.platform === 'darwin') {
      await exec('/usr/bin/security', ['find-generic-password', '-s', 'gemini', '-a', account], { timeout: 5000 });
      return true;
    }
  } catch { /* No entry. */ }
  return false;
}
const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
// Hold the process handle across the final identity check and termination.
async function endChildren(pid: number, from: number, to: number) {
  if (process.platform !== 'win32') { try { process.kill(-pid, 'SIGKILL'); } catch { /* Nothing left. */ } return; }
  const script = `
    Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid}" | ForEach-Object {
      $created = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()
      if ($created -ge ${from} -and $created -le ${to} -and $_.ExecutablePath) {
        $proc = Get-Process -Id $_.ProcessId -ErrorAction Stop
        try {
          $null = $proc.Handle
          if ($proc.Path -eq $_.ExecutablePath -and ([DateTimeOffset]$proc.StartTime).ToUnixTimeMilliseconds() -eq $created) { $proc.Kill() }
        } finally { $proc.Dispose() }
      }
    }`;
  await exec(powershell(), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000 }).catch(()=>{});
}
function run(command: AgyCommand, args: string[], timeout: number, cleanUp = true): Promise<Result> {
  return new Promise((resolve, reject) => {
    const started = Date.now(), windows = process.platform === 'win32';
    const child = spawn(command.file, [...command.args, ...args], { cwd: command.cwd ?? homedir(), windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...command.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true' } });
    let stdout = '', stderr = '', failed = false, done = false;
    const pid = child.pid;
    const stop = () => {
      if (done || failed) return;
      failed = true;
      try { if (windows) child.kill(); else if (pid) process.kill(-pid, 'SIGKILL'); } catch { /* Timeout must settle independently. */ }
      void finish(null);
    };
    const timer = setTimeout(stop, timeout);
    child.stdout.setEncoding('utf8').on('data', text => { stdout += text; if (stdout.length > MAX_OUTPUT) stop(); });
    child.stderr.setEncoding('utf8').on('data', text => { stderr = (stderr + text).slice(-MAX_OUTPUT); });
    const finish = async (code: number | null) => {
      if (done) return;
      done = true; clearTimeout(timer);
      const ended = Date.now();
      if (pid && failed && windows) void endChildren(pid, started, ended);
      else if (pid && cleanUp && !failed) await endChildren(pid, started, ended);
      child.stdout.destroy(); child.stderr.destroy();
      failed ? reject(new ProviderError('network', 'Antigravity 指令沒有回應，稍後會自動重試')) : resolve({ code, stdout, stderr });
    };
    child.on('error', () => { if (!done) { done = true; clearTimeout(timer); reject(new ProviderError('network', '無法啟動 Antigravity 指令，稍後會自動重試')); } });
    // A leftover child may keep the output open, so "close" might never come. Its last output
    // arrives with or shortly after "exit".
    child.on('close', code => void finish(code));
    child.on('exit', code => setTimeout(() => void finish(code), 500));
  });
}
const signedOut = ['not logged into antigravity', 'not logged in', 'not signed in', 'not authenticated', 'not-authenticated', 'unauthenticated', 'run agy login', 'please sign in', 'please log in', 'sign in to antigravity', 'no credentials', 'authentication required'];
function failure(output: string): ProviderError {
  const text = output.toLowerCase(), auth = () => new ProviderError('auth', '請先登入 Antigravity，以讀取配額');
  for (const [, json] of output.matchAll(/AGY_ERROR:\s*(\{.*\})/g)) {
    let error: any; try { error = JSON.parse(json!); } catch { continue; }
    const status = String(error?.status ?? ''), code = Number(error?.error_code);
    if (status === 'UNAUTHENTICATED' || code === 401) return auth();
    if (status === 'RESOURCE_EXHAUSTED' || code === 429) return new ProviderError('rate_limit', '服務暫時限制查詢頻率，等待後將自動重試', 15 * 60_000);
    if (status === 'PERMISSION_DENIED' || code === 403) return new ProviderError('schema', '此帳號沒有 Antigravity 配額');
    if (code >= 500) return new ProviderError('network', 'Antigravity 服務暫時不可用，稍後會自動重試');
  }
  // agy also says this when a silent sign-in merely failed, so it proves nothing.
  if (!text.includes('please sign in to view account usage') && signedOut.some(phrase => text.includes(phrase))) return auth();
  if (text.includes('no quota summary is available for this account')) return new ProviderError('schema', '此帳號沒有 Antigravity 配額');
  return new ProviderError('network', 'Antigravity 暫時沒有提供配額，稍後會自動重試');
}
function envelope(stdout: string): any {
  for (const line of stdout.split(/\r?\n/).reverse()) {
    if (!line.trimStart().startsWith('{')) continue;
    try { const value = JSON.parse(line); if (value && typeof value === 'object' && ('status' in value || 'command' in value || 'num_turns' in value)) return value; } catch { /* Log noise. */ }
  }
  try { return JSON.parse(stdout.slice(stdout.indexOf('{'))); } catch { return null; }
}
export async function checkAgyVersion(command: AgyCommand, timeout = 5000) {
  const version = await run(command, ['--version'], timeout, false);
  const found = version.stdout.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  if (version.code !== 0 || !found) throw new ProviderError('network', '無法確認 Antigravity 指令版本，稍後會自動重試');
  const difference = found.map((n, i) => n - MIN_VERSION[i]!).find(n => n) ?? 0;
  if (difference < 0) throw new ProviderError('missing_cli', 'Antigravity 指令版本太舊，請更新 agy');
  return found;
}
/** The same for every login to one Google account. Only this fingerprint is kept, not the address. */
export const googleAccountKey = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
const STATUS_VERSION = [1, 6, 4]; // The oldest version seen to answer this instead of starting a sign-in.
async function signedInAccount(command: AgyCommand, version: number[], timeout: number): Promise<string | undefined> {
  if ((version.map((n, i) => n - STATUS_VERSION[i]!).find(n => n) ?? 0) < 0) return undefined;
  const status = await run(command, ['login', '--status'], timeout, false).catch(() => null);
  const email = status?.code === 0 && status.stdout.match(/^Signed in as (\S+@\S+)/m)?.[1];
  return email ? googleAccountKey(email) : undefined;
}
export class AgyUsage {
  private stopped = false;
  private limitedUntil = 0;
  sharedLogin = agySharesLogin;
  constructor(private find: () => AgyCommand | null = findAgy, private timeout = 30_000, private signedIn: () => Promise<boolean> = async () => true) {}
  // null: agy cannot be asked here, so another source may answer.
  async read(parse: (data: any) => Reading): Promise<Reading | null> {
    const command = this.find();
    if (!command || this.stopped || !await this.signedIn()) return null;
    const wait = this.limitedUntil - Date.now();
    if (wait > 0) throw new ProviderError('rate_limit', '服務暫時限制查詢頻率，等待後將自動重試', wait);
    const version = await checkAgyVersion(command, Math.min(5000, this.timeout));
    // Asked before and after, so that a switch in between never gives one account the other's quota.
    const account = () => signedInAccount(command, version, Math.min(5000, this.timeout)), before = await account();
    const result = await run(command, ['usage', '--output-format', 'json'], this.timeout), answer = envelope(result.stdout);
    // The question must never reach a model. If it did, never ask again in this session.
    if (answer?.num_turns > 0 || answer?.conversation_id || answer?.denied_actions?.length) { this.stopped = true; return null; }
    if (result.code !== 0 || answer?.status !== 'SUCCESS' || answer.command?.name !== 'usage') {
      const error = failure(result.stdout + '\n' + result.stderr);
      if (error.code === 'rate_limit') this.limitedUntil = Date.now() + error.retryAfterMs;
      throw error;
    }
    const groups = answer.command.data?.groups;
    const reading = parse({ groups: Array.isArray(groups) ? groups.map((group: any) => ({ displayName: group?.name, buckets: Array.isArray(group?.buckets) ? group.buckets.map((b: any) => ({
      bucketId: b?.id, displayName: b?.name, window: b?.window, remainingFraction: b?.remaining_fraction, resetTime: b?.reset_time, disabled: b?.disabled })) : [] })) : [] });
    return before && before === await account() ? { ...reading, accountKey: before } : reading;
  }
}
