/**
 * js/modules/etfDna.js
 * JSE ETF Intelligence Platform — Interactive ETF DNA Profile
 *
 * Implements Requirement 7:
 * Evaluates and renders a 10-dimensional visual DNA profile for every ETF:
 * 1. Growth (capital appreciation propensity)
 * 2. Income (historical yield & distribution sustainability)
 * 3. Risk (volatility & downside exposure)
 * 4. Cost Efficiency (TER competitiveness)
 * 5. Liquidity (trading volume & spreads)
 * 6. Diversification (breadth of constituent holdings)
 * 7. Global Exposure (offshore revenue/asset share)
 * 8. SA Exposure (domestic South African market exposure)
 * 9. Momentum (trailing medium-term trend strength)
 * 10. Defensive Characteristics (resilience in down markets)
 */

export const DNA_DIMENSIONS = [
    { key: "growth", label: "Growth", icon: "trending-up", color: "#00f2fe", desc: "Propensity for capital appreciation." },
    { key: "income", label: "Income", icon: "coins", color: "#10b981", desc: "Yield generation and dividend sustainability." },
    { key: "risk", label: "Risk", icon: "alert-triangle", color: "#ef4444", desc: "Historical price volatility and drawdown range." },
    { key: "costEfficiency", label: "Cost Efficiency", icon: "percent", color: "#38bdf8", desc: "Expense ratio competitiveness vs peers." },
    { key: "liquidity", label: "Liquidity", icon: "activity", color: "#6366f1", desc: "Market depth and bid-ask tightness." },
    { key: "diversification", label: "Diversification", icon: "pie-chart", color: "#a855f7", desc: "Constituent breadth and concentration safety." },
    { key: "globalExposure", label: "Global Exposure", icon: "globe", color: "#3b82f6", desc: "Offshore international economic exposure." },
    { key: "saExposure", label: "SA Exposure", icon: "map-pin", color: "#10b981", desc: "Domestic South African economy linkage." },
    { key: "momentum", label: "Momentum", icon: "zap", color: "#f59e0b", desc: "6-12 month price velocity and trend strength." },
    { key: "defensive", label: "Defensive", icon: "shield", color: "#22c55e", desc: "Resilience during equity market drawdowns." }
];

/**
 * Calculates 10-dimension DNA scores (0-100 each) for an ETF
 * @param {Object} etf 
 * @returns {Object} DNA score map
 */
export function calculateEtfDna(etf) {
    if (!etf) return null;

    const rawTer = typeof etf.ter === "number" ? etf.ter : (parseFloat(etf.ter) || 0.25);
    const ter = rawTer > 0.05 ? rawTer / 100 : rawTer;

    const rawYield = typeof etf.yield === "number" ? etf.yield : (parseFloat(etf.yield) || 2.0);
    const yieldPct = rawYield > 0.15 ? rawYield / 100 : rawYield;

    const rawVol = parseFloat(etf.volatility ?? etf.metrics?.volatility ?? 16.0);
    const vol = rawVol > 1.0 ? rawVol / 100 : rawVol;

    const rawR250 = parseFloat(etf.r250 ?? etf.metrics?.r250 ?? 12.0);
    const r250 = Math.abs(rawR250) > 1.0 ? rawR250 / 100 : rawR250;

    const assetClass = (etf.assetClass || "").toLowerCase();
    const name = (etf.name || "").toLowerCase();
    const ticker = (etf.ticker || "").toUpperCase();

    // 1. Growth
    let growth = 50;
    if (assetClass.includes("equity")) {
        growth = r250 > 0.15 ? 88 : (r250 > 0.05 ? 75 : 60);
        if (name.includes("tech") || name.includes("4ir") || name.includes("growth")) growth = 95;
    } else if (assetClass.includes("bond") || assetClass.includes("cash")) {
        growth = 25;
    }

    // 2. Income
    let income = Math.min(95, Math.max(15, Math.round(yieldPct * 1000)));

    // 3. Risk
    let risk = Math.min(95, Math.max(15, Math.round(vol * 380)));

    // 4. Cost Efficiency
    let costEfficiency = Math.max(20, Math.min(98, Math.round(100 - (ter * 6000))));

    // 5. Liquidity
    let liquidity = 70;
    if (["STX40", "SYG500", "GLD", "STXWDM", "NFGOVI"].includes(ticker)) liquidity = 95;
    else if (["satrix", "sygnia", "1nvest", "absa"].includes((etf.issuer || "").toLowerCase())) liquidity = 82;

    // 6. Diversification
    let diversification = 65;
    if (name.includes("world") || name.includes("global")) diversification = 92;
    else if (name.includes("top 40") || name.includes("s&p 500")) diversification = 82;
    else if (assetClass.includes("commodity")) diversification = 28;

    // 7. Global Exposure
    let globalExposure = 10;
    if (assetClass.includes("global") || name.includes("world") || name.includes("us ") || name.includes("s&p 500") || ticker.includes("500") || ticker.includes("WDM")) {
        globalExposure = 95;
    } else if (ticker.includes("GLD")) {
        globalExposure = 60; // Rand hedge commodity
    }

    // 8. SA Exposure
    let saExposure = 100 - globalExposure;

    // 9. Momentum
    let momentum = Math.min(95, Math.max(15, Math.round(50 + (r250 * 150))));

    // 10. Defensive
    let defensive = 35;
    if (assetClass.includes("bond") || assetClass.includes("cash") || ticker === "STXTRA" || ticker === "NFGOVI") defensive = 92;
    else if (ticker === "GLD") defensive = 85;
    else if (yieldPct > 0.07) defensive = 60;

    return {
        growth,
        income,
        risk,
        costEfficiency,
        liquidity,
        diversification,
        globalExposure,
        saExposure,
        momentum,
        defensive
    };
}

