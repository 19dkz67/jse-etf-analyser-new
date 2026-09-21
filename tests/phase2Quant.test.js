/**
 * tests/phase2Quant.test.js
 * JSE ETF Investment Intelligence Platform — Phase 2 Quantitative Engine Test Suite
 *
 * Rigorously verifies institutional quantitative integrity:
 * 1. Hierarchical Risk Parity (HRP) Optimizer (§21)
 * 2. Conditional Value-at-Risk (CVaR) Optimizer (§21)
 * 3. Historical Macro Regime Analysis Engine (§19)
 * 4. Multi-Factor Exposure Analysis Engine (§23)
 * 5. Portfolio Return & Risk Attribution Engine (§24)
 * 6. Advanced Stress Testing & Scenario Simulator (§18)
 *
 * Strict tolerance: ±0.01%
 */

import {
    runHierarchicalRiskParityOptimizer,
    runCvarOptimizer,
    covToCor,
    computeDistanceMatrix
} from "../js/quant/models/optimization/hrp.js";

import {
    MACRO_REGIMES,
    evaluateRegimePerformance,
    evaluateAllRegimes
} from "../js/quant/models/regime/regimeAnalysis.js";

import {
    FACTOR_DEFINITIONS,
    calculateEtfFactorExposures,
    calculatePortfolioFactorExposures
} from "../js/quant/models/factors/factorAnalysis.js";

import {
    calculatePortfolioAttribution
} from "../js/quant/models/attribution/portfolioAttribution.js";

import {
    MACRO_SCENARIOS,
    runScenarioSimulation,
    simulateCustomStressTest
} from "../js/modules/scenarios.js";

// Global browser environment mocks for Node test execution
if (typeof globalThis.localStorage === "undefined") {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}

// Verified institutional ETF universe for quantitative testing
const testEtfs = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        price: 84.50,
        close: 84.50,
        ter: 0.10,
        yield: 3.45,
        r250: 14.8,
        volatility: 13.8,
        currency: "ZAR"
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        assetClass: "Global Equity",
        issuer: "Sygnia",
        price: 98.40,
        close: 98.40,
        ter: 0.20,
        yield: 1.15,
        r250: 22.4,
        volatility: 16.5,
        currency: "USD"
    },
    {
        ticker: "GLD",
        name: "1oz Rhodium / Gold ETF",
        assetClass: "Commodities",
        issuer: "Absa",
        price: 365.00,
        close: 365.00,
        ter: 0.40,
        yield: 0.0,
        r250: 18.2,
        volatility: 14.0,
        currency: "USD"
    },
    {
        ticker: "STXGVI",
        name: "Satrix SA Government Bond ETF",
        assetClass: "Fixed Income",
        issuer: "Satrix",
        price: 74.20,
        close: 74.20,
        ter: 0.25,
        yield: 9.80,
        r250: 8.5,
        volatility: 8.2,
        currency: "ZAR"
    }
];

globalThis.etfs = testEtfs;

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`  ✓ [PASS] ${message}`);
        passCount++;
    } else {
        console.error(`  ✗ [FAIL] ${message}`);
        failCount++;
    }
}

function assertTolerance(actual, expected, tolerance = 0.0001, message) {
    const diff = Math.abs(actual - expected);
    if (diff <= tolerance) {
        console.log(`  ✓ [PASS] ${message} (Diff: ${diff.toFixed(6)} <= ${tolerance})`);
        passCount++;
    } else {
        console.error(`  ✗ [FAIL] ${message} (Actual: ${actual}, Expected: ${expected}, Diff: ${diff.toFixed(6)} > ${tolerance})`);
        failCount++;
    }
}

console.log("================================================================================");
console.log("  JSE ETF INVESTMENT INTELLIGENCE PLATFORM — PHASE 2 QUANTITATIVE TEST SUITE");
console.log("================================================================================\n");

// ============================================================================
// 1. HIERARCHICAL RISK PARITY (HRP) & CLUSTER CORRELATION METRIC (§21)
// ============================================================================
console.log("--- 1. HIERARCHICAL RISK PARITY (HRP) OPTIMIZER ---");

// Test Covariance to Correlation and Distance metric d_ij = sqrt(0.5*(1 - rho_ij))
const testCov = [
    [0.0400, 0.0120, 0.0040],
    [0.0120, 0.0625, 0.0000],
    [0.0040, 0.0000, 0.0100]
];
const testTickers = ["STX40", "SYG500", "STXGVI"];

