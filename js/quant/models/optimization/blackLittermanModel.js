/**
 * js/quant/models/optimization/blackLittermanModel.js
 * JSE ETF Intelligence Platform — Institutional Black-Litterman Portfolio Solver (Spec §30, §75)
 *
 * Implements pure deterministic Black-Litterman model:
 * - CAPM Equilibrium Prior: Pi = lambda * Sigma * w_mkt
 * - Pick Matrix (P) and View Vector (Q)
 * - He & Litterman View Uncertainty Matrix: Omega = diag(P * (tau * Sigma) * P^T) / confidence
 * - Posterior Expected Returns: E[R] = [(tau*Sigma)^-1 + P^T * Omega^-1 * P]^-1 * [(tau*Sigma)^-1 * Pi + P^T * Omega^-1 * Q]
 * - Posterior Covariance: Sigma_BL = Sigma + [(tau*Sigma)^-1 + P^T * Omega^-1 * P]^-1
 * - Optimal Posterior Weights with constraint engine & active tilts
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";
import {
    matrixVectorMultiply,
    matrixMultiply,
    transpose,
    invertMatrix,
    dotProduct,
    calculatePortfolioVolatility
} from "../../core/matrix.js";
import { applyConstraints } from "./optimizers.js";

/**
 * Solves the Black-Litterman portfolio optimization model
 * @param {Object} inputs
 * @param {number[][]} inputs.covMatrix - Annualized covariance matrix (N x N)
 * @param {number[]} inputs.marketWeights - Benchmark / Market cap weights (length N)
 * @param {string[]} [inputs.tickers] - Asset tickers (length N)
 * @param {number} [inputs.riskAversion=2.5] - Market risk aversion parameter lambda
 * @param {number} [inputs.tau=0.05] - Uncertainty scaling parameter tau
 * @param {Array<Object>} [inputs.views=[]] - Subjective investor views
 * @param {Object} [inputs.constraints={}] - Portfolio weight constraints
 * @returns {Object} Standardized Quant Result
 */
