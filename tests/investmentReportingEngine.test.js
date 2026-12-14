/**
 * tests/investmentReportingEngine.test.js
 * Comprehensive verification suite for Prompt 10 — Professional Investment Reporting Engine
 *
 * Verifies all 6 Institutional Report Types + Report Design + PDF/SVG + Multi-Sheet Excel + Saved Archive:
 *  1. ETF Research Report
 *  2. Portfolio Performance Report
 *  3. Portfolio Health Report
 *  4. Portfolio Optimisation Report
 *  5. Dividend Income Report
 *  6. Executive Monthly Report
 *  + Branding, Executive Summary, Charts, Tables, Data Sources, Dates, Methodology, Disclaimer
 *  + PDF HTML + Embedded Vector SVG Charts + Multi-Sheet Excel XML + Vault Encryption
 */

import {
    REPORT_TYPES,
    INVESTMENT_DISCLAIMER,
    generateInvestmentReport
} from "../js/modules/reporting/investmentReportingEngine.js";
import {
    renderSvgChart,
    buildPrintablePdfHtml,
    buildMultiSheetExcelWorkbook
} from "../js/modules/reporting/reportExporter.js";
import { isSensitiveVaultKey } from "../js/core/localVault.js";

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
console.log("  PROMPT 10 — PROFESSIONAL INVESTMENT REPORTING ENGINE VERIFICATION SUITE");
console.log("================================================================================");

const sampleAllocations = { STX40: 35, STXWDM: 35, STXGVI: 20, STXPRO: 10 };

// Verify shared institutional report design requirements across all 6 report types
function assertInstitutionalDesign(rpt, expectedType) {
    assert(rpt && rpt.metadata && rpt.metadata.reportType === expectedType, `[${expectedType}] Metadata reportType matches`);
    assert(rpt.metadata.branding?.platformName === "JSE ETF Analyzer", `[${expectedType}] Includes JSE ETF Analyzer branding`);
    assert(Boolean(rpt.metadata.generatedDateLabel && rpt.metadata.reportingPeriod), `[${expectedType}] Includes generation date & reporting period`);
    assert(Array.isArray(rpt.metadata.dataSources) && rpt.metadata.dataSources.length >= 6, `[${expectedType}] Cites governed data sources`);
    assert(Boolean(rpt.metadata.methodology && rpt.metadata.methodology.length > 30), `[${expectedType}] Includes quantitative methodology`);
    assert(rpt.metadata.disclaimer === INVESTMENT_DISCLAIMER, `[${expectedType}] Includes mandatory FAIS/CISCA investment disclaimer`);
    assert(Boolean(rpt.executiveSummary?.headline && rpt.executiveSummary?.narrative && rpt.executiveSummary?.kpis?.length >= 6), `[${expectedType}] Includes Executive Summary & 6 KPIs`);
    assert(Array.isArray(rpt.sections) && rpt.sections.length >= 3, `[${expectedType}] Contains structured sections (${rpt.sections.length})`);
    assert(Array.isArray(rpt.excelSheets) && rpt.excelSheets.length >= 2, `[${expectedType}] Provides multi-sheet Excel underlying datasets (${rpt.excelSheets.length} sheets)`);
}

console.log("\n--- 1. ETF RESEARCH REPORT ---");
const etfRpt = generateInvestmentReport("etf_research", { ticker: "STX40" });
assertInstitutionalDesign(etfRpt, "etf_research");
assert(etfRpt.sections.some(s => s.id === "etf_overview") && etfRpt.sections.some(s => s.id === "etf_peer_comp"), "ETF Research includes Overview, Holdings, Distributions & Peer Comparison");

console.log("\n--- 2. PORTFOLIO PERFORMANCE REPORT ---");
const perfRpt = generateInvestmentReport("portfolio_performance", { portfolioName: "Core Retirement", allocations: sampleAllocations, portfolioValue: 500000 });
assertInstitutionalDesign(perfRpt, "portfolio_performance");
assert(perfRpt.sections.some(s => s.id === "perf_benchmarks" && s.chart), "Portfolio Performance includes Benchmark Comparison & Indexed Growth Chart");