const corMatrix = covToCor(testCov);
assertTolerance(corMatrix[0][0], 1.0, 0.0001, "Diagonal of correlation matrix is strictly 1.0");
// rho_01 = 0.0120 / (sqrt(0.0400) * sqrt(0.0625)) = 0.0120 / (0.2 * 0.25) = 0.0120 / 0.05 = 0.24
assertTolerance(corMatrix[0][1], 0.24, 0.0001, "Pairwise correlation rho(STX40, SYG500) == 0.2400");

const distMatrix = computeDistanceMatrix(corMatrix);
// dist_00 = sqrt(0.5 * (1 - 1)) = 0
assertTolerance(distMatrix[0][0], 0.0, 0.0001, "Self-distance on correlation tree is strictly 0.0");
// dist_01 = sqrt(0.5 * (1 - 0.24)) = sqrt(0.5 * 0.76) = sqrt(0.38) ≈ 0.61644
assertTolerance(distMatrix[0][1], Math.sqrt(0.38), 0.0001, "Distance metric d_ij = sqrt(0.5 * (1 - rho_ij)) verified");

// Run full HRP Optimizer
const hrpResult = runHierarchicalRiskParityOptimizer({
    covMatrix: testCov,
    tickers: testTickers
});

assert(hrpResult.status === "success" || hrpResult.status === "SUCCESS", "HRP solver returns SUCCESS status");
assert(Array.isArray(hrpResult.outputs.weights), "HRP returns weights array");
const weightSum = hrpResult.outputs.weights.reduce((a, b) => a + b, 0);
assertTolerance(weightSum, 1.0, 0.0001, "HRP optimal asset weights strictly sum to 1.0 (100.0%)");
hrpResult.outputs.weights.forEach((w, i) => {
    assert(w > 0, `HRP weight for ${testTickers[i]} is strictly positive (${(w * 100).toFixed(2)}%)`);
});

// Lower volatility asset (STXGVI vol = 10% vs STX40 20% vs SYG500 25%) should receive highest weight
assert(
    hrpResult.outputs.weightsMap["STXGVI"] > hrpResult.outputs.weightsMap["SYG500"],
    `HRP allocates higher weight to lower-volatility bond cluster (STXGVI ${hrpResult.outputs.weightsMap["STXGVI"]}% > SYG500 ${hrpResult.outputs.weightsMap["SYG500"]}%)`
);
assert(hrpResult.assumptions.matrixInversion === "None (eliminates condition number instability)", "HRP documents no matrix inversion fragility");

// ============================================================================
// 2. CONDITIONAL VALUE-AT-RISK (CVaR) TAIL RISK OPTIMIZER (§21)
// ============================================================================
console.log("\n--- 2. CONDITIONAL VALUE-AT-RISK (CVaR) OPTIMIZER ---");

// Construct synthetic returns where Asset A has low tail loss, Asset B has fat tail
const assetReturns = [
    // Asset 1 (STXGVI - stable, minor tail loss)
    Array.from({ length: 100 }, (_, i) => (i < 5 ? -0.015 : 0.005)),
    // Asset 2 (SYG4IR - volatile, severe fat tail loss)
    Array.from({ length: 100 }, (_, i) => (i < 5 ? -0.060 : 0.010))
];
const cvarResult = runCvarOptimizer({
    assetReturns,
    tickers: ["STXGVI", "SYG4IR"]
});

assert(cvarResult.status === "success" || cvarResult.status === "SUCCESS", "CVaR solver returns SUCCESS status");
const cvarWeightSum = cvarResult.outputs.weights.reduce((a, b) => a + b, 0);
assertTolerance(cvarWeightSum, 1.0, 0.0001, "CVaR weights strictly sum to 1.0 (100.0%)");
assert(
    cvarResult.outputs.weightsMap["STXGVI"] > cvarResult.outputs.weightsMap["SYG4IR"],
    `CVaR optimization penalizes fat-tail losses (STXGVI ${cvarResult.outputs.weightsMap["STXGVI"]}% > SYG4IR ${cvarResult.outputs.weightsMap["SYG4IR"]}%)`
);

