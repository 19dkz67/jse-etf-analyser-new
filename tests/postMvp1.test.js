/**
 * tests/postMvp1.test.js
 * JSE ETF Intelligence Platform — POST-MVP 1 Automated Test Suite
 *
 * Validates:
 * 1. Advanced Portfolio Optimization (Markowitz, Max Sharpe, Min Volatility, Risk Parity, Reg 28)
 * 2. Stochastic Monte Carlo Simulator (Dual-mode, percentiles, goal probabilities, drawdown risk)
 * 3. Interactive What-If Lab Sandbox (Snapshots, deltas, qualitative insights)
 * 4. Dividend & Income Intelligence (12M forward cash flow, 20% DWT, calendar waterfall, stability)
 * 5. Richer Alerts Engine (Volatility spikes, drawdown breaches)
 */

import { strict as assert } from "node:assert";
import { 
    computeAnnualizedCovariance,
    calculatePortfolioReturn,
    calculatePortfolioVol,
    solveInverseVolatility,
    solveRiskParity,
    solveOptimalWeights,
    checkConstraints,
    generateEfficientFrontier
} from "../js/modules/advancedOptimizer.js";

import { runMonteCarloSimulation } from "../js/modules/monteCarlo.js";
import { evaluatePortfolioSnapshot, compareWhatIfScenarios } from "../js/modules/whatIfLab.js";
import { evaluateDividendIntelligence, JSE_DISTRIBUTION_PATTERNS } from "../js/modules/dividendIntelligence.js";
import { checkUserAlerts } from "../js/modules/alerts.js";
import { state } from "../js/core/state.js";

console.log("================================================================================");
console.log("  JSE ETF INTELLIGENCE PLATFORM — POST-MVP 1 AUTOMATED TEST SUITE");
console.log("================================================================================\n");

let passedCount = 0;
let failedCount = 0;

function it(desc, fn) {
    try {
        fn();
        console.log(`  ✓ PASS: ${desc}`);
        passedCount++;
    } catch (err) {
        console.error(`  ✗ FAIL: ${desc}`);
        console.error(`    ${err.message}`);
        failedCount++;
    }
}

// ----------------------------------------------------------------------------
// SUITE 1: ADVANCED MULTI-OBJECTIVE OPTIMIZER ENGINE
// ----------------------------------------------------------------------------
console.log("--- 1. ADVANCED PORTFOLIO OPTIMIZER ENGINE ---");

// Mock 3 assets: Asset A (Low Vol SA Bond), Asset B (Mid Vol SA Equity), Asset C (High Vol Global Equity)
const mockEtfs = [
    { ticker: "STXGVI", name: "Satrix SA Govt Bond", assetClass: "Fixed Income", geography: "South Africa", ter: 0.25, yield: 9.2, dividendYield: 9.2 },
    { ticker: "STX40", name: "Satrix Top 40", assetClass: "Equity", geography: "South Africa", ter: 0.15, yield: 3.6, dividendYield: 3.6 },
    { ticker: "SYG500", name: "Sygnia S&P 500", assetClass: "Equity", geography: "Global", ter: 0.20, yield: 1.2, dividendYield: 1.2 }
];

// Generate synthetic return series (250 days)
const nDays = 250;
const returnsMatrix = [
    Array.from({ length: nDays }, (_, i) => 0.0003 + 0.004 * Math.sin(i * 0.1)), // Bond: ~7.5% ret, ~6.3% vol
    Array.from({ length: nDays }, (_, i) => 0.0005 + 0.009 * Math.sin(i * 0.2)), // SA Eq: ~12.5% ret, ~14.2% vol
    Array.from({ length: nDays }, (_, i) => 0.0007 + 0.012 * Math.sin(i * 0.3))  // US Eq: ~17.5% ret, ~18.9% vol
];

const cov = computeAnnualizedCovariance(returnsMatrix);
const expReturns = [0.08, 0.13, 0.17];

it("Covariance matrix is 3x3 symmetric with positive diagonal variances", () => {
    assert.equal(cov.length, 3);
    assert.equal(cov[0].length, 3);
    assert(cov[0][0] > 0, "Asset 0 variance must be positive");
    assert(cov[1][1] > 0, "Asset 1 variance must be positive");
    assert(cov[2][2] > 0, "Asset 2 variance must be positive");
    assert.equal(cov[0][1].toFixed(6), cov[1][0].toFixed(6), "Covariance must be symmetric");
});

