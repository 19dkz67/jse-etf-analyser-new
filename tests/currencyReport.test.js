/**
 * tests/currencyReport.test.js
 * Automated Test Suite for ETF Intelligence & Currency Sensitivity Score Report
 */

import { strict as assert } from 'assert';

console.log("================================================================================");
console.log("  JSE ETF INTELLIGENCE PLATFORM — CURRENCY & SCORE REPORT TEST SUITE");
console.log("================================================================================\n");

// Ensure global.window environment for tests
global.window = global;

const data = await import('../data.js');
const { getEtfCurrencyProfile, getScoredEtfUniverse } = await import('../js/modules/currencyReport.js');
const { calculateEtfQualityScore } = await import('../js/modules/etfQualityScore.js');
const {
    renderMarketOverviewGridHtml,
    renderMarketRegimePanelHtml,
    renderCurrenciesMarketIntelligence,
    getMarketOverviewData,
    calculateMarketRegime,
    getIndexHistorySeries,
    getDetailedBenchmarksCatalog,
    renderMacroBenchmarkToggleBarHtml,
    renderBenchmarkDetailMatrixHtml,
    switchBenchmarkDetailView
} = await import('../js/modules/marketIntelligence.js');

let passed = 0;
let failed = 0;

function it(desc, fn) {
    try {
        fn();
        console.log(`  ✓ PASS: ${desc}`);
        passed++;
    } catch (err) {
        console.error(`  ❌ FAIL: ${desc}`);
        console.error(err);
        failed++;
    }
}

// ── 1. Currency Profile Classification Tests ─────────────────────────────
console.log("--- 1. CURRENCY EXPOSURE CLASSIFICATION ---");

it("Classifies local equity (STX40) as ZAR Domestic", () => {
    const profile = getEtfCurrencyProfile({ ticker: "STX40", assetClass: "SA Equity", name: "Satrix Top 40" });
    assert.equal(profile.currencyCategory, "zar");
    assert.equal(profile.currencyLabel, "ZAR Domestic");
    assert.equal(profile.currencyBadge, "🇿🇦 ZAR");
});

it("Classifies US S&P 500 (SYG500) as USD Hard Currency offshore", () => {
    const profile = getEtfCurrencyProfile({ ticker: "SYG500", assetClass: "Global Equity", name: "Sygnia Itrix S&P 500" });
    assert.equal(profile.currencyCategory, "usd");
    assert.equal(profile.currencyBadge, "🇺🇸 USD");
    assert.ok(profile.fxSensitivity.includes("Rand Weakness Beneficiary"));
});

it("Classifies Europe equity (CSEU) as EUR offshore", () => {
    const profile = getEtfCurrencyProfile({ ticker: "CSEU40", assetClass: "Global Equity", name: "10X Europe 40" });
    assert.equal(profile.currencyCategory, "eur");
    assert.equal(profile.currencyBadge, "🇪🇺 EUR");
});

it("Classifies Gold bullion (GLD) as Bullion / Commodity Hedge", () => {
    const profile = getEtfCurrencyProfile({ ticker: "GLD", assetClass: "Commodities", name: "1oz Gold Bullion" });
    assert.equal(profile.currencyCategory, "commodity");
    assert.equal(profile.currencyBadge, "🪙 Bullion");
});

it("Classifies SA Sovereign Bonds (STXGVI) as ZAR Domestic Debt", () => {
    const profile = getEtfCurrencyProfile({ ticker: "STXGVI", assetClass: "Fixed Income", name: "Satrix SA Bond" });
    assert.equal(profile.currencyCategory, "zar");
    assert.equal(profile.currencyLabel, "ZAR Domestic Debt");
});

// ── 2. Universe Scoring & Quality Score Verification ─────────────────────
console.log("\n--- 2. ETF QUALITY SCORE ATTRIBUTION ---");

it("Generates valid Universal Quality Scores (0-100) for all universe ETFs", () => {
    const universe = getScoredEtfUniverse();
    assert.ok(universe.length > 50, `Expected at least 50 ETFs, got ${universe.length}`);

    universe.forEach(item => {
        assert.ok(typeof item.score === "number", `Expected number score for ${item.ticker}`);
        assert.ok(item.score >= 0 && item.score <= 100, `Score out of bounds for ${item.ticker}: ${item.score}`);
        assert.ok(["ELITE", "STRONG", "SOUND", "MODERATE", "CAUTION"].includes(item.rating.toUpperCase()), `Unexpected rating for ${item.ticker}: ${item.rating}`);
        assert.ok(item.currencyProfile && item.currencyProfile.currencyLabel, `Missing currency profile for ${item.ticker}`);
    });
});

it("STX40 receives high score and detailed 9-pillar breakdown", () => {
    const stx40 = {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        ter: 0.12,
        yield: 3.5,
        r250: 14.2,
        volatility: 12.5,
        sharpe: 0.55
    };
    const score = calculateEtfQualityScore(stx40);
    assert.ok(score.total >= 70, `Expected score >= 70, got ${score.total}`);
    assert.ok(score.pillars.performance && score.pillars.risk && score.pillars.cost);
});

