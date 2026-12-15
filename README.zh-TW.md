<p align="center"><a href="README.md">English</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a></p>

<h1 align="center">Codex Token Used Panel</h1>
<p align="center"><strong>看懂 Token 用量，讓紀錄留在自己的電腦。</strong></p>
<p align="center">在 Codex 側邊面板比較專案、模型、快取命中率與預估生成速度。</p>
<p align="center"><a href="https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/latest">最新版本</a> · <a href="#安裝">安裝</a> · <a href="#開啟與使用">使用</a> · <a href="docs/generation-speed.md">計時原理</a> · <a href="PRIVACY.md">隱私</a></p>

<p align="center"><a href="docs/platform-support.md"><img src="docs/images/overview.svg" alt="MIT · Node.js 24+ · Windows · macOS (S7 disabled) · Local only"></a></p>

[![模擬 Codex 工作區，左側修改書目搜尋程式碼，右側開啟窄版 Local Token Usage 面板](docs/images/workspace.png)](docs/images/workspace.png)

在 Codex 右側分頁列選擇 **＋ → Local Token Usage**，就能一邊寫程式，一邊查看目前專案的用量。

*工作區為模擬畫面，專案與對話皆為虛構。右側面板使用正式外掛與合成資料渲染。此社群外掛與 OpenAI 無官方從屬或認證關係。*

## 能看出什麼

一個回合可能包含多次模型請求。面板可以看出輸入有多少命中快取、輸出有多少用於推理，以及哪些請求有足夠證據估算生成速度。同一個作業系統帳號與 Codex 資料目錄只需安裝一次，即可在支援的本機對話開啟。

- **比較專案**。宿主提供可靠的對話資料時，面板會嘗試選取對話開始時的工作目錄。可切換到 All projects 查看跨專案及歸檔紀錄。
- **檢視回合**。依本機日期與模型篩選，再展開個別請求，查閱來源、用量、計時與排除原因。
- **直接在 Codex 使用**。安裝後開啟面板不需要輸入提示詞、執行終端機指令、輸入 localhost 網址或另啟背景服務。可跟隨 Codex 主題，或指定亮色與深色。

<details>
<summary>檢視寬版深色與淺色面板、篩選和回合詳情</summary>

[![深色模式，合成資料顯示快取率與最近合格請求](docs/images/dashboard-dark.png)](docs/images/dashboard-dark.png)

[![淺色介面的篩選平均值](docs/images/dashboard-light.png)](docs/images/dashboard-light.png)

[![依專案、模型及日期篩選的回合詳情](docs/images/history.png)](docs/images/history.png)

</details>

<details>
<summary>並排檢視 Hybrid、Legacy S3 與窄面板</summary>

| Hybrid | Legacy S3 | 窄面板 |
|:---:|:---:|:---:|
| [![Hybrid](docs/images/hybrid.png)](docs/images/hybrid.png) | [![Legacy S3](docs/images/legacy.png)](docs/images/legacy.png) | [![Last 10 requests](docs/images/compact.png)](docs/images/compact.png) |

</details>

## 3.4.0 更新重點

新版在套用篩選前先核對 Guardian 自動審查請求。相容性警告會顯示可查詢的代碼，並區分資料不足與已確認的零用量。

從 3.2 升級的使用者也能讀取壓縮工作階段、重新檢查不完整的歷史紀錄，並核對自動審查用量。請參閱[歷次更新](CHANGELOG.md)、[升級步驟](docs/upgrading.md)與[安全政策](SECURITY.md)。

## 用量數字從哪裡來

Codex 會將結構化事件寫入本機一般與歸檔工作階段。外掛讀取支援的 `.jsonl` 和 Zstandard 壓縮的 `.jsonl.zst` 檔案。原始檔可能含對話文字。索引保留統計欄位、模型、時間、專案標籤、識別碼別名與配對證據，不保存對話全文，也不靠字數推算 Token。

1. 檢查事件結構、必要欄位與數值關係。優先使用逐筆請求紀錄，再核對舊格式的單次計數和符合條件的 Guardian 自動審查事件。
2. 跨來源核對請求身分，排除已辨認的重複及繼承資料，再依專案、日期、模型篩選本機索引。面板可展開回合與請求。
3. 另外依可靠的輸出和時間證據估算速度。有 Token 紀錄仍可能缺少有效計時。

### 數字看起來不完整時

資料正常但篩選後沒有符合項目時會顯示 **0**。資料涵蓋範圍不確定且沒有已確認用量時顯示 **N/A**。已確認的數值可能連同警告與上次檢查時間保留。按 **View details** 查看診斷代碼，若有 **Check again** 可重新檢查。也請核對篩選條件和各元件的版本。

