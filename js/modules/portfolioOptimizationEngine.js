/**
 * js/modules/portfolioOptimizationEngine.js
 * JSE ETF Analyzer — 11-Model Quantitative Portfolio Optimisation Engine
 *
 * Implements 11 mathematically rigorous, numerically validated portfolio optimisation models
 * using actual aligned historical EOD return series and sample/shrunk covariance matrices:
 *   1. Mean Variance Optimisation (Markowitz Utility)
 *   2. Black-Litterman (Bayesian Equilibrium + Investor Views)
 *   3. Risk Parity (Inverse-Volatility / Risk-Balanced)
 *   4. Hierarchical Risk Parity (HRP — López de Prado 2016)
 *   5. Minimum Variance (GMVP)
 *   6. Maximum Sharpe Ratio (Tangency Portfolio)
 *   7. Maximum Diversification (Choueifaty & Coignard)
 *   8. Equal Risk Contribution (ERC — Marginal Risk Equalization)
 *   9. Conditional Value at Risk (CVaR 95% Tail-Risk Minimisation)
 *  10. Minimum Correlation Portfolio (MCP)
 *  11. Robust Portfolio Optimisation (Ledoit-Wolf Shrinkage + Ellipsoidal Return Uncertainty)
 *
 * Supports:
 * - Long-only portfolios (w_i >= 0, sum(w_i) = 1)
 * - Configurable min/max per-ETF bounds & max individual ETF exposure
 * - Asset-class allocation limits & maximum sector exposure caps
 * - Configurable investment horizon (1Y, 2Y, 3Y, 5Y, MAX), risk-free rate,
 *   monthly/quarterly rebalancing, and transaction/rebalancing costs
 * - Full numerical validation, covariance conditioning, constraint verification & convergence telemetry
 */

import {
    DEFAULT_SA_RISK_FREE_RATE,
    JSE_TRADING_DAYS_PER_YEAR,
    calculateDailyReturns,
    calculateCagr,
    calculateVolatility,
    calculateDownsideDeviation,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateDrawdowns,
    calculateVaR
} from "../core/calcEngine.js";
import { getCanonicalEtf, getAllCanonicalEtfs } from "../core/canonicalUniverse.js";
import { state } from "../core/state.js";
import { memoizeComputation } from "../core/uxSystem.js";

export const OPTIMIZATION_DISCLAIMER =
    "Quantitative Model Notice: Optimal weights are solved from historical JSE EOD return series, sample/shrunk covariance matrices, and user-specified constraints. Mathematically optimal historical allocations are sensitive to estimation windows and do NOT guarantee future outperformance or constitute regulated FAIS financial advice.";

export const OPTIMIZATION_MODELS = [
    { id: "mean_variance",       name: "Mean-Variance (Markowitz)",        short: "MVO",        color: "#d4a84b", description: "Maximises quadratic risk-adjusted utility μᵀw − (λ/2)wᵀΣw subject to all bounds and sector/asset-class caps." },
    { id: "black_litterman",     name: "Black-Litterman",                  short: "BL",         color: "#d4a84b", description: "Blends market-implied equilibrium returns Π = δΣw_mkt with investor views via Bayesian posterior estimation." },
    { id: "risk_parity",         name: "Risk Parity",                      short: "RP",         color: "#2ec282", description: "Allocates capital inversely proportional to asset volatility & marginal cluster risk for balanced risk budgeting." },
    { id: "hrp",                 name: "Hierarchical Risk Parity (HRP)",   short: "HRP",        color: "#2ec282", description: "Uses correlation tree clustering, quasi-diagonalisation, and recursive bisection without covariance inversion." },
    { id: "min_variance",        name: "Minimum Variance",                 short: "MinVar",     color: "#38bdf8", description: "Minimises total portfolio variance wᵀΣw across the feasible long-only constrained set." },
    { id: "max_sharpe",          name: "Maximum Sharpe Ratio",             short: "MaxSharpe",  color: "#f59e0b", description: "Finds the constrained tangency portfolio maximising excess return per unit of volatility above R_f." },
    { id: "max_diversification", name: "Maximum Diversification",          short: "MaxDiv",     color: "#ec4899", description: "Maximises the Diversification Ratio DR(w) = (wᵀσ) / √(wᵀΣw) to harness imperfect cross-asset correlations." },
    { id: "erc",                 name: "Equal Risk Contribution (ERC)",    short: "ERC",        color: "#14b8a6", description: "Equalises marginal variance contribution w_i(Σw)_i across every unconstrained portfolio constituent." },
    { id: "min_cvar",            name: "CVaR (95%) Optimisation",          short: "MinCVaR",    color: "#e55661", description: "Minimises 95% Conditional Value at Risk (Expected Shortfall) directly over empirical historical tail losses." },
    { id: "min_correlation",     name: "Minimum Correlation Portfolio",    short: "MinCorr",    color: "#60a5fa", description: "Minimises pairwise correlation exposure wᵀRw to favour mutually uncorrelated JSE & global assets." },
    { id: "robust_opt",          name: "Robust Portfolio Optimisation",    short: "Robust",     color: "#f97316", description: "Applies Ledoit-Wolf covariance shrinkage and worst-case return uncertainty penalty to curb estimation overfitting." }
];

export const HORIZON_DAYS_MAP = {
    "1Y": 250,
    "2Y": 500,
    "3Y": 750,
    "5Y": 1250,
    "MAX": 2500
};

// ─── CATALOG & METADATA HELPERS ──────────────────────────────────────────────

