<h1 align="center">Quota Pebble <img src="src/ui/icons/quota-pebble.png" width="36" height="36" alt="Lavender-spotted hatching egg logo"></h1>
<p align="center"><b>AI 額度，一眼掌握。</b><br>用頂部劉海或桌面小島查看 Claude、Codex 和 Antigravity 的剩餘額度、重置時間與任務進度。</p>
<!-- project-badges -->
<p align="center">
  <a href="LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://github.com/jaylooloomi/quota-pebble/releases/tag/v1.37.1"><img alt="version: 1.37.1" src="https://img.shields.io/badge/version-1.37.1-informational"></a>
  <a href="#三步開始"><img alt="platform: Windows | macOS" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey"></a>
  <a href="#從原始碼執行"><img alt="TypeScript: Electron" src="https://img.shields.io/badge/TypeScript-Electron-3178C6"></a>
  <a href="https://docs.anthropic.com/en/docs/claude-code/overview"><img alt="Claude Code: supported" src="https://img.shields.io/badge/Claude%20Code-supported-D97757"></a>
  <a href="https://developers.openai.com/codex/cli"><img alt="Codex: supported" src="https://img.shields.io/badge/Codex-supported-black"></a>
  <a href="https://antigravity.google/"><img alt="Antigravity: supported" src="https://img.shields.io/badge/Antigravity-supported-4285F4"></a>
  <a href="test"><img alt="tests: 458 passing" src="https://img.shields.io/badge/tests-458%20passing-brightgreen"></a>
  <a href="README.md"><img alt="lang: English" src="https://img.shields.io/badge/lang-English-green"></a>
</p>
<!-- /project-badges -->

<p align="center"><img src="docs/readme-notch/hero-banner-zh-TW.webp" alt="Quota Pebble 頂部劉海顯示時間與 Claude、Codex、Antigravity 額度（示範資料）" width="100%"></p>

<p align="center"><a href="https://jaylooloomi.github.io/quota-pebble/?lang=zh-TW">產品首頁</a> · <a href="https://jaylooloomi.github.io/quota-pebble/?lang=zh-TW#preview">互動預覽</a> · <a href="https://github.com/jaylooloomi/quota-pebble/releases/download/v1.37.1/Quota.Pebble.1.37.1.Windows.x64.exe">下載 Windows x64 · v1.37.1</a></p>

<p align="center"><img src="docs/readme-notch/hero-zh-TW.jpg" alt="螢幕頂部的小劉海顯示時間與 Claude、Codex、Antigravity 額度，下方是展開後的六組帳號" width="100%"><br><sub>Windows 實際截圖 · 展示資料 · 背景為插圖</sub></p>

## 能做什麼

