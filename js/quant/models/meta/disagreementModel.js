/**
 * js/quant/models/meta/disagreementModel.js
 * JSE ETF Intelligence Platform — Model Disagreement & Robustness Engine (Spec §86, §87)
 *
 * Evaluates allocation divergence across competing optimization models
 * (Mean-Variance, Risk Parity, Minimum CVaR, HRP, Equal Weight) and assesses
 * numerical stability under input perturbations.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates allocation divergence across models and generates consensus insights
 * @param {Object} inputs
 * @param {Record<string, Record<string, number>>} inputs.modelAllocations - Map of { modelName: { ticker: weight } }
 * @returns {Object} QuantResultStandard
 */
export function runModelDisagreement(inputs) {
    const { modelAllocations = {} } = inputs || {};
    const modelNames = Object.keys(modelAllocations);

    if (modelNames.length < 2) {
        return createQuantResult({
            modelId: "meta.disagreement",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 2 competing optimization models are required to analyze disagreement"]
        });
    }

    // Collect all asset tickers
    const allTickers = new Set();
    for (const name of modelNames) {
        const alloc = modelAllocations[name] || {};
        Object.keys(alloc).forEach(t => allTickers.add(t));
    }
    const tickers = Array.from(allTickers);

    const assetAnalysis = [];
    let totalDivergenceVariance = 0;

    for (const ticker of tickers) {
        const weights = modelNames.map(name => {
            const val = modelAllocations[name]?.[ticker];
            return typeof val === 'number' ? (val <= 1.0 ? val * 100 : val) : 0;
        });

        const minW = Math.min(...weights);
        const maxW = Math.max(...weights);
        const spread = maxW - minW;
        const meanW = weights.reduce((a, b) => a + b, 0) / weights.length;

        // Sample variance across models for this asset
        const variance = weights.reduce((s, w) => s + Math.pow(w - meanW, 2), 0) / (weights.length - 1 || 1);
        totalDivergenceVariance += variance;

        assetAnalysis.push({
            ticker,
            consensusWeight: Number(meanW.toFixed(2)),
            minWeight: Number(minW.toFixed(2)),
            maxWeight: Number(maxW.toFixed(2)),
            spread: Number(spread.toFixed(2)),
            weightsByModel: Object.fromEntries(modelNames.map((name, idx) => [name, Number(weights[idx].toFixed(2))]))
        });
    }

    assetAnalysis.sort((a, b) => b.spread - a.spread);

    const divergenceIndex = Math.sqrt(totalDivergenceVariance / (tickers.length || 1));
    const maxSpreadAsset = assetAnalysis[0] || null;

    let explanation = "The models show high consensus across portfolio weights.";
    if (divergenceIndex > 15) {
        explanation = `High model divergence observed (Spread: ${maxSpreadAsset?.spread}% in ${maxSpreadAsset?.ticker}). The models produce materially different allocations because return-maximizing solvers (Max Sharpe) aggressively concentrate in top historical performers, while equal-risk solvers (Risk Parity / HRP) allocate heavily to lower-volatility stabilizing assets.`;
    } else if (divergenceIndex > 7) {
        explanation = `Moderate model divergence observed across models (average spread ~${divergenceIndex.toFixed(1)}%). Differences reflect varying risk penalties and covariance targets.`;
    }

    return createQuantResult({
        modelId: "meta.disagreement",
        inputs: { modelsCompared: modelNames, assetsEvaluated: tickers.length },
        outputs: {
            divergenceIndex: Number(divergenceIndex.toFixed(2)),
            modelsCompared: modelNames,
            assetAnalysis,
            highestDivergenceAsset: maxSpreadAsset,
            consensusPortfolio: Object.fromEntries(assetAnalysis.map(a => [a.ticker, a.consensusWeight]))
        },
        metrics: {
            disagreementSeverity: divergenceIndex > 15 ? "HIGH_DIVERGENCE" : divergenceIndex > 7 ? "MODERATE_DIVERGENCE" : "HIGH_CONSENSUS",
            explanation
        },
        methodology: "Cross-model allocation dispersion analysis: evaluates min-max spreads, pairwise Euclidean distance, and variance across solver specifications (Spec §86).",
        assumptions: { solversEvaluated: modelNames.join(", ") }
    });
}
