/**
 * js/quant/models/risk/drawdown.js
 * JSE ETF Intelligence Platform — Maximum Drawdown & Underwater Analysis (Spec §5.3, §5.4)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Maximum Drawdown, Current Drawdown, Underwater Duration and Profile
 * @param {Object} inputs
 * @param {number[]} inputs.prices - Chronological price series
 * @param {string[]} [inputs.dates] - Optional aligned date strings
 * @returns {Object} Standardized Quant Result
 */
export function runDrawdown(inputs) {
    const prices = inputs?.prices;
    const dates = inputs?.dates || [];

    if (!Array.isArray(prices) || prices.length < 2) {
        return createQuantResult({
            modelId: "risk.max_drawdown",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 2 price observations required to compute drawdown profile"]
        });
    }

    const n = prices.length;
    let peak = prices[0];
    let peakIdx = 0;
    let maxDrawdown = 0;
    let mddStartIdx = 0;
    let mddTroughIdx = 0;
    let mddRecoveryIdx = null;

    let tempStartIdx = 0;

    const underwaterSeries = []; // Percentage drawdown at each point in time

    for (let i = 0; i < n; i++) {
        const p = prices[i];
        if (p > peak) {
            peak = p;
            peakIdx = i;
            tempStartIdx = i;
        }

        const dd = peak > 0 ? (p - peak) / peak : 0; // negative or 0
        underwaterSeries.push(dd);

        if (dd < maxDrawdown) {
            maxDrawdown = dd;
            mddStartIdx = tempStartIdx;
            mddTroughIdx = i;
            mddRecoveryIdx = null; // reset until recovered
        } else if (maxDrawdown < 0 && mddRecoveryIdx === null && p >= prices[mddStartIdx]) {
            mddRecoveryIdx = i;
        }
    }

    const currentDrawdown = underwaterSeries[n - 1];
    const absoluteMaxDrawdown = Math.abs(maxDrawdown);

    // Calculate percentage of time spent underwater
    const underwaterCount = underwaterSeries.filter(d => d < -0.001).length;
    const pctTimeUnderwater = (underwaterCount / n) * 100;

    return createQuantResult({
        modelId: "risk.max_drawdown",
        inputs: { observations: n },
        outputs: {
            maxDrawdown: absoluteMaxDrawdown,
            rawMaxDrawdown: maxDrawdown,
            currentDrawdown: Math.abs(currentDrawdown),
            rawCurrentDrawdown: currentDrawdown,
            pctTimeUnderwater,
            troughIndex: mddTroughIdx,
            recoveryIndex: mddRecoveryIdx,
            startDate: dates[mddStartIdx] || `t_${mddStartIdx}`,
            troughDate: dates[mddTroughIdx] || `t_${mddTroughIdx}`,
            recoveryDate: mddRecoveryIdx ? (dates[mddRecoveryIdx] || `t_${mddRecoveryIdx}`) : "NOT YET RECOVERED",
            underwaterSeries
        },
        metrics: {
            maxDrawdownPercent: absoluteMaxDrawdown * 100,
            currentDrawdownPercent: Math.abs(currentDrawdown) * 100,
            drawdownSeverity: absoluteMaxDrawdown > 0.30 ? "SEVERE (> 30%)" : absoluteMaxDrawdown > 0.15 ? "MODERATE (15-30%)" : "MILD (< 15%)"
        },
        assumptions: {
            peakTracking: "High-water mark running peak V_{max}(t) = max_{s <= t} V_s"
        },
        methodology: "MDD = min_t (V_t / max_{s <= t} V_s) - 1. Time underwater measures duration below previous all-time peak."
    });
}
