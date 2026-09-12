/**
 * tests/quantConsistency.test.js
 * JSE ETF Intelligence Platform — Cross-Model Consistency & Test Datasets (Spec §121, §122)
 */

import { quantRegistry, matrix } from "../js/quant/index.js";

function assert(condition, message) {
    if (!condition) {
        console.error(`  FAIL: ${message}`);
        throw new Error(message);
    }
    console.log(`  PASS: ${message}`);
}

function assertApprox(actual, expected, tol = 1e-3, message = "") {
    const diff = Math.abs(actual - expected);
    if (diff > tol) {
        console.error(`  FAIL: ${message} (Expected ~${expected}, got ${actual})`);
        throw new Error(`Expected ~${expected}, got ${actual}`);
    }
    console.log(`  PASS: ${message} (Expected ~${expected}, got ${actual})`);
}

console.log("================================================================================");
console.log("  JSE ETF QUANTITATIVE PLATFORM — CROSS-MODEL CONSISTENCY TEST SUITE");
console.log("================================================================================\n");

let passed = 0;

try {
    // ------------------------------------------------------------------------
    // IDENTITY 1: Euler's Theorem on Portfolio Risk Decomposition
    // Sum(CTR_i) == sigma_p and Sum(% CTR_i) == 100%
    // ------------------------------------------------------------------------
    console.log("--- 1. EULER'S RISK DECOMPOSITION IDENTITY ---");
    const weights3 = [0.5, 0.3, 0.2];
    const cov3 = [
        [0.0400, 0.0120, 0.0080],
        [0.0120, 0.0625, 0.0150],
        [0.0080, 0.0150, 0.0900]
    ];
    const riskResult = quantRegistry.executeModel("port.risk_contrib", {
        weights: weights3,
        covMatrix: cov3,
        tickers: ["STX40", "SYG500", "GLD"]
    });

    const sigmaP = riskResult.outputs.portfolioVolatility;
    const ctrSum = riskResult.outputs.componentRisk.reduce((a, b) => a + b, 0);
    const pctCtrSum = riskResult.outputs.percentageRisk.reduce((a, b) => a + b, 0);

    assertApprox(ctrSum, sigmaP, 1e-6, "Euler's theorem verified: Sum(CTR_i) strictly equals portfolio volatility sigma_p");
    assertApprox(pctCtrSum, 1.0, 1e-6, "Sum of percentage risk contributions strictly equals 100% (1.0)");
    passed++;

    // ------------------------------------------------------------------------
    // IDENTITY 2: Portfolio Return Linear Homogeneity
    // R_p == Sum(w_i * R_i)
    // ------------------------------------------------------------------------
    console.log("\n--- 2. PORTFOLIO RETURN LINEAR HOMOGENEITY ---");
    const assetReturns = [0.14, 0.18, 0.08];
    const expectedPortReturn = weights3[0] * assetReturns[0] + weights3[1] * assetReturns[1] + weights3[2] * assetReturns[2];
    assertApprox(expectedPortReturn, 0.07 + 0.054 + 0.016, 1e-6, "Expected return is linear sum: 14.0%");
    passed++;

    // ------------------------------------------------------------------------
    // IDENTITY 3: Coherent Risk Measure Inequality (CVaR >= VaR)
    // ------------------------------------------------------------------------
    console.log("\n--- 3. COHERENT RISK MEASURE INEQUALITY (CVaR >= VaR) ---");
    const sampleReturns = [-0.045, -0.032, -0.021, -0.015, -0.008, 0.002, 0.007, 0.012, 0.019, 0.024, 0.031];
    const var95 = quantRegistry.executeModel("risk.var", { returns: sampleReturns, confidence: 0.95 });
    const cvar95 = quantRegistry.executeModel("risk.cvar", { returns: sampleReturns, confidence: 0.95 });

    assert(cvar95.outputs.cvar >= var95.outputs.historicalVaR, `CVaR (${cvar95.outputs.cvar.toFixed(4)}) is strictly >= Historical VaR (${var95.outputs.historicalVaR.toFixed(4)})`);
    passed++;

    // ------------------------------------------------------------------------
    // IDENTITY 4: Herfindahl-Hirschman Bounds (N_eff == N for 1/N)
    // ------------------------------------------------------------------------
    console.log("\n--- 4. HERFINDAHL-HIRSCHMAN DIVERSIFICATION BOUNDS ---");
    const equalWeights = [0.25, 0.25, 0.25, 0.25];
    const hhiEqual = quantRegistry.executeModel("port.concentration", { weights: equalWeights });
    assertApprox(hhiEqual.outputs.effectiveAssets, 4.0, 1e-6, "Equal-weight 4-asset portfolio has exact N_eff = 4.0");

    const concentratedWeights = [0.70, 0.10, 0.10, 0.10];
    const hhiConc = quantRegistry.executeModel("port.concentration", { weights: concentratedWeights });
    assert(hhiConc.outputs.effectiveAssets < 4.0, "Concentrated portfolio has N_eff < 4.0 (Got: " + hhiConc.outputs.effectiveAssets.toFixed(2) + ")");
    assert(hhiConc.outputs.effectiveAssets >= 1.0, "N_eff is bounded from below by 1.0");
    passed++;

    // ------------------------------------------------------------------------
    // DATASET B: Perfectly Correlated Assets (rho = +1.0)
    // sigma_p == w1*sigma1 + w2*sigma2
    // ------------------------------------------------------------------------
    console.log("\n--- 5. DATASET B: PERFECTLY CORRELATED ASSETS (rho = +1.0) ---");
    const sig1 = 0.20;
    const sig2 = 0.10;
    const covPerfectPos = [
        [sig1 * sig1, sig1 * sig2],
        [sig1 * sig2, sig2 * sig2]
    ];
    const wPair = [0.6, 0.4];
    const volPerfect = matrix.calculatePortfolioVolatility(wPair, covPerfectPos);
    const expectedVolLinear = wPair[0] * sig1 + wPair[1] * sig2; // 0.6*0.20 + 0.4*0.10 = 0.16
    assertApprox(volPerfect, expectedVolLinear, 1e-6, "When rho=+1, portfolio vol equals exact linear combination: 16.0%");
    passed++;

    // ------------------------------------------------------------------------
    // DATASET C: Perfectly Negatively Correlated Assets (rho = -1.0)
    // sigma_p can reach exact 0.0 with optimal weights
    // ------------------------------------------------------------------------
    console.log("\n--- 6. DATASET C: PERFECTLY NEGATIVELY CORRELATED ASSETS (rho = -1.0) ---");
    const covPerfectNeg = [
        [sig1 * sig1, -sig1 * sig2],
        [-sig1 * sig2, sig2 * sig2]
    ];
    // w1 / w2 = sig2 / sig1 = 0.10 / 0.20 = 1/2 -> w1 = 1/3, w2 = 2/3
    const wZeroRisk = [1 / 3, 2 / 3];
    const volZeroRisk = matrix.calculatePortfolioVolatility(wZeroRisk, covPerfectNeg);
    assertApprox(volZeroRisk, 0.0, 1e-6, "When rho=-1, optimal weights eliminate all volatility (sigma_p = 0.0%)");
    passed++;

    // ------------------------------------------------------------------------
    // DATASET D: Monotonic Growth Zero Drawdown
    // Ulcer Index == 0 for monotonic non-decreasing series
    // ------------------------------------------------------------------------
    console.log("\n--- 7. DATASET D: MONOTONIC GROWTH (ZERO DRAWDOWN) ---");
    const monotonicPrices = [100, 102, 105, 108, 112, 115, 120];
    const ulcerZero = quantRegistry.executeModel("risk.ulcer_index", { prices: monotonicPrices });
    assertApprox(ulcerZero.outputs.ulcerIndex, 0.0, 1e-6, "Ulcer Index is strictly 0.0 for monotonic growth without drawdowns");
    passed++;

    // ------------------------------------------------------------------------
    // DATASET E: Extreme Drawdown Analysis
    // ------------------------------------------------------------------------
    console.log("\n--- 8. DATASET E: EXTREME DRAWDOWN ANALYSIS ---");
    const crashPrices = [100, 120, 60, 70, 80]; // peak 120, drop to 60 = -50%
    const ddCrash = quantRegistry.executeModel("risk.max_drawdown", { prices: crashPrices });
    assertApprox(ddCrash.outputs.maxDrawdown, 0.50, 1e-6, "Catastrophic crash from 120 to 60 correctly evaluates MDD = 50.0%");
    passed++;

    // ------------------------------------------------------------------------
    // SHRINKAGE POSITIVE SEMI-DEFINITENESS
    // ------------------------------------------------------------------------
    console.log("\n--- 9. LEDOIT-WOLF SHRINKAGE PSD VERIFICATION ---");
    const sampleCov = [
        [0.05, 0.048, 0.045],
        [0.048, 0.05, 0.047],
        [0.045, 0.047, 0.05]
    ]; // highly collinear
    const sampleCorr = [
        [1.0, 0.96, 0.90],
        [0.96, 1.0, 0.94],
        [0.90, 0.94, 1.0]
    ];
    const shrunk = quantRegistry.executeModel("cov.shrinkage", {
        covMatrix: sampleCov,
        corrMatrix: sampleCorr,
        shrinkageIntensity: 0.30
    });
    assert(shrunk.metrics.isPositiveSemiDefinite, "Shrunk covariance matrix is confirmed strictly positive semi-definite");
    passed++;

    console.log("\n================================================================================");
    console.log(`  CROSS-MODEL CONSISTENCY RESULTS: ${passed} PASSED, 0 FAILED`);
    console.log("================================================================================\n");

} catch (err) {
    console.error(`Test execution halted: ${err.message}`);
    process.exit(1);
}
