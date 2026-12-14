/**
 * tests/advancedPortfolioTracker.test.js
 * Comprehensive verification suite for Prompt 09 — Advanced Portfolio Tracker & Investment Simulator
 *
 * Verifies all 9 required pillars:
 *  1. Portfolio Management (Retirement, Long-Term Growth, Income, Education, Speculative, TFSA templates)
 *  2. Transaction Management (BUY, SELL, DIVIDEND, DRIP, Brokerage Fees, Other Costs, Deposits & Withdrawals)
 *  3. Investment Performance (Market Value, Cost Basis, Realised/Unrealised G&L, Total Return, TWR, XIRR, CAGR, Dividend Income, Portfolio TER)
 *  4. Contributions (Recurring Monthly + Annual Step-Up + Scheduled Once-Off Investments)
 *  5. Investment Simulator (6 What-If Levers + Baseline Comparison + Rebalancing Drift)
 *  6. Benchmarking (FTSE/JSE Top 40, All Share, S&P 500, MSCI World, Blended & Custom Blend)
 *  7. Data Import (CSV & Excel templates, parsing, row validation, duplicate detection)
 *  8. Portfolio History & Actual vs Original Strategy Comparison
 *  9. Security (Client Web Crypto Vault prefixes + Server AES-256-GCM round-trip & cross-user AAD protection)
 */

import { createRequire } from "module";
import {
    PORTFOLIO_TEMPLATES,
    BENCHMARK_DEFINITIONS,
    calculateXIRR,
    computePortfolioPerformance,
    comparePortfolioAgainstBenchmark
} from "../js/modules/tracker/portfolioAnalyticsEngine.js";
import { runInvestmentSimulation } from "../js/modules/tracker/investmentSimulatorEngine.js";
import {
    generateCsvImportTemplate,
    generateExcelImportTemplate,
    parseAndValidateImportFile
} from "../js/modules/tracker/transactionImporter.js";
import { isSensitiveVaultKey } from "../js/core/localVault.js";

const require = createRequire(import.meta.url);
const { encryptTransactionPayload, decryptTransactionRow } = require("../server/lib/vaultCrypto.js");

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
console.log("  PROMPT 09 — ADVANCED PORTFOLIO TRACKER & INVESTMENT SIMULATOR TEST SUITE");
console.log("================================================================================");

// ─── 1. PORTFOLIO MANAGEMENT TEMPLATES ────────────────────────────────────────
console.log("\n--- 1. PORTFOLIO MANAGEMENT (MULTI-PORTFOLIO TEMPLATES) ---");
const tplKeys = Object.keys(PORTFOLIO_TEMPLATES);
assert(tplKeys.includes("retirement"), "Supports Retirement Portfolio template");
assert(tplKeys.includes("growth"), "Supports Long-Term Growth Portfolio template");
assert(tplKeys.includes("income"), "Supports Income Portfolio template");
assert(tplKeys.includes("education"), "Supports Education Portfolio template");
assert(tplKeys.includes("speculative"), "Supports Speculative Portfolio template");
assert(tplKeys.includes("tfsa") && PORTFOLIO_TEMPLATES.tfsa.isTfsa === true, "Supports TFSA Portfolio template");
assert(
    Object.values(PORTFOLIO_TEMPLATES).every(t => {
        const s = Object.values(t.targetAllocations).reduce((a, b) => a + b, 0);
        return Math.abs(s - 100) < 0.01;
    }),
    "Every portfolio template target allocation sums to exactly 100%"
);