Codex 日後可能調整格式，部分變動難以偵測。更新讀取器或解析器後，可重新索引仍存在且能驗證的資料。已刪除的紀錄與缺失的計時未必能復原。本機統計無法代表完整的伺服器用量、官方帳單或方案額度。

[資料來源](docs/data-sources.md) · [用量對帳](docs/usage-reconciliation.md) · [相容性](docs/compatibility.md) · [診斷代碼](docs/diagnostics.md)

## 隱私設計

外掛讀取本機工作階段檔案及可用的診斷計時資料，另建本機 SQLite 索引。它不會把歷史紀錄上傳至分析服務，也不會為統計發出模型請求。外掛沒有自己的遙測或雲端資料庫，無須額外帳號、監測訂閱、API Key 或 OAuth 授權。Codex 本身仍依其服務及資料政策運作。

專案末層名稱、模型、活動時間、數量及可關聯的識別碼別名仍可能洩露資訊。請保護索引，避免公開真實截圖。[讀取、保存與移除範圍](PRIVACY.md)

## 安裝

需要支援本機 Plugin 與 MCP Apps 的 Codex 桌面環境。安裝具備內建 SQLite 和 Zstandard 的 [Node.js 24 以上版本](https://nodejs.org/en/download)，確認桌面程式可找到 `node`。外掛本身不需要安裝 npm 套件。

| 平台 | 支援範圍 |
|---|---|
| Windows | 本機索引、兩種計算方式及符合條件的 S7。公開 ZIP 與 stdio 於隔離環境驗證，新建置的原生面板仍待實機確認。 |
| macOS | 採用相同 Node 架構，支援 S3、S6 和合格的分段恢復。S7 停用，原生面板仍待實機驗證。 |

[平台支援表](docs/platform-support.md) · [自動化執行結果](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/actions/workflows/ci.yml)

**直接從 GitHub 安裝**。先備妥 Git 與 [Codex CLI](https://developers.openai.com/codex/cli/)，在 PowerShell 或 macOS 終端機執行一次。若已有 `local-usage-v1`，請先查看[更新說明](docs/upgrading.md)。

```sh
node --version
codex plugin marketplace add 1nfin1t-sa/Codex-Token-Used-Panel --ref v3.4.0
codex plugin add usage-local-v1@local-usage-v1
codex plugin list --marketplace local-usage-v1
```

**下載 ZIP 安裝**。下載 [3.4.0 安裝包](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/codex-token-used-panel-3.4.0.zip) 及 [SHA256SUMS](https://github.com/1nfin1t-sa/Codex-Token-Used-Panel/releases/download/v3.4.0/SHA256SUMS)。Windows 可用 `Get-FileHash .\codex-token-used-panel-3.4.0.zip` 比對，macOS 可在下載目錄執行 `shasum -a 256 -c SHA256SUMS`。相符後[完整解壓](docs/installation.md#release-zip)到專用固定目錄，保留隱藏檔。開啟同時含 `.agents`、`plugins` 和安裝說明的目錄，執行下列指令。兩種來源擇一即可。

```sh
codex plugin marketplace add .
codex plugin add usage-local-v1@local-usage-v1
```

## 開啟與使用

1. 進入本機對話，在右側 New tab 按 **＋ → Local Token Usage**。若入口未出現，請在工作告一段落後重新開啟桌面程式。
2. 按右上角滑桿圖示進入 **Settings and help**，確認 **Panel 3.4.0 · Build 2** 及 **Speed engine 3.4.0**。首次建立索引可能需要一些時間。
3. 選擇 **Date**、**Model** 和 **Project**。要查看全部資料，請選 **All dates**、**All models** 及 **All projects**。宿主缺少可靠對話資訊時可手動選取專案。
4. 展開 **Turn history** 檢視各次請求。回合詳情包含該回合中落在日期或模型篩選範圍外的請求，頂部摘要仍依篩選條件計算。

若面板一直連線，先執行 `node -p "typeof require('node:sqlite').DatabaseSync"`，預期輸出 `function`。桌面程式的環境可能與終端機不同。確認 Node 安裝後重新開啟，再試 **Reconnect**。[介面導覽](docs/usage.md) · [疑難排解與常見問題](docs/troubleshooting.md)

## Token 計算

| 指標 | 定義 |
|---|---|
| Input | 包含快取輸入。未快取輸入 = 輸入 − 快取輸入。 |
| Cache hit rate | 快取輸入 ÷ 輸入 × 100%。輸入為零時顯示 N/A。 |
| Output | 包含推理輸出。非推理輸出 = 輸出 − 推理，可能含工具參數。 |
| Total | 預期為輸入 + 輸出。保留原始總量，若加總不符會警示。 |

兩個子集合都只計一次。上方 API Playground 範例有 86,220 個輸入 Token 和 4,888 個輸出 Token，合計 91,108 個 Token。工具只能反映本機可取得的紀錄，無法據此判斷帳單或剩餘訂閱額度。[計算與去重方式](docs/token-accounting.md)

## 生成速度

**預估 tokens/s = 合格輸出 Token 總數 ÷ 合格生成秒數**。輸出已含記錄中的推理。時間來自本機事件，可能受到串流緩衝影響，無法獨立量出伺服器解碼速度或預測文字顯示速度。

### Hybrid 與 Legacy S3

| 比較項目 | Hybrid（建議） | Legacy S3 |
|---|---|---|
| 適用情境 | 日常開發、多步驟任務 | 依相同 TTFT 定義比較首請求 |
| 首次請求 | 保留合格的 S3 | 從回合開始加上首個 Token 等待時間，到輸出終點 |
| 後續請求 | 具完整項目計時即可評估 | 不重複套用首請求的等待時間 |
| 工具生成 | 合格的 S3 或嚴格配對的 Windows S7 | 合格的第一筆工具呼叫能提供終點 |
| 涵蓋率 | 可能納入較多請求 | 通常較少 |

```text
Hybrid 每筆請求只選一種計時
S3 → S6 → Recovered S6 → S7 → Pending 或 N/A

合成範例 · Windows S7
[推理 1.5 秒]  空檔 0.5 秒  [工具參數生成 2.5 秒]  工具執行 6 秒
    計入          排除              計入                排除
160 輸出 Token ÷ 4 秒 = 40 t/s
```

S6 合併通過驗證的推理與訊息區間。Recovered S6 可在可信的上下文壓縮邊界前後，分段恢復合格請求。S7 僅適用於 Windows 完整配對的單一 `custom_tool_call`。增加樣本可能讓平均速度升高或降低。比較時請一起看涵蓋率。[公式、安全條件與計算範例](docs/generation-speed.md#hybrid-vs-legacy-s3)

### 三種速度模式

**Generation speed calculation** 決定每筆請求採用的計時證據。**Speed mode** 決定篩選範圍內哪些合格請求參與統計。

- **Latest request** 顯示最近的合格樣本。請留意樣本時間及略過的新請求數。
- **Last 10 requests** 使用最多十筆合格樣本。
- **Filtered average** 使用全部符合篩選條件的合格樣本，不受歷史分頁影響。

兩種平均均採總輸出除以總時間。設定頁列出請求與輸出 Token 涵蓋率。Pending 代表等待計時證據，N/A 表示目前沒有合格的估算。缺少計時仍會保留用量。[樣本選擇與完整回合條件](docs/generation-speed.md#speed-modes)

## 運作方式

Node stdio MCP Server 提供面板。按需啟動的 Worker 增量索引本機及歸檔紀錄，排除重複事件與子代理繼承資料，並核對計時證據。同一來源的面板共用索引。[資料來源](docs/data-sources.md) · [架構](docs/architecture.md) · [執行原始碼](plugins/usage-local-v1/)

## 更新與移除

切換版本前先關閉面板。固定標籤不會自行切到新版。可依下列指令移除舊外掛及專用 Marketplace，再從新標籤或新解壓目錄安裝。只想停用時可在 Plugins 停用外掛。[更新說明](docs/upgrading.md)

```sh
codex plugin remove usage-local-v1@local-usage-v1
codex plugin marketplace remove local-usage-v1
```

索引預設保留在 Windows 的 `%LOCALAPPDATA%\CodexUsageMonitor\data`，或 macOS 的 `~/Library/Application Support/CodexUsageMonitor/data`。自訂來源會另行分開。若要清除，請先退出所有相關程式，並依[儲存與移除說明](PRIVACY.md#storage-and-removal)只移除對應的監測工具資料目錄。保留 Codex 原始工作階段及日誌。

## 開發

在原始碼目錄使用 Node.js 24 以上版本。測試會在隔離目錄建立合成資料。封裝工具將安裝 ZIP 及 SHA256SUMS 寫入 `dist/`。

```sh
node --no-warnings --test "tests/synthetic/*.test.js"
node tools/package.js
```

[貢獻與展示圖產生方式](CONTRIBUTING.md) · [安全回報](SECURITY.md)

## 授權與致謝

採用 [MIT 授權](LICENSE)。以 falyx6851-byte 的 [codex-monitor](https://github.com/falyx6851-byte/codex-monitor) 為基礎，由 [1nfin1t-sa](https://github.com/1nfin1t-sa) 進行後續修改。[第三方聲明](THIRD_PARTY_NOTICES.md)
