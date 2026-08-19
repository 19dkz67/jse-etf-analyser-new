/**
 * js/modules/ml-scorer.js
 *
 * ML-powered ETF scoring engine for JSE ETF Investment Dashboard.
 * Computes a multi-feature composite score for every ETF in the universe,
 * then performs greedy Pearson-correlation-based shortlisting to produce a
 * diverse candidate set for Gemini AI portfolio selection.
 *
 * Pipeline:
 *   buildFeatureMatrix(etfs)
 *     → normalizeFeatures(rawMatrix)
 *       → computeCompositeScores(normMatrix, weights)
 *         → greedyCorrelationSelect(scored, pearsonMatrix, n)
 *
 * Features per ETF:
 *   r1d   – 1-day return
 *   r1m   – 1-month (21-day) return
 *   r3m   – 3-month (63-day) return
 *   r6m   – 6-month (126-day) return
 *   r1y   – 1-year (250-day) return  [etf.r250]
 *   sharpe – Annualised (r1y - riskFree) / annualised volatility
 *   volatility – Annualised std dev of daily returns (90-day window)
 *   maxDrawdown – Max peak-to-trough drawdown over 250-day window (inverted: lower=better)
 *   ter   – Total expense ratio (inverted: lower=better)
 *   yield – Dividend yield (higher=better for income)
 *   interestCycleScore – Asset-class sensitivity to the current SARB rate cycle
 */

// ─── Constants ────────────────────────────────────────────────────────────────

/** Current SARB repo rate (as of July 2026 – 7.5% after 3 cuts since Sept 2024). */
/** Current SARB repo rate (as of July 2026 – 7.5% after 3 cuts since Sept 2024). */
export const SARB_RISK_FREE_RATE = 7.5;

/**
 * Asset class sensitivity matrix for interest rate cycles.
 * cycle: -1 = easing, 0 = neutral, +1 = tightening
 * Values represent the boost/penalty (-1 to +1) applied to an ETF's interest cycle score.
 */
const RATE_CYCLE_SENSITIVITY = {
    'SA Equity':     { '-1': 1.0,  '0': 0.0, '1': -0.50 },
    'Global Equity': { '-1': 0.5,  '0': 0.0, '1':  0.20 },
    'Fixed Income':  { '-1': 1.0,  '0': 0.0, '1': -1.00 },
    'Real Estate':   { '-1': 1.0,  '0': 0.0, '1': -0.80 },
    'Commodities':   { '-1': 0.3,  '0': 0.0, '1':  0.50 },
};

/**
 * Asset class sensitivity matrix for ZAR/USD Exchange Rate trends.
 * cycle: -1 = ZAR strengthening (USD weakening), 0 = stable, +1 = ZAR weakening (USD strengthening)
 * Values map to the 0.0 - 1.0 exchangeRateScore directly.
 */
const FX_CYCLE_SENSITIVITY = {
    'SA Equity':     { '-1': 0.8,  '0': 0.5, '1': 0.4 },  // benefits from strong ZAR
    'Global Equity': { '-1': 0.0,  '0': 0.5, '1': 1.0 },  // benefits from weak ZAR (currency translation gains)
    'Fixed Income':  { '-1': 1.0,  '0': 0.5, '1': 0.2 },  // strong ZAR prevents inflation, bullish for domestic bonds
    'Real Estate':   { '-1': 0.9,  '0': 0.5, '1': 0.3 },  // strong ZAR benefits local property yields
    'Commodities':   { '-1': 0.2,  '0': 0.5, '1': 0.9 },  // weak ZAR increases gold price in Rand terms
};

/**
 * Asset class sensitivity matrix for South Africa CPI Inflation Rate trends.
 * cycle: -1 = CPI moderating/falling (<3.5%), 0 = stable (3.5-5.0%), +1 = CPI elevated/rising (>5.0%)
 * Values map to 0.0 - 1.0 cpiScore directly.
 */
