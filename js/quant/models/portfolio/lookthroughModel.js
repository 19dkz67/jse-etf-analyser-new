/**
 * js/quant/models/portfolio/lookthroughModel.js
 * JSE ETF Intelligence Platform — Look-Through Exposure Model (Spec §15)
 *
 * Aggregates ETF look-through constituent weights through the portfolio:
 * Effective Exposure(Security_k) = sum_j (w_ETF_j * w_constituent_jk)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Aggregates underlying company exposures across portfolio ETFs
 * @param {Object} inputs
 * @param {Record<string, number>} inputs.etfWeights - Map of { etfTicker: portfolioWeightPct }
 * @param {Record<string, Record<string, number>>} inputs.etfConstituents - Map of { etfTicker: { companyTicker: weightPct } }
 * @returns {Object} QuantResultStandard
 */
export function runLookthrough(inputs) {
    const { etfWeights = {}, etfConstituents = {} } = inputs || {};
    const etfTickers = Object.keys(etfWeights).filter(t => (etfWeights[t] || 0) > 0);

    if (etfTickers.length === 0) {
        return createQuantResult({
            modelId: "port.lookthrough",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Portfolio ETF weights must contain at least one positive allocation"]
        });
    }

    const totalPortfolioWeight = etfTickers.reduce((s, t) => s + (Number(etfWeights[t]) || 0), 0) || 100;

    // Aggregate single-stock look-through exposures
    const aggregatedMap = new Map();

    for (const etf of etfTickers) {
        const etfWeightNormalized = (Number(etfWeights[etf]) || 0) / totalPortfolioWeight; // 0.0 to 1.0
        const constituents = etfConstituents[etf] || {};
        const constKeys = Object.keys(constituents);
        const constSum = constKeys.reduce((s, c) => s + (Number(constituents[c]) || 0), 0) || 100;

        for (const company of constKeys) {
            const rawWeight = Number(constituents[company]) || 0;
            const companyNormalizedWeight = rawWeight / constSum; // 0.0 to 1.0 within ETF
            const effectiveContribution = etfWeightNormalized * companyNormalizedWeight * 100; // in %

            if (!aggregatedMap.has(company)) {
                aggregatedMap.set(company, {
                    ticker: company,
                    effectiveWeight: 0,
                    contributingEtfs: []
                });
            }
            const record = aggregatedMap.get(company);
            record.effectiveWeight += effectiveContribution;
            record.contributingEtfs.push({
                etf,
                etfPortWeight: etfWeightNormalized * 100,
                constituentWeightInEtf: companyNormalizedWeight * 100,
                effectiveContribution
            });
        }
    }

    const aggregatedHoldings = Array.from(aggregatedMap.values());
    aggregatedHoldings.sort((a, b) => b.effectiveWeight - a.effectiveWeight);

    // Compute HHI on look-through securities
    let hhiSecurities = 0;
    for (const item of aggregatedHoldings) {
        const wFraction = item.effectiveWeight / 100;
        hhiSecurities += wFraction * wFraction;
    }
    const effectiveNumberSecurities = hhiSecurities > 0 ? 1 / hhiSecurities : 0;

    const top10 = aggregatedHoldings.slice(0, 10);
    const top10Sum = top10.reduce((s, item) => s + item.effectiveWeight, 0);

    return createQuantResult({
        modelId: "port.lookthrough",
        inputs: { etfCount: etfTickers.length },
        outputs: {
            uniqueSecuritiesCount: aggregatedHoldings.length,
            top10LookthroughHoldings: top10,
            top10WeightSum: top10Sum,
            lookthroughHhi: hhiSecurities,
            effectiveNumberSecurities,
            allLookthroughHoldings: aggregatedHoldings
        },
        metrics: {
            concentrationRating: top10Sum > 60 ? "HIGHLY_CONCENTRATED_STOCK_EXPOSURE" : top10Sum > 40 ? "MODERATE_STOCK_EXPOSURE" : "WELL_DIVERSIFIED",
            effectiveDiversificationRatio: aggregatedHoldings.length > 0 ? (effectiveNumberSecurities / aggregatedHoldings.length) : 0
        },
        methodology: "Effective Single-Stock Exposure: sum_j [w(ETF_j) * w(Security_k in ETF_j)]. De-duplicates hidden overlapping securities.",
        assumptions: { etfNormalization: "Sum of ETF portfolio weights normalized to 100%" }
    });
}
