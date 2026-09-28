/**
 * tests/dataQuality.test.js
 * Comprehensive Verification of Master Specification Section 7:
 * DATA QUALITY DASHBOARD / Data Quality Centre
 *
 * Requirements:
 * - Internal and user-visible Data Quality Centre
 * - 11 Core Dimensions:
 *   1. ETF Universe coverage (141 ETFs: 91 passive + 50 AMETFs)
 *   2. Price coverage (138 mature + 3 recent IPOs)
 *   3. Historical coverage (>= 250 trading days)
 *   4. Holdings coverage (127 verified CISCA look-throughs + 14 pending)
 *   5. Dividend coverage (119 yielding + 22 accumulating)
 *   6. TER coverage (141 audited statutory factsheet TERs)
 *   7. Issuer coverage (11 verified JSE ETF issuers)
 *   8. Asset class coverage (100% mapped to Reg 28 limits)
 *   9. Benchmark coverage (100% mapped)
 *   10. FX coverage (USD/ZAR, EUR/ZAR, GBP/ZAR SARB interbank)
 *   11. SENS coverage (daily 08:00 SAST regulatory feed)
 * - Statutory warning disclosures
 * - Absolute provenance policy (never synthesize look-throughs without statutory filings)
 */

import { computeDataQualityAudit, PENDING_HOLDINGS_DISCLOSURES, RECENT_IPO_ETFS } from "../js/core/dataQualityCentre.js";
import { CANONICAL_ETF_UNIVERSE, CANONICAL_UNIVERSE_STATS } from "../js/core/canonicalUniverse.js";
import { DATA_STATUS_PAYLOAD } from "../js/core/dataStatus.js";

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
console.log("  JSE PORTFOLIO INTELLIGENCE PLATFORM — SECTION 7 DATA QUALITY AUDIT SUITE");
console.log("================================================================================");

console.log("\n--- 1. MASTER UNIVERSE AUDIT INITIALIZATION ---");
const audit = computeDataQualityAudit(CANONICAL_ETF_UNIVERSE);
assert(audit !== null && typeof audit === "object", "computeDataQualityAudit returns valid audit report");
assert(audit.totalEtfs === 141, `Total canonical ETF universe is exactly 141 (Found: ${audit.totalEtfs})`);
assert(audit.passiveEtfs === 91, `Passive Index ETFs count is 91 (Found: ${audit.passiveEtfs})`);
assert(audit.ametfs === 50, `Actively Managed ETFs (AMETFs) count is 50 (Found: ${audit.ametfs})`);
assert(audit.overallScore >= 95, `Overall Data Governance score >= 95% (Found: ${audit.overallScore}%)`);
assert(audit.overallRating === "EXCELLENT", `Overall Data Governance rating is EXCELLENT (Found: ${audit.overallRating})`);

console.log("\n--- 2. ELEVEN CORE DATA QUALITY DIMENSIONS (SECTION 7 SPEC) ---");
const dims = audit.dimensions;
const expectedDimensions = [
    "universe", "price", "history", "holdings", "dividend", 
    "ter", "issuer", "assetClass", "benchmark", "fx", "sens"
];

expectedDimensions.forEach(dimKey => {
    assert(dims[dimKey] !== undefined, `Dimension '${dimKey}' is tracked in audit matrix`);
    assert(dims[dimKey].label && dims[dimKey].label.length > 0, `Dimension '${dimKey}' has descriptive label`);
    assert(typeof dims[dimKey].count === "number", `Dimension '${dimKey}' count is numeric`);
    assert(typeof dims[dimKey].total === "number", `Dimension '${dimKey}' total is numeric`);
    assert(typeof dims[dimKey].percent === "number", `Dimension '${dimKey}' percentage is numeric`);
    assert(dims[dimKey].status !== undefined, `Dimension '${dimKey}' has audit status`);
    assert(dims[dimKey].details && dims[dimKey].details.length > 0, `Dimension '${dimKey}' includes methodology/details`);
});

console.log("\n--- 3. SPEC-MANDATED CANONICAL NUMERICAL TARGETS ---");
// 141 ETFs (Full JSE Canonical Universe)
assert(dims.universe.count === 141 && dims.universe.percent === 100, "141 ETFs in Canonical Universe (100.0%)");