// ─── 2 & 3. TRANSACTION MANAGEMENT & 10-METRIC PERFORMANCE ENGINE ─────────────
console.log("\n--- 2 & 3. TRANSACTIONS & 10-METRIC INVESTMENT PERFORMANCE ---");
const mockUniverse = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        ter: 0.10,
        dividendYield: 3.6,
        price: 85.0,
        historyDates: ["2024-01-01", "2024-06-30", "2025-01-01", "2025-06-30", "2026-01-01"],
        history: [70.0, 74.0, 78.0, 81.5, 85.0]
    },
    {
        ticker: "STXWDM",
        name: "Satrix MSCI World ETF",
        assetClass: "Global Equity",
        ter: 0.35,
        dividendYield: 1.4,
        price: 110.0,
        historyDates: ["2024-01-01", "2024-06-30", "2025-01-01", "2025-06-30", "2026-01-01"],
        history: [80.0, 88.0, 96.0, 102.0, 110.0]
    },
    {
        ticker: "STXGVI",
        name: "Satrix GOVI Bond ETF",
        assetClass: "Fixed Income",
        ter: 0.25,
        dividendYield: 9.2,
        price: 92.0,
        historyDates: ["2024-01-01", "2024-06-30", "2025-01-01", "2025-06-30", "2026-01-01"],
        history: [82.0, 85.0, 87.5, 90.0, 92.0]
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        assetClass: "Global Equity",
        ter: 0.20,
        dividendYield: 1.2,
        price: 120.0,
        historyDates: ["2024-01-01", "2024-06-30", "2025-01-01", "2025-06-30", "2026-01-01"],
        history: [90.0, 98.0, 106.0, 113.0, 120.0]
    },
    {
        ticker: "STXCAP",
        name: "Satrix Capped All Share ETF",
        assetClass: "SA Equity",
        ter: 0.15,
        dividendYield: 3.8,
        price: 58.0,
        historyDates: ["2024-01-01", "2024-06-30", "2025-01-01", "2025-06-30", "2026-01-01"],
        history: [48.0, 50.5, 53.0, 55.5, 58.0]
    }
];

// Analytical XIRR check: -R10,000 on 2024-01-01 -> +R12,100 on 2026-01-01 (exactly 2 years) => XIRR ~ 10.00%
const exactXirr = calculateXIRR([
    { date: "2024-01-01", amount: -10000 },
    { date: "2026-01-01", amount: 12100 }
]);
assert(exactXirr !== null && Math.abs(exactXirr - 10.0) < 0.15, `XIRR solver computes exact analytical 10.00% IRR (got ${exactXirr}%)`);

const sampleCash = [
    { entry_date: "2024-01-01", type: "DEPOSIT", amount: 100000 },
    { entry_date: "2025-01-01", type: "DEPOSIT", amount: 20000 },
    { entry_date: "2025-07-01", type: "WITHDRAW", amount: 5000 }
];
const sampleTxs = [
    { trade_date: "2024-01-02", type: "BUY", ticker: "STX40", quantity: 500, price_per_share: 70.0, brokerage_fees: 87.50, other_costs: 105.00 },
    { trade_date: "2024-01-02", type: "BUY", ticker: "STXWDM", quantity: 500, price_per_share: 80.0, brokerage_fees: 100.00, other_costs: 120.00 },
    { trade_date: "2024-07-15", type: "DIVIDEND", ticker: "STX40", amount: 1250.00, brokerage_fees: 0, other_costs: 250.00 },
    { trade_date: "2025-01-03", type: "BUY", ticker: "STXGVI", quantity: 200, price_per_share: 87.5, brokerage_fees: 43.75, other_costs: 52.50 },
    { trade_date: "2025-06-30", type: "DRIP", ticker: "STXWDM", quantity: 5.0, price_per_share: 102.0, amount: 510.0, brokerage_fees: 0, other_costs: 0 },
    { trade_date: "2025-09-01", type: "SELL", ticker: "STX40", quantity: 100, price_per_share: 82.0, brokerage_fees: 20.50, other_costs: 18.00 }
];

const perf = computePortfolioPerformance({
    transactions: sampleTxs,
    cashLedger: sampleCash,
    etfUniverse: mockUniverse,
    asOfDate: "2026-01-01",
    targetAllocations: { STX40: 35, STXWDM: 45, STXGVI: 20 }
});

assert(perf.marketValue > 100000, `Computes live Market Value (${perf.marketValue})`);
assert(perf.costBasis > 0, `Computes Cost Basis incl. fees & other costs (${perf.costBasis})`);
assert(perf.realizedGain > 1000, `Computes Realised Gain on SELL lot net of costs (${perf.realizedGain})`);
assert(perf.unrealizedGain > 0, `Computes Unrealised Gain on remaining open holdings (${perf.unrealizedGain})`);
assert(perf.totalReturnPct > 10, `Computes Total Return % (${perf.totalReturnPct}%)`);
assert(Number.isFinite(perf.twrPct) && perf.twrPct > 0, `Computes Chain-Linked Time-Weighted Return TWR (${perf.twrPct}%)`);
assert(Number.isFinite(perf.xirrPct) && perf.xirrPct > 0, `Computes Money-Weighted Return XIRR (${perf.xirrPct}%)`);
assert(Number.isFinite(perf.cagrPct) && perf.cagrPct > 0, `Computes annualized CAGR (${perf.cagrPct}%)`);
assert(Math.abs(perf.dividendIncome - 1510) < 1, `Captures both Cash Dividends (net) & DRIP Reinvested Income (${perf.dividendIncome})`);
assert(perf.portfolioTerPct > 0.15 && perf.portfolioTerPct < 0.35, `Computes weighted Portfolio-Level TER (${perf.portfolioTerPct}%)`);
assert(perf.totalBrokerageFees > 200 && perf.totalOtherCosts > 500, `Tracks Brokerage Fees (${perf.totalBrokerageFees}) & Other Costs (${perf.totalOtherCosts}) separately`);

