/**
 * js/modules/education/educationEngine.js
 * Prompt 12 — JSE ETF Investment Education & Interactive Learning Centre Engine
 *
 * Pure ES module (zero DOM dependency — runs identically in browser & Node tests).
 * Provides:
 *  - 3 Structured Learning Paths (20 comprehensive lessons: 6 Beginner, 6 Intermediate, 8 Advanced)
 *  - 5 Interactive Experimentation Labs powered by real JSE ETF data:
 *      1. Portfolio Weight & Risk Lab
 *      2. Low-Cost vs High-Cost ETF Fee Drag Lab
 *      3. Monthly Investment (DCA) Simulator Lab
 *      4. Currency Movement (USD/ZAR Shock) Lab
 *      5. Optimisation Methods Comparison Lab
 *  - 30+ Term Searchable Financial Glossary with Formulas & JSE Context
 *  - Graded Knowledge Assessments (Beginner, Intermediate, Advanced)
 *  - 5 Curated Example Educational Portfolios
 *  - Downloadable Study Guides (HTML/Print-PDF) & Glossary CSV
 */

import { getAllCanonicalEtfs, getCanonicalEtf } from "../../core/canonicalUniverse.js";
import { DEFAULT_SA_RISK_FREE_RATE } from "../../core/calcEngine.js";
import { resolveUniverseEtfs } from "../tracker/portfolioAnalyticsEngine.js";
import { runMultiModelOptimization } from "../portfolioOptimizationEngine.js";

