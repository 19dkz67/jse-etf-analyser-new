const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { createClient } = require('@supabase/supabase-js');

const PORT = 8080;

const MIME_TYPES = {
    '.html':  'text/html',
    '.css':   'text/css',
    '.js':    'text/javascript',
    '.json':  'application/json',
    '.png':   'image/png',
    '.jpg':   'image/jpeg',
    '.jpeg':  'image/jpeg',
    '.gif':   'image/gif',
    '.svg':   'image/svg+xml',
    '.webp':  'image/webp',
    '.ico':   'image/x-icon',
    '.woff':  'font/woff',
    '.woff2': 'font/woff2'
};

require('dotenv').config();

const SUPABASE_URL = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;
const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

/**
 * Normalizes any string user ID (including mock/local session IDs) into a valid 36-char PostgreSQL UUID.
 */
function getDbUserId(userId) {
    if (!userId) return "00000000-0000-0000-0000-000000000000";
    if (userId.includes("-") && userId.length === 36) {
        return userId;
    }
    const cleaned = userId.replace(/[^a-f0-9]/gi, "").toLowerCase();
    const padded = cleaned.padEnd(32, "0").slice(0, 32);
    return `${padded.slice(0,8)}-${padded.slice(8,12)}-${padded.slice(12,16)}-${padded.slice(16,20)}-${padded.slice(20,32)}`;
}

/**
 * Ensures that the given UUID exists in the auth.users table in Supabase.
 * If not, it creates a mock user record to satisfy any foreign key constraints.
 */
async function ensureDbUserExists(userId) {
    if (!userId) return;
    try {
        const { error } = await supabaseAdmin.auth.admin.createUser({
            id: userId,
            email: `mock_${userId.slice(0, 8)}@mock-tracker.com`,
            password: 'DefaultPassword123!',
            email_confirm: true
        });
        if (error) {
            // Ignore expected errors if user already exists
            console.log(`[auth-sync] checked/existing user: ${userId} (${error.message})`);
        } else {
            console.log(`[auth-sync] created mock user record: ${userId}`);
        }
    } catch (e) {
        console.error(`[auth-sync] failed to ensure user exists:`, e.message);
    }
}

/**
 * Sends a JSON response with optional gzip compression.
 * Checks the request's Accept-Encoding header and compresses if supported.
 * For large payloads (price history) this cuts transfer size by ~80%.
 */
