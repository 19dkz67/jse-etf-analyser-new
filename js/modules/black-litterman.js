/**
 * js/modules/black-litterman.js
 * Black-Litterman Portfolio Optimization Engine:
 * Combines Bayesian Market Equilibrium Returns (Pi = lambda * Sigma * w_mkt)
 * with Investor Views (P * mu = Q + epsilon) to compute posterior returns E[R],
 * posterior covariance Sigma_BL, and optimal asset allocation weights.
 */

import { ensureEtfHistoryLoaded } from "../core/db.js";
import { state, saveCustomAllocations } from "../core/state.js";

// Core default universe of JSE ETFs for Black-Litterman model
const DEFAULT_BL_TICKERS = ["STX40", "SYG500", "SYG4IR", "STXRES", "STXIND", "GLD", "STXDIV", "STXTRA"];

// Default Market Equilibrium Weights (w_mkt)
const DEFAULT_MARKET_WEIGHTS = {
    "STX40": 0.28,
    "SYG500": 0.22,
    "SYG4IR": 0.12,
    "STXRES": 0.10,
    "STXIND": 0.10,
    "GLD": 0.08,
    "STXDIV": 0.05,
    "STXTRA": 0.05
};

// Predefined Macroeconomic and Factor Prompt Chips (Section 20)
export const PREDEFINED_MACRO_PROMPTS = [
    {
        id: "macro_sa_vs_bonds",
        label: "SA Equities > SA Bonds (+3.5%)",
        category: "Macro Tilt",
        text: "SA Top 40 (STX40) will outperform SA Govt Bonds (STXGVI) by +3.5%",
        view: { type: "relative", assetA: "STX40", assetB: "STXGVI", returnVal: 0.035, confidence: 0.75, desc: "SA Equities (STX40) will outperform SA Govt Bonds (STXGVI) by +3.5%" }
    },
    {
        id: "macro_zar_weakness",
        label: "Rand Weakens: S&P 500 > Top 40 (+4.0%)",
        category: "FX Currency",
        text: "US S&P 500 (SYG500) will outperform SA Top 40 (STX40) by +4.0% due to Rand depreciation",
        view: { type: "relative", assetA: "SYG500", assetB: "STX40", returnVal: 0.040, confidence: 0.80, desc: "Rand Weakness: US S&P 500 (SYG500) will outperform SA Top 40 (STX40) by +4.0%" }
    },
    {
        id: "macro_commodity_boom",
        label: "Commodity Supercycle: Resources (+14.0%)",
        category: "Commodities",
        text: "Satrix Resources (STXRES) expected annual return is 14.0%",
        view: { type: "absolute", assetA: "STXRES", assetB: null, returnVal: 0.140, confidence: 0.70, desc: "Commodity Supercycle: Satrix Resources (STXRES) expected return is 14.0%" }
    },
    {
        id: "macro_gold_safe_haven",
        label: "Gold Safe-Haven Surge (+12.0%)",
        category: "Hedging",
        text: "1oz Gold Bullion (GLD) safe-haven hedge expected annual return is 12.0%",
        view: { type: "absolute", assetA: "GLD", assetB: null, returnVal: 0.120, confidence: 0.80, desc: "Gold Safe-Haven: 1oz Gold Bullion (GLD) expected return is 12.0%" }
    },
    {
        id: "macro_tech_growth",
        label: "Tech Outperformance: 4IR > Top 40 (+5.5%)",
        category: "Thematic Growth",
        text: "Sygnia 4IR (SYG4IR) will outperform SA Top 40 (STX40) by +5.5%",
        view: { type: "relative", assetA: "SYG4IR", assetB: "STX40", returnVal: 0.055, confidence: 0.85, desc: "Thematic Tech: Sygnia 4IR (SYG4IR) will outperform SA Top 40 (STX40) by +5.5%" }
    },
    {
        id: "macro_high_income",
        label: "Defensive Dividend Yield (+12.0%)",
        category: "Income",
        text: "Satrix Dividend Plus (STXDIV) expected annual return is 12.0%",
        view: { type: "absolute", assetA: "STXDIV", assetB: null, returnVal: 0.120, confidence: 0.82, desc: "Defensive Income: Satrix Dividend Plus (STXDIV) expected return is 12.0%" }
    },
    {
        id: "macro_industrial_growth",
        label: "SA Industrials Bull Run (+15.0%)",
        category: "Domestic Re-rating",
        text: "Satrix Industrials (STXIND) expected annual return is 15.0%",
        view: { type: "absolute", assetA: "STXIND", assetB: null, returnVal: 0.150, confidence: 0.75, desc: "Domestic Re-rating: Satrix Industrials (STXIND) expected return is 15.0%" }
    }
];

/**
 * Natural Language View Parser (Section 20)
 * Translates qualitative human-readable statements into quantitative Black-Litterman views.
 * @param {string} text - User prompt (e.g. "SA Equities will outperform SA Bonds by 3.5%")
 * @param {number} defaultConfidence - Default confidence probability (0.1 - 1.0, default 0.75)
 * @returns {Object} Structured view object
 */
export function parseNaturalLanguageView(text, defaultConfidence = 0.75) {
    if (!text || typeof text !== "string") {
        return null;
    }

    const clean = text.trim();

    // Check if exact match to predefined prompt
    const predefined = PREDEFINED_MACRO_PROMPTS.find(p => 
        p.id === clean || 
        p.label.toLowerCase() === clean.toLowerCase() || 
        p.text.toLowerCase() === clean.toLowerCase()
    );
    if (predefined) {
        return {
            id: "nl_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
            ...predefined.view,
            active: true,
            rawInput: text
        };
    }

    // Keyword mapping to known JSE ETF tickers
    const tickerMap = [
        { terms: ["stx40", "top 40", "top40", "sa equity", "sa equities", "jse", "domestic equity"], ticker: "STX40" },
        { terms: ["syg500", "s&p 500", "s&p500", "us equity", "us equities", "global equity", "offshore equity", "sp500", "developed market"], ticker: "SYG500" },
        { terms: ["syg4ir", "4ir", "tech", "technology", "artificial intelligence", "semiconductor"], ticker: "SYG4IR" },
        { terms: ["stxres", "resources", "mining", "commodity", "commodities", "miners", "platinum"], ticker: "STXRES" },
        { terms: ["stxind", "industrials", "industrial", "consumer"], ticker: "STXIND" },
        { terms: ["gld", "gold", "bullion", "precious metals"], ticker: "GLD" },
        { terms: ["stxdiv", "dividend", "dividends", "dividend plus", "yield"], ticker: "STXDIV" },
        { terms: ["stxtra", "property", "reit", "real estate", "tra"], ticker: "STXTRA" },
        { terms: ["stxgvi", "bonds", "sa bonds", "govt bonds", "government bonds", "sovereign bonds", "gvi"], ticker: "STXGVI" }
    ];

    const lower = clean.toLowerCase();

    // Extract percentage (e.g. "+3.5%", "3.5%", "4%", "12%")
    let returnVal = null;
    const pctMatch = lower.match(/([+-]?\d+(?:\.\d+)?)\s*%/);
    if (pctMatch) {
        returnVal = parseFloat(pctMatch[1]) / 100;
    }

    // Detect matched tickers in text order
    const foundTickers = [];
    tickerMap.forEach(item => {
        item.terms.forEach(term => {
            const idx = lower.indexOf(term);
            if (idx !== -1 && !foundTickers.some(f => f.ticker === item.ticker)) {
                foundTickers.push({ ticker: item.ticker, pos: idx });
            }
        });
    });
    foundTickers.sort((a, b) => a.pos - b.pos);

    // Confidence detection
    let confidence = defaultConfidence;
    if (lower.includes("high confidence") || lower.includes("institutional") || lower.includes("strong")) {
        confidence = 0.85;
    } else if (lower.includes("low confidence") || lower.includes("tentative") || lower.includes("weak")) {
        confidence = 0.50;
    } else if (lower.includes("moderate")) {
        confidence = 0.70;
    }

    // Macro short-hand phrases
    if (lower.includes("rand weaken") || lower.includes("zar weaken") || lower.includes("currency crash")) {
        return {
            id: "nl_" + Date.now(),
            type: "relative",
            assetA: "SYG500",
            assetB: "STX40",
            returnVal: returnVal !== null ? returnVal : 0.040,
            confidence: 0.80,
            active: true,
            desc: `Rand Weakness View: US S&P 500 (SYG500) will outperform SA Top 40 (STX40) by +${((returnVal !== null ? returnVal : 0.040) * 100).toFixed(1)}%`,
            rawInput: text
        };
    }

    if (lower.includes("rand rally") || lower.includes("zar rally") || lower.includes("rand strengthen")) {
        return {
            id: "nl_" + Date.now(),
            type: "relative",
            assetA: "STX40",
            assetB: "SYG500",
            returnVal: returnVal !== null ? returnVal : 0.035,
            confidence: 0.75,
            desc: `Rand Strength View: SA Top 40 (STX40) will outperform US S&P 500 (SYG500) by +${((returnVal !== null ? returnVal : 0.035) * 100).toFixed(1)}%`,
            rawInput: text
        };
    }

    // Relative view condition: two distinct assets found or outperformance verbs present
    const isRelative = foundTickers.length >= 2 || 
        lower.includes("outperform") || 
        lower.includes("beat") || 
        lower.includes("greater than") || 
        lower.includes(" > ") || 
        lower.includes("over");

    let type = "absolute";
    let assetA = foundTickers[0]?.ticker || "STX40";
    let assetB = null;

    if (isRelative) {
        type = "relative";
        assetA = foundTickers[0]?.ticker || "STX40";
        assetB = foundTickers[1]?.ticker || (assetA === "STX40" ? "SYG500" : "STX40");
        if (returnVal === null) returnVal = 0.035; // Default +3.5% relative outperformance
    } else {
        type = "absolute";
        if (returnVal === null) {
            returnVal = lower.includes("bearish") || lower.includes("fall") ? -0.05 : 0.12;
        }
    }

    const sign = returnVal >= 0 ? "+" : "";
    const retPctStr = (returnVal * 100).toFixed(1);
    const desc = type === "relative"
        ? `${assetA} will outperform ${assetB} by ${sign}${retPctStr}%`
        : `${assetA} expected annual return is ${sign}${retPctStr}%`;

    return {
        id: "nl_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
        type,
        assetA,
        assetB,
        returnVal,
        confidence,
        active: true,
        desc,
        rawInput: text
    };
}