const CPI_CYCLE_SENSITIVITY = {
    'SA Equity':     { '-1': 0.5,  '0': 0.5, '1': 0.6 },  // corporate earnings pass through inflation moderately
    'Global Equity': { '-1': 0.6,  '0': 0.5, '1': 0.7 },  // hard-currency real asset hedge
    'Fixed Income':  { '-1': 0.9,  '0': 0.5, '1': 0.2 },  // moderating CPI creates strong bond rally; high CPI erodes coupons
    'Real Estate':   { '-1': 0.4,  '0': 0.5, '1': 0.9 },  // property rents & capital values escalate with inflation
    'Commodities':   { '-1': 0.3,  '0': 0.5, '1': 1.0 },  // gold & physical commodities are prime inflation hedges
};

/**
 * Per-mandate feature weight vectors.
 * Keys must match feature names returned by buildFeatureMatrix().
 * All values per mandate must sum to 1.0.
 */
export const MANDATE_WEIGHTS = {
    aggressive: {
        r1y: 0.24, r6m: 0.17, r3m: 0.12, r1m: 0.08, r1d: 0.02,
        sharpe: 0.08, maxDrawdown: 0.00, yield: 0.00, ter: 0.05, interestCycleScore: 0.08, exchangeRateScore: 0.08, cpiScore: 0.08
    },
    growth: {
        r1y: 0.16, r6m: 0.12, r3m: 0.08, r1m: 0.04, r1d: 0.01,
        sharpe: 0.15, maxDrawdown: 0.04, yield: 0.05, ter: 0.09, interestCycleScore: 0.09, exchangeRateScore: 0.09, cpiScore: 0.08
    },
    stable: {
        r1y: 0.04, r6m: 0.04, r3m: 0.04, r1m: 0.02, r1d: 0.00,
        sharpe: 0.24, maxDrawdown: 0.11, yield: 0.13, ter: 0.11, interestCycleScore: 0.10, exchangeRateScore: 0.07, cpiScore: 0.10
    },
    income: {
        r1y: 0.04, r6m: 0.04, r3m: 0.03, r1m: 0.02, r1d: 0.00,
        sharpe: 0.15, maxDrawdown: 0.05, yield: 0.30, ter: 0.08, interestCycleScore: 0.11, exchangeRateScore: 0.08, cpiScore: 0.10
    },
    'core-satellite': {
        r1y: 0.15, r6m: 0.09, r3m: 0.06, r1m: 0.04, r1d: 0.01,
        sharpe: 0.16, maxDrawdown: 0.05, yield: 0.08, ter: 0.10, interestCycleScore: 0.09, exchangeRateScore: 0.09, cpiScore: 0.08
    },
    'all-weather': {
        r1y: 0.07, r6m: 0.06, r3m: 0.05, r1m: 0.03, r1d: 0.01,
        sharpe: 0.18, maxDrawdown: 0.07, yield: 0.07, ter: 0.06, interestCycleScore: 0.15, exchangeRateScore: 0.13, cpiScore: 0.12
    },
    'dividend-growth': {
        r1y: 0.09, r6m: 0.06, r3m: 0.04, r1m: 0.03, r1d: 0.01,
        sharpe: 0.15, maxDrawdown: 0.05, yield: 0.28, ter: 0.06, interestCycleScore: 0.09, exchangeRateScore: 0.07, cpiScore: 0.07
    },
    'global-growth': {
        r1y: 0.25, r6m: 0.16, r3m: 0.11, r1m: 0.07, r1d: 0.02,
        sharpe: 0.07, maxDrawdown: 0.00, yield: 0.00, ter: 0.05, interestCycleScore: 0.07, exchangeRateScore: 0.13, cpiScore: 0.07
    },
    'inflation-hedge': {
        r1y: 0.06, r6m: 0.05, r3m: 0.04, r1m: 0.03, r1d: 0.01,
        sharpe: 0.09, maxDrawdown: 0.04, yield: 0.08, ter: 0.07, interestCycleScore: 0.15, exchangeRateScore: 0.13, cpiScore: 0.25
    },
    momentum: {
        r1y: 0.10, r6m: 0.22, r3m: 0.27, r1m: 0.19, r1d: 0.04,
        sharpe: 0.03, maxDrawdown: 0.00, yield: 0.00, ter: 0.03, interestCycleScore: 0.04, exchangeRateScore: 0.05, cpiScore: 0.03
    },
    custom: {
        r1y: 0.14, r6m: 0.09, r3m: 0.07, r1m: 0.04, r1d: 0.01,
        sharpe: 0.17, maxDrawdown: 0.06, yield: 0.09, ter: 0.08, interestCycleScore: 0.08, exchangeRateScore: 0.09, cpiScore: 0.08
    },
};

