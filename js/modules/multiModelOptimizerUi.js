/**
 * js/modules/multiModelOptimizerUi.js
 * JSE ETF Analyzer — Interactive 11-Model Portfolio Optimisation & Frontier Comparison UI
 *
 * Renders the multi-model quantitative optimisation studio with:
 * - Configurable ETF universe, min/max per-ETF bounds, asset-class caps, max sector cap,
 *   long-only enforcement, horizon, risk-free rate, monthly/quarterly rebalancing, and transaction costs
 * - Interactive Chart.js Efficient Frontier plotting the constrained envelope + all 11 models + ETFs
 * - Sortable 11-Model Comparison Table (Expected Return, CAGR, Vol, Sharpe, Sortino, Max DD, CVaR, Div Score, TER)
 * - Selected Model Allocation Inspector with numerical validation & one-click transfer to Builder & Backtester
 */

import { state, saveCustomAllocations } from "../core/state.js";
import {
    OPTIMIZATION_MODELS,
    OPTIMIZATION_DISCLAIMER,
    runMultiModelOptimization
} from "./portfolioOptimizationEngine.js";

let frontierChartInstance = null;

const optUiState = {
    containerId: "multi-model-optimizer-container",
    tickers: ["STX40", "STXWDM", "SYG500", "STXGVI", "STXPRO", "GLD"],
    selectedModelId: "max_sharpe",
    sortBy: "sharpeRatio",
    sortDesc: true,
    horizon: "3Y",
    riskFreeRatePct: 7.5,
    rebalanceFreq: "quarterly",
    includeTransactionCosts: true,
    transactionCostBps: 25,
    minWeightPct: 0,
    maxWeightPct: 40,
    maxSectorPct: 60,
    assetClassCapsPct: {
        "SA Equity": 75,
        "Global Equity": 60,
        "Fixed Income": 60,
        "Real Estate": 25,
        "Commodities": 20
    },
    lastResult: null
};

function esc(s) {
    return String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getAllAvailableEtfs() {
    const list = (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
        ? window.etfs
        : (state && Array.isArray(state.etfs) ? state.etfs : []);
    return [...list]
        .filter(e => e && e.ticker && Array.isArray(e.history) && e.history.length >= 25)
        .sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)));
}

function renderFrontierChart(result) {
    const canvas = document.getElementById("mmopt-frontier-canvas");
    if (!canvas || typeof Chart === "undefined" || !result || !result.valid) return;

    if (frontierChartInstance) {
        try { frontierChartInstance.destroy(); } catch (_) {}
        frontierChartInstance = null;
    }
    if (typeof Chart.getChart === "function") {
        const existing = Chart.getChart(canvas);
        if (existing) try { existing.destroy(); } catch (_) {}
    }

    const frontierPts = (result.frontierCurve || []).map(p => ({ x: p.volPct, y: p.retPct }));
    const etfPts = (result.assetPoints || []).map(a => ({ x: a.volPct, y: a.retPct, label: a.ticker, name: a.name }));
    const modelDatasets = (result.models || []).map(m => {
        const isSel = m.modelId === optUiState.selectedModelId;
        return {
            label: m.shortName,
            data: [{ x: m.metrics.volatilityPct, y: m.metrics.historicalCagrPct, modelName: m.modelName, sharpe: m.metrics.sharpeRatio, ter: m.metrics.weightedTerPct }],
            backgroundColor: m.color,
            borderColor: isSel ? "#ffffff" : m.color,
            borderWidth: isSel ? 3 : 1.5,
            pointRadius: isSel ? 9 : 6,
            pointHoverRadius: 10,
            showLine: false
        };
    });

    frontierChartInstance = new Chart(canvas.getContext("2d"), {
        type: "scatter",
        data: {
            datasets: [
                {
                    label: "Constrained Efficient Frontier",
                    data: frontierPts,
                    borderColor: "#d4a84b",
                    backgroundColor: "rgba(212, 168, 75, 0.15)",
                    borderWidth: 2.5,
                    showLine: true,
                    tension: 0.3,
                    pointRadius: 2
                },
                {
                    label: "Individual ETFs",
                    data: etfPts,
                    backgroundColor: "rgba(148, 163, 184, 0.55)",
                    borderColor: "#cbd5e1",
                    pointStyle: "triangle",
                    pointRadius: 6,
                    showLine: false
                },
                ...modelDatasets
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: "bottom",
                    labels: { color: "#cbd5e1", boxWidth: 10, font: { size: 10 } }
                },
                tooltip: {
                    callbacks: {
                        label: (ctx) => {
                            const raw = ctx.raw || {};
                            if (raw.modelName) {
                                return `${raw.modelName}: Return ${raw.y}% | Vol ${raw.x}% | Sharpe ${raw.sharpe} | TER ${raw.ter}%`;
                            }
                            if (raw.label) {
                                return `${raw.label} (${raw.name || "ETF"}): Return ${raw.y}% | Vol ${raw.x}%`;
                            }
                            return `Frontier: Return ${raw.y}% | Vol ${raw.x}%`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    title: { display: true, text: "Annualised Volatility (%)", color: "#94a3b8", font: { size: 11, weight: "bold" } },
                    ticks: { color: "#94a3b8" },
                    grid: { color: "rgba(255,255,255,0.06)" }
                },
                y: {
                    title: { display: true, text: "Annualised Return / CAGR (%)", color: "#94a3b8", font: { size: 11, weight: "bold" } },
                    ticks: { color: "#94a3b8" },
                    grid: { color: "rgba(255,255,255,0.06)" }
                }
            }
        }
    });
}

function transferToBuilder(allocations) {
    if (!allocations || Object.keys(allocations).length === 0) return;
    state.customAllocations = { ...allocations };
    if (typeof window !== "undefined") window.customAllocations = { ...allocations };
    try { saveCustomAllocations(allocations); } catch (_) {}
    if (typeof window !== "undefined") {
        if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("portfolios");
        } else {
            window.location.href = "portfolios.html?tab=custom";
        }
    }
}

