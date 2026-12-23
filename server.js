/**
 * server.js
 * Thin HTTP entry point for the JSE ETF Analyzer platform.
 * Delegates all domain endpoints to modular routers under ./server/routes/.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawn } = require('child_process');
const { createClient } = require('@supabase/supabase-js');

const { handleInstitutionalRoutes } = require('./server/routes/institutional');
const { handleQuantRoutes } = require('./server/routes/quant');
const { handleMarketDataRoutes, refreshAllYahooData, setEtfsDataProvider } = require('./server/routes/marketData');
const { handleJseAiMarketRoutes } = require('./server/routes/jseAiMarket');
const { handleEtfScannerRoutes } = require('./server/routes/etfScanner');
const { handleResearchDeskRoutes } = require('./server/routes/researchDesk');
const { handleAiRoutes } = require('./server/routes/ai');
const { handleEtfProxyRoutes } = require('./server/routes/etfProxy');
const { handleTrackerRoutes } = require('./server/routes/tracker');
const { handleWorkspaceRoutes } = require('./server/routes/workspace');
const { handlePayFastRoutes } = require('./server/routes/payfast');
const { handleSecurityRoutes } = require('./server/routes/security');
const { handleAlertsRoutes } = require('./server/routes/alerts');
const { checkRateLimit, classifyRouteRateLimit, getSecurityHeaders } = require('./server/lib/enterpriseSecurity');
const { proxyToFastApi, serveStaticAsset } = require('./server/routes/static');
const { mergeActiveJseCatalog, ensureFreshJseCatalog } = require('./server/lib/jseEtfCatalogSync');

require('dotenv').config();

const PORT = 8080;
const SUPABASE_URL = process.env.SUPABASE_URL || "https://swkwxeobnxgfhmvjwcmm.supabase.co";
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InN3a3d4ZW9ibnhnZmhtdmp3Y21tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk3MTM4MTYsImV4cCI6MjA5NTI4OTgxNn0.J5g7zu_gm7QNcWuoWw3KTzR9rLKEAdgnozQT0mz1rlU";
const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

// Central Quantitative Model Registry Loader (Spec §79, §111)
let quantEngine = null;
import('./js/quant/index.js').then(mod => {
    quantEngine = mod.quantRegistry;
    console.log(`[quant-engine] Successfully loaded ${quantEngine.listModels().length} quantitative models into server.`);
}).catch(err => {
    console.warn('[quant-engine] Notice loading ES module quant engine:', err.message);
});

let cachedEtfs = null;
function getEtfsData() {
    if (cachedEtfs && cachedEtfs.length > 0) return cachedEtfs;
    try {
        const code = fs.readFileSync(path.join(__dirname, 'data.js'), 'utf8');
        const sandboxWindow = {};
        const sandbox = {
            window: sandboxWindow,
            get etfs() { return sandboxWindow.etfs; },
            set etfs(val) { sandboxWindow.etfs = val; },
            get portfolios() { return sandboxWindow.portfolios; },
            set portfolios(val) { sandboxWindow.portfolios = val; },
            console: { log: () => {}, warn: () => {}, error: () => {} },
            Math, Date, Array, Object, Number, String, parseFloat, parseInt, isNaN,
            module: { exports: {} }
        };
        sandbox.global = sandbox;
        sandbox.globalThis = sandbox;
        vm.runInNewContext(code, sandbox);
        const baseEtfs = sandboxWindow.etfs || sandbox.module?.exports?.etfs || [];
        cachedEtfs = mergeActiveJseCatalog(baseEtfs);
        console.log(`[server] Loaded ${cachedEtfs.length} active JSE ETFs (data.js + live catalog sync).`);
        return cachedEtfs;
    } catch (e) {
        console.error('[server] Failed to load ETF universe from data.js:', e.message);
        return [];
    }
}
setEtfsDataProvider(getEtfsData);

const routeCtx = {
    supabaseAdmin,
    rootDir: __dirname,
    getEtfsData,
    invalidateEtfsCache: () => { cachedEtfs = null; },
    getQuantEngine: () => quantEngine,
    setQuantEngine: (eng) => { quantEngine = eng; }
};

const server = http.createServer(async (req, res) => {
    console.log(`[server] Incoming Request: ${req.method} ${req.url}`);
    const safeUrl = req.url.split('?')[0];

    // Global CORS preflight handler (no browser AI key transit headers)
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            ...getSecurityHeaders(req),
            'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, X-CSRF-Token, X-Session-Id'
        });
        res.end();
        return;
    }

    // Global API sliding-window rate limiter
    const rateClass = classifyRouteRateLimit(safeUrl);
    if (rateClass) {
        const rl = checkRateLimit(req, rateClass);
        res.setHeader('X-RateLimit-Limit', String(rl.limit));
        res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
        if (!rl.allowed) {
            res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': String(rl.retryAfterSec), ...getSecurityHeaders(req) });
            res.end(JSON.stringify({ error: 'Too many requests. Please slow down.', retryAfterSec: rl.retryAfterSec }));
            return;
        }
    }

    // Modular API Routers
    if (await handleSecurityRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleInstitutionalRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleQuantRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleJseAiMarketRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleEtfScannerRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleResearchDeskRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleMarketDataRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleAiRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleEtfProxyRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleTrackerRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleWorkspaceRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handleAlertsRoutes(req, res, safeUrl, routeCtx)) return;
    if (await handlePayFastRoutes(req, res, safeUrl, routeCtx)) return;

    // FastAPI Gateway Proxy (/api/purchase*, /api/sens*)
    if (proxyToFastApi(req, res, safeUrl)) return;

    // Allowlisted Static File Server & Unified SPA Shell (app.html)
    serveStaticAsset(req, res, safeUrl, __dirname);
});

let currentPort = parseInt(process.env.PORT || PORT, 10);

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.warn(`⚠️  Port ${currentPort} is already in use. Retrying on port ${currentPort + 1}...`);
        currentPort += 1;
        setTimeout(() => server.listen(currentPort), 300);
    } else {
        console.error('Server error:', err);
    }
});

server.listen(currentPort, () => {
    console.log(`🚀 Server running at http://localhost:${currentPort}/`);

    // Auto-start background scheduler (ETF price updates + SENS scraper)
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

    // Auto-start FastAPI Purchase Authorisation & SENS Graph Gateway
    const fastApiPort = String(process.env.FASTAPI_PORT || '8005');
    const fastApiPath = path.join(__dirname, 'fastapi_app.py');
    if (fs.existsSync(fastApiPath)) {
        const fastApiProcess = spawn('python', ['fastapi_app.py'], {
            cwd: __dirname,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, PYTHONUNBUFFERED: '1', FASTAPI_PORT: fastApiPort }
        });
        console.log(`💳 FastAPI Purchase Authorisation & SENS Graph Gateway started (PID ${fastApiProcess.pid}) on http://127.0.0.1:${fastApiPort}`);
        fastApiProcess.stdout.on('data', d => process.stdout.write(`[fastapi] ${d}`));
        fastApiProcess.stderr.on('data', d => process.stderr.write(`[fastapi ERR] ${d}`));
        fastApiProcess.on('close', code => console.log(`[fastapi] exited with code ${code}`));
    }

    // Auto-refresh JSE ETF catalog listings & Yahoo Finance ~15m delayed live ETF prices
    setTimeout(() => {
        ensureFreshJseCatalog({ supabaseAdmin, existingEtfs: getEtfsData(), maxAgeHours: 24 })
            .then(r => { if (r && r.success) cachedEtfs = null; })
            .catch(e => console.warn('[jse-catalog] Startup sync notice:', e.message))
            .finally(() => refreshAllYahooData().catch(e => console.warn('[yahoo-market] Initial refresh notice:', e.message)));
    }, 1500);
    setInterval(() => {
        const nowSast = new Date(new Date().toLocaleString('en-US', { timeZone: 'Africa/Johannesburg' }));
        const day = nowSast.getDay();
        const mins = nowSast.getHours() * 60 + nowSast.getMinutes();
        // JSE trading session + post-close settle: Mon–Fri 08:45–17:45 SAST
        if (day >= 1 && day <= 5 && mins >= 525 && mins <= 1065) {
            refreshAllYahooData().catch(e => console.warn('[yahoo-market] 15m live refresh notice:', e.message));
        }
    }, 15 * 60 * 1000);
});
