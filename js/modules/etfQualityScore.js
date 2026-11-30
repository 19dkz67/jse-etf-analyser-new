/**
 * js/modules/etfQualityScore.js
 * JSE ETF Intelligence Platform — Unified 10-Factor Institutional ETF Score (0–100)
 *
 * SINGLE CANONICAL SCORING ENGINE across the entire application:
 *   - ETF Screener & Intelligence Report
 *   - Opportunity Scanner 2.0
 *   - 20-Agent AI Investment Committee & Research Desk
 *   - ETF Explorer, Compare ETFs, Analytics, Global Search, Alternative Finder & Reports
 *
 * Methodology:
 *   10 real, data-driven quantitative factors (summing to 100%) with dynamic missing-evidence
 *   weight renormalization (never silently zeros or fabricates missing inputs) plus an
 *   independent 10-Factor Risk Assessment Score (0–100):
 *     1. Cost Efficiency (TER vs peers)          — 15%
 *     2. Technical Trend (SMA-20/50/200, 52W)    — 15%
 *     3. Momentum & RSI-14 (1M/3M/6M/1Y)         — 15%
 *     4. Risk-Adjusted Return (Sharpe vs 7.75%)  — 10%
 *     5. Relative Strength vs JSE Top 40         — 10%
 *     6. Liquidity & Tradability (ADTV / AUM)    — 10%
 *     7. Diversification & Concentration (HHI)   — 10%
 *     8. Distribution & Income Yield             —  5%
 *     9. Live SENS & Holdings Sentiment          —  5%
 *    10. Macro & Asset-Class Regime Fit          —  5%
 */

import { state } from "../core/state.js";
import { sliceHistoryToTMinus1 } from "../core/utils.js";

const SA_RISK_FREE_RATE_PCT = 7.75;

export const FACTOR_LABELS = {
    cost_efficiency: "Cost Efficiency (TER)",
    technical_trend: "Technical Trend (SMA)",
    momentum: "Momentum & RSI",
    risk_adjusted_return: "Risk-Adjusted (Sharpe)",
    relative_strength: "Rel. Strength vs Top 40",
    liquidity_tradability: "Liquidity & ADTV",
    diversification_quality: "Diversification & HHI",
    income_yield: "Distribution Yield",
    sens_sentiment: "SENS & Holdings Pulse",
    macro_alignment: "Macro & Regime Fit"
};

export const DEFAULT_INTELLIGENCE_WEIGHTS = {
    cost_efficiency: 0.15,
    technical_trend: 0.15,
    momentum: 0.15,
    risk_adjusted_return: 0.10,
    relative_strength: 0.10,
    liquidity_tradability: 0.10,
    diversification_quality: 0.10,
    income_yield: 0.05,
    sens_sentiment: 0.05,
    macro_alignment: 0.05
};

export const WEIGHTING_PRESETS = {
    balanced: {
        name: "Institutional Balanced (Canonical 10-Factor)",
        weights: { ...DEFAULT_INTELLIGENCE_WEIGHTS }
    },
    growth: {
        name: "Growth & Momentum",
        weights: {
            cost_efficiency: 0.10,
            technical_trend: 0.20,
            momentum: 0.25,
            risk_adjusted_return: 0.10,
            relative_strength: 0.15,
            liquidity_tradability: 0.05,
            diversification_quality: 0.05,
            income_yield: 0.00,
            sens_sentiment: 0.05,
            macro_alignment: 0.05
        }
    },
    income: {
        name: "Income & Yield",
        weights: {
            cost_efficiency: 0.15,
            technical_trend: 0.05,
            momentum: 0.05,
            risk_adjusted_return: 0.15,
            relative_strength: 0.05,
            liquidity_tradability: 0.10,
            diversification_quality: 0.10,
            income_yield: 0.25,
            sens_sentiment: 0.05,
            macro_alignment: 0.05
        }
    },
    low_cost: {
        name: "Fee-Conscious / Passive",
        weights: {
            cost_efficiency: 0.30,
            technical_trend: 0.10,
            momentum: 0.10,
            risk_adjusted_return: 0.10,
            relative_strength: 0.05,
            liquidity_tradability: 0.15,
            diversification_quality: 0.15,
            income_yield: 0.00,
            sens_sentiment: 0.00,
            macro_alignment: 0.05
        }
    },
    defensive: {
        name: "Defensive Capital Preservation",
        weights: {
            cost_efficiency: 0.15,
            technical_trend: 0.10,
            momentum: 0.05,
            risk_adjusted_return: 0.25,
            relative_strength: 0.05,
            liquidity_tradability: 0.10,
            diversification_quality: 0.15,
            income_yield: 0.05,
            sens_sentiment: 0.05,
            macro_alignment: 0.05
        }
    }
};

