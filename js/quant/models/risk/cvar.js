/**
 * js/quant/models/risk/cvar.js
 * JSE ETF Intelligence Platform — Conditional Value-at-Risk (CVaR / Expected Shortfall) (Spec §5.7)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Conditional Value-at-Risk (CVaR / Expected Shortfall)
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Daily return series
 * @param {number} [inputs.confidence=0.95] - Confidence level (0.95, 0.99)
 * @param {number} [inputs.horizonDays=1] - Horizon in trading days (default: 1)
 * @returns {Object} Standardized Quant Result
 */
export function runCVaR(inputs) {
    const returns = inputs?.returns;
    const confidence = inputs?.confidence ?? 0.95;
    const horizon = inputs?.horizonDays || 1;

    if (!Array.isArray(returns) || returns.length < 10) {
        return createQuantResult({
            modelId: "risk.cvar",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 10 return observations required to compute CVaR"]
        });
    }

    const n = returns.length;
    const sorted = [...returns].sort((a, b) => a - b);
    const alpha = 1 - confidence;
    const cutoffCount = Math.max(1, Math.floor(alpha * n));

    const tailReturns = sorted.slice(0, cutoffCount);
    const meanTailReturn = tailReturns.reduce((acc, r) => acc + r, 0) / cutoffCount;

    const historicalVaR = Math.max(0, -sorted[cutoffCount - 1]) * Math.sqrt(horizon);
    const cvar = Math.max(historicalVaR, -meanTailReturn * Math.sqrt(horizon));

    return createQuantResult({
        modelId: "risk.cvar",
        inputs: { observations: n, confidence, horizonDays: horizon },
        outputs: {
            cvar,
            varThreshold: historicalVaR,
            tailObservationsCount: cutoffCount,
            tailMeanReturn: meanTailReturn
        },
        metrics: {
            cvarPercent: cvar * 100,
            varPercent: historicalVaR * 100,
            tailBuffer: cvar - historicalVaR,
            tailSeverity: cvar > 0.08 ? "EXTREME TAIL LOSS" : cvar > 0.04 ? "MODERATE TAIL RISK" : "WELL-CONTAINED"
        },
        assumptions: {
            distribution: "Empirical non-parametric historical tail average",
            timeHorizon: `${horizon} trading day(s)`
        },
        methodology: "CVaR (Expected Shortfall) is the mean of historical returns falling below the (1 - confidence) percentile VaR threshold."
    });
}
