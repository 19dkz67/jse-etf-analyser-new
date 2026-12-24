/**
 * tests/uxRedesign.test.js
 * Unit & integration tests for Prompt 13 — UX & Interface Redesign (`js/core/uxSystem.js`).
 */

import assert from "node:assert/strict";
import {
    formatZar,
    formatZarCompact,
    formatPercent,
    formatSignedPercent,
    formatBps,
    formatRatio,
    CHART_PALETTE,
    getChartThemeColors,
    memoizeComputation,
    clearComputationCache,
    getComputationCacheStats,
    getExperienceMode,
    setExperienceMode,
    toggleExperienceMode,
    getRelatedModulesForTab,
    getUnifiedPortfolioOptions,
    syncUnifiedPortfolioSelection,
    buildChartDataTableHtml,
    describeChartSummary,
    renderLoadingState,
    renderEmptyState,
    renderErrorBanner,
    matchMetricKeyFromLabel,
    KEYBOARD_SHORTCUTS
} from "../js/core/uxSystem.js";
import { state } from "../js/core/state.js";

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        fn();
        passed++;
    } catch (err) {
        failed++;
        console.error(`  FAIL: ${name}\n   -> ${err.message}`);
    }
}

console.log("\n=== Prompt 13: UX & Interface Redesign Test Suite ===");

// 1. Financial Number Formatting
test("formatZar formats positive, negative, and invalid numbers cleanly", () => {
    assert.ok(formatZar(12500.5).startsWith("R12"));
    assert.ok(formatZar(-450.25).startsWith("-R450"));
    assert.equal(formatZar(NaN), "—");
});

test("formatZarCompact abbreviates k, M, and B cleanly", () => {
    assert.equal(formatZarCompact(1500000), "R1.50M");
    assert.equal(formatZarCompact(2500000000), "R2.50B");
    assert.equal(formatZarCompact(45000), "R45.0k");
    assert.equal(formatZarCompact(-1200), "-R1.2k");
});

test("formatPercent, formatSignedPercent, formatBps, and formatRatio work consistently", () => {
    assert.equal(formatPercent(12.345), "12.35%");
    assert.equal(formatSignedPercent(4.2), "+4.20%");
    assert.equal(formatSignedPercent(-1.5), "-1.50%");
    assert.equal(formatBps(0.25), "25 bps");
    assert.equal(formatRatio(1.428), "1.43x");
});

// 2. Consistent Bloomberg-Inspired Chart Palettes
test("CHART_PALETTE exposes distinct dark and light palettes", () => {
    assert.equal(CHART_PALETTE.dark.primary, "#d4a84b");
    assert.equal(CHART_PALETTE.light.primary, "#9a6c14");
    assert.ok(CHART_PALETTE.dark.series.length >= 8);
    assert.ok(CHART_PALETTE.light.series.length >= 8);
    assert.equal(getChartThemeColors("light").primary, "#9a6c14");
    assert.equal(getChartThemeColors("dark").primary, "#d4a84b");
});

// 3. Performance Memoization Cache
test("memoizeComputation caches repeated expensive results and reports hit rate", () => {
    clearComputationCache();
    let computeCalls = 0;
    const r1 = memoizeComputation("test-key-1", () => { computeCalls++; return { score: 92 }; }, 60000);
    const r2 = memoizeComputation("test-key-1", () => { computeCalls++; return { score: 99 }; }, 60000);
    assert.equal(computeCalls, 1);
    assert.deepEqual(r1, r2);
    const stats = getComputationCacheStats();
    assert.equal(stats.hits, 1);
    assert.equal(stats.misses, 1);
    assert.equal(stats.hitRatePct, 50);
    clearComputationCache();
});

// 4. Beginner Mode vs Pro Mode
test("Experience mode toggles cleanly between beginner and pro", () => {
    assert.equal(setExperienceMode("pro"), "pro");
    assert.equal(getExperienceMode(), "pro");
    assert.equal(toggleExperienceMode(), "beginner");
    assert.equal(setExperienceMode("beginner"), "beginner");
    assert.equal(setExperienceMode("pro"), "pro");
});

