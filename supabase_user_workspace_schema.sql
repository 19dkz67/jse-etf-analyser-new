-- =========================================================================
-- JSE ETF ANALYZER - PERSONAL INVESTMENT WORKSPACE & USER AUTH SCHEMA
-- Run this script in your Supabase Dashboard -> SQL Editor (https://supabase.com/dashboard)
-- =========================================================================

-- Enable UUID Extension if not already available
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── 1. USER PROFILES TABLE ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    first_name TEXT,
    last_name TEXT,
    email TEXT NOT NULL,
    country TEXT DEFAULT 'South Africa',
    currency TEXT DEFAULT 'ZAR',
    investment_experience TEXT DEFAULT 'Balanced', -- 'Conservative', 'Moderate', 'Balanced', 'Growth', 'Aggressive'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ── 2. USER PORTFOLIOS TABLE ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_portfolios (
    portfolio_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    portfolio_name TEXT NOT NULL,
    description TEXT,
    strategy TEXT DEFAULT 'custom', -- 'core_growth', 'income', 'retirement', 'aggressive', 'custom'
    risk_profile TEXT DEFAULT 'Balanced',
    is_default BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_portfolios_user_id ON public.user_portfolios(user_id);

-- ── 3. PORTFOLIO HOLDINGS TABLE ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.portfolio_holdings (
    holding_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    portfolio_id UUID NOT NULL REFERENCES public.user_portfolios(portfolio_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    ticker VARCHAR(20) NOT NULL,
    allocation NUMERIC(6, 2) NOT NULL DEFAULT 0, -- Weight percentage, e.g., 25.00
    target_weight NUMERIC(6, 2) DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT unique_portfolio_ticker UNIQUE (portfolio_id, ticker)
);

CREATE INDEX IF NOT EXISTS idx_portfolio_holdings_pid ON public.portfolio_holdings(portfolio_id);
CREATE INDEX IF NOT EXISTS idx_portfolio_holdings_uid ON public.portfolio_holdings(user_id);

-- ── 4. USER TRANSACTIONS TABLE ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_transactions (
    transaction_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    portfolio_id UUID REFERENCES public.user_portfolios(portfolio_id) ON DELETE CASCADE,
    ticker VARCHAR(20) NOT NULL,
    trade_date DATE NOT NULL,
    transaction_type VARCHAR(20) NOT NULL, -- 'BUY', 'SELL', 'DRIP'
    quantity NUMERIC(14, 4) NOT NULL,
    price NUMERIC(14, 4) NOT NULL,
    brokerage_fees NUMERIC(10, 2) DEFAULT 0,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_transactions_user_id ON public.user_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_transactions_portfolio_id ON public.user_transactions(portfolio_id);

-- ── 5. USER CASH LEDGER TABLE ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_cash_ledger (
    ledger_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    portfolio_id UUID REFERENCES public.user_portfolios(portfolio_id) ON DELETE CASCADE,
    entry_date DATE NOT NULL,
    entry_type VARCHAR(30) NOT NULL, -- 'DEPOSIT', 'WITHDRAWAL', 'DIVIDEND_PAYOUT', 'INTEREST', 'FEE'
    amount NUMERIC(14, 2) NOT NULL,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_cash_ledger_user_id ON public.user_cash_ledger(user_id);
CREATE INDEX IF NOT EXISTS idx_user_cash_ledger_portfolio_id ON public.user_cash_ledger(portfolio_id);

-- ── 6. WATCHLISTS & WATCHLIST ITEMS TABLE ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_watchlists (
    watchlist_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL DEFAULT 'My Watchlist',
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_watchlist_items (
    item_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    watchlist_id UUID NOT NULL REFERENCES public.user_watchlists(watchlist_id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    ticker VARCHAR(20) NOT NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT unique_watchlist_item UNIQUE (watchlist_id, ticker)
);

CREATE INDEX IF NOT EXISTS idx_watchlist_items_wid ON public.user_watchlist_items(watchlist_id);

-- ── 7. SAVED ANALYSES & STRATEGIES TABLE ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_saved_analyses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    analysis_type VARCHAR(50) NOT NULL, -- 'backtest', 'frontier', 'comparison', 'ai_report'
    name TEXT NOT NULL,
    description TEXT,
    config JSONB NOT NULL,
    results JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_analyses_user_id ON public.user_saved_analyses(user_id);

-- ── 8. USER PREFERENCES TABLE ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.user_preferences (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    currency TEXT DEFAULT 'ZAR',
    default_portfolio_id UUID,
    default_chart_period TEXT DEFAULT '1Y',
    default_benchmark TEXT DEFAULT 'STX40',
    risk_profile TEXT DEFAULT 'Balanced',
    drip_enabled BOOLEAN DEFAULT true,
    theme TEXT DEFAULT 'dark',
    email_notifications BOOLEAN DEFAULT false,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ── 9. ROW LEVEL SECURITY (RLS) POLICIES ──────────────────────────────────
-- Enable RLS on all user-owned tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_portfolios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.portfolio_holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_cash_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_watchlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_watchlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

-- 9.1 Profiles Policies
DROP POLICY IF EXISTS "Users can view own profile" ON public.profiles;
CREATE POLICY "Users can view own profile" ON public.profiles FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = id);

DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles;
CREATE POLICY "Users can delete own profile" ON public.profiles FOR DELETE USING (auth.uid() = id);

-- 9.2 User Portfolios Policies
DROP POLICY IF EXISTS "Users can manage own portfolios" ON public.user_portfolios;
CREATE POLICY "Users can manage own portfolios" ON public.user_portfolios FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9.3 Portfolio Holdings Policies
DROP POLICY IF EXISTS "Users can manage own portfolio holdings" ON public.portfolio_holdings;
CREATE POLICY "Users can manage own portfolio holdings" ON public.portfolio_holdings FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9.4 User Transactions Policies
DROP POLICY IF EXISTS "Users can manage own transactions" ON public.user_transactions;
CREATE POLICY "Users can manage own transactions" ON public.user_transactions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9.5 User Cash Ledger Policies
DROP POLICY IF EXISTS "Users can manage own cash ledger" ON public.user_cash_ledger;
CREATE POLICY "Users can manage own cash ledger" ON public.user_cash_ledger FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9.6 User Watchlists Policies
DROP POLICY IF EXISTS "Users can manage own watchlists" ON public.user_watchlists;
CREATE POLICY "Users can manage own watchlists" ON public.user_watchlists FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can manage own watchlist items" ON public.user_watchlist_items;
CREATE POLICY "Users can manage own watchlist items" ON public.user_watchlist_items FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9.7 Saved Analyses Policies
DROP POLICY IF EXISTS "Users can manage own saved analyses" ON public.user_saved_analyses;
CREATE POLICY "Users can manage own saved analyses" ON public.user_saved_analyses FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 9.8 User Preferences Policies
DROP POLICY IF EXISTS "Users can manage own preferences" ON public.user_preferences;
CREATE POLICY "Users can manage own preferences" ON public.user_preferences FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ── 10. AUTOMATIC PROFILE AND DEFAULT PORTFOLIO CREATION TRIGGER ──────────
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
DECLARE
    new_pid UUID;
BEGIN
    -- Create default profile
    INSERT INTO public.profiles (id, email, first_name, last_name, country, currency, investment_experience)
    VALUES (
        NEW.id,
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'first_name', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
        COALESCE(NEW.raw_user_meta_data->>'country', 'South Africa'),
        COALESCE(NEW.raw_user_meta_data->>'currency', 'ZAR'),
        COALESCE(NEW.raw_user_meta_data->>'investment_experience', 'Balanced')
    ) ON CONFLICT (id) DO NOTHING;

    -- Create default user preferences
    INSERT INTO public.user_preferences (user_id, currency, risk_profile, theme)
    VALUES (NEW.id, 'ZAR', 'Balanced', 'dark')
    ON CONFLICT (user_id) DO NOTHING;

    -- Create initial default "Core Portfolio"
    INSERT INTO public.user_portfolios (user_id, portfolio_name, description, strategy, is_default)
    VALUES (
        NEW.id,
        'Core Growth Portfolio',
        'Primary long-term South African ETF wealth compounding strategy',
        'core_growth',
        true
    ) RETURNING portfolio_id INTO new_pid;

    -- Create initial default watchlist
    INSERT INTO public.user_watchlists (user_id, name, description)
    VALUES (NEW.id, 'My Watchlist', 'Primary ETF watchlist')
    ON CONFLICT DO NOTHING;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to execute on signup
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Ensure public ETF reference tables remain globally readable for all guests and users
ALTER TABLE IF EXISTS public.etf_price_history DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etfs DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_holdings DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_historical_holdings DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_dividends DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.sens_announcements DISABLE ROW LEVEL SECURITY;
