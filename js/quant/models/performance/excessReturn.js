/**
 * js/quant/models/performance/excessReturn.js
 * JSE ETF Intelligence Platform — Excess Return & Tracking Difference Model (Spec §4.5, §56)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Excess Return and Tracking Difference vs Benchmark
 * @param {Object} inputs
 * @param {number[]} inputs.assetReturns - Array of daily returns
 * @param {number[]} inputs.benchmarkReturns - Synchronized benchmark daily returns
 * @returns {Object} Standardized Quant Result
 */
export function runExcessReturn(inputs) {
    let { assetReturns, benchmarkReturns } = inputs || {};
    if (!assetReturns && (inputs?.returns || inputs?.returnSeries?.[0])) {
        assetReturns = inputs.returns || inputs.returnSeries[0];
    }
    if (Array.isArray(assetReturns) && Array.isArray(assetReturns[0])) {
        assetReturns = assetReturns[0];
    }
    if (!benchmarkReturns && inputs?.returnSeries?.[1]) {
        benchmarkReturns = inputs.returnSeries[1];
    }
    if (Array.isArray(benchmarkReturns) && Array.isArray(benchmarkReturns[0])) {
        benchmarkReturns = benchmarkReturns[0];
    }

    if (!Array.isArray(assetReturns) || !Array.isArray(benchmarkReturns) || assetReturns.length !== benchmarkReturns.length || assetReturns.length < 2) {
        return createQuantResult({
            modelId: "perf.excess_return",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Synchronized asset and benchmark return arrays of equal length required"]
        });
    }

    const n = assetReturns.length;
    const excessDaily = [];
    let cumulativeAsset = 1.0;
    let cumulativeBench = 1.0;
    const cumulativeExcessCurve = [];

    for (let i = 0; i < n; i++) {
        const ra = assetReturns[i];
        const rb = benchmarkReturns[i];
        const diff = ra - rb;
        excessDaily.push(diff);

        cumulativeAsset *= (1 + ra);
        cumulativeBench *= (1 + rb);
        cumulativeExcessCurve.push(cumulativeAsset - cumulativeBench);
    }

    const totalAssetReturn = cumulativeAsset - 1;
    const totalBenchReturn = cumulativeBench - 1;
    const trackingDifference = totalAssetReturn - totalBenchReturn;

    const meanExcess = excessDaily.reduce((acc, v) => acc + v, 0) / n;
    const annualizedExcessReturn = meanExcess * 250;

    // Tracking Error (Standard deviation of excess returns)
    const varExcess = excessDaily.reduce((acc, v) => acc + Math.pow(v - meanExcess, 2), 0) / (n - 1);
    const trackingError = Math.sqrt(varExcess) * Math.sqrt(250);

    return createQuantResult({
        modelId: "perf.excess_return",
        inputs: { observations: n },
        outputs: {
            trackingDifference,
            annualizedExcessReturn,
            trackingError,
            cumulativeExcessCurve,
            excessDaily
        },
        metrics: {
            totalAssetReturn,
            totalBenchReturn,
            trackingDifferenceBps: trackingDifference * 10000,
            trackingErrorPercent: trackingError * 100
        },
        assumptions: {
            benchmarkTracking: "Direct difference R_excess = R_asset - R_benchmark",
            annualizationFactor: 250
        },
        methodology: "Calculates discrete excess return series, cumulative tracking difference, and annualized tracking error (volatility of excess returns)."
    });
}
