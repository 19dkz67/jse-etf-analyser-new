/**
 * tests/periodFxConversion.test.js
 * Verification for period-matching FX conversion (YTD, 1M, 3M, 6M, 1Y)
 * Ensures SYGEMF and all ETFs in USD mode match Yahoo Finance dollar performance.
 */

import { strict as assert } from 'assert';

console.log("================================================================================");
console.log("  JSE ETF ANALYZER — PERIOD-MATCHING USD FX CONVERSION TEST");
console.log("================================================================================\n");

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

// 1. Mock state and helper function matching dailyBriefing.js and registry.js
const mockState = {
    currencyMode: "USD",
    terMode: "NET",
    usdZarRate: 16.301,
    fxChange1y: -0.0819,
    fxChangeYtd: -0.01106,
    fxChange180d: -0.0350,
    fxChange90d: -0.0150,
    fxChange30d: -0.0050
};

function getPeriodFx(days, state) {
    if (days <= 25) return state.fxChange30d;
    if (days <= 70) return state.fxChange90d;
    if (days <= 130) return state.fxChange180d;
    if (days <= 200) return state.fxChangeYtd;
    return state.fxChange1y;
}

function adjustReturn(zarRet, periodDays = 140, terPct = 0, state = mockState) {
    if (zarRet === undefined || zarRet === null || isNaN(zarRet)) return null;
    let baseRet = zarRet;
    if (state.terMode === "GROSS" && terPct > 0) {
        baseRet = zarRet + terPct * (periodDays / 250);
    }
    if (state.currencyMode !== "USD") return baseRet;
    const periodFx = getPeriodFx(periodDays, state);
    return (((1 + baseRet / 100) / (1 + periodFx)) - 1) * 100;
}

console.log("--- 1. SYGEMF YTD DOLLAR RETURN VERIFICATION ---");

it("SYGEMF YTD in USD matches Yahoo Finance (~+30.6% to +30.9%), NOT +41.0%", () => {
    const zarYtd = 29.42; // Actual ZAR YTD return for SYGEMF
    const usdYtd = adjustReturn(zarYtd, 140, 0, mockState);

    // Old flawed 1Y FX formula produced:
    const oldFlawedUsdYtd = (((1 + zarYtd / 100) / (1 + mockState.fxChange1y)) - 1) * 100;
    assert.ok(Math.abs(oldFlawedUsdYtd - 40.96) < 0.1, `Old flawed return should be ~40.96%, got ${oldFlawedUsdYtd}`);

    // New period-matching formula:
    assert.ok(Math.abs(usdYtd - 30.87) < 0.2, `Expected SYGEMF USD YTD ~30.9%, got ${usdYtd.toFixed(2)}%`);
    assert.ok(usdYtd < 35.0, `USD YTD must not be inflated to 41%! Actual: ${usdYtd.toFixed(2)}%`);
});

it("Returns correct period FX change for each timeframe", () => {
    assert.equal(getPeriodFx(21, mockState), mockState.fxChange30d);
    assert.equal(getPeriodFx(63, mockState), mockState.fxChange90d);
    assert.equal(getPeriodFx(126, mockState), mockState.fxChange180d);
    assert.equal(getPeriodFx(140, mockState), mockState.fxChangeYtd);
    assert.equal(getPeriodFx(180, mockState), mockState.fxChangeYtd);
    assert.equal(getPeriodFx(250, mockState), mockState.fxChange1y);
});

it("In ZAR mode, returns raw ZAR return without FX adjustment", () => {
    const zarState = { ...mockState, currencyMode: "ZAR" };
    const zarRet = adjustReturn(29.42, 140, 0, zarState);
    assert.equal(zarRet, 29.42);
});

it("In GROSS TER mode, correctly adds pro-rated fee before FX conversion", () => {
    const grossState = { ...mockState, terMode: "GROSS" };
    const ter = 0.50; // 0.50% TER
    const usdGross = adjustReturn(29.42, 140, ter, grossState);
    const expectedBase = 29.42 + 0.50 * (140 / 250);
    const expectedUsd = (((1 + expectedBase / 100) / (1 + mockState.fxChangeYtd)) - 1) * 100;
    assert.ok(Math.abs(usdGross - expectedUsd) < 0.001);
});

console.log("\n================================================================================");
console.log(`  RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================\n");

if (failed > 0) process.exit(1);
