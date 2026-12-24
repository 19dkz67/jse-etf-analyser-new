/**
 * js/core/holdingsRefreshService.js
 * Unified Portfolio & ETF Constituent Holdings Refresh + Last-Updated Tracking Service.
 *
 * Covers both:
 *   1. User Portfolio Holdings (saved portfolios, executed trades, cash ledger,
 *      dividends, and live market valuations across Tracker, TFSA, P&L, Command Centre)
 *   2. ETF Underlying Constituent Holdings (stock constituents & weights across
 *      ETF Explorer, Portfolio X-Ray, Overlap & Exposure, and Data Quality Centre)
 *
 * Persists accurate timestamps in state + localStorage, keeps DATA_STATUS_PAYLOAD,
 * DATA_PROVENANCE_REGISTRY, and centralDataRepository in sync, supports manual
 * on-demand refresh + automatic periodic background refresh, and exposes a reusable
 * Refresh + "Holdings Updated" UI bar helper.
 */

import { state, notify } from "./state.js";
import { DATA_STATUS_PAYLOAD } from "./dataStatus.js";
import { DATA_PROVENANCE_REGISTRY } from "./dataProvenance.js";
import { centralDataRepository } from "./centralDataRepository.js";
import { fetchUserPortfolios } from "./db.js";

const LS_PORTFOLIO_UPDATED_KEY = "jse_portfolio_holdings_last_updated_v1";
const LS_ETF_HOLDINGS_UPDATED_KEY = "jse_etf_holdings_last_updated_v1";
const DEFAULT_AUTO_REFRESH_MS = 15 * 60 * 1000; // 15 minutes

let _inFlightUserRefresh = null;
let _inFlightEtfRefresh = null;
let _autoRefreshTimer = null;
let _visibilityBound = false;

function safeReadJson(key, fallback = null) {
    try {
        if (typeof localStorage === "undefined") return fallback;
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
        return fallback;
    }
}

function safeWriteJson(key, val) {
    try {
        if (typeof localStorage === "undefined") return;
        localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {}
}

function esc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function toIsoDate(val) {
    if (!val) return null;
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const d = new Date(str);
    if (isNaN(d.getTime())) return null;
    try {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Africa/Johannesburg",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).formatToParts(d);
        const y = parts.find(p => p.type === "year")?.value;
        const m = parts.find(p => p.type === "month")?.value;
        const day = parts.find(p => p.type === "day")?.value;
        if (y && m && day) return `${y}-${m}-${day}`;
    } catch (_) {}
    return d.toISOString().slice(0, 10);
}

/**
 * Formats an ISO timestamp or YYYY-MM-DD date string for clean UI display.
 * Example: "23 Dec 2026, 10:45" (for full timestamps) or "23 Dec 2026" (for date-only).
 */
export function formatHoldingsUpdatedDate(val, { includeTime = true } = {}) {
    if (!val) return "Not yet refreshed";
    const str = String(val).trim();
    const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(str);
    const d = isDateOnly ? new Date(`${str}T12:00:00Z`) : new Date(str);
    if (isNaN(d.getTime())) return str;

    try {
        if (isDateOnly || !includeTime) {
            return d.toLocaleDateString("en-ZA", {
                day: "2-digit",
                month: "short",
                year: "numeric"
            });
        }
        return d.toLocaleString("en-ZA", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        });
    } catch (_) {
        return isDateOnly ? str : str.replace("T", " ").slice(0, 16);
    }
}

// ─── INTERNAL PERSISTED METADATA STATE ───────────────────────────────────────

function getStoredUserMeta() {
    const stored = safeReadJson(LS_PORTFOLIO_UPDATED_KEY, null);
    if (stored && typeof stored === "object") return stored;
    return {
        lastUpdatedAt: state.portfolioHoldingsLastUpdated || null,
        lastUpdatedDate: toIsoDate(state.portfolioHoldingsLastUpdated) || null,
        source: "Initial Load",
        byPortfolio: {}
    };
}

function getStoredEtfMeta() {
    const stored = safeReadJson(LS_ETF_HOLDINGS_UPDATED_KEY, null);
    if (stored && typeof stored === "object") {
        return {
            perTickerDates: {},
            ...stored
        };
    }
    const fallbackDate = state.etfHoldingsLastUpdated
        || DATA_STATUS_PAYLOAD.holdingsDate
        || DATA_PROVENANCE_REGISTRY.etf_holdings?.lastVerified
        || null;
    return {
        lastUpdatedAt: state.etfHoldingsLastUpdated || null,
        lastUpdatedDate: toIsoDate(fallbackDate) || fallbackDate,
        holdingsAsOfDate: state.etfHoldingsAsOfDate || DATA_STATUS_PAYLOAD.holdingsDate || "2026-03-31",
        holdingsCount: 0,
        etfCount: 0,
        perTickerDates: { ...(state.etfHoldingsDatesByTicker || {}) },
        source: "CISCA Quarterly MDDs / Supabase"
    };
}

