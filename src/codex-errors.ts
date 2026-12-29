import { ProviderError } from './model';
// Which failures need a sign-in, a wait or a retry. The patterns are adapted from
// Orca (MIT); see THIRD_PARTY_NOTICES.md. The raw text is never shown or stored,
// because it can contain account details.
const UPSTREAM_STATUS = /failed to fetch codex rate limits: GET \S+ failed: (\d{3})\b/i;
const API_KEY = /chatgpt authentication required/i;
const SIGN_IN = [
  /access token could not be refreshed/i,
  /authentication session could not be refreshed/i,
  /refresh token (?:has expired|was already used|was revoked)/i,
  /you have since logged out or signed in to another account/i,
  /please (?:log out and )?sign in again/i,
  /please reauthenticate/i,
  /not logged in/i,
  /sign in with chatgpt/i,
  /token data is not available/i,
  /auth (?:is missing|tokens are missing|does not expose)/i,
  /\btoken_(?:revoked|expired|invalidated)\b/i,
  /invalidated oauth token/i,
];
const RATE_LIMIT_WAIT = 5 * 60_000; // The app-server does not pass on the server's own wait time.
export const apiKeyError = () => new ProviderError('auth', '請使用 ChatGPT 帳號登入 Codex；API Key 無訂閱配額');
export const signInError = () => new ProviderError('auth', 'Codex 登入已失效，請重新登入');
export function codexRpcError(raw: unknown): ProviderError {
  const message = typeof raw === 'string' ? raw : '';
  const status = Number(UPSTREAM_STATUS.exec(message)?.[1]);
  if (API_KEY.test(message)) return apiKeyError();
  if (status === 401 || SIGN_IN.some(pattern => pattern.test(message))) return signInError();
  if (status === 429) return new ProviderError('rate_limit', '服務暫時限制查詢頻率，等待後將自動重試', RATE_LIMIT_WAIT);
  if (status) return new ProviderError('network', `用量服務暫時不可用（HTTP ${status}）`);
  return new ProviderError('network', 'Codex 介面拒絕請求；請確認 CLI 版本與登入狀態');
}
