/**
 * js/quant/models/risk/var.js
 * JSE ETF Intelligence Platform — Value-at-Risk (VaR) Model (Spec §5.6)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Historical and Parametric Value-at-Risk (VaR)
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Daily return series
 * @param {number} [inputs.confidence=0.95] - Confidence level (e.g. 0.95 for 95%, 0.99 for 99%)
 * @param {number} [inputs.horizonDays=1] - Horizon in trading days (default: 1)
 * @returns {Object} Standardized Quant Result
 */
export function runVaR(inputs) {
    const returns = inputs?.returns;
    const confidence = inputs?.confidence ?? 0.95;
    const horizon = inputs?.horizonDays || 1;

    if (!Array.isArray(returns) || returns.length < 10) {
        return createQuantResult({
            modelId: "risk.var",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 10 return observations required to compute VaR"]
        });
    }

    const n = returns.length;
    const sorted = [...returns].sort((a, b) => a - b);

    // 1. Historical VaR: percentile of loss distribution
    const alpha = 1 - confidence;
    const idx = Math.max(0, Math.floor(alpha * n));
    const historicalLossThreshold = sorted[idx];
    const historicalVaR = Math.max(0, -historicalLossThreshold) * Math.sqrt(horizon);

    // 2. Parametric VaR: assumes normal distribution
    const mean = returns.reduce((acc, r) => acc + r, 0) / n;
    const variance = returns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / (n - 1);
    const std = Math.sqrt(variance);

    // Z-score lookup for common confidences
    let z = 1.64485; // 95%
    if (Math.abs(confidence - 0.99) < 0.005) z = 2.32635;
    else if (Math.abs(confidence - 0.90) < 0.005) z = 1.28155;
    else {
        // Approximate standard inverse CDF
        z = Math.sqrt(2) * 1.163 * Math.log(1 / (2 * alpha));
    }

    const parametricVaR = Math.max(0, (z * std - mean)) * Math.sqrt(horizon);

    return createQuantResult({
        modelId: "risk.var",
        inputs: { observations: n, confidence, horizonDays: horizon },
        outputs: {
            historicalVaR,
            parametricVaR,
            confidenceLevel: confidence,
            horizonDays: horizon
        },
        metrics: {
            historicalVaRPercent: historicalVaR * 100,
            parametricVaRPercent: parametricVaR * 100,
            varInterpretation: `With ${(confidence * 100).toFixed(0)}% confidence, losses will not exceed ${(historicalVaR * 100).toFixed(2)}% over a ${horizon}-day horizon.`
        },
        assumptions: {
            historicalVaR: "Non-parametric empirical distribution of historical daily returns",
            parametricVaR: "Gaussian (normal) distribution assumption",
            timeScaling: "Square-root-of-time scaling sqrt(T)"
        },
        methodology: "Historical VaR finds (1 - confidence) percentile of observed returns. Parametric VaR evaluates Z_alpha * sigma * sqrt(T)."
    });
}
