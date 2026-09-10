/**
 * js/modules/explainMetric.js
 * JSE ETF Intelligence Platform — Institutional Methodology & Metrics Explainer
 *
 * Provides transparent mathematical formulas, South African market benchmarks,
 * and plain-English interpretations for all quantitative metrics.
 */

export const METRIC_KNOWLEDGE_BASE = {
    cagr: {
        title: "Compound Annual Growth Rate (CAGR)",
        category: "Return Metrics",
        formula: "CAGR = (End Value / Start Value)^(1 / Years) - 1",
        description: "The smoothed annualized rate of return that would take an investment from its beginning value to its ending balance, assuming profits were reinvested at the end of each year.",
        saContext: "On the JSE, a nominal equity CAGR of 10%–14% is historically typical over long horizons, against South Africa's long-term inflation target band of 3%–6%.",
        ruleOfThumb: "CAGR > 12% indicates robust wealth compounding; CAGR < 6% indicates real purchasing power erosion after domestic inflation."
    },
    volatility: {
        title: "Annualized Volatility (Standard Deviation)",
        category: "Risk Metrics",
        formula: "σ_annual = σ_daily × √(250 JSE Trading Days)",
        description: "Measures the dispersion of daily returns around their average. Higher volatility denotes larger price swings and greater uncertainty.",
        saContext: "The FTSE/JSE Top 40 typically exhibits an annualized volatility between 14% and 18%. Global equity ETFs (e.g., MSCI World in ZAR) often show 16%–22% volatility due to currency fluctuations.",
        ruleOfThumb: "Conservative: < 10% | Moderate: 10%–16% | High Growth: 16%–24% | Aggressive: > 24%."
    },
    sharpe: {
        title: "Sharpe Ratio",
        category: "Risk-Adjusted Performance",
        formula: "Sharpe = (Annual Return - Risk-Free Rate) / Annual Volatility",
        description: "Calculates the excess return generated per unit of total risk. Penalizes both upside and downside volatility equally.",
        saContext: "We benchmark against the current South African Reserve Bank (SARB) risk-free rate of 7.50% (Repo/Cash baseline).",
        ruleOfThumb: "< 0: Underperforming cash | 0.0 – 0.5: Sub-optimal | 0.5 – 1.0: Good | > 1.0: Excellent institutional efficiency."
    },
    sortino: {
        title: "Sortino Ratio",
        category: "Risk-Adjusted Performance",
        formula: "Sortino = (Annual Return - Risk-Free Rate) / Downside Semi-Deviation",
        description: "A variation of the Sharpe ratio that differentiates harmful volatility from beneficial upward volatility by only penalizing downside returns below the threshold.",
        saContext: "Crucial for emerging market and growth ETFs where positive volatility spikes shouldn't be penalized as risk.",
        ruleOfThumb: "Sortino > 1.0 indicates that positive returns heavily outweigh downside drawdown risks."
    },
    var95: {
        title: "Value at Risk (VaR 95% 1-Month)",
        category: "Tail Risk & Capital Preservation",
        formula: "VaR_95% = 1.645 × (σ_annual / √12) - (CAGR / 12)",
        description: "Estimates the maximum expected percentage loss over a 1-month period at a 95% statistical confidence level under normal market conditions.",
        saContext: "In 19 out of 20 months, your monthly portfolio loss should not exceed this percentage.",
        ruleOfThumb: "VaR < 4% = Low drawdown vulnerability | VaR > 8% = Substantial monthly capital volatility."
    },
    maxDrawdown: {
        title: "Maximum Drawdown (Peak-to-Trough)",
        category: "Drawdown Intelligence",
        formula: "Max DD = (Trough Value - Peak Value) / Peak Value",
        description: "The maximum observed loss from a historical peak to a subsequent trough before a new peak is attained.",
        saContext: "During the 2008 Global Financial Crisis and March 2020 COVID crash, the JSE Top 40 experienced drawdowns between -30% and -38%.",
        ruleOfThumb: "Conservative portfolios should target Max DD < 15%; 100% equity portfolios should expect historical Max DDs of -25% to -40%."
    },
    ter: {
        title: "Total Expense Ratio (TER)",
        category: "Cost & Fee Efficiency",
        formula: "TER = (Management Fees + Operating Costs + Custody Fees) / Average Fund Net Asset Value",
        description: "The annual percentage cost deducted directly from the fund's net asset value to manage and administer the ETF.",
        saContext: "JSE index ETFs range from ultra-low (0.10%–0.15% for Top 40 / S&P 500) to thematic/actively managed ETFs (0.45%–0.75%).",
        ruleOfThumb: "A TER saving of 0.50% per year preserves ~15% of your total compounded wealth over a 25-year investment horizon."
    },
    beta: {
        title: "Beta (Market Sensitivity)",
        category: "Benchmark Analysis",
        formula: "β = Covariance(Asset Returns, Benchmark Returns) / Variance(Benchmark Returns)",
        description: "Measures the sensitivity of an ETF's returns relative to movements in the benchmark index (FTSE/JSE Top 40).",
        saContext: "Beta = 1.0 means the fund moves in lockstep with the JSE Top 40. Beta > 1.0 is more volatile than the market; Beta < 1.0 is more defensive.",
        ruleOfThumb: "Fixed income ETFs usually have Beta < 0.2 vs Top 40; high-beta miners and tech have Beta 1.2 – 1.6."
    },
    trackingError: {
        title: "Tracking Error",
        category: "Implementation Quality",
        formula: "TE = Annualized Standard Deviation of (ETF Daily Return - Index Daily Return)",
        description: "Measures how consistently an ETF replicates the daily performance of its underlying index.",
        saContext: "Good physical replication ETFs on the JSE maintain a tracking error < 0.30% per annum.",
        ruleOfThumb: "Tracking Error < 0.25% = Institutional grade | > 0.75% = High cash drag or replication friction."
    }
};