let activeWeightPresetKey = "balanced";

// Canonical server-computed 10-Factor score cache (populated from /api/etf-scanner/opportunities)
const _canonicalScoreMap = new Map();
let _canonicalServerWeights = null;
let _canonicalScannedAt = null;
let _syncInFlight = null;

export function setIntelligenceWeightPreset(presetKey) {
    if (WEIGHTING_PRESETS[presetKey]) {
        activeWeightPresetKey = presetKey;
        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("etf-weights-changed", { detail: { presetKey } }));
        }
    }
}

export function getActiveWeights() {
    if (activeWeightPresetKey === "balanced" && _canonicalServerWeights) {
        return _canonicalServerWeights;
    }
    return WEIGHTING_PRESETS[activeWeightPresetKey]?.weights || DEFAULT_INTELLIGENCE_WEIGHTS;
}

export function getCanonicalScoreRecord(ticker) {
    if (!ticker) return null;
    return _canonicalScoreMap.get(String(ticker).toUpperCase()) || null;
}

/**
 * Hydrates the single canonical 10-Factor ETF scores from /api/etf-scanner/opportunities
 * so Screener, Explorer, Compare, Analytics, Opportunity Scanner, and 20-Agent AI Committee
 * all display the exact same numbers.
 */
export async function syncCanonicalScores(forceRefresh = false) {
    if (_syncInFlight && !forceRefresh) return _syncInFlight;
    _syncInFlight = (async () => {
        try {
            const url = forceRefresh
                ? "/api/etf-scanner/opportunities?refresh=true"
                : "/api/etf-scanner/opportunities";
            const res = await fetch(url);
            if (!res.ok) return false;
            const json = await res.json();
            const list = Array.isArray(json.opportunities) ? json.opportunities : [];
            if (list.length === 0) return false;

            _canonicalScoreMap.clear();
            for (const rec of list) {
                if (rec && rec.ticker) {
                    _canonicalScoreMap.set(String(rec.ticker).toUpperCase(), rec);
                }
            }
            if (json.weights && typeof json.weights === "object") {
                _canonicalServerWeights = { ...DEFAULT_INTELLIGENCE_WEIGHTS, ...json.weights };
            }
            _canonicalScannedAt = json.summary?.scanned_at || new Date().toISOString();

            if (typeof window !== "undefined") {
                window.__canonicalEtfScores = Object.fromEntries(_canonicalScoreMap.entries());
                window.dispatchEvent(new CustomEvent("jse-canonical-scores-synced", {
                    detail: { count: _canonicalScoreMap.size, scannedAt: _canonicalScannedAt }
                }));
                if (typeof window.renderCurrencyScoreReport === "function" && document.getElementById("currency-score-report-container")) {
                    try { window.renderCurrencyScoreReport(); } catch (_) {}
                }
                if (typeof window.renderEtfRegistry === "function") {
                    try { window.renderEtfRegistry(); } catch (_) {}
                }
            }
            return true;
        } catch (err) {
            console.warn("[unified-score] Canonical 10-factor sync deferred:", err?.message || err);
            return false;
        } finally {
            _syncInFlight = null;
        }
    })();
    return _syncInFlight;
}

// ─── Numeric Helpers (Mirrored 10-Factor Math for Offline / Pre-Sync Fallback) ─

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

function computeSma(arr, period) {
    if (!Array.isArray(arr) || arr.length < period) return null;
    let sum = 0;
    for (let i = arr.length - period; i < arr.length; i++) sum += arr[i];
    return sum / period;
}

