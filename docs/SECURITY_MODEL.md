# JSE ETF INVESTMENT INTELLIGENCE PLATFORM
## SECURITY & DATA PRIVACY ARCHITECTURE

**Document Version:** 1.0.0  
**Status:** Approved  
**Compliance Standard:** POPIA (Protection of Personal Information Act, South Africa), OWASP Top 10  

---

### 1. Threat Modeling & Core Security Tenets

1. **Zero Secret Leakage:** Service-role keys, database passwords, and private tokens must never be bundled into client-side JS or HTML files. Only the public Supabase Anon key is exposed to the browser.
2. **Strict User Isolation (Row-Level Security):** PostgreSQL Row-Level Security (RLS) policies enforce that a user can only read, write, update, or delete their own portfolios, watchlists, saved screens, notes, and transactions (`auth.uid() = user_id`).
3. **Guest Sandbox Isolation:** Guests use an in-memory or client-isolated `localStorage` sandbox. Guest data is never commingled with registered user accounts in the database.
4. **Input Sanitization & Path Traversal Prevention:** The Node.js static server inspects all incoming file requests using `path.resolve` to prevent directory traversal attacks (`../`). All database writes validate numerical bounds (weights between 0 and 100).
5. **Rate Limiting & Denial of Service Protection:** Server-side caching of external macro feeds (FRED) protects against third-party API throttling and upstream resource exhaustion.

---

### 2. Row-Level Security Policy Matrix

| Database Table | RLS Status | Permitted Operations | Access Policy Condition |
| :--- | :--- | :--- | :--- |
| `public.etfs` | Read-Only to Public | `SELECT` | Unrestricted (all guests & authenticated users) |
| `public.etf_price_history` | Read-Only to Public | `SELECT` | Unrestricted |
| `public.etf_holdings` | Read-Only to Public | `SELECT` | Unrestricted |
| `public.profiles` | RLS Enabled | `ALL` | `auth.uid() = id` |
| `public.user_portfolios` | RLS Enabled | `ALL` | `auth.uid() = user_id` |
| `public.portfolio_holdings` | RLS Enabled | `ALL` | `auth.uid() = user_id` |
| `public.user_transactions` | RLS Enabled | `ALL` | `auth.uid() = user_id` |
| `public.user_watchlists` | RLS Enabled | `ALL` | `auth.uid() = user_id` |
| `public.user_saved_analyses` | RLS Enabled | `ALL` | `auth.uid() = user_id` |

---

### 3. AES-256-GCM Application-Level Encryption & Notification Vault

1. **Portfolio & Holdings Vault (`server/lib/vaultCrypto.js`):** Sensitive user portfolios, holdings, transactions, and cash ledger rows use NIST SP 800-38D AES-256-GCM authenticated encryption with random 96-bit IVs, 128-bit auth tags, per-user/per-table Additional Authenticated Data (AAD), and key rotation (`PORTFOLIO_ENCRYPTION_KEY_PREV`).
2. **Notification Delivery Credential Vault (`server/routes/alerts.js`):** Telegram Bot tokens, SMTP passwords, and Webhook signing secrets are encrypted server-side using `vaultCrypto.js` with domain-scoped AAD (`jse-etf-alerts-notif-vault:v1:<key>`). Plaintext secrets are never persisted in browser `localStorage` and are never returned to the client — only masked hints (e.g., `123••••8901`) and source labels (`server_vault` / `server_env`) are exposed.
3. **Webhook Payload Integrity:** When a Webhook secret is configured, outbound HTTP POST alert deliveries include an HMAC-SHA256 `X-ETF-Alert-Signature` header for receiver verification.

---

### 4. Financial Advice & Regulatory Disclaimer Guardrails

In accordance with South African Financial Advisory and Intermediary Services (FAIS) regulations:
- The platform provides factual quantitative calculations, scenarios, and educational models only.
- Output text must never state "You should buy X" or "Sell Y immediately".
- Objective risk flags provide factual descriptions (e.g. "Portfolio has 42% exposure to Financials", "Combined FirstRand exposure across STX40 and STXFIN is 12.4%").
- Clear statutory disclaimers are anchored on reports and analytical modules.
