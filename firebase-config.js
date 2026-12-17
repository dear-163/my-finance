/**
 * Firebase Web 公開設定檔（my-finance / WealthNote）
 * 已自動串接至 Firebase 專案：my-finance-12543031
 *
 * 資安提醒：
 * Firebase Web 設定屬於前端公開連線資訊（非私密金鑰），實際資料安全由
 * Firestore 安全規則（firestore.rules）、授權網域與 App Check 嚴格保護。
 * 切勿將後端 Admin SDK 私密金鑰（serviceAccountKey.json）寫入此檔案！
 */
window.firebaseConfig = {
  apiKey: "AIzaSyD3TlaiZMeH79ElmtYBrtViLoGHZAjap58",
  authDomain: "my-finance-12543031.firebaseapp.com",
  projectId: "my-finance-12543031",
  storageBucket: "my-finance-12543031.firebasestorage.app",
  messagingSenderId: "283467604647",
  appId: "1:283467604647:web:30228bf01dfb95e420b182"
};

// 選填：若已在 Firebase 主控台啟用 App Check（reCAPTCHA v3），請填入 Site Key
window.firebaseAppCheckSiteKey = "";

// 選填：正式上線之唯一官方網址（顯示於頁尾 N2 防詐公告，留空時自動顯示目前網域或 GitHub Pages 格式）
window.officialSiteLabel = "https://dear-163.github.io/my-finance/";
