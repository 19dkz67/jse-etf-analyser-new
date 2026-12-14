/**
 * tests/etfScoringEngine.test.js
 * Comprehensive test suite for Prompt 02 — Advanced ETF Research & Scoring Engine
 */

import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
};
globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.window = globalThis;

function genHist(start, drift, amp, len = 1260) {
    const arr = [start];
    for (let i = 1; i < len; i++) {
        const w = Math.sin(i / 19) * amp + Math.cos(i / 41) * (amp * 0.45);
        arr.push(Number((arr[i - 1] * (1 + drift + w)).toFixed(4)));
    }
    return arr;
}

function genDates(len = 1260) {
    const out = [];
    const cur = new Date("2026-12-11T00:00:00Z");
    while (out.length < len) {
        const d = cur.getUTCDay();
        if (d !== 0 && d !== 6) out.push(cur.toISOString().split("T")[0]);
        cur.setUTCDate(cur.getUTCDate() - 1);
    }
    return out.reverse();
}

const DATES = genDates(1260);

const TEST_UNIVERSE = [
    {
        ticker: "STX40", name: "Satrix 40 ETF", issuer: "Satrix", assetClass: "SA Equity",
        geography: "South Africa", risk: "Medium", ter: 0.10, yield: 3.6, r30: 1.5, r90: 4.2, r250: 15.2,
        volume: 450000, dailyVolumeZar: 38000000, aumZarMillions: 16500, inceptionDate: "2000-11-27",
        history: genHist(50, 0.00046, 0.0075, 1260), historyDates: DATES,
        holdings: [
            { name: "Naspers", weight: 11.2 }, { name: "FirstRand", weight: 7.4 },
            { name: "Standard Bank", weight: 6.1 }, { name: "Gold Fields", weight: 5.5 },
            { name: "Capitec", weight: 4.8 }, { name: "MTN", weight: 4.1 }
        ]
    },
    {
        ticker: "SYG500", name: "Sygnia Itrix S&P 500 ETF", issuer: "Sygnia", assetClass: "Global Equity",
        geography: "United States", risk: "High", ter: 0.20, yield: 1.3, r30: 2.1, r90: 6.0, r250: 21.4,
        volume: 190000, dailyVolumeZar: 21000000, aumZarMillions: 9200, inceptionDate: "2017-10-30",
        history: genHist(55, 0.00062, 0.0085, 1260), historyDates: DATES,
        holdings: [
            { name: "Microsoft", weight: 6.8 }, { name: "Apple", weight: 6.5 },
            { name: "NVIDIA", weight: 6.2 }, { name: "Amazon", weight: 3.8 }
        ]
    },
    {
        ticker: "STXWDM", name: "Satrix MSCI World ETF", issuer: "Satrix", assetClass: "Global Equity",
        geography: "Global", risk: "High", ter: 0.35, yield: 1.5, r30: 1.8, r90: 5.2, r250: 18.8,
        volume: 140000, dailyVolumeZar: 13500000, aumZarMillions: 11000, inceptionDate: "2017-07-25",
        history: genHist(52, 0.00056, 0.0078, 1260), historyDates: DATES,
        holdings: [
            { name: "Microsoft", weight: 4.5 }, { name: "Apple", weight: 4.3 },
            { name: "NVIDIA", weight: 4.1 }, { name: "Amazon", weight: 2.5 }
        ]
    },
    {
        ticker: "STXGVI", name: "Satrix SA Bond ETF", issuer: "Satrix", assetClass: "Fixed Income",
        geography: "South Africa", risk: "Low", ter: 0.25, yield: 9.4, r30: 0.8, r90: 2.4, r250: 11.8,
        volume: 240000, dailyVolumeZar: 10200000, aumZarMillions: 4800, inceptionDate: "2017-08-10",
        history: genHist(32, 0.00038, 0.0028, 1260), historyDates: DATES,
        holdings: [{ name: "RSA R2035", weight: 18 }, { name: "RSA R2030", weight: 16 }]
    },
    {
        ticker: "STXILB", name: "Satrix Inflation-Linked Bond ETF", issuer: "Satrix", assetClass: "Fixed Income",
        geography: "South Africa", risk: "Low", ter: 0.25, yield: 4.9, r30: 0.6, r90: 1.9, r250: 9.5,
        volume: 95000, dailyVolumeZar: 4100000, aumZarMillions: 2100, inceptionDate: "2017-02-24",
        history: genHist(18, 0.00032, 0.0024, 1260), historyDates: DATES,
        holdings: [{ name: "RSA I2038", weight: 19 }, { name: "RSA I2046", weight: 15 }]
    },
    {
        ticker: "GLD", name: "NewGold ETF", issuer: "Absa", assetClass: "Commodities",
        geography: "Global", risk: "Medium", ter: 0.30, yield: 0.0, r30: 1.9, r90: 5.5, r250: 24.0,
        volume: 110000, dailyVolumeZar: 45000000, aumZarMillions: 22000, inceptionDate: "2004-11-02",
        history: genHist(210, 0.00058, 0.0062, 1260), historyDates: DATES,
        holdings: [{ name: "Physical Gold Bullion", weight: 100 }]
    },
    {
        ticker: "STXDIV", name: "Satrix Dividend Plus ETF", issuer: "Satrix", assetClass: "SA Equity",
        geography: "South Africa", risk: "Medium", ter: 0.41, yield: 6.4, r30: 0.5, r90: 2.1, r250: 10.2,
        volume: 140000, dailyVolumeZar: 4800000, aumZarMillions: 3100, inceptionDate: "2007-08-30",
        history: genHist(2.6, 0.00034, 0.0080, 1260), historyDates: DATES,
        holdings: [{ name: "FirstRand", weight: 6.5 }, { name: "British American Tobacco", weight: 5.8 }]
    },
    {
        ticker: "HIGHFEE", name: "Expensive Concentrated Thematic ETF", issuer: "Niche", assetClass: "SA Equity",
        geography: "South Africa", risk: "High", ter: 0.92, yield: 0.2, r30: -3.2, r90: -6.5, r250: -4.0,
        volume: 1200, dailyVolumeZar: 85000, aumZarMillions: 95, inceptionDate: "2025-01-10",
        history: genHist(100, -0.00025, 0.0175, 400), historyDates: DATES.slice(-400),
        holdings: [{ name: "Single Speculative Co", weight: 48 }, { name: "Second Co", weight: 32 }]
    }
];

