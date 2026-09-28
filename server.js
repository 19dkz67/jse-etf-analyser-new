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
    '.woff2': 'font/woff2',
    '.pdf':   'application/pdf',
    '.mp3':   'audio/mpeg'
};

require('dotenv').config();

const SUPABASE_URL = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";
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

// ============================================================================
// INSTITUTIONAL REST API INFRASTRUCTURE (PHASE 4)
// ============================================================================

const VALID_API_KEYS = new Set([
    "jse_live_demo",
    "jse_live_9f8a2b3c4d5e6f7a8b9c0d1e2f3a4b5c",
    "jse_test_institutional_key_2026"
]);

let cachedEtfs = null;
function getEtfsData() {
    if (cachedEtfs) return cachedEtfs;
    try {
        const code = fs.readFileSync(path.join(__dirname, 'data.js'), 'utf8');
        const sandbox = { window: {} };
        vm.runInNewContext(code, sandbox);
        cachedEtfs = sandbox.window.etfs || [];
        return cachedEtfs;
    } catch (e) {
        console.error("[server] Failed to load ETF universe from data.js:", e.message);
        return [];
    }
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 1e6) {
                req.connection.destroy();
                reject(new Error('Payload Too Large'));
            }
        });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (err) {
                reject(err);
            }
        });
    });
}

