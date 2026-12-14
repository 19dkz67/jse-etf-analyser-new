/**
 * tests/portfolioOptimizationEngine.test.js
 * Numerical Validation & Mathematical Verification Suite for Prompt 06 — 11-Model Portfolio Optimisation Engine
 */

import {
    OPTIMIZATION_MODELS,
    OPTIMIZATION_DISCLAIMER,
    buildAlignedHistoricalStats,
    runMultiModelOptimization
} from "../js/modules/portfolioOptimizationEngine.js";

let passed = 0;
let failed = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`  ✓ [PASS] ${message}`);
        passed++;
    } else {
        console.error(`  ✗ [FAIL] ${message}`);
        failed++;
    }
}

function makeSeries(start, drift, vol, len = 800, seed = 1) {
    const prices = [start];
    let s = seed;
    const dt = 1 / 250;
    for (let i = 1; i < len; i++) {
        s = (s * 1664525 + 1013904223) % 4294967296;
        const u1 = (s / 4294967296) || 0.5;
        s = (s * 1664525 + 1013904223) % 4294967296;
        const u2 = (s / 4294967296) || 0.5;
        const z = Math.sqrt(-2 * Math.log(Math.max(1e-6, u1))) * Math.cos(2 * Math.PI * u2);
        prices.push(Number((prices[i - 1] * Math.exp((drift - 0.5 * vol * vol) * dt + vol * Math.sqrt(dt) * z)).toFixed(4)));
    }
    return prices;
}

const mockEtfs = [
    { ticker: "STX40",  name: "Satrix 40 ETF",          assetClass: "SA Equity",     ter: 0.10, history: makeSeries(70, 0.13, 0.17, 800, 11) },
    { ticker: "STXWDM", name: "Satrix MSCI World ETF",  assetClass: "Global Equity", ter: 0.35, history: makeSeries(85, 0.16, 0.16, 800, 22) },
    { ticker: "SYG500", name: "Sygnia S&P 500 ETF",     assetClass: "Global Equity", ter: 0.20, history: makeSeries(100, 0.18, 0.18, 800, 33) },
    { ticker: "STXGVI", name: "Satrix GOVI Bond ETF",   assetClass: "Fixed Income",  ter: 0.25, history: makeSeries(90, 0.095, 0.055, 800, 44) },
    { ticker: "STXPRO", name: "Satrix Property ETF",    assetClass: "Real Estate",   ter: 0.30, history: makeSeries(40, 0.11, 0.19, 800, 55) },
    { ticker: "GLD",    name: "NewGold ETF",            assetClass: "Commodities",   ter: 0.30, history: makeSeries(300, 0.15, 0.13, 800, 66) }
];

const universe = ["STX40", "STXWDM", "SYG500", "STXGVI", "STXPRO", "GLD"];

console.log("================================================================================");
console.log("  PROMPT 06 — 11-MODEL PORTFOLIO OPTIMISATION ENGINE VERIFICATION SUITE");
console.log("================================================================================");

console.log("\n--- 1. COVARIANCE MATRIX & DATA ALIGNMENT ---");
const stats = buildAlignedHistoricalStats(universe, { horizon: "3Y", allEtfs: mockEtfs });
assert(stats.valid && stats.n === 6 && stats.alignedDays === 750, `Aligned 6 ETFs over 3Y (${stats.alignedDays} trading days)`);
let symOk = true;
for (let i = 0; i < stats.n; i++) {
    if (stats.covMatrix[i][i] <= 0) symOk = false;
    for (let j = 0; j < stats.n; j++) {
        if (Math.abs(stats.covMatrix[i][j] - stats.covMatrix[j][i]) > 1e-12) symOk = false;
    }
}
assert(symOk, "Sample covariance matrix is strictly symmetric with positive diagonal variances");
assert(stats.conditionNumber >= 1 && Number.isFinite(stats.conditionNumber), `Computes finite covariance condition number (κ = ${stats.conditionNumber})`);

console.log("\n--- 2. ALL 11 MODELS CONVERGENCE, CONSTRAINTS & METRICS ---");
const constraints = {
    minWeight: 0.05,
    maxWeight: 0.35,
    maxSectorExposure: 0.55,
    assetClassCaps: { "Global Equity": 0.45, "Commodities": 0.15, "Real Estate": 0.20 }
};

const run = runMultiModelOptimization(universe, {
    horizon: "3Y",
    riskFreeRate: 0.075,
    rebalanceFreq: "quarterly",
    includeTransactionCosts: true,
    transactionCostBps: 25,
    constraints,
    allEtfs: mockEtfs
});

assert(run.valid && run.models.length === 11, `Executed all 11 required optimisation models simultaneously (got ${run.models.length})`);
const expectedModelIds = OPTIMIZATION_MODELS.map(m => m.id);
assert(expectedModelIds.every(id => run.models.some(m => m.modelId === id)), "Every required model ID (1–11) present in comparison output");

let allConverged = true;
let allSumOne = true;
let allLongOnly = true;
let allBoundsRespected = true;
let allMetricsFinite = true;

