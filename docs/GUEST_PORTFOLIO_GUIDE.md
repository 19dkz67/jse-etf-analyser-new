# JSE ETF Analyzer: Guest & Conversion User Guide

## Part 1: How a Guest Uses the App & Builds a Portfolio

Unregistered visitors operate in the **Local Sandbox**, where all analysis, watchlists, and portfolio models run directly in browser storage (`localStorage`) without requiring an account.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                             GUEST SANDBOX FLOW                              │
│                                                                             │
│   Landing Page       ETF Registry / Screener        Custom Portfolio Builder│
│   (index.html)     ──▶ (Research 143+ Funds)   ──▶  (Set Weights & Sliders) │
│        │                        │                               │           │
│   "Launch Dash"           Star to Watchlist              Backtest & Sharpe  │
│                           (Saved in Browser)             (Stored in Browser)│
└─────────────────────────────────────────────────────────────────────────────┘
```

### Step-by-Step Instructions for Guests:

1. **Launch the Application**:
   * Navigate to the home page ([index.html](file:///c:/Users/DKZ/OneDrive/Documents/antigravity/jse-etf-analyzer-new/index.html)) and click **"Launch Dashboard"** or **"Open Dashboard as Guest"**.
   * No credentials, credit cards, or email addresses are requested. The app boots immediately into the guest sandbox.

2. **Research & Select Funds**:
   * Browse all 143+ JSE ETFs in the **ETF Registry** or **ETF Screener**.
   * Star funds (e.g. `STX40`, `SYG500`, `GLD`) to add them to your local browser watchlist (highlighted with the amber indicator bar and `★ Saved` badge).

3. **Build a Custom Portfolio ([portfolios.html](file:///c:/Users/DKZ/OneDrive/Documents/antigravity/jse-etf-analyzer-new/portfolios.html))**:
   * Navigate to **BUILD → Portfolio Builder** from the left sidebar.
   * Click the **"Custom Builder"** tab.
   * Select funds using the dropdown (e.g., `STX40` and `SYG500`) and click **"+ Add ETF"**.
   * Adjust the allocation weight sliders (e.g., 50% STX40, 50% SYG500) or click **"Equal Weight"** to sum to 100%.
   * Real-time metrics compute automatically:
     * **Weighted TER (Total Expense Ratio)**: *e.g., 0.15%*
     * **Historical Dividend Yield**: *e.g., 2.25%*
     * **Asset Allocation breakdown** (Equity vs Fixed Income vs Commodities).

4. **Run Risk & Performance Backtests**:
   * Click **"Run Full Backtest"** to generate historical equity curves, compound annual growth rate (CAGR), Sharpe ratios, and max drawdowns.
   * *Where is this stored?* Stored securely in your browser's local memory (`state.customAllocations` and `localStorage`).

![Guest Portfolio Builder](C:/Users/DKZ/.gemini/antigravity-ide/brain/a929989c-501e-416b-8040-df9015f25117/guest_portfolio_builder_1788624543408.png)
*Guest Portfolio Builder: 50% STX40 / 50% SYG500 custom model running in the Local Sandbox.*

---

## Part 2: Converting from Guest to a Signed-in User (Zero Data Loss)

When a guest wants to access multi-device sync, save multiple portfolios, or track real transactions, they convert to an authenticated user.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           GUEST CONVERSION FLOW                             │
│                                                                             │
│   Guest Clicks "Sign In"        "Save Your Work" Prompt     Cloud Vault     │
│   or "Save to Cloud"       ──▶  (Detects Sandbox Data)  ──▶ Created         │
│                                           │                 (Supabase Sync) │
│                                   Click "Create Account                     │
│                                   & Save My Work"                           │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Step-by-Step Conversion Instructions:

1. **Trigger Authentication**:
   * Click **"Sign In / Create Account"** in the top-right header capsule (`#btn-auth-action`) or click **"Save to Cloud"** inside the Portfolio Builder.

2. **Account Creation or Login**:
   * The **Cloud Workspace Modal** opens.
   * Enter your email and password on the **"Create Account"** or **"Sign In"** tab.

3. **Automated Data Migration ("Save Your Work")**:
   * If you built custom allocations or watchlists in guest mode, the system automatically intercepts the sign-up with the **Save Your Work Migration Modal**:
     * Shows: *"Custom Allocations: 2 ETFs configured"*
     * Shows: *"Recorded Trades: X transactions"*
   * Click **"Create Account & Save My Work →"**.
   * The engine packages your guest sandbox portfolio and migrates it directly into your new Supabase cloud account as your **Default Portfolio Vault**.

![Auth Modal](C:/Users/DKZ/.gemini/antigravity-ide/brain/a929989c-501e-416b-8040-df9015f25117/auth_modal_guest_1788624580149.png)
*Cloud Workspace Authentication Modal: Connect your email to make guest sandbox data permanent.*
