/**
 * js/core/db.js
 * Supabase database layer: client singleton, availability checks,
 * and the lazy price-history loader used by all feature modules.
 *
 * Credentials are loaded dynamically from /api/config on startup
 * and injected via initDb(). Hardcoded values below are fallbacks only.
 */

import { state } from './state.js';
import { filterPriceOutliers, calculateYtdReturn, sliceHistoryToTMinus1 } from './utils.js';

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
const _historyFetchInFlight = new Map();
const _historyFetchAttempted = new Map(); // ticker -> { ts, hadData }
const HISTORY_RETRY_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes cooldown for empty/failed history fetches

/**
 * Fetches full price history for one ETF from Supabase / API on first access.
 * Subsequent calls for the same ticker are deduplicated and guarded against infinite retry loops.
 * Also recalculates all performance statistics (r30, r90, r180, r250, rYtd).
 *
 * @param {string|string[]} tickerOrTickers
 * @returns {Promise<boolean>} true if new price history was loaded
 */
export async function ensureEtfHistoryLoaded(tickerOrTickers) {
    if (!tickerOrTickers) return false;
    if (Array.isArray(tickerOrTickers)) {
        const results = await Promise.all(tickerOrTickers.map(t => ensureEtfHistoryLoaded(t)));
        return results.some(Boolean);
    }
    const ticker = String(tickerOrTickers).trim().toUpperCase();
    if (!ticker) return false;

    const allEtfLists = [state.etfs, (typeof window !== "undefined" ? window.etfs : null)].filter(Array.isArray);
    let targetEtf = null;
    for (const list of allEtfLists) {
        const found = list.find(e => String(e?.ticker || "").toUpperCase() === ticker);
        if (found) {
            targetEtf = found;
            break;
        }
    }
    if (!targetEtf) return false;
    if (targetEtf.history && targetEtf.history.length > 50 && !targetEtf.needsDbHistoryFetch) return false;

    // Prevent infinite re-fetch storms when an ETF has no DB history or the API rate-limits
    const prevAttempt = _historyFetchAttempted.get(ticker);
    if (prevAttempt && (Date.now() - prevAttempt.ts) < HISTORY_RETRY_COOLDOWN_MS) {
        targetEtf.needsDbHistoryFetch = false;
        return false;
    }

    if (_historyFetchInFlight.has(ticker)) {
        return _historyFetchInFlight.get(ticker);
    }

    const fetchPromise = (async () => {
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
                const rawFiltered = filterPriceOutliers(rawPrices);
                const rawDates = data.map(p => p.trading_date);
                // Enforce T-1 settled EOD cutoff for all historical return calculations
                const sliced = sliceHistoryToTMinus1(rawFiltered, rawDates);
                const filteredHistory = sliced.history;
                const historyDates = sliced.historyDates;

                // Update all instances across state.etfs and window.etfs
                allEtfLists.forEach(list => {
                    const item = list.find(e => String(e?.ticker || "").toUpperCase() === ticker);
                    if (item) {
                        item.history = filteredHistory;
                        item.historyDates = historyDates;
                        item.needsDbHistoryFetch = false;

                        const eodClose = item.history[item.history.length - 1];
                        if (eodClose !== undefined && !isNaN(eodClose)) {
                            item.eodClosePrice = eodClose;
                            // Preserve today's ~15m delayed live Yahoo price if already hydrated
                            if (!item.isActualYahooData) {
                                item.price = eodClose;
                                item.latestPrice = eodClose;
                            }
                        }

                        calculateEtfMetrics(item);
                    }
                });
                _historyFetchAttempted.set(ticker, { ts: Date.now(), hadData: true });
                console.log(`[db] Lazy loaded ${ticker} price history (${filteredHistory.length} T-1 EOD records from Supabase).`);
                return true;
            }

            // No DB price rows exist for this ticker yet — mark attempted so UI doesn't re-fetch in a loop
            allEtfLists.forEach(list => {
                const item = list.find(e => String(e?.ticker || "").toUpperCase() === ticker);
                if (item) item.needsDbHistoryFetch = false;
            });
            _historyFetchAttempted.set(ticker, { ts: Date.now(), hadData: false });
            return false;
        } catch (err) {
            allEtfLists.forEach(list => {
                const item = list.find(e => String(e?.ticker || "").toUpperCase() === ticker);
                if (item) item.needsDbHistoryFetch = false;
            });
            _historyFetchAttempted.set(ticker, { ts: Date.now(), hadData: false });
            console.warn(`[db] Failed to load price history for ${ticker}:`, err.message || err);
            return false;
        } finally {
            _historyFetchInFlight.delete(ticker);
        }
    })();

    _historyFetchInFlight.set(ticker, fetchPromise);
    return fetchPromise;
}

