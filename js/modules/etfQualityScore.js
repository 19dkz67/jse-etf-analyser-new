/**
 * js/modules/etfQualityScore.js
 * JSE ETF Analyzer — Advanced Quantitative ETF Research & Scoring Engine (0–100)
 *
 * Deterministic, reproducible, fully transparent 5-pillar ETF Quality Score (0–100):
 *   1. Performance (25% default): 1Y/3Y/5Y annualised returns, risk-adjusted returns,
 *      performance consistency, benchmark-relative alpha, rolling 12-month performance.
 *   2. Cost Efficiency (20% default): TER, tracking difference, tracking error,
 *      and estimated transaction/spread costs.
 *   3. Risk (20% default): annualised volatility, maximum drawdown, downside deviation,
 *      Sortino ratio, Sharpe ratio, and 95% Value at Risk (VaR).
 *   4. Fund Quality (15% default): fund size (AUM) & liquidity (ADTV), trading spreads,
 *      fund inception date / track record, replication methodology, distribution consistency.
 *   5. Diversification (20% default): number of underlying constituents, top 10 concentration,
 *      sector concentration, country exposure, currency exposure, and peer JSE ETF overlap.
 *
 * Zero opaque AI scoring — every sub-metric exposes its raw value, formula, score (0–100),
 * data basis (Observed / Estimated / Unavailable), data source, and last updated date.
 * Missing inputs are dynamically renormalized across available evidence.
 *
 * Includes 9 institutional ETF rankings and user-customisable pillar weights persisted to localStorage.
 */

import { state } from "../core/state.js";
import { sliceHistoryToTMinus1 } from "../core/utils.js";
import {
    calculateDailyReturns,
    calculateCagr,
    calculateVolatility,
    calculateDownsideDeviation,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateTrackingError,
    calculateTrackingDifference,
    calculateDrawdowns,
    calculateVaR,
    calculateRollingReturns,
    JSE_TRADING_DAYS_PER_YEAR,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";
import { calculatePairwiseOverlap } from "./overlap.js";

// ─── 1. PILLAR DEFINITIONS, DEFAULT WEIGHTS & PRESETS ────────────────────────

export const PILLAR_KEYS = [
    "performance",
    "cost",
    "risk",
    "fundQuality",
    "diversification"
];

export const PILLAR_META = {
    performance: {
        key: "performance",
        name: "Performance",
        shortName: "Perf",
        color: "#2ec282",
        formula: "Weighted blend of 1Y/3Y/5Y CAGR (30%), Risk-Adjusted Return (20%), Monthly Consistency (15%), Benchmark-Relative Alpha (20%), and Rolling 12M Performance (15%)."
    },
    cost: {
        key: "cost",
        name: "Cost Efficiency",
        shortName: "Cost",
        color: "#d4a84b",
        formula: "Weighted blend of Total Expense Ratio vs peers (45%), Tracking Difference (25%), Tracking Error (15%), and Estimated Transaction/Spread Cost (15%)."
    },
    risk: {
        key: "risk",
        name: "Risk Profile",
        shortName: "Risk",
        color: "#f59e0b",
        formula: "Weighted blend of Annualised Volatility (20%), Max Drawdown (20%), Downside Deviation (15%), Sortino Ratio (15%), Sharpe Ratio (15%), and 95% 1-Day VaR (15%)."
    },
    fundQuality: {
        key: "fundQuality",
        name: "Fund Quality",
        shortName: "Quality",
        color: "#38bdf8",
        formula: "Weighted blend of Fund Size & Liquidity (30%), Trading Spreads (20%), Track Record / Inception (15%), Replication Methodology (15%), and Distribution Consistency (20%)."
    },
    diversification: {
        key: "diversification",
        name: "Diversification",
        shortName: "Divers.",
        color: "#d4a84b",
        formula: "Weighted blend of Constituent Count (20%), Top 10 Concentration (25%), Sector Concentration (15%), Country Exposure (15%), Currency Exposure (10%), and JSE Peer Overlap Uniqueness (15%)."
    }
};

export const DEFAULT_QUALITY_WEIGHTS = {
    performance: 25,
    cost: 20,
    risk: 20,
    fundQuality: 15,
    diversification: 20
};

export const QUALITY_WEIGHT_PRESETS = {
    balanced: {
        name: "Institutional Balanced",
        desc: "Equal emphasis across returns, costs, risk, fund quality & diversification",
        weights: { performance: 25, cost: 20, risk: 20, fundQuality: 15, diversification: 20 }
    },
    growth: {
        name: "Long-Term Growth",
        desc: "Prioritises multi-year CAGR, rolling 12M momentum & benchmark alpha",
        weights: { performance: 45, cost: 15, risk: 15, fundQuality: 10, diversification: 15 }
    },
    low_cost: {
        name: "Fee-Conscious Passive",
        desc: "Prioritises low TER, tight tracking difference & low trading friction",
        weights: { performance: 15, cost: 40, risk: 15, fundQuality: 15, diversification: 15 }
    },
    defensive: {
        name: "Defensive / Low Risk",
        desc: "Prioritises low volatility, shallow drawdowns, Sortino & VaR containment",
        weights: { performance: 15, cost: 15, risk: 40, fundQuality: 15, diversification: 15 }
    },
    income: {
        name: "Income & Fund Stability",
        desc: "Prioritises distribution consistency, liquidity, risk control & low fees",
        weights: { performance: 20, cost: 20, risk: 20, fundQuality: 25, diversification: 15 }
    }
};

// Backward-compatible exports expected by currencyReport.js and legacy callers
export const FACTOR_LABELS = {
    performance: "Performance",
    cost: "Cost Efficiency",
    risk: "Risk Profile",
    fundQuality: "Fund Quality",
    diversification: "Diversification"
};
export const DEFAULT_INTELLIGENCE_WEIGHTS = {
    performance: 0.25,
    cost: 0.20,
    risk: 0.20,
    fundQuality: 0.15,
    diversification: 0.20
};
export const WEIGHTING_PRESETS = QUALITY_WEIGHT_PRESETS;

// ─── 2. WEIGHT CUSTOMISATION & PERSISTENCE ───────────────────────────────────

const WEIGHTS_STORAGE_PREFIX = "jse_etf_quality_weights_v2_";
let activeWeightPresetKey = "balanced";
let customWeightsState = null;

function getWeightsStorageKey() {
    const uid = (typeof window !== "undefined" && window.currentUser?.id) || state?.currentUser?.id || "guest";
    return `${WEIGHTS_STORAGE_PREFIX}${uid}`;
}

export function normalizeQualityWeights(raw) {
    const out = {};
    let sum = 0;
    PILLAR_KEYS.forEach(k => {
        const val = Number(raw?.[k]);
        const safe = Number.isFinite(val) && val >= 0 ? val : DEFAULT_QUALITY_WEIGHTS[k];
        out[k] = safe;
        sum += safe;
    });
    if (sum <= 0) return { ...DEFAULT_QUALITY_WEIGHTS };
    // Normalize to integer percentages summing to exactly 100
    const scaled = {};
    let running = 0;
    PILLAR_KEYS.forEach((k, idx) => {
        if (idx === PILLAR_KEYS.length - 1) {
            scaled[k] = Math.max(0, Math.round(100 - running));
        } else {
            const p = Math.round((out[k] / sum) * 100);
            scaled[k] = p;
            running += p;
        }
    });
    return scaled;
}

export function getCustomQualityWeights() {
    if (customWeightsState) return { ...customWeightsState };
    try {
        if (typeof localStorage !== "undefined") {
            const raw = localStorage.getItem(getWeightsStorageKey());
            if (raw) {
                const parsed = JSON.parse(raw);
                customWeightsState = normalizeQualityWeights(parsed.weights || parsed);
                if (parsed.presetKey) activeWeightPresetKey = parsed.presetKey;
                return { ...customWeightsState };
            }
        }
    } catch (_) {}
    return { ...DEFAULT_QUALITY_WEIGHTS };
}

export function getActiveWeightPresetKey() {
    return activeWeightPresetKey;
}

export function setCustomQualityWeights(newWeights, presetKey = "custom") {
    const normalized = normalizeQualityWeights(newWeights);
    customWeightsState = normalized;
    activeWeightPresetKey = presetKey || "custom";
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem(getWeightsStorageKey(), JSON.stringify({
                weights: normalized,
                presetKey: activeWeightPresetKey,
                updatedAt: new Date().toISOString()
            }));
        }
    } catch (_) {}
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(new CustomEvent("etf-weights-changed", {
            detail: { weights: normalized, presetKey: activeWeightPresetKey }
        }));
    }
    return normalized;
}

export function resetCustomQualityWeights() {
    return setCustomQualityWeights({ ...DEFAULT_QUALITY_WEIGHTS }, "balanced");
}

export function setIntelligenceWeightPreset(presetKey) {
    const preset = QUALITY_WEIGHT_PRESETS[presetKey];
    if (preset) {
        return setCustomQualityWeights(preset.weights, presetKey);
    }
    return getCustomQualityWeights();
}

export function getActiveWeights() {
    const w = getCustomQualityWeights();
    const decimals = {};
    PILLAR_KEYS.forEach(k => { decimals[k] = (w[k] || 0) / 100; });
    return decimals;
}

// Canonical server sync hooks (retained for backward compatibility with scanner/app startup)
const _canonicalScoreMap = new Map();
let _canonicalScannedAt = null;
let _syncInFlight = null;

export function getCanonicalScoreRecord(ticker) {
    if (!ticker) return null;
    return _canonicalScoreMap.get(String(ticker).toUpperCase()) || null;
}

export async function syncCanonicalScores(forceRefresh = false) {
    if (_syncInFlight && !forceRefresh) return _syncInFlight;
    _syncInFlight = (async () => {
        try {
            if (typeof fetch !== "function") return false;
            const url = forceRefresh ? "/api/etf-scanner/opportunities?refresh=true" : "/api/etf-scanner/opportunities";
            const res = await fetch(url);
            if (!res.ok) return false;
            const json = await res.json();
            const list = Array.isArray(json.opportunities) ? json.opportunities : [];
            _canonicalScoreMap.clear();
            for (const rec of list) {
                if (rec && rec.ticker) _canonicalScoreMap.set(String(rec.ticker).toUpperCase(), rec);
            }
            _canonicalScannedAt = json.summary?.scanned_at || new Date().toISOString();
            if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
                window.dispatchEvent(new CustomEvent("jse-canonical-scores-synced", {
                    detail: { count: _canonicalScoreMap.size, scannedAt: _canonicalScannedAt }
                }));
            }
            return true;
        } catch (_) {
            return false;
        } finally {
            _syncInFlight = null;
        }
    })();
    return _syncInFlight;
}

// ─── 3. NUMERIC & TAXONOMY HELPERS ───────────────────────────────────────────

function clamp(v, lo = 0, hi = 100) {
    return Math.max(lo, Math.min(hi, Number(v)));
}