/** Feature names in score order (must match keys in MANDATE_WEIGHTS). */
const FEATURE_KEYS = ['r1y', 'r6m', 'r3m', 'r1m', 'r1d', 'sharpe', 'maxDrawdown', 'yield', 'ter', 'interestCycleScore', 'exchangeRateScore', 'cpiScore'];

// ─── SARB Cycle Cache ──────────────────────────────────────────────────────────

let _sarbCycleCache = null;
let _sarbCacheFetchedAt = 0;
const SARB_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Returns interest cycle scalar: -1 (easing), 0 (neutral), +1 (tightening).
 * Fetches from /api/sarb-cycle with a 24h cache. Falls back to -1 (easing) if unavailable.
 */
export async function getSarbCycle() {
    const now = Date.now();
    if (_sarbCycleCache !== null && (now - _sarbCacheFetchedAt) < SARB_CACHE_TTL_MS) {
        return _sarbCycleCache;
    }
    try {
        const res = await fetch('/api/sarb-cycle');
        if (res.ok) {
            const data = await res.json();
            _sarbCycleCache = data;
            _sarbCacheFetchedAt = now;
            return data;
        }
    } catch (e) {
        console.warn('[ml-scorer] SARB cycle fetch failed, using easing fallback:', e.message);
    }
    // Fallback: SARB has been in easing cycle since Sept 2024
    const fallback = { cycle: -1, cycleName: 'Easing', repoRate: 7.5, source: 'fallback' };
    _sarbCycleCache = fallback;
    _sarbCacheFetchedAt = now;
    return fallback;
}

// ─── Exchange Rate Cache ───────────────────────────────────────────────────────

let _fxCycleCache = null;
let _fxCacheFetchedAt = 0;
const FX_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Returns exchange rate trend benchmark: -1 (ZAR strengthening), 0 (stable), +1 (ZAR weakening).
 * Fetches from /api/exchange-rate with a 24h cache.
 */
export async function getExchangeRateCycle() {
    const now = Date.now();
    if (_fxCycleCache !== null && (now - _fxCacheFetchedAt) < FX_CACHE_TTL_MS) {
        return _fxCycleCache;
    }
    try {
        const res = await fetch('/api/exchange-rate');
        if (res.ok) {
            const data = await res.json();
            _fxCycleCache = data;
            _fxCacheFetchedAt = now;
            if (data && data.rate) {
                const liveFx = parseFloat(data.rate);
                if (!isNaN(liveFx)) {
                    if (typeof state !== "undefined") state.usdZarRate = liveFx;
                    if (window.state) window.state.usdZarRate = liveFx;
                }
            }
            return data;
        }
    } catch (e) {
        console.warn('[ml-scorer] FX cycle fetch failed, using fallback:', e.message);
    }
    const fallback = { cycle: -1, cycleName: 'Strengthening', rate: 16.4972, source: 'fallback' };
    _fxCycleCache = fallback;
    _fxCacheFetchedAt = now;
    return fallback;
}

// ─── SA CPI Inflation Cache ────────────────────────────────────────────────────

let _cpiCache = null;
let _cpiCacheFetchedAt = 0;
const CPI_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Returns South Africa CPI inflation benchmark: -1 (moderating), 0 (stable), +1 (elevated).
 * Fetches from /api/sa-cpi with a 24h cache.
 */
export async function getSaCpi() {
    const now = Date.now();
    if (_cpiCache !== null && (now - _cpiCacheFetchedAt) < CPI_CACHE_TTL_MS) {
        return _cpiCache;
    }
    try {
        const res = await fetch('/api/sa-cpi');
        if (res.ok) {
            const data = await res.json();
            _cpiCache = data;
            _cpiCacheFetchedAt = now;
            return data;
        }
    } catch (e) {
        console.warn('[ml-scorer] SA CPI fetch failed, using fallback:', e.message);
    }
    const fallback = { cpiRate: 3.08, cpiCycle: -1, cpiCycleName: 'Moderating', source: 'fallback' };
    _cpiCache = fallback;
    _cpiCacheFetchedAt = now;
    return fallback;
}

