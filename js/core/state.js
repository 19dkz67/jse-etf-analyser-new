/**
 * js/core/state.js
 * Single source of truth for all shared mutable application state.
 * All feature modules import and mutate this object directly.
 */

export const state = {
    // ETF Universe & Portfolios
    etfs: [],
    portfolios: [],
    selectedEtfs: [],
    compareList: ["STX40", "SYG500", "GLD"],
    historicalHoldings: [],

    // Active selections
    activePortfolioId: "aggressive",
    currencyMode: "ZAR",
    usdZarRate: 16.6203,
    usdZarDailyChange: -0.0483,
    usdZarDailyChangePct: -0.29,
    usdZarHistory: [],
    eurZarRate: 18.7377,
    eurZarDailyChange: -0.0320,
    eurZarDailyChangePct: -0.17,
    eurZarHistory: [],
    eurUsdRate: 1.1280,
    eurUsdDailyChange: 0.0015,
    eurUsdDailyChangePct: 0.13,
    eurUsdHistory: [],
    goldUsdRate: 4209.20,
    silverUsdRate: 61.66,
    fxChange1y: -0.0689,
    fxChangeYtd: -0.0111,
    fxChange180d: -0.0350,
    fxChange90d: -0.0150,
    fxChange30d: -0.0050,
    terMode: "NET",
    timeframeDays: 250,
    customAllocations: {},
    currentUser: null,

    // Chart state
    chartInstance: null,
    miniChartInstance: null,
    chartMode: "comparison",
    compareVisualMode: "returns", // 'returns' | 'radar' | 'scatter' | 'drawdown' | 'correlation'
    isolatedDatasetIndex: null,
    chartAnchorDate: "2026-09-04",
    latestDataDate: "2026-09-04",
    portfolioHoldingsLastUpdated: null,
    etfHoldingsLastUpdated: null,
    etfHoldingsAsOfDate: null,
    etfHoldingsDatesByTicker: {},

    // ETF detail panel
    activeDetailTicker: null,
    aiAnalysisRequestCount: 0,

    // Custom builder MPT frontier
    customFrontierPoints: [],
    customOptimalPoint: null,
    customCurrentPoint: null,

    // AI Frontier Optimizer
    optimizerFrontierPoints: [],
    optimizerOptimalPoint: null,
    optimizerMinVolPoint: null,
    optimizerCurrentPoint: null,
    optimizerSelectedTickers: [],
    optimizerResultsTickers: [],
    optimizerSimulations: [],
    optimizerOptimalWeights: null,
    optimizerMinVolWeights: null,
    optimizerCurrentWeights: null,

    // Transaction Tracker
    trackerTransactions: [],
    trackerCashLedger: [],
    trackerSyncMode: "local",
    currentCashBalance: 0,

    // Dividend Registry
    dividendRegistry: [],
    dividendSyncMode: "local",
    dripEnabled: true,
    pricesData: [],

    // Personal Investment Workspace & Cloud Session State
    isGuest: true,
    guestPortfolioName: "My Custom Portfolio",
    hasUnsavedGuestPortfolio: false,
    cloudPortfolios: [],
    userProfile: null,
    userPortfolios: [],
    activeUserPortfolio: null,
    userWatchlists: [],
    userAlerts: [],
    savedAnalyses: [],
    userPreferences: {
        currency: 'ZAR',
        risk_profile: 'Balanced',
        default_chart_period: '1Y',
        default_benchmark: 'STX40',
        drip_enabled: true,
        theme: 'dark'
    },
    workspaceSyncStatus: 'guest', // 'guest', 'syncing', 'synced', 'error'
};

