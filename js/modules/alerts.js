/**
 * js/modules/alerts.js
 * JSE ETF Surveillance, 13-Trigger Alert Engine & Multi-Channel Notification Workspace
 *
 * Tailored for JSE ETFs & AMETFs, modeled on jse-ai-agents' Pro 3.0 13-Trigger Monitor:
 *  1. price              — ETF Price / NAV Threshold (ZAR or USD)
 *  2. technical          — Technical Indicators (RSI-14, MACD Hist, % vs SMA200, SMA50/200 Spread, 90D Vol)
 *  3. opportunity        — 10-Factor ETF Quality / Opportunity Score & Sharpe (etfQualityScore + ml-scorer)
 *  4. sens               — ETF SENS Disclosure Keyword (/api/sens-data + dividend declarations)
 *  5. fx_macro           — USD/ZAR Spot, 1Y FX Move, SARB Rate Cycle & SA CPI
 *  6. market_regime      — JSE ETF Market Regime, 30D Breadth & % Above SMA200
 *  7. portfolio_risk     — Portfolio Top-ETF Weight, HHI Concentration, Allocation Drift, Weighted TER & Offshore %
 *  8. momentum_shock     — 20D Return Z-Score, 1D Abnormal Move & 30D Surge
 *  9. week52_breakout    — 52-Week High / Low Breakout Proximity
 * 10. dividend_event     — Upcoming Ex-Div / LDT Countdown, Distribution Yield & Declaration Match
 * 11. portfolio_drawdown — Portfolio Unrealized P&L & ETF Peak-to-Trough Drawdown Guard
 * 12. asset_rotation     — ETF Asset-Class Rotation Quadrant (RRG: Leading / Improving / Weakening / Lagging)
 * 13. ter_quality        — TER Fee Guard, ETF Lifecycle Status & Data Quality Gate (VETO)
 *
 * Also preserves backwards-compatible exports:
 *   checkUserAlerts, updateAlertBadge, quickSetPriceAlert, openAlertsModal
 */

import { state, addUserAlert, removeUserAlert, toggleUserAlert, saveUserAlerts } from "../core/state.js";
import { ensureEtfHistoryLoaded } from "../core/db.js";
import { calculatePortfolioDrift } from "./portfolioDrift.js";
import { calculateEtfQualityScore, getCanonicalScoreRecord } from "./etfQualityScore.js";
import { computeDataQualityAudit } from "../core/dataQualityCentre.js";
import {
    buildEtfTickerTaxonomyConfig,
    enhanceSelectWithTaxonomyPicker
} from "../core/taxonomyPicker.js";
import {
    MANDATE_WEIGHTS,
    buildFeatureMatrix,
    normalizeFeatures,
    computeCompositeScores,
    getSarbCycle,
    getExchangeRateCycle,
    getSaCpi
} from "./ml-scorer.js";

// ─── Storage Keys ─────────────────────────────────────────────────────────────
const STORAGE_KEY_RULES = "jse_etf_pro_alert_rules_v2";
const STORAGE_KEY_EVENTS = "jse_etf_pro_alert_events_v2";
const STORAGE_KEY_SETTINGS = "jse_etf_pro_alert_settings_v2";

// ─── 13 JSE ETF Trigger Categories ────────────────────────────────────────────
export const ETF_ALERT_TYPE_CATALOG = [
    {
        id: "price",
        num: 1,
        label: "1. ETF Price / NAV Threshold",
        shortLabel: "Price",
        requiresTicker: true,
        keywordDriven: false,
        defaultMetric: "price",
        defaultOp: "gte",
        defaultThreshold: 85,
        metrics: [
            { value: "price", label: "Latest Price (ZAR)" },
            { value: "price_usd", label: "Latest Price (USD)" }
        ]
    },
    {
        id: "technical",
        num: 2,
        label: "2. Technical Indicator (RSI / MACD / SMA200)",
        shortLabel: "Technical",
        requiresTicker: true,
        keywordDriven: false,
        defaultMetric: "rsi_14",
        defaultOp: "lt",
        defaultThreshold: 35,
        metrics: [
            { value: "rsi_14", label: "RSI (14)" },
            { value: "macd_hist", label: "MACD Histogram" },
            { value: "sma_200_pct", label: "% vs SMA 200" },
            { value: "sma_50_200_spread", label: "SMA 50/200 Cross Spread (%)" },
            { value: "volatility_90d", label: "90D Annualised Volatility (%)" }
        ]
    },
    {
        id: "opportunity",
        num: 3,
        label: "3. ETF 10-Factor Opportunity & ML Score",
        shortLabel: "Opportunity",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "opportunity_score",
        defaultOp: "gte",
        defaultThreshold: 75,
        metrics: [
            { value: "opportunity_score", label: "10-Factor ETF Quality Score (0-100)" },
            { value: "ml_composite_score", label: "ML Composite Score (0-100)" },
            { value: "sharpe_ratio", label: "Sharpe Ratio (1Y)" },
            { value: "r250", label: "1-Year Return (%)" }
        ]
    },
    {
        id: "sens",
        num: 4,
        label: "4. ETF SENS Disclosure Keyword",
        shortLabel: "SENS",
        requiresTicker: false,
        keywordDriven: true,
        defaultMetric: "keyword",
        defaultOp: "contains",
        defaultKeyword: "Distribution",
        placeholder: "Distribution / Rebalancing / Listing / TER",
        metrics: [
            { value: "keyword", label: "Headline / Notice Keyword" }
        ]
    },
    {
        id: "fx_macro",
        num: 5,
        label: "5. ZAR/USD FX & SARB Macro Regime",
        shortLabel: "FX & Macro",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "usd_zar",
        defaultOp: "gte",
        defaultThreshold: 18.5,
        placeholder: "Easing / Tightening / Neutral",
        metrics: [
            { value: "usd_zar", label: "USD/ZAR Spot Rate (R)" },
            { value: "fx_change_1y_pct", label: "USD/ZAR 1Y Change (%)" },
            { value: "sa_cpi_pct", label: "SA CPI Inflation (%)" },
            { value: "sarb_cycle", label: "SARB Cycle (Keyword)", keywordMode: true }
        ]
    },
    {
        id: "market_regime",
        num: 6,
        label: "6. JSE ETF Market Regime & Breadth",
        shortLabel: "Market Regime",
        requiresTicker: false,
        keywordDriven: true,
        defaultMetric: "regime",
        defaultOp: "contains",
        defaultKeyword: "HIGH_VOL",
        placeholder: "HIGH_VOL / BULLISH / BEARISH / NEUTRAL",
        metrics: [
            { value: "regime", label: "Regime Label (Keyword)", keywordMode: true },
            { value: "breadth_30d_pct", label: "30D Advancing Breadth (%)", keywordMode: false },
            { value: "above_sma200_pct", label: "ETFs Above SMA200 (%)", keywordMode: false },
            { value: "avg_abs_daily_pct", label: "Avg Abs 1D Move (%)", keywordMode: false }
        ]
    },
    {
        id: "portfolio_risk",
        num: 7,
        label: "7. Portfolio Concentration, Drift & TER Risk",
        shortLabel: "Portfolio Risk",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "top_holding_weight_pct",
        defaultOp: "gte",
        defaultThreshold: 30,
        metrics: [
            { value: "top_holding_weight_pct", label: "Top ETF Weight (%)" },
            { value: "max_drift_pct", label: "Portfolio Allocation Drift (±%)" },
            { value: "hhi_index", label: "Portfolio HHI Concentration" },
            { value: "weighted_ter_pct", label: "Weighted Portfolio TER (%)" },
            { value: "offshore_weight_pct", label: "Offshore / Global Exposure (%)" }
        ]
    },
    {
        id: "momentum_shock",
        num: 8,
        label: "8. Price Momentum / Return Shock",
        shortLabel: "Shock",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "zscore_20d",
        defaultOp: "gte",
        defaultThreshold: 2.0,
        metrics: [
            { value: "zscore_20d", label: "20D Return Z-Score (σ)" },
            { value: "daily_move_abs_pct", label: "1-Day Abs Move (%)" },
            { value: "r30", label: "30-Day Return (%)" }
        ]
    },
    {
        id: "week52_breakout",
        num: 9,
        label: "9. 52-Week High / Low Breakout",
        shortLabel: "52W Breakout",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "high_52w",
        defaultOp: "lte",
        defaultThreshold: 1.5,
        metrics: [
            { value: "high_52w", label: "Distance to 52W High (%)" },
            { value: "low_52w", label: "Distance to 52W Low (%)" }
        ]
    },
    {
        id: "dividend_event",
        num: 10,
        label: "10. ETF Dividend, Yield & Ex-Div Countdown",
        shortLabel: "Dividends",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "ex_div_days",
        defaultOp: "lte",
        defaultThreshold: 14,
        placeholder: "Dividend / REIT / Interest",
        metrics: [
            { value: "ex_div_days", label: "Days to Ex-Div / LDT", keywordMode: false },
            { value: "distribution_yield", label: "Trailing Div Yield (%)", keywordMode: false },
            { value: "declaration_keyword", label: "Distribution Declaration (Keyword)", keywordMode: true }
        ]
    },
    {
        id: "portfolio_drawdown",
        num: 11,
        label: "11. Portfolio P&L & ETF Drawdown Guard",
        shortLabel: "Drawdown",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "etf_drawdown_pct",
        defaultOp: "lte",
        defaultThreshold: -8.0,
        metrics: [
            { value: "etf_drawdown_pct", label: "ETF Drawdown from 52W Peak (%)" },
            { value: "unrealized_pnl_pct", label: "Portfolio Unrealized P&L (%)" }
        ]
    },
    {
        id: "asset_rotation",
        num: 12,
        label: "12. Asset-Class Rotation Quadrant (RRG)",
        shortLabel: "Rotation",
        requiresTicker: false,
        keywordDriven: true,
        defaultMetric: "quadrant",
        defaultOp: "contains",
        defaultKeyword: "Leading",
        placeholder: "Leading / Improving / Weakening / Lagging / Commodities",
        metrics: [
            { value: "quadrant", label: "RRG Quadrant / Asset Class" }
        ]
    },
    {
        id: "ter_quality",
        num: 13,
        label: "13. TER Cost, Lifecycle & Data Quality Gate",
        shortLabel: "Quality Gate",
        requiresTicker: false,
        keywordDriven: false,
        defaultMetric: "ter_pct",
        defaultOp: "gte",
        defaultThreshold: 0.75,
        placeholder: "CRITICAL / WARNING / STALE / Suspended",
        metrics: [
            { value: "ter_pct", label: "ETF TER Cost Threshold (%)", keywordMode: false },
            { value: "dq_exception", label: "Data Quality Gate / VETO (Keyword)", keywordMode: true },
            { value: "lifecycle_status", label: "Lifecycle Status (Keyword)", keywordMode: true }
        ]
    }
];

const TYPE_MAP = new Map(ETF_ALERT_TYPE_CATALOG.map(t => [t.id, t]));

const DEFAULT_SETTINGS = {
    autoSweepEnabled: false,
    autoSweepIntervalMinutes: 15,
    browserPushEnabled: false
};

// ─── Module State ─────────────────────────────────────────────────────────────
const alertsState = {
    containerId: "alerts-workspace-container",
    activeSubTab: "alerts", // alerts | delivery | telemetry
    rules: [],
    events: [],
    settings: { ...DEFAULT_SETTINGS },
    editingRuleId: null,
    showCreateForm: false,
    unackOnly: false,
    filterSeverity: "all",
    filterType: "all",
    filterSearch: "",
    digestData: null,
    notifConfig: null,
    notifLogs: [],
    sensCache: { fetchedAt: 0, items: [] },
    autoTimerId: null,
    charts: {},
    hydrated: false,
    evaluating: false
};

// ─── Persistence & Safe Helpers ───────────────────────────────────────────────
function loadJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return JSON.parse(JSON.stringify(fallback));
        const parsed = JSON.parse(raw);
        if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : fallback;
        return { ...fallback, ...parsed };
    } catch {
        return JSON.parse(JSON.stringify(fallback));
    }
}

function saveJson(key, val) {
    try {
        localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
        console.warn("[alerts] localStorage save failed:", e);
    }
}

