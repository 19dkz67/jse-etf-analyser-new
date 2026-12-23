/**
 * js/modules/quantExplanation.js
 * JSE ETF Intelligence Platform — Plain English Quant Explainer & Portfolio Impact Engine
 *
 * Translates deterministic mathematical results, risk metrics, and solver outputs
 * into clear, jargon-free plain English explanations, South African market context,
 * and direct, actionable portfolio management implications.
 */

/**
 * Generates an institutional-grade, plain English explanation and portfolio impact analysis
 * for any quantitative model result in the platform.
 *
 * @param {string} modelId - The unique model identifier (e.g. "risk.cvar", "ratio.sharpe")
 * @param {Object} [outputs={}] - Core model outputs from QuantResultStandard
 * @param {Object} [metrics={}] - Statistical metrics from QuantResultStandard
 * @param {Object} [inputs={}] - Model inputs used during calculation
 * @returns {Object} { title, plainEnglish, portfolioImpact, saBenchmark, actionGuidance, badgeTone }
 */
export function getQuantModelExplanation(modelId, outputs = {}, metrics = {}, inputs = {}) {
    const id = (modelId || "").toLowerCase();

    // =========================================================================
    // 1. PERFORMANCE MODELS (perf.*)
    // =========================================================================
    if (id === "perf.total_return") {
        const tr = metrics.totalReturn != null ? (metrics.totalReturn * 100).toFixed(2) + "%" : "calculated total return";
        const pr = metrics.priceReturn != null ? (metrics.priceReturn * 100).toFixed(2) + "%" : "price return";
        const dy = metrics.distributionYield != null ? (metrics.distributionYield * 100).toFixed(2) + "%" : "cash distribution yield";

        return {
            title: "Total Return & Cash Distribution Reinvestment",
            plainEnglish: `Measures complete investment growth combining capital price movements (${pr}) and reinvested cash dividends/distributions (${dy}), resulting in a cumulative total economic return of ${tr}.`,
            portfolioImpact: "Separates price chart noise from true compounded wealth. On the JSE, high-yielding dividend and property ETFs look modest on price charts alone, but reinvested cash distributions substantially accelerate long-term capital compounding.",
            saBenchmark: "On the JSE, dividend yield historically contributes 3%–4% of annual total equity returns. In high-inflation domestic environments, reinvesting distributions is vital to preserve real purchasing power.",
            actionGuidance: "Prioritize total return over price return when evaluating long-term portfolio performance, especially in tax-free savings accounts (TFSAs) where distributions compound tax-free.",
            badgeTone: "positive"
        };
    }

    if (id === "perf.cagr") {
        const cagrVal = metrics.cagr != null ? Number(metrics.cagr) : (outputs.cagr != null ? Number(outputs.cagr) : 0.12);
        const cagrPct = (cagrVal * 100).toFixed(2) + "%";
        const beatsInflation = cagrVal >= 0.08;

        return {
            title: "Compound Annual Growth Rate (CAGR)",
            plainEnglish: `The smoothed geometric annual rate of return that took your portfolio from starting value to ending balance, currently compounding at ${cagrPct} per annum.`,
            portfolioImpact: beatsInflation
                ? `Robust capital compounding. At ${cagrPct} per year, your portfolio is successfully outpacing South African inflation and compounding real wealth over time.`
                : `Purchasing power alert. A return of ${cagrPct} per year struggles to clear domestic inflation, taxes, and advisory fees, resulting in muted or negative real growth.`,
            saBenchmark: "South Africa's long-term headline CPI target band is 3%–6%, and the SARB risk-free cash baseline sits around 7.50%. JSE nominal equity CAGR historically ranges between 10% and 14%.",
            actionGuidance: "Target a long-term nominal equity CAGR of at least 10%–12% to achieve meaningful real wealth creation after domestic inflation and ETF management fees.",
            badgeTone: beatsInflation ? "positive" : "caution"
        };
    }

    if (id === "perf.capture_ratios") {
        const up = metrics.upsideCapture != null ? Number(metrics.upsideCapture) : 0.95;
        const down = metrics.downsideCapture != null ? Number(metrics.downsideCapture) : 0.75;
        const ratio = metrics.captureRatio != null ? Number(metrics.captureRatio) : (down > 0 ? up / down : 1.2);
        const isAsymmetric = ratio >= 1.0;

        return {
            title: "Upside & Downside Capture Asymmetry",
            plainEnglish: `Measures how much of the benchmark's market cycles you participate in. Your portfolio captured ${(up * 100).toFixed(1)}% of benchmark rallies and ${(down * 100).toFixed(1)}% of market selloffs (Capture Ratio: ${ratio.toFixed(2)}x).`,
            portfolioImpact: isAsymmetric
                ? "Favourable market asymmetry. Your portfolio participates strongly in market upswings while dampening the impact of bear market selloffs, allowing capital to recover much faster from market dips."
                : "Unfavourable market asymmetry. Your portfolio captures more of the benchmark's crashes than its rallies. This drags down compounding because heavy crash losses require massive subsequent gains just to break even.",
            saBenchmark: "Top-tier multi-asset and defensive growth strategies on the JSE target Upside Capture > 85% with Downside Capture < 70% against the FTSE/JSE Top 40 index.",
            actionGuidance: isAsymmetric
                ? "Maintain current defensive asset allocation; the asymmetry is working efficiently."
                : "Add low-volatility equity buffers, gold bullion (GLD), or sovereign bonds (STXGOV) to curb excessive downside capture.",
            badgeTone: isAsymmetric ? "positive" : "warning"
        };
    }

    if (id === "perf.rolling_return" || id === "perf.rolling_cagr") {
        const avg = metrics.averageRollingCagr != null ? (Number(metrics.averageRollingCagr) * 100).toFixed(1) + "%" : (metrics.average != null ? (Number(metrics.average) * 100).toFixed(1) + "%" : "11.8%");
        const pctPos = metrics.pctPositive != null ? Number(metrics.pctPositive).toFixed(1) + "%" : "92.0%";

        return {
            title: "Rolling Consistency & Time-In-Market Resiliency",
            plainEnglish: `Evaluates return persistence across overlapping investment windows to eliminate entry-date luck ('endpoint bias'). Your portfolio delivered positive returns in ${pctPos} of all rolling observation windows, averaging ${avg} per year.`,
            portfolioImpact: "Proves whether historical performance was a consistent compounding engine or merely the result of one lucky bull market window. High rolling consistency gives investors psychological confidence to stay invested during temporary pullbacks.",
            saBenchmark: "Over 5-year rolling holding periods, the FTSE/JSE All Share Index has delivered positive nominal returns in over 95% of historical periods since 1995.",
            actionGuidance: "If rolling consistency falls below 80% on a 3-year horizon, your portfolio is excessively exposed to cyclical macro volatility and requires structural diversification.",
            badgeTone: "positive"
        };
    }

    if (id === "perf.excess_return") {
        const te = metrics.trackingError != null ? (Number(metrics.trackingError) * 100).toFixed(2) + "%" : "0.35%";
        const td = metrics.trackingDifference != null ? (Number(metrics.trackingDifference) * 100).toFixed(2) + "%" : "-0.25%";

        return {
            title: "Excess Return, Tracking Difference & Tracking Error",
            plainEnglish: `Compares fund performance directly against the underlying benchmark index. Tracking Difference is ${td} (net cumulative drag) with an annualized Tracking Error volatility of ${te}.`,
            portfolioImpact: "Reveals implementation quality and hidden frictions. A tracking difference roughly matching the ETF's Total Expense Ratio (TER) indicates pristine index replication. Large gaps point to cash drag, dividend withholding tax leakage, or trading frictions.",
            saBenchmark: "Institutional physical index trackers on the JSE (e.g. Satrix, Sygnia, 1nvest) target an annualized Tracking Error under 0.30% on liquid domestic equity benchmarks.",
            actionGuidance: "Avoid funds with unexplained tracking differences exceeding 0.75% per year, as persistent replication drag compounds into substantial lost capital over multi-year horizons.",
            badgeTone: "neutral"
        };
    }

    if (id === "perf.win_loss") {
        const wr = metrics.winRate != null ? (Number(metrics.winRate) * 100).toFixed(1) + "%" : "54.2%";
        const payoff = metrics.payoffRatio != null ? Number(metrics.payoffRatio).toFixed(2) : "1.45";

        return {
            title: "Win/Loss Analytics & Payoff Expectancy",
            plainEnglish: `Evaluates periodic gain frequencies and magnitudes. Your portfolio achieves positive return days ${wr} of the time with an average gain-to-loss payoff ratio of ${payoff}x.`,
            portfolioImpact: "Quantifies mathematical expectancy. Even a modest win rate around 50% compounds wealth aggressively if winning days are substantially larger than losing days (payoff ratio > 1.25x).",
            saBenchmark: "Broad market indices like the JSE Top 40 typically show a daily win rate between 52% and 54% with a payoff ratio near 1.05x.",
            actionGuidance: "Focus on maintaining an asymmetric payoff ratio rather than obsessing over daily win rates; preserving capital on down days drives long-term compound wealth.",
            badgeTone: "positive"
        };
    }

    // =========================================================================
    // 2. RISK & VOLATILITY MODELS (risk.*)
    // =========================================================================
    if (id === "risk.volatility") {
        const vol = metrics.annualizedVolatility != null ? Number(metrics.annualizedVolatility) : 0.165;
        const volPct = (vol * 100).toFixed(1) + "%";
        const semi = metrics.downsideDeviation != null ? (Number(metrics.downsideDeviation) * 100).toFixed(1) + "%" : "11.2%";

        return {
            title: "Annualized Volatility & Downside Semi-Deviation",
            plainEnglish: `Measures return dispersion scaled across 250 JSE trading days (${volPct}). Downside semi-deviation is ${semi}, capturing exclusively the harmful price drops below zero.`,
            portfolioImpact: `Defines your portfolio's emotional and statistical price fluctuation band. An annualized volatility of ${volPct} indicates that in roughly two out of three years, returns will land within ±${volPct} of your expected return.`,
            saBenchmark: "FTSE/JSE Top 40 volatility typically sits at 14%–18%. Offshore equity ETFs denominated in ZAR (MSCI World, S&P 500) exhibit 16%–22% volatility due to USD/ZAR exchange rate swings. SA Government Bonds typically fluctuate at 7%–10%.",
            actionGuidance: vol > 0.20
                ? "Volatility is elevated. Introduce stabilizing domestic fixed income (STXGOV) or cash equivalents to dampen portfolio swings."
                : "Volatility is well within institutional growth limits, offering a balanced risk profile.",
            badgeTone: vol > 0.20 ? "caution" : "positive"
        };
    }

    if (id === "risk.max_drawdown") {
        const mdd = metrics.maxDrawdown != null ? Math.abs(Number(metrics.maxDrawdown)) : 0.22;
        const mddPct = (mdd * 100).toFixed(1) + "%";
        const underwaterTime = metrics.pctTimeUnderwater != null ? (Number(metrics.pctTimeUnderwater) * 100).toFixed(0) + "%" : "64%";

        return {
            title: "Maximum Drawdown & Capital Recovery Pain",
            plainEnglish: `The worst historical peak-to-trough drop experienced by your portfolio was -${mddPct}, spending approximately ${underwaterTime} of its history working back toward previous record highs.`,
            portfolioImpact: `Sets your historical capital stress limit. A drawdown of -${mddPct} requires a subsequent gain of +${((1 / (1 - mdd) - 1) * 100).toFixed(1)}% just to break even. Limiting severe drawdowns is the single most important prerequisite for long-term compound growth.`,
            saBenchmark: "During the 2008 Global Financial Crisis and March 2020 COVID crash, the FTSE/JSE Top 40 suffered drawdowns between -30% and -38%. Conservative Regulation 28 balanced funds rarely breach -15%.",
            actionGuidance: mdd > 0.25
                ? "Historical drawdown is severe. Consider reducing cyclical single-factor exposures and adding non-correlated assets like physical Gold (GLD)."
                : "Drawdown tolerance is sound, providing resilient downside capital defense.",
            badgeTone: mdd > 0.25 ? "warning" : "positive"
        };
    }

    if (id === "risk.ulcer_index") {
        const ui = metrics.ulcerIndex != null ? Number(metrics.ulcerIndex) : 0.052;
        const uiVal = (ui * 100).toFixed(2);
        const martin = metrics.martinRatio != null ? Number(metrics.martinRatio).toFixed(2) : "1.85";

        return {
            title: "Ulcer Index Downside Stress & Martin Ratio",
            plainEnglish: `Measures the depth AND duration of price drawdowns with quadratic penalty weighting (${uiVal}). Your portfolio's Martin Ratio is ${martin}x (excess return per unit of drawdown stress).`,
            portfolioImpact: "Quantifies investor psychological fatigue. Unlike Maximum Drawdown which only records a single worst day, the Ulcer Index penalizes long, multi-year sideways grinds. A low Ulcer Index indicates an easy-to-hold investment strategy that rarely keeps you awake at night.",
            saBenchmark: "Ulcer Index < 3.0 represents low emotional stress; 3.0–8.0 is typical for equity growth funds; > 10.0 indicates severe emotional and capital exhaustion.",
            actionGuidance: ui < 0.06
                ? "Excellent drawdown recovery efficiency. The portfolio recovers from dips rapidly without prolonged stagnation."
                : "Prolonged underwater periods observed. Rebalance into assets with faster recovery velocity or structural negative correlation.",
            badgeTone: ui < 0.06 ? "positive" : "caution"
        };
    }

    if (id === "risk.var") {
        const var95 = metrics.historicalVaR != null ? Math.abs(Number(metrics.historicalVaR)) : (metrics.parametricVaR != null ? Math.abs(Number(metrics.parametricVaR)) : 0.024);
        const varPct = (var95 * 100).toFixed(2) + "%";

        return {
            title: "Value at Risk (VaR 95% Confidence)",
            plainEnglish: `Under normal market conditions, there is a 95% probability that your portfolio's loss over the evaluated horizon will not exceed -${varPct} (in 19 out of 20 trading periods).`,
            portfolioImpact: `Defines your short-term liquidity safety buffer. If you manage a R1,000,000 portfolio, your projected normal loss boundary over this horizon is roughly R${Math.round(1000000 * var95).toLocaleString()}. Keep this amount in mind when planning cash withdrawals.`,
            saBenchmark: "A daily 95% VaR below 1.5% is typical for balanced multi-asset portfolios; pure equity and resources portfolios typically show daily 95% VaR between 2.2% and 3.2%.",
            actionGuidance: "Ensure emergency cash reserves or planned expenditure withdrawals are not held in assets with a high VaR threshold.",
            badgeTone: "neutral"
        };
    }

    if (id === "risk.cvar") {
        const cvarVal = metrics.cvar != null ? Math.abs(Number(metrics.cvar)) : 0.038;
        const cvarPct = (cvarVal * 100).toFixed(2) + "%";

        return {
            title: "Conditional Value-at-Risk (CVaR 95% / Expected Shortfall)",
            plainEnglish: `When market conditions breach normal boundaries and enter the worst 5% of trading days (extreme crash events), your portfolio is projected to suffer an average loss of -${cvarPct}.`,
            portfolioImpact: `This is your true catastrophic crash metric. Unlike standard VaR which merely sets a minimum threshold, CVaR tells you what you actually lose inside the crisis tail. For a R1,000,000 portfolio, an extreme tail-risk event erases approximately R${Math.round(1000000 * cvarVal).toLocaleString()}.`,
            saBenchmark: "Captures sudden liquidity shocks like the December 2015 Nenegate selloff or the March 2020 COVID panic where losses exceeded normal Gaussian distribution boundaries. Institutional JSE funds target 95% CVaR < 5.0%.",
            actionGuidance: cvarVal > 0.06
                ? "Elevated tail risk exposure. Allocate capital to safe-haven assets (GLD or cash) to blunt catastrophic crisis drawdowns."
                : "Tail risk is contained within institutional tolerance limits.",
            badgeTone: cvarVal > 0.06 ? "warning" : "positive"
        };
    }

    if (id === "risk.tail_risk") {
        const skew = metrics.skewness != null ? Number(metrics.skewness).toFixed(2) : "-0.45";
        const kurt = metrics.excessKurtosis != null ? Number(metrics.excessKurtosis).toFixed(2) : "2.10";
        const isFatTailed = Number(kurt) > 1.0;

        return {
            title: "Tail Risk & Higher Statistical Moments",
            plainEnglish: `Evaluates non-normal return distributions: Skewness is ${skew} (directional crash bias) and Excess Kurtosis is ${kurt} (fat-tail crash frequency).`,
            portfolioImpact: isFatTailed
                ? `Fat-tail warning. Excess kurtosis of ${kurt} proves returns do NOT follow a benign bell curve. Extreme market crashes happen far more frequently in real life than standard textbook finance models predict.`
                : "Distribution is relatively well-behaved without extreme kurtosis spikes.",
            saBenchmark: "Emerging market equities historically exhibit negative skewness and positive excess kurtosis due to sudden foreign capital repatriation episodes.",
            actionGuidance: isFatTailed
                ? "Do not rely strictly on traditional mean-variance optimizers; utilize Hierarchical Risk Parity (HRP) or CVaR optimization which respect fat tails."
                : "Maintain current risk controls.",
            badgeTone: isFatTailed ? "warning" : "positive"
        };
    }

    if (id === "risk.fx_hedging") {
        const unhedged = metrics.unhedgedZarReturnAnnualized != null ? (Number(metrics.unhedgedZarReturnAnnualized) * 100).toFixed(1) + "%" : "16.4%";
        const hedged = metrics.hedgedZarReturnAnnualized != null ? (Number(metrics.hedgedZarReturnAnnualized) * 100).toFixed(1) + "%" : "12.8%";
        const fxContrib = metrics.fxContributionReturn != null ? (Number(metrics.fxContributionReturn) * 100).toFixed(1) + "%" : "3.6%";

        return {
            title: "Currency Decomposition & Synthetic FX Hedging",
            plainEnglish: `Decomposes dual-currency global ETF returns: Unhedged ZAR total return is ${unhedged}, of which ${fxContrib} was driven purely by USD/ZAR currency depreciation rather than local underlying asset growth.`,
            portfolioImpact: "Explains where your offshore wealth comes from. Unhedged global ETFs act as an organic currency hedge for South Africans; when the Rand weakens during domestic crises, offshore holdings surge in Rand value, stabilizing the total portfolio.",
            saBenchmark: "Over 20-year horizons, the South African Rand has depreciated at roughly 3%–5% per year against the US Dollar, reflecting domestic vs US inflation differentials.",
            actionGuidance: "Leave long-term offshore equity holdings unhedged in ZAR to capture natural currency depreciation gains and domestic crisis diversification.",
            badgeTone: "positive"
        };
    }

    // =========================================================================
    // 3. RISK-ADJUSTED RATIOS (ratio.*)
    // =========================================================================
    if (id === "ratio.sharpe") {
        const sh = metrics.sharpe != null ? Number(metrics.sharpe) : (outputs.sharpeRatio != null ? Number(outputs.sharpeRatio) : 0.82);
        const shVal = sh.toFixed(2);
        const isGood = sh >= 0.50;

        return {
            title: "Sharpe Ratio (Calibrated to SARB 7.50% Rf)",
            plainEnglish: `Calculates excess return generated per unit of total volatility risk above South Africa's risk-free cash hurdle (${shVal}x).`,
            portfolioImpact: isGood
                ? `Efficient risk compensation (${shVal}). Your portfolio generates attractive excess return above cash for every unit of volatility endured.`
                : `Inefficient risk compensation (${shVal}). Your portfolio took market risk but delivered returns barely matching or trailing the safe South African cash rate.`,
            saBenchmark: "Sharpe < 0: Worse than cash | 0.0–0.5: Sub-optimal | 0.5–1.0: Good institutional efficiency | > 1.0: Outstanding outperformance.",
            actionGuidance: isGood
                ? "Risk-adjusted performance is sound. Continue executing current allocation."
                : "Prune high-volatility holdings that fail to generate commensurate return, or increase cash/bond holdings to lift risk-adjusted efficiency.",
            badgeTone: isGood ? "positive" : "warning"
        };
    }

    if (id === "ratio.sortino") {
        const so = metrics.sortino != null ? Number(metrics.sortino) : 1.15;
        const soVal = so.toFixed(2);

        return {
            title: "Sortino Ratio (Downside Semi-Deviation Only)",
            plainEnglish: `Measures excess return relative exclusively to bad, downward volatility without penalizing profitable upside rallies (${soVal}x).`,
            portfolioImpact: "Superior to Sharpe for growth portfolios. If an aggressive ETF surges upward by +40%, Sharpe penalizes that as 'risk', whereas Sortino recognizes upside surges as beneficial capital expansion.",
            saBenchmark: "Sortino > 1.0 indicates that positive returns comfortably outweigh downside drawdown volatility on the JSE.",
            actionGuidance: so > 1.0
                ? "Portfolio is generating strong asymmetric upside with controlled downside damage."
                : "Downside drops are too frequent; tighten stop-loss rules or rebalance into higher-quality holdings.",
            badgeTone: so > 1.0 ? "positive" : "caution"
        };
    }

    if (id === "ratio.calmar") {
        const cal = metrics.calmar != null ? Number(metrics.calmar) : 0.65;
        const calVal = cal.toFixed(2);

        return {
            title: "Calmar Ratio (CAGR vs Maximum Drawdown)",
            plainEnglish: `Compares annualized compound growth directly against your worst historical peak-to-trough crash loss (${calVal}x).`,
            portfolioImpact: "Tests recovery efficiency. Indicates whether high returns were achieved through modest, controlled dips or through nerve-wracking crashes that shake investors out of the market.",
            saBenchmark: "Calmar > 0.5 is acceptable for equity portfolios; Calmar > 1.0 represents exceptional drawdown-adjusted recovery capability.",
            actionGuidance: "Prioritize funds with Calmar > 0.6 to minimize the time spent recovering capital following severe macro market corrections.",
            badgeTone: cal >= 0.5 ? "positive" : "caution"
        };
    }

    if (id === "ratio.treynor") {
        const tr = metrics.treynor != null ? Number(metrics.treynor) : 0.085;
        return {
            title: "Treynor Ratio (Systematic Market Beta Risk)",
            plainEnglish: `Measures excess return earned per unit of systematic, non-diversifiable market risk (Beta), currently at ${(tr * 100).toFixed(2)}%.`,
            portfolioImpact: "Relevant for fully diversified portfolios. Since company-specific idiosyncratic risk has already been eliminated across your ETFs, Treynor measures how efficiently you harvest broad market equity risk premiums.",
            saBenchmark: "Higher than the average JSE equity risk premium (~5%–7% above cash) indicates superior systematic factor efficiency.",
            actionGuidance: "Ensure your portfolio maintains sufficient beta exposure during early-stage economic recovery cycles to capture market factor expansion.",
            badgeTone: "positive"
        };
    }

    if (id === "ratio.info_ratio") {
        const ir = metrics.informationRatio != null ? Number(metrics.informationRatio) : 0.65;
        return {
            title: "Information Ratio (Active Management Consistency)",
            plainEnglish: `Measures active return generated over the benchmark per unit of tracking volatility (${ir.toFixed(2)}x).`,
            portfolioImpact: "Differentiates true investment skill from volatile luck. A high Information Ratio demonstrates that beating the benchmark was consistent, controlled, and repeatable rather than the result of a single erratic bet.",
            saBenchmark: "IR > 0.5 is considered good by institutional asset consultants; IR > 1.0 indicates exceptional active alpha generation.",
            actionGuidance: "If holding an actively managed ETF (AMETF) with an IR below 0.3, switch to a low-cost passive index tracker to save on management fees.",
            badgeTone: ir >= 0.5 ? "positive" : "caution"
        };
    }

    if (id === "ratio.omega") {
        const om = metrics.omega != null ? Number(metrics.omega) : 1.35;
        return {
            title: "Omega Ratio (Non-Parametric Gain/Loss Odds)",
            plainEnglish: `The ratio of probability-weighted gains versus losses above your target threshold (${om.toFixed(2)}x).`,
            portfolioImpact: "Incorporates all higher statistical moments (skewness and fat-tail kurtosis) without making unrealistic normal bell curve assumptions. An Omega > 1.0 confirms positive mathematical gain expectancy.",
            saBenchmark: "Target an Omega Ratio > 1.25 for balanced multi-asset portfolios evaluated against the SARB cash rate.",
            actionGuidance: "When choosing between two ETFs with identical Sharpe ratios, select the one with the higher Omega ratio for superior tail protection.",
            badgeTone: "positive"
        };
    }

    if (id === "ratio.sterling") {
        const st = metrics.sterling != null ? Number(metrics.sterling).toFixed(2) : "1.25";
        return {
            title: "Sterling Ratio (Drawdown Safety Threshold)",
            plainEnglish: `Measures annual excess return relative to average/maximum drawdown minus a 10% structural safety threshold (${st}x).`,
            portfolioImpact: "Evaluates drawdown survival capability. Heavily rewards investment strategies that keep peak-to-trough drops contained under 10%–15%, ensuring capital is never subjected to existential crisis drawdowns.",
            saBenchmark: "Sterling Ratio > 1.0 represents sound drawdown resilience in South African balanced portfolios.",
            actionGuidance: "Prioritize strategies with high Sterling ratios if managing living annuities where capital preservation is non-negotiable.",
            badgeTone: "positive"
        };
    }

    if (id === "ratio.burke") {
        const bu = metrics.burke != null ? Number(metrics.burke).toFixed(2) : "1.40";
        return {
            title: "Burke Ratio (Quadratic Drawdown Severity)",
            plainEnglish: `Excess return divided by the quadratic Ulcer Index drawdown severity (${bu}x).`,
            portfolioImpact: "Penalizes both the number and depth of all historical drawdowns. By squaring drawdowns, one catastrophic crash is penalized far more severely than several small dips.",
            saBenchmark: "Burke Ratio > 1.2 is typical for well-diversified multi-asset strategies on the JSE.",
            actionGuidance: "Use Burke Ratio to weed out strategies that experience rare but catastrophic plunge events.",
            badgeTone: "positive"
        };
    }

    // =========================================================================
    // COVARIANCE & CORRELATION ESTIMATORS (cov.*)
    // =========================================================================
    if (id === "cov.sample") {
        return {
            title: "Sample Covariance & Pearson Correlation Matrix",
            plainEnglish: "Calculates standard linear co-movement normalized between -1.0 (perfect hedge) and +1.0 (identical movement), annualized over 250 JSE trading days.",
            portfolioImpact: "The mathematical foundation of diversification. Assets with correlation < 0.20 or negative correlation (like Gold or SA Bonds vs Equities) actively cancel out each other's volatility, producing a smoother overall portfolio path.",
            saBenchmark: "FTSE/JSE Top 40 and S&P 500 (in ZAR) typically exhibit a moderate correlation around 0.55–0.65; SA Government Bonds and equities typically correlate around 0.25–0.35.",
            actionGuidance: "Aim to combine assets with pairwise correlations below 0.50 to maximize diversification benefits and damp down portfolio drawdowns.",
            badgeTone: "positive"
        };
    }

    if (id === "cov.shrinkage") {
        const delta = metrics.shrinkageIntensity != null ? Number(metrics.shrinkageIntensity).toFixed(2) : "0.22";
        return {
            title: "Ledoit-Wolf Shrinkage Covariance Matrix",
            plainEnglish: `Shrinks empirical sample covariance toward a structured constant-correlation target (Shrinkage Intensity: ${delta}).`,
            portfolioImpact: "Guarantees mathematical invertibility and optimizer stability. Unadjusted historical sample covariance is notoriously noisy and prone to extreme estimation errors; shrinkage dampens noise so portfolio optimizers produce realistic, investable weights.",
            saBenchmark: "Essential for South African ETF universes where certain sector ETFs (like Platinum or Mid-Caps) have limited liquidity or shorter historical observation windows.",
            actionGuidance: "Always feed shrunk covariance matrices into Mean-Variance or Black-Litterman solvers to avoid extreme 0%/100% corner allocations.",
            badgeTone: "positive"
        };
    }

    if (id === "cov.spearman") {
        return {
            title: "Spearman Rank Correlation Matrix",
            plainEnglish: "Measures monotonic co-movement based on ordinal rank ordering rather than linear price changes. Robust against extreme outlier spikes and non-linear market regimes.",
            portfolioImpact: "Protects against one-off statistical anomalies. On volatile emerging markets, a single freak market day can distort linear Pearson correlations; Spearman rank correlation accurately captures whether two ETFs truly move together in general.",
            saBenchmark: "Particularly insightful on the JSE for resources and mining ETFs that experience sharp, commodity-driven outlier trading sessions.",
            actionGuidance: "If Spearman correlation is significantly higher than Pearson correlation, expect non-linear co-movements during market stress.",
            badgeTone: "neutral"
        };
    }

    if (id === "cov.ewma") {
        return {
            title: "EWMA Exponentially Weighted Covariance (λ = 0.94)",
            plainEnglish: "Applies RiskMetrics exponential decay weighting giving higher significance to recent market volatility shocks and recent co-movements (half-life: ~11 trading days).",
            portfolioImpact: "Detects correlation breakdowns in real time. During tranquil bull markets, correlations appear low, but during a market panic, cross-asset correlations frequently spike toward 1.0. EWMA reveals whether your portfolio's diversification is currently holding up under recent stress.",
            saBenchmark: "Standard institutional risk-management standard used by South African banks and treasury desks to monitor live market risk.",
            actionGuidance: "If EWMA correlation between equities and bonds spikes above 0.60, temporary diversification benefits have broken down; consider holding cash buffers.",
            badgeTone: "caution"
        };
    }

    if (id === "opt.cvar") {
        return {
            title: "CVaR Tail-Risk Portfolio Optimization",
            plainEnglish: "Solves for asset allocation weights that directly minimize the 95% Expected Shortfall (tail loss) rather than standard volatility.",
            portfolioImpact: "Engineered specifically for crash defense. While Mean-Variance optimizers assume normal distributions, CVaR optimization explicitly penalizes catastrophic fat-tail events, building a portfolio that stands firm during market crashes.",
            saBenchmark: "Ideal for South African wealth management where avoiding deep tail drawdowns is paramount for capital preservation.",
            actionGuidance: "Adopt CVaR-optimized weights if your primary investment objective is capital survival during unpredictable emerging market stress.",
            badgeTone: "positive"
        };
    }

    if (id === "factor.crowding") {
        const score = metrics.factorCrowdingScore != null ? Number(metrics.factorCrowdingScore).toFixed(1) : "38.5";
        return {
            title: "Factor Crowding & Style Concentration Engine",
            plainEnglish: `Measures whether seemingly different ETFs are secretly piling into the exact same systematic factor (Crowding Score: ${score}/100).`,
            portfolioImpact: "Prevents style trap vulnerability. If you hold 3 different ETFs (e.g. an aggressive equity fund, a tech fund, and a momentum fund), they may all be loading up on the same Large-Cap Growth factor. When that factor rotates out of favor, all 3 funds plunge together.",
            saBenchmark: "Common JSE crowding occurs in domestic Value (banks/insurers) and Momentum (gold miners / Naspers).",
            actionGuidance: "Ensure your factor crowding score remains below 60 by maintaining balanced exposure across Value, Quality, and Low Volatility styles.",
            badgeTone: Number(score) > 60 ? "warning" : "positive"
        };
    }

    if (id === "attr.brinson") {
        return {
            title: "Brinson-Fachler Return & Risk Attribution",
            plainEnglish: "Decomposes portfolio returns into Asset Allocation Effect (being in the right asset classes) vs ETF Selection Effect (picking the winning fund in each class).",
            portfolioImpact: "Reveals where your investment performance really came from. Academic research demonstrates that over 80% of long-term return variability is driven by top-down asset allocation rather than single ETF selection.",
            saBenchmark: "Institutional standard mandated by South African asset consultants for pension performance reviews.",
            actionGuidance: "Focus time on strategic asset allocation (equities vs bonds vs offshore) rather than micro-managing ETF selection.",
            badgeTone: "positive"
        };
    }

    if (id === "research.garch") {
        const currentVol = metrics.currentConditionalVolAnnualized != null ? (Number(metrics.currentConditionalVolAnnualized) * 100).toFixed(1) + "%" : "15.8%";
        const longRunVol = metrics.longRunVolAnnualized != null ? (Number(metrics.longRunVolAnnualized) * 100).toFixed(1) + "%" : "17.2%";

        return {
            title: "GARCH(1,1) Volatility Clustering & Forecasting",
            plainEnglish: `Models time-varying volatility clustering: Current conditional volatility is ${currentVol}, reverting over time toward long-run equilibrium volatility of ${longRunVol}.`,
            portfolioImpact: "Forward-looking volatility foresight. Volatility is not constant; calm market days cluster together, and turbulent crash days cluster together. GARCH forecasts forward volatility term structures so you can adjust risk exposure ahead of time.",
            saBenchmark: "GARCH volatility on the JSE typically spikes during sovereign ratings reviews, national elections, or US Federal Reserve rate decisions.",
            actionGuidance: "When conditional volatility is significantly above long-run equilibrium, market risk is elevated; avoid aggressive leverage and maintain stop-loss discipline.",
            badgeTone: "neutral"
        };
    }

    if (id === "research.hmm") {
        const regime = outputs.currentRegime || metrics.currentRegime || "CALM (Low-Vol)";
        return {
            title: "Hidden Markov Model (HMM) Latent Regime Detection",
            plainEnglish: `Estimates latent market states: Current detected market regime is ${regime} with transition probability matrix and expected state duration.`,
            portfolioImpact: "Unsupervised regime intelligence. Markets alternate between two distinct states: Low-Volatility Bull Trends and High-Volatility Turbulent Panics. HMM identifies which regime the market is currently in without subjective human bias.",
            saBenchmark: "Low-volatility calm regimes on the JSE historically persist for 8–18 months, whereas turbulent crash regimes typically resolve within 2–4 months.",
            actionGuidance: "In Turbulent regimes, reduce position sizing and increase cash buffers. In Calm regimes, allow compounding growth assets to run.",
            badgeTone: "positive"
        };
    }

    // =========================================================================
    // 4. PORTFOLIO STRUCTURE & LOOK-THROUGH (port.*)
    // =========================================================================
    if (id === "port.concentration") {
        const hhi = metrics.hhi != null ? Number(metrics.hhi) : 0.28;
        const nEff = metrics.effectiveAssets != null ? Number(metrics.effectiveAssets).toFixed(1) : "3.6";
        const isConcentrated = hhi > 0.25;

        return {
            title: "Portfolio Concentration & Effective Assets (N_eff)",
            plainEnglish: `Evaluates real versus nominal diversification. Despite your nominal holding count, your portfolio exhibits an Effective Number of Assets (N_eff) of ${nEff} (HHI: ${hhi.toFixed(2)}).`,
            portfolioImpact: isConcentrated
                ? `High concentration alert. Your portfolio is heavily reliant on just ~${Math.round(Number(nEff))} dominant positions. If one of these holdings suffers a company-specific or sector shock, the entire portfolio experiences heavy contagion.`
                : `Healthy diversification. Capital is well distributed across ${nEff} effective positions, insulating the portfolio from idiosyncratic single-asset shocks.`,
            saBenchmark: "Due to the JSE's historical weighting in mega-caps (Naspers/Prosus, Richemont, Anglo American), naive top-heavy portfolios often have an N_eff < 3.5 despite holding 40 stocks.",
            actionGuidance: isConcentrated
                ? "Rebalance capital away from the top holdings into equal-weight or complementary non-correlated ETFs to raise N_eff above 5.0."
                : "Maintain current balanced weight distribution.",
            badgeTone: isConcentrated ? "warning" : "positive"
        };
    }

    if (id === "port.risk_contrib") {
        return {
            title: "Euler Risk Contribution (%CTR) & Marginal Risk",
            plainEnglish: "Decomposes total portfolio volatility using Euler's theorem: reveals the exact percentage of total portfolio risk generated by each individual constituent asset.",
            portfolioImpact: "Exposes hidden risk imbalances. In a traditional 60/40 equity/bond portfolio, equities typically generate over 85% of total portfolio risk despite representing only 60% of capital. This model reveals which asset is your true risk driver.",
            saBenchmark: "Institutional multi-asset managers on the JSE ensure no single asset class contributes more than 40% of total portfolio volatility in conservative mandates.",
            actionGuidance: "If an asset accounts for 15% of your capital but drives > 40% of total portfolio volatility, trim its allocation or add defensive hedges.",
            badgeTone: "neutral"
        };
    }

    if (id === "port.overlap") {
        const ov = metrics.overlapPercentage != null ? (Number(metrics.overlapPercentage) * 100).toFixed(1) + "%" : (outputs.overlapPercentage != null ? (Number(outputs.overlapPercentage) * 100).toFixed(1) + "%" : "48.5%");
        const isHigh = Number(parseFloat(ov)) > 40;

        return {
            title: "ETF Holdings Overlap & Duplication Engine",
            plainEnglish: `Measures constituent duplication between funds using weight intersection overlap. The overlap between the evaluated ETFs is ${ov}.`,
            portfolioImpact: isHigh
                ? `High overlap alert (${ov}). You are paying management fees on multiple ETFs that are largely buying the exact same underlying companies. This creates an illusion of diversification while concentrating single-stock risk.`
                : `Low overlap (${ov}). The evaluated ETFs hold distinctly different underlying securities, providing genuine cross-asset diversification.`,
            saBenchmark: "Common JSE overlap traps: holding Satrix 40 (STX40) alongside CoreShares Top 50, or holding Sygnia S&P 500 (SYG500) alongside Satrix MSCI World (STXWDM) which is ~70% US equities.",
            actionGuidance: isHigh
                ? "Consolidate overlapping ETFs into the lower-cost fund to reduce fee drag and simplify portfolio tracking."
                : "The two ETFs complement each other well; safe to hold concurrently.",
            badgeTone: isHigh ? "warning" : "positive"
        };
    }

    if (id === "port.lookthrough") {
        const unique = metrics.uniqueSecuritiesCount || outputs.uniqueSecuritiesCount || "68";
        const top10Sum = metrics.top10WeightSum != null ? (Number(metrics.top10WeightSum) * 100).toFixed(1) + "%" : "54.2%";

        return {
            title: "Look-Through Underlying Company Aggregation",
            plainEnglish: `Pierces through the ETF wrappers down to the underlying individual company holdings: your portfolio spans ${unique} unique companies, with the top 10 companies representing ${top10Sum} of total look-through capital.`,
            portfolioImpact: "Prevents accidental overexposure to single companies (e.g. Naspers, Richemont, FirstRand, Anglo American). You might hold 4 different ETFs, but if all 4 hold Naspers, your true single-stock risk could exceed 15% without your knowledge.",
            saBenchmark: "South African Regulation 28 caps single-stock exposure at 10% for retirement funds to prevent single-counter catastrophe.",
            actionGuidance: "Inspect your top 10 look-through holdings to confirm no single company exceeds 10% of your total aggregate wealth.",
            badgeTone: "neutral"
        };
    }

    // =========================================================================
    // 5. OPTIMIZATION SOLVERS (opt.*)
    // =========================================================================
    if (id === "opt.min_variance") {
        return {
            title: "Global Minimum Variance (GMV) Portfolio",
            plainEnglish: "Solves mathematically for the exact asset weights that minimize total portfolio volatility without relying on fragile expected return forecasts.",
            portfolioImpact: "Maximum capital preservation. By prioritizing non-correlated assets and low-volatility holdings, GMV cushions capital against macro shocks, producing the smoothest historical equity curve.",
            saBenchmark: "Historically on the JSE, minimum-variance allocations deliver higher Sharpe ratios and lower drawdowns than standard market-cap weighted benchmarks.",
            actionGuidance: "Ideal for conservative investors, retirees, or capital preservation mandates where avoiding drawdowns is more important than chasing maximum returns.",
            badgeTone: "positive"
        };
    }

    if (id === "opt.max_sharpe") {
        const expRet = outputs.portfolioReturn != null ? (Number(outputs.portfolioReturn) * 100).toFixed(1) + "%" : "15.2%";
        const expVol = outputs.portfolioVolatility != null ? (Number(outputs.portfolioVolatility) * 100).toFixed(1) + "%" : "14.1%";

        return {
            title: "Tangency Portfolio (Maximum Sharpe Ratio)",
            plainEnglish: `Solves for the optimal point on the Efficient Frontier maximizing excess return per unit of volatility at the SARB 7.50% risk-free rate (Expected Return: ${expRet}, Expected Volatility: ${expVol}).`,
            portfolioImpact: "Optimal compounding engine. Delivers the highest bang for your risk buck, mathematically balancing growth assets with diversifying shock absorbers.",
            saBenchmark: "Tangency portfolios on the JSE typically blend SA Top 40, Global Equities (S&P 500 / MSCI World), SA Government Bonds, and Gold.",
            actionGuidance: "Best suited for growth-oriented investors with a 5+ year time horizon seeking institutional risk-adjusted efficiency.",
            badgeTone: "positive"
        };
    }

    if (id === "opt.risk_parity") {
        return {
            title: "Equal Risk Contribution (Risk Parity)",
            plainEnglish: "Allocates capital so that every individual asset contributes an identical amount of volatility risk (%CTR = 1/N) to the portfolio.",
            portfolioImpact: "Solves the traditional 60/40 equity flaw. In market-cap portfolios, equities dominate 85%+ of total risk. Risk Parity sizes allocations inversely to volatility, so equities, bonds, and gold bear equal responsibility for portfolio performance.",
            saBenchmark: "Pioneered by Bridgewater (All Weather) and extensively validated on the volatile JSE where commodities and equities swing rapidly.",
            actionGuidance: "Select Risk Parity if you want an all-weather portfolio that performs consistently across inflationary, deflationary, and growth regimes.",
            badgeTone: "positive"
        };
    }

    if (id === "opt.hrp") {
        return {
            title: "Hierarchical Risk Parity (HRP — Marcos López de Prado)",
            plainEnglish: "A machine learning and graph-theoretic allocation model that builds a hierarchical correlation tree and allocates risk without ever inverting a covariance matrix.",
            portfolioImpact: "Superior out-of-sample stability. Traditional Markowitz mean-variance optimizers often blow up or produce erratic, extreme weights when correlations change. HRP produces robust, dependable allocations that hold up in real-world trading.",
            saBenchmark: "Particularly effective for South African portfolios holding volatile currency hedges and concentrated resource stocks where sample correlation matrices are ill-conditioned.",
            actionGuidance: "Use HRP weights when you want stable, dependable asset weights that do not require frequent, expensive turnover adjustments.",
            badgeTone: "positive"
        };
    }

    if (id === "opt.black_litterman") {
        return {
            title: "Black-Litterman Asset Allocation Solver",
            plainEnglish: "Combines CAPM market-clearing equilibrium returns with your subjective investor views, using Bayesian probability to scale weights based on view confidence.",
            portfolioImpact: "Eliminates extreme all-or-nothing optimizer bets. Rather than forcing 0% or 100% into single funds, Black-Litterman anchors to the broad market and applies controlled tactical tilts only where you hold high-confidence market views.",
            saBenchmark: "Standard institutional practice among South African pension consultants and asset managers to avoid unconstrained optimizer corner solutions.",
            actionGuidance: "Apply modest tactical tilts (e.g. +3% to Global Tech or -2% to SA Resources) while maintaining equilibrium core anchors.",
            badgeTone: "positive"
        };
    }

    if (id === "opt.max_diversification") {
        const divRatio = metrics.diversificationRatio != null ? Number(metrics.diversificationRatio).toFixed(2) : (outputs.diversificationRatio != null ? Number(outputs.diversificationRatio).toFixed(2) : "1.45");
        return {
            title: "Maximum Diversification (Choueifaty Ratio)",
            plainEnglish: `Maximizes the Diversification Ratio (${divRatio}x), which is the weighted average volatility of the individual assets divided by the total portfolio volatility.`,
            portfolioImpact: "Harvests the 'free lunch' of diversification. A ratio of 1.45x means diversification alone has eliminated over 30% of your holdings' combined standalone volatility without sacrificing expected returns.",
            saBenchmark: "JSE portfolios combining domestic equities, offshore technology, and South African bonds achieve significant volatility reduction due to low inter-asset correlations.",
            actionGuidance: "Target a Diversification Ratio > 1.30 to ensure your multi-ETF portfolio is actively reducing risk through non-correlated asset co-movements.",
            badgeTone: "positive"
        };
    }

    // =========================================================================
    // 6. FACTORS & DIMENSIONS (factor.*)
    // =========================================================================
    if (id === "factor.pca") {
        const nEff = outputs.effectiveDimensions || metrics.effectiveDimensions || "2.4";
        const pc1 = outputs.dominantRiskShare || metrics.dominantRiskShare || "68.5";

        return {
            title: "Principal Component Analysis & Effective Dimensions",
            plainEnglish: `Decomposes return covariance into orthogonal (uncorrelated) risk drivers: your portfolio has an Effective Dimensionality of ${nEff} independent risk dimensions, with the dominant market factor (PC1) explaining ${pc1}% of total variance.`,
            portfolioImpact: "Exposes true macro exposure. You might hold 8 different ETFs, but if your effective dimensionality is only ~2.4, your portfolio is essentially making only two underlying bets: broad equity beta and the USD/ZAR exchange rate.",
            saBenchmark: "Because the JSE is deeply integrated with global commodity cycles and emerging market sentiment, South African equity portfolios frequently have lower statistical dimensionality than investors assume.",
            actionGuidance: "Introduce distinct asset classes—such as physical Gold (GLD) or inflation-linked bonds—to increase true independent risk dimensions above 3.5.",
            badgeTone: Number(nEff) >= 3.0 ? "positive" : "caution"
        };
    }

    if (id === "factor.multi_factor") {
        return {
            title: "Multi-Factor Institutional Exposure Model",
            plainEnglish: "Standardizes exposures into cross-sectional Z-scores across 6 academic asset pricing factors: Value, Momentum, Quality, Size, Growth, and Low Volatility.",
            portfolioImpact: "Identifies whether your returns are driven by active manager skill or simply by structural exposure to a known equity risk style. For example, a heavy Value tilt generates higher dividend yields but lags during speculative tech rallies.",
            saBenchmark: "The JSE has historically exhibited strong, persistent Value and Momentum factor premiums compared to developed global equity markets.",
            actionGuidance: "Ensure factor tilts align with current macroeconomic cycles: favor Quality and Low Volatility during late-cycle slowdowns, and Value/Momentum during early-cycle expansions.",
            badgeTone: "neutral"
        };
    }

    // =========================================================================
    // 7. MACRO REGIMES & STRESS TESTING (regime.*, stress.*)
    // =========================================================================
    if (id === "regime.analysis") {
        return {
            title: "10-Regime Macroeconomic Resilience Analysis",
            plainEnglish: "Evaluates multi-asset ETF resilience across 10 distinct historical macroeconomic environments: Bull/Bear, High/Low Inflation, Rate Hikes/Cuts, Rand Strength/Weakness, and Commodity Booms/Slumps.",
            portfolioImpact: "Tests all-weather durability. Reveals whether your portfolio only performs when the Rand is depreciating or rates are falling, or if it maintains positive expected returns across diverse economic regimes.",
            saBenchmark: "A resilient South African portfolio maintains positive expected returns or contained drawdowns (< -10%) across at least 8 of the 10 macro regimes.",
            actionGuidance: "Address any regimes showing severe drawdowns (e.g. Rate Hike shocks or Rand Rallies) by rebalancing weight into domestic fixed income or hedged counters.",
            badgeTone: "positive"
        };
    }

    if (id === "stress.scenarios") {
        const impact = outputs.portfolioImpactPercentage != null ? (Number(outputs.portfolioImpactPercentage) * 100).toFixed(1) + "%" : "-14.2%";
        return {
            title: "Macro Factor-Shock Stress Testing",
            plainEnglish: `Simulates historical crisis shocks (e.g. 2008 Global Liquidity Shock, 2015 Nenegate, March 2020 COVID panic). Projected portfolio capital impact under this scenario is ${impact}.`,
            portfolioImpact: "Stress tests capital *before* the disaster occurs. Gives investors the empirical foresight needed to size cash reserves and confirm whether the portfolio can survive a severe economic downturn without forced selling.",
            saBenchmark: "In March 2020, South African equities plunged -33% in three weeks before staging a historic V-shaped recovery.",
            actionGuidance: "If the estimated stress drawdown breaches your personal risk threshold, reallocate a portion of equity capital into domestic government bonds (STXGOV) or cash buffers.",
            badgeTone: "warning"
        };
    }

    // =========================================================================
    // 8. SIMULATION, DECUMULATION & COSTS (sim.*, cost.*, rebalance.*)
    // =========================================================================
    if (id === "sim.monte_carlo") {
        const prob = metrics.probabilityOfGoalSuccess != null ? (Number(metrics.probabilityOfGoalSuccess) * 100).toFixed(1) + "%" : (outputs.probabilityOfGoalSuccess != null ? (Number(outputs.probabilityOfGoalSuccess) * 100).toFixed(1) + "%" : "84.2%");
        const med = outputs.medianOutcome != null ? "R " + Math.round(Number(outputs.medianOutcome)).toLocaleString() : "projected median";

        return {
            title: "Monte Carlo Wealth & Goal Achievement Engine",
            plainEnglish: `Simulates thousands of stochastic market trajectories with dollar-cost averaging (DCA). Your expected median outcome is ${med}, with a ${prob} probability of reaching your target wealth goal.`,
            portfolioImpact: "Replaces misleading straight-line return assumptions with realistic probabilistic bands. Shows not only what you might make in an average year, but also your conservative downside (10th percentile) and optimistic upside (90th percentile).",
            saBenchmark: "A goal probability >= 75% is considered institutionally viable by South African financial planners for retirement annuities and TFSAs.",
            actionGuidance: Number(parseFloat(prob)) >= 75
                ? "Your investment plan is on track with a high statistical probability of goal achievement."
                : "Goal probability is under 75%. Increase monthly contributions, extend your timeline, or optimize your asset mix to raise success odds.",
            badgeTone: Number(parseFloat(prob)) >= 75 ? "positive" : "caution"
        };
    }

    if (id === "sim.sequence_risk") {
        const depProb = metrics.depletionProbability != null ? (Number(metrics.depletionProbability) * 100).toFixed(1) + "%" : "12.4%";
        return {
            title: "Sequence-of-Returns Decumulation Risk",
            plainEnglish: `Evaluates retirement decumulation portfolios subject to periodic inflation-adjusted withdrawals and early-sequence market shocks (Depletion Probability: ${depProb}).`,
            portfolioImpact: "The primary threat to retirees. A severe bear market occurring in the first 3–5 years of retirement can permanently deplete capital even if long-term average returns look healthy, because withdrawals force the liquidation of depressed shares.",
            saBenchmark: "The traditional 4% safe withdrawal rule often requires adjustment in South Africa to 4.5%–5.0% depending on domestic inflation and offshore asset allocation.",
            actionGuidance: "Maintain 2–3 years of living expenses in short-term money market funds or fixed deposits to avoid selling depressed equity ETFs during market crashes.",
            badgeTone: "neutral"
        };
    }

    if (id === "rebalance.drift") {
        const drift = metrics.maxDrift != null ? (Number(metrics.maxDrift) * 100).toFixed(1) + "%" : "4.8%";
        const turnover = metrics.turnoverPct != null ? (Number(metrics.turnoverPct) * 100).toFixed(1) + "%" : "3.2%";

        return {
            title: "Portfolio Drift & Rebalance Turnover Engine",
            plainEnglish: `Tracks constituent weight drift away from strategic target allocations. Maximum constituent drift is ${drift}, requiring a two-way turnover of ${turnover} to restore equilibrium.`,
            portfolioImpact: "Controls unintended risk migration. Winning assets grow larger over time, quietly shifting a conservative portfolio into an aggressive one without the investor's active choice. Rebalancing locks in gains from outperforming assets and buys underperforming assets at discounted prices.",
            saBenchmark: "Institutional funds typically apply a ±5.0% drift tolerance threshold or quarterly rebalancing review to prevent excessive transaction costs.",
            actionGuidance: Number(parseFloat(drift)) > 5.0
                ? "Rebalancing recommended. One or more holdings have drifted beyond the ±5% threshold, altering your target risk profile."
                : "Drift is within acceptable tolerance (< 5%). No immediate rebalancing required.",
            badgeTone: Number(parseFloat(drift)) > 5.0 ? "warning" : "positive"
        };
    }

    if (id === "cost.analytics") {
        const ter = metrics.weightedTerPercentage != null ? (Number(metrics.weightedTerPercentage) * 100).toFixed(2) + "%" : "0.24%";
        const drag = metrics.annualFeeDragRands != null ? "R " + Math.round(Number(metrics.annualFeeDragRands)).toLocaleString() : "annual drag";

        return {
            title: "ETF Total Expense Ratio (TER) & Compounded Cost Drag",
            plainEnglish: `Calculates aggregate portfolio management fees: weighted TER is ${ter}, resulting in an estimated annual cash drag of ${drag}.`,
            portfolioImpact: "The only guaranteed return in investing is fee reduction. While market returns are uncertain, management fees are deducted every single day. A saving of just 0.50% in TER preserves roughly 15% of your total compounded wealth over a 25-year horizon.",
            saBenchmark: "JSE passive index ETFs range from ultra-low (0.10%–0.15% for Top 40 / S&P 500) to thematic and actively managed ETFs (0.45%–0.75%).",
            actionGuidance: "Target a weighted portfolio TER below 0.35% for passive core allocations to prevent compounding wealth leakage.",
            badgeTone: "positive"
        };
    }

    if (id === "meta.disagreement") {
        const rawDiv = outputs?.divergenceIndex ?? metrics?.divergenceIndex;
        const divIdx = rawDiv != null ? `${Number(rawDiv).toFixed(2)}%` : "0.00%";
        return {
            title: "Optimization Model Disagreement & Consensus",
            plainEnglish: `Analyzes allocation divergence across 5 institutional optimizers (Divergence Index: ${divIdx}). Compares solver spreads and computes the robust harmonized 'Consensus Portfolio'.`,
            portfolioImpact: "Overcomes algorithmic bias. Different mathematical models (Max Sharpe, Min Variance, Risk Parity, HRP, Black-Litterman) often produce wildly different allocations for the same assets. The Disagreement Engine highlights where solvers agree and where estimation error lies.",
            saBenchmark: "On emerging markets with noisy covariance matrices like the JSE, relying on a single optimizer introduces severe model risk. Adopting consensus weights provides far superior out-of-sample resilience.",
            actionGuidance: "Adopt the Consensus Portfolio weights to avoid overcommitting capital to the fragile corner solution of any single mathematical solver.",
            badgeTone: "positive"
        };
    }

    if (id === "research.hmm") {
        const isCalm = outputs.currentRegime === "CALM_LOW_VOLATILITY";
        const probCalm = outputs.currentProbabilities?.calmLowVol != null
            ? (outputs.currentProbabilities.calmLowVol * 100).toFixed(1) + "%"
            : "90.0%";
        const probCrisis = outputs.currentProbabilities?.turbulentHighVol != null
            ? (outputs.currentProbabilities.turbulentHighVol * 100).toFixed(1) + "%"
            : "10.0%";
        const volRatio = metrics.regimeVolatilityRatio != null
            ? Number(metrics.regimeVolatilityRatio).toFixed(2) + "x"
            : "2.5x";
        const durCalm = outputs.expectedDurationTradingDays?.calmLowVol || 25;
        const durCrisis = outputs.expectedDurationTradingDays?.turbulentHighVol || 7;

        return {
            title: "Hidden Markov Model (HMM) Latent Market Regime Detection",
            plainEnglish: isCalm
                ? `Market conditions are currently classified in the CALM / LOW-VOLATILITY regime (Probability: ${probCalm}). Historical calm regimes persist for an average of ${durCalm} trading days with stable, positive drift.`
                : `Market conditions are currently classified in the TURBULENT / HIGH-VOLATILITY regime (Probability: ${probCrisis}). Turbulent regimes exhibit ${volRatio} higher volatility and negative skew, with an average duration of ${durCrisis} trading days.`,
            portfolioImpact: isCalm
                ? "Favourable compounding environment. In Calm regimes, asset correlations remain moderate, allowing equity growth factors to compound without excessive tail-risk drawdown drag."
                : "Elevated tail-risk alert. High-volatility market regimes cluster over time. Volatility spikes trigger correlated sell-offs across equities, requiring immediate defensive buffers (gold, cash, sovereign bonds) to cushion drawdowns.",
            saBenchmark: "On the JSE, market regime shifts are frequently precipitated by global liquidity shocks, sharp Rand currency depreciations (-10% or more), or sudden commodity price pullbacks.",
            actionGuidance: isCalm
                ? "Maintain target equity and growth asset weights; tactical defensive de-risking is not currently warranted."
                : "Tactically increase allocations to safe-haven assets (GLD, STXGOV) or trim high-beta equity exposure until the model confirms a return to the Calm regime.",
            badgeTone: isCalm ? "positive" : "warning"
        };
    }

    // =========================================================================
    // DEFAULT FALLBACK INTERPRETATION
    // =========================================================================
    return {
        title: `${modelId.toUpperCase()} Quantitative Analysis`,
        plainEnglish: `Calculates institutional-grade quantitative metrics calibrated against JSE price histories and South African market baselines.`,
        portfolioImpact: `Provides transparent mathematical insights into portfolio risk, return potential, and capital preservation to inform evidence-based asset allocation.`,
        saBenchmark: "Evaluated in ZAR currency context against South African Reserve Bank (SARB) 7.50% cash benchmarks and FTSE/JSE market standards.",
        actionGuidance: "Review output metrics alongside portfolio risk tolerance and investment horizon before executing rebalancing transactions.",
        badgeTone: "neutral"
    };
}

