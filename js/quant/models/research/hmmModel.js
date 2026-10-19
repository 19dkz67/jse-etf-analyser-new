/**
 * js/quant/models/research/hmmModel.js
 * JSE ETF Intelligence Platform — 2-State Gaussian Hidden Markov Model Engine (Spec §40, §117)
 *
 * Estimates latent market regimes (Calm/Low-Volatility vs Turbulent/High-Volatility)
 * from observed daily return series using Expectation-Maximization (Baum-Welch algorithm).
 *
 * Tier: RESEARCH / EXPERIMENTAL
 * Mandatory Disclosure: Latent state probabilities are statistical inferences and not economic certainties.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Normal Gaussian probability density function with numerical flooring
 */
function gaussianPdf(x, mean, variance) {
    const v = Math.max(1e-8, variance);
    const diff = x - mean;
    return (1.0 / Math.sqrt(2 * Math.PI * v)) * Math.exp(-0.5 * (diff * diff) / v);
}

/**
 * Executes a 2-State Gaussian Hidden Markov Model estimation on return series
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Daily return series
 * @param {Object} [options={}]
 * @param {number} [options.maxIterations=30] - Maximum Baum-Welch EM iterations
 * @param {number} [options.tolerance=1e-4] - Convergence tolerance for log-likelihood
 * @param {number} [options.annualizationFactor=250] - JSE standard annualization factor
 * @returns {Object} QuantResultStandard
 */