globalThis.etfs = TEST_UNIVERSE;

const { state } = await import("../js/core/state.js");
state.etfs = TEST_UNIVERSE;

const {
    PILLAR_KEYS,
    ETF_RANKING_CATEGORIES,
    calculateEtfQualityScore,
    computeEtfRankings,
    getCustomQualityWeights,
    setCustomQualityWeights,
    resetCustomQualityWeights,
    renderEtfResearchRankingsHtml,
    renderEtfQualityDetailCardHtml
} = await import("../js/modules/etfQualityScore.js");
const { filterAndSortScreenerEtfs } = await import("../js/modules/screener.js");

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
console.log("  ADVANCED ETF RESEARCH & SCORING ENGINE TEST SUITE (PROMPT 02)");
console.log("================================================================================");

console.log("\n--- 1. 5-PILLAR QUANTITATIVE ETF QUALITY SCORE (0–100) ---");
test("Computes deterministic 0–100 score across all 5 pillars and required sub-metrics", () => {
    resetCustomQualityWeights();
    const s1 = calculateEtfQualityScore(TEST_UNIVERSE[0], { etfsUniverse: TEST_UNIVERSE });
    const s2 = calculateEtfQualityScore(TEST_UNIVERSE[0], { etfsUniverse: TEST_UNIVERSE });
    assert.equal(s1.totalExact, s2.totalExact, "Score must be 100% deterministic and reproducible");
    assert.ok(s1.total >= 0 && s1.total <= 100);
    assert.deepEqual(PILLAR_KEYS, ["performance", "cost", "risk", "fundQuality", "diversification"]);

    // Verify all 5 pillars exist with formulas & sub-metrics
    PILLAR_KEYS.forEach(k => {
        const p = s1.pillars[k];
        assert.ok(p && p.formula && Array.isArray(p.subMetrics) && p.subMetrics.length >= 4, `Pillar ${k} incomplete`);
    });

    // Verify key sub-metrics requested by Prompt 02
    const perfIds = s1.pillars.performance.subMetrics.map(m => m.id);
    assert.ok(perfIds.includes("annualised_returns") && perfIds.includes("risk_adjusted_perf") && perfIds.includes("performance_consistency") && perfIds.includes("benchmark_relative") && perfIds.includes("rolling_12m"));

    const costIds = s1.pillars.cost.subMetrics.map(m => m.id);
    assert.ok(costIds.includes("ter") && costIds.includes("tracking_difference") && costIds.includes("tracking_error") && costIds.includes("transaction_costs"));

    const riskIds = s1.pillars.risk.subMetrics.map(m => m.id);
    assert.ok(riskIds.includes("annualised_volatility") && riskIds.includes("max_drawdown") && riskIds.includes("downside_deviation") && riskIds.includes("sortino_ratio") && riskIds.includes("sharpe_ratio") && riskIds.includes("var_95"));

    const fqIds = s1.pillars.fundQuality.subMetrics.map(m => m.id);
    assert.ok(fqIds.includes("size_liquidity") && fqIds.includes("trading_spreads") && fqIds.includes("inception_track_record") && fqIds.includes("replication_methodology") && fqIds.includes("distribution_consistency"));

    const divIds = s1.pillars.diversification.subMetrics.map(m => m.id);
    assert.ok(divIds.includes("constituent_count") && divIds.includes("top10_concentration") && divIds.includes("sector_concentration") && divIds.includes("country_exposure") && divIds.includes("currency_exposure") && divIds.includes("peer_overlap"));

    // Verify data source & last updated date transparency
    assert.ok(s1.dataSource && s1.dataSource.length > 5, "Exposes dataSource");
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(s1.lastUpdatedDate), `Exposes lastUpdatedDate (${s1.lastUpdatedDate})`);
});

