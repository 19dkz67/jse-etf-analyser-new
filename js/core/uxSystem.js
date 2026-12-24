/**
 * js/core/uxSystem.js
 * JSE ETF Analyzer — Unified UX System, Financial Formatting, Theme-Synced Charts,
 * Accessible Chart Data Tables, Contextual Navigation, Unified Portfolio Switcher,
 * Beginner/Pro Mode, Keyboard Shortcuts, and Performance Computation Cache.
 */

import { state, saveCustomAllocations, setActiveUserPortfolio, saveCompareList } from "./state.js";
import { METRIC_KNOWLEDGE_BASE } from "../modules/explainMetric.js";
import {
    buildUnifiedPortfolioBook,
    queryPortfolioBook,
    togglePinPortfolioKey,
    recordRecentPortfolioKey,
    isPortfolioRenameable,
    isPortfolioDeletable,
    renamePortfolioRecord,
    duplicatePortfolioRecord,
    deletePortfolioRecord,
    ACCOUNT_WRAPPERS
} from "./clientBookEngine.js";

// ─── 1. STANDARDISED FINANCIAL FORMATTING ────────────────────────────────────

export function formatZar(value, decimals = 2) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "—";
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    const formatted = abs.toLocaleString("en-ZA", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
    return `${sign}R${formatted}`;
}

export function formatZarCompact(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "—";
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    if (abs >= 1e9) return `${sign}R${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}R${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}R${(abs / 1e3).toFixed(1)}k`;
    return `${sign}R${abs.toFixed(0)}`;
}

export function formatPercent(value, decimals = 2) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "—";
    return `${n.toFixed(decimals)}%`;
}

export function formatSignedPercent(value, decimals = 2) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "—";
    const sign = n > 0 ? "+" : "";
    return `${sign}${n.toFixed(decimals)}%`;
}

export function formatBps(percentValue) {
    const n = Number(percentValue);
    if (!Number.isFinite(n)) return "—";
    return `${Math.round(n * 100)} bps`;
}

export function formatRatio(value, decimals = 2) {
    const n = Number(value);
    if (!Number.isFinite(n)) return "—";
    return `${n.toFixed(decimals)}x`;
}

// ─── 2. BLOOMBERG-INSPIRED CHART PALETTE & THEME SYNC ────────────────────────

export const CHART_PALETTE = {
    dark: {
        primary: "#d4a84b",
        series: ["#d4a84b", "#2ec282", "#e2bc69", "#9299a6", "#c7cad1", "#e55661", "#8fb8a8", "#b88b31"],
        positive: "#2ec282",
        negative: "#e55661",
        neutral: "#9299a6",
        grid: "rgba(35, 41, 51, 0.85)",
        text: "#9299a6",
        title: "#f3f1ec",
        tooltipBg: "#11141a",
        tooltipBorder: "rgba(212, 168, 75, 0.34)"
    },
    light: {
        primary: "#9a6c14",
        series: ["#9a6c14", "#15803d", "#7d560e", "#585f6d", "#353b47", "#be123c", "#1f7a68", "#b47b19"],
        positive: "#15803d",
        negative: "#be123c",
        neutral: "#585f6d",
        grid: "rgba(218, 213, 202, 0.85)",
        text: "#585f6d",
        title: "#13161c",
        tooltipBg: "#ffffff",
        tooltipBorder: "rgba(154, 108, 20, 0.30)"
    }
};

export function getChartThemeColors(theme = null) {
    const active = theme || (typeof document !== "undefined" ? (document.documentElement.getAttribute("data-theme") || "dark") : "dark");
    return active === "light" ? CHART_PALETTE.light : CHART_PALETTE.dark;
}

export function applyChartTheme(theme = null) {
    if (typeof window === "undefined" || !window.Chart) return;
    const palette = getChartThemeColors(theme);
    const ChartLib = window.Chart;

    try {
        if (ChartLib.defaults) {
            ChartLib.defaults.color = palette.text;
            ChartLib.defaults.borderColor = palette.grid;
            if (ChartLib.defaults.font) {
                ChartLib.defaults.font.family = "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif";
            }
            if (ChartLib.defaults.plugins?.legend?.labels) {
                ChartLib.defaults.plugins.legend.labels.color = palette.text;
            }
            if (ChartLib.defaults.plugins?.tooltip) {
                ChartLib.defaults.plugins.tooltip.backgroundColor = palette.tooltipBg;
                ChartLib.defaults.plugins.tooltip.titleColor = palette.title;
                ChartLib.defaults.plugins.tooltip.bodyColor = palette.text;
                ChartLib.defaults.plugins.tooltip.borderColor = palette.tooltipBorder;
                ChartLib.defaults.plugins.tooltip.borderWidth = 1;
            }
        }

        const instances = ChartLib.instances ? Object.values(ChartLib.instances) : [];
        instances.forEach(chart => {
            if (!chart || typeof chart.update !== "function") return;
            const scales = chart.options?.scales || {};
            Object.values(scales).forEach(scale => {
                if (!scale) return;
                if (scale.ticks) scale.ticks.color = palette.text;
                if (scale.grid) scale.grid.color = palette.grid;
                if (scale.angleLines) scale.angleLines.color = palette.grid;
                if (scale.pointLabels) scale.pointLabels.color = palette.text;
                if (scale.title) scale.title.color = palette.text;
            });
            if (chart.options?.plugins?.legend?.labels) {
                chart.options.plugins.legend.labels.color = palette.text;
            }
            if (chart.options?.plugins?.title) {
                chart.options.plugins.title.color = palette.title;
            }
            if (chart.options?.plugins?.tooltip) {
                chart.options.plugins.tooltip.backgroundColor = palette.tooltipBg;
                chart.options.plugins.tooltip.titleColor = palette.title;
                chart.options.plugins.tooltip.bodyColor = palette.text;
                chart.options.plugins.tooltip.borderColor = palette.tooltipBorder;
            }
            try { chart.update("none"); } catch (_) {}
        });
    } catch (e) {
        console.warn("[uxSystem] applyChartTheme notice:", e);
    }
}

// ─── 3. PERFORMANCE COMPUTATION CACHE & DEBOUNCE ─────────────────────────────

const _compCache = new Map();
const MAX_CACHE_ENTRIES = 80;
let _cacheHits = 0;
let _cacheMisses = 0;

export function memoizeComputation(key, computeFn, ttlMs = 120000) {
    const cacheKey = String(key);
    const now = Date.now();
    const existing = _compCache.get(cacheKey);
    if (existing && (now - existing.ts) < ttlMs) {
        _cacheHits++;
        // Refresh LRU position
        _compCache.delete(cacheKey);
        _compCache.set(cacheKey, existing);
        return existing.value;
    }
    _cacheMisses++;
    const value = computeFn();
    if (_compCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = _compCache.keys().next().value;
        if (oldestKey !== undefined) _compCache.delete(oldestKey);
    }
    _compCache.set(cacheKey, { value, ts: now });
    return value;
}

export function clearComputationCache() {
    _compCache.clear();
    _cacheHits = 0;
    _cacheMisses = 0;
}

export function getComputationCacheStats() {
    return {
        entries: _compCache.size,
        hits: _cacheHits,
        misses: _cacheMisses,
        hitRatePct: (_cacheHits + _cacheMisses) > 0
            ? Math.round((_cacheHits / (_cacheHits + _cacheMisses)) * 1000) / 10
            : 0
    };
}

export function debounce(fn, waitMs = 180) {
    let timer = null;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), waitMs);
    };
}

// ─── 4. BEGINNER VS PRO EXPERIENCE MODE ──────────────────────────────────────

const EXPERIENCE_MODE_KEY = "jse_experience_mode";

export function getExperienceMode() {
    try {
        if (typeof localStorage !== "undefined") {
            const v = localStorage.getItem(EXPERIENCE_MODE_KEY);
            if (v === "beginner" || v === "pro") return v;
        }
    } catch (_) {}
    return "pro";
}

export function setExperienceMode(mode) {
    const clean = mode === "beginner" ? "beginner" : "pro";
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem(EXPERIENCE_MODE_KEY, clean);
        }
    } catch (_) {}

    if (typeof document !== "undefined" && document.body) {
        document.body.classList.toggle("beginner-mode", clean === "beginner");
        document.documentElement.setAttribute("data-experience-mode", clean);
        const btn = document.getElementById("ux-experience-mode-btn");
        if (btn) {
            btn.setAttribute("aria-pressed", clean === "beginner" ? "true" : "false");
            btn.classList.toggle("active-beginner", clean === "beginner");
            btn.innerHTML = clean === "beginner"
                ? `<span class="ux-mode-dot"></span><span>Beginner Mode</span>`
                : `<span class="ux-mode-dot"></span><span>Pro Mode</span>`;
            btn.title = clean === "beginner"
                ? "Beginner Mode active — advanced quant tabs hidden. Click to unlock full Pro tools."
                : "Pro Mode active — all institutional quant tools visible. Click to switch to Beginner Mode.";
        }
    }
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("jse-experience-mode-changed", { detail: { mode: clean } }));
        renderUnifiedContextBar(getCurrentActiveTab());
    }
    return clean;
}

export function toggleExperienceMode() {
    return setExperienceMode(getExperienceMode() === "beginner" ? "pro" : "beginner");
}

// ─── 5. CONTEXTUAL RELATED-MODULE NAVIGATION ─────────────────────────────────

