/**
 * js/core/utils.js
 * Pure utility functions with zero dependencies.
 * Safe to import from any module without circular-dependency risk.
 */

import { state } from './state.js';

// ─── Price Outlier Filter ───────────────────────────────────────────────────
/**
 * Removes anomalous price data points (e.g. currency-scale flips causing 99% drops)
 * using a rolling-median filter (window=5) with linear interpolation for nulled values.
 * @param {number[]} prices
 * @returns {number[]}
 */
export function filterPriceOutliers(prices) {
    if (!prices || prices.length < 5) return prices;
    const result = prices.slice();
    const windowSize = 5;
    for (let i = 0; i < result.length; i++) {
        const start = Math.max(0, i - Math.floor(windowSize / 2));
        const end = Math.min(result.length - 1, i + Math.floor(windowSize / 2));
        const slice = result.slice(start, end + 1).slice().sort((a, b) => a - b);
        const median = slice[Math.floor(slice.length / 2)];
        if (median > 0 && (result[i] > median * 3 || result[i] < median / 3)) {
            result[i] = null;
        }
    }
    // Linear interpolation to fill nulls
    for (let i = 0; i < result.length; i++) {
        if (result[i] === null) {
            let prev = null, next = null;
            for (let j = i - 1; j >= 0; j--) { if (result[j] !== null) { prev = { idx: j, val: result[j] }; break; } }
            for (let j = i + 1; j < result.length; j++) { if (result[j] !== null) { next = { idx: j, val: result[j] }; break; } }
            if (prev && next) {
                result[i] = parseFloat((prev.val + (next.val - prev.val) * (i - prev.idx) / (next.idx - prev.idx)).toFixed(2));
            } else if (prev) {
                result[i] = prev.val;
            } else if (next) {
                result[i] = next.val;
            }
        }
    }
    return result;
}

/**
 * Detects price outliers using a 5-point median window (same logic as filterPriceOutliers).
 * Any outliers are nulled and then linearly interpolated.
 * No network requests are made — outliers are resolved at the database/seeder layer.
 *
 * @param {string} ticker - ETF ticker symbol (e.g. "SYG4IR") [unused, kept for API compat]
 * @param {number[]} prices - Array of raw closing prices
 * @param {string[]} [dates] - Array of date strings corresponding to each price [unused]
 * @returns {Promise<number[]>} Corrected price array
 */
export async function resolveOutliersWithAlphaVantage(ticker, prices, dates) {
    return filterPriceOutliers(prices);
}

// ─── SAST T-1 Calendar Helpers (All Returns Anchored <= Current Date - 1) ──
export function getSastTodayIso(nowDate = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Africa/Johannesburg',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(nowDate);
        const y = parts.find(p => p.type === 'year')?.value;
        const m = parts.find(p => p.type === 'month')?.value;
        const d = parts.find(p => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
    } catch (_) {}
    return nowDate.toISOString().split('T')[0];
}

export function getReturnsCutoffDateIso(nowDate = new Date()) {
    const todayIso = getSastTodayIso(nowDate);
    const [y, m, d] = todayIso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().split('T')[0];
}

/**
 * Slices a parallel (history, historyDates) series so that ONLY settled EOD bars
 * on or before T-1 (current SAST date - 1) are included for return calculations.
 */
export function sliceHistoryToTMinus1(history, historyDates, nowDate = new Date()) {
    if (!Array.isArray(history) || history.length === 0) {
        return { history: [], historyDates: [], cutoffDate: getReturnsCutoffDateIso(nowDate) };
    }
    const cutoffDate = getReturnsCutoffDateIso(nowDate);
    if (!Array.isArray(historyDates) || historyDates.length !== history.length) {
        return { history: [...history], historyDates: Array.isArray(historyDates) ? [...historyDates] : [], cutoffDate };
    }
    const outH = [];
    const outD = [];
    for (let i = 0; i < history.length; i++) {
        const dt = historyDates[i];
        if (!dt || dt <= cutoffDate) {
            outH.push(history[i]);
            outD.push(dt);
        }
    }
    if (outH.length === 0) {
        return { history: [...history], historyDates: [...historyDates], cutoffDate };
    }
    return { history: outH, historyDates: outD, cutoffDate };
}

// ─── YTD Return Calculator (Strictly Anchored on T-1 Settled Close) ────────
/**
 * Calculates the calendar year-to-date price return for a given ETF object using settled EOD bars <= T-1.
 * Baseline is the last settled trading close of the prior calendar year (<= YYYY-1-12-31),
 * matching institutional YTD convention. Falls back to the first trading bar of the year ONLY
 * if the ETF listed in the first week of January (<= YYYY-01-07); mid-year listings return null.
 * @param {{ history: number[], historyDates: string[] }} etf
 * @returns {number|null} YTD return as a percentage, or null if insufficient full-year data
 */
