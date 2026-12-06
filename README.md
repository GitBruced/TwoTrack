# TwoTrack

Netflix 網頁版的**雙軌字幕**擴充：同時顯示兩種語言的官方字幕，兩格都由你指定。
採「雙軌自繪」——隱藏 Netflix 原生字幕，用自己的 overlay 畫兩行，位置與外觀一致。

> 非 Netflix 官方或關聯產品。本擴充不繞過 DRM，只讀取你在播放頁本來就能選的字幕軌；使用風險自負。

![雙軌字幕 overlay](docs/images/harness.png)

*上圖為 `dev/` 的假 player harness（真 `<video>`＋stub player），不是 Netflix 畫面。*

## 狀態

- 版本 **0.1.0**，第一版準備中，尚未上架商店。
- 支援 Chrome／Edge（MV3，`minimum_chrome_version: 111`）；Brave／Vivaldi 等 Chromium 系用同一份產物。Firefox／Safari 不支援。
- 驗證狀態：`pnpm verify` 全綠（typecheck / 17 檔 96 tests / build / 16 項 bundle checks）；`pnpm e2e` 18/18。

## 安裝（未封裝載入）

```bash
pnpm install
pnpm build                # 產出 .output/chrome-mv3
```

1. 開 `chrome://extensions`（或 `edge://extensions`）→ 開啟「開發人員模式」。
2. 「載入未封裝項目」→ 選 `.output/chrome-mv3`。
3. 開 Netflix 播放頁開始播放 → 工具列圖示 → 選上排／下排語言。

## 使用

1. **選軌**：「自動」＝上排帶入音軌語言、下排帶入介面語言，並優先讓兩格語言不同。也可在 popup 直接指定任一軌（含 CC／forced 標記）。
2. **載入順序**：上排先顯示；下排還在抓／解析時，字幕上方會出現「字幕同步中…」，兩軌都就緒就消失。
3. **換集**：以 `movieId` 判斷，換集自動重建，不用重新整理頁面。
4. **圖形字幕**（`smpte:image`）：不渲染，會顯示「此軌為圖形字幕，暫不支援」，請改選另一軌。
5. **原生字幕**：只在 overlay 真的有內容時以 CSS 隱藏，失敗自動還原；停用或移除擴充後原生字幕就回來。
6. **每軌狀態**：popup 底部顯示「已載入 N 句／快取／載入中／取不到字幕網址／下載失敗」——回報問題時請附這一行。

## 設定（popup）

| 控制 | 說明 |
|---|---|
| 啟用 | 總開關 |
| 上排／下排字幕 | 「自動」或指定軌；「互換」交換兩格 |
| 重新載入字幕 | 丟掉目前 session、重抓兩軌並重建 overlay |
| 上排／下排字級 | 各自獨立，50–200%。100% ＝ 上排播放器高 3.2%、下排 2.6% |
| 行高 | 90–220%（預設 125%） |
| 上排／下排字型 | 系統預設／Noto Sans TC／微軟正黑體／Noto Sans JP／Noto Serif TC／Arial |
| 距離底部 | 整塊字幕離播放器底部 2–40%（預設 8%） |
| 上排／下排位移 | 各自 ±3 秒，50ms 步進 |
| 隱藏 Netflix 原生字幕 | 預設開；只在有字幕可畫時隱藏 |

字幕檔內的硬換行（`<br/>`）會合併為空白，實際換行由寬度決定；兩行各自佔位，**其中一行消失時另一行不會位移**。

## 已知限制

- 圖形字幕（`smpte:image`）不渲染，只給提示。
- 沒有「未解析就暫停播放」的保險：目前是上排先出、下排補上（即上方「字幕同步中…」）。
- 字幕快取 6 MB／200 筆（位元組 LRU），不是無限。
- 尚未支援：快捷鍵、全域字幕位移、Firefox／Safari。
- Netflix 調整播放器或字幕協定時可能失效；失效時 popup 會顯示卡在哪一步，通常要等更新。

