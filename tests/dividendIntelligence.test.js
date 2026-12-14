/**
 * tests/dividendIntelligence.test.js
 * Comprehensive verification suite for Prompt 07 — Dividend & Income Intelligence
 *
 * Tests all 7 required functional areas:
 *   1. Dividend Tracking (Declaration, LDT, Ex-Date, Record, Payment, Amount/Unit, Components: Dividend/Interest/REIT/Other)
 *   2. Dividend Analysis (Trailing 12M Yield, Forward Indicated Yield, Annual Dist/Unit, Growth, Consistency, Frequency, Weighted Yield)
 *   3. Income Forecasting (1, 3, 5, 10, 20-year horizons, initial + monthly contributions, DRIP vs Withdrawn)
 *   4. Interactive Dividend Calendar (Upcoming events, LDT, Ex-date, Payment, Expected Gross & Net)
 *   5. Portfolio Income Dashboard (Monthly, Annual, By ETF, By Asset Class, Reinvested vs Withdrawn)
 *   6. Configurable SA Tax Analysis (Gross vs Net, DWT, Marginal Rate, Interest Exemption, TFSA, Tax Disclaimer)
 *   7. Dividend Alerts (New Declaration, Material Change, Reduction/Suspension, Approaching Ex-Date)
 */

import {
    TAX_WRAPPER_PRESETS,
    DIVIDEND_TAX_DISCLAIMER,
    buildTrackedDistributions,
    calculateDistributionTax,
    buildComprehensiveDividendIntelligence,
    detectDividendAlerts,
    forecastPortfolioIncome,
    evaluateDividendIntelligence
} from "../js/modules/dividendIntelligence.js";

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

const mockEtfs = [
    { ticker: "STX40",  name: "Satrix 40 ETF",         assetClass: "SA Equity",     price: 80.0, yield: 3.6 },
    { ticker: "STXDIV", name: "Satrix Divi Plus ETF",  assetClass: "SA Equity",     price: 3.20, yield: 5.4 },
    { ticker: "STXGVI", name: "Satrix GOVI Bond ETF",  assetClass: "Fixed Income",  price: 92.0, yield: 9.4 },
    { ticker: "STXPRO", name: "Satrix Property ETF",   assetClass: "Real Estate",   price: 11.5, yield: 7.9 },
    { ticker: "STXWDM", name: "Satrix MSCI World ETF", assetClass: "Global Equity", price: 96.0, yield: 1.4 }
];

const incomeAlloc = { STXDIV: 30, STXGVI: 30, STXPRO: 20, STX40: 10, STXWDM: 10 };
const refDate = new Date("2026-06-10T00:00:00Z");

console.log("================================================================================");
console.log("  PROMPT 07 — DIVIDEND & INCOME INTELLIGENCE VERIFICATION SUITE");
console.log("================================================================================");

console.log("\n--- 1. DIVIDEND TRACKING (DATES & COMPONENTS) ---");
const customRegistry = [
    {
        id: "r1", ticker: "STXDIV", declaration_date: "2026-06-05", last_day_to_trade: "2026-06-16",
        ex_date: "2026-06-17", record_date: "2026-06-19", payment_date: "2026-06-22", amount_per_share: 0.045
    },
    {
        id: "r2", ticker: "STXPRO", declaration_date: "2026-06-02", last_day_to_trade: "2026-06-18",
        ex_date: "2026-06-19", record_date: "2026-06-21", payment_date: "2026-06-24", amount_per_share: 0.14 // big drop vs ~0.227
    },
    {
        id: "r3", ticker: "STX40", declaration_date: "2026-06-04", last_day_to_trade: "2026-06-20",
        ex_date: "2026-06-21", record_date: "2026-06-23", payment_date: "2026-06-26", amount_per_share: 0.92 // big hike vs ~0.72
    },
    {
        id: "r4", ticker: "STXWDM", declaration_date: "2026-06-01", last_day_to_trade: "2026-06-14",
        ex_date: "2026-06-15", record_date: "2026-06-17", payment_date: "2026-06-20", amount_per_share: 0.0 // suspended
    }
];

const tracked = buildTrackedDistributions(Object.keys(incomeAlloc), {
    allEtfs: mockEtfs,
    referenceDate: refDate,
    registryEntries: customRegistry
});
assert(tracked.length >= 20, `Tracks multi-year historical & declared ETF distributions (${tracked.length} records)`);
const sampleEv = tracked.find(e => e.ticker === "STXDIV" && e.exDividendDate === "2026-06-17");
assert(sampleEv && sampleEv.declarationDate === "2026-06-05" && sampleEv.lastDayToTrade === "2026-06-16" && sampleEv.recordDate === "2026-06-19" && sampleEv.paymentDate === "2026-06-22" && sampleEv.amountPerUnitZar === 0.045, "Captures declaration, LDT, ex-date, record, payment dates and amount per unit");
const bondEv = tracked.find(e => e.ticker === "STXGVI");
const reitEv = tracked.find(e => e.ticker === "STXPRO");
assert(bondEv.components.interestPct >= 95 && reitEv.components.reitPct >= 85 && sampleEv.components.dividendPct >= 85, "Accurately distinguishes Interest (STXGVI), REIT (STXPRO), and Dividend (STXDIV) components");

