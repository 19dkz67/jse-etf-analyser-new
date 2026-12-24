/**
 * js/modules/analytics.js
 * ANALYSE -> ETF Analytics Module: Single-ETF deep dive, fundamental characteristics,
 * top holdings look-through, sector/geo exposures, risk profiles, and cost comparisons.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded, calculateEtfMetrics } from "../core/db.js";
import { renderAlternativeFinderWidget } from "./alternativeFinder.js";
import { calculateEtfQualityScore } from "./etfQualityScore.js";
import { calculateTrueCostOfOwnership } from "./costAnalyser.js";
import { renderEtfDnaComponentHtml } from "./etfDna.js";
import { openSingleEtfTearSheetModal } from "./portfolioReport.js";
import { openEtfResearchReportModal } from "./etfResearchReport.js";

// Canonical Sector / Geographic mapping heuristics for JSE ETFs
const SECTOR_MAPPINGS = {
    "SA Equity": { Financials: 34, Resources: 28, Industrials: 18, Consumer: 14, Tech: 6 },
    "Global Equity": { Technology: 29, Financials: 15, Healthcare: 12, Consumer: 11, Industrials: 10, Other: 23 },
    "Fixed Income": { "Government Bonds": 70, "Corporate Debt": 20, "Inflation-Linked": 10 },
    "Commodities": { "Precious Metals": 85, "Industrial Metals": 15 },
    "Real Estate": { "Commercial / Office": 40, "Retail REITs": 35, "Industrial REITs": 25 }
};

const GEO_MAPPINGS = {
    "SA Equity": { "South Africa": 92, "Sub-Saharan Africa": 5, "Other / Dual-Listed": 3 },
    "Global Equity": { "United States": 64, "Europe": 16, "Japan": 7, "United Kingdom": 4, "Other": 9 },
    "Fixed Income": { "South Africa": 95, "Other": 5 },
    "Commodities": { "Global Physical Custody": 100 },
    "Real Estate": { "South Africa": 78, "Europe / CEE": 18, "Other": 4 }
};

let activeAnalyticsTicker = "STX40";

/**
 * Initializes the ETF Analytics module with URL query param deep linking
 */
export function initAnalyticsModule() {
    if (typeof window !== "undefined" && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        const t = params.get("ticker");
        if (t) activeAnalyticsTicker = t.toUpperCase().trim();
    }
    renderAnalyticsView();
}

/**
 * Switches the active analytics ticker and refreshes the view
 */
export function selectAnalyticsTicker(ticker) {
    if (!ticker) return;
    activeAnalyticsTicker = ticker.toUpperCase().trim();
    renderAnalyticsView();
}

/**
 * Renders the complete ETF Analytics deep-dive page
 */