function hydrateAlertsState() {
    if (alertsState.hydrated) return;
    alertsState.rules = loadJson(STORAGE_KEY_RULES, []);
    alertsState.events = loadJson(STORAGE_KEY_EVENTS, []);
    alertsState.settings = loadJson(STORAGE_KEY_SETTINGS, DEFAULT_SETTINGS);

    // Migrate any legacy state.userAlerts into rules idempotently
    if (Array.isArray(state?.userAlerts) && state.userAlerts.length > 0) {
        const existingLegacy = new Set(alertsState.rules.map(r => r.legacyId).filter(Boolean));
        state.userAlerts.forEach(a => {
            if (!a || existingLegacy.has(a.id)) return;
            const mapType = a.type === "drift" ? "portfolio_risk" : a.type === "volatility" ? "technical" : a.type === "drawdown" ? "portfolio_drawdown" : "price";
            const mapMetric = a.type === "drift" ? "max_drift_pct" : a.type === "volatility" ? "volatility_90d" : a.type === "drawdown" ? "etf_drawdown_pct" : "price";
            const mapOp = a.condition === "below" ? "lte" : "gte";
            const thr = a.type === "drawdown" ? -Math.abs(Number(a.threshold || 10)) : Number(a.threshold || 0);
            alertsState.rules.push({
                id: `rule_mig_${a.id}`,
                legacyId: a.id,
                name: a.note || `${a.ticker || "Portfolio"} ${a.type} alert`,
                alert_type: mapType,
                ticker: a.ticker && a.ticker !== "PORTFOLIO" && a.ticker !== "ANY" ? String(a.ticker).toUpperCase() : null,
                condition_metric: mapMetric,
                condition_operator: a.type === "drawdown" ? "lte" : mapOp,
                threshold_value: thr,
                keyword: null,
                severity: "High",
                cooldown_minutes: 60,
                frequency: "realtime",
                channels: ["in_app"],
                is_active: a.active !== false,
                hit_count: 0,
                last_triggered_at: a.lastTriggeredAt || null,
                created_at: new Date().toISOString()
            });
        });
        saveJson(STORAGE_KEY_RULES, alertsState.rules);
    }

    if (alertsState.rules.length === 0 && Array.isArray(state?.etfs) && state.etfs.length > 0) {
        seedDefaultEtfRules();
    }

    alertsState.hydrated = true;
    syncAutoSweepTimer();
}

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function fmtDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("en-ZA", {
        month: "short",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function fmtZar(n) {
    if (n === null || n === undefined || isNaN(n)) return "—";
    return `R${Number(n).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function opSymbol(op) {
    switch (op) {
        case "gte": return ">=";
        case "gt": return ">";
        case "lte": return "<=";
        case "lt": return "<";
        case "contains": return "contains";
        default: return op;
    }
}

function compareNumeric(observed, op, threshold) {
    if (observed === null || observed === undefined || isNaN(observed)) return false;
    if (threshold === null || threshold === undefined || isNaN(threshold)) return false;
    const o = Number(observed);
    const t = Number(threshold);
    if (op === "gt") return o > t;
    if (op === "gte") return o >= t;
    if (op === "lt") return o < t;
    if (op === "lte") return o <= t;
    return false;
}

function isMetricKeywordMode(alertType, metric) {
    const cfg = TYPE_MAP.get(alertType);
    if (!cfg) return false;
    const m = (cfg.metrics || []).find(x => x.value === metric);
    if (m && typeof m.keywordMode === "boolean") return m.keywordMode;
    return Boolean(cfg.keywordDriven);
}

function getThemeColors() {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    return {
        isLight,
        text: isLight ? "#15171c" : "#f3f1ec",
        secondary: isLight ? "#4b5260" : "#c7cad1",
        muted: isLight ? "#6c7382" : "#9299a6",
        grid: isLight ? "rgba(21, 23, 28, 0.08)" : "rgba(255, 255, 255, 0.07)",
        tooltipBg: isLight ? "rgba(255, 255, 255, 0.96)" : "rgba(17, 20, 26, 0.96)",
        accent: isLight ? "#9a7420" : "#d4a84b",
        gain: isLight ? "#15803d" : "#2ec282",
        loss: isLight ? "#dc2626" : "#e55661",
        steel: isLight ? "#2563eb" : "#60a5fa"
    };
}

function createOrReplaceChart(key, canvasId, config) {
    if (alertsState.charts[key]) {
        try { alertsState.charts[key].destroy(); } catch {}
        delete alertsState.charts[key];
    }
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return null;
    alertsState.charts[key] = new Chart(canvas.getContext("2d"), config);
    return alertsState.charts[key];
}

// ─── Banner, Toast & Browser Push ─────────────────────────────────────────────
function showStatusBanner(msg, tone = "info") {
    const el = document.getElementById("alerts-status-banner");
    if (!el) return;
    el.className = `alerts-status-banner tone-${tone}`;
    el.innerHTML = `
        <span>${esc(msg)}</span>
        <button type="button" class="alerts-close-x" aria-label="Dismiss">&times;</button>
    `;
    el.classList.remove("hide");
    el.querySelector(".alerts-close-x")?.addEventListener("click", () => el.classList.add("hide"));
}

function showToastAlert(ev) {
    let container = document.getElementById("alerts-toast-container");
    if (!container) {
        container = document.createElement("div");
        container.id = "alerts-toast-container";
        container.className = "alerts-toast-container";
        document.body.appendChild(container);
    }
    const sevCls = `sev-${String(ev.severity || "medium").toLowerCase()}`;
    const toast = document.createElement("div");
    toast.className = `alerts-toast ${sevCls}`;
    toast.innerHTML = `
        <div class="alerts-toast-head">
            <span class="alerts-sev-pill ${sevCls}">${esc(ev.severity)}</span>
            <span class="alerts-toast-ticker">${esc(ev.ticker || "JSE ETF")}</span>
            <button type="button" class="alerts-close-x" style="margin-left:auto;">&times;</button>
        </div>
        <div class="alerts-toast-title">${esc(ev.title)}</div>
        <div class="alerts-toast-msg">${esc(ev.message)}</div>
    `;
    toast.querySelector(".alerts-close-x")?.addEventListener("click", () => toast.remove());
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add("fade-out");
        setTimeout(() => toast.remove(), 280);
    }, 6000);
}

function sendBrowserPushIfEnabled(events) {
    if (!alertsState.settings.browserPushEnabled) return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    events
        .filter(ev => !ev.channels || ev.channels.includes("browser_push"))
        .slice(0, 3)
        .forEach(ev => {
            try {
                new Notification(`[${ev.severity}] ${ev.title}`, {
                    body: ev.message,
                    tag: `etf-alert-${ev.id}`
                });
            } catch {}
        });
}

// ─── Quantitative & Technical Math Helpers ────────────────────────────────────
function getEtfLatestPrice(etf) {
    if (!etf) return null;
    if (Array.isArray(etf.history) && etf.history.length > 0) {
        const last = Number(etf.history[etf.history.length - 1]);
        if (!isNaN(last) && last > 0) return last;
    }
    for (const k of ["price", "close", "nav", "latestPrice", "startPrice"]) {
        if (etf[k] !== undefined && etf[k] !== null && !isNaN(Number(etf[k])) && Number(etf[k]) > 0) {
            return Number(etf[k]);
        }
    }
    return null;
}

function calcEMA(series, period) {
    if (!series || series.length < period) return [];
    const k = 2 / (period + 1);
    const out = [];
    let ema = series.slice(0, period).reduce((a, b) => a + b, 0) / period;
    out.push(ema);
    for (let i = period; i < series.length; i++) {
        ema = series[i] * k + ema * (1 - k);
        out.push(ema);
    }
    return out;
}

function calcTechnicalIndicators(history) {
    if (!Array.isArray(history) || history.length < 20) return {};
    const prices = history.map(Number).filter(v => !isNaN(v) && v > 0);
    const n = prices.length;
    if (n < 20) return {};
    const latest = prices[n - 1];

    // Wilder's RSI(14)
    let rsi14 = null;
    if (n >= 16) {
        let gains = 0, losses = 0;
        for (let i = 1; i <= 14; i++) {
            const diff = prices[i] - prices[i - 1];
            if (diff >= 0) gains += diff;
            else losses -= diff;
        }
        let avgGain = gains / 14;
        let avgLoss = losses / 14;
        for (let i = 15; i < n; i++) {
            const diff = prices[i] - prices[i - 1];
            avgGain = (avgGain * 13 + (diff > 0 ? diff : 0)) / 14;
            avgLoss = (avgLoss * 13 + (diff < 0 ? -diff : 0)) / 14;
        }
        rsi14 = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }

    // MACD(12, 26, 9) Histogram
    let macdHist = null;
    if (n >= 35) {
        const ema12 = calcEMA(prices, 12);
        const ema26 = calcEMA(prices, 26);
        const offset = ema12.length - ema26.length;
        const macdLine = ema26.map((v26, idx) => ema12[idx + offset] - v26);
        const signalLine = calcEMA(macdLine, 9);
        if (signalLine.length > 0) macdHist = macdLine[macdLine.length - 1] - signalLine[signalLine.length - 1];
    }

    const sma50 = n >= 50 ? prices.slice(-50).reduce((a, b) => a + b, 0) / 50 : null;
    const sma200 = n >= 200 ? prices.slice(-200).reduce((a, b) => a + b, 0) / 200 : null;
    const sma200Pct = sma200 ? ((latest - sma200) / sma200) * 100 : null;
    const sma50_200Spread = sma50 && sma200 ? ((sma50 - sma200) / sma200) * 100 : null;

    // 90D Annualised Volatility (%)
    let vol90 = null;
    const volSlice = prices.slice(-Math.min(91, n));
    if (volSlice.length >= 15) {
        const rets = [];
        for (let i = 1; i < volSlice.length; i++) rets.push((volSlice[i] - volSlice[i - 1]) / volSlice[i - 1]);
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length;
        vol90 = Math.sqrt(variance) * Math.sqrt(252) * 100;
    }

    // 52W High / Low & Drawdown
    const win250 = prices.slice(-Math.min(250, n));
    const high52w = Math.max(...win250);
    const low52w = Math.min(...win250);
    const distHighPct = ((high52w - latest) / Math.max(high52w, 1e-6)) * 100;
    const distLowPct = ((latest - low52w) / Math.max(low52w, 1e-6)) * 100;
    const drawdownFromPeakPct = ((latest - high52w) / Math.max(high52w, 1e-6)) * 100;

    // 1D Move & 20D Return Z-Score
    const prev = prices[n - 2];
    const dailyMovePct = prev ? ((latest - prev) / prev) * 100 : 0;
    let zscore20d = null;
    if (n >= 22) {
        const win21 = prices.slice(-22);
        const rets = [];
        for (let i = 1; i < win21.length; i++) rets.push((win21[i] - win21[i - 1]) / win21[i - 1]);
        const latestRet = rets[rets.length - 1];
        const histRets = rets.slice(0, -1);
        const mean = histRets.reduce((a, b) => a + b, 0) / histRets.length;
        const std = Math.sqrt(histRets.reduce((a, r) => a + (r - mean) ** 2, 0) / histRets.length);
        zscore20d = std > 1e-7 ? (latestRet - mean) / std : 0;
    }

    return {
        latest,
        rsi_14: rsi14 !== null ? Number(rsi14.toFixed(2)) : null,
        macd_hist: macdHist !== null ? Number(macdHist.toFixed(4)) : null,
        sma_200_pct: sma200Pct !== null ? Number(sma200Pct.toFixed(2)) : null,
        sma_50_200_spread: sma50_200Spread !== null ? Number(sma50_200Spread.toFixed(2)) : null,
        volatility_90d: vol90 !== null ? Number(vol90.toFixed(2)) : null,
        high_52w: high52w,
        low_52w: low52w,
        dist_high_pct: Number(distHighPct.toFixed(2)),
        dist_low_pct: Number(distLowPct.toFixed(2)),
        drawdown_pct: Number(drawdownFromPeakPct.toFixed(2)),
        daily_move_pct: Number(dailyMovePct.toFixed(2)),
        daily_move_abs_pct: Number(Math.abs(dailyMovePct).toFixed(2)),
        zscore_20d: zscore20d !== null ? Number(zscore20d.toFixed(2)) : null
    };
}

// ─── Portfolio Snapshot Helper ────────────────────────────────────────────────
function computeCurrentPortfolioSnapshot() {
    const etfs = state?.etfs || [];
    const etfMap = new Map(etfs.map(e => [e.ticker, e]));

    let maxDriftPct = 0;
    try {
        const drift = calculatePortfolioDrift(state?.customAllocations || {}, null);
        if (drift && !drift.isEmpty) maxDriftPct = Number((drift.maxDriftPct || 0).toFixed(2));
    } catch {}

    // 1. Live Tracker transactions first
    const txs = state?.trackerTransactions || [];
    if (txs.length > 0) {
        const qtyMap = {}, costMap = {};
        txs.forEach(t => {
            const tk = t.ticker;
            const qty = parseFloat(t.quantity) || 0;
            const px = parseFloat(t.price) || 0;
            const fees = parseFloat(t.fees) || 0;
            if (!qtyMap[tk]) { qtyMap[tk] = 0; costMap[tk] = 0; }
            if (t.type === "BUY") {
                qtyMap[tk] += qty;
                costMap[tk] += qty * px + fees;
            } else if (t.type === "SELL") {
                const avg = qtyMap[tk] > 0 ? costMap[tk] / qtyMap[tk] : 0;
                qtyMap[tk] = Math.max(0, qtyMap[tk] - qty);
                costMap[tk] = Math.max(0, costMap[tk] - avg * qty);
            }
        });
        const holdings = [];
        let totalMkt = 0, totalCost = 0;
        Object.keys(qtyMap).forEach(tk => {
            if (qtyMap[tk] <= 0.0001) return;
            const etf = etfMap.get(tk);
            const px = getEtfLatestPrice(etf) || (costMap[tk] / qtyMap[tk]);
            const mkt = qtyMap[tk] * px;
            totalMkt += mkt;
            totalCost += costMap[tk];
            holdings.push({
                ticker: tk,
                marketValue: mkt,
                costBasis: costMap[tk],
                ter: Number(etf?.ter || 0),
                assetClass: etf?.assetClass || "SA Equity"
            });
        });
        if (holdings.length > 0 && totalMkt > 0) {
            holdings.forEach(h => { h.weightPct = (h.marketValue / totalMkt) * 100; });
            holdings.sort((a, b) => b.weightPct - a.weightPct);
            const top = holdings[0];
            const hhi = holdings.reduce((s, h) => s + h.weightPct ** 2, 0);
            const wTer = holdings.reduce((s, h) => s + (h.weightPct / 100) * h.ter, 0);
            const offPct = holdings.filter(h => (h.assetClass || "").toLowerCase().includes("global")).reduce((s, h) => s + h.weightPct, 0);
            const pnlPct = totalCost > 0 ? ((totalMkt - totalCost) / totalCost) * 100 : 0;
            return {
                source: "Live Tracker Portfolio",
                holdings,
                topTicker: top.ticker,
                topWeightPct: Number(top.weightPct.toFixed(2)),
                maxDriftPct,
                hhiIndex: Number(hhi.toFixed(1)),
                weightedTerPct: Number(wTer.toFixed(3)),
                offshoreWeightPct: Number(offPct.toFixed(2)),
                unrealizedPnlPct: Number(pnlPct.toFixed(2))
            };
        }
    }

    // 2. Fallback: Custom Allocations -> Active Model Portfolio
    let allocs = {};
    let source = "Active Model Portfolio";
    const custom = state?.customAllocations || {};
    const customSum = Object.values(custom).reduce((s, v) => s + (Number(v) || 0), 0);
    if (customSum > 0) {
        allocs = custom;
        source = "Active Custom Portfolio";
    } else {
        const model = (state?.portfolios || []).find(p => p.id === state?.activePortfolioId) || (state?.portfolios || [])[0];
        if (model?.allocations) {
            allocs = model.allocations;
            source = `${model.name} (Model)`;
        }
    }

    const entries = Object.entries(allocs).filter(([, w]) => Number(w) > 0);
    const totalW = entries.reduce((s, [, w]) => s + Number(w), 0);
    if (entries.length === 0 || totalW <= 0) return null;

    const holdings = entries.map(([tk, w]) => {
        const etf = etfMap.get(tk);
        return {
            ticker: tk,
            weightPct: (Number(w) / totalW) * 100,
            ter: Number(etf?.ter || 0),
            assetClass: etf?.assetClass || "SA Equity",
            r30: Number(etf?.r30 || 0)
        };
    }).sort((a, b) => b.weightPct - a.weightPct);

    const top = holdings[0];
    const hhi = holdings.reduce((s, h) => s + h.weightPct ** 2, 0);
    const wTer = holdings.reduce((s, h) => s + (h.weightPct / 100) * h.ter, 0);
    const offPct = holdings.filter(h => (h.assetClass || "").toLowerCase().includes("global")).reduce((s, h) => s + h.weightPct, 0);
    const ret30 = holdings.reduce((s, h) => s + (h.weightPct / 100) * h.r30, 0);

    return {
        source,
        holdings,
        topTicker: top.ticker,
        topWeightPct: Number(top.weightPct.toFixed(2)),
        maxDriftPct,
        hhiIndex: Number(hhi.toFixed(1)),
        weightedTerPct: Number(wTer.toFixed(3)),
        offshoreWeightPct: Number(offPct.toFixed(2)),
        unrealizedPnlPct: Number(ret30.toFixed(2))
    };
}

// ─── Market Regime & Asset-Class RRG Rotation ─────────────────────────────────
export function computeEtfMarketRegime() {
    const etfs = (state?.etfs || []).filter(e => e.listingStatus !== "Delisted" && e.listingStatus !== "Suspended");
    if (etfs.length === 0) {
        return { regime: "NEUTRAL", breadth_30d_pct: 50, above_sma200_pct: 50, avg_abs_daily_pct: 0.8, sampleSize: 0 };
    }
    let pos30 = 0, cnt30 = 0, above200 = 0, cnt200 = 0, absDailySum = 0, cntDaily = 0;

    etfs.forEach(e => {
        if (e.r30 !== null && e.r30 !== undefined && !isNaN(e.r30)) {
            cnt30++;
            if (Number(e.r30) > 0) pos30++;
        }
        if (Array.isArray(e.history) && e.history.length >= 2) {
            const n = e.history.length;
            const prev = Number(e.history[n - 2]);
            const cur = Number(e.history[n - 1]);
            if (prev > 0 && cur > 0) {
                absDailySum += Math.abs(((cur - prev) / prev) * 100);
                cntDaily++;
            }
            if (n >= 200) {
                const sma200 = e.history.slice(-200).reduce((s, v) => s + Number(v), 0) / 200;
                cnt200++;
                if (cur > sma200) above200++;
            }
        }
    });

    const breadth30 = cnt30 > 0 ? Number(((pos30 / cnt30) * 100).toFixed(1)) : 50;
    const above200Pct = cnt200 > 0 ? Number(((above200 / cnt200) * 100).toFixed(1)) : breadth30;
    const avgAbsDaily = cntDaily > 0 ? Number((absDailySum / cntDaily).toFixed(2)) : 0.9;

    let regime = "NEUTRAL";
    if (avgAbsDaily >= 1.8) regime = "HIGH_VOLATILITY";
    else if (breadth30 >= 60 && above200Pct >= 55) regime = "BULLISH";
    else if (breadth30 <= 40 || above200Pct <= 40) regime = "BEARISH_CAUTIOUS";

    return {
        regime,
        breadth_30d_pct: breadth30,
        above_sma200_pct: above200Pct,
        avg_abs_daily_pct: avgAbsDaily,
        sampleSize: etfs.length
    };
}

export function computeAssetClassRotation() {
    const etfs = (state?.etfs || []).filter(e => e.listingStatus !== "Delisted" && e.listingStatus !== "Suspended");
    const groups = new Map();
    etfs.forEach(e => {
        const cls = e.assetClass || "Other";
        if (!groups.has(cls)) groups.set(cls, []);
        groups.get(cls).push(e);
    });

    const avgOf = (list, fn) => {
        const vals = list.map(fn).filter(v => v !== null && v !== undefined && !isNaN(v));
        return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    };

    const univR30 = avgOf(etfs, e => Number(e.r30));
    const univR90 = avgOf(etfs, e => Number(e.r90));
    const univR180 = avgOf(etfs, e => Number(e.r180));

    const classes = [];
    for (const [assetClass, list] of groups.entries()) {
        if (list.length === 0) continue;
        const r30 = avgOf(list, e => Number(e.r30));
        const r90 = avgOf(list, e => Number(e.r90));
        const r180 = avgOf(list, e => Number(e.r180));
        const avgTer = avgOf(list, e => Number(e.ter));
        const avgYield = avgOf(list, e => Number(e.yield));

        const relMed = (r90 - univR90) * 0.65 + (r180 - univR180) * 0.35;
        const rsRatio = Number((100 + Math.max(-18, Math.min(18, relMed * 0.55))).toFixed(2));
        const shortSpread = (r30 - univR30) - (r90 - univR90) / 3;
        const rsMomentum = Number((100 + Math.max(-18, Math.min(18, shortSpread * 0.85))).toFixed(2));

        let quadrant = "Lagging";
        if (rsRatio >= 100 && rsMomentum >= 100) quadrant = "Leading";
        else if (rsRatio >= 100 && rsMomentum < 100) quadrant = "Weakening";
        else if (rsRatio < 100 && rsMomentum >= 100) quadrant = "Improving";

        const leader = [...list].sort((a, b) => (Number(b.r90) || -999) - (Number(a.r90) || -999))[0];
        classes.push({
            assetClass,
            count: list.length,
            r30: Number(r30.toFixed(2)),
            r90: Number(r90.toFixed(2)),
            r180: Number(r180.toFixed(2)),
            avgTer: Number(avgTer.toFixed(2)),
            avgYield: Number(avgYield.toFixed(2)),
            rsRatio,
            rsMomentum,
            quadrant,
            topTicker: leader?.ticker || "—"
        });
    }
    classes.sort((a, b) => b.rsRatio - a.rsRatio);
    return { computedAt: new Date().toISOString(), classes };
}

async function getSensStoriesCached() {
    const now = Date.now();
    if (alertsState.sensCache.items.length > 0 && now - alertsState.sensCache.fetchedAt < 5 * 60 * 1000) {
        return alertsState.sensCache.items;
    }
    try {
        const res = await fetch("/api/sens-data");
        if (res.ok) {
            const data = await res.json();
            const list = Array.isArray(data) ? data : (Array.isArray(data?.stories) ? data.stories : []);
            if (list.length > 0) {
                alertsState.sensCache = { fetchedAt: now, items: list };
                return list;
            }
        }
    } catch {}
    const fallback = (state?.dividendRegistry || []).map((d, idx) => ({
        id: d.id || `div_sens_${idx}`,
        companyTicker: d.ticker,
        title: `${d.ticker} Distribution Declaration — R${Number(d.amount || d.dividend_per_share || 0).toFixed(4)}/unit`,
        category: "Distribution Declaration",
        summary: `Ex-Div: ${d.ex_date || d.exDate || "TBA"} | Pay Date: ${d.payment_date || d.payDate || "TBA"}`,
        date: d.declaration_date || d.ex_date || new Date().toISOString().split("T")[0]
    }));
    alertsState.sensCache = { fetchedAt: now, items: fallback };
    return fallback;
}

// ─── Rule CRUD & Starter ETF Rules ────────────────────────────────────────────
function createRule(payload) {
    const atype = String(payload.alert_type || "price").toLowerCase().trim();
    if (!TYPE_MAP.has(atype)) throw new Error(`Unknown alert trigger type: ${atype}`);

    const cleanTicker = payload.ticker && String(payload.ticker).trim() !== ""
        ? String(payload.ticker).toUpperCase().replace(".JO", "").trim()
        : null;

    const channels = Array.isArray(payload.channels) && payload.channels.length > 0
        ? payload.channels
        : ["in_app"];

    const rule = {
        id: payload.id || `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: String(payload.name || "Untitled ETF Alert").trim(),
        alert_type: atype,
        ticker: cleanTicker,
        condition_metric: String(payload.condition_metric || TYPE_MAP.get(atype).defaultMetric),
        condition_operator: String(payload.condition_operator || TYPE_MAP.get(atype).defaultOp),
        threshold_value: payload.threshold_value !== undefined && payload.threshold_value !== "" && payload.threshold_value !== null
            ? Number(payload.threshold_value)
            : null,
        keyword: payload.keyword ? String(payload.keyword).trim() : null,
        severity: payload.severity || "Medium",
        cooldown_minutes: Math.max(0, parseInt(payload.cooldown_minutes ?? 60, 10) || 0),
        frequency: payload.frequency || "realtime",
        channels,
        is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : true,
        hit_count: Number(payload.hit_count || 0),
        last_triggered_at: payload.last_triggered_at || null,
        created_at: payload.created_at || new Date().toISOString()
    };

    const idx = alertsState.rules.findIndex(r => r.id === rule.id);
    if (idx >= 0) alertsState.rules[idx] = rule;
    else alertsState.rules.unshift(rule);
    saveJson(STORAGE_KEY_RULES, alertsState.rules);
    return rule;
}

export function seedDefaultEtfRules() {
    const existingNames = new Set(alertsState.rules.map(r => r.name));
    const etfSet = new Set((state?.etfs || []).map(e => e.ticker));
    const pick = (candidates) => candidates.find(t => etfSet.has(t)) || (state?.etfs?.[0]?.ticker || "STX40");

    const top40 = pick(["STX40", "SYGT40", "ETFT40"]);
    const global = pick(["STXNDQ", "SYGWD", "STX500", "STXWDM"]);
    const divEtf = pick(["STXDIV", "DIVTRX", "ETFBND"]);

    const starter = [
        {
            name: `${top40} Technical Oversold (RSI < 35)`,
            alert_type: "technical",
            ticker: top40,
            condition_metric: "rsi_14",
            condition_operator: "lt",
            threshold_value: 35,
            severity: "High",
            cooldown_minutes: 120,
            frequency: "realtime",
            channels: ["in_app", "telegram", "email"]
        },
        {
            name: `${global} 52-Week High Breakout (<= 1.5%)`,
            alert_type: "week52_breakout",
            ticker: global,
            condition_metric: "high_52w",
            condition_operator: "lte",
            threshold_value: 1.5,
            severity: "Medium",
            cooldown_minutes: 240,
            frequency: "realtime",
            channels: ["in_app", "telegram"]
        },
        {
            name: "High-Conviction 10-Factor ETF Score (>= 75/100)",
            alert_type: "opportunity",
            ticker: null,
            condition_metric: "opportunity_score",
            condition_operator: "gte",
            threshold_value: 75,
            severity: "High",
            cooldown_minutes: 360,
            frequency: "daily_digest",
            channels: ["in_app", "email"]
        },
        {
            name: "USD/ZAR Offshore Hedge Watch (>= R18.50)",
            alert_type: "fx_macro",
            ticker: null,
            condition_metric: "usd_zar",
            condition_operator: "gte",
            threshold_value: 18.5,
            severity: "Medium",
            cooldown_minutes: 360,
            frequency: "realtime",
            channels: ["in_app", "telegram"]
        },
        {
            name: "Upcoming ETF Ex-Div / LDT Countdown (<= 14 Days)",
            alert_type: "dividend_event",
            ticker: null,
            condition_metric: "ex_div_days",
            condition_operator: "lte",
            threshold_value: 14,
            severity: "Medium",
            cooldown_minutes: 720,
            frequency: "daily_digest",
            channels: ["in_app", "email"]
        },
        {
            name: "Portfolio Single-ETF Concentration Guard (>= 30%)",
            alert_type: "portfolio_risk",
            ticker: null,
            condition_metric: "top_holding_weight_pct",
            condition_operator: "gte",
            threshold_value: 30,
            severity: "High",
            cooldown_minutes: 360,
            frequency: "realtime",
            channels: ["in_app", "telegram", "email"]
        },
        {
            name: "ETF Asset-Class Rotation: Leading Quadrant",
            alert_type: "asset_rotation",
            ticker: null,
            condition_metric: "quadrant",
            condition_operator: "contains",
            keyword: "Leading",
            severity: "Info",
            cooldown_minutes: 720,
            frequency: "daily_digest",
            channels: ["in_app"]
        },
        {
            name: `${divEtf} / All ETFs SENS Distribution Notice`,
            alert_type: "sens",
            ticker: null,
            condition_metric: "keyword",
            condition_operator: "contains",
            keyword: "Distribution",
            severity: "Medium",
            cooldown_minutes: 360,
            frequency: "realtime",
            channels: ["in_app"]
        },
        {
            name: "ETF Portfolio Drawdown Protection (<= -8%)",
            alert_type: "portfolio_drawdown",
            ticker: null,
            condition_metric: "etf_drawdown_pct",
            condition_operator: "lte",
            threshold_value: -8,
            severity: "Critical",
            cooldown_minutes: 180,
            frequency: "realtime",
            channels: ["in_app", "browser_push", "telegram", "email"]
        },
        {
            name: "High TER Fee Watch (>= 0.75%) & Quality Gate",
            alert_type: "ter_quality",
            ticker: null,
            condition_metric: "ter_pct",
            condition_operator: "gte",
            threshold_value: 0.75,
            severity: "Medium",
            cooldown_minutes: 720,
            frequency: "daily_digest",
            channels: ["in_app"]
        }
    ];

    let seededCount = 0;
    starter.forEach(item => {
        if (!existingNames.has(item.name)) {
            createRule(item);
            seededCount++;
        }
    });
    return { seededCount, totalRules: alertsState.rules.length };
}

function recordEvent(rule, { ticker, title, message, observed_value, payload = {} }) {
    const nowIso = new Date().toISOString();
    rule.last_triggered_at = nowIso;
    rule.hit_count = Number(rule.hit_count || 0) + 1;

    const ev = {
        id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        rule_id: rule.id,
        rule_name: rule.name,
        alert_type: rule.alert_type,
        ticker: ticker || rule.ticker || null,
        severity: rule.severity || "Medium",
        title: String(title || rule.name).slice(0, 220),
        message: String(message || ""),
        observed_value: String(observed_value ?? ""),
        payload,
        frequency: rule.frequency || "realtime",
        channels: rule.channels || ["in_app"],
        is_acknowledged: false,
        acknowledged_at: null,
        triggered_at: nowIso
    };

    alertsState.events.unshift(ev);
    alertsState.events = alertsState.events.slice(0, 400);
    return ev;
}

// ─── Core 13-Trigger Evaluation Engine ────────────────────────────────────────
export async function evaluateAlertRules({ respectCooldown = false, silent = false } = {}) {
    hydrateAlertsState();
    if (alertsState.evaluating) return { rules_evaluated: 0, events_triggered: 0, events: [] };
    alertsState.evaluating = true;

    const evalBtn = document.getElementById("btn-alerts-evaluate");
    if (evalBtn && !silent) {
        evalBtn.disabled = true;
        evalBtn.innerHTML = `<i data-lucide="loader-2" class="alerts-spin" style="width:13px; height:13px;"></i> Sweeping 13 Triggers...`;
        if (window.lucide) window.lucide.createIcons();
    }

    try {
        const nowMs = Date.now();
        const activeRules = alertsState.rules.filter(r => r.is_active);
        const etfs = state?.etfs || [];
        const etfMap = new Map(etfs.map(e => [e.ticker, e]));
        const triggered = [];

        const tickersToLoad = new Set();
        activeRules.forEach(r => {
            if (r.ticker && ["price", "technical", "momentum_shock", "week52_breakout", "portfolio_drawdown"].includes(r.alert_type)) {
                const etf = etfMap.get(r.ticker);
                if (etf && etf.needsDbHistoryFetch) tickersToLoad.add(r.ticker);
            }
        });
        if (tickersToLoad.size > 0) {
            await Promise.all([...tickersToLoad].map(tk => ensureEtfHistoryLoaded(tk).catch(() => {})));
        }

        let oppScoresCache = null;
        let sensStoriesCache = null;
        let macroCache = null;
        let regimeCache = null;
        let portfolioCache = undefined;
        let rotationCache = null;

        const getOpportunityScores = async () => {
            if (oppScoresCache) return oppScoresCache;
            const [sarb, fx, cpi] = await Promise.all([
                getSarbCycle().catch(() => ({ cycle: -1 })),
                getExchangeRateCycle().catch(() => ({ cycle: -1 })),
                getSaCpi().catch(() => ({ cycle: 0 }))
            ]);
            const raw = buildFeatureMatrix(etfs, sarb.cycle ?? -1, fx.cycle ?? -1, cpi.cycle ?? 0);
            const norm = normalizeFeatures(raw);
            const scored = computeCompositeScores(norm, MANDATE_WEIGHTS.growth);
            const rawByTicker = new Map(raw.map(r => [r.ticker, r]));
            const rawVals = scored.map(s => Number(s.compositeScore || 0));
            const minS = Math.min(...rawVals);
            const maxS = Math.max(...rawVals);
            const spanS = maxS - minS;

            oppScoresCache = scored.map(row => {
                const r0 = rawByTicker.get(row.ticker) || {};
                const etf = etfMap.get(row.ticker);
                const val = Number(row.compositeScore || 0);
                const mlPct = spanS > 1e-6 ? ((val - minS) / spanS) * 100 : Math.max(0, Math.min(100, val * 100));

                let qScore = mlPct;
                try {
                    const canon = getCanonicalScoreRecord(row.ticker);
                    if (canon && canon.overallScore !== undefined) qScore = Number(canon.overallScore);
                    else if (etf) {
                        const calc = calculateEtfQualityScore(etf);
                        if (calc && calc.overallScore !== undefined) qScore = Number(calc.overallScore);
                    }
                } catch {}

                return {
                    ticker: row.ticker,
                    opportunity_score: Number(Math.max(0, Math.min(100, qScore)).toFixed(1)),
                    ml_composite_score: Number(Math.max(0, Math.min(100, mlPct)).toFixed(1)),
                    sharpe_ratio: Number((r0.sharpe || 0).toFixed(2)),
                    r250: etf && etf.r250 !== null && etf.r250 !== undefined ? Number(etf.r250) : Number(((r0.r1y || 0) * 100).toFixed(2))
                };
            });
            return oppScoresCache;
        };

        const getMacroSnapshot = async () => {
            if (macroCache) return macroCache;
            const [sarb, fx, cpi] = await Promise.all([
                getSarbCycle().catch(() => ({ cycleName: "Easing", repoRate: 7.5 })),
                getExchangeRateCycle().catch(() => ({ rate: state?.usdZarRate || 16.5, cycleName: "Stable" })),
                getSaCpi().catch(() => ({ cpiRate: 4.5, cycleName: "Stable" }))
            ]);
            const spot = Number(fx.rate || state?.usdZarRate || 16.5);
            const fx1yPct = fx.change1yPct !== undefined ? Number(fx.change1yPct) : Number(((state?.fxChange1y || 0) * 100).toFixed(2));
            macroCache = {
                usd_zar: Number(spot.toFixed(4)),
                fx_change_1y_pct: Number(fx1yPct.toFixed(2)),
                sarb_cycle: String(sarb.cycleName || "Easing"),
                repo_rate: sarb.repoRate ?? 7.5,
                sa_cpi_pct: Number(cpi.cpiRate ?? cpi.latestCpi ?? 4.5)
            };
            return macroCache;
        };

        const getPortfolio = () => {
            if (portfolioCache === undefined) portfolioCache = computeCurrentPortfolioSnapshot();
            return portfolioCache;
        };

        for (const rule of activeRules) {
            if (respectCooldown && rule.last_triggered_at && rule.cooldown_minutes > 0) {
                const elapsedMin = (nowMs - new Date(rule.last_triggered_at).getTime()) / 60000;
                if (elapsedMin < rule.cooldown_minutes) continue;
            }

            const atype = rule.alert_type;
            const metric = rule.condition_metric;
            const op = rule.condition_operator;
            const thr = rule.threshold_value;
            const kw = String(rule.keyword || "").trim().toLowerCase();

            // 1. PRICE
            if (atype === "price" && rule.ticker) {
                const etf = etfMap.get(rule.ticker);
                const pxZar = getEtfLatestPrice(etf);
                if (pxZar !== null) {
                    const isUsd = metric === "price_usd";
                    const fxRate = Number(state?.usdZarRate) || 16.5;
                    const obs = isUsd ? Number((pxZar / fxRate).toFixed(2)) : Number(pxZar.toFixed(2));
                    if (compareNumeric(obs, op, thr)) {
                        const sym = isUsd ? "$" : "R";
                        triggered.push(recordEvent(rule, {
                            ticker: rule.ticker,
                            title: `ETF Price Alert: ${rule.ticker} @ ${sym}${obs.toFixed(2)}`,
                            message: `${rule.name}: ${rule.ticker} (${etf?.name || ""}) trading at ${sym}${obs.toFixed(2)}, satisfying ${opSymbol(op)} ${sym}${Number(thr).toFixed(2)}.`,
                            observed_value: `${sym}${obs.toFixed(2)}`,
                            payload: { price_zar: pxZar, observed: obs, threshold: thr }
                        }));
                    }
                }
            }
            // 2. TECHNICAL
            else if (atype === "technical" && rule.ticker) {
                const etf = etfMap.get(rule.ticker);
                const ind = etf ? calcTechnicalIndicators(etf.history) : {};
                const val = ind[metric];
                if (compareNumeric(val, op, thr)) {
                    const unit = ["sma_200_pct", "sma_50_200_spread", "volatility_90d"].includes(metric) ? "%" : "";
                    triggered.push(recordEvent(rule, {
                        ticker: rule.ticker,
                        title: `Technical Signal: ${rule.ticker} (${metric} = ${val}${unit})`,
                        message: `${rule.name}: ${rule.ticker} ${metric} reached ${val}${unit} (${opSymbol(op)} ${thr}${unit}). Latest price: ${fmtZar(ind.latest)}.`,
                        observed_value: `${val}${unit}`,
                        payload: { metric, value: val, threshold: thr }
                    }));
                }
            }
            // 3. 10-FACTOR OPPORTUNITY & ML SCORE
            else if (atype === "opportunity") {
                const scores = await getOpportunityScores();
                const candidates = rule.ticker ? scores.filter(s => s.ticker === rule.ticker) : scores;
                const matched = candidates
                    .filter(s => compareNumeric(s[metric], op, thr))
                    .sort((a, b) => (op === "lt" || op === "lte") ? a[metric] - b[metric] : b[metric] - a[metric]);
                if (matched.length > 0) {
                    const top = matched[0];
                    const etf = etfMap.get(top.ticker);
                    const suffix = metric.includes("score") ? "/100" : metric === "r250" ? "%" : "";
                    const extra = matched.length > 1 ? ` (+${matched.length - 1} other ETFs)` : "";
                    triggered.push(recordEvent(rule, {
                        ticker: top.ticker,
                        title: `ETF Opportunity Trigger: ${top.ticker} (${top[metric]}${suffix})`,
                        message: `${rule.name}: ${top.ticker} (${etf?.assetClass || "ETF"}) scored ${top[metric]}${suffix} on ${metric} (${opSymbol(op)} ${thr}${suffix})${extra}.`,
                        observed_value: `${top[metric]}${suffix}`,
                        payload: { ...top, matched_count: matched.length }
                    }));
                }
            }
            // 4. SENS KEYWORD
            else if (atype === "sens") {
                if (!sensStoriesCache) sensStoriesCache = await getSensStoriesCached();
                const seenIds = new Set(alertsState.events.filter(e => e.rule_id === rule.id && e.payload?.sens_key).map(e => e.payload.sens_key));
                const etfTickers = new Set(etfs.map(e => e.ticker));
                for (const story of sensStoriesCache.slice(0, 60)) {
                    const tk = String(story.companyTicker || story.ticker || "").toUpperCase();
                    if (rule.ticker && tk !== rule.ticker) continue;
                    const blob = `${story.title || ""} ${story.headline || ""} ${story.category || ""} ${story.summary || ""} ${tk}`.toLowerCase();
                    if (!rule.ticker && tk && !etfTickers.has(tk) && !blob.includes("etf") && !blob.includes("distribution")) continue;
                    const sensKey = story.id || `${tk}_${(story.title || "").slice(0, 40)}_${story.date || ""}`;
                    if (seenIds.has(sensKey)) continue;
                    if (!kw || blob.includes(kw)) {
                        triggered.push(recordEvent(rule, {
                            ticker: tk || rule.ticker || "JSE",
                            title: `ETF SENS Notice [${tk || "JSE"}]: ${(story.title || story.headline || "Disclosure").slice(0, 90)}`,
                            message: `${story.category || "SENS"} (${story.date || "Recent"}): ${(story.summary || story.title || "").slice(0, 200)}`,
                            observed_value: story.category || "SENS Match",
                            payload: { sens_key: sensKey, date: story.date, keyword: rule.keyword }
                        }));
                        break;
                    }
                }
            }
            // 5. FX & SARB MACRO
            else if (atype === "fx_macro") {
                const macro = await getMacroSnapshot();
                if (metric === "sarb_cycle") {
                    const targetKw = kw || "easing";
                    if (macro.sarb_cycle.toLowerCase().includes(targetKw)) {
                        triggered.push(recordEvent(rule, {
                            ticker: "MACRO",
                            title: `SARB Cycle Alert: ${macro.sarb_cycle} (${macro.repo_rate}%)`,
                            message: `${rule.name}: SARB policy cycle is ${macro.sarb_cycle} (Repo: ${macro.repo_rate}%, USD/ZAR: R${macro.usd_zar.toFixed(2)}, CPI: ${macro.sa_cpi_pct}%).`,
                            observed_value: `${macro.sarb_cycle} (${macro.repo_rate}%)`,
                            payload: macro
                        }));
                    }
                } else {
                    const val = macro[metric];
                    if (compareNumeric(val, op, thr)) {
                        const fmtVal = metric === "usd_zar" ? `R${val.toFixed(2)}` : `${val.toFixed(2)}%`;
                        triggered.push(recordEvent(rule, {
                            ticker: metric === "usd_zar" || metric.startsWith("fx") ? "USD/ZAR" : "MACRO",
                            title: `FX / Macro Trigger: ${metric.toUpperCase()} = ${fmtVal}`,
                            message: `${rule.name}: Observed ${fmtVal} satisfied ${opSymbol(op)} ${thr}. Impacts offshore & rate-sensitive JSE ETFs.`,
                            observed_value: fmtVal,
                            payload: macro
                        }));
                    }
                }
            }
            // 6. MARKET REGIME
            else if (atype === "market_regime") {
                if (!regimeCache) regimeCache = computeEtfMarketRegime();
                let matched = false;
                let obsVal = regimeCache.regime;
                if (metric === "regime") {
                    matched = regimeCache.regime.toLowerCase().includes(kw || "high_vol");
                } else {
                    const val = regimeCache[metric];
                    matched = compareNumeric(val, op, thr);
                    obsVal = `${val}%`;
                }
                if (matched) {
                    triggered.push(recordEvent(rule, {
                        ticker: "JSE-ETF",
                        title: `ETF Market Regime Alert: ${regimeCache.regime}`,
                        message: `JSE ETF regime classified as ${regimeCache.regime} (30D Breadth: ${regimeCache.breadth_30d_pct}%, Above SMA200: ${regimeCache.above_sma200_pct}%, Avg 1D Move: ${regimeCache.avg_abs_daily_pct}%).`,
                        observed_value: obsVal,
                        payload: regimeCache
                    }));
                }
            }
            // 7. PORTFOLIO RISK (Concentration / Drift / HHI / TER / Offshore)
            else if (atype === "portfolio_risk") {
                const port = getPortfolio();
                if (port) {
                    const mapVal = {
                        top_holding_weight_pct: port.topWeightPct,
                        max_drift_pct: port.maxDriftPct,
                        hhi_index: port.hhiIndex,
                        weighted_ter_pct: port.weightedTerPct,
                        offshore_weight_pct: port.offshoreWeightPct
                    };
                    const val = mapVal[metric];
                    if (compareNumeric(val, op, thr)) {
                        const unit = metric === "hhi_index" ? "" : "%";
                        triggered.push(recordEvent(rule, {
                            ticker: port.topTicker || "PORTFOLIO",
                            title: `Portfolio Risk [${port.source}]: ${metric} = ${val}${unit}`,
                            message: `${rule.name}: ${port.source} ${metric} is ${val}${unit} (Top: ${port.topTicker} ${port.topWeightPct}%, Max Drift: ${port.maxDriftPct}%, TER: ${port.weightedTerPct}%, Offshore: ${port.offshoreWeightPct}%).`,
                            observed_value: `${val}${unit}`,
                            payload: { source: port.source, topTicker: port.topTicker, value: val }
                        }));
                    }
                }
            }
            // 8. MOMENTUM SHOCK
            else if (atype === "momentum_shock") {
                const pool = rule.ticker ? [etfMap.get(rule.ticker)].filter(Boolean) : etfs;
                let best = null;
                for (const etf of pool) {
                    const val = metric === "r30"
                        ? (etf.r30 !== null && etf.r30 !== undefined ? Number(etf.r30) : null)
                        : calcTechnicalIndicators(etf.history)[metric];
                    if (compareNumeric(val, op, thr)) {
                        if (!best || Math.abs(val) > Math.abs(best.val)) best = { etf, val };
                    }
                }
                if (best) {
                    const unit = metric === "zscore_20d" ? "σ" : "%";
                    triggered.push(recordEvent(rule, {
                        ticker: best.etf.ticker,
                        title: `ETF Momentum Shock: ${best.etf.ticker} (${best.val > 0 ? "+" : ""}${best.val}${unit})`,
                        message: `${rule.name}: ${best.etf.ticker} (${best.etf.name}) hit ${best.val}${unit} on ${metric} (${opSymbol(op)} ${thr}${unit}).`,
                        observed_value: `${best.val}${unit}`,
                        payload: { metric, value: best.val, threshold: thr }
                    }));
                }
            }
            // 9. 52-WEEK BREAKOUT
            else if (atype === "week52_breakout") {
                const pool = rule.ticker ? [etfMap.get(rule.ticker)].filter(Boolean) : etfs;
                const isLow = metric === "low_52w";
                const maxDist = thr !== null && !isNaN(thr) ? Number(thr) : 1.5;
                const matches = [];
                for (const etf of pool) {
                    const ind = calcTechnicalIndicators(etf.history);
                    if (ind.high_52w === undefined) continue;
                    const dist = isLow ? ind.dist_low_pct : ind.dist_high_pct;
                    if (dist <= maxDist) matches.push({ etf, ind, dist });
                }
                if (matches.length > 0) {
                    matches.sort((a, b) => a.dist - b.dist);
                    const top = matches[0];
                    const refPx = isLow ? top.ind.low_52w : top.ind.high_52w;
                    const tag = isLow ? "52W Low" : "52W High";
                    const extra = matches.length > 1 ? ` (+${matches.length - 1} other ETFs)` : "";
                    triggered.push(recordEvent(rule, {
                        ticker: top.etf.ticker,
                        title: `${tag} Breakout: ${top.etf.ticker} @ ${fmtZar(top.ind.latest)}`,
                        message: `${rule.name}: ${top.etf.ticker} is within ${top.dist.toFixed(2)}% of its ${tag} (${fmtZar(refPx)})${extra}.`,
                        observed_value: `${tag} (${top.dist.toFixed(2)}%)`,
                        payload: { latest: top.ind.latest, high_52w: top.ind.high_52w, low_52w: top.ind.low_52w }
                    }));
                }
            }
            // 10. DIVIDENDS & EX-DIV COUNTDOWN
            else if (atype === "dividend_event") {
                if (metric === "distribution_yield") {
                    const pool = rule.ticker ? [etfMap.get(rule.ticker)].filter(Boolean) : etfs;
                    const matched = pool.filter(e => compareNumeric(Number(e.yield || 0), op, thr)).sort((a, b) => Number(b.yield || 0) - Number(a.yield || 0));
                    if (matched.length > 0) {
                        const top = matched[0];
                        triggered.push(recordEvent(rule, {
                            ticker: top.ticker,
                            title: `ETF Yield Trigger: ${top.ticker} (${Number(top.yield).toFixed(2)}%)`,
                            message: `${rule.name}: ${top.ticker} (${top.assetClass}) yield is ${Number(top.yield).toFixed(2)}% (${opSymbol(op)} ${thr}%).${matched.length > 1 ? ` ${matched.length} ETFs qualify.` : ""}`,
                            observed_value: `${Number(top.yield).toFixed(2)}% Yield`,
                            payload: { yield_pct: Number(top.yield) }
                        }));
                    }
                } else if (metric === "ex_div_days") {
                    const today = new Date(); today.setHours(0, 0, 0, 0);
                    const maxDays = thr !== null && !isNaN(thr) ? Number(thr) : 14;
                    const divs = (state?.dividendRegistry || []).filter(d => !rule.ticker || d.ticker === rule.ticker);
                    const upcoming = [];
                    divs.forEach(d => {
                        const rawDate = d.ex_date || d.exDate || d.ldt_date || d.ldtDate;
                        if (!rawDate) return;
                        const dt = new Date(rawDate);
                        if (isNaN(dt.getTime())) return;
                        const diffDays = Math.round((dt.getTime() - today.getTime()) / 86400000);
                        if (diffDays >= 0 && diffDays <= maxDays) upcoming.push({ d, diffDays, rawDate });
                    });
                    upcoming.sort((a, b) => a.diffDays - b.diffDays);
                    if (upcoming.length > 0) {
                        const next = upcoming[0];
                        const amt = Number(next.d.amount ?? next.d.dividend_per_share ?? 0);
                        triggered.push(recordEvent(rule, {
                            ticker: next.d.ticker,
                            title: `Upcoming Ex-Div / LDT: ${next.d.ticker} in ${next.diffDays}d`,
                            message: `${rule.name}: ${next.d.ticker} goes ex-dividend on ${next.rawDate} (${next.diffDays}d, Est. R${amt.toFixed(4)}/unit).${upcoming.length > 1 ? ` +${upcoming.length - 1} more upcoming.` : ""}`,
                            observed_value: `T-${next.diffDays}d (${next.rawDate})`,
                            payload: { ticker: next.d.ticker, ex_date: next.rawDate, days_until: next.diffDays }
                        }));
                    }
                } else {
                    const divs = (state?.dividendRegistry || []).filter(d => !rule.ticker || d.ticker === rule.ticker);
                    const hit = divs.find(d => JSON.stringify(d).toLowerCase().includes(kw || "dividend"));
                    if (hit) {
                        const amt = Number(hit.amount ?? hit.dividend_per_share ?? 0);
                        triggered.push(recordEvent(rule, {
                            ticker: hit.ticker || rule.ticker || "ETF",
                            title: `ETF Distribution Declaration: ${hit.ticker} (R${amt.toFixed(4)}/unit)`,
                            message: `${rule.name}: Matched distribution for ${hit.ticker} (Ex-Date: ${hit.ex_date || hit.exDate || "TBA"}).`,
                            observed_value: `R${amt.toFixed(4)}/unit`,
                            payload: { ticker: hit.ticker, amount: amt }
                        }));
                    }
                }
            }
            // 11. DRAWDOWN / UNREALIZED P&L
            else if (atype === "portfolio_drawdown") {
                if (metric === "unrealized_pnl_pct") {
                    const port = getPortfolio();
                    if (port && compareNumeric(port.unrealizedPnlPct, op, thr)) {
                        triggered.push(recordEvent(rule, {
                            ticker: "PORTFOLIO",
                            title: `Portfolio P&L Guard [${port.source}]: ${port.unrealizedPnlPct >= 0 ? "+" : ""}${port.unrealizedPnlPct}%`,
                            message: `${rule.name}: ${port.source} unrealized P&L / 30D return reached ${port.unrealizedPnlPct}% (${opSymbol(op)} ${thr}%).`,
                            observed_value: `${port.unrealizedPnlPct >= 0 ? "+" : ""}${port.unrealizedPnlPct}%`,
                            payload: { source: port.source, unrealized_pnl_pct: port.unrealizedPnlPct }
                        }));
                    }
                } else {
                    const port = getPortfolio();
                    const pool = rule.ticker
                        ? [etfMap.get(rule.ticker)].filter(Boolean)
                        : (port ? port.holdings.map(h => etfMap.get(h.ticker)).filter(Boolean) : etfs);
                    let worst = null;
                    for (const etf of pool) {
                        const ind = calcTechnicalIndicators(etf.history);
                        if (ind.drawdown_pct === undefined) continue;
                        if (compareNumeric(ind.drawdown_pct, op, thr)) {
                            if (!worst || ind.drawdown_pct < worst.ind.drawdown_pct) worst = { etf, ind };
                        }
                    }
                    if (worst) {
                        triggered.push(recordEvent(rule, {
                            ticker: worst.etf.ticker,
                            title: `ETF Drawdown Alert: ${worst.etf.ticker} (${worst.ind.drawdown_pct}%)`,
                            message: `${rule.name}: ${worst.etf.ticker} is down ${worst.ind.drawdown_pct}% from its 52W peak of ${fmtZar(worst.ind.high_52w)} (now ${fmtZar(worst.ind.latest)}).`,
                            observed_value: `${worst.ind.drawdown_pct}%`,
                            payload: { drawdown_pct: worst.ind.drawdown_pct, peak: worst.ind.high_52w }
                        }));
                    }
                }
            }
            // 12. ASSET-CLASS ROTATION (RRG)
            else if (atype === "asset_rotation") {
                if (!rotationCache) rotationCache = computeAssetClassRotation();
                const targetKw = kw || "leading";
                const matched = (rotationCache.classes || []).filter(c =>
                    c.quadrant.toLowerCase().includes(targetKw) || c.assetClass.toLowerCase().includes(targetKw)
                );
                if (matched.length > 0) {
                    const top = matched[0];
                    triggered.push(recordEvent(rule, {
                        ticker: top.topTicker !== "—" ? top.topTicker : top.assetClass,
                        title: `Asset-Class Rotation [${top.assetClass}]: ${top.quadrant}`,
                        message: `${rule.name}: ${top.assetClass} (${top.count} ETFs, lead ${top.topTicker}) is in ${top.quadrant} quadrant (RS-Ratio: ${top.rsRatio}, RS-Mom: ${top.rsMomentum}, Avg 90D: ${top.r90}%).`,
                        observed_value: `${top.quadrant} (${top.rsRatio})`,
                        payload: top
                    }));
                }
            }
            // 13. TER COST, LIFECYCLE & DATA QUALITY GATE
            else if (atype === "ter_quality") {
                if (metric === "ter_pct") {
                    const port = getPortfolio();
                    const pool = rule.ticker
                        ? [etfMap.get(rule.ticker)].filter(Boolean)
                        : (port && port.holdings.length > 0 ? port.holdings.map(h => etfMap.get(h.ticker)).filter(Boolean) : etfs);
                    const hits = pool.filter(e => compareNumeric(Number(e.ter || 0), op, thr)).sort((a, b) => Number(b.ter || 0) - Number(a.ter || 0));
                    if (hits.length > 0) {
                        const top = hits[0];
                        triggered.push(recordEvent(rule, {
                            ticker: top.ticker,
                            title: `High TER Fee Alert: ${top.ticker} (${Number(top.ter).toFixed(2)}%)`,
                            message: `${rule.name}: ${top.ticker} (${top.issuer || "ETF"}) carries a TER of ${Number(top.ter).toFixed(2)}% (${opSymbol(op)} ${thr}%).${hits.length > 1 ? ` ${hits.length} ETFs exceed threshold.` : ""}`,
                            observed_value: `${Number(top.ter).toFixed(2)}% TER`,
                            payload: { ter: Number(top.ter), count: hits.length }
                        }));
                    }
                } else if (metric === "lifecycle_status") {
                    const targetKw = kw || "suspended";
                    const hits = etfs.filter(m => (!rule.ticker || m.ticker === rule.ticker) && String(m.listingStatus || "Active").toLowerCase().includes(targetKw));
                    if (hits.length > 0) {
                        const top = hits[0];
                        triggered.push(recordEvent(rule, {
                            ticker: top.ticker,
                            title: `ETF Lifecycle Alert: ${top.ticker} (${top.listingStatus})`,
                            message: `${rule.name}: ${top.ticker} (${top.name}) status is ${top.listingStatus}.`,
                            observed_value: top.listingStatus,
                            payload: { status: top.listingStatus }
                        }));
                    }
                } else {
                    try {
                        const audit = computeDataQualityAudit(etfs);
                        const issues = audit?.issues || audit?.exceptions || [];
                        const targetKw = kw || "warning";
                        const hit = issues.find(i => (!rule.ticker || i.ticker === rule.ticker) && JSON.stringify(i).toLowerCase().includes(targetKw));
                        if (hit) {
                            triggered.push(recordEvent(rule, {
                                ticker: hit.ticker || "DATA-QC",
                                title: `Data Quality Gate: ${hit.ticker || "Universe"} (${audit.overallScore ?? audit.healthScore ?? "—"}/100)`,
                                message: `${hit.message || hit.issue || "Data quality exception detected"}`,
                                observed_value: String(hit.severity || "GATE").toUpperCase(),
                                payload: { healthScore: audit.overallScore ?? audit.healthScore }
                            }));
                        }
                    } catch {}
                }
            }
        }

        saveJson(STORAGE_KEY_RULES, alertsState.rules);
        saveJson(STORAGE_KEY_EVENTS, alertsState.events);

        if (triggered.length > 0) {
            sendBrowserPushIfEnabled(triggered);
            if (!silent) triggered.slice(0, 2).forEach(ev => showToastAlert(ev));
        }

        // Dispatch real-time external channel notifications
        let extDispatched = 0, extFailed = 0;
        const realtimeExt = triggered.filter(ev =>
            ev.frequency === "realtime" && (ev.channels || []).some(c => ["telegram", "email", "webhook"].includes(c))
        );
        if (realtimeExt.length > 0) {
            try {
                const res = await fetch("/api/alerts/notifications/dispatch", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ events: realtimeExt })
                });
                if (res.ok) {
                    const d = await res.json();
                    extDispatched = d.sent || 0;
                    extFailed = d.failed || 0;
                }
            } catch {}
        }

        const unread = alertsState.events.filter(e => !e.is_acknowledged).length;
        updateAlertBadge(unread);
        renderAlertsWorkspace(alertsState.containerId);

        if (!silent) {
            const extNote = extDispatched > 0 ? ` · External sent: ${extDispatched}${extFailed ? `, failed: ${extFailed}` : ""}` : "";
            showStatusBanner(
                `Evaluated ${activeRules.length} active ETF rule(s) — triggered ${triggered.length} new alert event(s)${extNote}.`,
                triggered.length > 0 ? "success" : "info"
            );
        }

        return {
            evaluated_at: new Date().toISOString(),
            rules_evaluated: activeRules.length,
            events_triggered: triggered.length,
            notifications_dispatched: extDispatched,
            notifications_failed: extFailed,
            events: triggered
        };
    } finally {
        alertsState.evaluating = false;
        if (evalBtn && !silent) {
            evalBtn.disabled = false;
            evalBtn.innerHTML = `<i data-lucide="play" style="width:13px; height:13px;"></i> Evaluate Active Rules Now`;
            if (window.lucide) window.lucide.createIcons();
        }
    }
}

