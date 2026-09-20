/**
 * js/modules/screener.js
 * DISCOVER -> ETF Screener module: Multi-factor screening by costs, trailing returns,
 * risk metrics, distribution yields, and preset smart filters.
 */

import { state, saveCustomAllocations } from "../core/state.js";

const SCREENER_PRESETS = [
    {
        id: "low-cost",
        name: "💎 Low Cost Leaders",
        desc: "TER ≤ 0.25%",
        filter: (e) => (parseFloat(e.ter || 1.0)) <= 0.25
    },
    {
        id: "top-performers",
        name: "🚀 Top 1Y Outperformers",
        desc: "1-Yr Return ≥ 15%",
        filter: (e) => (parseFloat(e.r250 || -100)) >= 15.0
    },
    {
        id: "high-yield",
        name: "💰 Dividend Income",
        desc: "Yield ≥ 4.0%",
        filter: (e) => (parseFloat(e.yield || 0)) >= 4.0
    },
    {
        id: "global-diversifiers",
        name: "🌍 Global Offshore",
        desc: "Asset Class: Global Equity",
        filter: (e) => e.assetClass === "Global Equity"
    },
    {
        id: "low-volatility",
        name: "🛡️ Capital Preservation",
        desc: "Risk: Low or Fixed Income",
        filter: (e) => e.risk === "Low" || e.assetClass === "Fixed Income"
    },
    {
        id: "commodities",
        name: "⛏️ Commodities & Gold",
        desc: "Commodities & Resources",
        filter: (e) => e.assetClass === "Commodities" || (e.name && e.name.toLowerCase().includes("gold"))
    }
];

let activeScreenerPreset = null;
let screenerFilters = {
    search: "",
    assetClass: "all",
    issuer: "all",
    maxTer: 1.5,
    minReturn1y: -30,
    minYield: 0,
    risk: "all",
    sortBy: "ter-asc"
};

/**
 * Initializes the ETF Screener view
 */
export function initScreenerModule() {
    renderScreenerView();
}

let activeScreenerSubTab = "factors"; // "factors" | "intelligence"

export function setScreenerSubTab(tab) {
    if (tab === "factors" || tab === "intelligence") {
        activeScreenerSubTab = tab;
        renderScreenerView();
    }
}
if (typeof window !== "undefined") window.setScreenerSubTab = setScreenerSubTab;

/**
 * Renders the full ETF Screener workspace
 */
