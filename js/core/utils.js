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

// ─── YTD Return Calculator ─────────────────────────────────────────────────
/**
 * Calculates the year-to-date price return for a given ETF object.
 * @param {{ history: number[], historyDates: string[] }} etf
 * @returns {number|null} YTD return as a percentage, or null if insufficient data
 */
export function calculateYtdReturn(etf) {
    if (!etf || !etf.history || etf.history.length === 0) {
        return null;
    }
    const latestPrice = etf.history[etf.history.length - 1];

    if (etf.historyDates && etf.historyDates.length > 0) {
        const latestDate = etf.historyDates[etf.historyDates.length - 1];
        if (latestDate) {
            const latestYear = latestDate.split('-')[0];
            const startOfYearStr = `${latestYear}-01-01`;
            const startIdx = etf.historyDates.findIndex(date => date >= startOfYearStr);
            if (startIdx !== -1 && startIdx < etf.history.length) {
                const baselinePrice = etf.history[startIdx];
                if (baselinePrice && baselinePrice > 0) {
                    return parseFloat(((latestPrice - baselinePrice) / baselinePrice * 100).toFixed(2));
                }
            }
        }
    }

    // Fallback: estimate YTD trading days (~170 trading days elapsed by September)
    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);
    const ytdTradingDays = Math.round((now - startOfYear) / (1000 * 60 * 60 * 24) * 5 / 7);
    const lookback = Math.min(etf.history.length - 1, ytdTradingDays);
    if (lookback > 0) {
        const baselinePrice = etf.history[etf.history.length - 1 - lookback];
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
