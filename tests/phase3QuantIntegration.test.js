/**
 * tests/phase3QuantIntegration.test.js
 * Automated test suite for Phase 3:
 * Quantitative Analytics, Multi-Objective Optimization, Covariance Regularization & Backtesting
 */

import assert from "node:assert";

// Polyfill global environment
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}
if (typeof globalThis.localStorage === "undefined") {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}
if (typeof globalThis.sessionStorage === "undefined") {
    const store = new Map();
    globalThis.sessionStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}

// Mock Canonical ETF Universe
globalThis.etfs = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        ter: 0.12,
        isOffshore: false,
        history: [100, 102, 101, 104, 103, 106, 108, 107, 109, 112]
    },
    {
        ticker: "CTOP50",
        name: "CoreShares Top 50 ETF",
        assetClass: "SA Equity",
        issuer: "10X",
        ter: 0.20,
        isOffshore: false,
        // Highly collinear with STX40 (rho > 0.99)
        history: [100.1, 102.05, 101.1, 104.05, 103.1, 106.05, 108.05, 107.1, 109.05, 112.05]
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        assetClass: "Global Equity",
        issuer: "Sygnia",
        ter: 0.20,
        isOffshore: true,
        history: [200, 204, 203, 208, 207, 212, 215, 214, 220, 225]
    },
    {
        ticker: "STXILB",
        name: "Satrix SA Inflation Linked Bond ETF",
        assetClass: "Fixed Income",
        issuer: "Satrix",
        ter: 0.25,
        isOffshore: false,
        history: [50, 50.2, 50.1, 50.3, 50.4, 50.35, 50.5, 50.6, 50.7, 50.8]
    },
    {
        ticker: "GLD",
        name: "1nvest Gold ETF",
        assetClass: "Commodities",
        issuer: "1nvest",
        ter: 0.40,
        isOffshore: false,
        history: [300, 298, 302, 305, 303, 308, 310, 312, 315, 318]
    }
];

let passed = 0;
let failed = 0;

