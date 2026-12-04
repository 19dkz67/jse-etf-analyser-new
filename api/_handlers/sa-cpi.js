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
    if (cache && (now - cacheAt) < 24 * 60 * 60 * 1000) {
        sendJson(req, res, 200, cache);
        return;
    }

    try {
        const cpiUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPALTT01ZAM659N';
        const cpiRes = await fetch(cpiUrl, {
            headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
            signal: AbortSignal.timeout(8000)
        });
        if (!cpiRes.ok) throw new Error(`FRED HTTP ${cpiRes.status}`);
        const csv = await cpiRes.text();
        const lines = csv.split('\n').slice(1).filter(l => l.trim());
        const rates = lines.map(l => {
            const parts = l.split(',');
            if (parts.length < 2) return null;
            const val = parseFloat(parts[1].trim());
            return { date: parts[0].trim(), rate: val };
        }).filter(r => r !== null && !isNaN(r.rate));

        const recent = rates.slice(-3);
        const oldest = recent[0]?.rate ?? 3.5;
        const newest = recent[recent.length - 1]?.rate ?? 3.08;
        const delta = newest - oldest;
        const pctChange = (delta / oldest) * 100;

        let cpiCycle, cpiCycleName;
        if (pctChange > 5.0 || newest > 5.0) {
            cpiCycle = 1; cpiCycleName = 'Elevated';
        } else if (pctChange < -5.0 || newest < 3.5) {
            cpiCycle = -1; cpiCycleName = 'Moderating';
        } else {
            cpiCycle = 0; cpiCycleName = 'Stable';
        }

        const recent13 = rates.slice(-13);
        const history12m = recent13.map(r => ({
            date: r.date,
            rate: parseFloat(r.rate.toFixed(2))
        }));

        const result = {
            cpiRate: parseFloat(newest.toFixed(2)),
            cpiCycle,
            cpiCycleName,
            lastDate: recent[recent.length - 1]?.date,
            trend: { delta: parseFloat(delta.toFixed(2)), pctChange: parseFloat(pctChange.toFixed(2)) },
            history12m,
            source: 'FRED:CPALTT01ZAM659N'
        };
        cache = result;
        cacheAt = now;
        sendJson(req, res, 200, result);
    } catch (err) {
        console.warn('[api/sa-cpi] Using fallback:', err.message);
        sendJson(req, res, 200, {
            cpiRate: 4.40,
            cpiCycle: 0,
            cpiCycleName: 'Stable',
            lastDate: '2026-06-01',
            source: 'fallback'
        });
    }
};
