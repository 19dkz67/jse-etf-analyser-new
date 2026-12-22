/**
 * js/modules/commandCentre.js
 * JSE ETF Analyzer — Executive Investment Intelligence Dashboard (Command Centre)
 *
 * Transforms the Command Centre into a comprehensive, personalised, customisable
 * Executive Investment Intelligence Dashboard integrating:
 * - Portfolio Builder, Portfolio Tracker, ETF Explorer, X-Ray, Overlap & Intelligence modules
 * 1. Personalised Executive Header with Global Reporting Period (1M..Since Inception) & Layout Customiser
 * 2. 11-Metric Executive KPI Strip with explicit Historical / Estimate / Model provenance badges
 * 3. 7-Pillar Portfolio Health Score (0–100) + Actionable Recommendations
 * 4. 7-Question Investment Intelligence Hub
 * 5. 7 Interactive Charts (Value Over Time, Benchmark Comparison, Asset Allocation, Sector, Currency, Monthly Returns, Dividend Income)
 * 6. Live Portfolio Alerts Panel integrated with alerts.js
 * 7. Multi-Portfolio Comparison Studio
 * 8. Per-Portfolio Executive Breakdown, Daily Briefing, Top 10 Reports & Institutional Dock
 */

import { state, saveCustomAllocations, setActiveUserPortfolio } from "../core/state.js";
import { calculatePortfolioHealth, renderHealthScoreDetailModalHtml, CORE_HEALTH_PILLAR_KEYS } from "./healthScore.js";
import { renderMarketOverviewGridHtml, openDataQualityModal, getMarketOverviewData, getIndexHistorySeries } from "./marketIntelligence.js";
import { runScenarioSimulation, MACRO_SCENARIOS, HISTORICAL_CRISES } from "./scenarios.js";
import { renderDailyBriefingWidget } from "./dailyBriefing.js";
import { calculateYtdReturn } from "../core/utils.js";
import { renderTop10ReportHtml, initTop10Report, renderTop10Report } from "./top10Report.js";
import { renderMonthlyValueTradedReportHtml, initMonthlyValueTradedReport, renderMonthlyValueTradedReport } from "./monthlyValueTradedReport.js";
import { renderPortfolioDoctorModalHtml } from "./portfolioDoctor.js";
import { listBookPortfoliosRaw, listClients } from "../core/clientBookEngine.js";
import { syncUnifiedPortfolioSelection, renderUnifiedContextBar } from "../core/uxSystem.js";
import {
    REPORTING_PERIODS,
    PROVENANCE,
    DASHBOARD_WIDGETS,
    DASHBOARD_LAYOUT_PRESETS,
    REFERENCE_MODEL_PORTFOLIOS,
    loadDashboardLayout,
    saveDashboardLayout,
    resetDashboardLayout,
    computeExecutivePortfolioMetrics,
    computeExecutiveIntelligenceInsights,
    buildExecutivePortfolioAlerts,
    computeMultiPortfolioComparison,
    buildBenchmarkSeries
} from "./executiveIntelligence.js";

// ─── MODULE STATE & CHART INSTANCES ──────────────────────────────────────────

let commandChartInstance = null;
let assetChartInstance = null;
let sectorChartInstance = null;
let currencyChartInstance = null;
let monthlyChartInstance = null;
let dividendChartInstance = null;
let multiCompareChartInstance = null;

let activeReportingPeriod = "1Y";
let activePrimaryChartMode = "benchmark"; // "value" | "benchmark"
let activeBenchmarks = ["STX40", "SYG500", "CPI"];
let showAllConstituentEtfs = false;
let activeCommandIndexId = null;
let activeAlertFilter = "all"; // "all" | "critical" | "warning" | "info"
let activeIntelTab = "all"; // "all" | "changes" | "performance" | "risks"
let selectedCompareIds = null; // null => auto-initialize to active + second portfolio/reference
let lastExecMetrics = null;
let lastSummaryData = null;

if (typeof window !== "undefined") {
    window.activeCommandIndexId = null;
}

function destroyAllExecutiveCharts() {
    [
        commandChartInstance,
        assetChartInstance,
        sectorChartInstance,
        currencyChartInstance,
        monthlyChartInstance,
        dividendChartInstance,
        multiCompareChartInstance
    ].forEach(inst => {
        if (inst && typeof inst.destroy === "function") {
            try { inst.destroy(); } catch (_) {}
        }
    });
    commandChartInstance = null;
    assetChartInstance = null;
    sectorChartInstance = null;
    currencyChartInstance = null;
    monthlyChartInstance = null;
    dividendChartInstance = null;
    multiCompareChartInstance = null;
}

// ─── EXECUTIVE TOP 10 SWITCHER (RETAINED) ────────────────────────────────────

export function switchExecutiveTop10Report(mode) {
    const btnPerf = document.getElementById("btn-top10-view-performance");
    const btnTurnover = document.getElementById("btn-top10-view-turnover");
    const panelPerf = document.getElementById("panel-top10-performance");
    const panelTurnover = document.getElementById("panel-top10-turnover");
    const hint = document.getElementById("top10-view-mode-hint");

    if (mode === "turnover") {
        if (btnPerf) {
            btnPerf.classList.remove("active");
            btnPerf.style.background = "transparent";
            btnPerf.style.color = "var(--text-muted)";
        }
        if (btnTurnover) {
            btnTurnover.classList.add("active");
            btnTurnover.style.background = "var(--accent)";
            btnTurnover.style.color = "#000";
        }
        if (panelPerf) panelPerf.style.display = "none";
        if (panelTurnover) panelTurnover.style.display = "block";
        if (hint) hint.textContent = "Showing month-by-month JSE ETF trading turnover, market shares & capital flows";
        try {
            initMonthlyValueTradedReport();
            renderMonthlyValueTradedReport();
        } catch (e) {
            console.warn("[commandCentre] turnover switch init:", e);
        }
        if (typeof window.initMonthlyValueTradedReport === "function") {
            window.initMonthlyValueTradedReport();
        }
    } else {
        if (btnTurnover) {
            btnTurnover.classList.remove("active");
            btnTurnover.style.background = "transparent";
            btnTurnover.style.color = "var(--text-muted)";
        }
        if (btnPerf) {
            btnPerf.classList.add("active");
            btnPerf.style.background = "var(--accent)";
            btnPerf.style.color = "#000";
        }
        if (panelTurnover) panelTurnover.style.display = "none";
        if (panelPerf) panelPerf.style.display = "block";
        if (hint) hint.textContent = "Showing historical performance returns across YTD, 1Y, 3Y, and 5Y horizons";
        if (typeof window.renderTop10Report === "function") {
            window.renderTop10Report();
        }
    }
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}
if (typeof window !== "undefined") {
    window.switchExecutiveTop10Report = switchExecutiveTop10Report;
}

// ─── TRACKER SNAPSHOT & PORTFOLIO SUMMARY (RETAINED & ENRICHED) ──────────────

export function getActiveCommandAllocations() {
    if (state && state.customAllocations && typeof state.customAllocations === "object") {
        const activeKeys = Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0);
        if (activeKeys.length > 0) {
            return { ...state.customAllocations };
        }
    }
    try {
        const sess = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_etf_session_custom_allocations") : null;
        if (sess) {
            const parsed = JSON.parse(sess);
            if (parsed && typeof parsed === "object") {
                const keys = Object.keys(parsed).filter(t => (parsed[t] || 0) > 0);
                if (keys.length > 0) return parsed;
            }
        }
    } catch (_) {}
    return { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
}

let _cmdLastTrackerHydrateTs = 0;
let _cmdHydrationInFlight = false;

function getCommandUserUuid() {
    const u = (typeof window !== "undefined" && window.currentUser) || (state && state.currentUser) || null;
    const id = u && u.id ? String(u.id) : "";
    if (!id) return "00000000-0000-0000-0000-000000000000";
    if (id.includes("-") && id.length === 36) return id;
    const cleaned = id.replace(/[^a-f0-9]/gi, "").toLowerCase();
    const padded = cleaned.padEnd(32, "0").slice(0, 32);
    return `${padded.slice(0, 8)}-${padded.slice(8, 12)}-${padded.slice(12, 16)}-${padded.slice(16, 20)}-${padded.slice(20, 32)}`;
}

function mergeUniqueRecords(primary = [], secondary = [], idField = "transaction_id") {
    const map = new Map();
    const fallbackKey = (item, idx) => item[idField] || `${item.ticker || item.type || "entry"}_${item.trade_date || item.entry_date || ""}_${item.amount || item.quantity || idx}`;
    (Array.isArray(secondary) ? secondary : []).forEach((item, i) => {
        if (item) map.set(fallbackKey(item, "s" + i), item);
    });
    (Array.isArray(primary) ? primary : []).forEach((item, i) => {
        if (item) map.set(fallbackKey(item, "p" + i), item);
    });
    return Array.from(map.values());
}

function getCommandTrackerDataSnapshot() {
    let localTxs = [];
    let localCash = [];
    try {
        const userId = (typeof window !== "undefined" && window.currentUser?.id) || (state && state.currentUser?.id);
        if (typeof localStorage !== "undefined") {
            const keysToTry = [userId && ("tracker_transactions_" + userId), "tracker_transactions", "tracker_transactions_local_sandbox_user"].filter(Boolean);
            for (const k of keysToTry) {
                const raw = localStorage.getItem(k);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        localTxs = mergeUniqueRecords(localTxs, parsed, "transaction_id");
                    }
                }
            }
            const cashKeys = [userId && ("tracker_cash_ledger_" + userId), "tracker_cash_ledger", "tracker_cash_ledger_local_sandbox_user"].filter(Boolean);
            for (const k of cashKeys) {
                const raw = localStorage.getItem(k);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        localCash = mergeUniqueRecords(localCash, parsed, "ledger_id");
                    }
                }
            }
        }
    } catch (_) {}

    const winTxs = (typeof window !== "undefined" && Array.isArray(window.trackerTransactions)) ? window.trackerTransactions : [];
    const winCash = (typeof window !== "undefined" && Array.isArray(window.trackerCashLedger)) ? window.trackerCashLedger : [];

    const txs = mergeUniqueRecords(localTxs, winTxs, "transaction_id");
    const cashLedger = mergeUniqueRecords(localCash, winCash, "ledger_id");
    const dividendRegistry = (typeof window !== "undefined" && Array.isArray(window.dividendRegistry) && window.dividendRegistry.length > 0)
        ? window.dividendRegistry
        : (Array.isArray(state?.dividendRegistry) ? state.dividendRegistry : []);
    return { txs, cashLedger, dividendRegistry };
}

async function hydrateCommandCentreTrackerData() {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    const now = Date.now();
    if (_cmdHydrationInFlight || (now - _cmdLastTrackerHydrateTs < 30000)) return;
    const u = window.currentUser || (state && state.currentUser);
    if (!u || !u.id || u.isGuest || u.id === "local_sandbox_user") return;

    _cmdHydrationInFlight = true;
    try {
        const uuid = getCommandUserUuid();
        const fetchFn = (typeof window !== "undefined" && typeof window.authFetch === "function") ? window.authFetch : fetch;
        const res = await fetchFn(`/api/tracker/data?user_id=${encodeURIComponent(uuid)}`);
        if (!res.ok) return;
        const data = await res.json();
        _cmdLastTrackerHydrateTs = Date.now();

        const snap = getCommandTrackerDataSnapshot();
        const mergedTxs = mergeUniqueRecords(snap.txs, Array.isArray(data.transactions) ? data.transactions : [], "transaction_id");
        const mergedCash = mergeUniqueRecords(snap.cashLedger, Array.isArray(data.cashLedger) ? data.cashLedger : [], "ledger_id");

        window.trackerTransactions = mergedTxs;
        window.trackerCashLedger = mergedCash;

        try {
            if (typeof localStorage !== "undefined") {
                if (mergedTxs.length > 0) localStorage.setItem("tracker_transactions_" + u.id, JSON.stringify(mergedTxs));
                if (mergedCash.length > 0) localStorage.setItem("tracker_cash_ledger_" + u.id, JSON.stringify(mergedCash));
            }
        } catch (_) {}

        const cmdPanel = document.getElementById("command-centre-panel");
        if (cmdPanel && !cmdPanel.classList.contains("hide")) {
            renderCommandCentreView();
        }
    } catch (_) {
        // Silent fallback to local snapshot
    } finally {
        _cmdHydrationInFlight = false;
    }
}

function isCommandTfsaPortfolio(p) {
    if (!p) return false;
    if (p.is_tfsa === true || String(p.account_type || "").toUpperCase() === "TFSA") return true;
    const pid = String(p.portfolio_id || p.id || "").toLowerCase();
    const pname = String(p.portfolio_name || p.name || "").toLowerCase();
    return pid === "tfsa" || pid.startsWith("tfsa_") || pid.startsWith("tfsa-") || /\btfsa\b/i.test(pname) || /tax[\s-]*free/i.test(pname);
}

function computeEtfHorizonReturn(etf, horizon) {
    if (!etf) return null;
    const hist = Array.isArray(etf.history) ? etf.history : [];
    const n = hist.length;
    const latest = n > 0 ? Number(hist[n - 1]) : Number(etf.price || etf.latestPrice || 0);

    const normPct = (val) => {
        if (val === null || val === undefined || isNaN(val)) return null;
        const num = Number(val);
        return Math.abs(num) <= 2.5 ? Number((num * 100).toFixed(2)) : Number(num.toFixed(2));
    };

    if (horizon === "1d") {
        if (n >= 2 && hist[n - 2] > 0 && latest > 0) {
            return Number((((latest - hist[n - 2]) / hist[n - 2]) * 100).toFixed(2));
        }
        if (etf.performanceMetrics?.return1d != null) {
            const v = normPct(etf.performanceMetrics.return1d);
            if (v !== null) return v;
        }
        return (typeof etf.r1d === "number" && !isNaN(etf.r1d)) ? Number(etf.r1d.toFixed(2)) : null;
    }
    if (horizon === "1w") {
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 6);
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        if (etf.performanceMetrics?.return1w != null) {
            const v = normPct(etf.performanceMetrics.return1w);
            if (v !== null) return v;
        }
        return null;
    }
    if (horizon === "1m") {
        if (typeof etf.r30 === "number" && !isNaN(etf.r30)) return Number(etf.r30.toFixed(2));
        if (etf.performanceMetrics?.return1m != null) {
            const v = normPct(etf.performanceMetrics.return1m);
            if (v !== null) return v;
        }
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 22);
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        return null;
    }
    if (horizon === "3m") {
        if (typeof etf.r90 === "number" && !isNaN(etf.r90)) return Number(etf.r90.toFixed(2));
        if (etf.performanceMetrics?.return3m != null) {
            const v = normPct(etf.performanceMetrics.return3m);
            if (v !== null) return v;
        }
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 64);
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        return null;
    }
    if (horizon === "ytd") {
        if (typeof etf.rYtd === "number" && !isNaN(etf.rYtd)) return Number(etf.rYtd.toFixed(2));
        if (etf.performanceMetrics?.returnYtd != null) {
            const v = normPct(etf.performanceMetrics.returnYtd);
            if (v !== null) return v;
        }
        if (typeof etf.ytdReturn === "number" && !isNaN(etf.ytdReturn)) return Number(etf.ytdReturn.toFixed(2));
        const ytd = calculateYtdReturn(etf);
        return (ytd !== null && !isNaN(ytd)) ? Number(ytd.toFixed(2)) : null;
    }
    if (horizon === "1y" || horizon === "1a") {
        if (typeof etf.r250 === "number" && !isNaN(etf.r250)) return Number(etf.r250.toFixed(2));
        if (etf.performanceMetrics?.return1y != null) {
            const v = normPct(etf.performanceMetrics.return1y);
            if (v !== null) return v;
        }
        if (etf.return1y != null) {
            const v = normPct(etf.return1y);
            if (v !== null) return v;
        }
        if (etf.return1Y != null) {
            const v = normPct(etf.return1Y);
            if (v !== null) return v;
        }
        if (typeof etf.r1y === "number" && !isNaN(etf.r1y)) return Number(etf.r1y.toFixed(2));
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 250);
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        const ytd = computeEtfHorizonReturn(etf, "ytd");
        if (ytd !== null && !isNaN(ytd)) return ytd;
        return null;
    }
    return null;
}

function computeWeightedPortfolioReturn(allocations, allEtfs, horizon) {
    const tickers = Object.keys(allocations || {}).filter(t => Number(allocations[t]) > 0);
    if (tickers.length === 0) return null;
    const totalW = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    let weightedSum = 0;
    let coverage = 0;
    tickers.forEach(ticker => {
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());
        const ret = computeEtfHorizonReturn(etf, horizon);
        if (ret !== null && !isNaN(ret)) {
            const w = Number(allocations[ticker]) / totalW;
            weightedSum += w * ret;
            coverage += w;
        }
    });
    if (coverage > 0.05) {
        return Number((weightedSum / coverage).toFixed(2));
    }
    return null;
}

function getSecurityPriceForCommand(ticker, allEtfs, fallbackPrice = 0) {
    const tk = String(ticker || "").toUpperCase();
    const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk);
    if (etf) {
        const p = Number(etf.price || etf.latestPrice || (Array.isArray(etf.history) && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 0));
        if (p > 0) return p;
    }
    if (typeof window !== "undefined" && Array.isArray(window.JSE_EQUITIES_CATALOG)) {
        const eq = window.JSE_EQUITIES_CATALOG.find(c => (c.ticker || "").toUpperCase() === tk);
        if (eq && eq.price > 0) return Number(eq.price);
    }
    return Number(fallbackPrice || 0);
}

