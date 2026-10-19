# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## INSTITUTIONAL QUANTITATIVE MODEL CATALOGUE & ARCHITECTURE SPECIFICATION (SECTIONS 4 – 142)

**Document Version:** 3.0.0  
**Status:** Approved for Institutional Production & Long-Term Roadmap  
**Annualisation Factor:** 250 JSE trading days  
**Baseline Risk-Free Rate ($R_f$):** 7.50% (South African Reserve Bank Official Repo Rate; SteFI Reference: 8.25%)  
**Regulatory Provenance:** CISCA Section 90, Regulation 28 of the Pension Funds Act, FAIS Code of Conduct  
**Active Registered Models:** 51 Core Production & Research Models  
**Architectural Maxim:** *"Build the quantitative core once. Make every future model a plug-in to that core."*

---

# TABLE OF CONTENTS
1. [Architectural Overview & Model Stack](#1-architectural-overview--model-stack)
2. [Performance & Return Models (§4)](#2-performance--return-models-4)
3. [Risk Models (§5)](#3-risk-models-5)
4. [Risk-Adjusted Performance Models (§6)](#4-risk-adjusted-performance-models-6)
5. [Benchmark & Relative Performance Engine (§7)](#5-benchmark--relative-performance-engine-7)
6. [Modern Portfolio Theory (§8)](#6-modern-portfolio-theory-8)
7. [Covariance & Correlation Models (§9)](#7-covariance--correlation-models-9)
8. [Advanced Covariance Estimation (§10)](#8-advanced-covariance-estimation-10)
9. [Portfolio Risk Decomposition (§11)](#9-portfolio-risk-decomposition-11)
10. [Concentration & Diversification Models (§12 – §13)](#10-concentration--diversification-models-12--13)
11. [ETF Overlap & Look-Through Exposure Models (§14 – §16)](#11-etf-overlap--look-through-exposure-models-14--16)
12. [Factor Models, CAPM & Attribution (§17 – §22)](#12-factor-models-capm--attribution-17--22)
13. [Mathematical Optimisation Solvers (§23 – §31)](#13-mathematical-optimisation-solvers-23--31)
14. [Simulation, Goal Probability & Sequence Risk (§32 – §35)](#14-simulation-goal-probability--sequence-risk-32--35)
15. [Inflation, Currency & FX Hedging Analytics (§36 – §38)](#15-inflation-currency--fx-hedging-analytics-36--38)
16. [Regime Detection, HMM & Time-Series Research (§39 – §43)](#16-regime-detection-hmm--time-series-research-39--43)
17. [Stress Testing, Scenarios & What-If Engine (§44 – §47)](#17-stress-testing-scenarios--what-if-engine-44--47)
18. [Rebalancing, Costs & Fee Drag Models (§48 – §51, §57 – §58)](#18-rebalancing-costs--fee-drag-models-48--51-57--58)
19. [Income, Liquidity & Tracking Analytics (§52 – §56, §59 – §63)](#19-income-liquidity--tracking-analytics-52--56-59--63)
20. [Dimensionality, PCA & Outliers (§64 – §67)](#20-dimensionality-pca--outliers-64--67)
21. [Data Quality, Standards & Result Schema (§68 – §73)](#21-data-quality-standards--result-schema-68--73)
22. [Software Architecture, Pipeline & APIs (§74 – §82)](#22-software-architecture-pipeline--apis-74--82)
23. [Frontend UX, Quant Workbench & Disagreement (§83 – §91)](#23-frontend-ux-quant-workbench--disagreement-83--91)
24. [Machine Learning & AI Explanation Layer (§92 – §94)](#24-machine-learning--ai-explanation-layer-92--94)
25. [Audit Trail, Entities & Numerical Engine (§95 – §104)](#25-audit-trail-entities--numerical-engine-95--104)
26. [Dashboards, Rules, Alerts & Reporting (§105 – §110)](#26-dashboards-rules-alerts--reporting-105--110)
27. [Governance, Anti-Overfitting & Invariants (§111 – §125)](#27-governance-anti-overfitting--invariants-111--125)
28. [Technical Stack, Security & Operations (§126 – §136)](#28-technical-stack-security--operations-126--136)
29. [Roadmap, Definition of Done & Target Vision (§137 – §142)](#29-roadmap-definition-of-done--target-vision-137--142)

---

# 1. ARCHITECTURAL OVERVIEW & MODEL STACK

The platform organizes its mathematical calculations into a strict unidirectional dependency pipeline:

```text
[Raw Market Data: Prices, Dividends, Holdings, FX, Benchmark]
                              │
                              ▼
[Tier 1: Descriptive Analytics & Returns (§4)]
                              │
                              ▼
[Tier 2: Volatility, Drawdowns & Tail Risk (§5)]
                              │
                              ▼
[Tier 3: Risk-Adjusted Ratios & Benchmarking (§6, §7)]
                              │
                              ▼
[Tier 4: Covariance Matrices (Sample, Shrinkage, EWMA, Spearman) (§9, §10)]
                              │
                              ▼
[Tier 5: Portfolio Concentration, Overlap & Look-Through (§11, §12, §14, §15)]
                              │
                              ▼
[Tier 6: Mathematical Optimisation Solvers (Markowitz, Risk Parity, BL, HRP, CVaR) (§8, §23–§30)]
                              │
                              ▼
[Tier 7: Systematic Factors, PCA Dimensionality & Crowding (§17, §60, §64)]
                              │
                              ▼
[Tier 8: Performance Attribution & Macro Regimes (§21, §39, §40)]
                              │
                              ▼
[Tier 9: Stochastic Simulation, Sequence Risk & Macro Stress Testing (§32–§34, §44)]
                              │
                              ▼
[Tier 10: Drift, Fee Drag, Meta-Disagreement & Non-Linear Research (GARCH, HMM) (§48, §57, §86)]
```

---

# 2. PERFORMANCE & RETURN MODELS (§4)

### 4.1 Total Return vs Price Return
- **Price Return:**
  $$R_{\text{price}, t} = \frac{P_t - P_{t-1}}{P_{t-1}}$$
- **Total Return (with cash distribution add-back):**
  $$R_{\text{total}, t} = \frac{P_t - P_{t-1} + D_t}{P_{t-1}}$$
- **Cumulative Wealth Index:**
  $$W_t = W_{t-1} \times (1 + R_t), \quad W_0 = 1.0$$
- **Rule of Separation:** Never mix Price Return, Total Return, Distribution-adjusted Return, and Benchmark-relative Return. All reporting must explicitly state the methodology used.

### 4.2 Compound Annual Growth Rate (CAGR)
- **Formula:**
  $$\text{CAGR} = \left(\frac{V_T}{V_0}\right)^{\frac{250}{T}} - 1 = \left(\frac{V_T}{V_0}\right)^{\frac{1}{n}} - 1$$
- **Standard Horizons:** 1Y (250 days), 3Y (750 days), 5Y (1250 days), 10Y (2500 days), MAX, and custom date spans.

### 4.3 Rolling Returns
- **Evaluation Windows:** 1-month (21d), 3-month (63d), 6-month (126d), 12-month (250d), 3-year (750d), 5-year (1250d).
- **Statistical Outputs:** Average, median, best, worst, standard deviation, interquartile range, percentage positive, and percentage negative.

### 4.4 Rolling CAGR
- **Formula:** Overlapping windows of length $W$:
  $$\text{CAGR}_{t, W} = \left(\frac{P_t}{P_{t-W}}\right)^{\frac{250}{W}} - 1$$
- **Diagnostic Purpose:** Eliminates arbitrary start/end endpoint bias and reveals temporal return persistence across market cycles.

### 4.5 Excess Return & Tracking Metrics
- **Excess Return:**
  $$R_{\text{excess}, t} = R_{\text{portfolio}, t} - R_{\text{benchmark}, t}$$
- **Cumulative Tracking Difference (TD):**
  $$\text{TD}_T = R_{\text{portfolio}, T} - R_{\text{benchmark}, T}$$
- **Annualised Tracking Error (TE):**
  $$\text{TE} = \sqrt{\frac{250}{N-1} \sum_{t=1}^N (R_{\text{excess}, t} - \bar{R}_{\text{excess}})^2}$$

### 4.6 Upside / Downside Capture
- **Upside Capture (UC):**
  $$\text{UC} = \frac{\sum_{t \in \{t \mid R_{b,t} > 0\}} R_{p,t}}{\sum_{t \in \{t \mid R_{b,t} > 0\}} R_{b,t}}$$
- **Downside Capture (DC):**
  $$\text{DC} = \frac{\sum_{t \in \{t \mid R_{b,t} < 0\}} R_{p,t}}{\sum_{t \in \{t \mid R_{b,t} < 0\}} R_{b,t}}$$
- **Capture Ratio:** $\text{CR} = \frac{\text{UC}}{\text{DC}}$. Ratios $>1.20$ indicate convex asymmetric alpha.

### 4.7 Win / Loss Analysis
- **Win Rate:** $W_r = \frac{N_{\text{positive}}}{N_{\text{total}}}$
- **Payoff Ratio:** $\text{PR} = \frac{\bar{G}}{|\bar{L}|} = \frac{\text{Average Gain}}{|\text{Average Loss}|}$
- **Profit Factor:** $\text{PF} = \frac{\sum \text{Gains}}{\sum |\text{Losses}|}$

---

# 3. RISK MODELS (§5)

### 5.1 Volatility
- **Daily Volatility:** Sample standard deviation $s = \sqrt{\frac{1}{N-1} \sum (r_t - \bar{r})^2}$.
- **Annualised Volatility:** $\sigma_{\text{ann}} = s \times \sqrt{250}$ (JSE statutory convention).
- **Periodic Volatility:** Weekly ($\times \sqrt{52}$), Monthly ($\times \sqrt{12}$), Rolling 63d, 126d, 250d.

### 5.2 Downside Volatility & Semi-Deviation
- **Downside Semi-Deviation:**
  $$\delta_{\text{downside}} = \sqrt{\frac{1}{N-1} \sum_{t=1}^N \min(0, r_t - r_{\text{target}})^2} \times \sqrt{250}$$
- Configurable thresholds: Zero ($0\%$), Target return, Risk-free rate ($7.50\%$), or Benchmark return.

### 5.3 Maximum Drawdown (MDD)
- **Drawdown Series:**
  $$\text{DD}_t = \frac{V_t}{\max_{0 \le s \le t} V_s} - 1$$
- **Metrics:** MDD $=\min_t \text{DD}_t$, Peak Date, Trough Date, Recovery Date, Recovery Duration (trading days).

### 5.4 Drawdown Duration & Underwater Profile
- **Underwater Metrics:** Longest drawdown duration, average drawdown recovery time, current drawdown, percentage of time underwater ($\frac{N_{\text{underwater}}}{N_{\text{total}}}$).

### 5.5 Ulcer Index (UI)
- **Downside Persistence Measure:**
  $$\text{UI} = \sqrt{\frac{1}{N} \sum_{t=1}^N (\text{DD}_t \times 100)^2}$$
- **Martin Ratio:** $\text{Martin} = \frac{\text{CAGR} - R_f}{\text{UI}}$.

### 5.6 Value at Risk (VaR)
- **Historical VaR:** Empirical percentile $q_\alpha$ of return distribution (95% and 99%).
- **Parametric VaR:** $\text{VaR}_\alpha = -(\mu - Z_\alpha \sigma)$.
- **Monte Carlo VaR:** Simulated quantile from 10,000 stochastic trials.
- **Horizons:** 1-day, 5-day, 10-day, and custom horizons scaled by $\sqrt{h}$.

### 5.7 Conditional Value at Risk (CVaR / Expected Shortfall)
- **Coherent Risk Measure:** Mean expected loss beyond the VaR cutoff:
  $$\text{CVaR}_\alpha = -\mathbb{E}[R \mid R \le -\text{VaR}_\alpha]$$

### 5.8 Tail Risk & Higher Moments
- **Fisher-Pearson Skewness:** Measures distributional asymmetry.
- **Excess Kurtosis:** Measures fat-tail hazard relative to Gaussian distribution ($K > 0$ indicates fat tails).
- **Tail Severity:** Worst 1%, 5%, and 10% empirical loss expectations.

---

# 4. RISK-ADJUSTED PERFORMANCE MODELS (§6)

| Ratio | Formula | Denominator Risk Metric | Target Standard |
|---|---|---|---|
| **Sharpe Ratio** | $\frac{\text{CAGR} - R_f}{\sigma_{\text{ann}}}$ | Total Annualised Volatility | $> 1.0$ Good, $> 1.5$ Superior |
| **Sortino Ratio** | $\frac{\text{CAGR} - R_f}{\delta_{\text{downside}}}$ | Downside Semi-Deviation | $> 1.5$ Good |
| **Calmar Ratio** | $\frac{\text{CAGR}}{\vert \text{MDD} \vert}$ | Maximum Drawdown Severity | $> 0.5$ Stable |
| **Sterling Ratio** | $\frac{\text{CAGR} - R_f}{\vert \text{MDD} \vert - 0.10}$ | Drawdown minus 10% Floor | $> 1.0$ Institutional |
| **Burke Ratio** | $\frac{\text{CAGR} - R_f}{\sqrt{\frac{1}{N} \sum \text{DD}_t^2}}$ | Ulcer Index Downside Stress | $> 2.0$ Robust |
| **Omega Ratio** | $\frac{\sum \max(0, R_t - \tau)}{\sum \max(0, \tau - R_t)}$ | Probability-Weighted Losses | $> 1.25$ Favourable |
| **Treynor Ratio** | $\frac{\text{CAGR} - R_f}{\beta}$ | Systematic Beta Risk | Scaled against market |
| **Information Ratio**| $\frac{\bar{R}_{\text{excess}}}{\text{TE}}$ | Active Tracking Error | $> 0.5$ Strong Alpha |
| **Jensen's Alpha** | $R_p - [R_f + \beta (R_b - R_f)]$ | CAPM Expected Return | $> 0\%$ Outperformance |

*Note: All ratios calibrate $R_f$ dynamically from the centralized Risk-Free Rate Service (§102).*

---

# 5. BENCHMARK & RELATIVE PERFORMANCE ENGINE (§7)

The centralized Benchmark Service maps every fund to its regulatory and economic benchmark without silent substitution:

| Benchmark ID | Name | Proxy ETF | Asset Class | Currency |
|---|---|---|---|---|
| `JSE_TOP40` | FTSE/JSE Top 40 Index | STX40 | SA Equity | ZAR |
| `JSE_ALLSHARE` | FTSE/JSE All Share Index (ALSI) | SWX40 | SA Equity | ZAR |
| `GLOBAL_SP500` | S&P 500 Net Total Return Index | SYG500 | Global Equity | USD / ZAR |
| `GLOBAL_MSCI_WORLD` | MSCI World Net Total Return Index | STXWDM | Global Equity | USD / ZAR |
| `SA_GOV_BONDS` | JSE Government Bond Index (GOVI) | STXGOV | Fixed Income | ZAR |
| `GOLD_COMMODITY` | Spot Gold ZAR / 1oz Rhodium | GLD | Commodities | ZAR |

**Computed Analytics:** Beta ($\beta$), Alpha ($\alpha$), Tracking Error ($\text{TE}$), Tracking Difference ($\text{TD}$), Information Ratio ($\text{IR}$), Active Return, Active Risk, Correlation ($\rho$), and Capture Ratios.

---

# 6. MODERN PORTFOLIO THEORY (§8)

### 8.1 Mean-Variance Optimisation
- **Formulation:**
  $$\min_w \frac{1}{2} w^T \Sigma w - \lambda w^T \mu \quad \text{s.t.} \quad \sum_{i=1}^N w_i = 1, \quad 0 \le w_i \le w_{\max}$$
- **Supported Objectives:** Global Minimum Variance, Tangency Portfolio (Max Sharpe), Target Return, Target Volatility.
- **Constraints:** Long-only, fully invested, maximum individual weight, Regulation 28 asset class limits (75% equity, 45% offshore).

### 8.2 Efficient Frontier, CML & SML
- **Portfolio Variance:** $\sigma_p^2 = w^T \Sigma w$.
- **Portfolio Expected Return:** $\mathbb{E}[R_p] = w^T \mu$.
- **Capital Market Line (CML):** $\mathbb{E}[R] = R_f + \frac{\mathbb{E}[R_{\text{tangency}}] - R_f}{\sigma_{\text{tangency}}} \sigma$.
- **Security Market Line (SML):** $\mathbb{E}[R_i] = R_f + \beta_i (\mathbb{E}[R_m] - R_f)$.

---

# 7. COVARIANCE & CORRELATION MODELS (§9)

- **Pearson Correlation:** Standard linear co-movement $\rho_{ij} = \frac{\text{Cov}(i, j)}{\sigma_i \sigma_j}$.
- **Spearman Rank Correlation:** Monotonic rank-order correlation, immune to non-linear anomalies and single-day outliers.
- **Kendall Tau:** Pairwise concordance correlation.
- **Rolling Correlation:** Sliding 63d, 126d, 250d windows to detect diversification breakdown during liquidity shocks.
- **Correlation Regimes:** Categorization into Low ($\rho < 0.2$), Normal ($0.2 \le \rho \le 0.6$), High ($0.6 < \rho \le 0.85$), and Crisis ($\rho > 0.85$) regimes.

---

# 8. ADVANCED COVARIANCE ESTIMATION (§10)

1. **Sample Covariance:** Baseline unbiased sample estimator.
2. **Ledoit-Wolf Shrinkage:** Optimal convex combination $\Sigma_{\text{shrunk}} = \delta F + (1 - \delta) S$ where $F$ is a constant-correlation target. Guarantees invertibility and well-conditioned eigenvalues.
3. **EWMA Exponentially Weighted Covariance:** RiskMetrics standard with decay $\lambda = 0.94$ (half-life $11.2$ days). Emphasizes recent volatility innovations.
4. **Diagnostic Attributes:** Every estimator returns Estimator Type, Lookback Days, Decay Factor ($\lambda$), Condition Number $\kappa(\Sigma)$, and Missing Data Treatment.

---

# 9. PORTFOLIO RISK DECOMPOSITION (§11)

- **Marginal Contribution to Risk (MCR):**
  $$\text{MCR}_i = \frac{\partial \sigma_p}{\partial w_i} = \frac{(\Sigma w)_i}{\sigma_p}$$
- **Component Contribution to Risk (CTR):**
  $$\text{CTR}_i = w_i \times \text{MCR}_i$$
- **Euler Risk Allocation Identity:**
  $$\sum_{i=1}^N \text{CTR}_i = \sigma_p, \quad \sum_{i=1}^N \frac{\text{CTR}_i}{\sigma_p} = 100\%$$
- **Risk Waterfall:** Exposes capital weight vs percentage risk contribution. Identifies assets that consume risk out of proportion to capital.

---

# 10. CONCENTRATION & DIVERSIFICATION MODELS (§12 – §13)

- **Herfindahl-Hirschman Index (HHI):**
  $$\text{HHI} = \sum_{i=1}^N w_i^2 \in \left[\frac{1}{N}, 1.0\right]$$
- **Effective Number of Assets ($N_{\text{eff}}$):**
  $$N_{\text{eff}} = \frac{1}{\sum_{i=1}^N w_i^2}$$
- **Effective Diversification:** Evaluates independent risk sources across asset classes, geographies, sectors, issuers, and factor tilts.
- **Golden Axiom:** *Number of ETFs $\ne$ Number of Independent Risks.*

---

# 11. ETF OVERLAP & LOOK-THROUGH EXPOSURE MODELS (§14 – §16)

### 14. Weight Intersection Overlap
$$\text{Overlap}(A, B) = \sum_{k \in A \cap B} \min(w_{A, k}, w_{B, k})$$
Outputs overlap percentage, duplicated constituent count, largest shared single exposure, and sector/geographic duplication.

### 15. Look-Through Exposure Aggregation
For underlying security $k$ across portfolio ETFs:
$$\text{Exposure}_k = \sum_{j=1}^M w_{\text{ETF}, j} \times w_{j, k}$$
Reveals true single-stock concentration (e.g. Naspers, Apple, Anglo American) hidden across multiple funds.

### 16. Multi-Dimensional Exposure
Nested aggregation across Countries, Currencies, Sectors, Asset Classes, and Statutory Regulation 28 tiers.

---

# 12. FACTOR MODELS, CAPM & ATTRIBUTION (§17 – §22)

- **Factor Analytics Engine:** 6 core standardized style factors: Value, Growth, Momentum, Quality, Size, Low Volatility.
- **CAPM Regression:** $R_i - R_f = \alpha_i + \beta_i (R_m - R_f) + \epsilon_i$.
- **Multi-Factor Regression:** Fama-French 3-factor and 5-factor specifications with $t$-statistics, $p$-values, and $R^2$.
- **Brinson-Fachler Attribution:**
  - Allocation Effect: $A_i = (w_{p, i} - w_{b, i}) \times (R_{b, i} - R_b)$
  - Selection Effect: $S_i = w_{b, i} \times (R_{p, i} - R_{b, i})$
  - Interaction Effect: $I_i = (w_{p, i} - w_{b, i}) \times (R_{p, i} - R_{b, i})$
- **Return-Based Style Analysis (RBSA):** Constrained quadratic programming estimating exposures to benchmark style indices.

---

# 13. MATHEMATICAL OPTIMISATION SOLVERS (§23 – §31)

1. **Equal Risk Contribution / Risk Parity (§23):**
   $$\text{CTR}_i = \text{CTR}_j = \frac{\sigma_p}{N} \quad \forall i, j$$
   Solved via cyclical coordinate descent.
2. **Hierarchical Risk Parity (HRP) (§24):**
   Tree-clustering covariance allocation using correlation distance $d_{i,j} = \sqrt{\frac{1 - \rho_{i,j}}{2}}$, quasi-diagonalisation, and recursive bisection. Avoids matrix inversion completely.
3. **Maximum Diversification (§26):**
   $$\max_w \frac{w^T \sigma}{\sqrt{w^T \Sigma w}}$$
4. **Minimum CVaR Portfolio (§28):**
   Direct linear programming tail-risk allocation minimizing 95% Expected Shortfall.
5. **Black-Litterman Model (§30):**
   Combines CAPM equilibrium prior $\Pi = \lambda \Sigma w_{\text{mkt}}$ with subjective investor views $P \mu = Q + \epsilon$:
   $$\mathbb{E}[R] = [(\tau \Sigma)^{-1} + P^T \Omega^{-1} P]^{-1} [(\tau \Sigma)^{-1} \Pi + P^T \Omega^{-1} Q]$$
   Prevents extreme, unstable corner solutions.

---

# 14. SIMULATION, GOAL PROBABILITY & SEQUENCE RISK (§32 – §35)

- **Geometric Brownian Motion (GBM) Monte Carlo (§32):**
  $$S_{t+\Delta t} = S_t \exp\left( (\mu - \tfrac{1}{2}\sigma^2)\Delta t + \sigma \sqrt{\Delta t} Z \right)$$
  Generates 10th, 25th, 50th (median), 75th, and 90th percentile fan curves across 5 to 30-year horizons.
- **Goal Probability Engine (§33):** Calculates the empirical probability of achieving target real terminal capital or income.
- **Sequence-of-Returns Risk (§34):** Models retirement decumulation with inflation-linked monthly withdrawals. Evaluates early-sequence crash scenarios and computes capital depletion probabilities.
- **Dynamic Withdrawal Models (§35):** Fixed percentage, inflation-adjusted, and Guyton-Klinger guardrail spending.

---

# 15. INFLATION, CURRENCY & FX HEDGING ANALYTICS (§36 – §38)

- **Real Return:**
  $$R_{\text{real}} = \frac{1 + R_{\text{nominal}}}{1 + \text{Inflation}} - 1$$
- **Dual-Currency Decomposition (§37):**
  $$1 + R_{\text{unhedged, ZAR}} = (1 + R_{\text{local}}) \times (1 + R_{\text{USD/ZAR}})$$
- **Synthetic FX Hedging via Interest Rate Parity (§38):**
  $$R_{\text{hedged, ZAR}} = R_{\text{local}} + \frac{R_{f, \text{ZAR}} - R_{f, \text{USD}}}{250}$$
- **Currency Shock Absorber Diagnosis:** Evaluates $\rho(R_{\text{local}}, R_{\text{USD/ZAR}})$. A negative correlation indicates the Rand acts as a natural shock absorber buffering offshore equity drawdowns during global risk-off events.

---

# 16. REGIME DETECTION, HMM & TIME-SERIES RESEARCH (§39 – §43)

- **Historical Macro Regimes (§39):** Pre-calibrated regimes (2008 GFC, 2013 Taper Tantrum, 2015 NeneGate, 2020 COVID Crash, 2022 Rate Hikes, 2024 GNU Rally).
- **2-State Hidden Markov Model (HMM) (§40):** Latent state estimation (State 0: Calm/Low Volatility vs State 1: Turbulent/High Volatility) via Baum-Welch expectation-maximization and Viterbi decoding.
- **GARCH(1,1) Volatility Forecasting (§41, §42):**
  $$\sigma_t^2 = \omega + \alpha \epsilon_{t-1}^2 + \beta \sigma_{t-1}^2 \quad (\alpha + \beta < 1.0)$$
  Produces forward conditional volatility term structures and shock half-life estimates.
- **Dynamic Conditional Correlation (DCC) (§43):** Research model tracking time-varying cross-asset diversification.

---

# 17. STRESS TESTING, SCENARIOS & WHAT-IF ENGINE (§44 – §47)

### 44. Predefined Macroeconomic Stress Scenarios
1. **SA Equity Market Crash:** $-28\%$ domestic equity, $+15\%$ gold, $+8\%$ USD/ZAR.
2. **Global Liquidity Shock:** $-35\%$ global equity, $+12\%$ USD/ZAR, $-5\%$ domestic bonds.
3. **Rand Depreciation Crisis:** $+25\%$ USD/ZAR, $-10\%$ domestic bonds, $+18\%$ offshore equity in ZAR.
4. **Commodity Super-Slump:** $-30\%$ resources, $-12\%$ ZAR, $-15\%$ Top 40.
5. **Aggressive SARB Rate Hike:** $+300$ bps repo rate, $-8\%$ domestic bonds, $+4\%$ ZAR.
6. **Sovereign Debt Downgrade Shock:** $-18\%$ domestic equity, $-15\%$ bonds, $+20\%$ USD/ZAR.

### 45. Custom Scenario & What-If Engines
Enables user-defined shocks across assets and currencies, comparing Current Portfolio vs Alternative Portfolio across all risk, return, and fee metrics.

---

# 18. REBALANCING, COSTS & FEE DRAG MODELS (§48 – §51, §57 – §58)

- **Constituent Drift:** $D_i = w_{\text{current}, i} - w_{\text{target}, i}$.
- **Two-Way Portfolio Turnover:**
  $$\text{Turnover} = \frac{1}{2} \sum_{i=1}^N |D_i|$$
- **Rebalance Triggers:** Calendar (monthly, quarterly, annual) and Threshold (drift $> 5\%$).
- **Weighted Total Expense Ratio (TER):** $\text{TER}_{\text{weighted}} = \sum w_i \times \text{TER}_i$.
- **Compounding Wealth Drag:** Evaluates lost wealth $V_{\text{gross}}(T) - V_{\text{net}}(T)$ over 5, 10, 15, and 20-year horizons.

---

# 19. INCOME, LIQUIDITY & TRACKING ANALYTICS (§52 – §56, §59 – §63)

- **Dividend Stability & Income Concentration:** Historical yields, distribution cuts/increases, and top-3 ETF income concentration.
- **Tracking Difference (TD) & Tracking Error (TE):** Rolling ETF deviation from benchmark index.
- **Replication Method Classification:** Physical full replication, physical sampling, synthetic swap-backed.
- **Factor Crowding Engine (§60):** Aggregates factor bets to compute factor concentration HHI and effective number of independent factor bets ($N_{\text{factors}}$).
- **Correlation Network & Graph Analytics (§61 – §63):** Graphical clustering of ETFs by return co-movement, overlap, and sector exposure.

---

# 20. DIMENSIONALITY, PCA & OUTLIERS (§64 – §67)

- **Principal Component Analysis (PCA):** Spectral decomposition of correlation matrix $\Sigma = V \Lambda V^T$ via Jacobi rotations.
- **Effective Dimensionality ($N_{\text{eff}}$):**
  $$N_{\text{eff}} = \frac{(\sum_{i=1}^N \lambda_i)^2}{\sum_{i=1}^N \lambda_i^2}$$
- **Outlier Detection (§67):** Flags statistical anomalies, price jumps, and stale data without unrecorded modifications.

---

# 21. DATA QUALITY, STANDARDS & RESULT SCHEMA (§68 – §73)

### 73. Quant Result Standard Schema
Every model returns an immutable, deterministic JSON envelope:

```typescript
interface QuantResultStandard {
    modelId: string;                     // e.g. "opt.black_litterman"
    modelVersion: string;                // e.g. "1.0.0"
    status: "success" | "insufficient_data" | "convergence_failure" | "error";
    inputs: Record<string, any>;         // Validated input parameters
    outputs: Record<string, any>;        // Primary quantitative outputs (scalars, vectors, matrices)
    metrics: Record<string, any>;        // Diagnostic and secondary metrics
    assumptions: {
        annualizationFactor: number;     // Default: 250
        riskFreeRate: number;            // Default: 0.075
        benchmark: string;               // e.g. "JSE_TOP40"
        returnConvention: "simple" | "log";
    };
    warnings: string[];                  // Explicit mathematical and statutory notices
    dataQuality: {
        score: number;                   // 0.0 to 1.0
        confidence: "HIGH" | "MEDIUM" | "LOW" | "INSUFFICIENT";
        observationsUsed: number;
        missingCount: number;
    };
    methodology: string;                 // Transparent formula and mathematical definition
    calculatedAt: string;                // ISO 8601 UTC timestamp
}
```

---

# 22. SOFTWARE ARCHITECTURE, PIPELINE & APIS (§74 – §82)

### 74. Modular Directory Architecture
```text
js/quant/
├── core/
│   ├── matrix.js            // Numerical matrix operations & decomposition
│   ├── registry.js          // Model registration, validation, dependency graph
│   ├── orchestrator.js      // Pipeline execution, covariance caching
│   ├── export.js            // CSV, JSON, table serialization
│   └── resultStandard.js    // Result standard envelope builder
├── models/
│   ├── performance/         // Total return, CAGR, rolling returns, win/loss
│   ├── risk/                // Volatility, drawdown, ulcer, VaR, CVaR, tail, FX
│   ├── ratios/              // Sharpe, Sortino, Calmar, Sterling, Burke, Omega
│   ├── portfolio/           // Concentration, Euler risk waterfall, overlap, lookthrough
│   ├── covariance/          // Sample, shrinkage, Spearman, EWMA
│   ├── optimization/        // MinVar, MaxSharpe, RiskParity, MaxDiv, BL, HRP, MinCVaR
│   ├── factors/             // Multi-factor, PCA, factor crowding
│   ├── attribution/         // Brinson-Fachler active attribution
│   ├── simulation/          // Monte Carlo, sequence-of-returns risk
│   ├── stress/              // Macro shock scenarios
│   ├── rebalancing/         // Drift and turnover engine
│   ├── costs/               // TER and compounding fee drag
│   ├── meta/                // Model disagreement engine
│   └── research/            // GARCH(1,1), Hidden Markov Models
└── index.js                 // Unified Quant Platform entry point
```

### 79. REST API Endpoints
- `GET /api/quant/benchmarks` — Benchmark catalog and proxy tickers.
- `GET /api/quant/risk-free-rate` — Official SARB repo rate ($7.50\%$) and SteFI rate ($8.25\%$).
- `GET /api/quant/models` — List registered models with category/tier/status filters.
- `GET /api/quant/models/:id` — Model metadata and dependency graph.
- `POST /api/quant/run` — Deterministic model execution.
- `GET /api/quant/snapshot` — Reproducible data snapshots.
- `POST /api/quant/export` — Download CSV/JSON exports.

---

# 23. FRONTEND UX, QUANT WORKBENCH & DISAGREEMENT (§83 – §91)

- **Progressive Disclosure (§83):** Basic $\rightarrow$ Intermediate $\rightarrow$ Advanced $\rightarrow$ Research tiers.
- **Quant Workbench (§84):** Configurable interactive workspace (Universe, Horizon, Benchmark, $R_f$, Solver, Constraints, Run, Compare, Export).
- **Model Disagreement Engine (§86):** Transparently highlights divergence across optimizers (Max Sharpe vs Risk Parity vs Min CVaR vs Black-Litterman) without black-box favoritism.
- **Lookback Analysis (§88):** Compares 1Y, 3Y, 5Y, 10Y, MAX horizons side-by-side.

---

# 24. MACHINE LEARNING & AI EXPLANATION LAYER (§92 – §94)

- **Architecture:** Market Data $\rightarrow$ Quantitative Engine $\rightarrow$ Validated Metrics $\rightarrow$ Portfolio Intelligence Rules $\rightarrow$ AI Explanation.
- **Absolute Boundary:** The LLM never calculates financial metrics that the quantitative engine calculates deterministically.
- **Explanation Phrasing (§125):** Always uses objective terminology (*"The model estimates..."*, *"Historically..."*, *"Based on the selected period..."*). Avoids deterministic buy/sell advice.

---

# 25. AUDIT TRAIL, ENTITIES & NUMERICAL ENGINE (§95 – §104)

- **Audit Trail & Provenance (§95, §97):** Every calculation records timestamp, model version, data version, and input parameters.
- **Numerical Robustness (§98, §99):** Inversion via Gauss-Jordan elimination with partial pivoting, condition number checking, Cholesky decomposition, and Jacobi eigenvalue solvers. Matrix singularities produce graceful warnings rather than silent NaN errors.

---

# 26. DASHBOARDS, RULES, ALERTS & REPORTING (§105 – §110)

- **Portfolio Health 2.0 (§106):** Multi-dimensional radar profile (Diversification, Risk, Concentration, Cost, Liquidity, Factor Tilt, Currency, Drawdown, Income, Data Quality).
- **Rule Engine (§107):** Evaluates deterministic findings on concentration thresholds, overlap limits, tail risk, and tracking error spikes.
- **Institutional Export (§110):** Full CSV and JSON export of metrics, allocations, and covariance matrices.

---

# 27. GOVERNANCE, ANTI-OVERFITTING & INVARIANTS (§111 – §125)

- **Model Lifecycle (§118):** `PROPOSED` $\rightarrow$ `DEVELOPMENT` $\rightarrow$ `VALIDATION` $\rightarrow$ `EXPERIMENTAL` $\rightarrow$ `PRODUCTION` $\rightarrow$ `DEPRECATED`.
- **Anti-Overfitting Rules (§120):** No look-ahead bias, strict out-of-sample testing, explicit transaction cost modeling, and survivorship bias disclosures.
- **Cross-Model Consistency Invariants (§122):**
  $$\sum w_i = 100\%, \quad \sum \text{CTR}_i = \sigma_p, \quad \text{Overlap} \le 100\%, \quad \text{Probabilities} \in [0, 1]$$

---

# 28. TECHNICAL STACK, SECURITY & OPERATIONS (§126 – §136)

- **Zero Heavy Dependencies:** Core calculations execute natively in vanilla JavaScript ES modules.
- **Security & Validation (§130):** Server-side schema sanitization, CORS restrictions, rate limiting, and parameter boundary checking.
- **Observability (§131):** Numerical failure logging, latency monitoring, and calculation condition warnings.
- **Financial Disclaimer (§136):** Explicit disclosures that quantitative models are based on historical estimates, simulations are hypothetical, and outputs do not constitute personalized financial advice.

---

# 29. ROADMAP, DEFINITION OF DONE & TARGET VISION (§137 – §142)

### 137. 8-Step Implementation Sequence
1. **Audit:** Comprehensive audit of existing calculations, data feeds, and frontends.
2. **Identification:** Map existing calculations and eliminate duplication.
3. **Foundation:** Construct Quant Core, Model Registry, and Matrix Engine.
4. **Migration:** Route all page calculations through the centralized engine.
5. **Tier 1 MVP:** Production verification of return, volatility, Sharpe, and drawdown models.
6. **Model Registry:** Enforce declarative registration across all analytical modules.
7. **Quant Workbench:** Deliver interactive multi-model testing environment.
8. **Progressive Advanced Models:** Roll out CVaR, Risk Parity, Monte Carlo, Black-Litterman, HRP, PCA, GARCH, and HMM.

### 138. Definition of Done
A model is production-ready only when it is deterministic, centrally registered, versioned, inputs are validated, data provenance is attached, unit tests pass, and methodology is documented.

### 140. Ultimate Product Vision
```text
DISCOVER      → What JSE ETFs exist?
UNDERSTAND    → What does this ETF actually own?
COMPARE       → How does it compare with alternatives?
BUILD         → How can I construct a portfolio?
QUANTIFY      → What return and risk characteristics does it have?
DECOMPOSE     → Where is my portfolio risk actually coming from?
OPTIMISE      → How do different portfolio construction models allocate capital?
SIMULATE      → What range of outcomes could occur?
STRESS        → What happens under adverse scenarios?
ATTRIBUTE     → Why did performance happen?
MONITOR       → What changed?
ALERT         → What requires attention?
EXPLAIN       → Can the platform explain the result using evidence?
REPORT        → Can the analysis be reproduced and professionally documented?
```

### 141. Core Principle
> **"Build the quantitative core once. Make every future model a plug-in to that core."**
