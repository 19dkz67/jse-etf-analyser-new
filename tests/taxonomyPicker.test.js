/**
 * tests/taxonomyPicker.test.js
 * Unit tests for the 2-Level Taxonomy Popover Picker config builders (Asset Class, Risk, Issuer, Sort, ETF Ticker).
 */

import assert from "node:assert/strict";
import {
    buildAssetClassTaxonomyConfig,
    buildGeographyTaxonomyConfig,
    buildVehicleStrategyTaxonomyConfig,
    buildRiskTaxonomyConfig,
    buildIssuerTaxonomyConfig,
    buildSortTaxonomyConfig,
    buildEtfTickerTaxonomyConfig
} from "../js/core/taxonomyPicker.js";

const SAMPLE_ETFS = [
    { ticker: "STX40", name: "Satrix 40 ETF", issuer: "Satrix", assetClass: "SA Equity", risk: "Medium", ter: 0.10, price: 109.5 },
    { ticker: "SYG500", name: "Sygnia Itrix S&P 500 ETF", issuer: "Sygnia", assetClass: "Global Equity", risk: "High", ter: 0.20, price: 128.9 },
    { ticker: "STXGVI", name: "Satrix GOVI Bond ETF", issuer: "Satrix", assetClass: "Fixed Income", risk: "Low", ter: 0.25, price: 96.4 },
    { ticker: "GLD", name: "NewGold Bullion ETF", issuer: "Absa", assetClass: "Commodities", risk: "High", ter: 0.40, price: 650.0 },
    { ticker: "27FGEQ", name: "27four Global Equity AMETF", issuer: "27four", assetClass: "Global Equity", risk: "High", ter: 0.65, price: 18.2 }
];

function mockSelect(options) {
    return {
        options: options.map(([value, textContent]) => ({ value, textContent }))
    };
}

let passed = 0;
function test(name, fn) {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
}

console.log("\n================================================================================");
console.log("  2-LEVEL TAXONOMY PICKER TEST SUITE");
console.log("================================================================================");

test("1. Asset Class taxonomy builder groups classes and computes live ETF counts & AMETF metadata", () => {
    const cfg = buildAssetClassTaxonomyConfig(SAMPLE_ETFS);
    const items = cfg.buildItems(mockSelect([
        ["all", "All Asset Classes"],
        ["SA Equity", "SA Equity"],
        ["Global Equity", "Global Equity"],
        ["Fixed Income", "Fixed Income"],
        ["Commodities", "Commodities"]
    ]));
    assert.equal(items.length, 5);
    assert.equal(items[0].isSpecial, true);
    assert.equal(items[0].count, 5);
    const globalItem = items.find(i => i.value === "Global Equity");
    assert.equal(globalItem.count, 2);
    assert.ok(globalItem.subtitle.includes("1 AMETF"), `Expected AMETF count in subtitle, got "${globalItem.subtitle}"`);
});

test("2. Risk taxonomy builder assigns Defensive/Balanced/Growth levels with live counts", () => {
    const cfg = buildRiskTaxonomyConfig(SAMPLE_ETFS);
    const items = cfg.buildItems(mockSelect([
        ["all", "All Risk Levels"],
        ["Low", "Low Risk"],
        ["Medium", "Medium Risk"],
        ["High", "High Risk"]
    ]));
    assert.equal(items.find(i => i.value === "Low").count, 1);
    assert.equal(items.find(i => i.value === "Medium").count, 1);
    assert.equal(items.find(i => i.value === "High").count, 3);
    assert.equal(items.find(i => i.value === "Low").level1, "defensive");
});

test("3. Issuer taxonomy builder categorizes Core Passive vs Active AMETF houses with counts", () => {
    const cfg = buildIssuerTaxonomyConfig(SAMPLE_ETFS);
    const items = cfg.buildItems(mockSelect([
        ["all", "All Issuers"],
        ["Satrix", "Satrix"],
        ["27four", "27four"]
    ]));
    const satrix = items.find(i => i.value === "Satrix");
    const tf = items.find(i => i.value === "27four");
    assert.equal(satrix.count, 2);
    assert.equal(satrix.level1, "core_sa");
    assert.equal(tf.count, 1);
    assert.equal(tf.level1, "active_ametf");
    assert.ok(tf.badge.includes("AMETF"));
});

test("4. Sort taxonomy builder groups metrics into Quality, Returns, Cost & Yield, and Identity", () => {
    const cfg = buildSortTaxonomyConfig();
    const items = cfg.buildItems(mockSelect([
        ["quality-desc", "Quality Score (High-Low)"],
        ["r250-desc", "1-Year Return (High-Low)"],
        ["ter-asc", "TER Fee (Low-High)"],
        ["ticker-asc", "Ticker (A-Z)"]
    ]));
    assert.equal(items[0].level1, "quality");
    assert.equal(items[1].level1, "returns");
    assert.equal(items[2].level1, "cost_income");
    assert.equal(items[3].level1, "identity");
});

test("5. ETF Ticker taxonomy builder mirrors jse_ai_agents 2-level Asset Class + Geography + ETF/AMETF taxonomy", () => {
    const cfg = buildEtfTickerTaxonomyConfig(SAMPLE_ETFS);
    const items = cfg.buildItems(mockSelect([
        ["", "Select ETF..."],
        ["STX40", "STX40 - Satrix 40"],
        ["SYG500", "SYG500 - Sygnia S&P 500"],
        ["27FGEQ", "27FGEQ - 27four Global Equity AMETF"]
    ]));
    const stx40 = items.find(i => i.value === "STX40");
    const syg500 = items.find(i => i.value === "SYG500");
    const ametf = items.find(i => i.value === "27FGEQ");
    assert.equal(stx40.group, "SA Equity");
    assert.equal(stx40.badge, "ETF");
    assert.ok(syg500.level2.includes("United States"));
    assert.equal(ametf.badge, "AMETF");
    assert.ok(ametf.extraLevel1Tags.includes("AMETF"));
});

test("6. Geography and Vehicle/Strategy taxonomy dropdown builders compute accurate scoped counts", () => {
    const geoCfg = buildGeographyTaxonomyConfig(SAMPLE_ETFS);
    const geoItems = geoCfg.buildItems(mockSelect([
        ["all", "All Regions"],
        ["south_africa", "🇿🇦 South Africa"],
        ["usa", "🇺🇸 United States"],
        ["global", "🌍 Global Developed"]
    ]));
    assert.equal(geoItems[0].count, 5);
    assert.equal(geoItems.find(i => i.value === "usa").count, 1);
    assert.ok(geoItems.find(i => i.value === "global").count >= 1);

    const vsCfg = buildVehicleStrategyTaxonomyConfig(SAMPLE_ETFS);
    const vsItems = vsCfg.buildItems(mockSelect([
        ["all", "All Vehicles & Strategies"],
        ["inst:ETF", "Conventional ETF"],
        ["inst:AMETF", "Active AMETF"],
        ["strat:passive", "Passive Index"]
    ]));
    assert.equal(vsItems.find(i => i.value === "inst:ETF").count, 4);
    assert.equal(vsItems.find(i => i.value === "inst:AMETF").count, 1);
    assert.equal(vsItems.find(i => i.value === "inst:AMETF").level1, "vehicle");
    assert.equal(vsItems.find(i => i.value === "strat:passive").level1, "strategy");
});

console.log("================================================================================");
console.log(`  TAXONOMY PICKER SUITE: ${passed} PASSED, 0 FAILED`);
console.log("================================================================================\n");