export function renderScreenerView() {
    const container = document.getElementById("screener-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];

    // Unique issuers & asset classes
    const uniqueIssuers = [...new Set(allEtfs.map(e => e.issuer).filter(Boolean))].sort();
    const uniqueClasses = [...new Set(allEtfs.map(e => e.assetClass).filter(Boolean))].sort();

    // Filter ETFs
    const filteredEtfs = allEtfs.filter(e => {
        // Preset filter
        if (activeScreenerPreset) {
            const p = SCREENER_PRESETS.find(pr => pr.id === activeScreenerPreset);
            if (p && !p.filter(e)) return false;
        }

        // Search query
        if (screenerFilters.search) {
            const q = screenerFilters.search.toLowerCase();
            const matches = e.ticker.toLowerCase().includes(q) ||
                (e.name && e.name.toLowerCase().includes(q)) ||
                (e.issuer && e.issuer.toLowerCase().includes(q));
            if (!matches) return false;
        }

        // Asset Class
        if (screenerFilters.assetClass !== "all" && e.assetClass !== screenerFilters.assetClass) {
            return false;
        }

        // Issuer
        if (screenerFilters.issuer !== "all" && e.issuer !== screenerFilters.issuer) {
            return false;
        }

        // Max TER
        const terVal = parseFloat(e.ter || 0);
        if (terVal > screenerFilters.maxTer) return false;

        // Min 1Y Return
        const ret1y = parseFloat(e.r250 || -100);
        if (ret1y < screenerFilters.minReturn1y) return false;

        // Min Yield
        const yieldVal = parseFloat(e.yield || 0);
        if (yieldVal < screenerFilters.minYield) return false;

        // Risk
        if (screenerFilters.risk !== "all" && e.risk !== screenerFilters.risk) {
            return false;
        }

        return true;
    });

    // Sort Results
    filteredEtfs.sort((a, b) => {
        const sort = screenerFilters.sortBy;
        if (sort === "ter-asc") return (parseFloat(a.ter || 0)) - (parseFloat(b.ter || 0));
        if (sort === "ter-desc") return (parseFloat(b.ter || 0)) - (parseFloat(a.ter || 0));
        if (sort === "r250-desc") return (parseFloat(b.r250 || -100)) - (parseFloat(a.r250 || -100));
        if (sort === "r250-asc") return (parseFloat(a.r250 || -100)) - (parseFloat(b.r250 || -100));
        if (sort === "yield-desc") return (parseFloat(b.yield || 0)) - (parseFloat(a.yield || 0));
        if (sort === "ticker-asc") return a.ticker.localeCompare(b.ticker);
        return 0;
    });

    // Preset Buttons HTML
    const presetsHtml = SCREENER_PRESETS.map(p => `
        <button type="button" class="screener-preset-btn ${activeScreenerPreset === p.id ? 'active' : ''}" data-preset="${p.id}" style="padding: 7px 12px; border-radius: 8px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease; background: ${activeScreenerPreset === p.id ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeScreenerPreset === p.id ? 'rgba(0, 242, 254, 0.4)' : 'var(--border-color)'}; color: ${activeScreenerPreset === p.id ? '#00f2fe' : 'var(--text-secondary)'};">
            <span>${p.name}</span>
            <span style="font-size: 9.5px; opacity: 0.7;">(${p.desc})</span>
        </button>
    `).join("");

    // Results rows HTML
    const rowsHtml = filteredEtfs.map(e => {
        const ter = parseFloat(e.ter || 0);
        const r1m = parseFloat(e.r30 || 0);
        const r1y = parseFloat(e.r250 || 0);
        const yld = parseFloat(e.yield || 0);

        const r1mColor = r1m >= 0 ? "#34d399" : "#ef4444";
        const r1mSign = r1m >= 0 ? "+" : "";
        const r1yColor = r1y >= 0 ? "#34d399" : "#ef4444";
        const r1ySign = r1y >= 0 ? "+" : "";

        const isCompared = window.selectedEtfs && window.selectedEtfs.includes(e.ticker);
        const isWatched = typeof window.isTickerInWatchlist === "function" && window.isTickerInWatchlist(e.ticker);
        const starFill = isWatched ? "#f59e0b" : "none";
        const starColor = isWatched ? "#f59e0b" : "var(--text-muted)";
        const starTitle = isWatched ? "Remove from Watchlist" : "Add to Watchlist";

        return `
            <tr data-ticker="${e.ticker}" class="${isWatched ? 'is-watchlist-item' : ''}" style="border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 11.5px; transition: background 0.15s ease;">
                <td style="padding: 10px 12px; font-weight: 800; color: #00f2fe;">
                    <div style="display: inline-flex; align-items: center; gap: 6px;">
                        <button type="button" class="btn-watchlist-toggle ${isWatched ? 'is-watching' : ''}" data-watchlist-ticker="${e.ticker}" title="${starTitle}" onclick="event.stopPropagation(); window.toggleWatchlist && window.toggleWatchlist('${e.ticker}');">
                            <i data-lucide="star" style="width: 13px; height: 13px; fill: ${starFill}; color: ${starColor};"></i>
                        </button>
                        <span>${e.ticker}</span>
                        ${isWatched ? '<span class="watchlist-tag" title="In your Watchlist"><i data-lucide="star" style="width:9px;height:9px;fill:#f59e0b;color:#f59e0b;"></i> Saved</span>' : ''}
                    </div>
                </td>
                <td style="padding: 10px 12px;">
                    <div style="font-weight: 600; color: var(--text-primary); line-height: 1.2;">${e.name}</div>
                    <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">${e.issuer}</div>
                </td>
                <td style="padding: 10px 12px;"><span class="badge" style="background: rgba(0,242,254,0.08); color: var(--accent); border: 1px solid rgba(0,242,254,0.2); font-size: 10px;">${e.assetClass || 'Equity'}</span></td>
                <td style="padding: 10px 12px; font-weight: 700; color: ${ter <= 0.35 ? '#10b981' : '#f59e0b'};">${ter.toFixed(2)}%</td>
                <td style="padding: 10px 12px; font-weight: 600; color: ${r1mColor};">${r1mSign}${r1m.toFixed(1)}%</td>
                <td style="padding: 10px 12px; font-weight: 800; color: ${r1yColor};">${r1ySign}${r1y.toFixed(1)}%</td>
                <td style="padding: 10px 12px; font-weight: 600; color: #d8b4fe;">${yld.toFixed(1)}%</td>
                <td style="padding: 10px 12px;"><span class="risk-badge risk-${(e.risk || 'medium').toLowerCase()}">${e.risk || 'Med'}</span></td>
                <td style="padding: 10px 12px; text-align: right;">
                    <div style="display: flex; align-items: center; justify-content: flex-end; gap: 6px;">
                        <button type="button" class="btn-screener-compare" data-ticker="${e.ticker}" style="padding: 4px 8px; background: ${isCompared ? 'rgba(0, 242, 254, 0.2)' : 'rgba(255,255,255,0.05)'}; border: 1px solid ${isCompared ? '#00f2fe' : 'var(--border-color)'}; color: ${isCompared ? '#00f2fe' : 'var(--text-secondary)'}; border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;" title="Toggle Comparison">
                            <i data-lucide="${isCompared ? 'check' : 'arrow-left-right'}" style="width: 10px; height: 10px;"></i> ${isCompared ? 'Compared' : 'Compare'}
                        </button>
                        <button type="button" class="btn-screener-view" data-ticker="${e.ticker}" style="padding: 4px 8px; background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: var(--accent); border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;" title="Deep Dive Analytics">
                            <i data-lucide="bar-chart-2" style="width: 10px; height: 10px;"></i>
                        </button>
                        <button type="button" class="btn-screener-add-builder" data-ticker="${e.ticker}" style="padding: 4px 8px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 10px; font-weight: 600; cursor: pointer;" title="Add to Custom Portfolio">
                            <i data-lucide="plus" style="width: 10px; height: 10px;"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join("");

    container.innerHTML = `
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px;">
            <div class="panel-title-group">
                <i data-lucide="sliders-horizontal" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">ETF Institutional Screener &amp; Intelligence</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Multi-factor ETF filtering, Universal Quality Scores (0–100), and currency sensitivity analytics</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <span class="badge" style="background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.3); font-size: 11px; font-weight: 700;">
                    ${filteredEtfs.length} / ${allEtfs.length} ETFs Match
                </span>
                <button type="button" id="btn-screener-reset" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer;">
                    Reset Filters
                </button>
            </div>
        </div>

        <!-- Screener Sub-Navigation Switcher -->
        <div class="screener-nav-tabs" style="display: flex; gap: 10px; margin: 14px 0 16px 0; border-bottom: 1px solid var(--border-color); padding-bottom: 12px; flex-wrap: wrap;">
            <button type="button" class="screener-nav-tab-btn ${activeScreenerSubTab === 'factors' ? 'active' : ''}" id="btn-subnav-factors" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; border-radius: 6px; border: 1px solid ${activeScreenerSubTab === 'factors' ? 'rgba(0,242,254,0.4)' : 'var(--border-color)'}; background: ${activeScreenerSubTab === 'factors' ? 'var(--accent)' : 'rgba(255,255,255,0.04)'}; color: ${activeScreenerSubTab === 'factors' ? '#000' : 'var(--text-secondary)'}; cursor: pointer; display: flex; align-items: center; gap: 8px; transition: all 0.2s ease;">
                <i data-lucide="sliders-horizontal" style="width: 14px; height: 14px;"></i> Multi-Factor Screener
            </button>
            <button type="button" class="screener-nav-tab-btn ${activeScreenerSubTab === 'intelligence' ? 'active' : ''}" id="btn-subnav-intelligence" style="padding: 8px 16px; font-size: 11.5px; font-weight: 700; border-radius: 6px; border: 1px solid ${activeScreenerSubTab === 'intelligence' ? 'rgba(0,242,254,0.4)' : 'var(--border-color)'}; background: ${activeScreenerSubTab === 'intelligence' ? 'var(--accent)' : 'rgba(255,255,255,0.04)'}; color: ${activeScreenerSubTab === 'intelligence' ? '#000' : 'var(--text-secondary)'}; cursor: pointer; display: flex; align-items: center; gap: 8px; transition: all 0.2s ease;">
                <i data-lucide="shield-check" style="width: 14px; height: 14px;"></i> ETF Intelligence &amp; Currency Scores
                <span class="badge" style="background: ${activeScreenerSubTab === 'intelligence' ? 'rgba(0,0,0,0.2)' : 'rgba(0,242,254,0.15)'}; color: ${activeScreenerSubTab === 'intelligence' ? '#000' : 'var(--accent)'}; font-size: 10px; padding: 2px 6px; border-radius: 4px; font-weight: 800;">0–100 Scores</span>
            </button>
        </div>

        <!-- SECTION 1: MULTI-FACTOR SCREENER SECTION -->
        <div id="screener-factors-section" style="display: ${activeScreenerSubTab === 'factors' ? 'block' : 'none'};">
            <!-- Smart Presets Row -->
            <div style="padding: 14px 0; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; flex-direction: column; gap: 10px;">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Smart Screener Presets:</span>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    ${presetsHtml}
                </div>
            </div>

            <!-- Multi-Factor Filter Controls Grid -->
            <div style="padding: 16px; background: rgba(0,0,0,0.2); border-radius: 10px; border: 1px solid var(--border-color); margin-top: 14px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px;">
                <!-- Search -->
                <div>
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Search Term</label>
                    <input type="text" id="screener-search-input" value="${screenerFilters.search}" placeholder="Ticker, name or issuer..." style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                </div>

            <!-- Asset Class -->
            <div>
                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Asset Class</label>
                <select id="screener-class-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                    <option value="all">All Asset Classes</option>
                    ${uniqueClasses.map(c => `<option value="${c}" ${screenerFilters.assetClass === c ? 'selected' : ''}>${c}</option>`).join("")}
                </select>
            </div>

            <!-- Issuer -->
            <div>
                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Fund Issuer</label>
                <select id="screener-issuer-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                    <option value="all">All Issuers</option>
                    ${uniqueIssuers.map(i => `<option value="${i}" ${screenerFilters.issuer === i ? 'selected' : ''}>${i}</option>`).join("")}
                </select>
            </div>

            <!-- Max TER Slider -->
            <div>
                <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                    <span>Max TER Fee</span>
                    <span style="color: #00f2fe;" id="screener-max-ter-val">${screenerFilters.maxTer.toFixed(2)}%</span>
                </div>
                <input type="range" id="screener-ter-slider" min="0.10" max="1.50" step="0.05" value="${screenerFilters.maxTer}" style="width: 100%; accent-color: var(--accent);">
            </div>

            <!-- Min 1Y Return Slider -->
            <div>
                <div style="display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                    <span>Min 1Y Return</span>
                    <span style="color: #34d399;" id="screener-min-ret-val">${screenerFilters.minReturn1y}%</span>
                </div>
                <input type="range" id="screener-return-slider" min="-20" max="40" step="5" value="${screenerFilters.minReturn1y}" style="width: 100%; accent-color: #34d399;">
            </div>

            <!-- Sort By -->
            <div>
                <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Sort Results By</label>
                <select id="screener-sort-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 6px; color: var(--text-primary); padding: 6px 10px; font-size: 11px;">
                    <option value="ter-asc" ${screenerFilters.sortBy === 'ter-asc' ? 'selected' : ''}>Lowest TER (Cost)</option>
                    <option value="r250-desc" ${screenerFilters.sortBy === 'r250-desc' ? 'selected' : ''}>Highest 1Y Return</option>
                    <option value="yield-desc" ${screenerFilters.sortBy === 'yield-desc' ? 'selected' : ''}>Highest Dividend Yield</option>
                    <option value="ticker-asc" ${screenerFilters.sortBy === 'ticker-asc' ? 'selected' : ''}>Ticker (A-Z)</option>
                </select>
            </div>
        </div>

        <!-- Screener Results Table -->
        <div style="overflow-x: auto; margin-top: 16px;">
            <table class="screener-results-table" style="width: 100%; border-collapse: collapse; text-align: left;">
                <thead>
                    <tr style="border-bottom: 2px solid var(--border-color); font-size: 10px; text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.5px; background: rgba(0,0,0,0.2);">
                        <th style="padding: 10px 12px;">Ticker</th>
                        <th style="padding: 10px 12px;">Fund Name &amp; Issuer</th>
                        <th style="padding: 10px 12px;">Asset Class</th>
                        <th style="padding: 10px 12px;">Net TER</th>
                        <th style="padding: 10px 12px;">1M Ret</th>
                        <th style="padding: 10px 12px;">1Y Ret</th>
                        <th style="padding: 10px 12px;">Div Yield</th>
                        <th style="padding: 10px 12px;">Risk</th>
                        <th style="padding: 10px 12px; text-align: right;">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml || `<tr><td colspan="9" style="text-align:center; padding:30px; color:var(--text-muted);">No ETFs match the selected screening criteria.</td></tr>`}
                </tbody>
            </table>
        </div>
        </div>
        <!-- /#screener-factors-section -->

        <!-- SECTION 2: ETF INTELLIGENCE & CURRENCY SCORE REPORT -->
        <div id="currency-score-report-container" style="display: ${activeScreenerSubTab === 'intelligence' ? 'block' : 'none'}; margin-top: 10px;"></div>
    `;

    if (activeScreenerSubTab === "intelligence" && window.renderCurrencyScoreReport) {
        window.renderCurrencyScoreReport();
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    if (window.updateWatchlistStarButtons) window.updateWatchlistStarButtons();

    attachScreenerEventListeners();
}

function attachScreenerEventListeners() {
    // Sub-Navigation Tab Switcher
    const btnFactors = document.getElementById("btn-subnav-factors");
    const btnIntel = document.getElementById("btn-subnav-intelligence");
    const factorsSec = document.getElementById("screener-factors-section");
    const intelSec = document.getElementById("currency-score-report-container");

    if (btnFactors && btnIntel) {
        btnFactors.onclick = () => {
            activeScreenerSubTab = "factors";
            btnFactors.classList.add("active");
            btnFactors.style.background = "var(--accent)";
            btnFactors.style.color = "#000";
            btnFactors.style.borderColor = "rgba(0,242,254,0.4)";
            btnIntel.classList.remove("active");
            btnIntel.style.background = "rgba(255,255,255,0.04)";
            btnIntel.style.color = "var(--text-secondary)";
            btnIntel.style.borderColor = "var(--border-color)";
            if (factorsSec) factorsSec.style.display = "block";
            if (intelSec) intelSec.style.display = "none";
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        };

        btnIntel.onclick = () => {
            activeScreenerSubTab = "intelligence";
            btnIntel.classList.add("active");
            btnIntel.style.background = "var(--accent)";
            btnIntel.style.color = "#000";
            btnIntel.style.borderColor = "rgba(0,242,254,0.4)";
            btnFactors.classList.remove("active");
            btnFactors.style.background = "rgba(255,255,255,0.04)";
            btnFactors.style.color = "var(--text-secondary)";
            btnFactors.style.borderColor = "var(--border-color)";
            if (factorsSec) factorsSec.style.display = "none";
            if (intelSec) intelSec.style.display = "block";
            if (window.renderCurrencyScoreReport) window.renderCurrencyScoreReport();
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        };
    }

    // Preset buttons
    document.querySelectorAll(".screener-preset-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const pId = btn.dataset.preset;
            activeScreenerPreset = (activeScreenerPreset === pId) ? null : pId;
            renderScreenerView();
        });
    });

    // Reset button
    const resetBtn = document.getElementById("btn-screener-reset");
    if (resetBtn) {
        resetBtn.addEventListener("click", () => {
            activeScreenerPreset = null;
            screenerFilters = {
                search: "",
                assetClass: "all",
                issuer: "all",
                maxTer: 1.5,
                minReturn1y: -30,
                minYield: 0,
                risk: "all",
                sortBy: "ter-asc"
            };
            renderScreenerView();
        });
    }

    // Search input
    const searchInput = document.getElementById("screener-search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            screenerFilters.search = e.target.value;
            renderScreenerView();
        });
    }

    // Class select
    const classSelect = document.getElementById("screener-class-select");
    if (classSelect) {
        classSelect.addEventListener("change", (e) => {
            screenerFilters.assetClass = e.target.value;
            renderScreenerView();
        });
    }

    // Issuer select
    const issuerSelect = document.getElementById("screener-issuer-select");
    if (issuerSelect) {
        issuerSelect.addEventListener("change", (e) => {
            screenerFilters.issuer = e.target.value;
            renderScreenerView();
        });
    }

    // TER slider
    const terSlider = document.getElementById("screener-ter-slider");
    if (terSlider) {
        terSlider.addEventListener("input", (e) => {
            screenerFilters.maxTer = parseFloat(e.target.value);
            const valEl = document.getElementById("screener-max-ter-val");
            if (valEl) valEl.textContent = `${screenerFilters.maxTer.toFixed(2)}%`;
            renderScreenerView();
        });
    }

    // Return slider
    const retSlider = document.getElementById("screener-return-slider");
    if (retSlider) {
        retSlider.addEventListener("input", (e) => {
            screenerFilters.minReturn1y = parseFloat(e.target.value);
            const valEl = document.getElementById("screener-min-ret-val");
            if (valEl) valEl.textContent = `${screenerFilters.minReturn1y}%`;
            renderScreenerView();
        });
    }

    // Sort select
    const sortSelect = document.getElementById("screener-sort-select");
    if (sortSelect) {
        sortSelect.addEventListener("change", (e) => {
            screenerFilters.sortBy = e.target.value;
            renderScreenerView();
        });
    }

    // Row Actions: Compare
    document.querySelectorAll(".btn-screener-compare").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker) {
                if (!window.selectedEtfs || window.selectedEtfs.length === 0) {
                    window.selectedEtfs = window.getCompareList ? window.getCompareList() : ["STX40", "SYG500", "GLD"];
                }
                if (window.selectedEtfs.includes(ticker)) {
                    window.selectedEtfs = window.selectedEtfs.filter(t => t !== ticker);
                } else {
                    if (window.selectedEtfs.length >= 5) {
                        alert("You can compare up to 5 ETFs simultaneously. Remove one to add another.");
                        return;
                    }
                    window.selectedEtfs.push(ticker);
                }
                if (window.saveCompareList) window.saveCompareList(window.selectedEtfs);
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.drawComparisonChart) window.drawComparisonChart();
                renderScreenerView();
            }
        });
    });

    // Row Actions: View
    document.querySelectorAll(".btn-screener-view").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker && window.gotoEtfRegistry) {
                window.gotoEtfRegistry(ticker);
            }
        });
    });

    // Row Actions: Add to Builder
    document.querySelectorAll(".btn-screener-add-builder").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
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
window.renderScreenerView = renderScreenerView;
window.initScreenerModule = initScreenerModule;