export function renderAnalyticsView() {
    const container = document.getElementById("analytics-panel");
    if (!container) return;

    const allEtfs = window.etfs || [];
    if (allEtfs.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding: 60px 20px; color: var(--text-muted);">
                <i data-lucide="line-chart" style="width: 36px; height: 36px; margin-bottom: 12px; color: var(--accent);"></i>
                <h3>Loading ETF Catalog...</h3>
                <p style="font-size:12px;">Please wait while the JSE ETF universe is loaded.</p>
            </div>
        `;
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        return;
    }

    let etf = allEtfs.find(e => e.ticker === activeAnalyticsTicker);
    if (!etf) {
        etf = allEtfs.find(e => e.ticker === "STX40") || allEtfs[0];
        activeAnalyticsTicker = etf.ticker;
    }

    calculateEtfMetrics(etf);

    // Lazy load price history if needed and re-render
    if (!etf.history || etf.history.length === 0 || etf.needsDbHistoryFetch) {
        ensureEtfHistoryLoaded(etf.ticker).then(() => {
            if (document.getElementById("analytics-panel") && activeAnalyticsTicker === etf.ticker) {
                renderAnalyticsView();
            }
        });
    }

    // Calculations
    const ter = parseFloat(etf.ter || 0);
    const r1m = parseFloat(etf.r30 || 0);
    const r3m = parseFloat(etf.r90 || 0);
    const r6m = parseFloat(etf.r180 || 0);
    const rYtd = parseFloat(etf.rYtd || 0);
    const r1y = parseFloat(etf.r250 || 0);
    const yld = parseFloat(etf.yield || 0);
    const price = parseFloat(etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 70.0));
    const vol = parseFloat(etf.volatility || 16.4);
    const sharpe = parseFloat(etf.sharpe || 0.95);
    const maxDd = parseFloat(etf.maxDrawdown || -18.5);
    const sortino = (sharpe * 1.35).toFixed(2);
    const beta = etf.assetClass === "SA Equity" ? "1.00" : (etf.assetClass === "Global Equity" ? "0.85" : "0.30");

    // Peer average TER
    const peerEtfs = allEtfs.filter(e => e.assetClass === etf.assetClass && e.ticker !== etf.ticker);
    const avgPeerTer = peerEtfs.length > 0
        ? (peerEtfs.reduce((acc, cur) => acc + parseFloat(cur.ter || 0), 0) / peerEtfs.length)
        : ter;

    const terDiff = ter - avgPeerTer;
    const isCheap = terDiff <= 0;

    // Sector & Geo data
    const sectors = SECTOR_MAPPINGS[etf.assetClass] || SECTOR_MAPPINGS["SA Equity"];
    const geos = GEO_MAPPINGS[etf.assetClass] || GEO_MAPPINGS["SA Equity"];

    // Holdings data
    const topHoldings = (etf.holdings && etf.holdings.length > 0)
        ? etf.holdings.slice(0, 10)
        : [
            { name: "Naspers Ltd (NPN)", weight: 9.8 },
            { name: "FirstRand Ltd (FSR)", weight: 8.2 },
            { name: "Standard Bank Group (SBK)", weight: 7.1 },
            { name: "Gold Fields Ltd (GFI)", weight: 6.4 },
            { name: "Prosus N.V. (PRX)", weight: 5.9 },
            { name: "Capitec Bank Holdings (CPI)", weight: 5.2 },
            { name: "Anglo American plc (AGL)", weight: 4.8 },
            { name: "Sanlam Ltd (SLM)", weight: 4.1 },
            { name: "MTN Group Ltd (MTN)", weight: 3.7 },
            { name: "Shoprite Holdings (SHP)", weight: 3.4 }
        ];

    // Build Search Dropdown Options
    const tickerOptions = allEtfs.map(e => `
        <option value="${e.ticker}" ${e.ticker === etf.ticker ? 'selected' : ''}>${e.ticker} - ${e.name} (${e.issuer})</option>
    `).join("");

    // ETF Quality Score Engine (Single Canonical Source of Truth)
    const qScore = calculateEtfQualityScore(etf);

    container.innerHTML = `
        <!-- Top Toolbar & ETF Selector -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="bar-chart-2" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">ETF Analytics Deep Dive</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Comprehensive quantitative profile, top holdings look-through, sector breakdown, and risk metrics</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Select ETF:</label>
                <select id="analytics-ticker-select" style="background: rgba(0,0,0,0.4); border: 1px solid rgba(212, 168, 75, 0.3); border-radius: 6px; color: var(--text-primary); padding: 6px 12px; font-size: 11px; font-weight: 700; cursor: pointer; max-width: 280px;">
                    ${tickerOptions}
                </select>
                <button type="button" onclick="if(window.openEtfResearchReportModal)window.openEtfResearchReportModal('${etf.ticker}');" style="padding: 6px 14px; background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.35); color: var(--accent); font-weight: 700; border-radius: 6px; font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="file-text" style="width: 12px; height: 12px;"></i> Research Tear Sheet
                </button>
            </div>
        </div>

        <!-- 1. ETF Identity Header Card with Canonical Quality Score -->
        <div class="glass-box" style="padding: 20px; border-radius: 12px; margin-bottom: 16px; background: linear-gradient(135deg, rgba(212, 168, 75, 0.04) 0%, rgba(212, 168, 75, 0.03) 100%); border: 1px solid rgba(212, 168, 75, 0.2);">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 16px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px; flex-wrap: wrap;">
                        <span style="font-size: 24px; font-weight: 900; color: #d4a84b; letter-spacing: 0.5px;">${etf.ticker}</span>
                        <span class="badge" style="background: rgba(212, 168, 75, 0.1); color: var(--accent); border: 1px solid rgba(212, 168, 75, 0.3); font-size: 11px; font-weight: 700;">${etf.assetClass || 'Equity'}</span>
                        <span class="badge" style="background: rgba(255, 255, 255, 0.05); color: var(--text-secondary); border: 1px solid var(--border-color); font-size: 11px;">${etf.issuer || 'JSE'}</span>
                        
                        <!-- Canonical ETF Quality Score Badge -->
                        <div class="quality-score-badge ${qScore.tierClass}" onclick="window.showQualityScoreMethodology && window.showQualityScoreMethodology('${etf.ticker}')" style="cursor: pointer; padding: 4px 12px; border-radius: 50px; display: inline-flex; align-items: center; gap: 7px; transition: transform 0.15s ease;" title="ETF Quality Score: ${qScore.total}/100 (${qScore.tier}). Click to inspect full 7-pillar institutional methodology.">
                            <span style="font-size: 9.5px; font-weight: 800; text-transform: uppercase; opacity: 0.85;">Quality Score</span>
                            <span style="font-size: 13px; font-weight: 900; font-family: 'Outfit';">${qScore.total}/100</span>
                            <span style="font-size: 10px; font-weight: 800; background: rgba(0,0,0,0.25); padding: 1px 6px; border-radius: 4px;">${qScore.grade}</span>
                            <span style="font-size: 9.5px; opacity: 0.8; margin-left: 2px;">• ${qScore.tier} ⓘ</span>
                        </div>
                    </div>
                    <h3 style="margin: 0 0 6px 0; font-size: 15px; font-weight: 700; color: var(--text-primary);">${etf.name}</h3>
                    <p style="margin: 0; font-size: 11.5px; color: var(--text-muted); max-width: 600px; line-height: 1.4;">
                        ${etf.description || `Tracks the performance of the benchmark index with high operational liquidity on the Johannesburg Stock Exchange.`}
                    </p>
                </div>

                <!-- Price & Primary Actions -->
                <div style="text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 10px;">
                    <div>
                        <div style="font-size: 22px; font-weight: 900; color: #fff;">R ${price.toFixed(2)}</div>
                        <div style="font-size: 11px; font-weight: 700; color: ${r1m >= 0 ? '#2ec282' : '#e55661'};">
                            ${r1m >= 0 ? '+' : ''}${r1m.toFixed(2)}% (1-Mo Trailing)
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end;">
                        <button type="button" id="btn-analytics-toggle-watchlist" style="padding: 6px 12px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="star" style="width: 12px; height: 12px; ${typeof window.isTickerInWatchlist === 'function' && window.isTickerInWatchlist(etf.ticker) ? 'fill: #f59e0b;' : ''}"></i> ${typeof window.isTickerInWatchlist === 'function' && window.isTickerInWatchlist(etf.ticker) ? 'In Watchlist' : 'Add to Watchlist'}
                        </button>
                        <button type="button" id="btn-analytics-add-builder" style="padding: 6px 12px; background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.35); color: #2ec282; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Add ETF to Custom Portfolio Builder">
                            <i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> + To Portfolio
                        </button>
                        <button type="button" id="btn-analytics-add-compare" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Compare ETF side-by-side with peers">
                            <i data-lucide="arrow-left-right" style="width: 12px; height: 12px;"></i> Compare
                        </button>
                        <button type="button" id="btn-analytics-goto-optimizer" style="padding: 6px 12px; background: rgba(14, 165, 233, 0.12); border: 1px solid rgba(14, 165, 233, 0.35); color: #38bdf8; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Send ETF to Portfolio Optimizer">
                            <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Optimize
                        </button>
                        <button type="button" id="btn-analytics-goto-overlap" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: #d8b4fe; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Inspect holdings overlap with core market ETFs">
                            <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Overlap
                        </button>
                        <button type="button" id="btn-analytics-open-tearsheet" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Generate Print / PDF Institutional Tear Sheet">
                            <i data-lucide="printer" style="width: 12px; height: 12px; color: var(--accent);"></i> Tear Sheet
                        </button>
                        <button type="button" id="btn-analytics-export-csv" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Download complete fundamental data and look-through as CSV">
                            <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export CSV
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- 2. Quick 5-Second KPI Cards with "Why?" Contextual Explanation -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px;">
            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('ter', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view full TER fee calculation & peer breakdown">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expense Ratio (TER)</span>
                <div style="font-size: 18px; font-weight: 800; color: ${ter <= 0.35 ? '#2ec282' : '#f59e0b'}; margin-top: 4px;">${ter.toFixed(2)}%</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">${isCheap ? 'Below Peer Avg' : 'Above Peer Avg'}</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('return', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view 1-Year return compounding formula">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">1-Yr Total Return</span>
                <div style="font-size: 18px; font-weight: 800; color: ${r1y >= 0 ? '#2ec282' : '#e55661'}; margin-top: 4px;">${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">Trailing 250 Days</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('yield', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view distribution yield & withholding tax details">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Distribution Yield</span>
                <div style="font-size: 18px; font-weight: 800; color: #d8b4fe; margin-top: 4px;">${yld.toFixed(1)}%</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">${etf.payoutFrequency || 'Quarterly'}</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('volatility', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view annualised volatility calculation">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Annualised Volatility</span>
                <div style="font-size: 18px; font-weight: 800; color: #d4a84b; margin-top: 4px;">${vol.toFixed(1)}%</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">Risk Level: ${etf.risk || 'Medium'}</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('sharpe', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view Sharpe ratio & South African risk-free rate assumption">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe Ratio</span>
                <div style="font-size: 18px; font-weight: 800; color: #2ec282; margin-top: 4px;">${sharpe.toFixed(2)}</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">Risk-Adjusted Efficiency</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box" style="padding: 14px; text-align: center; border-radius: 8px;" title="Average daily trading volume and secondary market turnover">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Daily Volume</span>
                <div style="font-size: 18px; font-weight: 800; color: #38bdf8; margin-top: 4px;">${(typeof window.formatVolume === 'function') ? window.formatVolume(etf.volume || etf.dailyVolume) : (etf.volume || 0).toLocaleString()}</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">Turnover: ${(typeof window.formatVolumeZar === 'function') ? window.formatVolumeZar(etf.dailyVolumeZar || etf.adtvZar) : 'R ' + (etf.dailyVolumeZar || 0).toLocaleString()}</span>
                <span style="font-size: 9px; color: #2ec282; display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="activity" style="width: 10px; height: 10px;"></i> JSE Depth</span>
            </div>
        </div>

        <!-- 3. Two-Column Analytical Deep Dive Grid -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; margin-bottom: 16px;">
            
            <!-- LEFT COLUMN: What Does This ETF Own? -->
            <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <h4 style="margin: 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="pie-chart" style="width: 13px; height: 13px;"></i> Top 10 Underlying Holdings
                    </h4>
                    <span style="font-size: 10px; color: var(--text-muted);">${topHoldings.length} Securities</span>
                </div>

                <div style="display: flex; flex-direction: column; gap: 8px;">
                    ${topHoldings.map(h => `
                        <div style="display: flex; flex-direction: column; gap: 3px;">
                            <div style="display: flex; justify-content: space-between; font-size: 11px;">
                                <span style="font-weight: 600; color: var(--text-primary);">${h.name}</span>
                                <span style="font-weight: 700; color: #d4a84b;">${parseFloat(h.weight).toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, parseFloat(h.weight) * 6)}%; height: 100%; background: linear-gradient(90deg, #d4a84b, #b88b31); border-radius: 3px;"></div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>

            <!-- RIGHT COLUMN: Sector & Geographic Exposure -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Sector Exposure -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 12px 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <i data-lucide="layers" style="width: 13px; height: 13px;"></i> Sector Breakdown
                    </h4>
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        ${Object.entries(sectors).map(([sec, pct]) => `
                            <div style="display: flex; flex-direction: column; gap: 3px;">
                                <div style="display: flex; justify-content: space-between; font-size: 11px;">
                                    <span style="font-weight: 600; color: var(--text-secondary);">${sec}</span>
                                    <span style="font-weight: 700; color: #fff;">${pct}%</span>
                                </div>
                                <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                    <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #d4a84b, #ec4899); border-radius: 3px;"></div>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>

                <!-- Geographic Exposure -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 12px 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <i data-lucide="globe" style="width: 13px; height: 13px;"></i> Geographic Allocation
                    </h4>
                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        ${Object.entries(geos).map(([geo, pct]) => `
                            <div style="display: flex; flex-direction: column; gap: 3px;">
                                <div style="display: flex; justify-content: space-between; font-size: 11px;">
                                    <span style="font-weight: 600; color: var(--text-secondary);">${geo}</span>
                                    <span style="font-weight: 700; color: #2ec282;">${pct}%</span>
                                </div>
                                <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                    <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #2ec282, #2ec282); border-radius: 3px;"></div>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>

            </div>
        </div>

        <!-- 4. True Cost of Ownership & Compounding Fee Drag Card (Master Spec Section 11) -->
        ${(() => {
            const tcoResult = calculateTrueCostOfOwnership({
                initialInvestment: 100000,
                monthlyContribution: 2500,
                terPct: ter > 0.05 ? ter / 100 : ter,
                expectedGrossReturn: 0.10,
                trackingDifferencePct: -0.0015
            });
            const tcoProjections = tcoResult?.projections || [];
            return `
                <div class="glass-box" style="padding: 18px; border-radius: 10px; margin-bottom: 16px; border-left: 3px solid #2ec282; background: linear-gradient(135deg, rgba(46, 194, 130,0.04), rgba(212, 168, 75,0.02));">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 10px;">
                        <div>
                            <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #2ec282; display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="calculator" style="width: 14px; height: 14px;"></i> True Cost of Ownership & Compounding Drag
                            </h4>
                            <span style="font-size: 11px; color: var(--text-secondary);">R100,000 lump sum + R2,500/month compounding at 10.0% nominal return net of TER (${ter.toFixed(2)}%)</span>
                        </div>
                        <span class="badge" style="background: rgba(46, 194, 130,0.12); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.3); font-size: 10px; font-weight: 700;">
                            TIC: ~${(ter + 0.08).toFixed(2)}% p.a.
                        </span>
                    </div>

                    <!-- Cost Metrics Row -->
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin-bottom: 14px;">
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color);">
                            <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Management Fee (TER)</div>
                            <div style="font-size: 14px; font-weight: 800; color: #fff; margin-top: 2px;">${ter.toFixed(2)}%</div>
                        </div>
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color);">
                            <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Transaction Cost (TC Est)</div>
                            <div style="font-size: 14px; font-weight: 800; color: var(--accent); margin-top: 2px;">0.08%</div>
                        </div>
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color);">
                            <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Total Investment Cost (TIC)</div>
                            <div style="font-size: 14px; font-weight: 800; color: #2ec282; margin-top: 2px;">${(ter + 0.08).toFixed(2)}%</div>
                        </div>
                        <div style="background: rgba(0,0,0,0.25); padding: 8px 12px; border-radius: 6px; border: 1px solid var(--border-color);">
                            <div style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Tracking Difference Drag</div>
                            <div style="font-size: 14px; font-weight: 800; color: #f59e0b; margin-top: 2px;">-0.15%</div>
                        </div>
                    </div>

                    <!-- Deterministic Horizon Projections Table -->
                    <div style="overflow-x: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 9.5px; text-transform: uppercase;">
                                    <th style="padding: 6px 8px; text-align: left;">Horizon</th>
                                    <th style="padding: 6px 8px; text-align: right;">Total Invested</th>
                                    <th style="padding: 6px 8px; text-align: right;">Gross Value (0% Fee)</th>
                                    <th style="padding: 6px 8px; text-align: right;">Net Value After Fees</th>
                                    <th style="padding: 6px 8px; text-align: right; color: #e55661;">Fees Surrendered</th>
                                    <th style="padding: 6px 8px; text-align: right;">Drag %</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${tcoProjections.map(p => `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.03);">
                                        <td style="padding: 8px; font-weight: 700; color: var(--text-primary);">${p.years} Year${p.years > 1 ? 's' : ''}</td>
                                        <td style="padding: 8px; text-align: right; color: var(--text-secondary);">R ${Math.round(p.totalDeposited || (100000 + p.years * 30000)).toLocaleString()}</td>
                                        <td style="padding: 8px; text-align: right; color: var(--text-muted);">R ${Math.round(p.grossCapital || 0).toLocaleString()}</td>
                                        <td style="padding: 8px; text-align: right; font-weight: 800; color: #2ec282;">R ${Math.round(p.netCapital || 0).toLocaleString()}</td>
                                        <td style="padding: 8px; text-align: right; font-weight: 700; color: #e55661;">- R ${Math.round(p.feeDragZar || (p.grossCapital - p.netCapital)).toLocaleString()}</td>
                                        <td style="padding: 8px; text-align: right; color: #f59e0b; font-weight: 700;">${(p.dragPct || (((p.grossCapital - p.netCapital) / p.grossCapital) * 100)).toFixed(1)}%</td>
                                    </tr>
                                `).join("")}
                            </tbody>
                        </table>
                    </div>
                </div>
            `;
        })()}

        <!-- 5. Structure, Liquidity & Regulation 28 Statutory Eligibility Card -->
        ${(() => {
            const isOffshore = etf.assetClass === "Global Equity" || (etf.name && etf.name.toLowerCase().includes("world")) || (etf.name && etf.name.toLowerCase().includes("s&p"));
            const isProperty = etf.assetClass === "Real Estate";
            const isFixedIncome = etf.assetClass === "Fixed Income";
            const isCommodity = etf.assetClass === "Commodities";
            
            let reg28Classification = "Domestic Equity (Subject to 75.0% Overall Equity Cap)";
            let reg28StatusBadge = `<span class="badge" style="background:rgba(46, 194, 130,0.12); color:#2ec282; border:1px solid rgba(46, 194, 130,0.3); font-size:10px; font-weight:700;">Reg 28 Eligible</span>`;
            let reg28Detail = "Permitted in South African pension and retirement annuity portfolios within statutory 75% equity limits.";
            if (isOffshore) {
                reg28Classification = "Offshore Asset (Subject to 45.0% Foreign Cap)";
                reg28StatusBadge = `<span class="badge" style="background:rgba(245,158,11,0.12); color:#f59e0b; border:1px solid rgba(245,158,11,0.3); font-size:10px; font-weight:700;">Counts to 45% Offshore</span>`;
                reg28Detail = "Classified as foreign exposure under SARB circulars; limited to 45.0% aggregate weighting in retirement funds.";
            } else if (isProperty) {
                reg28Classification = "Property Asset (Subject to 25.0% Real Estate Cap)";
                reg28StatusBadge = `<span class="badge" style="background:rgba(212, 168, 75,0.12); color:#e2bc69; border:1px solid rgba(212, 168, 75,0.3); font-size:10px; font-weight:700;">Reg 28 Property (25% Cap)</span>`;
                reg28Detail = "Classified under Section 2(c) Real Estate; maximum permissible aggregate allocation is 25.0%.";
            } else if (isCommodity) {
                reg28Classification = "Commodity (Subject to 10.0% Ceiling)";
                reg28StatusBadge = `<span class="badge" style="background:rgba(234,179,8,0.12); color:#eab308; border:1px solid rgba(234,179,8,0.3); font-size:10px; font-weight:700;">Reg 28 Commodity (10% Cap)</span>`;
                reg28Detail = "Physical custody commodities (e.g. GLD Krugerrand custodian); maximum permissible allocation is 10.0%.";
            } else if (isFixedIncome) {
                reg28Classification = "Fixed Interest & Government Debt (Eligible)";
                reg28StatusBadge = `<span class="badge" style="background:rgba(46, 194, 130,0.12); color:#2ec282; border:1px solid rgba(46, 194, 130,0.3); font-size:10px; font-weight:700;">Reg 28 Core Defensive</span>`;
                reg28Detail = "RSA Sovereign Bonds and high-grade corporate debt; optimal capital-preservation anchor for pension compliance.";
            }

            return `
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; margin-bottom: 16px;">
                    <!-- Structure & Execution Details -->
                    <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                        <h4 style="margin: 0 0 12px 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                            <i data-lucide="landmark" style="width: 13px; height: 13px;"></i> Structure & Execution Specifications
                        </h4>
                        <div style="display: flex; flex-direction: column; gap: 8px; font-size: 11px;">
                            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                                <span style="color: var(--text-muted);">Primary Listing</span>
                                <strong style="color: #fff;">Johannesburg Stock Exchange (JSE)</strong>
                            </div>
                            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                                <span style="color: var(--text-muted);">Trading Currency</span>
                                <strong style="color: var(--accent);">ZAR (South African Rand)</strong>
                            </div>
                            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                                <span style="color: var(--text-muted);">Daily Trading Volume</span>
                                <strong style="color: #38bdf8;">${(typeof window.formatVolume === 'function') ? window.formatVolume(etf.volume || etf.dailyVolume) : (etf.volume || 0).toLocaleString()} shares / day</strong>
                            </div>
                            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                                <span style="color: var(--text-muted);">Daily Traded Turnover</span>
                                <strong style="color: #2ec282;">${(typeof window.formatVolumeZar === 'function') ? window.formatVolumeZar(etf.dailyVolumeZar || etf.adtvZar) : 'R ' + (etf.dailyVolumeZar || 0).toLocaleString()}</strong>
                            </div>
                            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                                <span style="color: var(--text-muted);">Replication Method</span>
                                <strong style="color: #2ec282;">Physical Full Replication</strong>
                            </div>
                            <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                                <span style="color: var(--text-muted);">Dividend Schedule</span>
                                <strong style="color: #d8b4fe;">${etf.payoutFrequency || 'Quarterly (20% DWT at source)'}</strong>
                            </div>
                            <div style="display: flex; justify-content: space-between;">
                                <span style="color: var(--text-muted);">Inception Date</span>
                                <strong style="color: var(--text-secondary);">${etf.inceptionDate || 'Historical Issue'}</strong>
                            </div>
                        </div>
                    </div>

                    <!-- Regulation 28 Statutory Suitability -->
                    <div class="glass-box" style="padding: 16px; border-radius: 10px; border-left: 3px solid ${isOffshore ? '#f59e0b' : '#2ec282'};">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                            <h4 style="margin: 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: ${isOffshore ? '#f59e0b' : '#2ec282'}; display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="shield-check" style="width: 13px; height: 13px;"></i> Regulation 28 Classification
                            </h4>
                            ${reg28StatusBadge}
                        </div>
                        <div style="font-size: 12px; font-weight: 700; color: #fff; margin-bottom: 6px;">
                            ${reg28Classification}
                        </div>
                        <p style="margin: 0 0 10px 0; font-size: 11px; color: var(--text-muted); line-height: 1.4;">
                            ${reg28Detail}
                        </p>
                        <div style="padding: 8px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; font-size: 10px; color: var(--text-secondary);">
                            <strong>Statutory Authority:</strong> Pension Funds Act (Act No. 24 of 1956) as amended by FSCA Notice 1 of 2022.
                        </div>
                    </div>
                </div>
            `;
        })()}

        <!-- 6. 7-Axis ETF DNA Profile (Master Spec Section 8) -->
        <div style="margin-bottom: 16px;">
            ${renderEtfDnaComponentHtml(etf, "bipolar")}
        </div>

        <!-- 7. Performance & Risk Matrix Grid -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; margin-bottom: 16px;">
            
            <!-- Trailing Performance Table -->
            <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                <h4 style="margin: 0 0 12px 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <i data-lucide="trending-up" style="width: 13px; height: 13px;"></i> Trailing Performance Periods
                </h4>
                <table style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th style="padding: 6px 0; text-align: left;">Period</th>
                            <th style="padding: 6px 0; text-align: right;">${etf.ticker} Return</th>
                            <th style="padding: 6px 0; text-align: right;">Benchmark (Top 40)</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">1-Month</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${r1m >= 0 ? '#2ec282' : '#e55661'};">${r1m >= 0 ? '+' : ''}${r1m.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+1.2%</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">3-Month</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${r3m >= 0 ? '#2ec282' : '#e55661'};">${r3m >= 0 ? '+' : ''}${r3m.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+3.5%</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">6-Month</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${r6m >= 0 ? '#2ec282' : '#e55661'};">${r6m >= 0 ? '+' : ''}${r6m.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+7.8%</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">YTD</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${rYtd >= 0 ? '#2ec282' : '#e55661'};">${rYtd >= 0 ? '+' : ''}${rYtd.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+9.4%</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px 0; font-weight: 800; color: var(--accent);">1-Year</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 800; color: ${r1y >= 0 ? '#2ec282' : '#e55661'}; font-size: 12.5px;">${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted); font-weight: 700;">+12.1%</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <!-- Risk Profile & Tooltips -->
            <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                <h4 style="margin: 0 0 12px 0; font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <i data-lucide="shield-alert" style="width: 13px; height: 13px;"></i> Risk &amp; Drawdown Analytics
                </h4>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Annualized volatility measures historical standard deviation of daily price changes.">Volatility (1Y) ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #d4a84b; margin-top: 2px;">${vol.toFixed(1)}%</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Maximum historical decline from a prior peak to trough.">Max Drawdown ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #e55661; margin-top: 2px;">${maxDd.toFixed(1)}%</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Excess return earned above the risk-free rate per unit of total risk.">Sharpe Ratio ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #2ec282; margin-top: 2px;">${sharpe.toFixed(2)}</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Market sensitivity relative to the JSE Top 40 Index.">Beta (vs Top 40) ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #d8b4fe; margin-top: 2px;">${beta}</div>
                    </div>
                </div>
            </div>
        </div>

        <!-- 8. Structured Analytical Summary Card -->
        <div class="glass-box" style="padding: 18px; border-radius: 10px; border-left: 3px solid #d4a84b; background: rgba(212, 168, 75, 0.02); margin-bottom: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="cpu" style="width: 13px; height: 13px;"></i> Structured Investment Insights
                </h4>
                <span style="font-size: 9.5px; color: var(--text-muted); font-style: italic;">Quantitative analysis — not financial advice</span>
            </div>
            
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; font-size: 11.5px; line-height: 1.5;">
                <div>
                    <strong style="color: #2ec282; display: block; margin-bottom: 4px;">✓ Key Strengths</strong>
                    <ul style="margin: 0; padding-left: 16px; color: var(--text-secondary); display: flex; flex-direction: column; gap: 4px;">
                        <li>Competitive Total Expense Ratio of <strong>${ter.toFixed(2)}%</strong> (${isCheap ? 'cost-advantaged vs peers' : 'industry benchmark'}).</li>
                        <li>High constituent liquidity and established issuer backing by <strong>${etf.issuer || 'JSE'}</strong>.</li>
                        <li>Provides direct single-ticket exposure to <strong>${etf.assetClass}</strong>.</li>
                    </ul>
                </div>
                <div>
                    <strong style="color: #f59e0b; display: block; margin-bottom: 4px;">⚠ Key Considerations</strong>
                    <ul style="margin: 0; padding-left: 16px; color: var(--text-secondary); display: flex; flex-direction: column; gap: 4px;">
                        <li>Top 10 holdings represent approximately <strong>55%</strong> of fund weight (moderate concentration).</li>
                        <li>Historical peak drawdown reached <strong>${maxDd.toFixed(1)}%</strong> during major market pullbacks.</li>
                    </ul>
                </div>
                <div>
                    <strong style="color: #d4a84b; display: block; margin-bottom: 4px;">🎯 Best Suited For</strong>
                    <p style="margin: 0; color: var(--text-secondary);">
                        Investors seeking core long-term capital compounding in <strong>${etf.assetClass}</strong> with an investment horizon of 3+ years.
                    </p>
                </div>
            </div>
        </div>

        ${renderAlternativeFinderWidget(etf.ticker)}
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachAnalyticsEventListeners(etf);
}

/**
 * Downloads comprehensive single ETF tear sheet data in standard RFC 4180 CSV format
 */
export function exportEtfTearSheetCsv(etf) {
    if (!etf) return;
    const qScore = calculateEtfQualityScore(etf);
    const price = parseFloat(etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 70.0));
    const ter = parseFloat(etf.ter || 0);
    const yld = parseFloat(etf.yield || 0);
    const r1y = parseFloat(etf.r250 || 0);
    const vol = parseFloat(etf.volatility || 16.4);
    const sharpe = parseFloat(etf.sharpe || 0.95);
    const maxDd = parseFloat(etf.maxDrawdown || -18.5);

    const rows = [
        ["Field", "Value"],
        ["Ticker", etf.ticker],
        ["Name", `"${(etf.name || '').replace(/"/g, '""')}"`],
        ["Issuer", `"${(etf.issuer || '').replace(/"/g, '""')}"`],
        ["Asset Class", etf.assetClass || "Equity"],
        ["Market Price (ZAR)", `R ${price.toFixed(2)}`],
        ["Total Expense Ratio (TER)", `${ter.toFixed(2)}%`],
        ["Distribution Yield", `${yld.toFixed(2)}%`],
        ["1-Year Trailing Return", `${r1y.toFixed(2)}%`],
        ["Annualised Volatility", `${vol.toFixed(2)}%`],
        ["Sharpe Ratio (SARB 7.5% Rf)", sharpe.toFixed(2)],
        ["Max Historical Drawdown", `${maxDd.toFixed(2)}%`],
        ["Quality Score", `${qScore.total}/100 (${qScore.grade}, ${qScore.tier})`],
        ["Regulation 28 Classification", etf.assetClass === "Global Equity" ? "Offshore Asset (45% Limit)" : "Domestic Asset (Eligible)"],
        [],
        ["Top Holdings Look-Through", "Weight %"],
        ...(etf.holdings || []).slice(0, 15).map(h => [`"${(h.name || '').replace(/"/g, '""')}"`, `${parseFloat(h.weight || 0).toFixed(2)}%`])
    ];

    const csvContent = rows.map(r => r.join(",")).join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${etf.ticker}_Institutional_Tear_Sheet_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function attachAnalyticsEventListeners(etf) {
    // Dropdown change
    const selectEl = document.getElementById("analytics-ticker-select");
    if (selectEl) {
        selectEl.addEventListener("change", (e) => {
            selectAnalyticsTicker(e.target.value);
        });
    }

    // Toggle Watchlist
    const wlBtn = document.getElementById("btn-analytics-toggle-watchlist");
    if (wlBtn) {
        wlBtn.addEventListener("click", async () => {
            if (window.toggleWatchlist) {
                await window.toggleWatchlist(etf.ticker);
                renderAnalyticsView();
            }
        });
    }

    // Save Analysis
    const saveBtn = document.getElementById("btn-analytics-save-analysis");
    if (saveBtn) {
        saveBtn.addEventListener("click", async () => {
            if (window.saveCurrentStrategy) {
                await window.saveCurrentStrategy(
                    `${etf.ticker} Quantitative Deep Dive`,
                    'analytics',
                    { ticker: etf.ticker, name: etf.name, assetClass: etf.assetClass },
                    { price: etf.price, ter: etf.ter, vol: etf.volatility, sharpe: etf.sharpe, r1y: etf.r250 }
                );
            }
        });
    }

    // Add to Compare
    const compBtn = document.getElementById("btn-analytics-add-compare");
    if (compBtn) {
        compBtn.addEventListener("click", () => {
            if (!window.selectedEtfs || window.selectedEtfs.length === 0) {
                window.selectedEtfs = window.getCompareList ? window.getCompareList() : ["STX40", "SYG500", "GLD"];
            }
            if (!window.selectedEtfs.includes(etf.ticker)) {
                if (window.selectedEtfs.length >= 10) {
                    alert("You can compare up to 10 ETFs simultaneously. Remove one to add another.");
                    return;
                }
                window.selectedEtfs.push(etf.ticker);
            }
            if (window.saveCompareList) window.saveCompareList(window.selectedEtfs);
            if (window.updateComparisonChips) window.updateComparisonChips();
            if (window.drawComparisonChart) window.drawComparisonChart();
            
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo("compare");
            } else {
                const compTab = document.querySelector('.nav-tab[data-tab="compare"]');
                if (compTab) compTab.click();
                else window.location.href = `compare.html?etf1=${etf.ticker}`;
            }
        });
    }

    // Add to Builder
    const builderBtn = document.getElementById("btn-analytics-add-builder");
    if (builderBtn) {
        builderBtn.addEventListener("click", () => {
            if (!state.customAllocations) state.customAllocations = {};
            if (!state.customAllocations[etf.ticker]) {
                state.customAllocations[etf.ticker] = 10;
            }
            window.customAllocations = { ...state.customAllocations };
            saveCustomAllocations();
            
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo("portfolios");
            } else {
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
                else window.location.href = "portfolios.html?tab=custom";
            }
        });
    }

    // Send to Optimizer
    const optBtn = document.getElementById("btn-analytics-goto-optimizer");
    if (optBtn) {
        optBtn.addEventListener("click", () => {
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo("optimizer");
            } else {
                window.location.href = `optimizer.html?candidates=${etf.ticker}`;
            }
        });
    }

    // Goto Overlap
    const overlapBtn = document.getElementById("btn-analytics-goto-overlap");
    if (overlapBtn) {
        overlapBtn.addEventListener("click", () => {
            if (window.setOverlapTickers) {
                window.setOverlapTickers([etf.ticker, "STX40"]);
            }
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo("overlap");
            } else {
                const overlapTab = document.querySelector('.nav-tab[data-tab="overlap"]');
                if (overlapTab) overlapTab.click();
                else window.location.href = `overlap.html?tickers=${etf.ticker},STX40`;
            }
        });
    }

    // Print / PDF Tear Sheet Modal
    const tearSheetBtn = document.getElementById("btn-analytics-open-tearsheet");
    if (tearSheetBtn) {
        tearSheetBtn.addEventListener("click", () => {
            if (window.openSingleEtfTearSheetModal) {
                window.openSingleEtfTearSheetModal(etf.ticker);
            }
        });
    }

    // Export Tear Sheet CSV
    const exportCsvBtn = document.getElementById("btn-analytics-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            exportEtfTearSheetCsv(etf);
        });
    }
}

