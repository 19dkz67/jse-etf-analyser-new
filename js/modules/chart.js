/**
 * js/modules/chart.js
 * Chart rendering engine: comparison lines, portfolio backtests, Markowitz frontier.
 * Wraps Chart.js and manages the single canvas instance on #performanceChart.
 */

import { state, isTickerInWatchlist } from '../core/state.js';
import { generateTradingDates } from '../core/utils.js';
import { getIndexHistorySeries } from './marketIntelligence.js';

// ─── Colour Palette (Sandton Obsidian & Sovereign Gold — matched to jse-ai-trading-agents) ──
export const chartColors = [
    "#d4a84b", // Sovereign Gold
    "#2ec282", // Gain Emerald
    "#6b8eae", // Institutional Steel Blue
    "#e2bc69", // Light Gold
    "#e55661", // Loss Rose
    "#9299a6", // Slate Silver
    "#38bdf8", // Sky Cyan
    "#a78bfa", // Sovereign Violet
    "#f59e0b", // Warm Amber
    "#14b8a6", // Deep Teal
];

// ─── DOM refs (bound on first use) ─────────────────────────────────────────
function dom(id) { return document.getElementById(id); }
function qs(sel) { return document.querySelector(sel); }

// ─── ETF Selection ──────────────────────────────────────────────────────────
export function toggleEtfSelection(ticker, { onCardsRedraw, onChipsUpdate } = {}) {
    if (state.chartMode === "backtest") state.chartMode = "comparison";

    const idx = state.selectedEtfs.indexOf(ticker);
    if (idx > -1) {
        state.selectedEtfs.splice(idx, 1);
    } else {
        if (state.selectedEtfs.length >= 10) {
            alert("For visual clarity, you can compare up to 10 ETFs simultaneously.");
            return;
        }
        state.selectedEtfs.push(ticker);
    }

    if (onCardsRedraw) onCardsRedraw();
    updateComparisonChips();
    drawComparisonChart();
}

