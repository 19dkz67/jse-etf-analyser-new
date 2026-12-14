# JSE ETF Analyzer — Enterprise Security Assessment & Remediation Report

**Assessment Date:** 14 December 2026  
**Scope:** Full-Stack Authentication, Role-Based Access Control, Multi-Factor Authentication, Session Lifecycle, API & Database Isolation, Credential Management, OWASP Hardening, POPIA Data Export/Erasure, and Backup & Disaster Recovery  
**Repository:** `jse-etf-analyzer-new` (`server.js`, `server/lib/*`, `server/routes/*`, `js/modules/*`, `landing.js`, `supabase_enterprise_security_migration.sql`)

---

## 1. Executive Summary

An end-to-end security review of the JSE ETF Analyzer identified **2 Critical**, **4 High**, and **3 Medium** security weaknesses in the legacy authentication and credential handling layers, including a hardcoded Supabase `service_role` secret in tracked source code, an unauthenticated URL-driven login backdoor with hardcoded fallback passwords, plaintext storage of AI provider API keys in browser `localStorage`, missing global rate limiting and OWASP HTTP response headers, and incomplete enterprise account controls (missing MFA, session revocation, 6-role RBAC, immutable audit trail, and DR procedures).

All identified weaknesses have been **remediated and verified** via an automated 13-test enterprise security suite (`tests/enterpriseSecurity.test.js`), 34 server route & auth tests (`tests/serverAuthAndRoutes.test.js`), and 58 POPIA/commercialisation tests (`tests/phase5Commercial.test.js`) — **105/105 security & route checks passing**.

---

## 2. Existing Weaknesses Identified & Remediated

