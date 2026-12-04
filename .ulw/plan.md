# M0 — 資料路徑可行性 spike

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
