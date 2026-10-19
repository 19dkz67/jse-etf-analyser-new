# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## INSTITUTIONAL QUANTITATIVE MODEL CATALOGUE & ARCHITECTURE SPECIFICATION

**Document Version:** 2.0.0  
**Status:** Approved for Institutional Production  
**Annualisation Factor:** 250 JSE trading days  
**Baseline Risk-Free Rate ($R_f$):** 7.50% (South African Reserve Bank Official Repo Rate)  
**Regulatory Provenance:** CISCA Section 90, Regulation 28 of the Pension Funds Act, FAIS Code of Conduct  
**Model Catalogue Size:** 51 Active Registered Quantitative Models (100% Deterministic Runners)

---

### 1. Architectural Philosophy: The Layered Model Stack

> *"Build the quantitative core once. Make every future model a plug-in to that core."*

The platform organizes its mathematical calculations into a strict 10-tier unidirectional dependency pipeline:

```text
[Tier 1: Descriptive Analytics & Returns]
                  │
                  ▼
[Tier 2: Volatility, Drawdowns & Tail Risk]
                  │
                  ▼
[Tier 3: Risk-Adjusted Ratios (Sharpe/Sortino/Ulcer)]
                  │
                  ▼
[Tier 4: Covariance Matrices (Sample/Shrinkage/Spearman/EWMA)]
                  │
                  ▼
[Tier 5: Portfolio Construction & Look-Through Decompositions]
                  │
                  ▼
[Tier 6: Mathematical Optimisation Solvers (Markowitz/BL/RP/HRP/CVaR)]
                  │
                  ▼
[Tier 7: Systematic Factors & PCA Dimensionality]
                  │
                  ▼
[Tier 8: Performance Attribution & Macro Regimes]
                  │
                  ▼
[Tier 9: Stochastic Simulation, Sequence Risk & Macro Stress Testing]
                  │
                  ▼
[Tier 10: Drift, Fee Drag, Meta-Disagreement & Non-Linear Research (GARCH/HMM)]
```

Every model executes deterministically in JavaScript (Node.js & modern browser runtime) with zero external server roundtrips or black-box dependencies.

---

### 2. Quant Result Standard (Spec §73 Schema)

Every model in the platform returns an immutable, deterministic result conforming to the standard Section 73 schema:

```typescript
interface QuantResultStandard {
    modelId: string;                     // e.g. "opt.black_litterman"
    modelVersion: string;                // Semantic version, e.g. "1.0.0"
    status: "success" | "insufficient_data" | "convergence_failure" | "error";
    inputs: Record<string, any>;         // Validated inputs
    outputs: Record<string, any>;        // Primary quantitative outputs (scalars, arrays, matrices)
    metrics: Record<string, any>;        // Secondary risk/diagnostic metrics
    assumptions: Record<string, any>;    // e.g. { annualizationFactor: 250, riskFreeRate: 0.075 }
    warnings: string[];                  // Explicit statutory and mathematical notices
    dataQuality: {
        score: number;                   // 0.0 to 1.0
        confidence: "HIGH" | "MEDIUM" | "LOW" | "INSUFFICIENT";
        observationsUsed: number;
    };
    methodology: string;                 // Transparent formula and mathematical definition
    calculatedAt: string;                // ISO 8601 timestamp UTC
}
```

---

### 3. Complete Quantitative Model Catalogue (51 Models)

#### Tier 1: Performance & Descriptive Analytics

##### 1.1 Total Return & Price Return (`perf.total_return`)
- **Discrete Return:** $R_t = \frac{P_t - P_{t-1} + D_t}{P_{t-1}}$ where $D_t$ is cash distribution add-back.
- **Cumulative Wealth Index:** $W_t = W_{t-1} \times (1 + R_t), \quad W_0 = 1.0$.
- **Provenance Rule:** Never mix price returns and total returns. Always explicitly disclose distribution reinvestment assumptions.

##### 1.2 Compound Annual Growth Rate (`perf.cagr`)
- **Formula:**
  $$\text{CAGR} = \left(\frac{V_T}{V_0}\right)^{\frac{250}{T}} - 1$$
