/**
 * js/modules/scenarios.js
 * JSE ETF Intelligence Platform — Stress Testing & Macroeconomic Shock Simulator
 *
 * Implements Master Prompt Section 18:
 * Predefined Scenarios:
 * 1. SA equity crash (-25%)
 * 2. Global equity crash (-25%)
 * 3. ZAR depreciation (-15%)
 * 4. ZAR appreciation (+12%)
 * 5. Interest-rate increase (+200 bps)
 * 6. Interest-rate decrease (-150 bps)
 * 7. Inflation shock (CPI jump, commodities +20%, bonds -10%)
 * 8. Commodity shock (-25% mining collapse)
 * 9. Gold shock (+25% flight to safety)
 * 10. Technology sell-off (-35%)
 * 11. Custom user-defined scenario (Asset, Shock %, Duration)
 *
 * Clearly distinguishes historical observations from hypothetical simulations.
 */

import { state } from "../core/state.js";

export const MACRO_SCENARIOS = [
    {
        id: "sa_equity_crash",
        name: "SA Equity Crash (-25%)",
        type: "hypothetical",
        icon: "trending-down",
        badge: "Domestic Equity Shock",
        description: "Severe domestic political instability or fiscal crisis triggers a sharp 25% drop in JSE Top 40 equities.",
        assumptions: "SA Equity: -25%, SA Bonds: -8%, Real Estate: -20%, Global Equity: -2%, Gold: +8%, Cash: 0%.",
        shocks: {
            "SA Equity": -0.25,
            "Global Equity": -0.02,
            "Fixed Income": -0.08,
            "Commodities": 0.08,
            "Real Estate": -0.20
        },
        historicalPrecedent: "Dec 2015 Nenegate & Oct 2008 Emerging Market Flash Crash"
    },
    {
        id: "global_equity_crash",
        name: "Global Equity Crash (-25%)",
        type: "hypothetical",
        icon: "globe",
        badge: "Global Liquidity Shock",
        description: "Worldwide recession fears trigger a synchronized 25% sell-off across US, European, and emerging equity markets.",
        assumptions: "Global Equity: -25%, SA Equity: -20%, Bonds: +4% (flight to safety), Gold: +15%, Cash: 0%.",
        shocks: {
            "SA Equity": -0.20,
            "Global Equity": -0.25,
            "Fixed Income": 0.04,
            "Commodities": 0.15,
            "Real Estate": -0.18
        },
        historicalPrecedent: "March 2020 COVID-19 Sell-off & September 2008 Lehman Bankruptcy"
    },
    {
        id: "rand_depreciation",
        name: "Rand Depreciation (-15% ZAR Drop)",
        type: "hypothetical",
        icon: "dollar-sign",
        badge: "FX Currency Shock",
        description: "Sovereign risk escalation causes USD/ZAR to jump 15% (e.g. from R18.00 to R20.70).",
        assumptions: "Offshore Equities translate +15% in ZAR terms; Gold: +15%; SA Bonds: -6%; SA Equities: -3%.",
        shocks: {
            "SA Equity": -0.03,
            "Global Equity": 0.15,
            "Fixed Income": -0.06,
            "Commodities": 0.15,
            "Real Estate": -0.08
        },
        historicalPrecedent: "December 2015 Nenegate & May 2023 Lady R Allegations"
    },
    {
        id: "rand_appreciation",
        name: "Rand Appreciation (+12% ZAR Rally)",
        type: "hypothetical",
        icon: "shield-check",
        badge: "FX Currency Shock",
        description: "Strong fiscal reform and foreign inflows drive USD/ZAR down by 12% (e.g. from R18.50 to R16.28).",
        assumptions: "Domestic Equities rally +14%; SA Bonds surge +12%; Offshore Equities experience -12% ZAR translation drag.",
        shocks: {
            "SA Equity": 0.14,
            "Global Equity": -0.12,
            "Fixed Income": 0.12,
            "Commodities": -0.08,
            "Real Estate": 0.16
        },
        historicalPrecedent: "June 2024 Post-GNU Election Inflow Rally"
    },
    {
        id: "interest_rate_increase",
        name: "Interest-Rate Hike (+200 bps)",
        type: "hypothetical",
        icon: "arrow-up-right",
        badge: "Monetary Tightening",
        description: "Inflation resurgence forces central banks to raise policy repo rates by 200 basis points unexpectedly.",
        assumptions: "Duration drag hits long-term bonds (-12%), listed property drops (-16%), equity P/E compresses (-9%).",
        shocks: {
            "SA Equity": -0.09,
            "Global Equity": -0.11,
            "Fixed Income": -0.12,
            "Commodities": -0.04,
            "Real Estate": -0.16
        },
        historicalPrecedent: "2022 Central Bank Tightening Cycle"
    },
    {
        id: "interest_rate_decrease",
        name: "Interest-Rate Easing (-150 bps)",
        type: "hypothetical",
        icon: "arrow-down-right",
        badge: "Monetary Easing",
        description: "Aggressive policy rate cuts lower borrowing costs, fueling bond and equity multiple expansion.",
        assumptions: "SA Sovereign Bonds rally +14%, Listed Property jumps +18%, Domestic Equities gain +12%.",
        shocks: {
            "SA Equity": 0.12,
            "Global Equity": 0.08,
            "Fixed Income": 0.14,
            "Commodities": 0.04,
            "Real Estate": 0.18
        },
        historicalPrecedent: "2020 SARB 300 bps Rate Cuts & 2024 Global Easing Cycle"
    },
    {
        id: "inflation_shock",
        name: "Stagflationary Inflation Shock",
        type: "hypothetical",
        icon: "flame",
        badge: "Inflation Shock",
        description: "Energy and food supply bottlenecks cause inflation to jump above 7.5%, penalizing fixed cash flows.",
        assumptions: "Commodities & Gold surge +20%, Long-term Bonds drop -10%, Real Estate drops -14%, Equities -6%.",
        shocks: {
            "SA Equity": -0.06,
            "Global Equity": -0.08,
            "Fixed Income": -0.10,
            "Commodities": 0.20,
            "Real Estate": -0.14
        },
        historicalPrecedent: "1970s Oil Embargo & 2022 Post-Pandemic Energy Squeeze"
    },
    {
        id: "commodity_shock",
        name: "Commodity Super-Cycle Collapse (-25%)",
        type: "hypothetical",
        icon: "cloud-rain",
        badge: "Resource Sector Shock",
        description: "Global manufacturing slowdown drives platinum, iron ore, and industrial commodity prices down 25%.",
        assumptions: "Resource miners drop -28%, SA Equities drop -12%, ZAR weakens -8%, Global Tech: +2%.",
        shocks: {
            "SA Equity": -0.12,
            "Global Equity": 0.02,
            "Fixed Income": -0.04,
            "Commodities": -0.25,
            "Real Estate": -0.05
        },
        historicalPrecedent: "2014-2015 Global Commodity Bust"
    },
    {
        id: "gold_shock",
        name: "Safe-Haven Gold Surge (+25%)",
        type: "hypothetical",
        icon: "shield",
        badge: "Geopolitical Flight",
        description: "Geopolitical conflict and sovereign debt concerns trigger aggressive central bank and retail gold accumulation.",
        assumptions: "Gold Bullion (GLD) jumps +25%; Mining exporters gain +8%; Global equities soften -4%.",
        shocks: {
            "SA Equity": 0.04,
            "Global Equity": -0.04,
            "Fixed Income": 0.01,
            "Commodities": 0.25,
            "Real Estate": -0.02
        },
        historicalPrecedent: "2020 Pandemic Influx & 2024 Record Gold Highs"
    },
    {
        id: "technology_selloff",
        name: "Global Technology De-rating (-35%)",
        type: "hypothetical",
        icon: "cpu",
        badge: "Valuation Compression",
        description: "Extended multiples in mega-cap technology compress sharply amid antitrust scrutiny and higher real rates.",
        assumptions: "Global Tech/Equities (SYG4IR, STXNDQ, SYG500): -35%, SA Equities: -6%, Cash/Bonds: +2%.",
        shocks: {
            "SA Equity": -0.06,
            "Global Equity": -0.35,
            "Fixed Income": 0.02,
            "Commodities": -0.04,
            "Real Estate": -0.08
        },
        historicalPrecedent: "2000 Dot-com Bubble & 2022 Tech De-rating"
    }
];

