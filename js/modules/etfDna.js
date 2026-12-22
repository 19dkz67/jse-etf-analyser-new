/**
 * js/modules/etfDna.js
 * JSE ETF Intelligence Platform — Interactive ETF DNA Profile
 *
 * Implements Master Prompt Section 8:
 * Evaluates and renders a visual, data-driven ETF DNA panel across 7 bipolar axes:
 * 1. Growth ↔ Income
 * 2. SA ↔ Global
 * 3. Equity ↔ Bonds
 * 4. Low Risk ↔ High Risk
 * 5. Passive ↔ Active
 * 6. Low Cost ↔ High Cost
 * 7. Diversified ↔ Concentrated
 *
 * Also preserves the 10 multi-factor vector breakdown for backward compatibility:
 * (Growth, Income, Risk, Cost Efficiency, Liquidity, Diversification, Global Exposure,
 *  SA Exposure, Momentum, Defensive).
 */

export const DNA_BIPOLAR_AXES = [
    {
        key: "growth_income",
        leftLabel: "Growth",
        rightLabel: "Income",
        leftIcon: "trending-up",
        rightIcon: "coins",
        desc: "Capital appreciation focus vs. cash distribution yield generation.",
        color: "#d4a84b"
    },
    {
        key: "sa_global",
        leftLabel: "SA Domestic",
        rightLabel: "Global Offshore",
        leftIcon: "map-pin",
        rightIcon: "globe",
        desc: "Exposure to domestic South African economy vs. offshore foreign assets.",
        color: "#2ec282"
    },
    {
        key: "equity_bonds",
        leftLabel: "Equities",
        rightLabel: "Bonds / Fixed",
        leftIcon: "pie-chart",
        rightIcon: "landmark",
        desc: "Asset class orientation between equity shares and fixed-interest debt.",
        color: "#38bdf8"
    },
    {
        key: "risk_spectrum",
        leftLabel: "Low Risk",
        rightLabel: "High Risk",
        leftIcon: "shield-check",
        rightIcon: "alert-triangle",
        desc: "Volatility, beta, and historical peak-to-trough drawdown magnitude.",
        color: "#e55661"
    },
    {
        key: "passive_active",
        leftLabel: "Passive Index",
        rightLabel: "Active / Smart Beta",
        leftIcon: "cpu",
        rightIcon: "zap",
        desc: "Pure market-cap indexing vs. active management or factor weighting.",
        color: "#d4a84b"
    },
    {
        key: "cost_spectrum",
        leftLabel: "Low Cost",
        rightLabel: "High Cost",
        leftIcon: "percent",
        rightIcon: "tag",
        desc: "Total Expense Ratio (TER) positioning relative to JSE ETF universe.",
        color: "#f59e0b"
    },
    {
        key: "diversification_spectrum",
        leftLabel: "Diversified",
        rightLabel: "Concentrated",
        leftIcon: "grid",
        rightIcon: "target",
        desc: "Breadth of constituent holdings vs. top-heavy single-name weighting.",
        color: "#6366f1"
    }
];

export const DNA_DIMENSIONS = [
    { key: "growth", label: "Growth", icon: "trending-up", color: "#d4a84b", desc: "Propensity for capital appreciation." },
    { key: "income", label: "Income", icon: "coins", color: "#2ec282", desc: "Yield generation and dividend sustainability." },
    { key: "risk", label: "Risk", icon: "alert-triangle", color: "#e55661", desc: "Historical price volatility and drawdown range." },
    { key: "costEfficiency", label: "Cost Efficiency", icon: "percent", color: "#38bdf8", desc: "Expense ratio competitiveness vs peers." },
    { key: "liquidity", label: "Liquidity", icon: "activity", color: "#6366f1", desc: "Market depth and bid-ask tightness." },
    { key: "diversification", label: "Diversification", icon: "pie-chart", color: "#d4a84b", desc: "Constituent breadth and concentration safety." },
    { key: "globalExposure", label: "Global Exposure", icon: "globe", color: "#3b82f6", desc: "Offshore international economic exposure." },
    { key: "saExposure", label: "SA Exposure", icon: "map-pin", color: "#2ec282", desc: "Domestic South African economy linkage." },
    { key: "momentum", label: "Momentum", icon: "zap", color: "#f59e0b", desc: "6-12 month price velocity and trend strength." },
    { key: "defensive", label: "Defensive", icon: "shield", color: "#22c55e", desc: "Resilience during equity market drawdowns." }
];

