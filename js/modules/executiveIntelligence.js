/**
 * js/modules/executiveIntelligence.js
 * JSE ETF Analyzer — Executive Investment Intelligence Analytics & Layout Engine
 *
 * Pure, testable analytics & state orchestration layer for the Executive Command Centre:
 * 1. Configurable Reporting Periods: 1M, 3M, 6M, YTD, 1Y, 3Y, 5Y, MAX (Since Inception)
 * 2. Full Portfolio Performance, P&L (Unrealised + Realised), Dividends Received vs Projected,
 *    CAGR, Volatility, Sharpe Ratio, Max Drawdown, Weighted TER, Asset/Sector/Currency Exposures,
 *    Monthly Returns, and Value-Over-Time curves with explicit Provenance tags (HISTORICAL / ESTIMATE / MODEL)
 * 3. 7-Question Investment Intelligence Hub integrating What Changed, Overlap, Hidden Concentration & Health Score
 * 4. Unified Portfolio Alerts Feed integrating user-configured alerts (alerts.js) + automated risk/change signals
 * 5. Multi-Portfolio Comparison Engine across user portfolios & reference strategies
 * 6. Dashboard Widget Layout Customisation & Persistence
 */

import { state } from "../core/state.js";
import {
    calculateDailyReturns,
    calculateCagr,
    calculateVolatility,
    calculateSharpeRatio,
    calculateDrawdowns,
    JSE_TRADING_DAYS_PER_YEAR,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";
import { calculatePortfolioHealth } from "./healthScore.js";
import { computeWhatChanged } from "./whatChangedEngine.js";
import { calculatePairwiseOverlap, calculateFeeRedundancy } from "./overlap.js";
import { auditHiddenConcentration } from "./hiddenConcentration.js";
import { evaluateDividendIntelligence } from "./dividendIntelligence.js";
import { checkUserAlerts } from "./alerts.js";

// ─── 1. REPORTING PERIODS ────────────────────────────────────────────────────

export const REPORTING_PERIODS = [
    { id: "1M",  label: "1M",              tradingDays: 21,   calendarLabel: "1 Month" },
    { id: "3M",  label: "3M",              tradingDays: 63,   calendarLabel: "3 Months" },
    { id: "6M",  label: "6M",              tradingDays: 126,  calendarLabel: "6 Months" },
    { id: "YTD", label: "YTD",             tradingDays: null, calendarLabel: "Year to Date" },
    { id: "1Y",  label: "1Y",              tradingDays: 250,  calendarLabel: "1 Year" },
    { id: "3Y",  label: "3Y",              tradingDays: 750,  calendarLabel: "3 Years" },
    { id: "5Y",  label: "5Y",              tradingDays: 1250, calendarLabel: "5 Years" },
    { id: "MAX", label: "Since Inception", tradingDays: null, calendarLabel: "Since Inception" }
];

export const PROVENANCE = {
    HISTORICAL: { id: "HISTORICAL", label: "Historical", color: "#10b981", desc: "Computed from actual JSE EOD market prices or logged portfolio transactions." },
    ESTIMATE:   { id: "ESTIMATE",   label: "Estimate",   color: "#f59e0b", desc: "Look-through breakdown or forward projection estimated from fund metadata & trailing yields." },
    MODEL:      { id: "MODEL",      label: "Model",      color: "#a855f7", desc: "Simulated model baseline (e.g., strategy with no logged trades or CPI benchmark curve)." }
};

// ─── 2. DASHBOARD WIDGET REGISTRY & LAYOUT PERSISTENCE ───────────────────────

export const DASHBOARD_WIDGETS = [
    { id: "kpi_strip",        title: "Executive KPI Strip",              description: "11 core metrics: Market Value, Capital, P&L, Dividends, CAGR, Vol, Sharpe, Drawdown, TER & Allocation", defaultVisible: true },
    { id: "primary_charts",   title: "Value & Benchmark Trajectory",     description: "Interactive Portfolio Value Over Time and Benchmark Comparison chart", defaultVisible: true },
    { id: "health_score",     title: "Portfolio Health Score (0–100)",   description: "7-pillar health diagnostic score with actionable improvement cards", defaultVisible: true },
    { id: "intelligence_hub", title: "Investment Intelligence (7 Q&As)", description: "What changed, outperformers, laggards, overexposure, overlap, top risks & next steps", defaultVisible: true },
    { id: "analytics_charts", title: "Exposure, Returns & Income Charts", description: "Asset Allocation, Sector Exposure, Currency Exposure, Monthly Returns & Dividend Income charts", defaultVisible: true },
    { id: "portfolio_alerts", title: "Portfolio Alerts Panel",           description: "Triggered user alerts, drift warnings, overlap flags, dividend notices & risk alerts", defaultVisible: true },
    { id: "multi_compare",    title: "Multi-Portfolio Comparison",       description: "Select multiple portfolios to compare performance curves & risk/return metrics side by side", defaultVisible: true },
    { id: "portfolio_matrix", title: "Per-Portfolio Executive Matrix",   description: "All accounts breakdown with expandable constituent holdings & quick launchers", defaultVisible: true },
    { id: "daily_briefing",   title: "Daily Market Briefing",            description: "Session leaders, laggards, FX moves and overnight market synthesis", defaultVisible: true },
    { id: "top10_suite",      title: "Executive Top 10 Reports",         description: "JSE Top 10 ETF Performance & Monthly Value Traded turnover flows", defaultVisible: true },
    { id: "quick_actions",    title: "Quick Actions & Institutional Dock", description: "One-click launchers for Builder, Tracker, Explorer, Stress Test, Monte Carlo & Copilot", defaultVisible: true }
];

export const DASHBOARD_LAYOUT_PRESETS = {
    executive_full: {
        name: "Executive Full",
        order: DASHBOARD_WIDGETS.map(w => w.id),
        hidden: []
    },
    intelligence_focus: {
        name: "Risk & Intelligence Focus",
        order: ["kpi_strip", "intelligence_hub", "health_score", "portfolio_alerts", "primary_charts", "analytics_charts", "multi_compare", "portfolio_matrix", "quick_actions", "daily_briefing", "top10_suite"],
        hidden: ["top10_suite"]
    },
    performance_income: {
        name: "Performance & Income",
        order: ["kpi_strip", "primary_charts", "analytics_charts", "multi_compare", "portfolio_matrix", "health_score", "intelligence_hub", "portfolio_alerts", "quick_actions", "daily_briefing", "top10_suite"],
        hidden: ["daily_briefing"]
    },
    compact: {
        name: "Compact Overview",
        order: ["kpi_strip", "primary_charts", "health_score", "portfolio_alerts", "intelligence_hub", "analytics_charts", "multi_compare", "portfolio_matrix", "quick_actions", "daily_briefing", "top10_suite"],
        hidden: ["daily_briefing", "top10_suite", "quick_actions"]
    }
};

function getLayoutStorageKey(userId = null) {
    const uid = userId ||
        (typeof window !== "undefined" && window.currentUser?.id) ||
        (state && state.currentUser?.id) ||
        "guest";
    return `jse_exec_dashboard_layout_v1_${uid}`;
}

export function getDefaultDashboardLayout() {
    return {
        order: DASHBOARD_WIDGETS.map(w => w.id),
        visible: DASHBOARD_WIDGETS.reduce((acc, w) => {
            acc[w.id] = w.defaultVisible !== false;
            return acc;
        }, {}),
        reportingPeriod: "1Y",
        updatedAt: new Date().toISOString()
    };
}

export function normalizeDashboardLayout(raw) {
    const def = getDefaultDashboardLayout();
    if (!raw || typeof raw !== "object") return def;

    const validIds = new Set(DASHBOARD_WIDGETS.map(w => w.id));
    const order = [];
    if (Array.isArray(raw.order)) {
        raw.order.forEach(id => {
            if (validIds.has(id) && !order.includes(id)) order.push(id);
        });
    }
    DASHBOARD_WIDGETS.forEach(w => {
        if (!order.includes(w.id)) order.push(w.id);
    });

    const visible = { ...def.visible };
    if (raw.visible && typeof raw.visible === "object") {
        Object.keys(visible).forEach(id => {
            if (typeof raw.visible[id] === "boolean") {
                visible[id] = raw.visible[id];
            }
        });
    }

    const validPeriods = new Set(REPORTING_PERIODS.map(p => p.id));
    const reportingPeriod = validPeriods.has(raw.reportingPeriod) ? raw.reportingPeriod : def.reportingPeriod;

    return {
        order,
        visible,
        reportingPeriod,
        updatedAt: raw.updatedAt || new Date().toISOString()
    };
}

export function loadDashboardLayout(userId = null) {
    try {
        if (state?.userPreferences?.dashboard_layout) {
            return normalizeDashboardLayout(state.userPreferences.dashboard_layout);
        }
        if (typeof localStorage !== "undefined") {
            const raw = localStorage.getItem(getLayoutStorageKey(userId));
            if (raw) {
                return normalizeDashboardLayout(JSON.parse(raw));
            }
        }
    } catch (_) {}
    return getDefaultDashboardLayout();
}

export function saveDashboardLayout(layout, userId = null) {
    const normalized = normalizeDashboardLayout({
        ...layout,
        updatedAt: new Date().toISOString()
    });
    try {
        if (state && state.userPreferences) {
            state.userPreferences.dashboard_layout = normalized;
        }
        if (typeof localStorage !== "undefined") {
            localStorage.setItem(getLayoutStorageKey(userId), JSON.stringify(normalized));
        }
    } catch (_) {}
    return normalized;
}

export function resetDashboardLayout(userId = null) {
    const def = getDefaultDashboardLayout();
    return saveDashboardLayout(def, userId);
}

// ─── 3. INTERNAL HELPERS: SERIES ALIGNMENT, EXPOSURES & TAXONOMY ─────────────

const ASSET_COLORS = {
    "SA Equity": "#00f2fe",
    "Global Equity": "#a855f7",
    "Fixed Income": "#10b981",
    "Commodities": "#f59e0b",
    "Real Estate": "#38bdf8",
    "Cash": "#64748b",
    "Multi-Asset": "#ec4899"
};

const SECTOR_COLORS = {
    "Financials": "#38bdf8",
    "Technology": "#a855f7",
    "Resources & Mining": "#f59e0b",
    "Industrials": "#06b6d4",
    "Consumer & Retail": "#ec4899",
    "Healthcare": "#34d399",
    "Fixed Income & Sovereign": "#10b981",
    "Commodities / Bullion": "#eab308",
    "Real Estate / REITs": "#fb7185",
    "Other / Broad": "#94a3b8"
};

const CURRENCY_COLORS = {
    "ZAR (Domestic)": "#10b981",
    "USD (US / Global)": "#38bdf8",
    "EUR / GBP": "#a855f7",
    "Gold / Hard Commodity": "#f59e0b",
    "Other FX (EM / Asia)": "#ec4899"
};

const GLOBAL_USD_TICKERS = new Set([
    "SYG500", "STX500", "CSP500", "STXNDQ", "SYG4IR", "10XUSA", "SYGUS", "SYGUSV", "IVYAI"
]);
const GLOBAL_BROAD_TICKERS = new Set([
    "STXWDM", "SYGWD", "SYGW", "SYGWLD", "10XWDM", "SYGEU", "SYGUK", "SYGJP"
]);
const GLOBAL_EM_TICKERS = new Set([
    "STXEMG", "SYGEM", "SYGEMF", "FNBEMG", "STXCHN"
]);
const COMMODITY_TICKERS = new Set([
    "GLD", "ETFGLD", "ETF5GLD", "GLDB", "ETFRHO", "ETFPLT", "NGPLT", "NGPLD", "NEWPLT"
]);

function normalizeAssetClass(etf, ticker = "") {
    const tk = String(ticker || etf?.ticker || "").toUpperCase();
    const raw = String(etf?.assetClass || "").toLowerCase();
    if (COMMODITY_TICKERS.has(tk) || raw.includes("commodit") || raw.includes("gold")) return "Commodities";
    if (raw.includes("bond") || raw.includes("fixed") || raw.includes("income") || tk.includes("GVI") || tk.includes("ILB") || tk.includes("BND")) return "Fixed Income";
    if (raw.includes("prop") || raw.includes("real estate") || raw.includes("reit") || tk.includes("PRO") || tk === "PRP") return "Real Estate";
    if (raw.includes("cash") || raw.includes("money") || tk === "STXTRA" || tk === "NEWFAT") return "Cash";
    if (GLOBAL_USD_TICKERS.has(tk) || GLOBAL_BROAD_TICKERS.has(tk) || GLOBAL_EM_TICKERS.has(tk) || raw.includes("global") || raw.includes("offshore") || raw.includes("international")) return "Global Equity";
    if (raw.includes("multi")) return "Multi-Asset";
    return "SA Equity";
}

function getTargetWindowLength(periodId, refDates = [], maxAvailable = 250) {
    if (periodId === "MAX") return Math.max(2, maxAvailable);
    if (periodId === "YTD") {
        if (Array.isArray(refDates) && refDates.length >= 2) {
            const lastDateStr = String(refDates[refDates.length - 1] || "");
            const yearPrefix = lastDateStr.slice(0, 4);
            if (/^\d{4}$/.test(yearPrefix)) {
                const firstIdx = refDates.findIndex(d => String(d || "").startsWith(yearPrefix));
                if (firstIdx >= 0) {
                    const ytdCount = refDates.length - firstIdx;
                    if (ytdCount >= 2) return Math.min(maxAvailable, ytdCount);
                }
            }
        }
        // Calendar YTD trading-day estimate if dates absent
        const now = new Date();
        const startOfYear = new Date(now.getFullYear(), 0, 1);
        const daysElapsed = Math.max(10, Math.round((now - startOfYear) / 86400000));
        return Math.min(maxAvailable, Math.max(5, Math.round(daysElapsed * (250 / 365))));
    }
    const spec = REPORTING_PERIODS.find(p => p.id === periodId);
    const target = spec && spec.tradingDays ? spec.tradingDays : 250;
    return Math.min(maxAvailable, Math.max(2, target));
}

function generateSyntheticDateLabels(count, endDateStr = null) {
    const labels = [];
    const end = endDateStr && !isNaN(Date.parse(endDateStr)) ? new Date(endDateStr) : new Date();
    // Walk backwards skipping weekends
    const cur = new Date(end);
    while (labels.length < count) {
        const day = cur.getDay();
        if (day !== 0 && day !== 6) {
            labels.push(cur.toISOString().split("T")[0]);
        }
        cur.setDate(cur.getDate() - 1);
    }
    return labels.reverse();
}

/**
 * Aligns constituent ETF histories over the requested reporting period and returns:
 * - dates[], wealthSeries[] (indexed to baseCapital), indexedSeries[] (base 10000),
 * - dailyReturns[], monthlyReturns[], perEtfReturns (ticker -> period return %),
 * - isHistorical (boolean), historyDays, periodLabel
 */
export function buildAlignedPortfolioSeries(allocations, allEtfs, periodId = "1Y", baseCapital = 100000) {
    const tickers = Object.keys(allocations || {}).filter(t => Number(allocations[t]) > 0);
    const totalW = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;

    if (tickers.length === 0) {
        return {
            dates: [],
            wealthSeries: [],
            indexedSeries: [],
            dailyReturns: [],
            monthlyReturns: [],
            perEtfReturns: {},
            isHistorical: false,
            historyDays: 0,
            periodId
        };
    }

    const resolved = tickers.map(t => {
        const tkUp = t.toUpperCase();
        const etf = (allEtfs || []).find(e => (e.ticker || "").toUpperCase() === tkUp);
        const hist = etf && Array.isArray(etf.history) ? etf.history.map(Number).filter(v => v > 0 && isFinite(v)) : [];
        const dates = etf && Array.isArray(etf.historyDates) && etf.historyDates.length === hist.length ? etf.historyDates : null;
        return {
            ticker: tkUp,
            weightFrac: Number(allocations[t]) / totalW,
            etf,
            hist,
            dates
        };
    });

    const withHist = resolved.filter(r => r.hist.length >= 2);
    const histCoverage = withHist.reduce((s, r) => s + r.weightFrac, 0);
    const isHistorical = withHist.length > 0 && histCoverage >= 0.25;

    // Pick reference dates from the holding with the longest historyDates
    const refItem = withHist.reduce((best, r) => {
        if (!r.dates) return best;
        if (!best || r.dates.length > best.dates.length) return r;
        return best;
    }, null);

    const maxCommonLen = isHistorical
        ? Math.max(...withHist.map(r => r.hist.length))
        : (REPORTING_PERIODS.find(p => p.id === periodId)?.tradingDays || 250);

    const refDates = refItem?.dates || null;
    const len = getTargetWindowLength(periodId, refDates, maxCommonLen);

    const dates = refDates && refDates.length >= len
        ? refDates.slice(refDates.length - len)
        : generateSyntheticDateLabels(len, state?.latestDataDate || null);

    // Build daily weighted portfolio return series & cumulative curves
    const safeBase = baseCapital > 0 ? baseCapital : 100000;
    const dailyReturns = [];
    const indexedSeries = [10000];
    const wealthSeries = [safeBase];

    if (isHistorical) {
        for (let i = 1; i < len; i++) {
            let dayRet = 0;
            let activeW = 0;
            for (const item of withHist) {
                const h = item.hist;
                const hLen = h.length;
                // Align right-aligned on most recent date
                const idxCurr = hLen - len + i;
                const idxPrev = idxCurr - 1;
                if (idxPrev >= 0 && idxCurr < hLen && h[idxPrev] > 0) {
                    dayRet += item.weightFrac * ((h[idxCurr] - h[idxPrev]) / h[idxPrev]);
                    activeW += item.weightFrac;
                }
            }
            const r = activeW > 0 ? dayRet / activeW : 0;
            dailyReturns.push(r);
            indexedSeries.push(Number((indexedSeries[indexedSeries.length - 1] * (1 + r)).toFixed(2)));
            wealthSeries.push(Number((wealthSeries[wealthSeries.length - 1] * (1 + r)).toFixed(2)));
        }
    } else {
        // Explicit fallback curve (labeled MODEL/ESTIMATE via isHistorical = false)
        for (let i = 1; i < len; i++) {
            const r = 0.00038 + Math.sin(i / 14) * 0.0022;
            dailyReturns.push(r);
            indexedSeries.push(Number((indexedSeries[indexedSeries.length - 1] * (1 + r)).toFixed(2)));
            wealthSeries.push(Number((wealthSeries[wealthSeries.length - 1] * (1 + r)).toFixed(2)));
        }
    }

    // Per-ETF period returns over the exact same window
    const perEtfReturns = {};
    resolved.forEach(item => {
        if (item.hist.length >= 2) {
            const startIdx = Math.max(0, item.hist.length - len);
            const p0 = item.hist[startIdx];
            const p1 = item.hist[item.hist.length - 1];
            if (p0 > 0 && p1 > 0) {
                perEtfReturns[item.ticker] = {
                    returnPct: Number((((p1 - p0) / p0) * 100).toFixed(2)),
                    isHistorical: true
                };
                return;
            }
        }
        perEtfReturns[item.ticker] = {
            returnPct: Number(item.etf?.r250 ?? item.etf?.rYtd ?? 0),
            isHistorical: false
        };
    });

    // Monthly returns grouped by YYYY-MM from wealthSeries & dates
    const monthBuckets = new Map();
    for (let i = 0; i < dates.length && i < wealthSeries.length; i++) {
        const ym = String(dates[i] || "").slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(ym)) continue;
        if (!monthBuckets.has(ym)) {
            monthBuckets.set(ym, { startVal: i > 0 ? wealthSeries[i - 1] : wealthSeries[i], endVal: wealthSeries[i] });
        } else {
            monthBuckets.get(ym).endVal = wealthSeries[i];
        }
    }

    const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monthlyReturns = Array.from(monthBuckets.entries()).map(([ym, b]) => {
        const [yr, mo] = ym.split("-");
        const ret = b.startVal > 0 ? ((b.endVal - b.startVal) / b.startVal) * 100 : 0;
        return {
            monthKey: ym,
            label: `${monthShort[Math.max(0, parseInt(mo, 10) - 1)]} ${yr.slice(2)}`,
            returnPct: Number(ret.toFixed(2))
        };
    });

    // Scale wealth series so its final value matches the current portfolio market value when tracked
    const finalRaw = wealthSeries[wealthSeries.length - 1] || safeBase;
    const scaleFactor = (baseCapital > 0 && finalRaw > 0) ? (baseCapital / finalRaw) : 1;
    const valueOverTimeSeries = wealthSeries.map(v => Math.round(v * scaleFactor));

    return {
        dates,
        wealthSeries,
        valueOverTimeSeries,
        indexedSeries,
        dailyReturns,
        monthlyReturns,
        perEtfReturns,
        isHistorical,
        historyDays: len,
        periodId
    };
}