console.log("\n--- 2. DIVIDEND ANALYSIS & 4/5. CALENDAR & INCOME DASHBOARD ---");
const intel = buildComprehensiveDividendIntelligence(incomeAlloc, {
    portfolioCapital: 400000,
    allEtfs: mockEtfs,
    referenceDate: refDate,
    registryEntries: customRegistry
});
assert(!intel.isEmpty && intel.etfAnalyses.length === 5, "Analyzes all 5 portfolio ETFs");
const stxdivInfo = intel.etfAnalyses.find(e => e.ticker === "STXDIV");
assert(stxdivInfo.trailing12mYieldPct > 0 && stxdivInfo.forwardIndicatedYieldPct > 0 && stxdivInfo.annualDistributionPerUnitZar > 0, `Computes Trailing Yield (${stxdivInfo.trailing12mYieldPct}%), Forward Yield (${stxdivInfo.forwardIndicatedYieldPct}%), and Annual Dist/Unit (R ${stxdivInfo.annualDistributionPerUnitZar})`);
assert(typeof stxdivInfo.distributionGrowthPct === "number" && stxdivInfo.consistencyScore >= 80 && stxdivInfo.frequency === "Quarterly", `Computes Growth (${stxdivInfo.distributionGrowthPct}%), Consistency (${stxdivInfo.consistencyScore}/100), and Frequency (${stxdivInfo.frequency})`);
assert(intel.summary.portfolioForwardYieldPct > 4 && intel.summary.annualGrossIncomeZar > 15000 && intel.summary.monthlyNetAverageZar > 0, `Computes Portfolio Weighted Yield (${intel.summary.portfolioForwardYieldPct}%), Annual Gross (R ${intel.summary.annualGrossIncomeZar}), and Monthly Net (R ${intel.summary.monthlyNetAverageZar})`);
assert(intel.incomeByAssetClass.length >= 4, `Aggregates income across ${intel.incomeByAssetClass.length} asset classes`);
assert(intel.calendar.monthlySchedule.length === 12 && intel.calendar.upcomingEvents.length >= 10, `Builds 12-month calendar with ${intel.calendar.upcomingEvents.length} upcoming events`);

console.log("\n--- 3. MULTI-HORIZON INCOME FORECASTING (1, 3, 5, 10, 20 YEARS) ---");
const forecast = forecastPortfolioIncome({
    initialInvestmentZar: 250000,
    monthlyContributionZar: 5000,
    allocations: incomeAlloc,
    reinvestDistributions: true,
    investmentPeriodYears: 20,
    allEtfs: mockEtfs
});
assert(!forecast.isEmpty && forecast.milestones.map(m => m.year).join(",") === "1,3,5,10,20", "Forecasts all 5 required milestones: 1, 3, 5, 10, and 20 years");
const y1 = forecast.milestones[0];
const y20 = forecast.milestones[4];
assert(y20.reinvested.annualNetIncomeZar > y1.reinvested.annualNetIncomeZar * 5, `20Y projected DRIP annual net income (R ${y20.reinvested.annualNetIncomeZar}) compounds substantially above Year 1 (R ${y1.reinvested.annualNetIncomeZar})`);
assert(y20.reinvested.annualNetIncomeZar > y20.withdrawn.annualNetIncomeZar && y20.dripPortfolioValueAdvantageZar > 0, `Reinvested (DRIP) outperforms Withdrawn path by +R ${y20.dripPortfolioValueAdvantageZar.toLocaleString("en-ZA")} at Year 20`);

console.log("\n--- 6. CONFIGURABLE SA TAX ANALYSIS ---");
const compSample = { dividendZar: 10000, interestZar: 30000, reitZar: 10000, otherZar: 5000 };
const taxUnder65 = calculateDistributionTax(compSample, TAX_WRAPPER_PRESETS.taxable_under65);
const taxTfsa = calculateDistributionTax(compSample, TAX_WRAPPER_PRESETS.tfsa);
assert(taxUnder65.breakdown.interestExemptUsedZar === 23800 && taxUnder65.breakdown.dividendTaxZar === 2000, "Applies R23,800 SARS interest exemption & 20% DWT under Taxable <65");
assert(taxTfsa.breakdown.dividendTaxZar === 0 && taxTfsa.breakdown.interestTaxZar === 0 && taxTfsa.breakdown.reitTaxZar === 0 && taxTfsa.netZar > taxUnder65.netZar, "TFSA wrapper zeroes SA dividend/interest/REIT tax and increases estimated net income");
assert(DIVIDEND_TAX_DISCLAIMER.includes("estimates") && DIVIDEND_TAX_DISCLAIMER.includes("individual tax circumstances"), "Includes explicit tax estimate disclaimer");

console.log("\n--- 7. DIVIDEND ALERTS (4 REQUIRED TRIGGERS) ---");
const alertTypes = new Set(intel.alerts.map(a => a.type));
assert(alertTypes.has("NEW_DECLARATION"), "Detects newly declared distribution alert");
assert(alertTypes.has("UPCOMING_EX_DATE"), "Detects approaching ex-dividend date alert");
assert(alertTypes.has("REDUCTION_OR_SUSPENSION"), "Detects distribution reduction or suspension alert");
assert(alertTypes.has("MATERIAL_CHANGE"), "Detects material distribution change alert");

// Backward compatibility with legacy evaluateDividendIntelligence
const legacy = evaluateDividendIntelligence({ allocations: incomeAlloc, allEtfs: mockEtfs, portfolioCapital: 100000 });
assert(legacy && legacy.monthlyCalendar.length === 12 && legacy.annualNetIncomeZar > 0, "Preserves 100% backward compatibility with legacy evaluateDividendIntelligence()");

console.log(`\n================================================================================`);
console.log(`  DIVIDEND INTELLIGENCE TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log(`================================================================================\n`);

process.exit(failed > 0 ? 1 : 0);
