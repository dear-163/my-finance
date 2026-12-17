# WealthNote — 個人資產與財務管理系統（`my-finance`）

免費、無廣告、以隱私為優先的個人記帳、資產配置與台股／ETF 投資績效管理 Web App。  
前端採純靜態架構部署於個人 GitHub Pages，後端使用個人 Firebase（Authentication Google 登入 + Cloud Firestore `asia-east1` 台灣區），每位使用者僅能存取自己的資料。

---

## 核心功能（v1.0 MVP P0）

1. **F1 10 秒快速記帳與月報**：右下角常駐「＋」按鈕，打開游標直達金額欄，必填僅「金額」與「類別」2 欄，3 次點擊內完成；支援支出、收入、轉帳、餘額調整、手機左滑操作、月報排行與 Firestore 離線記帳同步。
2. **F2 資產總覽與淨值走勢**：首頁嚴格精簡為 4 張核心卡片，即時計算 `淨資產 ＝ 資產總額 − 負債總額`（TWD），自動記錄每日淨值快照並繪製 1 個月／6 個月／1 年／全部走勢圖。
3. **F3 多帳戶與手動估值資產整合**：整合現金、活存、定存、外幣存款、證券交割戶、信用卡、信貸、房貸，以及儲蓄險／不動產等手動估值資產，依類型分組小計並支援封存與餘額調整稽核。
4. **F4 資產配置與再平衡試算**：提供「資產類別／幣別／市場／短中長期」4 種維度分析；目標比例合計須為 `100%` 方可儲存，超標偏離（預設 `±5%`）自動於首頁提醒並算出再平衡買賣金額（不推薦標的）。
5. **F5 台股／ETF 投資績效與公式追溯**：支援買進、賣出、現金股利、股票股利、分割／合併（移動平均成本法）；即時運算未實現損益、已實現損益、股利收入與 **資金加權年化報酬率（XIRR）**；點擊任一績效數字即可展開數學公式、現金流明細與 TWSE／TPEx 報價日期。
6. **N1–N10 信任與隱私保證**：無廣告、無第三方追蹤、只用 Google 登入、頁尾防詐公告、支援完整 JSON／CSV 匯出與一鍵刪除帳號及全部資料。

---

## 快速建立與部署步驟（對應課程簡報）

### 步驟 1：建立個人公開 GitHub Repo（`my-finance`）
1. 登入 `github.com` → 右上角 **＋** → **New repository**。
2. **Repository name** 填 `my-finance`（Description 可填「個人理財記帳系統」）。
3. 可見度選 **Public**（公開 Repo 才能免費啟用 GitHub Pages）、**Add README** 開啟 → 按 **Create repository**。
4. Clone 下來後將本專案所有檔案放入 `my-finance` 資料夾根目錄。

> **公開 Repo 資安守則**：
> - **可以放**：程式碼、規格書（`PRD.md`）、前端公開設定（`firebase-config.js`）、測試用的假資料。
> - **絕對不能放**：真實個人財務數據、個人機密資料、後端私密金鑰（如 Firebase Admin `serviceAccountKey.json`）。若私密金鑰曾誤推上公開 Repo，請立即至雲端主控台撤銷並換發新金鑰。

### 步驟 2：建立 Firebase 專案與 `firebase-config.js`
1. 打開 `https://console.firebase.google.com` 建立新專案 `my-finance`（關閉 Gemini 與 Google Analytics）。
2. 新增 **網頁 `</>`** 應用程式（暱稱 `my-finance`，不勾 Firebase 託管），選 **使用 `<script>` 標記**，複製 `firebaseConfig` 內容貼給 AI 並輸入「**幫我寫入 firebase-config.js**」（或直接填入根目錄 `firebase-config.js`）。
3. **Firestore Database** → 建立資料庫 → **Standard 版** → 位置選 **`asia-east1 (Taiwan)`** → 以正式版模式啟動 → 將本專案 [`firestore.rules`](./firestore.rules) 的規則貼到 Firestore「規則（Rules）」分頁並按 **發布**。
4. **Authentication** → 登入方式 → 啟用 **Google**（公開名稱填 `my-finance` 或指定名稱，選取支援 Gmail 後儲存）。
5. **Authentication → 設定 → 授權網域** → 新增：
   - `<你的GitHub帳號>.github.io`
   - `127.0.0.1`（本機 VS Code Live Server 測試用）

### 步驟 3：啟用 GitHub Pages 與每日收盤價排程（選用）
1. 於 GitHub Repo → **Settings → Pages** → Build and deployment 將 Source 設為 **GitHub Actions**（或 **Deploy from a branch: `main` / `/ (root)`** 皆相容）。
2. （選用，啟用每日 15:30 自動抓台股收盤價）於 Firebase 專案設定 → **服務帳戶 → 產生新的私密金鑰**（切勿放進專案資料夾！），將下載的 JSON 全文貼入 GitHub Repo → **Settings → Secrets and variables → Actions → New repository secret**，名稱設為 `FIREBASE_SERVICE_ACCOUNT`。

---

## 本機測試與績效驗算

- **本機開啟網頁**：使用 VS Code **Live Server** 開啟 `index.html`（網址 `http://127.0.0.1:5500/`），或執行 `python3 -m http.server 5500` 後瀏覽 `http://127.0.0.1:5500/`。尚未設定 Firebase 前可直接點擊登入頁「**本機離線預覽模式**」並至「設定」載入測試用假資料體驗全功能。
- **執行 10 組投資績效與 XIRR 自動驗算**：
  ```bash
  node tests/verify-portfolio.mjs
  ```
