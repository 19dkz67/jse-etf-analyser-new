const { setCors, sendJson } = require('../_lib/supabase');

let cache = null;
let cacheAt = 0;

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const now = Date.now();
    const CACHE_TTL = 60 * 60 * 1000; // 1 hour
    if (cache && (now - cacheAt) < CACHE_TTL) {
        sendJson(req, res, 200, cache);
        return;
    }

    try {
        const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/EURUSD%3DX?range=1y&interval=1d', {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            signal: AbortSignal.timeout(8000)
        });
        if (!yRes.ok) throw new Error(`Yahoo Finance EURUSD=X HTTP ${yRes.status}`);
        const json = await yRes.json();
        const result = json.chart.result[0];
        const meta = result.meta || {};
        const timestamps = result.timestamp || [];
        const closes = result.indicators?.quote?.[0]?.close || [];

        const history12m = [];
        for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                history12m.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(4)) });
            }
        }
        if (history12m.length === 0) throw new Error('No EUR/USD price points');

        const spotRate = parseFloat((meta.regularMarketPrice || history12m[history12m.length - 1].rate).toFixed(4));
        const lastDate = meta.regularMarketTime
            ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
            : history12m[history12m.length - 1].date;

        const oldest = history12m[0]?.rate ?? 1.08;
        const delta = spotRate - oldest;
        const pctChange = (delta / oldest) * 100;
        history12m[history12m.length - 1] = { date: lastDate, rate: spotRate };

        const resData = {
            currency: 'EUR',
            baseCurrency: 'USD',
            pair: 'EUR/USD',
            rate: spotRate,
            lastDate,
            trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
            history12m,
            source: 'Yahoo:EURUSD=X'
        };
        cache = resData;
        cacheAt = now;
        sendJson(req, res, 200, resData);
    } catch (err) {
        console.warn('[api/eurusd-price] Using fallback:', err.message);
        sendJson(req, res, 200, {
            currency: 'EUR',
            baseCurrency: 'USD',
            pair: 'EUR/USD',
            rate: 1.1280,
            lastDate: new Date().toISOString().split('T')[0],
            trend: { delta: 0.0420, pctChange: 3.87 },
            history12m: [
                { date: "2025-10-02", rate: 1.0860 },
                { date: "2026-01-15", rate: 1.1020 },
                { date: "2026-05-15", rate: 1.1150 },
                { date: new Date().toISOString().split('T')[0], rate: 1.1280 }
            ],
            source: 'fallback'
        });
    }
};
