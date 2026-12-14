const path = require('path');
const { supabaseAdmin, setCors, sendJson } = require('./_lib/supabase');
const { handlePayFastRoutes } = require('../server/routes/payfast');

const ROOT_DIR = path.resolve(__dirname, '..');

function reconstructSafeUrl(req) {
    const urlObj = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    const prefix = (req.query?.__prefix || urlObj.searchParams.get('__prefix') || 'payfast').toString().replace(/^\/+|\/+$/g, '');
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
        if (await handlePayFastRoutes(req, res, safeUrl, routeCtx)) return;
        sendJson(req, res, 404, { error: `PayFast endpoint ${safeUrl} not found` });
    } catch (err) {
        console.error(`[api/payfast] Unhandled error on ${safeUrl}:`, err.message);
        sendJson(req, res, err.statusCode || 500, { error: err.message || 'Internal server error' });
    }
};
