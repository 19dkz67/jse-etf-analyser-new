/**
 * js/modules/optimizer.js
 * Modern Portfolio Theory engine: Markowitz efficient frontier simulation,
 * optimizer checklist UI, and copy/paste weight utilities.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline } from "../core/db.js";
import { filterPriceOutliers, calculateYtdReturn, generateTradingDates, hexToRgb } from "../core/utils.js";
import { drawEfficientFrontier, showChartOverlay } from "./chart.js";
import {
    calculateDailyReturns,
    calculateCovarianceMatrix,
    calculatePortfolioVariance,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateCalmarRatio,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";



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
            const returns = calculateDailyReturns(prices);
            dailyReturns.push(returns);
            const sum = returns.reduce((a, b) => a + b, 0);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        const covMatrix = calculateCovarianceMatrix(dailyReturns, false);

        const riskFreeRateAnnual = DEFAULT_SA_RISK_FREE_RATE;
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

            const portVariance = calculatePortfolioVariance(weights, covMatrix);
            const portVolDaily = Math.sqrt(Math.max(0, portVariance));
            const portVolAnnual = portVolDaily * Math.sqrt(250);

            const sharpe = portVolAnnual > 0.0001 ? calculateSharpeRatio(portReturnAnnual, portVolAnnual, riskFreeRateAnnual) : -99;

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

        // Determine initial selected tickers from active portfolio or explicit selection
        let initialTickers = [];
        if (state && Array.isArray(state.optimizerSelectedTickers) && state.optimizerSelectedTickers.length > 0) {
            initialTickers = [...state.optimizerSelectedTickers];
        } else if (state && state.customAllocations && typeof state.customAllocations === "object" && Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0) {
            initialTickers = Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0);
        } else {
            try {
                const sess = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_etf_session_custom_allocations") : null;
                if (sess) {
                    const parsed = JSON.parse(sess);
                    if (parsed && typeof parsed === "object") {
                        const keys = Object.keys(parsed).filter(t => (parsed[t] || 0) > 0);
                        if (keys.length > 0) initialTickers = keys;
                    }
                }
            } catch (e) {}
        }

        if (initialTickers.length < 2) {
            initialTickers = ["STX40", "SYGP", "CSEOM", "NFEMOM", "STXIND"];
        }

        const defaultSelected = initialTickers;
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
            const returns = calculateDailyReturns(prices);
            dailyReturns.push(returns);
            const sum = returns.reduce((a, b) => a + b, 0);
            meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
        });

        // 2. Read User Optimization Objective, Covariance Estimator, and Regulatory Constraints
        const objSelect = document.getElementById("opt-objective-function");
        const objective = objSelect ? objSelect.value : "sharpe";

        const covSelect = document.getElementById("opt-cov-method");
        const covMethod = covSelect ? covSelect.value : "ledoit_wolf";

        const maxWeightSelect = document.getElementById("opt-max-weight-cap");
        const maxSingleAssetWeight = maxWeightSelect ? parseFloat(maxWeightSelect.value) : 1.0;

        const reg28Toggle = document.getElementById("opt-reg28-toggle");
        const enforceReg28 = reg28Toggle ? reg28Toggle.checked : false;

        const assetMetas = universe.map(e => ({
            ticker: e.ticker,
            assetClass: e.assetClass || "SA Equity",
            isOffshore: Boolean(e.isOffshore || (e.assetClass || "").includes("Global") || ["SYG500", "STXWDM", "SYGEU", "STXEMG", "GLD"].includes(e.ticker))
        }));

        // 3. Calculate Covariance Matrix with robust Shrinkage and Regularization safeguards
        const covMatrix = calculateCovarianceMatrix(
            dailyReturns,
            false,
            250,
            {
                shrinkage: covMethod === "ledoit_wolf",
                shrinkageIntensity: 0.20,
                regularize: covMethod === "ridge" || covMethod === "ledoit_wolf",
                regularizeLambda: 1e-4
            }
        );

        // 4. Monte Carlo Search Parameters
        const rfInput = document.getElementById("opt-rf-rate");
        const rfVal = rfInput ? parseFloat(rfInput.value) / 100 : DEFAULT_SA_RISK_FREE_RATE;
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
                msSortino,
                msCalmar,
                msCvar,
                minVol,
                mvWeights,
                mvReturn,
                mvVol,
                mvSortino,
                mvCalmar,
                mvCvar,
                msReg28Compliant,
                mvReg28Compliant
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
            const msSortEl = document.getElementById("opt-ms-sortino");
            if (msSortEl) msSortEl.textContent = (typeof msSortino === "number" ? msSortino.toFixed(2) : "--");
            const msCalEl = document.getElementById("opt-ms-calmar");
            if (msCalEl) msCalEl.textContent = (typeof msCalmar === "number" ? msCalmar.toFixed(2) : "--");
            const msCvarEl = document.getElementById("opt-ms-cvar");
            if (msCvarEl) msCvarEl.textContent = (typeof msCvar === "number" ? ("-" + msCvar.toFixed(1) + "%") : "--");

            const objectiveLabels = {
                sharpe: "Max Sharpe Ratio",
                sortino: "Max Sortino Ratio",
                calmar: "Max Calmar Ratio",
                cvar: "Min CVaR 95%",
                min_vol: "Global Min Volatility",
                risk_parity: "Risk Parity (ERC)",
                max_div: "Max Diversification"
            };
            const msBadgeEl = document.getElementById("opt-ms-badge");
            if (msBadgeEl) msBadgeEl.textContent = objectiveLabels[objective] || "Optimal Target";

            const msRegBadge = document.getElementById("opt-ms-reg28-badge");
            if (msRegBadge) {
                if (msReg28Compliant !== false) {
                    msRegBadge.textContent = "Reg 28 Pass";
                    msRegBadge.style.color = "#10b981";
                    msRegBadge.style.background = "rgba(16,185,129,0.1)";
                    msRegBadge.style.borderColor = "rgba(16,185,129,0.3)";
                } else {
                    msRegBadge.textContent = "Reg 28 Warning";
                    msRegBadge.style.color = "#f59e0b";
                    msRegBadge.style.background = "rgba(245,158,11,0.1)";
                    msRegBadge.style.borderColor = "rgba(245,158,11,0.3)";
                }
            }

            const msWeightsEl = document.getElementById("opt-ms-weights-container");
            if (msWeightsEl) msWeightsEl.innerHTML = formatPortfolioWeights(universe, msWeights);

            const mvRetEl = document.getElementById("opt-mv-return");
            if (mvRetEl) mvRetEl.textContent = (mvReturn * 100).toFixed(1) + "%";
            const mvVolEl = document.getElementById("opt-mv-vol");
            if (mvVolEl) mvVolEl.textContent = (mvVol * 100).toFixed(1) + "%";
            const mvSharpeEl = document.getElementById("opt-mv-sharpe");
            if (mvSharpeEl) mvSharpeEl.textContent = (mvVol > 0.0001 ? (mvReturn - rfVal) / mvVol : -99).toFixed(2);
            const mvSortEl = document.getElementById("opt-mv-sortino");
            if (mvSortEl) mvSortEl.textContent = (typeof mvSortino === "number" ? mvSortino.toFixed(2) : "--");
            const mvCalEl = document.getElementById("opt-mv-calmar");
            if (mvCalEl) mvCalEl.textContent = (typeof mvCalmar === "number" ? mvCalmar.toFixed(2) : "--");
            const mvCvarEl = document.getElementById("opt-mv-cvar");
            if (mvCvarEl) mvCvarEl.textContent = (typeof mvCvar === "number" ? ("-" + mvCvar.toFixed(1) + "%") : "--");

            const mvRegBadge = document.getElementById("opt-mv-reg28-badge");
            if (mvRegBadge) {
                if (mvReg28Compliant !== false) {
                    mvRegBadge.textContent = "Reg 28 Pass";
                    mvRegBadge.style.color = "#10b981";
                    mvRegBadge.style.background = "rgba(16,185,129,0.1)";
                    mvRegBadge.style.borderColor = "rgba(16,185,129,0.3)";
                } else {
                    mvRegBadge.textContent = "Reg 28 Warning";
                    mvRegBadge.style.color = "#f59e0b";
                    mvRegBadge.style.background = "rgba(245,158,11,0.1)";
                    mvRegBadge.style.borderColor = "rgba(245,158,11,0.3)";
                }
            }

            const mvWeightsEl = document.getElementById("opt-mv-weights-container");
            if (mvWeightsEl) mvWeightsEl.innerHTML = formatPortfolioWeights(universe, mvWeights);

            // Set up Risk Sandbox Slider constraints
            setupRiskSlider(mvVol * 100, Math.max(...simulations.map(s => s.x)));

            // Plot Efficient Frontier Chart
            if (window.drawEfficientFrontier) {
                window.drawEfficientFrontier(state.optimizerFrontierPoints, state.optimizerOptimalPoint, null, state.optimizerMinVolPoint);
            }

            // Automatically compute and render MPT Simplified Overlap report for Tangency solution
            setTimeout(() => {
                renderMptSimplifiedOverlap("ms");
            }, 100);

            // Restore button UI
            if (optRunBtn) {
                optRunBtn.disabled = false;
                optRunBtn.innerHTML = originalBtnContent;
                if (window.lucide) lucide.createIcons();
            }
        };

        // Inline MPT Fallback with Multi-Objective Quant Solvers
        const runInlineSolver = () => {
            let bestScore = -Infinity;
            let msWeights = null, msReturn = 0, msVol = 0, msSortino = 0, msCalmar = 0, msCvar = 0;
            let minVol = Infinity, mvWeights = null, mvReturn = 0, mvVol = 0, mvSortino = 0, mvCalmar = 0, mvCvar = 0;
            const simulations = [], frontierPoints = [];

            const individualVols = covMatrix.map((row, i) => Math.sqrt(Math.max(1e-10, row[i])));
            const tLen = Array.isArray(dailyReturns) && dailyReturns.length > 0 && Array.isArray(dailyReturns[0])
                ? dailyReturns[0].length
                : 0;

            function capWeights(w, maxCap) {
                if (maxCap >= 1.0 || maxCap < 1 / w.length) return w;
                let res = [...w];
                for (let iter = 0; iter < 10; iter++) {
                    let excess = 0, uncappedCount = 0;
                    for (let i = 0; i < res.length; i++) {
                        if (res[i] > maxCap) {
                            excess += (res[i] - maxCap);
                            res[i] = maxCap;
                        } else uncappedCount++;
                    }
                    if (excess <= 1e-6 || uncappedCount === 0) break;
                    const redistribute = excess / uncappedCount;
                    for (let i = 0; i < res.length; i++) {
                        if (res[i] < maxCap) res[i] += redistribute;
                    }
                }
                return res;
            }

            function isReg28Compliant(w) {
                if (!assetMetas || assetMetas.length !== w.length) return true;
                let totalEq = 0, totalOff = 0, totalProp = 0;
                for (let i = 0; i < w.length; i++) {
                    const meta = assetMetas[i] || {};
                    const cls = (meta.assetClass || "");
                    if (cls.includes("Equity")) totalEq += w[i];
                    if (meta.isOffshore || cls.includes("Global")) totalOff += w[i];
                    if (cls.includes("Property") || cls.includes("Real Estate")) totalProp += w[i];
                }
                return (totalEq <= 0.7501) && (totalOff <= 0.4501) && (totalProp <= 0.2501);
            }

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
                let weights = rawWeights.map(w => w / sumWeights);
                if (maxSingleAssetWeight < 1.0) weights = capWeights(weights, maxSingleAssetWeight);

                const reg28Pass = isReg28Compliant(weights);
                if (enforceReg28 && !reg28Pass) continue;

                let portDailyReturn = 0;
                for (let i = 0; i < n; i++) portDailyReturn += weights[i] * meanReturns[i];
                const portReturnAnnual = portDailyReturn * 250;

                const portVariance = calculatePortfolioVariance(weights, covMatrix);
                const portVolDaily = Math.sqrt(Math.max(0, portVariance));
                const portVolAnnual = portVolDaily * Math.sqrt(250);

                let downsideDevAnnual = portVolAnnual * 0.70;
                let maxDd = Math.max(0.01, portVolAnnual * 1.5);
                let cvar95 = portVolDaily * 1.645 * 1.25 * 100;

                if (tLen >= 10) {
                    let portReturnsDaily = new Float64Array(tLen);
                    for (let t = 0; t < tLen; t++) {
                        let rDay = 0;
                        for (let i = 0; i < n; i++) rDay += weights[i] * dailyReturns[i][t];
                        portReturnsDaily[t] = rDay;
                    }
                    let sumUnder = 0;
                    for (let t = 0; t < tLen; t++) {
                        if (portReturnsDaily[t] < 0) sumUnder += Math.pow(portReturnsDaily[t], 2);
                    }
                    downsideDevAnnual = Math.sqrt(sumUnder / (tLen - 1)) * Math.sqrt(250);

                    let peak = 1.0, current = 1.0, peakDd = 0;
                    for (let t = 0; t < tLen; t++) {
                        current *= (1 + portReturnsDaily[t]);
                        if (current > peak) peak = current;
                        const dd = (current - peak) / peak;
                        if (dd < peakDd) peakDd = dd;
                    }
                    maxDd = Math.max(0.01, Math.abs(peakDd));

                    const sortedR = Array.from(portReturnsDaily).sort((a, b) => a - b);
                    const cutoffIdx = Math.max(1, Math.floor(tLen * 0.05));
                    let tailSum = 0;
                    for (let t = 0; t < cutoffIdx; t++) tailSum += sortedR[t];
                    cvar95 = Math.abs((tailSum / cutoffIdx) * 100);
                }

                const sharpe = portVolAnnual > 0.0001 ? calculateSharpeRatio(portReturnAnnual, portVolAnnual, rfVal) : -99;
                const sortino = downsideDevAnnual > 0.0001 ? calculateSortinoRatio(portReturnAnnual, downsideDevAnnual, rfVal) : -99;
                const calmar = maxDd > 0.0001 ? calculateCalmarRatio(portReturnAnnual, maxDd) : 0;

                const weightedVolSum = weights.reduce((acc, w, i) => acc + w * individualVols[i], 0);
                const divRatio = portVolDaily > 0 ? (weightedVolSum / portVolDaily) : 1.0;

                let score = sharpe;
                if (objective === "sortino") score = sortino;
                else if (objective === "calmar") score = calmar;
                else if (objective === "cvar") score = -1 * cvar95;
                else if (objective === "min_vol") score = -1 * portVolAnnual;
                else if (objective === "max_div") score = divRatio;

                const xVal = parseFloat((portVolAnnual * 100).toFixed(2));
                const yVal = parseFloat((portReturnAnnual * 100).toFixed(2));
                const point = { x: xVal, y: yVal, weights, sharpe, sortino, calmar, cvar: cvar95 };
                simulations.push(point);

                if (sim % sampleFactor === 0 && portVolAnnual > 0) {
                    frontierPoints.push(point);
                }

                if (score > bestScore) {
                    bestScore = score;
                    msWeights = weights;
                    msReturn = portReturnAnnual;
                    msVol = portVolAnnual;
                    msSortino = sortino;
                    msCalmar = calmar;
                    msCvar = cvar95;
                }
                if (portVolAnnual < minVol) {
                    minVol = portVolAnnual;
                    mvWeights = weights;
                    mvReturn = portReturnAnnual;
                    mvVol = portVolAnnual;
                    mvSortino = sortino;
                    mvCalmar = calmar;
                    mvCvar = cvar95;
                }
            }

            const bestSharpe = msVol > 0.0001 ? calculateSharpeRatio(msReturn, msVol, rfVal) : 0;

            processMptResults({
                frontierPoints,
                simulations,
                bestSharpe,
                msWeights: msWeights || Array(n).fill(1 / n),
                msReturn,
                msVol,
                msSortino,
                msCalmar,
                msCvar,
                minVol,
                mvWeights: mvWeights || Array(n).fill(1 / n),
                mvReturn,
                mvVol,
                mvSortino,
                mvCalmar,
                mvCvar,
                msReg28Compliant: isReg28Compliant(msWeights || Array(n).fill(1 / n)),
                mvReg28Compliant: isReg28Compliant(mvWeights || Array(n).fill(1 / n))
            });
        };

        try {
            const worker = new Worker('js/workers/mpt.worker.js');
            worker.postMessage({
                meanReturns,
                covMatrix,
                rfVal,
                simCount,
                n,
                initialHash,
                dailyReturns,
                objective,
                maxSingleAssetWeight,
                enforceReg28,
                assetMetas
            });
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

                // Update sandbox overlap badge & live simplified overlap if active
                if (universe.length >= 2 && window.calculateHoldingsOverlap) {
                    const sbAllocations = {};
                    universe.forEach((etf, idx) => {
                        sbAllocations[etf.ticker] = (closest.weights[idx] || 0) * 100;
                    });
                    const sbOverlapData = window.calculateHoldingsOverlap(universe, sbAllocations);
                    const sbOverlapKpi = document.getElementById("opt-sb-overlap-kpi");
                    if (sbOverlapKpi) {
                        sbOverlapKpi.textContent = `${sbOverlapData.totalOverlapPct.toFixed(2)}%`;
                        sbOverlapKpi.style.color = sbOverlapData.totalOverlapPct > 40 ? '#f87171' : (sbOverlapData.totalOverlapPct > 15 ? '#00f2fe' : '#34d399');
                    }
                    if (activeMptSolution === "sb") {
                        renderMptSimplifiedOverlap("sb");
                    }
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
        saveCustomAllocations(newAllocations);

        if (window.populateBuilderSelectOptions) window.populateBuilderSelectOptions();
        if (window.renderCustomSliders) window.renderCustomSliders();
        if (window.recalculateCustomPortfolio) window.recalculateCustomPortfolio();
        if (window.backtestCustomPortfolio) window.backtestCustomPortfolio();

        if (typeof window.showToast === "function") {
            window.showToast("Loaded optimized weights into your custom portfolio! Saved to workspace.", "success");
        } else if (typeof showToast === "function") {
            showToast("Loaded optimized weights into your custom portfolio! Saved to workspace.", "success");
        }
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
        saveCustomAllocations(newAllocations);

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


// ─── MPT Overlap & Similarity Intelligence Suite ───

let activeMptSolution = "ms"; // "ms" = Tangency Max Sharpe, "mv" = Min Variance, "sb" = Sandbox

function getMptSolutionData(solType = activeMptSolution) {
    const tickers = (state.optimizerResultsTickers && state.optimizerResultsTickers.length > 0) 
        ? state.optimizerResultsTickers 
        : (window.customAllocations ? Object.keys(window.customAllocations) : []);
    const universe = tickers.map(t => etfs.find(e => e.ticker === t)).filter(Boolean);

    let weights = null;
    let name = "Tangency (Max Sharpe) Portfolio";
    let ret = document.getElementById("opt-ms-return")?.textContent || "0.0%";
    let vol = document.getElementById("opt-ms-vol")?.textContent || "0.0%";
    let sharpe = document.getElementById("opt-ms-sharpe")?.textContent || "0.00";

    if (solType === "mv") {
        weights = state.optimizerMinVolWeights;
        name = "Minimum Variance (Lowest Risk) Portfolio";
        ret = document.getElementById("opt-mv-return")?.textContent || ret;
        vol = document.getElementById("opt-mv-vol")?.textContent || vol;
        sharpe = document.getElementById("opt-mv-sharpe")?.textContent || sharpe;
    } else if (solType === "sb") {
        weights = optimizerCurrentWeights || state.optimizerOptimalWeights;
        name = "Frontier Sandbox (Custom Target) Portfolio";
        ret = document.getElementById("opt-sb-return")?.textContent || ret;
        vol = document.getElementById("opt-sb-vol")?.textContent || vol;
        sharpe = document.getElementById("opt-sb-sharpe")?.textContent || sharpe;
    } else {
        weights = state.optimizerOptimalWeights;
    }

    if (!weights || weights.length !== universe.length) {
        return null;
    }

    const allocations = {};
    let totalPct = 0;
    universe.forEach((etf, idx) => {
        const pct = Math.round(weights[idx] * 100);
        allocations[etf.ticker] = pct;
        totalPct += pct;
    });

    if (totalPct !== 100 && universe.length > 0) {
        allocations[universe[0].ticker] += (100 - totalPct);
    }

    return {
        universe,
        weights,
        allocations,
        name,
        metrics: { ret, vol, sharpe }
    };
}

function calculateMptCorrelationMatrix(universe) {
    const n = universe.length;
    const monthlyReturns = [];
    const meanReturns = [];
    const minLen = Math.max(21, Math.min(...universe.map(e => (e.history && e.history.length) ? e.history.length : 250)));
    
    universe.forEach((etf) => {
        const prices = (etf.history && etf.history.length) ? etf.history.slice(-minLen) : [];
        const returns = [];
        let sum = 0;
        for (let i = prices.length - 1; i >= 21; i -= 21) {
            const r = (prices[i] - prices[i - 21]) / prices[i - 21];
            returns.unshift(r);
            sum += r;
        }
        monthlyReturns.push(returns);
        meanReturns.push(returns.length > 0 ? sum / returns.length : 0);
    });

    const covMatrix = [];
    const len = monthlyReturns[0]?.length || 0;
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

    return corrMatrix;
}

function renderMptSimplifiedOverlap(solType = activeMptSolution) {
    activeMptSolution = solType;
    const solData = getMptSolutionData(solType);
    const placeholder = document.getElementById("optimizer-overlap-placeholder");
    const content = document.getElementById("optimizer-simplified-overlap-content");
    const downloadSimplifiedBtn = document.getElementById("optimizer-download-simplified-btn");

    // Update solution buttons active styling
    ["ms", "mv", "sb"].forEach(s => {
        const btn = document.getElementById(`mpt-sol-${s}`);
        if (btn) {
            if (s === solType) {
                btn.classList.add("active");
                btn.style.background = "rgba(0,242,254,0.15)";
                btn.style.color = "var(--accent)";
            } else {
                btn.classList.remove("active");
                btn.style.background = "transparent";
                btn.style.color = "var(--text-muted)";
            }
        }
    });

    if (!solData || solData.universe.length < 2) {
        if (placeholder) placeholder.classList.remove("hide");
        if (content) content.classList.add("hide");
        if (downloadSimplifiedBtn) downloadSimplifiedBtn.classList.add("hide");
        return;
    }

    const { universe, allocations, name, metrics } = solData;
    const overlapData = window.calculateHoldingsOverlap(universe, allocations);
    const { overlaps, totalOverlapPct } = overlapData;

    // Update compact KPI in sidebar
    const sbOverlapKpi = document.getElementById("opt-sb-overlap-kpi");
    if (sbOverlapKpi) {
        sbOverlapKpi.textContent = `${totalOverlapPct.toFixed(2)}%`;
        sbOverlapKpi.style.color = totalOverlapPct > 40 ? '#f87171' : (totalOverlapPct > 15 ? '#00f2fe' : '#34d399');
    }

    // Verdict parameters
    let verdictClass = "highlight-ok";
    let verdictText = "High Diversification Benefit";
    let verdictBadgeBg = "rgba(16, 185, 129, 0.15)";
    let verdictBadgeColor = "#34d399";
    let verdictDesc = "The selected Markowitz portfolio exhibits minimal direct constituent overlap across distinct asset classes, providing excellent risk reduction.";

    if (totalOverlapPct > 40) {
        verdictClass = "highlight-overlap";
        verdictText = "High Concentration Risk";
        verdictBadgeBg = "rgba(244, 63, 94, 0.15)";
        verdictBadgeColor = "#fb7185";
        verdictDesc = `Over 40% of this portfolio flows into identical underlying companies. While MPT optimizes return/volatility, underlying single-stock concentration remains high.`;
    } else if (totalOverlapPct > 15) {
        verdictClass = "highlight-info";
        verdictText = "Moderate Diversification Balance";
        verdictBadgeBg = "rgba(0, 242, 254, 0.12)";
        verdictBadgeColor = "#00f2fe";
        verdictDesc = "There is standard overlap typical for core equity indexing. The portfolio is structurally balanced.";
    }

    const maxSingleOverlap = overlaps.length > 0 ? overlaps[0] : null;
    const maxSinglePct = maxSingleOverlap ? maxSingleOverlap.totalPortfolioWeight.toFixed(2) : "0.00";
    const maxSingleName = maxSingleOverlap ? maxSingleOverlap.name : "None";

    let html = `
        <!-- Top Active Solution & Verdict Status Strip -->
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:14px; padding-bottom:10px; border-bottom:1px solid rgba(255,255,255,0.06);">
            <div style="font-size: 11px; color: var(--accent); font-weight: 700; display: flex; align-items: center; gap: 6px;">
                <i data-lucide="check-circle-2" style="width:13px; height:13px; color:#34d399;"></i> ${name} — Overlap Audit
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
                <span style="font-size: 9.5px; font-weight: 700; color: #94a3b8; background:rgba(0,0,0,0.3); padding:2px 8px; border-radius:10px; border:1px solid rgba(255,255,255,0.06);">
                    Exp. Ret: <strong style="color:#00f2fe;">${metrics.ret}</strong> | Vol: <strong style="color:var(--text-primary);">${metrics.vol}</strong> | Sharpe: <strong style="color:#f59e0b;">${metrics.sharpe}</strong>
                </span>
                <span style="font-size: 9.5px; font-weight: 700; padding: 2px 8px; border-radius: 10px; background: ${verdictBadgeBg}; color: ${verdictBadgeColor};">
                    ${verdictText}
                </span>
            </div>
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
                <span class="similarity-kpi-val" style="font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${maxSingleName}">
                    ${maxSingleName}
                </span>
                <span class="similarity-kpi-sub">${maxSinglePct}% portfolio weight</span>
            </div>
            <div class="similarity-kpi-card">
                <span class="similarity-kpi-label">Audited Universe</span>
                <span class="similarity-kpi-val">${universe.length} ETFs</span>
                <span class="similarity-kpi-sub">100% Markowitz weights</span>
            </div>
        </div>
    `;

    // Overlapping Constituents List
    html += `<h4 style="font-size:12px; margin-top:14px; margin-bottom:8px; font-weight:700; color:var(--text-primary);">Underlying Stock Overlap &amp; Concentration Tilt</h4>`;
    if (overlaps.length > 0) {
        html += `<div class="overlap-holdings-grid">`;
        overlaps.slice(0, 12).forEach(o => {
            const sourceTags = Object.entries(o.etfWeights).map(([ticker, w]) => 
                `<span class="overlap-source-tag">${ticker} (${w.toFixed(1)}%)</span>`
            ).join("");
            const maxBar = Math.min(100, (o.totalPortfolioWeight / Math.max(1, totalOverlapPct)) * 100);

            html += `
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
        html += `</div>`;
    } else {
        html += `<p class="highlight-ok" style="margin-bottom: 14px; font-size:11.5px;"><i data-lucide="shield-check" style="width:13px; height:13px; display:inline-block; vertical-align:middle; margin-right:4px;"></i> Zero direct underlying stock overlap detected! The selected funds have completely disjoint constituent books.</p>`;
    }

    // Executive Verdict Box
    html += `
        <div class="ai-verdict-box" style="margin-top: 14px; padding: 12px; border-radius: var(--radius-sm); border: 1px solid rgba(255,255,255,0.06); background: rgba(0,0,0,0.2);">
            <span class="filter-label" style="font-size: 8.5px; text-transform:uppercase; color:var(--text-muted); font-weight:700;">Executive Diversification Verdict</span>
            <h5 class="${verdictClass}" style="margin: 4px 0; font-size: 12px; font-weight: 800; text-transform: uppercase;">${verdictText}</h5>
            <p style="margin: 0; font-size: 11px; line-height: 1.5; color: var(--text-secondary);">${verdictDesc}</p>
        </div>
    `;

    if (placeholder) placeholder.classList.add("hide");
    if (content) {
        content.innerHTML = html;
        content.classList.remove("hide");
    }
    if (downloadSimplifiedBtn) downloadSimplifiedBtn.classList.remove("hide");
    if (window.lucide) lucide.createIcons();

    // Automatically trigger the Gemini / AI Detailed Holdings & Diversification View
    triggerMptAiHoldingsAnalysis(true);
}

async function triggerMptAiHoldingsAnalysis(isSilent = false) {
    const solData = getMptSolutionData(activeMptSolution);
    if (!solData || solData.universe.length < 2) {
        if (!isSilent) {
            alert("Please run the Markowitz solver first to select an asset universe.");
        }
        return;
    }

    const aiBtn = document.getElementById("optimizer-ai-btn");
    const aiResultBox = document.getElementById("optimizer-ai-result-box");
    const aiLoading = document.getElementById("optimizer-ai-loading");
    const aiContent = document.getElementById("optimizer-ai-content");
    const downloadDetailedBtn = document.getElementById("optimizer-download-detailed-btn");

    if (downloadDetailedBtn) downloadDetailedBtn.classList.add("hide");
    if (aiResultBox) aiResultBox.classList.remove("hide");
    if (aiLoading) aiLoading.classList.remove("hide");
    if (aiContent) aiContent.classList.add("hide");

    if (aiBtn) {
        aiBtn.disabled = true;
        aiBtn.innerHTML = `<span class="sankey-spinner" style="width:12px;height:12px;display:inline-block;vertical-align:middle;margin-right:4px;"></span> Analyzing...`;
    }

    const keyInput = document.getElementById("optimizer-gemini-key");
    const apiKey = (keyInput ? keyInput.value.trim() : "") || localStorage.getItem("gemini_api_key") || "";

    if (apiKey) {
        localStorage.setItem("gemini_api_key", apiKey);
        if (typeof window.handleGeminiKeyChange === "function") {
            window.handleGeminiKeyChange(apiKey);
        }
    }

    try {
        const { universe, allocations } = solData;
        const overlapData = window.calculateHoldingsOverlap(universe, allocations);
        const corrMatrix = calculateMptCorrelationMatrix(universe);

        let reportHtml = "";
        if (apiKey) {
            reportHtml = await window.generateGeminiLLMReport(universe, allocations, overlapData, corrMatrix, apiKey);
        } else {
            await new Promise(r => setTimeout(r, 300));
            reportHtml = window.generateLocalHeuristicReport(universe, allocations, overlapData, corrMatrix);
        }

        if (aiContent) {
            aiContent.innerHTML = reportHtml;
            aiContent.classList.remove("hide");
            aiContent.style.animation = "fadeIn 0.3s ease";
        }
        if (downloadDetailedBtn) downloadDetailedBtn.classList.remove("hide");
    } catch (err) {
        console.error("MPT AI Analysis failed:", err);
        if (aiContent) {
            aiContent.innerHTML = `
                <div style="color: var(--danger); font-size: 11px; display: flex; align-items: center; gap: 8px; padding: 10px;">
                    <i data-lucide="alert-octagon" style="width: 16px; height: 16px;"></i>
                    <span>AI Analysis Failed: ${err.message}. Please verify your Gemini API key or clear it to run the local audit.</span>
                </div>
            `;
            aiContent.classList.remove("hide");
        }
    } finally {
        if (aiLoading) aiLoading.classList.add("hide");
        if (aiBtn) {
            aiBtn.disabled = false;
            aiBtn.innerHTML = `<i data-lucide="cpu" style="width: 13px; height: 13px;"></i> Detailed AI Report (Gemini 3.6)`;
        }
        if (window.lucide) lucide.createIcons();
    }
}

function downloadMptSimplifiedReport() {
    const solData = getMptSolutionData(activeMptSolution);
    if (!solData || solData.universe.length < 2) {
        alert("Please run the Markowitz solver first before exporting the report.");
        return;
    }

    const { universe, allocations, name, metrics } = solData;
    const overlapData = window.calculateHoldingsOverlap(universe, allocations);
    const { overlaps, totalOverlapPct } = overlapData;

    let constituentsRows = "";
    Object.entries(allocations).forEach(([ticker, weight]) => {
        const etf = etfs.find(e => e.ticker === ticker);
        if (!etf) return;
        const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
        const retColor = r250 >= 0 ? '#10b981' : '#ef4444';
        const retText = `${r250 >= 0 ? '+' : ''}${r250.toFixed(1)}%`;

        constituentsRows += `
            <tr>
                <td><span style="font-weight:bold; border:1px solid #cbd5e1; padding:2px 6px; border-radius:4px; font-size:10px; background:#f8fafc; color:#334155;">${etf.ticker}</span></td>
                <td><strong>${etf.name}</strong></td>
                <td>${etf.assetClass}</td>
                <td style="color:#7c3aed; font-weight:bold;">${weight}%</td>
                <td style="color:${retColor}; font-weight:bold;">${retText}</td>
                <td><strong>${etf.ter.toFixed(2)}%</strong></td>
            </tr>
        `;
    });

    let overlapsRows = "";
    if (overlaps.length > 0) {
        overlaps.forEach(o => {
            const contributing = Object.entries(o.etfWeights).map(([t, w]) => `${t} (${w.toFixed(1)}%)`).join(", ");
            overlapsRows += `
                <tr>
                    <td><strong>${o.name}</strong></td>
                    <td style="color:#ef4444; font-weight:bold;">${o.totalPortfolioWeight.toFixed(2)}%</td>
                    <td style="color:#64748b; font-size:10px;">${contributing}</td>
                </tr>
            `;
        });
    } else {
        overlapsRows = `<tr><td colspan="3" style="text-align:center; color:#10b981; font-weight:bold;">Zero direct underlying stock overlap detected across selected funds.</td></tr>`;
    }

    const dateStr = new Date().toLocaleDateString("en-ZA", { day: 'numeric', month: 'short', year: 'numeric' });
    const printWindow = window.open("", "_blank", "width=850,height=900");

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>MPT Portfolio Overlap Audit (Simplified Report)</title>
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
                    margin-bottom: 24px;
                }
                .logo-text h1 { font-size: 22px; font-weight: 800; margin: 0; color: #0f172a; }
                .logo-text h1 span { color: #7c3aed; }
                .logo-sub { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 1px; font-weight: 600; }
                .report-meta { text-align: right; font-size: 11px; color: #64748b; }
                .section-card {
                    border: 1px solid #e2e8f0;
                    border-radius: 8px;
                    padding: 16px;
                    margin-bottom: 20px;
                    page-break-inside: avoid;
                    background: #f8fafc;
                }
                .section-card-title {
                    font-size: 12px;
                    font-weight: 800;
                    text-transform: uppercase;
                    color: #0f172a;
                    border-bottom: 1px solid #e2e8f0;
                    padding-bottom: 6px;
                    margin-bottom: 12px;
                    letter-spacing: 0.5px;
                }
                table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 10px; }
                th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #e2e8f0; }
                th { background: #f1f5f9; color: #475569; font-weight: 700; text-transform: uppercase; font-size: 10px; }
                .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
                .kpi-box { background: #ffffff; border: 1px solid #e2e8f0; padding: 10px; border-radius: 6px; text-align: center; }
                .kpi-lbl { font-size: 9px; text-transform: uppercase; color: #64748b; font-weight: bold; }
                .kpi-val { font-size: 16px; font-weight: 800; color: #0f172a; margin-top: 2px; }
            </style>
        </head>
        <body>
            <div class="report-header">
                <div class="logo-text">
                    <h1>JSE ETF <span>QUANT ARCHITECT</span></h1>
                    <div class="logo-sub">Modern Portfolio Theory Overlap &amp; Diversification Audit</div>
                </div>
                <div class="report-meta">
                    <div><strong>Date Generated:</strong> ${dateStr}</div>
                    <div><strong>Solution:</strong> ${name}</div>
                </div>
            </div>

            <div class="section-card">
                <div class="section-card-title">Markowitz Portfolio Profile &amp; Risk Metrics</div>
                <div class="kpi-grid">
                    <div class="kpi-box">
                        <div class="kpi-lbl">Expected Return (MPT)</div>
                        <div class="kpi-val" style="color:#0284c7;">${metrics.ret}</div>
                    </div>
                    <div class="kpi-box">
                        <div class="kpi-lbl">Annual Volatility (Risk)</div>
                        <div class="kpi-val" style="color:#475569;">${metrics.vol}</div>
                    </div>
                    <div class="kpi-box">
                        <div class="kpi-lbl">Sharpe Ratio</div>
                        <div class="kpi-val" style="color:#d97706;">${metrics.sharpe}</div>
                    </div>
                    <div class="kpi-box">
                        <div class="kpi-lbl">Combined Overlap</div>
                        <div class="kpi-val" style="color:${totalOverlapPct > 40 ? '#dc2626' : (totalOverlapPct > 15 ? '#0284c7' : '#16a34a')};">${totalOverlapPct.toFixed(2)}%</div>
                    </div>
                </div>

                <div class="section-card-title" style="margin-top: 16px;">Target Constituent Allocations</div>
                <table>
                    <thead>
                        <tr>
                            <th>Ticker</th>
                            <th>ETF Name</th>
                            <th>Asset Class</th>
                            <th>Allocation</th>
                            <th>Trailing 1Y</th>
                            <th>TER</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${constituentsRows}
                    </tbody>
                </table>
            </div>

            <div class="section-card">
                <div class="section-card-title">Underlying Constituent Overlap &amp; Shared Assets</div>
                <table>
                    <thead>
                        <tr>
                            <th>Underlying Company / Holding</th>
                            <th>Total Weighted Exposure</th>
                            <th>Contributing ETFs (Weights)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${overlapsRows}
                    </tbody>
                </table>
            </div>

            <div style="margin-top: 20px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 10px;">
                Generated by JSE ETF Analyzer &bull; Modern Portfolio Theory &amp; Constituent Risk Engine &bull; Strictly for informational purposes.
            </div>

            <script>
                window.onload = function() {
                    window.print();
                };
            </script>
        </body>
        </html>
    `);
    printWindow.document.close();
}

function downloadMptDetailedReport() {
    const solData = getMptSolutionData(activeMptSolution);
    if (!solData || solData.universe.length < 2) {
        alert("Please run the Markowitz solver first before exporting the dossier.");
        return;
    }

    const { universe, allocations, name, metrics } = solData;
    const aiContentEl = document.getElementById("optimizer-ai-content");
    const aiReportHtml = aiContentEl ? aiContentEl.innerHTML : "";

    if (!aiReportHtml || aiReportHtml.trim() === "") {
        alert("Please generate the Detailed AI Report first before downloading the dossier.");
        return;
    }

    const corrMatrix = calculateMptCorrelationMatrix(universe);
    const n = universe.length;

    let corrTableHtml = `
        <table class="heatmap-table">
            <thead>
                <tr>
                    <th style="text-align:left;">ETF</th>
                    ${universe.map(u => `<th>${u.ticker}</th>`).join("")}
                </tr>
            </thead>
            <tbody>
    `;
    for (let i = 0; i < n; i++) {
        corrTableHtml += `<tr><td class="heatmap-row-label"><strong>${universe[i].ticker}</strong></td>`;
        for (let j = 0; j < n; j++) {
            const r = corrMatrix[i][j];
            const rText = r >= 0 ? `+${r.toFixed(2)}` : r.toFixed(2);
            let bg = "#f8fafc";
            let color = "#334155";
            if (i === j) {
                bg = "#e0e7ff";
                color = "#4338ca";
            } else if (r > 0.7) {
                bg = "#fee2e2";
                color = "#991b1b";
            } else if (r < -0.05) {
                bg = "#dcfce7";
                color = "#166534";
            }
            corrTableHtml += `<td style="background:${bg}; color:${color};">${rText}</td>`;
        }
        corrTableHtml += `</tr>`;
    }
    corrTableHtml += `</tbody></table>`;

    let constituentsRows = "";
    Object.entries(allocations).forEach(([ticker, weight]) => {
        const etf = etfs.find(e => e.ticker === ticker);
        if (!etf) return;
        const r250 = (etf.r250 !== null && etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 0;
        const retColor = r250 >= 0 ? '#10b981' : '#ef4444';
        const retText = `${r250 >= 0 ? '+' : ''}${r250.toFixed(1)}%`;

        constituentsRows += `
            <tr>
                <td><span style="font-weight:bold; border:1px solid #cbd5e1; padding:2px 6px; border-radius:4px; font-size:10px; background:#f8fafc; color:#334155;">${etf.ticker}</span></td>
                <td><strong>${etf.name}</strong></td>
                <td>${etf.assetClass}</td>
                <td style="color:#7c3aed; font-weight:bold;">${weight}%</td>
                <td style="color:${retColor}; font-weight:bold;">${retText}</td>
                <td><strong>${etf.ter.toFixed(2)}%</strong></td>
            </tr>
        `;
    });

    const dateStr = new Date().toLocaleDateString("en-ZA", { day: 'numeric', month: 'short', year: 'numeric' });
    const printWindow = window.open("", "_blank", "width=850,height=900");

    printWindow.document.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Detailed MPT AI Overlap &amp; Similarity Dossier</title>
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
                    margin-bottom: 24px;
                }
                .logo-text h1 { font-size: 22px; font-weight: 800; margin: 0; color: #0f172a; }
                .logo-text h1 span { color: #7c3aed; }
                .logo-sub { font-size: 10px; color: #64748b; text-transform: uppercase; letter-spacing: 1px; font-weight: 600; }
                .report-meta { text-align: right; font-size: 11px; color: #64748b; }
                .section-card {
                    border: 1px solid #e2e8f0;
                    border-radius: 8px;
                    padding: 16px;
                    margin-bottom: 20px;
                    page-break-inside: avoid;
                    background: #f8fafc;
                }
                .section-card-title {
                    font-size: 12px;
                    font-weight: 800;
                    text-transform: uppercase;
                    color: #0f172a;
                    border-bottom: 1px solid #e2e8f0;
                    padding-bottom: 6px;
                    margin-bottom: 12px;
                    letter-spacing: 0.5px;
                }
                table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 10px; }
                th, td { padding: 8px 10px; text-align: left; border-bottom: 1px solid #e2e8f0; }
                th { background: #f1f5f9; color: #475569; font-weight: 700; text-transform: uppercase; font-size: 10px; }
                .heatmap-table td { text-align: center; font-weight: bold; border: 1px solid #e2e8f0; padding: 6px; }
                .highlight-overlap { color: #dc2626 !important; font-weight: bold; }
                .highlight-ok { color: #16a34a !important; font-weight: bold; }
                .highlight-info { color: #0284c7 !important; font-weight: bold; }
                .ai-verdict-box {
                    border: 2px solid #7c3aed;
                    background: #faf5ff;
                    border-radius: 8px;
                    padding: 16px;
                    margin-top: 20px;
                }
            </style>
        </head>
        <body>
            <div class="report-header">
                <div class="logo-text">
                    <h1>JSE ETF <span>QUANT ARCHITECT</span></h1>
                    <div class="logo-sub">Detailed Modern Portfolio Theory Overlap &amp; Similarity Dossier (Gemini 3.6)</div>
                </div>
                <div class="report-meta">
                    <div><strong>Date Generated:</strong> ${dateStr}</div>
                    <div><strong>Solution:</strong> ${name}</div>
                </div>
            </div>

            <div class="section-card">
                <div class="section-card-title">Markowitz Portfolio Profile &amp; Allocations</div>
                <table>
                    <thead>
                        <tr>
                            <th>Ticker</th>
                            <th>ETF Name</th>
                            <th>Asset Class</th>
                            <th>Allocation</th>
                            <th>Trailing 1Y</th>
                            <th>TER</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${constituentsRows}
                    </tbody>
                </table>
            </div>

            <div class="section-card">
                <div class="section-card-title">Pearson Historical Return Correlation Matrix (Monthly)</div>
                ${corrTableHtml}
            </div>

            <div class="section-card">
                <div class="section-card-title">AI Quantitative Intelligence &amp; Overlap Audit</div>
                ${aiReportHtml}
            </div>

            <div style="margin-top: 20px; text-align: center; font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 10px;">
                Generated by JSE ETF Analyzer &bull; Gemini 3.6 AI Quantitative Engine &bull; Strictly for informational purposes.
            </div>

            <script>
                window.onload = function() {
                    window.print();
                };
            </script>
        </body>
        </html>
    `);
    printWindow.document.close();
}

function initMptOverlapEventListeners() {
    // Solution tabs
    ["ms", "mv", "sb"].forEach(sol => {
        const btn = document.getElementById(`mpt-sol-${sol}`);
        if (btn) {
            btn.addEventListener("click", () => renderMptSimplifiedOverlap(sol));
        }
    });

    // Action buttons
    const aiBtn = document.getElementById("optimizer-ai-btn");
    if (aiBtn) aiBtn.addEventListener("click", triggerMptAiHoldingsAnalysis);

    const downloadSimplifiedBtn = document.getElementById("optimizer-download-simplified-btn");
    if (downloadSimplifiedBtn) downloadSimplifiedBtn.addEventListener("click", downloadMptSimplifiedReport);

    const downloadDetailedBtn = document.getElementById("optimizer-download-detailed-btn");
    if (downloadDetailedBtn) downloadDetailedBtn.addEventListener("click", downloadMptDetailedReport);

    // Sidebar sandbox buttons
    const optSbAuditBtn = document.getElementById("opt-sb-audit-btn");
    if (optSbAuditBtn) {
        optSbAuditBtn.addEventListener("click", () => {
            const optTab = document.querySelector('.nav-tab[data-tab="optimizer"]');
            if (optTab) optTab.click();
            renderMptSimplifiedOverlap("sb");
            const simSec = document.getElementById("optimizer-similarity-section");
            if (simSec) simSec.scrollIntoView({ behavior: "smooth" });
        });
    }

    const optSbDownloadPdfBtn = document.getElementById("opt-sb-download-pdf-btn");
    if (optSbDownloadPdfBtn) {
        optSbDownloadPdfBtn.addEventListener("click", () => {
            activeMptSolution = "sb";
            downloadMptSimplifiedReport();
        });
    }

    // Key input sync
    const optKeyInput = document.getElementById("optimizer-gemini-key");
    if (optKeyInput) {
        const storedKey = localStorage.getItem("gemini_api_key");
        if (storedKey) optKeyInput.value = storedKey;

        optKeyInput.addEventListener("input", (e) => {
            const val = e.target.value.trim();
            if (typeof window.handleGeminiKeyChange === "function") {
                window.handleGeminiKeyChange(val);
            } else {
                localStorage.setItem("gemini_api_key", val);
            }
        });
    }
}


function sendOptimizerAllocationsTo(destination = "builder") {
    const weights = window.optimizerOptimalWeights || (state && state.optimizerOptimalWeights) || optimizerOptimalWeights;
    const tickers = window.optimizerResultsTickers || (state && state.optimizerResultsTickers) || optimizerResultsTickers || [];
    const allocations = {};

    if (weights && Array.isArray(weights) && tickers.length === weights.length) {
        let totalPct = 0;
        tickers.forEach((t, idx) => {
            const pct = Math.round(weights[idx] * 100);
            if (pct > 0) {
                allocations[t] = pct;
                totalPct += pct;
            }
        });
        if (totalPct !== 100 && Object.keys(allocations).length > 0) {
            const first = Object.keys(allocations)[0];
            allocations[first] += (100 - totalPct);
        }
    }

    if (Object.keys(allocations).length === 0) {
        const custom = window.customAllocations || (state && state.customAllocations) || {};
        if (Object.keys(custom).length > 0) Object.assign(allocations, custom);
    }

    if (Object.keys(allocations).length === 0) {
        if (typeof showToast === "function") {
            showToast("Please run optimization or select candidates first.", "warning");
        } else {
            alert("Please run optimization or select candidates first.");
        }
        return;
    }

    saveCustomAllocations(allocations);

    if (destination === "backtester") {
        window.location.href = "backtester.html";
    } else {
        window.location.href = "portfolios.html?tab=custom";
    }
}

function wireOptimizerHandoffButtons() {
    const btnBuilder = document.getElementById("btn-opt-handoff-builder");
    if (btnBuilder && !btnBuilder._wired) {
        btnBuilder._wired = true;
        btnBuilder.addEventListener("click", () => sendOptimizerAllocationsTo("builder"));
    }
    const btnBacktester = document.getElementById("btn-opt-handoff-backtester");
    if (btnBacktester && !btnBacktester._wired) {
        btnBacktester._wired = true;
        btnBacktester.addEventListener("click", () => sendOptimizerAllocationsTo("backtester"));
    }
}

// ─── Global Bindings ───
window.computeAiPortfolioData = computeAiPortfolioData;
window.populateOptimizerChecklist = populateOptimizerChecklist;
window.updateSelectedCount = updateSelectedCount;
window.formatPortfolioWeights = formatPortfolioWeights;
window.runMarkowitzOptimization = runMarkowitzOptimization;
window.setupRiskSlider = setupRiskSlider;
window.loadOptimizerWeightsIntoBuilder = loadOptimizerWeightsIntoBuilder;
window.sendOptimizerAllocationsTo = sendOptimizerAllocationsTo;
window.wireOptimizerHandoffButtons = wireOptimizerHandoffButtons;
window.copyOptimizerWeights = copyOptimizerWeights;
window.parseWeightsText = parseWeightsText;
window.applyAllocationsToBuilder = applyAllocationsToBuilder;
window.promptManualPaste = promptManualPaste;
window.pasteCopiedWeightsIntoBuilder = pasteCopiedWeightsIntoBuilder;
window.renderMptSimplifiedOverlap = renderMptSimplifiedOverlap;
window.triggerMptAiHoldingsAnalysis = triggerMptAiHoldingsAnalysis;
window.downloadMptSimplifiedReport = downloadMptSimplifiedReport;
window.downloadMptDetailedReport = downloadMptDetailedReport;
window.initMptOverlapEventListeners = initMptOverlapEventListeners;

export {
  computeAiPortfolioData,
  populateOptimizerChecklist,
  updateSelectedCount,
  formatPortfolioWeights,
  runMarkowitzOptimization,
  setupRiskSlider,
  loadOptimizerWeightsIntoBuilder,
  sendOptimizerAllocationsTo,
  wireOptimizerHandoffButtons,
  copyOptimizerWeights,
  parseWeightsText,
  applyAllocationsToBuilder,
  promptManualPaste,
  pasteCopiedWeightsIntoBuilder,
  renderMptSimplifiedOverlap,
  triggerMptAiHoldingsAnalysis,
  downloadMptSimplifiedReport,
  downloadMptDetailedReport,
  initMptOverlapEventListeners
};
