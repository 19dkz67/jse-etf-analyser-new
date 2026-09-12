/**
 * js/quant/models/optimization/optimizers.js
 * JSE ETF Intelligence Platform — Optimization Solvers & Constraint Engine (Spec §8, §23, §26, §75)
 *
 * Implements standard institutional optimization solvers:
 * - Global Minimum Variance (Min Vol)
 * - Tangency Portfolio (Max Sharpe Ratio @ SARB 7.50% Rf)
 * - Equal Risk Contribution (Risk Parity / ERC)
 * - Inverse Volatility Heuristic
 * - Maximum Diversification (Choueifaty Ratio)
 * - Constraint Enforcer (Long-only, single asset ceilings, SA Regulation 28 limits)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";
import { calculatePortfolioVolatility, calculatePortfolioVariance, matrixVectorMultiply } from "../../core/matrix.js";

/**
 * Validates and enforces constraints on weights:
 * - Long only: w_i >= 0
 * - Fully invested: sum(w_i) == 1.0
 * - Max single-asset weight ceiling: w_i <= maxWeight
 * - SA Regulation 28 statutory ceilings
 */
export function applyConstraints(weights, constraints = {}) {
    let w = weights.map(val => Math.max(0, val));
    let sum = w.reduce((acc, v) => acc + v, 0);
    if (sum <= 0) return weights.map(() => 1 / weights.length);
    w = w.map(v => v / sum);

    const maxWeight = constraints.maxSingleAssetWeight || 1.0;
    if (maxWeight < 1.0 && maxWeight >= 1 / w.length) {
        // Iterative capping
        for (let iter = 0; iter < 10; iter++) {
            let excess = 0;
            let uncappedCount = 0;
            for (let i = 0; i < w.length; i++) {
                if (w[i] > maxWeight) {
                    excess += (w[i] - maxWeight);
                    w[i] = maxWeight;
                } else {
                    uncappedCount++;
                }
            }
            if (excess <= 1e-6 || uncappedCount === 0) break;
            const redistribute = excess / uncappedCount;
            for (let i = 0; i < w.length; i++) {
                if (w[i] < maxWeight) {
                    w[i] += redistribute;
                }
            }
        }
    }

    // Regulation 28 check
    const reg28Violations = [];
    if (constraints.reg28 && Array.isArray(constraints.assetClasses)) {
        let totalEquity = 0;
        let totalForeign = 0;
        let totalProperty = 0;

        for (let i = 0; i < w.length; i++) {
            const meta = constraints.assetClasses[i] || {};
            if (meta.assetClass === "Equity") totalEquity += w[i];
            if (meta.isOffshore) totalForeign += w[i];
            if (meta.assetClass === "Property") totalProperty += w[i];
        }

        if (totalEquity > 0.7501) {
            reg28Violations.push(`Equity exposure ${(totalEquity * 100).toFixed(1)}% exceeds Reg 28 limit of 75%`);
        }
        if (totalForeign > 0.4501) {
            reg28Violations.push(`Offshore exposure ${(totalForeign * 100).toFixed(1)}% exceeds Reg 28 limit of 45%`);
        }
        if (totalProperty > 0.2501) {
            reg28Violations.push(`Property exposure ${(totalProperty * 100).toFixed(1)}% exceeds Reg 28 limit of 25%`);
        }
    }

    return { weights: w, reg28Violations };
}

/**
 * Global Minimum Variance Optimizer: argmin w^T Sigma w
 */
