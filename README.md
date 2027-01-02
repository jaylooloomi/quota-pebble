<h1 align="center">Quota Pebble <img src="src/ui/icons/quota-pebble.png" width="36" height="36" alt="Lavender-spotted hatching egg logo"></h1>
<p align="center"><b>Your AI quota, at a glance.</b><br>Track remaining quota, reset times and tasks for Claude, Codex and Antigravity from the top of your screen or a desktop island.</p>
<!-- project-badges -->
<p align="center">
  <a href="LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://github.com/jaylooloomi/quota-pebble/releases/tag/v1.37.1"><img alt="version: 1.37.1" src="https://img.shields.io/badge/version-1.37.1-informational"></a>
  <a href="#get-started"><img alt="platform: Windows | macOS" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey"></a>
  <a href="#run-from-source"><img alt="TypeScript: Electron" src="https://img.shields.io/badge/TypeScript-Electron-3178C6"></a>
  <a href="https://docs.anthropic.com/en/docs/claude-code/overview"><img alt="Claude Code: supported" src="https://img.shields.io/badge/Claude%20Code-supported-D97757"></a>
  <a href="https://developers.openai.com/codex/cli"><img alt="Codex: supported" src="https://img.shields.io/badge/Codex-supported-black"></a>
  <a href="https://antigravity.google/"><img alt="Antigravity: supported" src="https://img.shields.io/badge/Antigravity-supported-4285F4"></a>
  <a href="test"><img alt="tests: 458 passing" src="https://img.shields.io/badge/tests-458%20passing-brightgreen"></a>
  <a href="README.zh-TW.md"><img alt="lang: 繁體中文" src="https://img.shields.io/badge/lang-%E7%B9%81%E9%AB%94%E4%B8%AD%E6%96%87-green"></a>
</p>
<!-- /project-badges -->

<p align="center"><img src="docs/readme-notch/hero-banner-en.webp" alt="Quota Pebble top notch showing the time and Claude, Codex and Antigravity quota, with demo data" width="100%"></p>

<p align="center"><a href="https://jaylooloomi.github.io/quota-pebble/">Website</a> · <a href="https://jaylooloomi.github.io/quota-pebble/#preview">Interactive tour</a> · <a href="https://github.com/jaylooloomi/quota-pebble/releases/download/v1.37.1/Quota.Pebble.1.37.1.Windows.x64.exe">Download for Windows x64 · v1.37.1</a></p>

<p align="center"><img src="docs/readme-notch/hero-en.jpg" alt="The small notch at the top of the screen shows the time and the quota of Claude, Codex and Antigravity; below it the open notch shows six accounts" width="100%"><br><sub>Windows app screenshots with demo data · illustrated background</sub></p>

## What you can do