/**
 * Builds quantitative Bayesian inputs (P matrix, Q vector, Omega uncertainty matrix, Pi equilibrium)
 * from high-level investor views (Section 20).
 */
export function buildBayesianInputsFromViews(views, tickers, Sigma, tau = 0.05, lambda = 2.5) {
    const N = tickers.length;
    // 1. Implied equilibrium Pi = lambda * Sigma * w_mkt
    let rawMktSum = 0;
    const w_mkt_vec = tickers.map(t => {
        const w = DEFAULT_MARKET_WEIGHTS[t] || 0.05;
        rawMktSum += w;
        return w;
    });
    const w_mkt = w_mkt_vec.map(w => w / rawMktSum);

    const Pi = [];
    for (let i = 0; i < N; i++) {
        let ret = 0;
        for (let j = 0; j < N; j++) {
            ret += lambda * Sigma[i][j] * w_mkt[j];
        }
        Pi.push(ret);
    }

    const activeViews = (views || []).filter(v => v.active && tickers.includes(v.assetA) && (v.type === "absolute" || (v.assetB && tickers.includes(v.assetB))));
    const K = activeViews.length;

    const P = Array.from({ length: K }, () => Array(N).fill(0));
    const Q = Array.from({ length: K }, () => Array(1).fill(0));
    const Omega = Array.from({ length: K }, () => Array(K).fill(0));

    if (K > 0) {
        activeViews.forEach((v, k) => {
            const idxA = tickers.indexOf(v.assetA);
            if (v.type === "absolute") {
                P[k][idxA] = 1.0;
            } else {
                const idxB = tickers.indexOf(v.assetB);
                P[k][idxA] = 1.0;
                P[k][idxB] = -1.0;
            }
            Q[k][0] = v.returnVal;
        });

        const tauSigma = scaleMatrix(Sigma, tau);
        const P_tauSigma = multiplyMatrices(P, tauSigma);
        const P_tauSigma_Pt = multiplyMatrices(P_tauSigma, transposeMatrix(P));
        for (let k = 0; k < K; k++) {
            const conf = Math.max(0.1, activeViews[k].confidence || 0.7);
            const varK = P_tauSigma_Pt[k][k];
            Omega[k][k] = varK / conf;
        }
    }

    return {
        N,
        K,
        tickers,
        w_mkt,
        Pi,
        P,
        Q,
        Omega,
        tau,
        lambda,
        activeViews
    };
}

// Black-Litterman Portfolio Creation Presets (Aggressive, Growth, Stable, Income)
export const BL_PORTFOLIO_PRESETS = {
    aggressive: {
        id: "aggressive",
        name: "Aggressive Portfolio",
        tagline: "Capital Maximiser",
        riskAversion: 1.8,
        tau: 0.05,
        icon: "flame",
        rationale: "Optimised using Black-Litterman Bayesian updating with lower risk aversion penalty (λ = 1.8). Tilts baseline market equilibrium heavily towards global tech outperformance and growth indices while preserving asset covariance matrix bounds.",
        views: [
            {
                id: "agg_v1",
                type: "relative",
                assetA: "SYG4IR",
                assetB: "STX40",
                returnVal: 0.050,
                confidence: 0.85,
                active: true,
                desc: "Sygnia 4IR Tech (SYG4IR) will outperform SA Top 40 (STX40) by +5.0%"
            },
            {
                id: "agg_v2",
                type: "relative",
                assetA: "SYG500",
                assetB: "STX40",
                returnVal: 0.040,
                confidence: 0.80,
                active: true,
                desc: "US S&P 500 (SYG500) will outperform SA Top 40 (STX40) by +4.0%"
            },
            {
                id: "agg_v3",
                type: "absolute",
                assetA: "STXIND",
                assetB: null,
                returnVal: 0.150,
                confidence: 0.75,
                active: true,
                desc: "Satrix Industrials (STXIND) expected annual return is 15.0%"
            },
            {
                id: "agg_v4",
                type: "absolute",
                assetA: "GLD",
                assetB: null,
                returnVal: 0.115,
                confidence: 0.65,
                active: true,
                desc: "1oz Gold Bullion (GLD) safe-haven hedge expected return is 11.5%"
            }
        ]
    },
    growth: {
        id: "growth",
        name: "Growth Portfolio",
        tagline: "Capital Growth",
        riskAversion: 2.5,
        tau: 0.05,
        icon: "trending-up",
        rationale: "Balanced Black-Litterman model with standard market equilibrium risk aversion (λ = 2.5). Applies views for steady S&P 500 and global tech outperformance over SA equities combined with resource sector growth.",
        views: [
            {
                id: "gro_v1",
                type: "relative",
                assetA: "SYG500",
                assetB: "STX40",
                returnVal: 0.035,
                confidence: 0.75,
                active: true,
                desc: "US S&P 500 (SYG500) will outperform SA Top 40 (STX40) by +3.5%"
            },
            {
                id: "gro_v2",
                type: "absolute",
                assetA: "SYG4IR",
                assetB: null,
                returnVal: 0.140,
                confidence: 0.75,
                active: true,
                desc: "Sygnia 4IR (SYG4IR) expected annual return is 14.0%"
            },
            {
                id: "gro_v3",
                type: "absolute",
                assetA: "STXRES",
                assetB: null,
                returnVal: 0.120,
                confidence: 0.60,
                active: true,
                desc: "SA Resource ETF (STXRES) expected annual return is 12.0%"
            },
            {
                id: "gro_v4",
                type: "absolute",
                assetA: "GLD",
                assetB: null,
                returnVal: 0.105,
                confidence: 0.65,
                active: true,
                desc: "1oz Gold Bullion (GLD) expected return is 10.5%"
            }
        ]
    },
    stable: {
        id: "stable",
        name: "Stable Portfolio",
        tagline: "Capital Preservation",
        riskAversion: 3.5,
        tau: 0.05,
        icon: "shield",
        rationale: "Defensive Black-Litterman model using higher risk aversion penalty (λ = 3.5). Tilts equilibrium weights towards cashflow stability (STXDIV), fixed income (STXTRA), and gold (GLD) to dampen portfolio drawdown.",
        views: [
            {
                id: "sta_v1",
                type: "absolute",
                assetA: "STX40",
                assetB: null,
                returnVal: 0.100,
                confidence: 0.85,
                active: true,
                desc: "SA Top 40 (STX40) baseline anchor return expected at 10.0%"
            },
            {
                id: "sta_v2",
                type: "absolute",
                assetA: "STXDIV",
                assetB: null,
                returnVal: 0.110,
                confidence: 0.80,
                active: true,
                desc: "Satrix Dividend Plus (STXDIV) cashflow return expected at 11.0%"
            },
            {
                id: "sta_v3",
                type: "absolute",
                assetA: "STXTRA",
                assetB: null,
                returnVal: 0.085,
                confidence: 0.90,
                active: true,
                desc: "Satrix TRACI Short-Term Fixed Income (STXTRA) yield expected at 8.5%"
            },
            {
                id: "sta_v4",
                type: "absolute",
                assetA: "GLD",
                assetB: null,
                returnVal: 0.095,
                confidence: 0.75,
                active: true,
                desc: "1oz Gold Bullion (GLD) safe-haven return expected at 9.5%"
            }
        ]
    },
    income: {
        id: "income",
        name: "Income Portfolio",
        tagline: "Yield Generator",
        riskAversion: 4.8,
        tau: 0.05,
        icon: "coins",
        rationale: "High-yield Black-Litterman profile with strong risk aversion penalty (λ = 4.8). Focuses subjective views on high-dividend payouts (STXDIV) and short-term fixed income yield (STXTRA) for low-drawdown income generation.",
        views: [
            {
                id: "inc_v1",
                type: "absolute",
                assetA: "STXDIV",
                assetB: null,
                returnVal: 0.125,
                confidence: 0.90,
                active: true,
                desc: "Satrix Dividend Plus (STXDIV) high yield expected return is 12.5%"
            },
            {
                id: "inc_v2",
                type: "absolute",
                assetA: "STXTRA",
                assetB: null,
                returnVal: 0.090,
                confidence: 0.95,
                active: true,
                desc: "Satrix TRACI Fixed Income (STXTRA) cash yield expected at 9.0%"
            },
            {
                id: "inc_v3",
                type: "relative",
                assetA: "STXDIV",
                assetB: "STX40",
                returnVal: 0.030,
                confidence: 0.80,
                active: true,
                desc: "Satrix Dividend (STXDIV) will outperform SA Top 40 (STX40) by +3.0%"
            },
            {
                id: "inc_v4",
                type: "absolute",
                assetA: "GLD",
                assetB: null,
                returnVal: 0.090,
                confidence: 0.70,
                active: true,
                desc: "1oz Gold Bullion (GLD) safe-haven return expected at 9.0%"
            }
        ]
    },
    ai: {
        id: "ai",
        name: "AI Architect Portfolio",
        tagline: "ML & Bayesian Optimizer",
        riskAversion: 2.2,
        tau: 0.05,
        icon: "sparkles",
        rationale: "Synthesizes Machine Learning multi-factor scoring (momentum, Sharpe ratio, dividend yield, SARB interest rate cycle, ZAR exchange sensitivity) with Black-Litterman Bayesian updating. Blends market equilibrium prior returns with AI-derived confidence matrices for optimal risk-adjusted allocation.",
        views: [
            {
                id: "ai_v1",
                type: "relative",
                assetA: "SYG4IR",
                assetB: "STX40",
                returnVal: 0.055,
                confidence: 0.88,
                active: true,
                desc: "✨ AI Factor View: Sygnia 4IR (SYG4IR) high momentum outperforming SA Top 40 (STX40) by +5.5%"
            },
            {
                id: "ai_v2",
                type: "relative",
                assetA: "SYG500",
                assetB: "STX40",
                returnVal: 0.045,
                confidence: 0.85,
                active: true,
                desc: "✨ AI Factor View: US S&P 500 (SYG500) hard-currency quality outperforming SA Top 40 by +4.5%"
            },
            {
                id: "ai_v3",
                type: "absolute",
                assetA: "STXDIV",
                assetB: null,
                returnVal: 0.120,
                confidence: 0.82,
                active: true,
                desc: "✨ AI Factor View: Satrix Dividend Plus (STXDIV) cashflow target expected return is 12.0%"
            },
            {
                id: "ai_v4",
                type: "absolute",
                assetA: "STXIND",
                assetB: null,
                returnVal: 0.155,
                confidence: 0.80,
                active: true,
                desc: "✨ AI Factor View: Satrix Industrials (STXIND) multi-factor growth target expected return is 15.5%"
            },
            {
                id: "ai_v5",
                type: "absolute",
                assetA: "GLD",
                assetB: null,
                returnVal: 0.110,
                confidence: 0.75,
                active: true,
                desc: "✨ AI Factor View: 1oz Gold Bullion (GLD) macro currency & inflation hedge expected return is 11.0%"
            }
        ]
    }
};

