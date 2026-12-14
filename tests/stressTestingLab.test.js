/**
 * tests/stressTestingLab.test.js
 * Comprehensive verification suite for Prompt 05 — Advanced Scenario & Stress Testing Lab
 *
 * Tests all 7 scenario families, outputs, risk attribution, side-by-side comparison,
 * historical vs hypothetical provenance, and backward compatibility with scenarios.js.
 */

import {
    STRESS_LAB_CATEGORIES,
    STRESS_LAB_SCENARIOS,
    evaluateStressScenario,
    runCustomCombinedScenario,
    compareStressScenarios
} from "../js/modules/stressTestingLabEngine.js";
import { MACRO_SCENARIOS, HISTORICAL_CRISES, runScenarioSimulation } from "../js/modules/scenarios.js";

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

const mockEtfs = [
    { ticker: "STX40", name: "Satrix 40 ETF", assetClass: "SA Equity" },
    { ticker: "STXWDM", name: "Satrix MSCI World ETF", assetClass: "Global Equity" },
    { ticker: "SYG500", name: "Sygnia Itrix S&P 500 ETF", assetClass: "Global Equity" },
    { ticker: "STXNDQ", name: "Satrix Nasdaq 100 ETF", assetClass: "Global Equity" },
    { ticker: "STXEMG", name: "Satrix Emerging Markets ETF", assetClass: "Global Equity" },
    { ticker: "STXGVI", name: "Satrix GOVI Bond ETF", assetClass: "Fixed Income" },
    { ticker: "STXILB", name: "Satrix Inflation-Linked Bond ETF", assetClass: "Fixed Income" },
    { ticker: "STXPRO", name: "Satrix Property ETF", assetClass: "Real Estate" },
    { ticker: "GLD", name: "NewGold ETF", assetClass: "Commodities" },
    { ticker: "NGPLT", name: "NewPlat Platinum ETF", assetClass: "Commodities" },
    { ticker: "STXRES", name: "Satrix RESI Resources ETF", assetClass: "SA Equity" }
];

const balancedPort = {
    STX40: 25,
    STXWDM: 25,
    STXGVI: 20,
    STXPRO: 10,
    GLD: 10,
    NGPLT: 10
};

console.log("================================================================================");
console.log("  PROMPT 05 — ADVANCED SCENARIO & STRESS TESTING LAB VERIFICATION SUITE");
console.log("================================================================================");

console.log("\n--- 1. ALL 7 SCENARIO FAMILIES REGISTERED ---");
assert(STRESS_LAB_CATEGORIES.length === 7, "All 7 scenario categories registered");
const requiredIds = [
    "zar_app_5", "zar_app_10", "zar_app_15", "zar_dep_5", "zar_dep_10", "zar_dep_15",
    "sarb_hike_100", "sarb_hike_200", "sarb_hike_300", "sarb_cut_100", "sarb_cut_200", "sarb_cut_300",
    "cpi_6", "cpi_8", "cpi_10", "cpi_4", "cpi_3",
    "sa_eq_drop_10", "sa_eq_drop_20", "sa_eq_drop_30", "global_eq_drop_10", "global_eq_drop_20", "global_eq_drop_30",
    "tech_sector_correction", "em_selloff",
    "gold_up_15", "gold_down_15", "pgm_commodities_up_20", "pgm_commodities_down_25",
    "hist_gfc_2008", "hist_covid_2020", "hist_inflation_2022", "hist_zar_depreciation"
];
const missing = requiredIds.filter(id => !STRESS_LAB_SCENARIOS.some(s => s.id === id));
assert(missing.length === 0, `All 33 required scenarios across Categories 1–6 exist (missing: ${missing.join(", ") || "none"})`);

