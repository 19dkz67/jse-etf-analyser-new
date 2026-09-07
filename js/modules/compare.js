/**
 * js/modules/compare.js
 * DISCOVER -> Compare ETFs module: Side-by-side multi-factor fund comparison,
 * metric matrices, constituent overlap analysis, and workflow transitions.
 */

import { state, saveCustomAllocations, isTickerInWatchlist } from "../core/state.js";
import { ensureEtfHistoryLoaded, calculateEtfMetrics } from "../core/db.js";
import { calculateEtfQualityScore, renderQualityScoreBadge } from "./etfQualityScore.js";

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
function getEtfDisplayPrice(etf) {
    if (!etf) return 0.0;
    if (etf.price !== undefined && etf.price !== null && !isNaN(etf.price) && etf.price > 0) {
        return parseFloat(etf.price);
    }
    if (etf.latestPrice !== undefined && etf.latestPrice !== null && !isNaN(etf.latestPrice) && etf.latestPrice > 0) {
        return parseFloat(etf.latestPrice);
    }
    if (etf.nav !== undefined && etf.nav !== null && !isNaN(etf.nav) && etf.nav > 0) {
        return parseFloat(etf.nav);
    }
    if (etf.close !== undefined && etf.close !== null && !isNaN(etf.close) && etf.close > 0) {
        return parseFloat(etf.close);
    }
    if (Array.isArray(etf.history) && etf.history.length > 0) {
        const p = etf.history[etf.history.length - 1];
        if (p !== undefined && p !== null && !isNaN(p) && p > 0) return parseFloat(p);
    }
    if (Array.isArray(etf.prices) && etf.prices.length > 0) {
        const p = etf.prices[etf.prices.length - 1];
        if (p !== undefined && p !== null && !isNaN(p) && p > 0) return parseFloat(p);
    }
    if (etf.startPrice !== undefined && etf.startPrice !== null && !isNaN(etf.startPrice) && etf.startPrice > 0) {
        return parseFloat(etf.startPrice);
    }
    return 0.0;
}

function generateCompareSynthesis(activeEtfs) {
    if (!activeEtfs || activeEtfs.length < 2) return "";

    const sortedByTer = [...activeEtfs].sort((a, b) => parseFloat(a.ter || 0.005) - parseFloat(b.ter || 0.005));
    const lowestCost = sortedByTer[0];
    const highestCost = sortedByTer[sortedByTer.length - 1];
    const terDiffBps = Math.round((parseFloat(highestCost.ter || 0.005) - parseFloat(lowestCost.ter || 0.005)) * 10000);
    
    // 10-year fee difference on R500,000 portfolio at 8% baseline return
    const r0 = 500000;
    const years = 10;
    const gRet = 0.08;
    const valLow = r0 * Math.pow(1 + gRet - parseFloat(lowestCost.ter || 0.005), years);
    const valHigh = r0 * Math.pow(1 + gRet - parseFloat(highestCost.ter || 0.005), years);
    const feeSavings10Yr = Math.max(0, Math.round(valLow - valHigh));

    const sortedBySharpe = [...activeEtfs].sort((a, b) => parseFloat(b.sharpe || 0) - parseFloat(a.sharpe || 0));
    const bestSharpe = sortedBySharpe[0];

    const sortedByVol = [...activeEtfs].sort((a, b) => parseFloat(a.volatility || 99) - parseFloat(b.volatility || 99));
    const lowestVol = sortedByVol[0];

    return `
        <div class="what-actually-matters-box" style="margin-bottom: 20px;">
            <div class="synthesis-header">
                <div class="synthesis-badge">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
                    <span>ANALYTICAL SYNTHESIS</span>
                </div>
                <h4 style="margin: 0; font-size: 14px; font-weight: 800; color: var(--text-primary);">What Actually Matters Between These Funds?</h4>
            </div>
            <div class="synthesis-grid">
                <div class="synthesis-point">
                    <div class="point-num">1</div>
                    <div class="point-content">
                        <strong>Compound Cost Reality (10-Year Drag)</strong>
                        <p>Choosing <strong>${lowestCost.ticker}</strong> over <strong>${highestCost.ticker}</strong> saves <strong>${terDiffBps} bps</strong> annually. On an initial R500,000 investment over 10 years, this compounds to an estimated <strong>R${feeSavings10Yr.toLocaleString()}</strong> in preserved wealth.</p>
                    </div>
                </div>
                <div class="synthesis-point">
                    <div class="point-num">2</div>
                    <div class="point-content">
                        <strong>Risk-Adjusted Efficiency</strong>
                        <p><strong>${bestSharpe.ticker}</strong> delivers the superior Sharpe ratio (${parseFloat(bestSharpe.sharpe || 0).toFixed(2)}), providing higher historical excess return per unit of volatility compared to other selected funds.</p>
                    </div>
                </div>
                <div class="synthesis-point">
                    <div class="point-num">3</div>
                    <div class="point-content">
                        <strong>Downside Resilience &amp; Capital Preservation</strong>
                        <p>For defensive allocations, <strong>${lowestVol.ticker}</strong> exhibits the lowest annualised volatility (${parseFloat(lowestVol.volatility || 0).toFixed(1)}%), serving as a stabilizing anchor during equity pullbacks.</p>
                    </div>
                </div>
            </div>
        </div>
    `;
}

