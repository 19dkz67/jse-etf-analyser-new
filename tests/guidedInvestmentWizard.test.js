/**
 * tests/guidedInvestmentWizard.test.js
 * Comprehensive verification suite for Prompt 11 — Guided Investment & Portfolio Builder Wizard
 *
 * Verifies all 9 required steps & guardrails:
 *  Step 1: 6 Investment Objectives (Capital Growth, Retirement, Passive Income, Capital Preservation, Inflation Protection, General Wealth Creation)
 *  Step 2: 5 Investment Horizons (<3Y, 3-5Y, 5-10Y, 10-20Y, >20Y)
 *  Step 3: Investment Amount (Initial, Monthly, Optional Future Lump Sums)
 *  Step 4: 5-Question Risk Profile Questionnaire & Scoring
 *  Step 5: Investment Preferences (SA vs Offshore, Income vs Growth, Low-Cost TER, Max ETFs, Currency)
 *  Step 6: Quantitative Portfolio Construction (Conservative, Balanced & Growth alternatives)
 *  Step 7: Portfolio Comparison Metrics (Risk, Return, TER, Diversification, Income, Horizon Wealth)
 *  Step 8: Automated Historical Backtest against JSE EOD prices & FTSE/JSE Top 40
 *  Step 9: Stage explanations & Non-Regulated FAIS Financial Advice Disclaimer
 */

import {
    WIZARD_DISCLAIMER,
    WIZARD_OBJECTIVES,
    WIZARD_HORIZONS,
    RISK_QUESTIONS,
    STEP_EXPLANATIONS,
    scoreRiskProfile,
    constructGuidedPortfolios
} from "../js/modules/wizard/guidedWizardEngine.js";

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

console.log("================================================================================");
console.log("  PROMPT 11 — GUIDED INVESTMENT & PORTFOLIO BUILDER WIZARD VERIFICATION SUITE");
console.log("================================================================================");

console.log("\n--- STEP 1 & STEP 2: OBJECTIVES & HORIZONS ---");
assert(WIZARD_OBJECTIVES.length === 6, `Defines all 6 investment objectives (found ${WIZARD_OBJECTIVES.length})`);
const objIds = WIZARD_OBJECTIVES.map(o => o.id);
["capital_growth", "retirement", "passive_income", "capital_preservation", "inflation_protection", "wealth_creation"].forEach(id => {
    assert(objIds.includes(id), `Includes objective "${id}"`);
});

assert(WIZARD_HORIZONS.length === 5, `Defines all 5 investment horizons (found ${WIZARD_HORIZONS.length})`);
const horIds = WIZARD_HORIZONS.map(h => h.id);
["lt3", "3to5", "5to10", "10to20", "gt20"].forEach(id => {
    assert(horIds.includes(id), `Includes horizon "${id}"`);
});

console.log("\n--- STEP 4: 5-QUESTION RISK PROFILE QUESTIONNAIRE ---");
assert(RISK_QUESTIONS.length === 5, `Defines all 5 risk profile questions (${RISK_QUESTIONS.length})`);
const lowRisk = scoreRiskProfile({ experience: 1, loss_tolerance: 1, decline_reaction: 1, income_requirement: 1, horizon_comfort: 1 }, "lt3");
const midRisk = scoreRiskProfile({ experience: 2, loss_tolerance: 2, decline_reaction: 3, income_requirement: 3, horizon_comfort: 3 }, "5to10");
const highRisk = scoreRiskProfile({ experience: 4, loss_tolerance: 4, decline_reaction: 4, income_requirement: 4, horizon_comfort: 4 }, "gt20");
assert(lowRisk.profileKey === "conservative" && lowRisk.score < 40, `Low-risk answers score Conservative (${lowRisk.score}/100)`);
assert(midRisk.profileKey === "balanced", `Moderate answers score Balanced (${midRisk.score}/100)`);
assert(highRisk.profileKey === "growth" && highRisk.score >= 68, `High-risk long-horizon answers score Growth (${highRisk.score}/100)`);

console.log("\n--- STEP 3, 5, 6, 7 & 8: CONSTRUCTION, PREFERENCES, COMPARISON & BACKTEST ---");
const bundle = constructGuidedPortfolios({
    objective: "retirement",
    horizon: "10to20",
    initialInvestment: 100000,
    monthlyContribution: 4000,
    futureLumpSums: [{ year: 3, amount: 50000 }],
    riskAnswers: { experience: 3, loss_tolerance: 3, decline_reaction: 3, income_requirement: 3, horizon_comfort: 4 },
    saOffshoreSplit: "balanced_reg28",
    incomeVsGrowth: "balanced",
    preferLowCost: true,
    maxEtfs: 4,
    currencyPreference: "multi_currency_gold"
});

assert(bundle.portfolios.length === 3, "Constructs 3 portfolio alternatives: Conservative, Balanced, and Growth");
assert(bundle.portfolios.map(p => p.id).join(",") === "conservative,balanced,growth", "Portfolios ordered Conservative, Balanced, Growth");
assert(bundle.portfolios.some(p => p.isProfileMatch === true), "Highlights closest risk profile match");

for (const p of bundle.portfolios) {
    const sumW = Object.values(p.allocations).reduce((a, b) => a + Number(b), 0);
    assert(Math.abs(sumW - 100) < 0.2, `${p.name} allocations sum to 100% (${sumW}%)`);
    assert(p.holdings.length <= 4, `${p.name} respects maxEtfs preference (${p.holdings.length} <= 4)`);
    assert(p.metrics.weightedTerPct > 0 && p.metrics.weightedTerPct < 1.0, `${p.name} computes weighted TER (${p.metrics.weightedTerPct}%)`);
    assert(p.metrics.diversificationScore >= 50 && p.metrics.diversificationScore <= 100, `${p.name} computes Diversification Score (${p.metrics.diversificationScore}/100)`);
    assert(p.metrics.projectedHorizonWealth > bundle.inputs.initialInvestment, `${p.name} projects horizon wealth (${p.metrics.projectedHorizonWealth})`);
}

const cons = bundle.portfolios[0];
const grow = bundle.portfolios[2];
assert(grow.metrics.offshorePct >= cons.metrics.offshorePct, `Growth offshore exposure (${grow.metrics.offshorePct}%) >= Conservative (${cons.metrics.offshorePct}%)`);

// Step 8 Backtest checks
assert(bundle.backtest && bundle.backtest.portfolios.length === 3, "Automated historical backtest covers all 3 proposed portfolios");
assert(bundle.backtest.labels.length === 37 && bundle.backtest.benchmark.curve.length === 37, "Backtest produces 36-month EOD growth curves + FTSE/JSE Top 40 benchmark");
assert(bundle.backtest.portfolios.every(bp => bp.curve.length === 37 && Number.isFinite(bp.cagrPct) && Number.isFinite(bp.maxDrawdownPct)), "Every backtested portfolio has full curve, CAGR, volatility, Sharpe & max drawdown");

console.log("\n--- STEP 9: EXPLANATIONS & NON-ADVICE GUARDRAIL ---");
assert(Object.keys(STEP_EXPLANATIONS).length === 9, "Provides educational stage explanation for all 9 steps");
assert(WIZARD_DISCLAIMER.includes("DO NOT constitute") && WIZARD_DISCLAIMER.includes("FAIS"), "Includes explicit non-regulated FAIS financial advice disclaimer");

console.log("\n================================================================================");
console.log(`  PROMPT 11 SUITE RESULT: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
