# Orca 額度讀取研究與重構建議

日期：2026-12-29　研究對象：[stablyai/orca](https://github.com/stablyai/orca) v1.4.214（commit `aa5d0a7a`）

## 1. 結論

**可以做到大致一致。建議沿用 Orca 的「讀取來源＋計算規則」，不要整套搬它的服務層。**

- **授權沒問題：** Orca 是 MIT 授權，可以複製和修改，但要保留它的版權聲明。
- **現在對不上的三個主因：**
  1. Claude 的來源不同。Orca 讀 Claude Code 的登入，Pebble 讀 claude.ai 網頁登入，兩邊可能是不同帳號。
  2. 顯示的額度不同。Orca 顯示「用最兇的那一個」，Pebble 固定顯示每週額度。
  3. Orca 預設顯示「已用」，你的 Pebble 設定為顯示「剩餘」。
- **最大風險：** Claude 的額度端點查太頻繁會被限流（429）。Pebble 以前用過同一個端點，也被限流過。

這份報告是讀原始碼得出的，**還沒有拿兩個程式的實際數字並排比對**。

## 2. Orca 怎麼讀

| 服務 | 來源 | 需要什麼 | 備援 |
|---|---|---|---|
| Claude | 官方用量端點 `api.anthropic.com/api/oauth/usage` | Claude Code 已登入 | Claude 執行中的即時資料 |
| Codex | 啟動 `codex app-server`，呼叫 `account/rateLimits/read` | Codex CLI 已登入 | `chatgpt.com/backend-api/wham/usage` |
| Antigravity | 執行 `agy usage --output-format json` | `agy` CLI 已登入 | 無 |

以上端點和指令都不是公開保證穩定的介面，日後可能改變。

### Claude

1. 讀 `~/.claude/.credentials.json` 裡的登入權杖。只讀取，不更新也不改寫。
2. 送出一次 GET，10 秒逾時。
3. 取 `five_hour`（5 小時）和 `seven_day`（每週）。數值本來就是 0～100 的已用百分比。
4. 遇到 429 就暫停：依序至少 5、15、30、60 分鐘，再加一點隨機時間，最長 24 小時。
5. 遇到 401／403 就停用這個權杖，等登入換新才再試。

在 Orca 的終端機裡使用 Claude 時，Claude Code 會主動回報用量，所以 Orca 可能比端點更即時。Pebble 無法重現 Orca 內部的這份資料。

依據：`providers/claude/claude-oauth-usage-request.ts:25,78`、`claude-usage-holds.ts:33`

### Codex

1. 啟動 `codex app-server`，關閉外掛，讀完就結束。
2. 用時間長度判斷額度種類：300 分鐘是 5 小時，10080 分鐘是每週。
3. 失敗時改用 HTTP 端點再讀一次。CLI 沒安裝或明確要求重新登入時除外。
4. 同一個權杖被拒絕三次就停止再送。

依據：`providers/codex/codex-fetcher.ts:152-250`、`codex-backend-usage-client.ts:24`

### Antigravity

1. 先確認 `agy` 已登入，沒登入就不啟動，避免跳出瀏覽器。
2. 檢查版本：1.5.22 以上用 `agy usage`；1.1.11～1.5.21 用 `agy -p /usage`；更舊的不讀。
3. 解析 JSON，分成 Gemini 和 Claude／GPT 兩組額度。摘要只看 Gemini 組。

**版本檢查不能省略：** 太舊的 `agy` 會把 `/usage` 當成一般提問，反而消耗你的額度。

依據：`providers/antigravity/antigravity-usage-command.ts:9-51`

### 共用規則

| 規則 | Orca | Pebble 現況 |
|---|---|---|
| 定時更新 | 15 分鐘，視窗在前景才更新 | Codex、Antigravity 2 分鐘；Claude 15 分鐘 |
| 切回視窗 | 超過 5 分鐘就重讀 | 無 |
| 手動更新 | 立即重讀（429 暫停中除外） | Claude 仍要等滿 15 分鐘 |
| 額度重置後 | 立刻顯示已用 0%，15 秒後補讀（距上次讀取至少 5 分鐘） | 顯示舊數字到下次更新 |
| 讀取失敗 | 舊數字保留 30 分鐘；被限流等情況 24 小時 | 舊數字保留 24 小時 |
| 顏色 | 已用 80% 黃、90% 紅 | 已用 80% 黃、95% 紅 |

## 3. 為什麼兩邊數字會不同

依影響大小排序：

1. **Claude 帳號可能不同。** 兩邊用的是各自獨立的登入。
2. **選的額度不同。** 例如 5 小時已用 72%、每週已用 30%：Orca 顯示 72%，Pebble 顯示每週的 30%（剩餘 70%）。
3. **Antigravity 選的組不同。** Orca 優先看 Gemini；Pebble 會選所有每週額度中用最多的，可能選到 Claude／GPT 組。
4. **讀取時間不同。** Orca 在背景時不會定時更新，數字可能比 Pebble 舊。
5. **進位不同。** Orca 先把「已用」四捨五入再換算剩餘，兩邊偶爾差 1%。

所以就算重構完成，兩個程式在不同時間讀取時仍可能短暫不同。合理的目標是：**同一帳號、兩邊都剛更新時，數字相同。**

## 4. 哪些可以沿用

**直接複製（不依賴 Orca 其他部分，或只需小改）**

| Orca 檔案 | 用途 |
|---|---|
| `usage-percentage-display.ts`（49 行） | 進位、已用／剩餘、顏色門檻 |
| `usage-after-reset.ts`（56 行） | 重置後顯示 0% |
| `codex-rate-limit-window-classification.ts`（89 行） | 判斷 Codex 額度種類 |
| `claude-usage-window.ts`（103 行） | Claude 百分比與重置時間 |
| `antigravity-usage-buckets.ts`（38 行） | Antigravity 選組規則 |

**改寫後使用**

- `antigravity-usage-response.ts`：解析 `agy` 的輸出。
- `claude-usage-holds.ts`：429 暫停規則。要加上寫入磁碟，因為 Orca 重開後會忘記。
- `codex-backend-usage-client.ts`：Codex 的 HTTP 備援。改用 Pebble 自己的名稱，不冒用 Orca 的識別。
- `usage-headline-sections.ts`：挑選「用最兇的額度」。
- `service-result-policy.ts`：舊數字保留多久。

**不要搬**

- Orca 的排程與服務層：為 14 種服務、手機和遠端設計，對 Pebble 太重。
- 帳號切換：會改寫你的登入檔。
- WSL 支援：目前沒有需要，以後再評估。

## 5. 建議的重構方式

每個服務一個讀取器，全部輸出同一種格式，再由共用規則決定顯示哪個數字：

```
Claude 讀取器 ─┐
Codex 讀取器 ──┼→ 統一格式 → 共用規則（選額度、進位、重置、過期）→ 小劉海／面板
Antigravity ──┘
```

| 階段 | 內容 | 完成標準 |
|---|---|---|
| 1. 共用規則 | 選額度、進位、重置歸零、顏色、舊數字期限 | 相同輸入，結果與 Orca 規則相同 |
| 2. Codex | 保留現有讀法，加上 HTTP 備援與正確的錯誤分類 | CLI 讀取失敗時仍有數字 |
| 3. Antigravity | 改以 `agy usage` 為主，現有本機讀法當備援 | 關閉 Antigravity 仍讀得到 |
| 4. Claude | 改以 Claude Code 登入為主，網頁登入改為手動選項 | 不開 Chrome 也讀得到，429 不會重複觸發 |
| 5. 並排驗證 | 同一時間比對 Orca 與 Pebble | 同帳號、剛更新時數字相同 |

每個階段各開一個 PR，出問題時可以單獨退回。Claude 風險最高，所以放在最後。

保留 Pebble 現有的優點：90 天歷史紀錄、429 暫停寫入磁碟、Codex 的額外模型額度（只放在詳細面板）。

## 6. 風險與注意事項

1. **Claude 限流。** Orca 和 Pebble 會用同一個登入查同一個端點，可能共用查詢次數上限。建議維持 15 分鐘，並完整沿用 429 規則。
2. **Pebble 走過這條路。** 2026-11-01 曾從這個端點改用狀態列資料、同日又改回，2026-11-06 改為網頁登入。`docs/verification.md` 記錄當時遇到 429，要求等待 3600 秒。提交紀錄沒有寫明更換原因。
3. **過期的權杖不要送出。** Pebble 的註解指出，過期權杖可能得到 429 而不是 401。Orca 會直接送出，這一點建議保留 Pebble 的做法，並顯示「等 Claude 下次執行時更新」。
4. **不同帳號不能混用。** Claude 的兩種登入不可自動互相備援，否則畫面會悄悄換成別的帳號。
5. **`agy` 可能留下背景程式。** Orca 用自己的 Windows 元件清理，Pebble 需要另外處理。

## 7. 研究中發現的 Pebble 問題

- **Antigravity 分組額度可能讀不到（待確認）。** 診斷腳本讀 `remaining.remainingFraction`，正式程式讀 `remainingFraction`，兩者不一致。若前者才對，Claude／GPT 組永遠不會出現。
- **關閉 Antigravity 會顯示成「未登入」**，並清掉原本的數字。
- **Codex 登入過期可能顯示成連線問題**，使用者看不出要重新登入。
- **429 等待時間沒有上限。** 伺服器若回傳錯誤的超大數值，可能會停止更新很久。

## 8. 還沒確認的事

- Orca 和 Pebble 目前的 Claude 是否為同一帳號。
- claude.ai 網頁和官方端點的數字是否完全相同。
- `agy` 與 Antigravity 桌面版的數字是否相同。
- 你安裝的 Orca 是否和研究版本相同。執行檔標示為 1.4.0.0，無法直接對應。

已確認這台電腦有 `agy`，Claude Code 與 Codex 的登入檔也都存在。研究過程沒有開啟這些檔案，也沒有呼叫任何額度端點。

## 研究方式

四個部分（Claude、Codex、Antigravity、共用規則）各由一個代理讀原始碼，再由另一個代理逐項查證。查證結果是 84 項正確、47 項需要補充、3 項錯誤、2 項無法從原始碼判斷。本報告已採用更正後的內容，最關鍵的端點、指令、選額度與進位規則另外核對過原始碼。

第 2 節「依據」的路徑省略了共同開頭 `src/main/rate-limits/`。第 4 節的共用檔案多在 `src/shared/agent-usage/`，`usage-headline-sections.ts` 在 `src/renderer/src/components/status-bar/usage/`。