function buildAlertDigest(hours = 24) {
    const cutoff = Date.now() - hours * 3600 * 1000;
    const rows = alertsState.events.filter(e => new Date(e.triggered_at).getTime() >= cutoff);
    const bySeverity = {}, byType = {};
    rows.forEach(r => {
        bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1;
        byType[r.alert_type] = (byType[r.alert_type] || 0) + 1;
    });
    return {
        window_hours: hours,
        generated_at: new Date().toISOString(),
        total_events: rows.length,
        unacknowledged_events: rows.filter(r => !r.is_acknowledged).length,
        by_severity: bySeverity,
        by_type: byType,
        events: rows.slice(0, 50)
    };
}

function syncAutoSweepTimer() {
    if (alertsState.autoTimerId) {
        clearInterval(alertsState.autoTimerId);
        alertsState.autoTimerId = null;
    }
    if (alertsState.settings.autoSweepEnabled) {
        const mins = Math.max(1, Number(alertsState.settings.autoSweepIntervalMinutes) || 15);
        alertsState.autoTimerId = setInterval(() => {
            evaluateAlertRules({ respectCooldown: true, silent: true });
        }, mins * 60 * 1000);
    }
}

// ─── Server Notification APIs ─────────────────────────────────────────────────
async function loadNotificationChannelState() {
    try {
        const [cfgRes, logsRes] = await Promise.all([
            fetch("/api/alerts/notifications/config"),
            fetch("/api/alerts/notifications/logs?limit=40")
        ]);
        if (cfgRes.ok) alertsState.notifConfig = await cfgRes.json();
        if (logsRes.ok) {
            const d = await logsRes.json();
            alertsState.notifLogs = d.logs || [];
        }
    } catch (e) {
        console.warn("[alerts] Delivery config fetch notice:", e.message);
    }
    if (alertsState.activeSubTab === "delivery") renderDeliveryView();
}

