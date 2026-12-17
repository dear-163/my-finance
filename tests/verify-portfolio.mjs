/**
 * tests/verify-portfolio.mjs
 * PRD F5 驗收測試：10 組人工驗算投資案例（含手續費、證交稅、部分賣出、現金股利、股票股利、分割／合併）
 * 驗收標準：報酬率與 XIRR 誤差皆須小於 0.01 個百分點，且同時驗證記帳轉帳、50+ 帳戶與資產配置再平衡邏輯。
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Engine = require("../portfolio-engine.js");

const TOLERANCE_PCT = 0.01; // PRD F5：誤差小於 0.01 個百分點

function assertClosePct(actual, expected, label) {
  assert.ok(
    Number.isFinite(actual),
    `${label}: 預期為數值 ${expected}%，實際為 ${actual}`
  );
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff < TOLERANCE_PCT,
    `${label}: 誤差 ${diff.toFixed(6)} 個百分點 >= 0.01（實際 ${actual.toFixed(6)}%，預期 ${expected.toFixed(6)}%）`
  );
}

let passed = 0;

// 案例 1：單筆買進持有滿 365 天，上漲 10%
{
  const res = Engine.computePortfolio(
    [{ id: "t1", symbol: "0050", side: "buy", quantity: 1000, price: 100, fee: 0, tax: 0, date: "2025-01-01" }],
    { "0050": { close: 110, priceDate: "2026-01-01", source: "TWSE" } },
    "2026-01-01"
  );
  assert.equal(res.totalUnrealizedPnLTwd, 10000);
  assertClosePct(res.portfolioUnrealizedPct, 10.0, "案例 1 未實現報酬率");
  assertClosePct(res.xirrPct, 10.0, "案例 1 XIRR");
  passed++;
}

// 案例 2：含台股買賣手續費與 ETF 證交稅之全數賣出（滿 365 天）
{
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "0050", side: "buy", quantity: 1000, price: 150, fee: 213, tax: 0, date: "2025-03-01" },
      { id: "t2", symbol: "0050", side: "sell", quantity: 1000, price: 168, fee: 239, tax: 168, date: "2026-03-01" }
    ],
    {},
    "2026-03-01"
  );
  const expectedPct = ((167593 - 150213) / 150213) * 100; // 11.570237%
  assert.equal(res.totalRealizedPnLTwd, 17380);
  assert.equal(res.openHoldings.length, 0);
  assertClosePct(res.totalReturnPct, expectedPct, "案例 2 總報酬率");
  assertClosePct(res.xirrPct, expectedPct, "案例 2 XIRR");
  passed++;
}

// 案例 3：兩批不同價位買進（移動平均成本）＋期中部分賣出（二次方程解析解驗算 XIRR）
{
  // d=0 (2024-01-01): 買 1000@800 + 1000@1000 => 2000 股，均價 900，現金流 -1,800,000
  // d=365 (2024-12-31): 賣 500@1080 => 淨收 +540,000，結轉成本 450,000，已實現 +90,000，剩 1500 股成本 1,350,000
  // d=730 (2025-12-31): 收盤 1080 => 期末市值 +1,620,000，未實現 +270,000 (+20%)
  // 解析解：9 x^2 + 3 x - 10 = 0, x = 1/(1+r) = (-3 + sqrt(369))/18
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "2330", side: "buy", quantity: 1000, price: 800, fee: 0, tax: 0, date: "2024-01-01" },
      { id: "t2", symbol: "2330", side: "buy", quantity: 1000, price: 1000, fee: 0, tax: 0, date: "2024-01-01" },
      { id: "t3", symbol: "2330", side: "sell", quantity: 500, price: 1080, fee: 0, tax: 0, date: "2024-12-31" }
    ],
    { "2330": { close: 1080, priceDate: "2025-12-31", source: "TWSE" } },
    "2025-12-31"
  );
  const exactR = 18 / (Math.sqrt(369) - 3) - 1;
  assert.equal(res.totalRealizedPnLTwd, 90000);
  assert.equal(res.totalUnrealizedPnLTwd, 270000);
  assertClosePct(res.portfolioUnrealizedPct, 20.0, "案例 3 未實現報酬率");
  assertClosePct(res.xirrPct, exactR * 100, "案例 3 XIRR");
  passed++;
}

// 案例 4：現金股利配息＋期末資本利得（精確有理數解析根 XIRR = 10.00%）
{
  // d=0: -36,000 | d=365: +3,600 (股利) | d=730: +39,600 (市值) => 11/(1+r)^2 + 1/(1+r) - 10 = 0 => r = 10%
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "0056", side: "buy", quantity: 1000, price: 36, fee: 0, tax: 0, date: "2024-01-01" },
      { id: "t2", symbol: "0056", side: "cashDividend", quantity: 1000, price: 3.6, fee: 0, tax: 0, date: "2024-12-31" }
    ],
    { "0056": { close: 39.6, priceDate: "2025-12-31", source: "TWSE" } },
    "2025-12-31"
  );
  assert.equal(res.totalCashDividendTwd, 3600);
  assert.equal(res.totalUnrealizedPnLTwd, 3600);
  assertClosePct(res.totalReturnPct, 20.0, "案例 4 總報酬率");
  assertClosePct(res.xirrPct, 10.0, "案例 4 XIRR");
  passed++;
}

// 案例 5：股票分割（1 拆 4，例如 0050 分割）
{
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "0050", side: "buy", quantity: 1000, price: 200, fee: 0, tax: 0, date: "2025-01-01" },
      { id: "t2", symbol: "0050", side: "split", quantity: 4, price: 0, fee: 0, tax: 0, date: "2025-06-15" }
    ],
    { "0050": { close: 55, priceDate: "2026-01-01", source: "TWSE" } },
    "2026-01-01"
  );
  const h = res.holdings[0];
  assert.equal(h.shares, 4000);
  assert.equal(h.avgCost, 50);
  assert.equal(h.marketValueTwd, 220000);
  assertClosePct(h.unrealizedPct, 10.0, "案例 5 分割後未實現報酬率");
  assertClosePct(h.xirrPct, 10.0, "案例 5 分割後 XIRR");
  passed++;
}

// 案例 6：減資／反向合併（2 股合併為 1 股，倍率 0.5）與負報酬驗算
{
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "2409", side: "buy", quantity: 2000, price: 25, fee: 0, tax: 0, date: "2025-01-01" },
      { id: "t2", symbol: "2409", side: "split", quantity: 0.5, price: 0, fee: 0, tax: 0, date: "2025-05-01" }
    ],
    { "2409": { close: 45, priceDate: "2026-01-01", source: "TWSE" } },
    "2026-01-01"
  );
  const h = res.holdings[0];
  assert.equal(h.shares, 1000);
  assert.equal(h.avgCost, 50);
  assertClosePct(h.unrealizedPct, -10.0, "案例 6 合併後未實現報酬率");
  assertClosePct(h.xirrPct, -10.0, "案例 6 合併後 XIRR");
  passed++;
}

// 案例 7：無償股票股利配股攤薄平均成本＋部分賣出
{
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "2881", side: "buy", quantity: 1000, price: 66, fee: 0, tax: 0, date: "2025-01-01" },
      { id: "t2", symbol: "2881", side: "stockDividend", quantity: 100, price: 0, fee: 0, tax: 0, date: "2025-08-01" },
      { id: "t3", symbol: "2881", side: "sell", quantity: 550, price: 70, fee: 0, tax: 0, date: "2025-10-01" }
    ],
    { "2881": { close: 72, priceDate: "2026-01-01", source: "TWSE" } },
    "2026-01-01"
  );
  const h = res.holdings[0];
  assert.equal(h.shares, 550);
  assert.equal(h.avgCost, 60);
  assert.equal(h.realizedPnLTwd, 5500);
  assert.equal(h.unrealizedPnLTwd, 6600);
  assertClosePct(h.unrealizedPct, 20.0, "案例 7 配股後未實現報酬率");
  assertClosePct(h.totalReturnPct, (12100 / 66000) * 100, "案例 7 總報酬率");
  passed++;
}

// 案例 8：跨兩年（730 天）複利成長 44% -> 年化 XIRR 恰好 20.00%
{
  const res = Engine.computePortfolio(
    [{ id: "t1", symbol: "006208", side: "buy", quantity: 1000, price: 100, fee: 0, tax: 0, date: "2024-01-01" }],
    { "006208": { close: 144, priceDate: "2025-12-31", source: "TWSE" } },
    "2025-12-31"
  );
  assertClosePct(res.totalReturnPct, 44.0, "案例 8 兩年總報酬率");
  assertClosePct(res.xirrPct, 20.0, "案例 8 兩年複利 XIRR");
  passed++;
}

// 案例 9：跨兩年（730 天）下跌 19% -> 年化 XIRR 恰好 -10.00%
{
  const res = Engine.computePortfolio(
    [{ id: "t1", symbol: "1301", side: "buy", quantity: 1000, price: 100, fee: 0, tax: 0, date: "2024-01-01" }],
    { "1301": { close: 81, priceDate: "2025-12-31", source: "TWSE" } },
    "2025-12-31"
  );
  assertClosePct(res.totalReturnPct, -19.0, "案例 9 兩年總報酬率");
  assertClosePct(res.xirrPct, -10.0, "案例 9 兩年下跌 XIRR");
  passed++;
}

// 案例 10：多標的綜合投資組合（含買進、手續費、證交稅、現金股利、分割與部分賣出）
{
  const res = Engine.computePortfolio(
    [
      { id: "t1", symbol: "0050", side: "buy", quantity: 1000, price: 120, fee: 171, tax: 0, date: "2024-01-01" },
      { id: "t2", symbol: "0050", side: "cashDividend", quantity: 1, price: 3000, fee: 0, tax: 0, date: "2024-07-20" },
      { id: "t3", symbol: "0050", side: "split", quantity: 4, price: 0, fee: 0, tax: 0, date: "2025-06-01" },
      { id: "t4", symbol: "2330", side: "buy", quantity: 100, price: 1000, fee: 142, tax: 0, date: "2024-12-31" },
      { id: "t5", symbol: "2330", side: "sell", quantity: 40, price: 1100, fee: 62, tax: 132, date: "2025-07-01" }
    ],
    {
      "0050": { close: 42, priceDate: "2025-12-31", source: "TWSE" },
      "2330": { close: 1150, priceDate: "2025-12-31", source: "TWSE" }
    },
    "2025-12-31"
  );

  assert.equal(res.totalMarketValueTwd, 237000);
  assert.equal(res.totalOpenCostTwd, 180256);
  assert.equal(res.totalUnrealizedPnLTwd, 56744);
  assert.equal(res.totalRealizedPnLTwd, 3749);
  assert.equal(res.totalCashDividendTwd, 3000);
  assert.equal(res.totalPnLTwd, 63493);

  // 反代驗證組合 XIRR 折現淨現值 NPV === 0
  const d0 = Date.parse("2024-01-01");
  const npvCheck = res.cashflows.reduce((sum, cf) => {
    const t = (Date.parse(cf.date) - d0) / (365 * 86400000);
    return sum + cf.amount / Math.pow(1 + res.xirr, t);
  }, 0);
  assert.ok(Math.abs(npvCheck) < 1e-4, `案例 10 組合 XIRR 折現殘差過大: ${npvCheck}`);
  passed++;
}

// 額外驗收測試：F1 轉帳不計入月報收支、F3 55 個帳戶分組、F4 再平衡與 F5 報價過期偵測
{
  const manyAccounts = Array.from({ length: 55 }, (_, i) => ({
    id: `acc_${i}`,
    name: `帳戶 ${i}`,
    type: i === 54 ? "credit_card" : "checking",
    currency: "TWD",
    openingBalance: i === 54 ? 5000 : 10000,
    includeInNetWorth: true,
    horizon: "short",
    archived: false
  }));

  const txs = [
    { id: "x1", type: "income", amount: 50000, currency: "TWD", accountId: "acc_0", categoryId: "c_sal", dateStr: "2026-12-05" },
    { id: "x2", type: "expense", amount: 1200, currency: "TWD", accountId: "acc_54", categoryId: "c_food", dateStr: "2026-12-06" },
    { id: "x3", type: "transfer", amount: 6200, currency: "TWD", accountId: "acc_0", toAccountId: "acc_54", dateStr: "2026-12-10" }
  ];

  const balances = Engine.computeAccountBalances(manyAccounts, txs, {});
  assert.equal(balances.length, 55);
  const acc0 = balances.find((b) => b.id === "acc_0");
  const acc54 = balances.find((b) => b.id === "acc_54");
  assert.equal(acc0.displayMinor, 10000 + 50000 - 6200); // 53,800
  assert.equal(acc54.displayMinor, 0); // 初始應付 5,000 + 刷卡 1,200 - 轉帳繳款 6,200 = 0

  const rep = Engine.computeMonthlyReport(txs, "2026-12", { c_food: { name: "飲食", icon: "🍱" } }, {});
  assert.equal(rep.incomeTwd, 50000);
  assert.equal(rep.expenseTwd, 1200); // 轉帳 6,200 不計入收支！

  // 報價過期檢核（週三檢查週一收盤價 => 相隔 2 個交易日 => isStale = true）
  const staleCheck = Engine.evaluateQuoteFreshness("2026-12-14", "2026-12-16");
  assert.equal(staleCheck.isStale, true);
  // 週三檢查週二收盤價 => 相隔 1 個交易日 => isStale = false
  const freshCheck = Engine.evaluateQuoteFreshness("2026-12-15", "2026-12-16");
  assert.equal(freshCheck.isStale, false);

  // P1/P2 新功能驗算：預算滾入與 80%/100% 警示
  const bStatus = Engine.computeBudgetStatus(
    { total: 20000, rollover: true, byCategory: { c_food: 5000 } },
    { total: 20000 },
    { expenseTwd: 22000, expenseBreakdown: [{ categoryId: "c_food", amountTwd: 4500 }] },
    { expenseTwd: 15000 },
    [{ id: "c_food", name: "飲食", kind: "expense", icon: "🍱" }]
  );
  assert.equal(bStatus.rolloverBonusTwd, 5000);
  assert.equal(bStatus.effectiveTotalTwd, 25000);
  assert.equal(bStatus.totalLevel, "warn"); // 22000 / 25000 = 88% >= 80%
  assert.equal(bStatus.categoryRows[0].level, "warn"); // 4500 / 5000 = 90%

  // 理財目標進度
  const gProg = Engine.computeGoalProgress(
    [{ id: "g1", name: "緊急預備金", targetAmount: 100000, deadline: "2027-06-17", horizon: "short", accountIds: ["acc_0"] }],
    balances,
    "2026-12-17"
  );
  assert.equal(gProg[0].currentTwd, 53800);
  assert.equal(gProg[0].shortfallTwd, 46200);
  assert.equal(gProg[0].monthsLeft, 6);
  assert.equal(gProg[0].monthlyRequiredTwd, 7700);

  // 未來複利試算（10 年 0% 通膨、0% 報酬驗證線性累加）
  const projZero = Engine.computeFutureProjection(100000, 10000, 0, 0, 1);
  assert.equal(projZero.endNeutralTwd, 220000);

  // Bond & Crypto 資產配置與目標合計 100% 檢核
  const bcPortfolio = Engine.computePortfolio(
    [
      { id: "bc1", symbol: "00679B", side: "buy", quantity: 1000, price: 30, fee: 0, tax: 0, date: "2026-01-01" },
      { id: "bc2", symbol: "BTC", side: "buy", quantity: 0.01, price: 3000000, fee: 0, tax: 0, date: "2026-01-01" }
    ],
    {
      "00679B": { close: 30, priceDate: "2026-12-16", source: "TWSE" },
      "BTC": { close: 3000000, priceDate: "2026-12-16", source: "Crypto" }
    },
    "2026-12-16"
  );
  const bcAlloc = Engine.computeAssetAllocation([], [], bcPortfolio, {
    targets: { equity: 50, bond: 15, crypto: 5, cash: 15, fx: 5, other: 10 },
    driftThreshold: 5
  });
  assert.equal(bcAlloc.rebalanceRows.find((r) => r.key === "bond").amountTwd, 30000);
  assert.equal(bcAlloc.rebalanceRows.find((r) => r.key === "crypto").amountTwd, 30000);

  // 股利日曆驗算
  const divCal = Engine.computeDividendCalendar(
    [
      { symbol: "0050", name: "元大台灣50", side: "cashDividend", quantity: 1000, price: 3, fee: 0, tax: 0, date: "2026-08-09" },
      { symbol: "0056", name: "元大高股息", side: "cashDividend", quantity: 1, price: 9000, fee: 0, tax: 0, date: "2026-10-15" }
    ],
    2026
  );
  assert.equal(divCal.totalTwd, 12000);
  assert.equal(divCal.monthlyAverageTwd, 1000);
  assert.equal(divCal.monthlyTwd[7], 3000); // 8月
  assert.equal(divCal.monthlyTwd[9], 9000); // 10月

  // 信用卡結帳日與繳款日追蹤驗算
  const ccCycles = Engine.computeCreditCardCycles(
    [{ id: "cc1", account: { id: "cc1", name: "玉山卡", type: "credit_card", billingDay: 10, dueDay: 20, archived: false }, liabilityTwd: 6500 }],
    [{ id: "ctx1", accountId: "cc1", type: "expense", amount: 2500, dateStr: "2026-12-12" }],
    "2026-12-17"
  );
  assert.equal(ccCycles.length, 1);
  assert.equal(ccCycles[0].unbilledSpentTwd, 2500);
  assert.equal(ccCycles[0].daysToDue, 3);
  assert.equal(ccCycles[0].isDueSoon, true);

  // 免費跨轉次數追蹤（DAWHO 概念）
  const ftMap = Engine.computeAccountFreeTransfers(
    [{ id: "b1", freeTransferQuota: 20 }],
    [
      { type: "transfer", accountId: "b1", dateStr: "2026-12-03" },
      { type: "transfer", accountId: "b1", dateStr: "2026-12-10" },
      { type: "transfer", accountId: "b1", dateStr: "2026-11-30" }
    ],
    "2026-12"
  );
  assert.equal(ftMap.b1.used, 2);
  assert.equal(ftMap.b1.remaining, 18);

  // 信用卡回饋累計（CUBE 概念，含上限）
  const cbSum = Engine.computeCardCashbackSummary(
    [{ id: "cc1", name: "CUBE", type: "credit_card", cashbackRate: 3, cashbackCap: 500, archived: false }],
    [{ type: "expense", accountId: "cc1", amount: 20000, dateStr: "2026-12-15" }],
    "2026-12"
  );
  assert.equal(cbSum.totalCashbackTwd, 500); // 20000 * 3% = 600，受上限 500 限制

  // 連續記帳打卡天數（iLEO 概念）
  const streak = Engine.computeLoggingStreak(
    [
      { dateStr: "2026-12-15" },
      { dateStr: "2026-12-16" },
      { dateStr: "2026-12-17" },
      { dateStr: "2026-12-10" }
    ],
    "2026-12-17"
  );
  assert.equal(streak.streakDays, 3);
  assert.equal(streak.monthActiveDays, 4);
  assert.equal(streak.loggedToday, true);

  // LiveMonitor 技術指標與市場風險驗算（120 根遞增／震盪 K 棒）
  const synthBars = Array.from({ length: 80 }, (_, idx) => {
    const base = 100 + idx * 0.5 + (idx % 2 === 0 ? 1 : -0.5);
    return { timeMs: 1700000000000 + idx * 60000, open: base - 0.5, high: base + 1.5, low: base - 1.5, close: base, volume: 1000 };
  });
  const maRes = Engine.computeMarketAnalytics(synthBars, "1d");
  assert.ok(Number.isFinite(maRes.risk.latestMa20));
  assert.ok(Number.isFinite(maRes.risk.latestMa60));
  assert.ok(maRes.risk.latestRsi14 > 50 && maRes.risk.latestRsi14 <= 100);
  assert.ok(Number.isFinite(maRes.risk.latestMacdHist));
  assert.ok(maRes.risk.atr14 > 0);
  assert.ok(maRes.risk.annualizedVolPct > 0);
  assert.ok(maRes.risk.var95Pct >= 0);
  assert.ok(maRes.risk.maxDrawdownPct >= 0);
}

console.log(`✅ 全部 ${passed}/10 組投資績效與 XIRR 人工驗算案例（誤差 < 0.01 個百分點）及 F1–F5 驗收條件測試通過！`);
