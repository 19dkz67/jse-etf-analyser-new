/**
 * js/core/db.js
 * Supabase database layer: client singleton, availability checks,
 * and the lazy price-history loader used by all feature modules.
 *
 * Credentials are loaded dynamically from /api/config on startup
 * and injected via initDb(). Hardcoded values below are fallbacks only.
 */

import { state } from './state.js';
import { filterPriceOutliers, calculateYtdReturn } from './utils.js';

// ─── Credentials (populated by initDb) ────────────────────────────────────
let SUPABASE_URL = "https://swkwxeobnxgfhmvjwcmm.supabase.co";
let SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";
let _supabaseClient = null;
let isDbOffline = false;

/**
 * Called once on startup after fetching credentials from /api/config.
 * @param {string} url
 * @param {string} key
 */
export async function initDb(url, key) {
    SUPABASE_URL = url;
    SUPABASE_KEY = key;
    resetSupabaseClient();
    await ensureClient();
}

/** Returns true when Supabase credentials are available and the SDK is loaded. */
export function isDbAvailable() {
    return !isDbOffline && !!(SUPABASE_URL && SUPABASE_KEY && SUPABASE_URL.trim() !== "");
}

/** Eagerly creates the Supabase client during app init. */
export async function ensureClient() {
    if (_supabaseClient) return _supabaseClient;
    if (!isDbAvailable()) return null;
    if (window.supabase && window.supabase.createClient) {
        _supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    } else {
        try {
            const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
            _supabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY);
        } catch (e) {
            console.warn('[db] Failed to dynamically import Supabase client:', e);
            return null;
        }
    }
    return _supabaseClient;
}

/** Returns the shared Supabase client, constructing it lazily on first call. */
export function getSupabaseClient() {
    return _supabaseClient;
}

/** Call whenever SUPABASE_URL or SUPABASE_KEY is updated so the singleton is recreated. */
export function resetSupabaseClient() {
    _supabaseClient = null;
}

/** Mark the DB as offline to stop further connection attempts. */
export function markDbOffline() {
    isDbOffline = true;
}

// ─── Lazy Price History Loader ────────────────────────────────────────────
/**
 * Fetches full price history for one ETF from Supabase / API on first access.
 * Subsequent calls for the same ticker are no-ops (needsDbHistoryFetch flag).
 * Also recalculates all performance statistics (r30, r90, r180, r250, rYtd).
 *
 * @param {string} ticker
 */
export async function ensureEtfHistoryLoaded(ticker) {
    if (!ticker) return;
    const allEtfLists = [state.etfs, window.etfs].filter(Boolean);
    let targetEtf = null;
    for (const list of allEtfLists) {
        const found = list.find(e => e.ticker === ticker);
        if (found) {
            targetEtf = found;
            break;
        }
    }
    if (!targetEtf) return;
    if (targetEtf.history && targetEtf.history.length > 50 && !targetEtf.needsDbHistoryFetch) return;

    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const res = await fetch('/api/price-history', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers: [ticker] }),
            signal: controller.signal
        }).finally(() => clearTimeout(timer));

        if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
        
        const data = await res.json();

        if (data && data.length > 0) {
            const rawPrices = data.map(p => parseFloat(p.close_price));
            const filteredHistory = filterPriceOutliers(rawPrices);
            const historyDates = data.map(p => p.trading_date);

            // Update all instances across state.etfs and window.etfs
            allEtfLists.forEach(list => {
                const item = list.find(e => e.ticker === ticker);
                if (item) {
                    item.history = filteredHistory;
                    item.historyDates = historyDates;
                    item.needsDbHistoryFetch = false;

                    const current = item.history[item.history.length - 1];
                    const d30  = item.history[item.history.length - 21]  || item.history[0];
                    const d90  = item.history[item.history.length - 63]  || item.history[0];
                    const d180 = item.history[item.history.length - 126] || item.history[0];

                    item.r30  = parseFloat(((current - d30)  / d30  * 100).toFixed(2));
                    item.r90  = parseFloat(((current - d90)  / d90  * 100).toFixed(2));
                    item.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
                    item.rYtd = calculateYtdReturn(item);

                    if (item.history.length >= 250) {
                        const d250 = item.history[item.history.length - 250];
                        item.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
                    } else {
                        item.r250 = null;
                    }
                }
            });
            console.log(`[db] Lazy loaded ${ticker} price history (${filteredHistory.length} records from Supabase).`);
        }
    } catch (err) {
        console.warn(`[db] Failed to load price history for ${ticker}:`, err.message || err);
    }
}