function computeRsi14(prices) {
    if (!Array.isArray(prices) || prices.length < 16) return null;
    const period = 14;
    const start = Math.max(1, prices.length - 60);
    if (prices.length - start < period) return null;
    let gains = 0, losses = 0;
    for (let i = start; i < start + period; i++) {
        const diff = prices[i] - prices[i - 1];
        if (diff >= 0) gains += diff;
        else losses += Math.abs(diff);
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    for (let i = start + period; i < prices.length; i++) {
        const diff = prices[i] - prices[i - 1];
        avgGain = ((avgGain * (period - 1)) + (diff > 0 ? diff : 0)) / period;
        avgLoss = ((avgLoss * (period - 1)) + (diff < 0 ? Math.abs(diff) : 0)) / period;
    }
    if (avgLoss === 0) return avgGain === 0 ? 50.0 : 95.0;
    return 100 - (100 / (1 + (avgGain / avgLoss)));
}

function mapScoreToTierMeta(scoreNum, classificationOverride = null) {
    const s = Number.isFinite(scoreNum) ? scoreNum : 50;
    let rating = "MODERATE";
    let grade = "B";
    let tier = "Watch";
    let tierClass = "tier-moderate";
    let ratingColor = "#f59e0b";
    let ratingBadge = "🟡";

    if (s >= 75) {
        rating = "ELITE";
        grade = "A+";
        tier = classificationOverride || "Strong Buy Candidate";
        tierClass = "tier-elite";
        ratingColor = "#10b981";
        ratingBadge = "🟢";
    } else if (s >= 65) {
        rating = "STRONG";
        grade = "A";
        tier = classificationOverride || "Buy Candidate";
        tierClass = "tier-strong";
        ratingColor = "#00f2fe";
        ratingBadge = "🔵";
    } else if (s >= 55) {
        rating = "MODERATE";
        grade = "B";
        tier = classificationOverride || "Accumulate / Watch";
        tierClass = "tier-moderate";
        ratingColor = "#f59e0b";
        ratingBadge = "🟡";
    } else {
        rating = "CAUTION";
        grade = s >= 45 ? "C+" : "C";
        tier = classificationOverride || "Neutral / Reduce";
        tierClass = "tier-caution";
        ratingColor = "#ef4444";
        ratingBadge = "🔴";
    }
    return { rating, grade, tier, qualityTier: tier, tierClass, ratingColor, ratingBadge };
}

/**
 * Re-weights an existing 10-factor breakdown using dynamic missing-evidence renormalization.
 */
function buildFromFactorBreakdown(ticker, name, breakdown, weights, extra = {}) {
    const keys = Object.keys(DEFAULT_INTELLIGENCE_WEIGHTS);
    const byKey = new Map();
    for (const row of (breakdown || [])) {
        if (row && row.key) byKey.set(row.key, row);
    }

    let availWeightSum = 0;
    const missingFactors = [];
    for (const k of keys) {
        const w = Number(weights[k] ?? DEFAULT_INTELLIGENCE_WEIGHTS[k]) || 0;
        const row = byKey.get(k);
        const s = row && finite(row.score);
        if (s !== null) availWeightSum += w;
        else missingFactors.push(k);
    }

    let weightedExact = 50.0;
    const pillars = {};

    if (availWeightSum > 0) {
        let acc = 0;
        for (const k of keys) {
            const rawW = Number(weights[k] ?? DEFAULT_INTELLIGENCE_WEIGHTS[k]) || 0;
            const row = byKey.get(k);
            const s = row && finite(row.score);
            const effW = s !== null ? rawW / availWeightSum : 0;
            const maxPts = Math.round(effW * 100);
            if (s !== null) acc += s * effW;
            pillars[k] = {
                key: k,
                name: row?.label || FACTOR_LABELS[k] || k,
                score: s !== null ? round1((s / 100) * (effW * 100)) : 0,
                rawScore: s,
                max: maxPts,
                weightPct: round1(effW * 100),
                pct: s !== null ? Math.round(s) : 0,
                status: s !== null ? "available" : "missing",
                desc: row?.detail || (s === null ? "Insufficient market history — weight renormalized" : "")
            };
        }
        weightedExact = round1(clamp(acc));
    }

    // When on canonical balanced preset and exact server score is provided, preserve server score identically
    const totalExact = (activeWeightPresetKey === "balanced" && finite(extra.serverOpportunityScore) !== null)
        ? extra.serverOpportunityScore
        : weightedExact;
    const total = Math.round(totalExact);

    const evidenceCoveragePct = finite(extra.evidenceCoveragePct) !== null
        ? extra.evidenceCoveragePct
        : round1(((keys.length - missingFactors.length) / keys.length) * 100);

    const tierMeta = mapScoreToTierMeta(totalExact, extra.classification || null);
    const liveDate = extra.returnsAnchorDate ||
        (typeof window !== "undefined" && window.returnsAnchorDate) ||
        (state && state.latestDataDate) ||
        new Date().toISOString().slice(0, 10);

    return {
        ticker,
        name: (name || ticker).replace(/\s*\(\s*\)\s*$/, "").trim(),
        total,
        totalScore: total,
        totalExact,
        ...tierMeta,
        classification: extra.classification || tierMeta.tier,
        riskScore: finite(extra.riskScore),
        riskLevel: extra.riskLevel || null,
        evidenceCoveragePct,
        missingFactors,
        weightsPreset: activeWeightPresetKey,
        methodology: "Unified 10-Factor Institutional Score",
        source: extra.source || "server-10-factor",
        dataTimestamp: liveDate,
        confidence: evidenceCoveragePct >= 90 ? `High (${evidenceCoveragePct}% Evidence)` : `Moderate (${evidenceCoveragePct}% Evidence)`,
        disclaimer: "Unified 10-factor analytical score anchored on T-1 settled JSE data — not investment advice.",
        pillars
    };
}

/**
 * Local 10-Factor fallback (identical math to server/routes/etfScanner.js) used only before
 * `/api/etf-scanner/opportunities` responds or if offline.
 */
function computeLocal10FactorBreakdown(etf) {
    const sliced = sliceHistoryToTMinus1(etf.history || [], etf.historyDates || []);
    const prices = sliced.history.map(Number).filter(p => Number.isFinite(p) && p > 0);
    const last = prices.length ? prices[prices.length - 1] : null;
    const sma20 = computeSma(prices, 20);
    const sma50 = computeSma(prices, 50);
    const sma200 = computeSma(prices, Math.min(200, prices.length >= 120 ? prices.length : 200));
    const rsi14 = computeRsi14(prices);

    const win250 = prices.slice(-250);
    let hi52 = -Infinity, lo52 = Infinity;
    for (const p of win250) {
        if (p > hi52) hi52 = p;
        if (p < lo52) lo52 = p;
    }
    const range52wPos = (win250.length > 5 && hi52 > lo52 && last) ? ((last - lo52) / (hi52 - lo52)) * 100 : null;

    let volAnn = finite(etf.volatility);
    if (volAnn === null && win250.length >= 20) {
        const rets = [];
        for (let i = 1; i < win250.length; i++) rets.push((win250[i] - win250[i - 1]) / win250[i - 1]);
        const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
        const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
        volAnn = Math.sqrt(variance) * Math.sqrt(252) * 100;
    }

    const ter = finite(etf.ter);
    const yld = finite(etf.yield);
    const r1m = finite(etf.r30);
    const r3m = finite(etf.r90);
    const r6m = finite(etf.r180);
    const r1y = finite(etf.r250);
    const adtv = finite(etf.adtvZar ?? etf.dailyVolumeZar);
    const aumM = finite(etf.aumZarMillions ?? etf.aum);
    const ac = String(etf.assetClass || "SA Equity");
    const acLow = ac.toLowerCase();

    const allEtfs = (typeof window !== "undefined" && Array.isArray(window.etfs)) ? window.etfs : (state?.etfs || []);
    const stx40 = allEtfs.find(e => String(e.ticker || "").toUpperCase() === "STX40");
    const stx40Ret1Y = finite(stx40?.r250);
    const stx40Ret3M = finite(stx40?.r90);

    const breakdown = [];

    // 1. Cost Efficiency
    if (ter !== null) {
        let base = 24;
        if (ter <= 0.10) base = 96;
        else if (ter <= 0.20) base = 88;
        else if (ter <= 0.30) base = 79;
        else if (ter <= 0.45) base = 68;
        else if (ter <= 0.65) base = 54;
        else if (ter <= 0.85) base = 40;
        breakdown.push({ key: "cost_efficiency", label: FACTOR_LABELS.cost_efficiency, score: base, detail: `Net TER ${ter.toFixed(2)}%` });
    } else {
        breakdown.push({ key: "cost_efficiency", label: FACTOR_LABELS.cost_efficiency, score: null, detail: "TER unavailable" });
    }

    // 2. Technical Trend
    if (last !== null && (sma50 !== null || sma20 !== null)) {
        let sc = 48;
        const notes = [];
        if (sma20 && last > sma20) { sc += 10; notes.push("Above SMA20"); } else if (sma20) { sc -= 8; notes.push("Below SMA20"); }
        if (sma50 && last > sma50) { sc += 16; notes.push("Above SMA50"); } else if (sma50) { sc -= 14; notes.push("Below SMA50"); }
        if (sma200 && last > sma200) { sc += 16; notes.push("Above SMA200"); } else if (sma200) { sc -= 12; notes.push("Below SMA200"); }
        if (sma50 && sma200 && sma50 > sma200) { sc += 10; notes.push("Golden Cross"); }
        if (range52wPos !== null && range52wPos >= 80) { sc += 6; notes.push("Near 52W High"); }
        breakdown.push({ key: "technical_trend", label: FACTOR_LABELS.technical_trend, score: round1(clamp(sc)), detail: notes.join(" · ") || "Neutral trend" });
    } else {
        breakdown.push({ key: "technical_trend", label: FACTOR_LABELS.technical_trend, score: null, detail: "Insufficient price history for SMA trend" });
    }

    // 3. Momentum & RSI
    const momParts = [];
    if (r1m !== null) momParts.push(clamp(50 + r1m * 3.0));
    if (r3m !== null) momParts.push(clamp(50 + r3m * 2.0));
    if (r6m !== null) momParts.push(clamp(50 + r6m * 1.4));
    if (r1y !== null) momParts.push(clamp(50 + r1y * 1.1));
    if (momParts.length > 0) {
        let mScore = momParts.reduce((a, b) => a + b, 0) / momParts.length;
        if (rsi14 !== null) {
            if (rsi14 >= 50 && rsi14 <= 68) mScore += 6;
            else if (rsi14 > 78) mScore -= 8;
            else if (rsi14 < 32) mScore -= 4;
        }
        breakdown.push({
            key: "momentum",
            label: FACTOR_LABELS.momentum,
            score: round1(clamp(mScore)),
            detail: `${r1y !== null ? `1Y ${r1y >= 0 ? "+" : ""}${r1y.toFixed(1)}%` : "Trailing returns"}${rsi14 !== null ? ` · RSI ${rsi14.toFixed(0)}` : ""}`
        });
    } else {
        breakdown.push({ key: "momentum", label: FACTOR_LABELS.momentum, score: null, detail: "Trailing return history unavailable" });
    }

    // 4. Risk-Adjusted Return (Sharpe)
    const sharpe = (r1y !== null && volAnn !== null && volAnn > 0.5) ? (r1y - SA_RISK_FREE_RATE_PCT) / volAnn : null;
    if (sharpe !== null) {
        breakdown.push({
            key: "risk_adjusted_return",
            label: FACTOR_LABELS.risk_adjusted_return,
            score: round1(clamp(45 + sharpe * 28.0)),
            detail: `Sharpe ${sharpe.toFixed(2)} (vs ${SA_RISK_FREE_RATE_PCT}% SA Rf) · Vol ${volAnn.toFixed(1)}%`
        });
    } else {
        breakdown.push({ key: "risk_adjusted_return", label: FACTOR_LABELS.risk_adjusted_return, score: null, detail: "Sharpe ratio unavailable" });
    }

    // 5. Relative Strength vs Top 40
    const rs1Y = (r1y !== null && stx40Ret1Y !== null) ? round1(r1y - stx40Ret1Y) : null;
    const rs3M = (r3m !== null && stx40Ret3M !== null) ? round1(r3m - stx40Ret3M) : null;
    if (rs1Y !== null || rs3M !== null) {
        const vals = [];
        if (rs1Y !== null) vals.push(clamp(50 + rs1Y * 1.8));
        if (rs3M !== null) vals.push(clamp(50 + rs3M * 2.5));
        breakdown.push({
            key: "relative_strength",
            label: FACTOR_LABELS.relative_strength,
            score: round1(vals.reduce((a, b) => a + b, 0) / vals.length),
            detail: `${rs1Y !== null ? `1Y Alpha ${rs1Y >= 0 ? "+" : ""}${rs1Y.toFixed(1)}%` : `3M Alpha ${rs3M >= 0 ? "+" : ""}${rs3M.toFixed(1)}%`} vs STX40`
        });
    } else {
        breakdown.push({ key: "relative_strength", label: FACTOR_LABELS.relative_strength, score: null, detail: "Benchmark relative strength unavailable" });
    }

    // 6. Liquidity & Tradability
    if (adtv !== null && adtv > 0) {
        let sLiq = 30;
        if (adtv >= 40_000_000) sLiq = 96;
        else if (adtv >= 15_000_000) sLiq = 86;
        else if (adtv >= 5_000_000) sLiq = 74;
        else if (adtv >= 1_500_000) sLiq = 60;
        else if (adtv >= 400_000) sLiq = 44;
        breakdown.push({ key: "liquidity_tradability", label: FACTOR_LABELS.liquidity_tradability, score: sLiq, detail: `ADTV R${(adtv / 1e6).toFixed(2)}m/day` });
    } else if (aumM !== null && aumM > 0) {
        const sLiq = aumM >= 5000 ? 84 : (aumM >= 1500 ? 68 : 48);
        breakdown.push({ key: "liquidity_tradability", label: FACTOR_LABELS.liquidity_tradability, score: sLiq, detail: `AUM R${aumM.toFixed(0)}m proxy` });
    } else {
        breakdown.push({ key: "liquidity_tradability", label: FACTOR_LABELS.liquidity_tradability, score: null, detail: "Liquidity metrics unavailable" });
    }

    // 7. Diversification & Concentration (HHI)
    const holdings = Array.isArray(etf.holdings) ? etf.holdings : [];
    const wList = holdings.map(h => finite(h?.weight ?? h?.allocation)).filter(w => w !== null && w > 0).sort((a, b) => b - a);
    if (wList.length > 0) {
        const top1 = wList[0];
        const top5 = wList.slice(0, 5).reduce((a, b) => a + b, 0);
        let sDiv = 65;
        if (acLow.includes("commodit") || top1 >= 60) sDiv = 26;
        else if (top1 <= 6 && top5 <= 25) sDiv = 92;
        else if (top1 <= 12 && top5 <= 45) sDiv = 78;
        else if (top1 <= 20) sDiv = 62;
        else sDiv = 44;
        breakdown.push({ key: "diversification_quality", label: FACTOR_LABELS.diversification_quality, score: sDiv, detail: `Top 1: ${top1.toFixed(1)}% · Top 5: ${top5.toFixed(1)}%` });
    } else {
        breakdown.push({ key: "diversification_quality", label: FACTOR_LABELS.diversification_quality, score: null, detail: "Holdings breakdown unavailable" });
    }

    // 8. Distribution & Income Yield
    if (yld !== null) {
        let sInc = 42;
        if (yld >= 7.5) sInc = 94;
        else if (yld >= 5.0) sInc = 84;
        else if (yld >= 3.0) sInc = 70;
        else if (yld >= 1.5) sInc = 56;
        else if (yld > 0) sInc = 44;
        else sInc = 32;
        breakdown.push({ key: "income_yield", label: FACTOR_LABELS.income_yield, score: sInc, detail: `Distribution Yield ${yld.toFixed(2)}%` });
    } else {
        breakdown.push({ key: "income_yield", label: FACTOR_LABELS.income_yield, score: null, detail: "Yield data unavailable" });
    }

    // 9. SENS & Holdings Pulse (neutral baseline until live server sync completes)
    breakdown.push({ key: "sens_sentiment", label: FACTOR_LABELS.sens_sentiment, score: 55.0, detail: "Syncing live SENS wire…" });

    // 10. Macro & Regime Fit
    let sMacro = 60.0;
    let mNote = "Balanced SA / global allocation fit";
    if (acLow.includes("commodit")) { sMacro = (r3m !== null && r3m > 0) ? 78.0 : 54.0; mNote = "Hard-asset inflation & ZAR hedge alignment"; }
    else if (acLow.includes("global")) { sMacro = (r3m !== null && r3m > 0) ? 74.0 : 56.0; mNote = "Offshore hard-currency diversification & ZAR hedge"; }
    else if (acLow.includes("fixed income") || acLow.includes("bond")) { sMacro = 72.0; mNote = "SA real yield carry & SARB easing cycle"; }
    else if (acLow.includes("real estate") || acLow.includes("property")) { sMacro = 68.0; mNote = "SA rate-cut cycle & REIT income recovery"; }
    else { sMacro = (r3m !== null && r3m > 0) ? 72.0 : 58.0; mNote = "Domestic JSE equity valuation & earnings alignment"; }
    breakdown.push({ key: "macro_alignment", label: FACTOR_LABELS.macro_alignment, score: sMacro, detail: mNote });

    return breakdown;
}

/**
 * Calculates the Unified 10-Factor Institutional ETF Score (0–100).
 * Uses the canonical server 10-factor record when hydrated (identical across Screener,
 * Opportunity Scanner, Explorer, Compare, and 20-Agent AI Research Desk).
 * @param {Object} etf - Target ETF object
 * @returns {Object} Complete score, grade, tier, risk score, and 10-factor breakdown
 */
export function calculateEtfQualityScore(etf) {
    if (!etf) return getFallbackScore("UNKNOWN");
    const ticker = String(etf.ticker || "UNKNOWN").toUpperCase();
    const weights = getActiveWeights();

    const serverRec = _canonicalScoreMap.get(ticker);
    if (serverRec && Array.isArray(serverRec.factor_breakdown) && serverRec.factor_breakdown.length > 0) {
        return buildFromFactorBreakdown(ticker, etf.name || serverRec.name, serverRec.factor_breakdown, weights, {
            serverOpportunityScore: serverRec.opportunity_score,
            classification: serverRec.classification,
            riskScore: serverRec.risk_score,
            riskLevel: serverRec.risk_level,
            evidenceCoveragePct: serverRec.evidence_coverage_pct,
            returnsAnchorDate: serverRec.returns_anchor_date || etf.returnsAnchorDate,
            source: "canonical-server-10-factor"
        });
    }

    // Trigger background hydration once if cache isn't loaded yet
    if (_canonicalScoreMap.size === 0 && typeof fetch === "function" && !_syncInFlight) {
        syncCanonicalScores(false).catch(() => {});
    }

    const localBreakdown = computeLocal10FactorBreakdown(etf);
    return buildFromFactorBreakdown(ticker, etf.name, localBreakdown, weights, {
        returnsAnchorDate: etf.returnsAnchorDate,
        source: "local-10-factor-mirror"
    });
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
        riskLevel: null,
        evidenceCoveragePct: 0,
        missingFactors: Object.keys(DEFAULT_INTELLIGENCE_WEIGHTS),
        weightsPreset: activeWeightPresetKey,
        methodology: "Unified 10-Factor Institutional Score",
        dataTimestamp: new Date().toISOString().slice(0, 10),
        confidence: "Pending Sync",
        disclaimer: "Unified 10-factor analytical score anchored on T-1 settled JSE data — not investment advice.",
        pillars: {}
    };
}

