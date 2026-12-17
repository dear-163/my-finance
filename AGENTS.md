# AGENTS.md — 個人資產與財務管理系統（WealthNote）專案規範

## 技術規定
- 純前端 HTML / CSS / JavaScript，不依賴前端打包框架即可直接執行，部署於個人 GitHub Pages（`my-finance`）
- Firebase 使用官方 CDN 載入，前端 Web 設定獨立存放於根目錄 `firebase-config.js`
- 圖表採用 Apache ECharts 官方 CDN，路由採用 Hash Router（`#/...`）避免 GitHub Pages 重新整理 404
- 身分驗證採用 Firebase Authentication（**僅限 Google 帳號登入**，符合 PRD N2 規範）
- 個人財務資料儲存於 Cloud Firestore `users/{uid}` 子集合，並啟用 Firestore 離線快取（搭配 `localStorage` 前綴 `"wn_"` 作為本機偏好與離線預覽隔離儲存）
- 所有金額一律以**整數最小單位**儲存與計算（`TWD`、`JPY` 為整數元；`USD` 為整數分），嚴禁浮點數金額直接相加減
- 投資績效計算邏輯獨立於純函式模組 `portfolio-engine.js`，報酬率與 XIRR 僅由 `trades` 即時推算，禁止提供手動修改報酬率欄位
- 嚴禁使用 `innerHTML` 插入任何使用者輸入字串，一律使用 `textContent` 與 DOM API 建立節點以防範 XSS
- 介面為繁體中文、RWD 手機優先（底部導覽列＋右下角常駐「＋」記帳鈕）、支援深淺色主題與台股紅漲綠跌配色切換

## 資安與公開 Repo 禁止事項
- 公開 GitHub Repo 僅能放置程式碼、`PRD.md`、前端公開設定（`firebase-config.js`）與測試用假資料
- **嚴禁**將真實個人財務數據、個人機密資料或任何後端私密金鑰（如 Firebase Admin SDK `serviceAccountKey.json`）寫入或提交至倉庫
- 不植入任何廣告、導購連結或第三方追蹤腳本（如 Google Analytics）
- 不自行執行 `git commit` 或 `git push`
- 不修改或刪除此專案資料夾以外的檔案
