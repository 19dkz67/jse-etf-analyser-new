/**
 * js/quant/models/factors/factorCrowdingModel.js
 * JSE ETF Intelligence Platform — Factor Crowding & Concentration Engine (Spec §60)
 *
 * Detects hidden portfolio factor concentration where ostensibly diversified
 * ETFs share overlapping bets on the same underlying systematic factors
 * (e.g., Growth, Momentum, Quality, Low Volatility, Value, Size).
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

// Standard institutional factor profiles for representative JSE ETF universe
const DEFAULT_ETF_FACTOR_DNA = {
    STX40:   { value: 0.2, growth: -0.1, momentum: 0.1, quality: 0.4, size: 1.2, lowVol: -0.2 },
    SYG500:  { value: -0.5, growth: 0.8, momentum: 0.6, quality: 0.7, size: 1.0, lowVol: 0.1 },
    STXWDM:  { value: -0.2, growth: 0.5, momentum: 0.4, quality: 0.5, size: 0.9, lowVol: 0.2 },
    GLD:     { value: 0.0, growth: 0.0, momentum: 0.3, quality: -0.2, size: 0.5, lowVol: 0.4 },
    STXGOV:  { value: 0.1, growth: -0.4, momentum: -0.2, quality: 0.6, size: 0.0, lowVol: 0.9 },
    STXDIV:  { value: 0.9, growth: -0.6, momentum: -0.1, quality: 0.3, size: 0.4, lowVol: 0.5 },
    STXRES:  { value: 0.7, growth: -0.3, momentum: 0.4, quality: -0.1, size: 0.8, lowVol: -0.8 },
    STXIND:  { value: -0.3, growth: 0.6, momentum: 0.3, quality: 0.5, size: 0.9, lowVol: 0.1 }
};

/**
 * Computes portfolio factor crowding and hidden factor concentration
 * @param {Object} inputs
 * @param {Record<string, number>} inputs.allocations - Map of { ticker: weight }
 * @param {Record<string, Object>} [inputs.etfFactorProfiles={}] - Custom factor profiles
 * @returns {Object} QuantResultStandard
 */
export function runFactorCrowding(inputs) {
    const { allocations = {}, etfFactorProfiles = {} } = inputs || {};
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);

    if (tickers.length === 0) {
        return createQuantResult({
            modelId: "factor.crowding",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Allocations map must contain at least one positive weight."]
        });
    }

    const profiles = { ...DEFAULT_ETF_FACTOR_DNA, ...etfFactorProfiles };
    const factors = ["value", "growth", "momentum", "quality", "size", "lowVol"];
    const totalWeight = tickers.reduce((s, t) => s + (Number(allocations[t]) || 0), 0) || 100;

    // Aggregate portfolio weighted factor exposures
    const portfolioFactorTilt = {
        value: 0, growth: 0, momentum: 0, quality: 0, size: 0, lowVol: 0
    };

    tickers.forEach(ticker => {
        const normWeight = (Number(allocations[ticker]) || 0) / totalWeight;
        const dna = profiles[ticker] || { value: 0, growth: 0, momentum: 0, quality: 0, size: 0, lowVol: 0 };
        factors.forEach(f => {
            portfolioFactorTilt[f] += normWeight * (dna[f] || 0);
        });
    });

    // Evaluate factor crowding metrics:
    // Factor Herfindahl index based on absolute tilts
    let sumAbsTilt = 0;
    let sumSqTilt = 0;
    const crowdedFactors = [];

    factors.forEach(f => {
        const tilt = portfolioFactorTilt[f];
        const absTilt = Math.abs(tilt);
        sumAbsTilt += absTilt;
        sumSqTilt += tilt * tilt;

        if (absTilt >= 0.50) {
            crowdedFactors.push({
                factor: f,
                tilt: Number(tilt.toFixed(2)),
                intensity: absTilt >= 0.75 ? "HIGH_CROWDING" : "MODERATE_CROWDING"
            });
        }
    });

    // Effective number of factor bets: N_factors = (sum |f_k|)^2 / sum(f_k^2)
    const effectiveFactorBets = sumSqTilt > 0 ? Math.min(factors.length, Math.pow(sumAbsTilt, 2) / sumSqTilt) : factors.length;
    const factorCrowdingScore = Math.min(100, Math.round((sumSqTilt / factors.length) * 150));

    // Generate human-readable crowding diagnosis
    let crowdingDiagnosis = "Factor exposures are well-balanced across systematic dimensions.";
    if (crowdedFactors.length >= 2) {
        crowdingDiagnosis = `Portfolio shows elevated factor crowding in ${crowdedFactors.map(c => c.factor.toUpperCase()).join(" and ")}. Although multiple ETFs are held, they share correlated factor drivers.`;
    } else if (crowdedFactors.length === 1) {
        crowdingDiagnosis = `Concentrated factor exposure in ${crowdedFactors[0].factor.toUpperCase()} (${crowdedFactors[0].tilt > 0 ? "Long" : "Short"}).`;
    }

    return createQuantResult({
        modelId: "factor.crowding",
        modelVersion: "1.0.0",
        status: MODEL_STATUS.SUCCESS,
        inputs: {
            constituentCount: tickers.length,
            tickers
        },
        outputs: {
            portfolioFactorTilt,
            crowdedFactors,
            effectiveFactorBets: Number(effectiveFactorBets.toFixed(2)),
            factorCrowdingScore,
            crowdingDiagnosis
        },
        metrics: {
            crowdingLevel: factorCrowdingScore >= 60 ? "HIGH_CROWDING" : factorCrowdingScore >= 35 ? "MODERATE_CROWDING" : "DIVERSIFIED",
            dominantFactor: factors.reduce((maxF, f) => Math.abs(portfolioFactorTilt[f]) > Math.abs(portfolioFactorTilt[maxF]) ? f : maxF, factors[0])
        },
        assumptions: {
            factorsStandard: "MSCI Barra 6-factor standard (Value, Growth, Momentum, Quality, Size, Low-Vol)",
            factorScale: "Normalized cross-sectional Z-score tilt (-2.0 to +2.0)"
        },
        warnings: crowdedFactors.length >= 2 ? [
            "FACTOR CROWDING (§60): Multiple ETFs share large positive tilts in the same systematic risk factors, diminishing true diversification benefits."
        ] : [],
        methodology: "Computes constituent-weighted net portfolio factor exposures, factor concentration Herfindahl index, and effective number of independent factor bets."
    });
}