- **查看配額**。在桌面小島查看 Claude、Codex、Antigravity／Gemini Code Assist 的剩餘量、已用量、重置時間與可取得的模型細分。三種服務都能新增多組帳號，額度同時顯示。
- **安排用量**。配速可調整保留比例，預設為總配額的 10%。使用趨勢支援近 8 小時、1 天、7 天、30 天，可切換相對變化與絕對比例。紀錄在本機保存，最多 90 天／50 MiB。[趨勢計算方式](https://github.com/jaylooloomi/quota-pebble/blob/v1.32.3/docs/relative-usage-trends.md)
- **追蹤任務**。在「任務」分頁查看本機與已授權遠端裝置的狀態和來源，支援的完成及閒置事件會顯示提醒。
- **調整桌面小島**。可排序、隱藏服務、貼齊螢幕邊緣、保持最上層及選擇桌面寵物。支援繁中、英文、日文和韓文。按 `Ctrl／Command + Alt + Q` 顯示或隱藏。

### Windows 頂部劉海

在 Windows 開啟 **設定 → 頂部劉海**。劉海平常會隱藏，只在螢幕頂部中央留一條亮線；將游標停在那裡就會顯示時間與各服務的剩餘額度。停留可查看帳號名稱和額度，同一服務的多組帳號會與收合小島同步輪播。點一下先看額度總覽，趨勢與配速、帳號、任務、訊息、天氣和設定都在裡面。按右側的收合按鈕，或將游標移開，就會收回。新訊息會在劉海下方掛出氣泡 8 秒，點一下開啟原文。有多個螢幕時，可在 **劉海顯示在** 選擇要放在哪個螢幕。預設仍是浮動小島。

天氣查詢會將所選城市的座標傳送至 Open-Meteo，搜尋城市或切換語言時會傳送地名或地點編號。程式不會自動讀取裝置位置。

<p align="center"><img src="docs/readme-notch/weather-zh-TW.png" width="650" alt="頂部劉海天氣頁 · 示範資料"></p>

### 多組帳號

Claude、Codex 和 Antigravity 都能新增多組帳號，合計最多 20 組，額度同時顯示，不必切換。Antigravity 會分兩行顯示 Gemini 與 Claude／GPT 的額度；Claude 會在同一列顯示 Fable 等單一模型的每週額度。若兩組登入其實是同一個帳號，額度頁只顯示一次，並在帳號頁標示「重複帳號」，方便切換或移除。

<p align="center"><img src="docs/readme-notch/add-account-zh-TW.png" width="650" alt="新增帳號時選擇 Claude、Codex 或 Antigravity"></p>

1. 到「帳號」按 **新增帳號**，選擇服務並取名。
2. 在瀏覽器登入。Codex 會自動完成；Antigravity 需將網頁上的授權碼貼回 Pebble。
3. 額度會出現在「額度」頁，可重新命名、重新登入或移除，不影響其他帳號；頂部劉海的這些操作在「⋯」裡。

每組新增的 Codex 與 Antigravity 登入由官方 `codex`、`agy` 指令存放在 Pebble 資料夾內各自獨立的子資料夾，不會讀取或更改你原本的登入。登入檔未另外加密，請勿分享該資料夾。Antigravity 需要 `agy` 1.5.22 以上。

## 三步開始

1. 下載並執行[v1.37.1 Windows x64 免安裝 EXE](https://github.com/jaylooloomi/quota-pebble/releases/download/v1.37.1/Quota.Pebble.1.37.1.Windows.x64.exe)。macOS 可從 [v1.16.10 發布頁](https://github.com/jaylooloomi/quota-pebble/releases/tag/v1.16.10)下載 Apple 晶片或 Intel 對應的 ZIP。
2. 在「帳號」連接需要的服務。主卡可沿用經核對的 Claude Code 登入。新增的 Claude 帳號由 Claude Code 登入，各自存在獨立資料夾，因此需先安裝 Claude Code。Pebble 只讀取這份登入。登入過期時按「更新登入」，Claude Code 會用該帳號送出一句 Hello 並更新登入。主卡的網頁備援則用 Google Chrome 專用視窗登入，完成後會自動關閉。若視窗仍開著，手動關閉即可接續同步。
3. 到「配額」查看用量和重置時間，切到「配速」規劃用量，或到「任務」看執行狀態。

## 資料來源

| 服務 | 配額／使用量 | 任務狀態 |
| --- | --- | --- |
| Claude | 先核對 Claude Code 帳號與組織，再查詢配額。同帳號的網頁登入可供備援，新增的帳號各用自己的 Claude Code 登入。先前以 Chrome 加入的帳號可繼續使用，直到改用獨立登入。 | Claude Code 本機任務登錄與已授權的 Remote Control 工作階段。 |
| Codex | 官方 app-server 的配額 RPC，使用 ChatGPT 訂閱登入。連線失敗時可改查 ChatGPT 用量端點。請安裝並登入 [Codex CLI](https://developers.openai.com/codex/cli)。 | 本機事件紀錄與官方中繼的任務 RPC。 |
| Antigravity／Gemini | 已登入的 agy 1.5.22 以上版本可在應用程式關閉時讀取額度。本機服務備援需要開啟並登入應用程式。也可選擇企業 Gemini Code Assist 來源。 | Antigravity 本機任務 RPC 與 Google 官方 Remote Control 中繼。 |

畫面數字代表配額比例。Claude 和 Antigravity 通常每 15 分鐘更新，Codex 主帳號與 Gemini Code Assist 約每兩分鐘更新，新增的 Codex 帳號約每五分鐘更新。手動更新和登入變化仍遵守限流，HTTP 429 的重試時間會跨重啟保留。

### 遠端任務

遠端任務監控已在 Windows 驗證。來源電腦須保持連線，並完成各服務的遠端授權。本機推定狀態會有標記，過期或無法確認的狀態顯示「未知」。Claude 遠端監控涵蓋 Code 工作階段。

[本機監控範圍](docs/design/task-monitor/LOCAL-SESSIONS.zh-TW.md) · [Claude Remote Control](docs/claude-remote-tasks.md) · [Codex 遠端中繼](docs/windows-remote-controller-research.md) · [Antigravity 遠端中繼](docs/antigravity-remote-research.md)

<details>
<summary>更多功能截圖</summary>

Windows 截圖使用展示資料。

| 配額 | 配速 |
| --- | --- |
| <img src="docs/readme-notch/quota-zh-TW.png" width="400" alt="配額畫面"> | <img src="docs/readme-notch/pacing-zh-TW.png" width="400" alt="配速畫面"> |

[帳號管理](docs/readme-notch/accounts-zh-TW.png) · [遠端任務示意](docs/remote/remote-overview-zh-TW.svg) · [圖片來源](docs/readme-notch/PROVENANCE.md)

</details>

## 從原始碼執行

建議使用 Node.js 24。Claude 真實登入和配額同步已在 Windows 驗證。macOS 打包及展示模式檢查透過 CI 執行。

```sh
npm ci
npm start
npm test
npm run test:coverage
```

[GitHub Actions](https://github.com/jaylooloomi/quota-pebble/actions/workflows/build.yml)

## 授權與作者

作者 Arthur Wang（[@jaylooloomi](https://github.com/jaylooloomi)）。歡迎透過 [Issues](https://github.com/jaylooloomi/quota-pebble/issues) 或 Pull Request 分享回饋與貢獻。

本專案採用 [MIT 授權](LICENSE)：可自由使用、修改、商用，只要附上作者與來源連結即可。MIT 只適用本專案自有的程式碼，第三方元件照原授權保留。[第三方聲明](THIRD_PARTY_NOTICES.md)

相關主題 · [claude-code](https://github.com/topics/claude-code) · [codex](https://github.com/topics/codex) · [antigravity](https://github.com/topics/antigravity) · [quota-monitor](https://github.com/topics/quota-monitor) · [desktop-widget](https://github.com/topics/desktop-widget) · [dynamic-island](https://github.com/topics/dynamic-island)
