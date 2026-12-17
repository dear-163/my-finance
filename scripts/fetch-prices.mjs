/**
 * scripts/fetch-prices.mjs
 * 每日台股／ETF 收盤價與外幣匯率同步腳本（由 GitHub Actions 排程於週一至週五 15:30 台灣時間執行）
 *
 * 符合 PRD N4 與部署步驟 6：
 * 1. 資料來源為臺灣證券交易所（TWSE）與櫃買中心（TPEx）官方 OpenAPI。
 * 2. 僅同步使用者實際交易過之代號與常見核心標的，大幅節省 Firebase Spark 免費寫入額度。
 * 3. 非交易日或無有效收盤價時保留既有資料，絕不覆寫舊 priceDate，不以舊價冒充新價。
 */
import admin from "firebase-admin";

const CORE_SYMBOLS = [
  "0050",
  "006208",
  "0056",
  "00878",
  "00713",
  "00919",
  "00929",
  "00679B",
  "2330",
  "2317",
  "2454",
  "2881",
  "2882",
  "2412",
  "2308",
  "2891",
  "2886",
  "2382"
];

function normalizeTwDate(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  // YYYYMMDD (例如 20261216)
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  // 民國年 YYYMMDD (例如 1151216) 或 YYY/MM/DD (例如 115/12/16)
  const rocSlash = s.match(/^(\d{2,3})[/-](\d{2})[/-](\d{2})$/);
  if (rocSlash) {
    const year = Number(rocSlash[1]) + 1911;
    return `${year}-${rocSlash[2]}-${rocSlash[3]}`;
  }
  if (/^\d{7}$/.test(s)) {
    const year = Number(s.slice(0, 3)) + 1911;
    return `${year}-${s.slice(3, 5)}-${s.slice(5, 7)}`;
  }
  return null;
}

function parseNumber(raw) {
  if (raw === null || raw === undefined) return NaN;
  const cleaned = String(raw).replace(/,/g, "").trim();
  if (!cleaned || cleaned === "--" || cleaned === "---") return NaN;
  return Number(cleaned);
}

async function fetchTwseQuotes() {
  const url = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL";
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`TWSE HTTP ${res.status}`);
  const rows = await res.json();
  const map = new Map();
  for (const r of rows) {
    const code = String(r.Code || "").trim().toUpperCase();
    const close = parseNumber(r.ClosingPrice);
    const priceDate = normalizeTwDate(r.Date);
    if (code && Number.isFinite(close) && close > 0 && priceDate) {
      map.set(code, {
        name: String(r.Name || code).trim(),
        close,
        priceDate,
        source: "TWSE 證交所 OpenAPI"
      });
    }
  }
  return map;
}

async function fetchTpexQuotes() {
  const url = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes";
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`TPEx HTTP ${res.status}`);
  const rows = await res.json();
  const map = new Map();
  for (const r of rows) {
    const code = String(r.SecuritiesCompanyCode || "").trim().toUpperCase();
    const close = parseNumber(r.Close);
    const priceDate = normalizeTwDate(r.Date);
    if (code && Number.isFinite(close) && close > 0 && priceDate) {
      map.set(code, {
        name: String(r.CompanyName || code).trim(),
        close,
        priceDate,
        source: "TPEx 櫃買中心 OpenAPI"
      });
    }
  }
  return map;
}

async function fetchFxRates() {
  const url = "https://open.er-api.com/v6/latest/TWD";
  const res = await fetch(url);
  if (!res.ok) throw new Error(`FX HTTP ${res.status}`);
  const json = await res.json();
  if (!json || !json.rates) return [];
  const rateDate = json.time_last_update_utc
    ? new Date(json.time_last_update_utc).toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const pairs = [];
  if (json.rates.USD > 0) {
    pairs.push({
      id: "USD_TWD",
      rate: Math.round((1 / json.rates.USD) * 10000) / 10000,
      rateDate,
      source: "ExchangeRate OpenAPI"
    });
  }
  if (json.rates.JPY > 0) {
    pairs.push({
      id: "JPY_TWD",
      rate: Math.round((1 / json.rates.JPY) * 100000) / 100000,
      rateDate,
      source: "ExchangeRate OpenAPI"
    });
  }
  return pairs;
}

