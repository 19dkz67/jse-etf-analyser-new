/**
 * js/modules/etfThesis.js
 * JSE ETF Intelligence Platform — Auto-Generated Analytical Investment Thesis
 *
 * Implements Requirement 8:
 * Generates an evidence-backed, transparent analytical thesis for any ETF:
 * 1. What it does (objective & benchmark)
 * 2. Why investors may consider it (strategic rationale)
 * 3. Core Strengths (cost, diversification, liquidity, tracking)
 * 4. Key Risks & Weaknesses (volatility, currency drag, single-country risk)
 * 5. Portfolio Role (Core, Growth, Income, Defensive, Diversifier, Inflation hedge, Commodity, Tactical, Thematic)
 * 6. Suitable Investor Characteristics (Time horizon, risk appetite, goal)
 */

import { classifyEtf } from "../core/etfTaxonomy.js";

/**
 * Generates a structured analytical investment thesis for an ETF
 * @param {Object} etf 
 * @returns {Object} Thesis breakdown
 */
export function generateEtfInvestmentThesis(etf) {
    if (!etf) return null;

    const taxonomy = classifyEtf(etf) || {
        instrumentType: "ETF",
        assetClass: { label: "Equity" },
        geography: { label: "South Africa", flag: "🇿🇦" },
        strategy: { label: "Passive Index" }
    };

    const ticker = (etf.ticker || "").toUpperCase();
    const name = etf.name || ticker;
    const issuer = etf.issuer || "Fund Issuer";
    const rawTer = typeof etf.ter === "number" ? etf.ter : (parseFloat(etf.ter) || 0.25);
    const terPct = (rawTer > 0.05 ? rawTer : rawTer * 100).toFixed(2);

    const rawYield = typeof etf.yield === "number" ? etf.yield : (parseFloat(etf.yield) || 0);
    const yieldPct = (rawYield > 0.15 ? rawYield : rawYield * 100).toFixed(1);

    const assetClassLabel = taxonomy.assetClass.label;
    const geoLabel = taxonomy.geography.label;

    // 1. What It Does
    let whatItDoes = `Provides liquid JSE exchange exposure to ${name}, structured as a ${taxonomy.instrumentTypeLabel.toLowerCase()}. `;
    if (etf.description && etf.description.length > 20) {
        whatItDoes = etf.description;
    } else {
        whatItDoes += `Designed to replicate the total return of its underlying ${assetClassLabel.toLowerCase()} benchmark across ${geoLabel}.`;
    }

    // 2. Portfolio Role
    let portfolioRoles = ["Core"];
    if (assetClassLabel.includes("Fixed Income") || ticker === "STXTRA") {
        portfolioRoles = ["Defensive", "Income", "Capital Preservation"];
    } else if (assetClassLabel.includes("Commodity") || ticker === "GLD") {
        portfolioRoles = ["Diversifier", "Inflation Hedge", "Commodity"];
    } else if (geoLabel.includes("Global") || geoLabel.includes("United States")) {
        portfolioRoles = ["Growth", "Global Exposure", "Diversifier"];
    } else if (parseFloat(yieldPct) >= 5.0) {
        portfolioRoles = ["Income", "Defensive Yield"];
    } else if (name.toLowerCase().includes("tech") || name.toLowerCase().includes("4ir")) {
        portfolioRoles = ["Growth", "Thematic", "Tactical"];
    }

    // 3. Why Consider It
    const whyConsider = [];
    if (parseFloat(terPct) <= 0.25) {
        whyConsider.push(`Highly competitive Total Expense Ratio (${terPct}%), minimizing long-term fee compounding drag.`);
    }
    if (parseFloat(yieldPct) >= 4.0) {
        whyConsider.push(`Attractive cash flow generation with an annualized historical yield of ${yieldPct}%.`);
    }
    if (geoLabel.includes("Global") || geoLabel.includes("United States")) {
        whyConsider.push(`Critical offshore diversification hedging South African sovereign risk and domestic Rand depreciation.`);
    } else if (geoLabel.includes("South Africa") && assetClassLabel.includes("Equity")) {
        whyConsider.push(`Core domestic anchor offering direct participation in the largest blue-chip dividend-paying enterprises in South Africa.`);
    }
    if (portfolioRoles.includes("Inflation Hedge") || portfolioRoles.includes("Diversifier")) {
        whyConsider.push(`Non-correlated real asset characteristics offering defensive protection during equity market stress.`);
    }

    // 4. Strengths
    const strengths = [
        `Regulated JSE primary listing providing transparent intraday pricing and institutional custody safety.`,
        `Low friction exposure compared to purchasing individual constituent underlying securities directly.`
    ];
    if (parseFloat(terPct) <= 0.35) {
        strengths.push(`Cost efficiency with a TER of ${terPct}% per annum.`);
    }
    if (["STX40", "SYG500", "GLD", "STXWDM"].includes(ticker)) {
        strengths.push(`High trading liquidity with narrow bid-ask market maker spreads.`);
    }

    // 5. Risks & Weaknesses
    const risks = [];
    if (geoLabel.includes("South Africa")) {
        risks.push(`Concentration to South African macroeconomic cycles, local sovereign debt yields, and power infrastructure headwinds.`);
    } else {
        risks.push(`Currency translation risk: Portfolio returns in ZAR will be dampened if the South African Rand strengthens materially.`);
    }
    if (assetClassLabel.includes("Equity")) {
        risks.push(`Equity market volatility: Subject to systematic market drawdowns during global risk-off events.`);
    }
    if (ticker.includes("4IR") || name.toLowerCase().includes("tech")) {
        risks.push(`Valuation multiple sensitivity: Elevated price-to-earnings ratios vulnerable to higher interest rate regimes.`);
    }

    // 6. Suitable Characteristics
    const suitableTraits = [];
    if (portfolioRoles.includes("Growth")) {
        suitableTraits.push("5+ Year Investment Horizon", "Capital Growth Focus", "High Risk Tolerance");
    } else if (portfolioRoles.includes("Income")) {
        suitableTraits.push("Income Seekers", "Moderate Risk Profile", "Regular Distribution Focus");
    } else if (portfolioRoles.includes("Defensive")) {
        suitableTraits.push("Capital Preservation", "Low Risk Profile", "Short-to-Medium Term");
    } else {
        suitableTraits.push("Core Long-Term Wealth Compounding", "Balanced Risk Tolerance", "3+ Year Horizon");
    }

    return {
        ticker,
        name,
        issuer,
        whatItDoes,
        portfolioRoles,
        whyConsider,
        strengths,
        risks,
        suitableTraits,
        taxonomy
    };
}

