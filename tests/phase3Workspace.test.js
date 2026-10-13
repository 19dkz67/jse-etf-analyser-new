/**
 * tests/phase3Workspace.test.js
 * JSE ETF Investment Intelligence Platform — Phase 3 Intelligence & Research Workspace Test Suite
 *
 * Programmatically validates:
 * 1. Evidence-Based AI ETF Research Copilot (§26, §27)
 * 2. Contextual Quantitative Explainers (§33)
 * 3. Daily Morning Briefing & Market Pulse Engine (§28, §29)
 * 4. Institutional Portfolio Report & Single-ETF Tear Sheet Generator (§30, §31, §34, §35)
 * 5. Multi-Format Export & Serialization (CSV, JSON import/export)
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
if (typeof globalThis.sessionStorage === "undefined") {
    const sStore = new Map();
    globalThis.sessionStorage = {
        getItem: (k) => sStore.get(k) ?? null,
        setItem: (k, v) => sStore.set(k, String(v)),
        removeItem: (k) => sStore.delete(k),
        clear: () => sStore.clear()
    };
}
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}

// Sample verified ETF Universe
const testEtfs = [
    {
        ticker: "STX40",
        name: "Satrix 40 ETF",
        assetClass: "SA Equity",
        issuer: "Satrix",
        price: 84.50,
        close: 84.50,
        ter: 0.10,
        yield: 3.45,
        r250: 14.8,
        volatility: 13.8,
        currency: "ZAR",
        holdings: [
            { name: "Naspers Ltd", weight: 9.42 },
            { name: "FirstRand Ltd", weight: 6.45 },
            { name: "Gold Fields Ltd", weight: 4.85 }
        ]
    },
    {
        ticker: "SYG500",
        name: "Sygnia Itrix S&P 500 ETF",
        assetClass: "Global Equity",
        issuer: "Sygnia",
        price: 98.40,
        close: 98.40,
        ter: 0.20,
        yield: 1.15,
        r250: 22.4,
        volatility: 16.5,
        currency: "USD",
        holdings: [
            { name: "Microsoft Corp", weight: 7.10 },
            { name: "Apple Inc", weight: 6.80 },
            { name: "Nvidia Corp", weight: 6.20 }
        ]
    },
    {
        ticker: "GLD",
        name: "1oz Rhodium / Gold ETF",
        assetClass: "Commodities",
        issuer: "Absa",
        price: 365.00,
        close: 365.00,
        ter: 0.40,
        yield: 0.0,
        r250: 18.2,
        volatility: 14.0,
        currency: "USD",
        holdings: [
            { name: "Physical Gold Bullion", weight: 100.0 }
        ]
    },
    {
        ticker: "STXGVI",
        name: "Satrix SA Government Bond ETF",
        assetClass: "Fixed Income",
        issuer: "Satrix",
        price: 74.20,
        close: 74.20,
        ter: 0.25,
        yield: 9.80,
        r250: 8.5,
        volatility: 8.2,
        currency: "ZAR",
        holdings: [
            { name: "RSA R2030 Bond", weight: 18.5 },
            { name: "RSA R2032 Bond", weight: 15.2 }
        ]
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
console.log("  JSE ETF INTELLIGENCE PLATFORM — PHASE 3 WORKSPACE & INTELLIGENCE TEST SUITE");
console.log("================================================================================\n");

async function runPhase3Tests() {
    const { queryResearchCopilot } = await import("../js/modules/researchCopilot.js");
    const { METRIC_KNOWLEDGE_BASE } = await import("../js/modules/explainMetric.js");
    const { generateDailyBriefing, renderDailyBriefingWidget } = await import("../js/modules/dailyBriefing.js");
    const { 
        generatePortfolioReportData, 
        generateSingleEtfTearSheet 
    } = await import("../js/modules/portfolioReport.js");
    const { 
        exportPortfolioToCsv, 
        exportPortfolioToJson, 
        importPortfolioFromJson 
    } = await import("../js/modules/researchWorkspace.js");

    // ========================================================================
    // 1. EVIDENCE-BASED AI RESEARCH COPILOT QUERY GROUNDING (§26, §27)
    // ========================================================================
    console.log("--- 1. AI RESEARCH COPILOT QUERY GROUNDING ---");

    // Test 1A: Ticker Lookup
    const stx40Answer = await queryResearchCopilot("tell me about STX40");
    assert(stx40Answer.title.includes("STX40"), "Answers specific ETF ticker lookup (STX40)");
    assert(stx40Answer.response.includes("Satrix 40 ETF"), "Cites accurate fund name from JSE catalog");
    assert(stx40Answer.tickers.includes("STX40"), "Extracts active ticker citation");

    // Test 1B: Lowest Cost Screening
    const costAnswer = await queryResearchCopilot("which is the cheapest global ETF with lowest TER?");
    assert(costAnswer.title.includes("Lowest Cost Leader"), "Identifies cost inquiry");
    assert(costAnswer.response.includes("TER"), "Cites Total Expense Ratio disclosure");
    assert(costAnswer.tickers.length > 0, "Provides ticker citations for cost leaders");

    // Test 1C: Highest Yield Screening
    const yieldAnswer = await queryResearchCopilot("what are the highest dividend yield ETFs?");
    assert(yieldAnswer.title.includes("Highest Dividend"), "Answers dividend yield inquiry");
    assert(yieldAnswer.tickers.length > 0, "Provides ticker citations for dividend leaders");

    // Test 1D: Factor Exposure Queries
    const factorAnswer = await queryResearchCopilot("show me the highest quality factor ETFs");
    assert(factorAnswer.title.includes("Quality Factor Leaders"), "Identifies factor inquiry (Quality)");
    assert(factorAnswer.source.includes("Multi-Factor"), "Cites Multi-Factor institutional model");

    // Test 1E: Macro Regime Queries
    const regimeAnswer = await queryResearchCopilot("how does my portfolio perform in high inflation?");
    assert(regimeAnswer.title.includes("Macro Regime Intelligence"), "Identifies macroeconomic regime inquiry");
    assert(regimeAnswer.response.includes("Historical regime behavior does not guarantee future results"), "Includes mandatory FAIS regime disclaimer");

    // Test 1F: Optimization Queries
    const optAnswer = await queryResearchCopilot("explain Hierarchical Risk Parity HRP vs Markowitz");
    assert(optAnswer.title.includes("Optimization"), "Answers quantitative optimization inquiry");
    assert(optAnswer.response.includes("López de Prado"), "Explains HRP López de Prado methodology");

    // Test 1G: Regulation 28 Compliance
    const reg28Answer = await queryResearchCopilot("is my portfolio Regulation 28 compliant?");
    assert(reg28Answer.title.includes("Regulation 28"), "Evaluates Regulation 28 pension compliance");
    assert(reg28Answer.response.includes("45.0% limit"), "Cites statutory 45.0% offshore foreign limit");

    // Test 1H: Tracking Error vs Tracking Difference
    const trackAnswer = await queryResearchCopilot("explain tracking difference vs tracking error");
    assert(trackAnswer.title.includes("Tracking Quality"), "Answers tracking quality inquiry");
    assert(trackAnswer.response.includes("Tracking Difference (TD)") && trackAnswer.response.includes("Tracking Error (TE)"), "Explains mathematical distinction between TD and TE");

    // ========================================================================
    // 2. CONTEXTUAL QUANTITATIVE EXPLAINERS (§33)
    // ========================================================================
    console.log("\n--- 2. CONTEXTUAL QUANTITATIVE EXPLAINERS ---");

    const requiredMetrics = [
        "cagr", "volatility", "sharpe", "sortino", "var95", "cvar", 
        "maxdrawdown", "ter", "beta", "trackingerror", "trackingdifference", 
        "hrp", "regime", "factors", "attribution", "ulcer", "calmar", "reg28"
    ];

    assert(
        requiredMetrics.every(m => METRIC_KNOWLEDGE_BASE[m] !== undefined),
        `All ${requiredMetrics.length} required institutional metrics defined in METRIC_KNOWLEDGE_BASE`
    );

    requiredMetrics.forEach(m => {
        const item = METRIC_KNOWLEDGE_BASE[m];
        assert(
            item.title && item.formula && item.description && item.saContext && item.ruleOfThumb,
            `Metric '${m}' has complete 5-element explanation schema`
        );
    });

    // ========================================================================
    // 3. DAILY MORNING BRIEFING & MARKET PULSE (§28, §29)
    // ========================================================================
    console.log("\n--- 3. DAILY MORNING BRIEFING ENGINE ---");

    const briefing = generateDailyBriefing();
    assert(briefing !== null && typeof briefing === "object", "Generates daily briefing payload");
    assert(Array.isArray(briefing.topGainers), "Briefing includes top gainers array");
    assert(Array.isArray(briefing.topLosers), "Briefing includes top losers array");
    assert(briefing.activeTickerCount >= 0, "Calculates active constituent count");
    assert(briefing.detailedPortfolio !== undefined, "Briefing includes detailedPortfolio object");
    assert(Array.isArray(briefing.detailedPortfolio.holdings), "Detailed portfolio contains holdings look-through list");
    assert(typeof briefing.detailedPortfolio.weightedYtdReturn === "number", "Calculates composite weighted YTD return");
    assert(typeof briefing.detailedPortfolio.weightedYield === "number", "Calculates weighted dividend yield");
    assert(typeof briefing.detailedPortfolio.weightedTer === "number", "Calculates weighted TER fee drag");
    assert(typeof briefing.detailedPortfolio.effectiveConstituents === "number", "Calculates inverse HHI effective constituent count");
    assert(briefing.detailedPortfolio.reg28 && typeof briefing.detailedPortfolio.reg28.isCompliant === "boolean", "Evaluates Regulation 28 statutory compliance");

    const briefingHtml = renderDailyBriefingWidget();
    assert(typeof briefingHtml === "string" && briefingHtml.includes("daily-briefing-card"), "Renders rich daily briefing widget HTML card");

    // ========================================================================
    // 4. INSTITUTIONAL PORTFOLIO REPORT & SINGLE-ETF TEAR SHEET (§30, §31, §34, §35)
    // ========================================================================
    console.log("\n--- 4. PORTFOLIO REPORT & SINGLE-ETF TEAR SHEET ---");

    const sampleAlloc = { "STX40": 40, "SYG500": 30, "GLD": 10, "STXGVI": 20 };

    // Portfolio Summary Report
    const reportData = generatePortfolioReportData(sampleAlloc, "Growth Strategy", 250000);
    assert(reportData !== null, "Compiles portfolio report data");
    assert(reportData.holdingCount === 4, "Accurately includes all 4 holdings");
    assert(reportData.factorProfile && !reportData.factorProfile.isEmpty, "Report includes multi-factor exposure radar profile");
    assert(Array.isArray(reportData.regimeResilience), "Report includes 10-regime resilience evaluation");
    assert(reportData.attribution && !reportData.attribution.isEmpty, "Report includes Euler risk & return attribution");
    assert(reportData.reg28 !== undefined, "Report includes Regulation 28 pension compliance check");
    assert(reportData.reg28.offshorePct === 30.0, `Regulation 28 offshore exposure evaluated accurately (30.0% / 45% limit)`);
    assert(reportData.reg28.isCompliant === true, "Portfolio passes Regulation 28 compliance");

    // Single-ETF Institutional Tear Sheet
    const stx40Sheet = generateSingleEtfTearSheet("STX40", testEtfs[0]);
    assert(stx40Sheet.ticker === "STX40", "Generates Tear Sheet for STX40");
    assert(stx40Sheet.qualityScore > 0, `Tear Sheet includes Quality Score (${stx40Sheet.qualityScore}/100)`);
    assert(stx40Sheet.dnaBipolar && stx40Sheet.dnaBipolar.length === 7, "Tear Sheet includes 7-axis bipolar DNA");
    assert(stx40Sheet.factors && Object.keys(stx40Sheet.factors).length === 6, "Tear Sheet includes 6-factor radar scores");
    assert(stx40Sheet.costProjection && stx40Sheet.costProjection.length === 4, "Tear Sheet includes 1, 5, 10, 20-year True Cost projections");
    assert(stx40Sheet.disclaimer.includes("SA FAIS"), "Tear Sheet includes mandatory SA FAIS statutory disclaimer");

    // ========================================================================
    // 5. MULTI-FORMAT EXPORT & SERIALIZATION
    // ========================================================================
    console.log("\n--- 5. MULTI-FORMAT EXPORT & SERIALIZATION ---");

    // CSV Export
    const csvOutput = exportPortfolioToCsv(sampleAlloc, 250000);
    assert(csvOutput.startsWith('"Ticker","Fund Name"'), "CSV output has valid standard RFC 4180 header");
    assert(csvOutput.includes('"STX40"'), "CSV contains STX40 row");
    assert(csvOutput.includes('"SYG500"'), "CSV contains SYG500 row");

    // JSON Export & Import Round-Trip
    const jsonOutput = exportPortfolioToJson(sampleAlloc, { name: "Retirement Core", value: 500000 });
    assert(jsonOutput.includes('"schema": "jse-etf-intelligence-portfolio/v1"'), "JSON export includes schema header");

    const importResult = importPortfolioFromJson(jsonOutput);
    assert(importResult.success === true, "JSON import parses successfully");
    assert(importResult.portfolioName === "Retirement Core", "Import preserves portfolio name");
    assert(importResult.allocations["STX40"] === 40, "Imported allocation matches original allocation (STX40 = 40%)");
    assert(importResult.totalWeight === 100, "Imported weights sum to 100%");

    // Verify invalid JSON handling
    const badImport = importPortfolioFromJson("{ invalid json ");
    assert(badImport.success === false && badImport.error, "Handles malformed JSON gracefully with error message");

    // ========================================================================
    // SUMMARY
    // ========================================================================
    console.log("\n================================================================================");
    console.log(`  PHASE 3 WORKSPACE TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`);
    console.log("================================================================================");

    if (failCount > 0) {
        process.exit(1);
    } else {
        process.exit(0);
    }
}

runPhase3Tests().catch(err => {
    console.error("Test execution failed:", err);
    process.exit(1);
});
