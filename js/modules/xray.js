/**
 * js/modules/xray.js
 * ANALYSE -> Portfolio X-Ray Module: Look-through exposure analysis,
 * aggregated underlying stock weights, sector & geographic breakdowns, and concentration alerts.
 */

import { state, saveCustomAllocations } from "../core/state.js";

const PREDEFINED_STRATEGIES = {
    aggressive: {
        name: "Aggressive Portfolio",
        allocations: { "STXWDM": 40, "STX40": 30, "SYG4IR": 15, "SYG500": 15 }
    },
    growth: {
        name: "Growth Portfolio",
        allocations: { "STXWDM": 35, "STX40": 30, "SYG500": 15, "STXDIV": 10, "GLD": 10 }
    },
    stable: {
        name: "Stable Portfolio",
        allocations: { "STXGVI": 25, "STXTRA": 25, "STXILB": 20, "STXGOV": 15, "STX40": 10, "GLD": 5 }
    },
    income: {
        name: "High Income Portfolio",
        allocations: { "STXDIV": 30, "STXILB": 25, "STXTRA": 25, "STXPRO": 20 }
    }
};

let activeXrayStrategy = "growth";

/**
 * Initializes the Portfolio X-Ray module
 */
export function initXrayModule() {
    renderXrayView();
}

/**
 * Sets the active portfolio for X-Ray
 */
export function setXrayPortfolio(strategyId) {
    activeXrayStrategy = strategyId;
    renderXrayView();
}

/**
 * Computes look-through holdings, asset classes, sectors and geos
 */
function computeLookThroughData(allocations) {
    const allEtfs = window.etfs || [];
    const holdingsMap = {}; // name -> { totalWeight, count, sources: [] }
    const sectorMap = { Financials: 0, Technology: 0, Resources: 0, Industrials: 0, "Consumer / Retail": 0, "Fixed Income / Debt": 0, Commodities: 0, Other: 0 };
    const geoMap = { "South Africa": 0, "United States": 0, "Europe / UK": 0, "Asia-Pacific": 0, "Other / Global": 0 };
    const assetClassMap = { "SA Equity": 0, "Global Equity": 0, "Fixed Income": 0, "Commodities": 0, "Real Estate": 0 };

    let totalAlloc = 0;
    Object.entries(allocations).forEach(([ticker, weight]) => {
        totalAlloc += weight;
        const etf = allEtfs.find(e => e.ticker === ticker);
        if (!etf) return;

        const w = weight / 100;
        const aClass = etf.assetClass || "SA Equity";
        assetClassMap[aClass] = (assetClassMap[aClass] || 0) + weight;

        // Sector estimation
        if (aClass === "SA Equity") {
            sectorMap.Financials += weight * 0.35;
            sectorMap.Resources += weight * 0.30;
            sectorMap.Industrials += weight * 0.18;
            sectorMap["Consumer / Retail"] += weight * 0.12;
            sectorMap.Other += weight * 0.05;

            geoMap["South Africa"] += weight * 0.92;
            geoMap["Other / Global"] += weight * 0.08;
        } else if (aClass === "Global Equity") {
            sectorMap.Technology += weight * 0.35;
            sectorMap.Financials += weight * 0.15;
            sectorMap["Consumer / Retail"] += weight * 0.18;
            sectorMap.Other += weight * 0.32;

            geoMap["United States"] += weight * 0.65;
            geoMap["Europe / UK"] += weight * 0.20;
            geoMap["Asia-Pacific"] += weight * 0.10;
            geoMap["Other / Global"] += weight * 0.05;
        } else if (aClass === "Fixed Income") {
            sectorMap["Fixed Income / Debt"] += weight;
            geoMap["South Africa"] += weight * 0.95;
            geoMap["Other / Global"] += weight * 0.05;
        } else if (aClass === "Commodities") {
            sectorMap.Commodities += weight;
            geoMap["Other / Global"] += weight;
        } else {
            sectorMap.Other += weight;
            geoMap["South Africa"] += weight * 0.8;
            geoMap["Other / Global"] += weight * 0.2;
        }

        // Holdings look-through
        const holdings = (etf.holdings && etf.holdings.length > 0)
            ? etf.holdings
            : [
                { name: `Top Holdings of ${ticker}`, weight: 60.0 },
                { name: `Secondary Holdings of ${ticker}`, weight: 40.0 }
            ];

        holdings.forEach(h => {
            const lookThroughWeight = w * parseFloat(h.weight);
            if (!holdingsMap[h.name]) {
                holdingsMap[h.name] = { totalWeight: 0, count: 0, sources: [] };
            }
            holdingsMap[h.name].totalWeight += lookThroughWeight;
            holdingsMap[h.name].count += 1;
            holdingsMap[h.name].sources.push({ ticker, etfWeight: parseFloat(h.weight), contrib: lookThroughWeight });
        });
    });

    const sortedHoldings = Object.entries(holdingsMap).map(([name, data]) => ({
        name,
        ...data
    })).sort((a, b) => b.totalWeight - a.totalWeight);

    return {
        totalAlloc,
        sortedHoldings,
        sectorMap,
        geoMap,
        assetClassMap
    };
}

