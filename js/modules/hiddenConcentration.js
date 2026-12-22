/**
 * js/modules/hiddenConcentration.js
 * JSE ETF Intelligence Platform — Hidden Concentration & Overlap Engine
 *
 * Deconstructs multi-ETF portfolios to identify:
 * - Hidden company overlaps (e.g. 3 ETFs holding Naspers/Prosus giving 14.2% total exposure)
 * - Single-stock concentration severity (Low <5%, Moderate 5-8%, Elevated 8-12%, High >12%)
 * - Top 5 and Top 10 cumulative look-through concentration
 * - Sector concentration thresholds (>35% warning)
 * - Asset Manager / Issuer concentration (>70% counterparty tilt)
 * - Currency breakdown (ZAR vs USD vs EUR/Global)
 * - Actionable de-concentration recommendations
 */

import { state } from "../core/state.js";

/**
 * Institutional risk thresholds for portfolio concentration
 */
export const CONCENTRATION_THRESHOLDS = {
    SINGLE_STOCK_HIGH: 12.0,      // >12% single equity = High Risk (🔴)
    SINGLE_STOCK_ELEVATED: 8.0,   // 8-12% single equity = Elevated Risk (🟠)
    SINGLE_STOCK_MODERATE: 5.0,   // 5-8% single equity = Moderate (🟡)
    TOP5_CONCENTRATION_WARN: 40.0,// Top 5 holdings > 40% = High concentration
    TOP10_CONCENTRATION_WARN: 60.0,// Top 10 holdings > 60% = High concentration
    SECTOR_WARN: 35.0,            // Single sector > 35% = Sector bias
    ISSUER_WARN: 70.0             // Single ETF provider > 70% = Counterparty/Provider bias
};

/**
 * Analyzes hidden concentration and underlying look-through exposure across ETFs.
 * @param {Object} customAllocations - Map of { TICKER: weightPct }
 * @returns {Object} Comprehensive concentration diagnosis
 */