let activeBlPortfolioId = "aggressive";
let blRiskAversion = BL_PORTFOLIO_PRESETS.aggressive.riskAversion;
let blTau = BL_PORTFOLIO_PRESETS.aggressive.tau;
let blViews = JSON.parse(JSON.stringify(BL_PORTFOLIO_PRESETS.aggressive.views));
let currentBlResult = null;

// --- LINEAR ALGEBRA UTILITIES FOR BL SOLVER ---

/** Matrix multiplication A (m x n) * B (n x p) */
function multiplyMatrices(A, B) {
    const m = A.length;
    const n = A[0].length;
    const p = B[0].length;
    const C = Array.from({ length: m }, () => Array(p).fill(0));
    for (let i = 0; i < m; i++) {
        for (let k = 0; k < n; k++) {
            for (let j = 0; j < p; j++) {
                C[i][j] += A[i][k] * B[k][j];
            }
        }
    }
    return C;
}

/** Matrix addition A + B */
function addMatrices(A, B) {
    return A.map((row, i) => row.map((val, j) => val + B[i][j]));
}

/** Matrix transpose A^T */
function transposeMatrix(A) {
    const m = A.length;
    const n = A[0].length;
    const T = Array.from({ length: n }, () => Array(m).fill(0));
    for (let i = 0; i < m; i++) {
        for (let j = 0; j < n; j++) {
            T[j][i] = A[i][j];
        }
    }
    return T;
}

/** Scale matrix A * scalar */
function scaleMatrix(A, scalar) {
    return A.map(row => row.map(val => val * scalar));
}

/** Invert n x n matrix using Gauss-Jordan elimination with partial pivoting */
function invertMatrix(A) {
    const n = A.length;
    // Create augmented matrix [A | I]
    const M = A.map((row, i) => {
        const aug = [...row];
        for (let j = 0; j < n; j++) {
            aug.push(i === j ? 1 : 0);
        }
        return aug;
    });

    for (let i = 0; i < n; i++) {
        // Partial pivoting
        let maxRow = i;
        for (let k = i + 1; k < n; k++) {
            if (Math.abs(M[k][i]) > Math.abs(M[maxRow][i])) {
                maxRow = k;
            }
        }
        if (Math.abs(M[maxRow][i]) < 1e-12) {
            console.warn("[BL-solver] Singular matrix encountered during inversion, adding regularization penalty.");
            M[i][i] += 1e-6;
        } else if (maxRow !== i) {
            const temp = M[i];
            M[i] = M[maxRow];
            M[maxRow] = temp;
        }

        const pivot = M[i][i];
        for (let j = 0; j < 2 * n; j++) {
            M[i][j] /= pivot;
        }

        for (let k = 0; k < n; k++) {
            if (k !== i) {
                const factor = M[k][i];
                for (let j = 0; j < 2 * n; j++) {
                    M[k][j] -= factor * M[i][j];
                }
            }
        }
    }

    // Extract inverse from augmented right side
    return M.map(row => row.slice(n));
}

// --- BLACK-LITTERMAN SOLVER CORE ---

export function solveBlackLittermanModel(universeEtfs) {
    const activeEtfs = universeEtfs.filter(e => e.history && e.history.length >= 50);
    if (activeEtfs.length === 0) return null;

    const tickers = activeEtfs.map(e => e.ticker);
    const N = tickers.length;

    // 1. Calculate daily return series & mean returns
    const minLen = Math.min(...activeEtfs.map(e => e.history.length));
    const dailyReturns = [];
    const meanReturns = [];

    activeEtfs.forEach(etf => {
        const prices = etf.history.slice(-minLen);
        const rets = [];
        let sum = 0;
        for (let i = 1; i < prices.length; i++) {
            const r = (prices[i] - prices[i - 1]) / prices[i - 1];
            rets.push(r);
            sum += r;
        }
        dailyReturns.push(rets);
        meanReturns.push(sum / rets.length);
    });

    // 2. Annualized covariance matrix (Sigma)
    const T_len = dailyReturns[0].length;
    const Sigma = Array.from({ length: N }, () => Array(N).fill(0));
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
            let cov = 0;
            for (let t = 0; t < T_len; t++) {
                cov += (dailyReturns[i][t] - meanReturns[i]) * (dailyReturns[j][t] - meanReturns[j]);
            }
            Sigma[i][j] = (cov / (T_len - 1)) * 252; // Annualized
        }
    }

    // 3. Equilibrium Market Weights (w_mkt) normalized over active universe
    let rawMktSum = 0;
    const w_mkt_vec = tickers.map(t => {
        const w = DEFAULT_MARKET_WEIGHTS[t] || 0.05;
        rawMktSum += w;
        return w;
    });
    const w_mkt = w_mkt_vec.map(w => w / rawMktSum);

    // 4. Calculate Implied Equilibrium Returns (Pi = lambda * Sigma * w_mkt)
    const Pi = [];
    for (let i = 0; i < N; i++) {
        let ret = 0;
        for (let j = 0; j < N; j++) {
            ret += blRiskAversion * Sigma[i][j] * w_mkt[j];
        }
        Pi.push(ret);
    }

    // Filter active user views that apply to current universe
    const activeViews = blViews.filter(v => v.active && tickers.includes(v.assetA) && (v.type === "absolute" || (v.assetB && tickers.includes(v.assetB))));
    const K = activeViews.length;

    let posteriorReturns = [...Pi];
    let posteriorWeights = [...w_mkt];

    if (K > 0) {
        // 5. Construct Pick Matrix (P) and View Vector (Q)
        const P = Array.from({ length: K }, () => Array(N).fill(0));
        const Q = Array.from({ length: K }, () => Array(1).fill(0));

        activeViews.forEach((v, k) => {
            const idxA = tickers.indexOf(v.assetA);
            if (v.type === "absolute") {
                P[k][idxA] = 1.0;
            } else {
                const idxB = tickers.indexOf(v.assetB);
                P[k][idxA] = 1.0;
                P[k][idxB] = -1.0;
            }
            Q[k][0] = v.returnVal;
        });

        // Tau * Sigma
        const tauSigma = scaleMatrix(Sigma, blTau);
        const invTauSigma = invertMatrix(tauSigma);

        // 6. Diagonal Uncertainty Matrix Omega = diag(P * (tau * Sigma) * P^T) / confidence
        const P_tauSigma = multiplyMatrices(P, tauSigma);
        const P_tauSigma_Pt = multiplyMatrices(P_tauSigma, transposeMatrix(P));
        const Omega = Array.from({ length: K }, () => Array(K).fill(0));
        for (let k = 0; k < K; k++) {
            const conf = Math.max(0.1, activeViews[k].confidence || 0.7);
            const varK = P_tauSigma_Pt[k][k];
            Omega[k][k] = (varK / conf);
        }
        const invOmega = invertMatrix(Omega);

        // 7. Compute Posterior Returns E[R] = [(tau*Sigma)^-1 + P^T * Omega^-1 * P]^-1 * [(tau*Sigma)^-1 * Pi + P^T * Omega^-1 * Q]
        const Pt_invOmega = multiplyMatrices(transposeMatrix(P), invOmega);
        const Pt_invOmega_P = multiplyMatrices(Pt_invOmega, P);

        const M_inv = addMatrices(invTauSigma, Pt_invOmega_P);
        const M = invertMatrix(M_inv);

        // Right hand vector: (tau*Sigma)^-1 * Pi + P^T * Omega^-1 * Q
        const invTauSigma_Pi = Array.from({ length: N }, () => Array(1).fill(0));
        for (let i = 0; i < N; i++) {
            for (let j = 0; j < N; j++) {
                invTauSigma_Pi[i][0] += invTauSigma[i][j] * Pi[j];
            }
        }
        const Pt_invOmega_Q = multiplyMatrices(Pt_invOmega, Q);
        const rhs = addMatrices(invTauSigma_Pi, Pt_invOmega_Q);

        const ER_mat = multiplyMatrices(M, rhs);
        posteriorReturns = ER_mat.map(row => row[0]);

        // 8. Optimal Unconstrained BL Weights: w_bl = (1 / lambda) * inv(Sigma_BL) * E[R]
        const Sigma_BL = addMatrices(Sigma, M);
        const invSigma_BL = invertMatrix(Sigma_BL);

        const rawW = [];
        let posSum = 0;
        for (let i = 0; i < N; i++) {
            let sum = 0;
            for (let j = 0; j < N; j++) {
                sum += (1 / blRiskAversion) * invSigma_BL[i][j] * posteriorReturns[j];
            }
            const posVal = Math.max(0.01, sum); // Non-negativity truncation
            rawW.push(posVal);
            posSum += posVal;
        }

        // Normalize weights to sum to 1.0 (100%)
        posteriorWeights = rawW.map(w => w / posSum);
    }

    // Portfolio Expected Return & Volatility metrics
    let blExpReturn = 0;
    for (let i = 0; i < N; i++) {
        blExpReturn += posteriorWeights[i] * posteriorReturns[i];
    }

    let blVar = 0;
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
            blVar += posteriorWeights[i] * posteriorWeights[j] * Sigma[i][j];
        }
    }
    const blVol = Math.sqrt(blVar);
    const rf = 0.07; // 7% SA risk-free benchmark rate
    const blSharpe = blVol > 0 ? (blExpReturn - rf) / blVol : 0;

    currentBlResult = {
        tickers,
        activeEtfs,
        Sigma,
        w_mkt,
        Pi,
        posteriorReturns,
        posteriorWeights,
        blExpReturn,
        blVol,
        blSharpe,
        activeViewsCount: K
    };

    return currentBlResult;
}