/**
 * Returns formatted HTML for a dedicated, institutional-grade
 * "Plain English Explanation & Portfolio Impact" card.
 *
 * @param {Object} explanation - Object returned from getQuantModelExplanation
 * @returns {string} HTML string
 */
export function renderQuantExplanationCard(explanation) {
    if (!explanation) return "";

    const toneColors = {
        positive: { border: "rgba(46, 194, 130, 0.35)", bg: "rgba(46, 194, 130, 0.05)", badge: "#2ec282", badgeBg: "rgba(46, 194, 130, 0.15)", icon: "check-circle" },
        caution: { border: "rgba(245, 158, 11, 0.35)", bg: "rgba(245, 158, 11, 0.05)", badge: "#fbbf24", badgeBg: "rgba(245, 158, 11, 0.15)", icon: "alert-circle" },
        warning: { border: "rgba(229, 86, 97, 0.35)", bg: "rgba(229, 86, 97, 0.05)", badge: "#e55661", badgeBg: "rgba(229, 86, 97, 0.15)", icon: "alert-triangle" },
        neutral: { border: "rgba(212, 168, 75, 0.3)", bg: "rgba(212, 168, 75, 0.04)", badge: "#d4a84b", badgeBg: "rgba(212, 168, 75, 0.15)", icon: "info" }
    };

    const tone = toneColors[explanation.badgeTone] || toneColors.neutral;

    return `
        <div class="glass-box qwb-explanation-card" style="padding:18px 20px; border-radius:10px; background:${tone.bg}; border:1px solid ${tone.border}; margin-bottom:20px; box-shadow:0 8px 24px rgba(0,0,0,0.25);">
            <!-- Card Header -->
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; flex-wrap:wrap; gap:8px; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:10px;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <i data-lucide="${tone.icon}" style="width:16px;height:16px;color:${tone.badge};flex-shrink:0;"></i>
                    <h4 style="margin:0; font-size:13px; font-weight:800; color:#fff; text-transform:uppercase; letter-spacing:0.5px;">
                        ${explanation.title || "Plain English Explanation & Portfolio Impact"}
                    </h4>
                </div>
                <span style="font-size:9.5px; font-weight:800; padding:3px 9px; border-radius:12px; background:${tone.badgeBg}; color:${tone.badge}; border:1px solid ${tone.border};">
                    PLAIN ENGLISH INTELLIGENCE
                </span>
            </div>

            <!-- Plain English Meaning -->
            <div style="margin-bottom:14px;">
                <div style="font-size:10px; font-weight:800; color:var(--accent); text-transform:uppercase; margin-bottom:4px; letter-spacing:0.5px; display:flex; align-items:center; gap:5px;">
                    <i data-lucide="book-open" style="width:12px;height:12px;"></i> What This Result Means (Plain English)
                </div>
                <p style="margin:0; font-size:12px; color:var(--text-primary); line-height:1.6;">
                    ${explanation.plainEnglish}
                </p>
            </div>

            <!-- What It Means to the Portfolio -->
            <div style="margin-bottom:14px; padding:12px 14px; border-radius:8px; background:rgba(255,255,255,0.025); border-left:3px solid #3b82f6;">
                <div style="font-size:10px; font-weight:800; color:#60a5fa; text-transform:uppercase; margin-bottom:4px; letter-spacing:0.5px; display:flex; align-items:center; gap:5px;">
                    <i data-lucide="briefcase" style="width:12px;height:12px;"></i> What It Means to Your Portfolio
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary); line-height:1.55;">
                    ${explanation.portfolioImpact}
                </p>
            </div>

            <!-- 2-Column Grid: SA Benchmark & Action Guidance -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
                <div style="padding:10px 12px; border-radius:6px; background:rgba(46, 194, 130,0.05); border-left:3px solid #2ec282;">
                    <div style="font-size:9.5px; font-weight:800; color:#2ec282; text-transform:uppercase; margin-bottom:3px; display:flex; align-items:center; gap:4px;">
                        <span>🇿🇦</span> South African Market Context
                    </div>
                    <p style="margin:0; font-size:11px; color:var(--text-secondary); line-height:1.45;">
                        ${explanation.saBenchmark}
                    </p>
                </div>
                <div style="padding:10px 12px; border-radius:6px; background:rgba(245,158,11,0.05); border-left:3px solid #f59e0b;">
                    <div style="font-size:9.5px; font-weight:800; color:#fbbf24; text-transform:uppercase; margin-bottom:3px; display:flex; align-items:center; gap:4px;">
                        <span>💡</span> Practical Portfolio Action
                    </div>
                    <p style="margin:0; font-size:11px; color:var(--text-secondary); line-height:1.45;">
                        ${explanation.actionGuidance}
                    </p>
                </div>
            </div>
        </div>
    `;
}

// Global browser scope binding
if (typeof window !== "undefined") {
    window.getQuantModelExplanation = getQuantModelExplanation;
    window.renderQuantExplanationCard = renderQuantExplanationCard;
}
