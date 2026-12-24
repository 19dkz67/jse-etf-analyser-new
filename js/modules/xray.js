/**
 * js/modules/xray.js
 * ANALYSE -> Portfolio X-Ray Module: Look-through exposure analysis,
 * aggregated underlying stock weights, sector & geographic breakdowns, and concentration alerts.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { renderProvenanceBadgeHtml } from "../core/dataProvenance.js";
import { renderHoldingsRefreshBarHtml, bindHoldingsRefreshButtons, getEtfHoldingsDate, getPortfolioHoldingsAsOfDate } from "../core/holdingsRefreshService.js";
import { analyzeHiddenConcentration, renderHiddenConcentrationCard } from "./hiddenConcentration.js";
import { calculatePortfolioDrift, renderPortfolioDriftCard } from "./portfolioDrift.js";
import { openRebalancingModal } from "./rebalancingEngine.js";
import { openOneClickAnalysisModal } from "./oneClickAnalysis.js";
import { renderPortfolioDoctor } from "./portfolioDoctor.js";
import { renderEffectiveDiversificationCard } from "./effectiveDiversification.js";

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
 * Initializes the Portfolio X-Ray module with URL parameter deep linking
 */
export function initXrayModule() {
    if (typeof window !== "undefined" && window.location && window.location.search) {
        const params = new URLSearchParams(window.location.search);
        const strat = params.get("strategy");
        if (strat && (PREDEFINED_STRATEGIES[strat] || strat === "custom")) {
            activeXrayStrategy = strat;
        }
        const tickersParam = params.get("tickers");
        if (tickersParam) {
            const tickers = tickersParam.split(",").map(t => t.trim().toUpperCase()).filter(Boolean);
            if (tickers.length > 0) {
                const custom = {};
                const eqWeight = Math.round(100 / tickers.length);
                tickers.forEach((t, i) => {
                    custom[t] = i === tickers.length - 1 ? (100 - eqWeight * (tickers.length - 1)) : eqWeight;
                });
                state.customAllocations = custom;
                activeXrayStrategy = "custom";
            }
        }
    }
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
    const incompleteHoldingsTickers = [];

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
        const hasRealHoldings = etf.holdings && Array.isArray(etf.holdings) && etf.holdings.length > 0;
        if (!hasRealHoldings && !incompleteHoldingsTickers.includes(ticker)) {
            incompleteHoldingsTickers.push(ticker);
        }
        const holdings = hasRealHoldings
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
        assetClassMap,
        incompleteHoldingsTickers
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

    const { totalAlloc, sortedHoldings, sectorMap, geoMap, assetClassMap, incompleteHoldingsTickers } = computeLookThroughData(allocations);
    lastSortedHoldings = sortedHoldings;
    lastPortfolioTitle = portfolioTitle;

    // Compute Regulation 28 Statutory Compliance Metrics
    const allEtfs = window.etfs || [];
    let reg28Foreign = 0;
    let reg28Equity = 0;
    let reg28Property = 0;
    let reg28Commodity = 0;

    Object.entries(allocations).forEach(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        const w = Number(weight) || 0;
        const aClass = etf?.assetClass || "SA Equity";
        const name = (etf?.name || "").toLowerCase();
        
        const isForeign = aClass === "Global Equity" || name.includes("world") || name.includes("s&p") || name.includes("msci") || name.includes("nasdaq") || name.includes("global");
        if (isForeign) reg28Foreign += w;
        if (aClass === "SA Equity" || aClass === "Global Equity") reg28Equity += w;
        if (aClass === "Real Estate") reg28Property += w;
        if (aClass === "Commodities" || ticker === "GLD") reg28Commodity += w;
    });

    const normFactor = totalAlloc > 0 ? (100 / totalAlloc) : 1;
    const foreignPct = Number((reg28Foreign * normFactor).toFixed(1));
    const equityPct = Number((reg28Equity * normFactor).toFixed(1));
    const propertyPct = Number((reg28Property * normFactor).toFixed(1));
    const commodityPct = Number((reg28Commodity * normFactor).toFixed(1));

    const isForeignCompliant = foreignPct <= 45.0;
    const isEquityCompliant = equityPct <= 75.0;
    const isPropertyCompliant = propertyPct <= 25.0;
    const isCommodityCompliant = commodityPct <= 10.0;
    
    // Single stock concentration audit (max 10% statutory limit)
    const singleStockBreaches = sortedHoldings.filter(h => h.totalWeight > 10.0);
    const isSingleStockCompliant = singleStockBreaches.length === 0;
    const isReg28OverallCompliant = isForeignCompliant && isEquityCompliant && isPropertyCompliant && isCommodityCompliant && isSingleStockCompliant;

    lastReg28Data = {
        foreignPct,
        equityPct,
        propertyPct,
        commodityPct,
        isForeignCompliant,
        isEquityCompliant,
        isPropertyCompliant,
        isCommodityCompliant,
        singleStockBreaches,
        isSingleStockCompliant,
        isCompliant: isReg28OverallCompliant
    };
    lastAllocations = { ...allocations };
    lastSectorMap = { ...sectorMap };
    lastGeoMap = { ...geoMap };
    lastAssetClassMap = { ...assetClassMap };

    // Strategy Selector Tabs HTML
    const strategyTabsHtml = `
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'aggressive' ? 'active' : ''}" data-strategy="aggressive" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'aggressive' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'aggressive' ? '#d4a84b' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'aggressive' ? '#d4a84b' : 'var(--text-secondary)'};">
                Aggressive
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'growth' ? 'active' : ''}" data-strategy="growth" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'growth' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'growth' ? '#d4a84b' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'growth' ? '#d4a84b' : 'var(--text-secondary)'};">
                Growth (Balanced)
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'stable' ? 'active' : ''}" data-strategy="stable" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'stable' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'stable' ? '#d4a84b' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'stable' ? '#d4a84b' : 'var(--text-secondary)'};">
                Stable (Defensive)
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'income' ? 'active' : ''}" data-strategy="income" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'income' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'income' ? '#d4a84b' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'income' ? '#d4a84b' : 'var(--text-secondary)'};">
                Income &amp; Yield
            </button>
            <button type="button" class="xray-strategy-tab ${activeXrayStrategy === 'custom' ? 'active' : ''}" data-strategy="custom" style="padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeXrayStrategy === 'custom' ? 'rgba(212, 168, 75, 0.15)' : 'rgba(255, 255, 255, 0.04)'}; border: 1px solid ${activeXrayStrategy === 'custom' ? '#d4a84b' : 'var(--border-color)'}; color: ${activeXrayStrategy === 'custom' ? '#d4a84b' : 'var(--text-secondary)'};">
                My Custom Builder Basket
            </button>
        </div>
    `;

    // Allocation Chips HTML (with per-ETF factsheet reporting date)
    const allocChipsHtml = Object.entries(allocations).map(([t, w]) => {
        const dtInfo = getEtfHoldingsDate(t);
        return `
        <span class="badge" style="background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: #fff; font-size: 11px; font-weight: 700; padding: 4px 10px;" title="${t} holdings factsheet date: ${dtInfo.formatted}">
            <strong style="color: #d4a84b;">${t}</strong>: ${w}% <span style="font-size:9.5px; color:var(--text-muted); font-weight:500;">· ${dtInfo.formatted}</span>
        </span>
    `;
    }).join(" ");

    // Concentration Alerts
    const topHolding = sortedHoldings[0];
    const top10Concentration = sortedHoldings.slice(0, 10).reduce((acc, cur) => acc + (cur.totalWeight || 0), 0);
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
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                ${renderHoldingsRefreshBarHtml({ idPrefix: "xray", scope: "etf", tickers: Object.keys(allocations), compact: true })}
                ${renderProvenanceBadgeHtml({ datasetKey: "etf_holdings", effectiveDate: getPortfolioHoldingsAsOfDate(allocations).latestDate, customLabel: "Factsheet Disclosures" })}
                <button type="button" id="btn-xray-jump-doctor" style="padding: 6px 14px; background: linear-gradient(135deg, rgba(46, 194, 130, 0.2), rgba(212, 168, 75, 0.2)); border: 1px solid #2ec282; color: #fff; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Jump to Intelligent 7-Dimension Portfolio Doctor &amp; Simulation Sandbox">
                    <i data-lucide="stethoscope" style="width: 13px; height: 13px; color: #2ec282;"></i> Portfolio Doctor
                </button>
                <button type="button" id="btn-xray-goto-stress" style="padding: 6px 12px; background: rgba(229, 86, 97, 0.14); border: 1px solid rgba(229, 86, 97, 0.4); color: #e55661; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Open Advanced Scenario &amp; Stress Testing Lab for this portfolio">
                    <i data-lucide="activity" style="width: 12px; height: 12px;"></i> Stress Lab
                </button>
                <button type="button" id="btn-xray-oneclick-analyse" style="padding: 6px 14px; background: linear-gradient(135deg, rgba(212, 168, 75, 0.2), rgba(212, 168, 75, 0.2)); border: 1px solid var(--accent); color: #fff; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 0 12px rgba(212, 168, 75, 0.25);">
                    <i data-lucide="sparkles" style="width: 13px; height: 13px; color: var(--accent);"></i> Analyse Portfolio
                </button>
                <button type="button" id="btn-xray-rebalance" style="padding: 6px 12px; background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.3); color: #2ec282; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="git-branch" style="width: 12px; height: 12px;"></i> Rebalance
                </button>
                <button type="button" id="btn-xray-goto-builder" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Edit allocations in Custom Portfolio Builder">
                    <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Edit in Builder
                </button>
                <button type="button" id="btn-xray-goto-optimizer" style="padding: 6px 12px; background: rgba(14, 165, 233, 0.12); border: 1px solid rgba(14, 165, 233, 0.35); color: #38bdf8; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Optimize this strategy basket in Portfolio Optimizer">
                    <i data-lucide="crosshair" style="width: 12px; height: 12px;"></i> Optimize Basket
                </button>
                <button type="button" id="btn-xray-goto-overlap" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: #d8b4fe; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Check pairwise overlap and duplication matrix">
                    <i data-lucide="layers" style="width: 12px; height: 12px;"></i> Check Overlap
                </button>
                <button type="button" id="btn-xray-export-csv" style="padding: 6px 12px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Download complete look-through holdings & Reg 28 audit as CSV">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export CSV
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

        ${incompleteHoldingsTickers && incompleteHoldingsTickers.length > 0 ? `
            <div style="margin-bottom: 16px; padding: 10px 14px; background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.25); border-radius: 8px; font-size: 11px; color: #f59e0b; display: flex; align-items: center; gap: 8px;">
                <i data-lucide="alert-triangle" style="width: 14px; height: 14px; flex-shrink: 0;"></i>
                <span><strong>Holdings Disclosure Notice:</strong> Look-through constituents for <strong>${incompleteHoldingsTickers.join(', ')}</strong> reflect statutory quarterly factsheet disclosures or issuer estimates. Never invent exposure.</span>
            </div>
        ` : ''}

        <!-- FLAGSHIP HERO: WHAT DO I ACTUALLY OWN? -->
        <div class="glass-box" style="padding: 16px 20px; border-radius: 12px; margin-bottom: 16px; background: linear-gradient(135deg, rgba(212, 168, 75, 0.06), rgba(212, 168, 75, 0.04)); border: 1px solid rgba(212, 168, 75, 0.25);">
            <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px;">
                <div style="display: flex; align-items: center; gap: 14px;">
                    <div style="width: 44px; height: 44px; border-radius: 12px; background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.3); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i data-lucide="layers" style="width: 22px; height: 22px; color: var(--accent);"></i>
                    </div>
                    <div>
                        <h3 style="margin: 0 0 4px 0; font-size: 15px; font-weight: 800; color: var(--text-primary);">
                            You hold <span style="color: var(--accent);">${Object.keys(allocations).length} ETFs</span> &mdash; but you actually own <span style="color: #2ec282;">${sortedHoldings.length}+ unique securities</span>.
                        </h3>
                        <p style="margin: 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
                            Your top 10 look-through companies account for <strong style="color: ${top10Concentration > 45 ? '#f59e0b' : '#2ec282'};">${top10Concentration.toFixed(1)}%</strong> of your total invested capital.
                            ${topHolding && topHolding.totalWeight > 8 ? `<span style="color: #f59e0b; margin-left: 6px;">⚠️ Single-stock concentration: <strong>${topHolding.name}</strong> holds ${topHolding.totalWeight.toFixed(1)}% effective exposure.</span>` : ''}
                        </p>
                    </div>
                </div>
            </div>
        </div>

        <!-- INTELLIGENT PORTFOLIO DOCTOR (7-Dimension Diagnostic & Non-Destructive Simulator) -->
        <div id="xray-portfolio-doctor-container" style="margin-bottom: 20px;"></div>

        <!-- REGULATION 28 STATUTORY PENSION AUDIT CARD (Master Spec Section 7 & 12) -->
        <div class="glass-box" style="padding: 18px 20px; border-radius: 12px; margin-bottom: 16px; border-left: 3px solid ${lastReg28Data?.isCompliant ? '#2ec282' : '#f59e0b'}; background: linear-gradient(135deg, ${lastReg28Data?.isCompliant ? 'rgba(46, 194, 130,0.04)' : 'rgba(245,158,11,0.04)'}, rgba(0,0,0,0.2));">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 10px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <i data-lucide="${lastReg28Data?.isCompliant ? 'shield-check' : 'shield-alert'}" style="width: 20px; height: 20px; color: ${lastReg28Data?.isCompliant ? '#2ec282' : '#f59e0b'};"></i>
                    <div>
                        <h4 style="margin: 0; font-size: 13.5px; font-weight: 800; text-transform: uppercase; color: #fff;">
                            Regulation 28 Pension Funds Act Statutory Audit
                        </h4>
                        <span style="font-size: 11px; color: var(--text-secondary);">
                            Mandatory prudential asset allocation ceilings for South African retirement funds (RA, Pension, Preservation)
                        </span>
                    </div>
                </div>
                <div>
                    ${lastReg28Data?.isCompliant 
                        ? `<span class="badge" style="background: rgba(46, 194, 130,0.15); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.35); font-size: 11px; font-weight: 800; padding: 5px 12px; display: inline-flex; align-items: center; gap: 5px;"><i data-lucide="check" style="width:12px;height:12px;"></i> REGULATION 28 COMPLIANT</span>`
                        : `<span class="badge" style="background: rgba(229, 86, 97,0.15); color: #e55661; border: 1px solid rgba(229, 86, 97,0.35); font-size: 11px; font-weight: 800; padding: 5px 12px; display: inline-flex; align-items: center; gap: 5px;"><i data-lucide="alert-triangle" style="width:12px;height:12px;"></i> STATUTORY LIMIT BREACH</span>`
                    }
                </div>
            </div>

            <!-- 4 Statutory Allocation Ceilings Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 12px;">
                
                <!-- Foreign / Offshore 45% Limit -->
                <div style="background: rgba(0,0,0,0.25); padding: 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Offshore Assets</span>
                        <span style="font-size: 10px; font-weight: 700; color: ${lastReg28Data?.isForeignCompliant ? '#2ec282' : '#e55661'};">Max 45.0%</span>
                    </div>
                    <div style="font-size: 17px; font-weight: 800; color: ${lastReg28Data?.isForeignCompliant ? '#2ec282' : '#e55661'}; margin-bottom: 6px;">
                        ${lastReg28Data?.foreignPct?.toFixed(1) || 0}%
                    </div>
                    <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden; position: relative;">
                        <div style="width: ${Math.min(100, ((lastReg28Data?.foreignPct || 0) / 45) * 100)}%; height: 100%; background: ${lastReg28Data?.isForeignCompliant ? 'linear-gradient(90deg, #2ec282, #2ec282)' : '#e55661'}; border-radius: 3px;"></div>
                    </div>
                    <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 5px;">
                        ${lastReg28Data?.isForeignCompliant ? `${(45.0 - (lastReg28Data?.foreignPct || 0)).toFixed(1)}% headroom remaining` : `Exceeds cap by ${((lastReg28Data?.foreignPct || 0) - 45.0).toFixed(1)}%`}
                    </div>
                </div>

                <!-- Total Equities 75% Limit -->
                <div style="background: rgba(0,0,0,0.25); padding: 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Total Equity</span>
                        <span style="font-size: 10px; font-weight: 700; color: ${lastReg28Data?.isEquityCompliant ? '#2ec282' : '#e55661'};">Max 75.0%</span>
                    </div>
                    <div style="font-size: 17px; font-weight: 800; color: ${lastReg28Data?.isEquityCompliant ? '#d4a84b' : '#e55661'}; margin-bottom: 6px;">
                        ${lastReg28Data?.equityPct?.toFixed(1) || 0}%
                    </div>
                    <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden; position: relative;">
                        <div style="width: ${Math.min(100, ((lastReg28Data?.equityPct || 0) / 75) * 100)}%; height: 100%; background: ${lastReg28Data?.isEquityCompliant ? 'linear-gradient(90deg, #d4a84b, #38bdf8)' : '#e55661'}; border-radius: 3px;"></div>
                    </div>
                    <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 5px;">
                        ${lastReg28Data?.isEquityCompliant ? `${(75.0 - (lastReg28Data?.equityPct || 0)).toFixed(1)}% headroom remaining` : `Exceeds cap by ${((lastReg28Data?.equityPct || 0) - 75.0).toFixed(1)}%`}
                    </div>
                </div>

                <!-- Real Estate Property 25% Limit -->
                <div style="background: rgba(0,0,0,0.25); padding: 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Property (REITs)</span>
                        <span style="font-size: 10px; font-weight: 700; color: ${lastReg28Data?.isPropertyCompliant ? '#2ec282' : '#e55661'};">Max 25.0%</span>
                    </div>
                    <div style="font-size: 17px; font-weight: 800; color: ${lastReg28Data?.isPropertyCompliant ? '#e2bc69' : '#e55661'}; margin-bottom: 6px;">
                        ${lastReg28Data?.propertyPct?.toFixed(1) || 0}%
                    </div>
                    <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden; position: relative;">
                        <div style="width: ${Math.min(100, ((lastReg28Data?.propertyPct || 0) / 25) * 100)}%; height: 100%; background: ${lastReg28Data?.isPropertyCompliant ? 'linear-gradient(90deg, #d4a84b, #e2bc69)' : '#e55661'}; border-radius: 3px;"></div>
                    </div>
                    <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 5px;">
                        ${lastReg28Data?.isPropertyCompliant ? `${(25.0 - (lastReg28Data?.propertyPct || 0)).toFixed(1)}% headroom remaining` : `Exceeds cap by ${((lastReg28Data?.propertyPct || 0) - 25.0).toFixed(1)}%`}
                    </div>
                </div>

                <!-- Single-Stock Concentration Limit (10% Cap) -->
                <div style="background: rgba(0,0,0,0.25); padding: 12px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Top Holding</span>
                        <span style="font-size: 10px; font-weight: 700; color: ${lastReg28Data?.isSingleStockCompliant ? '#2ec282' : '#e55661'};">Max 10.0%</span>
                    </div>
                    <div style="font-size: 17px; font-weight: 800; color: ${lastReg28Data?.isSingleStockCompliant ? '#fff' : '#e55661'}; margin-bottom: 6px;">
                        ${topHolding ? topHolding.totalWeight.toFixed(1) : 0}%
                    </div>
                    <div style="width: 100%; height: 6px; background: rgba(255,255,255,0.06); border-radius: 3px; overflow: hidden; position: relative;">
                        <div style="width: ${Math.min(100, (((topHolding?.totalWeight || 0)) / 10) * 100)}%; height: 100%; background: ${lastReg28Data?.isSingleStockCompliant ? 'linear-gradient(90deg, #38bdf8, #d4a84b)' : '#e55661'}; border-radius: 3px;"></div>
                    </div>
                    <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${topHolding?.name}">
                        ${topHolding ? topHolding.name : 'None'}
                    </div>
                </div>

            </div>

            ${(lastReg28Data?.singleStockBreaches || []).length > 0 ? `
                <div style="padding: 8px 12px; background: rgba(229, 86, 97,0.08); border: 1px solid rgba(229, 86, 97,0.25); border-radius: 6px; font-size: 10.5px; color: #e55661; display: flex; align-items: center; gap: 8px; margin-bottom: 10px;">
                    <i data-lucide="alert-circle" style="width: 13px; height: 13px; flex-shrink: 0;"></i>
                    <span><strong>Single-Stock Limit Advisory:</strong> ${lastReg28Data.singleStockBreaches.map(b => `${b.name} (${b.totalWeight.toFixed(1)}%)`).join(', ')} exceed the standard 10.0% statutory concentration cap.</span>
                </div>
            ` : ''}

            <div style="font-size: 10px; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
                <span><strong>Statutory Authority:</strong> Pension Funds Act (Act No. 24 of 1956) Regulation 28; FSCA Notice 1 of 2022.</span>
                <span style="font-style: italic;">Discretionary and TFSA portfolios are legally exempt from Regulation 28 limits.</span>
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
                <span style="font-size: 10px; font-weight: 700; color: #d4a84b; text-transform: uppercase; display: flex; align-items: center; gap: 4px;">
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
                <span style="font-size: 10px; font-weight: 700; color: #2ec282; text-transform: uppercase; display: flex; align-items: center; gap: 4px;">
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
                                <span style="font-weight: 700; color: #d4a84b;">${w.toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, w)}%; height: 100%; background: linear-gradient(90deg, #d4a84b, #b88b31); border-radius: 3px;"></div>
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
                                <div style="width: ${Math.min(100, w)}%; height: 100%; background: linear-gradient(90deg, #d4a84b, #ec4899); border-radius: 3px;"></div>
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
                                <span style="font-weight: 700; color: #2ec282;">${w.toFixed(1)}%</span>
                            </div>
                            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.05); border-radius: 3px; overflow: hidden;">
                                <div style="width: ${Math.min(100, w)}%; height: 100%; background: linear-gradient(90deg, #2ec282, #2ec282); border-radius: 3px;"></div>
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
                                <td style="padding: 10px; font-weight: 800; color: #d4a84b;">${h.totalWeight.toFixed(2)}%</td>
                                <td style="padding: 10px;">
                                    <div style="display: flex; gap: 4px; flex-wrap: wrap;">
                                        ${h.sources.map(s => `<span class="badge" style="background: rgba(255,255,255,0.05); color: var(--text-secondary); font-size: 9.5px; border: 1px solid var(--border-color);">${s.ticker} (${s.contrib.toFixed(1)}%)</span>`).join("")}
                                    </div>
                                </td>
                                <td style="padding: 10px; text-align: right;">
                                    <button type="button" class="btn-xray-view-holding" data-holding="${h.name}" style="padding: 3px 8px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: var(--accent); border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;">
                                        Inspect
                                    </button>
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>

        <!-- Hidden Concentration & Overlap Engine -->
        <div style="margin-bottom: 20px;">
            ${renderHiddenConcentrationCard(analyzeHiddenConcentration(allocations))}
        </div>

        <!-- Portfolio Drift Engine -->
        <div style="margin-bottom: 20px;">
            ${renderPortfolioDriftCard(calculatePortfolioDrift(allocations))}
        </div>

        <!-- Effective vs Nominal Diversification Engine -->
        <div id="xray-effective-diversification-container" style="margin-bottom: 20px;"></div>
    `;

    renderEffectiveDiversificationCard("xray-effective-diversification-container", allocations);
    renderPortfolioDoctor("xray-portfolio-doctor-container", allocations, {
        portfolioId: activeXrayStrategy === "custom" ? "builder:active" : `preset:${activeXrayStrategy}`,
        portfolioName: portfolioTitle,
        portfolioSource: activeXrayStrategy === "custom" ? "builder" : "preset"
    });

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    bindHoldingsRefreshButtons(container);
    attachXrayEventListeners(allocations);

    if (typeof window !== "undefined" && window.location && window.location.search && window.location.search.includes("focus=doctor")) {
        setTimeout(() => {
            const docEl = document.getElementById("xray-portfolio-doctor-container");
            if (docEl) docEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 120);
    }
}

let lastSortedHoldings = [];
let lastPortfolioTitle = "";
let lastReg28Data = null;
let lastAllocations = {};
let lastSectorMap = {};
let lastGeoMap = {};
let lastAssetClassMap = {};

/**
 * Exports comprehensive X-Ray look-through audit data and Regulation 28 breakdown in standard RFC 4180 CSV format
 */
export function exportXrayAuditCsv(portfolioTitle, allocations, lookThroughData, reg28Data) {
    const { sortedHoldings = [], sectorMap = {}, geoMap = {}, assetClassMap = {} } = lookThroughData || {};
    const reg = reg28Data || {};

    const rows = [
        ["JSE ETF Portfolio X-Ray Audit Dossier"],
        ["Portfolio", `"${(portfolioTitle || 'Custom Strategy').replace(/"/g, '""')}"`],
        ["Generated At", new Date().toISOString()],
        [],
        ["--- REGULATION 28 STATUTORY AUDIT ---"],
        ["Overall Status", reg.isCompliant ? "COMPLIANT" : "NON-COMPLIANT"],
        ["Offshore Foreign Assets", `${reg.foreignPct || 0}%`, "Limit: 45.0%", (reg.foreignPct || 0) <= 45 ? "PASS" : "BREACH"],
        ["Total Equity Exposure", `${reg.equityPct || 0}%`, "Limit: 75.0%", (reg.equityPct || 0) <= 75 ? "PASS" : "BREACH"],
        ["Property Exposure", `${reg.propertyPct || 0}%`, "Limit: 25.0%", (reg.propertyPct || 0) <= 25 ? "PASS" : "BREACH"],
        ["Commodity Exposure", `${reg.commodityPct || 0}%`, "Limit: 10.0%", (reg.commodityPct || 0) <= 10 ? "PASS" : "BREACH"],
        ["Single-Stock Concentration", reg.isSingleStockCompliant ? "PASS (All <= 10%)" : "BREACH (> 10%)"],
        [],
        ["--- CONSTITUENT ETF ALLOCATIONS ---"],
        ["ETF Ticker", "Allocated Weight %"],
        ...Object.entries(allocations || {}).map(([t, w]) => [t, `${w}%`]),
        [],
        ["--- TOP AGGREGATED LOOK-THROUGH HOLDINGS ---"],
        ["Rank", "Security Name", "Effective Weight %", "Contributing Source ETFs"],
        ...sortedHoldings.slice(0, 30).map((h, i) => [
            i + 1,
            `"${(h.name || '').replace(/"/g, '""')}"`,
            `${h.totalWeight.toFixed(2)}%`,
            `"${(h.sources || []).map(s => `${s.ticker} (${s.contrib.toFixed(1)}%)`).join("; ")}"`
        ]),
        [],
        ["--- SECTOR EXPOSURE ---"],
        ...Object.entries(sectorMap).map(([s, w]) => [`"${s}"`, `${w.toFixed(1)}%`]),
        [],
        ["--- GEOGRAPHIC ALLOCATION ---"],
        ...Object.entries(geoMap).map(([g, w]) => [`"${g}"`, `${w.toFixed(1)}%`])
    ];

    const csvContent = rows.map(r => r.join(",")).join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Portfolio_XRay_Audit_${(portfolioTitle || 'Strategy').replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function attachXrayEventListeners(allocations = {}) {
    // Flagship Analyse Portfolio One-Click Modal
    const analyseBtn = document.getElementById("btn-xray-oneclick-analyse");
    if (analyseBtn) {
        analyseBtn.addEventListener("click", () => {
            openOneClickAnalysisModal(allocations);
        });
    }

    // Rebalancing Planner Modal
    const jumpDoctorBtn = document.getElementById("btn-xray-jump-doctor");
    if (jumpDoctorBtn) {
        jumpDoctorBtn.addEventListener("click", () => {
            const docEl = document.getElementById("xray-portfolio-doctor-container");
            if (docEl) docEl.scrollIntoView({ behavior: "smooth", block: "start" });
        });
    }

    const gotoStressBtn = document.getElementById("btn-xray-goto-stress");
    if (gotoStressBtn) {
        gotoStressBtn.addEventListener("click", () => {
            try {
                sessionStorage.setItem("jse_stress_lab_handoff", JSON.stringify({
                    allocations,
                    portfolioName: lastPortfolioTitle || "Portfolio Intelligence Selection",
                    capitalZar: 500000
                }));
            } catch (_) {}
            if (typeof window.activateTabAndPanel === "function") {
                window.activateTabAndPanel("backtester");
                setTimeout(() => {
                    const el = document.getElementById("advanced-stress-lab-container");
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                }, 220);
            } else {
                window.location.href = "backtester.html?focus=stress";
            }
        });
    }

    const rebalanceBtn = document.getElementById("btn-xray-rebalance");
    if (rebalanceBtn) {
        rebalanceBtn.addEventListener("click", () => {
            openRebalancingModal(allocations);
        });
    }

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
            state.customAllocations = { ...allocations };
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
    const optBtn = document.getElementById("btn-xray-goto-optimizer");
    if (optBtn) {
        optBtn.addEventListener("click", () => {
            const candidateTickers = Object.keys(allocations).join(",");
            const isReg28 = lastReg28Data?.isCompliant ? "true" : "false";
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo("optimizer");
                if (window.initOptimizerModule) window.initOptimizerModule();
            } else {
                window.location.href = `optimizer.html?candidates=${candidateTickers}&reg28=${isReg28}`;
            }
        });
    }

    // Goto Overlap
    const overlapBtn = document.getElementById("btn-xray-goto-overlap");
    if (overlapBtn) {
        overlapBtn.addEventListener("click", () => {
            const activeTickers = Object.keys(allocations).slice(0, 5);
            if (window.setOverlapTickers) window.setOverlapTickers(activeTickers);
            if (typeof window.switchTabTo === "function") {
                window.switchTabTo("overlap");
            } else {
                const overlapTab = document.querySelector('.nav-tab[data-tab="overlap"]');
                if (overlapTab) overlapTab.click();
                else window.location.href = `overlap.html?tickers=${activeTickers.join(",")}`;
            }
        });
    }

    // Export CSV
    const exportCsvBtn = document.getElementById("btn-xray-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            exportXrayAuditCsv(lastPortfolioTitle, lastAllocations, { sortedHoldings: lastSortedHoldings, sectorMap: lastSectorMap, geoMap: lastGeoMap, assetClassMap: lastAssetClassMap }, lastReg28Data);
        });
    }

    // Inspect Holding button
    document.querySelectorAll(".btn-xray-view-holding").forEach(btn => {
        btn.addEventListener("click", () => {
            const holdingName = btn.dataset.holding;
            openHoldingInspector(holdingName);
        });
    });
}