// ─── 4 & 5. CONTRIBUTIONS & 6-LEVER INVESTMENT SIMULATOR ──────────────────────
console.log("\n--- 4 & 5. CONTRIBUTIONS & WHAT-IF INVESTMENT SIMULATOR ---");
const simDripRebal = runInvestmentSimulation({
    startingValue: 100000,
    lumpSumToday: 50000,
    monthlyContribution: 4000,
    extraMonthlyBoost: 1500,
    annualStepUpPct: 6,
    onceOffInjections: [{ year: 3, month: 6, amount: 50000 }],
    reinvestDistributions: true,
    rebalanceAnnually: true,
    allocations: { STX40: 35, STXWDM: 45, STXGVI: 20 },
    horizonYears: 10,
    etfUniverse: mockUniverse
});
const simWithdrawDrift = runInvestmentSimulation({
    startingValue: 100000,
    lumpSumToday: 50000,
    monthlyContribution: 4000,
    extraMonthlyBoost: 1500,
    annualStepUpPct: 6,
    onceOffInjections: [{ year: 3, month: 6, amount: 50000 }],
    reinvestDistributions: false,
    rebalanceAnnually: false,
    allocations: { STX40: 35, STXWDM: 45, STXGVI: 20 },
    horizonYears: 10,
    etfUniverse: mockUniverse
});

assert(simDripRebal.summary.terminalTotalWealth > simDripRebal.summary.baselineTotalWealth, "What-If Lump Sum + Boost + Step-Up + Once-Off beats Baseline wealth");
assert(simDripRebal.summary.terminalPortfolioValue > simWithdrawDrift.summary.terminalPortfolioValue, "Reinvesting distributions (DRIP) builds higher terminal portfolio value than withdrawing cash");
assert(simDripRebal.summary.endingMaxDriftPct === 0 && simWithdrawDrift.summary.endingMaxDriftPct > 0, `Annual rebalancing eliminates weight drift (${simDripRebal.summary.endingMaxDriftPct}% vs drifted ${simWithdrawDrift.summary.endingMaxDriftPct}%)`);
assert(simDripRebal.milestones.length === 6, `Produces 1/3/5/10/15/20Y simulation milestones (${simDripRebal.milestones.length})`);

// ─── 6. BENCHMARKING ──────────────────────────────────────────────────────────
console.log("\n--- 6. BENCHMARKING (TOP 40, ALL SHARE, S&P 500, MSCI WORLD, BLENDED) ---");
for (const bid of ["top40", "allshare", "sp500", "msci_world", "blend_reg28"]) {
    const b = comparePortfolioAgainstBenchmark({
        historySeries: perf.historySeries,
        benchmarkId: bid,
        etfUniverse: mockUniverse
    });
    assert(b.series.length > 0 && Number.isFinite(b.alphaPct), `Benchmark "${BENCHMARK_DEFINITIONS[bid].name}" computed (Return ${b.benchmarkReturnPct}%, Alpha ${b.alphaPct}%)`);
}
const customBench = comparePortfolioAgainstBenchmark({
    historySeries: perf.historySeries,
    benchmarkId: "custom_blend",
    customBlendWeights: { STX40: 50, SYG500: 50 },
    etfUniverse: mockUniverse
});
assert(customBench.series.length > 0 && customBench.benchmarkName.includes("Custom"), "Supports Custom Blended Benchmark weights");

// ─── 7. CSV & EXCEL DATA IMPORT & VALIDATION ──────────────────────────────────
console.log("\n--- 7. CSV & EXCEL DATA IMPORT, TEMPLATES & VALIDATION ---");
const csvTpl = generateCsvImportTemplate();
const xlsTpl = generateExcelImportTemplate();
assert(csvTpl.includes("Brokerage_Fees_ZAR") && csvTpl.includes("Other_Costs_ZAR"), "CSV template includes Brokerage Fees & Other Costs headers");
assert(xlsTpl.includes("<Workbook") && xlsTpl.includes("JSE_Transactions"), "Excel SpreadsheetML template generates valid Excel XML workbook");

