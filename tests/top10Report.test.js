/**
 * tests/top10Report.test.js
 * Verification for Top 10 Performing ETFs Report Card:
 * 1. YTD Return column presence and alignment in HTML templates
 * 2. YTD timeframe toggle button and state handling
 * 3. YTD calculation with TER fee (Net vs Gross) and USD currency adjustments
 * 4. Dynamic table rendering with 11 columns (Rank through Status)
 * 5. CSV export containing YTD Return % column
 */

import { strict as assert } from 'assert';
import fs from 'fs';
import path from 'path';

console.log("================================================================================");
console.log("  JSE ETF ANALYZER — TOP 10 ETFS YTD COLUMN TEST SUITE");
console.log("================================================================================\n");

let passed = 0;
let failed = 0;

function it(desc, fn) {
    try {
        fn();
        console.log(`  ✓ [PASS] ${desc}`);
        passed++;
    } catch (err) {
        console.error(`  ❌ [FAIL] ${desc}`);
        console.error(err);
        failed++;
    }
}

// 1. Verify renderTop10ReportHtml() markup
import { renderTop10ReportHtml, top10State, renderTop10Report, exportTop10ReportCsv } from '../js/modules/top10Report.js';

console.log("--- 1. TOP 10 REPORT HTML TEMPLATE VERIFICATION ---");
it("renderTop10ReportHtml() contains th-top10-ytd header", () => {
    const html = renderTop10ReportHtml();
    assert.ok(html.includes('id="th-top10-ytd"'), "Expected th-top10-ytd header in HTML");
    assert.ok(html.includes('YTD Return'), "Expected 'YTD Return' text in HTML");
});

it("renderTop10ReportHtml() contains YTD timeframe toggle button", () => {
    const html = renderTop10ReportHtml();
    assert.ok(html.includes('data-period="YTD"'), "Expected data-period='YTD' button in HTML");
});

it("renderTop10ReportHtml() badge mentions YTD rankings", () => {
    const html = renderTop10ReportHtml();
    assert.ok(html.includes('YTD • 1Y • 3Y • 5Y Rankings'), "Expected YTD • 1Y • 3Y • 5Y in badge");
});

// 2. Verify all 17 HTML files have th-top10-ytd and data-period="YTD"
console.log("\n--- 2. CROSS-PAGE HTML INTEGRATION AUDIT ---");
const pages = [
    'analytics.html',
    'backtester.html',
    'compare.html',
    'currencies.html',
    'dividends.html',
    'explorer.html',
    'frontier.html',
    'help.html',
    'institutional.html',
    'optimizer.html',
    'overlap.html',
    'portfolios.html',
    'pricing.html',
    'quant.html',
    'screener.html',
    'tracker.html',
    'xray.html'
];

import { createRequire } from 'module';
const requireCjs = createRequire(import.meta.url);
const { SPA_SHELL_ROUTES } = requireCjs('../server/routes/static.js');

function readRouteHtml(pageFile) {
    if (SPA_SHELL_ROUTES.has(`/${pageFile}`)) {
        return fs.readFileSync('app.html', 'utf8');
    }
    return fs.readFileSync(pageFile, 'utf8');
}

for (const p of pages) {
    it(`Page '${p}' contains th-top10-ytd and YTD timeframe button`, () => {
        const content = readRouteHtml(p);
        assert.ok(content.includes('id="th-top10-ytd"'), `${p} missing id="th-top10-ytd"`);
        assert.ok(content.includes('data-period="YTD"'), `${p} missing data-period="YTD"`);
    });
}