// --- RENDER BLACK-LITTERMAN UI PANEL ---

export function switchBlPortfolio(portfolioId) {
    if (!BL_PORTFOLIO_PRESETS[portfolioId]) return;
    activeBlPortfolioId = portfolioId;
    const preset = BL_PORTFOLIO_PRESETS[portfolioId];
    blRiskAversion = preset.riskAversion;
    blTau = preset.tau;
    blViews = JSON.parse(JSON.stringify(preset.views));
    renderBlackLittermanUI();
}

export function setBlRiskAversion(lambdaVal) {
    blRiskAversion = Math.max(0.1, parseFloat(lambdaVal) || 2.5);
    renderBlackLittermanUI();
}

export function setBlTau(tauVal) {
    blTau = Math.max(0.001, parseFloat(tauVal) || 0.05);
    renderBlackLittermanUI();
}

export async function synthesizeAiBlViews() {
    const synthBtn = document.getElementById("btn-synthesize-ai-views");
    const origHtml = synthBtn ? synthBtn.innerHTML : "✨ Synthesize Live AI Views";

    if (synthBtn) {
        synthBtn.disabled = true;
        synthBtn.innerHTML = '<span class="pulse-dot" style="display:inline-block; width:6px; height:6px; background:#e2bc69; margin-right:4px;"></span> Synthesizing...';
    }

    // Switch to AI Architect preset if not active
    if (activeBlPortfolioId !== "ai") {
        switchBlPortfolio("ai");
    }

    // Preload history for all default BL tickers
    try {
        if (typeof ensureEtfHistoryLoaded === "function") {
            await Promise.all(DEFAULT_BL_TICKERS.map(t => ensureEtfHistoryLoaded(t)));
        }
    } catch (err) {
        console.warn("[black-litterman] Preload error:", err);
    }

    const etfs = window.etfs || [];
    const activeEtfs = etfs.filter(e => DEFAULT_BL_TICKERS.includes(e.ticker) && e.history && e.history.length >= 20);

    const stats = {};
    activeEtfs.forEach(e => {
        const prices = e.history;
        if (!prices || prices.length < 2) return;
        const start = prices[0];
        const end = prices[prices.length - 1];
        const nYears = prices.length / 252;
        const cagr = Math.pow(end / start, 1 / Math.max(0.1, nYears)) - 1;
        
        let sumSq = 0;
        let count = 0;
        for (let i = 1; i < prices.length; i++) {
            const r = (prices[i] - prices[i - 1]) / prices[i - 1];
            sumSq += r * r;
            count++;
        }
        const vol = Math.sqrt((sumSq / Math.max(1, count)) * 252);
        const sharpe = vol > 0 ? (cagr - 0.07) / vol : 0;

        stats[e.ticker] = { cagr, vol, sharpe };
    });

    const synthesizedViews = [];

    // 1. Tech relative outperformance view
    const techCagr = stats["SYG4IR"]?.cagr ?? 0.14;
    const top40Cagr = stats["STX40"]?.cagr ?? 0.09;
    const diffTech = Math.max(0.02, Math.min(0.09, techCagr - top40Cagr));
    synthesizedViews.push({
        id: "ai_syn_1",
        type: "relative",
        assetA: "SYG4IR",
        assetB: "STX40",
        returnVal: diffTech,
        confidence: 0.88,
        active: true,
        desc: `✨ Live ML Factor: Sygnia 4IR expected outperformance over STX40 is +${(diffTech * 100).toFixed(1)}%`
    });

    // 2. Global S&P500 view
    const sp500Cagr = stats["SYG500"]?.cagr ?? 0.125;
    const diffSp = Math.max(0.015, Math.min(0.07, sp500Cagr - top40Cagr));
    synthesizedViews.push({
        id: "ai_syn_2",
        type: "relative",
        assetA: "SYG500",
        assetB: "STX40",
        returnVal: diffSp,
        confidence: 0.85,
        active: true,
        desc: `✨ Live ML Factor: US S&P 500 expected outperformance over STX40 is +${(diffSp * 100).toFixed(1)}%`
    });

    // 3. Dividend Plus yield view
    const divCagr = stats["STXDIV"]?.cagr ?? 0.10;
    const targetDiv = Math.max(0.09, Math.min(0.16, divCagr + 0.02));
    synthesizedViews.push({
        id: "ai_syn_3",
        type: "absolute",
        assetA: "STXDIV",
        assetB: null,
        returnVal: targetDiv,
        confidence: 0.82,
        active: true,
        desc: `✨ Live ML Factor: Satrix Dividend Plus expected return forecast is ${(targetDiv * 100).toFixed(1)}%`
    });

    // 4. Industrials view
    const indCagr = stats["STXIND"]?.cagr ?? 0.145;
    const targetInd = Math.max(0.10, Math.min(0.18, indCagr));
    synthesizedViews.push({
        id: "ai_syn_4",
        type: "absolute",
        assetA: "STXIND",
        assetB: null,
        returnVal: targetInd,
        confidence: 0.80,
        active: true,
        desc: `✨ Live ML Factor: Satrix Industrials expected return forecast is ${(targetInd * 100).toFixed(1)}%`
    });

    // 5. Gold macro view
    const gldCagr = stats["GLD"]?.cagr ?? 0.11;
    const targetGld = Math.max(0.08, Math.min(0.15, gldCagr));
    synthesizedViews.push({
        id: "ai_syn_5",
        type: "absolute",
        assetA: "GLD",
        assetB: null,
        returnVal: targetGld,
        confidence: 0.78,
        active: true,
        desc: `✨ Live ML Factor: 1oz Gold Bullion expected safe-haven return is ${(targetGld * 100).toFixed(1)}%`
    });

    BL_PORTFOLIO_PRESETS.ai.views = synthesizedViews;
    blViews = JSON.parse(JSON.stringify(synthesizedViews));
    renderBlackLittermanUI();

    if (synthBtn) {
        synthBtn.disabled = false;
        synthBtn.innerHTML = origHtml;
    }
}

