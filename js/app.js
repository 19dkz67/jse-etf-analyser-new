/**
 * js/app.js
 * Application Entry Point and DOM Event Dispatcher.
 * Wires together the core modules and triggers the initial page load.
 */

import { state, saveCustomAllocations } from "./core/state.js";
import { initDb, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline, ensureClient } from "./core/db.js";
import { filterPriceOutliers, resolveOutliersWithAlphaVantage, calculateYtdReturn, generateTradingDates, hexToRgb } from "./core/utils.js";

// Import modules to ensure they self-register on window
import "./modules/auth.js";
import "./modules/chart.js";
import "./modules/registry.js";
import "./modules/backtester.js";
import "./modules/optimizer.js";
import "./modules/tracker.js";
document.addEventListener("DOMContentLoaded", () => {

  // Set up Lucide icons safety fallback
  if (typeof lucide === "undefined" || !window.lucide) {
    window.lucide = {
      createIcons: function() {
        console.warn("[warning] Lucide icons SDK failed to load. Skipping icon creation.");
      }
    };
  }

  // Set up Chart.js safety fallback
  if (typeof Chart === "undefined" || !window.Chart) {
    class DummyChart {
      constructor() {
        console.warn("[warning] Chart.js failed to load. Chart instantiation skipped.");
      }
      destroy() {}
    }
    window.Chart = DummyChart;
  }

  // Global Helper for Context Help Guides (referenced in HTML inline onclick)
  window.toggleHelpGuide = function(cardId) {
    const card = document.getElementById(cardId);
    if (card) {
      card.classList.toggle("hide");
      if (!card.classList.contains("hide") && window.lucide) {
        window.lucide.createIcons();
      }
    }
  };
});


    // --- UI ELEMENTS BINDING ---
    const searchInput = document.getElementById("search-input");
    const classChips = document.getElementById("class-chips");
    const riskSelect = document.getElementById("risk-select");
    const issuerSelect = document.getElementById("issuer-select");
    const sortSelect = document.getElementById("sort-select");
    const rebalanceCheckbox = document.getElementById("rebalance-checkbox");
    const rebalanceToggleWrapper = document.getElementById("rebalance-toggle-wrapper");
    const filteredCount = document.getElementById("filtered-count");
    const cardsContainer = document.getElementById("etf-table-body");

    const chartMainTitle = document.getElementById("chart-main-title");
    const chartSubTitle = document.getElementById("chart-sub-title");
    const clearChartBtn = document.getElementById("clear-chart-btn");
    const comparisonChipsBar = document.getElementById("comparison-chips-bar");
    const compareChipsList = document.getElementById("compare-chips-list");
    const timeframeContainer = document.querySelector(".timeframe-buttons");
    const chartModeToggle = document.getElementById("chart-mode-toggle");
    const btnModeBacktest = document.getElementById("btn-mode-backtest");
    const btnModeFrontier = document.getElementById("btn-mode-frontier");
    const chartMsgOverlay = document.getElementById("chart-msg-overlay");
    const chartMsgTitle = document.getElementById("chart-msg-title");
    const chartMsgDesc = document.getElementById("chart-msg-desc");

    const portfolioTabs = document.querySelector(".portfolio-tabs");
    const portfolioDetailsCard = document.getElementById("portfolio-details-card");
    const customBuilderCard = document.getElementById("custom-builder-card");

    // Portfolio Details Panel Elements
    const pRiskBadge = document.getElementById("portfolio-risk-badge");
    const pName = document.getElementById("portfolio-name");
    const pTagline = document.getElementById("portfolio-tagline");
    const pTer = document.getElementById("portfolio-ter");
    const pYield = document.getElementById("portfolio-yield");
    const p1yRet = document.getElementById("portfolio-1y-ret");
    const pDesc = document.getElementById("portfolio-desc");
    const pRationale = document.getElementById("portfolio-rationale");
    const portfolioConstituentsBody = document.getElementById("portfolio-constituents-body");
    const backtestPortfolioBtn = document.getElementById("backtest-portfolio-btn");

    // Custom Portfolio Builder Elements
    const builderAddSelect = document.getElementById("builder-add-select");
    const addEtfBtn = document.getElementById("add-etf-to-portfolio-btn");
    const slidersContainer = document.getElementById("custom-sliders-container");
    const customAllocatedVal = document.getElementById("custom-allocated-val");
    const allocationTrackerBubble = document.getElementById("allocation-tracker-bubble");
    const customTer = document.getElementById("custom-ter");
    const customYield = document.getElementById("custom-yield");
    const custom1yRet = document.getElementById("custom-1y-ret");
    const customRiskLevel = document.getElementById("custom-risk-level");
    const backtestCustomBtn = document.getElementById("backtest-custom-btn");
    const optimizeCustomWeightsBtn = document.getElementById("optimize-custom-weights-btn");
    const optimizerLoadingOverlay = document.getElementById("optimizer-loading-overlay");
    const optimizerProgressFill = document.getElementById("optimizer-progress-fill");
    const portfolioHeatmapContainer = document.getElementById("portfolio-heatmap-container");
    const portfolioDendrogramContainer = document.getElementById("portfolio-dendrogram-container");
    const builderHeatmapContainer = document.getElementById("builder-heatmap-container");
    const builderDendrogramContainer = document.getElementById("builder-dendrogram-container");
    const builderAnalyticsSection = document.getElementById("builder-analytics-section");
    const builderWeightWarning = document.getElementById("builder-weight-warning");
    const customWeightChartBars = document.getElementById("custom-weight-chart-bars");

    // App Loading Overlay Elements
    const appLoadingOverlay = document.getElementById("app-loading-overlay");
    const appLoadingStatusText = document.getElementById("app-loading-status-text");
    const appLoadingProgressFill = document.getElementById("app-loading-progress-fill");

    // Selected ETF Details and Price Feed Panel Elements
    const selectedEtfDetailsPanel = document.getElementById("selected-etf-details-panel");
    const detailsPlaceholder = document.getElementById("details-placeholder");
    const detailsSkeleton = document.getElementById("details-skeleton");
    const detailsContent = document.getElementById("details-content");
    let activeDetailTicker = null; // tracks which row has the detail panel open

    // SPA Panel Switcher Elements
    const explorerPanel = document.querySelector(".explorer-panel");
    const portfoliosPanel = document.querySelector(".portfolios-panel");
    const optimizerPanel = document.querySelector(".optimizer-panel");
    const trackerPanel = document.getElementById("tracker-panel");
    const dividendExplorerPanel = document.getElementById("dividend-explorer-panel");
    const appMainNav = document.getElementById("app-main-nav");
    const sensFeedPanel = document.getElementById("sens-feed-panel");
    const btnToggleExplorer = document.getElementById("btn-toggle-explorer");

    // Transaction Tracker Elements
    const trackerSyncStatus = document.getElementById("tracker-sync-status");
    const recordTradeForm = document.getElementById("record-trade-form");
    const recordCashForm = document.getElementById("record-cash-form");
    const tradeTickerSelect = document.getElementById("trade-ticker");
    const tradeTypeSelect = document.getElementById("trade-type");
    const tradeDateInput = document.getElementById("trade-date");
    const tradeQtyInput = document.getElementById("trade-qty");
    const tradePriceInput = document.getElementById("trade-price");
    const tradeFeesInput = document.getElementById("trade-fees");
    const cashTypeSelect = document.getElementById("cash-type");
    const cashDateInput = document.getElementById("cash-date");
    const cashAmountInput = document.getElementById("cash-amount");
    const dripToggle = document.getElementById("drip-toggle");
    const autoFetchPriceBtn = document.getElementById("auto-fetch-price-btn");

    const trackerListTabs = document.getElementById("tracker-list-tabs");
    const holdingsTableBody = document.getElementById("holdings-table-body");
    const tradesTableBody = document.getElementById("trades-table-body");
    const cashTableBody = document.getElementById("cash-table-body");
    // KPI fields
    const trPortfolioVal = document.getElementById("tr-portfolio-val");
    const trPortfolioSub = document.getElementById("tr-portfolio-sub");
    const trCashBal = document.getElementById("tr-cash-bal");
    const trTotalAssets = document.getElementById("tr-total-assets");
    const trBookVal = document.getElementById("tr-book-val");
    const trBookSub = document.getElementById("tr-book-sub");
    const trUnrealizedPl = document.getElementById("tr-unrealized-pl");
    const trRealizedPl = document.getElementById("tr-realized-pl");
    const trDividendsVal = document.getElementById("tr-dividends-val");
    const trDividendsSub = document.getElementById("tr-dividends-sub");

    // SQL code block
    const trackerSqlHeader = document.getElementById("tracker-sql-header");
    const trackerSqlContent = document.getElementById("tracker-sql-content");
    const sqlChevron = document.getElementById("sql-chevron");
    const btnCopyTrackerSql = document.getElementById("btn-copy-tracker-sql");
    const trackerSqlCode = document.getElementById("tracker-sql-code");




