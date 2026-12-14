/**
 * tests/portfolioDoctor.test.js
 * Comprehensive verification suite for Prompt 03 — Intelligent Portfolio Doctor
 *
 * Tests all 7 required diagnostic dimensions:
 *   1. Concentration Risk (companies, sectors, ETFs, effective underlying holdings 1/HHI)
 *   2. Duplication Risk (overlapping ETF pairs, combined company/sector/geo exposure, % duplicated)
 *   3. Currency Risk (direct vs indirect ZAR, USD/EUR/GBP/Gold/Other FX, ZAR appreciation & depreciation shocks)
 *   4. Cost Analysis (weighted TER, annual Rand cost, comparison vs lower-cost JSE peers)
 *   5. Performance Analysis (per-ETF vs benchmark, consistent underperformers, volatility, rolling 12M returns)
 *   6. Risk Analysis (volatility, Sharpe, Sortino, max drawdown, downside deviation, VaR, correlation concentration)
 *   7. Actionable Recommendations, Scenario Before/After Deltas, Non-Destructive Simulation Isolation & FAIS Guardrail
 */

import {
    runComprehensivePortfolioDoctor,
    diagnosePortfolio,
    collectDiagnosablePortfolios,
    createDoctorSimulation,
    getDoctorSimulations,
    deleteDoctorSimulation,
    DOCTOR_REGULATORY_DISCLAIMER
} from "../js/modules/portfolioDoctor.js";
import { state } from "../js/core/state.js";

// Mock localStorage for Node environment
if (typeof globalThis.localStorage === "undefined") {
    const memStore = {};
    globalThis.localStorage = {
        getItem: (k) => (k in memStore ? memStore[k] : null),
        setItem: (k, v) => { memStore[k] = String(v); },
        removeItem: (k) => { delete memStore[k]; },
        clear: () => { Object.keys(memStore).forEach(k => delete memStore[k]); }
    };
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`  ✓ [PASS] ${message}`);
        passed++;
    } else {
        console.error(`  ✗ [FAIL] ${message}`);
        failed++;
    }
}

// Deterministic synthetic 3-year daily price series generator (760 trading days)
function makePriceSeries(startPrice, annualDrift, annualVol, seed = 1) {
    const prices = [startPrice];
    let s = seed;
    const dt = 1 / 250;
    for (let i = 1; i < 760; i++) {
        // Deterministic LCG pseudo-normal
        s = (s * 1664525 + 1013904223) % 4294967296;
        const u1 = (s / 4294967296) || 0.5;
        s = (s * 1664525 + 1013904223) % 4294967296;
        const u2 = (s / 4294967296) || 0.5;
        const z = Math.sqrt(-2 * Math.log(Math.max(1e-6, u1))) * Math.cos(2 * Math.PI * u2);
        const dailyRet = (annualDrift - 0.5 * annualVol * annualVol) * dt + annualVol * Math.sqrt(dt) * z;
        prices.push(Number((prices[i - 1] * Math.exp(dailyRet)).toFixed(4)));
    }
    return prices;
}

const sharedUsFactor = makePriceSeries(100, 0.16, 0.17, 42);
const syg500History = sharedUsFactor.map((p, i) => Number((p * (1 + 0.0001 * Math.sin(i))).toFixed(4)));
const csp500History = sharedUsFactor.map((p, i) => Number((p * (1 - 0.0002 * i / 760)).toFixed(4))); // slightly higher fee lag
const stx40History = makePriceSeries(75, 0.12, 0.16, 7);
const stxwdmHistory = makePriceSeries(80, 0.15, 0.15, 19);
const stxgviHistory = makePriceSeries(90, 0.095, 0.06, 99);
const gldHistory = makePriceSeries(300, 0.14, 0.13, 13);
const laggingThemeHistory = syg500History.map((p, i) => Number((p * 0.5 * Math.pow(0.92, i / 250)).toFixed(4))); // deterministic -8% p.a. lag vs S&P 500