- **Horizons:** 1Y, 3Y, 5Y, 10Y, MAX, and custom calendar dates.

##### 1.3 Upside & Downside Capture Ratios (`perf.capture_ratios`)
- **Upside Capture:** $\text{UC} = \frac{\sum_{t \in \{t \mid R_{b,t} > 0\}} R_{a,t}}{\sum_{t \in \{t \mid R_{b,t} > 0\}} R_{b,t}}$
- **Downside Capture:** $\text{DC} = \frac{\sum_{t \in \{t \mid R_{b,t} < 0\}} R_{a,t}}{\sum_{t \in \{t \mid R_{b,t} < 0\}} R_{b,t}}$
- **Capture Ratio:** $\text{CR} = \frac{\text{UC}}{\text{DC}}$. High values ($>1.2$) denote asymmetric alpha.

##### 1.4 Rolling Period Returns (`perf.rolling_return`)
- **Formula:** Overlapping windows of length $W \in \{21, 63, 126, 250, 750\}$ trading days.
- **Metrics:** Min, Max, Median, Interquartile Range, and Percentage of Positive Rolling Periods.

##### 1.5 Excess Return & Tracking Metrics (`perf.excess_return`)
- **Tracking Difference (TD):** $\text{TD}_T = R_{\text{ETF}, T} - R_{\text{Benchmark}, T}$
- **Tracking Error (TE):** $\text{TE} = \sqrt{\frac{250}{N-1} \sum_{t=1}^N (R_{\text{excess}, t} - \bar{R}_{\text{excess}})^2}$

##### 1.6 Win/Loss Analytics & Payoff Ratio (`perf.win_loss`)
- **Win Rate:** $W_r = \frac{N_{\text{pos}}}{N_{\text{total}}}$
- **Payoff Ratio:** $\text{PR} = \frac{\bar{G}}{\bar{L}} = \frac{\text{Average Positive Return}}{|\text{Average Negative Return}|}$
- **Profit Factor:** $\text{PF} = \frac{\sum \text{Gains}}{\sum |\text{Losses}|}$

##### 1.7 Rolling CAGR Consistency (`perf.rolling_cagr`)
- **Formula:** Evaluates $\text{CAGR}_{t, W} = \left(\frac{P_t}{P_{t-W}}\right)^{\frac{250}{W}} - 1$ over sliding 250d, 750d, 1250d horizons to eliminate point-in-time endpoint bias.

---

#### Tier 2: Risk, Volatility & Tail Loss Models

##### 2.1 Annualised Volatility & Downside Deviation (`risk.volatility`)
- **Annualised Volatility:** $\sigma_{\text{ann}} = s \times \sqrt{250}$
- **Downside Semi-Deviation:**
  $$\delta_{\text{downside}} = \sqrt{\frac{1}{N-1} \sum_{t=1}^N \min(0, r_t - r_{\text{target}})^2} \times \sqrt{250}$$

##### 2.2 Maximum Drawdown & Underwater Profile (`risk.max_drawdown`)
- **Drawdown Series:** $\text{DD}_t = \frac{P_t}{\max_{0 \le s \le t} P_s} - 1$
- **Metrics:** $\text{MDD} = \min_t \text{DD}_t$, Peak Date, Trough Date, Recovery Days, and % Time Underwater.

##### 2.3 Ulcer Index & Martin Ratio (`risk.ulcer_index`)
- **Ulcer Index (UI):** Quadratic underwater duration weighting:
  $$\text{UI} = \sqrt{\frac{1}{N} \sum_{t=1}^N (\text{DD}_t \times 100)^2}$$
- **Martin Ratio:** $\text{Martin} = \frac{\text{CAGR} - R_f}{\text{UI}}$.

##### 2.4 Value-at-Risk (`risk.var`)
- **Historical VaR 95% / 99%:** Empirical percentile threshold $q_\alpha$ of daily returns.
- **Parametric VaR:** $\text{VaR}_\alpha = -(\mu - Z_\alpha \sigma)$.