export const CONTEXTUAL_MODULE_LINKS = {
    dashboard: [
        { tab: "wizard", label: "Guided Wizard", icon: "compass", hint: "Build a portfolio step-by-step" },
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Adjust ETF weights" },
        { tab: "tracker", label: "Portfolio Tracker", icon: "wallet", hint: "Record trades & XIRR" },
        { tab: "reports", label: "Monthly Report", icon: "file-bar-chart-2", hint: "Export PDF & Excel" },
        { tab: "data-quality", label: "Data Quality", icon: "database", hint: "Inspect feed freshness" }
    ],
    registry: [
        { tab: "compare", label: "Compare ETFs", icon: "git-compare", hint: "Side-by-side battlecards" },
        { tab: "screener", label: "Screener", icon: "filter", hint: "Filter by TER, yield & score" },
        { tab: "analytics", label: "ETF Analytics", icon: "bar-chart-2", hint: "Deep-dive factsheet" },
        { tab: "portfolios", label: "Add to Builder", icon: "briefcase", hint: "Allocate into portfolio" },
        { tab: "wizard", label: "Guided Wizard", icon: "compass", hint: "Auto-construct portfolio" }
    ],
    explorer: null, // alias to registry
    screener: [
        { tab: "registry", label: "ETF Explorer", icon: "compass", hint: "Browse full registry" },
        { tab: "compare", label: "Compare Top Picks", icon: "git-compare", hint: "Head-to-head comparison" },
        { tab: "scanner", label: "Opportunity Scanner", icon: "radar", hint: "10-factor rankings", advancedOnly: true },
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Build from screened ETFs" }
    ],
    compare: [
        { tab: "analytics", label: "ETF Analytics", icon: "bar-chart-2", hint: "Detailed fund breakdown" },
        { tab: "overlap", label: "Check Overlap", icon: "layers", hint: "Detect duplicated holdings", advancedOnly: true },
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Combine into a portfolio" },
        { tab: "reports", label: "ETF Research PDF", icon: "file-bar-chart-2", hint: "Generate research report" }
    ],
    wizard: [
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Fine-tune saved weights" },
        { tab: "backtester", label: "Backtester", icon: "history", hint: "Extended historical test" },
        { tab: "optimizer", label: "Optimizer", icon: "sliders", hint: "Run MPT / HRP models" },
        { tab: "help", label: "Education Academy", icon: "book-open", hint: "Learn ETF fundamentals" }
    ],
    portfolios: [
        { tab: "optimizer", label: "Optimize Weights", icon: "sliders", hint: "11-model quantitative optimizer" },
        { tab: "backtester", label: "Run Backtest", icon: "history", hint: "Test historical growth" },
        { tab: "xray", label: "Portfolio X-Ray", icon: "scan", hint: "Inspect look-through holdings" },
        { tab: "tracker", label: "Track Trades", icon: "wallet", hint: "Log real transactions" },
        { tab: "reports", label: "Generate Report", icon: "file-bar-chart-2", hint: "Export PDF / Excel report" }
    ],
    optimizer: [
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Edit constituent weights" },
        { tab: "backtester", label: "Backtest Result", icon: "history", hint: "Simulate historical returns" },
        { tab: "frontier", label: "Efficient Frontier", icon: "activity", hint: "Risk-return curve", advancedOnly: true },
        { tab: "xray", label: "Portfolio X-Ray", icon: "scan", hint: "Check underlying exposure" },
        { tab: "reports", label: "Optimisation Report", icon: "file-bar-chart-2", hint: "Export model comparison" }
    ],
    backtester: [
        { tab: "portfolios", label: "Edit Weights", icon: "briefcase", hint: "Modify portfolio basket" },
        { tab: "optimizer", label: "Optimize Portfolio", icon: "sliders", hint: "Improve risk-adjusted return" },
        { tab: "tracker", label: "Live Tracker", icon: "wallet", hint: "Compare against real trades" },
        { tab: "reports", label: "Performance Report", icon: "file-bar-chart-2", hint: "Download PDF summary" }
    ],
    xray: [
        { tab: "overlap", label: "Overlap Matrix", icon: "layers", hint: "Find duplicate companies", advancedOnly: true },
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Rebalance allocations" },
        { tab: "optimizer", label: "Diversify via Optimizer", icon: "sliders", hint: "Max Diversification model" },
        { tab: "reports", label: "Health Report", icon: "file-bar-chart-2", hint: "Export Portfolio Health PDF" }
    ],
    tracker: [
        { tab: "pnl-report", label: "P&L & Holdings Pie", icon: "pie-chart", hint: "Visual breakdown & payout" },
        { tab: "dividends", label: "Dividends & Income", icon: "coins", hint: "Forecast income & tax" },
        { tab: "tfsa", label: "TFSA Audit", icon: "shield-check", hint: "R46k annual SARS cap" },
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Compare vs target weights" },
        { tab: "reports", label: "Performance Report", icon: "file-bar-chart-2", hint: "Export PDF & Excel" }
    ],
    dividends: [
        { tab: "tracker", label: "Portfolio Tracker", icon: "wallet", hint: "Record DRIP & distributions" },
        { tab: "tfsa", label: "TFSA 0% DWT", icon: "shield-check", hint: "Check tax-free advantage" },
        { tab: "reports", label: "Dividend Report", icon: "file-bar-chart-2", hint: "Export income report" },
        { tab: "portfolios", label: "Income Portfolio", icon: "briefcase", hint: "Adjust dividend ETF weights" }
    ],
    reports: [
        { tab: "dashboard", label: "Command Centre", icon: "layout-dashboard", hint: "Executive overview" },
        { tab: "portfolios", label: "Portfolio Builder", icon: "briefcase", hint: "Adjust active portfolio" },
        { tab: "tracker", label: "Portfolio Tracker", icon: "wallet", hint: "Update holdings & trades" },
        { tab: "data-quality", label: "Data Provenance", icon: "database", hint: "Verify report data sources" }
    ],
    "data-quality": [
        { tab: "registry", label: "ETF Explorer", icon: "compass", hint: "View reconciled ETF universe" },
        { tab: "alerts", label: "Alerts & 13 Triggers", icon: "bell-ring", hint: "Automated ETF surveillance & quality gate" },
        { tab: "sens-feed", label: "SENS & Alerts", icon: "bell", hint: "Recent JSE disclosures" },
        { tab: "reports", label: "Investment Reports", icon: "file-bar-chart-2", hint: "Generate audited reports" }
    ],
    alerts: [
        { tab: "sens-feed", label: "SENS Live Wire", icon: "bell", hint: "Inspect underlying JSE SENS notices" },
        { tab: "dividends", label: "Dividends & Income", icon: "coins", hint: "Check upcoming Ex-Div & LDT dates" },
        { tab: "tracker", label: "Portfolio Tracker", icon: "wallet", hint: "Review holdings & unrealized P&L" },
        { tab: "data-quality", label: "Data Quality Gate", icon: "database", hint: "Inspect data exceptions & freshness" }
    ],
    help: [
        { tab: "wizard", label: "Try Guided Wizard", icon: "compass", hint: "Build your first portfolio" },
        { tab: "alerts", label: "Alerts & 13 Triggers", icon: "bell-ring", hint: "Configure ETF triggers & delivery" },
        { tab: "registry", label: "Browse ETFs", icon: "search", hint: "Explore JSE ETFs" },
        { tab: "backtester", label: "Backtester", icon: "history", hint: "Test concepts with real data" },
        { tab: "optimizer", label: "Optimizer", icon: "sliders", hint: "Experiment with MPT & HRP" }
    ]
};

export function getRelatedModulesForTab(tab) {
    const clean = String(tab || "dashboard").toLowerCase();
    const aliasMap = {
        explorer: "registry",
        builder: "portfolios",
        "command-centre": "dashboard",
        command: "dashboard",
        "goal-builder": "wizard",
        reporting: "reports",
        "data-quality-centre": "data-quality",
        triggers: "alerts",
        "pnl-report": "tracker",
        pnl: "tracker",
        tfsa: "tracker",
        "sens-feed": "data-quality",
        sens: "data-quality",
        analytics: "compare",
        overlap: "xray",
        frontier: "optimizer",
        quant: "optimizer",
        scanner: "screener",
        research: "compare"
    };
    const key = CONTEXTUAL_MODULE_LINKS[clean] ? clean : (aliasMap[clean] || "dashboard");
    return CONTEXTUAL_MODULE_LINKS[key] || CONTEXTUAL_MODULE_LINKS.dashboard;
}

// ─── 6. UNIFIED ACTIVE PORTFOLIO CONTEXT SYNC ────────────────────────────────

export function getUnifiedPortfolioOptions() {
    const built = buildUnifiedPortfolioBook();
    const options = built.records.map(r => ({
        key: r.key,
        id: r.id,
        group: r.clientName,
        clientId: r.clientId,
        clientName: r.clientName,
        clientRef: r.clientRef,
        wrapper: r.wrapper,
        wrapperMeta: r.wrapperMeta,
        name: r.name,
        allocations: r.allocations,
        tickerCount: r.tickerCount,
        aumZar: r.aumZar,
        pinned: r.pinned
    }));

    // Fallback core benchmark if catalog hasn't finished hydrating yet
    if (options.length === 0) {
        options.push({
            key: "preset:core-sa-global",
            id: "core-sa-global",
            group: "My Household (Personal)",
            clientId: "client_self_household",
            clientName: "My Household (Personal)",
            clientRef: "SELF-001",
            wrapper: "standard",
            wrapperMeta: ACCOUNT_WRAPPERS.standard,
            name: "4-ETF Core Benchmark (STX40/SYG500/STXGVI/GLD)",
            allocations: { STX40: 40, SYG500: 35, STXGVI: 15, GLD: 10 },
            tickerCount: 4,
            aumZar: 0,
            pinned: false
        });
    }

    return options;
}

export function getActiveUnifiedPortfolioKey() {
    const options = getUnifiedPortfolioOptions();
    if (state._selectedUnifiedPortfolioKey && options.some(o => o.key === state._selectedUnifiedPortfolioKey)) {
        return state._selectedUnifiedPortfolioKey;
    }
    if (state.activeUserPortfolio) {
        const pid = String(state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id || "");
        const match = options.find(o => o.key === `user:${pid}` || o.key === `clientbook:${pid}`);
        if (match) return match.key;
    }
    return options[0]?.key || "preset:core-sa-global";
}

export function syncUnifiedPortfolioSelection(portfolioKey, activeTab = null) {
    const options = getUnifiedPortfolioOptions();
    const chosen = options.find(o => o.key === portfolioKey);
    if (!chosen) return null;

    state._selectedUnifiedPortfolioKey = chosen.key;
    state.activePortfolioId = chosen.id;
    recordRecentPortfolioKey(chosen.key);

    if (chosen.key.startsWith("user:")) {
        setActiveUserPortfolio(chosen.id);
    } else if (chosen.allocations && Object.keys(chosen.allocations).length > 0) {
        state.guestPortfolioName = chosen.name;
        state.activeUserPortfolio = {
            id: chosen.id,
            portfolio_id: chosen.id,
            clientId: chosen.clientId,
            clientName: chosen.clientName,
            clientRef: chosen.clientRef,
            wrapper: chosen.wrapper,
            is_tfsa: chosen.wrapper === "tfsa",
            account_type: chosen.wrapper === "tfsa" ? "TFSA" : "STANDARD",
            name: chosen.name,
            portfolio_name: chosen.name,
            aumZar: Number(chosen.aumZar || 0),
            initial_capital: Number(chosen.aumZar || 0),
            allocations: { ...chosen.allocations }
        };
        saveCustomAllocations({ ...chosen.allocations });
    }

    // Keep Compare ETFs synced with the selected portfolio's holdings (top 10 by weight)
    const portfolioCompareTickers = Object.entries(chosen.allocations || {})
        .filter(([t, w]) => t && Number(w) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .map(([t]) => String(t).trim().toUpperCase())
        .slice(0, 10);
    if (portfolioCompareTickers.length > 0) {
        saveCompareList(portfolioCompareTickers);
        if (typeof window !== "undefined") {
            if (typeof window.updateComparisonChips === "function") window.updateComparisonChips();
            if (typeof window.updateFloatingCompareDock === "function") window.updateFloatingCompareDock();
        }
    }

    // Refresh whichever portfolio-aware module is currently open
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("jse-portfolio-context-changed", {
            detail: {
                key: chosen.key,
                id: chosen.id,
                clientId: chosen.clientId,
                clientName: chosen.clientName,
                clientRef: chosen.clientRef,
                wrapper: chosen.wrapper,
                name: chosen.name,
                aumZar: Number(chosen.aumZar || 0),
                allocations: chosen.allocations
            }
        }));

        const currentTab = activeTab || getCurrentActiveTab();
        try {
            if (typeof window.updatePortfolioSwitcherUI === "function") {
                window.updatePortfolioSwitcherUI();
            }
            if ((currentTab === "dashboard" || currentTab === "command-centre") && typeof window.renderCommandCentreView === "function") {
                window.renderCommandCentreView();
            } else if ((currentTab === "portfolios" || currentTab === "builder")) {
                if (typeof window.renderCustomBuilder === "function") window.renderCustomBuilder();
                if (typeof window.renderClientBookDirectory === "function") window.renderClientBookDirectory("client-book-directory-root");
            } else if (currentTab === "tracker" || currentTab === "tfsa") {
                if (typeof window.setTrackerActivePortfolio === "function") {
                    window.setTrackerActivePortfolio(chosen.id, { syncGlobal: false });
                } else if (typeof window.renderPortfolioTrackerView === "function") {
                    window.renderPortfolioTrackerView();
                }
                if (currentTab === "tfsa" && typeof window.renderMultiClientTfsaDashboard === "function") {
                    window.renderMultiClientTfsaDashboard("multi-client-tfsa-root");
                }
            } else if ((currentTab === "pnl-report" || currentTab === "pnl") && typeof window.setPortfolioPnlSelection === "function") {
                window.setPortfolioPnlSelection(chosen.id, false);
            } else if (currentTab === "dividends" && typeof window.refreshDividendIntelligence === "function") {
                window.refreshDividendIntelligence();
            } else if (currentTab === "backtester" && typeof window.renderBacktesterView === "function") {
                window.renderBacktesterView();
            } else if (currentTab === "optimizer" && typeof window.renderOptimizerView === "function") {
                window.renderOptimizerView();
            } else if (currentTab === "compare" && typeof window.renderCompareView === "function") {
                window.renderCompareView();
            } else if (currentTab === "xray" && typeof window.renderXrayView === "function") {
                window.renderXrayView();
            } else if (currentTab === "reports" && typeof window.renderInvestmentReportingWorkspace === "function") {
                window.renderInvestmentReportingWorkspace("reports-workspace-container");
            }
        } catch (e) {
            console.warn("[uxSystem] Portfolio sync refresh notice:", e);
        }
    }

    renderUnifiedContextBar(activeTab || getCurrentActiveTab());
    return chosen;
}