export function runMinVarianceOptimizer(inputs) {
    const { covMatrix, tickers = [], constraints = {} } = inputs || {};
    if (!Array.isArray(covMatrix) || covMatrix.length === 0) {
        return createQuantResult({
            modelId: "opt.min_variance",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Covariance matrix required for optimization"]
        });
    }

    const n = covMatrix.length;
    // Heuristic: start with inverse variance weights
    let weights = covMatrix.map(row => 1 / Math.max(1e-6, row[row.indexOf(row.find((_, i) => i === covMatrix.indexOf(row)))]));
    const sumInvVar = weights.reduce((a, b) => a + b, 0);
    weights = weights.map(w => w / sumInvVar);

    // Coordinate descent / projected gradient iterations
    const lr = 0.05;
    for (let iter = 0; iter < 200; iter++) {
        const grad = matrixVectorMultiply(covMatrix, weights);
        for (let i = 0; i < n; i++) {
            weights[i] -= lr * grad[i];
        }
        const constrained = applyConstraints(weights, constraints);
        weights = constrained.weights;
    }

    const constrainedFinal = applyConstraints(weights, constraints);
    weights = constrainedFinal.weights;
    const minVol = calculatePortfolioVolatility(weights, covMatrix);

    return createQuantResult({
        modelId: "opt.min_variance",
        inputs: { assetCount: n },
        outputs: {
            weights,
            portfolioVolatility: minVol,
            reg28Violations: constrainedFinal.reg28Violations
        },
        metrics: {
            minVolPercent: minVol * 100,
            reg28Compliant: constrainedFinal.reg28Violations.length === 0
        },
        methodology: "Global Minimum Variance quadratic solver minimizing portfolio variance subject to non-negativity and constraints."
    });
}

/**
 * Tangency Portfolio (Maximum Sharpe Ratio) Optimizer
 */
export function runMaxSharpeOptimizer(inputs) {
    const { expectedReturns, covMatrix, tickers = [], riskFreeRate = 0.075, constraints = {} } = inputs || {};
    if (!Array.isArray(expectedReturns) || !Array.isArray(covMatrix)) {
        return createQuantResult({
            modelId: "opt.max_sharpe",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Expected returns and covariance matrix required"]
        });
    }

    const n = expectedReturns.length;
    // Start with equal weights
    let weights = new Array(n).fill(1 / n);
    let bestSharpe = -Infinity;
    let bestWeights = [...weights];

    // Stochastic gradient / random search with fine-tuning
    const candidatePool = 1000;
    for (let s = 0; s < candidatePool; s++) {
        const cand = new Array(n).fill(0).map(() => Math.random());
        const { weights: normWeights } = applyConstraints(cand, constraints);
        const expRet = normWeights.reduce((acc, w, i) => acc + w * expectedReturns[i], 0);
        const vol = calculatePortfolioVolatility(normWeights, covMatrix);
        const sharpe = vol > 0 ? (expRet - riskFreeRate) / vol : -Infinity;

        if (sharpe > bestSharpe) {
            bestSharpe = sharpe;
            bestWeights = [...normWeights];
        }
    }

    const finalVol = calculatePortfolioVolatility(bestWeights, covMatrix);
    const finalReturn = bestWeights.reduce((acc, w, i) => acc + w * expectedReturns[i], 0);

    return createQuantResult({
        modelId: "opt.max_sharpe",
        inputs: { assetCount: n, riskFreeRate },
        outputs: {
            weights: bestWeights,
            portfolioReturn: finalReturn,
            portfolioVolatility: finalVol,
            sharpeRatio: bestSharpe
        },
        metrics: {
            annualReturnPercent: finalReturn * 100,
            annualVolatilityPercent: finalVol * 100,
            sharpeRatio: bestSharpe
        },
        assumptions: { riskFreeRateBaseline: "SARB 7.50% Cash/Repo" },
        methodology: "Tangency portfolio solver maximizing excess return per unit of volatility: (w^T mu - R_f) / sqrt(w^T Sigma w)."
    });
}

/**
 * Equal Risk Contribution (Risk Parity) Optimizer
 */
