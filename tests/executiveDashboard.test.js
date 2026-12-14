/**
 * tests/executiveDashboard.test.js
 * Comprehensive verification suite for Prompt 01 — Executive Investment Intelligence Dashboard
 *
 * Tests all 9 functional requirements:
 * 1. All 11 Executive KPI metrics (Market Value, Invested Capital, Unrealised P&L R/%, Realised P&L,
 *    Dividends Received, CAGR, Volatility, Sharpe, Max Drawdown, Weighted TER, Asset Allocation)
 * 2. 7-Pillar Portfolio Health Score (0-100) including Constituent Overlap & Performance Consistency
 * 3. 7-Question Investment Intelligence Hub
 * 4. Data series for all 7 interactive charts (Value Over Time, Benchmark Comparison, Asset, Sector,
 *    Currency, Monthly Returns, Dividend Income)
 * 5. Unified Portfolio Alerts Engine (user alerts + automated risk/change signals)
 * 6. Multi-Portfolio Comparison Engine
 * 7. Dashboard Widget Customisation & Layout Persistence
 * 8. All 8 Configurable Reporting Periods (1M, 3M, 6M, YTD, 1Y, 3Y, 5Y, MAX/Since Inception)
 * 9. Explicit Provenance Separation (HISTORICAL vs ESTIMATE vs MODEL)
 */

import assert from "node:assert/strict";

// Minimal browser localStorage/window mocks for Node execution
const memStore = new Map();
globalThis.localStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
    clear: () => memStore.clear()
};
globalThis.sessionStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {}
};
globalThis.window = globalThis;

// Deterministic synthetic 5-year (1250 trading days) ETF histories with real YYYY-MM-DD dates
function generateHistory(startPrice, dailyDrift, volAmp, len = 1250) {
    const hist = [startPrice];
    for (let i = 1; i < len; i++) {
        const wave = Math.sin(i / 17) * volAmp + Math.cos(i / 43) * (volAmp * 0.5);
        hist.push(Number((hist[i - 1] * (1 + dailyDrift + wave)).toFixed(4)));
    }
    return hist;
}

function generateDates(len = 1250) {
    const out = [];
    const cur = new Date("2026-12-11T00:00:00Z");
    while (out.length < len) {
        const d = cur.getUTCDay();
        if (d !== 0 && d !== 6) out.push(cur.toISOString().split("T")[0]);
        cur.setUTCDate(cur.getUTCDate() - 1);
    }
    return out.reverse();
}

const DATES_5Y = generateDates(1250);

