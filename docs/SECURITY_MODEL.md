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

### 3. Financial Advice & Regulatory Disclaimer Guardrails

In accordance with South African Financial Advisory and Intermediary Services (FAIS) regulations:
- The platform provides factual quantitative calculations, scenarios, and educational models only.
- Output text must never state "You should buy X" or "Sell Y immediately".
- Objective risk flags provide factual descriptions (e.g. "Portfolio has 42% exposure to Financials", "Combined FirstRand exposure across STX40 and STXFIN is 12.4%").
- Clear statutory disclaimers are anchored on reports and analytical modules.