function it(desc, fn) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${desc}`);
        passed++;
    } catch (err) {
        console.error(`  ✗ [FAIL] ${desc}: ${err.message}`);
        failed++;
    }
}

async function runPhase3QuantIntegrationSuite() {
    console.log("================================================================================");
    console.log("  JSE ETF INTELLIGENCE PLATFORM — PHASE 3 QUANT INTEGRATION TEST SUITE");
    console.log("================================================================================");

    const calcEngine = await import("../js/core/calcEngine.js");
    const matrixEngine = await import("../js/quant/core/matrix.js");
    const optimizers = await import("../js/quant/models/optimization/optimizers.js");
    const covariance = await import("../js/quant/models/covariance/covariance.js");
    const stress = await import("../js/quant/models/stress/stressModel.js");
    const oneClick = await import("../js/modules/oneClickAnalysis.js");

    // ========================================================================
    // 1. COVARIANCE SHRINKAGE & REGULARIZATION (TASK 3.2)
    // ========================================================================
    console.log("\n--- 1. COVARIANCE SHRINKAGE & REGULARIZATION ---");

    const rSTX40 = calcEngine.calculateDailyReturns(globalThis.etfs[0].history);
    const rCTOP50 = calcEngine.calculateDailyReturns(globalThis.etfs[1].history);
    const rSYG500 = calcEngine.calculateDailyReturns(globalThis.etfs[2].history);

    it("Calculates empirical covariance matrix for 3 assets", () => {
        const cov = calcEngine.calculateCovarianceMatrix([rSTX40, rCTOP50, rSYG500], false, 250);
        assert(cov.length === 3 && cov[0].length === 3, "Matrix is 3x3");
        assert(cov[0][0] > 0 && cov[1][1] > 0 && cov[2][2] > 0, "Diagonal variances positive");
    });

    it("Applies Ledoit-Wolf constant correlation shrinkage", () => {
        const sampleCov = calcEngine.calculateCovarianceMatrix([rSTX40, rCTOP50, rSYG500], false, 250);
        const shrunkCov = calcEngine.shrinkCovarianceMatrix(sampleCov, 0.20);
        assert(shrunkCov.length === 3, "Shrunk covariance has correct dimension");
        assert(shrunkCov[0][0] === sampleCov[0][0], "Diagonal variances exactly preserved");
        assert(shrunkCov[0][1] !== sampleCov[0][1], "Off-diagonal covariance blended with target");
    });

    it("Applies Ridge Regularization (lambda = 1e-4) to guarantee invertibility", () => {
        const sampleCov = calcEngine.calculateCovarianceMatrix([rSTX40, rCTOP50], false, 250);
        const regCov = calcEngine.regularizeCovarianceMatrix(sampleCov, 1e-4);
        assert(Math.abs(regCov[0][0] - (sampleCov[0][0] + 1e-4)) < 1e-9, "Lambda added to diagonal");
        assert(regCov[0][1] === sampleCov[0][1], "Off-diagonal untouched");
        // Check invertibility
        const inv = matrixEngine.invertMatrix(regCov);
        assert(inv.length === 2, "Matrix inverted cleanly without zero pivot");
    });

    it("Regularized collinear covariance (STX40 vs CTOP50) prevents singularity", () => {
        const covRegularized = calcEngine.calculateCovarianceMatrix(
            [rSTX40, rCTOP50],
            false,
            250,
            { regularize: true, regularizeLambda: 1e-4 }
        );
        const isPsd = matrixEngine.isPositiveSemiDefinite(covRegularized);
        assert(isPsd === true, "Collinear regularized matrix is strictly positive semi-definite");
    });

    // ========================================================================
    // 2. MULTI-OBJECTIVE OPTIMIZERS (TASK 3.1)
    // ========================================================================
    console.log("\n--- 2. MULTI-OBJECTIVE OPTIMIZERS ---");

    const meanReturns = [0.14, 0.138, 0.20];
    const cov = calcEngine.calculateCovarianceMatrix([rSTX40, rCTOP50, rSYG500], true, 250, { shrinkage: true });

    it("Solves Global Minimum Variance (Min Vol) optimizer", () => {
        const res = optimizers.runMinVarianceOptimizer({
            covMatrix: cov,
            tickers: ["STX40", "CTOP50", "SYG500"]
        });
        assert((res.status === "success" || res.status === "SUCCESS"), "Min Variance solver succeeded");
        assert(Array.isArray(res.outputs.weights), "Returns weights array");
        assert(Math.abs(res.outputs.weights.reduce((a, b) => a + b, 0) - 1.0) < 1e-4, "Weights sum to 100%");
    });

    it("Solves Tangency Portfolio (Max Sharpe Ratio @ SARB 7.5% Rf)", () => {
        const res = optimizers.runMaxSharpeOptimizer({
            expectedReturns: meanReturns,
            covMatrix: cov,
            tickers: ["STX40", "CTOP50", "SYG500"],
            riskFreeRate: 0.075
        });
        assert((res.status === "success" || res.status === "SUCCESS"), "Max Sharpe solver succeeded");
        assert(res.outputs.sharpeRatio > 0, "Positive Sharpe ratio obtained");
    });

    it("Solves Equal Risk Contribution (Risk Parity / ERC)", () => {
        const res = optimizers.runRiskParityOptimizer({
            covMatrix: cov,
            tickers: ["STX40", "CTOP50", "SYG500"]
        });
        assert((res.status === "success" || res.status === "SUCCESS"), "Risk Parity solver succeeded");
        assert(Array.isArray(res.outputs.pctRiskContributions), "Returns percentage risk contributions");
    });

    it("Solves Maximum Diversification Ratio (Choueifaty)", () => {
        const res = optimizers.runMaxDiversificationOptimizer({
            covMatrix: cov,
            tickers: ["STX40", "CTOP50", "SYG500"]
        });
        assert((res.status === "success" || res.status === "SUCCESS"), "Max Diversification solver succeeded");
        assert(res.outputs.diversificationRatio >= 1.0, "Diversification ratio >= 1.0");
    });

    it("Enforces Single Asset Weight Ceiling constraint (max 40%)", () => {
        const weights = [0.70, 0.20, 0.10];
        const constrained = optimizers.applyConstraints(weights, { maxSingleAssetWeight: 0.40 });
        assert(constrained.weights[0] <= 0.4001, `Weight capped at 40% (got ${constrained.weights[0]})`);
        assert(Math.abs(constrained.weights.reduce((a, b) => a + b, 0) - 1.0) < 1e-4, "Weights sum to 1.0");
    });

    it("Enforces SA Regulation 28 statutory limits (max 75% Equity, 45% Offshore)", () => {
        const assetClasses = [
            { assetClass: "Equity", isOffshore: false },
            { assetClass: "Equity", isOffshore: false },
            { assetClass: "Equity", isOffshore: true } // SYG500
        ];
        // 50% offshore breach
        const weights = [0.25, 0.25, 0.50];
        const constrained = optimizers.applyConstraints(weights, { reg28: true, assetClasses });
        assert(constrained.reg28Violations.length > 0, "Flags Reg 28 offshore violation");
        assert(constrained.reg28Violations.some(v => v.includes("Offshore exposure")), "Cites offshore exposure violation");
    });

    // ========================================================================
    // 3. BACKTESTER QUANTITATIVE METRICS & REG 28 (TASK 3.1 & TASK 3.4)
    // ========================================================================
    console.log("\n--- 3. BACKTESTER QUANTITATIVE METRICS ---");

    it("Calculates Calmar Ratio = Annual Return / Max Absolute Drawdown", () => {
        const calmar = calcEngine.calculateCalmarRatio(0.18, -0.12);
        assert(Math.abs(calmar - 1.50) < 0.01, `Calmar ratio 0.18 / 0.12 = 1.50 (got ${calmar})`);
    });

    it("Calculates Sortino Ratio penalizing only downside deviation", () => {
        const downDev = calcEngine.calculateDownsideDeviation([-0.01, -0.02, 0.01, 0.03, -0.005], 0, 250);
        assert(downDev > 0, "Downside deviation is positive");
        const sortino = calcEngine.calculateSortinoRatio(0.15, downDev, 0.075);
        assert(sortino > 0, "Sortino ratio computed successfully");
    });

    it("Calculates Beta and Alpha against benchmark", () => {
        const assetRet = [0.01, 0.02, -0.01, 0.03];
        const benchRet = [0.005, 0.01, -0.005, 0.015];
        const beta = calcEngine.calculateBeta(assetRet, benchRet);
        assert(Math.abs(beta - 2.0) < 0.05, `Beta is ~2.0 (got ${beta})`);
        const alpha = calcEngine.calculateAlpha(0.20, 0.10, beta, 0.075);
        assert(typeof alpha === "number", "Alpha calculated");
    });

    // ========================================================================
    // 4. MACRO STRESS-TESTING SCENARIOS (TASK 3.3)
    // ========================================================================
    console.log("\n--- 4. MACRO STRESS-TESTING SCENARIOS ---");

    const portfolio = {
        "STX40": 40,
        "SYG500": 30,
        "STXILB": 20,
        "GLD": 10
    };

    it("Executes SARB Rate Shock scenario via stress model", () => {
        const res = stress.runStressScenario({
            allocations: portfolio,
            scenarioId: "sarb_rate_hike",
            etfCatalog: globalThis.etfs
        });
        assert((res.status === "success" || res.status === "SUCCESS"), "SARB rate shock simulated");
        assert(typeof res.outputs.portfolioImpactPercentage === "number", "Impact percentage numeric");
    });

    it("Executes Rand Depreciation (-10% / -15%) scenario showing offshore cushion", () => {
        const res = stress.runStressScenario({
            allocations: portfolio,
            scenarioId: "rand_depreciation",
            etfCatalog: globalThis.etfs
        });
        assert((res.status === "success" || res.status === "SUCCESS"), "Rand depreciation simulated");
        // Offshore asset SYG500 should be the most resilient
        assert(res.outputs.mostResilientAsset && res.outputs.mostResilientAsset.ticker === "SYG500", "SYG500 cushions Rand drop");
    });

    it("Executes Commodity Bullion Spike (+15%) scenario showing GLD safe-haven gain", () => {
        const oneClickReport = oneClick.runOneClickPortfolioAnalysis(portfolio, 500000);
        assert(Array.isArray(oneClickReport.stressShocks), "stressShocks array exists");
        assert(oneClickReport.stressShocks.length === 4, "Exact 4 spec macro stress shocks modeled");
        const bullionShock = oneClickReport.stressShocks.find(s => s.name.includes("Commodity Bullion"));
        assert(bullionShock !== undefined, "Commodity Bullion Spike scenario present");
        assert(bullionShock.impactPct > 0, "Bullion spike yields positive safe-haven gain");
    });

    console.log(`\n================================================================================`);
    console.log(`  PHASE 3 INTEGRATION RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log(`================================================================================`);
    if (failed > 0) process.exit(1);
}

runPhase3QuantIntegrationSuite().catch(err => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
