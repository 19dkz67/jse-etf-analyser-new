/**
 * js/quant/models/portfolio/overlapModel.js
 * JSE ETF Intelligence Platform — ETF Holdings Overlap Engine (Spec §14)
 *
 * Computes weight intersection overlap between ETF pairs and portfolio holdings:
 * Overlap(A, B) = sum_i min(w_Ai, w_Bi)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates pairwise and portfolio-level holdings overlap
 * @param {Object} inputs
 * @param {Record<string, number>} inputs.holdingsA - Map of { constituentTicker: weightPercent }
 * @param {Record<string, number>} inputs.holdingsB - Map of { constituentTicker: weightPercent }
 * @returns {Object} QuantResultStandard
 */
export function runOverlap(inputs) {
    const { holdingsA = {}, holdingsB = {} } = inputs || {};
    const keysA = Object.keys(holdingsA);
    const keysB = Object.keys(holdingsB);

    if (keysA.length === 0 || keysB.length === 0) {
        return createQuantResult({
            modelId: "port.overlap",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Holdings dictionaries for both funds A and B must be non-empty"]
        });
    }

    // Normalize weights to 100% basis
    const totalA = keysA.reduce((s, k) => s + (Number(holdingsA[k]) || 0), 0) || 100;
    const totalB = keysB.reduce((s, k) => s + (Number(holdingsB[k]) || 0), 0) || 100;

    let overlapSum = 0;
    const duplicatedHoldings = [];

    const allKeys = new Set([...keysA, ...keysB]);
    for (const key of allKeys) {
        const normA = ((Number(holdingsA[key]) || 0) / totalA) * 100;
        const normB = ((Number(holdingsB[key]) || 0) / totalB) * 100;
        const minWeight = Math.min(normA, normB);

        if (minWeight > 0.001) {
            overlapSum += minWeight;
            duplicatedHoldings.push({
                ticker: key,
                weightA: normA,
                weightB: normB,
                overlapContribution: minWeight
            });
        }
    }

    duplicatedHoldings.sort((a, b) => b.overlapContribution - a.overlapContribution);

    const largestDuplicatedExposure = duplicatedHoldings.length > 0 ? duplicatedHoldings[0] : null;

    return createQuantResult({
        modelId: "port.overlap",
        inputs: { constituentsA: keysA.length, constituentsB: keysB.length },
        outputs: {
            overlapPercentage: overlapSum,
            duplicatedConstituentsCount: duplicatedHoldings.length,
            largestDuplicatedExposure,
            topDuplicatedHoldings: duplicatedHoldings.slice(0, 10),
            uniqueCountA: keysA.filter(k => !holdingsB[k]).length,
            uniqueCountB: keysB.filter(k => !holdingsA[k]).length
        },
        metrics: {
            overlapCategory: overlapSum >= 60 ? "HIGH_DUPLICATION" : overlapSum >= 30 ? "MODERATE_OVERLAP" : "EFFECTIVE_DIVERSIFICATION",
            effectiveDiversificationScore: Math.max(0, 100 - overlapSum)
        },
        methodology: "Weight Intersection Overlap: Overlap(A, B) = sum_i min(w_Ai, w_Bi) across look-through constituents.",
        assumptions: { weightBasis: "Normalized to 100% per fund" }
    });
}
