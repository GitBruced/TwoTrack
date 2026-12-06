# M0 Spike — Netflix 雙軌字幕資料路徑

狀態：**程式完成，待真人 session 驗證 S1–S10 的 Netflix 欄位**。

## 0. 這個 spike 要回答什麼

1. 現在（2026-12）的 Netflix build，字幕 URL 還能用哪條路徑拿到？
2. 拿到的檔案能不能解析成 cue？
3. 兩軌文字能不能同時正確渲染、seek 後同步？
4. 全螢幕下 overlay 還在不在？

第 1 題只有你的登入 session 能回答；2–4 已在本機自動驗證（見 §4）。

## 1. 載入探針（Chrome 或 Edge）

1. `chrome://extensions`（Edge 是 `edge://extensions`）→ 開啟「開發人員模式」
2. 「載入未封裝項目」→ 選 `spike/extension`
3. 到 Netflix 開任一有字幕的影片並開始播放
4. 左下角出現 `TwoTrack M0 probe` 面板；若沒出現，重整頁面

> 探針只讀取你瀏覽器當下已有的 session 資料，不上傳任何東西；沒有 `chrome.storage`、沒有網路寫入。

## 2. 按鈕做什麼

| 按鈕 | 行為 | 對應檢查 |
|---|---|---|
| 自動 | 抓 player、track list、音軌語言、時鐘差值 | S1 / S2 / S3 / S7 / S10 |
| `S4–S6 抓兩軌 URL 並驗證` | 對兩個下拉選單選中的軌做 A→C→D 解析，再 fetch + parse | S4 / S5 / S6 |
| `S8 標記 overlay` | 在播放器容器插入綠色標記 | S8 |
| `看得到 / 看不到` | 你在全螢幕下看到標記後回報 | S8 |
| `匯出 JSON` | 下載 `twotrack-m0-<movieId>.json` | 全部 |

⚠️ `S4–S6` 會**暫時切換原生字幕軌**（最多 3 秒）再切回，這是 Netflix 解析 URL 的必要動作；請在可接受畫面閃動時再按。

## 3. 結果矩陣（待填）

| # | 檢查 | 目標 | 結果 | 證據 |
|---|---|---|---|---|
| S1 | player API + movieId | 取得 session 與 movieId | ✅ | movieId=81071684；`list/setTrack/getTrack/time/audio` 全為 true |
| S2 | track list | 列出 ≥3 軌含 bcp47/role | ✅ | 24 軌（zh-Hant, en/SDH, tr, zh-Hans, …） |
| S3 | 策略 A | track 物件自帶 URL | ⬜ 不成立 | 24 軌 `profiles: []` → 必須走 C+D |
| S4 | 策略 C+D | 換軌後 3s 內取得 URL | ✅ | 已在圖裡的軌 4–17ms；**需要換軌的軌 437ms**（實測直接驗證 500ms 預算） |
| S5 | 切回後 URL 仍有效 | fetch 回 200 | ✅ | ja 69 468B、zh-Hant 65 207B，皆 `via=extension`、`text/xml` |
| S6 | 內容可解析 | cue 數 > 0、無 image 或已知 | ✅ | ja **506** cues、zh-Hant **591** cues，`images=0` |
| S7 | 時鐘對齊 | \|median\| < 250ms | ✅ | 首片 −43ms、次片 −102ms；player clock 量化 ~250ms，閾值改 250ms，渲染仍用 `video.currentTime` |
| S8 | 全螢幕可見 | 標記在 fullscreen 下可見 | ✅ | 真實 Netflix 全螢幕可見 |
| S9 | 換集偵測 | movieId 變更被記錄 | ✅ | 81071684 → 81071685，軌道清單同時由 24 軌變 30 軌 |
| S10 | 音軌語言 | 取得 bcp47 | ✅ | en, tr, es-ES, pl, de（無 ja 音軌，自動填入要處理這種情況） |

**判讀規則**

- S3 ✅ → M1 不需要換軌流程，最省事。
- S3 ❌ 但 S4 ✅ → 主線就是 C+D；M1 必須做「進片暫停 ≤500ms + 快取」，並處理「使用者手動換字幕時的快取失效」。
- S4 ❌ → 先別做 M1，改用鏡像（讀原生 DOM 文字）先滿足單軌 + 另一軌翻譯的備案。
- S7 ❌ → TTML 時間軸與 `video.currentTime` 不同源，M1 需要全域位移校準（使用者可調）。

