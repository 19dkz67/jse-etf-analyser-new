/**
 * js/quant/models/simulation/sequenceRiskModel.js
 * JSE ETF Intelligence Platform — Sequence-of-Returns Risk & Decumulation Engine (Spec §34, §35)
 *
 * Models retirement decumulation portfolios subject to periodic withdrawals:
 * - Compares early-drawdown adverse sequences vs favorable sequences
 * - Evaluates withdrawal rate sustainability (e.g. 4%, 5%, 6%)
 * - Calculates empirical probability of capital depletion before year 20/25/30
 * - Assesses inflation-adjusted purchasing power drag
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Executes sequence-of-returns risk analysis and decumulation simulation
 * @param {Object} inputs
 * @param {number} [inputs.initialCapital=2000000] - Retirement starting capital in ZAR
 * @param {number} [inputs.annualWithdrawalRate=0.05] - Initial withdrawal rate (e.g. 0.05 for 5%)
 * @param {number} [inputs.inflationRate=0.045] - Annual inflation rate (SARB target midpoint 4.5%)
 * @param {number} [inputs.horizonYears=25] - Decumulation horizon in years
 * @param {number} [inputs.annualReturn=0.095] - Expected portfolio nominal gross return
 * @param {number} [inputs.annualVolatility=0.14] - Annualized return volatility
 * @param {number} [inputs.numTrials=1000] - Number of simulation trials
 * @returns {Object} QuantResultStandard
 */
