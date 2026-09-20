/**
 * js/modules/scenarios.js
 * JSE ETF Analyzer 2.0 — "What If?" Scenario Engine & Crisis Stress Testing
 *
 * Models hypothetical macro shocks and historical market crises on active portfolios.
 * Transparent, assumption-driven calculations adhering strictly to the Technical Delivery Contract.
 */

import { state } from "../core/state.js";

export const MACRO_SCENARIOS = [
    {
        id: "market_drop_20",
        name: "Broad Equity Market Crash (-20%)",
        type: "hypothetical",
        icon: "trending-down",
        badge: "Severe Equity Shock",
        description: "A sharp, synchronized global risk-off selloff drives all domestic and international equity indices down by 20%.",
        assumptions: "SA Equity: -20%, Global Equity: -20%, Bonds: +3% (flight to safety), Gold: +10%, Cash: 0%.",
        shocks: {
            "SA Equity": -0.20,
            "Global Equity": -0.20,
            "Fixed Income": 0.03,
            "Commodities": 0.10,
            "Real Estate": -0.15
        },
        historicalPrecedent: "Q4 2018 Fed Tightening & Global De-risking"
    },
    {
        id: "global_tech_selloff",
        name: "Global Technology De-rating (-40%)",
        type: "hypothetical",
        icon: "cpu",
        badge: "Valuation Shock",
        description: "Extended multiples in mega-cap technology compress sharply amid regulatory scrutiny and rising bond yields.",
        assumptions: "Global Tech/Equity: -40%, SA Equity: -8%, Bonds: -2%, Commodities: -5%, Cash: 0%.",
        shocks: {
            "SA Equity": -0.08,
            "Global Equity": -0.32, // beta-weighted tech drag
            "Fixed Income": -0.02,
            "Commodities": -0.05,
            "Real Estate": -0.10
        },
        historicalPrecedent: "2000 Dot-com Bubble & 2022 Tech Sell-off"
    },
    {
        id: "rand_depreciation",
        name: "Rand Currency Depreciation (-15%)",
        type: "hypothetical",
        icon: "dollar-sign",
        badge: "FX Currency Shock",
        description: "Sovereign rating downgrade or risk-off sentiment causes USD/ZAR to jump 15% (e.g., from R16.50 to R18.98).",
        assumptions: "Offshore Equities translate +15% in ZAR terms; Domestic Bonds drop -6%; Domestic Equities mixed (+2% exporters, -5% financials).",
        shocks: {
            "SA Equity": -0.03,
            "Global Equity": 0.15, // Currency translation boost
            "Fixed Income": -0.06, // Foreign outflows trigger yield spikes
            "Commodities": 0.14,  // Rand-gold spikes
            "Real Estate": -0.08
        },
        historicalPrecedent: "December 2015 Nenegate & 2020 Emerging Market Outflows"
    },
    {
        id: "rate_hike_200bps",
        name: "Central Bank Rate Spike (+200 bps)",
        type: "hypothetical",
        icon: "activity",
        badge: "Monetary Tightening",
        description: "Resurgent inflation forces central banks to raise discount rates by 200 basis points unexpectedly.",
        assumptions: "Duration drag hits long-term bonds (-12%), listed property drops (-16%), equity PE ratios compress (-10%).",
        shocks: {
            "SA Equity": -0.09,
            "Global Equity": -0.11,
            "Fixed Income": -0.12,
            "Commodities": -0.04,
            "Real Estate": -0.16
        },
        historicalPrecedent: "2022 Global Central Bank Tightening Cycle"
    },
    {
        id: "gold_bull_run",
        name: "Safe-Haven Gold Surge (+25%)",
        type: "hypothetical",
        icon: "shield",
        badge: "Geopolitical Hedge",
        description: "Escalating geopolitical conflict and sovereign debt expansion trigger aggressive institutional gold buying.",
        assumptions: "Gold & Commodities jump +25%; Global Equities slip -5%; Resources exporters rally +8%.",
        shocks: {
            "SA Equity": 0.04,
            "Global Equity": -0.05,
            "Fixed Income": 0.01,
            "Commodities": 0.25,
            "Real Estate": -0.02
        },
        historicalPrecedent: "2020 Pandemic Influx & 2024 Central Bank Gold Accumulation"
    }
];