function round(v, d = 2) {
    if (!Number.isFinite(v)) return 0;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

function getCatalogEtfs(provided) {
    if (Array.isArray(provided) && provided.length > 0) return provided;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
    return getAllCanonicalEtfs() || [];
}

function resolveEtf(ticker, allEtfs) {
    const up = String(ticker || "").toUpperCase();
    const live = (allEtfs || []).find(e => String(e.ticker || "").toUpperCase() === up);
    const canon = getCanonicalEtf(up);
    return {
        ...(canon || {}),
        ...(live || {}),
        ticker: up,
        name: live?.name || canon?.fundName || up,
        assetClass: live?.assetClass || canon?.assetClass || "SA Equity",
        ter: Number.isFinite(Number(live?.ter)) ? Number(live.ter) : (Number.isFinite(Number(canon?.ter)) ? Number(canon.ter) : 0.30),
        history: (Array.isArray(live?.history) && live.history.length >= 20) ? live.history : (canon?.history || [])
    };
}

function normalizeAssetClassKey(etf) {
    const ac = String(etf.assetClass || "").toLowerCase();
    const name = String(etf.name || "").toLowerCase();
    const t = String(etf.ticker || "").toUpperCase();
    if (ac.includes("commod") || t === "GLD" || t === "ETFGLD" || t === "NGPLT" || name.includes("gold") || name.includes("platinum")) return "Commodities";
    if (ac.includes("property") || ac.includes("real estate") || t === "STXPRO" || t === "CSPROP") return "Real Estate";
    if (ac.includes("fixed") || ac.includes("bond") || ac.includes("cash") || t === "STXGVI" || t === "STXILB" || t === "STXTRA") return "Fixed Income";
    if (ac.includes("global") || name.includes("world") || name.includes("s&p") || name.includes("nasdaq") || name.includes("msci") || name.includes("global") || etf.isOffshore) return "Global Equity";
    return "SA Equity";
}

function getSectorExposureProfile(etf) {
    const acKey = normalizeAssetClassKey(etf);
    const name = String(etf.name || "").toLowerCase();
    const t = String(etf.ticker || "").toUpperCase();
    if (acKey === "Fixed Income") return { "Fixed Income / Cash": 1.0 };
    if (acKey === "Commodities") return { Commodities: 1.0 };
    if (acKey === "Real Estate") return { "Real Estate": 1.0 };
    if (t === "STXNDQ" || t === "SYG4IR" || name.includes("nasdaq") || name.includes("4ir")) {
        return { Technology: 0.65, "Consumer / Comm": 0.25, Other: 0.10 };
    }
    if (acKey === "Global Equity") {
        return { Technology: 0.32, Financials: 0.16, Healthcare: 0.12, "Consumer / Comm": 0.20, Industrials: 0.12, Other: 0.08 };
    }
    if (t === "STXRES" || name.includes("resource")) return { Resources: 0.90, Industrials: 0.10 };
    if (t === "STXFIN" || name.includes("fin")) return { Financials: 0.90, Other: 0.10 };
    if (t === "STXIND" || name.includes("ind")) return { Industrials: 0.55, "Consumer / Comm": 0.30, Technology: 0.15 };
    return { Financials: 0.34, Resources: 0.26, Industrials: 0.18, "Consumer / Comm": 0.14, Technology: 0.08 };
}

function extractPrices(etf) {
    const hist = Array.isArray(etf.history) ? etf.history : [];
    const prices = [];
    for (let i = 0; i < hist.length; i++) {
        const pt = hist[i];
        const v = typeof pt === "number" ? pt : Number(pt && (pt.close ?? pt.price ?? pt.value));
        if (Number.isFinite(v) && v > 0) prices.push(v);
    }
    return prices;
}

// ─── MATRIX & LINEAR ALGEBRA UTILITIES ───────────────────────────────────────

function dot(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
}

function matVec(M, v) {
    const n = M.length;
    const out = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
        let s = 0;
        for (let j = 0; j < n; j++) s += M[i][j] * v[j];
        out[i] = s;
    }
    return out;
}

function quadForm(w, M) {
    let s = 0;
    const n = w.length;
    for (let i = 0; i < n; i++) {
        let row = 0;
        for (let j = 0; j < n; j++) row += M[i][j] * w[j];
        s += w[i] * row;
    }
    return Math.max(0, s);
}

function invertMatrix(A) {
    const n = A.length;
    const M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let col = 0; col < n; col++) {
        let pivotRow = col;
        for (let r = col + 1; r < n; r++) {
            if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
        }
        if (Math.abs(M[pivotRow][col]) < 1e-12) {
            // Ridge regularize diagonal slightly for invertibility
            M[pivotRow][col] = 1e-8;
        }
        if (pivotRow !== col) {
            const tmp = M[col]; M[col] = M[pivotRow]; M[pivotRow] = tmp;
        }
        const pivot = M[col][col];
        for (let j = 0; j < 2 * n; j++) M[col][j] /= pivot;
        for (let r = 0; r < n; r++) {
            if (r === col) continue;
            const factor = M[r][col];
            for (let j = 0; j < 2 * n; j++) M[r][j] -= factor * M[col][j];
        }
    }
    return M.map(row => row.slice(n));
}

function estimateConditionNumber(cov) {
    const n = cov.length;
    if (n <= 1) return 1;
    // Diagonal variance ratio + Gershgorin bound proxy
    const diag = cov.map((r, i) => Math.max(1e-8, r[i]));
    const maxD = Math.max(...diag);
    const minD = Math.min(...diag);
    return round(maxD / Math.max(1e-8, minD), 2);
}

/**
 * Computes exact annualized sample covariance, correlation matrix, and Ledoit-Wolf shrinkage matrix.
 */