// ─── Comparison Chips Bar ───────────────────────────────────────────────────
export function updateComparisonChips() {
    const comparisonChipsBar = dom("comparison-chips-bar");
    const clearChartBtn = dom("clear-chart-btn");
    const compareChipsList = dom("compare-chips-list");
    if (!comparisonChipsBar) return;

    if (state.chartMode === "backtest" || state.chartMode === "frontier" || state.selectedEtfs.length === 0) {
        comparisonChipsBar.classList.add("hide");
        if (clearChartBtn) clearChartBtn.classList.add("hide");
        return;
    }

    comparisonChipsBar.classList.remove("hide");
    if (clearChartBtn) clearChartBtn.classList.remove("hide");
    compareChipsList.innerHTML = "";

    state.selectedEtfs.forEach((ticker, index) => {
        const chip = document.createElement("div");
        const isWatched = typeof isTickerInWatchlist === 'function' && isTickerInWatchlist(ticker);
        chip.className = `compare-chip ${isWatched ? 'is-watching-chip' : ''}`;
        chip.innerHTML = `
            <span class="compare-chip-color" style="background-color: ${chartColors[index % chartColors.length]}"></span>
            ${isWatched ? '<i data-lucide="star" style="width:11px; height:11px; fill:#f59e0b; color:#f59e0b; margin-right: 2px;"></i>' : ''}
            <span style="${isWatched ? 'color: #f59e0b; font-weight: 700;' : ''}">${ticker}</span>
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
    if (window.lucide) lucide.createIcons();
}

// ─── Chart Control Helpers ──────────────────────────────────────────────────
export function updateChartControls() {
    const rebalanceToggleWrapper = dom("rebalance-toggle-wrapper");
    const logScaleToggleWrapper = dom("log-scale-toggle-wrapper");
    const drawdownChartWrapper = dom("drawdown-chart-wrapper");

    if (state.chartMode === "backtest") {
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.remove("hide");
        if (logScaleToggleWrapper) logScaleToggleWrapper.classList.remove("hide");
    } else {
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (logScaleToggleWrapper) logScaleToggleWrapper.classList.add("hide");
        if (drawdownChartWrapper) {
            drawdownChartWrapper.classList.add("hide");
            if (window.drawdownChartInstance) {
                window.drawdownChartInstance.destroy();
                window.drawdownChartInstance = null;
            }
        }
    }

    const sandboxSidebar = dom("chart-frontier-sandbox-sidebar");
    const riskSection = dom("opt-interactive-risk-section");
    const sandboxCard = dom("opt-sandbox-card");

    if (sandboxSidebar) {
        if (state.chartMode === "frontier") {
            sandboxSidebar.classList.remove("hide");
            if (riskSection) riskSection.classList.remove("hide");
            if (sandboxCard) sandboxCard.style.display = "block";
        } else {
            sandboxSidebar.classList.add("hide");
        }
        if (state.chartInstance) {
            setTimeout(() => { if (state.chartInstance) state.chartInstance.resize(); }, 50);
        }
    }
}

// ─── Default / Reset Chart ──────────────────────────────────────────────────
export function drawDefaultChart() {
    state.chartMode = "comparison";
    state.selectedEtfs = [];
    updateComparisonChips();
    drawComparisonChart();
}

// ─── Comparison Chart ───────────────────────────────────────────────────────
export function drawComparisonChart() {
    if (state.chartMode === "backtest" || state.chartMode === "frontier") {
        return;
    }

    const chartMainTitle = dom("chart-main-title");
    const chartSubTitle = dom("chart-sub-title");
    const timeframeContainer = qs(".timeframe-buttons");

    state.isolatedDatasetIndex = null;
    if (timeframeContainer) timeframeContainer.classList.remove("hide");
    updateChartControls();

    const tickersToPlot = state.selectedEtfs.length > 0 ? state.selectedEtfs : ["STX40"];
    const mode = state.compareVisualMode || "returns";

    // Update active state in mode buttons
    const modeButtons = document.querySelectorAll("#compare-mode-selector .compare-mode-btn");
    modeButtons.forEach(b => {
        b.classList.toggle("active", b.dataset.compareMode === mode);
    });

    const dockButtons = document.querySelectorAll("#floating-dock-modes .floating-dock-btn");
    dockButtons.forEach(b => {
        b.classList.toggle("active", b.dataset.mode === mode);
    });

    updateFloatingCompareDock();

    if (mode === "radar") {
        drawComparisonRadarChart(tickersToPlot);
        return;
    }
    if (mode === "scatter") {
        drawComparisonScatterChart(tickersToPlot);
        return;
    }
    if (mode === "drawdown") {
        drawComparisonDrawdownChart(tickersToPlot);
        return;
    }
    if (mode === "correlation") {
        drawComparisonCorrelationMatrix(tickersToPlot);
        return;
    }

    // Default "returns" mode: Ensure canvas visible, correlation matrix hidden
    const canvas = dom("performanceChart");
    if (canvas) canvas.style.display = "block";
    const corrContainer = dom("compare-correlation-container");
    if (corrContainer) {
        corrContainer.style.display = "none";
        corrContainer.classList.add("hide");
    }

    const length = (window.timeframeDays || state.timeframeDays || 250);
    const dateLabels = generateTradingDates(length);

    const activeIndex = (typeof window !== "undefined" && window.activeCommandIndexId) ? window.activeCommandIndexId : (state && state.activeCommandIndexId);

    const BENCHMARK_METADATA = {
        "alsi": { name: "FTSE/JSE All Share Index (ALSI)", ticker: "ALSI", color: "#d4a84b" },
        "top40": { name: "FTSE/JSE Top 40 Index (STX40)", ticker: "JSE40", color: "#d4a84b" },
        "midcap": { name: "FTSE/JSE Mid Cap Index", ticker: "MIDCAP", color: "#d4a84b" },
        "smallcap": { name: "FTSE/JSE Small Cap Index", ticker: "SMALLCAP", color: "#38bdf8" },
        "property": { name: "SA Listed Property Index (SAPY)", ticker: "PROPERTY", color: "#f59e0b" },
        "gold": { name: "Gold Bullion Spot (1oz)", ticker: "GOLD", color: "#eab308" },
        "usdzar": { name: "USD / ZAR Exchange Rate", ticker: "USD/ZAR", color: "#2ec282" },
        "eurzar": { name: "EUR / ZAR Exchange Rate", ticker: "EUR/ZAR", color: "#2ec282" },
        "global-eq": { name: "Global Equity Benchmark (MSCI World)", ticker: "GLOBALEQ", color: "#3b82f6" },
        "globaleq": { name: "Global Equity Benchmark (MSCI World)", ticker: "GLOBALEQ", color: "#3b82f6" },
        "global-bond": { name: "SA Sovereign Bond Index (STXGVI)", ticker: "GLOBALBOND", color: "#06b6d4" },
        "globalbond": { name: "SA Sovereign Bond Index (STXGVI)", ticker: "GLOBALBOND", color: "#06b6d4" },
        "nasdaq": { name: "NASDAQ Composite Index", ticker: "NASDAQ", color: "#d4a84b" },
        "dow": { name: "Dow Jones Industrial Average", ticker: "DOW", color: "#60a5fa" },
        "eurusd": { name: "EUR / USD Cross Rate", ticker: "EUR/USD", color: "#14b8a6" },
        "gbpzar": { name: "GBP / ZAR Exchange Rate", ticker: "GBP/ZAR", color: "#d4a84b" },
        "silver": { name: "Silver Bullion Spot (XAG/USD)", ticker: "SILVER", color: "#d4a84b" },
        "sacpi": { name: "SA CPI Headline Inflation Rate", ticker: "SACPI", color: "#f97316" }
    };

    if (state.selectedEtfs.length === 0 && activeIndex && BENCHMARK_METADATA[activeIndex]) {
        const bMeta = BENCHMARK_METADATA[activeIndex];
        const seriesObj = getIndexHistorySeries(activeIndex, length);
        const rawPrices = Array.isArray(seriesObj) ? seriesObj : (seriesObj?.rawCurve || []);
        const basePrice = (rawPrices.length > 0 && rawPrices[0] !== 0) ? rawPrices[0] : 1.0;
        const pctReturns = rawPrices.map(p => {
            const ret = basePrice !== 0 ? (((p - basePrice) / basePrice) * 100) : 0;
            return parseFloat(ret.toFixed(2));
        });

        const finalReturn = pctReturns[pctReturns.length - 1] ?? 0;
        const returnSign = finalReturn >= 0 ? "+" : "";
        const returnLabel = `${bMeta.name}: ${returnSign}${finalReturn.toFixed(1)}%`;

        if (chartMainTitle) {
            chartMainTitle.textContent = `${bMeta.name} Performance`;
        }

        const timeframeLabel = _tfLabel(length);
        const currTag = state.currencyMode === "USD" ? "USD ($)" : "ZAR (R)";
        let subtitle = `Cumulative benchmark performance (${currTag}) over the last ${timeframeLabel} - [ ${returnLabel} ]`;
        if (chartSubTitle) chartSubTitle.textContent = subtitle;

        const dataset = {
            label: bMeta.name,
            ticker: bMeta.ticker,
            data: pctReturns,
            rawPrices: rawPrices,
            borderColor: bMeta.color,
            backgroundColor: "transparent",
            borderWidth: 2.5,
            pointRadius: pctReturns.map(() => 0),
            pointHoverRadius: pctReturns.map(() => 5),
            pointBackgroundColor: bMeta.color,
            pointBorderColor: "transparent",
            pointBorderWidth: 0,
            pointStyle: "circle",
            tension: 0.15,
            fill: false,
        };

        renderChart(dateLabels, [dataset], "%");
        return;
    }

    if (chartMainTitle) {
        chartMainTitle.textContent = state.selectedEtfs.length > 0
            ? "ETF Cumulative Returns"
            : "JSE Index Benchmark (Satrix 40)";
    }

    const returnLabels = [];
    const datasets = tickersToPlot.map((ticker, index) => {
        const etf = state.etfs.find(e => e.ticker === ticker);
        if (!etf) return null;

        const rawPrices = etf.history ? etf.history.slice(-length) : [];
        const basePrice = rawPrices.length > 0 ? rawPrices[0] : 1.0;

        const isUsd = state.currencyMode === "USD";
        const getPeriodFx = (days) => {
            if (days <= 25) return (state.fxChange30d && !isNaN(state.fxChange30d)) ? state.fxChange30d : -0.005;
            if (days <= 70) return (state.fxChange90d && !isNaN(state.fxChange90d)) ? state.fxChange90d : -0.015;
            if (days <= 130) return (state.fxChange180d && !isNaN(state.fxChange180d)) ? state.fxChange180d : -0.035;
            if (days <= 200) return (state.fxChangeYtd && !isNaN(state.fxChangeYtd)) ? state.fxChangeYtd : -0.0111;
            return (state.fxChange1y && !isNaN(state.fxChange1y)) ? state.fxChange1y : -0.0819;
        };
        const periodFx = getPeriodFx(length);

        const pctReturns = [];
        const paddedPrices = [];
        for (let i = 0; i < length - rawPrices.length; i++) {
            pctReturns.push(null);
            paddedPrices.push(null);
        }
        rawPrices.forEach((price, idx) => {
            let zarRet = basePrice !== 0 ? (((price - basePrice) / basePrice) * 100) : 0.0;
            if (isUsd) {
                // Apply cumulative daily FX scaling factor
                const stepFx = (idx / Math.max(1, rawPrices.length - 1)) * periodFx;
                zarRet = (((1 + (zarRet / 100)) / (1 + stepFx)) - 1) * 100;
            }
            pctReturns.push(parseFloat(zarRet.toFixed(2)));
            paddedPrices.push(price);
        });

        const finalReturn = pctReturns[pctReturns.length - 1];
        if (finalReturn !== undefined && finalReturn !== null) {
            const currPrefix = isUsd ? "$ " : "";
            returnLabels.push(`${etf.ticker}: ${currPrefix}${finalReturn >= 0 ? "+" : ""}${finalReturn.toFixed(1)}%`);
        }

        // Inception-point highlight arrays
        const pointRadiusArr = [], pointHoverRadiusArr = [], pointBgColorArr = [], pointBorderColorArr = [], pointBorderWidthArr = [], pointStyleArr = [];
        const hasInceptionDot = rawPrices.length < length;
        const inceptionIndex = length - rawPrices.length;

        for (let i = 0; i < length; i++) {
            if (hasInceptionDot && i === inceptionIndex) {
                pointRadiusArr.push(6); pointHoverRadiusArr.push(9);
                pointBgColorArr.push("#ffffff"); pointBorderColorArr.push(chartColors[index % chartColors.length]);
                pointBorderWidthArr.push(3); pointStyleArr.push("circle");
            } else {
                pointRadiusArr.push(0); pointHoverRadiusArr.push(5);
                pointBgColorArr.push(chartColors[index % chartColors.length]); pointBorderColorArr.push("transparent");
                pointBorderWidthArr.push(0); pointStyleArr.push("circle");
            }
        }

        return {
            label: etf.ticker,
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
            fill: false,
        };
    }).filter(d => d !== null);

    const timeframeLabel = _tfLabel(length);
    const currTag = state.currencyMode === "USD" ? `USD ($) [FX Spot: R${((state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203).toFixed(2)}]` : "ZAR (R)";
    let subtitle = `Cumulative return (${currTag}) over the last ${timeframeLabel}`;
    if (returnLabels.length > 0) subtitle += ` - [ ${returnLabels.join(" | ")} ]`;
    if (chartSubTitle) chartSubTitle.textContent = subtitle;

    renderChart(dateLabels, datasets, "%");
}

// ─── Efficient Frontier Scatter ──────────────────────────────────────────────
export function drawEfficientFrontier(frontierPoints, optimalPoint, currentPoint, minVolPoint) {
    const chartMainTitle = dom("chart-main-title");
    const chartSubTitle = dom("chart-sub-title");
    const timeframeContainer = qs(".timeframe-buttons");
    const clearChartBtn = dom("clear-chart-btn");

    state.chartMode = "frontier";
    if (typeof window !== "undefined") window.chartMode = "frontier";
    state.selectedEtfs = [];
    if (typeof window !== "undefined") window.selectedEtfs = [];
    updateComparisonChips();
    updateChartControls();
    hideChartOverlay();

    if (timeframeContainer) timeframeContainer.classList.add("hide");
    if (clearChartBtn) clearChartBtn.classList.add("hide");

    const activeTab = qs(".nav-tab.active")?.dataset?.tab;
    if (chartMainTitle) {
        chartMainTitle.textContent = activeTab === "optimizer"
            ? "Modern Portfolio Theory: Efficient Frontier"
            : state.activePortfolioId === "ai"
                ? "Modern Portfolio Theory: Efficient Frontier (AI)"
                : "Modern Portfolio Theory: Efficient Frontier (Custom)";
    }
    if (chartSubTitle) {
        chartSubTitle.textContent = "Expected Annual Return vs Volatility (Risk) based on daily covariance metrics";
    }

    const datasets = [];
    if (frontierPoints && frontierPoints.length > 0) {
        datasets.push({ 
            label: "Simulated Portfolios", 
            data: frontierPoints, 
            backgroundColor: "rgba(212, 168, 75, 0.45)", 
            borderColor: "rgba(212, 168, 75, 0.65)", 
            borderWidth: 0.6, 
            pointRadius: 3, 
            pointHoverRadius: 5, 
            showLine: false 
        });
    }
    if (optimalPoint) {
        datasets.push({ 
            label: "Max Sharpe Ratio Optimal", 
            data: [optimalPoint], 
            backgroundColor: "#d4a84b", 
            borderColor: "#d4a84b", 
            borderWidth: 2.5, 
            pointRadius: 9, 
            pointHoverRadius: 11, 
            showLine: false 
        });
    }
    if (minVolPoint) {
        datasets.push({ 
            label: "Minimum Risk (Min Vol)", 
            data: [minVolPoint], 
            backgroundColor: "#2ec282", 
            borderColor: "#ffffff", 
            borderWidth: 2.5, 
            pointRadius: 9, 
            pointHoverRadius: 11, 
            showLine: false 
        });
    }
    if (currentPoint) {
        datasets.push({ 
            label: activeTab === "optimizer" ? "Sandbox Target" : "My Current Allocation", 
            data: [currentPoint], 
            backgroundColor: "#f59e0b", 
            borderColor: "#ffffff", 
            borderWidth: 2.5, 
            pointRadius: 9, 
            pointHoverRadius: 11, 
            showLine: false 
        });
    }

    renderChart(null, datasets, "%", "scatter");
}

// ─── Core Chart Renderer ────────────────────────────────────────────────────
export function renderChart(labels, datasets, yUnit, chartType = "line") {
    const chartSubTitle = dom("chart-sub-title");

    if (typeof Chart === "undefined" || !window.Chart) {
        console.error("[chart] Chart.js not loaded.");
        showChartOverlay("Chart Library Error", "Chart.js library failed to load. Please check your internet connection.");
        return;
    }

    const canvas = dom("performanceChart");
    if (!canvas) return;
    canvas.style.display = "block";
    const corrContainer = dom("compare-correlation-container");
    if (corrContainer) {
        corrContainer.style.display = "none";
        corrContainer.classList.add("hide");
    }

    const ctx = canvas.getContext("2d");
    hideChartOverlay();

    if (state.chartInstance) state.chartInstance.destroy();

    const isScatter = chartType === "scatter";

    state.chartInstance = new Chart(ctx, {
        type: chartType,
        data: { labels: isScatter ? [] : labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { intersect: isScatter, mode: isScatter ? "nearest" : "index" },
            plugins: {
                legend: {
                    display: true,
                    position: "top",
                    labels: { color: "#94a3b8", font: { family: "Outfit", size: 11, weight: 600 } },
                    onClick: function(e, legendItem, legend) {
                        const index = legendItem.datasetIndex;
                        const ci = legend.chart;
                        state.isolatedDatasetIndex = state.isolatedDatasetIndex === index ? null : index;

                        const isUsd = state.currencyMode === "USD";
                        const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203;
                        const currPrefix = isUsd ? "$ " : "";

                        if (chartSubTitle) {
                            if (state.chartMode === "comparison") {
                                const rl = [];
                                ci.data.datasets.forEach((ds, idx) => {
                                    if (state.isolatedDatasetIndex === null || state.isolatedDatasetIndex === idx) {
                                        const fr = ds.data[ds.data.length - 1];
                                        if (fr != null) rl.push(`${ds.ticker || ds.label.split(" ")[0]}: ${currPrefix}${fr >= 0 ? "+" : ""}${fr.toFixed(1)}%`);
                                    }
                                });
                                const currTag = isUsd ? `USD ($) [FX Spot: R${fxRateNow.toFixed(2)}]` : "ZAR (R)";
                                let sub = `Cumulative return (${currTag}) over the last ${_tfLabel(state.timeframeDays)}`;
                                if (rl.length) sub += ` - [ ${rl.join(" | ")} ]`;
                                chartSubTitle.textContent = sub;
                            } else if (state.chartMode === "backtest") {
                                const rl = [];
                                const sc = 10000;
                                ci.data.datasets.forEach((ds, idx) => {
                                    if (state.isolatedDatasetIndex === null || state.isolatedDatasetIndex === idx) {
                                        const fv = ds.data[ds.data.length - 1] || sc;
                                        const rp = ((fv - sc) / sc) * 100;
                                        const type = ds.datasetType === "portfolio" ? "Portfolio" : ds.datasetType === "custom_portfolio" ? "Custom Portfolio" : "Benchmark";
                                        rl.push(`${type}: ${currPrefix}${rp >= 0 ? "+" : ""}${rp.toFixed(1)}%`);
                                    }
                                });
                                const currTag = isUsd ? `Growth of $${(10000 / fxRateNow).toFixed(0)} USD` : "Growth of R10,000";
                                let sub = `${currTag} invested over the last ${_tfLabel(state.timeframeDays)}`;
                                if (rl.length) sub += ` - [ ${rl.join(" | ")} ]`;
                                chartSubTitle.textContent = sub;
                            }
                        }
                    },
                },
                tooltip: {
                    enabled: true,
                    backgroundColor: "rgba(15,22,42,0.95)",
                    titleColor: "#f8fafc",
                    bodyColor: "#e2e8f0",
                    titleFont: { family: "Outfit", weight: 700 },
                    bodyFont: { family: "Outfit" },
                    borderColor: "rgba(255,255,255,0.08)",
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        label: function(context) {
                            const isUsd = state.currencyMode === "USD";
                            const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203;

                            if (isScatter) {
                                const rv = context.raw;
                                const currPrefix = isUsd ? "$ " : "";
                                if (rv && rv.label) return `${rv.label}: Return ${currPrefix}${rv.y.toFixed(2)}%, Volatility ${rv.x.toFixed(2)}%`;
                                if (rv) return `Simulated Portfolio: Return ${currPrefix}${rv.y.toFixed(2)}%, Volatility ${rv.x.toFixed(2)}%`;
                                return "";
                            }
                            let ticker = context.dataset.label;
                            const etf = state.etfs.find(e => e.ticker === ticker);
                            let label = etf ? `${etf.ticker} (${etf.name})` : ticker;
                            if (label) label += ": ";

                            if (context.parsed.y !== undefined) {
                                if (yUnit === "%") {
                                    const sign = context.parsed.y > 0 ? "+" : "";
                                    label += isUsd ? `$ ${sign}${context.parsed.y.toFixed(2)}%` : `${sign}${context.parsed.y.toFixed(2)}%`;
                                } else {
                                    if (isUsd) {
                                        const usdVal = context.parsed.y / fxRateNow;
                                        label += `$${usdVal.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                                    } else {
                                        label += `R${context.parsed.y.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                                    }
                                }
                            }
                            const ds = context.dataset;
                            if (ds.pointRadius && Array.isArray(ds.pointRadius) && ds.pointRadius[context.dataIndex] > 0) {
                                label += " * [INCEPTION DATE - Fund Launched]";
                            }
                            if (ds.rawPrices && ds.rawPrices[context.dataIndex] != null) {
                                const zarPrice = ds.rawPrices[context.dataIndex];
                                if (isUsd) {
                                    const usdPrice = zarPrice / fxRateNow;
                                    label += ` (Price: $${usdPrice.toFixed(2)} USD | R${zarPrice.toFixed(2)} ZAR)`;
                                } else {
                                    label += ` (Price: R${zarPrice.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
                                }
                            }
                            return label;
                        },
                    },
                },
            },
            scales: {
                x: {
                    type: isScatter ? "linear" : "category",
                    position: "bottom",
                    title: { display: isScatter, text: "Annualized Volatility (Risk)", color: "#94a3b8", font: { family: "Outfit", size: 11, weight: 600 } },
                    grid: { color: "rgba(255,255,255,0.02)" },
                    ticks: {
                        color: "#64748b",
                        font: { family: "Outfit", size: 10 },
                        maxRotation: 0,
                        minRotation: 0,
                        callback: function(value, index, ticks) {
                            if (isScatter) return typeof value === "number" ? `${value.toFixed(1)}%` : value;
                            const label = this.getLabelForValue(value);
                            if (!label) return "";
                            const parts = label.split(" ");
                            if (parts.length < 3) return label;
                            const [day, month, year] = parts;
                            const totalCount = ticks.length;
                            if (state.timeframeDays <= 63) {
                                const step = state.timeframeDays <= 21 ? 3 : 7;
                                return (index % step === 0 || index === totalCount - 1) ? `${day} ${month}` : "";
                            }
                            if (state.timeframeDays <= 250) {
                                const step = state.timeframeDays <= 126 ? 15 : 21;
                                return (index % step === 0 || index === totalCount - 1) ? `${month} ${year}` : "";
                            }
                            const step = state.timeframeDays <= 750 ? 63 : 125;
                            return (index % step === 0 || index === totalCount - 1) ? `${month} ${year}` : "";
                        },
                    },
                },
                y: {
                    type: (document.getElementById("log-scale-checkbox")?.checked && state.chartMode === "backtest") ? "logarithmic" : "linear",
                    grid: { color: "rgba(255,255,255,0.02)" },
                    title: { display: isScatter, text: "Expected Annual Return", color: "#94a3b8", font: { family: "Outfit", size: 11, weight: 600 } },
                    ticks: {
                        color: "#64748b",
                        font: { family: "Outfit", size: 10 },
                        callback: (value) => {
                            if (isScatter || yUnit === "%") return typeof value === "number" ? `${value.toFixed(1)}%` : value;
                            const isUsd = state.currencyMode === "USD";
                            const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.6203;
                            if (isUsd) {
                                const usdVal = value / fxRateNow;
                                return typeof value === "number" ? `$${(usdVal / 1000).toFixed(1)}k` : value;
                            }
                            return typeof value === "number" ? `R${value / 1000}k` : value;
                        },
                    },
                },
            },
        },
    });
}

