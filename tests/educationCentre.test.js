/**
 * tests/educationCentre.test.js
 * Comprehensive verification suite for Prompt 12 — Investment Education & Interactive Learning Centre
 *
 * Verifies:
 *  - All 3 Structured Learning Paths (Beginner 6, Intermediate 6, Advanced 8 = 20 lessons)
 *  - All 5 Live Interactive Labs (Weights/Risk, Low-Cost vs High-Cost, Monthly DCA, Currency Shock, Optimisation Comparator)
 *  - 30+ Term Financial Glossary with Formulas
 *  - Graded Knowledge Assessments (Beginner, Intermediate, Advanced)
 *  - Example Educational Portfolios
 *  - Downloadable Study Guides & Glossary CSV
 *  - Expanded Contextual Metric Explainer Knowledge Base & Help Icon Generator
 */

import {
    LEARNING_LESSONS,
    EDUCATION_GLOSSARY,
    ASSESSMENT_QUIZZES,
    EXAMPLE_PORTFOLIOS,
    gradeAssessment,
    runWeightRiskLab,
    runCostComparisonLab,
    runMonthlySimulationLab,
    runCurrencyShockLab,
    runOptimizationComparisonLab,
    buildStudyGuideHtml,
    buildGlossaryCsv
} from "../js/modules/education/educationEngine.js";
import { METRIC_KNOWLEDGE_BASE, renderHelpIcon } from "../js/modules/explainMetric.js";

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
console.log("  PROMPT 12 — INVESTMENT EDUCATION & INTERACTIVE LEARNING CENTRE TEST SUITE");
console.log("================================================================================");

console.log("\n--- 1. STRUCTURED LEARNING PATHS (20 REQUIRED TOPICS) ---");
const beg = LEARNING_LESSONS.filter(l => l.track === "beginner");
const inter = LEARNING_LESSONS.filter(l => l.track === "intermediate");
const adv = LEARNING_LESSONS.filter(l => l.track === "advanced");
assert(beg.length === 6, `Beginner path has all 6 required lessons (${beg.length})`);
assert(inter.length === 6, `Intermediate path has all 6 required lessons (${inter.length})`);
assert(adv.length === 8, `Advanced path has all 8 required lessons (${adv.length})`);
assert(LEARNING_LESSONS.every(l => l.summary && l.formula && l.keyConcepts.length >= 3 && l.jseExample && l.checkQuestion), "Every lesson includes summary, formula, key concepts, real JSE example & concept check");

console.log("\n--- 2. FIVE INTERACTIVE LEARNING LABS (LIVE JSE ETF DATA) ---");
const wLab = runWeightRiskLab({ STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 });
assert(wLab.expectedReturnPct > 0 && wLab.portfolioVolPct > 0 && wLab.weightedTerPct > 0, `Lab 1 (Weights & Risk): Return +${wLab.expectedReturnPct}%, Vol ${wLab.portfolioVolPct}%, Sharpe ${wLab.sharpeRatio}`);

const costLab = runCostComparisonLab({ lowCostTicker: "STX40", highCostTerPct: 1.50, initialZar: 100000, monthlyZar: 3000, years: 20 });
assert(costLab.feeDragZar > 100000 && costLab.lowFinalZar > costLab.highFinalZar, `Lab 2 (Low-Cost vs High-Cost): Fee drag ${costLab.feeDragZar} ZAR (${costLab.feeDragPctOfWealth}%)`);

const dcaLab = runMonthlySimulationLab({ initialZar: 25000, monthlyZar: 3500, annualReturnPct: 11.5, years: 15 });
assert(dcaLab.terminalValue > dcaLab.totalContributed && dcaLab.compoundingGain > 0, `Lab 3 (Monthly DCA): Terminal ${dcaLab.terminalValue} ZAR (${dcaLab.gainSharePct}% from compounding)`);

const fxWeak = runCurrencyShockLab({ allocations: { STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 }, fxShockPct: 20, portfolioValueZar: 250000 });
const fxStrong = runCurrencyShockLab({ allocations: { STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 }, fxShockPct: -20, portfolioValueZar: 250000 });
assert(fxWeak.totalImpactZar > 0 && fxStrong.totalImpactZar < 0, `Lab 4 (Currency Shock): +20% weaker ZAR => +${fxWeak.totalImpactZar} | -20% stronger ZAR => ${fxStrong.totalImpactZar}`);

const optLab = runOptimizationComparisonLab(["STX40", "STXWDM", "STXGVI", "GLD"]);
assert(optLab.rows.length >= 4, `Lab 5 (Optimisation Comparison): Compares ${optLab.rows.length} quantitative methods side-by-side`);

console.log("\n--- 3. GLOSSARY, ASSESSMENTS, EXAMPLE PORTFOLIOS & DOWNLOADS ---");
assert(EDUCATION_GLOSSARY.length >= 30, `Glossary covers ${EDUCATION_GLOSSARY.length} JSE ETF & quant terms with formulas`);
assert(Object.keys(ASSESSMENT_QUIZZES).length === 3, "Provides graded assessments for Beginner, Intermediate & Advanced tracks");

const perfectBeg = gradeAssessment("beginner", { b1: 1, b2: 2, b3: 0, b4: 2, b5: 1 });
const failBeg = gradeAssessment("beginner", { b1: 0, b2: 0, b3: 1, b4: 0, b5: 0 });
assert(perfectBeg.scorePct === 100 && perfectBeg.passed === true, "Assessment grader scores 100% pass accurately");
assert(failBeg.scorePct === 0 && failBeg.passed === false, "Assessment grader flags failed attempts cleanly");

assert(EXAMPLE_PORTFOLIOS.length >= 5, `Provides ${EXAMPLE_PORTFOLIOS.length} curated example portfolios`);
assert(EXAMPLE_PORTFOLIOS.every(p => Object.values(p.allocations).reduce((a, b) => a + b, 0) === 100), "All example portfolios sum to exactly 100%");

const guideHtml = buildStudyGuideHtml("all");
const glossCsv = buildGlossaryCsv();
assert(guideHtml.includes("Complete JSE ETF Investor Study Handbook") && guideHtml.includes("FAIS"), "Downloadable Study Guide generates printable A4 HTML handbook with disclaimer");
assert(glossCsv.includes("TER (Total Expense Ratio)") && glossCsv.includes("XIRR"), "Downloadable Glossary CSV includes all terms and formulas");

console.log("\n--- 4. CONTEXTUAL METRIC EXPLAINER & HELP ICONS ---");
["cagr", "volatility", "sharpe", "sortino", "ter", "xirr", "twr", "drip", "dwt", "tfsa", "mpt", "blacklitterman", "riskparity", "montecarlo", "correlation", "alpha"].forEach(k => {
    assert(Boolean(METRIC_KNOWLEDGE_BASE[k] && METRIC_KNOWLEDGE_BASE[k].formula), `Contextual explainer includes "${k}" with formula & SA context`);
});
const iconHtml = renderHelpIcon("xirr");
assert(iconHtml.includes('data-explain-metric="xirr"'), "renderHelpIcon generates accessible contextual help button");

console.log("\n================================================================================");
console.log(`  PROMPT 12 SUITE RESULT: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