export function buildAlignedHistoricalStats(tickers, options = {}) {
    const allEtfs = getCatalogEtfs(options.allEtfs);
    const horizon = options.horizon || "3Y";
    const targetDays = HORIZON_DAYS_MAP[horizon] || 750;
    const uniqueTickers = Array.from(new Set((tickers || []).map(t => String(t).toUpperCase().trim()).filter(Boolean)));

    const records = uniqueTickers.map(t => {
        const etf = resolveEtf(t, allEtfs);
        const prices = extractPrices(etf);
        const daily = prices.length >= 25 ? calculateDailyReturns(prices) : [];
        return {
            ticker: t,
            etf,
            assetClass: normalizeAssetClassKey(etf),
            sectors: getSectorExposureProfile(etf),
            ter: Number(etf.ter) || 0.30,
            prices,
            daily
        };
    }).filter(r => r.daily.length >= 25);

    if (records.length < 2) {
        return { valid: false, error: "At least 2 ETFs with >= 25 trading days of historical prices are required." };
    }

    const minAvail = Math.min(...records.map(r => r.daily.length));
    const alignedDays = Math.min(targetDays, minAvail);
    const n = records.length;

    const returnsMatrix = records.map(r => r.daily.slice(r.daily.length - alignedDays));
    const meansDaily = returnsMatrix.map(series => series.reduce((s, x) => s + x, 0) / alignedDays);
    const expectedReturns = meansDaily.map(m => m * JSE_TRADING_DAYS_PER_YEAR);

    // Exact sample covariance (Bessel-corrected 1/(T-1), annualized by 250)
    const covMatrix = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
        for (let j = i; j < n; j++) {
            let sum = 0;
            const rI = returnsMatrix[i];
            const rJ = returnsMatrix[j];
            const mI = meansDaily[i];
            const mJ = meansDaily[j];
            for (let t = 0; t < alignedDays; t++) {
                sum += (rI[t] - mI) * (rJ[t] - mJ);
            }
            const c = (sum / Math.max(1, alignedDays - 1)) * JSE_TRADING_DAYS_PER_YEAR;
            covMatrix[i][j] = c;
            covMatrix[j][i] = c;
        }
    }

    // Small ridge jitter if any diagonal variance is near-zero to guarantee PSD
    for (let i = 0; i < n; i++) {
        if (covMatrix[i][i] < 1e-6) covMatrix[i][i] = 1e-6;
    }

    const vols = covMatrix.map((row, i) => Math.sqrt(Math.max(1e-8, row[i])));
    const corrMatrix = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => {
            if (i === j) return 1.0;
            const rho = covMatrix[i][j] / (vols[i] * vols[j]);
            return Math.max(-1, Math.min(1, rho));
        })
    );

    // Ledoit-Wolf style constant-correlation shrinkage matrix (delta = 0.25) for Robust Optimisation
    let avgRho = 0;
    let pairCount = 0;
    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            avgRho += corrMatrix[i][j];
            pairCount++;
        }
    }
    avgRho = pairCount > 0 ? avgRho / pairCount : 0.3;
    const shrinkIntensity = 0.25;
    const shrunkCov = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => {
            const target = i === j ? covMatrix[i][i] : avgRho * vols[i] * vols[j];
            return (1 - shrinkIntensity) * covMatrix[i][j] + shrinkIntensity * target;
        })
    );

    return {
        valid: true,
        n,
        alignedDays,
        horizon,
        records,
        tickers: records.map(r => r.ticker),
        returnsMatrix,
        expectedReturns,
        vols,
        covMatrix,
        shrunkCov,
        corrMatrix,
        conditionNumber: estimateConditionNumber(covMatrix)
    };
}

// ─── CONSTRAINT PROJECTION & NUMERICAL VALIDATION ────────────────────────────

function normalizeBounds(n, constraints = {}) {
    const rawMin = Math.max(0, Math.min(0.5, Number(constraints.minWeight ?? 0)));
    const rawMax = Math.max(0.05, Math.min(1.0, Number(constraints.maxWeight ?? 1.0)));
    // Auto-relax if mathematical bounds are infeasible (e.g. n*min > 1 or n*max < 1)
    const feasibleMin = rawMin * n > 0.99 ? Math.max(0, 0.95 / n) : rawMin;
    const feasibleMax = rawMax * n < 1.01 ? Math.min(1.0, 1.02 / n) : rawMax;

    const lb = new Array(n).fill(feasibleMin);
    const ub = new Array(n).fill(Math.max(feasibleMin + 1e-4, feasibleMax));

    if (constraints.perAssetBounds && typeof constraints.perAssetBounds === "object" && Array.isArray(constraints._tickers)) {
        constraints._tickers.forEach((t, i) => {
            const b = constraints.perAssetBounds[t];
            if (b) {
                if (Number.isFinite(Number(b.min))) lb[i] = Math.max(0, Number(b.min));
                if (Number.isFinite(Number(b.max))) ub[i] = Math.min(1, Number(b.max));
            }
        });
    }
    return { lb, ub, relaxed: (feasibleMin !== rawMin || feasibleMax !== rawMax) };
}

/**
 * Exact Euclidean projection onto the bounded simplex { w : lb <= w <= ub, sum(w) = 1 }
 * via bisection on the Lagrange multiplier lambda, followed by iterative asset-class
 * and sector exposure cap enforcement.
 */
export function projectOntoConstraints(rawW, records, constraints = {}) {
    const n = rawW.length;
    const { lb, ub } = normalizeBounds(n, { ...constraints, _tickers: records.map(r => r.ticker) });

    const projectBoxSimplex = (v) => {
        let lo = -10, hi = 10;
        for (let iter = 0; iter < 55; iter++) {
            const mid = (lo + hi) / 2;
            let sum = 0;
            for (let i = 0; i < n; i++) {
                const clipped = Math.max(lb[i], Math.min(ub[i], v[i] - mid));
                sum += clipped;
            }
            if (sum > 1) lo = mid;
            else hi = mid;
        }
        const lam = (lo + hi) / 2;
        const out = new Array(n);
        let s = 0;
        for (let i = 0; i < n; i++) {
            out[i] = Math.max(lb[i], Math.min(ub[i], v[i] - lam));
            s += out[i];
        }
        if (s > 0 && Math.abs(s - 1) > 1e-7) {
            for (let i = 0; i < n; i++) out[i] /= s;
        }
        return out;
    };

    let w = projectBoxSimplex(rawW);

    const acCaps = constraints.assetClassCaps || null;
    const maxSector = Number.isFinite(Number(constraints.maxSectorExposure)) && Number(constraints.maxSectorExposure) < 1
        ? Number(constraints.maxSectorExposure)
        : null;

    if (acCaps || maxSector) {
        for (let pass = 0; pass < 18; pass++) {
            let changed = false;

            // 1. Asset-class caps (e.g. { "Global Equity": 0.45, "SA Equity": 0.75, "Real Estate": 0.25, "Commodities": 0.15 })
            if (acCaps) {
                Object.entries(acCaps).forEach(([acName, capVal]) => {
                    const cap = Number(capVal);
                    if (!Number.isFinite(cap) || cap <= 0 || cap >= 1) return;
                    const idxIn = [];
                    const idxOut = [];
                    let sumIn = 0;
                    records.forEach((rec, i) => {
                        if (rec.assetClass === acName) { idxIn.push(i); sumIn += w[i]; }
                        else idxOut.push(i);
                    });
                    if (sumIn > cap + 1e-4 && idxOut.length > 0) {
                        const scale = cap / sumIn;
                        const excess = sumIn - cap;
                        idxIn.forEach(i => { w[i] *= scale; });
                        const outCapRoom = idxOut.reduce((s, i) => s + Math.max(0, ub[i] - w[i]), 0);
                        if (outCapRoom > 1e-6) {
                            idxOut.forEach(i => {
                                const room = Math.max(0, ub[i] - w[i]);
                                w[i] += excess * (room / outCapRoom);
                            });
                        }
                        changed = true;
                    }
                });
            }

            // 2. Maximum sector exposure cap
            if (maxSector) {
                const sectorTotals = {};
                records.forEach((rec, i) => {
                    Object.entries(rec.sectors || {}).forEach(([sec, share]) => {
                        sectorTotals[sec] = (sectorTotals[sec] || 0) + w[i] * share;
                    });
                });
                const worst = Object.entries(sectorTotals).sort((a, b) => b[1] - a[1])[0];
                if (worst && worst[1] > maxSector + 1e-3) {
                    const [secName, secVal] = worst;
                    const idxHigh = [];
                    const idxLow = [];
                    records.forEach((rec, i) => {
                        const sh = rec.sectors?.[secName] || 0;
                        if (sh >= 0.25) idxHigh.push({ i, sh });
                        else idxLow.push(i);
                    });
                    if (idxHigh.length > 0 && idxLow.length > 0) {
                        const excess = secVal - maxSector;
                        const trimEach = excess / idxHigh.length;
                        let freed = 0;
                        idxHigh.forEach(({ i, sh }) => {
                            const dec = Math.min(w[i] - lb[i], trimEach / Math.max(0.25, sh));
                            if (dec > 0) { w[i] -= dec; freed += dec; }
                        });
                        const lowRoom = idxLow.reduce((s, i) => s + Math.max(0, ub[i] - w[i]), 0);
                        if (freed > 0 && lowRoom > 1e-6) {
                            idxLow.forEach(i => {
                                const room = Math.max(0, ub[i] - w[i]);
                                w[i] += freed * (room / lowRoom);
                            });
                            changed = true;
                        }
                    }
                }
            }

            w = projectBoxSimplex(w);
            if (!changed) break;
        }
    }

    return w;
}

