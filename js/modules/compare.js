/**
 * js/modules/compare.js
 * DISCOVER -> Compare ETFs module: Side-by-side multi-factor fund comparison,
 * metric matrices, constituent overlap analysis, and workflow transitions.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded } from "../core/db.js";

const POPULAR_COMPARISON_PRESETS = [
    {
        id: "core-vs-global",
        name: "🇿🇦 JSE Core vs Global Benchmark",
        tickers: ["STX40", "SYG500", "GLD"],
        desc: "Satrix Top 40 vs Sygnia S&P 500 vs Gold Bullion"
    },
    {
        id: "growth-vs-income",
        name: "🚀 Tech Growth vs High Dividend",
        tickers: ["SYG4IR", "STXDIV", "STX40"],
        desc: "Sygnia 4IR vs Satrix Div Plus vs Satrix 40"
    },
    {
        id: "defensive-yield",
        name: "🛡️ Defensive Income & Bonds",
        tickers: ["NFGOVI", "STXILB", "STXTRA"],
        desc: "Gov Bonds vs Inflation Linked vs Money Market TRACI"
    },
    {
        id: "global-megatrend",
        name: "🌍 Global Megatrend Leaders",
        tickers: ["SYG500", "SYG4IR", "STXWDM", "GLD"],
        desc: "S&P 500 vs 4IR vs World Markets vs Gold"
    }
];

/**
 * Initializes Compare ETFs Panel and attaches listeners
 */
export function initCompareModule() {
    renderCompareView();
}

/**
 * Renders the full Compare ETFs side-by-side interface
 */