/**
 * Builds benchmark indexed series aligned to the same length & dates
 */
export function buildBenchmarkSeries(benchmarkKey, allEtfs, len, baseline = 10000) {
    if (benchmarkKey === "CPI") {
        const annualRate = 0.044;
        const data = [];
        for (let i = 0; i < len; i++) {
            data.push(Number((baseline * Math.pow(1 + annualRate, i / JSE_TRADING_DAYS_PER_YEAR)).toFixed(2)));
        }
        return { key: "CPI", label: "SA CPI Inflation (4.4%)", data, provenance: "MODEL" };
    }

    const bEtf = (allEtfs || []).find(e => (e.ticker || "").toUpperCase() === benchmarkKey.toUpperCase());
    if (bEtf && Array.isArray(bEtf.history) && bEtf.history.length >= 2) {
        const h = bEtf.history.map(Number).filter(v => v > 0 && isFinite(v));
        const startIdx = Math.max(0, h.length - len);
        const baseP = h[startIdx] || h[0];
        const data = [];
        for (let i = 0; i < len; i++) {
            const idx = Math.min(h.length - 1, Math.max(0, h.length - len + i));
            data.push(Number((baseline * (h[idx] / baseP)).toFixed(2)));
        }
        return {
            key: benchmarkKey,
            label: `${bEtf.name || benchmarkKey} (${benchmarkKey})`,
            data,
            provenance: "HISTORICAL"
        };
    }

    // Fallback model curve if benchmark ETF missing
    const dailyRate = benchmarkKey === "SYG500" ? 0.0005 : 0.00038;
    const data = [];
    for (let i = 0; i < len; i++) {
        data.push(Number((baseline * Math.pow(1 + dailyRate, i)).toFixed(2)));
    }
    return { key: benchmarkKey, label: `${benchmarkKey} (Model Fallback)`, data, provenance: "MODEL" };
}