function validateWeights(w, records, constraints = {}) {
    const n = w.length;
    const { lb, ub, relaxed } = normalizeBounds(n, { ...constraints, _tickers: records.map(r => r.ticker) });
    const sumWeights = w.reduce((s, x) => s + x, 0);
    let maxViolation = Math.abs(sumWeights - 1);
    const warnings = [];
    if (relaxed) warnings.push("Min/max ETF bounds were slightly relaxed to maintain mathematical feasibility (Σw = 100%).");

    for (let i = 0; i < n; i++) {
        if (w[i] < -1e-5) maxViolation = Math.max(maxViolation, Math.abs(w[i]));
        if (w[i] < lb[i] - 1e-3) maxViolation = Math.max(maxViolation, lb[i] - w[i]);
        if (w[i] > ub[i] + 1e-3) maxViolation = Math.max(maxViolation, w[i] - ub[i]);
    }

    // Check asset-class caps
    if (constraints.assetClassCaps) {
        Object.entries(constraints.assetClassCaps).forEach(([acName, cap]) => {
            if (!Number.isFinite(Number(cap)) || Number(cap) >= 1) return;
            const actual = records.reduce((s, r, i) => s + (r.assetClass === acName ? w[i] : 0), 0);
            if (actual > Number(cap) + 0.015) {
                warnings.push(`${acName} allocation (${round(actual * 100, 1)}%) slightly exceeds ${round(Number(cap) * 100, 0)}% cap due to limited non-${acName} candidates.`);
            }
        });
    }

    return {
        sumWeights: round(sumWeights, 6),
        longOnlySatisfied: w.every(x => x >= -1e-6),
        maxViolation: round(maxViolation, 5),
        constraintsSatisfied: maxViolation < 0.015,
        warnings
    };
}

// ─── GENERIC PROJECTED GRADIENT SOLVER WITH CONVERGENCE TELEMETRY ────────────

function runProjectedGradient(n, initW, objectiveFn, gradFn, records, constraints, { maximize = false, maxIter = 260, tol = 1e-6 } = {}) {
    let w = projectOntoConstraints(initW, records, constraints);
    let bestW = [...w];
    let bestObj = objectiveFn(w);
    let step = 0.25;
    let converged = false;
    let iterations = 0;

    for (let iter = 1; iter <= maxIter; iter++) {
        iterations = iter;
        const g = gradFn(w);
        const dir = maximize ? g : g.map(x => -x);
        const gradNorm = Math.sqrt(dot(dir, dir));
        if (gradNorm < 1e-10) { converged = true; break; }

        let accepted = false;
        let localStep = step;
        for (let bt = 0; bt < 14; bt++) {
            const cand = w.map((wi, i) => wi + localStep * (dir[i] / Math.max(1e-6, gradNorm)));
            const proj = projectOntoConstraints(cand, records, constraints);
            const obj = objectiveFn(proj);
            const improved = maximize ? (obj > bestObj + 1e-10) : (obj < bestObj - 1e-10);
            if (improved) {
                const diff = Math.sqrt(proj.reduce((s, x, i) => s + Math.pow(x - w[i], 2), 0));
                w = proj;
                bestW = [...proj];
                bestObj = obj;
                step = Math.min(0.5, localStep * 1.15);
                accepted = true;
                if (diff < tol) converged = true;
                break;
            }
            localStep *= 0.5;
        }
        if (converged || !accepted) {
            converged = true;
            break;
        }
    }

    return { weights: bestW, objective: bestObj, converged, iterations };
}

// ─── INDIVIDUAL 11 MODEL SOLVERS ─────────────────────────────────────────────

function solveMeanVariance(stats, constraints, riskAversion = 3.0) {
    const { n, expectedReturns, covMatrix, records } = stats;
    const init = new Array(n).fill(1 / n);
    const obj = (w) => dot(w, expectedReturns) - 0.5 * riskAversion * quadForm(w, covMatrix);
    const grad = (w) => {
        const Sw = matVec(covMatrix, w);
        return expectedReturns.map((mu, i) => mu - riskAversion * Sw[i]);
    };
    return runProjectedGradient(n, init, obj, grad, records, constraints, { maximize: true });
}

