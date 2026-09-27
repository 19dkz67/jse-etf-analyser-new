/**
 * tests/canonicalUniverse.test.js
 * Verification of Master Specification Requirements 4, 5, 36 & 37
 */

import { CANONICAL_ETF_UNIVERSE, CANONICAL_ETF_MAP, CANONICAL_UNIVERSE_STATS, getCanonicalEtf } from "../js/core/canonicalUniverse.js";
import { DATA_STATUS_PAYLOAD, getDataStatus } from "../js/core/dataStatus.js";
import { PRICING_CONFIG, hasFeatureAccess } from "../js/core/pricing.js";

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
console.log("  JSE PORTFOLIO INTELLIGENCE PLATFORM — CANONICAL DATA & GOVERNANCE TEST SUITE");
console.log("================================================================================");

console.log("\n--- 1. CANONICAL ETF UNIVERSE INTEGRITY ---");
assert(CANONICAL_ETF_UNIVERSE.length === 141, `Canonical universe contains exactly 141 ETFs (Found: ${CANONICAL_ETF_UNIVERSE.length})`);
assert(CANONICAL_UNIVERSE_STATS.passiveCount === 91, `Passive Index ETFs count is 91 (Found: ${CANONICAL_UNIVERSE_STATS.passiveCount})`);
assert(CANONICAL_UNIVERSE_STATS.ametfCount === 50, `Actively Managed ETFs (AMETFs) count is 50 (Found: ${CANONICAL_UNIVERSE_STATS.ametfCount})`);
assert(CANONICAL_ETF_MAP.size === 141, `Ticker Map contains 141 unique entries`);

const stx40 = getCanonicalEtf("STX40");
assert(stx40 !== null, `Successfully retrieved STX40 from canonical universe`);
assert(stx40.ticker === "STX40", `STX40 ticker matches`);
assert(stx40.instrumentType === "ETF", `STX40 instrument type is conventional ETF`);
assert(stx40.pricingType === "EOD (End of Day Close)", `STX40 pricing type explicitly designates EOD`);
assert(stx40.currency === "ZAR", `Currency is ZAR`);
assert(typeof stx40.ter === "number" && stx40.ter >= 0, `TER is valid numeric`);
assert(stx40.grossTer >= stx40.netTer, `Gross TER >= Net TER`);
assert(stx40.priceDate === "2026-09-04", `Price date is 2026-09-04`);
assert(stx40.dataQualityStatus === "VERIFIED_GOOD", `Data quality status is VERIFIED_GOOD`);

const syfang = getCanonicalEtf("SYFANG");
assert(syfang !== null, `Successfully retrieved SYFANG from canonical universe`);
assert(syfang.instrumentType === "AMETF", `SYFANG is recognized as Actively Managed ETF (AMETF)`);

console.log("\n--- 2. GLOBAL DATA STATUS ENGINE ---");
const status = getDataStatus();
assert(status.etfUniverseCount === 141, `Data status reports 141 universe count`);
assert(status.priceMode.includes("EOD"), `Data status price mode is explicitly EOD`);
assert(status.dataQuality === "GOOD", `Data status quality is GOOD`);
assert(status.latestPriceDate === "2026-09-04", `Latest price date is 2026-09-04`);

console.log("\n--- 3. PRICING & FEATURE GATING CONFIGURATION ---");
assert(PRICING_CONFIG.plans.free.monthlyPrice === 0, `Free tier price is R0`);
assert(PRICING_CONFIG.plans.investor.monthlyPrice === 99, `Investor tier price is R99/mo`);
assert(PRICING_CONFIG.plans.investor.annualPrice === 999, `Investor tier annual price is R999/yr`);
assert(PRICING_CONFIG.plans.professional.monthlyPrice === 249, `Professional tier price is R249/mo`);
assert(PRICING_CONFIG.plans.advisor.monthlyPrice === 999, `Advisor tier price is R999/mo`);

assert(hasFeatureAccess("free", "etf_explorer") === true, `Free tier has access to ETF Explorer`);
assert(hasFeatureAccess("free", "portfolio_xray") === false, `Free tier blocked from Portfolio X-Ray`);
assert(hasFeatureAccess("investor", "portfolio_xray") === true, `Investor tier has access to Portfolio X-Ray`);
assert(hasFeatureAccess("investor", "portfolio_optimizer") === false, `Investor tier blocked from Portfolio Optimizer`);
assert(hasFeatureAccess("professional", "portfolio_optimizer") === true, `Professional tier has access to Portfolio Optimizer`);
assert(hasFeatureAccess("professional", "markowitz_mpt") === true, `Professional tier has access to Markowitz MPT`);
assert(hasFeatureAccess("advisor", "client_management") === true, `Advisor tier has access to Client Management`);

console.log(`\n================================================================================`);
console.log(`  CANONICAL DATA & GOVERNANCE TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================================================\n`);

if (failed > 0) {
    process.exit(1);
} else {
    process.exit(0);
}