// ─── Overlay helpers ────────────────────────────────────────────────────────
export function showChartOverlay(title, desc) {
    if (state.chartInstance) {
        state.chartInstance.destroy();
        state.chartInstance = null;
    }
    const overlay = dom("chart-msg-overlay");
    const titleEl = dom("chart-msg-title");
    const descEl = dom("chart-msg-desc");
    if (titleEl) titleEl.textContent = title;
    if (descEl) descEl.textContent = desc;
    if (overlay) overlay.classList.remove("hide");
}

export function hideChartOverlay() {
    const overlay = dom("chart-msg-overlay");
    if (overlay) overlay.classList.add("hide");
}

// ─── Private helpers ────────────────────────────────────────────────────────
function _tfLabel(days) {
    return days === 21 ? "1 month"
        : days === 63 ? "3 months"
        : days === 126 ? "6 months"
        : days === 250 ? "1 year"
        : days === 750 ? "3 years"
        : "5 years";
}

// ─── Innovative Comparison Visual Modes ─────────────────────────────────────

/**
 * Render multi-dataset Radar Spider Chart (Fund Fingerprint)
 */
export function renderRadarChart(labels, datasets) {
    if (typeof Chart === "undefined" || !window.Chart) {
        console.error("[chart] Chart.js not loaded.");
        return;
    }

    const canvas = dom("performanceChart");
    if (!canvas) return;
    canvas.style.display = "block";
    const corrContainer = dom("compare-correlation-container");
    if (corrContainer) {
        corrContainer.style.display = "none";
        corrContainer.classList.add("hide");
    }

    const ctx = canvas.getContext("2d");
    hideChartOverlay();

    if (state.chartInstance) state.chartInstance.destroy();

    state.chartInstance = new Chart(ctx, {
        type: "radar",
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            elements: {
                line: { borderWidth: 2.5 }
            },
            scales: {
                r: {
                    angleLines: { color: "rgba(255, 255, 255, 0.08)" },
                    grid: { color: "rgba(255, 255, 255, 0.06)" },
                    pointLabels: {
                        color: "#94a3b8",
                        font: { family: "Outfit", size: 11, weight: 600 }
                    },
                    ticks: {
                        display: true,
                        backdropColor: "transparent",
                        color: "#64748b",
                        stepSize: 20,
                        font: { size: 9 }
                    },
                    suggestedMin: 0,
                    suggestedMax: 100
                }
            },
            plugins: {
                legend: {
                    display: true,
                    position: "top",
                    labels: { color: "#94a3b8", font: { family: "Outfit", size: 11, weight: 600 } }
                },
                tooltip: {
                    backgroundColor: "rgba(15,22,42,0.95)",
                    titleColor: "#f8fafc",
                    bodyColor: "#e2e8f0",
                    titleFont: { family: "Outfit", weight: 700 },
                    bodyFont: { family: "Outfit" },
                    borderColor: "rgba(255,255,255,0.08)",
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        label: function(context) {
                            const ds = context.dataset;
                            const rawMeta = ds.rawMeta ? ds.rawMeta[context.dataIndex] : null;
                            const score = context.parsed.r;
                            if (rawMeta) {
                                return `${ds.label}: ${score.toFixed(0)}/100 (${rawMeta})`;
                            }
                            return `${ds.label}: ${score.toFixed(0)}/100`;
                        }
                    }
                }
            }
        }
    });
}

