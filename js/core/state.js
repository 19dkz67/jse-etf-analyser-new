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
    chartAnchorDate: "2026-06-10",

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

export function saveCustomAllocations() {
    localStorage.setItem("jse_etf_custom_allocations", JSON.stringify(state.customAllocations));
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

// Bind subscribe and notify globally for easy cross-module subscription
window.subscribe = subscribe;
window.notify = notify;

