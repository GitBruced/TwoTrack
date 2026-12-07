# 建置、驗證與發佈

> 這份文件收「怎麼產出、怎麼驗、怎麼出板」。產品決策與資料路徑見 [architecture.md](./architecture.md)。

## 產物佈局

`pnpm build` 產出的是**可以直接載入瀏覽器的資料夾**，不是單一檔案：

```
.output/
├─ chrome-mv3/                  ← unpacked，載入用
└─ twotrack-0.1.0-chrome.zip    ← pnpm zip 產生，上架用
```

**為什麼叫 `chrome-mv3`**：WXT 的輸出路徑規則是 `.output/<browser>-mv<manifestVersion>`，預設 `browser = chrome`、manifest v3。Edge 是 Chromium，吃**同一份**產物，不需要另外建（見 [WXT: Project Structure](https://wxt.dev/guide/essentials/project-structure)）。

| 指令 | 產物 | 用途 |
|---|---|---|
| `pnpm dev` | `.output/chrome-mv3-dev/`（HMR） | 開發，會自動開瀏覽器 |
| `pnpm build` | `.output/chrome-mv3/` | 載入未封裝、驗收 |
| `pnpm zip` | `.output/twotrack-<version>-chrome.zip` | Chrome Web Store／Edge Add-ons 上架 |
| `pnpm build -- --analyze` | 同上 + `stats.html` | 看 bundle 組成與大小 |
| `npx wxt build -b edge` | `.output/edge-mv3/` | 想分資料夾時用，內容與 chrome 相同 |
| `npx wxt build -b firefox` | `.output/firefox-mv2/` | 目前**不支援**（`world: 'MAIN'` 是 Chromium 111+；Firefox 要改用 `injectScript()`） |

想改輸出位置（例如 `dist/`）可在 `wxt.config.ts` 設 `outDir`（[WXT InlineConfig](https://wxt.dev/api/reference/wxt/interfaces/inlineconfig)），但沒有必要。

## 版本號只有一個來源

`package.json` 的 `version`。WXT 會寫進 manifest，也用在 zip 檔名 —— 不要在 `wxt.config.ts` 另外手寫。

> 歷史事故：先前在 `wxt.config.ts` 另寫版本，導致 manifest 0.1.0、zip 0.0.0 不一致。`scripts/set-version.mjs` 與 `release.bat` 都只改 `package.json`。

## 驗證

| 指令 | 範圍 |
|---|---|
| `pnpm typecheck` | `wxt prepare` + `tsc --noEmit` |
| `pnpm test` | vitest（jsdom），17 檔 / 96 tests |
| `pnpm check:extension` | 檢查 `.output/chrome-mv3` 的 manifest 與 bundle（16 項） |
| `pnpm build:dev` | 打包 `dev/` 假 player harness → `dev/harness.js` |
| `pnpm e2e` | Playwright（Edge headless）跑 harness，18 項 |
| `pnpm verify` | gate：typecheck → test → build → check:extension |

兩個容易踩的前置：

1. **`pnpm verify` 不含 `e2e` 也不含 `zip`**。e2e 需要真的瀏覽器，故意留在 gate 外；發板前手動跑一次。
2. **`pnpm e2e` 前要先 `pnpm build:dev`**。`dev/harness.js` 是產物且被 gitignore，沒先建置的話 `index.html` 會載不到腳本。另外 e2e 預設用 `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`，其他位置用 `TT_BROWSER=<exe 路徑>` 覆寫。截圖與 `m1-e2e.json` 會寫到 `artifacts/`。

`pnpm verify` 故意用 Node 腳本（`scripts/verify.mjs`）而不是 shell script：要讓 PowerShell、cmd、git-bash 跑出同一件事（Windows 上 `bash` 可能解析到 WSL 的 stub）。每個步驟都呼叫 package.json 的 script，一個步驟只有一份定義。

## 發佈

```
release.bat 0.1.0   # 或省略參數，由 git-cliff 依 conventional commits 推算
```

`release.bat` 依序：改 `package.json` 版本 → build + zip → git-cliff 產生 CHANGELOG → commit → 打 `v*` tag → push。

push tag 後由 `.github/workflows/release.yml` 接手（Node 22、pnpm 10）：`pnpm build && pnpm zip`，再用 git-cliff 從 tag 歷史產生 release notes，`gh release create` 附上 `.output/twotrack-*-chrome.zip`。不需要手動 dispatch —— tag 就是觸發點。

### 不上架商店：自架 CRX 通道

另一條獨立管道：自簽 CRX + 企業政策 + GitHub Pages 當 update server（免審查、免開發人員模式、可自動更新）。設計、金鑰與風險邊界見 [distribution.md](./distribution.md)。

```bash
release.bat 0.1.1     # 照舊打 tag；v* 另會觸發 .github/workflows/crx.yml 部署 Pages
pnpm crx:release -- --base-url https://gitbruced.github.io/TwoTrack   # 本機預覽 release/
```

產物在 `release/`，不上 GitHub Release；商店的 zip 流程不受影響。