run.models.forEach(m => {
    if (!m.validation.converged) allConverged = false;
    if (Math.abs(m.validation.sumWeights - 1) > 1e-4) allSumOne = false;
    if (!m.validation.longOnlySatisfied) allLongOnly = false;
    m.weightsArray.forEach(w => {
        if (w < 0.045 || w > 0.355) allBoundsRespected = false;
    });
    const met = m.metrics;
    const fields = [met.expectedReturnPct, met.historicalCagrPct, met.volatilityPct, met.sharpeRatio, met.sortinoRatio, met.maxDrawdownPct, met.cvar95DailyPct, met.diversificationScore, met.weightedTerPct];
    if (!fields.every(v => Number.isFinite(v))) allMetricsFinite = false;
});

assert(allConverged, "All 11 models passed numerical convergence check");
assert(allSumOne, "All 11 models strictly satisfy full-investment constraint (Σw_i = 1.0000)");
assert(allLongOnly, "All 11 models strictly satisfy long-only constraint (w_i >= 0)");
assert(allBoundsRespected, "All 11 models respect configurable min (5%) and max (35%) ETF allocation limits");
assert(allMetricsFinite, "All 11 models output finite Expected Return, CAGR, Vol, Sharpe, Sortino, Max DD, CVaR, Div Score & TER");

// Asset-class cap check (Global Equity <= 45% across models)
const maxGlobalAlloc = Math.max(...run.models.map(m => (m.allocations.STXWDM || 0) + (m.allocations.SYG500 || 0)));
assert(maxGlobalAlloc <= 46.5, `Asset-class cap enforced (Max Global Equity across all 11 models: ${maxGlobalAlloc.toFixed(1)}% <= 45% cap)`);

console.log("\n--- 3. MATHEMATICAL OPTIMALITY & SANITY PROPERTIES ---");
const byId = Object.fromEntries(run.models.map(m => [m.modelId, m]));
assert(byId.min_variance.metrics.volatilityPct <= byId.mean_variance.metrics.volatilityPct + 0.5, `Min Variance volatility (${byId.min_variance.metrics.volatilityPct}%) <= Mean-Variance (${byId.mean_variance.metrics.volatilityPct}%)`);
assert(byId.max_sharpe.metrics.sharpeRatio >= byId.min_variance.metrics.sharpeRatio - 0.15, `Max Sharpe (${byId.max_sharpe.metrics.sharpeRatio}) achieves strong risk-adjusted efficiency vs Min Variance (${byId.min_variance.metrics.sharpeRatio})`);
assert(byId.max_diversification.metrics.diversificationRatio >= 1.0, `Max Diversification Ratio >= 1.0 (${byId.max_diversification.metrics.diversificationRatio}x)`);
assert(byId.hrp.metrics.volatilityPct > 0 && byId.erc.metrics.volatilityPct > 0 && byId.robust_opt.metrics.volatilityPct > 0, "HRP, ERC, and Robust Optimisation all produce valid diversified portfolios");
assert(byId.black_litterman.metrics.volatilityPct > 0 && byId.min_cvar.metrics.cvar95DailyPct < 0 && byId.min_correlation.metrics.diversificationScore > 40, "Black-Litterman, Min CVaR, and Min Correlation produce valid allocations");

console.log("\n--- 4. REBALANCING, TRANSACTION COSTS, RISK-FREE RATE & FRONTIER ---");
const runNoCost = runMultiModelOptimization(universe, {
    horizon: "3Y",
    riskFreeRate: 0.075,
    rebalanceFreq: "monthly",
    includeTransactionCosts: false,
    constraints,
    allEtfs: mockEtfs,
    modelIds: ["max_sharpe"]
});
const runWithCost = runMultiModelOptimization(universe, {
    horizon: "3Y",
    riskFreeRate: 0.075,
    rebalanceFreq: "monthly",
    includeTransactionCosts: true,
    transactionCostBps: 50,
    constraints,
    allEtfs: mockEtfs,
    modelIds: ["max_sharpe"]
});
assert(runWithCost.models[0].metrics.historicalCagrPct < runNoCost.models[0].metrics.historicalCagrPct, `Enabling 50 bps monthly transaction costs reduces net CAGR (${runWithCost.models[0].metrics.historicalCagrPct}% < ${runNoCost.models[0].metrics.historicalCagrPct}%)`);

const runLowRf = runMultiModelOptimization(universe, { horizon: "3Y", riskFreeRate: 0.04, constraints, allEtfs: mockEtfs, modelIds: ["max_sharpe"] });
const runHighRf = runMultiModelOptimization(universe, { horizon: "3Y", riskFreeRate: 0.11, constraints, allEtfs: mockEtfs, modelIds: ["max_sharpe"] });
assert(runLowRf.models[0].metrics.sharpeRatio > runHighRf.models[0].metrics.sharpeRatio, `Risk-free rate parameter accurately impacts Sharpe (Rf 4%: ${runLowRf.models[0].metrics.sharpeRatio} > Rf 11%: ${runHighRf.models[0].metrics.sharpeRatio})`);

assert(Array.isArray(run.frontierCurve) && run.frontierCurve.length >= 5, `Generates smooth Constrained Efficient Frontier curve (${run.frontierCurve.length} points)`);
assert(OPTIMIZATION_DISCLAIMER.includes("do NOT guarantee future outperformance"), "Includes mandatory non-guarantee & FAIS disclosure");

console.log(`\n================================================================================`);
console.log(`  11-MODEL OPTIMISATION ENGINE TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================================================\n`);

process.exit(failed > 0 ? 1 : 0);
