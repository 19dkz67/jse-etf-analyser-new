/**
 * js/quant/models/portfolio/riskContribution.js
 * JSE ETF Intelligence Platform — Portfolio Risk Decomposition & Waterfall (Spec §11)
 *
 * Implements Euler's homogeneous portfolio risk decomposition:
 * - Marginal Contribution to Risk (MCR)
 * - Component Contribution to Risk (CTR)
 * - Percentage Risk Contribution (% CTR)
 * - Risk Waterfall Table (ETF, Weight, Volatility, MCR, CTR, % Risk)
 * - Mathematical Identity Check: Sum(CTR_i) == sigma_p
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";
import { matrixVectorMultiply, calculatePortfolioVolatility } from "../../core/matrix.js";

/**
 * Calculates Portfolio Risk Decomposition & Component Risk Contributions
 * @param {Object} inputs
 * @param {number[]} inputs.weights - Normalized asset weights (length N)
 * @param {number[][]} inputs.covMatrix - Annualized Covariance Matrix (N x N)
 * @param {string[]} [inputs.tickers] - Ticker names (length N)
 * @returns {Object} Standardized Quant Result
 */
export function runRiskContribution(inputs) {
    const { weights, covMatrix, tickers = [] } = inputs || {};

    if (!Array.isArray(weights) || !Array.isArray(covMatrix) || weights.length === 0) {
        return createQuantResult({
            modelId: "port.risk_contrib",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Weights array and Covariance Matrix are required"]
        });
    }

    const n = weights.length;
    if (covMatrix.length !== n || covMatrix[0]?.length !== n) {
        return createQuantResult({
            modelId: "port.risk_contrib",
            status: MODEL_STATUS.ERROR,
            warnings: [`Covariance matrix dimensions (${covMatrix.length}x${covMatrix[0]?.length}) do not match weights length (${n})`]
        });
    }

    // Portfolio Volatility: sigma_p = sqrt(w^T * Sigma * w)
    const portfolioVolatility = calculatePortfolioVolatility(weights, covMatrix);
    if (portfolioVolatility <= 0) {
        return createQuantResult({
            modelId: "port.risk_contrib",
            status: MODEL_STATUS.ERROR,
            warnings: ["Calculated portfolio volatility is zero or negative"]
        });
    }

    // Sigma * w vector
    const sigmaW = matrixVectorMultiply(covMatrix, weights);

    // Marginal Contribution to Risk: MCR_i = (Sigma * w)_i / sigma_p
    const mcr = sigmaW.map(val => val / portfolioVolatility);

    // Component Contribution to Risk: CTR_i = w_i * MCR_i
    const ctr = weights.map((w, i) => w * mcr[i]);

    // Percentage Contribution to Risk: % CTR_i = CTR_i / sigma_p
    const pctCtr = ctr.map(val => val / portfolioVolatility);

    // Euler identity check: sum(CTR_i) == portfolioVolatility
    const sumCtr = ctr.reduce((acc, v) => acc + v, 0);
    const eulerDiscrepancy = Math.abs(sumCtr - portfolioVolatility);

    // Build Risk Waterfall table
    const waterfall = [];
    for (let i = 0; i < n; i++) {
        const ticker = tickers[i] || `Asset_${i + 1}`;
        const assetVol = Math.sqrt(Math.max(0, covMatrix[i][i]));
        waterfall.push({
            ticker,
            weight: weights[i],
            weightPercent: weights[i] * 100,
            individualVolatility: assetVol,
            individualVolatilityPercent: assetVol * 100,
            marginalRisk: mcr[i],
            componentRisk: ctr[i],
            percentageRiskContribution: pctCtr[i] * 100,
            isRiskDominant: pctCtr[i] > weights[i] * 1.3 // Flag if asset contributes 30% more risk than capital
        });
    }

    return createQuantResult({
        modelId: "port.risk_contrib",
        inputs: { assetCount: n },
        outputs: {
            portfolioVolatility,
            marginalRisk: mcr,
            componentRisk: ctr,
            percentageRisk: pctCtr,
            waterfall,
            eulerDiscrepancy
        },
        metrics: {
            portfolioVolatilityPercent: portfolioVolatility * 100,
            sumComponentRisk: sumCtr,
            eulerIdentityVerified: eulerDiscrepancy < 1e-6
        },
        assumptions: {
            eulerDecomposition: "sigma_p is linearly homogeneous of degree 1 in weights w",
            annualization: "Based on input annualized covariance matrix"
        },
        methodology: "MCR_i = (Sigma * w)_i / sigma_p. CTR_i = w_i * MCR_i. By Euler's theorem, sum(CTR_i) strictly equals total portfolio volatility sigma_p."
    });
}
