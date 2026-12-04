# M0 ledger

| step | command | result |
|---|---|---|
| 型別 | `npx tsc --noEmit` | exit 0，無輸出 |
| 測試 | `npx vitest run` | 6 files / 47 tests passed（TTML/VTT/CueIndex/walker/probe-core/resolve） |
| 打包 | `node spike/scripts/build.mjs` | harness.js 21.8kb、probe.js 28.2kb、`build ok` |
| manifest | `node spike/scripts/check-extension.mjs` | 14 PASS，0 FAIL |
| e2e（Edge headless） | `node spike/scripts/e2e.mjs` | 13/13 PASS，screenshot `spike/artifacts/harness.png` |
| 擴充注入 | `node spike/scripts/smoke-extension.mjs` | PASS，`marker: {"version":"0.1.0","at":"/tw/"}` |
| gate | `bash .ulw/verify.cmd` | 全綠（typecheck → tests → build → manifest） |