export function commitPortfolioRename(portfolioIdOrKey, newName) {
    const res = renamePortfolioRecord(portfolioIdOrKey, newName);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("jse-portfolio-renamed", { detail: res }));
        try {
            if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();
            if (typeof window.renderPortfolioTrackerView === "function") {
                const trPanel = document.getElementById("tracker-panel");
                if (trPanel && !trPanel.classList.contains("hide")) {
                    window.renderPortfolioTrackerView();
                }
            }
            if (typeof window.renderClientBookDirectory === "function") {
                window.renderClientBookDirectory("client-book-directory-root");
            }
            if (typeof window.renderMultiClientTfsaDashboard === "function") {
                window.renderMultiClientTfsaDashboard("multi-client-tfsa-root");
            }
            if (typeof window.renderCommandCentreView === "function") {
                const cmdPanel = document.getElementById("command-centre-panel");
                if (cmdPanel && !cmdPanel.classList.contains("hide")) {
                    window.renderCommandCentreView();
                }
            }
            if (typeof window.showTrackerToast === "function") {
                window.showTrackerToast(`✎ Renamed portfolio to "${res.name}"`, "success");
            }
        } catch (e) {
            console.warn("[uxSystem] Post-rename refresh notice:", e);
        }
    }
    renderUnifiedContextBar(getCurrentActiveTab());
    return res;
}

export function commitPortfolioDuplicate(portfolioIdOrKey, customName = null) {
    const res = duplicatePortfolioRecord(portfolioIdOrKey, customName);
    syncUnifiedPortfolioSelection(res.key);
    if (typeof window !== "undefined") {
        try {
            if (typeof window.renderClientBookDirectory === "function") {
                window.renderClientBookDirectory("client-book-directory-root");
            }
            if (typeof window.renderMultiClientTfsaDashboard === "function") {
                window.renderMultiClientTfsaDashboard("multi-client-tfsa-root");
            }
            const toastFn = window.showToastNotification || window.showTrackerToast;
            if (typeof toastFn === "function") {
                toastFn(`⧉ Cloned portfolio as "${res.record.name}" and activated it.`, "success");
            }
        } catch (e) {
            console.warn("[uxSystem] Post-duplicate refresh notice:", e);
        }
    }
    return res;
}

export function commitPortfolioDelete(portfolioIdOrKey) {
    const res = deletePortfolioRecord(portfolioIdOrKey);
    const nextOptions = getUnifiedPortfolioOptions();
    if (nextOptions.length > 0) {
        const nextActiveKey = getActiveUnifiedPortfolioKey();
        syncUnifiedPortfolioSelection(nextActiveKey);
    } else {
        renderUnifiedContextBar(getCurrentActiveTab());
    }
    if (typeof window !== "undefined") {
        try {
            if (typeof window.renderClientBookDirectory === "function") {
                window.renderClientBookDirectory("client-book-directory-root");
            }
            if (typeof window.renderMultiClientTfsaDashboard === "function") {
                window.renderMultiClientTfsaDashboard("multi-client-tfsa-root");
            }
            const toastFn = window.showToastNotification || window.showTrackerToast;
            if (typeof toastFn === "function") {
                toastFn(`Deleted portfolio "${res.name}".`, "info");
            }
        } catch (e) {
            console.warn("[uxSystem] Post-delete refresh notice:", e);
        }
    }
    return res;
}

if (typeof window !== "undefined") {
    window.commitPortfolioRename = commitPortfolioRename;
    window.commitPortfolioDuplicate = commitPortfolioDuplicate;
    window.commitPortfolioDelete = commitPortfolioDelete;
}

export function getCurrentActiveTab() {
    if (typeof document === "undefined") return "dashboard";
    const activeLink = document.querySelector("#app-main-nav .nav-tab.active");
    return activeLink?.dataset?.tab || "dashboard";
}

// ─── SEARCHABLE CLIENT & PORTFOLIO MANAGER MODAL (2-PANE MASTER-DETAIL) ──────

const ALLOC_BAR_COLORS = ["#d4a84b", "#2ec282", "#38bdf8", "#a78bfa", "#f59e0b", "#ec4899", "#14b8a6", "#94a3b8"];

function _getSortedAllocEntries(allocations) {
    const entries = Object.entries(allocations || {})
        .map(([ticker, w]) => [String(ticker || "").toUpperCase(), Number(w) || 0])
        .filter(([t, w]) => t && w > 0)
        .sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((s, [, w]) => s + w, 0) || 1;
    return entries.map(([t, w]) => ({ ticker: t, weightPct: (w / total) * 100 }));
}

let _switcherFilterState = { search: "", wrapper: "all", pinnedOnly: false, recentOnly: false, inspectedKey: null, confirmDeleteKey: null };