/**
 * Multi-Factor Radar Fingerprint
 */
export function drawComparisonRadarChart(tickersToPlot) {
    const chartMainTitle = dom("chart-main-title");
    const chartSubTitle = dom("chart-sub-title");
    const timeframeContainer = qs(".timeframe-buttons");
    if (timeframeContainer) timeframeContainer.classList.add("hide");

    if (chartMainTitle) {
        chartMainTitle.textContent = "Multi-Factor Radar";
    }
    if (chartSubTitle) {
        chartSubTitle.textContent = "6-pillar fund fingerprint: Return, Cost, Sharpe, Volatility, Yield & Liquidity";
    }

    const labels = [
        "1Y Return",
        "Low Cost (TER)",
        "Sharpe (Efficiency)",
        "Stability (Low Vol)",
        "Dividend Yield",
        "Market Liquidity"
    ];

    const datasets = tickersToPlot.map((ticker, index) => {
        const etf = state.etfs.find(e => e.ticker === ticker);
        if (!etf) return null;

        const ret = etf.r250 !== undefined && etf.r250 !== null ? etf.r250 : 10;
        const ter = etf.ter !== undefined && etf.ter !== null ? etf.ter : 0.5;
        const sharpe = etf.sharpe !== undefined && etf.sharpe !== null ? etf.sharpe : 0.5;
        const vol = etf.volatility !== undefined && etf.volatility !== null ? etf.volatility : 16;
        const yld = etf.yield !== undefined && etf.yield !== null ? etf.yield : 2.5;
        const sizeOrTurnover = etf.turnover || etf.size || 500;

        // Normalized 0-100 scores
        const scoreReturn = Math.max(5, Math.min(98, Math.round((ret + 15) * 2.2)));
        const scoreLowCost = Math.max(5, Math.min(98, Math.round(100 - (ter / 1.4) * 90)));
        const scoreSharpe = Math.max(5, Math.min(98, Math.round((sharpe + 0.3) * 45)));
        const scoreStability = Math.max(5, Math.min(98, Math.round(100 - (vol / 36) * 90)));
        const scoreYield = Math.max(5, Math.min(98, Math.round((yld / 9) * 95)));
        const scoreLiquidity = Math.max(10, Math.min(98, Math.round(Math.log10(Math.max(10, sizeOrTurnover)) * 25)));

        const color = chartColors[index % chartColors.length];

        return {
            label: etf.ticker,
            data: [scoreReturn, scoreLowCost, scoreSharpe, scoreStability, scoreYield, scoreLiquidity],
            rawMeta: [
                `1Y Return: ${ret >= 0 ? "+" : ""}${ret.toFixed(1)}%`,
                `TER: ${ter.toFixed(2)}%`,
                `Sharpe: ${sharpe.toFixed(2)}`,
                `Ann. Volatility: ${vol.toFixed(1)}%`,
                `Yield: ${yld.toFixed(2)}%`,
                `Size/Turnover: R${Math.round(sizeOrTurnover).toLocaleString()}M`
            ],
            borderColor: color,
            backgroundColor: color.startsWith("#") ? `${color}28` : "rgba(212, 168, 75, 0.15)",
            pointBackgroundColor: color,
            pointBorderColor: "#ffffff",
            pointHoverBackgroundColor: "#ffffff",
            pointHoverBorderColor: color,
            pointRadius: 4,
            pointHoverRadius: 7,
            borderWidth: 2.5
        };
    }).filter(Boolean);

    renderRadarChart(labels, datasets);
}