function transferToBacktester(allocations) {
    if (!allocations || Object.keys(allocations).length === 0) return;
    state.customAllocations = { ...allocations };
    try {
        saveCustomAllocations(allocations);
        sessionStorage.setItem("jse_etf_session_custom_allocations", JSON.stringify(allocations));
    } catch (_) {}
    const tickers = Object.keys(allocations).join(",");
    if (typeof window !== "undefined") {
        if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("backtester");
            if (typeof window.renderBacktesterView === "function") window.renderBacktesterView();
        } else {
            window.location.href = `backtester.html?strategy=custom&tickers=${encodeURIComponent(tickers)}`;
        }
    }
}

export function renderMultiModelOptimizer(containerId = "multi-model-optimizer-container", initialTickers = null) {
    const container = document.getElementById(containerId);
    if (!container) return;
    optUiState.containerId = containerId;

    if (Array.isArray(initialTickers) && initialTickers.length >= 2 && !optUiState._userEditedTickers) {
        optUiState.tickers = Array.from(new Set(initialTickers.map(t => String(t).toUpperCase())));
    }

    const availableEtfs = getAllAvailableEtfs();
    const constraints = {
        minWeight: optUiState.minWeightPct / 100,
        maxWeight: optUiState.maxWeightPct / 100,
        maxSectorExposure: optUiState.maxSectorPct / 100,
        assetClassCaps: Object.fromEntries(
            Object.entries(optUiState.assetClassCapsPct).map(([k, v]) => [k, Number(v) / 100])
        )
    };

    const result = runMultiModelOptimization(optUiState.tickers, {
        horizon: optUiState.horizon,
        riskFreeRate: optUiState.riskFreeRatePct / 100,
        rebalanceFreq: optUiState.rebalanceFreq,
        includeTransactionCosts: optUiState.includeTransactionCosts,
        transactionCostBps: optUiState.transactionCostBps,
        constraints
    });
    optUiState.lastResult = result;

    const sortedModels = result.valid
        ? [...result.models].sort((a, b) => {
            const va = a.metrics[optUiState.sortBy] ?? 0;
            const vb = b.metrics[optUiState.sortBy] ?? 0;
            return optUiState.sortDesc ? (vb - va) : (va - vb);
        })
        : [];

    const selectedModel = sortedModels.find(m => m.modelId === optUiState.selectedModelId) || sortedModels[0] || null;
    if (selectedModel) optUiState.selectedModelId = selectedModel.modelId;

    const bestSharpe = result.valid ? Math.max(...result.models.map(m => m.metrics.sharpeRatio)) : null;
    const lowestVol = result.valid ? Math.min(...result.models.map(m => m.metrics.volatilityPct)) : null;
    const highestDiv = result.valid ? Math.max(...result.models.map(m => m.metrics.diversificationScore)) : null;

    container.innerHTML = `
        <div class="glass-box mmopt-shell" id="advanced-portfolio-optimization-engine">
            <!-- Header -->
            <div class="mmopt-header">
                <div style="display:flex;align-items:center;gap:12px;">
                    <div class="mmopt-icon">
                        <i data-lucide="cpu" style="width:20px;height:20px;"></i>
                    </div>
                    <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <h3 style="margin:0;font-size:17px;font-weight:800;">11-Model Quantitative Portfolio Optimisation Engine</h3>
                            <span class="mmopt-badge">LONG-ONLY &bull; CONSTRAINED</span>
                            ${result.valid ? `<span class="mmopt-badge-ok">${result.meta.alignedTradingDays} Aligned Trading Days &bull; κ=${result.meta.covarianceConditionNumber}</span>` : ""}
                        </div>
                        <span style="font-size:11.5px;color:var(--text-muted);">
                            Compare Mean-Variance, Black-Litterman, Risk Parity, HRP, Min Variance, Max Sharpe, Max Diversification, ERC, CVaR (95%), Min Correlation &amp; Robust Optimisation on identical historical data.
                        </span>
                    </div>
                </div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button type="button" class="mmopt-preset-btn" data-univ-preset="core6">Core 6 Multi-Asset</button>
                    <button type="button" class="mmopt-preset-btn" data-univ-preset="growth">SA + Global Growth</button>
                    <button type="button" class="mmopt-preset-btn" data-univ-preset="defensive">Defensive Income</button>
                    <button type="button" class="mmopt-preset-btn" data-univ-preset="builder">Load Builder Basket</button>
                    <button type="button" class="mmopt-preset-btn accent" id="btn-mmopt-reg28">Apply Reg 28 Caps</button>
                </div>
            </div>

            <!-- Configuration Panel -->
            <div class="mmopt-controls-grid">
                <!-- Universe & Primary Methodology -->
                <div class="mmopt-control-card">
                    <div class="mmopt-sub-title">1. ETF Universe &amp; Methodology</div>
                    <div class="mmopt-chips">
                        ${optUiState.tickers.map(t => `
                            <span class="mmopt-ticker-chip">
                                <strong>${esc(t)}</strong>
                                <button type="button" class="mmopt-rm-ticker" data-ticker="${esc(t)}" title="Remove ${esc(t)}">&times;</button>
                            </span>
                        `).join("")}
                    </div>
                    <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;">
                        <select id="mmopt-add-ticker" class="mmopt-select" style="flex:1;">
                            <option value="">+ Add JSE ETF to Universe...</option>
                            ${availableEtfs.filter(e => !optUiState.tickers.includes(e.ticker)).slice(0, 140).map(e => `<option value="${esc(e.ticker)}">${esc(e.ticker)} — ${esc((e.name || "").slice(0, 28))} (${esc(e.assetClass || "ETF")})</option>`).join("")}
                        </select>
                    </div>
                    <div style="margin-top:8px;">
                        <label class="mmopt-label" for="mmopt-model-select">Highlighted Methodology (All 11 Computed)</label>
                        <select id="mmopt-model-select" class="mmopt-select" style="width:100%;">
                            ${OPTIMIZATION_MODELS.map(m => `<option value="${m.id}" ${optUiState.selectedModelId === m.id ? "selected" : ""}>${esc(m.name)}</option>`).join("")}
                        </select>
                    </div>
                </div>

                <!-- Bounds, Sector & Asset-Class Constraints -->
                <div class="mmopt-control-card">
                    <div class="mmopt-sub-title">2. Allocation &amp; Exposure Constraints</div>
                    <div class="mmopt-input-grid">
                        <div>
                            <label class="mmopt-label">Min ETF %</label>
                            <input id="mmopt-min-w" type="number" class="mmopt-input" min="0" max="25" step="1" value="${optUiState.minWeightPct}" />
                        </div>
                        <div>
                            <label class="mmopt-label">Max ETF %</label>
                            <input id="mmopt-max-w" type="number" class="mmopt-input" min="15" max="100" step="5" value="${optUiState.maxWeightPct}" />
                        </div>
                        <div>
                            <label class="mmopt-label">Max Sector %</label>
                            <input id="mmopt-max-sec" type="number" class="mmopt-input" min="25" max="100" step="5" value="${optUiState.maxSectorPct}" />
                        </div>
                        <div>
                            <label class="mmopt-label">Max SA Eq %</label>
                            <input data-ac-cap="SA Equity" type="number" class="mmopt-input mmopt-ac-cap" min="10" max="100" step="5" value="${optUiState.assetClassCapsPct["SA Equity"]}" />
                        </div>
                        <div>
                            <label class="mmopt-label">Max Global %</label>
                            <input data-ac-cap="Global Equity" type="number" class="mmopt-input mmopt-ac-cap" min="10" max="100" step="5" value="${optUiState.assetClassCapsPct["Global Equity"]}" />
                        </div>
                        <div>
                            <label class="mmopt-label">Max Bonds %</label>
                            <input data-ac-cap="Fixed Income" type="number" class="mmopt-input mmopt-ac-cap" min="10" max="100" step="5" value="${optUiState.assetClassCapsPct["Fixed Income"]}" />
                        </div>
                    </div>
                </div>

                <!-- Horizon, Risk-Free Rate, Rebalancing & Transaction Costs -->
                <div class="mmopt-control-card">
                    <div class="mmopt-sub-title">3. Horizon, R<sub>f</sub>, Rebalancing &amp; Costs</div>
                    <div class="mmopt-input-grid">
                        <div>
                            <label class="mmopt-label">Horizon</label>
                            <select id="mmopt-horizon" class="mmopt-select" style="width:100%;">
                                ${["1Y", "2Y", "3Y", "5Y", "MAX"].map(h => `<option value="${h}" ${optUiState.horizon === h ? "selected" : ""}>${h}</option>`).join("")}
                            </select>
                        </div>
                        <div>
                            <label class="mmopt-label">Risk-Free %</label>
                            <input id="mmopt-rf" type="number" class="mmopt-input" min="0" max="15" step="0.25" value="${optUiState.riskFreeRatePct}" />
                        </div>
                        <div>
                            <label class="mmopt-label">Rebalancing</label>
                            <select id="mmopt-rebal" class="mmopt-select" style="width:100%;">
                                <option value="none" ${optUiState.rebalanceFreq === "none" ? "selected" : ""}>None (Buy &amp; Hold)</option>
                                <option value="monthly" ${optUiState.rebalanceFreq === "monthly" ? "selected" : ""}>Monthly (21d)</option>
                                <option value="quarterly" ${optUiState.rebalanceFreq === "quarterly" ? "selected" : ""}>Quarterly (63d)</option>
                            </select>
                        </div>
                        <div style="grid-column: span 2;">
                            <label class="mmopt-label" style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                                <input id="mmopt-tx-toggle" type="checkbox" ${optUiState.includeTransactionCosts ? "checked" : ""} />
                                Include Transaction &amp; Rebalancing Costs
                            </label>
                            <div style="display:flex;align-items:center;gap:6px;margin-top:4px;">
                                <input id="mmopt-tx-bps" type="number" class="mmopt-input" min="0" max="200" step="5" value="${optUiState.transactionCostBps}" ${optUiState.includeTransactionCosts ? "" : "disabled"} style="width:80px;" />
                                <span style="font-size:10.5px;color:var(--text-muted);">bps per one-way trade</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            ${!result.valid ? `
                <div class="mmopt-error">${esc(result.error)}</div>
            ` : `
                <!-- Frontier Chart + Selected Model Inspector -->
                <div class="mmopt-visual-grid">
                    <div class="mmopt-card">
                        <div class="mmopt-sub-title">Constrained Efficient Frontier &amp; All 11 Optimisation Models</div>
                        <div style="position:relative;height:310px;width:100%;">
                            <canvas id="mmopt-frontier-canvas"></canvas>
                        </div>
                    </div>

                    ${selectedModel ? `
                        <div class="mmopt-card">
                            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                                <div>
                                    <span class="mmopt-model-dot" style="background:${selectedModel.color};"></span>
                                    <strong style="font-size:14px;">${esc(selectedModel.modelName)}</strong>
                                    <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${esc(selectedModel.description)}</div>
                                </div>
                                <span class="mmopt-conv-badge ${selectedModel.validation.converged && selectedModel.validation.constraintsSatisfied ? 'ok' : 'warn'}">
                                    ${selectedModel.validation.converged ? `✓ Converged (${selectedModel.validation.iterations} iters)` : "Check Bounds"}
                                </span>
                            </div>

                            <div class="mmopt-sel-kpis">
                                <div><span>Hist. CAGR</span><strong>${selectedModel.metrics.historicalCagrPct}%</strong></div>
                                <div><span>Volatility</span><strong>${selectedModel.metrics.volatilityPct}%</strong></div>
                                <div><span>Sharpe / Sortino</span><strong>${selectedModel.metrics.sharpeRatio} / ${selectedModel.metrics.sortinoRatio}</strong></div>
                                <div><span>Max DD / CVaR</span><strong style="color:#e55661;">${selectedModel.metrics.maxDrawdownPct}% / ${selectedModel.metrics.cvar95DailyPct}%</strong></div>
                                <div><span>Div Score</span><strong style="color:#2ec282;">${selectedModel.metrics.diversificationScore}/100</strong></div>
                                <div><span>Weighted TER</span><strong>${selectedModel.metrics.weightedTerPct}%</strong></div>
                            </div>

                            <div class="mmopt-sub-title" style="margin-top:10px;">Optimal Portfolio Allocations (Σ = ${selectedModel.validation.sumWeights * 100}%)</div>
                            <div class="mmopt-alloc-bars">
                                ${Object.entries(selectedModel.allocations).sort((a, b) => b[1] - a[1]).map(([t, w]) => `
                                    <div class="mmopt-alloc-row">
                                        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:2px;">
                                            <strong>${esc(t)}</strong>
                                            <span>${w.toFixed(1)}%</span>
                                        </div>
                                        <div class="mmopt-bar-track">
                                            <div class="mmopt-bar-fill" style="width:${Math.min(100, w)}%;background:${selectedModel.color};"></div>
                                        </div>
                                    </div>
                                `).join("")}
                            </div>

                            ${selectedModel.validation.warnings.length > 0 ? `
                                <div class="mmopt-val-warn">${selectedModel.validation.warnings.map(w => esc(w)).join(" • ")}</div>
                            ` : ""}

                            <div class="mmopt-transfer-row">
                                <button type="button" id="btn-mmopt-to-builder" class="mmopt-btn-primary">
                                    <i data-lucide="sliders" style="width:13px;height:13px;"></i> Transfer to Portfolio Builder
                                </button>
                                <button type="button" id="btn-mmopt-to-backtester" class="mmopt-btn-secondary">
                                    <i data-lucide="history" style="width:13px;height:13px;"></i> Transfer to Backtester
                                </button>
                            </div>
                        </div>
                    ` : ""}
                </div>

                <!-- 11-Model Side-by-Side Comparison Table -->
                <div class="mmopt-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                        <div class="mmopt-sub-title" style="margin:0;">11-Model Quantitative Comparison Matrix (Click any row to inspect &amp; transfer)</div>
                        <span style="font-size:10.5px;color:var(--text-muted);">
                            Horizon: ${esc(result.meta.horizon)} (${result.meta.alignedTradingDays}d) &bull; R<sub>f</sub>: ${result.meta.riskFreeRatePct}% &bull; Rebal: ${esc(result.meta.rebalanceFreq)} &bull; Tx Cost: ${result.meta.transactionCostBps} bps
                        </span>
                    </div>
                    <div style="overflow-x:auto;">
                        <table class="mmopt-table">
                            <thead>
                                <tr>
                                    <th>Model</th>
                                    <th class="num sortable" data-sort="expectedReturnPct">Exp. Ret</th>
                                    <th class="num sortable" data-sort="historicalCagrPct">Hist. CAGR</th>
                                    <th class="num sortable" data-sort="volatilityPct">Volatility</th>
                                    <th class="num sortable" data-sort="sharpeRatio">Sharpe</th>
                                    <th class="num sortable" data-sort="sortinoRatio">Sortino</th>
                                    <th class="num sortable" data-sort="maxDrawdownPct">Max DD</th>
                                    <th class="num sortable" data-sort="cvar95DailyPct">CVaR (95%)</th>
                                    <th class="num sortable" data-sort="diversificationScore">Div Score</th>
                                    <th class="num sortable" data-sort="weightedTerPct">TER</th>
                                    <th>Top Allocations</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${sortedModels.map(m => {
                                    const isSel = m.modelId === optUiState.selectedModelId;
                                    const allocSummary = Object.entries(m.allocations)
                                        .sort((a, b) => b[1] - a[1])
                                        .slice(0, 3)
                                        .map(([t, w]) => `${t} ${w.toFixed(0)}%`)
                                        .join(", ");
                                    return `
                                        <tr class="mmopt-model-row ${isSel ? 'selected' : ''}" data-select-model="${m.modelId}">
                                            <td>
                                                <span class="mmopt-model-dot" style="background:${m.color};"></span>
                                                <strong>${esc(m.modelName)}</strong>
                                            </td>
                                            <td class="num">${m.metrics.expectedReturnPct}%</td>
                                            <td class="num" style="font-weight:700;">${m.metrics.historicalCagrPct}%</td>
                                            <td class="num" style="color:${m.metrics.volatilityPct === lowestVol ? '#38bdf8' : 'inherit'};font-weight:${m.metrics.volatilityPct === lowestVol ? '800' : '500'};">${m.metrics.volatilityPct}%</td>
                                            <td class="num" style="color:${m.metrics.sharpeRatio === bestSharpe ? '#2ec282' : 'inherit'};font-weight:800;">${m.metrics.sharpeRatio}</td>
                                            <td class="num">${m.metrics.sortinoRatio}</td>
                                            <td class="num" style="color:#e55661;">${m.metrics.maxDrawdownPct}%</td>
                                            <td class="num" style="color:#fbbf24;">${m.metrics.cvar95DailyPct}%</td>
                                            <td class="num" style="color:${m.metrics.diversificationScore === highestDiv ? '#2ec282' : 'inherit'};">${m.metrics.diversificationScore}</td>
                                            <td class="num">${m.metrics.weightedTerPct}%</td>
                                            <td style="font-size:10.5px;color:var(--text-secondary);">${esc(allocSummary)}</td>
                                            <td>
                                                <button type="button" class="mmopt-row-btn" data-transfer-builder="${m.modelId}" title="Transfer ${esc(m.shortName)} to Builder">Builder</button>
                                                <button type="button" class="mmopt-row-btn" data-transfer-backtester="${m.modelId}" title="Transfer ${esc(m.shortName)} to Backtester">Backtest</button>
                                            </td>
                                        </tr>
                                    `;
                                }).join("")}
                            </tbody>
                        </table>
                    </div>
                </div>
            `}

            <div class="mmopt-disclaimer">
                <i data-lucide="alert-triangle" style="width:14px;height:14px;color:#fbbf24;flex-shrink:0;"></i>
                <span>${esc(OPTIMIZATION_DISCLAIMER)}</span>
            </div>
        </div>
    `;

    bindMultiModelEvents(container);
    if (result.valid) renderFrontierChart(result);
    if (typeof window !== "undefined" && window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

function bindMultiModelEvents(container) {
    const rerender = () => renderMultiModelOptimizer(optUiState.containerId);

    container.querySelectorAll(".mmopt-rm-ticker").forEach(btn => {
        btn.addEventListener("click", () => {
            if (optUiState.tickers.length <= 2) return;
            const t = btn.getAttribute("data-ticker");
            optUiState.tickers = optUiState.tickers.filter(x => x !== t);
            optUiState._userEditedTickers = true;
            rerender();
        });
    });

    const addSel = container.querySelector("#mmopt-add-ticker");
    if (addSel) {
        addSel.addEventListener("change", (e) => {
            const t = e.target.value;
            if (t && !optUiState.tickers.includes(t)) {
                optUiState.tickers = [...optUiState.tickers, t];
                optUiState._userEditedTickers = true;
                rerender();
            }
        });
    }

    container.querySelectorAll("[data-univ-preset]").forEach(btn => {
        btn.addEventListener("click", () => {
            const p = btn.getAttribute("data-univ-preset");
            optUiState._userEditedTickers = true;
            if (p === "core6") optUiState.tickers = ["STX40", "STXWDM", "SYG500", "STXGVI", "STXPRO", "GLD"];
            else if (p === "growth") optUiState.tickers = ["STX40", "STXWDM", "SYG500", "STXNDQ", "STXEMG", "GLD"];
            else if (p === "defensive") optUiState.tickers = ["STXGVI", "STXILB", "STXTRA", "STXDIV", "STX40", "GLD"];
            else if (p === "builder") {
                const keys = Object.keys(state.customAllocations || {}).filter(k => (state.customAllocations[k] || 0) > 0);
                if (keys.length >= 2) optUiState.tickers = keys;
            }
            rerender();
        });
    });

    const reg28Btn = container.querySelector("#btn-mmopt-reg28");
    if (reg28Btn) {
        reg28Btn.addEventListener("click", () => {
            optUiState.assetClassCapsPct = {
                "SA Equity": 75,
                "Global Equity": 45,
                "Fixed Income": 100,
                "Real Estate": 25,
                "Commodities": 10
            };
            optUiState.maxWeightPct = Math.min(optUiState.maxWeightPct, 35);
            rerender();
        });
    }

    const modelSel = container.querySelector("#mmopt-model-select");
    if (modelSel) modelSel.addEventListener("change", (e) => { optUiState.selectedModelId = e.target.value; rerender(); });

    const bindNum = (sel, prop, min, max) => {
        const el = container.querySelector(sel);
        if (el) el.addEventListener("change", (e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) { optUiState[prop] = Math.max(min, Math.min(max, v)); rerender(); }
        });
    };
    bindNum("#mmopt-min-w", "minWeightPct", 0, 25);
    bindNum("#mmopt-max-w", "maxWeightPct", 15, 100);
    bindNum("#mmopt-max-sec", "maxSectorPct", 25, 100);
    bindNum("#mmopt-rf", "riskFreeRatePct", 0, 15);
    bindNum("#mmopt-tx-bps", "transactionCostBps", 0, 200);

    container.querySelectorAll(".mmopt-ac-cap").forEach(inp => {
        inp.addEventListener("change", (e) => {
            const ac = inp.getAttribute("data-ac-cap");
            const v = Number(e.target.value);
            if (ac && Number.isFinite(v)) {
                optUiState.assetClassCapsPct[ac] = Math.max(10, Math.min(100, v));
                rerender();
            }
        });
    });

    const horSel = container.querySelector("#mmopt-horizon");
    if (horSel) horSel.addEventListener("change", (e) => { optUiState.horizon = e.target.value; rerender(); });

    const rebSel = container.querySelector("#mmopt-rebal");
    if (rebSel) rebSel.addEventListener("change", (e) => { optUiState.rebalanceFreq = e.target.value; rerender(); });

    const txChk = container.querySelector("#mmopt-tx-toggle");
    if (txChk) txChk.addEventListener("change", (e) => { optUiState.includeTransactionCosts = e.target.checked; rerender(); });

    container.querySelectorAll("th.sortable").forEach(th => {
        th.addEventListener("click", () => {
            const key = th.getAttribute("data-sort");
            if (optUiState.sortBy === key) optUiState.sortDesc = !optUiState.sortDesc;
            else { optUiState.sortBy = key; optUiState.sortDesc = key !== "volatilityPct" && key !== "weightedTerPct"; }
            rerender();
        });
    });

    container.querySelectorAll(".mmopt-model-row").forEach(tr => {
        tr.addEventListener("click", (e) => {
            if (e.target.closest("button")) return;
            optUiState.selectedModelId = tr.getAttribute("data-select-model");
            rerender();
        });
    });

    const findModelAlloc = (id) => optUiState.lastResult?.models?.find(m => m.modelId === id)?.allocations;

    const toBuilderBtn = container.querySelector("#btn-mmopt-to-builder");
    if (toBuilderBtn) toBuilderBtn.addEventListener("click", () => transferToBuilder(findModelAlloc(optUiState.selectedModelId)));

    const toBtBtn = container.querySelector("#btn-mmopt-to-backtester");
    if (toBtBtn) toBtBtn.addEventListener("click", () => transferToBacktester(findModelAlloc(optUiState.selectedModelId)));

    container.querySelectorAll("[data-transfer-builder]").forEach(btn => {
        btn.addEventListener("click", (e) => { e.stopPropagation(); transferToBuilder(findModelAlloc(btn.getAttribute("data-transfer-builder"))); });
    });

    container.querySelectorAll("[data-transfer-backtester]").forEach(btn => {
        btn.addEventListener("click", (e) => { e.stopPropagation(); transferToBacktester(findModelAlloc(btn.getAttribute("data-transfer-backtester"))); });
    });
}

if (typeof window !== "undefined") {
    window.renderMultiModelOptimizer = renderMultiModelOptimizer;
}
