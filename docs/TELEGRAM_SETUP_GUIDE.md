# Telegram Alert Delivery — Complete Setup & Troubleshooting Guide

Receive instant JSE ETF alerts (price targets, RSI/MACD signals, 52-week breakouts, SENS announcements, USD/ZAR moves, dividend ex-dates, drawdown warnings, and 24-hour digests) directly on your phone or desktop via Telegram.

---

## 2-Minute Quick Start

1. **Create a bot:** Open Telegram, message **[@BotFather](https://t.me/BotFather)**, send `/newbot`, and copy the **Bot Token**.
2. **Start a chat with your bot:** Click the `t.me/<your_bot>` link BotFather gives you and tap **Start** (or send `Hi`).
3. **Connect in JSE ETF Analyzer:**
   - Go to **Alerts & Triggers → Telegram, Email & Push**.
   - **Step 1:** Paste your **Bot Token** into the Telegram card.
   - **Step 2:** Click **Auto-Find** to fill in your **Chat ID** automatically.
   - **Step 3:** Click **Save & Send Test**.
   - This automatically turns the Telegram switch **On**, encrypts your token in the server vault (AES-256-GCM), and sends a confirmation message to your Telegram app.

---

## Step 1: Create Your Telegram Bot with `@BotFather`

Telegram requires alerts to be sent through a personal Bot account (this is free and takes under 60 seconds).

1. Open **Telegram** on your phone, desktop, or [web.telegram.org](https://web.telegram.org/).
2. Search for **`@BotFather`** (look for the official blue verified checkmark) or open **[https://t.me/BotFather](https://t.me/BotFather)**.
3. Tap **Start**, then send the command:
   ```text
   /newbot
   ```
4. **Choose a display name** for your bot (for example: `My JSE ETF Alerts`).
5. **Choose a username** for your bot. It must be unique and end in `bot` (for example: `my_jse_etf_alerts_bot`).
6. BotFather will reply with your **HTTP API Token**, which looks like:
   ```text
   1234567890:AAH_xYzAbCdEfGhIjKlMnOpQrStUvWxYz12
   ```
7. Copy that entire token and paste it into **Step 1 — Bot Token** in the Telegram Bot Delivery card.
   - Use the **Show / Hide** button if you want to visually double-check there are no extra spaces.

> **Security Tip:** Treat your Bot Token like a password. JSE ETF Analyzer encrypts it on the server using **AES-256-GCM** and never stores it in browser `localStorage`.

---

## Step 2: Find Your Telegram Chat ID

Every personal chat, group, or channel on Telegram has a numeric **Chat ID**.

### Method A: 1-Click Auto-Find (Recommended — Easiest)
1. Click the `t.me/<your_bot_username>` link from BotFather to open a chat with your new bot.
2. Tap **Start** (or send any short message such as `Hi`).
   - *Why?* Telegram blocks bots from messaging a user first to prevent spam. Sending one message gives your bot permission to talk to you.
3. Return to **JSE ETF Analyzer → Alerts & Triggers → Telegram, Email & Push**.
4. Make sure your **Bot Token** is pasted in Step 1 (or already saved), then click **Auto-Find** next to the **Chat ID** box.
5. The app queries Telegram's `getUpdates` API on the server, locates your chat, and fills in your **Chat ID** automatically.
   - If your bot has messages from multiple chats (for example, your personal DM and a family/desk group), clickable pills appear below the field so you can pick the exact chat you want.

### Method B: Using `@userinfobot` (Manual Personal Chat ID)
1. In Telegram, search for **`@userinfobot`** and tap **Start**.
2. It replies immediately with your numeric `Id` (for example: `987654321`).
3. Paste that number into the **Chat ID** field.
4. Still make sure you opened your own bot and tapped **Start** at least once!

### Method C: Sending Alerts to a Telegram Group or Channel
- **Group Chat:**
  1. Create a Telegram group (or open an existing one) and add your bot as a member.
  2. Send a message inside the group (for example `/start` or `@your_bot_username hello`).
  3. Click **Auto-Find** in JSE ETF Analyzer and select your group from the list.
  4. Group IDs are negative numbers (for example `-1001234567890` for supergroups or `-412345678` for basic groups). Include the leading `-` sign.
- **Channel:**
  1. Add your bot as an **Administrator** of the channel with **Post Messages** permission.
  2. Post a test message in the channel, then click **Auto-Find** (or use the channel's `-100...` ID).

---

## Step 3: Turn Telegram On, Save & Test

You will see an **On / Off** toggle switch at the top-right of the Telegram card:

- **Off** — Telegram delivery is paused (your saved token and Chat ID remain safely stored in the vault).
- **On** (green) — Telegram delivery is active for matching alert rules and 24H digests.

Two buttons are located at the bottom of the Telegram card:
- **`Save & Send Test`** *(recommended)* — Automatically switches Telegram **On**, saves your encrypted Bot Token & Chat ID to the server vault, and sends a live test confirmation message right away.
- **`Save Telegram`** — Saves your Bot Token, Chat ID, and current **On / Off** switch state without sending a test message.

> **Important:** You do **not** need to click the separate "Save Encrypted Channel Settings" button on the third card just to save Telegram — the Telegram card saves independently.

---

## Step 4: Make Sure Your Alert Rules Route to Telegram

Once your test message arrives in Telegram, verify two quick settings so real alerts reach you:

1. **Per-Rule Channel Selection:**
   - Open **Alerts & Triggers → Alerts & 13 Triggers**.
   - Click **Edit** (pencil icon) on any rule — or create a new rule — and make sure the **Telegram** checkbox is ticked under **Delivery Channels**.
   - Several built-in Starter ETF Rules (RSI Oversold, 52-Week Breakout, USD/ZAR Watch, Concentration Guard, Drawdown Protection) already include Telegram by default.
2. **Routing & Severity Settings (3rd card — Webhook, Push & Routing):**
   - **Minimum Severity:** Only alerts at or above this level are forwarded externally (default: `Medium & Above`). Set to `Info & Above` if you also want informational alerts like RRG Rotation updates.
   - **Forward realtime triggered alerts:** Must be checked for instant alert messages.
   - **Allow 24H ETF Alert Digest dispatch:** Must be checked to receive the daily summary via **Send 24H Digest Now**.
   - **Automatic background rule sweeps:** Enable this if you want rules evaluated automatically every 5, 15, 30, or 60 minutes while the workstation is open.

---

## Security, Vault Storage & Rotating Your Token

- **AES-256-GCM Server Vault:** Bot tokens are encrypted on the server using authenticated encryption (`AES-256-GCM`) with domain-separated AAD before being written to `.alerts-notifications.json` (`chmod 600`).
- **Masked Display:** After saving, the raw token is cleared from the input box and only a masked hint (e.g. `123••••abcd`) is ever returned to the browser.
- **Clearing a Token:** Click **Clear** next to the `Saved (...)` hint to erase the stored token from the server vault.
- **Revoking a Compromised Token:** Message `@BotFather` with `/revoke`, select your bot to invalidate the old token immediately, generate a new one, and paste it into Step 1.
- **Server Environment Variables (Optional for Self-Hosting / Vercel):**
  You can also pre-configure Telegram via environment variables on the host:
  ```env
  TELEGRAM_BOT_TOKEN=1234567890:AAH_...
  TELEGRAM_CHAT_ID=987654321
  ```

---

## Troubleshooting Reference

| Error or Symptom | Cause | How to Fix |
|---|---|---|
| **`401 Unauthorized`** | Bot Token is wrong, incomplete, or was revoked in `@BotFather`. | Re-copy the full token from `@BotFather` (no leading/trailing spaces), paste into Step 1, and click **Save & Send Test**. |
| **`400 Bad Request: chat not found`** | Wrong Chat ID, OR you never started a conversation with your bot. | Open your bot in Telegram, tap **Start** (send `Hi`), then click **Auto-Find** in Step 2 and re-test. |
| **`403 Forbidden: bot was blocked by the user`** | You previously blocked or deleted/stopped the bot chat in Telegram. | Open the bot in Telegram, tap **Unblock / Restart**, and click **Save & Send Test**. |
| **`Auto-Find` says "No recent messages found"** | Telegram only returns recent updates sent to the bot. | Open the clickable `t.me/...` link shown in the yellow banner, send `Hi` (or `/start` in a group), wait 1 second, and click **Auto-Find** again. |
| **Group chat does not appear in `Auto-Find`** | Bot Privacy Mode hides regular messages in groups unless they mention the bot or start with `/`. | Send `/start@your_bot_username` inside the group (or temporarily disable Group Privacy via `@BotFather` → `/setprivacy` → `Disable`), then click **Auto-Find**. |
| **Test message works, but real alerts don't arrive** | Rule doesn't have `Telegram` enabled, severity is below **Minimum Severity**, or rule is still inside its **Cooldown** window. | Edit the rule and tick **Telegram**; check **Minimum Severity** on the 3rd card; click **Evaluate Active Rules Now** to run an immediate sweep. |
| **`Telegram API error: HTTP 429`** | Telegram rate limit exceeded (too many messages in a short burst). | Increase rule **Cooldown (Minutes)** or switch noisy rules to **Daily Digest** frequency. |

---

## Checking Delivery Receipts

Scroll down to the **Notification Delivery Audit Log** at the bottom of **Telegram, Email & Push** to inspect every `SENT` and `FAILED` delivery attempt, exact timestamps, recipients, and server-side error details.
