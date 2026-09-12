/**
 * js/quant/models/performance/cagr.js
 * JSE ETF Intelligence Platform — Compound Annual Growth Rate (CAGR) (Spec §4.2)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Compound Annual Growth Rate: (V_T / V_0)^(1 / n) - 1
 * @param {Object} inputs
 * @param {number} inputs.startPrice
 * @param {number} inputs.endPrice
 * @param {number} inputs.years
 * @returns {Object} Standardized Quant Result
 */
export function runCagr(inputs) {
    const { startPrice, endPrice, years } = inputs || {};

    if (!startPrice || startPrice <= 0 || !endPrice || endPrice <= 0 || !years || years <= 0) {
        return createQuantResult({
            modelId: "perf.cagr",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Valid startPrice > 0, endPrice > 0, and years > 0 required for CAGR calculation"]
        });
    }

    const cagr = Math.pow(endPrice / startPrice, 1 / years) - 1;
    const totalReturn = (endPrice - startPrice) / startPrice;

    return createQuantResult({
        modelId: "perf.cagr",
        inputs: { startPrice, endPrice, years },
        outputs: {
            cagr,
            totalReturn
        },
        metrics: {
            annualizedPercent: cagr * 100,
            holdingPeriodYears: years
        },
        assumptions: {
            compounding: "Annual geometric compounding",
            reinvestment: "Continuous capital compounding"
        },
        methodology: "CAGR = (V_T / V_0)^(1 / n) - 1, measuring constant annual rate of return over horizon n."
    });
}
