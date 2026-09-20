/**
 * tests/currencyReport.test.js
 * Automated Test Suite for ETF Intelligence & Currency Sensitivity Score Report
 */

import { strict as assert } from 'assert';

console.log("================================================================================");
console.log("  JSE ETF INTELLIGENCE PLATFORM — CURRENCY & SCORE REPORT TEST SUITE");
console.log("================================================================================\n");

// Ensure global.window environment for tests
global.window = global;

const data = await import('../data.js');
const { getEtfCurrencyProfile, getScoredEtfUniverse } = await import('../js/modules/currencyReport.js');
const { calculateEtfQualityScore } = await import('../js/modules/etfQualityScore.js');

let passed = 0;
let failed = 0;

function it(desc, fn) {
    try {
        fn();
        console.log(`  ✓ PASS: ${desc}`);
        passed++;
    } catch (err) {
        console.error(`  ❌ FAIL: ${desc}`);
        console.error(err);
        failed++;
    }
}

// ── 1. Currency Profile Classification Tests ─────────────────────────────
console.log("--- 1. CURRENCY EXPOSURE CLASSIFICATION ---");

it("Classifies local equity (STX40) as ZAR Domestic", () => {
    const profile = getEtfCurrencyProfile({ ticker: "STX40", assetClass: "SA Equity", name: "Satrix Top 40" });
    assert.equal(profile.currencyCategory, "zar");
    assert.equal(profile.currencyLabel, "ZAR Domestic");
    assert.equal(profile.currencyBadge, "🇿🇦 ZAR");
});

it("Classifies US S&P 500 (SYG500) as USD Hard Currency offshore", () => {
    const profile = getEtfCurrencyProfile({ ticker: "SYG500", assetClass: "Global Equity", name: "Sygnia Itrix S&P 500" });
    assert.equal(profile.currencyCategory, "usd");
    assert.equal(profile.currencyBadge, "🇺🇸 USD");
    assert.ok(profile.fxSensitivity.includes("Rand Weakness Beneficiary"));
});

it("Classifies Europe equity (CSEU) as EUR offshore", () => {
    const profile = getEtfCurrencyProfile({ ticker: "CSEU40", assetClass: "Global Equity", name: "10X Europe 40" });
    assert.equal(profile.currencyCategory, "eur");
    assert.equal(profile.currencyBadge, "🇪🇺 EUR");
});

it("Classifies Gold bullion (GLD) as Bullion / Commodity Hedge", () => {
    const profile = getEtfCurrencyProfile({ ticker: "GLD", assetClass: "Commodities", name: "1oz Gold Bullion" });
    assert.equal(profile.currencyCategory, "commodity");
    assert.equal(profile.currencyBadge, "🪙 Bullion");
});

it("Classifies SA Sovereign Bonds (STXGVI) as ZAR Domestic Debt", () => {
    const profile = getEtfCurrencyProfile({ ticker: "STXGVI", assetClass: "Fixed Income", name: "Satrix SA Bond" });
    assert.equal(profile.currencyCategory, "zar");
    assert.equal(profile.currencyLabel, "ZAR Domestic Debt");
});

// ── 2. Universe Scoring & Quality Score Verification ─────────────────────
console.log("\n--- 2. ETF QUALITY SCORE ATTRIBUTION ---");

it("Generates valid Universal Quality Scores (0-100) for all universe ETFs", () => {
    const universe = getScoredEtfUniverse();
    assert.ok(universe.length > 50, `Expected at least 50 ETFs, got ${universe.length}`);

    universe.forEach(item => {
        assert.ok(typeof item.score === "number", `Expected number score for ${item.ticker}`);
        assert.ok(item.score >= 0 && item.score <= 100, `Score out of bounds for ${item.ticker}: ${item.score}`);
        assert.ok(["ELITE", "STRONG", "SOUND", "MODERATE", "CAUTION"].includes(item.rating.toUpperCase()), `Unexpected rating for ${item.ticker}: ${item.rating}`);
        assert.ok(item.currencyProfile && item.currencyProfile.currencyLabel, `Missing currency profile for ${item.ticker}`);
    });
});

it("STX40 receives high score and detailed 9-pillar breakdown", () => {
    const stx40 = {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        ter: 0.12,
        yield: 3.5,
        r250: 14.2,
        volatility: 12.5,
        sharpe: 0.55
    };
    const score = calculateEtfQualityScore(stx40);
    assert.ok(score.total >= 70, `Expected score >= 70, got ${score.total}`);
    assert.ok(score.pillars.performance && score.pillars.risk && score.pillars.cost);
});

console.log("\n================================================================================");
console.log(`  RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================\n");

if (failed > 0) process.exit(1);