const mockEtfs = [
    {
        ticker: "SYG500", name: "Sygnia Itrix S&P 500 ETF", assetClass: "Global Equity", geography: "United States",
        ter: 0.20, price: 112.5, r250: 18.2, volatility: 16.8, history: syg500History,
        holdings: [
            { name: "Apple Inc", weight: 7.2 }, { name: "Microsoft Corp", weight: 6.9 }, { name: "NVIDIA Corp", weight: 6.4 },
            { name: "Amazon.com Inc", weight: 3.8 }, { name: "Meta Platforms", weight: 2.5 }
        ]
    },
    {
        ticker: "CSP500", name: "1nvest S&P 500 Index Feeder ETF", assetClass: "Global Equity", geography: "United States",
        ter: 0.27, price: 420.0, r250: 17.5, volatility: 17.0, history: csp500History,
        holdings: [
            { name: "Apple Inc", weight: 7.1 }, { name: "Microsoft Corp", weight: 6.8 }, { name: "NVIDIA Corp", weight: 6.3 },
            { name: "Amazon.com Inc", weight: 3.7 }, { name: "Meta Platforms", weight: 2.4 }
        ]
    },
    {
        ticker: "STX500", name: "Satrix S&P 500 Feeder ETF", assetClass: "Global Equity", geography: "United States",
        ter: 0.15, price: 98.0, r250: 18.5, volatility: 16.7, history: syg500History,
        holdings: [
            { name: "Apple Inc", weight: 7.2 }, { name: "Microsoft Corp", weight: 6.9 }, { name: "NVIDIA Corp", weight: 6.4 }
        ]
    },
    {
        ticker: "STX40", name: "Satrix 40 ETF", assetClass: "SA Equity", geography: "South Africa",
        ter: 0.10, price: 78.4, r250: 13.0, volatility: 15.8, history: stx40History,
        holdings: [
            { name: "Naspers Ltd", weight: 12.5 }, { name: "FirstRand Ltd", weight: 7.4 }, { name: "Standard Bank Group", weight: 5.8 },
            { name: "Gold Fields Ltd", weight: 4.9 }, { name: "Prosus NV", weight: 4.5 }
        ]
    },
    {
        ticker: "STXWDM", name: "Satrix MSCI World ETF", assetClass: "Global Equity", geography: "Global",
        ter: 0.35, price: 94.0, r250: 16.4, volatility: 15.0, history: stxwdmHistory,
        holdings: [
            { name: "Apple Inc", weight: 4.8 }, { name: "Microsoft Corp", weight: 4.5 }, { name: "NVIDIA Corp", weight: 4.1 }
        ]
    },
    {
        ticker: "STXGVI", name: "Satrix GOVI ETF", assetClass: "Fixed Income", geography: "South Africa",
        ter: 0.25, price: 92.0, r250: 10.2, volatility: 6.1, history: stxgviHistory,
        holdings: [{ name: "RSA R2030 Bond", weight: 15.0 }, { name: "RSA R2035 Bond", weight: 14.0 }]
    },
    {
        ticker: "GLD", name: "NewGold ETF", assetClass: "Commodities", geography: "Global",
        ter: 0.30, price: 385.0, r250: 15.0, volatility: 13.0, history: gldHistory,
        holdings: [{ name: "Physical Gold Bullion", weight: 100.0 }]
    },
    {
        ticker: "SYG4IR", name: "Sygnia Itrix 4th Industrial Revolution Global Equity ETF", assetClass: "Global Equity", geography: "United States",
        ter: 0.58, price: 54.0, r250: 1.5, volatility: 26.0, history: laggingThemeHistory,
        holdings: [
            { name: "NVIDIA Corp", weight: 5.2 }, { name: "Tesla Inc", weight: 4.1 }, { name: "Apple Inc", weight: 3.1 }
        ]
    }
];

state.etfs = mockEtfs;

console.log("================================================================================");
console.log("  PROMPT 03 — INTELLIGENT PORTFOLIO DOCTOR VERIFICATION SUITE");
console.log("================================================================================");

// Portfolio with deliberate issues across all 7 dimensions:
// High ETF concentration (SYG500 45%), duplicate S&P 500 (SYG500 + CSP500), high-fee underperformer (SYG4IR), high offshore tilt
const diagPortfolio = {
    SYG500: 45,
    CSP500: 25,
    SYG4IR: 15,
    STX40: 15
};

const report = runComprehensivePortfolioDoctor(diagPortfolio, {
    portfolioId: "builder:test-1",
    portfolioName: "Concentrated Tech & US Builder Portfolio",
    portfolioSource: "builder",
    capitalZar: 500000,
    allEtfs: mockEtfs
});

console.log("\n--- 1. CONCENTRATION RISK ---");
assert(!report.isEmpty, "Comprehensive diagnostic report runs cleanly on active portfolio");
assert(report.dimensions.concentration.excessiveEtfs.some(e => e.ticker === "SYG500"), "Flags excessive individual ETF concentration (SYG500 = 45% > 35%)");
assert(report.dimensions.concentration.topCompanies.length >= 5, "Computes individual look-through company exposures");
assert(report.dimensions.concentration.sectors.length >= 3, "Computes sector concentration breakdown");
assert(report.dimensions.concentration.effectiveUnderlyingHoldings > 1, `Computes effective number of underlying holdings (${report.dimensions.concentration.effectiveUnderlyingHoldings})`);

