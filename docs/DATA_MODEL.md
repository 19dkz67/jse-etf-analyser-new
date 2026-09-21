# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## CANONICAL DATA MODEL SPECIFICATION

**Document Version:** 1.0.0  
**Status:** Approved  
**Schema Engine:** PostgreSQL 15 (Supabase) + TypeScript/JSDoc Data Definitions  

---

### 1. Entity-Relationship Diagram

```mermaid
erDiagram
    ETF ||--o{ ETF_PRICE_HISTORY : records
    ETF ||--o{ ETF_HOLDING : contains
    ETF ||--o{ ETF_HISTORICAL_HOLDING : archives
    ETF ||--o{ ETF_DIVIDEND : distributes
    ETF ||--o{ SENS_ANNOUNCEMENT : announces

    PROFILES ||--o{ USER_PORTFOLIOS : owns
    PROFILES ||--o{ USER_WATCHLISTS : maintains
    PROFILES ||--o{ USER_SAVED_ANALYSES : creates
    PROFILES ||--|| USER_PREFERENCES : configures

    USER_PORTFOLIOS ||--o{ PORTFOLIO_HOLDINGS : allocates
    USER_PORTFOLIOS ||--o{ USER_TRANSACTIONS : logs
    USER_PORTFOLIOS ||--o{ USER_CASH_LEDGER : balances

    USER_WATCHLISTS ||--o{ USER_WATCHLIST_ITEMS : tracks
```

---

### 2. Core Reference Entities

#### 2.1 `etfs` (Exchange-Traded Products Universe)
```sql
CREATE TABLE public.etfs (
    ticker VARCHAR(20) PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    issuer VARCHAR(100) NOT NULL,
    asset_class VARCHAR(50) NOT NULL,
    benchmark VARCHAR(255),
    inception_date DATE,
    ter NUMERIC(6, 4) NOT NULL,           -- e.g. 0.0010 for 0.10%
    aum NUMERIC(18, 2),                   -- Market capitalisation in ZAR
    nav NUMERIC(14, 4),                   -- Net Asset Value per share
    price NUMERIC(14, 4) NOT NULL,        -- Last closing price
    distribution_policy VARCHAR(50),      -- 'Distributing' or 'Accumulating'
    distribution_frequency VARCHAR(50),   -- 'Quarterly', 'Semi-Annual', 'Monthly'
    replication_method VARCHAR(50),       -- 'Physical Full', 'Physical Sampled', 'Synthetic'
    currency VARCHAR(10) DEFAULT 'ZAR',
    domicile VARCHAR(50) DEFAULT 'South Africa',
    exchange VARCHAR(20) DEFAULT 'JSE',
    factsheet_url TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

#### 2.2 `etf_price_history` (Daily Time Series)
```sql
CREATE TABLE public.etf_price_history (
    id BIGSERIAL PRIMARY KEY,
    ticker VARCHAR(20) NOT NULL REFERENCES public.etfs(ticker) ON DELETE CASCADE,
    price_date DATE NOT NULL,
    close_price NUMERIC(14, 4) NOT NULL,
    volume BIGINT,
    high_price NUMERIC(14, 4),
    low_price NUMERIC(14, 4),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT unique_etf_price_date UNIQUE (ticker, price_date)
);
```

#### 2.3 `etf_holdings` & `etf_historical_holdings` (Look-Through Exposure)
```sql
CREATE TABLE public.etf_holdings (
    id BIGSERIAL PRIMARY KEY,
    ticker VARCHAR(20) NOT NULL REFERENCES public.etfs(ticker) ON DELETE CASCADE,
    holding_name VARCHAR(255) NOT NULL,
    holding_ticker VARCHAR(20),
    weight_pct NUMERIC(8, 4) NOT NULL,     -- Percentage weight (e.g. 6.4500)
    sector VARCHAR(100),
    country VARCHAR(100),
    shares_held NUMERIC(18, 4),
    market_value NUMERIC(18, 2),
    effective_date DATE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT unique_holding UNIQUE (ticker, holding_name)
);
```

---

### 3. User Workspace Entities

#### 3.1 `user_portfolios` & `portfolio_holdings`
```sql
CREATE TABLE public.user_portfolios (
    portfolio_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    portfolio_name TEXT NOT NULL,
    description TEXT,
    strategy VARCHAR(50) DEFAULT 'custom',
    risk_profile VARCHAR(50) DEFAULT 'Balanced',
    benchmark VARCHAR(20) DEFAULT 'STX40',
    is_default BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE public.portfolio_holdings (
    holding_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    portfolio_id UUID NOT NULL REFERENCES public.user_portfolios(portfolio_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    ticker VARCHAR(20) NOT NULL REFERENCES public.etfs(ticker),
    allocation NUMERIC(6, 2) NOT NULL,     -- Current percentage weight (0-100)
    target_weight NUMERIC(6, 2) DEFAULT 0,  -- Target policy weight (0-100)
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT unique_portfolio_ticker UNIQUE (portfolio_id, ticker)
);
```

#### 3.2 `user_transactions` & `user_cash_ledger`
- **Transactions:** Ticker, trade date, type (`BUY`, `SELL`, `DRIP`), quantity, execution price, brokerage and statutory fees.
- **Cash Ledger:** Portfolio ID, entry date, type (`DEPOSIT`, `WITHDRAWAL`, `DIVIDEND_PAYOUT`, `INTEREST`, `FEE`), amount in ZAR.

---

### 4. Data Lineage & Freshness Attributes

Every dataset entity supports standard audit columns:
- `source`: Organization or filing source (e.g. `JSE Market Feed`, `Satrix MDD Q2 2026`).
- `source_type`: Category (e.g. `Regulated Exchange Feed`, `Audited MDD`).
- `effective_date`: As-of date of the underlying data points.
- `last_verified_at`: Timestamp when the platform automated ingestion pipeline or human auditor confirmed record integrity.