function hydratePersistedTimestamps() {
    const userMeta = getStoredUserMeta();
    const etfMeta = getStoredEtfMeta();

    if (userMeta.lastUpdatedAt && !state.portfolioHoldingsLastUpdated) {
        state.portfolioHoldingsLastUpdated = userMeta.lastUpdatedAt;
    }
    if (etfMeta.lastUpdatedAt && !state.etfHoldingsLastUpdated) {
        state.etfHoldingsLastUpdated = etfMeta.lastUpdatedAt;
    }
    if (etfMeta.holdingsAsOfDate && !state.etfHoldingsAsOfDate) {
        state.etfHoldingsAsOfDate = etfMeta.holdingsAsOfDate;
    }
    if (etfMeta.perTickerDates && typeof etfMeta.perTickerDates === "object") {
        state.etfHoldingsDatesByTicker = { ...(state.etfHoldingsDatesByTicker || {}), ...etfMeta.perTickerDates };
    }
    const effectiveEtfDate = etfMeta.lastUpdatedDate || etfMeta.holdingsAsOfDate;
    if (effectiveEtfDate) {
        DATA_STATUS_PAYLOAD.holdingsDate = etfMeta.holdingsAsOfDate || effectiveEtfDate;
        DATA_STATUS_PAYLOAD.holdingsLastUpdated = etfMeta.lastUpdatedAt || effectiveEtfDate;
        if (DATA_PROVENANCE_REGISTRY.etf_holdings) {
            DATA_PROVENANCE_REGISTRY.etf_holdings.lastVerified = etfMeta.holdingsAsOfDate || effectiveEtfDate;
        }
    }
}

hydratePersistedTimestamps();

// ─── PUBLIC METADATA GETTERS & STAMPERS ──────────────────────────────────────

/**
 * Records that user portfolio holdings were updated (via refresh, trade entry, portfolio save, or cloud sync).
 */
export function markUserPortfolioHoldingsUpdated({ portfolioId = null, timestamp = null, source = "Portfolio Sync" } = {}) {
    const nowIso = timestamp || new Date().toISOString();
    const dateStr = toIsoDate(nowIso);
    const current = getStoredUserMeta();
    const byPortfolio = { ...(current.byPortfolio || {}) };
    if (portfolioId) {
        byPortfolio[String(portfolioId)] = {
            lastUpdatedAt: nowIso,
            lastUpdatedDate: dateStr,
            source
        };
    }

    const updated = {
        lastUpdatedAt: nowIso,
        lastUpdatedDate: dateStr,
        source,
        byPortfolio
    };
    safeWriteJson(LS_PORTFOLIO_UPDATED_KEY, updated);
    state.portfolioHoldingsLastUpdated = nowIso;
    notify("portfolioHoldingsLastUpdated");
    updateAllHoldingsTimestampBadges();
    return updated;
}

/**
 * Records fresh ETF constituent holdings metadata and synchronizes global provenance & Data Quality Centre.
 */
export function recordEtfHoldingsMetadata(meta = {}) {
    const current = getStoredEtfMeta();
    const lastUpdatedAt = meta.lastUpdatedAt || current.lastUpdatedAt || new Date().toISOString();
    const lastUpdatedDate = meta.lastUpdatedDate || toIsoDate(lastUpdatedAt) || current.lastUpdatedDate;
    const replaceMap = Boolean(meta.replacePerTickerDates);
    const mergedPerTicker = replaceMap
        ? {}
        : {
            ...(current.perTickerDates || {}),
            ...(state.etfHoldingsDatesByTicker || {})
        };
    if (meta.perTickerDates && typeof meta.perTickerDates === "object") {
        for (const [k, v] of Object.entries(meta.perTickerDates)) {
            const tk = String(k || "").trim().toUpperCase();
            const dt = toIsoDate(v);
            if (tk && dt) mergedPerTicker[tk] = dt;
        }
    }
    let maxTickerDate = null;
    for (const dt of Object.values(mergedPerTicker)) {
        if (dt && (!maxTickerDate || dt > maxTickerDate)) maxTickerDate = dt;
    }
    const holdingsAsOfDate = toIsoDate(meta.holdingsAsOfDate) || maxTickerDate || current.holdingsAsOfDate || lastUpdatedDate;
    const holdingsCount = Number.isFinite(Number(meta.holdingsCount)) && Number(meta.holdingsCount) > 0
        ? Number(meta.holdingsCount)
        : (current.holdingsCount || 0);
    const etfCount = Number.isFinite(Number(meta.etfCount)) && Number(meta.etfCount) > 0
        ? Number(meta.etfCount)
        : (current.etfCount || 0);
    const source = meta.source || current.source || "Supabase etf_holdings";

    const updated = {
        lastUpdatedAt,
        lastUpdatedDate,
        holdingsAsOfDate,
        holdingsCount,
        etfCount,
        perTickerDates: mergedPerTicker,
        source
    };

    safeWriteJson(LS_ETF_HOLDINGS_UPDATED_KEY, updated);
    state.etfHoldingsLastUpdated = lastUpdatedAt;
    state.etfHoldingsAsOfDate = holdingsAsOfDate;
    state.etfHoldingsDatesByTicker = { ...mergedPerTicker };

    // Synchronize global Data Status & Provenance badges
    if (holdingsAsOfDate || lastUpdatedDate) {
        DATA_STATUS_PAYLOAD.holdingsDate = holdingsAsOfDate || lastUpdatedDate;
        DATA_STATUS_PAYLOAD.holdingsLastUpdated = lastUpdatedAt;
        if (DATA_PROVENANCE_REGISTRY.etf_holdings) {
            DATA_PROVENANCE_REGISTRY.etf_holdings.lastVerified = holdingsAsOfDate || lastUpdatedDate;
        }
    }

    // Synchronize Central Data Repository freshness monitor
    try {
        if (centralDataRepository && typeof centralDataRepository.recordFreshness === "function") {
            centralDataRepository.recordFreshness("holdings", {
                lastUpdated: holdingsAsOfDate || lastUpdatedDate,
                source,
                recordCount: holdingsCount || undefined
            });
        }
    } catch (_) {}

    notify("etfHoldingsLastUpdated");
    updateAllHoldingsTimestampBadges();
    return updated;
}

