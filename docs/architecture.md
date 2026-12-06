# TwoTrack 架構決策記錄

> 本文件只記「已拍板」的決策、理由與現況。實作以 `src/`、`entrypoints/` 為準。
> 建置／驗證／發佈見 [build.md](./build.md)；M0 探針封存在 `archive/spike/`（歷史證據，不參與建置與測試）。
> 最後更新：2026-12（v0.1.0）。

## 1. 產品範圍

| 項目 | 決策 |
|---|---|
| 平台 | Netflix 網頁版（Chrome / Edge，MV3，`minimum_chrome_version: 111`） |
| 核心功能 | 同時顯示兩軌字幕，**兩格都由使用者指定**（預設帶入：音軌語言 + 介面語言） |
| 渲染 | **雙軌自繪**（原生字幕 CSS 隱藏但保留），不用「原生 + 疊加」 |
| 分發 | 以 Chrome Web Store 上架為目標；Edge Add-ons 同一份產物 |
| 換集處理 | 進片自動暫停，**硬上限 500ms**；機會式抓取優先，抓不到才啟用暫停。**未實作** — 現況是上排先出、下排補上並顯示「字幕同步中…」 |

## 2. 資料層：三段式 URL 解析

Netflix 2026 年中起把字幕 manifest 改走 MSL 加密（WASM 解密），早期「攔 `JSON.parse` 拿 `timedtexttracks`」的做法已不可靠。因此解析是一條策略鏈，不是單一 hook：

| 策略 | 作法 | 成本 | 現況 |
|---|---|---|---|
| A | `getTimedTextTrackList()` 回傳物件自帶 `ttDownloadables` / `downloadables` | 0 | 舊 build 有 |
| B | MAIN world 包 `JSON.parse` / `fetch` / `XHR`（best-effort 診斷用） | 低 | 多半失效 |
| C | 走訪播放器物件圖找 `[{trackId, urls:[{url}], profile}]` | 中 | 目前有效 |
| D | `setTimedTextTrack(track)` 觸發解析 → 輪詢 C → 切回原軌 | 中 | 下載器實證可用 |

`src/lib/resolve.ts` 依 A → C → D 順序嘗試，逾時回 `null`，並在 `finally` 還原原軌。

**量測紀錄（M0 spike，2026-12，Edge 156）**：A 恆不成立（track 物件無 downloadables）；C 對已解析軌 4–17ms；D 需 **437ms** 且會短暫改動原生字幕。頁面 fetch CDN 會 `TypeError: Failed to fetch`，因此抓檔一律走 isolated bridge → service worker（`host_permissions`: `*.nflxvideo.net`, `*.nflxso.net`）。

**格式優先序**：`webvtt-lssdh-ios8` > `dfxp-ls-sdh` > `imsc1.1` > `simplesdh`（VTT 最好解析）。

## 3. 渲染與同步

| 決策 | 選擇 | 理由 |
|---|---|---|
| 掛載點 | 播放器容器內（`[data-uia="video-canvas"]` → `.watch-video--player-view` → `video.parentElement`） | 只有 fullscreen element 的子樹會被繪製 |
| 樣式隔離 | Shadow DOM | Netflix 全域 CSS 進不來，我們的樣式也不會漏出去 |
| 原生字幕 | `display:none !important`（不設 Off） | 可逆；設 Off 可能讓已解析 URL 失效、解除安裝後改到使用者狀態 |
| 時間源 | `video.currentTime`（rAF 取樣） | TTML/VTT 時間在 media timeline；player clock 只用來對照診斷 |
| 查找 | `CueIndex`：start 排序 + prefix-max end + 二分搜尋 | 長 cue 不會被後面的短 cue 蓋掉；O(log n + k) |
| 更新 | 只在 cue 文字變化時寫 DOM | 避免每幀 layout thrash |

字級：主軌 ≈ 播放器高 3.2%、副軌 2.6%，`max-width:82%`，`pointer-events:none`，預設 `bottom:8%`。

## 4. 啟動流程

```
IDLE ──movieId 變更──▶ SESSION_UP ──機會式抓取（播前空窗）──▶ LIVE
                          │ 抓不到且快取 miss
                          ▼
                    HARVESTING（暫停，硬上限 500ms）
                          │ 時間到
                          ▼
                    RESUME ──播放中完成 fetch/parse──▶ 補上 overlay
```

