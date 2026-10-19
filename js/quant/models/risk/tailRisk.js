/**
 * js/quant/models/risk/tailRisk.js
 * JSE ETF Intelligence Platform — Tail Risk & Higher Moments Model (Spec §5.9)
 *
 * Measures non-normal downside distributions, empirical tail losses (1%, 5%, 10%),
 * Fisher-Pearson skewness, and excess kurtosis.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates tail risk metrics and distribution moments
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Array of periodic returns
 * @returns {Object} QuantResultStandard
 */
export function runTailRisk(inputs) {
    const { returns = [] } = inputs || {};
    if (!Array.isArray(returns) || returns.length < 10) {
        return createQuantResult({
            modelId: "risk.tail_risk",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 10 return observations are required for tail risk modeling"]
        });
    }

    const n = returns.length;
    const sorted = [...returns].sort((a, b) => a - b);

    // Mean & Variance
    const mean = returns.reduce((a, b) => a + b, 0) / n;
    let sumSq = 0;
    let sumCube = 0;
    let sumQuad = 0;

    for (const r of returns) {
        const diff = r - mean;
        sumSq += diff * diff;
        sumCube += diff * diff * diff;
        sumQuad += diff * diff * diff * diff;
    }

    const variance = sumSq / (n - 1 || 1);
    const stdDev = Math.sqrt(variance);

    // Skewness (Fisher-Pearson)
    const skewness = (stdDev > 0 && n > 2)
        ? (n / ((n - 1) * (n - 2))) * (sumCube / Math.pow(stdDev, 3))
        : 0;

    // Excess Kurtosis
    const kurtosis = (stdDev > 0 && n > 3)
        ? ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * (sumQuad / Math.pow(variance, 2)) - (3 * Math.pow(n - 1, 2)) / ((n - 2) * (n - 3))
        : 0;

    // Empirical percentiles
    const idx1 = Math.max(0, Math.floor(n * 0.01));
    const idx5 = Math.max(0, Math.floor(n * 0.05));
    const idx10 = Math.max(0, Math.floor(n * 0.10));

    const worst1Pct = Math.abs(sorted[idx1] || 0);
    const worst5Pct = Math.abs(sorted[idx5] || 0);
    const worst10Pct = Math.abs(sorted[idx10] || 0);

    // Average tail loss (CVaR 95% tail mean)
    const tail5Returns = sorted.slice(0, Math.max(1, idx5 + 1));
    const averageTailLoss = Math.abs(tail5Returns.reduce((a, b) => a + b, 0) / tail5Returns.length);

    // 3-Sigma Outliers
    const threshold3Sigma = mean - 3 * stdDev;
    const extremeLossCount = sorted.filter(r => r < threshold3Sigma).length;

    return createQuantResult({
        modelId: "risk.tail_risk",
        inputs: { observations: n },
        outputs: {
            worst1Pct,
            worst5Pct,
            worst10Pct,
            averageTailLoss,
            skewness,
            excessKurtosis: kurtosis,
            extremeLossCount,
            dailyStdDev: stdDev
        },
        metrics: {
            distributionShape: kurtosis > 1.0 ? "FAT_TAILED_LEPTOKURTIC" : kurtosis < -1.0 ? "THIN_TAILED_PLATYKURTIC" : "MESOKURTIC_NORMAL",
            asymmetry: skewness < -0.5 ? "NEGATIVE_SKEW_CRASH_RISK" : skewness > 0.5 ? "POSITIVE_SKEW_UPWARD_BURSTS" : "SYMMETRIC"
        },
        methodology: "Calculates empirical lower tail percentiles (1%, 5%, 10%), average tail loss below 5%, sample skewness, and excess kurtosis.",
        assumptions: { tailSampleBasis: "Empirical order statistics" }
    });
}