/**
 * Opens an interactive Metric Explainer Modal
 * @param {string} metricId - e.g. 'sharpe', 'cagr', 'volatility', 'var95', 'ter', 'sortino'
 */
export function openMetricExplainer(metricId) {
    const key = (metricId || "").toLowerCase();
    const metric = METRIC_KNOWLEDGE_BASE[key] || {
        title: metricId.toUpperCase(),
        category: "Quantitative Metric",
        formula: "Mathematical formula calibrated against JSE price feeds",
        description: "Standard financial intelligence metric used for portfolio evaluation.",
        saContext: "Evaluated in ZAR currency context against South African Reserve Bank standards.",
        ruleOfThumb: "Higher values typically indicate stronger performance or higher relative risk."
    };

    let existing = document.getElementById("jse-metric-explainer-modal");
    if (existing) existing.remove();

    const modal = document.createElement("div");
    modal.id = "jse-metric-explainer-modal";
    modal.className = "platform-modal-backdrop";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.8); z-index: 10001;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        backdrop-filter: blur(8px);
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 580px; border-radius: 12px; border: 1px solid var(--border-color); background: var(--bg-card); padding: 24px; box-shadow: 0 20px 50px rgba(0,0,0,0.8); position: relative;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 16px; border-bottom: 1px solid var(--border-color); padding-bottom: 12px;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.5px;">
                        ${metric.category}
                    </span>
                    <h3 style="margin: 4px 0 0 0; font-size: 18px; font-weight: 800; color: var(--text-primary);">
                        ${metric.title}
                    </h3>
                </div>
                <button type="button" id="btn-close-explainer" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px;">
                    <i data-lucide="x" style="width: 20px; height: 20px;"></i>
                </button>
            </div>

            <!-- Mathematical Formula Box -->
            <div style="padding: 12px 14px; border-radius: 8px; background: rgba(0, 242, 254, 0.05); border: 1px solid rgba(0, 242, 254, 0.2); margin-bottom: 16px; font-family: monospace; font-size: 11.5px; color: var(--accent);">
                ${metric.formula}
            </div>

            <!-- Plain English Explanation -->
            <div style="margin-bottom: 14px;">
                <div style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Concept &amp; Definition</div>
                <p style="margin: 0; font-size: 12px; color: var(--text-secondary); line-height: 1.5;">
                    ${metric.description}
                </p>
            </div>

            <!-- South African Context -->
            <div style="margin-bottom: 14px; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.02); border-left: 3px solid #10b981;">
                <div style="font-size: 10.5px; font-weight: 700; color: #10b981; text-transform: uppercase; margin-bottom: 4px;">🇿🇦 South African Context</div>
                <p style="margin: 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
                    ${metric.saContext}
                </p>
            </div>

            <!-- Practical Rule of Thumb -->
            <div style="padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.02); border-left: 3px solid #f59e0b; margin-bottom: 18px;">
                <div style="font-size: 10.5px; font-weight: 700; color: #f59e0b; text-transform: uppercase; margin-bottom: 4px;">💡 Investor Rule of Thumb</div>
                <p style="margin: 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.4;">
                    ${metric.ruleOfThumb}
                </p>
            </div>

            <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-color); padding-top: 12px; font-size: 10px; color: var(--text-muted);">
                <span>JSE ETF Intelligence Platform • Methodology Center</span>
                <button type="button" onclick="document.getElementById('jse-metric-explainer-modal')?.remove();" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border-radius: 4px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-primary); cursor: pointer;">
                    Close
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide) window.lucide.createIcons();

    modal.querySelector("#btn-close-explainer")?.addEventListener("click", () => modal.remove());
    modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.remove();
    });
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.openMetricExplainer = openMetricExplainer;
    window.METRIC_KNOWLEDGE_BASE = METRIC_KNOWLEDGE_BASE;
}