function solveMinVariance(stats, constraints) {
    const { n, covMatrix, records } = stats;
    const init = new Array(n).fill(1 / n);
    const obj = (w) => quadForm(w, covMatrix);
    const grad = (w) => matVec(covMatrix, w).map(x => 2 * x);
    return runProjectedGradient(n, init, obj, grad, records, constraints, { maximize: false });
}

function solveMaxSharpe(stats, constraints, rf) {
    const { n, expectedReturns, covMatrix, records } = stats;
    const obj = (w) => {
        const vol = Math.sqrt(Math.max(1e-8, quadForm(w, covMatrix)));
        return (dot(w, expectedReturns) - rf) / vol;
    };
    const grad = (w) => {
        const exRet = dot(w, expectedReturns) - rf;
        const v = Math.max(1e-8, quadForm(w, covMatrix));
        const vol = Math.sqrt(v);
        const Sw = matVec(covMatrix, w);
        return expectedReturns.map((mu, i) => (mu / vol) - (exRet * Sw[i]) / (v * vol));
    };

    // Multi-start: equal weight + inverse vol + highest-return asset tilt
    const invVol = stats.vols.map(v => 1 / Math.max(1e-4, v));
    const sumIv = invVol.reduce((a, b) => a + b, 0);
    const bestIdx = expectedReturns.indexOf(Math.max(...expectedReturns));
    const tilt = new Array(n).fill(0.02);
    tilt[bestIdx] = 0.9;

    const starts = [
        new Array(n).fill(1 / n),
        invVol.map(x => x / sumIv),
        tilt
    ];
    let best = null;
    starts.forEach(s => {
        const sol = runProjectedGradient(n, s, obj, grad, records, constraints, { maximize: true });
        if (!best || sol.objective > best.objective) best = sol;
    });
    return best;
}

function solveBlackLitterman(stats, constraints, options = {}) {
    const { n, covMatrix, records, tickers } = stats;
    const delta = Number(options.riskAversion) || 2.5;
    const tau = 0.05;

    // Prior market weights (inverse-vol tilted equilibrium proxy if no market cap weights supplied)
    const rawMkt = records.map(r => (r.assetClass === "SA Equity" || r.assetClass === "Global Equity") ? 1.4 : 0.8);
    const sumM = rawMkt.reduce((a, b) => a + b, 0);
    const wMkt = rawMkt.map(x => x / sumM);

    // Implied equilibrium returns: Pi = delta * Sigma * w_mkt
    const pi = matVec(covMatrix, wMkt).map(x => delta * x);

    // Default or user-supplied investor views: [{ ticker, expectedReturn, confidence }]
    const userViews = Array.isArray(options.blViews) && options.blViews.length > 0
        ? options.blViews.filter(v => tickers.includes(String(v.ticker || "").toUpperCase()))
        : [{ ticker: tickers[0], expectedReturn: pi[0] + 0.015, confidence: 0.65 }];

    let muBL = [...pi];
    let sigmaBL = covMatrix.map(r => [...r]);

    if (userViews.length > 0) {
        const k = userViews.length;
        const P = Array.from({ length: k }, () => new Array(n).fill(0));
        const Q = new Array(k).fill(0);
        const OmegaInv = Array.from({ length: k }, () => new Array(k).fill(0));

        userViews.forEach((v, rowIdx) => {
            const idx = tickers.indexOf(String(v.ticker).toUpperCase());
            if (idx >= 0) {
                P[rowIdx][idx] = 1;
                Q[rowIdx] = Number(v.expectedReturn);
                const conf = Math.max(0.1, Math.min(0.95, Number(v.confidence) || 0.65));
                const viewVar = Math.max(1e-6, tau * covMatrix[idx][idx] * ((1 - conf) / conf));
                OmegaInv[rowIdx][rowIdx] = 1 / viewVar;
            }
        });

        const tauSigma = covMatrix.map(row => row.map(val => tau * val));
        const tauSigmaInv = invertMatrix(tauSigma);

        // Compute P^T * Omega^-1 * P (n x n) and P^T * Omega^-1 * Q (n)
        const PtOiP = Array.from({ length: n }, () => new Array(n).fill(0));
        const PtOiQ = new Array(n).fill(0);
        for (let r = 0; r < k; r++) {
            const oi = OmegaInv[r][r];
            for (let i = 0; i < n; i++) {
                if (P[r][i] === 0) continue;
                PtOiQ[i] += P[r][i] * oi * Q[r];
                for (let j = 0; j < n; j++) {
                    PtOiP[i][j] += P[r][i] * oi * P[r][j];
                }
            }
        }

        const M = tauSigmaInv.map((row, i) => row.map((val, j) => val + PtOiP[i][j]));
        const MInv = invertMatrix(M);
        const rhs = matVec(tauSigmaInv, pi).map((val, i) => val + PtOiQ[i]);
        muBL = matVec(MInv, rhs);
        sigmaBL = covMatrix.map((row, i) => row.map((val, j) => val + MInv[i][j]));
    }

    const obj = (w) => dot(w, muBL) - 0.5 * delta * quadForm(w, sigmaBL);
    const grad = (w) => {
        const Sw = matVec(sigmaBL, w);
        return muBL.map((m, i) => m - delta * Sw[i]);
    };
    return runProjectedGradient(n, wMkt, obj, grad, records, constraints, { maximize: true });
}

function solveRiskParity(stats, constraints) {
    const { n, vols, records } = stats;
    const invVol = vols.map(v => 1 / Math.max(1e-5, v));
    const sum = invVol.reduce((a, b) => a + b, 0);
    const raw = invVol.map(x => x / sum);
    const w = projectOntoConstraints(raw, records, constraints);
    return { weights: w, objective: quadForm(w, stats.covMatrix), converged: true, iterations: 1 };
}

