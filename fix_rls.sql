-- SQL Script to resolve Supabase Row-Level Security (RLS) write errors
-- Run this in your Supabase Dashboard -> SQL Editor

-- 1. Disable RLS on core tables so background updater and seeding scripts can write data:
ALTER TABLE IF EXISTS public.etf_price_history DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etfs DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_holdings DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_historical_holdings DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.etf_dividends DISABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.sens_announcements DISABLE ROW LEVEL SECURITY;

-- 2. Alternatively, if you prefer keeping RLS enabled, run these permissive policies:
/*
CREATE POLICY "Allow public write on etf_price_history" ON public.etf_price_history FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Allow public write on etfs" ON public.etfs FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Allow public write on etf_holdings" ON public.etf_holdings FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Allow public write on etf_historical_holdings" ON public.etf_historical_holdings FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Allow public write on etf_dividends" ON public.etf_dividends FOR ALL TO public USING (true) WITH CHECK (true);
CREATE POLICY "Allow public write on sens_announcements" ON public.sens_announcements FOR ALL TO public USING (true) WITH CHECK (true);
*/