const parsedCsv = await parseAndValidateImportFile({
    fileName: "JSE_ETF_Transactions_Template.csv",
    text: csvTpl,
    etfUniverse: mockUniverse
});
assert(parsedCsv.summary.total === 7 && parsedCsv.summary.errors === 0, `CSV template parses cleanly (${parsedCsv.summary.total} rows, 0 errors)`);

const parsedXls = await parseAndValidateImportFile({
    fileName: "JSE_ETF_Transactions_Template.xls",
    text: xlsTpl,
    etfUniverse: mockUniverse
});
assert(parsedXls.summary.total === 7 && parsedXls.summary.errors === 0, `Excel .xls template parses cleanly (${parsedXls.summary.total} rows, 0 errors)`);

const badCsv = "Date,Type,Ticker,Quantity,Price_ZAR,Brokerage_Fees_ZAR,Other_Costs_ZAR,Amount_ZAR,Notes\n"
    + "not-a-date,BUY,STX40,10,80,5,2,800,Bad date\n"
    + "2024-01-02,BUY,STX40,500,70,87.50,105.00,35000,Duplicate existing trade\n"
    + "2025-05-01,INVALID_OP,STX40,10,80,0,0,800,Bad type";
const valBad = await parseAndValidateImportFile({
    fileName: "dirty.csv",
    text: badCsv,
    existingTransactions: sampleTxs,
    etfUniverse: mockUniverse
});
assert(valBad.summary.errors === 2, `Validator rejects invalid date and invalid transaction type (${valBad.summary.errors} errors)`);
assert(valBad.summary.duplicates === 1, `Validator flags duplicate record against existing ledger (${valBad.summary.duplicates} duplicate)`);

// ─── 8. PORTFOLIO HISTORY & STRATEGY VS ACTUAL ────────────────────────────────
console.log("\n--- 8. PORTFOLIO HISTORY & ACTUAL VS ORIGINAL STRATEGY ---");
assert(perf.historySeries.points.length >= 10, `Maintains multi-period historical portfolio valuations (${perf.historySeries.points.length} checkpoints)`);
assert(perf.strategyComparison.hasStrategy === true, "Compares actual portfolio holdings against original strategy");
assert(perf.strategyComparison.rows.length === 3, "Produces per-ETF weight drift & ZAR rebalance action rows");
assert(perf.strategyComparison.strategyReturnPct !== null && Number.isFinite(perf.strategyComparison.strategyAlphaPct), `Computes Strategy vs Actual return delta (${perf.strategyComparison.strategyAlphaPct}%)`);

// ─── 9. SECURITY & PRIVATE ACCESS CONTROLS ────────────────────────────────────
console.log("\n--- 9. SECURITY & ENCRYPTED STORAGE CONTROLS ---");
assert(isSensitiveVaultKey("tracker_transactions_usr123"), "Client localVault encrypts user-scoped tracker_transactions_* keys");
assert(isSensitiveVaultKey("tracker_cash_ledger_usr123"), "Client localVault encrypts user-scoped tracker_cash_ledger_* keys");
assert(isSensitiveVaultKey("jse_tracker_portfolio_meta_usr123"), "Client localVault encrypts user-scoped portfolio strategy metadata");
assert(isSensitiveVaultKey("jse_tracker_valuation_history_usr123"), "Client localVault encrypts user-scoped historical valuation snapshots");

const userA = "11111111-2222-3333-4444-555555555555";
const userB = "99999999-8888-7777-6666-555555555555";
const { row: encRow } = encryptTransactionPayload(userA, {
    ticker: "STX40",
    transaction_type: "BUY",
    quantity: 100,
    price: 80,
    brokerage_fees: 25,
    other_costs: 19.75,
    notes: "Private order"
});
assert(encRow.ticker === "ENC" && encRow.notes.startsWith("enc:v1:"), "Server vaultCrypto scrubs plaintext ticker/amounts and applies AES-256-GCM");
const decA = decryptTransactionRow(userA, encRow);
assert(decA.ticker === "STX40" && decA.other_costs === 19.75 && decA.vault_encrypted === true, "Server vaultCrypto accurately decrypts other_costs & trade fields for owner");
const decB = decryptTransactionRow(userB, encRow);
assert(decB.ticker === "ENC", "Cross-user AAD prevents User B from decrypting User A's transaction ciphertext");

console.log("\n================================================================================");
console.log(`  PROMPT 09 SUITE RESULT: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
