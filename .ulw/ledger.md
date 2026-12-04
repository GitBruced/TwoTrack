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


## M1（WXT 骨架）

| step | command | result |
|---|---|---|
| typecheck | `npx wxt prepare && npx tsc --noEmit` | exit 0 |
| tests | `npx vitest run` | 10 files / 64 tests passed（含 pairing / settings / rpc） |
| build | `npx wxt build` | 4 entrypoints，`.output/chrome-mv3` 30.45 kB |
| manifest | `node scripts/check-extension.mjs` | 15 PASS（MAIN+isolated content、SW、popup、CDN 權限） |
| harness e2e | `node dev/e2e.mjs` | 13/13 PASS，`artifacts/m1-harness.png` |
| 實機 smoke | `node scripts/smoke-extension.mjs` | MAIN 注入 PASS、RPC 回 state、SW 註冊、popup 渲染 PASS |


## M2（韌性 / 可診斷 / 儲存）

| step | command | result |
|---|---|---|
| typecheck | `npx tsc --noEmit` | exit 0 |
| tests | `npx vitest run` | 15 files / 87 tests passed（+summary / cache-plan / notice / overlay） |
| build | `npx wxt build` | 產出正常 |
| manifest | `node scripts/check-extension.mjs` | 15 PASS |
| harness e2e | `node dev/e2e.mjs` | 15/15（含字級縮放、透明底） |
| 實機 | 待使用者按「下一集」 | ⬜ |
