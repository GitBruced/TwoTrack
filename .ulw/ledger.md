# M0 ledger

| step | command | result |
|---|---|---|
| 型別 | `npx tsc --noEmit` | exit 0，無輸出 |
| 測試 | `npx vitest run` | 7 files / 51 tests passed（TTML/VTT/CueIndex/walker/probe-core/resolve/net） |
| 打包 | `node spike/scripts/build.mjs` | harness.js 21.8kb、probe.js 35.8kb、bridge.js、background.js、`build ok` |
| manifest | `node spike/scripts/check-extension.mjs` | 16 PASS，0 FAIL（含 CDN host permission、SW、bridge） |
| e2e（Edge headless） | `node spike/scripts/e2e.mjs` | 19/19 PASS（含 probe 載入競態回歸：軌道延遲 2.5s 才到，選單仍自動填入），screenshot `spike/artifacts/harness.png`、`probe-race.png` |
| 擴充注入 | `node spike/scripts/smoke-extension.mjs` | PASS，`marker: {"version":"0.3.0","at":"/tw/"}`、bridge ping PASS、SW fetch robots.txt 200/3773B |
| gate | `bash .ulw/verify.cmd` | 全綠（typecheck → tests → build → manifest） |