it("Inverse volatility solver allocates highest weight to lowest volatility asset", () => {
    const invW = solveInverseVolatility(cov);
    assert.equal(invW.length, 3);
    const sum = invW.reduce((a, b) => a + b, 0);
    assert(Math.abs(sum - 1.0) < 1e-4, "Weights must sum to 1.0");
    // STXGVI (Bond) has lowest vol -> should get highest weight
    assert(invW[0] > invW[1], "Bond weight must exceed SA Equity weight");
    assert(invW[1] > invW[2], "SA Equity weight must exceed Global Equity weight");
});

it("Risk Parity (ERC) solver converges to valid risk-contributing weights", () => {
    const rpW = solveRiskParity(cov);
    assert.equal(rpW.length, 3);
    const sum = rpW.reduce((a, b) => a + b, 0);
    assert(Math.abs(sum - 1.0) < 1e-4, "Risk Parity weights must sum to 1.0");
    assert(rpW[0] > 0 && rpW[1] > 0 && rpW[2] > 0, "All assets should have positive weight");
});

it("Equal Weight solver allocates exact 1/N weights", () => {
    const eqSol = solveOptimalWeights({ etfs: mockEtfs, expectedReturns: expReturns, covMatrix: cov, objective: "equal_weight" });
    assert(eqSol.allocations["STXGVI"] === 33 || eqSol.allocations["STXGVI"] === 34);
    assert(eqSol.allocations["STX40"] === 33 || eqSol.allocations["STX40"] === 34);
    assert(eqSol.allocations["SYG500"] === 33 || eqSol.allocations["SYG500"] === 34);
    const sum = Object.values(eqSol.allocations).reduce((a, b) => a + b, 0);
    assert.equal(sum, 100);
});

it("Maximum Sharpe solver achieves higher Sharpe than Minimum Volatility solver", () => {
    const maxSharpe = solveOptimalWeights({ etfs: mockEtfs, expectedReturns: expReturns, covMatrix: cov, objective: "max_sharpe", rf: 0.075 });
    const minVol = solveOptimalWeights({ etfs: mockEtfs, expectedReturns: expReturns, covMatrix: cov, objective: "min_volatility", rf: 0.075 });

    assert(maxSharpe.sharpeRatio >= minVol.sharpeRatio, "Max Sharpe must have Sharpe >= Min Vol");
    assert(minVol.volatility <= maxSharpe.volatility, "Min Vol must have Volatility <= Max Sharpe");
});

it("Constraint engine enforces single-asset maximum weight ceiling (max 40%)", () => {
    const constrainedSol = solveOptimalWeights({
        etfs: mockEtfs,
        expectedReturns: expReturns,
        covMatrix: cov,
        objective: "max_sharpe",
        constraints: { maxWeight: 0.40 }
    });

    Object.entries(constrainedSol.allocations).forEach(([ticker, w]) => {
        assert(w <= 42, `${ticker} allocation ${w}% exceeds max weight ceiling ~40%`);
    });
});

it("South African Regulation 28 constraints reject excessive foreign exposure", () => {
    // 60% foreign exposure violates 45% Reg 28 limit
    const violatingWeights = [0.10, 0.30, 0.60];
    const compliantWeights = [0.40, 0.30, 0.30];

    const isViolating = checkConstraints(violatingWeights, mockEtfs, { reg28: true });
    const isCompliant = checkConstraints(compliantWeights, mockEtfs, { reg28: true });

    assert.equal(isViolating, false, "60% offshore weight must fail Reg 28 check");
    assert.equal(isCompliant, true, "30% offshore weight must pass Reg 28 check");
});

it("Efficient Frontier generator produces valid curve and scatter points", () => {
    const ef = generateEfficientFrontier({ etfs: mockEtfs, expectedReturns: expReturns, covMatrix: cov });
    assert(ef.frontierPoints.length >= 2, "Must contain at least min vol and max sharpe");
    assert(ef.scatterPoints.length > 50, "Must generate exploration scatter points");
    assert(ef.tangencyPoint != null, "Must identify tangency portfolio");
    assert(ef.minVolPoint != null, "Must identify min vol portfolio");
});

// ----------------------------------------------------------------------------
// SUITE 2: STOCHASTIC MONTE CARLO SIMULATOR
// ----------------------------------------------------------------------------
console.log("\n--- 2. STOCHASTIC MONTE CARLO SIMULATOR ---");

const mcRes = runMonteCarloSimulation({
    initialCapital: 100000,
    monthlyContribution: 5000,
    years: 10,
    expectedReturn: 0.12,
    volatility: 0.14,
    targetGoal: 1500000,
    numSimulations: 500,
    mode: "parametric"
});