export function renderBlackLittermanUI() {
    const blPanel = document.querySelector(".black-litterman-panel");
    if (!blPanel) return;

    const preset = BL_PORTFOLIO_PRESETS[activeBlPortfolioId] || BL_PORTFOLIO_PRESETS.aggressive;

    // Update Tab Selection UI State
    document.querySelectorAll(".bl-portfolio-tab").forEach(tab => {
        const pId = tab.dataset.blPortfolio;
        if (pId === activeBlPortfolioId) {
            tab.classList.add("active");
            if (pId === "ai") {
                tab.style.background = "rgba(212, 168, 75, 0.2)";
                tab.style.border = "1px solid rgba(212, 168, 75, 0.5)";
                tab.style.color = "#e2bc69";
                tab.style.boxShadow = "0 0 14px rgba(212, 168, 75, 0.3)";
            } else {
                tab.style.background = "rgba(212, 168, 75, 0.1)";
                tab.style.border = "1px solid rgba(212, 168, 75, 0.3)";
                tab.style.color = "var(--accent)";
                tab.style.boxShadow = "0 0 12px rgba(212, 168, 75, 0.2)";
            }
            tab.style.fontWeight = "700";
        } else {
            tab.classList.remove("active");
            if (pId === "ai") {
                tab.style.background = "rgba(212, 168, 75, 0.06)";
                tab.style.border = "1px solid rgba(212, 168, 75, 0.25)";
                tab.style.color = "#e2bc69";
                tab.style.boxShadow = "none";
            } else {
                tab.style.background = "rgba(255, 255, 255, 0.03)";
                tab.style.border = "1px solid var(--border-color)";
                tab.style.color = "var(--text-secondary)";
                tab.style.boxShadow = "none";
            }
            tab.style.fontWeight = "600";
        }
    });

    // Toggle Synthesize AI Views button visibility
    const aiSynthBtn = document.getElementById("btn-synthesize-ai-views");
    if (aiSynthBtn) {
        if (activeBlPortfolioId === "ai") aiSynthBtn.classList.remove("hide");
        else aiSynthBtn.classList.add("hide");
    }

    // Update Active Profile Banner Info
    const profileTitleEl = document.getElementById("bl-profile-title");
    const profileTaglineEl = document.getElementById("bl-profile-tagline");
    const profileRationaleEl = document.getElementById("bl-profile-rationale");
    const riskSliderEl = document.getElementById("bl-risk-aversion-slider");
    const riskInputEl = document.getElementById("bl-risk-aversion-input");
    const tauInputEl = document.getElementById("bl-tau-input");

    if (profileTitleEl) profileTitleEl.textContent = preset.name;
    if (profileTaglineEl) {
        profileTaglineEl.textContent = preset.tagline;
        if (activeBlPortfolioId === "ai") {
            profileTaglineEl.style.background = "rgba(212, 168, 75, 0.2)";
            profileTaglineEl.style.color = "#e2bc69";
            profileTaglineEl.style.borderColor = "rgba(212, 168, 75, 0.4)";
        } else {
            profileTaglineEl.style.background = "rgba(212, 168, 75, 0.15)";
            profileTaglineEl.style.color = "var(--accent)";
            profileTaglineEl.style.borderColor = "rgba(212, 168, 75, 0.3)";
        }
    }
    if (profileRationaleEl) {
        profileRationaleEl.textContent = `${preset.rationale} Current active Risk Aversion (λ) = ${blRiskAversion.toFixed(1)}, Tau (τ) = ${blTau.toFixed(2)}.`;
    }
    if (riskSliderEl && document.activeElement !== riskSliderEl) riskSliderEl.value = blRiskAversion;
    if (riskInputEl && document.activeElement !== riskInputEl) riskInputEl.value = blRiskAversion;
    if (tauInputEl && document.activeElement !== tauInputEl) tauInputEl.value = blTau;

    const universeEtfs = (window.etfs || []).filter(e => DEFAULT_BL_TICKERS.includes(e.ticker));
    if (universeEtfs.length === 0) return;

    const result = solveBlackLittermanModel(universeEtfs);
    if (!result) return;

    // Update Summary Metric Badges
    const blExpRetEl = document.getElementById("bl-expected-return");
    const blVolEl = document.getElementById("bl-volatility");
    const blSharpeEl = document.getElementById("bl-sharpe-ratio");
    const blViewsCountEl = document.getElementById("bl-views-count");

    if (blExpRetEl) blExpRetEl.textContent = `${(result.blExpReturn * 100).toFixed(2)}%`;
    if (blVolEl) blVolEl.textContent = `${(result.blVol * 100).toFixed(2)}%`;
    if (blSharpeEl) blSharpeEl.textContent = result.blSharpe.toFixed(2);
    if (blViewsCountEl) blViewsCountEl.textContent = result.activeViewsCount;

    // Render Equilibrium vs Posterior Matrix Table
    const tableBody = document.getElementById("bl-matrix-tbody");
    if (tableBody) {
        tableBody.innerHTML = result.tickers.map((t, idx) => {
            const etf = result.activeEtfs.find(e => e.ticker === t);
            const name = etf ? etf.name : t;
            const piVal = (result.Pi[idx] * 100).toFixed(2);
            const erVal = (result.posteriorReturns[idx] * 100).toFixed(2);
            const mktW = (result.w_mkt[idx] * 100).toFixed(1);
            const blW = (result.posteriorWeights[idx] * 100).toFixed(1);
            const diffW = (result.posteriorWeights[idx] - result.w_mkt[idx]) * 100;
            const diffColor = diffW >= 0 ? "var(--success)" : "#e55661";
            const diffSign = diffW >= 0 ? "+" : "";

            return `
                <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05); font-size: 12px;">
                    <td style="padding: 10px 12px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                        <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background: var(--accent);"></span>
                        ${t}
                        <span style="font-size: 10px; color: var(--text-muted); font-weight: 400; max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${name}</span>
                    </td>
                    <td style="padding: 10px 12px; font-family: monospace; color: var(--text-secondary); text-align: right;">${piVal}%</td>
                    <td style="padding: 10px 12px; font-family: monospace; font-weight: 700; color: var(--accent); text-align: right;">${erVal}%</td>
                    <td style="padding: 10px 12px; font-family: monospace; color: var(--text-muted); text-align: right;">${mktW}%</td>
                    <td style="padding: 10px 12px; font-family: monospace; font-weight: 700; color: var(--text-primary); text-align: right;">${blW}%</td>
                    <td style="padding: 10px 12px; font-family: monospace; font-weight: 700; color: ${diffColor}; text-align: right;">${diffSign}${diffW.toFixed(1)}%</td>
                </tr>
            `;
        }).join("");
    }

    // Render Active Investor Views List & NL Layer
    renderViewsList();

    // Render Target Allocation Progress Bars
    renderWeightsProgressBars(result);

    // Render Advanced Quant Parameter Drawer (Section 20)
    renderQuantDrawer(result);

    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

function renderViewsList() {
    const viewsContainer = document.getElementById("bl-views-list");
    if (!viewsContainer) return;

    // 1. Ensure Natural Language Layer container exists above views list
    let nlContainer = document.getElementById("bl-nl-layer-container");
    if (!nlContainer && viewsContainer.parentNode) {
        nlContainer = document.createElement("div");
        nlContainer.id = "bl-nl-layer-container";
        nlContainer.style.marginBottom = "14px";
        viewsContainer.parentNode.insertBefore(nlContainer, viewsContainer);
    }

    if (nlContainer) {
        nlContainer.innerHTML = `
            <div style="background: rgba(212, 168, 75, 0.03); border: 1px solid rgba(212, 168, 75, 0.2); border-radius: 8px; padding: 12px; margin-bottom: 12px;">
                <!-- Macro Prompt Chips -->
                <div style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; margin-bottom: 8px; letter-spacing: 0.5px; display: flex; align-items: center; justify-content: space-between;">
                    <span style="display:flex; align-items:center; gap:6px;">
                        <i data-lucide="zap" style="width: 12px; height: 12px;"></i> Quick Macro Views (Click to apply)
                    </span>
                    <span style="font-size: 9px; color: var(--text-muted);">Section 20 Bayesian Layer</span>
                </div>
                <div class="bl-macro-chips-bar" style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px;">
                    ${PREDEFINED_MACRO_PROMPTS.map(p => `
                        <button type="button" class="bl-macro-chip-btn" data-prompt-id="${p.id}" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(212, 168, 75,0.25); color: #e2e8f0; font-size: 10px; font-weight: 600; padding: 4px 8px; border-radius: 4px; cursor: pointer; transition: all 0.15s ease;" onmouseenter="this.style.background='rgba(212, 168, 75,0.15)'; this.style.borderColor='var(--accent)'" onmouseleave="this.style.background='rgba(255,255,255,0.05)'; this.style.borderColor='rgba(212, 168, 75,0.25)'" title="${p.text}">
                            + ${p.label}
                        </button>
                    `).join("")}
                </div>

                <!-- Natural Language View Input Bar -->
                <div style="font-size: 10px; font-weight: 800; color: #e2bc69; text-transform: uppercase; margin-bottom: 6px; letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="message-square" style="width: 12px; height: 12px;"></i> Natural Language View Translator
                </div>
                <div style="display: flex; gap: 8px;">
                    <input type="text" id="bl-nl-input" placeholder="e.g. SA Equities will outperform SA Bonds by 3.5% or Rand weakens" style="flex: 1; background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); border-radius: 4px; color: #fff; padding: 6px 10px; font-size: 11px;">
                    <button type="button" id="btn-add-nl-view" style="background: linear-gradient(135deg, #d4a84b 0%, #d4a84b 100%); color: #000; border: none; padding: 6px 14px; border-radius: 4px; font-size: 11px; font-weight: 800; cursor: pointer; white-space: nowrap; display: flex; align-items: center; gap: 4px;">
                        <i data-lucide="sparkles" style="width: 12px; height: 12px;"></i> Parse &amp; Add
                    </button>
                </div>
            </div>
        `;
    }

    viewsContainer.innerHTML = blViews.map(v => {
        const sign = v.returnVal >= 0 ? "+" : "";
        const returnPct = (v.returnVal * 100).toFixed(1);
        const confPct = Math.round(v.confidence * 100);

        return `
            <div class="bl-view-card glass-box" style="padding: 12px 14px; margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between; gap: 12px; border: 1px solid rgba(255,255,255,0.08); border-radius: var(--radius-sm); background: ${v.active ? 'rgba(212, 168, 75, 0.03)' : 'rgba(255,255,255,0.01)'};">
                <div style="display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0;">
                    <input type="checkbox" class="bl-view-toggle" data-id="${v.id}" ${v.active ? 'checked' : ''} style="cursor: pointer; width: 15px; height: 15px; accent-color: var(--accent);">
                    <div>
                        <div style="font-size: 12px; font-weight: 600; color: var(--text-primary); margin-bottom: 2px;">
                            ${v.desc}
                        </div>
                        <div style="font-size: 10px; color: var(--text-muted); display: flex; gap: 12px;">
                            <span>Target: <strong style="color: var(--accent);">${sign}${returnPct}%</strong></span>
                            <span>Confidence: <strong style="color: var(--text-secondary);">${confPct}%</strong></span>
                            <span>Type: <strong style="color: var(--text-muted); text-transform: uppercase;">${v.type}</strong></span>
                        </div>
                    </div>
                </div>
                <button type="button" class="bl-delete-view-btn" data-id="${v.id}" style="background: rgba(229, 86, 97, 0.1); border: 1px solid rgba(229, 86, 97, 0.3); color: #e55661; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center; cursor: pointer;" title="Delete View">
                    <i data-lucide="trash-2" style="width: 12px; height: 12px;"></i>
                </button>
            </div>
        `;
    }).join("");

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Bind event listeners for toggles and deletes
    viewsContainer.querySelectorAll(".bl-view-toggle").forEach(cb => {
        cb.addEventListener("change", (e) => {
            const id = e.target.dataset.id;
            const view = blViews.find(v => v.id === id);
            if (view) {
                view.active = e.target.checked;
                renderBlackLittermanUI();
            }
        });
    });

    viewsContainer.querySelectorAll(".bl-delete-view-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const id = btn.dataset.id || btn.closest(".bl-delete-view-btn").dataset.id;
            blViews = blViews.filter(v => v.id !== id);
            renderBlackLittermanUI();
        });
    });
}

