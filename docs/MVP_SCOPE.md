# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## MVP SCOPE & CONCRETE BOUNDARY SPECIFICATION

**Document Version:** 1.0.0  
**Status:** Approved  
**Phase:** Phase 1 — Foundation / MVP  

---

### 1. In-Scope MVP Modules (Phase 1 Deliverables)

The Phase 1 MVP delivers an integrated investment intelligence workflow adhering strictly to Acceptance Criteria Sections A through AH:

1. **Application Shell & Grouped IA:** Unified sticky command header, sidebar navigation, universal `Ctrl+K` search, live alert indicators, dark/light theme toggle.
2. **ETF Intelligence Profiles:** Detailed profile for all 142 JSE ETFs (Name, Ticker, Issuer, Asset Class, Benchmark, Inception Date, Fund Age, TER, AUM, Price, Replication Method, Currency, Domicile, Data Freshness).
3. **Transparent ETF Scorecard & 7-Axis ETF DNA:**
   - 10-pillar objective scorecard (Cost, Performance, Risk, Liquidity, Tracking, Diversification, Concentration, Income, Geographic, Currency).
   - 7-axis bipolar DNA panel: Growth ↔ Income, SA ↔ Global, Equity ↔ Bonds, Low Risk ↔ High Risk, Passive ↔ Active, Low Cost ↔ High Cost, Diversified ↔ Concentrated.
4. **ETF Explorer & Multi-Criteria Screener:** Real-time search, filters (Asset Class, Issuer, TER < X, AUM, Yield, Return, Volatility, Benchmark), saved screen configurations.
5. **Multi-ETF Side-by-Side Comparison:** 5-way comparative matrix covering performance, risk, costs, tracking metrics, and exposure.
6. **Portfolio Builder & Allocation Engine:** Interactive allocation sliders, drag-and-drop support, strictly enforced 100.00% validation, multi-portfolio persistence.
7. **Look-Through Portfolio X-Ray:** Company-level constituent extraction, aggregate effective exposure, sector breakdown, country/currency allocation.
8. **Overlap Engine & Network Graph:** Pairwise overlap matrix, duplicated constituent detection (e.g. combined Microsoft exposure across funds), and interactive node-link graph.
9. **Institutional Risk Lab & Explainable Quant:** Volatility, Beta, Alpha, Sharpe, Sortino, VaR (95%), CVaR (95%), Max Drawdown, Underwater series, with contextual "Explain" modals.
10. **Tracking Difference & Tracking Error Modules:** Explicit mathematical distinction between net cumulative return difference (TD) and active return volatility (TE).
11. **True Cost of Ownership Calculator:** Multi-year compounding expense model factoring initial investment, monthly contributions, TER, brokerage, platform fees, estimated bid-ask spread, and FX costs over 1, 5, 10, and 20 years.
12. **Portfolio Health Scoring:** 9-pillar deterministic diagnostic score (0–100) with non-prescriptive factual risk flags.
13. **Data Quality & Provenance Centre:** Real-time freshness tiering (🟢 Current, 🟡 Delayed, 🔴 Stale), source attribution, and verification audit trails.
14. **Methodology Centre:** Comprehensive educational library explaining all 14 major formulas with limitations, inputs, and worked examples.

---

### 2. Explicitly Deferred Capabilities (Post-MVP Phasing)

To ensure stability, numerical accuracy, and zero regressions, the following advanced modules belong to subsequent phases:

- **Phase 2 (Quant Engine):** Full Stochastic Monte Carlo with regime switching, Hierarchical Risk Parity (HRP) cluster dendrograms, Factor regression (Fama-French / Carhart), Macro regime transition matrices.
- **Phase 3 (Intelligence):** Natural language AI Research Assistant with LLM grounding, Automated Morning Briefing email push, Weekly Portfolio PDF generation.
- **Phase 4 (Institutional):** Immutable portfolio versioning (v1, v2, v3), Collaborative team workspaces, Multi-user audit logging, Institutional API keys.