// Hydrate customAllocations & userAlerts from sessionStorage / localStorage on module load
try {
    let savedAllocations = null;
    if (typeof sessionStorage !== "undefined") {
        savedAllocations = sessionStorage.getItem("jse_etf_session_custom_allocations");
    }
    if (!savedAllocations && typeof localStorage !== "undefined") {
        savedAllocations = localStorage.getItem("jse_etf_custom_allocations");
    }
    if (savedAllocations && !savedAllocations.startsWith("enc:web:v1:")) {
        state.customAllocations = JSON.parse(savedAllocations);
        if (typeof window !== "undefined") {
            window.customAllocations = state.customAllocations;
        }
    } else if (typeof window !== "undefined" && !window.customAllocations) {
        window.customAllocations = state.customAllocations;
    }

    if (typeof localStorage !== "undefined") {
        const savedAlerts = localStorage.getItem("jse_etf_user_alerts");
        if (savedAlerts && !savedAlerts.startsWith("enc:web:v1:")) state.userAlerts = JSON.parse(savedAlerts);

        const savedWatchlists = localStorage.getItem("jse_etf_user_watchlists");
        if (savedWatchlists && !savedWatchlists.startsWith("enc:web:v1:")) state.userWatchlists = JSON.parse(savedWatchlists);

        const savedPortfolios = localStorage.getItem("jse_etf_user_portfolios");
        if (savedPortfolios && !savedPortfolios.startsWith("enc:web:v1:")) {
            state.userPortfolios = JSON.parse(savedPortfolios);
            if (Array.isArray(state.userPortfolios) && state.userPortfolios.length > 0 && !state.activeUserPortfolio) {
                state.activeUserPortfolio = state.userPortfolios[0];
                state.activePortfolioId = state.userPortfolios[0].portfolio_id || state.userPortfolios[0].id;
            }
        }

        const savedCompare = localStorage.getItem("jse_etf_compare_list");
        if (savedCompare && !savedCompare.startsWith("enc:web:v1:")) {
            try {
                const parsed = JSON.parse(savedCompare);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    state.compareList = parsed.filter(t => typeof t === "string" && t.trim().length > 0);
                    state.selectedEtfs = [...state.compareList];
                }
            } catch (err) {
                console.warn("[state] Error parsing saved compare list:", err);
            }
        }
    }
} catch (e) {
    console.error("[state] Failed to parse saved local state:", e);
}

const subscribers = {};

/**
 * Re-hydrates encrypted localStorage portfolios & custom allocations into state
 * after Web Crypto AES-256-GCM localVault finishes decrypting on startup.
 */
export function hydrateStateFromLocalVault() {
    if (typeof localStorage === "undefined") return;
    try {
        const savedPortfolios = localStorage.getItem("jse_etf_user_portfolios");
        if (savedPortfolios && !savedPortfolios.startsWith("enc:web:v1:")) {
            const parsed = JSON.parse(savedPortfolios);
            if (Array.isArray(parsed) && parsed.length > 0 && (!state.userPortfolios || state.userPortfolios.length === 0)) {
                state.userPortfolios = parsed;
                if (!state.activeUserPortfolio) {
                    state.activeUserPortfolio = parsed[0];
                    state.activePortfolioId = parsed[0].portfolio_id || parsed[0].id;
                }
            }
        }
        const savedAllocs = localStorage.getItem("jse_etf_custom_allocations");
        if (savedAllocs && !savedAllocs.startsWith("enc:web:v1:")) {
            const parsedAllocs = JSON.parse(savedAllocs);
            if (parsedAllocs && typeof parsedAllocs === "object" && Object.keys(parsedAllocs).length > 0) {
                state.customAllocations = parsedAllocs;
                if (typeof window !== "undefined") window.customAllocations = parsedAllocs;
            }
        }
    } catch (e) {
        console.warn("[state] Vault hydrate notice:", e);
    }
}

export function subscribe(key, callback) {
    if (!subscribers[key]) subscribers[key] = [];
    subscribers[key].push(callback);
}

export function notify(key) {
    if (subscribers[key]) {
        subscribers[key].forEach(cb => cb(state[key]));
    }
}