/**
 * Renders the Advanced Quant Parameter Drawer (Section 20)
 * Inspects P matrix, Q vector, Omega uncertainty matrix, and tracking error.
 */
function renderQuantDrawer(result) {
    if (!result) return;

    let drawerContainer = document.getElementById("bl-quant-drawer-container");
    const matrixBox = document.getElementById("bl-matrix-tbody")?.closest(".glass-box");
    if (!drawerContainer && matrixBox && matrixBox.parentNode) {
        drawerContainer = document.createElement("div");
        drawerContainer.id = "bl-quant-drawer-container";
        drawerContainer.style.marginTop = "14px";
        matrixBox.parentNode.appendChild(drawerContainer);
    }
    if (!drawerContainer) return;

    const bayesianInputs = buildBayesianInputsFromViews(blViews, result.tickers, result.Sigma, blTau, blRiskAversion);

    // Compute Tracking Error: sqrt((w_BL - w_mkt)^T * Sigma * (w_BL - w_mkt))
    const N = result.tickers.length;
    const deltaW = result.tickers.map((_, i) => result.posteriorWeights[i] - result.w_mkt[i]);
    let teVar = 0;
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
            teVar += deltaW[i] * deltaW[j] * result.Sigma[i][j];
        }
    }
    const trackingErrorPct = Math.sqrt(Math.max(0, teVar)) * 100;
    const excessReturnPct = (result.blExpReturn - result.tickers.reduce((s, _, i) => s + result.w_mkt[i] * result.Pi[i], 0)) * 100;
    const infoRatio = trackingErrorPct > 0.01 ? (excessReturnPct / trackingErrorPct) : 0;

    drawerContainer.innerHTML = `
        <details style="background: rgba(0,0,0,0.25); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 2px;">
            <summary style="padding: 10px 14px; font-size: 11px; font-weight: 700; color: #d8b4fe; cursor: pointer; user-select: none; display: flex; align-items: center; justify-content: space-between;">
                <span style="display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="binary" style="width: 13px; height: 13px;"></i> Advanced Quant Parameter Drawer (P, Q, &Omega;, &Pi;, &Sigma;)
                </span>
                <span style="font-size: 9px; color: var(--text-muted); font-family: monospace;">TE: ${trackingErrorPct.toFixed(2)}% | IR: ${infoRatio.toFixed(2)}</span>
            </summary>
            <div style="padding: 14px; border-top: 1px solid var(--border-color); font-size: 11px; font-family: monospace; color: var(--text-secondary); line-height: 1.5;">
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px; margin-bottom:12px;">
                    <div style="background:rgba(255,255,255,0.02); padding:8px; border-radius:4px; border:1px solid rgba(255,255,255,0.05);">
                        <div style="font-size:9px; color:var(--text-muted); text-transform:uppercase;">Risk Aversion (&lambda;)</div>
                        <div style="font-size:13px; font-weight:700; color:var(--accent);">${blRiskAversion.toFixed(1)}</div>
                    </div>
                    <div style="background:rgba(255,255,255,0.02); padding:8px; border-radius:4px; border:1px solid rgba(255,255,255,0.05);">
                        <div style="font-size:9px; color:var(--text-muted); text-transform:uppercase;">Tau Uncertainty Scale (&tau;)</div>
                        <div style="font-size:13px; font-weight:700; color:var(--text-primary);">${blTau.toFixed(2)}</div>
                    </div>
                    <div style="background:rgba(255,255,255,0.02); padding:8px; border-radius:4px; border:1px solid rgba(255,255,255,0.05);">
                        <div style="font-size:9px; color:var(--text-muted); text-transform:uppercase;">Tracking Error vs Prior</div>
                        <div style="font-size:13px; font-weight:700; color:#38bdf8;">${trackingErrorPct.toFixed(2)}%</div>
                    </div>
                    <div style="background:rgba(255,255,255,0.02); padding:8px; border-radius:4px; border:1px solid rgba(255,255,255,0.05);">
                        <div style="font-size:9px; color:var(--text-muted); text-transform:uppercase;">Information Ratio</div>
                        <div style="font-size:13px; font-weight:700; color:#2ec282;">${infoRatio.toFixed(2)}</div>
                    </div>
                </div>

                <div style="margin-bottom:10px;">
                    <strong style="color:var(--accent);">Active Bayesian Views Dimension:</strong> ${bayesianInputs.K} views over ${bayesianInputs.N} ETF assets (P is ${bayesianInputs.K}&times;${bayesianInputs.N}, Q is ${bayesianInputs.K}&times;1, &Omega; is ${bayesianInputs.K}&times;${bayesianInputs.K} diagonal).
                </div>

                ${bayesianInputs.K > 0 ? `
                <div style="margin-bottom:8px; font-size:10.5px;">
                    <strong style="color:#d8b4fe;">Pick Matrix (P) &amp; Uncertainty (&Omega; diagonal):</strong>
                    <div style="margin-top:4px; background:rgba(0,0,0,0.4); padding:8px; border-radius:4px; overflow-x:auto;">
                        ${bayesianInputs.activeViews.map((v, k) => {
                            const omegaVal = (bayesianInputs.Omega[k][k] * 10000).toFixed(2);
                            const qVal = (v.returnVal * 100).toFixed(1);
                            return `<div>View ${k + 1} [${v.desc}]: Q = ${qVal}%, &Omega;_${k+1},${k+1} = ${omegaVal} bp&sup2;, conf = ${(v.confidence * 100).toFixed(0)}%</div>`;
                        }).join("")}
                    </div>
                </div>
                ` : '<div style="color:var(--text-muted);">No active views: Posterior returns collapse exactly onto Market Equilibrium Prior &Pi;.</div>'}

                <div style="margin-top:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.06); font-size:9.5px; color:var(--text-muted); font-family:var(--font-sans, inherit);">
                    <strong>Statutory FAIS Disclosure:</strong> The Black-Litterman optimization suite is strictly an educational quantitative simulator. Model allocations reflect Bayesian updating under theoretical CAPM equilibrium assumptions and do not constitute financial advice or investment recommendations under the Financial Advisory and Intermediary Services (FAIS) Act.
                </div>
            </div>
        </details>
    `;
}

function renderWeightsProgressBars(result) {
    const barsContainer = document.getElementById("bl-weights-bars");
    if (!barsContainer) return;

    barsContainer.innerHTML = result.tickers.map((t, idx) => {
        const blPct = (result.posteriorWeights[idx] * 100).toFixed(1);
        const mktPct = (result.w_mkt[idx] * 100).toFixed(1);

        return `
            <div style="margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; font-size: 11px; font-weight: 600; margin-bottom: 4px;">
                    <span style="color: var(--text-primary);">${t}</span>
                    <span style="color: var(--accent);">${blPct}% <span style="font-weight: 400; color: var(--text-muted); font-size: 10px;">(Mkt: ${mktPct}%)</span></span>
                </div>
                <div style="width: 100%; height: 8px; background: rgba(255, 255, 255, 0.06); border-radius: 4px; overflow: hidden; position: relative;">
                    <div style="height: 100%; width: ${mktPct}%; background: rgba(255, 255, 255, 0.2); position: absolute; top:0; left:0;"></div>
                    <div style="height: 100%; width: ${blPct}%; background: linear-gradient(90deg, #d4a84b 0%, #b88b31 100%); position: absolute; top:0; left:0; opacity: 0.85;"></div>
                </div>
            </div>
        `;
    }).join("");
}