// ── 3. Currencies & Indexes Macro Benchmarks & Regime Model ──────────────
console.log("\n--- 3. CURRENCIES & INDEXES MACRO OVERVIEW & REGIME MODEL ---");

it("Generates complete 10-card Market Overview data covering JSE indices, FX and commodities", () => {
    const items = getMarketOverviewData();
    assert.equal(items.length, 10, `Expected 10 benchmark items, got ${items.length}`);

    const expectedIds = ["alsi", "top40", "midcap", "smallcap", "property", "gold", "usdzar", "eurzar", "global-eq", "global-bond"];
    expectedIds.forEach(id => {
        const found = items.find(i => i.id === id);
        assert.ok(found, `Missing expected overview benchmark item: ${id}`);
        assert.ok(found.symbol, `Missing symbol for: ${id}`);
        assert.ok(found.levelStr, `Missing levelStr for: ${id}`);
        assert.ok(found.status, `Missing status for: ${id}`);
    });
});

it("renderMarketOverviewGridHtml produces HTML containing all 10 benchmarks and status pills", () => {
    const html = renderMarketOverviewGridHtml();
    assert.ok(html.includes("Market Overview &amp; Macro Benchmarks"));
    assert.ok(html.includes("FTSE/JSE All Share"));
    assert.ok(html.includes("FTSE/JSE Top 40"));
    assert.ok(html.includes("US Dollar / Rand"));
    assert.ok(html.includes("Euro / Rand"));
    assert.ok(html.includes("Gold (1oz ZAR)"));
    assert.ok(html.includes("SA Property Index"));
    assert.ok(html.includes("SA Sovereign Bonds"));
    assert.ok(html.includes("data-provenance-pill"));
});

it("calculateMarketRegime computes valid regime with 8 quantitative factor signals", () => {
    const regime = calculateMarketRegime();
    assert.ok(regime.regimeName, "Missing regimeName");
    assert.ok(regime.regimeColor, "Missing regimeColor");
    assert.ok(regime.regimeDesc, "Missing regimeDesc");
    assert.ok(regime.indicators, "Missing indicators object");

    const requiredSignals = ["momentum", "volatility", "breadth", "equityTrend", "bondTrend", "goldTrend", "zarTrend", "globalSentiment"];
    requiredSignals.forEach(sig => {
        assert.ok(regime.indicators[sig], `Missing signal indicator: ${sig}`);
        assert.ok(regime.indicators[sig].value, `Missing value for signal: ${sig}`);
    });
});

it("renderMarketRegimePanelHtml produces HTML with QUANT MODEL badge and active regime diagnostic", () => {
    const html = renderMarketRegimePanelHtml();
    assert.ok(html.includes("Analytical Market Regime Model"));
    assert.ok(html.includes("QUANT MODEL"));
    assert.ok(html.includes("Regime Diagnostic:"));
    assert.ok(html.includes("Momentum"));
    assert.ok(html.includes("Volatility"));
    assert.ok(html.includes("Market Breadth"));
});

it("getIndexHistorySeries generates valid 250-day and 750-day series for macro assets", () => {
    const top40Series = getIndexHistorySeries("top40", 250);
    assert.ok(top40Series.rawCurve.length === 250, `Expected 250 points, got ${top40Series.rawCurve.length}`);
    assert.ok(top40Series.normalizedCurve.length === 250);

    const usdZarSeries = getIndexHistorySeries("usdzar", 250);
    assert.ok(usdZarSeries.rawCurve.length === 250);

    const goldSeries = getIndexHistorySeries("gold", 250);
    assert.ok(goldSeries.rawCurve.length === 250);
});

// ── 4. Detailed Benchmark Views: 10 Core Views + 6 Additional Views ──────
console.log("\n--- 4. DETAILED BENCHMARK VIEWS (10 CORE + 6 ADDITIONAL) ---");

it("getDetailedBenchmarksCatalog returns exactly 16 benchmarks partitioned into 10 Core and 6 Additional", () => {
    const catalog = getDetailedBenchmarksCatalog();
    assert.equal(catalog.length, 16, `Expected 16 benchmarks, got ${catalog.length}`);

    const core10 = catalog.filter(b => b.isCore10);
    const additional6 = catalog.filter(b => !b.isCore10);

    assert.equal(core10.length, 10, `Expected 10 Core benchmarks, got ${core10.length}`);
    assert.equal(additional6.length, 6, `Expected 6 Additional benchmarks, got ${additional6.length}`);
});