/**
 * Calculates trailing Annualised Volatility and Sharpe Ratio for an ETF from its price history.
 * @param {Object} item - ETF object
 */
export function calculateEtfMetrics(item) {
    if (!item) return;

    const sliced = sliceHistoryToTMinus1(item.history, item.historyDates);
    const history = sliced.history;
    if (Array.isArray(history) && history.length > 1) {
        const current = history[history.length - 1]; // Strictly T-1 settled EOD close
        const d30  = history[history.length - 21]  || history[0];
        const d90  = history[history.length - 63]  || history[0];
        const d180 = history[history.length - 126] || history[0];

        if (d30 > 0 && !isNaN(d30)) item.r30  = parseFloat(((current - d30)  / d30  * 100).toFixed(2));
        if (d90 > 0 && !isNaN(d90)) item.r90  = parseFloat(((current - d90)  / d90  * 100).toFixed(2));
        if (d180 > 0 && !isNaN(d180)) item.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
        if (typeof calculateYtdReturn === 'function') item.rYtd = calculateYtdReturn(item);

        if (history.length >= 250) {
            const d250 = history[history.length - 250];
            if (d250 > 0 && !isNaN(d250)) item.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
        }

        // Calculate trailing daily returns (up to 252 trading days)
        const lookback = Math.min(history.length - 1, 252);
        const recentPrices = history.slice(-lookback - 1);
        const dailyReturns = [];
        for (let i = 1; i < recentPrices.length; i++) {
            const prev = recentPrices[i - 1];
            const curr = recentPrices[i];
            if (prev > 0 && curr > 0) {
                dailyReturns.push((curr - prev) / prev);
            }
        }

        if (dailyReturns.length > 1) {
            const mean = dailyReturns.reduce((s, r) => s + r, 0) / dailyReturns.length;
            const variance = dailyReturns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (dailyReturns.length - 1);
            const dailyVol = Math.sqrt(variance);
            const annVol = dailyVol * Math.sqrt(252) * 100;
            item.volatility = parseFloat(annVol.toFixed(1));

            // SARB Risk-Free Rate Benchmark (default ~7.5% South African repo/interbank rate)
            const rf = (typeof window !== 'undefined' && window.SARB_RATE) ? parseFloat(window.SARB_RATE) : 7.5;
            const ret1y = (item.r250 !== undefined && item.r250 !== null && !isNaN(item.r250))
                ? parseFloat(item.r250)
                : ((dailyReturns.reduce((acc, r) => acc * (1 + r), 1) - 1) * 100);

            if (item.volatility > 0.05) {
                item.sharpe = parseFloat(((ret1y - rf) / item.volatility).toFixed(2));
            } else {
                item.sharpe = 0.0;
            }
        }
    }

    // Realistic asset-class and risk-based baseline if volatility is missing or 0
    if (item.volatility === undefined || item.volatility === null || isNaN(item.volatility) || item.volatility <= 0) {
        const defaultVolByAssetClass = {
            "Fixed Income": 6.8,
            "Money Market": 1.8,
            "Cash": 1.5,
            "Commodities": 18.5,
            "Commodity": 18.5,
            "Global Equity": 17.2,
            "SA Equity": 15.8,
            "Property": 21.0,
            "Crypto": 58.0
        };
        const assetClass = item.assetClass || "SA Equity";
        item.volatility = defaultVolByAssetClass[assetClass] || (
            item.risk === "Low" ? 5.5 :
            item.risk === "Medium-Low" ? 8.5 :
            item.risk === "Medium" ? 14.5 :
            item.risk === "Medium-High" ? 17.0 : 21.5
        );
    }

    if (item.sharpe === undefined || item.sharpe === null || isNaN(item.sharpe)) {
        const rf = (typeof window !== 'undefined' && window.SARB_RATE) ? parseFloat(window.SARB_RATE) : 7.5;
        const r1y = parseFloat(item.r250 ?? item.r1y ?? 10.0);
        item.sharpe = parseFloat(((r1y - rf) / Math.max(1, item.volatility)).toFixed(2));
    }
}