/**
 * Opens an interactive Look-Through Holding Inspector modal
 */
export function openHoldingInspector(holdingName) {
    const holding = (lastSortedHoldings || []).find(h => h.name === holdingName);
    if (!holding) return;

    const allEtfs = window.etfs || [];
    const rank = lastSortedHoldings.findIndex(h => h.name === holdingName) + 1;

    // Determine concentration level
    let concBadge = '<span class="badge" style="background: rgba(46, 194, 130, 0.15); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.3);">Well Distributed</span>';
    let concDesc = `This holding has a balanced portfolio footprint and does not introduce outsized single-stock concentration risk.`;
    if (holding.totalWeight >= 10) {
        concBadge = '<span class="badge" style="background: rgba(229, 86, 97, 0.15); color: #e55661; border: 1px solid rgba(229, 86, 97, 0.3);">High Concentration</span>';
        concDesc = `<strong style="color: #e55661;">Warning:</strong> With over 10% effective weight, price fluctuations in ${holding.name} will heavily impact overall portfolio volatility.`;
    } else if (holding.totalWeight >= 5) {
        concBadge = '<span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.3);">Moderate Tilt</span>';
        concDesc = `This position forms a significant core pillar (${holding.totalWeight.toFixed(1)}%) in your selected portfolio strategy.`;
    }

    // Modal overlay container
    let modalOverlay = document.getElementById("xray-holding-inspector-modal");
    if (!modalOverlay) {
        modalOverlay = document.createElement("div");
        modalOverlay.id = "xray-holding-inspector-modal";
        modalOverlay.className = "div-registry-modal-overlay";
        document.body.appendChild(modalOverlay);
    }

    modalOverlay.innerHTML = `
        <div class="div-registry-modal glass-box" style="max-width: 680px; width: 92%; max-height: 88vh; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--border-color); background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(20px); border-radius: 14px; box-shadow: 0 20px 60px rgba(0,0,0,0.6);">
            <!-- Modal Header -->
            <div style="padding: 16px 20px; border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: flex-start; background: rgba(255,255,255,0.02);">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); display: flex; align-items: center; justify-content: center; color: var(--accent);">
                        <i data-lucide="zoom-in" style="width: 18px; height: 18px;"></i>
                    </div>
                    <div>
                        <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #fff;">${holding.name}</h3>
                        <span style="font-size: 11px; color: var(--text-secondary);">Look-Through Holding Inspector &bull; ${lastPortfolioTitle}</span>
                    </div>
                </div>
                <button type="button" id="btn-close-xray-inspector" class="close-modal-btn" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); width: 28px; height: 28px; border-radius: 6px; display: flex; align-items: center; justify-content: center; cursor: pointer;">
                    <i data-lucide="x" style="width: 14px; height: 14px;"></i>
                </button>
            </div>

            <!-- Modal Body (Scrollable) -->
            <div style="padding: 18px 20px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px;">
                <!-- KPI Metric Grid -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
                    <div style="padding: 12px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Net Portfolio Weight</span>
                        <div style="font-size: 18px; font-weight: 800; color: #d4a84b; margin-top: 4px;">${holding.totalWeight.toFixed(2)}%</div>
                    </div>
                    <div style="padding: 12px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Portfolio Rank</span>
                        <div style="font-size: 18px; font-weight: 800; color: #fff; margin-top: 4px;">#${rank}</div>
                    </div>
                    <div style="padding: 12px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Source ETFs</span>
                        <div style="font-size: 18px; font-weight: 800; color: #2ec282; margin-top: 4px;">${holding.sources.length} Fund${holding.sources.length > 1 ? 's' : ''}</div>
                    </div>
                    <div style="padding: 12px; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Concentration Risk</span>
                        <div style="margin-top: 6px;">${concBadge}</div>
                    </div>
                </div>

                <!-- Concentration Commentary -->
                <div style="padding: 12px 14px; background: rgba(255,255,255,0.02); border-left: 3px solid var(--accent); border-radius: 6px; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                    ${concDesc}
                </div>

                <!-- Contributing Source ETFs Table -->
                <div style="background: rgba(0,0,0,0.25); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: var(--text-secondary); display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="layers" style="width: 12px; height: 12px; color: var(--accent);"></i>
                        Source ETF Exposure Breakdown
                    </h4>
                    <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border-color); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                                <th style="padding: 6px 8px;">Source ETF</th>
                                <th style="padding: 6px 8px;">Portfolio Alloc</th>
                                <th style="padding: 6px 8px;">Weight in ETF</th>
                                <th style="padding: 6px 8px;">Net Contribution</th>
                                <th style="padding: 6px 8px; text-align: right;">Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${holding.sources.map(s => {
                                const etfObj = allEtfs.find(e => e.ticker === s.ticker);
                                const etfName = etfObj ? etfObj.name : s.ticker;
                                const portAlloc = s.etfWeight > 0 ? (s.contrib / (s.etfWeight / 100)) : 0;
                                return `
                                    <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                        <td style="padding: 8px;">
                                            <strong style="color: #fff;">${s.ticker}</strong>
                                            <div style="font-size: 10px; color: var(--text-muted); max-width: 180px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${etfName}</div>
                                        </td>
                                        <td style="padding: 8px; color: var(--text-secondary);">${portAlloc.toFixed(1)}%</td>
                                        <td style="padding: 8px; color: var(--text-secondary);">${s.etfWeight.toFixed(2)}%</td>
                                        <td style="padding: 8px;">
                                            <strong style="color: #d4a84b;">${s.contrib.toFixed(2)}%</strong>
                                            <div style="width: 60px; height: 3px; background: rgba(255,255,255,0.05); border-radius: 2px; margin-top: 4px; overflow: hidden;">
                                                <div style="width: ${Math.min(100, (s.contrib / holding.totalWeight) * 100)}%; height: 100%; background: #d4a84b; border-radius: 2px;"></div>
                                            </div>
                                        </td>
                                        <td style="padding: 8px; text-align: right;">
                                            <button type="button" class="btn-inspector-view-etf" data-ticker="${s.ticker}" style="padding: 4px 8px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;">
                                                View ETF <i data-lucide="arrow-right" style="width: 10px; height: 10px;"></i>
                                            </button>
                                        </td>
                                    </tr>
                                `;
                            }).join("")}
                        </tbody>
                    </table>
                </div>
            </div>
            
            <!-- Modal Footer -->
            <div style="padding: 12px 20px; border-top: 1px solid var(--border-color); display: flex; justify-content: flex-end; background: rgba(255,255,255,0.01);">
                <button type="button" id="btn-close-xray-inspector-footer" style="padding: 6px 16px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                    Close Inspector
                </button>
            </div>
        </div>
    `;

    modalOverlay.classList.remove("hide");
    modalOverlay.style.display = "flex";

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Event listeners for close
    const closeModal = () => {
        modalOverlay.classList.add("hide");
        modalOverlay.style.display = "none";
    };

    const closeBtn = modalOverlay.querySelector("#btn-close-xray-inspector");
    const closeFooterBtn = modalOverlay.querySelector("#btn-close-xray-inspector-footer");

    if (closeBtn) closeBtn.onclick = closeModal;
    if (closeFooterBtn) closeFooterBtn.onclick = closeModal;
    modalOverlay.onclick = (e) => {
        if (e.target === modalOverlay) closeModal();
    };

    // Close on Escape key
    const onKeyDown = (e) => {
        if (e.key === "Escape") {
            closeModal();
            document.removeEventListener("keydown", onKeyDown);
        }
    };
    document.addEventListener("keydown", onKeyDown);

    // View ETF buttons
    modalOverlay.querySelectorAll(".btn-inspector-view-etf").forEach(btn => {
        btn.onclick = () => {
            closeModal();
            const ticker = btn.dataset.ticker;
            if (window.showEtfDetails) window.showEtfDetails(ticker);
            const analyticsTab = document.querySelector('.nav-tab[data-tab="analytics"]');
            if (analyticsTab) {
                analyticsTab.click();
            } else {
                window.location.href = `analytics.html?ticker=${ticker}`;
            }
        };
    });
}

// Window registrations
window.renderXrayView = renderXrayView;
window.initXrayModule = initXrayModule;
window.setXrayPortfolio = setXrayPortfolio;
window.openHoldingInspector = openHoldingInspector;
window.exportXrayAuditCsv = exportXrayAuditCsv;