/**
 * Calculates data-driven DNA scores (both 10-vector and 7-bipolar axes) for an ETF
 * @param {Object} etf
 * @returns {Object} DNA profile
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

    // 1. Growth Vector (0-100)
    let growth = 50;
    if (assetClass.includes("equity")) {
        growth = r250 > 0.15 ? 88 : (r250 > 0.05 ? 75 : 60);
        if (name.includes("tech") || name.includes("4ir") || name.includes("growth") || ticker.includes("NDQ")) growth = 95;
    } else if (assetClass.includes("bond") || assetClass.includes("cash")) {
        growth = 25;
    }

    // 2. Income Vector (0-100)
    let income = Math.min(95, Math.max(15, Math.round(yieldPct * 1000)));

    // 3. Risk Vector (0-100)
    let risk = Math.min(95, Math.max(15, Math.round(vol * 380)));

    // 4. Cost Efficiency (0-100)
    let costEfficiency = Math.max(20, Math.min(98, Math.round(100 - (ter * 6000))));

    // 5. Liquidity (0-100)
    let liquidity = 70;
    if (["STX40", "SYG500", "GLD", "STXWDM", "NFGOVI"].includes(ticker)) liquidity = 95;
    else if (["satrix", "sygnia", "1nvest", "absa"].includes((etf.issuer || "").toLowerCase())) liquidity = 82;

    // 6. Diversification (0-100)
    let diversification = 65;
    if (name.includes("world") || name.includes("global") || ticker.includes("WDM")) diversification = 92;
    else if (name.includes("top 40") || name.includes("s&p 500") || ticker.includes("500")) diversification = 82;
    else if (assetClass.includes("commodity")) diversification = 28;

    // 7. Global Exposure (0-100)
    let globalExposure = 10;
    if (assetClass.includes("global") || name.includes("world") || name.includes("us ") || name.includes("s&p 500") || ticker.includes("500") || ticker.includes("WDM") || ticker.includes("NDQ")) {
        globalExposure = 95;
    } else if (ticker.includes("GLD")) {
        globalExposure = 60; // Rand hedge commodity
    }

    // 8. SA Exposure (0-100)
    let saExposure = 100 - globalExposure;

    // 9. Momentum (0-100)
    let momentum = Math.min(95, Math.max(15, Math.round(50 + (r250 * 150))));

    // 10. Defensive (0-100)
    let defensive = 35;
    if (assetClass.includes("bond") || assetClass.includes("cash") || ticker === "STXTRA" || ticker === "NFGOVI") defensive = 92;
    else if (ticker === "GLD") defensive = 85;
    else if (yieldPct > 0.07) defensive = 60;

    // ========================================================================
    // Master Prompt Section 8: 7 BIPOLAR SPECTRUM AXES (0 = Full Left, 100 = Full Right)
    // ========================================================================
    
    // Axis 1: Growth (0) ↔ Income (100)
    // Balance between capital appreciation orientation and distribution yield
    const growthIncomePos = Math.min(100, Math.max(0, Math.round((income / (growth + income || 100)) * 100)));

    // Axis 2: SA Domestic (0) ↔ Global Offshore (100)
    const saGlobalPos = globalExposure;

    // Axis 3: Equity (0) ↔ Bonds/Fixed Income (100)
    let equityBondsPos = 10; // Default equity
    if (assetClass.includes("bond") || ticker.includes("GOVI") || ticker.includes("ILBI")) {
        equityBondsPos = 90;
    } else if (assetClass.includes("cash") || ticker.includes("TRA")) {
        equityBondsPos = 95;
    } else if (assetClass.includes("commodity")) {
        equityBondsPos = 50; // Neutral real asset
    }

    // Axis 4: Low Risk (0) ↔ High Risk (100)
    const riskSpectrumPos = risk;

    // Axis 5: Passive Index (0) ↔ Active / Factor (100)
    let passiveActivePos = 15; // JSE ETF universe is primarily passive physical/sampled
    if (name.includes("actively managed") || name.includes("smart") || name.includes("momentum") || name.includes("quality") || name.includes("dividend") || name.includes("enhanc")) {
        passiveActivePos = 75;
    } else if (name.includes("4ir") || name.includes("thematic") || name.includes("shari")) {
        passiveActivePos = 60;
    }

    // Axis 6: Low Cost (0) ↔ High Cost (100)
    // TER from 0.05% (0) to 1.00% (100)
    const costSpectrumPos = Math.min(100, Math.max(0, Math.round((rawTer / 0.85) * 100)));

    // Axis 7: Diversified (0) ↔ Concentrated (100)
    const diversificationSpectrumPos = Math.min(100, Math.max(0, 100 - diversification));

    const bipolarAxes = {
        growth_income: growthIncomePos,
        sa_global: saGlobalPos,
        equity_bonds: equityBondsPos,
        risk_spectrum: riskSpectrumPos,
        passive_active: passiveActivePos,
        cost_spectrum: costSpectrumPos,
        diversification_spectrum: diversificationSpectrumPos
    };

    return {
        // Preserved 10 vectors
        growth,
        income,
        risk,
        costEfficiency,
        liquidity,
        diversification,
        globalExposure,
        saExposure,
        momentum,
        defensive,
        // Master Section 8 Bipolar Axes
        bipolarAxes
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
 * Renders the Section 8 Visual 7-Axis Bipolar ETF DNA Panel
 * @param {Object} etf
 * @returns {string} HTML markup
 */
