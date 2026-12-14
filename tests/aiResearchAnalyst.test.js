/**
 * tests/aiResearchAnalyst.test.js
 * Verification suite for Prompt 04 — AI Investment Research Analyst (RAG)
 *
 * Verifies:
 *   1. All 9 example natural-language queries from Prompt 04 grounded in real platform data
 *   2. Clear separation of Factual Platform Data vs AI Interpretation
 *   3. Supporting metrics, clickable ETF profile links, calculation methodology, data source & freshness
 *   4. Conversational multi-ETF comparison & Portfolio Analysis Report generation
 *   5. Account conversation persistence (GET / POST / DELETE /api/ai/analyst/conversations)
 *   6. Security & Rate Limits (per-minute HTTP 429 enforcement, usage counters, zero API keys in frontend)
 */

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

process.env.DISABLE_LLM_FOR_TESTS = 'true';
process.env.AI_RATE_LIMIT_PER_MINUTE = '12';

const { answerResearchQuery } = require('../server/lib/aiResearchAnalyst');
const { handleAiRoutes, resetAiRateLimitsForTesting } = require('../server/routes/ai');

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

function makeSeries(start, drift, vol, len = 1280, seed = 11) {
    const out = [start];
    let s = seed;
    const dt = 1 / 250;
    for (let i = 1; i < len; i++) {
        s = (s * 1664525 + 1013904223) % 4294967296;
        const u1 = (s / 4294967296) || 0.5;
        s = (s * 1664525 + 1013904223) % 4294967296;
        const u2 = (s / 4294967296) || 0.5;
        const z = Math.sqrt(-2 * Math.log(Math.max(1e-6, u1))) * Math.cos(2 * Math.PI * u2);
        out.push(Number((out[i - 1] * Math.exp((drift - 0.5 * vol * vol) * dt + vol * Math.sqrt(dt) * z)).toFixed(4)));
    }
    return out;
}

const mockEtfs = [
    {
        ticker: 'STX40', name: 'Satrix 40 ETF', issuer: 'Satrix', assetClass: 'SA Equity', geography: 'South Africa',
        ter: 0.10, yield: 3.4, price: 82.5, history: makeSeries(55, 0.13, 0.16, 1280, 1),
        holdings: [{ name: 'Naspers Ltd', weight: 12.4 }, { name: 'FirstRand Ltd', weight: 7.2 }, { name: 'Standard Bank', weight: 5.8 }]
    },
    {
        ticker: 'STXCAP', name: 'Satrix Capped All Share ETF', issuer: 'Satrix', assetClass: 'SA Equity', geography: 'South Africa',
        ter: 0.15, yield: 3.6, price: 48.2, history: makeSeries(35, 0.12, 0.15, 1280, 2),
        holdings: [{ name: 'Naspers Ltd', weight: 8.1 }, { name: 'FirstRand Ltd', weight: 6.4 }, { name: 'Gold Fields Ltd', weight: 4.5 }]
    },
    {
        ticker: 'STXWDM', name: 'Satrix MSCI World ETF', issuer: 'Satrix', assetClass: 'Global Equity', geography: 'Global',
        ter: 0.35, yield: 0.0, price: 96.4, history: makeSeries(45, 0.16, 0.15, 1280, 3),
        holdings: [{ name: 'Apple Inc', weight: 4.9 }, { name: 'Microsoft Corp', weight: 4.6 }, { name: 'NVIDIA Corp', weight: 4.2 }]
    },
    {
        ticker: 'SYG500', name: 'Sygnia Itrix S&P 500 ETF', issuer: 'Sygnia', assetClass: 'Global Equity', geography: 'United States',
        ter: 0.20, yield: 0.9, price: 114.2, history: makeSeries(50, 0.17, 0.16, 1280, 4),
        holdings: [{ name: 'Apple Inc', weight: 7.1 }, { name: 'Microsoft Corp', weight: 6.8 }, { name: 'NVIDIA Corp', weight: 6.3 }]
    },
    {
        ticker: 'GLD', name: 'NewGold ETF', issuer: 'Absa', assetClass: 'Commodities', geography: 'Global',
        ter: 0.30, yield: 0.0, price: 412.0, history: makeSeries(210, 0.18, 0.13, 1280, 5),
        holdings: [{ name: 'Physical Gold Bullion', weight: 100.0 }]
    },
    {
        ticker: 'ETFGLD', name: '1nvestGold ETF', issuer: '1nvest', assetClass: 'Commodities', geography: 'Global',
        ter: 0.25, yield: 0.0, price: 415.0, history: makeSeries(212, 0.181, 0.13, 1280, 5),
        holdings: [{ name: 'Physical Gold Bullion', weight: 100.0 }]
    },
    {
        ticker: 'STXGVI', name: 'Satrix GOVI ETF', issuer: 'Satrix', assetClass: 'Fixed Income', geography: 'South Africa',
        ter: 0.25, yield: 9.2, price: 91.0, history: makeSeries(70, 0.095, 0.06, 1280, 6),
        holdings: [{ name: 'RSA R2030 Bond', weight: 14.0 }]
    }
];

