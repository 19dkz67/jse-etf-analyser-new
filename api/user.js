const path = require('path');
const { supabaseAdmin, setCors, sendJson } = require('./_lib/supabase');
const { handleWorkspaceRoutes } = require('../server/routes/workspace');
const { handleAlertsRoutes } = require('../server/routes/alerts');

const ROOT_DIR = path.resolve(__dirname, '..');

function reconstructSafeUrl(req) {
    const urlObj = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    const prefix = req.query?.__prefix ?? urlObj.searchParams.get('__prefix') ?? 'user';
    const rawPath = req.query?.__path ?? urlObj.searchParams.get('__path');
    if (rawPath !== undefined && rawPath !== null && String(rawPath).length > 0) {
        const suffix = Array.isArray(rawPath)
            ? rawPath.join('/')
            : String(rawPath).replace(/^\/+/, '');
        return `/api/${prefix}/${suffix}`;
    }
    return urlObj.pathname;
}

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const safeUrl = reconstructSafeUrl(req);
    const routeCtx = { supabaseAdmin, rootDir: ROOT_DIR };

    try {
        if (await handleWorkspaceRoutes(req, res, safeUrl, routeCtx)) return;
        if (await handleAlertsRoutes(req, res, safeUrl, routeCtx)) return;
        sendJson(req, res, 404, { error: `Endpoint ${safeUrl} not found` });
    } catch (err) {
        console.error(`[api/user] Unhandled error on ${safeUrl}:`, err.message);
        sendJson(req, res, err.statusCode || 500, { error: err.message || 'Internal server error' });
    }
};