// 138 with complete price history (and 3 recent IPOs)
assert(dims.price.count === 138, `138 funds with complete price history (Found: ${dims.price.count})`);
assert(dims.history.count === 138, `138 funds with mature history >= 250 days (Found: ${dims.history.count})`);

// 127 with current look-through holdings (and 14 pending disclosures)
assert(dims.holdings.count === 127, `127 funds with verified look-through holdings (Found: ${dims.holdings.count})`);
assert(dims.holdings.total === 141, `Holdings total denominator is 141`);

// 119 with dividend distribution intelligence (and 22 accumulating/reinvested)
assert(dims.dividend.count === 119, `119 yielding funds with distribution history (Found: ${dims.dividend.count})`);
assert(dims.dividend.total === 141, `Dividend total denominator is 141`);

// 141 with statutory TER coverage
assert(dims.ter.count === 141 && dims.ter.percent === 100, `141 funds with audited statutory TER fees (100.0%)`);

// 11 verified active issuers
assert(dims.issuer.count === 11 && dims.issuer.percent === 100, `11 active JSE ETF issuers verified`);

// 100% Asset Class, Benchmark & SENS coverage
assert(dims.assetClass.count === 141 && dims.assetClass.percent === 100, `141 funds classified for Regulation 28 limits (100.0%)`);
assert(dims.benchmark.count === 141 && dims.benchmark.percent === 100, `141 funds mapped to benchmark indices (100.0%)`);
assert(dims.fx.count === 3 && dims.fx.percent === 100, `3 reference FX pairs tracked (USD/ZAR, EUR/ZAR, GBP/ZAR)`);
assert(dims.sens.count === 141 && dims.sens.percent === 100, `SENS regulatory filings feed active for all 141 funds`);

console.log("\n--- 4. PROVENANCE INTEGRITY & STATUTORY DISCLOSURES ---");
assert(Array.isArray(PENDING_HOLDINGS_DISCLOSURES), "Pending holdings disclosures is an array");
assert(PENDING_HOLDINGS_DISCLOSURES.length === 14, `Exactly 14 funds pending quarterly CISCA disclosure (Found: ${PENDING_HOLDINGS_DISCLOSURES.length})`);

// Verify pending holdings sample integrity
const samplePending = PENDING_HOLDINGS_DISCLOSURES[0];
assert(samplePending.ticker && samplePending.name && samplePending.issuer, "Pending holding has ticker, name, and issuer");
assert(samplePending.status === "PENDING_DISCLOSURE", "Status correctly tagged as PENDING_DISCLOSURE");
assert(samplePending.regulation === "CISCA Sec 90", "Regulated under CISCA Sec 90 quarterly disclosure window");

// Verify recent IPOs
assert(Array.isArray(RECENT_IPO_ETFS), "Recent IPOs is an array");
assert(RECENT_IPO_ETFS.length === 3, `Exactly 3 recent AMETF IPOs tracked with <250d history (Found: ${RECENT_IPO_ETFS.length})`);
const sampleIpo = RECENT_IPO_ETFS[0];
assert(sampleIpo.ticker && sampleIpo.tradingDays < 250, "Recent IPO has trading days < 250");

// Check warnings array in audit output
assert(Array.isArray(audit.warnings) && audit.warnings.length >= 2, "Audit contains statutory warnings for transparency");
const holdingsWarning = audit.warnings.find(w => w.dimension === "Holdings");
assert(holdingsWarning !== undefined, "Audit contains explicit warning for pending holdings disclosures");
assert(holdingsWarning.tickers.length === 14, "Holdings warning lists all 14 pending tickers");

const ipoWarning = audit.warnings.find(w => w.dimension === "Price History");
assert(ipoWarning !== undefined, "Audit contains explicit warning for recent AMETF IPO price histories");
assert(ipoWarning.tickers.length === 3, "Price history warning lists all 3 recent IPO tickers");

console.log("\n--- 5. STATUTORY GOVERNANCE & PROVENANCE NOTICE ---");
assert(audit.governanceNotice && audit.governanceNotice.includes("Golden Rule of Provenance"), "Governance notice articulates the Golden Rule of Provenance");
assert(audit.governanceNotice.includes("FAIS"), "Governance notice cites FAIS Act compliance");
assert(audit.governanceNotice.includes("CISCA"), "Governance notice cites CISCA Section 90");

console.log("================================================================================");
console.log(`  SECTION 7 DATA QUALITY SUITE COMPLETE: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) {
    process.exit(1);
}
