# 自架 CRX 發佈通道

> 這條路是「不上架商店」的第二條發佈管道：自簽 CRX + 企業政策 + 自架 update server。
> 一般建置與商店發佈見 [build.md](./build.md)；產品決策見 [architecture.md](./architecture.md)。

## 為什麼要有它

商店上架要 US$5、每次發版送審，且開發期反覆安裝會撞到「載入未封裝」的開發人員模式提示。自架通道換到的是：

| 得到 | 代價 |
|---|---|
| 免審查、私鑰在手即可發版 | 一把私鑰要保管，掉了等於換 ID |
| 開機即在、無開發人員模式提示 | Chrome/Edge 會顯示「受你的組織管理」 |
| 幾小時內自動更新 | 需要一台 HTTPS 靜態主機，且 CRX 的 MIME type 必須正確 |
| 同一份產物同時服務 Chrome 與 Edge | 只適用「寫了政策的機器」，不是公開可安裝 |

## 技術選型（已定案）

| 項目 | 選定 | 替代方案 | 理由 |
|---|---|---|---|
| 打包器 | `chrome.exe --pack-extension` | `msedge.exe` | 兩者輸出同一個 ID（實測 158.x）；要換用 `TT_BROWSER` 覆寫即可 |
| 金鑰格式 | RSA 2048，PKCS#8 PEM | 首次打包由瀏覽器自動產生 | 自己產才能放在 repo 外、自己備份 |
| 金鑰位置 | `%LOCALAPPDATA%\TwoTrack\signing\twotrack.pem`（`TT_KEY_PATH` 可覆寫） | repo 內 `signing/` | 不進 git、不進雲端同步資料夾 |
| ID 綁定 | `wxt.config.ts` 的 `manifest.key`（公鑰 base64，可公開） | 每次由 pem 推導但不寫進 manifest | 讓「載入未封裝」與「CRX 安裝」共用同一 ID，`chrome.storage` 不會因換安裝方式歸零 |
| `update_url` | 只在 `pnpm crx:release` 時由 `TT_UPDATE_URL` 注入 | 固定寫進 manifest | 商店版／開發版不該去輪詢自架端點 |
| codebase 檔名 | 帶版本：`twotrack-<version>.crx` | 固定 `twotrack.crx` 覆蓋 | CDN 邊緣快取可能給舊檔；換檔名讓快取失效與版本號一致 |
| 發佈主機 | **GitHub Pages**（repo 已 public）`https://gitbruced.github.io/TwoTrack/` | Cloudflare Pages、Tailscale Serve | 零額外帳號、與 tag 同步；MIME 風險見下 |
| 發佈方式 | tag `v*` 觸發 `.github/workflows/crx.yml` | 本機 `pnpm crx:release` + 手動上傳 | tag 即發版，與 GitHub Release 同一個觸發點 |
| CI 打包環境 | `windows-latest`（runner 自帶 Chrome） | 在 CI 自己實作 CRX3 簽章 | 簽章路徑全專案只有一份實作，且已在本機實測 |
| 金鑰進 CI | repo secret `TT_CRX_KEY`（pem 內容） | 只能在本機打包 | 外洩面只有 secret，且不落檔進 repo |
| 政策檔 | 生成物 `release/policy-chrome.reg`、`policy-edge.reg` + tracked 安裝器 `deploy/install-policy.ps1` | 手寫死 ID 的 `.reg` 進 git | ID 只有一個來源；通用安裝器執行時讀線上 `update.xml`，不會漂移 |

## 政策檔放哪裡（`deploy/` 的由來）

| 候選 | 用途 | 結論 |
|---|---|---|
| `bin/win64/` | 通常是編譯出來的二進位（本專案沒有原生建置） | 不適用：這裡的東西不是 build 產物 |
| `scripts/` | Node 建置工具，由 `pnpm <script>` 呼叫（verify、check-extension、crx） | 不放：它是「產生產物」的程式，不該同時是「裝到機器上」的東西 |
| `cmd/` | Windows batch 慣例 | 不放：不需要多一層呼叫，且 PowerShell 才有 `Invoke-WebRequest` 與機碼操作 |
| **`deploy/`** | 要拿到使用者機器上執行的部署腳本 | **選它**：與 `release/`（生成物）分離，README 的安裝段落有唯一入口 |

所以政策檔分兩層：

- **`deploy/install-policy.ps1`**（進 git）：不寫死 ID。執行時從 `-BaseUrl` 抓 `update.xml` 取 `appid`，寫入對應瀏覽器的 forcelist；`-Remove` 清掉所有指向同一個 `update.xml` 的殘留（含換金鑰後的舊 ID）。`-Browser Chrome|Edge|Both`，預設 Chrome。
- **`release/policy-chrome.reg`、`release/policy-edge.reg`**（生成物，不進 git）：離線／雙擊用，ID 與 URL 由 `scripts/crx.mjs` 在當次發版寫入。兩個瀏覽器各一份，互不污染。

