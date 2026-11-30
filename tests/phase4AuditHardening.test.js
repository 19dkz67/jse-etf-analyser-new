/**
 * tests/phase4AuditHardening.test.js
 * Automated verification for Phase 4 architecture & security hardening:
 * - Slim server.js entry point (< 200 lines) & modular route coverage
 * - Server-side Gemini AI proxy (/api/ai/gemini) & CrewAI ticker validation
 * - ETF Proxy caching & route responses (/api/etfs, /api/price-history)
 * - Pure SARS TFSA compliance engine (js/modules/tracker/tfsa.js)
 */

import fs from "fs";
import { EventEmitter } from "events";
import { createRequire } from "module";
import {
    TFSA_ANNUAL_CAP_ZAR,
    TFSA_LIFETIME_CAP_ZAR,
    isTfsaPortfolioObj,
    getSaTaxYearInfo,
    computeTfsaFyPurchaseSummary,
    validateTfsaAllowance
} from "../js/modules/tracker/tfsa.js";

const requireCjs = createRequire(import.meta.url);
const { handleAiRoutes } = requireCjs("../server/routes/ai.js");
const { handleEtfProxyRoutes, clearPriceHistoryCache } = requireCjs("../server/routes/etfProxy.js");

let passed = 0;
let failed = 0;
function assert(cond, msg) {
    if (cond) {
        console.log(`  ✓ [PASS] ${msg}`);
        passed++;
    } else {
        console.error(`  ✗ [FAIL] ${msg}`);
        failed++;
    }
}

function makeReq(method, url, headers = {}, bodyObj = null) {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = headers;
    req.socket = { remoteAddress: "127.0.0.1" };
    req.destroy = () => {};
    if (bodyObj !== null) {
        const raw = typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj);
        process.nextTick(() => {
            req.emit("data", Buffer.from(raw, "utf8"));
            req.emit("end");
        });
    } else if (method === "POST") {
        process.nextTick(() => req.emit("end"));
    }
    return req;
}

function makeRes() {
    let resolveDone;
    const done = new Promise(r => { resolveDone = r; });
    return {
        statusCode: 0,
        body: "",
        writeHead(status) { this.statusCode = status; },
        end(chunk = "") {
            if (chunk) this.body += Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
            resolveDone(this);
        },
        json() { return JSON.parse(this.body || "{}"); },
        done
    };
}

console.log("================================================================================");
console.log("  PHASE 4 AUDIT HARDENING & MODULARIZATION TEST SUITE");
console.log("================================================================================");

// --- 1. Server Entry Point Slimness ---
console.log("\n--- 1. SERVER MODULARIZATION ---");
const srvLines = fs.readFileSync("server.js", "utf8").split(/\r?\n/).length;
assert(srvLines < 200, `server.js is a thin modular entry point (${srvLines} lines < 200)`);
assert(fs.existsSync("server/routes/marketData.js"), "server/routes/marketData.js extracted");
assert(fs.existsSync("server/routes/ai.js"), "server/routes/ai.js extracted");
assert(fs.existsSync("server/routes/etfProxy.js"), "server/routes/etfProxy.js extracted");

// --- 2. Server-Side Gemini AI Proxy & CrewAI Security ---
console.log("\n--- 2. AI PROXY (/api/ai/gemini) & CREWAI SECURITY ---");
const resEmptyPrompt = makeRes();
await handleAiRoutes(makeReq("POST", "/api/ai/gemini", {}, { prompt: "" }), resEmptyPrompt, "/api/ai/gemini", {});
await resEmptyPrompt.done;
assert(resEmptyPrompt.statusCode === 400, "POST /api/ai/gemini rejects empty prompt with 400");

const savedGeminiEnv = process.env.GEMINI_API_KEY;
const savedGoogleEnv = process.env.GOOGLE_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
const resNoKey = makeRes();
await handleAiRoutes(makeReq("POST", "/api/ai/gemini", {}, { prompt: "Summarize STX40" }), resNoKey, "/api/ai/gemini", {});
await resNoKey.done;
if (savedGeminiEnv) process.env.GEMINI_API_KEY = savedGeminiEnv;
if (savedGoogleEnv) process.env.GOOGLE_API_KEY = savedGoogleEnv;
assert(resNoKey.statusCode === 503, "POST /api/ai/gemini returns 503 when no server or header key is configured");

const resCmdInject = makeRes();
await handleAiRoutes(makeReq("POST", "/api/crewai/run", {}, { ticker: "STX40 & calc.exe" }), resCmdInject, "/api/crewai/run", {});
await resCmdInject.done;
assert(resCmdInject.statusCode === 400, "POST /api/crewai/run blocks command injection ticker with 400");

// Verify sens.js no longer calls generativelanguage.googleapis.com directly
const sensSrc = fs.readFileSync("js/modules/sens.js", "utf8");
assert(!sensSrc.includes("generativelanguage.googleapis.com"), "js/modules/sens.js routes Gemini calls through /api/ai/gemini proxy (no direct URL ?key= exposure)");