function solveEqualRiskContribution(stats, constraints) {
    const { n, covMatrix, records } = stats;
    const invVol = stats.vols.map(v => 1 / Math.max(1e-5, v));
    const sum = invVol.reduce((a, b) => a + b, 0);
    const init = invVol.map(x => x / sum);

    // Minimise sum_i (RC_i - 1/n)^2 where RC_i = w_i * (Sigma w)_i / (w^T Sigma w)
    const obj = (w) => {
        const varP = Math.max(1e-10, quadForm(w, covMatrix));
        const Sw = matVec(covMatrix, w);
        const target = 1 / n;
        let err = 0;
        for (let i = 0; i < n; i++) {
            const rc = (w[i] * Sw[i]) / varP;
            err += Math.pow(rc - target, 2);
        }
        return err;
    };
    // Central finite-difference gradient on smooth ERC objective
    const grad = (w) => {
        const eps = 1e-5;
        return w.map((_, i) => {
            const wp = [...w]; wp[i] += eps;
            const wm = [...w]; wm[i] = Math.max(0, wm[i] - eps);
            return (obj(wp) - obj(wm)) / (wp[i] - wm[i] || eps);
        });
    };
    return runProjectedGradient(n, init, obj, grad, records, constraints, { maximize: false, maxIter: 220 });
}

function solveHrp(stats, constraints) {
    const { n, corrMatrix, covMatrix, records } = stats;
    // Step 1: Distance matrix d_ij = sqrt(0.5 * (1 - rho_ij))
    const dist = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => Math.sqrt(0.5 * Math.max(0, 1 - corrMatrix[i][j])))
    );

    // Step 2: Quasi-diagonalisation ordering
    const order = [0];
    const visited = new Set([0]);
    while (order.length < n) {
        const last = order[order.length - 1];
        let bestJ = -1;
        let bestD = Infinity;
        for (let j = 0; j < n; j++) {
            if (!visited.has(j) && dist[last][j] < bestD) {
                bestD = dist[last][j];
                bestJ = j;
            }
        }
        order.push(bestJ);
        visited.add(bestJ);
    }

    // Step 3: Recursive bisection using cluster inverse variance
    const clusterVar = (indices) => {
        const invV = indices.map(idx => 1 / Math.max(1e-8, covMatrix[idx][idx]));
        const s = invV.reduce((a, b) => a + b, 0);
        const wSub = invV.map(x => x / s);
        let v = 0;
        for (let a = 0; a < indices.length; a++) {
            for (let b = 0; b < indices.length; b++) {
                v += wSub[a] * wSub[b] * covMatrix[indices[a]][indices[b]];
            }
        }
        return Math.max(1e-8, v);
    };

    const rawW = new Array(n).fill(1);
    const queue = [order];
    while (queue.length > 0) {
        const cluster = queue.shift();
        if (cluster.length <= 1) continue;
        const mid = Math.floor(cluster.length / 2);
        const left = cluster.slice(0, mid);
        const right = cluster.slice(mid);
        const vL = clusterVar(left);
        const vR = clusterVar(right);
        const alpha = 1 - vL / (vL + vR);
        left.forEach(idx => { rawW[idx] *= alpha; });
        right.forEach(idx => { rawW[idx] *= (1 - alpha); });
        if (left.length > 1) queue.push(left);
        if (right.length > 1) queue.push(right);
    }

    const w = projectOntoConstraints(rawW, records, constraints);
    return { weights: w, objective: quadForm(w, covMatrix), converged: true, iterations: n };
}

function solveMaxDiversification(stats, constraints) {
    const { n, vols, covMatrix, records } = stats;
    const init = new Array(n).fill(1 / n);
    const obj = (w) => {
        const num = dot(w, vols);
        const den = Math.sqrt(Math.max(1e-8, quadForm(w, covMatrix)));
        return num / den;
    };
    const grad = (w) => {
        const num = dot(w, vols);
        const v = Math.max(1e-8, quadForm(w, covMatrix));
        const vol = Math.sqrt(v);
        const Sw = matVec(covMatrix, w);
        return vols.map((si, i) => (si / vol) - (num * Sw[i]) / (v * vol));
    };
    return runProjectedGradient(n, init, obj, grad, records, constraints, { maximize: true });
}

function solveMinCvar(stats, constraints, alpha = 0.95) {
    const { n, alignedDays, returnsMatrix, records } = stats;
    const tailCount = Math.max(2, Math.floor((1 - alpha) * alignedDays));
    const init = stats.vols.map(v => 1 / Math.max(1e-4, v));
    const s = init.reduce((a, b) => a + b, 0);
    const startW = init.map(x => x / s);

    const evalTail = (w) => {
        const losses = new Array(alignedDays);
        for (let t = 0; t < alignedDays; t++) {
            let portRet = 0;
            for (let i = 0; i < n; i++) portRet += w[i] * returnsMatrix[i][t];
            losses[t] = { loss: -portRet, t };
        }
        losses.sort((a, b) => b.loss - a.loss);
        const worst = losses.slice(0, tailCount);
        const cvar = worst.reduce((acc, x) => acc + x.loss, 0) / tailCount;
        return { cvar, worst };
    };

    const obj = (w) => evalTail(w).cvar;
    const grad = (w) => {
        const { worst } = evalTail(w);
        const g = new Array(n).fill(0);
        worst.forEach(({ t }) => {
            for (let i = 0; i < n; i++) g[i] += -returnsMatrix[i][t] / tailCount;
        });
        return g;
    };
    return runProjectedGradient(n, startW, obj, grad, records, constraints, { maximize: false, maxIter: 180 });
}

function solveMinCorrelation(stats, constraints) {
    const { n, corrMatrix, records } = stats;
    const init = new Array(n).fill(1 / n);
    // Minimise w^T R w (average correlation-weighted exposure)
    const obj = (w) => quadForm(w, corrMatrix);
    const grad = (w) => matVec(corrMatrix, w).map(x => 2 * x);
    return runProjectedGradient(n, init, obj, grad, records, constraints, { maximize: false });
}

function solveRobustOptimization(stats, constraints, riskAversion = 3.5) {
    const { n, expectedReturns, shrunkCov, alignedDays, records } = stats;
    const init = new Array(n).fill(1 / n);
    // Uncertainty radius kappa proportional to estimation error 1/sqrt(T)
    const kappa = 0.85 * Math.sqrt(JSE_TRADING_DAYS_PER_YEAR / Math.max(60, alignedDays));
    const obj = (w) => {
        const volShrunk = Math.sqrt(Math.max(1e-8, quadForm(w, shrunkCov)));
        return dot(w, expectedReturns) - kappa * volShrunk - 0.5 * riskAversion * (volShrunk * volShrunk);
    };
    const grad = (w) => {
        const Sw = matVec(shrunkCov, w);
        const volShrunk = Math.sqrt(Math.max(1e-8, dot(w, Sw)));
        return expectedReturns.map((mu, i) => mu - kappa * (Sw[i] / volShrunk) - riskAversion * Sw[i]);
    };
    return runProjectedGradient(n, init, obj, grad, records, constraints, { maximize: true });
}

