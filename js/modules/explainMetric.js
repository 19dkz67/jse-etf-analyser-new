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
    },
    trackingdifference: {
        title: "Tracking Difference (TD)",
        category: "Implementation Quality",
        formula: "TD = Cumulative ETF Total Return - Cumulative Benchmark Total Return",
        description: "The net difference in total performance between an ETF and its underlying benchmark over a specific horizon. Represents the real-world net impact of management fees (TER), cash drag, trading friction, and dividend withholding tax leakage.",
        saContext: "On the JSE, physical index funds typically exhibit a negative TD of roughly -0.15% to -0.35% per year, matching their TER.",
        ruleOfThumb: "TD close to -TER reflects excellent replication efficiency. Large deviations indicate excessive execution friction or unhedged cash drag."
    },
    hrp: {
        title: "Hierarchical Risk Parity (HRP)",
        category: "Portfolio Optimization",
        formula: "Tree Clustering d_ij = √(0.5(1 - ρ_ij)) → Quasi-Diagonalization → Recursive Variance Bisection",
        description: "A machine learning and graph-theoretic allocation methodology developed by Marcos López de Prado (2016). It builds a hierarchical dendrogram from correlation clusters and allocates capital using inverse cluster variances without ever inverting a covariance matrix.",
        saContext: "Ideal for JSE multi-asset portfolios containing concentrated equities and volatile currency hedges where sample covariance matrices are ill-conditioned.",
        ruleOfThumb: "HRP produces substantially more robust, out-of-sample stable allocations than traditional Markowitz mean-variance optimization."
    },
    cvar: {
        title: "Conditional Value at Risk (CVaR 95% / Expected Shortfall)",
        category: "Tail Risk & Capital Preservation",
        formula: "CVaR_α = -E[ R | R ≤ -VaR_α ]",
        description: "The average expected loss conditional on the portfolio suffering an extreme loss beyond the 95% Value at Risk threshold. Unlike standard VaR, CVaR accounts for the severity of 'fat-tail' market shocks.",
        saContext: "Captures sudden liquidity dislocations like Nenegate (Dec 2015) or the COVID crash (March 2020) where losses exceeded normal distribution bounds.",
        ruleOfThumb: "CVaR 95% < 6% = Low tail vulnerability | CVaR > 12% = Severe downside crash exposure."
    },
    regime: {
        title: "Historical Macroeconomic Regimes",
        category: "Macro Intelligence",
        formula: "Portfolio Regime Return = ∑ w_i × R_i,regime | Historical Date Segment Filtering",
        description: "Evaluates multi-asset ETF resilience across 10 distinct historical macroeconomic environments: Bull/Bear markets, High/Low Inflation, SARB Rate Hikes/Cuts, Rand Strength/Weakness, and Commodity Booms/Slumps.",
        saContext: "Allows South African investors to understand whether offshore ETFs or gold hedges provide positive asymmetric return during domestic sovereign stress.",
        ruleOfThumb: "A resilient portfolio maintains positive expected return or contained drawdowns (< -10%) across at least 8 of the 10 macro regimes."
    },
    factors: {
        title: "Multi-Factor Institutional Exposure",
        category: "Factor Intelligence",
        formula: "Factor Z-Score = (Score - Mean) / StdDev → Standardized 0–100 Percentile",
        description: "Measures exposure across 6 core academic asset pricing factors: Value (cheap valuations/yield), Momentum (trailing trend persistence), Quality (high ROE/clean balance sheet), Size (small-cap tilt), Growth (reinvestment/thematic tech), and Low Volatility (defensive beta).",
        saContext: "Enables investors to look beyond simple top-down asset class labels to assess true underlying style tilts.",
        ruleOfThumb: "Scores > 70 denote strong structural factor tilts; scores near 50 indicate broad market neutral exposure."
    },
    attribution: {
        title: "Return & Euler Risk Attribution",
        category: "Attribution & Decomposition",
        formula: "Return: R_p = ∑ w_i R_i | Risk: σ_p = ∑ w_i × (∂σ_p / ∂w_i) where %CTR_i = (w_i × MCR_i) / σ_p",
        description: "Decomposes portfolio results into constituent drivers: Return attribution explains which individual ETFs, sectors, and currencies generated gains/losses, while Euler decomposition attributes the exact percentage of total portfolio volatility contributed by each asset.",
        saContext: "Crucial for identifying whether high-weight holdings are generating commensurate return or merely injecting excessive risk into the portfolio.",
        ruleOfThumb: "If an asset represents 20% of capital but generates > 50% of total portfolio risk, it requires review."
    },
    ulcer: {
        title: "Ulcer Index",
        category: "Drawdown Intelligence",
        formula: "UI = √( (1 / N) × ∑ (Drawdown_t %)^2 )",
        description: "Measures the depth and duration of price drawdowns from peak. By squaring the drawdowns, the Ulcer Index penalizes severe and protracted crashes much more heavily than brief market pullbacks.",
        saContext: "Reflects the psychological stress experienced by South African investors holding volatile equities through multi-year sideways markets.",
        ruleOfThumb: "UI < 3 = Extremely comfortable / low stress | UI 3–8 = Moderate drawdown stress | UI > 10 = High emotional and capital fatigue."
    },
    calmar: {
        title: "Calmar Ratio",
        category: "Risk-Adjusted Performance",
        formula: "Calmar = Annualized CAGR / |Maximum Historical Drawdown|",
        description: "Relates annualized compound growth to the maximum peak-to-trough capital loss experienced over the same investment horizon.",
        saContext: "A key ratio for assessing whether high return was achieved at the cost of catastrophic drawdown vulnerability.",
        ruleOfThumb: "Calmar > 0.5 = Acceptable efficiency | Calmar > 1.0 = Outstanding recovery and drawdown defense."
    },
    reg28: {
        title: "South African Regulation 28",
        category: "Regulatory Compliance",
        formula: "Max Foreign: 45% | Max Equity: 75% | Max Property: 25% | Max Commodities: 10%",
        description: "Statutory asset allocation limits under the South African Pension Funds Act that govern retirement annuities (RAs), preservation funds, and pension/provident schemes.",
        saContext: "Amended in 2022 to raise the aggregate offshore foreign investment limit from 30% to 45%.",
        ruleOfThumb: "Portfolios holding > 45% offshore ETFs or > 75% equities cannot be held within tax-incentivized retirement annuity wrappers."
    },
    xirr: {
        title: "Money-Weighted Return (XIRR)",
        category: "Portfolio Performance",
        formula: "∑ [ CashFlow_i / (1 + XIRR)^((Date_i - Date_0) / 365.25) ] = 0",
        description: "Calculates your true personal annualised internal rate of return taking into account the exact date and Rand amount of every deposit, withdrawal, and current portfolio value.",
        saContext: "Essential for South African monthly debit-order (DCA) investors because XIRR reflects the timing of your cashflows.",
        ruleOfThumb: "Compare XIRR against TWR: if XIRR > TWR, your contribution timing added value (buying dips)."
    },
    twr: {
        title: "Time-Weighted Return (TWR)",
        category: "Portfolio Performance",
        formula: "TWR = ∏ (1 + r_subperiod) - 1",
        description: "Measures compound portfolio growth across sub-periods while neutralising the impact of external cash deposits and withdrawals.",
        saContext: "Global Institutional Performance Standards (GIPS) mandate TWR for comparing a portfolio fairly against JSE or global benchmarks.",
        ruleOfThumb: "Always use TWR (not raw Rand gain) when comparing your portfolio against the FTSE/JSE Top 40 or S&P 500."
    },
    drip: {
        title: "Dividend Reinvestment Plan (DRIP)",
        category: "Income & Compounding",
        formula: "Reinvested Units = Net Distribution Payout / Reinvestment Price",
        description: "Automatically uses received ETF distributions to purchase additional units, compounding income on top of income over time.",
        saContext: "Inside a South African TFSA, reinvested dividends do NOT count toward your R46,000/yr or R500,000 lifetime contribution cap.",
        ruleOfThumb: "Over 20 years, DRIP often adds 35%–55% more terminal portfolio wealth than withdrawing dividends in cash."
    },
    dwt: {
        title: "South African Dividend Withholding Tax (DWT)",
        category: "South African Tax",
        formula: "Net Local Dividend = Gross Local Dividend × (1 - 0.20)",
        description: "A 20% withholding tax deducted at source on South African equity dividends paid into standard taxable accounts.",
        saContext: "SA Tax-Free Savings Accounts (TFSA) enjoy 0% SA DWT, while REIT distributions and bond interest are taxed at your marginal income rate.",
        ruleOfThumb: "Always review your annual issuer IT3(b) tax certificate to distinguish local dividends, REIT income, interest, and foreign dividends."
    },
    tfsa: {
        title: "SA Tax-Free Savings Account (TFSA)",
        category: "South African Tax",
        formula: "Annual Limit: R46,000 (1 Mar – 28 Feb) | Lifetime Limit: R500,000",
        description: "SARS Section 12T wrapper offering 0% Capital Gains Tax, 0% SA Dividend Withholding Tax, and 0% SA interest tax on qualifying JSE ETFs.",
        saContext: "Exceeding the annual R46,000 or lifetime R500,000 contribution cap triggers a steep 40% SARS penalty tax on the excess.",
        ruleOfThumb: "Prioritise long-horizon growth and high-yielding ETFs inside your TFSA to maximise tax-free compounding."
    },
    mpt: {
        title: "Modern Portfolio Theory (Markowitz MPT)",
        category: "Quantitative Optimisation",
        formula: "σ_p² = wᵀ Σ w  |  Maximise μᵀw - (λ/2) wᵀΣw",
        description: "Nobel Prize-winning framework showing how combining imperfectly correlated assets lowers total portfolio volatility for a given expected return.",
        saContext: "Combining JSE equities, global equities, SA bonds, and gold reduces multi-asset variance well below individual ETF volatilities.",
        ruleOfThumb: "Apply sensible weight caps or Robust/HRP models to avoid overfitting noisy historical return averages."
    },
    blacklitterman: {
        title: "Black-Litterman Optimisation",
        category: "Quantitative Optimisation",
        formula: "E[R] = [(τΣ)⁻¹ + PᵀΩ⁻¹P]⁻¹ [(τΣ)⁻¹Π + PᵀΩ⁻¹Q]",
        description: "Bayesian allocation model starting from market-cap equilibrium returns and smoothly blending explicit investor views by confidence level.",
        saContext: "Produces far more balanced, practical JSE multi-asset weights than unconstrained mean-variance optimisation.",
        ruleOfThumb: "Ideal when you want a disciplined market-weighted core with measured tactical tilts."
    },
    riskparity: {
        title: "Risk Parity (Equal Risk Contribution)",
        category: "Quantitative Optimisation",
        formula: "w_i (Σw)_i = w_j (Σw)_j  ∀ i, j",
        description: "Allocates capital so each asset class contributes an equal share of total portfolio volatility rather than equal Rand weight.",
        saContext: "Prevents volatile equities from silently generating ~90% of risk inside a traditional 60/40 SA balanced portfolio.",
        ruleOfThumb: "Well suited to all-weather portfolios combining equities, SA government bonds, ILBs, and gold."
    },
    montecarlo: {
        title: "Monte Carlo Simulation",
        category: "Stochastic Risk Modelling",
        formula: "S_{t+Δt} = S_t · exp((μ - 0.5σ²)Δt + σ√Δt · Z)",
        description: "Simulates thousands of randomized market return sequences to measure the probability distribution of future wealth and retirement durability.",
        saContext: "Reveals bear-case (10th percentile), median (50th), and bull-case (90th) Rand outcomes across volatile JSE & FX cycles.",
        ruleOfThumb: "Plan conservatively around the 25th–50th percentile outcome rather than optimistic best-case averages."
    },
    correlation: {
        title: "Correlation & Covariance",
        category: "Diversification Analytics",
        formula: "ρ(X,Y) = Cov(X,Y) / (σ_X · σ_Y) ∈ [-1, +1]",
        description: "Measures how closely two ETFs move together. Values near +1 move in lockstep; values near 0 or negative provide strong diversification.",
        saContext: "Pairing domestic JSE equities with offshore trackers, SA government bonds, and physical gold (GLD) lowers portfolio correlation.",
        ruleOfThumb: "Watch for hidden overlap when holding multiple ETFs with pairwise correlation > 0.85."
    },
    alpha: {
        title: "Portfolio Alpha (Excess Return)",
        category: "Benchmarking",
        formula: "Alpha = Portfolio Return (TWR) - Benchmark Return",
        description: "Measures how much a portfolio outperformed or trailed its reference benchmark over the same evaluation window.",
        saContext: "Evaluate JSE portfolios against matched benchmarks (Top 40, All Share, MSCI World, or a Reg 28 blended benchmark).",
        ruleOfThumb: "Consistent positive alpha per unit of tracking error yields a strong Information Ratio (> 0.5)."
    }
};