function syncChannelTogglePill(checkboxId, pillId) {
    const chk = document.getElementById(checkboxId);
    const pill = document.getElementById(pillId);
    if (!chk || !pill) return;
    const isOn = Boolean(chk.checked);
    pill.textContent = isOn ? "On" : "Off";
    pill.classList.toggle("is-on", isOn);
}

function setTelegramFeedback(msg, tone = "info", htmlSafe = false) {
    const el = document.getElementById("notif-tg-feedback");
    if (!el) return;
    if (!msg) {
        el.className = "alerts-tg-feedback hide";
        el.textContent = "";
        return;
    }
    el.className = `alerts-tg-feedback ${tone}`;
    if (htmlSafe) el.innerHTML = msg;
    else el.textContent = msg;
}

function updateTelegramReadinessBanner() {
    const el = document.getElementById("notif-tg-readiness");
    if (!el) return;
    const cfg = alertsState.notifConfig || {};
    const isOn = Boolean(document.getElementById("notif-tg-enabled")?.checked);
    const chatId = document.getElementById("notif-tg-chat-id")?.value.trim() || cfg.telegram_chat_id || "";
    const hasToken = Boolean(document.getElementById("notif-tg-token")?.value.trim()) || Boolean(cfg.telegram_token_configured);

    el.classList.remove("is-active", "is-paused");
    if (isOn && hasToken && chatId) {
        el.classList.add("is-active");
        el.innerHTML = `<span class="tg-dot"></span><span><strong>Connected &amp; Active</strong> — alerts will deliver to Chat ID <code>${esc(chatId)}</code>.</span>`;
    } else if (hasToken && chatId && !isOn) {
        el.classList.add("is-paused");
        el.innerHTML = `<span class="tg-dot"></span><span><strong>Saved (Paused)</strong> — switch Telegram <strong>On</strong> above to receive alerts.</span>`;
    } else {
        el.innerHTML = `<span class="tg-dot"></span><span><strong>2-Minute Setup:</strong> Paste your Bot Token, click <strong>Auto-Find Chat ID</strong>, then click <strong>Save &amp; Send Test</strong>.</span>`;
    }
}

