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
        const yRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SI=F?range=3y&interval=1d', {
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            signal: AbortSignal.timeout(8000)
        });
        if (!yRes.ok) throw new Error(`Yahoo Finance SI=F HTTP ${yRes.status}`);
        const json = await yRes.json();
        const result = json.chart.result[0];
        const meta = result.meta || {};
        const timestamps = result.timestamp || [];
        const closes = result.indicators?.quote?.[0]?.close || [];

        const allPoints = [];
        for (let i = 0; i < timestamps.length; i++) {
            if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                let rateVal = closes[i];
                if (rateVal > 75) {
                    rateVal = allPoints.length > 0 ? allPoints[allPoints.length - 1].rate : 45.0;
                }
                const dateStr = new Date(timestamps[i] * 1000).toISOString().split('T')[0];
                allPoints.push({ date: dateStr, rate: parseFloat(rateVal.toFixed(2)) });
            }
        }
        if (allPoints.length === 0) throw new Error("No Silver price history points");

        const spotRate = parseFloat((meta.regularMarketPrice || allPoints[allPoints.length - 1].rate).toFixed(2));
        const lastDate = meta.regularMarketTime
            ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
            : allPoints[allPoints.length - 1].date;

        const newest = spotRate;
        allPoints[allPoints.length - 1] = { date: lastDate, rate: spotRate };

        const history3y = allPoints.slice(-750);
        const history12m = allPoints.slice(-250);

        const oldest12m = history12m[0].rate;
        const delta12m = newest - oldest12m;
        const pctChange12m = (delta12m / oldest12m) * 100;

        const oldest3y = history3y[0].rate;
        const delta3y = newest - oldest3y;
        const pctChange3y = (delta3y / oldest3y) * 100;

        const resData = {
            currency: 'XAG',
            baseCurrency: 'USD',
            rate: newest,
            lastDate,
            trend: { delta: parseFloat(delta12m.toFixed(2)), pctChange: parseFloat(pctChange12m.toFixed(2)) },
            trend3y: { delta: parseFloat(delta3y.toFixed(2)), pctChange: parseFloat(pctChange3y.toFixed(2)) },
            history12m,
            history3y,
            source: 'Market:SI=F'
        };
        cache = resData;
        cacheAt = now;
        sendJson(req, res, 200, resData);
    } catch (err) {
        console.warn('[api/silver-price] Using fallback:', err.message);
        const fallbackHistory3y = [
            { date: "2023-11-03", rate: 22.80 },
            { date: "2024-05-15", rate: 29.50 },
            { date: "2024-11-03", rate: 32.50 },
            { date: "2025-05-01", rate: 38.80 },
            { date: "2025-11-03", rate: 47.89 },
            { date: "2026-05-01", rate: 58.60 },
            { date: "2026-11-03", rate: 49.88 }
        ];
        sendJson(req, res, 200, {
            currency: 'XAG',
            baseCurrency: 'USD',
            rate: 49.88,
            lastDate: '2026-11-03',
            trend: { delta: 1.99, pctChange: 4.16 },
            trend3y: { delta: 27.08, pctChange: 118.77 },
            history12m: fallbackHistory3y.slice(-3),
            history3y: fallbackHistory3y,
            source: 'fallback'
        });
    }
};