export function calculateYtdReturn(etf) {
    if (!etf || !etf.history || etf.history.length < 2) {
        return null;
    }
    const sliced = sliceHistoryToTMinus1(etf.history, etf.historyDates);
    const hist = sliced.history;
    const dates = sliced.historyDates;
    if (hist.length < 2) return null;
    const latestPrice = hist[hist.length - 1];

    if (dates && dates.length === hist.length) {
        const latestDate = dates[dates.length - 1];
        if (latestDate) {
            const latestYear = Number(String(latestDate).split('-')[0]);
            const priorYearEndStr = `${latestYear - 1}-12-31`;
            const priorYearMinStr = `${latestYear - 1}-12-01`;
            let baselineIdx = -1;
            for (let i = dates.length - 1; i >= 0; i--) {
                const d = dates[i];
                if (d && d <= priorYearEndStr) {
                    if (d >= priorYearMinStr) baselineIdx = i;
                    break;
                }
            }
            // Allow first-week January listing fallback (<= YYYY-01-07)
            if (baselineIdx === -1) {
                const firstYearIdx = dates.findIndex(d => d && d >= `${latestYear}-01-01`);
                if (firstYearIdx !== -1 && dates[firstYearIdx] <= `${latestYear}-01-07`) {
                    baselineIdx = firstYearIdx;
                }
            }
            if (baselineIdx !== -1 && baselineIdx < hist.length - 1) {
                const baselinePrice = hist[baselineIdx];
                if (baselinePrice && baselinePrice > 0) {
                    return parseFloat(((latestPrice - baselinePrice) / baselinePrice * 100).toFixed(2));
                }
            }
            // Mid-year listing (no prior-year close and didn't trade in early January): no full-year YTD
            return null;
        }
    }

    // Fallback when dates array is unavailable: estimate YTD trading days
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const ytdTradingDays = Math.round((now - startOfYear) / (1000 * 60 * 60 * 24) * 5 / 7);
    if (hist.length > ytdTradingDays && ytdTradingDays > 0) {
        const baselinePrice = hist[hist.length - 1 - ytdTradingDays];
        if (baselinePrice && baselinePrice > 0) {
            return parseFloat(((latestPrice - baselinePrice) / baselinePrice * 100).toFixed(2));
        }
    }

    return null;
}

// ─── Trading Date Label Generator ─────────────────────────────────────────
/**
 * Generates an array of trading-day date strings (skipping weekends),
 * working backwards from state.chartAnchorDate.
 * Returns ISO "YYYY-MM-DD" strings for fast arithmetic — avoids toLocaleDateString()
 * which blocks the main thread for ~21 seconds when called 106,500 times.
 * @param {number} count  Number of trading days to generate
 * @param {number} [offset=0]  Optional day offset from the anchor date
 * @returns {string[]} Array of ISO date strings "YYYY-MM-DD", chronological order
 */
export function generateTradingDates(count, offset = 0) {
    const dates = [];
    // Use integer epoch arithmetic — avoids slow locale formatting entirely
    const anchor = new Date(state.chartAnchorDate);
    if (offset > 0) anchor.setDate(anchor.getDate() - offset);
    let ts = anchor.getTime();
    const DAY_MS = 86400000;

    while (dates.length < count) {
        const d = new Date(ts);
        const day = d.getUTCDay();
        if (day !== 0 && day !== 6) {
            // Build YYYY-MM-DD directly — 1000x faster than toLocaleDateString
            const y = d.getUTCFullYear();
            const m = String(d.getUTCMonth() + 1).padStart(2, '0');
            const dd = String(d.getUTCDate()).padStart(2, '0');
            dates.push(`${y}-${m}-${dd}`);
        }
        ts -= DAY_MS;
    }
    return dates.reverse();
}

// ─── Hex → "R,G,B" converter ──────────────────────────────────────────────
/**
 * Converts a 6-digit hex colour to a comma-separated "R,G,B" string
 * suitable for use inside rgba() CSS expressions.
 * @param {string} hex  e.g. "#00f2fe"
 * @returns {string}    e.g. "0,242,254"
 */
export function hexToRgb(hex) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `${r},${g},${b}`;
}

// ─── HTML & URL Sanitization Helpers ──────────────────────────────────────
/**
 * Escapes untrusted text for safe insertion into HTML templates.
 * @param {*} value
 * @returns {string}
 */
export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Validates that a URL uses an http(s) scheme to prevent javascript:/data: XSS.
 * @param {string} url
 * @param {string} [fallback='#']
 * @returns {string}
 */
export function safeHttpUrl(url, fallback = '#') {
    if (!url || typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return escapeHtml(trimmed);
    return fallback;
}