## 身分：金鑰、ID 與信任邊界

- **ID 推導**：`sha256(SPKI DER)` 取前 16 bytes，每個 nibble 映射到 `a..p`。金鑰不變 → ID 不變。
  本專案目前 ID：`nfgnnjgmnoagnhpkefleemaepikefcmn`。
- **簽章不是信任鏈**：CRX 沒有 CA、沒有吊銷機制。Chrome 只驗兩件事——CRX 的公鑰能驗過簽章，且該公鑰的 hash 等於它預期的 ID。也就是說簽章保證「是同一把鑰匙」，**要不要裝由政策那行決定**。
- **金鑰外流的風險邊界**：

| 洩漏範圍 | 後果 |
|---|---|
| 只有 `.pem` | 可造出同 ID 的惡意 CRX，但送不到任何機器（Chrome 只從政策指定的 `update_url` 下載，且驗 TLS） |
| `.pem` + 發佈站寫入權（或該網域有效憑證） | 能對所有寫了該 ID 政策的機器推送惡意更新 |

  沒有吊銷：外流只能換鑰匙 → 換 ID → 重寫政策，舊 ID 從政策移除的瞬間會被卸載。

## 產物佈局

`pnpm crx:release -- --base-url https://<host>` 產生 `release/`（已 gitignore）；整個目錄就是 Pages 的網站根：

```
release/
├─ twotrack-<version>.crx   ← codebase 指過來
├─ update.xml               ← 輪詢點：appid + 版本 + codebase
├─ policy-chrome.reg        ← Chrome 政策（雙擊，需管理員）
├─ policy-edge.reg          ← Edge 政策（同上）
└─ _headers                 ← Cloudflare/Netlify 用；GitHub Pages 忽略它

deploy/
└─ install-policy.ps1       ← 通用安裝器（tracked），執行時讀線上 update.xml
```

`.pem` 與 `release/` 都不進 git；`.output/` 那套（unpacked、zip）不受影響。

## Runbook

### 一次性設定

```bash
# 1. 產生簽章金鑰，把印出的 base64 貼進 wxt.config.ts 的 EXTENSION_KEY
pnpm crx:keygen                    # 已存在會拒絕，除非 --force（換 ID）

# 2. 金鑰進 CI（內容是整個 pem，含 BEGIN/END 行）
gh secret set TT_CRX_KEY < "$LOCALAPPDATA/TwoTrack/signing/twotrack.pem"

# 3. （已完成）Pages 來源 = GitHub Actions
gh api -X POST repos/GitBruced/TwoTrack/pages -f build_type=workflow

# 4. （已完成）讓 tag 也能部署：github-pages 環境預設只允許 main 分支，
#    tag 推上去會被 "Tag ... is not allowed to deploy to github-pages" 擋掉
TOKEN=$(gh auth token)
curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" \
  -d '{"name":"v*","type":"tag"}' \
  "https://api.github.com/repos/GitBruced/TwoTrack/environments/github-pages/deployment-branch-policies"
```

可選：`gh variable set CRX_BASE_URL --body https://<自訂網域>` 覆寫 workflow 內預設的 base URL。

### 每次發版

```bash
release.bat 0.1.1      # 改 package.json 版本 → commit → tag v0.1.1 → push
# tag 推上去後 crx.yml：windows-latest 打包簽章 → artifact → ubuntu 部署 Pages
```

本機驗證同一份產物（不上傳）：

```bash
pnpm crx:release -- --base-url https://gitbruced.github.io/TwoTrack
```

### 上機

```powershell
# 管理員 PowerShell；預設 BaseUrl 就是 Pages 網址
.\deploy\install-policy.ps1                       # 只有 Chrome
.\deploy\install-policy.ps1 -Browser Both         # Chrome + Edge
.\deploy\install-policy.ps1 -Remove -Browser Both # 卸載（政策移除 → 擴充被移除）
```

離線就雙擊 `release/policy-chrome.reg` 或 `policy-edge.reg`（等價，但 ID 是當次發版寫死的）。

驗證：

1. `curl -sI https://gitbruced.github.io/TwoTrack/twotrack-<ver>.crx` → 看 `content-type`，以及有沒有 `x-content-type-options: nosniff`。
2. `chrome://policy`（或 `edge://policy`）→ 重新載入政策 → `ExtensionInstallForcelist` 狀態 OK（這裡就會暴露 update.xml 或 MIME 的問題）。
3. `chrome://extensions` → 出現 TwoTrack，ID 等於上面那串，標示「由你的組織安裝」。
4. 開 Netflix，確認 overlay 正常。
5. 發下一版後等幾小時（或重啟瀏覽器）看版本是否自動跳上去。

## GitHub Pages 的 CRX MIME（已實測，可用）