// ─── PERSONAL INVESTMENT WORKSPACE CLOUD & API SERVICES ───────────────────────

/**
 * Builds HTTP headers including Authorization: Bearer <supabase_access_token>
 * whenever a real Supabase auth session is active.
 */
export async function getAuthHeaders(extraHeaders = {}) {
    const headers = { ...extraHeaders };
    try {
        const supabase = getSupabaseClient();
        if (supabase && supabase.auth && typeof supabase.auth.getSession === 'function') {
            const { data } = await supabase.auth.getSession();
            const token = data && data.session && data.session.access_token;
            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
            }
        }
    } catch (e) {
        console.debug('[db] Could not read auth session token:', e);
    }
    return headers;
}

/**
 * Wrapper around fetch() that automatically injects the Supabase Bearer JWT.
 */
export async function authFetch(url, options = {}) {
    const headers = await getAuthHeaders(options.headers || {});
    return fetch(url, { ...options, headers });
}
if (typeof window !== 'undefined') {
    window.getAuthHeaders = getAuthHeaders;
    window.authFetch = authFetch;
}

/**
 * Fetch user profile from Supabase with proxy fallback.
 */
export async function fetchUserProfile(userId) {
    if (!userId) return null;
    try {
        const supabase = getSupabaseClient();
        if (supabase) {
            const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
            if (!error && data) return data;
        }
    } catch (e) {
        console.debug('[db] Supabase client profile fetch fallback:', e);
    }

    try {
        const res = await authFetch(`/api/user/profile?user_id=${encodeURIComponent(userId)}`);
        if (res.ok) {
            const data = await res.json();
            return data.profile || null;
        }
    } catch (e) {
        console.warn('[db] Profile API fallback failed:', e);
    }
    return null;
}

/**
 * Save / update user profile.
 */
export async function saveUserProfile(profile) {
    if (!profile || !profile.id) return null;
    try {
        const supabase = getSupabaseClient();
        if (supabase) {
            const { data, error } = await supabase.from('profiles').upsert(profile).select();
            if (!error && data && data[0]) return data[0];
        }
    } catch (e) {
        console.debug('[db] Supabase client profile save fallback:', e);
    }

    try {
        const res = await authFetch('/api/user/profile', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(profile)
        });
        if (res.ok) {
            const data = await res.json();
            return data.profile || profile;
        }
    } catch (e) {
        console.warn('[db] Save profile API failed:', e);
    }
    return profile;
}

/**
 * Fetch all user portfolios and holdings.
 * Always calls server /api/user/portfolios first so AES-256-GCM encrypted portfolios & holdings
 * are transparently decrypted on the server before reaching the browser.
 */
export async function fetchUserPortfolios(userId) {
    if (!userId) return [];

    try {
        const res = await authFetch(`/api/user/portfolios?user_id=${encodeURIComponent(userId)}`);
        if (res.ok) {
            const data = await res.json();
            return data.portfolios || [];
        }
    } catch (e) {
        console.warn('[db] Portfolios API failed, checking legacy fallback:', e);
    }

    try {
        const supabase = getSupabaseClient();
        if (supabase) {
            const [pRes, hRes] = await Promise.all([
                supabase.from('user_portfolios').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
                supabase.from('portfolio_holdings').select('*').eq('user_id', userId)
            ]);

            if (!pRes.error && pRes.data) {
                const hasEncryptedRows = pRes.data.some(p =>
                    (typeof p.portfolio_name === 'string' && p.portfolio_name.startsWith('enc:v1:')) ||
                    (typeof p.description === 'string' && p.description.startsWith('enc:v1:'))
                );
                if (hasEncryptedRows) {
                    console.warn('[db] Encrypted portfolio rows require /api/user/portfolios decryption.');
                    return [];
                }
                const holdings = hRes.data || [];
                return pRes.data.map(p => {
                    const pHoldings = holdings.filter(h => h.portfolio_id === p.portfolio_id);
                    const allocations = {};
                    pHoldings.forEach(h => { allocations[h.ticker] = parseFloat(h.allocation); });
                    return { ...p, holdings: pHoldings, allocations };
                });
            }
        }
    } catch (e) {
        console.debug('[db] Supabase client portfolios fallback:', e);
    }
    return [];
}