/**
 * Computes look-through Asset Allocation, Sector Exposure, and Currency Exposure
 */
export function computeExposureBreakdowns(allocations, allEtfs, holdingsMarketValue = 0, cashZar = 0) {
    const tickers = Object.keys(allocations || {}).filter(t => Number(allocations[t]) > 0);
    const totalW = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    const totalPortfolioVal = holdingsMarketValue + Math.max(0, cashZar);
    const cashSharePct = totalPortfolioVal > 0 && cashZar > 0 ? (cashZar / totalPortfolioVal) * 100 : 0;
    const investedScale = Math.max(0, (100 - cashSharePct) / 100);

    const assetMap = {};
    const sectorMap = {};
    const currencyMap = {};

    const add = (map, key, val) => {
        if (!val || val <= 0) return;
        map[key] = (map[key] || 0) + val;
    };

    if (cashSharePct > 0.2) {
        add(assetMap, "Cash", cashSharePct);
        add(currencyMap, "ZAR (Domestic)", cashSharePct);
        add(sectorMap, "Fixed Income & Sovereign", cashSharePct);
    }

    tickers.forEach(t => {
        const tk = t.toUpperCase();
        const etf = (allEtfs || []).find(e => (e.ticker || "").toUpperCase() === tk);
        const wPct = ((Number(allocations[t]) / totalW) * 100) * investedScale;
        const ac = normalizeAssetClass(etf, tk);

        // Asset class
        add(assetMap, ac, wPct);

        // Sector exposure (prefer explicit ETF sector breakdown if present, else calibrated look-through taxonomy)
        if (etf && etf.sectors && typeof etf.sectors === "object" && Object.keys(etf.sectors).length > 0) {
            const secTotal = Object.values(etf.sectors).reduce((s, v) => s + Number(v || 0), 0) || 100;
            Object.entries(etf.sectors).forEach(([sec, sw]) => {
                add(sectorMap, sec, wPct * (Number(sw || 0) / secTotal));
            });
        } else if (ac === "Fixed Income" || ac === "Cash") {
            add(sectorMap, "Fixed Income & Sovereign", wPct);
        } else if (ac === "Commodities") {
            add(sectorMap, "Commodities / Bullion", wPct);
        } else if (ac === "Real Estate") {
            add(sectorMap, "Real Estate / REITs", wPct);
        } else if (tk === "STXRES" || tk === "NFTRCI") {
            add(sectorMap, "Resources & Mining", wPct * 0.92);
            add(sectorMap, "Industrials", wPct * 0.08);
        } else if (tk === "STXFIN") {
            add(sectorMap, "Financials", wPct * 0.94);
            add(sectorMap, "Real Estate / REITs", wPct * 0.06);
        } else if (tk === "STXIND") {
            add(sectorMap, "Consumer & Retail", wPct * 0.36);
            add(sectorMap, "Technology", wPct * 0.34);
            add(sectorMap, "Industrials", wPct * 0.20);
            add(sectorMap, "Healthcare", wPct * 0.10);
        } else if (tk === "STXNDQ" || tk === "SYG4IR" || tk === "IVYAI") {
            add(sectorMap, "Technology", wPct * 0.58);
            add(sectorMap, "Consumer & Retail", wPct * 0.18);
            add(sectorMap, "Healthcare", wPct * 0.10);
            add(sectorMap, "Industrials", wPct * 0.08);
            add(sectorMap, "Other / Broad", wPct * 0.06);
        } else if (ac === "Global Equity") {
            add(sectorMap, "Technology", wPct * 0.30);
            add(sectorMap, "Financials", wPct * 0.16);
            add(sectorMap, "Healthcare", wPct * 0.12);
            add(sectorMap, "Consumer & Retail", wPct * 0.16);
            add(sectorMap, "Industrials", wPct * 0.12);
            add(sectorMap, "Other / Broad", wPct * 0.14);
        } else {
            // SA Broad Equity (Top 40 / ALSI / Divi / SWIX)
            add(sectorMap, "Financials", wPct * 0.32);
            add(sectorMap, "Resources & Mining", wPct * 0.26);
            add(sectorMap, "Technology", wPct * 0.15); // Naspers / Prosus
            add(sectorMap, "Consumer & Retail", wPct * 0.14);
            add(sectorMap, "Industrials", wPct * 0.09);
            add(sectorMap, "Healthcare", wPct * 0.04);
        }

        // Currency exposure
        if (ac === "Commodities") {
            add(currencyMap, "Gold / Hard Commodity", wPct);
        } else if (ac === "Fixed Income" || ac === "Cash" || ac === "Real Estate") {
            add(currencyMap, "ZAR (Domestic)", wPct);
        } else if (GLOBAL_USD_TICKERS.has(tk)) {
            add(currencyMap, "USD (US / Global)", wPct);
        } else if (tk === "SYGEU" || tk === "SYGUK") {
            add(currencyMap, "EUR / GBP", wPct);
        } else if (GLOBAL_EM_TICKERS.has(tk)) {
            add(currencyMap, "Other FX (EM / Asia)", wPct * 0.80);
            add(currencyMap, "USD (US / Global)", wPct * 0.20);
        } else if (ac === "Global Equity") {
            add(currencyMap, "USD (US / Global)", wPct * 0.68);
            add(currencyMap, "EUR / GBP", wPct * 0.20);
            add(currencyMap, "Other FX (EM / Asia)", wPct * 0.12);
        } else if (tk.includes("40") || tk.includes("ALSI") || tk.includes("TOP") || tk.includes("RES")) {
            // Dual-listed / Rand-hedge look-through (approx 45% domestic ZAR, 35% USD, 20% EUR/GBP)
            add(currencyMap, "ZAR (Domestic)", wPct * 0.45);
            add(currencyMap, "USD (US / Global)", wPct * 0.35);
            add(currencyMap, "EUR / GBP", wPct * 0.20);
        } else {
            add(currencyMap, "ZAR (Domestic)", wPct * 0.85);
            add(currencyMap, "USD (US / Global)", wPct * 0.15);
        }
    });

    const toSortedList = (map, colorLookup) =>
        Object.entries(map)
            .map(([label, pct]) => ({
                label,
                pct: Number(pct.toFixed(1)),
                valueZar: totalPortfolioVal > 0 ? Math.round(totalPortfolioVal * (pct / 100)) : 0,
                color: colorLookup[label] || "#64748b"
            }))
            .filter(item => item.pct >= 0.1)
            .sort((a, b) => b.pct - a.pct);

    return {
        assetAllocation: toSortedList(assetMap, ASSET_COLORS),
        sectorExposure: toSortedList(sectorMap, SECTOR_COLORS),
        currencyExposure: toSortedList(currencyMap, CURRENCY_COLORS)
    };
}

