const { setCors, sendJson } = require('./_lib/supabase');

let cacheUsd = null;
let cacheUsdAt = 0;
let cacheEur = null;
let cacheEurAt = 0;

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const currency = (url.searchParams.get('currency') || 'USD').toUpperCase();
    const now = Date.now();

    if (currency === 'EUR') {
        if (cacheEur && (now - cacheEurAt) < 24 * 60 * 60 * 1000) {
            sendJson(req, res, 200, cacheEur);
            return;
        }
        try {
            const [res1, res2] = await Promise.all([
                fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS', { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) }),
                fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXUSEU', { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) })
            ]);
            if (!res1.ok || !res2.ok) throw new Error('FRED HTTP error');
            const [csv1, csv2] = await Promise.all([res1.text(), res2.text()]);

            const parseCsv = (csv) => {
                const map = new Map();
                csv.split('\n').slice(1).forEach(l => {
                    const p = l.split(',');
                    if (p.length >= 2) {
                        const val = parseFloat(p[1].trim());
                        if (!isNaN(val)) map.set(p[0].trim(), val);
                    }
                });
                return map;
            };

            const mapUsdZar = parseCsv(csv1);
            const mapUsdEur = parseCsv(csv2);
            const eurZarRates = [];
            mapUsdZar.forEach((zarVal, dateStr) => {
                if (mapUsdEur.has(dateStr)) {
                    const eurVal = mapUsdEur.get(dateStr);
                    eurZarRates.push({ date: dateStr, rate: parseFloat((zarVal * eurVal).toFixed(4)) });
                }
            });

            const newest = eurZarRates[eurZarRates.length - 1]?.rate ?? 18.70;
            const oldest = eurZarRates[0]?.rate ?? 16.80;
            const delta = newest - oldest;
            const pctChange = (delta / oldest) * 100;

            const result = {
                currency: 'EUR',
                baseCurrency: 'ZAR',
                rate: parseFloat(newest.toFixed(4)),
                lastDate: eurZarRates[eurZarRates.length - 1]?.date,
                trend5y: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history5y: eurZarRates.slice(-1260),
                source: 'FRED:DEXSFUS*DEXUSEU'
            };
            cacheEur = result;
            cacheEurAt = now;
            sendJson(req, res, 200, result);
            return;
        } catch (err) {
            console.warn('[api/exchange-rate EUR] Using fallback:', err.message);
            sendJson(req, res, 200, { currency: 'EUR', baseCurrency: 'ZAR', rate: 18.69, source: 'fallback' });
            return;
        }
    }

    // Default: USD/ZAR
    if (cacheUsd && (now - cacheUsdAt) < 24 * 60 * 60 * 1000) {
        sendJson(req, res, 200, cacheUsd);
        return;
    }

    try {
        const fxUrl = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DEXSFUS';
        const fxRes = await fetch(fxUrl, { headers: { 'User-Agent': 'JSE-ETF-Analyzer/1.0' }, signal: AbortSignal.timeout(8000) });
        if (!fxRes.ok) throw new Error(`FRED HTTP ${fxRes.status}`);
        const csv = await fxRes.text();
        const lines = csv.split('\n').slice(1).filter(l => l.trim());
        const rates = lines.map(l => {
            const parts = l.split(',');
            if (parts.length < 2) return null;
            const rateVal = parseFloat(parts[1].trim());
            return { date: parts[0].trim(), rate: rateVal };
        }).filter(r => r !== null && !isNaN(r.rate));

        const newest = rates[rates.length - 1]?.rate ?? 16.50;
        const oldest = rates[0]?.rate ?? 17.80;
        const delta = newest - oldest;
        const pctChange = (delta / oldest) * 100;

        const result = {
            currency: 'USD',
            baseCurrency: 'ZAR',
            rate: parseFloat(newest.toFixed(4)),
            lastDate: rates[rates.length - 1]?.date,
            trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
            history12m: rates.slice(-252),
            source: 'FRED:DEXSFUS'
        };
        cacheUsd = result;
        cacheUsdAt = now;
        sendJson(req, res, 200, result);
    } catch (err) {
        console.warn('[api/exchange-rate USD] Using fallback:', err.message);
        sendJson(req, res, 200, { currency: 'USD', baseCurrency: 'ZAR', rate: 16.49, source: 'fallback' });
    }
};