export const HISTORICAL_CRISES = [
    {
        id: "crisis_gfc_2008",
        name: "2008 Global Financial Crisis",
        type: "historical",
        icon: "alert-triangle",
        badge: "Historical Observation",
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
        badge: "Historical Observation",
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
        historicalNotes: "Massive liquidity injection by world central banks fueled an unprecedented V-shaped recovery by August 2020."
    },
    {
        id: "crisis_rate_shock_2022",
        name: "2022 Global Rate Shock",
        type: "historical",
        icon: "percent",
        badge: "Historical Observation",
        period: "Jan 2022 – Oct 2022 (10 months)",
        description: "Highest inflation in 40 years forced the fastest monetary tightening cycle since the 1980s.",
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
 * Runs a stress test simulation for a portfolio against a selected scenario.
 */
export function runScenarioSimulation(scenarioOrId, customAllocations, portfolioBaseValue = 500000) {
    let scenario;
    if (typeof scenarioOrId === "object" && scenarioOrId !== null) {
        scenario = scenarioOrId;
    } else {
        scenario = [...MACRO_SCENARIOS, ...HISTORICAL_CRISES].find(s => s.id === scenarioOrId) || MACRO_SCENARIOS[0];
    }
    const hasCustom = customAllocations && typeof customAllocations === "object" && Object.keys(customAllocations).filter(t => (customAllocations[t] || 0) > 0).length > 0;
    const hasState = state && state.customAllocations && typeof state.customAllocations === "object" && Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0;
    
    let allocations;
    if (hasCustom) {
        allocations = customAllocations;
    } else if (hasState) {
        allocations = state.customAllocations;
    } else {
        allocations = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
    }

    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (globalThis.etfs || []);
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const totalAllocWeight = tickers.reduce((acc, t) => acc + parseFloat(allocations[t]), 0) || 100;

    let totalImpactZar = 0;
    let portfolioReturn = 0;
    const constituentImpacts = [];

    tickers.forEach(ticker => {
        const weightPct = parseFloat(allocations[ticker]) || 0;
        const normalizedWeight = weightPct / totalAllocWeight;
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase()) || {
            ticker,
            assetClass: "SA Equity"
        };

        const assetClass = etf.assetClass || "SA Equity";
        let shock = 0;

        if (assetClass.includes("Equity") && assetClass.includes("Global")) shock = scenario.shocks["Global Equity"] ?? -0.15;
        else if (assetClass.includes("Equity")) shock = scenario.shocks["SA Equity"] ?? -0.15;
        else if (assetClass.includes("Bond") || assetClass.includes("Fixed") || assetClass.includes("Cash")) shock = scenario.shocks["Fixed Income"] ?? 0.02;
        else if (assetClass.includes("Commodit") || ticker === "GLD") shock = scenario.shocks["Commodities"] ?? 0.10;
        else if (assetClass.includes("Property") || assetClass.includes("Real Estate")) shock = scenario.shocks["Real Estate"] ?? -0.12;
        else shock = -0.10;

        // Ticker specific adjustments
        if (scenario.id === "technology_selloff" && (ticker.includes("4IR") || ticker.includes("NDQ"))) {
            shock = -0.42;
        } else if (scenario.id === "gold_shock" && ticker === "GLD") {
            shock = 0.25;
        }

        const etfDollarValue = portfolioBaseValue * normalizedWeight;
        const etfImpactZar = etfDollarValue * shock;

        totalImpactZar += etfImpactZar;
        portfolioReturn += normalizedWeight * shock;

        constituentImpacts.push({
            ticker,
            weight: Number((normalizedWeight * 100).toFixed(1)),
            shockPct: Number((shock * 100).toFixed(1)),
            impactZar: Math.round(etfImpactZar),
            valueBefore: Math.round(etfDollarValue),
            valueAfter: Math.round(etfDollarValue + etfImpactZar),
            assetClass
        });
    });

    const projectedValue = portfolioBaseValue + totalImpactZar;

    return {
        scenarioId: scenario.id,
        scenarioName: scenario.name,
        scenarioType: scenario.type, // "hypothetical" vs "historical"
        badge: scenario.badge,
        description: scenario.description,
        assumptions: scenario.assumptions || "",
        historicalNotes: scenario.historicalNotes || "",
        portfolioBaseValue: Math.round(portfolioBaseValue),
        projectedValue: Math.round(projectedValue),
        totalImpactZar: Math.round(totalImpactZar),
        portfolioReturnPct: Number((portfolioReturn * 100).toFixed(2)),
        constituentImpacts,
        disclaimer: scenario.type === "historical" 
            ? "Historical observation reflects empirical market asset moves during the crisis period."
            : "Hypothetical simulation based on documented asset class beta shocks. Model output only."
    };
}

/**
 * Simulates a custom user-defined shock (Section 18)
 */
export function simulateCustomStressTest({
    targetAsset = "SA Equity",
    shockPct = -20,
    durationMonths = 3,
    customAllocations = {},
    portfolioBaseValue = 500000
} = {}) {
    const decimalShock = shockPct / 100;
    const shocks = {
        "SA Equity": targetAsset === "SA Equity" ? decimalShock : decimalShock * 0.4,
        "Global Equity": targetAsset === "Global Equity" ? decimalShock : decimalShock * 0.3,
        "Fixed Income": targetAsset === "Fixed Income" ? decimalShock : (decimalShock < 0 ? 0.02 : -0.02),
        "Commodities": targetAsset === "Commodities" ? decimalShock : (decimalShock < 0 ? 0.05 : -0.05),
        "Real Estate": targetAsset === "Real Estate" ? decimalShock : decimalShock * 0.7
    };

    const customScenario = {
        id: "custom_shock",
        name: `Custom Stress Test: ${targetAsset} (${shockPct > 0 ? '+' : ''}${shockPct}%)`,
        type: "hypothetical",
        badge: "User-Defined Custom Shock",
        description: `Custom hypothetical stress scenario with a ${shockPct}% shock to ${targetAsset} over ${durationMonths} months.`,
        assumptions: `Direct shock to ${targetAsset}: ${shockPct}%. Cross-asset correlation impact modeled.`,
        shocks
    };

    return runScenarioSimulation(customScenario, customAllocations, portfolioBaseValue);
}

/**
 * Exports Scenario Stress Test Audit to RFC 4180 CSV
 */
export function exportScenarioAuditCsv(sim) {
    if (!sim) {
        alert("No simulation data available to export.");
        return;
    }
    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];
    lines.push(`"JSE ETF ANALYZER - STRESS TEST & SCENARIO AUDIT"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"Scenario Name","${(sim.scenarioName || sim.scenarioId || 'Custom Shock').replace(/"/g, '""')}"`);
    lines.push(`"Scenario Type","${(sim.scenarioType || 'Hypothetical').toUpperCase()}"`);
    lines.push(`"Disclaimer","${(sim.disclaimer || '').replace(/"/g, '""')}"`);
    lines.push("");

    lines.push(`"PORTFOLIO CAPITAL IMPACT SUMMARY"`);
    lines.push(`"Initial Base Value (ZAR)","Post-Shock Projected Value (ZAR)","Net Impact (ZAR)","Return Impact (%)"`);
    const zarImpact = sim.totalImpactZar !== undefined ? sim.totalImpactZar : (sim.netImpactZar || 0);
    const postVal = sim.projectedValue !== undefined ? sim.projectedValue : (sim.postShockValue || 0);
    const baseVal = sim.portfolioBaseValue !== undefined ? sim.portfolioBaseValue : (sim.baseValue || 0);
    const retPct = sim.portfolioReturnPct !== undefined ? sim.portfolioReturnPct : (sim.percentageImpact || 0);
    lines.push(`"R ${baseVal.toLocaleString()}","R ${postVal.toLocaleString()}","R ${zarImpact.toLocaleString()}","${retPct}%"`);
    lines.push("");

    lines.push(`"CONSTITUENT ETF SHOCK BREAKDOWN"`);
    lines.push(`"Ticker","Weight (%)","Asset Class","Shock Impact (%)","ZAR Value Change","Post-Shock Value"`);
    const constituents = sim.constituentImpacts || [];
    const constituentsList = Array.isArray(constituents) ? constituents : [];
    constituentsList.forEach(c => {
        const shockPct = c.shockPct !== undefined ? c.shockPct : (c.expectedChangePct || 0);
        const zarChange = c.impactZar !== undefined ? c.impactZar : (c.zarValueChange || 0);
        const postValEtf = c.valueAfter !== undefined ? c.valueAfter : (c.postShockValue || 0);
        lines.push(`"${c.ticker}","${c.weight}%","${c.assetClass || 'Equity'}","${shockPct}%","R ${zarChange.toLocaleString()}","R ${postValEtf.toLocaleString()}"`);
    });

    const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(lines.join("\r\n"));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", csvContent);
    downloadAnchor.setAttribute("download", `JSE_ETF_Stress_Test_${(sim.scenarioId || 'shock')}_${dateStr}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
}

if (typeof window !== "undefined") {
    window.MACRO_SCENARIOS = MACRO_SCENARIOS;
    window.HISTORICAL_CRISES = HISTORICAL_CRISES;
    window.runScenarioSimulation = runScenarioSimulation;
    window.simulateCustomStressTest = simulateCustomStressTest;
    window.exportScenarioAuditCsv = exportScenarioAuditCsv;
}