export function openPortfolioSwitcherModal(initialWrapper = "all") {
    if (typeof document === "undefined") return;
    _switcherFilterState = {
        search: "",
        wrapper: initialWrapper || "all",
        pinnedOnly: false,
        recentOnly: false,
        inspectedKey: getActiveUnifiedPortfolioKey(),
        confirmDeleteKey: null
    };

    let overlay = document.getElementById("ux-portfolio-switcher-overlay");
    if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "ux-portfolio-switcher-overlay";
        overlay.className = "ux-shortcuts-overlay";
        overlay.innerHTML = `
            <div class="ux-switcher-modal ux-switcher-modal--manager" role="dialog" aria-modal="true" aria-label="Portfolio Manager and Switcher">
                <div class="ux-switcher-active-banner" id="ux-switcher-active-banner"></div>
                <div class="ux-switcher-head">
                    <div class="ux-switcher-search-wrap">
                        <i data-lucide="search" style="width:15px;height:15px;color:var(--accent);flex-shrink:0;"></i>
                        <input type="text" id="ux-switcher-search-input" class="ux-switcher-input" placeholder="Search portfolios, clients, #CL ref, TFSA, or ETF ticker (e.g. SYG500)..." autocomplete="off" spellcheck="false" />
                        <button type="button" class="ux-shortcuts-close" id="ux-switcher-close-btn" aria-label="Close portfolio manager">&times;</button>
                    </div>
                    <div class="ux-switcher-filters" id="ux-switcher-filter-pills">
                        <button type="button" class="ux-sw-chip active" data-filter="all">All Portfolios</button>
                        <button type="button" class="ux-sw-chip" data-filter="pinned">Pinned ★</button>
                        <button type="button" class="ux-sw-chip" data-filter="recent">Recent</button>
                        <button type="button" class="ux-sw-chip" data-filter="tfsa">TFSA</button>
                        <button type="button" class="ux-sw-chip" data-filter="standard">Discretionary</button>
                        <button type="button" class="ux-sw-chip" data-filter="ra_reg28">RA / Reg 28</button>
                        <button type="button" class="ux-sw-chip" data-filter="model">Master Models</button>
                    </div>
                </div>
                <div class="ux-switcher-split">
                    <div class="ux-switcher-results" id="ux-switcher-results"></div>
                    <aside class="ux-switcher-inspector" id="ux-switcher-inspector" aria-label="Portfolio Preview and Management"></aside>
                </div>
                <div class="ux-switcher-footer">
                    <span id="ux-switcher-count-meta" style="font-size:11px;color:var(--text-muted);"></span>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                        <button type="button" class="pcs-qs-capture-btn" id="ux-switcher-open-capture">⚡ + New Portfolio / TFSA</button>
                        <button type="button" class="ux-related-pill" id="ux-switcher-goto-book">Client Book Grid &rarr;</button>
                        <button type="button" class="ux-related-pill" id="ux-switcher-goto-tfsa">Multi-Client TFSA Audit &rarr;</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) closePortfolioSwitcherModal();
        });
        document.getElementById("ux-switcher-close-btn")?.addEventListener("click", closePortfolioSwitcherModal);
        document.getElementById("ux-switcher-search-input")?.addEventListener("input", (e) => {
            _switcherFilterState.search = e.target.value;
            _switcherFilterState.kbdIndex = 0;
            paintPortfolioSwitcherResults();
        });
        document.getElementById("ux-switcher-search-input")?.addEventListener("keydown", (e) => {
            const rows = Array.from(document.querySelectorAll("#ux-switcher-results .ux-sw-row"));
            if (rows.length === 0) return;
            if (e.key === "ArrowDown") {
                e.preventDefault();
                _switcherFilterState.kbdIndex = ((_switcherFilterState.kbdIndex ?? -1) + 1) % rows.length;
                rows.forEach((r, i) => r.classList.toggle("kbd-focus", i === _switcherFilterState.kbdIndex));
                const focused = rows[_switcherFilterState.kbdIndex];
                focused?.scrollIntoView({ block: "nearest" });
                if (focused?.dataset?.selectKey) {
                    _switcherFilterState.inspectedKey = focused.dataset.selectKey;
                    _switcherFilterState.confirmDeleteKey = null;
                    paintSwitcherInspector();
                }
            } else if (e.key === "ArrowUp") {
                e.preventDefault();
                _switcherFilterState.kbdIndex = ((_switcherFilterState.kbdIndex ?? 0) - 1 + rows.length) % rows.length;
                rows.forEach((r, i) => r.classList.toggle("kbd-focus", i === _switcherFilterState.kbdIndex));
                const focused = rows[_switcherFilterState.kbdIndex];
                focused?.scrollIntoView({ block: "nearest" });
                if (focused?.dataset?.selectKey) {
                    _switcherFilterState.inspectedKey = focused.dataset.selectKey;
                    _switcherFilterState.confirmDeleteKey = null;
                    paintSwitcherInspector();
                }
            } else if (e.key === "Enter") {
                e.preventDefault();
                const target = rows[_switcherFilterState.kbdIndex ?? 0] || rows[0];
                if (target && target.dataset.selectKey) {
                    syncUnifiedPortfolioSelection(target.dataset.selectKey);
                    closePortfolioSwitcherModal();
                } else if (target && target.dataset.captureClientId) {
                    const cid = target.dataset.captureClientId;
                    closePortfolioSwitcherModal();
                    if (typeof window.openPortfolioCaptureStudio === "function") {
                        window.openPortfolioCaptureStudio({ defaultClientId: cid, defaultWrapper: "standard" });
                    }
                }
            }
        });
        document.getElementById("ux-switcher-open-capture")?.addEventListener("click", () => {
            closePortfolioSwitcherModal();
            if (typeof window.openPortfolioCaptureStudio === "function") {
                window.openPortfolioCaptureStudio({ defaultWrapper: _switcherFilterState.wrapper === "tfsa" ? "tfsa" : "standard" });
            }
        });
        document.getElementById("ux-switcher-filter-pills")?.addEventListener("click", (e) => {
            const chip = e.target.closest(".ux-sw-chip");
            if (!chip) return;
            const f = chip.dataset.filter;
            _switcherFilterState.pinnedOnly = f === "pinned";
            _switcherFilterState.recentOnly = f === "recent";
            _switcherFilterState.wrapper = ["tfsa", "standard", "ra_reg28", "model"].includes(f) ? f : "all";
            overlay.querySelectorAll(".ux-sw-chip").forEach(c => c.classList.toggle("active", c === chip));
            paintPortfolioSwitcherResults();
        });
        document.getElementById("ux-switcher-goto-book")?.addEventListener("click", () => {
            closePortfolioSwitcherModal();
            navigateTab("portfolios");
        });
        document.getElementById("ux-switcher-goto-tfsa")?.addEventListener("click", () => {
            closePortfolioSwitcherModal();
            navigateTab("tfsa");
        });
    }

    const inputEl = document.getElementById("ux-switcher-search-input");
    if (inputEl) inputEl.value = "";
    overlay.querySelectorAll(".ux-sw-chip").forEach(c => {
        c.classList.toggle("active", c.dataset.filter === (initialWrapper || "all"));
    });
    overlay.classList.remove("hide");
    overlay.style.display = "flex";
    paintPortfolioSwitcherResults();
    if (inputEl) setTimeout(() => inputEl.focus(), 30);
    if (window.lucide?.createIcons) try { window.lucide.createIcons(); } catch (_) {}
}

export function closePortfolioSwitcherModal() {
    if (typeof document === "undefined") return;
    const overlay = document.getElementById("ux-portfolio-switcher-overlay");
    if (overlay) {
        overlay.classList.add("hide");
        overlay.style.display = "none";
    }
}

function paintSwitcherInspector(allItemsCache = null) {
    const inspectorEl = document.getElementById("ux-switcher-inspector");
    if (!inspectorEl) return;

    const activeKey = getActiveUnifiedPortfolioKey();
    const allItems = allItemsCache || queryPortfolioBook({ page: 1, pageSize: 100 }).items;
    const item = allItems.find(o => o.key === _switcherFilterState.inspectedKey)
        || allItems.find(o => o.key === activeKey)
        || allItems[0];

    if (!item) {
        inspectorEl.innerHTML = `
            <div class="ux-sw-insp-empty">
                <div style="font-size:12px;font-weight:700;color:var(--text-secondary);">Select a portfolio to inspect</div>
                <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">Hover or click any portfolio on the left to inspect its ETF holdings, AUM, and management actions.</div>
            </div>
        `;
        return;
    }

    const isSelected = item.key === activeKey;
    const badgeColor = item.wrapperMeta?.badgeColor || "#d4a84b";
    const allocEntries = _getSortedAllocEntries(item.allocations);
    const canRename = isPortfolioRenameable(item.key);
    const canDelete = isPortfolioDeletable(item.key);
    const confirmingDelete = _switcherFilterState.confirmDeleteKey === item.key;

    let tfsaBannerHtml = "";
    if (item.wrapper === "tfsa") {
        const cls = item.clientTfsaStatus === "breach" ? "breach" : (item.clientTfsaStatus === "near_cap" ? "near" : "ok");
        const label = item.clientTfsaStatus === "breach"
            ? "SARS Cap Breach — review before contributing"
            : `FY TFSA Allowance Left: ${formatZarCompact(item.clientTfsaFyRemainingZar ?? 46000)}`;
        tfsaBannerHtml = `<div class="ux-sw-tfsa-pill ${cls}" style="display:inline-flex;margin-top:6px;">${escapeHtml(label)}</div>`;
    }

    inspectorEl.innerHTML = `
        <div class="ux-sw-insp-card ${isSelected ? "is-active" : ""}">
            <div class="ux-sw-insp-eyebrow">
                ${isSelected
                    ? `<span class="ux-sw-active-tag ux-sw-active-tag--lg">● CURRENTLY ACTIVE</span>`
                    : `<span class="ux-sw-preview-tag">PORTFOLIO PREVIEW</span>`}
                <span class="ux-wrapper-badge" style="border-color:${badgeColor};color:${badgeColor};">${escapeHtml(item.wrapperMeta?.label || item.wrapper)}</span>
            </div>

            <div class="ux-sw-insp-title" id="ux-sw-insp-title-slot">${escapeHtml(item.name)}</div>
            <div class="ux-sw-insp-owner">${escapeHtml(item.clientName)} <span style="opacity:0.75;">(${escapeHtml(item.clientRef || "SELF")})</span></div>
            ${tfsaBannerHtml}

            <div class="ux-sw-insp-kpis">
                <div class="ux-sw-insp-kpi">
                    <span>Holdings</span>
                    <strong>${item.tickerCount} ETFs</strong>
                </div>
                <div class="ux-sw-insp-kpi">
                    <span>Tracked AUM</span>
                    <strong>${item.aumZar > 0 ? formatZarCompact(item.aumZar) : "Model"}</strong>
                </div>
                <div class="ux-sw-insp-kpi">
                    <span>Drift</span>
                    <strong style="color:${(item.driftPct || 0) >= 4 ? "#e55661" : "var(--text-primary)"};">${(item.driftPct || 0).toFixed(1)}%</strong>
                </div>
            </div>

            <div class="ux-sw-insp-section-label">Target ETF Allocation (${allocEntries.length})</div>
            ${allocEntries.length > 0 ? `
                <div class="ux-sw-alloc-bar" aria-hidden="true">
                    ${allocEntries.map((e, i) => `<span style="width:${Math.max(3, e.weightPct)}%;background:${ALLOC_BAR_COLORS[i % ALLOC_BAR_COLORS.length]};" title="${escapeHtml(e.ticker)} ${e.weightPct.toFixed(1)}%"></span>`).join("")}
                </div>
                <div class="ux-sw-alloc-list">
                    ${allocEntries.slice(0, 7).map((e, i) => `
                        <div class="ux-sw-alloc-row">
                            <span class="ux-sw-alloc-dot" style="background:${ALLOC_BAR_COLORS[i % ALLOC_BAR_COLORS.length]};"></span>
                            <span class="ux-sw-alloc-ticker">${escapeHtml(e.ticker)}</span>
                            <span class="ux-sw-alloc-pct">${e.weightPct.toFixed(1)}%</span>
                        </div>
                    `).join("")}
                    ${allocEntries.length > 7 ? `<div style="font-size:10.5px;color:var(--text-muted);padding-top:2px;">+${allocEntries.length - 7} more ETFs</div>` : ""}
                </div>
            ` : `<div style="font-size:11px;color:var(--text-muted);margin:6px 0 10px;">No ETF weights saved yet.</div>`}

            <div class="ux-sw-insp-actions">
                ${isSelected ? `
                    <button type="button" class="ux-sw-insp-primary is-active" disabled>
                        ✓ Active in Workspace
                    </button>
                ` : `
                    <button type="button" class="ux-sw-insp-primary" id="ux-sw-insp-activate">
                        ✓ Switch to This Portfolio
                    </button>
                `}
                <div class="ux-sw-insp-action-grid">
                    <button type="button" class="ux-sw-insp-btn" id="ux-sw-insp-edit" title="Open in Portfolio Builder to edit ETF holdings & weights">
                        ✎ Edit ETFs
                    </button>
                    <button type="button" class="ux-sw-insp-btn" id="ux-sw-insp-clone" title="Create an editable duplicate of this portfolio">
                        ⧉ Clone
                    </button>
                    <button type="button" class="ux-sw-insp-btn ${item.pinned ? "is-pinned" : ""}" id="ux-sw-insp-pin" title="${item.pinned ? "Remove from Quick-Switch Bar" : "Pin to 1-click Quick-Switch Bar"}">
                        ${item.pinned ? "★ Pinned" : "☆ Pin"}
                    </button>
                    ${canRename ? `
                        <button type="button" class="ux-sw-insp-btn" id="ux-sw-insp-rename" title="Rename portfolio">
                            Rename
                        </button>
                    ` : ""}
                </div>
                ${canDelete ? `
                    <div class="ux-sw-insp-danger-row">
                        ${confirmingDelete ? `
                            <span style="font-size:11px;color:#e55661;font-weight:700;">Delete permanently?</span>
                            <div style="display:flex;gap:6px;">
                                <button type="button" class="ux-sw-insp-danger-confirm" id="ux-sw-insp-delete-confirm">Yes, Delete</button>
                                <button type="button" class="ux-sw-insp-btn" id="ux-sw-insp-delete-cancel">Cancel</button>
                            </div>
                        ` : `
                            <button type="button" class="ux-sw-insp-danger-btn" id="ux-sw-insp-delete">
                                Delete Portfolio
                            </button>
                        `}
                    </div>
                ` : `
                    <div style="font-size:10px;color:var(--text-muted);margin-top:4px;">
                        Read-only Master Model — click <strong>Clone</strong> above to create your own editable copy.
                    </div>
                `}
            </div>
        </div>
    `;

    inspectorEl.querySelector("#ux-sw-insp-activate")?.addEventListener("click", () => {
        syncUnifiedPortfolioSelection(item.key);
        closePortfolioSwitcherModal();
    });
    inspectorEl.querySelector("#ux-sw-insp-edit")?.addEventListener("click", () => {
        syncUnifiedPortfolioSelection(item.key, "portfolios");
        closePortfolioSwitcherModal();
        navigateTab("portfolios");
    });
    inspectorEl.querySelector("#ux-sw-insp-clone")?.addEventListener("click", () => {
        try {
            const res = commitPortfolioDuplicate(item.key);
            _switcherFilterState.inspectedKey = res.key;
            paintPortfolioSwitcherResults();
        } catch (err) {
            alert(err.message || "Could not clone portfolio.");
        }
    });
    inspectorEl.querySelector("#ux-sw-insp-pin")?.addEventListener("click", () => {
        togglePinPortfolioKey(item.key);
        renderUnifiedContextBar(getCurrentActiveTab());
        paintPortfolioSwitcherResults();
    });
    inspectorEl.querySelector("#ux-sw-insp-rename")?.addEventListener("click", () => {
        const titleSlot = inspectorEl.querySelector("#ux-sw-insp-title-slot");
        if (!titleSlot || titleSlot.querySelector("input")) return;
        titleSlot.innerHTML = `
            <form class="ux-inline-rename-form" style="width:100%;">
                <input type="text" class="ux-inline-rename-input" style="flex:1;" value="${escapeHtml(item.name)}" maxlength="80" aria-label="New portfolio name" />
                <button type="submit" class="ux-inline-rename-save">Save</button>
                <button type="button" class="ux-inline-rename-cancel">✕</button>
            </form>
        `;
        const form = titleSlot.querySelector("form");
        const inp = titleSlot.querySelector("input");
        inp?.focus();
        inp?.select();
        titleSlot.querySelector(".ux-inline-rename-cancel")?.addEventListener("click", () => paintSwitcherInspector());
        inp?.addEventListener("keydown", (ev) => {
            if (ev.key === "Escape") { ev.preventDefault(); paintSwitcherInspector(); }
        });
        form?.addEventListener("submit", (ev) => {
            ev.preventDefault();
            const nextName = (inp?.value || "").trim();
            if (!nextName) return;
            try {
                commitPortfolioRename(item.key, nextName);
                paintPortfolioSwitcherResults();
            } catch (err) {
                alert(err.message || "Could not rename portfolio.");
            }
        });
    });
    inspectorEl.querySelector("#ux-sw-insp-delete")?.addEventListener("click", () => {
        _switcherFilterState.confirmDeleteKey = item.key;
        paintSwitcherInspector();
    });
    inspectorEl.querySelector("#ux-sw-insp-delete-cancel")?.addEventListener("click", () => {
        _switcherFilterState.confirmDeleteKey = null;
        paintSwitcherInspector();
    });
    inspectorEl.querySelector("#ux-sw-insp-delete-confirm")?.addEventListener("click", () => {
        try {
            commitPortfolioDelete(item.key);
            _switcherFilterState.confirmDeleteKey = null;
            _switcherFilterState.inspectedKey = getActiveUnifiedPortfolioKey();
            paintPortfolioSwitcherResults();
        } catch (err) {
            alert(err.message || "Could not delete portfolio.");
        }
    });
}

function paintPortfolioSwitcherResults() {
    const resultsEl = document.getElementById("ux-switcher-results");
    const countEl = document.getElementById("ux-switcher-count-meta");
    const activeBannerEl = document.getElementById("ux-switcher-active-banner");
    if (!resultsEl) return;

    const activeKey = getActiveUnifiedPortfolioKey();
    const allBook = queryPortfolioBook({ page: 1, pageSize: 100 });
    const activeItem = allBook.items.find(o => o.key === activeKey) || allBook.items[0];

    // Paint top Currently Active Banner inside modal so user always sees what's currently selected
    if (activeBannerEl && activeItem) {
        const bColor = activeItem.wrapperMeta?.badgeColor || "#d4a84b";
        const topChips = _getSortedAllocEntries(activeItem.allocations).slice(0, 4)
            .map(e => `<span class="ux-sw-mini-etf">${escapeHtml(e.ticker)} ${Math.round(e.weightPct)}%</span>`).join("");
        activeBannerEl.innerHTML = `
            <div class="ux-sw-active-banner-left">
                <span class="ux-live-pulse-dot"></span>
                <span class="ux-sw-active-banner-kicker">ACTIVE WORKSPACE PORTFOLIO</span>
                <span class="ux-wrapper-badge" style="border-color:${bColor};color:${bColor};">${escapeHtml(activeItem.wrapperMeta?.short || "STD")}</span>
                <strong class="ux-sw-active-banner-name">${escapeHtml(activeItem.name)}</strong>
                <span class="ux-sw-active-banner-owner">${escapeHtml(activeItem.clientName)} (${escapeHtml(activeItem.clientRef || "SELF")})</span>
            </div>
            <div class="ux-sw-active-banner-right">
                ${topChips}
                ${activeItem.aumZar > 0 ? `<span class="ux-sw-active-banner-aum">${formatZarCompact(activeItem.aumZar)}</span>` : ""}
            </div>
        `;
    }

    // Update filter chip counts dynamically
    const filterPills = document.getElementById("ux-switcher-filter-pills");
    if (filterPills) {
        const counts = {
            all: allBook.items.length,
            pinned: allBook.items.filter(i => i.pinned).length,
            recent: allBook.items.filter(i => i.recentRank >= 0).length,
            tfsa: allBook.items.filter(i => i.wrapper === "tfsa").length,
            standard: allBook.items.filter(i => i.wrapper === "standard").length,
            ra_reg28: allBook.items.filter(i => i.wrapper === "ra_reg28").length,
            model: allBook.items.filter(i => i.wrapper === "model").length
        };
        const labels = {
            all: "All Portfolios",
            pinned: "Pinned ★",
            recent: "Recent",
            tfsa: "TFSA",
            standard: "Discretionary",
            ra_reg28: "RA / Reg 28",
            model: "Master Models"
        };
        filterPills.querySelectorAll(".ux-sw-chip").forEach(btn => {
            const f = btn.dataset.filter;
            if (labels[f]) {
                btn.innerHTML = `${labels[f]} <span class="ux-sw-chip-cnt">${counts[f] ?? 0}</span>`;
            }
        });
    }

    const res = queryPortfolioBook({
        search: _switcherFilterState.search,
        wrapper: _switcherFilterState.wrapper,
        pinnedOnly: _switcherFilterState.pinnedOnly,
        recentOnly: _switcherFilterState.recentOnly,
        page: 1,
        pageSize: 60
    });

    const unassignedClients = Array.isArray(res.unassignedClients) ? res.unassignedClients : [];

    if (countEl) {
        const emptyNote = res.summary.clientsWithoutPortfolios > 0
            ? ` · ${res.summary.clientsWithoutPortfolios} awaiting portfolio`
            : "";
        countEl.textContent = `Showing ${res.items.length} of ${res.totalCount} portfolios across ${res.summary.totalClients} clients (${res.summary.totalTfsaPortfolios} TFSA accounts${emptyNote})`;
    }

    if (res.items.length === 0 && unassignedClients.length === 0) {
        resultsEl.innerHTML = renderEmptyState({
            title: "No matching clients or portfolios",
            description: "Try searching a different client name, #CL reference, ETF ticker, or clear the wrapper filter."
        });
        paintSwitcherInspector(allBook.items);
        return;
    }

    // Group visible results by Client / Household, keeping real clients ahead of Master Models
    const byClient = new Map();
    const modelGroups = new Map();
    res.items.forEach(item => {
        const grpKey = `${item.clientName} (${item.clientRef})`;
        const targetMap = item.source === "model" ? modelGroups : byClient;
        if (!targetMap.has(grpKey)) targetMap.set(grpKey, { items: [], emptyClient: null });
        targetMap.get(grpKey).items.push(item);
    });

    unassignedClients.forEach(c => {
        const grpKey = `${c.name} (${c.refCode})`;
        if (!byClient.has(grpKey)) {
            byClient.set(grpKey, { items: [], emptyClient: c });
        }
    });

    const orderedGroups = [...byClient.entries(), ...modelGroups.entries()];

    resultsEl.innerHTML = orderedGroups.map(([clientHeading, groupData]) => `
        <div class="ux-sw-group">
            <div class="ux-sw-group-title">${escapeHtml(clientHeading)}</div>
            ${groupData.items.length > 0 ? groupData.items.map(item => {
                const isSelected = item.key === activeKey;
                const isInspected = item.key === _switcherFilterState.inspectedKey;
                const badgeColor = item.wrapperMeta?.badgeColor || "#38bdf8";
                const topHoldings = _getSortedAllocEntries(item.allocations).slice(0, 3)
                    .map(e => `${e.ticker} ${Math.round(e.weightPct)}%`).join(" · ");
                let tfsaPill = "";
                if (item.wrapper === "tfsa") {
                    if (item.clientTfsaStatus === "breach") {
                        tfsaPill = `<span class="ux-sw-tfsa-pill breach">SARS Breach</span>`;
                    } else if (item.clientTfsaStatus === "near_cap") {
                        tfsaPill = `<span class="ux-sw-tfsa-pill near">FY Left: ${formatZarCompact(item.clientTfsaFyRemainingZar)}</span>`;
                    } else {
                        tfsaPill = `<span class="ux-sw-tfsa-pill ok">FY Left: ${formatZarCompact(item.clientTfsaFyRemainingZar)}</span>`;
                    }
                }
                const canRename = isPortfolioRenameable(item.key);
                return `
                    <div class="ux-sw-row ${isSelected ? "selected" : ""} ${isInspected && !isSelected ? "inspected" : ""}" data-select-key="${escapeHtml(item.key)}">
                        <div class="ux-sw-row-main">
                            <span class="ux-sw-radio ${isSelected ? "is-checked" : ""}" aria-hidden="true">${isSelected ? "✓" : ""}</span>
                            <span class="ux-wrapper-badge" style="border-color:${badgeColor};color:${badgeColor};">${escapeHtml(item.wrapperMeta?.short || "STD")}</span>
                            <div class="ux-sw-row-info">
                                <div class="ux-sw-row-name" data-sw-name-slot="${escapeHtml(item.key)}">${escapeHtml(item.name)}${isSelected ? ' <span class="ux-sw-active-tag">● ACTIVE</span>' : ""}</div>
                                <div class="ux-sw-row-sub">${item.tickerCount} ETFs${topHoldings ? ` · ${escapeHtml(topHoldings)}` : ""}${item.aumZar > 0 ? ` · <strong>${formatZarCompact(item.aumZar)}</strong>` : ""}</div>
                            </div>
                        </div>
                        <div class="ux-sw-row-right">
                            ${tfsaPill}
                            ${canRename ? `<button type="button" class="ux-sw-rename-btn" data-rename-key="${escapeHtml(item.key)}" data-rename-current="${escapeHtml(item.name)}" title="Rename portfolio">✎</button>` : ""}
                            <button type="button" class="ux-sw-pin-btn ${item.pinned ? "pinned" : ""}" data-pin-key="${escapeHtml(item.key)}" title="${item.pinned ? "Unpin from Quick-Switch Bar" : "Pin to Quick-Switch Bar"}">★</button>
                        </div>
                    </div>
                `;
            }).join("") : `
                <div class="ux-sw-row ux-sw-row-empty" data-capture-client-id="${escapeHtml(groupData.emptyClient?.clientId || "")}">
                    <div class="ux-sw-row-main">
                        <span class="ux-wrapper-badge" style="border-color:#94a3b8;color:#94a3b8;">CLIENT</span>
                        <div class="ux-sw-row-info">
                            <div class="ux-sw-row-name" style="color:var(--text-secondary);">No portfolio captured yet for ${escapeHtml(groupData.emptyClient?.name || clientHeading)}</div>
                            <div class="ux-sw-row-sub">Ref: ${escapeHtml(groupData.emptyClient?.refCode || "—")} · Risk: ${escapeHtml(groupData.emptyClient?.riskProfile || "Balanced")} · FY TFSA Left: ${formatZarCompact(groupData.emptyClient?.clientTfsaFyRemainingZar ?? 46000)}</div>
                        </div>
                    </div>
                    <div class="ux-sw-row-right">
                        <button type="button" class="pcs-qs-capture-btn ux-sw-capture-for-client" data-client-id="${escapeHtml(groupData.emptyClient?.clientId || "")}" style="padding:4px 10px;font-size:11px;">⚡ + Capture Portfolio</button>
                    </div>
                </div>
            `}
        </div>
    `).join("");

    resultsEl.querySelectorAll(".ux-sw-capture-for-client").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const cid = btn.dataset.clientId;
            closePortfolioSwitcherModal();
            if (typeof window.openPortfolioCaptureStudio === "function") {
                window.openPortfolioCaptureStudio({ defaultClientId: cid, defaultWrapper: "standard" });
            }
        });
    });

    resultsEl.querySelectorAll(".ux-sw-row-empty").forEach(row => {
        row.addEventListener("click", () => {
            const cid = row.dataset.captureClientId;
            closePortfolioSwitcherModal();
            if (typeof window.openPortfolioCaptureStudio === "function") {
                window.openPortfolioCaptureStudio({ defaultClientId: cid, defaultWrapper: "standard" });
            }
        });
    });

    resultsEl.querySelectorAll(".ux-sw-rename-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const key = btn.dataset.renameKey;
            const currentName = btn.dataset.renameCurrent || "";
            const row = btn.closest(".ux-sw-row");
            const nameSlot = row?.querySelector(".ux-sw-row-name");
            if (!nameSlot || nameSlot.querySelector("input")) return;

            nameSlot.innerHTML = `
                <form class="ux-inline-rename-form" data-sw-rename-form="true">
                    <input type="text" class="ux-inline-rename-input" value="${escapeHtml(currentName)}" maxlength="80" aria-label="New portfolio name" />
                    <button type="submit" class="ux-inline-rename-save">Save</button>
                    <button type="button" class="ux-inline-rename-cancel">✕</button>
                </form>
            `;
            const form = nameSlot.querySelector("form");
            const inp = nameSlot.querySelector("input");
            const cancelBtn = nameSlot.querySelector(".ux-inline-rename-cancel");
            form?.addEventListener("click", (ev) => ev.stopPropagation());
            inp?.addEventListener("click", (ev) => ev.stopPropagation());
            inp?.focus();
            inp?.select();
            const cancel = () => paintPortfolioSwitcherResults();
            cancelBtn?.addEventListener("click", (ev) => { ev.stopPropagation(); cancel(); });
            inp?.addEventListener("keydown", (ev) => {
                ev.stopPropagation();
                if (ev.key === "Escape") { ev.preventDefault(); cancel(); }
            });
            form?.addEventListener("submit", (ev) => {
                ev.preventDefault();
                ev.stopPropagation();
                const nextName = (inp?.value || "").trim();
                if (!nextName) return;
                try {
                    commitPortfolioRename(key, nextName);
                    paintPortfolioSwitcherResults();
                } catch (err) {
                    alert(err.message || "Could not rename portfolio.");
                }
            });
        });
    });

    resultsEl.querySelectorAll(".ux-sw-pin-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            togglePinPortfolioKey(btn.dataset.pinKey);
            renderUnifiedContextBar(getCurrentActiveTab());
            paintPortfolioSwitcherResults();
        });
    });

    resultsEl.querySelectorAll(".ux-sw-row[data-select-key]").forEach(row => {
        row.addEventListener("mouseenter", () => {
            const key = row.dataset.selectKey;
            if (key && _switcherFilterState.inspectedKey !== key) {
                _switcherFilterState.inspectedKey = key;
                _switcherFilterState.confirmDeleteKey = null;
                resultsEl.querySelectorAll(".ux-sw-row").forEach(r => {
                    r.classList.toggle("inspected", r === row && !r.classList.contains("selected"));
                });
                paintSwitcherInspector(allBook.items);
            }
        });
        row.addEventListener("click", () => {
            const key = row.dataset.selectKey;
            syncUnifiedPortfolioSelection(key);
            closePortfolioSwitcherModal();
        });
    });

    paintSwitcherInspector(allBook.items);
}

let _stickyDockBound = false;

function _syncStickyDockOffsetAndState() {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const dock = document.getElementById("unified-workspace-context-bar");
    if (!dock) return;
    const header = document.querySelector(".app-header");
    if (header) {
        const headerStyle = window.getComputedStyle(header);
        const headerTop = parseFloat(headerStyle.top) || 0;
        const headerH = header.getBoundingClientRect().height || 52;
        const offsetPx = Math.ceil(headerTop + headerH + 8);
        dock.style.setProperty("--ux-header-offset", `${offsetPx}px`);
    }
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    const currentlyStuck = dock.classList.contains("is-stuck");
    if (!currentlyStuck && y > 110) {
        dock.classList.add("is-stuck");
    } else if (currentlyStuck && y < 32) {
        dock.classList.remove("is-stuck");
    }
}

function _ensureStickyDockListeners() {
    if (typeof window === "undefined" || _stickyDockBound) return;
    _stickyDockBound = true;
    let rafId = null;
    const scheduleSync = () => {
        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
            rafId = null;
            _syncStickyDockOffsetAndState();
        });
    };
    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync, { passive: true });
    if (typeof ResizeObserver === "function") {
        const header = document.querySelector(".app-header");
        if (header) {
            try {
                const ro = new ResizeObserver(scheduleSync);
                ro.observe(header);
            } catch (_) {}
        }
    }
}

export function renderUnifiedContextBar(activeTab = null) {
    if (typeof document === "undefined") return;
    const container = document.getElementById("unified-workspace-context-bar");
    if (!container) return;
    _ensureStickyDockListeners();
    _syncStickyDockOffsetAndState();

    const tab = activeTab || getCurrentActiveTab();
    const book = queryPortfolioBook({ page: 1, pageSize: 100 });
    const activeKey = getActiveUnifiedPortfolioKey();
    const activeItem = book.items.find(o => o.key === activeKey) || book.items[0] || {
        key: "preset:core-sa-global",
        clientName: "My Household (Personal)",
        clientRef: "SELF-001",
        name: "Core Portfolio",
        wrapper: "standard",
        wrapperMeta: ACCOUNT_WRAPPERS.standard,
        allocations: {},
        tickerCount: 0,
        aumZar: 0
    };
    const relatedLinks = getRelatedModulesForTab(tab);
    const expMode = getExperienceMode();

    const relatedHtml = relatedLinks.map(link => `
        <button type="button"
                class="ux-related-pill"
                data-ux-nav-tab="${escapeHtml(link.tab)}"
                ${link.advancedOnly ? 'data-advanced-only="true"' : ""}
                title="${escapeHtml(link.hint)}">
            <i data-lucide="${escapeHtml(link.icon)}" style="width:12px;height:12px;"></i>
            <span>${escapeHtml(link.label)}</span>
        </button>
    `).join("");

    const allocEntries = _getSortedAllocEntries(activeItem.allocations);
    const weightSum = activeItem && activeItem.allocations
        ? Math.round(Object.values(activeItem.allocations).reduce((s, v) => s + Number(v || 0), 0))
        : 0;
    const badgeColor = activeItem.wrapperMeta?.badgeColor || "#d4a84b";
    const tfsaBreadcrumbTag = activeItem.wrapper === "tfsa"
        ? (activeItem.clientTfsaStatus === "breach"
            ? `<span class="ux-sw-tfsa-pill breach">TFSA Breach</span>`
            : `<span class="ux-sw-tfsa-pill ${activeItem.clientTfsaStatus === "near_cap" ? "near" : "ok"}">FY Left: ${formatZarCompact(activeItem.clientTfsaFyRemainingZar ?? 46000)}</span>`)
        : "";

    const holdingChipsHtml = allocEntries.slice(0, 4).map(e =>
        `<span class="ux-active-etf-chip"><strong>${escapeHtml(e.ticker)}</strong> ${Math.round(e.weightPct)}%</span>`
    ).join("") + (allocEntries.length > 4 ? `<span class="ux-active-etf-chip ux-active-etf-chip--more">+${allocEntries.length - 4}</span>` : "");

    // Build 1-click Quick-Switch strip: always include Active + Pinned + Recent + top client accounts (up to 5 total)
    const quickCandidates = [];
    const seenQuick = new Set();
    const pushQuick = (rec) => {
        if (!rec || seenQuick.has(rec.key) || quickCandidates.length >= 5) return;
        seenQuick.add(rec.key);
        quickCandidates.push(rec);
    };
    pushQuick(activeItem);
    book.items.filter(r => r.pinned).forEach(pushQuick);
    book.items.filter(r => r.recentRank >= 0).sort((a, b) => a.recentRank - b.recentRank).forEach(pushQuick);
    book.items.filter(r => r.source !== "model").forEach(pushQuick);
    book.items.forEach(pushQuick);

    const quickTabsHtml = quickCandidates.map(rec => {
        const isCurrent = rec.key === activeItem.key;
        const wShort = rec.wrapperMeta?.short || "STD";
        return `
            <button type="button"
                    class="ux-quick-port-pill ${isCurrent ? "is-selected" : ""}"
                    data-quick-select-key="${escapeHtml(rec.key)}"
                    title="${escapeHtml(rec.clientName)} (${escapeHtml(rec.clientRef)}) › ${escapeHtml(rec.name)} · ${rec.tickerCount} ETFs">
                ${isCurrent ? `<span class="ux-qp-check" aria-hidden="true">✓</span>` : (rec.pinned ? `<span class="ux-qp-star" aria-hidden="true">★</span>` : "")}
                <span class="ux-qp-wrap">${escapeHtml(wShort)}</span>
                <span class="ux-qp-name">${escapeHtml(rec.name)}</span>
            </button>
        `;
    }).join("");

    container.innerHTML = `
        <div class="ux-dock-top-row">
            <!-- Prominent Active Portfolio Spotlight Card -->
            <div class="ux-active-spotlight" data-wrapper="${escapeHtml(activeItem.wrapper || "standard")}">
                <button type="button"
                        id="ux-portfolio-switcher-trigger"
                        class="ux-spotlight-trigger"
                        title="Click or press Alt+P to open the full Portfolio Manager (${book.summary.totalPortfolios} portfolios)"
                        aria-label="Active Portfolio: ${escapeHtml(activeItem.name)}. Click to switch portfolio.">
                    <div class="ux-spotlight-meta-line">
                        <span class="ux-live-pulse-dot" aria-hidden="true"></span>
                        <span class="ux-spotlight-eyebrow">ACTIVE PORTFOLIO</span>
                        <span class="ux-wrapper-badge ux-wrapper-badge--solid" style="border-color:${badgeColor};color:${badgeColor};">${escapeHtml(activeItem.wrapperMeta?.short || "STD")}</span>
                        <span class="ux-spotlight-owner">${escapeHtml(activeItem.clientName)} <span class="ux-bc-ref">(${escapeHtml(activeItem.clientRef || "SELF")})</span></span>
                        ${tfsaBreadcrumbTag}
                    </div>
                    <div class="ux-spotlight-main-line">
                        <span class="ux-spotlight-title">${escapeHtml(activeItem.name)}</span>
                        <span class="ux-portfolio-meta-badge ux-portfolio-meta-badge--gold">${activeItem.tickerCount} ETFs · ${weightSum}%${activeItem.aumZar > 0 ? ` · ${formatZarCompact(activeItem.aumZar)}` : ""}</span>
                        ${holdingChipsHtml ? `<span class="ux-spotlight-holdings">${holdingChipsHtml}</span>` : ""}
                    </div>
                </button>

                <!-- Practical Inline Portfolio Actions -->
                <div class="ux-spotlight-actions">
                    <button type="button"
                            id="ux-switch-portfolio-cta"
                            class="ux-switch-gold-btn"
                            title="Open searchable Portfolio Manager (Alt+P)">
                        <span>Switch</span>
                        <kbd>Alt+P</kbd>
                    </button>
                    ${isPortfolioRenameable(activeItem.key) ? `
                    <button type="button"
                            id="ux-rename-portfolio-trigger"
                            class="ux-rename-pill-btn"
                            title="Rename &ldquo;${escapeHtml(activeItem.name)}&rdquo;"
                            aria-label="Rename Active Portfolio">
                        ✎ Rename
                    </button>
                    ` : ""}
                    <button type="button"
                            id="ux-clone-portfolio-trigger"
                            class="ux-dock-action-btn"
                            title="Clone &ldquo;${escapeHtml(activeItem.name)}&rdquo; into a new editable copy">
                        ⧉ Clone
                    </button>
                    <button type="button"
                            id="ux-capture-portfolio-trigger"
                            class="pcs-qs-capture-btn"
                            title="Capture a new Standard, TFSA, or Reg 28 portfolio via Smart Paste, Broker CSV, Blueprints, or Clone">
                        ⚡ + New
                    </button>
                </div>
            </div>

            <!-- Right Mode & Shortcuts Controls -->
            <div class="ux-context-right">
                <button type="button"
                        id="ux-experience-mode-btn"
                        class="ux-mode-toggle-btn ${expMode === "beginner" ? "active-beginner" : ""}"
                        aria-pressed="${expMode === "beginner" ? "true" : "false"}"
                        title="${expMode === "beginner" ? "Beginner Mode active — advanced quant controls hidden. Click for Pro Mode." : "Pro Mode active — click to simplify interface into Beginner Mode."}">
                    <span class="ux-mode-dot"></span>
                    <span>${expMode === "beginner" ? "Beginner Mode" : "Pro Mode"}</span>
                </button>
                <button type="button"
                        id="ux-shortcuts-btn"
                        class="ux-icon-pill-btn"
                        title="Keyboard Shortcuts (?)"
                        aria-label="Open Keyboard Shortcuts Cheatsheet">
                    <i data-lucide="keyboard" style="width:13px;height:13px;"></i>
                    <kbd>?</kbd>
                </button>
            </div>
        </div>

        <!-- Row 2: 1-Click Quick-Switch Portfolio Strip + Contextual Next Steps -->
        <div class="ux-dock-bottom-row">
            <div class="ux-quick-switch-strip" role="group" aria-label="One-click portfolio quick switch">
                <span class="ux-related-label">Quick switch:</span>
                ${quickTabsHtml}
                <button type="button" id="ux-quick-all-portfolios" class="ux-quick-all-btn" title="Browse & manage all ${book.summary.totalPortfolios} portfolios">
                    All (${book.summary.totalPortfolios}) ▾
                </button>
            </div>
            <div class="ux-context-center" aria-label="Related modules">
                <span class="ux-related-label">Next step:</span>
                <div class="ux-related-pills">${relatedHtml}</div>
            </div>
        </div>

        ${expMode === "beginner" ? `
            <div class="ux-beginner-strip" role="region" aria-label="Beginner Quick Start">
                <span class="ux-beginner-badge">Beginner Mode</span>
                <span class="ux-beginner-copy">Advanced quant panels hidden so you can focus on core investing tasks:</span>
                <button type="button" class="ux-beginner-step-btn" data-ux-nav-tab="wizard">1. Guided Portfolio Wizard</button>
                <button type="button" class="ux-beginner-step-btn" data-ux-nav-tab="compare">2. Compare ETFs</button>
                <button type="button" class="ux-beginner-step-btn" data-ux-nav-tab="help">3. ETF Academy</button>
            </div>
        ` : ""}
    `;

    const openModal = () => openPortfolioSwitcherModal(tab === "tfsa" ? "tfsa" : "all");
    document.getElementById("ux-portfolio-switcher-trigger")?.addEventListener("click", openModal);
    document.getElementById("ux-switch-portfolio-cta")?.addEventListener("click", openModal);
    document.getElementById("ux-quick-all-portfolios")?.addEventListener("click", openModal);

    // 1-click Quick-Switch portfolio pills
    container.querySelectorAll("[data-quick-select-key]").forEach(btn => {
        btn.addEventListener("click", () => {
            const key = btn.getAttribute("data-quick-select-key");
            if (key && key !== activeItem.key) {
                syncUnifiedPortfolioSelection(key, tab);
            }
        });
    });

    // 1-click Clone active portfolio
    document.getElementById("ux-clone-portfolio-trigger")?.addEventListener("click", () => {
        try {
            commitPortfolioDuplicate(activeItem.key);
        } catch (err) {
            alert(err.message || "Could not clone portfolio.");
        }
    });

    document.getElementById("ux-rename-portfolio-trigger")?.addEventListener("click", () => {
        const triggerBtn = document.getElementById("ux-rename-portfolio-trigger");
        if (!triggerBtn || document.getElementById("ux-context-rename-form")) return;
        const form = document.createElement("form");
        form.id = "ux-context-rename-form";
        form.className = "ux-inline-rename-form";
        form.innerHTML = `
            <input type="text" class="ux-inline-rename-input" value="${escapeHtml(activeItem.name)}" maxlength="80" aria-label="Rename portfolio" />
            <button type="submit" class="ux-inline-rename-save">Save</button>
            <button type="button" class="ux-inline-rename-cancel">✕</button>
        `;
        triggerBtn.replaceWith(form);
        const inp = form.querySelector("input");
        const cancelBtn = form.querySelector(".ux-inline-rename-cancel");
        inp?.focus();
        inp?.select();
        const restore = () => renderUnifiedContextBar(tab);
        cancelBtn?.addEventListener("click", restore);
        inp?.addEventListener("keydown", (ev) => {
            if (ev.key === "Escape") { ev.preventDefault(); restore(); }
        });
        form.addEventListener("submit", (ev) => {
            ev.preventDefault();
            const nextName = (inp?.value || "").trim();
            if (!nextName) return;
            try {
                commitPortfolioRename(activeItem.key, nextName);
            } catch (err) {
                alert(err.message || "Could not rename portfolio.");
            }
        });
    });

    document.getElementById("ux-capture-portfolio-trigger")?.addEventListener("click", () => {
        if (typeof window.openPortfolioCaptureStudio === "function") {
            window.openPortfolioCaptureStudio({ defaultWrapper: tab === "tfsa" ? "tfsa" : "standard" });
        }
    });

    const modeBtn = document.getElementById("ux-experience-mode-btn");
    if (modeBtn) {
        modeBtn.addEventListener("click", () => toggleExperienceMode());
    }

    const shortcutsBtn = document.getElementById("ux-shortcuts-btn");
    if (shortcutsBtn) {
        shortcutsBtn.addEventListener("click", () => openShortcutsModal());
    }

    container.querySelectorAll("[data-ux-nav-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
            const target = btn.getAttribute("data-ux-nav-tab");
            if (!target) return;
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo(target);
            } else if (typeof window.activateTabAndPanel === "function") {
                window.activateTabAndPanel(target);
            }
        });
    });

    if (typeof window !== "undefined" && window.lucide?.createIcons) {
        try { window.lucide.createIcons(); } catch (_) {}
    }
}

// ─── 7. ACCESSIBLE CHART EXPLANATIONS & DATA TABLE ENHANCER ──────────────────

export function buildChartDataTableHtml(chart) {
    if (!chart || !chart.data) return "";
    const labels = Array.isArray(chart.data.labels) ? chart.data.labels : [];
    const datasets = Array.isArray(chart.data.datasets) ? chart.data.datasets : [];
    if (datasets.length === 0) return "";

    // Limit very dense daily series to max 16 evenly sampled rows for clean reading, always including first & last
    const totalPoints = Math.max(labels.length, ...datasets.map(d => (Array.isArray(d.data) ? d.data.length : 0)));
    if (totalPoints === 0) return "";

    const indices = [];
    const maxRows = 16;
    if (totalPoints <= maxRows) {
        for (let i = 0; i < totalPoints; i++) indices.push(i);
    } else {
        const step = (totalPoints - 1) / (maxRows - 1);
        for (let k = 0; k < maxRows; k++) {
            const idx = Math.round(k * step);
            if (!indices.includes(idx)) indices.push(idx);
        }
    }

    const headers = datasets.map((ds, i) => `<th>${escapeHtml(ds.label || `Series ${i + 1}`)}</th>`).join("");
    const rows = indices.map(idx => {
        const label = labels[idx] !== undefined ? String(labels[idx]) : `Point ${idx + 1}`;
        const cells = datasets.map(ds => {
            const raw = Array.isArray(ds.data) ? ds.data[idx] : null;
            let text = "—";
            if (raw && typeof raw === "object") {
                if (raw.x !== undefined && raw.y !== undefined) {
                    text = `(${Number(raw.x).toFixed(2)}, ${Number(raw.y).toFixed(2)})`;
                } else {
                    text = JSON.stringify(raw);
                }
            } else if (Number.isFinite(Number(raw))) {
                const num = Number(raw);
                text = Math.abs(num) >= 1000
                    ? num.toLocaleString("en-ZA", { maximumFractionDigits: 2 })
                    : num.toFixed(2);
            } else if (raw !== null && raw !== undefined) {
                text = String(raw);
            }
            return `<td class="ux-chart-tbl-num">${escapeHtml(text)}</td>`;
        }).join("");
        return `<tr><td>${escapeHtml(label)}</td>${cells}</tr>`;
    }).join("");

    const sampleNote = totalPoints > maxRows
        ? `<div class="ux-chart-tbl-note">Showing ${indices.length} representative checkpoints sampled from ${totalPoints} plotted data points.</div>`
        : "";

    return `
        <div class="ux-chart-table-scroll">
            <table class="ux-accessible-chart-table" role="table">
                <thead><tr><th>Period / Category</th>${headers}</tr></thead>
                <tbody>${rows}</tbody>
            </table>
        </div>
        ${sampleNote}
    `;
}

export function describeChartSummary(chart, canvas) {
    const aria = canvas?.getAttribute("aria-label") || canvas?.dataset?.chartDescription;
    if (aria) return aria;
    const titleText = chart?.options?.plugins?.title?.text;
    const datasets = Array.isArray(chart?.data?.datasets) ? chart.data.datasets : [];
    const dsNames = datasets.map(d => d.label).filter(Boolean).slice(0, 3);
    const pointCount = Array.isArray(chart?.data?.labels) ? chart.data.labels.length : 0;
    const chartType = chart?.config?.type || "chart";
    if (titleText) {
        return `${Array.isArray(titleText) ? titleText.join(" ") : titleText} (${chartType}, ${datasets.length} series${pointCount ? `, ${pointCount} points` : ""}).`;
    }
    if (dsNames.length > 0) {
        return `${capitalize(chartType)} visualisation comparing ${dsNames.join(", ")}${datasets.length > 3 ? ` +${datasets.length - 3} more` : ""}${pointCount ? ` across ${pointCount} observations` : ""}.`;
    }
    return `Interactive ${chartType} visualisation with screen-reader accessible data table.`;
}

export function enhanceAccessibleCharts() {
    if (typeof document === "undefined" || typeof window === "undefined" || !window.Chart) return;
    const ChartLib = window.Chart;
    const canvases = document.querySelectorAll("canvas");

    canvases.forEach((canvas, idx) => {
        if (!canvas || canvas.dataset.noA11yBar === "true") return;
        let chart = null;
        try {
            if (typeof ChartLib.getChart === "function") {
                chart = ChartLib.getChart(canvas);
            }
        } catch (_) {}
        if (!chart || !chart.data || !Array.isArray(chart.data.datasets) || chart.data.datasets.length === 0) return;

        // Avoid tiny sparklines (< 90px tall)
        const rect = canvas.getBoundingClientRect();
        if (rect.height > 0 && rect.height < 90) return;

        const parent = canvas.parentElement;
        if (!parent) return;

        const barId = `ux-chart-a11y-${canvas.id || idx}`;
        let bar = parent.parentElement?.querySelector(`[data-for-canvas="${barId}"]`) || parent.querySelector(`[data-for-canvas="${barId}"]`);
        const summary = describeChartSummary(chart, canvas);
        canvas.setAttribute("role", "img");
        if (!canvas.getAttribute("aria-label")) {
            canvas.setAttribute("aria-label", summary);
        }

        if (!bar) {
            bar = document.createElement("div");
            bar.className = "ux-chart-a11y-bar";
            bar.setAttribute("data-for-canvas", barId);
            bar.innerHTML = `
                <div class="ux-chart-a11y-head">
                    <span class="ux-chart-a11y-desc"></span>
                    <button type="button" class="ux-chart-table-toggle-btn" aria-expanded="false">View Data Table</button>
                </div>
                <div class="ux-chart-a11y-table-wrap hide"></div>
            `;
            // Place cleanly right after the canvas wrapper if parent has fixed height, otherwise after canvas
            const parentStyle = window.getComputedStyle(parent);
            const hasFixedHeight = parentStyle.position === "relative" && parseFloat(parentStyle.height) > 0 && parent.children.length === 1;
            if (hasFixedHeight && parent.parentElement) {
                parent.insertAdjacentElement("afterend", bar);
            } else {
                canvas.insertAdjacentElement("afterend", bar);
            }

            const btn = bar.querySelector(".ux-chart-table-toggle-btn");
            const wrap = bar.querySelector(".ux-chart-a11y-table-wrap");
            btn.addEventListener("click", () => {
                const liveChart = typeof ChartLib.getChart === "function" ? ChartLib.getChart(canvas) : chart;
                const isHidden = wrap.classList.contains("hide");
                if (isHidden) {
                    wrap.innerHTML = buildChartDataTableHtml(liveChart || chart);
                    wrap.classList.remove("hide");
                    btn.textContent = "Hide Data Table";
                    btn.setAttribute("aria-expanded", "true");
                } else {
                    wrap.classList.add("hide");
                    btn.textContent = "View Data Table";
                    btn.setAttribute("aria-expanded", "false");
                }
            });
        }

        const descEl = bar.querySelector(".ux-chart-a11y-desc");
        if (descEl) descEl.textContent = summary;
    });
}

// ─── 7B. AUTOMATIC FINANCIAL METRIC TOOLTIPS & ASSUMPTION EXPLAINERS ─────────

const METRIC_LABEL_MATCHERS = [
    { pattern: /\bcagr\b/i, key: "cagr" },
    { pattern: /\b(annuali[sz]ed )?volatility\b/i, key: "volatility" },
    { pattern: /\bsharpe( ratio)?\b/i, key: "sharpe" },
    { pattern: /\bsortino( ratio)?\b/i, key: "sortino" },
    { pattern: /\bmax(imum)? drawdown\b/i, key: "maxDrawdown" },
    { pattern: /\b(weighted avg )?ter\b/i, key: "ter" },
    { pattern: /\bxirr\b/i, key: "xirr" },
    { pattern: /\b(var 95|value at risk)\b/i, key: "var95" },
    { pattern: /\bcvar\b/i, key: "cvar" },
    { pattern: /\btracking error\b/i, key: "trackingError" },
    { pattern: /\bcalmar\b/i, key: "calmar" },
    { pattern: /\bbeta\b/i, key: "beta" }
];

export function matchMetricKeyFromLabel(labelText) {
    const clean = String(labelText || "").trim();
    if (!clean || clean.length > 48) return null;
    for (const m of METRIC_LABEL_MATCHERS) {
        if (m.pattern.test(clean)) return m.key;
    }
    return null;
}

export function enhanceMetricTooltips() {
    if (typeof document === "undefined") return;
    const candidates = document.querySelectorAll(".kpi-label, .exec-kpi-label, .stat-label, th, [data-metric-label]");
    candidates.forEach(el => {
        if (!el || el.dataset.uxMetricTipApplied === "true") return;
        if (el.querySelector(".ux-metric-tip-btn, [data-explain-metric]")) return;
        const metricKey = el.dataset.metricLabel || matchMetricKeyFromLabel(el.textContent);
        if (!metricKey) return;
        const info = METRIC_KNOWLEDGE_BASE[metricKey];
        if (!info) return;

        el.dataset.uxMetricTipApplied = "true";
        const tooltipText = `${info.title} — ${info.formula}. ${info.description}`;
        if (!el.getAttribute("title")) {
            el.setAttribute("title", tooltipText);
        }
        const tipBtn = document.createElement("button");
        tipBtn.type = "button";
        tipBtn.className = "ux-metric-tip-btn";
        tipBtn.textContent = "?";
        tipBtn.title = tooltipText;
        tipBtn.setAttribute("aria-label", `Explain ${info.title}`);
        tipBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            if (typeof window !== "undefined" && typeof window.explainMetric === "function") {
                window.explainMetric(metricKey);
            }
        });
        el.appendChild(tipBtn);
    });
}

// ─── 8. STANDARDIZED LOADING, EMPTY & ERROR STATES ───────────────────────────

export function renderLoadingState(title = "Loading institutional data…", subtitle = "Calculating historical returns and risk metrics.") {
    return `
        <div class="ux-state-card ux-state-loading" role="status" aria-live="polite">
            <div class="ux-spinner" aria-hidden="true"></div>
            <div class="ux-state-title">${escapeHtml(title)}</div>
            <div class="ux-state-subtitle">${escapeHtml(subtitle)}</div>
        </div>
    `;
}

export function renderEmptyState({ title = "No records yet", description = "Add items to populate this workspace.", ctaLabel = "", ctaOnclick = "" } = {}) {
    return `
        <div class="ux-state-card ux-state-empty" role="status">
            <div class="ux-state-title">${escapeHtml(title)}</div>
            <div class="ux-state-subtitle">${escapeHtml(description)}</div>
            ${ctaLabel ? `<button type="button" class="ux-state-cta" ${ctaOnclick ? `onclick="${ctaOnclick}"` : ""}>${escapeHtml(ctaLabel)}</button>` : ""}
        </div>
    `;
}

export function renderErrorBanner({ title = "Calculation Notice", message = "An unexpected issue occurred while loading this view.", retryOnclick = "" } = {}) {
    return `
        <div class="ux-state-card ux-state-error" role="alert">
            <div class="ux-state-title">${escapeHtml(title)}</div>
            <div class="ux-state-subtitle">${escapeHtml(message)}</div>
            ${retryOnclick ? `<button type="button" class="ux-state-cta" onclick="${retryOnclick}">Retry</button>` : ""}
        </div>
    `;
}

// ─── 9. KEYBOARD SHORTCUTS & CHEATSHEET MODAL ────────────────────────────────

export const KEYBOARD_SHORTCUTS = [
    { keys: "Ctrl + K  or  /", desc: "Open Global Search & Command Palette" },
    { keys: "Alt + P", desc: "Open Searchable Client & Portfolio Switcher Modal" },
    { keys: "?", desc: "Open / Close Keyboard Shortcuts Cheatsheet" },
    { keys: "[", desc: "Collapse / Expand Left Navigation Sidebar" },
    { keys: "Alt + T", desc: "Toggle Obsidian Dark / Ivory Light Theme" },
    { keys: "Alt + B", desc: "Toggle Beginner Mode / Pro Mode" },
    { keys: "g  then  d", desc: "Go to Command Centre (Dashboard)" },
    { keys: "g  then  e", desc: "Go to ETF Explorer" },
    { keys: "g  then  w", desc: "Go to Guided Investment Wizard" },
    { keys: "g  then  p", desc: "Go to Portfolio Builder" },
    { keys: "g  then  o", desc: "Go to Portfolio Optimizer" },
    { keys: "g  then  k", desc: "Go to Backtester" },
    { keys: "g  then  t", desc: "Go to Portfolio Tracker" },
    { keys: "g  then  i", desc: "Go to Dividends & Income" },
    { keys: "g  then  a", desc: "Go to Alerts & 13-Trigger Surveillance Engine" },
    { keys: "g  then  r", desc: "Go to Investment Reports Studio" },
    { keys: "g  then  q", desc: "Go to Data Quality Centre" },
    { keys: "g  then  h", desc: "Go to Help & Education Centre" }
];

export function openShortcutsModal() {
    if (typeof document === "undefined") return;
    let overlay = document.getElementById("ux-shortcuts-modal-overlay");
    if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "ux-shortcuts-modal-overlay";
        overlay.className = "ux-shortcuts-overlay";
        overlay.innerHTML = `
            <div class="ux-shortcuts-modal" role="dialog" aria-modal="true" aria-label="Keyboard Shortcuts">
                <div class="ux-shortcuts-header">
                    <div>
                        <h3>Keyboard Shortcuts &amp; Navigation</h3>
                        <p>Move across the JSE ETF Terminal without lifting your hands from the keyboard.</p>
                    </div>
                    <button type="button" class="ux-shortcuts-close" id="ux-shortcuts-close-btn" aria-label="Close shortcuts">&times;</button>
                </div>
                <div class="ux-shortcuts-grid">
                    ${KEYBOARD_SHORTCUTS.map(s => `
                        <div class="ux-shortcut-row">
                            <span class="ux-shortcut-desc">${escapeHtml(s.desc)}</span>
                            <kbd class="ux-shortcut-key">${escapeHtml(s.keys)}</kbd>
                        </div>
                    `).join("")}
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) closeShortcutsModal();
        });
        const closeBtn = document.getElementById("ux-shortcuts-close-btn");
        if (closeBtn) closeBtn.addEventListener("click", closeShortcutsModal);
    }
    overlay.classList.remove("hide");
    overlay.style.display = "flex";
}