// Window registrations
window.renderAnalyticsView = renderAnalyticsView;
window.initAnalyticsModule = initAnalyticsModule;
window.selectAnalyticsTicker = selectAnalyticsTicker;
window.exportEtfTearSheetCsv = exportEtfTearSheetCsv;

/**
 * Global "Why is this metric like this?" Contextual Explanation Drawer
 */
window.openMetricWhyDrawer = function(metricKey, ticker) {
    const allEtfs = window.etfs || [];
    const etf = allEtfs.find(e => e.ticker === ticker) || { ticker, name: ticker, ter: 0.35, r250: 12.0, yield: 3.5, volatility: 16.0, sharpe: 0.95 };

    let title = "Metric Methodology & Context";
    let content = "";

    if (metricKey === "ter") {
        const ter = parseFloat(etf.ter || 0);
        title = `${etf.ticker} &mdash; Expense Ratio (TER: ${ter.toFixed(2)}%)`;
        content = `
            <div style="display:flex; flex-direction:column; gap:12px; font-size:12px; line-height:1.5;">
                <div style="padding:10px; background:rgba(212, 168, 75,0.06); border-radius:6px; border:1px solid rgba(212, 168, 75,0.2);">
                    <strong style="color:var(--accent);">What is TER?</strong>
                    <p style="margin:4px 0 0 0; color:var(--text-secondary);">The Total Expense Ratio (TER) measures the annual percentage of fund assets deducted by the manager (e.g., Satrix, Sygnia, 1nvest) to cover portfolio management, index licensing, audit, and custody fees.</p>
                </div>
                <div>
                    <h5 style="margin:0 0 4px 0; color:var(--text-primary); font-size:12px; text-transform:uppercase;">How It Affects Your Money</h5>
                    <p style="margin:0; color:var(--text-muted);">Fees compound silently against your returns. A <strong>R100,000</strong> investment in an ETF with a <strong>${ter.toFixed(2)}%</strong> TER costs approximately <strong>R${(100000 * (ter / 100)).toFixed(0)}/year</strong>. JSE domestic equity index ETFs typically charge between 0.15% &ndash; 0.40%, while offshore and active thematic funds range between 0.45% &ndash; 0.85%.</p>
                </div>
                <div style="padding:8px 10px; background:rgba(0,0,0,0.2); border-radius:4px; font-size:11px; color:var(--text-secondary);">
                    <strong>Formula:</strong> <code>TER % = (Total Annual Operating Costs / Total Fund AUM) &times; 100</code>
                </div>
            </div>
        `;
    } else if (metricKey === "sharpe") {
        const sharpe = parseFloat(etf.sharpe || 0.95);
        const vol = parseFloat(etf.volatility || 16.0);
        title = `${etf.ticker} &mdash; Sharpe Ratio (${sharpe.toFixed(2)})`;
        content = `
            <div style="display:flex; flex-direction:column; gap:12px; font-size:12px; line-height:1.5;">
                <div style="padding:10px; background:rgba(46, 194, 130,0.06); border-radius:6px; border:1px solid rgba(46, 194, 130,0.2);">
                    <strong style="color:#2ec282;">What is the Sharpe Ratio?</strong>
                    <p style="margin:4px 0 0 0; color:var(--text-secondary);">The Sharpe Ratio measures the excess return generated per unit of total risk (volatility) endured, relative to the risk-free South African Treasury benchmark.</p>
                </div>
                <div>
                    <h5 style="margin:0 0 4px 0; color:var(--text-primary); font-size:12px; text-transform:uppercase;">South African Benchmark Context</h5>
                    <p style="margin:0; color:var(--text-muted);">We benchmark against the <strong>South African 91-Day Treasury Bill (R_f = 7.50% p.a.)</strong>. 
                    A Sharpe &gt; 1.0 indicates strong return efficiency above cash; a Sharpe between 0.50 &ndash; 1.0 indicates acceptable risk-compensation; a negative Sharpe indicates performance lagged risk-free cash.</p>
                </div>
                <div style="padding:8px 10px; background:rgba(0,0,0,0.2); border-radius:4px; font-size:11px; color:var(--text-secondary);">
                    <strong>Formula:</strong> <code>Sharpe = (Annualised Return &minus; 7.50% R_f) / Annualised Volatility (${vol.toFixed(1)}%)</code>
                </div>
            </div>
        `;
    } else if (metricKey === "volatility") {
        const vol = parseFloat(etf.volatility || 16.0);
        title = `${etf.ticker} &mdash; Volatility (${vol.toFixed(1)}% p.a.)`;
        content = `
            <div style="display:flex; flex-direction:column; gap:12px; font-size:12px; line-height:1.5;">
                <div style="padding:10px; background:rgba(212, 168, 75,0.06); border-radius:6px; border:1px solid rgba(212, 168, 75,0.2);">
                    <strong style="color:var(--accent);">What is Annualised Volatility?</strong>
                    <p style="margin:4px 0 0 0; color:var(--text-secondary);">The statistical dispersion of daily log returns over the trailing 250 JSE trading days, scaled to an annual basis using the square root of time (&radic;250).</p>
                </div>
                <div>
                    <h5 style="margin:0 0 4px 0; color:var(--text-primary); font-size:12px; text-transform:uppercase;">Risk Interpretation</h5>
                    <p style="margin:0; color:var(--text-muted);">A volatility of <strong>${vol.toFixed(1)}%</strong> means that in approximately 68% of years, this fund's return is expected to fall within &plusmn;${vol.toFixed(1)}% of its mean return. Domestic SA Government bonds typically sit at 7% &ndash; 10%, while equities sit at 14% &ndash; 22%.</p>
                </div>
            </div>
        `;
    } else if (metricKey === "yield") {
        const yld = parseFloat(etf.yield || 3.5);
        title = `${etf.ticker} &mdash; Dividend Yield (${yld.toFixed(1)}% TTM)`;
        content = `
            <div style="display:flex; flex-direction:column; gap:12px; font-size:12px; line-height:1.5;">
                <div style="padding:10px; background:rgba(212, 168, 75,0.06); border-radius:6px; border:1px solid rgba(212, 168, 75,0.2);">
                    <strong style="color:#e2bc69;">What is Trailing Distribution Yield?</strong>
                    <p style="margin:4px 0 0 0; color:var(--text-secondary);">The total gross distributions paid per ETF unit over the preceding 12 months, divided by the fund's current market price on the JSE.</p>
                </div>
                <div>
                    <h5 style="margin:0 0 4px 0; color:var(--text-primary); font-size:12px; text-transform:uppercase;">Tax &amp; TFSA Treatment</h5>
                    <p style="margin:0; color:var(--text-muted);">In standard taxable accounts, South African dividends are subject to <strong>20% Dividends Withholding Tax (DWT)</strong> withheld at source. When held inside a <strong>Tax-Free Savings Account (TFSA)</strong>, this yield is 100% exempt from South African DWT and local income tax.</p>
                </div>
            </div>
        `;
    } else {
        const r1y = parseFloat(etf.r250 || 10.0);
        title = `${etf.ticker} &mdash; 1-Year Total Return (${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%)`;
        content = `
            <div style="display:flex; flex-direction:column; gap:12px; font-size:12px; line-height:1.5;">
                <div style="padding:10px; background:rgba(212, 168, 75,0.06); border-radius:6px; border:1px solid rgba(212, 168, 75,0.2);">
                    <strong style="color:var(--accent);">How 1-Year Return is Computed</strong>
                    <p style="margin:4px 0 0 0; color:var(--text-secondary);">Measures price change over the trailing 250 JSE trading sessions (approximately 365 calendar days), net of TER expense deductions.</p>
                </div>
            </div>
        `;
    }

    if (window.openHelpDrawerWithContent) {
        window.openHelpDrawerWithContent(title, content);
    }
};