/**
 * Ingests per-ETF quarter_date / factsheet_url records from local_historical_holdings.json.
 */
export function registerHistoricalFactsheetDates(historicalRecords = []) {
    if (!Array.isArray(historicalRecords) || historicalRecords.length === 0) return {};
    const map = {};
    let maxDate = null;
    for (const item of historicalRecords) {
        const tk = String(item?.ticker || "").trim().toUpperCase();
        const dt = toIsoDate(item?.quarter_date || item?.as_of_date);
        if (tk && dt) {
            map[tk] = dt;
            if (!maxDate || dt > maxDate) maxDate = dt;
        }
    }
    if (Object.keys(map).length > 0) {
        recordEtfHoldingsMetadata({
            holdingsAsOfDate: maxDate,
            perTickerDates: map
        });
    }
    return map;
}

/**
 * Returns the factsheet/reporting date for a single ETF ticker.
 */
export function getEtfHoldingsDate(ticker) {
    const tk = String(ticker || "").trim().toUpperCase();
    const etfMeta = getStoredEtfMeta();
    const map = { ...(etfMeta.perTickerDates || {}), ...(state.etfHoldingsDatesByTicker || {}) };
    let exactDate = tk ? map[tk] || null : null;

    if (!exactDate && tk && typeof window !== "undefined" && Array.isArray(window.etfs)) {
        const match = window.etfs.find(e => String(e?.ticker || "").trim().toUpperCase() === tk);
        if (match?.holdingsDate) exactDate = toIsoDate(match.holdingsDate);
    }

    const fallbackDate = etfMeta.holdingsAsOfDate || state.etfHoldingsAsOfDate || DATA_STATUS_PAYLOAD.holdingsDate || "2026-03-31";
    const resolved = exactDate || fallbackDate;
    return {
        ticker: tk,
        date: resolved,
        formatted: formatHoldingsUpdatedDate(resolved, { includeTime: false }),
        isExact: Boolean(exactDate)
    };
}

/**
 * Computes the effective factsheet / portfolio holdings date across a set of ETF tickers or allocations.
 */
export function getPortfolioHoldingsAsOfDate(tickersOrAllocations = []) {
    let tickers = [];
    if (Array.isArray(tickersOrAllocations)) {
        tickers = tickersOrAllocations.map(t => String(t || "").trim().toUpperCase()).filter(Boolean);
    } else if (tickersOrAllocations && typeof tickersOrAllocations === "object") {
        tickers = Object.entries(tickersOrAllocations)
            .filter(([, w]) => Number(w) > 0)
            .map(([t]) => String(t).trim().toUpperCase());
    }
    tickers = Array.from(new Set(tickers));

    const etfMeta = getStoredEtfMeta();
    const fallbackDate = etfMeta.holdingsAsOfDate || state.etfHoldingsAsOfDate || DATA_STATUS_PAYLOAD.holdingsDate || "2026-03-31";

    const perTicker = {};
    const exactDates = [];
    for (const tk of tickers) {
        const info = getEtfHoldingsDate(tk);
        perTicker[tk] = info.date;
        if (info.isExact && info.date) {
            exactDates.push(info.date);
        }
    }

    if (exactDates.length === 0) {
        return {
            latestDate: fallbackDate,
            earliestDate: fallbackDate,
            formatted: formatHoldingsUpdatedDate(fallbackDate, { includeTime: false }),
            datedCount: 0,
            totalCount: tickers.length,
            perTicker
        };
    }

    exactDates.sort();
    const earliestDate = exactDates[0];
    const latestDate = exactDates[exactDates.length - 1];
    const formatted = earliestDate === latestDate
        ? formatHoldingsUpdatedDate(latestDate, { includeTime: false })
        : `${formatHoldingsUpdatedDate(earliestDate, { includeTime: false })} – ${formatHoldingsUpdatedDate(latestDate, { includeTime: false })}`;

    return {
        latestDate,
        earliestDate,
        formatted,
        datedCount: exactDates.length,
        totalCount: tickers.length,
        perTicker
    };
}

/**
 * Returns normalized last-updated metadata for user portfolio holdings and ETF constituent holdings.
 */