// 5. Contextual Related-Module Navigation
test("getRelatedModulesForTab returns contextual links for core modules and aliases", () => {
    const builderLinks = getRelatedModulesForTab("portfolios");
    assert.ok(builderLinks.some(l => l.tab === "optimizer"));
    assert.ok(builderLinks.some(l => l.tab === "backtester"));
    assert.ok(builderLinks.some(l => l.tab === "tracker"));
    assert.ok(builderLinks.some(l => l.tab === "reports"));

    const trackerLinks = getRelatedModulesForTab("tracker");
    assert.ok(trackerLinks.some(l => l.tab === "dividends"));
    assert.ok(trackerLinks.some(l => l.tab === "portfolios"));

    const explorerLinks = getRelatedModulesForTab("explorer");
    assert.ok(explorerLinks.some(l => l.tab === "compare"));
    assert.ok(explorerLinks.some(l => l.tab === "wizard"));

    const wizardLinks = getRelatedModulesForTab("wizard");
    assert.ok(wizardLinks.some(l => l.tab === "portfolios"));
    assert.ok(wizardLinks.some(l => l.tab === "backtester"));
});

// 6. Unified Active Portfolio Sync across Modules
test("Unified portfolio options include saved and model portfolios and sync allocations", () => {
    state.userPortfolios = [
        { id: "p-retire", portfolio_name: "Retirement Core", allocations: { STX40: 50, SYGWD: 50 } }
    ];
    state.portfolios = [
        { id: "m-balanced", name: "Balanced Model", allocations: { STX40: 40, SYG500: 35, STXGVI: 25 } }
    ];
    const opts = getUnifiedPortfolioOptions();
    assert.ok(opts.some(o => o.key === "user:p-retire"));
    assert.ok(opts.some(o => o.key === "model:m-balanced"));

    const synced = syncUnifiedPortfolioSelection("model:m-balanced");
    assert.equal(synced.name, "Balanced Model");
    assert.deepEqual(state.customAllocations, { STX40: 40, SYG500: 35, STXGVI: 25 });
    assert.deepEqual(state.compareList, ["STX40", "SYG500", "STXGVI"]);

    // Switching to another portfolio updates compareList in descending weight order (max 10)
    state.userPortfolios.push({
        id: "p-reg28",
        portfolio_name: "Regulation 28 Retirement",
        allocations: { GLD: 5, STX40: 35, STXGVI: 20, SYGWD: 40 }
    });
    const syncedReg28 = syncUnifiedPortfolioSelection("user:p-reg28");
    assert.equal(syncedReg28.name, "Regulation 28 Retirement");
    assert.deepEqual(state.compareList, ["SYGWD", "STX40", "STXGVI", "GLD"]);

    // Large 12-ETF portfolio caps compareList at top 10 by weight
    state.userPortfolios.push({
        id: "p-broad12",
        portfolio_name: "Broad 12-ETF Basket",
        allocations: {
            STX40: 15, SYGWD: 14, SYG500: 12, STXGVI: 10, GLD: 9,
            STXDIV: 8, STXPRO: 7, STXEMG: 6, STXNDQ: 5, STXRES: 5,
            STXFIN: 5, STXIND: 4
        }
    });
    syncUnifiedPortfolioSelection("user:p-broad12");
    assert.equal(state.compareList.length, 10);
    assert.equal(state.compareList[0], "STX40");
    assert.equal(state.compareList[1], "SYGWD");
});