const testPortfolio = { STX40: 35, STXCAP: 15, STXWDM: 30, SYG500: 10, GLD: 10 };

function createMockReqRes(method, url, bodyObj = null, headers = {}) {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { 'content-type': 'application/json', ...headers };
    req.socket = { remoteAddress: '127.0.0.1' };

    const resState = { status: 200, headers: {}, body: '' };
    const res = {
        setHeader: (k, v) => { resState.headers[k.toLowerCase()] = v; },
        writeHead: (status, hdrs) => {
            resState.status = status;
            if (hdrs) Object.entries(hdrs).forEach(([k, v]) => { resState.headers[k.toLowerCase()] = v; });
        },
        end: (chunk) => { if (chunk) resState.body += chunk; }
    };

    setImmediate(() => {
        if (bodyObj !== null) req.emit('data', Buffer.from(JSON.stringify(bodyObj)));
        req.emit('end');
    });

    return { req, res, resState };
}

(async () => {
    console.log("================================================================================");
    console.log("  PROMPT 04 — AI INVESTMENT RESEARCH ANALYST (RAG) TEST SUITE");
    console.log("================================================================================");

    console.log("\n--- 1. ALL 9 REQUIRED CONVERSATIONAL RESEARCH QUERIES ---");

    // Q1: 5-year risk-adjusted returns
    const a1 = await answerResearchQuery({ query: "Which JSE ETFs have delivered the best risk-adjusted returns over five years?", etfs: mockEtfs });
    assert(a1.intent === "best_risk_adjusted_5y", "Q1 routes to 5Y risk-adjusted return ranking");
    assert(a1.factualData.summaryTable.rows.length >= 5 && a1.factualData.matchedEtfs[0].profileUrl.includes("analytics.html"), "Q1 returns supporting metrics table and ETF profile links");
    assert(a1.methodology.formula.includes("Sharpe") && a1.provenance.freshnessTimestamp, "Q1 provides calculation methodology and freshness timestamp");
    assert(a1.aiInterpretation.narrative && a1.factualData && a1.aiInterpretation.provider === "deterministic-rag", "Q1 clearly separates factualData from aiInterpretation");

    // Q2: Compare Satrix Top 40 and Capped All Share
    const a2 = await answerResearchQuery({ query: "Compare the Satrix Top 40 and Capped All Share ETFs.", etfs: mockEtfs });
    assert(a2.intent === "compare_etfs", "Q2 resolves natural ETF names and triggers side-by-side comparison");
    assert(a2.title.includes("STX40") && a2.title.includes("STXCAP"), `Q2 compares STX40 vs STXCAP (${a2.title})`);
    assert(a2.actions.some(act => act.type === "compare_etfs"), "Q2 provides one-click launch into Compare Tool");

    // Q3: Best global diversification
    const a3 = await answerResearchQuery({ query: "Which ETFs provide the best global diversification?", etfs: mockEtfs });
    assert(a3.intent === "global_diversification", "Q3 routes to global diversification ranking");
    assert(a3.factualData.matchedEtfs[0].ticker === "STXWDM", "Q3 ranks broad MSCI World (STXWDM) above single-country US S&P 500");

    // Q4: Naspers exposure across portfolio
    const a4 = await answerResearchQuery({ query: "How much Naspers exposure do I have across my portfolio?", portfolioAllocations: testPortfolio, capitalZar: 400000, etfs: mockEtfs });
    assert(a4.intent === "portfolio_company_exposure", "Q4 routes to look-through company exposure calculator");
    const expectedNaspers = Number((0.35 * 12.4 + 0.15 * 8.1).toFixed(2)); // 5.56%
    assert(a4.factualData.keyMetrics[0].value.includes(expectedNaspers.toFixed(1)), `Q4 accurately computes look-through Naspers exposure (${a4.factualData.keyMetrics[0].value} ≈ ${expectedNaspers}%)`);

    // Q5: Lowest TER ETFs
    const a5 = await answerResearchQuery({ query: "Which ETFs have the lowest TER?", etfs: mockEtfs });
    assert(a5.intent === "lowest_ter" && a5.factualData.matchedEtfs[0].ticker === "STX40", "Q5 identifies STX40 (0.10%) as lowest-TER JSE ETF");

    // Q6: Rand weakens by 10%
    const a6 = await answerResearchQuery({ query: "How would my portfolio perform if the rand weakened by 10%?", portfolioAllocations: testPortfolio, capitalZar: 500000, etfs: mockEtfs });
    assert(a6.intent === "rand_currency_shock", "Q6 routes to Rand currency shock simulator");
    assert(a6.factualData.keyMetrics[0].value.startsWith("+"), `Q6 calculates positive ZAR translation gain on 10% Rand depreciation (${a6.factualData.keyMetrics[0].value})`);

    // Q7: Exposure to gold
    const a7 = await answerResearchQuery({ query: "Which ETFs provide exposure to gold?", etfs: mockEtfs });
    assert(a7.intent === "gold_exposure" && a7.factualData.matchedEtfs.length === 2, "Q7 retrieves both physical gold ETFs (GLD and ETFGLD)");

    // Q8: Historical correlation between my ETFs
    const a8 = await answerResearchQuery({ query: "What is the historical correlation between my ETFs?", portfolioAllocations: testPortfolio, etfs: mockEtfs });
    assert(a8.intent === "portfolio_correlation" && a8.factualData.summaryTable.rows.length === 5, "Q8 builds 5x5 historical correlation matrix across held ETFs");

    // Q9: Weaknesses in current portfolio
    const a9 = await answerResearchQuery({ query: "What are the weaknesses in my current portfolio?", portfolioAllocations: testPortfolio, capitalZar: 500000, etfs: mockEtfs });
    assert(a9.intent === "portfolio_weaknesses" && a9.factualData.weaknesses.length >= 2, `Q9 detects concrete portfolio weaknesses (${a9.factualData.weaknesses.length} flagged)`);

    // Full Portfolio Report generation
    const rep = await answerResearchQuery({ query: "Generate full portfolio report", portfolioAllocations: testPortfolio, capitalZar: 500000, etfs: mockEtfs, forceFullReport: true });
    assert(rep.intent === "portfolio_analysis_report" && rep.actions.some(a => a.type === "export_pdf"), "Generates full portfolio research report with PDF export action");

    console.log("\n--- 2. SERVER API, CONVERSATION PERSISTENCE & RATE LIMITING ---");
    resetAiRateLimitsForTesting();
    const routeCtx = { getEtfsData: () => mockEtfs, supabaseAdmin: null };
    const testUser = `local_test_analyst_${Date.now()}`;

    // Query + auto-save to account
    const call1 = createMockReqRes('POST', '/api/ai/analyst/query', {
        query: "Which ETFs provide exposure to gold?",
        user_id: testUser,
        portfolioAllocations: testPortfolio,
        capitalZar: 500000
    });
    await handleAiRoutes(call1.req, call1.res, '/api/ai/analyst/query', routeCtx);
    const json1 = JSON.parse(call1.resState.body);
    assert(call1.resState.status === 200 && json1.success && json1.conversation?.id, "POST /api/ai/analyst/query succeeds and saves conversation to account");
    assert(json1.usage && json1.usage.dailyUsed === 1 && json1.usage.minuteLimit === 12, "Returns live server-side usage & rate-limit telemetry");

    // List saved conversations for account
    const callList = createMockReqRes('GET', `/api/ai/analyst/conversations?user_id=${encodeURIComponent(testUser)}`);
    await handleAiRoutes(callList.req, callList.res, '/api/ai/analyst/conversations', routeCtx);
    const jsonList = JSON.parse(callList.resState.body);
    assert(callList.resState.status === 200 && jsonList.conversations.some(c => c.id === json1.conversation.id), "GET /api/ai/analyst/conversations returns persisted user conversation");

    // Delete conversation
    const callDel = createMockReqRes('POST', '/api/ai/analyst/conversations/delete', { user_id: testUser, id: json1.conversation.id });
    await handleAiRoutes(callDel.req, callDel.res, '/api/ai/analyst/conversations/delete', routeCtx);
    const jsonDel = JSON.parse(callDel.resState.body);
    assert(callDel.resState.status === 200 && jsonDel.deleted === true, "Deletes saved conversation cleanly from user account");

    // Enforce per-minute rate limit (HTTP 429)
    let hit429 = false;
    for (let i = 0; i < 14; i++) {
        const c = createMockReqRes('POST', '/api/ai/analyst/query', { query: "Which ETFs have the lowest TER?", user_id: testUser, saveToAccount: false });
        await handleAiRoutes(c.req, c.res, '/api/ai/analyst/query', routeCtx);
        if (c.resState.status === 429) {
            hit429 = true;
            break;
        }
    }
    assert(hit429, "Enforces server-side per-minute rate limit with HTTP 429 Too Many Requests");

    console.log("\n--- 3. SECURITY AUDIT (NO API KEYS IN FRONTEND) ---");
    const frontendAnalystCode = fs.readFileSync(path.resolve(__dirname, '../js/modules/aiResearchAnalyst.js'), 'utf8');
    const frontendDeskCode = fs.readFileSync(path.resolve(__dirname, '../js/modules/researchDesk.js'), 'utf8');
    assert(!frontendAnalystCode.includes('GEMINI_API_KEY') && !frontendAnalystCode.includes('X-Gemini-Api-Key') && !frontendAnalystCode.includes('AIza'), "Frontend AI Research Analyst contains zero API keys or key headers");
    assert(!frontendDeskCode.includes('gemini_api_key'), "Research Desk no longer reads Gemini API keys from browser localStorage");

    console.log(`\n================================================================================`);
    console.log(`  AI RESEARCH ANALYST TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log(`================================================================================\n`);

    process.exit(failed > 0 ? 1 : 0);
})();