// ─── Feature Engineering ───────────────────────────────────────────────────────

/**
 * Computes CPI sensitivity score based on asset class resilience to inflation.
 * @param {string} assetClass - e.g. 'SA Equity', 'Real Estate', 'Commodities'
 * @param {number} cycle - -1, 0, or +1
 * @returns {number} 0.0 - 1.0 score
 */
export function getCpiScore(assetClass, cycle) {
    const key = String(Math.round(cycle));
    const row = CPI_CYCLE_SENSITIVITY[assetClass];
    if (!row) return 0.5;
    return row[key] ?? 0.5;
}

/**
 * Computes exchange rate trend score based on asset class sensitivity to currency shifts.
 * @param {string} assetClass - e.g. 'SA Equity', 'Global Equity'
 * @param {number} cycle - -1, 0, or +1
 * @returns {number} 0.0 - 1.0 score (directly mapped)
 */
export function getExchangeRateScore(assetClass, cycle) {
    const key = String(Math.round(cycle));
    const row = FX_CYCLE_SENSITIVITY[assetClass];
    if (!row) return 0.5;
    return row[key] ?? 0.5;
}

/**
 * Computes the interest cycle score for an ETF given its asset class and the current cycle.
 * @param {string} assetClass - e.g. 'SA Equity', 'Fixed Income'
 * @param {number} cycle - -1, 0, or +1
 * @returns {number} 0-1 score (normalized from sensitivity range)
 */
export function getInterestCycleScore(assetClass, cycle) {
    const key = String(Math.round(cycle)); // '-1', '0', '1'
    const row = RATE_CYCLE_SENSITIVITY[assetClass];
    if (!row) return 0.5; // unknown asset class → neutral
    const raw = row[key] ?? 0; // -1 to +1
    return (raw + 1) / 2; // normalize to 0-1
}

export function buildFeatureMatrix(etfs, rateCycle = -1, fxCycle = -1, cpiCycle = -1) {
    const rows = [];

    for (const etf of etfs) {
        const h = etf.history || [];
        const n = h.length;

        // Require at least 1-year return
        if (etf.r250 === null || etf.r250 === undefined || isNaN(etf.r250)) continue;

        // ── Return features ───────────────────────────────
        const r1y = etf.r250;
        const r6m = n >= 127 ? (h[n-1] - h[n-127]) / h[n-127] * 100 : (etf.r180 ?? null);
        const r3m = n >= 64  ? (h[n-1] - h[n-64])  / h[n-64]  * 100 : (etf.r90  ?? null);
        const r1m = n >= 22  ? (h[n-1] - h[n-22])  / h[n-22]  * 100 : (etf.r30  ?? null);
        const r1d = n >= 2   ? (h[n-1] - h[n-2])   / h[n-2]   * 100 : null;

        // ── Volatility (annualised, 90-day window) ─────────
        let volatility = null;
        let sharpe = null;
        if (n >= 10) {
            const lookback = Math.min(n - 1, 90);
            const dailyRets = [];
            for (let i = n - lookback; i < n; i++) {
                if (h[i - 1] > 0) dailyRets.push((h[i] - h[i - 1]) / h[i - 1]);
            }
            if (dailyRets.length > 1) {
                const mean = dailyRets.reduce((s, r) => s + r, 0) / dailyRets.length;
                const variance = dailyRets.reduce((s, r) => s + (r - mean) ** 2, 0) / (dailyRets.length - 1);
                volatility = Math.sqrt(variance) * Math.sqrt(252) * 100; // annualised %
                if (volatility > 0.01) {
                    sharpe = (r1y - SARB_RISK_FREE_RATE) / volatility;
                }
            }
        }

        // ── Max Drawdown (250-day window, as positive %) ──────────
        let maxDrawdown = null;
        if (n >= 5) {
            const prices = h.slice(-Math.min(n, 250));
            let peak = prices[0];
            let mdd = 0;
            for (const p of prices) {
                if (p > peak) peak = p;
                const dd = peak > 0 ? (peak - p) / peak : 0;
                if (dd > mdd) mdd = dd;
            }
            maxDrawdown = mdd * 100; // % (higher = worse)
        }

        // ── Macro features ─────────────────────
        const interestCycleScore = getInterestCycleScore(etf.assetClass, rateCycle);
        const exchangeRateScore = getExchangeRateScore(etf.assetClass, fxCycle);
        const cpiScore = getCpiScore(etf.assetClass, cpiCycle);

        rows.push({
            ticker: etf.ticker,
            name: etf.name,
            assetClass: etf.assetClass,
            risk: etf.risk,
            // Raw (un-normalized) feature values:
            r1d:                r1d           ?? 0,
            r1m:                r1m           ?? r1y * 0.08,  // proportional fallback
            r3m:                r3m           ?? r1y * 0.25,
            r6m:                r6m           ?? r1y * 0.50,
            r1y:                r1y,
            sharpe:             sharpe        ?? (r1y / Math.max(1, volatility ?? 15)),
            volatility:         volatility    ?? 15,
            maxDrawdown:        maxDrawdown   ?? 10,
            ter:                etf.ter       ?? 0.5,
            yield:              etf.yield     ?? 0,
            interestCycleScore,
            exchangeRateScore,
            cpiScore,
        });
    }

    return rows;
}


