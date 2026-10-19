/**
 * js/quant/models/performance/captureRatios.js
 * JSE ETF Intelligence Platform — Upside / Downside Capture Model (Spec §4.6)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Upside Capture, Downside Capture, and Overall Capture Ratio
 * @param {Object} inputs
 * @param {number[]} inputs.assetReturns - Chronological daily or monthly returns
 * @param {number[]} inputs.benchmarkReturns - Synchronized benchmark returns
 * @returns {Object} Standardized Quant Result
 */
export function runCaptureRatios(inputs) {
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

    if (!Array.isArray(assetReturns) || !Array.isArray(benchmarkReturns) || assetReturns.length !== benchmarkReturns.length || assetReturns.length < 5) {
        return createQuantResult({
            modelId: "perf.capture_ratios",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Synchronized asset and benchmark return arrays of equal length (>= 5) required"]
        });
    }

    const n = assetReturns.length;
    let sumAssetUp = 0, sumBenchUp = 0, countUp = 0;
    let sumAssetDown = 0, sumBenchDown = 0, countDown = 0;

    for (let i = 0; i < n; i++) {
        const ra = assetReturns[i];
        const rb = benchmarkReturns[i];

        if (rb > 0) {
            sumAssetUp += ra;
            sumBenchUp += rb;
            countUp++;
        } else if (rb < 0) {
            sumAssetDown += ra;
            sumBenchDown += rb;
            countDown++;
        }
    }

    const upsideCapture = (sumBenchUp !== 0 && countUp > 0) ? (sumAssetUp / sumBenchUp) : 1.0;
    const downsideCapture = (sumBenchDown !== 0 && countDown > 0) ? (sumAssetDown / sumBenchDown) : 1.0;
    const captureRatio = downsideCapture !== 0 ? (upsideCapture / downsideCapture) : (upsideCapture > 0 ? 99 : 0);

    return createQuantResult({
        modelId: "perf.capture_ratios",
        inputs: { observationCount: n, periodsUp: countUp, periodsDown: countDown },
        outputs: {
            upsideCapture,
            downsideCapture,
            captureRatio,
            asymmetricParticipation: upsideCapture - downsideCapture
        },
        metrics: {
            upsideCapturePercent: upsideCapture * 100,
            downsideCapturePercent: downsideCapture * 100,
            asymmetryScore: upsideCapture > downsideCapture ? "FAVORABLE (Captures more upside than downside)" : "UNFAVORABLE"
        },
        assumptions: {
            benchmarkThreshold: "Zero periodic return split (R_benchmark > 0 vs R_benchmark < 0)"
        },
        methodology: "Upside Capture = Sum(R_asset | R_bench > 0) / Sum(R_bench | R_bench > 0). Downside Capture = Sum(R_asset | R_bench < 0) / Sum(R_bench | R_bench < 0)."
    });
}
