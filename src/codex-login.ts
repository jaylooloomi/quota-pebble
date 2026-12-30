import { ProviderError } from './model';
import type { CodexRpc } from './rpc';
// The app-server gives the sign-in page and reports when the browser is done.
export async function codexLogin(rpc: CodexRpc, openUrl: (url: string) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let loginId: string | undefined;
  rpc.keepAlive = true;
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const previous = rpc.onNotification;
    const drop = () => { if (loginId) void rpc.call('account/login/cancel', { loginId }).catch(() => {}); };
    const timer = setTimeout(() => { drop(); finish(new ProviderError('auth', '登入逾時，請重試')); }, 300_000);
    const cancelled = () => { drop(); finish(new ProviderError('auth', '登入已取消')); };
    const finish = (error?: Error) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancelled); rpc.keepAlive = false; rpc.onNotification = previous; error ? reject(error) : resolve(); };
    signal?.addEventListener('abort', cancelled);
    rpc.onNotification = (method, params) => {
      previous(method, params);
      if (method === 'account/login/completed' && (!loginId || params.loginId === loginId)) finish(params.success ? undefined : new ProviderError('auth', '登入未完成，請重試'));
    };
    void rpc.call('account/login/start', { type: 'chatgpt' }).then(async r => {
      loginId = r.loginId;
      if (settled) { drop(); return; }
      if (typeof r.authUrl !== 'string') throw new ProviderError('auth', 'Codex 未提供登入網址');
      await openUrl(r.authUrl);
    }).catch(e => finish(e));
  });
}
