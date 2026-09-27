/**
 * tests/phase3Intelligence.test.js
 * JSE ETF Investment Intelligence Platform — Phase 3 Core Intelligence Test Suite
 *
 * Programmatically validates:
 * 1. Black-Litterman Natural Language View Translator & Bayesian Parameter Builder (§20)
 * 2. 10-Regime Historical Stress Lab & Resilience Simulator (§23, §24)
 * 3. "What Changed?" Engine & Traceable Daily Briefing Attribution (§30)
 * 4. Statutory FAIS Disclaimers and Non-Forecast Compliance
 */

import assert from "node:assert";

// Polyfills for Node environment
if (typeof globalThis.localStorage === "undefined") {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}
if (typeof globalThis.sessionStorage === "undefined") {
    const sStore = new Map();
    globalThis.sessionStorage = {
        getItem: (k) => sStore.get(k) ?? null,
        setItem: (k, v) => sStore.set(k, String(v)),
        removeItem: (k) => sStore.delete(k),
        clear: () => sStore.clear()
    };
}
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}

// Import Phase 3 Modules
import { 
    PREDEFINED_MACRO_PROMPTS, 
    parseNaturalLanguageView, 
    buildBayesianInputsFromViews,
    solveBlackLittermanModel
} from "../js/modules/black-litterman.js";

import { 
    HISTORICAL_CRISES, 
    runScenarioSimulation, 
    run10RegimeStressTest 
} from "../js/modules/scenarios.js";

import { 
    computeWhatChanged, 
    renderWhatChangedCard, 
    REBALANCE_DRIFT_THRESHOLD 
} from "../js/modules/whatChangedEngine.js";

import { generateDailyBriefing } from "../js/modules/dailyBriefing.js";

let passCount = 0;
let failCount = 0;

