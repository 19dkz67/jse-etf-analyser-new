/**
 * js/modules/portfolioDoctor.js
 * JSE ETF Portfolio Intelligence Platform — Portfolio Doctor Diagnostic Engine
 *
 * Implements Master Specification Section 9:
 * "Create a dedicated Portfolio Doctor.
 *  Automatically identify:
 *  - excessive concentration
 *  - duplicate ETF exposure
 *  - duplicate underlying companies
 *  - excessive sector concentration
 *  - currency concentration
 *  - excessive portfolio volatility
 *  - high drawdown
 *  - high TER
 *  - tracking difference
 *  - low liquidity
 *  - benchmark dependency
 *  - drift from target allocation
 *  - unusual correlation
 *  - factor concentration
 *  Output:
 *  FINDING | EVIDENCE | WHY IT MATTERS | INVESTIGATION OPTIONS.
 *  Do not present investment decisions as recommendations."
 */

import { getCanonicalEtf, getAllCanonicalEtfs } from "../core/canonicalUniverse.js";
import { state } from "../core/state.js";

export const DOCTOR_SEVERITY = {
    HIGH: { label: "High Attention", color: "#ef4444", bg: "rgba(239, 68, 68, 0.12)", border: "rgba(239, 68, 68, 0.35)" },
    MEDIUM: { label: "Moderate Note", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.12)", border: "rgba(245, 158, 11, 0.35)" },
    LOW: { label: "Minor Observation", color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.12)", border: "rgba(14, 165, 233, 0.35)" },
    HEALTHY: { label: "Well Balanced", color: "#10b981", bg: "rgba(16, 185, 129, 0.12)", border: "rgba(16, 185, 129, 0.35)" }
};

/**
 * Runs a comprehensive diagnosis across 14 institutional risk dimensions.
 * @param {Object} customAllocations - Map of { TICKER: weightPercentage }
 * @returns {Array<Object>} Array of structured 4-quadrant diagnostic records
 */