##### 2.5 Conditional Value-at-Risk / Expected Shortfall (`risk.cvar`)
- **Formula:** Coherent risk measure computing mean loss beyond the VaR threshold:
  $$\text{CVaR}_\alpha = -\mathbb{E}[R \mid R \le -\text{VaR}_\alpha]$$

##### 2.6 Tail Risk & Higher Moments (`risk.tail_risk`)
- **Fisher-Pearson Skewness:** $S = \frac{N}{(N-1)(N-2)} \sum \left(\frac{r_i - \bar{r}}{\sigma}\right)^3$
- **Excess Kurtosis:** $K = \frac{N(N+1)}{(N-1)(N-2)(N-3)} \sum \left(\frac{r_i - \bar{r}}{\sigma}\right)^4 - \frac{3(N-1)^2}{(N-2)(N-3)}$
- **Tail Severity:** Worst 1%, 5%, 10% empirical loss expectations.

##### 2.7 Currency Decomposition & FX Hedging Analytics (`risk.fx_hedging`)
- **Dual-Currency Decomposition:** $1 + R_{\text{unhedged, ZAR}} = (1 + R_{\text{local}}) \times (1 + R_{\text{USD/ZAR}})$
- **Synthetic Interest Rate Parity Hedging:** $R_{\text{hedged, ZAR}} = R_{\text{local}} + \frac{R_{f, \text{ZAR}} - R_{f, \text{USD}}}{250}$
- **Shock Absorber Diagnosis:** Evaluates $\rho(R_{\text{local}}, R_{\text{USD/ZAR}})$. In South Africa, negative correlation indicates the ZAR acts as a natural shock absorber buffering offshore equity drawdowns.

---

#### Tier 3: Risk-Adjusted Ratios & Performance Benchmarking

##### 3.1 Sharpe Ratio (`ratio.sharpe`)
- **Formula:** $\text{Sharpe} = \frac{\text{CAGR} - 0.075}{\sigma_{\text{ann}}}$

##### 3.2 Sortino Ratio (`ratio.sortino`)
- **Formula:** $\text{Sortino} = \frac{\text{CAGR} - 0.075}{\delta_{\text{downside}}}$

##### 3.3 Calmar Ratio (`ratio.calmar`)
- **Formula:** $\text{Calmar} = \frac{\text{CAGR}}{|\text{MDD}|}$

##### 3.4 Treynor Ratio (`ratio.treynor`)
- **Formula:** $\text{Treynor} = \frac{\text{CAGR} - 0.075}{\beta}$

##### 3.5 Information Ratio (`ratio.info_ratio`)
- **Formula:** $\text{IR} = \frac{\bar{R}_{\text{excess}}}{\text{Tracking Error}}$

##### 3.6 Omega Ratio (`ratio.omega`)
- **Formula:** $\Omega(\tau) = \frac{\sum \max(0, R_t - \tau)}{\sum \max(0, \tau - R_t)}$ evaluated at $\tau = \frac{0.075}{250}$.

##### 3.7 Jensen's Alpha (`ratio.jensen_alpha`)
- **Formula:** $\alpha = R_p - [R_f + \beta (R_b - R_f)]$

##### 3.8 Sterling Ratio (`ratio.sterling`)
- **Formula:** $\text{Sterling} = \frac{\text{CAGR} - 0.075}{|\text{MDD}| - 0.10}$

##### 3.9 Burke Ratio (`ratio.burke`)
- **Formula:** $\text{Burke} = \frac{\text{CAGR} - 0.075}{\sqrt{\sum_{k=1}^m \text{DD}_k^2}}$

---

#### Tier 4: Covariance & Correlation Structures

##### 4.1 Sample Covariance & Correlation (`cov.sample`)
- **Annualized Covariance:** $\Sigma = \frac{1}{T-1} (R - \bar{R})^T (R - \bar{R}) \times 250$
- **Positive Semi-Definite (PSD) Verification:** Checks $\lambda_{\min}(\Sigma) \ge 0$.

##### 4.2 Ledoit-Wolf Shrinkage Covariance (`cov.shrinkage`)
- **Formula:** $\Sigma_{\text{shrunk}} = \delta F + (1 - \delta) S$ where $F$ is constant correlation target and $\delta \in [0, 1]$ is optimal analytical shrinkage intensity. Ensures numerical stability and invertibility.

