/**
 * tests/centralDataQualityCentre.test.js
 * Comprehensive verification suite for Prompt 08 — Central Data Intelligence & Quality Centre
 *
 * Verifies all 7 functional requirements:
 *  1. Central Data Repository (13 canonical entities normalized per ETF)
 *  2. Data Sources & Licensing Governance (6 governed sources + redistribution notices)
 *  3. Automated 9-Rule Data Validation Engine (missing trading days, duplicates,
 *     incorrect identifiers, invalid prices, missing holdings, inconsistent constituent
 *     weights, missing distributions, abnormal price moves, currency conversion errors)
 *  4. Data Freshness & Staleness Warnings (prices, holdings, distributions, SENS, FX)
 *  5. Master ETF Registry & Cross-Module Reconciliation (Active, Newly Listed,
 *     Suspended, Delisted, AMETFs)
 *  6. Auditability & Admin Correction Approval Workflow (approve, override, dismiss + audit trail)
 *  7. Application-Wide Integration (single source of truth + canonical compatibility)
 */

import {
    CentralDataRepository,
    centralDataRepository,
    DATA_SOURCES_REGISTRY,
    LIFECYCLE_SUPPLEMENTAL_PRODUCTS
} from "../js/core/centralDataRepository.js";
import { CANONICAL_ETF_UNIVERSE } from "../js/core/canonicalUniverse.js";
import { computeDataQualityAudit } from "../js/core/dataQualityCentre.js";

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
console.log("  PROMPT 08 — CENTRAL DATA INTELLIGENCE & QUALITY CENTRE VERIFICATION SUITE");
console.log("================================================================================");

// ─── 1. CENTRAL DATA REPOSITORY (13 CANONICAL ENTITIES) ───────────────────────
console.log("\n--- 1. CENTRAL DATA REPOSITORY (13 CANONICAL ENTITIES) ---");
const repo = new CentralDataRepository();
const schemaCoverage = repo.getSchemaCoverage();
assert(schemaCoverage.length === 13, `Exposes all 13 canonical data entities (found ${schemaCoverage.length})`);

const stx40 = repo.getMasterEtf("STX40");
assert(stx40 !== null, "STX40 master record is hydrated in Central Data Repository");
assert(Boolean(stx40.isin && /^ZAE[0-9A-Z]{9}$/.test(stx40.isin)), `STX40 has valid JSE ISIN (${stx40.isin})`);
assert(stx40.fundCosts && Number.isFinite(stx40.fundCosts.ter) && Number.isFinite(stx40.fundCosts.tic), "STX40 carries TER & TIC fund cost breakdown");
assert(Boolean(stx40.assetClass && stx40.sectorClassification && stx40.currencyExposure), "STX40 has asset class, sector classification, and currency exposure");
assert(Boolean(stx40.benchmarkIndex && stx40.factsheetUrl), "STX40 has benchmark index and factsheet URL");
assert(Boolean(stx40.provenance && stx40.provenance.sourceName && stx40.provenance.ingestedAt), "STX40 records full data provenance metadata");

// ─── 2. DATA SOURCES & LICENSING GOVERNANCE ───────────────────────────────────
console.log("\n--- 2. DATA SOURCES & LICENSING GOVERNANCE ---");
assert(DATA_SOURCES_REGISTRY.length >= 6, `Governance registry includes at least 6 official data sources (${DATA_SOURCES_REGISTRY.length})`);
const sourceIds = DATA_SOURCES_REGISTRY.map(s => s.id);
assert(sourceIds.includes("jse-official"), "Includes JSE Official Market Data source");
assert(sourceIds.includes("issuer-websites"), "Includes ETF Issuer Portals & MDDs source");
assert(sourceIds.includes("jse-sens"), "Includes JSE SENS Regulatory Announcements source");
assert(sourceIds.includes("fund-factsheets"), "Includes Quarterly Fund Factsheets source");
assert(sourceIds.includes("fund-disclosures"), "Includes Fund Disclosure & Tax Certificates source");
assert(
    DATA_SOURCES_REGISTRY.every(s => Boolean(s.licenseType && s.redistributionNotice && s.attribution)),
    "Every data source enforces licensing, attribution, and redistribution notices"
);