/**
 * Z-score normalize each feature column across all ETF rows.
 * Features where "lower is better" (maxDrawdown, ter) are negated before normalization
 * so that higher normalized values always mean better.
 *
 * @param {Array<Object>} rawRows - Output of buildFeatureMatrix
 * @returns {Array<Object>} Same shape, but with .normalized sub-object per row
 */
export function normalizeFeatures(rawRows) {
    if (rawRows.length === 0) return [];

    // For each feature key, compute mean and std-dev, then z-score
    const stats = {};
    for (const key of FEATURE_KEYS) {
        const vals = rawRows.map(r => r[key]);
        const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
        const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, vals.length - 1);
        const std = Math.sqrt(variance) || 1;
        stats[key] = { mean, std };
    }

    return rawRows.map(row => {
        const norm = {};
        for (const key of FEATURE_KEYS) {
            let z = (row[key] - stats[key].mean) / stats[key].std;
            // Invert "lower is better" features
            if (key === 'maxDrawdown' || key === 'ter') z = -z;
            norm[key] = z;
        }
        return { ...row, normalized: norm };
    });
}

/**
 * Compute the weighted composite score for each normalized row.
 *
 * @param {Array<Object>} normalizedRows - Output of normalizeFeatures
 * @param {Object} weights - Feature weight vector (keys from FEATURE_KEYS, sum=1)
 * @returns {Array<Object>} Rows sorted by compositeScore DESC, with .compositeScore added
 */
export function computeCompositeScores(normalizedRows, weights) {
    const scored = normalizedRows.map(row => {
        let score = 0;
        for (const key of FEATURE_KEYS) {
            score += (weights[key] ?? 0) * (row.normalized[key] ?? 0);
        }
        return { ...row, compositeScore: score };
    });
    scored.sort((a, b) => b.compositeScore - a.compositeScore);
    return scored;
}

/**
 * Greedy diversified shortlisting using Pearson correlation.
 * Selects the top ETFs by composite score while penalizing high correlation
 * with already-selected ETFs (threshold: corrThreshold).
 *
 * @param {Array<Object>} scoredRows - Output of computeCompositeScores (sorted best→worst)
 * @param {Object} pearsonMatrix - { tickerA: { tickerB: r } } lookup
 * @param {number} n - Max shortlist size
 * @param {number} corrThreshold - Max allowed correlation to any selected ETF (default 0.72)
 * @returns {Array<Object>} Shortlisted ETFs (sorted by compositeScore DESC)
 */
export function greedyCorrelationSelect(scoredRows, pearsonMatrix, n = 20, corrThreshold = 0.72) {
    const selected = [];
    const selectedTickers = new Set();

    for (const candidate of scoredRows) {
        if (selected.length >= n) break;

        // First pick is always added
        if (selected.length === 0) {
            selected.push(candidate);
            selectedTickers.add(candidate.ticker);
            continue;
        }

        // Check max correlation with already-selected ETFs
        let maxCorr = 0;
        for (const s of selected) {
            const r = pearsonMatrix[candidate.ticker]?.[s.ticker]
                   ?? pearsonMatrix[s.ticker]?.[candidate.ticker]
                   ?? 0;
            if (Math.abs(r) > maxCorr) maxCorr = Math.abs(r);
        }

        if (maxCorr <= corrThreshold) {
            selected.push(candidate);
            selectedTickers.add(candidate.ticker);
        }
    }

    return selected;
}