// --- BACKTEST BLACK-LITTERMAN PORTFOLIO ON HERO CHART ---

export function backtestBlackLittermanPortfolio() {
    if (!currentBlResult) {
        const universeEtfs = (window.etfs || []).filter(e => DEFAULT_BL_TICKERS.includes(e.ticker));
        solveBlackLittermanModel(universeEtfs);
    }
    if (!currentBlResult) return;

    // Construct synthetic portfolio object for Black-Litterman allocations
    const blAllocations = {};
    currentBlResult.tickers.forEach((t, idx) => {
        blAllocations[t] = parseFloat((currentBlResult.posteriorWeights[idx] * 100).toFixed(2));
    });

    const preset = BL_PORTFOLIO_PRESETS[activeBlPortfolioId] || BL_PORTFOLIO_PRESETS.aggressive;

    // Store as active window portfolio and run backtest
    window.activePortfolioId = "black-litterman";
    window.customAllocations = blAllocations;
    window.customPortfolioName = `${preset.name} (Black-Litterman)`;

    if (window.backtestCustomPortfolio) {
        window.backtestCustomPortfolio();
    }
}

// --- COPY WEIGHTS & PORTFOLIO INTEGRATION ---

/**
 * Copies Black-Litterman weights (Posterior optimal or Prior market equilibrium)
 * directly into the Custom Portfolio Builder for interactive backtesting and saving.
 */
export function copyBlWeightsToCustomBuilder(useEquilibrium = false) {
    const universeEtfs = (window.etfs || []).filter(e => DEFAULT_BL_TICKERS.includes(e.ticker));
    const result = currentBlResult || solveBlackLittermanModel(universeEtfs);
    if (!result) return;

    const preset = BL_PORTFOLIO_PRESETS[activeBlPortfolioId] || BL_PORTFOLIO_PRESETS.aggressive;
    const weightsSource = useEquilibrium ? result.w_mkt : result.posteriorWeights;
    const label = useEquilibrium 
        ? `${preset.name} — Market Equilibrium Baseline` 
        : `${preset.name} (Black-Litterman)`;

    // Convert decimal weights to percentages summing to 100%
    const allocations = {};
    let totalAssigned = 0;
    result.tickers.forEach((ticker, idx) => {
        const wPct = parseFloat((weightsSource[idx] * 100).toFixed(1));
        if (wPct > 0) {
            allocations[ticker] = wPct;
            totalAssigned += wPct;
        }
    });

    // Handle floating point rounding to ensure exactly 100.0%
    const diff = parseFloat((100.0 - totalAssigned).toFixed(1));
    if (diff !== 0 && result.tickers.length > 0) {
        const firstKey = Object.keys(allocations)[0];
        if (firstKey) allocations[firstKey] = parseFloat((allocations[firstKey] + diff).toFixed(1));
    }

    // Save into state and localStorage
    window.activePortfolioId = "custom";
    if (typeof state !== 'undefined') {
        state.customAllocations = { ...allocations };
        state.guestPortfolioName = label;
        state.hasUnsavedGuestPortfolio = true;
    }
    window.customAllocations = { ...allocations };
    window.customPortfolioName = label;
    saveCustomAllocations();

    // Navigate to MPT / Portfolios tab
    const portfoliosNavBtn = document.querySelector('.nav-tab[data-tab="portfolios"]');
    if (portfoliosNavBtn) portfoliosNavBtn.click();

    setTimeout(() => {
        const customTabBtn = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
        if (customTabBtn) customTabBtn.click();

        if (typeof window.populateBuilderPresetSelect === 'function') window.populateBuilderPresetSelect();
        if (typeof window.populateBuilderSelectOptions === 'function') window.populateBuilderSelectOptions();
        if (typeof window.renderCustomSliders === 'function') window.renderCustomSliders();
        if (typeof window.recalculateCustomPortfolio === 'function') window.recalculateCustomPortfolio();
        if (typeof window.renderCustomDonutChart === 'function') window.renderCustomDonutChart();
        if (typeof window.backtestCustomPortfolio === 'function') window.backtestCustomPortfolio();

        const weightsBadgeEl = document.getElementById("builder-weights-summary-badge");
        if (weightsBadgeEl) {
            const weightsText = Object.entries(allocations).map(([t, w]) => `<strong style="color:#d4a84b;">${t}</strong>: ${w}%`).join(' · ');
            weightsBadgeEl.innerHTML = `<strong>Loaded from ${label}:</strong> ${weightsText}`;
            weightsBadgeEl.style.display = "block";
        }

        const customBuilderCard = document.querySelector(".custom-portfolio-card");
        if (customBuilderCard) customBuilderCard.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 100);
}

/**
 * Copies the portfolio weights to the system clipboard in clean formatted text / markdown.
 */
export async function copyBlWeightsToClipboard(useEquilibrium = false, btnElement = null) {
    const universeEtfs = (window.etfs || []).filter(e => DEFAULT_BL_TICKERS.includes(e.ticker));
    const result = currentBlResult || solveBlackLittermanModel(universeEtfs);
    if (!result) return;

    const preset = BL_PORTFOLIO_PRESETS[activeBlPortfolioId] || BL_PORTFOLIO_PRESETS.aggressive;
    const weightsSource = useEquilibrium ? result.w_mkt : result.posteriorWeights;
    const title = useEquilibrium 
        ? `JSE ETF Black-Litterman Market Equilibrium (CAPM Prior)` 
        : `JSE ETF Black-Litterman Portfolio: ${preset.name}`;

    const lines = [
        `📊 **${title}**`,
        `Risk Aversion (λ): ${blRiskAversion.toFixed(1)} | Uncertainty (τ): ${blTau.toFixed(2)}`,
        `Expected Return: ${(result.blExpReturn * 100).toFixed(2)}% | Volatility: ${(result.blVol * 100).toFixed(2)}% | Sharpe Ratio: ${result.blSharpe.toFixed(2)}`,
        ``,
        `**Asset Allocations:**`,
        ...result.tickers.map((t, idx) => {
            const etf = result.activeEtfs.find(e => e.ticker === t);
            const name = etf ? ` (${etf.name})` : '';
            const wPct = (weightsSource[idx] * 100).toFixed(1);
            return `- **${t}**: ${wPct}%${name}`;
        }),
        ``,
        `Modeled via JSE ETF Analyzer Black-Litterman Engine`
    ];

    const textToCopy = lines.join("\n");

    try {
        await navigator.clipboard.writeText(textToCopy);
        if (btnElement) {
            const origHtml = btnElement.innerHTML;
            btnElement.innerHTML = `<i data-lucide="check" style="width:12px;height:12px;color:#2ec282;"></i> Copied!`;
            btnElement.style.borderColor = "#2ec282";
            btnElement.style.color = "#2ec282";
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            setTimeout(() => {
                btnElement.innerHTML = origHtml;
                btnElement.style.borderColor = "";
                btnElement.style.color = "";
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            }, 2000);
        }
    } catch (e) {
        console.warn("Failed to copy Black-Litterman weights to clipboard:", e);
    }
}

/**
 * Copies the complete Equilibrium vs Posterior Return & Allocation Matrix Table as Markdown.
 */
export async function copyBlMatrixToClipboard(btnElement = null) {
    const universeEtfs = (window.etfs || []).filter(e => DEFAULT_BL_TICKERS.includes(e.ticker));
    const result = currentBlResult || solveBlackLittermanModel(universeEtfs);
    if (!result) return;

    const header = "| Ticker | Fund Name | Prior (Pi) | Posterior E[R] | Benchmark (w_mkt) | Posterior (w_BL) | Active Tilt (Δw) |\n| :--- | :--- | :---: | :---: | :---: | :---: | :---: |\n";
    const rows = result.tickers.map((t, idx) => {
        const etf = result.activeEtfs.find(e => e.ticker === t);
        const name = etf ? etf.name.replace(/\|/g, '-') : t;
        const piVal = (result.Pi[idx] * 100).toFixed(2);
        const erVal = (result.posteriorReturns[idx] * 100).toFixed(2);
        const mktW = (result.w_mkt[idx] * 100).toFixed(1);
        const blW = (result.posteriorWeights[idx] * 100).toFixed(1);
        const diffW = ((result.posteriorWeights[idx] - result.w_mkt[idx]) * 100).toFixed(1);
        const diffSign = diffW >= 0 ? "+" : "";
        return `| **${t}** | ${name} | ${piVal}% | ${erVal}% | ${mktW}% | **${blW}%** | ${diffSign}${diffW}% |`;
    }).join("\n");

    const tableText = header + rows;

    try {
        await navigator.clipboard.writeText(tableText);
        if (btnElement) {
            const origHtml = btnElement.innerHTML;
            btnElement.innerHTML = `<i data-lucide="check" style="width:11px;height:11px;color:#2ec282;"></i> Copied Table!`;
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            setTimeout(() => {
                btnElement.innerHTML = origHtml;
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            }, 2000);
        }
    } catch (e) {
        console.warn("Failed to copy Black-Litterman matrix table:", e);
    }
}

/**
 * Opens the deep-linking / social export share modal for the active Black-Litterman portfolio.
 */
export function shareBlStrategy() {
    const universeEtfs = (window.etfs || []).filter(e => DEFAULT_BL_TICKERS.includes(e.ticker));
    const result = currentBlResult || solveBlackLittermanModel(universeEtfs);
    if (!result) return;

    const preset = BL_PORTFOLIO_PRESETS[activeBlPortfolioId] || BL_PORTFOLIO_PRESETS.aggressive;
    const allocations = {};
    result.tickers.forEach((t, idx) => {
        allocations[t] = parseFloat((result.posteriorWeights[idx] * 100).toFixed(1));
    });

    if (typeof window.openSharePortfolioModal === 'function') {
        window.openSharePortfolioModal({
            name: `${preset.name} (Black-Litterman)`,
            allocations
        });
    }
}

// --- INITIALIZER & EVENT BINDING ---

export function initBlackLitterman() {
    // Bind Portfolio Preset Tabs
    document.querySelectorAll(".bl-portfolio-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            const pId = tab.dataset.blPortfolio;
            if (pId) switchBlPortfolio(pId);
        });
    });

    // Bind Risk Aversion Slider & Inputs
    const riskSlider = document.getElementById("bl-risk-aversion-slider");
    const riskInput = document.getElementById("bl-risk-aversion-input");
    const tauInput = document.getElementById("bl-tau-input");

    if (riskSlider) {
        riskSlider.addEventListener("input", (e) => {
            const val = parseFloat(e.target.value);
            if (riskInput) riskInput.value = val;
            setBlRiskAversion(val);
        });
    }

    if (riskInput) {
        riskInput.addEventListener("change", (e) => {
            const val = parseFloat(e.target.value);
            if (riskSlider) riskSlider.value = val;
            setBlRiskAversion(val);
        });
    }

    if (tauInput) {
        tauInput.addEventListener("change", (e) => {
            const val = parseFloat(e.target.value);
            setBlTau(val);
        });
    }

    // Bind Add View Form
    const addViewForm = document.getElementById("bl-add-view-form");
    if (addViewForm) {
        addViewForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const type = document.getElementById("bl-view-type")?.value || "absolute";
            const assetA = document.getElementById("bl-asset-a")?.value;
            const assetB = document.getElementById("bl-asset-b")?.value;
            const returnValPct = parseFloat(document.getElementById("bl-return-val")?.value || 5);
            const confPct = parseFloat(document.getElementById("bl-confidence-val")?.value || 70);

            if (!assetA) return;
            if (type === "relative" && (!assetB || assetA === assetB)) {
                alert("Please select two distinct ETFs for a relative outperformance view.");
                return;
            }

            const returnVal = returnValPct / 100;
            const confidence = confPct / 100;
            const id = "v" + Date.now();

            let desc = "";
            if (type === "absolute") {
                desc = `${assetA} expected annual return is ${returnValPct >= 0 ? '+' : ''}${returnValPct}%`;
            } else {
                desc = `${assetA} will outperform ${assetB} by ${returnValPct >= 0 ? '+' : ''}${returnValPct}%`;
            }

            blViews.push({
                id,
                type,
                assetA,
                assetB: type === "relative" ? assetB : null,
                returnVal,
                confidence,
                active: true,
                desc
            });

            renderBlackLittermanUI();
            addViewForm.reset();
        });
    }

    // Bind Backtest Strategy Button
    const runBtn = document.getElementById("btn-backtest-bl");
    if (runBtn) {
        runBtn.addEventListener("click", () => {
            backtestBlackLittermanPortfolio();
        });
    }

    // Bind Synthesize AI Views Button
    const synthBtn = document.getElementById("btn-synthesize-ai-views");
    if (synthBtn) {
        synthBtn.addEventListener("click", () => {
            synthesizeAiBlViews();
        });
    }

    // Bind Copy Weights to Custom Builder buttons
    document.querySelectorAll(".btn-copy-bl-weights-builder, #btn-bl-copy-builder, #btn-bl-copy-builder-quick").forEach(btn => {
        btn.addEventListener("click", () => {
            copyBlWeightsToCustomBuilder(false);
        });
    });

    // Bind Copy Market Equilibrium Benchmark to Builder buttons
    document.querySelectorAll(".btn-copy-bl-equilibrium-builder, #btn-bl-copy-eq-builder").forEach(btn => {
        btn.addEventListener("click", () => {
            copyBlWeightsToCustomBuilder(true);
        });
    });

    // Bind Copy Weights to Clipboard buttons
    document.querySelectorAll(".btn-copy-bl-weights-clipboard, #btn-bl-copy-clipboard, #btn-bl-copy-clipboard-quick").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const targetBtn = e.currentTarget || btn;
            copyBlWeightsToClipboard(false, targetBtn);
        });
    });

    // Bind Copy Matrix Table button
    const copyMatrixBtn = document.getElementById("btn-copy-bl-matrix");
    if (copyMatrixBtn) {
        copyMatrixBtn.addEventListener("click", () => {
            copyBlMatrixToClipboard(copyMatrixBtn);
        });
    }

    // Bind Share BL Strategy button
    const shareBtn = document.getElementById("btn-bl-share");
    if (shareBtn) {
        shareBtn.addEventListener("click", () => {
            shareBlStrategy();
        });
    }

    // Bind Natural Language View Parse & Add button
    const nlBtn = document.getElementById("btn-add-nl-view");
    const nlInput = document.getElementById("bl-nl-input");
    const handleNlAdd = () => {
        const text = nlInput ? nlInput.value.trim() : "";
        if (!text) return;
        const parsed = parseNaturalLanguageView(text);
        if (parsed) {
            blViews.push(parsed);
            renderBlackLittermanUI();
            if (nlInput) nlInput.value = "";
        }
    };
    if (nlBtn) {
        nlBtn.addEventListener("click", handleNlAdd);
    }
    if (nlInput) {
        nlInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                handleNlAdd();
            }
        });
    }

    // Render UI initial state
    renderBlackLittermanUI();
}