async function detectTelegramChatId() {
    const btn = document.getElementById("btn-tg-detect-chat");
    const chipsBox = document.getElementById("notif-tg-detected-chats");
    const tokenInput = document.getElementById("notif-tg-token");
    const tokenVal = tokenInput?.value.trim() || "";
    const hasSavedToken = Boolean(alertsState.notifConfig?.telegram_token_configured);

    if (!tokenVal && !hasSavedToken) {
        setTelegramFeedback("Step 1 first: paste your Bot Token from @BotFather above, then click Auto-Find.", "warn");
        tokenInput?.focus();
        return;
    }

    if (btn) { btn.disabled = true; btn.textContent = "Searching..."; }
    if (chipsBox) chipsBox.innerHTML = "";
    setTelegramFeedback("Checking recent messages sent to your Telegram bot...", "info");

    try {
        const res = await fetch("/api/alerts/notifications/telegram/detect-chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ telegram_bot_token: tokenVal })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

        const chats = data.chats || [];
        if (chats.length === 0) {
            const botUser = data.bot?.username ? `@${esc(data.bot.username)}` : "your bot";
            const botLink = data.bot?.username
                ? `<a href="https://t.me/${encodeURIComponent(data.bot.username)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent); text-decoration:underline; font-weight:700;">Open ${botUser} in Telegram</a>`
                : `Open ${botUser} in Telegram`;
            setTelegramFeedback(`Bot token verified! No messages found yet — ${botLink}, tap <strong>Start</strong> (or send "Hi"), then click <strong>Auto-Find</strong> again.`, "warn", true);
            return;
        }

        const latest = chats[chats.length - 1];
        const chatInput = document.getElementById("notif-tg-chat-id");
        if (chatInput) chatInput.value = latest.chat_id;

        if (chats.length === 1) {
            setTelegramFeedback(`Found chat "${latest.label}" (ID: ${latest.chat_id}). Click "Save & Send Test" below!`, "success");
        } else {
            setTelegramFeedback(`Found ${chats.length} chats. Selected "${latest.label}" — or pick another below:`, "success");
            if (chipsBox) {
                chipsBox.innerHTML = chats.map(c => `
                    <button type="button" class="alerts-tg-chat-chip" data-pick-tg-chat="${esc(c.chat_id)}">
                        <span>${esc(c.label)}</span>
                        <span style="opacity:0.7; font-family:monospace;">${esc(c.chat_id)}</span>
                    </button>
                `).join("");
            }
        }
        updateTelegramReadinessBanner();
    } catch (e) {
        setTelegramFeedback(e.message, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = "Auto-Find"; }
    }
}

async function saveTelegramSettings({ autoEnable = false, sendTest = false } = {}) {
    const saveBtn = document.getElementById("btn-notif-tg-save");
    const testBtn = document.getElementById("btn-notif-test-tg");
    const chk = document.getElementById("notif-tg-enabled");
    const tokenEl = document.getElementById("notif-tg-token");
    const chatEl = document.getElementById("notif-tg-chat-id");

    const tokenVal = tokenEl?.value.trim() || "";
    const chatVal = chatEl?.value.trim() || "";
    const hasSavedToken = Boolean(alertsState.notifConfig?.telegram_token_configured);

    if (autoEnable && chk && !chk.checked) {
        chk.checked = true;
        syncChannelTogglePill("notif-tg-enabled", "notif-tg-status-pill");
    }
    const wantEnabled = Boolean(chk?.checked);

    if ((wantEnabled || sendTest) && !tokenVal && !hasSavedToken) {
        setTelegramFeedback("Step 1: Paste your Bot Token from @BotFather before saving or testing.", "warn");
        tokenEl?.focus();
        return;
    }
    if ((wantEnabled || sendTest) && !chatVal) {
        setTelegramFeedback("Step 2: Enter your Chat ID (or send 'Hi' to your bot and click Auto-Find).", "warn");
        chatEl?.focus();
        return;
    }

    if (saveBtn) saveBtn.disabled = true;
    if (testBtn) { testBtn.disabled = true; if (sendTest) testBtn.textContent = "Saving & Testing..."; }
    setTelegramFeedback(sendTest ? "Saving encrypted token and sending a live Telegram test..." : "Saving Telegram settings...", "info");

    try {
        const payload = {
            telegram_enabled: wantEnabled,
            telegram_chat_id: chatVal
        };
        if (tokenVal) payload.telegram_bot_token = tokenVal;

        const res = await fetch("/api/alerts/notifications/config", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        alertsState.notifConfig = data;
        if (tokenEl) tokenEl.value = "";
        renderDeliveryView();

        if (sendTest) {
            const testRes = await fetch("/api/alerts/notifications/test", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ channel: "telegram" })
            });
            const testData = await testRes.json();
            await loadNotificationChannelState();
            if (testData.sent > 0 && testData.failed === 0) {
                setTelegramFeedback("Saved & delivered! Check your Telegram app for the test confirmation message.", "success");
                showStatusBanner("Telegram connected! Encrypted settings saved and test alert delivered.", "success");
            } else {
                const detail = (testData.results || []).map(r => r.error_detail).filter(Boolean).join(" | ") || testData.message || "Delivery failed.";
                setTelegramFeedback(`Settings saved, but test failed: ${detail}`, "error");
                showStatusBanner(`Telegram test issue — ${detail}`, "error");
            }
        } else {
            setTelegramFeedback(wantEnabled ? "Telegram saved & turned On (encrypted in server vault)." : "Telegram saved (currently paused/Off).", "success");
            showStatusBanner("Telegram settings encrypted (AES-256-GCM) and saved.", "success");
        }
    } catch (e) {
        setTelegramFeedback(`Save failed: ${e.message}`, "error");
        showStatusBanner(`Telegram save failed: ${e.message}`, "error");
    } finally {
        if (saveBtn) saveBtn.disabled = false;
        if (testBtn) { testBtn.disabled = false; testBtn.textContent = "Save & Send Test"; }
    }
}

async function saveNotificationConfig() {
    const btn = document.getElementById("btn-notif-save");
    if (btn) { btn.disabled = true; btn.textContent = "Saving..."; }
    try {
        const payload = {
            telegram_enabled: Boolean(document.getElementById("notif-tg-enabled")?.checked),
            telegram_chat_id: document.getElementById("notif-tg-chat-id")?.value.trim() || "",
            email_enabled: Boolean(document.getElementById("notif-email-enabled")?.checked),
            smtp_host: document.getElementById("notif-smtp-host")?.value.trim() || "",
            smtp_port: Number(document.getElementById("notif-smtp-port")?.value || 587),
            smtp_use_tls: Boolean(document.getElementById("notif-smtp-tls")?.checked),
            smtp_username: document.getElementById("notif-smtp-user")?.value.trim() || "",
            smtp_from_email: document.getElementById("notif-smtp-from")?.value.trim() || "",
            email_recipients: document.getElementById("notif-email-recipients")?.value.trim() || "",
            webhook_enabled: Boolean(document.getElementById("notif-wh-enabled")?.checked),
            webhook_url: document.getElementById("notif-wh-url")?.value.trim() || "",
            min_severity: document.getElementById("notif-min-severity")?.value || "Medium",
            send_alerts: Boolean(document.getElementById("notif-send-alerts")?.checked),
            send_daily_digest: Boolean(document.getElementById("notif-send-digest")?.checked)
        };
        const tgTok = document.getElementById("notif-tg-token")?.value.trim();
        if (tgTok) payload.telegram_bot_token = tgTok;
        const smtpPw = document.getElementById("notif-smtp-pass")?.value.trim();
        if (smtpPw) payload.smtp_password = smtpPw;
        const whSec = document.getElementById("notif-wh-secret")?.value.trim();
        if (whSec) payload.webhook_secret = whSec;

        const res = await fetch("/api/alerts/notifications/config", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        alertsState.notifConfig = data;
        showStatusBanner("Notification settings encrypted (AES-256-GCM) and saved to server vault.", "success");
        renderDeliveryView();
    } catch (e) {
        showStatusBanner(`Save failed: ${e.message}`, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = "Save Encrypted Channel Settings"; }
    }
}

async function clearVaultSecret(which) {
    try {
        const body = which === "telegram" ? { clear_telegram_token: true } : which === "email" ? { clear_smtp_password: true } : { clear_webhook_secret: true };
        const res = await fetch("/api/alerts/notifications/config", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Clear failed");
        alertsState.notifConfig = data;
        showStatusBanner(`Cleared stored ${which} secret from vault.`, "info");
        renderDeliveryView();
    } catch (e) {
        showStatusBanner(`Clear failed: ${e.message}`, "error");
    }
}

async function testNotificationChannel(channel) {
    try {
        showStatusBanner(`Testing ${channel} notification delivery...`, "info");
        const res = await fetch("/api/alerts/notifications/test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ channel })
        });
        const data = await res.json();
        if (data.sent > 0 && data.failed === 0) showStatusBanner(`Test ${channel} delivered (${data.sent} sent).`, "success");
        else if (data.failed > 0) showStatusBanner(`Test issue — ${(data.results || []).map(r => `${r.channel}: ${r.error_detail}`).join(" | ")}`, "error");
        else showStatusBanner(data.message || "No channels enabled to test.", "warn");
        await loadNotificationChannelState();
    } catch (e) {
        showStatusBanner(`Test error: ${e.message}`, "error");
    }
}

async function dispatchDigestNow() {
    try {
        const digest = buildAlertDigest(24);
        alertsState.digestData = digest;
        const res = await fetch("/api/alerts/notifications/dispatch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ digest, force: true })
        });
        const data = await res.json();
        if (data.sent > 0) showStatusBanner(`24H ETF Alert Digest sent (${data.sent} channel(s)).`, "success");
        else showStatusBanner(data.message || `Digest dispatch: 0 sent (${data.failed || 0} failed). Configure Telegram, Email or Webhook first.`, "warn");
        await loadNotificationChannelState();
    } catch (e) {
        showStatusBanner(`Digest error: ${e.message}`, "error");
    }
}

