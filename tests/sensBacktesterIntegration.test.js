/**
 * tests/sensBacktesterIntegration.test.js
 * JSE ETF Intelligence Platform — SENS Corporate Event Stress Testing & Backtester Integration Test Suite
 */

if (typeof globalThis.window === "undefined") {
    globalThis.window = {
        etfs: [],
        allocations: {},
        portfolios: [],
        location: { search: "" },
        activeLastBacktestResults: null
    };
}

if (typeof globalThis.document === "undefined") {
    // Lightweight mock DOM element factory
    class MockElement {
        constructor(id = "", tagName = "div") {
            this.id = id;
            this.tagName = tagName.toUpperCase();
            this.innerHTML = "";
            this.style = {};
            this.dataset = {};
            this.classList = {
                classes: new Set(),
                add(c) { this.classes.add(c); },
                remove(c) { this.classes.delete(c); },
                contains(c) { return this.classes.has(c); },
                toggle(c, force) {
                    if (force === undefined) {
                        if (this.classes.has(c)) this.classes.delete(c);
                        else this.classes.add(c);
                    } else if (force) this.classes.add(c);
                    else this.classes.delete(c);
                }
            };
            this._listeners = {};
        }

        addEventListener(event, fn) {
            if (!this._listeners[event]) this._listeners[event] = [];
            this._listeners[event].push(fn);
        }

        dispatchEvent(event, data = {}) {
            if (this._listeners[event]) {
                this._listeners[event].forEach(fn => fn({ target: this, ...data }));
            }
        }

        querySelector(sel) {
            const all = this.querySelectorAll(sel);
            return all.length > 0 ? all[0] : null;
        }

        querySelectorAll(sel) {
            const results = [];
            const isId = sel.startsWith("#");
            const isClass = sel.startsWith(".");
            const targetName = sel.replace(/^[#.]/, "");

            const scan = (node) => {
                if (isId && node.id === targetName) results.push(node);
                if (isClass && node.classList.contains(targetName)) results.push(node);
                if (node.children) node.children.forEach(scan);
            };
            scan(this);
            return results;
        }

        scrollIntoView() {}
    }

    const elementsStore = {};

    globalThis.document = {
        getElementById(id) {
            if (!elementsStore[id]) {
                elementsStore[id] = new MockElement(id);
            }
            return elementsStore[id];
        },
        createElement(tagName) {
            return new MockElement("", tagName);
        },
        querySelectorAll(sel) {
            const isClass = sel.startsWith(".");
            const target = sel.replace(/^\./, "");
            const res = [];
            Object.values(elementsStore).forEach(el => {
                if (isClass && el.classList.contains(target)) res.push(el);
            });
            return res;
        },
        querySelector(sel) {
            const all = this.querySelectorAll(sel);
            return all.length > 0 ? all[0] : null;
        }
    };
}

import {
    computePortfolioCompanyExposures,
    calculateSensEventShock,
    projectSensTimelineMarkers,
    PREDEFINED_SENS_SCENARIOS,
    HISTORICAL_SENS_TIMELINE_EVENTS,
    KNOWN_SECURITIES
} from "../js/modules/sensStressModel.js";

import {
    SENS_CORPORATE_SCENARIOS,
    simulateSensCorporateStressTest
} from "../js/modules/scenarios.js";

import {
    renderBacktesterView
} from "../js/modules/tools.js";

function assert(condition, message) {
    if (!condition) {
        console.error(`  ✕ [FAIL]: ${message}`);
        throw new Error(message);
    }
    console.log(`  ✓ [PASS]: ${message}`);
}

function assertApprox(actual, expected, tol = 1e-2, message = "") {
    const diff = Math.abs(actual - expected);
    if (diff > tol) {
        console.error(`  ✕ [FAIL]: ${message} (Expected ~${expected}, got ${actual})`);
        throw new Error(`Expected ~${expected}, got ${actual}`);
    }
    console.log(`  ✓ [PASS]: ${message}`);
}

console.log("================================================================================");
console.log("  JSE ETF BACKTESTER & SENS CORPORATE EVENT STRESS SUITE");
console.log("================================================================================\n");

let passed = 0;

// Setup canonical mock ETF dataset with verified topHoldings
const mockEtfs = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "Equity",
        topHoldings: [
            { name: "Naspers Ltd - N Shares", weight: 12.58 },
            { name: "FirstRand Ltd", weight: 6.15 },
            { name: "Gold Fields Ltd", weight: 5.82 },
            { name: "Standard Bank Group Ltd", weight: 5.12 },
            { name: "Capitec Bank Holdings Ltd", weight: 4.88 },
            { name: "Anglo American plc", weight: 4.60 },
            { name: "Sasol Ltd", weight: 3.90 },
            { name: "Shoprite Holdings Ltd", weight: 3.50 }
        ],
        history: [100, 102, 101, 105, 108, 110]
    },
    {
        ticker: "STXRES",
        name: "Satrix Resources ETF",
        assetClass: "Commodities/Resources",
        topHoldings: [
            { name: "Gold Fields Ltd", weight: 14.20 },
            { name: "Anglo American plc", weight: 13.50 },
            { name: "Sasol Ltd", weight: 8.80 },
            { name: "Sibanye Stillwater Ltd", weight: 7.40 },
            { name: "Impala Platinum Holdings Ltd", weight: 6.90 }
        ],
        history: [100, 103, 107, 106, 112, 115]
    },
    {
        ticker: "STXFIN",
        name: "Satrix Financial 15 ETF",
        assetClass: "Financials",
        topHoldings: [
            { name: "FirstRand Ltd", weight: 19.80 },
            { name: "Standard Bank Group Ltd", weight: 16.40 },
            { name: "Capitec Bank Holdings Ltd", weight: 14.10 },
            { name: "Sanlam Ltd", weight: 11.20 }
        ],
        history: [100, 101, 102, 104, 105, 107]
    },
    {
        ticker: "GLD",
        name: "1nvest Gold ETF",
        assetClass: "Commodity",
        topHoldings: [
            { name: "Physical Vaulted Bullion (Gold)", weight: 100.0 }
        ],
        history: [100, 101, 103, 102, 104, 105]
    }
];

