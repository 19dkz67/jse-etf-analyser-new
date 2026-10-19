/**
 * js/quant/models/performance/rollingCagr.js
 * JSE ETF Intelligence Platform — Rolling CAGR Consistency Model (Spec §4.4)
 *
 * Computes annualized compound growth rates across sliding historical windows
 * to eliminate start-date / end-date point sensitivity.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates rolling CAGR series and consistency statistics
 * @param {Object} inputs
 * @param {number[]} inputs.prices - Historical daily price series
 * @param {number} [inputs.window=250] - Rolling window length (default: 250 JSE trading days = 1Y)
 * @param {number} [inputs.annualizationFactor=250] - Number of trading days per year
 * @returns {Object} QuantResultStandard
 */
export function runRollingCagr(inputs) {
    const { prices = [], window = 250, annualizationFactor = 250 } = inputs || {};
    if (!Array.isArray(prices) || prices.length <= window) {
        return createQuantResult({
            modelId: "perf.rolling_cagr",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: [`At least ${window + 1} price observations are required for a window of ${window}`]
        });
    }

    const n = prices.length;
    const rollingCagrs = [];
    const yearsInWindow = window / annualizationFactor;

    for (let i = window; i < n; i++) {
        const startPrice = prices[i - window];
        const endPrice = prices[i];
        if (startPrice > 0 && endPrice > 0) {
            const cagr = Math.pow(endPrice / startPrice, 1 / yearsInWindow) - 1;
            rollingCagrs.push(cagr);
        }
    }

    if (rollingCagrs.length === 0) {
        return createQuantResult({
            modelId: "perf.rolling_cagr",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Could not compute rolling CAGR values (prices must be positive)"]
        });
    }

    const sorted = [...rollingCagrs].sort((a, b) => a - b);
    const sum = sorted.reduce((a, b) => a + b, 0);
    const avg = sum / sorted.length;
    const median = sorted[Math.floor(sorted.length / 2)];
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const positiveCount = sorted.filter(c => c > 0).length;
    const pctPositive = positiveCount / sorted.length;

    // Standard deviation of rolling CAGRs
    const variance = sorted.reduce((acc, c) => acc + Math.pow(c - avg, 2), 0) / (sorted.length - 1 || 1);
    const cagrVolatility = Math.sqrt(variance);

    return createQuantResult({
        modelId: "perf.rolling_cagr",
        inputs: { observations: n, window, annualizationFactor },
        outputs: {
            averageRollingCagr: avg,
            medianRollingCagr: median,
            bestRollingCagr: max,
            worstRollingCagr: min,
            pctPositive,
            pctNegative: 1 - pctPositive,
            cagrVolatility,
            windowCount: sorted.length
        },
        metrics: {
            consistencyGrade: pctPositive >= 0.90 ? "HIGHLY_CONSISTENT" : pctPositive >= 0.70 ? "MODERATE" : "CYCLICAL"
        },
        methodology: "Rolling CAGR = (V_t / V_{t - window})^(annualizationFactor / window) - 1 across overlapping historical observation windows.",
        assumptions: { windowDays: window, annualizationFactor }
    });
}