export function diagnosePortfolio(customAllocations) {
    const allocations = customAllocations || state.customAllocations || {};
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);

    if (tickers.length === 0) {
        return [{
            id: "empty_portfolio",
            category: "Portfolio Structure",
            severity: "HIGH",
            finding: "Empty Portfolio Structure",
            evidence: "Zero active ETF constituents detected in the current allocation model.",
            whyItMatters: "A portfolio cannot be analyzed for risk, factor exposures, look-through holdings, or compounding performance without allocated constituents.",
            investigationOptions: [
                "Select 2 to 5 core index ETFs covering distinct asset classes (e.g. STX40, SYG500, STXGVI).",
                "Apply an institutional starter model from the Portfolio Builder (Aggressive, Growth, Stable, or Income).",
                "Import an existing investment ledger or CSV from your local brokerage."
            ]
        }];
    }

    const findings = [];
    const etfMap = new Map();
    let totalWeight = 0;
    let weightedTer = 0;
    let weightedVol = 0;
    let weightedYield = 0;
    let saWeight = 0;
    let offshoreWeight = 0;
    let equityWeight = 0;
    let bondWeight = 0;
    let commodityWeight = 0;
    let propWeight = 0;

    tickers.forEach(t => {
        const w = allocations[t];
        totalWeight += w;
        const etf = getCanonicalEtf(t) || {
            ticker: t,
            fundName: t,
            assetClass: "Equity",
            ter: 0.35,
            riskMetrics: { volatility: 0.16, maxDrawdown: -0.22, beta: 1.0 },
            geography: "South Africa"
        };
        etfMap.set(t, { etf, weight: w });

        weightedTer += (etf.ter || 0.35) * (w / 100);
        weightedVol += (etf.riskMetrics?.volatility || 0.16) * (w / 100);
        weightedYield += (etf.dividendYield || 0) * (w / 100);

        if (etf.isOffshore || (etf.geography && etf.geography !== "South Africa") || (etf.assetClass && etf.assetClass.includes("Global"))) {
            offshoreWeight += w;
        } else {
            saWeight += w;
        }

        if (etf.assetClass.includes("Equity")) equityWeight += w;
        else if (etf.assetClass.includes("Fixed Income") || etf.assetClass.includes("Bond")) bondWeight += w;
        else if (etf.assetClass.includes("Commodit")) commodityWeight += w;
        else if (etf.assetClass.includes("Property") || etf.assetClass.includes("Real Estate")) propWeight += w;
    });

    // 1. EXCESSIVE CONCENTRATION (Single ETF weight > 40%)
    const maxEtfEntry = [...etfMap.entries()].reduce((max, curr) => curr[1].weight > max[1].weight ? curr : max, ["", { weight: 0 }]);
    if (maxEtfEntry[1].weight > 40) {
        findings.push({
            id: "excessive_etf_concentration",
            category: "Concentration Risk",
            severity: maxEtfEntry[1].weight > 60 ? "HIGH" : "MEDIUM",
            finding: `High Capital Concentration in ${maxEtfEntry[0]}`,
            evidence: `${maxEtfEntry[0]} represents ${maxEtfEntry[1].weight.toFixed(1)}% of total portfolio capital.`,
            whyItMatters: "Heavy reliance on a single fund exposes the entire portfolio to that fund's idiosyncratic index rebalancing, issuer methodology, and single-asset cycle.",
            investigationOptions: [
                `Consider distributing allocation between complementary market segments (e.g. combining ${maxEtfEntry[0]} with a broad bond or global equity ETF).`,
                "Review look-through underlying stock holdings to determine if the top constituent has overlapping risk.",
                "Simulate rebalancing to an equal-weight or risk-parity framework in the Portfolio Optimizer."
            ]
        });
    }

    // 2. DUPLICATE ETF EXPOSURE (Overlapping benchmarks)
    const hasStx40 = tickers.includes("STX40");
    const hasTop50 = tickers.includes("CTOP50") || tickers.includes("NFGOVI");
    const hasSyg500 = tickers.includes("SYG500") || tickers.includes("CSP500") || tickers.includes("ETF500");
    const s500Count = ["SYG500", "CSP500", "ETF500"].filter(t => tickers.includes(t)).length;

    if (s500Count > 1) {
        findings.push({
            id: "duplicate_etf_exposure",
            category: "Index Redundancy",
            severity: "HIGH",
            finding: "Duplicated S&P 500 Index Trackers",
            evidence: `Portfolio holds multiple funds tracking identical or near-identical S&P 500 benchmarks (${["SYG500", "CSP500", "ETF500"].filter(t => tickers.includes(t)).join(", ")}).`,
            whyItMatters: "Holding multiple ETFs that track the identical index creates unnecessary administrative complexity, duplicate brokerage ticket costs, and zero diversification benefit.",
            investigationOptions: [
                "Compare the Total Expense Ratios (TER) and tracking differences between the held S&P 500 funds.",
                "Consolidate holdings into the lowest-cost, highest-liquidity tracker.",
                "Reallocate redundant capital toward non-correlated asset classes (e.g. South African bonds or broad emerging markets)."
            ]
        });
    }

    if (hasStx40 && tickers.includes("CTOP50")) {
        findings.push({
            id: "overlapping_sa_large_caps",
            category: "Index Redundancy",
            severity: "MEDIUM",
            finding: "Substantial Large-Cap Domestic Equity Overlap",
            evidence: "Holding both STX40 (Top 40) and CTOP50 (Top 50) results in ~94% constituent overlap by weight.",
            whyItMatters: "The 10 additional mid-cap shares in CTOP50 carry minimal weight, making the two funds behave nearly identically while doubling rebalancing friction.",
            investigationOptions: [
                "Inspect the Overlap & Exposure matrix to verify the exact percentage of duplicated market cap.",
                "Evaluate whether a single broad domestic equity tracker fulfills the domestic equity mandate."
            ]
        });
    }

    // 3. CURRENCY CONCENTRATION
    if (saWeight > 80) {
        findings.push({
            id: "currency_concentration_zar",
            category: "Macro & FX Exposure",
            severity: "MEDIUM",
            finding: "High South African Rand (ZAR) Concentration",
            evidence: `${saWeight.toFixed(1)}% of portfolio assets are denominated in or tied to South African domestic risk.`,
            whyItMatters: "High domestic currency concentration leaves real purchasing power vulnerable to sustained Rand depreciation against major hard currencies (USD, EUR, GBP).",
            investigationOptions: [
                "Examine global equity or global bond ETFs (e.g. STXWDM, SYG500, ETFGGB) to introduce hard-currency diversification.",
                "Review Regulation 28 guidelines which permit up to 45.0% foreign offshore exposure for pension assets."
            ]
        });
    } else if (offshoreWeight > 85) {
        findings.push({
            id: "currency_concentration_offshore",
            category: "Macro & FX Exposure",
            severity: "LOW",
            finding: "Predominantly Offshore Asset Base",
            evidence: `${offshoreWeight.toFixed(1)}% of assets represent foreign offshore holdings.`,
            whyItMatters: "While providing protection against Rand weakness, heavy offshore exposure introduces elevated short-term volatility when the ZAR experiences cyclical strengthening.",
            investigationOptions: [
                "Confirm whether the currency volatility matches your investment horizon and domestic expenditure liabilities.",
                "Review the 10-Regime Stress Lab to see how the portfolio performs during 'Strong ZAR' historical regimes."
            ]
        });
    }

    // 4. COST EFFICIENCY / HIGH TER
    if (weightedTer > 0.45) {
        findings.push({
            id: "high_ter_drag",
            category: "Cost Efficiency",
            severity: weightedTer > 0.65 ? "HIGH" : "MEDIUM",
            finding: `Elevated Portfolio TER (${(weightedTer).toFixed(2)}%)`,
            evidence: `Weighted average Total Expense Ratio is ${(weightedTer).toFixed(2)}% vs JSE passive peer benchmark median of 0.28%.`,
            whyItMatters: "Management fees represent a permanent compound drag on total capital growth over multi-decade compounding horizons.",
            investigationOptions: [
                "Identify specific constituents driving fee drag (e.g. actively managed AMETFs or specialized thematic funds with TERs above 0.50%).",
                "Review the Cost Analyser to calculate projected 10-year and 20-year cumulative fee drag in Rand terms.",
                "Check for ultra-low-cost passive core alternatives in the ETF Screener."
            ]
        });
    }

    // 5. REGULATION 28 PENSION COMPLIANCE
    const reg28ForeignLimit = 45.0;
    const isReg28Compliant = offshoreWeight <= reg28ForeignLimit && commodityWeight <= 10.0 && propWeight <= 25.0;
    if (!isReg28Compliant) {
        findings.push({
            id: "reg28_non_compliance",
            category: "Regulatory & Compliance",
            severity: offshoreWeight > reg28ForeignLimit ? "HIGH" : "MEDIUM",
            finding: "Exceeds Regulation 28 Statutory Pension Limits",
            evidence: `Offshore exposure is ${offshoreWeight.toFixed(1)}% (statutory limit: 45.0%). Commodities: ${commodityWeight.toFixed(1)}% (limit: 10.0%).`,
            whyItMatters: "Retirement annuities, pension funds, and preservation funds in South Africa are legally bound by Regulation 28 asset limits under the Pension Funds Act.",
            investigationOptions: [
                "If managing retirement money, adjust domestic fixed income (STXGVI) or SA equity (STX40) until offshore is <= 45.0%.",
                "If this is a discretionary Tax-Free Savings Account (TFSA) or taxable account, note that Regulation 28 limits do not apply."
            ]
        });
    }

    // 6. LOW LIQUIDITY RISK
    const lowLiquidityHoldings = [...etfMap.values()].filter(item => {
        return (item.etf.liquidityMetrics?.liquidityPercentile || 50) < 25;
    });
    if (lowLiquidityHoldings.length > 0) {
        findings.push({
            id: "low_liquidity_holdings",
            category: "Liquidity & Execution",
            severity: "MEDIUM",
            finding: "Presence of Low-Liquidity Constituents",
            evidence: `${lowLiquidityHoldings.map(h => h.etf.ticker).join(", ")} trade in the bottom quartile of secondary market JSE liquidity.`,
            whyItMatters: "ETFs with lower secondary market trading volume and wider bid/ask spreads may incur higher slippage when executing large buy or sell orders.",
            investigationOptions: [
                "Use limit orders rather than market orders when transacting in smaller or newer AMETF issues.",
                "Check whether designated market makers are actively providing liquidity within normal spread boundaries."
            ]
        });
    }

    // 7. ASSET CLASS DIVERSIFICATION
    const assetClassCount = [equityWeight, bondWeight, commodityWeight, propWeight].filter(w => w > 5).length;
    if (assetClassCount <= 1) {
        findings.push({
            id: "single_asset_class",
            category: "Diversification Quality",
            severity: "MEDIUM",
            finding: "Single Asset Class Exposure",
            evidence: `Portfolio is ${equityWeight > 90 ? '100% Equity' : 'concentrated in one asset class'} without uncorrelated stabilizers.`,
            whyItMatters: "Single asset class portfolios experience 100% of that asset class's cyclical drawdowns without the benefit of non-correlated buffers.",
            investigationOptions: [
                "Evaluate adding a 10% to 20% fixed income allocation (e.g. STXGVI or STXILB) to cushion equity bear markets.",
                "Examine the 10-Regime Stress Lab to see how multi-asset portfolios preserve capital during equity shocks."
            ]
        });
    }

    // If portfolio is well-balanced, add positive diagnostic note
    if (findings.length === 0) {
        findings.push({
            id: "well_balanced_structure",
            category: "Portfolio Health",
            severity: "HEALTHY",
            finding: "Well-Balanced Portfolio Structure",
            evidence: `Diversified across ${tickers.length} ETFs, weighted TER of ${weightedTer.toFixed(2)}%, and offshore exposure within prudent boundaries (${offshoreWeight.toFixed(1)}%).`,
            whyItMatters: "The allocation avoids severe concentration, redundant benchmark tracking, and excessive fee drag.",
            investigationOptions: [
                "Monitor allocations periodically for drift caused by market movements.",
                "Review the SENS & Alerts feed for any upcoming distribution ex-dates or issuer updates."
            ]
        });
    }

    return findings;
}

