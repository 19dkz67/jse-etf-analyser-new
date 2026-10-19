/**
 * js/quant/models/rebalancing/driftModel.js
 * JSE ETF Intelligence Platform — Portfolio Drift & Rebalancing Engine (Spec §48, §49)
 *
 * Evaluates target versus actual portfolio weights, rebalancing thresholds,
 * absolute drift, and required turnover.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates allocation drift and rebalancing requirements
 * @param {Object} inputs
 * @param {Record<string, number>} inputs.targetWeights - Map of { ticker: targetWeightPct }
 * @param {Record<string, number>} inputs.currentWeights - Map of { ticker: currentWeightPct }
 * @param {number} [inputs.threshold=5.0] - Drift tolerance threshold percentage (default: 5.0%)
 * @returns {Object} QuantResultStandard
 */
export function runDrift(inputs) {
    const { targetWeights = {}, currentWeights = {}, threshold = 5.0 } = inputs || {};
    const allTickers = Array.from(new Set([
        ...Object.keys(targetWeights),
        ...Object.keys(currentWeights)
    ])).filter(t => (targetWeights[t] || 0) > 0 || (currentWeights[t] || 0) > 0);

    if (allTickers.length === 0) {
        return createQuantResult({
            modelId: "rebalance.drift",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least one constituent required in target or current weights"]
        });
    }

    const totalTarget = Object.values(targetWeights).reduce((s, w) => s + (Number(w) || 0), 0) || 100;
    const totalCurrent = Object.values(currentWeights).reduce((s, w) => s + (Number(w) || 0), 0) || 100;

    let totalAbsDrift = 0;
    let maxDrift = 0;
    let maxDriftTicker = null;
    const items = [];

    for (const ticker of allTickers) {
        const normTarget = ((Number(targetWeights[ticker]) || 0) / totalTarget) * 100;
        const normCurrent = ((Number(currentWeights[ticker]) || 0) / totalCurrent) * 100;
        const drift = normCurrent - normTarget;
        const absDrift = Math.abs(drift);

        totalAbsDrift += absDrift;
        if (absDrift > maxDrift) {
            maxDrift = absDrift;
            maxDriftTicker = ticker;
        }

        const isExceeded = absDrift > threshold;
        items.push({
            ticker,
            targetWeight: normTarget,
            currentWeight: normCurrent,
            drift,
            absDrift,
            status: isExceeded ? (drift > 0 ? "OVERWEIGHT" : "UNDERWEIGHT") : "BALANCED",
            exceedsThreshold: isExceeded
        });
    }

    items.sort((a, b) => b.absDrift - a.absDrift);

    // Turnover percentage required to rebalance back to target
    const turnoverPct = totalAbsDrift / 2;
    const rebalanceRequired = maxDrift > threshold;

    return createQuantResult({
        modelId: "rebalance.drift",
        inputs: { threshold, constituentCount: allTickers.length },
        outputs: {
            maxDrift,
            maxDriftTicker,
            totalAbsDrift,
            turnoverPct,
            rebalanceRequired,
            items,
            exceededCount: items.filter(i => i.exceedsThreshold).length
        },
        metrics: {
            portfolioDriftScore: Math.max(0, 100 - maxDrift * 5),
            actionRecommendation: rebalanceRequired ? "REBALANCE_TRIGGERED" : "PORTFOLIO_WITHIN_TOLERANCE"
        },
        methodology: "Calculates constituent weight drift D_i = w_{current, i} - w_{target, i} and two-way turnover = 0.5 * sum(|D_i|).",
        assumptions: { thresholdPercentage: threshold }
    });
}