export function getHoldingsLastUpdatedMeta(portfolioId = null) {
    const userMeta = getStoredUserMeta();
    const etfMeta = getStoredEtfMeta();

    const perPort = (portfolioId && userMeta.byPortfolio && userMeta.byPortfolio[String(portfolioId)])
        ? userMeta.byPortfolio[String(portfolioId)]
        : null;

    const portfolioUpdatedAt = perPort?.lastUpdatedAt || userMeta.lastUpdatedAt || state.portfolioHoldingsLastUpdated || null;
    const portfolioUpdatedDate = perPort?.lastUpdatedDate || userMeta.lastUpdatedDate || toIsoDate(portfolioUpdatedAt) || state.latestDataDate || null;

    const etfHoldingsUpdatedAt = etfMeta.lastUpdatedAt || state.etfHoldingsLastUpdated || null;
    const etfHoldingsUpdatedDate = etfMeta.lastUpdatedDate || toIsoDate(etfHoldingsUpdatedAt) || DATA_STATUS_PAYLOAD.holdingsDate || null;
    const etfHoldingsAsOfDate = etfMeta.holdingsAsOfDate || state.etfHoldingsAsOfDate || etfHoldingsUpdatedDate;

    // Combined latest timestamp (most recent of either)
    let latestCombinedAt = portfolioUpdatedAt;
    if (etfHoldingsUpdatedAt && (!latestCombinedAt || etfHoldingsUpdatedAt > latestCombinedAt)) {
        latestCombinedAt = etfHoldingsUpdatedAt;
    }

    return {
        portfolioUpdatedAt,
        portfolioUpdatedDate,
        portfolioFormatted: formatHoldingsUpdatedDate(portfolioUpdatedAt || portfolioUpdatedDate),
        portfolioDateOnly: formatHoldingsUpdatedDate(portfolioUpdatedDate || portfolioUpdatedAt, { includeTime: false }),
        portfolioSource: perPort?.source || userMeta.source || "Portfolio Sync",

        etfHoldingsUpdatedAt,
        etfHoldingsUpdatedDate,
        etfHoldingsAsOfDate,
        etfHoldingsFormatted: formatHoldingsUpdatedDate(etfHoldingsUpdatedAt || etfHoldingsUpdatedDate),
        etfHoldingsDateOnly: formatHoldingsUpdatedDate(etfHoldingsUpdatedDate || etfHoldingsUpdatedAt, { includeTime: false }),
        etfHoldingsCount: etfMeta.holdingsCount || 0,
        etfHoldingsEtfCount: etfMeta.etfCount || 0,
        etfHoldingsSource: etfMeta.source || "Supabase etf_holdings",

        latestCombinedAt,
        latestCombinedFormatted: formatHoldingsUpdatedDate(latestCombinedAt || portfolioUpdatedDate || etfHoldingsUpdatedDate),
        isRefreshing: Boolean(_inFlightUserRefresh || _inFlightEtfRefresh)
    };
}

// ─── MERGE & RE-RENDER HELPERS ───────────────────────────────────────────────