// 7. Accessible Chart Data Tables & Summaries
test("buildChartDataTableHtml renders clean accessible HTML tables and samples dense series", () => {
    const denseLabels = Array.from({ length: 120 }, (_, i) => `Day ${i + 1}`);
    const denseValues = Array.from({ length: 120 }, (_, i) => 10000 + i * 50);
    const mockChart = {
        config: { type: "line" },
        data: {
            labels: denseLabels,
            datasets: [{ label: "Portfolio Value (ZAR)", data: denseValues }]
        },
        options: { plugins: { title: { text: "Historical Growth" } } }
    };
    const html = buildChartDataTableHtml(mockChart);
    assert.ok(html.includes("<table class=\"ux-accessible-chart-table\""));
    assert.ok(html.includes("Portfolio Value (ZAR)"));
    assert.ok(html.includes("Day 1"));
    assert.ok(html.includes("Day 120"));
    assert.ok(html.includes("representative checkpoints sampled from 120"));

    const summary = describeChartSummary(mockChart, null);
    assert.ok(summary.includes("Historical Growth"));
});

test("buildChartDataTableHtml supports scatter {x, y} coordinates", () => {
    const scatterChart = {
        config: { type: "scatter" },
        data: {
            labels: ["STX40", "SYG500"],
            datasets: [{ label: "Risk/Return", data: [{ x: 14.2, y: 11.8 }, { x: 16.5, y: 15.1 }] }]
        }
    };
    const html = buildChartDataTableHtml(scatterChart);
    assert.ok(html.includes("(14.20, 11.80)"));
    assert.ok(html.includes("(16.50, 15.10)"));
});

// 8. Standardized Loading, Empty & Error UI State Builders
test("Standardized UI state helpers produce accessible ARIA markup", () => {
    const loadingHtml = renderLoadingState("Running Backtest", "Crunching 5Y returns");
    assert.ok(loadingHtml.includes('role="status"'));
    assert.ok(loadingHtml.includes("Running Backtest"));

    const emptyHtml = renderEmptyState({ title: "No Holdings", description: "Add an ETF", ctaLabel: "Launch Wizard" });
    assert.ok(emptyHtml.includes("No Holdings"));
    assert.ok(emptyHtml.includes("Launch Wizard"));

    const errHtml = renderErrorBanner({ title: "Feed Timeout", message: "Using cached EOD prices", retryOnclick: "retry()" });
    assert.ok(errHtml.includes('role="alert"'));
    assert.ok(errHtml.includes("Feed Timeout"));
});

// 9. Automatic Financial Metric Tooltip Matching
test("matchMetricKeyFromLabel matches common institutional KPI labels accurately", () => {
    assert.equal(matchMetricKeyFromLabel("PORTFOLIO CAGR (1Y)"), "cagr");
    assert.equal(matchMetricKeyFromLabel("Annualised Volatility"), "volatility");
    assert.equal(matchMetricKeyFromLabel("Sharpe Ratio"), "sharpe");
    assert.equal(matchMetricKeyFromLabel("Sortino Ratio"), "sortino");
    assert.equal(matchMetricKeyFromLabel("MAX DRAWDOWN (1Y)"), "maxDrawdown");
    assert.equal(matchMetricKeyFromLabel("Weighted Avg TER"), "ter");
    assert.equal(matchMetricKeyFromLabel("Portfolio XIRR"), "xirr");
    assert.equal(matchMetricKeyFromLabel("Tracking Error"), "trackingError");
    assert.equal(matchMetricKeyFromLabel("Unrelated Label"), null);
});

// 10. Keyboard Shortcuts Cheatsheet
test("KEYBOARD_SHORTCUTS includes global search, sidebar toggle, theme, beginner mode, and nav chords", () => {
    assert.ok(KEYBOARD_SHORTCUTS.length >= 12);
    assert.ok(KEYBOARD_SHORTCUTS.some(s => s.keys.includes("Ctrl + K")));
    assert.ok(KEYBOARD_SHORTCUTS.some(s => s.keys === "?"));
    assert.ok(KEYBOARD_SHORTCUTS.some(s => s.keys === "["));
    assert.ok(KEYBOARD_SHORTCUTS.some(s => s.keys.includes("g  then  w")));
});

console.log(`Passed: ${passed}/${passed + failed} | Failed: ${failed}`);
if (failed > 0) process.exit(1);