export function computePortfolioCommandMetrics(portfolioObj, transactions, cashLedger, allEtfs) {
    const pid = String(portfolioObj.portfolio_id || portfolioObj.id || "custom");
    const name = portfolioObj.portfolio_name || portfolioObj.name || "Portfolio";
    const nameLower = name.trim().toLowerCase();
    const isTfsa = isCommandTfsaPortfolio(portfolioObj);

    const doesBelong = (entry) => {
        if (!entry) return false;
        const entryPid = entry.portfolio_id ? String(entry.portfolio_id) : "ledger";
        if (entryPid === pid) return true;
        if (entry.portfolio_name && String(entry.portfolio_name).trim().toLowerCase() === nameLower) return true;
        if (pid.toLowerCase() === "tfsa") {
            return Boolean(entry.is_tfsa === true || String(entry.account_type || "").toUpperCase() === "TFSA" || String(entry.portfolio_id || "").toLowerCase() === "tfsa");
        }
        return false;
    };

    const pTxs = (transactions || []).filter(doesBelong);
    const pCash = (cashLedger || []).filter(doesBelong);

    let initialCash = 0;
    pCash.forEach(c => {
        const amt = parseFloat(c.amount) || 0;
        if (c.type === "DEPOSIT" || c.type === "DIVIDEND") initialCash += amt;
        else if (c.type === "WITHDRAW") initialCash -= amt;
    });

    let cashSpentOnBuys = 0;
    let cashEarnedFromSells = 0;
    const rawHoldings = {};

    pTxs.forEach(t => {
        const tk = String(t.ticker || "").toUpperCase();
        if (!tk) return;
        const qty = parseFloat(t.quantity || t.shares || t.units || t.qty || 0);
        const price = parseFloat(t.price_per_share || t.price || 0);
        const fees = parseFloat(t.brokerage_fees || 0);
        if (!rawHoldings[tk]) rawHoldings[tk] = { qty: 0, totalCost: 0, avgPrice: 0 };
        const h = rawHoldings[tk];

        if ((t.type || "BUY").toUpperCase() === "BUY") {
            cashSpentOnBuys += (qty * price) + fees;
            h.qty += qty;
            h.totalCost += (qty * price) + fees;
            h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
        } else if (String(t.type || "").toUpperCase() === "SELL") {
            cashEarnedFromSells += (qty * price) - fees;
            h.qty -= qty;
            if (h.qty < 0.0001) {
                h.qty = 0;
                h.totalCost = 0;
                h.avgPrice = 0;
            } else {
                h.totalCost = h.qty * h.avgPrice;
            }
        }
    });

    let availableCash = initialCash - cashSpentOnBuys + cashEarnedFromSells;
    let holdingsMarketValue = 0;
    let totalCostBasis = 0;
    let todayHoldingsPnlZar = 0;
    const liveAllocationsFromHoldings = {};

    Object.entries(rawHoldings).forEach(([tk, h]) => {
        if (h.qty <= 0.0001) return;
        const curPrice = getSecurityPriceForCommand(tk, allEtfs, h.avgPrice);
        const mktVal = h.qty * curPrice;
        holdingsMarketValue += mktVal;
        totalCostBasis += h.totalCost;
        liveAllocationsFromHoldings[tk] = mktVal;

        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk);
        const r1d = computeEtfHorizonReturn(etf, "1d");
        if (r1d !== null) {
            todayHoldingsPnlZar += mktVal * (r1d / 100);
        }
    });

    let evalAllocations = {};
    if (holdingsMarketValue > 0 && Object.keys(liveAllocationsFromHoldings).length > 0) {
        Object.entries(liveAllocationsFromHoldings).forEach(([tk, val]) => {
            evalAllocations[tk] = Number(((val / holdingsMarketValue) * 100).toFixed(2));
        });
    } else if (portfolioObj.allocations && Object.keys(portfolioObj.allocations).filter(k => Number(portfolioObj.allocations[k]) > 0).length > 0) {
        evalAllocations = { ...portfolioObj.allocations };
    } else if (Array.isArray(portfolioObj.holdings) && portfolioObj.holdings.length > 0) {
        portfolioObj.holdings.forEach(h => {
            const tk = String(h.ticker || "").toUpperCase();
            const w = parseFloat(h.allocation !== undefined ? h.allocation : h.weight);
            if (tk && w > 0) evalAllocations[tk] = w;
        });
    }

    let safeCash = Math.max(0, availableCash);
    let hasTrackedCapital = (pTxs.length > 0 || pCash.length > 0) && (holdingsMarketValue > 0 || safeCash > 0);
    let isModeled = false;

    const getEtfModeledAnnualPct = (etf, ticker = "") => {
        if (!etf) {
            const tk = String(ticker || "").toUpperCase();
            if (tk.includes("GLD") || tk.includes("RHO") || tk.includes("PLT")) return 16.5;
            if (tk.includes("500") || tk.includes("NDQ") || tk.includes("WDM") || tk.includes("EMG") || tk.includes("GLOBAL")) return 18.2;
            if (tk.includes("GOV") || tk.includes("BND") || tk.includes("ILB") || tk.includes("TRA")) return 8.5;
            if (tk.includes("PROP") || tk.includes("DIV")) return 12.0;
            return 14.0;
        }
        const r1y = computeEtfHorizonReturn(etf, "1y");
        if (r1y !== null && !isNaN(r1y)) return r1y;
        const rYtd = computeEtfHorizonReturn(etf, "ytd");
        if (rYtd !== null && !isNaN(rYtd)) return rYtd;
        if (typeof etf.yield === "number" && etf.yield > 0) return Number((etf.yield + 7.5).toFixed(2));
        return 14.0;
    };

    if (!hasTrackedCapital && Object.keys(evalAllocations).length > 0) {
        const explicitCapital = Number(
            portfolioObj.initial_capital ||
            portfolioObj.initialCapital ||
            portfolioObj.portfolio_value ||
            portfolioObj.portfolioValue ||
            portfolioObj.capital ||
            portfolioObj.target_capital ||
            portfolioObj.targetCapital ||
            portfolioObj.budget ||
            portfolioObj.value ||
            0
        );
        const simBase = explicitCapital > 0 ? explicitCapital : (!isTfsa ? 1000000 : 0);
        if (simBase > 0) {
            isModeled = true;
            safeCash = 0;
            totalCostBasis = simBase;
            holdingsMarketValue = 0;
            todayHoldingsPnlZar = 0;
            const allocKeys = Object.keys(evalAllocations).filter(t => Number(evalAllocations[t]) > 0);
            const sumAllocW = allocKeys.reduce((s, t) => s + Number(evalAllocations[t]), 0) || 100;
            allocKeys.forEach(tk => {
                const w = Number(evalAllocations[tk]) / sumAllocW;
                const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk.toUpperCase());
                const gainMult = 1.0 + (getEtfModeledAnnualPct(etf, tk) / 100);
                const mktVal = (simBase * w) * gainMult;
                holdingsMarketValue += mktVal;
                const r1d = computeEtfHorizonReturn(etf, "1d");
                if (r1d !== null) {
                    todayHoldingsPnlZar += mktVal * (r1d / 100);
                }
            });
        }
    }

    const currentValueZar = (hasTrackedCapital || isModeled) ? (holdingsMarketValue + safeCash) : 0;
    const unrealizedGainZar = (hasTrackedCapital || isModeled) ? (holdingsMarketValue - totalCostBasis) : 0;
    const unrealizedGainPct = totalCostBasis > 0 ? Number(((unrealizedGainZar / totalCostBasis) * 100).toFixed(2)) : 0;

    const retAllocations = (holdingsMarketValue > 0 && Object.keys(liveAllocationsFromHoldings).length > 0)
        ? liveAllocationsFromHoldings
        : evalAllocations;

    const ret1d = computeWeightedPortfolioReturn(retAllocations, allEtfs, "1d");
    const ret1w = computeWeightedPortfolioReturn(retAllocations, allEtfs, "1w");
    const ret1m = computeWeightedPortfolioReturn(retAllocations, allEtfs, "1m");
    const ret3m = computeWeightedPortfolioReturn(retAllocations, allEtfs, "3m");
    const retYtd = computeWeightedPortfolioReturn(retAllocations, allEtfs, "ytd");

    const health = calculatePortfolioHealth(evalAllocations, allEtfs);
    const grossYieldPct = Number((health.metricsSummary?.weightedYield || 0).toFixed(2));
    const netYieldPct = isTfsa ? grossYieldPct : Number((grossYieldPct * 0.80).toFixed(2));
    const weightedTerPct = Number((health.metricsSummary?.weightedTer || 0).toFixed(2));
    const annualNetIncomeZar = holdingsMarketValue > 0 ? Math.round(holdingsMarketValue * (netYieldPct / 100)) : 0;

    const tickers = Object.keys(evalAllocations).filter(t => Number(evalAllocations[t]) > 0);
    const totalW = tickers.reduce((s, t) => s + Number(evalAllocations[t]), 0) || 100;
    const hhi = tickers.reduce((s, t) => {
        const w = Number(evalAllocations[t]) / totalW;
        return s + (w * w);
    }, 0);
    const effectiveBets = hhi > 0 ? Number((1 / hhi).toFixed(1)) : 0;

    const constituentBreakdown = tickers.map(tk => {
        const weightPct = Number(((Number(evalAllocations[tk]) / totalW) * 100).toFixed(1));
        const normW = Number(evalAllocations[tk]) / totalW;
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk.toUpperCase());
        const trackedH = rawHoldings[tk.toUpperCase()];
        const curPrice = getSecurityPriceForCommand(tk, allEtfs, trackedH?.avgPrice || 0);

        let itemValZar = 0;
        let itemCostZar = 0;
        if (hasTrackedCapital && trackedH && trackedH.qty > 0.0001) {
            itemValZar = Math.round(trackedH.qty * curPrice);
            itemCostZar = Math.round(trackedH.totalCost);
        } else if (isModeled && totalCostBasis > 0) {
            itemCostZar = Math.round(totalCostBasis * normW);
            const gainMult = 1.0 + (getEtfModeledAnnualPct(etf, tk) / 100);
            itemValZar = Math.round(itemCostZar * gainMult);
        }

        const itemGainZar = itemValZar - itemCostZar;
        const itemGainPct = itemCostZar > 0 ? Number(((itemGainZar / itemCostZar) * 100).toFixed(2)) : 0;
        const r1d = computeEtfHorizonReturn(etf, "1d") ?? 0;
        const r1w = computeEtfHorizonReturn(etf, "1w") ?? 0;
        const r1m = computeEtfHorizonReturn(etf, "1m") ?? 0;
        const rYtd = computeEtfHorizonReturn(etf, "ytd") ?? 0;
        const ytdContrPct = Number((normW * rYtd).toFixed(2));
        const itemTer = Number((etf?.ter ?? 0).toFixed(2));
        const itemGrossYield = Number((etf?.yield ?? 0).toFixed(2));
        const itemNetYield = isTfsa ? itemGrossYield : Number((itemGrossYield * 0.80).toFixed(2));

        return {
            ticker: tk.toUpperCase(),
            name: etf?.name || tk.toUpperCase(),
            issuer: etf?.issuer || "JSE",
            assetClass: etf?.assetClass || "Equity",
            geography: etf?.geography || "South Africa",
            weightPct,
            valueZar: itemValZar,
            costZar: itemCostZar,
            gainZar: itemGainZar,
            gainPct: itemGainPct,
            r1d,
            r1w,
            r1m,
            rYtd,
            ytdContrPct,
            ter: itemTer,
            netYieldPct: itemNetYield
        };
    }).sort((a, b) => b.weightPct - a.weightPct);

    let offshorePct = 0;
    let equityPct = 0;
    tickers.forEach(tk => {
        const w = (Number(evalAllocations[tk]) / totalW) * 100;
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk.toUpperCase());
        const ac = String(etf?.assetClass || "").toLowerCase();
        const geo = String(etf?.geography || "").toLowerCase();
        if (!ac.includes("commodit") && !tk.includes("GLD") && (geo.includes("global") || geo.includes("us") || ac.includes("global") || tk.includes("500") || tk.includes("WDM") || tk.includes("EMG"))) {
            offshorePct += w;
        }
        if (ac.includes("equity") || !ac) {
            equityPct += w;
        }
    });
    const isReg28Compliant = (offshorePct <= 45.0) && (equityPct <= 75.0);

    return {
        id: pid,
        name,
        isTfsa,
        allocations: evalAllocations,
        constituentCount: tickers.length,
        constituentBreakdown,
        hasTrackedCapital,
        isModeled,
        currentValueZar: Math.round(currentValueZar),
        holdingsMarketValue: Math.round(holdingsMarketValue),
        availableCash: Math.round(safeCash),
        costBasis: Math.round(totalCostBasis),
        unrealizedGainZar: Math.round(unrealizedGainZar),
        unrealizedGainPct,
        todayHoldingsPnlZar: Math.round(todayHoldingsPnlZar),
        ret1d: ret1d !== null ? ret1d : 0,
        ret1w: ret1w !== null ? ret1w : 0,
        ret1m: ret1m !== null ? ret1m : 0,
        ret3m: ret3m !== null ? ret3m : 0,
        retYtd: retYtd !== null ? retYtd : 0,
        grossYieldPct,
        netYieldPct,
        weightedTerPct,
        annualNetIncomeZar,
        effectiveBets,
        reg28Compliant: isReg28Compliant,
        offshorePct: Math.round(offshorePct),
        equityPct: Math.round(equityPct),
        health
    };
}

export function computeAllPortfoliosCommandSummary() {
    const allEtfs = (typeof window !== "undefined" && window.etfs) || (state && state.etfs) || [];
    const { txs, cashLedger, dividendRegistry } = getCommandTrackerDataSnapshot();

    const userPortfolios = (state && Array.isArray(state.userPortfolios)) ? state.userPortfolios : [];
    const activePid = (state && (state.activePortfolioId || state.activeUserPortfolio?.portfolio_id || state.activeUserPortfolio?.id)) || "custom";

    const list = [];
    const seenIds = new Set();

    userPortfolios.forEach(p => {
        const pid = String(p.portfolio_id || p.id);
        if (!pid || seenIds.has(pid)) return;
        seenIds.add(pid);
        list.push(p);
    });

    try {
        const clientsById = new Map((listClients() || []).map(c => [c.clientId, c]));
        (listBookPortfoliosRaw() || []).forEach(bp => {
            const pid = String(bp.portfolioId || "");
            if (!pid || seenIds.has(pid)) return;
            seenIds.add(pid);
            const client = clientsById.get(bp.clientId);
            const isTfsa = bp.wrapper === "tfsa";
            list.push({
                id: pid,
                portfolio_id: pid,
                portfolio_name: client && !client.isSelf ? `${bp.name} — ${client.name}` : bp.name,
                name: client && !client.isSelf ? `${bp.name} — ${client.name}` : bp.name,
                is_tfsa: isTfsa,
                account_type: isTfsa ? "TFSA" : String(bp.wrapper || "STANDARD").toUpperCase(),
                wrapper: bp.wrapper || "standard",
                initial_capital: Number(bp.aumZar || 0),
                aumZar: Number(bp.aumZar || 0),
                allocations: bp.allocations ? { ...bp.allocations } : {},
                source: "clientbook"
            });
        });
    } catch (_) {}

    const hasUnlinkedLedger = txs.some(t => !t.portfolio_id || t.portfolio_id === "ledger") ||
                              cashLedger.some(c => !c.portfolio_id || c.portfolio_id === "ledger");
    if (hasUnlinkedLedger && !seenIds.has("ledger")) {
        seenIds.add("ledger");
        list.push({
            id: "ledger",
            portfolio_id: "ledger",
            portfolio_name: "General Tracker Ledger",
            is_tfsa: false,
            account_type: "STANDARD",
            allocations: {}
        });
    }

    const hasUnlinkedTfsa = (txs.some(t => String(t.portfolio_id || "").toLowerCase() === "tfsa") ||
                             cashLedger.some(c => String(c.portfolio_id || "").toLowerCase() === "tfsa")) &&
                            !Array.from(seenIds).some(id => id.toLowerCase() === "tfsa");
    if (hasUnlinkedTfsa) {
        seenIds.add("tfsa");
        list.push({
            id: "tfsa",
            portfolio_id: "tfsa",
            portfolio_name: "Tax-Free Savings (TFSA)",
            is_tfsa: true,
            account_type: "TFSA",
            allocations: {}
        });
    }

    if (list.length === 0) {
        list.push({
            id: "custom",
            portfolio_id: "custom",
            portfolio_name: (state && state.guestPortfolioName) || "Active Strategy",
            is_tfsa: false,
            account_type: "STANDARD",
            allocations: getActiveCommandAllocations()
        });
    }

    const portfolios = list.map(p => {
        const metrics = computePortfolioCommandMetrics(p, txs, cashLedger, allEtfs);
        metrics.isActive = (metrics.id === String(activePid)) || (list.length === 1);
        metrics._raw = p;
        return metrics;
    });

    const activeSummary = portfolios.find(p => p.isActive) || portfolios[0];

    const totalCurrentValue = portfolios.reduce((s, p) => s + p.currentValueZar, 0);
    const totalCostBasis = portfolios.reduce((s, p) => s + p.costBasis, 0);
    const totalHoldingsVal = portfolios.reduce((s, p) => s + p.holdingsMarketValue, 0);
    const totalCash = portfolios.reduce((s, p) => s + p.availableCash, 0);
    const totalGainZar = portfolios.reduce((s, p) => s + p.unrealizedGainZar, 0);
    const totalGainPct = totalCostBasis > 0 ? Number(((totalGainZar / totalCostBasis) * 100).toFixed(2)) : 0;
    const totalTodayPnlZar = portfolios.reduce((s, p) => s + p.todayHoldingsPnlZar, 0);
    const totalAnnualNetIncomeZar = portfolios.reduce((s, p) => s + p.annualNetIncomeZar, 0);

    const weightBasis = totalCurrentValue > 0
        ? portfolios.map(p => p.currentValueZar)
        : portfolios.map(() => 1);
    const sumW = weightBasis.reduce((a, b) => a + b, 0) || 1;
    const weightedAvg = (prop) => Number((portfolios.reduce((s, p, idx) => s + (p[prop] * weightBasis[idx]), 0) / sumW).toFixed(2));
    const avgHealthScore = Math.round(portfolios.reduce((s, p) => s + p.health.overallScore, 0) / portfolios.length);

    return {
        portfolios,
        activeSummary,
        txs,
        cashLedger,
        dividendRegistry,
        totals: {
            count: portfolios.length,
            currentValueZar: totalCurrentValue,
            holdingsMarketValue: totalHoldingsVal,
            availableCash: totalCash,
            costBasis: totalCostBasis,
            unrealizedGainZar: totalGainZar,
            unrealizedGainPct: totalGainPct,
            todayPnlZar: totalTodayPnlZar,
            ret1d: weightedAvg("ret1d"),
            ret1w: weightedAvg("ret1w"),
            ret1m: weightedAvg("ret1m"),
            retYtd: weightedAvg("retYtd"),
            annualNetIncomeZar: totalAnnualNetIncomeZar,
            avgHealthScore
        }
    };
}

