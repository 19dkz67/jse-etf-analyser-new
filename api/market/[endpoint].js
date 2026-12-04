const { setCors, sendJson } = require('../_lib/supabase');

const HANDLERS = {
    'exchange-rate': require('../_handlers/exchange-rate'),
    'eurusd-price': require('../_handlers/eurusd-price'),
    'gold-price': require('../_handlers/gold-price'),
    'silver-price': require('../_handlers/silver-price'),
    'index-data': require('../_handlers/index-data'),
    'sa-cpi': require('../_handlers/sa-cpi'),
    'sarb-cycle': require('../_handlers/sarb-cycle')
};

function resolveEndpoint(req) {
    const fromQuery = req.query && req.query.endpoint;
    if (fromQuery) {
        return Array.isArray(fromQuery) ? String(fromQuery[0]) : String(fromQuery);
    }
    try {
        const pathname = new URL(req.url, `http://${req.headers?.host || 'localhost'}`).pathname;
        const segments = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
        return segments[segments.length - 1] || '';
    } catch (_) {
        return '';
    }
}

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const endpoint = resolveEndpoint(req).toLowerCase();
    const handler = HANDLERS[endpoint];
    if (!handler) {
        sendJson(req, res, 404, {
            error: `Market endpoint /api/market/${endpoint} not found`,
            available: Object.keys(HANDLERS)
        });
        return;
    }

    return handler(req, res);
};