// ─── Full-Page Workspace Renderer (app.html #alerts-workspace-container) ──────
function ensureShellHtml(container) {
    if (container.dataset.shellMounted === "1") return;
    container.dataset.shellMounted = "1";
    container.innerHTML = `
        <div class="alerts-workspace" id="alerts-workspace-root">
            <div class="alerts-hero-header">
                <div>
                    <div class="alerts-hero-eyebrow"><i data-lucide="bell-ring" style="width:13px; height:13px;"></i> Pro 3.0 ETF Surveillance &amp; 13-Trigger Alert Engine</div>
                    <h2 class="alerts-hero-title">JSE ETF Alerts, Triggers &amp; Multi-Channel Delivery</h2>
                    <div class="alerts-hero-sub" id="alerts-hero-meta">All 13 JSE ETF triggers (Price, Technical, 10-Factor Opportunity, SENS, FX/SARB, Regime, Concentration/Drift, Shocks, 52W, Dividends, Drawdown, Asset-Class Rotation &amp; TER/Quality Gate).</div>
                </div>
                <div class="alerts-btn-group">
                    <button type="button" id="btn-alerts-evaluate" class="alerts-btn-primary">
                        <i data-lucide="play" style="width:13px; height:13px;"></i> Evaluate Active Rules Now
                    </button>
                </div>
            </div>

            <div class="alerts-subnav">
                <button type="button" class="alerts-subtab-btn active" data-alerts-subtab="alerts">
                    <i data-lucide="bell" style="width:13px; height:13px;"></i> Alerts &amp; 13 Triggers
                    <span class="alerts-subtab-badge hide" id="alerts-subtab-unread-badge">0</span>
                </button>
                <button type="button" class="alerts-subtab-btn" data-alerts-subtab="delivery">
                    <i data-lucide="send" style="width:13px; height:13px;"></i> Telegram, Email &amp; Push
                </button>
                <button type="button" class="alerts-subtab-btn" data-alerts-subtab="telemetry">
                    <i data-lucide="compass" style="width:13px; height:13px;"></i> Rotation &amp; Telemetry
                </button>
            </div>

            <div class="alerts-status-banner hide" id="alerts-status-banner"></div>

            <div class="alerts-kpi-grid">
                <div class="alerts-kpi-card accent-gold">
                    <span class="alerts-kpi-label">Active ETF Rules</span>
                    <div class="alerts-kpi-value" id="alerts-kpi-active">0 / 0</div>
                    <span class="alerts-kpi-sub" id="alerts-kpi-active-sub">Monitoring JSE ETF universe</span>
                </div>
                <div class="alerts-kpi-card accent-loss">
                    <span class="alerts-kpi-label">Unread Alerts</span>
                    <div class="alerts-kpi-value" id="alerts-kpi-unread">0</div>
                    <span class="alerts-kpi-sub" id="alerts-kpi-unread-sub">0 Critical / High priority</span>
                </div>
                <div class="alerts-kpi-card accent-steel">
                    <span class="alerts-kpi-label">Triggered (24H)</span>
                    <div class="alerts-kpi-value" id="alerts-kpi-24h">0</div>
                    <span class="alerts-kpi-sub" id="alerts-kpi-24h-sub">0 total recorded</span>
                </div>
                <div class="alerts-kpi-card accent-gain">
                    <span class="alerts-kpi-label">JSE ETF Regime</span>
                    <div class="alerts-kpi-value" id="alerts-kpi-regime">NEUTRAL</div>
                    <span class="alerts-kpi-sub" id="alerts-kpi-regime-sub">Breadth &amp; SMA200 pulse</span>
                </div>
            </div>

            <!-- SUBVIEW 1: ALERTS & RULES -->
            <div class="alerts-subview" id="alerts-subview-alerts">
                <div class="alerts-action-bar">
                    <div class="alerts-btn-group">
                        <button type="button" id="btn-alerts-new-rule" class="alerts-btn-gold">
                            <i data-lucide="plus" style="width:13px; height:13px;"></i> New Alert Rule
                        </button>
                        <button type="button" id="btn-alerts-digest" class="alerts-btn-ghost">
                            <i data-lucide="activity" style="width:13px; height:13px;"></i> 24H Digest
                        </button>
                        <button type="button" id="btn-alerts-seed-defaults" class="alerts-btn-ghost">
                            <i data-lucide="sparkles" style="width:13px; height:13px;"></i> Load Starter ETF Rules
                        </button>
                    </div>
                    <div class="alerts-btn-group">
                        <button type="button" id="btn-alerts-ack-all" class="alerts-btn-ghost">
                            <i data-lucide="check-check" style="width:13px; height:13px;"></i> Acknowledge All
                        </button>
                        <button type="button" id="btn-alerts-clear-acked" class="alerts-btn-ghost">
                            <i data-lucide="eraser" style="width:13px; height:13px;"></i> Clear Read
                        </button>
                        <button type="button" id="btn-alerts-export-csv" class="alerts-btn-ghost">
                            <i data-lucide="download" style="width:13px; height:13px;"></i> Export CSV
                        </button>
                    </div>
                </div>

                <!-- Create / Edit Rule Form -->
                <div class="alerts-form-card hide" id="alerts-create-form-card">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <strong id="alert-form-title" style="font-size:12.5px; color:var(--accent); text-transform:uppercase;">Create New ETF Alert Trigger (13 Categories)</strong>
                        <button type="button" class="alerts-close-x" id="btn-alert-form-cancel">&times;</button>
                    </div>
                    <div class="alerts-form-grid">
                        <div class="alerts-field span-2">
                            <label for="alert-form-name">Rule Name</label>
                            <input type="text" id="alert-form-name" class="alerts-input" placeholder="e.g., STX40 RSI Oversold or SYGWD 52W Breakout">
                        </div>
                        <div class="alerts-field span-2">
                            <label for="alert-form-type">ETF Trigger Type (13)</label>
                            <select id="alert-form-type" class="alerts-select"></select>
                        </div>
                        <div class="alerts-field">
                            <label for="alert-form-ticker">ETF Ticker (Taxonomy Picker)</label>
                            <select id="alert-form-ticker" class="alerts-select"></select>
                        </div>
                        <div class="alerts-field">
                            <label for="alert-form-metric">Condition Metric</label>
                            <select id="alert-form-metric" class="alerts-select"></select>
                        </div>
                        <div class="alerts-field" id="alert-form-numeric-group">
                            <label>Operator &amp; Threshold</label>
                            <div class="alerts-inline-pair">
                                <select id="alert-form-operator" class="alerts-select">
                                    <option value="gte">&gt;=</option>
                                    <option value="gt">&gt;</option>
                                    <option value="lte">&lt;=</option>
                                    <option value="lt">&lt;</option>
                                </select>
                                <input type="number" step="0.01" id="alert-form-threshold" class="alerts-input" value="85">
                            </div>
                        </div>
                        <div class="alerts-field hide" id="alert-form-keyword-group">
                            <label id="alert-form-keyword-label" for="alert-form-keyword">Keyword Match</label>
                            <input type="text" id="alert-form-keyword" class="alerts-input" placeholder="Distribution / Leading / HIGH_VOL">
                        </div>
                        <div class="alerts-field">
                            <label for="alert-form-severity">Severity</label>
                            <select id="alert-form-severity" class="alerts-select">
                                <option value="Critical">Critical</option>
                                <option value="High" selected>High</option>
                                <option value="Medium">Medium</option>
                                <option value="Info">Info</option>
                            </select>
                        </div>
                        <div class="alerts-field">
                            <label for="alert-form-frequency">Delivery Frequency</label>
                            <select id="alert-form-frequency" class="alerts-select">
                                <option value="realtime">Realtime</option>
                                <option value="hourly_digest">Hourly Digest</option>
                                <option value="daily_digest">Daily Digest</option>
                            </select>
                        </div>
                        <div class="alerts-field">
                            <label for="alert-form-cooldown">Cooldown (Minutes)</label>
                            <input type="number" min="0" id="alert-form-cooldown" class="alerts-input" value="60">
                        </div>
                        <div class="alerts-field span-2">
                            <label>Delivery Channels</label>
                            <div class="alerts-channel-checks">
                                <label><input type="checkbox" name="alert-form-channel" value="in_app" checked> In-App</label>
                                <label><input type="checkbox" name="alert-form-channel" value="browser_push"> Browser Push</label>
                                <label><input type="checkbox" name="alert-form-channel" value="telegram"> Telegram</label>
                                <label><input type="checkbox" name="alert-form-channel" value="email"> Email</label>
                                <label><input type="checkbox" name="alert-form-channel" value="webhook"> Webhook</label>
                            </div>
                        </div>
                    </div>
                    <div style="display:flex; justify-content:flex-end; gap:8px;">
                        <button type="button" id="btn-alert-form-save" class="alerts-btn-primary">Save Alert Rule</button>
                    </div>
                </div>

                <!-- 24H Digest -->
                <div class="alerts-digest-card hide" id="alerts-digest-card"></div>

                <!-- Rules Table -->
                <div class="alerts-card">
                    <div class="alerts-card-head">
                        <span class="alerts-card-title" id="alerts-rules-count-label">Configured Surveillance Rules (0)</span>
                        <span class="alerts-card-sub">Toggle active status, edit thresholds, or click any ETF ticker to inspect in Analytics</span>
                    </div>
                    <div class="alerts-table-wrap">
                        <table class="alerts-table">
                            <thead>
                                <tr>
                                    <th>Rule &amp; Cadence</th>
                                    <th>Trigger Type</th>
                                    <th>ETF</th>
                                    <th>Condition</th>
                                    <th>Channels</th>
                                    <th>Severity</th>
                                    <th style="text-align:center;">Active</th>
                                    <th style="text-align:center;">Actions</th>
                                </tr>
                            </thead>
                            <tbody id="alerts-rules-tbody"></tbody>
                        </table>
                    </div>
                </div>

                <!-- Triggered Events Feed -->
                <div class="alerts-card">
                    <div class="alerts-card-head">
                        <span class="alerts-card-title" id="alerts-feed-count-label">Triggered Alert Feed (0)</span>
                        <div class="alerts-btn-group">
                            <label style="display:inline-flex; align-items:center; gap:5px; font-size:11px; color:var(--ink-secondary); cursor:pointer;">
                                <input type="checkbox" id="alerts-filter-unack"> Unread Only
                            </label>
                            <select id="alerts-filter-severity" class="alerts-select" style="width:auto; padding:5px 8px; font-size:11px;">
                                <option value="all">All Severities</option>
                                <option value="Critical">Critical</option>
                                <option value="High">High</option>
                                <option value="Medium">Medium</option>
                                <option value="Info">Info</option>
                            </select>
                            <select id="alerts-filter-type" class="alerts-select" style="width:auto; padding:5px 8px; font-size:11px;"></select>
                            <input type="text" id="alerts-filter-search" class="alerts-input" placeholder="Search ticker or message..." style="width:170px; padding:5px 8px; font-size:11px;">
                        </div>
                    </div>
                    <div class="alerts-feed-list" id="alerts-events-feed"></div>
                </div>
            </div>

            <!-- SUBVIEW 2: DELIVERY CHANNELS -->
            <div class="alerts-subview hide" id="alerts-subview-delivery">
                <div class="alerts-card" style="flex-direction:row; justify-content:space-between; align-items:center; flex-wrap:wrap;">
                    <div>
                        <div class="alerts-card-title"><i data-lucide="shield-check" style="width:15px; height:15px; color:var(--gain);"></i> Encrypted Server-Side Alert &amp; Digest Delivery</div>
                        <div class="alerts-card-sub" style="margin-top:3px;">Telegram Bot tokens, SMTP passwords, and Webhook secrets are encrypted via AES-256-GCM inside the server vault (never stored in browser localStorage).</div>
                    </div>
                    <div class="alerts-btn-group">
                        <button type="button" id="btn-notif-send-digest" class="alerts-btn-gold">
                            <i data-lucide="send" style="width:12px; height:12px;"></i> Send 24H Digest Now
                        </button>
                        <button type="button" id="btn-notif-refresh" class="alerts-btn-ghost">
                            <i data-lucide="refresh-cw" style="width:12px; height:12px;"></i> Refresh
                        </button>
                    </div>
                </div>

                <div class="alerts-delivery-grid">
                    <!-- Telegram -->
                    <div class="alerts-channel-card" id="alerts-telegram-card">
                        <div class="alerts-channel-head">
                            <span class="alerts-channel-title"><i data-lucide="send" style="width:15px; height:15px; color:var(--accent);"></i> Telegram Bot Delivery</span>
                            <div style="display:inline-flex; align-items:center; gap:10px;">
                                <button type="button" id="btn-tg-open-full-help" class="alerts-btn-ghost" style="padding:3px 8px; font-size:10.5px;" title="Open detailed Telegram setup &amp; troubleshooting guide">
                                    <i data-lucide="help-circle" style="width:12px; height:12px;"></i> Setup Guide
                                </button>
                                <label class="alerts-switch-wrap" title="Turn Telegram alerts On or Off">
                                    <span class="alerts-switch-label" id="notif-tg-status-pill">Off</span>
                                    <span class="alerts-switch">
                                        <input type="checkbox" id="notif-tg-enabled">
                                        <span class="alerts-switch-track"></span>
                                    </span>
                                </label>
                            </div>
                        </div>

                        <div class="alerts-tg-readiness" id="notif-tg-readiness">
                            <span class="tg-dot"></span>
                            <span><strong>2-Minute Setup:</strong> Paste your Bot Token, click <strong>Auto-Find Chat ID</strong>, then click <strong>Save &amp; Send Test</strong>.</span>
                        </div>

                        <div class="alerts-field">
                            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                                <label for="notif-tg-token" style="display:inline-flex; align-items:center; gap:6px;">
                                    <span class="alerts-step-badge">1</span> Bot Token (AES-256 Vault)
                                </label>
                                <span id="notif-tg-token-hint" style="font-size:10px;"></span>
                            </div>
                            <div class="alerts-input-row">
                                <input type="password" id="notif-tg-token" class="alerts-input" placeholder="e.g., 123456789:ABCdefGHIjklMNO..." autocomplete="off">
                                <button type="button" id="btn-tg-toggle-token" class="alerts-btn-ghost" style="padding:0 9px; font-size:11px;" title="Show or hide Bot Token">Show</button>
                            </div>
                            <span class="alerts-field-tip">In Telegram, message <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a>, send <code>/newbot</code>, and copy the HTTP API token.</span>
                        </div>

                        <div class="alerts-field">
                            <label for="notif-tg-chat-id" style="display:inline-flex; align-items:center; gap:6px;">
                                <span class="alerts-step-badge">2</span> Chat ID
                            </label>
                            <div class="alerts-input-row">
                                <input type="text" id="notif-tg-chat-id" class="alerts-input" placeholder="e.g., 987654321 or -1001234567890">
                                <button type="button" id="btn-tg-detect-chat" class="alerts-btn-ghost" style="padding:0 10px; font-size:11px; white-space:nowrap;" title="Automatically detect your Chat ID from recent messages sent to your bot">Auto-Find</button>
                            </div>
                            <span class="alerts-field-tip">Open your new bot in Telegram, tap <strong>Start</strong> (or send "Hi"), then click <strong>Auto-Find</strong>.</span>
                            <div id="notif-tg-detected-chats" class="alerts-tg-detected-chats"></div>
                        </div>

                        <div id="notif-tg-feedback" class="alerts-tg-feedback hide"></div>

                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                            <button type="button" id="btn-notif-tg-save" class="alerts-btn-ghost">Save Telegram</button>
                            <button type="button" id="btn-notif-test-tg" class="alerts-btn-primary">Save &amp; Send Test</button>
                        </div>

                        <details class="alerts-tg-help-box">
                            <summary><i data-lucide="book-open" style="width:13px; height:13px;"></i> Quick Setup &amp; Troubleshooting FAQ</summary>
                            <ol class="alerts-tg-help-steps">
                                <li><strong>Create a bot:</strong> Open <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> in Telegram, type <code>/newbot</code>, pick a name (e.g. <em>My JSE Alerts</em>) and a username ending in <code>bot</code>. Copy the token.</li>
                                <li><strong>Start a chat with your bot:</strong> Click the <code>t.me/...</code> link BotFather gives you and tap <strong>Start</strong> (bots cannot message you until you message them first).</li>
                                <li><strong>Fill your Chat ID automatically:</strong> Paste your token in Step 1, then click <strong>Auto-Find</strong> in Step 2. (For a group chat, add the bot to the group, send a message, and click <strong>Auto-Find</strong> — group IDs start with <code>-100</code>.)</li>
                                <li><strong>Save &amp; Test:</strong> Click <strong>Save &amp; Send Test</strong>. This automatically turns Telegram <strong>On</strong>, encrypts your token with AES-256-GCM, and sends a confirmation message.</li>
                                <li><strong>Not receiving alerts?</strong> Check that your alert rule has <strong>Telegram</strong> ticked under Delivery Channels and meets the <strong>Minimum Severity</strong> setting.</li>
                            </ol>
                            <div style="margin-top:8px; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
                                <a href="/telegram-help.html" target="_blank" rel="noopener noreferrer" class="alerts-btn-ghost" style="padding:4px 10px; font-size:10.5px; text-decoration:none;">Printable Full Guide &#8599;</a>
                                <button type="button" id="btn-tg-open-full-help-footer" class="alerts-btn-ghost" style="padding:4px 10px; font-size:10.5px;">Open In-App Help Guide &rarr;</button>
                            </div>
                        </details>
                    </div>

                    <!-- SMTP Email -->
                    <div class="alerts-channel-card">
                        <div class="alerts-channel-head">
                            <span class="alerts-channel-title"><i data-lucide="mail" style="width:15px; height:15px; color:var(--accent);"></i> Email (SMTP) Delivery</span>
                            <label class="alerts-switch-wrap" title="Turn Email alerts On or Off">
                                <span class="alerts-switch-label" id="notif-email-status-pill">Off</span>
                                <span class="alerts-switch">
                                    <input type="checkbox" id="notif-email-enabled">
                                    <span class="alerts-switch-track"></span>
                                </span>
                            </label>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:10px;">
                            <span class="alerts-card-sub">Quick Presets:</span>
                            <button type="button" id="btn-smtp-preset-gmail" class="alerts-btn-ghost" style="padding:3px 8px; font-size:10px;">Gmail (587 STARTTLS)</button>
                            <button type="button" id="btn-smtp-preset-outlook" class="alerts-btn-ghost" style="padding:3px 8px; font-size:10px;">Outlook / M365</button>
                        </div>
                        <div style="display:grid; grid-template-columns:2fr 1fr; gap:8px;">
                            <div class="alerts-field"><label for="notif-smtp-host">SMTP Host</label><input type="text" id="notif-smtp-host" class="alerts-input" placeholder="smtp.gmail.com"></div>
                            <div class="alerts-field"><label for="notif-smtp-port">Port</label><input type="number" id="notif-smtp-port" class="alerts-input" value="587"></div>
                        </div>
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
                            <div class="alerts-field"><label for="notif-smtp-user">SMTP Username</label><input type="text" id="notif-smtp-user" class="alerts-input" placeholder="you@gmail.com"></div>
                            <div class="alerts-field"><label for="notif-smtp-from">From Email</label><input type="text" id="notif-smtp-from" class="alerts-input" placeholder="alerts@domain.com"></div>
                        </div>
                        <div class="alerts-field">
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <label for="notif-smtp-pass">SMTP Password / App Password</label>
                                <span id="notif-smtp-pass-hint" style="font-size:10px;"></span>
                            </div>
                            <input type="password" id="notif-smtp-pass" class="alerts-input" placeholder="Leave blank to keep stored password">
                        </div>
                        <div class="alerts-field">
                            <label for="notif-email-recipients">Recipient Emails (comma-separated)</label>
                            <input type="text" id="notif-email-recipients" class="alerts-input" placeholder="investor@example.com, desk@example.com">
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                            <label style="display:inline-flex; align-items:center; gap:5px; font-size:11px; color:var(--ink-secondary); cursor:pointer;">
                                <input type="checkbox" id="notif-smtp-tls" checked> Use STARTTLS / TLS
                            </label>
                            <button type="button" id="btn-notif-test-email" class="alerts-btn-ghost">Send Email Test</button>
                        </div>
                    </div>

                    <!-- Webhook, Browser Push & Routing -->
                    <div class="alerts-channel-card">
                        <div class="alerts-channel-head">
                            <span class="alerts-channel-title"><i data-lucide="webhook" style="width:15px; height:15px; color:var(--gain);"></i> Webhook, Push &amp; Routing</span>
                            <label class="alerts-switch-wrap" title="Turn Webhook alerts On or Off">
                                <span class="alerts-switch-label" id="notif-wh-status-pill">Off</span>
                                <span class="alerts-switch">
                                    <input type="checkbox" id="notif-wh-enabled">
                                    <span class="alerts-switch-track"></span>
                                </span>
                            </label>
                        </div>
                        <div class="alerts-field">
                            <label for="notif-wh-url">Webhook URL (Discord / Slack / n8n / Custom)</label>
                            <input type="url" id="notif-wh-url" class="alerts-input" placeholder="https://hooks.slack.com/services/...">
                        </div>
                        <div class="alerts-field">
                            <div style="display:flex; justify-content:space-between; align-items:center;">
                                <label for="notif-wh-secret">Optional HMAC Signing Secret</label>
                                <span id="notif-wh-secret-hint" style="font-size:10px;"></span>
                            </div>
                            <input type="password" id="notif-wh-secret" class="alerts-input" placeholder="Optional secret for X-ETF-Alert-Signature">
                        </div>
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; padding-top:6px; border-top:1px solid var(--border-hairline);">
                            <div class="alerts-field">
                                <label for="notif-min-severity">Minimum Severity</label>
                                <select id="notif-min-severity" class="alerts-select">
                                    <option value="Info">Info &amp; Above</option>
                                    <option value="Medium" selected>Medium &amp; Above</option>
                                    <option value="High">High &amp; Critical</option>
                                    <option value="Critical">Critical Only</option>
                                </select>
                            </div>
                            <div class="alerts-field">
                                <label for="alerts-autosweep-interval">Auto-Sweep Cadence</label>
                                <select id="alerts-autosweep-interval" class="alerts-select">
                                    <option value="5">Every 5 Minutes</option>
                                    <option value="15" selected>Every 15 Minutes</option>
                                    <option value="30">Every 30 Minutes</option>
                                    <option value="60">Every 60 Minutes</option>
                                </select>
                            </div>
                        </div>
                        <div style="display:flex; flex-direction:column; gap:6px; font-size:11px; color:var(--ink-secondary);">
                            <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="notif-send-alerts" checked> Forward realtime triggered alerts</label>
                            <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="notif-send-digest" checked> Allow 24H ETF Alert Digest dispatch</label>
                            <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="notif-browser-push-enabled"> Browser Desktop Push <span id="notif-browser-push-status" class="alerts-card-sub"></span></label>
                            <label style="display:inline-flex; align-items:center; gap:6px; cursor:pointer;"><input type="checkbox" id="alerts-autosweep-enabled"> Automatic background rule sweeps</label>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:auto;">
                            <button type="button" id="btn-notif-test-wh" class="alerts-btn-ghost">Test Webhook</button>
                            <button type="button" id="btn-notif-save" class="alerts-btn-primary">Save Encrypted Channel Settings</button>
                        </div>
                    </div>
                </div>

                <div class="alerts-card">
                    <div class="alerts-card-head">
                        <span class="alerts-card-title">Notification Delivery Audit Log</span>
                        <span class="alerts-card-sub">Server-persisted delivery receipts across Telegram, SMTP Email &amp; Webhook</span>
                    </div>
                    <div class="alerts-table-wrap">
                        <table class="alerts-table">
                            <thead>
                                <tr>
                                    <th>Timestamp</th>
                                    <th>Channel</th>
                                    <th>Status</th>
                                    <th>Subject / Alert</th>
                                    <th>Recipient / Details</th>
                                </tr>
                            </thead>
                            <tbody id="alerts-delivery-logs-tbody"></tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- SUBVIEW 3: ROTATION & TELEMETRY -->
            <div class="alerts-subview hide" id="alerts-subview-telemetry">
                <div class="alerts-card">
                    <div class="alerts-card-head">
                        <span class="alerts-card-title"><i data-lucide="radar" style="width:15px; height:15px; color:var(--accent);"></i> Live JSE ETF Market Regime &amp; Asset-Class Rotation (RRG)</span>
                        <span class="alerts-card-sub" id="alerts-telemetry-regime-summary"></span>
                    </div>
                    <div class="alerts-charts-2col">
                        <div style="position:relative; height:270px; width:100%;"><canvas id="alerts-rrg-chart"></canvas></div>
                        <div style="position:relative; height:270px; width:100%;"><canvas id="alerts-breakdown-chart"></canvas></div>
                    </div>
                </div>

                <div class="alerts-card">
                    <div class="alerts-card-head">
                        <span class="alerts-card-title">ETF Asset-Class Rotation Matrix (Powers Trigger #12)</span>
                        <span class="alerts-card-sub">Relative Strength Ratio vs RS-Momentum centered at 100.0</span>
                    </div>
                    <div class="alerts-table-wrap">
                        <table class="alerts-table">
                            <thead>
                                <tr>
                                    <th>Asset Class</th>
                                    <th>RRG Quadrant</th>
                                    <th style="text-align:right;">RS-Ratio</th>
                                    <th style="text-align:right;">RS-Momentum</th>
                                    <th style="text-align:right;">Avg 90D Return</th>
                                    <th style="text-align:right;">Avg TER</th>
                                    <th>90D Lead ETF</th>
                                </tr>
                            </thead>
                            <tbody id="alerts-rrg-tbody"></tbody>
                        </table>
                    </div>
                </div>

                <div class="alerts-card">
                    <div class="alerts-card-head">
                        <span class="alerts-card-title">13 JSE ETF Surveillance Trigger Catalog</span>
                        <span class="alerts-card-sub">Click any category to launch the pre-configured rule builder</span>
                    </div>
                    <div class="alerts-catalog-grid" id="alerts-13-catalog-grid"></div>
                </div>
            </div>
        </div>
    `;

    bindWorkspaceEvents(container);
}

function populateTickerSelect(selectEl, allowAll = true, currentVal = "") {
    if (!selectEl) return;
    const etfs = [...(state?.etfs || [])].sort((a, b) => a.ticker.localeCompare(b.ticker));
    const opts = [];
    if (allowAll) opts.push(`<option value="">ALL JSE ETFs / Portfolio</option>`);
    etfs.forEach(e => {
        const px = getEtfLatestPrice(e);
        const pxStr = px ? ` · R${px.toFixed(2)}` : "";
        opts.push(`<option value="${esc(e.ticker)}">${esc(e.ticker)} — ${esc((e.name || "").slice(0, 42))}${pxStr}</option>`);
    });
    selectEl.innerHTML = opts.join("");
    if (currentVal && [...selectEl.options].some(o => o.value === currentVal)) selectEl.value = currentVal;
    else if (!allowAll && selectEl.options.length > 0) selectEl.value = selectEl.options[0].value;

    // Enhance with the native 2-level cascading ETF Taxonomy Picker
    try {
        enhanceSelectWithTaxonomyPicker(selectEl, buildEtfTickerTaxonomyConfig(etfs));
    } catch {}
}

function syncCreateFormFields(preserveValues = false) {
    const typeSel = document.getElementById("alert-form-type");
    const metricSel = document.getElementById("alert-form-metric");
    const tickerSel = document.getElementById("alert-form-ticker");
    const opSel = document.getElementById("alert-form-operator");
    const thrInput = document.getElementById("alert-form-threshold");
    const kwInput = document.getElementById("alert-form-keyword");
    const numGroup = document.getElementById("alert-form-numeric-group");
    const kwGroup = document.getElementById("alert-form-keyword-group");
    const kwLabel = document.getElementById("alert-form-keyword-label");

    if (!typeSel || !metricSel) return;
    const cfg = TYPE_MAP.get(typeSel.value) || ETF_ALERT_TYPE_CATALOG[0];

    const prevMetric = metricSel.value;
    metricSel.innerHTML = (cfg.metrics || []).map(m => `<option value="${esc(m.value)}">${esc(m.label)}</option>`).join("");
    metricSel.value = preserveValues && [...metricSel.options].some(o => o.value === prevMetric) ? prevMetric : cfg.defaultMetric;

    const prevTicker = tickerSel ? tickerSel.value : "";
    populateTickerSelect(tickerSel, !cfg.requiresTicker, prevTicker);

    const kwMode = isMetricKeywordMode(cfg.id, metricSel.value);
    if (numGroup) numGroup.classList.toggle("hide", kwMode);
    if (kwGroup) kwGroup.classList.toggle("hide", !kwMode);
    if (kwLabel) {
        kwLabel.textContent = cfg.id === "market_regime" ? "Regime Match"
            : cfg.id === "asset_rotation" ? "RRG Quadrant / Asset Class"
            : cfg.id === "fx_macro" ? "SARB Cycle Keyword"
            : cfg.id === "ter_quality" ? "Status / Gate Keyword"
            : "Keyword Match";
    }
    if (kwInput && cfg.placeholder) kwInput.placeholder = cfg.placeholder;

    if (!preserveValues) {
        if (opSel) opSel.value = cfg.defaultOp || "gte";
        if (thrInput && cfg.defaultThreshold !== undefined) thrInput.value = String(cfg.defaultThreshold);
        if (kwInput && cfg.defaultKeyword !== undefined) kwInput.value = cfg.defaultKeyword;
    }
}