- **Track quotas** for Claude, Codex, and Antigravity / Gemini Code Assist in a compact desktop panel. View remaining or used quota, reset times, and model limits when available. Add several accounts of each service and see them all at once.
- **Plan usage** with an adjustable reserve (10% by default). Usage trends offer 8 hours, 1 day, 7 days, and 30 days, with relative change or absolute quota percentage. History stays on your device for up to 90 days / 50 MiB. [Trend details](https://github.com/jaylooloomi/quota-pebble/blob/v1.32.3/docs/relative-usage-trends.md)
- **Follow tasks** on this device or an authorized remote device. The Tasks tab shows status and source, with reminders for supported completion or idle transitions.
- **Customize the island** with provider order, visibility, screen-edge snapping, always-on-top, and optional desktop companions. The interface supports Traditional Chinese, English, Japanese, and Korean. Press `Ctrl / Command + Alt + Q` to show or hide it.

### Windows top notch

On Windows, turn on **Settings → Top notch**. The notch hides behind a thin light at the top center of the screen. Rest the pointer there to show the time and the remaining quota of each service. Hover for the account name and quota. Several accounts of one service rotate in sync with the compact island. Click to open the quota overview. The expanded notch holds everything: quotas, trends and pacing, accounts, tasks, messages, weather and settings. Fold it back with the button on the right, or move the pointer away. A new message hangs below the notch in a bubble for eight seconds; click it to open the article. With several monitors, choose one under **Show notch on**. The floating island remains the default.

Weather requests send the selected city's coordinates to Open-Meteo. Searching for a city, or showing it in another language, sends its name or place ID. The app does not request your device location.

<p align="center"><img src="docs/readme-notch/weather-en.png" width="650" alt="Top notch weather panel with demo data"></p>

### Several accounts

Add several Claude, Codex and Antigravity accounts, up to 20 in total. Their quotas show at the same time, with no switching. Antigravity shows a line for Gemini and one for its Claude and GPT quota. Claude shows weekly limits of single models, such as Fable, in the same row. If two sign-ins turn out to be one account, the quota page shows it once and the account page marks the copy, so you can switch or remove it.

<p align="center"><img src="docs/readme-notch/add-account-en.png" width="650" alt="Choosing Claude, Codex or Antigravity for a new account"></p>

1. Open **Accounts**, select **Add account**, choose the service and give it a name.
2. Sign in in the browser. Codex finishes on its own. For Antigravity, paste the code from the page into Pebble.
3. The quota appears under **Quota**. You can rename, sign in again or remove an account without affecting the others; in the top notch, these are under **⋯**.

The official `codex` and `agy` commands keep each added Codex and Antigravity sign-in in its own folder inside Pebble's data folder. Your existing sign-in is neither read nor changed. These sign-in files have no extra encryption, so do not share that folder. Antigravity needs `agy` 1.5.22 or newer.

## Get started

1. Download the [Windows x64 portable EXE (v1.37.1)](https://github.com/jaylooloomi/quota-pebble/releases/download/v1.37.1/Quota.Pebble.1.37.1.Windows.x64.exe) and run it. For macOS, the [v1.16.10 release](https://github.com/jaylooloomi/quota-pebble/releases/tag/v1.16.10) provides ZIPs for Apple silicon and Intel Macs.
2. Open **Accounts** and connect the services you use. Pebble can reuse a verified Claude Code sign-in. An additional Claude account signs in through Claude Code, in a folder of its own, so Claude Code must be installed. Pebble only reads that sign-in. When it expires, press **Renew sign-in**: Claude Code sends one short Hello with that account and renews it. For a web fallback of the main card, sign in through the dedicated Google Chrome window. Pebble closes it after detecting sign-in. If the window stays open, close it manually to continue.
3. Open **Quota** for usage and reset times, **Pacing** for a suggested budget, or **Tasks** for activity.

## Data sources

| Service | Quota | Task status |
| --- | --- | --- |
| Claude | The main card verifies the Claude Code account and organization before querying usage. A matching Chrome session can provide a fallback. Added accounts each use their own Claude Code sign-in. One added through Chrome before keeps working until you switch it. Each account normally refreshes every 15 minutes. | Local Claude Code task registration and authorized Remote Control sessions. |
| Codex | The official app-server quota RPC uses your ChatGPT subscription sign-in. On connection failure, Pebble can query the ChatGPT usage endpoint directly. Install and sign in with the [Codex CLI](https://developers.openai.com/codex/cli). | Local event records and the official relay’s task RPC for authorized devices. |
| Antigravity / Gemini | A signed-in agy CLI (1.5.22 or newer) can report usage with the app closed. The local app service requires a running, signed-in app. Enterprise Gemini Code Assist is an alternative quota source. | Antigravity’s local task RPC and Google’s official Remote Control relay. |

The numbers represent quota percentages. Claude and Antigravity normally refresh every 15 minutes. The main Codex account and Gemini Code Assist normally refresh every two minutes, and added Codex accounts every five minutes. Manual refresh and sign-in changes respect rate limits, and HTTP 429 retry times persist across restarts.

### Remote tasks

Remote task monitoring has been verified on Windows. The source computer must be online with the provider’s remote access authorized. Pebble labels inferred local states and reports stale or unconfirmed status as **Unknown**. Claude remote coverage is for Code sessions.

[Local monitoring](docs/design/task-monitor/LOCAL-SESSIONS.zh-TW.md) · [Claude Remote Control](docs/claude-remote-tasks.md) · [Codex remote relay](docs/windows-remote-controller-research.md) · [Antigravity remote relay](docs/antigravity-remote-research.md)

<details>
<summary>More screenshots</summary>

Windows screenshots show demo data.

| Quota | Pacing |
| --- | --- |
| <img src="docs/readme-notch/quota-en.png" width="400" alt="Quota panel"> | <img src="docs/readme-notch/pacing-en.png" width="400" alt="Pacing view"> |

[Accounts](docs/readme-notch/accounts-en.png) · [Remote task illustration](docs/remote/remote-overview-en.svg) · [Visual provenance](docs/readme-notch/PROVENANCE.md)

</details>

## Run from source

Use Node.js 24. Live Claude login and quota sync were verified on Windows. macOS packaging and demo checks run through CI.

```sh
npm ci
npm start
npm test
npm run test:coverage
```

[GitHub Actions](https://github.com/jaylooloomi/quota-pebble/actions/workflows/build.yml)

## License and author

Created by Arthur Wang ([@jaylooloomi](https://github.com/jaylooloomi)). Feedback and contributions are welcome through [Issues](https://github.com/jaylooloomi/quota-pebble/issues) or pull requests.

Licensed under [MIT](LICENSE): free to use, modify and use commercially, as long as you keep the author credit and a link to the source. MIT covers this project's own code only; third-party components keep their original licenses. [Third-party notices](THIRD_PARTY_NOTICES.md)

Topics · [claude-code](https://github.com/topics/claude-code) · [codex](https://github.com/topics/codex) · [antigravity](https://github.com/topics/antigravity) · [quota-monitor](https://github.com/topics/quota-monitor) · [desktop-widget](https://github.com/topics/desktop-widget) · [dynamic-island](https://github.com/topics/dynamic-island)
