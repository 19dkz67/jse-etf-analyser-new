/**
 * js/quant/models/ratios/ratios.js
 * JSE ETF Intelligence Platform — Institutional Risk-Adjusted Ratios (Spec §6)
 *
 * Implements standard, non-distorted performance ratios:
 * - Sharpe Ratio
 * - Sortino Ratio
 * - Calmar Ratio
 * - Treynor Ratio
 * - Information Ratio
 * - Omega Ratio
 * - Jensen's Alpha
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Sharpe Ratio: (R_p - R_f) / sigma_p
 */
export function runSharpe(inputs) {
    const { annualReturn, annualVolatility, riskFreeRate = 0.075 } = inputs || {};
    if (annualVolatility == null || annualVolatility <= 0) {
        return createQuantResult({
            modelId: "ratio.sharpe",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Annualized volatility must be positive to compute Sharpe Ratio"]
        });
    }
    const excessReturn = annualReturn - riskFreeRate;
    const sharpe = excessReturn / annualVolatility;

    return createQuantResult({
        modelId: "ratio.sharpe",
        inputs: { annualReturn, annualVolatility, riskFreeRate },
        outputs: { sharpe, excessReturn },
        metrics: {
            rating: sharpe >= 1.0 ? "EXCELLENT" : sharpe >= 0.5 ? "GOOD" : sharpe > 0 ? "ACCEPTABLE" : "SUB-PAR"
        },
        assumptions: { riskFreeRate, convention: "Annualized excess return over annual volatility" },
        methodology: "Sharpe = (R_p - R_f) / sigma_p"
    });
}

/**
 * Sortino Ratio: (R_p - R_f) / downside_deviation
 */
export function runSortino(inputs) {
    const { annualReturn, downsideDeviation, riskFreeRate = 0.075 } = inputs || {};
    if (downsideDeviation == null || downsideDeviation <= 0) {
        return createQuantResult({
            modelId: "ratio.sortino",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Downside deviation must be positive to compute Sortino Ratio"]
        });
    }
    const excessReturn = annualReturn - riskFreeRate;
    const sortino = excessReturn / downsideDeviation;

    return createQuantResult({
        modelId: "ratio.sortino",
        inputs: { annualReturn, downsideDeviation, riskFreeRate },
        outputs: { sortino, excessReturn },
        assumptions: { riskFreeRate, downsideThreshold: "0% or target return" },
        methodology: "Sortino = (R_p - R_f) / downside_deviation"
    });
}

/**
 * Calmar Ratio: CAGR / |MDD|
 */
export function runCalmar(inputs) {
    const { cagr, maxDrawdown } = inputs || {};
    const absMdd = Math.abs(maxDrawdown || 0);
    if (absMdd <= 0) {
        return createQuantResult({
            modelId: "ratio.calmar",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Absolute max drawdown must be non-zero to compute Calmar Ratio"]
        });
    }
    const calmar = (cagr || 0) / absMdd;

    return createQuantResult({
        modelId: "ratio.calmar",
        inputs: { cagr, maxDrawdown: absMdd },
        outputs: { calmar },
        metrics: {
            rating: calmar >= 1.0 ? "RESILIENT" : calmar >= 0.5 ? "MODERATE" : "VULNERABLE"
        },
        methodology: "Calmar = CAGR / |Maximum Drawdown|"
    });
}

/**
 * Treynor Ratio: (R_p - R_f) / beta_p
 */
export function runTreynor(inputs) {
    const { annualReturn, beta, riskFreeRate = 0.075 } = inputs || {};
    if (beta == null || Math.abs(beta) < 1e-6) {
        return createQuantResult({
            modelId: "ratio.treynor",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Beta must be non-zero to compute Treynor Ratio"]
        });
    }
    const treynor = (annualReturn - riskFreeRate) / beta;

    return createQuantResult({
        modelId: "ratio.treynor",
        inputs: { annualReturn, beta, riskFreeRate },
        outputs: { treynor },
        methodology: "Treynor = (R_p - R_f) / beta"
    });
}

/**
 * Information Ratio: (R_p - R_b) / Tracking_Error
 */
