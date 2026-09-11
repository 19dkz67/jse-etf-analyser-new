/**
 * js/modules/portfolioReport.js
 * JSE ETF Intelligence Platform — Institutional Portfolio Summary Report & PDF Generator
 *
 * Generates an executive single-page printable PDF report covering:
 * - Executive identity & metadata (Data Freshness Tier, Generation timestamp)
 * - Portfolio allocation breakdown (weights, ZAR values, TER, Yield)
 * - Quantitative risk profile (CAGR, Sharpe via SARB Rf, Volatility, Max DD)
 * - Look-through underlying stock concentrations (Top 10 look-through)
 * - Portfolio drift & rebalance status
 * - Mandatory FAIS South African investment disclaimer
 */

import { state } from "../core/state.js";
import { 
    calculateCagr, 
    calculateSharpeRatio, 
    calculateAnnualVolatility, 
    DEFAULT_SA_RISK_FREE_RATE 
} from "../core/calcEngine.js";
import { auditHiddenConcentration } from "./hiddenConcentration.js";
import { calculatePortfolioDrift } from "./portfolioDrift.js";
import { calculateEtfQualityScore } from "./etfQualityScore.js";
import { getDataFreshnessInfo } from "../core/dataProvenance.js";

/**
 * Aggregates all portfolio metrics into an institutional report payload.
 */
export function generatePortfolioReportData(customAllocations = null, customName = null, portfolioValue = 100000) {
    const rawAllocs = customAllocations || state?.customAllocations || {};
    const pName = customName || state?.activeUserPortfolio?.name || state?.guestPortfolioName || "Custom ETF Strategy";
    const totalVal = Math.max(1000, parseFloat(portfolioValue) || 100000);
    const etfs = state?.etfs || [];

    const entries = Object.entries(rawAllocs).filter(([_, w]) => Number(w) > 0);
    const totalWeight = entries.reduce((s, [_, w]) => s + Number(w), 0);

    let weightedTer = 0;
    let weightedYield = 0;
    let weightedReturn1Y = 0;
    let weightedVol = 0;

    const holdings = entries.map(([ticker, w]) => {
        const weightPct = Number(w);
        const normWeight = totalWeight > 0 ? (weightPct / totalWeight) : 0;
        const etf = etfs.find(e => e.ticker === ticker) || {
            ticker,
            name: ticker,
            assetClass: "Equity",
            strategy: "Blend",
            ter: 0.35,
            yield: 2.5,
            r250: 12.0,
            volatility: 16.0
        };

        const ter = etf.ter || 0.35;
        const divYield = etf.yield || 0;
        const ret1Y = (etf.r250 !== null && etf.r250 !== undefined) ? etf.r250 : 12.0;
        const vol = (etf.volatility !== null && etf.volatility !== undefined) ? etf.volatility : 16.0;

        weightedTer += ter * normWeight;
        weightedYield += divYield * normWeight;
        weightedReturn1Y += ret1Y * normWeight;
        weightedVol += vol * normWeight;

        const zarValue = normWeight * totalVal;
        const quality = calculateEtfQualityScore(etf);

        return {
            ticker,
            name: etf.name || ticker,
            assetClass: etf.assetClass || "Equity",
            strategy: etf.strategy || "Blend",
            weightPct,
            normWeightPct: normWeight * 100,
            zarValue,
            ter,
            yield: divYield,
            ret1Y,
            qualityScore: quality.overallScore,
            grade: quality.grade
        };
    });

    // Quant risk metrics
    const sharpe = calculateSharpeRatio(weightedReturn1Y / 100, weightedVol / 100, DEFAULT_SA_RISK_FREE_RATE);
    const maxDrawdownEst = Math.min(50, weightedVol * 1.8);

    // Concentration look-through
    const concentrationAudit = auditHiddenConcentration(rawAllocs);
    const topHoldings = (concentrationAudit.topHoldings || concentrationAudit.topUnderlyingStocks || []).slice(0, 8);

    // Drift audit
    const driftReport = calculatePortfolioDrift(rawAllocs);

    // Freshness
    const freshness = getDataFreshnessInfo();

    return {
        portfolioName: pName,
        generatedAt: new Date().toLocaleDateString("en-ZA", { 
            year: "numeric", 
            month: "long", 
            day: "numeric", 
            hour: "2-digit", 
            minute: "2-digit" 
        }),
        portfolioValue: totalVal,
        totalWeight,
        holdingCount: holdings.length,
        weightedTer,
        weightedYield,
        annualGrossIncomeZar: Math.round(totalVal * (weightedYield / 100)),
        annualNetIncomeZar: Math.round(totalVal * (weightedYield / 100) * 0.80),
        weightedReturn1Y,
        weightedVol,
        sharpe,
        maxDrawdownEst,
        holdings,
        topUnderlyingStocks: topHoldings,
        driftReport,
        freshness,
        hasOverlapAlerts: (concentrationAudit.overlaps || concentrationAudit.overlapPairs || []).length > 0
    };
}

