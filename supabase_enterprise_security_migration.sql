-- =============================================================================
-- JSE ETF ANALYZER — ENTERPRISE SECURITY, RBAC, MFA, SESSIONS, AUDIT LOGS,
-- ENCRYPTED AI KEY VAULT & STRICT DATABASE-LEVEL RLS POLICIES (PROMPT 15)
-- Idempotent PostgreSQL / Supabase Migration
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── 1. ROLE-BASED ACCESS CONTROL (6 REQUIRED ROLES) ──────────────────────────

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'app_user_role') THEN
        CREATE TYPE public.app_user_role AS ENUM (
            'guest',
            'free_investor',
            'pro_investor',
            'premium_investor',
            'institutional_user',
            'administrator'
        );
    END IF;
END$$;

CREATE TABLE IF NOT EXISTS public.user_roles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role public.app_user_role NOT NULL DEFAULT 'free_investor',
    assigned_by UUID REFERENCES auth.users(id),
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS public.app_user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT COALESCE(
        (SELECT role FROM public.user_roles WHERE user_id = auth.uid()),
        'free_investor'::public.app_user_role
    );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
    SELECT public.get_my_role() = 'administrator'::public.app_user_role;
$$;

-- ── 2. MULTI-FACTOR AUTHENTICATION (TOTP + HASHED BACKUP CODES) ──────────────

