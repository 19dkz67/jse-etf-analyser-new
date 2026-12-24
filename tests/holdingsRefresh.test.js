/**
 * tests/holdingsRefresh.test.js
 * Comprehensive test suite for:
 *  - Backend ETF constituent holdings sync & metadata engine (server/lib/etfHoldingsSync.js)
 *  - Server proxy routes (/api/etf-holdings, /api/etf-holdings/status, /api/etf-holdings/refresh)
 *  - Vercel serverless function (api/etf-holdings.js)
 *  - Frontend unified holdingsRefreshService.js (both User Portfolio Holdings & ETF Underlying Holdings)
 *  - UI module integration checks across Tracker, P&L, Command Centre, X-Ray, Overlap, Explorer, Data Quality
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const etfHoldingsSync = require("../server/lib/etfHoldingsSync");
const { handleEtfProxyRoutes } = require("../server/routes/etfProxy");

// Minimal localStorage/window mocks for frontend ES module tests
const _storage = new Map();
globalThis.localStorage = {
    getItem: (k) => (_storage.has(k) ? _storage.get(k) : null),
    setItem: (k, v) => _storage.set(k, String(v)),
    removeItem: (k) => _storage.delete(k),
    clear: () => _storage.clear()
};
const _sess = new Map();
globalThis.sessionStorage = {
    getItem: (k) => (_sess.has(k) ? _sess.get(k) : null),
    setItem: (k, v) => _sess.set(k, String(v)),
    removeItem: (k) => _sess.delete(k),
    clear: () => _sess.clear()
};
const _dispatchedEvents = [];
globalThis.window = {
    etfs: [
        { ticker: "STX40", name: "Satrix 40 ETF", holdings: [{ name: "Old Co", weight: 5.0 }] },
        { ticker: "SYG500", name: "Sygnia Itrix S&P 500 ETF", holdings: [] }
    ],
    etfHoldings: [],
    dispatchEvent: (ev) => _dispatchedEvents.push(ev),
    showToast: () => {},
    showTrackerToast: () => {}
};
if (typeof globalThis.CustomEvent === "undefined") {
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, opts = {}) {
            this.type = type;
            this.detail = opts.detail;
        }
    };
}

const {
    formatHoldingsUpdatedDate,
    markUserPortfolioHoldingsUpdated,
    recordEtfHoldingsMetadata,
    registerHistoricalFactsheetDates,
    getEtfHoldingsDate,
    getPortfolioHoldingsAsOfDate,
    getHoldingsLastUpdatedMeta,
    refreshUserPortfolioHoldings,
    refreshEtfConstituentHoldings,
    refreshAllPortfolioHoldings,
    renderHoldingsRefreshBarHtml
} = await import("../js/core/holdingsRefreshService.js");
const { state } = await import("../js/core/state.js");
const { DATA_STATUS_PAYLOAD } = await import("../js/core/dataStatus.js");
const { DATA_PROVENANCE_REGISTRY } = await import("../js/core/dataProvenance.js");
const { centralDataRepository } = await import("../js/core/centralDataRepository.js");

let passed = 0;
let failed = 0;

async function test(name, fn) {
    try {
        await fn();
        console.log(`  ✓ [PASS] ${name}`);
        passed++;
    } catch (err) {
        console.error(`  ✗ [FAIL] ${name}: ${err.stack || err.message}`);
        failed++;
    }
}

function createMockSupabase(rows = []) {
    return {
        from: () => ({
            select: () => ({
                order: () => ({
                    range: async (from, to) => ({
                        data: rows.slice(from, to + 1),
                        error: null
                    })
                })
            })
        })
    };
}

function createMockRes() {
    const headers = {};
    let statusCode = 200;
    let body = "";
    return {
        headers,
        get statusCode() { return statusCode; },
        get body() { return body; },
        setHeader(k, v) { headers[k.toLowerCase()] = v; },
        writeHead(code, hdrs = {}) {
            statusCode = code;
            for (const [k, v] of Object.entries(hdrs)) headers[k.toLowerCase()] = v;
        },
        status(code) { statusCode = code; return this; },
        end(chunk = "") { body += chunk; },
        json() { return JSON.parse(body); }
    };
}

console.log("================================================================================");
console.log("  PORTFOLIO & ETF HOLDINGS REFRESH + LAST-UPDATED DATE TEST SUITE");
console.log("================================================================================");

await test("Backend loadLocalFallbackHoldings loads holdings and strips factsheet parser noise", () => {
    const rows = etfHoldingsSync.loadLocalFallbackHoldings(path.resolve("."));
    assert.ok(rows.length > 100, `Expected > 100 fallback holdings rows, got ${rows.length}`);
    const hasNoise = rows.some(r => /^(total expense|transaction costs|securities lending)/i.test(r.holding_name));
    assert.equal(hasNoise, false, "Parser noise rows must be excluded");
});

await test("Backend refreshEtfHoldings persists metadata and returns accurate timestamps & counts", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "holdings-sync-"));
    try {
        etfHoldingsSync.resetHoldingsMemoryCache();
        const mockRows = [
            { etf_ticker: "STX40", holding_name: "Naspers", weight: 9.4, updated_at: "2026-12-20T10:00:00Z" },
            { etf_ticker: "STX40", holding_name: "FirstRand", weight: 6.1, updated_at: "2026-12-20T10:00:00Z" },
            { etf_ticker: "SYG500", holding_name: "Apple Inc", weight: 7.2, updated_at: "2026-12-21T10:00:00Z" }
        ];
        const res = await etfHoldingsSync.refreshEtfHoldings({
            supabaseAdmin: createMockSupabase(mockRows),
            baseDir: tmpDir,
            trigger: "manual"
        });
        assert.equal(res.success, true);
        assert.equal(res.holdings.length, 3);
        assert.equal(res.meta.etfCount, 2);
        assert.equal(res.meta.holdingsCount, 3);
        assert.equal(res.meta.holdingsAsOfDate, "2026-12-21");
        assert.ok(res.meta.lastUpdatedAt, "lastUpdatedAt must be set");
        assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(res.meta.lastUpdatedDate), "lastUpdatedDate must be YYYY-MM-DD");

        // Verify persisted on disk
        const metaFile = path.join(tmpDir, "cached_etf_holdings_meta.json");
        assert.ok(fs.existsSync(metaFile), "cached_etf_holdings_meta.json should be written");
        const status = etfHoldingsSync.getHoldingsStatus(tmpDir);
        assert.equal(status.holdingsCount, 3);
        assert.equal(status.lastTrigger, "manual");
    } finally {
        etfHoldingsSync.resetHoldingsMemoryCache();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

await test("Server routes handle GET /api/etf-holdings, /status, and POST /refresh with headers", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "holdings-route-"));
    try {
        etfHoldingsSync.resetHoldingsMemoryCache();
        const mockRows = [
            { etf_ticker: "STX40", holding_name: "Gold Fields", weight: 8.8 },
            { etf_ticker: "STX40", holding_name: "Naspers", weight: 8.5 }
        ];
        const ctx = { supabaseAdmin: createMockSupabase(mockRows), rootDir: tmpDir };

        // 1. POST /api/etf-holdings/refresh
        const postReq = { method: "POST", url: "/api/etf-holdings/refresh", headers: {}, on: (ev, cb) => { if (ev === "end") cb(); } };
        const postRes = createMockRes();
        const handledPost = await handleEtfProxyRoutes(postReq, postRes, "/api/etf-holdings/refresh", ctx);
        assert.equal(handledPost, true);
        assert.equal(postRes.statusCode, 200);
        const postJson = postRes.json();
        assert.equal(postJson.success, true);
        assert.equal(postJson.holdings.length, 2);
        assert.ok(postRes.headers["x-holdings-last-updated"], "Sets X-Holdings-Last-Updated header");
        assert.ok(postRes.headers["x-holdings-last-updated-date"], "Sets X-Holdings-Last-Updated-Date header");

        // 2. GET /api/etf-holdings/status
        const statusReq = { method: "GET", url: "/api/etf-holdings/status", headers: {} };
        const statusRes = createMockRes();
        const handledStatus = await handleEtfProxyRoutes(statusReq, statusRes, "/api/etf-holdings/status", ctx);
        assert.equal(handledStatus, true);
        assert.equal(statusRes.statusCode, 200);
        assert.equal(statusRes.json().etfCount, 1);

        // 3. GET /api/etf-holdings (backwards-compatible array + headers)
        const getReq = { method: "GET", url: "/api/etf-holdings", headers: {} };
        const getRes = createMockRes();
        await handleEtfProxyRoutes(getReq, getRes, "/api/etf-holdings", ctx);
        assert.equal(getRes.statusCode, 200);
        assert.ok(Array.isArray(getRes.json()), "Default GET /api/etf-holdings returns array");
        assert.ok(getRes.headers["x-holdings-last-updated-date"], "GET returns date header");

        // 4. GET /api/etf-holdings?include_meta=1
        const metaReq = { method: "GET", url: "/api/etf-holdings?include_meta=1", headers: {} };
        const metaRes = createMockRes();
        await handleEtfProxyRoutes(metaReq, metaRes, "/api/etf-holdings", ctx);
        assert.equal(metaRes.statusCode, 200);
        assert.ok(metaRes.json().meta && Array.isArray(metaRes.json().holdings), "include_meta=1 returns { holdings, meta }");
    } finally {
        etfHoldingsSync.resetHoldingsMemoryCache();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

await test("Frontend formatHoldingsUpdatedDate handles ISO timestamps, YYYY-MM-DD, and null", () => {
    assert.equal(formatHoldingsUpdatedDate(null), "Not yet refreshed");
    const dateOnly = formatHoldingsUpdatedDate("2026-12-23");
    assert.ok(dateOnly.includes("2026") && dateOnly.includes("23"), `Unexpected date format: ${dateOnly}`);
    const fullTs = formatHoldingsUpdatedDate("2026-12-23T08:45:00.000Z");
    assert.ok(fullTs.includes("2026") && fullTs.includes(":"), `Unexpected full timestamp format: ${fullTs}`);
});

await test("Frontend markUserPortfolioHoldingsUpdated & recordEtfHoldingsMetadata sync state, provenance & repository", () => {
    const ts = "2026-12-23T08:50:00.000Z";
    const uMeta = markUserPortfolioHoldingsUpdated({ portfolioId: "p_tfsa_1", timestamp: ts, source: "Manual Refresh" });
    assert.equal(uMeta.lastUpdatedAt, ts);
    assert.equal(state.portfolioHoldingsLastUpdated, ts);

    const eMeta = recordEtfHoldingsMetadata({
        lastUpdatedAt: ts,
        lastUpdatedDate: "2026-12-23",
        holdingsAsOfDate: "2026-12-20",
        holdingsCount: 1250,
        etfCount: 141,
        source: "Supabase etf_holdings"
    });
    assert.equal(eMeta.lastUpdatedDate, "2026-12-23");
    assert.equal(DATA_STATUS_PAYLOAD.holdingsDate, "2026-12-20");
    assert.equal(DATA_PROVENANCE_REGISTRY.etf_holdings.lastVerified, "2026-12-20");
    assert.equal(centralDataRepository.getFreshnessReport().domains.holdings.lastUpdated, "2026-12-20");

    const combined = getHoldingsLastUpdatedMeta("p_tfsa_1");
    assert.equal(combined.portfolioUpdatedAt, ts);
    assert.equal(combined.etfHoldingsUpdatedDate, "2026-12-23");
});

await test("Per-ETF & Portfolio factsheet reporting dates resolve single dates and date ranges cleanly", () => {
    const localMap = etfHoldingsSync.loadLocalFactsheetMap(path.resolve("."));
    assert.ok(Object.keys(localMap).length >= 40, `Expected >= 40 dated ETFs in local_historical_holdings.json, got ${Object.keys(localMap).length}`);
    assert.equal(localMap.STX40?.asOfDate, "2026-03-31");

    registerHistoricalFactsheetDates([
        { ticker: "STX40", quarter_date: "2026-03-31" },
        { ticker: "SYG500", quarter_date: "2026-03-31" },
        { ticker: "ETFT40", quarter_date: "2026-04-21" }
    ]);

    const stxDate = getEtfHoldingsDate("STX40");
    assert.equal(stxDate.date, "2026-03-31");
    assert.equal(stxDate.isExact, true);

    const sameDatePort = getPortfolioHoldingsAsOfDate(["STX40", "SYG500"]);
    assert.equal(sameDatePort.earliestDate, "2026-03-31");
    assert.equal(sameDatePort.latestDate, "2026-03-31");
    assert.equal(sameDatePort.datedCount, 2);
    assert.ok(!sameDatePort.formatted.includes("–"), "Uniform date portfolio should show a single date");

    const rangePort = getPortfolioHoldingsAsOfDate(["STX40", "ETFT40"]);
    assert.equal(rangePort.earliestDate, "2026-03-31");
    assert.equal(rangePort.latestDate, "2026-04-21");
    assert.ok(rangePort.formatted.includes("–"), `Mixed date portfolio should show range, got: ${rangePort.formatted}`);

    const htmlPort = renderHoldingsRefreshBarHtml({ idPrefix: "pt", scope: "all", tickers: ["STX40", "SYG500"] });
    assert.ok(htmlPort.includes("Portfolio Date:"), "Renders Portfolio Date pill");
    assert.ok(htmlPort.includes("31 Mar 2026"), "Displays formatted portfolio factsheet date");

    const htmlSingle = renderHoldingsRefreshBarHtml({ idPrefix: "etf", scope: "etf", tickers: ["STX40"] });
    assert.ok(htmlSingle.includes("Factsheet Date:"), "Renders Factsheet Date pill for single ETF");
});

await test("Frontend refreshEtfConstituentHoldings updates window.etfs & dispatches event", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
        assert.ok(String(url).includes("/api/etf-holdings/refresh"));
        return {
            ok: true,
            status: 200,
            headers: { get: () => null },
            json: async () => ({
                success: true,
                holdings: [
                    { etf_ticker: "STX40", holding_name: "Gold Fields", weight: 10.2 },
                    { etf_ticker: "SYG500", holding_name: "Microsoft Corp", weight: 7.1 }
                ],
                meta: {
                    lastUpdatedAt: "2026-12-23T09:15:00.000Z",
                    lastUpdatedDate: "2026-12-23",
                    holdingsAsOfDate: "2026-12-22",
                    holdingsCount: 2,
                    etfCount: 2,
                    source: "Supabase etf_holdings"
                }
            })
        };
    };

    try {
        const res = await refreshEtfConstituentHoldings({ trigger: "manual", silent: true });
        assert.equal(res.success, true);
        assert.equal(globalThis.window.etfs[0].holdings[0].name, "Gold Fields");
        assert.equal(globalThis.window.etfs[1].holdings[0].name, "Microsoft Corp");
        assert.equal(res.meta.lastUpdatedDate, "2026-12-23");
        assert.ok(_dispatchedEvents.some(e => e.type === "jse-etf-holdings-refreshed"));
    } finally {
        globalThis.fetch = origFetch;
    }
});

await test("Frontend refreshUserPortfolioHoldings & refreshAllPortfolioHoldings orchestrate reload & timestamp", async () => {
    let trackerLoaded = false;
    let yahooSynced = false;
    globalThis.window.loadTrackerData = async () => { trackerLoaded = true; };
    globalThis.window.syncYahooMarketData = async (force) => { yahooSynced = Boolean(force); };

    const userRes = await refreshUserPortfolioHoldings({ forcePrices: true, portfolioId: "p_core", silent: true });
    assert.equal(userRes.success, true);
    assert.equal(trackerLoaded, true, "loadTrackerData must be invoked");
    assert.equal(yahooSynced, true, "syncYahooMarketData(true) must be invoked");
    assert.ok(userRes.meta.lastUpdatedAt);

    // Combined refresh bar HTML renders both timestamp and Refresh Holdings button
    const html = renderHoldingsRefreshBarHtml({ idPrefix: "pt", scope: "all", portfolioId: "p_core" });
    assert.ok(html.includes("Holdings Updated:"), "Renders Holdings Updated label");
    assert.ok(html.includes("Refresh Holdings"), "Renders Refresh Holdings button");
    assert.ok(html.includes('id="btn-pt-refresh-holdings"'), "Renders unique button ID");
    assert.ok(html.includes('id="pt-holdings-updated-badge"'), "Renders unique timestamp pill ID");
});

await test("All key portfolio & holdings UI modules integrate Refresh Holdings and Last Updated display", () => {
    const filesToVerify = [
        "js/modules/tracker.js",
        "js/modules/portfolioPnlView.js",
        "js/modules/commandCentre.js",
        "js/modules/xray.js",
        "js/modules/overlap.js",
        "js/modules/registry.js",
        "js/modules/dataQualityWorkspaceUi.js"
    ];
    for (const relPath of filesToVerify) {
        const src = fs.readFileSync(path.resolve(relPath), "utf8");
        assert.ok(
            src.includes("holdingsRefreshService.js"),
            `${relPath} must import holdingsRefreshService.js`
        );
    }
    const vercelCfg = JSON.parse(fs.readFileSync(path.resolve("vercel.json"), "utf8"));
    assert.ok(
        vercelCfg.rewrites.some(r => r.source === "/api/etf-holdings/:path*"),
        "vercel.json must route /api/etf-holdings/:path* to api/etf-holdings"
    );
});

console.log("\n================================================================================");
console.log(`  HOLDINGS REFRESH TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================");

if (failed > 0) process.exit(1);