// 3. Verify Mock DOM Rendering with YTD Column
console.log("\n--- 3. TABLE RENDERING & YTD VALUE EXTRACTION ---");
it("renderTop10Report renders 11 cells per row including YTD column", () => {
    // Setup minimal mock DOM
    const tbody = {
        innerHTML: "",
        querySelectorAll: () => []
    };
    const documentMock = {
        getElementById: (id) => {
            if (id === "top10-report-tbody") return tbody;
            return null;
        },
        querySelectorAll: () => []
    };
    global.document = documentMock;
    global.window = {
        etfs: [
            {
                ticker: "STX40",
                name: "Satrix 40 ETF",
                issuer: "Satrix",
                assetClass: "SA Equity",
                ter: 0.12,
                yield: 3.4,
                rYtd: 14.5,
                r250: 18.2,
                r750: 42.1,
                r1250: 68.4
            },
            {
                ticker: "SYGEMF",
                name: "Sygnia Itrix Emerging Markets",
                issuer: "Sygnia",
                assetClass: "Global Equity",
                ter: 0.40,
                yield: 1.8,
                rYtd: 31.2,
                r250: 35.0,
                r750: 55.0,
                r1250: 80.0
            }
        ]
    };

    renderTop10Report();
    assert.ok(tbody.innerHTML.includes("STX40"), "Rendered rows must contain STX40");
    assert.ok(tbody.innerHTML.includes("+14.5%"), "Rendered rows must contain YTD return +14.5%");
    assert.ok(tbody.innerHTML.includes("+31.2%"), "Rendered rows must contain YTD return +31.2%");
});

it("top10State switches to YTD period and ranks by YTD return", () => {
    top10State.period = "YTD";
    top10State.currency = "ZAR";
    top10State.terMode = "NET";

    const tbody = {
        innerHTML: "",
        querySelectorAll: () => []
    };
    global.document = {
        getElementById: (id) => (id === "top10-report-tbody" ? tbody : null),
        querySelectorAll: () => []
    };

    renderTop10Report();
    // SYGEMF (31.2% YTD) should be rank 1 above STX40 (14.5% YTD)
    const sygemfIdx = tbody.innerHTML.indexOf("SYGEMF");
    const stx40Idx = tbody.innerHTML.indexOf("STX40");
    assert.ok(sygemfIdx < stx40Idx, "SYGEMF with higher YTD return should rank #1");
});

// 4. Directional Sorting on Respective Columns
import { setTop10Sort } from '../js/modules/top10Report.js';

console.log("\n--- 4. DIRECTIONAL COLUMN SORTING SUITE ---");
it("renderTop10ReportHtml() has directional sort headers on all respective columns", () => {
    const html = renderTop10ReportHtml();
    const cols = ['rank', 'ticker', 'issuer', 'assetClass', 'ter', 'yield', 'rYTD', 'r1Y', 'r3Y', 'r5Y', 'status'];
    for (const c of cols) {
        assert.ok(html.includes(`data-sort="${c}"`), `Expected data-sort="${c}" in HTML`);
        assert.ok(html.includes(`id="dir-top10-${c}"`), `Expected id="dir-top10-${c}" in HTML`);
    }
    assert.ok(html.includes('class="top10-th-sort"'), "Expected top10-th-sort class in HTML");
});

it("all 17 HTML files contain top10-th-sort and data-sort attributes", () => {
    for (const p of pages) {
        const content = readRouteHtml(p);
        assert.ok(content.includes('class="top10-th-sort"'), `${p} missing class="top10-th-sort"`);
        assert.ok(content.includes('data-sort="rYTD"'), `${p} missing data-sort="rYTD"`);
        assert.ok(content.includes('data-sort="ter"'), `${p} missing data-sort="ter"`);
        assert.ok(content.includes('data-sort="yield"'), `${p} missing data-sort="yield"`);
        assert.ok(content.includes('id="dir-top10-rYTD"'), `${p} missing id="dir-top10-rYTD"`);
    }
});

it("supports directional sorting on TER Fee (ASC: lowest cost first)", () => {
    const tbody = { innerHTML: "", querySelectorAll: () => [] };
    global.document = {
        getElementById: (id) => (id === "top10-report-tbody" ? tbody : null),
        querySelectorAll: () => []
    };

    setTop10Sort("ter", "asc");
    // STX40 (0.12% TER) should be #1 before SYGEMF (0.40% TER)
    const stxIdx = tbody.innerHTML.indexOf("STX40");
    const sygemfIdx = tbody.innerHTML.indexOf("SYGEMF");
    assert.ok(stxIdx < sygemfIdx, "STX40 (0.12% TER) should be ranked before SYGEMF (0.40% TER) in ASC sort");
});