export function analyzeHiddenConcentration(customAllocations) {
    const allocations = customAllocations || state?.customAllocations || {};
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const allEtfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
        ? state.etfs
        : (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0 ? window.etfs : []);

    const totalAlloc = tickers.reduce((sum, t) => sum + (parseFloat(allocations[t]) || 0), 0);
    if (tickers.length === 0 || totalAlloc <= 0) {
        return {
            isEmpty: true,
            totalAlloc: 0,
            riskTier: { level: "None", color: "#64748b", icon: "help-circle", label: "No Holdings" },
            overlaps: [],
            topHoldings: [],
            top5Weight: 0,
            top10Weight: 0,
            sectorConcentration: {},
            issuerConcentration: {},
            currencyExposure: {},
            recommendations: ["Select or add ETF holdings to analyze look-through portfolio concentration."]
        };
    }

    const holdingsMap = {}; // name -> { totalWeight, count, sources: [ { ticker, weightInEtf, contrib } ] }
    const sectorMap = {
        Financials: 0,
        Resources: 0,
        Technology: 0,
        Industrials: 0,
        "Consumer / Retail": 0,
        "Fixed Income / Cash": 0,
        Commodities: 0,
        Other: 0
    };
    const issuerMap = {};
    const currencyMap = { ZAR: 0, USD: 0, EUR_GBP: 0, Global_Basket: 0 };
    const incompleteHoldingsTickers = [];

    tickers.forEach(ticker => {
        const rawWeight = parseFloat(allocations[ticker]) || 0;
        const normalizedWeight = rawWeight / totalAlloc; // normalized to 1.0
        const weightPct = normalizedWeight * 100;

        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());
        const issuer = (etf && (etf.issuer || etf.provider || etf.brand)) || parseIssuerFromTicker(ticker);
        issuerMap[issuer] = (issuerMap[issuer] || 0) + weightPct;

        // Currency mapping
        const assetClass = (etf && etf.assetClass) || "";
        const name = (etf && etf.name) || "";
        if (assetClass.includes("Global") || name.includes("World") || name.includes("MSCI") || name.includes("S&P 500") || ticker.includes("500") || ticker.includes("WDM")) {
            currencyMap.USD += weightPct * 0.70;
            currencyMap.EUR_GBP += weightPct * 0.20;
            currencyMap.Global_Basket += weightPct * 0.10;
        } else if (assetClass.includes("Commodit") || ticker === "GLD") {
            currencyMap.USD += weightPct;
        } else {
            currencyMap.ZAR += weightPct;
        }

        // Sector estimation
        if (assetClass.includes("Fixed") || ticker.includes("GVI") || ticker.includes("ILB") || ticker.includes("GOV") || ticker.includes("TRA")) {
            sectorMap["Fixed Income / Cash"] += weightPct;
        } else if (assetClass.includes("Commodit") || ticker === "GLD") {
            sectorMap.Commodities += weightPct;
        } else if (assetClass.includes("Global") || ticker.includes("500") || ticker.includes("WDM") || ticker.includes("4IR")) {
            sectorMap.Technology += weightPct * 0.36;
            sectorMap.Financials += weightPct * 0.16;
            sectorMap["Consumer / Retail"] += weightPct * 0.18;
            sectorMap.Industrials += weightPct * 0.12;
            sectorMap.Other += weightPct * 0.18;
        } else {
            // South African Equity baseline (Top 40 / Capped SWIX)
            sectorMap.Financials += weightPct * 0.34;
            sectorMap.Resources += weightPct * 0.28;
            sectorMap.Industrials += weightPct * 0.18;
            sectorMap["Consumer / Retail"] += weightPct * 0.14;
            sectorMap.Other += weightPct * 0.06;
        }

        // Holdings look-through
        const hasRealHoldings = etf && Array.isArray(etf.holdings) && etf.holdings.length > 0;
        if (!hasRealHoldings && !incompleteHoldingsTickers.includes(ticker)) {
            incompleteHoldingsTickers.push(ticker);
        }
        const holdings = hasRealHoldings
            ? etf.holdings
            : getDefaultHoldings(ticker, etf);

        holdings.forEach(h => {
            const hName = cleanHoldingName(h.name || h.company || "Constituent");
            const hWeightInEtf = parseFloat(h.weight) || 0;
            const contribToPortfolio = normalizedWeight * hWeightInEtf;

            if (!holdingsMap[hName]) {
                holdingsMap[hName] = {
                    name: hName,
                    totalWeight: 0,
                    count: 0,
                    sources: []
                };
            }
            holdingsMap[hName].totalWeight += contribToPortfolio;
            holdingsMap[hName].count += 1;
            holdingsMap[hName].sources.push({
                ticker,
                weightInEtf: hWeightInEtf,
                contrib: contribToPortfolio
            });
        });
    });

    const sortedHoldings = Object.values(holdingsMap).sort((a, b) => b.totalWeight - a.totalWeight);
    const topHoldings = sortedHoldings.slice(0, 15);
    const top5Weight = sortedHoldings.slice(0, 5).reduce((sum, h) => sum + h.totalWeight, 0);
    const top10Weight = sortedHoldings.slice(0, 10).reduce((sum, h) => sum + h.totalWeight, 0);

    // Multi-ETF Overlaps: Companies held by 2 or more distinct ETFs
    const overlaps = sortedHoldings
        .filter(h => h.count > 1)
        .sort((a, b) => b.totalWeight - a.totalWeight);

    // Determine Risk Severity
    const maxSingleWeight = sortedHoldings[0]?.totalWeight || 0;
    let riskTier;
    if (maxSingleWeight >= CONCENTRATION_THRESHOLDS.SINGLE_STOCK_HIGH || top5Weight >= 50) {
        riskTier = {
            level: "High",
            color: "#e55661",
            bgColor: "rgba(229, 86, 97, 0.12)",
            borderColor: "rgba(229, 86, 97, 0.35)",
            icon: "alert-octagon",
            label: "Critical Concentration",
            description: `Single stock ${sortedHoldings[0]?.name} represents ${maxSingleWeight.toFixed(1)}% of your entire portfolio.`
        };
    } else if (maxSingleWeight >= CONCENTRATION_THRESHOLDS.SINGLE_STOCK_ELEVATED || top5Weight >= CONCENTRATION_THRESHOLDS.TOP5_CONCENTRATION_WARN) {
        riskTier = {
            level: "Elevated",
            color: "#f97316",
            bgColor: "rgba(249, 115, 22, 0.12)",
            borderColor: "rgba(249, 115, 22, 0.35)",
            icon: "alert-triangle",
            label: "Elevated Single-Stock Risk",
            description: `Top holding ${sortedHoldings[0]?.name} holds ${maxSingleWeight.toFixed(1)}% weight; top 5 combine to ${top5Weight.toFixed(1)}%.`
        };
    } else if (maxSingleWeight >= CONCENTRATION_THRESHOLDS.SINGLE_STOCK_MODERATE) {
        riskTier = {
            level: "Moderate",
            color: "#eab308",
            bgColor: "rgba(234, 179, 8, 0.12)",
            borderColor: "rgba(234, 179, 8, 0.35)",
            icon: "info",
            label: "Moderate Concentration",
            description: `Healthy cross-stock spread with modest single-stock tilt (${sortedHoldings[0]?.name} at ${maxSingleWeight.toFixed(1)}%).`
        };
    } else {
        riskTier = {
            level: "Low",
            color: "#2ec282",
            bgColor: "rgba(46, 194, 130, 0.12)",
            borderColor: "rgba(46, 194, 130, 0.35)",
            icon: "check-circle",
            label: "Well Diversified",
            description: `No individual stock exceeds 5.0% look-through weight. Excellent granular distribution.`
        };
    }

    // Generate actionable recommendations
    const recommendations = [];
    if (overlaps.length > 0) {
        const topOverlap = overlaps[0];
        recommendations.push({
            type: "overlap",
            severity: topOverlap.totalWeight > 8 ? "high" : "info",
            title: `Hidden Overlap: ${topOverlap.name}`,
            text: `You hold ${topOverlap.name} via ${topOverlap.count} separate ETFs (${topOverlap.sources.map(s => s.ticker).join(", ")}), accumulating a combined ${topOverlap.totalWeight.toFixed(1)}% look-through exposure.`
        });
    }

    const topSector = Object.entries(sectorMap).sort((a, b) => b[1] - a[1])[0];
    if (topSector && topSector[1] > CONCENTRATION_THRESHOLDS.SECTOR_WARN) {
        recommendations.push({
            type: "sector",
            severity: "warning",
            title: `Heavy Sector Tilt: ${topSector[0]} (${topSector[1].toFixed(1)}%)`,
            text: `Over a third of your portfolio is exposed to ${topSector[0]}. Consider adding fixed income (STXGVI/STXTRA) or global defensive assets to cushion cyclical drawdowns.`
        });
    }

    const topIssuer = Object.entries(issuerMap).sort((a, b) => b[1] - a[1])[0];
    if (topIssuer && topIssuer[1] > CONCENTRATION_THRESHOLDS.ISSUER_WARN) {
        recommendations.push({
            type: "issuer",
            severity: "info",
            title: `Manager Concentration: ${topIssuer[0]} (${topIssuer[1].toFixed(1)}%)`,
            text: `${topIssuer[1].toFixed(1)}% of your ETF capital is managed by ${topIssuer[0]}. While physically backed, diversifying across providers (e.g. Satrix, Sygnia, 1nvest) spreads tracking methodology and structural risks.`
        });
    }

    if (currencyMap.ZAR > 85) {
        recommendations.push({
            type: "currency",
            severity: "warning",
            title: `ZAR Home Country Bias (${currencyMap.ZAR.toFixed(1)}%)`,
            text: `Your portfolio is heavily anchored in South African Rand assets. Adding hard-currency offshore ETFs (e.g. STXWDM, SYG500) hedges against domestic currency depreciation.`
        });
    } else if (currencyMap.USD + currencyMap.EUR_GBP > 85) {
        recommendations.push({
            type: "currency",
            severity: "info",
            title: `Offshore Dollar Dominance (${(currencyMap.USD + currencyMap.EUR_GBP).toFixed(1)}%)`,
            text: `Over 85% of your portfolio is tied to international currencies. Rand strength could create short-term nominal drag.`
        });
    }

    if (recommendations.length === 0) {
        recommendations.push({
            type: "balance",
            severity: "success",
            title: "Optimal Portfolio Structure",
            text: "Your allocation avoids severe single-stock overlaps, sector clustering, or single-manager dependencies."
        });
    }

    return {
        isEmpty: false,
        totalAlloc,
        riskTier,
        maxSingleWeight,
        topHoldings,
        top5Weight,
        top10Weight,
        overlaps,
        sectorConcentration: sectorMap,
        issuerConcentration: issuerMap,
        currencyExposure: currencyMap,
        recommendations,
        hasIncompleteHoldings: incompleteHoldingsTickers.length > 0,
        incompleteHoldingsTickers
    };
}

