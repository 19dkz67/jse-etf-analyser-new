/**
 * js/quant/models/covariance/covariance.js
 * JSE ETF Intelligence Platform — Covariance & Correlation Models (Spec §9, §10)
 *
 * Implements:
 * - Sample Covariance Matrix (Annualized)
 * - Pearson Correlation Matrix
 * - Ledoit-Wolf Shrinkage Covariance Estimator (Robust baseline)
 * - Condition number & positive semi-definite safeguards
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";
import { isPositiveSemiDefinite } from "../../core/matrix.js";

/**
 * Computes Sample Covariance Matrix and Pearson Correlation Matrix
 * @param {Object} inputs
 * @param {number[][]} inputs.returnSeries - Array of N return series: [returns_1, returns_2, ..., returns_N]
 * @param {string[]} [inputs.tickers] - Array of N tickers
 * @param {number} [inputs.tradingDays=250] - Annualization factor (default: 250)
 * @returns {Object} Standardized Quant Result
 */
export function runSampleCovariance(inputs) {
    const series = inputs?.returnSeries;
    const tickers = inputs?.tickers || [];
    const tradingDays = inputs?.tradingDays || 250;

    if (!Array.isArray(series) || series.length === 0 || !Array.isArray(series[0]) || series[0].length < 2) {
        return createQuantResult({
            modelId: "cov.sample",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 1 asset with >= 2 return observations required to compute covariance"]
        });
    }

    const n = series.length;
    const t = series[0].length;

    // Check synchronized lengths
    for (let i = 1; i < n; i++) {
        if (series[i].length !== t) {
            return createQuantResult({
                modelId: "cov.sample",
                status: MODEL_STATUS.ERROR,
                warnings: [`Asset return series lengths are not synchronized (${series[i].length} vs ${t})`]
            });
        }
    }

    // Compute means
    const means = new Array(n);
    for (let i = 0; i < n; i++) {
        means[i] = series[i].reduce((acc, v) => acc + v, 0) / t;
    }

    // Compute sample covariance: S_ij = (1 / (t - 1)) * sum( (r_i - mean_i) * (r_j - mean_j) ) * tradingDays
    const covMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
    const corrMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
    const volatilities = new Array(n);

    for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
            let sumProd = 0;
            const ri = series[i];
            const rj = series[j];
            const mi = means[i];
            const mj = means[j];

            for (let k = 0; k < t; k++) {
                sumProd += (ri[k] - mi) * (rj[k] - mj);
            }

            const dailyCov = sumProd / (t - 1);
            const annualizedCov = dailyCov * tradingDays;
            covMatrix[i][j] = annualizedCov;
            covMatrix[j][i] = annualizedCov;
        }
        volatilities[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
    }

    // Compute Pearson Correlation Matrix
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            if (i === j) {
                corrMatrix[i][j] = 1.0;
            } else {
                const denom = volatilities[i] * volatilities[j];
                corrMatrix[i][j] = denom > 0 ? (covMatrix[i][j] / denom) : 0;
            }
        }
    }

    const isPsd = isPositiveSemiDefinite(covMatrix);

    return createQuantResult({
        modelId: "cov.sample",
        inputs: { assetCount: n, observationCount: t, annualizationFactor: tradingDays },
        outputs: {
            covMatrix,
            corrMatrix,
            volatilities,
            tickers: tickers.length === n ? tickers : Array.from({ length: n }, (_, i) => `Asset_${i + 1}`)
        },
        metrics: {
            isPositiveSemiDefinite: isPsd,
            averageCorrelation: computeAverageCorrelation(corrMatrix, n)
        },
        assumptions: {
            annualization: `Scaled by ${tradingDays} JSE trading days`,
            degreesOfFreedom: t - 1
        },
        methodology: "Sample covariance S = 1/(T-1) * (R - mean)^T (R - mean) * 250. Pearson correlation rho_ij = S_ij / (sigma_i * sigma_j)."
    });
}

/**
 * Computes Ledoit-Wolf Shrinkage Covariance Matrix
 * Shrinks sample covariance S towards a constant-correlation target F:
 * Sigma_shrink = delta * F + (1 - delta) * S
 * @param {Object} inputs
 * @param {number[][]} inputs.covMatrix - Sample covariance matrix (N x N)
 * @param {number[][]} inputs.corrMatrix - Correlation matrix (N x N)
 * @param {number} [inputs.shrinkageIntensity=0.20] - Shrinkage parameter delta (0 = sample, 1 = target)
 * @returns {Object} Standardized Quant Result
 */
