/**
 * js/quant/models/risk/fxHedgingModel.js
 * JSE ETF Intelligence Platform — Currency Decomposition & FX Hedging Analytics (Spec §37, §38)
 *
 * Decomposes internationally exposed dual-currency ETF returns into:
 * - Local currency underlying asset return (e.g. S&P 500 in USD)
 * - ZAR currency return (USD/ZAR exchange rate movement)
 * - Synthetic currency-hedged performance (Interest Rate Parity: ZAR vs USD differential)
 * - Volatility and drawdown differences between unhedged and hedged strategies
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

/**
 * Computes currency decomposition and FX hedging analytics
 * @param {Object} inputs
 * @param {number[]} inputs.localReturns - Underlying asset return series in local currency (e.g. USD)
 * @param {number[]} inputs.fxReturns - Currency exchange rate return series (e.g. USD/ZAR)
 * @param {Object} [options={}]
 * @param {number} [options.localRf=0.045] - Foreign risk-free rate (e.g. US Fed Funds 4.5%)
 * @param {number} [options.zarRf=0.075] - Domestic risk-free rate (SARB Repo 7.5%)
 * @param {number} [options.annualizationFactor=250] - JSE trading days
 * @returns {Object} QuantResultStandard
 */
export function runFxHedgingAnalytics(inputs, options = {}) {
    const local = inputs?.localReturns;
    const fx = inputs?.fxReturns;
    const localRf = options.localRf !== undefined ? options.localRf : 0.045;
    const zarRf = options.zarRf !== undefined ? options.zarRf : 0.075;
    const annualization = options.annualizationFactor || 250;

    if (!Array.isArray(local) || !Array.isArray(fx) || local.length < 20 || fx.length < 20) {
        return createQuantResult({
            modelId: "risk.fx_hedging",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Requires matching local currency and FX return series with at least 20 observations."]
        });
    }

    const n = Math.min(local.length, fx.length);
    const unhedgedReturns = new Float64Array(n);
    const hedgedReturns = new Float64Array(n);

    // Interest Rate Parity daily carry differential
    const dailyInterestCarry = (zarRf - localRf) / annualization;

    let unhedgedWealth = 1.0;
    let hedgedWealth = 1.0;
    let localWealth = 1.0;

    let maxUnhedgedWealth = 1.0;
    let maxHedgedWealth = 1.0;
    let maxUnhedgedDD = 0;
    let maxHedgedDD = 0;

    let sumUnhedged = 0, sumHedged = 0, sumLocal = 0, sumFx = 0;

    for (let i = 0; i < n; i++) {
        const rLoc = local[i];
        const rFx = fx[i];

        // Unhedged ZAR return: (1 + R_loc) * (1 + R_fx) - 1
        const rUnhedged = (1 + rLoc) * (1 + rFx) - 1;
        // Hedged ZAR return: R_loc + Interest Rate Carry Differential
        const rHedged = rLoc + dailyInterestCarry;

        unhedgedReturns[i] = rUnhedged;
        hedgedReturns[i] = rHedged;

        sumUnhedged += rUnhedged;
        sumHedged += rHedged;
        sumLocal += rLoc;
        sumFx += rFx;

        // Wealth progression
        unhedgedWealth *= (1 + rUnhedged);
        hedgedWealth *= (1 + rHedged);
        localWealth *= (1 + rLoc);

        if (unhedgedWealth > maxUnhedgedWealth) maxUnhedgedWealth = unhedgedWealth;
        if (hedgedWealth > maxHedgedWealth) maxHedgedWealth = hedgedWealth;

        const ddUnhedged = maxUnhedgedWealth > 0 ? (maxUnhedgedWealth - unhedgedWealth) / maxUnhedgedWealth : 0;
        const ddHedged = maxHedgedWealth > 0 ? (maxHedgedWealth - hedgedWealth) / maxHedgedWealth : 0;

        if (ddUnhedged > maxUnhedgedDD) maxUnhedgedDD = ddUnhedged;
        if (ddHedged > maxHedgedDD) maxHedgedDD = ddHedged;
    }

    // Annualized return calculations
    const years = n / annualization;
    const annUnhedgedReturn = years > 0 ? Math.pow(unhedgedWealth, 1 / years) - 1 : 0;
    const annHedgedReturn = years > 0 ? Math.pow(hedgedWealth, 1 / years) - 1 : 0;
    const annLocalReturn = years > 0 ? Math.pow(localWealth, 1 / years) - 1 : 0;

    // Volatilities
    const meanUnhedged = sumUnhedged / n;
    const meanHedged = sumHedged / n;
    const meanFx = sumFx / n;

    let varUnhedged = 0, varHedged = 0, varFx = 0, covLocFx = 0;
    for (let i = 0; i < n; i++) {
        varUnhedged += Math.pow(unhedgedReturns[i] - meanUnhedged, 2);
        varHedged += Math.pow(hedgedReturns[i] - meanHedged, 2);
        varFx += Math.pow(fx[i] - meanFx, 2);
        covLocFx += (local[i] - (sumLocal / n)) * (fx[i] - meanFx);
    }

    const annUnhedgedVol = Math.sqrt((varUnhedged / (n - 1)) * annualization);
    const annHedgedVol = Math.sqrt((varHedged / (n - 1)) * annualization);
    const annFxVol = Math.sqrt((varFx / (n - 1)) * annualization);
    const correlationLocFx = (Math.sqrt(varHedged) * Math.sqrt(varFx)) > 0 
        ? covLocFx / (Math.sqrt(varHedged) * Math.sqrt(varFx)) 
        : 0;

    // Currency contribution (ZAR gain vs local gain)
    const fxContributionReturn = annUnhedgedReturn - annLocalReturn;

    return createQuantResult({
        modelId: "risk.fx_hedging",
        modelVersion: "1.0.0",
        status: MODEL_STATUS.SUCCESS,
        inputs: {
            observations: n,
            localRf,
            zarRf,
            annualizationFactor: annualization
        },
        outputs: {
            unhedgedZarReturnAnnualized: annUnhedgedReturn,
            hedgedZarReturnAnnualized: annHedgedReturn,
            localAssetReturnAnnualized: annLocalReturn,
            fxContributionReturn,
            hedgingReturnDifference: annHedgedReturn - annUnhedgedReturn,
            unhedgedVolatilityAnnualized: annUnhedgedVol,
            hedgedVolatilityAnnualized: annHedgedVol,
            fxVolatilityAnnualized: annFxVol,
            volatilityReductionPct: annUnhedgedVol > 0 ? ((annUnhedgedVol - annHedgedVol) / annUnhedgedVol) * 100 : 0,
            maxDrawdownUnhedged: maxUnhedgedDD,
            maxDrawdownHedged: maxHedgedDD,
            correlationAssetVsCurrency: correlationLocFx,
            interestRateCarryDifferential: zarRf - localRf
        },
        metrics: {
            currencyRole: correlationLocFx < -0.10 
                ? "NATURAL_SHOCK_ABSORBER (ZAR depreciates when assets fall, buffering portfolio)" 
                : "PROCYCLICAL_AMPLIFIER (Currency exacerbates asset volatility)",
            hedgeEffectiveness: annHedgedVol < annUnhedgedVol ? "VOLATILITY_REDUCING" : "VOLATILITY_EXPANDING"
        },
        assumptions: {
            hedgingMechanism: "Covered Interest Rate Parity forward contracts",
            domesticRf: zarRf,
            foreignRf: localRf,
            tradingCalendar: "250 JSE Trading Days"
        },
        warnings: [
            "CURRENCY DECOMPOSITION (§37, §38): In South Africa, ZAR weakness historically buffers global equity sell-offs (Rand hedge effect). Currency hedging eliminates this shock-absorber benefit while incurring forward carry drag."
        ],
        methodology: "Dual-currency performance decomposition comparing unhedged ZAR total return against covered interest rate parity synthetic hedging."
    });
}
