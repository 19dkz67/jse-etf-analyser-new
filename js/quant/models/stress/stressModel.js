/**
 * js/quant/models/stress/stressModel.js
 * JSE ETF Intelligence Platform — Macroeconomic Stress Testing Engine (Spec §44, §45)
 *
 * Simulates portfolio responses under historical and hypothetical market stress scenarios:
 * - SA Equity Crash (-25%)
 * - Global Equity Crash (-25%)
 * - Rand Currency Depreciation (-15%)
 * - Rand Currency Appreciation (+12%)
 * - SARB Rate Shock (+200 bps)
 * - Commodity Shock (-25%)
 */

import { createQuantResult, MODEL_STATUS } from "../../core/resultStandard.js";

export const PREDEFINED_SCENARIOS = {
    sa_equity_crash: {
        name: "SA Equity Crash (-25%)",
        type: "hypothetical",
        shocks: { "SA Equity": -0.25, "Global Equity": -0.02, "Fixed Income": -0.08, "Commodities": 0.08, "Real Estate": -0.20, "Cash": 0.0 },
        historicalPrecedent: "Dec 2015 Nenegate & Oct 2008 Emerging Market Flash Crash"
    },
    global_equity_crash: {
        name: "Global Equity Crash (-25%)",
        type: "hypothetical",
        shocks: { "SA Equity": -0.20, "Global Equity": -0.25, "Fixed Income": 0.04, "Commodities": 0.15, "Real Estate": -0.18, "Cash": 0.0 },
        historicalPrecedent: "March 2020 COVID-19 Sell-off & Sept 2008 Lehman Bankruptcy"
    },
    rand_depreciation: {
        name: "Rand Depreciation (-15% ZAR Drop)",
        type: "hypothetical",
        shocks: { "SA Equity": -0.03, "Global Equity": 0.15, "Fixed Income": -0.06, "Commodities": 0.15, "Real Estate": -0.08, "Cash": 0.0 },
        historicalPrecedent: "December 2015 Nenegate & May 2023 Lady R Geopolitical Shock"
    },
    rand_appreciation: {
        name: "Rand Appreciation (+12% ZAR Rally)",
        type: "hypothetical",
        shocks: { "SA Equity": 0.08, "Global Equity": -0.12, "Fixed Income": 0.06, "Commodities": -0.10, "Real Estate": 0.05, "Cash": 0.0 },
        historicalPrecedent: "Late 2017 Ramaphoria Election Rally"
    },
    sarb_rate_hike: {
        name: "SARB Rate Hike (+200 bps)",
        type: "hypothetical",
        shocks: { "SA Equity": -0.06, "Global Equity": 0.00, "Fixed Income": -0.08, "Commodities": 0.00, "Real Estate": -0.12, "Cash": 0.02 },
        historicalPrecedent: "2022-2023 Global Monetary Tightening Cycle"
    },
    commodity_shock: {
        name: "Commodity Slump (-25% Mining Collapse)",
        type: "hypothetical",
        shocks: { "SA Equity": -0.14, "Global Equity": -0.02, "Fixed Income": -0.02, "Commodities": -0.25, "Real Estate": -0.03, "Cash": 0.0 },
        historicalPrecedent: "2014-2015 Resource Supercycle Peak-to-Trough Collapse"
    }
};

/**
 * Calculates portfolio impact under a selected macroeconomic stress scenario
 * @param {Object} inputs
 * @param {Record<string, number>} inputs.allocations - Map of { ticker: weightPct }
 * @param {string} [inputs.scenarioId="global_equity_crash"] - Scenario key
 * @param {Array<{ ticker: string, assetClass: string }>} [inputs.etfCatalog=[]] - Asset class metadata
 * @returns {Object} QuantResultStandard
 */
export function runStressScenario(inputs) {
    const { allocations = {}, scenarioId = "global_equity_crash", etfCatalog = [] } = inputs || {};
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);

    if (tickers.length === 0) {
        return createQuantResult({
            modelId: "stress.scenarios",
            status: MODEL_STATUS.INSUFFICIENT_DATA,
            warnings: ["Portfolio allocations must contain at least one positive weight"]
        });
    }

    const scenario = PREDEFINED_SCENARIOS[scenarioId] || PREDEFINED_SCENARIOS.global_equity_crash;
    const totalWeight = tickers.reduce((s, t) => s + (Number(allocations[t]) || 0), 0) || 100;

    let totalImpact = 0;
    const assetBreakdown = [];

    for (const ticker of tickers) {
        const weight = (Number(allocations[ticker]) || 0) / totalWeight; // 0.0 to 1.0
        const etfMeta = etfCatalog.find(e => (e.ticker || '').toUpperCase() === ticker.toUpperCase());
        const assetClass = etfMeta?.assetClass || (ticker.includes("40") || ticker.includes("DIV") ? "SA Equity" : ticker.includes("500") || ticker.includes("WDM") ? "Global Equity" : ticker.includes("GLD") ? "Commodities" : "SA Equity");

        const shockPct = scenario.shocks[assetClass] != null ? scenario.shocks[assetClass] : -0.10;
        const weightedImpact = weight * shockPct;
        totalImpact += weightedImpact;

        assetBreakdown.push({
            ticker,
            assetClass,
            weight: weight * 100,
            shockPct: shockPct * 100,
            impactContribution: weightedImpact * 100
        });
    }

    assetBreakdown.sort((a, b) => a.impactContribution - b.impactContribution);

    return createQuantResult({
        modelId: "stress.scenarios",
        inputs: { scenarioId, portfolioTickersCount: tickers.length },
        outputs: {
            scenarioName: scenario.name,
            portfolioImpactPercentage: totalImpact * 100,
            estimatedPortfolioDrawdown: Math.abs(Math.min(0, totalImpact)) * 100,
            historicalPrecedent: scenario.historicalPrecedent,
            assetBreakdown,
            worstHitAsset: assetBreakdown[0] || null,
            mostResilientAsset: assetBreakdown[assetBreakdown.length - 1] || null
        },
        metrics: {
            vulnerabilityRating: totalImpact <= -0.20 ? "HIGHLY_VULNERABLE" : totalImpact <= -0.10 ? "MODERATE_IMPACT" : "RESILIENT_HEDGED"
        },
        methodology: "Factor-shock stress testing mapping portfolio constituents to macroeconomic asset class shock vectors.",
        assumptions: { scenarioType: "Instantaneous macro shock", historicalAnalogue: scenario.historicalPrecedent }
    });
}