export function saveCustomAllocations(allocations) {
    const target = (allocations && typeof allocations === "object")
        ? allocations
        : ((typeof window !== "undefined" && window.customAllocations) || state.customAllocations || {});

    state.customAllocations = { ...target };

    // Keep activeUserPortfolio and userPortfolios synchronized when customAllocations are updated
    if (state.activeUserPortfolio && Object.keys(state.customAllocations).length > 0) {
        state.activeUserPortfolio.allocations = { ...state.customAllocations };
        if (Array.isArray(state.userPortfolios)) {
            const activePid = state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id || state.activePortfolioId;
            state.userPortfolios = state.userPortfolios.map(p => {
                if ((p.portfolio_id || p.id) === activePid) {
                    return { ...p, allocations: { ...state.customAllocations } };
                }
                return p;
            });
        }
        try {
            if (typeof localStorage !== "undefined" && Array.isArray(state.userPortfolios) && state.userPortfolios.length > 0) {
                localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
                const uid = typeof window !== "undefined" && window.currentUser ? window.currentUser.id : null;
                if (uid) {
                    localStorage.setItem(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
                }
            }
        } catch (_) {}
        if (typeof window !== "undefined" && typeof window.saveUserPortfolio === "function" && !state.isGuest) {
            try {
                window.saveUserPortfolio(state.activeUserPortfolio).catch(() => {});
            } catch (_) {}
        }
        if (typeof window !== "undefined" && typeof window.updatePortfolioSwitcherUI === "function") {
            try { window.updatePortfolioSwitcherUI(); } catch (_) {}
        }
    }
    if (typeof window !== "undefined") {
        window.customAllocations = state.customAllocations;
    }

    try {
        const json = JSON.stringify(state.customAllocations);
        if (typeof sessionStorage !== "undefined") {
            sessionStorage.setItem("jse_etf_session_custom_allocations", json);
            sessionStorage.setItem("jse_etf_portfolio_changed", "true");
        }
        if (typeof localStorage !== "undefined") {
            localStorage.setItem("jse_etf_custom_allocations", json);
        }
    } catch (e) {
        console.warn("[state] Failed to persist custom allocations:", e);
    }

    state.hasUnsavedGuestPortfolio = Object.keys(state.customAllocations || {}).length > 0 && state.isGuest;
    notify('customAllocations');
    if (typeof window !== "undefined" && typeof window.renderPortfolioTrackerView === "function") {
        const tp = typeof document !== "undefined" ? document.getElementById("tracker-panel") : null;
        if (tp && !tp.classList.contains("hide")) {
            try { window.renderPortfolioTrackerView(); } catch (_) {}
        }
    }
}

export function getGuestPortfolioSnapshot() {
    const allocations = state.customAllocations || {};
    const tickers = Object.keys(allocations);
    const totalWeight = Object.values(allocations).reduce((a, b) => a + Number(b || 0), 0);
    return {
        name: state.guestPortfolioName || "My Custom Portfolio",
        allocations,
        tickers,
        totalWeight,
        hasAllocations: tickers.length > 0,
        savedAt: new Date().toISOString()
    };
}

export function markGuestPortfolioSaved(cloudPortfolio) {
    state.hasUnsavedGuestPortfolio = false;
    if (cloudPortfolio) {
        if (!state.cloudPortfolios.find(p => p.id === (cloudPortfolio.portfolio_id || cloudPortfolio.id))) {
            state.cloudPortfolios.push(cloudPortfolio);
        }
    }
}

export function setActiveUserPortfolio(portfolioId) {
    if (!portfolioId) return;
    const found = (state.userPortfolios || []).find(p => p.portfolio_id === portfolioId || p.id === portfolioId || (p.portfolio_name && p.portfolio_name.toLowerCase() === String(portfolioId).toLowerCase()) || (p.name && p.name.toLowerCase() === String(portfolioId).toLowerCase()));
    if (found) {
        state.activeUserPortfolio = found;
        state.activePortfolioId = found.portfolio_id || found.id;
        if (found.allocations && Object.keys(found.allocations).length > 0) {
            state.customAllocations = { ...found.allocations };
            if (typeof window !== "undefined") window.customAllocations = state.customAllocations;
        } else if (Array.isArray(found.holdings) && found.holdings.length > 0) {
            const parsedAlloc = {};
            found.holdings.forEach(h => {
                const tk = (h.ticker || h.symbol || "").trim().toUpperCase();
                const w = parseFloat(h.allocation ?? h.weight ?? 0);
                if (tk && w > 0) parsedAlloc[tk] = w;
            });
            state.customAllocations = parsedAlloc;
            if (typeof window !== "undefined") window.customAllocations = state.customAllocations;
        } else {
            state.customAllocations = {};
            if (typeof window !== "undefined") window.customAllocations = state.customAllocations;
        }
        notify("activeUserPortfolio");
  if (typeof document !== "undefined") {
    const titleEl = document.getElementById("custom-builder-title");
    const activeName = state.activeUserPortfolio ? (state.activeUserPortfolio.portfolio_name || state.activeUserPortfolio.name) : "";
    if (titleEl && activeName) titleEl.textContent = activeName;
    const badgeEl = document.getElementById("builder-cloud-status-badge");
    if (badgeEl) {
      if (!state.isGuest && state.workspaceSyncStatus === "synced") {
        badgeEl.textContent = "☁️ Cloud Synced";
        badgeEl.className = "cloud-status-badge synced";
      } else {
        badgeEl.textContent = "🔒 Local Sandbox";
        badgeEl.className = "cloud-status-badge local";
      }
    }
  }
  if (typeof window !== "undefined" && typeof window.populateBuilderPresetSelect === "function") {
    window.populateBuilderPresetSelect();
  }
        notify("customAllocations");
        if (typeof window !== "undefined" && window.renderCommandCentreView) {
            const cmdPanel = document.getElementById("command-centre-panel");
            if (cmdPanel && !cmdPanel.classList.contains("hide")) {
                window.renderCommandCentreView();
            }
        }
    }
}

export function isTickerInWatchlist(ticker) {
    if (!ticker || !state.userWatchlists || !Array.isArray(state.userWatchlists)) return false;
    const t = (ticker + '').trim().toUpperCase();
    return state.userWatchlists.some(w => (w.items || []).some(item => {
        const itemTicker = typeof item === 'string' ? item : (item.ticker || '');
        return (itemTicker + '').trim().toUpperCase() === t;
    }));
}

export function toggleWatchlistTicker(ticker) {
    if (!ticker) return false;
    const t = (ticker + '').trim().toUpperCase();
    if (!Array.isArray(state.userWatchlists)) state.userWatchlists = [];
    if (state.userWatchlists.length === 0) {
        state.userWatchlists.push({ id: 'default', name: 'Primary Watchlist', items: [] });
    }
    const defaultList = state.userWatchlists[0];
    if (!Array.isArray(defaultList.items)) defaultList.items = [];

    const existingIdx = defaultList.items.findIndex(item => {
        const itemTicker = typeof item === 'string' ? item : (item.ticker || '');
        return (itemTicker + '').trim().toUpperCase() === t;
    });

    let isAdded = false;
    if (existingIdx >= 0) {
        defaultList.items.splice(existingIdx, 1);
        isAdded = false;
    } else {
        defaultList.items.push({ ticker: t, addedAt: new Date().toISOString() });
        isAdded = true;
    }

    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem("jse_etf_user_watchlists", JSON.stringify(state.userWatchlists));
        }
    } catch (_) {}

    notify("userWatchlists");
    return isAdded;
}