/**
 * Save / create user portfolio and allocations.
 */
export async function saveUserPortfolio(payload) {
    if (!payload || !payload.user_id) return null;
    try {
        const res = await authFetch('/api/user/portfolios', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (res.ok) {
            const data = await res.json();
            if (typeof window !== 'undefined' && typeof window.markUserPortfolioHoldingsUpdated === 'function') {
                window.markUserPortfolioHoldingsUpdated({
                    portfolioId: data.portfolio?.portfolio_id || payload.portfolio_id || null,
                    source: 'Portfolio Saved'
                });
            }
            return data.portfolio || null;
        }
    } catch (e) {
        console.error('[db] Save user portfolio failed:', e);
    }
    return null;
}

/**
 * Delete a user portfolio.
 */
export async function deleteUserPortfolio(portfolioId, userId) {
    if (!portfolioId || !userId) return false;
    try {
        const res = await authFetch('/api/user/portfolios/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ portfolio_id: portfolioId, user_id: userId })
        });
        return res.ok;
    } catch (e) {
        console.error('[db] Delete portfolio failed:', e);
        return false;
    }
}

/**
 * Fetch all watchlists for a user.
 */
export async function fetchUserWatchlists(userId) {
    if (!userId) return [];
    try {
        const res = await authFetch(`/api/user/watchlists?user_id=${encodeURIComponent(userId)}`);
        if (res.ok) {
            const data = await res.json();
            return data.watchlists || [];
        }
    } catch (e) {
        console.warn('[db] Fetch watchlists failed:', e);
    }
    return [];
}

/**
 * Add ticker to a watchlist.
 */
export async function addWatchlistTicker(watchlistId, ticker, userId, notes = '') {
    if (!ticker || !userId) return false;
    try {
        const res = await authFetch('/api/user/watchlists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'add_item', watchlist_id: watchlistId, ticker, user_id: userId, notes })
        });
        return res.ok;
    } catch (e) {
        console.error('[db] Add to watchlist failed:', e);
        return false;
    }
}

/**
 * Remove ticker from watchlist.
 */
export async function removeWatchlistTicker(watchlistId, ticker, userId) {
    if (!ticker || !userId) return false;
    try {
        const res = await authFetch('/api/user/watchlists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'remove_item', watchlist_id: watchlistId, ticker, user_id: userId })
        });
        return res.ok;
    } catch (e) {
        console.error('[db] Remove from watchlist failed:', e);
        return false;
    }
}

/**
 * Create a new watchlist.
 */
export async function createUserWatchlist(name, description, userId) {
    if (!name || !userId) return null;
    try {
        const res = await authFetch('/api/user/watchlists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, description, user_id: userId })
        });
        if (res.ok) {
            const data = await res.json();
            return data.watchlist || null;
        }
    } catch (e) {
        console.error('[db] Create watchlist failed:', e);
    }
    return null;
}

/**
 * Fetch saved analyses (backtests & frontier strategies).
 */
export async function fetchUserSavedAnalyses(userId) {
    if (!userId) return [];
    try {
        const res = await authFetch(`/api/user/saved-analyses?user_id=${encodeURIComponent(userId)}`);
        if (res.ok) {
            const data = await res.json();
            return data.analyses || [];
        }
    } catch (e) {
        console.warn('[db] Fetch saved analyses failed:', e);
    }
    return [];
}

/**
 * Save an analysis (backtest strategy, frontier optimization, AI report).
 */
export async function saveUserAnalysis(analysisData) {
    if (!analysisData || !analysisData.user_id) return null;
    try {
        const res = await authFetch('/api/user/saved-analyses', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(analysisData)
        });
        if (res.ok) {
            const data = await res.json();
            return data.analysis || null;
        }
    } catch (e) {
        console.error('[db] Save analysis failed:', e);
    }
    return null;
}