/**
 * Renders the HTML markup for the complete Investment Thesis Drawer/Panel
 * @param {Object} etf 
 * @returns {string} HTML markup
 */
export function renderEtfInvestmentThesisHtml(etf) {
    const thesis = generateEtfInvestmentThesis(etf);
    if (!thesis) return "";

    const roleBadges = thesis.portfolioRoles.map(r => `
        <span style="display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:6px; background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.25); color:var(--accent, #d4a84b); font-size:11px; font-weight:700;">
            ${r}
        </span>
    `).join(" ");

    const strengthsList = thesis.strengths.map(s => `
        <li style="margin-bottom:6px; color:var(--text-secondary, #cbd5e1); font-size:12px; line-height:1.4;">
            <strong style="color:#2ec282;">✓</strong> ${s}
        </li>
    `).join("");

    const risksList = thesis.risks.map(r => `
        <li style="margin-bottom:6px; color:var(--text-secondary, #cbd5e1); font-size:12px; line-height:1.4;">
            <strong style="color:#e55661;">⚠</strong> ${r}
        </li>
    `).join("");

    const whyList = thesis.whyConsider.map(w => `
        <li style="margin-bottom:6px; color:var(--text-secondary, #cbd5e1); font-size:12px; line-height:1.4;">
            <strong style="color:var(--accent, #d4a84b);">•</strong> ${w}
        </li>
    `).join("");

    return `
        <div class="etf-investment-thesis-panel" style="background:var(--bg-surface-elevated, rgba(255,255,255,0.02)); border:1px solid var(--border-color, rgba(255,255,255,0.08)); border-radius:12px; padding:18px; margin-top:16px;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:12px;">
                <div>
                    <div style="font-size:10px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase; letter-spacing:0.5px;">Institutional Research Summary</div>
                    <h4 style="margin:2px 0 0 0; font-size:16px; font-weight:800;">Investment Thesis: ${thesis.ticker}</h4>
                </div>
                <div style="display:flex; gap:6px; flex-wrap:wrap;">
                    ${roleBadges}
                </div>
            </div>

            <div style="font-size:13px; color:var(--text-secondary, #cbd5e1); line-height:1.5; margin-bottom:14px; background:rgba(255,255,255,0.02); padding:10px 12px; border-radius:8px; border-left:3px solid var(--accent, #d4a84b);">
                ${thesis.whatItDoes}
            </div>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:14px;">
                <div style="background:rgba(46, 194, 130,0.04); border:1px solid rgba(46, 194, 130,0.15); border-radius:8px; padding:12px;">
                    <div style="font-size:11px; font-weight:700; color:#2ec282; text-transform:uppercase; margin-bottom:6px;">Analytical Strengths</div>
                    <ul style="margin:0; padding-left:16px; list-style-type:none;">
                        ${strengthsList}
                    </ul>
                </div>

                <div style="background:rgba(229, 86, 97,0.04); border:1px solid rgba(229, 86, 97,0.15); border-radius:8px; padding:12px;">
                    <div style="font-size:11px; font-weight:700; color:#e55661; text-transform:uppercase; margin-bottom:6px;">Key Risks & Vulnerabilities</div>
                    <ul style="margin:0; padding-left:16px; list-style-type:none;">
                        ${risksList}
                    </ul>
                </div>
            </div>

            <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:12px;">
                <div style="font-size:11px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase; margin-bottom:6px;">Why Investors Consider It</div>
                <ul style="margin:0; padding-left:16px; list-style-type:none;">
                    ${whyList}
                </ul>
                <div style="display:flex; align-items:center; gap:8px; margin-top:10px; border-top:1px solid rgba(255,255,255,0.06); pt:8px; font-size:11px; color:var(--text-muted, #94a3b8);">
                    <span><strong>Target Investor Fit:</strong> ${thesis.suitableTraits.join(" · ")}</span>
                </div>
            </div>
        </div>
    `;
}

export const generateEtfThesis = generateEtfInvestmentThesis;

if (typeof window !== "undefined") {
    window.generateEtfInvestmentThesis = generateEtfInvestmentThesis;
    window.generateEtfThesis = generateEtfThesis;
    window.renderEtfInvestmentThesisHtml = renderEtfInvestmentThesisHtml;
}