function round(v, d = 2) {
    if (!Number.isFinite(v)) return 0;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

// ─── 1. STRUCTURED LEARNING PATHS (20 LESSONS) ────────────────────────────────
export const LEARNING_LESSONS = [
    // ── BEGINNER (6) ──
    {
        id: "what_is_etf",
        track: "beginner",
        order: 1,
        title: "What is an ETF?",
        durationMin: 4,
        toolTab: "registry",
        summary: "Understand how Exchange Traded Funds bundle dozens or hundreds of shares or bonds into a single JSE-listed security.",
        formula: "ETF Net Asset Value (NAV) = (Total Market Value of Holdings + Cash - Liabilities) / Units in Issue",
        keyConcepts: [
            "An Exchange Traded Fund (ETF) is a regulated collective investment scheme that trades on the Johannesburg Stock Exchange (JSE) just like an ordinary share.",
            "Instead of buying 40 separate companies individually and paying 40 sets of brokerage fees, buying one unit of STX40 instantly gives you proportional ownership in South Africa's 40 largest companies.",
            "ETFs offer intraday liquidity, daily holdings transparency, low annual management fees (TER), and strict regulatory custody under CISCA."
        ],
        jseExample: "Satrix 40 ETF (STX40) holds South Africa's top 40 JSE-listed companies in one share code starting from roughly R100 per unit.",
        checkQuestion: {
            prompt: "What is the primary benefit of buying a broad-market JSE ETF instead of a single company share?",
            options: ["Guaranteed positive returns every year", "Instant diversification across many underlying securities in one trade", "Zero market volatility"],
            correctIndex: 1,
            explanation: "An ETF spreads your capital across dozens or hundreds of underlying companies or bonds in a single JSE transaction, reducing single-company risk."
        }
    },
    {
        id: "jse_etf_market",
        track: "beginner",
        order: 2,
        title: "How the JSE ETF Market Works",
        durationMin: 5,
        toolTab: "data-quality",
        summary: "Explore JSE ETF issuers, market makers, creation/redemption, passive trackers vs AMETFs, and SARS Tax-Free Savings Accounts (TFSA).",
        formula: "Bid-Ask Spread (%) = (Ask Price - Bid Price) / Midpoint Price × 100",
        keyConcepts: [
            "JSE ETFs are issued by FSCA-regulated Collective Investment Scheme (CIS) managers including Satrix, Sygnia Itrix, 10X/CoreShares, 1nvest, FNB, Absa/NewFunds, Prescient, and Stanlib.",
            "Authorised Participants (market makers) continuously quote buy and sell prices close to the fund's true intraday NAV, keeping JSE ETFs liquid even when headline trading volume looks modest.",
            "Since 2022, the JSE also lists Actively Managed ETFs (AMETFs) alongside traditional passive index ETFs. Most JSE-listed ETFs qualify for South Africa's Section 12T Tax-Free Savings Account (R46,000/yr & R500,000 lifetime cap)."
        ],
        jseExample: "The JSE Main Board hosts over 140 passive ETFs and AMETFs regulated under CISCA, settling T+3 via Strate.",
        checkQuestion: {
            prompt: "Who ensures that a JSE ETF trades close to the fair value (NAV) of its underlying holdings?",
            options: ["Authorised Participants / Market Makers", "Retail investors setting limit orders", "The South African Revenue Service"],
            correctIndex: 0,
            explanation: "Market makers continuously create or redeem ETF baskets with the issuer whenever market prices drift from NAV, keeping spreads tight."
        }
    },
    {
        id: "understanding_ter",
        track: "beginner",
        order: 3,
        title: "Understanding TER & Fund Costs",
        durationMin: 4,
        toolTab: "compare",
        summary: "Learn how Total Expense Ratio (TER) and Total Investment Charge (TIC) quietly compound over 10–25 years.",
        formula: "TIC = TER (Management + Admin + Custody + VAT) + TC (Underlying Transaction Costs)",
        keyConcepts: [
            "The Total Expense Ratio (TER) is the annual percentage fee deducted daily inside the ETF's unit price — you never receive a separate invoice for it.",
            "While a 1.00% fee difference sounds tiny in Year 1, over 20–25 years of compounding it can consume 18%–25% of your terminal wealth.",
            "Always inspect both TER and Transaction Costs (TC), combined as the Total Investment Charge (TIC) in the fund's Minimum Disclosure Document (MDD)."
        ],
        jseExample: "Comparing a 0.10% TER index ETF (STX40) against a 1.50% active unit trust saves R1,400 per year per R100,000 invested — and hundreds of thousands of Rands over two decades.",
        checkQuestion: {
            prompt: "How is an ETF's Total Expense Ratio (TER) paid by an investor?",
            options: ["Billed monthly to your bank account", "Deducted automatically inside the ETF's daily Net Asset Value (NAV)", "Only paid when you sell at a profit"],
            correctIndex: 1,
            explanation: "TER is accrued daily inside the fund's NAV, meaning reported ETF prices and returns are already net of TER."
        }
    },
    {
        id: "understanding_dividends",
        track: "beginner",
        order: 4,
        title: "Understanding Dividends & Distributions",
        durationMin: 5,
        toolTab: "dividends",
        summary: "Master JSE distribution dates (LDT, Ex-Date, Record, Payment), SA Dividend Withholding Tax (20% DWT), REITs, and DRIP.",
        formula: "Trailing 12M Yield = (Sum of Last 4 Quarterly Distributions per Unit / Current Unit Price) × 100",
        keyConcepts: [
            "To qualify for a JSE ETF distribution, you must own the units on or before the Last Day to Trade (LDT). On the following trading day (Ex-Dividend Date), the unit price normally drops by roughly the payout amount.",
            "South African equity dividends suffer 20% Dividend Withholding Tax (DWT) in standard discretionary accounts — but 0% SA DWT inside a Tax-Free Savings Account (TFSA).",
            "Bond ETF distributions are taxed as interest (subject to the R23,800/yr under-65 exemption), while SA REIT ETF distributions are taxed as normal income."
        ],
        jseExample: "STX40 and STXGVI distribute quarterly (Jan, Apr, Jul, Oct), whereas offshore feeder ETFs like SYG500 typically distribute semi-annually or accumulate.",
        checkQuestion: {
            prompt: "By which date must you own a JSE ETF to qualify for an announced distribution?",
            options: ["Payment Date", "Last Day to Trade (LDT)", "Ex-Dividend Date"],
            correctIndex: 1,
            explanation: "Under JSE T+3 settlement rules, you must hold the ETF at market close on the Last Day to Trade (LDT) to appear on the Record Date register."
        }
    },
    {
        id: "risk_and_return",
        track: "beginner",
        order: 5,
        title: "Understanding Risk and Return",
        durationMin: 4,
        toolTab: "backtester",
        summary: "Explore why higher expected returns come with sharper short-term swings, and how time horizon tames volatility.",
        formula: "Real Return ≈ ((1 + Nominal Return) / (1 + SA CPI Inflation)) - 1",
        keyConcepts: [
            "In investing, risk is not just permanent loss — it includes short-term volatility (price swings) and inflation risk (losing purchasing power by staying purely in cash).",
            "Equities historically deliver the highest real returns above SA inflation (CPI + 5%–7%) over 10+ year horizons, but can drop 20%–35% during recessions.",
            "Government bonds and money-market ETFs offer smoother journeys but lower long-term real compounding."
        ],
        jseExample: "STXTRA (Cash/Money Market) has near-zero drawdown risk (~7.6% yield), while STX40 or SYG500 deliver much higher multi-decade wealth with periodic 15%–30% pullbacks.",
        checkQuestion: {
            prompt: "Which risk is most dangerous to a 25-year retirement investor who keeps 100% of their savings in cash?",
            options: ["Intraday price swings", "Inflation eroding real purchasing power over decades", "Excess offshore diversification"],
            correctIndex: 1,
            explanation: "While cash avoids short-term volatility, after tax and SA CPI inflation it rarely compounds enough to fund multi-decade retirement goals."
        }
    },
    {
        id: "offshore_exposure",
        track: "beginner",
        order: 6,
        title: "Understanding Offshore Exposure",
        durationMin: 5,
        toolTab: "currencies-indexes",
        summary: "Invest globally in ZAR via JSE-listed offshore ETFs without using your foreign exchange allowance.",
        formula: "ZAR Return = (1 + Foreign USD Return) × (1 + USD/ZAR Change) - 1",
        keyConcepts: [
            "South Africa represents less than 1% of global equity market capitalisation and lacks global mega-cap technology, healthcare, and semiconductor leaders.",
            "Inward-listed JSE offshore ETFs (like STXWDM, SYG500, STXNDQ) trade in South African Rands on the JSE — letting you diversify globally without SARS tax clearance or SWIFT wire fees.",
            "Note that offshore ETFs carry currency exposure: a weaker Rand boosts your ZAR value, while a stronger Rand temporarily reduces it."
        ],
        jseExample: "STXWDM (Satrix MSCI World) gives ZAR investors exposure to ~1,400 developed-market companies across 23 countries in one JSE share code.",
        checkQuestion: {
            prompt: "If the S&P 500 rises +10% in USD and the Rand weakens by +10% against the Dollar, what roughly happens to a ZAR-listed S&P 500 ETF?",
            options: ["It stays flat at 0%", "It rises by roughly +21% in ZAR", "It drops by -10%"],
            correctIndex: 1,
            explanation: "ZAR Return = (1.10 × 1.10) - 1 = +21.0%. Both offshore equity gains and Rand depreciation compound positively in ZAR terms."
        }
    },

    // ── INTERMEDIATE (6) ──
    {
        id: "etf_selection",
        track: "intermediate",
        order: 7,
        title: "ETF Selection Framework",
        durationMin: 5,
        toolTab: "screener",
        summary: "Compare competing JSE ETFs tracking similar indices using TER, Tracking Difference, Liquidity, AUM, and Quality Score.",
        formula: "Tracking Difference (TD) = ETF Net Return - Benchmark Index Return",
        keyConcepts: [
            "Two ETFs tracking the same index (e.g., S&P 500 or JSE Top 40) can deliver different net investor returns because of TER, securities lending, dividend withholding tax treatment, and cash drag.",
            "Tracking Difference measures actual net return gap against the index; Tracking Error measures how volatile that gap is day-to-day.",
            "Use the platform's 10-Factor ETF Quality Score to weigh cost, liquidity, risk-adjusted returns, drawdown resilience, and scale simultaneously."
        ],
        jseExample: "Compare STX40 vs CTOP50 vs STXCAP in the Compare tool to see how capped weighting reduces Naspers/Prosus single-stock concentration.",
        checkQuestion: {
            prompt: "Which metric directly measures the net return gap between an ETF and its benchmark index over a year?",
            options: ["Tracking Difference", "Price-to-Earnings Ratio", "Dividend Payout Date"],
            correctIndex: 0,
            explanation: "Tracking Difference captures the actual net performance difference between the ETF and its benchmark after fees and friction."
        }
    },
    {
        id: "portfolio_diversification",
        track: "intermediate",
        order: 8,
        title: "Portfolio Diversification & Hidden Overlap",
        durationMin: 5,
        toolTab: "overlap",
        summary: "Discover why holding 5 ETFs does not guarantee diversification if they own the exact same underlying stocks.",
        formula: "Effective Number of Holdings = 1 / HHI = 1 / ∑(w_i²)",
        keyConcepts: [
            "Owning STX40, STXCAP, and STXIND simultaneously may look like 3 ETFs, yet all three heavily hold Naspers, FirstRand, and Richemont.",
            "True diversification combines assets with imperfect correlations — such as SA equities, global equities, SA government bonds (STXGVI), and physical gold (GLD).",
            "Look-Through X-Ray reveals your true company-level weight across every ETF in your portfolio."
        ],
        jseExample: "Holding 50% SYG500 (S&P 500) + 50% STXWDM (MSCI World) still leaves ~85% US equity exposure because the US makes up ~70% of MSCI World.",
        checkQuestion: {
            prompt: "What does Portfolio X-Ray / Overlap Analysis help an ETF investor uncover?",
            options: ["Hidden duplicate exposure to the same underlying companies across different ETFs", "Tomorrow's exact JSE closing price", "Brokerage bank account numbers"],
            correctIndex: 0,
            explanation: "Look-through analysis aggregates underlying company weights across multiple ETFs so you don't accidentally over-concentrate in one stock or sector."
        }
    },
    {
        id: "asset_allocation",
        track: "intermediate",
        order: 9,
        title: "Strategic Asset Allocation",
        durationMin: 5,
        toolTab: "portfolios",
        summary: "Understand why the split between Equities, Bonds, Property, Commodities, and Cash drives ~90% of portfolio return variability.",
        formula: "Portfolio Expected Return E[R_p] = ∑ w_i × E[R_i]",
        keyConcepts: [
            "Academic studies consistently show that strategic asset allocation (your mix of equities, fixed income, property, and offshore assets) explains far more of long-term outcomes than market timing.",
            "South African Regulation 28 provides an institutional reference ceiling for retirement funds: max 75% Equity, max 45% Offshore, max 25% Property, max 10% Commodities.",
            "Discretionary and TFSA portfolios are not bound by Reg 28, allowing higher offshore equity allocations for long-horizon investors."
        ],
        jseExample: "A 60/40 Balanced portfolio (e.g., 35% STX40, 25% STXWDM, 40% STXGVI) historically cuts maximum drawdowns nearly in half versus 100% equity.",
        checkQuestion: {
            prompt: "Under South African Regulation 28 (applicable to Retirement Annuities), what is the maximum offshore exposure limit?",
            options: ["15%", "45%", "100%"],
            correctIndex: 1,
            explanation: "Amended Regulation 28 permits up to 45% aggregate foreign/offshore exposure inside statutory SA retirement funds."
        }
    },
    {
        id: "currency_risk",
        track: "intermediate",
        order: 10,
        title: "Currency Risk & Rand-Hedge Dynamics",
        durationMin: 5,
        toolTab: "currencies-indexes",
        summary: "Analyse direct vs indirect Rand hedges and how USD/ZAR cycles amplify or cushion portfolio returns.",
        formula: "FX Contribution ≈ Weight_Offshore × Δ(USD/ZAR %)",
        keyConcepts: [
            "South African investors face dual currency exposure: direct FX via offshore ETFs (SYG500, STXWDM) and indirect FX via JSE Top 40 multinationals earning foreign revenues (Richemont, BHP, Naspers, BAT).",
            "During global risk-off shocks, the Rand often weakens — which naturally cushions ZAR losses on unhedged offshore ETFs and gold bullion (GLD).",
            "Conversely, during commodity booms when the Rand strengthens sharply, SA domestic equities and SA government bonds (STXGVI) tend to outperform offshore trackers."
        ],
        jseExample: "A 10% Rand depreciation adds roughly +5% to a portfolio with 50% unhedged offshore equity/gold exposure.",
        checkQuestion: {
            prompt: "What typically happens to an unhedged JSE-listed S&P 500 ETF when the Rand strengthens sharply against the US Dollar?",
            options: ["Its ZAR price gets an extra boost", "Its ZAR return faces a currency headwind relative to the USD index return", "It automatically converts into SA government bonds"],
            correctIndex: 1,
            explanation: "A stronger Rand means each US Dollar of underlying S&P 500 value translates into fewer Rands, creating a ZAR translation headwind."
        }
    },
    {
        id: "rebalancing",
        track: "intermediate",
        order: 11,
        title: "Portfolio Rebalancing Discipline",
        durationMin: 4,
        toolTab: "tracker",
        summary: "Learn how periodic or cashflow rebalancing controls risk drift and enforces 'buy low, sell high' discipline.",
        formula: "Allocation Drift_i = Actual Weight_i - Target Weight_i",
        keyConcepts: [
            "Over time, stronger-performing assets grow to dominate your portfolio, silently increasing your risk beyond your original plan.",
            "Annual or threshold rebalancing (e.g., whenever an ETF drifts >5% from target) trims overweight winners and tops up underweight assets.",
            "Tax-efficient tip for SA investors: redirect your monthly debit orders and cash dividends into underweight ETFs first to rebalance without triggering Capital Gains Tax (CGT)!"
        ],
        jseExample: "In the Portfolio Tracker's History & Strategy tab, you can see exact ZAR Buy/Trim rebalance amounts vs your original target strategy.",
        checkQuestion: {
            prompt: "What is the most tax-efficient way to rebalance a growing discretionary JSE ETF portfolio?",
            options: ["Sell everything every month", "Direct new monthly contributions and dividends into underweight ETFs", "Never check portfolio weights again"],
            correctIndex: 1,
            explanation: "Cashflow rebalancing restores target weights using new contributions without selling appreciated units and triggering Capital Gains Tax."
        }
    },
    {
        id: "benchmark_comparisons",
        track: "intermediate",
        order: 12,
        title: "Benchmark Comparisons & Alpha",
        durationMin: 4,
        toolTab: "tracker",
        summary: "Choose fair benchmarks (Top 40, All Share, S&P 500, MSCI World, or Blended) to evaluate true portfolio skill.",
        formula: "Alpha = Portfolio TWR - Benchmark Return | Information Ratio = Alpha / Tracking Error",
        keyConcepts: [
            "Comparing a 60% Equity / 40% Bond balanced portfolio solely against the 100% equity S&P 500 is apples-to-oranges — a fair benchmark must match the portfolio's risk mandate.",
            "Blended benchmarks (e.g., 40% JSE Top 40 / 35% MSCI World / 25% SA Bonds) isolate whether your ETF selection and rebalancing added value.",
            "Always measure performance using Time-Weighted Return (TWR) when comparing against market benchmarks so cash deposit timing does not distort the comparison."
        ],
        jseExample: "Use the Benchmarking tab in Portfolio Tracker to compare your live portfolio against Top 40, All Share, S&P 500, MSCI World, or a custom blend.",
        checkQuestion: {
            prompt: "Why should a balanced 60/40 portfolio be evaluated against a blended benchmark rather than 100% Nasdaq 100?",
            options: ["Blended benchmarks match the portfolio's asset mix and risk budget fairly", "Nasdaq 100 has no historical price data", "Balanced portfolios never own equities"],
            correctIndex: 0,
            explanation: "A benchmark should reflect the portfolio's strategic risk profile; otherwise, bond stability looks like 'underperformance' in bull markets."
        }
    },

    // ── ADVANCED (8) ──
    {
        id: "modern_portfolio_theory",
        track: "advanced",
        order: 13,
        title: "Modern Portfolio Theory (MPT)",
        durationMin: 6,
        toolTab: "optimizer",
        summary: "Master Harry Markowitz's mean-variance optimisation framework and why combining volatile assets can lower total risk.",
        formula: "σ_p² = wᵀ Σ w = ∑∑ w_i w_j Cov(R_i, R_j)  |  Max U(w) = μᵀw - (λ/2) wᵀΣw",
        keyConcepts: [
            "Modern Portfolio Theory proves that an asset should never be judged in isolation — only by how it contributes to the whole portfolio's expected return and covariance.",
            "Because correlations between JSE equities, global equities, SA bonds, and gold are less than +1.0, total portfolio variance is strictly less than the weighted average of individual asset variances.",
            "MPT solves for weights that maximise expected return for a chosen risk budget, subject to real-world constraints (long-only, per-ETF caps, Reg 28 limits)."
        ],
        jseExample: "Combining STX40 (16% vol) with STXGVI (8% vol) and GLD (15% vol) can reduce combined portfolio volatility below 10%.",
        checkQuestion: {
            prompt: "Under Modern Portfolio Theory, what allows a multi-asset portfolio to have lower volatility than the weighted average of its ETFs?",
            options: ["Imperfect correlation (< 1.0) between assets", "Paying higher management fees", "Holding only one stock"],
            correctIndex: 0,
            explanation: "When assets do not move in perfect lockstep (correlation < 1), opposing movements partially offset each other, lowering portfolio variance."
        }
    },
    {
        id: "efficient_frontier",
        track: "advanced",
        order: 14,
        title: "The Efficient Frontier & Tangency Portfolio",
        durationMin: 5,
        toolTab: "frontier",
        summary: "Visualise the upper boundary of optimal risk-return portfolios from Minimum Variance to Maximum Sharpe Ratio.",
        formula: "Capital Allocation Line: E[R_p] = R_f + [(E[R_tan] - R_f) / σ_tan] × σ_p",
        keyConcepts: [
            "The Efficient Frontier plots every portfolio offering the highest possible expected return for each level of volatility. Any portfolio below the curve is sub-optimal.",
            "The leftmost point is the Global Minimum Variance Portfolio (GMVP); the point where a line from the SARB risk-free rate touches the curve tangentially is the Maximum Sharpe Ratio Portfolio.",
            "In practice, estimation error in historical returns can make unconstrained frontier corners extreme — which is why weight caps and Robust/HRP models matter."
        ],
        jseExample: "Explore the Efficient Frontier Lab to plot thousands of simulated JSE ETF combinations alongside the optimal curve.",
        checkQuestion: {
            prompt: "What does a portfolio sitting directly ON the Efficient Frontier represent?",
            options: ["Zero chance of ever losing money", "The highest expected return achievable for its given level of volatility", "The lowest dividend yield possible"],
            correctIndex: 1,
            explanation: "Every point on the Efficient Frontier dominates all portfolios below it by delivering more expected return per unit of risk."
        }
    },
    {
        id: "sharpe_sortino",
        track: "advanced",
        order: 15,
        title: "Sharpe & Sortino Ratios",
        durationMin: 5,
        toolTab: "analytics",
        summary: "Evaluate risk-adjusted efficiency above the SARB risk-free rate and separate harmful downside swings from upside surges.",
        formula: "Sharpe = (R_p - R_f) / σ_p   |   Sortino = (R_p - R_f) / σ_downside",
        keyConcepts: [
            "Raw return ignores risk: +14% achieved with 8% volatility is vastly superior to +14% achieved with 28% volatility.",
            "Sharpe Ratio divides excess return above the SARB risk-free hurdle (~7.5%) by total volatility. A Sharpe above 0.75 is strong; above 1.0 is institutional excellence.",
            "Sortino Ratio improves on Sharpe by only penalising downside volatility (returns falling below the hurdle), avoiding punishment for positive upside rallies."
        ],
        jseExample: "High-growth global tech ETFs (STXNDQ) often display higher Sortino than Sharpe ratios because much of their volatility occurs on upside surges.",
        checkQuestion: {
            prompt: "How does the Sortino Ratio differ from the Sharpe Ratio?",
            options: ["Sortino ignores the risk-free rate", "Sortino only penalises downside volatility below the target/hurdle rate", "Sortino only applies to gold ETFs"],
            correctIndex: 1,
            explanation: "Sharpe penalises upside and downside swings equally, whereas Sortino isolates harmful downside semi-deviation."
        }
    },
    {
        id: "black_litterman",
        track: "advanced",
        order: 16,
        title: "Black-Litterman Model",
        durationMin: 6,
        toolTab: "optimizer",
        summary: "Combine market-implied equilibrium returns with explicit investor views using Bayesian posterior estimation.",
        formula: "Π = δ Σ w_mkt  |  E[R] = [(τΣ)⁻¹ + PᵀΩ⁻¹P]⁻¹ [(τΣ)⁻¹Π + PᵀΩ⁻¹Q]",
        keyConcepts: [
            "Standard Markowitz optimisation is notorious for overreacting to noisy historical return estimates. Fisher Black and Robert Litterman solved this by starting from market-implied equilibrium returns (Π).",
            "Investors then layer explicit views (e.g., 'SA bonds will outperform cash by +2% with 60% confidence') via Bayesian updating.",
            "The result is smoother, better-diversified, institutional-grade allocations that stay anchored to market equilibrium where you hold no strong view."
        ],
        jseExample: "Select Black-Litterman inside the Portfolio Optimizer to see how equilibrium priors prevent extreme single-ETF concentration.",
        checkQuestion: {
            prompt: "What problem in traditional Markowitz optimisation does the Black-Litterman model specifically solve?",
            options: ["Extreme sensitivity to noisy historical average return inputs", "Calculating dividend withholding tax", "Tracking JSE market open hours"],
            correctIndex: 0,
            explanation: "Black-Litterman anchors expected returns to market-cap equilibrium priors and blends investor views proportionally to confidence."
        }
    },
    {
        id: "risk_parity",
        track: "advanced",
        order: 17,
        title: "Risk Parity & Hierarchical Risk Parity (HRP)",
        durationMin: 6,
        toolTab: "optimizer",
        summary: "Allocate capital by risk budget rather than Rand weight so equities do not silently drive 90% of portfolio risk.",
        formula: "ERC: w_i (Σw)_i = w_j (Σw)_j  |  HRP Distance: d_ij = √(0.5(1 - ρ_ij))",
        keyConcepts: [
            "In a traditional 60/40 Equity/Bond portfolio, equities are ~2.5× more volatile than bonds — meaning equities actually generate ~85%–90% of total portfolio risk!",
            "Equal Risk Contribution (Risk Parity) sizes each ETF so every asset contributes an equal share of total volatility.",
            "Hierarchical Risk Parity (López de Prado, 2016) uses correlation clustering and recursive bisection without inverting the covariance matrix — producing superior out-of-sample stability."
        ],
        jseExample: "Run Risk Parity and HRP side-by-side in the Interactive Labs tab or Portfolio Optimizer to see how bonds & gold receive balanced risk budgets.",
        checkQuestion: {
            prompt: "In a traditional 60% Equity / 40% Bond portfolio, roughly what share of total portfolio risk comes from the 60% equity sleeve?",
            options: ["Exactly 60%", "About 85%–90% because equities are far more volatile than bonds", "Less than 20%"],
            correctIndex: 1,
            explanation: "Because equity volatility is typically 2×–3× higher than bond volatility, equities dominate total risk unless balanced via Risk Parity."
        }
    },
    {
        id: "monte_carlo",
        track: "advanced",
        order: 18,
        title: "Monte Carlo Simulations",
        durationMin: 5,
        toolTab: "quant",
        summary: "Test thousands of stochastic market paths to quantify probability of reaching wealth goals and sequence-of-returns risk.",
        formula: "S_{t+Δt} = S_t · exp((μ - 0.5σ²)Δt + σ√Δt · Z),  Z ~ N(0,1)",
        keyConcepts: [
            "Deterministic calculators assume you earn the exact same average return every year. Real markets deliver erratic sequences of bull runs and crashes.",
            "Monte Carlo simulation runs 1,000+ randomized return trajectories calibrated to your portfolio's mean and volatility, exposing 10th-percentile (bear), 50th-percentile (median), and 90th-percentile (bull) outcomes.",
            "This is vital near retirement, where an early crash during withdrawals (sequence-of-returns risk) can permanently impair capital."
        ],
        jseExample: "Launch Monte Carlo from Quant Lab to inspect the 90% confidence cone for your JSE ETF retirement portfolio.",
        checkQuestion: {
            prompt: "Why is a Monte Carlo simulation more informative than a single fixed-return compound calculator?",
            options: ["It guarantees the 90th-percentile outcome", "It reveals the probability distribution of outcomes across volatile return sequences", "It eliminates all investment fees"],
            correctIndex: 1,
            explanation: "Monte Carlo captures randomness and sequence-of-returns risk, showing how resilient your plan is in adverse market regimes."
        }
    },
    {
        id: "correlation_covariance",
        track: "advanced",
        order: 19,
        title: "Correlation and Covariance Matrices",
        durationMin: 5,
        toolTab: "quant",
        summary: "Interpret pairwise correlation heatmaps (-1 to +1), covariance shrinkage, and crisis correlation spikes.",
        formula: "ρ(X,Y) = Cov(X,Y) / (σ_X · σ_Y)  ∈ [-1, +1]",
        keyConcepts: [
            "Correlation measures how closely two ETFs move together: +1.0 is identical lockstep, 0.0 is independent, and negative values move opposite to each other.",
            "Covariance scales correlation by each asset's volatility and forms the mathematical backbone of every MPT, Risk Parity, and Stress Test engine.",
            "Beware regime shifts: during acute liquidity panics, equity-to-equity correlations often spike toward +0.9, making low-correlation assets like SA Government Bonds or Gold crucial shock absorbers."
        ],
        jseExample: "JSE Top 40 (STX40) and Gold (GLD) typically exhibit low or near-zero correlation in ZAR, enhancing multi-asset crisis resilience.",
        checkQuestion: {
            prompt: "Which correlation value between two ETFs provides the strongest diversification benefit?",
            options: ["+0.98", "+0.75", "0.00 or negative (e.g., -0.20)"],
            correctIndex: 2,
            explanation: "Lower or negative correlation means when one ETF falls, the other holds steady or rises, sharply reducing overall portfolio drawdowns."
        }
    },
    {
        id: "factor_investing",
        track: "advanced",
        order: 20,
        title: "Factor Investing (Smart Beta on the JSE)",
        durationMin: 6,
        toolTab: "screener",
        summary: "Explore academic return premia — Value, Momentum, Quality, Size, Growth, and Low Volatility — via JSE factor ETFs.",
        formula: "R_i - R_f = α + β_MKT·MKT + β_SMB·SMB + β_HML·HML + β_MOM·MOM + β_QMJ·QMJ + ε",
        keyConcepts: [
            "Factor investing tilts portfolios away from pure market-cap weights toward empirically documented drivers of excess risk-adjusted return (Fama-French & Carhart factors).",
            "Key factors available on the JSE include Quality (high ROE, low debt), Momentum (trailing winners), Value/Dividend Yield (STXDIV), and Multi-Factor AMETFs.",
            "Because individual factors go through multi-year cycles of underperformance, blending complementary factors (e.g., Quality + Value + Momentum) smooths active risk."
        ],
        jseExample: "Satrix Quality (STXQUA), Satrix Momentum (STXMMT), and Satrix DIVI Plus (STXDIV) provide liquid factor tilts on the JSE.",
        checkQuestion: {
            prompt: "Why do institutional investors often combine multiple factors (like Quality + Value + Momentum) rather than betting on a single factor?",
            options: ["Individual factors are cyclical and can underperform for years, while blending them smooths returns", "Single-factor ETFs are illegal on the JSE", "Combining factors eliminates all market risk"],
            correctIndex: 0,
            explanation: "Factors have low cross-correlations with each other; blending them reduces prolonged single-factor drawdown periods."
        }
    }
];

// ─── 2. COMPREHENSIVE FINANCIAL GLOSSARY (30 TERMS) ───────────────────────────
export const EDUCATION_GLOSSARY = [
    { term: "ETF (Exchange Traded Fund)", category: "Basics", formula: "NAV = (Assets - Liabilities) / Units", definition: "A listed basket of shares, bonds, or commodities trading on the JSE like a single share." },
    { term: "AMETF (Actively Managed ETF)", category: "Basics", formula: "Active Alpha = R_AMETF - R_Benchmark", definition: "A JSE-listed ETF where a portfolio manager actively selects securities rather than passively tracking a fixed index." },
    { term: "TER (Total Expense Ratio)", category: "Costs", formula: "TER = Annual Fund Operating Fees / Avg NAV", definition: "The annual percentage cost deducted inside an ETF to cover management, custody, and audit expenses." },
    { term: "TIC (Total Investment Charge)", category: "Costs", formula: "TIC = TER + Transaction Costs (TC)", definition: "The complete annual cost of owning a CIS fund including internal portfolio brokerage and trading friction." },
    { term: "Dividend Yield (Trailing 12M)", category: "Income", formula: "Yield = (Last 12M Distributions / Price) × 100", definition: "Total distributions paid per unit over the trailing 12 months expressed as a percentage of the current unit price." },
    { term: "LDT (Last Day to Trade)", category: "Income", formula: "LDT = Ex-Date - 1 JSE Trading Day", definition: "The final trading day on which purchasing a JSE ETF entitles you to receive the upcoming declared distribution." },
    { term: "Ex-Dividend Date", category: "Income", formula: "Price_Ex ≈ Price_LDT - Distribution", definition: "The first day an ETF trades without entitlement to the upcoming declared distribution." },
    { term: "DRIP (Dividend Reinvestment Plan)", category: "Income", formula: "New Units = Net Dividend / Reinvest Price", definition: "Automatically reinvesting cash distributions to buy additional ETF units, accelerating long-term compounding." },
    { term: "DWT (Dividend Withholding Tax)", category: "SA Tax", formula: "SA DWT = 20% (0% inside TFSA)", definition: "South African tax withheld at source on local equity dividends before payout to taxable discretionary investors." },
    { term: "TFSA (Tax-Free Savings Account)", category: "SA Tax", formula: "R46,000/yr · R500,000 Lifetime · 0% Tax", definition: "SARS Section 12T wrapper exempting investors from SA Capital Gains Tax, SA Dividend Withholding Tax, and interest tax." },
    { term: "Regulation 28", category: "SA Regulation", formula: "Max 75% Equity · 45% Offshore · 25% Property", definition: "Pension Funds Act asset-class limits protecting South African retirement annuities and pension funds from excessive concentration." },
    { term: "CISCA", category: "SA Regulation", formula: "Collective Investment Schemes Control Act", definition: "South African legislation governing regulated unit trusts and JSE ETFs, mandating independent trustees and quarterly disclosures." },
    { term: "FAIS Act", category: "SA Regulation", formula: "Act 37 of 2002 (FSCA Regulated)", definition: "South African law regulating financial advice and intermediary services; analytical tools provide research, not personal FAIS advice." },
    { term: "SENS", category: "Market Data", formula: "Stock Exchange News Service", definition: "Official JSE regulatory wire publishing ETF distribution declarations, factsheet notices, new listings, and suspensions." },
    { term: "CAGR", category: "Performance", formula: "(End / Start)^(1/Years) - 1", definition: "Compound Annual Growth Rate — the smoothed annualised growth rate over a multi-year period." },
    { term: "TWR (Time-Weighted Return)", category: "Performance", formula: "∏(1 + r_subperiod) - 1", definition: "Portfolio performance measure that eliminates the distortion of deposit and withdrawal timing for fair benchmark comparison." },
    { term: "XIRR (Money-Weighted Return)", category: "Performance", formula: "∑ CF_i / (1 + XIRR)^(t_i/365.25) = 0", definition: "Investor's true annualised internal rate of return accounting for exact dates and sizes of every cash deposit and withdrawal." },
    { term: "Volatility (Standard Deviation)", category: "Risk", formula: "σ_ann = σ_daily × √252", definition: "Statistical measure of how widely returns fluctuate around their average; higher volatility implies wider price swings." },
    { term: "Maximum Drawdown", category: "Risk", formula: "(Trough - Peak) / Peak", definition: "Largest peak-to-trough percentage drop suffered by an ETF or portfolio before recovering to a new high." },
    { term: "Sharpe Ratio", category: "Risk-Adjusted", formula: "(R_p - R_f) / σ_p", definition: "Excess return above the SARB risk-free rate earned per unit of total volatility." },
    { term: "Sortino Ratio", category: "Risk-Adjusted", formula: "(R_p - R_f) / σ_downside", definition: "Risk-adjusted return measure that penalises only harmful downside volatility below the target return." },
    { term: "Alpha", category: "Benchmarking", formula: "α = R_portfolio - R_benchmark", definition: "Excess return generated above (or below) an appropriate benchmark index." },
    { term: "Beta (β)", category: "Benchmarking", formula: "Cov(R_i, R_m) / Var(R_m)", definition: "Sensitivity of an ETF's price moves relative to the broad market benchmark (1.0 = moves in line with market)." },
    { term: "Tracking Error", category: "Implementation", formula: "StdDev(R_ETF - R_Index) × √252", definition: "Annualised standard deviation of daily return differences between an ETF and its tracked index." },
    { term: "HHI & Effective Holdings", category: "Diversification", formula: "Eff_N = 1 / ∑(w_i²)", definition: "Herfindahl-Hirschman Index concentration gauge showing how many equal-sized positions a portfolio behaves like." },
    { term: "Correlation (ρ)", category: "Quant", formula: "Cov(X,Y) / (σ_X σ_Y)", definition: "Degree to which two assets move together (-1 perfectly opposite, 0 unrelated, +1 identical lockstep)." },
    { term: "Modern Portfolio Theory (MPT)", category: "Quant", formula: "Min wᵀΣw s.t. μᵀw ≥ R*", definition: "Markowitz framework optimising portfolio weights for maximum return per unit of variance." },
    { term: "Black-Litterman", category: "Quant", formula: "Bayesian Posterior(Π, Views)", definition: "Optimisation model blending market-cap equilibrium priors with explicit investor return views." },
    { term: "Risk Parity / HRP", category: "Quant", formula: "Equal Marginal Risk / Tree Bisection", definition: "Allocation models balancing risk contribution across asset clusters rather than raw capital weights." },
    { term: "Monte Carlo Simulation", category: "Quant", formula: "1,000+ Stochastic GBM Paths", definition: "Probabilistic simulation generating thousands of potential future market paths to test goal success rates." },
    { term: "13-Trigger ETF Surveillance Engine", category: "Alerts", formula: "Price · Tech · Opportunity · SENS · Macro · Risk · RRG", definition: "Automated deterministic rule engine monitoring JSE ETFs across 13 technical, fundamental, macro, portfolio-risk, dividend, drawdown, rotation, and TER/data-quality triggers with cooldowns and 24H digests." },
    { term: "RRG Asset-Class Rotation Quadrant", category: "Quant", formula: "Leading (≥100, ≥100) · Improving · Weakening · Lagging", definition: "Relative Rotation Graph plotting SA Equity, Global Equity, Fixed Income, Real Estate, and Commodities by RS-Ratio (relative strength) vs RS-Momentum (short-term acceleration)." },
    { term: "RSI(14) & MACD Histogram", category: "Technical", formula: "RSI = 100 - 100/(1 + RS₁₄) | MACD = EMA₁₂ - EMA₂₆", definition: "Momentum and trend oscillators derived from JSE ETF daily closes to flag oversold pullbacks (<35), overbought spikes (>70), and bullish/bearish crossovers." },
    { term: "20D Return Z-Score (Momentum Shock)", category: "Technical", formula: "Z = (r_t - μ_20d) / σ_20d", definition: "Measures how many standard deviations an ETF's latest single-day return deviates from its trailing 20-trading-day average, detecting abnormal price shocks." },
    { term: "Encrypted Notification Vault (AES-256-GCM)", category: "Security", formula: "AES-256-GCM + Domain AAD (Telegram / SMTP / Webhook)", definition: "Server-side authenticated encryption vault safeguarding Telegram Bot tokens, SMTP passwords, and Webhook HMAC signing secrets for external ETF alert dispatch." }
];

// ─── 3. GRADED KNOWLEDGE ASSESSMENTS (3 TRACKS × 5 QUESTIONS) ──────────────────
export const ASSESSMENT_QUIZZES = {
    beginner: {
        id: "beginner",
        title: "Beginner JSE ETF Foundations Assessment",
        passPct: 80,
        questions: [
            { id: "b1", prompt: "How does a JSE ETF charge its annual Total Expense Ratio (TER)?", options: ["Monthly debit order", "Deducted inside the daily NAV", "Only on withdrawals"], correctIndex: 1, explanation: "TER is accrued daily inside the ETF's NAV." },
            { id: "b2", prompt: "What is the SA Dividend Withholding Tax (DWT) rate on local equity ETF dividends inside a TFSA?", options: ["20%", "15%", "0%"], correctIndex: 2, explanation: "SA TFSA accounts enjoy 0% SA DWT, 0% CGT, and 0% SA interest tax." },
            { id: "b3", prompt: "Which date determines if you qualify for an ETF distribution on the JSE?", options: ["Last Day to Trade (LDT)", "Payment Date", "Declaration Date"], correctIndex: 0, explanation: "Holding the ETF at close on LDT puts you on the Record Date register." },
            { id: "b4", prompt: "If USD/ZAR rises from R17.00 to R18.70 (+10%) while US stocks stay flat, a ZAR-listed S&P 500 ETF will roughly:", options: ["Drop 10%", "Stay unchanged", "Rise 10% in ZAR"], correctIndex: 2, explanation: "A weaker Rand increases the ZAR translation value of unhedged USD assets." },
            { id: "b5", prompt: "Which asset class typically carries the highest long-term inflation-beating return AND highest short-term volatility?", options: ["Money Market Cash", "Equities", "Short-Term Fixed Deposits"], correctIndex: 1, explanation: "Equities offer the highest long-term real compounding alongside larger periodic drawdowns." }
        ]
    },
    intermediate: {
        id: "intermediate",
        title: "Intermediate Portfolio Construction Assessment",
        passPct: 80,
        questions: [
            { id: "i1", prompt: "What is the statutory maximum offshore limit under South African Regulation 28?", options: ["25%", "45%", "75%"], correctIndex: 1, explanation: "Regulation 28 caps aggregate offshore exposure at 45% for retirement funds." },
            { id: "i2", prompt: "Why can holding both SYG500 (S&P 500) and STXWDM (MSCI World) create hidden concentration?", options: ["Both have ~70%–100% US equity overlap", "Both are SA bond funds", "Neither owns technology stocks"], correctIndex: 0, explanation: "US equities dominate MSCI World (~70%), causing heavy constituent overlap with the S&P 500." },
            { id: "i3", prompt: "Which return metric should you use to compare your portfolio fairly against a market index?", options: ["Time-Weighted Return (TWR)", "Simple Cash Deposit Sum", "Brokerage Fee Total"], correctIndex: 0, explanation: "TWR strips out external deposit/withdrawal timing to isolate investment performance." },
            { id: "i4", prompt: "What is the most CGT-efficient way to rebalance a growing discretionary ETF portfolio?", options: ["Liquidate and rebuy every quarter", "Channel new monthly contributions into underweight ETFs", "Ignore drift permanently"], correctIndex: 1, explanation: "Directing inflows to underweight sleeves reduces drift without triggering Capital Gains Tax." },
            { id: "i5", prompt: "What does Effective Number of Holdings (1 / HHI) measure?", options: ["Annual dividend payout count", "How many equal-weighted positions your portfolio behaves like", "Number of JSE trading days"], correctIndex: 1, explanation: "1/HHI captures concentration; a 10-ETF portfolio dominated by one 80% holding has a very low effective N." }
        ]
    },
    advanced: {
        id: "advanced",
        title: "Advanced Quantitative Portfolio Theory Assessment",
        passPct: 80,
        questions: [
            { id: "a1", prompt: "In the Sharpe Ratio formula (R_p - R_f) / σ_p, what does R_f represent in South Africa?", options: ["Inflation rate", "SARB Risk-Free Cash/Repo hurdle rate", "Maximum Drawdown"], correctIndex: 1, explanation: "Sharpe measures excess return earned above the domestic risk-free cash rate per unit of volatility." },
            { id: "a2", prompt: "What key advantage does the Sortino Ratio have over the Sharpe Ratio?", options: ["It penalises only downside volatility below the target rate", "It ignores returns completely", "It doubles the TER"], correctIndex: 0, explanation: "Sortino isolates harmful downside semi-deviation rather than penalising positive rallies." },
            { id: "a3", prompt: "How does Hierarchical Risk Parity (HRP) avoid traditional Markowitz instability?", options: ["Uses correlation clustering & recursive bisection without matrix inversion", "Always allocates 100% to one ETF", "Ignores asset correlations"], correctIndex: 0, explanation: "HRP avoids inverting ill-conditioned sample covariance matrices, improving out-of-sample robustness." },
            { id: "a4", prompt: "What starting point does the Black-Litterman model use before incorporating investor views?", options: ["Random weights", "Market-cap implied equilibrium returns (Π = δΣw_mkt)", "Zero volatility assumptions"], correctIndex: 1, explanation: "Black-Litterman derives equilibrium priors from market weights and updates them via Bayes' rule." },
            { id: "a5", prompt: "In a traditional 60/40 Equity/Bond portfolio, why does Risk Parity allocate more weight to bonds?", options: ["Bonds have higher volatility", "Equities are far more volatile and otherwise contribute ~85%–90% of total risk", "Bonds are tax-free everywhere"], correctIndex: 1, explanation: "Risk Parity equalises marginal risk contributions, reducing equity dominance over total portfolio risk." }
        ]
    }
};

export function gradeAssessment(track, userAnswers = {}) {
    const quiz = ASSESSMENT_QUIZZES[track] || ASSESSMENT_QUIZZES.beginner;
    let correct = 0;
    const details = quiz.questions.map(q => {
        const picked = userAnswers[q.id];
        const isCorrect = Number(picked) === q.correctIndex;
        if (isCorrect) correct++;
        return {
            id: q.id,
            prompt: q.prompt,
            picked: picked !== undefined ? Number(picked) : null,
            correctIndex: q.correctIndex,
            isCorrect,
            explanation: q.explanation
        };
    });
    const scorePct = Math.round((correct / Math.max(1, quiz.questions.length)) * 100);
    return {
        track: quiz.id,
        title: quiz.title,
        correct,
        total: quiz.questions.length,
        scorePct,
        passed: scorePct >= quiz.passPct,
        details
    };
}

// ─── 4. CURATED EXAMPLE EDUCATIONAL PORTFOLIOS ────────────────────────────────
export const EXAMPLE_PORTFOLIOS = [
    {
        id: "ex_tfsa_beginner",
        name: "Beginner SA TFSA 2-ETF Core",
        level: "Beginner",
        color: "#00f2fe",
        objective: "Ultra-simple, ultra-low-cost global + SA equity core ideal for learning TFSA compounding.",
        allocations: { STXWDM: 60, STX40: 40 },
        estTer: 0.25,
        estYield: 2.3
    },
    {
        id: "ex_reg28_balanced",
        name: "Reg 28 Balanced Retirement Blueprint",
        level: "Intermediate",
        color: "#10b981",
        objective: "Respects SA Regulation 28 limits (45% offshore, 75% equity max) with bond & gold shock absorbers.",
        allocations: { STX40: 30, STXWDM: 35, STXGVI: 20, STXPRO: 10, GLD: 5 },
        estTer: 0.25,
        estYield: 4.1
    },
    {
        id: "ex_income_cashflow",
        name: "Quarterly Income & Dividend Builder",
        level: "Intermediate",
        color: "#f59e0b",
        objective: "Focuses on regular quarterly ZAR distributions across SA dividend equities, government bonds, and REITs.",
        allocations: { STXGVI: 35, STXDIV: 30, STXPRO: 20, STXTRA: 15 },
        estTer: 0.31,
        estYield: 7.4
    },
    {
        id: "ex_all_weather_rp",
        name: "All-Weather Risk Parity Model",
        level: "Advanced",
        color: "#a855f7",
        objective: "Balances risk across growth, inflation, and deflation regimes using equities, nominal bonds, ILBs, and gold.",
        allocations: { STXWDM: 25, STX40: 15, STXGVI: 25, STXILB: 20, GLD: 15 },
        estTer: 0.27,
        estYield: 4.5
    },
    {
        id: "ex_global_growth",
        name: "Global Multi-Region Equity Compounder",
        level: "Advanced",
        color: "#ec4899",
        objective: "High-conviction long-horizon equity portfolio combining US S&P 500, Developed World, Emerging Markets, and JSE Top 40.",
        allocations: { SYG500: 35, STXWDM: 30, STX40: 20, STXEMG: 15 },
        estTer: 0.27,
        estYield: 1.9
    }
];

// ─── 5. FIVE INTERACTIVE LEARNING LABS (POWERED BY REAL JSE ETF DATA) ─────────
function lookupEtf(ticker, universe) {
    const up = String(ticker || "").toUpperCase();
    const live = (universe || []).find(e => String(e.ticker || "").toUpperCase() === up);
    const canon = getCanonicalEtf(up);
    const ac = live?.assetClass || canon?.assetClass || "SA Equity";
    const ter = Number.isFinite(Number(live?.ter ?? canon?.ter)) ? Number(live?.ter ?? canon?.ter) : 0.30;
    const divYield = Number(live?.dividendYield ?? live?.yield ?? canon?.dividendYield ?? 2.8) || 0;
    const rawR = Number(live?.r250);
    const canonR = canon?.performance?.return1y != null ? Number(canon.performance.return1y) * 100 : NaN;
    const ret = (Number.isFinite(rawR) && Math.abs(rawR) > 0.01 && Math.abs(rawR) < 120)
        ? rawR
        : (Number.isFinite(canonR) ? canonR : (ac.includes("Fixed") ? 9.2 : ac.includes("Global") ? 13.5 : 11.8));
    const rawV = Number(live?.volatility);
    const canonV = canon?.riskMetrics?.volatility != null ? Number(canon.riskMetrics.volatility) * 100 : NaN;
    const vol = (Number.isFinite(rawV) && rawV > 1)
        ? rawV
        : (Number.isFinite(canonV) && canonV > 1 ? canonV : (ac.includes("Fixed") ? 7.8 : ac.includes("Global") ? 16.5 : 15.2));
    const isOffshore = ac.toLowerCase().includes("global") || up.includes("500") || up.includes("WDM") || up.includes("NDQ") || up === "STXEMG";
    const isGold = ac.toLowerCase().includes("commod") || up === "GLD" || up === "ETFGLD";
    return {
        ticker: up,
        name: live?.name || canon?.fundName || up,
        assetClass: ac,
        ter: round(ter, 2),
        yieldPct: round(divYield, 2),
        expectedReturnPct: round(ret, 2),
        volPct: round(vol, 2),
        isOffshore,
        isGold
    };
}

/** Lab 1: Change ETF weights and observe live portfolio risk, return, Sharpe & TER */
export function runWeightRiskLab(allocations = { STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 }, providedEtfs = null) {
    const universe = resolveUniverseEtfs(providedEtfs);
    const entries = Object.entries(allocations).filter(([, w]) => Number(w) > 0);
    const sumW = entries.reduce((s, [, w]) => s + Number(w), 0) || 100;

    const breakdown = entries.map(([tk, w]) => {
        const etf = lookupEtf(tk, universe);
        const normW = (Number(w) / sumW) * 100;
        return { ...etf, weightPct: round(normW, 1) };
    });

    const expectedReturnPct = round(breakdown.reduce((s, h) => s + (h.weightPct / 100) * h.expectedReturnPct, 0), 2);
    // Approximate covariance diversification benefit based on asset class spread
    const uniqueAc = new Set(breakdown.map(b => b.assetClass)).size;
    const divFactor = Math.max(0.72, 1.0 - (uniqueAc - 1) * 0.065);
    const weightedVol = breakdown.reduce((s, h) => s + (h.weightPct / 100) * h.volPct, 0);
    const portfolioVolPct = round(weightedVol * divFactor, 2);
    const sharpeRatio = portfolioVolPct > 0 ? round((expectedReturnPct - DEFAULT_SA_RISK_FREE_RATE * 100) / portfolioVolPct, 2) : 0;
    const weightedTerPct = round(breakdown.reduce((s, h) => s + (h.weightPct / 100) * h.ter, 0), 2);
    const weightedYieldPct = round(breakdown.reduce((s, h) => s + (h.weightPct / 100) * h.yieldPct, 0), 2);
    const hhi = breakdown.reduce((s, h) => s + Math.pow(h.weightPct / 100, 2), 0);
    const effectiveN = hhi > 0 ? round(1 / hhi, 2) : 1;

    return { breakdown, expectedReturnPct, portfolioVolPct, sharpeRatio, weightedTerPct, weightedYieldPct, effectiveN };
}

/** Lab 2: Compare low-cost JSE ETF vs high-cost fund over time */
export function runCostComparisonLab({
    lowCostTicker = "STX40",
    highCostTerPct = 1.50,
    initialZar = 100000,
    monthlyZar = 3000,
    grossReturnPct = 11.5,
    years = 20,
    providedEtfs = null
} = {}) {
    const universe = resolveUniverseEtfs(providedEtfs);
    const lowEtf = lookupEtf(lowCostTicker, universe);
    const lowTer = lowEtf.ter;
    const highTer = Math.max(lowTer + 0.1, Number(highCostTerPct) || 1.50);
    const horizon = Math.max(1, Math.min(35, Number(years) || 20));

    const simulate = (terPct) => {
        const netAnn = (grossReturnPct - terPct) / 100;
        const mRate = Math.pow(1 + netAnn, 1 / 12) - 1;
        let val = Number(initialZar) || 0;
        const pts = [round(val, 2)];
        for (let y = 1; y <= horizon; y++) {
            for (let m = 0; m < 12; m++) {
                val = (val + (Number(monthlyZar) || 0)) * (1 + mRate);
            }
            pts.push(round(val, 2));
        }
        return pts;
    };

    const lowSeries = simulate(lowTer);
    const highSeries = simulate(highTer);
    const lowFinal = lowSeries[lowSeries.length - 1];
    const highFinal = highSeries[highSeries.length - 1];
    const feeDragZar = round(lowFinal - highFinal, 2);
    const feeDragPctOfWealth = lowFinal > 0 ? round((feeDragZar / lowFinal) * 100, 2) : 0;

    return {
        lowCostTicker: lowEtf.ticker,
        lowCostName: lowEtf.name,
        lowTerPct: lowTer,
        highTerPct: round(highTer, 2),
        years: horizon,
        labels: Array.from({ length: horizon + 1 }, (_, i) => `Yr ${i}`),
        lowSeries,
        highSeries,
        lowFinalZar: lowFinal,
        highFinalZar: highFinal,
        feeDragZar,
        feeDragPctOfWealth
    };
}

/** Lab 3: Simulate monthly investments (DCA compounding) */
export function runMonthlySimulationLab({
    initialZar = 25000,
    monthlyZar = 3000,
    annualReturnPct = 11.0,
    years = 15
} = {}) {
    const horizon = Math.max(1, Math.min(35, Number(years) || 15));
    const mRate = Math.pow(1 + (Number(annualReturnPct) || 10) / 100, 1 / 12) - 1;
    let val = Math.max(0, Number(initialZar) || 0);
    let contrib = val;
    const labels = ["Yr 0"];
    const totalSeries = [round(val, 2)];
    const contribSeries = [round(contrib, 2)];

    for (let y = 1; y <= horizon; y++) {
        for (let m = 0; m < 12; m++) {
            val = (val + Math.max(0, Number(monthlyZar) || 0)) * (1 + mRate);
            contrib += Math.max(0, Number(monthlyZar) || 0);
        }
        labels.push(`Yr ${y}`);
        totalSeries.push(round(val, 2));
        contribSeries.push(round(contrib, 2));
    }

    const terminalValue = totalSeries[totalSeries.length - 1];
    const totalContributed = contribSeries[contribSeries.length - 1];
    const compoundingGain = round(terminalValue - totalContributed, 2);
    const gainSharePct = terminalValue > 0 ? round((compoundingGain / terminalValue) * 100, 1) : 0;

    return { labels, totalSeries, contribSeries, terminalValue, totalContributed, compoundingGain, gainSharePct };
}

/** Lab 4: Examine the effect of USD/ZAR currency movements */
export function runCurrencyShockLab({
    allocations = { STX40: 35, STXWDM: 35, STXGVI: 20, GLD: 10 },
    usdZarSpot = 17.55,
    fxShockPct = 15, // +15% means Rand weakens 15% (USD/ZAR goes up 15%); -15% means Rand strengthens 15%
    portfolioValueZar = 250000,
    providedEtfs = null
} = {}) {
    const universe = resolveUniverseEtfs(providedEtfs);
    const entries = Object.entries(allocations).filter(([, w]) => Number(w) > 0);
    const sumW = entries.reduce((s, [, w]) => s + Number(w), 0) || 100;
    const shockedUsdZar = round(usdZarSpot * (1 + fxShockPct / 100), 2);

    const rows = entries.map(([tk, w]) => {
        const etf = lookupEtf(tk, universe);
        const normW = Number(w) / sumW;
        // Direct FX sensitivity: Offshore ETFs = 1.0, Gold = 0.95, SA Equity (indirect Rand hedges ~40%) = 0.35, SA Bonds = -0.15
        const fxBeta = etf.isOffshore ? 1.0 : (etf.isGold ? 0.95 : (etf.assetClass.includes("Fixed") ? -0.15 : 0.35));
        const impactPct = round(fxShockPct * fxBeta, 2);
        const sleeveVal = portfolioValueZar * normW;
        const impactZar = round((sleeveVal * impactPct) / 100, 2);
        return {
            ticker: etf.ticker,
            name: etf.name,
            weightPct: round(normW * 100, 1),
            fxBeta,
            impactPct,
            impactZar
        };
    });

    const totalImpactZar = round(rows.reduce((s, r) => s + r.impactZar, 0), 2);
    const totalImpactPct = portfolioValueZar > 0 ? round((totalImpactZar / portfolioValueZar) * 100, 2) : 0;

    return {
        usdZarSpot: round(usdZarSpot, 2),
        shockedUsdZar,
        fxShockPct,
        portfolioValueZar,
        newPortfolioValueZar: round(portfolioValueZar + totalImpactZar, 2),
        totalImpactZar,
        totalImpactPct,
        rows
    };
}

/** Lab 5: Compare different quantitative optimisation methods on the same JSE ETFs */
export function runOptimizationComparisonLab(tickers = ["STX40", "STXWDM", "STXGVI", "GLD"], providedEtfs = null) {
    const universe = resolveUniverseEtfs(providedEtfs);
    const cleanTickers = (tickers || []).map(t => String(t).toUpperCase()).filter(Boolean);
    const models = ["min_variance", "risk_parity", "hrp", "max_sharpe"];

    const opt = runMultiModelOptimization(cleanTickers, {
        models,
        horizon: "3Y",
        riskFreeRate: DEFAULT_SA_RISK_FREE_RATE,
        maxWeight: 0.55,
        etfUniverse: universe
    });

    // Build Equal-Weight baseline + solved models
    const eqAlloc = Object.fromEntries(cleanTickers.map(t => [t, round(100 / cleanTickers.length, 1)]));
    const eqStats = runWeightRiskLab(eqAlloc, universe);

    const rows = [
        {
            modelId: "equal_weight",
            name: "Equal Weight (1/N Baseline)",
            weights: eqAlloc,
            expectedReturnPct: eqStats.expectedReturnPct,
            volPct: eqStats.portfolioVolPct,
            sharpeRatio: eqStats.sharpeRatio,
            terPct: eqStats.weightedTerPct
        }
    ];

    const labelMap = {
        min_variance: "Minimum Variance (GMVP)",
        risk_parity: "Risk Parity (Inverse Vol)",
        hrp: "Hierarchical Risk Parity (HRP)",
        max_sharpe: "Maximum Sharpe Ratio"
    };

    const solvedList = Array.isArray(opt?.models) ? opt.models : [];
    models.forEach(mid => {
        const res = solvedList.find(m => m.modelId === mid) || opt?.results?.[mid];
        const rawW = res?.allocations || res?.weights;
        if (!res || !rawW) return;
        const maxW = Math.max(0, ...Object.values(rawW).map(Number));
        const pctW = {};
        Object.entries(rawW).forEach(([k, v]) => {
            pctW[k.toUpperCase()] = round(maxW <= 1.05 ? Number(v) * 100 : Number(v), 1);
        });
        const stats = runWeightRiskLab(pctW, universe);
        rows.push({
            modelId: mid,
            name: labelMap[mid] || res.modelName || mid,
            weights: pctW,
            expectedReturnPct: Number.isFinite(res.metrics?.expectedReturnPct) ? res.metrics.expectedReturnPct : stats.expectedReturnPct,
            volPct: Number.isFinite(res.metrics?.volatilityPct) ? res.metrics.volatilityPct : stats.portfolioVolPct,
            sharpeRatio: Number.isFinite(res.metrics?.sharpeRatio) ? res.metrics.sharpeRatio : stats.sharpeRatio,
            terPct: Number.isFinite(res.metrics?.weightedTerPct) ? res.metrics.weightedTerPct : stats.weightedTerPct
        });
    });

    return { tickers: cleanTickers, rows };
}

// ─── 6. DOWNLOADABLE LEARNING MATERIALS ───────────────────────────────────────
export function buildStudyGuideHtml(track = "all") {
    const lessons = track === "all" ? LEARNING_LESSONS : LEARNING_LESSONS.filter(l => l.track === track);
    const title = track === "all"
        ? "Complete JSE ETF Investor Study Handbook (Beginner to Advanced)"
        : `JSE ETF ${track.charAt(0).toUpperCase() + track.slice(1)} Learning Path Study Guide`;

    const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${esc(title)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; padding: 24px; line-height: 1.5; font-size: 11.5px; }
  header { background: #0f172a; color: #fff; padding: 18px 22px; border-radius: 8px; margin-bottom: 18px; }
  h1 { margin: 0 0 4px; font-size: 20px; }
  .lesson { border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin-bottom: 14px; break-inside: avoid; }
  .lesson h2 { margin: 0 0 6px; font-size: 14px; color: #0f172a; }
  .formula { background: #f1f5f9; border-left: 3px solid #0284c7; padding: 6px 10px; font-family: monospace; font-size: 11px; margin: 8px 0; }
  .jse { background: #ecfdf5; border-left: 3px solid #10b981; padding: 6px 10px; font-size: 11px; margin-top: 8px; }
  footer { margin-top: 20px; font-size: 9.5px; color: #64748b; border-top: 1px solid #cbd5e1; padding-top: 10px; }
</style>
</head>
<body>
  <header>
    <div style="font-size:10px;letter-spacing:1.2px;text-transform:uppercase;color:#38bdf8;font-weight:700;">JSE ETF Analyzer · Investment Education Centre</div>
    <h1>${esc(title)}</h1>
    <div style="font-size:11px;color:#cbd5e1;">Generated ${new Date().toLocaleDateString("en-ZA")} · ${lessons.length} Structured Lessons</div>
  </header>
  ${lessons.map(l => `
    <div class="lesson">
      <h2>${l.order}. [${l.track.toUpperCase()}] ${esc(l.title)} (${l.durationMin} min)</h2>
      <p style="margin:0 0 6px;color:#334155;">${esc(l.summary)}</p>
      <div class="formula">Formula: ${esc(l.formula)}</div>
      <ul style="margin:6px 0;padding-left:18px;">${l.keyConcepts.map(c => `<li>${esc(c)}</li>`).join("")}</ul>
      <div class="jse"><strong>JSE Example:</strong> ${esc(l.jseExample)}</div>
    </div>
  `).join("")}
  <footer>Educational material only — does not constitute regulated financial advice under the South African FAIS Act (Act 37 of 2002).</footer>
</body>
</html>`;
}

export function buildGlossaryCsv() {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    return [
        ["Term", "Category", "Formula", "Definition"].map(esc).join(","),
        ...EDUCATION_GLOSSARY.map(g => [g.term, g.category, g.formula, g.definition].map(esc).join(","))
    ].join("\r\n");
}
