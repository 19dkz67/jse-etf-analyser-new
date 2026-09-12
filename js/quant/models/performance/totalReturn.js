/**
 * js/quant/models/performance/totalReturn.js
 * JSE ETF Intelligence Platform — Total Return & Price Return Model (Spec §4.1)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates daily simple returns, total return, and cumulative return curve
 * @param {Object} inputs
 * @param {number[]} inputs.prices - Chronological price series
 * @param {number[]} [inputs.distributions] - Optional distribution series
 * @returns {Object} Standardized Quant Result
 */
export function runTotalReturn(inputs) {
    const prices = inputs?.prices;
    if (!Array.isArray(prices) || prices.length < 2) {
        return createQuantResult({
            modelId: "perf.total_return",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 2 price observations required to compute return"]
        });
    }

    const n = prices.length;
    const startPrice = prices[0];
    const endPrice = prices[n - 1];

    if (startPrice <= 0) {
        return createQuantResult({
            modelId: "perf.total_return",
            status: MODEL_STATUS.ERROR,
            warnings: ["Initial price must be greater than zero"]
        });
    }

    const priceReturn = (endPrice - startPrice) / startPrice;
    const returns = [];
    const cumulativeReturnCurve = [0];

    for (let i = 1; i < n; i++) {
        const prev = prices[i - 1];
        const curr = prices[i];
        const r = prev > 0 ? (curr - prev) / prev : 0;
        returns.push(r);
        cumulativeReturnCurve.push((curr - startPrice) / startPrice);
    }

    // If distributions are provided, calculate distribution-adjusted total return
    let totalReturn = priceReturn;
    let distributionYield = 0;
    if (Array.isArray(inputs.distributions) && inputs.distributions.length > 0) {
        const totalDist = inputs.distributions.reduce((sum, d) => sum + (Number(d) || 0), 0);
        distributionYield = totalDist / startPrice;
        totalReturn = priceReturn + distributionYield;
    }

    return createQuantResult({
        modelId: "perf.total_return",
        inputs: { observations: n, startPrice, endPrice },
        outputs: {
            priceReturn,
            totalReturn,
            distributionYield,
            returns,
            cumulativeReturnCurve
        },
        metrics: {
            startPrice,
            endPrice,
            observationCount: n
        },
        assumptions: {
            compounding: "Daily discrete simple returns",
            distributionReinvestment: inputs.distributions ? "Add-back distribution yield" : "Price return only"
        },
        methodology: "Discrete periodic returns R_t = (P_t - P_{t-1}) / P_{t-1}. Cumulative total return accounts for capital appreciation and cash distributions."
    });
}
