const { setCors, sendJson } = require('./_lib/supabase');

let cache = null;
let cacheAt = 0;

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const now = Date.now();
    if (cache && (now - cacheAt) < 24 * 60 * 60 * 1000) {
        sendJson(req, res, 200, cache);
        return;
    }

    try {
        const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SI=F?range=1y&interval=1d', {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            signal: AbortSignal.timeout(8000)
        });
        if (!yRes.ok) throw new Error(`Yahoo Finance SI=F HTTP ${yRes.status}`);
        const json = await yRes.json();
        const result = json.chart.result[0];
        const timestamps = result.timestamp;
        const closes = result.indicators.quote[0].close;

        const history12m = [];
        for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                history12m.push({ date: dateStr, rate: parseFloat(closes[i].toFixed(2)) });
            }
        }

        const newest = history12m[history12m.length - 1].rate;
        const oldest = history12m[0].rate;
        const delta = newest - oldest;
        const pctChange = (delta / oldest) * 100;

        const resData = {
            currency: 'XAG',
            baseCurrency: 'USD',
            rate: newest,
            lastDate: history12m[history12m.length - 1].date,
            trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
            history12m,
            source: 'Market:SI=F'
        };
        cache = resData;
        cacheAt = now;
        sendJson(req, res, 200, resData);
    } catch (err) {
        console.warn('[api/silver-price] Using fallback:', err.message);
        sendJson(req, res, 200, {
            currency: 'XAG',
            baseCurrency: 'USD',
            rate: 37.85,
            lastDate: '2026-08-07',
            source: 'fallback'
        });
    }
};