async function main() {
  const rawCred = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!rawCred) {
    console.error("缺少環境變數 FIREBASE_SERVICE_ACCOUNT（GitHub Secret）。");
    process.exit(1);
  }

  const serviceAccount = JSON.parse(rawCred);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
  const db = admin.firestore();

  // 蒐集所有使用者曾交易過的代號 + 核心常見標的
  const targetSymbols = new Set(CORE_SYMBOLS);
  try {
    const tradesSnap = await db.collectionGroup("trades").get();
    tradesSnap.forEach((doc) => {
      const sym = String(doc.data().symbol || "").trim().toUpperCase();
      if (sym) targetSymbols.add(sym);
    });
  } catch (err) {
    console.warn("讀取 collectionGroup('trades') 略過，僅同步核心清單：", err.message);
  }

  const allQuotes = new Map();
  try {
    const twse = await fetchTwseQuotes();
    twse.forEach((v, k) => allQuotes.set(k, v));
    console.log(`TWSE 取得 ${twse.size} 檔收盤資料`);
  } catch (err) {
    console.error("TWSE 抓取失敗（保留舊值不覆寫）：", err.message);
  }

  try {
    const tpex = await fetchTpexQuotes();
    tpex.forEach((v, k) => {
      if (!allQuotes.has(k)) allQuotes.set(k, v);
    });
    console.log(`TPEx 取得 ${tpex.size} 檔收盤資料`);
  } catch (err) {
    console.error("TPEx 抓取失敗（保留舊值不覆寫）：", err.message);
  }

  let updatedCount = 0;
  let skippedCount = 0;

  for (const sym of targetSymbols) {
    const quote = allQuotes.get(sym);
    if (!quote) {
      skippedCount += 1;
      continue;
    }
    const docRef = db.collection("marketPrices").doc(sym);
    const existing = await docRef.get();
    if (existing.exists) {
      const prevDate = existing.data().priceDate;
      // 非交易日或無更新資料時保留舊值，不重複寫入亦不覆寫日期
      if (prevDate && prevDate >= quote.priceDate && existing.data().close === quote.close) {
        skippedCount += 1;
        continue;
      }
    }
    await docRef.set(
      {
        name: quote.name,
        close: quote.close,
        priceDate: quote.priceDate,
        source: quote.source,
        fetchedAt: admin.firestore.FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    updatedCount += 1;
  }

  console.log(`收盤價同步完成：更新 ${updatedCount} 檔，略過／無新交易日資料 ${skippedCount} 檔`);

  try {
    const fxList = await fetchFxRates();
    for (const fx of fxList) {
      await db.collection("fxRates").doc(fx.id).set(
        {
          rate: fx.rate,
          rateDate: fx.rateDate,
          source: fx.source,
          fetchedAt: admin.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
    console.log(`匯率同步完成：更新 ${fxList.length} 組幣別`);

    // 同步常見加密貨幣即時價格（換算為 TWD 寫入 marketPrices）
    const usdFx = fxList.find((x) => x.id === "USD_TWD");
    const usdTwd = usdFx && usdFx.rate > 0 ? usdFx.rate : 32.5;
    const cryptoSyms = ["BTC", "ETH", "SOL", "BNB", "XRP", "ADA", "DOGE"];
    const cryptoNames = {
      BTC: "比特幣 Bitcoin",
      ETH: "以太幣 Ethereum",
      SOL: "Solana",
      BNB: "BNB",
      XRP: "Ripple",
      ADA: "Cardano",
      DOGE: "Dogecoin"
    };
    const todayIso = new Date().toISOString().slice(0, 10);
    let cryptoCount = 0;

    for (const cSym of cryptoSyms) {
      try {
        const res = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${cSym}USDT`);
        if (!res.ok) continue;
        const data = await res.json();
        const usdPrice = Number(data.price);
        if (Number.isFinite(usdPrice) && usdPrice > 0) {
          await db.collection("marketPrices").doc(cSym).set(
            {
              name: cryptoNames[cSym] || cSym,
              close: Math.round(usdPrice * usdTwd),
              priceDate: todayIso,
              source: "Binance Public API",
              fetchedAt: admin.firestore.FieldValue.serverTimestamp()
            },
            { merge: true }
          );
          cryptoCount += 1;
        }
      } catch (_) {}
    }
    console.log(`加密貨幣同步完成：更新 ${cryptoCount} 檔`);
  } catch (err) {
    console.warn("匯率／加密貨幣同步略過（保留舊值）：", err.message);
  }
}

main().catch((err) => {
  console.error("報價排程執行錯誤：", err);
  process.exit(1);
});