## 隱私與權限

- **只在本機處理**：字幕由 service worker 直接向 Netflix CDN 抓取，在瀏覽器內解析與繪製。不送到任何伺服器、沒有分析或遙測、沒有遠端程式碼（MV3 CSP 也不允許）。
- **存了什麼**：設定在 `browser.storage.sync`（跟隨瀏覽器自身的同步）、解析後字幕在 `storage.local`，上限 6 MB。
- **權限用途**：

| 權限 | 為什麼 |
|---|---|
| `storage` | 存設定與字幕快取 |
| `https://www.netflix.com/*` | 掛 overlay、讀播放器狀態、偵測換集 |
| `https://*.nflxvideo.net/*`、`https://*.nflxso.net/*` | 抓字幕檔（頁面內 fetch 被 CORS／CSP 擋，改由 service worker 抓） |

完整說明見 [PRIVACY.md](PRIVACY.md)。

## 開發

前置：Node ≥ 22、pnpm ≥ 10。`pnpm e2e` 另外需要本機 Edge（或設 `TT_BROWSER=<執行檔路徑>`）。

| 指令 | 作用 |
|---|---|
| `pnpm dev` | WXT 開發模式（HMR，會自動開瀏覽器） |
| `pnpm build` | 產出 `.output/chrome-mv3`（可直接載入） |
| `pnpm zip` | 產出上架用的 `.zip` |
| `pnpm typecheck` | `wxt prepare` + `tsc --noEmit` |
| `pnpm test` | vitest（jsdom）：ttml／vtt／cues／walk／resolve／net／pairing／settings／rpc／text／summary／notice／fonts／overlay／cache-plan |
| `pnpm build:dev` | 打包 `dev/` 假 player harness → `dev/harness.js` |
| `pnpm e2e` | Playwright（Edge headless）跑 harness 18 項；**須先 `pnpm build:dev`** |
| `pnpm check:extension` | 驗 `.output/chrome-mv3` 的 manifest 與 bundle（16 項） |
| `pnpm verify` | gate：typecheck → test → build → check:extension（**不含 e2e／zip**） |

輸出佈局、版本號規則、gate 為何是 Node 腳本、以及 `release.bat` → tag → CI 的發佈流程：見 [docs/build.md](docs/build.md)。

## 目錄

```
entrypoints/            # WXT 入口
  netflix-main.content.ts   MAIN world：只碰 window.netflix，回純資料
  netflix.content.ts        ISOLATED：overlay / 同步 / 設定 / 對話
  background.ts             SW：CDN 字幕 fetch（繞 CORS）
  popup/                    兩格語言、樣式、位移、狀態
src/lib/                # 純函式：無 chrome.*、可在 vitest 跑
  ttml / vtt / cues / parse / walk / resolve / net / probe-core / text
  overlay / fonts / settings / pairing / protocol / rpc / notice / summary
  cache-plan / types
src/features/           # fetcher、cache（storage.local）
dev/                    # 假 player harness（真 <video> + stub netflix）
tests/lib/              # 單元測試（fixtures 在 dev/fixtures）
docs/                   # architecture.md（決策）、build.md（建置／發佈）、images/
archive/                # 封存：spike（M0 探針）、ulw（M0/M1 計畫與 ledger）；不參與建置
scripts/                # verify、check-extension、smoke、set-version
```

## 深入閱讀

- [docs/architecture.md](docs/architecture.md) — 資料路徑（A→C→D 策略鏈）、渲染與同步、模組界線、已決議事項。
- [docs/build.md](docs/build.md) — 輸出佈局、版本號單一來源、驗證範圍、發佈流程。
- [Releases](https://github.com/GitBruced/TwoTrack/releases) — 各 tag 的 changelog 與 zip。

## 授權

[MIT](LICENSE) © 2026 Bruce Huang
