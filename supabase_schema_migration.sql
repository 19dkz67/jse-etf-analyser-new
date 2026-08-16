-- =========================================================================
-- COMPLETE SUPABASE DATABASE MIGRATION & RLS FIX SCRIPT
-- Run this in your Supabase Dashboard -> SQL Editor (https://supabase.com/dashboard)
-- =========================================================================

-- 1. Add missing 'factsheet_url' column to 'etfs' table
ALTER TABLE IF EXISTS public.etfs ADD COLUMN IF NOT EXISTS factsheet_url TEXT;

-- 2. Create missing 'etf_historical_holdings' table
CREATE TABLE IF NOT EXISTS public.etf_historical_holdings (
    id BIGSERIAL PRIMARY KEY,
    etf_ticker VARCHAR(20) NOT NULL,
    quarter VARCHAR(10) NOT NULL, -- e.g., '2024-Q1'
    holding_name VARCHAR(255) NOT NULL,
    weight_pct NUMERIC(8, 4) NOT NULL,
    shares_held NUMERIC(18, 4),
    market_value NUMERIC(18, 2),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    CONSTRAINT unique_quarterly_holding UNIQUE (etf_ticker, quarter, holding_name)
);

-- 3. Create index for fast quarterly holding lookups
CREATE INDEX IF NOT EXISTS idx_etf_hist_holdings_lookup 
ON public.etf_historical_holdings (etf_ticker, quarter);

-- 4. Create missing 'sens_announcements' table if not exists
CREATE TABLE IF NOT EXISTS public.sens_announcements (
    id BIGSERIAL PRIMARY KEY,
    ticker VARCHAR(20) NOT NULL,
    title TEXT NOT NULL,
    published_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    url TEXT,
    summary TEXT,
    category VARCHAR(50),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Fix Row-Level Security (RLS) blocking background scripts and API writes:
-- Option A: Disable RLS on core analyzer tables
ALTER TABLE IF EXISTS public.etf_price_history DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etfs DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_holdings DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_historical_holdings DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_dividends DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.sens_announcements DISABLE ROW LEVEL SECURITY;

-- Option B: Alternatively, if RLS is kept enabled, create permissive ALL access policies
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'etf_price_history') THEN
        DROP POLICY IF EXISTS "Allow public access on etf_price_history" ON public.etf_price_history;
        CREATE POLICY "Allow public access on etf_price_history" ON public.etf_price_history FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'etfs') THEN
        DROP POLICY IF EXISTS "Allow public access on etfs" ON public.etfs;
        CREATE POLICY "Allow public access on etfs" ON public.etfs FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'etf_holdings') THEN
        DROP POLICY IF EXISTS "Allow public access on etf_holdings" ON public.etf_holdings;
        CREATE POLICY "Allow public access on etf_holdings" ON public.etf_holdings FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'etf_historical_holdings') THEN
        DROP POLICY IF EXISTS "Allow public access on etf_historical_holdings" ON public.etf_historical_holdings;
        CREATE POLICY "Allow public access on etf_historical_holdings" ON public.etf_historical_holdings FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'sens_announcements') THEN
        DROP POLICY IF EXISTS "Allow public access on sens_announcements" ON public.sens_announcements;
        CREATE POLICY "Allow public access on sens_announcements" ON public.sens_announcements FOR ALL TO public USING (true) WITH CHECK (true);
    END IF;
END $$;