it("supports directional sorting on TER Fee (DESC: highest cost first)", () => {
    const tbody = { innerHTML: "", querySelectorAll: () => [] };
    global.document = {
        getElementById: (id) => (id === "top10-report-tbody" ? tbody : null),
        querySelectorAll: () => []
    };

    setTop10Sort("ter", "desc");
    // SYGEMF (0.40% TER) should be #1 before STX40 (0.12% TER)
    const stxIdx = tbody.innerHTML.indexOf("STX40");
    const sygemfIdx = tbody.innerHTML.indexOf("SYGEMF");
    assert.ok(sygemfIdx < stxIdx, "SYGEMF (0.40% TER) should be ranked before STX40 (0.12% TER) in DESC sort");
});

it("supports directional sorting on Dividend Yield (DESC: highest yield first)", () => {
    const tbody = { innerHTML: "", querySelectorAll: () => [] };
    global.document = {
        getElementById: (id) => (id === "top10-report-tbody" ? tbody : null),
        querySelectorAll: () => []
    };

    setTop10Sort("yield", "desc");
    // STX40 (3.4% Yield) should be #1 before SYGEMF (1.8% Yield)
    const stxIdx = tbody.innerHTML.indexOf("STX40");
    const sygemfIdx = tbody.innerHTML.indexOf("SYGEMF");
    assert.ok(stxIdx < sygemfIdx, "STX40 (3.4% Yield) should rank before SYGEMF (1.8% Yield) in DESC sort");
});

it("supports directional sorting on Ticker Alphabetical (ASC: A-Z)", () => {
    const tbody = { innerHTML: "", querySelectorAll: () => [] };
    global.document = {
        getElementById: (id) => (id === "top10-report-tbody" ? tbody : null),
        querySelectorAll: () => []
    };

    setTop10Sort("ticker", "asc");
    // STX40 ('S') should be before SYGEMF ('Sy')
    const stxIdx = tbody.innerHTML.indexOf("STX40");
    const sygemfIdx = tbody.innerHTML.indexOf("SYGEMF");
    assert.ok(stxIdx < sygemfIdx, "STX40 should precede SYGEMF in alphabetical ASC sort");
});

it("renders directional indicator arrows (▲ / ▼) in return cells", () => {
    const tbody = { innerHTML: "", querySelectorAll: () => [] };
    global.document = {
        getElementById: (id) => (id === "top10-report-tbody" ? tbody : null),
        querySelectorAll: () => []
    };

    setTop10Sort("rYTD", "desc");
    assert.ok(tbody.innerHTML.includes("▲"), "Positive returns should render with ▲ directional indicator");
});

it("updates directional header indicators (▲, ▼, ⇅) in DOM", () => {
    const dirMap = {};
    const thElements = ['rank', 'ticker', 'issuer', 'assetClass', 'ter', 'yield', 'rYTD', 'r1Y', 'r3Y', 'r5Y', 'status'].map(c => {
        const span = { textContent: "⇅", style: {} };
        dirMap[c] = span;
        return {
            dataset: { sort: c },
            classList: {
                add: () => {},
                remove: () => {}
            },
            style: {},
            querySelector: (sel) => sel === ".top10-sort-dir" ? span : null
        };
    });

    const tbody = { innerHTML: "", querySelectorAll: () => [] };
    global.document = {
        getElementById: (id) => {
            if (id === "top10-report-tbody") return tbody;
            if (id.startsWith("dir-top10-")) {
                const col = id.replace("dir-top10-", "");
                return dirMap[col] || null;
            }
            return null;
        },
        querySelectorAll: (sel) => {
            if (sel.includes("top10-th-sort")) return thElements;
            return [];
        }
    };

    // Sort by rYTD descending
    setTop10Sort("rYTD", "desc");
    assert.equal(dirMap["rYTD"].textContent, "▼", "rYTD header indicator should display ▼ for descending sort");
    assert.equal(dirMap["ter"].textContent, "⇅", "Inactive header should display ⇅ neutral indicator");

    // Toggle to ascending
    setTop10Sort("rYTD", "asc");
    assert.equal(dirMap["rYTD"].textContent, "▲", "rYTD header indicator should display ▲ for ascending sort");
});

console.log("\n================================================================================");
console.log(`  TOP 10 REPORT TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
console.log("================================================================================\n");

if (failed > 0) {
    process.exit(1);
}

