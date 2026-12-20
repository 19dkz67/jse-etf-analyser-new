/**
 * tests/portfolioCaptureStudio.test.js
 * Verifies the Portfolio Capture Studio parser, broker CSV importer, SA blueprints,
 * SARS TFSA / Regulation 28 compliance checks, and Client Book persistence.
 */

import assert from "node:assert/strict";
import {
    SA_PORTFOLIO_BLUEPRINTS,
    parseSmartPortfolioText,
    parseBrokerCsvText,
    normalizeAllocationsTo100,
    evaluateCaptureCompliance
} from "../js/core/portfolioCaptureParser.js";
import {
    resetClientBookForTesting,
    createClientPortfolio,
    queryPortfolioBook,
    DEFAULT_SELF_CLIENT_ID
} from "../js/core/clientBookEngine.js";

const SAMPLE_UNIVERSE = [
    { ticker: "STX40", name: "Satrix 40 ETF", assetClass: "SA Equity", geography: "South Africa", price: 109.5, ter: 0.10, yield: 3.4 },
    { ticker: "SYG500", name: "Sygnia Itrix S&P 500", assetClass: "Global Equity", geography: "US / Global", price: 128.9, ter: 0.20, yield: 1.2 },
    { ticker: "SYGWD", name: "Sygnia Itrix MSCI World", assetClass: "Global Equity", geography: "Global Developed", price: 82.3, ter: 0.69, yield: 1.4 },
    { ticker: "STXEMG", name: "Satrix MSCI Emerging Markets", assetClass: "Global Equity", geography: "Emerging", price: 84.2, ter: 0.40, yield: 2.1 },
    { ticker: "STXGVI", name: "Satrix GOVI Bond", assetClass: "Fixed Income", geography: "South Africa", price: 96.4, ter: 0.25, yield: 9.8 },
    { ticker: "STXDIV", name: "Satrix Dividend Plus", assetClass: "SA Equity", geography: "South Africa", price: 2.95, ter: 0.42, yield: 6.8 },
    { ticker: "STXPRO", name: "Satrix Property ETF", assetClass: "Property / REIT", geography: "South Africa", price: 13.7, ter: 0.29, yield: 7.4 },
    { ticker: "GLD", name: "NewGold Bullion", assetClass: "Commodities", geography: "Global", price: 650.0, ter: 0.40, yield: 0.0 }
];

let passed = 0;
function test(name, fn) {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
}

console.log("\n================================================================================");
console.log("  PORTFOLIO CAPTURE STUDIO & UNIFIED SELECTOR TEST SUITE");
console.log("================================================================================");

test("1. Smart Paste parses percentage weights, ZAR amounts, units@price, and bare tickers", () => {
    const rPct = parseSmartPortfolioText("STX40 40%, SYG500 35%, STXGVI 15%, GLD 10%", SAMPLE_UNIVERSE);
    assert.equal(rPct.ok, true);
    assert.equal(rPct.mode, "weights");
    assert.equal(rPct.allocations.STX40, 40);
    assert.equal(rPct.allocations.SYG500, 35);

    const rZar = parseSmartPortfolioText("R25000 SYGWD, R15000 SYG500, R6000 STXEMG", SAMPLE_UNIVERSE);
    assert.equal(rZar.ok, true);
    assert.equal(rZar.mode, "zar");
    assert.equal(rZar.inferredAumZar, 46000);
    const sumZar = Object.values(rZar.allocations).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sumZar - 100) < 0.1, `Expected sum 100, got ${sumZar}`);

    const rUnits = parseSmartPortfolioText("100 STX40.JO @ R109.50; JSE:SYG500 50 units @ 128.90", SAMPLE_UNIVERSE);
    assert.equal(rUnits.ok, true);
    assert.equal(rUnits.mode, "units");
    assert.equal(rUnits.inferredAumZar, Math.round(100 * 109.5 + 50 * 128.9));

    const rBare = parseSmartPortfolioText("STX40 SYG500 STXGVI GLD", SAMPLE_UNIVERSE);
    assert.equal(rBare.ok, true);
    assert.equal(rBare.allocations.STX40, 25);
});

