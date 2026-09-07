/**
 * js/modules/chart.js
 * Chart rendering engine: comparison lines, portfolio backtests, Markowitz frontier.
 * Wraps Chart.js and manages the single canvas instance on #performanceChart.
 */

import { state, isTickerInWatchlist } from '../core/state.js';
import { generateTradingDates } from '../core/utils.js';

// ─── Colour Palette ─────────────────────────────────────────────────────────
export const chartColors = [
    "#00f2fe", // Neon Teal
    "#a855f7", // Purple
    "#10b981", // Emerald
    "#f59e0b", // Gold
    "#ef4444", // Rose
    "#3b82f6", // Sapphire Blue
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
        if (state.selectedEtfs.length >= 5) {
            alert("For visual clarity, you can compare up to 5 ETFs simultaneously.");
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
    const length = state.timeframeDays;
    const dateLabels = generateTradingDates(length);

    if (chartMainTitle) {
        chartMainTitle.textContent = state.selectedEtfs.length > 0
            ? "ETF Cumulative Returns comparison"
            : "JSE Index Benchmark (Satrix 40)";
    }

    const returnLabels = [];
    const datasets = tickersToPlot.map((ticker, index) => {
        const etf = state.etfs.find(e => e.ticker === ticker);
        if (!etf) return null;

        const rawPrices = etf.history ? etf.history.slice(-length) : [];
        const basePrice = rawPrices.length > 0 ? rawPrices[0] : 1.0;

        const isUsd = state.currencyMode === "USD";
        const fxChange1y = (state.fxChange1y && !isNaN(state.fxChange1y)) ? state.fxChange1y : 0.0641;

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
                const stepFx = (idx / Math.max(1, rawPrices.length - 1)) * fxChange1y;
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
    const currTag = state.currencyMode === "USD" ? `USD ($) [FX Spot: R${((state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.4972).toFixed(2)}]` : "ZAR (R)";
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
            backgroundColor: "rgba(0, 242, 254, 0.45)", 
            borderColor: "rgba(0, 242, 254, 0.65)", 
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
            backgroundColor: "#a855f7", 
            borderColor: "#00f2fe", 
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
            backgroundColor: "#10b981", 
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

    const ctx = dom("performanceChart").getContext("2d");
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
                        const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.4972;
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
                            const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.4972;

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
                            const fxRateNow = (state.usdZarRate && !isNaN(state.usdZarRate)) ? state.usdZarRate : 16.4972;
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