export function closeShortcutsModal() {
    if (typeof document === "undefined") return;
    const overlay = document.getElementById("ux-shortcuts-modal-overlay");
    if (overlay) {
        overlay.classList.add("hide");
        overlay.style.display = "none";
    }
}

let _gChordArmed = false;
let _gChordTimer = null;
let _uxInitialized = false;

function isEditableTarget(target) {
    if (!target) return false;
    const tag = (target.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function navigateTab(tab) {
    if (typeof window.switchTabTo === "function") {
        window.switchTabTo(tab);
    } else if (typeof window.activateTabAndPanel === "function") {
        window.activateTabAndPanel(tab);
    }
}

export function initUxSystem() {
    if (_uxInitialized || typeof window === "undefined" || typeof document === "undefined") return;
    _uxInitialized = true;

    // 1. Apply persisted Beginner/Pro mode
    setExperienceMode(getExperienceMode());

    // 2. Expose global helpers
    window.applyChartTheme = applyChartTheme;
    window.uxSystem = {
        formatZar,
        formatZarCompact,
        formatPercent,
        formatSignedPercent,
        formatBps,
        formatRatio,
        applyChartTheme,
        getExperienceMode,
        setExperienceMode,
        toggleExperienceMode,
        renderUnifiedContextBar,
        syncUnifiedPortfolioSelection,
        enhanceAccessibleCharts,
        enhanceMetricTooltips,
        openShortcutsModal,
        closeShortcutsModal,
        memoizeComputation,
        clearComputationCache,
        getComputationCacheStats,
        renderLoadingState,
        renderEmptyState,
        renderErrorBanner
    };
    window.openShortcutsModal = openShortcutsModal;
    window.openPortfolioSwitcherModal = openPortfolioSwitcherModal;
    window.toggleExperienceMode = toggleExperienceMode;

    // 3. Apply initial Chart.js theme
    applyChartTheme(document.documentElement.getAttribute("data-theme") || "dark");

    // 4. Render Unified Active Portfolio & Contextual Navigation Bar
    renderUnifiedContextBar(getCurrentActiveTab());

    // 5. Bind global keyboard shortcuts (/, ?, [, Alt+T, Alt+B, g+<key> chords)
    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            closeShortcutsModal();
            closePortfolioSwitcherModal();
            return;
        }
        if (isEditableTarget(e.target)) return;

        // Alt+P Searchable Client & Portfolio Switcher Modal
        if (e.altKey && (e.key === "p" || e.key === "P")) {
            e.preventDefault();
            openPortfolioSwitcherModal();
            return;
        }

        // Alt+T theme toggle
        if (e.altKey && (e.key === "t" || e.key === "T")) {
            e.preventDefault();
            if (typeof window.toggleTheme === "function") window.toggleTheme();
            return;
        }
        // Alt+B beginner/pro toggle
        if (e.altKey && (e.key === "b" || e.key === "B")) {
            e.preventDefault();
            toggleExperienceMode();
            return;
        }

        if (e.ctrlKey || e.metaKey || e.altKey) return;

        if (e.key === "/") {
            e.preventDefault();
            if (typeof window.openGlobalSearchPalette === "function") {
                window.openGlobalSearchPalette();
            } else {
                const trigger = document.querySelector("[data-action='open-global-search']");
                if (trigger) trigger.click();
            }
            return;
        }

        if (e.key === "?") {
            e.preventDefault();
            const overlay = document.getElementById("ux-shortcuts-modal-overlay");
            if (overlay && !overlay.classList.contains("hide") && overlay.style.display !== "none") {
                closeShortcutsModal();
            } else {
                openShortcutsModal();
            }
            return;
        }

        if (e.key === "[") {
            e.preventDefault();
            const collapseBtn = document.getElementById("btn-sidebar-collapse");
            if (collapseBtn) collapseBtn.click();
            return;
        }

        const lower = e.key.toLowerCase();
        if (_gChordArmed) {
            _gChordArmed = false;
            clearTimeout(_gChordTimer);
            const chordMap = {
                d: "dashboard",
                e: "registry",
                w: "wizard",
                p: "portfolios",
                o: "optimizer",
                k: "backtester",
                t: "tracker",
                i: "dividends",
                a: "alerts",
                r: "reports",
                q: "data-quality",
                h: "help",
                x: "xray"
            };
            if (chordMap[lower]) {
                e.preventDefault();
                navigateTab(chordMap[lower]);
            }
            return;
        }

        if (lower === "g") {
            _gChordArmed = true;
            clearTimeout(_gChordTimer);
            _gChordTimer = setTimeout(() => { _gChordArmed = false; }, 1100);
        }
    });

    // 6. Keep Unified Context Bar synced whenever portfolios or market data refresh
    window.addEventListener("jse-yahoo-synced", () => {
        renderUnifiedContextBar(getCurrentActiveTab());
        setTimeout(() => enhanceAccessibleCharts(), 450);
    });

    // 7. Periodic light pass to enhance newly rendered Chart.js canvases & KPI metric tooltips
    setTimeout(() => {
        enhanceAccessibleCharts();
        enhanceMetricTooltips();
    }, 900);
}

// ─── INTERNAL UTILITIES ──────────────────────────────────────────────────────

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function capitalize(str) {
    const s = String(str || "");
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}