/**
 * Risk vs. Return Scatter Horizon with Capital Allocation Line
 */
export function drawComparisonScatterChart(tickersToPlot) {
    const chartMainTitle = dom("chart-main-title");
    const chartSubTitle = dom("chart-sub-title");
    const timeframeContainer = qs(".timeframe-buttons");
    if (timeframeContainer) timeframeContainer.classList.add("hide");

    if (chartMainTitle) {
        chartMainTitle.textContent = "Risk vs Return Horizon";
    }
    if (chartSubTitle) {
        chartSubTitle.textContent = "Annualized Volatility (X) vs 1-Year Return (Y). Portfolios toward the upper-left offer superior risk-efficiency.";
    }

    const datasets = [];

    // Reference Risk-Free Rate / Cash Baseline (7.5% in SA)
    const riskFreeRate = 7.5;
    datasets.push({
        label: "Cash / Risk-Free Baseline (7.5%)",
        data: [{ x: 0, y: riskFreeRate, label: "SARB / Cash Benchmark" }],
        backgroundColor: "#64748b",
        borderColor: "#94a3b8",
        borderWidth: 2,
        pointRadius: 6,
        pointHoverRadius: 8,
        showLine: false
    });

    let bestSharpeEtf = null;
    let maxSharpe = -999;

    tickersToPlot.forEach((ticker, index) => {
        const etf = state.etfs.find(e => e.ticker === ticker);
        if (!etf) return;

        const vol = parseFloat(etf.volatility !== undefined ? etf.volatility : 15);
        const ret = parseFloat(etf.r250 !== undefined ? etf.r250 : 10);
        const sharpe = parseFloat(etf.sharpe !== undefined ? etf.sharpe : (ret - riskFreeRate) / Math.max(1, vol));

        if (sharpe > maxSharpe) {
            maxSharpe = sharpe;
            bestSharpeEtf = { ticker: etf.ticker, vol, ret, sharpe };
        }

        const color = chartColors[index % chartColors.length];
        datasets.push({
            label: `${etf.ticker} (${etf.name || ticker})`,
            data: [{ x: vol, y: ret, label: etf.ticker, sharpe, etf }],
            backgroundColor: color,
            borderColor: "#ffffff",
            borderWidth: 2,
            pointRadius: 9,
            pointHoverRadius: 12,
            showLine: false
        });
    });

    // Add Capital Allocation Line (CAL) to the highest Sharpe fund
    if (bestSharpeEtf && bestSharpeEtf.vol > 0) {
        const calEndVol = Math.max(25, bestSharpeEtf.vol * 1.35);
        const calEndRet = riskFreeRate + bestSharpeEtf.sharpe * calEndVol;
        datasets.push({
            label: `Capital Allocation Line (${bestSharpeEtf.ticker})`,
            data: [
                { x: 0, y: riskFreeRate },
                { x: bestSharpeEtf.vol, y: bestSharpeEtf.ret },
                { x: calEndVol, y: calEndRet }
            ],
            borderColor: "rgba(212, 168, 75, 0.4)",
            borderWidth: 1.5,
            borderDash: [5, 5],
            pointRadius: 0,
            fill: false,
            showLine: true
        });
    }

    renderChart(null, datasets, "%", "scatter");
}