export function runHmm(inputs, options = {}) {
    const rawReturns = inputs?.returns;
    const maxIter = options.maxIterations || 30;
    const tol = options.tolerance || 1e-4;
    const annualization = options.annualizationFactor || 250;

    if (!Array.isArray(rawReturns) || rawReturns.length < 40) {
        return createQuantResult({
            modelId: "research.hmm",
            modelVersion: "1.0.0",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            inputs: { sampleSize: rawReturns?.length || 0 },
            warnings: ["HMM Regime Detection requires a minimum of 40 historical return observations."],
            methodology: "2-State Gaussian Hidden Markov Model with Baum-Welch EM estimation."
        });
    }

    const returns = rawReturns.filter(r => typeof r === "number" && !isNaN(r) && isFinite(r));
    const T = returns.length;

    // Sample statistics
    let sum = 0;
    for (let i = 0; i < T; i++) sum += returns[i];
    const sampleMean = sum / T;

    let varSum = 0;
    for (let i = 0; i < T; i++) {
        const d = returns[i] - sampleMean;
        varSum += d * d;
    }
    const sampleVar = Math.max(1e-8, varSum / (T - 1));

    // Initialize 2 states:
    // State 0: Calm / Low Volatility (mu >= 0, variance = 0.5 * sampleVar)
    // State 1: Turbulent / High Volatility (mu <= 0, variance = 2.0 * sampleVar)
    let mu = [Math.max(0, sampleMean + 0.0002), Math.min(0, sampleMean - 0.0005)];
    let variances = [Math.max(1e-8, sampleVar * 0.5), Math.max(1e-8, sampleVar * 2.0)];

    // Transition matrix A: [ [p00, p01], [p10, p11] ]
    let A = [
        [0.96, 0.04], // Low vol is persistent
        [0.15, 0.85]  // High vol is somewhat persistent
    ];
    let pi = [0.80, 0.20];

    let prevLogLikelihood = -Infinity;
    let gamma = Array.from({ length: T }, () => [0.5, 0.5]); // Smoothed state probabilities

    // Baum-Welch EM Loop
    for (let iter = 0; iter < maxIter; iter++) {
        // --- E-STEP: Forward-Backward Algorithm with scaling ---
        const alpha = Array.from({ length: T }, () => [0, 0]);
        const scale = new Float64Array(T);

        // t = 0
        const b0_0 = gaussianPdf(returns[0], mu[0], variances[0]);
        const b1_0 = gaussianPdf(returns[0], mu[1], variances[1]);
        alpha[0][0] = pi[0] * b0_0;
        alpha[0][1] = pi[1] * b1_0;
        scale[0] = Math.max(1e-12, alpha[0][0] + alpha[0][1]);
        alpha[0][0] /= scale[0];
        alpha[0][1] /= scale[0];

        // Forward induction
        for (let t = 1; t < T; t++) {
            const b0 = gaussianPdf(returns[t], mu[0], variances[0]);
            const b1 = gaussianPdf(returns[t], mu[1], variances[1]);

            alpha[t][0] = (alpha[t - 1][0] * A[0][0] + alpha[t - 1][1] * A[1][0]) * b0;
            alpha[t][1] = (alpha[t - 1][0] * A[0][1] + alpha[t - 1][1] * A[1][1]) * b1;

            scale[t] = Math.max(1e-12, alpha[t][0] + alpha[t][1]);
            alpha[t][0] /= scale[t];
            alpha[t][1] /= scale[t];
        }

        // Compute current log-likelihood
        let currentLL = 0;
        for (let t = 0; t < T; t++) {
            currentLL += Math.log(scale[t]);
        }

        // Backward induction
        const beta = Array.from({ length: T }, () => [0, 0]);
        beta[T - 1][0] = 1.0 / scale[T - 1];
        beta[T - 1][1] = 1.0 / scale[T - 1];

        for (let t = T - 2; t >= 0; t--) {
            const b0_next = gaussianPdf(returns[t + 1], mu[0], variances[0]);
            const b1_next = gaussianPdf(returns[t + 1], mu[1], variances[1]);

            beta[t][0] = (A[0][0] * b0_next * beta[t + 1][0] + A[0][1] * b1_next * beta[t + 1][1]) / scale[t];
            beta[t][1] = (A[1][0] * b0_next * beta[t + 1][0] + A[1][1] * b1_next * beta[t + 1][1]) / scale[t];
        }

        // Smoothed state probabilities: gamma_t(k)
        for (let t = 0; t < T; t++) {
            const denom = Math.max(1e-12, alpha[t][0] * beta[t][0] + alpha[t][1] * beta[t][1]);
            gamma[t][0] = Math.max(0, Math.min(1, (alpha[t][0] * beta[t][0]) / denom));
            gamma[t][1] = 1.0 - gamma[t][0];
        }

        // Check convergence
        if (Math.abs(currentLL - prevLogLikelihood) < tol) {
            break;
        }
        prevLogLikelihood = currentLL;

        // --- M-STEP: Parameter Updates ---
        // 1. Initial state probabilities
        pi[0] = gamma[0][0];
        pi[1] = gamma[0][1];

        // 2. Transition matrix updates
        let xi00 = 0, xi01 = 0, xi10 = 0, xi11 = 0;
        let sumGamma0 = 0, sumGamma1 = 0;

        for (let t = 0; t < T - 1; t++) {
            const b0_next = gaussianPdf(returns[t + 1], mu[0], variances[0]);
            const b1_next = gaussianPdf(returns[t + 1], mu[1], variances[1]);
            const denom = Math.max(1e-12, 
                alpha[t][0] * A[0][0] * b0_next * beta[t + 1][0] +
                alpha[t][0] * A[0][1] * b1_next * beta[t + 1][1] +
                alpha[t][1] * A[1][0] * b0_next * beta[t + 1][0] +
                alpha[t][1] * A[1][1] * b1_next * beta[t + 1][1]
            );

            xi00 += (alpha[t][0] * A[0][0] * b0_next * beta[t + 1][0]) / denom;
            xi01 += (alpha[t][0] * A[0][1] * b1_next * beta[t + 1][1]) / denom;
            xi10 += (alpha[t][1] * A[1][0] * b0_next * beta[t + 1][0]) / denom;
            xi11 += (alpha[t][1] * A[1][1] * b1_next * beta[t + 1][1]) / denom;

            sumGamma0 += gamma[t][0];
            sumGamma1 += gamma[t][1];
        }

        if (sumGamma0 > 1e-6) {
            A[0][0] = Math.max(0.70, Math.min(0.99, xi00 / sumGamma0));
            A[0][1] = 1.0 - A[0][0];
        }
        if (sumGamma1 > 1e-6) {
            A[1][1] = Math.max(0.50, Math.min(0.95, xi11 / sumGamma1));
            A[1][0] = 1.0 - A[1][1];
        }

        // 3. State means and variances
        let totGamma0 = 0, totGamma1 = 0;
        let newMu0 = 0, newMu1 = 0;

        for (let t = 0; t < T; t++) {
            totGamma0 += gamma[t][0];
            totGamma1 += gamma[t][1];
            newMu0 += gamma[t][0] * returns[t];
            newMu1 += gamma[t][1] * returns[t];
        }

        if (totGamma0 > 1e-6) mu[0] = newMu0 / totGamma0;
        if (totGamma1 > 1e-6) mu[1] = newMu1 / totGamma1;

        let newVar0 = 0, newVar1 = 0;
        for (let t = 0; t < T; t++) {
            const d0 = returns[t] - mu[0];
            const d1 = returns[t] - mu[1];
            newVar0 += gamma[t][0] * d0 * d0;
            newVar1 += gamma[t][1] * d1 * d1;
        }

        if (totGamma0 > 1e-6) variances[0] = Math.max(1e-8, newVar0 / totGamma0);
        if (totGamma1 > 1e-6) variances[1] = Math.max(1e-8, newVar1 / totGamma1);

        // Ensure State 0 is the lower-volatility state
        if (variances[0] > variances[1]) {
            const tmpVar = variances[0]; variances[0] = variances[1]; variances[1] = tmpVar;
            const tmpMu = mu[0]; mu[0] = mu[1]; mu[1] = tmpMu;
            const tmpA00 = A[0][0]; A[0][0] = A[1][1]; A[1][1] = tmpA00;
            A[0][1] = 1.0 - A[0][0];
            A[1][0] = 1.0 - A[1][1];
            for (let t = 0; t < T; t++) {
                const tmpG = gamma[t][0];
                gamma[t][0] = gamma[t][1];
                gamma[t][1] = tmpG;
            }
        }
    }

    // Expected duration: E[D_k] = 1 / (1 - A_kk) in trading days
    const durationCalmDays = Math.round(1.0 / Math.max(0.01, (1.0 - A[0][0])));
    const durationCrisisDays = Math.round(1.0 / Math.max(0.01, (1.0 - A[1][1])));

    // Current state probabilities
    const currentProbCalm = gamma[T - 1][0];
    const currentProbCrisis = gamma[T - 1][1];
    const currentRegime = currentProbCalm >= 0.5 ? "CALM_LOW_VOLATILITY" : "TURBULENT_HIGH_VOLATILITY";

    // Recent probability trajectory (last 30 observations)
    const recentTrajectory = [];
    const windowStart = Math.max(0, T - 30);
    for (let t = windowStart; t < T; t++) {
        recentTrajectory.push({
            index: t,
            calmProbability: gamma[t][0],
            crisisProbability: gamma[t][1]
        });
    }

    return createQuantResult({
        modelId: "research.hmm",
        modelVersion: "1.0.0",
        status: MODEL_STATUS.SUCCESS,
        inputs: {
            observations: T,
            annualizationFactor: annualization
        },
        outputs: {
            currentRegime,
            currentProbabilities: {
                calmLowVol: currentProbCalm,
                turbulentHighVol: currentProbCrisis
            },
            transitionMatrix: {
                p_calm_to_calm: A[0][0],
                p_calm_to_crisis: A[0][1],
                p_crisis_to_calm: A[1][0],
                p_crisis_to_crisis: A[1][1]
            },
            expectedDurationTradingDays: {
                calmLowVol: durationCalmDays,
                turbulentHighVol: durationCrisisDays
            },
            regimeParameters: {
                calmState: {
                    meanDaily: mu[0],
                    meanAnnualized: mu[0] * annualization,
                    volDaily: Math.sqrt(variances[0]),
                    volAnnualized: Math.sqrt(variances[0] * annualization)
                },
                turbulentState: {
                    meanDaily: mu[1],
                    meanAnnualized: mu[1] * annualization,
                    volDaily: Math.sqrt(variances[1]),
                    volAnnualized: Math.sqrt(variances[1] * annualization)
                }
            },
            recentTrajectory
        },
        metrics: {
            regimeVolatilityRatio: Math.sqrt(variances[1]) / Math.max(1e-6, Math.sqrt(variances[0])),
            calmStatePersistence: A[0][0] >= 0.90 ? "VERY_PERSISTENT" : "MODERATE",
            crisisRiskScore: Math.round(currentProbCrisis * 100)
        },
        assumptions: {
            stateCount: 2,
            emissionDistribution: "Gaussian Normal conditional on latent state",
            markovProperty: "State transitions depend solely on the immediate previous state (first-order Markov chain)",
            tradingDaysPerYear: annualization
        },
        warnings: [
            "RESEARCH MODEL (§40, §117): Latent regimes are derived via Baum-Welch expectation maximization.",
            "Market regime shifts can occur discontinuously due to unscheduled macroeconomic or geopolitical events."
        ],
        dataQuality: {
            sampleSize: T,
            missingData: 0,
            hasZeroVariance: sampleVar < 1e-8
        },
        methodology: "2-State Gaussian Hidden Markov Model with Baum-Welch Forward-Backward algorithm, state transition probabilities, and expected regime persistence duration."
    });
}
