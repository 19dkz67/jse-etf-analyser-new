// JSE ETF INVESTMENT DASHBOARD - CLIENT ENGINE
// Handles state, filters, UI rendering, Chart.js coordination, and mathematical backtesting

document.addEventListener("DOMContentLoaded", () => {
    // Safety fallback for Lucide icons library if CDN fails to load
    if (typeof lucide === "undefined" || !window.lucide) {
        window.lucide = {
            createIcons: function() {
                console.warn("[warning] Lucide icons SDK failed to load. Skipping icon creation.");
            }
        };
    }
    
    // Safety fallback for Chart.js if CDN fails to load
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

    // --- DATABASE CREDENTIALS (SUPABASE CONFIG) ---
    // Loaded dynamically from /api/config on startup. Hardcoded values are fallbacks only.
    let SUPABASE_URL = "https://swkwxeobnxgfhmvjwcmm.supabase.co";
    let SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";

    // --- SUPABASE SINGLETON ---
    // The Supabase JS client is stateless and safe to reuse. Creating it once avoids
    // redundant constructor calls that were previously scattered across 20+ functions.
    let _supabaseClient = null;
    let isDbOffline = false;

    /** Returns true when Supabase credentials are available and the SDK is loaded. */
    function isDbAvailable() {
        return !isDbOffline && !!(window.supabase && SUPABASE_URL && SUPABASE_KEY && SUPABASE_URL.trim() !== "");
    }

    /** Returns the shared Supabase client, constructing it lazily on first call. */
    function getSupabaseClient() {
        if (!_supabaseClient && isDbAvailable()) {
            _supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
        }
        return _supabaseClient;
    }

    /** Call whenever SUPABASE_URL or SUPABASE_KEY is updated so the singleton is recreated. */
    function resetSupabaseClient() {
        _supabaseClient = null;
    }

    // --- APPLICATION STATE ---
    let etfs = []; // Loaded from database or local fallback
    let portfolios = []; // Loaded from database or local fallback
    let selectedEtfs = []; // Tickers selected in comparison mode
    let historicalHoldings = []; // Cached factsheets and quarterly historical holdings
    let activePortfolioId = "aggressive"; // Active tab
    let timeframeDays = 250; // Active timeframe (1M: 21, 3M: 63, 6M: 126, 1Y: 250)
    let customAllocations = {}; // Custom portfolio state: { TICKER: weight }
    let currentUser = null; // Currently logged in user (Supabase session or local mock storage)
    try {
        const savedAllocations = localStorage.getItem("jse_etf_custom_allocations");
        if (savedAllocations) {
            customAllocations = JSON.parse(savedAllocations);
        }
    } catch (e) {
        console.error("Failed to parse saved custom allocations:", e);
    }

    function saveCustomAllocations() {
        localStorage.setItem("jse_etf_custom_allocations", JSON.stringify(customAllocations));
    }
    let customFrontierPoints = []; // MPT frontier scatter cloud
    let customOptimalPoint = null; // MPT optimal point
    let customCurrentPoint = null; // MPT current point
    let chartInstance = null;
    let miniChartInstance = null;
    let chartMode = "comparison"; // "comparison" (multiple % returns) OR "backtest" (ZAR portfolio value) OR "frontier" (scatter)
    let isolatedDatasetIndex = null; // Track index of dataset isolated in the subtitle
    let aiAnalysisRequestCount = 0; // Prevent race conditions on fast tab switching

    // --- TRANSACTION TRACKER STATE ---
    let trackerTransactions = [];
    let trackerCashLedger = [];
    let trackerSyncMode = "local"; // "local" OR "supabase"
    let pricesData = [];
    let dividendRegistry = [];
    let dividendSyncMode = "local"; // "local" OR "supabase"
    let dripEnabled = true;
    let chartAnchorDate = "2026-06-10"; // Dynamic calendar anchor defaulting to June 10, 2026
    let currentCashBalance = 0;

    // --- PRICE OUTLIER FILTER (rolling median, window=5) ---
    // Removes anomalous Yahoo Finance data points (e.g. currency scale flips causing 99% drops)
    // by replacing values that deviate from the rolling median by a factor > 3 with linear interpolation.
    function filterPriceOutliers(prices) {
        if (!prices || prices.length < 5) return prices;
        const result = prices.slice();
        const window = 5;
        for (let i = 0; i < result.length; i++) {
            const start = Math.max(0, i - Math.floor(window / 2));
            const end = Math.min(result.length - 1, i + Math.floor(window / 2));
            const slice = result.slice(start, end + 1).slice().sort((a, b) => a - b);
            const median = slice[Math.floor(slice.length / 2)];
            if (median > 0 && (result[i] > median * 3 || result[i] < median / 3)) {
                result[i] = null; // mark for interpolation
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

    // --- YEAR-TO-DATE (YTD) PRICE RETURN CALCULATOR ---
    function calculateYtdReturn(etf) {
        if (!etf || !etf.history || !etf.historyDates || etf.history.length === 0 || etf.historyDates.length === 0) {
            return null;
        }
        const latestPrice = etf.history[etf.history.length - 1];
        const latestDate = etf.historyDates[etf.historyDates.length - 1];
        if (!latestDate) return null;
        
        const latestYear = latestDate.split('-')[0];
        const startOfYearStr = `${latestYear}-01-01`;
        
        const startIdx = etf.historyDates.findIndex(date => date >= startOfYearStr);
        if (startIdx === -1 || startIdx >= etf.history.length) {
            return null;
        }
        
        const baselinePrice = etf.history[startIdx];
        if (!baselinePrice || baselinePrice === 0) return null;
        
        return parseFloat(((latestPrice - baselinePrice) / baselinePrice * 100).toFixed(2));
    }

    // --- LAZY LOAD PRICE HISTORY FROM SUPABASE ON DEMAND ---
    async function ensureEtfHistoryLoaded(ticker) {
        const etf = etfs.find(e => e.ticker === ticker);
        if (!etf) return;
        if (!etf.needsDbHistoryFetch) return;

        try {
            if (isDbAvailable()) {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etf_price_history')
                    .select('trading_date, close_price')
                    .eq('etf_ticker', ticker)
                    .order('trading_date', { ascending: true })
                    .range(0, 2999);

                if (error) throw error;

                if (data && data.length > 0) {
                    const rawPrices = data.map(p => parseFloat(p.close_price));
                    etf.history = filterPriceOutliers(rawPrices);
                    etf.historyDates = data.map(p => p.trading_date);
                    etf.needsDbHistoryFetch = false;
                    console.log(`[sync] Lazy loaded live price history from Supabase for ${ticker} (${etf.history.length} records).`);
                    
                    // Recalculate statistics for this ETF based on fetched price history
                    const current = etf.history[etf.history.length - 1];
                    const d30 = etf.history[etf.history.length - 21] || etf.history[0];
                    const d90 = etf.history[etf.history.length - 63] || etf.history[0];
                    const d180 = etf.history[etf.history.length - 126] || etf.history[0];

                    etf.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
                    etf.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
                    etf.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
                    etf.rYtd = calculateYtdReturn(etf);
                    if (etf.history.length >= 250) {
                        const d250 = etf.history[etf.history.length - 250];
                        etf.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
                    } else {
                        etf.r250 = null;
                    }
                }
            }
        } catch (err) {
            console.warn(`[warning] Failed to lazy-load price history from Supabase for ${ticker}:`, err.message || err);
        }
    }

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
    const portfolioDetailsCard = document.querySelector(".portfolio-details-card:not(#custom-builder-card)");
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
    const strategiesPanel = document.getElementById("strategies-panel");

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

    // AI Frontier Optimizer State Variables
    let optimizerFrontierPoints = [];
    let optimizerOptimalPoint = null;
    let optimizerMinVolPoint = null;
    let optimizerCurrentPoint = null;
    let optimizerSelectedTickers = [];
    let optimizerResultsTickers = [];
    let optimizerSimulations = [];
    let optimizerOptimalWeights = null;
    let optimizerMinVolWeights = null;
    let optimizerCurrentWeights = null;

    // --- DATE LABELS GENERATOR ---
    // Generate authentic trading date labels ending on May 24, 2026 (skipping weekends)
    function generateTradingDates(count, offset = 0) {
        const dates = [];
        let current = new Date(chartAnchorDate);

        // Apply offset if needed
        if (offset > 0) {
            current.setDate(current.getDate() - offset);
        }

        while (dates.length < count) {
            const day = current.getDay();
            if (day !== 0 && day !== 6) { // Skip Sat and Sun
                dates.push(current.toLocaleDateString("en-ZA", { day: 'numeric', month: 'short', year: 'numeric' }));
            }
            current.setDate(current.getDate() - 1);
        }
        return dates.reverse();
    }

    // --- DYNAMIC AI PORTFOLIO SOLVER ON DYNAMIC DATA ---
    function computeAiPortfolioData() {
        // Sort ETFs by 1-year return descending to find the top assets from the fetched database data
        const sortedEtfs = [...etfs].filter(e => e.r250 !== undefined).sort((a, b) => b.r250 - a.r250);
        const universe = sortedEtfs.slice(0, 4);
        const n = universe.length;
        if (n === 0) return;

        const dailyReturns = [];
        const meanReturns = [];

        const minLen = Math.max(2, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            for (let i = 1; i < prices.length; i++) {
                const r = (prices[i] - prices[i - 1]) / prices[i - 1];
                returns.push(r);
                sum += r;
            }
            dailyReturns.push(returns);
            meanReturns.push(sum / returns.length);
        });

        const covMatrix = [];
        const len = dailyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = covSum / (len - 1);
            }
        }

        const riskFreeRateAnnual = 0.07;
        let bestSharpe = -Infinity;
        let bestWeights = Array(n).fill(1 / n);
        let bestReturnAnnual = 0;
        let bestVolAnnual = 0;
        const frontierPoints = [];

        let hash = 999;
        function deterministicRng() {
            let x = Math.sin(hash++) * 10000;
            return x - Math.floor(x);
        }

        for (let sim = 0; sim < 3000; sim++) {
            let rawWeights = [];
            let sumWeights = 0;
            for (let i = 0; i < n; i++) {
                const w = deterministicRng();
                rawWeights.push(w);
                sumWeights += w;
            }
            const weights = rawWeights.map(w => w / sumWeights);

            let portDailyReturn = 0;
            for (let i = 0; i < n; i++) {
                portDailyReturn += weights[i] * meanReturns[i];
            }
            const portReturnAnnual = portDailyReturn * 250;

            let portVariance = 0;
            for (let i = 0; i < n; i++) {
                for (let j = 0; j < n; j++) {
                    portVariance += weights[i] * weights[j] * covMatrix[i][j];
                }
            }
            const portVolDaily = Math.sqrt(Math.max(0, portVariance));
            const portVolAnnual = portVolDaily * Math.sqrt(250);

            const sharpe = portVolAnnual > 0.0001 ? (portReturnAnnual - riskFreeRateAnnual) / portVolAnnual : -99;

            if (sim % 4 === 0 && portVolAnnual > 0) {
                frontierPoints.push({
                    x: parseFloat((portVolAnnual * 100).toFixed(2)),
                    y: parseFloat((portReturnAnnual * 100).toFixed(2))
                });
            }

            if (sharpe > bestSharpe) {
                bestSharpe = sharpe;
                bestWeights = weights;
                bestReturnAnnual = portReturnAnnual;
                bestVolAnnual = portVolAnnual;
            }
        }

        const allocations = {};
        let allocatedSum = 0;
        universe.forEach((etf, idx) => {
            const weightPct = Math.round(bestWeights[idx] * 100);
            allocations[etf.ticker] = weightPct;
            allocatedSum += weightPct;
        });

        if (allocatedSum !== 100) {
            const diff = 100 - allocatedSum;
            const firstTicker = universe[0].ticker;
            allocations[firstTicker] += diff;
        }

        const aiPortfolio = {
            id: "ai",
            name: "AI Optimized Portfolio",
            tagline: "Markowitz Tangency Strategy",
            risk: "High",
            description: `Constructed dynamically via the **Markowitz Efficient Frontier optimizer** from database price streams. The engine simulated 3,000 portfolio boundary iterations over our top performing universe (${universe.map(e => e.ticker).join(", ")}) to maximize risk-adjusted yields.`,
            rationale: `Efficient Frontier Solved! **Max Sharpe Ratio: ${bestSharpe.toFixed(2)}** (Expected Return: **${(bestReturnAnnual * 100).toFixed(1)}%**, Annualized Volatility: **${(bestVolAnnual * 100).toFixed(1)}%**). Restructured allocations are: ${universe.map(e => `${e.ticker} (${allocations[e.ticker]}%)`).join(" | ")}.`,
            allocations: allocations,
            optimalPoint: {
                x: parseFloat((bestVolAnnual * 100).toFixed(2)),
                y: parseFloat((bestReturnAnnual * 100).toFixed(2)),
                label: "AI Optimized Portfolio (Max Sharpe)"
            },
            frontierPoints: frontierPoints
        };

        portfolios.unshift(aiPortfolio);
    }

    // --- DYNAMIC PREDEFINED PORTFOLIOS COMPILER ---
    function selectEtf(filterFn, sortByField, count, fallbackPool = []) {
        let matches = etfs.filter(filterFn);
        matches.sort((a, b) => (b[sortByField] || 0) - (a[sortByField] || 0));
        let result = matches.slice(0, count);
        if (result.length < count) {
            let remaining = count - result.length;
            let usedTickers = new Set(result.map(e => e.ticker));
            let pool = fallbackPool.filter(e => !usedTickers.has(e.ticker));
            pool.sort((a, b) => (b[sortByField] || 0) - (a[sortByField] || 0));
            result = result.concat(pool.slice(0, remaining));
        }
        return result;
    }

    function compileDynamicPredefinedPortfolios() {
        const fallbackPortfolios = [
            {
                id: "aggressive",
                name: "Aggressive Portfolio",
                tagline: "Capital Maximiser",
                risk: "High",
                description: "Optimised for aggressive wealth compounding. Heavily exposes capital to global disruptive tech indices, high-growth emerging markets, and volatile JSE commodity assets.",
                rationale: "Designed for investors with long-term horizons who seek high-beta growth assets.",
                allocations: { "SYG4IR": 30, "SYG500": 20, "STXRES": 15, "STXNDA": 15, "STXIND": 10, "NGPLT": 10 }
            },
            {
                id: "growth",
                name: "Growth Portfolio",
                tagline: "Wealth Accumulator",
                risk: "Medium-High",
                description: "A classic balanced equity portfolio combining domestic JSE leaders with global developed blue chips.",
                rationale: "The Growth portfolio strikes a healthy equilibrium between local and international equity markets.",
                allocations: { "STXWDM": 35, "STX40": 30, "SYG500": 15, "STXDIV": 10, "GLD": 10 }
            },
            {
                id: "stable",
                name: "Stable Portfolio",
                tagline: "Capital Preserver",
                risk: "Low-Medium",
                description: "Emphasizes capital preservation, income safety, and purchasing-power defense. Balanced heavily toward high-yielding SA government bonds, cash, and global sovereigns.",
                rationale: "Perfect for pre-retirement planning or capital storage, prioritizing stable fixed-income assets.",
                allocations: { "STXGVI": 25, "STXTRA": 25, "STXILB": 20, "ETFUSD": 15, "STX40": 10, "GLD": 5 }
            },
            {
                id: "income",
                name: "Income Generating",
                tagline: "Dividend Machine",
                risk: "Medium",
                description: "Specially formulated to maximize regular, liquid payouts. Spreads capital across high-yield JSE dividend equities, local property trusts, sovereign bonds, and cash.",
                rationale: "Tailored for income-focused individuals requiring steady cash distributions.",
                allocations: { "STXDIV": 30, "STXPRO": 25, "STXGVI": 25, "STXTRA": 15, "SYGP": 5 }
            }
        ];

        if (!etfs || etfs.length < 4) {
            console.warn("[warning] ETF universe too small for dynamic portfolio compilation. Using static fallbacks.");
            portfolios = fallbackPortfolios;
            return;
        }

        const generalPool = [...etfs].sort((a, b) => (b.r250 || 0) - (a.r250 || 0));

        // 1. COMPILING AGGRESSIVE PORTFOLIO
        const aggGlobal = selectEtf(e => e.assetClass === "Global Equity" && (e.risk === "High" || e.risk === "Medium-High"), "r250", 2, generalPool);
        const aggSa = selectEtf(e => e.assetClass === "SA Equity" && (e.risk === "High" || e.risk === "Medium-High"), "r250", 2, generalPool);
        const aggComm = selectEtf(e => e.assetClass === "Commodities", "r250", 1, generalPool);
        const aggFiller = selectEtf(e => !new Set([...aggGlobal, ...aggSa, ...aggComm].map(x => x.ticker)).has(e.ticker), "r250", 1, generalPool);

        const aggAllocations = {};
        aggAllocations[aggGlobal[0].ticker] = 30;
        aggAllocations[aggGlobal[1].ticker] = 20;
        aggAllocations[aggSa[0].ticker] = 15;
        aggAllocations[aggSa[1].ticker] = 15;
        aggAllocations[aggComm[0].ticker] = 10;
        aggAllocations[aggFiller[0].ticker] = 10;

        const aggressivePortfolio = {
            id: "aggressive",
            name: "Aggressive Portfolio",
            tagline: "Capital Maximiser",
            risk: "High",
            description: `Dynamically compiled from the JSE's best-performing growth assets. Exposes capital heavily to leading global sectors (like ${aggGlobal[0].ticker} & ${aggGlobal[1].ticker}) and high-beta local JSE engines (like ${aggSa[0].ticker} & ${aggSa[1].ticker}). Designed for maximum capital growth potential.`,
            rationale: `This portfolio is structured dynamically to maximize beta during growth cycles. It allocates 50% to high-growth global feeder funds, 30% to high-performing SA equity engines, and 10% to physical commodity vaults (${aggComm[0].ticker}) to hedge currency depreciation and structural local risk.`,
            allocations: aggAllocations
        };

        // 2. COMPILING GROWTH PORTFOLIO
        const growthGlobal = selectEtf(e => e.assetClass === "Global Equity" && (e.ticker.includes("WDM") || e.ticker.includes("500")), "r250", 2, generalPool);
        const growthSa40 = selectEtf(e => e.ticker === "STX40" || e.ticker === "CTOP50" || (e.assetClass === "SA Equity" && e.name.toLowerCase().includes("top")), "r250", 1, generalPool);
        const growthDiv = selectEtf(e => e.assetClass === "SA Equity" && e.ticker.includes("DIV"), "r250", 1, generalPool);
        const growthGold = selectEtf(e => e.ticker === "GLD" || (e.assetClass === "Commodities" && e.name.toLowerCase().includes("gold")), "r250", 1, generalPool);

        const growthSet = new Set([growthGlobal[0].ticker, growthGlobal[1].ticker, growthSa40[0].ticker, growthDiv[0].ticker, growthGold[0].ticker]);
        const growthRemainingCount = 5 - growthSet.size;
        if (growthRemainingCount > 0) {
            const growthFiller = selectEtf(e => !growthSet.has(e.ticker), "r250", growthRemainingCount, generalPool);
            growthFiller.forEach(e => growthSet.add(e.ticker));
        }
        const growthTickers = Array.from(growthSet);

        const growthAllocations = {};
        growthAllocations[growthTickers[0]] = 35;
        growthAllocations[growthTickers[1]] = 30;
        growthAllocations[growthTickers[2]] = 15;
        growthAllocations[growthTickers[3]] = 10;
        growthAllocations[growthTickers[4]] = 10;

        const growthPortfolio = {
            id: "growth",
            name: "Growth Portfolio",
            tagline: "Wealth Accumulator",
            risk: "Medium-High",
            description: `Balanced growth blend combining core global developed markets with domestic blue chips. Uses physical gold and high-yield dividend shares to smooth drawdowns.`,
            rationale: `The growth blueprint combines global Developed Markets (${growthTickers[0]} - 35%) with JSE Top 40 blue chips (${growthTickers[1]} - 30%) for corporate earnings growth. Sub-allocations are placed into ${growthTickers[2]} (15%), ${growthTickers[3]} (10%) for dividend compounding, and gold (${growthTickers[4]} - 10%) as a volatility dampener.`,
            allocations: growthAllocations
        };

        // 3. COMPILING STABLE PORTFOLIO
        const stableBonds = selectEtf(e => e.assetClass === "Fixed Income" && (e.ticker.includes("STG") || e.name.toLowerCase().includes("gov")), "yield", 1, generalPool);
        const stableCash = selectEtf(e => e.ticker === "STXTRA" || (e.assetClass === "Fixed Income" && e.name.toLowerCase().includes("cash")), "yield", 1, generalPool);
        const stableIlb = selectEtf(e => e.assetClass === "Fixed Income" && e.ticker.includes("ILB"), "yield", 1, generalPool);
        const stableGlobalDebt = selectEtf(e => e.assetClass === "Fixed Income" && (e.ticker.includes("USD") || e.ticker.includes("WGB")), "r250", 1, generalPool);
        const stableDefEquities = selectEtf(e => e.ticker === "STX40" || e.ticker === "CTOP50" || (e.assetClass === "SA Equity" && e.risk !== "High"), "r250", 1, generalPool);
        const stableGold = selectEtf(e => e.ticker === "GLD" || (e.assetClass === "Commodities" && e.name.toLowerCase().includes("gold")), "r250", 1, generalPool);

        const stableSet = new Set([stableBonds[0].ticker, stableCash[0].ticker, stableIlb[0].ticker, stableGlobalDebt[0].ticker, stableDefEquities[0].ticker, stableGold[0].ticker]);
        const stableRemainingCount = 6 - stableSet.size;
        if (stableRemainingCount > 0) {
            const stableFiller = selectEtf(e => !stableSet.has(e.ticker), "r250", stableRemainingCount, generalPool);
            stableFiller.forEach(e => stableSet.add(e.ticker));
        }
        const stableTickers = Array.from(stableSet);

        const stableAllocations = {};
        stableAllocations[stableTickers[0]] = 25;
        stableAllocations[stableTickers[1]] = 25;
        stableAllocations[stableTickers[2]] = 20;
        stableAllocations[stableTickers[3]] = 15;
        stableAllocations[stableTickers[4]] = 10;
        stableAllocations[stableTickers[5]] = 5;

        const stablePortfolio = {
            id: "stable",
            name: "Stable Portfolio",
            tagline: "Capital Preserver",
            risk: "Low-Medium",
            description: "Prioritizes high-yielding sovereign bonds, cash money markets, and inflation protection. Shields capital against currency depreciation and CPI inflation shocks.",
            rationale: `Defensive portfolio targeting low volatility. Blends SA sovereign debt (${stableTickers[0]} - 25%) and cash (${stableTickers[1]} - 25%) to secure steady nominal yields. Includes inflation-linked notes (${stableTickers[2]} - 20%), USD treasuries (${stableTickers[3]} - 15%) as a currency hedge, defensive equity (${stableTickers[4]} - 10%), and gold (${stableTickers[5]} - 5%) to reduce volatility.`,
            allocations: stableAllocations
        };

        // 4. COMPILING INCOME PORTFOLIO
        const incomeDiv = selectEtf(e => e.assetClass === "SA Equity" && e.ticker.includes("DIV"), "yield", 1, generalPool);
        const incomeProp = selectEtf(e => e.assetClass === "Real Estate", "yield", 2, generalPool);
        const incomeBonds = selectEtf(e => e.assetClass === "Fixed Income" && (e.ticker.includes("STG") || e.name.toLowerCase().includes("gov")), "yield", 1, generalPool);
        const incomeCash = selectEtf(e => e.ticker === "STXTRA" || (e.assetClass === "Fixed Income" && e.name.toLowerCase().includes("cash")), "yield", 1, generalPool);

        const incomeSet = new Set([incomeDiv[0].ticker, incomeProp[0].ticker, incomeProp[1].ticker, incomeBonds[0].ticker, incomeCash[0].ticker]);
        const incomeRemainingCount = 5 - incomeSet.size;
        if (incomeRemainingCount > 0) {
            const yieldPool = [...etfs].sort((a, b) => (b.yield || 0) - (a.yield || 0));
            const incomeFiller = selectEtf(e => !incomeSet.has(e.ticker), "yield", incomeRemainingCount, yieldPool);
            incomeFiller.forEach(e => incomeSet.add(e.ticker));
        }
        const incomeTickers = Array.from(incomeSet);

        const incomeAllocations = {};
        incomeAllocations[incomeTickers[0]] = 30;
        incomeAllocations[incomeTickers[1]] = 25;
        incomeAllocations[incomeTickers[2]] = 25;
        incomeAllocations[incomeTickers[3]] = 15;
        incomeAllocations[incomeTickers[4]] = 5;

        const incomePortfolio = {
            id: "income",
            name: "Income Generating",
            tagline: "Dividend Machine",
            risk: "Medium",
            description: "Designed for monthly or quarterly payouts. Maximizes portfolio yield by combining dividend equities, local property REITs, and high-interest cash reserves.",
            rationale: `Yield-focused blend delivering strong cash distribution. Allocates to high-yield SA shares (${incomeTickers[0]} - 30%), liquid real estate REITs (${incomeTickers[1]} - 25%), sovereign debt yield (${incomeTickers[2]} - 25%), compound cash reserves (${incomeTickers[3]} - 15%), and global yield feeders (${incomeTickers[4]} - 5%).`,
            allocations: incomeAllocations
        };

        portfolios = [aggressivePortfolio, growthPortfolio, stablePortfolio, incomePortfolio];
    }

    // --- INITIALIZATION ---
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
                if (configData.SUPABASE_URL) SUPABASE_URL = configData.SUPABASE_URL;
                if (configData.SUPABASE_KEY) SUPABASE_KEY = configData.SUPABASE_KEY;
                resetSupabaseClient(); // Invalidate singleton so it rebuilds with fresh credentials
                console.log("[sync] Loaded database credentials dynamically from Vercel config API.");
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
            if (hasDatabase) {
                setProgress(15, "Connecting to PostgreSQL cloud database...");
                const supabaseClient = getSupabaseClient();

                // Run the database fetch operations wrapped in a 3-second timeout race
                const dbFetchPromise = (async () => {
                    setProgress(35, "Fetching active JSE ETF catalog list...");
                    // Fetch registry and holdings in parallel
                    const [etfsRes, holdingsRes] = await Promise.all([
                        supabaseClient.from('etfs').select('*'),
                        supabaseClient.from('etf_holdings').select('*')
                    ]);

                    if (etfsRes.error) throw etfsRes.error;
                    if (holdingsRes.error) throw holdingsRes.error;

                    const etfsData = etfsRes.data;
                    const holdingsData = holdingsRes.data;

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

                // Timeout after 20 seconds - enough for sequential pagination of ~20k rows
                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error("Database fetch timed out after 20 seconds")), 20000)
                );

                const dbResult = await Promise.race([dbFetchPromise, timeoutPromise]);
                const etfsData = dbResult.etfsData;
                const holdingsData = dbResult.holdingsData;
                pricesData = dbResult.pricesData;

                if (etfsData && etfsData.length > 0) {
                    setProgress(90, "Aligning JSE trading calendars and computing indices...");

                    // Align the chart's date labels anchor to the latest date found in the database
                    if (pricesData && pricesData.length > 0) {
                        chartAnchorDate = pricesData[pricesData.length - 1].trading_date;
                        console.log(`[date] Chart calendar anchor dynamically aligned to latest DB date: ${chartAnchorDate}`);
                    }

                    // Map relational rows back to standard client schema
                    etfs = etfsData.map(etf => {
                        const etfHoldings = holdingsData
                            .filter(h => h.etf_ticker === etf.ticker)
                            .map(h => ({
                                name: h.holding_name,
                                weight: parseFloat(h.weight)
                            }));

                        const hasDbHistory = pricesData.some(p => p.etf_ticker === etf.ticker);
                        let etfHistory = [];
                        let etfHistoryDates = [];
                        let needsDbHistoryFetch = false;

                        if (hasDbHistory) {
                            const rawHistory = pricesData
                                .filter(p => p.etf_ticker === etf.ticker)
                                .map(p => parseFloat(p.close_price));
                            etfHistory = filterPriceOutliers(rawHistory);
                            etfHistoryDates = pricesData
                                .filter(p => p.etf_ticker === etf.ticker)
                                .map(p => p.trading_date);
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

                            // Generate mock dates backwards from anchorDate
                            const anchor = (pricesData && pricesData.length > 0) ? pricesData[pricesData.length - 1].trading_date : "2026-06-10";
                            etfHistoryDates = Array(etfHistory.length).fill(null).map((_, idx) => {
                                const d = new Date(anchor);
                                d.setDate(d.getDate() - (etfHistory.length - 1 - idx) * 1.4);
                                return d.toISOString().split('T')[0];
                            });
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
                            if (obj.history.length >= 250) {
                                const d250 = obj.history[obj.history.length - 250];
                                obj.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
                            } else {
                                obj.r250 = null;
                            }
                        }

                        return obj;
                    });

                    loadCustomLocalRegistryEtfs();

                    setProgress(95, "Compiling predefined risk portfolios & MPT boundary matrices...");

                    // Build predefined portfolios from fetched prices dynamically
                    compileDynamicPredefinedPortfolios();

                    // Programmatically compile dynamic AI portfolio from Supabase price streams
                    computeAiPortfolioData();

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
            isDbOffline = true;
            const errMsg = err ? (err.message || String(err)) : "Unknown connection error";
            console.error("[error] Database Connection Critical Failure:", errMsg);

            // Check if we have local preloaded JSE dataset fallback available
            if (window.JSE_DATA && window.JSE_DATA.etfs) {
                console.warn("[warning] Database connection failed. Falling back to local preloaded JSE dataset.");

                // Update UI Database Badge to show offline fallback
                const dbStatusBadge = document.getElementById("db-status-badge");
                if (dbStatusBadge) {
                    dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: #f59e0b; box-shadow: 0 0 8px #f59e0b;"></span> Local Sandbox`;
                    dbStatusBadge.style.color = "#f59e0b";
                }

                // Load local preloaded data
                etfs = window.JSE_DATA.etfs;
                portfolios = window.JSE_DATA.portfolios;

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
                (function preloadTopPerformers() {
                    const ranked = etfs
                        .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.history && e.history.length >= 100)
                        .sort((a, b) => b.r250 - a.r250)
                        .slice(0, 3);
                    if (ranked.length > 0) {
                        chartMode = "comparison";
                        selectedEtfs = ranked.map(e => e.ticker);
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
                    if (pKeyInput) pKeyInput.value = savedKey;
                    if (bKeyInput) bKeyInput.value = savedKey;
                }

                // Dismiss the splash loading overlay smoothly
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
        (function preloadTopPerformers() {
            const ranked = etfs
                .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.history && e.history.length >= 100)
                .sort((a, b) => b.r250 - a.r250)
                .slice(0, 3);
            if (ranked.length > 0) {
                chartMode = "comparison";
                selectedEtfs = ranked.map(e => e.ticker);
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
            if (pKeyInput) pKeyInput.value = savedKey;
            if (bKeyInput) bKeyInput.value = savedKey;
        }

        // Dismiss the splash loading overlay smoothly to reveal interactive interface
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

    // --- ETF EXPLORER RENDERING ---
    let activeClassFilter = "all";

    function populateIssuerDropdowns() {
        const uniqueIssuers = [...new Set(etfs.map(e => e.issuer).filter(Boolean))].filter(i => i !== "Other");
        uniqueIssuers.sort((a, b) => a.localeCompare(b));

        // 1. ETF Explorer Issuer select
        if (issuerSelect) {
            issuerSelect.innerHTML = '<option value="all">All Issuers</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                issuerSelect.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            issuerSelect.appendChild(otherOpt);
        }

        // 2. Custom Portfolio Builder Issuer Filter select
        const builderIssuerFilter = document.getElementById("builder-issuer-filter");
        if (builderIssuerFilter) {
            builderIssuerFilter.innerHTML = '<option value="all">All Issuers</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                builderIssuerFilter.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            builderIssuerFilter.appendChild(otherOpt);
        }


        // 4. Markowitz Optimizer Issuer Filter select
        const optIssuerFilter = document.getElementById("opt-issuer-filter");
        if (optIssuerFilter) {
            optIssuerFilter.innerHTML = '<option value="all">All Issuers</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                optIssuerFilter.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            optIssuerFilter.appendChild(otherOpt);
        }
    }

    function renderEtfCards() {
        const query = searchInput ? searchInput.value.toLowerCase() : "";
        const riskVal = riskSelect.value;
        const issuerVal = issuerSelect.value;
        const sortVal = sortSelect.value;

        // Filter ETFs
        const filtered = etfs.filter(etf => {
            const matchesQuery = etf.ticker.toLowerCase().includes(query) ||
                etf.name.toLowerCase().includes(query) ||
                etf.issuer.toLowerCase().includes(query);
            const matchesClass = activeClassFilter === "all" || etf.assetClass === activeClassFilter;
            const matchesRisk = riskVal === "all" || etf.risk === riskVal;
            const matchesIssuer = issuerVal === "all" || etf.issuer === issuerVal;

            return matchesQuery && matchesClass && matchesRisk && matchesIssuer;
        });

        // Sort ETFs
        filtered.sort((a, b) => {
            if (sortVal === "ticker-asc") return a.ticker.localeCompare(b.ticker);
            if (sortVal === "ticker-desc") return b.ticker.localeCompare(a.ticker);
            if (sortVal === "yield-desc") return b.yield - a.yield;
            if (sortVal === "yield-asc") return a.yield - b.yield;
            if (sortVal === "ter-asc") return a.ter - b.ter;
            if (sortVal === "ter-desc") return b.ter - a.ter;
            if (sortVal === "r30-desc") return (b.r30 ?? -Infinity) - (a.r30 ?? -Infinity);
            if (sortVal === "r30-asc") return (a.r30 ?? -Infinity) - (b.r30 ?? -Infinity);
            if (sortVal === "r90-desc") return (b.r90 ?? -Infinity) - (a.r90 ?? -Infinity);
            if (sortVal === "r90-asc") return (a.r90 ?? -Infinity) - (b.r90 ?? -Infinity);
            if (sortVal === "r180-desc") return (b.r180 ?? -Infinity) - (a.r180 ?? -Infinity);
            if (sortVal === "r180-asc") return (a.r180 ?? -Infinity) - (b.r180 ?? -Infinity);
            if (sortVal === "rYtd-desc") return (b.rYtd ?? -Infinity) - (a.rYtd ?? -Infinity);
            if (sortVal === "rYtd-asc") return (a.rYtd ?? -Infinity) - (b.rYtd ?? -Infinity);
            if (sortVal === "r250-desc") return (b.r250 ?? -Infinity) - (a.r250 ?? -Infinity);
            if (sortVal === "r250-asc") return (a.r250 ?? -Infinity) - (b.r250 ?? -Infinity);
            return 0;
        });

        // Update badge counter
        filteredCount.textContent = `${filtered.length} / ${etfs.length} ETFs`;

        // Update dynamic AI Issuer Rating panel
        updateIssuerAiRatingPanel(issuerVal);

        // Clear and inject HTML
        cardsContainer.innerHTML = "";

        if (filtered.length === 0) {
            cardsContainer.innerHTML = `
                <tr>
                    <td colspan="11" style="text-align: center; padding: 40px 20px;">
                        <div class="empty-sliders-msg" style="display:flex; flex-direction:column; align-items:center; gap:8px; color:var(--text-muted);">
                            <i data-lucide="filter-x" class="empty-icon" style="width:24px; height:24px;"></i>
                            <p style="font-size:12px; margin:0;">No ETFs match your search filters. Try clearing inputs or selecting another asset class.</p>
                        </div>
                    </td>
                </tr>
            `;
            lucide.createIcons();
            // Call performance matrix with empty set
            renderMonthlyReturnsMatrix([]);
            return;
        }

        filtered.forEach(etf => {
            const isSelected = selectedEtfs.includes(etf.ticker);
            const row = document.createElement("tr");
            row.className = isSelected ? 'selected' : '';
            row.dataset.ticker = etf.ticker;

            let monthlyReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (etf.r30 !== undefined && etf.r30 !== null && !isNaN(etf.r30)) {
                const returnClass = etf.r30 >= 0 ? "pos-change" : "neg-change";
                const sign = etf.r30 >= 0 ? "+" : "";
                monthlyReturnHtml = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r30.toFixed(1)}%</span>`;
            }

            let threeMonthReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (etf.r90 !== undefined && etf.r90 !== null && !isNaN(etf.r90)) {
                const returnClass = etf.r90 >= 0 ? "pos-change" : "neg-change";
                const sign = etf.r90 >= 0 ? "+" : "";
                threeMonthReturnHtml = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r90.toFixed(1)}%</span>`;
            }

            let sixMonthReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (etf.r180 !== undefined && etf.r180 !== null && !isNaN(etf.r180)) {
                const returnClass = etf.r180 >= 0 ? "pos-change" : "neg-change";
                const sign = etf.r180 >= 0 ? "+" : "";
                sixMonthReturnHtml = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r180.toFixed(1)}%</span>`;
            }

            let ytdReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (etf.rYtd !== undefined && etf.rYtd !== null && !isNaN(etf.rYtd)) {
                const returnClass = etf.rYtd >= 0 ? "pos-change" : "neg-change";
                const sign = etf.rYtd >= 0 ? "+" : "";
                ytdReturnHtml = `<span class="etf-value-cell ${returnClass}">${sign}${etf.rYtd.toFixed(1)}%</span>`;
            }

            let yearlyReturnHtml = `<span class="etf-value-cell">-</span>`;
            if (etf.r250 !== undefined && etf.r250 !== null && !isNaN(etf.r250)) {
                const returnClass = etf.r250 >= 0 ? "pos-change" : "neg-change";
                const sign = etf.r250 >= 0 ? "+" : "";
                yearlyReturnHtml = `<span class="etf-value-cell ${returnClass}">${sign}${etf.r250.toFixed(1)}%</span>`;
            }

            // Mapping asset class badges
            let badgeClass = "badge-other";
            if (etf.assetClass === "SA Equity") badgeClass = "badge-sa";
            else if (etf.assetClass === "Global Equity") badgeClass = "badge-global";
            else if (etf.assetClass === "Fixed Income") badgeClass = "badge-bonds";
            else if (etf.assetClass === "Commodities") badgeClass = "badge-commodities";
            else if (etf.assetClass === "Real Estate") badgeClass = "badge-property";

            let tickerCellHtml = `<span class="etf-ticker-cell">${etf.ticker}</span>`;

            row.innerHTML = `
                <td>${tickerCellHtml}</td>
                <td>
                    <div class="etf-name-issuer-cell">
                        <span class="etf-name-cell">${etf.name}</span>
                        <span class="etf-issuer-cell">${etf.issuer}</span>
                    </div>
                </td>
                <td><span class="badge ${badgeClass}">${etf.assetClass}</span></td>
                <td><span class="etf-value-cell">${etf.ter.toFixed(2)}%</span></td>
                <td><span class="etf-value-cell">${etf.yield.toFixed(1)}%</span></td>
                <td class="col-optional">${monthlyReturnHtml}</td>
                <td class="col-optional">${threeMonthReturnHtml}</td>
                <td class="col-optional">${sixMonthReturnHtml}</td>
                <td class="col-optional">${ytdReturnHtml}</td>
                <td class="col-optional">${yearlyReturnHtml}</td>
                <td><span class="risk-badge risk-${etf.risk.toLowerCase()}">${etf.risk}</span></td>
            `;

            // Attach row click toggle and details loading
            row.addEventListener("click", async () => {
                // Mark this row as active-detail and clear previous
                document.querySelectorAll(".etf-registry-table tbody tr.detail-active").forEach(r => r.classList.remove("detail-active"));
                row.classList.add("detail-active");
                activeDetailTicker = etf.ticker;

                // Show skeleton immediately while data loads
                detailsPlaceholder.classList.add("hide");
                detailsContent.classList.add("hide");
                if (detailsSkeleton) detailsSkeleton.classList.remove("hide");

                await ensureEtfHistoryLoaded(etf.ticker);

                // Hide skeleton — showEtfDetails will reveal detailsContent
                if (detailsSkeleton) detailsSkeleton.classList.add("hide");

                toggleEtfSelection(etf.ticker);
                showEtfDetails(etf.ticker);
            });

            cardsContainer.appendChild(row);

            // Restore detail-active highlight if this row's ETF is currently open
            if (activeDetailTicker && etf.ticker === activeDetailTicker) {
                row.classList.add("detail-active");
            }
        });

        // Dynamically update the monthly performance returns matrix for the filtered ETFs
        renderMonthlyReturnsMatrix(filtered);
    }

    // --- FILTERED ETF MONTHLY RETURNS MATRIX HEATMAP ENGINE ---
    function renderMonthlyReturnsMatrix(filteredEtfs) {
        const matrixTable = document.getElementById("returns-matrix-table");
        const badge = document.getElementById("returns-filtered-badge");
        if (!matrixTable) return;

        // Update badge text to show active class selection
        if (badge) {
            badge.textContent = activeClassFilter === "all" ? "All Asset Classes" : activeClassFilter;
        }

        if (!filteredEtfs || filteredEtfs.length === 0) {
            matrixTable.innerHTML = `
                <tr>
                    <td style="padding: 24px; text-align: center; color: var(--text-muted); font-size: 11px;">
                        <i data-lucide="filter-x" style="width: 20px; height: 20px; display: block; margin: 0 auto 8px; stroke-width: 1.5; color: var(--text-muted);"></i>
                        No ETF asset performance data matches the current filters.
                    </td>
                </tr>
            `;
            lucide.createIcons();
            return;
        }

        // Build Table Header (fixed hardcoded labels represent the last 12 calendar periods)
        const headerLabels = ["Jun '25", "Jul '25", "Aug '25", "Sep '25", "Oct '25", "Nov '25", "Dec '25", "Jan '26", "Feb '26", "Mar '26", "Apr '26", "May '26"];
        let headerHtml = `<thead>
            <tr style="border-bottom: 1px solid var(--border-color); background: rgba(255, 255, 255, 0.02);">
                <th style="text-align: left; padding: 6px 8px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; font-size: 8.5px; width: 60px;">Ticker</th>
                <th style="text-align: left; padding: 6px 8px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; font-size: 8.5px; max-width: 120px; min-width: 100px;">Fund Name</th>
                <th style="padding: 6px 4px; color: var(--accent); font-weight: 700; text-transform: uppercase; font-size: 8.5px; text-align: center; width: 75px; background: rgba(0, 242, 254, 0.03); border-left: 1px solid rgba(255,255,255,0.04); border-right: 2px solid rgba(255,255,255,0.15);">1-Yr Return</th>`;

        headerLabels.forEach(label => {
            headerHtml += `<th style="padding: 6px 4px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; font-size: 8.5px; text-align: center;">${label}</th>`;
        });
        headerHtml += `</tr></thead><tbody>`;

        // Build Table Rows
        let rowsHtml = "";
        filteredEtfs.forEach(etf => {
            const prices = etf.history;
            if (!prices || prices.length < 21) return; // Must have at least 1 month of history

            const L = prices.length;
            // Define monthly bounds dynamically based on this specific ETF's history length L
            const monthsData = [
                { label: "Jun '25", start: Math.max(0, L - 252), end: Math.max(0, L - 231) },
                { label: "Jul '25", start: Math.max(0, L - 231), end: Math.max(0, L - 210) },
                { label: "Aug '25", start: Math.max(0, L - 210), end: Math.max(0, L - 189) },
                { label: "Sep '25", start: Math.max(0, L - 189), end: Math.max(0, L - 168) },
                { label: "Oct '25", start: Math.max(0, L - 168), end: Math.max(0, L - 147) },
                { label: "Nov '25", start: Math.max(0, L - 147), end: Math.max(0, L - 126) },
                { label: "Dec '25", start: Math.max(0, L - 126), end: Math.max(0, L - 105) },
                { label: "Jan '26", start: Math.max(0, L - 105), end: Math.max(0, L - 84) },
                { label: "Feb '26", start: Math.max(0, L - 84), end: Math.max(0, L - 63) },
                { label: "Mar '26", start: Math.max(0, L - 63), end: Math.max(0, L - 42) },
                { label: "Apr '26", start: Math.max(0, L - 42), end: Math.max(0, L - 21) },
                { label: "May '26", start: Math.max(0, L - 21), end: L - 1 }
            ];
            if (!prices || prices.length < 250) return;

            // Compute Yearly Return styling and values
            const yRet = etf.r250;
            let yStyle = "";
            let yChangeText = "";
            if (yRet > 0) {
                const opacity = Math.min(0.4, 0.06 + (yRet * 0.015));
                yStyle = `background: rgba(16, 185, 129, ${opacity}); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-weight: 800; border-radius: var(--radius-sm); box-shadow: 0 0 6px rgba(16, 185, 129, 0.15);`;
                yChangeText = `+${yRet.toFixed(1)}%`;
            } else if (yRet < 0) {
                const absRet = Math.abs(yRet);
                const opacity = Math.min(0.4, 0.06 + (absRet * 0.015));
                yStyle = `background: rgba(239, 68, 68, ${opacity}); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-weight: 800; border-radius: var(--radius-sm); box-shadow: 0 0 6px rgba(239, 68, 68, 0.15);`;
                yChangeText = `${yRet.toFixed(1)}%`;
            } else {
                yStyle = `background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); color: var(--text-muted); border-radius: var(--radius-sm);`;
                yChangeText = "0.0%";
            }

            const yTooltip = `ETF Ticker: ${etf.ticker}\nFund Name: ${etf.name}\n1-Year Cumulative Return: ${yChangeText}`;

            rowsHtml += `<tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.03); transition: background 0.12s ease;">
                <td style="text-align: left; padding: 4px 6px;"><span class="c-ticker-chip" style="font-size: 9px; font-weight: 800; border-radius: 4px; padding: 1px 4px; display: inline-block;">${etf.ticker}</span></td>
                <td style="text-align: left; padding: 4px 6px; font-weight: 500; color: var(--text-primary); max-width: 120px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 10px;" title="${etf.name}">${etf.name}</td>
                <td style="padding: 4px 3px; background: rgba(0, 242, 254, 0.015); border-left: 1px solid rgba(255,255,255,0.02); border-right: 2px solid rgba(255,255,255,0.15);">
                    <div style="padding: 3px 4px; cursor: help; text-align: center; font-size: 8.5px; transition: all 0.12s ease; ${yStyle}" title="${yTooltip}" onmouseover="this.style.filter='brightness(1.2)'" onmouseout="this.style.filter='none'">
                        ${yChangeText}
                    </div>
                </td>`;

            monthsData.forEach(m => {
                const startPrice = prices[m.start];
                const endPrice = prices[m.end];
                const ret = ((endPrice - startPrice) / startPrice) * 100;

                // Color coding logic: positive return = shades of green, negative = shades of red
                let cellStyle = "";
                let changeText = "";

                if (ret > 0) {
                    const opacity = Math.min(0.35, 0.05 + (ret * 0.05));
                    cellStyle = `background: rgba(16, 185, 129, ${opacity}); border: 1px solid rgba(16, 185, 129, 0.25); color: #34d399; font-weight: 700; border-radius: var(--radius-sm);`;
                    changeText = `+${ret.toFixed(1)}%`;
                } else if (ret < 0) {
                    const absRet = Math.abs(ret);
                    const opacity = Math.min(0.35, 0.05 + (absRet * 0.05));
                    cellStyle = `background: rgba(239, 68, 68, ${opacity}); border: 1px solid rgba(239, 68, 68, 0.25); color: #f87171; font-weight: 700; border-radius: var(--radius-sm);`;
                    changeText = `${ret.toFixed(1)}%`;
                } else {
                    cellStyle = `background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); color: var(--text-muted); border-radius: var(--radius-sm);`;
                    changeText = "0.0%";
                }

                const cellTooltip = `ETF Ticker: ${etf.ticker}\nMonth: ${m.label}\nMonthly Return: ${changeText}\nPrice Interval: R${startPrice.toFixed(2)} -> R${endPrice.toFixed(2)}`;

                rowsHtml += `<td style="padding: 4px 3px;">
                    <div style="padding: 3px 4px; cursor: help; text-align: center; font-size: 8.5px; transition: all 0.12s ease; ${cellStyle}" title="${cellTooltip}" onmouseover="this.style.filter='brightness(1.2)'" onmouseout="this.style.filter='none'">
                        ${changeText}
                    </div>
                </td>`;
            });

            rowsHtml += `</tr>`;
        });

        matrixTable.innerHTML = headerHtml + rowsHtml + `</tbody>`;
        lucide.createIcons();
    }

    // --- HOLDINGS HISTORICAL SYNC AND FALLBACK HELPERS ---
    async function loadLocalHistoricalHoldings() {
        try {
            console.log("Fetching local historical holdings JSON...");
            const res = await fetch('/local_historical_holdings.json');
            if (res.ok) {
                historicalHoldings = await res.json();
                console.log(`[sync] Loaded ${historicalHoldings.length} historical holdings from local fallback JSON.`);
                
                // Merge factsheet_url and holdings into local etfs
                historicalHoldings.forEach(item => {
                    const matchedEtf = etfs.find(e => e.ticker === item.ticker);
                    if (matchedEtf) {
                        if (!matchedEtf.factsheet_url) {
                            matchedEtf.factsheet_url = item.factsheet_url;
                        }
                    }
                });
            }
        } catch (e) {
            console.warn("[warning] Failed to load local historical holdings fallback file:", e);
        }
    }

    function cleanHoldingName(name) {
        if (!name) return "";
        return name
            .replace(/\s+(?:Ltd|Plc|Group|Corp|Co|Incorporated|Inc|Holding|Holdings|Limited|Ord Shs|Ord|Shs)\b/gi, '')
            .replace(/\b(?:Class A|Class C|Ordinary Shares)\b/gi, '')
            .trim();
    }

    // Historical holdings comparison removed as per requirements

    async function getFactsheetUrlForTicker(ticker) {
        const etf = etfs.find(e => e.ticker === ticker);
        if (etf && etf.factsheet_url) return etf.factsheet_url;
        
        try {
            if (isDbAvailable()) {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etfs')
                    .select('factsheet_url')
                    .eq('ticker', ticker)
                    .single();
                if (!error && data && data.factsheet_url) {
                    if (etf) etf.factsheet_url = data.factsheet_url;
                    return data.factsheet_url;
                }
            }
        } catch (e) {
            console.debug("Failed to get factsheet_url for ticker:", ticker, e);
        }
        
        // Fallback to local historicalHoldings
        const matched = historicalHoldings.find(h => h.ticker === ticker);
        if (matched && matched.factsheet_url) {
            if (etf) etf.factsheet_url = matched.factsheet_url;
            return matched.factsheet_url;
        }
        return null;
    }

    // --- DETAILED SELECTED ETF PRICE ACTION LOG CARD ---
    async function showEtfDetails(ticker) {
        const etf = etfs.find(e => e.ticker === ticker);
        if (!etf) return;

        detailsPlaceholder.classList.add("hide");
        detailsContent.classList.remove("hide");

        // Calculate Daily price movement (Today vs Yesterday)
        const prices = etf.history || [];
        const todayPrice = prices.length > 0 ? prices[prices.length - 1] : 100.0;
        const yesterdayPrice = prices.length > 1 ? prices[prices.length - 2] : todayPrice;
        const changeZar = todayPrice - yesterdayPrice;
        const changePct = yesterdayPrice !== 0 ? (changeZar / yesterdayPrice) * 100 : 0.0;

        const isPositive = changeZar >= 0;
        const changeSign = isPositive ? "+" : "";
        const changeClass = isPositive ? "pos-change" : "neg-change";

        // Build holdings rows with visual progress bars
        let holdingsHtml = "";
        
        if (etf.holdings && etf.holdings.length > 0) {
            etf.holdings.forEach(holding => {
                holdingsHtml += `
                    <div class="holding-row" style="display:flex; flex-direction:column; gap:4px; margin-bottom: 8px;">
                        <div class="holding-meta" style="display:flex; justify-content:space-between; font-size:11px;">
                            <span class="holding-name" style="font-weight:600; color:var(--text-primary); max-width: 75%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${holding.name}</span>
                            <span class="holding-weight" style="font-weight:700; color:var(--accent);">${holding.weight.toFixed(2)}%</span>
                        </div>
                        <div class="holding-bar-track" style="height:6px; background:rgba(255,255,255,0.04); border-radius:3px; overflow:hidden; border:1px solid var(--border-color);">
                            <div class="holding-bar-fill" style="width: ${holding.weight}%; height:100%; border-radius:3px; background:linear-gradient(90deg, #00f2fe 0%, #7c3aed 100%);"></div>
                        </div>
                    </div>
                `;
            });
        } else {
            holdingsHtml = `
                <div class="empty-sliders-msg" style="padding: 20px 0;">
                    <i data-lucide="info" class="empty-icon" style="width:20px; height:20px;"></i>
                    <p style="font-size:10px;">Holdings data is unavailable for this fund.</p>
                </div>
            `;
        }

        const r30Val = etf.r30 ?? 0;
        const r90Val = etf.r90 ?? 0;
        const r180Val = etf.r180 ?? 0;
        const rYtdVal = etf.rYtd ?? null;
        const r250Val = etf.r250 ?? 0;

        const r30Class = r30Val >= 0 ? "pos-change" : "neg-change";
        const r30Sign = r30Val >= 0 ? "+" : "";

        const r90Class = r90Val >= 0 ? "pos-change" : "neg-change";
        const r90Sign = r90Val >= 0 ? "+" : "";

        const r180Class = r180Val >= 0 ? "pos-change" : "neg-change";
        const r180Sign = r180Val >= 0 ? "+" : "";

        const rYtdClass = rYtdVal !== null && rYtdVal >= 0 ? "pos-change" : "neg-change";
        const rYtdSign = rYtdVal !== null && rYtdVal >= 0 ? "+" : "";
        const rYtdDisplay = rYtdVal !== null ? `${rYtdSign}${rYtdVal.toFixed(1)}%` : "N/A";

        // Approximate trading days elapsed since Jan 1 for clickable YTD chart slice
        const now = new Date();
        const ytdDays = Math.round((now - new Date(now.getFullYear(), 0, 1)) / (1000 * 60 * 60 * 24) * 5 / 7);

        const r250Class = r250Val >= 0 ? "pos-change" : "neg-change";
        const r250Sign = r250Val >= 0 ? "+" : "";

        // Inject content
        detailsContent.innerHTML = `
            <div class="selected-etf-grid">
                <!-- LEFT SIDE: Profile details -->
                <div class="selected-etf-profile">
                    <div class="detail-head-row" style="border-bottom: 1px solid var(--border-color); padding-bottom: 8px; margin-bottom: 10px;">
                        <div class="detail-title-block">
                            <span class="detail-sub-issuer">${etf.issuer} | ${etf.assetClass} | ${etf.risk} Risk</span>
                            <h4 style="font-size: 16px; font-weight: 800; color: var(--text-primary);">[${etf.ticker}] ${etf.name}</h4>
                        </div>
                        <div class="detail-price-change-row">
                            <span class="detail-price" style="font-size: 20px; font-weight: 800; color: var(--text-primary); line-height: 1;">R${todayPrice.toFixed(2)}</span>
                            <span class="detail-change ${changeClass}" style="font-size: 12px; font-weight: 700; margin-top: 2px;">
                                <i data-lucide="${isPositive ? 'trending-up' : 'trending-down'}" style="width:12px; height:12px; display:inline-block; vertical-align:middle; margin-right:2px;"></i>
                                ${changeSign}R${changeZar.toFixed(2)} (${changeSign}${changePct.toFixed(2)}%)
                            </span>
                        </div>
                    </div>
                    
                    <p class="detail-description" style="font-size:12px; color: var(--text-secondary); line-height:1.4; margin: 12px 0;">${etf.description}</p>
                    
                    <!-- Dividend payable block -->
                    <div class="detail-dividend-schedule glass-box" style="display:flex; justify-content:space-between; padding:10px 14px; margin-bottom:12px; border-radius:var(--radius-sm); border:1px solid rgba(0,242,254,0.15); background:rgba(0,242,254,0.02);">
                        <div>
                            <span class="e-label" style="display:block; font-size:9px; color:var(--text-muted);">DIVIDEND YIELD</span>
                            <span class="e-val" style="font-size:14px; font-weight:700; color:var(--accent);">${etf.yield.toFixed(2)}%</span>
                        </div>
                        <div style="text-align:right;">
                            <span class="e-label" style="display:block; font-size:9px; color:var(--text-muted);">PAYABLE SCHEDULE</span>
                            <span class="e-val" style="font-size:12px; font-weight:700; color:var(--text-primary);">${etf.payoutFrequency} (${etf.payoutMonths})</span>
                        </div>
                    </div>

                    <!-- Clickable Returns Block -->
                    <div style="margin-top: 15px; margin-bottom: 10px;">
                        <span style="display:block; font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin-bottom:8px;">Performance Returns (Click to chart price)</span>
                        <div class="mini-returns-grid" style="display:grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 12px;">
                            <div class="mini-return-card clickable-timeframe" data-timeframe="21" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">1-Month</span>
                                <span class="mini-card-val ${r30Class}" style="font-size:13px; font-weight:700;">${r30Sign}${r30Val.toFixed(1)}%</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="63" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">3-Month</span>
                                <span class="mini-card-val ${r90Class}" style="font-size:13px; font-weight:700;">${r90Sign}${r90Val.toFixed(1)}%</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="126" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">6-Month</span>
                                <span class="mini-card-val ${r180Class}" style="font-size:13px; font-weight:700;">${r180Sign}${r180Val.toFixed(1)}%</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="${ytdDays}" style="background: rgba(245,158,11,0.04); border: 1px solid rgba(245,158,11,0.25); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;" title="Year-to-Date return from 1 Jan ${new Date().getFullYear()}">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:#f59e0b; text-transform:uppercase; margin-bottom:2px; font-weight:700;">YTD ${new Date().getFullYear()}</span>
                                <span class="mini-card-val ${rYtdClass}" style="font-size:13px; font-weight:700;">${rYtdDisplay}</span>
                            </div>
                            <div class="mini-return-card clickable-timeframe" data-timeframe="250" style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 8px; text-align: center; cursor: pointer; transition: all 0.2s ease;">
                                <span class="mini-card-label" style="display:block; font-size:9px; color:var(--text-muted); text-transform:uppercase; margin-bottom:2px;">1-Year</span>
                                <span class="mini-card-val ${r250Class}" style="font-size:13px; font-weight:700;">${r250Sign}${r250Val.toFixed(1)}%</span>
                            </div>
                        </div>
                    </div>

                    <!-- Mini Chart Container -->
                    <div class="mini-chart-panel glass-box" style="height: 185px; padding: 10px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); background: rgba(0,0,0,0.15); display: flex; flex-direction: column; position: relative; margin-bottom: 12px;">
                        <canvas id="miniPerformanceChart" style="max-height: 100%; max-width: 100%;"></canvas>
                    </div>
                </div>
                
                <!-- RIGHT SIDE: Top 10 Underlying Holdings -->
                <div class="selected-etf-holdings">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                        <h4 style="font-size: 13px; font-weight: 700; text-transform: uppercase; color: var(--text-secondary); letter-spacing: 0.5px; border-left: 2px solid var(--accent); padding-left: 8px; margin: 0;">Top Underlying Holdings</h4>
                    </div>
                    <div class="holdings-list-wrapper" style="border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: rgba(0, 0, 0, 0.15); padding: 14px; display:flex; flex-direction:column; gap:10px;">
                        ${holdingsHtml}
                    </div>
                </div>
            </div>
        `;

        lucide.createIcons();

        // Mini Chart Implementation

        const renderLineChartForTimeframe = (days) => {
            if (miniChartInstance) {
                miniChartInstance.destroy();
            }

            const miniCtx = document.getElementById("miniPerformanceChart").getContext("2d");
            const subset = (etf.history || []).slice(-days);
            
            if (subset.length === 0) {
                return;
            }

            const labels = generateTradingDates(subset.length);
            const startVal = subset[0];
            const endVal = subset[subset.length - 1];
            const isPos = endVal >= startVal;
            const lineColor = isPos ? '#10b981' : '#ef4444';
            
            const gradient = miniCtx.createLinearGradient(0, 0, 0, 140);
            gradient.addColorStop(0, isPos ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)');
            gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');

            miniChartInstance = new Chart(miniCtx, {
                type: 'line',
                data: {
                    labels: labels,
                    datasets: [{
                        label: 'Price (ZAR)',
                        data: subset,
                        borderColor: lineColor,
                        borderWidth: 1.5,
                        fill: true,
                        backgroundColor: gradient,
                        pointRadius: 0,
                        pointHoverRadius: 4,
                        tension: 0.2
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    layout: {
                        padding: {
                            left: 10,
                            right: 10,
                            bottom: 5,
                            top: 5
                        }
                    },
                    plugins: {
                        legend: { 
                            display: true,
                            labels: {
                                color: '#cbd5e1',
                                font: { family: 'Outfit', size: 9, weight: 600 }
                            }
                        },
                        tooltip: {
                            mode: 'index',
                            intersect: false,
                            callbacks: {
                                label: function(context) {
                                    return "Price: R" + context.raw.toFixed(2);
                                }
                            }
                        }
                    },
                    scales: {
                        x: { 
                            display: true,
                            grid: { display: false },
                            ticks: {
                                color: '#cbd5e1',
                                font: { size: 8 },
                                maxRotation: 0,
                                autoSkip: true,
                                maxTicksLimit: 4
                            },
                            title: {
                                display: true,
                                text: 'Date',
                                color: '#8492a6',
                                font: { family: 'Outfit', size: 8, weight: 600 }
                            }
                        },
                        y: {
                            grid: { color: 'rgba(255,255,255,0.03)' },
                            ticks: { 
                                color: '#cbd5e1', 
                                font: { size: 9 },
                                callback: function(value) { return "R" + value.toFixed(1); }
                            },
                            title: {
                                display: true,
                                text: 'Price (ZAR)',
                                color: '#8492a6',
                                font: { family: 'Outfit', size: 8, weight: 600 }
                            }
                        }
                    }
                }
            });
        };

        // Auto-render 1-Month chart by default and highlight 1-Month card
        const cards = detailsContent.querySelectorAll(".mini-return-card");
        const oneMonthCard = detailsContent.querySelector(".mini-return-card[data-timeframe='21']");
        if (oneMonthCard) {
            oneMonthCard.style.borderColor = "var(--accent)";
            oneMonthCard.style.background = "rgba(0, 242, 254, 0.05)";
        }
        renderLineChartForTimeframe(21);

        cards.forEach(card => {
            card.addEventListener("click", () => {
                cards.forEach(c => {
                    c.style.borderColor = "var(--border-color)";
                    c.style.background = "rgba(255,255,255,0.02)";
                });
                card.style.borderColor = "var(--accent)";
                card.style.background = "rgba(0, 242, 254, 0.05)";

                const tf = parseInt(card.dataset.timeframe);
                renderLineChartForTimeframe(tf);
            });
        });

        setupRegistryAiAnalyst(etf);
    }

    // --- ETF HOLDINGS ANALYSIS ENGINE ---
    function generateLocalHeuristicEtfReport(etf) {
        const assetClass = etf.assetClass || "Equity";
        const risk = etf.risk || "Medium";
        const name = etf.name || "";
        const ticker = etf.ticker || "";
        const yieldVal = etf.yield || 0.0;
        const ter = etf.ter || 0.2;

        let positives = [];
        let negatives = [];

        if (assetClass === "SA Equity") {
            positives.push(`<strong>JSE Corporate Leaders:</strong> Backed by blue-chip JSE heavyweights (like ${etf.holdings && etf.holdings[0] ? etf.holdings[0].name : "Naspers"}) providing high operational cash flows.`);
            positives.push(`<strong>Healthy Distribution:</strong> Dividend yield of ${yieldVal.toFixed(1)}% offers stable recurring payout flows.`);
            if (ter < 0.2) {
                positives.push(`<strong>Low Fees:</strong> The TER of ${ter.toFixed(2)}% represents a highly competitive cost-efficient local tracker.`);
            } else {
                positives.push(`<strong>Liquid Exposure:</strong> High market capitalisation and low bid-ask spreads allow friction-free adjustments.`);
            }

            negatives.push(`<strong>Concentration Exposure:</strong> The portfolio is heavily dependent on a few JSE titans, exposing capital to company-specific risks.`);
            negatives.push(`<strong>ZAR Denomination:</strong> Subject to South African economic structural hurdles, infrastructure bottlenecks, and currency volatility.`);
            negatives.push(`<strong>Low Growth Volatility:</strong> Limited exposure to global technology or high-growth disruptive sectors.`);
        } else if (assetClass === "Global Equity") {
            positives.push(`<strong>Disruptive Tech & Growth:</strong> Exposes South African capital to massive global themes, innovation, and technological secular trends.`);
            positives.push(`<strong>ZAR Currency Hedge:</strong> Rands are hedged against USD/EUR depreciation; currency weakness acts as a tailwind.`);
            positives.push(`<strong>True Diversification:</strong> Spreads capital across thousands of global jurisdictions, insulating from SA country-specific risks.`);

            negatives.push(`<strong>Low Cash Yields:</strong> An annual dividend yield of ${yieldVal.toFixed(1)}% provides minimal quarterly cash distribution flows.`);
            negatives.push(`<strong>Foreign Currency Drag:</strong> Hard currency appreciation (e.g. Rand strength cycles) creates a headwind for returns.`);
            if (ter > 0.4) {
                negatives.push(`<strong>High Feeder Fees:</strong> The feeder fund structure raises the total TER to ${ter.toFixed(2)}%, higher than direct international ETFs.`);
            } else {
                negatives.push(`<strong>Timezone / Tracking Error:</strong> Minor mismatch with underlying asset tracking index due to market close synchronization.`);
            }
        } else if (assetClass === "Fixed Income") {
            positives.push(`<strong>High Sovereign Yields:</strong> Earns high nominal yields of ${yieldVal.toFixed(1)}% supported by South African national treasury bonds.`);
            positives.push(`<strong>Volatility Anchor:</strong> Extremely low beta and high price stability protect capital during general equity drawdowns.`);
            positives.push(`<strong>Defensive Predictability:</strong> Fixed regular payment schedules provide predictable monthly/quarterly income streams.`);

            negatives.push(`<strong>Inflation Mismatch:</strong> Real yields can be eroded if inflation rises past the nominal coupons (unless inflation-linked).`);
            negatives.push(`<strong>Fiscal Concerns:</strong> SA sovereign credit rating downgrades or fiscal deficits could trigger bond price sell-offs.`);
            negatives.push(`<strong>Zero Capital Growth:</strong> Minimal capital compounding potential over the long term; strictly an income play.`);
        } else if (assetClass === "Commodities") {
            positives.push(`<strong>Ultimate Safe Haven:</strong> Physical backed storage (e.g. gold, platinum vaults) acts as a hedge against inflation and systemic financial crashes.`);
            positives.push(`<strong>Negative Equity Correlation:</strong> Rises when global equity and debt markets drop, stabilizing portfolio drawdowns.`);
            positives.push(`<strong>Global Hard Asset:</strong> Directly priced in USD, providing a robust hedge against Rand depreciation.`);

            negatives.push(`<strong>Zero Yield Income:</strong> Commodities do not generate cash flows, interest, or dividends (distribution is 0.0%).`);
            negatives.push(`<strong>Storage & Insurance Fees:</strong> Vault custody operations lead to a TER of ${ter.toFixed(2)}% without active management returns.`);
            negatives.push(`<strong>Cyclical Price Volatility:</strong> Driven purely by global supply/demand imbalances, leading to sharp price reversals.`);
        } else if (assetClass === "Real Estate") {
            positives.push(`<strong>High Contractual Yields:</strong> Property REITs deliver high dividend yields of ${yieldVal.toFixed(1)}% backed by physical lease contracts.`);
            positives.push(`<strong>Hard Asset Inflation Hedge:</strong> Commercial rent agreements typically escalate with CPI, acting as an inflation shield.`);
            positives.push(`<strong>Liquid Property Access:</strong> Instantly trade commercial real estate without dealing with physical property transfer delays.`);

            negatives.push(`<strong>Interest Rate Sensitivity:</strong> Highly sensitive to central bank monetary policy; rising interest rates increase financing costs and depress values.`);
            negatives.push(`<strong>Office/Retail Vacancy Risk:</strong> Structural work-from-home shifts or economic downturns raise vacancy rates.`);
            negatives.push(`<strong>Sector Concentration:</strong> High concentration in real estate exposes capital to structural sector headwinds.`);
        } else {
            positives.push(`<strong>Asset Class Exposure:</strong> Simple, liquid path to capture ${assetClass} index returns.`);
            positives.push(`<strong>Regular Payouts:</strong> Yields ${yieldVal.toFixed(1)}% paid out on a regular ${etf.payoutFrequency} schedule.`);
            negatives.push(`<strong>Index Tracking Error:</strong> Minor tracking deviations from the benchmark index under volatile markets.`);
            negatives.push(`<strong>Passive Limit:</strong> Cannot outperform the underlying index; zero ability for active tactical alpha.`);
        }

        return `
            <div class="analysis-grid">
                <div class="analysis-column">
                    <span class="analysis-column-title positive">
                        <i data-lucide="plus-circle" style="width:12px; height:12px;"></i> Holdings Positives
                    </span>
                    <ul class="analysis-list">
                        ${positives.map(p => `<li>${p}</li>`).join("")}
                    </ul>
                </div>
                <div class="analysis-column">
                    <span class="analysis-column-title negative">
                        <i data-lucide="minus-circle" style="width:12px; height:12px;"></i> Holdings Negatives
                    </span>
                    <ul class="analysis-list">
                        ${negatives.map(n => `<li>${n}</li>`).join("")}
                    </ul>
                </div>
            </div>
        `;
    }

    async function generateGeminiEtfHoldingsReport(etf, apiKey) {
        const holdingsStr = (etf.holdings || []).map(h => `${h.name} (${h.weight.toFixed(2)}%)`).join(", ");
        const prompt = `You are a highly experienced quantitative portfolio analyst.
Analyze the holdings of the following JSE ETF:
Ticker: ${etf.ticker}
Name: ${etf.name}
Asset Class: ${etf.assetClass}
Risk Level: ${etf.risk}
TER (Fees): ${etf.ter}%
Dividend Yield: ${etf.yield}%
Top Holdings: [${holdingsStr}]

Provide a concise, professional assessment of the current holdings split into positive attributes and negative/risky attributes:
1. **Positives (Pros)**: List 2-3 specific bullet points highlighting positive aspects of its current holdings (e.g. strong cash flows, diversification, defensive stability, high-growth tailwinds, low fee structure, currency hedge benefits).
2. **Negatives (Cons)**: List 2-3 specific bullet points highlighting potential risks or negative aspects (e.g. concentration risk, exposure to volatile commodity prices, local political/infrastructure hurdles, high management fees, lack of dividend growth, currency drag).

FORMATTING RULES:
- Use clean, professional HTML.
- Format the output EXACTLY inside a two-column grid. Do NOT include heading tags like <h4> or <h3>. Just write a container div with class "analysis-grid", containing two divs with class "analysis-column".
- The first "analysis-column" must start with:
  <span class="analysis-column-title positive"><i data-lucide="plus-circle" style="width:12px; height:12px;"></i> Holdings Positives</span>
  followed by an HTML list <ul class="analysis-list"> containing <li> tags with brief, bold-prefixed explanations.
- The second "analysis-column" must start with:
  <span class="analysis-column-title negative"><i data-lucide="minus-circle" style="width:12px; height:12px;"></i> Holdings Negatives</span>
  followed by an HTML list <ul class="analysis-list"> containing <li> tags with brief, bold-prefixed explanations.
- Keep each bullet point short, punchy, and highly relevant.
- Do NOT wrap the output in markdown block ticks like \`\`\`html or \`\`\$. Write raw HTML text only.
- Write with professional, objective, and executive tone.`;

        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [{ text: prompt }]
                    }]
                })
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error?.message || `HTTP error ${response.status}`);
            }

            const data = await response.json();
            let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!resultText) {
                throw new Error("Empty response received from Gemini LLM API.");
            }

            resultText = resultText.replace(/^\s*```html/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();
            return resultText;
        } catch (err) {
            console.error("Gemini API call failed for ETF holdings analysis:", err);
            throw err;
        }
    }

    function setupRegistryAiAnalyst(etf) {
        const container = document.getElementById("etf-holdings-analysis-section");
        if (!container) return;

        container.innerHTML = `
            <div class="sankey-ai-analyst-wrapper glass-box" id="registry-ai-analyst-wrapper" style="margin-top: 16px; padding: 24px; display:flex; flex-direction:column; gap:12px; width: 100%;">
                <div class="ai-analyst-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div class="ai-analyst-title-group" style="display:flex; align-items:center; gap:8px;">
                        <i data-lucide="sparkles" class="ai-sparkles-icon"></i>
                        <h6 style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-primary); letter-spacing:0.5px; margin:0;">AI Holdings Analyst</h6>
                    </div>
                    <div class="ai-analyst-actions" style="display:flex; align-items:center; gap:8px;">
                        <input type="password" class="gemini-key-input" id="registry-gemini-key" placeholder="Enter Gemini Key..." title="Your API key is saved locally in your browser's localStorage">
                        <button type="button" class="ai-analyze-btn" id="registry-ai-btn">
                            <i data-lucide="cpu" style="width: 12px; height: 12px;"></i> Analyze Holdings
                        </button>
                    </div>
                </div>
                <div class="ai-analyst-result-box" style="margin-top: 10px;">
                    <div class="ai-result-placeholder">
                        <i data-lucide="info" style="width: 13px; height: 13px;"></i>
                        <span>Click 'Analyze Holdings' to generate an AI study of <strong>${etf.ticker}</strong> holdings, risk profile, and strategic outlook.</span>
                    </div>
                    <div class="ai-result-content hide"></div>
                    <div class="ai-result-loading hide">
                        <div class="sankey-spinner"></div>
                        <span>AI Analyst is studying ${etf.ticker} holdings, expense ratios, and asset-class specific risks...</span>
                    </div>
                </div>
            </div>
        `;
        
        lucide.createIcons();

        const keyInput = document.getElementById("registry-gemini-key");
        const analyzeBtn = document.getElementById("registry-ai-btn");
        const placeholder = container.querySelector(".ai-result-placeholder");
        const content = container.querySelector(".ai-result-content");
        const loading = container.querySelector(".ai-result-loading");

        // Prepopulate key
        const storedKey = localStorage.getItem("gemini_api_key");
        if (storedKey && keyInput) {
            keyInput.value = storedKey;
        }

        if (keyInput) {
            keyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                localStorage.setItem("gemini_api_key", value);
                const portInput = document.getElementById("portfolio-gemini-key");
                if (portInput) portInput.value = value;
                const buildInput = document.getElementById("builder-gemini-key");
                if (buildInput) buildInput.value = value;
            });
        }

        if (analyzeBtn) {
            analyzeBtn.addEventListener("click", async () => {
                const apiKey = keyInput.value.trim();
                if (apiKey) {
                    localStorage.setItem("gemini_api_key", apiKey);
                    // Sync other key inputs
                    const portInput = document.getElementById("portfolio-gemini-key");
                    if (portInput) portInput.value = apiKey;
                    const buildInput = document.getElementById("builder-gemini-key");
                    if (buildInput) buildInput.value = apiKey;
                } else {
                    localStorage.removeItem("gemini_api_key");
                    // Clear other inputs
                    const portInput = document.getElementById("portfolio-gemini-key");
                    if (portInput) portInput.value = "";
                    const buildInput = document.getElementById("builder-gemini-key");
                    if (buildInput) buildInput.value = "";
                }

                analyzeBtn.disabled = true;
                placeholder.classList.add("hide");
                content.classList.add("hide");
                loading.classList.remove("hide");

                try {
                    let reportHtml = "";
                    if (apiKey) {
                        reportHtml = await generateGeminiEtfHoldingsReport(etf, apiKey);
                        reportHtml = `
                            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px dashed rgba(255,255,255,0.08); padding-bottom:8px; margin-bottom:10px;">
                                <span style="font-size:10px; font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.5px;">AI Holdings Analyst Report</span>
                                <span class="analysis-badge ai">Gemini AI</span>
                            </div>
                            ${reportHtml}
                        `;
                    } else {
                        reportHtml = generateLocalHeuristicEtfReport(etf);
                        reportHtml = `
                            <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px dashed rgba(255,255,255,0.08); padding-bottom:8px; margin-bottom:10px;">
                                <span style="font-size:10px; font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.5px;">AI Holdings Analyst Report</span>
                                <span class="analysis-badge heuristic">Local Analysis</span>
                            </div>
                            ${reportHtml}
                        `;
                    }

                    content.innerHTML = reportHtml;
                    loading.classList.add("hide");
                    content.classList.remove("hide");
                    lucide.createIcons();
                } catch (err) {
                    console.error("AI Holdings Analysis failed:", err);
                    content.innerHTML = `
                        <div style="color: var(--danger); font-size: 11px; display: flex; align-items: center; gap: 8px; padding: 10px 0;">
                            <i data-lucide="alert-octagon" style="width: 16px; height: 16px;"></i>
                            <span>AI Analysis Failed: ${err.message}. Please check your Gemini API key and connection, or clear the key to run the local analysis.</span>
                        </div>
                    `;
                    loading.classList.add("hide");
                    content.classList.remove("hide");
                    lucide.createIcons();
                } finally {
                    analyzeBtn.disabled = false;
                }
            });
        }
    }

    // --- MARKOWITZ FRONTIER OPTIMIZER ENGINE ---

    function populateOptimizerChecklist() {
        const container = document.getElementById("opt-checklist-container");
        if (!container) return;

        // Group or sort ETFs by assetClass, then by ticker
        const sorted = [...etfs].sort((a, b) => {
            const classA = a.assetClass || "Other";
            const classB = b.assetClass || "Other";
            if (classA !== classB) {
                return classA.localeCompare(classB);
            }
            const tickA = a.ticker || "";
            const tickB = b.ticker || "";
            return tickA.localeCompare(tickB);
        });

        // Set of default selected tickers
        const defaultSelected = ["STX40", "SYGP", "CSEOM", "NFEMOM", "STXIND"];
        optimizerSelectedTickers = [...defaultSelected];
        optimizerResultsTickers = [...defaultSelected];

        container.innerHTML = sorted.map(etf => {
            const isChecked = defaultSelected.includes(etf.ticker) ? "checked" : "";
            const return1Y = (etf.r250 !== undefined && etf.r250 !== null && !isNaN(etf.r250)) ? `${etf.r250.toFixed(1)}%` : "N/A";
            
            const assetClass = etf.assetClass || "Other";
            let classBadge = "";
            if (assetClass === "SA Equity") classBadge = "badge-sa";
            else if (assetClass === "Global Equity") classBadge = "badge-global";
            else if (assetClass === "Fixed Income") classBadge = "badge-bonds";
            else if (assetClass === "Commodities") classBadge = "badge-commodities";
            else if (assetClass === "Real Estate") classBadge = "badge-property";
            else classBadge = "badge-other";

            const displayClass = assetClass.replace(" Equity", "");

            return `
                <label class="opt-etf-row" style="display:flex; justify-content:space-between; align-items:center; padding:8px; border-bottom:1px solid rgba(255,255,255,0.04); cursor:pointer; font-size:11px; transition:var(--transition); border-radius:var(--radius-sm); margin-bottom:2px;">
                    <div style="display:flex; align-items:center; gap:8px; max-width:70%;">
                        <input type="checkbox" class="opt-checkbox" data-ticker="${etf.ticker}" ${isChecked} style="cursor:pointer; accent-color:var(--accent);">
                        <div style="display:flex; flex-direction:column;">
                            <span style="font-weight:700; color:var(--text-primary);">${etf.ticker}</span>
                            <span style="font-size:9px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:180px;">${etf.name}</span>
                        </div>
                    </div>
                    <div style="display:flex; align-items:center; gap:8px;">
                        <span class="opt-class-tag ${classBadge}" style="font-size:8px; padding:2px 5px; border-radius:4px; font-weight:700; text-transform:uppercase;">${displayClass}</span>
                        <span style="font-weight:600; color:${(etf.r250 !== null && etf.r250 !== undefined && etf.r250 >= 0) ? 'var(--success)' : (etf.r250 !== null && etf.r250 !== undefined) ? 'var(--danger)' : 'var(--text-muted)'}; min-width:35px; text-align:right;">${return1Y}</span>
                    </div>
                </label>
            `;
        }).join("");

        // Bind checklist checkbox events
        container.querySelectorAll(".opt-checkbox").forEach(chk => {
            chk.addEventListener("change", (e) => {
                const ticker = e.target.dataset.ticker;
                if (e.target.checked) {
                    if (!optimizerSelectedTickers.includes(ticker)) {
                        optimizerSelectedTickers.push(ticker);
                    }
                } else {
                    const idx = optimizerSelectedTickers.indexOf(ticker);
                    if (idx > -1) {
                        optimizerSelectedTickers.splice(idx, 1);
                    }
                }
                updateSelectedCount();
            });
        });

        // Set up filtering by search input, issuer and fund type (asset class)
        const searchInput = document.getElementById("opt-search-input");
        const optIssuerFilter = document.getElementById("opt-issuer-filter");
        const optClassFilter = document.getElementById("opt-class-filter");

        function filterOptimizerChecklist() {
            const query = searchInput ? searchInput.value.toLowerCase().trim() : "";
            const issuerVal = optIssuerFilter ? optIssuerFilter.value : "all";
            const classVal = optClassFilter ? optClassFilter.value : "all";

            container.querySelectorAll(".opt-etf-row").forEach(row => {
                const chk = row.querySelector(".opt-checkbox");
                if (!chk) return;
                const ticker = chk.dataset.ticker;
                const etf = etfs.find(e => e.ticker === ticker);
                if (!etf) return;

                const matchesIssuer = (issuerVal === "all") || (etf.issuer === issuerVal) || (issuerVal === "Other" && !["Satrix", "Sygnia", "1nvest", "10X", "FNB", "Absa", "NewFunds", "Stanlib", "Ashburton"].includes(etf.issuer));
                const matchesClass = (classVal === "all") || (etf.assetClass === classVal);
                const matchesQuery = !query || etf.ticker.toLowerCase().includes(query) || etf.name.toLowerCase().includes(query) || etf.issuer.toLowerCase().includes(query);

                if (matchesIssuer && matchesClass && matchesQuery) {
                    row.style.display = "flex";
                } else {
                    row.style.display = "none";
                }
            });
        }

        if (searchInput) searchInput.addEventListener("input", filterOptimizerChecklist);
        if (optIssuerFilter) optIssuerFilter.addEventListener("change", filterOptimizerChecklist);
        if (optClassFilter) optClassFilter.addEventListener("change", filterOptimizerChecklist);

        // Set up All/None buttons to operate on currently visible (filtered) items
        const allBtn = document.getElementById("opt-select-all-btn");
        if (allBtn) {
            allBtn.addEventListener("click", () => {
                container.querySelectorAll(".opt-etf-row").forEach(row => {
                    if (row.style.display !== "none") {
                        const chk = row.querySelector(".opt-checkbox");
                        if (chk && !chk.checked) {
                            chk.checked = true;
                            if (!optimizerSelectedTickers.includes(chk.dataset.ticker)) {
                                optimizerSelectedTickers.push(chk.dataset.ticker);
                            }
                        }
                    }
                });
                updateSelectedCount();
            });
        }

        const noneBtn = document.getElementById("opt-clear-all-btn");
        if (noneBtn) {
            noneBtn.addEventListener("click", () => {
                container.querySelectorAll(".opt-etf-row").forEach(row => {
                    if (row.style.display !== "none") {
                        const chk = row.querySelector(".opt-checkbox");
                        if (chk && chk.checked) {
                            chk.checked = false;
                            const idx = optimizerSelectedTickers.indexOf(chk.dataset.ticker);
                            if (idx > -1) {
                                optimizerSelectedTickers.splice(idx, 1);
                            }
                        }
                    }
                });
                updateSelectedCount();
            });
        }

        updateSelectedCount();
    }

    function updateSelectedCount() {
        const countBadge = document.getElementById("opt-selected-count");
        if (countBadge) {
            countBadge.textContent = `${optimizerSelectedTickers.length} Selected`;
        }
    }

    function formatPortfolioWeights(universe, weights) {
        let totalPct = 0;
        const items = universe.map((etf, idx) => {
            const pct = Math.round(weights[idx] * 100);
            totalPct += pct;
            return { ticker: etf.ticker, pct: pct };
        });

        // Resolve rounding error to sum to 100%
        if (totalPct !== 100 && items.length > 0) {
            const diff = 100 - totalPct;
            items[0].pct += diff;
        }

        // Sort descending by weight
        items.sort((a, b) => b.pct - a.pct);

        return items.filter(item => item.pct > 0).map(item => `
            <div style="display:flex; flex-direction:column; gap:2px; font-size:10px; margin-bottom: 4px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span style="font-weight:600; color:var(--text-secondary);">${item.ticker}</span>
                    <span style="font-weight:700; color:var(--text-primary);">${item.pct}%</span>
                </div>
                <div style="height:4px; background:rgba(255,255,255,0.04); border-radius:2px; overflow:hidden;">
                    <div style="width:${item.pct}%; height:100%; background:linear-gradient(90deg, #00f2fe 0%, #7c3aed 100%); border-radius:2px;"></div>
                </div>
            </div>
        `).join("");
    }

    async function runMarkowitzOptimization() {
        if (optimizerSelectedTickers.length < 2) {
            alert("Markowitz Mean-Variance optimization requires at least 2 selected JSE ETFs to simulate portfolio covariance.");
            return;
        }

        // Preload any missing history from Supabase in parallel
        await Promise.all(optimizerSelectedTickers.map(t => ensureEtfHistoryLoaded(t)));

        const universe = optimizerSelectedTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        const n = universe.length;
        if (n < 2) return;

        // Display results container and hide placeholder
        const placeholder = document.getElementById("opt-results-placeholder");
        const resultsContainer = document.getElementById("opt-results-container");
        if (placeholder) placeholder.classList.add("hide");
        if (resultsContainer) resultsContainer.classList.remove("hide");

        // 1. Calculate daily returns & expected returns (align lengths to prevent NaN covariance matrix)
        const dailyReturns = [];
        const meanReturns = [];
        
        const minLen = Math.max(2, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history ? etf.history.slice(-minLen) : [];
            const returns = [];
            let sum = 0;
            for (let i = 1; i < prices.length; i++) {
                const r = (prices[i] - prices[i - 1]) / prices[i - 1];
                returns.push(r);
                sum += r;
            }
            dailyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        // 2. Calculate Covariance Matrix
        const covMatrix = [];
        const len = dailyReturns.length > 0 ? dailyReturns[0].length : 0;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        // 3. Monte Carlo Search
        const rfInput = document.getElementById("opt-rf-rate");
        const rfVal = rfInput ? parseFloat(rfInput.value) / 100 : 0.07;
        const simInput = document.getElementById("opt-sim-count");
        const simCount = simInput ? parseInt(simInput.value) : 3000;

        let bestSharpe = -Infinity;
        let msWeights = null;
        let msReturn = 0;
        let msVol = 0;

        let minVol = Infinity;
        let mvWeights = null;
        let mvReturn = 0;
        let mvVol = 0;

        optimizerSimulations = [];
        optimizerFrontierPoints = [];

        // Dynamic deterministic RNG for reproducible results
        const seed = "markowitz-frontier-simulation";
        let hash = 0;
        for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
        function deterministicRng() {
            let x = Math.sin(hash++) * 10000;
            return x - Math.floor(x);
        }

        for (let sim = 0; sim < simCount; sim++) {
            let rawWeights = [];
            let sumWeights = 0;
            for (let i = 0; i < n; i++) {
                const w = deterministicRng();
                rawWeights.push(w);
                sumWeights += w;
            }
            const weights = rawWeights.map(w => w / sumWeights);

            let portDailyReturn = 0;
            for (let i = 0; i < n; i++) {
                portDailyReturn += weights[i] * meanReturns[i];
            }
            const portReturnAnnual = portDailyReturn * 250;

            let portVariance = 0;
            for (let i = 0; i < n; i++) {
                for (let j = 0; j < n; j++) {
                    portVariance += weights[i] * weights[j] * covMatrix[i][j];
                }
            }
            const portVolDaily = Math.sqrt(Math.max(0, portVariance));
            const portVolAnnual = portVolDaily * Math.sqrt(250);

            const sharpe = portVolAnnual > 0.0001 ? (portReturnAnnual - rfVal) / portVolAnnual : -99;

            const point = {
                x: parseFloat((portVolAnnual * 100).toFixed(2)),
                y: parseFloat((portReturnAnnual * 100).toFixed(2)),
                weights: weights,
                sharpe: sharpe
            };

            optimizerSimulations.push(point);

            // Capture simulated coordinates for plotting (every N simulations to avoid crowding)
            const sampleFactor = simCount >= 5000 ? 8 : 4;
            if (sim % sampleFactor === 0 && portVolAnnual > 0) {
                optimizerFrontierPoints.push({
                    x: point.x,
                    y: point.y
                });
            }

            if (sharpe > bestSharpe) {
                bestSharpe = sharpe;
                msWeights = weights;
                msReturn = portReturnAnnual;
                msVol = portVolAnnual;
            }

            if (portVolAnnual < minVol) {
                minVol = portVolAnnual;
                mvWeights = weights;
                mvReturn = portReturnAnnual;
                mvVol = portVolAnnual;
            }
        }

        // Store global optimal results
        optimizerOptimalPoint = { x: parseFloat((msVol * 100).toFixed(2)), y: parseFloat((msReturn * 100).toFixed(2)), label: "Max Sharpe Ratio Optimal" };
        optimizerMinVolPoint = { x: parseFloat((mvVol * 100).toFixed(2)), y: parseFloat((mvReturn * 100).toFixed(2)), label: "Minimum Risk Portfolio" };

        optimizerOptimalWeights = msWeights;
        optimizerMinVolWeights = mvWeights;
        optimizerResultsTickers = universe.map(e => e.ticker);

        // Render Outputs in UI
        document.getElementById("opt-ms-return").textContent = `${(msReturn * 100).toFixed(1)}%`;
        document.getElementById("opt-ms-vol").textContent = `${(msVol * 100).toFixed(1)}%`;
        document.getElementById("opt-ms-sharpe").textContent = bestSharpe.toFixed(2);
        document.getElementById("opt-ms-weights-container").innerHTML = formatPortfolioWeights(universe, msWeights);

        document.getElementById("opt-mv-return").textContent = `${(mvReturn * 100).toFixed(1)}%`;
        document.getElementById("opt-mv-vol").textContent = `${(mvVol * 100).toFixed(1)}%`;
        document.getElementById("opt-mv-sharpe").textContent = (mvVol > 0.0001 ? (mvReturn - rfVal) / mvVol : -99).toFixed(2);
        document.getElementById("opt-mv-weights-container").innerHTML = formatPortfolioWeights(universe, mvWeights);

        // Set up Risk Sandbox Slider constraints
        setupRiskSlider(mvVol * 100, Math.max(...optimizerSimulations.map(s => s.x)));

        // Plot Efficient Frontier Chart
        drawEfficientFrontier(optimizerFrontierPoints, optimizerOptimalPoint, null, optimizerMinVolPoint);
    }

    function setupRiskSlider(minVol, maxVol) {
        const sliderSection = document.getElementById("opt-interactive-risk-section");
        const slider = document.getElementById("opt-risk-slider");
        const label = document.getElementById("opt-risk-slider-label");
        const sandboxCard = document.getElementById("opt-sandbox-card");

        if (!slider || !sliderSection) return;

        sliderSection.classList.remove("hide");

        // Map 0-100 range to minVol-maxVol
        slider.min = 0;
        slider.max = 100;
        slider.value = 50;

        const updateSandbox = () => {
            const pct = parseInt(slider.value) / 100;
            const targetVol = minVol + pct * (maxVol - minVol);
            
            label.textContent = `Target Annual Volatility: ${targetVol.toFixed(1)}%`;

            // Locate simulation closest to target volatility
            let closest = null;
            let minDiff = Infinity;
            optimizerSimulations.forEach(sim => {
                const diff = Math.abs(sim.x - targetVol);
                if (diff < minDiff) {
                    minDiff = diff;
                    closest = sim;
                }
            });

            if (closest) {
                sandboxCard.style.display = "block";
                document.getElementById("opt-sb-return").textContent = `${closest.y.toFixed(1)}%`;
                document.getElementById("opt-sb-vol").textContent = `${closest.x.toFixed(1)}%`;
                document.getElementById("opt-sb-sharpe").textContent = closest.sharpe.toFixed(2);

                const universe = optimizerResultsTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
                document.getElementById("opt-sb-weights-container").innerHTML = formatPortfolioWeights(universe, closest.weights);
                
                optimizerCurrentPoint = { x: closest.x, y: closest.y, label: `Custom Target (Vol: ${closest.x.toFixed(1)}%)` };
                optimizerCurrentWeights = closest.weights;

                // Redraw Efficient Frontier with user's sandbox selection dot
                drawEfficientFrontier(optimizerFrontierPoints, optimizerOptimalPoint, optimizerCurrentPoint, optimizerMinVolPoint);
            }
        };

        // Remove previous event listener to avoid double bindings
        slider.removeEventListener("input", updateSandbox);
        slider.addEventListener("input", updateSandbox);
        updateSandbox();
    }

    function loadOptimizerWeightsIntoBuilder(type) {
        let weights = null;
        let universe = optimizerResultsTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        
        if (type === "ms") {
            weights = optimizerOptimalWeights;
        } else if (type === "mv") {
            weights = optimizerMinVolWeights;
        } else if (type === "sb") {
            weights = optimizerCurrentWeights;
        }

        if (!weights) return;

        // Safeguard to prevent mismatching lengths if data state is out of sync
        if (universe.length !== weights.length) {
            console.error("Length mismatch between optimizer results universe and computed weights.");
            return;
        }

        // Convert weights array to allocation dictionary
        const allocations = {};
        let totalPct = 0;
        universe.forEach((etf, idx) => {
            const pct = Math.round(weights[idx] * 100);
            allocations[etf.ticker] = pct;
            totalPct += pct;
        });

        // Resolve rounding error to sum to 100%
        if (totalPct !== 100 && universe.length > 0) {
            const diff = 100 - totalPct;
            allocations[universe[0].ticker] += diff;
        }

        // Apply allocations to custom builder (including 0% weights, so they are not dropped)
        customAllocations = {};
        Object.entries(allocations).forEach(([ticker, pct]) => {
            if (pct >= 0) {
                customAllocations[ticker] = pct;
            }
        });
        saveCustomAllocations();

        // Refresh Builder UI elements
        populateBuilderSelectOptions();
        renderCustomSliders();
        recalculateCustomPortfolio();

        // Switch main navigation tab to portfolio
        const portTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
        if (portTab) {
            portTab.classList.add("active");
            document.querySelectorAll(".nav-tab").forEach(t => {
                if (t !== portTab) t.classList.remove("active");
            });
            explorerPanel.classList.add("hide");
            portfoliosPanel.classList.remove("hide");
            if (optimizerPanel) optimizerPanel.classList.add("hide");
            if (trackerPanel) trackerPanel.classList.add("hide");
            if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
            chartModeToggle.classList.remove("hide");
            if (chartMode === "backtest" && rebalanceToggleWrapper) {
                rebalanceToggleWrapper.classList.remove("hide");
            }
        }

        // Switch portfolio tab view to custom
        const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
        if (customTab) {
            document.querySelectorAll(".portfolio-tab").forEach(t => t.classList.remove("active"));
            customTab.classList.add("active");
            activePortfolioId = "custom";
            
            // Show Custom Builder UI and hide standard portfolio details card
            portfolioDetailsCard.classList.add("hide");
            customBuilderCard.classList.remove("hide");

            // Render panel details
            renderPortfolioPanel("custom");
        }

        // Trigger custom backtest
        backtestCustomPortfolio();

        alert(`Successfully loaded optimization weights into the Custom Builder portfolio! Feel free to backtest, modify weights, or query the AI Overlap Analyst.`);
    }

    // --- COPY / PASTE OPTIMIZER WEIGHTS UTILITIES ---

    function copyOptimizerWeights(type) {
        let weights = null;
        let universe = optimizerResultsTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        
        if (type === "ms") {
            weights = optimizerOptimalWeights;
        } else if (type === "mv") {
            weights = optimizerMinVolWeights;
        } else if (type === "sb") {
            weights = optimizerCurrentWeights;
        }

        if (!weights) {
            alert("No solved weights available to copy. Please run the Markowitz solver first.");
            return;
        }

        // Convert weights array to allocation dictionary
        const allocations = {};
        let totalPct = 0;
        universe.forEach((etf, idx) => {
            const pct = Math.round(weights[idx] * 100);
            allocations[etf.ticker] = pct;
            totalPct += pct;
        });

        // Resolve rounding error to sum to 100%
        if (totalPct !== 100 && universe.length > 0) {
            const diff = 100 - totalPct;
            allocations[universe[0].ticker] += diff;
        }

        // Keep only weights > 0
        const cleanAllocations = {};
        Object.entries(allocations).forEach(([ticker, pct]) => {
            if (pct > 0) {
                cleanAllocations[ticker] = pct;
            }
        });

        // Format to string representation
        const textToCopy = Object.entries(cleanAllocations).map(([ticker, pct]) => `${ticker}: ${pct}%`).join(", ");
        const jsonStr = JSON.stringify(cleanAllocations);

        // Copy to clipboard
        navigator.clipboard.writeText(textToCopy).then(() => {
            // Save to localStorage
            localStorage.setItem("jse_etf_copied_frontier_weights", jsonStr);
            
            // Show temporary success state on the copy button
            const copyBtn = document.getElementById(`opt-${type}-copy-btn`);
            if (copyBtn) {
                const originalHtml = copyBtn.innerHTML;
                copyBtn.innerHTML = `<i data-lucide="check" style="width: 11px; height: 11px; color: var(--success);"></i> Copied!`;
                copyBtn.style.borderColor = "var(--success)";
                copyBtn.style.color = "var(--success)";
                setTimeout(() => {
                    copyBtn.innerHTML = originalHtml;
                    copyBtn.style.borderColor = "";
                    copyBtn.style.color = "";
                    lucide.createIcons();
                }, 2000);
                lucide.createIcons();
            }
        }).catch(err => {
            console.error("Failed to copy weights to clipboard:", err);
            // Fallback: save to localStorage anyway
            localStorage.setItem("jse_etf_copied_frontier_weights", jsonStr);
            
            // Still show visual indication
            const copyBtn = document.getElementById(`opt-${type}-copy-btn`);
            if (copyBtn) {
                const originalHtml = copyBtn.innerHTML;
                copyBtn.innerHTML = `<i data-lucide="check" style="width: 11px; height: 11px; color: var(--success);"></i> Copied!`;
                copyBtn.style.borderColor = "var(--success)";
                copyBtn.style.color = "var(--success)";
                setTimeout(() => {
                    copyBtn.innerHTML = originalHtml;
                    copyBtn.style.borderColor = "";
                    copyBtn.style.color = "";
                    lucide.createIcons();
                }, 2000);
                lucide.createIcons();
            }
        });
    }

    function parseWeightsText(text) {
        if (!text) return null;
        
        // Try JSON first
        try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') {
                const allocations = {};
                let isPercent = false;
                // Check if values are fractions (e.g. 0.4) or percentages (e.g. 40)
                for (const [ticker, val] of Object.entries(parsed)) {
                    const num = parseFloat(val);
                    if (isNaN(num)) continue;
                    if (num > 1) isPercent = true;
                }
                for (const [ticker, val] of Object.entries(parsed)) {
                    const cleanTicker = ticker.trim().toUpperCase();
                    const num = parseFloat(val);
                    if (isNaN(num)) continue;
                    allocations[cleanTicker] = isPercent ? Math.round(num) : Math.round(num * 100);
                }
                if (Object.keys(allocations).length > 0) return allocations;
            }
        } catch (e) {
            console.debug('[ai-parser] JSON allocation extraction failed, falling back to line parser:', e);
        }

        // Try text line-by-line or separated by commas/bullets
        const allocations = {};
        const cleanText = text.replace(/[\n\r\t||,]/g, ' ');
        const tokens = cleanText.split(/\s+/);
        for (let i = 0; i < tokens.length; i++) {
            const token = tokens[i].trim().replace(/[^A-Z0-9]/gi, '');
            if (/^[A-Z][A-Z0-9]{1,7}$/i.test(token)) {
                // Look ahead for a number in the next few tokens
                for (let j = i + 1; j <= Math.min(i + 3, tokens.length - 1); j++) {
                    const nextToken = tokens[j].trim();
                    const numMatch = nextToken.match(/^(\d+(?:\.\d+)?)(%)?$/);
                    if (numMatch) {
                        const num = parseFloat(numMatch[1]);
                        const isPercent = numMatch[2] === '%' || num > 1;
                        allocations[token.toUpperCase()] = isPercent ? Math.round(num) : Math.round(num * 100);
                        i = j; // skip forward
                        break;
                    }
                }
            }
        }
        return Object.keys(allocations).length > 0 ? allocations : null;
    }

    function applyAllocationsToBuilder(allocations) {
        // Clear previous allocations
        customAllocations = {};
        
        // Load the new ones
        Object.entries(allocations).forEach(([ticker, pct]) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (etf) {
                customAllocations[ticker] = pct;
            }
        });

        saveCustomAllocations();

        // Refresh Builder UI elements
        populateBuilderSelectOptions();
        renderCustomSliders();
        recalculateCustomPortfolio();

        // Trigger custom backtest if weights sum to 100%
        let total = 0;
        Object.values(customAllocations).forEach(w => total += w);
        if (total === 100) {
            backtestCustomPortfolio();
        }
    }

    function promptManualPaste() {
        const text = prompt("No copied weights found. Please paste your weights text below (e.g. STX40: 40%, SYGP: 60%):");
        if (text) {
            const parsed = parseWeightsText(text);
            if (parsed) {
                applyAllocationsToBuilder(parsed);
                alert("Successfully parsed and pasted manual weights!");
            } else {
                alert("Failed to parse weights. Please use the format 'TICKER: WEIGHT%' (e.g., STX40: 45%, SYGP: 55%).");
            }
        }
    }

    function pasteCopiedWeightsIntoBuilder() {
        // 1. Try to read from localStorage first for an instant, seamless transfer
        let savedData = localStorage.getItem("jse_etf_copied_frontier_weights");
        let parsed = null;

        if (savedData) {
            try {
                parsed = JSON.parse(savedData);
            } catch (e) {
                console.error("Failed to parse internally copied frontier weights:", e);
            }
        }

        // 2. If available, try system clipboard paste, fallback to localStorage
        if (navigator.clipboard && navigator.clipboard.readText) {
            navigator.clipboard.readText().then(text => {
                let parsedFromClipboard = parseWeightsText(text);
                if (parsedFromClipboard) {
                    applyAllocationsToBuilder(parsedFromClipboard);
                    alert("Successfully pasted weights from clipboard into Custom Builder!");
                } else if (parsed) {
                    applyAllocationsToBuilder(parsed);
                    alert("Successfully pasted internally copied weights into Custom Builder!");
                } else {
                    promptManualPaste();
                }
            }).catch(err => {
                // Clipboard permission denied or failed, fallback to internal storage
                if (parsed) {
                    applyAllocationsToBuilder(parsed);
                    alert("Successfully pasted internally copied weights into Custom Builder!");
                } else {
                    promptManualPaste();
                }
            });
        } else {
            // Clipboard API not supported, fallback to internal storage
            if (parsed) {
                applyAllocationsToBuilder(parsed);
                alert("Successfully pasted internally copied weights into Custom Builder!");
            } else {
                promptManualPaste();
            }
        }
    }

    // --- CHART CONTROLLER ---

    const chartColors = [
        "#00f2fe", // Neon Teal
        "#a855f7", // Purple
        "#10b981", // Emerald
        "#f59e0b", // Gold
        "#ef4444", // Rose
        "#3b82f6"  // Sapphire Blue
    ];

    function toggleEtfSelection(ticker) {
        // If portfolio mode is active, switch to comparison mode
        if (chartMode === "backtest") {
            chartMode = "comparison";
        }

        const idx = selectedEtfs.indexOf(ticker);
        if (idx > -1) {
            selectedEtfs.splice(idx, 1);
        } else {
            if (selectedEtfs.length >= 5) {
                alert("For visual clarity, you can compare up to 5 ETFs simultaneously.");
                return;
            }
            selectedEtfs.push(ticker);
        }

        renderEtfCards(); // Re-render to update selected classes
        updateComparisonChips();
        drawComparisonChart();
    }

    function updateComparisonChips() {
        if (selectedEtfs.length === 0) {
            comparisonChipsBar.classList.add("hide");
            clearChartBtn.classList.add("hide");
            return;
        }

        comparisonChipsBar.classList.remove("hide");
        clearChartBtn.classList.remove("hide");

        compareChipsList.innerHTML = "";
        selectedEtfs.forEach((ticker, index) => {
            const chip = document.createElement("div");
            chip.className = "compare-chip";
            chip.innerHTML = `
                <span class="compare-chip-color" style="background-color: ${chartColors[index % chartColors.length]}"></span>
                <span>${ticker}</span>
                <button class="compare-chip-close" data-ticker="${ticker}">
                    <i data-lucide="x" style="width:10px; height:10px;"></i>
                </button>
            `;

            chip.querySelector(".compare-chip-close").addEventListener("click", (e) => {
                e.stopPropagation();
                toggleEtfSelection(ticker);
            });

            compareChipsList.appendChild(chip);
        });
        lucide.createIcons();
    }

    function updateChartControls() {
        if (!rebalanceToggleWrapper) return;
        if (chartMode === "backtest") {
            rebalanceToggleWrapper.classList.remove("hide");
        } else {
            rebalanceToggleWrapper.classList.add("hide");
        }

        // Toggle the Frontier Sandbox Sidebar next to the Chart
        const sandboxSidebar = document.getElementById("chart-frontier-sandbox-sidebar");
        if (sandboxSidebar) {
            if (chartMode === "frontier") {
                sandboxSidebar.classList.remove("hide");
            } else {
                sandboxSidebar.classList.add("hide");
            }
            // Trigger Chart.js resizing asynchronously to handle width changes cleanly
            if (chartInstance) {
                setTimeout(() => {
                    chartInstance.resize();
                }, 50);
            }
        }
    }

    function drawDefaultChart() {
        chartMode = "comparison";
        selectedEtfs = [];
        updateComparisonChips();
        drawComparisonChart();
    }

    function drawComparisonChart() {
        isolatedDatasetIndex = null;
        timeframeContainer.classList.remove("hide");
        updateChartControls();
        const tickersToPlot = selectedEtfs.length > 0 ? selectedEtfs : ["STX40"]; // Fallback to JSE Top 40 benchmark
        const length = timeframeDays;
        const dateLabels = generateTradingDates(length);

        chartMainTitle.textContent = selectedEtfs.length > 0 ? "ETF Cumulative Returns comparison" : "JSE Index Benchmark (Satrix 40)";

        const returnLabels = [];
        const datasets = tickersToPlot.map((ticker, index) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return null;

            // Extract price range
            const rawPrices = etf.history ? etf.history.slice(-length) : [];
            const basePrice = rawPrices.length > 0 ? rawPrices[0] : 1.0;

            // Pad with nulls at the beginning if ETF history is shorter than target length
            const pctReturns = [];
            const paddedPrices = [];
            for (let i = 0; i < length - rawPrices.length; i++) {
                pctReturns.push(null);
                paddedPrices.push(null);
            }
            rawPrices.forEach(price => {
                const val = basePrice !== 0 ? (((price - basePrice) / basePrice) * 100) : 0.0;
                pctReturns.push(parseFloat(val.toFixed(2)));
                paddedPrices.push(price);
            });

            // Get final return (ignoring nulls)
            const finalReturn = pctReturns[pctReturns.length - 1];
            if (finalReturn !== undefined && finalReturn !== null) {
                const sign = finalReturn >= 0 ? "+" : "";
                returnLabels.push(`${etf.ticker}: ${sign}${finalReturn.toFixed(1)}%`);
            }

            // Build custom arrays for highlighted inception points
            const pointRadiusArr = [];
            const pointHoverRadiusArr = [];
            const pointBgColorArr = [];
            const pointBorderColorArr = [];
            const pointBorderWidthArr = [];
            const pointStyleArr = [];

            const hasInceptionDot = rawPrices.length < length;
            const inceptionIndex = length - rawPrices.length;

            for (let i = 0; i < length; i++) {
                if (hasInceptionDot && i === inceptionIndex) {
                    pointRadiusArr.push(6);
                    pointHoverRadiusArr.push(9);
                    pointBgColorArr.push("#ffffff");
                    pointBorderColorArr.push(chartColors[index % chartColors.length]);
                    pointBorderWidthArr.push(3);
                    pointStyleArr.push("circle");
                } else {
                    pointRadiusArr.push(0);
                    pointHoverRadiusArr.push(5);
                    pointBgColorArr.push(chartColors[index % chartColors.length]);
                    pointBorderColorArr.push("transparent");
                    pointBorderWidthArr.push(0);
                    pointStyleArr.push("circle");
                }
            }

            return {
                label: `${etf.ticker} (${etf.name})`,
                ticker: etf.ticker,
                data: pctReturns,
                rawPrices: paddedPrices,
                borderColor: chartColors[index % chartColors.length],
                backgroundColor: "transparent",
                borderWidth: 2,
                pointRadius: pointRadiusArr,
                pointHoverRadius: pointHoverRadiusArr,
                pointBackgroundColor: pointBgColorArr,
                pointBorderColor: pointBorderColorArr,
                pointBorderWidth: pointBorderWidthArr,
                pointStyle: pointStyleArr,
                tension: 0.15,
                fill: false
            };
        }).filter(d => d !== null);

        const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
        let subtitleText = `Cumulative return (%) over the last ${timeframeLabel}`;
        if (returnLabels.length > 0) {
            subtitleText += ` - [ ${returnLabels.join(" | ")} ]`;
        }
        chartSubTitle.textContent = subtitleText;

        renderChart(dateLabels, datasets, "%");
    }

    function renderChart(labels, datasets, yUnit, chartType = 'line') {
        if (typeof Chart === "undefined" || !window.Chart) {
            console.error("[error] Chart.js SDK is not loaded.");
            showChartOverlay("Chart Library Error", "The Chart.js library is not loaded. Please ensure you are connected to the internet or that your browser is not blocking external scripts.");
            return;
        }

        const ctx = document.getElementById("performanceChart").getContext("2d");
        hideChartOverlay();

        if (chartInstance) {
            chartInstance.destroy();
        }

        const isScatter = chartType === 'scatter';

        chartInstance = new Chart(ctx, {
            type: chartType,
            data: {
                labels: isScatter ? [] : labels,
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    intersect: isScatter,
                    mode: isScatter ? 'nearest' : 'index',
                },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: '#94a3b8',
                            font: { family: 'Outfit', size: 11, weight: 600 }
                        },
                        onClick: function (e, legendItem, legend) {
                            const index = legendItem.datasetIndex;
                            const ci = legend.chart;

                            // Toggle isolated dataset index
                            if (isolatedDatasetIndex === index) {
                                isolatedDatasetIndex = null;
                            } else {
                                isolatedDatasetIndex = index;
                            }

                            // Dynamic Subtitle Update
                            if (chartMode === "comparison") {
                                const returnLabels = [];
                                ci.data.datasets.forEach((dataset, idx) => {
                                    if (isolatedDatasetIndex === null || isolatedDatasetIndex === idx) {
                                        const finalReturn = dataset.data[dataset.data.length - 1];
                                        if (finalReturn !== undefined && finalReturn !== null) {
                                            const sign = finalReturn >= 0 ? "+" : "";
                                            returnLabels.push(`${dataset.ticker || dataset.label.split(" ")[0]}: ${sign}${finalReturn.toFixed(1)}%`);
                                        }
                                    }
                                });

                                const length = timeframeDays;
                                const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
                                let subtitleText = `Cumulative return (%) over the last ${timeframeLabel}`;
                                if (returnLabels.length > 0) {
                                    subtitleText += ` - [ ${returnLabels.join(" | ")} ]`;
                                }
                                chartSubTitle.textContent = subtitleText;
                            } else if (chartMode === "backtest") {
                                const returnLabels = [];
                                const startingCapital = 10000;

                                ci.data.datasets.forEach((dataset, idx) => {
                                    if (isolatedDatasetIndex === null || isolatedDatasetIndex === idx) {
                                        const finalVal = dataset.data[dataset.data.length - 1] || startingCapital;
                                        const returnPct = ((finalVal - startingCapital) / startingCapital) * 100;
                                        const sign = returnPct >= 0 ? "+" : "";
                                        
                                        if (dataset.datasetType === 'portfolio') {
                                            returnLabels.push(`Portfolio: ${sign}${returnPct.toFixed(1)}%`);
                                        } else if (dataset.datasetType === 'custom_portfolio') {
                                            returnLabels.push(`Custom Portfolio: ${sign}${returnPct.toFixed(1)}%`);
                                        } else if (dataset.datasetType === 'benchmark') {
                                            returnLabels.push(`Benchmark: ${sign}${returnPct.toFixed(1)}%`);
                                        }
                                    }
                                });

                                const length = timeframeDays;
                                const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
                                let subtitleText = `Growth of R10,000 invested over the last ${timeframeLabel}`;
                                if (returnLabels.length > 0) {
                                    subtitleText += ` - [ ${returnLabels.join(" | ")} ]`;
                                }
                                chartSubTitle.textContent = subtitleText;
                            }
                        }
                    },
                    tooltip: {
                        enabled: true,
                        backgroundColor: 'rgba(15, 22, 42, 0.95)',
                        titleColor: '#f8fafc',
                        bodyColor: '#e2e8f0',
                        titleFont: { family: 'Outfit', weight: 700 },
                        bodyFont: { family: 'Outfit' },
                        borderColor: 'rgba(255,255,255,0.08)',
                        borderWidth: 1,
                        padding: 10,
                        callbacks: {
                            label: function (context) {
                                if (isScatter) {
                                    const rawVal = context.raw;
                                    if (rawVal && rawVal.label) {
                                        return `${rawVal.label}: Return ${rawVal.y.toFixed(2)}%, Volatility ${rawVal.x.toFixed(2)}%`;
                                    } else if (rawVal) {
                                        return `Simulated Portfolio: Return ${rawVal.y.toFixed(2)}%, Volatility ${rawVal.x.toFixed(2)}%`;
                                    }
                                    return '';
                                }
                                let label = context.dataset.label.split(" (")[0] || '';
                                if (label) label += ': ';
                                if (context.parsed.y !== undefined) {
                                    label += yUnit === "%"
                                        ? `${context.parsed.y > 0 ? '+' : ''}${context.parsed.y}%`
                                        : `R${context.parsed.y.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                                }
                                // Check if this index represents a highlighted inception point
                                const dataset = context.dataset;
                                if (dataset.pointRadius && Array.isArray(dataset.pointRadius) && dataset.pointRadius[context.dataIndex] > 0) {
                                    label += " * [INCEPTION DATE - Fund Launched]";
                                }
                                // Display actual ETF share price if available in dataset
                                if (dataset.rawPrices && dataset.rawPrices[context.dataIndex] !== undefined && dataset.rawPrices[context.dataIndex] !== null) {
                                    const rawPrice = dataset.rawPrices[context.dataIndex];
                                    label += ` (Price: R${rawPrice.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
                                }
                                return label;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        type: isScatter ? 'linear' : 'category',
                        position: 'bottom',
                        title: {
                            display: isScatter,
                            text: 'Annualized Volatility (Risk)',
                            color: '#94a3b8',
                            font: { family: 'Outfit', size: 11, weight: 600 }
                        },
                        grid: { color: 'rgba(255, 255, 255, 0.02)' },
                        ticks: {
                            color: '#64748b',
                            font: { family: 'Outfit', size: 10 },
                            callback: function (value, index, ticks) {
                                if (isScatter) {
                                    return typeof value === 'number' ? `${value.toFixed(1)}%` : value;
                                }
                                const label = this.getLabelForValue(value);
                                if (!label) return "";
                                const parts = label.split(" ");
                                if (parts.length < 3) return label;
                                const day = parts[0];
                                const month = parts[1];
                                const year = parts[2];
                                const totalCount = ticks.length;
                                if (timeframeDays <= 63) {
                                    const step = timeframeDays <= 21 ? 3 : 7;
                                    if (index % step === 0 || index === totalCount - 1) {
                                        return `${day} ${month}`;
                                    }
                                    return "";
                                }
                                if (timeframeDays <= 250) {
                                    const step = timeframeDays <= 126 ? 15 : 21; // ~bi-weekly for 6M, monthly for 1Y
                                    if (index % step === 0 || index === totalCount - 1) {
                                        return `${month} ${year}`;
                                    }
                                    return "";
                                }
                                const step = timeframeDays <= 750 ? 63 : 125; // ~quarterly for 3Y, ~semi-annually for 5Y
                                if (index % step === 0 || index === totalCount - 1) {
                                    return `${month} ${year}`;
                                }
                                return "";
                            }
                        }
                    },
                    y: {
                        type: 'linear',
                        grid: { color: 'rgba(255, 255, 255, 0.02)' },
                        title: {
                            display: isScatter,
                            text: 'Expected Annual Return',
                            color: '#94a3b8',
                            font: { family: 'Outfit', size: 11, weight: 600 }
                        },
                        ticks: {
                            color: '#64748b',
                            font: { family: 'Outfit', size: 10 },
                            callback: function (value) {
                                if (isScatter || yUnit === "%") {
                                    return typeof value === 'number' ? `${value.toFixed(1)}%` : value;
                                }
                                return typeof value === 'number' ? `R${value / 1000}k` : value;
                            }
                        }
                    }
                }
            }
        });
    }

    function drawEfficientFrontier(frontierPoints, optimalPoint, currentPoint, minVolPoint) {
        chartMode = "frontier";
        updateChartControls();

        // Hide standard timeframe buttons when viewing the frontier (since the frontier is calculated over full 250 days)
        timeframeContainer.classList.add("hide");
        clearChartBtn.classList.add("hide");

        const activeTab = document.querySelector(".nav-tab.active")?.dataset?.tab;
        if (activeTab === "optimizer") {
            chartMainTitle.textContent = "Modern Portfolio Theory: Efficient Frontier";
        } else {
            chartMainTitle.textContent = activePortfolioId === "ai"
                ? "Modern Portfolio Theory: Efficient Frontier (AI)"
                : "Modern Portfolio Theory: Efficient Frontier (Custom)";
        }
        chartSubTitle.textContent = "Expected Annual Return vs Volatility (Risk) based on daily covariance metrics";

        const datasets = [];

        // 1. Simulated Portfolios (scatter cloud)
        if (frontierPoints && frontierPoints.length > 0) {
            datasets.push({
                label: "Simulated Portfolios",
                data: frontierPoints,
                backgroundColor: "rgba(0, 242, 254, 0.16)", // Premium Cyan cloud
                borderColor: "transparent",
                borderWidth: 0,
                pointRadius: 2.5,
                pointHoverRadius: 4.5,
                showLine: false
            });
        }

        // 2. Optimized Portfolio dot (Max Sharpe Ratio tangency point)
        if (optimalPoint) {
            datasets.push({
                label: "Max Sharpe Ratio Optimal",
                data: [optimalPoint],
                backgroundColor: "#7c3aed", // Premium neon purple
                borderColor: "#00f2fe",     // Cyan outline
                borderWidth: 2,
                pointRadius: 8,
                pointHoverRadius: 10,
                showLine: false
            });
        }

        // 3. Minimum Volatility dot
        if (minVolPoint) {
            datasets.push({
                label: "Minimum Risk (Min Vol)",
                data: [minVolPoint],
                backgroundColor: "#10b981", // Neon Green
                borderColor: "#ffffff",     // White outline
                borderWidth: 2,
                pointRadius: 8,
                pointHoverRadius: 10,
                showLine: false
            });
        }

        // 4. Current Portfolio dot (User's selection or Sandbox target)
        if (currentPoint) {
            datasets.push({
                label: activeTab === "optimizer" ? "Sandbox Target" : "My Current Allocation",
                data: [currentPoint],
                backgroundColor: "#f59e0b", // Amber/Gold dot
                borderColor: "#ffffff",     // White outline
                borderWidth: 2,
                pointRadius: 8,
                pointHoverRadius: 10,
                showLine: false
            });
        }

        renderChart(null, datasets, "%", "scatter");
    }

    function showChartOverlay(title, desc) {
        if (chartInstance) {
            chartInstance.destroy();
            chartInstance = null;
        }
        chartMsgTitle.textContent = title;
        chartMsgDesc.textContent = desc;
        chartMsgOverlay.classList.remove("hide");
    }

    function hideChartOverlay() {
        chartMsgOverlay.classList.add("hide");
    }

    // --- PORTFOLIO DIVERSIFICATION ANALYTICS ENGINE (HEATMAP, DENDROGRAM & SANKEY FLOW) ---
    function renderPortfolioAnalytics(tickers, allocations, heatmapContainer, dendrogramContainer, sankeyContainer) {
        if (!tickers || tickers.length < 2) {
            if (heatmapContainer) heatmapContainer.innerHTML = "";
            if (dendrogramContainer) dendrogramContainer.innerHTML = "";
            if (sankeyContainer) sankeyContainer.innerHTML = "";
            return;
        }

        const universe = tickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        const n = universe.length;
        if (n < 2) {
            if (heatmapContainer) heatmapContainer.innerHTML = "";
            if (dendrogramContainer) dendrogramContainer.innerHTML = "";
            if (sankeyContainer) sankeyContainer.innerHTML = "";
            return;
        }

        // 1. Calculate monthly returns & expected returns for all assets in the selected set
        const monthlyReturns = [];
        const meanReturns = [];

        const minLen = Math.max(21, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            // Calculate monthly returns using 21-day steps from the end of the price history
            for (let i = prices.length - 1; i >= 21; i -= 21) {
                const r = (prices[i] - prices[i - 21]) / prices[i - 21];
                returns.unshift(r);
                sum += r;
            }
            monthlyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        // 2. Solve the Covariance Matrix diagonals and off-diagonals (based on monthly returns)
        const covMatrix = [];
        const len = monthlyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (monthlyReturns[i][t] - meanI) * (monthlyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        // 3. Extract standard deviations and compute the Pearson correlation matrix (r)
        const stdDevs = [];
        const corrMatrix = [];
        for (let i = 0; i < n; i++) {
            stdDevs[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
        }

        for (let i = 0; i < n; i++) {
            corrMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                if (i === j) {
                    corrMatrix[i][j] = 1.0;
                } else {
                    const den = stdDevs[i] * stdDevs[j];
                    if (den > 1e-12) {
                        corrMatrix[i][j] = Math.min(1.0, Math.max(-1.0, covMatrix[i][j] / den));
                    } else {
                        corrMatrix[i][j] = 0.0;
                    }
                }
            }
        }

        // 4. Generate the HTML code for the Interactive Pearson Correlation Heatmap Table
        let tableHtml = `<table class="heatmap-table">`;
        tableHtml += `<tr class="heatmap-label-row"><th></th>`;
        universe.forEach((etf) => {
            tableHtml += `<th title="${etf.name}">${etf.ticker}</th>`;
        });
        tableHtml += `</tr>`;

        for (let i = 0; i < n; i++) {
            tableHtml += `<tr>`;
            tableHtml += `<th class="heatmap-label-col" title="${universe[i].name}">${universe[i].ticker}</th>`;
            for (let j = 0; j < n; j++) {
                const r = corrMatrix[i][j];
                const rText = r >= 0 ? (r === 1.0 ? "1.00" : `+${r.toFixed(2)}`) : r.toFixed(2);

                // Dynamic style allocation: perfect matches in teal, positive in blue shades, negative in rose/pink shades
                let cellStyle = "";
                let explanation = "";

                if (r >= 0.99) {
                    cellStyle = "background: rgba(0, 242, 254, 0.18); border: 1px solid var(--accent); color: #00f2fe; box-shadow: 0 0 10px rgba(0, 242, 254, 0.2);";
                    explanation = "Perfect positive relationship (identical movements or self-correlation).";
                } else if (r > 0.0) {
                    const bgOpacity = 0.05 + (r * 0.20);
                    const borderOpacity = 0.12 + (r * 0.48);
                    cellStyle = `background: rgba(59, 130, 246, ${bgOpacity}); border: 1px solid rgba(59, 130, 246, ${borderOpacity}); color: #93c5fd;`;

                    if (r >= 0.40) {
                        explanation = `Moderate positive relationship of +${r.toFixed(2)}. Assets generally move in similar directions.`;
                    } else {
                        explanation = `Weak positive relationship of +${r.toFixed(2)}. Provides strong capital diversification benefits.`;
                    }
                } else if (r < 0.0) {
                    const absR = Math.abs(r);
                    const bgOpacity = 0.05 + (absR * 0.20);
                    const borderOpacity = 0.12 + (absR * 0.48);
                    cellStyle = `background: rgba(244, 63, 94, ${bgOpacity}); border: 1px solid rgba(244, 63, 94, ${borderOpacity}); color: #fda4af;`;
                    explanation = `Inverse relationship of ${r.toFixed(2)}. Highly effective hedge to reduce overall portfolio volatility.`;
                } else {
                    cellStyle = "background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); color: var(--text-secondary);";
                    explanation = "Zero correlation. Complete independence between asset price movements.";
                }

                const tooltipText = `Asset A: ${universe[i].ticker} - ${universe[i].name}\nAsset B: ${universe[j].ticker} - ${universe[j].name}\nCorrelation: ${rText} (r = ${r.toFixed(4)})\n\nAnalysis: ${explanation}`;

                tableHtml += `<td>
                    <div class="heatmap-cell" style="${cellStyle}" title="${tooltipText}">
                        ${rText}
                    </div>
                </td>`;
            }
            tableHtml += `</tr>`;
        }
        tableHtml += `</table>`;
        if (heatmapContainer) heatmapContainer.innerHTML = tableHtml;

        // 5. Build Agglomerative Hierarchical Single-Linkage Clustering Tree
        // Initialize leaf clusters (each starts as a singleton cluster)
        let clusters = universe.map((etf, index) => ({
            id: index,
            ticker: etf.ticker,
            left: null,
            right: null,
            height: 0,
            isLeaf: true
        }));

        function getAllTickers(node) {
            if (node.isLeaf) return [node.ticker];
            return [...getAllTickers(node.left), ...getAllTickers(node.right)];
        }

        let clusterIdCounter = n;
        while (clusters.length > 1) {
            let minDistance = Infinity;
            let indexA = -1;
            let indexB = -1;

            // Find closest pair under single-linkage distance (minimum distance between elements)
            for (let i = 0; i < clusters.length; i++) {
                for (let j = i + 1; j < clusters.length; j++) {
                    const tickersA = getAllTickers(clusters[i]);
                    const tickersB = getAllTickers(clusters[j]);

                    let dMin = Infinity;
                    for (const tA of tickersA) {
                        for (const tB of tickersB) {
                            const idxA = universe.findIndex(e => e.ticker === tA);
                            const idxB = universe.findIndex(e => e.ticker === tB);
                            const r = corrMatrix[idxA][idxB];
                            const dist = 1.0 - r; // Distance d = 1 - r
                            if (dist < dMin) dMin = dist;
                        }
                    }

                    if (dMin < minDistance) {
                        minDistance = dMin;
                        indexA = i;
                        indexB = j;
                    }
                }
            }

            // Create a parent node grouping clusterA and clusterB
            const parent = {
                id: clusterIdCounter++,
                ticker: null,
                left: clusters[indexA],
                right: clusters[indexB],
                height: minDistance,
                isLeaf: false
            };

            // Remove merged clusters and push parent
            clusters.splice(indexB, 1);
            clusters.splice(indexA, 1);
            clusters.push(parent);
        }

        const root = clusters[0];

        // 6. Resolve Layout coordinates for the horizontal SVG tree
        const orderedLeaves = [];
        function traverseLeaves(node) {
            if (node.isLeaf) {
                orderedLeaves.push(node);
                return;
            }
            traverseLeaves(node.left);
            traverseLeaves(node.right);
        }
        traverseLeaves(root);

        const W = 290;
        const H = 220;
        const leafCount = orderedLeaves.length;

        orderedLeaves.forEach((leaf, idx) => {
            leaf.x = 50; // Aligned vertical baseline for leaves
            if (leafCount === 1) {
                leaf.y = H / 2;
            } else {
                leaf.y = 20 + idx * ((H - 40) / (leafCount - 1));
            }
        });

        function resolveYCoordinates(node) {
            if (node.isLeaf) return node.y;
            const yLeft = resolveYCoordinates(node.left);
            const yRight = resolveYCoordinates(node.right);
            node.y = (yLeft + yRight) / 2;
            return node.y;
        }
        resolveYCoordinates(root);

        const maxHeight = root.height;
        const divisor = maxHeight > 1e-5 ? maxHeight : 1.0;

        function resolveXCoordinates(node) {
            if (node.isLeaf) {
                node.x = 50;
            } else {
                resolveXCoordinates(node.left);
                resolveXCoordinates(node.right);
                node.x = 50 + (node.height / divisor) * 200; // Root is placed at x = 250
            }
        }
        resolveXCoordinates(root);

        // 7. Output SVG tags representing branches and glowing nodes
        let svgContent = "";

        function drawBranches(node) {
            if (node.isLeaf) return;
            const leftChild = node.left;
            const rightChild = node.right;

            // Orthogonal linkage path drawing: horizontal to parent X, vertical to child Y, horizontal back to child X
            svgContent += `<path class="dendrogram-line" d="M ${leftChild.x} ${leftChild.y} H ${node.x} V ${rightChild.y} H ${rightChild.x}" title="Linkage distance: ${node.height.toFixed(4)} (r = ${(1 - node.height).toFixed(2)})"></path>`;

            drawBranches(leftChild);
            drawBranches(rightChild);
        }
        drawBranches(root);

        function drawInternalNodes(node) {
            if (node.isLeaf) return;
            svgContent += `<circle class="dendrogram-node-circle" cx="${node.x}" cy="${node.y}" r="3" 
                           title="Linkage distance: ${node.height.toFixed(4)} (r = ${(1 - node.height).toFixed(2)})"></circle>`;
            drawInternalNodes(node.left);
            drawInternalNodes(node.right);
        }
        drawInternalNodes(root);

        orderedLeaves.forEach((leaf) => {
            svgContent += `<circle cx="${leaf.x}" cy="${leaf.y}" r="2" fill="var(--accent)" stroke="rgba(255,255,255,0.2)"></circle>`;
            svgContent += `<text class="dendrogram-label" x="42" y="${leaf.y + 3}">${leaf.ticker}</text>`;
        });

        const svgHtml = `<svg class="dendrogram-svg" viewBox="0 0 290 220" xmlns="http://www.w3.org/2000/svg">
            ${svgContent}
        </svg>`;
        if (dendrogramContainer) dendrogramContainer.innerHTML = svgHtml;

        // 8. Render the dynamic SVG Sankey Holdings Flow diagram
        renderSankeyDiagram(universe, allocations, sankeyContainer);
    }

    // --- DYNAMIC SVG SANKEY DIAGRAM FLOW VISUALIZER ENGINE ---
    function renderSankeyDiagram(universe, allocations, sankeyContainer) {
        if (!sankeyContainer) return;

        // 1. Gather all flows
        // For each ETF, get its holdings and calculate its portfolio weighted weight
        const links = [];
        const leftNodes = []; // ETFs
        const rightNodesMap = {}; // unique holdings -> total weight

        universe.forEach(etf => {
            const weight = allocations[etf.ticker] || 0;
            if (weight <= 0) return;

            leftNodes.push({
                ticker: etf.ticker,
                weight: weight
            });

            if (etf.holdings && etf.holdings.length > 0) {
                let holdingSum = 0;
                etf.holdings.forEach(holding => {
                    holdingSum += holding.weight;
                    // Calculated weight of this holding in the overall portfolio
                    const flowVal = weight * (holding.weight / 100);
                    links.push({
                        from: etf.ticker,
                        to: holding.name,
                        value: flowVal
                    });

                    if (!rightNodesMap[holding.name]) {
                        rightNodesMap[holding.name] = 0;
                    }
                    rightNodesMap[holding.name] += flowVal;
                });

                // Perfect Flow Conservation: capture the remaining unlisted holdings weight of this ETF
                const remainingWeight = 100 - holdingSum;
                if (remainingWeight > 0.01) {
                    const flowVal = weight * (remainingWeight / 100);
                    links.push({
                        from: etf.ticker,
                        to: "Other Underlying Assets",
                        value: flowVal
                    });

                    if (!rightNodesMap["Other Underlying Assets"]) {
                        rightNodesMap["Other Underlying Assets"] = 0;
                    }
                    rightNodesMap["Other Underlying Assets"] += flowVal;
                }
            } else {
                // Fallback for ETFs with no explicit holdings data
                const flowVal = weight;
                links.push({
                    from: etf.ticker,
                    to: "Other Underlying Assets",
                    value: flowVal
                });
                if (!rightNodesMap["Other Underlying Assets"]) {
                    rightNodesMap["Other Underlying Assets"] = 0;
                }
                rightNodesMap["Other Underlying Assets"] += flowVal;
            }
        });

        if (links.length === 0) {
            sankeyContainer.innerHTML = "";
            return;
        }

        // 2. Filter & Aggregate Right Nodes
        // Sort unique holdings by total portfolio weight descending
        const sortedUniqueHoldings = Object.entries(rightNodesMap)
            .map(([name, val]) => ({ name, value: val }))
            .sort((a, b) => b.value - a.value);

        // To avoid overlapping, pick the top 10 largest holdings, and group the rest into "Other Underlying Assets"
        const maxRightNodes = 10;
        const rightNodes = [];
        let otherValue = 0;

        sortedUniqueHoldings.forEach((h, idx) => {
            if (idx < maxRightNodes || h.name === "Other Underlying Assets") {
                rightNodes.push(h);
            } else {
                otherValue += h.value;
            }
        });

        if (otherValue > 0) {
            const existingOther = rightNodes.find(r => r.name === "Other Underlying Assets");
            if (existingOther) {
                existingOther.value += otherValue;
            } else {
                rightNodes.push({ name: "Other Underlying Assets", value: otherValue });
            }
        }

        // Re-map links: any link to a holding that is NOT in rightNodes is redirected to "Other Underlying Assets"
        const finalLinks = [];
        const rightNamesSet = new Set(rightNodes.map(r => r.name));

        links.forEach(link => {
            if (rightNamesSet.has(link.to)) {
                finalLinks.push(link);
            } else {
                // Redirect to other
                const existingOtherLink = finalLinks.find(l => l.from === link.from && l.to === "Other Underlying Assets");
                if (existingOtherLink) {
                    existingOtherLink.value += link.value;
                } else {
                    finalLinks.push({
                        from: link.from,
                        to: "Other Underlying Assets",
                        value: link.value
                    });
                }
            }
        });

        // 3. Layout Mathematics
        const W = 1150;

        // Dynamic H based on node count to ensure absolutely no vertical overlap or clipping
        const leftCount = leftNodes.length;
        const rightCount = rightNodes.length;
        const maxNodesCount = Math.max(leftCount, rightCount);
        const H = Math.max(760, maxNodesCount * 65 + 120);

        const nodeWidth = 18;

        // Calculate vertical heights based on portfolio value
        const leftTotalWeight = leftNodes.reduce((a, b) => a + b.weight, 0);
        const rightTotalWeight = rightNodes.reduce((a, b) => a + b.value, 0);

        // Calculate unified scale to ensure perfect flow conservation and ribbon alignment
        const leftSpacing = 28;
        const leftPaddingTop = 50;
        const leftPaddingBottom = 50;
        const leftTotalSpacing = (leftCount - 1) * leftSpacing;
        const leftAvailHeight = H - leftPaddingTop - leftPaddingBottom - leftTotalSpacing;

        const rightSpacing = 22;
        const rightPaddingTop = 50;
        const rightPaddingBottom = 50;
        const rightTotalSpacing = (rightCount - 1) * rightSpacing;
        const rightAvailHeight = H - rightPaddingTop - rightPaddingBottom - rightTotalSpacing;

        const scale = Math.min(leftAvailHeight, rightAvailHeight) / (leftTotalWeight > 0 ? leftTotalWeight : 100);

        // Position Left Nodes
        let currentLeftY = leftPaddingTop;
        leftNodes.forEach(node => {
            node.h = Math.max(14, node.weight * scale);
            node.x = 120; // 120px padding on the left
            node.y = currentLeftY;
            currentLeftY += node.h + leftSpacing;
        });

        // Position Right Nodes
        let currentRightY = rightPaddingTop;
        rightNodes.forEach(node => {
            node.h = Math.max(14, node.value * scale);
            node.x = W - 340 - nodeWidth; // 340px padding on the right for long stock names
            node.y = currentRightY;
            currentRightY += node.h + rightSpacing;
        });

        const leftRequiredHeight = leftNodes.length > 0 ? (currentLeftY - leftSpacing + leftPaddingBottom) : 0;
        const rightRequiredHeight = rightNodes.length > 0 ? (currentRightY - rightSpacing + rightPaddingBottom) : 0;
        const finalH = Math.ceil(Math.max(H, leftRequiredHeight, rightRequiredHeight));

        // Keep track of flowing heights for each node to draw connections perfectly
        const leftOutOffsets = {};
        const rightInOffsets = {};

        leftNodes.forEach(node => { leftOutOffsets[node.ticker] = 0; });
        rightNodes.forEach(node => { rightInOffsets[node.name] = 0; });

        // Map ETF tickers to standard chart colors for branding
        const chartColors = [
            "#00f2fe", // Neon Teal
            "#a855f7", // Purple
            "#10b981", // Emerald
            "#f59e0b", // Gold
            "#ef4444", // Rose
            "#3b82f6"  // Sapphire Blue
        ];

        // 4. Generate dynamic SVG definitions for horizontal gradients
        let defsHtml = `<defs>`;
        finalLinks.forEach(link => {
            const etfIdx = universe.findIndex(e => e.ticker === link.from);
            const flowColor = chartColors[etfIdx % chartColors.length];
            const destColor = (link.to === "Other Underlying Assets") ? "#94a3b8" : "#a855f7";
            const gradId = `grad-${link.from.replace(/[^a-zA-Z0-9]/g, '_')}-${link.to.replace(/[^a-zA-Z0-9]/g, '_')}`;

            defsHtml += `
                <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="${flowColor}"></stop>
                    <stop offset="100%" stop-color="${destColor}"></stop>
                </linearGradient>
            `;
        });
        defsHtml += `</defs>`;

        // Render links (Bezier curved ribbons)
        let linksHtml = "";

        finalLinks.forEach(link => {
            const leftNode = leftNodes.find(n => n.ticker === link.from);
            const rightNode = rightNodes.find(n => n.name === link.to);
            if (!leftNode || !rightNode) return;

            // Calculate absolute thickness (stroke-width)
            const strokeWidth = link.value * scale;
            if (strokeWidth < 0.8) return; // Hide negligible flows

            // Start coordinates
            const x0 = leftNode.x + nodeWidth;
            const y0 = leftNode.y + leftOutOffsets[link.from] + (strokeWidth / 2);
            leftOutOffsets[link.from] += strokeWidth;

            // End coordinates
            const x1 = rightNode.x;
            const y1 = rightNode.y + rightInOffsets[link.to] + (strokeWidth / 2);
            rightInOffsets[link.to] += strokeWidth;

            // Control points for cubic Bezier horizontal S-curve (dynamic based on distance)
            const dx = x1 - x0;
            const cp0x = x0 + dx * 0.4;
            const cp0y = y0;
            const cp1x = x1 - dx * 0.4;
            const cp1y = y1;

            const gradId = `grad-${link.from.replace(/[^a-zA-Z0-9]/g, '_')}-${link.to.replace(/[^a-zA-Z0-9]/g, '_')}`;

            linksHtml += `<path class="sankey-link" d="M ${x0} ${y0} C ${cp0x} ${cp0y}, ${cp1x} ${cp1y}, ${x1} ${y1}" 
                                stroke="url(#${gradId})" stroke-width="${strokeWidth}" opacity="0.18" 
                                data-from="${link.from}" data-to="${link.to}" data-value="${link.value.toFixed(2)}"></path>`;
        });

        // Render Nodes & Labels
        let leftNodesHtml = "";
        leftNodes.forEach(node => {
            const etfIdx = universe.findIndex(e => e.ticker === node.ticker);
            const nodeColor = chartColors[etfIdx % chartColors.length];

            leftNodesHtml += `
                <g class="sankey-node-group" data-ticker="${node.ticker}">
                    <rect class="sankey-node sankey-node-left" x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${node.h}" style="fill: ${nodeColor}; stroke: ${nodeColor}; fill-opacity: 0.15; stroke-width: 1.5;"></rect>
                    <text class="sankey-label sankey-label-left" x="${node.x - 12}" y="${node.y + (node.h / 2) + 4}">${node.ticker}</text>
                    <text class="sankey-value-sub sankey-label-left" x="${node.x - 12}" y="${node.y + (node.h / 2) + 15}">${node.weight}%</text>
                </g>
            `;
        });

        let rightNodesHtml = "";
        rightNodes.forEach(node => {
            const isOther = node.name === "Other Underlying Assets";
            const nodeStrokeColor = isOther ? "rgba(255,255,255,0.2)" : "#a855f7";
            const nodeFillColor = isOther ? "rgba(255,255,255,0.03)" : "rgba(168, 85, 247, 0.12)";

            rightNodesHtml += `
                <g class="sankey-node-group" data-name="${node.name}">
                    <rect class="sankey-node sankey-node-right" x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${node.h}" style="fill: ${nodeFillColor}; stroke: ${nodeStrokeColor}; stroke-width: 1.5;"></rect>
                    <text class="sankey-label sankey-label-right" x="${node.x + nodeWidth + 12}" y="${node.y + (node.h / 2) + 4}">${node.name.length > 32 ? node.name.substring(0, 29) + '...' : node.name}</text>
                    <text class="sankey-value-sub sankey-label-right" x="${node.x + nodeWidth + 12}" y="${node.y + (node.h / 2) + 15}">${node.value.toFixed(2)}% of port</text>
                </g>
            `;
        });

        // Assemble entire SVG element
        sankeyContainer.innerHTML = `
            <svg class="sankey-svg" viewBox="0 0 ${W} ${finalH}" style="height: ${finalH}px; min-width: ${W}px; width: 100%;" xmlns="http://www.w3.org/2000/svg">
                ${defsHtml}
                <!-- Group of background links -->
                <g>${linksHtml}</g>
                <!-- Groups of left and right nodes -->
                <g>${leftNodesHtml}</g>
                <g>${rightNodesHtml}</g>
            </svg>
        `;

        // 5. Initialize/bind dynamic tooltips and connected highlighting logic
        let tooltip = document.getElementById("sankey-tooltip");
        if (!tooltip) {
            tooltip = document.createElement("div");
            tooltip.id = "sankey-tooltip";
            tooltip.className = "sankey-tooltip";
            document.body.appendChild(tooltip);
        }

        const svgElement = sankeyContainer.querySelector(".sankey-svg");
        const allLinks = svgElement.querySelectorAll(".sankey-link");
        const allNodeGroups = svgElement.querySelectorAll(".sankey-node-group");

        function resetHighlight() {
            allLinks.forEach(link => {
                link.classList.remove("active", "dimmed");
            });
            allNodeGroups.forEach(group => {
                const rect = group.querySelector(".sankey-node");
                const label = group.querySelector(".sankey-label");
                if (rect) rect.classList.remove("active", "dimmed");
                if (label) label.classList.remove("active", "dimmed");
            });
        }

        function moveTooltip(e) {
            // Offset positioning slightly to avoid clipping the cursor
            tooltip.style.left = `${e.clientX}px`;
            tooltip.style.top = `${e.clientY}px`;
        }

        // Bind Link Hover Listeners
        allLinks.forEach(link => {
            const from = link.getAttribute("data-from");
            const to = link.getAttribute("data-to");
            const val = link.getAttribute("data-value");

            link.addEventListener("mouseenter", () => {
                allLinks.forEach(l => {
                    if (l === link) {
                        l.classList.add("active");
                    } else {
                        l.classList.add("dimmed");
                    }
                });

                allNodeGroups.forEach(group => {
                    const rect = group.querySelector(".sankey-node");
                    const label = group.querySelector(".sankey-label");
                    const ticker = group.getAttribute("data-ticker");
                    const name = group.getAttribute("data-name");

                    if (ticker === from || name === to) {
                        if (rect) rect.classList.add("active");
                        if (label) label.classList.add("active");
                    } else {
                        if (rect) rect.classList.add("dimmed");
                        if (label) label.classList.add("dimmed");
                    }
                });

                tooltip.innerHTML = `
                    <div class="sankey-tooltip-header">Capital Flow Path</div>
                    <div class="sankey-tooltip-body">
                        <strong>${from}</strong> allocates <span class="sankey-tooltip-metric">${val}%</span> of total portfolio assets to <strong>${to}</strong>.
                    </div>
                `;
                tooltip.classList.add("visible");
            });

            link.addEventListener("mousemove", moveTooltip);

            link.addEventListener("mouseleave", () => {
                resetHighlight();
                tooltip.classList.remove("visible");
            });
        });

        // Bind Node Hover Listeners
        allNodeGroups.forEach(group => {
            const ticker = group.getAttribute("data-ticker");
            const name = group.getAttribute("data-name");

            group.addEventListener("mouseenter", () => {
                const isLeft = !!ticker;
                const nodeKey = isLeft ? ticker : name;
                const rect = group.querySelector(".sankey-node");
                const label = group.querySelector(".sankey-label");

                if (rect) rect.classList.add("active");
                if (label) label.classList.add("active");

                let totalFlowVal = 0;
                const connectedKeys = new Set();

                allLinks.forEach(link => {
                    const from = link.getAttribute("data-from");
                    const to = link.getAttribute("data-to");
                    const val = parseFloat(link.getAttribute("data-value"));

                    if ((isLeft && from === nodeKey) || (!isLeft && to === nodeKey)) {
                        link.classList.add("active");
                        totalFlowVal += val;
                        connectedKeys.add(isLeft ? to : from);
                    } else {
                        link.classList.add("dimmed");
                    }
                });

                allNodeGroups.forEach(g => {
                    if (g === group) return;
                    const gTicker = g.getAttribute("data-ticker");
                    const gName = g.getAttribute("data-name");
                    const gKey = gTicker || gName;
                    const gRect = g.querySelector(".sankey-node");
                    const gLabel = g.querySelector(".sankey-label");

                    if (connectedKeys.has(gKey)) {
                        if (gRect) gRect.classList.add("active");
                        if (gLabel) gLabel.classList.add("active");
                    } else {
                        if (gRect) gRect.classList.add("dimmed");
                        if (gLabel) gLabel.classList.add("dimmed");
                    }
                });

                if (isLeft) {
                    tooltip.innerHTML = `
                        <div class="sankey-tooltip-header">ETF Node Exposure</div>
                        <div class="sankey-tooltip-body">
                            Fund <strong>${nodeKey}</strong> accounts for <span class="sankey-tooltip-metric">${totalFlowVal.toFixed(1)}%</span> of the overall portfolio allocations.
                        </div>
                    `;
                } else {
                    tooltip.innerHTML = `
                        <div class="sankey-tooltip-header">Holding Node Exposure</div>
                        <div class="sankey-tooltip-body">
                            Asset <strong>${nodeKey}</strong> accounts for <span class="sankey-tooltip-metric">${totalFlowVal.toFixed(2)}%</span> of total portfolio assets.
                        </div>
                    `;
                }
                tooltip.classList.add("visible");
            });

            group.addEventListener("mousemove", moveTooltip);

            group.addEventListener("mouseleave", () => {
                resetHighlight();
                tooltip.classList.remove("visible");
            });
        });
    }

    // --- PORTFOLIO ANALYSIS SUITE ---

    function renderPortfolioPanel(pId) {
        const portfolio = portfolios.find(p => p.id === pId);
        if (!portfolio) return;

        // Render Details Text
        pName.textContent = portfolio.name;
        pTagline.textContent = portfolio.tagline;
        pRiskBadge.className = `portfolio-badge risk-${portfolio.risk.toLowerCase().replace("-", "")}`;
        pRiskBadge.textContent = `${portfolio.risk} Risk`;
        pDesc.textContent = portfolio.description;
        pRationale.textContent = portfolio.rationale;

        // Calculate Aggregate Financials
        let totalTer = 0;
        let totalYield = 0;
        let total1yRet = 0;

        portfolioConstituentsBody.innerHTML = "";

        Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            const allocWeightDecimal = weight / 100;
            totalTer += etf.ter * allocWeightDecimal;
            totalYield += etf.yield * allocWeightDecimal;
            
            const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
            total1yRet += r250 * allocWeightDecimal;

            let ret1yText = "-";
            let retClass = "";
            if (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) {
                retClass = etf.r250 >= 0 ? 'pos-change' : 'neg-change';
                ret1yText = `${etf.r250 >= 0 ? '+' : ''}${etf.r250.toFixed(1)}%`;
            }

            // Render asset row in constituents table
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><span class="c-ticker-chip">${etf.ticker}</span></td>
                <td><strong>${etf.name}</strong></td>
                <td>${etf.assetClass}</td>
                <td><span class="c-weight-val">${weight}%</span></td>
                <td class="${retClass}">${ret1yText}</td>
            `;
            portfolioConstituentsBody.appendChild(row);
        });

        // Set aggregate visual texts
        pTer.textContent = `${totalTer.toFixed(2)}%`;
        pYield.textContent = `${totalYield.toFixed(2)}%`;

        const returnSign = total1yRet >= 0 ? "+" : "";
        p1yRet.textContent = `${returnSign}${total1yRet.toFixed(1)}%`;
        p1yRet.className = `p-metric-val ${total1yRet >= 0 ? 'pos-change' : 'neg-change'}`;

        // Render Pearson correlation heatmap, hierarchical cluster dendrogram, and Sankey holdings flow
        renderPortfolioAnalytics(Object.keys(portfolio.allocations), portfolio.allocations, portfolioHeatmapContainer, portfolioDendrogramContainer, document.getElementById("portfolio-sankey-container"));
    }

    function backtestPortfolio(pId) {
        isolatedDatasetIndex = null;
        timeframeContainer.classList.remove("hide");
        chartMode = "backtest";
        updateChartControls();
        const portfolio = portfolios.find(p => p.id === pId);
        if (!portfolio) return;

        const length = timeframeDays;
        const dateLabels = generateTradingDates(length);
        const startingCapital = 10000;
        const doRebalance = rebalanceCheckbox && rebalanceCheckbox.checked;

        chartMainTitle.textContent = `Backtesting: ${portfolio.name}`;

        // Calculate weighted daily price curves
        const portfolioCurve = [];
        const benchmarkCurve = [];

        const stx40Benchmark = etfs.find(e => e.ticker === "STX40");
        const benchmarkPrices = stx40Benchmark && stx40Benchmark.history ? stx40Benchmark.history.slice(-length) : [];
        const benchmarkBase = benchmarkPrices.length > 0 ? benchmarkPrices[0] : 1.0;
        const benchmarkL = benchmarkPrices.length;

        const paddedBenchmarkPrices = [];
        for (let i = 0; i < length - benchmarkPrices.length; i++) {
            paddedBenchmarkPrices.push(null);
        }
        benchmarkPrices.forEach(price => {
            paddedBenchmarkPrices.push(price);
        });

        let lastRebalanceDay = 0;
        let currentAssetValues = {};

        // Initialize values on day 0
        Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
            currentAssetValues[ticker] = startingCapital * (weight / 100);
        });

        // Loop daily intervals
        for (let d = 0; d < length; d++) {
            let dayValue = 0;

            if (doRebalance) {
                // Backtest Portfolio with Monthly Rebalancing (every 21 trading days)
                Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const L = assetPrices.length;

                    const priceToday = L === 0 ? 1.0 : (d < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[d - (length - L)]);
                    const priceAtRebalance = L === 0 ? 1.0 : (lastRebalanceDay < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[lastRebalanceDay - (length - L)]);

                    const growth = priceAtRebalance !== 0 ? (priceToday / priceAtRebalance) : 1.0;
                    dayValue += currentAssetValues[ticker] * growth;
                });

                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));

                // Trigger rebalancing at the end of the day if it's a rebalance interval (and not the very last day)
                const isRebalanceDay = (d > 0 && d % 21 === 0 && d < length - 1);
                if (isRebalanceDay) {
                    Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                        currentAssetValues[ticker] = dayValue * (weight / 100);
                    });
                    lastRebalanceDay = d;
                }
            } else {
                // Standard buy-and-hold (original code)
                Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const assetBase = assetPrices.length > 0 ? assetPrices[0] : 1.0;
                    const L = assetPrices.length;
                    const assetVal = L === 0 ? 1.0 : (d < (length - L) ? assetBase : assetPrices[d - (length - L)]);

                    const allocationCapital = startingCapital * (weight / 100);
                    const assetGrowth = assetBase !== 0 ? (assetVal / assetBase) : 1.0;
                    dayValue += allocationCapital * assetGrowth;
                });
                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));
            }

            // Backtest Benchmark (STX40 Index)
            const benchmarkVal = benchmarkBase !== 0 ? (startingCapital * ((benchmarkL === 0 || d < (length - benchmarkL)) ? benchmarkBase : benchmarkPrices[d - (length - benchmarkL)]) / benchmarkBase) : startingCapital;
            benchmarkCurve.push(parseFloat(benchmarkVal.toFixed(2)));
        }

        const datasets = [
            {
                label: `${portfolio.name} (Active)`,
                datasetType: 'portfolio',
                data: portfolioCurve,
                borderColor: "#a855f7", // Premium Purple
                backgroundColor: "rgba(168, 85, 247, 0.04)",
                borderWidth: 3,
                pointRadius: 0,
                pointHoverRadius: 6,
                tension: 0.15,
                fill: true
            },
            {
                label: "JSE Benchmark Index (STX40)",
                datasetType: 'benchmark',
                data: benchmarkCurve,
                rawPrices: paddedBenchmarkPrices,
                borderColor: "rgba(255,255,255,0.22)",
                backgroundColor: "transparent",
                borderWidth: 1.5,
                borderDash: [6, 4],
                pointRadius: 0,
                tension: 0.15,
                fill: false
            }
        ];

        // Calculate cumulative returns over the backtest timeframe
        const finalPortfolioValue = portfolioCurve[portfolioCurve.length - 1];
        const finalBenchmarkValue = benchmarkCurve[benchmarkCurve.length - 1];

        const portfolioReturnPct = ((finalPortfolioValue - startingCapital) / startingCapital) * 100;
        const benchmarkReturnPct = ((finalBenchmarkValue - startingCapital) / startingCapital) * 100;

        const portSign = portfolioReturnPct >= 0 ? "+" : "";
        const benchSign = benchmarkReturnPct >= 0 ? "+" : "";

        const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
        const strategyLabel = doRebalance ? "Rebalanced Monthly" : "Buy-and-Hold";
        chartSubTitle.textContent = `Growth of R10,000 invested over the last ${timeframeLabel} (${strategyLabel}) - [ Portfolio: ${portSign}${portfolioReturnPct.toFixed(1)}% | Benchmark: ${benchSign}${benchmarkReturnPct.toFixed(1)}% ]`;

        renderChart(dateLabels, datasets, "ZAR");
    }

    // --- CUSTOM PORTFOLIO BUILDER ENGINE ---

    function populateBuilderSelectOptions() {
        const issuerFilter = document.getElementById("builder-issuer-filter").value;
        builderAddSelect.innerHTML = "<option value='' disabled selected>Select an ETF to add...</option>";

        // Loop all ETFs and sort them alphabetically
        const sorted = [...etfs].sort((a, b) => a.ticker.localeCompare(b.ticker));

        sorted.forEach(etf => {
            // Only add if not already in custom portfolio and matches issuer filter
            if (!customAllocations.hasOwnProperty(etf.ticker)) {
                if (issuerFilter === "all" || etf.issuer === issuerFilter) {
                    const option = document.createElement("option");
                    option.value = etf.ticker;
                    option.textContent = `${etf.ticker} - ${etf.name} (${etf.issuer} | ${etf.risk} Risk | ${etf.assetClass})`;
                    builderAddSelect.appendChild(option);
                }
            }
        });
    }

    async function addEtfToCustomPortfolio() {
        const ticker = builderAddSelect.value;
        if (!ticker) return;

        await ensureEtfHistoryLoaded(ticker);

        // Add with default 0% allocation
        customAllocations[ticker] = 0;
        saveCustomAllocations();

        // Re-populate select dropdown to filter out added asset
        populateBuilderSelectOptions();

        // Render sliders
        renderCustomSliders();

        // Recalculate weights
        recalculateCustomPortfolio();
    }

    function removeEtfFromCustomPortfolio(ticker) {
        delete customAllocations[ticker];
        saveCustomAllocations();

        populateBuilderSelectOptions();
        renderCustomSliders();
        recalculateCustomPortfolio();
    }

    function renderCustomSliders() {
        slidersContainer.innerHTML = "";

        const tickers = Object.keys(customAllocations);

        if (tickers.length === 0) {
            slidersContainer.innerHTML = `
                <div class="empty-sliders-msg">
                    <i data-lucide="sliders" class="empty-icon"></i>
                    <p>No assets in your portfolio yet. Add an ETF from the dropdown above to start structuring your allocations!</p>
                </div>
            `;
            lucide.createIcons();
            customWeightChartBars.innerHTML = "";
            return;
        }

        tickers.forEach(ticker => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            const sliderRow = document.createElement("div");
            sliderRow.className = "slider-row";
            sliderRow.dataset.ticker = ticker;

            sliderRow.innerHTML = `
                <div class="slider-row-head">
                    <div>
                        <span class="slider-meta-ticker">${etf.ticker}</span>
                        <span class="slider-meta-name">${etf.name}</span>
                    </div>
                    <span class="slider-val-tag" id="val-tag-${ticker}">${customAllocations[ticker]}%</span>
                </div>
                <div class="slider-row-controls">
                    <button class="adjust-weight-btn minus-btn" data-ticker="${ticker}" title="Decrease by 1%">
                        <i data-lucide="minus" style="width:12px; height:12px;"></i>
                    </button>
                    <input type="range" min="0" max="100" value="${customAllocations[ticker]}" class="builder-slider" data-ticker="${ticker}">
                    <button class="adjust-weight-btn plus-btn" data-ticker="${ticker}" title="Increase by 1%">
                        <i data-lucide="plus" style="width:12px; height:12px;"></i>
                    </button>
                    <button class="slider-remove-btn" data-ticker="${ticker}">
                        <i data-lucide="trash-2" style="width:14px; height:14px;"></i>
                    </button>
                </div>
            `;

            // Attach slider input slide listener
            const slider = sliderRow.querySelector(".builder-slider");
            slider.addEventListener("input", (e) => {
                const newVal = parseInt(e.target.value);
                customAllocations[ticker] = newVal;
                saveCustomAllocations();
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            // Attach decrement/increment button listeners
            sliderRow.querySelector(".minus-btn").addEventListener("click", () => {
                let newVal = parseInt(slider.value) - 1;
                if (newVal < 0) newVal = 0;
                slider.value = newVal;
                customAllocations[ticker] = newVal;
                saveCustomAllocations();
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            sliderRow.querySelector(".plus-btn").addEventListener("click", () => {
                let newVal = parseInt(slider.value) + 1;
                if (newVal > 100) newVal = 100;
                slider.value = newVal;
                customAllocations[ticker] = newVal;
                saveCustomAllocations();
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            // Attach remove button listener
            sliderRow.querySelector(".slider-remove-btn").addEventListener("click", () => {
                removeEtfFromCustomPortfolio(ticker);
            });

            slidersContainer.appendChild(sliderRow);
        });
        lucide.createIcons();
    }

    function recalculateCustomPortfolio() {
        // Clear custom builder AI analyst view!
        const builderWrapper = document.getElementById("builder-ai-analyst-wrapper");
        if (builderWrapper) {
            const placeholder = builderWrapper.querySelector(".ai-result-placeholder");
            const content = builderWrapper.querySelector(".ai-result-content");
            const loading = builderWrapper.querySelector(".ai-result-loading");
            const downloadBtn = builderWrapper.querySelector(".ai-download-btn");

            if (placeholder) placeholder.classList.remove("hide");
            if (content) {
                content.classList.add("hide");
                content.innerHTML = "";
            }
            if (loading) loading.classList.add("hide");
            if (downloadBtn) downloadBtn.classList.add("hide");
        }

        const tickers = Object.keys(customAllocations);
        let totalAllocated = 0;
        let weightedTer = 0;
        let weightedYield = 0;
        let weighted1yRet = 0;

        let highRiskCount = 0;
        let medRiskCount = 0;

        // Render weight bar visualisers
        customWeightChartBars.innerHTML = "";

        tickers.forEach(ticker => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            const weight = customAllocations[ticker];
            totalAllocated += weight;

            const decimalWeight = weight / 100;
            weightedTer += etf.ter * decimalWeight;
            weightedYield += etf.yield * decimalWeight;
            const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
            weighted1yRet += r250 * decimalWeight;

            if (etf.risk === "High") highRiskCount += weight;
            if (etf.risk === "Medium") medRiskCount += weight;

            // Generate a mini vertical bar for weight comparison
            if (weight > 0) {
                const barCol = document.createElement("div");
                barCol.className = "weight-bar-col";
                // Scale weight (0-100) to height in pixels (0-160px) to fit beautifully inside the 200px container
                const barHeight = Math.round(weight * 1.6);
                barCol.innerHTML = `
                    <div class="weight-bar-visual" style="height: ${barHeight}px;"></div>
                    <span class="weight-bar-ticker">${ticker}</span>
                `;
                customWeightChartBars.appendChild(barCol);
            }
        });

        // Set visual elements
        customAllocatedVal.textContent = `${totalAllocated}%`;
        customTer.textContent = `${weightedTer.toFixed(2)}%`;
        customYield.textContent = `${weightedYield.toFixed(2)}%`;

        // Estimate custom risk levels
        let customRisk = "Low";
        if (totalAllocated > 0) {
            const highPct = (highRiskCount / totalAllocated) * 100;
            const medPct = (medRiskCount / totalAllocated) * 100;

            if (highPct >= 40) customRisk = "High";
            else if (highPct + medPct >= 50) customRisk = "Medium";
        }
        customRiskLevel.textContent = tickers.length > 0 ? `${customRisk} Risk` : "--";

        if (tickers.length > 0) {
            const sign = weighted1yRet >= 0 ? "+" : "";
            custom1yRet.textContent = `${sign}${weighted1yRet.toFixed(1)}%`;
            custom1yRet.className = `p-metric-val ${weighted1yRet >= 0 ? 'pos-change' : 'neg-change'}`;
        } else {
            custom1yRet.textContent = "--%";
            custom1yRet.className = "p-metric-val";
        }

        // Check if fully balanced (exactly 100%)
        if (totalAllocated === 100) {
            allocationTrackerBubble.className = "allocation-tracker-bubble balanced";
            backtestCustomBtn.classList.remove("disabled");
            backtestCustomBtn.disabled = false;
            builderWeightWarning.className = "alert-subtext highlighted";
            builderWeightWarning.innerHTML = `<i data-lucide="check-circle" style="color: var(--success)"></i> Portfolio balanced! Press backtest below.`;
        } else {
            allocationTrackerBubble.className = "allocation-tracker-bubble";
            backtestCustomBtn.classList.add("disabled");
            backtestCustomBtn.disabled = true;
            builderWeightWarning.className = "alert-subtext";

            const diff = 100 - totalAllocated;
            if (diff > 0) {
                builderWeightWarning.innerHTML = `<i data-lucide="alert-triangle"></i> Allocate ${diff}% more to run backtest`;
            } else {
                builderWeightWarning.innerHTML = `<i data-lucide="alert-triangle"></i> Total allocation is ${Math.abs(diff)}% over the limit!`;
            }
        }

        // Enable/disable the Optimize Weights button based on asset count (at least 2 required)
        if (tickers.length >= 2) {
            optimizeCustomWeightsBtn.classList.remove("disabled");
            optimizeCustomWeightsBtn.disabled = false;
        } else {
            optimizeCustomWeightsBtn.classList.add("disabled");
            optimizeCustomWeightsBtn.disabled = true;
        }

        // Calculate Expected Returns & Covariance Matrix dynamically to locate the current portfolio dot in real-time
        const numAssets = tickers.length;
        if (numAssets >= 2) {
            const universe = tickers.map(ticker => etfs.find(e => e.ticker === ticker)).filter(d => d !== undefined);

            const dailyReturns = [];
            const meanReturns = [];

            const minLen = Math.max(2, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
            universe.forEach((etf) => {
                const prices = etf.history.slice(-minLen);
                const returns = [];
                let sum = 0;
                for (let i = 1; i < prices.length; i++) {
                    const r = (prices[i] - prices[i - 1]) / prices[i - 1];
                    returns.push(r);
                    sum += r;
                }
                dailyReturns.push(returns);
                meanReturns.push(sum / returns.length);
            });

            const covMatrix = [];
            const len = dailyReturns[0].length;
            for (let i = 0; i < universe.length; i++) {
                covMatrix[i] = [];
                for (let j = 0; j < universe.length; j++) {
                    let covSum = 0;
                    const meanI = meanReturns[i];
                    const meanJ = meanReturns[j];
                    for (let t = 0; t < len; t++) {
                        covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
                    }
                    covMatrix[i][j] = covSum / (len - 1);
                }
            }

            // Calculate current allocation weights (normalized to 1)
            let currentWeights = universe.map(etf => (customAllocations[etf.ticker] || 0) / 100);
            let currentWeightSum = currentWeights.reduce((a, b) => a + b, 0);
            if (currentWeightSum > 0) {
                currentWeights = currentWeights.map(w => w / currentWeightSum);
            } else {
                currentWeights = Array(universe.length).fill(1 / universe.length);
            }

            let currentPortDailyReturn = 0;
            for (let i = 0; i < universe.length; i++) {
                currentPortDailyReturn += currentWeights[i] * meanReturns[i];
            }
            const currentPortReturnAnnual = currentPortDailyReturn * 250;

            let currentPortVariance = 0;
            for (let i = 0; i < universe.length; i++) {
                for (let j = 0; j < universe.length; j++) {
                    currentPortVariance += currentWeights[i] * currentWeights[j] * covMatrix[i][j];
                }
            }
            const currentPortVolDaily = Math.sqrt(Math.max(0, currentPortVariance));
            const currentPortVolAnnual = currentPortVolDaily * Math.sqrt(250);

            customCurrentPoint = {
                x: parseFloat((currentPortVolAnnual * 100).toFixed(2)),
                y: parseFloat((currentPortReturnAnnual * 100).toFixed(2)),
                label: "My Current Allocation"
            };

            // If we are currently showing the frontier, redraw it automatically so it updates in real time!
            if (chartMode === "frontier" && activePortfolioId === "custom") {
                drawEfficientFrontier(customFrontierPoints, customOptimalPoint, customCurrentPoint);
            }

            builderAnalyticsSection.classList.remove("hide");
            renderPortfolioAnalytics(tickers, customAllocations, builderHeatmapContainer, builderDendrogramContainer, document.getElementById("builder-sankey-container"));
        } else {
            customCurrentPoint = null;
            builderAnalyticsSection.classList.add("hide");
            renderPortfolioAnalytics([], {}, builderHeatmapContainer, builderDendrogramContainer, document.getElementById("builder-sankey-container"));
        }

        lucide.createIcons();
    }

    // Solve and restructuring the weightings of the custom portfolio constructed via Markowitz MPT
    function optimizeCustomWeights() {
        const tickers = Object.keys(customAllocations);
        const n = tickers.length;
        if (n < 2) return;

        // Show the beautiful quantitative loading progress bar overlay
        optimizerLoadingOverlay.classList.remove("hide");
        optimizerProgressFill.style.width = "0%";

        let progress = 0;
        const intervalTime = 40; // 40ms intervals
        const totalDuration = 800; // 800ms total solver simulation
        const steps = totalDuration / intervalTime;
        const increment = 100 / steps;

        const progressInterval = setInterval(() => {
            progress += increment;
            if (progress >= 100) {
                progress = 100;
                clearInterval(progressInterval);

                // Run the actual MPT mathematical calculation
                runMptOptimizationCalculation();

                // Hide overlay smoothly after calculations complete
                setTimeout(() => {
                    optimizerLoadingOverlay.classList.add("hide");
                }, 200);
            }
            optimizerProgressFill.style.width = `${progress}%`;
        }, intervalTime);
    }

    // Helper calculation method that silently solves MPT and updates visuals without alert pop-ups
    function runMptOptimizationCalculation() {
        const tickers = Object.keys(customAllocations);
        // 1. Get ETF objects matching custom tickers
        const universe = tickers.map(ticker => etfs.find(e => e.ticker === ticker)).filter(d => d !== undefined);
        const n = universe.length;
        if (n < 2) return;

        // 2. Calculate daily returns and expected returns
        const dailyReturns = [];
        const meanReturns = [];

        const minLen = Math.max(2, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            for (let i = 1; i < prices.length; i++) {
                const r = (prices[i] - prices[i - 1]) / prices[i - 1];
                returns.push(r);
                sum += r;
            }
            dailyReturns.push(returns);
            meanReturns.push(sum / returns.length);
        });

        // 3. Calculate Covariance Matrix
        const covMatrix = [];
        const len = dailyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (dailyReturns[i][t] - meanI) * (dailyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = covSum / (len - 1);
            }
        }

        // 4. Monte Carlo Sharpe Ratio Search (Dirichlet simulations)
        const riskFreeRateAnnual = 0.07; // 7% risk free benchmark
        let bestSharpe = -Infinity;
        let bestWeights = Array(n).fill(1 / n); // Fallback to balanced uniform weights
        let bestReturnAnnual = 0;
        let bestVolAnnual = 0;

        customFrontierPoints = []; // Reset global frontier simulation points

        // Deterministic sin seed-based generator
        let hash = 999;
        function deterministicRng() {
            let x = Math.sin(hash++) * 10000;
            return x - Math.floor(x);
        }

        // Run 3000 simulations over the custom assets weights space
        for (let sim = 0; sim < 3000; sim++) {
            let rawWeights = [];
            let sumWeights = 0;
            for (let i = 0; i < n; i++) {
                const w = deterministicRng();
                rawWeights.push(w);
                sumWeights += w;
            }
            const weights = rawWeights.map(w => w / sumWeights);

            let portDailyReturn = 0;
            for (let i = 0; i < n; i++) {
                portDailyReturn += weights[i] * meanReturns[i];
            }
            const portReturnAnnual = portDailyReturn * 250;

            let portVariance = 0;
            for (let i = 0; i < n; i++) {
                for (let j = 0; j < n; j++) {
                    portVariance += weights[i] * weights[j] * covMatrix[i][j];
                }
            }
            const portVolDaily = Math.sqrt(Math.max(0, portVariance));
            const portVolAnnual = portVolDaily * Math.sqrt(250);

            const sharpe = portVolAnnual > 0.0001 ? (portReturnAnnual - riskFreeRateAnnual) / portVolAnnual : -99;

            // Save a representative subset of simulated coordinates for the scatter cloud
            if (sim % 4 === 0 && portVolAnnual > 0) {
                customFrontierPoints.push({
                    x: parseFloat((portVolAnnual * 100).toFixed(2)),
                    y: parseFloat((portReturnAnnual * 100).toFixed(2))
                });
            }

            if (sharpe > bestSharpe) {
                bestSharpe = sharpe;
                bestWeights = weights;
                bestReturnAnnual = portReturnAnnual;
                bestVolAnnual = portVolAnnual;
            }
        }

        // Save optimal point coordinates
        customOptimalPoint = {
            x: parseFloat((bestVolAnnual * 100).toFixed(2)),
            y: parseFloat((bestReturnAnnual * 100).toFixed(2)),
            label: "Max Sharpe Ratio Optimal"
        };

        // 5. Restructure weights and round to sum up to exactly 100%
        let allocatedSum = 0;
        universe.forEach((etf, idx) => {
            const weightPct = Math.round(bestWeights[idx] * 100);
            customAllocations[etf.ticker] = weightPct;
            allocatedSum += weightPct;
        });

        // Resolve rounding offsets
        if (allocatedSum !== 100) {
            const diff = 100 - allocatedSum;
            const firstTicker = universe[0].ticker;
            customAllocations[firstTicker] += diff;
        }

        saveCustomAllocations();

        // 6. Refresh custom sliders list & bar charts
        renderCustomSliders();
        recalculateCustomPortfolio();

        // Auto trigger custom backtest
        backtestCustomPortfolio();
    }

    function backtestCustomPortfolio() {
        isolatedDatasetIndex = null;
        timeframeContainer.classList.remove("hide");
        chartMode = "backtest";
        updateChartControls();
        const length = timeframeDays;
        const dateLabels = generateTradingDates(length);
        const startingCapital = 10000;
        const doRebalance = rebalanceCheckbox && rebalanceCheckbox.checked;

        chartMainTitle.textContent = `Backtesting: Custom Portfolio`;
        // Subtitle is dynamically generated below based on actual returns

        // Calculate weighted daily price curves
        const portfolioCurve = [];
        const benchmarkCurve = [];

        const stx40Benchmark = etfs.find(e => e.ticker === "STX40");
        const benchmarkPrices = stx40Benchmark && stx40Benchmark.history ? stx40Benchmark.history.slice(-length) : [];
        const benchmarkBase = benchmarkPrices.length > 0 ? benchmarkPrices[0] : 1.0;
        const benchmarkL = benchmarkPrices.length;

        const paddedBenchmarkPrices = [];
        for (let i = 0; i < length - benchmarkPrices.length; i++) {
            paddedBenchmarkPrices.push(null);
        }
        benchmarkPrices.forEach(price => {
            paddedBenchmarkPrices.push(price);
        });

        let lastRebalanceDay = 0;
        let currentAssetValues = {};

        // Initialize values on day 0
        Object.entries(customAllocations).forEach(([ticker, weight]) => {
            currentAssetValues[ticker] = startingCapital * (weight / 100);
        });

        // Loop daily intervals
        for (let d = 0; d < length; d++) {
            let dayValue = 0;

            if (doRebalance) {
                // Backtest Portfolio with Monthly Rebalancing (every 21 trading days)
                Object.entries(customAllocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const L = assetPrices.length;

                    const priceToday = L === 0 ? 1.0 : (d < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[d - (length - L)]);
                    const priceAtRebalance = L === 0 ? 1.0 : (lastRebalanceDay < (length - L) ? (assetPrices[0] || 1.0) : assetPrices[lastRebalanceDay - (length - L)]);

                    const growth = priceAtRebalance !== 0 ? (priceToday / priceAtRebalance) : 1.0;
                    dayValue += currentAssetValues[ticker] * growth;
                });

                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));

                // Trigger rebalancing at the end of the day if it's a rebalance interval (and not the very last day)
                const isRebalanceDay = (d > 0 && d % 21 === 0 && d < length - 1);
                if (isRebalanceDay) {
                    Object.entries(customAllocations).forEach(([ticker, weight]) => {
                        currentAssetValues[ticker] = dayValue * (weight / 100);
                    });
                    lastRebalanceDay = d;
                }
            } else {
                // Standard buy-and-hold (original code)
                Object.entries(customAllocations).forEach(([ticker, weight]) => {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (!etf) return;

                    const assetPrices = etf.history ? etf.history.slice(-length) : [];
                    const assetBase = assetPrices.length > 0 ? assetPrices[0] : 1.0;
                    const L = assetPrices.length;
                    const assetVal = L === 0 ? 1.0 : (d < (length - L) ? assetBase : assetPrices[d - (length - L)]);

                    const allocationCapital = startingCapital * (weight / 100);
                    const assetGrowth = assetBase !== 0 ? (assetVal / assetBase) : 1.0;
                    dayValue += allocationCapital * assetGrowth;
                });
                portfolioCurve.push(parseFloat(dayValue.toFixed(2)));
            }

            // Backtest Benchmark (STX40 Index)
            const benchmarkVal = benchmarkBase !== 0 ? (startingCapital * ((benchmarkL === 0 || d < (length - benchmarkL)) ? benchmarkBase : benchmarkPrices[d - (length - benchmarkL)]) / benchmarkBase) : startingCapital;
            benchmarkCurve.push(parseFloat(benchmarkVal.toFixed(2)));
        }

        const datasets = [
            {
                label: "My Custom Portfolio",
                datasetType: 'custom_portfolio',
                data: portfolioCurve,
                borderColor: "#a855f7", // Premium Purple
                backgroundColor: "rgba(168, 85, 247, 0.04)",
                borderWidth: 3,
                pointRadius: 0,
                pointHoverRadius: 6,
                tension: 0.15,
                fill: true
            },
            {
                label: "JSE Benchmark Index (STX40)",
                datasetType: 'benchmark',
                data: benchmarkCurve,
                rawPrices: paddedBenchmarkPrices,
                borderColor: "rgba(255,255,255,0.22)",
                backgroundColor: "transparent",
                borderWidth: 1.5,
                borderDash: [6, 4],
                pointRadius: 0,
                tension: 0.15,
                fill: false
            }
        ];

        const finalPortfolioValue = portfolioCurve[portfolioCurve.length - 1] || startingCapital;
        const finalBenchmarkValue = benchmarkCurve[benchmarkCurve.length - 1] || startingCapital;

        const portfolioReturnPct = ((finalPortfolioValue - startingCapital) / startingCapital) * 100;
        const benchmarkReturnPct = ((finalBenchmarkValue - startingCapital) / startingCapital) * 100;

        const portSign = portfolioReturnPct >= 0 ? "+" : "";
        const benchSign = benchmarkReturnPct >= 0 ? "+" : "";

        const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
        const strategyLabel = doRebalance ? "Rebalanced Monthly" : "Buy-and-Hold";
        chartSubTitle.textContent = `Growth of R10,000 invested over the last ${timeframeLabel} (${strategyLabel}) - [ Custom Portfolio: ${portSign}${portfolioReturnPct.toFixed(1)}% | Benchmark: ${benchSign}${benchmarkReturnPct.toFixed(1)}% ]`;

        renderChart(dateLabels, datasets, "ZAR");
    }

    // --- HISTORICAL DATA CSV EXPORT UTILITIES ---

    function generateISOTradingDates(count) {
        const dates = [];
        let current = new Date(chartAnchorDate);
        while (dates.length < count) {
            const day = current.getDay();
            if (day !== 0 && day !== 6) { // Skip Sat and Sun
                const yyyy = current.getFullYear();
                const mm = String(current.getMonth() + 1).padStart(2, '0');
                const dd = String(current.getDate()).padStart(2, '0');
                dates.push(`${yyyy}-${mm}-${dd}`);
            }
            current.setDate(current.getDate() - 1);
        }
        return dates.reverse();
    }

    function getFilteredSortedEtfs() {
        const query = searchInput ? searchInput.value.toLowerCase() : "";
        const riskVal = riskSelect.value;
        const issuerVal = issuerSelect.value;
        const sortVal = sortSelect.value;

        const filtered = etfs.filter(etf => {
            const matchesQuery = etf.ticker.toLowerCase().includes(query) ||
                etf.name.toLowerCase().includes(query) ||
                etf.issuer.toLowerCase().includes(query);
            const matchesClass = activeClassFilter === "all" || etf.assetClass === activeClassFilter;
            const matchesRisk = riskVal === "all" || etf.risk === riskVal;
            const matchesIssuer = issuerVal === "all" || etf.issuer === issuerVal;

            return matchesQuery && matchesClass && matchesRisk && matchesIssuer;
        });

        filtered.sort((a, b) => {
            if (sortVal === "ticker-asc") return a.ticker.localeCompare(b.ticker);
            if (sortVal === "yield-desc") return b.yield - a.yield;
            if (sortVal === "ter-asc") return a.ter - b.ter;
            if (sortVal === "r30-desc") return (b.r30 ?? -Infinity) - (a.r30 ?? -Infinity);
            if (sortVal === "r90-desc") return (b.r90 ?? -Infinity) - (a.r90 ?? -Infinity);
            if (sortVal === "r180-desc") return (b.r180 ?? -Infinity) - (a.r180 ?? -Infinity);
            if (sortVal === "rYtd-desc") return (b.rYtd ?? -Infinity) - (a.rYtd ?? -Infinity);
            if (sortVal === "r250-desc") return (b.r250 ?? -Infinity) - (a.r250 ?? -Infinity);
            return 0;
        });

        return filtered;
    }

    async function downloadHistoricalData(granularity) {
        const filteredList = getFilteredSortedEtfs();
        
        if (filteredList.length === 0) {
            alert(`No ETFs match the active asset class: ${activeClassFilter === 'all' ? 'All' : activeClassFilter}.`);
            return;
        }

        const btnId = granularity === "daily" ? "download-daily-btn" : "download-monthly-btn";
        const btn = document.getElementById(btnId);
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="spinner" style="display:inline-block; width:12px; height:12px; border:2px solid currentColor; border-top-color:transparent; border-radius:50%; animation:spin 1s linear infinite; margin-right:6px;"></i> Loading...`;
        }

        try {
            await Promise.all(filteredList.map(etf => ensureEtfHistoryLoaded(etf.ticker)));

            const targetEtfs = filteredList.filter(etf => etf.history && etf.history.length >= 250);

            if (targetEtfs.length === 0) {
                alert(`No ETFs with sufficient history (>= 250 days) match the active asset class: ${activeClassFilter === 'all' ? 'All' : activeClassFilter}.`);
                return;
            }

            const length = 252; // 12 months of trading days (inline with Filtered ETF Monthly Performance Matrix)
            const dateLabels = generateISOTradingDates(length);

            let csvContent = "Date," + targetEtfs.map(e => e.ticker).join(",") + "\n";

            if (granularity === "daily") {
                for (let d = 0; d < length; d++) {
                    const rowDate = dateLabels[d];
                    const rowPrices = targetEtfs.map(etf => {
                        const histIdx = Math.max(0, etf.history.length - length + d);
                        const price = etf.history[histIdx];
                        return price !== undefined && !isNaN(price) ? price.toFixed(2) : "0.00";
                    });
                    csvContent += rowDate + "," + rowPrices.join(",") + "\n";
                }
            } else if (granularity === "monthly") {
                // Align monthly export prices exactly with the monthly intervals used in the performance matrix
                // The performance matrix uses 12 hardcoded periods corresponding to indices:
                // Jun 2025 (d = 21), Jul 2025 (d = 42), ..., May 2026 (d = 251)
                // We also include index 0 (start of Jun 2025 / end of May 2025) as the baseline start price,
                // so that returns can be calculated relative to it.
                const monthsDataIndices = [0, 21, 42, 63, 84, 105, 126, 147, 168, 189, 210, 231, 251];
                monthsDataIndices.forEach(idx => {
                    const rowDate = dateLabels[idx];
                    const rowPrices = targetEtfs.map(etf => {
                        const histIdx = Math.max(0, etf.history.length - length + idx);
                        const price = etf.history[histIdx];
                        return price !== undefined && !isNaN(price) ? price.toFixed(2) : "0.00";
                    });
                    csvContent += rowDate + "," + rowPrices.join(",") + "\n";
                });
            }

            const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", `jse_etf_historical_${granularity}_12m.csv`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (err) {
            console.error("Historical export failed:", err);
            alert("An error occurred while exporting historical data.");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            }
        }
    }

    async function downloadPerformanceMatrix() {
        const filteredList = getFilteredSortedEtfs();
        
        if (filteredList.length === 0) {
            alert("No ETFs match the current filters.");
            return;
        }

        const btn = document.getElementById("download-matrix-btn");
        const originalHtml = btn ? btn.innerHTML : "";
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="spinner" style="display:inline-block; width:12px; height:12px; border:2px solid currentColor; border-top-color:transparent; border-radius:50%; animation:spin 1s linear infinite; margin-right:6px;"></i> Loading...`;
        }

        try {
            await Promise.all(filteredList.map(etf => ensureEtfHistoryLoaded(etf.ticker)));

            const targetEtfs = filteredList.filter(etf => etf.history && etf.history.length >= 250);

            if (targetEtfs.length === 0) {
                alert("No ETFs with sufficient history (>= 250 days) match the current filters.");
                return;
            }

            const headerLabels = ["Jun 2025", "Jul 2025", "Aug 2025", "Sep 2025", "Oct 2025", "Nov 2025", "Dec 2025", "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026"];
            
            let csvContent = "Ticker,Fund Name,Asset Class,Issuer,1-Yr Return," + headerLabels.join(",") + "\n";
            
            targetEtfs.forEach(etf => {
                const prices = etf.history;
                const L = prices.length;
                const monthsData = [
                    { start: Math.max(0, L - 252), end: Math.max(0, L - 231) },
                    { start: Math.max(0, L - 231), end: Math.max(0, L - 210) },
                    { start: Math.max(0, L - 210), end: Math.max(0, L - 189) },
                    { start: Math.max(0, L - 189), end: Math.max(0, L - 168) },
                    { start: Math.max(0, L - 168), end: Math.max(0, L - 147) },
                    { start: Math.max(0, L - 147), end: Math.max(0, L - 126) },
                    { start: Math.max(0, L - 126), end: Math.max(0, L - 105) },
                    { start: Math.max(0, L - 105), end: Math.max(0, L - 84) },
                    { start: Math.max(0, L - 84), end: Math.max(0, L - 63) },
                    { start: Math.max(0, L - 63), end: Math.max(0, L - 42) },
                    { start: Math.max(0, L - 42), end: Math.max(0, L - 21) },
                    { start: Math.max(0, L - 21), end: L - 1 }
                ];

                const yRet = etf.r250;
                const yChangeText = yRet !== null && yRet !== undefined ? `${yRet > 0 ? '+' : ''}${yRet.toFixed(1)}%` : "-";
                
                let row = `"${etf.ticker}","${etf.name.replace(/"/g, '""')}","${etf.assetClass}","${etf.issuer}","${yChangeText}"`;
                
                monthsData.forEach(m => {
                    const startPrice = prices[m.start];
                    const endPrice = prices[m.end];
                    const ret = ((endPrice - startPrice) / startPrice) * 100;
                    const changeText = `${ret > 0 ? '+' : ''}${ret.toFixed(2)}%`;
                    row += `,"${changeText}"`;
                });
                
                csvContent += row + "\n";
            });

            const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.setAttribute("href", url);
            link.setAttribute("download", `jse_etf_performance_matrix.csv`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
        } catch (err) {
            console.error("Matrix export failed:", err);
            alert("An error occurred while exporting the performance matrix.");
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHtml;
            }
        }
    }

    // ============================================================
    //  ETF STRATEGIES PANEL
    // ============================================================

    const STRATEGIES = [
        {
            id: "core-satellite",
            name: "Core-Satellite",
            icon: "target",
            accentColor: "#00f2fe",
            tagline: "Low-cost index core with specialist satellites",
            risk: "Medium",
            horizon: "5+ years",
            investor: "Long-term accumulators",
            description: "Place ~60% of capital in a broad JSE index ETF (the 'core') to capture market beta cheaply. Surround it with smaller 'satellite' positions in themes — global equity, property, gold — to tilt the portfolio toward higher alpha without abandoning diversification.",
            rationale: "The core dampens volatility while satellites provide upside participation. Total weighted TER stays low because the dominant position is a cheap index tracker.",
            allocations: [
                { ticker: "STX40",   label: "Satrix 40",   weight: 55, color: "#00f2fe" },
                { ticker: "STXWDM",  label: "MSCI World",  weight: 20, color: "#a78bfa" },
                { ticker: "STXPRO",  label: "SA Property", weight: 15, color: "#34d399" },
                { ticker: "GLD",     label: "Gold",        weight: 10, color: "#f59e0b" }
            ]
        },
        {
            id: "all-weather",
            name: "All-Weather",
            icon: "sun",
            accentColor: "#f59e0b",
            tagline: "Balanced across all economic seasons",
            risk: "Low-Medium",
            horizon: "3+ years",
            investor: "Conservative, capital preservers",
            description: "Inspired by Ray Dalio's All-Weather framework, this strategy divides capital across four economic environments: rising growth, falling growth, rising inflation, falling inflation. No single regime destroys the portfolio.",
            rationale: "Bonds and gold provide ballast in downturns. Equities drive growth in bull markets. Property and ILBs hedge unexpected inflation. The result is a smoother ride with fewer deep drawdowns.",
            allocations: [
                { ticker: "STX40",   label: "SA Equity",      weight: 30, color: "#00f2fe" },
                { ticker: "STXWDM",  label: "Global Equity",  weight: 15, color: "#818cf8" },
                { ticker: "STXGOV",  label: "SA Govt Bonds",  weight: 25, color: "#34d399" },
                { ticker: "GLD",     label: "Gold",           weight: 15, color: "#f59e0b" },
                { ticker: "STXPRO",  label: "Property",       weight: 15, color: "#fb923c" }
            ]
        },
        {
            id: "dividend-growth",
            name: "Dividend Growth",
            icon: "trending-up",
            accentColor: "#34d399",
            tagline: "Compounding income through high-yield JSE ETFs",
            risk: "Medium",
            horizon: "3+ years",
            investor: "Income seekers, near-retirement",
            description: "Focuses on ETFs with consistently high dividend yields. Distributions are reinvested to compound at an accelerating rate. Property ETFs contribute rental income; dividend-screened equity ETFs provide growing distributions from blue-chip companies.",
            rationale: "Dividend compounding is mathematically powerful over a decade. South Africa's dividend withholding tax (20%) is partially offset by the natural tax-efficiency of ETF wrappers and retirement accounts.",
            allocations: [
                { ticker: "STXDIV",  label: "SA Dividends",    weight: 35, color: "#34d399" },
                { ticker: "STXPRO",  label: "Property",        weight: 30, color: "#fb923c" },
                { ticker: "STX40",   label: "Satrix 40",        weight: 20, color: "#00f2fe" },
                { ticker: "STXGOV",  label: "Bonds (income)",  weight: 15, color: "#a78bfa" }
            ]
        },
        {
            id: "global-growth",
            name: "Global Growth",
            icon: "globe",
            accentColor: "#818cf8",
            tagline: "ZAR-hedge through offshore diversification",
            risk: "High",
            horizon: "7+ years",
            investor: "Growth-oriented, FX diversifiers",
            description: "Maximises international exposure to hedge against rand weakness and access faster-growing economies. Global ETFs on the JSE give full ZAR-offshore exposure without a SARS Section 9C restriction if held in a TFSA.",
            rationale: "The ZAR has depreciated significantly over the long run. Offshore ETFs both benefit from this depreciation and provide access to global technology, healthcare, and consumer sectors absent from the JSE.",
            allocations: [
                { ticker: "STXWDM",  label: "MSCI World",      weight: 40, color: "#818cf8" },
                { ticker: "SYGWD",   label: "Sygnia World",    weight: 25, color: "#a78bfa" },
                { ticker: "STXEMG",  label: "Emerging Mkts",  weight: 20, color: "#fb923c" },
                { ticker: "STX40",   label: "SA Anchor",       weight: 15, color: "#00f2fe" }
            ]
        },
        {
            id: "inflation-hedge",
            name: "Inflation Hedge",
            icon: "shield",
            accentColor: "#fb923c",
            tagline: "Wealth preservation against rising CPI",
            risk: "Low-Medium",
            horizon: "3+ years",
            investor: "Wealth preservers, retirees",
            description: "Targets real assets and instruments that historically outperform nominal bonds when inflation surprises to the upside. Gold, inflation-linked bonds and property form the core, with a modest equity allocation for growth.",
            rationale: "SARB's inflation target of 3–6% erodes purchasing power of cash. This portfolio keeps at least 60% of assets in real-return instruments. Gold in particular has a century-long track record of preserving ZAR purchasing power.",
            allocations: [
                { ticker: "GLD",     label: "Gold",              weight: 35, color: "#f59e0b" },
                { ticker: "STXILB",  label: "Inflation-Linked", weight: 25, color: "#fb923c" },
                { ticker: "STXPRO",  label: "SA Property",      weight: 25, color: "#34d399" },
                { ticker: "STX40",   label: "Equity anchor",    weight: 15, color: "#00f2fe" }
            ]
        },
        {
            id: "momentum",
            name: "Momentum",
            icon: "zap",
            accentColor: "#ef4444",
            tagline: "Dynamic allocation to recent top performers",
            risk: "High",
            horizon: "1–3 years",
            investor: "Active-leaning, higher risk tolerance",
            description: "Periodically rotates into ETFs that have shown the strongest recent momentum (typically trailing 6–12 months) and reduces exposure to laggards. Requires quarterly rebalancing discipline.",
            rationale: "The momentum factor (trend-following) has been documented across global markets for decades. On the JSE, sector rotation between SA equity, global equity, gold and bonds can capture meaningful alpha over passive hold.",
            allocations: [] // Dynamically filled from live data top-5 by r250
        }
    ];

    let activeStrategyId = null;

    function renderStrategiesPanel() {
        const grid = document.getElementById("strategies-grid");
        if (!grid) return;

        // Fill momentum allocations dynamically from live ETF data
        const momentumStrategy = STRATEGIES.find(s => s.id === "momentum");
        if (momentumStrategy && etfs && etfs.length > 0) {
            const top5 = etfs
                .filter(e => e.r250 !== null && !isNaN(e.r250))
                .sort((a, b) => b.r250 - a.r250)
                .slice(0, 5);
            const momentumColors = ["#ef4444", "#f97316", "#f59e0b", "#84cc16", "#10b981"];
            momentumStrategy.allocations = top5.map((e, i) => ({
                ticker: e.ticker,
                label: e.name.length > 18 ? e.name.substring(0, 18) + "…" : e.name,
                weight: i === 0 ? 35 : i === 1 ? 25 : i === 2 ? 20 : i === 3 ? 12 : 8,
                color: momentumColors[i]
            }));
        }

        grid.innerHTML = STRATEGIES.map(strategy => {
            // Resolve ETF names from live data for allocation chips
            const allocationBars = strategy.allocations.map(a => {
                const etf = etfs.find(e => e.ticker === a.ticker);
                const name = etf ? (etf.name.length > 16 ? etf.name.substring(0, 16) + "…" : etf.name) : a.label;
                return `<div class="strategy-alloc-bar-row">
                    <span class="strategy-alloc-ticker" style="color:${a.color};">${a.ticker}</span>
                    <div class="strategy-alloc-bar-track">
                        <div class="strategy-alloc-bar-fill" style="width:${a.weight}%; background:${a.color};"></div>
                    </div>
                    <span class="strategy-alloc-pct">${a.weight}%</span>
                </div>`;
            }).join("");

            const riskColor = strategy.risk === "High" ? "#ef4444" : strategy.risk === "Medium" ? "#f59e0b" : strategy.risk === "Low-Medium" ? "#34d399" : "#818cf8";

            return `
            <div class="strategy-card glass-box" data-strategy-id="${strategy.id}" style="--s-accent: ${strategy.accentColor};">
                <div class="strategy-card-header">
                    <div class="strategy-icon-wrap" style="background: rgba(${hexToRgb(strategy.accentColor)}, 0.12); border: 1px solid rgba(${hexToRgb(strategy.accentColor)}, 0.3);">
                        <i data-lucide="${strategy.icon}" style="color:${strategy.accentColor}; width:18px; height:18px;"></i>
                    </div>
                    <div class="strategy-title-group">
                        <h3 class="strategy-name">${strategy.name}</h3>
                        <p class="strategy-tagline">${strategy.tagline}</p>
                    </div>
                </div>

                <div class="strategy-meta-row">
                    <span class="strategy-badge" style="background: rgba(${hexToRgb(riskColor)}, 0.12); color: ${riskColor}; border: 1px solid rgba(${hexToRgb(riskColor)}, 0.3);">${strategy.risk} Risk</span>
                    <span class="strategy-badge" style="background: rgba(255,255,255,0.04); color: var(--text-secondary); border: 1px solid var(--border-color);"><i data-lucide="clock" style="width:9px;height:9px;"></i> ${strategy.horizon}</span>
                    <span class="strategy-badge" style="background: rgba(255,255,255,0.04); color: var(--text-secondary); border: 1px solid var(--border-color);"><i data-lucide="user" style="width:9px;height:9px;"></i> ${strategy.investor}</span>
                </div>

                <p class="strategy-desc">${strategy.description}</p>

                <div class="strategy-alloc-section">
                    <span class="strategy-alloc-label">Target Allocation</span>
                    ${allocationBars}
                </div>

                <div class="strategy-card-footer">
                    <button class="strategy-expand-btn" data-strategy-id="${strategy.id}" style="border-color: rgba(${hexToRgb(strategy.accentColor)}, 0.4); color: ${strategy.accentColor};">
                        <i data-lucide="info"></i> Rationale
                    </button>
                    <button class="strategy-load-btn" data-strategy-id="${strategy.id}" style="background: rgba(${hexToRgb(strategy.accentColor)}, 0.15); border-color: rgba(${hexToRgb(strategy.accentColor)}, 0.4); color: ${strategy.accentColor};">
                        <i data-lucide="play-circle"></i> Load into Backtester
                    </button>
                </div>
            </div>`;
        }).join("");

        // Wire buttons after render
        grid.querySelectorAll(".strategy-expand-btn").forEach(btn => {
            btn.addEventListener("click", e => {
                e.stopPropagation();
                showStrategyDetail(btn.dataset.strategyId);
            });
        });
        grid.querySelectorAll(".strategy-load-btn").forEach(btn => {
            btn.addEventListener("click", e => {
                e.stopPropagation();
                loadStrategyIntoBuilder(btn.dataset.strategyId);
            });
        });
    }

    function showStrategyDetail(id) {
        const strategy = STRATEGIES.find(s => s.id === id);
        const drawer = document.getElementById("strategy-detail-drawer");
        const content = document.getElementById("strategy-detail-content");
        if (!strategy || !drawer || !content) return;

        const isOpen = activeStrategyId === id && !drawer.classList.contains("hide");
        if (isOpen) {
            drawer.classList.add("hide");
            activeStrategyId = null;
            return;
        }
        activeStrategyId = id;
        content.innerHTML = `
            <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">
                <span style="font-size:12px; font-weight:700; color:${strategy.accentColor}; text-transform:uppercase; letter-spacing:0.5px;">${strategy.name} — Investment Rationale</span>
            </div>
            <p style="font-size:12px; color:var(--text-secondary); line-height:1.6; margin:0;">${strategy.rationale}</p>
        `;
        drawer.classList.remove("hide");
        drawer.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    async function loadStrategyIntoBuilder(id) {
        const strategy = STRATEGIES.find(s => s.id === id);
        if (!strategy || strategy.allocations.length === 0) return;

        // Show the portfolios tab
        const portfoliosTab = document.querySelector(".nav-tab[data-tab='portfolios']");
        if (portfoliosTab) portfoliosTab.click();

        // Wait for panel to render, then switch to custom builder sub-tab
        await new Promise(r => setTimeout(r, 120));
        const customTab = document.querySelector(".portfolio-tab[data-portfolio='custom']");
        if (customTab) customTab.click();

        await new Promise(r => setTimeout(r, 80));

        // Clear existing custom allocations
        Object.keys(customAllocations).forEach(k => delete customAllocations[k]);

        // Add each ETF and set weight
        for (const alloc of strategy.allocations) {
            const etfExists = etfs.find(e => e.ticker === alloc.ticker);
            if (!etfExists) continue;
            await ensureEtfHistoryLoaded(alloc.ticker);
            customAllocations[alloc.ticker] = alloc.weight;
        }
        saveCustomAllocations();
        populateBuilderSelectOptions();
        renderCustomSliders();
        recalculateCustomPortfolio();

        // Show a brief toast notification
        showStrategyToast(strategy.name);
    }

    function showStrategyToast(name) {
        let toast = document.getElementById("strategy-toast");
        if (!toast) {
            toast = document.createElement("div");
            toast.id = "strategy-toast";
            toast.style.cssText = `
                position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
                background: rgba(10,16,32,0.96); border: 1px solid rgba(167,139,250,0.4);
                color: #a78bfa; font-size: 12px; font-weight: 700; font-family: 'Outfit', sans-serif;
                padding: 10px 20px; border-radius: 50px; z-index: 99999;
                box-shadow: 0 4px 24px rgba(0,0,0,0.4); display:flex; align-items:center; gap:8px;
                transition: opacity 0.3s ease;
            `;
            document.body.appendChild(toast);
        }
        toast.innerHTML = `<span style="font-size:14px;">✓</span> <strong>${name}</strong> strategy loaded into Custom Builder!`;
        toast.style.opacity = "1";
        clearTimeout(toast._timer);
        toast._timer = setTimeout(() => { toast.style.opacity = "0"; }, 3200);
    }

    function hexToRgb(hex) {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const b = parseInt(hex.slice(5, 7), 16);
        return `${r},${g},${b}`;
    }

    // --- EVENT LISTENERS REGISTRY ---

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
                if (targetTab === "explorer") {
                    portfoliosPanel.classList.add("hide");
                    explorerPanel.classList.remove("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    // Re-render chart to fit new width
                    if (chartMode === "comparison") {
                        drawComparisonChart();
                    } else {
                        drawDefaultChart();
                    }
                } else if (targetTab === "dividend-explorer") {
                    explorerPanel.classList.add("hide");
                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.remove("hide");
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    renderDividendRegistry();
                    drawDefaultChart();
                    if (window.lucide) window.lucide.createIcons();
                } else if (targetTab === "portfolios") {
                    explorerPanel.classList.add("hide");
                    portfoliosPanel.classList.remove("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    chartModeToggle.classList.remove("hide");
                    if (chartMode === "backtest") {
                        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.remove("hide");
                    }
                    setChartExpanded(true);

                    // Reset toggle button highlights
                    btnModeBacktest.classList.add("active");
                    btnModeFrontier.classList.remove("active");

                    // Re-render chart to fit new width
                    if (activePortfolioId === "custom") {
                        recalculateCustomPortfolio();
                        if (parseInt(customAllocatedVal.textContent) === 100) {
                            backtestCustomPortfolio();
                        } else {
                            drawDefaultChart();
                        }
                    } else {
                        renderPortfolioPanel(activePortfolioId);
                        backtestPortfolio(activePortfolioId);
                    }
                } else if (targetTab === "optimizer") {
                    explorerPanel.classList.add("hide");
                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.remove("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    if (optimizerFrontierPoints && optimizerFrontierPoints.length > 0) {
                        drawEfficientFrontier(optimizerFrontierPoints, optimizerOptimalPoint, optimizerCurrentPoint, optimizerMinVolPoint);
                    } else {
                        showChartOverlay("Efficient Frontier Sandbox", "Select ETFs from the list below and click 'Run Markowitz Solver' to compile their frontier scatter plot.");
                    }
                } else if (targetTab === "strategies") {
                    explorerPanel.classList.add("hide");
                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    if (strategiesPanel) strategiesPanel.classList.remove("hide");
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);
                    renderStrategiesPanel();
                    if (window.lucide) window.lucide.createIcons();
                } else if (targetTab === "tracker") {
                    explorerPanel.classList.add("hide");
                    portfoliosPanel.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.remove("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    loadTrackerData();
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
            activeClassFilter = chip.dataset.class;

            renderEtfCards();
        });

        // Rebalance Checkbox change listener
        if (rebalanceCheckbox) {
            rebalanceCheckbox.addEventListener("change", () => {
                if (chartMode === "backtest") {
                    if (activePortfolioId === "custom") {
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
            timeframeDays = parseInt(btn.dataset.days);

            // Re-render whichever chart mode is active
            if (chartMode === "comparison") {
                drawComparisonChart();
            } else if (chartMode === "backtest") {
                if (activePortfolioId === "custom") {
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

            portfolioTabs.querySelectorAll(".portfolio-tab").forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            activePortfolioId = tab.dataset.portfolio;

            // Auto-check rebalancing for the AI Optimized Portfolio
            if (activePortfolioId === "ai") {
                if (rebalanceCheckbox) rebalanceCheckbox.checked = true;
            }

            // Reset chart mode visual toggles to Backtest Returns Curve by default
            btnModeBacktest.classList.add("active");
            btnModeFrontier.classList.remove("active");

            if (activePortfolioId === "custom") {
                portfolioDetailsCard.classList.add("hide");
                customBuilderCard.classList.remove("hide");

                // Set default custom chart backtest if balanced
                recalculateCustomPortfolio();

                // If custom builder already balanced, auto plot
                if (parseInt(customAllocatedVal.textContent) === 100) {
                    backtestCustomPortfolio();
                } else {
                    drawDefaultChart();
                }
            } else {
                customBuilderCard.classList.add("hide");
                portfolioDetailsCard.classList.remove("hide");

                renderPortfolioPanel(activePortfolioId);

                // Auto trigger backtest for selected standard portfolio
                backtestPortfolio(activePortfolioId);

                // Auto trigger AI holdings analysis for predefined portfolios!
                triggerAiHoldingsAnalysis("portfolio");
            }
        });

        // Backtest standard portfolio click
        backtestPortfolioBtn.addEventListener("click", () => {
            backtestPortfolio(activePortfolioId);
        });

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

        // Chart Mode buttons click listeners
        btnModeBacktest.addEventListener("click", () => {
            btnModeBacktest.classList.add("active");
            btnModeFrontier.classList.remove("active");
            if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.remove("hide");
            if (activePortfolioId === "custom") {
                backtestCustomPortfolio();
            } else {
                backtestPortfolio(activePortfolioId);
            }
        });

        btnModeFrontier.addEventListener("click", () => {
            btnModeFrontier.classList.add("active");
            btnModeBacktest.classList.remove("active");
            if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");

            if (activePortfolioId === "ai") {
                const aiPortfolio = portfolios.find(p => p.id === "ai");
                if (aiPortfolio && aiPortfolio.frontierPoints) {
                    drawEfficientFrontier(aiPortfolio.frontierPoints, aiPortfolio.optimalPoint, null);
                } else {
                    showChartOverlay("Efficient Frontier Loading", "Markowitz solvers are compiling the preloaded database frontier. Please wait...");
                }
            } else if (activePortfolioId === "custom") {
                if (customFrontierPoints && customFrontierPoints.length > 0) {
                    drawEfficientFrontier(customFrontierPoints, customOptimalPoint, customCurrentPoint);
                } else {
                    // Check if they have at least 2 ETFs added. If so, let's run optimization dynamically!
                    const numAssets = Object.keys(customAllocations).length;
                    if (numAssets >= 2) {
                        showChartOverlay("AI Solver Dynamic Run", "solving daily covariance matrices and simulating 3,000 frontier boundary iterations dynamically...");
                        setTimeout(() => {
                            runMptOptimizationCalculation();
                            drawEfficientFrontier(customFrontierPoints, customOptimalPoint, customCurrentPoint);
                        }, 500); // 500ms delay to feel premium
                    } else {
                        showChartOverlay("Simulated Portfolio Frontier Empty", "Add at least 2 assets to your custom portfolio, allocate weights, and click 'Optimize Weights' to generate the Markowitz Efficient Frontier scatter plot.");
                    }
                }
            } else {
                showChartOverlay("Predefined Portfolio Frontier Unavailable", "Efficient Frontier simulations are designed exclusively for dynamically calculated portfolios (AI Optimized & Custom Builders). Switch to the 'AI Optimized' portfolio or add custom assets to test risk-adjusted frontiers.");
            }
        });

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
        
        if (portfolioKeyInput) {
            portfolioKeyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                localStorage.setItem("gemini_api_key", value);
                const bKey = document.getElementById("builder-gemini-key");
                if (bKey) bKey.value = value;
                const rKey = document.getElementById("registry-gemini-key");
                if (rKey) rKey.value = value;
            });
        }
        
        if (builderKeyInput) {
            builderKeyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                localStorage.setItem("gemini_api_key", value);
                const pKey = document.getElementById("portfolio-gemini-key");
                if (pKey) pKey.value = value;
                const rKey = document.getElementById("registry-gemini-key");
                if (rKey) rKey.value = value;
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

        // --- TRANSACTION TRACKER LISTENERS ---
        if (autoFetchPriceBtn) {
            autoFetchPriceBtn.addEventListener("click", () => handleAutoFetchPrice(true));
        }

        if (tradeTickerSelect) {
            tradeTickerSelect.addEventListener("change", () => handleAutoFetchPrice(false));
        }

        if (tradeDateInput) {
            tradeDateInput.addEventListener("change", () => handleAutoFetchPrice(false));
        }

        if (recordTradeForm) {
            recordTradeForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const ticker = tradeTickerSelect.value;
                const type = tradeTypeSelect.value;
                const date = tradeDateInput.value;
                const qty = parseFloat(tradeQtyInput.value);
                const price = parseFloat(tradePriceInput.value);
                const fees = parseFloat(tradeFeesInput.value || 0);

                if (!ticker || !type || !date || isNaN(qty) || isNaN(price)) {
                    showTrackerStatus("Please fill in all required trade details.", "error");
                    return;
                }

                // Check cash balance limit for BUY
                if (type === 'BUY') {
                    const requiredCash = (qty * price) + fees;
                    if (requiredCash > currentCashBalance) {
                        showTrackerStatus(`Insufficient cash balance! This trade requires ${formatZar(requiredCash)} (including fees), but you only have ${formatZar(currentCashBalance)} in the cash register.`, "error");
                        return;
                    }
                }

                // Check selling limit
                if (type === 'SELL') {
                    let currentHeld = 0;
                    trackerTransactions.forEach(t => {
                        if (t.ticker === ticker) {
                            if (t.type === 'BUY') currentHeld += parseFloat(t.quantity);
                            else currentHeld -= parseFloat(t.quantity);
                        }
                    });

                    if (qty > currentHeld + 0.01) {
                        showTrackerStatus(`Insufficient holdings! You only own ${currentHeld.toFixed(2)} shares of ${ticker}.`, "error");
                        return;
                    }
                }

                const tx = {
                    user_id: null,
                    ticker: ticker,
                    trade_date: date,
                    type: type,
                    quantity: qty,
                    price_per_share: price,
                    brokerage_fees: fees
                };

                const success = await saveTrackerTransaction(tx);
                if (success) {
                    recordTradeForm.reset();
                    tradeDateInput.value = chartAnchorDate || new Date().toISOString().split('T')[0];
                    tradeFeesInput.value = "0.00";
                    showTrackerStatus(`[success] Trade successfully logged! <strong>${type}</strong> ${qty.toLocaleString(undefined, {maximumFractionDigits:4})} shares of <strong>${ticker}</strong> @ ${formatZar(price)} (Total: ${formatZar((qty * price) + (type === 'BUY' ? fees : -fees))}).`, "success");
                }
            });
        }

        if (recordCashForm) {
            recordCashForm.addEventListener("submit", async (e) => {
                e.preventDefault();
                const type = cashTypeSelect.value;
                const date = cashDateInput.value;
                const amount = parseFloat(cashAmountInput.value);

                if (!type || !date || isNaN(amount)) {
                    showTrackerStatus("Please enter all required cash transaction details.", "error");
                    return;
                }

                if (type === 'WITHDRAW') {
                    if (amount > currentCashBalance) {
                        showTrackerStatus(`Insufficient cash balance! Available reserves: ${formatZar(currentCashBalance)}`, "error");
                        return;
                    }
                }

                const entry = {
                    user_id: null,
                    entry_date: date,
                    type: type,
                    amount: amount
                };

                const success = await saveTrackerCashEntry(entry);
                if (success) {
                    recordCashForm.reset();
                    cashDateInput.value = chartAnchorDate || new Date().toISOString().split('T')[0];
                    showTrackerStatus(`[success] Cash entry successfully logged! <strong>${type}</strong> of <strong>${formatZar(amount)}</strong>.`, "success");
                }
            });
        }

        if (dripToggle) {
            dripToggle.addEventListener("change", () => {
                calculateAndRenderTracker();
            });
        }



        if (trackerListTabs) {
            trackerListTabs.addEventListener("click", (e) => {
                const tab = e.target.closest(".list-tab");
                if (!tab) return;

                trackerListTabs.querySelectorAll(".list-tab").forEach(t => t.classList.remove("active"));
                tab.classList.add("active");

                const view = tab.dataset.view;
                document.querySelectorAll(".tracker-list-view").forEach(v => v.classList.add("hide"));
                
                const targetView = document.getElementById(`view-${view}`);
                if (targetView) targetView.classList.remove("hide");
            });
        }

        if (trackerSqlHeader) {
            trackerSqlHeader.addEventListener("click", () => {
                const isHidden = trackerSqlContent.classList.contains("hide");
                if (isHidden) {
                    trackerSqlContent.classList.remove("hide");
                    sqlChevron.style.transform = "rotate(180deg)";
                } else {
                    trackerSqlContent.classList.add("hide");
                    sqlChevron.style.transform = "rotate(0deg)";
                }
            });
        }

        if (btnCopyTrackerSql) {
            btnCopyTrackerSql.addEventListener("click", () => {
                const code = trackerSqlCode.textContent;
                navigator.clipboard.writeText(code).then(() => {
                    const originalText = btnCopyTrackerSql.innerHTML;
                    btnCopyTrackerSql.innerHTML = `<i data-lucide="check" style="width:10px; height:10px;"></i> Copied!`;
                    lucide.createIcons();
                    setTimeout(() => {
                        btnCopyTrackerSql.innerHTML = originalText;
                        lucide.createIcons();
                    }, 2000);
                }).catch(err => {
                    console.error("Clipboard copy failed:", err);
                    alert("Failed to copy SQL code. Please select and copy manually.");
                });
            });
        }

        const closeTrackerStatusBtn = document.getElementById("btn-close-tracker-status");
        if (closeTrackerStatusBtn) {
            closeTrackerStatusBtn.addEventListener("click", () => {
                const statusArea = document.getElementById("tracker-status-message-area");
                if (statusArea) statusArea.classList.add("hide");
            });
        }

        // --- ETF DIVIDEND REGISTRY CONTROLS ---

        // Toggle registry parser sidebar drawer
        const btnToggleRegistryParser = document.getElementById("btn-toggle-registry-parser");
        const splitContainer = document.getElementById("div-registry-content-split");
        const parserBackdrop = document.getElementById("parser-drawer-backdrop");
        const btnCloseParserDrawer = document.getElementById("btn-close-parser-drawer");

        function closeParserDrawer() {
            if (splitContainer) splitContainer.classList.add("parser-closed");
            if (parserBackdrop) parserBackdrop.classList.add("hide");
            if (btnToggleRegistryParser) {
                btnToggleRegistryParser.innerHTML = `<i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> Add / Parse Announcement`;
                if (window.lucide) window.lucide.createIcons();
            }
        }

        if (btnToggleRegistryParser && splitContainer) {
            btnToggleRegistryParser.addEventListener("click", () => {
                splitContainer.classList.toggle("parser-closed");
                const isOpen = !splitContainer.classList.contains("parser-closed");
                if (isOpen) {
                    if (parserBackdrop) parserBackdrop.classList.remove("hide");
                    btnToggleRegistryParser.innerHTML = `<i data-lucide="minus-circle" style="width: 12px; height: 12px;"></i> Close Parser`;
                } else {
                    if (parserBackdrop) parserBackdrop.classList.add("hide");
                    btnToggleRegistryParser.innerHTML = `<i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> Add / Parse Announcement`;
                }
                if (window.lucide) window.lucide.createIcons();
            });
        }

        if (parserBackdrop) {
            parserBackdrop.addEventListener("click", closeParserDrawer);
        }

        if (btnCloseParserDrawer) {
            btnCloseParserDrawer.addEventListener("click", closeParserDrawer);
        }

        // Sync SENS via Modal button
        const btnSyncSensModal = document.getElementById("btn-sync-sens-modal");
        if (btnSyncSensModal) {
            btnSyncSensModal.addEventListener("click", async () => {
                await syncDividendRegistryFromModal(false);
            });
        }

        // Filter tabs clicking (All Declared, Upcoming Trade Window, LDT Closes Today, Ex-Dividend / Paid)
        const divTabs = document.querySelectorAll(".div-tab");
        divTabs.forEach(tab => {
            tab.addEventListener("click", (e) => {
                divTabs.forEach(t => t.classList.remove("active"));
                e.currentTarget.classList.add("active");
                activeDividendFilter = e.currentTarget.dataset.divFilter;
                renderDividendRegistry();
            });
        });

        // Search registry by ticker or name
        const divSearchInput = document.getElementById("div-registry-search");
        if (divSearchInput) {
            divSearchInput.addEventListener("input", (e) => {
                divSearchQuery = e.target.value.trim();
                renderDividendRegistry();
            });
        }

        // Toggle raw parser input visibility
        const btnToggleSensInput = document.getElementById("btn-toggle-sens-input");
        const parserInputWrapper = document.getElementById("parser-input-wrapper");
        if (btnToggleSensInput && parserInputWrapper) {
            btnToggleSensInput.addEventListener("click", () => {
                parserInputWrapper.classList.toggle("collapsed");
            });
        }

        // SENS Parse button action
        const btnParseSens = document.getElementById("btn-parse-sens");
        const sensRawTextarea = document.getElementById("sens-raw-text");
        if (btnParseSens && sensRawTextarea) {
            btnParseSens.addEventListener("click", () => {
                const text = sensRawTextarea.value.trim();
                if (!text) {
                    alert("Please paste some SENS announcement text first.");
                    return;
                }
                const parsed = parseMoneywebSens(text);
                
                // Populate the inputs
                const fTicker = document.getElementById("div-form-ticker");
                const fType = document.getElementById("div-form-type");
                const fRate = document.getElementById("div-form-rate");
                const fDecl = document.getElementById("div-form-decl");
                const fLdt = document.getElementById("div-form-ldt");
                const fEx = document.getElementById("div-form-ex");
                const fRec = document.getElementById("div-form-rec");
                const fPay = document.getElementById("div-form-pay");

                if (parsed.ticker) fTicker.value = parsed.ticker;
                if (parsed.dividend_type && fType) fType.value = parsed.dividend_type;
                if (parsed.rate_cents !== null) fRate.value = parsed.rate_cents;
                if (parsed.declaration_date) fDecl.value = parsed.declaration_date;
                if (parsed.last_day_to_trade) fLdt.value = parsed.last_day_to_trade;
                if (parsed.ex_date) fEx.value = parsed.ex_date;
                if (parsed.record_date) fRec.value = parsed.record_date;
                if (parsed.payment_date) fPay.value = parsed.payment_date;

                showTrackerStatus("[AI] Parsed SENS text. Please review the details below before saving.", "info");
            });
        }

        // Save entry form submission
        const divEntryForm = document.getElementById("div-entry-form");
        if (divEntryForm) {
            divEntryForm.addEventListener("submit", (e) => {
                e.preventDefault();
                
                const fTicker = document.getElementById("div-form-ticker").value;
                const fType = document.getElementById("div-form-type").value;
                const fRate = parseFloat(document.getElementById("div-form-rate").value);
                const fDecl = document.getElementById("div-form-decl").value;
                const fLdt = document.getElementById("div-form-ldt").value;
                const fEx = document.getElementById("div-form-ex").value;
                const fRec = document.getElementById("div-form-rec").value;
                const fPay = document.getElementById("div-form-pay").value;

                if (!fTicker || !fType || isNaN(fRate) || !fLdt || !fEx || !fRec || !fPay) {
                    alert("Please fill in all required fields.");
                    return;
                }

                // Generate a local or sample ID
                const id = 'local_div_' + Math.random().toString(36).substr(2, 9);
                const newEntry = {
                    dividend_id: id,
                    ticker: fTicker,
                    dividend_type: fType,
                    rate_cents: fRate,
                    declaration_date: fDecl,
                    last_day_to_trade: fLdt,
                    ex_date: fEx,
                    record_date: fRec,
                    payment_date: fPay
                };

                saveDividendRegistryEntry(newEntry);
                divEntryForm.reset();
                const fTypeEl = document.getElementById("div-form-type");
                if (fTypeEl) fTypeEl.value = "Final";
                if (sensRawTextarea) sensRawTextarea.value = "";
            });
        }

        // Clear entry form
        const btnClearDivForm = document.getElementById("btn-clear-div-form");
        if (btnClearDivForm && divEntryForm) {
            btnClearDivForm.addEventListener("click", () => {
                divEntryForm.reset();
                const fType = document.getElementById("div-form-type");
                if (fType) fType.value = "Final";
                if (sensRawTextarea) sensRawTextarea.value = "";
            });
        }

        // --- Custom ETF Modal & Matrix Download Event Listeners ---
        const downloadMatrixBtn = document.getElementById("download-matrix-btn");
        if (downloadMatrixBtn) {
            downloadMatrixBtn.addEventListener("click", () => {
                downloadPerformanceMatrix();
            });
        }

        const addEtfTriggerBtn = document.getElementById("add-etf-trigger-btn");
        const addEtfModal = document.getElementById("add-etf-modal");
        const btnCloseAddEtf = document.getElementById("btn-close-add-etf");
        const formAddEtf = document.getElementById("form-add-etf");
        const addEtfStatus = document.getElementById("add-etf-status");

        if (addEtfTriggerBtn && addEtfModal) {
            addEtfTriggerBtn.addEventListener("click", () => {
                addEtfModal.classList.remove("hide");
                if (addEtfStatus) addEtfStatus.style.display = "none";
                if (formAddEtf) formAddEtf.reset();
            });
        }

        if (btnCloseAddEtf && addEtfModal) {
            btnCloseAddEtf.addEventListener("click", () => {
                addEtfModal.classList.add("hide");
            });
        }

        if (addEtfModal) {
            addEtfModal.addEventListener("click", (e) => {
                if (e.target === addEtfModal) {
                    addEtfModal.classList.add("hide");
                }
            });
        }

        if (formAddEtf) {
            formAddEtf.addEventListener("submit", async (e) => {
                e.preventDefault();
                if (addEtfStatus) {
                    addEtfStatus.style.display = "block";
                    addEtfStatus.className = "auth-status-msg info";
                    addEtfStatus.style.background = "rgba(14, 165, 233, 0.1)";
                    addEtfStatus.style.border = "1px solid rgba(14, 165, 233, 0.3)";
                    addEtfStatus.style.color = "#38bdf8";
                    addEtfStatus.textContent = "Processing and seeding price history... Please wait.";
                }

                const ticker = document.getElementById("new-etf-ticker").value.trim().toUpperCase();
                const name = document.getElementById("new-etf-name").value.trim();
                const issuer = document.getElementById("new-etf-issuer").value.trim();
                const assetClass = document.getElementById("new-etf-class").value;
                const risk = document.getElementById("new-etf-risk").value;
                const ter = parseFloat(document.getElementById("new-etf-ter").value);
                const yieldVal = parseFloat(document.getElementById("new-etf-yield").value);
                const inception = document.getElementById("new-etf-inception").value;
                const startPrice = parseFloat(document.getElementById("new-etf-startprice").value);
                const desc = document.getElementById("new-etf-desc").value.trim();

                if (!ticker || !name || !issuer || isNaN(ter) || isNaN(yieldVal) || !inception || isNaN(startPrice)) {
                    if (addEtfStatus) {
                        addEtfStatus.style.background = "rgba(239, 68, 68, 0.1)";
                        addEtfStatus.style.border = "1px solid rgba(239, 68, 68, 0.3)";
                        addEtfStatus.style.color = "#f87171";
                        addEtfStatus.textContent = "Please fill in all required fields with valid values.";
                    }
                    return;
                }

                if (etfs.some(x => x.ticker === ticker)) {
                    if (addEtfStatus) {
                        addEtfStatus.style.background = "rgba(239, 68, 68, 0.1)";
                        addEtfStatus.style.border = "1px solid rgba(239, 68, 68, 0.3)";
                        addEtfStatus.style.color = "#f87171";
                        addEtfStatus.textContent = `An ETF with ticker ${ticker} already exists.`;
                    }
                    return;
                }

                // Generate Mock Holdings
                const mockHoldings = [
                    { name: "Holding A", weight: 25.0 },
                    { name: "Holding B", weight: 18.0 },
                    { name: "Holding C", weight: 15.0 },
                    { name: "Holding D", weight: 12.0 },
                    { name: "Holding E", weight: 10.0 },
                    { name: "Holding F", weight: 8.0 },
                    { name: "Holding G", weight: 5.0 },
                    { name: "Holding H", weight: 4.0 },
                    { name: "Holding I", weight: 2.0 },
                    { name: "Holding J", weight: 1.0 }
                ];

                // Generate weekday trading price history
                const history = [];
                const historyDates = [];
                let price = startPrice;
                const today = new Date();
                const inceptionDate = new Date(inception);
                let current = new Date(inceptionDate);
                
                while (current <= today) {
                    const day = current.getDay();
                    if (day !== 0 && day !== 6) {
                        history.push(parseFloat(price.toFixed(2)));
                        historyDates.push(current.toISOString().split('T')[0]);
                        price = price * (1 + 0.0005 + (Math.random() - 0.5) * 0.01);
                    }
                    current.setDate(current.getDate() + 1);
                }

                const newEtfObj = {
                    ticker,
                    name,
                    issuer,
                    assetClass,
                    risk,
                    ter,
                    yield: yieldVal,
                    inception,
                    startPrice,
                    description: desc || `Custom fund tracking ${assetClass} benchmark index.`,
                    holdings: mockHoldings,
                    history: history,
                    historyDates: historyDates,
                    needsDbHistoryFetch: false
                };

                const currentP = history[history.length - 1] || startPrice;
                const d30 = history[history.length - 21] || startPrice;
                const d90 = history[history.length - 63] || startPrice;
                const d180 = history[history.length - 126] || startPrice;

                newEtfObj.r30 = parseFloat(((currentP - d30) / d30 * 100).toFixed(2));
                newEtfObj.r90 = parseFloat(((currentP - d90) / d90 * 100).toFixed(2));
                newEtfObj.r180 = parseFloat(((currentP - d180) / d180 * 100).toFixed(2));
                newEtfObj.rYtd = calculateYtdReturn(newEtfObj);
                if (history.length >= 250) {
                    const d250 = history[history.length - 250];
                    newEtfObj.r250 = parseFloat(((currentP - d250) / d250 * 100).toFixed(2));
                } else {
                    newEtfObj.r250 = null;
                }

                let cloudSaveSuccess = false;
                if (isDbAvailable()) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        const { error: metaError } = await supabaseClient
                            .from('etfs')
                            .insert([{
                                ticker,
                                name,
                                issuer,
                                asset_class: assetClass,
                                risk,
                                ter,
                                yield: yieldVal,
                                inception,
                                description: newEtfObj.description,
                                payout_frequency: "Quarterly",
                                payout_months: "Mar | Jun | Sep | Dec"
                            }]);

                        if (metaError) throw metaError;

                        const dbHoldings = mockHoldings.map(h => ({
                            etf_ticker: ticker,
                            holding_name: h.name,
                            weight: h.weight
                        }));
                        const { error: holdError } = await supabaseClient
                            .from('etf_holdings')
                            .insert(dbHoldings);

                        if (holdError) throw holdError;

                        const priceRecords = [];
                        let pCurrent = new Date(inceptionDate);
                        let pIdx = 0;
                        while (pCurrent <= today) {
                            const day = pCurrent.getDay();
                            if (day !== 0 && day !== 6) {
                                if (pIdx < history.length) {
                                    priceRecords.push({
                                        etf_ticker: ticker,
                                        trading_date: pCurrent.toISOString().split('T')[0],
                                        close_price: history[pIdx]
                                    });
                                    pIdx++;
                                }
                            }
                            pCurrent.setDate(pCurrent.getDate() + 1);
                        }

                        for (let i = 0; i < priceRecords.length; i += 200) {
                            const batch = priceRecords.slice(i, i + 200);
                            const { error: priceError } = await supabaseClient
                                .from('etf_price_history')
                                .insert(batch);
                            if (priceError) throw priceError;
                        }

                        cloudSaveSuccess = true;
                    } catch (err) {
                        console.warn("[warning] Failed to sync custom ETF to cloud database:", err.message || err);
                    }
                }

                etfs.push(newEtfObj);

                const localCustoms = JSON.parse(localStorage.getItem("custom_registry_etfs") || "[]");
                localCustoms.push(newEtfObj);
                localStorage.setItem("custom_registry_etfs", JSON.stringify(localCustoms));

                populateIssuerDropdowns();
                populateBuilderSelectOptions();
                
                const statEl = document.getElementById("stat-etfs-count");
                const explorerEl = document.getElementById("explorer-etfs-count");
                if (statEl) statEl.setAttribute("data-target", etfs.length.toString());
                if (explorerEl) explorerEl.textContent = etfs.length.toString();

                if (addEtfStatus) {
                    addEtfStatus.style.background = "rgba(16, 185, 129, 0.1)";
                    addEtfStatus.style.border = "1px solid rgba(16, 185, 129, 0.3)";
                    addEtfStatus.style.color = "#34d399";
                    addEtfStatus.textContent = cloudSaveSuccess 
                        ? `Success! ${ticker} was successfully saved and synced to the cloud database.`
                        : `Success! ${ticker} was saved locally in your sandbox registry.`;
                }

                setTimeout(() => {
                    addEtfModal.classList.add("hide");
                    renderEtfCards();
                }, 1500);
            });
        }
    }

    async function fetchIssuerRatingsFromGemini(apiKey, issuerVal, issuerEtfs) {
        const etfListText = issuerEtfs.map(e => {
            return `Ticker: ${e.ticker} | Name: ${e.name} | Asset Class: ${e.assetClass} | TER Fee: ${e.ter}% | Yield: ${e.yield}% | 1-Yr Return: ${e.r250 !== null ? e.r250 + '%' : 'N/A'} | Risk: ${e.risk}`;
        }).join("\n");

        const prompt = `You are a professional JSE financial investment analyst.
Analyze and rate the following JSE ETFs issued by ${issuerVal}:

${etfListText}

Generate a premium, professional report rating these specific tickers. Follow these structural guidelines:
1. Provide a general summary paragraph evaluating the issuer's product suite (e.g., pricing, tracking efficiency, and unique strengths/weaknesses).
2. For each ETF, assign a clear grade rating (e.g., A+, A, B, C+, C, D) and write a single highly compelling evidence statement (max 40 words) justifying that grade based on its TER fee, distribution yield, risk level, or 1-year cumulative return.

FORMATTING RULES:
- Use clean, structured HTML.
- Do NOT use markdown code ticks like \`\`\`html or \`\`\`. Output raw HTML content directly.
- The summary evaluation must be enclosed in a div with class "ratings-summary-box" style="margin-bottom:18px; padding:14px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:var(--radius-sm); font-size:12px; line-height:1.6; color:var(--text-secondary);".
- Wrap the ticker rating cards in a CSS grid with class "ratings-grid" (two columns on large viewports).
- Each ticker card should be a div with class "rating-card glass-box" style="padding:16px; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:rgba(0,0,0,0.1); display:flex; flex-direction:column; gap:8px;".
- Card Title structure:
  <div style="display:flex; justify-content:space-between; align-items:center;">
     <strong style="color:var(--text-primary); font-size:12px;">TICKER - Fund Name</strong>
     <span class="rating-grade-badge" style="padding:2px 8px; border-radius:4px; font-weight:800; font-size:11px; background:[gradient based on grade]; color:[color matching grade];">GRADE</span>
  </div>
  - Use these background/color pairings for grades:
    - A+/A: background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399;
    - B+/B: background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #60a5fa;
    - C+/C: background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.3); color: #fbbf24;
    - D: background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171;
- In each card, provide the "Compelling Evidence" as a paragraph style="font-size:11px; color:var(--text-secondary); margin:0; line-height:1.5;" starting with a bold prefix "Compelling Evidence:".
- Keep the writing extremely professional, factual, and quantitative.`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: prompt }]
                }]
            })
        });

        if (!response.ok) {
            const errData = await response.json();
            throw new Error(errData.error?.message || `HTTP error ${response.status}`);
        }

        const data = await response.json();
        let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!resultText) {
            throw new Error("Empty response received from Gemini.");
        }

        resultText = resultText.replace(/^\s*```html/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();
        return resultText;
    }

    function generateLocalHeuristicIssuerRatings(issuerVal, issuerEtfs) {
        let cardsHtml = "";
        let totalScore = 0;

        issuerEtfs.forEach(etf => {
            let score = 6.0; // base score
            
            // Fee adjustment
            const ter = etf.ter || 0.3;
            if (ter < 0.25) score += 1.5;
            else if (ter < 0.5) score += 0.5;
            else if (ter > 0.8) score -= 1.5;

            // Yield adjustment
            const yld = etf.yield || 0.0;
            if (yld > 5.0) score += 1.5;
            else if (yld > 3.0) score += 0.8;

            // Performance adjustment
            const r250 = etf.r250;
            if (r250 !== null && r250 !== undefined) {
                if (r250 > 15.0) score += 1.5;
                else if (r250 > 5.0) score += 0.5;
                else if (r250 < -5.0) score -= 1.5;
            }

            // Bound score
            score = Math.max(1.0, Math.min(10.0, score));
            totalScore += score;

            // Determine Grade
            let grade = "C";
            let colorStyle = "background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); color: #fbbf24;";
            if (score >= 9.0) {
                grade = "A+";
                colorStyle = "background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399;";
            } else if (score >= 8.0) {
                grade = "A";
                colorStyle = "background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #34d399;";
            } else if (score >= 7.0) {
                grade = "B+";
                colorStyle = "background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #60a5fa;";
            } else if (score >= 6.0) {
                grade = "B";
                colorStyle = "background: rgba(59, 130, 246, 0.15); border: 1px solid rgba(59, 130, 246, 0.3); color: #60a5fa;";
            } else if (score >= 5.0) {
                grade = "C+";
                colorStyle = "background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); color: #fbbf24;";
            } else if (score < 4.0) {
                grade = "D";
                colorStyle = "background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); color: #f87171;";
            }

            // Evidence construction
            let evidence = "";
            if (grade.startsWith("A")) {
                evidence = `Backed by highly competitive annual management fees (TER: ${ter.toFixed(2)}%) and a solid 1-year cumulative return of ${r250 !== null ? r250.toFixed(1) + '%' : 'stable price performance'}, providing cost-efficient exposure to JSE ${etf.assetClass} benchmarks.`;
            } else if (grade.startsWith("B")) {
                evidence = `Offers healthy diversification across ${etf.assetClass} holdings, delivering a solid yield of ${yld.toFixed(2)}% that supports stable capital generation with moderate risk characteristics.`;
            } else if (grade.startsWith("C")) {
                evidence = `Moderate risk-return profile with TER fee of ${ter.toFixed(2)}% and annual dividend yield of ${yld.toFixed(2)}%. Performance is constrained by recent macro conditions in the underlying constituents.`;
            } else {
                evidence = `Constrained by higher operating expense ratios (TER: ${ter.toFixed(2)}%) and high volatility in 1-year return margins. Diversification offsets are recommended to manage downside risk.`;
            }

            cardsHtml += `
                <div class="rating-card glass-box" style="padding:16px; border:1px solid var(--border-color); border-radius:var(--radius-sm); background:rgba(0,0,0,0.1); display:flex; flex-direction:column; gap:8px;">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                        <strong style="color:var(--text-primary); font-size:12px;">${etf.ticker} - ${etf.name}</strong>
                        <span class="rating-grade-badge" style="padding:2px 8px; border-radius:4px; font-weight:800; font-size:11px; ${colorStyle}">${grade}</span>
                    </div>
                    <p style="font-size:11px; color:var(--text-secondary); margin:0; line-height:1.5;">
                        <strong>Compelling Evidence:</strong> ${evidence}
                    </p>
                </div>
            `;
        });

        // Summary box evaluation
        const avgScore = totalScore / issuerEtfs.length;
        let avgGrade = "B";
        if (avgScore >= 8.5) avgGrade = "A";
        else if (avgScore >= 6.5) avgGrade = "B";
        else if (avgScore >= 4.5) avgGrade = "C";
        else avgGrade = "D";

        const summaryHtml = `
            <div class="ratings-summary-box" style="margin-bottom:18px; padding:14px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:var(--radius-sm); font-size:12px; line-height:1.6; color:var(--text-secondary);">
                <i data-lucide="shield-check" style="width:16px; height:16px; color:var(--accent); display:inline-block; vertical-align:middle; margin-right:6px;"></i>
                <strong>Issuer evaluation audit:</strong> ${issuerVal} holds a computed average grade of <strong>${avgGrade}</strong> across its suite of ${issuerEtfs.length} funds. These rankings represent automated risk-adjusted audits of fees, payouts, and trailing historical growth patterns.
            </div>
        `;

        return `
            ${summaryHtml}
            <div class="ratings-grid" style="display:grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap:16px; margin-top:12px;">
                ${cardsHtml}
            </div>
        `;
    }

    function updateIssuerAiRatingPanel(issuerVal) {
        const ratingSection = document.getElementById("issuer-ai-rating-section");
        if (!ratingSection) return;

        if (!issuerVal || issuerVal === "all") {
            ratingSection.innerHTML = "";
            ratingSection.style.display = "none";
            return;
        }

        ratingSection.style.display = "block";

        // Get all ETFs matching this issuer (irrespective of asset class)
        const issuerEtfs = etfs.filter(e => e.issuer.toLowerCase() === issuerVal.toLowerCase());
        
        if (issuerEtfs.length === 0) {
            ratingSection.innerHTML = `
                <div class="sankey-ai-analyst-wrapper glass-box" style="margin-top: 16px; padding: 24px; display:flex; flex-direction:column; gap:12px; width: 100%;">
                    <p style="color:var(--text-muted); font-size:11px; text-align:center; margin:0;">
                        No ETFs found for issuer: ${issuerVal}
                    </p>
                </div>
            `;
            return;
        }

        // Render basic panel container
        ratingSection.innerHTML = `
            <div class="sankey-ai-analyst-wrapper glass-box" id="issuer-ai-rating-wrapper" style="margin-top: 16px; padding: 24px; display:flex; flex-direction:column; gap:12px; width: 100%;">
                <div class="ai-analyst-header" style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div class="ai-analyst-title-group" style="display:flex; align-items:center; gap:8px;">
                        <i data-lucide="sparkles" class="ai-sparkles-icon"></i>
                        <h6 style="font-size:11px; font-weight:700; text-transform:uppercase; color:var(--text-primary); letter-spacing:0.5px; margin:0;">Issuer Ticker AI Ratings: ${issuerVal}</h6>
                    </div>
                    <div class="ai-analyst-actions" style="display:flex; align-items:center; gap:8px;">
                        <input type="password" class="gemini-key-input" id="issuer-rating-gemini-key" placeholder="Enter Gemini Key..." title="Your API key is saved locally in your browser's localStorage">
                        <button type="button" class="ai-analyze-btn" id="issuer-rating-ai-btn">
                            <i data-lucide="cpu" style="width: 12px; height: 12px;"></i> Rate Tickers
                        </button>
                    </div>
                </div>
                <div class="ai-analyst-result-box" style="margin-top: 10px;">
                    <div class="ai-result-placeholder" id="issuer-rating-placeholder">
                        <i data-lucide="info" style="width: 13px; height: 13px;"></i>
                        <span>Click 'Rate Tickers' to analyze and rate all ${issuerEtfs.length} funds managed by ${issuerVal} using AI recommendations.</span>
                    </div>
                    <div class="ai-result-content hide" id="issuer-rating-content"></div>
                    <div class="ai-result-loading hide" id="issuer-rating-loading">
                        <div class="sankey-spinner"></div>
                        <span>AI Rater is grading ${issuerVal} ETFs and analyzing performance drivers...</span>
                    </div>
                </div>
            </div>
        `;

        lucide.createIcons();

        const keyInput = document.getElementById("issuer-rating-gemini-key");
        const rateBtn = document.getElementById("issuer-rating-ai-btn");
        const placeholder = document.getElementById("issuer-rating-placeholder");
        const content = document.getElementById("issuer-rating-content");
        const loading = document.getElementById("issuer-rating-loading");

        // Sync stored key
        const storedKey = localStorage.getItem("gemini_api_key");
        if (storedKey && keyInput) {
            keyInput.value = storedKey;
        }

        if (keyInput) {
            keyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                if (value) {
                    localStorage.setItem("gemini_api_key", value);
                    // Sync other key inputs
                    const pKey = document.getElementById("portfolio-gemini-key");
                    const buildInput = document.getElementById("builder-gemini-key");
                    const rKey = document.getElementById("registry-gemini-key");
                    if (pKey) pKey.value = value;
                    if (buildInput) buildInput.value = value;
                    if (rKey) rKey.value = value;
                } else {
                    localStorage.removeItem("gemini_api_key");
                }
            });
        }

        if (rateBtn) {
            rateBtn.addEventListener("click", async () => {
                const apiKey = keyInput ? keyInput.value.trim() : "";
                
                // Show loading
                if (placeholder) placeholder.classList.add("hide");
                if (content) content.classList.add("hide");
                if (loading) loading.classList.remove("hide");

                if (apiKey) {
                    try {
                        const reportHtml = await fetchIssuerRatingsFromGemini(apiKey, issuerVal, issuerEtfs);
                        if (loading) loading.classList.add("hide");
                        if (content) {
                            content.innerHTML = reportHtml;
                            content.classList.remove("hide");
                        }
                    } catch (err) {
                        console.error("[warning] Gemini rater failed, falling back to local heuristic:", err);
                        const fallbackHtml = generateLocalHeuristicIssuerRatings(issuerVal, issuerEtfs);
                        if (loading) loading.classList.add("hide");
                        if (content) {
                            content.innerHTML = `
                                <div style="font-size:10px; color:#f59e0b; background:rgba(245,158,11,0.08); padding:8px 12px; border:1px solid rgba(245,158,11,0.2); border-radius:var(--radius-sm); margin-bottom:12px; display:flex; align-items:center; gap:8px;">
                                    <i data-lucide="alert-triangle" style="width:12px; height:12px; flex-shrink:0;"></i>
                                    <span>Gemini Rater failed: ${err.message || err}. Displaying computed sandbox ratings.</span>
                                </div>
                                ${fallbackHtml}
                            `;
                            content.classList.remove("hide");
                            lucide.createIcons();
                        }
                    }
                } else {
                    // No key entered, run local heuristic instantly!
                    const fallbackHtml = generateLocalHeuristicIssuerRatings(issuerVal, issuerEtfs);
                    if (loading) loading.classList.add("hide");
                    if (content) {
                        content.innerHTML = `
                            <div style="font-size:10px; color:var(--text-muted); background:rgba(255,255,255,0.03); padding:8px 12px; border:1px solid var(--border-color); border-radius:var(--radius-sm); margin-bottom:12px; display:flex; align-items:center; gap:8px;">
                                <i data-lucide="info" style="width:12px; height:12px; flex-shrink:0; color:var(--accent);"></i>
                                <span>No Gemini API key provided. Displaying computed sandbox ratings. Enter an API key above for dynamic LLM ratings.</span>
                            </div>
                            ${fallbackHtml}
                        `;
                        content.classList.remove("hide");
                        lucide.createIcons();
                    }
                }
            });
        }
    }

    // --- AI HOLDINGS SIMILARITY & OVERLAP ANALYST ---
    function calculateHoldingsOverlap(universe, allocations) {
        const holdingsMap = {}; // stock name -> { etfWeights: {}, portfolioWeights: {}, totalPortfolioWeight: 0 }

        universe.forEach(etf => {
            const etfWeight = allocations[etf.ticker] || 0;
            if (etfWeight <= 0) return;

            if (etf.holdings && etf.holdings.length > 0) {
                let holdingSum = 0;
                etf.holdings.forEach(h => {
                    holdingSum += h.weight;
                    const portWeight = etfWeight * (h.weight / 100);

                    if (!holdingsMap[h.name]) {
                        holdingsMap[h.name] = { etfWeights: {}, portfolioWeights: {}, totalPortfolioWeight: 0 };
                    }
                    holdingsMap[h.name].etfWeights[etf.ticker] = h.weight;
                    holdingsMap[h.name].portfolioWeights[etf.ticker] = portWeight;
                    holdingsMap[h.name].totalPortfolioWeight += portWeight;
                });

                const remainingWeight = 100 - holdingSum;
                if (remainingWeight > 0.01) {
                    const portWeight = etfWeight * (remainingWeight / 100);
                    const name = "Other Underlying Assets (" + etf.ticker + ")";
                    holdingsMap[name] = {
                        etfWeights: { [etf.ticker]: remainingWeight },
                        portfolioWeights: { [etf.ticker]: portWeight },
                        totalPortfolioWeight: portWeight
                    };
                }
            } else {
                const name = "Other Underlying Assets (" + etf.ticker + ")";
                holdingsMap[name] = {
                    etfWeights: { [etf.ticker]: 100 },
                    portfolioWeights: { [etf.ticker]: etfWeight },
                    totalPortfolioWeight: etfWeight
                };
            }
        });

        // Filter for overlaps (assets held by > 1 ETF in the portfolio)
        const overlaps = [];
        let totalOverlapPct = 0;

        Object.entries(holdingsMap).forEach(([name, data]) => {
            const contributingEtfs = Object.keys(data.etfWeights);
            if (contributingEtfs.length > 1) {
                overlaps.push({
                    name,
                    ...data,
                    contributingEtfs
                });
                totalOverlapPct += data.totalPortfolioWeight;
            }
        });

        overlaps.sort((a, b) => b.totalPortfolioWeight - a.totalPortfolioWeight);

        return {
            overlaps,
            totalOverlapPct,
            allHoldings: holdingsMap
        };
    }

    function generateLocalHeuristicReport(universe, allocations, overlapData, corrMatrix) {
        const { overlaps, totalOverlapPct } = overlapData;
        const n = universe.length;

        // Determine verdict parameters
        let verdictClass = "highlight-ok";
        let verdictText = "High Diversification Benefit";
        let verdictBadgeBg = "rgba(16, 185, 129, 0.15)";
        let verdictBadgeColor = "#34d399";
        let verdictDesc = "The portfolio contains funds with little to no holdings overlap and spans multiple distinct asset classes, providing excellent risk reduction.";

        if (totalOverlapPct > 40) {
            verdictClass = "highlight-overlap";
            verdictText = "High Concentration Risk (Low Diversification)";
            verdictBadgeBg = "rgba(244, 63, 94, 0.15)";
            verdictBadgeColor = "#fb7185";
            verdictDesc = "More than 40% of your portfolio flows into identical underlying stocks. You may be paying duplicate management fees for similar exposure. Consider swapping index funds with overlapping books.";
        } else if (totalOverlapPct > 15) {
            verdictClass = "highlight-info";
            verdictText = "Moderate Diversification Balance";
            verdictBadgeBg = "rgba(0, 242, 254, 0.12)";
            verdictBadgeColor = "#00f2fe";
            verdictDesc = "There is minor overlap in core holdings, typical for portfolios combining general equity and sector-specific equity index funds. The portfolio is reasonably balanced.";
        }

        const maxSingleOverlap = overlaps.length > 0 ? overlaps[0] : null;
        const maxSinglePct = maxSingleOverlap ? maxSingleOverlap.totalPortfolioWeight.toFixed(2) : "0.00";
        const maxSingleName = maxSingleOverlap ? maxSingleOverlap.name : "None";

        let reportHtml = "";

        // Top Status Strip
        reportHtml += `
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid rgba(255,255,255,0.06);">
                <div style="font-size: 11px; color: var(--accent); font-weight: 700; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="check-circle-2" style="width:13px; height:13px; color:#34d399;"></i> Quantitative Similarity &amp; Overlap Audit
                </div>
                <span style="font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 10px; background: ${verdictBadgeBg}; color: ${verdictBadgeColor};">
                    ${verdictText}
                </span>
            </div>

            <!-- Summary KPI Cards -->
            <div class="similarity-kpi-grid">
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Combined Overlap</span>
                    <span class="similarity-kpi-val ${totalOverlapPct > 40 ? 'highlight-overlap' : (totalOverlapPct > 15 ? 'highlight-info' : 'highlight-ok')}">
                        ${totalOverlapPct.toFixed(2)}%
                    </span>
                    <span class="similarity-kpi-sub">of total portfolio weight</span>
                </div>
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Shared Constituents</span>
                    <span class="similarity-kpi-val">${overlaps.length}</span>
                    <span class="similarity-kpi-sub">held across &ge; 2 funds</span>
                </div>
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Top Shared Asset</span>
                    <span class="similarity-kpi-val" style="font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${maxSingleName}">
                        ${maxSingleName}
                    </span>
                    <span class="similarity-kpi-sub">${maxSinglePct}% portfolio weight</span>
                </div>
                <div class="similarity-kpi-card">
                    <span class="similarity-kpi-label">Audited Universe</span>
                    <span class="similarity-kpi-val">${universe.length} ETFs</span>
                    <span class="similarity-kpi-sub">100% weights allocated</span>
                </div>
            </div>
        `;

        // Overlapping Constituents List
        reportHtml += `<h4>Underlying Stock Overlap &amp; Concentration Tilt</h4>`;
        if (overlaps.length > 0) {
            reportHtml += `
                <p>The following underlying companies are held simultaneously across multiple ETFs in your allocation, increasing concentration in single business models:</p>
                <div class="overlap-holdings-grid">
            `;

            overlaps.forEach(o => {
                const sourceTags = Object.entries(o.etfWeights).map(([ticker, w]) => 
                    `<span class="overlap-source-tag">${ticker} (${w.toFixed(1)}%)</span>`
                ).join("");

                const maxBar = Math.min(100, (o.totalPortfolioWeight / Math.max(1, totalOverlapPct)) * 100);

                reportHtml += `
                    <div class="overlap-holding-item">
                        <div class="overlap-holding-head">
                            <span class="overlap-holding-name">${o.name}</span>
                            <span class="overlap-holding-pct">${o.totalPortfolioWeight.toFixed(2)}%</span>
                        </div>
                        <div class="overlap-bar-bg">
                            <div class="overlap-bar-fill" style="width: ${maxBar}%;"></div>
                        </div>
                        <div class="overlap-holding-sources">
                            ${sourceTags}
                        </div>
                    </div>
                `;
            });

            reportHtml += `</div>`;
        } else {
            reportHtml += `<p class="highlight-ok" style="margin-bottom: 14px;"><i data-lucide="shield-check" style="width:13px; height:13px; display:inline-block; vertical-align:middle; margin-right:4px;"></i> Zero direct underlying stock overlap detected! The selected funds have completely disjoint stock books.</p>`;
        }

        // Return Correlation Matrix Analysis Section
        reportHtml += `<h4>Historical Return Correlation Linkages (Pearson Matrix)</h4>`;
        reportHtml += `<p>Based on historical daily returns, here is the correlation breakdown between your selected assets:</p><ul>`;
        
        let hasHighCorr = false;
        let hasNegCorr = false;
        
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const r = corrMatrix[i][j];
                const rText = r >= 0 ? `+${r.toFixed(2)}` : r.toFixed(2);
                let interpretation = "";
                
                if (r > 0.75) {
                    interpretation = `<span class="highlight-overlap">Highly correlated (r = ${rText})</span>. These assets move together, providing minimal diversification benefit.`;
                    hasHighCorr = true;
                } else if (r > 0.3) {
                    interpretation = `<span class="highlight-info">Moderately correlated (r = ${rText})</span>. They offer reasonable balance and typical stock market exposure.`;
                } else if (r < -0.05) {
                    interpretation = `<span class="highlight-ok">Negatively correlated (r = ${rText})</span>. These assets act as a hedge, providing strong risk-offsetting benefits when markets fluctuate.`;
                    hasNegCorr = true;
                } else {
                    interpretation = `<span>Uncorrelated (r = ${rText})</span>. They move independently, offering good diversification across distinct asset classes.`;
                }
                
                reportHtml += `<li><strong>${universe[i].ticker} &amp; ${universe[j].ticker}</strong>: ${interpretation}</li>`;
            }
        }
        reportHtml += `</ul>`;
        
        // Hierarchical Clustering (Dendrogram) Interpretation Section
        reportHtml += `<h4>Hierarchical Clustering &amp; Asset Linkages</h4>`;
        if (hasHighCorr && hasNegCorr) {
            reportHtml += `<p>The hierarchical clustering tree groups your portfolio into highly-linked branches (such as overlapping equity funds) and distinct, long-distance branches (such as fixed income or hedges). Focus on increasing allocations in the distinct branches to reduce overall covariance.</p>`;
        } else if (hasHighCorr) {
            reportHtml += `<p>The dendrogram displays a short linkage distance between most assets in your portfolio, suggesting they belong to the same core cluster. Consider adding structurally distinct assets (like gold or foreign bonds) to form separate, high-distance branches.</p>`;
        } else {
            reportHtml += `<p>The dendrogram exhibits long linkage branches, confirming that your portfolio spans distinct asset groupings that behave independently. This hierarchical separation is a sign of robust asset class diversification.</p>`;
        }

        reportHtml += `<h4>Fund Profile &amp; Fee Comparison</h4>`;
        reportHtml += `<p>Key strategic differences across the selected funds:</p><ul>`;

        universe.forEach(etf => {
            reportHtml += `
                <li>
                    <strong>${etf.ticker} (${etf.issuer})</strong>: Focuses on <span class="highlight-info">${etf.assetClass}</span> with a <span class="highlight-info">${etf.risk} Risk</span> profile and a TER fee of <strong>${etf.ter.toFixed(2)}%</strong>.
                </li>
            `;
        });
        reportHtml += `</ul>`;

        reportHtml += `
            <div class="ai-verdict-box" style="margin-top: 16px;">
                <span class="filter-label" style="font-size: 8px;">Executive Diversification Verdict</span>
                <h5 class="${verdictClass}" style="margin: 4px 0; font-size: 12px; font-weight: 800; text-transform: uppercase;">${verdictText}</h5>
                <p style="margin: 0; font-size: 11.5px; line-height: 1.5; color: var(--text-secondary);">${verdictDesc}</p>
            </div>
        `;

        return reportHtml;
    }

    async function generateGeminiLLMReport(universe, allocations, overlapData, corrMatrix, apiKey) {
        const { overlaps, totalOverlapPct } = overlapData;
        const n = universe.length;

        const selectedEtfsDetails = universe.map(etf => {
            const weight = allocations[etf.ticker];
            const holdingsStr = (etf.holdings || []).map(h => `${h.name} (${h.weight.toFixed(1)}%)`).join(", ");
            return `- ETF: ${etf.ticker} (${etf.name}) | Weight in Portfolio: ${weight}% | Asset Class: ${etf.assetClass} | Risk: ${etf.risk} | TER: ${etf.ter}% | Holdings: [${holdingsStr}]`;
        }).join("\n");

        const overlapsStr = overlaps.map(o => {
            const etfDetails = Object.entries(o.etfWeights).map(([t, w]) => `${t}: ${w.toFixed(1)}% weight`).join(", ");
            return `- Holding: ${o.name} | Total weighted portfolio exposure: ${o.totalPortfolioWeight.toFixed(2)}% | Held in ETFs: [${etfDetails}]`;
        }).join("\n");

        let correlationLines = [];
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                const r = corrMatrix[i][j];
                correlationLines.push(`- Correlation coefficient (r) between monthly returns of ${universe[i].ticker} and ${universe[j].ticker}: ${r.toFixed(2)}`);
            }
        }
        const correlationStr = correlationLines.join("\n");

        const prompt = `You are a highly experienced quantitative portfolio analyst and advisor.
Analyze the following JSE ETF portfolio allocations, monthly return correlation matrix (Pearson coefficients), and underlying stock holdings to compile a comprehensive overlap and similarity audit:

ETFS IN PORTFOLIO:
${selectedEtfsDetails}

OVERLAPPING CONSTITUENTS (Stocks held by multiple selected ETFs):
Combined portfolio weight overlap: ${totalOverlapPct.toFixed(2)}%
${overlapsStr || "No overlapping stocks detected."}

HISTORICAL MONTHLY RETURN CORRELATION COEFFICIENTS (r):
${correlationStr || "Not enough assets to calculate cross-correlations."}

Generate a premium investment analysis report including:
1. **Holdings Overlap & Concentration Risk (Similarities)**: Point out which stocks are shared between the ETFs, evaluate the concentration risk, and explain whether the overlap is healthy.
2. **Historical Return Correlations (Pearson Matrix)**: Interpret the provided monthly return correlation coefficients (Pearson matrix). Explain which ETF pairs move together (high r > 0.70) offering low diversification, which are moderately/lowly correlated, and which (if any) move in opposite directions acting as hedges.
3. **Hierarchical Clustering Analysis (Dendrogram)**: Explain how these correlation pairings would form a hierarchical clustering tree (dendrogram). Group the ETFs into similar branches versus distinct branches (e.g. bonds vs equities), and explain how allocating across separate branches reduces overall portfolio risk.
4. **Structural Divergences (Differences)**: Contrast the investment philosophies, sectors, geography (SA vs global), asset classes, fees, and dividend schedules of the selected ETFs.
5. **Actionable Diversification Verdict**: Assess the overall diversification quality. Provide specific, realistic recommendations (e.g. adding fixed income, gold, or sector-specific funds) to improve efficiency.

FORMATTING RULES:
- Use clean, professional HTML.
- Write headings using <h4>, paragraphs in <p>, lists in <ul>/<li>.
- Emphasize important terms using <strong>.
- Highlight metrics, overlap alerts, or positive indicators using the following predefined CSS classes:
  - Class "highlight-overlap" for high overlap/risk warnings (renders red).
  - Class "highlight-ok" for positive diversification indicators (renders green).
  - Class "highlight-info" for general portfolio statistics (renders teal).
- Put your final recommendation inside a div with class "ai-verdict-box".
- DO NOT wrap the output in markdown block ticks like \`\`\`html or \`\`\`. Write raw HTML text only.
- Write with professional, objective, and executive tone.`;

        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1/models/gemini-3.6-flash:generateContent?key=${apiKey}`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [{ text: prompt }]
                    }]
                })
            });

            if (!response.ok) {
                const errData = await response.json();
                throw new Error(errData.error?.message || `HTTP error ${response.status}`);
            }

            const data = await response.json();
            let resultText = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!resultText) {
                throw new Error("Empty response received from Gemini LLM API.");
            }

            resultText = resultText.replace(/^\s*```html/i, "").replace(/^\s*```/i, "").replace(/```\s*$/i, "").trim();

            return resultText;
        } catch (err) {
            console.error("Gemini API call failed:", err);
            throw err;
        }
    }

    async function triggerAiHoldingsAnalysis(panelId) {
        const isCustom = panelId === "builder";

        aiAnalysisRequestCount++;
        const currentRequestNum = aiAnalysisRequestCount;

        const wrapper = document.getElementById(`${panelId}-ai-analyst-wrapper`);
        const keyInput = document.getElementById(`${panelId}-gemini-key`);
        const resultBox = wrapper.querySelector(".ai-analyst-result-box");
        const placeholder = wrapper.querySelector(".ai-result-placeholder");
        const content = wrapper.querySelector(".ai-result-content");
        const loading = wrapper.querySelector(".ai-result-loading");
        const analyzeBtn = wrapper.querySelector(".ai-analyze-btn");
        const downloadBtn = wrapper.querySelector(".ai-download-btn");

        if (downloadBtn) {
            downloadBtn.classList.add("hide");
        }

        const apiKey = keyInput.value.trim();
        if (apiKey) {
            localStorage.setItem("gemini_api_key", apiKey);
            const otherId = isCustom ? "portfolio" : "builder";
            const otherInput = document.getElementById(`${otherId}-gemini-key`);
            if (otherInput) otherInput.value = apiKey;
            const regInput = document.getElementById("registry-gemini-key");
            if (regInput) regInput.value = apiKey;
        } else {
            localStorage.removeItem("gemini_api_key");
            const otherId = isCustom ? "portfolio" : "builder";
            const otherInput = document.getElementById(`${otherId}-gemini-key`);
            if (otherInput) otherInput.value = "";
            const regInput = document.getElementById("registry-gemini-key");
            if (regInput) regInput.value = "";
        }

        let activeTickers = [];
        let allocations = {};

        if (isCustom) {
            activeTickers = Object.keys(customAllocations);
            allocations = customAllocations;
        } else {
            const portfolio = portfolios.find(p => p.id === activePortfolioId);
            if (portfolio) {
                activeTickers = Object.keys(portfolio.allocations);
                allocations = portfolio.allocations;
            }
        }

        if (activeTickers.length < 2) {
            alert("AI diversification analysis requires at least 2 selected ETFs in the portfolio to compare similarities and overlaps.");
            return;
        }

        const universe = activeTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        if (universe.length < 2) return;

        analyzeBtn.disabled = true;
        analyzeBtn.innerHTML = `<span class="sankey-spinner" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px;"></span> Analyzing...`;
        placeholder.classList.add("hide");
        content.classList.add("hide");
        loading.classList.remove("hide");

        // Calculate Pearson Monthly Return Correlation Matrix (r) dynamically
        const n = universe.length;
        const monthlyReturns = [];
        const meanReturns = [];
        const minLen = Math.max(21, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
        universe.forEach((etf) => {
            const prices = etf.history.slice(-minLen);
            const returns = [];
            let sum = 0;
            // Calculate returns over 21-day intervals
            for (let i = prices.length - 1; i >= 21; i -= 21) {
                const r = (prices[i] - prices[i - 21]) / prices[i - 21];
                returns.unshift(r);
                sum += r;
            }
            monthlyReturns.push(returns);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        const covMatrix = [];
        const len = monthlyReturns[0].length;
        for (let i = 0; i < n; i++) {
            covMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                let covSum = 0;
                const meanI = meanReturns[i];
                const meanJ = meanReturns[j];
                for (let t = 0; t < len; t++) {
                    covSum += (monthlyReturns[i][t] - meanI) * (monthlyReturns[j][t] - meanJ);
                }
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        const stdDevs = [];
        const corrMatrix = [];
        for (let i = 0; i < n; i++) {
            stdDevs[i] = Math.sqrt(Math.max(0, covMatrix[i][i]));
        }

        for (let i = 0; i < n; i++) {
            corrMatrix[i] = [];
            for (let j = 0; j < n; j++) {
                if (i === j) {
                    corrMatrix[i][j] = 1.0;
                } else {
                    const den = stdDevs[i] * stdDevs[j];
                    corrMatrix[i][j] = den > 1e-12 ? Math.min(1.0, Math.max(-1.0, covMatrix[i][j] / den)) : 0.0;
                }
            }
        }

        try {
            const overlapData = calculateHoldingsOverlap(universe, allocations);

            let reportHtml = "";
            if (apiKey) {
                reportHtml = await generateGeminiLLMReport(universe, allocations, overlapData, corrMatrix, apiKey);
            } else {
                reportHtml = generateLocalHeuristicReport(universe, allocations, overlapData, corrMatrix);
            }

            if (!apiKey) {
                await new Promise(r => setTimeout(r, 250));
            }

            if (currentRequestNum !== aiAnalysisRequestCount) {
                return;
            }

            content.innerHTML = reportHtml;
            loading.classList.add("hide");
            content.classList.remove("hide");
            content.style.animation = "fadeIn 0.3s ease";
            if (downloadBtn) {
                downloadBtn.classList.remove("hide");
            }
            lucide.createIcons();
        } catch (err) {
            if (currentRequestNum !== aiAnalysisRequestCount) {
                return;
            }
            console.error("AI Analysis failed:", err);
            content.innerHTML = `
                <div style="color: var(--danger); font-size: 11px; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="alert-octagon" style="width: 16px; height: 16px;"></i>
                    <span>AI Analysis Failed: ${err.message}. Please check your Gemini API key and internet connection, or clear the key to run the local analysis.</span>
                </div>
            `;
            loading.classList.add("hide");
            content.classList.remove("hide");
            if (downloadBtn) {
                downloadBtn.classList.add("hide");
            }
            lucide.createIcons();
        } finally {
            if (currentRequestNum === aiAnalysisRequestCount) {
                analyzeBtn.disabled = false;
                analyzeBtn.innerHTML = `<i data-lucide="cpu" style="width: 12px; height: 12px;"></i> Analyze Overlap`;
                if (window.lucide) lucide.createIcons();
            }
        }
    }

    function downloadAiReport(panelId) {
        const isCustom = panelId === "builder";
        
        let pName = "";
        let allocations = {};
        if (isCustom) {
            pName = "Custom Portfolio";
            allocations = customAllocations;
        } else {
            const p = portfolios.find(x => x.id === activePortfolioId);
            pName = p ? p.name : "Portfolio";
            allocations = p ? p.allocations : {};
        }

        // Get the generated AI Report text from DOM
        const wrapper = document.getElementById(`${panelId}-ai-analyst-wrapper`);
        const reportContent = wrapper ? wrapper.querySelector(".ai-result-content").innerHTML : "";

        // Get Pearson Correlation Heatmap HTML table from DOM
        const heatmapId = isCustom ? "builder-heatmap-container" : "portfolio-heatmap-container";
        const heatmapContainer = document.getElementById(heatmapId);
        const heatmapHtml = heatmapContainer ? heatmapContainer.innerHTML : "";

        // Get Dendrogram SVG from DOM
        const dendrogramId = isCustom ? "builder-dendrogram-container" : "portfolio-dendrogram-container";
        const dendrogramContainer = document.getElementById(dendrogramId);
        const dendrogramSvg = dendrogramContainer ? dendrogramContainer.innerHTML : "";

        // Get Sankey SVG from DOM
        const sankeyId = isCustom ? "builder-sankey-container" : "portfolio-sankey-container";
        const sankeyContainer = document.getElementById(sankeyId);
        const sankeySvg = sankeyContainer ? sankeyContainer.innerHTML : "";

        // Create tabular portfolio details at start
        let constituentsRows = "";
        let totalTer = 0;
        let totalYield = 0;
        let total1yRet = 0;
        
        Object.entries(allocations).forEach(([ticker, weight]) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;
            const allocWeightDecimal = weight / 100;
            totalTer += etf.ter * allocWeightDecimal;
            totalYield += etf.yield * allocWeightDecimal;
            const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
            total1yRet += r250 * allocWeightDecimal;
            
            let ret1yText = "-";
            let retColor = "#64748b";
            if (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) {
                retColor = etf.r250 >= 0 ? '#10b981' : '#ef4444';
                ret1yText = `${etf.r250 >= 0 ? '+' : ''}${etf.r250.toFixed(1)}%`;
            }

            constituentsRows += `
                <tr>
                    <td><span style="font-weight:bold; border:1px solid #cbd5e1; padding:2px 6px; border-radius:4px; font-size:10px; background:#f8fafc; color:#334155;">${etf.ticker}</span></td>
                    <td><strong>${etf.name}</strong></td>
                    <td>${etf.assetClass}</td>
                    <td style="color:#7c3aed; font-weight:bold;">${weight}%</td>
                    <td style="color:${retColor}; font-weight:bold;">${ret1yText}</td>
                </tr>
            `;
        });

        const dateStr = new Date().toLocaleDateString("en-ZA", { day: 'numeric', month: 'short', year: 'numeric' });

        const printWindow = window.open("", "_blank", "width=850,height=900");
        printWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>AI Holdings Overlap & Similarity Analyst Report</title>
                <link rel="preconnect" href="https://fonts.googleapis.com">
                <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
                <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap" rel="stylesheet">
                <style>
                    body {
                        font-family: 'Outfit', sans-serif;
                        background: #fff;
                        color: #1e293b;
                        margin: 0;
                        padding: 40px;
                        line-height: 1.5;
                        font-size: 13px;
                        -webkit-print-color-adjust: exact !important;
                        print-color-adjust: exact !important;
                    }
                    
                    .report-header {
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        border-bottom: 2px solid #7c3aed;
                        padding-bottom: 20px;
                        margin-bottom: 30px;
                    }
                    
                    .logo-text h1 {
                        font-size: 24px;
                        font-weight: 800;
                        margin: 0;
                        color: #0f172a;
                    }
                    
                    .logo-text h1 span {
                        color: #7c3aed;
                    }
                    
                    .logo-sub {
                        font-size: 10px;
                        color: #64748b;
                        text-transform: uppercase;
                        letter-spacing: 1px;
                        font-weight: 600;
                    }
                    
                    .report-meta {
                        text-align: right;
                        font-size: 11px;
                        color: #64748b;
                    }
                    
                    .report-title-section {
                        margin-bottom: 24px;
                    }
                    
                    .report-title-section h2 {
                        font-size: 20px;
                        font-weight: 800;
                        margin: 0 0 6px 0;
                        color: #0f172a;
                    }
                    
                    .report-tagline {
                        font-size: 12px;
                        color: #7c3aed;
                        font-weight: 700;
                        text-transform: uppercase;
                    }
                    
                    .section-card {
                        border: 1px solid #e2e8f0;
                        border-radius: 8px;
                        padding: 20px;
                        margin-bottom: 24px;
                        page-break-inside: avoid;
                        background: #f8fafc;
                    }
                    
                    .section-card-title {
                        font-size: 12px;
                        font-weight: 800;
                        text-transform: uppercase;
                        color: #0f172a;
                        border-bottom: 1px solid #e2e8f0;
                        padding-bottom: 8px;
                        margin-bottom: 14px;
                        letter-spacing: 0.5px;
                    }
                    
                    table {
                        width: 100%;
                        border-collapse: collapse;
                        font-size: 11px;
                        margin-bottom: 10px;
                    }
                    
                    th, td {
                        padding: 8px 12px;
                        text-align: left;
                        border-bottom: 1px solid #e2e8f0;
                    }
                    
                    th {
                        background: #f1f5f9;
                        color: #475569;
                        font-weight: 700;
                        text-transform: uppercase;
                    }
                    
                    td {
                        color: #334155;
                    }
                    
                    /* Pearson table styling */
                    .heatmap-table {
                        width: 100%;
                        border-collapse: collapse;
                        margin-top: 10px;
                    }
                    .heatmap-table th {
                        font-size: 9px;
                        color: #475569;
                        text-align: center;
                        padding: 4px;
                    }
                    .heatmap-table td {
                        text-align: center;
                        font-size: 10px;
                        font-weight: bold;
                        padding: 8px 4px;
                        border: 1px solid #e2e8f0;
                        color: #1e293b;
                    }
                    .heatmap-row-label {
                        font-size: 10px;
                        font-weight: bold;
                        color: #475569;
                        text-align: right !important;
                        padding-right: 8px !important;
                    }
                    
                    /* Dendrogram styling */
                    .dendrogram-svg {
                        display: block;
                        margin: 0 auto;
                        max-width: 350px;
                        height: auto;
                    }
                    .dendrogram-line {
                        fill: none;
                        stroke: #7c3aed;
                        stroke-width: 1.5px;
                    }
                    .dendrogram-label {
                        font-size: 9px;
                        font-weight: bold;
                        fill: #475569;
                        font-family: 'Outfit', sans-serif;
                    }
                    .dendrogram-node-circle {
                        fill: #7c3aed;
                    }
                    
                    .print-grid {
                        display: grid;
                        grid-template-columns: 1fr 1fr;
                        gap: 20px;
                    }
                    
                    .page-break {
                        page-break-before: always;
                    }

                    /* Sankey Flow Styles */
                    .sankey-svg {
                        display: block !important;
                        margin: 0 !important;
                        width: 100% !important;
                        min-width: 0 !important;
                        max-width: 100% !important;
                        height: auto !important;
                        max-height: 480px !important;
                        user-select: none;
                    }
                    .sankey-link {
                        fill: none;
                        opacity: 0.35 !important;
                    }
                    .sankey-node {
                        stroke-width: 1.5;
                    }
                    rect.sankey-node-left {
                        fill-opacity: 0.25 !important;
                    }
                    rect.sankey-node-right {
                        fill-opacity: 0.25 !important;
                    }
                    /* Ensure hidden/Other node is visible in print */
                    rect.sankey-node-right[style*="rgba(255, 255, 255,"] ,
                    rect.sankey-node-right[style*="rgba(255,255,255,"] {
                        fill: #f1f5f9 !important;
                        stroke: #cbd5e1 !important;
                        fill-opacity: 1 !important;
                    }
                    .sankey-label {
                        font-family: 'Outfit', sans-serif;
                        fill: #0f172a !important;
                        font-size: 12px;
                        font-weight: 700;
                    }
                    .sankey-label-left {
                        text-anchor: end;
                    }
                    .sankey-label-right {
                        text-anchor: start;
                        font-size: 11px;
                        font-weight: 600;
                    }
                    .sankey-value-sub {
                        fill: #475569 !important;
                        font-weight: 500;
                    }
                    .sankey-value-sub.sankey-label-left {
                        font-size: 10px;
                    }
                    .sankey-value-sub.sankey-label-right {
                        font-size: 9px;
                    }
                    .analytics-interpretation-guide {
                        margin-top: 14px;
                        padding: 12px 14px;
                        background: #f8fafc;
                        border-left: 3px solid #3b82f6;
                        border-radius: 4px;
                        font-size: 11px;
                        line-height: 1.5;
                        color: #475569;
                    }
                    
                    .footer-disclaimer {
                        font-size: 9px;
                        color: #94a3b8;
                        border-top: 1px solid #e2e8f0;
                        padding-top: 15px;
                        margin-top: 30px;
                        text-align: center;
                    }

                    /* AI Result HTML styles in report */
                    .ai-verdict-box {
                        border-radius: 6px;
                        padding: 12px 16px;
                        font-size: 11px;
                        margin-top: 14px;
                        border: 1px solid #e2e8f0;
                        background: #f8fafc;
                        color: #334155;
                    }
                    .ai-verdict-box h5 {
                        margin: 0 0 6px 0;
                        font-size: 12px;
                        font-weight: 800;
                        text-transform: uppercase;
                    }
                    /* Legible high-contrast highlight colors for white print background */
                    .highlight-overlap {
                        color: #b91c1c !important; /* Rich deep red */
                        font-weight: bold;
                    }
                    .highlight-ok {
                        color: #166534 !important; /* Rich deep green */
                        font-weight: bold;
                    }
                    .highlight-info {
                        color: #0369a1 !important; /* Rich deep blue */
                        font-weight: bold;
                    }

                    /* Dynamic high-contrast verdict box colors based on content */
                    .ai-verdict-box:has(.highlight-overlap) {
                        background: #fef2f2 !important;
                        border-color: #fecaca !important;
                        color: #7f1d1d !important;
                    }
                    .ai-verdict-box:has(.highlight-ok) {
                        background: #f0fdf4 !important;
                        border-color: #bbf7d0 !important;
                        color: #14532d !important;
                    }
                    .ai-verdict-box:has(.highlight-info) {
                        background: #f0f9ff !important;
                        border-color: #bae6fd !important;
                        color: #0c4a6e !important;
                    }
                    /* Specific overrides inside verdict box to ensure contrast */
                    .ai-verdict-box .highlight-overlap {
                        color: #991b1b !important;
                    }
                    .ai-verdict-box .highlight-ok {
                        color: #15803d !important;
                    }
                    .ai-verdict-box .highlight-info {
                        color: #0369a1 !important;
                    }
                </style>
            </head>
            <body>
                <!-- --- HEADER --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Generated: <strong>${dateStr}</strong></div>
                        <div>Report Type: <strong>Diversification Audit</strong></div>
                        <div>Base Currency: <strong>ZAR (R)</strong></div>
                    </div>
                </header>
                
                <!-- --- TITLE --- -->
                <div class="report-title-section">
                    <h2>${pName} - Diagnostic Audit</h2>
                    <div class="report-tagline">Diversification, Overlap & Clustering Analysis</div>
                </div>
                
                <!-- --- PORTFOLIO SUMMARY --- -->
                <div class="section-card">
                    <div class="section-card-title">1. Portfolio Constituents & Summary Metrics</div>
                    <div style="display:flex; justify-content:space-between; margin-bottom:15px; font-size:11px; color:#475569;">
                        <div>Aggregated TER: <strong>${totalTer.toFixed(2)}%</strong></div>
                        <div>Aggregated Dividend Yield: <strong>${totalYield.toFixed(2)}%</strong></div>
                        <div>1-Year Return: <strong style="color:${total1yRet >= 0 ? '#10b981' : '#ef4444'}">${total1yRet >= 0 ? '+' : ''}${total1yRet.toFixed(1)}%</strong></div>
                    </div>
                    <table>
                        <thead>
                            <tr>
                                <th>Ticker</th>
                                <th>Fund Name</th>
                                <th>Asset Class</th>
                                <th>Weight</th>
                                <th>1Y Return</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${constituentsRows}
                        </tbody>
                    </table>
                </div>

                <div class="page-break"></div>

                <!-- --- HEADER PAGE 2 --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Portfolio: <strong>${pName}</strong></div>
                    </div>
                </header>

                <!-- --- CORRELATION DIAGRAMS --- -->
                <div class="print-grid">
                    <div class="section-card" style="padding:15px; margin-bottom:0;">
                        <div class="section-card-title">2. Pearson Correlation Heatmap</div>
                        <div style="margin: 10px 0;">
                            ${heatmapHtml}
                        </div>
                    </div>

                    <div class="section-card" style="padding:15px; margin-bottom:0;">
                        <div class="section-card-title">3. Hierarchical Clustering Dendrogram</div>
                        <div style="text-align:center; margin: 15px 0;">
                            ${dendrogramSvg}
                        </div>
                    </div>
                </div>
                
                <div class="page-break"></div>

                <!-- --- HEADER PAGE 3 --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Portfolio: <strong>${pName}</strong></div>
                    </div>
                </header>

                <!-- --- SANKEY FLOW DIAGRAM --- -->
                <div class="section-card">
                    <div class="section-card-title">4. Underlying Asset Holdings Flow (Sankey Diversification)</div>
                    <div class="sankey-print-container" style="text-align:left; margin: 15px 0; overflow: visible;">
                        ${sankeySvg}
                    </div>
                    <div class="analytics-interpretation-guide" style="margin-top: 14px; padding: 12px 14px; background: #f8fafc; border-left: 3px solid #3b82f6; border-radius: 4px; font-size: 11px; line-height: 1.5; color: #475569;">
                        <div style="font-weight: 700; color: #0f172a; margin-bottom: 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.3px; display: flex; align-items: center; gap: 6px;">
                            Understanding the Holdings Flow (Sankey Diagram)
                        </div>
                        This diagram maps the flow of capital from the portfolio level down to the top underlying stock holdings:
                        <ul style="margin: 6px 0 0 16px; padding: 0; display: flex; flex-direction: column; gap: 4px;">
                            <li><strong>Left to Middle (Portfolio to ETFs):</strong> The width of each path represents your target allocation weight for that ETF. A thicker flow indicates a larger capital allocation.</li>
                            <li><strong>Middle to Right (ETFs to Stocks):</strong> Shows the weighted exposure to the ETF's top underlying stock holdings. The flow thickness corresponds to the stock's weight inside the ETF multiplied by the ETF's portfolio allocation.</li>
                            <li><strong>Flow Convergence (Overlap Analysis):</strong> When multiple ETFs hold shares in the same underlying company (e.g., Naspers, FirstRand), their flows merge into a single stock node on the right. This visualizes overlap and helps you identify hidden concentration risks across your portfolio.</li>
                        </ul>
                    </div>
                </div>

                <div class="page-break"></div>

                <!-- --- HEADER PAGE 4 --- -->
                <header class="report-header">
                    <div class="logo-text">
                        <h1>JSE ETF <span>Analyzer</span></h1>
                        <span class="logo-sub">AI Holdings Overlap & Similarity Analyst Suite</span>
                    </div>
                    <div class="report-meta">
                        <div>Portfolio: <strong>${pName}</strong></div>
                    </div>
                </header>

                <!-- --- AI DIAGNOSTICS --- -->
                <div class="section-card">
                    <div class="section-card-title">5. AI Analyst Overlap & Similarity Study</div>
                    <div class="ai-narrative">
                        ${reportContent}
                    </div>
                </div>
                
                <div class="footer-disclaimer">
                    <strong>Disclaimer:</strong> Financial analytics tools are provided for demonstration purposes only. Historical ETF correlations and holding overlap ratios do not guarantee future returns. Always read the Minimum Disclosure Document (MDD) before investing.
                </div>
            </body>
            </html>
        `);
        
        printWindow.document.close();
        printWindow.focus();
        
        setTimeout(() => {
            printWindow.print();
        }, 800);
    }

    // ==========================================
    // === TRANSACTION TRACKER ENGINE ===
    // ==========================================

    // ==========================================
    // === ETF DIVIDEND REGISTRY ENGINE & CRUD ===
    // ==========================================

    const DEFAULT_DIVIDENDS = [
        {
            dividend_id: "sample_div_1",
            ticker: "STXDIV",
            dividend_type: "Final",
            rate_cents: 240.00,
            declaration_date: "2026-05-27",
            last_day_to_trade: "2026-06-16",
            ex_date: "2026-06-17",
            record_date: "2026-06-19",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_2",
            ticker: "CSPROP",
            dividend_type: "Interim",
            rate_cents: 280.00,
            declaration_date: "2026-05-26",
            last_day_to_trade: "2026-06-09",
            ex_date: "2026-06-10",
            record_date: "2026-06-12",
            payment_date: "2026-06-15"
        },
        {
            dividend_id: "sample_div_3",
            ticker: "ETFBND",
            dividend_type: "Final",
            rate_cents: 1150.00,
            declaration_date: "2026-05-26",
            last_day_to_trade: "2026-06-16",
            ex_date: "2026-06-17",
            record_date: "2026-06-19",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_4",
            ticker: "GLODIV",
            dividend_type: "Interim",
            rate_cents: 210.00,
            declaration_date: "2026-04-23",
            last_day_to_trade: "2026-06-02",
            ex_date: "2026-06-03",
            record_date: "2026-06-05",
            payment_date: "2026-06-08"
        },
        {
            dividend_id: "sample_div_5",
            ticker: "STXGOV",
            dividend_type: "Final",
            rate_cents: 3250.00,
            declaration_date: "2026-04-14",
            last_day_to_trade: "2026-05-12",
            ex_date: "2026-05-13",
            record_date: "2026-05-15",
            payment_date: "2026-05-26"
        },
        {
            dividend_id: "sample_div_6",
            ticker: "STX40",
            dividend_type: "Interim",
            rate_cents: 32.45,
            declaration_date: "2026-05-15",
            last_day_to_trade: "2026-06-09",
            ex_date: "2026-06-10",
            record_date: "2026-06-12",
            payment_date: "2026-06-15"
        },
        {
            dividend_id: "sample_div_7",
            ticker: "SYG4IR",
            dividend_type: "Final",
            rate_cents: 8.50,
            declaration_date: "2026-06-02",
            last_day_to_trade: "2026-06-16",
            ex_date: "2026-06-17",
            record_date: "2026-06-19",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_8",
            ticker: "STXPRO",
            dividend_type: "Final",
            rate_cents: 42.10,
            declaration_date: "2026-06-10",
            last_day_to_trade: "2026-06-23",
            ex_date: "2026-06-24",
            record_date: "2026-06-26",
            payment_date: "2026-06-29"
        },
        {
            dividend_id: "sample_div_9",
            ticker: "STXTRA",
            dividend_type: "Interim",
            rate_cents: 68.20,
            declaration_date: "2026-06-08",
            last_day_to_trade: "2026-06-10",
            ex_date: "2026-06-11",
            record_date: "2026-06-12",
            payment_date: "2026-06-15"
        },
        {
            dividend_id: "sample_div_10",
            ticker: "STXWDM",
            dividend_type: "Interim",
            rate_cents: 18.60,
            declaration_date: "2026-06-01",
            last_day_to_trade: "2026-06-12",
            ex_date: "2026-06-15",
            record_date: "2026-06-17",
            payment_date: "2026-06-22"
        },
        {
            dividend_id: "sample_div_11",
            ticker: "FNBT40",
            dividend_type: "Interim",
            rate_cents: 29.50,
            declaration_date: "2026-05-10",
            last_day_to_trade: "2026-05-24",
            ex_date: "2026-05-25",
            record_date: "2026-05-27",
            payment_date: "2026-05-30"
        },
        {
            dividend_id: "sample_div_12",
            ticker: "DIVTRX",
            dividend_type: "Interim",
            rate_cents: 35.80,
            declaration_date: "2026-05-12",
            last_day_to_trade: "2026-05-26",
            ex_date: "2026-05-27",
            record_date: "2026-05-29",
            payment_date: "2026-06-01"
        },
        {
            dividend_id: "sample_div_13",
            ticker: "STANREIT",
            dividend_type: "Final",
            rate_cents: 55.40,
            declaration_date: "2026-05-18",
            last_day_to_trade: "2026-06-01",
            ex_date: "2026-06-02",
            record_date: "2026-06-04",
            payment_date: "2026-06-07"
        },
        {
            dividend_id: "sample_div_14",
            ticker: "STXPRO",
            dividend_type: "Final",
            rate_cents: 44.10,
            declaration_date: "2026-05-22",
            last_day_to_trade: "2026-06-05",
            ex_date: "2026-06-06",
            record_date: "2026-06-08",
            payment_date: "2026-06-11"
        },
        {
            dividend_id: "sample_div_15",
            ticker: "STXGVI",
            dividend_type: "Final",
            rate_cents: 202.50,
            declaration_date: "2026-05-14",
            last_day_to_trade: "2026-05-28",
            ex_date: "2026-05-29",
            record_date: "2026-05-31",
            payment_date: "2026-06-03"
        },
        {
            dividend_id: "sample_div_16",
            ticker: "SYG500",
            dividend_type: "Interim",
            rate_cents: 12.30,
            declaration_date: "2026-05-20",
            last_day_to_trade: "2026-06-02",
            ex_date: "2026-06-03",
            record_date: "2026-06-05",
            payment_date: "2026-06-08"
        },
        {
            dividend_id: "sample_div_17",
            ticker: "CTOP50",
            dividend_type: "Interim",
            rate_cents: 15.20,
            declaration_date: "2026-04-10",
            last_day_to_trade: "2026-04-24",
            ex_date: "2026-04-25",
            record_date: "2026-04-27",
            payment_date: "2026-05-02"
        },
        {
            dividend_id: "sample_div_18",
            ticker: "SYGT40",
            dividend_type: "Interim",
            rate_cents: 18.40,
            declaration_date: "2026-04-15",
            last_day_to_trade: "2026-04-29",
            ex_date: "2026-04-30",
            record_date: "2026-05-02",
            payment_date: "2026-05-08"
        },
        {
            dividend_id: "sample_div_19",
            ticker: "SYGSWX",
            dividend_type: "Interim",
            rate_cents: 14.10,
            declaration_date: "2026-04-12",
            last_day_to_trade: "2026-04-26",
            ex_date: "2026-04-27",
            record_date: "2026-04-29",
            payment_date: "2026-05-05"
        },
        {
            dividend_id: "sample_div_20",
            ticker: "ETFT40",
            dividend_type: "Final",
            rate_cents: 22.50,
            declaration_date: "2026-04-18",
            last_day_to_trade: "2026-05-02",
            ex_date: "2026-05-03",
            record_date: "2026-05-05",
            payment_date: "2026-05-12"
        },
        {
            dividend_id: "sample_div_21",
            ticker: "STXSWX",
            dividend_type: "Final",
            rate_cents: 16.80,
            declaration_date: "2026-04-20",
            last_day_to_trade: "2026-05-04",
            ex_date: "2026-05-05",
            record_date: "2026-05-07",
            payment_date: "2026-05-14"
        }
    ];

    function getCompanyFullName(ticker) {
        const found = etfs.find(e => e.ticker.toUpperCase() === ticker.toUpperCase());
        return found ? found.name : ticker;
    }


    function ensurePricesDataFromHistory() {
        if (!pricesData || pricesData.length === 0) {
            pricesData = [];
            etfs.forEach(etf => {
                if (etf.history && etf.history.length > 0) {
                    const dates = generateTradingDates(etf.history.length);
                    etf.history.forEach((price, idx) => {
                        const parsedDate = new Date(dates[idx]);
                        if (!isNaN(parsedDate.getTime())) {
                            const dateStr = parsedDate.toISOString().split('T')[0];
                            pricesData.push({
                                etf_ticker: etf.ticker,
                                trading_date: dateStr,
                                close_price: price
                            });
                        }
                    });
                }
            });
            console.log(`[sync] Reconstructed pricesData array from local history (${pricesData.length} records).`);
        }
    }

    async function loadDividendRegistry() {
        if (dividendSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etf_dividends')
                    .select('*')
                    .order('payment_date', { ascending: true });

                if (error) throw error;
                dividendRegistry = data || [];
            } catch (err) {
                console.error("Failed to load dividend registry from Supabase:", err);
                showTrackerStatus(`[warning] Failed to load dividend registry from cloud database: ${err.message || err}. Falling back to local storage.`, "error");
                dividendSyncMode = "local";
                loadDividendRegistryLocal();
            }
        } else {
            loadDividendRegistryLocal();
        }
    }

    function loadDividendRegistryLocal() {
        try {
            const stored = localStorage.getItem("etf_dividend_registry");
            if (stored) {
                const parsed = JSON.parse(stored);
                // If stored data is empty or has no entries, repopulate from defaults
                if (parsed && parsed.length > 0) {
                    dividendRegistry = parsed;
                } else {
                    console.log("[info] Dividend registry empty in storage - loading defaults.");
                    dividendRegistry = [...DEFAULT_DIVIDENDS];
                    localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
                }
            } else {
                dividendRegistry = [...DEFAULT_DIVIDENDS];
                localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            }
        } catch (err) {
            console.error("Failed to load local dividend registry:", err);
            dividendRegistry = [...DEFAULT_DIVIDENDS];
        }
    }

    async function saveDividendRegistryEntry(entry) {
        if (dividendSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const dbEntry = {
                    ticker: entry.ticker,
                    dividend_type: entry.dividend_type || 'Final',
                    rate_cents: entry.rate_cents,
                    declaration_date: entry.declaration_date || null,
                    last_day_to_trade: entry.last_day_to_trade,
                    ex_date: entry.ex_date,
                    record_date: entry.record_date || null,
                    payment_date: entry.payment_date
                };
                
                // If it is an update and not a sample or local UUID
                if (entry.dividend_id && !entry.dividend_id.startsWith("local_") && !entry.dividend_id.startsWith("sample_")) {
                    dbEntry.dividend_id = entry.dividend_id;
                }

                const { error } = await supabaseClient
                    .from('etf_dividends')
                    .upsert(dbEntry);

                if (error) throw error;
                showTrackerStatus("[success] Dividend announcement saved to cloud database.", "success");
            } catch (err) {
                console.error("Failed to save dividend to Supabase:", err);
                showTrackerStatus(`[error] Failed to save dividend entry to database: ${err.message || err}. Saving locally instead.`, "error");
                saveDividendRegistryEntryLocal(entry);
            }
        } else {
            saveDividendRegistryEntryLocal(entry);
        }
        await loadDividendRegistry();
        calculateAndRenderTracker();
    }

    function saveDividendRegistryEntryLocal(entry) {
        const idx = dividendRegistry.findIndex(d => d.dividend_id === entry.dividend_id);
        if (idx !== -1) {
            dividendRegistry[idx] = entry;
        } else {
            dividendRegistry.push(entry);
        }
        localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
        showTrackerStatus("[success] Dividend announcement saved locally.", "success");
    }

    async function deleteDividendRegistryEntry(id) {
        if (dividendSyncMode === "supabase" && !id.startsWith("local_") && !id.startsWith("sample_")) {
            try {
                const supabaseClient = getSupabaseClient();
                const { error } = await supabaseClient
                    .from('etf_dividends')
                    .delete()
                    .eq('dividend_id', id);

                if (error) throw error;
                showTrackerStatus("[success] Dividend entry deleted from database.", "success");
            } catch (err) {
                console.error("Failed to delete dividend from Supabase:", err);
                showTrackerStatus(`[error] Failed to delete dividend entry: ${err.message || err}`, "error");
                return;
            }
        } else {
            dividendRegistry = dividendRegistry.filter(d => d.dividend_id !== id);
            localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            showTrackerStatus("[success] Dividend entry deleted locally.", "success");
        }
        await loadDividendRegistry();
        calculateAndRenderTracker();
    }

    function parseMoneywebSens(text) {
        const result = {
            ticker: "",
            dividend_type: "Final",
            rate_cents: null,
            declaration_date: null,
            last_day_to_trade: null,
            ex_date: null,
            record_date: null,
            payment_date: null
        };

        // Detect dividend type from SENS announcement text
        if (/interim/i.test(text)) {
            result.dividend_type = "Interim";
        } else if (/special/i.test(text)) {
            result.dividend_type = "Special";
        } else if (/interest/i.test(text)) {
            result.dividend_type = "Interest";
        }

        const found = etfs.find(e => {
            const t = e.ticker.toUpperCase();
            const regex = new RegExp("\\b" + t + "\\b", "i");
            return regex.test(text);
        });
        
        if (found) {
            result.ticker = found.ticker;
        } else {
            const match = text.match(/(?:JSE [Cc]ode|Share [Cc]ode|JSE [Ss]hare [Cc]ode|Ticker):\s*([A-Z0-9]{3,6})/i);
            if (match) result.ticker = match[1].toUpperCase();
        }

        const centsMatch = text.match(/(?:distribution of|amount of|aggregate distribution of|distribution of aggregate|declaring)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:cents|c)/i) ||
                           text.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:cents per security|cents per share|cents per unit|c per security)/i) ||
                           text.match(/distribution\s+of\s+([0-9]+(?:\.[0-9]+)?)\s+cents/i);
        if (centsMatch) {
            result.rate_cents = parseFloat(centsMatch[1]);
        } else {
            const randMatch = text.match(/R\s*([0-9]+\.[0-9]+)/) || text.match(/([0-9]+\.[0-9]+)\s*Rand/i);
            if (randMatch) {
                result.rate_cents = parseFloat(randMatch[1]) * 100;
            }
        }

        function parseSensDate(dateText) {
            if (!dateText) return null;
            let clean = dateText.replace(/(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|cum|distribution|ex-distribution|record|payment),?/gi, "").trim();
            clean = clean.split(/[(\"\r\n]/)[0].trim();
            const parsed = new Date(clean);
            if (!isNaN(parsed.getTime())) {
                return parsed.toISOString().split('T')[0];
            }
            return null;
        }

        const ldtRegex = /(?:Last day to trade|LDT|Last day to trade "cum" distribution|Last day to trade cum):?\s*([A-Za-z0-9, \"]+)/i;
        const exDateRegex = /(?:Ex-distribution date|Ex-date|Ex-dividend date|Ex-distribution):?\s*([A-Za-z0-9, ]+)/i;
        const recordDateRegex = /(?:Record date|Record):?\s*([A-Za-z0-9, ]+)/i;
        const paymentDateRegex = /(?:Payment date|Pay date|Payment|Payable date):?\s*([A-Za-z0-9, ]+)/i;
        const declDateRegex = /(?:declared a distribution to holders|declared on|declared a dividend on|declaration date):?\s*([A-Za-z0-9, ]+)/i;

        const ldtMatch = text.match(ldtRegex);
        const exMatch = text.match(exDateRegex);
        const recMatch = text.match(recordDateRegex);
        const payMatch = text.match(paymentDateRegex);
        const declMatch = text.match(declDateRegex);

        if (ldtMatch) result.last_day_to_trade = parseSensDate(ldtMatch[1]);
        if (exMatch) result.ex_date = parseSensDate(exMatch[1]);
        if (recMatch) result.record_date = parseSensDate(recMatch[1]);
        if (payMatch) result.payment_date = parseSensDate(payMatch[1]);
        if (declMatch) result.declaration_date = parseSensDate(declMatch[1]);

        if (!result.ex_date && result.last_day_to_trade) {
            const date = new Date(result.last_day_to_trade);
            const day = date.getDay();
            const offset = (day === 5) ? 3 : (day === 6) ? 2 : 1;
            date.setDate(date.getDate() + offset);
            result.ex_date = date.toISOString().split('T')[0];
        }
        if (!result.record_date && result.ex_date) {
            const date = new Date(result.ex_date);
            const day = date.getDay();
            const offset = (day === 5) ? 3 : (day === 6) ? 2 : 1;
            date.setDate(date.getDate() + offset);
            result.record_date = date.toISOString().split('T')[0];
        }
        if (!result.payment_date && result.record_date) {
            const date = new Date(result.record_date);
            const day = date.getDay();
            const offset = (day === 5) ? 3 : (day === 6) ? 2 : 1;
            date.setDate(date.getDate() + offset);
            result.payment_date = date.toISOString().split('T')[0];
        }

        return result;
    }

    function populateDividendFormDropdown() {
        const dropdown = document.getElementById("div-form-ticker");
        if (!dropdown) return;
        dropdown.innerHTML = '<option value="" disabled selected>Select...</option>';
        const sortedEtfs = [...etfs].sort((a,b) => a.ticker.localeCompare(b.ticker));
        sortedEtfs.forEach(etf => {
            const opt = document.createElement("option");
            opt.value = etf.ticker;
            opt.textContent = `${etf.ticker} - ${etf.name}`;
            dropdown.appendChild(opt);
        });
    }

    async function syncDividendRegistryFromModal(isSilent = false) {
        const btnSyncSensModal = document.getElementById("btn-sync-sens-modal");
        let originalHtml = "";
        if (btnSyncSensModal && !isSilent) {
            btnSyncSensModal.disabled = true;
            originalHtml = btnSyncSensModal.innerHTML;
            btnSyncSensModal.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 12px; height: 12px;"></i> Syncing...`;
            if (window.lucide) window.lucide.createIcons();
        }

        try {
            if (!isSilent) {
                console.log("Syncing SENS dividends from local data source...");
            }
            
            // Try the local server proxy first (reads from jse-sens/data.js - always ETF-only)
            let data = null;
            let sourceUsed = "local";
            try {
                const localResponse = await fetch("/api/sens-data");
                if (localResponse.ok) {
                    data = await localResponse.json();
                    if (!isSilent) console.log(`[sync] Loaded ${data.length} ETF SENS records from local database.`);
                }
            } catch (localErr) {
                console.warn("Local SENS endpoint unavailable, trying Modal cloud...", localErr.message);
            }
            
            // Fallback to Modal cloud if local unavailable
            if (!data) {
                sourceUsed = "modal";
                const response = await fetch("https://19dkz67--sens-historical-aggregator.modal.run");
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                data = await response.json();
                if (!isSilent) console.log(`[info] Loaded ${data.length} records from Modal cloud endpoint.`);
            }
            
            let importedCount = 0;
            const activeIds = new Set(dividendRegistry.map(d => d.dividend_id));
            
            // Filter matching ETFs only
            const validTickers = new Set(etfs.map(e => e.ticker.toUpperCase()));
            
            for (const story of data) {
                if (story.dividend && story.companyTicker) {
                    const ticker = story.companyTicker.toUpperCase();
                    if (validTickers.has(ticker)) {
                        const divId = story.id;
                        if (!activeIds.has(divId)) {
                            const entry = {
                                dividend_id: divId,
                                ticker: ticker,
                                dividend_type: story.dividend.type || "Final",
                                rate_cents: parseFloat(story.dividend.amountCents),
                                declaration_date: story.dividend.declarationDate,
                                last_day_to_trade: story.dividend.ldt,
                                ex_date: story.dividend.exDate,
                                record_date: story.dividend.recordDate,
                                payment_date: story.dividend.paymentDate
                            };
                            
                            if (dividendSyncMode === "supabase") {
                                const supabaseClient = getSupabaseClient();
                                const { error } = await supabaseClient
                                    .from('etf_dividends')
                                    .upsert({
                                        dividend_id: entry.dividend_id,
                                        ticker: entry.ticker,
                                        dividend_type: entry.dividend_type,
                                        rate_cents: entry.rate_cents,
                                        declaration_date: entry.declaration_date,
                                        last_day_to_trade: entry.last_day_to_trade,
                                        ex_date: entry.ex_date,
                                        record_date: entry.record_date,
                                        payment_date: entry.payment_date
                                    });
                                if (error) throw error;
                            } else {
                                dividendRegistry.push(entry);
                            }
                            activeIds.add(divId);
                            importedCount++;
                        }
                    }
                }
            }
            
            if (!dividendSyncMode || dividendSyncMode !== "supabase") {
                localStorage.setItem("etf_dividend_registry", JSON.stringify(dividendRegistry));
            }
            
            await loadDividendRegistry();
            calculateAndRenderTracker();
            
            if (!isSilent) {
                if (importedCount > 0) {
                    showTrackerStatus(`[sync] Successfully synced <strong>${importedCount}</strong> new ETF dividend announcements via Modal Serverless!`, "success");
                } else {
                    showTrackerStatus("[success] Synced complete: Local ETF database is already up to date.", "success");
                }
            } else if (importedCount > 0) {
                console.log(`[sync] Auto-synced SENS: Added ${importedCount} new dividend entries.`);
            }
            
        } catch (err) {
            console.error("Modal sync failed:", err);
            if (!isSilent) {
                showTrackerStatus(`[error] Modal sync failed: ${err.message || err}`, "error");
            }
        } finally {
            if (btnSyncSensModal && !isSilent) {
                btnSyncSensModal.disabled = false;
                btnSyncSensModal.innerHTML = originalHtml;
                if (window.lucide) window.lucide.createIcons();
            }
        }
    }

    let activeDividendFilter = "all";
    let divSearchQuery = "";

    function renderDividendRegistry() {
        const tableBody = document.getElementById("div-registry-table-body");
        if (!tableBody) return;
        tableBody.innerHTML = "";

        const anchor = chartAnchorDate || new Date().toISOString().split('T')[0];

        // Update KPI card metrics
        // 1. Highest Declared Payout
        let highestEntry = null;
        if (dividendRegistry.length > 0) {
            highestEntry = dividendRegistry.reduce((max, entry) => 
                (parseFloat(entry.rate_cents) > parseFloat(max.rate_cents)) ? entry : max, 
                dividendRegistry[0]
            );
        }
        const highestValEl = document.getElementById("div-kpi-highest-val");
        const highestSubEl = document.getElementById("div-kpi-highest-sub");
        if (highestValEl && highestSubEl) {
            if (highestEntry) {
                const randAmt = (parseFloat(highestEntry.rate_cents) / 100).toFixed(2);
                highestValEl.textContent = `R ${randAmt}`;
                highestSubEl.textContent = `${getCompanyFullName(highestEntry.ticker)} (${highestEntry.dividend_type || 'Final'} Dividend, Paid ${highestEntry.payment_date})`;
            } else {
                highestValEl.textContent = "R 0.00";
                highestSubEl.textContent = "No declared payouts tracked yet.";
            }
        }

        // 2. Active Trade Windows
        const activeList = dividendRegistry.filter(d => d.last_day_to_trade >= anchor);
        const uniqueActiveTickers = new Set(activeList.map(d => d.ticker));
        const activeValEl = document.getElementById("div-kpi-active-val");
        const activeSubEl = document.getElementById("div-kpi-active-sub");
        if (activeValEl && activeSubEl) {
            const count = uniqueActiveTickers.size;
            activeValEl.textContent = `${count} ${count === 1 ? 'Fund' : 'Funds'}`;
            activeSubEl.textContent = `JSE ETFs currently cum-dividend (LDT yet to pass).`;
        }

        // Apply filters
        let list = dividendRegistry.filter(d => 
            d.ticker.toUpperCase().includes(divSearchQuery.toUpperCase()) ||
            getCompanyFullName(d.ticker).toUpperCase().includes(divSearchQuery.toUpperCase())
        );
        
        if (activeDividendFilter === "upcoming") {
            list = list.filter(d => d.last_day_to_trade > anchor);
        } else if (activeDividendFilter === "closes-today") {
            list = list.filter(d => d.last_day_to_trade === anchor);
        } else if (activeDividendFilter === "paid") {
            list = list.filter(d => d.last_day_to_trade < anchor);
        }

        if (list.length === 0) {
            tableBody.innerHTML = `
                <tr>
                    <td colspan="9" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No announcements found for this filter.
                    </td>
                </tr>
            `;
            return;
        }

        list.sort((a,b) => new Date(b.payment_date) - new Date(a.payment_date));

        list.forEach(d => {
            const row = document.createElement("tr");

            let statusTagHtml = "";
            const ldtDate = new Date(d.last_day_to_trade);
            const anchorDate = new Date(anchor);
            const diffTime = ldtDate - anchorDate;
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays > 0) {
                statusTagHtml = `<span class="div-status-tag upcoming">Upcoming (${diffDays} days left)</span>`;
            } else if (diffDays === 0) {
                statusTagHtml = `<span class="div-status-tag closes-today">Closes Today</span>`;
            } else {
                statusTagHtml = `<span class="div-status-tag paid">Ex-Div / Paid</span>`;
            }

            const randAmt = (parseFloat(d.rate_cents) / 100).toFixed(2);

            row.innerHTML = `
                <td>
                    <div style="display: flex; align-items: center;">
                        <span class="ticker-badge">${d.ticker}</span>
                        <span style="font-weight: 600; color: var(--text-primary);">${getCompanyFullName(d.ticker)}</span>
                    </div>
                </td>
                <td>${d.dividend_type || 'Final'}</td>
                <td>${d.declaration_date || '-'}</td>
                <td><strong>${d.last_day_to_trade}</strong></td>
                <td>${d.record_date || '-'}</td>
                <td>${d.payment_date || '-'}</td>
                <td style="font-weight: 700; color: var(--text-primary);">R ${randAmt}</td>
                <td>${statusTagHtml}</td>
                <td>
                    <button type="button" class="div-delete-btn" data-delete-id="${d.dividend_id}" title="Delete announcement">&times;</button>
                </td>
            `;
            tableBody.appendChild(row);
        });

        tableBody.querySelectorAll(".div-delete-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                const id = e.currentTarget.getAttribute("data-delete-id");
                if (confirm("Are you sure you want to delete this dividend announcement?")) {
                    deleteDividendRegistryEntry(id);
                }
            });
        });
    }

    async function initTrackerSyncMode() {
        populateTrackerTickerDropdown();

        const defaultDate = chartAnchorDate || new Date().toISOString().split('T')[0];
        if (tradeDateInput) tradeDateInput.value = defaultDate;
        if (cashDateInput) cashDateInput.value = defaultDate;

        const savedDrip = localStorage.getItem("tracker_drip_enabled");
        if (savedDrip !== null) {
            dripToggle.checked = (savedDrip === "true");
        }
        dripEnabled = dripToggle.checked;

        ensurePricesDataFromHistory();

        // Default to local sandbox
        trackerSyncMode = "local";

        const hasDb = isDbAvailable();
        if (hasDb && currentUser && !currentUser.id.startsWith("local_")) {
            try {
                const supabaseClient = getSupabaseClient();
                
                const [txRes, ledgerRes, divRes] = await Promise.all([
                    supabaseClient.from('user_transactions').select('*').limit(1),
                    supabaseClient.from('user_cash_ledger').select('*').limit(1),
                    supabaseClient.from('etf_dividends').select('*').limit(1)
                ]);

                if (!txRes.error && !ledgerRes.error) {
                    trackerSyncMode = "supabase";
                    console.log("[sync] Transaction Tracker synced with Supabase cloud database.");
                    
                    if (trackerSyncStatus) {
                        trackerSyncStatus.innerHTML = `
                            <span class="status-indicator synced" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                                <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: var(--accent); display: inline-block; animation: pulse 1.5s infinite;"></span> Cloud Synced (Supabase)
                            </span>
                        `;
                    }
                }
                
                if (!divRes.error) {
                    dividendSyncMode = "supabase";
                    console.log("[sync] ETF Dividend Registry synced with Supabase cloud database.");
                } else {
                    dividendSyncMode = "local";
                    console.log("[warning] ETF Dividend Registry using localStorage (etf_dividends table not queryable).");
                }
            } catch (err) {
                console.warn("Notice: Failed to query Supabase tables. Falling back to local storage.", err);
            }
        }

        if (trackerSyncMode === "local") {
            console.log("[info] Transaction Tracker running in Local Sandbox Mode.");
            if (trackerSyncStatus) {
                trackerSyncStatus.innerHTML = `
                    <span class="status-indicator local" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(245, 158, 11, 0.1); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: #f59e0b; display: inline-block; animation: pulse 1.5s infinite;"></span> Local Sandbox Mode
                    </span>
                `;
            }
        }

        const divSyncStatus = document.getElementById("div-sync-status");
        if (divSyncStatus) {
            if (dividendSyncMode === "supabase") {
                divSyncStatus.innerHTML = `
                    <span class="status-indicator synced" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: var(--accent); display: inline-block; animation: pulse 1.5s infinite;"></span> Cloud Synced (Supabase)
                    </span>
                `;
            } else {
                divSyncStatus.innerHTML = `
                    <span class="status-indicator local" style="font-size: 9px; padding: 2px 8px; border-radius: 50px; background: rgba(245, 158, 11, 0.1); color: #f59e0b; border: 1px solid rgba(245, 158, 11, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 6px;">
                        <span class="pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: #f59e0b; display: inline-block; animation: pulse 1.5s infinite;"></span> Local Sandbox Mode
                    </span>
                `;
            }
        }

        await loadDividendRegistry();
        populateDividendFormDropdown();
        await loadTrackerData();
    }

    function populateTrackerTickerDropdown() {
        if (!tradeTickerSelect) return;
        tradeTickerSelect.innerHTML = "<option value='' disabled selected>Select ETF...</option>";
        
        // Group ETFs by issuer
        const grouped = {};
        etfs.forEach(etf => {
            const issuer = etf.issuer || "Other";
            if (!grouped[issuer]) {
                grouped[issuer] = [];
            }
            grouped[issuer].push(etf);
        });
        
        // Sort issuer names alphabetically
        const sortedIssuers = Object.keys(grouped).sort((a, b) => a.localeCompare(b));
        
        sortedIssuers.forEach(issuer => {
            const optGroup = document.createElement("optgroup");
            optGroup.label = issuer === "10X" ? "10X / CoreShares" : issuer;
            
            // Sort ETFs within the group by ticker
            const groupEtfs = grouped[issuer].sort((a, b) => a.ticker.localeCompare(b.ticker));
            
            groupEtfs.forEach(etf => {
                const opt = document.createElement("option");
                opt.value = etf.ticker;
                opt.textContent = `${etf.ticker} - ${etf.name}`;
                optGroup.appendChild(opt);
            });
            
            tradeTickerSelect.appendChild(optGroup);
        });
    }

    async function loadTrackerData() {
        if (!currentUser) {
            trackerTransactions = [];
            trackerCashLedger = [];
            calculateAndRenderTracker();
            return;
        }

        if (trackerSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const [txRes, ledgerRes] = await Promise.all([
                    supabaseClient.from('user_transactions').select('*').eq('user_id', currentUser.id).order('trade_date', { ascending: true }),
                    supabaseClient.from('user_cash_ledger').select('*').eq('user_id', currentUser.id).order('entry_date', { ascending: true })
                ]);
                
                if (txRes.error) throw txRes.error;
                if (ledgerRes.error) throw ledgerRes.error;

                trackerTransactions = txRes.data || [];
                trackerCashLedger = ledgerRes.data || [];

                // Lazy-load history for any tickers in Supabase transactions that aren't loaded yet
                const missingTickers = Array.from(new Set(trackerTransactions.map(tx => tx.ticker)))
                    .filter(ticker => {
                        const etf = etfs.find(e => e.ticker === ticker);
                        return etf && etf.needsDbHistoryFetch;
                    });
                if (missingTickers.length > 0) {
                    await Promise.all(missingTickers.map(t => ensureEtfHistoryLoaded(t)));
                }
            } catch (err) {
                console.error("Failed to load tracker data from Supabase:", err);
                alert("Failed to sync with cloud. Falling back to local cache.");
                loadTrackerDataLocal();
            }
        } else {
            loadTrackerDataLocal();
        }

        calculateAndRenderTracker();
    }

    function loadTrackerDataLocal() {
        try {
            const userId = currentUser ? currentUser.id : "anonymous";
            const txs = localStorage.getItem("tracker_transactions_" + userId);
            const cash = localStorage.getItem("tracker_cash_ledger_" + userId);
            trackerTransactions = txs ? JSON.parse(txs) : [];
            trackerCashLedger = cash ? JSON.parse(cash) : [];
        } catch (e) {
            console.error("Failed to read local tracker storage:", e);
            trackerTransactions = [];
            trackerCashLedger = [];
        }
    }

    async function saveTrackerTransaction(tx) {
        if (!currentUser) return false;

        if (trackerSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                tx.user_id = currentUser.id;
                const { error } = await supabaseClient.from('user_transactions').insert(tx);
                if (error) throw error;
            } catch (err) {
                console.error("Failed to save transaction to Supabase:", err);
                showTrackerStatus(`[error] Cloud write failed! Transaction was not synced to Supabase. Error: ${err.message || err}`, "error");
                return false;
            }
        }
        
        if (trackerSyncMode === "local") {
            const userId = currentUser.id;
            tx.transaction_id = tx.transaction_id || genLocalId();
            trackerTransactions.push(tx);
            trackerTransactions.sort((a,b) => new Date(a.trade_date) - new Date(b.trade_date));
            localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        }
        await loadTrackerData();
        return true;
    }

    async function saveTrackerCashEntry(entry) {
        if (!currentUser) return false;

        if (trackerSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                entry.user_id = currentUser.id;
                const { error } = await supabaseClient.from('user_cash_ledger').insert(entry);
                if (error) throw error;
            } catch (err) {
                console.error("Failed to save cash entry to Supabase:", err);
                showTrackerStatus(`[error] Cloud write failed! Cash event was not synced to Supabase. Error: ${err.message || err}`, "error");
                return false;
            }
        }

        if (trackerSyncMode === "local") {
            const userId = currentUser.id;
            entry.ledger_id = entry.ledger_id || genLocalId();
            trackerCashLedger.push(entry);
            trackerCashLedger.sort((a,b) => new Date(a.entry_date) - new Date(b.entry_date));
            localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));
        }
        await loadTrackerData();
        return true;
    }

    async function deleteTrackerTransaction(id) {
        if (!currentUser) return;

        if (trackerSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const { error } = await supabaseClient.from('user_transactions').delete().eq('transaction_id', id);
                if (error) throw error;
            } catch (err) {
                console.error("Failed to delete transaction from Supabase:", err);
                showTrackerStatus(`[error] Failed to delete transaction from cloud database. Error: ${err.message || err}`, "error");
                return;
            }
        } else {
            const userId = currentUser.id;
            trackerTransactions = trackerTransactions.filter(t => t.transaction_id !== id);
            localStorage.setItem("tracker_transactions_" + userId, JSON.stringify(trackerTransactions));
        }
        await loadTrackerData();
    }

    async function deleteTrackerCashEntry(id) {
        if (!currentUser) return;

        if (trackerSyncMode === "supabase") {
            try {
                const supabaseClient = getSupabaseClient();
                const { error } = await supabaseClient.from('user_cash_ledger').delete().eq('ledger_id', id);
                if (error) throw error;
            } catch (err) {
                console.error("Failed to delete cash entry from Supabase:", err);
                showTrackerStatus(`[error] Failed to delete cash record from cloud database. Error: ${err.message || err}`, "error");
                return;
            }
        } else {
            const userId = currentUser.id;
            trackerCashLedger = trackerCashLedger.filter(c => c.ledger_id !== id);
            localStorage.setItem("tracker_cash_ledger_" + userId, JSON.stringify(trackerCashLedger));
        }
        await loadTrackerData();
    }

    function genLocalId() {
        return 'local_' + Math.random().toString(36).substr(2, 9);
    }

    function calculateAndRenderTracker() {
        dripEnabled = dripToggle.checked;
        localStorage.setItem("tracker_drip_enabled", dripEnabled);

        const txs = [...trackerTransactions].sort((a, b) => new Date(a.trade_date) - new Date(b.trade_date));
        const cashLogs = [...trackerCashLedger].sort((a, b) => new Date(a.entry_date) - new Date(b.entry_date));

        let initialCash = 0;
        cashLogs.forEach(c => {
            const val = parseFloat(c.amount);
            if (c.type === 'DEPOSIT') {
                initialCash += val;
            } else {
                initialCash -= val;
            }
        });

        const holdings = {};
        let totalRealizedPl = 0;
        let cashSpentOnBuys = 0;
        let cashEarnedFromSells = 0;
        let totalBrokerageFees = 0;

        txs.forEach(t => {
            const ticker = t.ticker;
            const type = t.type;
            const qty = parseFloat(t.quantity);
            const price = parseFloat(t.price_per_share);
            const fees = parseFloat(t.brokerage_fees || 0);

            totalBrokerageFees += fees;

            if (!holdings[ticker]) {
                holdings[ticker] = { qty: 0, avgPrice: 0, totalCost: 0 };
            }

            const h = holdings[ticker];

            if (type === 'BUY') {
                const costBasis = (qty * price) + fees;
                cashSpentOnBuys += costBasis;

                h.qty += qty;
                h.totalCost += qty * price; // Raw purchase cost (excluding fees) to base unrealized profit on asset price differences
                h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
            } else if (type === 'SELL') {
                const revenue = (qty * price) - fees;
                cashEarnedFromSells += revenue;

                const currentAvgCost = h.avgPrice;
                const costOfPositionSold = qty * currentAvgCost;
                
                const pnl = revenue - costOfPositionSold;
                totalRealizedPl += pnl;

                h.qty -= qty;
                if (h.qty < 0.0001) {
                    h.qty = 0;
                    h.totalCost = 0;
                    h.avgPrice = 0;
                } else {
                    h.totalCost = h.qty * currentAvgCost;
                }
            }
        });

        let totalDividends = 0;
        const simulatedDividends = [];

        // Ensure we have rebuilt pricesData from local histories if running locally
        ensurePricesDataFromHistory();

        // 1. Gather all registered dividends
        const activeDividends = [...dividendRegistry];
        // Sort chronologically by payment date
        activeDividends.sort((a, b) => new Date(a.payment_date) - new Date(b.payment_date));

        // Keep a running tracker of DRIP reinvestment shares per ticker
        const dripShares = {}; // ticker -> cumulative reinvested shares

        activeDividends.forEach(div => {
            const ticker = div.ticker;
            const ldt = div.last_day_to_trade;
            const payDate = div.payment_date;
            const rate = parseFloat(div.rate_cents) / 100; // convert cents to ZAR

            // Calculate shares held on LDT from transactions
            let sharesHeldOnLdt = 0;
            txs.forEach(tx => {
                if (tx.ticker === ticker && tx.trade_date <= ldt) {
                    if (tx.type === 'BUY') {
                        sharesHeldOnLdt += parseFloat(tx.quantity);
                    } else if (tx.type === 'SELL') {
                        sharesHeldOnLdt -= parseFloat(tx.quantity);
                    }
                }
            });

            // Add any reinvested shares from prior dividends paid before or on LDT
            if (dripShares[ticker]) {
                sharesHeldOnLdt += dripShares[ticker];
            }

            if (sharesHeldOnLdt > 0.0001) {
                const payoutVal = sharesHeldOnLdt * rate;
                totalDividends += payoutVal;

                // Look up close price on payment date for reinvestment
                const tickerPrices = pricesData.filter(p => p.etf_ticker === ticker);
                let closePrice = 0;
                if (tickerPrices.length > 0) {
                    const exactPrice = tickerPrices.find(p => p.trading_date === payDate);
                    if (exactPrice) {
                        closePrice = parseFloat(exactPrice.close_price);
                    } else {
                        const priorPrices = tickerPrices
                            .filter(p => p.trading_date <= payDate)
                            .sort((a, b) => new Date(b.trading_date) - new Date(a.trading_date));
                        if (priorPrices.length > 0) {
                            closePrice = parseFloat(priorPrices[0].close_price);
                        } else {
                            closePrice = parseFloat(tickerPrices[0].close_price);
                        }
                    }
                } else {
                    const etf = etfs.find(e => e.ticker === ticker);
                    if (etf && etf.history && etf.history.length > 0) {
                        closePrice = etf.history[etf.history.length - 1];
                    } else {
                        closePrice = 100.0;
                    }
                }

                let reinvestedShares = 0;
                if (dripEnabled && closePrice > 0) {
                    reinvestedShares = payoutVal / closePrice;
                    dripShares[ticker] = (dripShares[ticker] || 0) + reinvestedShares;
                }

                simulatedDividends.push({
                    date: payDate,
                    ticker: ticker,
                    sharesHeld: sharesHeldOnLdt,
                    divRate: rate,
                    amount: payoutVal,
                    closePrice: closePrice,
                    drip: dripEnabled,
                    reinvestedShares: reinvestedShares
                });
            }
        });

        simulatedDividends.sort((a,b) => new Date(a.date) - new Date(b.date));

        if (dripEnabled) {
            simulatedDividends.forEach(div => {
                const h = holdings[div.ticker];
                if (h && h.qty > 0) {
                    h.qty += div.reinvestedShares;
                    h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
                }
            });
        }

        let totalBookValue = 0;
        let totalMarketValue = 0;
        let totalCurrentSharesHeld = 0;

        Object.keys(holdings).forEach(ticker => {
            const h = holdings[ticker];
            if (h.qty <= 0) return;

            totalCurrentSharesHeld += h.qty;
            totalBookValue += h.totalCost;

            const etf = etfs.find(e => e.ticker === ticker);
            let currentPrice = 0;
            if (etf && etf.history && etf.history.length > 0) {
                currentPrice = etf.history[etf.history.length - 1];
            }
            totalMarketValue += h.qty * currentPrice;
        });

        let cashDividendsGained = 0;
        if (!dripEnabled) {
            cashDividendsGained = totalDividends;
        }
        const finalCashBalance = initialCash - cashSpentOnBuys + cashEarnedFromSells + cashDividendsGained;
        currentCashBalance = finalCashBalance;
        const totalAssetsValue = totalMarketValue + finalCashBalance;

        const totalUnrealizedPlVal = totalMarketValue - totalBookValue;
        const totalUnrealizedPlPct = totalBookValue > 0 ? (totalUnrealizedPlVal / totalBookValue * 100) : 0;

        trPortfolioVal.textContent = formatZar(totalMarketValue);
        trPortfolioSub.textContent = `${totalCurrentSharesHeld.toLocaleString(undefined, {maximumFractionDigits:2})} shares held`;
        trCashBal.textContent = formatZar(finalCashBalance);
        trTotalAssets.textContent = formatZar(totalAssetsValue);
        trBookVal.textContent = formatZar(totalBookValue);
        trBookSub.textContent = `Cost basis of open assets`;

        const unrealizedSign = totalUnrealizedPlVal >= 0 ? "+" : "";
        trUnrealizedPl.textContent = `${unrealizedSign}${formatZar(totalUnrealizedPlVal)} (${unrealizedSign}${totalUnrealizedPlPct.toFixed(2)}%)`;
        trUnrealizedPl.className = `kpi-value ${totalUnrealizedPlVal >= 0 ? 'pos-change' : 'neg-change'}`;

        const plCard = document.querySelector(".kpi-unrealized-pl");
        if (plCard) {
            plCard.classList.remove("profit-glow", "loss-glow");
            if (totalUnrealizedPlVal > 0) {
                plCard.classList.add("profit-glow");
            } else if (totalUnrealizedPlVal < 0) {
                plCard.classList.add("loss-glow");
            }
        }

        const realizedSign = totalRealizedPl >= 0 ? "+" : "";
        trRealizedPl.textContent = `${realizedSign}${formatZar(totalRealizedPl)}`;
        trRealizedPl.className = `kpi-value ${totalRealizedPl >= 0 ? 'pos-change' : 'neg-change'}`;

        trDividendsVal.textContent = formatZar(totalDividends);
        const dripReinvestedPct = dripEnabled ? 100 : 0;
        trDividendsSub.textContent = `${dripReinvestedPct}% DRIP reinvested`;

        renderHoldingsTable(holdings);
        renderTradesTable(txs, simulatedDividends);
        renderCashTable(cashLogs);
    }

    function formatZar(val) {
        return "R" + val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function showTrackerStatus(message, statusType = 'info') {
        const statusArea = document.getElementById("tracker-status-message-area");
        const statusText = document.getElementById("tracker-status-text");
        const statusIcon = document.getElementById("tracker-status-icon");

        if (!statusArea || !statusText || !statusIcon) return;

        statusText.innerHTML = message;
        statusArea.classList.remove("hide");

        if (statusType === 'success') {
            statusArea.style.background = "rgba(16, 185, 129, 0.08)";
            statusArea.style.borderColor = "rgba(16, 185, 129, 0.3)";
            statusArea.style.color = "#34d399";
            statusIcon.setAttribute("data-lucide", "check-circle");
        } else if (statusType === 'error') {
            statusArea.style.background = "rgba(239, 68, 68, 0.08)";
            statusArea.style.borderColor = "rgba(239, 68, 68, 0.3)";
            statusArea.style.color = "#f87171";
            statusIcon.setAttribute("data-lucide", "alert-triangle");
        } else {
            statusArea.style.background = "rgba(0, 242, 254, 0.05)";
            statusArea.style.borderColor = "rgba(0, 242, 254, 0.2)";
            statusArea.style.color = "var(--accent)";
            statusIcon.setAttribute("data-lucide", "info");
        }

        if (window.lucide) window.lucide.createIcons();
    }

    function renderHoldingsTable(holdings) {
        if (!holdingsTableBody) return;
        holdingsTableBody.innerHTML = "";

        const tickers = Object.keys(holdings).filter(t => holdings[t].qty > 0);

        if (tickers.length === 0) {
            holdingsTableBody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No open holdings. Log a BUY trade above to populate.
                    </td>
                </tr>
            `;
            return;
        }

        tickers.forEach(ticker => {
            const h = holdings[ticker];
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return;

            let currentPrice = 0;
            if (etf.history && etf.history.length > 0) {
                currentPrice = etf.history[etf.history.length - 1];
            }

            const bookValue = h.totalCost;
            const marketValue = h.qty * currentPrice;
            const unrealizedPnlVal = marketValue - bookValue;
            const unrealizedPnlPct = bookValue > 0 ? (unrealizedPnlVal / bookValue * 100) : 0;
            
            const pnlSign = unrealizedPnlVal >= 0 ? "+" : "";
            const pnlClass = unrealizedPnlVal >= 0 ? "pos-change" : "neg-change";

            const row = document.createElement("tr");
            row.style.borderBottom = "1px solid rgba(255, 255, 255, 0.03)";
            row.innerHTML = `
                <td style="padding: 8px 10px; font-weight: 700; color: var(--accent);">${ticker}</td>
                <td style="padding: 8px 10px; color: var(--text-secondary);">${etf.name}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${h.qty.toLocaleString(undefined, {maximumFractionDigits: 4})}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${formatZar(h.avgPrice)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${formatZar(currentPrice)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-secondary);">${formatZar(bookValue)}</td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight: 600;">${formatZar(marketValue)}</td>
                <td style="padding: 8px 10px; text-align: right; font-weight: 700;" class="${pnlClass}">${pnlSign}${formatZar(unrealizedPnlVal)} (${pnlSign}${unrealizedPnlPct.toFixed(2)}%)</td>
            `;
            holdingsTableBody.appendChild(row);
        });
    }

    function renderTradesTable(txs, simulatedDivs = []) {
        if (!tradesTableBody) return;
        tradesTableBody.innerHTML = "";

        // Build a unified event list: real trades + DRIP reinvestment entries
        const allEvents = [];

        // Add real BUY / SELL transactions
        txs.forEach(t => {
            allEvents.push({
                _type: 'trade',
                date: t.trade_date,
                ticker: t.ticker,
                type: t.type,
                quantity: parseFloat(t.quantity),
                price: parseFloat(t.price_per_share),
                fees: parseFloat(t.brokerage_fees || 0),
                transaction_id: t.transaction_id
            });
        });

        // Add DRIP reinvestment entries (only when DRIP was active and shares were reinvested)
        simulatedDivs.forEach(d => {
            if (d.drip && d.reinvestedShares > 0.00001) {
                allEvents.push({
                    _type: 'drip',
                    date: d.date,
                    ticker: d.ticker,
                    type: 'DRIP',
                    quantity: d.reinvestedShares,
                    price: d.closePrice || 0,
                    dividendAmount: d.amount,
                    sharesHeld: d.sharesHeld,
                    divRate: d.divRate,
                    fees: 0
                });
            }
        });

        if (allEvents.length === 0) {
            tradesTableBody.innerHTML = `
                <tr>
                    <td colspan="8" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No trade history logged.
                    </td>
                </tr>
            `;
            return;
        }

        // Sort newest first
        allEvents.sort((a, b) => new Date(b.date) - new Date(a.date));

        allEvents.forEach(t => {
            const row = document.createElement("tr");
            row.style.borderBottom = "1px solid rgba(255, 255, 255, 0.03)";

            if (t._type === 'drip') {
                // -- DRIP reinvestment row ------------------------------------------
                // Quantity  = shares held on LDT (qualifying shares)
                // Price col = dividend rate per share from the registry
                // "Fees"col = reinvested shares count (new units acquired via DRIP)
                // Total     = sharesHeld * divRate  (= total dividend payout)
                const totalValue = t.dividendAmount; // sharesHeld * divRate
                const reinvestPrice = t.price > 0 ? formatZar(t.price) : 'est.';
                row.style.background = 'rgba(0, 242, 254, 0.025)';
                row.innerHTML = `
                    <td style="padding: 8px 10px; color: var(--text-secondary);">${t.date}</td>
                    <td style="padding: 8px 10px; font-weight: 700; color: var(--accent);">${t.ticker}</td>
                    <td style="padding: 8px 10px;">
                        <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(0,242,254,0.35); background:rgba(0,242,254,0.1); color:var(--accent); display:inline-flex; align-items:center; gap:4px;">
                            <svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'><polyline points='23 4 23 10 17 10'/><polyline points='1 20 1 14 7 14'/><path d='M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15'/></svg>
                            DRIP
                        </span>
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight:700;"
                        title="Total ${t.ticker} shares held on Last Day to Trade - these units qualified for the dividend">
                        ${t.sharesHeld.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:4})}
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: #f59e0b; font-weight:700;"
                        title="Dividend rate per share as declared in the ETF Dividend Registry">
                        ${formatZar(t.divRate)}
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--accent); font-size:9px; font-weight:600;"
                        title="New shares reinvested via DRIP at ${reinvestPrice}/share">
                        +${t.quantity.toLocaleString(undefined, {minimumFractionDigits:4, maximumFractionDigits:6})} units
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: #f59e0b; font-weight: 700;"
                        title="${t.sharesHeld.toLocaleString(undefined,{maximumFractionDigits:2})} shares * R${t.divRate.toFixed(4)}/share = total dividend payout">
                        ${formatZar(totalValue)}
                    </td>
                    <td style="padding: 8px 10px; text-align: center; color: var(--text-muted); font-size:9px; font-style:italic;">Auto</td>
                `;
            } else {
                // -- Regular BUY / SELL row -----------------------------------------
                const totalValue = t.type === 'BUY' ? (t.quantity * t.price + t.fees) : (t.quantity * t.price - t.fees);
                row.innerHTML = `
                    <td style="padding: 8px 10px; color: var(--text-secondary);">${t.date}</td>
                    <td style="padding: 8px 10px; font-weight: 700; color: var(--text-primary);">${t.ticker}</td>
                    <td style="padding: 8px 10px;">
                        <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid; ${t.type === 'BUY' ? 'background:rgba(16,185,129,0.1); color:#10b981; border-color:rgba(16,185,129,0.2);' : 'background:rgba(239,68,68,0.1); color:#ef4444; border-color:rgba(239,68,68,0.2);'}">${t.type}</span>
                    </td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${t.quantity.toLocaleString(undefined, {maximumFractionDigits: 4})}</td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary);">${formatZar(t.price)}</td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-secondary);">${formatZar(t.fees)}</td>
                    <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight: 600;">${formatZar(totalValue)}</td>
                    <td style="padding: 8px 10px; text-align: center;">
                        <button class="tr-remove-row-btn" data-id="${t.transaction_id}">
                            <i data-lucide="trash-2" style="width: 10px; height: 10px;"></i> Delete
                        </button>
                    </td>
                `;

                row.querySelector(".tr-remove-row-btn").addEventListener("click", () => {
                    if (confirm(`Are you sure you want to delete this ${t.type} transaction for ${t.ticker}?`)) {
                        deleteTrackerTransaction(t.transaction_id);
                    }
                });
            }

            tradesTableBody.appendChild(row);
        });

        lucide.createIcons();
    }

    function renderCashTable(cashLogs) {
        if (!cashTableBody) return;
        cashTableBody.innerHTML = "";

        if (cashLogs.length === 0) {
            cashTableBody.innerHTML = `
                <tr>
                    <td colspan="4" style="text-align: center; color: var(--text-muted); padding: 20px;">
                        No cash transactions recorded. Deposit cash to begin!
                    </td>
                </tr>
            `;
            return;
        }

        const reversedCash = [...cashLogs].reverse();

        reversedCash.forEach(c => {
            const amount = parseFloat(c.amount);

            const row = document.createElement("tr");
            row.style.borderBottom = "1px solid rgba(255, 255, 255, 0.03)";
            row.innerHTML = `
                <td style="padding: 8px 10px; color: var(--text-secondary);">${c.entry_date}</td>
                <td style="padding: 8px 10px;">
                    <span style="font-size: 8px; font-weight: 800; padding: 2px 6px; border-radius: 4px; border: 1px solid; ${c.type === 'DEPOSIT' ? 'background:rgba(16,185,129,0.1); color:#10b981; border-color:rgba(16,185,129,0.2);' : 'background:rgba(239,68,68,0.1); color:#ef4444; border-color:rgba(239,68,68,0.2);'}">${c.type}</span>
                </td>
                <td style="padding: 8px 10px; text-align: right; color: var(--text-primary); font-weight: 600;">${formatZar(amount)}</td>
                <td style="padding: 8px 10px; text-align: center;">
                    <button class="tr-remove-row-btn" data-id="${c.ledger_id}">
                        <i data-lucide="trash-2" style="width: 10px; height: 10px;"></i> Delete
                    </button>
                </td>
            `;

            row.querySelector(".tr-remove-row-btn").addEventListener("click", () => {
                if (confirm(`Are you sure you want to delete this ${c.type} entry of ${formatZar(amount)}?`)) {
                    deleteTrackerCashEntry(c.ledger_id);
                }
            });

            cashTableBody.appendChild(row);
        });
        lucide.createIcons();
    }



    async function handleAutoFetchPrice(isManual = false) {
        const ticker = tradeTickerSelect.value;
        const dateStr = tradeDateInput.value;

        if (!ticker || !dateStr) {
            if (isManual) {
                showTrackerStatus("[warning] Please select an ETF and enter a trade date first.", "error");
            }
            return;
        }

        autoFetchPriceBtn.disabled = true;
        const originalText = autoFetchPriceBtn.innerHTML;
        autoFetchPriceBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width:10px; height:10px;"></i> Fetching...`;
        lucide.createIcons();

        try {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) throw new Error("ETF not found in catalog");

            let price = null;
            
            if (isDbAvailable()) {
                const supabaseClient = getSupabaseClient();
                const { data, error } = await supabaseClient
                    .from('etf_price_history')
                    .select('close_price')
                    .eq('etf_ticker', ticker)
                    .eq('trading_date', dateStr)
                    .maybeSingle();

                if (!error && data) {
                    price = parseFloat(data.close_price);
                }
            }

            if (price === null && etf.history && etf.history.length > 0) {
                const anchorDate = new Date(chartAnchorDate);
                const queryDate = new Date(dateStr);
                
                const diffTime = anchorDate - queryDate;
                const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));
                const tradingDaysOffset = Math.round(diffDays * 5 / 7);

                if (tradingDaysOffset >= 0 && tradingDaysOffset < etf.history.length) {
                    price = etf.history[etf.history.length - 1 - tradingDaysOffset];
                } else {
                    price = etf.history[etf.history.length - 1];
                }
            }

            if (price !== null) {
                tradePriceInput.value = price.toFixed(2);
                console.log(`Fetched price for ${ticker} on ${dateStr}: R${price}`);
                // Clear any previous error message if price fetching succeeded
                const statusArea = document.getElementById("tracker-status-message-area");
                if (statusArea && !statusArea.classList.contains("hide")) {
                    statusArea.classList.add("hide");
                }
            } else {
                showTrackerStatus(`[warning] Could not retrieve price for <strong>${ticker}</strong> on ${dateStr}. Please enter the share price manually.`, "error");
            }
        } catch (err) {
            console.error("Auto fetch price failed:", err);
            showTrackerStatus(`[warning] Error fetching price for <strong>${ticker}</strong> on ${dateStr}. Please enter manually.`, "error");
        } finally {
            autoFetchPriceBtn.disabled = false;
            autoFetchPriceBtn.innerHTML = originalText;
            lucide.createIcons();
        }
    }

    // --- USER LOGIN, SIGNUP, AND SESSION MANAGEMENT ---
    const authModal = document.getElementById("auth-modal");
    const btnCloseAuth = document.getElementById("btn-close-auth");
    const btnAuthAction = document.getElementById("btn-auth-action");
    const btnLockLogin = document.getElementById("btn-lock-login");
    const userBadge = document.getElementById("user-badge");
    const userEmailText = document.getElementById("user-email");
    const tabLogin = document.getElementById("tab-login");
    const tabRegister = document.getElementById("tab-register");
    const formLogin = document.getElementById("form-login");
    const formRegister = document.getElementById("form-register");
    const authStatusMessage = document.getElementById("auth-status-message");
    const trackerLockOverlay = document.getElementById("tracker-lock-overlay");
    const trackerBodyWrapper = document.getElementById("tracker-body-wrapper");

    async function initAuth() {
        // 1. Check if Supabase client has a cached auth session
        const hasDb = isDbAvailable();
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                const { data: { session } } = await supabaseClient.auth.getSession();
                if (session && session.user) {
                    currentUser = session.user;
                }
            } catch (e) {
                console.warn("Supabase Auth session check failed:", e);
            }
        }

        // 2. Fallback to localStorage session
        if (!currentUser) {
            const localUser = localStorage.getItem("auth_current_user");
            if (localUser) {
                try {
                    currentUser = JSON.parse(localUser);
                } catch (e) {
                    localStorage.removeItem("auth_current_user");
                }
            }
        }

        updateAuthUI();
        
        // Listen for Supabase auth state changes if connected
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                supabaseClient.auth.onAuthStateChange((event, session) => {
                    if (session && session.user) {
                        currentUser = session.user;
                        localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                    } else if (event === "SIGNED_OUT") {
                        currentUser = null;
                        localStorage.removeItem("auth_current_user");
                    }
                    updateAuthUI();
                    loadTrackerData();
                });
            } catch (e) {
                console.debug('[auth] Supabase auth state listener registration failed:', e);
            }
        }
    }

    function updateAuthUI() {
        if (currentUser) {
            if (userBadge) {
                userBadge.classList.remove("hide");
                if (userEmailText) userEmailText.textContent = currentUser.email;
            }
            if (btnAuthAction) {
                btnAuthAction.textContent = "Log Out";
                btnAuthAction.style.background = "rgba(239, 68, 68, 0.1)";
                btnAuthAction.style.color = "#ef4444";
                btnAuthAction.style.borderColor = "rgba(239, 68, 68, 0.3)";
            }
            if (trackerLockOverlay) trackerLockOverlay.classList.add("hide");
            if (trackerBodyWrapper) trackerBodyWrapper.classList.remove("hide");
        } else {
            if (userBadge) userBadge.classList.add("hide");
            if (btnAuthAction) {
                btnAuthAction.textContent = "Log In";
                btnAuthAction.style.background = "rgba(0, 242, 254, 0.1)";
                btnAuthAction.style.color = "var(--accent)";
                btnAuthAction.style.borderColor = "rgba(0, 242, 254, 0.3)";
            }
            if (trackerLockOverlay) trackerLockOverlay.classList.remove("hide");
            if (trackerBodyWrapper) trackerBodyWrapper.classList.add("hide");
        }
        if (window.lucide) window.lucide.createIcons();
    }

    if (btnCloseAuth) {
        btnCloseAuth.addEventListener("click", () => {
            if (authModal) authModal.classList.add("hide");
            clearAuthStatus();
        });
    }

    if (tabLogin && tabRegister) {
        tabLogin.addEventListener("click", () => {
            tabLogin.classList.add("active");
            tabRegister.classList.remove("active");
            formLogin.classList.remove("hide");
            formRegister.classList.add("hide");
            clearAuthStatus();
        });
        tabRegister.addEventListener("click", () => {
            tabRegister.classList.add("active");
            tabLogin.classList.remove("active");
            formRegister.classList.remove("hide");
            formLogin.classList.add("hide");
            clearAuthStatus();
        });
    }

    function clearAuthStatus() {
        if (authStatusMessage) {
            authStatusMessage.className = "auth-status hide";
            authStatusMessage.textContent = "";
        }
    }

    function showAuthStatus(message, type) {
        if (authStatusMessage) {
            authStatusMessage.className = `auth-status ${type}`;
            authStatusMessage.textContent = message;
            authStatusMessage.classList.remove("hide");
        }
    }

    function openAuthModal(tab = "login") {
        if (!authModal) return;
        authModal.classList.remove("hide");
        if (tab === "register") {
            if (tabRegister) tabRegister.click();
        } else {
            if (tabLogin) tabLogin.click();
        }
    }

    if (btnAuthAction) {
        btnAuthAction.addEventListener("click", async () => {
            if (currentUser) {
                // Log Out
                currentUser = null;
                trackerSyncMode = "local";
                localStorage.removeItem("auth_current_user");
                
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        await supabaseClient.auth.signOut();
                    } catch (e) {
                        console.debug('[auth] Supabase signOut error (session may have already expired):', e);
                    }
                }
                
                // Redirect back to index.html on logout
                window.location.href = "index.html";
            } else {
                openAuthModal("login");
            }
        });
    }

    if (btnLockLogin) {
        btnLockLogin.addEventListener("click", () => {
            openAuthModal("login");
        });
    }

    // Login Submission Handler
    if (formLogin) {
        formLogin.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("login-email").value.trim();
            const password = "DefaultPassword123!"; // Internal key for email-only authentication flow

            showAuthStatus("Logging in...", "loading");

            // 1. Try Supabase Auth first
            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
                    
                    if (error) {
                        console.warn("Supabase Auth signin failed, checking mock DB:", error.message);
                    } else if (data && data.user) {
                        currentUser = data.user;
                        trackerSyncMode = "supabase";
                        localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                        showAuthStatus("Login successful! Syncing cloud data...", "success");
                        setTimeout(() => {
                            if (authModal) authModal.classList.add("hide");
                            initTrackerSyncMode();
                            loadTrackerData();
                        }, 1000);
                        return;
                    }
                } catch (err) {
                    console.warn("Supabase connection error, trying local auth:", err);
                }
            }

            // 2. Fallback to Local Mock Auth Registry
            const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
            const foundUser = localRegistry.find(u => u.email === email && u.password === password);
            if (foundUser) {
                currentUser = { id: foundUser.id, email: foundUser.email };
                trackerSyncMode = "local";
                localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                showAuthStatus("Login successful! Sandbox Mode active.", "success");
                setTimeout(() => {
                    if (authModal) authModal.classList.add("hide");
                    initTrackerSyncMode();
                    loadTrackerData();
                }, 1000);
            } else {
                // In email-only mode, if they login but don't exist yet, we can register them automatically!
                // This is a premium UX touch.
                showAuthStatus("First-time email detected. Automatically creating your sandbox account...", "loading");
                setTimeout(async () => {
                    const newUser = { id: genLocalId(), email, password };
                    localRegistry.push(newUser);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                    
                    currentUser = { id: newUser.id, email: newUser.email };
                    trackerSyncMode = "local";
                    localStorage.setItem("auth_current_user", JSON.stringify(currentUser));

                    showAuthStatus("Account created! Logging in...", "success");
                    setTimeout(() => {
                        if (authModal) authModal.classList.add("hide");
                        initTrackerSyncMode();
                        loadTrackerData();
                    }, 1000);
                }, 1000);
            }
        });
    }

    // Register Submission Handler
    if (formRegister) {
        formRegister.addEventListener("submit", async (e) => {
            e.preventDefault();
            const email = document.getElementById("register-email").value.trim();
            const password = "DefaultPassword123!"; // Internal key for email-only authentication flow

            showAuthStatus("Creating secure account...", "loading");

            // 1. Try Supabase Auth first
            let supabaseRegistered = false;
            const hasDb = isDbAvailable();
            if (hasDb) {
                try {
                    const supabaseClient = getSupabaseClient();
                    const { data, error } = await supabaseClient.auth.signUp({ email, password });
                    
                    if (error) {
                        console.warn("Supabase Auth signup failed:", error.message);
                    } else if (data && data.user) {
                        currentUser = data.user;
                        trackerSyncMode = "supabase";
                        localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                        supabaseRegistered = true;
                        
                        showAuthStatus("Account created! Verify email link sent (Demo auto-login active).", "success");
                        setTimeout(() => {
                            if (authModal) authModal.classList.add("hide");
                            initTrackerSyncMode();
                            loadTrackerData();
                        }, 1500);
                        return;
                    }
                } catch (err) {
                    console.warn("Supabase signup connection error:", err);
                }
            }

            if (!supabaseRegistered) {
                // 2. Fallback to Local Mock Auth Registry
                const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                if (localRegistry.some(u => u.email === email)) {
                    showAuthStatus("An account with this email already exists.", "error");
                    return;
                }

                const newUser = { id: genLocalId(), email, password };
                localRegistry.push(newUser);
                localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                
                currentUser = { id: newUser.id, email: newUser.email };
                trackerSyncMode = "local";
                localStorage.setItem("auth_current_user", JSON.stringify(currentUser));

                showAuthStatus("Sandbox account created successfully! Logging in...", "success");
                setTimeout(() => {
                    if (authModal) authModal.classList.add("hide");
                    initTrackerSyncMode();
                    loadTrackerData();
                }, 1500);
            }
        });
    }

    function genLocalId() {
        // crypto.randomUUID() is available in all modern browsers and produces
        // a cryptographically strong 128-bit UUID — far better than Math.random().
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return 'local_' + crypto.randomUUID().replace(/-/g, '').substring(0, 12);
        }
        // Fallback for very old environments: use substring (substr is deprecated)
        return 'local_' + Math.random().toString(36).substring(2, 11);
    }

    // --- LAUNCH APPLICATION CONTROLLER ---
    async function checkSessionAndLaunch() {
        // 1. Fetch credentials first (so SupabaseClient can initialize)
        try {
            const configRes = await fetch('/api/config');
            if (configRes.ok) {
                const configData = await configRes.json();
                if (configData.SUPABASE_URL) SUPABASE_URL = configData.SUPABASE_URL;
                if (configData.SUPABASE_KEY) SUPABASE_KEY = configData.SUPABASE_KEY;
                resetSupabaseClient(); // Invalidate singleton so it rebuilds with fresh credentials
            }
        } catch (e) {
            console.log("[info] Configuration API not ready, using default credentials.");
        }

        // Initialize Supabase if available, and check session
        const hasDb = isDbAvailable();
        if (hasDb) {
            try {
                const supabaseClient = getSupabaseClient();
                const { data: { session } } = await supabaseClient.auth.getSession();
                if (session && session.user) {
                    currentUser = session.user;
                }
            } catch (e) {
                console.warn("Pre-launch database session check failed:", e);
            }
        }

        // Check local storage session fallback
        if (!currentUser) {
            const localUser = localStorage.getItem("auth_current_user");
            if (localUser) {
                try {
                    currentUser = JSON.parse(localUser);
                } catch (e) {
                    localStorage.removeItem("auth_current_user");
                }
            }
        }

        // Show/hide screen overlays based on user session status
        const loaderContent = document.getElementById("loader-content");
        const landingAuthCard = document.getElementById("landing-auth-card");
        const appLoadingOverlay = document.getElementById("app-loading-overlay");

        if (currentUser) {
            if (loaderContent) loaderContent.classList.remove("hide");
            if (landingAuthCard) landingAuthCard.classList.add("hide");
            // Call database init
            init();
        } else {
            if (loaderContent) loaderContent.classList.add("hide");
            if (landingAuthCard) landingAuthCard.classList.remove("hide");
            if (appLoadingOverlay) appLoadingOverlay.classList.remove("hide");
            
            // Set up landing auth card UI triggers
            initLandingAuthUI();
        }
    }

    function initLandingAuthUI() {
        const lTabLogin = document.getElementById("l-tab-login");
        const lTabRegister = document.getElementById("l-tab-register");
        const lFormLogin = document.getElementById("l-form-login");
        const lFormRegister = document.getElementById("l-form-register");
        const lAuthStatusMessage = document.getElementById("l-auth-status-message");

        if (lTabLogin && lTabRegister) {
            lTabLogin.addEventListener("click", () => {
                lTabLogin.classList.add("active");
                lTabRegister.classList.remove("active");
                lFormLogin.classList.remove("hide");
                lFormRegister.classList.add("hide");
                clearLandingAuthStatus();
            });
            lTabRegister.addEventListener("click", () => {
                lTabRegister.classList.add("active");
                lTabLogin.classList.remove("active");
                lFormRegister.classList.remove("hide");
                lFormLogin.classList.add("hide");
                clearLandingAuthStatus();
            });
        }

        function clearLandingAuthStatus() {
            if (lAuthStatusMessage) {
                lAuthStatusMessage.className = "auth-status hide";
                lAuthStatusMessage.textContent = "";
            }
        }

        function showLandingAuthStatus(message, type) {
            if (lAuthStatusMessage) {
                lAuthStatusMessage.className = `auth-status ${type}`;
                lAuthStatusMessage.textContent = message;
                lAuthStatusMessage.classList.remove("hide");
            }
        }

        if (lFormLogin) {
            lFormLogin.addEventListener("submit", async (e) => {
                e.preventDefault();
                const email = document.getElementById("l-login-email").value.trim();
                const password = "DefaultPassword123!";

                showLandingAuthStatus("Logging in...", "loading");

                // Try Supabase Auth first
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
                        
                        if (error) {
                            console.warn("Supabase Auth signin failed, checking mock DB:", error.message);
                        } else if (data && data.user) {
                            currentUser = data.user;
                            localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                            showLandingAuthStatus("Login successful!", "success");
                            setTimeout(() => {
                                launchDashboardFromLanding();
                            }, 800);
                            return;
                        }
                    } catch (err) {
                        console.warn("Supabase connection error:", err);
                    }
                }

                // Fallback mock database login
                const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                const foundUser = localRegistry.find(u => u.email === email && u.password === password);
                if (foundUser) {
                    currentUser = { id: foundUser.id, email: foundUser.email };
                    localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                    showLandingAuthStatus("Login successful! Sandbox Mode active.", "success");
                    setTimeout(() => {
                        launchDashboardFromLanding();
                    }, 800);
                } else {
                    // Auto-register first time email
                    showLandingAuthStatus("First-time email detected. Automatically creating your sandbox account...", "loading");
                    setTimeout(() => {
                        const newUser = { id: genLocalId(), email, password };
                        localRegistry.push(newUser);
                        localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                        
                        currentUser = { id: newUser.id, email: newUser.email };
                        localStorage.setItem("auth_current_user", JSON.stringify(currentUser));

                        showLandingAuthStatus("Account created! Logging in...", "success");
                        setTimeout(() => {
                            launchDashboardFromLanding();
                        }, 800);
                    }, 1000);
                }
            });
        }

        if (lFormRegister) {
            lFormRegister.addEventListener("submit", async (e) => {
                e.preventDefault();
                const email = document.getElementById("l-register-email").value.trim();
                const password = "DefaultPassword123!";

                showLandingAuthStatus("Creating secure account...", "loading");

                // Try Supabase Auth first
                let supabaseRegistered = false;
                const hasDb = isDbAvailable();
                if (hasDb) {
                    try {
                        const supabaseClient = getSupabaseClient();
                        const { data, error } = await supabaseClient.auth.signUp({ email, password });
                        
                        if (error) {
                            console.warn("Supabase Auth signup failed:", error.message);
                        } else if (data && data.user) {
                            currentUser = data.user;
                            localStorage.setItem("auth_current_user", JSON.stringify(currentUser));
                            supabaseRegistered = true;
                            
                            showLandingAuthStatus("Account created! (Demo auto-login active).", "success");
                            setTimeout(() => {
                                launchDashboardFromLanding();
                            }, 1200);
                            return;
                        }
                    } catch (err) {
                        console.warn("Supabase signup connection error:", err);
                    }
                }

                if (!supabaseRegistered) {
                    // Local Storage Mock Auth Registry
                    const localRegistry = JSON.parse(localStorage.getItem("auth_mock_registry") || "[]");
                    if (localRegistry.some(u => u.email === email)) {
                        showLandingAuthStatus("An account with this email already exists.", "error");
                        return;
                    }

                    const newUser = { id: genLocalId(), email, password };
                    localRegistry.push(newUser);
                    localStorage.setItem("auth_mock_registry", JSON.stringify(localRegistry));
                    
                    currentUser = { id: newUser.id, email: newUser.email };
                    localStorage.setItem("auth_current_user", JSON.stringify(currentUser));

                    showLandingAuthStatus("Sandbox account created successfully! Logging in...", "success");
                    setTimeout(() => {
                        launchDashboardFromLanding();
                    }, 1200);
                }
            });
        }

        function launchDashboardFromLanding() {
            const loaderContent = document.getElementById("loader-content");
            const landingAuthCard = document.getElementById("landing-auth-card");
            
            if (landingAuthCard) landingAuthCard.classList.add("hide");
            if (loaderContent) loaderContent.classList.remove("hide");
            
            // Re-render auth badges in the header
            updateAuthUI();
            
            // Execute ETF price history database load and catalog setup
            init();
        }
        
        if (window.lucide) window.lucide.createIcons();
    }

    // --- LAUNCH APPLICATION ---
    checkSessionAndLaunch();
});