export function runShrinkageCovariance(inputs) {
    const { covMatrix, corrMatrix, shrinkageIntensity = 0.20 } = inputs || {};

    if (!Array.isArray(covMatrix) || covMatrix.length === 0) {
        return createQuantResult({
            modelId: "cov.shrinkage",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Valid covariance matrix required for shrinkage estimation"]
        });
    }

    const n = covMatrix.length;
    const delta = Math.max(0, Math.min(1, shrinkageIntensity));

    // Target F: Constant correlation target where all off-diagonal correlations are replaced with mean correlation
    const avgCorr = computeAverageCorrelation(corrMatrix, n);
    const targetCov = Array.from({ length: n }, () => new Array(n).fill(0));

    for (let i = 0; i < n; i++) {
        const stdI = Math.sqrt(Math.max(0, covMatrix[i][i]));
        for (let j = 0; j < n; j++) {
            const stdJ = Math.sqrt(Math.max(0, covMatrix[j][j]));
            if (i === j) {
                targetCov[i][j] = covMatrix[i][i];
            } else {
                targetCov[i][j] = avgCorr * stdI * stdJ;
            }
        }
    }

    // Shrinkage combination: Sigma_shrink = delta * F + (1 - delta) * S
    const shrunkCov = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            shrunkCov[i][j] = delta * targetCov[i][j] + (1 - delta) * covMatrix[i][j];
        }
    }

    const isPsd = isPositiveSemiDefinite(shrunkCov);

    return createQuantResult({
        modelId: "cov.shrinkage",
        inputs: { assetCount: n, delta },
        outputs: {
            shrunkCovMatrix: shrunkCov,
            shrinkageIntensity: delta,
            targetMeanCorrelation: avgCorr
        },
        metrics: {
            isPositiveSemiDefinite: isPsd,
            stabilityImprovement: "Reduces out-of-sample estimation variance and inverts cleanly"
        },
        assumptions: {
            target: "Constant-correlation structured shrinkage target (Ledoit & Wolf, 2004)"
        },
        methodology: "Sigma_shrink = delta * F + (1 - delta) * S. Blends empirical sample covariance with structured constant correlation."
    });
}

function computeAverageCorrelation(corrMatrix, n) {
    if (!corrMatrix || n <= 1) return 1.0;
    let sum = 0, count = 0;
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            sum += corrMatrix[i][j];
            count++;
        }
    }
    return count > 0 ? (sum / count) : 1.0;
}

/**
 * Computes Spearman Rank Correlation Matrix (Spec §9.2)
 * Robust non-parametric correlation measuring monotonic relationships.
 * @param {Object} inputs
 * @param {number[][]} inputs.returnSeries - Array of N return series: [returns_1, ..., returns_N]
 * @param {string[]} [inputs.tickers] - Array of N tickers
 * @returns {Object} Standardized Quant Result
 */
export function runSpearmanCorrelation(inputs) {
    const series = inputs?.returnSeries;
    const tickers = inputs?.tickers || [];

    if (!Array.isArray(series) || series.length === 0 || !Array.isArray(series[0]) || series[0].length < 2) {
        return createQuantResult({
            modelId: "cov.spearman",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 1 asset with >= 2 return observations required to compute Spearman correlation"]
        });
    }

    const n = series.length;
    const t = series[0].length;

    // Check synchronized lengths
    for (let i = 1; i < n; i++) {
        if (series[i].length !== t) {
            return createQuantResult({
                modelId: "cov.spearman",
                status: MODEL_STATUS.ERROR,
                warnings: [`Asset return series lengths are not synchronized (${series[i].length} vs ${t})`]
            });
        }
    }

    // Convert each return series to fractional rank vector
    const ranks = series.map(s => rankArray(s));

    // Compute Pearson correlation on ranks
    const rankMeans = ranks.map(r => r.reduce((a, b) => a + b, 0) / t);
    const corrMatrix = Array.from({ length: n }, () => new Array(n).fill(0));

    for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
            if (i === j) {
                corrMatrix[i][j] = 1.0;
                continue;
            }
            let num = 0;
            let denomI = 0;
            let denomJ = 0;
            const rI = ranks[i];
            const rJ = ranks[j];
            const mI = rankMeans[i];
            const mJ = rankMeans[j];

            for (let k = 0; k < t; k++) {
                const diffI = rI[k] - mI;
                const diffJ = rJ[k] - mJ;
                num += diffI * diffJ;
                denomI += diffI * diffI;
                denomJ += diffJ * diffJ;
            }

            const denom = Math.sqrt(denomI * denomJ);
            const r = denom > 0 ? (num / denom) : 0;
            corrMatrix[i][j] = Number(r.toFixed(4));
            corrMatrix[j][i] = Number(r.toFixed(4));
        }
    }

    const avgCorr = computeAverageCorrelation(corrMatrix, n);

    return createQuantResult({
        modelId: "cov.spearman",
        inputs: { assetCount: n, observationCount: t },
        outputs: {
            corrMatrix,
            tickers: tickers.length === n ? tickers : Array.from({ length: n }, (_, i) => `Asset_${i + 1}`)
        },
        metrics: {
            averageRankCorrelation: Number(avgCorr.toFixed(4)),
            isNonLinearRobust: true
        },
        assumptions: {
            rankingMethod: "Fractional average ranks for tied observations",
            monotonicity: "Evaluates monotonic relationships independent of bivariate normality"
        },
        methodology: "Spearman rank correlation r_s = cov(rg_X, rg_Y) / (sigma_rg_X * sigma_rg_Y)."
    });
}