##### 4.3 Spearman Rank Correlation (`cov.spearman`)
- **Formula:** Pearson correlation on fractional rank vectors:
  $$r_s = \frac{\text{Cov}(\text{rank}(X), \text{rank}(Y))}{\sigma_{\text{rank}(X)} \sigma_{\text{rank}(Y)}}$$
- **Robustness:** Immune to non-linear monotonicity and extreme single-day market outliers.

##### 4.4 EWMA Exponentially Weighted Covariance (`cov.ewma`)
- **Formula:**
  $$\Sigma_{t} = (1 - \lambda) \sum_{k=0}^\infty \lambda^k (r_{t-k} - \mu)(r_{t-k} - \mu)^T \times 250$$
- **Calibration:** RiskMetrics decay factor $\lambda = 0.94$ (Half-life = 11.2 trading days).

---

#### Tier 5: Portfolio Construction & Look-Through Decompositions

##### 5.1 Portfolio Concentration & HHI (`port.concentration`)
- **Herfindahl-Hirschman Index:** $\text{HHI} = \sum_{i=1}^N w_i^2$
- **Effective Number of Assets:** $N_{\text{eff}} = \frac{1}{\text{HHI}} \in [1, N]$

##### 5.2 Euler Risk Contribution Waterfall (`port.risk_contrib`)
- **Marginal Contribution to Risk (MCR):** $\text{MCR}_i = \frac{(\Sigma w)_i}{\sigma_p}$
- **Component Contribution to Risk (CTR):** $\text{CTR}_i = w_i \times \text{MCR}_i$
- **Euler Identity:** $\sum_{i=1}^N \text{CTR}_i = \sigma_p$ (Percentage risk contributions sum to 100%).

##### 5.3 ETF Holdings Overlap & Duplication (`port.overlap`)
- **Weight Intersection:**
  $$\text{Overlap}(A, B) = \sum_{k \in A \cap B} \min(w_{A, k}, w_{B, k})$$

##### 5.4 Look-Through Single-Stock Aggregation (`port.lookthrough`)
- **True Exposure:** For underlying security $k$:
  $$\text{Exposure}_k = \sum_{j=1}^M w_{\text{ETF}, j} \times w_{j, k}$$
- Deconstructs multi-ETF portfolios down to underlying JSE/global single stocks (e.g. Naspers, Anglo American, Apple, Microsoft).

---

#### Tier 6: Mathematical Optimisation Solvers

##### 6.1 Global Minimum Variance (`opt.min_variance`)
- **Solver:** $\min_w w^T \Sigma w$ subject to $\sum w_i = 1, w_i \ge 0$ (and Regulation 28 asset class caps).

##### 6.2 Tangency Portfolio / Max Sharpe (`opt.max_sharpe`)
- **Solver:** $\max_w \frac{w^T \mu - R_f}{\sqrt{w^T \Sigma w}}$ subject to $\sum w_i = 1, w_i \ge 0$.

##### 6.3 Equal Risk Contribution / Risk Parity (`opt.risk_parity`)
- **Objective:** $\text{CTR}_i = \text{CTR}_j = \frac{\sigma_p}{N} \quad \forall i, j$. Solved via cyclical coordinate descent.

##### 6.4 Maximum Diversification (`opt.max_diversification`)
- **Diversification Ratio:** $\text{DR}(w) = \frac{w^T \sigma}{\sqrt{w^T \Sigma w}}$. Maximizes diversification benefit of asset correlations $<1.0$.

##### 6.5 Black-Litterman Bayesian Asset Allocation (`opt.black_litterman`)
- **CAPM Equilibrium Prior:** $\Pi = \lambda \Sigma w_{\text{mkt}}$ where $\lambda = \frac{E[R_{\text{mkt}}] - R_f}{\sigma_{\text{mkt}}^2}$.
- **Master Posterior Formula:**
  $$\mathbb{E}[R] = [(\tau \Sigma)^{-1} + P^T \Omega^{-1} P]^{-1} [(\tau \Sigma)^{-1} \Pi + P^T \Omega^{-1} Q]$$
