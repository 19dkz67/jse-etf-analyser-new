# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## TECHNICAL ARCHITECTURE SPECIFICATION

**Document Version:** 1.0.0  
**Status:** Approved  
**Runtime:** Node.js (v18+) Vanilla HTTP + Static Service & Serverless API Routes  
**Frontend:** ES6 Modules (Vanilla Web Standards, CSS Variables, Chart.js, Lucide Icons)  
**Database:** Supabase PostgreSQL 15 with Row-Level Security (RLS) & Local Fallback  

---

### 1. System Topology & Layers

```mermaid
graph TD
    subgraph Client ["Client Presentation Layer (Browser)"]
        UI["17 Route HTML Shells (MPA)"]
        CoreState["Core State (js/core/state.js)"]
        QuantEngine["Central Quant Engine (js/quant/ & js/core/calcEngine.js)"]
        DataProv["Data Provenance (js/core/dataProvenance.js)"]
        Modules["Specialized Feature Modules (js/modules/*)"]
    end

    subgraph Server ["Application Server Layer (server.js / Vercel Serverless)"]
        StaticServer["MIME Static Asset Server (Gzip Compression)"]
        APIProxy["FRED / Stlouisfed Macro Proxy (/api/sarb-cycle, /api/exchange-rate)"]
        BackgroundScheduler["Daily Updater Scheduler (17:30 JSE Close, 08:00 SENS)"]
        AdminBridge["Supabase Service-Role Admin Client"]
    end

    subgraph Data ["Persistence & External Feeds"]
        Postgres["Supabase PostgreSQL (142 ETFs, Prices, Holdings, User Workspaces)"]
        LocalData["Local In-Memory Cache (data.js / local_historical_holdings.json)"]
        FRED["Federal Reserve Bank of St. Louis (SARB Rates, CPI, FX)"]
        JSE_SENS["JSE Regulatory News Service Scraping Pipeline"]
    end

    UI --> CoreState
    CoreState --> QuantEngine
    CoreState --> Modules
    Modules --> DataProv
    UI --> Server
    Server --> Postgres
    Server --> FRED
    Server --> JSE_SENS
    CoreState -. Fallback .-> LocalData
```

---

### 2. Frontend Architecture & Modular Boundaries

The client avoids monolithic bundles and heavy framework churn by adhering to standard ES6 browser modules:
1. **`js/core/state.js`:** Single source of truth for universe ETFs, user portfolios, watchlist, selected comparison assets, custom allocations, and alert rules. Synchronizes bidirectionally with `localStorage` and Supabase.
2. **`js/core/calcEngine.js`:** Pure mathematical calculation engine with zero DOM dependencies. Contains all base statistical and risk formulas (CAGR, Volatility, Sharpe, Sortino, VaR, CVaR, Drawdowns, Beta, Tracking Error).
3. **`js/quant/`:** Institutional quantitative modeling framework featuring a formal model registry (`quantRegistry`), linear algebra matrix tools (`matrix.js`), execution orchestrators (`orchestrator.js`), and standardized output contracts (`resultStandard.js`).
4. **`js/modules/`:** Isolated functional UI controllers handling rendering, event delegation, tooltips, and dynamic charting for each respective view.

---

### 3. Server-Side Infrastructure & APIs

- **`server.js`:** Vanilla Node.js HTTP server configured on port 8080 (auto-incrementing if busy). Provides gzip payload compression, path traversal sanitization, CORS headers, and aggressive cache invalidation headers (`no-cache, no-store`) for active code and data files.
- **Background Cron Engine (`daily_updater.js`):** Child process spawned automatically on server startup. Orchestrates automated closing price synchronization at 17:30 SAST and regulatory SENS ingestion at 08:00 SAST.
- **Serverless API Compatibility:** All `/api/*` endpoints exist both as server routes in `server.js` and standalone Vercel Serverless Functions in `/api/` for zero-configuration cloud deployment.

---

### 4. Performance & Caching Strategy

1. **Payload Compression:** Dynamic gzip encoding cuts price series payloads from ~1.8MB to <250KB.
2. **Macro Indicator Server-Side Cache:** SARB repo rate, CPI, USD/ZAR, and EUR/ZAR feeds from FRED are cached in memory for 24 hours to prevent rate limits.
3. **Lazy Quant Compute:** Intensive routines (Monte Carlo, Efficient Frontier simulations, Matrix inversion) execute on-demand or inside Web Workers rather than on every keystroke.
4. **Virtualization & Pagination:** Large ETF universe tables (142 rows × 18 columns) implement lightweight pagination and DOM recycling to maintain a constant 60 FPS.
