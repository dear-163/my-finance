# 個人資產與財務管理系統 PRD（WealthNote）

更新日期：2026/12/16  
部署平台：GitHub Pages（`https://<GitHub帳號>.github.io/my-finance/`）  
後端服務：Firebase Authentication（Google 登入）、Cloud Firestore（`asia-east1` 台灣）、Firebase App Check  
主要語系與幣別：繁體中文、新台幣（`TWD`）為基準幣別

---

## 1. 產品概述

本產品是一個**免費、無廣告、以隱私為優先**的個人資產管理 Web App（代號 **WealthNote**）：以「快速記帳」為入口，以「資產配置」與「投資績效」為核心，前端以純靜態網頁部署於個人公開 GitHub Repository（`my-finance`）之 GitHub Pages，資料存放於個人專屬 Firebase 專案，透過 Firestore 安全規則確保每位使用者只能存取自己的資料。

### 產品目標
1. **記帳要快**：一筆支出從點擊右下角「＋」到儲存不超過 10 秒、3 次點擊。
2. **一頁看清全貌**：首頁最多 4 張卡片，一眼看清淨資產走勢、本月收支、資產配置比例與智慧提醒。
3. **績效算得對**：投資報酬率與 XIRR 全部由使用者的交易紀錄即時計算，不可手動竄改，每個數字皆可點開檢視計算公式、現金流與報價來源日期。
4. **資料只屬於自己**：不公開、不分享、不賣資料、不放廣告，支援完整匯出與一鍵刪除帳號資料。

### 非目標（不在範圍內）
- 不提供個股推薦、投資建議或代操。
- 不提供下單、轉帳、入金等金流功能，亦不索取網銀或券商密碼。
- 不串接銀行／券商開放 API 自動抓帳。
- 不做社群、排行榜或公開分享資產頁。

---

## 2. MVP（v1.0 P0）功能需求與驗收條件

所有金額一律以**整數最小單位**儲存與運算（`TWD`、`JPY` 為元；`USD` 為分），避免浮點數誤差。

### F1 記帳（P0）
**使用者故事**：身為使用者，我想在 10 秒內記下一筆收支，月底能看到錢花在哪些類別。
- **快速新增**：必填只有「金額」與「類別」2 欄；日期預設今天、帳戶預設上次使用的帳戶；備註與標籤為選填並預設收合。
- **交易類型**：`支出 (expense)`、`收入 (income)`、`轉帳 (transfer)`（帳戶間移轉，不計入月報收支）、`餘額調整 (adjust)`。
- **預設分類**：
  - 支出：`飲食`、`交通`、`居住`、`日用`、`娛樂`、`醫療`、`教育`、`保險`、`其他`
  - 收入：`薪資`、`獎金`、`投資收益`、`其他`
  - 可新增、改名、排序、封存；**已使用於交易紀錄的分類不可刪除**。
- **交易列表与月報**：依月份顯示，可依類別、帳戶、類型、關鍵字篩選，支援編輯與刪除；月報顯示本月收入、支出、結餘、與上月比較、類別支出排行與佔比。
- **離線可記帳**：啟用 Firestore 離線快取與本機備援，恢復連線後自動同步且無重複。

**驗收條件**：
- [x] 從首頁按右下角「＋」到儲存完成不超過 3 次點擊（點「＋」→ 輸入金額並點選類別 → 點儲存）。
- [x] 轉帳不影響月報收支，但轉出與轉入帳戶餘額正確增減。
- [x] 離線模式下新增多筆交易，恢復網路後自動同步且不重複。

### F2 資產總覽（P0）
**使用者故事**：身為使用者，我想打開首頁就知道目前總資產、負債與淨資產。
- **資產類型**：現金、活存、定存、外幣存款、股票、ETF、基金、儲蓄型保險、不動產、其他。
- **負債類型**：信用卡、信用貸款、房貸、其他。
- **淨資產計算**：`淨資產 ＝ 資產總額 − 負債總額`（統一換算為 TWD 顯示，外幣標示匯率與匯率日期）。
- **每日淨值快照**：當日首次開啟或資產變動時寫入 `snapshots/{yyyymmdd}`，繪製近 1 個月／6 個月／1 年／全部的淨值走勢圖。

**驗收條件**：
- [x] 首頁同時顯示淨資產、較上月變化金額與百分比、各資產類型小計。
- [x] 刪除或新增一筆交易後，首頁數字立即於 1 秒內更新。

