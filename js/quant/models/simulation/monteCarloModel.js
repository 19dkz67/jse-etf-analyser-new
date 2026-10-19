/**
 * js/quant/models/simulation/monteCarloModel.js
 * JSE ETF Intelligence Platform — Monte Carlo & Goal Probability Engine (Spec §32, §33, §34)
 *
 * Implements Geometric Brownian Motion (GBM) parametric simulation and
 * goal achievement probability distribution.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Executes a deterministic multi-trial Monte Carlo simulation
 * @param {Object} inputs
 * @param {number} [inputs.initialCapital=100000] - Starting capital (ZAR)
 * @param {number} [inputs.monthlyContribution=5000] - Monthly DCA contribution (ZAR)
 * @param {number} [inputs.years=10] - Investment horizon
 * @param {number} [inputs.annualReturn=0.11] - Expected annualized drift
 * @param {number} [inputs.annualVolatility=0.15] - Expected annualized volatility
 * @param {number} [inputs.targetGoal=2000000] - Target wealth goal (ZAR)
 * @param {number} [inputs.numSimulations=1000] - Number of trials
 * @returns {Object} QuantResultStandard
 */
export function runMonteCarlo(inputs) {
    const {
        initialCapital = 100000,
        monthlyContribution = 5000,
        years = 10,
        annualReturn = 0.11,
        annualVolatility = 0.15,
        targetGoal = 2000000,
        numSimulations = 1000
    } = inputs || {};

    const months = Math.round(years * 12);
    const monthlyDrift = (annualReturn - 0.5 * Math.pow(annualVolatility, 2)) / 12;
    const monthlyVol = annualVolatility / Math.sqrt(12);

    const terminalValues = new Float64Array(numSimulations);
    const totalDeposited = initialCapital + monthlyContribution * months;

    // Pseudorandom number generator with seed for deterministic reproducibility (Spec §71, §98)
    let seed = 123456789;
    function deterministicRng() {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return (seed / 4294967296) || 1e-7;
    }

    // Box-Muller transform for standard normal N(0, 1)
    function standardNormal() {
        const u1 = deterministicRng();
        const u2 = deterministicRng();
        return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    }

    let successGoalCount = 0;
    let capitalPreservedCount = 0;

    for (let sim = 0; sim < numSimulations; sim++) {
        let wealth = initialCapital;
        for (let m = 0; m < months; m++) {
            const z = standardNormal();
            const periodicReturn = Math.exp(monthlyDrift + monthlyVol * z) - 1;
            wealth = (wealth + monthlyContribution) * (1 + periodicReturn);
        }
        terminalValues[sim] = Math.max(0, wealth);
        if (wealth >= targetGoal) successGoalCount++;
        if (wealth >= totalDeposited) capitalPreservedCount++;
    }

    terminalValues.sort();

    const p10 = terminalValues[Math.floor(numSimulations * 0.10)];
    const p25 = terminalValues[Math.floor(numSimulations * 0.25)];
    const p50 = terminalValues[Math.floor(numSimulations * 0.50)]; // Median
    const p75 = terminalValues[Math.floor(numSimulations * 0.75)];
    const p90 = terminalValues[Math.floor(numSimulations * 0.90)];

    const probGoalSuccess = successGoalCount / numSimulations;
    const probCapitalPreservation = capitalPreservedCount / numSimulations;
    const expectedTerminalWealth = terminalValues.reduce((s, v) => s + v, 0) / numSimulations;

    return createQuantResult({
        modelId: "sim.monte_carlo",
        inputs: { initialCapital, monthlyContribution, years, annualReturn, annualVolatility, targetGoal, numSimulations },
        outputs: {
            medianOutcome: p50,
            percentile10: p10,
            percentile25: p25,
            percentile75: p75,
            percentile90: p90,
            expectedTerminalWealth,
            totalCapitalDeposited: totalDeposited,
            probabilityOfGoalSuccess: probGoalSuccess,
            probabilityOfCapitalPreservation: probCapitalPreservation,
            probabilityOfLoss: 1 - probCapitalPreservation
        },
        metrics: {
            goalFeasibility: probGoalSuccess >= 0.75 ? "HIGH_PROBABILITY" : probGoalSuccess >= 0.50 ? "MODERATE" : "STRETCH_GOAL",
            wealthMultipleMedian: totalDeposited > 0 ? (p50 / totalDeposited) : 1
        },
        methodology: "Parametric Geometric Brownian Motion (GBM) with deterministic Box-Muller normal sampling and monthly DCA contributions.",
        assumptions: { numSimulations, driftConvention: "Ito-corrected geometric drift", seed: 123456789 }
    });
}