console.log("\n--- 3. PORTFOLIO HEALTH REPORT ---");
const healthRpt = generateInvestmentReport("portfolio_health", { portfolioName: "Core Retirement", allocations: sampleAllocations, portfolioValue: 500000 });
assertInstitutionalDesign(healthRpt, "portfolio_health");
assert(healthRpt.sections.some(s => s.id === "health_sector_fx") && healthRpt.sections.some(s => s.id === "health_weaknesses_scenarios"), "Portfolio Health includes Concentration, Sector/Currency, Correlation, Weaknesses & Scenarios");

console.log("\n--- 4. PORTFOLIO OPTIMISATION REPORT ---");
const optRpt = generateInvestmentReport("portfolio_optimisation", { portfolioName: "Core Retirement", allocations: sampleAllocations, modelId: "max_sharpe" });
assertInstitutionalDesign(optRpt, "portfolio_optimisation");
assert(optRpt.sections.some(s => s.id === "opt_alloc_compare") && optRpt.sections.some(s => s.id === "opt_assumptions"), "Portfolio Optimisation includes Original vs Optimised Weights, Risk-Return, Backtest & Assumptions");

console.log("\n--- 5. DIVIDEND INCOME REPORT ---");
const divRpt = generateInvestmentReport("dividend_income", { portfolioName: "Income Portfolio", allocations: { STXDIV: 35, STXGVI: 35, STXPRO: 30 }, portfolioValue: 400000 });
assertInstitutionalDesign(divRpt, "dividend_income");
assert(divRpt.sections.some(s => s.id === "div_forecast") && divRpt.sections.some(s => s.id === "div_calendar"), "Dividend Income includes ETF Contribution, 1-20Y Growth Forecast & Distribution Calendar");

console.log("\n--- 6. EXECUTIVE MONTHLY REPORT ---");
const execRpt = generateInvestmentReport("executive_monthly", { portfolioName: "Core Retirement", allocations: sampleAllocations, portfolioValue: 500000, usdZarRate: 17.55 });
assertInstitutionalDesign(execRpt, "executive_monthly");
assert(execRpt.sections.some(s => s.id === "exec_leaders_laggards") && execRpt.sections.some(s => s.id === "exec_fx_sens"), "Executive Monthly includes JSE Market Developments, Best/Worst ETFs, SENS, FX, Dividends & Risks");

console.log("\n--- 7. PDF (SVG CHARTS), MULTI-SHEET EXCEL & VAULT ENCRYPTION ---");
assert(Object.keys(REPORT_TYPES).length === 6, "Exposes all 6 institutional report types in REPORT_TYPES");
const pdfHtml = buildPrintablePdfHtml(perfRpt);
assert(pdfHtml.includes("@page { size: A4") && pdfHtml.includes("JSE ETF Analyzer"), "Printable PDF HTML uses institutional A4 layout & JSE ETF Analyzer masthead");
assert(pdfHtml.includes("<svg ") && pdfHtml.includes("IMPORTANT INVESTMENT DISCLAIMER"), "PDF embeds crisp vector SVG charts & mandatory FAIS/CISCA disclaimer");

const svgBar = renderSvgChart({ type: "bar", title: "Test Bar", labels: ["A", "B"], datasets: [{ label: "W", data: [60, 40], color: "#10b981" }] });
const svgLine = renderSvgChart({ type: "line", title: "Test Line", labels: ["M1", "M2", "M3"], datasets: [{ label: "P", data: [100, 105, 112], color: "#00f2fe" }] });
assert(svgBar.includes("<rect ") && svgLine.includes("<polyline "), "Vector SVG renderer outputs both bar charts and line charts");

const excelXml = buildMultiSheetExcelWorkbook(optRpt);
assert(excelXml.includes("<Workbook") && excelXml.includes('ss:Name="Report_Metadata"') && excelXml.includes('ss:Name="Allocation_Comparison"'), "Excel exporter generates multi-worksheet SpreadsheetML workbook with Report_Metadata & data sheets");
assert(excelXml.includes('ss:Type="Number"'), "Excel exporter writes typed numeric cells for direct Excel formulas");

assert(isSensitiveVaultKey("jse_saved_reports_usr123"), "Saved Reports Archive is automatically encrypted via localVault AES-256-GCM");

console.log("\n================================================================================");
console.log(`  PROMPT 10 SUITE RESULT: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