it("Monte Carlo final percentiles are strictly monotonically ordered (P10 <= P25 <= P50 <= P75 <= P90)", () => {
    const { p10, p25, median, p75, p90 } = mcRes.finalSummary;
    assert(p10 <= p25, `P10 (${p10}) must be <= P25 (${p25})`);
    assert(p25 <= median, `P25 (${p25}) must be <= Median (${median})`);
    assert(median <= p75, `Median (${median}) must be <= P75 (${p75})`);
    assert(p75 <= p90, `P75 (${p75}) must be <= P90 (${p90})`);
});

it("Monte Carlo probabilities are bounded in [0%, 100%]", () => {
    assert(mcRes.probabilityOfSuccess >= 0 && mcRes.probabilityOfSuccess <= 100);
    assert(mcRes.capitalPreservationProbability >= 0 && mcRes.capitalPreservationProbability <= 100);
    assert(mcRes.probDrawdown20 >= 0 && mcRes.probDrawdown20 <= 100);
    assert(mcRes.probDrawdown30 >= 0 && mcRes.probDrawdown30 <= 100);
});

it("Total deposited principal calculated accurately (R100k start + R5k * 120 mo = R700,000)", () => {
    assert.equal(mcRes.totalDeposited, 700000);
});

it("Historical bootstrap mode executes successfully with historical monthly return series", () => {
    const historicalMonths = [0.02, -0.015, 0.04, 0.01, -0.03, 0.025, 0.015, -0.005, 0.03, 0.01, -0.02, 0.018];
    const bootRes = runMonteCarloSimulation({
        initialCapital: 50000,
        monthlyContribution: 2000,
        years: 5,
        targetGoal: 300000,
        numSimulations: 300,
        mode: "bootstrap",
        historicalMonthlyReturns: historicalMonths
    });

    assert.equal(bootRes.mode, "bootstrap");
    assert(bootRes.finalSummary.median > 50000);
    assert(bootRes.probabilityOfSuccess >= 0 && bootRes.probabilityOfSuccess <= 100);
});

// ----------------------------------------------------------------------------
// SUITE 3: INTERACTIVE WHAT-IF LAB SANDBOX
// ----------------------------------------------------------------------------
console.log("\n--- 3. INTERACTIVE WHAT-IF LAB SANDBOX ---");

const baselinePortfolio = { "STX40": 70, "STXGVI": 30 };
const scenarioPortfolio = { "STX40": 40, "SYG500": 40, "STXGVI": 20 };

const whatIfComparison = compareWhatIfScenarios(
    baselinePortfolio,
    scenarioPortfolio,
    mockEtfs,
    {},
    100000,
    25000 // +R 25,000 cash injection
);

it("What-If comparison evaluates baseline and scenario snapshots", () => {
    assert(whatIfComparison != null);
    assert(whatIfComparison.baseline != null);
    assert(whatIfComparison.scenario != null);
    assert.equal(whatIfComparison.cashInjection, 25000);
});

it("What-If correctly computes offshore exposure delta", () => {
    // Baseline has 0% offshore (STX40 + STXGVI). Scenario has 40% SYG500.
    assert.equal(whatIfComparison.baseline.offshorePct, 0);
    assert.equal(whatIfComparison.scenario.offshorePct, 40);
    assert.equal(whatIfComparison.delta.offshorePct, 40);
});

it("What-If computes delta CAGR and Sharpe ratio", () => {
    const { delta } = whatIfComparison;
    assert(typeof delta.cagr === "number");
    assert(typeof delta.annualizedVol === "number");
    assert(typeof delta.sharpe === "number");
    assert(typeof delta.weightedTer === "number");
});

it("What-If generates qualitative scenario insights list", () => {
    assert(Array.isArray(whatIfComparison.insights));
    assert(whatIfComparison.insights.length > 0);
});

// ----------------------------------------------------------------------------
// SUITE 4: DIVIDEND & INCOME INTELLIGENCE SUITE
// ----------------------------------------------------------------------------
console.log("\n--- 4. DIVIDEND & INCOME INTELLIGENCE SUITE ---");

const divIntel = evaluateDividendIntelligence({
    allocations: { "STXGVI": 40, "STX40": 40, "SYG500": 20 },
    allEtfs: mockEtfs,
    portfolioCapital: 100000
});