/**
 * Generates an ASCII block visual representation of a score (0-100)
 * @param {number} val - 0 to 100
 * @returns {string} Block bar string like "████████░░ 80"
 */
export function generateBlockBar(val) {
    const filled = Math.round(val / 10);
    const empty = 10 - filled;
    return "█".repeat(filled) + "░".repeat(empty) + ` ${val}`;
}

/**
 * Renders the complete interactive ETF DNA HTML Component
 * @param {Object} etf 
 * @returns {string} HTML markup
 */
export function renderEtfDnaComponentHtml(etf) {
    const dna = calculateEtfDna(etf);
    if (!dna) return "";

    const rows = DNA_DIMENSIONS.map(dim => {
        const score = dna[dim.key] || 50;
        return `
            <div class="dna-dimension-row" style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px; font-size:12px;" title="${dim.desc}">
                <div style="width:130px; display:flex; align-items:center; gap:6px; color:var(--text-secondary, #cbd5e1); font-weight:600;">
                    <i data-lucide="${dim.icon}" style="width:13px; height:13px; color:${dim.color};"></i>
                    <span>${dim.label}</span>
                </div>
                <div style="flex:1; margin:0 12px; height:6px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                    <div style="width:${score}%; height:100%; background:${dim.color}; border-radius:3px; transition:width 0.4s ease;"></div>
                </div>
                <div style="width:32px; text-align:right; font-weight:700; color:var(--text-primary, #ffffff); font-variant-numeric:tabular-nums;">
                    ${score}
                </div>
            </div>
        `;
    }).join("");

    return `
        <div class="etf-dna-panel" style="background:var(--bg-surface-elevated, rgba(255,255,255,0.02)); border:1px solid var(--border-color, rgba(255,255,255,0.08)); border-radius:12px; padding:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:8px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <i data-lucide="dna" style="width:16px; height:16px; color:var(--accent, #00f2fe);"></i>
                    <h4 style="margin:0; font-size:14px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">ETF DNA Profile</h4>
                </div>
                <span style="font-size:11px; color:var(--text-muted, #94a3b8);">10 Multi-Factor Vectors</span>
            </div>
            <div class="dna-rows-container">
                ${rows}
            </div>
        </div>
    `;
}

export const generateEtfDnaProfile = calculateEtfDna;

if (typeof window !== "undefined") {
    window.calculateEtfDna = calculateEtfDna;
    window.generateEtfDnaProfile = generateEtfDnaProfile;
    window.renderEtfDnaComponentHtml = renderEtfDnaComponentHtml;
}