export function renderCompareView() {
    const container = document.getElementById("compare-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];
    if (!window.selectedEtfs || window.selectedEtfs.length === 0) {
        window.selectedEtfs = ["STX40", "SYG500", "GLD"];
    }
    let selectedTickers = [...window.selectedEtfs];

    // Ensure tickers exist in dataset
    const activeEtfs = selectedTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    // Compute live metrics for each active ETF
    activeEtfs.forEach(e => calculateEtfMetrics(e));

    // Build preset buttons HTML with Watchlist button
    const activeWlItems = (state.userWatchlists?.[0]?.items || []).map(it => typeof it === 'string' ? it : it.ticker).filter(Boolean);
    const watchlistCount = activeWlItems.length;
    const isWlActive = activeWlItems.length > 0 && selectedTickers.length > 0 &&
        selectedTickers.every(t => activeWlItems.includes(t)) &&
        activeWlItems.slice(0, 5).join(',') === selectedTickers.join(',');

    const watchlistPresetBtn = `
        <button type="button" class="compare-preset-chip compare-watchlist-preset ${isWlActive ? 'active' : ''}" id="btn-compare-load-watchlist" style="padding: 6px 14px; border-radius: 50px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all 0.2s ease;" title="Compare funds from your Watchlist">
            <i data-lucide="star" style="width: 12px; height: 12px; fill: #f59e0b; color: #f59e0b;"></i>
            <span>Compare My Watchlist (${watchlistCount})</span>
        </button>
    `;

    const presetsHtml = watchlistPresetBtn + POPULAR_COMPARISON_PRESETS.map(p => `
        <button type="button" class="compare-preset-chip ${selectedTickers.join(',') === p.tickers.join(',') ? 'active' : ''}" data-preset="${p.id}" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.04); border: 1px solid var(--border-color); border-radius: 50px; font-size: 11px; font-weight: 600; color: var(--text-secondary); cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;">
            <span>${p.name}</span>
        </button>
    `).join("");

    // Build selectable options for adding more ETFs, grouping watchlisted funds first
    const availableEtfs = allEtfs.filter(e => !selectedTickers.includes(e.ticker));
    availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));

    // Preload price history in background if needed
    const missingHistory = activeEtfs.filter(e => (!e.history || e.history.length === 0 || e.needsDbHistoryFetch));
    if (missingHistory.length > 0) {
        Promise.all(missingHistory.map(e => ensureEtfHistoryLoaded(e.ticker))).then(() => {
            // Re-render full compare view once history is loaded
            if (document.getElementById("compare-panel")) {
                renderCompareView();
            }
        });
    }

    const watchedAvailable = availableEtfs.filter(e => isTickerInWatchlist(e.ticker));
    const otherAvailable = availableEtfs.filter(e => !isTickerInWatchlist(e.ticker));
    let optionsHtml = "";
    if (watchedAvailable.length > 0) {
        optionsHtml += `
            <optgroup label="⭐ Watchlisted ETFs (${watchedAvailable.length})">
                ${watchedAvailable.map(e => `<option value="${e.ticker}">★ ${e.ticker} - ${e.name} (${e.issuer})</option>`).join("")}
            </optgroup>
        `;
    }
    optionsHtml += `
        <optgroup label="All Available JSE ETFs (${otherAvailable.length})">
            ${otherAvailable.map(e => `<option value="${e.ticker}">${e.ticker} - ${e.name} (${e.issuer})</option>`).join("")}
        </optgroup>
    `;

    // Build active comparison pills with colour coding
    const activePillsHtml = activeEtfs.map(e => {
        const isWatched = isTickerInWatchlist(e.ticker);
        return `
            <div class="compare-active-pill ${isWatched ? 'is-watching-pill' : ''}">
                <div style="display: inline-flex; align-items: center; gap: 4px;">
                    ${isWatched ? '<i data-lucide="star" style="width: 11px; height: 11px; fill: #f59e0b; color: #f59e0b;"></i>' : ''}
                    <strong>${e.ticker}</strong>
                </div>
                <span style="color: var(--text-muted); font-size: 10px; max-width: 130px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${e.name}</span>
                <button type="button" class="btn-remove-compare" data-ticker="${e.ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0; display: flex; align-items: center; margin-left: 2px;" title="Remove from comparison">
                    <i data-lucide="x" style="width: 12px; height: 12px;"></i>
                </button>
            </div>
        `;
    }).join("");

    // Generate comparison columns table
    let tableHtml = "";
    if (activeEtfs.length === 0) {
        tableHtml = `
            <div style="text-align: center; padding: 50px 20px; color: var(--text-muted); background: rgba(0,0,0,0.15); border-radius: 12px; border: 1px dashed var(--border-color);">
                <i data-lucide="arrow-left-right" style="width: 36px; height: 36px; margin-bottom: 10px; color: var(--accent); opacity: 0.8;"></i>
                <h4 style="margin: 0 0 6px 0; color: var(--text-primary); font-size: 14px;">No ETFs Selected for Comparison</h4>
                <p style="margin: 0; font-size: 12px; max-width: 400px; margin: 0 auto;">Pick a benchmark preset above, click "Compare My Watchlist", or add funds from the search dropdown to evaluate metrics side by side.</p>
            </div>
        `;
    } else {
        let awardsSummaryHtml = "";
        let synthesisHtml = "";
        if (activeEtfs.length > 1) {
            const lowestCostEtf = [...activeEtfs].sort((a, b) => parseFloat(a.ter || 99) - parseFloat(b.ter || 99))[0];
            const highestReturnEtf = [...activeEtfs].sort((a, b) => parseFloat(b.r250 || -99) - parseFloat(a.r250 || -99))[0];
            const highestSharpeEtf = [...activeEtfs].sort((a, b) => parseFloat(b.sharpe || -99) - parseFloat(a.sharpe || -99))[0];
            const highestYieldEtf = [...activeEtfs].sort((a, b) => parseFloat(b.yield || 0) - parseFloat(a.yield || 0))[0];

            awardsSummaryHtml = `
                <div class="compare-awards-summary glass-box" style="padding: 14px 18px; border-radius: var(--radius-md); margin-bottom: 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; border: 1px solid rgba(0, 242, 254, 0.25); background: rgba(0, 242, 254, 0.02);">
                    <div style="padding: 10px 14px; background: rgba(16,185,129,0.08); border-radius: 8px; border: 1px solid rgba(16,185,129,0.25);">
                        <span class="battlecard-badge badge-lowest-cost" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="award" style="width: 12px; height: 12px;"></i> Lowest Cost
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${lowestCostEtf.ticker} <span style="font-size: 11px; color: #10b981;">(${parseFloat(lowestCostEtf.ter || 0).toFixed(2)}% TER)</span>
                        </div>
                    </div>
                    <div style="padding: 10px 14px; background: rgba(0,242,254,0.08); border-radius: 8px; border: 1px solid rgba(0,242,254,0.25);">
                        <span class="battlecard-badge badge-highest-return" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="trending-up" style="width: 12px; height: 12px;"></i> 1Y Return Leader
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${highestReturnEtf.ticker} <span style="font-size: 11px; color: #00f2fe;">(+${parseFloat(highestReturnEtf.r250 || 0).toFixed(1)}%)</span>
                        </div>
                    </div>
                    <div style="padding: 10px 14px; background: rgba(245,158,11,0.08); border-radius: 8px; border: 1px solid rgba(245,158,11,0.25);">
                        <span class="battlecard-badge badge-best-sharpe" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="zap" style="width: 12px; height: 12px;"></i> Best Sharpe
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${highestSharpeEtf.ticker} <span style="font-size: 11px; color: #f59e0b;">(${parseFloat(highestSharpeEtf.sharpe || 0).toFixed(2)})</span>
                        </div>
                    </div>
                    <div style="padding: 10px 14px; background: rgba(168,85,247,0.08); border-radius: 8px; border: 1px solid rgba(168,85,247,0.25);">
                        <span class="battlecard-badge badge-highest-yield" style="margin-bottom: 4px; display: inline-flex; align-items: center; gap: 4px;">
                            <i data-lucide="coins" style="width: 12px; height: 12px;"></i> Highest Yield
                        </span>
                        <div style="font-size: 16px; font-weight: 800; color: var(--text-primary); margin-top: 3px; font-family:'Outfit';">
                            ${highestYieldEtf.ticker} <span style="font-size: 11px; color: #c084fc;">(${parseFloat(highestYieldEtf.yield || 0).toFixed(1)}%)</span>
                        </div>
                    </div>
                </div>
            `;

            synthesisHtml = generateCompareSynthesis(activeEtfs);
        }

        tableHtml = `
            ${awardsSummaryHtml}
            ${synthesisHtml}
            <div class="compare-matrix-container">
                <table class="compare-matrix-table">
                    <thead>
                        <tr>
                            <th>Metric / Attribute</th>
                            ${activeEtfs.map(e => {
                                const isWatched = isTickerInWatchlist(e.ticker);
                                const starFill = isWatched ? '#f59e0b' : 'none';
                                const starColor = isWatched ? '#f59e0b' : 'var(--text-muted)';
                                const starTitle = isWatched ? 'Remove from Watchlist' : 'Add to Watchlist';
                                return `
                                    <th class="${isWatched ? 'compare-th-watching' : ''}">
                                        <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
                                            <div style="display: flex; align-items: flex-start; gap: 6px;">
                                                <button type="button" class="btn-watchlist-toggle ${isWatched ? 'is-watching' : ''}" data-watchlist-ticker="${e.ticker}" title="${starTitle}" onclick="event.stopPropagation(); window.toggleWatchlist && window.toggleWatchlist('${e.ticker}').then(() => window.renderCompareView && window.renderCompareView());">
                                                    <i data-lucide="star" style="width: 14px; height: 14px; fill: ${starFill}; color: ${starColor};"></i>
                                                </button>
                                                <div>
                                                    <div style="display: flex; align-items: center; gap: 5px;">
                                                        <span style="font-size: 14px; font-weight: 800; color: ${isWatched ? '#f59e0b' : 'var(--accent)'};">${e.ticker}</span>
                                                        ${isWatched ? '<span class="compare-watchlist-badge">★ WATCHLIST</span>' : ''}
                                                    </div>
                                                    <div style="font-size: 10.5px; font-weight: 500; color: var(--text-secondary); line-height: 1.25; margin-top: 3px;">${e.name}</div>
                                                </div>
                                            </div>
                                            <button type="button" class="btn-remove-compare" data-ticker="${e.ticker}" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-muted); cursor: pointer; padding: 3px 5px; display: flex; align-items: center;" title="Remove ${e.ticker}">
                                                <i data-lucide="x" style="width: 11px; height: 11px;"></i>
                                            </button>
                                        </div>
                                    </th>
                                `;
                            }).join("")}
                        </tr>
                    </thead>
                    <tbody>
                        <!-- SECTION: QUALITY SCORE -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Workstation Rating &amp; Quality</td>
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">ETF Quality Score (0–100)</td>
                            ${activeEtfs.map(e => {
                                const qScore = calculateEtfQualityScore(e);
                                return `<td>${renderQualityScoreBadge(qScore, e.ticker)}</td>`;
                            }).join("")}
                        </tr>
                        <!-- SECTION 1: FUND IDENTITY -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Fund Overview &amp; Issuer</td>
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Asset Class</td>
                            ${activeEtfs.map(e => `<td><span class="badge" style="background: rgba(0,242,254,0.1); color: var(--accent); border: 1px solid rgba(0,242,254,0.25); font-size: 10px; font-weight: 700;">${e.assetClass || 'Equity'}</span></td>`).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Fund Issuer</td>
                            ${activeEtfs.map(e => `<td style="font-weight: 600; color: var(--text-primary);">${e.issuer || 'JSE'}</td>`).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Benchmark Index</td>
                            ${activeEtfs.map(e => `<td style="font-size: 11px; color: var(--text-muted);">${e.benchmark || e.name}</td>`).join("")}
                        </tr>

                        <!-- SECTION 2: COSTS & PRICING -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Fees, Pricing &amp; Income</td>
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">Net TER (Total Expense Ratio)</td>
                            ${activeEtfs.map(e => {
                                const ter = parseFloat(e.ter || 0);
                                const isLow = ter <= 0.35;
                                return `<td><strong style="color: ${isLow ? '#10b981' : '#f59e0b'}; font-size: 13px; font-weight: 800;">${ter.toFixed(2)}%</strong></td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Current Price (ZAR)</td>
                            ${activeEtfs.map(e => {
                                const p = getEtfDisplayPrice(e);
                                return `<td style="font-weight: 800; color: var(--text-primary); font-size: 13px;">R ${p > 0 ? p.toFixed(2) : '-'}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Dividend Yield (TTM)</td>
                            ${activeEtfs.map(e => `<td style="font-weight: 700; color: #a78bfa; font-size: 12px;">${(parseFloat(e.yield || 0)).toFixed(1)}%</td>`).join("")}
                        </tr>

                        <!-- SECTION 3: TRAILING PERFORMANCE -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Trailing Performance</td>
                        </tr>
                        <tr>
                            <td class="metric-label-cell">1-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r30)).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">3-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r90)).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">6-Month Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r180)).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">YTD Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.rYtd)).join("")}
                        </tr>
                        <tr class="row-highlight">
                            <td class="metric-label-cell accent-label">1-Year Return</td>
                            ${activeEtfs.map(e => formatReturnCell(e.r250, true)).join("")}
                        </tr>

                        <!-- SECTION 4: RISK & VOLATILITY -->
                        <tr class="section-divider-row">
                            <td colspan="${activeEtfs.length + 1}">Risk &amp; Volatility Metrics</td>
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Annualised Volatility</td>
                            ${activeEtfs.map(e => {
                                const vol = parseFloat(e.volatility);
                                const displayVol = (!isNaN(vol) && vol > 0) ? `${vol.toFixed(1)}%` : '–';
                                return `<td style="font-weight: 600; color: #38bdf8; font-size: 12px;">${displayVol}</td>`;
                            }).join("")}
                        </tr>
                        <tr>
                            <td class="metric-label-cell">Sharpe Ratio</td>
                            ${activeEtfs.map(e => {
                                const sh = parseFloat(e.sharpe);
                                if (isNaN(sh)) return `<td style="font-weight: 600; color: var(--text-muted); font-size: 12px;">–</td>`;
                                const color = sh >= 1.0 ? '#10b981' : sh >= 0 ? '#34d399' : '#ef4444';
                                return `<td style="font-weight: 700; color: ${color}; font-size: 12px;">${sh.toFixed(2)}</td>`;
                            }).join("")}
                        </tr>

                        <!-- ACTIONS ROW -->
                        <tr style="background: rgba(0,0,0,0.25);">
                            <td class="metric-label-cell" style="font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px;">Quick Actions</td>
                            ${activeEtfs.map(e => {
                                const isWatched = isTickerInWatchlist(e.ticker);
                                return `
                                <td>
                                    <div style="display: flex; flex-direction: column; gap: 6px;">
                                        <button type="button" class="btn-compare-watchlist-action ${isWatched ? 'is-watching' : ''}" data-ticker="${e.ticker}" style="padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s ease;">
                                            <i data-lucide="star" style="width: 12px; height: 12px; fill: ${isWatched ? '#f59e0b' : 'none'}; color: ${isWatched ? '#f59e0b' : 'inherit'};"></i>
                                            <span>${isWatched ? '★ In Watchlist' : '+ Add to Watchlist'}</span>
                                        </button>
                                        <button type="button" class="btn-compare-view-analytics" data-ticker="${e.ticker}" style="padding: 7px 10px; background: rgba(0,242,254,0.1); border: 1px solid rgba(0,242,254,0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s ease;">
                                            <i data-lucide="bar-chart-2" style="width: 12px; height: 12px;"></i> View Analytics
                                        </button>
                                        <button type="button" class="btn-compare-add-builder" data-ticker="${e.ticker}" style="padding: 7px 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 5px; transition: all 0.2s ease;">
                                            <i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> + To Builder
                                        </button>
                                    </div>
                                </td>
                            `;}).join("")}
                        </tr>
                    </tbody>
                </table>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="panel-header">
            <div class="panel-title-group">
                <i data-lucide="arrow-left-right" class="panel-title-icon"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Compare ETFs Side by Side</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Evaluate costs, returns, risk ratios, and asset overlap across up to 5 funds simultaneously</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="btn-compare-load-all-builder" class="action-btn primary" style="background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); color: #000; border: none; padding: 7px 14px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 2px 10px rgba(0, 242, 254, 0.25);">
                    <i data-lucide="pie-chart" style="width: 12px; height: 12px;"></i> Build Portfolio with These Funds
                </button>
                <button type="button" id="btn-compare-clear-all" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); padding: 7px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer;">
                    Clear All
                </button>
            </div>
        </div>

        <div class="compare-panel-body">
            <!-- Benchmark Presets Bar -->
            <div class="compare-presets-bar">
                <span class="compare-presets-label">Benchmark Presets:</span>
                <div class="compare-presets-list">
                    ${presetsHtml}
                </div>
            </div>

            <!-- Active ETF Pills & Search Bar -->
            <div class="compare-selector-bar">
                <div class="compare-active-pills-group">
                    <span style="font-size: 10px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Comparing (${activeEtfs.length}/5):</span>
                    ${activePillsHtml}
                </div>
                <div class="compare-select-wrapper">
                    <select id="compare-add-select">
                        <option value="">+ Add ETF to comparison...</option>
                        ${optionsHtml}
                    </select>
                </div>
            </div>

            <!-- Comparison Table Container -->
            ${tableHtml}
        </div>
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

    // Build Portfolio with Selected Funds -> Populate Custom Portfolio in BUILD -> Portfolio Builder
    const buildBtn = document.getElementById("btn-compare-load-all-builder");
    if (buildBtn) {
        buildBtn.addEventListener("click", () => {
            // 1. Accurately extract all active comparison tickers
            let activeTickers = [];
            if (window.selectedEtfs && window.selectedEtfs.length >= 2) {
                activeTickers = [...window.selectedEtfs];
            } else {
                const chips = Array.from(document.querySelectorAll(".compare-chip strong")).map(el => el.textContent.trim()).filter(Boolean);
                if (chips.length > 0) {
                    activeTickers = chips;
                } else {
                    activeTickers = ["STX40", "SYG500", "GLD"];
                }
            }
            window.selectedEtfs = [...activeTickers];

            // 2. Compute equal allocation weights summing to exactly 100%
            const count = activeTickers.length;
            const equalWeight = parseFloat((100 / count).toFixed(1));
            const allocations = {};
            let total = 0;
            activeTickers.forEach((t, i) => {
                if (i === count - 1) {
                    allocations[t] = parseFloat((100 - total).toFixed(1));
                } else {
                    allocations[t] = equalWeight;
                    total += equalWeight;
                }
            });

            // 3. Populate state and customAllocations
            if (typeof state !== 'undefined') {
                state.customAllocations = { ...allocations };
                state.guestPortfolioName = `Comparison Basket (${activeTickers.join(', ')})`;
                state.hasUnsavedGuestPortfolio = true;
            }
            window.customAllocations = { ...allocations };
            window.customPortfolioName = `Comparison Basket (${activeTickers.join(', ')})`;
            window.activeBacktestAllocations = { ...allocations };
            window.activeBacktestSourceId = "custom";
            if (typeof saveCustomAllocations === 'function') saveCustomAllocations();

            // 4. Preload price histories for accurate charts
            activeTickers.forEach(t => {
                if (typeof ensureEtfHistoryLoaded === 'function') ensureEtfHistoryLoaded(t);
            });

            // 5. Transition view directly to BUILD -> Portfolio Builder (portfolios.html)
            history.pushState({ tab: 'portfolios' }, '', 'portfolios.html');
            if (typeof activateTabAndPanel === 'function') {
                activateTabAndPanel('portfolios');
            } else {
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
            }

            // 6. Highlight & smooth scroll the sidebar menu to BUILD -> Portfolio Builder
            const appMainNav = document.getElementById("app-main-nav");
            if (appMainNav) {
                const builderNav = appMainNav.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderNav) {
                    appMainNav.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
                    builderNav.classList.add("active");
                    builderNav.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }
            }

            // 7. Select Custom Portfolio tab & populate sliders
            setTimeout(() => {
                const customTabBtn = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                if (customTabBtn) customTabBtn.click();

                if (typeof window.populateBuilderSelectOptions === "function") window.populateBuilderSelectOptions();
                if (typeof window.renderCustomSliders === "function") window.renderCustomSliders();
                if (typeof window.recalculateCustomPortfolio === "function") window.recalculateCustomPortfolio();
                if (typeof window.backtestCustomPortfolio === "function") window.backtestCustomPortfolio();
            }, 60);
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

    // Load Watchlist Preset Button
    const watchlistPresetBtn = document.getElementById("btn-compare-load-watchlist");
    if (watchlistPresetBtn) {
        watchlistPresetBtn.addEventListener("click", () => {
            const watchedTickers = [];
            if (state && state.userWatchlists) {
                state.userWatchlists.forEach(wl => {
                    (wl.items || []).forEach(item => {
                        const t = typeof item === 'string' ? item : item.ticker;
                        if (t && !watchedTickers.includes(t)) watchedTickers.push(t);
                    });
                });
            }
            if (watchedTickers.length === 0) {
                if (typeof showToast === 'function') {
                    showToast("No ETFs found in your watchlist. Star some ETFs first!", "info");
                } else {
                    alert("No ETFs in your watchlist yet. Star some ETFs from the Registry or Screener first!");
                }
                return;
            }
            if (watchedTickers.length > 5 && typeof showToast === 'function') {
                showToast(`Loaded first 5 of ${watchedTickers.length} watchlisted funds into comparison.`, "info");
            }
            window.selectedEtfs = watchedTickers.slice(0, 5);
            if (window.updateComparisonChips) window.updateComparisonChips();
            if (window.drawComparisonChart) window.drawComparisonChart();
            renderCompareView();
        });
    }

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

    // Watchlist Quick Action Toggle
    document.querySelectorAll(".btn-compare-watchlist-action").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker && window.toggleWatchlist) {
                window.toggleWatchlist(ticker).then(() => {
                    renderCompareView();
                });
            }
        });
    });
}

// Window registrations
window.renderCompareView = renderCompareView;
window.initCompareModule = initCompareModule;