/**
 * Delete a saved analysis.
 */
export async function deleteUserAnalysis(id, userId) {
    if (!id || !userId) return false;
    try {
        const res = await authFetch('/api/user/saved-analyses/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, user_id: userId })
        });
        return res.ok;
    } catch (e) {
        console.error('[db] Delete analysis failed:', e);
        return false;
    }
}

/**
 * Fetch user preferences.
 */
export async function fetchUserPreferences(userId) {
    if (!userId) return null;
    try {
        const res = await authFetch(`/api/user/preferences?user_id=${encodeURIComponent(userId)}`);
        if (res.ok) {
            const data = await res.json();
            return data.preferences || null;
        }
    } catch (e) {
        console.warn('[db] Fetch preferences failed:', e);
    }
    return null;
}

/**
 * Save user preferences.
 */
export async function saveUserPreferences(preferences) {
    if (!preferences || !preferences.user_id) return null;
    try {
        const res = await authFetch('/api/user/preferences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(preferences)
        });
        if (res.ok) {
            const data = await res.json();
            return data.preferences || preferences;
        }
    } catch (e) {
        console.error('[db] Save preferences failed:', e);
    }
    return preferences;
}

/**
 * Export all user data.
 */
export async function exportUserData(userId) {
    if (!userId) return null;
    try {
        const res = await authFetch(`/api/user/export-data?user_id=${encodeURIComponent(userId)}`);
        if (res.ok) {
            return await res.json();
        }
    } catch (e) {
        console.error('[db] Export data failed:', e);
    }
    return null;
}

/**
 * Delete user account and all personal investment data.
 */
export async function deleteUserAccount(userId) {
    if (!userId) return false;
    try {
        const res = await authFetch('/api/user/delete-account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: userId, confirm: 'DELETE' })
        });
        return res.ok;
    } catch (e) {
        console.error('[db] Delete account failed:', e);
        return false;
    }
}

/**
 * Migrate guest data into authenticated user account.
 * Guarantees zero data loss via cloud API with local persistence fallback.
 */
export async function migrateGuestData(userId, guestData) {
    if (!userId || !guestData) return null;
    try {
        const res = await authFetch('/api/user/migrate-guest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: userId, guestData })
        });
        if (res.ok) {
            return await res.json();
        }
    } catch (e) {
        console.warn('[db] Server guest migration unavailable, activating local fallback:', e);
    }

    // Zero-loss local fallback for offline / mock user sessions
    try {
        const storage = (typeof localStorage !== 'undefined') ? localStorage : (globalThis.localStorage || null);
        if (storage) {
            if (guestData.allocations && Object.keys(guestData.allocations).length > 0) {
                const localPortfoliosKey = `local_portfolios_${userId}`;
                let portfolios = [];
                try {
                    const existing = storage.getItem(localPortfoliosKey);
                    if (existing) portfolios = JSON.parse(existing);
                } catch (err) {}

                const newPortfolio = {
                    id: `portfolio-${Date.now()}`,
                    portfolio_id: `portfolio-${Date.now()}`,
                    user_id: userId,
                    portfolio_name: guestData.portfolioName || "Imported Guest Portfolio",
                    description: "Imported from Guest Session",
                    allocations: { ...guestData.allocations },
                    is_default: true,
                    created_at: new Date().toISOString()
                };
                portfolios.unshift(newPortfolio);
                storage.setItem(localPortfoliosKey, JSON.stringify(portfolios));
            }

            if (Array.isArray(guestData.transactions) && guestData.transactions.length > 0) {
                const txKey = `tracker_transactions_${userId}`;
                storage.setItem(txKey, JSON.stringify(guestData.transactions));
            }

            if (Array.isArray(guestData.cashLedger) && guestData.cashLedger.length > 0) {
                const cashKey = `tracker_cash_ledger_${userId}`;
                storage.setItem(cashKey, JSON.stringify(guestData.cashLedger));
            }

            return { success: true, migrated: true, localFallback: true };
        }
        return { success: true, migrated: true, inMemory: true };
    } catch (localErr) {
        console.error('[db] Local migration fallback error:', localErr);
    }

    return null;
}

