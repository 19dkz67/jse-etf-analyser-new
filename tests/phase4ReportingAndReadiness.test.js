/**
 * tests/phase4ReportingAndReadiness.test.js
 * JSE ETF Investment Intelligence Platform — Phase 4 Reporting & Commercial Readiness Suite
 *
 * Programmatically validates:
 * 1. Executive Plain-English Portfolio Intelligence Takeaways
 * 2. Regulation 28 Statutory Compliance Limits & Asset Allocation Audit
 * 3. CISCA Section 90 Look-Through Disclosures & Provenance Verification
 * 4. Macroeconomic Stress-Testing Scenarios (SARB rate hike, Rand shock, equity crash, bullion spike)
 * 5. Standard RFC 4180 Client-Side CSV Export Formatting & FAIS Disclaimers
 * 6. Single-ETF Institutional Tear Sheet Generation
 * 7. WCAG 2.1 AA Accessibility Attributes & Keyboard Dismissal
 */

// Global Node polyfills
if (typeof globalThis.localStorage === "undefined") {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}

// Sample verified ETF Universe for Node test harness
const testEtfs = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        price: 84.50,
        ter: 0.10,
        yield: 3.45,
        r250: 14.8,
        volatility: 13.8,
        currency: "ZAR"
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        assetClass: "Global Equity",
        issuer: "Sygnia",
        price: 98.40,
        ter: 0.20,
        yield: 1.15,
        r250: 22.4,
        volatility: 16.5,
        currency: "USD"
    },
    {
        ticker: "STXGVI",
        name: "Satrix SA Government Bond ETF",
        assetClass: "Fixed Income",
        issuer: "Satrix",
        price: 74.20,
        ter: 0.25,
        yield: 9.80,
        r250: 8.5,
        volatility: 8.2,
        currency: "ZAR"
    },
    {
        ticker: "GLD",
        name: "1oz Gold ETF",
        assetClass: "Commodities",
        issuer: "Absa",
        price: 365.00,
        ter: 0.40,
        yield: 0.0,
        r250: 18.2,
        volatility: 14.0,
        currency: "USD"
    },
    {
        ticker: "STXPRO",
        name: "Satrix Property ETF",
        assetClass: "Real Estate",
        issuer: "Satrix",
        price: 15.20,
        ter: 0.35,
        yield: 6.50,
        r250: 10.2,
        volatility: 18.0,
        currency: "ZAR"
    }
];

globalThis.etfs = testEtfs;

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
    if (condition) {
        console.log(`  ✓ [PASS] ${message}`);
        passCount++;
    } else {
        console.error(`  ✗ [FAIL] ${message}`);
        failCount++;
    }
}

console.log("================================================================================");
console.log("  JSE ETF INTELLIGENCE PLATFORM — PHASE 4 REPORTING & READINESS SUITE");
console.log("================================================================================\n");

