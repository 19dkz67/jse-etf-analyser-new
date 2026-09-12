/**
 * js/quant/models/risk/volatility.js
 * JSE ETF Intelligence Platform — Volatility & Downside Semi-Deviation Model (Spec §5.1, §5.2, §5.8)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Calculates Annualized Volatility, Downside Semi-Deviation, and Dispersion Metrics
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Daily simple return series
 * @param {number} [inputs.targetReturn=0] - Threshold for downside deviation (default: 0)
 * @param {number} [inputs.tradingDays=250] - Annualization factor (default: 250)
 * @returns {Object} Standardized Quant Result
 */
export function runVolatility(inputs) {
    const returns = inputs?.returns;
    const target = inputs?.targetReturn ?? 0;
    const tradingDays = inputs?.tradingDays || 250;

    if (!Array.isArray(returns) || returns.length < 2) {
        return createQuantResult({
            modelId: "risk.volatility",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 2 daily return observations required to compute volatility"]
        });
    }

    const n = returns.length;
    const mean = returns.reduce((acc, r) => acc + r, 0) / n;

    // Sample variance: 1/(n-1) * sum(r_i - mean)^2
    const variance = returns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / (n - 1);
    const dailyVolatility = Math.sqrt(Math.max(0, variance));
    const annualizedVolatility = dailyVolatility * Math.sqrt(tradingDays);

    // Downside deviation (semi-deviation): only penalize returns below target
    const downsideDiffs = returns.map(r => Math.min(0, r - target));
    const downsideVariance = downsideDiffs.reduce((acc, d) => acc + Math.pow(d, 2), 0) / (n - 1);
    const downsideDeviation = Math.sqrt(Math.max(0, downsideVariance)) * Math.sqrt(tradingDays);

    // Skewness and Kurtosis
    let m3 = 0, m4 = 0;
    for (let i = 0; i < n; i++) {
        const diff = returns[i] - mean;
        m3 += Math.pow(diff, 3);
        m4 += Math.pow(diff, 4);
    }
    m3 /= n;
    m4 /= n;
    const variancePop = variance * ((n - 1) / n);
    const stdPop = Math.sqrt(variancePop);
    const skewness = stdPop > 0 ? m3 / Math.pow(stdPop, 3) : 0;
    const kurtosis = stdPop > 0 ? (m4 / Math.pow(stdPop, 4)) - 3 : 0; // excess kurtosis

    return createQuantResult({
        modelId: "risk.volatility",
        inputs: { observations: n, targetReturn: target, annualizationFactor: tradingDays },
        outputs: {
            annualizedVolatility,
            dailyVolatility,
            downsideDeviation,
            variance: variance * tradingDays,
            skewness,
            excessKurtosis: kurtosis
        },
        metrics: {
            volatilityPercent: annualizedVolatility * 100,
            downsideDeviationPercent: downsideDeviation * 100,
            tailProfile: skewness < -0.5 ? "FAT LEFT TAIL (Negative skewness)" : "SYMMETRIC / POSITIVE SKEW"
        },
        assumptions: {
            annualizationFactor: tradingDays,
            downsideThreshold: target
        },
        methodology: "Sample standard deviation sigma = sqrt(1/(n-1) * sum(r_i - mean)^2) * sqrt(250). Downside semi-deviation considers only returns below target threshold."
    });
}
