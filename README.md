# TwoTrack

Netflix 網頁版的**雙軌字幕**擴充：同時顯示兩種語言的官方字幕，兩格都由使用者指定。
採「雙軌自繪」——隱藏 Netflix 原生字幕，用自己的 overlay 畫兩行，外觀與位置一致。

- 狀態：**M0 完成（資料路徑已實證）／M1 骨架完成（可載入、可建置、本機驗證通過）**
- 目標平台：Chrome / Edge（MV3，`minimum_chrome_version: 111`）

## 快速開始

```bash
pnpm install
pnpm build                 # 產出 .output/chrome-mv3
```

載入：`chrome://extensions`（或 `edge://extensions`）→ 開發人員模式 → 載入未封裝 → 選 `.output/chrome-mv3`。
到 Netflix 播放頁開始播放，右上角擴充圖示 → 選上排/下排語言。

## 開發指令

| 指令 | 作用 |
|---|---|
| `pnpm dev` | WXT 開發模式（HMR） |
| `pnpm test` | vitest（jsdom）：parser / cue index / resolver / pairing / settings / rpc |
| `pnpm typecheck` | `wxt prepare` + `tsc --noEmit` |
| `pnpm zip` | 產出上架用的 `.zip` |
| `pnpm build:dev` | 打包 `dev/` 假 player harness |
| `pnpm e2e` | Playwright（Edge headless）跑 harness 雙軌渲染 13 項 |
| `pnpm check:extension` | 驗 `.output` 的 manifest 與 bundle（15 項） |
| `pnpm verify` | 上面全部（gate） |

## 建置與輸出

`pnpm build` 產出的是**可以直接載入瀏覽器的資料夾**，不是單一檔案：

```
.output/
├─ chrome-mv3/                  ← unpacked，載入用
└─ twotrack-0.1.0-chrome.zip    ← pnpm zip 產生，上架用
```

**為什麼叫 `chrome-mv3`**：WXT 的輸出路徑規則是 `.output/<browser>-mv<manifestVersion>`，預設 `browser = chrome`、manifest = v3。Edge 是 Chromium，吃**同一份** MV3 產物，不需要另外建。

| 指令 | 產物 | 用途 |
|---|---|---|
| `pnpm dev` | `.output/chrome-mv3-dev/`（HMR） | 開發，會自動開瀏覽器 |
| `pnpm build` | `.output/chrome-mv3/` | 載入未封裝、驗收 |
| `pnpm zip` | `.output/twotrack-<version>-chrome.zip` | Chrome Web Store／Edge Add-ons 上架 |
| `pnpm build -- --analyze` | 同上 + `stats.html` | 看 bundle 組成與大小 |
| `npx wxt build -b edge` | `.output/edge-mv3/` | 想分資料夾時用，內容與 chrome 相同 |
| `npx wxt build -b firefox` | `.output/firefox-mv2/` | 目前**不支援**，見下 |

版本號只有一個來源：`package.json` 的 `version`。WXT 會寫進 manifest，也用在 zip 檔名 —— 不要在 `wxt.config.ts` 另外手寫（先前就是因此出現 manifest 0.1.0、zip 0.0.0 的不一致）。

想改輸出位置（例如 `dist/`）可在 `wxt.config.ts` 設 `outDir`，但沒有必要。

**Firefox 為什麼不支援**：我們的 `netflix-main.content.ts` 用 `world: 'MAIN'`（Chromium 111+ 才有），Firefox 需要用 `injectScript()` 注入，是另一條路徑；目前只支援 Chromium 系（Chrome／Edge／Brave／Vivaldi）。

## 目錄

```
entrypoints/            # WXT 入口
  netflix-main.content.ts   MAIN world：只碰 window.netflix，回純資料
  netflix.content.ts        ISOLATED：overlay / 同步 / 設定 / 對話
  background.ts             SW：CDN 字幕 fetch（繞 CORS）
  popup/                    兩格語言、樣式、位移
src/lib/                # 純函式：無 chrome.*、可在 vitest 跑
  ttml / vtt / cues / parse / walk / resolve / net / probe-core / overlay
  pairing / settings / protocol / rpc
src/features/           # fetcher、cache（storage.local）
dev/                    # 假 player harness（真 <video> + stub netflix）
tests/lib/              # 單元測試（fixtures 在 dev/fixtures）
spike/                  # M0 探針（歷史證據，M1 驗收後刪）
docs/                   # 架構決策
```

## 樣式設定（popup）

| 控制 | 說明 |
|---|---|
| 上排／下排字級 | 各自獨立，100% = 上排 3.2%、下排 2.6% 播放器高 |
| 行高 | 90–220%（預設 125%） |
| 上排／下排字型 | 系統／Noto Sans TC／微軟正黑體／Noto Sans JP／Noto Serif TC／Arial |
| 距離底部 | 整個字幕區塊離播放器底部 % |
| 上排／下排位移 | 各自 ±3 秒 |
| 隱藏原生字幕 | 有字幕可畫時才隱藏，失敗會還原 |

字幕檔內的硬換行（`<br/>`）會合併為空白，實際換行由寬度決定；兩行各自佔位，**其中一行消失時另一行不會位移**。

## 關鍵設計

- **資料路徑**：Netflix 的 track 物件不帶 URL，必須「物件圖 C → 換軌 D」解析；已解析軌 4–17ms，需換軌的軌約 437ms。
- **抓檔**：頁面 fetch 會被 CORS/CSP 擋，一律走 service worker（`host_permissions: *.nflxvideo.net, *.nflxso.net`）。
- **渲染**：overlay 掛在播放器容器內（全螢幕可見），Shadow DOM 隔離樣式；時間源為 `video.currentTime`。
- **換集**：以 `movieId` 為閘門，變更即重建 session；字幕快取 key = `movieId + trackId`。

## 已知限制

- 圖形字幕（`smpte:image`）**不渲染**，但會偵測並在字幕區下方顯示「此軌為圖形字幕，暫不支援」。
- 尚未做「未解析時暫停 ≤500ms」的保險；目前是上排先顯示、下排補上（下方會顯示「字幕同步中…」）。
- 快取：storage.local、位元組 LRU（6 MB / 200 筆），不是無限。
- 快捷鍵、全域字幕位移、上架文件（隱私政策／listing）尚未做。