// ─── UI RENDER HELPERS ───────────────────────────────────────────────────────

function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function renderProvenanceBadge(provenanceId = "HISTORICAL") {
    const p = PROVENANCE[provenanceId] || PROVENANCE.HISTORICAL;
    return `<span class="exec-prov-pill exec-prov-${p.id.toLowerCase()}" title="${escapeHtml(p.desc)}" style="font-size: 8.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.4px; padding: 1px 5px; border-radius: 4px; color: ${p.color}; background: ${p.color}18; border: 1px solid ${p.color}44; white-space: nowrap;">${p.label}</span>`;
}

function fmtZar(val, showSign = false) {
    const num = Math.round(Number(val) || 0);
    const absStr = Math.abs(num).toLocaleString();
    if (num < 0) return `-R ${absStr}`;
    if (showSign && num > 0) return `+R ${absStr}`;
    return `R ${absStr}`;
}

function fmtPct(val, showSign = true) {
    const num = Number(val) || 0;
    const sign = showSign && num > 0 ? "+" : "";
    return `${sign}${num.toFixed(2)}%`;
}

function getExecutiveGreeting() {
    const u = (typeof window !== "undefined" && window.currentUser) || state?.currentUser || null;
    const profile = state?.userProfile || null;
    const rawName = profile?.first_name || u?.first_name || u?.user_metadata?.first_name || (u?.email ? u.email.split("@")[0] : "");
    const cleanName = rawName && !u?.isGuest ? rawName : "Investor";
    const hour = new Date().getHours();
    const salutation = hour < 12 ? "Good morning" : (hour < 18 ? "Good afternoon" : "Good evening");
    return `${salutation}, ${cleanName}`;
}

// ─── SECTION RENDERERS ───────────────────────────────────────────────────────

function renderExecutiveHeaderHtml(summaryData, execMetrics, layout) {
    const active = summaryData.activeSummary;
    const portfolios = summaryData.portfolios;
    const visibleCount = Object.values(layout.visible).filter(Boolean).length;
    const totalWidgets = DASHBOARD_WIDGETS.length;
    const dataDate = execMetrics?.series?.dates?.[execMetrics.series.dates.length - 1] || state?.latestDataDate || "Latest EOD";

    return `
        <header class="exec-hero-bar glass-box">
            <div class="exec-hero-left">
                <div class="exec-hero-eyebrow">
                    <span class="exec-live-dot"></span>
                    <span>EXECUTIVE INVESTMENT INTELLIGENCE COMMAND CENTRE</span>
                    <span style="opacity:0.45;">•</span>
                    <span>EOD: <strong>${escapeHtml(dataDate)}</strong></span>
                </div>
                <div class="exec-hero-title-row">
                    <h2 class="exec-hero-greeting">${escapeHtml(getExecutiveGreeting())}</h2>
                    <div class="exec-portfolio-picker-wrap" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <button type="button" id="exec-active-portfolio-pill" class="pcs-quick-pill active" style="--pcol:${active.isTfsa ? '#2ec282' : '#d4a84b'};" onclick="window.openPortfolioSwitcherModal && window.openPortfolioSwitcherModal('all')" title="Click or press Alt+P to search and switch any portfolio (${portfolios.length} available)">
                            <span class="pcs-qp-dot" style="background:${active.isTfsa ? '#2ec282' : '#d4a84b'};"></span>
                            <span class="pcs-qp-name">${escapeHtml(active.name)}</span>
                            <span class="pcs-qp-tag">${active.isTfsa ? "TFSA" : "STD"} · ${active.constituentCount} ETFs</span>
                            <span style="font-size: 9.5px; opacity: 0.75; margin-left: 2px;">Switch Alt+P</span>
                        </button>
                        <button type="button" class="pcs-qs-capture-btn" onclick="window.openPortfolioCaptureStudio && window.openPortfolioCaptureStudio({ defaultWrapper: 'tfsa' })" title="Capture a new Standard, TFSA, or Reg 28 portfolio via Smart Paste, CSV, or Blueprints">
                            ⚡ + Capture Portfolio
                        </button>
                    </div>
                </div>
            </div>

            <div class="exec-hero-controls">
                <!-- Configurable Reporting Period Bar -->
                <div class="exec-period-bar" role="group" aria-label="Reporting period selector">
                    <span class="exec-period-label">Period:</span>
                    ${REPORTING_PERIODS.map(p => `
                        <button type="button"
                            class="exec-period-btn ${activeReportingPeriod === p.id ? "active" : ""}"
                            data-period="${p.id}"
                            onclick="window.setExecutiveReportingPeriod && window.setExecutiveReportingPeriod('${p.id}')">
                            ${p.label}
                        </button>
                    `).join("")}
                </div>

                <!-- Provenance Legend + Customise Layout -->
                <div class="exec-hero-actions">
                    <div class="exec-provenance-legend" title="All dashboard metrics explicitly indicate whether they are computed from historical data, estimates, or modeled baselines.">
                        ${renderProvenanceBadge("HISTORICAL")}
                        ${renderProvenanceBadge("ESTIMATE")}
                        ${renderProvenanceBadge("MODEL")}
                    </div>
                    <button type="button" class="exec-customize-btn" onclick="window.openDashboardCustomiserModal && window.openDashboardCustomiserModal()">
                        <i data-lucide="layout-grid" style="width: 13px; height: 13px;"></i>
                        <span>Customise (${visibleCount}/${totalWidgets})</span>
                    </button>
                </div>
            </div>
        </header>
    `;
}

function renderExecutiveKpiStripHtml(execMetrics, summaryData) {
    const k = execMetrics.kpis;
    const active = summaryData.activeSummary;
    const assetAlloc = execMetrics.exposures.assetAllocation || [];

    const unrealCol = k.unrealizedPnlZar >= 0 ? "#2ec282" : "#e55661";
    const realCol = k.realizedPnlZar > 0 ? "#2ec282" : (k.realizedPnlZar < 0 ? "#e55661" : "var(--text-primary)");
    const cagrCol = k.cagrPct >= 0 ? "#2ec282" : "#e55661";
    const volCol = k.annualVolatilityPct > 18 ? "#f59e0b" : "#38bdf8";
    const sharpeCol = k.sharpeRatio >= 0.8 ? "#2ec282" : (k.sharpeRatio >= 0.3 ? "#d4a84b" : (k.sharpeRatio >= 0 ? "#f59e0b" : "#e55661"));
    const ddCol = Math.abs(k.maxDrawdownPct) >= 15 ? "#e55661" : "#f59e0b";
    const terCol = k.weightedTerPct <= 0.35 ? "#2ec282" : (k.weightedTerPct <= 0.55 ? "#f59e0b" : "#e55661");
    const estAnnualFeeZar = k.marketValueZar > 0 ? Math.round(k.marketValueZar * (k.weightedTerPct / 100)) : 0;

    return `
        <section class="exec-kpi-grid" id="exec-kpi-strip-section" aria-label="Executive Portfolio KPIs">
            <!-- 1. Total Portfolio Market Value -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('tracker')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Market Value</span>
                    ${renderProvenanceBadge(k.marketValueProvenance)}
                </div>
                <div class="exec-kpi-val">${fmtZar(k.marketValueZar)}</div>
                <div class="exec-kpi-sub">
                    <span>${active.constituentCount} ETFs</span>
                    ${k.availableCashZar > 0 ? `<span>• Cash ${fmtZar(k.availableCashZar)}</span>` : `<span>• ${active.isTfsa ? "TFSA" : "Standard"}</span>`}
                </div>
            </div>

            <!-- 2. Total Invested Capital -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('tracker')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Invested Capital</span>
                    ${renderProvenanceBadge(k.investedCapitalProvenance)}
                </div>
                <div class="exec-kpi-val">${fmtZar(k.investedCapitalZar)}</div>
                <div class="exec-kpi-sub">
                    <span>${active.hasTrackedCapital ? "Net cost / deposits" : (active.isModeled ? "Modeled strategy base" : "Log trades in Tracker")}</span>
                </div>
            </div>

            <!-- 3. Unrealised P&L (R & %) -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('tracker')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Unrealised P&amp;L</span>
                    ${renderProvenanceBadge(k.unrealizedProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: ${unrealCol};">${fmtZar(k.unrealizedPnlZar, true)}</div>
                <div class="exec-kpi-sub">
                    <span style="color: ${unrealCol}; font-weight: 700;">${fmtPct(k.unrealizedPnlPct)}</span>
                    <span>vs cost basis</span>
                </div>
            </div>

            <!-- 4. Realised P&L -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('pnl')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Realised P&amp;L</span>
                    ${renderProvenanceBadge(k.realizedProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: ${realCol};">${fmtZar(k.realizedPnlZar, true)}</div>
                <div class="exec-kpi-sub">
                    <span>${k.realizedTradeCount > 0 ? `${k.realizedTradeCount} closed sell${k.realizedTradeCount === 1 ? "" : "s"}` : "No closed sells logged"}</span>
                </div>
            </div>

            <!-- 5. Total Dividends Received -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('dividends')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Dividends Received</span>
                    ${renderProvenanceBadge(k.dividendsReceivedProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: #f59e0b;">${fmtZar(k.totalDividendsReceivedZar)}</div>
                <div class="exec-kpi-sub">
                    <span>Est. Fwd: <strong style="color: #f59e0b;">${fmtZar(k.projectedAnnualDividendsZar)}/yr</strong> (${k.netYieldPct}%)</span>
                </div>
            </div>

            <!-- 6. Portfolio CAGR -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('backtester')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Portfolio CAGR (${execMetrics.periodId})</span>
                    ${renderProvenanceBadge(k.cagrProvenance)}
                </div>
                <div id="cmd-ytd-value" class="exec-kpi-val" style="color: ${cagrCol};">${fmtPct(k.cagrPct)}</div>
                <div id="cmd-ytd-benchmark" class="exec-kpi-sub">
                    <span>Period: <strong>${fmtPct(k.periodReturnPct)}</strong></span>
                    <span style="color: ${k.excessReturnVsBenchmarkPct >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700;">(${fmtPct(k.excessReturnVsBenchmarkPct)} vs JSE40)</span>
                </div>
            </div>

            <!-- 7. Annualised Volatility -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('quant')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Annualised Volatility</span>
                    ${renderProvenanceBadge(k.volatilityProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: ${volCol};">${k.annualVolatilityPct.toFixed(2)}%</div>
                <div class="exec-kpi-sub">
                    <span>${k.annualVolatilityPct > 18 ? "Elevated equity risk" : (k.annualVolatilityPct < 10 ? "Defensive profile" : "Balanced dispersion")} · ${execMetrics.periodId}</span>
                </div>
            </div>

            <!-- 8. Sharpe Ratio -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('optimizer')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Sharpe Ratio</span>
                    ${renderProvenanceBadge(k.sharpeProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: ${sharpeCol};">${k.sharpeRatio.toFixed(2)}</div>
                <div class="exec-kpi-sub">
                    <span>vs 7.50% SARB Rf · ${k.sharpeRatio >= 0.8 ? "Strong" : (k.sharpeRatio >= 0.3 ? "Solid" : "Modest")}</span>
                </div>
            </div>

            <!-- 9. Maximum Drawdown -->
            <div class="command-kpi-card glass-box clickable" onclick="window.openStressTestModal && window.openStressTestModal()">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Max Drawdown (${execMetrics.periodId})</span>
                    ${renderProvenanceBadge(k.drawdownProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: ${ddCol};">${k.maxDrawdownPct.toFixed(2)}%</div>
                <div class="exec-kpi-sub">
                    <span>Current DD: <strong>${k.currentDrawdownPct.toFixed(2)}%</strong></span>
                </div>
            </div>

            <!-- 10. Weighted Average TER -->
            <div class="command-kpi-card glass-box clickable" onclick="window.openCostAnalyserModal && window.openCostAnalyserModal(${k.marketValueZar || 500000})">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Weighted Avg TER</span>
                    ${renderProvenanceBadge(k.terProvenance)}
                </div>
                <div class="exec-kpi-val" style="color: ${terCol};">${k.weightedTerPct.toFixed(2)}%</div>
                <div class="exec-kpi-sub">
                    <span>${estAnnualFeeZar > 0 ? `~${fmtZar(estAnnualFeeZar)}/yr fee drag` : "vs 0.35% JSE avg"}</span>
                </div>
            </div>

            <!-- 11. Current Asset Allocation -->
            <div class="command-kpi-card glass-box clickable exec-kpi-alloc-card" onclick="window.switchTabTo && window.switchTabTo('portfolios')">
                <div class="exec-kpi-top">
                    <span class="exec-kpi-label">Asset Allocation</span>
                    ${renderProvenanceBadge("HISTORICAL")}
                </div>
                <div class="exec-alloc-bar" title="Current Asset Allocation">
                    ${assetAlloc.map(a => `<div style="width:${a.pct}%; background:${a.color}; height:100%;" title="${escapeHtml(a.label)}: ${a.pct}%"></div>`).join("")}
                </div>
                <div class="exec-alloc-legend">
                    ${assetAlloc.slice(0, 3).map(a => `
                        <span><i style="background:${a.color};"></i>${escapeHtml(a.label)} <strong>${a.pct}%</strong></span>
                    `).join("")}
                </div>
            </div>
        </section>
    `;
}

function renderPrimaryChartWidgetHtml(execMetrics) {
    const isValueMode = activePrimaryChartMode === "value";
    const prov = execMetrics.series.isHistorical ? "HISTORICAL" : "ESTIMATE";

    return `
        <section id="command-primary-chart-card" class="glass-box exec-panel-card">
            <div class="exec-panel-head">
                <div id="cmd-chart-header-group">
                    <h3 id="cmd-chart-title" class="exec-panel-title">
                        <i data-lucide="line-chart" style="width: 16px; height: 16px; color: var(--accent);"></i>
                        <span>${isValueMode ? "Portfolio Value Over Time (ZAR)" : "Portfolio Performance vs Benchmarks"}</span>
                        ${renderProvenanceBadge(prov)}
                    </h3>
                    <p id="cmd-chart-subtitle" class="exec-panel-sub">
                        ${isValueMode
                            ? `Estimated portfolio market value trajectory over ${execMetrics.periodLabel} (${execMetrics.series.historyDays} trading sessions)`
                            : `Cumulative return indexed to R10,000 baseline over ${execMetrics.periodLabel}`}
                    </p>
                </div>

                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <button id="cmd-reset-portfolio-chart-btn" type="button" onclick="window.selectCommandMarketIndex && window.selectCommandMarketIndex(null)" style="display: ${activeCommandIndexId ? "inline-flex" : "none"}; background: rgba(212, 168, 75, 0.12); border: 1px solid var(--accent); color: var(--accent); font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 6px; cursor: pointer; align-items: center; gap: 5px;">
                        <i data-lucide="rotate-ccw" style="width: 12px; height: 12px;"></i> Back to Portfolio
                    </button>
                    <div class="exec-segmented-toggle">
                        <button type="button" class="${!isValueMode ? "active" : ""}" onclick="window.setExecutiveChartMode && window.setExecutiveChartMode('benchmark')">
                            vs Benchmarks
                        </button>
                        <button type="button" class="${isValueMode ? "active" : ""}" onclick="window.setExecutiveChartMode && window.setExecutiveChartMode('value')">
                            Value (ZAR)
                        </button>
                    </div>
                </div>
            </div>

            <!-- Benchmark & Constituent Overlay Controls -->
            <div class="exec-chart-toolbar" style="${isValueMode ? "display:none;" : ""}">
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <span style="color: var(--text-muted); font-weight: 700;">Benchmarks:</span>
                    <label style="color: #f59e0b;"><input type="checkbox" name="cmd-benchmark" value="STX40" ${activeBenchmarks.includes("STX40") ? "checked" : ""}> JSE Top 40 (STX40)</label>
                    <label style="color: #f43f5e;"><input type="checkbox" name="cmd-benchmark" value="SYG500" ${activeBenchmarks.includes("SYG500") ? "checked" : ""}> S&amp;P 500 (SYG500)</label>
                    <label style="color: #38bdf8;"><input type="checkbox" name="cmd-benchmark" value="STXWDM" ${activeBenchmarks.includes("STXWDM") ? "checked" : ""}> MSCI World (STXWDM)</label>
                    <label style="color: #94a3b8;"><input type="checkbox" name="cmd-benchmark" value="CPI" ${activeBenchmarks.includes("CPI") ? "checked" : ""}> SA CPI 4.4% (Model)</label>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <label style="color: var(--text-secondary); cursor: pointer;">
                        <input type="checkbox" id="cmd-show-all-etfs" ${showAllConstituentEtfs ? "checked" : ""}> Constituent ETFs
                    </label>
                    <button type="button" onclick="window.resetCommandPortfolioToDefault()" class="exec-mini-btn" title="Reset to Core 4-ETF Model">Core 4-ETF</button>
                </div>
            </div>

            <div style="position: relative; height: 320px; width: 100%;">
                <canvas id="commandCentreChart"></canvas>
            </div>
        </section>
    `;
}