## 3.1 M0 結論（2026-12-04，實機）

1. **資料路徑成立**：`getTimedTextTrackList()` 可用（S1），但 track 物件不帶 URL（S3 恆不成立），必須走 C+D。
2. **快慢差兩個數量級**：已在物件圖裡的軌 4–17ms；需要換軌才解析的軌 **437ms** —— 500ms 暫停預算剛好卡在這條線上，換軌只能做一次並快取。
3. **頁面 fetch 不可用**：`www.netflix.com` 直接 fetch CDN 被 CORS/CSP 擋（`TypeError: Failed to fetch`）；bridge → service worker 兩軌皆 200、`text/xml`。這是架構上必須保留的一層。
4. **內容是 IMSC 文字軌**：65–69KB、無 bitmap（`images=0`），我們的 TTML parser 直接吃。
5. **同步用 `video.currentTime`**：player clock 量化約 250ms（樣本 731/990/1255ms 跳動），不能當基準；cue 起始時間與畫面內容一致。
6. **全螢幕與換集**：容器內掛載在真全螢幕下可見（S8）；換集時 movieId 與軌道清單都會換，M1 必須以 movieId 當快取/overlay 的閘門（S9 驗證）。

## 4. 本機已自動驗證（不需 Netflix）

| 項目 | 命令 | 結果 |
|---|---|---|
| 型別檢查 | `npx tsc --noEmit` | 0 errors |
| 單元測試 | `npx vitest run` | **47 passed / 6 files** — TTML（ms/tick/frame/body offset/ruby/image）、VTT（標籤/NOTE/CRLF）、CueIndex（長 cue 回掃、邊界）、物件圖 walker（cycle/depth/惡意 getter）、策略鏈（A/C+C/D/逾時還原） |
| 打包 | `node spike/scripts/build.mjs` | `harness.js` 21.8kb、`probe.js` 28.2kb |
| Manifest 檢查 | `node spike/scripts/check-extension.mjs` | 14 項全 PASS（MV3、world MAIN、document_start、無 eval、無 chrome.*、權限僅 netflix.com） |
| Harness E2E（Edge headless） | `node spike/scripts/e2e.mjs` | **13/13 PASS** — 模式 A 與 C+D 都能解析兩軌；t=2.0/4.5/7.5 文字正確；t=9.5 空白時兩行都隱藏；no-url 模式優雅降級；overlay 掛在播放器容器內 |
| 擴充注入實測 | `node spike/scripts/smoke-extension.mjs` | PASS — 載入未封裝擴充後在 `https://www.netflix.com/` 偵測到 `window.__twotrackProbe` |

截圖：`spike/artifacts/harness.png`（雙軌渲染，主軌在上、副軌較小）

## 5. 已知限制

- 圖形字幕（`smpte:image`）只會標記、不會渲染；M1 需決定是否畫 bitmap。
- 探針在 `/watch/` 以外的頁面只掛標記、不做事。
- 字幕檔可能達數百 KB，探針只回報大小與前 3 個 cue，不存全文。
- 換軌期間 Netflix 的原生字幕會短暫改變（探針不遮罩）。

## 6. 變更記錄

- **v0.3.0**：修正「fetch 不到字幕檔」。`S4` 已經拿到 CDN URL，但頁面 `fetch` 回 `TypeError: Failed to fetch`（CORS / connect-src）。新增 isolated 世界的 `bridge.js` + service worker `background.js`：MAIN → bridge → SW 以 host permission 抓取，繞過 CORS；`host_permissions` 增加 `*.nflxvideo.net`、`*.nflxso.net`。實測 robot.txt 走同一條路徑回 200。
- **v0.2.0**：修正「選單空白」。原因：`videoPlayer` 物件比 track list 與 `<video>` 早出現，v0.1.0 在 boot 時一次性掃描，掃到空清單就不再重試（你的報告裡 S2 是 fail，但 `tracks` 卻有 24 軌）。現在是 1.2 秒看門狗：軌道數變了才重建選單、影片出現才量時鐘、換集自動重掃；另加「重新掃描」按鈕。
- v0.1.0：初版。
