/**
 * js/modules/dividendIntelligence.js
 * JSE ETF Intelligence Platform — Dividend & Income Intelligence Suite
 *
 * Provides institutional cashflow analytics for South African ETF investors:
 * 1. 12-Month Forward Cash Flow Projection (Gross ZAR, 20% DWT deduction, Net ZAR)
 * 2. Seasonal Distribution Calendar (Quarterly / Semi-Annual payment schedules across Jan-Dec)
 * 3. Benchmark Yield Comparison (vs JSE ALSI ~3.8%, SARB Cash ~7.50%, SA CPI ~4.8%)
 * 4. Dividend Quality & Sustainability Rating (0-100)
 * 5. Interactive Dividend & Income Modal
 */

import { state } from "../core/state.js";
export {
    DEFAULT_SA_TAX_ASSUMPTIONS,
    TAX_WRAPPER_PRESETS,
    DIVIDEND_TAX_DISCLAIMER,
    buildTrackedDistributions,
    calculateDistributionTax,
    buildComprehensiveDividendIntelligence,
    detectDividendAlerts,
    forecastPortfolioIncome
} from "./dividendIntelligenceEngine.js";

// JSE ETF Distribution Schedule Patterns
// (Months 1-12 where dividends are traditionally declared and paid)
export const JSE_DISTRIBUTION_PATTERNS = {
    // Quarterly payers (Jan, Apr, Jul, Oct or Mar, Jun, Sep, Dec)
    "STXDIV": [1, 4, 7, 10],
    "STX40": [1, 4, 7, 10],
    "STXIND": [1, 4, 7, 10],
    "STXFIN": [1, 4, 7, 10],
    "STXRES": [1, 4, 7, 10],
    "NFEMOM": [3, 6, 9, 12],
    "CSEOM": [3, 6, 9, 12],
    "SYGP": [3, 6, 9, 12],

    // Listed Property (often semi-annual or quarterly)
    "STXPRO": [2, 5, 8, 11],
    "CSPROP": [2, 5, 8, 11],

    // Government & Corporate Fixed Income (Monthly or Semi-Annual)
    "STXGVI": [1, 7],
    "STXILB": [3, 9],
    "STXTRA": [1, 4, 7, 10],

    // Global / Offshore (often semi-annual or annual distributions in ZAR)
    "SYG500": [6, 12],
    "STXWDM": [6, 12],
    "SYGEU": [6, 12],
    "STXEMG": [6, 12],

    // JSE Listed Equities & SA REITs (Interim & Final cash dividend cycles)
    "FSR": [4, 10],
    "SBK": [4, 9],
    "CPI": [5, 10],
    "ABG": [4, 9],
    "NED": [4, 9],
    "SLM": [4, 9],
    "DSY": [4, 10],
    "OMU": [5, 10],
    "OUT": [3, 9],
    "INL": [6, 12],
    "REM": [4, 11],
    "SHP": [4, 9],
    "CLS": [7, 1],
    "MRP": [6, 12],
    "TFG": [7, 1],
    "WHL": [3, 9],
    "TBS": [6, 12],
    "AVI": [4, 10],
    "BID": [3, 9],
    "BVT": [3, 10],
    "BTI": [2, 5, 8, 11],
    "VOD": [6, 12],
    "MTN": [4, 9],
    "NPN": [11],
    "PRX": [11],
    "GFI": [3, 9],
    "ANG": [3, 9],
    "HAR": [4, 10],
    "AGL": [4, 9],
    "BHG": [3, 10],
    "GLN": [5, 9],
    "IMP": [3, 9],
    "KIO": [3, 8],
    "EXX": [4, 9],
    "SOL": [3, 9],
    "GRT": [6, 11],
    "NRP": [5, 11],
    "RDF": [5, 11],
    "RES": [3, 9],
    "VKE": [6, 12],
    "EQU": [5, 11]
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Evaluates comprehensive dividend and income intelligence for a portfolio
 * @param {Object} params
 * @param {Object} params.allocations - { TICKER: weightPct }
 * @param {Object[]} params.allEtfs - Catalog array
 * @param {number} params.portfolioCapital - Capital in ZAR (default: 100,000)
 * @returns {Object} Dividend intelligence analytics
 */
export function evaluateDividendIntelligence({
    allocations = {},
    allEtfs = [],
    portfolioCapital = 100000
} = {}) {
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    if (tickers.length === 0) return null;

    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    const normalized = {};
    tickers.forEach(t => { normalized[t] = (Number(allocations[t]) / totalWeight) * 100; });

    let weightedYield = 0;
    const constituentIncomes = [];

    // Monthly bucket aggregation for the calendar
    const monthlyGrossZar = new Float64Array(12);

    const equitiesCatalog = (typeof window !== "undefined" && Array.isArray(window.JSE_EQUITIES_CATALOG))
        ? window.JSE_EQUITIES_CATALOG
        : [];

    tickers.forEach(t => {
        const etf = allEtfs.find(e => e.ticker === t) || equitiesCatalog.find(e => e.ticker === t) || {};
        const weightPct = normalized[t];
        const weightFrac = weightPct / 100;
        const etfCapital = portfolioCapital * weightFrac;

        // Dividend yield fallback lookup
        let yieldPct = etf.dividendYield || etf.yield || 0;
        if (yieldPct === 0) {
            // Heuristic fallbacks for well-known income funds if not populated in DB
            if (t === "STXDIV") yieldPct = 5.2;
            else if (t === "STXPRO" || t === "CSPROP") yieldPct = 7.8;
            else if (t === "STXGVI") yieldPct = 9.4;
            else if (t === "STXILB") yieldPct = 4.6;
            else if (t === "STX40") yieldPct = 3.6;
            else if (t === "SYG500" || t === "STXWDM") yieldPct = 1.3;
        }

        weightedYield += weightFrac * yieldPct;
        const annualGross = etfCapital * (yieldPct / 100);

        // Schedule distribution across months
        const payMonths = JSE_DISTRIBUTION_PATTERNS[t] || [6, 12];
        const payCount = payMonths.length;
        const perPayoutGross = annualGross / payCount;

        payMonths.forEach(m => {
            monthlyGrossZar[m - 1] += perPayoutGross;
        });

        constituentIncomes.push({
            ticker: t,
            name: etf.name || t,
            assetClass: etf.assetClass || "Equity",
            weightPct: Number(weightPct.toFixed(1)),
            capitalZar: Math.round(etfCapital),
            dividendYield: Number(yieldPct.toFixed(2)),
            annualGrossZar: Math.round(annualGross),
            distributionFrequency: payCount === 4 ? "Quarterly" : payCount === 2 ? "Semi-Annual" : "Annual",
            payMonths: payMonths.map(m => MONTH_NAMES[m - 1])
        });
    });

    const annualGrossIncomeZar = Math.round(portfolioCapital * (weightedYield / 100));
    // 20% South African Dividend Withholding Tax (DWT)
    const annualDwtZar = Math.round(annualGrossIncomeZar * 0.20);
    const annualNetIncomeZar = annualGrossIncomeZar - annualDwtZar;

    // Build monthly calendar structure
    const monthlyCalendar = [];
    for (let m = 0; m < 12; m++) {
        const gross = Math.round(monthlyGrossZar[m]);
        const net = Math.round(gross * 0.80);
        monthlyCalendar.push({
            monthIndex: m + 1,
            monthName: MONTH_NAMES[m],
            grossZar: gross,
            netZar: net
        });
    }

    // Benchmark spreads
    const JSE_ALSI_YIELD = 3.80;
    const SARB_CASH_RATE = 7.50;
    const SA_INFLATION_RATE = 4.80;

    const spreadVsAlsi = Number((weightedYield - JSE_ALSI_YIELD).toFixed(2));
    const spreadVsSarb = Number((weightedYield - SARB_CASH_RATE).toFixed(2));
    const spreadVsInflation = Number((weightedYield - SA_INFLATION_RATE).toFixed(2));

    // Calculate Dividend Stability & Quality Score (0-100)
    // Factors: Yield reasonableness, asset class diversity, distribution frequency
    let stabilityScore = 65;
    if (weightedYield >= 3.0 && weightedYield <= 8.5) stabilityScore += 15; // Healthy yield zone
    if (constituentIncomes.length >= 3) stabilityScore += 10; // Diversified income sources
    if (constituentIncomes.some(c => c.distributionFrequency === "Quarterly")) stabilityScore += 10;
    if (weightedYield > 12.0) stabilityScore -= 20; // Yield trap danger
    stabilityScore = Math.min(100, Math.max(0, stabilityScore));

    return {
        portfolioCapital,
        weightedYield: Number(weightedYield.toFixed(2)),
        annualGrossIncomeZar,
        annualDwtZar,
        annualNetIncomeZar,
        effectiveTaxRate: 20,
        monthlyCalendar,
        constituentIncomes,
        benchmarks: {
            jseAlsiYield: JSE_ALSI_YIELD,
            sarbCashRate: SARB_CASH_RATE,
            saInflationRate: SA_INFLATION_RATE,
            spreadVsAlsi,
            spreadVsSarb,
            spreadVsInflation
        },
        stabilityScore,
        stabilityRating: stabilityScore >= 80 ? "EXCELLENT" : stabilityScore >= 65 ? "GOOD" : "MODERATE"
    };
}

/**
 * Opens Interactive Dividend & Income Intelligence Modal
 */
export function openDividendIntelligenceModal() {
    const modalId = "dividend-intel-modal";
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement("div");
        modal.id = modalId;
        modal.className = "command-palette-overlay";
        document.body.appendChild(modal);
    }

    const allEtfs = window.etfs || [];
    const alloc = (state && state.customAllocations && Object.keys(state.customAllocations).length > 0)
        ? state.customAllocations
        : { "STXDIV": 40, "STX40": 30, "STXPRO": 15, "STXGVI": 15 };

    let currentCapital = 100000;

    const renderUI = () => {
        const intel = evaluateDividendIntelligence({
            allocations: alloc,
            allEtfs,
            portfolioCapital: currentCapital
        });
        if (!intel) return;

        modal.innerHTML = `
            <div class="command-palette-modal" style="max-width:880px; padding:24px; max-height:92vh; overflow-y:auto; background:var(--card-bg, #111827); border:1px solid var(--border-color, rgba(255,255,255,0.1)); border-radius:12px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px;">
                            <span style="font-size:11px; font-weight:700; color:#2ec282; text-transform:uppercase; letter-spacing:0.5px;">POST-MVP 1 • Income Intelligence</span>
                            <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; background:rgba(46, 194, 130,0.12); color:#2ec282; border:1px solid rgba(46, 194, 130,0.3);">
                                Stability: ${intel.stabilityRating} (${intel.stabilityScore}/100)
                            </span>
                        </div>
                        <h3 style="margin:4px 0 0 0; font-size:22px; font-weight:800; color:var(--text-primary, #fff);">Dividend & Distribution Intelligence</h3>
                    </div>
                    <button id="btn-close-div-modal" style="background:none; border:none; color:var(--text-muted, #9ca3af); cursor:pointer; font-size:22px; padding:4px;">✕</button>
                </div>

                <!-- Capital & Summary Cards -->
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px; margin-bottom:20px;">
                    <div style="background:rgba(46, 194, 130,0.08); border:1px solid rgba(46, 194, 130,0.25); border-radius:8px; padding:12px;">
                        <div style="font-size:10px; font-weight:700; color:#2ec282; text-transform:uppercase;">Portfolio Dividend Yield</div>
                        <div style="font-size:24px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${intel.weightedYield}%
                        </div>
                        <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">
                            ${intel.benchmarks.spreadVsAlsi >= 0 ? '+' : ''}${intel.benchmarks.spreadVsAlsi}% vs JSE ALSI (${intel.benchmarks.jseAlsiYield}%)
                        </div>
                    </div>

                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:12px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Gross Annual Payout</div>
                        <div style="font-size:20px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            R ${intel.annualGrossIncomeZar.toLocaleString()}
                        </div>
                        <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">Pre-tax forward 12-month projection</div>
                    </div>

                    <div style="background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.25); border-radius:8px; padding:12px;">
                        <div style="font-size:10px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase;">Estimated Net Cash (20% DWT)</div>
                        <div style="font-size:20px; font-weight:800; color:var(--accent, #d4a84b); margin-top:2px;">
                            R ${intel.annualNetIncomeZar.toLocaleString()}
                        </div>
                        <div style="font-size:11px; color:var(--text-muted, #9ca3af); margin-top:2px;">-R ${intel.annualDwtZar.toLocaleString()} SA Withholding Tax</div>
                    </div>

                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:12px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Model Portfolio Capital</div>
                        <input type="number" id="div-capital-input" value="${currentCapital}" step="25000" style="background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:#fff; font-size:14px; font-weight:700; width:100%; padding:4px 6px; margin-top:4px;" />
                    </div>
                </div>

                <!-- Monthly Distribution Calendar Waterfall -->
                <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:10px; padding:16px; margin-bottom:20px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                        <h4 style="margin:0; font-size:13px; font-weight:700; color:var(--text-primary, #fff);">Forward 12-Month Distribution Schedule (ZAR)</h4>
                        <span style="font-size:11px; color:var(--text-muted, #9ca3af);">Monthly projected cash inflows</span>
                    </div>

                    <div style="display:grid; grid-template-columns:repeat(12, 1fr); gap:6px; align-items:end; min-height:90px; padding-top:10px;">
                        ${(() => {
                            const maxMonth = Math.max(...intel.monthlyCalendar.map(m => m.grossZar), 1);
                            return intel.monthlyCalendar.map(m => {
                                const barH = Math.max(8, Math.round((m.grossZar / maxMonth) * 65));
                                const hasPay = m.grossZar > 0;
                                return `
                                    <div style="display:flex; flex-direction:column; align-items:center; height:100%; justify-content:flex-end;">
                                        <div style="font-size:9.5px; font-weight:700; color:${hasPay ? '#2ec282' : 'transparent'}; margin-bottom:4px;">
                                            ${hasPay ? `R${m.grossZar}` : ''}
                                        </div>
                                        <div style="width:100%; height:${barH}px; background:${hasPay ? 'var(--accent-gradient, linear-gradient(180deg, #2ec282, #047857))' : 'rgba(255,255,255,0.04)'}; border-radius:3px 3px 0 0;"></div>
                                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); margin-top:6px;">${m.monthName}</div>
                                    </div>
                                `;
                            }).join('');
                        })()}
                    </div>
                </div>

                <!-- Constituent Income Breakdown Table -->
                <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:10px; padding:16px;">
                    <h4 style="margin:0 0 12px 0; font-size:13px; font-weight:700; color:var(--text-primary, #fff);">Constituent Distribution Breakdown</h4>
                    <table style="width:100%; border-collapse:collapse; font-size:12px;">
                        <thead>
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.1); color:var(--text-muted, #9ca3af); text-align:left;">
                                <th style="padding:6px 8px;">Security</th>
                                <th style="padding:6px 8px;">Weight</th>
                                <th style="padding:6px 8px;">Allocated Capital</th>
                                <th style="padding:6px 8px;">Trailing Yield</th>
                                <th style="padding:6px 8px;">Est. Annual Gross</th>
                                <th style="padding:6px 8px;">Frequency</th>
                                <th style="padding:6px 8px;">Payment Months</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${intel.constituentIncomes.map(c => `
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.04); color:var(--text-primary, #fff);">
                                    <td style="padding:8px;"><b style="color:var(--accent, #d4a84b);">${c.ticker}</b></td>
                                    <td style="padding:8px;">${c.weightPct}%</td>
                                    <td style="padding:8px;">R ${c.capitalZar.toLocaleString()}</td>
                                    <td style="padding:8px; color:#2ec282; font-weight:700;">${c.dividendYield}%</td>
                                    <td style="padding:8px; font-weight:700;">R ${c.annualGrossZar.toLocaleString()}</td>
                                    <td style="padding:8px; color:var(--text-secondary, #d1d5db);">${c.distributionFrequency}</td>
                                    <td style="padding:8px; color:var(--text-muted, #9ca3af); font-size:11px;">${c.payMonths.join(', ')}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        `;

        modal.classList.remove("hide");

        const closeBtn = document.getElementById("btn-close-div-modal");
        if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

        const capInput = document.getElementById("div-capital-input");
        if (capInput) {
            capInput.onchange = (e) => {
                currentCapital = parseFloat(e.target.value) || 100000;
                renderUI();
            };
        }
    };

    renderUI();

    modal.onclick = (e) => {
        if (e.target === modal) modal.classList.add("hide");
    };
}

if (typeof window !== "undefined") {
    window.evaluateDividendIntelligence = evaluateDividendIntelligence;
    window.openDividendIntelligenceModal = openDividendIntelligenceModal;
}