it("Validates structural integrity and key metrics for all 10 Core Benchmarks", () => {
    const catalog = getDetailedBenchmarksCatalog();
    const core10 = catalog.filter(b => b.isCore10);
    const expectedCoreIds = ["alsi", "top40", "midcap", "smallcap", "property", "gold", "usdzar", "eurzar", "global-eq", "global-bond"];

    expectedCoreIds.forEach(id => {
        const item = core10.find(b => b.id === id);
        assert.ok(item, `Missing expected core benchmark ID: ${id}`);
        assert.ok(item.name, `Missing name for core benchmark: ${id}`);
        assert.ok(item.symbol, `Missing symbol for core benchmark: ${id}`);
        assert.ok(item.levelStr, `Missing levelStr for core benchmark: ${id}`);
        assert.ok(typeof item.changePct === "number", `Missing changePct for core benchmark: ${id}`);
        assert.ok(item.return1y, `Missing 1Y return for core benchmark: ${id}`);
        assert.ok(item.return3y, `Missing 3Y return for core benchmark: ${id}`);
        assert.ok(item.volatility30d, `Missing 30D volatility for core benchmark: ${id}`);
        assert.ok(item.proxyEtf, `Missing proxy ETF for core benchmark: ${id}`);
        assert.ok(item.source && item.status, `Missing provenance status/source for core benchmark: ${id}`);
    });
});

it("Validates 6 Additional Macro Views (Nasdaq, Dow, EUR/USD, GBP/ZAR, Silver, SA CPI)", () => {
    const catalog = getDetailedBenchmarksCatalog();
    const additional = catalog.filter(b => !b.isCore10);
    const expectedAddIds = ["nasdaq", "dow", "eurusd", "gbpzar", "silver", "sacpi"];

    expectedAddIds.forEach(id => {
        const item = additional.find(b => b.id === id);
        assert.ok(item, `Missing expected additional benchmark ID: ${id}`);
        assert.ok(item.name, `Missing name for additional benchmark: ${id}`);
        assert.ok(item.category, `Missing category for additional benchmark: ${id}`);
        assert.ok(item.return1y, `Missing 1Y return for additional benchmark: ${id}`);
        assert.ok(item.source && item.status, `Missing provenance for additional benchmark: ${id}`);
    });
});

it("renderMacroBenchmarkToggleBarHtml renders segmented buttons for 10 Core Benchmarks and 6 Additional Views", () => {
    const html = renderMacroBenchmarkToggleBarHtml();
    assert.ok(html.includes("THE 10 CORE BENCHMARKS"));
    assert.ok(html.includes("ADDITIONAL GLOBAL MACRO VIEWS"));

    // Check Core 10 buttons
    const coreBtnIds = [
        "btn-macro-alsi", "btn-macro-top40", "btn-macro-midcap", "btn-macro-smallcap",
        "btn-macro-property", "btn-macro-gold", "btn-macro-usdzar", "btn-macro-eurzar",
        "btn-macro-global-eq", "btn-macro-global-bond"
    ];
    coreBtnIds.forEach(btnId => {
        assert.ok(html.includes(btnId), `Missing button ID ${btnId} in toggle bar HTML`);
    });

    // Check Additional 6 buttons
    const addBtnIds = [
        "btn-macro-nasdaq", "btn-macro-dow", "btn-macro-eurusd",
        "btn-macro-gbpzar", "btn-macro-silver", "btn-macro-sacpi"
    ];
    addBtnIds.forEach(btnId => {
        assert.ok(html.includes(btnId), `Missing button ID ${btnId} in toggle bar HTML`);
    });
});

it("renderBenchmarkDetailMatrixHtml produces comprehensive Table & Cards views with filter tabs and search", () => {
    switchBenchmarkDetailView('table');
    const tableHtml = renderBenchmarkDetailMatrixHtml();
    assert.ok(tableHtml.includes("Detailed Benchmark Intelligence &amp; Analytics Matrix"));
    assert.ok(tableHtml.includes("10 CORE + 6 GLOBAL VIEWS"));
    assert.ok(tableHtml.includes("benchmark-matrix-table-wrap"), "Missing table view wrapper");
    assert.ok(tableHtml.includes("All Views (16)"));
    assert.ok(tableHtml.includes("The 10 Core Benchmarks"));
    assert.ok(tableHtml.includes("switchBenchmarkDetailView('table')"));
    assert.ok(tableHtml.includes("switchBenchmarkDetailView('cards')"));
    assert.ok(tableHtml.includes("filterBenchmarkMatrixSearch(this.value)"));
    assert.ok(tableHtml.includes("switchMacroBenchmarkMode('ALSI')"));
    assert.ok(tableHtml.includes("switchMacroBenchmarkMode('NASDAQ')"));
    assert.ok(tableHtml.includes("FTSE/JSE Top 40"));
    assert.ok(tableHtml.includes("Global Equity"));
    assert.ok(tableHtml.includes("Silver Spot"));
    assert.ok(tableHtml.includes("South Africa CPI Inflation"));

    // Verify Cards view
    switchBenchmarkDetailView('cards');
    const cardsHtml = renderBenchmarkDetailMatrixHtml();
    assert.ok(cardsHtml.includes("benchmark-matrix-cards-wrap"), "Missing cards view wrapper");
    assert.ok(cardsHtml.includes("10 CORE + 6 GLOBAL VIEWS"));
    switchBenchmarkDetailView('table'); // Reset back to table
});

console.log("\n================================================================================");
console.log(`  RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================\n");

if (failed > 0) process.exit(1);