// --- 3. ETF Proxy Caching ---
console.log("\n--- 3. ETF PROXY ROUTE (/api/price-history) ---");
clearPriceHistoryCache();
let dbQueries = 0;
const mockSb = {
    from() {
        const chain = {
            select() { return chain; },
            eq() { return chain; },
            order() { return chain; },
            limit() {
                dbQueries++;
                return Promise.resolve({
                    data: [{ etf_ticker: "STX40", trading_date: "2026-11-10", close_price: 112.5 }],
                    error: null
                });
            }
        };
        return chain;
    }
};
const rHist1 = makeRes();
await handleEtfProxyRoutes(makeReq("POST", "/api/price-history", {}, { tickers: ["STX40"] }), rHist1, "/api/price-history", { supabaseAdmin: mockSb });
await rHist1.done;
const rHist2 = makeRes();
await handleEtfProxyRoutes(makeReq("POST", "/api/price-history", {}, { tickers: ["STX40"] }), rHist2, "/api/price-history", { supabaseAdmin: mockSb });
await rHist2.done;
assert(rHist1.statusCode === 200 && rHist2.statusCode === 200 && dbQueries === 1, "POST /api/price-history serves cached ticker series on repeat request (1 DB query for 2 calls)");

// --- 4. Pure SARS TFSA Compliance Engine ---
console.log("\n--- 4. PURE SARS TFSA MODULE (js/modules/tracker/tfsa.js) ---");
assert(TFSA_ANNUAL_CAP_ZAR === 46000 && TFSA_LIFETIME_CAP_ZAR === 500000, "Statutory SARS TFSA limits accurate (R46k annual / R500k lifetime)");
assert(isTfsaPortfolioObj({ portfolio_name: "My TFSA 2026" }) === true, "Detects TFSA portfolio by name");
assert(isTfsaPortfolioObj({ portfolio_name: "Discretionary Core" }) === false, "Does not misclassify standard portfolio as TFSA");

const fyFeb = getSaTaxYearInfo("2028-02-29");
assert(fyFeb.fyKey === "2027/2028" && fyFeb.endDay === 29 && fyFeb.endIso === "2028-02-29", "Handles leap-year SA tax year end (29 Feb 2028)");
const fyMar = getSaTaxYearInfo("2028-03-01");
assert(fyMar.fyKey === "2028/2029" && fyMar.startIso === "2028-03-01", "Rolls over SA tax year accurately on 1 March");

const txs = [
    { transaction_id: "1", type: "BUY", portfolio_id: "tfsa", trade_date: "2026-04-15", quantity: 300, price_per_share: 100, brokerage_fees: 0 }, // R30,000 in FY 2026/2027
    { transaction_id: "2", type: "BUY", portfolio_id: "tfsa", trade_date: "2025-05-10", quantity: 400, price_per_share: 100, brokerage_fees: 0 }  // R40,000 in prior FY
];
const summary = computeTfsaFyPurchaseSummary(txs, "2026-06-01", t => t.portfolio_id === "tfsa");
assert(summary.fyUsedZar === 30000 && summary.fyRemainingZar === 16000, "Computes FY 2026/2027 TFSA usage (R30k used, R16k remaining)");
assert(summary.lifetimeUsedZar === 70000 && summary.lifetimeRemainingZar === 430000, "Computes lifetime TFSA usage across years (R70k used)");

const okBuy = validateTfsaAllowance(summary, 15000);
assert(okBuy.allowed === true, "Allows R15,000 TFSA purchase within R16,000 remaining annual cap");
const overBuy = validateTfsaAllowance(summary, 20000);
assert(overBuy.allowed === false && overBuy.excessZar === 4000, "Blocks R20,000 TFSA purchase exceeding annual cap by R4,000");

// --- 5. Static Allowlist (Public Root CSS/JS/JSON vs Blocked Secrets) ---
console.log("\n--- 5. STATIC ASSET ALLOWLIST REGRESSION ---");
const { serveStaticAsset } = requireCjs("../server/routes/static.js");
function runStaticCheck(urlPath) {
    return new Promise((resolve) => {
        const res = {
            status: 0,
            headers: {},
            writeHead(status, headers) { this.status = status; this.headers = headers || {}; },
            end(body) { resolve({ status: this.status, headers: this.headers, length: body ? body.length : 0 }); }
        };
        serveStaticAsset({ method: "GET", url: urlPath }, res, urlPath, process.cwd());
    });
}
const [rLandingCss, rLandingJs, rStylesCss, rDashboard, rEnv, rServerJs] = await Promise.all([
    runStaticCheck("/landing.css"),
    runStaticCheck("/landing.js"),
    runStaticCheck("/styles.css"),
    runStaticCheck("/dashboard.html"),
    runStaticCheck("/.env"),
    runStaticCheck("/server.js")
]);
assert(rLandingCss.status === 200 && String(rLandingCss.headers["Content-Type"]).includes("text/css"), "Serves /landing.css (200 text/css)");
assert(rLandingJs.status === 200 && String(rLandingJs.headers["Content-Type"]).includes("javascript"), "Serves /landing.js (200 application/javascript)");
assert(rStylesCss.status === 200 && String(rStylesCss.headers["Content-Type"]).includes("text/css"), "Serves /styles.css (200 text/css)");
assert(rDashboard.status === 200 && rDashboard.length > 100000, "Serves /dashboard.html via unified app.html shell (200)");
assert(rEnv.status === 403 && rServerJs.status === 403, "Still blocks /.env and /server.js (403 Forbidden)");

console.log("\n================================================================================");
console.log(`  PHASE 4 AUDIT HARDENING RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");
if (failed > 0) process.exit(1);