- Combines market priors with subjective views $P \mu = Q + \epsilon$ to prevent unstable corner solutions.

##### 6.6 Hierarchical Risk Parity (`opt.hrp`)
- **Methodology:** Tree-clustering covariance allocation using quasi-diagonalization and recursive bisection. Bypasses matrix inversion entirely, eliminating numerical instability in ill-conditioned covariance matrices.

##### 6.7 CVaR Tail Risk Optimization (`opt.cvar`)
- **Objective:** $\min_w \text{CVaR}_{0.95}(w)$ subject to $\sum w_i = 1, w_i \ge 0$. Direct linear programming tail-risk allocation.

---

#### Tier 7: Systematic Factors & Dimensionality

##### 7.1 Multi-Factor Institutional Exposure Model (`factor.multi_factor`)
- **6-Factor MSCI/Barra Standard:** Value, Momentum, Quality, Size, Growth, Low Volatility.
- **Cross-Sectional Scoring:** Standardized Z-scores across all 141 canonical JSE ETFs.

##### 7.2 Principal Component Analysis & Effective Dimensions (`factor.pca`)
- **Spectral Decomposition:** $\Sigma = V \Lambda V^T$ via Jacobi rotations.
- **Effective Dimensionality ($N_{\text{eff}}$):**
  $$N_{\text{eff}} = \frac{(\sum_{i=1}^N \lambda_i)^2}{\sum_{i=1}^N \lambda_i^2}$$
- Quantifies how many truly independent macroeconomic drivers explain portfolio variance.

##### 7.3 Factor Crowding & Concentration Engine (`factor.crowding`)
- **Factor Tilt Aggregation:** $F_k = \sum_i w_i f_{i, k}$.
- **Factor Herfindahl Concentration:** $\text{HHI}_{\text{factor}} = \sum_k F_k^2$.
- **Effective Independent Factor Bets:** $N_{\text{factors}} = \frac{(\sum |F_k|)^2}{\sum F_k^2}$. Uncovers hidden factor concentration where seemingly diverse ETFs hold correlated factor tilts.

---

#### Tier 8: Performance Attribution & Macro Regimes

##### 8.1 Brinson-Fachler Performance Attribution (`attr.brinson`)
- **Allocation Effect:** $A_i = (w_{p, i} - w_{b, i}) \times (R_{b, i} - R_b)$
- **Selection Effect:** $S_i = w_{b, i} \times (R_{p, i} - R_{b, i})$
- **Interaction Effect:** $I_i = (w_{p, i} - w_{b, i}) \times (R_{p, i} - R_{b, i})$

##### 8.2 Historical Macro Regime Analysis (`regime.analysis`)
- **10 Historical Regimes:** 2008 GFC, 2013 Taper Tantrum, 2015 NeneGate Shock, 2020 COVID Crash, 2021 Post-COVID Rebound, 2022 Global Rate Hikes, 2024 GNU Rally, Commodity Supercycle, Commodity Slump, Persistent ZAR Depreciation.

---

#### Tier 9: Simulation, Sequence Risk & Macro Stress Testing

##### 9.1 Monte Carlo Wealth & Goal Simulator (`sim.monte_carlo`)
- **Stochastic Process:** Geometric Brownian Motion (GBM):
  $$S_{t+\Delta t} = S_t \exp\left( (\mu - \tfrac{1}{2}\sigma^2)\Delta t + \sigma \sqrt{\Delta t} Z \right)$$
- **Percentile Fan Curves:** 10th, 25th, 50th (median), 75th, 90th percentiles.

##### 9.2 Sequence-of-Returns Risk & Decumulation (`sim.sequence_risk`)
- **Retirement Decumulation:** Models periodic inflation-escalating withdrawals against stochastic returns.
- **Capital Depletion Probability:** Empirical odds of capital exhaustion before year 15, 20, 25, 30.
- **Sequence Divergence Ratio:** Compares adverse early crash vs delayed crash with identical geometric mean return.