export function saveUserAlerts(alerts) {
    state.userAlerts = Array.isArray(alerts) ? alerts : [];
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem("jse_etf_user_alerts", JSON.stringify(state.userAlerts));
        }
    } catch (_) {}
    notify("userAlerts");
}

export function addUserAlert(alert) {
    if (!alert) return;
    const newAlert = {
        id: alert.id || 'alert_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        type: alert.type || 'price', // 'price' or 'drift'
        ticker: (alert.ticker || '').toUpperCase(),
        condition: alert.condition || 'below', // 'below', 'above', 'drift_exceeds'
        threshold: parseFloat(alert.threshold) || 0,
        note: alert.note || '',
        active: alert.active !== false,
        createdAt: alert.createdAt || new Date().toISOString(),
        lastTriggeredAt: null
    };
    const current = Array.isArray(state.userAlerts) ? state.userAlerts : [];
    current.push(newAlert);
    saveUserAlerts(current);
    return newAlert;
}

export function removeUserAlert(alertId) {
    if (!alertId) return;
    const current = Array.isArray(state.userAlerts) ? state.userAlerts : [];
    const filtered = current.filter(a => a.id !== alertId);
    saveUserAlerts(filtered);
}

export function toggleUserAlert(alertId) {
    if (!alertId) return;
    const current = Array.isArray(state.userAlerts) ? state.userAlerts : [];
    const found = current.find(a => a.id === alertId);
    if (found) {
        found.active = !found.active;
        saveUserAlerts(current);
    }
}