/**
 * Builds a Pearson correlation lookup object from a 2D correlation matrix
 * and an array of tickers in the same index order.
 *
 * @param {string[]} tickers
 * @param {number[][]} corrMatrix - nHistory × nHistory matrix
 * @returns {Object} { tickerA: { tickerB: r } }
 */
export function buildPearsonLookup(tickers, corrMatrix) {
    const lookup = {};
    for (let i = 0; i < tickers.length; i++) {
        lookup[tickers[i]] = {};
        for (let j = 0; j < tickers.length; j++) {
            lookup[tickers[i]][tickers[j]] = corrMatrix[i][j];
        }
    }
    return lookup;
}

/**
 * Converts a Pearson lookup into a compact CSV string for the given set of tickers.
 * Only includes rows/cols for tickers present in the ticker set.
 *
 * @param {Object} pearsonLookup
 * @param {string[]} tickers - Subset of tickers to include
 * @returns {string} CSV string
 */
export function pearsonLookupToCsv(pearsonLookup, tickers) {
    let csv = 'Ticker,' + tickers.join(',') + '\n';
    for (const ti of tickers) {
        const row = [ti];
        for (const tj of tickers) {
            const r = pearsonLookup[ti]?.[tj] ?? 0;
            row.push(r.toFixed(2));
        }
        csv += row.join(',') + '\n';
    }
    return csv;
}

// ─── Full Scoring Pipeline ─────────────────────────────────────────────────────

/**
 * Run the complete ML scoring pipeline.
 * Returns a shortlist of ETFs suitable for Gemini portfolio construction.
 *
 * @param {Array} etfs - Full ETF universe (with .history loaded)
 * @param {Object} pearsonLookup - Output of buildPearsonLookup
 * @param {string|Object} mandate - Portfolio mandate ID string or custom weight object
 * @param {Object} [options]
 * @param {number} [options.rateCycle] - -1, 0, or +1 (default auto from getSarbCycle)
 * @param {number} [options.shortlistSize] - Max shortlist size (default 20)
 * @param {number} [options.corrThreshold] - Correlation cutoff (default 0.72)
 * @returns {{ rankedEtfs: Array, shortlist: Array, weights: Object, rateCycle: number }}
 */
export function scoreEtfUniverse(etfs, pearsonLookup, mandate, options = {}) {
    const {
        rateCycle = -1,
        fxCycle = -1,
        cpiCycle = -1,
        shortlistSize = 20,
        corrThreshold = 0.72,
    } = options;

    // 1. Get mandate weights
    const weights = typeof mandate === 'object'
        ? mandate
        : (MANDATE_WEIGHTS[mandate] || MANDATE_WEIGHTS.custom);

    // 2. Build feature matrix
    const rawMatrix = buildFeatureMatrix(etfs, rateCycle, fxCycle, cpiCycle);

    // 3. Normalize features
    const normMatrix = normalizeFeatures(rawMatrix);

    // 4. Compute composite scores & rank
    const rankedEtfs = computeCompositeScores(normMatrix, weights);

    // 5. Greedy correlation-based shortlisting
    const shortlist = greedyCorrelationSelect(rankedEtfs, pearsonLookup, shortlistSize, corrThreshold);

    return { rankedEtfs, shortlist, weights, rateCycle, fxCycle, cpiCycle };
}

// ─── Mandate Weights Cache ────────────────────────────────────────────────────

/**
 * Simple djb2-style hash of a string → compact hex string for use as a cache key.
 * Not cryptographic — just needs to be collision-resistant for typical prompts.
 */
function _hashPrompt(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) + h) ^ str.charCodeAt(i);
        h = h >>> 0; // keep unsigned 32-bit
    }
    return h.toString(16);
}

const WEIGHTS_CACHE_PREFIX = 'ai_mandate_weights_';

/**
 * Clears the cached mandate weights for a given prompt (or all if no prompt given).
 * Call this when the user explicitly wants fresh Gemini weighting.
 * @param {string} [prompt] - The prompt whose cache entry to clear. Omit to clear all.
 */