function renderAlertsView() {
    const formCard = document.getElementById("alerts-create-form-card");
    if (formCard) {
        formCard.classList.toggle("hide", !alertsState.showCreateForm);
        if (alertsState.showCreateForm) {
            const titleEl = document.getElementById("alert-form-title");
            const saveEl = document.getElementById("btn-alert-form-save");
            if (titleEl) titleEl.textContent = alertsState.editingRuleId ? "Edit ETF Alert Rule" : "Create New ETF Alert Trigger (13 Categories)";
            if (saveEl) saveEl.textContent = alertsState.editingRuleId ? "Update Rule" : "Save Alert Rule";
        }
    }

    // 24H Digest
    const digestBox = document.getElementById("alerts-digest-card");
    if (digestBox) {
        if (alertsState.digestData) {
            const d = alertsState.digestData;
            const byTypeChips = Object.entries(d.by_type || {}).map(([k, v]) =>
                `<span class="alerts-chip">${esc(TYPE_MAP.get(k)?.shortLabel || k)}: <strong>${v}</strong></span>`
            ).join("") || `<span class="alerts-card-sub">No triggered events in the last ${d.window_hours}h.</span>`;
            const bySevChips = Object.entries(d.by_severity || {}).map(([k, v]) =>
                `<span class="alerts-sev-pill sev-${k.toLowerCase()}">${esc(k)}: ${v}</span>`
            ).join("");
            digestBox.innerHTML = `
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                    <div>
                        <strong style="color:var(--accent); font-size:11.5px; text-transform:uppercase;">${d.window_hours}-Hour ETF Alert Digest (${d.total_events} Events · ${d.unacknowledged_events} Unread)</strong>
                        <span class="alerts-card-sub" style="margin-left:8px;">Generated ${fmtDateTime(d.generated_at)}</span>
                    </div>
                    <div class="alerts-btn-group">
                        <button type="button" class="alerts-btn-gold" style="padding:4px 10px; font-size:10.5px;" id="btn-digest-send-ext">Send to External Channels</button>
                        <button type="button" class="alerts-close-x" id="btn-digest-close">&times;</button>
                    </div>
                </div>
                <div class="alerts-digest-chips">${bySevChips} ${byTypeChips}</div>
            `;
            digestBox.classList.remove("hide");
            document.getElementById("btn-digest-close")?.addEventListener("click", () => { alertsState.digestData = null; digestBox.classList.add("hide"); });
            document.getElementById("btn-digest-send-ext")?.addEventListener("click", dispatchDigestNow);
        } else {
            digestBox.classList.add("hide");
        }
    }

    // Rules Table
    const rulesTitle = document.getElementById("alerts-rules-count-label");
    if (rulesTitle) rulesTitle.textContent = `Configured Surveillance Rules (${alertsState.rules.length})`;
    const tbody = document.getElementById("alerts-rules-tbody");
    if (tbody) {
        if (alertsState.rules.length === 0) {
            tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:26px;">No rules configured yet. Click <strong>New Alert Rule</strong> or <strong>Load Starter ETF Rules</strong>.</td></tr>`;
        } else {
            tbody.innerHTML = alertsState.rules.map(r => {
                const tInfo = TYPE_MAP.get(r.alert_type);
                const cond = r.keyword ? `${r.condition_metric} contains "${r.keyword}"` : `${r.condition_metric} ${opSymbol(r.condition_operator)} ${r.threshold_value}`;
                const chTags = (r.channels || ["in_app"]).map(c => `<span class="alerts-ch-tag">${esc(c === "in_app" ? "App" : c === "browser_push" ? "Push" : c)}</span>`).join("");
                const sevCls = `sev-${String(r.severity || "medium").toLowerCase()}`;
                return `
                    <tr class="${r.is_active ? "" : "alerts-row-paused"}">
                        <td>
                            <div style="font-weight:700; color:var(--ink-primary);">${esc(r.name)}</div>
                            <div style="font-size:10px; color:var(--ink-muted);">${esc(r.frequency)} · cooldown ${r.cooldown_minutes}m · hits: ${r.hit_count || 0}</div>
                        </td>
                        <td><span class="alerts-type-badge">${esc(tInfo?.shortLabel || r.alert_type)}</span></td>
                        <td>${r.ticker ? `<button type="button" class="alerts-ticker-btn" data-jump-ticker="${esc(r.ticker)}">${esc(r.ticker)}</button>` : `<span class="alerts-all-pill">ALL ETFs</span>`}</td>
                        <td style="font-family:monospace; font-size:11px;">${esc(cond)}</td>
                        <td><div class="alerts-ch-list">${chTags}</div></td>
                        <td><span class="alerts-sev-pill ${sevCls}">${esc(r.severity)}</span></td>
                        <td style="text-align:center;">
                            <button type="button" class="alerts-power-btn ${r.is_active ? "on" : "off"}" data-toggle-rule="${esc(r.id)}" title="Toggle Active"><i data-lucide="power" style="width:14px; height:14px;"></i></button>
                        </td>
                        <td style="text-align:center; white-space:nowrap;">
                            <button type="button" class="alerts-icon-btn" data-edit-rule="${esc(r.id)}" title="Edit"><i data-lucide="pencil" style="width:13px; height:13px;"></i></button>
                            <button type="button" class="alerts-icon-btn danger" data-delete-rule="${esc(r.id)}" title="Delete"><i data-lucide="trash-2" style="width:13px; height:13px;"></i></button>
                        </td>
                    </tr>
                `;
            }).join("");
        }
    }

    // Triggered Events Feed
    const filtered = alertsState.events.filter(ev => {
        if (alertsState.unackOnly && ev.is_acknowledged) return false;
        if (alertsState.filterSeverity !== "all" && ev.severity !== alertsState.filterSeverity) return false;
        if (alertsState.filterType !== "all" && ev.alert_type !== alertsState.filterType) return false;
        if (alertsState.filterSearch) {
            const q = alertsState.filterSearch.toLowerCase();
            if (!`${ev.title} ${ev.message} ${ev.ticker || ""} ${ev.alert_type}`.toLowerCase().includes(q)) return false;
        }
        return true;
    });

    const feedTitle = document.getElementById("alerts-feed-count-label");
    if (feedTitle) feedTitle.textContent = `Triggered Alert Feed (${filtered.length} shown / ${alertsState.events.length} total)`;

    const feedEl = document.getElementById("alerts-events-feed");
    if (feedEl) {
        if (filtered.length === 0) {
            feedEl.innerHTML = `<div style="text-align:center; padding:30px; color:var(--ink-muted); font-size:12px;">No alert events matching current filters. Click <strong>Evaluate Active Rules Now</strong> to run a live sweep.</div>`;
        } else {
            feedEl.innerHTML = filtered.slice(0, 100).map(ev => {
                const sevCls = `sev-${String(ev.severity || "medium").toLowerCase()}`;
                const tInfo = TYPE_MAP.get(ev.alert_type);
                const canJump = ev.ticker && (state?.etfs || []).some(e => e.ticker === ev.ticker);
                return `
                    <div class="alerts-event-row ${ev.is_acknowledged ? "acked" : "unread"}">
                        <div class="alerts-event-main">
                            <div class="alerts-event-meta">
                                <span class="alerts-sev-pill ${sevCls}">${esc(ev.severity)}</span>
                                <span class="alerts-type-badge">${esc(tInfo?.shortLabel || ev.alert_type)}</span>
                                ${ev.ticker ? (canJump ? `<button type="button" class="alerts-ticker-btn" data-jump-ticker="${esc(ev.ticker)}">${esc(ev.ticker)}</button>` : `<span class="alerts-all-pill">${esc(ev.ticker)}</span>`) : ""}
                                <span class="alerts-obs-pill">${esc(ev.observed_value)}</span>
                                <span class="alerts-event-time">${fmtDateTime(ev.triggered_at)}</span>
                            </div>
                            <div class="alerts-event-title">${esc(ev.title)}</div>
                            <div class="alerts-event-msg">${esc(ev.message)}</div>
                        </div>
                        <div>
                            ${!ev.is_acknowledged
                                ? `<button type="button" class="alerts-ack-btn" data-ack-event="${esc(ev.id)}"><i data-lucide="check-circle-2" style="width:13px; height:13px;"></i> Acknowledge</button>`
                                : `<span class="alerts-acked-label"><i data-lucide="check" style="width:12px; height:12px;"></i> Acknowledged</span>`}
                        </div>
                    </div>
                `;
            }).join("");
        }
    }
}

function renderDeliveryView() {
    const cfg = alertsState.notifConfig;
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = Boolean(v); };
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v ?? ""; };
    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

    if (cfg) {
        setChk("notif-tg-enabled", cfg.telegram_enabled);
        setVal("notif-tg-chat-id", cfg.telegram_chat_id || "");
        syncChannelTogglePill("notif-tg-enabled", "notif-tg-status-pill");
        const tgTokInput = document.getElementById("notif-tg-token");
        if (tgTokInput) {
            tgTokInput.placeholder = cfg.telegram_token_configured
                ? "Token saved in vault — leave blank to keep"
                : "e.g., 123456789:ABCdefGHIjklMNO...";
        }
        const tgHint = document.getElementById("notif-tg-token-hint");
        if (tgHint) tgHint.innerHTML = cfg.telegram_token_configured
            ? `<span style="color:var(--gain);">Saved (${esc(cfg.telegram_token_hint)})</span>${cfg.telegram_token_source === "server_vault" ? `<button type="button" class="alerts-clear-secret-btn" data-clear-secret="telegram">Clear</button>` : ""}`
            : `<span style="color:var(--ink-muted);">Not saved yet</span>`;

        setChk("notif-email-enabled", cfg.email_enabled);
        setVal("notif-smtp-host", cfg.smtp_host || "");
        setVal("notif-smtp-port", cfg.smtp_port || 587);
        setChk("notif-smtp-tls", cfg.smtp_use_tls ?? true);
        setVal("notif-smtp-user", cfg.smtp_username || "");
        setVal("notif-smtp-from", cfg.smtp_from_email || "");
        setVal("notif-email-recipients", cfg.email_recipients || "");
        syncChannelTogglePill("notif-email-enabled", "notif-email-status-pill");
        const smHint = document.getElementById("notif-smtp-pass-hint");
        if (smHint) smHint.innerHTML = cfg.smtp_password_configured
            ? `<span style="color:var(--gain);">Configured (${esc(cfg.smtp_password_hint)})</span>${cfg.smtp_password_source === "server_vault" ? `<button type="button" class="alerts-clear-secret-btn" data-clear-secret="email">Clear</button>` : ""}`
            : `<span style="color:var(--ink-muted);">Not configured</span>`;

        setChk("notif-wh-enabled", cfg.webhook_enabled);
        setVal("notif-wh-url", cfg.webhook_url || "");
        syncChannelTogglePill("notif-wh-enabled", "notif-wh-status-pill");
        const whHint = document.getElementById("notif-wh-secret-hint");
        if (whHint) whHint.innerHTML = cfg.webhook_secret_configured
            ? `<span style="color:var(--gain);">Configured (${esc(cfg.webhook_secret_hint)})</span><button type="button" class="alerts-clear-secret-btn" data-clear-secret="webhook">Clear</button>`
            : `<span style="color:var(--ink-muted);">Optional HMAC</span>`;

        setVal("notif-min-severity", cfg.min_severity || "Medium");
        setChk("notif-send-alerts", cfg.send_alerts ?? true);
        setChk("notif-send-digest", cfg.send_daily_digest ?? true);
    }
    updateTelegramReadinessBanner();

    setChk("notif-browser-push-enabled", alertsState.settings.browserPushEnabled);
    setTxt("notif-browser-push-status", `(${typeof Notification !== "undefined" ? Notification.permission : "unsupported"})`);
    setChk("alerts-autosweep-enabled", alertsState.settings.autoSweepEnabled);
    setVal("alerts-autosweep-interval", String(alertsState.settings.autoSweepIntervalMinutes || 15));

    const logsTbody = document.getElementById("alerts-delivery-logs-tbody");
    if (logsTbody) {
        if (!alertsState.notifLogs.length) {
            logsTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:18px;">No external delivery attempts logged yet.</td></tr>`;
        } else {
            logsTbody.innerHTML = alertsState.notifLogs.map(l => `
                <tr>
                    <td style="white-space:nowrap;">${fmtDateTime(l.timestamp)}</td>
                    <td style="text-transform:uppercase; font-weight:700; color:var(--accent);">${esc(l.channel)}</td>
                    <td><span class="alerts-sev-pill ${l.status === "SENT" ? "sev-info" : "sev-critical"}">${esc(l.status)}</span></td>
                    <td>${esc(l.subject || l.event_type || "—")}</td>
                    <td style="color:${l.error_detail ? "var(--loss)" : "var(--ink-muted)"};">${esc(l.error_detail || l.recipient || "Delivered")}</td>
                </tr>
            `).join("");
        }
    }
}

function renderTelemetryView() {
    const tc = getThemeColors();
    const rot = computeAssetClassRotation();
    const regime = computeEtfMarketRegime();

    const regSum = document.getElementById("alerts-telemetry-regime-summary");
    if (regSum) regSum.textContent = `Regime: ${regime.regime} · ${regime.sampleSize} Active ETFs · 30D Breadth: ${regime.breadth_30d_pct}% · Above SMA200: ${regime.above_sma200_pct}%`;

    const rrgTbody = document.getElementById("alerts-rrg-tbody");
    if (rrgTbody) {
        rrgTbody.innerHTML = rot.classes.map(c => {
            const qCls = c.quadrant === "Leading" ? "q-leading" : c.quadrant === "Improving" ? "q-improving" : c.quadrant === "Weakening" ? "q-weakening" : "q-lagging";
            return `
                <tr>
                    <td style="font-weight:700; color:var(--ink-primary);">${esc(c.assetClass)}</td>
                    <td><span class="alerts-quad-pill ${qCls}">${esc(c.quadrant)}</span></td>
                    <td style="text-align:right; font-family:monospace;">${c.rsRatio.toFixed(2)}</td>
                    <td style="text-align:right; font-family:monospace;">${c.rsMomentum.toFixed(2)}</td>
                    <td style="text-align:right; font-weight:700; color:${c.r90 >= 0 ? "var(--gain)" : "var(--loss)"};">${c.r90 >= 0 ? "+" : ""}${c.r90.toFixed(2)}%</td>
                    <td style="text-align:right;">${c.avgTer.toFixed(2)}%</td>
                    <td><button type="button" class="alerts-ticker-btn" data-jump-ticker="${esc(c.topTicker)}">${esc(c.topTicker)}</button></td>
                </tr>
            `;
        }).join("");
    }

    const qColors = { Leading: tc.gain, Improving: tc.steel, Weakening: tc.accent, Lagging: tc.loss };
    createOrReplaceChart("rrg", "alerts-rrg-chart", {
        type: "scatter",
        data: {
            datasets: rot.classes.map(c => ({
                label: `${c.assetClass} (${c.quadrant})`,
                data: [{ x: c.rsRatio, y: c.rsMomentum }],
                backgroundColor: qColors[c.quadrant] || tc.accent,
                borderColor: tc.text,
                borderWidth: 1.5,
                pointRadius: 9,
                pointHoverRadius: 11
            }))
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: "bottom", labels: { color: tc.secondary, font: { size: 10 }, boxWidth: 10 } },
                tooltip: { backgroundColor: tc.tooltipBg, titleColor: tc.text, bodyColor: tc.secondary }
            },
            scales: {
                x: { title: { display: true, text: "RS-Ratio (100 = JSE ETF Mean)", color: tc.muted, font: { size: 10 } }, grid: { color: tc.grid }, ticks: { color: tc.muted, font: { size: 10 } }, suggestedMin: 90, suggestedMax: 110 },
                y: { title: { display: true, text: "RS-Momentum (100 = Neutral)", color: tc.muted, font: { size: 10 } }, grid: { color: tc.grid }, ticks: { color: tc.muted, font: { size: 10 } }, suggestedMin: 90, suggestedMax: 110 }
            }
        }
    });

    const byType = {};
    ETF_ALERT_TYPE_CATALOG.forEach(t => { byType[t.id] = 0; });
    alertsState.events.forEach(e => { byType[e.alert_type] = (byType[e.alert_type] || 0) + 1; });
    const disp = ETF_ALERT_TYPE_CATALOG.filter(t => byType[t.id] > 0 || alertsState.rules.some(r => r.alert_type === t.id));
    const list = disp.length ? disp : ETF_ALERT_TYPE_CATALOG.slice(0, 7);

    createOrReplaceChart("breakdown", "alerts-breakdown-chart", {
        type: "bar",
        data: {
            labels: list.map(t => t.shortLabel),
            datasets: [
                { label: "Active Rules", data: list.map(t => alertsState.rules.filter(r => r.alert_type === t.id && r.is_active).length), backgroundColor: "rgba(212, 168, 75, 0.55)", borderColor: tc.accent, borderWidth: 1, borderRadius: 4 },
                { label: "Triggered Events", data: list.map(t => byType[t.id] || 0), backgroundColor: "rgba(46, 194, 130, 0.55)", borderColor: tc.gain, borderWidth: 1, borderRadius: 4 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: "bottom", labels: { color: tc.secondary, font: { size: 10 } } } },
            scales: {
                x: { grid: { display: false }, ticks: { color: tc.muted, font: { size: 10 } } },
                y: { beginAtZero: true, grid: { color: tc.grid }, ticks: { color: tc.muted, stepSize: 1, font: { size: 10 } } }
            }
        }
    });

    const catGrid = document.getElementById("alerts-13-catalog-grid");
    if (catGrid) {
        catGrid.innerHTML = ETF_ALERT_TYPE_CATALOG.map(t => {
            const rc = alertsState.rules.filter(r => r.alert_type === t.id && r.is_active).length;
            const ec = alertsState.events.filter(e => e.alert_type === t.id).length;
            return `
                <div class="alerts-catalog-tile" data-quick-type="${esc(t.id)}">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <span class="alerts-type-badge">#${t.num} ${esc(t.shortLabel)}</span>
                        <span style="font-size:10px; font-weight:700; color:${rc > 0 ? "var(--gain)" : "var(--ink-muted)"};">${rc} active · ${ec} hits</span>
                    </div>
                    <div style="font-size:11.5px; font-weight:600; color:var(--ink-primary); margin-top:4px;">${esc(t.label.replace(/^\d+\.\s*/, ""))}</div>
                    <div style="font-size:10px; color:var(--ink-muted); margin-top:2px;">Click to create rule &rarr;</div>
                </div>
            `;
        }).join("");
    }
}

function handleSaveRuleForm() {
    const nameEl = document.getElementById("alert-form-name");
    const name = nameEl?.value.trim();
    if (!name) {
        showStatusBanner("Please enter a Rule Name before saving.", "warn");
        nameEl?.focus();
        return;
    }
    const atype = document.getElementById("alert-form-type").value;
    const metric = document.getElementById("alert-form-metric").value;
    const kwMode = isMetricKeywordMode(atype, metric);
    const channels = [...document.querySelectorAll('input[name="alert-form-channel"]:checked')].map(el => el.value);
    const existing = alertsState.editingRuleId ? alertsState.rules.find(r => r.id === alertsState.editingRuleId) : null;

    createRule({
        id: existing?.id,
        name,
        alert_type: atype,
        ticker: document.getElementById("alert-form-ticker")?.value || null,
        condition_metric: metric,
        condition_operator: kwMode ? "contains" : (document.getElementById("alert-form-operator")?.value || "gte"),
        threshold_value: kwMode ? null : Number(document.getElementById("alert-form-threshold")?.value),
        keyword: kwMode ? (document.getElementById("alert-form-keyword")?.value.trim() || "") : null,
        severity: document.getElementById("alert-form-severity")?.value || "Medium",
        frequency: document.getElementById("alert-form-frequency")?.value || "realtime",
        cooldown_minutes: Number(document.getElementById("alert-form-cooldown")?.value ?? 60),
        channels: channels.length ? channels : ["in_app"],
        is_active: existing ? existing.is_active : true,
        hit_count: existing?.hit_count || 0,
        last_triggered_at: existing?.last_triggered_at || null,
        created_at: existing?.created_at
    });

    alertsState.showCreateForm = false;
    alertsState.editingRuleId = null;
    if (nameEl) nameEl.value = "";
    showStatusBanner(existing ? `Updated ETF alert rule "${name}".` : `Created ETF alert rule "${name}".`, "success");
    renderAlertsWorkspace(alertsState.containerId);
}

