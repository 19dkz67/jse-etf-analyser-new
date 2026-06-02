// JSE ETF INVESTMENT DASHBOARD - CLIENT ENGINE
// Handles state, filters, UI rendering, Chart.js coordination, and mathematical backtesting

document.addEventListener("DOMContentLoaded", () => {
    // --- DATABASE CREDENTIALS (SUPABASE CONFIG) ---
    // If you wish to connect to a live Supabase database, enter your credentials here:
    const SUPABASE_URL = "https://swkwxeobnxgfhmvjwcmm.supabase.co";
    const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";

    // --- APPLICATION STATE ---
    let etfs = []; // Loaded from database or local fallback
    let portfolios = []; // Loaded from database or local fallback
    let selectedEtfs = []; // Tickers selected in comparison mode
    let activePortfolioId = "aggressive"; // Active tab
    let timeframeDays = 250; // Active timeframe (1M: 21, 3M: 63, 6M: 126, 1Y: 250)
    let customAllocations = {}; // Custom portfolio state: { TICKER: weight }
    let customFrontierPoints = []; // MPT frontier scatter cloud
    let customOptimalPoint = null; // MPT optimal point
    let customCurrentPoint = null; // MPT current point
    let chartInstance = null;
    let chartMode = "comparison"; // "comparison" (multiple % returns) OR "backtest" (ZAR portfolio value) OR "frontier" (scatter)
    let isolatedDatasetIndex = null; // Track index of dataset isolated in the subtitle
    let chartAnchorDate = "2026-05-24"; // Dynamic calendar anchor defaulting to May 24, 2026

    // --- UI ELEMENTS BINDING ---
    const searchInput = document.getElementById("search-input");
    const classChips = document.getElementById("class-chips");
    const riskSelect = document.getElementById("risk-select");
    const issuerSelect = document.getElementById("issuer-select");
    const sortSelect = document.getElementById("sort-select");
    const filteredCount = document.getElementById("filtered-count");
    const cardsContainer = document.getElementById("etf-cards-container");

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
    const detailsContent = document.getElementById("details-content");

    // SPA Panel Switcher Elements
    const explorerPanel = document.querySelector(".explorer-panel");
    const portfoliosPanel = document.querySelector(".portfolios-panel");
    const appMainNav = document.getElementById("app-main-nav");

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

        const minLen = Math.min(...universe.map(e => e.history.length));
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
            rationale: `Efficient Frontier Solved! **Max Sharpe Ratio: ${bestSharpe.toFixed(2)}** (Expected Return: **${(bestReturnAnnual * 100).toFixed(1)}%**, Annualized Volatility: **${(bestVolAnnual * 100).toFixed(1)}%**). Restructured allocations are: ${universe.map(e => `${e.ticker} (${allocations[e.ticker]}%)`).join(" • ")}.`,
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

    // --- INITIALIZATION ---
    async function init() {
        document.documentElement.style.cursor = "wait";

        // Progress bar helper for visual splash screen busy state
        function setProgress(pct, text) {
            if (appLoadingProgressFill) appLoadingProgressFill.style.width = `${pct}%`;
            if (appLoadingStatusText) appLoadingStatusText.textContent = text;
        }

        setProgress(5, "Establishing secure connection to Supabase cloud database...");
        showChartOverlay("Connecting to Database", "Loading live JSE ETF listings, top underlying constituents, and daily historical price arrays from Supabase...");

        try {
            const hasDatabase = window.supabase && SUPABASE_URL && SUPABASE_KEY && SUPABASE_URL.trim() !== "";
            if (hasDatabase) {
                setProgress(15, "Connecting to PostgreSQL cloud database...");
                const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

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

                // Paginated fetch of all historical prices to bypass PostgREST's default 1,000-row API limit
                let pricesData = [];
                let page = 0;
                let fetchMore = true;
                const pageSize = 1000;

                setProgress(65, "Downloading daily JSE closing price histories...");

                while (fetchMore) {
                    const { data: pageData, error: pageErr } = await supabaseClient
                        .from('etf_price_history')
                        .select('*')
                        .order('trading_date', { ascending: true })
                        .range(page * pageSize, (page + 1) * pageSize - 1);

                    if (pageErr) throw pageErr;

                    if (pageData && pageData.length > 0) {
                        pricesData = pricesData.concat(pageData);
                        
                        // Dynamically update progress from 65% to 85% based on downloaded row counts
                        const loadedPct = Math.min(85, 65 + Math.round((pricesData.length / 170524) * 20));
                        setProgress(loadedPct, `Downloading JSE closing price histories (loaded ${pricesData.length.toLocaleString()} rows)...`);

                        if (pageData.length < pageSize) {
                            fetchMore = false;
                        } else {
                            page++;
                        }
                    } else {
                        fetchMore = false;
                    }
                }

                if (etfsData && etfsData.length > 0) {
                    setProgress(90, "Aligning JSE trading calendars and computing indices...");

                    // Align the chart's date labels anchor to the latest date found in the database
                    if (pricesData && pricesData.length > 0) {
                        chartAnchorDate = pricesData[pricesData.length - 1].trading_date;
                        console.log(`📅 Chart calendar anchor dynamically aligned to latest DB date: ${chartAnchorDate}`);
                    }

                    // Map relational rows back to standard client schema
                    etfs = etfsData.map(etf => {
                        const etfHoldings = holdingsData
                            .filter(h => h.etf_ticker === etf.ticker)
                            .map(h => ({
                                name: h.holding_name,
                                weight: parseFloat(h.weight)
                            }));

                        const etfHistory = pricesData
                            .filter(p => p.etf_ticker === etf.ticker)
                            .map(p => parseFloat(p.close_price));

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
                            history: etfHistory
                        };
                        // Enrich statistics dynamically based on fetched price history
                        if (obj.history && obj.history.length > 0) {
                            const current = obj.history[obj.history.length - 1];
                            const d30 = obj.history[obj.history.length - 21] || obj.history[0];
                            const d90 = obj.history[obj.history.length - 63] || obj.history[0];
                            const d180 = obj.history[obj.history.length - 126] || obj.history[0];
                            const d250 = obj.history[obj.history.length - 250] || obj.history[0];

                            obj.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
                            obj.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
                            obj.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
                            obj.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
                        }

                        return obj;
                    });

                    setProgress(95, "Compiling predefined risk portfolios & MPT boundary matrices...");

                    // Build predefined portfolios from fetched prices
                    const JSE_DATA = window.JSE_DATA;
                    portfolios = JSE_DATA.portfolios.filter(p => p.id !== "ai");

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
            console.error("❌ Database Connection Critical Failure:", err.message);

            // Update UI Database Badge to show error
            const dbStatusBadge = document.getElementById("db-status-badge");
            if (dbStatusBadge) {
                dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: #ef4444; box-shadow: 0 0 8px #ef4444;"></span> Connection Error`;
                dbStatusBadge.style.color = "#ef4444";
            }

            showChartOverlay("Database Connection Error", "Critical failure loading JSE exchange listings from PostgreSQL database: " + err.message + ". Please verify your internet connection or database configuration.");
            
            // Render error feedback inside the fullscreen splash screen loader
            if (appLoadingStatusText) {
                appLoadingStatusText.innerHTML = `<span style="color:#ef4444; font-weight:700;">Critical Database Error:</span> ${err.message}<br><span style="font-size:10px; color:var(--text-muted); margin-top:6px; display:inline-block;">Verify your internet connection or Supabase settings.</span>`;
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
        renderEtfCards();
        populateBuilderSelectOptions();
        renderPortfolioPanel("aggressive");
        showEtfDetails("STX40");
        drawDefaultChart();
        setupEventListeners();

        // Dismiss the splash loading overlay smoothly to reveal interactive interface
        setProgress(100, "Initialisation complete! Welcome to JSE Analyzer.");
        setTimeout(() => {
            if (appLoadingOverlay) {
                appLoadingOverlay.classList.add("hide");
            }
            document.documentElement.style.cursor = "default";
        }, 600);
    }

    // --- ETF EXPLORER RENDERING ---
    let activeClassFilter = "all";

    function populateIssuerDropdowns() {
        const uniqueIssuers = [...new Set(etfs.map(e => e.issuer).filter(Boolean))];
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

        // 3. Register Custom ETF Form Issuer select
        const formIssuer = document.getElementById("form-issuer");
        if (formIssuer) {
            formIssuer.innerHTML = '<option value="" disabled selected>Select issuer...</option>';
            uniqueIssuers.forEach(issuer => {
                const opt = document.createElement("option");
                opt.value = issuer;
                opt.textContent = issuer === "10X" ? "10X / CoreShares" : issuer;
                formIssuer.appendChild(opt);
            });
            const otherOpt = document.createElement("option");
            otherOpt.value = "Other";
            otherOpt.textContent = "Other";
            formIssuer.appendChild(otherOpt);
        }
    }

    function renderEtfCards() {
        const query = searchInput.value.toLowerCase();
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
            if (sortVal === "yield-desc") return b.yield - a.yield;
            if (sortVal === "ter-asc") return a.ter - b.ter;
            if (sortVal === "r250-desc") return b.r250 - a.r250;
            if (sortVal === "r30-desc") return b.r30 - a.r30;
            return 0;
        });

        // Update badge counter
        filteredCount.textContent = `${filtered.length} / ${etfs.length} ETFs`;

        // Clear and inject HTML
        cardsContainer.innerHTML = "";

        if (filtered.length === 0) {
            cardsContainer.innerHTML = `
                <div class="empty-sliders-msg">
                    <i data-lucide="filter-x" class="empty-icon" style="color: var(--text-muted)"></i>
                    <p>No ETFs match your search filters. Try clearing inputs or selecting another asset class.</p>
                </div>
            `;
            lucide.createIcons();
            // Call performance matrix with empty set
            renderMonthlyReturnsMatrix([]);
            return;
        }

        filtered.forEach(etf => {
            const isSelected = selectedEtfs.includes(etf.ticker);
            const card = document.createElement("div");
            card.className = `etf-card ${isSelected ? 'selected' : ''}`;
            card.dataset.ticker = etf.ticker;

            const returnClass = etf.r250 >= 0 ? "pos-change" : "neg-change";
            const sign = etf.r250 >= 0 ? "+" : "";

            card.innerHTML = `
                <div class="etf-card-head">
                    <div class="etf-ticker-group">
                        <span class="etf-ticker">${etf.ticker}</span>
                        <span class="etf-class-tag">${etf.assetClass}</span>
                    </div>
                    <div class="etf-stats-compact">
                        <div class="etf-stat">
                            <span class="e-label">TER</span>
                            <span class="e-val">${etf.ter.toFixed(2)}%</span>
                        </div>
                        <div class="etf-stat">
                            <span class="e-label">Yield</span>
                            <span class="e-val">${etf.yield.toFixed(1)}%</span>
                        </div>
                    </div>
                </div>
                <div class="etf-card-body">
                    <h4 class="etf-name">${etf.name}</h4>
                    <div class="etf-stat">
                        <span class="e-label">1-Year Return</span>
                        <span class="e-val ${returnClass}">${sign}${etf.r250.toFixed(1)}%</span>
                    </div>
                </div>
                <p class="etf-desc-snippet">${etf.description.substring(0, 80)}...</p>
                <div class="etf-card-foot">
                    <span class="etf-issuer">${etf.issuer} <span style="color:var(--text-muted); font-size:9px; margin-left:4px;">• ${etf.payoutFrequency}</span></span>
                    <span class="risk-badge risk-${etf.risk.toLowerCase()}">${etf.risk} Risk</span>
                </div>
            `;

            // Attach card click toggle and details loading
            card.addEventListener("click", () => {
                toggleEtfSelection(etf.ticker);
                showEtfDetails(etf.ticker);
            });

            cardsContainer.appendChild(card);
        });

        // Dynamically update the monthly performance returns matrix for the filtered ETFs
        renderMonthlyReturnsMatrix(filtered);
    }

    // --- FILTERED ETF MONTHLY RETURNS MATRIX HEATMAP ENGINE ---
    function renderMonthlyReturnsMatrix(filteredEtfs) {
        const matrixTable = document.getElementById("returns-matrix-table");
        const badge = document.getElementById("returns-filtered-badge");
        const exportBtn = document.getElementById("export-matrix-excel-btn");
        if (!matrixTable) return;

        // Update badge text to show active class selection
        if (badge) {
            badge.textContent = activeClassFilter === "all" ? "All Asset Classes" : activeClassFilter;
        }

        if (!filteredEtfs || filteredEtfs.length === 0) {
            if (exportBtn) {
                exportBtn.disabled = true;
                exportBtn.style.opacity = "0.4";
                exportBtn.style.cursor = "not-allowed";
            }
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

        if (exportBtn) {
            exportBtn.disabled = false;
            exportBtn.style.opacity = "1";
            exportBtn.style.cursor = "pointer";
        }

        // Build Table Header (fixed hardcoded labels represent the last 12 calendar periods)
        const headerLabels = ["Jun 2025", "Jul 2025", "Aug 2025", "Sep 2025", "Oct 2025", "Nov 2025", "Dec 2025", "Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026"];
        let headerHtml = `<thead>
            <tr style="border-bottom: 1px solid var(--border-color); background: rgba(255, 255, 255, 0.02);">
                <th style="text-align: left; padding: 10px 14px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; font-size: 9px; width: 80px;">Ticker</th>
                <th style="text-align: left; padding: 10px 14px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; font-size: 9px; min-width: 160px;">Fund Name</th>
                <th style="padding: 10px 14px; color: var(--accent); font-weight: 700; text-transform: uppercase; font-size: 9px; text-align: center; width: 95px; background: rgba(0, 242, 254, 0.03); border-left: 1px solid rgba(255,255,255,0.04); border-right: 1px solid rgba(255,255,255,0.04);">1-Yr Return</th>`;

        headerLabels.forEach(label => {
            headerHtml += `<th style="padding: 10px 14px; color: var(--text-muted); font-weight: 600; text-transform: uppercase; font-size: 9px;">${label}</th>`;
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
                { label: "Jun 2025", start: Math.max(0, L - 252), end: Math.max(0, L - 231) },
                { label: "Jul 2025", start: Math.max(0, L - 231), end: Math.max(0, L - 210) },
                { label: "Aug 2025", start: Math.max(0, L - 210), end: Math.max(0, L - 189) },
                { label: "Sep 2025", start: Math.max(0, L - 189), end: Math.max(0, L - 168) },
                { label: "Oct 2025", start: Math.max(0, L - 168), end: Math.max(0, L - 147) },
                { label: "Nov 2025", start: Math.max(0, L - 147), end: Math.max(0, L - 126) },
                { label: "Dec 2025", start: Math.max(0, L - 126), end: Math.max(0, L - 105) },
                { label: "Jan 2026", start: Math.max(0, L - 105), end: Math.max(0, L - 84) },
                { label: "Feb 2026", start: Math.max(0, L - 84), end: Math.max(0, L - 63) },
                { label: "Mar 2026", start: Math.max(0, L - 63), end: Math.max(0, L - 42) },
                { label: "Apr 2026", start: Math.max(0, L - 42), end: Math.max(0, L - 21) },
                { label: "May 2026", start: Math.max(0, L - 21), end: L - 1 }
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
                <td style="text-align: left; padding: 8px 14px;"><span class="c-ticker-chip" style="font-size: 10px; font-weight: 800; border-radius: 4px; padding: 2px 6px; display: inline-block;">${etf.ticker}</span></td>
                <td style="text-align: left; padding: 8px 14px; font-weight: 500; color: var(--text-primary); max-width: 160px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11px;" title="${etf.name}">${etf.name}</td>
                <td style="padding: 6px 8px; background: rgba(0, 242, 254, 0.015); border-left: 1px solid rgba(255,255,255,0.02); border-right: 1px solid rgba(255,255,255,0.02);">
                    <div style="padding: 6px 10px; cursor: help; text-align: center; font-size: 10px; transition: all 0.12s ease; ${yStyle}" title="${yTooltip}" onmouseover="this.style.filter='brightness(1.2)'" onmouseout="this.style.filter='none'">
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
                    changeText = `+${ret.toFixed(2)}%`;
                } else if (ret < 0) {
                    const absRet = Math.abs(ret);
                    const opacity = Math.min(0.35, 0.05 + (absRet * 0.05));
                    cellStyle = `background: rgba(239, 68, 68, ${opacity}); border: 1px solid rgba(239, 68, 68, 0.25); color: #f87171; font-weight: 700; border-radius: var(--radius-sm);`;
                    changeText = `${ret.toFixed(2)}%`;
                } else {
                    cellStyle = `background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); color: var(--text-muted); border-radius: var(--radius-sm);`;
                    changeText = "0.00%";
                }

                const cellTooltip = `ETF Ticker: ${etf.ticker}\nMonth: ${m.label}\nMonthly Return: ${changeText}\nPrice Interval: R${startPrice.toFixed(2)} ➔ R${endPrice.toFixed(2)}`;

                rowsHtml += `<td style="padding: 6px 8px;">
                    <div style="padding: 6px 10px; cursor: help; text-align: center; font-size: 10px; transition: all 0.12s ease; ${cellStyle}" title="${cellTooltip}" onmouseover="this.style.filter='brightness(1.2)'" onmouseout="this.style.filter='none'">
                        ${changeText}
                    </div>
                </td>`;
            });

            rowsHtml += `</tr>`;
        });

        matrixTable.innerHTML = headerHtml + rowsHtml + `</tbody>`;
        lucide.createIcons();
    }

    // --- DETAILED SELECTED ETF PRICE ACTION LOG CARD ---
    function showEtfDetails(ticker) {
        const etf = etfs.find(e => e.ticker === ticker);
        if (!etf) return;

        detailsPlaceholder.classList.add("hide");
        detailsContent.classList.remove("hide");

        // Calculate Daily price movement (Today vs Yesterday)
        const prices = etf.history;
        const todayPrice = prices[prices.length - 1];
        const yesterdayPrice = prices[prices.length - 2];
        const changeZar = todayPrice - yesterdayPrice;
        const changePct = (changeZar / yesterdayPrice) * 100;

        const isPositive = changeZar >= 0;
        const changeSign = isPositive ? "+" : "";
        const changeClass = isPositive ? "pos-change" : "neg-change";

        // Generate Dates for the last 5 days
        const last5Dates = generateTradingDates(5);
        const last5Prices = prices.slice(-5);

        // Build last 5 days pricing rows
        let rowsHtml = "";
        for (let i = 4; i >= 0; i--) {
            const current = last5Prices[i];
            const previous = last5Prices[i - 1] || last5Prices[i];
            const diff = current - previous;
            const diffPct = (diff / previous) * 100;
            const diffSign = diff >= 0 ? "+" : "";
            const diffClass = diff >= 0 ? "pos-change" : "neg-change";

            rowsHtml += `
                <tr>
                    <td><strong>Day -${4 - i === 0 ? 'Today' : 4 - i + 'd'}</strong> (${last5Dates[i]})</td>
                    <td>R${current.toFixed(2)}</td>
                    <td class="${diffClass}">${diffSign}R${diff.toFixed(2)} (${diffSign}${diffPct.toFixed(2)}%)</td>
                </tr>
            `;
        }

        // Build holdings rows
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

        // Inject content
        detailsContent.innerHTML = `
            <div class="selected-etf-grid">
                <!-- LEFT SIDE: Profile, Schedule & Logs -->
                <div class="selected-etf-profile">
                    <div class="detail-head-row" style="border-bottom: 1px solid var(--border-color); padding-bottom: 8px; margin-bottom: 10px;">
                        <div class="detail-title-block">
                            <span class="detail-sub-issuer">${etf.issuer} • ${etf.assetClass} • ${etf.risk} Risk</span>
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

                    <div class="details-table-shell">
                        <span class="filter-label" style="font-size: 9px; margin-bottom: 4px; display:block;">Recent Daily Price Logs (ZAR closing)</span>
                        <table class="price-history-table">
                            <thead>
                                <tr>
                                    <th>Trading Day</th>
                                    <th>Close Price</th>
                                    <th>Daily Movement</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>
                
                <!-- RIGHT SIDE: Top 10 Underlying Holdings -->
                <div class="selected-etf-holdings">
                    <h4 style="font-size: 13px; font-weight: 700; text-transform: uppercase; color: var(--text-secondary); letter-spacing: 0.5px; border-left: 2px solid var(--accent); padding-left: 8px; margin-bottom: 12px;">Top Underlying Holdings</h4>
                    <div class="holdings-list-wrapper" style="border: 1px solid var(--border-color); border-radius: var(--radius-sm); background: rgba(0, 0, 0, 0.15); padding: 14px; display:flex; flex-direction:column; gap:10px;">
                        ${holdingsHtml}
                    </div>
                </div>
            </div>
        `;

        lucide.createIcons();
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

    function drawDefaultChart() {
        chartMode = "comparison";
        selectedEtfs = [];
        updateComparisonChips();
        drawComparisonChart();
    }

    function drawComparisonChart() {
        isolatedDatasetIndex = null;
        timeframeContainer.classList.remove("hide");
        const tickersToPlot = selectedEtfs.length > 0 ? selectedEtfs : ["STX40"]; // Fallback to JSE Top 40 benchmark
        const length = timeframeDays;
        const dateLabels = generateTradingDates(length);

        chartMainTitle.textContent = selectedEtfs.length > 0 ? "ETF Cumulative Returns comparison" : "JSE Index Benchmark (Satrix 40)";

        const returnLabels = [];
        const datasets = tickersToPlot.map((ticker, index) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (!etf) return null;

            // Extract price range
            const rawPrices = etf.history.slice(-length);
            const basePrice = rawPrices[0];

            // Pad with nulls at the beginning if ETF history is shorter than target length
            const pctReturns = [];
            for (let i = 0; i < length - rawPrices.length; i++) {
                pctReturns.push(null);
            }
            rawPrices.forEach(price => {
                pctReturns.push(parseFloat((((price - basePrice) / basePrice) * 100).toFixed(2)));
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
            subtitleText += ` — [ ${returnLabels.join(" • ")} ]`;
        }
        chartSubTitle.textContent = subtitleText;

        renderChart(dateLabels, datasets, "%");
    }

    function renderChart(labels, datasets, yUnit, chartType = 'line') {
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
                                    subtitleText += ` — [ ${returnLabels.join(" • ")} ]`;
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
                                        
                                        if (dataset.type === 'portfolio') {
                                            returnLabels.push(`Portfolio: ${sign}${returnPct.toFixed(1)}%`);
                                        } else if (dataset.type === 'custom_portfolio') {
                                            returnLabels.push(`Custom Portfolio: ${sign}${returnPct.toFixed(1)}%`);
                                        } else if (dataset.type === 'benchmark') {
                                            returnLabels.push(`Benchmark: ${sign}${returnPct.toFixed(1)}%`);
                                        }
                                    }
                                });

                                const length = timeframeDays;
                                const timeframeLabel = length === 21 ? '1 month' : length === 63 ? '3 months' : length === 126 ? '6 months' : length === 250 ? '1 year' : length === 750 ? '3 years' : '5 years';
                                let subtitleText = `Growth of R10,000 invested over the last ${timeframeLabel}`;
                                if (returnLabels.length > 0) {
                                    subtitleText += ` — [ ${returnLabels.join(" • ")} ]`;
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
                                    label += " ⭐ [INCEPTION DATE - Fund Launched]";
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

    function drawEfficientFrontier(frontierPoints, optimalPoint, currentPoint) {
        chartMode = "frontier";

        // Hide standard timeframe buttons when viewing the frontier (since the frontier is calculated over full 250 days)
        timeframeContainer.classList.add("hide");
        clearChartBtn.classList.add("hide");

        chartMainTitle.textContent = activePortfolioId === "ai"
            ? "Modern Portfolio Theory: Efficient Frontier (AI)"
            : "Modern Portfolio Theory: Efficient Frontier (Custom)";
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

        // 3. Current Portfolio dot (User's selection)
        if (currentPoint) {
            datasets.push({
                label: "My Current Allocation",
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

        // 1. Calculate daily returns & expected returns for all assets in the selected set
        const dailyReturns = [];
        const meanReturns = [];

        const minLen = Math.min(...universe.map(e => e.history.length));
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

        // 2. Solve the Covariance Matrix diagonals and off-diagonals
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
        const H = Math.max(420, maxNodesCount * 42 + 90);

        const nodeWidth = 18;

        // Calculate vertical heights based on portfolio value
        const leftTotalWeight = leftNodes.reduce((a, b) => a + b.weight, 0);
        const rightTotalWeight = rightNodes.reduce((a, b) => a + b.value, 0);

        // Calculate unified scale to ensure perfect flow conservation and ribbon alignment
        const leftSpacing = 16;
        const leftPaddingTop = 45;
        const leftPaddingBottom = 45;
        const leftTotalSpacing = (leftCount - 1) * leftSpacing;
        const leftAvailHeight = H - leftPaddingTop - leftPaddingBottom - leftTotalSpacing;

        const rightSpacing = 12;
        const rightPaddingTop = 45;
        const rightPaddingBottom = 45;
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

        // Keep track of flowing heights for each node to draw connections perfectly
        const leftOutOffsets = {};
        const rightInOffsets = {};

        leftNodes.forEach(node => { leftOutOffsets[node.ticker] = 0; });
        rightNodes.forEach(node => { rightInOffsets[node.name] = 0; });

        // Render links (Bezier curved ribbons)
        let linksHtml = "";

        // Map ETF tickers to standard chart colors for branding
        const chartColors = [
            "#00f2fe", // Neon Teal
            "#a855f7", // Purple
            "#10b981", // Emerald
            "#f59e0b", // Gold
            "#ef4444", // Rose
            "#3b82f6"  // Sapphire Blue
        ];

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

            const etfIdx = universe.findIndex(e => e.ticker === link.from);
            const flowColor = chartColors[etfIdx % chartColors.length];

            // Descriptive tooltip text
            const linkTooltip = `${link.from} Allocates ${link.value.toFixed(2)}% of Portfolio to ${link.to}`;

            linksHtml += `<path class="sankey-link" d="M ${x0} ${y0} C ${cp0x} ${cp0y}, ${cp1x} ${cp1y}, ${x1} ${y1}" 
                                stroke="${flowColor}" stroke-width="${strokeWidth}" opacity="0.18" title="${linkTooltip}"></path>`;
        });

        // Render Nodes & Labels
        let leftNodesHtml = "";
        leftNodes.forEach(node => {
            const etfIdx = universe.findIndex(e => e.ticker === node.ticker);
            const nodeColor = chartColors[etfIdx % chartColors.length];

            leftNodesHtml += `
                <g>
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
                <g>
                    <rect class="sankey-node sankey-node-right" x="${node.x}" y="${node.y}" width="${nodeWidth}" height="${node.h}" style="fill: ${nodeFillColor}; stroke: ${nodeStrokeColor}; stroke-width: 1.5;"></rect>
                    <text class="sankey-label sankey-label-right" x="${node.x + nodeWidth + 12}" y="${node.y + (node.h / 2) + 4}">${node.name.length > 32 ? node.name.substring(0, 29) + '...' : node.name}</text>
                    <text class="sankey-value-sub sankey-label-right" x="${node.x + nodeWidth + 12}" y="${node.y + (node.h / 2) + 15}">${node.value.toFixed(2)}% of port</text>
                </g>
            `;
        });

        // Assemble entire SVG element
        sankeyContainer.innerHTML = `
            <svg class="sankey-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
                <!-- Group of background links -->
                <g>${linksHtml}</g>
                <!-- Groups of left and right nodes -->
                <g>${leftNodesHtml}</g>
                <g>${rightNodesHtml}</g>
            </svg>
        `;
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
            total1yRet += etf.r250 * allocWeightDecimal;

            // Render asset row in constituents table
            const row = document.createElement("tr");
            row.innerHTML = `
                <td><span class="c-ticker-chip">${etf.ticker}</span></td>
                <td><strong>${etf.name}</strong></td>
                <td>${etf.assetClass}</td>
                <td><span class="c-weight-val">${weight}%</span></td>
                <td class="${etf.r250 >= 0 ? 'pos-change' : 'neg-change'}">${etf.r250 >= 0 ? '+' : ''}${etf.r250.toFixed(1)}%</td>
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
        const portfolio = portfolios.find(p => p.id === pId);
        if (!portfolio) return;

        const length = timeframeDays;
        const dateLabels = generateTradingDates(length);
        const startingCapital = 10000;

        chartMainTitle.textContent = `Backtesting: ${portfolio.name}`;

        // Calculate weighted daily price curves
        const portfolioCurve = [];
        const benchmarkCurve = [];

        const stx40Benchmark = etfs.find(e => e.ticker === "STX40");
        const benchmarkPrices = stx40Benchmark.history.slice(-length);
        const benchmarkBase = benchmarkPrices[0];

        // Loop daily intervals
        for (let d = 0; d < length; d++) {
            let dayValue = 0;

            // Backtest Portfolio
            Object.entries(portfolio.allocations).forEach(([ticker, weight]) => {
                const etf = etfs.find(e => e.ticker === ticker);
                if (!etf) return;

                const assetPrices = etf.history.slice(-length);
                const assetBase = assetPrices[0];
                const L = assetPrices.length;
                const assetVal = d < (length - L) ? assetBase : assetPrices[d - (length - L)];

                // Growth of this portion of capital
                const allocationCapital = startingCapital * (weight / 100);
                dayValue += allocationCapital * (assetVal / assetBase);
            });

            portfolioCurve.push(parseFloat(dayValue.toFixed(2)));

            // Backtest Benchmark (STX40 Index)
            const benchmarkVal = startingCapital * (benchmarkPrices[d] / benchmarkBase);
            benchmarkCurve.push(parseFloat(benchmarkVal.toFixed(2)));
        }

        const datasets = [
            {
                label: `${portfolio.name} (Active)`,
                type: 'portfolio',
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
                type: 'benchmark',
                data: benchmarkCurve,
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
        chartSubTitle.textContent = `Growth of R10,000 invested over the last ${timeframeLabel} — [ Portfolio: ${portSign}${portfolioReturnPct.toFixed(1)}% • Benchmark: ${benchSign}${benchmarkReturnPct.toFixed(1)}% ]`;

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
                    option.textContent = `${etf.ticker} - ${etf.name} (${etf.issuer} • ${etf.risk} Risk • ${etf.assetClass})`;
                    builderAddSelect.appendChild(option);
                }
            }
        });
    }

    function addEtfToCustomPortfolio() {
        const ticker = builderAddSelect.value;
        if (!ticker) return;

        // Add with default 0% allocation
        customAllocations[ticker] = 0;

        // Re-populate select dropdown to filter out added asset
        populateBuilderSelectOptions();

        // Render sliders
        renderCustomSliders();

        // Recalculate weights
        recalculateCustomPortfolio();
    }

    function removeEtfFromCustomPortfolio(ticker) {
        delete customAllocations[ticker];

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
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            // Attach decrement/increment button listeners
            sliderRow.querySelector(".minus-btn").addEventListener("click", () => {
                let newVal = parseInt(slider.value) - 1;
                if (newVal < 0) newVal = 0;
                slider.value = newVal;
                customAllocations[ticker] = newVal;
                document.getElementById(`val-tag-${ticker}`).textContent = `${newVal}%`;
                recalculateCustomPortfolio();
            });

            sliderRow.querySelector(".plus-btn").addEventListener("click", () => {
                let newVal = parseInt(slider.value) + 1;
                if (newVal > 100) newVal = 100;
                slider.value = newVal;
                customAllocations[ticker] = newVal;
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
            weighted1yRet += etf.r250 * decimalWeight;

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

            const minLen = Math.min(...universe.map(e => e.history.length));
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

        const minLen = Math.min(...universe.map(e => e.history.length));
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
        const length = timeframeDays;
        const dateLabels = generateTradingDates(length);
        const startingCapital = 10000;

        chartMainTitle.textContent = `Backtesting: Custom Portfolio`;
        // Subtitle is dynamically generated below based on actual returns

        // Calculate weighted daily price curves
        const portfolioCurve = [];
        const benchmarkCurve = [];

        const stx40Benchmark = etfs.find(e => e.ticker === "STX40");
        const benchmarkPrices = stx40Benchmark.history.slice(-length);
        const benchmarkBase = benchmarkPrices[0];

        // Loop daily intervals
        for (let d = 0; d < length; d++) {
            let dayValue = 0;

            // Backtest Custom Allocations
            Object.entries(customAllocations).forEach(([ticker, weight]) => {
                const etf = etfs.find(e => e.ticker === ticker);
                if (!etf) return;

                const assetPrices = etf.history.slice(-length);
                const assetBase = assetPrices[0];
                const L = assetPrices.length;
                const assetVal = d < (length - L) ? assetBase : assetPrices[d - (length - L)];

                // Growth of this portion of capital
                const allocationCapital = startingCapital * (weight / 100);
                dayValue += allocationCapital * (assetVal / assetBase);
            });

            portfolioCurve.push(parseFloat(dayValue.toFixed(2)));

            // Backtest Benchmark (STX40 Index)
            const benchmarkVal = startingCapital * (benchmarkPrices[d] / benchmarkBase);
            benchmarkCurve.push(parseFloat(benchmarkVal.toFixed(2)));
        }

        const datasets = [
            {
                label: "My Custom Portfolio",
                type: 'custom_portfolio',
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
                type: 'benchmark',
                data: benchmarkCurve,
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
        chartSubTitle.textContent = `Growth of R10,000 invested over the last ${timeframeLabel} — [ Custom Portfolio: ${portSign}${portfolioReturnPct.toFixed(1)}% • Benchmark: ${benchSign}${benchmarkReturnPct.toFixed(1)}% ]`;

        renderChart(dateLabels, datasets, "ZAR");
    }

    // --- EVENT LISTENERS REGISTRY ---

    function setupEventListeners() {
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
                    chartModeToggle.classList.add("hide");

                    // Re-render chart to fit new width
                    if (chartMode === "comparison") {
                        drawComparisonChart();
                    } else {
                        drawDefaultChart();
                    }
                } else if (targetTab === "portfolios") {
                    explorerPanel.classList.add("hide");
                    portfoliosPanel.classList.remove("hide");
                    chartModeToggle.classList.remove("hide");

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
                }
            });
        }

        // Explorer filters inputs
        searchInput.addEventListener("input", renderEtfCards);
        riskSelect.addEventListener("change", renderEtfCards);
        issuerSelect.addEventListener("change", renderEtfCards);
        sortSelect.addEventListener("change", renderEtfCards);

        // Class Chips click handlers
        classChips.addEventListener("click", (e) => {
            const chip = e.target.closest(".chip");
            if (!chip) return;

            classChips.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
            chip.classList.add("active");
            activeClassFilter = chip.dataset.class;

            renderEtfCards();
        });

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

        // Backtest custom portfolio click
        backtestCustomBtn.addEventListener("click", backtestCustomPortfolio);

        // Chart Mode buttons click listeners
        btnModeBacktest.addEventListener("click", () => {
            btnModeBacktest.classList.add("active");
            btnModeFrontier.classList.remove("active");
            if (activePortfolioId === "custom") {
                backtestCustomPortfolio();
            } else {
                backtestPortfolio(activePortfolioId);
            }
        });

        btnModeFrontier.addEventListener("click", () => {
            btnModeFrontier.classList.add("active");
            btnModeBacktest.classList.remove("active");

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

        // Toggle Register Custom ETF Form
        const openRegisterFormBtn = document.getElementById("open-register-form-btn");
        const registerFormContainer = document.getElementById("register-form-container");
        const cancelRegisterBtn = document.getElementById("cancel-register-btn");
        const customEtfForm = document.getElementById("custom-etf-form");

        openRegisterFormBtn.addEventListener("click", () => {
            registerFormContainer.classList.toggle("hide");
            if (!registerFormContainer.classList.contains("hide")) {
                document.getElementById("form-ticker").focus();
            }
        });

        cancelRegisterBtn.addEventListener("click", () => {
            registerFormContainer.classList.add("hide");
            customEtfForm.reset();
        });

        customEtfForm.addEventListener("submit", (e) => {
            e.preventDefault();

            const ticker = document.getElementById("form-ticker").value.trim().toUpperCase();
            const name = document.getElementById("form-name").value.trim();
            const issuer = document.getElementById("form-issuer").value;
            const assetClass = document.getElementById("form-class").value;
            const risk = document.getElementById("form-risk").value;
            const ter = parseFloat(document.getElementById("form-ter").value);
            const yieldVal = parseFloat(document.getElementById("form-yield").value);
            const price = parseFloat(document.getElementById("form-price").value);
            const desc = document.getElementById("form-desc").value.trim();

            // Validate Ticker uniqueness
            if (etfs.some(etf => etf.ticker === ticker)) {
                alert(`Error: JSE ETF with ticker code '${ticker}' is already registered! Please use a unique ticker.`);
                return;
            }

            // Construct new ETF
            const newEtf = {
                ticker,
                name,
                issuer,
                assetClass,
                risk,
                ter,
                yield: yieldVal,
                inception: new Date().toISOString().split('T')[0],
                startPrice: price,
                description: desc
            };

            // Call pricing engine
            newEtf.history = generatePriceHistory(newEtf);

            // Compute statistics
            const current = newEtf.history[newEtf.history.length - 1];
            const d30 = newEtf.history[newEtf.history.length - 21] || newEtf.history[0];
            const d90 = newEtf.history[newEtf.history.length - 63] || newEtf.history[0];
            const d180 = newEtf.history[newEtf.history.length - 126] || newEtf.history[0];
            const d250 = newEtf.history[0];

            newEtf.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
            newEtf.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
            newEtf.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
            newEtf.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));

            // Enrich with custom dividend frequency and top 10 holdings
            enrichEtfMetadata(newEtf);

            // Push to memory
            etfs.push(newEtf);

            // Refresh UI components
            populateIssuerDropdowns();
            renderEtfCards();
            populateBuilderSelectOptions();
            showEtfDetails(ticker);

            // Clear the chart and auto compare the newly created ETF
            chartMode = "comparison";
            selectedEtfs = [ticker];
            updateComparisonChips();
            drawComparisonChart();

            // Close panel and reset inputs
            customEtfForm.reset();
            registerFormContainer.classList.add("hide");

            alert(`JSE ETF '${ticker}' has been successfully registered and generated. It has been plotted on the chart and loaded in the Registry & Custom Builder!`);
        });

        // Export Monthly Performance Matrix to Excel (CSV)
        const exportMatrixBtn = document.getElementById("export-matrix-excel-btn");
        if (exportMatrixBtn) {
            exportMatrixBtn.addEventListener("click", () => {
                const table = document.getElementById("returns-matrix-table");
                if (!table) return;

                const csv = [];
                // 1. Get Headers
                const headers = Array.from(table.querySelectorAll("thead th")).map(th => {
                    return `"${th.innerText.replace(/"/g, '""').trim()}"`;
                });
                csv.push(headers.join(","));

                // 2. Get Rows
                const rows = table.querySelectorAll("tbody tr");
                rows.forEach(row => {
                    const cells = Array.from(row.querySelectorAll("td")).map(td => {
                        let text = td.innerText.trim();
                        // Escape double quotes
                        return `"${text.replace(/"/g, '""')}"`;
                    });
                    csv.push(cells.join(","));
                });

                // 3. Download CSV file with BOM for Excel UTF-8 compliance
                const csvContent = "\uFEFF" + csv.join("\n");
                const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
                const url = URL.createObjectURL(blob);
                const link = document.createElement("a");
                link.setAttribute("href", url);
                link.setAttribute("download", `JSE_ETF_Performance_Matrix_${new Date().toISOString().split('T')[0]}.csv`);
                link.style.visibility = 'hidden';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            });
        }
    }

    // --- LAUNCH APPLICATION ---
    init();
});
