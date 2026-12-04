# M1 — 雙軌自繪 MVP（WXT 骨架）

前提：M0 已證明資料路徑（C+D 4–437ms、SW fetch 200、IMSC 506/591 cues、全螢幕可見、換集可偵測）。
`spike/` 保持不動；M1 在根目錄長出正式結構。

- [x] 1. WXT 骨架 + manifest（world MAIN / host perms / popup / SW） → verify: `npx wxt build` → 30.45 kB，4 個入口
- [x] 2. `src/lib` 從 spike 搬遷 + 測試 → verify: `npx vitest run` → 10 files / 64 tests
- [x] 3. MAIN world RPC（state / resolve / clock）+ content 端 client → verify: `tests/lib/rpc.test.ts` 3 tests + smoke 實機 reply
- [x] 4. 雙軌 pipeline + overlay 接線 → verify: `node dev/e2e.mjs` → 13/13
- [x] 5. popup（兩格語言 / 開關 / 位移）+ background fetch → verify: manifest 15 checks + smoke popup PASS
- [x] 6. gate 全綠 → verify: `bash .ulw/verify.cmd` → typecheck 0 / 64 tests / build / 15 checks

## 架構邊界（不可妥協）

- MAIN world 只回傳純資料，不碰 DOM、不碰 extension API。
- content（isolated）擁有 overlay / 同步 / 設定；不得直接讀 `window.netflix`。
- background 只做 fetch（與未來的快取），不持有播放狀態。
- `src/lib` 必須能在 vitest（jsdom）單獨測試，不得 import `chrome.*`。

---

# M0（已封存）— 資料路徑可行性 spike

目標：在**不寫正式產品程式**的前提下，證明 Netflix 雙軌字幕的資料路徑成立，
並把「需要真人登入才能驗」的部分收斂成一支按鈕就吐報告的探針。

- [x] 1. 建 spike 骨架（TS strict + vitest + esbuild） → verify: `npx tsc --noEmit`
- [x] 2. TTML/VTT parser + CueIndex + 物件圖 walker + 四類 fixture → verify: `npx vitest run`
- [x] 3. harness（假 player + 真 `<video>`）在瀏覽器實測雙軌渲染與 seek → verify: `node spike/scripts/e2e.mjs`
- [x] 4. MV3 探針擴充（S1–S10 自動檢查 + JSON 匯出） → verify: `node spike/scripts/check-extension.mjs`
- [x] 5. REPORT 模板與操作步驟 → verify: `spike/REPORT.md` 章節齊

## 邊界

- S1–S10 中「即時 Netflix session」的欄位，只能由使用者在自己的 Chrome/Edge 載入 `spike/extension` 後產生。
- 其餘（parser 正確性、物件圖走訪、雙軌渲染、seek 同步、manifest 合法性）在本機自動驗證。
- 不動正式專案結構（`src/`、`entrypoints/` 等 M1 才建）。


---

# M2 — 韌性 / 可診斷 / 儲存（範圍：1+2+3，不含快捷鍵與上架文件）

- [x] 1. 圖形字幕降級（`isImageTrack` + notice） → verify: `tests/lib/summary.test.ts`、`notice.test.ts`
- [x] 2. 載入中提示（overlay notice 行） → verify: `tests/lib/overlay.test.ts`
- [x] 3. 音軌配對改用 `getAudioTrack()` → verify: `entrypoints/netflix-main.content.ts`
- [x] 4. popup 狀態面板（每軌 label / status / cues） → verify: `entrypoints/popup/main.ts`
- [x] 5. 快取改位元組 LRU（6 MB / 200 筆） → verify: `tests/lib/cache-plan.test.ts`
- [x] 6. 渲染優化（video 快取、style.disabled、cue 文字快取） → verify: `dev/e2e.mjs` 15/15
- [ ] 7. 換集實機驗證（需你在 Netflix 按「下一集」）
