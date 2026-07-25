/**
 * js/modules/optimizer.js
 * Modern Portfolio Theory engine: Markowitz efficient frontier simulation,
 * optimizer checklist UI, and copy/paste weight utilities.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb } from "../core/utils.js";
import { drawEfficientFrontier, showChartOverlay } from "./chart.js";



    async function computeAiPortfolioData() {
        // Sort ETFs by their real 1-year return (r250) which was patched from DB on startup.
        // HARD RULE: only positive trailing-year returns allowed in the growth engine.
        const sortedEtfs = [...etfs]
            .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.r250 > 0)
            .sort((a, b) => b.r250 - a.r250);

        // Top-8 by 1-year return — name/ticker irrelevant, performance decides
        const universe = sortedEtfs.slice(0, 8);
        const n = universe.length;
        if (n === 0) return;

        // Lazy-load history for any of the top 8 ETFs that don't have real database history yet
        const pendingTickers = universe.filter(e => e.needsDbHistoryFetch).map(e => e.ticker);
        if (pendingTickers.length > 0) {
            console.log(`[optimizer] Lazy loading real history for AI portfolio candidates: ${pendingTickers.join(', ')}`);
            await Promise.all(pendingTickers.map(t => ensureEtfHistoryLoaded(t)));
        }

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

        const optRunBtn = document.getElementById("opt-run-btn");
        const originalBtnContent = optRunBtn ? optRunBtn.innerHTML : "Run Markowitz Solver";

        if (optRunBtn) {
            optRunBtn.disabled = true;
            optRunBtn.innerHTML = '<span class="pulse-dot" style="display:inline-block; width:8px; height:8px; background:#00f2fe; margin-right:6px; box-shadow:0 0 6px #00f2fe;"></span> Solving...';
        }

        const projectionSec = document.getElementById("optimizer-projection-section");
        if (projectionSec) projectionSec.classList.add("hide");

        // Preload any missing history from Supabase in parallel
        await Promise.all(optimizerSelectedTickers.map(t => ensureEtfHistoryLoaded(t)));

        const universe = optimizerSelectedTickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        const n = universe.length;
        if (n < 2) {
            if (optRunBtn) {
                optRunBtn.disabled = false;
                optRunBtn.innerHTML = originalBtnContent;
            }
            return;
        }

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
                covMatrix[i][j] = len > 1 ? covSum / (len - 1) : 0;
            }
        }

        // 3. Monte Carlo Search Parameters
        const rfInput = document.getElementById("opt-rf-rate");
        const rfVal = rfInput ? parseFloat(rfInput.value) / 100 : 0.07;
        const simInput = document.getElementById("opt-sim-count");
        const simCount = simInput ? parseInt(simInput.value) : 3000;

        // Dynamic deterministic RNG seed
        const seed = "markowitz-frontier-simulation";
        let initialHash = 0;
        for (let i = 0; i < seed.length; i++) initialHash = seed.charCodeAt(i) + ((initialHash << 5) - initialHash);

        const processMptResults = (payload) => {
            const {
                frontierPoints,
                simulations,
                bestSharpe,
                msWeights,
                msReturn,
                msVol,
                minVol,
                mvWeights,
                mvReturn,
                mvVol
            } = payload;

            // Store results in global state
            state.optimizerSimulations = simulations;
            state.optimizerFrontierPoints = frontierPoints;
            state.optimizerOptimalPoint = {
                x: parseFloat((msVol * 100).toFixed(2)),
                y: parseFloat((msReturn * 100).toFixed(2)),
                label: "Max Sharpe Ratio Optimal"
            };
            state.optimizerMinVolPoint = {
                x: parseFloat((mvVol * 100).toFixed(2)),
                y: parseFloat((mvReturn * 100).toFixed(2)),
                label: "Minimum Risk Portfolio"
            };

            state.optimizerOptimalWeights = msWeights;
            state.optimizerMinVolWeights = mvWeights;
            state.optimizerResultsTickers = universe.map(e => e.ticker);

            window.optimizerFrontierPoints = frontierPoints;
            window.optimizerOptimalPoint = state.optimizerOptimalPoint;
            window.optimizerMinVolPoint = state.optimizerMinVolPoint;

            // Render Outputs in UI
            const msRetEl = document.getElementById("opt-ms-return");
            if (msRetEl) msRetEl.textContent = (msReturn * 100).toFixed(1) + "%";
            const msVolEl = document.getElementById("opt-ms-vol");
            if (msVolEl) msVolEl.textContent = (msVol * 100).toFixed(1) + "%";
            const msSharpeEl = document.getElementById("opt-ms-sharpe");
            if (msSharpeEl) msSharpeEl.textContent = bestSharpe.toFixed(2);
            const msWeightsEl = document.getElementById("opt-ms-weights-container");
            if (msWeightsEl) msWeightsEl.innerHTML = formatPortfolioWeights(universe, msWeights);

            const mvRetEl = document.getElementById("opt-mv-return");
            if (mvRetEl) mvRetEl.textContent = (mvReturn * 100).toFixed(1) + "%";
            const mvVolEl = document.getElementById("opt-mv-vol");
            if (mvVolEl) mvVolEl.textContent = (mvVol * 100).toFixed(1) + "%";
            const mvSharpeEl = document.getElementById("opt-mv-sharpe");
            if (mvSharpeEl) mvSharpeEl.textContent = (mvVol > 0.0001 ? (mvReturn - rfVal) / mvVol : -99).toFixed(2);
            const mvWeightsEl = document.getElementById("opt-mv-weights-container");
            if (mvWeightsEl) mvWeightsEl.innerHTML = formatPortfolioWeights(universe, mvWeights);

            // Set up Risk Sandbox Slider constraints
            setupRiskSlider(mvVol * 100, Math.max(...simulations.map(s => s.x)));

            // Plot Efficient Frontier Chart
            if (window.drawEfficientFrontier) {
                window.drawEfficientFrontier(state.optimizerFrontierPoints, state.optimizerOptimalPoint, null, state.optimizerMinVolPoint);
            }

            // Restore button UI
            if (optRunBtn) {
                optRunBtn.disabled = false;
                optRunBtn.innerHTML = originalBtnContent;
                if (window.lucide) lucide.createIcons();
            }
        };

        // Inline MPT Fallback
        const runInlineSolver = () => {
            let bestSharpe = -Infinity;
            let msWeights = null, msReturn = 0, msVol = 0;
            let minVol = Infinity, mvWeights = null, mvReturn = 0, mvVol = 0;
            const simulations = [], frontierPoints = [];

            let hash = initialHash;
            function deterministicRng() {
                let x = Math.sin(hash++) * 10000;
                return x - Math.floor(x);
            }
            const sampleFactor = simCount >= 5000 ? 8 : 4;

            for (let sim = 0; sim < simCount; sim++) {
                let rawWeights = [], sumWeights = 0;
                for (let i = 0; i < n; i++) {
                    const w = deterministicRng();
                    rawWeights.push(w);
                    sumWeights += w;
                }
                const weights = rawWeights.map(w => w / sumWeights);

                let portDailyReturn = 0;
                for (let i = 0; i < n; i++) portDailyReturn += weights[i] * meanReturns[i];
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

                const xVal = parseFloat((portVolAnnual * 100).toFixed(2));
                const yVal = parseFloat((portReturnAnnual * 100).toFixed(2));
                const point = { x: xVal, y: yVal, weights: weights, sharpe: sharpe };
                simulations.push(point);

                if (sim % sampleFactor === 0 && portVolAnnual > 0) {
                    frontierPoints.push({ x: xVal, y: yVal, weights: weights, sharpe: sharpe });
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

            processMptResults({
                frontierPoints,
                simulations,
                bestSharpe,
                msWeights,
                msReturn,
                msVol,
                minVol,
                mvWeights,
                mvReturn,
                mvVol
            });
        };

        try {
            const worker = new Worker('js/workers/mpt.worker.js');
            worker.postMessage({ meanReturns, covMatrix, rfVal, simCount, n, initialHash });
            worker.onmessage = function(e) {
                processMptResults(e.data);
                worker.terminate();
            };
            worker.onerror = function(err) {
                console.warn("MPT Web Worker Error, using inline fallback:", err);
                runInlineSolver();
                worker.terminate();
            };
        } catch (err) {
            console.warn("Could not spin up MPT Worker, using inline fallback:", err);
            runInlineSolver();
        }
    }

    function setupRiskSlider(minVol, maxVol, customSimulations, customTickers) {
        const sliderSection = document.getElementById("opt-interactive-risk-section");
        const slider = document.getElementById("opt-risk-slider");
        const label = document.getElementById("opt-risk-slider-label");
        const sandboxCard = document.getElementById("opt-sandbox-card");

        if (!slider || !sliderSection) return;

        sliderSection.classList.remove("hide");
        if (sandboxCard) sandboxCard.style.display = "block";

        const simList = (customSimulations && customSimulations.length > 0) ? customSimulations : (optimizerSimulations || []);
        const tickersList = (customTickers && customTickers.length > 0) ? customTickers : (optimizerResultsTickers || []);

        if (simList.length === 0) return;

        const vols = simList.map(s => s.x).filter(v => v !== undefined && !isNaN(v));
        const effectiveMinVol = (minVol !== undefined && !isNaN(minVol)) ? minVol : (vols.length > 0 ? Math.min(...vols) : 5);
        const effectiveMaxVol = (maxVol !== undefined && !isNaN(maxVol)) ? maxVol : (vols.length > 0 ? Math.max(...vols) : 25);

        slider.min = 0;
        slider.max = 100;

        // Position slider to match selected portfolio's volatility target
        const currentTargetVol = (window.customCurrentPoint && !isNaN(window.customCurrentPoint.x) && window.customCurrentPoint.x > 0)
            ? window.customCurrentPoint.x 
            : (effectiveMinVol + 0.5 * (effectiveMaxVol - effectiveMinVol));

        const initPct = (effectiveMaxVol > effectiveMinVol) 
            ? Math.min(100, Math.max(0, Math.round(((currentTargetVol - effectiveMinVol) / (effectiveMaxVol - effectiveMinVol)) * 100)))
            : 50;

        slider.value = initPct;

        const updateSandbox = () => {
            const pct = parseInt(slider.value) / 100;
            const targetVol = effectiveMinVol + pct * (effectiveMaxVol - effectiveMinVol);
            
            if (label) label.textContent = `Target Annual Volatility: ${targetVol.toFixed(1)}%`;

            let closest = null;
            let minDiff = Infinity;
            simList.forEach(sim => {
                const diff = Math.abs(sim.x - targetVol);
                if (diff < minDiff) {
                    minDiff = diff;
                    closest = sim;
                }
            });

            if (closest) {
                if (sandboxCard) sandboxCard.style.display = "block";
                const retEl = document.getElementById("opt-sb-return");
                const histRetEl = document.getElementById("opt-sb-hist-return");
                const volEl = document.getElementById("opt-sb-vol");
                const sharpeEl = document.getElementById("opt-sb-sharpe");

                let displayVol = closest.x;
                let displayRet = closest.y;

                // Match exact portfolio metrics when slider is at initial target
                if (window.customCurrentPoint && Math.abs(targetVol - window.customCurrentPoint.x) < 0.6) {
                    displayVol = window.customCurrentPoint.x;
                    displayRet = window.customCurrentPoint.y;
                }

                if (retEl) retEl.textContent = `${displayRet.toFixed(1)}%`;
                if (volEl) volEl.textContent = `${displayVol.toFixed(1)}%`;
                if (sharpeEl) {
                    const sharpeVal = displayVol > 0 ? ((displayRet - 7.0) / displayVol) : 0;
                    sharpeEl.textContent = sharpeVal.toFixed(2);
                }

                const universe = tickersList.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
                
                // Calculate constituent-weighted 1-year trailing historical return using real ETF r250 & history
                if (histRetEl && universe.length > 0 && closest.weights) {
                    let weightedHist1y = 0;
                    universe.forEach((etf, idx) => {
                        const w = closest.weights[idx] || 0;
                        let r1y = 0;
                        if (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) {
                            r1y = etf.r250;
                        } else if (etf.history && Array.isArray(etf.history) && etf.history.length >= 2) {
                            const prices = etf.history;
                            const latest = prices[prices.length - 1];
                            const base = prices[Math.max(0, prices.length - 250)];
                            if (base > 0) r1y = ((latest - base) / base) * 100;
                        }
                        weightedHist1y += w * r1y;
                    });
                    const sign = weightedHist1y >= 0 ? "+" : "";
                    histRetEl.textContent = `${sign}${weightedHist1y.toFixed(1)}%`;
                }

                const weightsContainer = document.getElementById("opt-sb-weights-container");
                if (weightsContainer) {
                    weightsContainer.innerHTML = formatPortfolioWeights(universe, closest.weights);
                }
                
                optimizerCurrentPoint = { x: displayVol, y: displayRet, label: `Custom Target (Vol: ${displayVol.toFixed(1)}%)` };
                optimizerCurrentWeights = closest.weights;

                const isFrontierActive = (window.state && window.state.chartMode === "frontier") || 
                                         window.chartMode === "frontier" || 
                                         (document.getElementById("btn-mode-frontier") && document.getElementById("btn-mode-frontier").classList.contains("active"));

                if (isFrontierActive && window.drawEfficientFrontier) {
                    const frontierPoints = window.optimizerFrontierPoints || window.customFrontierPoints || simList;
                    const optimalPoint = window.optimizerOptimalPoint || window.customOptimalPoint;
                    window.drawEfficientFrontier(frontierPoints, optimalPoint, optimizerCurrentPoint, window.optimizerMinVolPoint || window.customMinVolPoint);
                }

                if (window.runMonteCarloProjection) {
                    window.runMonteCarloProjection(displayRet / 100, displayVol / 100);
                }
            }
        };

        slider.removeEventListener("input", updateSandbox);
        slider.addEventListener("input", updateSandbox);
        updateSandbox();
    }

    function loadOptimizerWeightsIntoBuilder(type) {
        let weights = null;
        let tickers = (optimizerResultsTickers && optimizerResultsTickers.length > 0) ? optimizerResultsTickers : (window.customAllocations ? Object.keys(window.customAllocations) : []);
        let universe = tickers.map(t => etfs.find(e => e.ticker === t)).filter(d => d !== undefined);
        
        if (type === "ms") {
            weights = optimizerOptimalWeights;
        } else if (type === "mv") {
            weights = optimizerMinVolWeights;
        } else if (type === "sb") {
            weights = optimizerCurrentWeights;
        }

        if (!weights || weights.length !== universe.length) return;

        const allocations = {};
        let totalPct = 0;
        universe.forEach((etf, idx) => {
            const pct = Math.round(weights[idx] * 100);
            allocations[etf.ticker] = pct;
            totalPct += pct;
        });

        if (totalPct !== 100 && universe.length > 0) {
            const diff = 100 - totalPct;
            allocations[universe[0].ticker] += diff;
        }

        const newAllocations = {};
        Object.entries(allocations).forEach(([ticker, pct]) => {
            if (pct >= 0) {
                newAllocations[ticker] = pct;
            }
        });
        window.customAllocations = newAllocations;
        saveCustomAllocations();

        if (window.populateBuilderSelectOptions) window.populateBuilderSelectOptions();
        if (window.renderCustomSliders) window.renderCustomSliders();
        if (window.recalculateCustomPortfolio) window.recalculateCustomPortfolio();
        if (window.backtestCustomPortfolio) window.backtestCustomPortfolio();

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
        const newAllocations = {};
        Object.entries(allocations).forEach(([ticker, pct]) => {
            const etf = etfs.find(e => e.ticker === ticker);
            if (etf) {
                newAllocations[ticker] = pct;
            }
        });
        window.customAllocations = newAllocations;
        saveCustomAllocations();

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

    // ─── MONTE CARLO GROWTH PROJECTIONS ──────────────────────────────────────
    let projectionChartInstance = null;

    function runMonteCarloProjection(mu, sigma) {
        const canvas = document.getElementById("projectionChart");
        const section = document.getElementById("optimizer-projection-section");
        if (!canvas || !section) return;

        section.classList.remove("hide");

        const startingCapital = 10000;
        const simCount = 1000;
        const steps = 60; // 5 years * 12 months
        const dt = 1 / 12;

        let trajectories = [];
        for (let i = 0; i < simCount; i++) {
            trajectories.push(startingCapital);
        }

        const p10 = [startingCapital];
        const p50 = [startingCapital];
        const p90 = [startingCapital];

        for (let step = 1; step <= steps; step++) {
            for (let i = 0; i < simCount; i++) {
                const z = boxMullerRng();
                const growth = Math.exp((mu - 0.5 * sigma * sigma) * dt + sigma * Math.sqrt(dt) * z);
                trajectories[i] = trajectories[i] * growth;
            }
            const sorted = [...trajectories].sort((a, b) => a - b);
            p10.push(parseFloat(sorted[Math.floor(simCount * 0.1)].toFixed(2)));
            p50.push(parseFloat(sorted[Math.floor(simCount * 0.5)].toFixed(2)));
            p90.push(parseFloat(sorted[Math.floor(simCount * 0.9)].toFixed(2)));
        }

        const labels = [];
        for (let i = 0; i <= steps; i++) {
            if (i % 12 === 0) {
                labels.push(`Year ${i / 12}`);
            } else {
                labels.push(`Month ${i}`);
            }
        }

        if (projectionChartInstance) {
            projectionChartInstance.destroy();
        }

        projectionChartInstance = new Chart(canvas.getContext("2d"), {
            type: "line",
            data: {
                labels: labels,
                datasets: [
                    {
                        label: "Optimistic Pathway (90th Percentile)",
                        data: p90,
                        borderColor: "#10b981",
                        backgroundColor: "rgba(16, 185, 129, 0.03)",
                        borderWidth: 2,
                        pointRadius: 0,
                        tension: 0.2,
                        fill: false
                    },
                    {
                        label: "Median Pathway (50th Percentile)",
                        data: p50,
                        borderColor: "#00f2fe",
                        backgroundColor: "rgba(0, 242, 254, 0.03)",
                        borderWidth: 2.5,
                        pointRadius: 0,
                        tension: 0.2,
                        fill: false
                    },
                    {
                        label: "Conservative Pathway (10th Percentile)",
                        data: p10,
                        borderColor: "#ef4444",
                        backgroundColor: "rgba(239, 68, 68, 0.03)",
                        borderWidth: 2,
                        pointRadius: 0,
                        tension: 0.2,
                        fill: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        display: true,
                        position: "top",
                        labels: { color: "#94a3b8", font: { family: "Outfit", size: 10, weight: 600 } }
                    },
                    tooltip: {
                        enabled: true,
                        backgroundColor: "rgba(15,22,42,0.95)",
                        titleFont: { family: "Outfit", weight: 700 },
                        bodyFont: { family: "Outfit" },
                        callbacks: {
                            label: function(context) {
                                return `${context.dataset.label}: R${context.parsed.y.toLocaleString("en-ZA", { maximumFractionDigits: 0 })}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { color: "rgba(255,255,255,0.02)" },
                        ticks: {
                            color: "#64748b",
                            font: { family: "Outfit", size: 9 },
                            callback: function(value, index) {
                                return index % 12 === 0 ? `Year ${index / 12}` : "";
                            }
                        }
                    },
                    y: {
                        grid: { color: "rgba(255,255,255,0.02)" },
                        ticks: {
                            color: "#64748b",
                            font: { family: "Outfit", size: 9 },
                            callback: (value) => `R${(value / 1000).toFixed(0)}k`
                        }
                    }
                }
            }
        });
    }

    function boxMullerRng() {
        let u = 0, v = 0;
        while(u === 0) u = Math.random();
        while(v === 0) v = Math.random();
        return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
    }


// ─── Global Bindings ───
window.computeAiPortfolioData = computeAiPortfolioData;
window.populateOptimizerChecklist = populateOptimizerChecklist;
window.updateSelectedCount = updateSelectedCount;
window.formatPortfolioWeights = formatPortfolioWeights;
window.runMarkowitzOptimization = runMarkowitzOptimization;
window.setupRiskSlider = setupRiskSlider;
window.loadOptimizerWeightsIntoBuilder = loadOptimizerWeightsIntoBuilder;
window.copyOptimizerWeights = copyOptimizerWeights;
window.parseWeightsText = parseWeightsText;
window.applyAllocationsToBuilder = applyAllocationsToBuilder;
window.promptManualPaste = promptManualPaste;
window.pasteCopiedWeightsIntoBuilder = pasteCopiedWeightsIntoBuilder;

export {
  computeAiPortfolioData,
  populateOptimizerChecklist,
  updateSelectedCount,
  formatPortfolioWeights,
  runMarkowitzOptimization,
  setupRiskSlider,
  loadOptimizerWeightsIntoBuilder,
  copyOptimizerWeights,
  parseWeightsText,
  applyAllocationsToBuilder,
  promptManualPaste,
  pasteCopiedWeightsIntoBuilder
};