test("Ranks institutional low-cost core ETF (STX40) decisively above expensive high-risk fund (HIGHFEE)", () => {
    const good = calculateEtfQualityScore(TEST_UNIVERSE.find(e => e.ticker === "STX40"), { etfsUniverse: TEST_UNIVERSE });
    const bad = calculateEtfQualityScore(TEST_UNIVERSE.find(e => e.ticker === "HIGHFEE"), { etfsUniverse: TEST_UNIVERSE });
    assert.ok(good.total > bad.total + 25, `Expected STX40 (${good.total}) >> HIGHFEE (${bad.total})`);
});

console.log("\n--- 2. ALL 9 INSTITUTIONAL ETF RANKINGS ---");
test("Generates all 9 required ETF rankings accurately", () => {
    const expectedIds = [
        "best_overall",
        "best_risk_adjusted",
        "lowest_cost",
        "best_dividend",
        "best_global",
        "best_sa_equity",
        "best_inflation",
        "best_defensive",
        "best_growth"
    ];
    assert.deepEqual(ETF_RANKING_CATEGORIES.map(c => c.id), expectedIds, "All 9 ranking categories present");

    expectedIds.forEach(catId => {
        const res = computeEtfRankings(catId, TEST_UNIVERSE, { limit: 10 });
        assert.ok(res.items.length > 0, `Ranking ${catId} returned 0 items`);
        assert.equal(res.items[0].rank, 1);
    });

    // Spot-check domain accuracy
    assert.equal(computeEtfRankings("lowest_cost", TEST_UNIVERSE).items[0].ticker, "STX40", "STX40 (0.10% TER) tops Lowest Cost");
    assert.ok(["STXGVI", "STXDIV"].includes(computeEtfRankings("best_dividend", TEST_UNIVERSE).items[0].ticker), "High-yield fund tops Best Dividend");
    assert.ok(["SYG500", "STXWDM"].includes(computeEtfRankings("best_global", TEST_UNIVERSE).items[0].ticker), "Global equity tops Best Global");
    assert.ok(["STXILB", "GLD"].includes(computeEtfRankings("best_inflation", TEST_UNIVERSE).items[0].ticker), "ILB or Gold tops Inflation Protection");
    assert.ok(["STXGVI", "STXILB"].includes(computeEtfRankings("best_defensive", TEST_UNIVERSE).items[0].ticker), "Low-vol bond ETF tops Best Defensive");
});