/**
 * Underwater Drawdown Mountain Chart
 */
export function drawComparisonDrawdownChart(tickersToPlot) {
    const chartMainTitle = dom("chart-main-title");
    const chartSubTitle = dom("chart-sub-title");
    const timeframeContainer = qs(".timeframe-buttons");
    if (timeframeContainer) timeframeContainer.classList.remove("hide");

    const length = (window.timeframeDays || state.timeframeDays || 250);
    const dateLabels = generateTradingDates(length);

    if (chartMainTitle) {
        chartMainTitle.textContent = "Drawdown Mountain Chart";
    }

    const minDdLabels = [];
    const datasets = tickersToPlot.map((ticker, index) => {
        const etf = state.etfs.find(e => e.ticker === ticker);
        if (!etf) return null;

        const rawPrices = etf.history ? etf.history.slice(-length) : [];
        if (rawPrices.length === 0) return null;

        let peak = rawPrices[0] || 1;
        const dds = rawPrices.map(p => {
            if (p > peak) peak = p;
            return peak > 0 ? parseFloat((((p - peak) / peak) * 100).toFixed(2)) : 0.0;
        });

        const paddedDds = [];
        for (let i = 0; i < length - rawPrices.length; i++) {
            paddedDds.push(null);
        }
        dds.forEach(d => paddedDds.push(d));

        const maxDd = Math.min(...dds);
        minDdLabels.push(`${etf.ticker}: ${maxDd.toFixed(1)}%`);

        const color = chartColors[index % chartColors.length];
        return {
            label: etf.ticker,
            ticker: etf.ticker,
            data: paddedDds,
            borderColor: color,
            backgroundColor: color.startsWith("#") ? `${color}20` : "rgba(212, 168, 75, 0.12)",
            borderWidth: 2,
            pointRadius: 0,
            pointHoverRadius: 4,
            fill: "origin",
            tension: 0.15
        };
    }).filter(Boolean);

    const timeframeLabel = _tfLabel(length);
    let subtitle = `Peak-to-trough decline stress curves over the last ${timeframeLabel}`;
    if (minDdLabels.length > 0) subtitle += ` - [ Max Drawdown: ${minDdLabels.join(" | ")} ]`;
    if (chartSubTitle) chartSubTitle.textContent = subtitle;

    renderChart(dateLabels, datasets, "%", "line");
}

/**
 * Pairwise Pearson Correlation Matrix & Diversification Engine
 */
