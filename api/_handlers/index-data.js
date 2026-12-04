const { setCors, sendJson } = require('../_lib/supabase');

let cache = {};
let cacheAt = {};

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const indexKey = (parsedUrl.searchParams.get('index') || 'JSE40').toUpperCase();
    const now = Date.now();

    if (cache[indexKey] && (now - (cacheAt[indexKey] || 0)) < 12 * 60 * 60 * 1000) {
        sendJson(req, res, 200, cache[indexKey]);
        return;
    }

    try {
        let fredSeries = '';
        let yahooSymbol = '';
        let fallbackName = '';
        let endVal = 85000;

        if (indexKey === 'NASDAQ') {
            fredSeries = 'NASDAQCOM';
            yahooSymbol = '^IXIC';
            fallbackName = 'Nasdaq Composite';
            endVal = 19850.50;
        } else if (indexKey === 'DOW') {
            fredSeries = 'DJIA';
            yahooSymbol = '^DJI';
            fallbackName = 'Dow Jones Industrial';
            endVal = 42800.20;
        } else {
            // JSE40
            yahooSymbol = '^J200.JO';
            fallbackName = 'FTSE/JSE Top 40 Index';
            endVal = 86240.50;
        }

        if (fredSeries) {
            const fredUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${fredSeries}`;
            const fredRes = await fetch(fredUrl, { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) });
            if (fredRes.ok) {
                const csv = await fredRes.text();
                const lines = csv.split('\n').slice(1).filter(l => l.trim());
                const history = [];
                for (const line of lines) {
                    const [d, valStr] = line.split(',');
                    const v = parseFloat(valStr?.trim());
                    if (d && !isNaN(v)) {
                        history.push({ date: d.trim(), rate: parseFloat(v.toFixed(2)) });
                    }
                }
                if (history.length > 0) {
                    const newest = history[history.length - 1].rate;
                    const oldest1y = history[Math.max(0, history.length - 250)].rate;
                    const delta1y = newest - oldest1y;
                    const pctChange1y = (delta1y / oldest1y) * 100;
                    const payload = {
                        indexKey,
                        name: fallbackName,
                        symbol: yahooSymbol,
                        rate: newest,
                        lastDate: history[history.length - 1].date,
                        trend: { delta: parseFloat(delta1y.toFixed(2)), pctChange: parseFloat(pctChange1y.toFixed(2)) },
                        history12m: history.slice(-250),
                        history3y: history.slice(-750),
                        source: `FRED:${fredSeries}`
                    };
                    cache[indexKey] = payload;
                    cacheAt[indexKey] = now;
                    sendJson(req, res, 200, payload);
                    return;
                }
            }
        }

        // Fallback synthetic data
        const payload = {
            indexKey,
            name: fallbackName,
            symbol: yahooSymbol,
            rate: endVal,
            lastDate: '2026-08-07',
            trend: { delta: 1250.00, pctChange: 5.2 },
            source: 'fallback'
        };
        sendJson(req, res, 200, payload);
    } catch (err) {
        console.warn('[api/index-data] Using fallback:', err.message);
        sendJson(req, res, 200, { indexKey, rate: 85000, source: 'fallback' });
    }
};