const MOCK_ETFS = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        geography: "South Africa",
        ter: 0.10,
        yield: 3.6,
        volatility: 15.2,
        price: 85.4,
        history: generateHistory(52, 0.00042, 0.0085, 1250),
        historyDates: DATES_5Y,
        holdings: [
            { name: "Naspers Ltd", weight: 12.4 },
            { name: "FirstRand Ltd", weight: 8.1 },
            { name: "Standard Bank Group", weight: 6.5 },
            { name: "Gold Fields Ltd", weight: 5.8 }
        ]
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        issuer: "Sygnia",
        assetClass: "Global Equity",
        geography: "United States",
        ter: 0.20,
        yield: 1.3,
        volatility: 17.5,
        price: 112.0,
        history: generateHistory(60, 0.00055, 0.0095, 1250),
        historyDates: DATES_5Y,
        holdings: [
            { name: "Microsoft Corp", weight: 7.2 },
            { name: "Apple Inc", weight: 6.8 },
            { name: "NVIDIA Corp", weight: 6.5 },
            { name: "Amazon.com Inc", weight: 3.9 }
        ]
    },
    {
        ticker: "STXWDM",
        name: "Satrix MSCI World ETF",
        issuer: "Satrix",
        assetClass: "Global Equity",
        geography: "Global",
        ter: 0.35,
        yield: 1.5,
        volatility: 16.0,
        price: 96.0,
        history: generateHistory(55, 0.00048, 0.0088, 1250),
        historyDates: DATES_5Y,
        holdings: [
            { name: "Microsoft Corp", weight: 4.9 },
            { name: "Apple Inc", weight: 4.7 },
            { name: "NVIDIA Corp", weight: 4.4 },
            { name: "Amazon.com Inc", weight: 2.6 }
        ]
    },
    {
        ticker: "STXGVI",
        name: "Satrix SA Bond ETF",
        issuer: "Satrix",
        assetClass: "Fixed Income",
        geography: "South Africa",
        ter: 0.25,
        yield: 9.4,
        volatility: 7.8,
        price: 42.5,
        history: generateHistory(31, 0.00028, 0.0032, 1250),
        historyDates: DATES_5Y,
        holdings: [
            { name: "RSA Govt Bond R2035", weight: 18.0 },
            { name: "RSA Govt Bond R2030", weight: 15.0 }
        ]
    },
    {
        ticker: "GLD",
        name: "NewGold ETF",
        issuer: "Absa",
        assetClass: "Commodities",
        geography: "Global",
        ter: 0.30,
        yield: 0.0,
        volatility: 14.5,
        price: 420.0,
        history: generateHistory(250, 0.00046, 0.0075, 1250),
        historyDates: DATES_5Y,
        holdings: [{ name: "Physical Gold Bullion", weight: 100 }]
    },
    {
        ticker: "STXDIV",
        name: "Satrix Dividend Plus ETF",
        issuer: "Satrix",
        assetClass: "SA Equity",
        geography: "South Africa",
        ter: 0.41,
        yield: 5.8,
        volatility: 16.2,
        price: 3.4,
        history: generateHistory(2.7, 0.00018, 0.009, 1250),
        historyDates: DATES_5Y,
        holdings: [
            { name: "FirstRand Ltd", weight: 6.2 },
            { name: "British American Tobacco", weight: 5.5 }
        ]
    }
];

globalThis.etfs = MOCK_ETFS;

const { state } = await import("../js/core/state.js");
state.etfs = MOCK_ETFS;
state.currentUser = { id: "test_exec_user", first_name: "Dimitri", email: "dimitri@example.com" };