function renderHealthScoreWidgetHtml(execMetrics) {
    const health = execMetrics.health;
    const corePillars = CORE_HEALTH_PILLAR_KEYS
        .map(k => health.components[k])
        .filter(Boolean);
    const pct = Math.max(0, Math.min(100, Number(health.overallScore) || 0));

    return `
        <section class="glass-box exec-panel-card" id="exec-health-score-widget">
            <div class="exec-panel-head">
                <div>
                    <h3 class="exec-panel-title">
                        <i data-lucide="shield-check" style="width: 16px; height: 16px; color: ${health.statusColor};"></i>
                        <span>Portfolio Health Score</span>
                        <span class="exec-grade-pill" style="color: ${health.statusColor}; border-color: ${health.statusColor}55; background: ${health.statusColor}18;">GRADE ${health.letterGrade}</span>
                    </h3>
                    <p class="exec-panel-sub">7-pillar diagnostic across diversification, concentration, volatility, overlap, currency, costs &amp; consistency</p>
                </div>
                <button type="button" onclick="window.openHealthScoreModal && window.openHealthScoreModal()" class="exec-mini-btn">
                    Full Audit ⓘ
                </button>
            </div>

            <div class="exec-health-layout">
                <!-- Left: Circular Gauge & Recommendations -->
                <div class="exec-health-summary-col">
                    <div class="exec-health-gauge-box" onclick="window.openHealthScoreModal && window.openHealthScoreModal()">
                        <div class="exec-health-ring" style="background: conic-gradient(${health.statusColor} ${pct * 3.6}deg, rgba(255,255,255,0.08) 0deg);">
                            <div class="exec-health-ring-inner">
                                <span style="font-size: 30px; font-weight: 800; color: ${health.statusColor}; font-family: 'Outfit', sans-serif; line-height: 1;">${pct}</span>
                                <span style="font-size: 10px; color: var(--text-muted); font-weight: 700;">/ 100</span>
                            </div>
                        </div>
                        <div style="text-align: center;">
                            <div style="font-size: 14px; font-weight: 800; color: ${health.statusColor};">${escapeHtml(health.statusText)}</div>
                            <div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">${health.metricsSummary.totalHoldings} ETFs · ${health.metricsSummary.effectiveEtfBets} eff. bets</div>
                        </div>
                    </div>

                    <!-- Top Improvement Actions -->
                    <div class="exec-health-recs">
                        <div style="font-size: 10px; font-weight: 800; color: #2ec282; text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 6px;">
                            Improve Your Portfolio
                        </div>
                        ${(health.recommendations || []).slice(0, 2).map(rec => `
                            <div class="exec-health-rec-item">
                                <div style="font-size: 11px; font-weight: 700; color: var(--text-primary);">${escapeHtml(rec.title)}</div>
                                <div style="font-size: 10px; color: var(--text-muted); margin: 3px 0 6px; line-height: 1.4;">${escapeHtml(rec.desc)}</div>
                                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                    <button type="button" onclick="window.handleImprovePortfolioAction('${escapeHtml(rec.actionText || "Action")}', '${escapeHtml(rec.actionTab || "portfolios")}')" class="exec-mini-btn accent">${escapeHtml(rec.actionText || "Inspect")}</button>
                                    <button type="button" onclick="window.handleImproveSimulateChange()" class="exec-mini-btn">Simulate</button>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>

                <!-- Right: 7 Pillar Progress Bars -->
                <div class="exec-health-pillars-grid">
                    ${corePillars.map(p => renderFactorBar(p.name, p.score, p.value, p.weight, p.dataBasis)).join("")}
                </div>
            </div>
        </section>
    `;
}

function renderFactorBar(label, score = 0, valueText = "N/A", weight = null, dataBasis = null) {
    let barColor = "#2ec282";
    const numScore = Number(score) || 0;
    if (numScore <= 0) barColor = "var(--text-muted)";
    else if (numScore < 60) barColor = "#e55661";
    else if (numScore < 75) barColor = "#f59e0b";

    return `
        <div class="exec-factor-card">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
                <div style="display: flex; align-items: center; gap: 6px; min-width: 0;">
                    <span style="color: var(--text-primary); font-weight: 700; font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(label)}</span>
                    ${weight ? `<span style="font-size: 9px; color: var(--text-muted);">(${Math.round(weight * 100)}%)</span>` : ""}
                </div>
                <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                    ${dataBasis ? renderProvenanceBadge(dataBasis) : ""}
                    <span style="color: ${barColor}; font-weight: 800; font-size: 12px; font-family: 'Outfit', sans-serif;">${numScore}<span style="font-size: 9px; color: var(--text-muted);">/100</span></span>
                </div>
            </div>
            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.07); border-radius: 4px; overflow: hidden;">
                <div style="width: ${numScore}%; height: 100%; background: ${barColor}; border-radius: 4px; transition: width 0.3s ease;"></div>
            </div>
            <div style="font-size: 10px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escapeHtml(valueText)}">
                ${escapeHtml(valueText)}
            </div>
        </div>
    `;
}

function renderInvestmentIntelligenceHubHtml(intel) {
    const wc = intel.whatChanged;
    const showGroup = (group) => activeIntelTab === "all" || activeIntelTab === group;

    return `
        <section class="glass-box exec-panel-card" id="exec-intelligence-hub">
            <div class="exec-panel-head">
                <div>
                    <h3 class="exec-panel-title">
                        <i data-lucide="brain-circuit" style="width: 16px; height: 16px; color: var(--accent);"></i>
                        <span>Investment Intelligence Hub</span>
                        <span class="exec-count-pill">7 Executive Diagnostics · ${escapeHtml(intel.periodLabel)}</span>
                    </h3>
                    <p class="exec-panel-sub">Real-time factual synthesis across Portfolio Tracker, X-Ray, Overlap Engine, and Market EOD feeds</p>
                </div>
                <div class="exec-segmented-toggle">
                    <button type="button" class="${activeIntelTab === "all" ? "active" : ""}" onclick="window.setExecutiveIntelTab && window.setExecutiveIntelTab('all')">All 7</button>
                    <button type="button" class="${activeIntelTab === "changes" ? "active" : ""}" onclick="window.setExecutiveIntelTab && window.setExecutiveIntelTab('changes')">Changes</button>
                    <button type="button" class="${activeIntelTab === "performance" ? "active" : ""}" onclick="window.setExecutiveIntelTab && window.setExecutiveIntelTab('performance')">Winners &amp; Laggards</button>
                    <button type="button" class="${activeIntelTab === "risks" ? "active" : ""}" onclick="window.setExecutiveIntelTab && window.setExecutiveIntelTab('risks')">Risks &amp; Overlap</button>
                </div>
            </div>

            <div class="exec-intel-grid">
                <!-- Q1: What has changed in my portfolio? -->
                ${showGroup("changes") ? `
                    <article class="exec-intel-card">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num">01</span>
                            <h4>What has changed in my portfolio?</h4>
                            ${renderProvenanceBadge(wc.provenance)}
                        </div>
                        <div class="exec-intel-stat-line">
                            <span>Session Net Impact (${escapeHtml(wc.sessionDate)}):</span>
                            <strong style="color: ${wc.netReturnPct >= 0 ? "#2ec282" : "#e55661"};">${fmtPct(wc.netReturnPct)} (${fmtZar(wc.netImpactZar, true)})</strong>
                        </div>
                        <div class="exec-intel-list">
                            ${(wc.highlights || []).map(h => `
                                <div class="exec-intel-row">
                                    <span class="exec-mini-tag">${escapeHtml(h.badge)}</span>
                                    <div>
                                        <div class="exec-intel-row-title">${escapeHtml(h.title)}</div>
                                        <div class="exec-intel-row-desc">${escapeHtml(h.description)}</div>
                                    </div>
                                </div>
                            `).join("")}
                        </div>
                    </article>
                ` : ""}

                <!-- Q2: Which ETFs are outperforming? -->
                ${showGroup("performance") ? `
                    <article class="exec-intel-card">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num" style="background: rgba(46, 194, 130,0.18); color:#2ec282;">02</span>
                            <h4>Which ETFs are outperforming?</h4>
                            ${renderProvenanceBadge(intel.outperformers[0]?.provenance || "HISTORICAL")}
                        </div>
                        <div class="exec-intel-list">
                            ${intel.outperformers.length > 0 ? intel.outperformers.map(e => `
                                <div class="exec-intel-etf-row clickable" onclick="window.inspectEtfFromDashboard && window.inspectEtfFromDashboard('${escapeHtml(e.ticker)}')">
                                    <div>
                                        <strong style="color: var(--accent);">${escapeHtml(e.ticker)}</strong>
                                        <span class="exec-intel-muted"> · ${escapeHtml(e.name)} (${e.weightPct}%)</span>
                                    </div>
                                    <div style="text-align: right; white-space: nowrap;">
                                        <strong style="color: ${e.returnPct >= 0 ? "#2ec282" : "#e55661"};">${fmtPct(e.returnPct)}</strong>
                                        <div class="exec-intel-muted">${e.contributionBps >= 0 ? "+" : ""}${e.contributionBps} bps contr.</div>
                                    </div>
                                </div>
                            `).join("") : `<div class="exec-intel-empty">No outperformers computed for this period.</div>`}
                        </div>
                    </article>
                ` : ""}

                <!-- Q3: Which ETFs are underperforming? -->
                ${showGroup("performance") ? `
                    <article class="exec-intel-card">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num" style="background: rgba(229, 86, 97,0.18); color:#e55661;">03</span>
                            <h4>Which ETFs are underperforming?</h4>
                            ${renderProvenanceBadge(intel.underperformers[0]?.provenance || "HISTORICAL")}
                        </div>
                        <div class="exec-intel-list">
                            ${intel.underperformers.length > 0 ? intel.underperformers.map(e => `
                                <div class="exec-intel-etf-row clickable" onclick="window.inspectEtfFromDashboard && window.inspectEtfFromDashboard('${escapeHtml(e.ticker)}')">
                                    <div>
                                        <strong style="color: #e55661;">${escapeHtml(e.ticker)}</strong>
                                        <span class="exec-intel-muted"> · ${escapeHtml(e.name)} (${e.weightPct}%)</span>
                                    </div>
                                    <div style="text-align: right; white-space: nowrap;">
                                        <strong style="color: ${e.returnPct >= 0 ? "#f59e0b" : "#e55661"};">${fmtPct(e.returnPct)}</strong>
                                        <div class="exec-intel-muted">${fmtPct(e.vsPortfolio)} vs port.</div>
                                    </div>
                                </div>
                            `).join("") : `<div class="exec-intel-empty">All holdings performed in line with or above the portfolio average.</div>`}
                        </div>
                    </article>
                ` : ""}

                <!-- Q4: Where is my portfolio overexposed? -->
                ${showGroup("risks") ? `
                    <article class="exec-intel-card">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num" style="background: rgba(245,158,11,0.18); color:#f59e0b;">04</span>
                            <h4>Where is my portfolio overexposed?</h4>
                            ${renderProvenanceBadge(intel.overexposures[0]?.provenance || "ESTIMATE")}
                        </div>
                        <div class="exec-intel-list">
                            ${intel.overexposures.length > 0 ? intel.overexposures.map(ex => `
                                <div class="exec-intel-row clickable" onclick="window.switchTabTo && window.switchTabTo('${escapeHtml(ex.actionTab)}')">
                                    <span class="exec-mini-tag ${ex.severity === "high" ? "danger" : "warn"}">${escapeHtml(ex.category)}</span>
                                    <div style="flex:1;">
                                        <div class="exec-intel-row-title">${escapeHtml(ex.label)} — ${ex.exposurePct}% <span class="exec-intel-muted">(limit ${ex.threshold})</span></div>
                                        <div class="exec-intel-row-desc">${escapeHtml(ex.detail)}</div>
                                    </div>
                                </div>
                            `).join("") : `<div class="exec-intel-empty ok">No single-stock, ETF, sector, or currency overexposure thresholds breached.</div>`}
                        </div>
                    </article>
                ` : ""}

                <!-- Q5: Which funds have excessive underlying overlap? -->
                ${showGroup("risks") ? `
                    <article class="exec-intel-card">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num" style="background: rgba(212, 168, 75,0.18); color:#e2bc69;">05</span>
                            <h4>Which funds have excessive underlying overlap?</h4>
                            ${renderProvenanceBadge("HISTORICAL")}
                        </div>
                        <div class="exec-intel-list">
                            ${intel.excessiveOverlap.length > 0 ? intel.excessiveOverlap.slice(0, 4).map(ov => `
                                <div class="exec-intel-row clickable" onclick="window.switchTabTo && window.switchTabTo('overlap')">
                                    <span class="exec-mini-tag ${ov.severity === "high" ? "danger" : "warn"}">${ov.overlapPct}%</span>
                                    <div style="flex:1;">
                                        <div class="exec-intel-row-title">${escapeHtml(ov.pair)} <span class="exec-intel-muted">(TER spread: ${ov.feeSpreadBps} bps)</span></div>
                                        <div class="exec-intel-row-desc">${escapeHtml(ov.recommendation)}</div>
                                    </div>
                                </div>
                            `).join("") : `<div class="exec-intel-empty ok">No ETF pair exceeds the 25% constituent overlap threshold.</div>`}
                        </div>
                    </article>
                ` : ""}

                <!-- Q6: What are the biggest portfolio risks? -->
                ${showGroup("risks") ? `
                    <article class="exec-intel-card">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num" style="background: rgba(229, 86, 97,0.18); color:#e55661;">06</span>
                            <h4>What are the biggest portfolio risks?</h4>
                            ${renderProvenanceBadge(intel.biggestRisks[0]?.provenance || "HISTORICAL")}
                        </div>
                        <div class="exec-intel-list">
                            ${intel.biggestRisks.length > 0 ? intel.biggestRisks.map(rk => `
                                <div class="exec-intel-row clickable" onclick="window.switchTabTo && window.switchTabTo('${escapeHtml(rk.actionTab)}')">
                                    <span class="exec-mini-tag ${rk.severity === "high" ? "danger" : "warn"}">${rk.severity.toUpperCase()}</span>
                                    <div style="flex:1;">
                                        <div class="exec-intel-row-title">${escapeHtml(rk.title)}</div>
                                        <div class="exec-intel-row-desc">${escapeHtml(rk.detail)}</div>
                                    </div>
                                </div>
                            `).join("") : `<div class="exec-intel-empty ok">Portfolio volatility, drawdown, and concentration sit inside balanced thresholds.</div>`}
                        </div>
                    </article>
                ` : ""}

                <!-- Q7: What should I investigate? -->
                ${showGroup("changes") || showGroup("risks") ? `
                    <article class="exec-intel-card exec-intel-investigate">
                        <div class="exec-intel-q-head">
                            <span class="exec-intel-q-num" style="background: rgba(212, 168, 75,0.18); color: var(--accent);">07</span>
                            <h4>What should I investigate next?</h4>
                            ${renderProvenanceBadge("HISTORICAL")}
                        </div>
                        <div class="exec-intel-list">
                            ${intel.investigateNext.map(item => `
                                <div class="exec-intel-row">
                                    <span class="exec-mini-tag ${item.priority === "HIGH" ? "danger" : (item.priority === "MEDIUM" ? "warn" : "")}">${item.priority}</span>
                                    <div style="flex:1;">
                                        <div class="exec-intel-row-title">${escapeHtml(item.title)}</div>
                                        <div class="exec-intel-row-desc">${escapeHtml(item.detail)}</div>
                                        <div style="margin-top: 6px;">
                                            <button type="button" class="exec-mini-btn accent" onclick="window.handleExecutiveIntelAction && window.handleExecutiveIntelAction('${escapeHtml(item.actionTab || "")}', '${escapeHtml(item.actionModal || "")}', '${escapeHtml(item.ticker || "")}')">
                                                ${escapeHtml(item.actionLabel)} →
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            `).join("")}
                        </div>
                    </article>
                ` : ""}
            </div>
        </section>
    `;
}

function renderAnalyticsChartsWidgetHtml(execMetrics) {
    const monthlyProv = execMetrics.series.isHistorical ? "HISTORICAL" : "ESTIMATE";
    const hasReceivedDivs = Object.keys(execMetrics.dividends.receivedByMonth || {}).length > 0;

    return `
        <section class="exec-analytics-charts-section" id="exec-analytics-charts">
            <!-- Row 1: Asset Allocation + Sector Exposure + Currency Exposure -->
            <div class="exec-charts-3col">
                <div class="glass-box exec-chart-card">
                    <div class="exec-chart-card-head">
                        <div>
                            <h4>Asset Allocation</h4>
                            <span>Current portfolio weight mix</span>
                        </div>
                        ${renderProvenanceBadge("HISTORICAL")}
                    </div>
                    <div class="exec-chart-canvas-wrap" style="height: 220px;">
                        <canvas id="execAssetAllocChart"></canvas>
                    </div>
                </div>

                <div class="glass-box exec-chart-card">
                    <div class="exec-chart-card-head">
                        <div>
                            <h4>Sector Exposure</h4>
                            <span>Look-through sector tilts</span>
                        </div>
                        ${renderProvenanceBadge("ESTIMATE")}
                    </div>
                    <div class="exec-chart-canvas-wrap" style="height: 220px;">
                        <canvas id="execSectorExposureChart"></canvas>
                    </div>
                </div>

                <div class="glass-box exec-chart-card">
                    <div class="exec-chart-card-head">
                        <div>
                            <h4>Currency Exposure</h4>
                            <span>ZAR vs Hard-Currency look-through</span>
                        </div>
                        ${renderProvenanceBadge("ESTIMATE")}
                    </div>
                    <div class="exec-chart-canvas-wrap" style="height: 220px;">
                        <canvas id="execCurrencyExposureChart"></canvas>
                    </div>
                </div>
            </div>

            <!-- Row 2: Monthly Returns + Dividend Income -->
            <div class="exec-charts-2col">
                <div class="glass-box exec-chart-card">
                    <div class="exec-chart-card-head">
                        <div>
                            <h4>Monthly Returns (${escapeHtml(execMetrics.periodLabel)})</h4>
                            <span>Calendar month-by-month portfolio return %</span>
                        </div>
                        ${renderProvenanceBadge(monthlyProv)}
                    </div>
                    <div class="exec-chart-canvas-wrap" style="height: 230px;">
                        <canvas id="execMonthlyReturnsChart"></canvas>
                    </div>
                </div>

                <div class="glass-box exec-chart-card">
                    <div class="exec-chart-card-head">
                        <div>
                            <h4>Dividend Income Schedule</h4>
                            <span>${hasReceivedDivs ? "Historical received payouts &amp; 12-month forward projection" : "Projected 12-month distribution calendar (log payouts in Tracker for actuals)"}</span>
                        </div>
                        <div style="display:flex; gap:4px;">
                            ${hasReceivedDivs ? renderProvenanceBadge("HISTORICAL") : ""}
                            ${renderProvenanceBadge("ESTIMATE")}
                        </div>
                    </div>
                    <div class="exec-chart-canvas-wrap" style="height: 230px;">
                        <canvas id="execDividendIncomeChart"></canvas>
                    </div>
                </div>
            </div>
        </section>
    `;
}

function renderPortfolioAlertsWidgetHtml(alerts) {
    const filtered = activeAlertFilter === "all"
        ? alerts
        : alerts.filter(a => a.severity === activeAlertFilter);
    const critCount = alerts.filter(a => a.severity === "critical").length;
    const warnCount = alerts.filter(a => a.severity === "warning").length;

    return `
        <section id="cmd-portfolio-alerts-card" class="glass-box exec-panel-card">
            <div class="exec-panel-head">
                <div>
                    <h3 class="exec-panel-title">
                        <i data-lucide="bell-ring" style="width: 16px; height: 16px; color: #f59e0b;"></i>
                        <span>Portfolio Alerts Panel</span>
                        <span class="exec-count-pill" style="color: ${critCount > 0 ? "#e55661" : "#f59e0b"}; border-color: ${critCount > 0 ? "rgba(229, 86, 97,0.35)" : "rgba(245,158,11,0.35)"}; background: ${critCount > 0 ? "rgba(229, 86, 97,0.12)" : "rgba(245,158,11,0.12)"};">
                            ${alerts.length} Active${critCount > 0 ? ` · ${critCount} Critical` : ""}
                        </span>
                    </h3>
                    <p class="exec-panel-sub">Real-time threshold breaches, drift warnings, overlap flags, and distribution notices</p>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <div class="exec-segmented-toggle">
                        <button type="button" class="${activeAlertFilter === "all" ? "active" : ""}" onclick="window.setExecutiveAlertFilter && window.setExecutiveAlertFilter('all')">All (${alerts.length})</button>
                        <button type="button" class="${activeAlertFilter === "critical" ? "active" : ""}" onclick="window.setExecutiveAlertFilter && window.setExecutiveAlertFilter('critical')">Critical (${critCount})</button>
                        <button type="button" class="${activeAlertFilter === "warning" ? "active" : ""}" onclick="window.setExecutiveAlertFilter && window.setExecutiveAlertFilter('warning')">Warning (${warnCount})</button>
                    </div>
                    <button type="button" class="exec-mini-btn accent" onclick="window.openAlertsModal && window.openAlertsModal()">
                        + Manage / Create Alert
                    </button>
                </div>
            </div>

            <div class="exec-alerts-list">
                ${filtered.length > 0 ? filtered.map(a => {
                    const sevCol = a.severity === "critical" ? "#e55661" : (a.severity === "warning" ? "#f59e0b" : "#38bdf8");
                    return `
                        <div class="exec-alert-row" style="border-left-color: ${sevCol};">
                            <div style="flex: 1; min-width: 220px;">
                                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-bottom: 3px;">
                                    <span style="font-size: 9px; font-weight: 800; color: ${sevCol}; background: ${sevCol}18; padding: 1px 6px; border-radius: 4px; text-transform: uppercase;">${escapeHtml(a.category)}</span>
                                    <strong style="font-size: 12px; color: var(--text-primary);">${escapeHtml(a.title)}</strong>
                                    ${renderProvenanceBadge(a.provenance)}
                                </div>
                                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.4;">${escapeHtml(a.message)}</div>
                            </div>
                            <button type="button" class="exec-mini-btn" onclick="window.handleExecutiveIntelAction && window.handleExecutiveIntelAction('${escapeHtml(a.actionTab || "")}', '${escapeHtml(a.actionModal || "")}', '')">
                                ${escapeHtml(a.actionLabel || "Inspect")} →
                            </button>
                        </div>
                    `;
                }).join("") : `
                    <div class="exec-intel-empty ok">No ${activeAlertFilter === "all" ? "" : activeAlertFilter + " "}alerts triggered. Your portfolio is operating within configured thresholds.</div>
                `}
            </div>
        </section>
    `;
}

function getComparablePortfolioPool(summaryData) {
    const userItems = (summaryData?.portfolios || []).map(p => ({
        id: String(p.id),
        name: p.name,
        isReference: false,
        isTfsa: p.isTfsa,
        currentValueZar: p.currentValueZar,
        netYieldPct: p.netYieldPct,
        allocations: p.allocations,
        health: p.health
    }));
    return [...userItems, ...REFERENCE_MODEL_PORTFOLIOS];
}

function renderMultiPortfolioCompareWidgetHtml(summaryData, allEtfs) {
    const pool = getComparablePortfolioPool(summaryData);

    // Initialize default selection (active portfolio + second user portfolio or first reference portfolio)
    if (!Array.isArray(selectedCompareIds) || selectedCompareIds.length === 0) {
        const activeId = String(summaryData?.activeSummary?.id || pool[0]?.id || "");
        const second = pool.find(p => p.id !== activeId);
        selectedCompareIds = [activeId, second?.id].filter(Boolean);
    } else {
        // Keep only ids that still exist in pool
        const validSet = new Set(pool.map(p => p.id));
        selectedCompareIds = selectedCompareIds.filter(id => validSet.has(id));
        if (selectedCompareIds.length === 0 && pool.length > 0) {
            selectedCompareIds = pool.slice(0, Math.min(2, pool.length)).map(p => p.id);
        }
    }

    const selectedItems = pool.filter(p => selectedCompareIds.includes(p.id));
    const cmp = computeMultiPortfolioComparison(selectedItems, allEtfs, activeReportingPeriod);

    return `
        <section class="glass-box exec-panel-card" id="exec-multi-compare-widget">
            <div class="exec-panel-head">
                <div>
                    <h3 class="exec-panel-title">
                        <i data-lucide="git-compare" style="width: 16px; height: 16px; color: #d4a84b;"></i>
                        <span>Multi-Portfolio Performance Comparison</span>
                        <span class="exec-count-pill">${selectedItems.length} Selected · ${escapeHtml(cmp.periodLabel)}</span>
                    </h3>
                    <p class="exec-panel-sub">Select two or more portfolios or reference strategies to compare trajectories, risk-adjusted returns, fees &amp; health</p>
                </div>
                <button type="button" class="exec-mini-btn" onclick="window.switchTabTo && window.switchTabTo('portfolios')">
                    + Create Strategy in Builder
                </button>
            </div>

            <!-- Portfolio Selector Chips -->
            <div class="exec-compare-chips">
                ${pool.map(p => {
                    const checked = selectedCompareIds.includes(p.id);
                    const safeId = escapeHtml(p.id);
                    return `
                        <label class="exec-compare-chip ${checked ? "active" : ""} ${p.isReference ? "ref" : ""}">
                            <input type="checkbox" ${checked ? "checked" : ""} onchange="window.toggleExecutiveComparePortfolio && window.toggleExecutiveComparePortfolio('${safeId}')">
                            <span>${escapeHtml(p.name)}</span>
                        </label>
                    `;
                }).join("")}
            </div>

            <!-- Comparison Chart -->
            <div style="position: relative; height: 260px; width: 100%; margin: 12px 0;">
                <canvas id="execMultiCompareChart"></canvas>
            </div>

            <!-- Side-by-Side Executive Comparison Table -->
            <div style="overflow-x: auto;">
                <table class="exec-table">
                    <thead>
                        <tr>
                            <th>Portfolio</th>
                            <th style="text-align:right;">Period Return</th>
                            <th style="text-align:right;">CAGR</th>
                            <th style="text-align:right;">Volatility</th>
                            <th style="text-align:right;">Sharpe</th>
                            <th style="text-align:right;">Max DD</th>
                            <th style="text-align:right;">Weighted TER</th>
                            <th style="text-align:right;">Net Yield</th>
                            <th style="text-align:center;">Health</th>
                            <th style="text-align:center;">Basis</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${cmp.rows.map(r => `
                            <tr>
                                <td>
                                    <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${r.color}; margin-right:6px;"></span>
                                    <strong style="color: var(--text-primary);">${escapeHtml(r.name)}</strong>
                                    ${r.isTfsa ? `<span class="exec-mini-tag" style="margin-left:5px;">TFSA</span>` : ""}
                                </td>
                                <td style="text-align:right; font-weight:700; color:${r.periodReturnPct >= 0 ? "#2ec282" : "#e55661"};">${fmtPct(r.periodReturnPct)}</td>
                                <td style="text-align:right; font-weight:700; color:${r.cagrPct >= 0 ? "#2ec282" : "#e55661"};">${fmtPct(r.cagrPct)}</td>
                                <td style="text-align:right;">${r.annualVolatilityPct.toFixed(2)}%</td>
                                <td style="text-align:right; font-weight:700; color:${r.sharpeRatio >= 0.5 ? "#2ec282" : "#f59e0b"};">${r.sharpeRatio.toFixed(2)}</td>
                                <td style="text-align:right; color:#e55661;">${r.maxDrawdownPct.toFixed(2)}%</td>
                                <td style="text-align:right;">${r.weightedTerPct.toFixed(2)}%</td>
                                <td style="text-align:right; color:#f59e0b;">${r.netYieldPct.toFixed(2)}%</td>
                                <td style="text-align:center;"><strong style="color: var(--accent);">${r.healthScore}/100</strong> (${r.letterGrade})</td>
                                <td style="text-align:center;">${renderProvenanceBadge(r.provenance)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </section>
    `;
}

function renderPortfolioMatrixWidgetHtml(summaryData) {
    const totals = summaryData.totals;
    const portfolios = summaryData.portfolios;
    const fmtRet = (val) => {
        const num = Number(val || 0);
        const col = num > 0 ? "#2ec282" : (num < 0 ? "#e55661" : "var(--text-muted)");
        return `<span style="color:${col}; font-weight:700;">${num > 0 ? "+" : ""}${num.toFixed(2)}%</span>`;
    };

    return `
        <section class="glass-box exec-panel-card" id="cmd-portfolio-executive-root">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <i data-lucide="layers" style="width: 16px; height: 16px; color: var(--accent);"></i>
                    <h3 style="margin: 0; font-size: 13px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                        Per-Portfolio Executive Breakdown
                    </h3>
                    <span class="exec-count-pill">
                        ${totals.count} ${totals.count === 1 ? "Portfolio" : "Portfolios"}
                    </span>
                    <button type="button" onclick="window.toggleAllCommandBreakdowns && window.toggleAllCommandBreakdowns()" class="exec-mini-btn">
                        ${(typeof window !== "undefined" && window._cmdExpandedPortfolios && window._cmdExpandedPortfolios.size > 0) ? "Collapse Breakdowns ▲" : "Expand All Breakdowns ▼"}
                    </button>
                </div>
                <div style="font-size: 11px; color: var(--text-secondary); display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <span>Combined Value: <strong style="color: var(--text-primary);">${fmtZar(totals.currentValueZar)}</strong></span>
                    ${totals.availableCash > 0 ? `<span>Cash: <strong style="color: #38bdf8;">${fmtZar(totals.availableCash)}</strong></span>` : ""}
                    <span>Est. Net Income: <strong style="color: #f59e0b;">${fmtZar(totals.annualNetIncomeZar)}/yr</strong></span>
                </div>
            </div>

            <div style="overflow-x: auto;">
                <table class="exec-table">
                    <thead>
                        <tr>
                            <th>Portfolio</th>
                            <th style="text-align: right;">Current Value</th>
                            <th style="text-align: right;">Unrealised P&amp;L</th>
                            <th style="text-align: right;">1D</th>
                            <th style="text-align: right;">1W</th>
                            <th style="text-align: right;">1M</th>
                            <th style="text-align: right;">YTD</th>
                            <th style="text-align: right;">Net Yield / Income</th>
                            <th style="text-align: center;">Cost / Reg 28</th>
                            <th style="text-align: center;">Health</th>
                            <th style="text-align: right;">Quick Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${portfolios.map(p => {
                            const pGainCol = p.unrealizedGainZar > 0 ? "#2ec282" : (p.unrealizedGainZar < 0 ? "#e55661" : "var(--text-muted)");
                            const rowBg = p.isActive ? "rgba(212, 168, 75, 0.06)" : "transparent";
                            const safePid = String(p.id).replace(/'/g, "\\'");
                            const isExpanded = (typeof window !== "undefined" && window._cmdExpandedPortfolios && window._cmdExpandedPortfolios.has(String(p.id)));
                            const constituents = Array.isArray(p.constituentBreakdown) ? p.constituentBreakdown : [];
                            return `
                                <tr onclick="window.selectCommandPortfolio && window.selectCommandPortfolio('${safePid}')" style="background: ${rowBg}; cursor: pointer;">
                                    <td>
                                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                            <span style="font-weight: 800; color: ${p.isActive ? "var(--accent)" : "var(--text-primary)"};">${escapeHtml(p.name)}</span>
                                            <span style="font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: ${p.isTfsa ? "rgba(46, 194, 130,0.14)" : "rgba(56,189,248,0.1)"}; color: ${p.isTfsa ? "#2ec282" : "#38bdf8"};">${p.isTfsa ? "TFSA" : "STD"}</span>
                                            ${p.isActive ? `<span style="font-size: 8.5px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: rgba(212, 168, 75,0.18); color: var(--accent);">ACTIVE</span>` : ""}
                                        </div>
                                        <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 2px;">${p.constituentCount} ETFs · ${p.effectiveBets} eff. bets</div>
                                    </td>
                                    <td style="text-align: right;">
                                        <div style="font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif;">${fmtZar(p.currentValueZar)}</div>
                                        <div style="font-size: 9.5px; color: var(--text-muted);">
                                            ${p.hasTrackedCapital ? `Cost: ${fmtZar(p.costBasis)}` : (p.isModeled ? "Modeled (R1M base)" : "Strategy Only")}
                                        </div>
                                    </td>
                                    <td style="text-align: right;">
                                        ${(p.hasTrackedCapital || p.isModeled) ? `
                                            <div style="font-weight: 700; color: ${pGainCol};">${fmtZar(p.unrealizedGainZar, true)}</div>
                                            <div style="font-size: 9.5px; color: ${pGainCol};">${fmtPct(p.unrealizedGainPct)}</div>
                                        ` : `<span style="color: var(--text-muted);">—</span>`}
                                    </td>
                                    <td style="text-align: right;">${fmtRet(p.ret1d)}</td>
                                    <td style="text-align: right;">${fmtRet(p.ret1w)}</td>
                                    <td style="text-align: right;">${fmtRet(p.ret1m)}</td>
                                    <td style="text-align: right;">${fmtRet(p.retYtd)}</td>
                                    <td style="text-align: right;">
                                        <div style="font-weight: 700; color: #f59e0b;">${p.netYieldPct}% net</div>
                                        <div style="font-size: 9.5px; color: var(--text-muted);">${p.holdingsMarketValue > 0 ? `${fmtZar(p.annualNetIncomeZar)}/yr` : (p.isTfsa ? "0% DWT" : "20% DWT")}</div>
                                    </td>
                                    <td style="text-align: center;">
                                        <div style="font-weight: 700; color: var(--text-secondary);">${p.weightedTerPct}% TER</div>
                                        <div style="font-size: 9px; font-weight: 700; color: ${p.reg28Compliant ? "#2ec282" : "#f59e0b"};">${p.reg28Compliant ? "✓ Reg 28" : "⚠ Non-Reg 28"}</div>
                                    </td>
                                    <td style="text-align: center;">
                                        <button type="button" onclick="event.stopPropagation(); window.openHealthScoreModal && window.openHealthScoreModal('${safePid}')" class="exec-mini-btn accent">
                                            ${p.health.overallScore}/100 · ${p.health.letterGrade}
                                        </button>
                                    </td>
                                    <td style="text-align: right; white-space: nowrap;">
                                        <button type="button" onclick="event.stopPropagation(); window.toggleCommandPortfolioBreakdown && window.toggleCommandPortfolioBreakdown('${safePid}')" class="exec-mini-btn ${isExpanded ? "accent" : ""}">${isExpanded ? "Hide ▲" : "Holdings ▼"}</button>
                                        <button type="button" onclick="event.stopPropagation(); window.switchTabTo && window.switchTabTo('tracker', '?portfolio=' + encodeURIComponent('${safePid}'))" class="exec-mini-btn">Tracker</button>
                                        <button type="button" onclick="event.stopPropagation(); window.openPortfolioDoctorForId && window.openPortfolioDoctorForId('${safePid}')" class="exec-mini-btn">Doctor</button>
                                        <button type="button" onclick="event.stopPropagation(); window.openStressTestForId && window.openStressTestForId('${safePid}')" class="exec-mini-btn danger">Stress</button>
                                    </td>
                                </tr>
                                ${isExpanded ? `
                                    <tr style="background: rgba(0,0,0,0.28);">
                                        <td colspan="11" style="padding: 10px 14px;">
                                            ${constituents.length > 0 ? `
                                                <div style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 6px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                                                    <span>Constituent Breakdown — ${escapeHtml(p.name)} (${constituents.length} holdings)</span>
                                                    <span style="color: var(--text-muted); font-weight: 600; text-transform: none;">Offshore: ${p.offshorePct}% (Max 45%) • Equity: ${p.equityPct}% (Max 75%)</span>
                                                </div>
                                                <table class="exec-table compact">
                                                    <thead>
                                                        <tr>
                                                            <th>Ticker</th>
                                                            <th>Fund Name</th>
                                                            <th>Asset Class</th>
                                                            <th style="text-align: right;">Weight</th>
                                                            <th style="text-align: right;">Value</th>
                                                            <th style="text-align: right;">1D</th>
                                                            <th style="text-align: right;">1M</th>
                                                            <th style="text-align: right;">YTD</th>
                                                            <th style="text-align: right;">TER</th>
                                                            <th style="text-align: right;">Net Yield</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        ${constituents.map(c => `
                                                            <tr class="clickable" onclick="window.inspectEtfFromDashboard && window.inspectEtfFromDashboard('${escapeHtml(c.ticker)}')">
                                                                <td style="font-weight: 800; color: var(--accent);">${escapeHtml(c.ticker)}</td>
                                                                <td>${escapeHtml(c.name)} <span style="color: var(--text-muted); font-size: 9.5px;">(${escapeHtml(c.issuer)})</span></td>
                                                                <td style="color: var(--text-secondary);">${escapeHtml(c.assetClass)} · ${escapeHtml(c.geography)}</td>
                                                                <td style="text-align: right; font-weight: 700;">${c.weightPct.toFixed(1)}%</td>
                                                                <td style="text-align: right; font-weight: 700;">${c.valueZar > 0 ? fmtZar(c.valueZar) : "—"}</td>
                                                                <td style="text-align: right;">${fmtRet(c.r1d)}</td>
                                                                <td style="text-align: right;">${fmtRet(c.r1m)}</td>
                                                                <td style="text-align: right;">${fmtRet(c.rYtd)}</td>
                                                                <td style="text-align: right;">${c.ter.toFixed(2)}%</td>
                                                                <td style="text-align: right; color: #f59e0b;">${c.netYieldPct.toFixed(2)}%</td>
                                                            </tr>
                                                        `).join("")}
                                                    </tbody>
                                                </table>
                                            ` : `<div style="font-size: 11px; color: var(--text-muted); padding: 6px 0;">No constituents assigned yet. Open <strong>Portfolio Builder</strong> or <strong>Portfolio Tracker</strong> to add ETFs.</div>`}
                                        </td>
                                    </tr>
                                ` : ""}
                            `;
                        }).join("")}
                    </tbody>
                    ${portfolios.length > 1 ? `
                        <tfoot>
                            <tr style="border-top: 2px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.02); font-weight: 800;">
                                <td style="color: var(--accent);">COMBINED TOTAL (${totals.count})</td>
                                <td style="text-align: right; font-family: 'Outfit', sans-serif;">${fmtZar(totals.currentValueZar)}</td>
                                <td style="text-align: right; color: ${totals.unrealizedGainZar >= 0 ? "#2ec282" : "#e55661"};">${totals.costBasis > 0 ? `${fmtZar(totals.unrealizedGainZar, true)} (${fmtPct(totals.unrealizedGainPct)})` : "—"}</td>
                                <td style="text-align: right;">${fmtRet(totals.ret1d)}</td>
                                <td style="text-align: right;">${fmtRet(totals.ret1w)}</td>
                                <td style="text-align: right;">${fmtRet(totals.ret1m)}</td>
                                <td style="text-align: right;">${fmtRet(totals.retYtd)}</td>
                                <td style="text-align: right; color: #f59e0b;">${fmtZar(totals.annualNetIncomeZar)}/yr</td>
                                <td style="text-align: center; color: var(--text-muted); font-size: 10px;">Weighted Avg</td>
                                <td style="text-align: center; color: var(--accent);">${totals.avgHealthScore}/100</td>
                                <td></td>
                            </tr>
                        </tfoot>
                    ` : ""}
                </table>
            </div>
        </section>
    `;
}

function renderTop10SuiteWidgetHtml() {
    return `
        <div id="executive-top10-suite-container" style="display: flex; flex-direction: column; gap: 12px; width: 100%;">
            <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 12px; flex-wrap: wrap; gap: 10px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <span style="font-size: 11px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">EXECUTIVE REPORTS:</span>
                    <div class="top10-view-mode-group" style="display: inline-flex; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 6px; padding: 2px;">
                        <button type="button" id="btn-top10-view-performance" class="active" onclick="window.switchExecutiveTop10Report && window.switchExecutiveTop10Report('performance')" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border: none; background: var(--accent); color: #000; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="trophy" style="width: 13px; height: 13px;"></i> Top 10 Performance (YTD • 1Y • 3Y • 5Y)
                        </button>
                        <button type="button" id="btn-top10-view-turnover" onclick="window.switchExecutiveTop10Report && window.switchExecutiveTop10Report('turnover')" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border: none; background: transparent; color: var(--text-muted); border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="flame" style="width: 13px; height: 13px;"></i> Top 10 by Value Traded (Monthly Flows)
                        </button>
                    </div>
                </div>
                <span style="font-size: 10.5px; color: var(--text-secondary);"><span id="top10-view-mode-hint">Showing historical performance returns across YTD, 1Y, 3Y, and 5Y horizons</span></span>
            </div>
            <div id="panel-top10-performance" style="display: block; width: 100%;">${renderTop10ReportHtml()}</div>
            <div id="panel-top10-turnover" style="display: none; width: 100%;">${renderMonthlyValueTradedReportHtml()}</div>
        </div>
    `;
}

function renderQuickActionsDockHtml(portfolioValue) {
    return `
        <section class="command-quick-actions glass-box" style="padding: 12px 16px; border-radius: var(--radius-md); border: 1px solid var(--border-color); width: 100%; box-sizing: border-box;">
            <span style="font-size: 11px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; margin-right: 4px; display: flex; align-items: center; gap: 4px;">
                <i data-lucide="zap" style="width: 13px; height: 13px; color: var(--accent);"></i> Workstation:
            </span>
            <button type="button" class="command-action-pill" onclick="window.openOneClickAnalysisModal && window.openOneClickAnalysisModal()" style="background: linear-gradient(135deg, rgba(212, 168, 75, 0.18), rgba(212, 168, 75, 0.18)); border: 1px solid var(--accent); color: #fff; font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="sparkles" style="width: 12px; height: 12px; color: var(--accent);"></i> Analyse Portfolio
            </button>
            <button type="button" class="command-action-pill" onclick="window.switchTabTo && window.switchTabTo('portfolios')" style="background: rgba(46, 194, 130,0.1); border: 1px solid rgba(46, 194, 130,0.3); color: #2ec282; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Portfolio Builder
            </button>
            <button type="button" class="command-action-pill" onclick="window.switchTabTo && window.switchTabTo('tracker')" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="wallet" style="width: 12px; height: 12px;"></i> Portfolio Tracker
            </button>
            <button type="button" class="command-action-pill" onclick="window.switchTabTo && window.switchTabTo('explorer')" style="background: rgba(56,189,248,0.1); border: 1px solid rgba(56,189,248,0.3); color: #38bdf8; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="compass" style="width: 12px; height: 12px;"></i> ETF Explorer
            </button>
            <button type="button" class="command-action-pill" onclick="window.switchTabTo && window.switchTabTo('xray')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="scan-line" style="width: 12px; height: 12px; color: #d4a84b;"></i> X-Ray
            </button>
            <button type="button" class="command-action-pill" onclick="window.switchTabTo && window.switchTabTo('overlap')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="layers" style="width: 12px; height: 12px; color: #e2bc69;"></i> Overlap Engine
            </button>
            <button type="button" class="command-action-pill" onclick="window.openRebalancingModal && window.openRebalancingModal()" style="background: rgba(46, 194, 130,0.08); border: 1px solid rgba(46, 194, 130,0.28); color: #2ec282; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="git-branch" style="width: 12px; height: 12px;"></i> Rebalance
            </button>
            <button type="button" class="command-action-pill" onclick="window.openCostAnalyserModal && window.openCostAnalyserModal(${portfolioValue})" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="percent" style="width: 12px; height: 12px; color: #2ec282;"></i> Fee Drag
            </button>
            <button type="button" class="command-action-pill" onclick="window.openMonteCarloModal && window.openMonteCarloModal({ initialCapital: ${portfolioValue} })" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="dices" style="width: 12px; height: 12px; color: var(--accent);"></i> Monte Carlo
            </button>
            <button type="button" class="command-action-pill" onclick="window.openStressTestModal && window.openStressTestModal()" style="background: rgba(229, 86, 97,0.08); border: 1px solid rgba(229, 86, 97,0.28); color: #e55661; font-size: 11px; font-weight: 700; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="shield-alert" style="width: 12px; height: 12px;"></i> Stress Test
            </button>
            <button type="button" class="command-action-pill" onclick="window.openResearchCopilotModal && window.openResearchCopilotModal()" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.3); color: #e2bc69; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px;">
                <i data-lucide="bot" style="width: 12px; height: 12px;"></i> Research Copilot
            </button>
        </section>
    `;
}

// ─── MAIN DASHBOARD RENDERER ─────────────────────────────────────────────────

export function renderCommandCentreView() {
    const container = document.getElementById("command-centre-panel");
    if (!container) return;

    destroyAllExecutiveCharts();

    try {
        const layout = loadDashboardLayout();
        if (layout.reportingPeriod && REPORTING_PERIODS.some(p => p.id === layout.reportingPeriod)) {
            activeReportingPeriod = layout.reportingPeriod;
        }

        const allEtfs = (typeof window !== "undefined" && window.etfs) || (state && state.etfs) || [];
        const summaryData = computeAllPortfoliosCommandSummary();
        lastSummaryData = summaryData;
        const activeSummary = summaryData.activeSummary;

        const execMetrics = computeExecutivePortfolioMetrics({
            portfolioSummary: activeSummary,
            portfolioRaw: activeSummary._raw,
            transactions: summaryData.txs,
            cashLedger: summaryData.cashLedger,
            dividendRegistry: summaryData.dividendRegistry,
            allEtfs,
            periodId: activeReportingPeriod,
            benchmarks: activeBenchmarks
        });
        lastExecMetrics = execMetrics;

        const intelligence = computeExecutiveIntelligenceInsights(execMetrics, activeSummary, allEtfs);
        const alerts = buildExecutivePortfolioAlerts(execMetrics, intelligence, activeSummary, allEtfs);
        const portfolioValue = execMetrics.kpis.marketValueZar > 0 ? execMetrics.kpis.marketValueZar : 500000;

        // Background hydration of Supabase Tracker data
        hydrateCommandCentreTrackerData();

        // Map widget IDs to rendered HTML strings
        const widgetHtmlMap = {
            kpi_strip:        () => renderExecutiveKpiStripHtml(execMetrics, summaryData),
            primary_charts:   () => renderPrimaryChartWidgetHtml(execMetrics),
            health_score:     () => renderHealthScoreWidgetHtml(execMetrics),
            intelligence_hub: () => renderInvestmentIntelligenceHubHtml(intelligence),
            analytics_charts: () => renderAnalyticsChartsWidgetHtml(execMetrics),
            portfolio_alerts: () => renderPortfolioAlertsWidgetHtml(alerts),
            multi_compare:    () => renderMultiPortfolioCompareWidgetHtml(summaryData, allEtfs),
            portfolio_matrix: () => renderPortfolioMatrixWidgetHtml(summaryData),
            daily_briefing:   () => renderDailyBriefingWidget(summaryData),
            top10_suite:      () => renderTop10SuiteWidgetHtml(),
            quick_actions:    () => renderQuickActionsDockHtml(portfolioValue)
        };

        const renderedWidgets = layout.order
            .filter(id => layout.visible[id] !== false && typeof widgetHtmlMap[id] === "function")
            .map(id => `<div class="exec-widget-slot" data-widget-id="${id}">${widgetHtmlMap[id]()}</div>`)
            .join("");

        container.innerHTML = `
            <div class="command-centre-wrapper exec-dashboard-shell">
                ${renderExecutiveHeaderHtml(summaryData, execMetrics, layout)}
                ${renderedWidgets || `<div class="glass-box" style="padding:32px; text-align:center; color:var(--text-muted);">All dashboard widgets are hidden. Click <strong>Customise</strong> above to enable widgets.</div>`}
            </div>
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // Initialize Top 10 reports if visible
        if (layout.visible.top10_suite !== false) {
            try {
                initTop10Report();
                renderTop10Report();
                initMonthlyValueTradedReport();
            } catch (e) {
                console.warn("[commandCentre] Top 10 report init:", e);
            }
        }

        // Wire benchmark & constituent checkboxes on primary chart
        const bmarkInputs = container.querySelectorAll("input[name='cmd-benchmark']");
        bmarkInputs.forEach(input => {
            input.addEventListener("change", () => {
                const val = input.value;
                if (input.checked) {
                    if (!activeBenchmarks.includes(val)) activeBenchmarks.push(val);
                } else {
                    activeBenchmarks = activeBenchmarks.filter(b => b !== val);
                }
                renderCommandChart();
            });
        });

        const toggleEtfCheckbox = container.querySelector("#cmd-show-all-etfs");
        if (toggleEtfCheckbox) {
            toggleEtfCheckbox.checked = showAllConstituentEtfs;
            toggleEtfCheckbox.addEventListener("change", (e) => {
                showAllConstituentEtfs = e.target.checked;
                renderCommandChart();
            });
        }

        // Render all active Chart.js charts
        if (layout.visible.primary_charts !== false) renderCommandChart();
        if (layout.visible.analytics_charts !== false) renderExecutiveAnalyticsCharts(execMetrics);
        if (layout.visible.multi_compare !== false) renderMultiPortfolioCompareChart(summaryData, allEtfs);
    } catch (renderErr) {
        console.error("[CommandCentre] Render error:", renderErr);
        container.innerHTML = `
            <div style="padding: 30px; text-align: center; background: rgba(229, 86, 97, 0.05); border: 1px solid rgba(229, 86, 97, 0.2); border-radius: 12px; margin: 20px 0;">
                <i data-lucide="alert-triangle" style="width: 36px; height: 36px; color: #e55661; margin-bottom: 12px;"></i>
                <h3 style="color: #e55661; margin: 0 0 8px 0; font-size: 18px;">Executive Dashboard Initialization</h3>
                <p style="color: var(--text-muted); font-size: 13px; max-width: 500px; margin: 0 auto 16px auto;">
                    We encountered an issue preparing the investment intelligence dashboard.
                </p>
                <div style="display: flex; justify-content: center; gap: 10px;">
                    <button type="button" onclick="window.resetCommandPortfolioToDefault()" class="action-btn" style="background: var(--accent); color: #000; font-weight: 700; padding: 8px 16px; border-radius: 8px;">Reset to Core 4-ETF</button>
                    <button type="button" onclick="window.renderCommandCentreView()" class="action-btn" style="background: rgba(255,255,255,0.08); color: var(--text-primary); font-weight: 600; padding: 8px 16px; border-radius: 8px;">Retry</button>
                </div>
            </div>
        `;
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }
}

// ─── CHART RENDERERS (7 INTERACTIVE CHARTS) ──────────────────────────────────

function getChartThemeTokens() {
    const isDark = typeof document === "undefined" || document.documentElement.getAttribute("data-theme") !== "light";
    return {
        isDark,
        textColor: isDark ? "#94a3b8" : "#475569",
        gridColor: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(0, 0, 0, 0.06)",
        tickColor: isDark ? "#64748b" : "#64748b"
    };
}

function renderCommandChart() {
    const canvas = document.getElementById("commandCentreChart");
    if (!canvas || typeof window === "undefined" || !window.Chart || !lastExecMetrics) return;

    if (commandChartInstance) {
        commandChartInstance.destroy();
        commandChartInstance = null;
    }

    try {
        const theme = getChartThemeTokens();
        const allEtfs = window.etfs || state.etfs || [];
        const series = lastExecMetrics.series;
        const labels = series.dates || [];
        const len = labels.length;
        if (len < 2) return;

        const isValueMode = activePrimaryChartMode === "value" && !activeCommandIndexId;
        const baseline = 10000;
        let datasets = [];

        if (isValueMode) {
            datasets = [{
                label: `${lastExecMetrics.portfolioName} Market Value (ZAR)`,
                data: series.valueOverTimeSeries,
                borderColor: "#d4a84b",
                backgroundColor: "rgba(212, 168, 75, 0.12)",
                borderWidth: 2.8,
                fill: true,
                tension: 0.18,
                pointRadius: 0,
                pointHoverRadius: 5
            }];
        } else {
            const allocs = lastSummaryData?.activeSummary?.allocations || getActiveCommandAllocations();
            const tickers = Object.keys(allocs).filter(t => Number(allocs[t]) > 0);
            const etfColors = ["#d4a84b", "#2ec282", "#38bdf8", "#ec4899", "#eab308", "#f97316", "#06b6d4", "#d4a84b"];

            const etfDatasets = showAllConstituentEtfs ? tickers.map((t, idx) => {
                const b = buildBenchmarkSeries(t, allEtfs, len, baseline);
                return {
                    label: `${t} (${Number(allocs[t]).toFixed(0)}%)`,
                    data: b.data,
                    borderColor: etfColors[idx % etfColors.length],
                    borderWidth: 1.5,
                    borderDash: [3, 2],
                    fill: false,
                    tension: 0.15,
                    pointRadius: 0,
                    pointHoverRadius: 4
                };
            }) : [];

            const bmColors = { STX40: "#f59e0b", SYG500: "#f43f5e", STXWDM: "#38bdf8", CPI: "#94a3b8" };
            const bmDashes = { STX40: [6, 4], SYG500: [4, 4], STXWDM: [5, 3], CPI: [2, 3] };
            const benchmarkDatasets = activeBenchmarks.map(key => {
                const b = buildBenchmarkSeries(key, allEtfs, len, baseline);
                return {
                    label: b.label,
                    data: b.data,
                    borderColor: bmColors[key] || "#94a3b8",
                    borderWidth: 2,
                    borderDash: bmDashes[key] || [4, 4],
                    fill: false,
                    tension: 0.15,
                    pointRadius: 0,
                    pointHoverRadius: 4
                };
            });

            if (activeCommandIndexId) {
                const seriesObj = typeof getIndexHistorySeries === "function" ? getIndexHistorySeries(activeCommandIndexId, len) : null;
                const overviewItems = typeof getMarketOverviewData === "function" ? getMarketOverviewData() : [];
                const activeMeta = overviewItems.find(i => i.id === activeCommandIndexId) || { name: activeCommandIndexId.toUpperCase(), symbol: activeCommandIndexId };
                const indexCurve = (seriesObj && Array.isArray(seriesObj.normalizedCurve)) ? seriesObj.normalizedCurve : series.indexedSeries;
                datasets = [
                    {
                        label: `${activeMeta.name} (${activeMeta.symbol})`,
                        data: indexCurve,
                        borderColor: "#d4a84b",
                        backgroundColor: "rgba(212, 168, 75, 0.08)",
                        borderWidth: 3,
                        fill: true,
                        tension: 0.15,
                        pointRadius: 0,
                        pointHoverRadius: 5
                    },
                    {
                        label: lastExecMetrics.portfolioName,
                        data: series.indexedSeries,
                        borderColor: "#2ec282",
                        borderWidth: 2,
                        borderDash: [5, 4],
                        fill: false,
                        tension: 0.15,
                        pointRadius: 0,
                        pointHoverRadius: 4
                    },
                    ...benchmarkDatasets
                ];
            } else {
                datasets = [
                    {
                        label: `${lastExecMetrics.portfolioName} (Total)`,
                        data: series.indexedSeries,
                        borderColor: "#d4a84b",
                        backgroundColor: "rgba(212, 168, 75, 0.06)",
                        borderWidth: 2.8,
                        fill: true,
                        tension: 0.15,
                        pointRadius: 0,
                        pointHoverRadius: 5
                    },
                    ...etfDatasets,
                    ...benchmarkDatasets
                ];
            }
        }

        commandChartInstance = new window.Chart(canvas, {
            type: "line",
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: "index", intersect: false },
                plugins: {
                    legend: {
                        position: "top",
                        align: "end",
                        labels: { color: theme.textColor, boxWidth: 12, font: { family: "Outfit", size: 10.5 }, usePointStyle: true, pointStyle: "line" }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const v = Number(ctx.raw) || 0;
                                if (isValueMode) return `${ctx.dataset.label}: R ${Math.round(v).toLocaleString()}`;
                                const pct = ((v - baseline) / baseline) * 100;
                                return `${ctx.dataset.label}: R ${v.toLocaleString()} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: theme.gridColor },
                        ticks: { color: theme.tickColor, maxTicksLimit: 8, font: { family: "Outfit", size: 10 } }
                    },
                    y: {
                        grid: { color: theme.gridColor },
                        ticks: { color: theme.tickColor, font: { family: "Outfit", size: 10 }, callback: (v) => `R ${Number(v).toLocaleString()}` }
                    }
                }
            }
        });
    } catch (err) {
        console.warn("[CommandCentre] Primary chart warning:", err);
    }
}