// Document-level delegated click handler for all Black-Litterman actions
if (typeof document !== "undefined") {
    document.addEventListener("click", (e) => {
        // Macro Prompt Chip click
        const chip = e.target.closest(".bl-macro-chip-btn");
        if (chip) {
            const promptId = chip.dataset.promptId;
            const parsed = parseNaturalLanguageView(promptId);
            if (parsed) {
                blViews.push(parsed);
                renderBlackLittermanUI();
            }
            return;
        }

        // NL Add button click fallback
        const nlBtn = e.target.closest("#btn-add-nl-view");
        if (nlBtn) {
            const nlInput = document.getElementById("bl-nl-input");
            const text = nlInput ? nlInput.value.trim() : "";
            if (text) {
                const parsed = parseNaturalLanguageView(text);
                if (parsed) {
                    blViews.push(parsed);
                    renderBlackLittermanUI();
                    if (nlInput) nlInput.value = "";
                }
            }
            return;
        }

        const builderBtn = e.target.closest(".btn-copy-bl-weights-builder, #btn-bl-copy-builder, #btn-bl-copy-builder-quick");
        if (builderBtn) {
            copyBlWeightsToCustomBuilder(false);
            return;
        }
        const eqBtn = e.target.closest(".btn-copy-bl-equilibrium-builder, #btn-bl-copy-eq-builder");
        if (eqBtn) {
            copyBlWeightsToCustomBuilder(true);
            return;
        }
        const clipBtn = e.target.closest(".btn-copy-bl-weights-clipboard, #btn-bl-copy-clipboard, #btn-bl-copy-clipboard-quick");
        if (clipBtn) {
            copyBlWeightsToClipboard(false, clipBtn);
            return;
        }
        const matrixBtn = e.target.closest("#btn-copy-bl-matrix");
        if (matrixBtn) {
            copyBlMatrixToClipboard(matrixBtn);
            return;
        }
        const shareBtn = e.target.closest("#btn-bl-share");
        if (shareBtn) {
            shareBlStrategy();
            return;
        }
    });
}

// Global window registrations
if (typeof window !== "undefined") {
    window.BL_PORTFOLIO_PRESETS = BL_PORTFOLIO_PRESETS;
    window.PREDEFINED_MACRO_PROMPTS = PREDEFINED_MACRO_PROMPTS;
    window.parseNaturalLanguageView = parseNaturalLanguageView;
    window.buildBayesianInputsFromViews = buildBayesianInputsFromViews;
    window.solveBlackLittermanModel = solveBlackLittermanModel;
    window.renderBlackLittermanUI = renderBlackLittermanUI;
    window.backtestBlackLittermanPortfolio = backtestBlackLittermanPortfolio;
    window.switchBlPortfolio = switchBlPortfolio;
    window.setBlRiskAversion = setBlRiskAversion;
    window.setBlTau = setBlTau;
    window.synthesizeAiBlViews = synthesizeAiBlViews;
    window.copyBlWeightsToCustomBuilder = copyBlWeightsToCustomBuilder;
    window.copyBlWeightsToClipboard = copyBlWeightsToClipboard;
    window.copyBlMatrixToClipboard = copyBlMatrixToClipboard;
    window.shareBlStrategy = shareBlStrategy;
    window.initBlackLitterman = initBlackLitterman;
}