function openRuleForEdit(ruleId) {
    const r = alertsState.rules.find(x => x.id === ruleId);
    if (!r) return;
    alertsState.editingRuleId = r.id;
    alertsState.showCreateForm = true;
    renderAlertsWorkspace(alertsState.containerId);

    const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ""; };
    setV("alert-form-name", r.name);
    setV("alert-form-type", r.alert_type);
    syncCreateFormFields(false);
    setV("alert-form-metric", r.condition_metric);
    syncCreateFormFields(true);
    setV("alert-form-ticker", r.ticker || "");
    setV("alert-form-operator", r.condition_operator || "gte");
    setV("alert-form-threshold", r.threshold_value ?? "");
    setV("alert-form-keyword", r.keyword || "");
    setV("alert-form-severity", r.severity || "Medium");
    setV("alert-form-frequency", r.frequency || "realtime");
    setV("alert-form-cooldown", r.cooldown_minutes ?? 60);
    document.querySelectorAll('input[name="alert-form-channel"]').forEach(chk => {
        chk.checked = (r.channels || ["in_app"]).includes(chk.value);
    });
    document.getElementById("alerts-create-form-card")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function exportAlertsCsv() {
    const rows = [["Timestamp", "Severity", "TriggerType", "Ticker", "RuleName", "Title", "ObservedValue", "Acknowledged", "Message"]];
    alertsState.events.forEach(e => rows.push([
        e.triggered_at, e.severity, e.alert_type, e.ticker || "", e.rule_name || "", e.title || "", e.observed_value || "", e.is_acknowledged ? "Yes" : "No", (e.message || "").replace(/\s+/g, " ")
    ]));
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `jse_etf_alerts_${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
}

function bindWorkspaceEvents(container) {
    // Subtabs
    container.querySelectorAll(".alerts-subtab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            alertsState.activeSubTab = btn.dataset.alertsSubtab;
            if (alertsState.activeSubTab === "delivery") loadNotificationChannelState();
            renderAlertsWorkspace(alertsState.containerId);
        });
    });

    document.getElementById("btn-alerts-evaluate")?.addEventListener("click", () => evaluateAlertRules({ respectCooldown: false, silent: false }));
    document.getElementById("btn-alerts-new-rule")?.addEventListener("click", () => {
        alertsState.editingRuleId = null;
        alertsState.showCreateForm = !alertsState.showCreateForm;
        renderAlertsWorkspace(alertsState.containerId);
        if (alertsState.showCreateForm) syncCreateFormFields(false);
    });
    document.getElementById("btn-alerts-digest")?.addEventListener("click", () => {
        alertsState.digestData = buildAlertDigest(24);
        renderAlertsWorkspace(alertsState.containerId);
        showStatusBanner(`24H ETF Alert Digest: ${alertsState.digestData.total_events} total events (${alertsState.digestData.unacknowledged_events} unread).`, "info");
    });
    document.getElementById("btn-alerts-seed-defaults")?.addEventListener("click", () => {
        const res = seedDefaultEtfRules();
        showStatusBanner(`Loaded institutional JSE ETF starter rules (${res.seededCount} added, ${res.totalRules} total).`, "success");
        renderAlertsWorkspace(alertsState.containerId);
    });
    document.getElementById("btn-alerts-ack-all")?.addEventListener("click", () => {
        const nowIso = new Date().toISOString();
        let c = 0;
        alertsState.events.forEach(e => { if (!e.is_acknowledged) { e.is_acknowledged = true; e.acknowledged_at = nowIso; c++; } });
        saveJson(STORAGE_KEY_EVENTS, alertsState.events);
        updateAlertBadge(0);
        renderAlertsWorkspace(alertsState.containerId);
        showStatusBanner(`Acknowledged ${c} unread alert(s).`, "success");
    });
    document.getElementById("btn-alerts-clear-acked")?.addEventListener("click", () => {
        const before = alertsState.events.length;
        alertsState.events = alertsState.events.filter(e => !e.is_acknowledged);
        saveJson(STORAGE_KEY_EVENTS, alertsState.events);
        renderAlertsWorkspace(alertsState.containerId);
        showStatusBanner(`Cleared ${before - alertsState.events.length} acknowledged event(s).`, "info");
    });
    document.getElementById("btn-alerts-export-csv")?.addEventListener("click", exportAlertsCsv);

    // Form selects
    const typeSel = document.getElementById("alert-form-type");
    if (typeSel) {
        typeSel.innerHTML = ETF_ALERT_TYPE_CATALOG.map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("");
        typeSel.addEventListener("change", () => syncCreateFormFields(false));
    }
    document.getElementById("alert-form-metric")?.addEventListener("change", () => syncCreateFormFields(true));
    document.getElementById("btn-alert-form-save")?.addEventListener("click", handleSaveRuleForm);
    document.getElementById("btn-alert-form-cancel")?.addEventListener("click", () => {
        alertsState.showCreateForm = false;
        alertsState.editingRuleId = null;
        renderAlertsWorkspace(alertsState.containerId);
    });

    // Feed Filters
    document.getElementById("alerts-filter-unack")?.addEventListener("change", e => { alertsState.unackOnly = e.target.checked; renderAlertsWorkspace(alertsState.containerId); });
    document.getElementById("alerts-filter-severity")?.addEventListener("change", e => { alertsState.filterSeverity = e.target.value; renderAlertsWorkspace(alertsState.containerId); });
    const fType = document.getElementById("alerts-filter-type");
    if (fType) {
        fType.innerHTML = `<option value="all">All 13 Trigger Types</option>` + ETF_ALERT_TYPE_CATALOG.map(t => `<option value="${esc(t.id)}">${esc(t.shortLabel)}</option>`).join("");
        fType.addEventListener("change", e => { alertsState.filterType = e.target.value; renderAlertsWorkspace(alertsState.containerId); });
    }
    document.getElementById("alerts-filter-search")?.addEventListener("input", e => { alertsState.filterSearch = e.target.value.trim(); renderAlertsWorkspace(alertsState.containerId); });

    // Delivery Channel Controls
    document.getElementById("notif-tg-enabled")?.addEventListener("change", () => {
        syncChannelTogglePill("notif-tg-enabled", "notif-tg-status-pill");
        updateTelegramReadinessBanner();
    });
    document.getElementById("notif-email-enabled")?.addEventListener("change", () => {
        syncChannelTogglePill("notif-email-enabled", "notif-email-status-pill");
    });
    document.getElementById("notif-wh-enabled")?.addEventListener("change", () => {
        syncChannelTogglePill("notif-wh-enabled", "notif-wh-status-pill");
    });
    document.getElementById("notif-tg-token")?.addEventListener("input", updateTelegramReadinessBanner);
    document.getElementById("notif-tg-chat-id")?.addEventListener("input", updateTelegramReadinessBanner);
    document.getElementById("btn-tg-toggle-token")?.addEventListener("click", e => {
        const inp = document.getElementById("notif-tg-token");
        if (!inp) return;
        const showing = inp.type === "text";
        inp.type = showing ? "password" : "text";
        e.currentTarget.textContent = showing ? "Show" : "Hide";
    });
    document.getElementById("btn-tg-detect-chat")?.addEventListener("click", detectTelegramChatId);
    document.getElementById("btn-notif-tg-save")?.addEventListener("click", () => saveTelegramSettings({ autoEnable: false, sendTest: false }));
    document.getElementById("btn-notif-test-tg")?.addEventListener("click", () => saveTelegramSettings({ autoEnable: true, sendTest: true }));
    const openTgHelp = async () => {
        try {
            if (typeof window.openHelpDrawer === "function") {
                await window.openHelpDrawer("guide-telegram-setup", "feature");
                return;
            }
            const toolsMod = await import("./tools.js");
            if (typeof toolsMod.openHelpDrawer === "function") {
                toolsMod.openHelpDrawer("guide-telegram-setup", "feature");
                return;
            }
        } catch (err) {
            console.warn("[alerts] Help drawer load notice:", err.message);
        }
        const det = document.querySelector("#alerts-telegram-card details.alerts-tg-help-box");
        if (det) det.open = true;
    };
    document.getElementById("btn-tg-open-full-help")?.addEventListener("click", openTgHelp);
    document.getElementById("btn-tg-open-full-help-footer")?.addEventListener("click", openTgHelp);

    document.getElementById("btn-notif-save")?.addEventListener("click", saveNotificationConfig);
    document.getElementById("btn-notif-test-email")?.addEventListener("click", () => testNotificationChannel("email"));
    document.getElementById("btn-notif-test-wh")?.addEventListener("click", () => testNotificationChannel("webhook"));
    document.getElementById("btn-notif-send-digest")?.addEventListener("click", dispatchDigestNow);
    document.getElementById("btn-notif-refresh")?.addEventListener("click", loadNotificationChannelState);
    document.getElementById("btn-smtp-preset-gmail")?.addEventListener("click", () => {
        document.getElementById("notif-smtp-host").value = "smtp.gmail.com";
        document.getElementById("notif-smtp-port").value = "587";
        document.getElementById("notif-smtp-tls").checked = true;
    });
    document.getElementById("btn-smtp-preset-outlook")?.addEventListener("click", () => {
        document.getElementById("notif-smtp-host").value = "smtp.office365.com";
        document.getElementById("notif-smtp-port").value = "587";
        document.getElementById("notif-smtp-tls").checked = true;
    });
    document.getElementById("notif-browser-push-enabled")?.addEventListener("change", async e => {
        if (e.target.checked && typeof Notification !== "undefined" && Notification.permission === "default") {
            const perm = await Notification.requestPermission();
            if (perm !== "granted") {
                e.target.checked = false;
                showStatusBanner("Browser desktop notifications permission was not granted.", "warn");
            }
        }
        alertsState.settings.browserPushEnabled = e.target.checked;
        saveJson(STORAGE_KEY_SETTINGS, alertsState.settings);
        renderDeliveryView();
    });
    document.getElementById("alerts-autosweep-enabled")?.addEventListener("change", e => {
        alertsState.settings.autoSweepEnabled = e.target.checked;
        saveJson(STORAGE_KEY_SETTINGS, alertsState.settings);
        syncAutoSweepTimer();
        showStatusBanner(e.target.checked ? `Auto-sweep enabled every ${alertsState.settings.autoSweepIntervalMinutes}m.` : "Auto-sweep disabled.", "info");
    });
    document.getElementById("alerts-autosweep-interval")?.addEventListener("change", e => {
        alertsState.settings.autoSweepIntervalMinutes = Number(e.target.value) || 15;
        saveJson(STORAGE_KEY_SETTINGS, alertsState.settings);
        syncAutoSweepTimer();
    });

    // Delegated Actions
    container.addEventListener("click", e => {
        const toggleBtn = e.target.closest("[data-toggle-rule]");
        if (toggleBtn) {
            const r = alertsState.rules.find(x => x.id === toggleBtn.dataset.toggleRule);
            if (r) { r.is_active = !r.is_active; saveJson(STORAGE_KEY_RULES, alertsState.rules); renderAlertsWorkspace(alertsState.containerId); }
            return;
        }
        const editBtn = e.target.closest("[data-edit-rule]");
        if (editBtn) { openRuleForEdit(editBtn.dataset.editRule); return; }
        const delBtn = e.target.closest("[data-delete-rule]");
        if (delBtn) {
            alertsState.rules = alertsState.rules.filter(x => x.id !== delBtn.dataset.deleteRule);
            saveJson(STORAGE_KEY_RULES, alertsState.rules);
            renderAlertsWorkspace(alertsState.containerId);
            return;
        }
        const ackBtn = e.target.closest("[data-ack-event]");
        if (ackBtn) {
            const ev = alertsState.events.find(x => x.id === ackBtn.dataset.ackEvent);
            if (ev) {
                ev.is_acknowledged = true;
                ev.acknowledged_at = new Date().toISOString();
                saveJson(STORAGE_KEY_EVENTS, alertsState.events);
                updateAlertBadge(alertsState.events.filter(x => !x.is_acknowledged).length);
                renderAlertsWorkspace(alertsState.containerId);
            }
            return;
        }
        const jumpBtn = e.target.closest("[data-jump-ticker]");
        if (jumpBtn) {
            const tk = jumpBtn.dataset.jumpTicker;
            if (window.selectAnalyticsTicker) {
                if (window.switchTabTo) window.switchTabTo("analytics", `ticker=${encodeURIComponent(tk)}`);
                setTimeout(() => window.selectAnalyticsTicker(tk), 80);
            } else if (window.gotoEtfRegistry) {
                window.gotoEtfRegistry(tk);
            }
            return;
        }
        const clrBtn = e.target.closest("[data-clear-secret]");
        if (clrBtn) { clearVaultSecret(clrBtn.dataset.clearSecret); return; }
        const pickChatBtn = e.target.closest("[data-pick-tg-chat]");
        if (pickChatBtn) {
            const chatInput = document.getElementById("notif-tg-chat-id");
            if (chatInput) chatInput.value = pickChatBtn.dataset.pickTgChat;
            setTelegramFeedback(`Selected Chat ID ${pickChatBtn.dataset.pickTgChat}. Click "Save & Send Test" to finish.`, "success");
            updateTelegramReadinessBanner();
            return;
        }
        const qTile = e.target.closest("[data-quick-type]");
        if (qTile) {
            alertsState.activeSubTab = "alerts";
            alertsState.editingRuleId = null;
            alertsState.showCreateForm = true;
            renderAlertsWorkspace(alertsState.containerId);
            const ts = document.getElementById("alert-form-type");
            if (ts) { ts.value = qTile.dataset.quickType; syncCreateFormFields(false); }
            document.getElementById("alerts-create-form-card")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
    });
}

export function renderAlertsWorkspace(containerId = "alerts-workspace-container") {
    hydrateAlertsState();
    alertsState.containerId = containerId;
    const container = document.getElementById(containerId);
    if (!container) return;

    ensureShellHtml(container);

    // Sync subtab visibility
    container.querySelectorAll(".alerts-subtab-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.alertsSubtab === alertsState.activeSubTab);
    });
    ["alerts", "delivery", "telemetry"].forEach(v => {
        document.getElementById(`alerts-subview-${v}`)?.classList.toggle("hide", alertsState.activeSubTab !== v);
    });

    // KPIs
    const activeCount = alertsState.rules.filter(r => r.is_active).length;
    const unreadCount = alertsState.events.filter(e => !e.is_acknowledged).length;
    const critHigh = alertsState.events.filter(e => !e.is_acknowledged && (e.severity === "Critical" || e.severity === "High")).length;
    const last24h = alertsState.events.filter(e => Date.now() - new Date(e.triggered_at).getTime() <= 86400000).length;
    const regime = computeEtfMarketRegime();

    const setT = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setT("alerts-hero-meta", `13 ETF Trigger Categories · ${activeCount}/${alertsState.rules.length} Active Rules · ${unreadCount} Unread Event(s) · Market Regime: ${regime.regime}`);
    setT("alerts-kpi-active", `${activeCount} / ${alertsState.rules.length}`);
    setT("alerts-kpi-active-sub", activeCount > 0 ? "Monitoring JSE ETF universe" : "Click Load Starter ETF Rules");
    setT("alerts-kpi-unread", String(unreadCount));
    setT("alerts-kpi-unread-sub", `${critHigh} Critical / High priority`);
    setT("alerts-kpi-24h", String(last24h));
    setT("alerts-kpi-24h-sub", `${alertsState.events.length} total recorded`);
    setT("alerts-kpi-regime", regime.regime.replace("_", " "));
    setT("alerts-kpi-regime-sub", `30D Breadth ${regime.breadth_30d_pct}% · Above SMA200 ${regime.above_sma200_pct}%`);

    updateAlertBadge(unreadCount);

    if (alertsState.activeSubTab === "alerts") {
        syncCreateFormFields(true);
        renderAlertsView();
    } else if (alertsState.activeSubTab === "delivery") {
        renderDeliveryView();
    } else if (alertsState.activeSubTab === "telemetry") {
        renderTelemetryView();
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// ─── Backwards-Compatible Public Exports (used by app.html / app.js) ──────────
export function updateAlertBadge(count = null) {
    if (typeof document === "undefined") return;
    hydrateAlertsState();
    const unread = count !== null ? count : alertsState.events.filter(e => !e.is_acknowledged).length;

    const badges = document.querySelectorAll(".alert-count-badge, #nav-alert-badge, #nav-alerts-badge, #sidebar-alert-badge, #alerts-subtab-unread-badge");
    badges.forEach(badge => {
        if (unread > 0) {
            badge.textContent = unread > 99 ? "99+" : String(unread);
            badge.style.display = "inline-flex";
            badge.classList.remove("hide");
        } else {
            badge.style.display = "none";
            badge.classList.add("hide");
        }
    });
}

export function checkUserAlerts() {
    hydrateAlertsState();
    const unread = alertsState.events.filter(e => !e.is_acknowledged).length;
    updateAlertBadge(unread);
    return {
        triggered: alertsState.events.filter(e => !e.is_acknowledged),
        all: alertsState.rules,
        triggeredCount: unread,
        activeCount: alertsState.rules.filter(r => r.is_active).length
    };
}

export function quickSetPriceAlert(ticker, condition = "below", threshold = 0, note = "") {
    hydrateAlertsState();
    if (!ticker) return null;
    const tk = String(ticker).toUpperCase();
    const rule = createRule({
        name: note || `${tk} Price ${condition === "above" ? ">=" : "<="} R${Number(threshold).toFixed(2)}`,
        alert_type: "price",
        ticker: tk,
        condition_metric: "price",
        condition_operator: condition === "above" ? "gte" : "lte",
        threshold_value: Number(threshold) || 0,
        severity: "High",
        channels: ["in_app"]
    });
    updateAlertBadge();
    return rule;
}

/**
 * Navigates directly to the full Alerts & 13-Trigger Workspace (and optionally pre-fills a ticker rule).
 */
export function openAlertsModal(defaultTicker = null, defaultType = "price") {
    hydrateAlertsState();
    if (typeof window.switchTabTo === "function") {
        window.switchTabTo("alerts");
    } else if (typeof window.activateTabAndPanel === "function") {
        window.activateTabAndPanel("alerts");
    }
    setTimeout(() => {
        alertsState.activeSubTab = "alerts";
        if (defaultTicker) {
            alertsState.showCreateForm = true;
            alertsState.editingRuleId = null;
        }
        renderAlertsWorkspace(alertsState.containerId);
        if (defaultTicker) {
            const typeSel = document.getElementById("alert-form-type");
            const tickerSel = document.getElementById("alert-form-ticker");
            const nameInput = document.getElementById("alert-form-name");
            const thrInput = document.getElementById("alert-form-threshold");
            const mappedType = defaultType === "drift" ? "portfolio_risk" : (TYPE_MAP.has(defaultType) ? defaultType : "price");
            if (typeSel) typeSel.value = mappedType;
            syncCreateFormFields(false);
            if (tickerSel) tickerSel.value = String(defaultTicker).toUpperCase();
            const etf = (state?.etfs || []).find(e => e.ticker === String(defaultTicker).toUpperCase());
            const px = getEtfLatestPrice(etf);
            if (mappedType === "price" && px && thrInput) thrInput.value = (px * 1.05).toFixed(2);
            if (nameInput) nameInput.value = `${String(defaultTicker).toUpperCase()} Alert Trigger`;
        }
    }, 60);
}

// ─── Global Window Bindings ───────────────────────────────────────────────────
if (typeof window !== "undefined") {
    window.checkUserAlerts = checkUserAlerts;
    window.updateAlertBadge = updateAlertBadge;
    window.quickSetPriceAlert = quickSetPriceAlert;
    window.openAlertsModal = openAlertsModal;
    window.openQuickAlertForTicker = (ticker) => openAlertsModal(ticker, "price");
    window.renderAlertsWorkspace = renderAlertsWorkspace;
    window.evaluateAlertRules = evaluateAlertRules;
}
