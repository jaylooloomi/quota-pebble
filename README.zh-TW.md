<h1 align="center">Quota Pebble <img src="src/ui/icons/quota-pebble.png" width="36" height="36" alt="Lavender-spotted hatching egg logo"></h1>
<p align="center"><b>AI 額度，一眼掌握。</b><br>用頂部劉海或桌面小島查看 Claude、Codex 和 Antigravity 的剩餘額度、重置時間與任務進度。</p>
<!-- project-badges -->
<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3b82f6?style=flat"></a>
  <a href="https://github.com/jaylooloomi/quota-pebble/releases/latest"><img alt="Latest GitHub release" src="https://img.shields.io/github/v/release/jaylooloomi/quota-pebble?style=flat&color=8b87de"></a>
  <a href="#三步開始"><img alt="Windows and macOS downloads" src="https://img.shields.io/badge/platform-Windows%20%2B%20macOS-64748b?style=flat"></a>
  <a href="#從原始碼執行"><img alt="Built with Electron and TypeScript" src="https://img.shields.io/badge/built%20with-Electron%20%2B%20TypeScript-487fa8?style=flat"></a>
  <a href="#能做什麼"><img alt="Interface languages: Traditional Chinese, English, Japanese, Korean" src="https://img.shields.io/badge/UI-%E7%B9%81%E4%B8%AD%20%2F%20EN%20%2F%20%E6%97%A5%E6%9C%AC%E8%AA%9E%20%2F%20%ED%95%9C%EA%B5%AD%EC%96%B4-637e64?style=flat"></a>
  <a href="https://github.com/jaylooloomi/quota-pebble/actions/workflows/build.yml"><img alt="View actual GitHub Actions results" src="https://img.shields.io/badge/CI-view%20runs-64748b?style=flat"></a>
</p>
<!-- /project-badges -->

<p align="center"><a href="https://jaylooloomi.github.io/quota-pebble/?lang=zh-TW">產品首頁</a> · <a href="https://jaylooloomi.github.io/quota-pebble/?lang=zh-TW#preview">互動預覽</a> · <a href="https://github.com/jaylooloomi/quota-pebble/releases/download/v1.33.0/Quota.Pebble.1.33.0.Windows.x64.exe">下載 Windows x64 · v1.33.0</a> · <a href="README.md">English</a></p>

<p align="center"><a href="#遠端任務"><img src="docs/remote/remote-badge.svg" width="202" height="38" alt="Windows 支援 Claude Code、Codex、Antigravity 遠端任務監控"></a></p>

<p align="center"><img src="docs/readme-notch/quota-zh-TW.png" alt="頂部劉海同時顯示六組 Claude、Codex 和 Antigravity 帳號的剩餘額度" width="784"><br><sub>Windows 實際截圖 · 展示資料</sub></p>

## 能做什麼