// ─── 3. AUTOMATED 9-RULE DATA VALIDATION ENGINE ───────────────────────────────
console.log("\n--- 3. AUTOMATED 9-RULE DATA VALIDATION ENGINE ---");
const syntheticRepo = new CentralDataRepository();
const syntheticDataset = [
    {
        ticker: "BADPRICE",
        name: "Bad Price ETF ()", // triggers malformed identifier
        isin: "INVALID",          // triggers incorrect identifier
        assetClass: "SA Equity",
        ter: 0.25,
        dividendYield: 0,         // triggers missing distribution info for SA Equity
        history: [100, -5, 102, 220], // triggers invalid price (-5) AND abnormal price move (+115%)
        historyDates: ["2026-06-01", "2026-06-02", "2026-06-25", "2026-06-26"], // triggers missing trading days (23-day gap)
        holdings: []              // triggers missing holdings
    },
    {
        ticker: "BADPRICE",       // triggers duplicate record
        name: "Duplicate Bad Price ETF",
        assetClass: "SA Equity",
        ter: 0.25,
        history: [100, 101],
        historyDates: ["2026-06-01", "2026-06-02"]
    },
    {
        ticker: "BADWGHT",
        name: "Inconsistent Weights ETF",
        isin: "ZAE000111222",
        assetClass: "SA Equity",
        ter: 0.30,
        dividendYield: 3.5,
        history: [50, 50.5, 51.0],
        historyDates: ["2026-06-01", "2026-06-02", "2026-06-03"],
        holdings: [
            { name: "Company A", weight: 70 },
            { name: "Company B", weight: 55 } // sums to 125% -> inconsistent constituent weights
        ]
    }
];

syntheticRepo.ingestMasterUniverse(syntheticDataset, { sourceId: "unit-test", sourceName: "Unit Test Feed", silentAudit: true });
const valResult = syntheticRepo.runValidationSuite({ usdZarRate: 99.9 }); // triggers Currency Conversion Errors (outside R10-R30)
const detectedTypes = new Set(valResult.exceptions.map(e => e.checkType));

assert(detectedTypes.has("Duplicate Records"), "Rule 1: Detects Duplicate Records");
assert(detectedTypes.has("Incorrect ETF Identifiers"), "Rule 2: Detects Incorrect ETF Identifiers (bad ISIN / malformed name)");
assert(detectedTypes.has("Invalid Prices"), "Rule 3: Detects Invalid Prices (<= 0)");
assert(detectedTypes.has("Abnormal Price Movements"), "Rule 4: Detects Abnormal Price Movements (>25% single-day jump)");
assert(detectedTypes.has("Missing Trading Days"), "Rule 5: Detects Missing Trading Days (>10-day gap)");
assert(detectedTypes.has("Missing Holdings"), "Rule 6: Detects Missing Holdings");
assert(detectedTypes.has("Inconsistent Constituent Weights"), "Rule 7: Detects Inconsistent Constituent Weights (>105% sum)");
assert(detectedTypes.has("Missing Distribution Information"), "Rule 8: Detects Missing Distribution Information");
assert(detectedTypes.has("Currency Conversion Errors"), "Rule 9: Detects Currency Conversion Errors (out-of-bounds USD/ZAR)");
assert(valResult.healthScore >= 0 && valResult.healthScore <= 100, `Computes bounded Data Health Score (${valResult.healthScore}/100)`);

// ─── 4. DATA FRESHNESS & STALENESS WARNINGS ───────────────────────────────────
console.log("\n--- 4. DATA FRESHNESS & STALENESS WARNINGS ---");
syntheticRepo.recordFreshness("prices", { lastUpdated: "2025-01-01", source: "Stale Test Feed" });
syntheticRepo.recordFreshness("sens", { lastUpdated: "2026-06-10", source: "Fresh SENS Feed" });
const freshness = syntheticRepo.getFreshnessReport(new Date("2026-06-11T00:00:00Z"));
assert(freshness.domains.prices.status === "stale", "Flags stale price feed when age exceeds threshold");
assert(freshness.domains.sens.status === "fresh", "Marks recent SENS feed as fresh");
assert(freshness.staleWarnings.some(w => w.domain === "prices"), "Emits actionable stale warning for stale domain");