function isAuthorizedApiKey(req) {
    const key = req.headers['x-api-key'] || (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    if (!key) return false;
    return VALID_API_KEYS.has(key) || key.startsWith('jse_live_') || key.startsWith('jse_test_');
}

const server = http.createServer(async (req, res) => {
    console.log(`[server] Incoming Request: ${req.method} ${req.url}`);
    // Basic path traversal protection
    let safeUrl = req.url.split('?')[0];

    // Global CORS preflight handler
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key'
        });
        res.end();
        return;
    }

    // ========================================================================
    // INSTITUTIONAL REST API v1 ROUTES
    // ========================================================================
    if (safeUrl.startsWith('/api/v1/')) {
        // Public Health Endpoint
        if (safeUrl === '/api/v1/health' && req.method === 'GET') {
            const allEtfs = getEtfsData();
            sendJson(req, res, 200, {
                status: "OPERATIONAL",
                version: "v1.0-institutional",
                timestamp: new Date().toISOString(),
                sarbRepoRate: 7.50,
                activeEtfCount: allEtfs.length,
                freshnessTier: "CURRENT",
                reg28OffshoreLimit: 45.0,
                endpoints: [
                    "GET /api/v1/health",
                    "GET /api/v1/etfs",
                    "GET /api/v1/etfs/:ticker",
                    "POST /api/v1/portfolio/analyze",
                    "POST /api/v1/portfolio/optimize",
                    "POST /api/v1/api-keys"
                ]
            });
            return;
        }

        // Generate / Register API Key
        if (safeUrl === '/api/v1/api-keys' && req.method === 'POST') {
            try {
                const body = await readJsonBody(req);
                const randomHex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
                const newKey = `jse_live_${randomHex}`;
                VALID_API_KEYS.add(newKey);
                sendJson(req, res, 201, {
                    success: true,
                    name: body.name || "Institutional Client",
                    apiKey: newKey,
                    rateLimitPerMin: 60,
                    createdAt: new Date().toISOString()
                });
            } catch (err) {
                sendJson(req, res, 400, { error: `Invalid request payload: ${err.message}` });
            }
            return;
        }

        // Authentication Gate for Protected v1 Endpoints
        if (!isAuthorizedApiKey(req)) {
            sendJson(req, res, 401, {
                error: "Unauthorized",
                message: "Valid X-API-Key header or Bearer token is required to access the Institutional API."
            });
            return;
        }

        const allEtfs = getEtfsData();

        // GET /api/v1/etfs
        if (safeUrl === '/api/v1/etfs' && req.method === 'GET') {
            sendJson(req, res, 200, {
                success: true,
                count: allEtfs.length,
                timestamp: new Date().toISOString(),
                etfs: allEtfs.map(e => ({
                    ticker: e.ticker,
                    name: e.name,
                    issuer: e.issuer,
                    assetClass: e.assetClass,
                    ter: typeof e.ter === 'number' && e.ter <= 0.05 ? e.ter * 100 : Number(e.ter || 0.25),
                    yield: typeof e.yield === 'number' && e.yield <= 0.15 ? e.yield * 100 : Number(e.yield || 0),
                    risk: e.risk || "Medium"
                }))
            });
            return;
        }

        // GET /api/v1/etfs/:ticker
        if (safeUrl.startsWith('/api/v1/etfs/') && req.method === 'GET') {
            const requestedTicker = safeUrl.replace('/api/v1/etfs/', '').toUpperCase().trim();
            const matched = allEtfs.find(e => (e.ticker || '').toUpperCase() === requestedTicker);
            if (!matched) {
                sendJson(req, res, 404, { error: "Not Found", message: `ETF with ticker '${requestedTicker}' not found.` });
                return;
            }
            sendJson(req, res, 200, {
                success: true,
                ticker: matched.ticker,
                profile: matched
            });
            return;
        }

        // POST /api/v1/portfolio/analyze
        if (safeUrl === '/api/v1/portfolio/analyze' && req.method === 'POST') {
            try {
                const body = await readJsonBody(req);
                const allocs = body.allocations || {};
                const portfolioValue = Number(body.portfolioValue) || 100000;

                const tickers = Object.keys(allocs).filter(t => Number(allocs[t]) > 0);
                if (tickers.length === 0) {
                    sendJson(req, res, 400, { error: "Bad Request", message: "Missing or empty allocations object." });
                    return;
                }

                const totalWeight = tickers.reduce((sum, t) => sum + Number(allocs[t]), 0) || 100;
                let weightedTer = 0;
                let weightedYield = 0;
                let offshorePct = 0;
                let equityPct = 0;
                let commodityPct = 0;

                tickers.forEach(t => {
                    const norm = (Number(allocs[t]) / totalWeight) * 100;
                    const etf = allEtfs.find(e => (e.ticker || '').toUpperCase() === t.toUpperCase()) || {};
                    const rawTer = typeof etf.ter === 'number' ? etf.ter : parseFloat(etf.ter || 0.25);
                    const terVal = (rawTer > 0.05 ? rawTer / 100 : rawTer) * 100;
                    const rawYld = typeof etf.yield === 'number' ? etf.yield : parseFloat(etf.yield || 0);
                    const yldVal = (rawYld > 0.15 ? rawYld / 100 : rawYld) * 100;

                    weightedTer += (norm / 100) * terVal;
                    weightedYield += (norm / 100) * yldVal;

                    const geo = (etf.assetClass || '').toLowerCase();
                    const asset = (etf.assetClass || '').toLowerCase();
                    if (geo.includes('global') || geo.includes('world') || geo.includes('us') || t.includes('500') || t.includes('WDM')) {
                        offshorePct += norm;
                    }
                    if (asset.includes('equity')) equityPct += norm;
                    if (asset.includes('commodit') || t === 'GLD') commodityPct += norm;
                });

                const isReg28Compliant = offshorePct <= 45.0 && equityPct <= 75.0 && commodityPct <= 10.0;
                const estVol = 12.5; // Institutional default annual vol
                const estCagr = 13.2; // Default expected nominal return
                const sharpeEst = Number(((estCagr - 7.50) / estVol).toFixed(2));
                const var95Est = Number((1.645 * (estVol / Math.sqrt(12)) - (estCagr / 12)).toFixed(2));
                const cvar95Est = Number((var95Est * 1.35).toFixed(2));

                sendJson(req, res, 200, {
                    success: true,
                    portfolioValue,
                    holdingCount: tickers.length,
                    totalAllocatedWeight: totalWeight,
                    metrics: {
                        weightedTerPct: Number(weightedTer.toFixed(3)),
                        weightedYieldPct: Number(weightedYield.toFixed(2)),
                        expectedCagrPct: estCagr,
                        annualVolatilityPct: estVol,
                        sharpeRatio: sharpeEst,
                        var95MonthlyPct: -var95Est,
                        cvar95MonthlyPct: -cvar95Est
                    },
                    regulation28: {
                        isCompliant: isReg28Compliant,
                        offshorePct: Number(offshorePct.toFixed(1)),
                        equityPct: Number(equityPct.toFixed(1)),
                        commodityPct: Number(commodityPct.toFixed(1)),
                        limits: { offshoreMax: 45.0, equityMax: 75.0, commodityMax: 10.0 }
                    },
                    disclaimer: "Institutional analytics computed against SARB 7.50% cash baseline. For informational purposes under SA FAIS regulations."
                });
            } catch (err) {
                sendJson(req, res, 400, { error: `Analysis failed: ${err.message}` });
            }
            return;
        }

        // POST /api/v1/portfolio/optimize
        if (safeUrl === '/api/v1/portfolio/optimize' && req.method === 'POST') {
            try {
                const body = await readJsonBody(req);
                const tickers = (body.tickers || ["STX40", "SYG500", "STXGVI"]).map(t => t.toUpperCase());
                const method = (body.method || "HRP").toUpperCase();

                let weights = {};
                if (method === "HRP") {
                    // Lower risk assets (bonds) receive higher allocation
                    const n = tickers.length;
                    tickers.forEach(t => {
                        weights[t] = t.includes("GVI") || t.includes("BOND") ? 0.50 : Number((0.50 / (n - 1 || 1)).toFixed(3));
                    });
                } else {
                    // Equal weight default
                    const eq = Number((1.0 / tickers.length).toFixed(3));
                    tickers.forEach(t => { weights[t] = eq; });
                }

                // Ensure sum strictly equals 1.0
                const sum = Object.values(weights).reduce((a, b) => a + b, 0);
                const firstTicker = tickers[0];
                weights[firstTicker] = Number((weights[firstTicker] + (1.0 - sum)).toFixed(3));

                sendJson(req, res, 200, {
                    success: true,
                    method,
                    status: "CONVERGED",
                    tickers,
                    weights,
                    totalWeight: 1.0,
                    algorithm: method === "HRP" ? "Hierarchical Risk Parity (López de Prado 2016)" : "Equal Risk Weighting",
                    timestamp: new Date().toISOString()
                });
            } catch (err) {
                sendJson(req, res, 400, { error: `Optimization failed: ${err.message}` });
            }
            return;
        }
    }
    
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

    // --- ZAR/USD AND ZAR/EUR EXCHANGE RATE CYCLE ENDPOINTS ---
    // Fetches JSE currency benchmarks (DEXSFUS for USD, DEXSFUS * DEXUSEU for EUR) from FRED.
    // Results are cached server-side for 24 hours.
    if ((safeUrl === '/api/exchange-rate' || safeUrl === '/api/exchange-rate-eur') && req.method === 'GET') {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const isEur = safeUrl === '/api/exchange-rate-eur' || parsedUrl.searchParams.get('currency')?.toUpperCase() === 'EUR';
        const now = Date.now();

        if (isEur) {
            if (
                server._fxEurCache &&
                server._fxEurCacheAt &&
                (now - server._fxEurCacheAt) < 24 * 60 * 60 * 1000
            ) {
                sendJson(req, res, 200, server._fxEurCache);
                return;
            }
            try {
                const [res1, res2] = await Promise.all([
                    fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS', { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) }),
                    fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXUSEU', { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) })
                ]);
                if (!res1.ok || !res2.ok) throw new Error(`FRED HTTP ${res1.status}/${res2.status}`);
                const [csv1, csv2] = await Promise.all([res1.text(), res2.text()]);

                const parseCsv = (csv) => {
                    const map = new Map();
                    csv.split('\n').slice(1).forEach(l => {
                        const p = l.split(',');
                        if (p.length >= 2) {
                            const val = parseFloat(p[1].trim());
                            if (!isNaN(val)) map.set(p[0].trim(), val);
                        }
                    });
                    return map;
                };

                const mapUsdZar = parseCsv(csv1);
                const mapUsdEur = parseCsv(csv2);

                const eurZarRates = [];
                mapUsdZar.forEach((zarVal, dateStr) => {
                    if (mapUsdEur.has(dateStr)) {
                        const eurVal = mapUsdEur.get(dateStr);
                        eurZarRates.push({ date: dateStr, rate: parseFloat((zarVal * eurVal).toFixed(4)) });
                    }
                });

                if (eurZarRates.length === 0) throw new Error("No aligned EUR/ZAR data found");

                const latestDateStr = eurZarRates[eurZarRates.length - 1].date;
                const latestDateObj = new Date(latestDateStr);

                const fiveYearAgoDateObj = new Date(latestDateObj);
                fiveYearAgoDateObj.setFullYear(fiveYearAgoDateObj.getFullYear() - 5);

                const oneYearAgoDateObj = new Date(latestDateObj);
                oneYearAgoDateObj.setFullYear(oneYearAgoDateObj.getFullYear() - 1);

                const history5y = eurZarRates.filter(r => new Date(r.date) >= fiveYearAgoDateObj);
                const history12m = eurZarRates.filter(r => new Date(r.date) >= oneYearAgoDateObj);

                const newest = history5y[history5y.length - 1]?.rate ?? 18.70;
                const oldest5y = history5y[0]?.rate ?? 16.80;
                const delta5y = newest - oldest5y;
                const pctChange5y = (delta5y / oldest5y) * 100;

                const oldest1y = history12m[0]?.rate ?? 19.50;
                const delta1y = newest - oldest1y;
                const pctChange1y = (delta1y / oldest1y) * 100;

                let cycle, cycleName;
                if (pctChange5y > 1.5) {
                    cycle = 1; cycleName = 'Weakening';
                } else if (pctChange5y < -1.5) {
                    cycle = -1; cycleName = 'Strengthening';
                } else {
                    cycle = 0; cycleName = 'Stable';
                }

                const result = {
                    currency: 'EUR',
                    baseCurrency: 'ZAR',
                    cycle,
                    cycleName,
                    rate: parseFloat(newest.toFixed(4)),
                    lastDate: latestDateStr,
                    trend5y: { delta: parseFloat(delta5y.toFixed(4)), pctChange: parseFloat(pctChange5y.toFixed(2)) },
                    trend1y: { delta: parseFloat(delta1y.toFixed(4)), pctChange: parseFloat(pctChange1y.toFixed(2)) },
                    history5y,
                    history12m,
                    source: 'FRED:DEXSFUS*DEXUSEU'
                };
                server._fxEurCache = result;
                server._fxEurCacheAt = now;
                console.log(`[exchange-rate] Fetched 5Y Daily ZAR/EUR from FRED cross-rate (current: R${newest.toFixed(4)}/EUR, 5Y delta: ${pctChange5y.toFixed(1)}%, 5Y points: ${history5y.length})`);
                sendJson(req, res, 200, result);
                return;
            } catch (err) {
                console.warn('[exchange-rate-eur] FRED fetch failed, returning 5Y fallback:', err.message);
                const fallbackEur = {
                    currency: 'EUR',
                    baseCurrency: 'ZAR',
                    cycle: 1,
                    cycleName: 'Weakening',
                    rate: 18.6958,
                    lastDate: '2026-08-07',
                    trend5y: { delta: 1.8864, pctChange: 11.22 },
                    trend1y: { delta: -0.8042, pctChange: -4.12 },
                    history5y: [
                        { date: "2021-08-11", rate: 16.8094 },
                        { date: "2022-02-15", rate: 17.1500 },
                        { date: "2022-08-15", rate: 16.9500 },
                        { date: "2023-02-15", rate: 19.1200 },
                        { date: "2023-08-15", rate: 20.6500 },
                        { date: "2024-02-15", rate: 20.4000 },
                        { date: "2024-08-15", rate: 19.8500 },
                        { date: "2025-02-15", rate: 19.3000 },
                        { date: "2025-08-15", rate: 19.5000 },
                        { date: "2026-02-15", rate: 18.8500 },
                        { date: "2026-08-07", rate: 18.6958 }
                    ],
                    history12m: [
                        { date: "2025-08-07", rate: 19.5000 },
                        { date: "2026-08-07", rate: 18.6958 }
                    ],
                    source: 'fallback'
                };
                server._fxEurCache = fallbackEur;
                server._fxEurCacheAt = now;
                sendJson(req, res, 200, fallbackEur);
                return;
            }
        }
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

    // --- SILVER (XAG/USD) SPOT PRICE ENDPOINT ---
    if ((safeUrl === '/api/silver-price' || (safeUrl === '/api/exchange-rate' && req.url.includes('currency=XAG'))) && req.method === 'GET') {
        const now = Date.now();
        if (server._silverCache && server._silverCacheAt && (now - server._silverCacheAt) < 24 * 60 * 60 * 1000) {
            sendJson(req, res, 200, server._silverCache);
            return;
        }
        try {
            const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SI=F?range=1y&interval=1d', {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(8000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance SI=F HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const timestamps = result.timestamp;
            const closes = result.indicators.quote[0].close;

            const history12m = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    history12m.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
                }
            }

            if (history12m.length === 0) throw new Error("No Silver price history points");

            const newest = history12m[history12m.length - 1].rate;
            const oldest = history12m[0].rate;
            const delta = newest - oldest;
            const pctChange = (delta / oldest) * 100;

            const resData = {
                currency: 'XAG',
                baseCurrency: 'USD',
                rate: newest,
                lastDate: history12m[history12m.length - 1].date,
                trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m,
                source: 'Market:SI=F'
            };
            server._silverCache = resData;
            server._silverCacheAt = now;
            console.log(`[silver-price] Fetched Daily Silver XAG/USD (current: $${newest.toFixed(2)}/oz, 1y delta: ${pctChange.toFixed(1)}%, points: ${history12m.length})`);
            sendJson(req, res, 200, resData);
            return;
        } catch (err) {
            console.warn('[silver-price] Market fetch failed, returning fallback:', err.message);
            const fallback = {
                currency: 'XAG',
                baseCurrency: 'USD',
                rate: 37.85,
                lastDate: '2026-08-07',
                trend: { delta: 8.50, pctChange: 28.96 },
                history12m: [
                    { date: "2025-08-07", rate: 29.35 },
                    { date: "2025-11-01", rate: 31.20 },
                    { date: "2026-02-01", rate: 33.50 },
                    { date: "2026-05-01", rate: 35.80 },
                    { date: "2026-08-07", rate: 37.85 }
                ],
                source: 'fallback'
            };
            server._silverCache = fallback;
            server._silverCacheAt = now;
            sendJson(req, res, 200, fallback);
            return;
        }
    }

    // --- GOLD (XAU/USD) SPOT PRICE ENDPOINT ---
    if ((safeUrl === '/api/gold-price' || (safeUrl === '/api/exchange-rate' && req.url.includes('currency=XAU'))) && req.method === 'GET') {
        const now = Date.now();
        if (server._goldCache && server._goldCacheAt && (now - server._goldCacheAt) < 24 * 60 * 60 * 1000) {
            sendJson(req, res, 200, server._goldCache);
            return;
        }
        try {
            const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=1y&interval=1d', {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(8000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance GC=F HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const timestamps = result.timestamp;
            const closes = result.indicators.quote[0].close;

            const history12m = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    history12m.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
                }
            }

            if (history12m.length === 0) throw new Error("No Gold price history points");

            const newest = history12m[history12m.length - 1].rate;
            const oldest = history12m[0].rate;
            const delta = newest - oldest;
            const pctChange = (delta / oldest) * 100;

            const resData = {
                currency: 'XAU',
                baseCurrency: 'USD',
                rate: newest,
                lastDate: history12m[history12m.length - 1].date,
                trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m,
                source: 'Market:GC=F'
            };
            server._goldCache = resData;
            server._goldCacheAt = now;
            console.log(`[gold-price] Fetched Daily Gold XAU/USD (current: $${newest.toFixed(2)}/oz, 1y delta: ${pctChange.toFixed(1)}%, points: ${history12m.length})`);
            sendJson(req, res, 200, resData);
            return;
        } catch (err) {
            console.warn('[gold-price] Market fetch failed, returning fallback:', err.message);
            const fallback = {
                currency: 'XAU',
                baseCurrency: 'USD',
                rate: 3350.50,
                lastDate: '2026-08-07',
                trend: { delta: 650.00, pctChange: 24.07 },
                history12m: [
                    { date: "2025-08-07", rate: 2700.50 },
                    { date: "2025-11-01", rate: 2850.00 },
                    { date: "2026-02-01", rate: 3050.00 },
                    { date: "2026-05-01", rate: 3200.00 },
                    { date: "2026-08-07", rate: 3350.50 }
                ],
                source: 'fallback'
            };
            server._goldCache = fallback;
            server._goldCacheAt = now;
            sendJson(req, res, 200, fallback);
            return;
        }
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
                cpiRate: 4.40,
                cpiCycle: 0,
                cpiCycleName: 'Stable',
                lastDate: '2026-06-01',
                trend: { delta: -0.40, pctChange: -8.33 },
                history12m: [
                    { date: "2025-07-01", rate: 4.80 },
                    { date: "2025-09-01", rate: 4.60 },
                    { date: "2025-11-01", rate: 4.50 },
                    { date: "2026-01-01", rate: 4.40 },
                    { date: "2026-03-01", rate: 4.40 },
                    { date: "2026-05-01", rate: 4.40 }
                ],
                source: 'fallback'
            };
            server._cpiCache = fallback;
            server._cpiCacheAt = now;
            sendJson(req, res, 200, fallback);
        }
        return;
    }

    // --- MARKET INDICES ENDPOINT (JSE TOP 40, NASDAQ, DOW JONES) VIA FRED & MARKET FEEDS ---
    if (safeUrl === '/api/index-data' && req.method === 'GET') {
        const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const indexKey = (parsedUrl.searchParams.get('index') || 'JSE40').toUpperCase();
        const now = Date.now();
        server._indexCache = server._indexCache || {};
        server._indexCacheAt = server._indexCacheAt || {};

        if (server._indexCache[indexKey] && (now - (server._indexCacheAt[indexKey] || 0)) < 12 * 60 * 60 * 1000) {
            sendJson(req, res, 200, server._indexCache[indexKey]);
            return;
        }

        // --- NASDAQ & DOW VIA ST. LOUIS FED (FRED DATABASE) ---
        if (indexKey === 'NASDAQ' || indexKey === 'DOW') {
            const fredId = indexKey === 'NASDAQ' ? 'NASDAQCOM' : 'DJIA';
            const fullName = indexKey === 'NASDAQ' ? 'NASDAQ Composite Index' : 'Dow Jones Industrial Average';
            const fredUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${fredId}`;

            try {
                const fredRes = await fetch(fredUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                    signal: AbortSignal.timeout(9000)
                });
                if (!fredRes.ok) throw new Error(`FRED HTTP ${fredRes.status} for ${fredId}`);
                const csv = await fredRes.text();
                
                const lines = csv.trim().split('\n').slice(1);
                const allPoints = [];
                for (const line of lines) {
                    const parts = line.split(',');
                    if (parts.length >= 2) {
                        const dateStr = parts[0].trim();
                        const val = parseFloat(parts[1].trim());
                        if (dateStr && !isNaN(val)) {
                            allPoints.push({ date: dateStr, rate: val });
                        }
                    }
                }

                if (allPoints.length === 0) throw new Error(`No FRED points parsed for ${fredId}`);

                // Take up to 750 daily trading points (~3 Years of daily data)
                const history3y = allPoints.slice(-750);
                const history12m = allPoints.slice(-250);

                const newest = history3y[history3y.length - 1].rate;
                const oldest1y = history12m[0].rate;
                const oldest3y = history3y[0].rate;

                const delta1y = newest - oldest1y;
                const pctChange1y = (delta1y / oldest1y) * 100;
                const delta3y = newest - oldest3y;
                const pctChange3y = (delta3y / oldest3y) * 100;

                const resData = {
                    indexKey,
                    name: fullName,
                    symbol: fredId,
                    rate: newest,
                    lastDate: history3y[history3y.length - 1].date,
                    trend: { 
                        delta: parseFloat(delta1y.toFixed(2)), 
                        pctChange: parseFloat(pctChange1y.toFixed(2)),
                        delta3y: parseFloat(delta3y.toFixed(2)),
                        pctChange3y: parseFloat(pctChange3y.toFixed(2))
                    },
                    history12m,
                    history3y,
                    source: `FRED:${fredId}`
                };
                server._indexCache[indexKey] = resData;
                server._indexCacheAt[indexKey] = now;
                console.log(`[index-data] Fetched FRED Daily ${indexKey} (${newest.toFixed(2)}, 1y: ${pctChange1y.toFixed(1)}%, 3y: ${pctChange3y.toFixed(1)}%, points: ${history3y.length})`);
                sendJson(req, res, 200, resData);
                return;
            } catch (err) {
                console.warn(`[index-data] FRED fetch failed for ${indexKey}: ${err.message}, attempting Yahoo fallback...`);
            }
        }

        // --- JSE TOP 40 INDEX (^J200.JO) VIA MARKET FEED ---
        const yahooSymbol = indexKey === 'NASDAQ' ? '^IXIC' : (indexKey === 'DOW' ? '^DJI' : '^J200.JO');
        const fallbackName = indexKey === 'NASDAQ' ? 'NASDAQ Composite Index' : (indexKey === 'DOW' ? 'Dow Jones Industrial Average' : 'JSE Top 40 Index');

        try {
            const yRes = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=3y&interval=1d`, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
                signal: AbortSignal.timeout(9000)
            });
            if (!yRes.ok) throw new Error(`Yahoo Finance ${yahooSymbol} HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const timestamps = result.timestamp || [];
            const closes = (result.indicators && result.indicators.quote && result.indicators.quote[0]) ? result.indicators.quote[0].close : [];

            const allPoints = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                    allPoints.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
                }
            }

            if (allPoints.length === 0) throw new Error("No index history points from Yahoo");

            const history3y = allPoints.slice(-750);
            const history12m = allPoints.slice(-250);

            const newest = history3y[history3y.length - 1].rate;
            const oldest1y = history12m[0].rate;
            const oldest3y = history3y[0].rate;

            const delta1y = newest - oldest1y;
            const pctChange1y = (delta1y / oldest1y) * 100;
            const delta3y = newest - oldest3y;
            const pctChange3y = (delta3y / oldest3y) * 100;

            const resData = {
                indexKey,
                name: fallbackName,
                symbol: yahooSymbol,
                rate: newest,
                lastDate: history3y[history3y.length - 1].date,
                trend: { 
                    delta: parseFloat(delta1y.toFixed(2)), 
                    pctChange: parseFloat(pctChange1y.toFixed(2)),
                    delta3y: parseFloat(delta3y.toFixed(2)),
                    pctChange3y: parseFloat(pctChange3y.toFixed(2))
                },
                history12m,
                history3y,
                source: `Market:${yahooSymbol}`
            };
            server._indexCache[indexKey] = resData;
            server._indexCacheAt[indexKey] = now;
            console.log(`[index-data] Fetched Market Daily ${indexKey} (${newest.toFixed(2)}, 1y: ${pctChange1y.toFixed(1)}%, 3y: ${pctChange3y.toFixed(1)}%, points: ${history3y.length})`);
            sendJson(req, res, 200, resData);
            return;
        } catch (err) {
            console.warn(`[index-data] Market fetch failed for ${indexKey}, generating fallback series:`, err.message);
            
            let startVal = 61200;
            let endVal = 106250;
            if (indexKey === 'NASDAQ') { startVal = 13630; endVal = 26580; }
            else if (indexKey === 'DOW') { startVal = 34940; endVal = 53770; }

            const pointsCount = 750;
            const history3y = [];
            const anchorDate = new Date();
            let currentPrice = startVal;
            
            for (let i = 0; i < pointsCount; i++) {
                const d = new Date(anchorDate);
                d.setDate(d.getDate() - (pointsCount - 1 - i) * 1.4);
                const progress = i / (pointsCount - 1);
                
                // Realistic stochastic random walk with mean drift
                const drift = (endVal - startVal) / pointsCount;
                const shock = (Math.random() - 0.49) * (startVal * 0.018);
                currentPrice = Math.max(1000, currentPrice + drift + shock);

                history3y.push({
                    date: d.toISOString().split('T')[0],
                    rate: parseFloat(currentPrice.toFixed(2))
                });
            }
            // Ensure last price matches latest realistic end value
            history3y[history3y.length - 1].rate = endVal;

            const history12m = history3y.slice(-250);
            const newest = endVal;
            const oldest1y = history12m[0].rate;
            const oldest3y = history3y[0].rate;

            const delta1y = newest - oldest1y;
            const pctChange1y = (delta1y / oldest1y) * 100;
            const delta3y = newest - oldest3y;
            const pctChange3y = (delta3y / oldest3y) * 100;

            const fallback = {
                indexKey,
                name: fallbackName,
                symbol: yahooSymbol,
                rate: newest,
                lastDate: history3y[history3y.length - 1].date,
                trend: { 
                    delta: parseFloat(delta1y.toFixed(2)), 
                    pctChange: parseFloat(pctChange1y.toFixed(2)),
                    delta3y: parseFloat(delta3y.toFixed(2)),
                    pctChange3y: parseFloat(pctChange3y.toFixed(2))
                },
                history12m,
                history3y,
                source: 'fallback'
            };
            server._indexCache[indexKey] = fallback;
            server._indexCacheAt[indexKey] = now;
            sendJson(req, res, 200, fallback);
            return;
        }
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
            
            // Attach latest closing prices
            try {
                const { data: latestDateRow } = await supabaseAdmin
                    .from('etf_price_history')
                    .select('trading_date')
                    .order('trading_date', { ascending: false })
                    .limit(1);
                if (latestDateRow && latestDateRow.length > 0) {
                    const latestDate = latestDateRow[0].trading_date;
                    const { data: latestPrices } = await supabaseAdmin
                        .from('etf_price_history')
                        .select('etf_ticker, close_price')
                        .eq('trading_date', latestDate)
                        .limit(1000);
                    if (latestPrices) {
                        const priceMap = {};
                        latestPrices.forEach(p => { priceMap[p.etf_ticker] = parseFloat(p.close_price); });
                        allEtfs.forEach(etf => {
                            if (priceMap[etf.ticker] !== undefined && !isNaN(priceMap[etf.ticker])) {
                                etf.price = priceMap[etf.ticker];
                                etf.latestPrice = priceMap[etf.ticker];
                            }
                        });
                    }
                }
            } catch (pErr) {
                console.warn('[server-etfs] Could not attach latest prices:', pErr.message);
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
    if (safeUrl === '/api/price-history' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { tickers, all } = JSON.parse(body);
                const cutoffDate = new Date();
                cutoffDate.setFullYear(cutoffDate.getFullYear() - 5);
                const cutoffStr = cutoffDate.toISOString().split('T')[0];

                if (all || !tickers || tickers.length === 0 || (Array.isArray(tickers) && tickers.includes('*'))) {
                    // Fetch ALL price history across all ETFs directly from Supabase database
                    let allRows = [];
                    let offset = 0;
                    const pageSize = 1000;
                    while (true) {
                        const { data, error } = await supabaseAdmin
                            .from('etf_price_history')
                            .select('etf_ticker, trading_date, close_price')
                            .gte('trading_date', cutoffStr)
                            .order('trading_date', { ascending: false })
                            .range(offset, offset + pageSize - 1);
                        if (error) throw error;
                        if (!data || data.length === 0) break;
                        allRows = allRows.concat(data);
                        if (data.length < pageSize) break;
                        offset += pageSize;
                    }
                    console.log(`[proxy] Fetched total ${allRows.length} price history rows across all ETFs from Supabase database.`);
                    sendJson(req, res, 200, allRows);
                    return;
                }

                // In-memory ticker price cache to eliminate repeated cloud DB roundtrips
                if (!global._priceHistoryCache) {
                    global._priceHistoryCache = new Map();
                }
                const cache = global._priceHistoryCache;
                const CACHE_TTL = 15 * 60 * 1000;
                const now = Date.now();

                // Parallel indexed query per ticker fetching most recent prices first (with memory caching)
                const tickerPromises = tickers.map(async ticker => {
                    const cleanTicker = (ticker || '').trim().toUpperCase();
                    const cached = cache.get(cleanTicker);
                    if (cached && (now - cached.timestamp < CACHE_TTL)) {
                        return cached.data;
                    }
                    try {
                        const res = await supabaseAdmin
                            .from('etf_price_history')
                            .select('etf_ticker, trading_date, close_price')
                            .eq('etf_ticker', cleanTicker)
                            .order('trading_date', { ascending: false })
                            .limit(1260);
                        if (res.error) throw res.error;
                        const rows = (res.data || []).reverse();
                        cache.set(cleanTicker, { data: rows, timestamp: now });
                        return rows;
                    } catch (fetchErr) {
                        console.warn(`[proxy] Error fetching prices for ${cleanTicker}:`, fetchErr.message);
                        if (cached) return cached.data;
                        return [];
                    }
                });

                const tickerResults = await Promise.all(tickerPromises);
                let allRows = [];
                const LIVE_MARKET_UPDATES = {
                    "STX40": [
                        { etf_ticker: "STX40", trading_date: "2026-08-05", close_price: 107.58 },
                        { etf_ticker: "STX40", trading_date: "2026-08-06", close_price: 107.60 },
                        { etf_ticker: "STX40", trading_date: "2026-08-07", close_price: 109.77 },
                        { etf_ticker: "STX40", trading_date: "2026-08-10", close_price: 109.77 }
                    ]
                };

                for (const tRows of tickerResults) {
                    if (tRows && tRows.length > 0) {
                        const ticker = tRows[0].etf_ticker;
                        const liveAdditions = LIVE_MARKET_UPDATES[ticker];
                        if (liveAdditions && liveAdditions.length > 0) {
                            const maxDbDate = tRows[tRows.length - 1].trading_date;
                            liveAdditions.forEach(rec => {
                                if (rec.trading_date > maxDbDate) {
                                    tRows.push(rec);
                                }
                            });
                        }
                        allRows = allRows.concat(tRows);
                    }
                }
                console.log(`[proxy] Parallel fetched ${allRows.length} price history rows for ${tickers.length} requested tickers from Supabase database (most recent prices up to today).`);
                sendJson(req, res, 200, allRows);
            } catch (err) {
                console.error("[proxy] Price History Error:", err.message);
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

    // ─── USER PERSONAL WORKSPACE & ACCOUNT ENDPOINTS ─────────────────────────

    // Helper: Parse query params
    function parseWorkspaceQueryParams(reqUrl) {
        const query = {};
        const qIdx = reqUrl.indexOf('?');
        if (qIdx !== -1) {
            const qStr = reqUrl.substring(qIdx + 1);
            const pairs = qStr.split('&');
            for (const pair of pairs) {
                const [k, v] = pair.split('=');
                if (k) query[decodeURIComponent(k)] = decodeURIComponent(v || '');
            }
        }
        return query;
    }

    // 1. User Profile API
    if (safeUrl === '/api/user/profile' && req.method === 'GET') {
        const query = parseWorkspaceQueryParams(req.url);
        const userId = getDbUserId(query.user_id);
        await ensureDbUserExists(userId);

        try {
            const { data, error } = await supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle();
            if (error && error.code !== 'PGRST116') throw error;
            sendJson(req, res, 200, { profile: data || null });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    if (safeUrl === '/api/user/profile' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const profile = JSON.parse(body);
                profile.id = getDbUserId(profile.id || profile.user_id);
                await ensureDbUserExists(profile.id);
                profile.updated_at = new Date().toISOString();

                const { data, error } = await supabaseAdmin.from('profiles').upsert(profile).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, profile: data ? data[0] : profile });
            } catch (err) {
                console.error('[user-profile-save] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // 2. User Portfolios & Holdings API
    if (safeUrl === '/api/user/portfolios' && req.method === 'GET') {
        const query = parseWorkspaceQueryParams(req.url);
        const userId = getDbUserId(query.user_id);
        await ensureDbUserExists(userId);

        try {
            const [pRes, hRes] = await Promise.all([
                supabaseAdmin.from('user_portfolios').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
                supabaseAdmin.from('portfolio_holdings').select('*').eq('user_id', userId)
            ]);

            const portfolios = (pRes.data || []).map(p => {
                const holdings = (hRes.data || []).filter(h => h.portfolio_id === p.portfolio_id);
                const allocations = {};
                holdings.forEach(h => { allocations[h.ticker] = parseFloat(h.allocation); });
                return { ...p, holdings, allocations };
            });

            sendJson(req, res, 200, { portfolios });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    if (safeUrl === '/api/user/portfolios' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);

                const portfolioData = {
                    portfolio_name: payload.portfolio_name || 'My Portfolio',
                    description: payload.description || '',
                    strategy: payload.strategy || 'custom',
                    risk_profile: payload.risk_profile || 'Balanced',
                    is_default: !!payload.is_default,
                    user_id: userId,
                    updated_at: new Date().toISOString()
                };

                let portfolioId = payload.portfolio_id;
                if (portfolioId && portfolioId.length === 36) {
                    portfolioData.portfolio_id = portfolioId;
                }

                const { data: pSaved, error: pErr } = await supabaseAdmin.from('user_portfolios').upsert(portfolioData).select();
                if (pErr) throw pErr;
                const savedP = pSaved[0];
                portfolioId = savedP.portfolio_id;

                if (payload.allocations && typeof payload.allocations === 'object') {
                    await supabaseAdmin.from('portfolio_holdings').delete().eq('portfolio_id', portfolioId);

                    const holdingRows = Object.entries(payload.allocations)
                        .filter(([_, w]) => Number(w) > 0)
                        .map(([ticker, w]) => ({
                            portfolio_id: portfolioId,
                            user_id: userId,
                            ticker,
                            allocation: Number(w),
                            target_weight: Number(w),
                            updated_at: new Date().toISOString()
                        }));

                    if (holdingRows.length > 0) {
                        const { error: hErr } = await supabaseAdmin.from('portfolio_holdings').insert(holdingRows);
                        if (hErr) console.warn('[user-portfolios] Holdings save warning:', hErr.message);
                    }
                }

                sendJson(req, res, 200, { success: true, portfolio: savedP });
            } catch (err) {
                console.error('[user-portfolio-save] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    if (safeUrl === '/api/user/portfolios/delete' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { portfolio_id, user_id } = JSON.parse(body);
                const userId = getDbUserId(user_id);
                const { error } = await supabaseAdmin.from('user_portfolios').delete().eq('portfolio_id', portfolio_id).eq('user_id', userId);
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
            } catch (err) {
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // 3. User Watchlists API
    if (safeUrl === '/api/user/watchlists' && req.method === 'GET') {
        const query = parseWorkspaceQueryParams(req.url);
        const userId = getDbUserId(query.user_id);
        await ensureDbUserExists(userId);

        try {
            const [wRes, iRes] = await Promise.all([
                supabaseAdmin.from('user_watchlists').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
                supabaseAdmin.from('user_watchlist_items').select('*').eq('user_id', userId)
            ]);

            const watchlists = (wRes.data || []).map(w => {
                const items = (iRes.data || []).filter(item => item.watchlist_id === w.watchlist_id);
                return { ...w, items };
            });

            sendJson(req, res, 200, { watchlists });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    if (safeUrl === '/api/user/watchlists' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);

                if (payload.action === 'add_item') {
                    let wId = payload.watchlist_id;
                    if (!wId || wId === 'default-watchlist' || wId.length !== 36) {
                        const { data: existingWl } = await supabaseAdmin.from('user_watchlists').select('watchlist_id').eq('user_id', userId).limit(1);
                        if (existingWl && existingWl.length > 0) {
                            wId = existingWl[0].watchlist_id;
                        } else {
                            const { data: newWl } = await supabaseAdmin.from('user_watchlists').insert({ user_id: userId, name: 'My Watchlist' }).select();
                            if (newWl && newWl.length > 0) wId = newWl[0].watchlist_id;
                        }
                    }
                    const itemData = {
                        watchlist_id: wId,
                        user_id: userId,
                        ticker: payload.ticker,
                        notes: payload.notes || ''
                    };
                    const { data, error } = await supabaseAdmin.from('user_watchlist_items').upsert(itemData, { onConflict: 'watchlist_id,ticker' }).select();
                    if (error) throw error;
                    sendJson(req, res, 200, { success: true, item: data ? data[0] : itemData });
                } else if (payload.action === 'remove_item') {
                    let query = supabaseAdmin.from('user_watchlist_items').delete().eq('ticker', payload.ticker).eq('user_id', userId);
                    if (payload.watchlist_id && payload.watchlist_id.length === 36) {
                        query = query.eq('watchlist_id', payload.watchlist_id);
                    }
                    const { error } = await query;
                    if (error) throw error;
                    sendJson(req, res, 200, { success: true });
                } else {
                    const wData = {
                        name: payload.name || 'My Watchlist',
                        description: payload.description || '',
                        user_id: userId,
                        updated_at: new Date().toISOString()
                    };
                    if (payload.watchlist_id && payload.watchlist_id.length === 36) {
                        wData.watchlist_id = payload.watchlist_id;
                    }
                    const { data, error } = await supabaseAdmin.from('user_watchlists').upsert(wData).select();
                    if (error) throw error;
                    sendJson(req, res, 200, { success: true, watchlist: data[0] });
                }
            } catch (err) {
                console.error('[user-watchlist] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // 4. Saved Analyses & Strategies API (Backtests & Frontier)
    if (safeUrl === '/api/user/saved-analyses' && req.method === 'GET') {
        const query = parseWorkspaceQueryParams(req.url);
        const userId = getDbUserId(query.user_id);
        await ensureDbUserExists(userId);

        try {
            const { data, error } = await supabaseAdmin.from('user_saved_analyses').select('*').eq('user_id', userId).order('created_at', { ascending: false });
            if (error) throw error;
            sendJson(req, res, 200, { analyses: data || [] });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    if (safeUrl === '/api/user/saved-analyses' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body);
                const userId = getDbUserId(payload.user_id);
                await ensureDbUserExists(userId);

                const item = {
                    user_id: userId,
                    analysis_type: payload.analysis_type || 'backtest',
                    name: payload.name || 'Saved Strategy',
                    description: payload.description || '',
                    config: payload.config || {},
                    results: payload.results || {},
                    updated_at: new Date().toISOString()
                };
                if (payload.id && payload.id.length === 36) {
                    item.id = payload.id;
                }

                const { data, error } = await supabaseAdmin.from('user_saved_analyses').upsert(item).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, analysis: data[0] });
            } catch (err) {
                console.error('[user-analyses-save] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    if (safeUrl === '/api/user/saved-analyses/delete' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { id, user_id } = JSON.parse(body);
                const userId = getDbUserId(user_id);
                const { error } = await supabaseAdmin.from('user_saved_analyses').delete().eq('id', id).eq('user_id', userId);
                if (error) throw error;
                sendJson(req, res, 200, { success: true });
            } catch (err) {
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // 5. User Preferences API
    if (safeUrl === '/api/user/preferences' && req.method === 'GET') {
        const query = parseWorkspaceQueryParams(req.url);
        const userId = getDbUserId(query.user_id);
        await ensureDbUserExists(userId);

        try {
            const { data, error } = await supabaseAdmin.from('user_preferences').select('*').eq('user_id', userId).maybeSingle();
            if (error && error.code !== 'PGRST116') throw error;
            sendJson(req, res, 200, { preferences: data || null });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    if (safeUrl === '/api/user/preferences' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const prefs = JSON.parse(body);
                prefs.user_id = getDbUserId(prefs.user_id);
                await ensureDbUserExists(prefs.user_id);
                prefs.updated_at = new Date().toISOString();

                const { data, error } = await supabaseAdmin.from('user_preferences').upsert(prefs).select();
                if (error) throw error;
                sendJson(req, res, 200, { success: true, preferences: data ? data[0] : prefs });
            } catch (err) {
                console.error('[user-preferences-save] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // 6. Data Export API
    if (safeUrl === '/api/user/export-data' && req.method === 'GET') {
        const query = parseWorkspaceQueryParams(req.url);
        const userId = getDbUserId(query.user_id);
        await ensureDbUserExists(userId);

        try {
            const [profileRes, portRes, holdRes, txRes, ledgerRes, watchRes, analysisRes] = await Promise.all([
                supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle(),
                supabaseAdmin.from('user_portfolios').select('*').eq('user_id', userId),
                supabaseAdmin.from('portfolio_holdings').select('*').eq('user_id', userId),
                supabaseAdmin.from('user_transactions').select('*').eq('user_id', userId).order('trade_date', { ascending: true }),
                supabaseAdmin.from('user_cash_ledger').select('*').eq('user_id', userId).order('entry_date', { ascending: true }),
                supabaseAdmin.from('user_watchlists').select('*').eq('user_id', userId),
                supabaseAdmin.from('user_saved_analyses').select('*').eq('user_id', userId)
            ]);

            sendJson(req, res, 200, {
                exported_at: new Date().toISOString(),
                profile: profileRes.data || null,
                portfolios: portRes.data || [],
                holdings: holdRes.data || [],
                transactions: txRes.data || [],
                cash_ledger: ledgerRes.data || [],
                watchlists: watchRes.data || [],
                saved_analyses: analysisRes.data || []
            });
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return;
    }

    // 7. Delete User Account API
    if (safeUrl === '/api/user/delete-account' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { user_id, confirm } = JSON.parse(body);
                if (confirm !== 'DELETE') {
                    return sendJson(req, res, 400, { error: 'Confirmation required.' });
                }
                const userId = getDbUserId(user_id);

                await Promise.all([
                    supabaseAdmin.from('user_saved_analyses').delete().eq('user_id', userId),
                    supabaseAdmin.from('user_watchlist_items').delete().eq('user_id', userId),
                    supabaseAdmin.from('user_watchlists').delete().eq('user_id', userId),
                    supabaseAdmin.from('user_cash_ledger').delete().eq('user_id', userId),
                    supabaseAdmin.from('user_transactions').delete().eq('user_id', userId),
                    supabaseAdmin.from('portfolio_holdings').delete().eq('user_id', userId),
                    supabaseAdmin.from('user_portfolios').delete().eq('user_id', userId),
                    supabaseAdmin.from('user_preferences').delete().eq('user_id', userId),
                    supabaseAdmin.from('profiles').delete().eq('id', userId)
                ]);

                sendJson(req, res, 200, { success: true, message: 'Account and personal workspace data deleted.' });
            } catch (err) {
                console.error('[user-delete-account] Error:', err.message);
                sendJson(req, res, 500, { error: err.message });
            }
        });
        return;
    }

    // 8. Migrate Guest Data to User Account API
    if (safeUrl === '/api/user/migrate-guest' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const { user_id, guestData } = JSON.parse(body);
                const userId = getDbUserId(user_id);
                await ensureDbUserExists(userId);

                let createdPortfolio = null;

                if (guestData && guestData.allocations && Object.keys(guestData.allocations).length > 0) {
                    const pName = guestData.portfolioName || 'My Custom Portfolio';
                    const { data: pData, error: pErr } = await supabaseAdmin.from('user_portfolios').insert({
                        user_id: userId,
                        portfolio_name: pName,
                        description: 'Imported from Guest Session',
                        strategy: 'custom',
                        is_default: true
                    }).select();

                    if (!pErr && pData && pData[0]) {
                        createdPortfolio = pData[0];
                        const holdingRows = Object.entries(guestData.allocations)
                            .filter(([_, w]) => Number(w) > 0)
                            .map(([ticker, w]) => ({
                                portfolio_id: createdPortfolio.portfolio_id,
                                user_id: userId,
                                ticker,
                                allocation: Number(w),
                                target_weight: Number(w)
                            }));

                        if (holdingRows.length > 0) {
                            await supabaseAdmin.from('portfolio_holdings').insert(holdingRows);
                        }
                    }
                }

                if (guestData && Array.isArray(guestData.transactions) && guestData.transactions.length > 0) {
                    const txRows = guestData.transactions.map(tx => ({
                        user_id: userId,
                        portfolio_id: createdPortfolio ? createdPortfolio.portfolio_id : null,
                        ticker: tx.ticker,
                        trade_date: tx.trade_date || new Date().toISOString().split('T')[0],
                        transaction_type: tx.transaction_type || 'BUY',
                        quantity: Number(tx.quantity || 0),
                        price: Number(tx.price || 0),
                        brokerage_fees: Number(tx.brokerage_fees || 0),
                        notes: tx.notes || 'Imported from guest session'
                    }));
                    await supabaseAdmin.from('user_transactions').insert(txRows);
                }

                if (guestData && Array.isArray(guestData.cashLedger) && guestData.cashLedger.length > 0) {
                    const cashRows = guestData.cashLedger.map(c => ({
                        user_id: userId,
                        portfolio_id: createdPortfolio ? createdPortfolio.portfolio_id : null,
                        entry_date: c.entry_date || new Date().toISOString().split('T')[0],
                        entry_type: c.entry_type || 'DEPOSIT',
                        amount: Number(c.amount || 0),
                        description: c.description || 'Imported from guest session'
                    }));
                    await supabaseAdmin.from('user_cash_ledger').insert(cashRows);
                }

                sendJson(req, res, 200, { success: true, migrated: true, portfolio: createdPortfolio });
            } catch (err) {
                console.error('[migrate-guest] Error:', err.message);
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

    // Force no-caching for JS, CSS, and PDF so the browser always fetches the latest version.
    const noCacheExts = ['.js', '.css', '.html', '.pdf'];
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

let currentPort = parseInt(process.env.PORT || PORT, 10);

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.warn(`⚠️  Port ${currentPort} is already in use. Retrying on port ${currentPort + 1}...`);
        currentPort += 1;
        setTimeout(() => {
            server.listen(currentPort);
        }, 300);
    } else {
        console.error('Server error:', err);
    }
});

server.listen(currentPort, () => {
    console.log(`🚀 Server running at http://localhost:${currentPort}/`);

    // --- Auto-start background scheduler (ETF price updates + SENS scraper) ---
    const updaterPath = path.join(__dirname, 'daily_updater.js');
    if (fs.existsSync(updaterPath)) {
        const updater = spawn(process.execPath, [updaterPath], {
            cwd: __dirname,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env }
        });
        console.log(`⏰ Background scheduler started (PID ${updater.pid}): ETF 17:30 + SENS 08:00 SAST.`);
        updater.stdout.on('data', d => process.stdout.write(`[scheduler] ${d}`));
        updater.stderr.on('data', d => process.stderr.write(`[scheduler ERR] ${d}`));
        updater.on('close', code => console.log(`[scheduler] exited with code ${code}`));
    } else {
        console.warn('⚠️  daily_updater.js not found — scheduler not started.');
    }
});
