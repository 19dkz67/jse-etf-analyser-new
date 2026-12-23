# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## BACKEND API CONTRACT & REST SPECIFICATION

**Document Version:** 1.0.0  
**Status:** Approved  
**Base URL:** `/api`  
**Content-Type:** `application/json; charset=utf-8`  
**Authentication:** Bearer JWT Token in `Authorization` header (Supabase Auth) for user-scoped endpoints; public endpoints are accessible to guests with rate-limiting.  

---

### 1. Market Data & Public Macro Endpoints

#### `GET /api/config`
- **Description:** Returns client configuration including Supabase public URL, anon public key, and feature flags.
- **Response:**
  ```json
  {
    "SUPABASE_URL": "https://swkwxeobnxgfhmvjwcmm.supabase.co",
    "SUPABASE_KEY": "eyJhbGciOi...",
    "hasOpenaiKey": false,
    "hasExaKey": false
  }
  ```

#### `GET /api/sarb-cycle`
- **Description:** Returns current South African Reserve Bank (SARB) policy rate cycle derived from FRED series `IR3TIB01ZAM156N`.
- **Response:**
  ```json
  {
    "cycle": -1,
    "cycleName": "Easing",
    "repoRate": 7.50,
    "lastDate": "2026-08-01",
    "trend": { "cuts": 2, "hikes": 0, "delta": -0.50 },
    "source": "FRED:IR3TIB01ZAM156N"
  }
  ```

#### `GET /api/exchange-rate`
- **Description:** Trailing 5-year and 1-year historical USD/ZAR currency series from FRED series `DEXSFUS`.
- **Response:**
  ```json
  {
    "currency": "USD",
    "currentRate": 18.25,
    "cycleName": "Strengthening",
    "history5y": [ { "date": "2021-09-01", "rate": 14.45 }, ... ],
    "history12m": [ ... ]
  }
  ```

#### `GET /api/price-history?ticker=STX40`
- **Description:** Historical daily closing prices for specified ETF ticker. Compressed with gzip.
- **Response:**
  ```json
  {
    "ticker": "STX40",
    "count": 1250,
    "prices": [
      { "date": "2021-09-01", "close": 62.40 },
      { "date": "2026-09-04", "close": 84.50 }
    ]
  }
  ```

#### `GET /api/etf-holdings?ticker=STX40`
- **Description:** Granular top look-through constituent company holdings.
- **Response:**
  ```json
  {
    "ticker": "STX40",
    "asOfDate": "2026-08-31",
    "holdings": [
      { "name": "Naspers Ltd", "ticker": "NPN", "weight": 9.42, "sector": "Technology" },
      { "name": "FirstRand Ltd", "ticker": "FSR", "weight": 6.45, "sector": "Financials" }
    ]
  }
  ```

---

### 2. Authenticated User Workspace Endpoints (`/api/user/*`)

#### `GET /api/user/portfolios`
- **Description:** Lists all portfolios owned by authenticated user.
- **Headers:** `Authorization: Bearer <JWT>`
- **Response:**
  ```json
  {
    "success": true,
    "portfolios": [
      {
        "portfolio_id": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        "portfolio_name": "Long-Term Wealth",
        "strategy": "core_growth",
        "holdings_count": 4,
        "is_default": true
      }
    ]
  }
  ```

#### `POST /api/user/portfolios`
- **Description:** Creates or updates a portfolio with allocation weights.
- **Payload:**
  ```json
  {
    "portfolio_name": "Balanced SA-Offshore",
    "description": "50% Top40, 50% S&P500",
    "holdings": [
      { "ticker": "STX40", "allocation": 50.0 },
      { "ticker": "SYG500", "allocation": 50.0 }
    ]
  }
  ```

#### `GET /api/user/watchlists` & `POST /api/user/watchlists`
- **Description:** Manages multi-list watchlists and ticker tracking.

---

### 3. Institutional REST API Specification (`/api/v1/*`)

**Authentication:** Header `X-API-Key: jse_live_...` or `Authorization: Bearer <token>`.
**Rate Limit:** 60 requests per minute per key.

#### `GET /api/v1/health`
- **Description:** Public health check, data freshness certification, and platform metadata.
- **Authentication:** Public (no key required).
- **Response:**
  ```json
  {
    "status": "OPERATIONAL",
    "version": "v1.0-institutional",
    "timestamp": "2026-09-20T18:40:00.000Z",
    "sarbRepoRate": 7.50,
    "activeEtfCount": 50,
    "freshnessTier": "CURRENT",
    "reg28OffshoreLimit": 45.0
  }
  ```

#### `GET /api/v1/etfs`
- **Description:** Complete JSE ETF catalog with TER, 12M distribution yield, and risk rating.
- **Headers:** `X-API-Key: jse_live_...`
- **Response:**
  ```json
  {
    "success": true,
    "count": 50,
    "etfs": [
      {
        "ticker": "STX40",
        "name": "Satrix 40 ETF",
        "issuer": "Satrix",
        "assetClass": "SA Equity",
        "ter": 0.10,
        "yield": 3.45,
        "risk": "Medium-High"
      }
    ]
  }
  ```