// ─── 5. MASTER ETF REGISTRY & LIFECYCLE SUPPORT ───────────────────────────────
console.log("\n--- 5. MASTER ETF REGISTRY & LIFECYCLE SUPPORT ---");
const counts = repo.getMasterRegistryCounts();
assert(counts.active > 0, `Tracks Active ETFs (${counts.active})`);
assert(counts.newlyListed > 0, `Tracks Newly Listed ETFs (${counts.newlyListed})`);
assert(counts.suspended >= 1, `Tracks Suspended ETFs (${counts.suspended})`);
assert(counts.delisted >= 2, `Tracks Delisted ETFs (${counts.delisted})`);
assert(counts.ametf >= 40, `Tracks AMETFs & actively managed products (${counts.ametf})`);
assert(counts.tradable === counts.active + counts.newlyListed, `Tradable count equals Active + Newly Listed (${counts.tradable})`);
assert(counts.total === counts.tradable + counts.suspended + counts.delisted, `Total registry reconciles all lifecycle states (${counts.total})`);
assert(LIFECYCLE_SUPPLEMENTAL_PRODUCTS.some(p => p.listingStatus === "Suspended"), "Includes Suspended reference instrument (AMI50)");
assert(LIFECYCLE_SUPPLEMENTAL_PRODUCTS.some(p => p.listingStatus === "Delisted"), "Includes Delisted reference instruments");

const recon = repo.getReconciliationReport();
assert(recon.modules.length >= 5, `Generates Cross-App Reconciliation across ${recon.modules.length} application modules`);
assert(recon.masterTradable === counts.tradable, "Reconciliation report anchors to Master Registry tradable count");

// ─── 6. AUDITABILITY & ADMIN CORRECTION APPROVAL WORKFLOW ─────────────────────
console.log("\n--- 6. AUDITABILITY & ADMIN CORRECTION APPROVAL WORKFLOW ---");
const weightEx = valResult.exceptions.find(e => e.ticker === "BADWGHT" && e.checkType === "Inconsistent Constituent Weights");
assert(Boolean(weightEx), "Located Inconsistent Constituent Weights exception for BADWGHT");

const approved = syntheticRepo.approveExceptionCorrection(weightEx.id);
assert(approved === true, "Admin can approve exception correction");
const fixedWght = syntheticRepo.getMasterEtf("BADWGHT");
assert(Math.abs(fixedWght.holdingsWeightSum - 100) < 0.1, `Approving weight normalization normalizes BADWGHT holdings sum to 100% (${fixedWght.holdingsWeightSum}%)`);

const overrideOk = syntheticRepo.applyAdminRecordOverride("BADWGHT", { ter: 0.28, listingStatus: "Active" }, "QA Verification Override");
assert(overrideOk === true, "Admin can apply direct Master Record override");
assert(syntheticRepo.getMasterEtf("BADWGHT").ter === 0.28, "Master Record reflects updated TER (0.28%)");

const auditTrail = syntheticRepo.getAuditTrail();
assert(auditTrail.some(a => a.action === "EXCEPTION_APPROVED" && a.ticker === "BADWGHT"), "Audit trail records EXCEPTION_APPROVED event");
assert(auditTrail.some(a => a.action === "MASTER_RECORD_UPDATE" && a.ticker === "BADWGHT" && a.field === "ter"), "Audit trail records MASTER_RECORD_UPDATE with old/new values");

// ─── 7. BACKWARDS COMPATIBILITY & SINGLETON EXPORT ────────────────────────────
console.log("\n--- 7. APPLICATION-WIDE INTEGRATION & BACKWARDS COMPATIBILITY ---");
assert(centralDataRepository instanceof CentralDataRepository, "Exports singleton centralDataRepository for application-wide SSOT");
const legacyAudit = computeDataQualityAudit(CANONICAL_ETF_UNIVERSE);
assert(legacyAudit.totalEtfs === 141 && legacyAudit.passiveEtfs === 91 && legacyAudit.ametfs === 50, "Preserves 100% compatibility with existing 141-ETF canonical data quality audit");

console.log("\n================================================================================");
console.log(`  PROMPT 08 SUITE RESULT: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) {
    process.exit(1);
}