function applyHoldingsToUniverse(holdingsRows) {
    if (!Array.isArray(holdingsRows) || holdingsRows.length === 0) return { etfCount: 0, holdingsCount: 0, perTickerDates: {} };

    const holdingsMap = {};
    const perTickerDates = {};
    for (const h of holdingsRows) {
        const tk = String(h?.etf_ticker || h?.ticker || "").trim().toUpperCase();
        const name = String(h?.holding_name || h?.name || "").trim();
        const weight = parseFloat(h?.weight);
        if (!tk || !name || !Number.isFinite(weight)) continue;
        if (!holdingsMap[tk]) holdingsMap[tk] = [];
        holdingsMap[tk].push({ name, weight });
        const dt = toIsoDate(h?.as_of_date || h?.quarter_date || h?.updated_at);
        if (dt && (!perTickerDates[tk] || dt > perTickerDates[tk])) {
            perTickerDates[tk] = dt;
        }
    }

    const universe = (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
        ? window.etfs
        : (Array.isArray(state.etfs) ? state.etfs : []);

    let updatedEtfs = 0;
    for (const etf of universe) {
        const tk = String(etf?.ticker || "").trim().toUpperCase();
        if (tk && holdingsMap[tk] && holdingsMap[tk].length > 0) {
            etf.holdings = holdingsMap[tk];
            if (perTickerDates[tk]) etf.holdingsDate = perTickerDates[tk];
            updatedEtfs++;
        }
    }

    if (typeof window !== "undefined") {
        window.etfHoldings = holdingsRows;
        if (universe.length > 0) {
            window.etfs = universe;
            state.etfs = universe;
        }
        try {
            if (typeof sessionStorage !== "undefined") {
                sessionStorage.setItem("jse_cached_holdings", JSON.stringify(holdingsRows));
                if (universe.length > 0) {
                    sessionStorage.setItem("jse_cached_etfs", JSON.stringify(universe));
                }
            }
        } catch (_) {}
    }

    return {
        etfCount: Object.keys(holdingsMap).length,
        holdingsCount: holdingsRows.length,
        updatedEtfs,
        perTickerDates
    };
}

function rerenderActiveViews(scope = "all") {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const isVisible = (id) => {
        const el = document.getElementById(id);
        return Boolean(el && !el.classList.contains("hide"));
    };

    try {
        if (scope === "user" || scope === "all") {
            if (isVisible("tracker-panel") && typeof window.renderPortfolioTrackerView === "function") {
                window.renderPortfolioTrackerView();
            }
            if (isVisible("portfolio-pnl-panel") && typeof window.renderPortfolioPnlView === "function") {
                window.renderPortfolioPnlView();
            }
            if (isVisible("command-centre-panel") && typeof window.renderCommandCentreView === "function") {
                window.renderCommandCentreView();
            }
        }

        if (scope === "etf" || scope === "all") {
            if (isVisible("xray-panel") && typeof window.renderXrayView === "function") {
                window.renderXrayView();
            }
            if (isVisible("overlap-panel") && typeof window.renderOverlapView === "function") {
                window.renderOverlapView();
            }
            if (isVisible("data-quality-panel") && typeof window.renderDataQualityWorkspace === "function") {
                window.renderDataQualityWorkspace();
            }
            if (isVisible("command-centre-panel") && scope === "etf" && typeof window.renderCommandCentreView === "function") {
                window.renderCommandCentreView();
            }
            const detailTicker = window.activeDetailTicker || state.activeDetailTicker;
            const explorerPanel = document.querySelector(".explorer-panel");
            if (detailTicker && explorerPanel && !explorerPanel.classList.contains("hide") && typeof window.showEtfDetails === "function") {
                window.showEtfDetails(detailTicker, false);
            }
        }

        if (typeof window.initDataStatusUI === "function") {
            window.initDataStatusUI();
        }
    } catch (err) {
        console.warn("[holdingsRefreshService] Re-render notice:", err);
    }
}

// ─── REFRESH ENGINES ─────────────────────────────────────────────────────────

/**
 * Refreshes user portfolio holdings (saved portfolios, executed trades, cash ledger,
 * dividends, and live market prices) and stamps the last-updated timestamp.
 */
export async function refreshUserPortfolioHoldings({
    forcePrices = true,
    portfolioId = null,
    silent = false,
    trigger = "manual"
} = {}) {
    if (_inFlightUserRefresh) return _inFlightUserRefresh;

    _inFlightUserRefresh = (async () => {
        const steps = [];
        try {
            // 1. Refresh saved user portfolios from cloud when signed in
            const currentUser = (typeof window !== "undefined" && window.currentUser) || state.currentUser;
            if (currentUser && currentUser.id && !currentUser.isGuest && currentUser.id !== "local_sandbox_user") {
                try {
                    const cloudPortfolios = await fetchUserPortfolios(currentUser.id);
                    if (Array.isArray(cloudPortfolios) && cloudPortfolios.length > 0) {
                        state.userPortfolios = cloudPortfolios;
                        try {
                            if (typeof localStorage !== "undefined") {
                                localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(cloudPortfolios));
                                localStorage.setItem(`local_portfolios_${currentUser.id}`, JSON.stringify(cloudPortfolios));
                            }
                        } catch (_) {}
                        steps.push(`${cloudPortfolios.length} saved portfolio(s)`);
                    }
                } catch (pErr) {
                    console.warn("[holdingsRefreshService] User portfolios sync notice:", pErr.message);
                }
            }

            // 2. Refresh tracker transactions & cash ledger
            if (typeof window !== "undefined" && typeof window.loadTrackerData === "function") {
                try {
                    await window.loadTrackerData();
                    steps.push("tracker ledger");
                } catch (tErr) {
                    console.warn("[holdingsRefreshService] Tracker reload notice:", tErr.message);
                }
            }

            // 3. Refresh live Yahoo / JSE market prices for current valuations
            if (forcePrices && typeof window !== "undefined" && typeof window.syncYahooMarketData === "function") {
                try {
                    await window.syncYahooMarketData(true);
                    steps.push("live JSE prices");
                } catch (yErr) {
                    console.warn("[holdingsRefreshService] Price refresh notice:", yErr.message);
                }
            }

            // 4. Refresh dividend declarations if available
            if (typeof window !== "undefined" && typeof window.syncDividendRegistryFromModal === "function") {
                try {
                    await window.syncDividendRegistryFromModal(true);
                } catch (_) {}
            }

            const nowIso = new Date().toISOString();
            const meta = markUserPortfolioHoldingsUpdated({
                portfolioId: portfolioId || state.activePortfolioId || null,
                timestamp: nowIso,
                source: trigger === "auto" ? "Auto-Refresh Sync" : "Manual Refresh"
            });

            if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
                window.dispatchEvent(new CustomEvent("jse-portfolio-holdings-refreshed", {
                    detail: { meta, steps, trigger }
                }));
            }

            rerenderActiveViews("user");

            if (!silent) {
                const msg = `Portfolio holdings refreshed (${formatHoldingsUpdatedDate(meta.lastUpdatedAt)})`;
                if (typeof window !== "undefined" && typeof window.showTrackerToast === "function") {
                    window.showTrackerToast(msg, "success");
                } else if (typeof window !== "undefined" && typeof window.showToast === "function") {
                    window.showToast(msg, "success");
                }
            }

            return { success: true, meta, steps };
        } catch (err) {
            console.warn("[holdingsRefreshService] User portfolio holdings refresh failed:", err);
            if (!silent && typeof window !== "undefined") {
                const errMsg = `Could not refresh portfolio holdings: ${err.message || err}`;
                if (typeof window.showTrackerToast === "function") window.showTrackerToast(errMsg, "error");
                else if (typeof window.showToast === "function") window.showToast(errMsg, "error");
            }
            return { success: false, error: err.message || String(err) };
        } finally {
            _inFlightUserRefresh = null;
        }
    })();

    return _inFlightUserRefresh;
}

/**
 * Refreshes ETF underlying constituent holdings via POST /api/etf-holdings/refresh
 * (with GET fallback), updates in-memory ETF universe, and updates global timestamps.
 */