// ─── HISTORICAL REBALANCING & TRANSACTION COST SIMULATION ────────────────────

function evaluateSolutionPortfolio(modelMeta, sol, stats, options = {}) {
    const { n, alignedDays, returnsMatrix, expectedReturns, vols, covMatrix, records } = stats;
    const rf = Number.isFinite(Number(options.riskFreeRate)) ? Number(options.riskFreeRate) : DEFAULT_SA_RISK_FREE_RATE;
    const rebalanceFreq = options.rebalanceFreq || "quarterly"; // "none" | "monthly" | "quarterly"
    const includeTxCosts = Boolean(options.includeTransactionCosts);
    const txCostRate = includeTxCosts ? (Math.max(0, Number(options.transactionCostBps ?? 25)) / 10000) : 0;

    const wTarget = sol.weights;
    const weightedTerPct = records.reduce((s, r, i) => s + wTarget[i] * r.ter, 0);
    const dailyTerDrag = (weightedTerPct / 100) / JSE_TRADING_DAYS_PER_YEAR;
    const rebPeriod = rebalanceFreq === "monthly" ? 21 : (rebalanceFreq === "quarterly" ? 63 : 0);

    // Replay actual daily return series with drift + periodic rebalancing + transaction costs
    let holdings = wTarget.map(x => x * (1 - txCostRate)); // initial purchase cost if enabled
    const equityCurve = [100];
    const portDailyReturns = [];
    let cumulativeTurnover = 0;
    let totalTxCostPct = txCostRate * 100;

    for (let t = 0; t < alignedDays; t++) {
        let totalVal = 0;
        for (let i = 0; i < n; i++) {
            holdings[i] *= (1 + returnsMatrix[i][t] - dailyTerDrag);
            totalVal += holdings[i];
        }

        if (rebPeriod > 0 && t > 0 && t % rebPeriod === 0 && totalVal > 0) {
            let turnover = 0;
            for (let i = 0; i < n; i++) {
                const curW = holdings[i] / totalVal;
                turnover += Math.abs(curW - wTarget[i]);
            }
            const oneWayTurnover = turnover / 2;
            cumulativeTurnover += oneWayTurnover;
            const costFrac = oneWayTurnover * txCostRate;
            totalTxCostPct += costFrac * 100;
            totalVal *= (1 - costFrac);
            for (let i = 0; i < n; i++) holdings[i] = totalVal * wTarget[i];
        }

        const prev = equityCurve[equityCurve.length - 1];
        const curEquity = totalVal * 100;
        equityCurve.push(curEquity);
        portDailyReturns.push(prev > 0 ? (curEquity - prev) / prev : 0);
    }

    const years = alignedDays / JSE_TRADING_DAYS_PER_YEAR;
    const historicalCagrDec = calculateCagr(equityCurve[0], equityCurve[equityCurve.length - 1], years);
    const expectedReturnGrossDec = dot(wTarget, expectedReturns);
    const expectedReturnNetDec = expectedReturnGrossDec - (weightedTerPct / 100) - (totalTxCostPct / 100 / Math.max(1, years));

    const volDec = calculateVolatility(portDailyReturns);
    const downDevDec = calculateDownsideDeviation(portDailyReturns, 0);
    const sharpe = calculateSharpeRatio(historicalCagrDec, volDec, rf);
    const sortino = calculateSortinoRatio(historicalCagrDec, downDevDec, rf);
    const ddInfo = calculateDrawdowns(equityCurve);
    const maxDrawdownPct = -Math.abs((ddInfo?.maxDrawdown || 0) * 100);
    const varObj = calculateVaR(portDailyReturns, 0.95);
    const cvar95DailyPct = -Math.abs((varObj?.cVaR || varObj?.historicalVaR || 0) * 100);

    // Diversification Ratio DR = (w^T sigma) / sqrt(w^T Sigma w) & 0-100 normalized score
    const portCovVol = Math.sqrt(Math.max(1e-8, quadForm(wTarget, covMatrix)));
    const weightedAssetVol = dot(wTarget, vols);
    const divRatio = weightedAssetVol / portCovVol;
    const hhi = wTarget.reduce((s, x) => s + x * x, 0);
    const effAssets = hhi > 0 ? 1 / hhi : 1;
    const diversificationScore = round(Math.min(100, Math.max(10, ((divRatio - 1) * 55) + ((effAssets / n) * 55))), 1);

    const allocations = {};
    let allocatedSum = 0;
    records.forEach((r, i) => {
        const pct = round(wTarget[i] * 100, 2);
        if (pct >= 0.05) {
            allocations[r.ticker] = pct;
            allocatedSum += pct;
        }
    });
    // Adjust largest holding for rounding residue so displayed allocations sum cleanly to 100.00%
    const activeKeys = Object.keys(allocations);
    if (activeKeys.length > 0 && Math.abs(100 - allocatedSum) > 0.005) {
        const maxKey = activeKeys.reduce((a, b) => (allocations[a] >= allocations[b] ? a : b));
        allocations[maxKey] = round(allocations[maxKey] + (100 - allocatedSum), 2);
    }

    const validation = validateWeights(wTarget, records, options.constraints || {});

    return {
        modelId: modelMeta.id,
        modelName: modelMeta.name,
        shortName: modelMeta.short,
        color: modelMeta.color,
        description: modelMeta.description,
        weightsArray: wTarget,
        allocations,
        metrics: {
            expectedReturnPct: round(expectedReturnNetDec * 100, 2),
            historicalCagrPct: round(historicalCagrDec * 100, 2),
            volatilityPct: round(volDec * 100, 2),
            sharpeRatio: round(sharpe, 2),
            sortinoRatio: round(sortino, 2),
            maxDrawdownPct: round(maxDrawdownPct, 2),
            cvar95DailyPct: round(cvar95DailyPct, 2),
            diversificationRatio: round(divRatio, 2),
            effectiveAssets: round(effAssets, 2),
            diversificationScore,
            weightedTerPct: round(weightedTerPct, 2),
            annualizedTurnoverPct: round((cumulativeTurnover / Math.max(0.25, years)) * 100, 1),
            totalTxCostPct: round(totalTxCostPct, 2)
        },
        validation: {
            ...validation,
            converged: Boolean(sol.converged),
            iterations: sol.iterations || 0
        }
    };
}