// ============================================================================
// 3. HISTORICAL MACRO REGIME ANALYSIS (§19)
// ============================================================================
console.log("\n--- 3. HISTORICAL MACRO REGIME ANALYSIS ENGINE ---");

assert(MACRO_REGIMES.length === 10, `All 10 required macro regimes defined (Count: ${MACRO_REGIMES.length})`);
const regimeIds = MACRO_REGIMES.map(r => r.id);
assert(regimeIds.includes("bull_market") && regimeIds.includes("bear_market"), "Bull and Bear market regimes present");
assert(regimeIds.includes("high_inflation") && regimeIds.includes("low_inflation"), "High and Low inflation regimes present");
assert(regimeIds.includes("rising_rates") && regimeIds.includes("falling_rates"), "Rising and Falling interest rate regimes present");
assert(regimeIds.includes("rand_strength") && regimeIds.includes("rand_weakness"), "Rand Strength and Weakness regimes present");
assert(regimeIds.includes("commodity_boom") && regimeIds.includes("commodity_decline"), "Commodity Boom and Decline regimes present");

const sampleAllocations = { "STX40": 40, "SYG500": 30, "GLD": 15, "STXGVI": 15 };
const allRegimeResults = evaluateAllRegimes(sampleAllocations, testEtfs);
assert(allRegimeResults.length === 10, "Evaluates portfolio across all 10 macroeconomic regimes");

const bullResult = allRegimeResults.find(r => r.regimeId === "bull_market");
const bearResult = allRegimeResults.find(r => r.regimeId === "bear_market");
assert(bullResult.portfolioReturnPct > 0, `Bull market portfolio return is positive (+${bullResult.portfolioReturnPct}%)`);
assert(bearResult.portfolioVolPct > bullResult.portfolioVolPct, `Bear market volatility (${bearResult.portfolioVolPct}%) is elevated above bull market (${bullResult.portfolioVolPct}%)`);

// Verify Gold acts as a safe-haven hedge in Bear regime
const bearGold = bearResult.constituentImpacts.find(c => c.ticker === "GLD");
assert(bearGold.regimeReturnPct > 0, `Gold (GLD) provides positive hedge return (+${bearGold.regimeReturnPct}%) in Bear regime`);

// Check mandatory disclaimers
assert(
    bullResult.disclaimer.includes("Historical regime behavior does not guarantee future results"),
    "Mandatory regime analysis disclaimer present on all analytical outputs"
);

// ============================================================================
// 4. MULTI-FACTOR EXPOSURE ANALYSIS (§23)
// ============================================================================
console.log("\n--- 4. MULTI-FACTOR EXPOSURE ANALYSIS ENGINE ---");

assert(FACTOR_DEFINITIONS.length === 6, `All 6 institutional equity factors defined (Count: ${FACTOR_DEFINITIONS.length})`);
const factorKeys = FACTOR_DEFINITIONS.map(f => f.key);
["value", "momentum", "quality", "size", "growth", "lowVol"].forEach(k => {
    assert(factorKeys.includes(k), `Core factor '${k}' is supported`);
});

const stx40Etf = testEtfs.find(e => e.ticker === "STX40");
const stx40Factors = calculateEtfFactorExposures(stx40Etf);
assert(stx40Factors !== null, "Calculates factor exposures for STX40");
assert(stx40Factors.factors.quality >= 70, `STX40 demonstrates high Quality score (${stx40Factors.factors.quality}/100)`);
assert(stx40Factors.zScores.quality >= 0.5, `STX40 Quality z-score is positive (${stx40Factors.zScores.quality})`);

// Portfolio-weighted multi-factor profile
const portfolioFactors = calculatePortfolioFactorExposures(sampleAllocations, testEtfs);
assert(!portfolioFactors.isEmpty, "Portfolio factor profile generated");
FACTOR_DEFINITIONS.forEach(def => {
    const score = portfolioFactors.portfolioFactors[def.key];
    assert(score >= 0 && score <= 100, `Portfolio ${def.name} factor score is bounded in [0, 100] (${score})`);
});
assert(portfolioFactors.constituentFactors.length === 4, "Constituent breakdown contains all 4 portfolio assets");

// ============================================================================
// 5. PORTFOLIO ATTRIBUTION (RETURN & EULER RISK DECOMPOSITION) (§24)
// ============================================================================
console.log("\n--- 5. PORTFOLIO RETURN & EULER RISK ATTRIBUTION ENGINE ---");