export function drawComparisonCorrelationMatrix(tickersToPlot) {
    const chartMainTitle = dom("chart-main-title");
    const chartSubTitle = dom("chart-sub-title");
    const timeframeContainer = qs(".timeframe-buttons");
    if (timeframeContainer) timeframeContainer.classList.remove("hide");

    if (chartMainTitle) {
        chartMainTitle.textContent = "Pairwise Correlation Matrix";
    }
    if (chartSubTitle) {
        chartSubTitle.textContent = "Rolling Pearson correlation (r) & diversification score across selected funds";
    }

    const container = dom("compare-correlation-container");
    if (!container) return;

    const length = (window.timeframeDays || state.timeframeDays || 250);
    const activeFunds = tickersToPlot.map(t => state.etfs.find(e => e.ticker === t)).filter(Boolean);

    if (activeFunds.length < 2) {
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; text-align: center; color: var(--text-muted); gap: 10px;">
                <i data-lucide="layers" style="width: 36px; height: 36px; color: var(--accent); opacity: 0.6;"></i>
                <div style="font-size: 14px; font-weight: 700; color: var(--text-primary);">Select 2 or More ETFs</div>
                <div style="font-size: 12px; max-width: 320px;">Pairwise correlation requires at least 2 funds to compute statistical co-movement and portfolio diversification benefit.</div>
            </div>
        `;
        if (window.lucide) lucide.createIcons();
        return;
    }

    // Compute pairwise correlation matrix
    const matrix = {};
    activeFunds.forEach(fA => {
        matrix[fA.ticker] = {};
        activeFunds.forEach(fB => {
            if (fA.ticker === fB.ticker) {
                matrix[fA.ticker][fB.ticker] = 1.0;
            } else {
                matrix[fA.ticker][fB.ticker] = computePairwiseCorrelation(fA, fB, length);
            }
        });
    });

    renderCorrelationMatrixHtml(container, activeFunds, matrix);
}

/**
 * Statistical Pearson Correlation between 2 ETFs
 */
export function computePairwiseCorrelation(etfA, etfB, length = 250) {
    const pricesA = etfA.history ? etfA.history.slice(-length) : [];
    const pricesB = etfB.history ? etfB.history.slice(-length) : [];
    const minLen = Math.min(pricesA.length, pricesB.length);
    if (minLen < 5) return 0.5;

    const sliceA = pricesA.slice(-minLen);
    const sliceB = pricesB.slice(-minLen);

    const retsA = [];
    const retsB = [];
    for (let i = 1; i < minLen; i++) {
        const rA = sliceA[i - 1] !== 0 ? (sliceA[i] - sliceA[i - 1]) / sliceA[i - 1] : 0;
        const rB = sliceB[i - 1] !== 0 ? (sliceB[i] - sliceB[i - 1]) / sliceB[i - 1] : 0;
        retsA.push(rA);
        retsB.push(rB);
    }

    const n = retsA.length;
    if (n < 4) return 0.5;

    const meanA = retsA.reduce((sum, v) => sum + v, 0) / n;
    const meanB = retsB.reduce((sum, v) => sum + v, 0) / n;

    let cov = 0, varA = 0, varB = 0;
    for (let i = 0; i < n; i++) {
        const diffA = retsA[i] - meanA;
        const diffB = retsB[i] - meanB;
        cov += diffA * diffB;
        varA += diffA * diffA;
        varB += diffB * diffB;
    }

    const denom = Math.sqrt(varA * varB);
    if (denom === 0) return 0.0;
    const r = cov / denom;
    return parseFloat(Math.max(-1.0, Math.min(1.0, r)).toFixed(2));
}

/**
 * Render correlation heatmap & diversification score card
 */
export function renderCorrelationMatrixHtml(container, activeFunds, matrix) {
    if (!container) return;

    let pairCount = 0;
    let sumCorr = 0;
    let minCorr = 999;
    let minPair = null;
    let maxCorr = -999;
    let maxPair = null;

    for (let i = 0; i < activeFunds.length; i++) {
        for (let j = i + 1; j < activeFunds.length; j++) {
            const fA = activeFunds[i].ticker;
            const fB = activeFunds[j].ticker;
            const r = matrix[fA] && matrix[fA][fB] !== undefined ? matrix[fA][fB] : 0.5;
            sumCorr += r;
            pairCount++;
            if (r < minCorr) {
                minCorr = r;
                minPair = [fA, fB];
            }
            if (r > maxCorr) {
                maxCorr = r;
                maxPair = [fA, fB];
            }
        }
    }

    const avgCorr = pairCount > 0 ? (sumCorr / pairCount) : 0.5;
    const divScore = Math.max(0, Math.min(100, Math.round((1 - avgCorr) * 100)));

    let scoreStatus = "";
    let scoreColor = "#2ec282";
    let scoreBadgeBg = "rgba(46, 194, 130, 0.15)";
    let scoreBadgeBorder = "rgba(46, 194, 130, 0.35)";

    if (divScore >= 65) {
        scoreStatus = "Optimal Diversification - Low systematic overlap";
        scoreColor = "#2ec282";
        scoreBadgeBg = "rgba(46, 194, 130, 0.15)";
        scoreBadgeBorder = "rgba(46, 194, 130, 0.35)";
    } else if (divScore >= 40) {
        scoreStatus = "Moderate Diversification - Balanced exposure with some co-movement";
        scoreColor = "#fbbf24";
        scoreBadgeBg = "rgba(245, 158, 11, 0.15)";
        scoreBadgeBorder = "rgba(245, 158, 11, 0.35)";
    } else {
        scoreStatus = "High Concentration Risk - Assets move closely in tandem";
        scoreColor = "#e55661";
        scoreBadgeBg = "rgba(229, 86, 97, 0.15)";
        scoreBadgeBorder = "rgba(229, 86, 97, 0.35)";
    }

    let tableHtml = `
        <div class="corr-table-wrapper">
            <table class="corr-table">
                <thead>
                    <tr>
                        <th style="text-align: left; padding-left: 12px;">Fund</th>
                        ${activeFunds.map(f => `<th>${f.ticker}</th>`).join("")}
                    </tr>
                </thead>
                <tbody>
    `;

    activeFunds.forEach(fA => {
        tableHtml += `
            <tr>
                <td style="text-align: left; font-weight: 700; color: var(--text-primary); padding-left: 12px; background: rgba(255,255,255,0.02); border-radius: 4px;">
                    ${fA.ticker}
                </td>
        `;
        activeFunds.forEach(fB => {
            if (fA.ticker === fB.ticker) {
                tableHtml += `<td class="corr-cell corr-diag" title="${fA.ticker}: Perfect self-correlation">1.00</td>`;
            } else {
                const r = matrix[fA.ticker][fB.ticker];
                let cellClass = "corr-med";
                let tip = "Moderate correlation";
                if (r <= 0.40) {
                    cellClass = "corr-low";
                    tip = "Strong diversification benefit";
                } else if (r >= 0.75) {
                    cellClass = "corr-high";
                    tip = "High co-movement & overlap";
                }
                tableHtml += `<td class="corr-cell ${cellClass}" title="${fA.ticker} vs ${fB.ticker} (r = ${r}): ${tip}">${r >= 0 ? "+" : ""}${r.toFixed(2)}</td>`;
            }
        });
        tableHtml += `</tr>`;
    });

    tableHtml += `
                </tbody>
            </table>
        </div>
    `;

    const summaryCardHtml = `
        <div class="corr-summary-card">
            <div class="corr-score-gauge">
                <div style="display:flex; flex-direction:column;">
                    <span style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 700;">Diversification Score</span>
                    <span class="corr-score-val" style="color: ${scoreColor};">${divScore} <span style="font-size: 12px; font-weight: 600; color: var(--text-secondary);">/ 100</span></span>
                </div>
                <div style="background: ${scoreBadgeBg}; border: 1px solid ${scoreBadgeBorder}; color: ${scoreColor}; padding: 3px 8px; border-radius: 50px; font-size: 10.5px; font-weight: 700; margin-left: 6px;">
                    ${scoreStatus}
                </div>
            </div>
            <div style="display: flex; gap: 14px; font-size: 11px; color: var(--text-secondary); flex-wrap: wrap;">
                ${minPair ? `<div>🌱 <strong>Best Diversifiers:</strong> <span style="color: #2ec282; font-weight: 700;">${minPair[0]} & ${minPair[1]}</span> (r = ${minCorr.toFixed(2)})</div>` : ""}
                ${maxPair ? `<div>⚠️ <strong>Highest Overlap:</strong> <span style="color: #e55661; font-weight: 700;">${maxPair[0]} & ${maxPair[1]}</span> (r = ${maxCorr.toFixed(2)})</div>` : ""}
            </div>
        </div>
    `;

    container.innerHTML = summaryCardHtml + tableHtml;
    if (window.lucide) lucide.createIcons();
}

/**
 * Change comparison visual mode (returns | radar | scatter | drawdown | correlation)
 */
export function setCompareVisualMode(mode) {
    state.compareVisualMode = mode;
    if (typeof window !== "undefined") window.compareVisualMode = mode;

    const modeButtons = document.querySelectorAll("#compare-mode-selector .compare-mode-btn");
    modeButtons.forEach(b => {
        b.classList.toggle("active", b.dataset.compareMode === mode);
    });

    const dockButtons = document.querySelectorAll("#floating-dock-modes .floating-dock-btn");
    dockButtons.forEach(b => {
        b.classList.toggle("active", b.dataset.mode === mode);
    });

    const canvas = dom("performanceChart");
    const corrContainer = dom("compare-correlation-container");
    if (mode === "correlation") {
        if (canvas) canvas.style.display = "none";
        if (corrContainer) {
            corrContainer.style.display = "flex";
            corrContainer.classList.remove("hide");
        }
    } else {
        if (canvas) canvas.style.display = "block";
        if (corrContainer) {
            corrContainer.style.display = "none";
            corrContainer.classList.add("hide");
        }
    }

    drawComparisonChart();
}

/**
 * 1-Click Comparison Presets
 */
export function applyComparePreset(presetKey) {
    let targetTickers = [];
    if (presetKey === "core_global") {
        targetTickers = ["STX40", "SYG500", "GLD"];
    } else if (presetKey === "tech_top40") {
        targetTickers = ["SYG500", "STXNDQ", "STX40"];
    } else if (presetKey === "income_bonds") {
        targetTickers = ["NFGOVI", "PREXT", "STXDIV"];
    }

    if (state.etfs && state.etfs.length > 0) {
        targetTickers = targetTickers.filter(t => state.etfs.some(e => e.ticker === t));
        if (targetTickers.length === 0) {
            targetTickers = state.etfs.slice(0, 3).map(e => e.ticker);
        }
    }

    state.chartMode = "comparison";
    state.selectedEtfs = targetTickers;
    if (typeof window !== "undefined") {
        window.chartMode = "comparison";
        window.selectedEtfs = targetTickers;
    }

    updateComparisonChips();
    updateFloatingCompareDock();
    drawComparisonChart();
}

/**
 * Floating Comparison Dock Controller
 */
export function updateFloatingCompareDock() {
    const dock = dom("floating-compare-dock");
    const countEl = dom("dock-count");
    const chipsEl = dom("floating-dock-chips");
    if (!dock) return;

    const count = state.selectedEtfs.length;
    if (countEl) countEl.textContent = count;

    if (count === 0) {
        dock.classList.add("hide");
        return;
    }

    if (chipsEl) {
        chipsEl.innerHTML = "";
        state.selectedEtfs.forEach((ticker, idx) => {
            const etf = state.etfs.find(e => e.ticker === ticker);
            const ret = etf && etf.r250 !== undefined ? etf.r250 : null;
            const retText = ret !== null ? `${ret >= 0 ? "+" : ""}${ret.toFixed(1)}%` : "";
            const retColor = ret !== null && ret >= 0 ? "#2ec282" : "#e55661";
            const color = chartColors[idx % chartColors.length];

            const chip = document.createElement("div");
            chip.className = "floating-dock-chip";
            chip.innerHTML = `
                <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${color};"></span>
                <span>${ticker}</span>
                ${retText ? `<span style="color:${retColor}; font-size:9.5px;">${retText}</span>` : ""}
                <button style="background:none; border:none; color:var(--text-muted); cursor:pointer; padding:0 2px; font-size:11px;" title="Remove ${ticker}">×</button>
            `;
            chip.querySelector("button").addEventListener("click", (e) => {
                e.stopPropagation();
                toggleEtfSelection(ticker);
            });
            chipsEl.appendChild(chip);
        });
    }

    checkFloatingDockVisibility();
}

export function checkFloatingDockVisibility() {
    const dock = dom("floating-compare-dock");
    if (!dock) return;
    if (state.selectedEtfs.length === 0) {
        dock.classList.add("hide");
        return;
    }
    const chartAside = qs(".dashboard-chart-aside");
    const isChartHidden = chartAside && chartAside.classList.contains("hide");
    if (isChartHidden) {
        dock.classList.remove("hide");
        return;
    }
    const chartWrapper = qs(".chart-section") || dom("performanceChart");
    if (!chartWrapper) return;
    const rect = chartWrapper.getBoundingClientRect();
    if (rect.bottom < 80) {
        dock.classList.remove("hide");
    } else {
        dock.classList.add("hide");
    }
}

/**
 * Reveals the interactive comparison chart panel from any workspace tab,
 * draws the active comparison (or requested visual mode), resizes Chart.js,
 * and smoothly scrolls directly to the chart.
 */
export function openAndJumpToChart(requestedMode = null) {
    const chartAside = qs(".dashboard-chart-aside");
    const dashContainer = qs(".dashboard-main-container");
    const chartModeToggle = dom("chart-mode-toggle");
    const rebalanceWrapper = dom("rebalance-toggle-wrapper");

    if (chartAside) {
        chartAside.classList.remove("hide");
        chartAside.style.width = "100%";
        chartAside.style.maxWidth = "100%";
        chartAside.style.marginBottom = "18px";
    }
    if (dashContainer) {
        dashContainer.classList.remove("full-width-mode");
        dashContainer.classList.add("chart-expanded");
    }
    if (chartModeToggle) chartModeToggle.classList.add("hide");
    if (rebalanceWrapper) rebalanceWrapper.classList.add("hide");

    if (!Array.isArray(state.selectedEtfs) || state.selectedEtfs.length === 0) {
        state.selectedEtfs = ["STX40"];
        if (typeof window !== "undefined") window.selectedEtfs = state.selectedEtfs;
    }
    state.chartMode = "comparison";
    if (typeof window !== "undefined") window.chartMode = "comparison";

    updateComparisonChips();
    const targetMode = requestedMode || state.compareVisualMode || "returns";
    if (typeof setCompareVisualMode === "function") {
        setCompareVisualMode(targetMode);
    } else {
        drawComparisonChart();
    }

    requestAnimationFrame(() => {
        if (state.chartInstance && typeof state.chartInstance.resize === "function") {
            try { state.chartInstance.resize(); } catch (_) {}
        }
        const scrollTarget = chartAside || dom("performanceChart") || dom("chart-main-title");
        if (scrollTarget) {
            scrollTarget.scrollIntoView({ behavior: "smooth", block: "start" });
        }
        setTimeout(checkFloatingDockVisibility, 250);
    });
}

export function hideJumpChart() {
    const chartAside = qs(".dashboard-chart-aside");
    const dashContainer = qs(".dashboard-main-container");
    if (chartAside) chartAside.classList.add("hide");
    if (dashContainer) {
        dashContainer.classList.remove("chart-expanded");
        dashContainer.classList.add("full-width-mode");
    }
    checkFloatingDockVisibility();
}

/**
 * Initialize event listeners for comparison visual modes, presets, and floating dock
 */
export function initCompareEnhancements() {
    // Mode buttons in chart controls
    const modeButtons = document.querySelectorAll("#compare-mode-selector .compare-mode-btn");
    modeButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.compareMode;
            if (mode) setCompareVisualMode(mode);
        });
    });

    // Preset buttons
    const presetButtons = document.querySelectorAll("#compare-presets-bar .compare-preset-mini-btn");
    presetButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const presetKey = btn.dataset.preset;
            if (presetKey) applyComparePreset(presetKey);
        });
    });

    // Floating dock actions
    const jumpBtn = dom("dock-btn-jump");
    if (jumpBtn) {
        jumpBtn.addEventListener("click", (e) => {
            e.preventDefault();
            openAndJumpToChart();
        });
    }

    const hideChartBtn = dom("btn-hide-jump-chart");
    if (hideChartBtn) {
        hideChartBtn.addEventListener("click", () => {
            hideJumpChart();
        });
    }

    const clearBtn = dom("dock-btn-clear");
    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            drawDefaultChart();
        });
    }

    const closeBtn = dom("dock-btn-close");
    if (closeBtn) {
        closeBtn.addEventListener("click", () => {
            const dock = dom("floating-compare-dock");
            if (dock) dock.classList.add("hide");
        });
    }

    const dockModes = document.querySelectorAll("#floating-dock-modes .floating-dock-btn");
    dockModes.forEach(btn => {
        btn.addEventListener("click", () => {
            const mode = btn.dataset.mode;
            if (mode) openAndJumpToChart(mode);
        });
    });

    window.addEventListener("scroll", checkFloatingDockVisibility, { passive: true });
}

// Auto-wire enhancements when DOM is available
if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initCompareEnhancements);
    } else {
        setTimeout(initCompareEnhancements, 100);
    }
}

// ─── Global Bindings ───
window.toggleEtfSelection = toggleEtfSelection;
window.updateComparisonChips = updateComparisonChips;
window.updateChartControls = updateChartControls;
window.drawDefaultChart = drawDefaultChart;
window.drawComparisonChart = drawComparisonChart;
window.drawEfficientFrontier = drawEfficientFrontier;
window.renderChart = renderChart;
window.showChartOverlay = showChartOverlay;
window.hideChartOverlay = hideChartOverlay;
window.setCompareVisualMode = setCompareVisualMode;
window.applyComparePreset = applyComparePreset;
window.updateFloatingCompareDock = updateFloatingCompareDock;
window.openAndJumpToChart = openAndJumpToChart;
window.hideJumpChart = hideJumpChart;
window.drawComparisonRadarChart = drawComparisonRadarChart;
window.drawComparisonScatterChart = drawComparisonScatterChart;
window.drawComparisonDrawdownChart = drawComparisonDrawdownChart;
window.drawComparisonCorrelationMatrix = drawComparisonCorrelationMatrix;
window.initCompareEnhancements = initCompareEnhancements;
window.renderRadarChart = renderRadarChart;
window.computePairwiseCorrelation = computePairwiseCorrelation;

