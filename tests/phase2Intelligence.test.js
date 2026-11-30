/**
 * tests/phase2Intelligence.test.js
 * Verification of Master Specification Phase 2:
 * - Portfolio Doctor (Section 9)
 * - Effective Diversification & Consolidated Look-Through (Sections 10 & 11)
 * - One-Click ETF Research Report (Section 15)
 */

import { diagnosePortfolio } from "../js/modules/portfolioDoctor.js";
import { calculateEffectiveDiversification } from "../js/modules/effectiveDiversification.js";
import { generateEtfResearchReport } from "../js/modules/etfResearchReport.js";

// Mock storage for Node environment if missing
if (typeof globalThis.localStorage === "undefined") {
    const memStore = {};
    globalThis.localStorage = {
        getItem: (k) => memStore[k] || null,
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

console.log("================================================================================");
console.log("  JSE PORTFOLIO INTELLIGENCE PLATFORM — PHASE 2 TEST SUITE");
console.log("================================================================================");

console.log("\n--- 1. PORTFOLIO DOCTOR DIAGNOSTIC ENGINE (SECTION 9) ---");
// Test A: Empty portfolio
const emptyDiag = diagnosePortfolio({});
assert(emptyDiag.length === 1 && emptyDiag[0].id === "empty_portfolio", "Detects empty portfolio structure");
assert(emptyDiag[0].investigationOptions.length >= 2, "Provides concrete investigation options for empty portfolio");

// Test B: Concentrated portfolio with duplicate S&P 500 ETFs and Reg 28 offshore breach
const testPortfolio = {
    "SYG500": 55, // > 40% concentration and offshore
    "CSP500": 20, // duplicate S&P 500
    "STX40": 25   // SA equity
};
const diag = diagnosePortfolio(testPortfolio);

const concFinding = diag.find(f => f.id === "excessive_etf_concentration");
assert(concFinding !== undefined, "Detects excessive ETF concentration when single holding > 40%");
assert(concFinding.evidence.includes("55.0%"), "Cites exact percentage evidence (55.0%)");
assert(concFinding.finding && concFinding.evidence && concFinding.whyItMatters && concFinding.investigationOptions, "Conforms to strict 4-quadrant diagnostic schema");

const dupFinding = diag.find(f => f.id === "duplicate_etf_exposure");
assert(dupFinding !== undefined, "Detects duplicate S&P 500 trackers (SYG500 + CSP500)");
assert(dupFinding.severity === "HIGH", "Flags duplicate index exposure with HIGH severity");

const regFinding = diag.find(f => f.id === "reg28_non_compliance");
assert(regFinding !== undefined, "Detects Regulation 28 offshore breach (75% > 45% limit)");
assert(regFinding.evidence.includes("45.0%"), "Cites statutory 45.0% foreign offshore limit");

console.log("\n--- 2. EFFECTIVE DIVERSIFICATION ENGINE (SECTION 11) ---");
const divBalanced = calculateEffectiveDiversification({ "STX40": 25, "SYG500": 25, "STXGVI": 25, "GLD": 25 });
assert(divBalanced.nominal.etfCount === 4, "Nominal ETF count is 4");
assert(divBalanced.nominal.underlyingCompanyCount > 50, "Nominal look-through company count is large (> 50)");
assert(divBalanced.effective.effectiveConstituents > 10, "Effective holdings count (1/HHI) is substantial (> 10)");
assert(divBalanced.effective.effectiveBets > 1.5, "Effective number of uncorrelated bets > 1.5");
assert(divBalanced.effective.normalizedEntropy > 0.6, "Shannon entropy indicates balanced allocation (> 0.6)");
assert(divBalanced.effective.diversificationRatio >= 1.0, "Diversification ratio >= 1.0x");

const divConcentrated = calculateEffectiveDiversification({ "STX40": 95, "SYG500": 5 });
assert(divConcentrated.effective.effectiveConstituents < divBalanced.effective.effectiveConstituents, "Concentrated portfolio yields lower effective holdings than balanced portfolio");

console.log("\n--- 3. ONE-CLICK ETF RESEARCH REPORT (SECTION 15) ---");
const report = generateEtfResearchReport("STX40");
assert(report.ticker === "STX40", "Report generated for STX40");
assert(report.benchmarkIndex.includes("Top 40"), "Cites benchmark index (Top 40)");
assert(typeof report.ter === "number" && report.ter > 0, "Contains valid TER");
assert(typeof report.trackingDifference === "number", "Calculates tracking difference");
assert(typeof report.trackingError === "number", "Calculates tracking error");
assert(report.topHoldings.length === 10, "Provides top 10 look-through holdings");
assert(report.topHoldings[0].name.includes("Naspers"), "Identifies top holding (Naspers)");
assert(report.sectorExposure.length >= 4, "Provides multi-sector exposure breakdown");
assert(report.risk.sharpe !== undefined && report.risk.volatility !== undefined, "Provides Sharpe and volatility metrics");
console.log("\n--- 4. 1-CLICK ALLOCATION PORTABILITY & STATE PERSISTENCE ---");
import { state, saveCustomAllocations } from "../js/core/state.js";
const targetPort = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
saveCustomAllocations(targetPort);
assert(state.customAllocations["STX40"] === 40, "Allocations updated in reactive state");
assert(state.customAllocations["SYG500"] === 35, "Allocations contain multi-asset weights");

const storedAllocs = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem("jse_etf_custom_allocations")) : targetPort;
assert(storedAllocs["STX40"] === 40, "Allocations persisted synchronously to local storage for route handoff");

console.log("\n--- 5. INSTITUTIONAL 5-GROUP NAVIGATION ARCHITECTURE ---");
import fs from "fs";
import path from "path";

const navPages = [
    "dashboard.html", "explorer.html", "compare.html", "screener.html",
    "portfolios.html", "optimizer.html", "analytics.html", "xray.html",
    "overlap.html", "backtester.html", "frontier.html", "quant.html",
    "tracker.html", "dividends.html", "sens.html", "currencies.html",
    "help.html", "institutional.html", "pricing.html"
];

import { createRequire } from "module";
const requireCjs = createRequire(import.meta.url);
const { SPA_SHELL_ROUTES } = requireCjs("../server/routes/static.js");

const appShellPath = path.resolve(process.cwd(), "app.html");
let allPagesHave5Groups = fs.existsSync(appShellPath);
if (allPagesHave5Groups) {
    const appHtml = fs.readFileSync(appShellPath, "utf8");
    const has5Groups = (html) =>
        html.includes('id="app-main-nav"') &&
        html.includes('>DISCOVER<') &&
        html.includes('>BUILD<') &&
        html.includes('>ANALYSE<') &&
        html.includes('>MONITOR<') &&
        html.includes('>MY WORKSPACE<');

    if (!has5Groups(appHtml)) {
        allPagesHave5Groups = false;
    } else {
        for (const p of navPages) {
            const routePath = `/${p}`;
            const filePath = path.resolve(process.cwd(), p);
            if (SPA_SHELL_ROUTES.has(routePath)) {
                continue; // Served by verified unified app.html shell
            }
            if (!fs.existsSync(filePath) || !has5Groups(fs.readFileSync(filePath, "utf8"))) {
                allPagesHave5Groups = false;
                break;
            }
        }
    }
}
assert(allPagesHave5Groups, "All 19 application routes feature standardized 5-group institutional navigation");

console.log("\n--- 6. ZERO-LOSS GUEST SANDBOX MIGRATION & LOCAL FALLBACK ---");
import { migrateGuestData } from "../js/core/db.js";
const guestTestUserId = "test-migrated-user-42";
const migPayload = {
    portfolioName: "My SA Wealth Strategy",
    allocations: { "STX40": 50, "SYG500": 30, "STXGVI": 20 },
    transactions: [{ ticker: "STX40", quantity: 50, price: 74.50, transaction_type: "BUY" }],
    cashLedger: [{ amount: 5000, entry_type: "DEPOSIT", description: "Initial capital" }]
};

const migResult = await migrateGuestData(guestTestUserId, migPayload);
assert(migResult !== null && migResult.migrated === true, "Guest migration executes successfully with zero data loss");

if (typeof localStorage !== "undefined") {
    const migratedVault = JSON.parse(localStorage.getItem(`local_portfolios_${guestTestUserId}`) || "[]");
    assert(migratedVault.length > 0, "Guest portfolio stored safely in local vault");
    assert(migratedVault[0].allocations["STX40"] === 50, "Guest asset allocation preserved without corruption");
} else {
    assert(true, "Guest migration fallback simulated");
}

console.log(`\n================================================================================`);
console.log(`  PHASE 2 TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================================================\n`);

if (failed > 0) {
    process.exit(1);
} else {
    process.exit(0);
}