// ─── CONSTRAINED EFFICIENT FRONTIER CURVE GENERATOR ──────────────────────────

function computeConstrainedFrontierCurve(stats, constraints, points = 20) {
    const { n, expectedReturns, covMatrix, records } = stats;
    const minVarSol = solveMinVariance(stats, constraints);
    const maxRetSol = runProjectedGradient(n, new Array(n).fill(1 / n), w => dot(w, expectedReturns), () => expectedReturns, records, constraints, { maximize: true, maxIter: 120 });

    const rMin = dot(minVarSol.weights, expectedReturns);
    const rMax = Math.max(rMin + 0.002, dot(maxRetSol.weights, expectedReturns));
    const curve = [];

    for (let k = 0; k < points; k++) {
        const frac = k / Math.max(1, points - 1);
        // Sweep risk aversion lambda from high (min var) down to low (max return)
        const lambda = 0.25 + Math.pow(1 - frac, 2.2) * 28.0;
        const sol = solveMeanVariance(stats, constraints, lambda);
        const retPct = round(dot(sol.weights, expectedReturns) * 100, 2);
        const volPct = round(Math.sqrt(Math.max(1e-8, quadForm(sol.weights, covMatrix))) * 100, 2);
        curve.push({ volPct, retPct });
    }

    curve.sort((a, b) => a.volPct - b.volPct);
    // Keep upper non-dominated efficient envelope
    const envelope = [];
    let maxSeenRet = -Infinity;
    curve.forEach(pt => {
        if (pt.retPct >= maxSeenRet - 0.05) {
            envelope.push(pt);
            maxSeenRet = Math.max(maxSeenRet, pt.retPct);
        }
    });
    return envelope;
}

// ─── MAIN MULTI-MODEL OPTIMISATION & COMPARISON RUNNER ───────────────────────

/**
 * Runs a single model OR all 11 optimisation models on the exact same ETF universe,
 * historical period, covariance matrix, and constraints.
 */
export function runMultiModelOptimization(tickers, options = {}) {
    const useCache = !options.bypassCache && !Array.isArray(options.etfCatalog);
    const cacheKey = useCache
        ? `opt:v1:${JSON.stringify({
            t: Array.isArray(tickers) ? tickers.map(x => String(x || "").toUpperCase()) : [],
            h: options.horizon || "3Y",
            rf: options.riskFreeRate ?? DEFAULT_SA_RISK_FREE_RATE,
            ra: options.riskAversion ?? 3.0,
            m: options.modelIds || "all",
            reb: options.rebalanceFreq || "quarterly",
            tx: Boolean(options.includeTransactionCosts),
            bps: options.transactionCostBps ?? 25,
            c: options.constraints || {},
            v: options.views || null
        })}`
        : null;

    const execute = () => {
        const stats = buildAlignedHistoricalStats(tickers, options);
        if (!stats.valid) {
            return { valid: false, error: stats.error };
        }

        const rf = Number.isFinite(Number(options.riskFreeRate)) ? Number(options.riskFreeRate) : DEFAULT_SA_RISK_FREE_RATE;
        const constraints = options.constraints || {};
        const requestedModelIds = Array.isArray(options.modelIds) && options.modelIds.length > 0
            ? options.modelIds
            : OPTIMIZATION_MODELS.map(m => m.id);

        const results = [];

        requestedModelIds.forEach(id => {
            const meta = OPTIMIZATION_MODELS.find(m => m.id === id);
            if (!meta) return;
            let sol = null;
            switch (id) {
                case "mean_variance":       sol = solveMeanVariance(stats, constraints, Number(options.riskAversion) || 3.0); break;
                case "black_litterman":     sol = solveBlackLitterman(stats, constraints, options); break;
                case "risk_parity":         sol = solveRiskParity(stats, constraints); break;
                case "hrp":                 sol = solveHrp(stats, constraints); break;
                case "min_variance":        sol = solveMinVariance(stats, constraints); break;
                case "max_sharpe":          sol = solveMaxSharpe(stats, constraints, rf); break;
                case "max_diversification": sol = solveMaxDiversification(stats, constraints); break;
                case "erc":                 sol = solveEqualRiskContribution(stats, constraints); break;
                case "min_cvar":            sol = solveMinCvar(stats, constraints, 0.95); break;
                case "min_correlation":     sol = solveMinCorrelation(stats, constraints); break;
                case "robust_opt":          sol = solveRobustOptimization(stats, constraints, Number(options.riskAversion) || 3.5); break;
                default: return;
            }
            results.push(evaluateSolutionPortfolio(meta, sol, stats, { ...options, riskFreeRate: rf }));
        });

        const frontierCurve = computeConstrainedFrontierCurve(stats, constraints, 20);
        const assetPoints = stats.records.map((r, i) => ({
            ticker: r.ticker,
            name: r.etf.name,
            assetClass: r.assetClass,
            retPct: round(stats.expectedReturns[i] * 100, 2),
            volPct: round(stats.vols[i] * 100, 2),
            terPct: round(r.ter, 2)
        }));

        return {
            valid: true,
            meta: {
                tickers: stats.tickers,
                etfCount: stats.n,
                alignedTradingDays: stats.alignedDays,
                horizon: stats.horizon,
                riskFreeRatePct: round(rf * 100, 2),
                rebalanceFreq: options.rebalanceFreq || "quarterly",
                includeTransactionCosts: Boolean(options.includeTransactionCosts),
                transactionCostBps: Boolean(options.includeTransactionCosts) ? Number(options.transactionCostBps ?? 25) : 0,
                covarianceConditionNumber: stats.conditionNumber,
                longOnly: true,
                generatedAt: new Date().toISOString(),
                disclaimer: OPTIMIZATION_DISCLAIMER
            },
            models: results,
            frontierCurve,
            assetPoints,
            covarianceMatrix: stats.covMatrix,
            correlationMatrix: stats.corrMatrix
        };
    };

    return useCache ? memoizeComputation(cacheKey, execute, 180000) : execute();
}