規則：使用者自己在窗口內按暫停就不自動續播；autoplay 被擋時不暫停；以 `(movieId, 兩軌 trackId)` 為 key 只做一次。

## 5. 模組界線

| 模組 | 職責 | 禁止 |
|---|---|---|
| MAIN world script | 碰 `window.netflix`，回傳純資料 | 不畫 UI、不碰 DOM |
| content script（isolated） | overlay、同步、設定、popup 對話 | 不直接摸 `window.netflix` |
| background SW | 抓字幕檔（繞 CORS，`tt-fetch`） | 不持有播放狀態、不做快取 |
| `src/features/` | 抓檔編排、`storage.local` 快取 | 不依賴 `window.netflix` |
| `lib/` | 純函式 parser / cue index / resolver | 不依賴擴充 API |

## 6. 已決議（原「未定案」，M1 前提出）

1. 機會式抓取的觸發點 → **已決議**：播放前空窗先抓，抓不到就在播放中補（單軌先行）。
2. 「字幕同步中…」提示的 UI 形態 → **已決議**：overlay 上方一行小字，絕對定位不佔位（`src/lib/notice.ts`）。
3. 遠端設定（降級開關） → **已決議**：不做，改用明確的 slot 狀態與錯誤訊息。

仍待決：進片暫停 ≤500ms 要不要做（見 §1 標「未實作」那一列）。

## 7. 實作現況（WXT，v0.1.0）

| 入口 | 執行環境 | 職責 |
|---|---|---|
| `entrypoints/netflix-main.content.ts` | MAIN（`world: 'MAIN'`） | `state` / `resolve` / `clock` 三個 RPC，只回純資料 |
| `entrypoints/netflix.content.ts` | ISOLATED | 對話、選軌、fetch 編排、overlay、rAF 同步、換集 |
| `entrypoints/background.ts` | SW | `tt-fetch`：CDN 抓檔（`Range` 403/416 重試） |
| `entrypoints/popup/` | 擴充頁 | 兩格語言、開關、字級/位移、重新載入 |

- 訊息：`window.postMessage`（MAIN ↔ ISOLATED，`location.origin`）、`browser.runtime.sendMessage`（ISOLATED ↔ SW）。
- 選軌：`chooseSlots()` — 儲存值優先，其次音軌語言（上）與介面語言（下），且**兩格語言不同**優先。
- 啟動順序：上排先載入並開始渲染，下排接著載入（單軌先行）。
- 快取：`storage.local`，key `cues:v1:<movieId>:<trackId>`，索引上限 **200 筆／6 MB**（`src/features/cache.ts`），淘汰由 `planCache()` 純函式決定。
- 原生字幕：overlay 有內容時注入 `[class*="player-timedtext"]{display:none!important}`，失敗即還原。

### M2 追加

- **狀態機**：每個 slot 有 `idle | loading | ready | cache | unset | image | no-url | empty | fetch:<code>`；`noticeFor()`（`src/lib/notice.ts`）把兩個 slot 的狀態壓成一行提示（圖形字幕 > 失敗 > 載入中 > 無）。
- **圖形字幕**：`cueStats()` / `isImageTrack()`（門檻 50%）→ 不建立 `CueIndex`，只顯示提示，避免空白行。
- **音軌**：`getAudioTrack()` 優先，取不到才退回 `getAudioTrackList()[0]`。
- **快取**：`planCache()` 純函式決定淘汰（預設 6 MB / 200 筆），`storage.local` 寫入失敗時整批清空後重試一次。
- **渲染**：video 元素與 hide-native `<style>` 都只建立/查詢一次；cue 文字以 `start:count` 為 key 快取，不每幀 `joinCues`。

### 樣式（v0.1.0 定案）

- 每個 slot 獨立：`--tt-top-scale` / `--tt-bottom-scale`、`--tt-font-top` / `--tt-font-bottom`；共用 `--tt-line`、`--tt-bottom`。
- 字型以白名單 key（`src/lib/fonts.ts`）儲存，CSS 只吃解析後的 stack，避免把任意字串塞進 style。
- **版面穩定**：兩個 row 都保留高度（`min-height: 1em * line-height`）並用 `visibility` 切換，空行不再讓另一行跳位。
- 字幕文字的硬換行在 content 層以 `flattenLines()` 合併；`joinCues()` 仍保留原始行資訊給診斷用。