export function runSequenceRisk(inputs) {
    const {
        initialCapital = 2000000,
        annualWithdrawalRate = 0.05,
        inflationRate = 0.045,
        horizonYears = 25,
        annualReturn = 0.095,
        annualVolatility = 0.14,
        numTrials = 1000
    } = inputs || {};

    if (initialCapital <= 0 || horizonYears <= 0) {
        return createQuantResult({
            modelId: "sim.sequence_risk",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Initial capital and horizon years must be strictly positive."]
        });
    }

    const months = Math.round(horizonYears * 12);
    const monthlyDrift = (annualReturn - 0.5 * Math.pow(annualVolatility, 2)) / 12;
    const monthlyVol = annualVolatility / Math.sqrt(12);
    const monthlyInflation = Math.pow(1 + inflationRate, 1 / 12) - 1;

    let initialMonthlyWithdrawal = (initialCapital * annualWithdrawalRate) / 12;

    // Pseudorandom deterministic seeded RNG for exact reproducibility (Spec §71, §98)
    let seed = 987654321;
    function deterministicRng() {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return (seed / 4294967296) || 1e-7;
    }

    function standardNormal() {
        const u1 = deterministicRng();
        const u2 = deterministicRng();
        return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    }

    let depletedCount = 0;
    const terminalWealths = new Float64Array(numTrials);
    const longevityYears = new Float64Array(numTrials);

    let depletedAtYear15 = 0;
    let depletedAtYear20 = 0;
    let depletedAtYear25 = 0;

    for (let sim = 0; sim < numTrials; sim++) {
        let wealth = initialCapital;
        let currentWithdrawal = initialMonthlyWithdrawal;
        let depletedMonth = -1;

        for (let m = 0; m < months; m++) {
            // Adjust withdrawal for inflation
            if (m > 0) currentWithdrawal *= (1 + monthlyInflation);

            // Deduct periodic withdrawal at beginning of month
            wealth -= currentWithdrawal;
            if (wealth <= 0) {
                depletedMonth = m;
                wealth = 0;
                break;
            }

            // Market return over the month
            const z = standardNormal();
            const monthlyReturn = Math.exp(monthlyDrift + monthlyVol * z) - 1;
            wealth *= (1 + monthlyReturn);
        }

        if (wealth <= 0) {
            depletedCount++;
            const depYear = (depletedMonth + 1) / 12;
            longevityYears[sim] = depYear;
            if (depYear <= 15) depletedAtYear15++;
            if (depYear <= 20) depletedAtYear20++;
            if (depYear <= 25) depletedAtYear25++;
        } else {
            longevityYears[sim] = horizonYears;
        }
        terminalWealths[sim] = wealth;
    }

    terminalWealths.sort();
    longevityYears.sort();

    const p10Wealth = terminalWealths[Math.floor(numTrials * 0.10)];
    const p50Wealth = terminalWealths[Math.floor(numTrials * 0.50)]; // Median
    const p90Wealth = terminalWealths[Math.floor(numTrials * 0.90)];

    const depletionProb = depletedCount / numTrials;
    const medianLongevity = longevityYears[Math.floor(numTrials * 0.50)];

    // Analytical Sequence Divergence Test:
    // Compare adverse early shock vs delayed shock with identical overall CAGR
    let wealthAdverse = initialCapital;
    let wealthFavorable = initialCapital;
    const shockSeriesAdverse = [-0.20, -0.15, 0.05, 0.12, 0.15, 0.14, 0.12, 0.11, 0.10, 0.09];
    const shockSeriesFavorable = [...shockSeriesAdverse].reverse();

    let withdrawal = initialCapital * annualWithdrawalRate;
    for (let y = 0; y < shockSeriesAdverse.length; y++) {
        // Adverse (early crash)
        wealthAdverse -= withdrawal;
        wealthAdverse = Math.max(0, wealthAdverse * (1 + shockSeriesAdverse[y]));

        // Favorable (late crash)
        wealthFavorable -= withdrawal;
        wealthFavorable = Math.max(0, wealthFavorable * (1 + shockSeriesFavorable[y]));

        withdrawal *= (1 + inflationRate);
    }
    const sequenceDivergenceRatio = wealthFavorable > 0 ? (wealthAdverse / wealthFavorable) : 0;

    return createQuantResult({
        modelId: "sim.sequence_risk",
        modelVersion: "1.0.0",
        status: MODEL_STATUS.SUCCESS,
        inputs: {
            initialCapital,
            annualWithdrawalRate,
            inflationRate,
            horizonYears,
            annualReturn,
            annualVolatility,
            numTrials
        },
        outputs: {
            depletionProbability: depletionProb,
            survivalProbability: 1 - depletionProb,
            medianTerminalWealth: p50Wealth,
            percentile10Wealth: p10Wealth,
            percentile90Wealth: p90Wealth,
            medianLongevityYears: medianLongevity,
            depletionRiskByMilestone: {
                year15Probability: depletedAtYear15 / numTrials,
                year20Probability: depletedAtYear20 / numTrials,
                year25Probability: depletedAtYear25 / numTrials
            },
            sequenceDivergence: {
                adverseEarlyCrashWealth: wealthAdverse,
                favorableLateCrashWealth: wealthFavorable,
                divergenceRatio: sequenceDivergenceRatio
            }
        },
        metrics: {
            sustainabilityRating: depletionProb <= 0.10 ? "HIGHLY_SUSTAINABLE" : depletionProb <= 0.25 ? "MODERATE_RISK" : "ELEVATED_DEPLETION_RISK",
            recommendedMaxWithdrawalRate: (annualReturn - inflationRate) * 0.75, // Safe rule of thumb in SA
            sequenceVulnerabilityScore: Math.round((1 - sequenceDivergenceRatio) * 100)
        },
        assumptions: {
            decumulationModel: "Constant inflation-adjusted monthly withdrawals",
            annualInflation: inflationRate,
            reinvestment: "Deterministic monthly Geometric Brownian Motion"
        },
        warnings: [
            "DECUMULATION RISK (§34): Portfolios experiencing market drawdowns early in retirement deplete significantly faster even if long-term average returns meet expectations.",
            "Results are sensitive to inflation shocks and healthcare / discretionary spending spikes."
        ],
        methodology: "Parametric Monte Carlo decumulation simulation modeling inflation-escalating monthly withdrawals against stochastic returns with sequence-of-returns divergence diagnostics."
    });
}
