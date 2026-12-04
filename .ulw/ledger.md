# M0 ledger

| step | command | result |
|---|---|---|
| 型別 | `npx tsc --noEmit` | exit 0，無輸出 |
| 測試 | `npx vitest run` | 6 files / 47 tests passed（TTML/VTT/CueIndex/walker/probe-core/resolve） |
| 打包 | `node spike/scripts/build.mjs` | harness.js 21.8kb、probe.js 28.2kb、`build ok` |
| manifest | `node spike/scripts/check-extension.mjs` | 14 PASS，0 FAIL |
| e2e（Edge headless） | `node spike/scripts/e2e.mjs` | 19/19 PASS（含 probe 載入競態回歸：軌道延遲 2.5s 才到，選單仍自動填入），screenshot `spike/artifacts/harness.png`、`probe-race.png` |
| 擴充注入 | `node spike/scripts/smoke-extension.mjs` | PASS，`marker: {"version":"0.2.0","at":"/tw/"}`（重跑於 v0.2.0） |
| gate | `bash .ulw/verify.cmd` | 全綠（typecheck → tests → build → manifest） |