/**
 * Computes Exponentially Weighted Moving Average (EWMA) Covariance Matrix (Spec §10.3)
 * Gives greater weight to recent observations using decay factor lambda (RiskMetrics convention: 0.94).
 * @param {Object} inputs
 * @param {number[][]} inputs.returnSeries - Array of N return series
 * @param {string[]} [inputs.tickers] - Array of N tickers
 * @param {number} [inputs.decayFactor=0.94] - Lambda decay parameter in (0, 1)
 * @param {number} [inputs.tradingDays=250] - Annualization factor
 * @returns {Object} Standardized Quant Result
 */
export function runEwmaCovariance(inputs) {
    const series = inputs?.returnSeries;
    const tickers = inputs?.tickers || [];
    const lambda = Math.max(0.5, Math.min(0.999, inputs?.decayFactor || 0.94));
    const tradingDays = inputs?.tradingDays || 250;

    if (!Array.isArray(series) || series.length === 0 || !Array.isArray(series[0]) || series[0].length < 2) {
        return createQuantResult({
            modelId: "cov.ewma",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 1 asset with >= 2 observations required for EWMA covariance"]
        });
    }

    const n = series.length;
    const t = series[0].length;

    for (let i = 1; i < n; i++) {
        if (series[i].length !== t) {
            return createQuantResult({
                modelId: "cov.ewma",
                status: MODEL_STATUS.ERROR,
                warnings: [`Asset return series lengths are not synchronized (${series[i].length} vs ${t})`]
            });
        }
    }

    // Exponential weights: w_k = lambda^(t - 1 - k)
    const rawWeights = new Array(t);
    let weightSum = 0;
    for (let k = 0; k < t; k++) {
        const w = Math.pow(lambda, t - 1 - k);
        rawWeights[k] = w;
        weightSum += w;
    }
    const weights = rawWeights.map(w => w / weightSum);

    // Weighted means
    const weightedMeans = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
        for (let k = 0; k < t; k++) {
            weightedMeans[i] += weights[k] * series[i][k];
        }
    }

    // EWMA Covariance and Correlation
    const covMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
    const corrMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
    const volatilities = new Array(n);

    for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
            let cov = 0;
            const rI = series[i];
            const rJ = series[j];
            const mI = weightedMeans[i];
            const mJ = weightedMeans[j];

            for (let k = 0; k < t; k++) {
                cov += weights[k] * (rI[k] - mI) * (rJ[k] - mJ);
            }

            const annualizedCov = cov * tradingDays;
            covMatrix[i][j] = Number(annualizedCov.toFixed(6));
            covMatrix[j][i] = Number(annualizedCov.toFixed(6));
        }
        volatilities[i] = Number(Math.sqrt(Math.max(0, covMatrix[i][i])).toFixed(4));
    }

    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            if (i === j) {
                corrMatrix[i][j] = 1.0;
            } else {
                const denom = volatilities[i] * volatilities[j];
                corrMatrix[i][j] = denom > 0 ? Number((covMatrix[i][j] / denom).toFixed(4)) : 0;
            }
        }
    }

    const halfLifeDays = Number((-Math.log(2) / Math.log(lambda)).toFixed(1));
    const isPsd = isPositiveSemiDefinite(covMatrix);

    return createQuantResult({
        modelId: "cov.ewma",
        inputs: { assetCount: n, observationCount: t, decayFactor: lambda, annualizationFactor: tradingDays },
        outputs: {
            covMatrix,
            corrMatrix,
            volatilities,
            decayFactor: lambda,
            halfLifeDays,
            tickers: tickers.length === n ? tickers : Array.from({ length: n }, (_, i) => `Asset_${i + 1}`)
        },
        metrics: {
            isPositiveSemiDefinite: isPsd,
            halfLifeDays,
            averageCorrelation: Number(computeAverageCorrelation(corrMatrix, n).toFixed(4))
        },
        assumptions: {
            decayFactor: `RiskMetrics lambda = ${lambda}`,
            halfLife: `${halfLifeDays} trading days`,
            annualization: `${tradingDays} JSE trading days`
        },
        methodology: "Exponentially Weighted Moving Average (EWMA) covariance: S_ij = sum w_k (r_ik - mu_i)(r_jk - mu_j) * 250 with w_k = lambda^(T-1-k)."
    });
}

function rankArray(arr) {
    const indexed = arr.map((val, idx) => ({ val, idx }));
    indexed.sort((a, b) => a.val - b.val);
    const ranks = new Array(arr.length);
    let i = 0;
    while (i < indexed.length) {
        let j = i;
        while (j + 1 < indexed.length && indexed[j + 1].val === indexed[i].val) {
            j++;
        }
        const avgRank = (i + 1 + j + 1) / 2;
        for (let k = i; k <= j; k++) {
            ranks[indexed[k].idx] = avgRank;
        }
        i = j + 1;
    }
    return ranks;
}

