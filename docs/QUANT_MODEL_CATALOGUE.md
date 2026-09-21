# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## QUANTITATIVE MODEL CATALOGUE & METHODOLOGY

**Document Version:** 1.0.0  
**Status:** Approved  
**Tolerance:** Floating point ±0.01%  
**Annualisation Factor:** 250 JSE trading days  
**Baseline Risk-Free Rate:** 7.50% (SARB Official Repo Rate)  

---

### 1. Performance & Return Models

#### 1.1 Periodic & Cumulative Total Return
- **Formula:** $R_t = \frac{P_t - P_{t-1} + D_t}{P_{t-1}}$
- **Inputs:** Daily price series $P$, cash distributions $D$.
- **Interpretation:** Discrete growth including reinvested dividends. Missing prices are never converted to zero; gaps are linearly interpolated or flagged as insufficient history.

#### 1.2 Compound Annual Growth Rate (CAGR)
- **Formula:** $\text{CAGR} = \left(\frac{V_{\text{final}}}{V_{\text{start}}}\right)^{\frac{1}{n}} - 1$
- **Inputs:** Initial wealth $V_{\text{start}}$, terminal wealth $V_{\text{final}}$, elapsed trading years $n = \frac{T}{250}$.
- **Tolerances:** Evaluated to 4 decimal places, displayed to 2 decimal places (e.g. 13.19%).

---

### 2. Risk & Tail Risk Models

#### 2.1 Annualised Volatility
- **Formula:** $\sigma_{\text{ann}} = \sqrt{\frac{1}{N - 1} \sum_{i=1}^N (r_i - \bar{r})^2} \times \sqrt{250}$
- **Inputs:** Daily simple return series $r$.

#### 2.2 Downside Deviation (Semi-Deviation)
- **Formula:** $\delta = \sqrt{\frac{1}{N - 1} \sum_{i=1}^N \min(0, r_i - r_{\text{target}})^2} \times \sqrt{250}$
- **Inputs:** Daily return series, target threshold $r_{\text{target}} = 0$ (or risk-free rate per day).

#### 2.3 Maximum Drawdown & Underwater Dynamics
- **Formula:** $\text{DD}_t = \frac{P_t - \max_{0 \le s \le t} P_s}{\max_{0 \le s \le t} P_s}, \quad \text{MDD} = \max_{t} |\text{DD}_t|$
- **Outputs:** Max peak-to-trough drop, current drawdown, underwater duration in days, recovery time.

#### 2.4 Value-at-Risk (VaR 95%) & Conditional VaR (CVaR 95%)
- **Historical VaR 95%:** 5th percentile empirical daily return: $\text{VaR}_{0.95} = -\text{Percentile}(r, 0.05)$.
- **CVaR 95% (Expected Shortfall):** Mean loss strictly beyond the 95% VaR threshold:
  $$\text{CVaR}_{0.95} = -\mathbb{E}[r \mid r \le -\text{VaR}_{0.95}]$$

---

### 3. Risk-Adjusted Ratios & Benchmark Analytics

#### 3.1 Sharpe Ratio
- **Formula:** $\text{Sharpe} = \frac{\text{CAGR} - R_f}{\sigma_{\text{ann}}}$
- **Benchmark:** SARB Repo Rate $R_f = 7.50\%$.

#### 3.2 Sortino Ratio
- **Formula:** $\text{Sortino} = \frac{\text{CAGR} - R_f}{\delta}$
- **Interpretation:** Penalises only downside volatility; eliminates penalisation of upside volatility.

#### 3.3 Tracking Difference vs Tracking Error
- **Tracking Difference (TD):** Discrete net cumulative difference over period $T$:
  $$\text{TD}_T = R_{\text{ETF}, T} - R_{\text{Benchmark}, T}$$
- **Tracking Error (TE):** Volatility of daily active returns:
  $$\text{TE} = \sigma(r_{\text{ETF}} - r_{\text{Benchmark}}) \times \sqrt{250}$$
- **Distinction:** TD measures total return gap (cost & cash drag); TE measures consistency of daily replication.

#### 3.4 Beta & Jensen's Alpha
- **Beta ($\beta$):** $\beta = \frac{\text{Cov}(r_{\text{ETF}}, r_{\text{Benchmark}})}{\text{Var}(r_{\text{Benchmark}})}$
- **Jensen's Alpha ($\alpha$):** $\alpha = R_{\text{ETF}} - [R_f + \beta (R_{\text{Benchmark}} - R_f)]$

---

### 4. Portfolio Optimization & Construction Models

#### 4.1 Mean-Variance Optimization (Markowitz MPT)
- **Objective:** $\min_w w^T \Sigma w$ subject to $\sum w_i = 1, w_i \ge 0$.
- **Max Sharpe Objective:** $\max_w \frac{w^T \mu - R_f}{\sqrt{w^T \Sigma w}}$

#### 4.2 Equal Risk Contribution / Risk Parity
- **Risk Contribution:** $\text{RC}_i = w_i \frac{(\Sigma w)_i}{\sqrt{w^T \Sigma w}}$
- **Condition:** $\text{RC}_i = \text{RC}_j = \frac{\sigma_p}{N} \quad \forall i, j$. Solved via cyclical coordinate descent.

#### 4.3 Black-Litterman Bayesian Model
- Combines market equilibrium prior returns $\Pi = \lambda \Sigma w_{\text{mkt}}$ with subjective investor views $P \mu = Q + \epsilon$ to produce posterior expected returns $\mathbb{E}[R]$ and posterior covariance:
  $$\mathbb{E}[R] = [(\tau \Sigma)^{-1} + P^T \Omega^{-1} P]^{-1} [(\tau \Sigma)^{-1} \Pi + P^T \Omega^{-1} Q]$$