function renderExecutiveAnalyticsCharts(execMetrics) {
    if (typeof window === "undefined" || !window.Chart || !execMetrics) return;
    const theme = getChartThemeTokens();

    // 1. Asset Allocation Doughnut
    const assetCanvas = document.getElementById("execAssetAllocChart");
    const assetData = execMetrics.exposures.assetAllocation || [];
    if (assetCanvas && assetData.length > 0) {
        assetChartInstance = new window.Chart(assetCanvas, {
            type: "doughnut",
            data: {
                labels: assetData.map(a => a.label),
                datasets: [{
                    data: assetData.map(a => a.pct),
                    backgroundColor: assetData.map(a => a.color),
                    borderColor: theme.isDark ? "#0b1220" : "#ffffff",
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "62%",
                plugins: {
                    legend: { position: "right", labels: { color: theme.textColor, boxWidth: 10, font: { family: "Outfit", size: 10.5 } } },
                    tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.raw}%` } }
                }
            }
        });
    }

    // 2. Sector Exposure Horizontal Bar
    const sectorCanvas = document.getElementById("execSectorExposureChart");
    const sectorData = (execMetrics.exposures.sectorExposure || []).slice(0, 7);
    if (sectorCanvas && sectorData.length > 0) {
        sectorChartInstance = new window.Chart(sectorCanvas, {
            type: "bar",
            data: {
                labels: sectorData.map(s => s.label),
                datasets: [{
                    label: "Sector Weight (%)",
                    data: sectorData.map(s => s.pct),
                    backgroundColor: sectorData.map(s => s.color),
                    borderRadius: 4
                }]
            },
            options: {
                indexAxis: "y",
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.raw}%` } }
                },
                scales: {
                    x: { grid: { color: theme.gridColor }, ticks: { color: theme.tickColor, font: { size: 10 }, callback: (v) => `${v}%` } },
                    y: { grid: { display: false }, ticks: { color: theme.textColor, font: { family: "Outfit", size: 10 } } }
                }
            }
        });
    }

    // 3. Currency Exposure Doughnut
    const currCanvas = document.getElementById("execCurrencyExposureChart");
    const currData = execMetrics.exposures.currencyExposure || [];
    if (currCanvas && currData.length > 0) {
        currencyChartInstance = new window.Chart(currCanvas, {
            type: "doughnut",
            data: {
                labels: currData.map(c => c.label),
                datasets: [{
                    data: currData.map(c => c.pct),
                    backgroundColor: currData.map(c => c.color),
                    borderColor: theme.isDark ? "#0b1220" : "#ffffff",
                    borderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: "62%",
                plugins: {
                    legend: { position: "right", labels: { color: theme.textColor, boxWidth: 10, font: { family: "Outfit", size: 10.5 } } },
                    tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.raw}%` } }
                }
            }
        });
    }

    // 4. Monthly Returns Bar Chart
    const monthlyCanvas = document.getElementById("execMonthlyReturnsChart");
    const monthlyData = (execMetrics.series.monthlyReturns || []).slice(-24);
    if (monthlyCanvas && monthlyData.length > 0) {
        monthlyChartInstance = new window.Chart(monthlyCanvas, {
            type: "bar",
            data: {
                labels: monthlyData.map(m => m.label),
                datasets: [{
                    label: "Monthly Return (%)",
                    data: monthlyData.map(m => m.returnPct),
                    backgroundColor: monthlyData.map(m => m.returnPct >= 0 ? "rgba(46, 194, 130, 0.8)" : "rgba(229, 86, 97, 0.8)"),
                    borderColor: monthlyData.map(m => m.returnPct >= 0 ? "#2ec282" : "#e55661"),
                    borderWidth: 1,
                    borderRadius: 3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.raw >= 0 ? "+" : ""}${ctx.raw}%` } }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: theme.tickColor, font: { size: 9.5 }, maxRotation: 45 } },
                    y: { grid: { color: theme.gridColor }, ticks: { color: theme.tickColor, font: { size: 10 }, callback: (v) => `${v}%` } }
                }
            }
        });
    }

    // 5. Dividend Income Chart (Projected 12M Calendar + Historical Received Overlay by Month)
    const divCanvas = document.getElementById("execDividendIncomeChart");
    const projMonths = execMetrics.dividends.projectedMonthly || [];
    if (divCanvas && projMonths.length > 0) {
        const receivedByCalendarMonth = new Array(12).fill(0);
        Object.entries(execMetrics.dividends.receivedByMonth || {}).forEach(([ym, amt]) => {
            const m = parseInt(String(ym).slice(5, 7), 10);
            if (m >= 1 && m <= 12) receivedByCalendarMonth[m - 1] += Math.round(amt);
        });
        const hasHist = receivedByCalendarMonth.some(v => v > 0);

        const divDatasets = [
            {
                label: "Projected Net Income (Estimate)",
                data: projMonths.map(m => m.projectedZar),
                backgroundColor: "rgba(245, 158, 11, 0.72)",
                borderColor: "#f59e0b",
                borderWidth: 1,
                borderRadius: 4
            }
        ];
        if (hasHist) {
            divDatasets.unshift({
                label: "Received Dividends (Historical)",
                data: receivedByCalendarMonth,
                backgroundColor: "rgba(46, 194, 130, 0.85)",
                borderColor: "#2ec282",
                borderWidth: 1,
                borderRadius: 4
            });
        }

        dividendChartInstance = new window.Chart(divCanvas, {
            type: "bar",
            data: {
                labels: projMonths.map(m => m.monthName),
                datasets: divDatasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: "top", align: "end", labels: { color: theme.textColor, boxWidth: 10, font: { size: 10 } } },
                    tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: R ${Number(ctx.raw).toLocaleString()}` } }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: theme.tickColor, font: { size: 10 } } },
                    y: { grid: { color: theme.gridColor }, ticks: { color: theme.tickColor, font: { size: 10 }, callback: (v) => `R ${Number(v).toLocaleString()}` } }
                }
            }
        });
    }
}

function renderMultiPortfolioCompareChart(summaryData, allEtfs) {
    const canvas = document.getElementById("execMultiCompareChart");
    if (!canvas || typeof window === "undefined" || !window.Chart) return;
    if (multiCompareChartInstance) {
        multiCompareChartInstance.destroy();
        multiCompareChartInstance = null;
    }

    const pool = getComparablePortfolioPool(summaryData);
    const selectedItems = pool.filter(p => (selectedCompareIds || []).includes(p.id));
    if (selectedItems.length === 0) return;

    const cmp = computeMultiPortfolioComparison(selectedItems, allEtfs, activeReportingPeriod);
    const theme = getChartThemeTokens();

    multiCompareChartInstance = new window.Chart(canvas, {
        type: "line",
        data: {
            labels: cmp.dates,
            datasets: cmp.series.map(s => ({
                label: s.name,
                data: s.data,
                borderColor: s.color,
                borderWidth: s.isReference ? 2 : 2.6,
                borderDash: s.isReference ? [5, 3] : [],
                fill: false,
                tension: 0.16,
                pointRadius: 0,
                pointHoverRadius: 4
            }))
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: "index", intersect: false },
            plugins: {
                legend: { position: "top", align: "end", labels: { color: theme.textColor, boxWidth: 12, font: { family: "Outfit", size: 10.5 } } },
                tooltip: {
                    callbacks: {
                        label: (ctx) => {
                            const v = Number(ctx.raw) || 10000;
                            const pct = ((v - 10000) / 10000) * 100;
                            return `${ctx.dataset.label}: R ${v.toLocaleString()} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`;
                        }
                    }
                }
            },
            scales: {
                x: { grid: { color: theme.gridColor }, ticks: { color: theme.tickColor, maxTicksLimit: 8, font: { size: 10 } } },
                y: { grid: { color: theme.gridColor }, ticks: { color: theme.tickColor, font: { size: 10 }, callback: (v) => `R ${Number(v).toLocaleString()}` } }
            }
        }
    });
}

// ─── DASHBOARD LAYOUT CUSTOMISER MODAL ───────────────────────────────────────

function renderDashboardCustomiserModalHtml(draftLayout) {
    return `
        <div style="display:flex; flex-direction:column; gap:14px;">
            <p style="margin:0; font-size:12px; color:var(--text-secondary);">
                Show, hide, or reorder your Executive Dashboard widgets. Your preferred layout is saved automatically to your profile.
            </p>

            <!-- One-click Presets -->
            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <span style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Presets:</span>
                ${Object.entries(DASHBOARD_LAYOUT_PRESETS).map(([key, p]) => `
                    <button type="button" class="exec-mini-btn" onclick="window.applyExecutiveLayoutPreset && window.applyExecutiveLayoutPreset('${key}')">${escapeHtml(p.name)}</button>
                `).join("")}
            </div>

            <!-- Widget Order & Visibility List -->
            <div id="exec-customiser-list" style="display:flex; flex-direction:column; gap:8px;">
                ${draftLayout.order.map((wid, idx) => {
                    const meta = DASHBOARD_WIDGETS.find(w => w.id === wid);
                    if (!meta) return "";
                    const isVis = draftLayout.visible[wid] !== false;
                    return `
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid ${isVis ? "rgba(212, 168, 75,0.22)" : "var(--border-color)"};">
                            <label style="display:flex; align-items:flex-start; gap:10px; cursor:pointer; flex:1;">
                                <input type="checkbox" ${isVis ? "checked" : ""} onchange="window.toggleDraftWidgetVisibility && window.toggleDraftWidgetVisibility('${wid}', this.checked)" style="margin-top:3px; accent-color:var(--accent);">
                                <div>
                                    <div style="font-size:12.5px; font-weight:700; color:${isVis ? "var(--text-primary)" : "var(--text-muted)"};">${escapeHtml(meta.title)}</div>
                                    <div style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(meta.description)}</div>
                                </div>
                            </label>
                            <div style="display:flex; gap:4px; flex-shrink:0;">
                                <button type="button" class="exec-mini-btn" ${idx === 0 ? "disabled style='opacity:0.35;'" : ""} onclick="window.moveDraftWidget && window.moveDraftWidget('${wid}', -1)" title="Move up">↑</button>
                                <button type="button" class="exec-mini-btn" ${idx === draftLayout.order.length - 1 ? "disabled style='opacity:0.35;'" : ""} onclick="window.moveDraftWidget && window.moveDraftWidget('${wid}', 1)" title="Move down">↓</button>
                            </div>
                        </div>
                    `;
                }).join("")}
            </div>

            <!-- Save / Reset Actions -->
            <div style="display:flex; justify-content:space-between; align-items:center; padding-top:10px; border-top:1px solid var(--border-color); flex-wrap:wrap; gap:8px;">
                <button type="button" class="exec-mini-btn danger" onclick="window.resetExecutiveDashboardLayout && window.resetExecutiveDashboardLayout()">Reset to Default</button>
                <div style="display:flex; gap:8px;">
                    <button type="button" class="exec-mini-btn" onclick="window.closeCommandGlobalModal && window.closeCommandGlobalModal(event)">Cancel</button>
                    <button type="button" class="exec-mini-btn accent" style="padding:7px 16px; font-size:12px;" onclick="window.commitExecutiveDashboardLayout && window.commitExecutiveDashboardLayout()">Save Layout</button>
                </div>
            </div>
        </div>
    `;
}

let _draftLayout = null;

// ─── GLOBAL INTERACTION HANDLERS ─────────────────────────────────────────────

export function updateCommandChartHeader() {
    const titleEl = document.getElementById("cmd-chart-title");
    const subEl = document.getElementById("cmd-chart-subtitle");
    const resetBtn = document.getElementById("cmd-reset-portfolio-chart-btn");
    if (!titleEl || !subEl) return;

    if (activeCommandIndexId) {
        const items = typeof getMarketOverviewData === "function" ? getMarketOverviewData() : [];
        const item = items.find(i => i.id === activeCommandIndexId);
        const name = item ? item.name : activeCommandIndexId.toUpperCase();
        const symbol = item ? item.symbol : "";
        const levelStr = item ? item.levelStr : "";
        const changePct = (item && typeof item.changePct === "number") ? item.changePct : 0;
        const sign = changePct >= 0 ? "+" : "";

        titleEl.innerHTML = `<i data-lucide="trending-up" style="width:16px;height:16px;color:var(--accent);"></i><span>${escapeHtml(name)} (${escapeHtml(symbol)}) Trajectory</span>`;
        subEl.innerHTML = `Current Level: <strong style="color:var(--text-primary);">${escapeHtml(levelStr)}</strong> (<span style="color:${changePct >= 0 ? "#2ec282" : "#e55661"};font-weight:700;">${sign}${changePct.toFixed(2)}%</span>) · Indexed to R10,000`;
        if (resetBtn) resetBtn.style.display = "inline-flex";
    } else {
        const isValue = activePrimaryChartMode === "value";
        titleEl.innerHTML = `<i data-lucide="line-chart" style="width:16px;height:16px;color:var(--accent);"></i><span>${isValue ? "Portfolio Value Over Time (ZAR)" : "Portfolio Performance vs Benchmarks"}</span>`;
        subEl.innerHTML = isValue ? "Estimated portfolio market value trajectory" : "Cumulative return indexed to R10,000 baseline";
        if (resetBtn) resetBtn.style.display = "none";
    }
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

export function selectCommandMarketIndex(indexId) {
    activeCommandIndexId = (activeCommandIndexId === indexId) ? null : indexId;
    if (typeof window !== "undefined") window.activeCommandIndexId = activeCommandIndexId;
    if (state) state.activeCommandIndexId = activeCommandIndexId;

    const gridContainer = document.getElementById("cmd-market-overview-container");
    if (gridContainer) {
        gridContainer.innerHTML = renderMarketOverviewGridHtml();
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }
    updateCommandChartHeader();
    if (document.getElementById("commandCentreChart")) renderCommandChart();
}

export function refreshCommandCentreYtd() {
    if (typeof window !== "undefined" && window.bustBriefingCache) window.bustBriefingCache();
    const allEtfs = (typeof window !== "undefined" && window.etfs) || state.etfs || [];
    if (allEtfs.length === 0) return;
    const cmdPanel = document.getElementById("command-centre-panel");
    if (cmdPanel && !cmdPanel.classList.contains("hide")) {
        renderCommandCentreView();
    }
}

function renderStressTestResults(sim) {
    if (!sim) return `<div style="padding:20px; text-align:center; color:var(--text-muted);">No simulation data available.</div>`;
    if (typeof window !== "undefined") window.activeLastStressSim = sim;

    const returnPct = Number(sim.portfolioReturnPct !== undefined ? sim.portfolioReturnPct : (sim.percentageImpact || 0));
    const isPositive = sim.isPositive !== undefined ? sim.isPositive : (returnPct >= 0);
    const color = isPositive ? "#2ec282" : "#e55661";
    const impactZar = Number(sim.totalImpactZar !== undefined ? sim.totalImpactZar : (sim.netImpactZar || 0));
    const postShockVal = Number(sim.projectedValue !== undefined ? sim.projectedValue : (sim.postShockValue || 0));
    const baseVal = Number(sim.portfolioBaseValue !== undefined ? sim.portfolioBaseValue : (sim.baseValue || 500000));
    const description = sim.description || (sim.scenario && sim.scenario.description) || "Hypothetical macroeconomic shock simulation.";
    const constituents = Array.isArray(sim.constituentImpacts) ? sim.constituentImpacts : [];

    return `
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-bottom:14px;">
            <div style="padding:12px; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid var(--border-color);">
                <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Simulated Impact</span>
                <div style="font-size:20px; font-weight:800; color:${color}; font-family:'Outfit',sans-serif;">${returnPct >= 0 ? "+" : ""}${returnPct.toFixed(1)}%</div>
                <div style="font-size:11px; color:${color}; font-weight:600;">${fmtZar(impactZar, true)}</div>
            </div>
            <div style="padding:12px; background:rgba(0,0,0,0.2); border-radius:6px; border:1px solid var(--border-color);">
                <span style="font-size:10px; color:var(--text-muted); text-transform:uppercase;">Post-Shock Value</span>
                <div style="font-size:20px; font-weight:800; color:var(--text-primary); font-family:'Outfit',sans-serif;">${fmtZar(postShockVal)}</div>
                <div style="font-size:11px; color:var(--text-muted);">From ${fmtZar(baseVal)} base</div>
            </div>
        </div>
        <div style="padding:10px; background:rgba(255,255,255,0.03); border-radius:6px; font-size:11px; color:var(--text-secondary); margin-bottom:12px; line-height:1.4;">
            <strong>Scenario Profile:</strong> ${escapeHtml(description)}
        </div>
        <h5 style="margin:0 0 8px 0; font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Constituent Impact Breakdown</h5>
        <div style="display:flex; flex-direction:column; gap:6px; max-height:220px; overflow-y:auto;">
            ${constituents.map(c => {
                const shock = Number(c.shockPct !== undefined ? c.shockPct : (c.expectedChangePct || 0));
                const zarChange = Number(c.impactZar !== undefined ? c.impactZar : (c.zarValueChange || 0));
                return `
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 8px; background:rgba(0,0,0,0.15); border-radius:4px; font-size:11px;">
                        <div><strong>${escapeHtml(c.ticker)}</strong> <span style="color:var(--text-muted); font-size:10px;">(${Number(c.weight || 0).toFixed(1)}%)</span></div>
                        <div><strong style="color:${shock >= 0 ? "#2ec282" : "#e55661"};">${shock >= 0 ? "+" : ""}${shock.toFixed(1)}%</strong> <span style="color:var(--text-muted); font-size:10px;">(${fmtZar(zarChange, true)})</span></div>
                    </div>
                `;
            }).join("")}
        </div>
        <div style="margin-top:14px; padding-top:10px; border-top:1px solid var(--border-color); display:flex; justify-content:space-between; gap:8px;">
            <button type="button" onclick="window.exportActiveStressTestCsv && window.exportActiveStressTestCsv()" class="exec-mini-btn accent">Export Stress CSV</button>
            <button type="button" onclick="window.launchBacktesterWithAllocations()" class="exec-mini-btn">Full Historical Backtest →</button>
        </div>
    `;
}

if (typeof window !== "undefined") {
    if (!window._cmdExpandedPortfolios) window._cmdExpandedPortfolios = new Set();

    window.setExecutiveReportingPeriod = function(periodId) {
        if (!REPORTING_PERIODS.some(p => p.id === periodId)) return;
        activeReportingPeriod = periodId;
        const cur = loadDashboardLayout();
        saveDashboardLayout({ ...cur, reportingPeriod: periodId });
        renderCommandCentreView();
    };

    window.setExecutiveChartMode = function(mode) {
        activePrimaryChartMode = mode === "value" ? "value" : "benchmark";
        renderCommandCentreView();
    };

    window.setExecutiveAlertFilter = function(filter) {
        activeAlertFilter = filter || "all";
        renderCommandCentreView();
    };

    window.setExecutiveIntelTab = function(tab) {
        activeIntelTab = tab || "all";
        renderCommandCentreView();
    };

    window.toggleExecutiveComparePortfolio = function(portfolioId) {
        const pid = String(portfolioId || "");
        if (!pid) return;
        if (!Array.isArray(selectedCompareIds)) selectedCompareIds = [];
        if (selectedCompareIds.includes(pid)) {
            if (selectedCompareIds.length > 1) {
                selectedCompareIds = selectedCompareIds.filter(id => id !== pid);
            }
        } else {
            selectedCompareIds = [...selectedCompareIds, pid];
        }
        renderCommandCentreView();
    };

    window.inspectEtfFromDashboard = function(ticker) {
        if (!ticker) return;
        const tk = String(ticker).toUpperCase();
        if (typeof window.showEtfDetails === "function") {
            window.showEtfDetails(tk, true);
        }
        if (typeof window.switchTabTo === "function") {
            window.switchTabTo("explorer");
        }
    };

    window.handleExecutiveIntelAction = function(actionTab, actionModal, ticker) {
        if (ticker) {
            window.inspectEtfFromDashboard(ticker);
            return;
        }
        if (actionModal === "alerts" && window.openAlertsModal) { window.openAlertsModal(); return; }
        if (actionModal === "rebalance" && window.openRebalancingModal) { window.openRebalancingModal(); return; }
        if (actionModal === "stress" && window.openStressTestModal) { window.openStressTestModal(); return; }
        if (actionModal === "dividends" && window.openDividendIntelligenceModal) { window.openDividendIntelligenceModal(); return; }
        if (actionTab && window.switchTabTo) {
            window.switchTabTo(actionTab);
        }
    };

    // Layout Customiser Modal Controls
    window.openDashboardCustomiserModal = function() {
        _draftLayout = loadDashboardLayout();
        if (window.openHelpDrawerWithContent) {
            window.openHelpDrawerWithContent("Customise Executive Dashboard Layout", renderDashboardCustomiserModalHtml(_draftLayout));
        }
    };

    window.toggleDraftWidgetVisibility = function(widgetId, isChecked) {
        if (!_draftLayout) _draftLayout = loadDashboardLayout();
        _draftLayout.visible[widgetId] = Boolean(isChecked);
    };

    window.moveDraftWidget = function(widgetId, delta) {
        if (!_draftLayout) _draftLayout = loadDashboardLayout();
        const idx = _draftLayout.order.indexOf(widgetId);
        const target = idx + delta;
        if (idx < 0 || target < 0 || target >= _draftLayout.order.length) return;
        const copy = [..._draftLayout.order];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item);
        _draftLayout.order = copy;
        const bodyEl = document.getElementById("cmd-modal-body");
        if (bodyEl) bodyEl.innerHTML = renderDashboardCustomiserModalHtml(_draftLayout);
    };

    window.applyExecutiveLayoutPreset = function(presetKey) {
        const preset = DASHBOARD_LAYOUT_PRESETS[presetKey];
        if (!preset) return;
        const hiddenSet = new Set(preset.hidden || []);
        const visible = {};
        DASHBOARD_WIDGETS.forEach(w => { visible[w.id] = !hiddenSet.has(w.id); });
        _draftLayout = {
            ...(_draftLayout || loadDashboardLayout()),
            order: [...preset.order],
            visible
        };
        const bodyEl = document.getElementById("cmd-modal-body");
        if (bodyEl) bodyEl.innerHTML = renderDashboardCustomiserModalHtml(_draftLayout);
    };

    window.commitExecutiveDashboardLayout = function() {
        if (_draftLayout) saveDashboardLayout(_draftLayout);
        window.closeCommandGlobalModal();
        renderCommandCentreView();
    };

    window.resetExecutiveDashboardLayout = function() {
        _draftLayout = resetDashboardLayout();
        activeReportingPeriod = _draftLayout.reportingPeriod || "1Y";
        window.closeCommandGlobalModal();
        renderCommandCentreView();
    };

    window.toggleCommandPortfolioBreakdown = function(portfolioId) {
        const pid = String(portfolioId || "");
        if (!pid) return;
        if (window._cmdExpandedPortfolios.has(pid)) window._cmdExpandedPortfolios.delete(pid);
        else window._cmdExpandedPortfolios.add(pid);
        renderCommandCentreView();
    };

    window.toggleAllCommandBreakdowns = function() {
        const summary = computeAllPortfoliosCommandSummary();
        if (window._cmdExpandedPortfolios.size > 0) window._cmdExpandedPortfolios.clear();
        else summary.portfolios.forEach(p => window._cmdExpandedPortfolios.add(String(p.id)));
        renderCommandCentreView();
    };

    window.selectCommandPortfolio = function(portfolioId) {
        if (!portfolioId) return;
        if (portfolioId === "ledger" || portfolioId === "tfsa" || portfolioId === "custom") {
            const summary = computeAllPortfoliosCommandSummary();
            const found = summary.portfolios.find(p => p.id === portfolioId);
            if (found && found.allocations && Object.keys(found.allocations).length > 0) {
                state.customAllocations = { ...found.allocations };
                state.activePortfolioId = portfolioId;
            }
            renderCommandCentreView();
            return;
        }
        const bookMatch = (listBookPortfoliosRaw() || []).find(bp => String(bp.portfolioId) === String(portfolioId));
        if (bookMatch) {
            syncUnifiedPortfolioSelection(`clientbook:${bookMatch.portfolioId}`, "dashboard");
            return;
        }
        setActiveUserPortfolio(portfolioId);
        state._selectedUnifiedPortfolioKey = `user:${portfolioId}`;
        try { renderUnifiedContextBar("dashboard"); } catch (_) {}
        renderCommandCentreView();
    };

    window.openPortfolioDoctorForId = function(portfolioId) {
        const summary = computeAllPortfoliosCommandSummary();
        const found = summary.portfolios.find(p => p.id === portfolioId);
        if (window.openPortfolioDoctorModal) {
            window.openPortfolioDoctorModal(found ? found.allocations : null, found ? {
                portfolioId: found.id,
                portfolioName: found.name,
                portfolioSource: found.source === "tracker" || found.id === "ledger" ? "tracker" : "builder",
                capitalZar: found.totalMarketValue || found.capital || 250000
            } : {});
        }
    };

    window.openStressTestForId = function(portfolioId) {
        const summary = computeAllPortfoliosCommandSummary();
        const found = summary.portfolios.find(p => p.id === portfolioId);
        if (window.openStressTestModal) window.openStressTestModal(found ? found.allocations : null);
    };

    window.resetCommandPortfolioToDefault = function() {
        state.customAllocations = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
        try { localStorage.setItem("customAllocations", JSON.stringify(state.customAllocations)); } catch (_) {}
        renderCommandCentreView();
    };

    window.openDataQualityModal = openDataQualityModal;

    window.openHealthScoreModal = function(portfolioIdOrAlloc = null) {
        let targetAlloc = state.customAllocations;
        let titleSuffix = "";
        if (typeof portfolioIdOrAlloc === "string" && portfolioIdOrAlloc.trim()) {
            const summary = computeAllPortfoliosCommandSummary();
            const found = summary.portfolios.find(p => p.id === portfolioIdOrAlloc);
            if (found) {
                targetAlloc = found.allocations;
                titleSuffix = ` · ${found.name}`;
            }
        } else if (portfolioIdOrAlloc && typeof portfolioIdOrAlloc === "object") {
            targetAlloc = portfolioIdOrAlloc;
        }
        const content = renderHealthScoreDetailModalHtml(targetAlloc);
        if (window.openHelpDrawerWithContent) {
            window.openHelpDrawerWithContent(`Portfolio Health Methodology & 7 Pillars${titleSuffix}`, content);
        } else if (window.openHelpDrawer) {
            window.openHelpDrawer("health-score");
        }
    };
    window.openHealthModal = window.openHealthScoreModal;

    window.openPortfolioDoctorModal = function(customAlloc = null, meta = {}) {
        let allocations = (customAlloc && typeof customAlloc === "object" && Object.keys(customAlloc).filter(t => (customAlloc[t] || 0) > 0).length > 0)
            ? customAlloc
            : getActiveCommandAllocations();
        window.__lastModalDoctorAllocations = allocations;
        window.__lastModalDoctorMeta = meta || {};
        const content = typeof renderPortfolioDoctorModalHtml === "function" ? renderPortfolioDoctorModalHtml(allocations, meta) : "";
        if (window.openHelpDrawerWithContent) {
            window.openHelpDrawerWithContent("Intelligent Portfolio Doctor · 7-Dimension Audit", content);
        }
    };

    window.openStressTestModal = function(customAlloc = null) {
        const allocations = (customAlloc && typeof customAlloc === "object" && Object.keys(customAlloc).filter(t => (customAlloc[t] || 0) > 0).length > 0)
            ? customAlloc
            : getActiveCommandAllocations();
        window.activeStressAllocations = allocations;

        const initialScenarioId = (Array.isArray(MACRO_SCENARIOS) && MACRO_SCENARIOS.length > 0) ? MACRO_SCENARIOS[0].id : "sa_equity_crash";
        const sim = runScenarioSimulation(initialScenarioId, allocations, 500000);
        const content = `
            <div style="padding: 10px;">
                <div style="margin-bottom: 14px;">
                    <h3 style="margin: 0; font-size: 15px; font-weight: 700; color: #e55661;">Portfolio Stress Test Simulation</h3>
                    <p style="margin: 3px 0 0 0; font-size: 11px; color: var(--text-muted);">Simulate extreme macroeconomic shocks and historical financial crises.</p>
                </div>
                <div style="margin-bottom: 14px;">
                    <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 4px;">Select Shock Scenario:</label>
                    <select id="stress-scenario-select" onchange="window.updateStressTestModal(this.value)" style="width: 100%; padding: 8px; background: var(--bg-panel); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 6px; font-size: 12px;">
                        <optgroup label="Hypothetical Macro Shocks">${MACRO_SCENARIOS.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("")}</optgroup>
                        <optgroup label="Historical Crisis Replays">${HISTORICAL_CRISES.map(s => `<option value="${s.id}">${escapeHtml(s.name)} (${escapeHtml(s.period)})</option>`).join("")}</optgroup>
                    </select>
                </div>
                <div id="stress-test-results-body">${renderStressTestResults(sim)}</div>
                <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end;">
                    <button type="button" onclick="try{sessionStorage.setItem('jse_stress_lab_handoff',JSON.stringify({allocations:window.activeStressAllocations||{},portfolioName:'Command Centre Portfolio',capitalZar:500000}));}catch(e){} if(window.closeCommandGlobalModal) window.closeCommandGlobalModal(); if(window.activateTabAndPanel){window.activateTabAndPanel('backtester'); setTimeout(function(){var el=document.getElementById('advanced-stress-lab-container'); if(el) el.scrollIntoView({behavior:'smooth',block:'start'});},240);}else{window.location.href='backtester.html?focus=stress';}" style="background: rgba(229, 86, 97,0.14); border: 1px solid rgba(229, 86, 97,0.4); color: #e55661; font-size: 11.5px; font-weight: 800; padding: 6px 12px; border-radius: 6px; cursor: pointer;">
                        Open Full 7-Family Stress Testing Lab &amp; Custom Shocks →
                    </button>
                </div>
            </div>
        `;
        if (window.openHelpDrawerWithContent) {
            window.openHelpDrawerWithContent("Portfolio Stress Testing", content);
        }
    };

    window.updateStressTestModal = function(scenarioId) {
        const allocations = window.activeStressAllocations || getActiveCommandAllocations();
        const sim = runScenarioSimulation(scenarioId, allocations, 500000);
        const body = document.getElementById("stress-test-results-body");
        if (body) {
            body.innerHTML = renderStressTestResults(sim);
            if (window.lucide) window.lucide.createIcons();
        }
    };

    window.launchBacktesterWithAllocations = function(alloc) {
        const targetAlloc = alloc || window.activeStressAllocations || getActiveCommandAllocations();
        if (targetAlloc) {
            saveCustomAllocations(targetAlloc);
            if (typeof window.setBacktestAllocations === "function") window.setBacktestAllocations(targetAlloc);
        }
        if (typeof window.closeHelpDrawer === "function") window.closeHelpDrawer();
        if (typeof window.closeCommandGlobalModal === "function") window.closeCommandGlobalModal();
        if (typeof window.switchTabTo === "function") window.switchTabTo("backtester");
        else if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("backtester");
        else window.location.href = "backtester.html";
    };

    window.handleImprovePortfolioAction = function(actionText, actionTab) {
        const allocations = getActiveCommandAllocations();
        saveCustomAllocations(allocations);
        if (typeof window.setBacktestAllocations === "function") window.setBacktestAllocations(allocations);
        if ((actionText || "").toLowerCase().includes("stress test")) {
            window.openStressTestModal(allocations);
        } else if (typeof window.switchTabTo === "function") {
            window.switchTabTo(actionTab || "portfolios");
        }
    };

    window.handleImproveSimulateChange = function() {
        const allocations = getActiveCommandAllocations();
        saveCustomAllocations(allocations);
        if (state) state.optimizerSelectedTickers = Object.keys(allocations);
        if (typeof window.openWhatIfLabModal === "function") window.openWhatIfLabModal(allocations);
        else if (typeof window.switchTabTo === "function") window.switchTabTo("optimizer");
    };

    window.exportActiveStressTestCsv = function() {
        if (window.exportScenarioAuditCsv && window.activeLastStressSim) {
            window.exportScenarioAuditCsv(window.activeLastStressSim);
        }
    };

    window.closeCommandGlobalModal = function(e) {
        if (e && e.stopPropagation) e.stopPropagation();
        const modal = document.getElementById("command-global-modal");
        if (modal) {
            modal.classList.add("hide");
            modal.style.setProperty("display", "none", "important");
        }
    };

    window.openHelpDrawerWithContent = function(title, content) {
        let modal = document.getElementById("command-global-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "command-global-modal";
            modal.className = "auth-modal-overlay hide";
            modal.style.cssText = "position:fixed; inset:0; z-index:10008; background:rgba(0,0,0,0.8); backdrop-filter:blur(8px); display:none; align-items:center; justify-content:center; padding:16px;";
            modal.innerHTML = `
                <div class="glass-box" style="position:relative; width:100%; max-width:880px; max-height:88vh; display:flex; flex-direction:column; border-radius:var(--radius-lg, 16px); border:1px solid var(--border-color); background:var(--bg-panel); box-shadow:0 24px 60px rgba(0,0,0,0.8); overflow:hidden;">
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:16px 20px; border-bottom:1px solid var(--border-color); background:rgba(255,255,255,0.02);">
                        <h3 id="cmd-modal-title" style="margin:0; font-size:15px; font-weight:800; color:var(--text-primary); text-transform:uppercase; letter-spacing:0.5px;"></h3>
                        <button type="button" id="btn-close-cmd-modal" onclick="window.closeCommandGlobalModal(event)" style="background:rgba(255,255,255,0.08); border:1px solid var(--border-color); color:var(--text-primary); cursor:pointer; font-size:16px; width:32px; height:32px; border-radius:50%; display:flex; align-items:center; justify-content:center;" title="Close (Esc)" aria-label="Close dialog">✕</button>
                    </div>
                    <div id="cmd-modal-body" style="padding:16px 20px; overflow-y:auto; flex:1;"></div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.addEventListener("click", (e) => { if (e.target === modal) window.closeCommandGlobalModal(e); });
            document.addEventListener("keydown", (e) => {
                if (e.key === "Escape" && modal && !modal.classList.contains("hide")) window.closeCommandGlobalModal(e);
            });
        }
        const titleEl = modal.querySelector("#cmd-modal-title");
        const bodyEl = modal.querySelector("#cmd-modal-body");
        if (titleEl) titleEl.textContent = title;
        if (bodyEl) bodyEl.innerHTML = content;
        modal.classList.remove("hide");
        modal.style.setProperty("display", "flex", "important");
        if (window.lucide) window.lucide.createIcons();
    };

    window.updateCommandChartHeader = updateCommandChartHeader;
    window.selectCommandMarketIndex = selectCommandMarketIndex;
    window.renderCommandCentreView = renderCommandCentreView;
    window.refreshCommandCentreYtd = refreshCommandCentreYtd;
    window.getActiveCommandAllocations = getActiveCommandAllocations;
    window.computeAllPortfoliosCommandSummary = computeAllPortfoliosCommandSummary;

    if (typeof window.addEventListener === "function") {
        window.addEventListener("portfolioUpdated", () => {
            const cmdPanel = document.getElementById("command-centre-panel");
            if (cmdPanel && !cmdPanel.classList.contains("hide")) {
                renderCommandCentreView();
            }
        });
    }
}
