# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## PRODUCT ARCHITECTURE SPECIFICATION

**Document Version:** 1.2.0  
**Status:** Approved / Updated for Unified Shell & 13-Trigger ETF Alerts Engine  
**Target Market:** South African Exchange-Traded Products (JSE-listed ETFs, ETNs, Actively Managed ETFs)  
**Philosophy:** Discover → Analyse → Construct → Test → Monitor → Review → Learn  

---

### 1. Product Vision & Principles

The JSE ETF Investment Intelligence Platform is an institutional-grade ETF research, quantitative analytics, portfolio construction, backtesting, and monitoring terminal. It is not a simplistic "buy/sell recommendation engine" or retail hype tool.

#### Core Product Pillars:
1. **Absolute Transparency & Explainability:** Every quantitative metric, score, or model output has a clear formula, parameter set, and "Why / Explain" pathway.
2. **Data Provenance & Freshness Certification:** Every market-sensitive dataset displays its effective date, source, update frequency, and verification status. No hidden origins.
3. **Quantitative Rigour with Documented Tolerances:** Deterministic mathematical models (±0.01% numerical tolerance), grounded in South African market realities (SARB Repo benchmark, 250 JSE trading days, 20% DWT, Reg 28 constraints).
4. **User Sovereignty & Sandbox Integrity:** Users control scenarios, constraints, and allocations. The platform provides look-through visibility into underlying risks and duplicated holdings rather than prescriptive advice.
5. **Preservation of Existing Working Assets:** Retains all 17 existing routes, backend API services, Supabase persistence layers, and audio/visual accessibility components while expanding institutional depth.

---

### 2. Comprehensive Workflow Architecture

The user experience progresses systematically across 7 interconnected workflow stages:

```mermaid
graph LR
    A["DISCOVER<br/>Explorer, Screener, Compare"] --> B["ANALYSE<br/>Intelligence, X-Ray, Overlap, Risk Lab"]
    B --> C["CONSTRUCT<br/>Portfolio Builder, Optimizer"]
    C --> D["TEST<br/>Backtester, Stress Testing, Frontier"]
    D --> E["MONITOR<br/>Tracker, Dividends, Alerts, Health"]
    E --> F["REVIEW<br/>Reports, Attribution, Drift"]
    F --> G["LEARN<br/>Methodology Centre, Contextual Guides"]
    G -.-> A
```

---

### 3. Master Information Architecture (IA)

| Functional Domain | Primary Route | Sub-Modules & Capabilities |
| :--- | :--- | :--- |
| **COMMAND** | `dashboard.html` | Market Overview (ALSI, USD/ZAR, Gold, SARB Repo), Portfolio KPI strip, Health scorecard, Live watchlists, Alerts feed, Quick Action jump links. |
| **DISCOVER** | `explorer.html`<br/>`screener.html`<br/>`compare.html` | 142+ JSE ETF universe directory, Multi-criteria filter engine (TER, AUM, Asset Class, Risk, Yield), 5-way side-by-side comparative matrix. |
| **BUILD** | `portfolios.html`<br/>`optimizer.html` | Drag-and-drop & slider allocation builder, 100% allocation validation, Markowitz MPT, Risk Parity, Equal Risk Contribution, Black-Litterman. |
| **ANALYSE** | `analytics.html`<br/>`xray.html`<br/>`overlap.html`<br/>`quant.html` | Deep-dive ETF Intelligence profile (DNA, Scorecard, Tracking Difference/Error), Look-Through company exposure, Overlap Matrix & Network Graph, Institutional Risk Lab. |
| **QUANT** | `backtester.html`<br/>`frontier.html`<br/>`quant.html` | Multi-asset historical wealth compounding, Efficient frontier curve generator, Monte Carlo fan charts, Stress test scenario engine. |
| **MONITOR** | `tracker.html`<br/>`tfsa.html`<br/>`pnl.html`<br/>`dividends.html`<br/>`alerts.html`<br/>`sens.html`<br/>`data-quality.html`<br/>`reports.html` | Multi-client position tracking, SARS TFSA R46k/R500k audit, P&L & payment-date dividends, **13-Trigger ETF Surveillance & Alerts Engine** (RRG Asset-Class Rotation, 24H Digests, AES-256-GCM Telegram/SMTP/Webhook/Push delivery), live SENS disclosures, Central Data Quality Centre, and PDF/Excel Reporting Studio. |
| **RESEARCH** | `researchWorkspace.js`<br/>`portfolioReport.js` | Saved screens, custom comparisons, quantitative research notes, institutional PDF/CSV tear sheet generator. |
| **LEARN** | `help.html` | Comprehensive Methodology Centre, formula explanations, video tours with natural British audio narrations, FAIS disclaimers. |

---

### 4. Phased Implementation Roadmap

- **Phase 1 — Foundation / MVP (Current Release):** Unified application shell, canonical information architecture, complete ETF Intelligence profiles, 7-axis ETF DNA, Look-Through X-Ray, Overlap Engine & Graph, Risk Lab, Tracking Difference/Error, True Cost of Ownership, Portfolio Health, Watchlists, Saved Screens, Data Freshness & Provenance, Methodology Centre.
- **Phase 2 — Advanced Quant Engine:** Stochastic Monte Carlo simulator, Parametric/Historical CVaR, Risk Parity & Hierarchical Risk Parity (HRP), Black-Litterman Bayesian allocation, Factor exposure regression, Macro regime segmentation.
- **Phase 3 — Intelligence & Research Workspace:** AI ETF Research Assistant, Contextual AI explainers, Daily Morning Briefing, Automated Weekly Portfolio Review, Multi-format exports (PDF, Excel, CSV).
- **Phase 4 — Institutional & Collaborative Platform:** Data lineage audit trails, historical portfolio versioning (v1, v2, v3), peer research sharing, collaborative team workspaces, institutional REST API.
