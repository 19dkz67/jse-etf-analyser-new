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
    historicalHoldings: [],

    // Active selections
    activePortfolioId: "aggressive",
    currencyMode: "ZAR",
    usdZarRate: 16.4972,
    fxChange1y: -0.0819,
    terMode: "NET",
    timeframeDays: 250,
    customAllocations: {},
    currentUser: null,

    // Chart state
    chartInstance: null,
    miniChartInstance: null,
    chartMode: "comparison",
    isolatedDatasetIndex: null,
    chartAnchorDate: "2026-09-04",
    latestDataDate: "2026-09-04",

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

// Hydrate customAllocations from localStorage on module load
try {
    const saved = localStorage.getItem("jse_etf_custom_allocations");
    if (saved) state.customAllocations = JSON.parse(saved);
} catch (e) {
    console.error("[state] Failed to parse saved custom allocations:", e);
}

const subscribers = {};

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
    if (allocations && typeof allocations === "object") {
        state.customAllocations = { ...allocations };
        window.customAllocations = state.customAllocations;
    }
    localStorage.setItem("jse_etf_custom_allocations", JSON.stringify(state.customAllocations));
    state.hasUnsavedGuestPortfolio = Object.keys(state.customAllocations || {}).length > 0 && state.isGuest;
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
    const found = (state.userPortfolios || []).find(p => p.portfolio_id === portfolioId || p.id === portfolioId);
    if (found) {
        state.activeUserPortfolio = found;
        state.activePortfolioId = found.portfolio_id || found.id;
        if (found.allocations && Object.keys(found.allocations).length > 0) {
            state.customAllocations = { ...found.allocations };
            window.customAllocations = state.customAllocations;
        } else {
            state.customAllocations = {};
            window.customAllocations = state.customAllocations;
        }
        notify("activeUserPortfolio");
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

// Bind all state properties to window for global access across modules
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
});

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

// Bind subscribe and notify globally for easy cross-module subscription
window.subscribe = subscribe;
window.notify = notify;
window.saveCustomAllocations = saveCustomAllocations;
window.getGuestPortfolioSnapshot = getGuestPortfolioSnapshot;
window.markGuestPortfolioSaved = markGuestPortfolioSaved;
window.generateShareablePortfolioUrl = generateShareablePortfolioUrl;
window.parseSharedPortfolioUrl = parseSharedPortfolioUrl;
window.exportPortfolioAsText = exportPortfolioAsText;