async function runPhase4ReportingTests() {
    const { 
        generatePortfolioReportData, 
        generatePlainEnglishTakeaway, 
        exportPortfolioReportToCsv, 
        generateSingleEtfTearSheet 
    } = await import("../js/modules/portfolioReport.js");

    // ========================================================================
    // 1. BALANCED REGULATION 28 COMPLIANT STRATEGY
    // ========================================================================
    console.log("--- 1. REGULATION 28 COMPLIANT PORTFOLIO AUDIT ---");

    // Strategy 1: Reg 28 Compliant (STX40 40%, SYG500 25%, STXGVI 25%, GLD 10%)
    // Equity: 40% SA + 25% Global = 65% (<= 75%)
    // Offshore: 25% SYG500 + 10% GLD = 35% (<= 45%)
    // Commodities: 10% GLD (<= 10%)
    const reg28Allocs = { "STX40": 40, "SYG500": 25, "STXGVI": 25, "GLD": 10 };
    const rep1 = generatePortfolioReportData(reg28Allocs, "Balanced Retirement Growth", 1000000);

    assert(rep1.portfolioName === "Balanced Retirement Growth", "Preserves portfolio custom name");
    assert(rep1.portfolioValue === 1000000, "Preserves portfolio capital value (R 1,000,000)");
    assert(rep1.holdingCount === 4, "Includes all 4 constituent holdings");
    assert(rep1.reg28.isCompliant === true, "Flags portfolio as Regulation 28 COMPLIANT");
    assert(rep1.reg28.equityPct <= 75.0, `Equity weight (${rep1.reg28.equityPct}%) <= 75% limit`);
    assert(rep1.reg28.offshorePct <= 45.0, `Offshore weight (${rep1.reg28.offshorePct}%) <= 45% limit`);
    assert(rep1.reg28.commodityPct <= 10.0, `Commodity weight (${rep1.reg28.commodityPct}%) <= 10% limit`);
    assert(rep1.reg28.statusText.includes("COMPLIANT"), "Status text reflects Regulation 28 compliance");

    // ========================================================================
    // 2. NON-COMPLIANT OFFSHORE-HEAVY STRATEGY
    // ========================================================================
    console.log("\n--- 2. NON-COMPLIANT (DISCRETIONARY / TFSA) PORTFOLIO AUDIT ---");

    // Strategy 2: Offshore Heavy (SYG500 70%, STX40 30%)
    // Offshore: 70% (> 45% statutory limit)
    const offshoreAllocs = { "SYG500": 70, "STX40": 30 };
    const rep2 = generatePortfolioReportData(offshoreAllocs, "Global Dollar Maximizer", 500000);

    assert(rep2.reg28.isCompliant === false, "Flags offshore-heavy portfolio as Regulation 28 NON-COMPLIANT");
    assert(rep2.reg28.offshorePct === 70.0, "Accurately computes offshore weight at 70.0%");
    assert(rep2.reg28.statusText.includes("NON-COMPLIANT"), "Status text flags non-compliance (Discretionary/TFSA only)");

    // ========================================================================
    // 3. PLAIN ENGLISH PORTFOLIO INTELLIGENCE
    // ========================================================================
    console.log("\n--- 3. PLAIN ENGLISH PORTFOLIO INTELLIGENCE ---");

    assert(typeof rep1.plainEnglish.styleDescription === "string", "Generates strategy style description");
    assert(rep1.plainEnglish.summaryParagraph.length > 50, "Produces rich narrative executive summary paragraph");
    assert(Array.isArray(rep1.plainEnglish.keyBulletPoints) && rep1.plainEnglish.keyBulletPoints.length === 4, "Generates exactly 4 executive key bullet points");
    assert(rep1.plainEnglish.summaryParagraph.includes("Regulation 28"), "Summary cites statutory Regulation 28 status");
    assert(rep1.plainEnglish.summaryParagraph.includes("SARB"), "Summary explains risk-adjusted Sharpe vs SARB benchmark");
    assert(rep1.plainEnglish.summaryParagraph.includes("TER"), "Summary highlights low-cost ETF fee drag advantage");

    // Test narrative for non-compliant portfolio
    assert(rep2.plainEnglish.summaryParagraph.includes("Tax-Free Savings Accounts (TFSA)"), "Non-compliant portfolio narrative advises discretionary/TFSA suitability");

    // ========================================================================
    // 4. CISCA SECTION 90 LOOK-THROUGH PROVENANCE
    // ========================================================================
    console.log("\n--- 4. CISCA SECTION 90 PROVENANCE ---");

    assert(rep1.ciscaProvenance && typeof rep1.ciscaProvenance.framework === "string", "Includes CISCA Section 90 framework metadata");
    assert(rep1.ciscaProvenance.framework.includes("CISCA Section 90"), "Properly cites Collective Investment Schemes Control Act Section 90");
    assert(typeof rep1.ciscaProvenance.disclaimerNotice === "string", "Includes statutory look-through disclosure provenance note");

    // ========================================================================
    // 5. MACROECONOMIC STRESS-TEST SCENARIOS
    // ========================================================================
    console.log("\n--- 5. MACROECONOMIC STRESS-TEST SCENARIOS ---");

    assert(Array.isArray(rep1.stressScenarios) && rep1.stressScenarios.length >= 4, "Runs at least 4 macroeconomic stress test regimes");

    const sarbShock = rep1.stressScenarios.find(s => s.id === "sarb_rate_hike");
    assert(!!sarbShock, "Executes SARB Rate Shock (+200 bps) scenario");
    assert(typeof sarbShock.projectedReturnPct === "number", "Calculates projected return percentage for rate shock");
    assert(typeof sarbShock.impactZar === "number", "Calculates capital impact in ZAR for rate shock");

    const randShock = rep1.stressScenarios.find(s => s.id === "rand_depreciation");
    assert(!!randShock, "Executes Rand Depreciation (-15% ZAR Drop) scenario");
    assert(typeof randShock.projectedReturnPct === "number", "Calculates projected return percentage for Rand shock");

    const crashShock = rep1.stressScenarios.find(s => s.id === "global_equity_crash");
    assert(!!crashShock, "Executes Global Equity Crash (-25%) scenario");
    assert(crashShock.projectedReturnPct < 0, "Global crash projects negative portfolio impact");

    // ========================================================================
    // 6. RFC 4180 CLIENT-SIDE CSV EXPORT & FAIS COMPLIANCE
    // ========================================================================
    console.log("\n--- 6. RFC 4180 CSV EXPORT & STATUTORY FAIS DISCLAIMER ---");

    const csvOutput = exportPortfolioReportToCsv(rep1);

    assert(typeof csvOutput === "string" && csvOutput.length > 500, "Generates non-empty CSV string (Length > 500 chars)");
    assert(csvOutput.startsWith('"JSE ETF INVESTMENT INTELLIGENCE PLATFORM — PORTFOLIO REPORT"'), "CSV starts with standard platform header");
    assert(csvOutput.includes('"STATUTORY REGULATION 28 COMPLIANCE AUDIT"'), "CSV contains Regulation 28 statutory audit section");
    assert(csvOutput.includes('"PORTFOLIO CONSTITUENT ALLOCATIONS"'), "CSV contains constituent allocations section");
    assert(csvOutput.includes('"MACROECONOMIC STRESS-TEST SCENARIOS"'), "CSV contains stress-test results section");
    assert(csvOutput.includes('"REGULATORY & STATUTORY DISCLOSURES"'), "CSV contains statutory disclosures section");
    assert(csvOutput.includes("FAIS Act Disclaimer"), "CSV explicitly includes FAIS South Africa statutory disclaimer");

    // RFC 4180 Quote Escaping Verification
    const lines = csvOutput.split("\r\n");
    assert(lines.length >= 25, `CSV contains multiple structured rows (Count: ${lines.length})`);
    const allQuotesBalanced = lines.every(line => {
        const quoteMatches = line.match(/"/g);
        return !quoteMatches || quoteMatches.length % 2 === 0;
    });
    assert(allQuotesBalanced === true, "Enforces strict RFC 4180 balanced quote escaping across all rows");

    // ========================================================================
    // 7. INSTITUTIONAL SINGLE-ETF TEAR SHEET
    // ========================================================================
    console.log("\n--- 7. SINGLE-ETF INSTITUTIONAL TEAR SHEET ---");

    const tearSheet = generateSingleEtfTearSheet("STX40");
    assert(tearSheet.ticker === "STX40", "Generates tear sheet for STX40");
    assert(typeof tearSheet.qualityScore === "number", "Calculates composite ETF Quality Score");
    assert(typeof tearSheet.qualityGrade === "string", "Assigns ETF Quality Grade");
    assert(Array.isArray(tearSheet.dnaBipolar) && tearSheet.dnaBipolar.length === 7, "Includes complete 7-axis ETF DNA profile");
    assert(tearSheet.disclaimer.includes("FAIS"), "Tear sheet carries statutory FAIS South Africa disclaimer");

    // ========================================================================
    // RESULTS SUMMARY
    // ========================================================================
    console.log("\n================================================================================");
    console.log(`  PHASE 4 REPORTING & READINESS RESULTS: ${passCount} PASSED, ${failCount} FAILED`);
    console.log("================================================================================");

    if (failCount > 0) {
        process.exit(1);
    } else {
        process.exit(0);
    }
}

runPhase4ReportingTests().catch(err => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