export async function refreshEtfConstituentHoldings({ trigger = "manual", silent = false } = {}) {
    if (_inFlightEtfRefresh) return _inFlightEtfRefresh;

    _inFlightEtfRefresh = (async () => {
        try {
            let holdingsRows = [];
            let serverMeta = null;

            if (typeof fetch === "function") {
                let res = await fetch("/api/etf-holdings/refresh", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ trigger })
                });

                if (!res.ok) {
                    res = await fetch("/api/etf-holdings?refresh=1&include_meta=1");
                }

                if (res.ok) {
                    const payload = await res.json();
                    if (Array.isArray(payload)) {
                        holdingsRows = payload;
                        serverMeta = {
                            lastUpdatedAt: res.headers?.get?.("X-Holdings-Last-Updated") || new Date().toISOString(),
                            lastUpdatedDate: res.headers?.get?.("X-Holdings-Last-Updated-Date") || toIsoDate(new Date().toISOString()),
                            holdingsAsOfDate: res.headers?.get?.("X-Holdings-As-Of") || null
                        };
                    } else if (payload && typeof payload === "object") {
                        holdingsRows = Array.isArray(payload.holdings) ? payload.holdings : [];
                        serverMeta = payload.meta || null;
                    }
                } else {
                    throw new Error(`Holdings refresh HTTP ${res.status}`);
                }
            }

            const applied = applyHoldingsToUniverse(holdingsRows);

            const nowIso = new Date().toISOString();
            const meta = recordEtfHoldingsMetadata({
                lastUpdatedAt: serverMeta?.lastUpdatedAt || nowIso,
                lastUpdatedDate: serverMeta?.lastUpdatedDate || toIsoDate(serverMeta?.lastUpdatedAt || nowIso),
                holdingsAsOfDate: serverMeta?.holdingsAsOfDate || undefined,
                holdingsCount: serverMeta?.holdingsCount || applied.holdingsCount,
                etfCount: serverMeta?.etfCount || applied.etfCount,
                perTickerDates: { ...(applied.perTickerDates || {}), ...(serverMeta?.perTickerDates || {}) },
                replacePerTickerDates: Boolean(serverMeta?.perTickerDates && Object.keys(serverMeta.perTickerDates).length > 0),
                source: serverMeta?.source || "Supabase etf_holdings"
            });

            // Re-sync Central Data Repository with updated universe holdings
            try {
                if (typeof window !== "undefined" && typeof window.syncCentralDataRepository === "function" && Array.isArray(window.etfs) && window.etfs.length > 0) {
                    window.syncCentralDataRepository(window.etfs, {
                        sourceId: "etf_holdings_refresh",
                        sourceName: meta.source
                    });
                }
            } catch (_) {}

            if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
                window.dispatchEvent(new CustomEvent("jse-etf-holdings-refreshed", {
                    detail: { meta, applied, trigger }
                }));
            }

            rerenderActiveViews("etf");

            if (!silent) {
                const msg = `ETF constituent holdings refreshed (${applied.etfCount} ETFs · ${applied.holdingsCount.toLocaleString()} holdings · ${formatHoldingsUpdatedDate(meta.lastUpdatedAt)})`;
                if (typeof window !== "undefined" && typeof window.showToast === "function") {
                    window.showToast(msg, "success");
                } else if (typeof window !== "undefined" && typeof window.showTrackerToast === "function") {
                    window.showTrackerToast(msg, "success");
                }
            }

            return { success: true, meta, applied };
        } catch (err) {
            console.warn("[holdingsRefreshService] ETF constituent holdings refresh failed:", err);
            if (!silent && typeof window !== "undefined") {
                const errMsg = `Holdings refresh notice: ${err.message || err}`;
                if (typeof window.showToast === "function") window.showToast(errMsg, "error");
                else if (typeof window.showTrackerToast === "function") window.showTrackerToast(errMsg, "error");
            }
            return { success: false, error: err.message || String(err) };
        } finally {
            _inFlightEtfRefresh = null;
        }
    })();

    return _inFlightEtfRefresh;
}

/**
 * Refreshes BOTH user portfolio holdings and ETF underlying constituent holdings in parallel.
 */
export async function refreshAllPortfolioHoldings({ trigger = "manual", silent = false, portfolioId = null } = {}) {
    const [portfolioRes, etfRes] = await Promise.all([
        refreshUserPortfolioHoldings({ forcePrices: true, portfolioId, silent: true, trigger }),
        refreshEtfConstituentHoldings({ trigger, silent: true })
    ]);

    const ok = Boolean(portfolioRes?.success || etfRes?.success);
    const refreshedAt = new Date().toISOString();

    if (!silent && typeof window !== "undefined") {
        const msg = ok
            ? `Portfolio & ETF holdings refreshed — Updated ${formatHoldingsUpdatedDate(refreshedAt)}`
            : `Holdings refresh encountered an issue: ${portfolioRes?.error || etfRes?.error || "Unknown error"}`;
        const level = ok ? "success" : "error";
        if (typeof window.showTrackerToast === "function") window.showTrackerToast(msg, level);
        else if (typeof window.showToast === "function") window.showToast(msg, level);
    }

    return {
        success: ok,
        portfolio: portfolioRes,
        etfHoldings: etfRes,
        refreshedAt
    };
}

// ─── AUTOMATIC BACKGROUND REFRESH ────────────────────────────────────────────

export function startHoldingsAutoRefresh(intervalMs = DEFAULT_AUTO_REFRESH_MS) {
    if (typeof window === "undefined") return;
    if (_autoRefreshTimer) return;

    const runBackgroundCheck = () => {
        if (typeof document !== "undefined" && document.hidden) return;
        const meta = getHoldingsLastUpdatedMeta();
        const lastTs = meta.latestCombinedAt ? new Date(meta.latestCombinedAt).getTime() : 0;
        if (!lastTs || (Date.now() - lastTs) >= intervalMs) {
            refreshAllPortfolioHoldings({ trigger: "auto", silent: true }).catch(() => {});
        }
    };

    _autoRefreshTimer = setInterval(runBackgroundCheck, intervalMs);

    if (!_visibilityBound && typeof document !== "undefined") {
        _visibilityBound = true;
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) runBackgroundCheck();
        });
    }
}

export function stopHoldingsAutoRefresh() {
    if (_autoRefreshTimer) {
        clearInterval(_autoRefreshTimer);
        _autoRefreshTimer = null;
    }
}