/**
 * Renders the Portfolio X-Ray workspace
 */
export function renderXrayView() {
    const container = document.getElementById("xray-panel");
    if (!container) return;

    // Get current allocations
    let allocations = {};
    let portfolioTitle = "Custom Strategy Basket";

    if (activeXrayStrategy === "custom") {
        allocations = (state.customAllocations && Object.keys(state.customAllocations).length > 0)
            ? { ...state.customAllocations }
            : (PREDEFINED_STRATEGIES.growth.allocations);
        portfolioTitle = state.guestPortfolioName || "My Custom Builder Portfolio";
    } else if (PREDEFINED_STRATEGIES[activeXrayStrategy]) {
        allocations = { ...PREDEFINED_STRATEGIES[activeXrayStrategy].allocations };
        portfolioTitle = PREDEFINED_STRATEGIES[activeXrayStrategy].name;
    } else {
        allocations = { ...PREDEFINED_STRATEGIES.growth.allocations };
        portfolioTitle = PREDEFINED_STRATEGIES.growth.name;
    }

    const { totalAlloc, sortedHoldings, sectorMap, geoMap, assetClassMap } = computeLookThroughData(allocations);

    // Strategy Selector Tabs HTML
    const strategyTabsHtml = `
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'aggressive' ? 'active' : ''}" data-strategy="aggressive" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'aggressive' ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'aggressive' ? '#00f2fe' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'aggressive' ? '#00f2fe' : 'var(--text-secondary)'};">
                Aggressive
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'growth' ? 'active' : ''}" data-strategy="growth" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'growth' ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'growth' ? '#00f2fe' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'growth' ? '#00f2fe' : 'var(--text-secondary)'};">
                Growth (Balanced)
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'stable' ? 'active' : ''}" data-strategy="stable" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'stable' ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'stable' ? '#00f2fe' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'stable' ? '#00f2fe' : 'var(--text-secondary)'};">
                Stable (Defensive)
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'income' ? 'active' : ''}" data-strategy="income" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'income' ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'income' ? '#00f2fe' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'income' ? '#00f2fe' : 'var(--text-secondary)'};">
                Income &amp; Yield
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'custom' ? 'active' : ''}" data-strategy="custom" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'custom' ? 'rgba(0, 242, 254, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'custom' ? '#00f2fe' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'custom' ? '#00f2fe' : 'var(--text-secondary)'};">
                My Custom Builder Basket
            </button>
        </div>
    `;

    // Allocation Chips HTML
    const allocChipsHtml = Object.entries(allocations).map(([t, w]) => `
        <span class="badge" style="background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: #fff; font-size: 11px; font-weight: 700; padding: 4px 10px;">
            <strong style="color: #00f2fe;">${t}</strong>: ${w}%
        </span>
    `).join(" ");

    // Concentration Alerts
    const topHolding = sortedHoldings[0];
    const topSectorEntry = Object.entries(sectorMap).sort((a, b) => b[1] - a[1])[0];
    const topGeoEntry = Object.entries(geoMap).sort((a, b) => b[1] - a[1])[0];

    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="scan" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Portfolio Look-Through X-Ray</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Deconstruct your ETFs to reveal true underlying company holdings, geographic tilt, and sector exposures</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <button type="button" id="btn-xray-goto-builder" style="padding: 6px 12px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Edit in Custom Builder
                </button>
                <button type="button" id="btn-xray-goto-overlap" style="padding: 6px 12px; background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.3); color: #d8b4fe; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Check Overlap Matrix
                </button>
            </div>
        </div>

        <!-- Strategy Selector & Active Weights Bar -->
        <div style="padding: 14px 16px; background: rgba(0,0,0,0.25); border-radius: 10px; border: 1px solid var(--border-color); margin-bottom: 16px; display: flex; flex-direction: column; gap: 10px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Select Portfolio:</span>
                ${strategyTabsHtml}
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 8px;">
                <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Active ETF Allocations (${totalAlloc}%):</span>
                ${allocChipsHtml}
            </div>
        </div>

        <!-- Concentration Insights Banner -->
        <div class="glass-box" style="padding: 14px 16px; border-radius: 10px; margin-bottom: 16px; border-left: 3px solid #f59e0b; background: rgba(245, 158, 11, 0.03); display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px;">
            <div>
                <span style="font-size: 10px; font-weight: 700; color: #f59e0b; text-transform: uppercase; display: flex; align-items: center; gap: 4px;">
                    <i data-lucide="alert-triangle" style="width: 11px; height: 11px;"></i> Top Look-Through Asset
                </span>
                <div style="font-size: 13px; font-weight: 800; color: #fff; margin-top: 3px;">
                    ${topHolding ? topHolding.name : 'N/A'}
                </div>
                <div style="font-size: 10.5px; color: var(--text-secondary);">
                    Represents <strong>${topHolding ? topHolding.totalWeight.toFixed(1) : '0'}%</strong> of your total portfolio.
                </div>
            </div>

            <div>
                <span style="font-size: 10px; font-weight: 700; color: #00f2fe; text-transform: uppercase; display: flex; align-items: center; gap: 4px;">
                    <i data-lucide="layers" style="width: 11px; height: 11px;"></i> Primary Sector Tilt
                </span>
                <div style="font-size: 13px; font-weight: 800; color: #fff; margin-top: 3px;">
                    ${topSectorEntry ? topSectorEntry[0] : 'N/A'}
                </div>
                <div style="font-size: 10.5px; color: var(--text-secondary);">
                    Accounts for <strong>${topSectorEntry ? topSectorEntry[1].toFixed(1) : '0'}%</strong> look-through exposure.
                </div>
            </div>

            <div>
                <span style="font-size: 10px; font-weight: 700; color: #34d399; text-transform: uppercase; display: flex; align-items: center; gap: 4px;">
                    <i data-lucide="globe" style="width: 11px; height: 11px;"></i> Geographic Anchor
                </span>
                <div style="font-size: 13px; font-weight: 800; color: #fff; margin-top: 3px;">
                    ${topGeoEntry ? topGeoEntry[0] : 'N/A'}
                </div>
                <div style="font-size: 10.5px; color: var(--text-secondary);">
                    Represents <strong>${topGeoEntry ? topGeoEntry[1].toFixed(1) : '0'}%</strong> effective regional weight.
                </div>
            </div>
        </div>

        <!-- 3-Column Exposure Matrix (Asset Class, Sector, Geography) -->
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-bottom: 16px;">
            
            <!-- Look-Through Asset Class -->
            <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                <h4 style="margin: 0 0 12px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <i data-lucide="pie-chart" style="width: 12px; height: 12px;"></i> Look-Through Asset Class
                </h4>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    ${Object.entries(assetClassMap).filter(([, w]) => w > 0).map(([cls, w]) => `
                        <div style="display: flex; flex-direction: column; gap: 3px;">
                            <div style="display: flex; justify-content: space-between; font-size: 11px;">
                                <span style="font-weight: 600; color: var(--text-secondary);">${cls}</span>
                                <span style="font-weight: 700; color: #00f2fe;">${w.toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, w)}%; height: 100%; background: linear-gradient(90deg, #00f2fe, #4facfe); border-radius: 3px;"></div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>

            <!-- Look-Through Sectors -->
            <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                <h4 style="margin: 0 0 12px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Sector Breakdown
                </h4>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    ${Object.entries(sectorMap).filter(([, w]) => w > 0).map(([sec, w]) => `
                        <div style="display: flex; flex-direction: column; gap: 3px;">
                            <div style="display: flex; justify-content: space-between; font-size: 11px;">
                                <span style="font-weight: 600; color: var(--text-secondary);">${sec}</span>
                                <span style="font-weight: 700; color: #fff;">${w.toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, w)}%; height: 100%; background: linear-gradient(90deg, #a855f7, #ec4899); border-radius: 3px;"></div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>

            <!-- Look-Through Geography -->
            <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                <h4 style="margin: 0 0 12px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                    <i data-lucide="globe" style="width: 12px; height: 12px;"></i> Geographic Allocation
                </h4>
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    ${Object.entries(geoMap).filter(([, w]) => w > 0).map(([geo, w]) => `
                        <div style="display: flex; flex-direction: column; gap: 3px;">
                            <div style="display: flex; justify-content: space-between; font-size: 11px;">
                                <span style="font-weight: 600; color: var(--text-secondary);">${geo}</span>
                                <span style="font-weight: 700; color: #34d399;">${w.toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, w)}%; height: 100%; background: linear-gradient(90deg, #10b981, #34d399); border-radius: 3px;"></div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>

        </div>

        <!-- Top Aggregated Underlying Holdings Table -->
        <div class="glass-box" style="padding: 18px; border-radius: 10px; margin-bottom: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="list" style="width: 13px; height: 13px;"></i> Top Aggregated Look-Through Positions (∑ ETF Weight × Holding Weight)
                </h4>
                <span style="font-size: 10.5px; color: var(--text-muted);">Showing Top 15 Holdings</span>
            </div>

            <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 2px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th style="padding: 8px 10px;">Underlying Company</th>
                            <th style="padding: 8px 10px;">Look-Through Weight</th>
                            <th style="padding: 8px 10px;">Source ETFs</th>
                            <th style="padding: 8px 10px; text-align: right;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${sortedHoldings.slice(0, 15).map(h => `
                            <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                <td style="padding: 10px; font-weight: 700; color: #fff;">${h.name}</td>
                                <td style="padding: 10px; font-weight: 800; color: #00f2fe;">${h.totalWeight.toFixed(2)}%</td>
                                <td style="padding: 10px;">
                                    <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                                        ${h.sources.map(s => `<span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-secondary); font-size: 9.5px; border: 1px solid var(--border-color);">${s.ticker} (${s.contrib.toFixed(1)}%)</span>`).join("")}
                                    </div>
                                </td>
                                <td style="padding: 10px; text-align: right;">
                                    <button type="button" class="btn-xray-view-holding" data-holding="${h.name}" style="padding: 3px 8px; background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: var(--accent); border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;">
                                        Inspect
                                    </button>
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachXrayEventListeners();
}

function attachXrayEventListeners() {
    // Strategy Tabs
    document.querySelectorAll(".xray-strategy-tab").forEach(btn => {
        btn.addEventListener("click", () => {
            const strat = btn.dataset.strategy;
            setXrayPortfolio(strat);
        });
    });

    // Goto Builder
    const builderBtn = document.getElementById("btn-xray-goto-builder");
    if (builderBtn) {
        builderBtn.addEventListener("click", () => {
            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) builderTab.click();
        });
    }

    // Goto Overlap
    const overlapBtn = document.getElementById("btn-xray-goto-overlap");
    if (overlapBtn) {
        overlapBtn.addEventListener("click", () => {
            const overlapTab = document.querySelector('.nav-tab[data-tab="overlap"]');
            if (overlapTab) overlapTab.click();
        });
    }

    // Inspect Holding button
    document.querySelectorAll(".btn-xray-view-holding").forEach(btn => {
        btn.addEventListener("click", () => {
            const holding = btn.dataset.holding;
            alert(`Inspecting ${holding} look-through exposure across your active portfolio.`);
        });
    });
}

// Window registrations
window.renderXrayView = renderXrayView;
window.initXrayModule = initXrayModule;
window.setXrayPortfolio = setXrayPortfolio;