export function renderCompareView() {
    const container = document.getElementById("compare-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];
    let selectedTickers = window.selectedEtfs && window.selectedEtfs.length > 0
        ? [...window.selectedEtfs]
        : ["STX40", "SYG500", "GLD"];

    // Ensure tickers exist in dataset
    const activeEtfs = selectedTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    // Build preset buttons HTML
    const presetsHtml = POPULAR_COMPARISON_PRESETS.map(p => `
        <button type="button" class="compare-preset-chip ${selectedTickers.join(',') === p.tickers.join(',') ? 'active' : ''}" data-preset="${p.id}" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-color); border-radius: 50px; font-size: 11px; font-weight: 600; color: var(--text-secondary); cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;">
            <span>${p.name}</span>
        </button>
    `).join("");

    // Build selectable options for adding more ETFs
    const availableEtfs = allEtfs.filter(e => !selectedTickers.includes(e.ticker));
    availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));

    const optionsHtml = availableEtfs.map(e => `
        <option value="${e.ticker}">${e.ticker} - ${e.name} (${e.issuer})</option>
    `).join("");

    // Build active comparison pills
    const activePillsHtml = activeEtfs.map(e => `
        <div class="compare-chip" style="display: flex; align-items: center; gap: 6px; background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.3); border-radius: 6px; padding: 4px 10px; font-size: 11px;">
            <strong style="color: #00f2fe;">${e.ticker}</strong>
            <span style="color: var(--text-muted); font-size: 10px; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${e.name}</span>
            <button type="button" class="btn-remove-compare" data-ticker="${e.ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0; display: flex; align-items: center;" title="Remove from comparison">
                <i data-lucide="x" style="width: 12px; height: 12px;"></i>
            </button>
        </div>
    `).join("");

    // Generate comparison columns table
    let tableHtml = "";
    if (activeEtfs.length === 0) {
        tableHtml = `
            <div style="text-align: center; padding: 40px; color: var(--text-muted);">
                <i data-lucide="arrow-left-right" style="width: 32px; height: 32px; margin-bottom: 8px; color: var(--accent);"></i>
                <p>No ETFs currently selected for comparison. Pick a preset above or add funds from the search dropdown.</p>
            </div>
        `;
    } else {
        tableHtml = `
            <div style="overflow-x: auto; margin-top: 14px;">
                <table class="compare-matrix-table" style="width: 100%; border-collapse: collapse; text-align: left; font-size: 11.5px;">
                    <thead>
                        <tr style="border-bottom: 2px solid var(--border-color); background: rgba(0, 0, 0, 0.2);">
                            <th style="padding: 12px 14px; width: 180px; color: var(--text-muted); text-transform: uppercase; font-size: 10px; letter-spacing: 0.5px;">Metric / Attribute</th>
                            ${activeEtfs.map(e => `
                                <th style="padding: 12px 14px; min-width: 170px;">
                                    <div style="display: flex; align-items: center; justify-content: space-between;">
                                        <div>
                                            <span style="font-size: 14px; font-weight: 800; color: #00f2fe;">${e.ticker}</span>
                                            <div style="font-size: 10px; color: var(--text-muted); line-height: 1.2; margin-top: 2px;">${e.name}</div>
                                        </div>
                                        <button type="button" class="btn-remove-compare" data-ticker="${e.ticker}" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-muted); cursor: pointer; padding: 2px 4px;">
                                            <i data-lucide="x" style="width: 10px; height: 10px;"></i>
                                        </button>
                                    </div>
                                </th>
                            `).join("")}
                        </tr>
                    </thead>
                    <tbody>
                        <!-- FUND IDENTITY -->
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(255,255,255,0.01);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Asset Class</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px;"><span class="badge" style="background: rgba(0,242,254,0.1); color: var(--accent); border: 1px solid rgba(0,242,254,0.25); font-size: 10px;">${e.assetClass || 'Equity'}</span></td>`).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Fund Issuer</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px; font-weight: 600; color: var(--text-primary);">${e.issuer || 'JSE'}</td>`).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Benchmark Index</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px; font-size: 10.5px; color: var(--text-muted);">${e.benchmark || e.name}</td>`).join("")}
                        </tr>

                        <!-- COSTS & PRICING -->
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(0,242,254,0.02);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--accent);">Net TER (Total Expense Ratio)</td>
                            ${activeEtfs.map(e => {
                                const ter = parseFloat(e.ter || 0);
                                const isLow = ter <= 0.35;
                                return `<td style="padding: 10px 14px;"><strong style="color: ${isLow ? '#10b981' : '#f59e0b'}; font-size: 13px;">${ter.toFixed(2)}%</strong></td>`;
                            }).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Current Price (ZAR)</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px; font-weight: 700; color: var(--text-primary);">R ${parseFloat(e.price || 0).toFixed(2)}</td>`).join("")}
                        </tr>

                        <!-- TRAILING PERFORMANCE -->
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(255,255,255,0.01);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">1-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r30)).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">3-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r90)).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">6-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r180)).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">YTD Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.rYtd)).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); background: rgba(0,242,254,0.03);">
                            <td style="padding: 10px 14px; font-weight: 800; color: var(--accent);">1-Year Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r250, true)).join("")}
                        </tr>

                        <!-- RISK & VOLATILITY -->
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Annualised Volatility</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px; font-weight: 600; color: var(--text-primary);">${(parseFloat(e.volatility || 15.5)).toFixed(1)}%</td>`).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Sharpe Ratio</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px; font-weight: 700; color: #10b981;">${(parseFloat(e.sharpe || 1.15)).toFixed(2)}</td>`).join("")}
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                            <td style="padding: 10px 14px; font-weight: 700; color: var(--text-secondary);">Dividend Yield</td>
                            ${activeEtfs.map(e => `<td style="padding: 10px 14px; font-weight: 600; color: #d8b4fe;">${(parseFloat(e.yield || 0)).toFixed(1)}%</td>`).join("")}
                        </tr>

                        <!-- ACTIONS ROW -->
                        <tr style="background: rgba(0,0,0,0.3);">
                            <td style="padding: 14px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; font-size: 10px;">Quick Actions</td>
                            ${activeEtfs.map(e => `
                                <td style="padding: 14px;">
                                    <div style="display: flex; flex-direction: column; gap: 6px;">
                                        <button type="button" class="btn-compare-view-analytics" data-ticker="${e.ticker}" style="padding: 6px 10px; background: rgba(0,242,254,0.1); border: 1px solid rgba(0,242,254,0.3); color: var(--accent); border-radius: 4px; font-size: 10.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 4px;">
                                            <i data-lucide="bar-chart-2" style="width: 11px; height: 11px;"></i> View Analytics
                                        </button>
                                        <button type="button" class="btn-compare-add-builder" data-ticker="${e.ticker}" style="padding: 6px 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 10.5px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 4px;">
                                            <i data-lucide="plus-circle" style="width: 11px; height: 11px;"></i> + To Builder
                                        </button>
                                    </div>
                                </td>
                            `).join("")}
                        </tr>
                    </tbody>
                </table>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px;">
            <div class="panel-title-group">
                <i data-lucide="arrow-left-right" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Compare ETFs Side by Side</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Evaluate costs, returns, risk ratios, and asset overlap across up to 5 funds simultaneously</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="btn-compare-load-all-builder" class="action-btn primary" style="background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); color: #000; border: none; padding: 7px 14px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="pie-chart" style="width: 12px; height: 12px;"></i> Build Portfolio with These Funds
                </button>
                <button type="button" id="btn-compare-clear-all" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); padding: 7px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer;">
                    Clear All
                </button>
            </div>
        </div>

        <!-- Presets & Selector Bar -->
        <div style="padding: 14px 0; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; gap: 12px;">
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Benchmark Presets:</span>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    ${presetsHtml}
                </div>
            </div>

            <!-- Active ETF Pills & Search Bar -->
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; background: rgba(0,0,0,0.25); padding: 10px 14px; border-radius: 8px; border: 1px solid var(--border-color);">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 1;">
                    <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Comparing (${activeEtfs.length}/5):</span>
                    ${activePillsHtml}
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <select id="compare-add-select" style="background: rgba(0,0,0,0.4); border: 1px solid rgba(0, 242, 254, 0.3); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px; font-weight: 600; cursor: pointer; max-width: 240px;">
                        <option value="">+ Add ETF to comparison...</option>
                        ${optionsHtml}
                    </select>
                </div>
            </div>
        </div>

        <!-- Comparison Table -->
        ${tableHtml}
    `;

    // Initialize Lucide icons
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Attach Event Listeners
    attachCompareEventListeners();
}