console.log("\n--- 2. RAND FX SCENARIOS (5/10/15% APPRECIATION & DEPRECIATION) ---");
const zarDep10 = evaluateStressScenario("zar_dep_10", balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
const zarApp10 = evaluateStressScenario("zar_app_10", balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
const stxwdmDep = zarDep10.etfContributions.find(e => e.ticker === "STXWDM");
const stxwdmApp = zarApp10.etfContributions.find(e => e.ticker === "STXWDM");
assert(stxwdmDep.etfShockPct > 5, `Offshore ETF (STXWDM) gains on 10% ZAR depreciation (+${stxwdmDep.etfShockPct}%)`);
assert(stxwdmApp.etfShockPct < -5, `Offshore ETF (STXWDM) drops on 10% ZAR appreciation (${stxwdmApp.etfShockPct}%)`);

console.log("\n--- 3. SARB INTEREST RATE SCENARIOS (+1/+2/+3%, -1/-2/-3%) ---");
const hike200 = evaluateStressScenario("sarb_hike_200", balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
const cut200 = evaluateStressScenario("sarb_cut_200", balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
const goviHike = hike200.etfContributions.find(e => e.ticker === "STXGVI");
const propHike = hike200.etfContributions.find(e => e.ticker === "STXPRO");
const goviCut = cut200.etfContributions.find(e => e.ticker === "STXGVI");
assert(goviHike.etfShockPct < -8 && propHike.etfShockPct < -10, `SARB +200 bps hike hits bonds (${goviHike.etfShockPct}%) and property (${propHike.etfShockPct}%)`);
assert(goviCut.etfShockPct > 8, `SARB -200 bps cut rallies bonds (+${goviCut.etfShockPct}%)`);

console.log("\n--- 4. INFLATION SCENARIOS (REAL PORTFOLIO RETURNS) ---");
const cpi10 = evaluateStressScenario("cpi_10", { STXGVI: 40, STXILB: 30, GLD: 30 }, { capitalZar: 500000, allEtfs: mockEtfs });
const cpi3 = evaluateStressScenario("cpi_3", { STXGVI: 40, STXILB: 30, GLD: 30 }, { capitalZar: 500000, allEtfs: mockEtfs });
assert(cpi10.afterScenario.cpiRatePct === 10 && cpi10.afterScenario.realReturnPct < cpi10.afterScenario.percentGainLoss, `10% CPI calculates real return (${cpi10.afterScenario.realReturnPct}%) strictly below nominal (${cpi10.afterScenario.percentGainLoss}%)`);
const ilb10 = cpi10.etfContributions.find(e => e.ticker === "STXILB");
const govi10 = cpi10.etfContributions.find(e => e.ticker === "STXGVI");
assert(ilb10.etfShockPct > govi10.etfShockPct, `ILBs (${ilb10.etfShockPct}%) significantly outperform nominal bonds (${govi10.etfShockPct}%) at 10% CPI`);
assert(cpi3.afterScenario.cpiRatePct === 3 && cpi3.afterScenario.realReturnPct > cpi10.afterScenario.realReturnPct, `3% CPI yields stronger real return (${cpi3.afterScenario.realReturnPct}%) than 10% CPI`);

console.log("\n--- 5. EQUITY MARKET & COMMODITY SCENARIOS ---");
const techCorr = evaluateStressScenario("tech_sector_correction", { STXNDQ: 50, STXGVI: 50 }, { capitalZar: 500000, allEtfs: mockEtfs });
assert(techCorr.etfContributions.find(e => e.ticker === "STXNDQ").etfShockPct < -25, "Technology correction severely impacts STXNDQ");
const emSell = evaluateStressScenario("em_selloff", { STXEMG: 50, SYG500: 50 }, { capitalZar: 500000, allEtfs: mockEtfs });
assert(emSell.etfContributions.find(e => e.ticker === "STXEMG").etfShockPct < -15, "EM sell-off severely impacts STXEMG");
const goldUp = evaluateStressScenario("gold_up_15", balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
const pgmDown = evaluateStressScenario("pgm_commodities_down_25", balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
assert(goldUp.etfContributions.find(e => e.ticker === "GLD").etfShockPct >= 15, `Gold +15% surges GLD (+${goldUp.etfContributions.find(e => e.ticker === "GLD").etfShockPct}%)`);
assert(pgmDown.etfContributions.find(e => e.ticker === "NGPLT").etfShockPct < -15, `PGM slump -25% hits NGPLT (${pgmDown.etfContributions.find(e => e.ticker === "NGPLT").etfShockPct}%)`);

console.log("\n--- 6. HISTORICAL CRISIS SCENARIOS & CONFIGURABLE SEVERITY ---");
const gfc100 = evaluateStressScenario("hist_gfc_2008", balancedPort, { capitalZar: 500000, severityScale: 1.0, allEtfs: mockEtfs });
const gfc50 = evaluateStressScenario("hist_gfc_2008", balancedPort, { capitalZar: 500000, severityScale: 0.5, allEtfs: mockEtfs });
assert(gfc100.provenance.observationType === "HISTORICAL_OBSERVATION" && gfc100.provenance.label === "Historical Observation", "Historical scenarios clearly labeled as Historical Observation");
assert(Math.abs(gfc50.afterScenario.percentGainLoss) < Math.abs(gfc100.afterScenario.percentGainLoss), `Configurable severity scale works (50%: ${gfc50.afterScenario.percentGainLoss}% vs 100%: ${gfc100.afterScenario.percentGainLoss}%)`);

console.log("\n--- 7. CUSTOM COMBINED SHOCKS, OUTPUTS, ATTRIBUTION & COMPARISON ---");
const customRes = runCustomCombinedScenario({
    name: "Stagflation + Weak ZAR + Global Correction",
    zarMovePct: -12,
    sarbRateBps: 200,
    cpiRatePct: 9.0,
    saEquityShockPct: -15,
    globalEquityShockPct: -15,
    goldShockPct: 15
}, balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });

assert(customRes.provenance.observationType === "CUSTOM_COMBINED_SIMULATION", "Custom combined scenario explicitly labeled");
assert(customRes.afterScenario.portfolioValueZar === 500000 + customRes.afterScenario.randProfitLoss, "Post-scenario value reconciles exactly with baseline + Rand P&L");
assert(customRes.etfContributions.length === 6, "Provides individual ETF contribution for every holding");
assert(customRes.assetClassContributions.length >= 4, "Provides aggregated asset-class contribution breakdown");
assert(customRes.riskAttribution.length >= 4, `Provides multi-factor risk attribution (${customRes.riskAttribution.length} active factors)`);
assert(customRes.baseline.portfolioValueZar === 500000 && customRes.afterScenario.deltaVsBaselineZar === customRes.afterScenario.randProfitLoss, "Compares cleanly against unchanged baseline");

const cmp = compareStressScenarios(["zar_dep_10", "sarb_hike_200", "global_eq_drop_20", "hist_gfc_2008"], balancedPort, { capitalZar: 500000, allEtfs: mockEtfs });
assert(cmp.scenarios.length === 4 && cmp.worstScenario && cmp.bestScenario, "Side-by-side scenario comparison ranks all scenarios cleanly");

console.log("\n--- 8. BACKWARD COMPATIBILITY WITH EXISTING scenarios.js ---");
assert(MACRO_SCENARIOS.length >= 10 && HISTORICAL_CRISES.length === 10, "Preserves exact legacy MACRO_SCENARIOS (>=10) and HISTORICAL_CRISES (10) catalogs");
const legacySim = runScenarioSimulation("sa_equity_crash", { STX40: 50, SYG500: 50 }, 500000);
assert(legacySim && legacySim.scenarioId === "sa_equity_crash", "Legacy runScenarioSimulation() continues working cleanly");

console.log(`\n================================================================================`);
console.log(`  STRESS TESTING LAB TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================================================\n`);

process.exit(failed > 0 ? 1 : 0);