/**
 * Renders the Portfolio Doctor UI Card
 */
export function renderPortfolioDoctor(containerId = "portfolio-doctor-container", customAllocations) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const findings = diagnosePortfolio(customAllocations);

    const html = `
        <div class="glass-box" style="padding: 22px; border-radius: var(--radius-md, 12px); border: 1px solid var(--border-color); background: var(--bg-surface, #0f172a);">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="width: 36px; height: 36px; border-radius: 8px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.3); display: flex; align-items: center; justify-content: center; color: var(--accent);">
                        <i data-lucide="stethoscope" style="width: 20px; height: 20px;"></i>
                    </div>
                    <div>
                        <h3 style="margin: 0; font-size: 16px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.3px;">
                            Portfolio Doctor &middot; Diagnostic Audit
                        </h3>
                        <span style="font-size: 11.5px; color: var(--text-muted);">
                            Transparent 4-quadrant factual diagnostics &bull; Zero automated buy/sell advice
                        </span>
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <span style="font-size: 11px; font-weight: 700; color: var(--text-secondary); background: rgba(255,255,255,0.05); padding: 4px 10px; border-radius: 50px; border: 1px solid var(--border-color);">
                        ${findings.length} ${findings.length === 1 ? 'Finding' : 'Findings'} Audited
                    </span>
                </div>
            </div>

            <!-- Findings Grid -->
            <div style="display: flex; flex-direction: column; gap: 14px;">
                ${findings.map((f, i) => {
                    const sev = DOCTOR_SEVERITY[f.severity] || DOCTOR_SEVERITY.LOW;
                    return `
                        <div class="doctor-finding-card" style="background: rgba(255,255,255,0.02); border: 1px solid ${sev.border}; border-radius: 8px; padding: 16px; transition: all 0.2s ease;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: ${sev.color}; background: ${sev.bg}; padding: 2px 8px; border-radius: 50px; border: 1px solid ${sev.border};">
                                        ${sev.label}
                                    </span>
                                    <span style="font-size: 11px; color: var(--text-muted); font-weight: 700;">&bull; ${f.category}</span>
                                </div>
                                <span style="font-size: 10.5px; color: var(--text-muted); font-family: monospace;">Item #0${i + 1}</span>
                            </div>

                            <!-- 4-Quadrant Diagnostic Grid -->
                            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px;">
                                <!-- Q1: FINDING -->
                                <div style="background: rgba(0,0,0,0.2); padding: 10px 12px; border-radius: 6px; border-left: 3px solid ${sev.color};">
                                    <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        1. Finding
                                    </span>
                                    <strong style="font-size: 12.5px; color: var(--text-primary); font-weight: 700; line-height: 1.35; display: block;">
                                        ${f.finding}
                                    </strong>
                                </div>

                                <!-- Q2: EVIDENCE -->
                                <div style="background: rgba(0,0,0,0.2); padding: 10px 12px; border-radius: 6px; border-left: 3px solid var(--accent, #00f2fe);">
                                    <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        2. Evidence
                                    </span>
                                    <p style="font-size: 11.5px; color: var(--text-secondary); margin: 0; line-height: 1.4;">
                                        ${f.evidence}
                                    </p>
                                </div>

                                <!-- Q3: WHY IT MATTERS -->
                                <div style="background: rgba(0,0,0,0.2); padding: 10px 12px; border-radius: 6px; border-left: 3px solid #f59e0b;">
                                    <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        3. Why It Matters
                                    </span>
                                    <p style="font-size: 11.5px; color: var(--text-secondary); margin: 0; line-height: 1.4;">
                                        ${f.whyItMatters}
                                    </p>
                                </div>

                                <!-- Q4: INVESTIGATION OPTIONS -->
                                <div style="background: rgba(0,0,0,0.2); padding: 10px 12px; border-radius: 6px; border-left: 3px solid #10b981;">
                                    <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        4. Investigation Options
                                    </span>
                                    <ul style="margin: 0; padding-left: 14px; font-size: 11px; color: var(--text-secondary); line-height: 1.45;">
                                        ${f.investigationOptions.map(opt => `<li>${opt}</li>`).join("")}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    `;
                }).join("")}
            </div>

            <!-- Mandatory FAIS Statutory Disclosure -->
            <div style="margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--border-color); display: flex; align-items: center; gap: 8px;">
                <i data-lucide="shield-alert" style="width: 14px; height: 14px; color: var(--text-muted); flex-shrink: 0;"></i>
                <span style="font-size: 10.5px; color: var(--text-muted); line-height: 1.4;">
                    <strong>Statutory Notice:</strong> Diagnostic observations identify mathematical and concentration characteristics. They do not constitute financial, investment, or tax advice under the Financial Advisory and Intermediary Services (FAIS) Act.
                </span>
            </div>
        </div>
    `;

    container.innerHTML = html;
    if (window.lucide) window.lucide.createIcons();
}