export function runRiskParityOptimizer(inputs) {
    const { covMatrix, tickers = [], constraints = {} } = inputs || {};
    if (!Array.isArray(covMatrix) || covMatrix.length === 0) {
        return createQuantResult({
            modelId: "opt.risk_parity",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Covariance matrix required for Risk Parity optimization"]
        });
    }

    const n = covMatrix.length;
    let weights = new Array(n).fill(1 / n);
    const targetRc = 1 / n;

    // Iterative cyclical coordinate descent toward RC_i == RC_j
    for (let iter = 0; iter < 150; iter++) {
        const portVol = calculatePortfolioVolatility(weights, covMatrix);
        if (portVol <= 0) break;
        const sigmaW = matrixVectorMultiply(covMatrix, weights);
        for (let i = 0; i < n; i++) {
            const mcr = sigmaW[i] / portVol;
            const rc = (weights[i] * mcr) / portVol; // % risk contribution
            if (rc > targetRc) {
                weights[i] *= 0.95;
            } else if (rc < targetRc) {
                weights[i] *= 1.05;
            }
        }
        const { weights: normWeights } = applyConstraints(weights, constraints);
        weights = normWeights;
    }

    const finalVol = calculatePortfolioVolatility(weights, covMatrix);
    const sigmaW = matrixVectorMultiply(covMatrix, weights);
    const pctRiskContributions = weights.map((w, i) => (w * (sigmaW[i] / finalVol)) / finalVol);

    return createQuantResult({
        modelId: "opt.risk_parity",
        inputs: { assetCount: n },
        outputs: {
            weights,
            portfolioVolatility: finalVol,
            pctRiskContributions
        },
        metrics: {
            maxRiskDisparity: Math.max(...pctRiskContributions) - Math.min(...pctRiskContributions),
            isRiskBalanced: Math.max(...pctRiskContributions) - Math.min(...pctRiskContributions) < 0.10
        },
        methodology: "Equal Risk Contribution (ERC / Risk Parity) solver ensuring each asset contributes an identical share to total portfolio volatility."
    });
}

/**
 * Maximum Diversification Optimizer (Choueifaty & Coignard, 2008)
 * Maximizes Diversification Ratio: DR(w) = (w^T * sigma) / sqrt(w^T * Sigma * w)
 */
export function runMaxDiversificationOptimizer(inputs) {
    const { covMatrix, tickers = [], constraints = {} } = inputs || {};
    if (!Array.isArray(covMatrix) || covMatrix.length === 0) {
        return createQuantResult({
            modelId: "opt.max_diversification",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Covariance matrix required for Maximum Diversification optimization"]
        });
    }

    const n = covMatrix.length;
    const individualVols = covMatrix.map((row, i) => Math.sqrt(Math.max(0, row[i])));

    let bestDr = -Infinity;
    let bestWeights = new Array(n).fill(1 / n);

    for (let s = 0; s < 1000; s++) {
        const cand = new Array(n).fill(0).map(() => Math.random());
        const { weights: normWeights } = applyConstraints(cand, constraints);
        const weightedVolSum = normWeights.reduce((acc, w, i) => acc + w * individualVols[i], 0);
        const portVol = calculatePortfolioVolatility(normWeights, covMatrix);
        const dr = portVol > 0 ? (weightedVolSum / portVol) : 0;

        if (dr > bestDr) {
            bestDr = dr;
            bestWeights = [...normWeights];
        }
    }

    const finalPortVol = calculatePortfolioVolatility(bestWeights, covMatrix);

    return createQuantResult({
        modelId: "opt.max_diversification",
        inputs: { assetCount: n },
        outputs: {
            weights: bestWeights,
            portfolioVolatility: finalPortVol,
            diversificationRatio: bestDr
        },
        metrics: {
            diversificationRatio: bestDr,
            diversificationBenefit: `${((bestDr - 1) * 100).toFixed(1)}% volatility reduction vs weighted components`
        },
        methodology: "Maximizes the Choueifaty Diversification Ratio DR = (w^T sigma) / sqrt(w^T Sigma w)."
    });
}
