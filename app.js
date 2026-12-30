(function () {
  "use strict";

  const Engine = window.WealthEngine;

  const LOCAL_KEYS = Object.freeze({
    previewMode: "wn_preview_mode",
    previewData: "wn_preview_data_v1",
    lastAccountId: "wn_last_account_id",
    theme: "wn_pref_theme",
    gainScheme: "wn_pref_gain_scheme",
    dismissOnboarding: "wn_dismiss_onboarding",
    privacyMask: "wn_privacy_mask"
  });

  const DEFAULT_CATEGORIES = Object.freeze([
    { id: "cat_exp_food", name: "飲食", kind: "expense", icon: "🍱", order: 1, archived: false },
    { id: "cat_exp_transport", name: "交通", kind: "expense", icon: "🚆", order: 2, archived: false },
    { id: "cat_exp_housing", name: "居住", kind: "expense", icon: "🏠", order: 3, archived: false },
    { id: "cat_exp_daily", name: "日用", kind: "expense", icon: "🧻", order: 4, archived: false },
    { id: "cat_exp_fun", name: "娛樂", kind: "expense", icon: "🎮", order: 5, archived: false },
    { id: "cat_exp_medical", name: "醫療", kind: "expense", icon: "🏥", order: 6, archived: false },
    { id: "cat_exp_edu", name: "教育", kind: "expense", icon: "📚", order: 7, archived: false },
    { id: "cat_exp_insure", name: "保險", kind: "expense", icon: "🛡️", order: 8, archived: false },
    { id: "cat_exp_other", name: "其他", kind: "expense", icon: "📦", order: 9, archived: false },
    { id: "cat_inc_salary", name: "薪資", kind: "income", icon: "💰", order: 1, archived: false },
    { id: "cat_inc_bonus", name: "獎金", kind: "income", icon: "🎉", order: 2, archived: false },
    { id: "cat_inc_invest", name: "投資收益", kind: "income", icon: "📈", order: 3, archived: false },
    { id: "cat_inc_other", name: "其他", kind: "income", icon: "📥", order: 4, archived: false }
  ]);

  const ACCOUNT_TYPE_LABELS = Object.freeze({
    checking: "銀行活存",
    cash: "現金／錢包",
    deposit: "銀行定存",
    fx: "外幣存款",
    brokerage: "證券交割戶",
    crypto_wallet: "加密貨幣錢包／交易所",
    other_asset: "其他資產帳戶",
    credit_card: "信用卡",
    loan: "信用貸款",
    mortgage: "房屋貸款",
    other_liability: "其他負債"
  });

  const MANUAL_ASSET_LABELS = Object.freeze({
    bond: "債券／債券部位",
    crypto: "加密貨幣現貨／冷錢包",
    insurance: "儲蓄型保險",
    property: "不動產",
    fund: "未上市櫃基金／其他投資",
    other: "其他資產"
  });

  const HORIZON_LABELS = Object.freeze({
    short: "短期（1年內）",
    mid: "中期（1–5年）",
    long: "長期（5年以上）"
  });

  const SYMBOL_NAMES = Object.freeze({
    "0050": "元大台灣50",
    "006208": "富邦台50",
    "0056": "元大高股息",
    "00878": "國泰永續高股息",
    "00713": "元大台灣高息低波",
    "00679B": "元大美債20年",
    "00687B": "國泰20年美債",
    "00937B": "群益ESG投等債20+",
    "2330": "台積電",
    "2317": "鴻海",
    "2454": "聯發科",
    "2881": "富邦金",
    "2882": "國泰金",
    "2412": "中華電",
    "MU": "美光 Micron",
    "NVDA": "NVIDIA",
    "AAPL": "Apple",
    "BTC": "比特幣 Bitcoin",
    "ETH": "以太幣 Ethereum",
    "SOL": "Solana"
  });

  const state = {
    mode: "unauthenticated", // "unauthenticated" | "cloud" | "local"
    firebaseConfigured: false,
    auth: null,
    db: null,
    user: null,
    unsubscribers: [],
    pendingWritesCount: 0,
    isOnline: navigator.onLine,

    route: "/",
    nwRange: "30",
    txMonth: getTaipeiTodayStr().slice(0, 7),
    budgetMonth: getTaipeiTodayStr().slice(0, 7),
    dividendYear: Number(getTaipeiTodayStr().slice(0, 4)),
    quickTxType: "expense",
    quickTxCategoryId: "cat_exp_food",
    tradeSide: "buy",
    allocDimension: "class",
    manageCatKind: "expense",
    showArchivedAccounts: false,
    concentrationThresholdPct: 20,

    // 核心資料集合
    accounts: [],
    categories: [],
    transactions: [],
    trades: [],
    assets: [],
    budgets: {},
    recurringRules: [],
    quickTemplates: [],
    goals: [],
    allocationTargets: {
      targets: { equity: 50, bond: 15, crypto: 5, cash: 15, fx: 5, other: 10 },
      driftThreshold: 5
    },
    snapshots: [],
    marketPrices: {},
    fxRates: Object.assign({}, Engine.DEFAULT_FX_RATES),

    // 偏好設定
    theme: localStorage.getItem(LOCAL_KEYS.theme) || "system",
    gainScheme: localStorage.getItem(LOCAL_KEYS.gainScheme) || "tw",
    onboardingDismissed: localStorage.getItem(LOCAL_KEYS.dismissOnboarding) === "1",
    privacyMask: localStorage.getItem(LOCAL_KEYS.privacyMask) === "1",

    // CSV 匯入暫存
    csvImportState: {
      headers: [],
      rows: [],
      candidates: []
    },

    // LiveMonitor 即時行情狀態
    marketMonitor: {
      symbol: "BTC",
      interval: "1m",
      marketType: "crypto",
      klines: [],
      ws: null,
      lastWsRenderMs: 0,
      sourceLabel: "",
      latestPriceUsd: 0,
      latestPriceTwd: 0,
      changePct: 0,
      quoteTimeStr: ""
    },

    // ECharts 實例快取
    charts: {},
    snapshotTimer: null,
    recurringProcessing: false,

    // 組合最佳化（Markowitz MPT）狀態
    optState: {
      lookbackDays: 180,
      rfPct: 1.5,
      loading: false,
      historyCache: {},
      result: null
    },

    // 股息與稅務試算狀態
    taxDivState: {
      taxRate: 0.12,
      yieldOverrides: {}
    }
  };

  /* ==================== 工具函式（嚴格防範 XSS，不使用 innerHTML 插入資料） ==================== */
  function getTaipeiTodayStr() {
    try {
      const fmt = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Taipei",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      });
      return fmt.format(new Date());
    } catch (_) {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function shiftMonthStr(yyyyMm, deltaMonths) {
    const parts = yyyyMm.split("-");
    const y = Number(parts[0]);
    const m = Number(parts[1]) - 1 + deltaMonths;
    const d = new Date(Date.UTC(y, m, 1));
    const ny = d.getUTCFullYear();
    const nm = String(d.getUTCMonth() + 1).padStart(2, "0");
    return ny + "-" + nm;
  }

  function shiftDateStr(yyyyMmDd, deltaDays) {
    const parts = String(yyyyMmDd || "").slice(0, 10).split("-");
    const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + deltaDays));
    return d.toISOString().slice(0, 10);
  }

  function genId(prefix) {
    return (
      prefix +
      "_" +
      Date.now().toString(36) +
      "_" +
      Math.random().toString(36).slice(2, 8)
    );
  }

  function formatTwd(amountInt, withSign) {
    if (state.privacyMask) {
      return withSign && Number(amountInt) < 0 ? "-NT$ •••••" : "NT$ •••••";
    }
    const rounded = Math.round(Number(amountInt) || 0);
    const absStr = Math.abs(rounded).toLocaleString("zh-TW");
    if (withSign) {
      if (rounded > 0) return "+NT$ " + absStr;
      if (rounded < 0) return "-NT$ " + absStr;
      return "NT$ 0";
    }
    return (rounded < 0 ? "-NT$ " : "NT$ ") + absStr;
  }

  function formatMinorCurrency(minorAmt, currency) {
    const cur = currency || "TWD";
    if (state.privacyMask) {
      if (cur === "USD") return "US$ •••••";
      if (cur === "EUR") return "€ •••••";
      if (cur === "JPY") return "¥ •••••";
      return "NT$ •••••";
    }
    const major = Engine.fromMinorUnits(minorAmt, cur);
    if (cur === "USD") {
      const absStr = Math.abs(major).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
      return (major < 0 ? "-US$ " : "US$ ") + absStr;
    }
    if (cur === "EUR") {
      const absStr = Math.abs(major).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
      return (major < 0 ? "-€ " : "€ ") + absStr;
    }
    if (cur === "JPY") {
      return (major < 0 ? "-¥ " : "¥ ") + Math.abs(Math.round(major)).toLocaleString("zh-TW");
    }
    return formatTwd(major, false);
  }

  function formatPct(pctNum, withSign) {
    if (pctNum === null || pctNum === undefined || !Number.isFinite(pctNum)) return "--";
    const fixed = Math.abs(pctNum).toFixed(2) + "%";
    if (withSign) {
      if (pctNum > 0) return "+" + fixed;
      if (pctNum < 0) return "-" + fixed;
      return "0.00%";
    }
    return (pctNum < 0 ? "-" : "") + fixed;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        const val = attrs[k];
        if (val === undefined || val === null || val === false) return;
        if (k === "className") {
          node.className = val;
        } else if (k === "textContent") {
          node.textContent = String(val);
        } else if (k === "dataset") {
          Object.keys(val).forEach(function (dk) {
            node.dataset[dk] = String(val[dk]);
          });
        } else if (k.indexOf("on") === 0 && typeof val === "function") {
          node.addEventListener(k.slice(2).toLowerCase(), val);
        } else if (val === true) {
          node.setAttribute(k, "");
        } else {
          node.setAttribute(k, String(val));
        }
      });
    }
    if (children !== undefined && children !== null) {
      const arr = Array.isArray(children) ? children : [children];
      arr.forEach(function (child) {
        if (child === null || child === undefined || child === false) return;
        if (typeof child === "string" || typeof child === "number") {
          node.appendChild(document.createTextNode(String(child)));
        } else {
          node.appendChild(child);
        }
      });
    }
    return node;
  }

  function clearNode(node) {
    while (node && node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    const banner = document.getElementById("toast-banner");
    if (!banner) return;
    banner.textContent = msg;
    banner.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      banner.hidden = true;
    }, 3200);
  }

  /* ==================== 主題、配色與官方網址顯示 ==================== */
  function applyPreferences() {
    const root = document.documentElement;
    if (state.theme === "light" || state.theme === "dark") {
      root.setAttribute("data-theme", state.theme);
    } else {
      root.removeAttribute("data-theme");
    }
    root.setAttribute("data-gain-scheme", state.gainScheme === "intl" ? "intl" : "tw");

    const schemeSel = document.getElementById("pref-color-scheme");
    if (schemeSel) schemeSel.value = state.gainScheme;
    const themeSel = document.getElementById("pref-theme");
    if (themeSel) themeSel.value = state.theme;

    const privBtn = document.getElementById("btn-privacy-toggle");
    if (privBtn) {
      privBtn.textContent = state.privacyMask ? "🙈 顯示金額" : "👁️ 隱藏金額";
      privBtn.setAttribute("aria-pressed", state.privacyMask ? "true" : "false");
    }
  }

  function initFooterOfficialUrl() {
    const codeEl = document.getElementById("footer-official-url");
    if (!codeEl) return;
    const customLabel = typeof window.officialSiteLabel === "string" ? window.officialSiteLabel.trim() : "";
    if (customLabel) {
      codeEl.textContent = customLabel;
    } else if (window.location.hostname.endsWith(".github.io")) {
      codeEl.textContent = window.location.origin + window.location.pathname;
    } else {
      codeEl.textContent = window.location.origin + window.location.pathname + "（正式部署為 https://<GitHub帳號>.github.io/my-finance/）";
    }
  }

  /* ==================== Firebase 初始化與離線預覽切換 ==================== */
  function resolveFirebaseConfig() {
    const cfg =
      window.firebaseConfig ||
      // eslint-disable-next-line no-undef
      (typeof firebaseConfig !== "undefined" ? firebaseConfig : null);
    if (!cfg || typeof cfg !== "object") return null;
    if (!cfg.apiKey || cfg.apiKey === "YOUR_API_KEY" || cfg.apiKey.indexOf("YOUR_") === 0) {
      return null;
    }
    if (!cfg.projectId) return null;
    return cfg;
  }

  function updateSyncStatusBadge() {
    const badge = document.getElementById("sync-status-badge");
    if (!badge) return;

    if (state.mode === "local") {
      badge.textContent = "本機離線預覽（不上傳）";
      badge.className = "status-pill status-pill--offline";
      return;
    }
    if (state.mode !== "cloud") {
      badge.textContent = state.firebaseConfigured ? "尚未登入" : "待設定 Firebase";
      badge.className = "status-pill";
      return;
    }
    if (!state.isOnline) {
      badge.textContent =
        state.pendingWritesCount > 0
          ? "離線記帳中（待同步 " + state.pendingWritesCount + "）"
          : "離線快取模式";
      badge.className = "status-pill status-pill--offline";
    } else if (state.pendingWritesCount > 0) {
      badge.textContent = "雲端同步中…";
      badge.className = "status-pill status-pill--offline";
    } else {
      badge.textContent = "Firestore 已同步";
      badge.className = "status-pill status-pill--online";
    }
  }

  function initFirebase() {
    const cfg = resolveFirebaseConfig();
    const notice = document.getElementById("firebase-setup-notice");

    if (!cfg || typeof window.firebase === "undefined") {
      state.firebaseConfigured = false;
      if (notice) notice.hidden = false;
      if (localStorage.getItem(LOCAL_KEYS.previewMode) === "1") {
        enterLocalPreviewMode(false);
      } else {
        setAuthMode("unauthenticated");
      }
      return;
    }

    state.firebaseConfigured = true;
    if (notice) notice.hidden = true;

    try {
      if (!window.firebase.apps || window.firebase.apps.length === 0) {
        window.firebase.initializeApp(cfg);
      }

      if (
        typeof window.firebaseAppCheckSiteKey === "string" &&
        window.firebaseAppCheckSiteKey.trim() &&
        typeof window.firebase.appCheck === "function"
      ) {
        try {
          const appCheck = window.firebase.appCheck();
          appCheck.activate(window.firebaseAppCheckSiteKey.trim(), true);
        } catch (err) {
          console.warn("App Check 初始化略過：", err);
        }
      }

      state.auth = window.firebase.auth();
      state.db = window.firebase.firestore();

      // 啟用 Firestore 離線持久化快取（F1：飛航模式下可記帳，恢復網路後自動同步）
      state.db
        .enablePersistence({ synchronizeTabs: true })
        .catch(function (err) {
          console.warn("Firestore 離線快取提示：", err && err.code);
        });

      state.auth.onAuthStateChanged(function (fbUser) {
        if (fbUser) {
          localStorage.removeItem(LOCAL_KEYS.previewMode);
          state.user = {
            uid: fbUser.uid,
            displayName: fbUser.displayName || fbUser.email || "Google 使用者",
            email: fbUser.email || ""
          };
          setAuthMode("cloud");
          subscribeCloudData(fbUser.uid);
        } else if (localStorage.getItem(LOCAL_KEYS.previewMode) === "1") {
          enterLocalPreviewMode(false);
        } else {
          teardownCloudListeners();
          state.user = null;
          setAuthMode("unauthenticated");
        }
      });
    } catch (err) {
      console.error("Firebase 初始化錯誤：", err);
      state.firebaseConfigured = false;
      if (notice) notice.hidden = false;
      setAuthMode("unauthenticated");
    }
  }

  function teardownCloudListeners() {
    state.unsubscribers.forEach(function (unsub) {
      if (typeof unsub === "function") unsub();
    });
    state.unsubscribers = [];
    state.pendingWritesCount = 0;
  }

  function setAuthMode(mode) {
    state.mode = mode;
    const isAuthed = mode === "cloud" || mode === "local";

    const sidebar = document.getElementById("desktop-sidebar");
    const bottomNav = document.getElementById("mobile-bottom-nav");
    const fab = document.getElementById("fab-quick-tx");
    const logoutBtn = document.getElementById("btn-topbar-logout");
    const userBadge = document.getElementById("user-display-badge");
    const privacyBtn = document.getElementById("btn-privacy-toggle");

    if (sidebar) sidebar.hidden = !isAuthed;
    if (bottomNav) bottomNav.hidden = !isAuthed;
    if (fab) fab.hidden = !isAuthed;
    if (logoutBtn) logoutBtn.hidden = !isAuthed;
    if (privacyBtn) privacyBtn.hidden = !isAuthed;

    if (userBadge) {
      if (isAuthed && state.user) {
        userBadge.textContent = state.user.displayName;
        userBadge.hidden = false;
      } else {
        userBadge.hidden = true;
      }
    }

    updateSyncStatusBadge();

    if (!isAuthed) {
      if (window.location.hash !== "#/login") {
        window.location.hash = "#/login";
      }
      handleRouteChange();
      if (!state.initialQuotesFetched) {
        state.initialQuotesFetched = true;
        refreshLiveCryptoAndFxQuotes(false);
      }
    } else {
      if (!window.location.hash || window.location.hash === "#/login") {
        window.location.hash = "#/";
      }
      handleRouteChange();
      if (!state.initialQuotesFetched) {
        state.initialQuotesFetched = true;
        refreshLiveCryptoAndFxQuotes(false);
      }
    }
  }

  /* ==================== 本機離線預覽儲存層 ==================== */
  function readLocalStore() {
    try {
      const raw = localStorage.getItem(LOCAL_KEYS.previewData);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (_) {
      // ignore corrupted storage
    }
    return null;
  }

  function saveLocalStore() {
    if (state.mode !== "local") return;
    const payload = {
      accounts: state.accounts,
      categories: state.categories,
      transactions: state.transactions,
      trades: state.trades,
      assets: state.assets,
      budgets: state.budgets,
      recurringRules: state.recurringRules,
      quickTemplates: state.quickTemplates,
      goals: state.goals,
      allocationTargets: state.allocationTargets,
      snapshots: state.snapshots,
      marketPrices: state.marketPrices,
      fxRates: state.fxRates
    };
    localStorage.setItem(LOCAL_KEYS.previewData, JSON.stringify(payload));
  }

  function enterLocalPreviewMode(showMsg) {
    teardownCloudListeners();
    localStorage.setItem(LOCAL_KEYS.previewMode, "1");
    state.user = {
      uid: "local_preview",
      displayName: "本機預覽使用者",
      email: ""
    };

    const existing = readLocalStore();
    if (existing) {
      state.accounts = Array.isArray(existing.accounts) ? existing.accounts : [];
      state.categories = Array.isArray(existing.categories) && existing.categories.length
        ? existing.categories
        : DEFAULT_CATEGORIES.slice();
      state.transactions = Array.isArray(existing.transactions) ? existing.transactions : [];
      state.trades = Array.isArray(existing.trades) ? existing.trades : [];
      state.assets = Array.isArray(existing.assets) ? existing.assets : [];
      state.budgets = existing.budgets && typeof existing.budgets === "object" ? existing.budgets : {};
      state.recurringRules = Array.isArray(existing.recurringRules) ? existing.recurringRules : [];
      state.quickTemplates = Array.isArray(existing.quickTemplates) ? existing.quickTemplates : getDefaultQuickTemplates();
      state.goals = Array.isArray(existing.goals) ? existing.goals : [];
      state.allocationTargets = existing.allocationTargets || {
        targets: { equity: 60, cash: 20, fx: 10, other: 10 },
        driftThreshold: 5
      };
      state.snapshots = Array.isArray(existing.snapshots) ? existing.snapshots : [];
      state.marketPrices = existing.marketPrices || {};
      state.fxRates = Object.assign({}, Engine.DEFAULT_FX_RATES, existing.fxRates || {});
    } else {
      state.categories = DEFAULT_CATEGORIES.slice();
      state.accounts = [
        {
          id: "acc_default_cash",
          name: "日常現金錢包",
          institution: "現金",
          type: "cash",
          currency: "TWD",
          openingBalance: 0,
          includeInNetWorth: true,
          horizon: "short",
          archived: false
        }
      ];
      state.transactions = [];
      state.trades = [];
      state.assets = [];
      state.budgets = {};
      state.recurringRules = [];
      state.quickTemplates = getDefaultQuickTemplates();
      state.goals = [];
      state.snapshots = [];
      state.marketPrices = {};
      state.fxRates = Object.assign({}, Engine.DEFAULT_FX_RATES);
      saveLocalStore();
    }

    setAuthMode("local");
    processDueRecurringRules();
    renderAll();
    if (showMsg !== false) {
      showToast("已進入本機離線預覽模式（資料僅存於此瀏覽器）");
    }
  }

  /* ==================== Cloud Firestore 即時訂閱與預設初始化 ==================== */
  function subscribeCloudData(uid) {
    teardownCloudListeners();
    const userRef = state.db.collection("users").doc(uid);

    // 更新最後活躍時間與基本資料
    userRef
      .set(
        {
          displayName: state.user.displayName,
          baseCurrency: "TWD",
          lastActiveAt: window.firebase.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      )
      .catch(function () {});

    const pendingMap = {};
    function trackPending(key, snap) {
      pendingMap[key] = snap.metadata && snap.metadata.hasPendingWrites ? 1 : 0;
      state.pendingWritesCount = Object.keys(pendingMap).reduce(function (acc, k) {
        return acc + pendingMap[k];
      }, 0);
      updateSyncStatusBadge();
    }

    // 1. Categories
    state.unsubscribers.push(
      userRef.collection("categories").onSnapshot({ includeMetadataChanges: true }, function (snap) {
        trackPending("categories", snap);
        if (snap.empty) {
          seedDefaultCloudCategories(userRef);
          return;
        }
        state.categories = snap.docs
          .map(function (d) {
            return Object.assign({ id: d.id }, d.data());
          })
          .sort(function (a, b) {
            return (Number(a.order) || 0) - (Number(b.order) || 0);
          });
        renderAll();
      })
    );

    // 2. Accounts
    state.unsubscribers.push(
      userRef.collection("accounts").onSnapshot({ includeMetadataChanges: true }, function (snap) {
        trackPending("accounts", snap);
        if (snap.empty) {
          userRef
            .collection("accounts")
            .doc("acc_default_cash")
            .set({
              name: "日常現金錢包",
              institution: "現金",
              type: "cash",
              currency: "TWD",
              openingBalance: 0,
              includeInNetWorth: true,
              horizon: "short",
              archived: false
            })
            .catch(function () {});
          return;
        }
        state.accounts = snap.docs.map(function (d) {
          return Object.assign({ id: d.id }, d.data());
        });
        renderAll();
      })
    );

    const cloudSnapReady = { tx: false, trades: false };
    function maybeAutoSeedReviewerData() {
      if (!cloudSnapReady.tx || !cloudSnapReady.trades || state.autoSeededReport) return;
      const emailLower = state.user && state.user.email ? state.user.email.toLowerCase() : "";
      if (
        emailLower === "willy117@gmail.com" &&
        state.transactions.length === 0 &&
        state.trades.length === 0
      ) {
        state.autoSeededReport = true;
        seedReportTestData(true);
      }
    }

    // 3. Transactions
    state.unsubscribers.push(
      userRef
        .collection("transactions")
        .orderBy("date", "desc")
        .onSnapshot({ includeMetadataChanges: true }, function (snap) {
          trackPending("transactions", snap);
          state.transactions = snap.docs.map(function (d) {
            const raw = d.data();
            let dateStr = raw.dateStr || "";
            if (!dateStr && raw.date && typeof raw.date.toDate === "function") {
              dateStr = raw.date.toDate().toISOString().slice(0, 10);
            }
            return Object.assign({ id: d.id }, raw, { dateStr: dateStr });
          });
          cloudSnapReady.tx = !snap.metadata.fromCache;
          renderAll();
          maybeAutoSeedReviewerData();
        })
    );

    // 4. Trades
    state.unsubscribers.push(
      userRef.collection("trades").onSnapshot({ includeMetadataChanges: true }, function (snap) {
        trackPending("trades", snap);
        state.trades = snap.docs.map(function (d) {
          return Object.assign({ id: d.id }, d.data());
        });
        cloudSnapReady.trades = !snap.metadata.fromCache;
        renderAll();
        maybeAutoSeedReviewerData();
        if (!state.initialQuotesFetched && state.trades.length > 0) {
          state.initialQuotesFetched = true;
          refreshLiveCryptoAndFxQuotes(false);
        }
      })
    );

    // 5. Manual Assets
    state.unsubscribers.push(
      userRef.collection("assets").onSnapshot({ includeMetadataChanges: true }, function (snap) {
        trackPending("assets", snap);
        state.assets = snap.docs.map(function (d) {
          return Object.assign({ id: d.id }, d.data());
        });
        renderAll();
      })
    );

    // 6. Allocation Targets
    state.unsubscribers.push(
      userRef
        .collection("allocationTargets")
        .doc("default")
        .onSnapshot({ includeMetadataChanges: true }, function (docSnap) {
          trackPending("alloc", docSnap);
          if (docSnap.exists) {
            const d = docSnap.data();
            state.allocationTargets = {
              targets: d.targets || { equity: 60, cash: 20, fx: 10, other: 10 },
              driftThreshold: Number(d.driftThreshold) || 5
            };
          }
          renderAll();
        })
    );

    // 7. Snapshots
    state.unsubscribers.push(
      userRef.collection("snapshots").onSnapshot(function (snap) {
        state.snapshots = snap.docs
          .map(function (d) {
            return Object.assign({ id: d.id }, d.data());
          })
          .sort(function (a, b) {
            return String(a.id).localeCompare(String(b.id));
          });
        renderHomeDashboard();
      })
    );

    // 8. Budgets, Recurring Rules, Goals (v1.1)
    state.unsubscribers.push(
      userRef.collection("budgets").onSnapshot(function (snap) {
        const bMap = {};
        snap.docs.forEach(function (d) {
          bMap[d.id] = d.data();
        });
        state.budgets = bMap;
        renderAll();
      })
    );

    state.unsubscribers.push(
      userRef.collection("recurringRules").onSnapshot(function (snap) {
        state.recurringRules = snap.docs.map(function (d) {
          return Object.assign({ id: d.id }, d.data());
        });
        processDueRecurringRules();
        renderAll();
      })
    );

    state.unsubscribers.push(
      userRef.collection("goals").onSnapshot(function (snap) {
        state.goals = snap.docs.map(function (d) {
          return Object.assign({ id: d.id }, d.data());
        });
        renderAll();
      })
    );

    state.unsubscribers.push(
      userRef.collection("quickTemplates").onSnapshot(function (snap) {
        if (snap.empty) {
          state.quickTemplates = getDefaultQuickTemplates();
        } else {
          state.quickTemplates = snap.docs.map(function (d) {
            return Object.assign({ id: d.id }, d.data());
          });
        }
        renderAll();
      })
    );

    // 9. Public Market Prices & FX Rates (唯讀集合)
    state.unsubscribers.push(
      state.db.collection("marketPrices").onSnapshot(
        function (snap) {
          const mp = {};
          snap.docs.forEach(function (d) {
            mp[d.id.toUpperCase()] = d.data();
          });
          state.marketPrices = mp;
          renderAll();
        },
        function () {}
      )
    );

    state.unsubscribers.push(
      state.db.collection("fxRates").onSnapshot(
        function (snap) {
          const fx = Object.assign({}, Engine.DEFAULT_FX_RATES);
          snap.docs.forEach(function (d) {
            fx[d.id.toUpperCase()] = d.data();
          });
          state.fxRates = fx;
          renderAll();
        },
        function () {}
      )
    );
  }

  function seedDefaultCloudCategories(userRef) {
    const batch = state.db.batch();
    DEFAULT_CATEGORIES.forEach(function (cat) {
      const ref = userRef.collection("categories").doc(cat.id);
      batch.set(ref, {
        name: cat.name,
        kind: cat.kind,
        icon: cat.icon,
        order: cat.order,
        archived: false
      });
    });
    batch.commit().catch(function (err) {
      console.warn("初始化預設分類失敗：", err);
    });
  }

  /* ==================== 統一資料寫入介面（同時支援 Cloud Firestore 與 Local 預覽） ==================== */
  function dateStrToFirestoreTimestamp(dateStr) {
    const parts = (dateStr || getTaipeiTodayStr()).split("-");
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
    return window.firebase.firestore.Timestamp.fromDate(d);
  }

  async function saveDoc(collectionName, docId, dataObj) {
    const id = docId || genId(collectionName.slice(0, 3));
    if (state.mode === "cloud" && state.db && state.user) {
      const ref = state.db
        .collection("users")
        .doc(state.user.uid)
        .collection(collectionName)
        .doc(id);
      const payload = Object.assign({}, dataObj);
      if (collectionName === "transactions") {
        payload.date = dateStrToFirestoreTimestamp(payload.dateStr);
        payload.updatedAt = window.firebase.firestore.FieldValue.serverTimestamp();
        if (!docId) {
          payload.createdAt = window.firebase.firestore.FieldValue.serverTimestamp();
        }
      }
      await ref.set(payload, { merge: true });
      return id;
    }

    // Local preview mode
    if (collectionName === "allocationTargets" && id === "default") {
      state.allocationTargets = Object.assign({}, dataObj);
    } else if (collectionName === "budgets") {
      state.budgets[id] = Object.assign({}, dataObj);
    } else {
      const list = state[collectionName];
      if (Array.isArray(list)) {
        const idx = list.findIndex(function (item) {
          return item.id === id;
        });
        const record = Object.assign({ id: id }, dataObj);
        if (idx >= 0) {
          list[idx] = Object.assign({}, list[idx], record);
        } else {
          list.unshift(record);
        }
      }
    }
    saveLocalStore();
    renderAll();
    return id;
  }

  async function deleteDoc(collectionName, docId) {
    if (state.mode === "cloud" && state.db && state.user) {
      await state.db
        .collection("users")
        .doc(state.user.uid)
        .collection(collectionName)
        .doc(docId)
        .delete();
      return;
    }
    const list = state[collectionName];
    if (Array.isArray(list)) {
      state[collectionName] = list.filter(function (item) {
        return item.id !== docId;
      });
    }
    saveLocalStore();
    renderAll();
  }

  /* ==================== 每日淨值快照（F2：寫入 snapshots/{yyyymmdd}） ==================== */
  function upsertTodaySnapshot(allocSummary) {
    if (state.mode !== "cloud" && state.mode !== "local") return;
    const todayKey = getTaipeiTodayStr().replace(/-/g, "");
    const byClass = {};
    allocSummary.rebalanceRows.forEach(function (r) {
      byClass[r.key] = r.amountTwd;
    });
    const snapObj = {
      id: todayKey,
      dateStr: getTaipeiTodayStr(),
      netWorth: allocSummary.netWorthTwd,
      assets: allocSummary.grossAssetsTwd,
      liabilities: allocSummary.totalLiabilitiesTwd,
      byClass: byClass
    };

    const existingIdx = state.snapshots.findIndex(function (s) {
      return s.id === todayKey;
    });
    const existing = existingIdx >= 0 ? state.snapshots[existingIdx] : null;
    if (
      existing &&
      existing.netWorth === snapObj.netWorth &&
      existing.assets === snapObj.assets &&
      existing.liabilities === snapObj.liabilities
    ) {
      return;
    }

    if (existingIdx >= 0) {
      state.snapshots[existingIdx] = snapObj;
    } else {
      state.snapshots.push(snapObj);
      state.snapshots.sort(function (a, b) {
        return String(a.id).localeCompare(String(b.id));
      });
    }

    if (state.mode === "local") {
      saveLocalStore();
    } else if (state.mode === "cloud" && state.db && state.user) {
      if (state.snapshotTimer) clearTimeout(state.snapshotTimer);
      state.snapshotTimer = setTimeout(function () {
        if (!state.db || !state.user) return;
        state.db
          .collection("users")
          .doc(state.user.uid)
          .collection("snapshots")
          .doc(todayKey)
          .set(snapObj, { merge: true })
          .catch(function () {});
      }, 600);
    }
  }

  /* ==================== Hash Router ==================== */
  const VALID_ROUTES = Object.freeze([
    "/login",
    "/",
    "/transactions",
    "/accounts",
    "/allocation",
    "/portfolio",
    "/budget",
    "/goals",
    "/insights",
    "/projection",
    "/market",
    "/optimization",
    "/tax-dividend",
    "/settings"
  ]);

  function getHashRoute() {
    const raw = window.location.hash || "#/";
    const clean = raw.replace(/^#/, "") || "/";
    return VALID_ROUTES.indexOf(clean) !== -1 ? clean : "/";
  }

  function handleRouteChange() {
    let route = getHashRoute();
    const isAuthed = state.mode === "cloud" || state.mode === "local";

    if (!isAuthed && route !== "/login") {
      route = "/login";
    } else if (isAuthed && route === "/login") {
      route = "/";
    }
    state.route = route;

    const viewMap = {
      "/login": "view-login",
      "/": "view-home",
      "/transactions": "view-transactions",
      "/accounts": "view-accounts",
      "/allocation": "view-allocation",
      "/portfolio": "view-portfolio",
      "/budget": "view-budget",
      "/goals": "view-goals",
      "/insights": "view-insights",
      "/projection": "view-projection",
      "/market": "view-market",
      "/optimization": "view-optimization",
      "/tax-dividend": "view-tax-dividend",
      "/settings": "view-settings"
    };

    Object.keys(viewMap).forEach(function (r) {
      const sec = document.getElementById(viewMap[r]);
      if (sec) sec.hidden = r !== route;
    });

    if (route !== "/market") {
      closeMarketWebSocket();
    } else if (!state.marketMonitor.klines.length && !state.marketMonitor.ws) {
      loadMarketMonitor(state.marketMonitor.symbol, state.marketMonitor.interval);
    }

    if (route === "/optimization" && !state.optState.result && !state.optState.loading) {
      loadAndRenderOptimization(false);
    }

    const moreRoutes = ["/settings", "/budget", "/goals", "/insights", "/projection", "/optimization", "/tax-dividend"];
    document.querySelectorAll(".nav-item").forEach(function (a) {
      a.classList.toggle("is-active", a.dataset.route === route);
    });
    document.querySelectorAll(".bottom-nav-item").forEach(function (a) {
      const active =
        a.dataset.route === route ||
        (a.dataset.route === "/accounts" && route === "/allocation") ||
        (a.dataset.route === "/settings" && moreRoutes.indexOf(route) !== -1);
      a.classList.toggle("is-active", active);
    });

    renderAll();
    setTimeout(resizeAllCharts, 40);
  }

  /* ==================== 核心衍生計算彙總 ==================== */
  function getDerivedModel() {
    const todayStr = getTaipeiTodayStr();
    const categoriesMap = {};
    state.categories.forEach(function (c) {
      categoriesMap[c.id] = c;
    });
    const accountsMap = {};
    state.accounts.forEach(function (a) {
      accountsMap[a.id] = a;
    });

    const accountBalances = Engine.computeAccountBalances(
      state.accounts,
      state.transactions,
      state.fxRates
    );
    const portfolio = Engine.computePortfolio(state.trades, state.marketPrices, todayStr, state.fxRates);
    const allocation = Engine.computeAssetAllocation(
      accountBalances,
      state.assets,
      portfolio,
      state.allocationTargets
    );

    return {
      todayStr: todayStr,
      categoriesMap: categoriesMap,
      accountsMap: accountsMap,
      accountBalances: accountBalances,
      portfolio: portfolio,
      allocation: allocation
    };
  }

  /* ==================== 畫面渲染總控 ==================== */
  function renderAll() {
    if (state.mode !== "cloud" && state.mode !== "local") return;
    const model = getDerivedModel();
    upsertTodaySnapshot(model.allocation);

    renderHomeDashboard(model);
    renderTransactionsPage(model);
    renderAccountsPage(model);
    renderAllocationPage(model);
    renderPortfolioPage(model);
    renderBudgetPage(model);
    renderGoalsPage(model);
    renderInsightsPage(model);
    renderProjectionPage(model);
    renderTaxDividendPage(model);
    if (state.route === "/optimization" && state.optState.result) {
      renderOptimizationResult(state.optState.result);
    }
    renderSettingsPage(model);
  }

  /* ==================== 1. 首頁儀表板渲染（嚴格最多 4 張卡片） ==================== */
  function renderHomeDashboard(passedModel) {
    if (state.mode !== "cloud" && state.mode !== "local") return;
    const model = passedModel || getDerivedModel();
    const alloc = model.allocation;
    const todayMonth = model.todayStr.slice(0, 7);
    const prevMonth = shiftMonthStr(todayMonth, -1);

    // 卡片 1：淨資產與較上月變化
    const nwValEl = document.getElementById("home-networth-value");
    if (nwValEl) nwValEl.textContent = formatTwd(alloc.netWorthTwd, false);

    const momEl = document.getElementById("home-networth-mom");
    if (momEl) {
      const prevMonthPrefix = prevMonth.replace(/-/g, "");
      const prevSnaps = state.snapshots.filter(function (s) {
        return String(s.id).slice(0, 6) <= prevMonthPrefix;
      });
      if (prevSnaps.length > 0) {
        const baseline = prevSnaps[prevSnaps.length - 1];
        const diff = alloc.netWorthTwd - Number(baseline.netWorth || 0);
        const pct =
          Number(baseline.netWorth) !== 0
            ? (diff / Math.abs(Number(baseline.netWorth))) * 100
            : null;
        momEl.textContent =
          "較上月 " +
          formatTwd(diff, true) +
          (pct !== null ? "（" + formatPct(pct, true) + "）" : "");
        momEl.className =
          "delta-badge " + (diff > 0 ? "is-pos" : diff < 0 ? "is-neg" : "");
      } else {
        momEl.textContent = "較上月 尚無上月快照";
        momEl.className = "delta-badge";
      }
    }

    // 各資產類型與負債小計
    const subStrip = document.getElementById("home-asset-subtotals");
    if (subStrip) {
      clearNode(subStrip);
      alloc.rebalanceRows.forEach(function (r) {
        subStrip.appendChild(
          el("span", {
            className: "subtotal-chip",
            textContent: r.label + " " + formatTwd(r.amountTwd, false)
          })
        );
      });
      subStrip.appendChild(
        el("span", {
          className: "subtotal-chip",
          textContent: "總負債 " + formatTwd(alloc.totalLiabilitiesTwd, false)
        })
      );
    }

    // 卡片 2：本月收支
    const curMonthRep = Engine.computeMonthlyReport(
      state.transactions,
      todayMonth,
      model.categoriesMap,
      state.fxRates
    );
    const prevMonthRep = Engine.computeMonthlyReport(
      state.transactions,
      prevMonth,
      model.categoriesMap,
      state.fxRates
    );

    const mLabel = document.getElementById("home-month-label");
    if (mLabel) mLabel.textContent = todayMonth.replace("-", " 年 ") + " 月收支";

    const mInc = document.getElementById("home-month-income");
    if (mInc) {
      mInc.textContent = formatTwd(curMonthRep.incomeTwd, false);
      mInc.className = "mini-stat-val val-pos";
    }
    const mExp = document.getElementById("home-month-expense");
    if (mExp) {
      mExp.textContent = formatTwd(curMonthRep.expenseTwd, false);
      mExp.className = "mini-stat-val val-neg";
    }
    const mNet = document.getElementById("home-month-net");
    if (mNet) {
      mNet.textContent = formatTwd(curMonthRep.netTwd, true);
      mNet.className =
        "mini-stat-val " + (curMonthRep.netTwd >= 0 ? "val-pos" : "val-neg");
    }
    const mCmp = document.getElementById("home-month-compare");
    if (mCmp) {
      if (prevMonthRep.expenseTwd > 0) {
        const expDiff = curMonthRep.expenseTwd - prevMonthRep.expenseTwd;
        const expPct = (expDiff / prevMonthRep.expenseTwd) * 100;
        mCmp.textContent =
          "與上月支出比較：" +
          formatTwd(expDiff, true) +
          "（" +
          formatPct(expPct, true) +
          "）";
      } else {
        mCmp.textContent = "與上月支出比較：尚無上月支出紀錄";
      }
    }

    // 卡片 4：提醒與首次使用 3 步驟引導
    renderHomeAlertsAndOnboarding(model);

    // 繪製首頁圖表（當在首頁時）
    if (state.route === "/") {
      renderNetWorthChart();
      renderHomeAllocationChart(alloc);
    }
  }

  function renderHomeAlertsAndOnboarding(model) {
    const container = document.getElementById("home-alerts-container");
    const dismissBtn = document.getElementById("btn-dismiss-onboarding");
    if (!container) return;
    clearNode(container);

    const hasCustomAcc = state.accounts.some(function (a) {
      return a.id !== "acc_default_cash" || Number(a.openingBalance) > 0;
    });
    const hasTx = state.transactions.length > 0;
    const hasAllocSaved = Boolean(state.allocationTargets && state.allocationTargets.updatedByUser);

    const allStepsDone = hasCustomAcc && hasTx && hasAllocSaved;
    if (!state.onboardingDismissed && !allStepsDone) {
      if (dismissBtn) dismissBtn.hidden = false;
      const stepsWrap = el("div", { className: "onboarding-steps" }, [
        el("div", { className: "step-card" + (hasCustomAcc ? " is-done" : "") }, [
          el("div", null, [
            el("strong", { textContent: (hasCustomAcc ? "✓ " : "1. ") + "建立銀行／券商帳戶" }),
            el("p", { className: "muted-note", textContent: "設定存款、交割戶或信用卡期初餘額" })
          ]),
          el("a", { href: "#/accounts", className: "btn btn-secondary btn-sm", textContent: "前往設定" })
        ]),
        el("div", { className: "step-card" + (hasTx ? " is-done" : "") }, [
          el("div", null, [
            el("strong", { textContent: (hasTx ? "✓ " : "2. ") + "記下第一筆收支" }),
            el("p", { className: "muted-note", textContent: "點擊右下角「＋」，必填僅金額與類別" })
          ]),
          el("button", {
            type: "button",
            className: "btn btn-primary btn-sm",
            textContent: "立即記一筆",
            onClick: function () {
              openQuickTxModal();
            }
          })
        ]),
        el("div", { className: "step-card" + (hasAllocSaved ? " is-done" : "") }, [
          el("div", null, [
            el("strong", { textContent: (hasAllocSaved ? "✓ " : "3. ") + "設定目標資產配置" }),
            el("p", { className: "muted-note", textContent: "自訂股債現金比例，偏離時自動提醒" })
          ]),
          el("a", { href: "#/allocation", className: "btn btn-secondary btn-sm", textContent: "設定比例" })
        ])
      ]);
      container.appendChild(stepsWrap);
    } else if (dismissBtn) {
      dismissBtn.hidden = true;
    }

    // 連續記帳天數打卡（一銀 iLEO 概念）
    const streakInfo = Engine.computeLoggingStreak(state.transactions, model.todayStr);
    container.appendChild(
      el("div", { className: "alert-box" }, [
        el("strong", {
          textContent:
            "🔥 連續記帳 " +
            streakInfo.streakDays +
            " 天｜本月已記帳 " +
            streakInfo.monthActiveDays +
            " 天"
        }),
        el("p", {
          textContent: streakInfo.loggedToday
            ? "今日已完成記帳打卡，繼續保持良好的理財習慣！"
            : "今日尚未記帳，點擊右下角「＋」只需 1 鍵即可完成今日打卡。"
        })
      ])
    );

    // 偏離門檻提醒（F4 驗收條件）
    model.allocation.driftedRows.forEach(function (dr) {
      const actionWord = dr.rebalanceDeltaTwd > 0 ? "增加配置 " : "減少配置 ";
      container.appendChild(
        el("div", { className: "alert-box alert-box--warn" }, [
          el("strong", {
            textContent:
              "🎯 資產配置偏離提醒：「" +
              dr.label +
              "」偏離目標 " +
              formatPct(dr.driftPct, true)
          }),
          el("p", {
            textContent:
              "目前佔比 " +
              dr.actualPct.toFixed(1) +
              "%（目標 " +
              dr.targetPct +
              "%），超過門檻 ±" +
              model.allocation.driftThreshold +
              "%。再平衡建議" +
              actionWord +
              formatTwd(Math.abs(dr.rebalanceDeltaTwd), false) +
              "。"
          })
        ])
      );
    });

    // 預算 80% / 100% 警示（F9）
    const curMonth = model.todayStr.slice(0, 7);
    const prevMonth = shiftMonthStr(curMonth, -1);
    const curRep = Engine.computeMonthlyReport(state.transactions, curMonth, model.categoriesMap, state.fxRates);
    const prevRep = Engine.computeMonthlyReport(state.transactions, prevMonth, model.categoriesMap, state.fxRates);
    const budgetStatus = Engine.computeBudgetStatus(
      getBudgetConfigForMonth(curMonth),
      getBudgetConfigForMonth(prevMonth),
      curRep,
      prevRep,
      state.categories
    );
    if (budgetStatus.totalLevel === "over" || budgetStatus.totalLevel === "warn") {
      container.appendChild(
        el("div", { className: "alert-box alert-box--warn" }, [
          el("strong", {
            textContent:
              budgetStatus.totalLevel === "over"
                ? "🚨 本月總預算已超支（" + budgetStatus.totalPct.toFixed(0) + "%）"
                : "⚠️ 本月總預算使用率已達 " + budgetStatus.totalPct.toFixed(0) + "%"
          }),
          el("p", {
            textContent:
              "已支出 " +
              formatTwd(budgetStatus.spentTotalTwd, false) +
              "／本月預算 " +
              formatTwd(budgetStatus.effectiveTotalTwd, false) +
              "。"
          })
        ])
      );
    }

    // 單一持股集中度警示（F7）
    const riskSummary = Engine.computeRiskInsights(
      model.accountBalances,
      state.transactions,
      model.portfolio,
      state.snapshots,
      state.fxRates,
      model.todayStr,
      state.concentrationThresholdPct
    );
    if (riskSummary.concentratedAlerts.length > 0) {
      const top = riskSummary.concentratedAlerts[0];
      container.appendChild(
        el("div", { className: "alert-box alert-box--warn" }, [
          el("strong", {
            textContent:
              "📊 持股集中度提醒：「" +
              top.symbol +
              " " +
              top.name +
              "」佔投資部位 " +
              top.sharePct.toFixed(1) +
              "%"
          }),
          el("p", {
            textContent:
              "已超過設定門檻 " +
              riskSummary.concentrationThresholdPct +
              "%，可至「風險健檢」檢視集中度與加碼分散試算。"
          })
        ])
      );
    }

    // 信用卡繳款提醒（距離繳款截止日 <= 5 天且尚有應付餘額）
    const cardCycles = Engine.computeCreditCardCycles(model.accountBalances, state.transactions, model.todayStr);
    cardCycles.forEach(function (cc) {
      if (!cc.isDueSoon) return;
      container.appendChild(
        el("div", { className: "alert-box alert-box--warn" }, [
          el("strong", {
            textContent:
              "💳 信用卡繳款提醒：「" +
              cc.name +
              "」距離繳款截止（每月 " +
              cc.dueDay +
              " 日）僅剩 " +
              cc.daysToDue +
              " 天"
          }),
          el("p", {
            textContent:
              "目前應付餘額 " + formatTwd(cc.payableTwd, false) + "，建議及時從活存帳戶轉帳繳款。"
          })
        ])
      );
    });

    // 價格過期提醒（F5 / N4 驗收條件）
    if (model.portfolio.staleHoldingsCount > 0) {
      container.appendChild(
        el("div", { className: "alert-box alert-box--warn" }, [
          el("strong", {
            textContent:
              "⚠️ 市場報價時效提醒：共有 " +
              model.portfolio.staleHoldingsCount +
              " 檔持股之收盤價尚未同步或超過 1 個交易日未更新"
          }),
          el("p", {
            textContent:
              "請確認 GitHub Actions 每日收盤價排程是否已啟用，或前往「投資績效」檢視各標的資料日期。"
          })
        ])
      );
    }

    if (container.childNodes.length === 0) {
      container.appendChild(
        el("div", { className: "alert-box" }, [
          el("strong", { textContent: "✅ 目前資產配置與報價狀態皆正常" }),
          el("p", {
            textContent:
              "各資產類別偏離均在 ±" +
              model.allocation.driftThreshold +
              "% 門檻內，無異常警示。"
          })
        ])
      );
    }
  }

  /* ==================== 2. 交易列表與月報渲染 (#/transactions) ==================== */
  function renderTransactionsPage(model) {
    const labelEl = document.getElementById("tx-current-month-label");
    if (labelEl) labelEl.textContent = state.txMonth.replace("-", " 年 ") + " 月";

    const curRep = Engine.computeMonthlyReport(
      state.transactions,
      state.txMonth,
      model.categoriesMap,
      state.fxRates
    );
    const prevRep = Engine.computeMonthlyReport(
      state.transactions,
      shiftMonthStr(state.txMonth, -1),
      model.categoriesMap,
      state.fxRates
    );

    const incEl = document.getElementById("tx-report-income");
    if (incEl) {
      incEl.textContent = formatTwd(curRep.incomeTwd, false);
      incEl.className = "kpi-num val-pos";
    }
    const expEl = document.getElementById("tx-report-expense");
    if (expEl) {
      expEl.textContent = formatTwd(curRep.expenseTwd, false);
      expEl.className = "kpi-num val-neg";
    }
    const netEl = document.getElementById("tx-report-net");
    if (netEl) {
      netEl.textContent = formatTwd(curRep.netTwd, true);
      netEl.className = "kpi-num " + (curRep.netTwd >= 0 ? "val-pos" : "val-neg");
    }

    const incDiffEl = document.getElementById("tx-report-income-diff");
    if (incDiffEl) {
      incDiffEl.textContent =
        prevRep.incomeTwd > 0
          ? "較上月 " + formatTwd(curRep.incomeTwd - prevRep.incomeTwd, true)
          : "上月無收入紀錄";
    }
    const expDiffEl = document.getElementById("tx-report-expense-diff");
    if (expDiffEl) {
      expDiffEl.textContent =
        prevRep.expenseTwd > 0
          ? "較上月 " + formatTwd(curRep.expenseTwd - prevRep.expenseTwd, true)
          : "上月無支出紀錄";
    }
    const cntEl = document.getElementById("tx-report-count");
    if (cntEl) cntEl.textContent = "共 " + curRep.recordCount + " 筆收支（不含轉帳／調整）";

    const cbEl = document.getElementById("tx-report-cashback");
    if (cbEl) {
      const cbSummary = Engine.computeCardCashbackSummary(state.accounts, state.transactions, state.txMonth);
      if (cbSummary.totalCashbackTwd > 0) {
        cbEl.textContent = "💳 本月預估已賺刷卡回饋：" + formatTwd(cbSummary.totalCashbackTwd, true);
        cbEl.hidden = false;
      } else {
        cbEl.hidden = true;
      }
    }

    // 更新篩選下拉選單
    populateTxFilterOptions();

    const typeFilter = (document.getElementById("filter-tx-type") || {}).value || "all";
    const catFilter = (document.getElementById("filter-tx-category") || {}).value || "all";
    const accFilter = (document.getElementById("filter-tx-account") || {}).value || "all";
    const kw = ((document.getElementById("filter-tx-keyword") || {}).value || "")
      .trim()
      .toLowerCase();

    const filtered = state.transactions
      .filter(function (tx) {
        if ((tx.dateStr || "").slice(0, 7) !== state.txMonth) return false;
        if (typeFilter !== "all" && tx.type !== typeFilter) return false;
        if (catFilter !== "all" && tx.categoryId !== catFilter) return false;
        if (accFilter !== "all" && tx.accountId !== accFilter && tx.toAccountId !== accFilter) {
          return false;
        }
        if (kw) {
          const cat = model.categoriesMap[tx.categoryId];
          const catName = cat ? cat.name : "";
          const note = tx.note || "";
          const tags = Array.isArray(tx.tags) ? tx.tags.join(" ") : "";
          const hay = (catName + " " + note + " " + tags).toLowerCase();
          if (hay.indexOf(kw) === -1) return false;
        }
        return true;
      })
      .sort(function (a, b) {
        return String(b.dateStr || "").localeCompare(String(a.dateStr || ""));
      });

    const listEl = document.getElementById("tx-list-container");
    if (listEl) {
      clearNode(listEl);
      if (filtered.length === 0) {
        listEl.appendChild(
          el("div", {
            className: "empty-state",
            textContent: "本月尚無符合條件的交易紀錄，點擊右下角「＋」即可 3 秒新增一筆！"
          })
        );
      } else {
        let lastDate = "";
        filtered.forEach(function (tx) {
          if (tx.dateStr !== lastDate) {
            lastDate = tx.dateStr;
            listEl.appendChild(
              el("div", { className: "tx-date-header", textContent: lastDate || "未標示日期" })
            );
          }
          listEl.appendChild(buildTransactionRow(tx, model));
        });
      }
    }

    if (state.route === "/transactions") {
      renderTxCategoryChart(curRep);
    }
  }

  function populateTxFilterOptions() {
    const catSel = document.getElementById("filter-tx-category");
    if (catSel) {
      const prev = catSel.value || "all";
      clearNode(catSel);
      catSel.appendChild(el("option", { value: "all", textContent: "全部分類" }));
      state.categories.forEach(function (c) {
        catSel.appendChild(
          el("option", { value: c.id, textContent: (c.icon || "🏷️") + " " + c.name })
        );
      });
      if ([].some.call(catSel.options, function (o) { return o.value === prev; })) {
        catSel.value = prev;
      }
    }

    const accSel = document.getElementById("filter-tx-account");
    if (accSel) {
      const prev = accSel.value || "all";
      clearNode(accSel);
      accSel.appendChild(el("option", { value: "all", textContent: "全部帳戶" }));
      state.accounts.forEach(function (a) {
        accSel.appendChild(el("option", { value: a.id, textContent: a.name }));
      });
      if ([].some.call(accSel.options, function (o) { return o.value === prev; })) {
        accSel.value = prev;
      }
    }
  }

  function buildTransactionRow(tx, model) {
    const cat = model.categoriesMap[tx.categoryId];
    const fromAcc = model.accountsMap[tx.accountId];
    const toAcc = model.accountsMap[tx.toAccountId];
    const cur = (fromAcc && fromAcc.currency) || tx.currency || "TWD";

    let icon = cat ? cat.icon : "🧾";
    let title = cat ? cat.name : "未分類";
    let amtText = formatMinorCurrency(tx.amount, cur);
    let amtClass = "tx-amount";

    if (tx.type === "expense") {
      amtText = "-" + formatMinorCurrency(Math.abs(tx.amount), cur);
      amtClass += " val-neg";
    } else if (tx.type === "income") {
      amtText = "+" + formatMinorCurrency(Math.abs(tx.amount), cur);
      amtClass += " val-pos";
    } else if (tx.type === "transfer") {
      icon = "🔄";
      title =
        "轉帳：" +
        (fromAcc ? fromAcc.name : "原帳戶") +
        " → " +
        (toAcc ? toAcc.name : "目標帳戶");
    } else if (tx.type === "adjust") {
      icon = "⚖️";
      title = "餘額調整（" + (fromAcc ? fromAcc.name : "帳戶") + "）";
      amtText = (tx.amount >= 0 ? "+" : "") + formatMinorCurrency(tx.amount, cur);
    }

    const metaParts = [];
    if (fromAcc && tx.type !== "transfer") metaParts.push(fromAcc.name);
    if (tx.note) metaParts.push(tx.note);
    if (Array.isArray(tx.tags) && tx.tags.length) {
      metaParts.push(
        tx.tags
          .map(function (t) {
            return "#" + t;
          })
          .join(" ")
      );
    }

    const row = el("div", { className: "tx-row" }, [
      el("div", { className: "tx-row-main" }, [
        el("span", { className: "tx-icon", "aria-hidden": "true", textContent: icon }),
        el("div", { className: "tx-info" }, [
          el("div", { className: "tx-title", textContent: title }),
          el("div", { className: "tx-meta", textContent: metaParts.join(" · ") || "無備註" })
        ])
      ]),
      el("div", { className: "tx-row-right" }, [
        el("span", { className: amtClass, textContent: amtText }),
        el("div", { className: "row-actions" }, [
          el("button", {
            type: "button",
            className: "btn btn-ghost btn-sm",
            textContent: "編輯",
            onClick: function () {
              openQuickTxModal(tx);
            }
          }),
          el("button", {
            type: "button",
            className: "btn btn-danger btn-sm",
            textContent: "刪除",
            onClick: function () {
              if (window.confirm("確定要刪除這筆交易紀錄嗎？")) {
                deleteDoc("transactions", tx.id).then(function () {
                  showToast("已刪除交易，餘額已即時更新");
                });
              }
            }
          })
        ])
      ])
    ]);

    // 支援手機左滑手勢高亮操作（F1：左滑編輯或刪除）
    let touchStartX = 0;
    row.addEventListener(
      "touchstart",
      function (e) {
        if (e.touches && e.touches[0]) touchStartX = e.touches[0].clientX;
      },
      { passive: true }
    );
    row.addEventListener(
      "touchend",
      function (e) {
        if (!e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (dx < -40) {
          row.classList.add("is-swiped");
        } else if (dx > 40) {
          row.classList.remove("is-swiped");
        }
      },
      { passive: true }
    );

    return row;
  }

  /* ==================== 3. 帳戶與手動估值資產渲染 (#/accounts) ==================== */
  function renderAccountsPage(model) {
    const manualSum = state.assets.reduce(function (sum, a) {
      return sum + Math.max(0, Math.round(Number(a.value) || 0));
    }, 0);
    let accAssetSum = 0;
    let accLiabSum = 0;
    model.accountBalances.forEach(function (ab) {
      if (ab.account.archived || ab.account.includeInNetWorth === false) return;
      accAssetSum += ab.assetTwd;
      accLiabSum += ab.liabilityTwd;
    });

    const sumAssetsEl = document.getElementById("acc-summary-assets");
    if (sumAssetsEl) sumAssetsEl.textContent = formatTwd(accAssetSum + manualSum, false);
    const sumLiabEl = document.getElementById("acc-summary-liabilities");
    if (sumLiabEl) sumLiabEl.textContent = formatTwd(accLiabSum, false);
    const sumNetEl = document.getElementById("acc-summary-net");
    if (sumNetEl) sumNetEl.textContent = formatTwd(accAssetSum + manualSum - accLiabSum, false);

    const groups = [
      { key: "cash_bank", title: "現金與台幣存款帳戶", types: ["cash", "checking", "deposit"] },
      { key: "fx_group", title: "外幣存款帳戶", types: ["fx"] },
      { key: "invest_group", title: "證券交割與加密貨幣帳戶", types: ["brokerage", "crypto_wallet", "other_asset"] },
      {
        key: "liab_group",
        title: "信用卡與貸款負債帳戶",
        types: ["credit_card", "loan", "mortgage", "other_liability"]
      }
    ];

    const groupedWrap = document.getElementById("accounts-grouped-container");
    if (groupedWrap) {
      clearNode(groupedWrap);
      groups.forEach(function (g) {
        const items = model.accountBalances.filter(function (ab) {
          if (!state.showArchivedAccounts && ab.account.archived) return false;
          return g.types.indexOf(ab.account.type) !== -1;
        });
        if (items.length === 0) return;

        const subtotalTwd = items.reduce(function (s, ab) {
          return s + (ab.isLiability ? ab.liabilityTwd : ab.signedTwd);
        }, 0);

        const grid = el("div", { className: "acc-group-grid" });
        items.forEach(function (ab) {
          const acc = ab.account;
          const cur = acc.currency || "TWD";
          const balanceLabel = ab.isLiability
            ? "應付餘額 " + formatMinorCurrency(ab.displayMinor, cur)
            : formatMinorCurrency(ab.displayMinor, cur);

          const subMeta = [
            acc.institution || ACCOUNT_TYPE_LABELS[acc.type] || acc.type,
            HORIZON_LABELS[acc.horizon] || "短期",
            acc.includeInNetWorth === false ? "不計入淨值" : "計入淨值"
          ];
          if (cur !== "TWD") {
            subMeta.push("折合 " + formatTwd(Math.abs(ab.signedTwd), false));
          }
          if (acc.type === "credit_card" && (acc.billingDay || acc.dueDay)) {
            const cycleInfo = Engine.computeCreditCardCycles([ab], state.transactions, model.todayStr)[0];
            if (cycleInfo) {
              if (acc.billingDay) {
                subMeta.push(
                  "結帳日 " + acc.billingDay + " 日（本期未出帳 " + formatTwd(cycleInfo.unbilledSpentTwd, false) + "）"
                );
              }
              if (acc.dueDay) {
                subMeta.push(
                  "繳款日 " + acc.dueDay + " 日（剩 " + cycleInfo.daysToDue + " 天）"
                );
              }
            }
          }
          if (acc.type === "credit_card" && Number(acc.cashbackRate) > 0) {
            const cbInfo = Engine.computeCardCashbackSummary(
              [acc],
              state.transactions,
              model.todayStr.slice(0, 7)
            ).byAccount[acc.id];
            if (cbInfo) {
              subMeta.push(
                "回饋率 " + cbInfo.ratePct + "%（本月預估賺 " + formatTwd(cbInfo.rewardTwd, false) + "）"
              );
            }
          }
          if (!ab.isLiability) {
            const ftMap = Engine.computeAccountFreeTransfers(
              [acc],
              state.transactions,
              model.todayStr.slice(0, 7)
            );
            if (ftMap[acc.id]) {
              subMeta.push(
                "免費跨轉剩 " + ftMap[acc.id].remaining + "/" + ftMap[acc.id].quota + " 次"
              );
            }
            // Richart 小查罐：計算此帳戶已分配給理財目標的保留額度
            const jarReserved = state.goals.reduce(function (s, g) {
              if (Array.isArray(g.accountIds) && g.accountIds.indexOf(acc.id) !== -1) {
                return s + Math.max(0, Math.round(Number(g.jarAmount) || 0));
              }
              return s;
            }, 0);
            if (jarReserved > 0) {
              const freeTwd = Math.max(0, ab.signedTwd - jarReserved);
              subMeta.push(
                "小查罐保留 " + formatTwd(jarReserved, false) + " · 自由餘額 " + formatTwd(freeTwd, false)
              );
            }
          }
          if (acc.archived) subMeta.push("已封存");

          grid.appendChild(
            el("div", { className: "acc-item" }, [
              el("div", { className: "toolbar-between" }, [
                el("strong", { textContent: acc.name }),
                el("strong", {
                  className: ab.isLiability ? "val-neg" : "",
                  textContent: balanceLabel
                })
              ]),
              el("div", { className: "tx-meta", textContent: subMeta.join(" · ") }),
              el("div", { className: "row-actions" }, [
                el("button", {
                  type: "button",
                  className: "btn btn-secondary btn-sm",
                  textContent: "餘額調整",
                  onClick: function () {
                    openBalanceAdjustForAccount(ab);
                  }
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-ghost btn-sm",
                  textContent: "編輯",
                  onClick: function () {
                    openAccountModal(acc);
                  }
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-ghost btn-sm",
                  textContent: acc.archived ? "解除封存" : "封存",
                  onClick: function () {
                    saveDoc("accounts", acc.id, Object.assign({}, acc, { archived: !acc.archived })).then(
                      function () {
                        showToast(acc.archived ? "已解除封存帳戶" : "已封存帳戶（保留歷史交易）");
                      }
                    );
                  }
                })
              ])
            ])
          );
        });

        groupedWrap.appendChild(
          el("div", { className: "card" }, [
            el("div", { className: "toolbar-between" }, [
              el("h3", { className: "card-title", textContent: g.title }),
              el("span", {
                className: "status-pill",
                textContent: "小計 " + formatTwd(subtotalTwd, false)
              })
            ]),
            grid
          ])
        );
      });

      if (groupedWrap.childNodes.length === 0) {
        groupedWrap.appendChild(
          el("div", {
            className: "empty-state",
            textContent: "目前沒有顯示中的帳戶，請點擊上方「＋ 新增帳戶」建立。"
          })
        );
      }
    }

    // 手動估值資產列表
    const manualWrap = document.getElementById("manual-assets-container");
    if (manualWrap) {
      clearNode(manualWrap);
      if (state.assets.length === 0) {
        manualWrap.appendChild(
          el("div", {
            className: "empty-state",
            textContent: "尚無不動產或儲蓄型保險等手動估值資產。"
          })
        );
      } else {
        state.assets.forEach(function (ma) {
          manualWrap.appendChild(
            el("div", { className: "tx-row" }, [
              el("div", { className: "tx-info" }, [
                el("div", { className: "tx-title", textContent: ma.name }),
                el("div", {
                  className: "tx-meta",
                  textContent:
                    (MANUAL_ASSET_LABELS[ma.type] || "其他") +
                    " · " +
                    (HORIZON_LABELS[ma.horizon] || "長期") +
                    " · 估值日期：" +
                    (ma.valuedAt || "--")
                })
              ]),
              el("div", { className: "tx-row-right" }, [
                el("strong", { className: "tx-amount", textContent: formatTwd(ma.value, false) }),
                el("button", {
                  type: "button",
                  className: "btn btn-ghost btn-sm",
                  textContent: "編輯",
                  onClick: function () {
                    openAssetModal(ma);
                  }
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-danger btn-sm",
                  textContent: "刪除",
                  onClick: function () {
                    if (window.confirm("確定要刪除此手動估值資產嗎？")) {
                      deleteDoc("assets", ma.id);
                    }
                  }
                })
              ])
            ])
          );
        });
      }
    }

    renderDividendCalendarSection();
  }

  function renderDividendCalendarSection() {
    const yearEl = document.getElementById("div-year-label");
    if (yearEl) yearEl.textContent = state.dividendYear + " 年";

    const cal = Engine.computeDividendCalendar(state.trades, state.dividendYear);
    const totEl = document.getElementById("div-year-total");
    if (totEl) totEl.textContent = formatTwd(cal.totalTwd, false);
    const avgEl = document.getElementById("div-year-monthly-avg");
    if (avgEl) avgEl.textContent = formatTwd(cal.monthlyAverageTwd, false);
    const topEl = document.getElementById("div-top-symbol");
    if (topEl) {
      topEl.textContent =
        cal.topContributors.length > 0
          ? cal.topContributors[0].symbol + "（" + formatTwd(cal.topContributors[0].totalTwd, false) + "）"
          : "尚無股利紀錄";
    }

    if (state.route === "/portfolio") {
      renderDividendCalendarChart(cal);
    }
  }

  function renderDividendCalendarChart(cal) {
    const chart = getOrCreateChart("chart-dividend-calendar");
    if (!chart) return;
    const textColor = getChartTextColor();
    chart.setOption({
      tooltip: {
        trigger: "axis",
        valueFormatter: function (v) {
          return formatTwd(v, false);
        }
      },
      grid: { left: 16, right: 16, top: 18, bottom: 24, containLabel: true },
      xAxis: {
        type: "category",
        data: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
        axisLabel: { color: textColor }
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: textColor,
          formatter: function (v) {
            return state.privacyMask ? "•••" : v;
          }
        },
        splitLine: { lineStyle: { opacity: 0.16 } }
      },
      series: [
        {
          name: "現金股利",
          type: "bar",
          barMaxWidth: 26,
          itemStyle: { color: "#0f766e", borderRadius: [6, 6, 0, 0] },
          data: cal.monthlyTwd
        }
      ]
    });
  }

  /* ==================== 4. 資產配置與再平衡渲染 (#/allocation) ==================== */
  function renderAllocationPage(model) {
    const alloc = model.allocation;
    const t = (state.allocationTargets && state.allocationTargets.targets) || {
      equity: 50,
      bond: 15,
      crypto: 5,
      cash: 15,
      fx: 5,
      other: 10
    };

    const form = document.getElementById("form-allocation-targets");
    if (form && document.activeElement && !form.contains(document.activeElement)) {
      document.getElementById("target-equity").value = t.equity || 0;
      document.getElementById("target-bond").value = t.bond || 0;
      document.getElementById("target-crypto").value = t.crypto || 0;
      document.getElementById("target-cash").value = t.cash || 0;
      document.getElementById("target-fx").value = t.fx || 0;
      document.getElementById("target-other").value = t.other || 0;
      document.getElementById("target-drift-threshold").value =
        state.allocationTargets.driftThreshold || 5;
      updateAllocationTargetLiveSum();
    }

    const dimNames = {
      class: "目前配置分佈（依資產類別）",
      currency: "目前配置分佈（依幣別）",
      market: "目前配置分佈（依市場）",
      horizon: "目前配置分佈（依短／中／長期）"
    };
    const chartHead = document.getElementById("alloc-chart-heading");
    if (chartHead) chartHead.textContent = dimNames[state.allocDimension] || dimNames.class;

    const tbody = document.getElementById("rebalance-tbody");
    if (tbody) {
      clearNode(tbody);
      alloc.rebalanceRows.forEach(function (r) {
        let actionText = "無需調整";
        let actionClass = "num";
        if (r.rebalanceDeltaTwd > 0) {
          actionText = "需買入／增加 " + formatTwd(r.rebalanceDeltaTwd, true);
          actionClass = "num val-pos";
        } else if (r.rebalanceDeltaTwd < 0) {
          actionText = "需賣出／減少 " + formatTwd(r.rebalanceDeltaTwd, false);
          actionClass = "num val-neg";
        }

        tbody.appendChild(
          el("tr", null, [
            el("td", null, [
              el("strong", { textContent: r.label }),
              r.exceedsThreshold
                ? el("span", { className: "stale-badge", textContent: " 偏離逾門檻" })
                : null
            ]),
            el("td", { className: "num", textContent: formatTwd(r.amountTwd, false) }),
            el("td", { className: "num", textContent: r.actualPct.toFixed(2) + "%" }),
            el("td", { className: "num", textContent: r.targetPct.toFixed(0) + "%" }),
            el("td", {
              className: "num " + (Math.abs(r.driftPct) >= alloc.driftThreshold ? "val-pos" : ""),
              textContent: formatPct(r.driftPct, true)
            }),
            el("td", { className: actionClass, textContent: actionText })
          ])
        );
      });
    }

    if (state.route === "/allocation") {
      renderAllocationDetailChart(alloc);
    }
  }

  function updateAllocationTargetLiveSum() {
    const eq = Number((document.getElementById("target-equity") || {}).value) || 0;
    const bo = Number((document.getElementById("target-bond") || {}).value) || 0;
    const cr = Number((document.getElementById("target-crypto") || {}).value) || 0;
    const ca = Number((document.getElementById("target-cash") || {}).value) || 0;
    const fx = Number((document.getElementById("target-fx") || {}).value) || 0;
    const ot = Number((document.getElementById("target-other") || {}).value) || 0;
    const sum = eq + bo + cr + ca + fx + ot;
    const pill = document.getElementById("alloc-sum-pill");
    if (pill) {
      pill.textContent = "合計 " + sum + "%";
      pill.className =
        "status-pill " + (sum === 100 ? "status-pill--online" : "status-pill--offline");
    }
    return sum;
  }

  /* ==================== 5. 投資績效渲染 (#/portfolio) ==================== */
  function renderPortfolioPage(model) {
    const p = model.portfolio;

    const mvEl = document.getElementById("port-kpi-mv");
    if (mvEl) mvEl.textContent = formatTwd(p.totalMarketValueTwd, false);

    const qStatus = document.getElementById("port-kpi-quote-status");
    if (qStatus) {
      qStatus.textContent =
        p.staleHoldingsCount > 0
          ? "⚠️ " + p.staleHoldingsCount + " 檔價格可能過期（點擊檢視）"
          : "共 " + p.openHoldings.length + " 檔持股（點擊檢視來源）";
    }

    const unEl = document.getElementById("port-kpi-unrealized");
    if (unEl) {
      unEl.textContent = formatTwd(p.totalUnrealizedPnLTwd, true);
      unEl.className =
        "kpi-num " +
        (p.totalUnrealizedPnLTwd > 0
          ? "val-pos"
          : p.totalUnrealizedPnLTwd < 0
          ? "val-neg"
          : "");
    }
    const unPctEl = document.getElementById("port-kpi-unrealized-pct");
    if (unPctEl) {
      unPctEl.textContent =
        "未實現報酬率 " +
        formatPct(p.portfolioUnrealizedPct, true) +
        "｜持有成本 " +
        formatTwd(p.totalOpenCostTwd, false);
    }

    const rdSum = p.totalRealizedPnLTwd + p.totalCashDividendTwd;
    const rdEl = document.getElementById("port-kpi-realized-div");
    if (rdEl) {
      rdEl.textContent = formatTwd(rdSum, true);
      rdEl.className =
        "kpi-num " + (rdSum > 0 ? "val-pos" : rdSum < 0 ? "val-neg" : "");
    }
    const rdSub = document.getElementById("port-kpi-div-detail");
    if (rdSub) {
      rdSub.textContent =
        "已實現 " +
        formatTwd(p.totalRealizedPnLTwd, true) +
        "｜股利 " +
        formatTwd(p.totalCashDividendTwd, true);
    }

    const xirrEl = document.getElementById("port-kpi-xirr");
    if (xirrEl) {
      xirrEl.textContent = p.xirrPct !== null ? formatPct(p.xirrPct, true) : "--";
      xirrEl.className =
        "kpi-num " +
        (p.xirrPct !== null && p.xirrPct > 0
          ? "val-pos"
          : p.xirrPct !== null && p.xirrPct < 0
          ? "val-neg"
          : "");
    }
    const totSub = document.getElementById("port-kpi-total-return");
    if (totSub) {
      totSub.textContent =
        "總損益 " +
        formatTwd(p.totalPnLTwd, true) +
        "（總報酬率 " +
        formatPct(p.totalReturnPct, true) +
        "）";
    }

    // 持股明細表
    const tbody = document.getElementById("holdings-tbody");
    if (tbody) {
      clearNode(tbody);
      if (p.holdings.length === 0) {
        tbody.appendChild(
          el("tr", null, [
            el("td", {
              colspan: "8",
              className: "empty-state",
              textContent: "尚無投資交易紀錄，點擊右上角「＋ 新增投資交易」輸入買進紀錄即可自動計算損益與 XIRR。"
            })
          ])
        );
      } else {
        p.holdings.forEach(function (h) {
          const quoteCellChildren = [
            el("div", {
              textContent:
                h.closePrice > 0
                  ? h.closePrice.toLocaleString("zh-TW") + (h.currency === "USD" ? " USD" : " 元")
                  : "--"
            }),
            el("div", {
              className: "tx-meta",
              textContent: h.priceDate
                ? "資料日：" + h.priceDate + "（" + h.priceSource + "）"
                : h.priceSource
            })
          ];
          if (h.shares > 0 && h.isStale) {
            quoteCellChildren.push(
              el("span", {
                className: "stale-badge",
                textContent: "⚠️ 價格可能過期（" + h.staleReason + "）"
              })
            );
          }

          const rPlusDiv = h.realizedPnLTwd + h.cashDividendTwd;

          tbody.appendChild(
            el("tr", null, [
              el("td", null, [
                el("strong", { textContent: h.symbol + " " + h.name }),
                el("div", {
                  className: "tx-meta",
                  textContent:
                    h.assetClass === "bond"
                      ? "債券／債券 ETF"
                      : h.assetClass === "crypto"
                      ? "加密貨幣"
                      : h.assetClass === "etf"
                      ? "ETF"
                      : h.currency === "USD"
                      ? "美股"
                      : "台股個股"
                })
              ]),
              el("td", {
                className: "num",
                textContent: h.shares.toLocaleString("zh-TW") + " 股"
              }),
              el("td", {
                className: "num",
                textContent: h.shares > 0 ? h.avgCost.toFixed(2) + " 元" : "已出清"
              }),
              el("td", { className: "num" }, quoteCellChildren),
              el("td", { className: "num", textContent: formatTwd(h.marketValueTwd, false) }),
              el(
                "td",
                {
                  className:
                    "num " +
                    (h.unrealizedPnLTwd > 0
                      ? "val-pos"
                      : h.unrealizedPnLTwd < 0
                      ? "val-neg"
                      : "")
                },
                [
                  el("div", { textContent: formatTwd(h.unrealizedPnLTwd, true) }),
                  el("div", {
                    className: "tx-meta",
                    textContent: h.shares > 0 ? formatPct(h.unrealizedPct, true) : "--"
                  })
                ]
              ),
              el(
                "td",
                {
                  className:
                    "num " + (rPlusDiv > 0 ? "val-pos" : rPlusDiv < 0 ? "val-neg" : "")
                },
                [
                  el("div", { textContent: formatTwd(rPlusDiv, true) }),
                  el("div", {
                    className: "tx-meta",
                    textContent: "股利 " + formatTwd(h.cashDividendTwd, false)
                  })
                ]
              ),
              el("td", { className: "num" }, [
                el("button", {
                  type: "button",
                  className: "trace-link-btn",
                  textContent:
                    (h.xirrPct !== null ? formatPct(h.xirrPct, true) : "查看公式") + " 🔍",
                  onClick: function () {
                    openHoldingTraceModal(h, p.evalDate);
                  }
                })
              ])
            ])
          );
        });
      }
    }

    // 標的篩選器與投資交易歷史列表
    const symFilter = document.getElementById("filter-trade-symbol");
    const selectedSym = symFilter ? symFilter.value || "all" : "all";
    if (symFilter) {
      clearNode(symFilter);
      symFilter.appendChild(el("option", { value: "all", textContent: "全部標的" }));
      p.holdings.forEach(function (h) {
        symFilter.appendChild(
          el("option", { value: h.symbol, textContent: h.symbol + " " + h.name })
        );
      });
      if ([].some.call(symFilter.options, function (o) { return o.value === selectedSym; })) {
        symFilter.value = selectedSym;
      }
    }

    const tradesContainer = document.getElementById("trades-list-container");
    if (tradesContainer) {
      clearNode(tradesContainer);
      const sideLabels = {
        buy: "買進",
        sell: "賣出",
        cashDividend: "現金股利",
        stockDividend: "股票股利",
        split: "分割／合併"
      };
      const shownTrades = state.trades
        .filter(function (t) {
          return selectedSym === "all" || String(t.symbol).toUpperCase() === selectedSym;
        })
        .sort(function (a, b) {
          return String(b.date || "").localeCompare(String(a.date || ""));
        });

      if (shownTrades.length === 0) {
        tradesContainer.appendChild(
          el("div", { className: "empty-state", textContent: "尚無投資交易紀錄。" })
        );
      } else {
        shownTrades.forEach(function (tr) {
          const detailText =
            tr.side === "split"
              ? "分割／合併倍率 ×" + tr.quantity
              : tr.side === "stockDividend"
              ? "無償配股 +" + tr.quantity + " 股"
              : tr.side === "cashDividend"
              ? "實領股利 " +
                formatTwd(
                  Math.round((Number(tr.quantity) || 1) * (Number(tr.price) || 0)) -
                    (Number(tr.fee) || 0) -
                    (Number(tr.tax) || 0),
                  true
                )
              : tr.quantity +
                " 股 × " +
                tr.price +
                " 元（手續費 " +
                (tr.fee || 0) +
                "、稅 " +
                (tr.tax || 0) +
                "）";

          tradesContainer.appendChild(
            el("div", { className: "tx-row" }, [
              el("div", { className: "tx-info" }, [
                el("div", {
                  className: "tx-title",
                  textContent:
                    "[" +
                    (sideLabels[tr.side] || tr.side) +
                    "] " +
                    tr.symbol +
                    " " +
                    (tr.name || "")
                }),
                el("div", {
                  className: "tx-meta",
                  textContent: (tr.date || "--") + " · " + detailText
                })
              ]),
              el("div", { className: "row-actions" }, [
                el("button", {
                  type: "button",
                  className: "btn btn-ghost btn-sm",
                  textContent: "編輯",
                  onClick: function () {
                    openTradeModal(tr);
                  }
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-danger btn-sm",
                  textContent: "刪除",
                  onClick: function () {
                    if (window.confirm("確定要刪除此筆投資交易嗎？所有績效將自動重新計算。")) {
                      deleteDoc("trades", tr.id);
                    }
                  }
                })
              ])
            ])
          );
        });
      }
    }

    renderDividendCalendarSection();
  }

  function renderDividendCalendarSection() {
    const yearEl = document.getElementById("div-year-label");
    if (yearEl) yearEl.textContent = state.dividendYear + " 年";

    const cal = Engine.computeDividendCalendar(state.trades, state.dividendYear);
    const totEl = document.getElementById("div-year-total");
    if (totEl) totEl.textContent = formatTwd(cal.totalTwd, false);
    const avgEl = document.getElementById("div-year-monthly-avg");
    if (avgEl) avgEl.textContent = formatTwd(cal.monthlyAverageTwd, false);
    const topEl = document.getElementById("div-top-symbol");
    if (topEl) {
      topEl.textContent =
        cal.topContributors.length > 0
          ? cal.topContributors[0].symbol + "（" + formatTwd(cal.topContributors[0].totalTwd, false) + "）"
          : "尚無股利紀錄";
    }

    if (state.route === "/portfolio") {
      renderDividendCalendarChart(cal);
    }
  }

  function renderDividendCalendarChart(cal) {
    const chart = getOrCreateChart("chart-dividend-calendar");
    if (!chart) return;
    const textColor = getChartTextColor();
    chart.setOption({
      tooltip: {
        trigger: "axis",
        valueFormatter: function (v) {
          return formatTwd(v, false);
        }
      },
      grid: { left: 16, right: 16, top: 18, bottom: 24, containLabel: true },
      xAxis: {
        type: "category",
        data: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
        axisLabel: { color: textColor }
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: textColor,
          formatter: function (v) {
            return state.privacyMask ? "•••" : v;
          }
        },
        splitLine: { lineStyle: { opacity: 0.16 } }
      },
      series: [
        {
          name: "現金股利",
          type: "bar",
          barMaxWidth: 26,
          itemStyle: { color: "#0f766e", borderRadius: [6, 6, 0, 0] },
          data: cal.monthlyTwd
        }
      ]
    });
  }

  /* ==================== 6. 預算管理與週期性收支 (#/budget) ==================== */
  function getBudgetConfigForMonth(yyyymm) {
    if (state.budgets && state.budgets[yyyymm]) return state.budgets[yyyymm];
    if (state.budgets && state.budgets.default) return state.budgets.default;
    return { total: 0, byCategory: {}, rollover: false };
  }

  async function processDueRecurringRules() {
    if (state.recurringProcessing) return;
    if (state.mode !== "cloud" && state.mode !== "local") return;
    if (!Array.isArray(state.recurringRules) || state.recurringRules.length === 0) return;

    state.recurringProcessing = true;
    try {
      const todayStr = getTaipeiTodayStr();
      const curMonth = todayStr.slice(0, 7);
      const todayDay = Number(todayStr.slice(8, 10));
      let createdCount = 0;

      for (let i = 0; i < state.recurringRules.length; i++) {
        const rule = state.recurringRules[i];
        if (!rule.enabled) continue;
        const targetDay = Math.min(28, Math.max(1, Number(rule.dayOfMonth) || 1));
        if (todayDay < targetDay) continue;
        if (rule.lastAppliedMonth === curMonth) continue;

        const txId = "rec_" + rule.id + "_" + curMonth.replace("-", "");
        const alreadyExists = state.transactions.some(function (t) {
          return t.id === txId;
        });
        if (!alreadyExists) {
          const dateStr = curMonth + "-" + String(targetDay).padStart(2, "0");
          const acc = state.accounts.find(function (a) {
            return a.id === rule.accountId;
          });
          await saveDoc("transactions", txId, {
            type: rule.type || "expense",
            amount: Math.abs(Math.round(Number(rule.amount) || 0)),
            currency: (acc && acc.currency) || rule.currency || "TWD",
            accountId: rule.accountId || "",
            toAccountId: "",
            categoryId: rule.categoryId || "",
            dateStr: dateStr,
            note: "[週期自動] " + (rule.title || ""),
            tags: ["週期收支"]
          });
          createdCount += 1;
        }
        await saveDoc(
          "recurringRules",
          rule.id,
          Object.assign({}, rule, { lastAppliedMonth: curMonth })
        );
      }

      if (createdCount > 0) {
        showToast("已自動補記 " + createdCount + " 筆本月到期固定收支");
      }
    } finally {
      state.recurringProcessing = false;
    }
  }

  function renderBudgetPage(model) {
    const labelEl = document.getElementById("budget-month-label");
    if (labelEl) labelEl.textContent = state.budgetMonth.replace("-", " 年 ") + " 月";

    const curMonth = state.budgetMonth;
    const prevMonth = shiftMonthStr(curMonth, -1);
    const curCfg = getBudgetConfigForMonth(curMonth);
    const prevCfg = getBudgetConfigForMonth(prevMonth);
    const curRep = Engine.computeMonthlyReport(state.transactions, curMonth, model.categoriesMap, state.fxRates);
    const prevRep = Engine.computeMonthlyReport(state.transactions, prevMonth, model.categoriesMap, state.fxRates);
    const status = Engine.computeBudgetStatus(curCfg, prevCfg, curRep, prevRep, state.categories);

    // 總預算進度條
    const totalWrap = document.getElementById("budget-total-progress-wrap");
    if (totalWrap) {
      clearNode(totalWrap);
      if (status.effectiveTotalTwd <= 0) {
        totalWrap.appendChild(
          el("p", { className: "muted-note", textContent: "尚未設定本月總預算，請於下方輸入金額並儲存。" })
        );
      } else {
        const fillClass =
          "progress-fill" +
          (status.totalLevel === "over" ? " is-over" : status.totalLevel === "warn" ? " is-warn" : "");
        totalWrap.appendChild(
          el("div", { className: "toolbar-between" }, [
            el("strong", {
              textContent:
                "已支出 " + formatTwd(status.spentTotalTwd, false) + " ／ 預算 " + formatTwd(status.effectiveTotalTwd, false)
            }),
            el("strong", {
              className: status.remainingTotalTwd < 0 ? "val-neg" : "val-pos",
              textContent:
                status.totalPct.toFixed(1) + "%（剩餘 " + formatTwd(status.remainingTotalTwd, false) + "）"
            })
          ])
        );
        totalWrap.appendChild(
          el("div", { className: "progress-track" }, [
            el("div", {
              className: fillClass,
              style: "width:" + Math.min(100, status.totalPct).toFixed(1) + "%"
            })
          ])
        );
        if (status.rolloverBonusTwd > 0) {
          totalWrap.appendChild(
            el("p", {
              className: "muted-note",
              textContent: "含上月未用完滾入金額：+" + formatTwd(status.rolloverBonusTwd, false)
            })
          );
        }
      }
    }

    // 填寫預算表單
    const form = document.getElementById("form-budget");
    if (form && (!document.activeElement || !form.contains(document.activeElement))) {
      document.getElementById("budget-total-input").value = curCfg.total || "";
      document.getElementById("budget-rollover-chk").checked = Boolean(curCfg.rollover);
      const catInputs = document.getElementById("budget-category-inputs");
      clearNode(catInputs);
      status.categoryRows.forEach(function (row) {
        catInputs.appendChild(
          el("div", { className: "form-field" }, [
            el("label", {
              for: "budget-cat-" + row.categoryId,
              className: "form-label",
              textContent: row.icon + " " + row.name + "預算"
            }),
            el("input", {
              id: "budget-cat-" + row.categoryId,
              type: "number",
              min: "0",
              step: "100",
              className: "form-input",
              dataset: { budgetCatId: row.categoryId },
              value: row.limitTwd > 0 ? row.limitTwd : "",
              placeholder: "未設定"
            })
          ])
        );
      });
    }

    // 分類預算進度條
    const barsWrap = document.getElementById("budget-category-bars");
    if (barsWrap) {
      clearNode(barsWrap);
      const activeRows = status.categoryRows.filter(function (r) {
        return r.limitTwd > 0 || r.spentTwd > 0;
      });
      if (activeRows.length === 0) {
        barsWrap.appendChild(el("div", { className: "empty-state", textContent: "尚無本月支出或分類預算。" }));
      } else {
        activeRows.forEach(function (r) {
          const fillCls =
            "progress-fill" + (r.level === "over" ? " is-over" : r.level === "warn" ? " is-warn" : "");
          const badgeText =
            r.level === "over"
              ? "超支 " + r.pct.toFixed(0) + "%"
              : r.level === "warn"
              ? "警示 " + r.pct.toFixed(0) + "%"
              : r.limitTwd > 0
              ? r.pct.toFixed(0) + "%"
              : "未設預算";

          barsWrap.appendChild(
            el("div", { className: "fx-info-box" }, [
              el("div", { className: "toolbar-between" }, [
                el("strong", { textContent: r.icon + " " + r.name }),
                el("span", {
                  className: r.level === "over" ? "stale-badge" : "tx-meta",
                  textContent:
                    formatTwd(r.spentTwd, false) +
                    (r.limitTwd > 0 ? " / " + formatTwd(r.limitTwd, false) : "") +
                    "（" +
                    badgeText +
                    "）"
                })
              ]),
              r.limitTwd > 0
                ? el("div", { className: "progress-track" }, [
                    el("div", {
                      className: fillCls,
                      style: "width:" + Math.min(100, r.pct).toFixed(1) + "%"
                    })
                  ])
                : null
            ])
          );
        });
      }
    }

    // 週期性收支清單
    const recWrap = document.getElementById("recurring-list-container");
    if (recWrap) {
      clearNode(recWrap);
      if (state.recurringRules.length === 0) {
        recWrap.appendChild(
          el("div", {
            className: "empty-state",
            textContent: "尚未建立固定薪資、房租或訂閱自動記帳項目。"
          })
        );
      } else {
        state.recurringRules.forEach(function (rule) {
          const cat = model.categoriesMap[rule.categoryId];
          const acc = model.accountsMap[rule.accountId];
          recWrap.appendChild(
            el("div", { className: "tx-row" }, [
              el("div", { className: "tx-row-main" }, [
                el("span", { className: "tx-icon", textContent: cat ? cat.icon : "🔁" }),
                el("div", { className: "tx-info" }, [
                  el("div", {
                    className: "tx-title",
                    textContent: rule.title + (rule.enabled ? "" : "（已暫停）")
                  }),
                  el("div", {
                    className: "tx-meta",
                    textContent:
                      "每月 " +
                      rule.dayOfMonth +
                      " 日 · " +
                      (acc ? acc.name : "未指定帳戶") +
                      (rule.lastAppliedMonth ? " · 最近入帳：" + rule.lastAppliedMonth : "")
                  })
                ])
              ]),
              el("div", { className: "tx-row-right" }, [
                el("strong", {
                  className: "tx-amount " + (rule.type === "income" ? "val-pos" : "val-neg"),
                  textContent:
                    (rule.type === "income" ? "+" : "-") + formatTwd(rule.amount, false)
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-secondary btn-sm",
                  textContent: rule.enabled ? "暫停" : "啟用",
                  onClick: function () {
                    saveDoc(
                      "recurringRules",
                      rule.id,
                      Object.assign({}, rule, { enabled: !rule.enabled })
                    );
                  }
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-danger btn-sm",
                  textContent: "刪除",
                  onClick: function () {
                    deleteDoc("recurringRules", rule.id);
                  }
                })
              ])
            ])
          );
        });
      }
    }

    renderDividendCalendarSection();
  }

  function renderDividendCalendarSection() {
    const yearEl = document.getElementById("div-year-label");
    if (yearEl) yearEl.textContent = state.dividendYear + " 年";

    const cal = Engine.computeDividendCalendar(state.trades, state.dividendYear);
    const totEl = document.getElementById("div-year-total");
    if (totEl) totEl.textContent = formatTwd(cal.totalTwd, false);
    const avgEl = document.getElementById("div-year-monthly-avg");
    if (avgEl) avgEl.textContent = formatTwd(cal.monthlyAverageTwd, false);
    const topEl = document.getElementById("div-top-symbol");
    if (topEl) {
      topEl.textContent =
        cal.topContributors.length > 0
          ? cal.topContributors[0].symbol + "（" + formatTwd(cal.topContributors[0].totalTwd, false) + "）"
          : "尚無股利紀錄";
    }

    if (state.route === "/portfolio") {
      renderDividendCalendarChart(cal);
    }
  }

  function renderDividendCalendarChart(cal) {
    const chart = getOrCreateChart("chart-dividend-calendar");
    if (!chart) return;
    const textColor = getChartTextColor();
    chart.setOption({
      tooltip: {
        trigger: "axis",
        valueFormatter: function (v) {
          return formatTwd(v, false);
        }
      },
      grid: { left: 16, right: 16, top: 18, bottom: 24, containLabel: true },
      xAxis: {
        type: "category",
        data: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
        axisLabel: { color: textColor }
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: textColor,
          formatter: function (v) {
            return state.privacyMask ? "•••" : v;
          }
        },
        splitLine: { lineStyle: { opacity: 0.16 } }
      },
      series: [
        {
          name: "現金股利",
          type: "bar",
          barMaxWidth: 26,
          itemStyle: { color: "#0f766e", borderRadius: [6, 6, 0, 0] },
          data: cal.monthlyTwd
        }
      ]
    });
  }

  /* ==================== 7. 理財目標追蹤 (#/goals) ==================== */
  function renderGoalsPage(model) {
    const container = document.getElementById("goals-container");
    if (!container) return;
    clearNode(container);

    const evaluated = Engine.computeGoalProgress(state.goals, model.accountBalances, model.todayStr);
    if (evaluated.length === 0) {
      container.appendChild(
        el("div", {
          className: "card empty-state",
          textContent: "尚未建立任何理財目標，點擊右上角「＋ 新增理財目標」開始設定！"
        })
      );
      return;
    }

    const groups = [
      { key: "short", title: "短期目標（1 年內）" },
      { key: "mid", title: "中期目標（1–5 年）" },
      { key: "long", title: "長期目標（5 年以上）" }
    ];

    groups.forEach(function (grp) {
      const items = evaluated.filter(function (g) {
        return g.horizon === grp.key;
      });
      if (items.length === 0) return;

      const listNode = el("div", { className: "stack-sm" });
      items.forEach(function (g) {
        const rawGoal = state.goals.find(function (x) {
          return x.id === g.id;
        });
        listNode.appendChild(
          el("div", { className: "fx-info-box" }, [
            el("div", { className: "toolbar-between" }, [
              el("strong", { textContent: (g.achieved ? "🎉 " : "🎯 ") + g.name }),
              el("div", { className: "row-actions" }, [
                el("button", {
                  type: "button",
                  className: "btn btn-ghost btn-sm",
                  textContent: "編輯",
                  onClick: function () {
                    openGoalModal(rawGoal);
                  }
                }),
                el("button", {
                  type: "button",
                  className: "btn btn-danger btn-sm",
                  textContent: "刪除",
                  onClick: function () {
                    deleteDoc("goals", g.id);
                  }
                })
              ])
            ]),
            el("div", { className: "toolbar-between", style: "margin-top:6px;" }, [
              el("span", {
                className: "tx-meta",
                textContent:
                  "目前累積 " +
                  formatTwd(g.currentTwd, false) +
                  " ／ 目標 " +
                  formatTwd(g.targetTwd, false) +
                  "（" +
                  g.pct.toFixed(1) +
                  "%）"
              }),
              el("strong", {
                className: g.achieved ? "val-pos" : "",
                textContent: g.achieved
                  ? "已達成目標！"
                  : "剩餘 " +
                    g.monthsLeft +
                    " 個月 · 每月需存 " +
                    formatTwd(g.monthlyRequiredTwd, false)
              })
            ]),
            el("div", { className: "progress-track" }, [
              el("div", {
                className: "progress-fill",
                style: "width:" + g.pct.toFixed(1) + "%"
              })
            ])
          ])
        );
      });

      container.appendChild(
        el("div", { className: "card" }, [
          el("h2", { className: "card-title", textContent: grp.title }),
          listNode
        ])
      );
    });
  }

  /* ==================== 8. 財務健檢與風險指標 (#/insights) ==================== */
  function renderInsightsPage(model) {
    const risk = Engine.computeRiskInsights(
      model.accountBalances,
      state.transactions,
      model.portfolio,
      state.snapshots,
      state.fxRates,
      model.todayStr,
      state.concentrationThresholdPct
    );

    const emEl = document.getElementById("insight-emergency-months");
    const emSub = document.getElementById("insight-emergency-detail");
    if (emEl && emSub) {
      if (risk.emergencyMonths !== null) {
        emEl.textContent = risk.emergencyMonths.toFixed(1) + " 個月";
        emEl.className = "kpi-num " + (risk.emergencyMonths >= 6 ? "val-pos" : "val-neg");
        emSub.textContent =
          "現金活存 " +
          formatTwd(risk.liquidCashTwd, false) +
          " ÷ 平均月支出 " +
          formatTwd(risk.avgMonthlyExpenseTwd, false);
      } else {
        emEl.textContent = "--";
        emSub.textContent = "現金活存 " + formatTwd(risk.liquidCashTwd, false) + "（尚無近 6 月支出紀錄）";
      }
    }

    const topEl = document.getElementById("insight-top-concentration");
    const topSub = document.getElementById("insight-concentration-status");
    if (topEl && topSub) {
      if (risk.concentrations.length > 0) {
        const top = risk.concentrations[0];
        topEl.textContent = top.symbol + " " + top.sharePct.toFixed(1) + "%";
        topEl.className = "kpi-num " + (top.exceeds ? "val-neg" : "val-pos");
        topSub.textContent = top.exceeds
          ? "⚠️ 已超過集中度警戒門檻 " + risk.concentrationThresholdPct + "%"
          : "✅ 低於集中度門檻 " + risk.concentrationThresholdPct + "%";
      } else {
        topEl.textContent = "--";
        topSub.textContent = "尚無持股部位";
      }
    }

    const mddEl = document.getElementById("insight-mdd");
    const mddSub = document.getElementById("insight-mdd-sub");
    if (mddEl && mddSub) {
      mddEl.textContent = risk.maxDrawdownPct !== null ? "-" + risk.maxDrawdownPct.toFixed(2) + "%" : "--";
      mddSub.textContent = "依 " + risk.snapshotCount + " 筆歷史淨值快照計算";
    }

    const volEl = document.getElementById("insight-vol");
    if (volEl) {
      volEl.textContent = risk.annualizedVolPct !== null ? risk.annualizedVolPct.toFixed(2) + "%" : "--";
    }

    // 持股集中度列表
    const concList = document.getElementById("insight-concentration-list");
    if (concList) {
      clearNode(concList);
      if (risk.concentrations.length === 0) {
        concList.appendChild(el("div", { className: "empty-state", textContent: "尚無未平倉持股部位。" }));
      } else {
        risk.concentrations.forEach(function (c) {
          concList.appendChild(
            el("div", { className: "fx-info-box" }, [
              el("div", { className: "toolbar-between" }, [
                el("strong", { textContent: c.symbol + " " + c.name }),
                el("span", {
                  className: c.exceeds ? "stale-badge" : "tx-meta",
                  textContent:
                    formatTwd(c.marketValueTwd, false) +
                    "（佔比 " +
                    c.sharePct.toFixed(1) +
                    "%）"
                })
              ]),
              el("div", { className: "progress-track" }, [
                el("div", {
                  className: "progress-fill" + (c.exceeds ? " is-over" : ""),
                  style: "width:" + Math.min(100, c.sharePct).toFixed(1) + "%"
                })
              ])
            ])
          );
        });
      }
    }

    renderInvestmentSimulationPreview(model);
    if (state.route === "/insights") {
      renderMonteCarloSection(model);
    }
  }

  function renderMonteCarloSection(passedModel) {
    const model = passedModel || getDerivedModel();
    const chartEl = document.getElementById("chart-monte-carlo");
    if (!chartEl || typeof Engine.computeMonteCarloSimulation !== "function") return;

    const years = Number((document.getElementById("mc-years") || {}).value) || 10;
    const monthly = Number((document.getElementById("mc-monthly") || {}).value) || 0;
    const retPct = Number((document.getElementById("mc-ret") || {}).value) || 6;
    const volPct = Number((document.getElementById("mc-vol") || {}).value) || 15;

    const sim = Engine.computeMonteCarloSimulation(
      model.allocation.netWorthTwd,
      monthly,
      retPct,
      volPct,
      years,
      1000
    );

    const p10El = document.getElementById("mc-val-p10");
    const p50El = document.getElementById("mc-val-p50");
    const p90El = document.getElementById("mc-val-p90");
    if (p10El) p10El.textContent = formatTwd(sim.endP10, false);
    if (p50El) p50El.textContent = formatTwd(sim.endP50, false);
    if (p90El) p90El.textContent = formatTwd(sim.endP90, false);

    const chart = getOrCreateChart("chart-monte-carlo");
    if (!chart) return;
    const textColor = getChartTextColor();

    chart.setOption({
      tooltip: { trigger: "axis" },
      legend: {
        data: ["樂觀情境 P90", "中位數 P50", "悲觀情境 P10"],
        textStyle: { color: textColor }
      },
      grid: { left: 68, right: 24, top: 42, bottom: 32 },
      xAxis: {
        type: "category",
        data: sim.yearLabels,
        axisLabel: { color: textColor }
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: textColor,
          formatter: function (v) {
            return v >= 10000 ? Math.round(v / 10000) + "萬" : v;
          }
        }
      },
      series: [
        {
          name: "樂觀情境 P90",
          type: "line",
          smooth: true,
          data: sim.p90Series,
          lineStyle: { width: 2.5, color: "#15803d" },
          itemStyle: { color: "#15803d" },
          areaStyle: { color: "rgba(21, 128, 61, 0.08)" }
        },
        {
          name: "中位數 P50",
          type: "line",
          smooth: true,
          data: sim.p50Series,
          lineStyle: { width: 3, color: "#0f766e" },
          itemStyle: { color: "#0f766e" }
        },
        {
          name: "悲觀情境 P10",
          type: "line",
          smooth: true,
          data: sim.p10Series,
          lineStyle: { width: 2, type: "dashed", color: "#be123c" },
          itemStyle: { color: "#be123c" }
        }
      ]
    });
  }

  function renderInvestmentSimulationPreview(passedModel) {
    const model = passedModel || getDerivedModel();
    const previewWrap = document.getElementById("sim-allocation-preview");
    if (!previewWrap) return;
    clearNode(previewWrap);

    const addAmt = Math.max(0, Math.round(Number((document.getElementById("sim-invest-amount") || {}).value) || 0));
    const addClass = (document.getElementById("sim-invest-class") || {}).value || "equity";
    const totalAfter = model.allocation.grossAssetsTwd + addAmt;

    model.allocation.rebalanceRows.forEach(function (r) {
      const nextAmt = r.key === addClass ? r.amountTwd + addAmt : r.amountTwd;
      const nextPct = totalAfter > 0 ? (nextAmt / totalAfter) * 100 : 0;
      const diffPct = nextPct - r.actualPct;
      previewWrap.appendChild(
        el("div", { className: "toolbar-between fx-info-box" }, [
          el("strong", { textContent: r.label }),
          el("span", {
            textContent:
              r.actualPct.toFixed(1) +
              "% → " +
              nextPct.toFixed(1) +
              "%（" +
              formatPct(diffPct, true) +
              "｜目標 " +
              r.targetPct +
              "%）"
          })
        ])
      );
    });
  }

  /* ==================== 9. 未來財務複利試算 (#/projection) ==================== */
  function renderProjectionPage(model) {
    const startInput = document.getElementById("proj-start-nw");
    const saveInput = document.getElementById("proj-monthly-save");
    if (!startInput || !saveInput) return;

    if (!startInput.value) {
      startInput.value = model.allocation.netWorthTwd;
    }
    if (!saveInput.value) {
      // 計算近 12 個月平均月結餘作為預設值
      const curMonth = model.todayStr.slice(0, 7);
      let sumNet = 0;
      let activeM = 0;
      for (let i = 0; i < 12; i++) {
        const mStr = shiftMonthStr(curMonth, -i);
        const rep = Engine.computeMonthlyReport(state.transactions, mStr, model.categoriesMap, state.fxRates);
        if (rep.recordCount > 0) {
          sumNet += rep.netTwd;
          activeM += 1;
        }
      }
      saveInput.value = activeM > 0 ? Math.max(0, Math.round(sumNet / activeM)) : 10000;
    }

    const startNw = Number(startInput.value) || 0;
    const monthlySave = Number(saveInput.value) || 0;
    const baseRate = Number(document.getElementById("proj-rate").value) || 5;
    const inflation = Number(document.getElementById("proj-inflation").value) || 2;
    const years = Number(document.getElementById("proj-years").value) || 15;

    document.getElementById("proj-years-label").textContent = years;
    document.getElementById("proj-label-cons").textContent = "保守情境（" + (baseRate - 2).toFixed(1) + "%）";
    document.getElementById("proj-label-neut").textContent = "中性情境（" + baseRate.toFixed(1) + "%）";
    document.getElementById("proj-label-opt").textContent = "樂觀情境（" + (baseRate + 2).toFixed(1) + "%）";

    const proj = Engine.computeFutureProjection(startNw, monthlySave, baseRate, inflation, years);
    document.getElementById("proj-val-cons").textContent = formatTwd(proj.endConservativeTwd, false);
    document.getElementById("proj-val-neut").textContent = formatTwd(proj.endNeutralTwd, false);
    document.getElementById("proj-val-opt").textContent = formatTwd(proj.endOptimisticTwd, false);

    if (state.route === "/projection") {
      renderProjectionChart(proj);
      renderInstallmentCalculator();
    }
  }

  function renderInstallmentCalculator() {
    const pEl = document.getElementById("inst-principal");
    const mEl = document.getElementById("inst-months");
    const rEl = document.getElementById("inst-rate");
    if (!pEl || !mEl || !rEl) return;

    const res = Engine.computeInstallmentPlan(pEl.value, mEl.value, rEl.value);
    document.getElementById("inst-monthly-val").textContent = formatTwd(res.monthlyPayment, false);
    document.getElementById("inst-total-val").textContent = formatTwd(res.totalPayment, false);
    document.getElementById("inst-interest-val").textContent = formatTwd(res.totalInterest, false);
  }

  function renderProjectionChart(proj) {
    const chart = getOrCreateChart("chart-projection");
    if (!chart) return;
    const textColor = getChartTextColor();

    chart.setOption({
      tooltip: {
        trigger: "axis",
        valueFormatter: function (v) {
          return formatTwd(v, false);
        }
      },
      legend: {
        top: 0,
        textStyle: { color: textColor }
      },
      grid: { left: 16, right: 20, top: 38, bottom: 24, containLabel: true },
      xAxis: {
        type: "category",
        data: proj.yearLabels,
        axisLabel: { color: textColor }
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: textColor,
          formatter: function (v) {
            if (state.privacyMask) return "•••";
            if (Math.abs(v) >= 10000) return (v / 10000).toFixed(0) + "萬";
            return v;
          }
        },
        splitLine: { lineStyle: { opacity: 0.16 } }
      },
      series: [
        {
          name: "保守情境",
          type: "line",
          smooth: true,
          data: proj.conservative,
          lineStyle: { width: 2, type: "dashed", color: "#64748b" },
          itemStyle: { color: "#64748b" }
        },
        {
          name: "中性情境",
          type: "line",
          smooth: true,
          data: proj.neutral,
          lineStyle: { width: 3, color: "#0f766e" },
          itemStyle: { color: "#0f766e" }
        },
        {
          name: "樂觀情境",
          type: "line",
          smooth: true,
          data: proj.optimistic,
          lineStyle: { width: 2.5, color: "#2563eb" },
          itemStyle: { color: "#2563eb" }
        }
      ]
    });
  }

  /* ==================== 10. 即時行情與技術風險監控 (#/market — LiveMonitor 邏輯) ==================== */
  function closeMarketWebSocket() {
    if (state.marketMonitor.ws) {
      try {
        state.marketMonitor.ws.close();
      } catch (_) {}
      state.marketMonitor.ws = null;
    }
  }

  function setMarketLiveBadge(text, isLive) {
    const badge = document.getElementById("market-live-badge");
    if (!badge) return;
    badge.textContent = text;
    badge.className = "status-pill " + (isLive ? "status-pill--online" : "status-pill--offline");
  }

  async function loadMarketMonitor(rawSymbol, interval) {
    closeMarketWebSocket();
    const sym = String(rawSymbol || "BTC").trim().toUpperCase();
    const tf = interval || "1m";
    state.marketMonitor.symbol = sym;
    state.marketMonitor.interval = tf;
    state.marketMonitor.klines = [];

    const inp = document.getElementById("market-symbol-input");
    if (inp) inp.value = sym;
    const sel = document.getElementById("market-interval-select");
    if (sel) sel.value = tf;

    const usdTwdRate = (state.fxRates.USD_TWD && Number(state.fxRates.USD_TWD.rate)) || 32.5;
    const isCrypto = /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE)$/.test(sym) || /USDT$/.test(sym);
    const isFx = /^(USDTWD|JPYTWD)$/.test(sym);

    setMarketLiveBadge("載入中…", false);
    const applyBtn = document.getElementById("btn-apply-quote-to-portfolio");
    if (applyBtn) applyBtn.hidden = true;

    if (isCrypto) {
      const pair = /USDT$/.test(sym) ? sym : sym + "USDT";
      const baseSym = pair.replace(/USDT$/, "");
      state.marketMonitor.marketType = "crypto";
      state.marketMonitor.sourceLabel = "Binance Public API（" + pair + "）";

      try {
        const url =
          "https://data-api.binance.vision/api/v3/klines?symbol=" +
          encodeURIComponent(pair) +
          "&interval=" +
          encodeURIComponent(tf) +
          "&limit=180";
        const res = await fetch(url);
        if (!res.ok) throw new Error("HTTP " + res.status);
        const rows = await res.json();
        const klines = rows.map(function (r) {
          return {
            timeMs: Number(r[0]),
            open: Number(r[1]),
            high: Number(r[2]),
            low: Number(r[3]),
            close: Number(r[4]),
            volume: Number(r[5])
          };
        });
        state.marketMonitor.klines = klines;
        if (klines.length > 0) {
          const firstOpen = klines[0].open;
          const lastClose = klines[klines.length - 1].close;
          state.marketMonitor.latestPriceUsd = lastClose;
          state.marketMonitor.latestPriceTwd = Math.round(lastClose * usdTwdRate);
          state.marketMonitor.changePct = firstOpen > 0 ? ((lastClose - firstOpen) / firstOpen) * 100 : 0;
          state.marketMonitor.quoteTimeStr = new Date().toLocaleTimeString("zh-TW", { hour12: false });
          if (applyBtn) {
            applyBtn.dataset.applySym = baseSym;
            applyBtn.hidden = false;
          }
        }
        renderMarketView();
        startBinanceKlineStream(pair, tf, usdTwdRate);
      } catch (err) {
        setMarketLiveBadge("連線失敗", false);
        document.getElementById("market-quote-meta").textContent =
          "無法取得 Binance 行情：" + (err && err.message ? err.message : "網路異常");
      }
      return;
    }

    if (isFx) {
      state.marketMonitor.marketType = "fx";
      state.marketMonitor.sourceLabel = "ExchangeRate OpenAPI（" + sym + "）";
      try {
        const res = await fetch("https://open.er-api.com/v6/latest/TWD");
        const json = await res.json();
        const rate =
          sym === "USDTWD"
            ? 1 / Number(json.rates.USD)
            : 1 / Number(json.rates.JPY);
        state.marketMonitor.latestPriceUsd = 0;
        state.marketMonitor.latestPriceTwd = rate;
        state.marketMonitor.changePct = 0;
        state.marketMonitor.quoteTimeStr = (json.time_last_update_utc || "").slice(0, 16);
        setMarketLiveBadge("最新參考匯率", true);
        renderMarketFxOrStockSummary(sym, rate.toFixed(sym === "JPYTWD" ? 4 : 3) + " TWD");
      } catch (err) {
        setMarketLiveBadge("查詢失敗", false);
      }
      return;
    }

    // 台股／美股：透過 FinMind OpenAPI 取得近 180 天日 K 線與技術指標（支援 0050、2330、MU 等）
    const isUsStock = /^[A-Z]{1,6}$/.test(sym) && !isCrypto && !isFx;
    state.marketMonitor.marketType = isUsStock ? "us" : "tw";
    state.marketMonitor.sourceLabel =
      (isUsStock ? "FinMind 美股日線（" : "FinMind 台股日線（") + sym + "）";
    state.marketMonitor.interval = "1d";
    setMarketLiveBadge("載入日線 K 棒中…", false);

    try {
      const startDate = shiftDateStr(getTaipeiTodayStr(), -210);
      const dataset = isUsStock ? "USStockPrice" : "TaiwanStockPrice";
      const res = await fetch(
        "https://api.finmindtrade.com/api/v4/data?dataset=" +
          dataset +
          "&data_id=" +
          encodeURIComponent(sym) +
          "&start_date=" +
          startDate
      );
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      const rows = Array.isArray(json && json.data) ? json.data : [];
      if (rows.length > 0) {
        const klines = rows
          .map(function (r) {
            const open = Number(isUsStock ? r.Open : r.open);
            const high = Number(isUsStock ? r.High : r.max);
            const low = Number(isUsStock ? r.Low : r.min);
            const close = Number(isUsStock ? r.Close : r.close);
            const vol = Number(isUsStock ? r.Volume : r.Trading_Volume) || 0;
            const timeMs = Date.parse(String(r.date || "").slice(0, 10) + "T00:00:00Z");
            return { timeMs: timeMs, open: open, high: high, low: low, close: close, volume: vol };
          })
          .filter(function (k) {
            return Number.isFinite(k.timeMs) && k.close > 0;
          });

        if (klines.length > 0) {
          const last = klines[klines.length - 1];
          const first = klines[0];
          state.marketMonitor.klines = klines;
          state.marketMonitor.latestPriceUsd = isUsStock ? last.close : 0;
          state.marketMonitor.latestPriceTwd = isUsStock
            ? Math.round(last.close * usdTwdRate)
            : last.close;
          state.marketMonitor.changePct =
            first.open > 0 ? ((last.close - first.open) / first.open) * 100 : 0;
          state.marketMonitor.quoteTimeStr = String(rows[rows.length - 1].date || "").slice(0, 10);
          setMarketLiveBadge("日線 K 棒已更新", true);
          if (applyBtn) {
            applyBtn.dataset.applySym = sym;
            applyBtn.hidden = true;
          }
          renderMarketView();
          return;
        }
      }
    } catch (_) {}

    const mp = state.marketPrices[sym];
    if (mp && Number(mp.close) > 0) {
      state.marketMonitor.latestPriceTwd = Number(mp.close);
      state.marketMonitor.quoteTimeStr = mp.priceDate || "--";
      setMarketLiveBadge("每日收盤價", true);
      renderMarketFxOrStockSummary(sym + " " + (mp.name || ""), formatTwd(mp.close, false));
    } else {
      setMarketLiveBadge("查無該檔報價", false);
      renderMarketFxOrStockSummary(sym, "查無該檔即時或日線報價，請確認代號是否正確");
    }
  }

  function startBinanceKlineStream(pair, interval, usdTwdRate) {
    closeMarketWebSocket();
    const wsUrl =
      "wss://stream.binance.com:9443/ws/" +
      pair.toLowerCase() +
      "@kline_" +
      interval;
    try {
      const ws = new WebSocket(wsUrl);
      state.marketMonitor.ws = ws;
      ws.onopen = function () {
        setMarketLiveBadge("🟢 即時推播中 (WS)", true);
      };
      ws.onmessage = function (ev) {
        const msg = JSON.parse(ev.data);
        if (!msg || !msg.k) return;
        const k = msg.k;
        const bar = {
          timeMs: Number(k.t),
          open: Number(k.o),
          high: Number(k.h),
          low: Number(k.l),
          close: Number(k.c),
          volume: Number(k.v)
        };
        const arr = state.marketMonitor.klines;
        if (arr.length > 0 && arr[arr.length - 1].timeMs === bar.timeMs) {
          arr[arr.length - 1] = bar;
        } else {
          arr.push(bar);
          if (arr.length > 180) arr.shift();
        }
        if (arr.length > 0) {
          const firstOpen = arr[0].open;
          state.marketMonitor.latestPriceUsd = bar.close;
          state.marketMonitor.latestPriceTwd = Math.round(bar.close * usdTwdRate);
          state.marketMonitor.changePct = firstOpen > 0 ? ((bar.close - firstOpen) / firstOpen) * 100 : 0;
          state.marketMonitor.quoteTimeStr = new Date().toLocaleTimeString("zh-TW", { hour12: false });
        }
        const now = Date.now();
        if (now - state.marketMonitor.lastWsRenderMs > 700) {
          state.marketMonitor.lastWsRenderMs = now;
          if (state.route === "/market") renderMarketView();
        }
      };
      ws.onerror = function () {
        setMarketLiveBadge("即時連線中斷", false);
      };
    } catch (_) {
      setMarketLiveBadge("REST 快照", true);
    }
  }

  function renderMarketFxOrStockSummary(title, displayPrice) {
    document.getElementById("market-source-label").textContent =
      "資料來源：" + state.marketMonitor.sourceLabel;
    document.getElementById("market-quote-price").textContent = displayPrice;
    document.getElementById("market-quote-change").textContent = title;
    document.getElementById("market-quote-change").className = "delta-badge";
    document.getElementById("market-quote-meta").textContent =
      "資料日期／時間：" + (state.marketMonitor.quoteTimeStr || "--") + "（日線圖與即時串流目前支援 Crypto；台股採每日 15:30 TWSE/TPEx 收盤同步）";

    const chart = getOrCreateChart("chart-market-kline");
    if (chart) chart.clear();
    ["market-risk-vol", "market-risk-var", "market-risk-mdd", "market-risk-atr-rsi"].forEach(function (id) {
      document.getElementById(id).textContent = "--";
    });
    document.getElementById("market-risk-ma-state").textContent = "Crypto 標的支援完整即時 K 線與技術指標";
  }

  function renderMarketView() {
    const mm = state.marketMonitor;
    if (
      (mm.marketType !== "crypto" && mm.marketType !== "tw" && mm.marketType !== "us") ||
      mm.klines.length === 0
    ) {
      return;
    }

    document.getElementById("market-source-label").textContent = "資料來源：" + mm.sourceLabel;
    document.getElementById("market-quote-price").textContent =
      mm.marketType === "tw"
        ? "NT$ " + Number(mm.latestPriceTwd || 0).toLocaleString("zh-TW", { maximumFractionDigits: 2 })
        : "US$ " +
          mm.latestPriceUsd.toLocaleString("en-US", { maximumFractionDigits: 2 }) +
          "（≈ " +
          formatTwd(mm.latestPriceTwd, false) +
          "）";
    const chgEl = document.getElementById("market-quote-change");
    chgEl.textContent = "區間漲跌 " + formatPct(mm.changePct, true);
    chgEl.className = "delta-badge " + (mm.changePct > 0 ? "is-pos" : mm.changePct < 0 ? "is-neg" : "");
    document.getElementById("market-quote-meta").textContent =
      "最新推播時間：" + mm.quoteTimeStr + " · K 棒週期：" + mm.interval;

    const analytics = Engine.computeMarketAnalytics(mm.klines, mm.interval);
    const risk = analytics.risk;
    if (risk) {
      document.getElementById("market-risk-vol").textContent =
        risk.annualizedVolPct !== null ? risk.annualizedVolPct.toFixed(1) + "%" : "--";
      document.getElementById("market-risk-var").textContent =
        risk.var95Pct !== null ? "-" + risk.var95Pct.toFixed(2) + "%" : "--";
      document.getElementById("market-risk-mdd").textContent =
        risk.maxDrawdownPct !== null ? "-" + risk.maxDrawdownPct.toFixed(2) + "%" : "--";
      document.getElementById("market-risk-atr-rsi").textContent =
        (risk.atr14Pct !== null ? risk.atr14Pct.toFixed(2) + "%" : "--") +
        " ／ " +
        (risk.latestRsi14 !== null ? risk.latestRsi14.toFixed(1) : "--");
      document.getElementById("market-risk-ma-state").textContent =
        "MA20: " +
        (risk.latestMa20 !== null ? risk.latestMa20.toFixed(1) : "--") +
        "｜MA60: " +
        (risk.latestMa60 !== null ? risk.latestMa60.toFixed(1) : "--");
    }

    renderMarketKlineChart(mm.klines, analytics);
  }

  function renderMarketKlineChart(klines, analytics) {
    const chart = getOrCreateChart("chart-market-kline");
    if (!chart) return;

    const sliceStart = Math.max(0, klines.length - 120);
    const bars = klines.slice(sliceStart);
    const ma20 = analytics.ma20.slice(sliceStart);
    const ma60 = analytics.ma60.slice(sliceStart);
    const rsi14 = analytics.rsi14.slice(sliceStart);
    const macdLine = analytics.macdLine.slice(sliceStart);
    const macdSig = analytics.macdSignal.slice(sliceStart);
    const macdHist = analytics.macdHist.slice(sliceStart);

    const times = bars.map(function (b) {
      const d = new Date(b.timeMs);
      return state.marketMonitor.interval === "1d"
        ? d.toISOString().slice(0, 10)
        : d.toLocaleTimeString("zh-TW", { hour12: false, hour: "2-digit", minute: "2-digit" });
    });
    const ohlc = bars.map(function (b) {
      return [b.open, b.close, b.low, b.high];
    });

    const isTw = state.gainScheme !== "intl";
    const upColor = isTw ? "#be123c" : "#15803d";
    const downColor = isTw ? "#15803d" : "#be123c";
    const textColor = getChartTextColor();

    chart.setOption({
      animation: false,
      tooltip: { trigger: "axis", axisPointer: { type: "cross" } },
      axisPointer: { link: [{ xAxisIndex: "all" }] },
      grid: [
        { left: 56, right: 18, top: 24, height: "46%" },
        { left: 56, right: 18, top: "57%", height: "16%" },
        { left: 56, right: 18, top: "79%", height: "16%" }
      ],
      xAxis: [
        { type: "category", data: times, boundaryGap: true, axisLabel: { show: false } },
        { type: "category", gridIndex: 1, data: times, axisLabel: { show: false } },
        { type: "category", gridIndex: 2, data: times, axisLabel: { color: textColor } }
      ],
      yAxis: [
        { scale: true, axisLabel: { color: textColor }, splitLine: { lineStyle: { opacity: 0.14 } } },
        { gridIndex: 1, min: 0, max: 100, splitNumber: 2, axisLabel: { color: textColor } },
        { gridIndex: 2, splitNumber: 2, axisLabel: { color: textColor } }
      ],
      series: [
        {
          name: "K線",
          type: "candlestick",
          data: ohlc,
          itemStyle: { color: upColor, color0: downColor, borderColor: upColor, borderColor0: downColor }
        },
        {
          name: "MA20",
          type: "line",
          data: ma20,
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 1.5, color: "#f59e0b" }
        },
        {
          name: "MA60",
          type: "line",
          data: ma60,
          smooth: true,
          showSymbol: false,
          lineStyle: { width: 1.5, color: "#2563eb" }
        },
        {
          name: "RSI(14)",
          type: "line",
          xAxisIndex: 1,
          yAxisIndex: 1,
          data: rsi14,
          showSymbol: false,
          lineStyle: { width: 1.5, color: "#7c3aed" }
        },
        {
          name: "MACD柱",
          type: "bar",
          xAxisIndex: 2,
          yAxisIndex: 2,
          data: macdHist.map(function (v) {
            return {
              value: v,
              itemStyle: { color: v >= 0 ? upColor : downColor }
            };
          })
        },
        {
          name: "MACD",
          type: "line",
          xAxisIndex: 2,
          yAxisIndex: 2,
          data: macdLine,
          showSymbol: false,
          lineStyle: { width: 1.2, color: "#0284c7" }
        },
        {
          name: "Signal",
          type: "line",
          xAxisIndex: 2,
          yAxisIndex: 2,
          data: macdSig,
          showSymbol: false,
          lineStyle: { width: 1.2, color: "#f59e0b" }
        }
      ]
    });
  }

  /* ==================== 11. 設定與分類管理渲染 (#/settings) ==================== */
  function renderSettingsPage() {
    const fxEl = document.getElementById("settings-fx-summary");
    if (fxEl) {
      const usd = state.fxRates.USD_TWD || Engine.DEFAULT_FX_RATES.USD_TWD;
      const jpy = state.fxRates.JPY_TWD || Engine.DEFAULT_FX_RATES.JPY_TWD;
      const eur = state.fxRates.EUR_TWD || Engine.DEFAULT_FX_RATES.EUR_TWD;
      fxEl.textContent =
        "USD/TWD = " +
        usd.rate +
        "｜JPY/TWD = " +
        jpy.rate +
        "｜EUR/TWD = " +
        eur.rate +
        "（更新日期：" +
        (usd.rateDate || "--") +
        "）";
    }

    const usedCatIds = {};
    state.transactions.forEach(function (tx) {
      if (tx.categoryId) usedCatIds[tx.categoryId] = (usedCatIds[tx.categoryId] || 0) + 1;
    });

    const catListEl = document.getElementById("categories-manage-list");
    if (!catListEl) return;
    clearNode(catListEl);

    const cats = state.categories
      .filter(function (c) {
        return c.kind === state.manageCatKind;
      })
      .sort(function (a, b) {
        return (Number(a.order) || 0) - (Number(b.order) || 0);
      });

    cats.forEach(function (cat, index) {
      const usedCount = usedCatIds[cat.id] || 0;
      catListEl.appendChild(
        el("div", { className: "tx-row" }, [
          el("div", { className: "tx-row-main" }, [
            el("span", { className: "tx-icon", textContent: cat.icon || "🏷️" }),
            el("div", { className: "tx-info" }, [
              el("div", {
                className: "tx-title",
                textContent: cat.name + (cat.archived ? "（已封存）" : "")
              }),
              el("div", {
                className: "tx-meta",
                textContent:
                  usedCount > 0
                    ? "已使用於 " + usedCount + " 筆交易（依規格不可刪除，可改名或封存）"
                    : "尚未使用"
              })
            ])
          ]),
          el("div", { className: "row-actions" }, [
            el("button", {
              type: "button",
              className: "btn btn-ghost btn-sm",
              disabled: index === 0,
              textContent: "↑",
              "aria-label": "上移",
              onClick: function () {
                swapCategoryOrder(cats[index], cats[index - 1]);
              }
            }),
            el("button", {
              type: "button",
              className: "btn btn-ghost btn-sm",
              disabled: index === cats.length - 1,
              textContent: "↓",
              "aria-label": "下移",
              onClick: function () {
                swapCategoryOrder(cats[index], cats[index + 1]);
              }
            }),
            el("button", {
              type: "button",
              className: "btn btn-ghost btn-sm",
              textContent: "改名",
              onClick: function () {
                const nextName = window.prompt("輸入新的分類名稱：", cat.name);
                if (nextName && nextName.trim()) {
                  saveDoc("categories", cat.id, Object.assign({}, cat, { name: nextName.trim() }));
                }
              }
            }),
            el("button", {
              type: "button",
              className: "btn btn-secondary btn-sm",
              textContent: cat.archived ? "解封" : "封存",
              onClick: function () {
                saveDoc("categories", cat.id, Object.assign({}, cat, { archived: !cat.archived }));
              }
            }),
            el("button", {
              type: "button",
              className: "btn btn-danger btn-sm",
              disabled: usedCount > 0,
              title: usedCount > 0 ? "已使用過的分類不可刪除" : "刪除分類",
              textContent: "刪除",
              onClick: function () {
                if (usedCount > 0) return;
                deleteDoc("categories", cat.id);
              }
            })
          ])
        ])
      );
    });
  }

  function swapCategoryOrder(catA, catB) {
    if (!catA || !catB) return;
    const ordA = Number(catA.order) || 0;
    const ordB = Number(catB.order) || 0;
    const nextA = ordA === ordB ? ordB + 1 : ordB;
    saveDoc("categories", catA.id, Object.assign({}, catA, { order: nextA }));
    saveDoc("categories", catB.id, Object.assign({}, catB, { order: ordA }));
  }

  /* ==================== Apache ECharts 圖表渲染 ==================== */
  function getOrCreateChart(domId) {
    if (typeof window.echarts === "undefined") return null;
    const dom = document.getElementById(domId);
    if (!dom || dom.clientWidth === 0) return null;
    if (state.charts[domId]) {
      return state.charts[domId];
    }
    const chart = window.echarts.init(dom);
    state.charts[domId] = chart;
    return chart;
  }

  function resizeAllCharts() {
    Object.keys(state.charts).forEach(function (k) {
      if (state.charts[k]) state.charts[k].resize();
    });
  }

  function getChartTextColor() {
    const isDark =
      state.theme === "dark" ||
      (state.theme === "system" &&
        window.matchMedia &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    return isDark ? "#cbd5e1" : "#334155";
  }

  function renderNetWorthChart() {
    const chart = getOrCreateChart("chart-networth");
    if (!chart) return;

    let snaps = state.snapshots.slice().sort(function (a, b) {
      return String(a.id).localeCompare(String(b.id));
    });

    if (state.nwRange !== "all") {
      const days = Number(state.nwRange) || 30;
      const cutoffMs = Date.now() - days * 86400000;
      snaps = snaps.filter(function (s) {
        const dStr =
          s.dateStr ||
          String(s.id).slice(0, 4) + "-" + String(s.id).slice(4, 6) + "-" + String(s.id).slice(6, 8);
        return Date.parse(dStr) >= cutoffMs;
      });
    }

    const xData = snaps.map(function (s) {
      return (
        s.dateStr ||
        String(s.id).slice(0, 4) + "-" + String(s.id).slice(4, 6) + "-" + String(s.id).slice(6, 8)
      ).slice(5);
    });
    const yData = snaps.map(function (s) {
      return Number(s.netWorth) || 0;
    });

    const textColor = getChartTextColor();
    chart.setOption({
      tooltip: {
        trigger: "axis",
        valueFormatter: function (val) {
          return formatTwd(val, false);
        }
      },
      grid: { left: 14, right: 18, top: 18, bottom: 24, containLabel: true },
      xAxis: {
        type: "category",
        data: xData,
        axisLabel: { color: textColor }
      },
      yAxis: {
        type: "value",
        axisLabel: {
          color: textColor,
          formatter: function (v) {
            if (state.privacyMask) return "•••";
            if (Math.abs(v) >= 10000) return (v / 10000).toFixed(0) + "萬";
            return v;
          }
        },
        splitLine: { lineStyle: { opacity: 0.18 } }
      },
      series: [
        {
          name: "淨資產",
          type: "line",
          smooth: true,
          symbolSize: 7,
          data: yData,
          lineStyle: { width: 3, color: "#0f766e" },
          itemStyle: { color: "#0f766e" },
          areaStyle: {
            color: "rgba(20, 184, 166, 0.18)"
          }
        }
      ]
    });
  }

  function renderHomeAllocationChart(alloc) {
    const chart = getOrCreateChart("chart-home-allocation");
    if (!chart) return;
    const data = alloc.rebalanceRows
      .filter(function (r) {
        return r.amountTwd > 0;
      })
      .map(function (r) {
        return { name: r.label, value: r.amountTwd };
      });

    chart.setOption({
      tooltip: {
        trigger: "item",
        formatter: function (params) {
          return params.name + "：" + formatTwd(params.value, false) + "（" + params.percent + "%）";
        }
      },
      legend: {
        bottom: 0,
        textStyle: { color: getChartTextColor() }
      },
      color: ["#0f766e", "#0284c7", "#f59e0b", "#2563eb", "#7c3aed", "#64748b"],
      series: [
        {
          type: "pie",
          radius: ["45%", "72%"],
          center: ["50%", "44%"],
          label: { show: false },
          data: data.length ? data : [{ name: "尚無資產", value: 1 }]
        }
      ]
    });
  }

  function renderTxCategoryChart(curRep) {
    const chart = getOrCreateChart("chart-tx-category");
    if (!chart) return;
    const list = curRep.expenseBreakdown.slice(0, 6).reverse();
    const textColor = getChartTextColor();

    chart.setOption({
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: function (val) {
          return formatTwd(val, false);
        }
      },
      grid: { left: 12, right: 24, top: 10, bottom: 20, containLabel: true },
      xAxis: {
        type: "value",
        axisLabel: { color: textColor },
        splitLine: { lineStyle: { opacity: 0.15 } }
      },
      yAxis: {
        type: "category",
        data: list.length
          ? list.map(function (i) {
              return i.icon + " " + i.name + " (" + i.pct.toFixed(0) + "%)";
            })
          : ["尚無支出"],
        axisLabel: { color: textColor }
      },
      series: [
        {
          type: "bar",
          barMaxWidth: 22,
          itemStyle: { color: "#0f766e", borderRadius: [0, 6, 6, 0] },
          data: list.length
            ? list.map(function (i) {
                return i.amountTwd;
              })
            : [0]
        }
      ]
    });
  }

  function renderAllocationDetailChart(alloc) {
    const chart = getOrCreateChart("chart-allocation-detail");
    if (!chart) return;
    const rows = alloc.dimensions[state.allocDimension] || [];

    chart.setOption({
      tooltip: {
        trigger: "item",
        formatter: function (p) {
          return p.name + "：" + formatTwd(p.value, false) + "（" + p.percent + "%）";
        }
      },
      legend: {
        bottom: 0,
        textStyle: { color: getChartTextColor() }
      },
      color: ["#0f766e", "#2563eb", "#d97706", "#7c3aed", "#db2777", "#059669"],
      series: [
        {
          type: "pie",
          radius: ["42%", "70%"],
          center: ["50%", "45%"],
          label: {
            color: getChartTextColor(),
            formatter: "{b}\n{d}%"
          },
          data: rows.length
            ? rows.map(function (r) {
                return { name: r.label, value: r.amountTwd };
              })
            : [{ name: "尚無資產資料", value: 1 }]
        }
      ]
    });
  }

  /* ==================== 彈出面板控制：10 秒快速記帳（F1） ==================== */
  function openModal(id) {
    const m = document.getElementById(id);
    if (m) m.hidden = false;
  }

  function closeModal(id) {
    const m = document.getElementById(id);
    if (m) m.hidden = true;
  }

  function setQuickTxType(type) {
    state.quickTxType = type;
    document.querySelectorAll("[data-tx-type]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.txType === type);
    });

    const catGroup = document.getElementById("quick-tx-category-group");
    const toAccWrap = document.getElementById("quick-tx-to-account-wrap");
    const accLabel = document.getElementById("quick-tx-account-label");
    const amtLabel = document.getElementById("quick-tx-amount-label");
    const adjustHint = document.getElementById("quick-tx-adjust-hint");
    const amtInput = document.getElementById("quick-tx-amount");

    if (catGroup) catGroup.hidden = type === "transfer" || type === "adjust";
    if (toAccWrap) toAccWrap.hidden = type !== "transfer";
    if (accLabel) accLabel.textContent = type === "transfer" ? "轉出帳戶" : "帳戶";
    if (adjustHint) adjustHint.hidden = type !== "adjust";
    if (amtLabel) {
      amtLabel.textContent =
        type === "adjust" ? "調整後實際餘額（負債填應付正數）" : "金額（必填）";
    }
    if (amtInput) {
      amtInput.min = type === "adjust" ? "0" : "0.01";
    }

    renderQuickCategoryChips();
  }

  function renderQuickCategoryChips() {
    const wrap = document.getElementById("quick-tx-category-chips");
    if (!wrap) return;
    clearNode(wrap);
    if (state.quickTxType !== "expense" && state.quickTxType !== "income") return;

    const cats = state.categories.filter(function (c) {
      return c.kind === state.quickTxType && !c.archived;
    });
    if (!cats.some(function (c) { return c.id === state.quickTxCategoryId; }) && cats[0]) {
      state.quickTxCategoryId = cats[0].id;
    }

    cats.forEach(function (c) {
      const selected = c.id === state.quickTxCategoryId;
      wrap.appendChild(
        el(
          "button",
          {
            type: "button",
            role: "radio",
            "aria-checked": selected ? "true" : "false",
            className: "cat-chip" + (selected ? " is-selected" : ""),
            onClick: function () {
              state.quickTxCategoryId = c.id;
              renderQuickCategoryChips();
            }
          },
          [c.icon + " " + c.name]
        )
      );
    });
  }

  function populateAccountSelects(defaultFromId) {
    const activeAccounts = state.accounts.filter(function (a) {
      return !a.archived;
    });
    const list = activeAccounts.length ? activeAccounts : state.accounts;

    ["quick-tx-account", "quick-tx-to-account", "trade-account"].forEach(function (selId) {
      const sel = document.getElementById(selId);
      if (!sel) return;
      clearNode(sel);
      if (selId === "trade-account") {
        sel.appendChild(el("option", { value: "", textContent: "（不綁定帳戶）" }));
      }
      list.forEach(function (a) {
        sel.appendChild(
          el("option", {
            value: a.id,
            textContent: a.name + " (" + (a.currency || "TWD") + ")"
          })
        );
      });
    });

    const fromSel = document.getElementById("quick-tx-account");
    if (fromSel && list.length) {
      const preferred =
        defaultFromId || localStorage.getItem(LOCAL_KEYS.lastAccountId) || list[0].id;
      if (list.some(function (a) { return a.id === preferred; })) {
        fromSel.value = preferred;
      }
    }
    const toSel = document.getElementById("quick-tx-to-account");
    if (toSel && list.length > 1 && fromSel) {
      const other = list.find(function (a) {
        return a.id !== fromSel.value;
      });
      if (other) toSel.value = other.id;
    }
  }

  function getDefaultQuickTemplates() {
    return [
      { id: "tpl_coffee", label: "☕ 咖啡 85", type: "expense", amount: 85, categoryId: "cat_exp_food", note: "咖啡" },
      { id: "tpl_lunch", label: "🍱 午餐 120", type: "expense", amount: 120, categoryId: "cat_exp_food", note: "午餐" },
      { id: "tpl_mrt", label: "🚆 通勤 30", type: "expense", amount: 30, categoryId: "cat_exp_transport", note: "捷運通勤" }
    ];
  }

  function renderQuickTemplatesStrip() {
    const box = document.getElementById("quick-template-box");
    const strip = document.getElementById("quick-template-strip");
    if (!box || !strip) return;
    clearNode(strip);

    const list = state.quickTemplates && state.quickTemplates.length
      ? state.quickTemplates
      : getDefaultQuickTemplates();
    box.hidden = false;

    list.forEach(function (tpl) {
      const chipWrap = el("div", { className: "row-actions", style: "align-items:center;" }, [
        el("button", {
          type: "button",
          className: "btn btn-secondary btn-sm",
          textContent: tpl.label,
          onClick: function () {
            const fromSel = document.getElementById("quick-tx-account");
            const accId = (fromSel && fromSel.value) || (state.accounts[0] && state.accounts[0].id) || "";
            if (!accId) {
              showToast("請先建立至少一個帳戶");
              return;
            }
            const acc = state.accounts.find(function (a) { return a.id === accId; });
            const cur = (acc && acc.currency) || "TWD";
            localStorage.setItem(LOCAL_KEYS.lastAccountId, accId);
            closeModal("modal-quick-tx");
            saveDoc("transactions", null, {
              type: tpl.type || "expense",
              amount: Engine.toMinorUnits(Number(tpl.amount) || 0, cur),
              currency: cur,
              accountId: accId,
              toAccountId: "",
              categoryId: tpl.categoryId || "cat_exp_other",
              dateStr: document.getElementById("quick-tx-date").value || getTaipeiTodayStr(),
              note: tpl.note || tpl.label,
              tags: ["一鍵記帳"]
            }).then(function () {
              showToast("⚡ 已一鍵記帳：" + tpl.label);
            });
          }
        })
      ]);

      if (String(tpl.id).indexOf("tpl_") !== 0) {
        chipWrap.appendChild(
          el("button", {
            type: "button",
            className: "btn btn-ghost btn-sm",
            textContent: "✕",
            "aria-label": "刪除常用模板",
            onClick: function () {
              deleteDoc("quickTemplates", tpl.id);
            }
          })
        );
      }
      strip.appendChild(chipWrap);
    });
  }

  function openQuickTxModal(editTx) {
    const errEl = document.getElementById("quick-tx-error");
    if (errEl) errEl.hidden = true;

    const titleEl = document.getElementById("modal-tx-title");
    const editIdEl = document.getElementById("quick-tx-edit-id");
    const amtEl = document.getElementById("quick-tx-amount");
    const dateEl = document.getElementById("quick-tx-date");
    const noteEl = document.getElementById("quick-tx-note");
    const tagsEl = document.getElementById("quick-tx-tags");
    const advEl = document.getElementById("quick-tx-advanced");

    populateAccountSelects(editTx ? editTx.accountId : null);
    renderQuickTemplatesStrip();
    const tplBox = document.getElementById("quick-template-box");
    if (tplBox) tplBox.hidden = Boolean(editTx);

    if (editTx) {
      titleEl.textContent = "編輯記帳紀錄";
      editIdEl.value = editTx.id;
      setQuickTxType(editTx.type || "expense");
      if (editTx.categoryId) {
        state.quickTxCategoryId = editTx.categoryId;
        renderQuickCategoryChips();
      }
      const cur = editTx.currency || "TWD";
      amtEl.value = Engine.fromMinorUnits(Math.abs(editTx.amount), cur);
      dateEl.value = editTx.dateStr || getTaipeiTodayStr();
      noteEl.value = editTx.note || "";
      tagsEl.value = Array.isArray(editTx.tags) ? editTx.tags.join(" ") : "";
      if (editTx.toAccountId) {
        const toSel = document.getElementById("quick-tx-to-account");
        if (toSel) toSel.value = editTx.toAccountId;
      }
      advEl.open = Boolean(editTx.note || (editTx.tags && editTx.tags.length));
    } else {
      titleEl.textContent = "快速記帳";
      editIdEl.value = "";
      setQuickTxType("expense");
      amtEl.value = "";
      dateEl.value = getTaipeiTodayStr();
      noteEl.value = "";
      tagsEl.value = "";
      advEl.open = false;
    }

    const accSel = document.getElementById("quick-tx-account");
    const selectedAcc = state.accounts.find(function (a) {
      return accSel && a.id === accSel.value;
    });
    amtEl.step = selectedAcc && (selectedAcc.currency === "USD" || selectedAcc.currency === "EUR") ? "0.01" : "1";

    openModal("modal-quick-tx");
    // 設計原則 2：打開後游標直接在金額欄
    setTimeout(function () {
      amtEl.focus();
    }, 30);
  }

  function openBalanceAdjustForAccount(accountBalanceItem) {
    openQuickTxModal();
    setQuickTxType("adjust");
    const fromSel = document.getElementById("quick-tx-account");
    if (fromSel) fromSel.value = accountBalanceItem.id;
    const amtEl = document.getElementById("quick-tx-amount");
    const cur = accountBalanceItem.account.currency || "TWD";
    amtEl.step = cur === "USD" ? "0.01" : "1";
    amtEl.value = Engine.fromMinorUnits(Math.max(0, accountBalanceItem.displayMinor), cur);
    setTimeout(function () {
      amtEl.focus();
      amtEl.select();
    }, 40);
  }

  function openRecurringModal() {
    document.getElementById("rec-form-error").hidden = true;
    document.getElementById("rec-edit-id").value = "";
    document.getElementById("rec-title").value = "";
    document.getElementById("rec-amount").value = "";
    document.getElementById("rec-day").value = 5;
    populateRecurringSelects("expense");
    openModal("modal-recurring");
  }

  function populateRecurringSelects(kind) {
    const catSel = document.getElementById("rec-category");
    if (catSel) {
      clearNode(catSel);
      state.categories
        .filter(function (c) {
          return c.kind === kind && !c.archived;
        })
        .forEach(function (c) {
          catSel.appendChild(el("option", { value: c.id, textContent: (c.icon || "🏷️") + " " + c.name }));
        });
    }
    const accSel = document.getElementById("rec-account");
    if (accSel) {
      clearNode(accSel);
      state.accounts
        .filter(function (a) {
          return !a.archived;
        })
        .forEach(function (a) {
          accSel.appendChild(el("option", { value: a.id, textContent: a.name }));
        });
    }
  }

  function openGoalModal(editGoal) {
    document.getElementById("goal-form-error").hidden = true;
    document.getElementById("modal-goal-title").textContent = editGoal ? "編輯理財目標" : "新增理財目標";
    document.getElementById("goal-edit-id").value = editGoal ? editGoal.id : "";
    document.getElementById("goal-name").value = editGoal ? editGoal.name : "";
    document.getElementById("goal-target").value = editGoal ? editGoal.targetAmount : "";
    document.getElementById("goal-deadline").value = editGoal
      ? editGoal.deadline
      : shiftMonthStr(getTaipeiTodayStr().slice(0, 7), 12) + "-01";
    document.getElementById("goal-horizon").value = editGoal ? editGoal.horizon || "mid" : "mid";
    document.getElementById("goal-jar-amount").value =
      editGoal && editGoal.jarAmount ? editGoal.jarAmount : "";

    const selectedIds = editGoal && Array.isArray(editGoal.accountIds) ? editGoal.accountIds : [];
    const boxWrap = document.getElementById("goal-account-checkboxes");
    clearNode(boxWrap);
    state.accounts
      .filter(function (a) {
        return !a.archived && !Engine.isLiabilityAccountType(a.type);
      })
      .forEach(function (a) {
        boxWrap.appendChild(
          el("label", { className: "checkbox-inline" }, [
            el("input", {
              type: "checkbox",
              value: a.id,
              checked: selectedIds.indexOf(a.id) !== -1
            }),
            el("span", { textContent: a.name + "（" + (a.currency || "TWD") + "）" })
          ])
        );
      });
    openModal("modal-goal");
  }

  /* ==================== CSV 本機解析與重複偵測匯入精靈（F3 進階） ==================== */
  function parseCsvText(text) {
    const clean = String(text || "").replace(/^\uFEFF/, "");
    const rows = [];
    let row = [];
    let cur = "";
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"' && clean[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cur.trim());
        cur = "";
      } else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && clean[i + 1] === "\n") i += 1;
        row.push(cur.trim());
        if (row.some(function (c) { return c !== ""; })) rows.push(row);
        row = [];
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur.trim());
      if (row.some(function (c) { return c !== ""; })) rows.push(row);
    }
    return rows;
  }

  function normalizeCsvDate(raw) {
    const s = String(raw || "").trim().replace(/\//g, "-");
    const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    return getTaipeiTodayStr();
  }

  function openCsvImportModal(defaultMode) {
    document.getElementById("csv-import-error").hidden = true;
    document.getElementById("csv-import-mode").value = defaultMode || "transactions";
    document.getElementById("csv-target-acc-wrap").hidden = (defaultMode || "transactions") !== "transactions";
    document.getElementById("csv-file-input").value = "";
    document.getElementById("csv-mapping-box").hidden = true;
    document.getElementById("btn-confirm-csv-import").disabled = true;
    state.csvImportState = { headers: [], rows: [], candidates: [] };

    const accSel = document.getElementById("csv-target-account");
    clearNode(accSel);
    state.accounts
      .filter(function (a) { return !a.archived; })
      .forEach(function (a) {
        accSel.appendChild(el("option", { value: a.id, textContent: a.name + " (" + (a.currency || "TWD") + ")" }));
      });
    openModal("modal-csv-import");
  }

  function populateCsvColumnSelectors() {
    const headers = state.csvImportState.headers;
    const sels = ["csv-col-date", "csv-col-amount", "csv-col-note", "csv-col-extra"];
    sels.forEach(function (id, sIdx) {
      const sel = document.getElementById(id);
      clearNode(sel);
      if (sIdx === 3) sel.appendChild(el("option", { value: "-1", textContent: "（無）" }));
      headers.forEach(function (h, idx) {
        sel.appendChild(el("option", { value: String(idx), textContent: h || "欄位 " + (idx + 1) }));
      });
    });

    // 自動猜測常見欄位
    headers.forEach(function (h, idx) {
      const low = h.toLowerCase();
      if (/日期|date|時間/.test(low)) document.getElementById("csv-col-date").value = String(idx);
      if (/金額|amount|股數|qty|數量/.test(low)) document.getElementById("csv-col-amount").value = String(idx);
      if (/備註|說明|摘要|note|代號|symbol/.test(low)) document.getElementById("csv-col-note").value = String(idx);
      if (/類型|type|單價|price|方向/.test(low)) document.getElementById("csv-col-extra").value = String(idx);
    });
    refreshCsvPreview();
  }

  function refreshCsvPreview() {
    const mode = document.getElementById("csv-import-mode").value;
    const dIdx = Number(document.getElementById("csv-col-date").value);
    const aIdx = Number(document.getElementById("csv-col-amount").value);
    const nIdx = Number(document.getElementById("csv-col-note").value);
    const eIdx = Number(document.getElementById("csv-col-extra").value);
    const accId = document.getElementById("csv-target-account").value;
    const acc = state.accounts.find(function (a) { return a.id === accId; });
    const currency = (acc && acc.currency) || "TWD";

    const existingTxFingerprints = new Set(
      state.transactions.map(function (t) {
        return [t.dateStr, Math.abs(Number(t.amount) || 0), t.accountId, (t.note || "").trim()].join("|");
      })
    );
    const existingTradeFingerprints = new Set(
      state.trades.map(function (t) {
        return [t.date, String(t.symbol).toUpperCase(), t.side, Number(t.quantity)].join("|");
      })
    );

    const fresh = [];
    let dupCount = 0;

    state.csvImportState.rows.forEach(function (r) {
      const dateStr = normalizeCsvDate(r[dIdx]);
      const rawNum = Number(String(r[aIdx] || "0").replace(/[,$\s]/g, ""));
      if (!Number.isFinite(rawNum) || rawNum === 0) return;
      const noteOrSym = String(r[nIdx] || "").trim();
      const extraVal = eIdx >= 0 ? String(r[eIdx] || "").trim() : "";

      if (mode === "transactions") {
        const isInc = /收入|income|\+/.test(extraVal.toLowerCase()) || (rawNum > 0 && /薪|獎金|入帳/.test(noteOrSym));
        const txType = rawNum < 0 ? "expense" : isInc ? "income" : "expense";
        const minorAmt = Engine.toMinorUnits(Math.abs(rawNum), currency);
        const fp = [dateStr, minorAmt, accId, noteOrSym].join("|");
        if (existingTxFingerprints.has(fp)) {
          dupCount += 1;
          return;
        }
        existingTxFingerprints.add(fp);
        fresh.push({
          type: txType,
          amount: minorAmt,
          currency: currency,
          accountId: accId,
          toAccountId: "",
          categoryId: txType === "income" ? "cat_inc_other" : "cat_exp_other",
          dateStr: dateStr,
          note: noteOrSym || "CSV 匯入",
          tags: ["CSV匯入"]
        });
      } else {
        const sym = noteOrSym.toUpperCase();
        if (!sym) return;
        const priceVal = Number(extraVal.replace(/[,$\s]/g, "")) || 1;
        const qtyVal = Math.abs(rawNum);
        const sideVal = rawNum < 0 ? "sell" : "buy";
        const fp = [dateStr, sym, sideVal, qtyVal].join("|");
        if (existingTradeFingerprints.has(fp)) {
          dupCount += 1;
          return;
        }
        existingTradeFingerprints.add(fp);
        fresh.push({
          symbol: sym,
          name: SYMBOL_NAMES[sym] || sym,
          assetClass: Engine.inferAssetClass ? undefined : "auto",
          market: "TW",
          side: sideVal,
          quantity: qtyVal,
          price: priceVal,
          fee: 0,
          tax: 0,
          date: dateStr,
          accountId: accId
        });
      }
    });

    state.csvImportState.candidates = fresh;
    const summaryEl = document.getElementById("csv-preview-summary");
    summaryEl.textContent =
      "偵測結果：共讀取 " +
      state.csvImportState.rows.length +
      " 列資料，可匯入 " +
      fresh.length +
      " 筆新紀錄（自動略過重複 " +
      dupCount +
      " 筆）。";
    document.getElementById("btn-confirm-csv-import").disabled = fresh.length === 0;
  }

  async function executeCsvImport() {
    const mode = document.getElementById("csv-import-mode").value;
    const list = state.csvImportState.candidates || [];
    if (list.length === 0) return;

    closeModal("modal-csv-import");
    const colName = mode === "transactions" ? "transactions" : "trades";
    for (let i = 0; i < list.length; i++) {
      await saveDoc(colName, null, list[i]);
    }
    showToast("成功匯入 " + list.length + " 筆紀錄！");
  }

  /* ==================== 帳戶、手動資產與投資交易彈窗 ==================== */
  function openAccountModal(editAcc) {
    const err = document.getElementById("acc-form-error");
    if (err) err.hidden = true;
    document.getElementById("modal-account-title").textContent = editAcc ? "編輯帳戶" : "新增帳戶";
    document.getElementById("acc-edit-id").value = editAcc ? editAcc.id : "";
    document.getElementById("acc-name").value = editAcc ? editAcc.name : "";
    document.getElementById("acc-institution").value = editAcc ? editAcc.institution || "" : "";
    document.getElementById("acc-type").value = editAcc ? editAcc.type : "checking";
    document.getElementById("acc-currency").value = editAcc ? editAcc.currency || "TWD" : "TWD";
    document.getElementById("acc-opening-balance").value = editAcc
      ? Engine.fromMinorUnits(editAcc.openingBalance || 0, editAcc.currency || "TWD")
      : 0;
    document.getElementById("acc-horizon").value = editAcc ? editAcc.horizon || "short" : "short";
    document.getElementById("acc-include-nw").checked = editAcc
      ? editAcc.includeInNetWorth !== false
      : true;
    document.getElementById("acc-billing-day").value = editAcc && editAcc.billingDay ? editAcc.billingDay : "";
    document.getElementById("acc-due-day").value = editAcc && editAcc.dueDay ? editAcc.dueDay : "";
    document.getElementById("acc-cashback-rate").value =
      editAcc && editAcc.cashbackRate ? editAcc.cashbackRate : "";
    document.getElementById("acc-cashback-cap").value =
      editAcc && editAcc.cashbackCap ? editAcc.cashbackCap : "";
    document.getElementById("acc-free-transfers").value =
      editAcc && editAcc.freeTransferQuota ? editAcc.freeTransferQuota : "";

    const accTypeNow = editAcc ? editAcc.type : "checking";
    const isLiabNow = Engine.isLiabilityAccountType(accTypeNow);
    document.getElementById("acc-credit-cycle-wrap").hidden = accTypeNow !== "credit_card";
    document.getElementById("acc-free-transfer-wrap").hidden = isLiabNow;
    openModal("modal-account");
  }

  function openAssetModal(editAsset) {
    const err = document.getElementById("asset-form-error");
    if (err) err.hidden = true;
    document.getElementById("modal-asset-title").textContent = editAsset
      ? "編輯手動估值資產"
      : "新增手動估值資產";
    document.getElementById("asset-edit-id").value = editAsset ? editAsset.id : "";
    document.getElementById("asset-name").value = editAsset ? editAsset.name : "";
    document.getElementById("asset-type").value = editAsset ? editAsset.type : "insurance";
    document.getElementById("asset-value").value = editAsset ? editAsset.value : "";
    document.getElementById("asset-horizon").value = editAsset ? editAsset.horizon || "long" : "long";
    document.getElementById("asset-valued-at").value = editAsset
      ? editAsset.valuedAt || getTaipeiTodayStr()
      : getTaipeiTodayStr();
    openModal("modal-asset");
  }

  function setTradeSide(side) {
    state.tradeSide = side;
    document.querySelectorAll("[data-trade-side]").forEach(function (btn) {
      btn.classList.toggle("is-active", btn.dataset.tradeSide === side);
    });
    const qtyLabel = document.getElementById("trade-qty-label");
    const priceWrap = document.getElementById("trade-price-wrap");
    const priceLabel = document.getElementById("trade-price-label");

    if (side === "split") {
      qtyLabel.textContent = "分割／合併倍率（例：1 拆 4 填 4）";
      priceWrap.hidden = true;
    } else if (side === "stockDividend") {
      qtyLabel.textContent = "無償配股股數（股）";
      priceWrap.hidden = true;
    } else if (side === "cashDividend") {
      qtyLabel.textContent = "參與配息股數（若直接填總股利請填 1）";
      priceWrap.hidden = false;
      priceLabel.textContent = "每股現金股利（或總現金股利 TWD）";
    } else {
      qtyLabel.textContent = "成交股數（股）";
      priceWrap.hidden = false;
      priceLabel.textContent = "成交單價（TWD）";
    }
  }

  function openTradeModal(editTrade) {
    const err = document.getElementById("trade-form-error");
    if (err) err.hidden = true;
    populateAccountSelects();

    document.getElementById("modal-trade-title").textContent = editTrade
      ? "編輯投資交易紀錄"
      : "新增投資交易紀錄";
    document.getElementById("trade-edit-id").value = editTrade ? editTrade.id : "";
    setTradeSide(editTrade ? editTrade.side : "buy");
    document.getElementById("trade-symbol").value = editTrade ? editTrade.symbol : "";
    document.getElementById("trade-name").value = editTrade ? editTrade.name || "" : "";
    document.getElementById("trade-asset-class").value = editTrade
      ? editTrade.assetClass || "auto"
      : "auto";
    const marketEl = document.getElementById("trade-market");
    if (marketEl) {
      marketEl.value = editTrade
        ? editTrade.market === "US" || editTrade.currency === "USD"
          ? "US"
          : "TW"
        : "TW";
      const priceLabel = document.getElementById("trade-price-label");
      if (priceLabel) {
        priceLabel.textContent = marketEl.value === "US" ? "成交單價（USD）" : "成交單價（TWD）";
      }
    }
    document.getElementById("trade-quantity").value = editTrade ? editTrade.quantity : "";
    document.getElementById("trade-price").value = editTrade ? editTrade.price || "" : "";
    document.getElementById("trade-date").value = editTrade
      ? editTrade.date || getTaipeiTodayStr()
      : getTaipeiTodayStr();
    document.getElementById("trade-account").value = editTrade ? editTrade.accountId || "" : "";
    document.getElementById("trade-fee").value = editTrade ? editTrade.fee || 0 : 0;
    document.getElementById("trade-tax").value = editTrade ? editTrade.tax || 0 : 0;
    document.getElementById("trade-fees-details").open = Boolean(
      editTrade && (editTrade.fee || editTrade.tax)
    );
    openModal("modal-trade");
  }

  /* ==================== 績效可追溯彈窗（N3：點擊任意數字展開公式與現金流） ==================== */
  function openPortfolioKpiTraceModal(metricKey) {
    const model = getDerivedModel();
    const p = model.portfolio;
    const body = document.getElementById("trace-modal-body");
    const title = document.getElementById("modal-trace-title");
    if (!body || !title) return;
    clearNode(body);

    title.textContent = "投資組合績效公式與現金流追溯（基準日：" + p.evalDate + "）";

    let formulaText = "";
    if (metricKey === "marketValue") {
      formulaText =
        "【投資部位總市值公式】\n" +
        "總市值 ＝ ∑ (各持股目前持有股數 × 收盤價)\n" +
        "目前總市值 ＝ " +
        formatTwd(p.totalMarketValueTwd, false) +
        "\n（收盤價取自 TWSE / TPEx OpenAPI 收盤資料；逾 1 個交易日未更新自動標示過期警示）";
    } else if (metricKey === "unrealized") {
      formulaText =
        "【未實現損益（移動平均成本法）公式】\n" +
        "未實現損益 ＝ 目前總市值 − 目前持有總成本\n" +
        "＝ " +
        formatTwd(p.totalMarketValueTwd, false) +
        " − " +
        formatTwd(p.totalOpenCostTwd, false) +
        " ＝ " +
        formatTwd(p.totalUnrealizedPnLTwd, true) +
        "\n未實現報酬率 ＝ 未實現損益 ÷ 目前持有總成本 ＝ " +
        formatPct(p.portfolioUnrealizedPct, true);
    } else if (metricKey === "realizedAndDiv") {
      formulaText =
        "【已實現損益與股利收入公式】\n" +
        "單筆賣出已實現損益 ＝ (賣出成交價 × 股數 − 手續費 − 證交稅) − 按賣出前移動平均成本結轉之成本\n" +
        "累計已實現損益 ＝ " +
        formatTwd(p.totalRealizedPnLTwd, true) +
        "\n累計實領現金股利 ＝ " +
        formatTwd(p.totalCashDividendTwd, true) +
        "\n合計 ＝ " +
        formatTwd(p.totalRealizedPnLTwd + p.totalCashDividendTwd, true);
    } else {
      formulaText =
        "【資金加權年化報酬率（XIRR）公式】\n" +
        "求解年化報酬率 r，使所有實際現金流 C_i（買進為負、賣出與現金股利為正、期末市值視為正現金流）折現總和為 0：\n" +
        "∑ [ C_i / (1 + r)^((d_i - d_0) / 365) ] = 0\n" +
        "計算結果：XIRR ＝ " +
        (p.xirrPct !== null ? formatPct(p.xirrPct, true) : "不適用（需至少跨 1 天且含正負現金流）") +
        "\n總損益 ＝ 未實現損益 + 已實現損益 + 現金股利 ＝ " +
        formatTwd(p.totalPnLTwd, true);
    }

    body.appendChild(el("div", { className: "formula-block", textContent: formulaText }));
    body.appendChild(buildCashflowTraceTable(p.cashflows));
    openModal("modal-formula-trace");
  }

  function openHoldingTraceModal(holding, evalDate) {
    const body = document.getElementById("trace-modal-body");
    const title = document.getElementById("modal-trace-title");
    if (!body || !title) return;
    clearNode(body);

    title.textContent = holding.symbol + " " + holding.name + " — 公式與來源追溯";

    const formulaText =
      "【標的報價與來源】\n" +
      "收盤價：" +
      holding.closePrice +
      " 元｜資料日期：" +
      (holding.priceDate || "尚無雲端報價") +
      "｜來源：" +
      holding.priceSource +
      "\n時效狀態：" +
      (holding.isStale ? "⚠️ 價格可能過期（" + holding.staleReason + "）" : "✅ 正常（" + holding.staleReason + "）") +
      "\n\n【移動平均成本與損益驗算】\n" +
      "目前股數：" +
      holding.shares +
      " 股｜持有總成本：" +
      formatTwd(holding.totalCostTwd, false) +
      "｜平均單位成本：" +
      (holding.shares > 0 ? holding.avgCost.toFixed(4) + " 元" : "--") +
      "\n目前市值 ＝ " +
      holding.shares +
      " × " +
      holding.closePrice +
      " ＝ " +
      formatTwd(holding.marketValueTwd, false) +
      "\n未實現損益 ＝ " +
      formatTwd(holding.unrealizedPnLTwd, true) +
      "（" +
      formatPct(holding.unrealizedPct, true) +
      "）" +
      "\n已實現損益 ＝ " +
      formatTwd(holding.realizedPnLTwd, true) +
      "｜現金股利 ＝ " +
      formatTwd(holding.cashDividendTwd, true) +
      "\n總損益 ＝ " +
      formatTwd(holding.totalPnLTwd, true) +
      "\n\n【XIRR 年化報酬率驗算】\n" +
      "公式：∑ [ C_i / (1 + r)^((d_i - d_0) / 365) ] = 0（評估日：" +
      evalDate +
      "）\n" +
      "XIRR ＝ " +
      (holding.xirrPct !== null ? formatPct(holding.xirrPct, true) : "尚無法計算年化報酬率");

    body.appendChild(el("div", { className: "formula-block", textContent: formulaText }));
    body.appendChild(buildCashflowTraceTable(holding.cashflows));
    openModal("modal-formula-trace");
  }

  function buildCashflowTraceTable(cashflows) {
    const sorted = (cashflows || []).slice().sort(function (a, b) {
      return String(a.date).localeCompare(String(b.date));
    });
    if (sorted.length === 0) {
      return el("p", { className: "muted-note", textContent: "尚無參與計算的現金流紀錄。" });
    }
    const d0Ms = Date.parse(sorted[0].date);
    const tbody = el("tbody");
    sorted.forEach(function (cf) {
      const days = Math.round((Date.parse(cf.date) - d0Ms) / 86400000);
      tbody.appendChild(
        el("tr", null, [
          el("td", { textContent: cf.date }),
          el("td", { className: "num", textContent: days + " 天" }),
          el("td", { textContent: cf.label }),
          el("td", {
            className: "num " + (cf.amount >= 0 ? "val-pos" : "val-neg"),
            textContent: formatTwd(cf.amount, true)
          })
        ])
      );
    });

    return el("div", { className: "table-wrap" }, [
      el("table", { className: "data-table" }, [
        el("thead", null, [
          el("tr", null, [
            el("th", { textContent: "日期 d_i" }),
            el("th", { className: "num", textContent: "d_i - d_0" }),
            el("th", { textContent: "交易／估值事件" }),
            el("th", { className: "num", textContent: "現金流 C_i" })
          ])
        ]),
        tbody
      ])
    ]);
  }

  /* ==================== 匯出、測試假資料與一鍵刪除帳號（N6） ==================== */
  function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function csvEscape(val) {
    const s = val === null || val === undefined ? "" : String(val);
    if (/[",\n\r]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportJsonBackup() {
    const data = {
      exportedAt: new Date().toISOString(),
      app: "WealthNote",
      baseCurrency: "TWD",
      accounts: state.accounts,
      categories: state.categories,
      transactions: state.transactions,
      trades: state.trades,
      assets: state.assets,
      allocationTargets: state.allocationTargets,
      snapshots: state.snapshots
    };
    downloadBlob(
      "wealthnote-backup-" + getTaipeiTodayStr() + ".json",
      JSON.stringify(data, null, 2),
      "application/json;charset=utf-8"
    );
    showToast("已匯出完整 JSON 備份檔");
  }

  function exportTransactionsCsv() {
    const model = getDerivedModel();
    const header = ["日期", "類型", "金額", "幣別", "分類", "帳戶", "轉入帳戶", "備註", "標籤"];
    const rows = [header.join(",")];
    state.transactions.forEach(function (tx) {
      const cat = model.categoriesMap[tx.categoryId];
      const acc = model.accountsMap[tx.accountId];
      const toAcc = model.accountsMap[tx.toAccountId];
      const cur = (acc && acc.currency) || tx.currency || "TWD";
      rows.push(
        [
          tx.dateStr || "",
          tx.type || "",
          Engine.fromMinorUnits(tx.amount, cur),
          cur,
          cat ? cat.name : "",
          acc ? acc.name : "",
          toAcc ? toAcc.name : "",
          tx.note || "",
          Array.isArray(tx.tags) ? tx.tags.join(" ") : ""
        ]
          .map(csvEscape)
          .join(",")
      );
    });
    downloadBlob(
      "wealthnote-transactions-" + getTaipeiTodayStr() + ".csv",
      "\uFEFF" + rows.join("\r\n"),
      "text/csv;charset=utf-8"
    );
    showToast("已匯出收支記帳 CSV");
  }

  function exportTradesCsv() {
    const header = ["日期", "動作", "代號", "名稱", "數量／倍率", "單價", "手續費", "證交稅"];
    const rows = [header.join(",")];
    state.trades.forEach(function (tr) {
      rows.push(
        [
          tr.date || "",
          tr.side || "",
          tr.symbol || "",
          tr.name || "",
          tr.quantity || 0,
          tr.price || 0,
          tr.fee || 0,
          tr.tax || 0
        ]
          .map(csvEscape)
          .join(",")
      );
    });
    downloadBlob(
      "wealthnote-trades-" + getTaipeiTodayStr() + ".csv",
      "\uFEFF" + rows.join("\r\n"),
      "text/csv;charset=utf-8"
    );
    showToast("已匯出投資交易 CSV");
  }

  async function seedDemoFakeData() {
    if (
      !window.confirm(
        "這將載入一組「測試用假資料」（銀行存款、外幣戶、信用卡、0050／2330 投資紀錄與收支假資料），方便展示與驗算。確定要載入嗎？"
      )
    ) {
      return;
    }

    const today = getTaipeiTodayStr();
    const curMonth = today.slice(0, 7);
    const prevMonth = shiftMonthStr(curMonth, -1);

    const demoAccounts = [
      {
        id: "acc_demo_salary",
        name: "台新薪轉活存（測試）",
        institution: "台新銀行",
        type: "checking",
        currency: "TWD",
        openingBalance: 180000,
        includeInNetWorth: true,
        horizon: "short",
        archived: false
      },
      {
        id: "acc_demo_usd",
        name: "國泰美金外幣戶（測試）",
        institution: "國泰世華",
        type: "fx",
        currency: "USD",
        openingBalance: 300000, // US$ 3,000.00 (以分儲存)
        includeInNetWorth: true,
        horizon: "mid",
        archived: false
      },
      {
        id: "acc_demo_card",
        name: "玉山信用卡（測試）",
        institution: "玉山銀行",
        type: "credit_card",
        currency: "TWD",
        openingBalance: 6500,
        includeInNetWorth: true,
        horizon: "short",
        archived: false
      }
    ];

    const demoAssets = [
      {
        id: "ast_demo_ins",
        name: "六年滿期儲蓄險（測試假資料）",
        type: "insurance",
        value: 150000,
        currency: "TWD",
        horizon: "long",
        valuedAt: today
      }
    ];

    const demoTxs = [
      {
        id: "tx_demo_1",
        type: "income",
        amount: 58000,
        currency: "TWD",
        accountId: "acc_demo_salary",
        categoryId: "cat_inc_salary",
        dateStr: curMonth + "-05",
        note: "12月薪資入帳（測試）",
        tags: ["薪資"]
      },
      {
        id: "tx_demo_2",
        type: "expense",
        amount: 14500,
        currency: "TWD",
        accountId: "acc_demo_salary",
        categoryId: "cat_exp_housing",
        dateStr: curMonth + "-06",
        note: "房租與管理費（測試）",
        tags: ["固定支出"]
      },
      {
        id: "tx_demo_3",
        type: "expense",
        amount: 3200,
        currency: "TWD",
        accountId: "acc_demo_card",
        categoryId: "cat_exp_food",
        dateStr: curMonth + "-10",
        note: "聚餐與日常飲食（測試）",
        tags: ["聚餐"]
      },
      {
        id: "tx_demo_4",
        type: "expense",
        amount: 1280,
        currency: "TWD",
        accountId: "acc_demo_card",
        categoryId: "cat_exp_transport",
        dateStr: curMonth + "-12",
        note: "TPASS 通勤月票",
        tags: ["通勤"]
      },
      {
        id: "tx_demo_prev_1",
        type: "income",
        amount: 58000,
        currency: "TWD",
        accountId: "acc_demo_salary",
        categoryId: "cat_inc_salary",
        dateStr: prevMonth + "-05",
        note: "上月薪資（測試）",
        tags: []
      },
      {
        id: "tx_demo_prev_2",
        type: "expense",
        amount: 21500,
        currency: "TWD",
        accountId: "acc_demo_salary",
        categoryId: "cat_exp_housing",
        dateStr: prevMonth + "-08",
        note: "上月生活與房租（測試）",
        tags: []
      }
    ];

    const demoTrades = [
      {
        id: "tr_demo_0050_1",
        symbol: "0050",
        name: "元大台灣50",
        assetClass: "etf",
        market: "TW",
        side: "buy",
        quantity: 2000,
        price: 165,
        fee: 235,
        tax: 0,
        date: "2026-03-16",
        accountId: "acc_demo_salary"
      },
      {
        id: "tr_demo_0050_div",
        symbol: "0050",
        name: "元大台灣50",
        assetClass: "etf",
        market: "TW",
        side: "cashDividend",
        quantity: 2000,
        price: 3.0,
        fee: 10,
        tax: 0,
        date: "2026-08-09",
        accountId: "acc_demo_salary"
      },
      {
        id: "tr_demo_2330_1",
        symbol: "2330",
        name: "台積電",
        assetClass: "stock",
        market: "TW",
        side: "buy",
        quantity: 300,
        price: 920,
        fee: 393,
        tax: 0,
        date: "2026-05-20",
        accountId: "acc_demo_salary"
      },
      {
        id: "tr_demo_2330_2",
        symbol: "2330",
        name: "台積電",
        assetClass: "stock",
        market: "TW",
        side: "sell",
        quantity: 100,
        price: 1050,
        fee: 149,
        tax: 315,
        date: "2026-10-15",
        accountId: "acc_demo_salary"
      }
    ];

    if (state.mode === "local") {
      state.marketPrices = Object.assign({}, state.marketPrices, {
        "0050": { name: "元大台灣50", close: 192.5, priceDate: today, source: "TWSE 測試收盤價" },
        "2330": { name: "台積電", close: 1065, priceDate: today, source: "TWSE 測試收盤價" },
        "00679B": { name: "元大美債20年", close: 27.1, priceDate: today, source: "TPEx 測試收盤價" },
        "BTC": { name: "比特幣 Bitcoin", close: 3100000, priceDate: today, source: "Binance 測試報價" }
      });
      const pastMonths = [-5, -4, -3, -2, -1];
      pastMonths.forEach(function (mOffset, idx) {
        const ym = shiftMonthStr(curMonth, mOffset);
        const snapId = ym.replace("-", "") + "28";
        if (!state.snapshots.some(function (s) { return s.id === snapId; })) {
          state.snapshots.push({
            id: snapId,
            dateStr: ym + "-28",
            netWorth: 880000 + idx * 38000,
            assets: 900000 + idx * 38000,
            liabilities: 20000
          });
        }
      });
    }

    for (let i = 0; i < demoAccounts.length; i++) {
      await saveDoc("accounts", demoAccounts[i].id, demoAccounts[i]);
    }
    for (let i = 0; i < demoAssets.length; i++) {
      await saveDoc("assets", demoAssets[i].id, demoAssets[i]);
    }
    for (let i = 0; i < demoTxs.length; i++) {
      await saveDoc("transactions", demoTxs[i].id, demoTxs[i]);
    }
    for (let i = 0; i < demoTrades.length; i++) {
      await saveDoc("trades", demoTrades[i].id, demoTrades[i]);
    }

    await saveDoc("budgets", curMonth, {
      total: 25000,
      rollover: false,
      byCategory: {
        cat_exp_housing: 15000,
        cat_exp_food: 6000,
        cat_exp_transport: 2000
      }
    });
    await saveDoc("recurringRules", "rec_demo_salary", {
      title: "每月固定薪資（測試）",
      type: "income",
      amount: 58000,
      currency: "TWD",
      accountId: "acc_demo_salary",
      categoryId: "cat_inc_salary",
      dayOfMonth: 5,
      enabled: true,
      lastAppliedMonth: curMonth
    });
    await saveDoc("goals", "goal_demo_emergency", {
      name: "緊急預備金 30 萬（測試）",
      targetAmount: 300000,
      deadline: shiftMonthStr(curMonth, 10) + "-01",
      horizon: "short",
      accountIds: ["acc_demo_salary"]
    });

    showToast("已載入測試用假資料！");
  }

  async function seedReportTestData(skipConfirm) {
    if (
      skipConfirm !== true &&
      !window.confirm(
        "這將載入「期末報告指定測試資料」（12/1 薪資、7 筆支出、2330 / 0050 / MU 持股、1,850 美元 / 250,000 日圓 / 5,000 歐元），確定要載入嗎？"
      )
    ) {
      return;
    }

    const repAccounts = [
      {
        id: "acc_rep_twd",
        name: "台幣活存主帳戶",
        institution: "台新銀行",
        type: "checking",
        currency: "TWD",
        openingBalance: 100000,
        includeInNetWorth: true,
        horizon: "short",
        archived: false
      },
      {
        id: "acc_rep_usd",
        name: "外幣美元帳戶",
        institution: "國泰世華",
        type: "fx",
        currency: "USD",
        openingBalance: 185000,
        includeInNetWorth: true,
        horizon: "mid",
        archived: false
      },
      {
        id: "acc_rep_jpy",
        name: "外幣日圓帳戶",
        institution: "玉山銀行",
        type: "fx",
        currency: "JPY",
        openingBalance: 250000,
        includeInNetWorth: true,
        horizon: "mid",
        archived: false
      },
      {
        id: "acc_rep_eur",
        name: "外幣歐元帳戶",
        institution: "中信銀行",
        type: "fx",
        currency: "EUR",
        openingBalance: 500000,
        includeInNetWorth: true,
        horizon: "mid",
        archived: false
      }
    ];

    const repTxs = [
      { id: "tx_rep_1", type: "income", amount: 65600, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_inc_salary", date: "2026-12-01T09:00:00+08:00", note: "12/1 薪資" },
      { id: "tx_rep_2", type: "expense", amount: 1350, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_food", date: "2026-12-03T19:00:00+08:00", note: "12/3 聚餐" },
      { id: "tx_rep_3", type: "expense", amount: 1080, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_transport", date: "2026-12-05T10:00:00+08:00", note: "12/5 交通" },
      { id: "tx_rep_4", type: "expense", amount: 560, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_food", date: "2026-12-06T18:30:00+08:00", note: "12/6 晚餐" },
      { id: "tx_rep_5", type: "expense", amount: 680, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_daily", date: "2026-12-08T15:00:00+08:00", note: "12/8 衣服" },
      { id: "tx_rep_6", type: "expense", amount: 5000, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_fun", date: "2026-12-10T20:00:00+08:00", note: "12/10 卡拉 OK" },
      { id: "tx_rep_7", type: "expense", amount: 2960, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_other", date: "2026-12-12T14:00:00+08:00", note: "12/12 聖誕禮物" },
      { id: "tx_rep_8", type: "expense", amount: 12000, currency: "TWD", accountId: "acc_rep_twd", categoryId: "cat_exp_housing", date: "2026-12-15T10:00:00+08:00", note: "12/15 房租" }
    ];

    const repTrades = [
      { id: "tr_rep_2330", symbol: "2330", name: "台積電", assetClass: "stock", market: "TW", currency: "TWD", side: "buy", quantity: 10, price: 2150, fee: 0, tax: 0, date: "2026-11-26", accountId: "acc_rep_twd" },
      { id: "tr_rep_0050_1", symbol: "0050", name: "元大台灣50", assetClass: "etf", market: "TW", currency: "TWD", side: "buy", quantity: 650, price: 93, fee: 0, tax: 0, date: "2026-11-06", accountId: "acc_rep_twd" },
      { id: "tr_rep_0050_2", symbol: "0050", name: "元大台灣50", assetClass: "etf", market: "TW", currency: "TWD", side: "buy", quantity: 175, price: 86, fee: 0, tax: 0, date: "2026-12-15", accountId: "acc_rep_twd" },
      { id: "tr_rep_mu_1", symbol: "MU", name: "美光 Micron", assetClass: "stock", market: "US", currency: "USD", side: "buy", quantity: 70, price: 770, fee: 0, tax: 0, date: "2026-07-29", accountId: "acc_rep_usd" },
      { id: "tr_rep_mu_2", symbol: "MU", name: "美光 Micron", assetClass: "stock", market: "US", currency: "USD", side: "buy", quantity: 50, price: 660, fee: 0, tax: 0, date: "2026-11-05", accountId: "acc_rep_usd" }
    ];

    for (let i = 0; i < repAccounts.length; i++) {
      await saveDoc("accounts", repAccounts[i].id, repAccounts[i]);
    }
    for (let i = 0; i < repTxs.length; i++) {
      await saveDoc("transactions", repTxs[i].id, repTxs[i]);
    }
    for (let i = 0; i < repTrades.length; i++) {
      await saveDoc("trades", repTrades[i].id, repTrades[i]);
    }
    await saveDoc("budgets", "2026-12", {
      total: 30000,
      rollover: false,
      byCategory: {
        cat_exp_housing: 15000,
        cat_exp_food: 6000,
        cat_exp_transport: 2000
      }
    });
    await saveDoc("goals", "goal_rep_emergency", {
      name: "緊急預備金 30 萬",
      targetAmount: 300000,
      deadline: "2027-12-31",
      horizon: "mid",
      jarAmount: 0,
      accountIds: ["acc_rep_twd"]
    });

    showToast("已載入期末報告全部測試資料（含 2330 / 0050 / MU 與三外幣）！");
    refreshLiveCryptoAndFxQuotes(false);
  }

  async function deleteAccountAndAllData() {
    const confirmWord = window.prompt(
      "警告：此動作將永久刪除您的帳號與全部雲端／本機財務資料且無法復原！\n若確定刪除，請輸入大寫英文 DELETE："
    );
    if (confirmWord !== "DELETE") {
      if (confirmWord !== null) showToast("輸入未符合 DELETE，已取消刪除");
      return;
    }

    if (state.mode === "cloud" && state.db && state.user) {
      const uid = state.user.uid;
      const userRef = state.db.collection("users").doc(uid);
      const cols = [
        "transactions",
        "trades",
        "accounts",
        "categories",
        "assets",
        "budgets",
        "recurringRules",
        "quickTemplates",
        "goals",
        "allocationTargets",
        "snapshots"
      ];
      for (let i = 0; i < cols.length; i++) {
        const snap = await userRef.collection(cols[i]).get();
        for (let j = 0; j < snap.docs.length; j++) {
          await snap.docs[j].ref.delete();
        }
      }
      await userRef.delete();

      const currentUser = state.auth.currentUser;
      teardownCloudListeners();
      if (currentUser) {
        try {
          await currentUser.delete();
        } catch (_) {
          await state.auth.signOut();
        }
      }
    }

    Object.keys(LOCAL_KEYS).forEach(function (k) {
      localStorage.removeItem(LOCAL_KEYS[k]);
    });
    state.accounts = [];
    state.transactions = [];
    state.trades = [];
    state.assets = [];
    state.snapshots = [];

    setAuthMode("unauthenticated");
    showToast("已永久刪除全部個人資料與帳號紀錄");
  }

  /* ==================== 事件綁定 ==================== */
  function bindEvents() {
    window.addEventListener("hashchange", handleRouteChange);
    window.addEventListener("resize", resizeAllCharts);
    window.addEventListener("online", function () {
      state.isOnline = true;
      updateSyncStatusBadge();
      showToast("網路已恢復連線，離線紀錄自動同步中");
    });
    window.addEventListener("offline", function () {
      state.isOnline = false;
      updateSyncStatusBadge();
      showToast("目前為離線狀態，您仍可正常記帳");
    });

    // Google 登入（嚴格遵守 PRD N2：只用 Google 帳號登入）
    document.getElementById("btn-google-login").addEventListener("click", function () {
      if (!state.firebaseConfigured || !state.auth) {
        showToast("請先將 Firebase 設定寫入根目錄 firebase-config.js，或使用下方本機離線預覽");
        return;
      }
      const provider = new window.firebase.auth.GoogleAuthProvider();
      state.auth.signInWithPopup(provider).catch(function (err) {
        if (err && err.code === "auth/popup-blocked") {
          state.auth.signInWithRedirect(provider);
        } else {
          showToast("Google 登入未完成：" + (err && err.message ? err.message : "請確認授權網域"));
        }
      });
    });

    document.getElementById("btn-local-preview").addEventListener("click", function () {
      enterLocalPreviewMode(true);
    });

    document.getElementById("btn-topbar-logout").addEventListener("click", function () {
      if (state.mode === "cloud" && state.auth) {
        teardownCloudListeners();
        state.auth.signOut();
      } else {
        localStorage.removeItem(LOCAL_KEYS.previewMode);
        state.user = null;
        setAuthMode("unauthenticated");
      }
    });

    // 常駐「＋」記帳按鈕與鍵盤快捷鍵
    document.getElementById("fab-quick-tx").addEventListener("click", function () {
      openQuickTxModal();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        [
          "modal-quick-tx",
          "modal-account",
          "modal-asset",
          "modal-trade",
          "modal-formula-trace",
          "modal-recurring",
          "modal-goal",
          "modal-csv-import"
        ].forEach(closeModal);
      }
    });

    document.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        closeModal(btn.dataset.closeModal);
      });
    });

    // 點擊彈窗背景關閉
    document.querySelectorAll(".modal-backdrop").forEach(function (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    // 首頁淨值區間切換
    document.querySelectorAll("[data-nw-range]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.nwRange = btn.dataset.nwRange;
        document.querySelectorAll("[data-nw-range]").forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        renderNetWorthChart();
      });
    });

    document.getElementById("btn-dismiss-onboarding").addEventListener("click", function () {
      state.onboardingDismissed = true;
      localStorage.setItem(LOCAL_KEYS.dismissOnboarding, "1");
      renderHomeDashboard();
    });

    // 快速記帳表單類型切換與送出
    document.querySelectorAll("[data-tx-type]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setQuickTxType(btn.dataset.txType);
      });
    });

    document.getElementById("quick-tx-account").addEventListener("change", function (e) {
      const acc = state.accounts.find(function (a) {
        return a.id === e.target.value;
      });
      const amtEl = document.getElementById("quick-tx-amount");
      if (amtEl) amtEl.step = acc && (acc.currency === "USD" || acc.currency === "EUR") ? "0.01" : "1";
    });

    document.getElementById("form-quick-tx").addEventListener("submit", function (e) {
      e.preventDefault();
      const errEl = document.getElementById("quick-tx-error");
      errEl.hidden = true;

      const editId = document.getElementById("quick-tx-edit-id").value || null;
      const accId = document.getElementById("quick-tx-account").value;
      const toAccId = document.getElementById("quick-tx-to-account").value;
      const acc = state.accounts.find(function (a) {
        return a.id === accId;
      });
      const currency = (acc && acc.currency) || "TWD";
      const rawVal = Number(document.getElementById("quick-tx-amount").value);
      const dateStr = document.getElementById("quick-tx-date").value || getTaipeiTodayStr();
      const note = document.getElementById("quick-tx-note").value.trim();
      const tagsRaw = document.getElementById("quick-tx-tags").value.trim();
      const tags = tagsRaw ? tagsRaw.split(/[\s,，]+/).filter(Boolean) : [];

      if (!accId) {
        errEl.textContent = "請先選擇帳戶";
        errEl.hidden = false;
        return;
      }

      let finalMinorAmount = 0;
      if (state.quickTxType === "adjust") {
        if (!Number.isFinite(rawVal) || rawVal < 0) {
          errEl.textContent = "請輸入有效的調整後實際餘額（大於或等於 0）";
          errEl.hidden = false;
          return;
        }
        const model = getDerivedModel();
        const ab = model.accountBalances.find(function (item) {
          return item.id === accId;
        });
        const currentSigned = ab ? ab.signedMinor : 0;
        const targetAbsMinor = Engine.toMinorUnits(rawVal, currency);
        const targetSigned =
          acc && Engine.isLiabilityAccountType(acc.type) ? -targetAbsMinor : targetAbsMinor;
        finalMinorAmount = editId ? targetSigned : targetSigned - currentSigned;
      } else {
        finalMinorAmount = Engine.toMinorUnits(rawVal, currency);
        if (!Number.isFinite(rawVal) || finalMinorAmount <= 0) {
          errEl.textContent = "請輸入大於 0 的金額";
          errEl.hidden = false;
          return;
        }
      }

      if (state.quickTxType === "transfer") {
        if (!toAccId || toAccId === accId) {
          errEl.textContent = "轉帳的轉出與轉入帳戶不能相同";
          errEl.hidden = false;
          return;
        }
      }

      localStorage.setItem(LOCAL_KEYS.lastAccountId, accId);

      const txDoc = {
        type: state.quickTxType,
        amount: Math.round(finalMinorAmount),
        currency: currency,
        accountId: accId,
        toAccountId: state.quickTxType === "transfer" ? toAccId : "",
        categoryId:
          state.quickTxType === "expense" || state.quickTxType === "income"
            ? state.quickTxCategoryId
            : "",
        dateStr: dateStr,
        note: note,
        tags: tags
      };

      closeModal("modal-quick-tx");
      saveDoc("transactions", editId, txDoc).then(function () {
        showToast(editId ? "已更新記帳紀錄" : "已儲存記帳！");
      });
    });

    // 交易列表月份切換與篩選
    document.getElementById("btn-tx-prev-month").addEventListener("click", function () {
      state.txMonth = shiftMonthStr(state.txMonth, -1);
      renderAll();
    });
    document.getElementById("btn-tx-next-month").addEventListener("click", function () {
      state.txMonth = shiftMonthStr(state.txMonth, 1);
      renderAll();
    });
    ["filter-tx-type", "filter-tx-category", "filter-tx-account", "filter-tx-keyword"].forEach(
      function (id) {
        const elNode = document.getElementById(id);
        if (elNode) {
          elNode.addEventListener("input", function () {
            renderTransactionsPage(getDerivedModel());
          });
        }
      }
    );

    // 帳戶管理表單
    document.getElementById("btn-open-add-account").addEventListener("click", function () {
      openAccountModal(null);
    });
    document.getElementById("chk-show-archived-accounts").addEventListener("change", function (e) {
      state.showArchivedAccounts = e.target.checked;
      renderAccountsPage(getDerivedModel());
    });

    document.getElementById("form-account").addEventListener("submit", function (e) {
      e.preventDefault();
      const err = document.getElementById("acc-form-error");
      err.hidden = true;
      const editId = document.getElementById("acc-edit-id").value || null;
      const name = document.getElementById("acc-name").value.trim();
      const institution = document.getElementById("acc-institution").value.trim();
      const type = document.getElementById("acc-type").value;
      const currency = document.getElementById("acc-currency").value;
      const openVal = Number(document.getElementById("acc-opening-balance").value) || 0;
      const horizon = document.getElementById("acc-horizon").value;
      const includeInNetWorth = document.getElementById("acc-include-nw").checked;
      const billingDayRaw = Number(document.getElementById("acc-billing-day").value);
      const dueDayRaw = Number(document.getElementById("acc-due-day").value);
      const cashbackRateRaw = Number(document.getElementById("acc-cashback-rate").value);
      const cashbackCapRaw = Number(document.getElementById("acc-cashback-cap").value);
      const freeTransferRaw = Number(document.getElementById("acc-free-transfers").value);

      if (!name) {
        err.textContent = "請輸入帳戶名稱";
        err.hidden = false;
        return;
      }

      closeModal("modal-account");
      saveDoc("accounts", editId, {
        name: name,
        institution: institution,
        type: type,
        currency: currency,
        openingBalance: Engine.toMinorUnits(Math.max(0, openVal), currency),
        horizon: horizon,
        includeInNetWorth: includeInNetWorth,
        billingDay: type === "credit_card" && billingDayRaw >= 1 && billingDayRaw <= 28 ? Math.round(billingDayRaw) : null,
        dueDay: type === "credit_card" && dueDayRaw >= 1 && dueDayRaw <= 28 ? Math.round(dueDayRaw) : null,
        cashbackRate: type === "credit_card" && cashbackRateRaw > 0 ? cashbackRateRaw : 0,
        cashbackCap: type === "credit_card" && cashbackCapRaw > 0 ? Math.round(cashbackCapRaw) : null,
        freeTransferQuota: !Engine.isLiabilityAccountType(type) && freeTransferRaw > 0 ? Math.round(freeTransferRaw) : 0,
        archived: false
      }).then(function () {
        showToast("已儲存帳戶：" + name);
      });
    });

    // 手動估值資產表單
    document.getElementById("btn-open-add-asset").addEventListener("click", function () {
      openAssetModal(null);
    });
    document.getElementById("form-asset").addEventListener("submit", function (e) {
      e.preventDefault();
      const err = document.getElementById("asset-form-error");
      err.hidden = true;
      const editId = document.getElementById("asset-edit-id").value || null;
      const name = document.getElementById("asset-name").value.trim();
      const type = document.getElementById("asset-type").value;
      const value = Math.round(Number(document.getElementById("asset-value").value) || 0);
      const horizon = document.getElementById("asset-horizon").value;
      const valuedAt = document.getElementById("asset-valued-at").value || getTaipeiTodayStr();

      if (!name || value < 0) {
        err.textContent = "請填寫資產名稱與有效的估值金額";
        err.hidden = false;
        return;
      }

      closeModal("modal-asset");
      saveDoc("assets", editId, {
        name: name,
        type: type,
        value: value,
        currency: "TWD",
        horizon: horizon,
        valuedAt: valuedAt
      }).then(function () {
        showToast("已儲存手動估值資產");
      });
    });

    // 資產配置維度切換與目標比例驗證儲存（F4：不等於 100% 時無法儲存並提示）
    document.querySelectorAll("[data-alloc-dim]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.allocDimension = btn.dataset.allocDim;
        document.querySelectorAll("[data-alloc-dim]").forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        renderAllocationPage(getDerivedModel());
      });
    });

    ["target-equity", "target-bond", "target-crypto", "target-cash", "target-fx", "target-other"].forEach(function (id) {
      document.getElementById(id).addEventListener("input", updateAllocationTargetLiveSum);
    });

    document.getElementById("form-allocation-targets").addEventListener("submit", function (e) {
      e.preventDefault();
      const msgEl = document.getElementById("alloc-validation-msg");
      msgEl.hidden = true;

      const sum = updateAllocationTargetLiveSum();
      if (sum !== 100) {
        const diff = sum - 100;
        msgEl.textContent =
          "無法儲存：目標配置比例合計必須等於 100%（目前合計為 " +
          sum +
          "%，" +
          (diff > 0 ? "超出 " + diff + "%" : "還差 " + Math.abs(diff) + "%") +
          "）。";
        msgEl.hidden = false;
        return;
      }

      const payload = {
        targets: {
          equity: Math.round(Number(document.getElementById("target-equity").value) || 0),
          bond: Math.round(Number(document.getElementById("target-bond").value) || 0),
          crypto: Math.round(Number(document.getElementById("target-crypto").value) || 0),
          cash: Math.round(Number(document.getElementById("target-cash").value) || 0),
          fx: Math.round(Number(document.getElementById("target-fx").value) || 0),
          other: Math.round(Number(document.getElementById("target-other").value) || 0)
        },
        driftThreshold: Math.max(
          1,
          Math.round(Number(document.getElementById("target-drift-threshold").value) || 5)
        ),
        updatedByUser: true
      };

      saveDoc("allocationTargets", "default", payload).then(function () {
        showToast("已儲存目標資產配置比例！");
      });
    });

    // 投資績效頁面互動
    document.getElementById("btn-open-add-trade").addEventListener("click", function () {
      openTradeModal(null);
    });

    document.querySelectorAll("[data-trade-side]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setTradeSide(btn.dataset.tradeSide);
      });
    });

    const marketEl = document.getElementById("trade-market");
    if (marketEl) {
      marketEl.addEventListener("change", function () {
        const priceLabel = document.getElementById("trade-price-label");
        if (priceLabel) {
          priceLabel.textContent = marketEl.value === "US" ? "成交單價（USD）" : "成交單價（TWD）";
        }
      });
    }

    document.getElementById("trade-symbol").addEventListener("input", function (e) {
      const sym = e.target.value.trim().toUpperCase();
      const nameInput = document.getElementById("trade-name");
      const quote = state.marketPrices[sym];
      if (!nameInput.value.trim()) {
        if (quote && quote.name) {
          nameInput.value = quote.name;
        } else if (SYMBOL_NAMES[sym]) {
          nameInput.value = SYMBOL_NAMES[sym];
        }
      }
      if (marketEl && /^(MU|NVDA|AAPL|TSLA|MSFT|GOOGL|AMZN|QQQ|VOO|SPY)$/.test(sym)) {
        marketEl.value = "US";
        const priceLabel = document.getElementById("trade-price-label");
        if (priceLabel) priceLabel.textContent = "成交單價（USD）";
      }
    });

    document.getElementById("btn-calc-tw-fee").addEventListener("click", function () {
      const sym = document.getElementById("trade-symbol").value.trim().toUpperCase();
      const qty = Number(document.getElementById("trade-quantity").value) || 0;
      const price = Number(document.getElementById("trade-price").value) || 0;
      if (qty <= 0 || price <= 0) {
        showToast("請先輸入成交股數與單價後再試算費稅");
        return;
      }
      const gross = qty * price;
      const fee = Math.max(20, Math.floor(gross * 0.001425));
      const isEtf = /^00/.test(sym);
      const tax =
        state.tradeSide === "sell" ? Math.floor(gross * (isEtf ? 0.001 : 0.003)) : 0;
      document.getElementById("trade-fee").value = fee;
      document.getElementById("trade-tax").value = tax;
      showToast("已帶入預估手續費 " + fee + " 元、證交稅 " + tax + " 元（可依對帳單微調）");
    });

    document.getElementById("form-trade").addEventListener("submit", function (e) {
      e.preventDefault();
      const err = document.getElementById("trade-form-error");
      err.hidden = true;

      const editId = document.getElementById("trade-edit-id").value || null;
      const symbol = document.getElementById("trade-symbol").value.trim().toUpperCase();
      const name =
        document.getElementById("trade-name").value.trim() || SYMBOL_NAMES[symbol] || symbol;
      const qty = Number(document.getElementById("trade-quantity").value);
      const price = Number(document.getElementById("trade-price").value) || 0;
      const date = document.getElementById("trade-date").value || getTaipeiTodayStr();
      const accountId = document.getElementById("trade-account").value;
      const fee = Math.max(0, Math.round(Number(document.getElementById("trade-fee").value) || 0));
      const tax = Math.max(0, Math.round(Number(document.getElementById("trade-tax").value) || 0));

      if (!symbol) {
        err.textContent = "請輸入台股或 ETF 代號（例如 0050、2330）";
        err.hidden = false;
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        err.textContent = "請輸入大於 0 的股數或倍率";
        err.hidden = false;
        return;
      }
      if (
        (state.tradeSide === "buy" || state.tradeSide === "sell" || state.tradeSide === "cashDividend") &&
        price <= 0
      ) {
        err.textContent = "請輸入大於 0 的成交單價或配息金額";
        err.hidden = false;
        return;
      }

      const selectedClass = document.getElementById("trade-asset-class").value;
      const inferredClass =
        selectedClass && selectedClass !== "auto"
          ? selectedClass
          : /^(BTC|ETH|SOL|USDT|USDC|BNB|XRP|ADA|DOGE)$/.test(symbol)
          ? "crypto"
          : /^00\d+B$/.test(symbol) || /^(TLT|BND|IEF|SHY|AGG|LQD|HYG)$/.test(symbol)
          ? "bond"
          : /^00/.test(symbol)
          ? "etf"
          : "stock";

      const selectedMarket = marketEl ? marketEl.value : "TW";
      const tradeMarket = inferredClass === "crypto" ? "CRYPTO" : selectedMarket;
      const tradeCurrency = tradeMarket === "US" || tradeMarket === "CRYPTO" ? "USD" : "TWD";

      closeModal("modal-trade");
      saveDoc("trades", editId, {
        symbol: symbol,
        name: name,
        assetClass: inferredClass,
        market: tradeMarket,
        currency: tradeCurrency,
        side: state.tradeSide,
        quantity: qty,
        price: state.tradeSide === "split" || state.tradeSide === "stockDividend" ? 0 : price,
        fee: fee,
        tax: tax,
        date: date,
        accountId: accountId
      }).then(function () {
        if (inferredClass === "crypto" && !state.marketPrices[symbol]) {
          refreshLiveCryptoAndFxQuotes(false);
        }
        showToast("已儲存投資交易，績效與 XIRR 已重新計算");
      });
    });

    document.getElementById("filter-trade-symbol").addEventListener("change", function () {
      renderPortfolioPage(getDerivedModel());
    });

    document.querySelectorAll("[data-trace-metric]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openPortfolioKpiTraceModal(btn.dataset.traceMetric);
      });
    });

    // 設定頁面偏好與匯出／刪除
    document.getElementById("pref-color-scheme").addEventListener("change", function (e) {
      state.gainScheme = e.target.value;
      localStorage.setItem(LOCAL_KEYS.gainScheme, state.gainScheme);
      applyPreferences();
    });

    document.getElementById("pref-theme").addEventListener("change", function (e) {
      state.theme = e.target.value;
      localStorage.setItem(LOCAL_KEYS.theme, state.theme);
      applyPreferences();
      renderAll();
    });

    document.querySelectorAll("[data-cat-kind]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.manageCatKind = btn.dataset.catKind;
        document.querySelectorAll("[data-cat-kind]").forEach(function (b) {
          b.classList.toggle("is-active", b === btn);
        });
        renderSettingsPage();
      });
    });

    document.getElementById("form-add-category").addEventListener("submit", function (e) {
      e.preventDefault();
      const icon = document.getElementById("new-cat-icon").value.trim() || "🏷️";
      const nameInput = document.getElementById("new-cat-name");
      const name = nameInput.value.trim();
      if (!name) return;

      const maxOrder = state.categories
        .filter(function (c) {
          return c.kind === state.manageCatKind;
        })
        .reduce(function (m, c) {
          return Math.max(m, Number(c.order) || 0);
        }, 0);

      nameInput.value = "";
      saveDoc("categories", null, {
        name: name,
        kind: state.manageCatKind,
        icon: icon,
        order: maxOrder + 1,
        archived: false
      }).then(function () {
        showToast("已新增分類：" + name);
      });
    });

    document.getElementById("btn-export-json").addEventListener("click", exportJsonBackup);
    document.getElementById("btn-export-tx-csv").addEventListener("click", exportTransactionsCsv);
    document.getElementById("btn-export-trades-csv").addEventListener("click", exportTradesCsv);
    document.getElementById("btn-seed-demo-data").addEventListener("click", seedDemoFakeData);
    const seedReportBtn = document.getElementById("btn-seed-report-data");
    if (seedReportBtn) {
      seedReportBtn.addEventListener("click", function () {
        seedReportTestData(false);
      });
    }
    document.getElementById("btn-delete-all-data").addEventListener("click", deleteAccountAndAllData);

    // 預算、週期收支、目標、風險健檢與未來試算事件綁定
    document.getElementById("btn-budget-prev-month").addEventListener("click", function () {
      state.budgetMonth = shiftMonthStr(state.budgetMonth, -1);
      renderAll();
    });
    document.getElementById("btn-budget-next-month").addEventListener("click", function () {
      state.budgetMonth = shiftMonthStr(state.budgetMonth, 1);
      renderAll();
    });
    document.getElementById("form-budget").addEventListener("submit", function (e) {
      e.preventDefault();
      const total = Math.max(0, Math.round(Number(document.getElementById("budget-total-input").value) || 0));
      const rollover = document.getElementById("budget-rollover-chk").checked;
      const byCategory = {};
      document.querySelectorAll("[data-budget-cat-id]").forEach(function (inp) {
        const val = Math.max(0, Math.round(Number(inp.value) || 0));
        if (val > 0) byCategory[inp.dataset.budgetCatId] = val;
      });
      saveDoc("budgets", state.budgetMonth, {
        total: total,
        rollover: rollover,
        byCategory: byCategory
      }).then(function () {
        showToast("已儲存 " + state.budgetMonth + " 預算設定");
      });
    });

    document.getElementById("btn-open-add-recurring").addEventListener("click", openRecurringModal);
    document.getElementById("rec-type").addEventListener("change", function (e) {
      populateRecurringSelects(e.target.value);
    });
    document.getElementById("form-recurring").addEventListener("submit", function (e) {
      e.preventDefault();
      const err = document.getElementById("rec-form-error");
      err.hidden = true;
      const title = document.getElementById("rec-title").value.trim();
      const type = document.getElementById("rec-type").value;
      const amount = Math.round(Number(document.getElementById("rec-amount").value) || 0);
      const dayOfMonth = Math.min(28, Math.max(1, Math.round(Number(document.getElementById("rec-day").value) || 1)));
      const categoryId = document.getElementById("rec-category").value;
      const accountId = document.getElementById("rec-account").value;

      if (!title || amount <= 0) {
        err.textContent = "請填寫項目名稱與大於 0 的金額";
        err.hidden = false;
        return;
      }

      closeModal("modal-recurring");
      saveDoc("recurringRules", null, {
        title: title,
        type: type,
        amount: amount,
        currency: "TWD",
        dayOfMonth: dayOfMonth,
        categoryId: categoryId,
        accountId: accountId,
        enabled: true,
        lastAppliedMonth: ""
      }).then(function () {
        processDueRecurringRules();
        showToast("已新增固定週期收支：" + title);
      });
    });

    document.getElementById("btn-open-add-goal").addEventListener("click", function () {
      openGoalModal(null);
    });
    document.getElementById("form-goal").addEventListener("submit", function (e) {
      e.preventDefault();
      const err = document.getElementById("goal-form-error");
      err.hidden = true;
      const editId = document.getElementById("goal-edit-id").value || null;
      const name = document.getElementById("goal-name").value.trim();
      const targetAmount = Math.round(Number(document.getElementById("goal-target").value) || 0);
      const deadline = document.getElementById("goal-deadline").value;
      const horizon = document.getElementById("goal-horizon").value;
      const jarAmount = Math.max(0, Math.round(Number(document.getElementById("goal-jar-amount").value) || 0));
      const accountIds = [];
      document.querySelectorAll("#goal-account-checkboxes input:checked").forEach(function (chk) {
        accountIds.push(chk.value);
      });

      if (!name || targetAmount <= 0 || !deadline) {
        err.textContent = "請填寫目標名稱、目標金額與達成日期";
        err.hidden = false;
        return;
      }

      closeModal("modal-goal");
      saveDoc("goals", editId, {
        name: name,
        targetAmount: targetAmount,
        deadline: deadline,
        horizon: horizon,
        jarAmount: jarAmount,
        accountIds: accountIds
      }).then(function () {
        showToast("已儲存理財目標：" + name);
      });
    });

    document.getElementById("insight-conc-threshold").addEventListener("input", function (e) {
      state.concentrationThresholdPct = Math.max(5, Math.min(100, Number(e.target.value) || 20));
      renderInsightsPage(getDerivedModel());
    });
    ["sim-invest-amount", "sim-invest-class"].forEach(function (id) {
      document.getElementById(id).addEventListener("input", function () {
        renderInvestmentSimulationPreview();
      });
    });

    const mcBtn = document.getElementById("mc-btn-run");
    if (mcBtn) {
      mcBtn.addEventListener("click", function () {
        renderMonteCarloSection(getDerivedModel());
        showToast("已完成 1,000 次蒙地卡羅隨機情境模擬");
      });
    }
    ["mc-years", "mc-monthly", "mc-ret", "mc-vol"].forEach(function (id) {
      const node = document.getElementById(id);
      if (node) {
        node.addEventListener("input", function () {
          renderMonteCarloSection(getDerivedModel());
        });
      }
    });

    ["proj-start-nw", "proj-monthly-save", "proj-rate", "proj-inflation", "proj-years"].forEach(
      function (id) {
        document.getElementById(id).addEventListener("input", function () {
          renderProjectionPage(getDerivedModel());
        });
      }
    );
    ["inst-principal", "inst-months", "inst-rate"].forEach(function (id) {
      const elNode = document.getElementById(id);
      if (elNode) {
        elNode.addEventListener("input", renderInstallmentCalculator);
      }
    });

    // 隱私遮罩模式切換
    document.getElementById("btn-privacy-toggle").addEventListener("click", function () {
      state.privacyMask = !state.privacyMask;
      localStorage.setItem(LOCAL_KEYS.privacyMask, state.privacyMask ? "1" : "0");
      applyPreferences();
      renderAll();
      showToast(state.privacyMask ? "已開啟隱私遮罩（金額已隱藏）" : "已恢復顯示金額");
    });

    // 信用卡結帳日與存款免費跨轉區塊動態顯示
    document.getElementById("acc-type").addEventListener("change", function (e) {
      const t = e.target.value;
      document.getElementById("acc-credit-cycle-wrap").hidden = t !== "credit_card";
      document.getElementById("acc-free-transfer-wrap").hidden = Engine.isLiabilityAccountType(t);
    });

    // 存為一鍵常用記帳模板
    document.getElementById("btn-save-as-template").addEventListener("click", function () {
      const rawVal = Number(document.getElementById("quick-tx-amount").value);
      if (!Number.isFinite(rawVal) || rawVal <= 0) {
        showToast("請先輸入金額再存為常用模板");
        return;
      }
      if (state.quickTxType !== "expense" && state.quickTxType !== "income") {
        showToast("僅支援將支出或收入存為一鍵常用模板");
        return;
      }
      const cat = state.categories.find(function (c) { return c.id === state.quickTxCategoryId; });
      const note = document.getElementById("quick-tx-note").value.trim() || (cat ? cat.name : "常用");
      const label = (cat ? cat.icon + " " : "⚡ ") + note + " " + Math.round(rawVal);

      if (!state.quickTemplates || state.quickTemplates.length === 0) {
        state.quickTemplates = getDefaultQuickTemplates();
      }
      saveDoc("quickTemplates", null, {
        label: label,
        type: state.quickTxType,
        amount: Math.round(rawVal),
        categoryId: state.quickTxCategoryId,
        note: note
      }).then(function () {
        renderQuickTemplatesStrip();
        showToast("⭐ 已新增一鍵記帳模板：" + label);
      });
    });

    // 年度股利日曆切換
    document.getElementById("btn-div-prev-year").addEventListener("click", function () {
      state.dividendYear -= 1;
      renderDividendCalendarSection();
    });
    document.getElementById("btn-div-next-year").addEventListener("click", function () {
      state.dividendYear += 1;
      renderDividendCalendarSection();
    });

    // CSV 對帳單匯入精靈
    document.getElementById("btn-open-csv-tx").addEventListener("click", function () {
      openCsvImportModal("transactions");
    });
    document.getElementById("btn-open-csv-acc").addEventListener("click", function () {
      openCsvImportModal("transactions");
    });
    document.getElementById("csv-import-mode").addEventListener("change", function (e) {
      document.getElementById("csv-target-acc-wrap").hidden = e.target.value !== "transactions";
      if (state.csvImportState.headers.length > 0) refreshCsvPreview();
    });
    document.getElementById("csv-file-input").addEventListener("change", function (e) {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const err = document.getElementById("csv-import-error");
      err.hidden = true;
      const reader = new FileReader();
      reader.onload = function () {
        const parsed = parseCsvText(reader.result);
        if (parsed.length < 2) {
          err.textContent = "CSV 檔案需至少包含標題列與 1 筆資料列。";
          err.hidden = false;
          return;
        }
        state.csvImportState.headers = parsed[0];
        state.csvImportState.rows = parsed.slice(1);
        document.getElementById("csv-file-summary").textContent =
          "已讀取檔案：" + file.name + "（" + state.csvImportState.rows.length + " 筆資料）";
        document.getElementById("csv-mapping-box").hidden = false;
        populateCsvColumnSelectors();
      };
      reader.readAsText(file, "UTF-8");
    });
    ["csv-col-date", "csv-col-amount", "csv-col-note", "csv-col-extra", "csv-target-account"].forEach(
      function (id) {
        document.getElementById(id).addEventListener("change", function () {
          if (state.csvImportState.headers.length > 0) refreshCsvPreview();
        });
      }
    );
    document.getElementById("btn-confirm-csv-import").addEventListener("click", executeCsvImport);

    // LiveMonitor 即時行情監控事件
    document.getElementById("form-market-query").addEventListener("submit", function (e) {
      e.preventDefault();
      const sym = document.getElementById("market-symbol-input").value;
      const tf = document.getElementById("market-interval-select").value;
      loadMarketMonitor(sym, tf);
    });
    document.getElementById("market-interval-select").addEventListener("change", function (e) {
      loadMarketMonitor(state.marketMonitor.symbol, e.target.value);
    });
    document.querySelectorAll("[data-market-preset]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        loadMarketMonitor(btn.dataset.marketPreset, state.marketMonitor.interval);
      });
    });
    document.getElementById("btn-apply-quote-to-portfolio").addEventListener("click", function (e) {
      const sym = e.target.dataset.applySym || state.marketMonitor.symbol;
      const twdPrice = Math.round(state.marketMonitor.latestPriceTwd);
      if (!sym || twdPrice <= 0) return;
      state.marketPrices[sym] = {
        name: SYMBOL_NAMES[sym] || sym,
        close: twdPrice,
        priceDate: getTaipeiTodayStr(),
        source: "Binance Live (" + state.marketMonitor.quoteTimeStr + ")"
      };
      if (state.mode === "local") saveLocalStore();
      renderAll();
      showToast("已將 " + sym + " 即時市價（" + formatTwd(twdPrice, false) + "）套用至投資組合！");
    });

    document.getElementById("btn-refresh-live-quotes").addEventListener("click", function () {
      refreshLiveCryptoAndFxQuotes(true);
    });
  }

  function parseRocDateToIso(rocStr) {
    const clean = String(rocStr || "").replace(/\D/g, "");
    if (clean.length === 7) {
      const year = Number(clean.slice(0, 3)) + 1911;
      return year + "-" + clean.slice(3, 5) + "-" + clean.slice(5, 7);
    }
    return getTaipeiTodayStr();
  }

  async function refreshLiveCryptoAndFxQuotes(showMessage) {
    let usdTwd = (state.fxRates.USD_TWD && Number(state.fxRates.USD_TWD.rate)) || 32.5;
    try {
      const fxRes = await fetch("https://open.er-api.com/v6/latest/TWD");
      if (fxRes.ok) {
        const fxJson = await fxRes.json();
        const today = getTaipeiTodayStr();
        if (fxJson && fxJson.rates && fxJson.rates.USD > 0) {
          usdTwd = Math.round((1 / fxJson.rates.USD) * 10000) / 10000;
          state.fxRates.USD_TWD = { rate: usdTwd, rateDate: today, source: "ExchangeRate OpenAPI" };
        }
        if (fxJson && fxJson.rates && fxJson.rates.JPY > 0) {
          state.fxRates.JPY_TWD = {
            rate: Math.round((1 / fxJson.rates.JPY) * 100000) / 100000,
            rateDate: today,
            source: "ExchangeRate OpenAPI"
          };
        }
        if (fxJson && fxJson.rates && fxJson.rates.EUR > 0) {
          state.fxRates.EUR_TWD = {
            rate: Math.round((1 / fxJson.rates.EUR) * 10000) / 10000,
            rateDate: today,
            source: "ExchangeRate OpenAPI"
          };
        }
      }
    } catch (_) {}

    const cryptoSyms = new Set(["BTC", "ETH", "SOL"]);
    const twSyms = new Set();
    const usSyms = new Set();

    state.trades.forEach(function (tr) {
      const s = String(tr.symbol || "").trim().toUpperCase();
      if (!s) return;
      if (tr.assetClass === "crypto" || /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE)$/.test(s)) {
        cryptoSyms.add(s);
      } else if (tr.market === "US" || tr.currency === "USD") {
        usSyms.add(s);
      } else {
        twSyms.add(s);
      }
    });

    let updated = 0;
    const todayStr = getTaipeiTodayStr();

    // 1. 台股即時／最新收盤報價（TWSE OpenAPI + FinMind 櫃買備援）
    if (twSyms.size > 0) {
      try {
        const twRes = await fetch("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL");
        if (twRes.ok) {
          const twRows = await twRes.json();
          if (Array.isArray(twRows)) {
            twRows.forEach(function (row) {
              const code = String(row.Code || "").trim().toUpperCase();
              if (!twSyms.has(code)) return;
              const closeNum = Number(row.ClosingPrice);
              if (Number.isFinite(closeNum) && closeNum > 0) {
                state.marketPrices[code] = {
                  name: row.Name || SYMBOL_NAMES[code] || code,
                  close: closeNum,
                  priceDate: parseRocDateToIso(row.Date),
                  source: "TWSE OpenAPI"
                };
                twSyms.delete(code);
                updated += 1;
              }
            });
          }
        }
      } catch (_) {}

      for (const code of twSyms) {
        try {
          const startDate = shiftDateStr(todayStr, -14);
          const fmRes = await fetch(
            "https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=" +
              encodeURIComponent(code) +
              "&start_date=" +
              startDate
          );
          if (!fmRes.ok) continue;
          const fmJson = await fmRes.json();
          const rows = Array.isArray(fmJson && fmJson.data) ? fmJson.data : [];
          const last = rows[rows.length - 1];
          if (last && Number(last.close) > 0) {
            state.marketPrices[code] = {
              name: SYMBOL_NAMES[code] || code,
              close: Number(last.close),
              priceDate: String(last.date || todayStr).slice(0, 10),
              source: "FinMind TW"
            };
            updated += 1;
          }
        } catch (_) {}
      }
    }

    // 2. 美股最新報價（FinMind USStockPrice，USD 計價）
    for (const sym of usSyms) {
      try {
        const startDate = shiftDateStr(todayStr, -14);
        const usRes = await fetch(
          "https://api.finmindtrade.com/api/v4/data?dataset=USStockPrice&data_id=" +
            encodeURIComponent(sym) +
            "&start_date=" +
            startDate
        );
        if (!usRes.ok) continue;
        const usJson = await usRes.json();
        const rows = Array.isArray(usJson && usJson.data) ? usJson.data : [];
        const last = rows[rows.length - 1];
        if (last && Number(last.Close) > 0) {
          state.marketPrices[sym] = {
            name: SYMBOL_NAMES[sym] || sym,
            close: Number(last.Close),
            priceDate: String(last.date || todayStr).slice(0, 10),
            source: "FinMind US"
          };
          updated += 1;
        }
      } catch (_) {}
    }

    // 3. 加密貨幣即時報價（Binance）
    for (const sym of cryptoSyms) {
      try {
        const pair = /USDT$/.test(sym) ? sym : sym + "USDT";
        const res = await fetch("https://data-api.binance.vision/api/v3/ticker/price?symbol=" + encodeURIComponent(pair));
        if (!res.ok) continue;
        const data = await res.json();
        const usd = Number(data.price);
        if (Number.isFinite(usd) && usd > 0) {
          state.marketPrices[sym] = {
            name: SYMBOL_NAMES[sym] || sym,
            close: Math.round(usd * usdTwd),
            priceDate: todayStr,
            source: "Binance Live"
          };
          updated += 1;
        }
      } catch (_) {}
    }

    if (state.mode === "local") saveLocalStore();
    renderAll();
    if (showMessage) {
      showToast(
        updated > 0
          ? "已即時更新匯率與 " + updated + " 檔台美股／加密貨幣最新報價"
          : "已更新參考匯率（USD / JPY / EUR）"
      );
    }
  }

  /* ==================== 12. 組合最佳化（Markowitz MPT & 相關性矩陣） ==================== */
  async function fetchOptDailySeries(symbol, lookbackDays) {
    const sym = String(symbol || "").trim().toUpperCase();
    const cacheKey = sym + "_" + lookbackDays;
    if (state.optState.historyCache[cacheKey]) {
      return state.optState.historyCache[cacheKey];
    }
    const isTw = /^\d{4,6}[A-Z]?$/.test(sym);
    const dataset = isTw ? "TaiwanStockPrice" : "USStockPrice";
    const startDate = shiftDateStr(getTaipeiTodayStr(), -(lookbackDays + 20));
    const url =
      "https://api.finmindtrade.com/api/v4/data?dataset=" +
      dataset +
      "&data_id=" +
      encodeURIComponent(sym) +
      "&start_date=" +
      startDate;
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const json = await res.json();
    const rows = Array.isArray(json && json.data) ? json.data : [];
    const map = {};
    rows.forEach(function (r) {
      const d = String(r.date || "").slice(0, 10);
      const close = Number(isTw ? r.close : r.Close);
      if (d && close > 0) map[d] = close;
    });
    if (Object.keys(map).length > 10) {
      state.optState.historyCache[cacheKey] = map;
    }
    return map;
  }

  async function loadAndRenderOptimization(forceRefetch) {
    const statusEl = document.getElementById("opt-status-text");
    const lookbackSel = document.getElementById("opt-lookback-select");
    const rfInput = document.getElementById("opt-rf-input");
    const lookbackDays = lookbackSel ? Number(lookbackSel.value) || 180 : 180;
    const rfPct = rfInput ? Number(rfInput.value) || 1.5 : 1.5;
    state.optState.lookbackDays = lookbackDays;
    state.optState.rfPct = rfPct;

    const model = getDerivedModel();
    const holdings = (model.portfolio && model.portfolio.openHoldings) || [];
    if (holdings.length < 2) {
      if (statusEl) {
        statusEl.textContent = "至少需要 2 檔以上持股才能進行多資產相關性與效率前緣最佳化分析。";
      }
      return;
    }

    if (forceRefetch) {
      state.optState.historyCache = {};
    }
    state.optState.loading = true;
    if (statusEl) {
      statusEl.textContent = "正在抓取 " + holdings.length + " 檔持股近 " + lookbackDays + " 天歷史日線並進行 500 次效率前緣模擬…";
    }

    try {
      const seriesList = await Promise.all(
        holdings.map(function (h) {
          return fetchOptDailySeries(h.symbol, lookbackDays).then(function (map) {
            return { holding: h, map: map };
          });
        })
      );

      // 對齊共同交易日（或取至少 2 檔都有資料的日期交集）
      const validSeries = seriesList.filter(function (s) {
        return Object.keys(s.map).length >= 15;
      });
      if (validSeries.length < 2) {
        if (statusEl) statusEl.textContent = "歷史日線資料不足（需至少 2 檔各有 15 個交易日以上）。";
        state.optState.loading = false;
        return;
      }

      let commonDates = Object.keys(validSeries[0].map).sort();
      for (let i = 1; i < validSeries.length; i++) {
        const m = validSeries[i].map;
        commonDates = commonDates.filter(function (d) {
          return m[d] > 0;
        });
      }
      if (commonDates.length < 12) {
        if (statusEl) statusEl.textContent = "台美股共同交易日交集不足（僅 " + commonDates.length + " 日），請改選近 180 天。";
        state.optState.loading = false;
        return;
      }

      const n = validSeries.length;
      const returnsMatrix = validSeries.map(function (s) {
        const rets = [];
        for (let k = 1; k < commonDates.length; k++) {
          const prev = s.map[commonDates[k - 1]];
          const curr = s.map[commonDates[k]];
          rets.push(Math.log(curr / prev));
        }
        return rets;
      });

      const T = returnsMatrix[0].length;
      const meanAnn = returnsMatrix.map(function (rets) {
        const avg = rets.reduce(function (a, b) { return a + b; }, 0) / T;
        return avg * 252;
      });

      const covAnn = Array.from({ length: n }, function () { return new Array(n).fill(0); });
      const corrMat = Array.from({ length: n }, function () { return new Array(n).fill(0); });
      const stdAnn = new Array(n).fill(0);

      for (let i = 0; i < n; i++) {
        const mi = meanAnn[i] / 252;
        for (let j = i; j < n; j++) {
          const mj = meanAnn[j] / 252;
          let sum = 0;
          for (let t = 0; t < T; t++) {
            sum += (returnsMatrix[i][t] - mi) * (returnsMatrix[j][t] - mj);
          }
          const c = (sum / Math.max(1, T - 1)) * 252;
          covAnn[i][j] = c;
          covAnn[j][i] = c;
        }
        stdAnn[i] = Math.sqrt(Math.max(0, covAnn[i][i]));
      }

      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const denom = stdAnn[i] * stdAnn[j];
          corrMat[i][j] = denom > 0 ? covAnn[i][j] / denom : i === j ? 1 : 0;
        }
      }

      function evalPortfolio(weights) {
        let ret = 0;
        let varSum = 0;
        for (let i = 0; i < n; i++) {
          ret += weights[i] * meanAnn[i];
          for (let j = 0; j < n; j++) {
            varSum += weights[i] * weights[j] * covAnn[i][j];
          }
        }
        const vol = Math.sqrt(Math.max(0, varSum));
        const rf = rfPct / 100;
        const sharpe = vol > 0 ? (ret - rf) / vol : 0;
        return { weights: weights, retPct: ret * 100, volPct: vol * 100, sharpe: sharpe };
      }

      const totalMv = validSeries.reduce(function (acc, s) {
        return acc + Math.max(0, Number(s.holding.marketValueTwd) || 0);
      }, 0);
      const curWeights = validSeries.map(function (s) {
        return totalMv > 0 ? Math.max(0, Number(s.holding.marketValueTwd) || 0) / totalMv : 1 / n;
      });
      const currentPt = evalPortfolio(curWeights);

      const cloud = [];
      let bestSharpePt = null;
      let minVolPt = null;

      // 確定性 PRNG 讓同組資料重算結果穩定
      let seed = 4219;
      function nextRand() {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      for (let sim = 0; sim < 500; sim++) {
        const raw = [];
        let sSum = 0;
        for (let i = 0; i < n; i++) {
          const r = -Math.log(Math.max(1e-6, nextRand()));
          raw.push(r);
          sSum += r;
        }
        const w = raw.map(function (x) { return x / sSum; });
        const pt = evalPortfolio(w);
        cloud.push(pt);
        if (!bestSharpePt || pt.sharpe > bestSharpePt.sharpe) bestSharpePt = pt;
        if (!minVolPt || pt.volPct < minVolPt.volPct) minVolPt = pt;
      }

      const result = {
        symbols: validSeries.map(function (s) { return s.holding.symbol; }),
        holdings: validSeries.map(function (s) { return s.holding; }),
        commonDays: commonDates.length,
        lookbackDays: lookbackDays,
        rfPct: rfPct,
        meanAnnPct: meanAnn.map(function (x) { return x * 100; }),
        stdAnnPct: stdAnn.map(function (x) { return x * 100; }),
        corrMat: corrMat,
        currentPt: currentPt,
        bestSharpePt: bestSharpePt,
        minVolPt: minVolPt,
        cloud: cloud
      };

      state.optState.result = result;
      if (statusEl) {
        statusEl.textContent =
          "已完成分析：對齊台美股共同交易日 " +
          commonDates.length +
          " 天（近 " +
          lookbackDays +
          " 曆日），模擬 500 組權重配置。";
      }
      renderOptimizationResult(result);
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = "歷史日線抓取失敗：" + (err && err.message ? err.message : "請確認網路連線");
      }
    } finally {
      state.optState.loading = false;
    }
  }

  function renderOptimizationResult(res) {
    if (!res) return;
    const setTxt = function (id, txt, cls) {
      const el = document.getElementById(id);
      if (!el) return;
      el.textContent = txt;
      if (cls) el.className = cls;
    };

    setTxt(
      "opt-cur-ret",
      formatPct(res.currentPt.retPct, true),
      "kpi-num " + (res.currentPt.retPct >= 0 ? "val-pos" : "val-neg")
    );
    setTxt("opt-cur-vol", res.currentPt.volPct.toFixed(1) + "%");
    setTxt("opt-cur-sharpe", res.currentPt.sharpe.toFixed(2));
    setTxt("opt-best-sharpe", res.bestSharpePt.sharpe.toFixed(2), "kpi-num val-pos");
    setTxt(
      "opt-best-sub",
      "最佳報酬 " +
        formatPct(res.bestSharpePt.retPct, true) +
        " ／ 波動 " +
        res.bestSharpePt.volPct.toFixed(1) +
        "%"
    );

    // 1. 效率前緣散佈圖
    const frontierChart = getOrCreateChart("chart-opt-frontier");
    if (frontierChart) {
      const textColor = getChartTextColor();
      frontierChart.setOption({
        tooltip: {
          trigger: "item",
          formatter: function (p) {
            const d = p.data;
            return (
              p.seriesName +
              "<br/>年化波動度：" +
              Number(d[0]).toFixed(1) +
              "%<br/>預期年化報酬：" +
              Number(d[1]).toFixed(1) +
              "%"
            );
          }
        },
        legend: { top: 4, textStyle: { color: textColor } },
        grid: { left: 16, right: 20, top: 40, bottom: 28, containLabel: true },
        xAxis: {
          type: "value",
          name: "年化波動度 (%)",
          nameLocation: "middle",
          nameGap: 22,
          axisLabel: { color: textColor },
          splitLine: { lineStyle: { opacity: 0.15 } }
        },
        yAxis: {
          type: "value",
          name: "年化報酬 (%)",
          axisLabel: { color: textColor },
          splitLine: { lineStyle: { opacity: 0.15 } }
        },
        series: [
          {
            name: "500 組模擬組合",
            type: "scatter",
            symbolSize: 6,
            itemStyle: { color: "rgba(100,116,139,0.45)" },
            data: res.cloud.map(function (pt) {
              return [Number(pt.volPct.toFixed(2)), Number(pt.retPct.toFixed(2))];
            })
          },
          {
            name: "目前持倉",
            type: "scatter",
            symbolSize: 16,
            itemStyle: { color: "#dc2626" },
            data: [[Number(res.currentPt.volPct.toFixed(2)), Number(res.currentPt.retPct.toFixed(2))]]
          },
          {
            name: "Max Sharpe 最佳解",
            type: "scatter",
            symbol: "diamond",
            symbolSize: 16,
            itemStyle: { color: "#059669" },
            data: [[Number(res.bestSharpePt.volPct.toFixed(2)), Number(res.bestSharpePt.retPct.toFixed(2))]]
          },
          {
            name: "Min Variance 最小波動",
            type: "scatter",
            symbol: "triangle",
            symbolSize: 14,
            itemStyle: { color: "#2563eb" },
            data: [[Number(res.minVolPt.volPct.toFixed(2)), Number(res.minVolPt.retPct.toFixed(2))]]
          }
        ]
      });
    }

    // 2. 相關係數矩陣熱力圖
    const corrChart = getOrCreateChart("chart-opt-corr");
    if (corrChart) {
      const textColor = getChartTextColor();
      const heatData = [];
      for (let i = 0; i < res.symbols.length; i++) {
        for (let j = 0; j < res.symbols.length; j++) {
          heatData.push([j, i, Number(res.corrMat[i][j].toFixed(2))]);
        }
      }
      corrChart.setOption({
        tooltip: {
          position: "top",
          formatter: function (p) {
            return (
              res.symbols[p.data[1]] +
              " vs " +
              res.symbols[p.data[0]] +
              "：相關係數 " +
              p.data[2]
            );
          }
        },
        grid: { left: 48, right: 20, top: 20, bottom: 44, containLabel: true },
        xAxis: { type: "category", data: res.symbols, axisLabel: { color: textColor } },
        yAxis: { type: "category", data: res.symbols, axisLabel: { color: textColor } },
        visualMap: {
          min: -1,
          max: 1,
          calculable: false,
          orient: "horizontal",
          left: "center",
          bottom: 0,
          textStyle: { color: textColor },
          inRange: { color: ["#2563eb", "#f8fafc", "#dc2626"] }
        },
        series: [
          {
            name: "相關係數",
            type: "heatmap",
            data: heatData,
            label: { show: true, color: "#0f172a" }
          }
        ]
      });
    }

    // 3. 權重建議比較表
    const tbody = document.getElementById("opt-weights-tbody");
    if (tbody) {
      clearNode(tbody);
      res.holdings.forEach(function (h, idx) {
        const curW = res.currentPt.weights[idx] * 100;
        const bestW = res.bestSharpePt.weights[idx] * 100;
        const diff = bestW - curW;

        const tr = document.createElement("tr");
        const tdSym = document.createElement("td");
        tdSym.textContent = h.symbol + (h.name ? " " + h.name : "");
        const tdMv = document.createElement("td");
        tdMv.textContent = formatTwd(h.marketValueTwd, false);
        const tdCur = document.createElement("td");
        tdCur.textContent = curW.toFixed(1) + "%";
        const tdBest = document.createElement("td");
        tdBest.textContent = bestW.toFixed(1) + "%";
        const tdDiff = document.createElement("td");
        tdDiff.className = diff >= 1 ? "val-pos" : diff <= -1 ? "val-neg" : "";
        tdDiff.textContent =
          (diff >= 0 ? "+" : "") +
          diff.toFixed(1) +
          "%" +
          (diff >= 3 ? "（建議增持）" : diff <= -3 ? "（建議減碼分散）" : "（接近最佳）");
        const tdStat = document.createElement("td");
        tdStat.textContent =
          formatPct(res.meanAnnPct[idx], true) + " ／ " + res.stdAnnPct[idx].toFixed(1) + "%";

        tr.appendChild(tdSym);
        tr.appendChild(tdMv);
        tr.appendChild(tdCur);
        tr.appendChild(tdBest);
        tr.appendChild(tdDiff);
        tr.appendChild(tdStat);
        tbody.appendChild(tr);
      });
    }
  }

  /* ==================== 13. 預估股息現金流與台美股稅務試算 ==================== */
  function getDefaultDividendProfile(symbol, market) {
    const sym = String(symbol || "").toUpperCase();
    const presets = {
      "2330": { yieldPct: 1.6, months: [3, 6, 9, 12], freqLabel: "季配（3/6/9/12月）" },
      "0050": { yieldPct: 3.2, months: [1, 7], freqLabel: "半年配（1/7月）" },
      "0056": { yieldPct: 6.5, months: [1, 4, 7, 10], freqLabel: "季配（1/4/7/10月）" },
      "00878": { yieldPct: 6.8, months: [2, 5, 8, 11], freqLabel: "季配（2/5/8/11月）" },
      "MU": { yieldPct: 0.5, months: [1, 4, 7, 10], freqLabel: "季配（1/4/7/10月）" },
      "AAPL": { yieldPct: 0.5, months: [2, 5, 8, 11], freqLabel: "季配（2/5/8/11月）" }
    };
    if (presets[sym]) return presets[sym];
    if (market === "US") {
      return { yieldPct: 1.5, months: [3, 6, 9, 12], freqLabel: "季配（3/6/9/12月）" };
    }
    return { yieldPct: 3.5, months: [8], freqLabel: "年配（8月）" };
  }

  function renderTaxDividendPage(passedModel) {
    const model = passedModel || getDerivedModel();
    const holdings = (model.portfolio && model.portfolio.openHoldings) || [];
    const rateSel = document.getElementById("taxdiv-rate-select");
    if (rateSel) {
      state.taxDivState.taxRate = Number(rateSel.value) || 0.12;
    }
    const taxRate = state.taxDivState.taxRate;

    const monthlyTwGross = new Array(12).fill(0);
    const monthlyUsNet = new Array(12).fill(0);
    let twGrossTotal = 0;
    let usGrossTotal = 0;
    let nhiTotal = 0;
    let usWithholdTotal = 0;

    const detailRows = holdings.map(function (h) {
      const isUs = h.market === "US" || /^[A-Z]{1,6}$/.test(String(h.symbol || "").toUpperCase());
      const prof = getDefaultDividendProfile(h.symbol, isUs ? "US" : "TW");
      const override = state.taxDivState.yieldOverrides[h.symbol];
      const yieldPct = typeof override === "number" && override >= 0 ? override : prof.yieldPct;
      const mvTwd = Math.max(0, Number(h.marketValueTwd) || 0);
      const annualGross = Math.round(mvTwd * (yieldPct / 100));
      const perPayout = prof.months.length > 0 ? Math.round(annualGross / prof.months.length) : annualGross;

      let nhiFee = 0;
      let usWithhold = 0;
      let note = "";

      if (isUs) {
        usGrossTotal += annualGross;
        usWithhold = Math.round(annualGross * 0.30);
        usWithholdTotal += usWithhold;
        const perNet = Math.round(perPayout * 0.70);
        prof.months.forEach(function (m) {
          monthlyUsNet[m - 1] += perNet;
        });
        note = "單次約 " + formatTwd(perPayout, false) + "｜美股預扣 30%（-" + formatTwd(usWithhold, false) + "/年）";
      } else {
        twGrossTotal += annualGross;
        if (perPayout >= 20000) {
          nhiFee = Math.round(perPayout * 0.0211) * prof.months.length;
          nhiTotal += nhiFee;
          note = "單次 " + formatTwd(perPayout, false) + " ≥ 2萬，扣 2.11% 二代健保 -" + formatTwd(nhiFee, false) + "/年";
        } else {
          note = "單次 " + formatTwd(perPayout, false) + " ＜ 2萬，免扣二代健保";
        }
        prof.months.forEach(function (m) {
          monthlyTwGross[m - 1] += perPayout;
        });
      }

      return {
        holding: h,
        isUs: isUs,
        yieldPct: yieldPct,
        freqLabel: prof.freqLabel,
        annualGross: annualGross,
        note: note
      };
    });

    // 台灣股利所得稅雙軌比較
    const credit85 = Math.min(Math.round(twGrossTotal * 0.085), 80000);
    const planATax = Math.round(twGrossTotal * taxRate) - credit85; // 負數代表可退稅/抵減其他所得
    const planBTax = Math.round(twGrossTotal * 0.28);
    const bestIsA = planATax <= planBTax;
    const bestTax = bestIsA ? planATax : planBTax;
    const savedTax = Math.abs(planATax - planBTax);

    const totalGross = twGrossTotal + usGrossTotal;
    const totalNet = totalGross - nhiTotal - usWithholdTotal - bestTax;

    const setTxt = function (id, txt) {
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    };

    setTxt("taxdiv-gross-total", formatTwd(totalGross, false));
    setTxt(
      "taxdiv-gross-sub",
      "台股 " + formatTwd(twGrossTotal, false) + " ＋ 美股 " + formatTwd(usGrossTotal, false)
    );
    setTxt("taxdiv-fees-total", formatTwd(-(nhiTotal + usWithholdTotal), true));
    setTxt(
      "taxdiv-fees-sub",
      "二代健保 " + formatTwd(nhiTotal, false) + " ＋ 美股預扣 " + formatTwd(usWithholdTotal, false)
    );
    setTxt("taxdiv-best-plan", bestIsA ? "合併計稅（8.5% 抵減）" : "分離課稅（28%）");
    setTxt(
      "taxdiv-best-sub",
      "較另一方案省稅 " + formatTwd(savedTax, false) + "（台股稅負 " + formatTwd(bestTax, true) + "）"
    );
    setTxt("taxdiv-net-total", formatTwd(totalNet, false));
    setTxt("taxdiv-net-sub", "平均每月實領約 " + formatTwd(Math.round(totalNet / 12), false));

    const badge = document.getElementById("taxdiv-plan-badge");
    if (badge) {
      badge.textContent = bestIsA ? "推薦：方案 A 合併計稅" : "推薦：方案 B 28% 分離課稅";
      badge.className = "badge is-pos";
    }

    // 雙軌比較卡內容
    const cmpBox = document.getElementById("taxdiv-comparison-box");
    if (cmpBox) {
      clearNode(cmpBox);
      const makeTrackCard = function (title, formula, taxAmt, recommended) {
        const div = document.createElement("div");
        div.style.cssText =
          "padding:12px 14px;border-radius:10px;border:1px solid " +
          (recommended ? "#059669" : "rgba(148,163,184,0.35)") +
          ";background:" +
          (recommended ? "rgba(16,185,129,0.08)" : "transparent") +
          ";";
        const h3 = document.createElement("div");
        h3.style.cssText = "font-weight:700;margin-bottom:4px;display:flex;justify-content:space-between;";
        const s1 = document.createElement("span");
        s1.textContent = title + (recommended ? "（最佳方案）" : "");
        const s2 = document.createElement("span");
        s2.className = taxAmt <= 0 ? "val-pos" : "val-neg";
        s2.textContent = taxAmt < 0 ? "可抵減/退稅 " + formatTwd(Math.abs(taxAmt), false) : "應納 " + formatTwd(taxAmt, false);
        h3.appendChild(s1);
        h3.appendChild(s2);
        const p = document.createElement("div");
        p.className = "muted";
        p.style.fontSize = "13px";
        p.textContent = formula;
        div.appendChild(h3);
        div.appendChild(p);
        return div;
      };

      cmpBox.appendChild(
        makeTrackCard(
          "方案 A：合併計稅（適用稅率 " + Math.round(taxRate * 100) + "%）",
          "計算：" +
            formatTwd(twGrossTotal, false) +
            " × " +
            Math.round(taxRate * 100) +
            "% − 8.5% 抵減（" +
            formatTwd(credit85, false) +
            "，上限 8 萬）",
          planATax,
          bestIsA
        )
      );
      cmpBox.appendChild(
        makeTrackCard(
          "方案 B：28% 分離課稅",
          "計算：" + formatTwd(twGrossTotal, false) + " × 28%（不計入綜所稅累進級距）",
          planBTax,
          !bestIsA
        )
      );

      const noteDiv = document.createElement("div");
      noteDiv.className = "muted";
      noteDiv.style.fontSize = "13px";
      noteDiv.textContent =
        "備註：二代健保補充保費採「單筆台股股利 ≥ NT$20,000」全額課徵 2.11%；美股配息依非稅務居民預扣 30%，海外所得未達 100 萬免計入基本所得額。";
      cmpBox.appendChild(noteDiv);
    }

    // 12 個月堆疊長條圖
    const chart = getOrCreateChart("chart-tax-div-monthly");
    if (chart) {
      const textColor = getChartTextColor();
      chart.setOption({
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          valueFormatter: function (v) { return formatTwd(v, false); }
        },
        legend: { top: 4, textStyle: { color: textColor } },
        grid: { left: 16, right: 16, top: 36, bottom: 24, containLabel: true },
        xAxis: {
          type: "category",
          data: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
          axisLabel: { color: textColor }
        },
        yAxis: {
          type: "value",
          axisLabel: {
            color: textColor,
            formatter: function (v) { return state.privacyMask ? "•••" : v; }
          },
          splitLine: { lineStyle: { opacity: 0.16 } }
        },
        series: [
          {
            name: "台股預估股息",
            type: "bar",
            stack: "div",
            barMaxWidth: 26,
            itemStyle: { color: "#0f766e" },
            data: monthlyTwGross
          },
          {
            name: "美股稅後股息（70%）",
            type: "bar",
            stack: "div",
            barMaxWidth: 26,
            itemStyle: { color: "#2563eb", borderRadius: [6, 6, 0, 0] },
            data: monthlyUsNet
          }
        ]
      });
    }

    // 明細表
    const tbody = document.getElementById("taxdiv-tbody");
    if (tbody) {
      clearNode(tbody);
      if (detailRows.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 8;
        td.className = "muted";
        td.textContent = "尚無持股資料";
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      detailRows.forEach(function (row) {
        const h = row.holding;
        const tr = document.createElement("tr");

        const tdSym = document.createElement("td");
        tdSym.textContent = h.symbol + (h.name ? " " + h.name : "");
        const tdMkt = document.createElement("td");
        tdMkt.textContent = row.isUs ? "美股" : "台股";
        const tdQty = document.createElement("td");
        tdQty.textContent = Number(h.shares != null ? h.shares : h.qty || 0).toLocaleString("zh-TW");
        const tdMv = document.createElement("td");
        tdMv.textContent = formatTwd(h.marketValueTwd, false);

        const tdYield = document.createElement("td");
        const inp = document.createElement("input");
        inp.type = "number";
        inp.step = "0.1";
        inp.min = "0";
        inp.max = "30";
        inp.value = String(row.yieldPct);
        inp.className = "input-sm";
        inp.style.width = "72px";
        inp.addEventListener("change", function () {
          const val = Math.max(0, Math.min(30, Number(inp.value) || 0));
          state.taxDivState.yieldOverrides[h.symbol] = val;
          renderTaxDividendPage();
        });
        tdYield.appendChild(inp);

        const tdFreq = document.createElement("td");
        tdFreq.textContent = row.freqLabel;
        const tdAnnual = document.createElement("td");
        tdAnnual.textContent = formatTwd(row.annualGross, false);
        const tdNote = document.createElement("td");
        tdNote.textContent = row.note;

        tr.appendChild(tdSym);
        tr.appendChild(tdMkt);
        tr.appendChild(tdQty);
        tr.appendChild(tdMv);
        tr.appendChild(tdYield);
        tr.appendChild(tdFreq);
        tr.appendChild(tdAnnual);
        tr.appendChild(tdNote);
        tbody.appendChild(tr);
      });
    }
  }

  function bindOptimizationAndTaxDividendEvents() {
    const optBtn = document.getElementById("btn-opt-run");
    if (optBtn) {
      optBtn.addEventListener("click", function () {
        loadAndRenderOptimization(true);
      });
    }
    const lookbackSel = document.getElementById("opt-lookback-select");
    if (lookbackSel) {
      lookbackSel.addEventListener("change", function () {
        loadAndRenderOptimization(false);
      });
    }
    const rfInput = document.getElementById("opt-rf-input");
    if (rfInput) {
      rfInput.addEventListener("change", function () {
        loadAndRenderOptimization(false);
      });
    }
    const taxRateSel = document.getElementById("taxdiv-rate-select");
    if (taxRateSel) {
      taxRateSel.addEventListener("change", function () {
        renderTaxDividendPage();
      });
    }
    const taxBtn = document.getElementById("btn-taxdiv-recalc");
    if (taxBtn) {
      taxBtn.addEventListener("click", function () {
        renderTaxDividendPage();
      });
    }
  }

  /* ==================== PWA Service Worker 註冊 ==================== */
  function registerPwaServiceWorker() {
    if ("serviceWorker" in navigator && window.location.protocol.indexOf("http") === 0) {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    }
  }

  /* ==================== 啟動應用程式 ==================== */
  function boot() {
    applyPreferences();
    initFooterOfficialUrl();
    bindEvents();
    bindOptimizationAndTaxDividendEvents();
    registerPwaServiceWorker();
    initFirebase();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