console.log("\n--- 2. DUPLICATION RISK ---");
assert(report.dimensions.duplication.overlappingPairs.some(p => (p.etfA === "SYG500" && p.etfB === "CSP500") || (p.etfA === "CSP500" && p.etfB === "SYG500")), "Identifies overlapping ETFs holding the same companies (SYG500 & CSP500)");
assert(report.dimensions.duplication.duplicatedCompanies.some(c => c.name.includes("Apple") || c.name.includes("NVIDIA")), "Calculates combined effective exposure to duplicated companies");
assert(report.dimensions.duplication.duplicatedGeographies.some(g => g.geography === "United States"), "Identifies duplicated geographic exposure (United States)");
assert(report.dimensions.duplication.duplicatedSectors.length > 0, "Identifies duplicated sector exposure");
assert(report.dimensions.duplication.effectiveDuplicatedPct > 20, `Quantifies % of portfolio effectively invested in same underlying assets (${report.dimensions.duplication.effectiveDuplicatedPct}%)`);

console.log("\n--- 3. CURRENCY RISK ---");
const fx = report.dimensions.currency;
assert(fx.directZarPct > 0 && fx.indirectZarRandHedgePct > 0, `Separates Direct ZAR (${fx.directZarPct}%) and Indirect Rand-Hedge ZAR (${fx.indirectZarRandHedgePct}%)`);
assert(fx.usdPct >= 75, `Computes USD exposure accurately (${fx.usdPct}%)`);
assert(fx.randShockScenarios.length === 4, "Computes Rand appreciation (+10%, +20%) and depreciation (-10%, -20%) scenarios");
const appShock = fx.randShockScenarios.find(s => s.direction === "Appreciation" && s.fxMovePct === 10);
const depShock = fx.randShockScenarios.find(s => s.direction === "Depreciation" && s.fxMovePct === -10);
assert(appShock && appShock.estimatedPortfolioImpactPct < 0 && appShock.estimatedZarDelta < 0, `Rand appreciation reduces ZAR value of USD-heavy portfolio (${appShock.estimatedPortfolioImpactPct}%)`);
assert(depShock && depShock.estimatedPortfolioImpactPct > 0 && depShock.estimatedZarDelta > 0, `Rand depreciation increases ZAR value of USD-heavy portfolio (+${depShock.estimatedPortfolioImpactPct}%)`);

console.log("\n--- 4. COST ANALYSIS ---");
const cost = report.dimensions.cost;
assert(Math.abs(cost.weightedTerPct - 0.26) <= 0.03, `Computes weighted portfolio TER accurately (${cost.weightedTerPct}%)`);
assert(cost.annualCostZar > 1000, `Estimates annual management cost in Rands (R ${cost.annualCostZar}/yr on R 500,000)`);
assert(cost.alternativeComparisons.length >= 2, `Identifies lower-cost JSE alternatives (found ${cost.alternativeComparisons.length}: e.g. ${cost.alternativeComparisons[0]?.currentTicker} -> ${cost.alternativeComparisons[0]?.alternativeTicker})`);
assert(cost.totalAnnualSavingsZar > 0, `Quantifies annual Rand fee savings (R ${cost.totalAnnualSavingsZar}/yr)`);

console.log("\n--- 5. PERFORMANCE ANALYSIS ---");
const perf = report.dimensions.performance;
assert(perf.etfBenchmarks.length === 4, "Compares every held ETF against an appropriate category benchmark");
assert(perf.consistentlyUnderperforming.some(u => u.ticker === "SYG4IR"), "Identifies consistently underperforming holding (SYG4IR)");
assert(perf.rolling12M.windowCount > 400, `Computes rolling 12-month returns across ${perf.rolling12M.windowCount} windows (median ${perf.rolling12M.medianPct}%)`);

console.log("\n--- 6. RISK ANALYSIS & CORRELATION CONCENTRATION ---");
const risk = report.dimensions.risk;
assert(risk.annualizedVolatilityPct > 0 && Number.isFinite(risk.sharpeRatio) && Number.isFinite(risk.sortinoRatio), `Computes Volatility (${risk.annualizedVolatilityPct}%), Sharpe (${risk.sharpeRatio}), Sortino (${risk.sortinoRatio})`);
assert(risk.maxDrawdownPct < 0, `Computes negative Max Drawdown (${risk.maxDrawdownPct}%)`);
assert(risk.var95DailyPct < 0 && risk.downsideDeviationPct > 0, `Computes Downside Deviation (${risk.downsideDeviationPct}%) and 95% Daily VaR (${risk.var95DailyPct}%)`);
assert(risk.correlationConcentration.matrix.length === 4, "Builds full 4x4 pairwise return correlation matrix");
assert(risk.correlationConcentration.highCorrelationPairs.some(p => (p.etfA === "SYG500" && p.etfB === "CSP500") || (p.etfA === "CSP500" && p.etfB === "SYG500")), "Flags high correlation concentration between SYG500 and CSP500");

