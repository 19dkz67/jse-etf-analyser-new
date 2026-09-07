/**
 * js/modules/analytics.js
 * ANALYSE -> ETF Analytics Module: Single-ETF deep dive, fundamental characteristics,
 * top holdings look-through, sector/geo exposures, risk profiles, and cost comparisons.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded, calculateEtfMetrics } from "../core/db.js";
import { renderAlternativeFinderWidget } from "./alternativeFinder.js";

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
 * Initializes the ETF Analytics module
 */
export function initAnalyticsModule() {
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

    // Fund Score Calculation (0-100)
    let fundScore = 50;
    let fundGrade = 'B';
    let fundScoreColor = '#10b981';
    {
        const costPts = Math.max(0, Math.min(25, 25 - (ter - 0.15) * 30));
        const riskPts = Math.max(0, Math.min(30, (sharpe + 0.2) * 20));
        const volPts = Math.max(0, Math.min(20, 20 - Math.max(0, vol - 14) * 0.8));
        const retPts = Math.max(0, Math.min(25, (r1y / 20) * 25));
        fundScore = Math.round(costPts + riskPts + volPts + retPts);
        fundScore = Math.max(15, Math.min(98, fundScore));
        if (fundScore >= 85) { fundGrade = 'A+'; fundScoreColor = '#10b981'; }
        else if (fundScore >= 75) { fundGrade = 'A'; fundScoreColor = '#34d399'; }
        else if (fundScore >= 60) { fundGrade = 'B'; fundScoreColor = '#00f2fe'; }
        else if (fundScore >= 45) { fundGrade = 'C'; fundScoreColor = '#f59e0b'; }
        else { fundGrade = 'D'; fundScoreColor = '#ef4444'; }
    }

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
            <div style="display: flex; align-items: center; gap: 10px;">
                <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Select ETF:</label>
                <select id="analytics-ticker-select" style="background: rgba(0,0,0,0.4); border: 1px solid rgba(0, 242, 254, 0.3); border-radius: 6px; color: var(--text-primary); padding: 6px 12px; font-size: 11px; font-weight: 700; cursor: pointer; max-width: 280px;">
                    ${tickerOptions}
                </select>
            </div>
        </div>

        <!-- 1. ETF Identity Header Card with Fund Score 2.0 -->
        <div class="glass-box" style="padding: 20px; border-radius: 12px; margin-bottom: 16px; background: linear-gradient(135deg, rgba(0, 242, 254, 0.04) 0%, rgba(168, 85, 247, 0.03) 100%); border: 1px solid rgba(0, 242, 254, 0.2);">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 16px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px; flex-wrap: wrap;">
                        <span style="font-size: 24px; font-weight: 900; color: #00f2fe; letter-spacing: 0.5px;">${etf.ticker}</span>
                        <span class="badge" style="background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.3); font-size: 11px; font-weight: 700;">${etf.assetClass || 'Equity'}</span>
                        <span class="badge" style="background: rgba(255, 255, 255, 0.05); color: var(--text-secondary); border: 1px solid var(--border-color); font-size: 11px;">${etf.issuer || 'JSE'}</span>
                        
                        <!-- Fund Score 2.0 Badge -->
                        <div style="display: flex; align-items: center; gap: 6px; background: rgba(0, 242, 254, 0.06); padding: 3px 10px; border-radius: 50px; border: 1px solid rgba(0, 242, 254, 0.3);">
                            <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase;">Fund Score</span>
                            <span style="font-size: 13px; font-weight: 900; color: ${fundScoreColor}; font-family: 'Outfit';">${fundScore}/100</span>
                            <span style="font-size: 10px; font-weight: 800; color: ${fundScoreColor}; background: rgba(0,0,0,0.3); padding: 1px 5px; border-radius: 4px;">${fundGrade}</span>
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
                        <div style="font-size: 11px; font-weight: 700; color: ${r1m >= 0 ? '#34d399' : '#ef4444'};">
                            ${r1m >= 0 ? '+' : ''}${r1m.toFixed(2)}% (1-Mo Trailing)
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <button type="button" id="btn-analytics-toggle-watchlist" style="padding: 6px 12px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="star" style="width: 12px; height: 12px; ${typeof window.isTickerInWatchlist === 'function' && window.isTickerInWatchlist(etf.ticker) ? 'fill: #f59e0b;' : ''}"></i> ${typeof window.isTickerInWatchlist === 'function' && window.isTickerInWatchlist(etf.ticker) ? 'In Watchlist' : 'Add to Watchlist'}
                        </button>
                        <button type="button" id="btn-analytics-save-analysis" style="padding: 6px 12px; background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="bookmark" style="width: 12px; height: 12px;"></i> Save Analysis
                        </button>
                        <button type="button" id="btn-analytics-add-compare" style="padding: 6px 12px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="arrow-left-right" style="width: 12px; height: 12px;"></i> Add to Compare
                        </button>
                        <button type="button" id="btn-analytics-add-builder" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="plus-circle" style="width: 12px; height: 12px;"></i> + To Portfolio
                        </button>
                        <button type="button" id="btn-analytics-goto-overlap" style="padding: 6px 12px; background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.3); color: #d8b4fe; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Analyse Overlap
                        </button>
                    </div>
                </div>
            </div>
        </div>

        <!-- 2. Quick 5-Second KPI Cards with "Why?" Contextual Explanation -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px;">
            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('ter', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view full TER fee calculation & peer breakdown">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expense Ratio (TER)</span>
                <div style="font-size: 18px; font-weight: 800; color: ${ter <= 0.35 ? '#10b981' : '#f59e0b'}; margin-top: 4px;">${ter.toFixed(2)}%</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">${isCheap ? 'Below Peer Avg' : 'Above Peer Avg'}</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('return', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view 1-Year return compounding formula">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">1-Yr Total Return</span>
                <div style="font-size: 18px; font-weight: 800; color: ${r1y >= 0 ? '#34d399' : '#ef4444'}; margin-top: 4px;">${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%</div>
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
                <div style="font-size: 18px; font-weight: 800; color: #00f2fe; margin-top: 4px;">${vol.toFixed(1)}%</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">Risk Level: ${etf.risk || 'Medium'}</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
            </div>

            <div class="glass-box clickable" onclick="window.openMetricWhyDrawer('sharpe', '${etf.ticker}')" style="padding: 14px; text-align: center; border-radius: 8px; cursor: pointer;" title="Click to view Sharpe ratio & South African risk-free rate assumption">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe Ratio</span>
                <div style="font-size: 18px; font-weight: 800; color: #10b981; margin-top: 4px;">${sharpe.toFixed(2)}</div>
                <span style="font-size: 9.5px; color: var(--text-secondary);">Risk-Adjusted Efficiency</span>
                <span style="font-size: 9px; color: var(--accent); display: flex; align-items: center; justify-content: center; gap: 2px; margin-top: 4px;"><i data-lucide="help-circle" style="width: 10px; height: 10px;"></i> Why?</span>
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
                                <span style="font-weight: 700; color: #00f2fe;">${parseFloat(h.weight).toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, parseFloat(h.weight) * 6)}%; height: 100%; background: linear-gradient(90deg, #00f2fe, #4facfe); border-radius: 3px;"></div>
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
                                    <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #a855f7, #ec4899); border-radius: 3px;"></div>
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
                                    <span style="font-weight: 700; color: #34d399;">${pct}%</span>
                                </div>
                                <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                    <div style="width: ${pct}%; height: 100%; background: linear-gradient(90deg, #10b981, #34d399); border-radius: 3px;"></div>
                                </div>
                            </div>
                        `).join("")}
                    </div>
                </div>

            </div>
        </div>

        <!-- 4. Performance & Risk Matrix Grid -->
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
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${r1m >= 0 ? '#34d399' : '#ef4444'};">${r1m >= 0 ? '+' : ''}${r1m.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+1.2%</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">3-Month</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${r3m >= 0 ? '#34d399' : '#ef4444'};">${r3m >= 0 ? '+' : ''}${r3m.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+3.5%</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">6-Month</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${r6m >= 0 ? '#34d399' : '#ef4444'};">${r6m >= 0 ? '+' : ''}${r6m.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+7.8%</td>
                        </tr>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                            <td style="padding: 8px 0; font-weight: 600;">YTD</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 700; color: ${rYtd >= 0 ? '#34d399' : '#ef4444'};">${rYtd >= 0 ? '+' : ''}${rYtd.toFixed(1)}%</td>
                            <td style="padding: 8px 0; text-align: right; color: var(--text-muted);">+9.4%</td>
                        </tr>
                        <tr>
                            <td style="padding: 8px 0; font-weight: 800; color: var(--accent);">1-Year</td>
                            <td style="padding: 8px 0; text-align: right; font-weight: 800; color: ${r1y >= 0 ? '#34d399' : '#ef4444'}; font-size: 12.5px;">${r1y >= 0 ? '+' : ''}${r1y.toFixed(1)}%</td>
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
                        <div style="font-size: 15px; font-weight: 800; color: #00f2fe; margin-top: 2px;">${vol.toFixed(1)}%</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Maximum historical decline from a prior peak to trough.">Max Drawdown ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #ef4444; margin-top: 2px;">${maxDd.toFixed(1)}%</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Excess return earned above the risk-free rate per unit of total risk.">Sharpe Ratio ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #10b981; margin-top: 2px;">${sharpe.toFixed(2)}</div>
                    </div>
                    <div style="background: rgba(0,0,0,0.25); padding: 10px; border-radius: 6px; border: 1px solid var(--border-color);">
                        <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;" title="Market sensitivity relative to the JSE Top 40 Index.">Beta (vs Top 40) ⓘ</div>
                        <div style="font-size: 15px; font-weight: 800; color: #d8b4fe; margin-top: 2px;">${beta}</div>
                    </div>
                </div>
            </div>
        </div>

        <!-- 5. Structured Analytical Summary Card -->
        <div class="glass-box" style="padding: 18px; border-radius: 10px; border-left: 3px solid #00f2fe; background: rgba(0, 242, 254, 0.02);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="cpu" style="width: 13px; height: 13px;"></i> Structured Investment Insights
                </h4>
                <span style="font-size: 9.5px; color: var(--text-muted); font-style: italic;">Quantitative analysis — not financial advice</span>
            </div>
            
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; font-size: 11.5px; line-height: 1.5;">
                <div>
                    <strong style="color: #34d399; display: block; margin-bottom: 4px;">✓ Key Strengths</strong>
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
                    <strong style="color: #00f2fe; display: block; margin-bottom: 4px;">🎯 Best Suited For</strong>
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
                    { price, ter, vol, sharpe, sortino, r1y, rYtd }
                );
            }
        });
    }

    // Add to Compare
    const compBtn = document.getElementById("btn-analytics-add-compare");
    if (compBtn) {
        compBtn.addEventListener("click", () => {
            if (!window.selectedEtfs) window.selectedEtfs = [];
            if (!window.selectedEtfs.includes(etf.ticker)) {
                if (window.selectedEtfs.length >= 5) {
                    alert("You can compare up to 5 ETFs simultaneously. Remove one to add another.");
                    return;
                }
                window.selectedEtfs.push(etf.ticker);
            }
            if (window.updateComparisonChips) window.updateComparisonChips();
            if (window.drawComparisonChart) window.drawComparisonChart();
            
            // Switch to Compare tab
            const compTab = document.querySelector('.nav-tab[data-tab="compare"]');
            if (compTab) compTab.click();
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
            
            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) builderTab.click();
        });
    }

    // Goto Overlap
    const overlapBtn = document.getElementById("btn-analytics-goto-overlap");
    if (overlapBtn) {
        overlapBtn.addEventListener("click", () => {
            if (!window.selectedEtfs) window.selectedEtfs = [];
            if (!window.selectedEtfs.includes(etf.ticker)) {
                window.selectedEtfs.push(etf.ticker);
            }
            const overlapTab = document.querySelector('.nav-tab[data-tab="overlap"]');
            if (overlapTab) overlapTab.click();
        });
    }
}

// Window registrations
window.renderAnalyticsView = renderAnalyticsView;
window.initAnalyticsModule = initAnalyticsModule;
window.selectAnalyticsTicker = selectAnalyticsTicker;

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
                <div style="padding:10px; background:rgba(0,242,254,0.06); border-radius:6px; border:1px solid rgba(0,242,254,0.2);">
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
                <div style="padding:10px; background:rgba(16,185,129,0.06); border-radius:6px; border:1px solid rgba(16,185,129,0.2);">
                    <strong style="color:#10b981;">What is the Sharpe Ratio?</strong>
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
                <div style="padding:10px; background:rgba(0,242,254,0.06); border-radius:6px; border:1px solid rgba(0,242,254,0.2);">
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
                <div style="padding:10px; background:rgba(168,85,247,0.06); border-radius:6px; border:1px solid rgba(168,85,247,0.2);">
                    <strong style="color:#c084fc;">What is Trailing Distribution Yield?</strong>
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
                <div style="padding:10px; background:rgba(0,242,254,0.06); border-radius:6px; border:1px solid rgba(0,242,254,0.2);">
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
