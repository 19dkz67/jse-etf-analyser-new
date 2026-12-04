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
        const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/GC=F?range=1y&interval=1d', {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            signal: AbortSignal.timeout(8000)
        });
        if (!yRes.ok) throw new Error(`Yahoo Finance GC=F HTTP ${yRes.status}`);
        const json = await yRes.json();
        const result = json.chart.result[0];
        const meta = result.meta || {};
        const timestamps = result.timestamp || [];
        const closes = result.indicators?.quote?.[0]?.close || [];

        const history12m = [];
        for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                history12m.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
            }
        }
        if (history12m.length === 0) throw new Error("No Gold price history points");

        const spotRate = parseFloat((meta.regularMarketPrice || history12m[history12m.length - 1].rate).toFixed(2));
        const lastDate = meta.regularMarketTime
            ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
            : history12m[history12m.length - 1].date;

        const newest = spotRate;
        history12m[history12m.length - 1] = { date: lastDate, rate: spotRate };
        const oldest = history12m[0].rate;
        const delta = newest - oldest;
        const pctChange = (delta / oldest) * 100;

        const resData = {
            currency: 'XAU',
            baseCurrency: 'USD',
            rate: newest,
            lastDate,
            trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
            history12m,
            source: 'Market:GC=F'
        };
        cache = resData;
        cacheAt = now;
        sendJson(req, res, 200, resData);
    } catch (err) {
        console.warn('[api/gold-price] Using fallback:', err.message);
        sendJson(req, res, 200, {
            currency: 'XAU',
            baseCurrency: 'USD',
            rate: 4209.20,
            lastDate: '2026-10-02',
            trend: { delta: 1508.70, pctChange: 55.87 },
            history12m: [
                { date: "2025-10-02", rate: 2700.50 },
                { date: "2026-01-15", rate: 3050.00 },
                { date: "2026-05-01", rate: 3450.00 },
                { date: "2026-08-01", rate: 3890.00 },
                { date: "2026-10-02", rate: 4209.20 }
            ],
            source: 'fallback'
        });
    }
};