政策安裝要求 CRX 以 `Content-Type: application/x-chrome-extension` 回應，否則**政策會被處理但靜默不裝**（[Microsoft troubleshooting](https://learn.microsoft.com/en-us/troubleshoot/microsoft-edge/development/self-host-extension-deploy)）。

原本的疑慮是 Pages 不能自訂 header。2026-12-07 對部署後的檔案實測，Pages 的 MIME 表本來就認得 `.crx`：

```
GET https://gitbruced.github.io/TwoTrack/twotrack-0.1.0.crx
HTTP/1.1 200 OK
Content-Type: application/x-chrome-extension
Cache-Control: max-age=600
（無 x-content-type-options: nosniff）
```

同一次也驗了部署產物是這把金鑰簽的：`Cr24` magic + header 內含金鑰 ID bytes。**所以這條路不需要 Cloudflare 之類的 header 控制。**

只有換 host 時才需要重新確認這一項：

| 主機 | base-url | 備註 |
|---|---|---|
| **GitHub Pages**（目前） | `https://gitbruced.github.io/TwoTrack` | 實測 MIME 正確；`Cache-Control: max-age=600` 由 Pages 決定 |
| Cloudflare Pages | `https://<project>.pages.dev` | 需要產物裡的 `_headers` 指定 MIME（已在 `release/` 內） |
| Tailscale Serve | `https://home.degu-likert.ts.net/twotrack` | 只有 tailnet 內且節點在線時才更新 |

## Windows 實測結論（Edge 158，個人機，2026-12）

| 做法 | 結果 |
|---|---|
| `ExtensionInstallForcelist`（強制安裝） | ✗ `[BLOCKED]`：未 join AD／Entra 的機器只允許商店來源 |
| 網址列貼上 `.crx` | ✗ `CRX_REQUIRED_PROOF_MISSING`：貼網址沒有 referrer |
| 從允許來源的頁面點連結安裝（`ExtensionInstallSources` + `ExtensionInstallAllowlist`） | **✓ 成功**：裝好可用，之後版本更新走 `update_url` |
| 已安裝副本自動更新 | **✓ 實測**：`update.xml` 升到 0.2.0 後，重啟 Edge 即自動變成 0.2.0 |

**關鍵是 referrer。** `ExtensionInstallSources` 比對的是「觸發安裝那一頁的 origin」，不是 CRX 的來源；所以 `release/install.html` 上放了一顆真正的 `<a href>`，必須從那一頁點。Chrome DevRel 在 chromium-extensions 的原話：*"we are checking the origin that triggered the install, not the origin you are installing from"*。

流程（個人機）：

1. `deploy/install-policy.ps1 -Browser Edge`（預設 `-Mode Click`），或雙擊 `policy-edge.reg`
2. 重啟瀏覽器 → `edge://policy` 確認 `ExtensionInstallSources`、`ExtensionInstallAllowlist` 都 OK
3. 開 `<BaseUrl>/install.html` → 按「安裝」→ 出現新增擴充功能提示 → 完成
4. 之後的版本更新不用再點，瀏覽器自己走 `update_url`

`-Mode Force`（forcelist）留給受管理裝置：AD／Entra join，或 Chrome 註冊 Chrome Enterprise Core。個人機用 Force 只會得到 `[BLOCKED]` 與「此裝置不受您的組織管理」錯誤列。

實作細節（都已在程式裡）：

- 清單政策的**值名稱必須是數字**（`1`、`2`、…）。用 extension ID 當名稱會被忽略，`edge://policy` 顯示成空清單 `[]`。
- 來源樣式用 `https://gitbruced.github.io/TwoTrack/*`（比整站更窄）；頁面與 CRX 都在同一路徑下。
- `scripts/crx.mjs` 產生 `policy-*.reg`（Sources + Allowlist）與 `install.html`；`deploy/install-policy.ps1` 的 `-Remove` 三條政策一起清。

參考討論：[chromium-extensions 討論串](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/hx00nL6tA10)（referrer 規則）、[jfagerberg](https://jfagerberg.me/blog/2022-06-21-self-host-chrome-extension)、[Plasmo 源碼分析](https://www.plasmo.com/blog/posts/crx-required-proof-missing)。

## 已知成本／限制

- **ID 變更一次**：這個 commit 之後 manifest 帶 `key`，先前「載入未封裝」的實例（路徑 hash ID）要移除重載，`chrome.storage` 設定會重置一次。
- 移除 `ExtensionInstallForcelist` 的瞬間，該 ID 會被自動卸載（政策強制安裝不可由使用者停用）。
- 更新檢查是小時級排程，但**重啟瀏覽器就會立刻觸發一次**（2026-12-08 實測 0.1.0 → 0.2.0）。
- 只對「寫了政策」的機器有效，不是給公眾下載的通道。

## 未納入

- 商店上架（Chrome Web Store／Edge Add-ons）走 `release.bat` + `.github/workflows/release.yml`，與本通道互不相干。
- Firefox 需 AMO 簽章，且目前產物在 Firefox 不能跑（見 build.md）。
- 金鑰輪替的自動化：目前是 `crx:keygen --force` 後手動改 `EXTENSION_KEY` 與政策。