| ID | Severity | Finding & Affected Files | Remediation Implemented | Status |
|---|---|---|---|---|
| **CRIT-01** | Critical | **Hardcoded Supabase `service_role` JWT in tracked source code** (`server/lib/vaultCrypto.js:52`) used as an AES-256-GCM fallback key material. | Removed hardcoded JWT completely. Enforced `PORTFOLIO_ENCRYPTION_KEY` from environment variables with fail-closed startup error in `NODE_ENV=production` and non-secret local-dev seed outside production. | **Remediated** |
| **CRIT-02** | Critical | **URL-driven auto-login backdoor (`?login=` / `?user=`) & hardcoded default passwords (`DefaultPassword123!`, `Investor2026!`)** plus plaintext password storage in `localStorage` (`js/modules/auth.js`, `landing.js`). | Removed URL auto-login entirely (strips query params cleanly). Removed all hardcoded fallback passwords, required explicit password entry on all login/signup forms, eliminated `auth_mock_registry` plaintext password writes, and routed credential verification to server-side scrypt + MFA (`/api/security/auth/login`). | **Remediated** |
| **HIGH-01** | High | **Plaintext AI Provider API Keys stored in browser `localStorage` and transmitted via `X-Gemini-Api-Key`** (`js/modules/sens.js`, `backtester.js`, `optimizer.js`, `registry.js`, `server/routes/researchDesk.js`, `server.js`). | Eliminated all client-side `localStorage` storage and `X-Gemini-Api-Key` header transit. Built a server-side **AES-256-GCM Encrypted AI Provider Key Vault** (`/api/security/ai-keys`) storing per-user keys with AAD binding and returning only masked metadata (`••••••••last4`). Added startup purge of any legacy `localStorage.getItem("gemini_api_key")`. | **Remediated** |
| **HIGH-02** | High | **Static demo/test institutional API keys active unconditionally** (`server/lib/auth.js:9-16`). | Gated dev/test keys strictly to `NODE_ENV !== 'production'` unless explicitly configured via `INSTITUTIONAL_API_KEYS`. Upgraded key comparison to constant-time `crypto.timingSafeEqual` and 192-bit entropy generation. | **Remediated** |
| **HIGH-03** | High | **Missing global API rate limiting, brute-force lockout, OWASP HTTP security headers & prototype pollution protection** (`server.js`, `server/lib/http.js`, `server/routes/static.js`). | Added tiered sliding-window rate limiter (`auth`, `sensitive`, `ai`, `api` policies returning `429` + `Retry-After`), 5-attempt exponential login lockout (`423 Locked`), universal OWASP headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`), and recursive `__proto__`/`constructor`/`prototype` stripping in `readJsonBody`. | **Remediated** |
| **HIGH-04** | High | **Missing 6-role RBAC, RFC 6238 TOTP MFA, session lifecycle control, and immutable audit logging**. | Built `server/lib/enterpriseSecurity.js` and `server/routes/security.js` delivering all 6 RBAC roles, TOTP MFA with 8 hashed single-use recovery codes, server-side session registry with idle/absolute timeouts and device revocation, and a SHA-256 hash-chained audit trail with automatic secret redaction. | **Remediated** |
| **MED-01** | Medium | **Public ETF reference tables had `DISABLE ROW LEVEL SECURITY`** (`supabase_user_workspace_schema.sql`), risking unauthorized anonymous mutations. | Created `supabase_enterprise_security_migration.sql` enabling **read-only RLS** on public reference tables (`FOR SELECT USING (true)`, writes restricted to `public.is_admin()`), plus strict owner-only RLS on `user_roles`, `user_mfa_factors`, `user_sessions`, `user_ai_provider_keys`, `user_saved_reports`, `security_audit_logs`, and `backup_snapshots`. | **Remediated** |
| **MED-02** | Medium | **Potential cross-user IDOR on commercial/POPIA endpoints when Bearer JWT user differed from query `user_id`** (`server/routes/workspace.js`). | Enforced `assertResourceOwnership` inside `resolveCommercialUser`, rejecting mismatched `user_id` requests with `403 Forbidden` and logging high-severity `cross_user_access_denied` audit events. | **Remediated** |
| **MED-03** | Medium | **No formal encrypted backup verification or disaster recovery workflow**. | Implemented Administrator-only encrypted snapshot creation (`AES-256-GCM`), SHA-256 checksum verification drill, and point-in-time restore endpoints (`/api/security/backup/*`) with documented RPO (15m) and RTO (30m) objectives. | **Remediated** |

---

## 3. Role-Based Access Control (RBAC) Matrix

| Role ID | Display Name | Scope & Capabilities |
|---|---|---|
| `guest` | **Guest** | Public ETF Explorer & local sandbox only; no cloud persistence, exports, or API access |
| `free_investor` | **Free Investor** | Verified account, personal cloud portfolios, transaction tracker, encrypted preferences, MFA, session control, own audit log, POPIA export/deletion |
| `pro_investor` | **Pro Investor** | Unlimited portfolios, 11-model Optimizer, full Backtester, PDF/Excel Investment Reports, Server-Side Encrypted AI Provider Key Vault |
| `premium_investor` | **Premium Investor** | Full Quant Lab, 20-Agent AI Research Committee, 10-regime stress testing, priority AI credit quotas |
| `institutional_user` | **Institutional User** | White-label reports, Team RBAC workspaces, Institutional API v1 key access |
| `administrator` | **Administrator** | Role assignment (`POST /api/security/roles/assign`), global audit log & hash-chain inspection, Backup & DR snapshot management |

Self-promotion is strictly blocked at both the API layer (`assignUserRole` enforces `actorRole === 'administrator'`) and PostgreSQL RLS layer (`"Only admins manage roles"`).

---

## 4. Backup & Disaster Recovery Runbook

- **Recovery Point Objective (RPO):** 15 minutes (Supabase Point-in-Time Recovery + scheduled encrypted vault snapshots)
- **Recovery Time Objective (RTO):** 30 minutes
- **Snapshot Encryption:** AES-256-GCM with per-snapshot AAD (`backup:<snapshotId>`) + SHA-256 integrity checksum
- **Verification Drill:** Administrators execute `POST /api/security/backup/verify` to non-destructively decrypt and validate checksum integrity before any DR event
- **Restore Workflow:** `POST /api/security/backup/restore` validates Administrator RBAC + SHA-256 integrity before restoring state and appends a high-severity `backup_snapshot_restored` audit entry

---

## 5. Verification & Test Results

| Test Suite | Tests Executed | Result |
|---|---|---|
| `tests/enterpriseSecurity.test.js` (Prompt 15) | 13 assertions covering password policy, email verification, password reset + session revocation, TOTP MFA + single-use backup codes, 6-role RBAC + privilege-escalation denial, cross-user 403 isolation, rate limiting + 423 account lockout, AES-256-GCM preferences & AI key vault, SHA-256 audit hash-chain integrity, OWASP headers + prototype pollution, personal export + deletion, Admin DR backup/verify/restore, and static secret hygiene | **13 / 13 PASS** |
| `tests/serverAuthAndRoutes.test.js` | 34 assertions covering JWT verification, IDOR prevention, static allowlist blocking `/.env` & `/.git/config`, API v1 key validation, and SPA routing | **34 / 34 PASS** |
| `tests/phase5Commercial.test.js` | 58 assertions covering ZAR subscriptions, AI credit metering, and POPIA Section 23/24 export & erasure | **58 / 58 PASS** |
| `tests/uxRedesign.test.js` | 13 assertions covering UX formatting, Beginner/Pro mode, portfolio context sync, and accessible charts | **13 / 13 PASS** |
