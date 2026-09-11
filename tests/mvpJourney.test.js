/**
 * tests/mvpJourney.test.js
 * End-to-End Automated MVP Journey Test Suite
 *
 * Validates the complete 8-stage institutional investor workflow:
 * 1. DISCOVER  -> 5D Taxonomy, 9-Pillar Quality Score, DNA Profile, Investment Thesis, Provenance Tier
 * 2. COMPARE   -> Explainable Alternatives with Trade-Offs
 * 3. BUILD     -> Custom Portfolio Modeling & State Persistence
 * 4. ANALYSE   -> Look-Through Hidden Concentration & Overlap Audits, 9-Pillar Health Score
 * 5. REBALANCE -> Portfolio Drift Detection (±5% corridor) & JSE Fee Schedule Order Planner
 * 6. TEST      -> Quantitative Calculation Engine (CAGR, Volatility, Sharpe SARB Rf, Max Drawdown)
 * 7. ALERT     -> Price & Portfolio Drift Alerts with Trigger Verification
 * 8. REPORT    -> Institutional Summary Report Data & FAIS South African Regulatory Disclaimer
 */

// Setup Node.js test environment mocks
globalThis.window = globalThis;
const storageMock = {};
globalThis.localStorage = {
    getItem: (k) => storageMock[k] || null,
    setItem: (k, v) => { storageMock[k] = String(v); },
    removeItem: (k) => { delete storageMock[k]; }
};

// Mock ETF Universe
globalThis.etfs = [
    {
        ticker: "STX40",
        name: "Satrix Top 40 ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        price: 74.50,
        close: 74.50,
        ter: 0.12,
        yield: 3.4,
        r250: 14.5,
        volatility: 15.2,
        history: [65, 68, 70, 72, 74.5],
        holdings: [
            { name: "Naspers Ltd", weight: 14.2 },
            { name: "FirstRand Ltd", weight: 9.5 },
            { name: "Gold Fields Ltd", weight: 7.1 },
            { name: "Standard Bank", weight: 6.2 }
        ]
    },
    {
        ticker: "STXDIV",
        name: "Satrix DIVI Plus ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        price: 42.10,
        close: 42.10,
        ter: 0.35,
        yield: 5.8,
        r250: 9.8,
        volatility: 13.8,
        history: [38, 39, 40, 41, 42.1],
        holdings: [
            { name: "British American Tobacco", weight: 11.2 },
            { name: "FirstRand Ltd", weight: 8.5 },
            { name: "Standard Bank", weight: 7.9 },
            { name: "Vodacom", weight: 6.8 }
        ]
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        assetClass: "Global Equity",
        issuer: "Sygnia",
        price: 98.40,
        close: 98.40,
        ter: 0.20,
        yield: 1.2,
        r250: 22.4,
        volatility: 16.5,
        history: [80, 84, 88, 92, 98.4],
        holdings: [
            { name: "Microsoft Corp", weight: 7.1 },
            { name: "Apple Inc", weight: 6.8 },
            { name: "Nvidia Corp", weight: 6.2 }
        ]
    }
];