### F3 帳戶管理（P0）
**使用者故事**：身為擁有多家銀行與券商的使用者，我想把所有帳戶整合在同一處。
- **帳戶屬性**：名稱、機構（自由輸入）、類型、幣別、期初餘額、是否計入淨資產、短期／中期／長期用途標記（`short` / `mid` / `long`）、封存狀態。
- **餘額公式**：`目前餘額 ＝ 期初餘額 ＋ 該帳戶所有收支／轉帳／餘額調整交易`；實際餘額不符時以「餘額調整」自動產生調整交易並保留稽核紀錄。
- **無市場報價資產**：支援新增不動產、儲蓄型保險、手動估值基金等資產項目。

**驗收條件**：
- [x] 可建立至少 50 個帳戶，列表依資產／負債類型分組並顯示小計，支援封存與解封。

### F4 資產配置（P0）
**使用者故事**：身為投資人，我想知道資產在股票、現金、債券／穩健資產等類別的比例，以及離目標差多少。
- **配置檢視維度**：資產類別、幣別、市場（台股／ETF／國內現金／外幣海外）、短期／中期／長期。
- **目標比例與再平衡**：設定目標配置比例（合計須為 `100%`）與偏離提醒門檻（預設 `5` 個百分點）；系統計算實際比例、偏離百分點，以及再平衡需買入（`+`）或賣出（`−`）的金額（只算金額，不推薦標的）。

**驗收條件**：
- [x] 目標比例合計不等於 `100%` 時無法儲存並明確提示差額。
- [x] 任一類別偏離超過設定門檻（預設 5 個百分點）時，首頁顯示提醒。

### F5 投資績效（P0）
**使用者故事**：身為投資人，我想看到真實的報酬率，且每個數字都能驗證公式與出處。
- **交易紀錄**：買進 (`buy`)、賣出 (`sell`)、現金股利 (`cashDividend`)、股票股利 (`stockDividend`)、分割／合併 (`split`)，含手續費 (`fee`) 與證交稅 (`tax`)。
- **成本計算**：v1.0 採用**移動平均成本法（Moving Average Cost）**，持股數量與成本一律由 `trades` 即時推導，不另存靜態欄位。
- **績效指標**：未實現損益、已實現損益、累計股利收入、總報酬率、**資金加權年化報酬率（XIRR）**。
- **XIRR 定義**（$r$ 為使所有現金流折現總和為 0 的年化報酬率，$C_i$ 為第 $i$ 筆現金流，$d_i$ 為其日期，$d_0$ 為第一筆日期）：

$$\sum_{i=0}^{n} \frac{C_i}{(1+r)^{(d_i - d_0)/365}} = 0$$

- **報價來源與時效**：台股與 ETF 以證交所（TWSE）／櫃買中心（TPEx）每日收盤價計算，每個市值旁標示「資料日期與來源」；超過 1 個交易日未更新時顯示「價格可能過期」警示。
- **可追溯性**：點擊任一績效數字，展開計算公式、參與計算的現金流明細與報價日期。

**驗收條件**：
- [x] 以 10 組人工驗算案例（含現金股利、股票股利、分割、部分賣出）自動化比對，報酬率與 XIRR 誤差皆小於 `0.01` 個百分點。
- [x] 使用者無法手動輸入或修改報酬率，只能新增／編輯交易紀錄。

---

## 3. 硬性限制與非功能需求（N1–N10）

| 編號 | 需求重點 | 實作規範 |
| --- | --- | --- |
| **N1** | 無廣告與無追蹤 | 不嵌入廣告 SDK、導購或聯盟連結；不載入 Google Analytics 等第三方追蹤腳本 |
| **N2** | 防詐騙與不碰金流 | 不提供入金／下單／轉帳；不索取網銀或券商密碼；**僅使用 Google 帳號登入**；頁尾固定公告唯一官方網址與防詐聲明 |
| **N3** | 績效可驗證、不誇大 | 績效完全由交易紀錄即時運算且不可手改；點擊任何績效指標可展開公式與現金流來源 |
| **N4** | 報價附來源與時間 | 收盤價源自 TWSE / TPEx OpenAPI；標示資料日期；逾 1 個交易日顯示過期警示；抓取失敗保留舊值日期、絕不捏造新價 |
| **N5** | 資料預設且永遠私人 | 無公開分享頁；Firestore 安全規則僅允許本人 (`request.auth.uid == uid`) 讀寫；公開 Repo 僅放程式碼與前端公開設定，絕不放私密金鑰或真實個資 |
| **N6** | 最小化蒐集、可匯出刪除 | 支援 JSON / CSV 完整匯出；提供一鍵刪除雲端與本機全部資料及帳號；預留 Firebase App Check 防護 |
| **N7** | 極簡易用好閱讀 | 記帳必填僅 2 欄；首頁最多 4 張卡片；字級 ≥ 16px；千分位格式化；正負號搭配台股（紅漲綠跌）／國際（綠漲紅跌）配色切換 |
| **N8** | 輕量高效能 | 純靜態 HTML/CSS/JS 按需渲染，無龐大打包負擔，4G 網路極速載入 |
| **N9** | 手機優先與 PWA | RWD 手機底部 5 項導覽列／桌機左側欄；支援 PWA 安裝與 Firestore 離線快取 |
| **N10** | 個資法遵與無障礙 | 登入頁揭露《個人資料保護法》告知事項；色彩對比符合 WCAG 2.1 AA；全面防範 XSS（禁止以 `innerHTML` 插入使用者輸入） |