const { calculatePortfolioHealth, CORE_HEALTH_PILLAR_KEYS } = await import("../js/modules/healthScore.js");
const {
    REPORTING_PERIODS,
    DASHBOARD_WIDGETS,
    REFERENCE_MODEL_PORTFOLIOS,
    computeExecutivePortfolioMetrics,
    computeExecutiveIntelligenceInsights,
    buildExecutivePortfolioAlerts,
    computeMultiPortfolioComparison,
    loadDashboardLayout,
    saveDashboardLayout,
    resetDashboardLayout
} = await import("../js/modules/executiveIntelligence.js");
const { computePortfolioCommandMetrics } = await import("../js/modules/commandCentre.js");

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${name}`);
        passed++;
    } catch (err) {
        console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
        failed++;
    }
}

console.log("================================================================================");
console.log("  EXECUTIVE INVESTMENT INTELLIGENCE DASHBOARD TEST SUITE (PROMPT 01)");
console.log("================================================================================");

// Sample tracked portfolio with BUY, partial SELL (realised P&L), deposit & historical dividend
const samplePortfolioRaw = {
    id: "p_exec_1",
    portfolio_id: "p_exec_1",
    portfolio_name: "Core Wealth Portfolio",
    is_tfsa: false,
    allocations: { STX40: 35, SYG500: 30, STXWDM: 15, STXGVI: 10, GLD: 10 }
};

const sampleTxs = [
    { transaction_id: "tx1", portfolio_id: "p_exec_1", ticker: "STX40",  type: "BUY",  quantity: 1000, price_per_share: 70,  brokerage_fees: 150, trade_date: "2025-02-10" },
    { transaction_id: "tx2", portfolio_id: "p_exec_1", ticker: "SYG500", type: "BUY",  quantity: 500,  price_per_share: 90,  brokerage_fees: 100, trade_date: "2025-02-15" },
    { transaction_id: "tx3", portfolio_id: "p_exec_1", ticker: "STXWDM", type: "BUY",  quantity: 300,  price_per_share: 82,  brokerage_fees: 80,  trade_date: "2025-03-01" },
    { transaction_id: "tx4", portfolio_id: "p_exec_1", ticker: "STXGVI", type: "BUY",  quantity: 600,  price_per_share: 38,  brokerage_fees: 60,  trade_date: "2025-03-10" },
    { transaction_id: "tx5", portfolio_id: "p_exec_1", ticker: "GLD",    type: "BUY",  quantity: 60,   price_per_share: 360, brokerage_fees: 70,  trade_date: "2025-03-12" },
    // Partial sell of STX40 at R82 (avg cost R70 -> +R2,400 - R50 fee = +R2,350 realised P&L)
    { transaction_id: "tx6", portfolio_id: "p_exec_1", ticker: "STX40",  type: "SELL", quantity: 200,  price_per_share: 82,  brokerage_fees: 50,  trade_date: "2025-09-15" }
];

const sampleCash = [
    { ledger_id: "c1", portfolio_id: "p_exec_1", type: "DEPOSIT",  amount: 200000, entry_date: "2025-02-01" },
    { ledger_id: "c2", portfolio_id: "p_exec_1", type: "DIVIDEND", amount: 2450,   entry_date: "2025-07-15" },
    { ledger_id: "c3", portfolio_id: "p_exec_1", type: "DIVIDEND", amount: 3100,   entry_date: "2026-01-18" }
];

const portfolioSummary = computePortfolioCommandMetrics(samplePortfolioRaw, sampleTxs, sampleCash, MOCK_ETFS);
const execMetrics1Y = computeExecutivePortfolioMetrics({
    portfolioSummary,
    portfolioRaw: samplePortfolioRaw,
    transactions: sampleTxs,
    cashLedger: sampleCash,
    dividendRegistry: [],
    allEtfs: MOCK_ETFS,
    periodId: "1Y"
});

console.log("\n--- 1. EXECUTIVE KPI METRICS & PROVENANCE ---");
test("Computes Market Value, Invested Capital, Unrealised P&L (R & %), Realised P&L, Dividends Received", () => {
    const k = execMetrics1Y.kpis;
    assert.ok(k.marketValueZar > 0, "Market value must be positive");
    assert.equal(k.investedCapitalZar, 200000, "Invested capital reflects net deposits");
    assert.equal(k.realizedPnlZar, 2350, "Realised P&L matches exact average-cost accounting (200*(82-70)-50)");
    assert.equal(k.realizedTradeCount, 1, "Tracks 1 closed sell trade");
    assert.equal(k.totalDividendsReceivedZar, 5550, "Dividends received sums historical cash ledger dividend entries (2450+3100)");
    assert.ok(k.projectedAnnualDividendsZar > 0, "Forward estimated dividends computed separately");
    assert.equal(k.marketValueProvenance, "HISTORICAL", "Tracked capital tagged HISTORICAL");
    assert.equal(k.dividendsReceivedProvenance, "HISTORICAL", "Received dividends tagged HISTORICAL");
    assert.equal(k.projectedDividendsProvenance, "ESTIMATE", "Projected dividends tagged ESTIMATE");
});

test("Computes CAGR, Annualised Volatility, Sharpe Ratio, Max Drawdown & Weighted TER from real histories", () => {
    const k = execMetrics1Y.kpis;
    assert.ok(isFinite(k.cagrPct) && k.cagrPct !== 0, `CAGR should be computed (${k.cagrPct}%)`);
    assert.ok(k.annualVolatilityPct > 0 && k.annualVolatilityPct < 60, `Annualised volatility realistic (${k.annualVolatilityPct}%)`);
    assert.ok(isFinite(k.sharpeRatio), `Sharpe ratio finite (${k.sharpeRatio})`);
    assert.ok(k.maxDrawdownPct <= 0, `Max drawdown is non-positive (${k.maxDrawdownPct}%)`);
    assert.ok(k.weightedTerPct > 0.1 && k.weightedTerPct < 0.5, `Weighted TER realistic (${k.weightedTerPct}%)`);
    assert.equal(k.cagrProvenance, "HISTORICAL", "CAGR tagged HISTORICAL when computed from EOD history");
});

test("Distinguishes modeled baseline when portfolio has no logged Tracker transactions", () => {
    const stratOnly = { id: "p_model", portfolio_name: "Model Strategy", allocations: { STX40: 50, SYG500: 50 } };
    const sum = computePortfolioCommandMetrics(stratOnly, [], [], MOCK_ETFS);
    const exec = computeExecutivePortfolioMetrics({ portfolioSummary: sum, portfolioRaw: stratOnly, allEtfs: MOCK_ETFS, periodId: "1Y" });
    assert.equal(exec.kpis.marketValueProvenance, "MODEL", "Untracked strategy capital explicitly tagged MODEL");
    assert.equal(exec.kpis.realizedPnlZar, 0);
    assert.equal(exec.kpis.totalDividendsReceivedZar, 0);
});

console.log("\n--- 2. 7-PILLAR PORTFOLIO HEALTH SCORE (0–100) ---");
test("Calculates 0–100 Health Score across all 7 required pillars including Overlap & Consistency", () => {
    const h = calculatePortfolioHealth(samplePortfolioRaw.allocations, MOCK_ETFS);
    assert.ok(h.overallScore >= 0 && h.overallScore <= 100, `Overall score in 0-100 (${h.overallScore})`);
    assert.equal(CORE_HEALTH_PILLAR_KEYS.length, 7, "Exactly 7 core executive pillars");
    const required = [
        "diversification",
        "concentration",
        "historicalVolatility",
        "constituentOverlap",
        "currencyExposure",
        "fundCosts",
        "performanceConsistency"
    ];
    required.forEach(key => {
        const comp = h.components[key];
        assert.ok(comp, `Missing pillar: ${key}`);
        assert.ok(comp.score >= 0 && comp.score <= 100, `Pillar ${key} score valid: ${comp.score}`);
        assert.ok(comp.why && comp.action && comp.formula, `Pillar ${key} includes why/action/formula`);
    });
    assert.ok(h.metricsSummary.maxPairOverlapPct > 0, "Detects SYG500 vs STXWDM constituent overlap");
    assert.equal(h.components.performanceConsistency.dataBasis, "HISTORICAL", "Consistency uses actual historical monthly returns");
});

console.log("\n--- 3. 7-QUESTION INVESTMENT INTELLIGENCE HUB ---");
test("Answers all 7 executive intelligence questions with live portfolio data", () => {
    const intel = computeExecutiveIntelligenceInsights(execMetrics1Y, portfolioSummary, MOCK_ETFS);
    assert.ok(intel.whatChanged && Array.isArray(intel.whatChanged.highlights) && intel.whatChanged.highlights.length > 0, "Q1 What changed populated");
    assert.ok(Array.isArray(intel.outperformers) && intel.outperformers.length > 0, "Q2 Outperformers populated");
    assert.ok(Array.isArray(intel.underperformers) && intel.underperformers.length > 0, "Q3 Underperformers populated");
    assert.ok(Array.isArray(intel.overexposures), "Q4 Overexposures structured");
    assert.ok(Array.isArray(intel.excessiveOverlap), "Q5 Excessive overlap structured");
    assert.ok(Array.isArray(intel.biggestRisks), "Q6 Biggest risks structured");
    assert.ok(Array.isArray(intel.investigateNext) && intel.investigateNext.length > 0, "Q7 What to investigate populated");
});

console.log("\n--- 4. DATA SERIES FOR ALL 7 INTERACTIVE CHARTS ---");
test("Produces complete chart data for Value Over Time, Benchmarks, Asset, Sector, Currency, Monthly Returns & Dividends", () => {
    assert.ok(execMetrics1Y.series.valueOverTimeSeries.length > 20, "Chart 1: Value over time series populated");
    assert.ok(execMetrics1Y.benchmarkCurves.length >= 2, "Chart 2: Benchmark comparison curves populated");
    assert.ok(execMetrics1Y.exposures.assetAllocation.length >= 3, "Chart 3: Asset allocation populated");
    assert.ok(execMetrics1Y.exposures.sectorExposure.length >= 3, "Chart 4: Sector exposure populated");
    assert.ok(execMetrics1Y.exposures.currencyExposure.length >= 2, "Chart 5: Currency exposure populated");
    assert.ok(execMetrics1Y.series.monthlyReturns.length >= 10, "Chart 6: Monthly returns populated");
    assert.equal(execMetrics1Y.dividends.projectedMonthly.length, 12, "Chart 7: 12-month dividend income schedule populated");
});

console.log("\n--- 5. PORTFOLIO ALERTS PANEL ---");
test("Combines user alerts with automated portfolio risk & income alerts", () => {
    state.userAlerts = [{
        id: "alert_test_1",
        type: "price",
        ticker: "STX40",
        condition: "above",
        threshold: 50,
        active: true,
        note: "Test breakout"
    }];
    const intel = computeExecutiveIntelligenceInsights(execMetrics1Y, portfolioSummary, MOCK_ETFS);
    const alerts = buildExecutivePortfolioAlerts(execMetrics1Y, intel, portfolioSummary, MOCK_ETFS);
    assert.ok(alerts.some(a => a.source === "USER_ALERT"), "Includes triggered user price alert from alerts.js");
    assert.ok(alerts.every(a => a.severity && a.title && a.message && a.provenance), "Every alert has severity, title, message & provenance");
});

console.log("\n--- 6. MULTI-PORTFOLIO COMPARISON ---");
test("Compares multiple portfolios with aligned curves and side-by-side KPI metrics", () => {
    const cmp = computeMultiPortfolioComparison(
        [portfolioSummary, REFERENCE_MODEL_PORTFOLIOS[0], REFERENCE_MODEL_PORTFOLIOS[2]],
        MOCK_ETFS,
        "3Y"
    );
    assert.equal(cmp.series.length, 3, "Produces 3 overlaid curves");
    assert.equal(cmp.rows.length, 3, "Produces 3 KPI comparison rows");
    assert.equal(cmp.series[0].data[0], 10000, "Series rebased cleanly to R10,000");
    assert.equal(cmp.series[1].data[0], 10000, "Second portfolio rebased cleanly to R10,000");
    assert.ok(cmp.rows.every(r => typeof r.cagrPct === "number" && typeof r.sharpeRatio === "number" && r.healthScore > 0), "All rows carry full executive risk/return & health metrics");
});

console.log("\n--- 7. WIDGET CUSTOMISATION & LAYOUT PERSISTENCE ---");
test("Saves, loads, reorders, hides, and resets custom dashboard layout", () => {
    resetDashboardLayout("test_exec_user");
    const initial = loadDashboardLayout("test_exec_user");
    assert.equal(initial.order.length, DASHBOARD_WIDGETS.length);

    const customOrder = [...initial.order].reverse();
    const saved = saveDashboardLayout({
        ...initial,
        order: customOrder,
        visible: { ...initial.visible, top10_suite: false },
        reportingPeriod: "3Y"
    }, "test_exec_user");

    const reloaded = loadDashboardLayout("test_exec_user");
    assert.equal(reloaded.order[0], customOrder[0], "Custom widget order persisted");
    assert.equal(reloaded.visible.top10_suite, false, "Hidden widget state persisted");
    assert.equal(reloaded.reportingPeriod, "3Y", "Preferred reporting period persisted");

    const reset = resetDashboardLayout("test_exec_user");
    assert.equal(reset.visible.top10_suite, true, "Reset restores default visibility");
    assert.equal(reset.reportingPeriod, "1Y", "Reset restores default 1Y period");
    assert.ok(saved.updatedAt);
});

console.log("\n--- 8. ALL 8 CONFIGURABLE REPORTING PERIODS ---");
test("Supports 1M, 3M, 6M, YTD, 1Y, 3Y, 5Y, and MAX (Since Inception)", () => {
    const expectedIds = ["1M", "3M", "6M", "YTD", "1Y", "3Y", "5Y", "MAX"];
    assert.deepEqual(REPORTING_PERIODS.map(p => p.id), expectedIds);

    const lengths = {};
    for (const pid of expectedIds) {
        const m = computeExecutivePortfolioMetrics({
            portfolioSummary,
            portfolioRaw: samplePortfolioRaw,
            transactions: sampleTxs,
            cashLedger: sampleCash,
            allEtfs: MOCK_ETFS,
            periodId: pid
        });
        lengths[pid] = m.series.historyDays;
        assert.ok(m.series.historyDays >= 2, `Period ${pid} has valid history window (${m.series.historyDays} days)`);
        assert.ok(isFinite(m.kpis.cagrPct) && isFinite(m.kpis.annualVolatilityPct), `Period ${pid} metrics finite`);
    }
    assert.ok(lengths["1M"] < lengths["3M"] && lengths["3M"] < lengths["6M"] && lengths["6M"] < lengths["1Y"] && lengths["1Y"] < lengths["3Y"] && lengths["3Y"] < lengths["5Y"], "Window lengths scale monotonically from 1M to 5Y");
    assert.equal(lengths["MAX"], 1250, "Since Inception (MAX) uses full 5Y common history");
});

console.log("\n--- 9. COMMAND CENTRE DOM RENDER & 7 INTERACTIVE CHARTS ---");
await (async () => {
    let renderedHtml = "";
    const fakeEl = (id) => ({
        id,
        innerHTML: "",
        textContent: "",
        style: { setProperty: () => {} },
        classList: { contains: () => false, add: () => {}, remove: () => {} },
        querySelectorAll: () => [],
        querySelector: () => null,
        addEventListener: () => {}
    });
    const panel = fakeEl("command-centre-panel");
    Object.defineProperty(panel, "innerHTML", {
        set(v) { renderedHtml = String(v); },
        get() { return renderedHtml; }
    });
    globalThis.document = {
        documentElement: { getAttribute: () => "dark" },
        getElementById: (id) => (id === "command-centre-panel" ? panel : fakeEl(id)),
        querySelector: () => null,
        querySelectorAll: () => [],
        createElement: () => fakeEl("dyn"),
        body: { appendChild: () => {} },
        addEventListener: () => {}
    };
    const chartsCreated = [];
    globalThis.Chart = class {
        constructor(el, cfg) { chartsCreated.push({ id: el.id, type: cfg.type }); }
        destroy() {}
    };
    globalThis.window.Chart = globalThis.Chart;
    const { renderCommandCentreView } = await import("../js/modules/commandCentre.js");

    test("Renders full Executive Dashboard HTML and initializes all 7 Chart.js visualizations", () => {
        renderCommandCentreView();
        const requiredSections = [
            "Dimitri",
            "Market Value", "Invested Capital", "Unrealised P&amp;L", "Realised P&amp;L", "Dividends Received",
            "Portfolio CAGR", "Annualised Volatility", "Sharpe Ratio", "Max Drawdown", "Weighted Avg TER", "Asset Allocation",
            "Portfolio Health Score", "Constituent Overlap", "Performance Consistency",
            "Investment Intelligence Hub",
            "What has changed in my portfolio?",
            "Which ETFs are outperforming?",
            "Which ETFs are underperforming?",
            "Where is my portfolio overexposed?",
            "Which funds have excessive underlying overlap?",
            "What are the biggest portfolio risks?",
            "What should I investigate next?",
            "Portfolio Alerts Panel",
            "Multi-Portfolio Performance Comparison",
            "Since Inception",
            "Customise ("
        ];
        requiredSections.forEach(token => {
            assert.ok(renderedHtml.includes(token), `Rendered dashboard missing section/token: ${token}`);
        });
        assert.equal(chartsCreated.length, 7, `Expected 7 interactive Chart.js canvases initialized, got ${chartsCreated.length}`);
    });
})();

console.log("\n================================================================================");
console.log(`  EXECUTIVE DASHBOARD TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