export const HISTORICAL_CRISES = [
    {
        id: "crisis_gfc_2008",
        name: "2008 Global Financial Crisis",
        type: "historical",
        icon: "alert-triangle",
        badge: "Historical Replay",
        period: "May 2008 – Mar 2009 (10 months)",
        description: "Subprime mortgage collapse triggered a worldwide credit freeze and severe contraction in asset prices.",
        shocks: {
            "SA Equity": -0.38,
            "Global Equity": -0.44,
            "Fixed Income": 0.08,
            "Commodities": -0.35,
            "Real Estate": -0.28
        },
        recoveryMonths: 24,
        historicalNotes: "South African sovereign bonds and cash preserved capital while equities took ~2 years to reclaim peak levels."
    },
    {
        id: "crisis_covid_2020",
        name: "2020 COVID Market Crash",
        type: "historical",
        icon: "zap",
        badge: "Historical Replay",
        period: "Feb 2020 – Mar 2020 (5 weeks)",
        description: "Rapid global economic lockdowns triggered the swiftest 30% drop in modern financial history.",
        shocks: {
            "SA Equity": -0.28,
            "Global Equity": -0.22,
            "Fixed Income": -0.14,
            "Commodities": 0.06,
            "Real Estate": -0.42
        },
        recoveryMonths: 6,
        historicalNotes: "Massive liquidity injection by world central banks fueled an unprecedented V-shaped market recovery by August 2020."
    },
    {
        id: "crisis_rate_shock_2022",
        name: "2022 Global Rate Shock",
        type: "historical",
        icon: "percent",
        badge: "Historical Replay",
        period: "Jan 2022 – Oct 2022 (10 months)",
        description: "Highest inflation in 40 years forced the fastest monetary tightening cycle since the 1980s, hurting both stocks and bonds simultaneously.",
        shocks: {
            "SA Equity": -0.08,
            "Global Equity": -0.21,
            "Fixed Income": -0.11,
            "Commodities": 0.15,
            "Real Estate": -0.22
        },
        recoveryMonths: 14,
        historicalNotes: "Commodity exporters and energy assets offered strong relative protection while long-duration tech suffered deep drawdowns."
    }
];

/**
 * Runs a stress test simulation for the active portfolio against a selected scenario.
 * @param {string} scenarioId - ID from MACRO_SCENARIOS or HISTORICAL_CRISES
 * @param {Object} customAllocations - Map of { TICKER: weight }
 * @param {number} portfolioBaseValue - Portfolio value in ZAR (default R500,000)
 */
export function runScenarioSimulation(scenarioId, customAllocations, portfolioBaseValue = 500000) {
    const scenario = [...MACRO_SCENARIOS, ...HISTORICAL_CRISES].find(s => s.id === scenarioId) || MACRO_SCENARIOS[0];
    const hasCustom = customAllocations && typeof customAllocations === "object" && Object.keys(customAllocations).filter(t => (customAllocations[t] || 0) > 0).length > 0;
    const hasState = state && state.customAllocations && typeof state.customAllocations === "object" && Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0;
    
    let allocations;
    if (hasCustom) {
        allocations = customAllocations;
    } else if (hasState) {
        allocations = state.customAllocations;
    } else {
        try {
            const sess = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_etf_session_custom_allocations") : null;
            if (sess) {
                const parsed = JSON.parse(sess);
                if (parsed && Object.keys(parsed).filter(t => (parsed[t] || 0) > 0).length > 0) {
                    allocations = parsed;
                }
            }
        } catch (e) {}
    }
    if (!allocations || Object.keys(allocations).length === 0) {
        allocations = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
    }
    const allEtfs = window.etfs || state.etfs || [];

    const totalAllocWeight = Object.values(allocations).reduce((sum, w) => sum + (Number(w) || 0), 0) || 100;
    
    let simulatedReturn = 0;
    const constituentImpacts = [];

    Object.entries(allocations).forEach(([ticker, rawWeight]) => {
        const weight = (Number(rawWeight) || 0) / totalAllocWeight;
        const etf = allEtfs.find(e => e.ticker === ticker);
        const assetClass = (etf && etf.assetClass) ? etf.assetClass : "SA Equity";
        
        // Base shock for this asset class
        let assetShock = scenario.shocks[assetClass];
        if (assetShock === undefined) assetShock = -0.10;

        // ETF specific beta adjustment
        let etfShock = assetShock;
        if (etf && etf.volatility && etf.volatility > 20) {
            etfShock *= 1.15; // Higher beta amplification
        }

        const componentReturnContribution = weight * etfShock;
        simulatedReturn += componentReturnContribution;

        constituentImpacts.push({
            ticker,
            name: etf ? etf.name : ticker,
            assetClass,
            weight: Number((weight * 100).toFixed(1)),
            expectedChangePct: Number((etfShock * 100).toFixed(1)),
            zarValueChange: Math.round(portfolioBaseValue * weight * etfShock)
        });
    });

    const netImpactZar = Math.round(portfolioBaseValue * simulatedReturn);
    const postShockValue = Math.max(0, portfolioBaseValue + netImpactZar);
    const percentageImpact = Number((simulatedReturn * 100).toFixed(2));

    // Sort constituent impacts by hardest hit first
    constituentImpacts.sort((a, b) => a.expectedChangePct - b.expectedChangePct);

    const hardestHit = constituentImpacts[0] || null;
    const bestPerformer = constituentImpacts[constituentImpacts.length - 1] || null;

    return {
        scenario,
        baseValue: portfolioBaseValue,
        postShockValue,
        netImpactZar,
        percentageImpact,
        isPositive: percentageImpact >= 0,
        hardestHit,
        bestPerformer,
        constituentImpacts,
        timestamp: new Date().toISOString()
    };
}