export function saveNamedPortfolio(name, allocations, description = "", isTfsa = false) {
    if (!name) return null;
    const allocs = allocations || state.customAllocations || {};
    const pid = 'port_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    const newPortfolio = {
        id: pid,
        portfolio_id: pid,
        portfolio_name: name.trim(),
        name: name.trim(),
        description: description.trim(),
        allocations: { ...allocs },
        risk_profile: 'Custom',
        is_tfsa: Boolean(isTfsa || /\btfsa\b/i.test(name)),
        account_type: (isTfsa || /\btfsa\b/i.test(name)) ? 'TFSA' : 'STANDARD',
        is_default: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
    if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
    state.userPortfolios.push(newPortfolio);
    state.activeUserPortfolio = newPortfolio;
    state.activePortfolioId = pid;
    state.hasUnsavedGuestPortfolio = false;
    try {
        if (typeof localStorage !== "undefined") {
            localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
        }
    } catch (_) {}
    notify("userPortfolios");
    notify("activeUserPortfolio");
  if (typeof document !== "undefined") {
    const titleEl = document.getElementById("custom-builder-title");
    const activeName = state.activeUserPortfolio ? (state.activeUserPortfolio.portfolio_name || state.activeUserPortfolio.name) : "";
    if (titleEl && activeName) titleEl.textContent = activeName;
    const badgeEl = document.getElementById("builder-cloud-status-badge");
    if (badgeEl) {
      if (!state.isGuest && state.workspaceSyncStatus === "synced") {
        badgeEl.textContent = "☁️ Cloud Synced";
        badgeEl.className = "cloud-status-badge synced";
      } else {
        badgeEl.textContent = "🔒 Local Sandbox";
        badgeEl.className = "cloud-status-badge local";
      }
    }
  }
  if (typeof window !== "undefined" && typeof window.populateBuilderPresetSelect === "function") {
    window.populateBuilderPresetSelect();
  }
    return newPortfolio;
}

export function getCompareList() {
    if (typeof localStorage !== "undefined") {
        try {
            const saved = localStorage.getItem("jse_etf_compare_list");
            if (saved !== null) {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed)) {
                    state.compareList = parsed.filter(t => typeof t === "string" && t.trim().length > 0);
                    state.selectedEtfs = [...state.compareList];
                    return [...state.compareList];
                }
            }
        } catch (e) {
            console.warn("[state] Error reading jse_etf_compare_list:", e);
        }
    }
    if (Array.isArray(state.compareList) && state.compareList.length > 0) {
        return [...state.compareList];
    }
    return ["STX40", "SYG500", "GLD"];
}

export function saveCompareList(list) {
    if (!Array.isArray(list)) return;
    const clean = list.filter(t => typeof t === "string" && t.trim().length > 0);
    state.compareList = [...clean];
    state.selectedEtfs = [...clean];
    if (typeof window !== "undefined") {
        window.selectedEtfs = [...clean];
        try {
            localStorage.setItem("jse_etf_compare_list", JSON.stringify(clean));
        } catch (e) {
            console.warn("[state] Error saving jse_etf_compare_list:", e);
        }
    }
    notify("compareList");
    notify("selectedEtfs");
}

if (typeof window !== "undefined") {
    window.getCompareList = getCompareList;
    window.saveCompareList = saveCompareList;
}

// Bind all state properties to window for global access across modules (when running in browser)
if (typeof window !== "undefined") {
    Object.keys(state).forEach(key => {
        // If the window already has a value for this key (e.g. from data.js), hydrate state with it!
        if (window[key] !== undefined) {
            if (Array.isArray(window[key])) {
                if (window[key].length > 0) {
                    state[key] = window[key];
                }
            } else {
                state[key] = window[key];
            }
        }

        try {
            const desc = Object.getOwnPropertyDescriptor(window, key);
            if (!desc || desc.configurable) {
                Object.defineProperty(window, key, {
                    get() { return state[key]; },
                    set(v) {
                        const oldVal = state[key];
                        state[key] = v;
                        if (oldVal !== v) {
                            notify(key);
                        }
                    },
                    configurable: true
                });
            } else {
                window[key] = state[key];
            }
        } catch (e) {
            console.warn(`[state] Could not bind state.${key} to window:`, e);
        }
    });
}