function it(desc, fn) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${desc}`);
        passCount++;
    } catch (err) {
        console.error(`  ✗ [FAIL] ${desc}: ${err.message}`);
        failCount++;
    }
}

async function runPhase3IntelligenceSuite() {
    console.log("================================================================================");
    console.log("  JSE ETF INTELLIGENCE PLATFORM — PHASE 3 CORE INTELLIGENCE TEST SUITE");
    console.log("================================================================================");

    // ========================================================================
    // 1. BLACK-LITTERMAN NATURAL LANGUAGE LAYER & BAYESIAN MATRICES (§20)
    // ========================================================================
    console.log("\n--- 1. BLACK-LITTERMAN NATURAL LANGUAGE LAYER & BAYESIAN MODEL ---");

    it("Exports predefined macro prompt chips (count >= 7)", () => {
        assert(Array.isArray(PREDEFINED_MACRO_PROMPTS), "PREDEFINED_MACRO_PROMPTS is an array");
        assert(PREDEFINED_MACRO_PROMPTS.length >= 7, `Expected at least 7 macro prompts, found ${PREDEFINED_MACRO_PROMPTS.length}`);
    });

    it("Predefined macro prompt chips contain valid relative or absolute view schemas", () => {
        PREDEFINED_MACRO_PROMPTS.forEach(p => {
            assert(p.id && p.label && p.text && p.view, `Prompt ${p.id} has required top-level fields`);
            assert(p.view.type === "relative" || p.view.type === "absolute", `Prompt ${p.id} has valid view type`);
            assert(p.view.assetA, `Prompt ${p.id} has assetA`);
            assert(typeof p.view.returnVal === "number", `Prompt ${p.id} has numeric returnVal`);
            assert(typeof p.view.confidence === "number", `Prompt ${p.id} has numeric confidence`);
        });
    });

    it("Parses exact predefined macro prompt ID", () => {
        const parsed = parseNaturalLanguageView("macro_sa_vs_bonds");
        assert(parsed !== null, "Parsed predefined prompt successfully");
        assert.strictEqual(parsed.type, "relative");
        assert.strictEqual(parsed.assetA, "STX40");
        assert.strictEqual(parsed.assetB, "STXGVI");
        assert.strictEqual(parsed.returnVal, 0.035);
    });

    it("Parses natural language relative view: 'SA Equities will outperform SA Bonds by 3.5%'", () => {
        const parsed = parseNaturalLanguageView("SA Equities will outperform SA Bonds by 3.5%");
        assert(parsed !== null, "Parsed statement successfully");
        assert.strictEqual(parsed.type, "relative");
        assert.strictEqual(parsed.assetA, "STX40");
        assert.strictEqual(parsed.assetB, "STXGVI");
        assert.strictEqual(parsed.returnVal, 0.035);
    });

    it("Parses natural language macro phrase: 'Rand weakens against USD'", () => {
        const parsed = parseNaturalLanguageView("Rand weakens against USD");
        assert(parsed !== null, "Parsed Rand weakness view");
        assert.strictEqual(parsed.type, "relative");
        assert.strictEqual(parsed.assetA, "SYG500");
        assert.strictEqual(parsed.assetB, "STX40");
        assert(parsed.returnVal > 0, "Positive outperformance expected for offshore in ZAR terms");
    });

    it("Parses natural language absolute return view: 'Satrix Resources expected return is 14.0%'", () => {
        const parsed = parseNaturalLanguageView("Satrix Resources expected return is 14.0%");
        assert(parsed !== null, "Parsed resource view");
        assert.strictEqual(parsed.type, "absolute");
        assert.strictEqual(parsed.assetA, "STXRES");
        assert.strictEqual(parsed.assetB, null);
        assert.strictEqual(parsed.returnVal, 0.14);
    });

    it("Parses thematic tech outperformance: 'Sygnia 4IR will beat Top 40 by 5.5% with high confidence'", () => {
        const parsed = parseNaturalLanguageView("Sygnia 4IR will beat Top 40 by 5.5% with high confidence");
        assert(parsed !== null, "Parsed 4IR outperformance view");
        assert.strictEqual(parsed.type, "relative");
        assert.strictEqual(parsed.assetA, "SYG4IR");
        assert.strictEqual(parsed.assetB, "STX40");
        assert.strictEqual(parsed.returnVal, 0.055);
        assert(parsed.confidence >= 0.85, "High confidence flag detected and applied");
    });

    it("Builds quantitative Bayesian inputs (P, Q, Omega, Pi) correctly", () => {
        const tickers = ["STX40", "SYG500", "STXRES", "GLD"];
        const N = tickers.length;
        // Mock diagonal/block covariance matrix
        const Sigma = [
            [0.032, 0.012, 0.018, 0.002],
            [0.012, 0.028, 0.010, 0.004],
            [0.018, 0.010, 0.065, 0.006],
            [0.002, 0.004, 0.006, 0.025]
        ];

        const views = [
            { type: "relative", assetA: "SYG500", assetB: "STX40", returnVal: 0.04, confidence: 0.80, active: true, desc: "SYG500 > STX40" },
            { type: "absolute", assetA: "GLD", assetB: null, returnVal: 0.12, confidence: 0.75, active: true, desc: "GLD 12%" }
        ];

        const bayes = buildBayesianInputsFromViews(views, tickers, Sigma, 0.05, 2.5);
        assert.strictEqual(bayes.N, 4, "N equals ticker universe length");
        assert.strictEqual(bayes.K, 2, "K equals active views count");
        assert.strictEqual(bayes.P.length, 2, "P matrix rows equal K");
        assert.strictEqual(bayes.P[0].length, 4, "P matrix columns equal N");

        // Verify Pick Matrix P entries
        // View 1: SYG500 (index 1) = +1, STX40 (index 0) = -1
        assert.strictEqual(bayes.P[0][1], 1.0);
        assert.strictEqual(bayes.P[0][0], -1.0);
        assert.strictEqual(bayes.P[0][2], 0.0);

        // View 2: GLD (index 3) = +1
        assert.strictEqual(bayes.P[1][3], 1.0);
        assert.strictEqual(bayes.P[1][0], 0.0);

        // Verify Q vector
        assert.strictEqual(bayes.Q[0][0], 0.04);
        assert.strictEqual(bayes.Q[1][0], 0.12);

        // Verify Omega is diagonal with positive uncertainty
        assert(bayes.Omega[0][0] > 0, "Omega[0][0] variance is positive");
        assert(bayes.Omega[1][1] > 0, "Omega[1][1] variance is positive");
        assert.strictEqual(bayes.Omega[0][1], 0, "Omega off-diagonal is zero");

        // Verify Implied Equilibrium Pi length
        assert.strictEqual(bayes.Pi.length, 4);
    });

    it("Solves Black-Litterman model with mock history producing valid posterior weights", () => {
        // Construct mock ETF objects with synthetic history
        const mockEtfs = [
            { ticker: "STX40", history: Array.from({ length: 50 }, (_, i) => 80 + i * 0.15) },
            { ticker: "SYG500", history: Array.from({ length: 50 }, (_, i) => 90 + i * 0.22) },
            { ticker: "SYG4IR", history: Array.from({ length: 50 }, (_, i) => 45 + i * 0.18) },
            { ticker: "STXRES", history: Array.from({ length: 50 }, (_, i) => 60 + i * 0.10) },
            { ticker: "STXIND", history: Array.from({ length: 50 }, (_, i) => 70 + i * 0.12) },
            { ticker: "GLD", history: Array.from({ length: 50 }, (_, i) => 380 + i * 0.40) },
            { ticker: "STXDIV", history: Array.from({ length: 50 }, (_, i) => 18 + i * 0.03) },
            { ticker: "STXTRA", history: Array.from({ length: 50 }, (_, i) => 12 + i * 0.02) }
        ];

        const blResult = solveBlackLittermanModel(mockEtfs);
        assert(blResult !== null, "BL solver executed successfully");
        assert(Array.isArray(blResult.posteriorWeights), "Posterior weights returned");
        const weightSum = blResult.posteriorWeights.reduce((s, w) => s + w, 0);
        assert(Math.abs(weightSum - 1.0) < 1e-4, `Posterior weights sum to 100% (sum: ${weightSum})`);
        assert(typeof blResult.blExpReturn === "number", "Computed portfolio expected return");
        assert(typeof blResult.blVol === "number", "Computed portfolio volatility");
        assert(typeof blResult.blSharpe === "number", "Computed portfolio Sharpe ratio");
    });

    // ========================================================================
    // 2. 10-REGIME HISTORICAL STRESS LAB (§23, §24)
    // ========================================================================
    console.log("\n--- 2. 10-REGIME HISTORICAL STRESS LAB & RESILIENCE SIMULATOR ---");

    it("Contains exactly 10 comprehensive historical crisis regimes", () => {
        assert(Array.isArray(HISTORICAL_CRISES), "HISTORICAL_CRISES is an array");
        assert.strictEqual(HISTORICAL_CRISES.length, 10, `Expected 10 historical regimes, found ${HISTORICAL_CRISES.length}`);
    });

    it("Verifies required 10 South African and global historical regimes are all present", () => {
        const requiredRegimeIds = [
            "crisis_gfc_2008",
            "crisis_nenegate_2015",
            "crisis_em_contagion_2018",
            "crisis_covid_2020",
            "crisis_commodity_supercycle_2021",
            "crisis_rate_shock_2022",
            "crisis_loadshedding_2023",
            "crisis_election_gnu_2024",
            "crisis_ai_capex_2025",
            "crisis_stagflation_squeeze"
        ];

        requiredRegimeIds.forEach(id => {
            const found = HISTORICAL_CRISES.find(r => r.id === id);
            assert(found !== undefined, `Regime '${id}' is defined in HISTORICAL_CRISES`);
            assert(found.name && found.period && found.description && found.shocks, `Regime '${id}' has complete metadata`);
            assert(typeof found.recoveryMonths === "number", `Regime '${id}' specifies recovery duration`);
        });
    });

    it("Runs single scenario simulation for 2015 Nenegate with offshore currency buffer", () => {
        const testAlloc = { "STX40": 50, "SYG500": 30, "STXGVI": 20 };
        const sim = runScenarioSimulation("crisis_nenegate_2015", testAlloc, 1000000);
        assert(sim !== null, "Simulation returned valid result");
        assert.strictEqual(sim.scenarioType, "historical");
        assert.strictEqual(sim.portfolioBaseValue, 1000000);
        assert(typeof sim.totalImpactZar === "number", "Computes total impact in ZAR");
        assert(typeof sim.portfolioReturnPct === "number", "Computes portfolio return percentage");
        assert(Array.isArray(sim.constituentImpacts), "Constituent breakdown provided");

        // Verify offshore SYG500 had positive shock due to ZAR depreciation (+15%)
        const syg500Impact = sim.constituentImpacts.find(c => c.ticker === "SYG500");
        assert(syg500Impact && syg500Impact.shockPct > 0, "Offshore SYG500 protected portfolio during Nenegate ZAR shock");
    });

    it("Runs 10-Regime Stress Test producing full comparative resilience metrics", () => {
        const portfolioAlloc = { "STX40": 40, "SYG500": 30, "STXGVI": 20, "GLD": 10 };
        const labReport = run10RegimeStressTest(portfolioAlloc, 500000);

        assert(labReport !== null, "Lab report generated");
        assert.strictEqual(labReport.regimeCount, 10, "Evaluated exactly 10 regimes");
        assert.strictEqual(labReport.portfolioBaseValue, 500000);
        assert(typeof labReport.averageReturnPct === "number", "Calculated average regime return");
        assert(labReport.worstCase && labReport.worstCase.regimeId, "Identified worst-case regime");
        assert(labReport.bestCase && labReport.bestCase.regimeId, "Identified best-case regime");
        assert(labReport.resilienceScore >= 0 && labReport.resilienceScore <= 100, `Resilience score is in [0, 100]: ${labReport.resilienceScore}`);
        assert(["HIGH", "MODERATE", "VULNERABLE"].includes(labReport.resilienceRating), `Valid resilience rating: ${labReport.resilienceRating}`);
        assert(labReport.statutoryFaisDisclaimer.includes("Statutory FAIS Disclosure"), "Contains statutory FAIS disclaimer");

        // Verify each regime in report identifies best shock absorber and worst detractor
        labReport.regimeResults.forEach(r => {
            assert(r.id && r.name, "Regime result has identity");
            assert(typeof r.portfolioReturnPct === "number", "Regime result has return percentage");
            assert(r.bestShockAbsorber !== null, "Identified best shock-absorbing constituent");
            assert(r.worstDetractor !== null, "Identified worst detractor constituent");
        });
    });

    // ========================================================================
    // 3. "WHAT CHANGED?" ENGINE & DAILY MORNING BRIEFING (§30)
    // ========================================================================
    console.log("\n--- 3. 'WHAT CHANGED?' ENGINE & DAILY MORNING BRIEFING ATTRIBUTION ---");

    it("Computes overnight 'What Changed?' intelligence for an active portfolio", () => {
        const portfolioAlloc = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
        const changeReport = computeWhatChanged(portfolioAlloc, 500000);

        assert(changeReport !== null, "What Changed report generated");
        assert.strictEqual(changeReport.portfolioCapital, 500000);
        assert(typeof changeReport.totalNetReturnPct === "number", "Calculates net return %");
        assert(typeof changeReport.totalNetImpactZar === "number", "Calculates net ZAR impact");
        assert(Array.isArray(changeReport.constituentChanges), "Constituent changes list returned");
        assert.strictEqual(changeReport.constituentChanges.length, 4, "All 4 holdings evaluated");

        // Verify data provenance is attached to every constituent
        changeReport.constituentChanges.forEach(c => {
            assert(c.provenance && c.provenance.includes("JSE Official EOD"), "Every holding change has verifiable data provenance");
            assert(typeof c.portfolioImpactBps === "number", "Holding specifies exact basis point impact");
        });
    });

    it("Tracks allocation drift and checks against the ±5.0% threshold", () => {
        const balancedAlloc = { "STX40": 50, "SYG500": 50 };
        const report = computeWhatChanged(balancedAlloc, 200000, { driftThreshold: 5.0 });

        assert.strictEqual(report.driftThreshold, 5.0);
        assert(typeof report.maxDriftPct === "number", "Computes maximum absolute drift %");
        assert(Array.isArray(report.driftItems), "Returns drift analysis items");
        report.driftItems.forEach(d => {
            assert(typeof d.targetWeight === "number");
            assert(typeof d.actualWeight === "number");
            assert(typeof d.driftPct === "number");
            assert(["OVERWEIGHT", "UNDERWEIGHT", "BALANCED"].includes(d.direction));
        });
    });

    it("Calculates FX translation attribution on offshore holdings", () => {
        const offshoreAlloc = { "STX40": 40, "SYG500": 60 };
        const report = computeWhatChanged(offshoreAlloc, 500000);

        assert(Array.isArray(report.fxImpacts), "Returns FX impact array");
        const sygFx = report.fxImpacts.find(f => f.ticker === "SYG500");
        assert(sygFx !== undefined, "Offshore SYG500 has dedicated FX attribution");
        assert.strictEqual(sygFx.fxCurrency, "USD/ZAR");
        assert(sygFx.provenance.includes("SARB Official FX Fixing"), "FX provenance cited");
    });

    it("Generates executive briefing highlights with provenance citations", () => {
        const portfolioAlloc = { "STX40": 40, "SYG500": 30, "STXRES": 20, "GLD": 10 };
        const report = computeWhatChanged(portfolioAlloc, 500000);

        assert(Array.isArray(report.keyHighlights), "Returns key highlights");
        assert(report.keyHighlights.length > 0, "Generates at least one highlight");
        report.keyHighlights.forEach(h => {
            assert(h.type && h.badge && h.title && h.description && h.provenance, "Highlight has complete schema");
        });
    });

    it("Renders 'What Changed?' HTML card with statutory FAIS disclosure", () => {
        const report = computeWhatChanged({ "STX40": 50, "SYG500": 50 }, 500000);
        const cardHtml = renderWhatChangedCard(report);

        assert(typeof cardHtml === "string", "Rendered HTML string");
        assert(cardHtml.includes("What Changed Since Last Close?"), "Contains card heading");
        assert(cardHtml.includes("Section 30"), "Cites Section 30 specification");
        assert(cardHtml.includes("Statutory FAIS Disclosure"), "Contains statutory FAIS disclaimer");
    });

    it("Daily Briefing includes 'What Changed?' intelligence seamlessly", () => {
        const briefing = generateDailyBriefing();
        assert(briefing.whatChanged !== undefined, "Daily briefing incorporates What Changed report");
        assert(typeof briefing.whatChanged.totalNetReturnPct === "number", "Briefing provides session net return %");
        assert(Array.isArray(briefing.whatChanged.keyHighlights), "Briefing includes traceable highlights");
    });

    // Summary
    console.log("================================================================================");
    console.log(`  PHASE 3 INTELLIGENCE TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`);
    console.log("================================================================================");

    if (failCount > 0) {
        process.exit(1);
    }
}

runPhase3IntelligenceSuite();