CREATE TABLE IF NOT EXISTS public.user_mfa_factors (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    enabled BOOLEAN NOT NULL DEFAULT false,
    totp_secret_enc TEXT NOT NULL,           -- AES-256-GCM server-side ciphertext
    backup_code_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
    enrolled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── 3. SECURE SESSION REGISTRY ───────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.user_sessions (
    session_id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role public.app_user_role NOT NULL DEFAULT 'free_investor',
    mfa_verified BOOLEAN NOT NULL DEFAULT false,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT false,
    revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_uid ON public.user_sessions(user_id);

-- ── 4. SERVER-SIDE ENCRYPTED AI PROVIDER KEY VAULT ───────────────────────────

CREATE TABLE IF NOT EXISTS public.user_ai_provider_keys (
    key_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    provider VARCHAR(32) NOT NULL CHECK (provider IN ('gemini', 'openai', 'anthropic')),
    encrypted_key TEXT NOT NULL,             -- AES-256-GCM envelope with user AAD
    key_last4 VARCHAR(8) NOT NULL,
    label TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_user_ai_provider UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_user_ai_keys_uid ON public.user_ai_provider_keys(user_id);

-- ── 5. USER SAVED INVESTMENT REPORTS (STRICT ISOLATION) ──────────────────────

CREATE TABLE IF NOT EXISTS public.user_saved_reports (
    report_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    report_type VARCHAR(64) NOT NULL,
    title TEXT NOT NULL,
    payload_enc TEXT NOT NULL,               -- AES-256-GCM encrypted report payload
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_saved_reports_uid ON public.user_saved_reports(user_id);

-- ── 6. IMMUTABLE HASH-CHAINED SECURITY AUDIT LOGS ────────────────────────────

CREATE TABLE IF NOT EXISTS public.security_audit_logs (
    event_id TEXT PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_user_id UUID,
    actor_role public.app_user_role NOT NULL DEFAULT 'guest',
    action VARCHAR(80) NOT NULL,
    resource VARCHAR(80) NOT NULL,
    outcome VARCHAR(32) NOT NULL,
    severity VARCHAR(20) NOT NULL DEFAULT 'info',
    ip_address TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    prev_hash VARCHAR(64) NOT NULL,
    entry_hash VARCHAR(64) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.security_audit_logs(actor_user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.security_audit_logs(action, occurred_at DESC);

-- ── 7. ENCRYPTED BACKUP & DR SNAPSHOT REGISTRY ───────────────────────────────

CREATE TABLE IF NOT EXISTS public.backup_snapshots (
    snapshot_id TEXT PRIMARY KEY,
    label TEXT,
    checksum_sha256 VARCHAR(64) NOT NULL,
    encryption_alg VARCHAR(32) NOT NULL DEFAULT 'AES-256-GCM',
    size_bytes BIGINT NOT NULL DEFAULT 0,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_verified_at TIMESTAMPTZ
);

-- ── 8. ENABLE STRICT ROW LEVEL SECURITY (RLS) ON ALL TABLES ──────────────────

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_mfa_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_ai_provider_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_saved_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.backup_snapshots ENABLE ROW LEVEL SECURITY;

-- 8.1 User Roles: Users can read their own role; ONLY Administrators can assign/modify roles (prevents self-promotion)
DROP POLICY IF EXISTS "Users read own role" ON public.user_roles;
CREATE POLICY "Users read own role" ON public.user_roles
    FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Only admins manage roles" ON public.user_roles;
CREATE POLICY "Only admins manage roles" ON public.user_roles
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 8.2 MFA Factors: Owner-only read/manage (never accessible to other users)
DROP POLICY IF EXISTS "Owner manages own MFA" ON public.user_mfa_factors;
CREATE POLICY "Owner manages own MFA" ON public.user_mfa_factors
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 8.3 Sessions: Owner sees & revokes own sessions; Admins can audit/revoke
DROP POLICY IF EXISTS "Owner manages own sessions" ON public.user_sessions;
CREATE POLICY "Owner manages own sessions" ON public.user_sessions
    FOR ALL USING (auth.uid() = user_id OR public.is_admin())
    WITH CHECK (auth.uid() = user_id OR public.is_admin());

-- 8.4 AI Provider Keys: Strictly owner-only (even admins cannot view plaintext/ciphertext via client role)
DROP POLICY IF EXISTS "Owner manages own AI provider keys" ON public.user_ai_provider_keys;
CREATE POLICY "Owner manages own AI provider keys" ON public.user_ai_provider_keys
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 8.5 Saved Reports: Strictly owner-only isolation
DROP POLICY IF EXISTS "Owner manages own saved reports" ON public.user_saved_reports;
CREATE POLICY "Owner manages own saved reports" ON public.user_saved_reports
    FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 8.6 Security Audit Logs: Append-only; users can SELECT own logs, admins can SELECT all; NO UPDATE or DELETE allowed
DROP POLICY IF EXISTS "Read own or admin audit logs" ON public.security_audit_logs;
CREATE POLICY "Read own or admin audit logs" ON public.security_audit_logs
    FOR SELECT USING (auth.uid() = actor_user_id OR public.is_admin());

DROP POLICY IF EXISTS "Service role inserts audit logs" ON public.security_audit_logs;
CREATE POLICY "Service role inserts audit logs" ON public.security_audit_logs
    FOR INSERT WITH CHECK (auth.uid() = actor_user_id OR public.is_admin());

-- 8.7 Backup Snapshots: Administrator only
DROP POLICY IF EXISTS "Admin only backup snapshots" ON public.backup_snapshots;
CREATE POLICY "Admin only backup snapshots" ON public.backup_snapshots
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ── 9. HARDEN PUBLIC REFERENCE TABLES (READ-ONLY RLS INSTEAD OF DISABLED RLS) ─
-- Fixes weakness where DISABLE ROW LEVEL SECURITY permitted unauthorized anon writes.

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['etfs', 'etf_price_history', 'etf_holdings', 'etf_historical_holdings', 'etf_dividends', 'sens_announcements']
    LOOP
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = tbl) THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
            EXECUTE format('DROP POLICY IF EXISTS "Public read-only catalog access" ON public.%I', tbl);
            EXECUTE format('CREATE POLICY "Public read-only catalog access" ON public.%I FOR SELECT USING (true)', tbl);
            EXECUTE format('DROP POLICY IF EXISTS "Admin only catalog writes" ON public.%I', tbl);
            EXECUTE format('CREATE POLICY "Admin only catalog writes" ON public.%I FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin())', tbl);
        END IF;
    END LOOP;
END$$;