console.log("\n--- 7. RECOMMENDATIONS, SCENARIOS, NON-DESTRUCTIVE SIMULATION & GUARDRAILS ---");
const rec = report.dimensions.recommendations;
assert(rec.strengths.length > 0 && rec.weaknesses.length > 0, `Generates portfolio strengths (${rec.strengths.length}) and weaknesses (${rec.weaknesses.length})`);
assert(rec.concentrationWarnings.length > 0, "Generates concentration warnings with reasoning");
assert(rec.costSavingOpportunities.length > 0, "Generates cost-saving opportunities with reasoning");
assert(rec.diversificationOpportunities.length > 0, "Generates diversification opportunities with reasoning");
assert(rec.alternativeEtfCombinations.length > 0, "Generates potential alternative ETF combinations");
assert(rec.scenarios.length >= 2, `Generates ${rec.scenarios.length} concrete suggested allocation scenarios`);

const sc0 = rec.scenarios[0];
assert(sc0.existingAllocation && sc0.proposedAllocation && sc0.allocationDiffs.length > 0, "Each scenario shows existing vs proposed allocation");
assert(typeof sc0.terComparison.terDeltaBps === "number", "Each scenario shows expected TER difference");
assert(sc0.historicalRiskReturnComparison.isHistoricalBacktest === true && sc0.historicalRiskReturnComparison.notGuaranteed === true, "Each scenario shows historical risk/return differences explicitly labeled not guaranteed");
assert(typeof sc0.companyExposureChange.topCompanyDeltaPct === "number" && typeof sc0.companyExposureChange.effectiveHoldingsDelta === "number", "Each scenario shows change in underlying company exposure");
assert(typeof sc0.reasoning === "string" && sc0.reasoning.length > 20, "Each scenario explains the mathematical reasoning behind its observations");

// Verify NON-DESTRUCTIVE simulation isolation
state.customAllocations = { ...diagPortfolio };
const snapshotBefore = JSON.stringify(state.customAllocations);
const sim = createDoctorSimulation(diagPortfolio, sc0.proposedAllocation, {
    name: sc0.title,
    basePortfolioId: "builder:test-1",
    basePortfolioName: "Concentrated Tech & US Builder Portfolio",
    capitalZar: 500000,
    allEtfs: mockEtfs
});
assert(sim.isSimulationOnly === true && sim.mutatesActualPortfolio === false, "Simulation explicitly flagged as non-destructive separate simulation");
assert(JSON.stringify(state.customAllocations) === snapshotBefore, "Applying scenario to separate simulation leaves actual portfolio 100% untouched");
assert(getDoctorSimulations().some(s => s.simulationId === sim.simulationId), "Saved simulation is retrievable in isolated simulation sandbox");
deleteDoctorSimulation(sim.simulationId);

// Verify Portfolio Tracker discovery
globalThis.localStorage.setItem("tracker_transactions_guest", JSON.stringify([
    { ticker: "STX40", quantity: 100, price: 75, transaction_type: "BUY" },
    { ticker: "SYG500", quantity: 80, price: 110, transaction_type: "BUY" }
]));
const discovered = collectDiagnosablePortfolios({ allEtfs: mockEtfs });
assert(discovered.some(p => p.source === "tracker"), "Discovers and diagnoses imported/logged Portfolio Tracker holdings");
assert(discovered.some(p => p.source === "builder"), "Discovers and diagnoses Portfolio Builder portfolios");

// Verify Regulatory FAIS & Non-Guarantee Guardrail
assert(DOCTOR_REGULATORY_DISCLAIMER.includes("FAIS") && DOCTOR_REGULATORY_DISCLAIMER.includes("NOT guaranteed"), "Includes clear FAIS non-advice & non-guaranteed return disclosure");

// Verify legacy diagnosePortfolio backward compatibility
const legacyFindings = diagnosePortfolio(diagPortfolio, { allEtfs: mockEtfs });
assert(Array.isArray(legacyFindings) && legacyFindings.some(f => f.id === "duplicate_etf_exposure"), "Preserves full backward compatibility with diagnosePortfolio()");

console.log(`\n================================================================================`);
console.log(`  PORTFOLIO DOCTOR TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================================================\n`);

process.exit(failed > 0 ? 1 : 0);
