/**
 * portfolio-engine.js
 * WealthNote 純函式財務計算模組（支援瀏覽器 window.WealthEngine 與 Node.js 自動化驗算測試）
 *
 * 設計原則（對應 PRD N3 / F1–F5）：
 * 1. 所有金額以整數最小單位運算（TWD、JPY 為元；USD 為分），避免浮點誤差。
 * 2. 持股數量、移動平均成本、已實現／未實現損益、股利與 XIRR 一律由 trades 即時推算。
 * 3. 公式與中間現金流完整保留，供前端點擊任意數字展開追溯。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.WealthEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CURRENCY_SCALE = Object.freeze({
    TWD: 1,
    JPY: 1,
    USD: 100,
    EUR: 100
  });

  const LIABILITY_ACCOUNT_TYPES = Object.freeze([
    "credit_card",
    "loan",
    "mortgage",
    "other_liability"
  ]);

  const DEFAULT_FX_RATES = Object.freeze({
    USD_TWD: { rate: 32.5, rateDate: "預設參考匯率", source: "系統預設" },
    JPY_TWD: { rate: 0.215, rateDate: "預設參考匯率", source: "系統預設" },
    EUR_TWD: { rate: 34.5, rateDate: "預設參考匯率", source: "系統預設" }
  });

  function isLiabilityAccountType(type) {
    return LIABILITY_ACCOUNT_TYPES.indexOf(type) !== -1;
  }

  function getCurrencyScale(currency) {
    return CURRENCY_SCALE[currency] || 1;
  }

  function toMinorUnits(displayAmount, currency) {
    const num = Number(displayAmount);
    if (!Number.isFinite(num)) return 0;
    return Math.round(num * getCurrencyScale(currency));
  }

  function fromMinorUnits(minorAmount, currency) {
    const scale = getCurrencyScale(currency);
    return Number(minorAmount || 0) / scale;
  }

  function minorToTwd(minorAmount, currency, fxRatesMap) {
    const amt = Number(minorAmount || 0);
    if (!currency || currency === "TWD") {
      return Math.round(amt);
    }
    const scale = getCurrencyScale(currency);
    const major = amt / scale;
    const pairKey = currency + "_TWD";
    const fxObj = (fxRatesMap && fxRatesMap[pairKey]) || DEFAULT_FX_RATES[pairKey];
    const rate = fxObj && Number(fxObj.rate) > 0 ? Number(fxObj.rate) : 1;
    return Math.round(major * rate);
  }

  function parseDateUtcMs(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return NaN;
    const parts = dateStr.slice(0, 10).split("-");
    if (parts.length !== 3) return NaN;
    return Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  /**
   * 判斷收盤價日期是否超過 1 個交易日（週一至週五）未更新（對應 PRD F5 & N4）
   */
  function evaluateQuoteFreshness(priceDateStr, todayStr) {
    if (!priceDateStr) {
      return { isStale: true, tradingDaysLag: Infinity, reason: "尚無收盤價資料" };
    }
    const priceMs = parseDateUtcMs(priceDateStr);
    const todayMs = parseDateUtcMs(todayStr);
    if (!Number.isFinite(priceMs) || !Number.isFinite(todayMs)) {
      return { isStale: true, tradingDaysLag: Infinity, reason: "日期格式異常" };
    }
    if (priceMs >= todayMs) {
      return { isStale: false, tradingDaysLag: 0, reason: "最新交易日" };
    }
    let weekdays = 0;
    const dayMs = 86400000;
    for (let ms = priceMs + dayMs; ms <= todayMs; ms += dayMs) {
      const dow = new Date(ms).getUTCDay();
      if (dow !== 0 && dow !== 6) {
        weekdays += 1;
      }
    }
    return {
      isStale: weekdays > 1,
      tradingDaysLag: weekdays,
      reason: weekdays > 1 ? "逾 " + weekdays + " 個交易日未更新" : "1 個交易日內"
    };
  }

  /**
   * 計算各帳戶餘額（F3：餘額 ＝ 期初餘額 ＋ 該帳戶所有交易）
   * 內部採用有號淨值貢獻 signedMinor：
   * - 資產帳戶初始 signedMinor = +openingBalance
   * - 負債帳戶初始 signedMinor = -openingBalance（支出刷卡使 signedMinor 更負＝應付負債增加；轉帳繳卡費使 signedMinor 增加＝負債減少）
   */
  function computeAccountBalances(accounts, transactions, fxRatesMap) {
    const map = {};
    (accounts || []).forEach(function (acc) {
      const isLiab = isLiabilityAccountType(acc.type);
      const openMinor = Math.round(Math.abs(Number(acc.openingBalance) || 0));
      map[acc.id] = {
        account: acc,
        isLiability: isLiab,
        signedMinor: isLiab ? -openMinor : openMinor,
        txCount: 0
      };
    });

    (transactions || []).forEach(function (tx) {
      const amt = Math.round(Number(tx.amount) || 0);
      const fromEntry = tx.accountId ? map[tx.accountId] : null;

      if (tx.type === "expense") {
        if (fromEntry) {
          fromEntry.signedMinor -= Math.abs(amt);
          fromEntry.txCount += 1;
        }
      } else if (tx.type === "income") {
        if (fromEntry) {
          fromEntry.signedMinor += Math.abs(amt);
          fromEntry.txCount += 1;
        }
      } else if (tx.type === "adjust") {
        if (fromEntry) {
          fromEntry.signedMinor += amt;
          fromEntry.txCount += 1;
        }
      } else if (tx.type === "transfer") {
        const absAmt = Math.abs(amt);
        if (fromEntry) {
          fromEntry.signedMinor -= absAmt;
          fromEntry.txCount += 1;
        }
        const toEntry = tx.toAccountId ? map[tx.toAccountId] : null;
        if (toEntry) {
          const fromCur = (fromEntry && fromEntry.account.currency) || tx.currency || "TWD";
          const toCur = toEntry.account.currency || "TWD";
          let creditMinor = absAmt;
          if (fromCur !== toCur) {
            const twdVal = minorToTwd(absAmt, fromCur, fxRatesMap);
            if (toCur === "TWD") {
              creditMinor = twdVal;
            } else {
              const pairKey = toCur + "_TWD";
              const fxObj = (fxRatesMap && fxRatesMap[pairKey]) || DEFAULT_FX_RATES[pairKey];
              const rate = fxObj && Number(fxObj.rate) > 0 ? Number(fxObj.rate) : 1;
              creditMinor = Math.round((twdVal / rate) * getCurrencyScale(toCur));
            }
          }
          toEntry.signedMinor += creditMinor;
          toEntry.txCount += 1;
        }
      }
    });

    const results = [];
    Object.keys(map).forEach(function (id) {
      const item = map[id];
      const cur = item.account.currency || "TWD";
      const signedTwd = minorToTwd(item.signedMinor, cur, fxRatesMap) || 0;
      const rawDisplay = item.isLiability ? -item.signedMinor : item.signedMinor;
      const displayMinor = rawDisplay === 0 ? 0 : rawDisplay;
      results.push({
        id: id,
        account: item.account,
        isLiability: item.isLiability,
        signedMinor: item.signedMinor,
        displayMinor: displayMinor,
        signedTwd: signedTwd,
        assetTwd: signedTwd > 0 ? signedTwd : 0,
        liabilityTwd: signedTwd < 0 ? -signedTwd : 0,
        txCount: item.txCount
      });
    });

    return results;
  }

  /**
   * 計算月報（F1：轉帳與餘額調整不計入月報收支）
   */
  function computeMonthlyReport(transactions, targetMonthStr, categoriesMap, fxRatesMap) {
    const incomeByCat = {};
    const expenseByCat = {};
    let totalIncomeTwd = 0;
    let totalExpenseTwd = 0;
    let recordCount = 0;

    (transactions || []).forEach(function (tx) {
      const dStr = (tx.dateStr || "").slice(0, 7);
      if (dStr !== targetMonthStr) return;
      if (tx.type !== "expense" && tx.type !== "income") return;

      const amtTwd = minorToTwd(Math.abs(Math.round(Number(tx.amount) || 0)), tx.currency || "TWD", fxRatesMap);
      const catId = tx.categoryId || "uncategorized";
      recordCount += 1;

      if (tx.type === "income") {
        totalIncomeTwd += amtTwd;
        incomeByCat[catId] = (incomeByCat[catId] || 0) + amtTwd;
      } else {
        totalExpenseTwd += amtTwd;
        expenseByCat[catId] = (expenseByCat[catId] || 0) + amtTwd;
      }
    });

    const expenseBreakdown = Object.keys(expenseByCat)
      .map(function (catId) {
        const cat = categoriesMap && categoriesMap[catId];
        const amt = expenseByCat[catId];
        return {
          categoryId: catId,
          name: cat ? cat.name : "其他",
          icon: cat ? cat.icon : "🏷️",
          amountTwd: amt,
          pct: totalExpenseTwd > 0 ? (amt / totalExpenseTwd) * 100 : 0
        };
      })
      .sort(function (a, b) {
        return b.amountTwd - a.amountTwd;
      });

    return {
      month: targetMonthStr,
      incomeTwd: totalIncomeTwd,
      expenseTwd: totalExpenseTwd,
      netTwd: totalIncomeTwd - totalExpenseTwd,
      recordCount: recordCount,
      expenseBreakdown: expenseBreakdown
    };
  }

  /**
   * 求解 XIRR（資金加權年化報酬率）
   * 定義：\sum_{i=0}^{n} C_i / (1 + r)^((d_i - d_0)/365) = 0
   */
  function computeXirr(cashflows) {
    if (!Array.isArray(cashflows) || cashflows.length < 2) return null;

    const valid = cashflows
      .map(function (cf) {
        return {
          ms: parseDateUtcMs(cf.date),
          amount: Number(cf.amount) || 0
        };
      })
      .filter(function (cf) {
        return Number.isFinite(cf.ms) && Math.abs(cf.amount) > 0;
      })
      .sort(function (a, b) {
        return a.ms - b.ms;
      });

    if (valid.length < 2) return null;

    let hasPos = false;
    let hasNeg = false;
    valid.forEach(function (cf) {
      if (cf.amount > 0) hasPos = true;
      if (cf.amount < 0) hasNeg = true;
    });
    if (!hasPos || !hasNeg) return null;

    const d0 = valid[0].ms;
    const maxMs = valid[valid.length - 1].ms;
    if (maxMs - d0 < 86400000) {
      // 所有現金流落在同一天，無法計算年化報酬率
      return null;
    }

    const points = valid.map(function (cf) {
      return {
        t: (cf.ms - d0) / (365 * 86400000),
        c: cf.amount
      };
    });

    function npv(r) {
      if (r <= -1) return NaN;
      const base = 1 + r;
      let sum = 0;
      for (let i = 0; i < points.length; i++) {
        sum += points[i].c / Math.pow(base, points[i].t);
      }
      return sum;
    }

    function dNpv(r) {
      if (r <= -1) return NaN;
      const base = 1 + r;
      let sum = 0;
      for (let i = 0; i < points.length; i++) {
        if (points[i].t === 0) continue;
        sum -= (points[i].t * points[i].c) / Math.pow(base, points[i].t + 1);
      }
      return sum;
    }

    // 1. Newton-Raphson 快速收斂
    let r = 0.1;
    for (let iter = 0; iter < 80; iter++) {
      const f = npv(r);
      if (!Number.isFinite(f)) break;
      if (Math.abs(f) < 1e-7) return r;
      const df = dNpv(r);
      if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
      let nextR = r - f / df;
      if (nextR <= -0.9999) nextR = (r - 0.9999) / 2;
      if (nextR > 100) nextR = 100;
      if (Math.abs(nextR - r) < 1e-9 && Math.abs(npv(nextR)) < 1e-5) {
        return nextR;
      }
      r = nextR;
    }

    // 2. Bracketed Bisection 保底收斂（涵蓋 -99.99% ~ +10,000%）
    const grid = [-0.9999, -0.99, -0.9, -0.75, -0.5, -0.25, 0, 0.1, 0.25, 0.5, 1, 2, 5, 10, 50, 100];
    let lo = null;
    let hi = null;
    for (let i = 0; i < grid.length - 1; i++) {
      const f1 = npv(grid[i]);
      const f2 = npv(grid[i + 1]);
      if (Number.isFinite(f1) && Math.abs(f1) < 1e-8) return grid[i];
      if (Number.isFinite(f1) && Number.isFinite(f2) && f1 * f2 < 0) {
        lo = grid[i];
        hi = grid[i + 1];
        break;
      }
    }

    if (lo === null || hi === null) return null;

    let fLo = npv(lo);
    for (let iter = 0; iter < 120; iter++) {
      const mid = (lo + hi) / 2;
      const fMid = npv(mid);
      if (!Number.isFinite(fMid)) break;
      if (Math.abs(fMid) < 1e-8 || (hi - lo) / 2 < 1e-10) {
        return mid;
      }
      if (fLo * fMid <= 0) {
        hi = mid;
      } else {
        lo = mid;
        fLo = fMid;
      }
    }
    return (lo + hi) / 2;
  }

  function roundShares(val) {
    return Math.round(val * 1e6) / 1e6;
  }

  function inferAssetClass(symbol, explicitClass) {
    if (
      explicitClass === "etf" ||
      explicitClass === "stock" ||
      explicitClass === "bond" ||
      explicitClass === "crypto"
    ) {
      return explicitClass;
    }
    const s = String(symbol || "").trim().toUpperCase();
    if (/^(BTC|ETH|SOL|USDT|USDC|BNB|XRP|ADA|DOGE)$/.test(s)) return "crypto";
    if (/^00\d+B$/.test(s) || /^(TLT|BND|IEF|SHY|AGG|LQD|HYG)$/.test(s)) return "bond";
    return /^00/.test(s) ? "etf" : "stock";
  }

  /**
   * 計算投資組合與個別標的績效（F5：移動平均成本法 + XIRR + 報價日期檢核）
   */
  function computePortfolio(trades, marketPricesMap, todayStr, fxRatesMap) {
    const evalDate = todayStr || new Date().toISOString().slice(0, 10);
    const sidePriority = { buy: 1, stockDividend: 2, split: 3, sell: 4, cashDividend: 5 };
    const usdFxObj = (fxRatesMap && fxRatesMap.USD_TWD) || DEFAULT_FX_RATES.USD_TWD;
    const usdTwdRate = usdFxObj && Number(usdFxObj.rate) > 0 ? Number(usdFxObj.rate) : 32.5;

    const sortedTrades = (trades || []).slice().sort(function (a, b) {
      const da = (a.date || "").slice(0, 10);
      const db = (b.date || "").slice(0, 10);
      if (da !== db) return da < db ? -1 : 1;
      const pa = sidePriority[a.side] || 9;
      const pb = sidePriority[b.side] || 9;
      if (pa !== pb) return pa - pb;
      return String(a.id || "").localeCompare(String(b.id || ""));
    });

    const bySymbol = {};
    const portfolioCashflows = [];

    sortedTrades.forEach(function (tr) {
      const symbol = String(tr.symbol || "").trim().toUpperCase();
      if (!symbol) return;

      if (!bySymbol[symbol]) {
        bySymbol[symbol] = {
          symbol: symbol,
          name: tr.name || symbol,
          assetClass: inferAssetClass(symbol, tr.assetClass),
          currency: tr.currency === "USD" || tr.market === "US" ? "USD" : "TWD",
          shares: 0,
          totalCostTwd: 0,
          totalInvestedOutflowTwd: 0,
          realizedPnLTwd: 0,
          cashDividendTwd: 0,
          lastTradePrice: 0,
          lastTradeDate: tr.date,
          cashflows: [],
          tradeLogs: []
        };
      }

      const h = bySymbol[symbol];
      if (tr.name) h.name = tr.name;
      if (tr.currency === "USD" || tr.market === "US") h.currency = "USD";
      if (tr.date && tr.date > h.lastTradeDate) h.lastTradeDate = tr.date;

      const qty = Number(tr.quantity) || 0;
      const price = Number(tr.price) || 0;
      const isUsd = h.currency === "USD";
      const fxMult = isUsd ? usdTwdRate : 1;
      const fee = Math.max(0, Math.round((Number(tr.fee) || 0) * fxMult));
      const tax = Math.max(0, Math.round((Number(tr.tax) || 0) * fxMult));
      const dateStr = (tr.date || evalDate).slice(0, 10);

      if (tr.side === "buy" && qty > 0) {
        const gross = Math.round(qty * price * fxMult);
        const outflow = gross + fee + tax;
        h.shares = roundShares(h.shares + qty);
        h.totalCostTwd += outflow;
        h.totalInvestedOutflowTwd += outflow;
        if (price > 0) h.lastTradePrice = price;

        const cf = {
          date: dateStr,
          amount: -outflow,
          symbol: symbol,
          label:
            "買進 " +
            symbol +
            " " +
            qty +
            " 股 @ " +
            price +
            (isUsd ? " USD" : "") +
            "（含費稅 " +
            (fee + tax) +
            "）"
        };
        h.cashflows.push(cf);
        portfolioCashflows.push(cf);
        h.tradeLogs.push({ trade: tr, cashflow: -outflow, postShares: h.shares, postCost: h.totalCostTwd });
      } else if (tr.side === "sell" && qty > 0) {
        const sellQty = Math.min(qty, h.shares > 0 ? h.shares : qty);
        const gross = Math.round(sellQty * price * fxMult);
        const netProceeds = gross - fee - tax;
        let costOfSold = 0;
        if (h.shares > 0) {
          costOfSold = sellQty >= h.shares ? h.totalCostTwd : Math.round(h.totalCostTwd * (sellQty / h.shares));
          h.shares = roundShares(Math.max(0, h.shares - sellQty));
          h.totalCostTwd = Math.max(0, h.totalCostTwd - costOfSold);
        }
        const realized = netProceeds - costOfSold;
        h.realizedPnLTwd += realized;
        if (price > 0) h.lastTradePrice = price;

        const cf = {
          date: dateStr,
          amount: netProceeds,
          symbol: symbol,
          label:
            "賣出 " +
            symbol +
            " " +
            sellQty +
            " 股 @ " +
            price +
            "（淨收 " +
            netProceeds +
            "，結轉成本 " +
            costOfSold +
            "，已實現 " +
            (realized >= 0 ? "+" : "") +
            realized +
            "）"
        };
        h.cashflows.push(cf);
        portfolioCashflows.push(cf);
        h.tradeLogs.push({
          trade: tr,
          cashflow: netProceeds,
          costOfSold: costOfSold,
          realized: realized,
          postShares: h.shares,
          postCost: h.totalCostTwd
        });
      } else if (tr.side === "cashDividend") {
        const factor = qty > 0 ? qty : 1;
        const grossDiv = Math.round(factor * price * fxMult);
        const netDiv = grossDiv - fee - tax;
        h.cashDividendTwd += netDiv;

        const cf = {
          date: dateStr,
          amount: netDiv,
          symbol: symbol,
          label: "現金股利 " + symbol + " 實領 " + netDiv + " 元"
        };
        h.cashflows.push(cf);
        portfolioCashflows.push(cf);
        h.tradeLogs.push({ trade: tr, cashflow: netDiv, postShares: h.shares, postCost: h.totalCostTwd });
      } else if (tr.side === "stockDividend" && qty > 0) {
        h.shares = roundShares(h.shares + qty);
        h.tradeLogs.push({ trade: tr, cashflow: 0, postShares: h.shares, postCost: h.totalCostTwd });
      } else if (tr.side === "split" && qty > 0) {
        h.shares = roundShares(h.shares * qty);
        if (h.lastTradePrice > 0) {
          h.lastTradePrice = Math.round((h.lastTradePrice / qty) * 10000) / 10000;
        }
        h.tradeLogs.push({ trade: tr, cashflow: 0, postShares: h.shares, postCost: h.totalCostTwd });
      }
    });

    const holdings = [];
    let totalMarketValueTwd = 0;
    let totalOpenCostTwd = 0;
    let totalInvestedOutflowTwd = 0;
    let totalUnrealizedPnLTwd = 0;
    let totalRealizedPnLTwd = 0;
    let totalCashDividendTwd = 0;
    let staleCount = 0;

    Object.keys(bySymbol)
      .sort()
      .forEach(function (symbol) {
        const h = bySymbol[symbol];
        const quote = marketPricesMap && marketPricesMap[symbol];
        const hasOfficialQuote = Boolean(quote && Number(quote.close) > 0);
        const closePrice = hasOfficialQuote ? Number(quote.close) : h.lastTradePrice;
        const priceDate = hasOfficialQuote ? quote.priceDate : null;
        const priceSource = hasOfficialQuote
          ? quote.source || "TWSE/TPEx"
          : h.shares > 0
          ? "尚無雲端收盤價（暫以最近成交價估算）"
          : "--";

        const freshness = h.shares > 0 ? evaluateQuoteFreshness(priceDate, evalDate) : { isStale: false, reason: "已出清" };
        if (h.shares > 0 && freshness.isStale) {
          staleCount += 1;
        }

        const isUsd = h.currency === "USD";
        const fxMult = isUsd ? usdTwdRate : 1;
        const marketValueTwd = h.shares > 0 ? Math.round(h.shares * closePrice * fxMult) : 0;
        const avgCost = h.shares > 0 ? h.totalCostTwd / h.shares : 0;
        const unrealizedPnLTwd = h.shares > 0 ? marketValueTwd - h.totalCostTwd : 0;
        const unrealizedPct = h.totalCostTwd > 0 ? (unrealizedPnLTwd / h.totalCostTwd) * 100 : 0;
        const totalPnLTwd = unrealizedPnLTwd + h.realizedPnLTwd + h.cashDividendTwd;
        const totalReturnPct =
          h.totalInvestedOutflowTwd > 0 ? (totalPnLTwd / h.totalInvestedOutflowTwd) * 100 : 0;

        const symbolCfs = h.cashflows.slice();
        const terminalDate =
          priceDate && priceDate > evalDate
            ? priceDate
            : h.lastTradeDate && h.lastTradeDate > evalDate
            ? h.lastTradeDate
            : evalDate;

        if (h.shares > 0 && marketValueTwd > 0) {
          const termCf = {
            date: terminalDate,
            amount: marketValueTwd,
            symbol: symbol,
            isTerminal: true,
            label: "期末持股估值 " + symbol + "（" + h.shares + " 股 × 收盤價 " + closePrice + "）"
          };
          symbolCfs.push(termCf);
          portfolioCashflows.push(termCf);
        }

        const xirrDecimal = computeXirr(symbolCfs);

        totalMarketValueTwd += marketValueTwd;
        totalOpenCostTwd += h.totalCostTwd;
        totalInvestedOutflowTwd += h.totalInvestedOutflowTwd;
        totalUnrealizedPnLTwd += unrealizedPnLTwd;
        totalRealizedPnLTwd += h.realizedPnLTwd;
        totalCashDividendTwd += h.cashDividendTwd;

        holdings.push({
          symbol: symbol,
          name: h.name,
          assetClass: h.assetClass,
          shares: h.shares,
          avgCost: avgCost,
          totalCostTwd: h.totalCostTwd,
          totalInvestedOutflowTwd: h.totalInvestedOutflowTwd,
          closePrice: closePrice,
          hasOfficialQuote: hasOfficialQuote,
          priceDate: priceDate,
          priceSource: priceSource,
          isStale: freshness.isStale,
          staleReason: freshness.reason,
          marketValueTwd: marketValueTwd,
          unrealizedPnLTwd: unrealizedPnLTwd,
          unrealizedPct: unrealizedPct,
          realizedPnLTwd: h.realizedPnLTwd,
          cashDividendTwd: h.cashDividendTwd,
          totalPnLTwd: totalPnLTwd,
          totalReturnPct: totalReturnPct,
          xirr: xirrDecimal,
          xirrPct: xirrDecimal !== null ? xirrDecimal * 100 : null,
          cashflows: symbolCfs,
          tradeLogs: h.tradeLogs
        });
      });

    const portfolioTotalPnLTwd = totalUnrealizedPnLTwd + totalRealizedPnLTwd + totalCashDividendTwd;
    const portfolioTotalReturnPct =
      totalInvestedOutflowTwd > 0 ? (portfolioTotalPnLTwd / totalInvestedOutflowTwd) * 100 : 0;
    const portfolioUnrealizedPct =
      totalOpenCostTwd > 0 ? (totalUnrealizedPnLTwd / totalOpenCostTwd) * 100 : 0;
    const portfolioXirr = computeXirr(portfolioCashflows);

    return {
      evalDate: evalDate,
      holdings: holdings,
      openHoldings: holdings.filter(function (h) {
        return h.shares > 0;
      }),
      totalMarketValueTwd: totalMarketValueTwd,
      totalOpenCostTwd: totalOpenCostTwd,
      totalInvestedOutflowTwd: totalInvestedOutflowTwd,
      totalUnrealizedPnLTwd: totalUnrealizedPnLTwd,
      portfolioUnrealizedPct: portfolioUnrealizedPct,
      totalRealizedPnLTwd: totalRealizedPnLTwd,
      totalCashDividendTwd: totalCashDividendTwd,
      totalPnLTwd: portfolioTotalPnLTwd,
      totalReturnPct: portfolioTotalReturnPct,
      xirr: portfolioXirr,
      xirrPct: portfolioXirr !== null ? portfolioXirr * 100 : null,
      staleHoldingsCount: staleCount,
      cashflows: portfolioCashflows
    };
  }

  /**
   * 計算資產配置與再平衡建議（F4：4 大維度 + 偏離度 + 再平衡買賣金額）
   */
  function computeAssetAllocation(accountBalances, manualAssets, portfolioSummary, targetConfig) {
    const classBuckets = {
      equity: { key: "equity", label: "股票與 ETF", amountTwd: 0 },
      bond: { key: "bond", label: "債券／債券 ETF", amountTwd: 0 },
      crypto: { key: "crypto", label: "加密貨幣", amountTwd: 0 },
      cash: { key: "cash", label: "現金與台幣存款", amountTwd: 0 },
      fx: { key: "fx", label: "外幣存款與外幣資產", amountTwd: 0 },
      other: { key: "other", label: "儲蓄險／不動產／其他", amountTwd: 0 }
    };

    const currencyBuckets = {};
    const marketBuckets = {
      tw_stock: { key: "tw_stock", label: "台股個股", amountTwd: 0 },
      tw_etf: { key: "tw_etf", label: "台灣 ETF", amountTwd: 0 },
      bond_market: { key: "bond_market", label: "債券市場", amountTwd: 0 },
      crypto_market: { key: "crypto_market", label: "加密貨幣市場", amountTwd: 0 },
      domestic_cash: { key: "domestic_cash", label: "國內現金與存款", amountTwd: 0 },
      fx_overseas: { key: "fx_overseas", label: "外幣資產", amountTwd: 0 },
      manual_other: { key: "manual_other", label: "儲蓄險／不動產／其他", amountTwd: 0 }
    };
    const horizonBuckets = {
      short: { key: "short", label: "短期（1 年內）", amountTwd: 0 },
      mid: { key: "mid", label: "中期（1–5 年）", amountTwd: 0 },
      long: { key: "long", label: "長期（5 年以上）", amountTwd: 0 }
    };

    let grossAssetsTwd = 0;
    let totalLiabilitiesTwd = 0;

    (accountBalances || []).forEach(function (ab) {
      const acc = ab.account;
      if (acc.archived || acc.includeInNetWorth === false) return;

      if (ab.liabilityTwd > 0) {
        totalLiabilitiesTwd += ab.liabilityTwd;
      }
      if (ab.assetTwd > 0) {
        grossAssetsTwd += ab.assetTwd;
        const cur = acc.currency || "TWD";
        currencyBuckets[cur] = (currencyBuckets[cur] || 0) + ab.assetTwd;

        const hz = horizonBuckets[acc.horizon] ? acc.horizon : "short";
        horizonBuckets[hz].amountTwd += ab.assetTwd;

        if (acc.type === "crypto_wallet") {
          classBuckets.crypto.amountTwd += ab.assetTwd;
          marketBuckets.crypto_market.amountTwd += ab.assetTwd;
        } else if (cur !== "TWD" || acc.type === "fx") {
          classBuckets.fx.amountTwd += ab.assetTwd;
          marketBuckets.fx_overseas.amountTwd += ab.assetTwd;
        } else {
          classBuckets.cash.amountTwd += ab.assetTwd;
          marketBuckets.domestic_cash.amountTwd += ab.assetTwd;
        }
      }
    });

    (manualAssets || []).forEach(function (ma) {
      const valTwd = Math.max(0, Math.round(Number(ma.value) || 0));
      if (valTwd <= 0) return;
      grossAssetsTwd += valTwd;
      if (ma.type === "bond") {
        classBuckets.bond.amountTwd += valTwd;
        marketBuckets.bond_market.amountTwd += valTwd;
      } else if (ma.type === "crypto") {
        classBuckets.crypto.amountTwd += valTwd;
        marketBuckets.crypto_market.amountTwd += valTwd;
      } else {
        classBuckets.other.amountTwd += valTwd;
        marketBuckets.manual_other.amountTwd += valTwd;
      }
      currencyBuckets.TWD = (currencyBuckets.TWD || 0) + valTwd;
      const hz = horizonBuckets[ma.horizon] ? ma.horizon : "long";
      horizonBuckets[hz].amountTwd += valTwd;
    });

    const openHoldings = (portfolioSummary && portfolioSummary.openHoldings) || [];
    openHoldings.forEach(function (h) {
      if (h.marketValueTwd <= 0) return;
      grossAssetsTwd += h.marketValueTwd;
      if (h.assetClass === "bond") {
        classBuckets.bond.amountTwd += h.marketValueTwd;
        marketBuckets.bond_market.amountTwd += h.marketValueTwd;
      } else if (h.assetClass === "crypto") {
        classBuckets.crypto.amountTwd += h.marketValueTwd;
        marketBuckets.crypto_market.amountTwd += h.marketValueTwd;
      } else {
        classBuckets.equity.amountTwd += h.marketValueTwd;
        if (h.assetClass === "etf") {
          marketBuckets.tw_etf.amountTwd += h.marketValueTwd;
        } else {
          marketBuckets.tw_stock.amountTwd += h.marketValueTwd;
        }
      }
      currencyBuckets.TWD = (currencyBuckets.TWD || 0) + h.marketValueTwd;
      horizonBuckets.long.amountTwd += h.marketValueTwd;
    });

    const targets = (targetConfig && targetConfig.targets) || {
      equity: 50,
      bond: 15,
      crypto: 5,
      cash: 15,
      fx: 5,
      other: 10
    };
    const driftThreshold =
      targetConfig && Number(targetConfig.driftThreshold) > 0
        ? Number(targetConfig.driftThreshold)
        : 5;

    const rebalanceRows = ["equity", "bond", "crypto", "cash", "fx", "other"].map(function (key) {
      const b = classBuckets[key];
      const targetPct = Number(targets[key]) || 0;
      const actualPct = grossAssetsTwd > 0 ? (b.amountTwd / grossAssetsTwd) * 100 : 0;
      const driftPct = actualPct - targetPct;
      const targetAmountTwd = Math.round((grossAssetsTwd * targetPct) / 100);
      const rebalanceDeltaTwd = targetAmountTwd - b.amountTwd;
      return {
        key: key,
        label: b.label,
        amountTwd: b.amountTwd,
        actualPct: actualPct,
        targetPct: targetPct,
        driftPct: driftPct,
        targetAmountTwd: targetAmountTwd,
        rebalanceDeltaTwd: rebalanceDeltaTwd,
        exceedsThreshold: grossAssetsTwd > 0 && Math.abs(driftPct) >= driftThreshold
      };
    });

    function formatDimensionList(objMap, isRawCurrency) {
      const keys = Object.keys(objMap);
      return keys
        .map(function (k) {
          const amt = isRawCurrency ? objMap[k] : objMap[k].amountTwd;
          const label = isRawCurrency ? k : objMap[k].label;
          return {
            key: k,
            label: label,
            amountTwd: amt,
            pct: grossAssetsTwd > 0 ? (amt / grossAssetsTwd) * 100 : 0
          };
        })
        .filter(function (row) {
          return row.amountTwd > 0;
        })
        .sort(function (a, b) {
          return b.amountTwd - a.amountTwd;
        });
    }

    return {
      grossAssetsTwd: grossAssetsTwd,
      totalLiabilitiesTwd: totalLiabilitiesTwd,
      netWorthTwd: grossAssetsTwd - totalLiabilitiesTwd,
      driftThreshold: driftThreshold,
      rebalanceRows: rebalanceRows,
      driftedRows: rebalanceRows.filter(function (r) {
        return r.exceedsThreshold;
      }),
      dimensions: {
        class: formatDimensionList(classBuckets, false),
        currency: formatDimensionList(currencyBuckets, true),
        market: formatDimensionList(marketBuckets, false),
        horizon: formatDimensionList(horizonBuckets, false)
      }
    };
  }

  /**
   * 計算當月預算與分類使用率（F9：支援上月剩餘滾入、80% 警告與 100% 超支提醒）
   */
  function computeBudgetStatus(budgetConfig, prevBudgetConfig, currentMonthRep, prevMonthRep, categories) {
    const cfg = budgetConfig || { total: 0, byCategory: {}, rollover: false };
    const baseTotal = Math.max(0, Math.round(Number(cfg.total) || 0));
    let rolloverBonus = 0;

    if (cfg.rollover && prevBudgetConfig && Number(prevBudgetConfig.total) > 0 && prevMonthRep) {
      const prevRemain = Math.round(Number(prevBudgetConfig.total)) - (prevMonthRep.expenseTwd || 0);
      if (prevRemain > 0) rolloverBonus = prevRemain;
    }

    const effectiveTotal = baseTotal + rolloverBonus;
    const spentTotal = currentMonthRep ? currentMonthRep.expenseTwd : 0;
    const totalPct = effectiveTotal > 0 ? (spentTotal / effectiveTotal) * 100 : 0;

    const spentByCat = {};
    ((currentMonthRep && currentMonthRep.expenseBreakdown) || []).forEach(function (item) {
      spentByCat[item.categoryId] = item.amountTwd;
    });

    const byCatMap = cfg.byCategory || {};
    const categoryRows = (categories || [])
      .filter(function (c) {
        return c.kind === "expense" && !c.archived;
      })
      .map(function (c) {
        const limit = Math.max(0, Math.round(Number(byCatMap[c.id]) || 0));
        const spent = spentByCat[c.id] || 0;
        const pct = limit > 0 ? (spent / limit) * 100 : 0;
        return {
          categoryId: c.id,
          name: c.name,
          icon: c.icon || "🏷️",
          limitTwd: limit,
          spentTwd: spent,
          remainingTwd: limit - spent,
          pct: pct,
          level: limit > 0 ? (pct >= 100 ? "over" : pct >= 80 ? "warn" : "ok") : "unset"
        };
      });

    return {
      baseTotalTwd: baseTotal,
      rolloverBonusTwd: rolloverBonus,
      effectiveTotalTwd: effectiveTotal,
      spentTotalTwd: spentTotal,
      remainingTotalTwd: effectiveTotal - spentTotal,
      totalPct: totalPct,
      totalLevel: effectiveTotal > 0 ? (totalPct >= 100 ? "over" : totalPct >= 80 ? "warn" : "ok") : "unset",
      categoryRows: categoryRows,
      alertCategories: categoryRows.filter(function (r) {
        return r.level === "warn" || r.level === "over";
      })
    };
  }

  /**
   * 計算理財目標進度與每月需存金額（F8）
   */
  function computeGoalProgress(goals, accountBalances, todayStr) {
    const balanceMap = {};
    (accountBalances || []).forEach(function (ab) {
      balanceMap[ab.id] = Math.max(0, ab.signedTwd || 0);
    });

    const todayDate = new Date((todayStr || new Date().toISOString().slice(0, 10)) + "T00:00:00Z");

    return (goals || []).map(function (g) {
      const accIds = Array.isArray(g.accountIds) ? g.accountIds : [];
      const currentTwd = accIds.reduce(function (sum, id) {
        return sum + (balanceMap[id] || 0);
      }, 0);
      const targetTwd = Math.max(1, Math.round(Number(g.targetAmount) || 0));
      const pct = Math.min(100, (currentTwd / targetTwd) * 100);
      const shortfallTwd = Math.max(0, targetTwd - currentTwd);

      let monthsLeft = 1;
      if (g.deadline) {
        const dl = new Date(g.deadline.slice(0, 10) + "T00:00:00Z");
        if (Number.isFinite(dl.getTime())) {
          const diffDays = Math.max(1, (dl.getTime() - todayDate.getTime()) / 86400000);
          monthsLeft = Math.max(1, Math.ceil(diffDays / 30.4375));
        }
      }
      const monthlyRequiredTwd = shortfallTwd > 0 ? Math.ceil(shortfallTwd / monthsLeft) : 0;

      return {
        id: g.id,
        name: g.name,
        horizon: g.horizon || "mid",
        deadline: g.deadline || "",
        accountIds: accIds,
        targetTwd: targetTwd,
        currentTwd: currentTwd,
        shortfallTwd: shortfallTwd,
        pct: pct,
        monthsLeft: monthsLeft,
        monthlyRequiredTwd: monthlyRequiredTwd,
        achieved: currentTwd >= targetTwd
      };
    });
  }

  /**
   * 計算財務健檢與風險指標（F6 / F7：緊急預備金月數、持股集中度、最大回撤與波動度）
   */
  function computeRiskInsights(accountBalances, transactions, portfolio, snapshots, fxRatesMap, todayStr, concentrationThresholdPct) {
    const threshold = Number(concentrationThresholdPct) > 0 ? Number(concentrationThresholdPct) : 20;

    // 1. 緊急預備金月數 = 現金與活存總額 / 近 6 個月平均月支出
    let liquidCashTwd = 0;
    (accountBalances || []).forEach(function (ab) {
      const acc = ab.account;
      if (acc.archived || acc.includeInNetWorth === false) return;
      if (acc.type === "cash" || acc.type === "checking") {
        liquidCashTwd += Math.max(0, ab.assetTwd || 0);
      }
    });

    const curMonth = (todayStr || new Date().toISOString().slice(0, 10)).slice(0, 7);
    const curY = Number(curMonth.slice(0, 4));
    const curM = Number(curMonth.slice(5, 7));
    const recent6Months = new Set();
    for (let i = 0; i < 6; i++) {
      const d = new Date(Date.UTC(curY, curM - 1 - i, 1));
      recent6Months.add(d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0"));
    }

    const monthlyExpenses = {};
    (transactions || []).forEach(function (tx) {
      if (tx.type !== "expense") return;
      const ym = (tx.dateStr || "").slice(0, 7);
      if (!recent6Months.has(ym)) return;
      const amtTwd = minorToTwd(Math.abs(Math.round(Number(tx.amount) || 0)), tx.currency || "TWD", fxRatesMap);
      monthlyExpenses[ym] = (monthlyExpenses[ym] || 0) + amtTwd;
    });

    const activeMonthsCount = Object.keys(monthlyExpenses).length;
    const total6mExp = Object.keys(monthlyExpenses).reduce(function (s, k) {
      return s + monthlyExpenses[k];
    }, 0);
    const avgMonthlyExpenseTwd = activeMonthsCount > 0 ? Math.round(total6mExp / activeMonthsCount) : 0;
    const emergencyMonths = avgMonthlyExpenseTwd > 0 ? liquidCashTwd / avgMonthlyExpenseTwd : null;

    // 2. 單一標的集中度
    const totalMv = (portfolio && portfolio.totalMarketValueTwd) || 0;
    const concentrations = ((portfolio && portfolio.openHoldings) || [])
      .map(function (h) {
        const sharePct = totalMv > 0 ? (h.marketValueTwd / totalMv) * 100 : 0;
        return {
          symbol: h.symbol,
          name: h.name,
          marketValueTwd: h.marketValueTwd,
          sharePct: sharePct,
          exceeds: sharePct > threshold
        };
      })
      .sort(function (a, b) {
        return b.sharePct - a.sharePct;
      });

    // 3. 最大回撤 (Max Drawdown) 與波動度（依淨值快照）
    const orderedSnaps = (snapshots || [])
      .slice()
      .sort(function (a, b) {
        return String(a.id).localeCompare(String(b.id));
      })
      .filter(function (s) {
        return Number(s.netWorth) > 0;
      });

    let maxDrawdownPct = null;
    let annualizedVolPct = null;

    if (orderedSnaps.length >= 2) {
      let peak = Number(orderedSnaps[0].netWorth);
      let mdd = 0;
      const returns = [];
      for (let i = 1; i < orderedSnaps.length; i++) {
        const val = Number(orderedSnaps[i].netWorth);
        const prev = Number(orderedSnaps[i - 1].netWorth);
        if (val > peak) peak = val;
        if (peak > 0) {
          const dd = ((peak - val) / peak) * 100;
          if (dd > mdd) mdd = dd;
        }
        if (prev > 0) {
          returns.push((val - prev) / prev);
        }
      }
      maxDrawdownPct = mdd;
      if (returns.length >= 2) {
        const mean = returns.reduce(function (s, r) { return s + r; }, 0) / returns.length;
        const variance =
          returns.reduce(function (s, r) { return s + Math.pow(r - mean, 2); }, 0) / (returns.length - 1);
        annualizedVolPct = Math.sqrt(variance) * Math.sqrt(252) * 100;
      }
    }

    return {
      liquidCashTwd: liquidCashTwd,
      avgMonthlyExpenseTwd: avgMonthlyExpenseTwd,
      activeExpenseMonths: activeMonthsCount,
      emergencyMonths: emergencyMonths,
      concentrationThresholdPct: threshold,
      concentrations: concentrations,
      concentratedAlerts: concentrations.filter(function (c) {
        return c.exceeds;
      }),
      maxDrawdownPct: maxDrawdownPct,
      annualizedVolPct: annualizedVolPct,
      snapshotCount: orderedSnaps.length
    };
  }

  /**
   * 未來 1–30 年財務複利三情境試算（F10）
   */
  function computeFutureProjection(currentNetWorthTwd, monthlySavingsTwd, baseAnnualRatePct, inflationPct, years) {
    const horizonYears = Math.min(30, Math.max(1, Math.round(Number(years) || 10)));
    const baseRate = Number(baseAnnualRatePct);
    const infl = (Number(inflationPct) || 0) / 100;
    const nw0 = Math.round(Number(currentNetWorthTwd) || 0);
    const monthly = Math.round(Number(monthlySavingsTwd) || 0);

    // 保守、中性、樂觀三種年化報酬率（預設基準即為保守/中性可調，保守 = base - 2%、中性 = base、樂觀 = base + 2%）
    const rates = {
      conservative: (baseRate - 2) / 100,
      neutral: baseRate / 100,
      optimistic: (baseRate + 2) / 100
    };

    function simulatePath(annualR) {
      const series = [nw0];
      let bal = nw0;
      const monthlyR = Math.pow(1 + annualR, 1 / 12) - 1;
      for (let y = 1; y <= horizonYears; y++) {
        for (let m = 0; m < 12; m++) {
          bal = bal * (1 + monthlyR) + monthly;
        }
        // 折合實質購買力（扣除通膨）
        const realBal = Math.round(bal / Math.pow(1 + infl, y));
        series.push(realBal);
      }
      return series;
    }

    const yearLabels = [];
    for (let y = 0; y <= horizonYears; y++) {
      yearLabels.push("第 " + y + " 年");
    }

    const conservative = simulatePath(rates.conservative);
    const neutral = simulatePath(rates.neutral);
    const optimistic = simulatePath(rates.optimistic);

    return {
      years: horizonYears,
      yearLabels: yearLabels,
      conservative: conservative,
      neutral: neutral,
      optimistic: optimistic,
      endConservativeTwd: conservative[conservative.length - 1],
      endNeutralTwd: neutral[neutral.length - 1],
      endOptimisticTwd: optimistic[optimistic.length - 1]
    };
  }

  /**
   * 計算指定年度的 1–12 月股利日曆與平均每月被動現金流
   */
  function computeDividendCalendar(trades, targetYear) {
    const yearStr = String(targetYear || new Date().getFullYear());
    const months = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const bySymbol = {};
    let totalTwd = 0;

    (trades || []).forEach(function (tr) {
      if (tr.side !== "cashDividend") return;
      const dStr = (tr.date || "").slice(0, 10);
      if (dStr.slice(0, 4) !== yearStr) return;
      const mIdx = Number(dStr.slice(5, 7)) - 1;
      if (mIdx < 0 || mIdx > 11) return;

      const qty = Number(tr.quantity) > 0 ? Number(tr.quantity) : 1;
      const price = Number(tr.price) || 0;
      const fee = Math.max(0, Math.round(Number(tr.fee) || 0));
      const tax = Math.max(0, Math.round(Number(tr.tax) || 0));
      const netDiv = Math.max(0, Math.round(qty * price) - fee - tax);

      months[mIdx] += netDiv;
      totalTwd += netDiv;

      const sym = String(tr.symbol || "").trim().toUpperCase();
      if (!bySymbol[sym]) {
        bySymbol[sym] = { symbol: sym, name: tr.name || sym, totalTwd: 0 };
      }
      bySymbol[sym].totalTwd += netDiv;
    });

    const topContributors = Object.keys(bySymbol)
      .map(function (k) {
        return bySymbol[k];
      })
      .sort(function (a, b) {
        return b.totalTwd - a.totalTwd;
      });

    return {
      year: yearStr,
      monthlyTwd: months,
      totalTwd: totalTwd,
      monthlyAverageTwd: Math.round(totalTwd / 12),
      topContributors: topContributors
    };
  }

  /**
   * 計算信用卡本期未出帳消費與距離結帳日／繳款日天數
   */
  function computeCreditCardCycles(accountBalances, transactions, todayStr) {
    const today = todayStr || new Date().toISOString().slice(0, 10);
    const todayMs = parseDateUtcMs(today);
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7)); // 1..12
    const d = Number(today.slice(8, 10));

    function daysUntilDayOfMonth(targetDay) {
      if (!targetDay || targetDay < 1 || targetDay > 28) return null;
      let targetMs = Date.UTC(y, m - 1, targetDay);
      if (targetMs < todayMs) {
        targetMs = Date.UTC(y, m, targetDay);
      }
      return Math.round((targetMs - todayMs) / 86400000);
    }

    function lastBillingDateStr(billingDay) {
      if (!billingDay || billingDay < 1 || billingDay > 28) return null;
      let billDate = new Date(Date.UTC(y, m - 1, billingDay));
      if (d < billingDay) {
        billDate = new Date(Date.UTC(y, m - 2, billingDay));
      }
      return billDate.toISOString().slice(0, 10);
    }

    return (accountBalances || [])
      .filter(function (ab) {
        return ab.account.type === "credit_card" && !ab.account.archived;
      })
      .map(function (ab) {
        const acc = ab.account;
        const billingDay = Number(acc.billingDay) || 0;
        const dueDay = Number(acc.dueDay) || 0;
        const lastBillStr = lastBillingDateStr(billingDay);
        let unbilledSpentTwd = 0;

        if (lastBillStr) {
          (transactions || []).forEach(function (tx) {
            if (tx.accountId !== acc.id || tx.type !== "expense") return;
            const txDate = (tx.dateStr || "").slice(0, 10);
            if (txDate > lastBillStr && txDate <= today) {
              unbilledSpentTwd += Math.abs(Math.round(Number(tx.amount) || 0));
            }
          });
        }

        const daysToBill = daysUntilDayOfMonth(billingDay);
        const daysToDue = daysUntilDayOfMonth(dueDay);
        const payableTwd = Math.max(0, ab.liabilityTwd || 0);
        const isDueSoon = daysToDue !== null && daysToDue <= 5 && payableTwd > 0;

        return {
          accountId: acc.id,
          name: acc.name,
          billingDay: billingDay,
          dueDay: dueDay,
          lastBillingDateStr: lastBillStr,
          unbilledSpentTwd: unbilledSpentTwd,
          payableTwd: payableTwd,
          daysToBill: daysToBill,
          daysToDue: daysToDue,
          isDueSoon: isDueSoon
        };
      });
  }

  /**
   * 計算銀行帳戶每月免費跨轉剩餘次數（永豐 DAWHO 概念）
   */
  function computeAccountFreeTransfers(accounts, transactions, targetMonthStr) {
    const ym = targetMonthStr || new Date().toISOString().slice(0, 7);
    const usedMap = {};
    (transactions || []).forEach(function (tx) {
      if (tx.type !== "transfer") return;
      if ((tx.dateStr || "").slice(0, 7) !== ym) return;
      if (tx.accountId) {
        usedMap[tx.accountId] = (usedMap[tx.accountId] || 0) + 1;
      }
    });

    const result = {};
    (accounts || []).forEach(function (acc) {
      const quota = Math.max(0, Math.round(Number(acc.freeTransferQuota) || 0));
      if (quota > 0) {
        const used = usedMap[acc.id] || 0;
        result[acc.id] = {
          quota: quota,
          used: used,
          remaining: Math.max(0, quota - used)
        };
      }
    });
    return result;
  }

  /**
   * 計算信用卡本月預估累積刷卡回饋（國泰 CUBE 概念）
   */
  function computeCardCashbackSummary(accounts, transactions, targetMonthStr) {
    const ym = targetMonthStr || new Date().toISOString().slice(0, 7);
    const spentMap = {};
    (transactions || []).forEach(function (tx) {
      if (tx.type !== "expense") return;
      if ((tx.dateStr || "").slice(0, 7) !== ym) return;
      if (tx.accountId) {
        spentMap[tx.accountId] = (spentMap[tx.accountId] || 0) + Math.abs(Math.round(Number(tx.amount) || 0));
      }
    });

    let totalCashbackTwd = 0;
    const byAccount = {};

    (accounts || []).forEach(function (acc) {
      if (acc.type !== "credit_card" || acc.archived) return;
      const ratePct = Number(acc.cashbackRate) || 0;
      if (ratePct <= 0) return;
      const spentTwd = spentMap[acc.id] || 0;
      const rawReward = Math.round((spentTwd * ratePct) / 100);
      const cap = Number(acc.cashbackCap) > 0 ? Math.round(Number(acc.cashbackCap)) : Infinity;
      const rewardTwd = Math.min(rawReward, cap);
      totalCashbackTwd += rewardTwd;
      byAccount[acc.id] = {
        accountId: acc.id,
        name: acc.name,
        ratePct: ratePct,
        capTwd: Number.isFinite(cap) ? cap : null,
        spentTwd: spentTwd,
        rewardTwd: rewardTwd
      };
    });

    return {
      month: ym,
      totalCashbackTwd: totalCashbackTwd,
      byAccount: byAccount
    };
  }

  /**
   * 計算連續記帳天數（Streak）與本月累計記帳天數（一銀 iLEO 打卡概念）
   */
  function computeLoggingStreak(transactions, todayStr) {
    const today = todayStr || new Date().toISOString().slice(0, 10);
    const curMonth = today.slice(0, 7);
    const dateSet = new Set();
    const monthDateSet = new Set();

    (transactions || []).forEach(function (tx) {
      const dStr = (tx.dateStr || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return;
      dateSet.add(dStr);
      if (dStr.slice(0, 7) === curMonth) {
        monthDateSet.add(dStr);
      }
    });

    let streak = 0;
    let cursorMs = parseDateUtcMs(today);
    if (Number.isFinite(cursorMs)) {
      const todayKey = new Date(cursorMs).toISOString().slice(0, 10);
      // 若今日尚未記帳，從昨天開始計算連續天數，不立即歸零
      if (!dateSet.has(todayKey)) {
        cursorMs -= 86400000;
      }
      while (dateSet.has(new Date(cursorMs).toISOString().slice(0, 10))) {
        streak += 1;
        cursorMs -= 86400000;
      }
    }

    return {
      streakDays: streak,
      monthActiveDays: monthDateSet.size,
      loggedToday: dateSet.has(today)
    };
  }

  /**
   * 計算技術指標與市場風險指標（借鏡 LiveMonitor 工程邏輯：SMA20/60、Wilder RSI14、MACD 12/26/9、ATR14、VaR95、MDD、年化波動度）
   * @param {Array} klines [{ time, open, high, low, close, volume }]
   * @param {string} interval "1m" | "5m" | "15m" | "1h" | "1d"
   */
  function computeMarketAnalytics(klines, interval) {
    const bars = Array.isArray(klines) ? klines : [];
    const n = bars.length;
    if (n === 0) {
      return {
        ma20: [],
        ma60: [],
        rsi14: [],
        macdLine: [],
        macdSignal: [],
        macdHist: [],
        risk: null
      };
    }

    const closes = bars.map(function (b) { return Number(b.close) || 0; });
    const highs = bars.map(function (b) { return Number(b.high) || 0; });
    const lows = bars.map(function (b) { return Number(b.low) || 0; });

    function sma(arr, period) {
      const out = new Array(arr.length).fill(null);
      let sum = 0;
      for (let i = 0; i < arr.length; i++) {
        sum += arr[i];
        if (i >= period) sum -= arr[i - period];
        if (i >= period - 1) out[i] = sum / period;
      }
      return out;
    }

    function ema(arr, period) {
      const out = new Array(arr.length).fill(null);
      if (arr.length < period) return out;
      const k = 2 / (period + 1);
      let sum = 0;
      for (let i = 0; i < period; i++) sum += arr[i];
      let prev = sum / period;
      out[period - 1] = prev;
      for (let i = period; i < arr.length; i++) {
        prev = arr[i] * k + prev * (1 - k);
        out[i] = prev;
      }
      return out;
    }

    // 1. MA20 & MA60
    const ma20 = sma(closes, 20);
    const ma60 = sma(closes, 60);

    // 2. Wilder RSI(14)
    const rsi14 = new Array(n).fill(null);
    if (n > 14) {
      let gainSum = 0;
      let lossSum = 0;
      for (let i = 1; i <= 14; i++) {
        const diff = closes[i] - closes[i - 1];
        if (diff >= 0) gainSum += diff;
        else lossSum += -diff;
      }
      let avgGain = gainSum / 14;
      let avgLoss = lossSum / 14;
      rsi14[14] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

      for (let i = 15; i < n; i++) {
        const diff = closes[i] - closes[i - 1];
        const g = diff >= 0 ? diff : 0;
        const l = diff < 0 ? -diff : 0;
        avgGain = (avgGain * 13 + g) / 14;
        avgLoss = (avgLoss * 13 + l) / 14;
        rsi14[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      }
    }

    // 3. MACD (12, 26, 9)
    const ema12 = ema(closes, 12);
    const ema26 = ema(closes, 26);
    const macdLine = new Array(n).fill(null);
    const validMacd = [];
    const validIndices = [];
    for (let i = 0; i < n; i++) {
      if (ema12[i] !== null && ema26[i] !== null) {
        macdLine[i] = ema12[i] - ema26[i];
        validMacd.push(macdLine[i]);
        validIndices.push(i);
      }
    }
    const sigRaw = ema(validMacd, 9);
    const macdSignal = new Array(n).fill(null);
    const macdHist = new Array(n).fill(null);
    for (let j = 0; j < validIndices.length; j++) {
      const idx = validIndices[j];
      if (sigRaw[j] !== null) {
        macdSignal[idx] = sigRaw[j];
        macdHist[idx] = macdLine[idx] - sigRaw[j];
      }
    }

    // 4. ATR(14) (Wilder smoothing)
    let latestAtr14 = null;
    if (n > 14) {
      const trs = [highs[0] - lows[0]];
      for (let i = 1; i < n; i++) {
        const tr = Math.max(
          highs[i] - lows[i],
          Math.abs(highs[i] - closes[i - 1]),
          Math.abs(lows[i] - closes[i - 1])
        );
        trs.push(tr);
      }
      let atr = 0;
      for (let i = 1; i <= 14; i++) atr += trs[i];
      atr /= 14;
      for (let i = 15; i < n; i++) {
        atr = (atr * 13 + trs[i]) / 14;
      }
      latestAtr14 = atr;
    }

    // 5. 近 120 根風險指標（年化波動度、Historical VaR 95%、Max Drawdown）
    const windowCloses = closes.slice(-120);
    const returns = [];
    for (let i = 1; i < windowCloses.length; i++) {
      if (windowCloses[i - 1] > 0) {
        returns.push((windowCloses[i] - windowCloses[i - 1]) / windowCloses[i - 1]);
      }
    }

    const barsPerYearMap = {
      "1m": 525600,
      "5m": 105120,
      "15m": 35040,
      "1h": 8760,
      "60m": 8760,
      "1d": 365
    };
    const barsPerYear = barsPerYearMap[interval] || 365;

    let annualizedVolPct = null;
    let var95Pct = null;
    if (returns.length >= 5) {
      const mean = returns.reduce(function (s, r) { return s + r; }, 0) / returns.length;
      const variance =
        returns.reduce(function (s, r) { return s + Math.pow(r - mean, 2); }, 0) / (returns.length - 1);
      annualizedVolPct = Math.sqrt(variance) * Math.sqrt(barsPerYear) * 100;

      const sortedRet = returns.slice().sort(function (a, b) { return a - b; });
      const idx5 = Math.max(0, Math.floor(sortedRet.length * 0.05));
      var95Pct = Math.abs(Math.min(0, sortedRet[idx5])) * 100;
    }

    let maxDrawdownPct = null;
    if (windowCloses.length >= 2) {
      let peak = windowCloses[0];
      let mdd = 0;
      for (let i = 1; i < windowCloses.length; i++) {
        if (windowCloses[i] > peak) peak = windowCloses[i];
        if (peak > 0) {
          const dd = ((peak - windowCloses[i]) / peak) * 100;
          if (dd > mdd) mdd = dd;
        }
      }
      maxDrawdownPct = mdd;
    }

    const latestClose = closes[n - 1];
    return {
      ma20: ma20,
      ma60: ma60,
      rsi14: rsi14,
      macdLine: macdLine,
      macdSignal: macdSignal,
      macdHist: macdHist,
      risk: {
        barsCount: windowCloses.length,
        latestClose: latestClose,
        latestRsi14: rsi14[n - 1],
        latestMa20: ma20[n - 1],
        latestMa60: ma60[n - 1],
        latestMacdHist: macdHist[n - 1],
        atr14: latestAtr14,
        atr14Pct: latestAtr14 !== null && latestClose > 0 ? (latestAtr14 / latestClose) * 100 : null,
        annualizedVolPct: annualizedVolPct,
        var95Pct: var95Pct,
        maxDrawdownPct: maxDrawdownPct
      }
    };
  }

  /**
   * 本息均攤分期／貸款試算（回傳整數新台幣）
   */
  function computeInstallmentPlan(principal, months, annualRatePct) {
    const p = Math.max(0, Math.round(Number(principal) || 0));
    const n = Math.max(1, Math.min(360, Math.round(Number(months) || 12)));
    const rate = Math.max(0, Number(annualRatePct) || 0);
    if (p === 0) {
      return { principal: 0, months: n, annualRatePct: rate, monthlyPayment: 0, totalPayment: 0, totalInterest: 0 };
    }
    if (rate === 0) {
      const monthly = Math.round(p / n);
      return { principal: p, months: n, annualRatePct: 0, monthlyPayment: monthly, totalPayment: p, totalInterest: 0 };
    }
    const r = rate / 100 / 12;
    const factor = Math.pow(1 + r, n);
    const monthlyExact = (p * r * factor) / (factor - 1);
    const monthly = Math.round(monthlyExact);
    const total = monthly * n;
    return {
      principal: p,
      months: n,
      annualRatePct: rate,
      monthlyPayment: monthly,
      totalPayment: total,
      totalInterest: Math.max(0, total - p)
    };
  }

  /**
   * 蒙地卡羅 1,000 次資產情境模擬（幾何布朗運動 GBM + Box-Muller 常態抽樣）
   * 回傳逐年 P10（悲觀）、P50（中位數）、P90（樂觀）整數新台幣序列
   */
  function computeMonteCarloSimulation(startAmount, monthlyContribution, annualReturnPct, annualVolPct, years, numPaths) {
    const startVal = Math.max(0, Math.round(Number(startAmount) || 0));
    const monthlyAdd = Math.max(0, Math.round(Number(monthlyContribution) || 0));
    const mu = (Number(annualReturnPct) || 0) / 100;
    const sigma = Math.max(0.01, (Number(annualVolPct) || 15) / 100);
    const totalYears = Math.max(1, Math.min(30, Math.round(Number(years) || 10)));
    const paths = Math.max(100, Math.min(2000, Math.round(Number(numPaths) || 1000)));

    const dt = 1 / 12;
    const drift = (mu - 0.5 * sigma * sigma) * dt;
    const volStep = sigma * Math.sqrt(dt);

    const yearlyMatrix = [];
    for (let y = 0; y <= totalYears; y++) {
      yearlyMatrix.push(new Array(paths));
    }

    function nextNormal() {
      let u1 = 0;
      let u2 = 0;
      while (u1 <= 1e-7) u1 = Math.random();
      u2 = Math.random();
      return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    }

    for (let p = 0; p < paths; p++) {
      let val = startVal;
      yearlyMatrix[0][p] = val;
      for (let y = 1; y <= totalYears; y++) {
        for (let m = 0; m < 12; m++) {
          const z = nextNormal();
          val = val * Math.exp(drift + volStep * z) + monthlyAdd;
        }
        yearlyMatrix[y][p] = Math.max(0, Math.round(val));
      }
    }

    const yearLabels = [];
    const p10Series = [];
    const p50Series = [];
    const p90Series = [];

    for (let y = 0; y <= totalYears; y++) {
      const arr = yearlyMatrix[y].slice().sort(function (a, b) {
        return a - b;
      });
      const idx10 = Math.min(paths - 1, Math.floor(paths * 0.1));
      const idx50 = Math.min(paths - 1, Math.floor(paths * 0.5));
      const idx90 = Math.min(paths - 1, Math.floor(paths * 0.9));
      yearLabels.push("第 " + y + " 年");
      p10Series.push(arr[idx10]);
      p50Series.push(arr[idx50]);
      p90Series.push(arr[idx90]);
    }

    return {
      years: totalYears,
      pathsCount: paths,
      yearLabels: yearLabels,
      p10Series: p10Series,
      p50Series: p50Series,
      p90Series: p90Series,
      endP10: p10Series[totalYears],
      endP50: p50Series[totalYears],
      endP90: p90Series[totalYears]
    };
  }

  return {
    CURRENCY_SCALE: CURRENCY_SCALE,
    DEFAULT_FX_RATES: DEFAULT_FX_RATES,
    isLiabilityAccountType: isLiabilityAccountType,
    getCurrencyScale: getCurrencyScale,
    toMinorUnits: toMinorUnits,
    fromMinorUnits: fromMinorUnits,
    minorToTwd: minorToTwd,
    evaluateQuoteFreshness: evaluateQuoteFreshness,
    computeAccountBalances: computeAccountBalances,
    computeMonthlyReport: computeMonthlyReport,
    computeXirr: computeXirr,
    computePortfolio: computePortfolio,
    computeInstallmentPlan: computeInstallmentPlan,
    computeMonteCarloSimulation: computeMonteCarloSimulation,
    computeAssetAllocation: computeAssetAllocation,
    computeBudgetStatus: computeBudgetStatus,
    computeGoalProgress: computeGoalProgress,
    computeRiskInsights: computeRiskInsights,
    computeFutureProjection: computeFutureProjection,
    computeDividendCalendar: computeDividendCalendar,
    computeCreditCardCycles: computeCreditCardCycles,
    computeAccountFreeTransfers: computeAccountFreeTransfers,
    computeCardCashbackSummary: computeCardCashbackSummary,
    computeLoggingStreak: computeLoggingStreak,
    computeMarketAnalytics: computeMarketAnalytics
  };
});
