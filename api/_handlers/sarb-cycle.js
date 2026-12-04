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
        const fredUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=IR3TIB01ZAM156N';
        const fredRes = await fetch(fredUrl, {
            headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' },
            signal: AbortSignal.timeout(8000)
        });
        if (!fredRes.ok) throw new Error(`FRED HTTP ${fredRes.status}`);
        const csv = await fredRes.text();
        const lines = csv.split('\n').slice(1).filter(l => l.trim());
        const rates = lines.map(l => {
            const parts = l.split(',');
            if (parts.length < 2) return null;
            const rateVal = parseFloat(parts[1].trim());
            return { date: parts[0].trim(), rate: rateVal };
        }).filter(r => r !== null && !isNaN(r.rate));

        const recent = rates.slice(-6);
        const oldest = recent[0]?.rate ?? 0;
        const newest = recent[recent.length - 1]?.rate ?? 0;
        const delta = newest - oldest;

        let cycle;
        if (delta < -0.25) {
            cycle = -1; // Easing
        } else if (delta > 0.25) {
            cycle = 1;  // Tightening
        } else {
            cycle = 0;  // Neutral
        }

        const result = {
            cycle,
            rate: newest,
            lastDate: recent[recent.length - 1]?.date,
            trend: { delta: parseFloat(delta.toFixed(2)), observations: recent.length },
            history: recent,
            source: 'FRED:IR3TIB01ZAM156N'
        };
        cache = result;
        cacheAt = now;
        sendJson(req, res, 200, result);
    } catch (err) {
        console.warn('[api/sarb-cycle] Using fallback:', err.message);
        const fallback = {
            cycle: -1,
            rate: 7.75,
            lastDate: '2026-06-01',
            trend: { delta: -0.50, observations: 6 },
            source: 'fallback'
        };
        sendJson(req, res, 200, fallback);
    }
};