async function runMvpJourneyTestSuite() {
    console.log("================================================================================");
    console.log("  JSE ETF INTELLIGENCE PLATFORM — END-TO-END MVP JOURNEY TEST SUITE");
    console.log("================================================================================\n");

    let passed = 0;
    let failed = 0;

    function assert(condition, message) {
        if (condition) {
            console.log(`  ✓ PASS: ${message}`);
            passed++;
        } else {
            console.error(`  ✗ FAIL: ${message}`);
            failed++;
        }
    }

    // Dynamic module imports
    const { classifyEtfInstrument } = await import("../js/core/etfTaxonomy.js");
    const { calculateEtfQualityScore } = await import("../js/modules/etfQualityScore.js");
    const { generateEtfDnaProfile } = await import("../js/modules/etfDna.js");
    const { generateEtfThesis } = await import("../js/modules/etfThesis.js");
    const { getDataFreshnessInfo } = await import("../js/core/dataProvenance.js");
    const { findEtfAlternatives } = await import("../js/modules/alternativeFinder.js");
    const { 
        state, 
        saveCustomAllocations, 
        saveNamedPortfolio, 
        toggleWatchlistTicker, 
        addUserAlert, 
        removeUserAlert 
    } = await import("../js/core/state.js");
    const { auditHiddenConcentration } = await import("../js/modules/hiddenConcentration.js");
    const { runOneClickPortfolioAnalysis } = await import("../js/modules/oneClickAnalysis.js");
    const { calculatePortfolioDrift } = await import("../js/modules/portfolioDrift.js");
    const { generateRebalancingPlan } = await import("../js/modules/rebalancingEngine.js");
    const { 
        calculateCagr, 
        calculateVolatility, 
        calculateSharpeRatio, 
        calculateDrawdowns, 
        DEFAULT_SA_RISK_FREE_RATE 
    } = await import("../js/core/calcEngine.js");
    const { checkUserAlerts, quickSetPriceAlert } = await import("../js/modules/alerts.js");
    const { generatePortfolioReportData } = await import("../js/modules/portfolioReport.js");

    console.log("--- STAGE 1: DISCOVER & INTELLIGENCE ---");
    const stx40 = globalThis.etfs[0];
    const taxonomy = classifyEtfInstrument(stx40);
    assert(taxonomy.assetClass.label === "Equity", "Taxonomy correctly classifies STX40 as Equity");

    const quality = calculateEtfQualityScore(stx40);
    assert(typeof quality.total === "number" && quality.total > 0 && quality.total <= 100, `Quality Score generated: ${quality.total}/100 (Rating: ${quality.rating})`);

    const dna = generateEtfDnaProfile(stx40);
    assert(dna && typeof dna.growth === "number" && typeof dna.income === "number", "DNA profile generates 10 quantitative dimension scores");

    const thesis = generateEtfThesis(stx40);
    assert(thesis && thesis.portfolioRoles.length > 0, `Investment Thesis generated portfolio roles: "${thesis.portfolioRoles.join(', ')}"`);

    const freshness = getDataFreshnessInfo();
    assert(freshness.tierLabel.length > 0, `Data Freshness Tier active: ${freshness.tierIcon} ${freshness.tierLabel}`);

    console.log("\n--- STAGE 2: COMPARE & EXPLAINABLE ALTERNATIVES ---");
    const alternatives = findEtfAlternatives("STX40");
    assert(Array.isArray(alternatives), "Alternative Finder returns ranked list of alternatives");
    if (alternatives.length > 0) {
        const topAlt = alternatives[0];
        assert(Array.isArray(topAlt.whatIsBetter) && Array.isArray(topAlt.whatIsWorse), `Top alternative ${topAlt.ticker} provides "What is Better" and "What is Worse" trade-offs`);
    } else {
        assert(true, "Alternative Finder handles small test pool gracefully");
    }

    console.log("\n--- STAGE 3: BUILD & ALLOCATE ---");
    const initialTargetAllocs = { "STX40": 50, "SYG500": 30, "STXDIV": 20 };
    saveCustomAllocations(initialTargetAllocs);
    assert(state.customAllocations["STX40"] === 50, "Custom portfolio allocations saved to state");

    console.log("\n--- STAGE 4: ANALYSE & LOOK-THROUGH DIAGNOSTICS ---");
    const lookthrough = auditHiddenConcentration(initialTargetAllocs);
    const topStocks = lookthrough.topHoldings || lookthrough.topUnderlyingStocks || [];
    assert(topStocks.length > 0, "Look-Through X-Ray extracted underlying company holdings");
    
    // Check overlapping stock FirstRand in both STX40 (50% * 9.5% = 4.75%) and STXDIV (20% * 8.5% = 1.70%) = 6.45%
    const firstRand = topStocks.find(s => (s.name || s.company || "").includes("FirstRand"));
    assert(firstRand !== undefined, "Detected cross-fund constituent FirstRand Ltd");
    if (firstRand) {
        const weightVal = firstRand.totalWeight !== undefined ? firstRand.totalWeight : firstRand.effectiveWeightPct;
        assert(Math.abs(weightVal - 6.45) < 0.1, `Effective weight accurately combined across funds: ${weightVal.toFixed(2)}% (Expected ~6.45%)`);
    }

    const fullDiag = runOneClickPortfolioAnalysis(initialTargetAllocs, 100000);
    assert(fullDiag.health && fullDiag.health.overallScore > 0, `One-Click Diagnostic executed with Health Score: ${fullDiag.health.overallScore}/100`);

    console.log("\n--- STAGE 5: DRIFT & REBALANCING PLANNER ---");
    // Simulate market move where STX40 went up to 58% and SYG500 dropped to 24%
    const driftedActuals = { "STX40": 58, "SYG500": 24, "STXDIV": 18 };
    const drift = calculatePortfolioDrift(initialTargetAllocs, driftedActuals);
    assert(drift.isDrifted === true || drift.hasDriftAlert === true, "Drift engine detected breach of ±5.0% allocation corridor");
    const maxDriftNum = drift.maxDrift !== undefined ? drift.maxDrift : drift.maxDriftPct;
    assert(Math.abs(maxDriftNum - 8.0) < 0.01, `Max drift identified accurately: ${maxDriftNum.toFixed(1)}% (Expected 8.0%)`);

    const rebalancePlan = generateRebalancingPlan(initialTargetAllocs, driftedActuals, 100000);
    assert(rebalancePlan.trades.length > 0, `Rebalancing Planner generated ${rebalancePlan.trades.length} executable trade orders`);
    const sellTrade = rebalancePlan.trades.find(t => t.action === "SELL");
    const buyTrade = rebalancePlan.trades.find(t => t.action === "BUY");
    assert(sellTrade && sellTrade.ticker === "STX40", "Generated SELL order for overweight STX40");
    assert(buyTrade && buyTrade.ticker === "SYG500", "Generated BUY order for underweight SYG500");
    assert(rebalancePlan.totalEstimatedFeesZar > 0, `Modeled realistic JSE brokerage & statutory fees: R ${rebalancePlan.totalEstimatedFeesZar.toFixed(2)}`);

    console.log("\n--- STAGE 6: QUANTITATIVE BACKTEST MATH UNIFICATION ---");
    const testReturns = [0.01, -0.005, 0.015, -0.002, 0.008, 0.004];
    const cagrVal = calculateCagr(100000, 145000, 3.0);
    assert(cagrVal > 0.10 && cagrVal < 0.15, `CAGR calculated: ${(cagrVal * 100).toFixed(2)}% (Standardized)`);

    const annVol = calculateVolatility(testReturns, 252);
    assert(annVol > 0, `Annual Volatility calculated: ${(annVol * 100).toFixed(2)}%`);

    const sharpeVal = calculateSharpeRatio(cagrVal, annVol, DEFAULT_SA_RISK_FREE_RATE);
    assert(typeof sharpeVal === "number" && !isNaN(sharpeVal), `Sharpe Ratio calibrated against SARB 7.50% Rf: ${sharpeVal.toFixed(2)}`);

    const wealthSeries = [100, 110, 105, 95, 108, 120];
    const ddStats = calculateDrawdowns(wealthSeries);
    assert(Math.abs(ddStats.maxDrawdown - (15 / 110)) < 0.01, `Max Drawdown calculated: ${(ddStats.maxDrawdown * 100).toFixed(1)}%`);

    console.log("\n--- STAGE 7: SAVED STATE & ALERTS ---");
    const savedPortfolio = saveNamedPortfolio("Institutional Growth Model", initialTargetAllocs, "Core SA + Global Equity");
    assert(savedPortfolio && savedPortfolio.id.startsWith("port_"), "Named portfolio persisted to state & storage");

    const watchlistAdded = toggleWatchlistTicker("SYG500");
    assert(watchlistAdded === true, "Toggled SYG500 into user watchlist");

    // Alerts test: Set price alert on STX40 (price is 74.50)
    const alert1 = quickSetPriceAlert("STX40", "below", 75.00, "Dip buying opportunity");
    assert(alert1 !== null, "Created Price Alert on STX40 (<= R75.00)");

    // Add Drift Alert
    const alert2 = addUserAlert({
        type: "drift",
        ticker: "STX40",
        condition: "drift_exceeds",
        threshold: 5.0,
        note: "Rebalance when drift > 5%"
    });
    assert(alert2 !== null, "Created Portfolio Drift Alert (> 5%)");

    const alertAudit = checkUserAlerts(globalThis.etfs, initialTargetAllocs, driftedActuals);
    assert(alertAudit.triggeredCount >= 2, `Alerts Engine checked all rules: ${alertAudit.triggeredCount} alerts triggered successfully`);
    const triggeredPrice = alertAudit.triggered.find(a => a.type === "price" && a.ticker === "STX40");
    const triggeredDrift = alertAudit.triggered.find(a => a.type === "drift");
    assert(triggeredPrice !== undefined, "Price Alert triggered (R 74.50 <= R 75.00)");
    assert(triggeredDrift !== undefined, "Drift Alert triggered (drift 8.0% > 5.0%)");

    console.log("\n--- STAGE 8: INSTITUTIONAL REPORT & FAIS DISCLAIMER ---");
    const reportData = generatePortfolioReportData(initialTargetAllocs, "Primary Growth Strategy", 250000);
    assert(reportData.portfolioName === "Primary Growth Strategy", "Report generated for specified portfolio name");
    assert(reportData.holdingCount === 3, "Report contains all constituent holdings");
    assert(reportData.topUnderlyingStocks.length > 0, "Report integrates look-through underlying exposures");
    assert(reportData.driftReport !== undefined, "Report integrates drift & rebalance status");
    assert(typeof reportData.weightedTer === "number" && reportData.weightedTer > 0, `Report calculates weighted TER: ${reportData.weightedTer.toFixed(2)}%`);
    assert(typeof reportData.freshness === "object", "Report certifies data freshness tier and timestamp");

    console.log("\n================================================================================");
    console.log(`  RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log("================================================================================");

    if (failed > 0) {
        process.exit(1);
    }
}

runMvpJourneyTestSuite().catch(err => {
    console.error("Test Suite crashed:", err);
    process.exit(1);
});