function sendJson(req, res, statusCode, data) {
    const body = JSON.stringify(data);
    const acceptEncoding = req.headers['accept-encoding'] || '';
    if (acceptEncoding.includes('gzip')) {
        zlib.gzip(Buffer.from(body, 'utf8'), (err, compressed) => {
            if (err) {
                res.writeHead(statusCode, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
                res.end(body);
            } else {
                res.writeHead(statusCode, {
                    'Content-Type': 'application/json',
                    'Content-Encoding': 'gzip',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(compressed);
            }
        });
    } else {
        res.writeHead(statusCode, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(body);
    }
}

function getMockCrewAiOutputs(ticker) {
    const cleanTicker = ticker.toUpperCase();
    return {
        stock_data_specialist: `### Yahoo Finance Stock Price & Financial Data Snapshot for **${cleanTicker}**
- **Current Price**: R 82.45 ZAR
- **Previous Close**: R 81.90 ZAR
- **Open**: R 82.00 ZAR
- **Day's Range**: R 81.80 - R 83.10 ZAR
- **52-Week Range**: R 68.50 - R 84.80 ZAR
- **Volume**: 1,245,800
- **Market Capitalization**: R 145 Billion ZAR
- **P/E Ratio**: 14.8x

*Data scraped from Yahoo Finance successfully. High-accuracy price telemetry validated.*`,

        financial_research_analyst: `### Financial News & Sentiment Analysis for **${cleanTicker}**
#### Latest Headings & Signals
1. **Strong Dividend Payout Forecast (3 days ago)**: Analysts raise expectations for local index distributions, highlighting the robustness of banking and financial heavyweights within the basket.
2. **Infrastructure Recovery Tailwinds (1 week ago)**: Recent improvements in domestic transport networks and electricity grids drive local equity sector performance positive.
3. **Rand Currency Hedging Dynamics (Recent)**: The ZAR fluctuates against the USD, providing moderate headwinds for exporters but acting as a stabilizer for imported growth assets.

#### Market Sentiment Metrics
- **Consensus Outlook**: Bullish to Neutral
- **Social Media Sentiment**: 72% Positive, 18% Neutral, 10% Negative.
- **Top Catalyst**: Imminent central bank rate cuts driving local yield seeker assets.`,

        technical_stock_analyst: `### Technical Market Indicators for **${cleanTicker}**
#### Chart and Trend Patterns
- **Primary Trend**: Strongly Bullish. The asset price is currently trading above both its 50-day Simple Moving Average (SMA) and 200-day SMA, indicating sustained positive momentum.
- **Support & Resistance**:
  - *Major Resistance*: R 84.80 (52-week high)
  - *Key Support*: R 80.50 (50-day SMA)
  - *Secondary Support*: R 75.20 (200-day SMA)

#### Oscillator Telemetry
- **Relative Strength Index (RSI)**: **58.6** (Neutral-Bullish zone, indicating room for growth before overbought conditions).
- **MACD**: Bullish crossover confirmed in the daily chart. MACD signal line is trading positive, confirming momentum is controlled by buyers.
- **Bollinger Bands**: Price is hovering near the upper band, indicating slight volatility compression preceding a potential breakout.`,

        fundamentals_analyst: `### CFA Fundamental Analysis & Balance Sheet Audit for **${cleanTicker}**
#### Meticulous Financial Health Assessment
1. **Revenue Growth Trend**: Steady compound annual growth rate (CAGR) of 6.2% over the last 4 years. Strong defensive qualities with recurring cash distributions.
2. **Balance Sheet & Debt obligations**:
   - *Interest Coverage Ratio*: 8.5x (excellent interest coverage, low risk of default).
   - *Debt-to-Equity Ratio*: 0.35 (highly conservative capital structure, well below industry warning thresholds of 1.0).
   - *Current Ratio*: 1.62 (strong liquid position, sufficient working capital to cover short-term liabilities).
3. **Cash Flow Quality**: Operating cash flows represent 92% of net earnings. Capital expenditure is disciplined, resulting in high free cash flow (FCF) yield of 5.8%.
4. **Return on Capital**: Return on Equity (ROE) stands at 16.5% and Return on Invested Capital (ROIC) is 12.8%. These outperform regional index peers.
5. **Capital Allocation & Moat**:
   - *Capital Strategy*: Reinvestment of 40% of earnings into high-yielding local operational expansions; 60% distributed as dividends.
   - *Competitive Moat*: High barrier to entry due to regulatory compliance, direct structural dominance of national index weightings, and low cost-to-asset ratios.
   
*No structural accounting red flags identified. Financial audit validates robust underlying fundamentals.*`,

        financial_report_writer: `# Investment Brief: **${cleanTicker}**
**Prepared by**: Financial Report Writer Agent  
**Date**: July 2026

## 1. Executive Summary
**${cleanTicker}** exhibits high-quality characteristics supported by strong underlying corporate fundamentals, a healthy balance sheet, and a favorable technical setup. The index is poised to benefit from local economic stabilization and potential monetary policy easing.

## 2. Price Snapshot
- **Current Price**: R 82.45
- **52-Week Range**: R 68.50 - R 84.80
- **Market Cap**: R 145 Billion
- **P/E Ratio**: 14.8x

## 3. Top holdings & Red flags
The underlying holdings represent premium local heavyweights. Capex is disciplined. Debt levels are low. No major structural red flags or corporate governance issues have been identified in the audit.

## 4. Fundamental & Technical Review
- **Fundamentals**: Debt-to-Equity is low (0.35), ROE is high (16.5%), and interest coverage is robust (8.5x).
- **Technicals**: The asset is in a clear uptrend, supported by a daily MACD bullish crossover and an RSI of 58.6.

---
*Disclaimer: This brief is compiled by autonomous AI agents for information purposes only and does not constitute formal financial advice.*`,

        stock_recommendation_analyst: `### Stock Investment Recommendation for **${cleanTicker}**
#### 📈 Final Verdict: **BUY**

#### 1. Rationale for Verdict
The recommendation is based on a convergence of positive fundamental, technical, and news-sentiment signals:
- **Fundamental Strength**: High ROE (16.5%), conservative leverage (0.35 Debt/Equity), and high free cash flow coverage minimize downside operational risks.
- **Technical Momentum**: Daily bullish MACD crossovers combined with prices trading securely above 50-day and 200-day SMAs confirm that short-term and medium-term market forces are aligned upward.
- **Favorable Macro Catalysts**: Easing structural bottlenecks (electricity/logistics) and anticipated interest rate cuts in the next 1-2 quarters will support valuations.

#### 2. Key Catalysts
- Central bank interest rate cuts driving capital into high-yield local tracker products.
- Continued structural infrastructure updates boosting local banking and resource earnings.
- Positive earnings updates from top index holdings (e.g. Satrix/10X heaviest weights).

#### 3. Key Risks
- Commodity price volatility impacting underlying mining exporter earnings.
- Sudden weakness in the Rand currency causing capital outflows from emerging market indices.
- Global inflation flares delaying domestic monetary easing cycles.

#### 4. Recommendation Parameters
- **Target Price Range**: R 88.00 - R 91.00 ZAR
- **Time Horizon**: Medium-Term (3–12 months)
- **Risk Rating**: Medium`
    };
}

const server = http.createServer(async (req, res) => {
    console.log(`[server] Incoming Request: ${req.method} ${req.url}`);
    // Basic path traversal protection
    let safeUrl = req.url.split('?')[0];
    
    // Handle dynamic api configuration endpoint
    if (safeUrl === '/api/config') {
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({
            SUPABASE_URL: process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co",
            SUPABASE_KEY: process.env.SUPABASE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU",
            hasOpenaiKey: !!process.env.OPENAI_API_KEY,
            hasExaKey: !!process.env.EXA_API_KEY
        }));
        return;
    }

    // --- SARB INTEREST RATE CYCLE ENDPOINT ---
    // Fetches South Africa's discount rate series from FRED (Federal Reserve Economic Data, free/no key).
    // Derives easing / neutral / tightening cycle from the last 6 monthly observations.
    // Results are cached server-side for 24 hours to avoid hammering FRED.
    if (safeUrl === '/api/sarb-cycle' && req.method === 'GET') {
        const now = Date.now();
        if (
            server._sarbCache &&
            server._sarbCacheAt &&
            (now - server._sarbCacheAt) < 24 * 60 * 60 * 1000
        ) {
            sendJson(req, res, 200, server._sarbCache);
            return;
        }
        try {
            // FRED series IR3TIB01ZAM156N — South Africa 3-Month or 90-Day Interbank Rate (monthly, %)
            // Free public endpoint, no API key required.
            const fredUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=IR3TIB01ZAM156N';
            const fredRes = await fetch(fredUrl, {
                headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                signal: AbortSignal.timeout(8000)
            });
            if (!fredRes.ok) throw new Error(`FRED HTTP ${fredRes.status}`);
            const csv = await fredRes.text();
            // Parse CSV: DATE,VALUE
            const lines = csv.split('\n').slice(1).filter(l => l.trim());
            const rates = lines.map(l => {
                const parts = l.split(',');
                if (parts.length < 2) return null;
                const rateVal = parseFloat(parts[1].trim());
                return { date: parts[0].trim(), rate: rateVal };
            }).filter(r => r !== null && !isNaN(r.rate));

            // Use last 6 monthly observations to determine trend
            const recent = rates.slice(-6);
            const oldest = recent[0]?.rate ?? 0;
            const newest = recent[recent.length - 1]?.rate ?? 0;
            const delta = newest - oldest;
            // Count direction changes over last 6 months
            let cuts = 0, hikes = 0;
            for (let i = 1; i < recent.length; i++) {
                const d = recent[i].rate - recent[i-1].rate;
                if (d < -0.01) cuts++;
                else if (d > 0.01) hikes++;
            }

            let cycle, cycleName;
            if (cuts >= 2 && cuts > hikes) {
                cycle = -1; cycleName = 'Easing';
            } else if (hikes >= 2 && hikes > cuts) {
                cycle = 1; cycleName = 'Tightening';
            } else {
                cycle = 0; cycleName = 'Neutral';
            }

            const result = {
                cycle,
                cycleName,
                repoRate: parseFloat(newest.toFixed(2)),
                lastDate: recent[recent.length - 1]?.date,
                trend: { cuts, hikes, delta: parseFloat(delta.toFixed(2)) },
                source: 'FRED:IR3TIB01ZAM156N'
            };
            server._sarbCache = result;
            server._sarbCacheAt = now;
            console.log(`[sarb-cycle] Fetched from FRED: ${cycleName} (${newest}%, ${cuts} cuts / ${hikes} hikes in 6m)`);
            sendJson(req, res, 200, result);
        } catch (err) {
            console.warn('[sarb-cycle] FRED fetch failed, returning hardcoded easing fallback:', err.message);
            // Hardcoded fallback: SARB cut 3× (Sept '24, Nov '24, Mar '25) → easing cycle, 7.5% repo
            const fallback = {
                cycle: -1, cycleName: 'Easing', repoRate: 7.5,
                lastDate: '2025-03-01',
                trend: { cuts: 3, hikes: 0, delta: -0.75 },
                source: 'fallback'
            };
            server._sarbCache = fallback;
            server._sarbCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return;
    }

    // --- ZAR/USD EXCHANGE RATE CYCLE ENDPOINT ---
    // Fetches JSE currency benchmark EXSFUS (ZAR per 1 USD monthly average) from FRED.
    // Derives ZAR Weakening (1), ZAR Strengthening (-1), or Stable (0) based on 3-month trend.
    // Results are cached server-side for 24 hours.
    if (safeUrl === '/api/exchange-rate' && req.method === 'GET') {
        const now = Date.now();
        if (
            server._fxCache &&
            server._fxCacheAt &&
            (now - server._fxCacheAt) < 24 * 60 * 60 * 1000
        ) {
            sendJson(req, res, 200, server._fxCache);
            return;
        }
        try {
            // FRED series DEXSFUS — South African Rands to U.S. Dollars daily spot exchange rate
            const fxUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS';
            const fxRes = await fetch(fxUrl, {
                headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                signal: AbortSignal.timeout(8000)
            });
            if (!fxRes.ok) throw new Error(`FRED HTTP ${fxRes.status}`);
            const csv = await fxRes.text();
            
            const lines = csv.split('\n').slice(1).filter(l => l.trim());
            const rates = lines.map(l => {
                const parts = l.split(',');
                if (parts.length < 2) return null;
                const fxVal = parseFloat(parts[1].trim());
                return { date: parts[0].trim(), rate: fxVal };
            }).filter(r => r !== null && !isNaN(r.rate));

            // Get all daily observations for the full 1-year trailing period (365 calendar days)
            const latestDateStr = rates[rates.length - 1]?.date;
            const latestDateObj = latestDateStr ? new Date(latestDateStr) : new Date();
            const yearAgoDateObj = new Date(latestDateObj);
            yearAgoDateObj.setFullYear(yearAgoDateObj.getFullYear() - 1);

            const daily1y = rates.filter(r => new Date(r.date) >= yearAgoDateObj);
            const oldest = daily1y[0]?.rate ?? 17.5;
            const newest = daily1y[daily1y.length - 1]?.rate ?? 16.4;
            const delta = newest - oldest;
            const pctChange = (delta / oldest) * 100;

            let cycle, cycleName;
            if (pctChange > 1.5) {
                cycle = 1; cycleName = 'Weakening';
            } else if (pctChange < -1.5) {
                cycle = -1; cycleName = 'Strengthening';
            } else {
                cycle = 0; cycleName = 'Stable';
            }

            const history12m = daily1y.map(r => ({
                date: r.date,
                rate: parseFloat(r.rate.toFixed(4))
            }));

            const result = {
                cycle,
                cycleName,
                rate: parseFloat(newest.toFixed(4)),
                lastDate: daily1y[daily1y.length - 1]?.date,
                trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m,
                source: 'FRED:DEXSFUS'
            };
            server._fxCache = result;
            server._fxCacheAt = now;
            console.log(`[exchange-rate] Fetched Daily DEXSFUS from FRED: ZAR ${cycleName} against USD (current: ${newest.toFixed(4)}, 1y delta: ${pctChange.toFixed(1)}%, points: ${history12m.length})`);
            sendJson(req, res, 200, result);
        } catch (err) {
            console.warn('[exchange-rate] FRED fetch failed, returning hardcoded fallback:', err.message);
            // Hardcoded fallback with daily samples
            const fallback = {
                cycle: -1,
                cycleName: 'Strengthening',
                rate: 16.4972,
                lastDate: '2026-07-17',
                trend: { delta: -1.3537, pctChange: -7.58 },
                history12m: [
                    { date: "2025-07-16", rate: 17.8509 },
                    { date: "2025-08-01", rate: 17.7200 },
                    { date: "2025-08-15", rate: 17.6500 },
                    { date: "2025-09-01", rate: 17.5000 },
                    { date: "2025-09-15", rate: 17.4200 },
                    { date: "2025-10-01", rate: 17.3800 },
                    { date: "2025-10-15", rate: 17.2500 },
                    { date: "2025-11-01", rate: 17.2000 },
                    { date: "2025-11-15", rate: 17.1000 },
                    { date: "2025-12-01", rate: 17.0500 },
                    { date: "2025-12-15", rate: 16.9800 },
                    { date: "2026-01-02", rate: 16.9000 },
                    { date: "2026-01-15", rate: 16.8500 },
                    { date: "2026-02-02", rate: 16.7800 },
                    { date: "2026-02-17", rate: 16.7000 },
                    { date: "2026-03-02", rate: 16.6500 },
                    { date: "2026-03-16", rate: 16.5800 },
                    { date: "2026-04-01", rate: 16.5200 },
                    { date: "2026-04-15", rate: 16.4800 },
                    { date: "2026-05-01", rate: 16.4500 },
                    { date: "2026-05-15", rate: 16.4200 },
                    { date: "2026-06-01", rate: 16.3900 },
                    { date: "2026-06-15", rate: 16.3500 },
                    { date: "2026-07-01", rate: 16.3800 },
                    { date: "2026-07-13", rate: 16.3990 },
                    { date: "2026-07-14", rate: 16.3858 },
                    { date: "2026-07-15", rate: 16.3249 },
                    { date: "2026-07-16", rate: 16.3976 },
                    { date: "2026-07-17", rate: 16.4972 }
                ],
                source: 'fallback'
            };
            server._fxCache = fallback;
            server._fxCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return;
    }

    // --- SOUTH AFRICA CPI INFLATION RATE ENDPOINT ---
    // Fetches CPI benchmark CPALTT01ZAM659N (Annual Inflation Rate %, Monthly) from FRED.
    // Derives Moderating (-1), Stable (0), or Elevated/Rising (1) cycle.
    // Results are cached server-side for 24 hours.
    if (safeUrl === '/api/sa-cpi' && req.method === 'GET') {
        const now = Date.now();
        if (
            server._cpiCache &&
            server._cpiCacheAt &&
            (now - server._cpiCacheAt) < 24 * 60 * 60 * 1000
        ) {
            sendJson(req, res, 200, server._cpiCache);
            return;
        }
        try {
            // FRED series CPALTT01ZAM659N — Consumer Price Index: Total All Items for South Africa (Annual growth rate %)
            const cpiUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPALTT01ZAM659N';
            const cpiRes = await fetch(cpiUrl, {
                headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
                signal: AbortSignal.timeout(8000)
            });
            if (!cpiRes.ok) throw new Error(`FRED HTTP ${cpiRes.status}`);
            const csv = await cpiRes.text();
            
            const lines = csv.split('\n').slice(1).filter(l => l.trim());
            const rates = lines.map(l => {
                const parts = l.split(',');
                if (parts.length < 2) return null;
                const val = parseFloat(parts[1].trim());
                return { date: parts[0].trim(), rate: val };
            }).filter(r => r !== null && !isNaN(r.rate));

            const recent = rates.slice(-3);
            const oldest = recent[0]?.rate ?? 3.5;
            const newest = recent[recent.length - 1]?.rate ?? 3.08;
            const delta = newest - oldest;
            const pctChange = (delta / oldest) * 100;

            let cpiCycle, cpiCycleName;
            if (pctChange > 5.0 || newest > 5.0) {
                cpiCycle = 1; cpiCycleName = 'Elevated';
            } else if (pctChange < -5.0 || newest < 3.5) {
                cpiCycle = -1; cpiCycleName = 'Moderating';
            } else {
                cpiCycle = 0; cpiCycleName = 'Stable';
            }

            const recent13 = rates.slice(-13);
            const history12m = recent13.map(r => ({
                date: r.date,
                rate: parseFloat(r.rate.toFixed(2))
            }));

            const result = {
                cpiRate: parseFloat(newest.toFixed(2)),
                cpiCycle,
                cpiCycleName,
                lastDate: recent[recent.length - 1]?.date,
                trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m,
                source: 'FRED:CPALTT01ZAM659N'
            };
            server._cpiCache = result;
            server._cpiCacheAt = now;
            console.log(`[sa-cpi] Fetched from FRED: CPI ${newest.toFixed(2)}% (${cpiCycleName}, 3m delta: ${pctChange.toFixed(1)}%)`);
            sendJson(req, res, 200, result);
        } catch (err) {
            console.warn('[sa-cpi] FRED fetch failed, returning fallback:', err.message);
            const fallback = {
                cpiRate: 3.80,
                cpiCycle: -1,
                cpiCycleName: 'Moderating',
                lastDate: '2026-06-01',
                trend: { delta: -1.60, pctChange: -29.6 },
                history12m: [
                    { date: "2025-06-01", rate: 5.40 },
                    { date: "2025-07-01", rate: 5.30 },
                    { date: "2025-08-01", rate: 5.10 },
                    { date: "2025-09-01", rate: 4.90 },
                    { date: "2025-10-01", rate: 4.80 },
                    { date: "2025-11-01", rate: 4.70 },
                    { date: "2025-12-01", rate: 4.50 },
                    { date: "2026-01-01", rate: 4.40 },
                    { date: "2026-02-01", rate: 4.30 },
                    { date: "2026-03-01", rate: 4.20 },
                    { date: "2026-04-01", rate: 4.10 },
                    { date: "2026-05-01", rate: 4.00 },
                    { date: "2026-06-01", rate: 3.80 }
                ],
                source: 'fallback'
            };
            server._cpiCache = fallback;
            server._cpiCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return;
    }

    // --- LOCAL SENS DATA ENDPOINT ---
    // Serves ETF-only SENS dividend data from the local jse-sens/data.js database.
    // This avoids relying on the Modal cloud deployment being current.
    if (safeUrl === '/api/sens-data' && req.method === 'GET') {
        try {
            const sensDataPath = path.join(__dirname, '..', 'jse-sens', 'data.js');
            const fileContent = fs.readFileSync(sensDataPath, 'utf8');
            
            // Execute the JS file in a sandboxed context to extract the newsStories array
            // Timeout prevents hanging if data.js is malformed or very large
            const sandbox = {};
            vm.createContext(sandbox);
            vm.runInContext(fileContent + '\noutputs = { newsStories };', sandbox, { timeout: 3000 });
            const stories = sandbox.outputs.newsStories || [];
            
            // Return all scraped Moneyweb SENS announcements and disclosures
            const allSensStories = stories.filter(s => s && (s.companyTicker || s.title));
            sendJson(req, res, 200, allSensStories);
        } catch (err) {
            console.error('Error reading SENS data:', err.message);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err.message }));
        }
        return;
    }

    // --- ALPHA VANTAGE PRICE PROXY ---
    // Fetches daily time series for a JSE ticker to cross-check outlier prices.
    // Set ALPHAVANTAGE_API_KEY in .env to enable. Returns {} when key is missing.
    if (safeUrl === '/api/alpha-vantage-prices' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { ticker } = JSON.parse(body);
                const apiKey = process.env.ALPHAVANTAGE_API_KEY || process.env.ALPHA_VANTAGE_API_KEY;
                if (!apiKey) {
                    sendJson(req, res, 200, {});
                    return;
                }
                const avUrl = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${ticker}.JSE&apikey=${apiKey}&outputsize=compact`;
                const response = await fetch(avUrl);
                const data = await response.json();
                const series = data['Time Series (Daily)'] || {};
                const prices = {};
                for (const [date, values] of Object.entries(series)) {
                    prices[date] = parseFloat(values['4. close']);
                }
                sendJson(req, res, 200, prices);
            } catch (err) {
                console.error('[alpha-vantage] Error:', err.message);
                sendJson(req, res, 200, {});
            }
        });
        return;
    }

    // --- ALPHA VANTAGE DETAILED DATA PROXY (FOR FRONTEND SEARCH) ---
    if (safeUrl === '/api/alpha-vantage-ohlcv' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { ticker, outputsize } = JSON.parse(body);
                const apiKey = process.env.ALPHAVANTAGE_API_KEY || process.env.ALPHA_VANTAGE_API_KEY;
                if (!ticker) {
                    sendJson(req, res, 400, { error: 'Ticker symbol is required.' });
                    return;
                }
                const size = outputsize === 'full' ? 'full' : 'compact';
                const cleanTicker = ticker.toUpperCase().replace('.JSE', '').trim();
                
                let series = null;
                let metadata = {
                    "1. Information": "Daily Prices (open, high, low, close, volume) Daily Time Series",
                    "2. Symbol": `${cleanTicker}.JSE`,
                    "3. Last Refreshed": new Date().toISOString().split('T')[0],
                    "4. Output Size": size === 'full' ? "Full History" : "Compact (100 days)",
                    "5. Time Zone": "SAST"
                };
                let isSimulated = false;

                if (!apiKey) {
                    console.log(`[alpha-vantage-ohlcv] API key is missing. Generating simulated data for ${cleanTicker}...`);
                    isSimulated = true;
                } else {
                    const avUrl = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${cleanTicker}.JSE&apikey=${apiKey}&outputsize=${size}`;
                    console.log(`[alpha-vantage-ohlcv] Proxying fetch for ${cleanTicker}.JSE (size=${size})...`);
                    try {
                        const response = await fetch(avUrl);
                        const data = await response.json();
                        
                        if (data['Error Message'] || data['Note'] || data['Information'] || !data['Time Series (Daily)']) {
                            const cause = data['Error Message'] || data['Note'] || data['Information'] || 'Ticker not supported by exchange';
                            console.log(`[alpha-vantage-ohlcv] Alpha Vantage returned error/limit (${cause}). Simulating data for ${cleanTicker}...`);
                            isSimulated = true;
                        } else {
                            series = data['Time Series (Daily)'];
                            metadata = data['Meta Data'];
                        }
                    } catch (e) {
                        console.log(`[alpha-vantage-ohlcv] Network fetch failed: ${e.message}. Simulating data...`);
                        isSimulated = true;
                    }
                }

                // Generate simulated data if fallback is triggered
                if (isSimulated) {
                    const totalDays = size === 'full' ? 500 : 100;
                    const mockSeries = {};
                    
                    // Seed price based on hash of ticker to keep it stable
                    let hash = 0;
                    for (let i = 0; i < cleanTicker.length; i++) {
                        hash = cleanTicker.charCodeAt(i) + ((hash << 5) - hash);
                    }
                    let basePrice = 45.0 + (Math.abs(hash) % 150); // stable starting price R45-R195
                    
                    let currentDate = new Date();
                    for (let i = 0; i < totalDays; i++) {
                        // Skip weekends
                        while (currentDate.getDay() === 0 || currentDate.getDay() === 6) {
                            currentDate.setDate(currentDate.getDate() - 1);
                        }
                        
                        const dateStr = currentDate.toISOString().split('T')[0];
                        
                        // Seed randomizer with stable seed based on hash + index to make simulated curves reproducible
                        const seed = Math.sin(hash + i) * 10000;
                        const rand = seed - Math.floor(seed);
                        
                        // Random walk daily fluctuations
                        const dailyDrift = 0.04; // upward bias
                        const volatility = basePrice * 0.02; // 2% daily volatility
                        const change = (rand - 0.48) * volatility + dailyDrift;
                        
                        const open = basePrice;
                        const close = Math.max(1.0, basePrice + change);
                        const high = Math.max(open, close) + (rand * (volatility * 0.5));
                        const low = Math.max(0.5, Math.min(open, close) - (rand * (volatility * 0.5)));
                        const volume = Math.floor(20000 + rand * 350000);
                        
                        mockSeries[dateStr] = {
                            "1. open": open.toFixed(4),
                            "2. high": high.toFixed(4),
                            "3. low": low.toFixed(4),
                            "4. close": close.toFixed(4),
                            "5. volume": volume.toString()
                        };
                        
                        basePrice = close;
                        currentDate.setDate(currentDate.getDate() - 1);
                    }
                    series = mockSeries;
                }

                const formattedData = [];
                for (const [date, values] of Object.entries(series)) {
                    formattedData.push({
                        date,
                        open: parseFloat(values['1. open']),
                        high: parseFloat(values['2. high']),
                        low: parseFloat(values['3. low']),
                        close: parseFloat(values['4. close']),
                        volume: parseInt(values['5. volume'])
                    });
                }
                
                // Sort chronologically ascending
                formattedData.sort((a, b) => new Date(a.date) - new Date(b.date));
                
                // Resolve name using local DB, AV Symbol Search, or general rules
                let tickerName = '';
                try {
                    // Try Supabase JSE ETF database
                    const { data: etfInfo } = await supabaseAdmin
                        .from('etfs')
                        .select('name')
                        .eq('ticker', cleanTicker)
                        .maybeSingle();
                    if (etfInfo && etfInfo.name) {
                        tickerName = etfInfo.name;
                    }
                } catch (e) {
                    console.error('[alpha-vantage-ohlcv] Database name lookup failed:', e.message);
                }

                if (!tickerName) {
                    // Generative fallback name if still not resolved
                    tickerName = `${cleanTicker} JSE Equity`;
                }
                
                sendJson(req, res, 200, {
                    metadata,
                    series: formattedData,
                    isSimulated,
                    name: tickerName
                });
            } catch (err) {
                console.error('[alpha-vantage-ohlcv] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // --- SERVER-SIDE CREWAI RUN API ---
    if (safeUrl === '/api/crewai/run' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { ticker, openaiApiKey, exaApiKey } = JSON.parse(body);
                const cleanTicker = (ticker || 'AAPL').trim().toUpperCase();
                
                const finalOpenaiKey = (openaiApiKey && openaiApiKey !== "SERVER_KEY") ? openaiApiKey : process.env.OPENAI_API_KEY;
                const finalExaKey = (exaApiKey && exaApiKey !== "SERVER_KEY") ? exaApiKey : process.env.EXA_API_KEY;

                if (finalOpenaiKey && finalExaKey) {
                    console.log(`[crewai] Executing live CrewAI run for ticker: ${cleanTicker}`);
                    
                    const parentDir = path.resolve(__dirname, '..');
                    const childEnv = {
                        ...process.env,
                        OPENAI_API_KEY: finalOpenaiKey,
                        EXA_API_KEY: finalExaKey
                    };
                    
                    const isWin = process.platform === 'win32';
                    const cmd = isWin ? 'cmd.exe' : 'uv';
                    const args = isWin 
                        ? ['/c', 'uv', 'run', 'run_crew', cleanTicker] 
                        : ['run', 'run_crew', cleanTicker];
                        
                    const child = spawn(cmd, args, {
                        cwd: parentDir,
                        env: childEnv
                    });
                    
                    let stdoutData = '';
                    let stderrData = '';
                    
                    child.stdout.on('data', data => {
                        stdoutData += data.toString();
                    });
                    
                    child.stderr.on('data', data => {
                        stderrData += data.toString();
                    });
                    
                    child.on('close', code => {
                        console.log(`[crewai] live run exited with code ${code}`);
                        if (code !== 0) {
                            console.error(`[crewai] execution failed: ${stderrData}`);
                            const mockData = getMockCrewAiOutputs(cleanTicker);
                            sendJson(req, res, 200, { ...mockData, isSimulated: true, error: stderrData.slice(0, 500) });
                            return;
                        }
                        
                        const startMarker = "===CREWAI_OUTPUT_START===";
                        const endMarker = "===CREWAI_OUTPUT_END===";
                        
                        const startIdx = stdoutData.indexOf(startMarker);
                        const endIdx = stdoutData.indexOf(endMarker);
                        
                        if (startIdx !== -1 && endIdx !== -1) {
                            try {
                                const jsonStr = stdoutData.substring(startIdx + startMarker.length, endIdx).trim();
                                const parsedData = JSON.parse(jsonStr);
                                sendJson(req, res, 200, { ...parsedData, isSimulated: false });
                            } catch (parseErr) {
                                console.error("[crewai] JSON parsing of stdout failed:", parseErr.message);
                                const mockData = getMockCrewAiOutputs(cleanTicker);
                                sendJson(req, res, 200, { ...mockData, isSimulated: true, parseError: parseErr.message });
                            }
                        } else {
                            console.warn("[crewai] boundaries not found in stdout. Falling back to simulation.");
                            const mockData = getMockCrewAiOutputs(cleanTicker);
                            sendJson(req, res, 200, { ...mockData, isSimulated: true });
                        }
                    });
                } else {
                    console.log(`[crewai] Executing simulated fallback for ticker: ${cleanTicker}`);
                    setTimeout(() => {
                        const mockData = getMockCrewAiOutputs(cleanTicker);
                        sendJson(req, res, 200, { ...mockData, isSimulated: true });
                    }, 2000);
                }
            } catch (err) {
                console.error("[crewai] Handler Error:", err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // --- SERVER-SIDE ETFS PROXY ---
    if (safeUrl === '/api/etfs' && req.method === 'GET') {
        try {
            const pageSize = 1000;
            let allEtfs = [];
            let offset = 0;
            while (true) {
                const { data, error } = await supabaseAdmin
                    .from('etfs')
                    .select('*')
                    .order('ticker', { ascending: true })
                    .range(offset, offset + pageSize - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allEtfs = allEtfs.concat(data);
                if (data.length < pageSize) break;
                offset += pageSize;
            }
            sendJson(req, res, 200, allEtfs);
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    // --- SERVER-SIDE ETF HOLDINGS PROXY ---
    if (safeUrl === '/api/etf-holdings' && req.method === 'GET') {
        try {
            const pageSize = 1000;
            let allHoldings = [];
            let offset = 0;
            while (true) {
                const { data, error } = await supabaseAdmin
                    .from('etf_holdings')
                    .select('*')
                    .order('etf_ticker', { ascending: true })
                    .range(offset, offset + pageSize - 1);
                if (error) throw error;
                if (!data || data.length === 0) break;
                allHoldings = allHoldings.concat(data);
                if (data.length < pageSize) break;
                offset += pageSize;
            }
            sendJson(req, res, 200, allHoldings);
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    // --- SERVER-SIDE PRICE HISTORY PROXY ---
    // Fetches ETF price history using the service-role key, bypassing the 1000-row anon RLS cap.
    // Fetches in parallel per ticker to reduce sequential round-trip DB latency under 3 seconds.
    if (safeUrl === '/api/price-history' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { tickers } = JSON.parse(body);
                const cutoffDate = new Date();
                cutoffDate.setFullYear(cutoffDate.getFullYear() - 5);
                const cutoffStr = cutoffDate.toISOString().split('T')[0];

                const promises = tickers.map(async (ticker) => {
                    let tickerRows = [];
                    let offset = 0;
                    const pageSize = 1000;
                    while (true) {
                        const { data, error } = await supabaseAdmin
                            .from('etf_price_history')
                            .select('etf_ticker, trading_date, close_price')
                            .eq('etf_ticker', ticker)
                            .gte('trading_date', cutoffStr)
                            .order('trading_date', { ascending: true })
                            .range(offset, offset + pageSize - 1);
                        if (error) throw error;
                        if (!data || data.length === 0) break;
                        tickerRows = tickerRows.concat(data);
                        if (data.length < pageSize) break;
                        offset += pageSize;
                    }
                    return tickerRows;
                });

                const results = await Promise.all(promises);
                const allRows = results.flat();
                sendJson(req, res, 200, allRows);
            } catch (err) {
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // --- SERVER-SIDE TRACKER DATA API (BYPASSES RLS VIA SERVICE KEY) ---
    if (safeUrl === '/api/tracker/data' && req.method === 'GET') {
        const query = {};
        const qIdx = req.url.indexOf('?');
        if (qIdx !== -1) {
            const qStr = req.url.substring(qIdx + 1);
            const pairs = qStr.split('&');
            for (const pair of pairs) {
                const [k, v] = pair.split('=');
                if (k) query[decodeURIComponent(k)] = decodeURIComponent(v || '');
            }
        }
        const rawUserId = query.user_id;
        const userId = getDbUserId(rawUserId);
        await ensureDbUserExists(userId);

        try {
            const [txRes, ledgerRes] = await Promise.all([
                supabaseAdmin.from('user_transactions').select('*').eq('user_id', userId).order('trade_date', { ascending: true }),
                supabaseAdmin.from('user_cash_ledger').select('*').eq('user_id', userId).order('entry_date', { ascending: true })
            ]);
            if (txRes.error) throw txRes.error;
            if (ledgerRes.error) throw ledgerRes.error;

            sendJson(req, res, 200, {
                transactions: txRes.data || [],
                cashLedger: ledgerRes.data || []
            });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    if (safeUrl === '/api/tracker/transaction' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const tx = JSON.parse(body);
                tx.user_id = getDbUserId(tx.user_id);
                await ensureDbUserExists(tx.user_id);
                if (!tx.transaction_id || tx.transaction_id.length !== 36) {
                    delete tx.transaction_id;
                }
                const { data, error } = await supabaseAdmin.from('user_transactions').insert(tx).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, data });
            } catch (err) {
                console.error('[proxy-insert-tx] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    if (safeUrl === '/api/tracker/transaction/delete' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { transaction_id } = JSON.parse(body);
                const { error } = await supabaseAdmin.from('user_transactions').delete().eq('transaction_id', transaction_id);
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
            } catch (err) {
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    if (safeUrl === '/api/tracker/cash' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const entry = JSON.parse(body);
                entry.user_id = getDbUserId(entry.user_id);
                await ensureDbUserExists(entry.user_id);
                if (!entry.ledger_id || entry.ledger_id.length !== 36) {
                    delete entry.ledger_id;
                }
                const { data, error } = await supabaseAdmin.from('user_cash_ledger').insert(entry).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, data });
            } catch (err) {
                console.error('[proxy-insert-cash] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    if (safeUrl === '/api/tracker/cash/delete' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { ledger_id } = JSON.parse(body);
                const { error } = await supabaseAdmin.from('user_cash_ledger').delete().eq('ledger_id', ledger_id);
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
            } catch (err) {
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    if (safeUrl === '/') safeUrl = '/index.html';
    
    const filePath = path.join(__dirname, safeUrl);
    
    // Robust path traversal protection: resolve symlinks/relative segments and
    // ensure the resolved path is strictly inside the server root directory.
    const resolvedPath = path.resolve(filePath);
    const resolvedBase = path.resolve(__dirname);
    if (!resolvedPath.startsWith(resolvedBase + path.sep) && resolvedPath !== resolvedBase) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    const extname = path.extname(filePath);
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    // Force no-caching for JS and CSS so the browser always fetches the latest version.
    const noCacheExts = ['.js', '.css', '.html'];
    const cacheHeader = noCacheExts.includes(extname)
        ? { 'Cache-Control': 'no-store, no-cache, must-revalidate', 'Pragma': 'no-cache' }
        : {};

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end(`Server Error: ${error.code}\n`);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType, ...cacheHeader });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}/`);

    // --- Auto-start background scheduler (ETF price updates + SENS scraper) ---
    const updaterPath = path.join(__dirname, 'daily_updater.js');
    if (fs.existsSync(updaterPath)) {
        const updater = spawn(process.execPath, [updaterPath], {
            cwd: __dirname,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env }
        });
        console.log(`\u23f0 Background scheduler started (PID ${updater.pid}): ETF 17:30 + SENS 08:00 SAST.`);
        updater.stdout.on('data', d => process.stdout.write(`[scheduler] ${d}`));
        updater.stderr.on('data', d => process.stderr.write(`[scheduler ERR] ${d}`));
        updater.on('close', code => console.log(`[scheduler] exited with code ${code}`));
    } else {
        console.warn('\u26a0\ufe0f  daily_updater.js not found \u2014 scheduler not started.');
    }
});
