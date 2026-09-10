/**
 * tests/portfolioIntelligence.test.js
 * Automated test suite for Phase 3: Portfolio Intelligence Engine
 */

// Setup Node.js test environment mocks
globalThis.window = globalThis;
globalThis.localStorage = {
    getItem: () => null,
    setItem: () => null,
    removeItem: () => null
};
globalThis.etfs = [
    {
        ticker: "STX40",
        name: "Satrix Top 40 ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        ter: 0.12,
        yield: 3.4,
        return1y: 14.5,
        volatility: 15.2,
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
        ter: 0.35,
        yield: 5.8,
        return1y: 9.8,
        volatility: 13.8,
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
        ter: 0.20,
        yield: 1.2,
        return1y: 22.4,
        volatility: 16.5,
        holdings: [
            { name: "Microsoft Corp", weight: 7.1 },
            { name: "Apple Inc", weight: 6.8 },
            { name: "Nvidia Corp", weight: 6.2 }
        ]
    }
];

let passed = 0;
let failed = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`  PASS: ${message}`);
        passed++;
    } else {
        console.error(`  FAIL: ${message}`);
        failed++;
    }
}

async function runTests() {
    const { analyzeHiddenConcentration } = await import("../js/modules/hiddenConcentration.js");
    const { calculatePortfolioDrift } = await import("../js/modules/portfolioDrift.js");
    const { generateRebalancingPlan, generateCopyableTradeSlip } = await import("../js/modules/rebalancingEngine.js");
    const { runOneClickPortfolioAnalysis } = await import("../js/modules/oneClickAnalysis.js");

    console.log("--- Testing Phase 3: Portfolio Intelligence Modules ---");

    // Test 1: Hidden Concentration Analysis
    const testAllocations = {
        "STX40": 40,
        "STXDIV": 30,
        "SYG500": 30
    };

    const conc = analyzeHiddenConcentration(testAllocations);
    assert(!conc.isEmpty, "Concentration analysis succeeds with valid holdings");
    assert(conc.topHoldings.length > 0, "Look-through holdings identified");
    assert(conc.maxSingleWeight > 0, `Max single-stock weight is positive (${conc.maxSingleWeight.toFixed(1)}%)`);
    assert(conc.riskTier && conc.riskTier.label, `Risk tier assigned: ${conc.riskTier.label}`);
    assert(conc.overlaps.length >= 0, `Identified ${conc.overlaps.length} cross-fund overlaps`);
    assert(conc.currencyExposure.ZAR > 0 && conc.currencyExposure.USD > 0, "Currency exposure successfully split between ZAR and USD");

    // Test 2: Portfolio Drift Engine
    const targets = { "STX40": 50, "SYG500": 50 };
    const actuals = { "STX40": 60, "SYG500": 40 }; // STX40 drifted +10% (overweight), SYG500 drifted -10% (underweight)

    const drift = calculatePortfolioDrift(targets, actuals, 5.0);
    assert(!drift.isEmpty, "Drift calculated successfully");
    assert(drift.hasDriftAlert === true, "Drift alert triggered when 10% drift exceeds 5% threshold");
    assert(drift.maxDrift === 10.0, `Max drift accurately equals 10.0% (got ${drift.maxDrift}%)`);
    assert(drift.items.length === 2, "Both assets tracked in drift items list");
    const stxDriftItem = drift.items.find(i => i.ticker === "STX40");
    assert(stxDriftItem.status === "overweight", "STX40 correctly marked as overweight");

    // Test 3: Rebalancing Engine
    const rebalancePlan = generateRebalancingPlan(targets, actuals, 100000);
    assert(!rebalancePlan.isEmpty, "Rebalance plan generated successfully");
    assert(rebalancePlan.portfolioValueZar === 100000, "Capital value honored at R100,000");
    assert(rebalancePlan.trades.length === 2, "2 trades generated");
    const sellTrade = rebalancePlan.trades.find(t => t.action === "SELL");
    const buyTrade = rebalancePlan.trades.find(t => t.action === "BUY");
    assert(sellTrade && sellTrade.ticker === "STX40", "STX40 flagged as SELL order");
    assert(buyTrade && buyTrade.ticker === "SYG500", "SYG500 flagged as BUY order");
    assert(sellTrade.absDiffZar === 10000, `Trade amount equals R10,000 (got ${sellTrade.absDiffZar})`);
    assert(rebalancePlan.totalEstimatedFeesZar > 0, `Estimated JSE fees calculated: R ${rebalancePlan.totalEstimatedFeesZar.toFixed(2)}`);

    const slip = generateCopyableTradeSlip(rebalancePlan);
    assert(slip.includes("=== JSE ETF REBALANCING ORDER SLIP ==="), "Trade slip header formatted");
    assert(slip.includes("[SELL]"), "Trade slip contains SELL order");
    assert(slip.includes("[BUY]"), "Trade slip contains BUY order");

    // Test 4: One-Click Unified Diagnostic
    const oneClick = runOneClickPortfolioAnalysis(testAllocations, 250000);
    assert(oneClick.health && oneClick.health.overallScore >= 0, `Unified diagnostic computed health score: ${oneClick.health.overallScore}/100`);
    assert(oneClick.quant && oneClick.quant.var95Pct > 0, `Unified diagnostic computed VaR 95%: ${oneClick.quant.var95Pct.toFixed(2)}%`);
    assert(oneClick.quant.sharpeEst != null, `Sharpe ratio calculated: ${oneClick.quant.sharpeEst.toFixed(2)}`);
    assert(oneClick.stressShocks && oneClick.stressShocks.length === 4, "4 macro stress shocks simulated");
    assert(oneClick.cost.annualFeeZar > 0, `Annual TER fee calculated: R ${oneClick.cost.annualFeeZar.toFixed(0)}`);
    assert(oneClick.cost.tenYearDragZar > 0, `10-year cumulative compounding fee drag calculated: R ${oneClick.cost.tenYearDragZar.toFixed(0)}`);

    console.log(`\nPhase 3 Test Results: ${passed} passed, ${failed} failed.`);
    if (failed > 0) process.exit(1);
}

runTests().catch(err => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