// ─── REUSABLE UI HELPER: "HOLDINGS UPDATED" BADGE + REFRESH BUTTON ───────────

/**
 * Generates a consistent inline pill displaying the holdings last-updated date
 * alongside a "Refresh Holdings" button.
 *
 * @param {Object} opts
 * @param {string} opts.idPrefix - Unique prefix for element IDs
 * @param {"all"|"user"|"etf"} opts.scope - Which holdings to refresh & display
 * @param {string|null} opts.portfolioId - Optional portfolio ID for scoped timestamps
 * @param {boolean} opts.compact - Compact single-line pill styling
 * @param {string|null} opts.label - Custom prefix label
 */
export function renderHoldingsRefreshBarHtml({
    idPrefix = "holdings",
    scope = "all",
    portfolioId = null,
    tickers = null,
    compact = false,
    label = null,
    showPortfolioDate = true
} = {}) {
    const meta = getHoldingsLastUpdatedMeta(portfolioId);
    const portfolioDateInfo = tickers ? getPortfolioHoldingsAsOfDate(tickers) : null;
    const asOfFormatted = portfolioDateInfo
        ? portfolioDateInfo.formatted
        : formatHoldingsUpdatedDate(meta.etfHoldingsAsOfDate || meta.etfHoldingsUpdatedDate, { includeTime: false });
    const asOfLabel = (scope === "etf" && Array.isArray(tickers) && tickers.length === 1)
        ? "Factsheet Date:"
        : "Portfolio Date:";
    const asOfTooltip = portfolioDateInfo && portfolioDateInfo.totalCount > 0
        ? `Underlying ETF factsheet reporting date across held funds (${portfolioDateInfo.datedCount}/${portfolioDateInfo.totalCount} individually dated): ${portfolioDateInfo.formatted}`
        : `Underlying ETF factsheet reporting date: ${asOfFormatted}`;

    let displayDate;
    let tooltip;

    if (scope === "etf") {
        displayDate = meta.etfHoldingsUpdatedAt
            ? meta.etfHoldingsFormatted
            : meta.etfHoldingsDateOnly;
        tooltip = `ETF constituent holdings last refreshed: ${meta.etfHoldingsFormatted}${asOfFormatted ? ` · Factsheet date: ${asOfFormatted}` : ""}`;
    } else if (scope === "user") {
        displayDate = meta.portfolioUpdatedAt
            ? meta.portfolioFormatted
            : (meta.portfolioDateOnly || "Not yet refreshed");
        tooltip = `Portfolio holdings last updated: ${meta.portfolioFormatted} (${meta.portfolioSource})`;
    } else {
        displayDate = meta.latestCombinedAt
            ? meta.latestCombinedFormatted
            : (meta.portfolioDateOnly || meta.etfHoldingsDateOnly);
        tooltip = `Portfolio Holdings Refreshed: ${meta.portfolioFormatted} · Factsheet Portfolio Date: ${asOfFormatted}`;
    }

    const prefixLabel = label || "Holdings Updated:";
    const padPill = compact ? "3px 8px" : "5px 10px";
    const padBtn = compact ? "4px 9px" : "6px 11px";
    const fontSize = compact ? "10px" : "11px";
    const tickersAttr = Array.isArray(tickers)
        ? tickers.join(",")
        : (tickers && typeof tickers === "object" ? Object.keys(tickers).join(",") : "");

    return `
        <div class="holdings-refresh-group" data-holdings-refresh-group="${esc(scope)}" style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;">
            ${showPortfolioDate ? `
            <span id="${esc(idPrefix)}-portfolio-date-badge"
                  class="holdings-asof-date-pill"
                  data-holdings-asof-tickers="${esc(tickersAttr)}"
                  title="${esc(asOfTooltip)}"
                  style="display:inline-flex;align-items:center;gap:5px;padding:${padPill};border-radius:999px;background:rgba(212,168,75,0.10);border:1px solid rgba(212,168,75,0.34);color:var(--text-secondary);font-size:${fontSize};font-weight:600;white-space:nowrap;">
                <i data-lucide="calendar" style="width:11px;height:11px;color:var(--accent);flex-shrink:0;"></i>
                <span>${esc(asOfLabel)} <strong class="holdings-asof-date-val" style="color:var(--text-primary);font-weight:700;">${esc(asOfFormatted)}</strong></span>
            </span>
            ` : ""}
            <span id="${esc(idPrefix)}-holdings-updated-badge"
                  class="holdings-last-updated-pill"
                  data-holdings-updated-scope="${esc(scope)}"
                  data-holdings-portfolio-id="${esc(portfolioId || "")}"
                  title="${esc(tooltip)}"
                  style="display:inline-flex;align-items:center;gap:5px;padding:${padPill};border-radius:999px;background:rgba(46,194,130,0.10);border:1px solid rgba(46,194,130,0.32);color:var(--text-secondary);font-size:${fontSize};font-weight:600;white-space:nowrap;">
                <i data-lucide="clock" style="width:11px;height:11px;color:#2ec282;flex-shrink:0;"></i>
                <span>${esc(prefixLabel)} <strong class="holdings-updated-date-val" style="color:var(--text-primary);font-weight:700;">${esc(displayDate)}</strong></span>
            </span>
            <button type="button"
                    id="btn-${esc(idPrefix)}-refresh-holdings"
                    class="action-btn btn-refresh-holdings-trigger"
                    data-holdings-refresh-scope="${esc(scope)}"
                    data-holdings-portfolio-id="${esc(portfolioId || "")}"
                    title="Refresh portfolio holdings, valuations &amp; constituent weights now"
                    style="display:inline-flex;align-items:center;gap:5px;padding:${padBtn};border-radius:6px;background:rgba(212,168,75,0.14);border:1px solid rgba(212,168,75,0.40);color:var(--accent);font-size:${fontSize};font-weight:700;cursor:pointer;white-space:nowrap;transition:all 0.15s ease;">
                <i data-lucide="refresh-cw" class="holdings-refresh-icon" style="width:12px;height:12px;"></i>
                <span class="holdings-refresh-btn-label">Refresh Holdings</span>
            </button>
        </div>
    `;
}