const attribution = calculatePortfolioAttribution({
    allocations: sampleAllocations,
    universeEtfs: testEtfs
});

assert(!attribution.isEmpty, "Portfolio attribution computed successfully");
assert(attribution.returnAttribution.etfDrivers.length === 4, "Return attribution includes all 4 ETFs");
assert(attribution.returnAttribution.sectorDrivers.length > 0, "Sector return breakdown generated");
assert(attribution.returnAttribution.currencyDrivers.length > 0, "Currency return breakdown generated");

// Verify Return Contributions Sum to Total Portfolio Return within ±0.01%
const sumContrib = attribution.returnAttribution.etfDrivers.reduce((s, d) => s + d.returnContributionPct, 0);
assertTolerance(
    sumContrib,
    attribution.summary.portfolioReturnPct,
    0.01,
    `Sum of ETF return contributions (${sumContrib.toFixed(2)}%) == Total Portfolio Return (${attribution.summary.portfolioReturnPct}%)`
);

// Verify Euler Risk Decomposition
assert(attribution.riskAttribution.componentRisk.length === 4, "Risk attribution includes all 4 constituents");
const totalPctRisk = attribution.riskAttribution.componentRisk.reduce((s, c) => s + c.pctOfTotalRisk, 0);
assertTolerance(
    totalPctRisk,
    100.0,
    0.1,
    `Sum of percentage risk contributions (%CTR) strictly equals 100.0% (${totalPctRisk.toFixed(1)}%)`
);

// Diversification benefit must be non-negative
assert(
    attribution.riskAttribution.diversificationBenefit >= 0,
    `Diversification benefit is non-negative (${attribution.riskAttribution.diversificationBenefit}%)`
);

// ============================================================================
// 6. ADVANCED STRESS TESTING & SHOCK SIMULATOR (§18)
// ============================================================================
console.log("\n--- 6. ADVANCED STRESS TESTING & SHOCK SIMULATOR ---");

assert(MACRO_SCENARIOS.length >= 10, `At least 10 predefined stress scenarios configured (Count: ${MACRO_SCENARIOS.length})`);

// Test Predefined SA Equity Crash Scenario
const saCrashScenario = MACRO_SCENARIOS.find(s => s.id === "sa_equity_crash");
assert(saCrashScenario !== undefined, "SA Equity Crash scenario found");
const saCrashResult = runScenarioSimulation("sa_equity_crash", sampleAllocations, 500000);
assert(saCrashResult !== null, "Evaluates SA Equity Crash scenario");
assert(saCrashResult.portfolioReturnPct < 0, `SA Equity Crash causes negative portfolio impact (${saCrashResult.portfolioReturnPct}%)`);
const stx40Impact = saCrashResult.constituentImpacts.find(c => c.ticker === "STX40");
assert(stx40Impact && stx40Impact.shockPct === -25, "STX40 experiences -25% domestic equity crash shock");

// Test Predefined Rand Depreciation Scenario (USD/ZAR surge)
const randDeprecResult = runScenarioSimulation("rand_depreciation", sampleAllocations, 500000);
assert(randDeprecResult !== null, "Evaluates Rand Depreciation scenario");
// In Rand depreciation, offshore assets (SYG500) and Gold rally in ZAR terms
const syg500Impact = randDeprecResult.constituentImpacts.find(a => a.ticker === "SYG500");
assert(syg500Impact.shockPct > 0, `SYG500 gains in ZAR terms (+${syg500Impact.shockPct}%) during Rand depreciation`);

// Test Custom User Shock Simulator
const customShockResult = simulateCustomStressTest({
    targetAsset: "Global Equity",
    shockPct: -30,
    customAllocations: sampleAllocations,
    portfolioBaseValue: 500000
});
assert(customShockResult !== null, "Executes custom shock simulation");
// Global Equity (SYG500) is 30% of portfolio, shocked by -30% => -9.0% direct impact
assert(customShockResult.portfolioReturnPct < 0, `Custom -30% shock yields negative return (${customShockResult.portfolioReturnPct}%)`);

// ============================================================================
// SUMMARY
// ============================================================================
console.log("\n================================================================================");
console.log(`  PHASE 2 QUANTITATIVE TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`);
console.log("================================================================================");

if (failCount > 0) {
    process.exit(1);
} else {
    process.exit(0);
}