function finite(v) {
    if (v === null || v === undefined || typeof v === "boolean" || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function round1(v) {
    return Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

function round2(v) {
    return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

function linearScore(val, badVal, goodVal) {
    if (!Number.isFinite(val)) return null;
    if (goodVal === badVal) return 50;
    const t = (val - badVal) / (goodVal - badVal);
    return round1(clamp(t * 100, 5, 100));
}

function weightedAverageSubMetrics(subMetrics) {
    let wSum = 0;
    let weighted = 0;
    let availableCount = 0;
    for (const m of subMetrics) {
        if (m.score !== null && Number.isFinite(m.score)) {
            wSum += m.weight;
            weighted += m.score * m.weight;
            availableCount++;
        }
    }
    return {
        score: wSum > 0 ? round1(clamp(weighted / wSum)) : null,
        coveragePct: subMetrics.length > 0 ? round1((availableCount / subMetrics.length) * 100) : 0,
        availableCount,
        totalCount: subMetrics.length
    };
}

function getAllEtfsUniverse(universeOverride = null) {
    if (Array.isArray(universeOverride) && universeOverride.length > 0) return universeOverride;
    if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    if (typeof globalThis !== "undefined" && Array.isArray(globalThis.etfs) && globalThis.etfs.length > 0) return globalThis.etfs;
    return [];
}

function isGlobalEtf(etf) {
    const tk = String(etf?.ticker || "").toUpperCase();
    const ac = String(etf?.assetClass || "").toLowerCase();
    const geo = String(etf?.geography || "").toLowerCase();
    return ac.includes("global") || ac.includes("offshore") || ac.includes("international") ||
        geo.includes("global") || geo.includes("us") || geo.includes("europe") || geo.includes("world") ||
        /500|WDM|NDQ|4IR|EMG|SYGEU|SYGUK|SYGJP|SYGW|10XUSA|10XWDM|CHN|IVYAI/.test(tk);
}

function isCommodityEtf(etf) {
    const tk = String(etf?.ticker || "").toUpperCase();
    const ac = String(etf?.assetClass || "").toLowerCase();
    const nm = String(etf?.name || "").toLowerCase();
    return ac.includes("commodit") || nm.includes("gold") || nm.includes("platinum") || nm.includes("palladium") || nm.includes("rhodium") ||
        /GLD|PLT|PLD|RHO/.test(tk);
}

function isFixedIncomeEtf(etf) {
    const tk = String(etf?.ticker || "").toUpperCase();
    const ac = String(etf?.assetClass || "").toLowerCase();
    const nm = String(etf?.name || "").toLowerCase();
    return ac.includes("fixed") || ac.includes("bond") || ac.includes("cash") || ac.includes("money") ||
        nm.includes("bond") || nm.includes("govi") || nm.includes("ilb") || nm.includes("traci") || nm.includes("income") ||
        /GVI|ILB|BND|TRA|INF|INC/.test(tk);
}

function isInflationProtectedEtf(etf) {
    const tk = String(etf?.ticker || "").toUpperCase();
    const nm = String(etf?.name || "").toLowerCase();
    const ac = String(etf?.assetClass || "").toLowerCase();
    return nm.includes("inflation") || nm.includes("ilb") || tk.includes("ILB") || tk.includes("INF") ||
        isCommodityEtf(etf) || ac.includes("real estate") || nm.includes("property") || nm.includes("reit") || nm.includes("resource") || tk === "STXRES";
}

function selectBenchmarkForEtf(etf, allEtfs) {
    const tk = String(etf?.ticker || "").toUpperCase();
    const find = (sym) => allEtfs.find(e => String(e.ticker || "").toUpperCase() === sym);
    if (isFixedIncomeEtf(etf)) return find("STXGVI") || find("CSGOVI") || find("STX40");
    if (isCommodityEtf(etf)) return find("GLD") || find("ETFGLD") || find("STX40");
    if (isGlobalEtf(etf)) {
        if (tk.includes("500") || tk.includes("USA")) return find("SYG500") || find("STX500") || find("STXWDM") || find("STX40");
        return find("STXWDM") || find("SYG500") || find("STX40");
    }
    return find("STX40") || find("CTOP50") || allEtfs[0] || null;
}

function mapScoreToTierMeta(scoreNum) {
    const s = Number.isFinite(scoreNum) ? scoreNum : 50;
    if (s >= 75) return { rating: "ELITE",    grade: "A+", tier: "Elite Quality",    qualityTier: "Elite Quality",    tierClass: "tier-elite",    ratingColor: "#2ec282", ratingBadge: "🟢" };
    if (s >= 65) return { rating: "STRONG",   grade: "A",  tier: "Strong Quality",   qualityTier: "Strong Quality",   tierClass: "tier-strong",   ratingColor: "#d4a84b", ratingBadge: "🔵" };
    if (s >= 55) return { rating: "MODERATE", grade: "B",  tier: "Moderate Quality", qualityTier: "Moderate Quality", tierClass: "tier-moderate", ratingColor: "#f59e0b", ratingBadge: "🟡" };
    return           { rating: "CAUTION",  grade: s >= 45 ? "C+" : "C", tier: "Below Average", qualityTier: "Below Average", tierClass: "tier-caution", ratingColor: "#e55661", ratingBadge: "🔴" };
}

// Known inception years & replication metadata for major JSE ETFs when absent on record
const KNOWN_INCEPTION_YEARS = {
    STX40: 2000, STXIND: 2002, STXFIN: 2002, STXRES: 2006, STXDIV: 2007, STXSWX: 2006,
    GLD: 2004, STXPRO: 2017, STXGVI: 2017, STXILB: 2017, STX500: 2017, STXWDM: 2017,
    STXEMG: 2017, STXNDQ: 2018, SYG500: 2017, SYGWD: 2008, SYGEU: 2005, SYGUK: 2005,
    SYGUS: 2007, SYGJP: 2008, SYG4IR: 2017, STXTRA: 2012, CTOP50: 2015, CSP500: 2016,
    CSPROP: 2009, NFEMOM: 2012, NFTRCI: 2012, ETFGLD: 2014, ETFPLT: 2014, STXCHN: 2020
};

function inferReplicationMethod(etf) {
    if (etf?.replication) return String(etf.replication);
    const tk = String(etf?.ticker || "").toUpperCase();
    const nm = String(etf?.name || "").toLowerCase();
    if (isCommodityEtf(etf)) return "Physical Bullion Backed";
    if (nm.includes("am") || nm.includes("active") || tk.includes("AMETF")) return "Active Physical";
    if (isGlobalEtf(etf) && (nm.includes("world") || nm.includes("em") || nm.includes("msci"))) return "Physical Optimised Sampling";
    if (isFixedIncomeEtf(etf)) return "Physical Optimised Sampling";
    return "Physical Full Replication";
}

function estimateConstituentCount(etf) {
    if (finite(etf?.constituentCount ?? etf?.holdingsCount) !== null) {
        return Math.round(Number(etf.constituentCount ?? etf.holdingsCount));
    }
    const holdings = Array.isArray(etf?.holdings) ? etf.holdings : [];
    const tk = String(etf?.ticker || "").toUpperCase();
    const nm = String(etf?.name || "").toLowerCase();
    if (isCommodityEtf(etf)) return 1;
    if (tk.includes("500") || nm.includes("s&p 500")) return 500;
    if (tk.includes("WDM") || tk.includes("SYGWD") || nm.includes("msci world")) return 1450;
    if (tk.includes("EMG") || nm.includes("emerging")) return 1200;
    if (tk.includes("NDQ") || nm.includes("nasdaq")) return 100;
    if (tk.includes("40") || nm.includes("top 40")) return 40;
    if (tk.includes("50") || nm.includes("top 50")) return 50;
    if (tk.includes("ALSI") || nm.includes("all share")) return 130;
    if (holdings.length > 0) return holdings.length;
    return isFixedIncomeEtf(etf) ? 18 : 35;
}

// ─── 4. CORE 5-PILLAR QUANTITATIVE ETF QUALITY SCORE ENGINE ──────────────────

/**
 * Calculates the deterministic, explainable 5-pillar ETF Quality Score (0–100)
 * @param {Object} etf - Target ETF object
 * @param {Object} [options] - { weightsOverride, etfsUniverse }
 * @returns {Object} Full score, 5 pillars, all sub-metrics, formulas, data source & timestamp
 */
export function calculateEtfQualityScore(etf, options = {}) {
    if (!etf) return getFallbackScore("UNKNOWN");

    const ticker = String(etf.ticker || "UNKNOWN").toUpperCase();
    const allEtfs = getAllEtfsUniverse(options.etfsUniverse);
    const weightsPct = options.weightsOverride
        ? normalizeQualityWeights(options.weightsOverride)
        : getCustomQualityWeights();

    // T-1 aligned historical price series
    const sliced = sliceHistoryToTMinus1(etf.history || [], etf.historyDates || []);
    const prices = (sliced.history || []).map(Number).filter(p => Number.isFinite(p) && p > 0);
    const dates = sliced.dates || [];
    const dailyReturns = calculateDailyReturns(prices);
    const histLen = prices.length;

    // Benchmark aligned history
    const benchmarkEtf = selectBenchmarkForEtf(etf, allEtfs);
    const bmPricesRaw = benchmarkEtf && Array.isArray(benchmarkEtf.history)
        ? sliceHistoryToTMinus1(benchmarkEtf.history, benchmarkEtf.historyDates || []).history.map(Number).filter(p => Number.isFinite(p) && p > 0)
        : [];
    const bmTicker = benchmarkEtf ? String(benchmarkEtf.ticker || "STX40").toUpperCase() : "STX40";

    // Common aligned daily return arrays vs benchmark (up to 1Y = 250 days)
    let alignedEtfRets = [];
    let alignedBmRets = [];
    if (prices.length >= 30 && bmPricesRaw.length >= 30 && benchmarkEtf && bmTicker !== ticker) {
        const alignLen = Math.min(250, prices.length, bmPricesRaw.length);
        alignedEtfRets = calculateDailyReturns(prices.slice(-alignLen));
        alignedBmRets = calculateDailyReturns(bmPricesRaw.slice(-alignLen));
    }

    // ── COMPUTE RAW QUANTITATIVE METRICS (via calcEngine.js) ──────────────────
    const ret1y = histLen >= 250
        ? round2(calculateCagr(prices[histLen - 250], prices[histLen - 1], 1) * 100)
        : (finite(etf.r250) ?? finite(etf.performanceMetrics?.return1y));

    const ret3y = histLen >= 750
        ? round2(calculateCagr(prices[histLen - 750], prices[histLen - 1], 3) * 100)
        : (finite(etf.r750) ?? finite(etf.cagr3y) ?? finite(etf.performanceMetrics?.cagr3y));

    const ret5y = histLen >= 1200
        ? round2(calculateCagr(prices[histLen - Math.min(1250, histLen)], prices[histLen - 1], Math.min(1250, histLen) / JSE_TRADING_DAYS_PER_YEAR) * 100)
        : (finite(etf.r1250) ?? finite(etf.cagr5y) ?? finite(etf.performanceMetrics?.cagr5y));

    const bmRet1y = bmPricesRaw.length >= 250
        ? round2(calculateCagr(bmPricesRaw[bmPricesRaw.length - 250], bmPricesRaw[bmPricesRaw.length - 1], 1) * 100)
        : finite(benchmarkEtf?.r250);

    // Volatility, Downside Deviation, Sharpe, Sortino, Drawdown, VaR
    const annualVolPct = dailyReturns.length >= 20
        ? round2(calculateVolatility(dailyReturns.slice(-250), JSE_TRADING_DAYS_PER_YEAR) * 100)
        : finite(etf.volatility);

    const downsideDevPct = dailyReturns.length >= 20
        ? round2(calculateDownsideDeviation(dailyReturns.slice(-250), 0, JSE_TRADING_DAYS_PER_YEAR) * 100)
        : (annualVolPct !== null ? round2(annualVolPct * 0.72) : null);

    const effectiveAnnualRetDec = (ret3y ?? ret1y) !== null ? (ret3y ?? ret1y) / 100 : null;
    const sharpe = (effectiveAnnualRetDec !== null && annualVolPct !== null && annualVolPct > 0.2)
        ? round2(calculateSharpeRatio(effectiveAnnualRetDec, annualVolPct / 100, DEFAULT_SA_RISK_FREE_RATE))
        : finite(etf.sharpe);

    const sortino = (effectiveAnnualRetDec !== null && downsideDevPct !== null && downsideDevPct > 0.2)
        ? round2(calculateSortinoRatio(effectiveAnnualRetDec, downsideDevPct / 100, DEFAULT_SA_RISK_FREE_RATE))
        : (sharpe !== null ? round2(sharpe * 1.25) : null);

    const ddStats = prices.length >= 20 ? calculateDrawdowns(prices.slice(-750)) : null;
    const maxDrawdownPct = ddStats ? -round2(Math.abs(ddStats.maxDrawdown) * 100) : (finite(etf.maxDrawdown) !== null ? -Math.abs(finite(etf.maxDrawdown)) : null);

    const varStats = dailyReturns.length >= 20 ? calculateVaR(dailyReturns.slice(-250), 0.95) : null;
    const var95Pct = varStats ? round2(varStats.historicalVaR * 100) : (annualVolPct !== null ? round2((annualVolPct / Math.sqrt(250)) * 1.645) : null);

    // Rolling 12-month performance & monthly consistency
    const rolling12m = prices.length > 260 ? calculateRollingReturns(prices, 250) : null;
    let monthlyWinRatePct = null;
    if (prices.length >= 63) {
        let pos = 0, tot = 0;
        for (let i = 21; i < prices.length; i += 21) {
            if (prices[i - 21] > 0) {
                if (prices[i] > prices[i - 21]) pos++;
                tot++;
            }
        }
        if (tot > 0) monthlyWinRatePct = round1((pos / tot) * 100);
    }

    // Tracking difference & tracking error
    let trackingDiffPct = null;
    let trackingErrorPct = null;
    if (bmTicker === ticker) {
        trackingDiffPct = round2(-(finite(etf.ter) || 0.10));
        trackingErrorPct = 0.08;
    } else {
        if (ret1y !== null && bmRet1y !== null) {
            trackingDiffPct = round2(calculateTrackingDifference(ret1y / 100, bmRet1y / 100) * 100);
        }
        if (alignedEtfRets.length >= 20 && alignedBmRets.length === alignedEtfRets.length) {
            trackingErrorPct = round2(calculateTrackingError(alignedEtfRets, alignedBmRets, JSE_TRADING_DAYS_PER_YEAR) * 100);
        }
    }

    // ── PILLAR 1: PERFORMANCE ─────────────────────────────────────────────────
    const cagrBlend = (() => {
        const parts = [];
        if (ret1y !== null) parts.push({ v: ret1y, w: 0.35 });
        if (ret3y !== null) parts.push({ v: ret3y, w: 0.35 });
        if (ret5y !== null) parts.push({ v: ret5y, w: 0.30 });
        if (parts.length === 0) return null;
        const ws = parts.reduce((s, p) => s + p.w, 0);
        return round2(parts.reduce((s, p) => s + p.v * p.w, 0) / ws);
    })();

    const perfAlpha1y = (ret1y !== null && bmRet1y !== null) ? round2(ret1y - bmRet1y) : null;

    const perfSubMetrics = [
        {
            id: "annualised_returns",
            label: "1Y / 3Y / 5Y Annualised Returns",
            weight: 0.30,
            rawValue: cagrBlend,
            displayValue: `1Y: ${ret1y !== null ? `${ret1y >= 0 ? "+" : ""}${ret1y}%` : "N/A"} · 3Y: ${ret3y !== null ? `${ret3y >= 0 ? "+" : ""}${ret3y}%` : "N/A"} · 5Y: ${ret5y !== null ? `${ret5y >= 0 ? "+" : ""}${ret5y}%` : "N/A"}`,
            score: linearScore(cagrBlend, -5, 22),
            basis: histLen >= 250 ? "Observed" : (ret1y !== null ? "Observed" : "Unavailable"),
            formula: "CAGR = (P_end / P_start)^(1/years) − 1 blended across 1Y, 3Y, 5Y horizons"
        },
        {
            id: "risk_adjusted_perf",
            label: "Risk-Adjusted Return (Sharpe / Sortino)",
            weight: 0.20,
            rawValue: sharpe,
            displayValue: sharpe !== null ? `Sharpe ${sharpe.toFixed(2)}${sortino !== null ? ` · Sortino ${sortino.toFixed(2)}` : ""}` : "N/A",
            score: linearScore(sharpe, -0.4, 1.2),
            basis: dailyReturns.length >= 20 ? "Observed" : (sharpe !== null ? "Estimated" : "Unavailable"),
            formula: "Sharpe = (R_annual − 7.5% SARB Rf) / σ_annual"
        },
        {
            id: "performance_consistency",
            label: "Performance Consistency (Monthly Win Rate)",
            weight: 0.15,
            rawValue: monthlyWinRatePct,
            displayValue: monthlyWinRatePct !== null ? `${monthlyWinRatePct}% positive months` : "N/A",
            score: linearScore(monthlyWinRatePct, 35, 72),
            basis: monthlyWinRatePct !== null ? "Observed" : "Unavailable",
            formula: "% of 21-trading-day monthly periods with positive price return"
        },
        {
            id: "benchmark_relative",
            label: `Benchmark-Relative Alpha (vs ${bmTicker})`,
            weight: 0.20,
            rawValue: perfAlpha1y,
            displayValue: perfAlpha1y !== null ? `${perfAlpha1y >= 0 ? "+" : ""}${perfAlpha1y}% (1Y vs ${bmTicker})` : "N/A",
            score: linearScore(perfAlpha1y, -12, 12),
            basis: perfAlpha1y !== null ? "Observed" : "Unavailable",
            formula: "1Y Excess Return = ETF 1Y Return − Peer Benchmark 1Y Return"
        },
        {
            id: "rolling_12m",
            label: "Rolling 12-Month Performance",
            weight: 0.15,
            rawValue: rolling12m ? rolling12m.medianPeriod : null,
            displayValue: rolling12m && rolling12m.periodsCount > 0
                ? `Median ${rolling12m.medianPeriod >= 0 ? "+" : ""}${rolling12m.medianPeriod}% (${rolling12m.percentPositive}% positive)`
                : "N/A (<1Y history)",
            score: rolling12m && rolling12m.periodsCount > 0
                ? round1(clamp((linearScore(rolling12m.medianPeriod, -4, 20) * 0.6) + (linearScore(rolling12m.percentPositive, 40, 95) * 0.4)))
                : null,
            basis: rolling12m && rolling12m.periodsCount > 0 ? "Observed" : "Unavailable",
            formula: "Median & % positive across all daily rolling 250-trading-day windows"
        }
    ];
    const perfAgg = weightedAverageSubMetrics(perfSubMetrics);

    // ── PILLAR 2: COST EFFICIENCY ─────────────────────────────────────────────
    const ter = finite(etf.ter);
    const adtvZar = finite(etf.dailyVolumeZar ?? etf.adtvZar);
    const aumM = finite(etf.aumZarMillions ?? etf.aum);
    const spreadBps = finite(etf.spreadBps ?? etf.bidAskSpreadBps) ?? (
        adtvZar !== null
            ? (adtvZar >= 20_000_000 ? 8 : adtvZar >= 5_000_000 ? 15 : adtvZar >= 1_000_000 ? 28 : 48)
            : (aumM !== null ? (aumM >= 5000 ? 12 : aumM >= 1000 ? 22 : 40) : 25)
    );
    // Estimated round-trip JSE transaction cost (brokerage + STRATE/IPL + half spread)
    const txCostBps = finite(etf.transactionCostBps) ?? Math.round(15 + spreadBps);

    const terScore = ter !== null ? linearScore(ter, 0.95, 0.08) : null;
    // Tracking difference: closer to 0 (or positive) is better; large negative drag penalised
    const tdScore = trackingDiffPct !== null
        ? (trackingDiffPct >= 0 ? clamp(78 + Math.min(22, trackingDiffPct * 2.5)) : linearScore(trackingDiffPct, -8.0, -0.1))
        : null;
    const teScore = trackingErrorPct !== null ? linearScore(trackingErrorPct, 16.0, 0.3) : null;
    const txScore = linearScore(txCostBps, 80, 18);

    const costSubMetrics = [
        {
            id: "ter",
            label: "Total Expense Ratio (TER)",
            weight: 0.45,
            rawValue: ter,
            displayValue: ter !== null ? `${ter.toFixed(2)}% p.a.` : "N/A",
            score: terScore,
            basis: ter !== null ? "Observed" : "Unavailable",
            formula: "Annualised ongoing fund fee scored linearly from 0.08% (100) to 0.95% (5)"
        },
        {
            id: "tracking_difference",
            label: `Tracking Difference (vs ${bmTicker})`,
            weight: 0.25,
            rawValue: trackingDiffPct,
            displayValue: trackingDiffPct !== null ? `${trackingDiffPct >= 0 ? "+" : ""}${trackingDiffPct.toFixed(2)}%` : "N/A",
            score: tdScore !== null ? round1(tdScore) : null,
            basis: trackingDiffPct !== null ? "Observed" : "Unavailable",
            formula: "TD = Cumulative 1Y ETF Return − Cumulative 1Y Benchmark Return"
        },
        {
            id: "tracking_error",
            label: `Tracking Error (vs ${bmTicker})`,
            weight: 0.15,
            rawValue: trackingErrorPct,
            displayValue: trackingErrorPct !== null ? `${trackingErrorPct.toFixed(2)}% p.a.` : "N/A",
            score: teScore,
            basis: trackingErrorPct !== null ? "Observed" : "Unavailable",
            formula: "TE = √250 × σ(R_etf,t − R_benchmark,t)"
        },
        {
            id: "transaction_costs",
            label: "Est. Transaction & Spread Cost",
            weight: 0.15,
            rawValue: txCostBps,
            displayValue: `~${txCostBps} bps (${(txCostBps / 100).toFixed(2)}%)`,
            score: txScore,
            basis: finite(etf.transactionCostBps) !== null ? "Observed" : "Estimated",
            formula: "Estimated JSE execution cost + bid-ask spread friction from liquidity tier"
        }
    ];
    const costAgg = weightedAverageSubMetrics(costSubMetrics);

    // ── PILLAR 3: RISK ────────────────────────────────────────────────────────
    const riskSubMetrics = [
        {
            id: "annualised_volatility",
            label: "Annualised Volatility",
            weight: 0.20,
            rawValue: annualVolPct,
            displayValue: annualVolPct !== null ? `${annualVolPct.toFixed(2)}% p.a.` : "N/A",
            score: linearScore(annualVolPct, 30, 5),
            basis: dailyReturns.length >= 20 ? "Observed" : (annualVolPct !== null ? "Estimated" : "Unavailable"),
            formula: "σ_annual = √250 × σ_daily (lower volatility scores higher)"
        },
        {
            id: "max_drawdown",
            label: "Maximum Drawdown",
            weight: 0.20,
            rawValue: maxDrawdownPct,
            displayValue: maxDrawdownPct !== null ? `${maxDrawdownPct.toFixed(2)}%` : "N/A",
            score: maxDrawdownPct !== null ? linearScore(Math.abs(maxDrawdownPct), 38, 3) : null,
            basis: ddStats ? "Observed" : (maxDrawdownPct !== null ? "Estimated" : "Unavailable"),
            formula: "Largest peak-to-trough percentage decline across up to 3Y daily prices"
        },
        {
            id: "downside_deviation",
            label: "Downside Deviation",
            weight: 0.15,
            rawValue: downsideDevPct,
            displayValue: downsideDevPct !== null ? `${downsideDevPct.toFixed(2)}% p.a.` : "N/A",
            score: linearScore(downsideDevPct, 22, 3),
            basis: dailyReturns.length >= 20 ? "Observed" : (downsideDevPct !== null ? "Estimated" : "Unavailable"),
            formula: "Annualised semi-deviation of negative daily returns below 0%"
        },
        {
            id: "sortino_ratio",
            label: "Sortino Ratio",
            weight: 0.15,
            rawValue: sortino,
            displayValue: sortino !== null ? sortino.toFixed(2) : "N/A",
            score: linearScore(sortino, -0.5, 1.8),
            basis: dailyReturns.length >= 20 ? "Observed" : (sortino !== null ? "Estimated" : "Unavailable"),
            formula: "Sortino = (R_annual − 7.5% SARB Rf) / Downside Deviation"
        },
        {
            id: "sharpe_ratio",
            label: "Sharpe Ratio",
            weight: 0.15,
            rawValue: sharpe,
            displayValue: sharpe !== null ? sharpe.toFixed(2) : "N/A",
            score: linearScore(sharpe, -0.4, 1.3),
            basis: dailyReturns.length >= 20 ? "Observed" : (sharpe !== null ? "Estimated" : "Unavailable"),
            formula: "Sharpe = (R_annual − 7.5% SARB Rf) / Annualised Volatility"
        },
        {
            id: "var_95",
            label: "Value at Risk (95% 1-Day VaR)",
            weight: 0.15,
            rawValue: var95Pct,
            displayValue: var95Pct !== null ? `-${var95Pct.toFixed(2)}% / day` : "N/A",
            score: linearScore(var95Pct, 3.5, 0.5),
            basis: varStats ? "Observed" : (var95Pct !== null ? "Estimated" : "Unavailable"),
            formula: "5th percentile tail loss of daily return distribution (95% confidence)"
        }
    ];
    const riskAgg = weightedAverageSubMetrics(riskSubMetrics);

    // ── PILLAR 4: FUND QUALITY ────────────────────────────────────────────────
    const currentYear = new Date().getFullYear();
    let inceptionYear = null;
    if (etf.inceptionDate || etf.inception) {
        const parsedYr = parseInt(String(etf.inceptionDate || etf.inception).slice(0, 4), 10);
        if (parsedYr >= 1995 && parsedYr <= currentYear) inceptionYear = parsedYr;
    }
    if (!inceptionYear && KNOWN_INCEPTION_YEARS[ticker]) {
        inceptionYear = KNOWN_INCEPTION_YEARS[ticker];
    }
    if (!inceptionYear && dates.length > 0) {
        const firstYr = parseInt(String(dates[0]).slice(0, 4), 10);
        if (firstYr >= 1995 && firstYr <= currentYear) inceptionYear = firstYr;
    }
    const trackRecordYears = inceptionYear ? Math.max(1, currentYear - inceptionYear) : (histLen >= 250 ? round1(histLen / 250) : null);

    // Size & Liquidity score
    let liqScore = null;
    let liqDisplay = "N/A";
    let liqBasis = "Unavailable";
    if (adtvZar !== null && adtvZar > 0) {
        liqScore = adtvZar >= 35_000_000 ? 96 : (adtvZar >= 10_000_000 ? 86 : (adtvZar >= 3_000_000 ? 74 : (adtvZar >= 800_000 ? 58 : 42)));
        liqDisplay = `ADTV R${(adtvZar / 1e6).toFixed(2)}m/day${aumM ? ` · AUM R${Math.round(aumM)}m` : ""}`;
        liqBasis = "Observed";
    } else if (aumM !== null && aumM > 0) {
        liqScore = aumM >= 5000 ? 90 : (aumM >= 1500 ? 76 : (aumM >= 400 ? 60 : 45));
        liqDisplay = `AUM R${Math.round(aumM).toLocaleString()}m`;
        liqBasis = "Observed";
    } else if (finite(etf.volume) !== null && finite(etf.volume) > 0) {
        const vol = finite(etf.volume);
        liqScore = vol >= 200000 ? 88 : (vol >= 50000 ? 74 : (vol >= 10000 ? 58 : 44));
        liqDisplay = `${Math.round(vol).toLocaleString()} shares/day`;
        liqBasis = "Observed";
    }

    const replicationMethod = inferReplicationMethod(etf);
    const replScore = replicationMethod.includes("Full") ? 95
        : (replicationMethod.includes("Bullion") ? 92
        : (replicationMethod.includes("Sampling") ? 86
        : (replicationMethod.includes("Active") ? 76 : 65)));

    const divYield = finite(etf.yield ?? etf.dividendYield);
    const distFreq = etf.distributionFrequency || (isCommodityEtf(etf) ? "None (Accumulating)" : (isGlobalEtf(etf) ? "Semi-Annual" : "Quarterly"));
    let distScore = null;
    if (divYield !== null) {
        if (isCommodityEtf(etf)) distScore = 55; // Bullion ETFs do not distribute by design
        else if (divYield >= 2.5 && divYield <= 9.5) distScore = 88;
        else if (divYield >= 1.0 && divYield < 2.5) distScore = 76;
        else if (divYield > 9.5) distScore = 72; // High yield sustainability check
        else distScore = 58;
    }

    const fundQualitySubMetrics = [
        {
            id: "size_liquidity",
            label: "Fund Size (AUM) & Liquidity",
            weight: 0.30,
            rawValue: adtvZar ?? aumM ?? finite(etf.volume),
            displayValue: liqDisplay,
            score: liqScore,
            basis: liqBasis,
            formula: "Tiered institutional liquidity score from JSE ADTV (ZAR/day) & AUM"
        },
        {
            id: "trading_spreads",
            label: "Trading Spreads (Bid-Ask)",
            weight: 0.20,
            rawValue: spreadBps,
            displayValue: `~${spreadBps} bps`,
            score: linearScore(spreadBps, 65, 6),
            basis: finite(etf.spreadBps ?? etf.bidAskSpreadBps) !== null ? "Observed" : "Estimated",
            formula: "JSE market-maker bid-ask spread tightness (lower bps = higher score)"
        },
        {
            id: "inception_track_record",
            label: "Fund Inception & Track Record",
            weight: 0.15,
            rawValue: trackRecordYears,
            displayValue: inceptionYear ? `Since ${inceptionYear} (${trackRecordYears} yrs)` : (trackRecordYears ? `${trackRecordYears} yrs history` : "N/A"),
            score: linearScore(trackRecordYears, 1, 12),
            basis: (etf.inceptionDate || etf.inception || KNOWN_INCEPTION_YEARS[ticker]) ? "Observed" : (trackRecordYears ? "Estimated" : "Unavailable"),
            formula: "Years of operating history (mature funds ≥10 yrs achieve full score)"
        },
        {
            id: "replication_methodology",
            label: "Replication Methodology",
            weight: 0.15,
            rawValue: replicationMethod,
            displayValue: replicationMethod,
            score: replScore,
            basis: etf.replication ? "Observed" : "Estimated",
            formula: "Physical Full (95) / Physical Bullion (92) / Optimised Sampling (86) / Active (76)"
        },
        {
            id: "distribution_consistency",
            label: "Distribution Consistency",
            weight: 0.20,
            rawValue: divYield,
            displayValue: divYield !== null ? `${divYield.toFixed(2)}% yield · ${distFreq}` : "N/A",
            score: distScore,
            basis: divYield !== null ? "Observed" : "Unavailable",
            formula: "Evaluates trailing distribution payout sustainability & regular schedule"
        }
    ];
    const fqAgg = weightedAverageSubMetrics(fundQualitySubMetrics);

    // ── PILLAR 5: DIVERSIFICATION ─────────────────────────────────────────────
    const holdings = Array.isArray(etf.holdings) ? etf.holdings : [];
    const constituentCount = estimateConstituentCount(etf);
    const sortedHoldingWeights = holdings
        .map(h => finite(h?.weight ?? h?.allocation))
        .filter(w => w !== null && w > 0)
        .sort((a, b) => b - a);

    const top10ConcentrationPct = sortedHoldingWeights.length > 0
        ? round1(Math.min(100, sortedHoldingWeights.slice(0, 10).reduce((s, w) => s + w, 0)))
        : (isCommodityEtf(etf) ? 100 : null);

    // Sector concentration
    let topSectorPct = null;
    if (etf.sectors && typeof etf.sectors === "object" && Object.keys(etf.sectors).length > 0) {
        const vals = Object.values(etf.sectors).map(Number).filter(v => Number.isFinite(v) && v > 0);
        const tot = vals.reduce((a, b) => a + b, 0) || 100;
        topSectorPct = round1((Math.max(...vals) / tot) * 100);
    } else if (isCommodityEtf(etf)) {
        topSectorPct = 100;
    } else if (isFixedIncomeEtf(etf)) {
        topSectorPct = 100;
    } else if (ticker === "STXRES" || ticker === "STXFIN" || ticker === "STXPRO") {
        topSectorPct = 92;
    } else if (ticker === "STXNDQ" || ticker === "SYG4IR") {
        topSectorPct = 58;
    } else {
        topSectorPct = isGlobalEtf(etf) ? 28 : 34;
    }

    // Country exposure breadth
    const geoLabel = etf.geography || (isGlobalEtf(etf) ? "Global / Multi-Country" : "South Africa");
    const countryScore = isGlobalEtf(etf)
        ? ((ticker.includes("WDM") || ticker.includes("SYGWD") || ticker.includes("EMG")) ? 95 : 80)
        : (isCommodityEtf(etf) ? 75 : 62);

    // Currency exposure diversification
    const currencyLabel = isGlobalEtf(etf)
        ? "Hard Currency (USD / Global FX)"
        : (isCommodityEtf(etf) ? "USD Bullion / ZAR Hedge" : (ticker.includes("40") || ticker.includes("ALSI") ? "ZAR + Rand-Hedge Dual-Listed" : "ZAR Domestic"));
    const currencyScore = isGlobalEtf(etf) ? 88 : (isCommodityEtf(etf) ? 82 : (ticker.includes("40") || ticker.includes("ALSI") ? 76 : 60));

    // Peer overlap with core JSE ETFs (via overlap.js)
    const peerBenchmarks = ["STX40", "SYG500", "STXWDM", "STXGVI", "GLD"]
        .filter(p => p !== ticker)
        .map(p => allEtfs.find(e => String(e.ticker || "").toUpperCase() === p))
        .filter(Boolean);
    let avgPeerOverlapPct = null;
    if (peerBenchmarks.length > 0) {
        const overlaps = peerBenchmarks.map(peer => calculatePairwiseOverlap(etf, peer));
        avgPeerOverlapPct = round1(overlaps.reduce((a, b) => a + b, 0) / overlaps.length);
    }

    const divSubMetrics = [
        {
            id: "constituent_count",
            label: "Number of Underlying Constituents",
            weight: 0.20,
            rawValue: constituentCount,
            displayValue: constituentCount === 1 ? "1 (Single Commodity)" : `${constituentCount.toLocaleString()} constituents`,
            score: constituentCount <= 1 ? 25 : linearScore(Math.log10(constituentCount), 0.7, 2.7),
            basis: (holdings.length > 0 || finite(etf.constituentCount) !== null) ? "Observed" : "Estimated",
            formula: "Log-scaled constituent breadth (40 ≈ 70, 500+ ≈ 100)"
        },
        {
            id: "top10_concentration",
            label: "Top 10 Holdings Concentration",
            weight: 0.25,
            rawValue: top10ConcentrationPct,
            displayValue: top10ConcentrationPct !== null ? `${top10ConcentrationPct}% in top 10` : "N/A",
            score: top10ConcentrationPct !== null ? linearScore(top10ConcentrationPct, 95, 15) : null,
            basis: sortedHoldingWeights.length > 0 ? "Observed" : (top10ConcentrationPct !== null ? "Estimated" : "Unavailable"),
            formula: "Sum of top 10 underlying stock weights (lower concentration = higher score)"
        },
        {
            id: "sector_concentration",
            label: "Sector Concentration",
            weight: 0.15,
            rawValue: topSectorPct,
            displayValue: topSectorPct !== null ? `Top sector ~${topSectorPct}%` : "N/A",
            score: linearScore(topSectorPct, 95, 22),
            basis: etf.sectors ? "Observed" : "Estimated",
            formula: "Dominant sector weight (broad multi-sector funds score highest)"
        },
        {
            id: "country_exposure",
            label: "Country / Geographic Exposure",
            weight: 0.15,
            rawValue: geoLabel,
            displayValue: geoLabel,
            score: countryScore,
            basis: etf.geography ? "Observed" : "Estimated",
            formula: "Multi-country global breadth (95) > Single major market (80) > Single domestic market (62)"
        },
        {
            id: "currency_exposure",
            label: "Currency Exposure",
            weight: 0.10,
            rawValue: currencyLabel,
            displayValue: currencyLabel,
            score: currencyScore,
            basis: "Estimated",
            formula: "Hard-currency & rand-hedge diversification profile"
        },
        {
            id: "peer_overlap",
            label: "Holdings Overlap with JSE Peers",
            weight: 0.15,
            rawValue: avgPeerOverlapPct,
            displayValue: avgPeerOverlapPct !== null ? `${avgPeerOverlapPct}% avg peer overlap` : "N/A",
            score: avgPeerOverlapPct !== null ? linearScore(avgPeerOverlapPct, 65, 0) : null,
            basis: avgPeerOverlapPct !== null ? "Observed" : "Unavailable",
            formula: "Average pairwise overlap vs core JSE benchmark ETFs (lower overlap = higher diversification value)"
        }
    ];
    const divAgg = weightedAverageSubMetrics(divSubMetrics);

    // ── AGGREGATE 5 PILLARS WITH USER-CUSTOMISABLE WEIGHTS & RENORMALIZATION ──
    const pillarBuild = {
        performance:     { agg: perfAgg, subMetrics: perfSubMetrics },
        cost:            { agg: costAgg, subMetrics: costSubMetrics },
        risk:            { agg: riskAgg, subMetrics: riskSubMetrics },
        fundQuality:     { agg: fqAgg,   subMetrics: fundQualitySubMetrics },
        diversification: { agg: divAgg,  subMetrics: divSubMetrics }
    };

    let availWeightSum = 0;
    const missingFactors = [];
    PILLAR_KEYS.forEach(k => {
        if (pillarBuild[k].agg.score !== null) {
            availWeightSum += weightsPct[k];
        } else {
            missingFactors.push(k);
        }
    });

    let totalWeighted = 0;
    const pillars = {};
    let totalSubAvail = 0;
    let totalSubCount = 0;

    PILLAR_KEYS.forEach(k => {
        const meta = PILLAR_META[k];
        const b = pillarBuild[k];
        const s = b.agg.score;
        const configuredW = weightsPct[k];
        const effW = (s !== null && availWeightSum > 0) ? (configuredW / availWeightSum) : 0;
        if (s !== null) totalWeighted += s * effW;
        totalSubAvail += b.agg.availableCount;
        totalSubCount += b.agg.totalCount;

        pillars[k] = {
            key: k,
            name: meta.name,
            shortName: meta.shortName,
            color: meta.color,
            score: s !== null ? round1(s * effW) : 0,
            rawScore: s !== null ? round1(s) : null,
            pct: s !== null ? Math.round(s) : 0,
            max: Math.round(effW * 100),
            configuredWeightPct: configuredW,
            weightPct: round1(effW * 100),
            coveragePct: b.agg.coveragePct,
            status: s !== null ? "available" : "missing",
            formula: meta.formula,
            desc: b.subMetrics.filter(m => m.score !== null).slice(0, 2).map(m => `${m.label}: ${m.displayValue}`).join(" · "),
            subMetrics: b.subMetrics
        };
    });

    const totalExact = availWeightSum > 0 ? round1(clamp(totalWeighted)) : 50.0;
    const total = Math.round(totalExact);
    const evidenceCoveragePct = totalSubCount > 0 ? round1((totalSubAvail / totalSubCount) * 100) : 0;
    const tierMeta = mapScoreToTierMeta(totalExact);

    const lastUpdatedDate = etf.priceDate || etf.returnsAnchorDate ||
        (dates.length > 0 ? dates[dates.length - 1] : null) ||
        (typeof window !== "undefined" && window.returnsAnchorDate) ||
        state?.latestDataDate ||
        new Date().toISOString().slice(0, 10);

    const dataSource = etf.dataSource || (histLen >= 20 ? "JSE Official EOD Feed, Issuer CISCA Factsheets & Supabase Market Vault" : "JSE ETF Registry Catalog & Issuer Factsheet Metadata");

    return {
        ticker,
        name: String(etf.name || ticker).replace(/\s*\(\s*\)\s*$/, "").trim(),
        issuer: etf.issuer || "JSE",
        assetClass: etf.assetClass || "SA Equity",
        total,
        totalScore: total,
        totalExact,
        ...tierMeta,
        classification: tierMeta.tier,
        riskScore: pillars.risk.rawScore,
        evidenceCoveragePct,
        missingFactors,
        weightsPreset: activeWeightPresetKey,
        weightsUsed: { ...weightsPct },
        methodology: "5-Pillar Quantitative ETF Quality Score (Reproducible Formula Engine)",
        dataSource,
        lastUpdatedDate,
        dataTimestamp: lastUpdatedDate,
        confidence: evidenceCoveragePct >= 80 ? `High (${evidenceCoveragePct}% Sub-Metric Coverage)` : `Moderate (${evidenceCoveragePct}% Sub-Metric Coverage)`,
        disclaimer: "Deterministic quantitative evaluation calculated from market & fund data — no opaque AI scoring. Analytical tool only, not financial advice.",
        metrics: {
            ret1y, ret3y, ret5y, perfAlpha1y, monthlyWinRatePct,
            rolling12mMedian: rolling12m?.medianPeriod ?? null,
            rolling12mPositivePct: rolling12m?.percentPositive ?? null,
            ter, trackingDiffPct, trackingErrorPct, txCostBps,
            annualVolPct, maxDrawdownPct, downsideDevPct, sortino, sharpe, var95Pct,
            adtvZar, aumM, spreadBps, inceptionYear, trackRecordYears, replicationMethod, divYield, distFreq,
            constituentCount, top10ConcentrationPct, topSectorPct, geoLabel, currencyLabel, avgPeerOverlapPct,
            benchmarkTicker: bmTicker
        },
        pillars
    };
}

function getFallbackScore(ticker) {
    const tierMeta = mapScoreToTierMeta(50);
    return {
        ticker,
        name: ticker,
        total: 50,
        totalScore: 50,
        totalExact: 50,
        ...tierMeta,
        classification: "Neutral",
        riskScore: null,
        evidenceCoveragePct: 0,
        missingFactors: [...PILLAR_KEYS],
        weightsPreset: activeWeightPresetKey,
        weightsUsed: getCustomQualityWeights(),
        methodology: "5-Pillar Quantitative ETF Quality Score",
        dataSource: "Unavailable",
        lastUpdatedDate: new Date().toISOString().slice(0, 10),
        dataTimestamp: new Date().toISOString().slice(0, 10),
        confidence: "Pending Data",
        disclaimer: "Deterministic quantitative evaluation — not financial advice.",
        metrics: {},
        pillars: {}
    };
}

// ─── 5. NINE INSTITUTIONAL ETF RANKINGS ENGINE ───────────────────────────────

export const ETF_RANKING_CATEGORIES = [
    {
        id: "best_overall",
        name: "Best Overall ETFs",
        shortLabel: "Best Overall",
        icon: "trophy",
        description: "Highest composite 5-pillar ETF Quality Scores across the entire JSE ETF universe."
    },
    {
        id: "best_risk_adjusted",
        name: "Best Risk-Adjusted ETFs",
        shortLabel: "Risk-Adjusted",
        icon: "shield-check",
        description: "Strongest Sharpe & Sortino ratios paired with controlled volatility and shallow drawdowns."
    },
    {
        id: "lowest_cost",
        name: "Lowest Cost ETFs",
        shortLabel: "Lowest Cost",
        icon: "percent",
        description: "Lowest Total Expense Ratios (TER) and strongest tracking efficiency across JSE funds."
    },
    {
        id: "best_dividend",
        name: "Best Dividend ETFs",
        shortLabel: "Best Dividend",
        icon: "coins",
        description: "Highest sustainable distribution yields paired with strong fund quality & low fee drag."
    },
    {
        id: "best_global",
        name: "Best Global Exposure ETFs",
        shortLabel: "Global Exposure",
        icon: "globe",
        description: "Top-scoring offshore & international equity ETFs for hard-currency diversification."
    },
    {
        id: "best_sa_equity",
        name: "Best SA Equity ETFs",
        shortLabel: "SA Equity",
        icon: "landmark",
        description: "Highest quality domestic South African equity ETFs on the JSE."
    },
    {
        id: "best_inflation",
        name: "Best Inflation Protection ETFs",
        shortLabel: "Inflation Shield",
        icon: "flame",
        description: "Inflation-linked bonds (ILBs), physical bullion commodities, REITs & hard-asset hedges."
    },
    {
        id: "best_defensive",
        name: "Best Defensive ETFs",
        shortLabel: "Defensive",
        icon: "shield",
        description: "Lowest volatility, lowest drawdown capital-preservation & fixed-income/gold funds."
    },
    {
        id: "best_growth",
        name: "Best Long-Term Growth ETFs",
        shortLabel: "Long-Term Growth",
        icon: "trending-up",
        description: "Strongest multi-year CAGR, rolling 12-month compounding & equity growth profiles."
    }
];

/**
 * Computes any of the 9 institutional ETF rankings deterministically from the universe.
 * @param {string} categoryId - One of ETF_RANKING_CATEGORIES ids
 * @param {Array} [etfsList] - Optional ETF universe array
 * @param {Object} [options] - { limit, weightsOverride }
 * @returns {Object} { category, items, totalEligible, computedAt, weightsUsed }
 */
export function computeEtfRankings(categoryId = "best_overall", etfsList = null, options = {}) {
    const allEtfs = getAllEtfsUniverse(etfsList);
    const limit = Number(options.limit) || 15;
    const category = ETF_RANKING_CATEGORIES.find(c => c.id === categoryId) || ETF_RANKING_CATEGORIES[0];

    const scored = allEtfs.map(etf => {
        const q = calculateEtfQualityScore(etf, {
            weightsOverride: options.weightsOverride,
            etfsUniverse: allEtfs
        });
        return { etf, score: q };
    });

    let eligible = scored;
    let rankMetricFn = (item) => item.score.totalExact;
    let rankHighlightFn = (item) => `Quality ${item.score.total}/100`;

    switch (category.id) {
        case "best_overall":
            rankMetricFn = (item) => item.score.totalExact;
            rankHighlightFn = (item) => `Score ${item.score.total}/100 (${item.score.grade})`;
            break;

        case "best_risk_adjusted":
            rankMetricFn = (item) => {
                const riskP = item.score.pillars.risk?.rawScore ?? 50;
                const sh = item.score.metrics.sharpe ?? 0;
                const so = item.score.metrics.sortino ?? 0;
                return (riskP * 0.45) + (item.score.totalExact * 0.30) + clamp(50 + sh * 25) * 0.15 + clamp(50 + so * 18) * 0.10;
            };
            rankHighlightFn = (item) => `Sharpe ${item.score.metrics.sharpe != null ? item.score.metrics.sharpe.toFixed(2) : "N/A"} · Risk ${Math.round(item.score.pillars.risk?.rawScore ?? 0)}/100`;
            break;

        case "lowest_cost":
            eligible = scored.filter(item => item.score.metrics.ter !== null);
            rankMetricFn = (item) => {
                const ter = item.score.metrics.ter ?? 1.0;
                const costP = item.score.pillars.cost?.rawScore ?? 50;
                // Strictly favour lowest TER with cost efficiency & overall quality tie-breaker
                return ((1.5 - Math.min(1.5, ter)) * 60) + (costP * 0.25) + (item.score.totalExact * 0.15);
            };
            rankHighlightFn = (item) => `TER ${(item.score.metrics.ter ?? 0).toFixed(2)}% · Cost ${Math.round(item.score.pillars.cost?.rawScore ?? 0)}/100`;
            break;

        case "best_dividend":
            eligible = scored.filter(item => (item.score.metrics.divYield ?? 0) >= 1.5);
            if (eligible.length === 0) eligible = scored;
            rankMetricFn = (item) => {
                const y = item.score.metrics.divYield ?? 0;
                const fq = item.score.pillars.fundQuality?.rawScore ?? 50;
                return (Math.min(12, y) * 6.5) + (item.score.totalExact * 0.35) + (fq * 0.15);
            };
            rankHighlightFn = (item) => `Yield ${(item.score.metrics.divYield ?? 0).toFixed(2)}% · ${item.score.metrics.distFreq || "Dist."}`;
            break;

        case "best_global":
            eligible = scored.filter(item => isGlobalEtf(item.etf) && !isCommodityEtf(item.etf));
            rankMetricFn = (item) => item.score.totalExact;
            rankHighlightFn = (item) => `${item.score.metrics.geoLabel} · Score ${item.score.total}/100`;
            break;

        case "best_sa_equity":
            eligible = scored.filter(item => !isGlobalEtf(item.etf) && !isFixedIncomeEtf(item.etf) && !isCommodityEtf(item.etf) && !String(item.etf.assetClass || "").toLowerCase().includes("real estate"));
            rankMetricFn = (item) => item.score.totalExact;
            rankHighlightFn = (item) => `SA Equity · 1Y ${item.score.metrics.ret1y != null ? `${item.score.metrics.ret1y >= 0 ? "+" : ""}${item.score.metrics.ret1y}%` : "N/A"}`;
            break;

        case "best_inflation":
            eligible = scored.filter(item => isInflationProtectedEtf(item.etf));
            rankMetricFn = (item) => {
                const nm = String(item.etf.name || "").toLowerCase();
                const isDirectIlbOrGold = nm.includes("inflation") || nm.includes("ilb") || isCommodityEtf(item.etf);
                return item.score.totalExact + (isDirectIlbOrGold ? 12 : 0);
            };
            rankHighlightFn = (item) => `${item.etf.assetClass || "Real Asset"} · Score ${item.score.total}/100`;
            break;

        case "best_defensive":
            eligible = scored.filter(item =>
                isFixedIncomeEtf(item.etf) ||
                isCommodityEtf(item.etf) ||
                String(item.etf.risk || "").toLowerCase() === "low" ||
                (item.score.metrics.annualVolPct !== null && item.score.metrics.annualVolPct <= 14.5)
            );
            if (eligible.length === 0) eligible = scored;
            rankMetricFn = (item) => {
                const riskP = item.score.pillars.risk?.rawScore ?? 50;
                const vol = item.score.metrics.annualVolPct ?? 16;
                const dd = Math.abs(item.score.metrics.maxDrawdownPct ?? 15);
                return (riskP * 0.45) + ((30 - Math.min(30, vol)) * 1.4) + ((35 - Math.min(35, dd)) * 0.6) + (item.score.totalExact * 0.2);
            };
            rankHighlightFn = (item) => `Vol ${item.score.metrics.annualVolPct != null ? `${item.score.metrics.annualVolPct.toFixed(1)}%` : "N/A"} · Max DD ${item.score.metrics.maxDrawdownPct != null ? `${item.score.metrics.maxDrawdownPct.toFixed(1)}%` : "N/A"}`;
            break;

        case "best_growth":
            eligible = scored.filter(item => !isFixedIncomeEtf(item.etf));
            rankMetricFn = (item) => {
                const perfP = item.score.pillars.performance?.rawScore ?? 50;
                const cagr = item.score.metrics.ret5y ?? item.score.metrics.ret3y ?? item.score.metrics.ret1y ?? 0;
                return (perfP * 0.50) + (clamp(50 + cagr * 2.2) * 0.30) + (item.score.totalExact * 0.20);
            };
            rankHighlightFn = (item) => {
                const m = item.score.metrics;
                if (m.ret5y != null) return `5Y CAGR ${m.ret5y >= 0 ? "+" : ""}${m.ret5y}%`;
                if (m.ret3y != null) return `3Y CAGR ${m.ret3y >= 0 ? "+" : ""}${m.ret3y}%`;
                return `1Y ${m.ret1y != null ? `${m.ret1y >= 0 ? "+" : ""}${m.ret1y}%` : "N/A"}`;
            };
            break;
    }

    const sorted = eligible
        .map(item => ({
            ...item,
            rankScore: round1(rankMetricFn(item)),
            highlight: rankHighlightFn(item)
        }))
        .sort((a, b) => (b.rankScore - a.rankScore) || (b.score.totalExact - a.score.totalExact));

    return {
        category,
        totalEligible: sorted.length,
        items: sorted.slice(0, limit).map((item, idx) => ({
            rank: idx + 1,
            ticker: item.score.ticker,
            name: item.score.name,
            issuer: item.score.issuer,
            assetClass: item.score.assetClass,
            qualityScore: item.score.total,
            qualityExact: item.score.totalExact,
            grade: item.score.grade,
            rating: item.score.rating,
            ratingColor: item.score.ratingColor,
            rankScore: item.rankScore,
            highlight: item.highlight,
            metrics: item.score.metrics,
            pillars: item.score.pillars,
            dataSource: item.score.dataSource,
            lastUpdatedDate: item.score.lastUpdatedDate
        })),
        weightsUsed: getCustomQualityWeights(),
        computedAt: new Date().toISOString()
    };
}

// ─── 6. INTERACTIVE BADGES, TRANSPARENT MODAL & RANKINGS UI ──────────────────

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Renders an interactive, accessible ETF Quality Score badge (0–100 + Grade)
 */
export function renderQualityScoreBadge(scoreObj) {
    if (!scoreObj) return "";
    return `
        <span class="etf-intelligence-badge"
              onclick="event.stopPropagation(); window.showEtfIntelligenceModal && window.showEtfIntelligenceModal('${esc(scoreObj.ticker)}')"
              title="ETF Quality Score: ${scoreObj.total}/100 (${scoreObj.grade} · ${scoreObj.tier}) — Click for transparent 5-pillar formula breakdown"
              style="display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:6px; background:${scoreObj.ratingColor}18; border:1px solid ${scoreObj.ratingColor}48; color:${scoreObj.ratingColor}; font-size:11px; font-weight:700; cursor:pointer; user-select:none; white-space:nowrap;">
            <span style="font-size:12px; font-weight:800; font-family:'Outfit',sans-serif;">${scoreObj.total}</span>
            <span style="font-size:9.5px; opacity:0.9; font-weight:800;">${esc(scoreObj.grade)}</span>
        </span>
    `;
}

/**
 * Renders an embeddable 5-pillar Quality Score summary card (for ETF Explorer Details view)
 */
export function renderEtfQualityDetailCardHtml(etf) {
    const score = calculateEtfQualityScore(etf);
    const pillarList = PILLAR_KEYS.map(k => score.pillars[k]).filter(Boolean);

    return `
        <div class="glass-box etf-quality-detail-card" style="padding:16px; border-radius:10px; border:1px solid ${score.ratingColor}44; background:rgba(0,0,0,0.22); margin-top:14px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
                <div>
                    <div style="font-size:10px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">
                        5-Pillar Quantitative ETF Quality Score
                    </div>
                    <div style="display:flex; align-items:baseline; gap:8px; margin-top:4px;">
                        <span style="font-size:28px; font-weight:800; color:${score.ratingColor}; font-family:'Outfit',sans-serif; line-height:1;">${score.total}</span>
                        <span style="font-size:12px; color:var(--text-muted); font-weight:700;">/ 100</span>
                        <span style="font-size:11px; font-weight:800; padding:2px 8px; border-radius:4px; background:${score.ratingColor}20; color:${score.ratingColor};">GRADE ${esc(score.grade)} · ${esc(score.tier)}</span>
                    </div>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    <button type="button" onclick="window.showEtfIntelligenceModal && window.showEtfIntelligenceModal('${esc(score.ticker)}')" class="exec-mini-btn accent">
                        Full Formula &amp; Metrics ⓘ
                    </button>
                    <button type="button" onclick="window.openQualityWeightCustomiserModal && window.openQualityWeightCustomiserModal()" class="exec-mini-btn">
                        Customise Weights
                    </button>
                </div>
            </div>

            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
                ${pillarList.map(p => `
                    <div style="padding:8px 10px; border-radius:6px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color);">
                        <div style="display:flex; justify-content:space-between; font-size:10.5px; font-weight:700; margin-bottom:4px;">
                            <span>${esc(p.name)}</span>
                            <span style="color:${p.color};">${p.rawScore != null ? Math.round(p.rawScore) : "N/A"}</span>
                        </div>
                        <div style="height:4px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden;">
                            <div style="width:${p.pct}%; height:100%; background:${p.color};"></div>
                        </div>
                        <div style="font-size:9px; color:var(--text-muted); margin-top:4px;">Weight: ${p.weightPct}% · Cov: ${p.coveragePct}%</div>
                    </div>
                `).join("")}
            </div>

            <div style="font-size:10px; color:var(--text-muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.06);">
                <span><strong>Source:</strong> ${esc(score.dataSource)}</span>
                <span><strong>Updated:</strong> ${esc(score.lastUpdatedDate)} · <strong>Coverage:</strong> ${score.evidenceCoveragePct}%</span>
            </div>
        </div>
    `;
}

/**
 * Displays the transparent 5-pillar ETF Quality Score calculation modal with every underlying metric,
 * formula, weight, data source, and last updated date.
 */
export function showEtfIntelligenceModal(ticker) {
    const allEtfs = getAllEtfsUniverse();
    const etf = allEtfs.find(e => String(e.ticker || "").toUpperCase() === String(ticker || "").toUpperCase()) || { ticker };
    const score = calculateEtfQualityScore(etf, { etfsUniverse: allEtfs });

    let modal = document.getElementById("etf-intelligence-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "etf-intelligence-modal";
        modal.className = "cmd-modal-backdrop";
        modal.style.cssText = "position:fixed; inset:0; background:rgba(0,0,0,0.82); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; z-index:10010; padding:16px;";
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add("hide"); };
        document.body.appendChild(modal);
    }

    const pillarSections = PILLAR_KEYS.map(k => {
        const p = score.pillars[k];
        if (!p) return "";
        return `
            <div style="padding:12px 14px; background:rgba(255,255,255,0.025); border:1px solid var(--border-color); border-left:3px solid ${p.color}; border-radius:8px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <strong style="font-size:13px; color:var(--text-primary);">${esc(p.name)}</strong>
                        <span style="font-size:10px; padding:1px 6px; border-radius:4px; background:rgba(255,255,255,0.06); color:var(--text-muted);">Weight ${p.weightPct}%</span>
                    </div>
                    <div style="font-size:13px; font-weight:800; color:${p.color}; font-family:'Outfit',sans-serif;">
                        ${p.rawScore != null ? `${p.rawScore.toFixed(1)} / 100` : "N/A"}
                        <span style="font-size:10px; color:var(--text-muted); font-weight:600;"> (+${p.score.toFixed(1)} pts)</span>
                    </div>
                </div>
                <div style="height:5px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden; margin-bottom:8px;">
                    <div style="height:100%; width:${p.pct}%; background:${p.color};"></div>
                </div>
                <div style="font-size:10px; color:var(--text-muted); margin-bottom:8px; line-height:1.35;">
                    <strong>Formula:</strong> ${esc(p.formula)}
                </div>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(230px, 1fr)); gap:6px;">
                    ${(p.subMetrics || []).map(m => {
                        const basisCol = m.basis === "Observed" ? "#2ec282" : (m.basis === "Estimated" ? "#f59e0b" : "#94a3b8");
                        return `
                            <div style="padding:7px 9px; border-radius:6px; background:rgba(0,0,0,0.22); border:1px solid rgba(255,255,255,0.05); font-size:10.5px;">
                                <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
                                    <span style="color:var(--text-secondary); font-weight:600;">${esc(m.label)}</span>
                                    <span style="color:${basisCol}; font-size:8.5px; font-weight:800; text-transform:uppercase;">${esc(m.basis)}</span>
                                </div>
                                <div style="display:flex; justify-content:space-between; align-items:baseline; margin-top:3px; gap:6px;">
                                    <strong style="color:var(--text-primary); font-size:11px;">${esc(m.displayValue)}</strong>
                                    <span style="color:${p.color}; font-weight:800; font-size:10.5px;">${m.score !== null ? `${Math.round(m.score)}/100` : "—"}</span>
                                </div>
                                <div style="font-size:9px; color:var(--text-muted); margin-top:2px;">${esc(m.formula)}</div>
                            </div>
                        `;
                    }).join("")}
                </div>
            </div>
        `;
    }).join("");

    modal.innerHTML = `
        <div style="background:var(--bg-panel, #0f172a); border:1px solid var(--border-color, rgba(255,255,255,0.14)); border-radius:16px; max-width:860px; width:100%; max-height:90vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 25px 60px rgba(0,0,0,0.75); color:var(--text-primary, #f8fafc);">
            <div style="padding:18px 22px; border-bottom:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:flex-start; gap:12px; background:rgba(212, 168, 75,0.03);">
                <div>
                    <div style="font-size:10px; font-weight:800; color:var(--accent, #d4a84b); text-transform:uppercase; letter-spacing:0.6px;">
                        Transparent 5-Pillar Quantitative Evaluation · Zero Opaque AI
                    </div>
                    <h3 style="margin:3px 0 0 0; font-size:20px; font-weight:800; font-family:'Outfit',sans-serif;">
                        ${esc(score.ticker)} · ${esc(score.name)} — <span style="color:${score.ratingColor};">${score.total} / 100 (${esc(score.grade)})</span>
                    </h3>
                    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; font-size:10.5px; color:var(--text-secondary);">
                        <span style="font-weight:700; color:${score.ratingColor}; background:${score.ratingColor}1f; padding:2px 8px; border-radius:999px;">${score.ratingBadge} ${esc(score.tier)}</span>
                        <span><strong>Weights:</strong> Perf ${score.weightsUsed.performance}% · Cost ${score.weightsUsed.cost}% · Risk ${score.weightsUsed.risk}% · Quality ${score.weightsUsed.fundQuality}% · Divers. ${score.weightsUsed.diversification}%</span>
                    </div>
                    <div style="font-size:10px; color:var(--text-muted); margin-top:5px;">
                        <strong>Data Source:</strong> ${esc(score.dataSource)} &nbsp;|&nbsp; <strong>Last Updated:</strong> ${esc(score.lastUpdatedDate)} &nbsp;|&nbsp; <strong>Coverage:</strong> ${score.evidenceCoveragePct}%
                    </div>
                </div>
                <button type="button" onclick="document.getElementById('etf-intelligence-modal').classList.add('hide')" style="background:rgba(255,255,255,0.08); border:1px solid var(--border-color); color:var(--text-primary); width:32px; height:32px; border-radius:50%; cursor:pointer; font-size:16px;">✕</button>
            </div>

            <div style="padding:16px 22px; overflow-y:auto; display:flex; flex-direction:column; gap:12px; flex:1;">
                ${pillarSections}
                <div style="background:rgba(255,255,255,0.03); border-left:3px solid var(--accent); padding:10px 12px; border-radius:0 8px 8px 0; font-size:10.5px; color:var(--text-muted); line-height:1.45;">
                    <strong>Reproducible Methodology:</strong> ${esc(score.disclaimer)} Missing sub-metrics are excluded and remaining sub-metric weights are renormalized proportionally so funds are never penalised by missing fields.
                </div>
            </div>

            <div style="padding:12px 22px; border-top:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <button type="button" onclick="document.getElementById('etf-intelligence-modal').classList.add('hide'); window.openQualityWeightCustomiserModal && window.openQualityWeightCustomiserModal();" class="exec-mini-btn accent" style="padding:7px 14px; font-size:11.5px;">
                    Customise Scoring Weights
                </button>
                <button type="button" onclick="document.getElementById('etf-intelligence-modal').classList.add('hide')" class="exec-mini-btn" style="padding:7px 16px; font-size:11.5px;">
                    Close
                </button>
            </div>
        </div>
    `;

    modal.classList.remove("hide");
    modal.style.display = "flex";
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons({ root: modal });
}

export const showQualityScoreMethodology = showEtfIntelligenceModal;

/**
 * Interactive Scoring Weights Customiser Modal (syncs live across ETF Explorer & ETF Screener)
 */
let _draftQualityWeights = null;

function renderWeightCustomiserBodyHtml(draft) {
    const sum = PILLAR_KEYS.reduce((s, k) => s + (Number(draft[k]) || 0), 0);
    return `
        <div style="display:flex; flex-direction:column; gap:14px;">
            <p style="margin:0; font-size:11.5px; color:var(--text-secondary); line-height:1.45;">
                Adjust the weight of each quantitative pillar below. Weights are automatically normalised to 100% upon saving and immediately recalculate all ETF Quality Scores and all 9 rankings across ETF Explorer and ETF Screener.
            </p>

            <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                <span style="font-size:10px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Presets:</span>
                ${Object.entries(QUALITY_WEIGHT_PRESETS).map(([k, p]) => `
                    <button type="button" class="exec-mini-btn ${activeWeightPresetKey === k ? "accent" : ""}" onclick="window.applyQualityWeightPresetDraft && window.applyQualityWeightPresetDraft('${k}')" title="${esc(p.desc)}">${esc(p.name)}</button>
                `).join("")}
            </div>

            <div style="display:flex; flex-direction:column; gap:10px;">
                ${PILLAR_KEYS.map(k => {
                    const meta = PILLAR_META[k];
                    const v = Number(draft[k]) || 0;
                    const normPct = sum > 0 ? Math.round((v / sum) * 100) : 20;
                    return `
                        <div style="padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color);">
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
                                <strong style="font-size:12px; color:${meta.color};">${esc(meta.name)}</strong>
                                <span style="font-size:12px; font-weight:800; color:var(--text-primary); font-family:'Outfit',sans-serif;">
                                    <span id="qw-val-${k}">${v}</span>% <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(eff. <span id="qw-eff-${k}">${normPct}</span>%)</span>
                                </span>
                            </div>
                            <input type="range" min="0" max="60" step="5" value="${v}" oninput="window.updateQualityWeightSlider && window.updateQualityWeightSlider('${k}', this.value)" style="width:100%; accent-color:${meta.color}; cursor:pointer;">
                            <div style="font-size:9.5px; color:var(--text-muted); margin-top:3px;">${esc(meta.formula)}</div>
                        </div>
                    `;
                }).join("")}
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; padding-top:10px; border-top:1px solid var(--border-color); flex-wrap:wrap; gap:8px;">
                <div style="font-size:11px; color:var(--text-secondary);">
                    Raw Total: <strong id="qw-raw-sum" style="color:${sum === 100 ? "#2ec282" : "#f59e0b"};">${sum}%</strong> (normalised to 100% on save)
                </div>
                <div style="display:flex; gap:8px;">
                    <button type="button" class="exec-mini-btn danger" onclick="window.resetQualityWeightsFromModal && window.resetQualityWeightsFromModal()">Reset Default</button>
                    <button type="button" class="exec-mini-btn accent" style="padding:7px 16px; font-size:12px;" onclick="window.saveQualityWeightsFromModal && window.saveQualityWeightsFromModal()">Apply &amp; Recalculate</button>
                </div>
            </div>
        </div>
    `;
}

export function openQualityWeightCustomiserModal() {
    _draftQualityWeights = getCustomQualityWeights();
    let modal = document.getElementById("etf-weight-customiser-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "etf-weight-customiser-modal";
        modal.className = "cmd-modal-backdrop";
        modal.style.cssText = "position:fixed; inset:0; background:rgba(0,0,0,0.82); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; z-index:10012; padding:16px;";
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add("hide"); };
        document.body.appendChild(modal);
    }

    modal.innerHTML = `
        <div style="background:var(--bg-panel, #0f172a); border:1px solid var(--border-color); border-radius:14px; max-width:640px; width:100%; max-height:90vh; display:flex; flex-direction:column; overflow:hidden; color:var(--text-primary);">
            <div style="padding:16px 20px; border-bottom:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center;">
                <h3 style="margin:0; font-size:15px; font-weight:800;">Customise ETF Quality Score Weights</h3>
                <button type="button" onclick="document.getElementById('etf-weight-customiser-modal').classList.add('hide')" style="background:rgba(255,255,255,0.08); border:1px solid var(--border-color); color:var(--text-primary); width:30px; height:30px; border-radius:50%; cursor:pointer;">✕</button>
            </div>
            <div id="etf-weight-customiser-body" style="padding:16px 20px; overflow-y:auto;">
                ${renderWeightCustomiserBodyHtml(_draftQualityWeights)}
            </div>
        </div>
    `;
    modal.classList.remove("hide");
    modal.style.display = "flex";
}

/**
 * Shared 9-Ranking Institutional ETF Research & Rankings Hub Renderer
 * Embeds cleanly into both ETF Explorer and ETF Screener.
 */
let _activeRankingCategoryId = "best_overall";

export function renderEtfResearchRankingsHtml(activeCategoryId = null) {
    if (activeCategoryId && ETF_RANKING_CATEGORIES.some(c => c.id === activeCategoryId)) {
        _activeRankingCategoryId = activeCategoryId;
    }
    const ranking = computeEtfRankings(_activeRankingCategoryId, null, { limit: 15 });
    const w = ranking.weightsUsed;

    return `
        <div class="etf-research-rankings-hub glass-box" style="padding:18px 20px; border-radius:var(--radius-md); border:1px solid rgba(212, 168, 75,0.22); display:flex; flex-direction:column; gap:14px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:10px;">
                <div>
                    <div style="font-size:10px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.6px;">
                        Quantitative ETF Research &amp; Scoring Engine · 9 Institutional Rankings
                    </div>
                    <h3 style="margin:3px 0 0 0; font-size:16px; font-weight:800; color:var(--text-primary);">${esc(ranking.category.name)}</h3>
                    <p style="margin:2px 0 0 0; font-size:11px; color:var(--text-muted);">${esc(ranking.category.description)} (${ranking.totalEligible} eligible JSE ETFs evaluated)</p>
                </div>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                    <span style="font-size:10px; color:var(--text-muted); background:rgba(255,255,255,0.04); padding:4px 8px; border-radius:6px; border:1px solid var(--border-color);">
                        Weights: Perf ${w.performance}% · Cost ${w.cost}% · Risk ${w.risk}% · Qual ${w.fundQuality}% · Div ${w.diversification}%
                    </span>
                    <button type="button" class="exec-mini-btn accent" onclick="window.openQualityWeightCustomiserModal && window.openQualityWeightCustomiserModal()">
                        Customise Weights
                    </button>
                </div>
            </div>

            <!-- 9 Ranking Category Pills -->
            <div class="etf-ranking-tabs" style="display:flex; flex-wrap:wrap; gap:6px;">
                ${ETF_RANKING_CATEGORIES.map(c => `
                    <button type="button"
                        class="etf-ranking-tab-btn ${c.id === _activeRankingCategoryId ? "active" : ""}"
                        onclick="window.selectEtfRankingCategory && window.selectEtfRankingCategory('${c.id}')">
                        <i data-lucide="${c.icon}" style="width:12px; height:12px;"></i>
                        <span>${esc(c.shortLabel)}</span>
                    </button>
                `).join("")}
            </div>

            <!-- Ranked Leaderboard Table -->
            <div style="overflow-x:auto;">
                <table class="exec-table">
                    <thead>
                        <tr>
                            <th style="width:40px;">#</th>
                            <th>ETF</th>
                            <th>Asset Class</th>
                            <th style="text-align:center;">Quality Score</th>
                            <th style="text-align:center;">5 Pillars (P / C / R / Q / D)</th>
                            <th>Category Highlight</th>
                            <th style="text-align:right;">TER</th>
                            <th style="text-align:right;">1Y Ret</th>
                            <th style="text-align:right;">Sharpe</th>
                            <th style="text-align:right;">Max DD</th>
                            <th style="text-align:right;">Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${ranking.items.map(item => {
                            const r1y = item.metrics.ret1y;
                            const ter = item.metrics.ter;
                            const sh = item.metrics.sharpe;
                            const dd = item.metrics.maxDrawdownPct;
                            const pScores = PILLAR_KEYS.map(k => Math.round(item.pillars[k]?.rawScore ?? 0));
                            return `
                                <tr class="clickable" onclick="window.showEtfIntelligenceModal && window.showEtfIntelligenceModal('${esc(item.ticker)}')">
                                    <td style="font-weight:800; color:${item.rank <= 3 ? "var(--accent)" : "var(--text-muted)"}; font-family:'Outfit',sans-serif;">#${item.rank}</td>
                                    <td>
                                        <div style="font-weight:800; color:var(--accent);">${esc(item.ticker)}</div>
                                        <div style="font-size:10px; color:var(--text-secondary);">${esc(item.name)} <span style="color:var(--text-muted);">(${esc(item.issuer)})</span></div>
                                    </td>
                                    <td><span class="exec-mini-tag">${esc(item.assetClass)}</span></td>
                                    <td style="text-align:center;">
                                        ${renderQualityScoreBadge({ ticker: item.ticker, total: item.qualityScore, grade: item.grade, tier: item.rating, ratingColor: item.ratingColor })}
                                    </td>
                                    <td style="text-align:center; font-family:monospace; font-size:10.5px; color:var(--text-secondary);" title="Performance / Cost / Risk / Fund Quality / Diversification">
                                        ${pScores.join(" / ")}
                                    </td>
                                    <td style="font-size:10.5px; font-weight:700; color:var(--text-primary);">${esc(item.highlight)}</td>
                                    <td style="text-align:right; font-weight:700; color:${(ter ?? 1) <= 0.30 ? "#2ec282" : "#f59e0b"};">${ter != null ? `${ter.toFixed(2)}%` : "—"}</td>
                                    <td style="text-align:right; font-weight:700; color:${(r1y ?? 0) >= 0 ? "#2ec282" : "#e55661"};">${r1y != null ? `${r1y >= 0 ? "+" : ""}${r1y.toFixed(1)}%` : "—"}</td>
                                    <td style="text-align:right; font-weight:700;">${sh != null ? sh.toFixed(2) : "—"}</td>
                                    <td style="text-align:right; color:#e55661;">${dd != null ? `${dd.toFixed(1)}%` : "—"}</td>
                                    <td style="text-align:right; white-space:nowrap;">
                                        <button type="button" class="exec-mini-btn accent" onclick="event.stopPropagation(); window.showEtfIntelligenceModal && window.showEtfIntelligenceModal('${esc(item.ticker)}')">Audit</button>
                                        <button type="button" class="exec-mini-btn" onclick="event.stopPropagation(); window.addTickerToCompareAndOpen && window.addTickerToCompareAndOpen('${esc(item.ticker)}')">Compare</button>
                                        <button type="button" class="exec-mini-btn" onclick="event.stopPropagation(); window.addTickerToBuilderAndOpen && window.addTickerToBuilderAndOpen('${esc(item.ticker)}')">+ Build</button>
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>

            <div style="font-size:10px; color:var(--text-muted); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
                <span>Click any ETF row or score badge to inspect exact underlying metrics, formulas, data source &amp; last updated date.</span>
                <span>Reproducible 5-pillar formula engine · Updated ${esc(ranking.items[0]?.lastUpdatedDate || new Date().toISOString().slice(0, 10))}</span>
            </div>
        </div>
    `;
}

// ─── 7. GLOBAL BROWSER EXPORTS & EVENT HANDLERS ──────────────────────────────

if (typeof window !== "undefined") {
    window.calculateEtfQualityScore = calculateEtfQualityScore;
    window.computeEtfRankings = computeEtfRankings;
    window.ETF_RANKING_CATEGORIES = ETF_RANKING_CATEGORIES;
    window.renderQualityScoreBadge = renderQualityScoreBadge;
    window.renderEtfQualityDetailCardHtml = renderEtfQualityDetailCardHtml;
    window.renderEtfResearchRankingsHtml = renderEtfResearchRankingsHtml;
    window.showEtfIntelligenceModal = showEtfIntelligenceModal;
    window.showQualityScoreMethodology = showEtfIntelligenceModal;
    window.openQualityWeightCustomiserModal = openQualityWeightCustomiserModal;
    window.setIntelligenceWeightPreset = setIntelligenceWeightPreset;
    window.getCustomQualityWeights = getCustomQualityWeights;
    window.setCustomQualityWeights = setCustomQualityWeights;
    window.resetCustomQualityWeights = resetCustomQualityWeights;
    window.syncCanonicalScores = syncCanonicalScores;
    window.getCanonicalScoreRecord = getCanonicalScoreRecord;

    window.selectEtfRankingCategory = function(catId) {
        _activeRankingCategoryId = catId;
        document.querySelectorAll(".etf-rankings-mount").forEach(mount => {
            mount.innerHTML = renderEtfResearchRankingsHtml(catId);
        });
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    };

    window.updateQualityWeightSlider = function(pillarKey, value) {
        if (!_draftQualityWeights) _draftQualityWeights = getCustomQualityWeights();
        _draftQualityWeights[pillarKey] = Number(value) || 0;
        activeWeightPresetKey = "custom";
        const sum = PILLAR_KEYS.reduce((s, k) => s + (Number(_draftQualityWeights[k]) || 0), 0);
        const rawEl = document.getElementById("qw-raw-sum");
        if (rawEl) {
            rawEl.textContent = `${sum}%`;
            rawEl.style.color = sum === 100 ? "#2ec282" : "#f59e0b";
        }
        PILLAR_KEYS.forEach(k => {
            const valEl = document.getElementById(`qw-val-${k}`);
            const effEl = document.getElementById(`qw-eff-${k}`);
            const v = Number(_draftQualityWeights[k]) || 0;
            if (valEl) valEl.textContent = v;
            if (effEl) effEl.textContent = sum > 0 ? Math.round((v / sum) * 100) : 20;
        });
    };

    window.applyQualityWeightPresetDraft = function(presetKey) {
        const preset = QUALITY_WEIGHT_PRESETS[presetKey];
        if (!preset) return;
        _draftQualityWeights = { ...preset.weights };
        activeWeightPresetKey = presetKey;
        const body = document.getElementById("etf-weight-customiser-body");
        if (body) body.innerHTML = renderWeightCustomiserBodyHtml(_draftQualityWeights);
    };

    window.saveQualityWeightsFromModal = function() {
        if (_draftQualityWeights) setCustomQualityWeights(_draftQualityWeights, activeWeightPresetKey);
        const modal = document.getElementById("etf-weight-customiser-modal");
        if (modal) modal.classList.add("hide");
        refreshScoringConsumers();
    };

    window.resetQualityWeightsFromModal = function() {
        resetCustomQualityWeights();
        const modal = document.getElementById("etf-weight-customiser-modal");
        if (modal) modal.classList.add("hide");
        refreshScoringConsumers();
    };

    function refreshScoringConsumers() {
        document.querySelectorAll(".etf-rankings-mount").forEach(mount => {
            mount.innerHTML = renderEtfResearchRankingsHtml(_activeRankingCategoryId);
        });
        if (typeof window.renderScreenerView === "function" && document.getElementById("screener-panel")) {
            try { window.renderScreenerView(); } catch (_) {}
        }
        if (typeof window.renderEtfCards === "function") {
            try { window.renderEtfCards(); } catch (_) {}
        }
        if (typeof window.renderCurrencyScoreReport === "function" && document.getElementById("currency-score-report-container")) {
            try { window.renderCurrencyScoreReport(); } catch (_) {}
        }
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }
}