it("Dividend intelligence computes weighted yield correctly (40%*9.2 + 40%*3.6 + 20%*1.2 = 5.36%)", () => {
    // 0.40 * 9.2 = 3.68
    // 0.40 * 3.6 = 1.44
    // 0.20 * 1.2 = 0.24
    // Total = 5.36%
    assert(Math.abs(divIntel.weightedYield - 5.36) < 0.05, `Expected ~5.36%, got ${divIntel.weightedYield}%`);
});

it("Calculates gross annual income and deducts 20% SA DWT for net income", () => {
    assert(divIntel.annualGrossIncomeZar > 5000);
    const expectedDwt = Math.round(divIntel.annualGrossIncomeZar * 0.20);
    assert.equal(divIntel.annualDwtZar, expectedDwt);
    assert.equal(divIntel.annualNetIncomeZar, divIntel.annualGrossIncomeZar - expectedDwt);
});

it("Monthly calendar contains 12 months with non-zero distributions in payout months", () => {
    assert.equal(divIntel.monthlyCalendar.length, 12);
    // STX40 and STXGVI pay in Jan (month 1)
    const jan = divIntel.monthlyCalendar[0];
    assert.equal(jan.monthName, "Jan");
    assert(jan.grossZar > 0, "January should have projected cash inflow");
});

it("Calculates benchmark spreads vs JSE ALSI (3.8%) and SARB (7.5%)", () => {
    const { benchmarks } = divIntel;
    assert.equal(benchmarks.jseAlsiYield, 3.80);
    assert.equal(benchmarks.sarbCashRate, 7.50);
    assert(benchmarks.spreadVsAlsi > 0, "5.36% yield should be positive spread over ALSI");
    assert(benchmarks.spreadVsSarb < 0, "5.36% yield should be negative spread vs 7.5% cash");
});

it("Dividend stability rating is assigned a valid score and rating grade", () => {
    assert(divIntel.stabilityScore >= 0 && divIntel.stabilityScore <= 100);
    assert(["EXCELLENT", "GOOD", "MODERATE"].includes(divIntel.stabilityRating));
});

// ----------------------------------------------------------------------------
// SUITE 5: RICHER ALERTS ENGINE (VOLATILITY & DRAWDOWN)
// ----------------------------------------------------------------------------
console.log("\n--- 5. RICHER ALERTS ENGINE (VOLATILITY & DRAWDOWN) ---");

// Set up mock state alerts
state.userAlerts = [
    { id: "alt_vol_1", type: "volatility", ticker: "STX40", condition: "above", threshold: 15.0, active: true },
    { id: "alt_dd_1", type: "drawdown", ticker: "SYG500", condition: "above", threshold: 10.0, active: true },
    { id: "alt_price_1", type: "price", ticker: "STXGVI", condition: "below", threshold: 80.0, active: true }
];

const mockAlertEtfs = [
    { ticker: "STX40", price: 78.50, volatility: 18.2, drawdown: 6.4 },
    { ticker: "SYG500", price: 110.00, volatility: 14.5, drawdown: 12.8 },
    { ticker: "STXGVI", price: 85.00, volatility: 7.2, drawdown: 2.1 }
];

const alertResults = checkUserAlerts(mockAlertEtfs, { "STX40": 50, "SYG500": 50 });

it("Volatility spike alert triggers when ETF volatility (18.2%) exceeds threshold (15.0%)", () => {
    const volTrigger = alertResults.triggered.find(a => a.id === "alt_vol_1");
    assert(volTrigger != null, "Volatility alert must be triggered");
    assert(volTrigger.triggerReason.includes("annualized volatility"));
});

it("Drawdown breach alert triggers when ETF drawdown (12.8%) exceeds threshold (10.0%)", () => {
    const ddTrigger = alertResults.triggered.find(a => a.id === "alt_dd_1");
    assert(ddTrigger != null, "Drawdown alert must be triggered");
    assert(ddTrigger.triggerReason.includes("drawdown"));
});

it("Price alert does NOT trigger when price (R 85.00) is ABOVE threshold (R 80.00)", () => {
    const priceTrigger = alertResults.triggered.find(a => a.id === "alt_price_1");
    assert.equal(priceTrigger, undefined, "Price alert must NOT trigger");
});

it("Total triggered alerts count matches expected active violations (2 triggered)", () => {
    assert.equal(alertResults.triggeredCount, 2);
});

// ----------------------------------------------------------------------------
// SUMMARY
// ----------------------------------------------------------------------------
console.log("\n================================================================================");
console.log(`  POST-MVP 1 RESULTS: ${passedCount} PASSED, ${failedCount} FAILED`);
console.log("================================================================================\n");

if (failedCount > 0) {
    process.exit(1);
}