export function runInformationRatio(inputs) {
    const { excessReturn, trackingError } = inputs || {};
    if (trackingError == null || trackingError <= 0) {
        return createQuantResult({
            modelId: "ratio.info_ratio",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Tracking error must be positive to compute Information Ratio"]
        });
    }
    const infoRatio = excessReturn / trackingError;

    return createQuantResult({
        modelId: "ratio.info_ratio",
        inputs: { excessReturn, trackingError },
        outputs: { informationRatio: infoRatio },
        methodology: "IR = (R_p - R_b) / Tracking Error"
    });
}

/**
 * Omega Ratio: Sum(max(0, R - threshold)) / Sum(max(0, threshold - R))
 */
export function runOmega(inputs) {
    const { returns, threshold = 0 } = inputs || {};
    if (!Array.isArray(returns) || returns.length < 5) {
        return createQuantResult({
            modelId: "ratio.omega",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["At least 5 return observations required to compute Omega Ratio"]
        });
    }

    let gains = 0;
    let losses = 0;

    for (const r of returns) {
        if (r > threshold) {
            gains += (r - threshold);
        } else {
            losses += (threshold - r);
        }
    }

    const omega = losses > 0 ? (gains / losses) : (gains > 0 ? 99 : 1.0);

    return createQuantResult({
        modelId: "ratio.omega",
        inputs: { observations: returns.length, threshold },
        outputs: { omega, gainsSum: gains, lossesSum: losses },
        metrics: {
            favorableGainsDominance: omega > 1.0
        },
        methodology: "Omega = Sum(max(0, R_t - threshold)) / Sum(max(0, threshold - R_t)). Evaluates entire probability distribution above vs below threshold."
    });
}

/**
 * Jensen's Alpha: R_p - [R_f + beta * (R_b - R_f)]
 */
export function runJensenAlpha(inputs) {
    const { portfolioReturn, benchmarkReturn, beta, riskFreeRate = 0.075 } = inputs || {};
    if (beta == null) {
        return createQuantResult({
            modelId: "ratio.jensen_alpha",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Beta is required to calculate Jensen's Alpha"]
        });
    }

    const expectedReturn = riskFreeRate + beta * (benchmarkReturn - riskFreeRate);
    const alpha = portfolioReturn - expectedReturn;

    return createQuantResult({
        modelId: "ratio.jensen_alpha",
        inputs: { portfolioReturn, benchmarkReturn, beta, riskFreeRate },
        outputs: { alpha, expectedReturn },
        methodology: "Jensen's Alpha = R_p - [R_f + beta * (R_b - R_f)]"
    });
}

/**
 * Sterling Ratio: (R_p - R_f) / (|MaxDrawdown| - threshold) (Spec §6.4)
 */
export function runSterling(inputs) {
    const { annualReturn, maxDrawdown, riskFreeRate = 0.075, threshold = 0.10 } = inputs || {};
    const absMdd = Math.abs(maxDrawdown || 0);
    const denominator = Math.max(0.01, absMdd - threshold);
    const excessReturn = (annualReturn || 0) - riskFreeRate;
    const sterling = excessReturn / denominator;

    return createQuantResult({
        modelId: "ratio.sterling",
        inputs: { annualReturn, maxDrawdown: absMdd, riskFreeRate, threshold },
        outputs: { sterling, excessReturn, effectiveDenominator: denominator },
        methodology: "Sterling Ratio = (R_p - R_f) / (|Max Drawdown| - 10% threshold)",
        assumptions: { drawdownThreshold: threshold }
    });
}

/**
 * Burke Ratio: (R_p - R_f) / sqrt(sum(DD_t^2) / N) (Spec §6.5)
 */
export function runBurke(inputs) {
    const { annualReturn, ulcerIndex, riskFreeRate = 0.075 } = inputs || {};
    const ui = Number(ulcerIndex || 0);
    if (ui <= 0) {
        return createQuantResult({
            modelId: "ratio.burke",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Ulcer Index must be positive to compute Burke Ratio"]
        });
    }
    const excessReturn = (annualReturn || 0) - riskFreeRate;
    const burke = excessReturn / ui;

    return createQuantResult({
        modelId: "ratio.burke",
        inputs: { annualReturn, ulcerIndex: ui, riskFreeRate },
        outputs: { burke, excessReturn },
        methodology: "Burke Ratio = (R_p - R_f) / sqrt(1/N * sum(DD_t^2)) = Excess Return / Ulcer Index",
        assumptions: { riskFreeRate }
    });
}