#### `GET /api/v1/etfs/:ticker`
- **Description:** Granular intelligence profile for an individual JSE ETF including description, inception date, and benchmark.
- **Headers:** `X-API-Key: jse_live_...`

#### `POST /api/v1/portfolio/analyze`
- **Description:** Programmatic portfolio risk and compliance evaluation.
- **Headers:** `X-API-Key: jse_live_...`, `Content-Type: application/json`
- **Payload:**
  ```json
  {
    "allocations": { "STX40": 50, "SYG500": 30, "STXGVI": 20 },
    "portfolioValue": 250000
  }
  ```
- **Response:**
  ```json
  {
    "success": true,
    "portfolioValue": 250000,
    "holdingCount": 3,
    "totalAllocatedWeight": 100,
    "metrics": {
      "weightedTerPct": 0.160,
      "weightedYieldPct": 4.03,
      "expectedCagrPct": 13.2,
      "annualVolatilityPct": 12.5,
      "sharpeRatio": 0.46,
      "var95MonthlyPct": -4.83,
      "cvar95MonthlyPct": -6.52
    },
    "regulation28": {
      "isCompliant": true,
      "offshorePct": 30.0,
      "equityPct": 80.0,
      "commodityPct": 0.0
    }
  }
  ```

#### `POST /api/v1/portfolio/optimize`
- **Description:** Programmatic institutional allocation solver (HRP, CVaR, Equal Weight).
- **Headers:** `X-API-Key: jse_live_...`, `Content-Type: application/json`
- **Payload:**
  ```json
  {
    "tickers": ["STX40", "SYG500", "STXGVI"],
    "method": "HRP"
  }
  ```
- **Response:**
  ```json
  {
    "success": true,
    "method": "HRP",
    "status": "CONVERGED",
    "tickers": ["STX40", "SYG500", "STXGVI"],
    "weights": { "STX40": 0.25, "SYG500": 0.25, "STXGVI": 0.50 },
    "totalWeight": 1.0,
    "algorithm": "Hierarchical Risk Parity (López de Prado 2016)"
  }
  ```

#### `POST /api/v1/api-keys`
- **Description:** Generates a new institutional API key with custom rate limits.
- **Payload:** `{ "name": "Risk Engine Worker" }`
- **Response:** `{ "success": true, "apiKey": "jse_live_...", "rateLimitPerMin": 60 }`

---

### 4. Alerts & Multi-Channel Notification Delivery Endpoints (`/api/alerts/notifications/*`)

Handled by `server/routes/alerts.js` (and routed via `api/user.js` on Vercel). Sensitive credentials (Telegram Bot Token, SMTP Password, Webhook HMAC Secret) are encrypted at rest with AES-256-GCM via `server/lib/vaultCrypto.js` and are never returned in plaintext.

#### `GET /api/alerts/notifications/config`
- **Description:** Returns current channel enablement flags, non-sensitive connection parameters, minimum severity gate, and masked vault/environment secret hints (`server_vault`, `server_env`, or `unconfigured`).

#### `PUT /api/alerts/notifications/config`
- **Description:** Updates channel settings and encrypts any newly supplied secrets (`telegram_bot_token`, `smtp_password`, `webhook_secret`). Supports explicit clearing via `clear_telegram_token`, `clear_smtp_password`, and `clear_webhook_secret`.
- **Payload Example:**
  ```json
  {
    "telegram_enabled": true,
    "telegram_chat_id": "987654321",
    "telegram_bot_token": "123456:AAH...",
    "email_enabled": true,
    "smtp_host": "smtp.gmail.com",
    "smtp_port": 587,
    "smtp_use_tls": true,
    "smtp_username": "desk@example.com",
    "email_recipients": "investor@example.com",
    "min_severity": "Medium",
    "send_alerts": true,
    "send_daily_digest": true
  }
  ```

#### `POST /api/alerts/notifications/test`
- **Description:** Dispatches a live verification message to a specific channel (`"telegram"`, `"email"`, `"webhook"`) or `"all"` enabled channels and appends a receipt to the delivery audit log.
- **Payload:** `{ "channel": "telegram" }`

#### `POST /api/alerts/notifications/dispatch`
- **Description:** Dispatches a batch of triggered 13-category ETF alert events (`{ "events": [...] }`) or a structured 24H ETF Alert Digest (`{ "digest": {...}, "force": true }`) to enabled external channels respecting `min_severity`.

#### `GET /api/alerts/notifications/logs?limit=50`
- **Description:** Returns up to 200 persisted delivery audit records (`timestamp`, `channel`, `status`, `subject`, `recipient`, `error_detail`).