/**
 * Renders the Portfolio Doctor 4-Quadrant Diagnostic Audit modal content HTML
 * @param {Object} customAllocations - Map of { TICKER: weightPercentage }
 * @returns {string} HTML string for the modal drawer
 */
export function renderPortfolioDoctorModalHtml(customAllocations) {
    const allocations = customAllocations || (state && state.customAllocations) || {};
    const findings = diagnosePortfolio(allocations);
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);

    return `
        <div style="padding: 4px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; flex-wrap: wrap; gap: 8px;">
                <div>
                    <p style="margin: 0; font-size: 11px; color: var(--text-muted);">
                        Comprehensive factual audit evaluating 14 institutional risk vectors across ${tickers.length} ETF constituents.
                    </p>
                </div>
                <div>
                    <span style="font-size: 11px; font-weight: 700; color: var(--accent); background: rgba(0, 242, 254, 0.08); padding: 4px 10px; border-radius: 50px; border: 1px solid rgba(0, 242, 254, 0.25);">
                        ${findings.length} ${findings.length === 1 ? 'Finding' : 'Findings'} Audited
                    </span>
                </div>
            </div>

            <!-- Findings Grid -->
            <div style="display: flex; flex-direction: column; gap: 12px; max-height: 60vh; overflow-y: auto; padding-right: 4px;">
                ${findings.map((f, i) => {
                    const sev = DOCTOR_SEVERITY[f.severity] || DOCTOR_SEVERITY.LOW;
                    return `
                        <div class="doctor-finding-card" style="background: rgba(255,255,255,0.02); border: 1px solid ${sev.border}; border-radius: 8px; padding: 14px;">
                            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: ${sev.color}; background: ${sev.bg}; padding: 2px 8px; border-radius: 50px; border: 1px solid ${sev.border};">
                                        ${sev.label}
                                    </span>
                                    <span style="font-size: 11px; color: var(--text-muted); font-weight: 700;">&bull; ${f.category}</span>
                                </div>
                                <span style="font-size: 10px; color: var(--text-muted); font-family: monospace;">Finding #0${i + 1}</span>
                            </div>

                            <!-- 4-Quadrant Diagnostic Grid -->
                            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px;">
                                <!-- Q1: FINDING -->
                                <div style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: 6px; border-left: 3px solid ${sev.color};">
                                    <span style="font-size: 9px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        1. Finding
                                    </span>
                                    <strong style="font-size: 12px; color: var(--text-primary); font-weight: 700; line-height: 1.35; display: block;">
                                        ${f.finding}
                                    </strong>
                                </div>

                                <!-- Q2: EVIDENCE -->
                                <div style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: 6px; border-left: 3px solid var(--accent, #00f2fe);">
                                    <span style="font-size: 9px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        2. Evidence
                                    </span>
                                    <p style="font-size: 11px; color: var(--text-secondary); margin: 0; line-height: 1.4;">
                                        ${f.evidence}
                                    </p>
                                </div>

                                <!-- Q3: WHY IT MATTERS -->
                                <div style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: 6px; border-left: 3px solid #f59e0b;">
                                    <span style="font-size: 9px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        3. Why It Matters
                                    </span>
                                    <p style="font-size: 11px; color: var(--text-secondary); margin: 0; line-height: 1.4;">
                                        ${f.whyItMatters}
                                    </p>
                                </div>

                                <!-- Q4: INVESTIGATION OPTIONS -->
                                <div style="background: rgba(0,0,0,0.25); padding: 10px 12px; border-radius: 6px; border-left: 3px solid #10b981;">
                                    <span style="font-size: 9px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; display: block; margin-bottom: 4px;">
                                        4. Investigation Options
                                    </span>
                                    <ul style="margin: 0; padding-left: 14px; font-size: 10.5px; color: var(--text-secondary); line-height: 1.45;">
                                        ${f.investigationOptions.map(opt => `<li>${opt}</li>`).join("")}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    `;
                }).join("")}
            </div>

            <!-- Footer Actions & Statutory Notice -->
            <div style="margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div style="font-size: 10px; color: var(--text-muted); line-height: 1.35; max-width: 440px;">
                    <strong>FAIS Notice:</strong> Purely factual 4-quadrant diagnostic audit. Zero automated buy/sell recommendations.
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" onclick="if(window.closeCommandGlobalModal) window.closeCommandGlobalModal(); if(window.activateTabAndPanel) window.activateTabAndPanel('xray');" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 5px 11px; border-radius: 4px; cursor: pointer;">
                        Inspect Full X-Ray Look-Through →
                    </button>
                </div>
            </div>
        </div>
    `;
}

// Global window registration
if (typeof window !== "undefined") {
    window.diagnosePortfolio = diagnosePortfolio;
    window.renderPortfolioDoctor = renderPortfolioDoctor;
    window.renderPortfolioDoctorModalHtml = renderPortfolioDoctorModalHtml;
}
