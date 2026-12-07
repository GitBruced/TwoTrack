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
| 政策安裝 | 腳本產生 `install-policy.ps1` / `.reg` | 手寫登錄檔 | ID 與 URL 只從一個來源（腳本）產生，不可能打錯 |
| 自動化 | v1 只做本機腳本（CI 留 phase 2） | GitHub Actions 打包 | 私鑰進 CI 就多一個外洩面；自用不需要 |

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

`pnpm crx:release -- --base-url https://<host>` 產生 `release/`（已 gitignore）：

```
release/
├─ twotrack-<version>.crx   ← 上傳到主機，codebase 指過來
├─ update.xml               ← 輪詢點：版本號 + codebase；update_url 指這裡
├─ _headers                 ← Cloudflare Pages / Netlify 用：crx 的 MIME、xml 的快取
├─ twotrack-policy.reg      ← 手動雙擊（或匯入）用
└─ install-policy.ps1       ← 管理員執行；加 -Edge 同時掛 Edge，-Remove 卸載
```

`.pem` 與 `release/` 都不進 git；`.output/` 那套（unpacked、zip）不受影響。

## Runbook

```bash
# 1. 一次性：產生簽章金鑰，把印出的 base64 貼進 wxt.config.ts 的 EXTENSION_KEY
pnpm crx:keygen            # 已存在則拒絕，除非 --force（換 ID）

# 2. 每次發版：build → 打包 → 產生 release/
pnpm crx:release -- --base-url https://twotrack.pages.dev

# 3. 上傳 release/ 到主機（Cloudflare Pages 例）
wrangler pages deploy release --project-name twotrack

# 4. 先驗 MIME，再上政策（順序反了會白等）
curl -sI https://twotrack.pages.dev/twotrack-0.1.0.crx | grep -i content-type
#    要 application/x-chrome-extension

# 5. 管理員 PowerShell
.\release\install-policy.ps1           # Chrome
.\release\install-policy.ps1 -Edge     # 連 Edge 一起
```

驗證：

1. `chrome://policy` → 重新載入政策 → `ExtensionInstallForcelist` 狀態 OK（這裡就會暴露 update.xml 或 MIME 的問題）。
2. `chrome://extensions` → 出現 TwoTrack，ID 等於上面那串，且顯示「由你的組織安裝」。
3. 開 Netflix，確認 overlay 正常。
4. 發 0.1.1 後：`chrome://extensions` 等幾小時（或重開瀏覽器）看版本是否自己跳上去。
5. 卸載：`.\release\install-policy.ps1 -Remove`。

## 主機選型（未定案，三選一）

`--base-url` 就是這台的網址；CRX 必須以 `Content-Type: application/x-chrome-extension` 回應，否則政策流程會「處理成功但靜默不裝」（[Edge 的說明](https://learn.microsoft.com/en-us/troubleshoot/microsoft-edge/development/self-host-extension-deploy)；Chrome 自己的 [host-on-linux](https://developer.chrome.com/docs/extensions/how-to/distribute/host-on-linux) 對 link 安裝較寬鬆，但政策流程以 MIME 為準）。

| 主機 | base-url | 限制 |
|---|---|---|
| **Cloudflare Pages**（建議） | `https://twotrack.pages.dev` | 免費、repo 可私有、`_headers` 可指定 MIME |
| GitHub Pages | `https://gitbruced.github.io/twotrack-dist` | free 方案**不支援私有 repo 的 Pages**；另開 public dist repo；MIME 大概 `application/octet-stream`，需實測 |
| Tailscale Serve | `https://home.degu-likert.ts.net/twotrack` | 免第三方、憑證公開信任；只有 tailnet 內且節點在線時才更新 |

## 已知成本／限制

- **ID 變更一次**：這個 commit 之後 manifest 帶 `key`，先前「載入未封裝」的實例（路徑 hash ID）要移除重載，`chrome.storage` 設定會重置一次。
- 移除 `ExtensionInstallForcelist` 的瞬間，該 ID 會被自動卸載（政策強制安裝不可由使用者停用）。
- 更新檢查吃 24 小時級別的排程；急著驗就重啟瀏覽器。
- 只對「寫了政策」的機器有效，不是給公眾下載的通道。

## 未納入（phase 2）

- GitHub Actions：repo secret 放 `.pem` → tag 觸發 → 打包並發佈到 Pages。
- Edge Add-ons 上架；Firefox 需 AMO 簽章（且目前產物在 Firefox 不能跑，見 build.md）。
