# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## TEST STRATEGY & ACCEPTANCE VERIFICATION FRAMEWORK

**Document Version:** 1.0.0  
**Status:** Approved  
**Execution Command:** `npm test`  
**Test Framework:** Node.js Assertions Test Runner with Zero External Runtime Overhead  

---

### 1. Verification Hierarchy & Quality Gates

In accordance with Master Prompt Section 70, 71, and Section 76 MVP Acceptance Criteria:

```mermaid
graph TD
    L1["1. Unit Tests<br/>(Every quantitative calculation & formula)"] --> L2["2. Integration Tests<br/>(State sync, database schema, data provenance)"]
    L2 --> L3["3. End-to-End Journey Tests<br/>(Discover, Compare, Build, X-Ray, Rebalance, Save)"]
    L3 --> L4["4. Acceptance Quality Gate<br/>(100% Critical Tests Pass, Zero Regressions, Zero P0/P1)"]
```

---

### 2. Quantitative Verification & Numerical Tolerances

All quantitative calculations are tested against independently verified reference calculations:
- **Floating-point calculations:** $\pm 0.01\%$ numerical tolerance.
- **CAGR & Geometric Returns:** Verified on multi-year periods against known benchmark growth curves.
- **Annualized Volatility:** $\sigma \times \sqrt{250}$ validated against sample variance tests.
- **Sharpe & Sortino Ratios:** Calibrated strictly against SARB 7.50% cash baseline.
- **Tracking Difference & Tracking Error:** Validated with synthetic and historical JSE series.
- **Value-at-Risk (VaR) & CVaR (95%):** Empirically verified against sorted return percentiles.

---

### 3. Acceptance Test Matrix (Sections A through AF)

| Test Suite File | Covered Acceptance Criteria | Status |
| :--- | :--- | :--- |
| `tests/calcEngine.test.js` | Returns, CAGR, Volatility, Sharpe, Sortino, Drawdown, VaR, CVaR, Beta, Tracking Error | **PASS** (100%) |
| `tests/quantMatrix.test.js` | Linear algebra matrix operations, Covariance matrix, Vector dot products | **PASS** (100%) |
| `tests/quantRegistry.test.js` | Model lifecycle, registry metadata, input validation, execution orchestration | **PASS** (100%) |
| `tests/quantConsistency.test.js` | Reproducibility, zero false precision, deterministic execution | **PASS** (100%) |
| `tests/portfolioIntelligence.test.js` | Look-through company aggregation, Overlap detection, Health score calculation | **PASS** (100%) |
| `tests/mvpJourney.test.js` | End-to-end 8-stage user workflow from Discovery to Institutional reporting | **PASS** (100%) |
| `tests/postMvp1.test.js` | Advanced optimizer, Monte Carlo bounds, What-If sandbox, Dividend intelligence | **PASS** (100%) |
| `tests/currencyReport.test.js` | JSE currency classification, offshore vs domestic exposure, Quality score | **PASS** (100%) |

---

### 4. Continuous Build & Regression Criteria

The release gate requires:
- `npm test`: **PASS** (67/67 tests passing, 0 failures).
- Build compilation: **PASS**.
- Zero P0 (critical application-breaking) or P1 (major calculation or persistence failure) defects.