---

## 4. 系統架構與公開 Repo 資安規範

- **前端架構**：純前端 HTML5 + CSS3 + Vanilla JavaScript（ES6+）+ Apache ECharts（圖表）+ Firebase 官方 JS SDK（CDN 載入），搭配根目錄 `firebase-config.js`，無需本地編譯即可於 VS Code Live Server (`127.0.0.1`) 測試並直接部署於 GitHub Pages。
- **路由設計**：採用 Hash Router（`#/login`、`#/`、`#/transactions`、`#/accounts`、`#/allocation`、`#/portfolio`、`#/settings`），避免 GitHub Pages 重新整理時出現 404。
- **每日收盤價排程**：透過 `.github/workflows/update-prices.yml` 與 `scripts/fetch-prices.mjs` 於週一至週五台灣時間 15:30（UTC 07:30）抓取 TWSE / TPEx 收盤價與臺銀匯率，使用存於 GitHub Secrets 的 `FIREBASE_SERVICE_ACCOUNT` 寫入 Firestore 公用唯讀集合 `marketPrices/{symbol}` 與 `fxRates/{pair}`，無須升級 Blaze 付費方案。
- **公開 Repo 資安原則**：
  - **可以放**：程式碼、規格書（`PRD.md`）、前端公開的 Firebase Web 設定（`firebase-config.js`，受 Firestore Rules、授權網域與 App Check 保護）、測試用假資料。
  - **絕對不能放**：真實個人財務資料、個人機密個資、後端私密金鑰（如 Firebase Admin Service Account JSON 私鑰）。若私密金鑰不慎推上公開 Repo，必須立即撤銷（Revoke）並重新產生新金鑰。

---

## 5. Firestore 資料模型

| 集合路徑 | 主要欄位 | 權限與說明 |
| --- | --- | --- |
| `users/{uid}` | `displayName`, `baseCurrency`, `createdAt`, `lastActiveAt`, `settings` | 本人讀寫；使用者偏好設定 |
| `users/{uid}/accounts/{accountId}` | `name`, `institution`, `type`, `currency`, `openingBalance`, `includeInNetWorth`, `horizon`, `archived` | 本人讀寫；銀行、現金、券商、信用卡、貸款帳戶 |
| `users/{uid}/categories/{categoryId}` | `name`, `kind`, `icon`, `order`, `archived` | 本人讀寫；收支分類 |
| `users/{uid}/transactions/{txId}` | `type`, `amount` (int), `currency`, `accountId`, `toAccountId`, `categoryId`, `date` (Timestamp), `dateStr`, `note`, `tags`, `createdAt`, `updatedAt` | 本人讀寫（寫入驗證整數金額與時間戳） |
| `users/{uid}/trades/{tradeId}` | `accountId`, `symbol`, `name`, `assetClass`, `market`, `side`, `quantity`, `price`, `fee`, `tax`, `date`, `note` | 本人讀寫；投資交易紀錄 |
| `users/{uid}/assets/{assetId}` | `type`, `name`, `value` (int), `currency`, `horizon`, `valuedAt` | 本人讀寫；不動產、儲蓄險等手動估值資產 |
| `users/{uid}/allocationTargets/default` | `targets` (類別→百分比), `driftThreshold` | 本人讀寫；目標資產配置 |
| `users/{uid}/snapshots/{yyyymmdd}` | `netWorth`, `assets`, `liabilities`, `byClass`, `updatedAt` | 本人讀寫；每日淨值快照 |
| `marketPrices/{symbol}` | `name`, `close`, `priceDate`, `source`, `fetchedAt` | 登入者唯讀，僅 GitHub Actions (Admin SDK) 可寫入 |
| `fxRates/{pair}` | `rate`, `rateDate`, `source`, `fetchedAt` | 登入者唯讀，僅 GitHub Actions (Admin SDK) 可寫入 |