console.log("\n--- 3. CUSTOMISABLE SCORING WEIGHTS & PERSISTENCE ---");
test("Custom weights normalize to 100%, persist, alter scores, and reset cleanly", () => {
    const saved = setCustomQualityWeights({ performance: 60, cost: 10, risk: 10, fundQuality: 10, diversification: 10 });
    const sum = PILLAR_KEYS.reduce((s, k) => s + saved[k], 0);
    assert.equal(sum, 100, "Normalized weights sum to 100%");
    assert.deepEqual(getCustomQualityWeights(), saved);

    const gldPerfHeavy = calculateEtfQualityScore(TEST_UNIVERSE.find(e => e.ticker === "GLD"), { etfsUniverse: TEST_UNIVERSE });
    setCustomQualityWeights({ performance: 5, cost: 5, risk: 5, fundQuality: 5, diversification: 80 });
    const gldDivHeavy = calculateEtfQualityScore(TEST_UNIVERSE.find(e => e.ticker === "GLD"), { etfsUniverse: TEST_UNIVERSE });
    assert.ok(gldPerfHeavy.totalExact > gldDivHeavy.totalExact, `Weight change shifts single-commodity GLD score (${gldPerfHeavy.totalExact} vs ${gldDivHeavy.totalExact})`);

    const reset = resetCustomQualityWeights();
    assert.equal(reset.performance, 25);
    assert.equal(reset.cost, 20);
});

console.log("\n--- 4. SCREENER SEARCHABLE, SORTABLE & FILTERABLE QUALITY SCORE COLUMN ---");
test("Screener filters by minQualityScore, qualityTier, searches by score/grade, and sorts by Quality Score", () => {
    const sortedDesc = filterAndSortScreenerEtfs(TEST_UNIVERSE, { sortBy: "quality-desc" }, null);
    for (let i = 1; i < sortedDesc.length; i++) {
        assert.ok(sortedDesc[i - 1].quality.totalExact >= sortedDesc[i].quality.totalExact, "Sorted descending by Quality Score");
    }

    const sortedAsc = filterAndSortScreenerEtfs(TEST_UNIVERSE, { sortBy: "quality-asc" }, null);
    assert.equal(sortedAsc[0].etf.ticker, "HIGHFEE", "Lowest quality fund appears first on ascending sort");

    const min70 = filterAndSortScreenerEtfs(TEST_UNIVERSE, { minQualityScore: 70 }, null);
    assert.ok(min70.length > 0 && min70.every(x => x.quality.total >= 70), "Min Quality Score filter strictly enforced");

    const searchByThreshold = filterAndSortScreenerEtfs(TEST_UNIVERSE, { search: "75+" }, null);
    assert.ok(searchByThreshold.every(x => x.quality.total >= 75), "Search supports score threshold query ('75+')");

    const searchByTier = filterAndSortScreenerEtfs(TEST_UNIVERSE, { search: "elite" }, null);
    assert.ok(searchByTier.every(x => x.quality.rating === "ELITE"), "Search matches quality tier ('elite')");
});

console.log("\n--- 5. UI HTML RENDERERS ---");
test("Renders 9 Rankings Hub HTML and 5-Pillar Quality Detail Card HTML cleanly", () => {
    const rankHtml = renderEtfResearchRankingsHtml("best_overall");
    assert.ok(rankHtml.includes("Best Overall ETFs") && rankHtml.includes("Inflation Shield") && rankHtml.includes("Customise Weights"));
    const detailHtml = renderEtfQualityDetailCardHtml(TEST_UNIVERSE[0]);
    assert.ok(detailHtml.includes("5-Pillar Quantitative ETF Quality Score") && detailHtml.includes("Full Formula &amp; Metrics"));
});

console.log("\n================================================================================");
console.log(`  ETF SCORING ENGINE TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