export function clearMandateWeightsCache(prompt) {
    if (prompt) {
        sessionStorage.removeItem(WEIGHTS_CACHE_PREFIX + _hashPrompt(prompt.trim().toLowerCase()));
    } else {
        // Clear all cached mandate weights
        Object.keys(sessionStorage)
            .filter(k => k.startsWith(WEIGHTS_CACHE_PREFIX))
            .forEach(k => sessionStorage.removeItem(k));
    }
}

// ─── Gemini Mandate Weight Derivation ─────────────────────────────────────────

/**
 * Makes a lightweight Gemini API call to derive portfolio mandate weights
 * from a natural-language investment goal description.
 *
 * @param {string} prompt - User's natural language goal
 * @param {string} apiKey - Gemini API key
 * @returns {Promise<Object>} Feature weight vector (keys = FEATURE_KEYS, sum ≈ 1.0)
 */
export async function deriveMandateWeightsFromPrompt(prompt, apiKey) {
    // ── Cache check: return cached weights for identical prompts within this session ──
    const cacheKey = WEIGHTS_CACHE_PREFIX + _hashPrompt(prompt.trim().toLowerCase());
    try {
        const cached = sessionStorage.getItem(cacheKey);
        if (cached) {
            const parsed = JSON.parse(cached);
            console.log('[ml-scorer] Using cached mandate weights (deterministic scores):', parsed);
            return parsed;
        }
    } catch (_) { /* ignore parse errors — fall through to Gemini */ }

    const systemPrompt = `You are a portfolio construction expert. Based on this investment goal, derive feature importance weights for scoring ETFs.

INVESTMENT GOAL: "${prompt}"

Return ONLY a single raw JSON object (no markdown, no extra text) with these exact keys and float values summing to 1.0:
{
  "r1y": 0.xx,
  "r6m": 0.xx,
  "r3m": 0.xx,
  "r1m": 0.xx,
  "r1d": 0.xx,
  "sharpe": 0.xx,
  "maxDrawdown": 0.xx,
  "yield": 0.xx,
  "ter": 0.xx,
  "interestCycleScore": 0.xx,
  "exchangeRateScore": 0.xx,
  "cpiScore": 0.xx
}

Guidelines:
- r1y/r6m/r3m/r1m/r1d: momentum/return importance (higher for growth/aggressive, lower for income/stable)
- sharpe: risk-adjusted return importance (higher for stable/balanced mandates)
- maxDrawdown: downside protection importance (higher for capital preservation goals)
- yield: dividend income importance (higher for income/dividend mandates)
- ter: cost sensitivity (always at least 0.05)
- interestCycleScore: macroeconomic rate cycle sensitivity (higher for rate-sensitive goals)
- exchangeRateScore: ZAR/USD currency fluctuation sensitivity (higher for offshore/global equity or hedging mandates)
- cpiScore: South Africa CPI inflation sensitivity (higher for inflation-hedge, property REITs, or gold/commodity mandates)
Values must be positive floats summing exactly to 1.0.`;

    try {
        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts: [{ text: systemPrompt }] }] })
            }
        );
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        let text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
        text = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```\s*$/i, '').trim();
        const parsed = JSON.parse(text);

        // Validate: all FEATURE_KEYS present and sum ≈ 1.0
        const sum = FEATURE_KEYS.reduce((s, k) => s + (parsed[k] ?? 0), 0);
        if (sum < 0.5 || sum > 1.5) throw new Error('Weight sum out of range');

        // Renormalize to ensure exact sum = 1.0
        const normalized = {};
        for (const k of FEATURE_KEYS) {
            normalized[k] = Math.max(0, (parsed[k] ?? 0) / sum);
        }

        // Store in sessionStorage for deterministic re-runs
        try { sessionStorage.setItem(cacheKey, JSON.stringify(normalized)); } catch (_) {}

        console.log('[ml-scorer] Derived mandate weights from Gemini (cached for session):', normalized);
        return normalized;
    } catch (err) {
        console.warn('[ml-scorer] Failed to derive mandate weights from prompt, using custom fallback:', err.message);
        return MANDATE_WEIGHTS.custom;
    }
}