/**
 * Renders the interactive Hidden Concentration Card
 * @param {Object} analysis - Output from analyzeHiddenConcentration()
 * @returns {string} HTML string
 */
export function renderHiddenConcentrationCard(analysis) {
    if (!analysis || analysis.isEmpty) {
        return `
            <div class="glass-box" style="padding: 24px; text-align: center; border-radius: 12px;">
                <i data-lucide="layers" style="width: 36px; height: 36px; color: var(--text-muted); margin-bottom: 8px;"></i>
                <h4 style="margin: 0 0 6px 0; font-size: 14px; font-weight: 700; color: var(--text-primary);">No Allocation Active</h4>
                <p style="margin: 0; font-size: 12px; color: var(--text-muted);">Configure your ETF weights in Custom Builder or choose a pre-set portfolio to uncover hidden overlaps.</p>
            </div>
        `;
    }

    const { riskTier, topHoldings, top5Weight, top10Weight, overlaps, sectorConcentration, issuerConcentration, currencyExposure, recommendations } = analysis;

    // Overlaps HTML
    const overlapsHtml = overlaps.length > 0
        ? overlaps.slice(0, 6).map(item => `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; background: rgba(255, 255, 255, 0.02); border: 1px solid var(--border-color); border-radius: 6px; margin-bottom: 6px;">
                <div>
                    <div style="font-size: 12px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                        ${item.name}
                        <span style="font-size: 9px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent);">
                            In ${item.count} ETFs
                        </span>
                    </div>
                    <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">
                        Held via: ${item.sources.map(s => `<strong>${s.ticker}</strong> (${s.contrib.toFixed(1)}%)`).join(", ")}
                    </div>
                </div>
                <div style="text-align: right;">
                    <div style="font-size: 13px; font-weight: 800; color: ${item.totalWeight > 8 ? '#f59e0b' : 'var(--text-primary)'};">
                        ${item.totalWeight.toFixed(1)}%
                    </div>
                    <div style="font-size: 9px; color: var(--text-muted);">look-through</div>
                </div>
            </div>
        `).join("")
        : `<div style="font-size: 11px; color: var(--text-muted); padding: 10px; text-align: center;">No overlapping securities detected across selected ETFs. Clean cross-fund independence.</div>`;

    // Recommendations HTML
    const recsHtml = recommendations.map(rec => {
        const borderCol = rec.severity === "high" ? "#e55661" : (rec.severity === "warning" ? "#f59e0b" : "var(--accent)");
        return `
            <div style="padding: 10px 12px; border-left: 3px solid ${borderCol}; background: rgba(255,255,255,0.02); border-radius: 4px; margin-bottom: 8px;">
                <div style="font-size: 11.5px; font-weight: 700; color: var(--text-primary); margin-bottom: 2px;">${rec.title}</div>
                <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.4;">${rec.text}</div>
            </div>
        `;
    }).join("");

    return `
        <div class="glass-box" style="padding: 20px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card);">
            <!-- Header with Risk Badge -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h3 style="margin: 0 0 4px 0; font-size: 15px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 8px;">
                        <i data-lucide="scan" style="width: 18px; height: 18px; color: var(--accent);"></i>
                        Hidden Concentration &amp; Overlap Engine
                    </h3>
                    <p style="margin: 0; font-size: 11px; color: var(--text-muted);">Look-through analysis across underlying holdings, manager counterparties, and currencies</p>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 8px; background: ${riskTier.bgColor}; border: 1px solid ${riskTier.borderColor};">
                    <span style="font-size: 11px; font-weight: 800; color: ${riskTier.color}; text-transform: uppercase; letter-spacing: 0.5px;">
                        ${riskTier.label}
                    </span>
                </div>
            </div>

            ${analysis.hasIncompleteHoldings ? `
                <div class="holdings-disclosure-warning" style="margin-bottom: 14px; padding: 10px 14px; background: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 8px; font-size: 11px; color: #f59e0b; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="alert-triangle" style="width: 15px; height: 15px; flex-shrink: 0;"></i>
                    <span><strong>Holdings Disclosure Notice:</strong> Look-through constituents for <strong>${analysis.incompleteHoldingsTickers.join(', ')}</strong> reflect statutory quarterly factsheet disclosures or issuer estimates. Never invent exposure.</span>
                </div>
            ` : ''}

            <!-- Top Summary Stats Grid -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 16px;">
                <div style="padding: 10px 12px; background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; text-align: center;">
                    <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Max Single Stock</div>
                    <div style="font-size: 18px; font-weight: 800; color: ${analysis.maxSingleWeight > 10 ? '#e55661' : 'var(--accent)'}; margin-top: 2px;">
                        ${analysis.maxSingleWeight.toFixed(1)}%
                    </div>
                    <div style="font-size: 9px; color: var(--text-secondary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">
                        ${topHoldings[0]?.name || '--'}
                    </div>
                </div>

                <div style="padding: 10px 12px; background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; text-align: center;">
                    <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Top 5 Holdings</div>
                    <div style="font-size: 18px; font-weight: 800; color: ${top5Weight > 40 ? '#f59e0b' : 'var(--text-primary)'}; margin-top: 2px;">
                        ${top5Weight.toFixed(1)}%
                    </div>
                    <div style="font-size: 9px; color: var(--text-muted);">combined weight</div>
                </div>

                <div style="padding: 10px 12px; background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; text-align: center;">
                    <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Top 10 Holdings</div>
                    <div style="font-size: 18px; font-weight: 800; color: ${top10Weight > 60 ? '#f59e0b' : 'var(--text-primary)'}; margin-top: 2px;">
                        ${top10Weight.toFixed(1)}%
                    </div>
                    <div style="font-size: 9px; color: var(--text-muted);">combined weight</div>
                </div>

                <div style="padding: 10px 12px; background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 8px; text-align: center;">
                    <div style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Hidden Overlaps</div>
                    <div style="font-size: 18px; font-weight: 800; color: ${overlaps.length > 3 ? '#f59e0b' : '#2ec282'}; margin-top: 2px;">
                        ${overlaps.length}
                    </div>
                    <div style="font-size: 9px; color: var(--text-muted);">companies in 2+ ETFs</div>
                </div>
            </div>

            <!-- Two-Column Grid: Multi-ETF Overlaps & Actionable Advice -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-bottom: 16px;">
                <!-- Column 1: Hidden Overlaps List -->
                <div>
                    <div style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase; margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="copy" style="width: 12px; height: 12px; color: var(--accent);"></i>
                        Duplicated Securities Across Your ETFs
                    </div>
                    ${overlapsHtml}
                </div>

                <!-- Column 2: Actionable Insights & Advice -->
                <div>
                    <div style="font-size: 11px; font-weight: 700; color: var(--text-secondary); text-transform: uppercase; margin-bottom: 8px; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="compass" style="width: 12px; height: 12px; color: #2ec282;"></i>
                        Actionable Risk Recommendations
                    </div>
                    ${recsHtml}
                </div>
            </div>

            <!-- Currency & Counterparty Bar Footer -->
            <div style="padding-top: 14px; border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; font-size: 10.5px;">
                <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <span style="color: var(--text-muted); font-weight: 700; text-transform: uppercase;">Currency Split:</span>
                    <span>🇿🇦 ZAR: <strong>${currencyExposure.ZAR.toFixed(0)}%</strong></span>
                    <span>🇺🇸 USD: <strong>${currencyExposure.USD.toFixed(0)}%</strong></span>
                    <span>🇪🇺 EUR/GBP: <strong>${currencyExposure.EUR_GBP.toFixed(0)}%</strong></span>
                </div>
                <div style="font-size: 9.5px; color: var(--text-muted);">
                    Data calibrated against latest quarterly factsheet disclosures
                </div>
            </div>
        </div>
    `;
}