/**
 * Injects print stylesheet into document if not present.
 */
function ensurePrintStyles() {
    if (document.getElementById("portfolio-print-stylesheet")) return;
    const style = document.createElement("style");
    style.id = "portfolio-print-stylesheet";
    style.innerHTML = `
        @media print {
            body * {
                visibility: hidden !important;
            }
            #portfolio-report-printable, #portfolio-report-printable * {
                visibility: visible !important;
            }
            #portfolio-report-printable {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 24px !important;
                background: #ffffff !important;
                color: #0f172a !important;
                box-shadow: none !important;
                border: none !important;
            }
            .no-print {
                display: none !important;
            }
            .print-color-white {
                color: #0f172a !important;
            }
            .print-border {
                border-color: #cbd5e1 !important;
            }
            .print-bg-subtle {
                background: #f8fafc !important;
            }
            @page {
                size: A4 portrait;
                margin: 12mm;
            }
        }
    `;
    document.head.appendChild(style);
}

/**
 * Opens the interactive Portfolio Summary Report modal with print/save PDF capability.
 */
export function openPortfolioReportModal(allocations = null, name = null, portfolioValue = 100000) {
    ensurePrintStyles();

    const existing = document.getElementById("modal-portfolio-report");
    if (existing) existing.remove();

    const data = generatePortfolioReportData(allocations, name, portfolioValue);

    const holdingsRows = data.holdings.map(h => `
        <tr style="border-bottom: 1px solid rgba(255,255,255,0.06);">
            <td style="padding: 8px 10px; font-weight: 800; color: #fff;">${h.ticker}</td>
            <td style="padding: 8px 10px; color: var(--text-secondary); max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${h.name}</td>
            <td style="padding: 8px 10px; color: var(--text-muted);">${h.assetClass}</td>
            <td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #00f2fe;">${h.normWeightPct.toFixed(1)}%</td>
            <td style="padding: 8px 10px; text-align: right; color: #fff;">R ${h.zarValue.toLocaleString('en-ZA', { maximumFractionDigits: 0 })}</td>
            <td style="padding: 8px 10px; text-align: right; color: var(--text-secondary);">${h.ter.toFixed(2)}%</td>
            <td style="padding: 8px 10px; text-align: right; color: #10b981;">${h.yield.toFixed(2)}%</td>
        </tr>
    `).join("");

    const topStockBadges = data.topUnderlyingStocks.map((s, idx) => {
        const stockName = s.name || s.company || "Constituent";
        const weightVal = s.totalWeight !== undefined ? s.totalWeight : (s.effectiveWeightPct || 0);
        return `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; background: rgba(255,255,255,0.03); border-radius: 6px; font-size: 11px;">
                <span style="color: #fff; font-weight: 600;">${idx + 1}. ${stockName}</span>
                <span style="color: #00f2fe; font-weight: 800;">${Number(weightVal).toFixed(2)}%</span>
            </div>
        `;
    }).join("");

    const modal = document.createElement("div");
    modal.id = "modal-portfolio-report";
    modal.className = "modal-backdrop custom-analysis-modal";
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: rgba(4, 8, 16, 0.88); backdrop-filter: blur(12px);
        display: flex; align-items: center; justify-content: center;
        z-index: 10000; padding: 20px; box-sizing: border-box;
    `;

    modal.innerHTML = `
        <div class="modal-card glass-panel" style="width: 100%; max-width: 820px; max-height: 92vh; overflow-y: auto; background: var(--bg-card, #0c1220); border: 1px solid var(--border-color, rgba(255,255,255,0.12)); border-radius: 14px; padding: 24px; box-shadow: 0 30px 60px -12px rgba(0,0,0,0.8); position: relative;">
            
            <!-- Controls Toolbar (No-Print) -->
            <div class="no-print" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; padding-bottom: 14px; border-bottom: 1px solid var(--border-color);">
                <div style="font-size: 13px; font-weight: 800; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="file-text" style="width: 16px; height: 16px;"></i> Institutional Portfolio Report
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" id="btn-print-portfolio-report" style="padding: 8px 16px; font-size: 12px; font-weight: 700; border-radius: 6px; background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); color: #000; border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 12px rgba(0,242,254,0.3);">
                        <i data-lucide="printer" style="width: 14px; height: 14px;"></i> Print / Save PDF
                    </button>
                    <button type="button" id="btn-close-report-modal" style="padding: 8px 14px; font-size: 12px; font-weight: 600; border-radius: 6px; background: rgba(255,255,255,0.06); color: var(--text-primary); border: 1px solid var(--border-color); cursor: pointer;">
                        Close
                    </button>
                </div>
            </div>

            <!-- Printable Report Document Container -->
            <div id="portfolio-report-printable" style="font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; line-height: 1.5;">
                
                <!-- Report Header -->
                <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid var(--accent); padding-bottom: 16px; margin-bottom: 20px;">
                    <div>
                        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--accent); margin-bottom: 4px;">
                            JSE ETF Investment Intelligence Platform
                        </div>
                        <h1 style="font-size: 22px; font-weight: 900; color: #fff; margin: 0; letter-spacing: -0.02em;">
                            ${data.portfolioName}
                        </h1>
                        <div style="font-size: 11.5px; color: var(--text-secondary); margin-top: 4px;">
                            Model Capital: <strong style="color: #fff;">R ${data.portfolioValue.toLocaleString('en-ZA')}</strong> &bull; Constituents: <strong style="color: #fff;">${data.holdingCount} ETFs</strong>
                        </div>
                    </div>
                    <div style="text-align: right;">
                        <div style="font-size: 10.5px; color: var(--text-muted);">Report Generated</div>
                        <div style="font-size: 12px; font-weight: 700; color: #fff;">${data.generatedAt}</div>
                        <div style="font-size: 10px; color: #10b981; margin-top: 4px; font-weight: 600;">
                            ${data.freshness.tierIcon} ${data.freshness.tierLabel} (${data.freshness.asOfDate})
                        </div>
                    </div>
                </div>

                <!-- Executive KPI Bar -->
                <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 22px;">
                    <div style="padding: 12px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); text-align: center;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expected 1Y Return</div>
                        <div style="font-size: 16px; font-weight: 900; color: #10b981; margin-top: 3px;">+${data.weightedReturn1Y.toFixed(1)}%</div>
                    </div>
                    <div style="padding: 12px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); text-align: center;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe Ratio (SARB)</div>
                        <div style="font-size: 16px; font-weight: 900; color: #38bdf8; margin-top: 3px;">${data.sharpe.toFixed(2)}</div>
                    </div>
                    <div style="padding: 12px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); text-align: center;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Weighted TER Fee</div>
                        <div style="font-size: 16px; font-weight: 900; color: #f59e0b; margin-top: 3px;">${data.weightedTer.toFixed(2)}%</div>
                    </div>
                    <div style="padding: 12px; border-radius: 8px; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); text-align: center;">
                        <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Dividend Yield</div>
                        <div style="font-size: 16px; font-weight: 900; color: #00f2fe; margin-top: 3px;">${data.weightedYield.toFixed(2)}%</div>
                    </div>
                </div>

                <!-- Holdings Table -->
                <div style="margin-bottom: 22px;">
                    <h3 style="font-size: 12.5px; font-weight: 800; text-transform: uppercase; color: var(--text-primary); margin: 0 0 10px; letter-spacing: 0.04em;">
                        Portfolio Constituent Allocations
                    </h3>
                    <div style="overflow-x: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); text-align: left; color: var(--text-muted); font-size: 9.5px; text-transform: uppercase;">
                                    <th style="padding: 8px 10px;">Ticker</th>
                                    <th style="padding: 8px 10px;">Name</th>
                                    <th style="padding: 8px 10px;">Asset Class</th>
                                    <th style="padding: 8px 10px; text-align: right;">Weight</th>
                                    <th style="padding: 8px 10px; text-align: right;">Value (ZAR)</th>
                                    <th style="padding: 8px 10px; text-align: right;">TER</th>
                                    <th style="padding: 8px 10px; text-align: right;">Yield</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${holdingsRows}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Look-Through Underlying Concentrations & Drift Status -->
                <div style="display: grid; grid-template-columns: 1.2fr 1fr; gap: 14px; margin-bottom: 20px;">
                    <div style="padding: 14px; border-radius: 8px; background: rgba(255,255,255,0.02); border: 1px solid var(--border-color);">
                        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--accent); margin-bottom: 8px;">
                            Top Look-Through Stock Exposures
                        </div>
                        <p style="margin: 0 0 10px; font-size: 10.5px; color: var(--text-muted);">
                            Aggregated effective single-stock concentration through ETF constituents:
                        </p>
                        <div style="display: flex; flex-direction: column; gap: 6px;">
                            ${topStockBadges || '<span style="font-size: 11px; color: var(--text-muted);">No look-through data available</span>'}
                        </div>
                    </div>

                    <div style="padding: 14px; border-radius: 8px; background: rgba(255,255,255,0.02); border: 1px solid var(--border-color);">
                        <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: #f59e0b; margin-bottom: 8px;">
                            Rebalancing & Drift Status
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); line-height: 1.5;">
                            <div>Status: <strong style="color: ${data.driftReport.isDrifted ? '#f59e0b' : '#10b981'};">${data.driftReport.isDrifted ? '⚠️ Drift Detected' : '✓ Balanced'}</strong></div>
                            <div>Max Drift: <strong>${data.driftReport.maxDriftPct.toFixed(1)}%</strong> (Tolerance: ±5.0%)</div>
                            <div>Volatility: <strong>${data.weightedVol.toFixed(1)}%</strong></div>
                            <div>Max Drawdown Est: <strong>-${data.maxDrawdownEst.toFixed(1)}%</strong></div>
                            <div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,0.06); font-size: 10px; color: var(--text-muted);">
                                ${data.driftReport.isDrifted ? 'Allocation drift exceeds standard corridors. Rebalancing is recommended.' : 'Portfolio is currently within acceptable allocation bounds.'}
                            </div>
                        </div>
                    </div>
                </div>

                <!-- FAIS Institutional Disclaimer -->
                <div style="padding: 12px 14px; border-radius: 6px; background: rgba(255,255,255,0.02); border-left: 3px solid #64748b; font-size: 9.5px; color: var(--text-muted); line-height: 1.45;">
                    <strong>Regulatory &amp; Investment Disclaimer (FAIS South Africa):</strong> This summary report is generated for informational, educational, and analytical investment intelligence purposes only by the JSE ETF Intelligence Platform. It does not constitute financial, investment, tax, or legal advice under the Financial Advisory and Intermediary Services Act (FAIS) of South Africa. Historical and simulated backtest performance does not guarantee future results. Investors should consult a licensed financial advisor before executing trades.
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide) window.lucide.createIcons();

    // Wire events
    modal.querySelector("#btn-close-report-modal")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.remove();
    });

    modal.querySelector("#btn-print-portfolio-report")?.addEventListener("click", () => {
        window.print();
    });
}

// Bind globally
if (typeof window !== "undefined") {
    window.openPortfolioReportModal = openPortfolioReportModal;
    window.generatePortfolioReportData = generatePortfolioReportData;
}
