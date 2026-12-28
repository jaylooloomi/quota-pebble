# Quota Pebble Windows 劉海還原計畫

基準版本為 main 的 9982d04。保留既有浮島，新增 Windows 專用「頂部劉海」模式。目標是重現使用者影片中的收合、展開、天氣頁及過渡動作。依最新確認，以兩張截圖與本機驗收為準。原片逐幀比對和 Windows 實機測試不列為本次交付門檻。下文保留原規劃供未來比較，實際結果以驗收紀錄為準。

## 1. 先按星數選參考，再決定整合方式

2026-12-26 GitHub API 快照。用 notch、dynamic-island、"dynamic island" windows、notch windows、灵动岛、桌面信息岛等關鍵字依 stars 降序查詢，排除封存、教學集合、課表及非劉海工具。下表為找到的相關候選節選，星數會變動。macOS 與 Windows 分別取最高者作主要參考。

|專案|★|技術與授權|用途|
|---|---:|---|---|
|[Boring Notch](https://github.com/TheBoredTeam/boring.notch)|11,669|Swift · GPL-3.0|整體最高。對照 [NotchShape](https://github.com/TheBoredTeam/boring.notch/blob/HEAD/boringNotch/components/Notch/NotchShape.swift) 的肩部與下圓角，獨立實作外形。|
|[Coucou](https://github.com/Louis-CFM/coucou)|7,760|Swift · MIT|參考小角色與 AI 任務狀態的配置。|
|[Atoll](https://github.com/Ebullioscopic/Atoll)|5,544|Swift · GPL-3.0|對照展開時的內容切換。|
|[島仔 Daozai](https://github.com/Renly1994/xiaotang-daozai)|2,843|Rust · MIT|Windows 候選最高。優先研究 [動效](https://github.com/Renly1994/xiaotang-daozai/blob/HEAD/src/time_island/motion.rs)、[逐時天氣](https://github.com/Renly1994/xiaotang-daozai/blob/HEAD/src/weather_ui/hourly.rs) 與 AI 額度共存。|
|[PixelPerch](https://github.com/Rover1218/PixelPerch)|2,276|Rust · MIT|Windows 10/11 的桌面互動備選。|
|[BrimDeck](https://github.com/MoFeng2223/BrimDeck)|1,578|C# · Apache-2.0|參考 Windows 額度資訊層級。|
|[Islet](https://github.com/goprocker/Islet)|20|Electron · MIT|可移植 [視窗控制](https://github.com/goprocker/Islet/blob/HEAD/src/main.js) 和 [CSS](https://github.com/goprocker/Islet/blob/HEAD/renderer/notch.css) 的局部實作。|

**決策**　影片決定外觀和速度。Boring Notch 與島仔供設計研究。Quota Pebble 已用 Electron + TypeScript，直接沿用自己的透明視窗和資料流。沒有確認可直接安裝就完全符合影片的套件。只在原型測試有效時移植 Islet 的置中、滑鼠穿透和動畫片段，固定來源 commit，將 MIT 聲明加入 THIRD_PARTY_NOTICES.md。保留專案 MIT 授權，不複製 GPL 程式碼、品牌圖示或未授權角色素材。

## 2. 建立畫面基準

1. 收集原始影片，優先使用無剪輯螢幕錄影，記錄解析度、縮放、FPS 與游標位置。取出收合、指標進入、展開中段、展開完成、切頁、離開、收回等時間點。標記影片未展示的狀態為待確認。
2. 若僅有拍攝螢幕的影片，以螢幕四角校正透視。無法校正就只做比例比對。排除播放器按鈕、手形游標、反光與相機黑邊，保留原始檔供複核。
3. 逐幀記錄左右端點、下緣、肩部曲線、光暈寬度、內容透明度與首次可見時間。將座標、時間戳、遮罩和基準圖存為本機測試資料，未授權影片不放入公開 Git。
4. 收合以第二張為準，黑色頂邊連接螢幕、兩側內凹肩部、淡藍白細光邊、左側小角色與右側狀態。展開以第一張為準，保留上方留白與圖示列、深灰框、左側即時天氣、中間逐時預報、右側未來數日、底部城市切換與右下控制項。避免把播放鍵做進介面。

## 3. 實作順序與交付

|階段|修改與交付|通過條件|
|---|---|---|
|A 靜態還原|在 src/ui/index.html、style.css 加獨立劉海容器，以 SVG 路徑繪製連續反向圓角和可調光邊。用固定天氣與時間重建兩張圖。|交付收合、展開疊圖，確認比例後才調動畫。|
|B 視窗與動畫|在 src/main.ts、src/window-position.ts 以選定螢幕的工作區頂部置中，保留原吸附模式。在 src/ui/app.js 將收合、展開中、展開、收合中建成可反向狀態。用同一時間軸驅動輪廓、光邊與內容，依原片量測套用曲線。|頂邊固定，快速反向無跳動。以 setShape 測試可點區域，若裁掉光暈或仍阻擋背景，改用游標命中測試搭配 setIgnoreMouseEvents。|
|C 功能接回|天氣頁先用固定資料驗收，再接具授權的天氣來源與城市搜尋、快取、離線及過期提示。額度和任務放另頁，沿用 snapshot、四語系與現有帳號。|城市切換會更新三欄，額度更新不改變外框。保留三列任務、捲軸和捲動位置，沿用 AGENTS.md 的唯讀監控限制。|
|D Windows 發行驗證|新增定位單元測試和固定資料的截圖測試，執行 npm test 及 Windows 安裝版測試。|附測試紀錄、錄影、差異圖及已知偏差。原浮島和 macOS 行為無回歸。|

影片未確認前，暫採懸停展開、離開收合、全螢幕隱藏。原片若有不同，以原片改寫觸發規則。若工作列在上方，使用工作區上緣並記錄與貼齊實體頂邊的差異。

## 4. 驗收表

以下是預定門檻，尚未實測。只有同解析度、同縮放且無透視失真的基準才做像素驗收。

- [ ] **外形**　固定時間、語言、文字與資料，在同一螢幕座標疊加 50% 透明度比較。頂邊無縫，中心偏移 ≤1 px，兩端、下緣、圓角輪廓與內容錨點偏差 ≤2 px。光邊無裁切，黑底無矩形殘影。
- [ ] **細節**　分別比較收合及展開的劉海裁切區，逐區檢查字重、間距、圖示、漸層與光暈。除事先標記的外部遮擋外，要求各區 SSIM ≥0.98，輸出差異熱圖。任何肉眼可見的缺項均退回修正。若要求像素完全相同，另以未遮罩區不同像素數為零判定，不能以 SSIM 代替。
- [ ] **動畫**　以同一觸發事件對齊，按原片時間戳取樣，禁止拉伸時間。起動、最大展幅、停止及內容淡入淡出各偏差 ≤1 原片幀。逐幀量寬高與中心，95% 取樣的輪廓誤差 ≤2 px，另列最大誤差及所在幀。60 Hz 實機連跑 30 次，95% 幀間隔 ≤20 ms。
- [ ] **互動**　快速進出 30 次，無卡住、閃爍或搶焦點。透明角落可點到底層，內部按鈕不穿透。驗證城市切換、離線、睡眠喚醒、全螢幕進出、重啟及快捷鍵。
- [ ] **相容**　Windows 10、11 測試 1080p、1440p、4K，涵蓋 100%、125%、150%、200% 及混合縮放雙螢幕。拔除副螢幕後回到可見區。非基準解析度以等比尺寸及可用空間驗收。
- [ ] **結案**　提交原片與實作同步並排影片、兩張靜態疊圖、逐幀誤差表、測試機規格和未通過項目。缺影片、素材或 Windows 實測時標為待驗，區分「視覺近似」「達標」與「逐像素相同」。

本次實作與測試結果見 [Notch-Acceptance.md](Notch-Acceptance.md)。
