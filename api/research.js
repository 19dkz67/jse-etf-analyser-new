const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { supabaseAdmin, setCors, sendJson } = require('./_lib/supabase');
const { handleResearchDeskRoutes } = require('../server/routes/researchDesk');
const { handleEtfScannerRoutes } = require('../server/routes/etfScanner');
const { handleJseAiMarketRoutes } = require('../server/routes/jseAiMarket');
const { handleAiRoutes } = require('../server/routes/ai');
const { setEtfsDataProvider } = require('../server/routes/marketData');

const ROOT_DIR = path.resolve(__dirname, '..');
let cachedEtfs = null;

function loadEtfsFromDataJs() {
    if (cachedEtfs && cachedEtfs.length > 0) return cachedEtfs;
    try {
        const dataPath = path.join(ROOT_DIR, 'data.js');
        if (!fs.existsSync(dataPath)) return [];
        const code = fs.readFileSync(dataPath, 'utf8');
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
        const list = sandboxWindow.etfs || sandbox.module?.exports?.etfs || [];
        if (Array.isArray(list) && list.length > 0) {
            cachedEtfs = list;
        }
        return cachedEtfs || [];
    } catch (e) {
        console.warn('[api/research] Failed to load data.js:', e.message);
        return [];
    }
}

async function ensureEtfsLoaded() {
    const local = loadEtfsFromDataJs();
    if (local.length > 0) return local;
    try {
        const { data, error } = await supabaseAdmin.from('etfs').select('*');
        if (!error && Array.isArray(data) && data.length > 0) {
            cachedEtfs = data;
            return cachedEtfs;
        }
    } catch (e) {
        console.warn('[api/research] Supabase ETF fallback failed:', e.message);
    }
    return [];
}

function getEtfsData() {
    return cachedEtfs || loadEtfsFromDataJs();
}

setEtfsDataProvider(getEtfsData);

function reconstructSafeUrl(req) {
    const urlObj = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    const prefix = (req.query?.__prefix || urlObj.searchParams.get('__prefix') || '').toString().replace(/^\/+|\/+$/g, '');
    const rawPath = req.query?.__path ?? urlObj.searchParams.get('__path');

    if (prefix) {
        const suffix = Array.isArray(rawPath)
            ? rawPath.join('/')
            : String(rawPath || '').replace(/^\/+/, '');
        return suffix ? `/api/${prefix}/${suffix}` : `/api/${prefix}`;
    }

    return urlObj.pathname;
}

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    await ensureEtfsLoaded();

    const safeUrl = reconstructSafeUrl(req);
    const routeCtx = {
        supabaseAdmin,
        rootDir: ROOT_DIR,
        getEtfsData
    };

    try {
        if (await handleResearchDeskRoutes(req, res, safeUrl, routeCtx)) return;
        if (await handleEtfScannerRoutes(req, res, safeUrl, routeCtx)) return;
        if (await handleJseAiMarketRoutes(req, res, safeUrl, routeCtx)) return;
        if (await handleAiRoutes(req, res, safeUrl, routeCtx)) return;

        sendJson(req, res, 404, { error: `Endpoint ${safeUrl} not found` });
    } catch (err) {
        console.error(`[api/research] Unhandled error on ${safeUrl}:`, err.message);
        sendJson(req, res, err.statusCode || 500, { error: err.message || 'Internal server error' });
    }
};