// ─── DOM Elements Global Bindings ───
window.searchInput = searchInput;
window.classChips = classChips;
window.riskSelect = riskSelect;
window.issuerSelect = issuerSelect;
window.sortSelect = sortSelect;
window.rebalanceCheckbox = rebalanceCheckbox;
window.rebalanceToggleWrapper = rebalanceToggleWrapper;
window.filteredCount = filteredCount;
window.cardsContainer = cardsContainer;
window.chartMainTitle = chartMainTitle;
window.chartSubTitle = chartSubTitle;
window.clearChartBtn = clearChartBtn;
window.comparisonChipsBar = comparisonChipsBar;
window.compareChipsList = compareChipsList;
window.timeframeContainer = timeframeContainer;
window.chartModeToggle = chartModeToggle;
window.btnModeBacktest = btnModeBacktest;
window.btnModeFrontier = btnModeFrontier;
window.chartMsgOverlay = chartMsgOverlay;
window.chartMsgTitle = chartMsgTitle;
window.chartMsgDesc = chartMsgDesc;
window.portfolioTabs = portfolioTabs;
window.portfolioDetailsCard = portfolioDetailsCard;
window.customBuilderCard = customBuilderCard;
window.pRiskBadge = pRiskBadge;
window.pName = pName;
window.pTagline = pTagline;
window.pTer = pTer;
window.pYield = pYield;
window.p1yRet = p1yRet;
window.pDesc = pDesc;
window.pRationale = pRationale;
window.portfolioConstituentsBody = portfolioConstituentsBody;
window.backtestPortfolioBtn = backtestPortfolioBtn;
window.builderAddSelect = builderAddSelect;
window.addEtfBtn = addEtfBtn;
window.slidersContainer = slidersContainer;
window.customAllocatedVal = customAllocatedVal;
window.allocationTrackerBubble = allocationTrackerBubble;
window.customTer = customTer;
window.customYield = customYield;
window.custom1yRet = custom1yRet;
window.customRiskLevel = customRiskLevel;
window.backtestCustomBtn = backtestCustomBtn;
window.optimizeCustomWeightsBtn = optimizeCustomWeightsBtn;
window.optimizerLoadingOverlay = optimizerLoadingOverlay;
window.optimizerProgressFill = optimizerProgressFill;
window.portfolioHeatmapContainer = portfolioHeatmapContainer;
window.portfolioDendrogramContainer = portfolioDendrogramContainer;
window.builderHeatmapContainer = builderHeatmapContainer;
window.builderDendrogramContainer = builderDendrogramContainer;
window.builderAnalyticsSection = builderAnalyticsSection;
window.builderWeightWarning = builderWeightWarning;
window.customWeightChartBars = customWeightChartBars;
window.appLoadingOverlay = appLoadingOverlay;
window.appLoadingStatusText = appLoadingStatusText;
window.appLoadingProgressFill = appLoadingProgressFill;
window.selectedEtfDetailsPanel = selectedEtfDetailsPanel;
window.detailsPlaceholder = detailsPlaceholder;
window.detailsSkeleton = detailsSkeleton;
window.detailsContent = detailsContent;
window.activeDetailTicker = activeDetailTicker;
window.explorerPanel = explorerPanel;
window.portfoliosPanel = portfoliosPanel;
window.optimizerPanel = optimizerPanel;
window.trackerPanel = trackerPanel;
window.dividendExplorerPanel = dividendExplorerPanel;
window.appMainNav = appMainNav;
window.trackerSyncStatus = trackerSyncStatus;
window.recordTradeForm = recordTradeForm;
window.recordCashForm = recordCashForm;
window.tradeTickerSelect = tradeTickerSelect;
window.tradeTypeSelect = tradeTypeSelect;
window.tradeDateInput = tradeDateInput;
window.tradeQtyInput = tradeQtyInput;
window.tradePriceInput = tradePriceInput;
window.tradeFeesInput = tradeFeesInput;
window.cashTypeSelect = cashTypeSelect;
window.cashDateInput = cashDateInput;
window.cashAmountInput = cashAmountInput;
window.dripToggle = dripToggle;
window.autoFetchPriceBtn = autoFetchPriceBtn;
window.trackerListTabs = trackerListTabs;
window.holdingsTableBody = holdingsTableBody;
window.tradesTableBody = tradesTableBody;
window.cashTableBody = cashTableBody;
window.trPortfolioVal = trPortfolioVal;
window.trPortfolioSub = trPortfolioSub;
window.trCashBal = trCashBal;
window.trTotalAssets = trTotalAssets;
window.trBookVal = trBookVal;
window.trBookSub = trBookSub;
window.trUnrealizedPl = trUnrealizedPl;
window.trRealizedPl = trRealizedPl;
window.trDividendsVal = trDividendsVal;
window.trDividendsSub = trDividendsSub;
window.trackerSqlHeader = trackerSqlHeader;
window.trackerSqlContent = trackerSqlContent;
window.sqlChevron = sqlChevron;
window.btnCopyTrackerSql = btnCopyTrackerSql;
window.trackerSqlCode = trackerSqlCode;



    async function init() {
        document.documentElement.style.cursor = "wait";

        // Progress bar helper for visual splash screen busy state
        function setProgress(pct, text) {
            if (appLoadingProgressFill) appLoadingProgressFill.style.width = `${pct}%`;
            if (appLoadingStatusText) appLoadingStatusText.textContent = text;
        }

        setProgress(3, "Loading application configuration...");
        try {
            const configRes = await fetch('/api/config');
            if (configRes.ok) {
                const configData = await configRes.json();
                if (configData.SUPABASE_URL && configData.SUPABASE_KEY) {
                    await initDb(configData.SUPABASE_URL, configData.SUPABASE_KEY);
                }
                window.serverHasOpenaiKey = !!configData.hasOpenaiKey;
                window.serverHasExaKey = !!configData.hasExaKey;
                console.log("[sync] Loaded database credentials dynamically from config API. Key flags:", { hasOpenaiKey: window.serverHasOpenaiKey, hasExaKey: window.serverHasExaKey });
            }
            
            setProgress(4, "Initializing user session and auth portals...");
            await initAuth();
        } catch (e) {
            console.log("[info] Could not load config API, using default database credentials.", e);
        }

        setProgress(5, "Establishing secure connection to Supabase cloud database...");
        showChartOverlay("Connecting to Database", "Loading live JSE ETF listings, top underlying constituents, and daily historical price arrays from Supabase...");

        try {
            const hasDatabase = isDbAvailable();
            console.log(`[db-init] isDbAvailable=${hasDatabase}`);
            if (hasDatabase) {
                setProgress(15, "Connecting to PostgreSQL cloud database...");

                // Run the database fetch operations wrapped in a 20-second timeout race
                const dbFetchPromise = (async () => {
                    setProgress(35, "Fetching active JSE ETF catalog list...");
                    // Fetch registry and holdings in parallel via the local server proxy
                    const [etfsProxyRes, holdingsProxyRes] = await Promise.all([
                        fetch('/api/etfs'),
                        fetch('/api/etf-holdings')
                    ]);

                    if (!etfsProxyRes.ok) throw new Error(`ETFs proxy failed: ${etfsProxyRes.status}`);
                    if (!holdingsProxyRes.ok) throw new Error(`Holdings proxy failed: ${holdingsProxyRes.status}`);

                    const etfsData = await etfsProxyRes.json();
                    const holdingsData = await holdingsProxyRes.json();

                    setProgress(45, "Patching performance returns from database...");

                    // Fetch and patch real 1-year returns inline before mapping price histories
                    try {
                        const supabase = await ensureClient();
                        if (supabase) {
                            // 1. Get latest date in price history
                            const { data: latestDateRow } = await supabase
                                .from('etf_price_history')
                                .select('trading_date')
                                .order('trading_date', { ascending: false })
                                .limit(1);
                            if (latestDateRow && latestDateRow.length > 0) {
                                const latestDate = latestDateRow[0].trading_date;

                                // 2. Fetch prices on latest date in bulk
                                const [latestPricesRes, datesRes] = await Promise.all([
                                    supabase.from('etf_price_history').select('etf_ticker, close_price').eq('trading_date', latestDate).limit(1000),
                                    supabase.from('etf_price_history').select('trading_date').eq('etf_ticker', 'STX40').order('trading_date', { ascending: false }).limit(260)
                                ]);

                                const latestPrices = latestPricesRes.data;
                                const allDates = datesRes.data;

                                if (latestPrices && allDates && allDates.length > 0) {
                                    const latestMap = {};
                                    latestPrices.forEach(r => { latestMap[r.etf_ticker] = parseFloat(r.close_price); });

                                    const date250 = allDates.length >= 250 ? allDates[249].trading_date : allDates[allDates.length - 1].trading_date;

                                    // 3. Fetch prices on reference date in bulk
                                    const { data: oldPrices } = await supabase
                                        .from('etf_price_history')
                                        .select('etf_ticker, close_price')
                                        .eq('trading_date', date250)
                                        .limit(1000);

                                    if (oldPrices) {
                                        const oldMap = {};
                                        oldPrices.forEach(r => { oldMap[r.etf_ticker] = parseFloat(r.close_price); });

                                        // 4. Patch etfsData r250 returns
                                        etfsData.forEach(etf => {
                                            const current = latestMap[etf.ticker];
                                            const old = oldMap[etf.ticker];
                                            if (current !== undefined && old !== undefined && old > 0) {
                                                etf.r250 = parseFloat(((current - old) / old * 100).toFixed(2));
                                            }
                                        });
                                        console.log(`[db-init] Successfully inline patched returns for ${etfsData.length} ETFs.`);
                                    }
                                }
                            }
                        }
                    } catch (e) {
                        console.warn('[db-init] Failed to inline patch returns:', e);
                    }

                    setProgress(55, "Mapping relational constituent holdings weightings...");

                    // Scan local settings to build core tickers set for preloading on startup
                    const coreTickersSet = new Set([
                        "STX40", "SYG4IR", "SYG500", "STXRES", "STXNDA", 
                        "STXIND", "NGPLT", "STXWDM", "STXDIV", "GLD", 
                        "STXGVI", "STXTRA", "STXILB", "ETFUSD", "STXPRO", "SYGP"
                    ]);
                    
                    // Add saved custom allocations tickers
                    Object.keys(customAllocations).forEach(t => coreTickersSet.add(t));

                    // Add saved tracker transactions tickers from localStorage
                    try {
                        const localTxs = localStorage.getItem("tracker_transactions");
                        if (localTxs) {
                            const parsed = JSON.parse(localTxs);
                            parsed.forEach(tx => {
                                if (tx.ticker) coreTickersSet.add(tx.ticker);
                            });
                        }
                    } catch (e) {
                        console.debug('[init] Could not parse saved tracker transactions from localStorage:', e);
                    }

                    // Dynamically determine the top 8 performing ETF tickers based on patched r250 returns
                    const sortedEtfs = [...etfsData]
                        .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.r250 > 0)
                        .sort((a, b) => b.r250 - a.r250);
                    const top8Tickers = sortedEtfs.slice(0, 8).map(e => e.ticker);
                    console.log(`[db-init] Dynamic top-8 performers for MPT preloading: ${top8Tickers.join(', ')}`);
                    top8Tickers.forEach(t => coreTickersSet.add(t));

                    const queryTickers = Array.from(coreTickersSet);

                    setProgress(65, "Downloading closing price history...");

                    // Fetch via local server-side proxy - bypasses the 1000-row Supabase anon RLS cap
                    const priceRes = await fetch('/api/price-history', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ tickers: queryTickers })
                    });
                    if (!priceRes.ok) throw new Error(`Price history proxy failed: ${priceRes.status}`);
                    const pricesData = await priceRes.json();
                    console.log(`[sync] Loaded ${pricesData.length} price records via server proxy.`);

                    return { etfsData, holdingsData, pricesData };
                })();

                // Timeout after 6 seconds (generous safety net; normal load is <2s. If blocked by Edge tracking prevention/firewalls, we fallback to offline mode quickly)
                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error("Database fetch timed out after 6 seconds")), 6000)
                );

                const dbResult = await Promise.race([dbFetchPromise, timeoutPromise]);
                const etfsData = dbResult.etfsData;
                const holdingsData = dbResult.holdingsData;
                window.pricesData = dbResult.pricesData;

                if (etfsData && etfsData.length > 0) {
                    setProgress(90, "Aligning JSE trading calendars and computing indices...");

                    // Align the chart's date labels anchor to the latest date found in the database
                    if (pricesData && pricesData.length > 0) {
                        window.chartAnchorDate = pricesData[pricesData.length - 1].trading_date;
                        console.log(`[date] Chart calendar anchor dynamically aligned to latest DB date: ${chartAnchorDate}`);
                    }

                    // Index holdings by ETF ticker first for O(1) lookup
                    const holdingsMap = {};
                    for (const h of holdingsData) {
                        if (!holdingsMap[h.etf_ticker]) {
                            holdingsMap[h.etf_ticker] = [];
                        }
                        holdingsMap[h.etf_ticker].push({
                            name: h.holding_name,
                            weight: parseFloat(h.weight)
                        });
                    }

                    // Index prices by ETF ticker first for O(1) lookup
                    const priceMap = {};
                    for (const p of pricesData) {
                        if (!priceMap[p.etf_ticker]) {
                            priceMap[p.etf_ticker] = [];
                        }
                        priceMap[p.etf_ticker].push(p);
                    }

                    // Map relational rows back to standard client schema
                    const mappedEtfs = [];
                    for (const etf of etfsData) {
                        try {
                        const etfHoldings = holdingsMap[etf.ticker] || [];

                        const tickerPrices = priceMap[etf.ticker];
                        const hasDbHistory = tickerPrices && tickerPrices.length > 0;
                        let etfHistory = [];
                        let etfHistoryDates = [];
                        let needsDbHistoryFetch = false;

                        if (hasDbHistory) {
                            const rawHistory = tickerPrices.map(p => parseFloat(p.close_price));
                            etfHistoryDates = tickerPrices.map(p => p.trading_date);
                            etfHistory = filterPriceOutliers(rawHistory);
                        } else {
                            needsDbHistoryFetch = true;
                            // Fallback to local price simulation if the database lacks price history for this ETF
                            const localEtf = window.JSE_DATA && window.JSE_DATA.etfs.find(e => e.ticker === etf.ticker);
                            const startPrice = localEtf ? localEtf.startPrice : 100.0;

                            const pricingFn = (window.JSE_DATA && window.JSE_DATA.generatePriceHistory) || (window.generatePriceHistory);
                            if (typeof pricingFn === "function") {
                                etfHistory = pricingFn({
                                    ticker: etf.ticker,
                                    assetClass: etf.asset_class || (localEtf && localEtf.assetClass),
                                    startPrice: startPrice,
                                    risk: etf.risk || (localEtf && localEtf.risk),
                                    yield: parseFloat(etf.yield) || (localEtf && localEtf.yield)
                                });
                            } else {
                                etfHistory = Array(250).fill(startPrice);
                            }

                            // Generate mock dates backwards from anchorDate (cached globally to avoid 160k redundant Date objects)
                            const anchor = (pricesData && pricesData.length > 0) ? pricesData[pricesData.length - 1].trading_date : "2026-06-10";
                            const historyLen = etfHistory.length;
                            if (!window.globalMockDates || window.globalMockDatesAnchor !== anchor || window.globalMockDatesLength !== historyLen) {
                                window.globalMockDatesAnchor = anchor;
                                window.globalMockDatesLength = historyLen;
                                window.globalMockDates = Array(historyLen).fill(null).map((_, idx) => {
                                    const d = new Date(anchor);
                                    d.setDate(d.getDate() - (historyLen - 1 - idx) * 1.4);
                                    return d.toISOString().split('T')[0];
                                });
                            }
                            etfHistoryDates = window.globalMockDates;
                        }

                        const obj = {
                            ticker: etf.ticker,
                            name: etf.name,
                            issuer: etf.issuer,
                            assetClass: etf.asset_class,
                            risk: etf.risk,
                            ter: parseFloat(etf.ter),
                            yield: parseFloat(etf.yield),
                            inception: etf.inception,
                            description: etf.description,
                            payoutFrequency: etf.payout_frequency,
                            payoutMonths: etf.payout_months,
                            holdings: etfHoldings,
                            history: etfHistory,
                            historyDates: etfHistoryDates,
                            needsDbHistoryFetch: needsDbHistoryFetch
                        };
                        // Enrich statistics dynamically based on fetched or simulated price history
                        if (obj.history && obj.history.length > 0) {
                            const current = obj.history[obj.history.length - 1];
                            const d30 = obj.history[obj.history.length - 21] || obj.history[0];
                            const d90 = obj.history[obj.history.length - 63] || obj.history[0];
                            const d180 = obj.history[obj.history.length - 126] || obj.history[0];

                            obj.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
                            obj.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
                            obj.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
                            obj.rYtd = calculateYtdReturn(obj);
                            // Only trust history-derived r250 when the ETF was preloaded with REAL
                            // DB prices. For simulated ETFs (needsDbHistoryFetch=true), the bulk
                            // inline-patch above already set etf.r250 correctly from Supabase — do
                            // NOT overwrite it with a random-walk simulation value.
                            if (!needsDbHistoryFetch) {
                                if (obj.history.length >= 250) {
                                    const d250 = obj.history[obj.history.length - 250];
                                    obj.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
                                } else {
                                    obj.r250 = null;
                                }
                            } else {
                                // Preserve the DB-patched value (may be undefined if ETF has no DB rows)
                                obj.r250 = (etf.r250 !== undefined && etf.r250 !== null && !isNaN(etf.r250))
                                    ? etf.r250
                                    : null;
                            }
                            if (obj.history.length >= 750) {
                                const d750 = obj.history[obj.history.length - 750];
                                obj.r750 = parseFloat(((current - d750) / d750 * 100).toFixed(2));
                            } else {
                                obj.r750 = null;
                            }
                        }

                        mappedEtfs.push(obj);
                        } catch (etfMapErr) {
                            console.error(`[db-init] ❌ Failed to map ETF ${etf ? etf.ticker : '?'}:`, etfMapErr.message);
                        }
                    }
                    console.log(`[db-init] ✅ Mapped ${mappedEtfs.length}/${etfsData.length} ETFs from Supabase.`);
                    window.etfs = mappedEtfs;

                    loadCustomLocalRegistryEtfs();

                    // Dynamically retrieve and set SARB rate cycle badge in UI
                    if (window.initSarbBadge) {
                        window.initSarbBadge().catch(e => console.warn('[sarb-init] Error:', e));
                    }

                    setProgress(95, "Compiling predefined risk portfolios & MPT boundary matrices...");

                    // Build predefined portfolios from fetched prices dynamically
                    await compileDynamicPredefinedPortfolios();

                    // Programmatically compile dynamic AI portfolio from Supabase price streams
                    await computeAiPortfolioData();

                    // Update UI Database Badge
                    const dbStatusBadge = document.getElementById("db-status-badge");
                    if (dbStatusBadge) {
                        dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: #00f2fe; box-shadow: 0 0 8px #00f2fe;"></span> Supabase Cloud`;
                        dbStatusBadge.style.color = "#00f2fe";
                    }
                } else {
                    throw new Error("ETFs table is empty");
                }
            } else {
                throw new Error("Supabase credentials not configured in app.js");
            }
        } catch (err) {
            markDbOffline();
            const errMsg = err ? (err.message || String(err)) : "Unknown connection error";
            console.error("[db-init] ❌ Database Connection Critical Failure:", errMsg, err);

            // Check if we have local preloaded JSE dataset fallback available
            if (window.JSE_DATA && window.JSE_DATA.etfs) {
                console.warn("[warning] Database connection failed. Falling back to local preloaded JSE dataset.");

                // Update UI Database Badge to show offline fallback
                const dbStatusBadge = document.getElementById("db-status-badge");
                if (dbStatusBadge) {
                    dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: #f59e0b; box-shadow: 0 0 8px #f59e0b;"></span> Local Sandbox`;
                    dbStatusBadge.style.color = "#f59e0b";
                }

                // Load local preloaded data and compute YTD returns
                const localEtfs = window.JSE_DATA.etfs || [];
                const anchorDate = "2026-06-10";
                localEtfs.forEach(etf => {
                    if (etf.history && (!etf.historyDates || etf.historyDates.length === 0)) {
                        etf.historyDates = Array(etf.history.length).fill(null).map((_, idx) => {
                            const d = new Date(anchorDate);
                            d.setDate(d.getDate() - (etf.history.length - 1 - idx) * 1.4);
                            return d.toISOString().split('T')[0];
                        });
                    }
                    etf.rYtd = calculateYtdReturn(etf);
                });
                window.etfs = localEtfs;
                window.portfolios = window.JSE_DATA.portfolios || [];

                loadCustomLocalRegistryEtfs();

                // Continue initialization using local data
                hideChartOverlay();
                lucide.createIcons();
                populateIssuerDropdowns();
                await loadLocalHistoricalHoldings();
                renderEtfCards();
                populateBuilderSelectOptions();
                renderCustomSliders();
                recalculateCustomPortfolio();
                populateOptimizerChecklist();
                renderPortfolioPanel("aggressive");
                showEtfDetails("STX40");

                // Pre-load top 3 ETFs by 1-year return into the chart on startup
                // Only include ETFs with REAL DB history (needsDbHistoryFetch === false)
                // to avoid showing mock/simulated prices at startup.
                (function preloadTopPerformers() {
                    const ranked = etfs
                        .filter(e => e.needsDbHistoryFetch === false && e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.history && e.history.length >= 100)
                        .sort((a, b) => b.r250 - a.r250)
                        .slice(0, 3);
                    if (ranked.length > 0) {
                        window.chartMode = "comparison";
                        window.selectedEtfs = ranked.map(e => e.ticker);
                        updateComparisonChips();
                        chartMainTitle.textContent = "Top 3 Best-Performing ETFs (1-Year)";
                        drawComparisonChart();
                    } else {
                        drawDefaultChart();
                    }
                })();

                // Update JSE market status dynamically
                updateJseMarketStatus();
                setInterval(updateJseMarketStatus, 30000);

                // Initialize Transaction Tracker
                await initTrackerSyncMode();

                setupEventListeners();

                // Auto-sync SENS dividend announcements from serverless Modal app at startup
                await syncDividendRegistryFromModal(true);

                // Load API key from localStorage if present
                const savedKey = localStorage.getItem("gemini_api_key");
                if (savedKey) {
                    const pKeyInput = document.getElementById("portfolio-gemini-key");
                    const bKeyInput = document.getElementById("builder-gemini-key");
                    const aKeyInput = document.getElementById("ai-architect-gemini-key");
                    if (pKeyInput) pKeyInput.value = savedKey;
                    if (bKeyInput) bKeyInput.value = savedKey;
                    if (aKeyInput) aKeyInput.value = savedKey;
                }

                initTickerTape();

                // Dismiss the splash loading overlay smoothly
                sessionStorage.setItem("jse_initialized", "true");
                setProgress(100, "Initialisation complete (Local Sandbox Mode).");
                setTimeout(() => {
                    if (appLoadingOverlay) {
                        appLoadingOverlay.classList.add("hide");
                    }
                    document.documentElement.style.cursor = "default";
                }, 600);
                return;
            }

            // Fallback when even local data is missing (show error screen)
            const dbStatusBadge = document.getElementById("db-status-badge");
            if (dbStatusBadge) {
                dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: #ef4444; box-shadow: 0 0 8px #ef4444;"></span> Connection Error`;
                dbStatusBadge.style.color = "#ef4444";
            }

            showChartOverlay("Database Connection Error", "Critical failure loading JSE exchange listings from PostgreSQL database: " + errMsg + ". Please verify your internet connection or database configuration.");
            
            // Render error feedback inside the fullscreen splash screen loader
            if (appLoadingStatusText) {
                appLoadingStatusText.innerHTML = `<span style="color:#ef4444; font-weight:700;">Critical Database Error:</span> ${errMsg}<br><span style="font-size:10px; color:var(--text-muted); margin-top:6px; display:inline-block;">Verify your internet connection or Supabase settings.</span>`;
            }
            if (appLoadingProgressFill) {
                appLoadingProgressFill.style.background = "#ef4444";
                appLoadingProgressFill.style.width = "100%";
                appLoadingProgressFill.style.boxShadow = "0 0 8px rgba(239, 68, 68, 0.5)";
            }

            document.documentElement.style.cursor = "default";
            return; // STOP initialization, do not hide overlay or load cards!
        }

        // Hide overlay smoothly and render UI elements
        hideChartOverlay();
        lucide.createIcons();
        populateIssuerDropdowns();
        await loadLocalHistoricalHoldings();
        renderEtfCards();
        populateBuilderSelectOptions();
        renderCustomSliders();
        recalculateCustomPortfolio();
        populateOptimizerChecklist();
        renderPortfolioPanel("aggressive");
        showEtfDetails("STX40");

        // Pre-load top 3 ETFs by 1-year return into the chart on startup
        // Only include ETFs with REAL DB history (needsDbHistoryFetch === false)
        // to avoid showing mock/simulated prices at startup.
        (function preloadTopPerformers() {
            const ranked = etfs
                .filter(e => e.needsDbHistoryFetch === false && e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.history && e.history.length >= 100)
                .sort((a, b) => b.r250 - a.r250)
                .slice(0, 3);
            if (ranked.length > 0) {
                window.chartMode = "comparison";
                window.selectedEtfs = ranked.map(e => e.ticker);
                updateComparisonChips();
                chartMainTitle.textContent = "Top 3 Best-Performing ETFs (1-Year)";
                drawComparisonChart();
            } else {
                drawDefaultChart();
            }
        })();

        // Update JSE market status dynamically
        updateJseMarketStatus();
        setInterval(updateJseMarketStatus, 30000);

        // Initialize Transaction Tracker
        await initTrackerSyncMode();

        setupEventListeners();

        // Auto-sync SENS dividend announcements from serverless Modal app at startup
        await syncDividendRegistryFromModal(true);

        // Load API key from localStorage if present
        const savedKey = localStorage.getItem("gemini_api_key");
        if (savedKey) {
            const pKeyInput = document.getElementById("portfolio-gemini-key");
            const bKeyInput = document.getElementById("builder-gemini-key");
            const aKeyInput = document.getElementById("ai-architect-gemini-key");
            if (pKeyInput) pKeyInput.value = savedKey;
            if (bKeyInput) bKeyInput.value = savedKey;
            if (aKeyInput) aKeyInput.value = savedKey;
        }

        if (searchInput) searchInput.value = "";
        const optSearchInput = document.getElementById("opt-search-input");
        if (optSearchInput) optSearchInput.value = "";

        initTickerTape();

        // Dismiss the splash loading overlay smoothly to reveal interactive interface
        sessionStorage.setItem("jse_initialized", "true");
        setProgress(100, "Initialisation complete! Welcome to JSE Analyzer.");
        setTimeout(() => {
            if (appLoadingOverlay) {
                appLoadingOverlay.classList.add("hide");
            }
            document.documentElement.style.cursor = "default";
        }, 600);
    }

    // --- DYNAMIC JSE MARKET STATUS ---
    function updateJseMarketStatus() {
        const statusEl = document.getElementById("market-status");
        if (!statusEl) return;

        // Get current time in Johannesburg (SAST = UTC+2)
        const now = new Date();
        const joburgTime = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Johannesburg" }));
        const day = joburgTime.getDay();
        const hour = joburgTime.getHours();
        const minute = joburgTime.getMinutes();
        const timeStr = joburgTime.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });

        const isWeekday = day >= 1 && day <= 5;
        const isPreMarket = isWeekday && hour >= 7 && hour < 9;
        const isMarketOpen = isWeekday && ((hour === 9 && minute >= 0) || (hour > 9 && hour < 17) || (hour === 17 && minute === 0));
        const isAfterHours = isWeekday && hour >= 17 && hour < 19;

        if (isMarketOpen) {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #10b981; box-shadow: 0 0 6px #10b981;"></span>Open - ${timeStr} SAST`;
            statusEl.className = "stat-val status-open";
            statusEl.style.color = "#10b981";
        } else if (isPreMarket) {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #f59e0b; box-shadow: 0 0 6px #f59e0b;"></span>Pre-Market - ${timeStr}`;
            statusEl.className = "stat-val";
            statusEl.style.color = "#f59e0b";
        } else if (isAfterHours) {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #8b5cf6; box-shadow: 0 0 6px #8b5cf6;"></span>After Hours - ${timeStr}`;
            statusEl.className = "stat-val";
            statusEl.style.color = "#8b5cf6";
        } else {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #ef4444;"></span>Closed`;
            statusEl.className = "stat-val";
            statusEl.style.color = "#ef4444";
        }
    }

    function loadCustomLocalRegistryEtfs() {
        try {
            const localCustoms = JSON.parse(localStorage.getItem("custom_registry_etfs") || "[]");
            localCustoms.forEach(newEtf => {
                if (!etfs.some(e => e.ticker === newEtf.ticker)) {
                    etfs.push(newEtf);
                }
            });
        } catch (e) {
            console.error("Failed to load custom local registry ETFs:", e);
        }
    }

    function setupEventListeners() {
        // Helper: toggle chart between sidebar & full-width banner
        const dashContainer = document.querySelector(".dashboard-main-container");
        function setChartExpanded(expanded) {
            if (!dashContainer) return;
            if (expanded) {
                dashContainer.classList.add("chart-expanded");
            } else {
                dashContainer.classList.remove("chart-expanded");
            }
            // Give browser a frame to apply layout, then resize the Chart.js instance
            requestAnimationFrame(() => {
                if (typeof chartInstance !== "undefined" && chartInstance) chartInstance.resize();
            });
        }

        // SPA App Main Nav Tabs Switcher
        if (appMainNav) {
            appMainNav.addEventListener("click", (e) => {
                const tab = e.target.closest(".nav-tab");
                if (!tab) return;

                appMainNav.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
                tab.classList.add("active");

                const targetTab = tab.dataset.tab;
                if (targetTab === "portfolios") {
                    if (window.selectedEtfs) window.selectedEtfs = [];
                    if (window.updateComparisonChips) window.updateComparisonChips();
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");
                    
                    portfoliosPanel.classList.remove("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    if (sensFeedPanel) sensFeedPanel.classList.add("hide");
                    
                    chartModeToggle.classList.remove("hide");
                    if (window.chartMode === "backtest") {
                        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.remove("hide");
                    }
                    setChartExpanded(true);

                    // Reset toggle button highlights
                    btnModeBacktest.classList.add("active");
                    btnModeFrontier.classList.remove("active");

                    // Re-render chart
                    if (window.activePortfolioId === "custom") {
                        recalculateCustomPortfolio();
                        if (parseInt(customAllocatedVal.textContent) === 100) {
                            backtestCustomPortfolio();
                        } else {
                            drawDefaultChart();
                        }
                    } else {
                        const currentPortfolioId = window.activePortfolioId || "aggressive";
                        renderPortfolioPanel(currentPortfolioId);
                        backtestPortfolio(currentPortfolioId);
                    }
                } else if (targetTab === "optimizer") {
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.remove("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    if (sensFeedPanel) sensFeedPanel.classList.add("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    if (window.optimizerFrontierPoints && window.optimizerFrontierPoints.length > 0) {
                        drawEfficientFrontier(window.optimizerFrontierPoints, window.optimizerOptimalPoint, window.optimizerCurrentPoint, window.optimizerMinVolPoint);
                    } else if (window.runMarkowitzSolver) {
                        window.runMarkowitzSolver();
                    } else {
                        showChartOverlay("Efficient Frontier Sandbox", "Select ETFs from the list below and click 'Run Markowitz Solver' to compile their frontier scatter plot.");
                    }
                } else if (targetTab === "tracker") {
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.remove("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.remove("hide");
                    if (sensFeedPanel) sensFeedPanel.classList.add("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    loadTrackerData();
                    renderDividendRegistry();
                } else if (targetTab === "sens-feed") {
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    if (sensFeedPanel) sensFeedPanel.classList.remove("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    if (window.renderSensFeedPanel) {
                        window.renderSensFeedPanel();
                    }
                    setTimeout(() => {
                        if (window.renderUsdZar12mChart) {
                            window.renderUsdZar12mChart();
                        }
                    }, 50);
                } else if (targetTab === "registry") {
                    explorerPanel.classList.remove("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.add("active-btn");

                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    if (sensFeedPanel) sensFeedPanel.classList.add("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                }
            });
        }

        // Toggle JSE Directory Sidebar / Tab click listener
        if (btnToggleExplorer) {
            btnToggleExplorer.addEventListener("click", () => {
                const regTab = appMainNav ? appMainNav.querySelector(`.nav-tab[data-tab="registry"]`) : null;
                if (regTab) {
                    regTab.click();
                } else {
                    gotoEtfRegistry();
                }
            });
        }

        // Explorer filters inputs
        if (searchInput) {
            searchInput.addEventListener("input", () => {
                renderEtfCards();
                const clearBtn = document.getElementById("search-clear-btn");
                if (clearBtn) clearBtn.classList.toggle("hide", searchInput.value === "");
            });
        }
        const searchClearBtn = document.getElementById("search-clear-btn");
        if (searchClearBtn) {
            searchClearBtn.addEventListener("click", () => {
                if (searchInput) { searchInput.value = ""; searchInput.focus(); }
                searchClearBtn.classList.add("hide");
                renderEtfCards();
            });
        }
        riskSelect.addEventListener("change", renderEtfCards);
        issuerSelect.addEventListener("change", renderEtfCards);
        sortSelect.addEventListener("change", renderEtfCards);

        // Bind table header clicks for sorting
        const headers = document.querySelectorAll(".etf-registry-table thead th[data-sort-key]");
        
        function updateHeaderSortingIndicators(activeKey, activeVal) {
            headers.forEach(th => {
                const indicator = th.querySelector(".sort-indicator");
                if (indicator) {
                    if (th.dataset.sortKey === activeKey) {
                        const isAsc = activeVal.endsWith("-asc");
                        indicator.textContent = isAsc ? " ▲" : " ▼";
                        indicator.style.opacity = "1";
                        indicator.style.color = "var(--accent)";
                    } else {
                        indicator.textContent = " ↕";
                        indicator.style.opacity = "0.3";
                        indicator.style.color = "inherit";
                    }
                }
            });
        }

        headers.forEach(th => {
            th.style.cursor = "pointer";
            th.addEventListener("click", () => {
                const key = th.dataset.sortKey;
                const currentVal = sortSelect.value;
                let newVal = "";
                
                // Toggle sorting direction or set default direction
                if (key === "ticker") {
                    newVal = currentVal === "ticker-asc" ? "ticker-desc" : "ticker-asc";
                } else if (key === "ter") {
                    newVal = currentVal === "ter-asc" ? "ter-desc" : "ter-asc";
                } else if (key === "yield") {
                    newVal = currentVal === "yield-desc" ? "yield-asc" : "yield-desc";
                } else if (key === "r30") {
                    newVal = currentVal === "r30-desc" ? "r30-asc" : "r30-desc";
                } else if (key === "r90") {
                    newVal = currentVal === "r90-desc" ? "r90-asc" : "r90-desc";
                } else if (key === "r180") {
                    newVal = currentVal === "r180-desc" ? "r180-asc" : "r180-desc";
                } else if (key === "rYtd") {
                    newVal = currentVal === "rYtd-desc" ? "rYtd-asc" : "rYtd-desc";
                } else if (key === "r250") {
                    newVal = currentVal === "r250-desc" ? "r250-asc" : "r250-desc";
                }
                
                sortSelect.value = newVal;
                // Dispatch event to trigger renderEtfCards and sort indicators
                sortSelect.dispatchEvent(new Event("change"));
            });
        });

        // Whenever sortSelect changes, update indicators as well
        sortSelect.addEventListener("change", () => {
            const val = sortSelect.value;
            const dashIndex = val.lastIndexOf("-");
            if (dashIndex !== -1) {
                const key = val.substring(0, dashIndex);
                updateHeaderSortingIndicators(key, val);
            }
        });

        // Backtester quickstart banner dismiss
        const qsBanner = document.getElementById("backtest-quickstart-banner");
        const qsDismissBtn = document.getElementById("backtest-qs-dismiss");
        if (qsBanner) {
            // Hide if previously dismissed
            if (localStorage.getItem("bt_qs_dismissed") === "1") {
                qsBanner.classList.add("hide");
            }
            if (qsDismissBtn) {
                qsDismissBtn.addEventListener("click", () => {
                    qsBanner.style.transition = "opacity 0.3s ease, transform 0.3s ease";
                    qsBanner.style.opacity = "0";
                    qsBanner.style.transform = "translateY(-8px)";
                    setTimeout(() => qsBanner.classList.add("hide"), 320);
                    localStorage.setItem("bt_qs_dismissed", "1");
                });
            }
        }

        // Class Chips click handlers
        classChips.addEventListener("click", (e) => {
            const chip = e.target.closest(".chip");
            if (!chip) return;

            classChips.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
            chip.classList.add("active");
            if (typeof window.setActiveClassFilter === "function") {
                window.setActiveClassFilter(chip.dataset.class);
            }

            renderEtfCards();
        });

        // Rebalance Checkbox change listener
        if (rebalanceCheckbox) {
            rebalanceCheckbox.addEventListener("change", () => {
                if (window.chartMode === "backtest") {
                    if (window.activePortfolioId === "custom") {
                        backtestCustomPortfolio();
                    } else {
                        backtestPortfolio(activePortfolioId);
                    }
                }
            });
        }

        // Timeframe selector
        timeframeContainer.addEventListener("click", (e) => {
            const btn = e.target.closest(".time-btn");
            if (!btn) return;

            timeframeContainer.querySelectorAll(".time-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            window.timeframeDays = parseInt(btn.dataset.days);

            // Re-render whichever chart mode is active
            if (window.chartMode === "comparison") {
                drawComparisonChart();
            } else if (window.chartMode === "backtest") {
                if (window.activePortfolioId === "custom") {
                    backtestCustomPortfolio();
                } else {
                    backtestPortfolio(activePortfolioId);
                }
            }
        });

        // Clear selection button
        clearChartBtn.addEventListener("click", drawDefaultChart);

        // Portfolio Tabs switching
        portfolioTabs.addEventListener("click", (e) => {
            const tab = e.target.closest(".portfolio-tab");
            if (!tab) return;

            const pId = tab.dataset.portfolio;
            if (!pId) return;

            portfolioTabs.querySelectorAll(".portfolio-tab").forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            window.activePortfolioId = pId;
            if (window.state) window.state.activePortfolioId = pId;

            // Reset chart mode visual toggles to Backtest Returns Curve by default
            if (btnModeBacktest) btnModeBacktest.classList.add("active");
            if (btnModeFrontier) btnModeFrontier.classList.remove("active");

            const aiArchitectCard = document.getElementById("ai-architect-card");
            const portfolioDetailsCard = document.getElementById("portfolio-details-card");
            const customBuilderCard = document.getElementById("custom-builder-card");

            if (pId === "custom") {
                if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");
                if (customBuilderCard) customBuilderCard.classList.remove("hide");
                if (aiArchitectCard) aiArchitectCard.classList.add("hide");

                if (window.populateBuilderPresetSelect) window.populateBuilderPresetSelect();

                // Set default custom chart backtest if balanced
                recalculateCustomPortfolio();

                // If custom builder already balanced, auto plot
                if (parseInt(customAllocatedVal.textContent) === 100) {
                    backtestCustomPortfolio();
                } else {
                    drawDefaultChart();
                }
            } else if (pId === "ai") {
                // AI Portfolio Architect — show prompt card, hide others & details card
                if (customBuilderCard) customBuilderCard.classList.add("hide");
                if (aiArchitectCard) aiArchitectCard.classList.remove("hide");
                if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");
                
                const creationForm = document.getElementById("ai-architect-creation-form");
                if (creationForm) creationForm.classList.remove("hide");

                // Check if we already have a generated AI portfolio — if so, show summary inside architect card
                const existingAiPortfolio = (window.portfolios || []).find(p => p.id === "ai" && p.aiGenerated);
                if (existingAiPortfolio) {
                    if (window.renderAiPortfolioSummary) window.renderAiPortfolioSummary(existingAiPortfolio);
                } else {
                    showChartOverlay(
                        "AI Portfolio Architect",
                        "Describe your investment goals below and click \"Generate Portfolio\" to create a custom AI-optimized JSE ETF strategy."
                    );
                }

                // Auto-check rebalancing for the AI Portfolio
                if (rebalanceCheckbox) rebalanceCheckbox.checked = true;

            } else {
                if (customBuilderCard) customBuilderCard.classList.add("hide");
                if (aiArchitectCard) aiArchitectCard.classList.add("hide");
                if (portfolioDetailsCard) portfolioDetailsCard.classList.remove("hide");

                renderPortfolioPanel(pId);

                // Auto trigger backtest for selected standard portfolio
                backtestPortfolio(pId);

                // Auto trigger AI holdings analysis for predefined portfolios!
                triggerAiHoldingsAnalysis("portfolio");

                if (window.generateAiPortfolioRationale) {
                    window.generateAiPortfolioRationale();
                }
            }

            // Sync SENS Feed if currently active
            if (sensFeedPanel && !sensFeedPanel.classList.contains("hide")) {
                if (window.renderSensFeedPanel) {
                    window.renderSensFeedPanel();
                }
            }
        });

        // Add interactive click behavior to Quick User Guide steps
        const helpStep1 = document.getElementById("help-step-1");
        const helpStep2 = document.getElementById("help-step-2");
        const helpStep3 = document.getElementById("help-step-3");

        if (helpStep1) {
            helpStep1.addEventListener("click", () => {
                const regNav = document.querySelector('.nav-tab[data-tab="registry"]');
                if (regNav) regNav.click();
            });
        }
        if (helpStep2) {
            helpStep2.addEventListener("click", () => {
                const backtestNav = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (backtestNav) backtestNav.click();
                const aggTab = document.querySelector('.portfolio-tab[data-portfolio="aggressive"]');
                if (aggTab) aggTab.click();
            });
        }
        if (helpStep3) {
            helpStep3.addEventListener("click", () => {
                const backtestNav = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (backtestNav) backtestNav.click();
                const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                if (customTab) customTab.click();
            });
        }

        // Backtest standard portfolio click
        backtestPortfolioBtn.addEventListener("click", () => {
            backtestPortfolio(activePortfolioId);
        });

        // Load predefined portfolio weights click
        const loadPortfolioWeightsBtn = document.getElementById("load-portfolio-weights-btn");
        if (loadPortfolioWeightsBtn) {
            loadPortfolioWeightsBtn.addEventListener("click", () => {
                const portfolio = (window.portfolios || []).find(p => p.id === window.activePortfolioId);
                if (!portfolio || !portfolio.allocations) return;

                // Copy allocations
                const newAllocations = { ...portfolio.allocations };
                window.customAllocations = newAllocations;
                saveCustomAllocations();

                // Switch portfolio tab view to custom
                const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                if (customTab) {
                    portfolioTabs.querySelectorAll(".portfolio-tab").forEach(t => t.classList.remove("active"));
                    customTab.classList.add("active");
                    window.activePortfolioId = "custom";
                    
                    // Show Custom Builder UI and hide standard portfolio details card
                    portfolioDetailsCard.classList.add("hide");
                    customBuilderCard.classList.remove("hide");

                    if (window.populateBuilderPresetSelect) window.populateBuilderPresetSelect();
                    if (window.handlePresetSelection) window.handlePresetSelection(portfolio.id);

                    // Render panel details
                    renderPortfolioPanel("custom");
                }

                // Trigger custom backtest
                backtestCustomPortfolio();

                alert(`Successfully loaded ${portfolio.name} weights into the Custom Builder portfolio! Feel free to modify the allocations.`);
            });
        }

        // Add ETF Custom Portfolio trigger
        addEtfBtn.addEventListener("click", addEtfToCustomPortfolio);

        // Optimize custom weights click listener
        optimizeCustomWeightsBtn.addEventListener("click", () => {
            optimizeCustomWeights();
        });

        // Paste custom weights click listener
        const pasteCustomWeightsBtn = document.getElementById("paste-custom-weights-btn");
        if (pasteCustomWeightsBtn) {
            pasteCustomWeightsBtn.addEventListener("click", pasteCopiedWeightsIntoBuilder);
        }

        // Backtest custom portfolio click
        backtestCustomBtn.addEventListener("click", backtestCustomPortfolio);

        // ─── AI Portfolio Architect: event listeners ───

        // Save API key to localStorage whenever user types it in AI Architect panel
        const aiArchitectKeyInput = document.getElementById("ai-architect-gemini-key");
        if (aiArchitectKeyInput) {
            aiArchitectKeyInput.addEventListener("input", () => {
                const val = aiArchitectKeyInput.value.trim();
                if (val.length > 10) {
                    localStorage.setItem("gemini_api_key", val);
                    // Also sync with other key inputs
                    const pKey = document.getElementById("portfolio-gemini-key");
                    const bKey = document.getElementById("builder-gemini-key");
                    if (pKey) pKey.value = val;
                    if (bKey) bKey.value = val;
                }
            });
        }

        // Prompt chips: clicking a chip populates the textarea
        const aiPromptChipsContainer = document.getElementById("ai-prompt-chips");
        if (aiPromptChipsContainer) {
            aiPromptChipsContainer.addEventListener("click", (e) => {
                const chip = e.target.closest(".ai-prompt-chip");
                if (!chip) return;
                const promptTextarea = document.getElementById("ai-architect-prompt");
                if (promptTextarea) {
                    promptTextarea.value = chip.dataset.prompt || "";
                    promptTextarea.focus();
                    // Highlight active chip
                    aiPromptChipsContainer.querySelectorAll(".ai-prompt-chip").forEach(c => c.style.background = "");
                    chip.style.background = "rgba(168,85,247,0.25)";
                    chip.style.borderColor = "rgba(168,85,247,0.6)";
                    chip.style.color = "#c084fc";
                }
            });
        }

        // Sub-Navigation Mode Toggle between Creation Process & Created Portfolio Analytics
        const navCreationBtn = document.getElementById("ai-nav-creation-btn");
        const navResultsBtn = document.getElementById("ai-nav-results-btn");
        const navBothBtn = document.getElementById("ai-nav-both-btn");
        const creationForm = document.getElementById("ai-architect-creation-form");
        const portfolioDetailsCard = document.getElementById("portfolio-details-card");

        // AI Architect tab initialization
        window.setAiArchitectMode = function() {
            const aiArchitectCard = document.getElementById("ai-architect-card");
            if (aiArchitectCard) aiArchitectCard.classList.remove("hide");
            const portfolioDetailsCard = document.getElementById("portfolio-details-card");
            if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");
        };

        // Generate Portfolio button
        const aiGenerateBtn = document.getElementById("ai-architect-generate-btn");
        if (aiGenerateBtn) {
            aiGenerateBtn.addEventListener("click", async () => {
                const promptTextarea = document.getElementById("ai-architect-prompt");
                const keyInput = document.getElementById("ai-architect-gemini-key");
                const errorEl = document.getElementById("ai-architect-error");
                const loadingOverlay = document.getElementById("ai-architect-loading-overlay");
                const loadingStep = document.getElementById("ai-architect-loading-step");
                const loadingProg = document.getElementById("ai-architect-progress");
                const loadingProgPct = document.getElementById("ai-architect-progress-pct");
                const aiArchitectCard = document.getElementById("ai-architect-card");
                const rederiveCheckbox = document.getElementById("ai-architect-rederive");
                const rederiveLabel = document.getElementById("ai-architect-rederive-label");

                const prompt = promptTextarea ? promptTextarea.value.trim() : "";
                const apiKey = keyInput ? keyInput.value.trim() : (localStorage.getItem("gemini_api_key") || "");

                // Clear error
                if (errorEl) { errorEl.textContent = ""; errorEl.classList.add("hide"); }

                // Basic validation
                if (!prompt || prompt.length < 10) {
                    if (errorEl) {
                        errorEl.textContent = "⚠ Please describe your investment goals in more detail before generating.";
                        errorEl.classList.remove("hide");
                    }
                    if (promptTextarea) promptTextarea.focus();
                    return;
                }
                if (!apiKey || apiKey.length < 10) {
                    if (errorEl) {
                        errorEl.textContent = "⚠ A Gemini API key is required. Enter your key above.";
                        errorEl.classList.remove("hide");
                    }
                    if (keyInput) keyInput.focus();
                    return;
                }

                // If Re-derive is checked, clear the cached weights for this prompt
                if (rederiveCheckbox && rederiveCheckbox.checked && window.clearMandateWeightsCache) {
                    window.clearMandateWeightsCache(prompt);
                    rederiveCheckbox.checked = false;
                }

                // Show loading overlay & lock page scroll
                if (loadingOverlay) loadingOverlay.classList.remove("hide");
                document.body.style.overflow = "hidden";
                if (loadingProg) loadingProg.style.width = "0%";
                if (loadingProgPct) loadingProgPct.textContent = "0%";
                aiGenerateBtn.disabled = true;
                aiGenerateBtn.style.opacity = "0.6";
                aiGenerateBtn.style.cursor = "not-allowed";

                const onProgress = (step, pct) => {
                    if (loadingStep) loadingStep.textContent = step;
                    if (loadingProg) loadingProg.style.width = `${pct}%`;
                    if (loadingProgPct) loadingProgPct.textContent = `${Math.round(pct)}%`;
                };

                try {
                    const portfolio = await window.generateAiDescribedPortfolio(prompt, apiKey, onProgress);

                    // Success — hide loading overlay
                    if (loadingOverlay) loadingOverlay.classList.add("hide");

                    // Keep standard portfolio details card hidden (AI Architect uses lean summary card)
                    const portfolioDetailsCard = document.getElementById("portfolio-details-card");
                    if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");

                    // Show the Re-derive toggle now that weights are cached
                    if (rederiveLabel) rederiveLabel.style.display = "flex";

                    // Auto-run backtest
                    backtestPortfolio("ai");

                    // Switch view to Created Portfolio Analytics mode
                    if (typeof setAiArchitectMode === "function") setAiArchitectMode("results");

                    // Trigger AI holdings analysis
                    triggerAiHoldingsAnalysis("portfolio");

                    // Make sure rebalance is checked
                    if (rebalanceCheckbox) rebalanceCheckbox.checked = true;

                    // Move AI Portfolio Card to top of viewport
                    setTimeout(() => {
                        const aiCardEl = document.getElementById("ai-architect-card");
                        if (aiCardEl) {
                            aiCardEl.scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                    }, 100);

                } catch (err) {
                    // Hide loading overlay
                    if (loadingOverlay) loadingOverlay.classList.add("hide");

                    // Show error message
                    if (errorEl) {
                        errorEl.textContent = `❌ ${err.message}`;
                        errorEl.classList.remove("hide");
                    }
                    console.error("[ai-architect] Generation failed:", err);
                } finally {
                    document.body.style.overflow = "";
                    if (loadingOverlay) loadingOverlay.classList.add("hide");
                    aiGenerateBtn.disabled = false;
                    aiGenerateBtn.style.opacity = "1";
                    aiGenerateBtn.style.cursor = "pointer";
                    if (loadingProg) loadingProg.style.width = "0%";
                    if (loadingProgPct) loadingProgPct.textContent = "0%";
                }
            });
        }



        // Chart Mode buttons click listeners
        btnModeBacktest.addEventListener("click", () => {
            if (window.selectedEtfs) window.selectedEtfs = [];
            if (window.updateComparisonChips) window.updateComparisonChips();
            btnModeBacktest.classList.add("active");
            btnModeFrontier.classList.remove("active");
            if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.remove("hide");
            if (window.activePortfolioId === "custom") {
                backtestCustomPortfolio();
            } else {
                backtestPortfolio(activePortfolioId);
            }
        });

        btnModeFrontier.addEventListener("click", () => {
            if (window.selectedEtfs) window.selectedEtfs = [];
            if (window.updateComparisonChips) window.updateComparisonChips();
            btnModeFrontier.classList.add("active");
            btnModeBacktest.classList.remove("active");
            if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");

            const activeId = window.activePortfolioId || "custom";

            const runMptForPortfolio = (portObj) => {
                if (portObj && portObj.frontierPoints && portObj.frontierPoints.length > 0) {
                    drawEfficientFrontier(portObj.frontierPoints, portObj.optimalPoint, portObj.currentPoint || window.customCurrentPoint, portObj.minVolPoint);
                    return;
                }

                // Extract allocations for this portfolio
                let allocs = {};
                if (portObj && portObj.allocations) {
                    allocs = { ...portObj.allocations };
                } else if (portObj && portObj.weights) {
                    if (Array.isArray(portObj.weights)) {
                        portObj.weights.forEach(w => {
                            if (w && w.ticker) allocs[w.ticker] = Math.round((w.weight || w.pct || 0) * 100);
                        });
                    }
                } else if (window.customAllocations) {
                    allocs = { ...window.customAllocations };
                }

                const tickers = Object.keys(allocs);
                if (tickers.length >= 2) {
                    showChartOverlay("Compiling MPT Frontier", "Solving daily covariance matrices and simulating 3,000 Markowitz frontier boundary points...");
                    setTimeout(() => {
                        const savedCustom = { ...window.customAllocations };
                        window.customAllocations = allocs;
                        if (window.optimizeCustomWeights) window.optimizeCustomWeights(false);
                        window.customAllocations = savedCustom;

                        if (portObj) {
                            portObj.frontierPoints = window.customFrontierPoints;
                            portObj.optimalPoint = window.customOptimalPoint;
                            portObj.minVolPoint = window.customMinVolPoint;
                            portObj.currentPoint = window.customCurrentPoint;
                        }

                        const targetPoint = (portObj && portObj.currentPoint) ? portObj.currentPoint : window.customCurrentPoint;

                        if (window.customFrontierPoints && window.customFrontierPoints.length > 0) {
                            drawEfficientFrontier(window.customFrontierPoints, window.customOptimalPoint, targetPoint, window.customMinVolPoint);
                        }
                    }, 50);
                } else {
                    showChartOverlay("Portfolio Frontier Requires 2+ Assets", "Add at least 2 assets to your portfolio to compute the Markowitz Efficient Frontier scatter plot.");
                }
            };

            if (activeId === "ai") {
                const aiPortfolio = (window.portfolios || portfolios || []).find(p => p.id === "ai") || window.activeAiPortfolio;
                runMptForPortfolio(aiPortfolio);
            } else if (activeId === "custom") {
                runMptForPortfolio(null);
            } else {
                const port = (window.portfolios || portfolios || []).find(p => p.id === activeId);
                runMptForPortfolio(port);
            }
        });

        // Rebalance Checkbox change listener
        if (rebalanceCheckbox) {
            rebalanceCheckbox.addEventListener("change", () => {
                if (window.chartMode === "backtest") {
                    if (window.activePortfolioId === "custom") {
                        backtestCustomPortfolio();
                    } else {
                        backtestPortfolio(activePortfolioId);
                    }
                }
            });
        }

        // Log Scale Checkbox change listener
        const logScaleCheckbox = document.getElementById("log-scale-checkbox");
        if (logScaleCheckbox) {
            logScaleCheckbox.addEventListener("change", () => {
                if (window.chartMode === "backtest") {
                    if (window.activePortfolioId === "custom") {
                        backtestCustomPortfolio();
                    } else {
                        backtestPortfolio(activePortfolioId);
                    }
                }
            });
        }

        // Custom Portfolio Builder Issuer Filter trigger
        const builderIssuerFilter = document.getElementById("builder-issuer-filter");
        builderIssuerFilter.addEventListener("change", populateBuilderSelectOptions);




        // Download Daily & Monthly Historical price logs
        const downloadDailyBtn = document.getElementById("download-daily-btn");
        if (downloadDailyBtn) {
            downloadDailyBtn.addEventListener("click", () => {
                downloadHistoricalData("daily");
            });
        }

        const downloadMonthlyBtn = document.getElementById("download-monthly-btn");
        if (downloadMonthlyBtn) {
            downloadMonthlyBtn.addEventListener("click", () => {
                downloadHistoricalData("monthly");
            });
        }

        // Bind AI Analyst Click Listeners
        const portfolioAiBtn = document.getElementById("portfolio-ai-btn");
        if (portfolioAiBtn) {
            portfolioAiBtn.addEventListener("click", () => triggerAiHoldingsAnalysis("portfolio"));
        }

        const builderAiBtn = document.getElementById("builder-ai-btn");
        if (builderAiBtn) {
            builderAiBtn.addEventListener("click", () => triggerAiHoldingsAnalysis("builder"));
        }

        const portfolioAiDownloadBtn = document.getElementById("portfolio-ai-download-btn");
        if (portfolioAiDownloadBtn) {
            portfolioAiDownloadBtn.addEventListener("click", () => downloadAiReport("portfolio"));
        }

        const builderAiDownloadBtn = document.getElementById("builder-ai-download-btn");
        if (builderAiDownloadBtn) {
            builderAiDownloadBtn.addEventListener("click", () => downloadAiReport("builder"));
        }

        const portfolioKeyInput = document.getElementById("portfolio-gemini-key");
        const builderKeyInput = document.getElementById("builder-gemini-key");

        async function handleGeminiKeyChange(value) {
            window.handleGeminiKeyChange = handleGeminiKeyChange;
            localStorage.setItem("gemini_api_key", value);

            const pKey = document.getElementById("portfolio-gemini-key");
            if (pKey && pKey.value !== value) pKey.value = value;

            const bKey = document.getElementById("builder-gemini-key");
            if (bKey && bKey.value !== value) bKey.value = value;

            const rKey = document.getElementById("registry-gemini-key");
            if (rKey && rKey.value !== value) rKey.value = value;

            const ratingKey = document.getElementById("issuer-rating-gemini-key");
            if (ratingKey && ratingKey.value !== value) ratingKey.value = value;

            console.log("[app] Gemini key updated, re-compiling predefined portfolios...");
            try {
                await compileDynamicPredefinedPortfolios();
                await computeAiPortfolioData();
                if (window.state && window.state.activePortfolioId) {
                    await renderPortfolioPanel(window.state.activePortfolioId);
                }
                console.log("[app] Predefined portfolios re-compiled successfully.");
            } catch (e) {
                console.error("[app] Failed to re-compile predefined portfolios:", e);
            }
        }
        window.handleGeminiKeyChange = handleGeminiKeyChange;
        
        if (portfolioKeyInput) {
            portfolioKeyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                handleGeminiKeyChange(value);
            });
        }
        
        if (builderKeyInput) {
            builderKeyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                handleGeminiKeyChange(value);
            });
        }

        // Markowitz Optimizer Event Listeners
        const optRunBtn = document.getElementById("opt-run-btn");
        if (optRunBtn) {
            optRunBtn.addEventListener("click", runMarkowitzOptimization);
        }

        const optMsLoadBtn = document.getElementById("opt-ms-load-btn");
        if (optMsLoadBtn) {
            optMsLoadBtn.addEventListener("click", () => loadOptimizerWeightsIntoBuilder("ms"));
        }

        const optMsCopyBtn = document.getElementById("opt-ms-copy-btn");
        if (optMsCopyBtn) {
            optMsCopyBtn.addEventListener("click", () => copyOptimizerWeights("ms"));
        }

        const optMvLoadBtn = document.getElementById("opt-mv-load-btn");
        if (optMvLoadBtn) {
            optMvLoadBtn.addEventListener("click", () => loadOptimizerWeightsIntoBuilder("mv"));
        }

        const optMvCopyBtn = document.getElementById("opt-mv-copy-btn");
        if (optMvCopyBtn) {
            optMvCopyBtn.addEventListener("click", () => copyOptimizerWeights("mv"));
        }

        const optSbLoadBtn = document.getElementById("opt-sb-load-btn");
        if (optSbLoadBtn) {
            optSbLoadBtn.addEventListener("click", () => loadOptimizerWeightsIntoBuilder("sb"));
        }

        const optSbCopyBtn = document.getElementById("opt-sb-copy-btn");
        if (optSbCopyBtn) {
            optSbCopyBtn.addEventListener("click", () => copyOptimizerWeights("sb"));
        }

        // Call module-specific event listener setups
        if (window.initRegistryEventListeners) window.initRegistryEventListeners();
        if (window.initTrackerEventListeners) window.initTrackerEventListeners();
    }

    function gotoEtfRegistry(tickerSymbol) {
        const ticker = tickerSymbol ? tickerSymbol.toUpperCase().trim() : "";
        
        const explorerPanel = document.querySelector(".explorer-panel");
        const splitGrid = document.querySelector(".dashboard-split-grid");
        const btnToggleExplorer = document.getElementById("btn-toggle-explorer");
        const appMainNav = document.getElementById("app-main-nav");

        const portfoliosPanel = document.querySelector(".portfolios-panel");
        const optimizerPanel = document.querySelector(".optimizer-panel");
        const trackerPanel = document.getElementById("tracker-panel");
        const dividendExplorerPanel = document.getElementById("dividend-explorer-panel");
        const sensFeedPanel = document.getElementById("sens-feed-panel");
        const chartModeToggle = document.getElementById("chart-mode-toggle");
        const rebalanceToggleWrapper = document.getElementById("rebalance-toggle-wrapper");

        // 1. Activate registry tab in main nav so ONLY ETF Registry is displayed
        if (appMainNav) {
            appMainNav.querySelectorAll(".nav-tab").forEach(t => {
                if (t.dataset.tab === "registry") {
                    t.classList.add("active");
                } else {
                    t.classList.remove("active");
                }
            });
        }

        // Hide ALL other workspace panels
        if (portfoliosPanel) portfoliosPanel.classList.add("hide");
        if (optimizerPanel) optimizerPanel.classList.add("hide");
        if (trackerPanel) trackerPanel.classList.add("hide");
        if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
        if (sensFeedPanel) sensFeedPanel.classList.add("hide");

        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");

        // 2. Display ONLY explorerPanel (ETF Registry) full-width
        if (explorerPanel) {
            explorerPanel.classList.remove("hide");
            if (splitGrid) splitGrid.classList.remove("show-explorer");
            if (btnToggleExplorer) btnToggleExplorer.classList.add("active-btn");

            requestAnimationFrame(() => {
                if (typeof chartInstance !== "undefined" && chartInstance) chartInstance.resize();
            });
            explorerPanel.scrollIntoView({ behavior: "smooth", block: "start" });
        }

        if (!ticker) return;

        // 3. Search or filter for this ticker in registry if needed
        const etfTableBody = document.getElementById("etf-table-body");
        let targetRow = etfTableBody ? etfTableBody.querySelector(`tr[data-ticker="${ticker}"]`) : null;

        // If row isn't visible in DOM because of filter/search, set search input to this ticker
        if (!targetRow && window.searchInput) {
            window.searchInput.value = ticker;
            window.searchInput.dispatchEvent(new Event("input", { bubbles: true }));
            targetRow = etfTableBody ? etfTableBody.querySelector(`tr[data-ticker="${ticker}"]`) : null;
        }

        // 4. Trigger row click and highlight
        if (targetRow) {
            targetRow.click();
            targetRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else if (typeof window.showEtfDetails === "function") {
            window.showEtfDetails(ticker);
        }
    }

    function initTickerTape() {
        const tickerContent = document.getElementById("etf-ticker-content");
        if (!tickerContent) return;

        const etfsList = window.etfs || [];
        if (etfsList.length === 0) return;

        const isUsd = (window.state && window.state.currencyMode === "USD") || (typeof state !== "undefined" && state.currencyMode === "USD");
        const rate = (window.state && window.state.usdZarRate) || (typeof state !== "undefined" && state.usdZarRate) || 16.47;
        const prefix = isUsd ? "$" : "R";

        // Display the top 20 performing ETFs by 1-year return (r250) for readable, smooth speed
        const sortedEtfs = [...etfsList]
            .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250))
            .sort((a, b) => b.r250 - a.r250)
            .slice(0, 20);

        const items = sortedEtfs.map(etf => {
            const history = etf.history || [];
            const latestZar = history.length > 0 ? history[history.length - 1] : 100.0;
            const yesterdayZar = history.length > 1 ? history[history.length - 2] : latestZar;

            const latestPrice = isUsd ? (latestZar / rate) : latestZar;
            const yesterdayPrice = isUsd ? (yesterdayZar / rate) : yesterdayZar;
            const diff = latestPrice - yesterdayPrice;
            const pct = yesterdayZar !== 0 ? ((latestZar - yesterdayZar) / yesterdayZar) * 100 : 0.0;
            return {
                ticker: etf.ticker,
                price: latestPrice,
                diff: diff,
                pct: pct
            };
        });

        const buildItemsHtml = (list) => {
            return list.map(item => {
                const sign = item.diff >= 0 ? "+" : "";
                const changeClass = item.diff >= 0 ? "pos" : "neg";
                const icon = item.diff >= 0 ? "▲" : "▼";
                return `
                    <div class="ticker-item" data-ticker="${item.ticker}" title="Click to view ${item.ticker} in ETF Registry">
                        <span class="ticker-ticker">${item.ticker}</span>
                        <span class="ticker-price">${prefix}${item.price.toFixed(2)}</span>
                        <span class="ticker-change ${changeClass}">${icon} ${sign}${item.pct.toFixed(2)}%</span>
                    </div>
                `;
            }).join("");
        };

        const singleSetHtml = buildItemsHtml(items);
        tickerContent.innerHTML = singleSetHtml + singleSetHtml + singleSetHtml;

        // Attach click listener for ticker tape items
        if (!tickerContent.dataset.listenerAttached) {
            tickerContent.dataset.listenerAttached = "true";
            tickerContent.addEventListener("click", (e) => {
                const item = e.target.closest(".ticker-item");
                if (item) {
                    const ticker = item.dataset.ticker || (item.querySelector(".ticker-ticker") ? item.querySelector(".ticker-ticker").textContent.trim() : "");
                    gotoEtfRegistry(ticker);
                }
            });
        }
    }

// ─── Global Bindings ───
window.init = init;
window.updateJseMarketStatus = updateJseMarketStatus;
window.loadCustomLocalRegistryEtfs = loadCustomLocalRegistryEtfs;
window.setupEventListeners = setupEventListeners;
window.gotoEtfRegistry = gotoEtfRegistry;
window.initTickerTape = initTickerTape;




document.addEventListener("DOMContentLoaded", () => {
  checkSessionAndLaunch();

  // Fetch live FRED spot rate to keep global state.usdZarRate in 100% sync
  fetch('/api/exchange-rate')
      .then(r => r.ok ? r.json() : null)
      .then(data => {
          if (data && data.rate) {
              const liveFx = parseFloat(data.rate);
              if (!isNaN(liveFx)) {
                  if (typeof state !== "undefined") state.usdZarRate = liveFx;
                  if (window.state) window.state.usdZarRate = liveFx;

                  if (data.history12m && data.history12m.length > 0) {
                      const startFx = parseFloat(data.history12m[0].rate);
                      if (!isNaN(startFx) && startFx > 0) {
                          const fxChg = (liveFx - startFx) / startFx;
                          if (typeof state !== "undefined") state.fxChange1y = fxChg;
                          if (window.state) window.state.fxChange1y = fxChg;
                      }
                  }

                  if (window.initTickerTape) window.initTickerTape();
                  if (window.renderEtfRegistry) window.renderEtfRegistry();
              }
          }
      })
      .catch(e => console.warn('[app.js] FX sync error:', e));

  const urlParams = new URLSearchParams(window.location.search);
  const paramTicker = urlParams.get("ticker");
  if (paramTicker || window.location.hash === "#registry") {
      setTimeout(() => {
          gotoEtfRegistry(paramTicker);
      }, 600);
  }
});
