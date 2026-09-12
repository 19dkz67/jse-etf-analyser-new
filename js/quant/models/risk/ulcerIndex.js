/**
 * js/quant/models/risk/ulcerIndex.js
 * JSE ETF Intelligence Platform — Ulcer Index & Downside Stress Model (Spec §5.5)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Ulcer Index: UI = sqrt( (1 / N) * sum(DD_t^2) )
 * @param {Object} inputs
 * @param {number[]} inputs.prices - Chronological price series
 * @param {number} [inputs.cagr] - Optional CAGR to calculate Martin Ratio (Ulcer Performance Index)
 * @param {number} [inputs.riskFreeRate=0.075] - Risk-free rate
 * @returns {Object} Standardized Quant Result
 */
export function runUlcerIndex(inputs) {
    const prices = inputs?.prices;
    const cagr = inputs?.cagr;
    const rf = inputs?.riskFreeRate ?? 0.075;

    if (!Array.isArray(prices) || prices.length < 2) {
        return createQuantResult({
            modelId: "risk.ulcer_index",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 2 price observations required to compute Ulcer Index"]
        });
    }

    const n = prices.length;
    let peak = prices[0];
    let sumSquaredDrawdowns = 0;

    for (let i = 0; i < n; i++) {
        const p = prices[i];
        if (p > peak) peak = p;
        const dd = peak > 0 ? (p - peak) / peak : 0; // negative or 0
        const ddPct = dd * 100; // in percentage terms as per Peter Martin formulation
        sumSquaredDrawdowns += Math.pow(ddPct, 2);
    }

    const ulcerIndexPct = Math.sqrt(sumSquaredDrawdowns / n);
    const ulcerIndexDecimal = ulcerIndexPct / 100;

    let martinRatio = null;
    if (cagr != null && ulcerIndexDecimal > 0) {
        martinRatio = (cagr - rf) / ulcerIndexDecimal;
    }

    return createQuantResult({
        modelId: "risk.ulcer_index",
        inputs: { observations: n, riskFreeRate: rf },
        outputs: {
            ulcerIndex: ulcerIndexDecimal,
            ulcerIndexPercent: ulcerIndexPct,
            martinRatio
        },
        metrics: {
            stressRating: ulcerIndexPct < 5 ? "LOW STRESS (< 5%)" : ulcerIndexPct < 15 ? "MODERATE STRESS (5-15%)" : "HIGH STRESS (> 15%)",
            martinRatioDescription: martinRatio != null ? `Excess return per unit of Ulcer stress: ${martinRatio.toFixed(2)}` : "CAGR not provided"
        },
        assumptions: {
            formulation: "Peter Martin (1987) quadratic underwater duration weighting"
        },
        methodology: "UI = sqrt(1/N * sum(DD_t^2)). Measures both the depth and duration of price drawdowns over time."
    });
}
