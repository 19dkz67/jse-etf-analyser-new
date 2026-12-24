const path = require('path');
const { supabaseAdmin, setCors, sendJson } = require('./_lib/supabase');
const {
    getHoldingsStatus,
    fetchFreshHoldings,
    refreshEtfHoldings
} = require('../server/lib/etfHoldingsSync');

const ROOT_DIR = path.resolve(__dirname, '..');

function getSubPath(req) {
    const urlObj = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
    const rawPath = req.query?.__path ?? urlObj.searchParams.get('__path');
    if (rawPath !== undefined && rawPath !== null && String(rawPath).length > 0) {
        return Array.isArray(rawPath) ? rawPath.join('/') : String(rawPath).replace(/^\/+/, '');
    }
    const clean = urlObj.pathname.replace(/^\/api\/etf-holdings\/?/, '');
    return clean;
}

function attachMetaHeaders(res, meta) {
    if (!meta) return;
    if (meta.lastUpdatedAt) res.setHeader('X-Holdings-Last-Updated', meta.lastUpdatedAt);
    if (meta.lastUpdatedDate) res.setHeader('X-Holdings-Last-Updated-Date', meta.lastUpdatedDate);
    if (meta.holdingsAsOfDate) res.setHeader('X-Holdings-As-Of', meta.holdingsAsOfDate);
}

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const subPath = getSubPath(req);

    try {
        if (subPath === 'status' && req.method === 'GET') {
            sendJson(req, res, 200, getHoldingsStatus(ROOT_DIR));
            return;
        }

        if ((subPath === 'refresh' || subPath === '') && req.method === 'POST') {
            const result = await refreshEtfHoldings({
                supabaseAdmin,
                baseDir: ROOT_DIR,
                trigger: (req.body && req.body.trigger) || 'manual'
            });
            attachMetaHeaders(res, result.meta);
            sendJson(req, res, 200, {
                success: true,
                holdings: result.holdings,
                meta: result.meta
            });
            return;
        }

        const urlStr = String(req.url || '');
        const force = urlStr.includes('refresh=1') || urlStr.includes('refresh=true');
        const includeMeta = urlStr.includes('include_meta=1') || urlStr.includes('include_meta=true');

        const { holdings, meta } = await fetchFreshHoldings({
            supabaseAdmin,
            baseDir: ROOT_DIR,
            force,
            trigger: force ? 'manual' : 'fetch'
        });
        attachMetaHeaders(res, meta);

        if (includeMeta) {
            sendJson(req, res, 200, { holdings, meta });
        } else {
            sendJson(req, res, 200, holdings);
        }
    } catch (err) {
        console.error('[api/etf-holdings] Error:', err.message);
        sendJson(req, res, 500, { error: err.message });
    }
};