- **查看配額**。在桌面小島查看 Claude、Codex、Antigravity／Gemini Code Assist 的剩餘量、已用量、重置時間與可取得的模型細分。三種服務都能新增多組帳號，額度同時顯示。
- **安排用量**。配速可調整保留比例，預設為總配額的 10%。使用趨勢支援近 8 小時、1 天、7 天、30 天，可切換相對變化與絕對比例。紀錄在本機保存，最多 90 天／50 MiB。[趨勢計算方式](https://github.com/jaylooloomi/quota-pebble/blob/v1.32.3/docs/relative-usage-trends.md)
- **追蹤任務**。在「任務」分頁查看本機與已授權遠端裝置的狀態和來源，支援的完成及閒置事件會顯示提醒。
- **調整桌面小島**。可排序、隱藏服務、貼齊螢幕邊緣、保持最上層及選擇桌面寵物。支援繁中、英文、日文和韓文。按 `Ctrl／Command + Alt + Q` 顯示或隱藏。

### Windows 頂部劉海

在 Windows v1.33.0 開啟 **設定 → 頂部劉海**。劉海平常會隱藏，只在螢幕頂部中央留一條亮線；將游標停在那裡就會顯示時間與各服務的剩餘額度。停留可查看帳號名稱和額度，同一服務的多組帳號會與收合小島同步輪播。點一下展開，額度、趨勢與配速、帳號、任務、訊息、天氣和設定都在裡面。按右側的收合按鈕，或將游標移開，就會收回。有多個螢幕時，可在 **劉海顯示在** 選擇要放在哪個螢幕。預設仍是浮動小島。

天氣查詢會將所選城市的座標傳送至 Open-Meteo，搜尋城市或切換語言時會傳送地名或地點編號。程式不會自動讀取裝置位置。

<p align="center"><img src="docs/readme-notch/weather-zh-TW.png" width="650" alt="頂部劉海天氣頁 · 示範資料"></p>

### 多組帳號

> Codex 與 Antigravity 多帳號會隨 v1.33.0 之後的版本提供。現在可從原始碼執行。

Claude、Codex 和 Antigravity 都能新增多組帳號，合計最多 20 組，額度同時顯示，不必切換。

<p align="center"><img src="docs/readme-notch/add-account-zh-TW.png" width="650" alt="新增帳號時選擇 Claude、Codex 或 Antigravity"></p>

1. 到「帳號」按 **新增帳號**，選擇服務並取名。
2. 在瀏覽器登入。Codex 會自動完成；Antigravity 需將網頁上的授權碼貼回 Pebble。
3. 額度會出現在「額度」頁，可重新命名、登出或移除，不影響其他帳號。

每組新增的 Codex 與 Antigravity 登入由官方 `codex`、`agy` 指令存放在 Pebble 資料夾內各自獨立的子資料夾，不會讀取或更改你原本的登入。登入檔未另外加密，請勿分享該資料夾。Antigravity 需要 `agy` 1.5.22 以上。

<details>
<summary>觀看介紹動畫</summary>

<img src="docs/videos/intro-01-zh-TW.gif" alt="中文介紹動畫" width="640">

</details>

## 三步開始

1. 下載並執行[v1.33.0 Windows x64 免安裝 EXE](https://github.com/jaylooloomi/quota-pebble/releases/download/v1.33.0/Quota.Pebble.1.33.0.Windows.x64.exe)。macOS 可從 [v1.16.10 發布頁](https://github.com/jaylooloomi/quota-pebble/releases/tag/v1.16.10)下載 Apple 晶片或 Intel 對應的 ZIP。
2. 在「帳號」連接需要的服務。Windows v1.32.3 會用 Google Chrome 專用視窗登入 Claude。Pebble 辨識到登入完成後會關閉視窗，再確認帳號與組織並同步配額。若視窗仍開著，手動關閉即可接續同步。
3. 到「配額」查看用量和重置時間，切到「配速」規劃用量，或到「任務」看執行狀態。

## 資料來源

| 服務 | 配額／使用量 | 任務狀態 |
| --- | --- | --- |
| Claude | 使用 Chrome 登入工作階段查詢 Claude 非公開網頁配額端點，每帳號通常每 15 分鐘更新。 | Claude Code 本機任務登錄與已授權的 Remote Control 工作階段。 |
| Codex | 官方 app-server 的配額 RPC，使用 ChatGPT 訂閱登入。無法連線時會直接查詢 ChatGPT 用量端點。請安裝並登入 [Codex CLI](https://developers.openai.com/codex/cli)。 | 本機事件紀錄與官方中繼的任務 RPC。 |
| Antigravity／Gemini | 已登入的 `agy` 指令（1.5.22 以上）可在 Antigravity 未開啟時讀取。本機配額服務則需保持執行並登入。也可選擇企業 Gemini Code Assist 來源。 | Antigravity 本機任務 RPC 與 Google 官方 Remote Control 中繼。 |

畫面數字代表配額比例。Codex 主帳號約每 2 分鐘更新，新增的 Codex 帳號每 5 分鐘，Antigravity 每 15 分鐘。手動更新也遵守冷卻時間，HTTP 429 的重試時間會跨重啟保留。

### 遠端任務

遠端任務監控已在 Windows 驗證。來源電腦須保持連線，並完成各服務的遠端授權。本機推定狀態會有標記，過期或無法確認的狀態顯示「未知」。Claude 遠端監控涵蓋 Code 工作階段。

[本機監控範圍](docs/design/task-monitor/LOCAL-SESSIONS.zh-TW.md) · [Claude Remote Control](docs/claude-remote-tasks.md) · [Codex 遠端中繼](docs/windows-remote-controller-research.md) · [Antigravity 遠端中繼](docs/antigravity-remote-research.md)

<details>
<summary>功能截圖與展示動畫</summary>

Windows 截圖使用展示資料。GIF 為 AI 生成的介紹動畫。

| 配額 | 配速 |
| --- | --- |
| <img src="docs/readme-notch/quota-zh-TW.png" width="400" alt="配額畫面"> | <img src="docs/readme-notch/pacing-zh-TW.png" width="400" alt="配速畫面"> |

[帳號管理](docs/readme-notch/accounts-zh-TW.png) · [寵物設定](docs/readme-v1.16.10/settings-pets-zh-TW.png) · [遠端任務示意](docs/remote/remote-overview-zh-TW.svg) · [更多介紹動畫](docs/videos/README.md) · [圖片來源](docs/readme-notch/PROVENANCE.md)

<img src="docs/videos/intro-02-zh-TW.gif" alt="額度、配速與桌面小夥伴介紹動畫" width="640">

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

本專案採用 [MIT 授權](LICENSE)。再散布時須保留原著作權及 MIT 授權聲明。[第三方聲明](THIRD_PARTY_NOTICES.md)

相關主題 · [claude-code](https://github.com/topics/claude-code) · [codex](https://github.com/topics/codex) · [antigravity](https://github.com/topics/antigravity) · [quota-monitor](https://github.com/topics/quota-monitor) · [desktop-widget](https://github.com/topics/desktop-widget) · [dynamic-island](https://github.com/topics/dynamic-island)