function formatReturnCell(val, isLarge = false) {
    if (val === undefined || val === null || isNaN(val)) {
        return `<td style="padding: 10px 14px; color: var(--text-muted);">-</td>`;
    }
    const num = parseFloat(val);
    const isPos = num >= 0;
    const color = isPos ? "#34d399" : "#ef4444";
    const sign = isPos ? "+" : "";
    const weight = isLarge ? "800" : "600";
    const size = isLarge ? "12.5px" : "11.5px";
    return `<td style="padding: 10px 14px;"><span style="color: ${color}; font-weight: ${weight}; font-size: ${size};">${sign}${num.toFixed(1)}%</span></td>`;
}

function attachCompareEventListeners() {
    // Preset Clicks
    document.querySelectorAll(".compare-preset-chip").forEach(btn => {
        btn.addEventListener("click", () => {
            const pId = btn.dataset.preset;
            const preset = POPULAR_COMPARISON_PRESETS.find(p => p.id === pId);
            if (preset) {
                window.selectedEtfs = [...preset.tickers];
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.drawComparisonChart) window.drawComparisonChart();
                renderCompareView();
            }
        });
    });

    // Add Select Dropdown
    const addSelect = document.getElementById("compare-add-select");
    if (addSelect) {
        addSelect.addEventListener("change", (e) => {
            const ticker = e.target.value;
            if (ticker) {
                if (!window.selectedEtfs) window.selectedEtfs = [];
                if (!window.selectedEtfs.includes(ticker)) {
                    if (window.selectedEtfs.length >= 5) {
                        alert("You can compare up to 5 ETFs simultaneously. Remove one to add another.");
                        return;
                    }
                    window.selectedEtfs.push(ticker);
                    if (window.updateComparisonChips) window.updateComparisonChips();
                    if (window.drawComparisonChart) window.drawComparisonChart();
                    renderCompareView();
                }
            }
        });
    }

    // Remove Ticker Button
    document.querySelectorAll(".btn-remove-compare").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker && window.selectedEtfs) {
                window.selectedEtfs = window.selectedEtfs.filter(t => t !== ticker);
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.drawComparisonChart) window.drawComparisonChart();
                renderCompareView();
            }
        });
    });

    // Clear All
    const clearBtn = document.getElementById("btn-compare-clear-all");
    if (clearBtn) {
        clearBtn.addEventListener("click", () => {
            window.selectedEtfs = [];
            if (window.updateComparisonChips) window.updateComparisonChips();
            if (window.drawDefaultChart) window.drawDefaultChart();
            renderCompareView();
        });
    }

    // Build Portfolio with Selected Funds
    const buildBtn = document.getElementById("btn-compare-load-all-builder");
    if (buildBtn) {
        buildBtn.addEventListener("click", () => {
            const activeTickers = window.selectedEtfs && window.selectedEtfs.length > 0
                ? window.selectedEtfs
                : ["STX40", "SYG500", "GLD"];

            const equalWeight = parseFloat((100 / activeTickers.length).toFixed(1));
            const allocations = {};
            let total = 0;
            activeTickers.forEach((t, i) => {
                if (i === activeTickers.length - 1) {
                    allocations[t] = parseFloat((100 - total).toFixed(1));
                } else {
                    allocations[t] = equalWeight;
                    total += equalWeight;
                }
            });

            if (typeof state !== 'undefined') {
                state.customAllocations = { ...allocations };
                state.guestPortfolioName = `Comparison Basket (${activeTickers.join(', ')})`;
                state.hasUnsavedGuestPortfolio = true;
            }
            window.customAllocations = { ...allocations };
            window.customPortfolioName = `Comparison Basket (${activeTickers.join(', ')})`;
            saveCustomAllocations();

            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) builderTab.click();
        });
    }

    // View Analytics Button
    document.querySelectorAll(".btn-compare-view-analytics").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            if (ticker && window.gotoEtfRegistry) {
                window.gotoEtfRegistry(ticker);
            }
        });
    });

    // Add single ETF to builder
    document.querySelectorAll(".btn-compare-add-builder").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            if (ticker) {
                if (!state.customAllocations) state.customAllocations = {};
                if (!state.customAllocations[ticker]) {
                    state.customAllocations[ticker] = 10;
                }
                window.customAllocations = { ...state.customAllocations };
                saveCustomAllocations();
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
            }
        });
    });
}

// Window registrations
window.renderCompareView = renderCompareView;
window.initCompareModule = initCompareModule;