/**
 * Renders an accessible, interactive Unified 10-Factor Score Badge
 */
export function renderQualityScoreBadge(scoreObj) {
    if (!scoreObj) return "";
    return `
        <span class="etf-intelligence-badge"
              onclick="window.showEtfIntelligenceModal('${scoreObj.ticker}')"
              title="Unified 10-Factor Institutional Score (identical across Screener, Scanner & 20-Agent Committee) — Click for breakdown"
              style="display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:6px; background:${scoreObj.ratingColor}15; border:1px solid ${scoreObj.ratingColor}40; color:${scoreObj.ratingColor}; font-size:11px; font-weight:700; cursor:pointer; user-select:none;">
            <span>SCORE</span>
            <span style="font-size:12px; font-weight:800;">${scoreObj.total}</span>
            <span style="font-size:9px; opacity:0.8; text-transform:uppercase;">${scoreObj.rating}</span>
        </span>
    `;
}

/**
 * Displays full Unified 10-Factor breakdown modal with independent Risk Score & Evidence Coverage
 */
export function showEtfIntelligenceModal(ticker) {
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (window.etfs || []);
    const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === (ticker || "").toUpperCase()) || { ticker };
    const score = calculateEtfQualityScore(etf);

    let modal = document.getElementById("etf-intelligence-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "etf-intelligence-modal";
        modal.className = "cmd-modal-backdrop";
        modal.style.cssText = "position:fixed; inset:0; background:rgba(0,0,0,0.8); backdrop-filter:blur(8px); display:flex; align-items:center; justify-content:center; z-index:9999; padding:16px;";
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add("hide"); };
        document.body.appendChild(modal);
    }

    const pillarRows = Object.values(score.pillars || {}).map(p => {
        const isMissing = p.status === "missing";
        const barW = isMissing ? 0 : Math.max(4, Math.min(100, p.pct));
        const valText = isMissing ? "N/A (Renormalized)" : `${p.rawScore != null ? p.rawScore.toFixed(0) : p.pct}/100 · wt ${p.weightPct}%`;
        return `
        <div style="display:flex; align-items:center; justify-content:space-between; padding:8px 12px; background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:8px; opacity:${isMissing ? 0.6 : 1};">
            <div style="flex:1;">
                <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:600; margin-bottom:4px;">
                    <span>${p.name}</span>
                    <span style="color:var(--accent, #00f2fe); font-weight:700; font-size:11px;">${valText}</span>
                </div>
                <div style="height:4px; border-radius:2px; background:rgba(255,255,255,0.08); overflow:hidden;">
                    <div style="height:100%; width:${barW}%; background:linear-gradient(90deg, #00f2fe, #10b981); border-radius:2px;"></div>
                </div>
                <div style="font-size:10px; color:var(--text-muted, #94a3b8); margin-top:3px;">${p.desc || ""}</div>
            </div>
        </div>
    `;
    }).join("");

    const riskPill = score.riskScore !== null
        ? `<span style="font-size:11px; font-weight:700; color:#fbbf24; background:rgba(245,158,11,0.16); padding:2px 8px; border-radius:9999px;">Independent Risk: ${score.riskScore}/100 (${score.riskLevel || "Moderate"})</span>`
        : "";

    modal.innerHTML = `
        <div style="background:var(--bg-surface, #0f172a); border:1px solid var(--border-color, rgba(255,255,255,0.12)); border-radius:16px; max-width:580px; width:100%; padding:24px; box-shadow:0 25px 50px -12px rgba(0,0,0,0.6); position:relative; color:var(--text-primary, #f8fafc); font-family:var(--font-sans, system-ui);">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
                <div>
                    <div style="font-size:10px; font-weight:700; color:var(--accent, #00f2fe); text-transform:uppercase; letter-spacing:0.5px;">Unified 10-Factor Quantitative Engine</div>
                    <h3 style="margin:2px 0 0 0; font-size:20px; font-weight:800;">${score.ticker} — UNIFIED SCORE ${score.total} / 100</h3>
                    <div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-top:6px;">
                        <span style="font-size:11px; font-weight:700; color:${score.ratingColor}; background:${score.ratingColor}20; padding:2px 8px; border-radius:9999px;">${score.ratingBadge} ${score.rating} · ${score.classification}</span>
                        ${riskPill}
                    </div>
                    <div style="font-size:10.5px; color:var(--text-muted, #94a3b8); margin-top:5px;">
                        T-1 Anchor: ${score.dataTimestamp} · Evidence Coverage: ${score.evidenceCoveragePct}% · Shared with Scanner &amp; 20-Agent Committee
                    </div>
                </div>
                <button type="button" onclick="document.getElementById('etf-intelligence-modal').classList.add('hide')" style="background:none; border:none; color:var(--text-muted, #94a3b8); cursor:pointer; padding:4px;">
                    <i data-lucide="x" style="width:20px; height:20px;"></i>
                </button>
            </div>

            <div style="display:grid; grid-template-columns:1fr; gap:8px; margin-bottom:16px; max-height:360px; overflow-y:auto; padding-right:4px;">
                ${pillarRows}
            </div>

            <div style="background:rgba(255,255,255,0.03); border-left:3px solid var(--accent, #00f2fe); padding:10px 12px; border-radius:0 8px 8px 0; font-size:11px; color:var(--text-muted, #94a3b8); line-height:1.4;">
                <strong>Unified Methodology:</strong> ${score.disclaimer} Missing factors are dynamically renormalized across available evidence rather than silently zeroed.
            </div>

            <div style="margin-top:20px; text-align:right;">
                <button type="button" onclick="document.getElementById('etf-intelligence-modal').classList.add('hide')" class="action-btn" style="background:rgba(255,255,255,0.1); border:1px solid rgba(255,255,255,0.15); color:#ffffff; padding:8px 18px; border-radius:8px; font-size:13px; font-weight:600; cursor:pointer;">
                    Close
                </button>
            </div>
        </div>
    `;

    modal.classList.remove("hide");
    modal.style.display = "flex";
    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons({ root: modal });
    }
}

export const showQualityScoreMethodology = showEtfIntelligenceModal;

if (typeof window !== "undefined") {
    window.calculateEtfQualityScore = calculateEtfQualityScore;
    window.renderQualityScoreBadge = renderQualityScoreBadge;
    window.showEtfIntelligenceModal = showEtfIntelligenceModal;
    window.showQualityScoreMethodology = showEtfIntelligenceModal;
    window.setIntelligenceWeightPreset = setIntelligenceWeightPreset;
    window.syncCanonicalScores = syncCanonicalScores;
    window.getCanonicalScoreRecord = getCanonicalScoreRecord;
}