// Aliases for lowercase and camelCase lookup compatibility
METRIC_KNOWLEDGE_BASE.maxdrawdown = METRIC_KNOWLEDGE_BASE.maxDrawdown;
METRIC_KNOWLEDGE_BASE.trackingerror = METRIC_KNOWLEDGE_BASE.trackingError;
METRIC_KNOWLEDGE_BASE.trackingDifference = METRIC_KNOWLEDGE_BASE.trackingdifference;
METRIC_KNOWLEDGE_BASE.black_litterman = METRIC_KNOWLEDGE_BASE.blacklitterman;
METRIC_KNOWLEDGE_BASE.risk_parity = METRIC_KNOWLEDGE_BASE.riskparity;
METRIC_KNOWLEDGE_BASE.monte_carlo = METRIC_KNOWLEDGE_BASE.montecarlo;

/**
 * Generates an inline contextual "?" help icon button for any financial metric.
 */
export function renderHelpIcon(metricKey, title = null) {
    const k = String(metricKey || "").toLowerCase();
    const label = title || METRIC_KNOWLEDGE_BASE[k]?.title || metricKey;
    return `<button type="button" class="ctx-metric-help-btn" data-explain-metric="${k}" title="Learn how ${label} works &amp; formula" aria-label="Explain ${label}" style="display:inline-flex;align-items:center;justify-content:center;width:15px;height:15px;border-radius:50%;border:1px solid rgba(212, 168, 75,0.4);background:rgba(212, 168, 75,0.1);color:var(--accent,#d4a84b);font-size:9.5px;font-weight:800;cursor:pointer;padding:0;margin-left:4px;vertical-align:middle;line-height:1;">?</button>`;
}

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
            <div style="padding: 12px 14px; border-radius: 8px; background: rgba(212, 168, 75, 0.05); border: 1px solid rgba(212, 168, 75, 0.2); margin-bottom: 16px; font-family: monospace; font-size: 11.5px; color: var(--accent);">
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
            <div style="margin-bottom: 14px; padding: 10px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.02); border-left: 3px solid #2ec282;">
                <div style="font-size: 10.5px; font-weight: 700; color: #2ec282; text-transform: uppercase; margin-bottom: 4px;">🇿🇦 South African Context</div>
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

            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; border-top: 1px solid var(--border-color); padding-top: 12px; font-size: 10px; color: var(--text-muted);">
                <span>JSE ETF Intelligence Platform • Methodology Center</span>
                <div style="display: flex; gap: 8px;">
                    <button type="button" onclick="document.getElementById('jse-metric-explainer-modal')?.remove(); if(window.switchTabTo){window.switchTabTo('help');}else if(window.activateTabAndPanel){window.activateTabAndPanel('help');}" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border-radius: 4px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.35); color: var(--accent); cursor: pointer;">
                        Open Learning Centre &rarr;
                    </button>
                    <button type="button" onclick="document.getElementById('jse-metric-explainer-modal')?.remove();" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border-radius: 4px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-primary); cursor: pointer;">
                        Close
                    </button>
                </div>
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

// Global browser scope binding + delegated click listener for [data-explain-metric] contextual help icons
if (typeof window !== "undefined") {
    window.openMetricExplainer = openMetricExplainer;
    window.renderHelpIcon = renderHelpIcon;
    window.METRIC_KNOWLEDGE_BASE = METRIC_KNOWLEDGE_BASE;
    if (!window._jseExplainMetricDelegated && typeof document !== "undefined") {
        window._jseExplainMetricDelegated = true;
        document.addEventListener("click", (ev) => {
            const btn = ev.target && ev.target.closest ? ev.target.closest("[data-explain-metric]") : null;
            if (!btn) return;
            ev.preventDefault();
            ev.stopPropagation();
            const key = btn.getAttribute("data-explain-metric");
            if (key) openMetricExplainer(key);
        });
    }
}
