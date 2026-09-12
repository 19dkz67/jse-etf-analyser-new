/**
 * js/quant/models/portfolio/concentration.js
 * JSE ETF Intelligence Platform — Concentration Models (Spec §12)
 *
 * Implements:
 * - Weight Concentration (Top 1, Top 3, Top 5)
 * - Herfindahl-Hirschman Index (HHI)
 * - Effective Number of Assets (N_eff)
 * - Concentration Risk Tiers
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Portfolio Concentration Metrics
 * @param {Object} inputs
 * @param {number[]} inputs.weights - Array of portfolio weights summing to 1.0 (or 100%)
 * @param {string[]} [inputs.tickers] - Optional aligned ticker names
 * @returns {Object} Standardized Quant Result
 */
export function runConcentration(inputs) {
    const rawWeights = inputs?.weights;
    const tickers = inputs?.tickers || [];

    if (!Array.isArray(rawWeights) || rawWeights.length === 0) {
        return createQuantResult({
            modelId: "port.concentration",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least one asset weight is required"]
        });
    }

    // Normalize weights so they sum to 1.0
    const sumW = rawWeights.reduce((acc, w) => acc + (Number(w) || 0), 0);
    if (sumW <= 0) {
        return createQuantResult({
            modelId: "port.concentration",
            status: MODEL_STATUS.ERROR,
            warnings: ["Sum of weights must be strictly positive"]
        });
    }

    const weights = rawWeights.map(w => (Number(w) || 0) / sumW);
    const n = weights.length;

    // Herfindahl-Hirschman Index: HHI = sum(w_i^2)
    const hhi = weights.reduce((acc, w) => acc + Math.pow(w, 2), 0);

    // Effective Number of Assets: N_eff = 1 / HHI
    const effectiveAssets = hhi > 0 ? (1 / hhi) : 0;

    // Sort descending for top-N concentration
    const sorted = weights.map((w, idx) => ({ weight: w, ticker: tickers[idx] || `Asset_${idx + 1}` }))
                          .sort((a, b) => b.weight - a.weight);

    const top1Weight = sorted[0]?.weight || 0;
    const top3Weight = sorted.slice(0, 3).reduce((acc, item) => acc + item.weight, 0);
    const top5Weight = sorted.slice(0, 5).reduce((acc, item) => acc + item.weight, 0);

    // Concentration Risk Tier
    let riskTier = "LOW CONCENTRATION";
    if (top1Weight > 0.35 || hhi > 0.25) {
        riskTier = "HIGH CONCENTRATION";
    } else if (top1Weight > 0.20 || hhi > 0.15) {
        riskTier = "MODERATE CONCENTRATION";
    }

    return createQuantResult({
        modelId: "port.concentration",
        inputs: { assetCount: n, topHolding: sorted[0]?.ticker },
        outputs: {
            hhi,
            effectiveAssets,
            top1Weight,
            top3Weight,
            top5Weight,
            normalizedWeights: weights,
            rankedHoldings: sorted
        },
        metrics: {
            effectiveAssetRatio: `${effectiveAssets.toFixed(1)} / ${n} assets`,
            hhiPercent: (hhi * 100).toFixed(2),
            riskTier
        },
        assumptions: {
            normalization: "Weights normalized to sum strictly to 1.0 (100%)"
        },
        methodology: "HHI = sum(w_i^2). Effective Number of Assets N_eff = 1 / sum(w_i^2). Unbiased diversification benchmark."
    });
}
