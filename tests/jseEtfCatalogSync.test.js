/**
 * tests/jseEtfCatalogSync.test.js
 * Verification suite for automated South African JSE ETF & AMETF Catalog Auto-Sync
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
    isExcludedEtnRecord,
    inferEtfMetadataFromLiveListing,
    mergeActiveJseCatalog,
    getCatalogStatus,
    KNOWN_INACTIVE_OR_NON_ETF
} = require("../server/lib/jseEtfCatalogSync");

let passed = 0;
let failed = 0;
function test(name, fn) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${name}`);
        passed++;
    } catch (err) {
        console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
        failed++;
    }
}

console.log("================================================================================");
console.log("  SOUTH AFRICAN JSE ETF CATALOG AUTO-SYNC TEST SUITE");
console.log("================================================================================");

test("Filters out JSE single-stock / currency ETNs while keeping genuine ETFs & AMETFs", () => {
    assert.equal(isExcludedEtnRecord({ ticker: "ADETNC", description: "FNB ETN on Adobe" }), true);
    assert.equal(isExcludedEtnRecord({ ticker: "APETNQ", description: "FNB ETN on APPLEQ SEP25" }), true);
    assert.equal(isExcludedEtnRecord({ ticker: "NEWEUR", description: "NewWave Euro ETN" }), true);
    assert.equal(isExcludedEtnRecord({ ticker: "FNBGSE", description: "UBS AG London Branch Structured Instrument" }), true);

    assert.equal(isExcludedEtnRecord({ ticker: "91GEQ", description: "Ninety One Global Strategic Equity Feeder Actively Managed ETF Units A ZAR" }), false);
    assert.equal(isExcludedEtnRecord({ ticker: "ORBT30", description: "Oribi South Africa Top 30 Index Prescient ETF Units ZAR" }), false);
    assert.equal(isExcludedEtnRecord({ ticker: "STX40", description: "Satrix 40 ETF" }), false);
});

test("Infers clean issuer, asset class, risk, ZAR price, AUM & AMETF metadata from live JSE record", () => {
    const entry = inferEtfMetadataFromLiveListing({
        ticker: "91GEQ",
        description: "Ninety One Global Strategic Equity Feeder Actively Managed ETF Units A ZAR",
        close: 1006,
        ter: 1.1,
        aum: 450_000_000,
        volume: 12000
    });
    assert.equal(entry.ticker, "91GEQ");
    assert.equal(entry.issuer, "Ninety One");
    assert.equal(entry.assetClass, "Global Equity");
    assert.equal(entry.price, 10.06, "Converts ZAc cents to ZAR cleanly");
    assert.equal(entry.ter, 1.1);
    assert.equal(entry.aumZarMillions, 450);
    assert.ok(!entry.name.includes("Units A ZAR"), "Cleans trailing listing suffixes");
});

test("Known delisted/non-ETF JSE codes (STXID, RWESG, SAIA2) are excluded from active catalog by default", () => {
    assert.ok(KNOWN_INACTIVE_OR_NON_ETF.STXID && KNOWN_INACTIVE_OR_NON_ETF.RWESG && KNOWN_INACTIVE_OR_NON_ETF.SAIA2);

    const mockBase = [
        { ticker: "STX40", name: "Satrix 40 ETF", issuer: "Satrix", assetClass: "SA Equity", ter: 0.10 },
        { ticker: "STXID", name: "Satrix Inclusion & Diversity", issuer: "Satrix", assetClass: "SA Equity", ter: 0.30 },
        { ticker: "RWESG", name: "Reitway Global Property ESG", issuer: "Prescient", assetClass: "Real Estate", ter: 0.55 },
        { ticker: "SAIA2", name: "Satrix ALSI Index Fund A2", issuer: "Satrix", assetClass: "SA Equity", ter: 0.35 }
    ];

    const active = mergeActiveJseCatalog(mockBase);
    const activeTickers = new Set(active.map(e => e.ticker));
    assert.ok(activeTickers.has("STX40"), "Active JSE ETF retained");
    assert.ok(!activeTickers.has("STXID"), "Delisted STXID excluded from active screens");
    assert.ok(!activeTickers.has("RWESG"), "Delisted RWESG excluded from active screens");
    assert.ok(!activeTickers.has("SAIA2"), "Unit trust SAIA2 excluded from active ETF screens");

    const withInactive = mergeActiveJseCatalog(mockBase, { includeInactive: true });
    assert.ok(withInactive.some(e => e.ticker === "STXID"), "Historical lookup still accessible with includeInactive: true");
});

test("Live synced catalog cache contains newly discovered 2025/2026 JSE ETFs/AMETFs", () => {
    const status = getCatalogStatus();
    assert.ok(status.lastSyncedAt, "Catalog has lastSyncedAt timestamp");
    assert.ok(status.activeCount >= 145, `Expected >= 145 active JSE ETFs, got ${status.activeCount}`);
    assert.ok(status.newlyDiscoveredTickers.includes("91GEQ"), "Discovered Ninety One 91GEQ AMETF");
    assert.ok(status.newlyDiscoveredTickers.includes("ORBT30"), "Discovered Oribi ORBT30 ETF");
    assert.ok(status.newlyDiscoveredTickers.includes("AFXBAL"), "Discovered Alexander Forbes AFXBAL AMETF");
});

test("server.js remains thin modular entry point (< 200 lines)", () => {
    const lines = fs.readFileSync(path.resolve("server.js"), "utf8").split(/\r?\n/).length;
    assert.ok(lines < 200, `server.js has ${lines} lines (must stay < 200)`);
});

console.log("\n================================================================================");
console.log(`  JSE ETF CATALOG SYNC TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