##### 9.3 Macroeconomic Stress Testing Engine (`stress.scenarios`)
- **6 Factor Shock Regimes:**
  1. *SA Equity Market Crash* (-28% domestic equity, +15% gold)
  2. *Global Liquidity Shock* (-35% global equity, +12% USD/ZAR)
  3. *Rand Depreciation Crisis* (+25% USD/ZAR, -10% domestic bonds)
  4. *Commodity Super-Slump* (-30% resources, -12% ZAR)
  5. *Aggressive SARB Rate Hike* (+300 bps repo, -8% domestic bonds)
  6. *Sovereign Debt Downgrade Shock* (-18% domestic equity, -15% bonds, +20% USD/ZAR)

---

#### Tier 10: Rebalancing, Costs, Meta-Models & Research

##### 10.1 Portfolio Drift & Rebalance Engine (`rebalance.drift`)
- **Constituent Drift:** $D_i = w_{\text{current}, i} - w_{\text{target}, i}$
- **Two-Way Turnover:** $\text{Turnover} = \frac{1}{2} \sum_{i=1}^N |D_i|$

##### 10.2 ETF Cost Analytics & Fee Drag Engine (`cost.analytics`)
- **Weighted Total Expense Ratio:** $\text{TER}_{\text{weighted}} = \sum w_i \times \text{TER}_i$
- **Lost Compounding Wealth:** $V_{\text{gross}}(T) - V_{\text{net}}(T)$ over 5, 10, 15, 20 years.

##### 10.3 Model Disagreement Engine (`meta.disagreement`)
- **Multi-Solver Allocation Spread:** Evaluates allocation dispersion across Markowitz, Risk Parity, Min Variance, and Black-Litterman models.
- **Divergence Index:** Quantifies structural optimizer disagreement without black-box model bias.

##### 10.4 GARCH(1,1) Volatility Forecasting (`research.garch`)
- **Specification:**
  $$\sigma_t^2 = \omega + \alpha \epsilon_{t-1}^2 + \beta \sigma_{t-1}^2$$
- **Stationarity Condition:** $\alpha + \beta < 1.0$.
- **Long-Run Unconditional Variance:** $V_L = \frac{\omega}{1 - \alpha - \beta}$.
- **Forward Term Structure:** Multi-horizon conditional volatility projections.

##### 10.5 2-State Hidden Markov Model Regime Detection (`research.hmm`)
- **States:** Latent Regime 0 (Calm / Low Volatility) vs Latent Regime 1 (Turbulent / High Volatility).
- **Inference:** Gaussian HMM with transition probability matrix $\mathbf{A}$, emission distributions $\mathcal{N}(\mu_s, \sigma_s^2)$, and state duration forecasts.

---

### 4. Data Quality, Governance & Provenance (Section 7 Matrix)

The platform evaluates an 11-dimension quantitative data governance audit across the complete canonical universe:

- **Canonical JSE ETF Universe:** 141 Total ETFs (91 Passive Index, 50 AMETFs).
- **Price History Coverage:** 138 mature funds with $\ge 250$ trading days; 3 recent AMETF IPOs tracked with statutory young-history tags.
- **Holdings Transparency:** 127 funds with verified full constituent look-through; 14 funds with statutory quarterly disclosure lag under CISCA Section 90.
- **Statutory TER Auditing:** 100.0% of all 141 funds audited against official FSCA/CISCA MDD factsheets.
- **Issuer Institutional Distribution:** 11 active JSE ETF issuers (Satrix, Sygnia, 1nvest, CoreShares, FNB, Ashburton, Stanlib, Prescient, Nedgroup, UBS, 10X).
- **Overall Data Governance Score:** **97.5% (EXCELLENT)**.

---

### 5. Architectural Invariants

1. **Deterministic Execution:** No AI or probabilistic hallucinations replace core financial mathematics.
2. **Standard Assumptions:** All annualized models default to 250 JSE trading days and SARB 7.50% repo rate unless explicitly overridden with options.
3. **Immutable Output Schema:** Every runner returns the Section 73 envelope with validated inputs, outputs, diagnostic metrics, and statutory warnings.
4. **Universal Availability:** All 51 models are available simultaneously in Node.js server pipelines and browser clients via `window.QuantEngine.run(modelId, inputs, options)`.