export function generateShareablePortfolioUrl(allocations = null, name = null) {
    const allocs = allocations || state.customAllocations || {};
    const pName = name || state.guestPortfolioName || "Custom Portfolio";
    const entries = Object.entries(allocs).filter(([_, w]) => Number(w) > 0);
    if (entries.length === 0) return window.location.origin + window.location.pathname;

    const allocStr = entries.map(([ticker, w]) => `${ticker}:${Number(w).toFixed(0)}`).join(",");
    const url = new URL(window.location.origin + window.location.pathname);
    url.searchParams.set("alloc", allocStr);
    url.searchParams.set("title", pName);
    return url.toString();
}

export function parseSharedPortfolioUrl() {
    try {
        const params = new URLSearchParams(window.location.search);
        const allocStr = params.get("alloc");
        const title = params.get("title") || "Shared Strategy";
        if (!allocStr) return null;

        const allocations = {};
        const pairs = allocStr.split(",");
        for (const pair of pairs) {
            const [ticker, weightStr] = pair.split(":");
            if (ticker && weightStr) {
                const w = parseFloat(weightStr);
                if (!isNaN(w) && w > 0) {
                    allocations[ticker.trim().toUpperCase()] = w;
                }
            }
        }

        if (Object.keys(allocations).length === 0) return null;
        return { name: title, allocations };
    } catch (e) {
        console.warn("Failed to parse shared portfolio URL params:", e);
        return null;
    }
}

export function exportPortfolioAsText(allocations = null, name = null) {
    const allocs = allocations || state.customAllocations || {};
    const pName = name || state.guestPortfolioName || "Custom Portfolio";
    const entries = Object.entries(allocs).filter(([_, w]) => Number(w) > 0);
    const totalAlloc = entries.reduce((acc, [_, w]) => acc + Number(w), 0);

    let totalTer = 0;
    let totalYield = 0;
    let totalRet = 0;

    entries.forEach(([ticker, w]) => {
        const weightFrac = Number(w) / Math.max(1, totalAlloc);
        const etf = (state.etfs || []).find(e => e.ticker === ticker);
        if (etf) {
            totalTer += (etf.ter || 0) * weightFrac;
            totalYield += (etf.yield || 0) * weightFrac;
            if (etf.r250 !== null && etf.r250 !== undefined) {
                totalRet += etf.r250 * weightFrac;
            }
        }
    });

    const lines = [
        `📊 **JSE ETF Strategy: ${pName}**`,
        `🔗 View & Backtest: ${generateShareablePortfolioUrl(allocs, pName)}`,
        ``,
        `**Asset Allocations (Total: ${totalAlloc.toFixed(0)}%):**`,
        ...entries.map(([ticker, w]) => {
            const etf = (state.etfs || []).find(e => e.ticker === ticker);
            const nameStr = etf ? ` (${etf.name})` : "";
            return `- **${ticker}**: ${Number(w).toFixed(0)}%${nameStr}`;
        }),
        ``,
        `**Key Portfolio Metrics:**`,
        `- Expected 1Y Return: ${totalRet >= 0 ? '+' : ''}${totalRet.toFixed(1)}%`,
        `- Dividend Yield: ${totalYield.toFixed(2)}%`,
        `- Weighted TER Fee: ${totalTer.toFixed(2)}%`,
        `- Modeled via JSE ETF Analyzer & Backtester`
    ];

    return lines.join("\n");
}

// Bind subscribe and notify globally for easy cross-module subscription (when in browser)
if (typeof window !== "undefined") {
    window.subscribe = subscribe;
    window.notify = notify;
    window.saveCustomAllocations = saveCustomAllocations;
    window.getGuestPortfolioSnapshot = getGuestPortfolioSnapshot;
    window.markGuestPortfolioSaved = markGuestPortfolioSaved;
    window.generateShareablePortfolioUrl = generateShareablePortfolioUrl;
    window.parseSharedPortfolioUrl = parseSharedPortfolioUrl;
    window.exportPortfolioAsText = exportPortfolioAsText;
    window.setActiveUserPortfolio = setActiveUserPortfolio;
    window.isTickerInWatchlist = isTickerInWatchlist;
    window.toggleWatchlistTicker = toggleWatchlistTicker;
    window.saveUserAlerts = saveUserAlerts;
    window.addUserAlert = addUserAlert;
    window.removeUserAlert = removeUserAlert;
    window.toggleUserAlert = toggleUserAlert;
    window.saveNamedPortfolio = saveNamedPortfolio;
    window.getCompareList = getCompareList;
    window.saveCompareList = saveCompareList;
}