export function renderBipolarDnaHtml(etf) {
    const dna = calculateEtfDna(etf);
    if (!dna || !dna.bipolarAxes) return "";

    const rows = DNA_BIPOLAR_AXES.map(axis => {
        const val = dna.bipolarAxes[axis.key] ?? 50;
        return `
            <div class="dna-bipolar-row" style="margin-bottom: 12px;" title="${axis.desc}">
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:11px; margin-bottom:4px; font-weight:600;">
                    <span style="color:${val <= 40 ? 'var(--accent, #d4a84b)' : 'var(--text-secondary, #94a3b8)'}; display:flex; align-items:center; gap:4px;">
                        <i data-lucide="${axis.leftIcon}" style="width:12px; height:12px;"></i>
                        ${axis.leftLabel}
                    </span>
                    <span style="font-size:10px; color:var(--text-muted, #64748b); font-variant-numeric:tabular-nums;">
                        ${100 - val}% : ${val}%
                    </span>
                    <span style="color:${val >= 60 ? 'var(--accent, #d4a84b)' : 'var(--text-secondary, #94a3b8)'}; display:flex; align-items:center; gap:4px;">
                        ${axis.rightLabel}
                        <i data-lucide="${axis.rightIcon}" style="width:12px; height:12px;"></i>
                    </span>
                </div>
                <div style="position:relative; height:6px; background:rgba(255,255,255,0.08); border-radius:3px; overflow:hidden;">
                    <!-- Centre marker -->
                    <div style="position:absolute; left:50%; top:0; bottom:0; width:1px; background:rgba(255,255,255,0.2); z-index:1;"></div>
                    <!-- Indicator pin/fill -->
                    <div style="position:absolute; left:0; top:0; bottom:0; width:${val}%; background:linear-gradient(90deg, rgba(212, 168, 75,0.3), ${axis.color}); border-radius:3px; transition:width 0.4s ease;"></div>
                </div>
            </div>
        `;
    }).join("");

    return `
        <div class="etf-dna-bipolar-panel" style="background:var(--bg-surface-elevated, rgba(255,255,255,0.02)); border:1px solid var(--border-color, rgba(255,255,255,0.08)); border-radius:12px; padding:16px;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:8px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <i data-lucide="dna" style="width:16px; height:16px; color:var(--accent, #d4a84b);"></i>
                    <h4 style="margin:0; font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">ETF DNA Spectrum</h4>
                </div>
                <span style="font-size:10px; color:var(--text-muted, #94a3b8);">7 Bipolar Axes</span>
            </div>
            <div class="dna-bipolar-container">
                ${rows}
            </div>
        </div>
    `;
}

/**
 * Renders the complete interactive ETF DNA HTML Component
 * @param {Object} etf 
 * @param {string} mode - "bipolar" or "classic"
 * @returns {string} HTML markup
 */
export function renderEtfDnaComponentHtml(etf, mode = "bipolar") {
    if (mode === "bipolar") {
        return renderBipolarDnaHtml(etf);
    }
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
                    <i data-lucide="dna" style="width:16px; height:16px; color:var(--accent, #d4a84b);"></i>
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
    window.renderBipolarDnaHtml = renderBipolarDnaHtml;
}