export function runBlackLitterman(inputs) {
    const {
        covMatrix,
        marketWeights,
        tickers = [],
        riskAversion = 2.5,
        tau = 0.05,
        views = [],
        constraints = {}
    } = inputs || {};

    if (!Array.isArray(covMatrix) || covMatrix.length === 0 || !Array.isArray(marketWeights)) {
        return createQuantResult({
            modelId: "opt.black_litterman",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Covariance matrix and market weights are required to solve Black-Litterman."]
        });
    }

    const n = covMatrix.length;
    if (marketWeights.length !== n) {
        return createQuantResult({
            modelId: "opt.black_litterman",
            status: MODEL_STATUS.ERROR,
            warnings: [`Market weights length (${marketWeights.length}) does not match covariance dimensions (${n}).`]
        });
    }

    // Normalize market weights to sum to 1.0
    const mktSum = marketWeights.reduce((a, b) => a + Math.max(0, b), 0);
    const w_mkt = mktSum > 0 ? marketWeights.map(w => Math.max(0, w) / mktSum) : new Array(n).fill(1 / n);

    const assetNames = tickers.length === n ? tickers : Array.from({ length: n }, (_, i) => `Asset_${i + 1}`);

    try {
        // 1. CAPM Implied Equilibrium Prior Returns: Pi = lambda * Sigma * w_mkt
        const sigmaW = matrixVectorMultiply(covMatrix, w_mkt);
        const Pi = sigmaW.map(v => v * riskAversion);

        // Filter and construct views
        const validViews = [];
        views.forEach(v => {
            if (Array.isArray(v.pick) && v.pick.length === n && typeof v.expectedReturn === "number") {
                validViews.push({
                    pick: v.pick,
                    expectedReturn: v.expectedReturn,
                    confidence: Math.max(0.05, Math.min(1.0, v.confidence || 0.75))
                });
            } else if (v.assetA && typeof v.expectedReturn === "number") {
                // Ticker-based view
                const idxA = assetNames.indexOf(v.assetA);
                if (idxA >= 0) {
                    const pickVec = new Array(n).fill(0);
                    pickVec[idxA] = 1.0;
                    if (v.assetB) {
                        const idxB = assetNames.indexOf(v.assetB);
                        if (idxB >= 0) pickVec[idxB] = -1.0;
                    }
                    validViews.push({
                        pick: pickVec,
                        expectedReturn: v.expectedReturn,
                        confidence: Math.max(0.05, Math.min(1.0, v.confidence || 0.75))
                    });
                }
            }
        });

        const k = validViews.length;

        // If no views, posterior equals prior equilibrium
        if (k === 0) {
            const priorVol = calculatePortfolioVolatility(w_mkt, covMatrix);
            const priorReturn = dotProduct(w_mkt, Pi);

            return createQuantResult({
                modelId: "opt.black_litterman",
                inputs: { assetCount: n, riskAversion, tau, activeViewsCount: 0 },
                outputs: {
                    posteriorReturns: Pi,
                    posteriorWeights: w_mkt,
                    priorReturns: Pi,
                    marketWeights: w_mkt,
                    activeTilts: new Array(n).fill(0),
                    portfolioReturn: priorReturn,
                    portfolioVolatility: priorVol
                },
                metrics: {
                    expectedReturnPercent: priorReturn * 100,
                    volatilityPercent: priorVol * 100,
                    sharpeRatio: priorVol > 0 ? (priorReturn - 0.075) / priorVol : 0,
                    activeRisk: 0.0
                },
                assumptions: {
                    equilibriumModel: "CAPM reverse optimization (Pi = lambda * Sigma * w_mkt)",
                    riskAversion,
                    activeViews: "None provided — equilibrium market portfolio returned"
                },
                methodology: "Standard Black-Litterman model with zero subjective views collapses to CAPM equilibrium."
            });
        }

        // 2. Compute tau * Sigma and (tau * Sigma)^-1
        const tauSigma = covMatrix.map(row => row.map(val => val * tau));
        const invTauSigma = invertMatrix(tauSigma);

        // 3. Compute Omega (Diagonal uncertainty matrix) and P^T * Omega^-1 * P
        // Omega_ii = (P_i * (tau * Sigma) * P_i^T) / confidence_i
        const P = validViews.map(v => v.pick);
        const Q = validViews.map(v => v.expectedReturn);

        // Pt_invOmega_P = sum_k (1 / Omega_kk) * (P_k * P_k^T)
        const Pt_invOmega_P = Array.from({ length: n }, () => new Array(n).fill(0));
        const Pt_invOmega_Q = new Array(n).fill(0);

        for (let i = 0; i < k; i++) {
            const pk = P[i];
            const tauSigma_pk = matrixVectorMultiply(tauSigma, pk);
            const viewVariance = dotProduct(pk, tauSigma_pk);
            const omega_ii = Math.max(1e-8, viewVariance / validViews[i].confidence);
            const invOmega_ii = 1.0 / omega_ii;

            // Accumulate Pt * invOmega * P
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    Pt_invOmega_P[r][c] += pk[r] * invOmega_ii * pk[c];
                }
                Pt_invOmega_Q[r] += pk[r] * invOmega_ii * Q[i];
            }
        }

        // 4. M = [(tau * Sigma)^-1 + P^T * Omega^-1 * P]
        const M = Array.from({ length: n }, () => new Array(n).fill(0));
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                M[r][c] = invTauSigma[r][c] + Pt_invOmega_P[r][c];
            }
        }

        const invM = invertMatrix(M);

        // 5. Posterior Returns: E[R] = invM * [invTauSigma * Pi + Pt_invOmega_Q]
        const invTauSigma_Pi = matrixVectorMultiply(invTauSigma, Pi);
        const rhs = invTauSigma_Pi.map((val, idx) => val + Pt_invOmega_Q[idx]);
        const posteriorReturns = matrixVectorMultiply(invM, rhs);

        // 6. Posterior Covariance: Sigma_BL = Sigma + invM
        const posteriorCov = Array.from({ length: n }, () => new Array(n).fill(0));
        for (let r = 0; r < n; r++) {
            for (let c = 0; c < n; c++) {
                posteriorCov[r][c] = covMatrix[r][c] + invM[r][c];
            }
        }

        // 7. Optimal Posterior Weights: w_BL = (1 / lambda) * Sigma_BL^-1 * E[R]
        const invSigmaBL = invertMatrix(posteriorCov);
        const unconstrainedW = matrixVectorMultiply(invSigmaBL, posteriorReturns).map(w => w / riskAversion);

        // Apply institutional portfolio constraints (long-only, Reg 28)
        const constrained = applyConstraints(unconstrainedW, constraints);
        const posteriorWeights = constrained.weights;

        // Active tilts relative to benchmark equilibrium
        const activeTilts = posteriorWeights.map((w, idx) => Number((w - w_mkt[idx]).toFixed(4)));

        const portVol = calculatePortfolioVolatility(posteriorWeights, covMatrix);
        const portReturn = dotProduct(posteriorWeights, posteriorReturns);

        return createQuantResult({
            modelId: "opt.black_litterman",
            inputs: {
                assetCount: n,
                riskAversion,
                tau,
                activeViewsCount: k,
                tickers: assetNames
            },
            outputs: {
                posteriorReturns: posteriorReturns.map(r => Number(r.toFixed(4))),
                posteriorWeights: posteriorWeights.map(w => Number(w.toFixed(4))),
                priorReturns: Pi.map(r => Number(r.toFixed(4))),
                marketWeights: w_mkt.map(w => Number(w.toFixed(4))),
                activeTilts,
                portfolioReturn: Number(portReturn.toFixed(4)),
                portfolioVolatility: Number(portVol.toFixed(4)),
                reg28Violations: constrained.reg28Violations
            },
            metrics: {
                expectedReturnPercent: Number((portReturn * 100).toFixed(2)),
                volatilityPercent: Number((portVol * 100).toFixed(2)),
                sharpeRatio: portVol > 0 ? Number(((portReturn - 0.075) / portVol).toFixed(2)) : 0,
                maxActiveTiltPercent: Number((Math.max(...activeTilts.map(Math.abs)) * 100).toFixed(2)),
                reg28Compliant: constrained.reg28Violations.length === 0
            },
            assumptions: {
                riskAversion,
                tau,
                viewUncertainty: "He & Litterman proportional formulation Omega = diag(P * tauSigma * P^T) / confidence",
                statutoryCeilings: constraints.reg28 ? "SA Regulation 28 active" : "None"
            },
            methodology: "Bayesian integration of CAPM equilibrium returns with subjective investor views via matrix updating."
        });
    } catch (err) {
        return createQuantResult({
            modelId: "opt.black_litterman",
            status: MODEL_STATUS.ERROR,
            warnings: [`Black-Litterman optimization failed: ${err.message}`]
        });
    }
}