window.etfs = mockEtfs;

try {
    // -------------------------------------------------------------------------
    // 1. CONSTITUENT LOOK-THROUGH EXPOSURE AGGREGATION
    // -------------------------------------------------------------------------
    console.log("--- 1. CONSTITUENT LOOK-THROUGH EXPOSURE AGGREGATION ---");

    // Scenario A: Single ETF (100% STX40)
    const exposuresA = computePortfolioCompanyExposures({ "STX40": 100 }, mockEtfs);
    assert(Array.isArray(exposuresA), "computePortfolioCompanyExposures returns an array");
    assert(exposuresA.length >= 7, "Single ETF basket captures all mapped underlying holdings");
    
    const npnExpA = exposuresA.find(e => e.companyTicker === "NPN");
    assert(npnExpA !== undefined, "Naspers (NPN) identified in STX40");
    assertApprox(npnExpA.effectiveWeightPct, 12.58, 0.01, "NPN effective look-through weight is exactly 12.58%");
    assert(npnExpA.contributingEtfs.length === 1, "NPN held via 1 ETF in STX40");
    assert(npnExpA.contributingEtfs[0].etfTicker === "STX40", "Contributing ETF is STX40");
    passed += 4;

    // Scenario B: Multi-ETF Basket (50% STX40 + 50% STXRES)
    // Gold Fields: (50% * 5.82%) + (50% * 14.20%) = 2.91% + 7.10% = 10.01%
    // Anglo American: (50% * 4.60%) + (50% * 13.50%) = 2.30% + 6.75% = 9.05%
    // Sasol: (50% * 3.90%) + (50% * 8.80%) = 1.95% + 4.40% = 6.35%
    const exposuresB = computePortfolioCompanyExposures({ "STX40": 50, "STXRES": 50 }, mockEtfs);
    const gfiExpB = exposuresB.find(e => e.companyTicker === "GFI");
    assert(gfiExpB !== undefined, "Gold Fields (GFI) identified in multi-ETF basket");
    assertApprox(gfiExpB.effectiveWeightPct, 10.01, 0.02, "GFI aggregated look-through weight = 10.01%");
    assert(gfiExpB.contributingEtfs.length === 2, "GFI aggregates across both STX40 and STXRES");

    const aglExpB = exposuresB.find(e => e.companyTicker === "AGL");
    assertApprox(aglExpB.effectiveWeightPct, 9.05, 0.02, "AGL aggregated look-through weight = 9.05%");

    // Verify descending order
    for (let i = 0; i < exposuresB.length - 1; i++) {
        assert(exposuresB[i].effectiveWeightPct >= exposuresB[i + 1].effectiveWeightPct, "Exposures strictly sorted in descending weight order");
    }
    passed += 5;

    // Scenario C: Empty or non-holding basket
    const emptyExposures = computePortfolioCompanyExposures({}, mockEtfs);
    assert(Array.isArray(emptyExposures) && emptyExposures.length === 0, "Empty allocations cleanly yield empty exposures array");
    passed++;

    // -------------------------------------------------------------------------
    // 2. SENS CORPORATE EVENT SHOCK MATHEMATICAL TRANSMISSION
    // -------------------------------------------------------------------------
    console.log("\n--- 2. SENS EVENT SHOCK TRANSMISSION & BPS/ZAR SOLVER ---");

    // Portfolio: 40% STX40, 30% STXRES, 30% GLD (Base: R 500,000)
    // Naspers: only in STX40 (12.58%) -> Look-through weight = 40% * 12.58% = 5.032%
    // Shock: +10.0% Earnings Beat
    // Net Return Shock = 5.032% * 10% / 100 = +0.5032% (~0.50%)
    // Basis Points = +50 bps
    // Capital Change = R 500,000 * 0.005032 = +R 2,516
    // Projected Value = R 502,516
    const shockResultPositive = calculateSensEventShock({
        allocations: { "STX40": 40, "STXRES": 30, "GLD": 30 },
        etfsList: mockEtfs,
        companyTicker: "NPN",
        shockPct: 10.0,
        portfolioBaseValue: 500000
    });

    assertApprox(shockResultPositive.effectiveWeightPct, 5.03, 0.02, "NPN effective look-through weight in 40/30/30 basket is 5.03%");
    assertApprox(shockResultPositive.portfolioImpactPct, 0.50, 0.02, "Portfolio return shock is +0.50%");
    assert(Math.abs(shockResultPositive.impactBps - 50) <= 2, "Portfolio basis points impact is ~50 bps");
    assert(Math.abs(shockResultPositive.impactZar - 2516) <= 20, "Portfolio ZAR capital change is ~+R 2,516");
    assert(Math.abs(shockResultPositive.projectedValue - 502516) <= 20, "Post-shock valuation is ~R 502,516");
    assert(shockResultPositive.contributingEtfs.length === 1, "Identifies STX40 as the sole transmitting vehicle");
    passed += 6;

    // Test Negative Impairment Shock: -18.0% on Sasol (SOL)
    // Sasol is in STX40 (3.90% * 0.4 = 1.56%) + STXRES (8.80% * 0.3 = 2.64%) -> 4.20%
    // Portfolio Return Shock = 4.20% * -18% / 100 = -0.756% (~ -0.76%)
    // Basis Points = -76 bps
    // Capital Change on R 1,000,000 = -R 7,560
    const shockResultNegative = calculateSensEventShock({
        allocations: { "STX40": 40, "STXRES": 30, "GLD": 30 },
        etfsList: mockEtfs,
        companyTicker: "SOL",
        shockPct: -18.0,
        portfolioBaseValue: 1000000
    });

    assertApprox(shockResultNegative.effectiveWeightPct, 4.20, 0.05, "SOL aggregated weight is 4.20%");
    assertApprox(shockResultNegative.portfolioImpactPct, -0.76, 0.05, "SOL return shock is -0.76%");
    assert(shockResultNegative.impactBps < 0, "Basis points impact is negative for adverse shock");
    assert(shockResultNegative.impactZar < 0, "Capital change is negative for adverse shock");
    assert(shockResultNegative.projectedValue < 1000000, "Projected value is lower than base value");
    assert(shockResultNegative.contributingEtfs.length === 2, "Transmits across both STX40 and STXRES");
    passed += 6;

    // Test Zero Holding Security
    const shockResultZero = calculateSensEventShock({
        allocations: { "GLD": 100 },
        etfsList: mockEtfs,
        companyTicker: "NPN",
        shockPct: 25.0,
        portfolioBaseValue: 500000
    });
    assert(shockResultZero.effectiveWeightPct === 0, "Zero weight for security not held by basket");
    assert(shockResultZero.portfolioImpactPct === 0, "Zero return shock");
    assert(shockResultZero.impactBps === 0, "Zero bps impact");
    assert(shockResultZero.impactZar === 0, "Zero ZAR impact");
    assert(shockResultZero.projectedValue === 500000, "Base value preserved exactly");
    passed += 5;

    // -------------------------------------------------------------------------
    // 3. SCENARIOS MODULE INTEGRATION & PREDEFINED CATALOG
    // -------------------------------------------------------------------------
    console.log("\n--- 3. SCENARIOS MODULE & PREDEFINED SENS STRESS RUNNER ---");

    assert(Array.isArray(PREDEFINED_SENS_SCENARIOS), "PREDEFINED_SENS_SCENARIOS exported as array");
    assert(PREDEFINED_SENS_SCENARIOS.length >= 6, "At least 6 predefined landmark scenarios available");
    assert(Array.isArray(SENS_CORPORATE_SCENARIOS), "SENS_CORPORATE_SCENARIOS exported in scenarios.js");
    assert(SENS_CORPORATE_SCENARIOS.length === PREDEFINED_SENS_SCENARIOS.length, "scenarios.js registers full SENS corporate catalog");

    // Execute simulateSensCorporateStressTest
    const simResult = simulateSensCorporateStressTest({
        companyTicker: "GFI",
        shockPct: 15.0,
        customAllocations: { "STXRES": 70, "STX40": 30 },
        portfolioBaseValue: 750000
    });

    assert(simResult.companyTicker === "GFI", "simResult matches companyTicker");
    assert(simResult.shockPct === 15.0, "simResult matches shockPct");
    assert(simResult.effectiveLookThroughWeightPct > 0, "Calculates positive effective look-through weight");
    assert(simResult.portfolioImpactPct > 0, "Calculates positive portfolio impact");
    assert(simResult.capitalChangeZar > 0, "Calculates positive capital change");
    assert(typeof simResult.disclaimer === "string" && simResult.disclaimer.includes("Hypothetical"), "Includes institutional disclaimer");
    passed += 10;

    // -------------------------------------------------------------------------
    // 4. HISTORICAL SENS TIMELINE MARKERS & SVG PROJECTION
    // -------------------------------------------------------------------------
    console.log("\n--- 4. HISTORICAL SENS TIMELINE MARKERS & SVG PROJECTION ---");

    assert(Array.isArray(HISTORICAL_SENS_TIMELINE_EVENTS), "HISTORICAL_SENS_TIMELINE_EVENTS exported as array");
    assert(HISTORICAL_SENS_TIMELINE_EVENTS.length >= 8, "Contains at least 8 curated historical SENS events");

    // Mock backtest time series spanning 2024-01-01 to 2026-03-31 (756 days)
    const mockDailyDates = [];
    const mockDailyPortVals = [];
    const startTs = new Date("2024-01-02T00:00:00Z").getTime();
    const endTs = new Date("2026-03-31T00:00:00Z").getTime();
    const step = (endTs - startTs) / 100;
    for (let i = 0; i < 100; i++) {
        mockDailyDates.push(new Date(startTs + i * step).toISOString().split("T")[0]);
        mockDailyPortVals.push(500000 + i * 1500);
    }

    const mockResults = {
        dailyDates: mockDailyDates,
        dailyPortVals: mockDailyPortVals,
        finalValue: 650000
    };

    const markers = projectSensTimelineMarkers(
        mockResults,
        HISTORICAL_SENS_TIMELINE_EVENTS,
        { "STX40": 60, "STXRES": 40 },
        mockEtfs
    );

    assert(Array.isArray(markers), "projectSensTimelineMarkers returns an array");
    assert(markers.length > 0, "Filters and projects events within date bounds");

    markers.forEach(m => {
        assert(m.x >= 65 && m.x <= 620, `Marker X coordinate (${m.x}px) strictly within chart bounds [65, 620]`);
        assert(m.y >= 20 && m.y <= 215, `Marker Y coordinate (${m.y}px) strictly within chart bounds [20, 215]`);
        assert(typeof m.event.companyTicker === "string", "Marker retains companyTicker");
        assert(typeof m.event.headline === "string", "Marker retains headline");
        assert(typeof m.lookThroughImpactPct === "number", "Marker computes look-through portfolio impact");
    });
    passed += 6;

    // -------------------------------------------------------------------------
    // 5. BACKTESTER UI DOM RENDERING & SENS STRESS LAB MOUNT
    // -------------------------------------------------------------------------
    console.log("\n--- 5. BACKTESTER UI DOM RENDERING & SENS LAB MOUNT ---");

    const backtesterContainer = document.getElementById("backtester-tool-panel");
    assert(backtesterContainer !== null, "Mock DOM panel container ready");

    // Invoke renderBacktesterView()
    renderBacktesterView();

    const htmlContent = backtesterContainer.innerHTML;
    assert(htmlContent.length > 1000, "renderBacktesterView outputs comprehensive HTML view");
    assert(htmlContent.includes("id=\"sens-stress-lab-card\""), "SENS Corporate Event Stress Lab card is rendered into DOM");
    assert(htmlContent.includes("id=\"chk-bt-sens-timeline-markers\""), "SENS Timeline Markers checkbox toggle is rendered into DOM");
    assert(htmlContent.includes("id=\"btn-bt-sens-lab\""), "SENS Event Shocks action button is rendered into header");
    assert(htmlContent.includes("id=\"sens-sim-company-select\""), "SENS Target Company dropdown selector is rendered into DOM");
    assert(htmlContent.includes("id=\"sens-sim-shock-slider\""), "SENS Price Shock slider is rendered into DOM");
    assert(htmlContent.includes("class=\"sens-exposure-pill"), "Top JSE constituent company exposure pills are rendered");
    assert(htmlContent.includes("btn-sens-preset-scenario"), "Predefined 1-click scenario preset buttons are rendered");
    assert(htmlContent.includes("id=\"btn-sens-apply-initial-shock\""), "Apply Shock to Initial Capital button is rendered");
    assert(htmlContent.includes("sens-timeline-pin"), "SENS timeline pins are rendered in SVG overlay");
    passed += 10;

    console.log("\n================================================================================");
    console.log(`  ALL ${passed} ASSERTIONS PASSED SUCCESSFULLY (100% PASS RATE)`);
    console.log("================================================================================\n");

} catch (err) {
    console.error("\nTEST SUITE FAILED WITH ERROR:");
    console.error(err);
    process.exit(1);
}