/**
 * Updates all currently mounted `.holdings-last-updated-pill` and `.holdings-asof-date-pill` elements in the DOM
 * without needing a full panel re-render.
 */
export function updateAllHoldingsTimestampBadges() {
    if (typeof document === "undefined") return;
    const pills = document.querySelectorAll(".holdings-last-updated-pill[data-holdings-updated-scope]");
    pills.forEach(pill => {
        const scope = pill.getAttribute("data-holdings-updated-scope") || "all";
        const pid = pill.getAttribute("data-holdings-portfolio-id") || null;
        const meta = getHoldingsLastUpdatedMeta(pid);
        const valEl = pill.querySelector(".holdings-updated-date-val");
        if (!valEl) return;

        if (scope === "etf") {
            valEl.textContent = meta.etfHoldingsUpdatedAt ? meta.etfHoldingsFormatted : meta.etfHoldingsDateOnly;
        } else if (scope === "user") {
            valEl.textContent = meta.portfolioUpdatedAt ? meta.portfolioFormatted : meta.portfolioDateOnly;
        } else {
            valEl.textContent = meta.latestCombinedAt ? meta.latestCombinedFormatted : (meta.portfolioDateOnly || meta.etfHoldingsDateOnly);
        }
    });

    const asOfPills = document.querySelectorAll(".holdings-asof-date-pill");
    asOfPills.forEach(pill => {
        const rawTickers = (pill.getAttribute("data-holdings-asof-tickers") || "").trim();
        const valEl = pill.querySelector(".holdings-asof-date-val");
        if (!valEl) return;
        if (rawTickers) {
            const info = getPortfolioHoldingsAsOfDate(rawTickers.split(","));
            valEl.textContent = info.formatted;
        } else {
            const meta = getHoldingsLastUpdatedMeta();
            valEl.textContent = formatHoldingsUpdatedDate(meta.etfHoldingsAsOfDate || meta.etfHoldingsUpdatedDate, { includeTime: false });
        }
    });
}

/**
 * Binds click handlers to all `.btn-refresh-holdings-trigger` buttons within a root element.
 */
export function bindHoldingsRefreshButtons(root = (typeof document !== "undefined" ? document : null)) {
    if (!root || typeof root.querySelectorAll !== "function") return;
    root.querySelectorAll(".btn-refresh-holdings-trigger").forEach(btn => {
        if (btn.dataset.holdingsRefreshBound === "1") return;
        btn.dataset.holdingsRefreshBound = "1";
        btn.addEventListener("click", async () => {
            const scope = btn.getAttribute("data-holdings-refresh-scope") || "all";
            const pid = btn.getAttribute("data-holdings-portfolio-id") || null;
            const labelEl = btn.querySelector(".holdings-refresh-btn-label");
            const iconEl = btn.querySelector(".holdings-refresh-icon");

            btn.disabled = true;
            if (labelEl) labelEl.textContent = "Refreshing…";
            if (iconEl) iconEl.classList.add("loading-icon-pulse");

            try {
                if (scope === "etf") {
                    await refreshEtfConstituentHoldings({ trigger: "manual", silent: false });
                } else if (scope === "user") {
                    await refreshUserPortfolioHoldings({ forcePrices: true, portfolioId: pid, trigger: "manual", silent: false });
                } else {
                    await refreshAllPortfolioHoldings({ trigger: "manual", portfolioId: pid, silent: false });
                }
            } finally {
                btn.disabled = false;
                if (labelEl) labelEl.textContent = "Refresh Holdings";
                if (iconEl) iconEl.classList.remove("loading-icon-pulse");
                updateAllHoldingsTimestampBadges();
            }
        });
    });
}

// Register globals for inline handlers and cross-module access
if (typeof window !== "undefined") {
    window.formatHoldingsUpdatedDate = formatHoldingsUpdatedDate;
    window.getHoldingsLastUpdatedMeta = getHoldingsLastUpdatedMeta;
    window.getEtfHoldingsDate = getEtfHoldingsDate;
    window.getPortfolioHoldingsAsOfDate = getPortfolioHoldingsAsOfDate;
    window.registerHistoricalFactsheetDates = registerHistoricalFactsheetDates;
    window.markUserPortfolioHoldingsUpdated = markUserPortfolioHoldingsUpdated;
    window.recordEtfHoldingsMetadata = recordEtfHoldingsMetadata;
    window.refreshUserPortfolioHoldings = refreshUserPortfolioHoldings;
    window.refreshEtfConstituentHoldings = refreshEtfConstituentHoldings;
    window.refreshAllPortfolioHoldings = refreshAllPortfolioHoldings;
    window.renderHoldingsRefreshBarHtml = renderHoldingsRefreshBarHtml;
    window.bindHoldingsRefreshButtons = bindHoldingsRefreshButtons;
    window.startHoldingsAutoRefresh = startHoldingsAutoRefresh;
}
