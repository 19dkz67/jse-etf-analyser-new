/**
 * js/quant/models/performance/rollingReturns.js
 * JSE ETF Intelligence Platform — Rolling Returns & Consistency Model (Spec §4.3, §4.4)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates rolling return distribution over a specified window length
 * @param {Object} inputs
 * @param {number[]} inputs.prices - Chronological price series
 * @param {number} [inputs.window=250] - Rolling window size in trading days (default: 250 for 1-Year)
 * @returns {Object} Standardized Quant Result
 */
export function runRollingReturns(inputs) {
    const prices = inputs?.prices;
    const window = inputs?.window || 250;

    if (!Array.isArray(prices) || prices.length <= window) {
        return createQuantResult({
            modelId: "perf.rolling_return",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: [`At least ${window + 1} observations required for window length ${window}. Provided: ${prices?.length || 0}`]
        });
    }

    const rollingSeries = [];
    for (let i = window; i < prices.length; i++) {
        const start = prices[i - window];
        const end = prices[i];
        if (start > 0) {
            rollingSeries.push((end - start) / start);
        }
    }

    if (rollingSeries.length === 0) {
        return createQuantResult({
            modelId: "perf.rolling_return",
            status: MODEL_STATUS.ERROR,
            warnings: ["Could not compute rolling returns from price series"]
        });
    }

    const n = rollingSeries.length;
    const sorted = [...rollingSeries].sort((a, b) => a - b);
    const sum = rollingSeries.reduce((acc, v) => acc + v, 0);
    const average = sum / n;
    const median = n % 2 === 0 ? (sorted[n / 2 - 1] + sorted[n / 2]) / 2 : sorted[Math.floor(n / 2)];
    const best = sorted[n - 1];
    const worst = sorted[0];

    const positiveCount = rollingSeries.filter(r => r > 0).length;
    const pctPositive = (positiveCount / n) * 100;
    const pctNegative = 100 - pctPositive;

    return createQuantResult({
        modelId: "perf.rolling_return",
        inputs: { observationCount: prices.length, windowDays: window },
        outputs: {
            average,
            median,
            best,
            worst,
            pctPositive,
            pctNegative,
            periodsEvaluated: n,
            rollingSeries
        },
        metrics: {
            averageAnnualizedPercent: average * 100,
            worstReturnPercent: worst * 100,
            bestReturnPercent: best * 100,
            consistencyScore: pctPositive >= 80 ? "HIGH CONSISTENCY" : pctPositive >= 60 ? "MODERATE" : "UNSTABLE"
        },
        assumptions: {
            windowTradingDays: window,
            compounding: "Rolling discrete window return: (P_t - P_{t-w}) / P_{t-w}"
        },
        methodology: "Calculates discrete holding period returns over overlapping windows of length w trading days across historical price series."
    });
}
