/**
 * js/quant/models/research/garchModel.js
 * JSE ETF Intelligence Platform — GARCH(1,1) Conditional Volatility Forecasting Engine (Spec §41, §42, §117)
 *
 * Implements Generalized Autoregressive Conditional Heteroskedasticity:
 * sigma_t^2 = omega + alpha * epsilon_{t-1}^2 + beta * sigma_{t-1}^2
 *
 * Tier: RESEARCH / EXPERIMENTAL
 * Mandatory Disclosure: Time-series forecasting model, not deterministic past performance.
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Executes GARCH(1,1) estimation and multi-step conditional volatility forecasting
 * @param {Object} inputs
 * @param {number[]} inputs.returns - Daily return time series
 * @param {Object} [options={}]
 * @param {number} [options.annualizationFactor=250] - JSE standard annualization factor
 * @param {number} [options.forecastHorizon=20] - Forward forecast horizon in trading days
 * @returns {Object} QuantResultStandard
 */
export function runGarch(inputs, options = {}) {
    const rawReturns = inputs?.returns;
    const annualization = options.annualizationFactor || 250;
    const forecastHorizon = Math.max(1, Math.min(60, options.forecastHorizon || 20));

    if (!Array.isArray(rawReturns) || rawReturns.length < 30) {
        return createQuantResult({
            modelId: "research.garch",
            modelVersion: "1.0.0",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            inputs: { sampleSize: rawReturns?.length || 0 },
            warnings: ["GARCH(1,1) requires a minimum of 30 clean historical return observations (100+ recommended)."],
            methodology: "GARCH(1,1): sigma_t^2 = omega + alpha * epsilon_{t-1}^2 + beta * sigma_{t-1}^2."
        });
    }

    // Filter valid numeric returns
    const returns = rawReturns.filter(r => typeof r === "number" && !isNaN(r) && isFinite(r));
    const T = returns.length;

    // Sample mean and variance
    const mean = returns.reduce((a, b) => a + b, 0) / T;
    let sumSq = 0;
    const residuals = new Float64Array(T);
    const epsSq = new Float64Array(T);

    for (let i = 0; i < T; i++) {
        const diff = returns[i] - mean;
        residuals[i] = diff;
        epsSq[i] = diff * diff;
        sumSq += diff * diff;
    }
    const sampleVariance = Math.max(1e-8, sumSq / (T - 1));
    const sampleVolAnnualized = Math.sqrt(sampleVariance * annualization);

    // Objective function: Gaussian Log-Likelihood given (alpha, beta, omega)
    function computeLogLikelihood(alpha, beta, omega) {
        let ll = 0;
        let sig2 = sampleVariance;
        for (let t = 0; t < T; t++) {
            if (t > 0) {
                sig2 = omega + alpha * epsSq[t - 1] + beta * sig2;
                if (sig2 <= 1e-12 || !isFinite(sig2)) sig2 = 1e-12;
            }
            ll -= 0.5 * (Math.log(2 * Math.PI) + Math.log(sig2) + epsSq[t] / sig2);
        }
        return ll;
    }

    // Bounded grid search + local refinement for parameter calibration
    // Alpha in [0.02, 0.20], Beta in [0.70, 0.96], alpha + beta < 0.999
    let bestLL = -Infinity;
    let bestAlpha = 0.085;
    let bestBeta = 0.895;

    // Coarse search grid
    const alphaCandidates = [0.03, 0.05, 0.08, 0.10, 0.12, 0.15];
    const betaCandidates = [0.75, 0.80, 0.85, 0.88, 0.90, 0.92, 0.94];

    for (const a of alphaCandidates) {
        for (const b of betaCandidates) {
            if (a + b >= 0.995) continue;
            const om = sampleVariance * (1.0 - a - b);
            const ll = computeLogLikelihood(a, b, om);
            if (ll > bestLL) {
                bestLL = ll;
                bestAlpha = a;
                bestBeta = b;
            }
        }
    }

    // Fine local search refinement (step 0.005)
    for (let da = -0.02; da <= 0.02; da += 0.005) {
        for (let db = -0.02; db <= 0.02; db += 0.005) {
            const a = Math.max(0.01, Math.min(0.25, bestAlpha + da));
            const b = Math.max(0.60, Math.min(0.96, bestBeta + db));
            if (a + b >= 0.995) continue;
            const om = sampleVariance * (1.0 - a - b);
            const ll = computeLogLikelihood(a, b, om);
            if (ll > bestLL) {
                bestLL = ll;
                bestAlpha = a;
                bestBeta = b;
            }
        }
    }

    const alpha = bestAlpha;
    const beta = bestBeta;
    const persistence = alpha + beta;
    const omega = Math.max(1e-9, sampleVariance * (1.0 - persistence));

    // Reconstruct conditional variance trajectory
    const condVarSeries = new Float64Array(T);
    const condVolSeries = new Float64Array(T);
    condVarSeries[0] = sampleVariance;
    condVolSeries[0] = Math.sqrt(sampleVariance);

    let sumSquaredError = 0;
    for (let t = 1; t < T; t++) {
        const v = omega + alpha * epsSq[t - 1] + beta * condVarSeries[t - 1];
        condVarSeries[t] = v;
        condVolSeries[t] = Math.sqrt(v);
        const err = epsSq[t] - v;
        sumSquaredError += err * err;
    }

    const currentCondVar = condVarSeries[T - 1];
    const currentCondVolDaily = Math.sqrt(currentCondVar);
    const currentCondVolAnnualized = currentCondVolDaily * Math.sqrt(annualization);

    // Unconditional long-run variance and volatility
    const longRunVar = omega / Math.max(1e-6, (1.0 - persistence));
    const longRunVolAnnualized = Math.sqrt(longRunVar * annualization);

    // Half-life of volatility shocks in trading days: t_half = ln(0.5) / ln(persistence)
    const shockHalfLifeDays = persistence > 0 && persistence < 1 
        ? Math.round(Math.log(0.5) / Math.log(persistence)) 
        : null;

    // Multi-step forward volatility term structure forecast
    // E[sigma_{T+k}^2] = V_L + (alpha + beta)^k * (sigma_T^2 - V_L)
    const termStructureForecast = [];
    let prevForecastVar = currentCondVar;
    for (let k = 1; k <= forecastHorizon; k++) {
        const stepVar = longRunVar + Math.pow(persistence, k) * (currentCondVar - longRunVar);
        const stepVolAnnual = Math.sqrt(Math.max(1e-8, stepVar) * annualization);
        termStructureForecast.push({
            day: k,
            conditionalVariance: stepVar,
            conditionalVolAnnualized: stepVolAnnual
        });
        prevForecastVar = stepVar;
    }

    // Goodness-of-fit diagnostics (AIC, BIC, RMSE)
    const kParams = 3; // omega, alpha, beta
    const aic = 2 * kParams - 2 * bestLL;
    const bic = kParams * Math.log(T) - 2 * bestLL;
    const rmse = Math.sqrt(sumSquaredError / Math.max(1, T - 1));

    return createQuantResult({
        modelId: "research.garch",
        modelVersion: "1.0.0",
        status: MODEL_STATUS.SUCCESS,
        inputs: {
            observations: T,
            annualizationFactor: annualization,
            forecastHorizon
        },
        outputs: {
            parameters: {
                omega,
                alpha,
                beta,
                persistence
            },
            currentConditionalVolAnnualized: currentCondVolAnnualized,
            sampleVolAnnualized,
            longRunVolAnnualized,
            shockHalfLifeTradingDays: shockHalfLifeDays,
            logLikelihood: bestLL,
            aic,
            bic,
            rmse,
            termStructureForecast
        },
        metrics: {
            volatilityState: currentCondVolAnnualized > longRunVolAnnualized * 1.15
                ? "ELEVATED_VOLATILITY"
                : currentCondVolAnnualized < longRunVolAnnualized * 0.85
                    ? "COMPRESSED_VOLATILITY"
                    : "NORMAL_VOLATILITY",
            volatilityClustering: persistence >= 0.90 ? "HIGH_PERSISTENCE" : "MODERATE_PERSISTENCE",
            spreadVsUnconditional: currentCondVolAnnualized - longRunVolAnnualized
        },
        assumptions: {
            meanEquation: "Constant mean (r_t = mu + eps_t)",
            innovationDistribution: "Standard Gaussian Normal",
            stationarityCondition: "alpha + beta < 1 (covariance stationary)",
            tradingDaysPerYear: annualization
        },
        warnings: [
            "RESEARCH MODEL (§41, §42, §117): GARCH(1,1) estimates time-varying conditional volatility under normality assumptions.",
            "Conditional volatility forecasts reflect statistical mean reversion to long-run variance and do not anticipate exogenous macro shocks."
        ],
        dataQuality: {
            sampleSize: T,
            missingData: 0,
            hasZeroVariance: sampleVariance < 1e-8
        },
        methodology: "GARCH(1,1) quasi-maximum likelihood estimation: sigma_t^2 = omega + alpha * eps_{t-1}^2 + beta * sigma_{t-1}^2 with multi-step volatility term-structure forecasting."
    });
}