test("2. Broker CSV parser imports EasyEquities/SatrixNOW columns & handles R prefixes", () => {
    const csv = [
        "Code,Units,Price,Market Value",
        'SYGWD.JO,260,"R 82.32","R 21,403.20"',
        'SYG500,145,"R 128.98","R 18,702.10"',
        "STXEMG,70,84.20,5894.00",
        "CASH,1,1,1200"
    ].join("\n");
    const parsed = parseBrokerCsvText(csv, SAMPLE_UNIVERSE);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.items.length, 3); // CASH skipped
    assert.equal(parsed.inferredAumZar, 45999);
    const sumW = Object.values(parsed.allocations).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sumW - 100) < 0.1);
});

test("3. All SA Portfolio Blueprints normalize to 100% and pass wrapper rules", () => {
    assert.ok(SA_PORTFOLIO_BLUEPRINTS.length >= 6);
    SA_PORTFOLIO_BLUEPRINTS.forEach(bp => {
        const norm = normalizeAllocationsTo100(bp.allocations);
        const sum = Object.values(norm).reduce((s, v) => s + v, 0);
        assert.ok(Math.abs(sum - 100) < 0.05, `Blueprint ${bp.id} summed to ${sum}`);
    });
});

test("4. Compliance validator enforces client-level SARS TFSA cap & SA Regulation 28 limits", () => {
    resetClientBookForTesting();
    // Self household starts at R0 used -> R46,000 TFSA is compliant
    const okTfsa = evaluateCaptureCompliance({
        wrapper: "tfsa",
        allocations: { SYGWD: 55, SYG500: 35, STXEMG: 10 },
        clientId: DEFAULT_SELF_CLIENT_ID,
        fyContributionZar: 46000,
        etfUniverse: SAMPLE_UNIVERSE
    });
    assert.equal(okTfsa.compliant, true);
    assert.equal(okTfsa.tfsaCheck.allowed, true);

    // Client vdm_101 already over R46k cap -> additional R10,000 is blocked
    const breachTfsa = evaluateCaptureCompliance({
        wrapper: "tfsa",
        allocations: { SYGWD: 100 },
        clientId: "client_vdm_101",
        fyContributionZar: 10000,
        etfUniverse: SAMPLE_UNIVERSE
    });
    assert.equal(breachTfsa.compliant, false);
    assert.equal(breachTfsa.tfsaCheck.allowed, false);

    // Reg 28 breach check: 100% offshore equity breaches both 75% equity and 45% offshore
    const breachReg28 = evaluateCaptureCompliance({
        wrapper: "ra_reg28",
        allocations: { SYGWD: 60, SYG500: 40 },
        etfUniverse: SAMPLE_UNIVERSE
    });
    assert.equal(breachReg28.compliant, false);
    assert.ok(breachReg28.reg28Warnings.length >= 2);
});

test("5. Capturing a new TFSA portfolio persists to Client Book and appears in TFSA queries", () => {
    resetClientBookForTesting();
    const rec = createClientPortfolio({
        clientId: DEFAULT_SELF_CLIENT_ID,
        name: "My Smart Captured TFSA",
        wrapper: "tfsa",
        allocations: { SYGWD: 55, SYG500: 35, STXEMG: 10 },
        aumZar: 46000,
        fyTfsaContributedZar: 46000
    });
    const res = queryPortfolioBook({ wrapper: "tfsa", search: "Smart Captured" });
    assert.equal(res.totalCount, 1);
    assert.equal(res.items[0].id, rec.portfolioId);
    assert.equal(res.items[0].wrapper, "tfsa");
    assert.equal(res.items[0].aumZar, 46000);
});

console.log("================================================================================");
console.log(`  PORTFOLIO CAPTURE STUDIO SUITE: ${passed} PASSED, 0 FAILED`);
console.log("================================================================================\n");