// ─── 4. ACCOUNTING: REALISED P&L, INVESTED CAPITAL & DIVIDENDS RECEIVED ─────

/**
 * Computes exact accounting metrics from Tracker transactions, cash ledger, and dividend registry
 * for a single portfolio. Mirrors tracker.js average-cost accounting.
 */
export function computeTrackerAccountingForPortfolio(portfolioObj, transactions = [], cashLedger = [], dividendRegistry = []) {
    const pid = String(portfolioObj?.portfolio_id || portfolioObj?.id || "custom");
    const nameLower = String(portfolioObj?.portfolio_name || portfolioObj?.name || "").trim().toLowerCase();

    const belongs = (entry) => {
        if (!entry) return false;
        const entryPid = entry.portfolio_id ? String(entry.portfolio_id) : "ledger";
        if (entryPid === pid) return true;
        if (entry.portfolio_name && String(entry.portfolio_name).trim().toLowerCase() === nameLower) return true;
        if (pid.toLowerCase() === "tfsa") {
            return Boolean(entry.is_tfsa === true || String(entry.account_type || "").toUpperCase() === "TFSA" || String(entry.portfolio_id || "").toLowerCase() === "tfsa");
        }
        return false;
    };

    const pTxs = (transactions || [])
        .filter(belongs)
        .slice()
        .sort((a, b) => String(a.trade_date || a.date || "").localeCompare(String(b.trade_date || b.date || "")));
    const pCash = (cashLedger || []).filter(belongs);

    const holdings = {};
    let totalRealizedPnlZar = 0;
    let realizedTradeCount = 0;
    let totalBrokerageFeesZar = 0;
    let totalBuyOutflowZar = 0;
    let totalSellInflowZar = 0;
    let netDepositsZar = 0;
    let cashLedgerDividendsZar = 0;
    const dividendsByMonth = {};

    const addMonthlyDiv = (dateStr, amt) => {
        if (!amt || amt <= 0) return;
        const ym = String(dateStr || "").slice(0, 7);
        const key = /^\d{4}-\d{2}$/.test(ym) ? ym : "Unknown";
        dividendsByMonth[key] = (dividendsByMonth[key] || 0) + amt;
    };

    pCash.forEach(c => {
        const amt = parseFloat(c.amount) || 0;
        const type = String(c.type || "").toUpperCase();
        if (type === "DEPOSIT") netDepositsZar += amt;
        else if (type === "WITHDRAW") netDepositsZar -= amt;
        else if (type === "DIVIDEND") {
            cashLedgerDividendsZar += amt;
            addMonthlyDiv(c.entry_date || c.date || c.created_at, amt);
        }
    });

    pTxs.forEach(t => {
        const tk = String(t.ticker || "").toUpperCase();
        if (!tk) return;
        const type = String(t.type || t.transaction_type || "BUY").toUpperCase();
        const qty = parseFloat(t.quantity || t.shares || t.units || t.qty || 0);
        const price = parseFloat(t.price_per_share || t.price || 0);
        const fees = parseFloat(t.brokerage_fees || 0);
        totalBrokerageFeesZar += fees;

        if (!holdings[tk]) holdings[tk] = { qty: 0, avgPrice: 0, totalCost: 0 };
        const h = holdings[tk];

        if (type === "BUY") {
            totalBuyOutflowZar += (qty * price) + fees;
            h.qty += qty;
            h.totalCost += (qty * price);
            h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
        } else if (type === "SELL") {
            const revenue = (qty * price) - fees;
            totalSellInflowZar += revenue;
            const costSold = qty * h.avgPrice;
            totalRealizedPnlZar += (revenue - costSold);
            realizedTradeCount++;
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

    // Calculate historical dividends from dividendRegistry against shares held on pay dates
    // (only if not already captured in cashLedger DIVIDEND entries to avoid double counting)
    let registryDividendsZar = 0;
    const todayIso = new Date().toISOString().split("T")[0];
    if (pTxs.length > 0 && Array.isArray(dividendRegistry) && dividendRegistry.length > 0) {
        dividendRegistry.forEach(div => {
            const tk = String(div.ticker || "").toUpperCase();
            const payDate = String(div.payment_date || "").split("T")[0];
            const cutoff = payDate || String(div.last_day_to_trade || "").split("T")[0];
            const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
            if (!tk || !payDate || payDate > todayIso || rateZar <= 0) return;

            let sharesOnDate = 0;
            pTxs.forEach(tx => {
                const txDate = String(tx.trade_date || tx.date || "").split("T")[0];
                if (String(tx.ticker || "").toUpperCase() === tk && txDate && txDate <= cutoff) {
                    const txType = String(tx.type || tx.transaction_type || "BUY").toUpperCase();
                    const q = parseFloat(tx.quantity || tx.shares || tx.units || tx.qty || 0);
                    if (txType === "BUY") sharesOnDate += q;
                    else if (txType === "SELL") sharesOnDate -= q;
                }
            });
            if (sharesOnDate > 0.0001) {
                const payout = sharesOnDate * rateZar;
                registryDividendsZar += payout;
                if (cashLedgerDividendsZar === 0) {
                    addMonthlyDiv(payDate, payout);
                }
            }
        });
    }

    const totalDividendsReceivedZar = cashLedgerDividendsZar > 0 ? cashLedgerDividendsZar : registryDividendsZar;
    const activeCostBasisZar = Object.values(holdings).reduce((s, h) => s + (h.qty > 0.0001 ? h.totalCost : 0), 0);
    const availableCashZar = Math.max(0, netDepositsZar + cashLedgerDividendsZar - totalBuyOutflowZar + totalSellInflowZar);
    const investedCapitalZar = netDepositsZar > 0 ? netDepositsZar : activeCostBasisZar;

    return {
        hasTransactions: pTxs.length > 0 || pCash.length > 0,
        txCount: pTxs.length,
        realizedPnlZar: Math.round(totalRealizedPnlZar),
        realizedTradeCount,
        totalBrokerageFeesZar: Math.round(totalBrokerageFeesZar),
        totalDividendsReceivedZar: Math.round(totalDividendsReceivedZar),
        dividendsByMonth,
        activeCostBasisZar: Math.round(activeCostBasisZar),
        investedCapitalZar: Math.round(investedCapitalZar),
        availableCashZar: Math.round(availableCashZar),
        holdings
    };
}

// ─── 5. COMPLETE EXECUTIVE PORTFOLIO METRICS ─────────────────────────────────

/**
 * Computes the complete executive analytics package for a portfolio over a reporting period.
 */
export function computeExecutivePortfolioMetrics({
    portfolioSummary,
    portfolioRaw = null,
    transactions = [],
    cashLedger = [],
    dividendRegistry = [],
    allEtfs = [],
    periodId = "1Y",
    benchmarks = ["STX40", "SYG500", "CPI"]
} = {}) {
    const allocations = portfolioSummary?.allocations || {};
    const currentValueZar = Number(portfolioSummary?.currentValueZar || 0);
    const holdingsMarketValue = Number(portfolioSummary?.holdingsMarketValue || 0);
    const availableCash = Number(portfolioSummary?.availableCash || 0);

    const accounting = computeTrackerAccountingForPortfolio(
        portfolioRaw || { id: portfolioSummary?.id, name: portfolioSummary?.name },
        transactions,
        cashLedger,
        dividendRegistry
    );

    const hasTrackedCapital = Boolean(portfolioSummary?.hasTrackedCapital);
    const isModeled = Boolean(portfolioSummary?.isModeled);
    const capitalProvenance = hasTrackedCapital ? "HISTORICAL" : (isModeled ? "MODEL" : "ESTIMATE");

    const investedCapitalZar = hasTrackedCapital
        ? (accounting.investedCapitalZar || portfolioSummary?.costBasis || 0)
        : (portfolioSummary?.costBasis || 0);
    const unrealizedPnlZar = Number(portfolioSummary?.unrealizedGainZar || 0);
    const unrealizedPnlPct = Number(portfolioSummary?.unrealizedGainPct || 0);
    const realizedPnlZar = accounting.realizedPnlZar;
    const totalDividendsReceivedZar = accounting.totalDividendsReceivedZar;

    // Historical aligned price series over reporting period
    const series = buildAlignedPortfolioSeries(
        allocations,
        allEtfs,
        periodId,
        currentValueZar > 0 ? currentValueZar : 500000
    );

    const years = Math.max((series.historyDays || 250) / JSE_TRADING_DAYS_PER_YEAR, 1 / 12);
    const startIdxVal = series.indexedSeries[0] || 10000;
    const endIdxVal = series.indexedSeries[series.indexedSeries.length - 1] || 10000;
    const periodReturnPct = startIdxVal > 0 ? Number((((endIdxVal - startIdxVal) / startIdxVal) * 100).toFixed(2)) : 0;

    // CAGR, Annualised Volatility, Sharpe Ratio, Max Drawdown from calcEngine
    const rawCagr = calculateCagr(startIdxVal, endIdxVal, years);
    const rawVol = calculateVolatility(series.dailyReturns, JSE_TRADING_DAYS_PER_YEAR);
    const rawSharpe = calculateSharpeRatio(rawCagr, rawVol, DEFAULT_SA_RISK_FREE_RATE);
    const ddStats = calculateDrawdowns(series.indexedSeries);

    const cagrPct = Number((rawCagr * 100).toFixed(2));
    const annualVolatilityPct = Number((rawVol * 100).toFixed(2));
    const sharpeRatio = Number(rawSharpe.toFixed(2));
    const maxDrawdownPct = ddStats.maxDrawdown > 0 ? -Number((Math.abs(ddStats.maxDrawdown) * 100).toFixed(2)) : 0; // negative % (e.g., -12.4)
    const currentDrawdownPct = ddStats.currentDrawdown > 0 ? -Number((Math.abs(ddStats.currentDrawdown) * 100).toFixed(2)) : 0;
    const perfProvenance = series.isHistorical ? "HISTORICAL" : "ESTIMATE";

    // Health score (7 executive pillars)
    const health = calculatePortfolioHealth(allocations, allEtfs);
    const weightedTerPct = Number(health.metricsSummary?.weightedTer ?? portfolioSummary?.weightedTerPct ?? 0);

    // Exposure breakdowns
    const exposures = computeExposureBreakdowns(allocations, allEtfs, holdingsMarketValue, availableCash);

    // Forward projected dividends via dividendIntelligence
    const dividendBaseCapital = holdingsMarketValue > 0 ? holdingsMarketValue : (currentValueZar > 0 ? currentValueZar : 500000);
    const divIntel = evaluateDividendIntelligence({
        allocations,
        allEtfs,
        portfolioCapital: dividendBaseCapital
    });
    const isTfsa = Boolean(portfolioSummary?.isTfsa);
    const projectedAnnualDividendsZar = divIntel
        ? (isTfsa ? divIntel.annualGrossIncomeZar : divIntel.annualNetIncomeZar)
        : (portfolioSummary?.annualNetIncomeZar || 0);
    const projectedMonthlyDividends = divIntel
        ? divIntel.monthlyCalendar.map(m => ({
            monthName: m.monthName,
            monthIndex: m.monthIndex,
            projectedZar: isTfsa ? m.grossZar : m.netZar,
            grossZar: m.grossZar
        }))
        : [];

    // Benchmark series
    const benchmarkCurves = (benchmarks || []).map(bKey =>
        buildBenchmarkSeries(bKey, allEtfs, series.dates.length || 2, 10000)
    );

    // Period benchmark return vs STX40
    const stx40Curve = benchmarkCurves.find(b => b.key === "STX40") || buildBenchmarkSeries("STX40", allEtfs, series.dates.length || 2, 10000);
    const stx40Start = stx40Curve.data[0] || 10000;
    const stx40End = stx40Curve.data[stx40Curve.data.length - 1] || 10000;
    const benchmarkReturnPct = stx40Start > 0 ? Number((((stx40End - stx40Start) / stx40Start) * 100).toFixed(2)) : 0;
    const excessReturnVsBenchmarkPct = Number((periodReturnPct - benchmarkReturnPct).toFixed(2));

    return {
        periodId,
        periodLabel: REPORTING_PERIODS.find(p => p.id === periodId)?.calendarLabel || periodId,
        portfolioId: portfolioSummary?.id || "custom",
        portfolioName: portfolioSummary?.name || "Active Portfolio",
        isTfsa,
        kpis: {
            marketValueZar: currentValueZar,
            marketValueProvenance: capitalProvenance,
            investedCapitalZar,
            investedCapitalProvenance: capitalProvenance,
            availableCashZar: availableCash,
            unrealizedPnlZar,
            unrealizedPnlPct,
            unrealizedProvenance: capitalProvenance,
            realizedPnlZar,
            realizedTradeCount: accounting.realizedTradeCount,
            realizedProvenance: "HISTORICAL",
            totalDividendsReceivedZar,
            dividendsReceivedProvenance: "HISTORICAL",
            projectedAnnualDividendsZar,
            projectedDividendsProvenance: "ESTIMATE",
            netYieldPct: Number(portfolioSummary?.netYieldPct || health.metricsSummary?.weightedYield || 0),
            periodReturnPct,
            benchmarkReturnPct,
            excessReturnVsBenchmarkPct,
            cagrPct,
            cagrProvenance: perfProvenance,
            annualVolatilityPct,
            volatilityProvenance: perfProvenance,
            sharpeRatio,
            sharpeProvenance: perfProvenance,
            maxDrawdownPct,
            currentDrawdownPct,
            drawdownProvenance: perfProvenance,
            weightedTerPct,
            terProvenance: "HISTORICAL"
        },
        health,
        exposures,
        series,
        benchmarkCurves,
        dividends: {
            receivedTotalZar: totalDividendsReceivedZar,
            receivedByMonth: accounting.dividendsByMonth,
            projectedAnnualZar: projectedAnnualDividendsZar,
            projectedMonthly: projectedMonthlyDividends,
            stabilityScore: divIntel?.stabilityScore || 0
        }
    };
}

// ─── 6. 7-QUESTION INVESTMENT INTELLIGENCE HUB ───────────────────────────────

/**
 * Generates structured, factual answers to the 7 executive Investment Intelligence questions.
 */
export function computeExecutiveIntelligenceInsights(execMetrics, portfolioSummary, allEtfs = []) {
    const allocations = portfolioSummary?.allocations || {};
    const capital = execMetrics?.kpis?.marketValueZar > 0 ? execMetrics.kpis.marketValueZar : 500000;
    const periodLabel = execMetrics?.periodLabel || "1 Year";
    const health = execMetrics?.health || calculatePortfolioHealth(allocations, allEtfs);

    // 1. What has changed in my portfolio?
    const whatChanged = computeWhatChanged(allocations, capital);

    // 2 & 3. Outperforming & Underperforming ETFs over active reporting period
    const tickers = Object.keys(allocations).filter(t => Number(allocations[t]) > 0);
    const totalW = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    const portfolioPeriodRet = execMetrics?.kpis?.periodReturnPct ?? 0;
    const benchmarkRet = execMetrics?.kpis?.benchmarkReturnPct ?? 0;

    const etfPerfRows = tickers.map(t => {
        const tk = t.toUpperCase();
        const etf = (allEtfs || []).find(e => (e.ticker || "").toUpperCase() === tk);
        const weightPct = Number(((Number(allocations[t]) / totalW) * 100).toFixed(1));
        const pRetObj = execMetrics?.series?.perEtfReturns?.[tk];
        const retPct = pRetObj ? pRetObj.returnPct : Number(etf?.rYtd ?? 0);
        const contributionBps = Math.round((weightPct / 100) * retPct * 100);
        const vsPortfolio = Number((retPct - portfolioPeriodRet).toFixed(2));
        const vsBenchmark = Number((retPct - benchmarkRet).toFixed(2));
        return {
            ticker: tk,
            name: etf?.name || tk,
            weightPct,
            returnPct: retPct,
            contributionBps,
            vsPortfolio,
            vsBenchmark,
            ter: Number(etf?.ter ?? 0),
            provenance: pRetObj?.isHistorical ? "HISTORICAL" : "ESTIMATE"
        };
    }).sort((a, b) => b.returnPct - a.returnPct);

    const outperformers = etfPerfRows.filter(e => e.returnPct >= portfolioPeriodRet || e.returnPct > benchmarkRet).slice(0, 4);
    const underperformers = [...etfPerfRows].reverse().filter(e => e.returnPct < portfolioPeriodRet || e.returnPct < 0).slice(0, 4);
    // Guarantee at least 1 leader/laggard when >=2 ETFs exist
    const finalOutperformers = outperformers.length > 0 ? outperformers : etfPerfRows.slice(0, Math.min(2, etfPerfRows.length));
    const finalUnderperformers = underperformers.length > 0
        ? underperformers
        : (etfPerfRows.length > 1 ? etfPerfRows.slice(-Math.min(2, etfPerfRows.length)).reverse() : []);

    // 4. Where is my portfolio overexposed?
    const overexposures = [];
    const hiddenConc = auditHiddenConcentration(allocations);
    const topUnderlying = hiddenConc?.topHoldings?.[0];
    if (topUnderlying && Number(topUnderlying.effectiveWeight || topUnderlying.weight || 0) > 8) {
        const w = Number(topUnderlying.effectiveWeight || topUnderlying.weight || 0);
        overexposures.push({
            category: "Single Stock",
            label: topUnderlying.name,
            exposurePct: Number(w.toFixed(1)),
            threshold: "10%",
            severity: w > 12 ? "high" : "medium",
            detail: `Look-through exposure to ${topUnderlying.name} is ${w.toFixed(1)}% across held funds.`,
            actionTab: "xray",
            provenance: "HISTORICAL"
        });
    }

    const largestEtf = [...etfPerfRows].sort((a, b) => b.weightPct - a.weightPct)[0];
    if (largestEtf && largestEtf.weightPct > 35) {
        overexposures.push({
            category: "Single ETF",
            label: largestEtf.ticker,
            exposurePct: largestEtf.weightPct,
            threshold: "35%",
            severity: largestEtf.weightPct > 50 ? "high" : "medium",
            detail: `${largestEtf.ticker} (${largestEtf.name}) accounts for ${largestEtf.weightPct}% of total allocation.`,
            actionTab: "portfolios",
            provenance: "HISTORICAL"
        });
    }

    const topAsset = execMetrics?.exposures?.assetAllocation?.[0];
    if (topAsset && topAsset.pct > 75) {
        overexposures.push({
            category: "Asset Class",
            label: topAsset.label,
            exposurePct: topAsset.pct,
            threshold: "75%",
            severity: topAsset.pct > 85 ? "high" : "medium",
            detail: `${topAsset.pct}% concentrated in ${topAsset.label}, limiting multi-asset shock absorption.`,
            actionTab: "portfolios",
            provenance: "HISTORICAL"
        });
    }

    const topSector = execMetrics?.exposures?.sectorExposure?.[0];
    if (topSector && topSector.pct > 35) {
        overexposures.push({
            category: "Sector Tilt",
            label: topSector.label,
            exposurePct: topSector.pct,
            threshold: "35%",
            severity: topSector.pct > 50 ? "high" : "medium",
            detail: `Estimated ${topSector.pct}% sector weight in ${topSector.label}.`,
            actionTab: "xray",
            provenance: "ESTIMATE"
        });
    }

    const topCurr = execMetrics?.exposures?.currencyExposure?.[0];
    if (topCurr && topCurr.pct > 75) {
        overexposures.push({
            category: "Currency",
            label: topCurr.label,
            exposurePct: topCurr.pct,
            threshold: "75%",
            severity: "medium",
            detail: `Estimated ${topCurr.pct}% exposure to ${topCurr.label} increases sensitivity to exchange-rate swings.`,
            actionTab: "currencies",
            provenance: "ESTIMATE"
        });
    }

    // 5. Which funds have excessive underlying overlap?
    const resolvedEtfObjs = tickers
        .map(t => (allEtfs || []).find(e => (e.ticker || "").toUpperCase() === t.toUpperCase()))
        .filter(Boolean);
    const redundantPairs = calculateFeeRedundancy(resolvedEtfObjs);
    const excessiveOverlapPairs = redundantPairs.map(p => ({
        pair: `${p.etfA.ticker} ↔ ${p.etfB.ticker}`,
        tickerA: p.etfA.ticker,
        tickerB: p.etfB.ticker,
        overlapPct: Number(p.overlap.toFixed(1)),
        feeSpreadBps: p.feeSpreadBps,
        higherTerTicker: p.higherEtf.ticker,
        lowerTerTicker: p.lowerEtf.ticker,
        recommendation: p.recommendation,
        severity: p.overlap >= 55 ? "high" : (p.overlap >= 35 ? "medium" : "low"),
        provenance: "HISTORICAL"
    }));

    // 6. What are the biggest portfolio risks?
    const biggestRisks = [];
    const kpis = execMetrics?.kpis || {};
    if (Math.abs(kpis.maxDrawdownPct || 0) >= 12) {
        biggestRisks.push({
            title: `Historical Max Drawdown: ${kpis.maxDrawdownPct}%`,
            severity: Math.abs(kpis.maxDrawdownPct) >= 20 ? "high" : "medium",
            detail: `Peak-to-trough decline over ${periodLabel} reached ${kpis.maxDrawdownPct}% (${kpis.drawdownProvenance.toLowerCase()}).`,
            actionTab: "backtester",
            provenance: kpis.drawdownProvenance
        });
    }
    if ((kpis.annualVolatilityPct || 0) >= 16) {
        biggestRisks.push({
            title: `Annualised Volatility: ${kpis.annualVolatilityPct}%`,
            severity: kpis.annualVolatilityPct >= 20 ? "high" : "medium",
            detail: `Return dispersion exceeds the 16% balanced-growth threshold (Sharpe: ${kpis.sharpeRatio}).`,
            actionTab: "optimizer",
            provenance: kpis.volatilityProvenance
        });
    }
    if (kpis.sharpeRatio < 0.35 && seriesHasEnoughDays(execMetrics)) {
        biggestRisks.push({
            title: `Low Risk-Adjusted Return (Sharpe ${kpis.sharpeRatio})`,
            severity: kpis.sharpeRatio < 0 ? "high" : "medium",
            detail: `Excess return over the 7.50% SARB cash benchmark is thin relative to volatility taken.`,
            actionTab: "optimizer",
            provenance: kpis.sharpeProvenance
        });
    }
    (health.riskFlags || []).forEach(rf => {
        biggestRisks.push({
            title: `${rf.name} (${rf.currentValue})`,
            severity: rf.severity === "warning" ? "high" : "medium",
            detail: rf.explanation,
            actionTab: rf.id.includes("overlap") ? "overlap" : (rf.id.includes("cost") ? "screener" : "xray"),
            provenance: "HISTORICAL"
        });
    });
    if (portfolioSummary && !portfolioSummary.reg28Compliant) {
        biggestRisks.push({
            title: "Regulation 28 Limits Exceeded",
            severity: "medium",
            detail: `Offshore weight ${portfolioSummary.offshorePct}% (limit 45%) · Equity weight ${portfolioSummary.equityPct}% (limit 75%). Applicable to retirement accounts.`,
            actionTab: "portfolios",
            provenance: "HISTORICAL"
        });
    }

    // Deduplicate risks by title prefix and take top 5
    const seenRisk = new Set();
    const dedupedRisks = biggestRisks.filter(r => {
        const key = r.title.slice(0, 22).toLowerCase();
        if (seenRisk.has(key)) return false;
        seenRisk.add(key);
        return true;
    }).slice(0, 5);

    // 7. What should I investigate?
    const investigateItems = [];
    if (excessiveOverlapPairs.length > 0) {
        const topOv = excessiveOverlapPairs[0];
        investigateItems.push({
            priority: "HIGH",
            title: `Inspect ${topOv.pair} Overlap (${topOv.overlapPct}%)`,
            detail: `Check whether holding both funds adds genuine diversification or duplicates exposure at a ${topOv.feeSpreadBps} bps TER spread.`,
            actionLabel: "Open Overlap Engine",
            actionTab: "overlap"
        });
    }
    if (overexposures.length > 0) {
        const topEx = overexposures[0];
        investigateItems.push({
            priority: topEx.severity === "high" ? "HIGH" : "MEDIUM",
            title: `Review ${topEx.category} Concentration (${topEx.label}: ${topEx.exposurePct}%)`,
            detail: topEx.detail,
            actionLabel: topEx.actionTab === "xray" ? "Open Portfolio X-Ray" : "Open Portfolio Builder",
            actionTab: topEx.actionTab
        });
    }
    if (finalUnderperformers.length > 0 && finalUnderperformers[0].returnPct < portfolioPeriodRet - 3) {
        const lag = finalUnderperformers[0];
        investigateItems.push({
            priority: "MEDIUM",
            title: `Diagnose Laggard ${lag.ticker} (${lag.returnPct >= 0 ? "+" : ""}${lag.returnPct}% over ${periodLabel})`,
            detail: `${lag.ticker} trailed the portfolio average by ${Math.abs(lag.vsPortfolio).toFixed(1)}%. Inspect its fundamentals, TER (${lag.ter.toFixed(2)}%), and peer alternatives.`,
            actionLabel: "Inspect in ETF Explorer",
            actionTab: "explorer",
            ticker: lag.ticker
        });
    }
    if (whatChanged.hasRebalanceAlert) {
        investigateItems.push({
            priority: "HIGH",
            title: `Allocation Drift Reached ${whatChanged.maxDriftPct}%`,
            detail: `One or more holdings drifted beyond the ±${whatChanged.driftThreshold}% tolerance band.`,
            actionLabel: "Open Rebalancing Tool",
            actionModal: "rebalance"
        });
    }
    if (!portfolioSummary?.hasTrackedCapital) {
        investigateItems.push({
            priority: "INFO",
            title: "Log Actual Trades in Portfolio Tracker",
            detail: "Your dashboard is currently showing a modeled baseline for capital & P&L. Log buys/sells in Tracker to unlock exact realised P&L and historical dividends received.",
            actionLabel: "Open Portfolio Tracker",
            actionTab: "tracker"
        });
    }
    if (investigateItems.length === 0) {
        investigateItems.push({
            priority: "INFO",
            title: "Stress-Test Macro Resilience",
            detail: "Your core metrics are well-balanced. Run a macro crisis replay or Monte Carlo simulation to inspect tail-risk behaviour.",
            actionLabel: "Launch Stress Test",
            actionModal: "stress"
        });
    }

    return {
        periodId: execMetrics?.periodId || "1Y",
        periodLabel,
        whatChanged: {
            sessionDate: whatChanged.sessionDate,
            netReturnPct: whatChanged.totalNetReturnPct,
            netImpactZar: whatChanged.totalNetImpactZar,
            fxImpactZar: whatChanged.fxTranslationImpactZar,
            maxDriftPct: whatChanged.maxDriftPct,
            hasRebalanceAlert: whatChanged.hasRebalanceAlert,
            highlights: whatChanged.keyHighlights.slice(0, 3),
            constituents: whatChanged.constituentChanges,
            provenance: "HISTORICAL"
        },
        outperformers: finalOutperformers,
        underperformers: finalUnderperformers,
        overexposures,
        excessiveOverlap: excessiveOverlapPairs,
        biggestRisks: dedupedRisks,
        investigateNext: investigateItems.slice(0, 5)
    };
}

function seriesHasEnoughDays(execMetrics) {
    return Boolean(execMetrics?.series?.isHistorical && (execMetrics?.series?.historyDays || 0) >= 60);
}

// ─── 7. UNIFIED PORTFOLIO ALERTS ENGINE ──────────────────────────────────────

/**
 * Combines user-defined alerts (from alerts.js) with automated risk, drift, overlap,
 * performance move, and dividend alerts for the Executive Dashboard.
 */
export function buildExecutivePortfolioAlerts(execMetrics, intelligence, portfolioSummary, allEtfs = []) {
    const alerts = [];
    const allocations = portfolioSummary?.allocations || {};

    // 1. User-configured triggered alerts from alerts.js
    try {
        const userAlertEval = checkUserAlerts(allEtfs, allocations);
        (userAlertEval.triggered || []).forEach(t => {
            alerts.push({
                id: `user_${t.id}`,
                source: "USER_ALERT",
                severity: "critical",
                category: (t.type || "Alert").toUpperCase(),
                title: `${t.ticker || "Portfolio"} Alert Triggered`,
                message: t.triggerReason || t.note || "Configured threshold breached.",
                provenance: "HISTORICAL",
                actionLabel: "Manage Alerts",
                actionModal: "alerts"
            });
        });
    } catch (_) {}

    // 2. Significant single-session portfolio or holding move
    const wc = intelligence?.whatChanged;
    if (wc && Math.abs(wc.netReturnPct) >= 1.5) {
        alerts.push({
            id: "auto_session_move",
            source: "MARKET_MOVE",
            severity: wc.netReturnPct < -1.5 ? "critical" : "info",
            category: "SESSION MOVE",
            title: `Significant Portfolio Move (${wc.netReturnPct >= 0 ? "+" : ""}${wc.netReturnPct}%)`,
            message: `Estimated session impact of ${wc.netImpactZar >= 0 ? "+" : "-"}R ${Math.abs(wc.netImpactZar).toLocaleString()} on ${wc.sessionDate}.`,
            provenance: "HISTORICAL",
            actionLabel: "Inspect Attribution",
            actionTab: "tracker"
        });
    }

    // 3. Rebalancing drift trigger
    if (wc && wc.hasRebalanceAlert) {
        alerts.push({
            id: "auto_drift",
            source: "DRIFT",
            severity: "warning",
            category: "DRIFT",
            title: `Allocation Drift Alert (${wc.maxDriftPct}%)`,
            message: `Portfolio allocation drifted past the ±5.0% tolerance band.`,
            provenance: "HISTORICAL",
            actionLabel: "Rebalance",
            actionModal: "rebalance"
        });
    }

    // 4. Excessive underlying ETF overlap
    const highOv = (intelligence?.excessiveOverlap || []).find(p => p.overlapPct >= 35);
    if (highOv) {
        alerts.push({
            id: `auto_overlap_${highOv.tickerA}_${highOv.tickerB}`,
            source: "OVERLAP",
            severity: highOv.overlapPct >= 55 ? "critical" : "warning",
            category: "OVERLAP",
            title: `High Fund Overlap: ${highOv.pair} (${highOv.overlapPct}%)`,
            message: `Significant constituent duplication with ${highOv.feeSpreadBps} bps TER difference.`,
            provenance: "HISTORICAL",
            actionLabel: "Open Overlap",
            actionTab: "overlap"
        });
    }

    // 5. Elevated Drawdown or Volatility risk
    const kpis = execMetrics?.kpis || {};
    if (Math.abs(kpis.maxDrawdownPct || 0) >= 15) {
        alerts.push({
            id: "auto_drawdown",
            source: "RISK",
            severity: "warning",
            category: "DRAWDOWN",
            title: `Drawdown Risk: ${kpis.maxDrawdownPct}% (${execMetrics.periodLabel})`,
            message: `Portfolio experienced a ${kpis.maxDrawdownPct}% peak-to-trough drawdown over the selected period.`,
            provenance: kpis.drawdownProvenance || "HISTORICAL",
            actionLabel: "Stress Test",
            actionModal: "stress"
        });
    }

    // 6. Health score risk flags (concentration / cost / currency)
    (execMetrics?.health?.riskFlags || []).slice(0, 2).forEach(rf => {
        if (rf.id === "excessive_overlap") return; // already added above
        alerts.push({
            id: `auto_flag_${rf.id}`,
            source: "HEALTH_FLAG",
            severity: rf.severity === "warning" ? "warning" : "info",
            category: "RISK FLAG",
            title: `${rf.name}: ${rf.currentValue}`,
            message: rf.explanation,
            provenance: "HISTORICAL",
            actionLabel: rf.id.includes("cost") ? "Cost Analyser" : "Portfolio X-Ray",
            actionTab: rf.id.includes("cost") ? "screener" : "xray"
        });
    });

    // 7. Upcoming dividend distribution alerts from whatChanged / dividendRegistry
    const divCount = execMetrics?.dividends?.projectedMonthly?.filter(m => m.projectedZar > 0).length || 0;
    if (divCount > 0) {
        const curMonthIdx = new Date().getMonth(); // 0-11
        const nextMonth = execMetrics.dividends.projectedMonthly[curMonthIdx] || execMetrics.dividends.projectedMonthly[(curMonthIdx + 1) % 12];
        if (nextMonth && nextMonth.projectedZar > 0) {
            alerts.push({
                id: "auto_dividend_upcoming",
                source: "DIVIDEND",
                severity: "info",
                category: "INCOME",
                title: `Scheduled Distribution Window (${nextMonth.monthName})`,
                message: `Projected distribution of ~R ${nextMonth.projectedZar.toLocaleString()} for ${nextMonth.monthName} based on trailing yields.`,
                provenance: "ESTIMATE",
                actionLabel: "Dividend Intel",
                actionModal: "dividends"
            });
        }
    }

    // Sort: critical -> warning -> info
    const rank = { critical: 0, warning: 1, info: 2 };
    alerts.sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3));

    return alerts;
}

// ─── 8. MULTI-PORTFOLIO COMPARISON ENGINE ────────────────────────────────────

export const REFERENCE_MODEL_PORTFOLIOS = [
    {
        id: "ref_sa_global_60_40",
        name: "Ref: Balanced 60/40 SA & Global",
        isReference: true,
        isTfsa: false,
        allocations: { STX40: 35, SYG500: 25, STXGVI: 30, GLD: 10 }
    },
    {
        id: "ref_global_growth",
        name: "Ref: Global Equity Growth",
        isReference: true,
        isTfsa: false,
        allocations: { SYG500: 50, STXWDM: 35, STXEMG: 15 }
    },
    {
        id: "ref_sa_income",
        name: "Ref: SA Income & Dividend Yield",
        isReference: true,
        isTfsa: false,
        allocations: { STXDIV: 40, STXGVI: 40, STXPRO: 20 }
    }
];

const COMPARE_PALETTE = ["#00f2fe", "#a855f7", "#10b981", "#f59e0b", "#f43f5e", "#38bdf8"];

/**
 * Compares 2+ selected portfolios over a reporting period with overlaid indexed curves
 * and side-by-side executive KPI rows.
 */
export function computeMultiPortfolioComparison(selectedPortfolioItems = [], allEtfs = [], periodId = "1Y") {
    const items = (selectedPortfolioItems || []).filter(p => p && p.allocations && Object.keys(p.allocations).length > 0);
    if (items.length === 0) {
        return { periodId, dates: [], series: [], rows: [] };
    }

    const built = items.map((p, idx) => {
        const aligned = buildAlignedPortfolioSeries(p.allocations, allEtfs, periodId, p.currentValueZar || 500000);
        const startV = aligned.indexedSeries[0] || 10000;
        const endV = aligned.indexedSeries[aligned.indexedSeries.length - 1] || 10000;
        const years = Math.max((aligned.historyDays || 250) / JSE_TRADING_DAYS_PER_YEAR, 1 / 12);
        const periodReturnPct = startV > 0 ? Number((((endV - startV) / startV) * 100).toFixed(2)) : 0;
        const cagr = calculateCagr(startV, endV, years);
        const vol = calculateVolatility(aligned.dailyReturns, JSE_TRADING_DAYS_PER_YEAR);
        const sharpe = calculateSharpeRatio(cagr, vol, DEFAULT_SA_RISK_FREE_RATE);
        const dd = calculateDrawdowns(aligned.indexedSeries);
        const health = p.health || calculatePortfolioHealth(p.allocations, allEtfs);

        return {
            id: p.id,
            name: p.name,
            isReference: Boolean(p.isReference),
            isTfsa: Boolean(p.isTfsa),
            color: COMPARE_PALETTE[idx % COMPARE_PALETTE.length],
            dates: aligned.dates,
            indexedSeries: aligned.indexedSeries,
            provenance: aligned.isHistorical ? "HISTORICAL" : "ESTIMATE",
            metrics: {
                currentValueZar: Number(p.currentValueZar || 0),
                periodReturnPct,
                cagrPct: Number((cagr * 100).toFixed(2)),
                annualVolatilityPct: Number((vol * 100).toFixed(2)),
                sharpeRatio: Number(sharpe.toFixed(2)),
                maxDrawdownPct: dd.maxDrawdown > 0 ? -Number((Math.abs(dd.maxDrawdown) * 100).toFixed(2)) : 0,
                weightedTerPct: Number(health.metricsSummary?.weightedTer || 0),
                netYieldPct: Number(p.netYieldPct ?? health.metricsSummary?.weightedYield ?? 0),
                healthScore: health.overallScore,
                letterGrade: health.letterGrade,
                holdingsCount: Object.keys(p.allocations).filter(k => Number(p.allocations[k]) > 0).length
            }
        };
    });

    // Align all series onto a common right-aligned length
    const minLen = Math.min(...built.map(b => b.indexedSeries.length));
    const refDates = built[0].dates.slice(-minLen);

    const series = built.map(b => {
        const sliced = b.indexedSeries.slice(-minLen);
        const s0 = sliced[0] || 10000;
        const rebased = sliced.map(v => Number(((v / s0) * 10000).toFixed(2)));
        return {
            id: b.id,
            name: b.name,
            color: b.color,
            isReference: b.isReference,
            data: rebased,
            provenance: b.provenance
        };
    });

    const rows = built.map(b => ({
        id: b.id,
        name: b.name,
        color: b.color,
        isReference: b.isReference,
        isTfsa: b.isTfsa,
        provenance: b.provenance,
        ...b.metrics
    }));

    return {
        periodId,
        periodLabel: REPORTING_PERIODS.find(p => p.id === periodId)?.calendarLabel || periodId,
        dates: refDates,
        series,
        rows
    };
}

// Browser global registration
if (typeof window !== "undefined") {
    window.REPORTING_PERIODS = REPORTING_PERIODS;
    window.DASHBOARD_WIDGETS = DASHBOARD_WIDGETS;
    window.computeExecutivePortfolioMetrics = computeExecutivePortfolioMetrics;
    window.computeExecutiveIntelligenceInsights = computeExecutiveIntelligenceInsights;
    window.buildExecutivePortfolioAlerts = buildExecutivePortfolioAlerts;
    window.computeMultiPortfolioComparison = computeMultiPortfolioComparison;
    window.loadDashboardLayout = loadDashboardLayout;
    window.saveDashboardLayout = saveDashboardLayout;
    window.resetDashboardLayout = resetDashboardLayout;
}