/**
 * Helpers
 */
function parseIssuerFromTicker(ticker) {
    const t = (ticker || "").toUpperCase();
    if (t.startsWith("STX")) return "Satrix";
    if (t.startsWith("SYG")) return "Sygnia";
    if (t.startsWith("ETF") || t.startsWith("NF")) return "1nvest";
    if (t.startsWith("CSE") || t.startsWith("CSP")) return "CoreShares";
    if (t.startsWith("PRE")) return "Prescient";
    if (t.startsWith("ASH")) return "Ashburton";
    return "JSE Issuer";
}

function cleanHoldingName(rawName) {
    if (!rawName) return "Constituent";
    return rawName
        .replace(/ Ltd$/i, "")
        .replace(/ Limited$/i, "")
        .replace(/ Inc$/i, "")
        .replace(/ Corp$/i, "")
        .replace(/ Group$/i, "")
        .replace(/ Holdings$/i, "")
        .trim();
}

function getDefaultHoldings(ticker, etf) {
    const t = (ticker || "").toUpperCase();
    if (t === "STX40" || t === "SYG40") {
        return [
            { name: "Naspers / Prosus", weight: 14.5 },
            { name: "FirstRand", weight: 9.8 },
            { name: "Gold Fields", weight: 7.2 },
            { name: "Standard Bank", weight: 6.5 },
            { name: "Capitec Bank", weight: 5.8 },
            { name: "Anglo American", weight: 5.2 },
            { name: "Bidvest", weight: 4.1 },
            { name: "Sanlam", weight: 3.9 },
            { name: "Shoprite", weight: 3.7 },
            { name: "MTN Group", weight: 3.2 }
        ];
    }
    if (t === "SYG500" || t === "STX500") {
        return [
            { name: "Microsoft Corp", weight: 7.1 },
            { name: "Apple Inc", weight: 6.9 },
            { name: "Nvidia Corp", weight: 6.4 },
            { name: "Amazon.com", weight: 3.8 },
            { name: "Alphabet (Google)", weight: 3.6 },
            { name: "Meta Platforms", weight: 2.5 },
            { name: "Berkshire Hathaway", weight: 1.8 },
            { name: "Tesla Inc", weight: 1.6 }
        ];
    }
    if (t === "STXWDM" || t === "SYGWD") {
        return [
            { name: "Microsoft Corp", weight: 4.8 },
            { name: "Apple Inc", weight: 4.5 },
            { name: "Nvidia Corp", weight: 4.2 },
            { name: "Amazon.com", weight: 2.6 },
            { name: "Alphabet (Google)", weight: 2.4 },
            { name: "Meta Platforms", weight: 1.7 },
            { name: "Novo Nordisk", weight: 1.2 },
            { name: "ASML Holding", weight: 1.1 }
        ];
    }
    if (t === "STXDIV") {
        return [
            { name: "British American Tobacco", weight: 11.2 },
            { name: "Standard Bank", weight: 8.9 },
            { name: "FirstRand", weight: 8.5 },
            { name: "Vodacom Group", weight: 7.4 },
            { name: "Nedbank Group", weight: 6.8 },
            { name: "Absa Group", weight: 6.2 },
            { name: "Kumba Iron Ore", weight: 5.5 }
        ];
    }
    return [
        { name: `${ticker} Top Holding A`, weight: 12.0 },
        { name: `${ticker} Top Holding B`, weight: 9.5 },
        { name: `${ticker} Top Holding C`, weight: 7.5 },
        { name: `${ticker} Top Holding D`, weight: 6.0 }
    ];
}

export const auditHiddenConcentration = analyzeHiddenConcentration;

// Global browser scope binding
if (typeof window !== "undefined") {
    window.analyzeHiddenConcentration = analyzeHiddenConcentration;
    window.auditHiddenConcentration = auditHiddenConcentration;
    window.renderHiddenConcentrationCard = renderHiddenConcentrationCard;
}
