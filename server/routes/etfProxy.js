/**
 * server/routes/etfProxy.js
 * Server-side Supabase ETF, Holdings, and Price History proxy routes:
 * - GET  /api/etfs
 * - GET  /api/etf-holdings
 * - POST /api/price-history
 */

const path = require('path');
const { sendJson, readJsonBody } = require('../lib/http');
const {
    syncJseEtfCatalog,
    mergeActiveJseCatalog,
    getCatalogStatus
} = require('../lib/jseEtfCatalogSync');

const _priceHistoryCache = new Map();
const PRICE_CACHE_TTL_MS = 15 * 60 * 1000;

async function handleEtfProxyRoutes(req, res, safeUrl, ctx) {
    const { supabaseAdmin, rootDir } = ctx;
    const baseDir = rootDir || path.resolve(__dirname, '../..');

    // GET /api/etfs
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

            // Fallback enrichment for canonical yields if missing or zero
            try {
                const dataMod = require(path.join(baseDir, 'data.js'));
                if (dataMod && dataMod.etfs) {
                    const catalogMap = {};
                    dataMod.etfs.forEach(e => { if (e && e.ticker) catalogMap[e.ticker] = e; });
                    allEtfs.forEach(etf => {
                        const local = catalogMap[etf.ticker];
                        if (local) {
                            const curY = parseFloat(etf.yield);
                            if ((!curY || curY === 0 || isNaN(curY)) && local.yield && parseFloat(local.yield) > 0) {
                                etf.yield = parseFloat(local.yield);
                            }
                            if (etf.dividend_yield === undefined || etf.dividend_yield === null || parseFloat(etf.dividend_yield) === 0) {
                                etf.dividend_yield = etf.yield;
                            }
                        }
                    });
                }
            } catch (cErr) {
                console.warn('[server-etfs] Catalog yield enrichment notice:', cErr.message);
            }

            const includeInactive = req.url.includes('include_delisted=true') || req.url.includes('include_inactive=true');
            const finalCatalog = mergeActiveJseCatalog(allEtfs, { includeInactive });
            sendJson(req, res, 200, finalCatalog);
        } catch (err) {
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    // GET /api/etf-catalog/status
    if (safeUrl === '/api/etf-catalog/status' && req.method === 'GET') {
        sendJson(req, res, 200, getCatalogStatus());
        return true;
    }

    // POST /api/etf-catalog/sync
    if (safeUrl === '/api/etf-catalog/sync' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req).catch(() => ({}));
            const baseEtfs = typeof ctx.getEtfsData === 'function' ? ctx.getEtfsData() : [];
            const result = await syncJseEtfCatalog({
                supabaseAdmin,
                existingEtfs: baseEtfs,
                force: body.force !== false,
                verifyYahoo: body.verifyYahoo !== false
            });
            if (typeof ctx.invalidateEtfsCache === 'function') {
                ctx.invalidateEtfsCache();
            }
            sendJson(req, res, 200, { ...result, status: getCatalogStatus() });
        } catch (err) {
            sendJson(req, res, 500, { success: false, error: err.message });
        }
        return true;
    }

    // GET /api/etf-holdings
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
        return true;
    }

    // POST /api/price-history
    if (safeUrl === '/api/price-history' && req.method === 'POST') {
        try {
            const { tickers, all } = await readJsonBody(req);
            const cutoffDate = new Date();
            cutoffDate.setFullYear(cutoffDate.getFullYear() - 5);
            const cutoffStr = cutoffDate.toISOString().split('T')[0];

            if (all || !tickers || tickers.length === 0 || (Array.isArray(tickers) && tickers.includes('*'))) {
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
                return true;
            }

            const now = Date.now();
            const tickerPromises = tickers.map(async ticker => {
                const cleanTicker = (ticker || '').trim().toUpperCase();
                const cached = _priceHistoryCache.get(cleanTicker);
                if (cached && (now - cached.timestamp < PRICE_CACHE_TTL_MS)) {
                    return cached.data;
                }
                try {
                    const queryRes = await supabaseAdmin
                        .from('etf_price_history')
                        .select('etf_ticker, trading_date, close_price')
                        .eq('etf_ticker', cleanTicker)
                        .order('trading_date', { ascending: false })
                        .limit(1260);
                    if (queryRes.error) throw queryRes.error;
                    const rows = (queryRes.data || []).reverse();
                    _priceHistoryCache.set(cleanTicker, { data: rows, timestamp: now });
                    return rows;
                } catch (fetchErr) {
                    console.warn(`[proxy] Error fetching prices for ${cleanTicker}:`, fetchErr.message);
                    if (cached) return cached.data;
                    return [];
                }
            });

            const tickerResults = await Promise.all(tickerPromises);
            let allRows = [];
            for (const tRows of tickerResults) {
                if (tRows && tRows.length > 0) {
                    allRows = allRows.concat(tRows);
                }
            }
            console.log(`[proxy] Parallel fetched ${allRows.length} price history rows for ${tickers.length} requested tickers from Supabase database.`);
            sendJson(req, res, 200, allRows);
        } catch (err) {
            console.error('[proxy] Price History Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    return false;
}

function clearPriceHistoryCache() {
    _priceHistoryCache.clear();
}

module.exports = {
    handleEtfProxyRoutes,
    clearPriceHistoryCache
};
