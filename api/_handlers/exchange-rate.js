const { setCors, sendJson } = require('../_lib/supabase');

let cacheUsd = null;
let cacheUsdAt = 0;
let cacheEur = null;
let cacheEurAt = 0;
let cacheEurUsd = null;
let cacheEurUsdAt = 0;

module.exports = async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
        res.status(200).end();
        return;
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const currency = (url.searchParams.get('currency') || 'USD').toUpperCase();
    const now = Date.now();
    const CACHE_TTL = 60 * 60 * 1000; // 1 hour

    // Handle EUR/USD
    if (currency === 'EURUSD' || currency === 'EUR/USD') {
        if (cacheEurUsd && (now - cacheEurUsdAt) < CACHE_TTL) {
            sendJson(req, res, 200, cacheEurUsd);
            return;
        }
        try {
            const yRes = await fetch(
                'https://query1.finance.yahoo.com/v8/finance/chart/EURUSD%3DX?range=1y&interval=1d',
                { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(8000) }
            );
            if (!yRes.ok) throw new Error(`Yahoo Finance EURUSD=X HTTP ${yRes.status}`);
            const json = await yRes.json();
            const result = json.chart.result[0];
            const meta = result.meta || {};
            const timestamps = result.timestamp || [];
            const closes = result.indicators?.quote?.[0]?.close || [];

            const history12m = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    history12m.push({
                        date: new Date(timestamps[i] * 1000).toISOString().split('T')[0],
                        rate: parseFloat(closes[i].toFixed(4))
                    });
                }
            }
            if (history12m.length === 0) throw new Error('Yahoo EURUSD=X: no history points');

            const spotRate = parseFloat((meta.regularMarketPrice || history12m[history12m.length - 1].rate).toFixed(4));
            const lastDate = meta.regularMarketTime
                ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                : history12m[history12m.length - 1].date;

            const oldest = history12m[0]?.rate ?? 1.08;
            const delta = spotRate - oldest;
            const pctChange = (delta / oldest) * 100;
            history12m[history12m.length - 1] = { date: lastDate, rate: spotRate };

            const eurUsdResult = {
                currency: 'EUR',
                baseCurrency: 'USD',
                pair: 'EUR/USD',
                rate: spotRate,
                lastDate,
                trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                history12m,
                source: 'Yahoo:EURUSD=X'
            };
            cacheEurUsd = eurUsdResult;
            cacheEurUsdAt = now;
            sendJson(req, res, 200, eurUsdResult);
            return;
        } catch (err) {
            console.warn('[api/exchange-rate EURUSD] Using fallback:', err.message);
            const fallback = {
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
            };
            sendJson(req, res, 200, fallback);
            return;
        }
    }

    if (currency === 'EUR') {
        if (cacheEur && (now - cacheEurAt) < CACHE_TTL) {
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

            const newest = eurZarRates[eurZarRates.length - 1]?.rate ?? 18.7377;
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
            sendJson(req, res, 200, { currency: 'EUR', baseCurrency: 'ZAR', rate: 18.7377, source: 'fallback' });
            return;
        }
    }

    // Default: USD/ZAR
    if (cacheUsd && (now - cacheUsdAt) < CACHE_TTL) {
        sendJson(req, res, 200, cacheUsd);
        return;
    }

    try {
        const yRes = await fetch(
            'https://query1.finance.yahoo.com/v8/finance/chart/USDZAR%3DX?range=1y&interval=1d',
            { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, signal: AbortSignal.timeout(8000) }
        );
        if (yRes.ok) {
            const json = await yRes.json();
            const resObj = json.chart.result[0];
            const meta = resObj.meta || {};
            const timestamps = resObj.timestamp || [];
            const closes = resObj.indicators?.quote?.[0]?.close || [];
            const history12m = [];
            for (let i = 0; i < timestamps.length; i++) {
                if (closes[i] !== null && closes[i] !== undefined && !isNaN(closes[i])) {
                    history12m.push({
                        date: new Date(timestamps[i] * 1000).toISOString().split('T')[0],
                        rate: parseFloat(closes[i].toFixed(4))
                    });
                }
            }
            if (history12m.length > 0) {
                const spotRate = parseFloat((meta.regularMarketPrice || history12m[history12m.length - 1].rate).toFixed(4));
                const lastDate = meta.regularMarketTime
                    ? new Date(meta.regularMarketTime * 1000).toISOString().split('T')[0]
                    : history12m[history12m.length - 1].date;
                const oldest = history12m[0]?.rate ?? 17.5;
                const delta = spotRate - oldest;
                const pctChange = (delta / oldest) * 100;
                history12m[history12m.length - 1] = { date: lastDate, rate: spotRate };

                const result = {
                    currency: 'USD',
                    baseCurrency: 'ZAR',
                    rate: spotRate,
                    lastDate,
                    trend: { delta: parseFloat(delta.toFixed(4)), pctChange: parseFloat(pctChange.toFixed(2)) },
                    history12m,
                    source: 'Yahoo:USDZAR=X'
                };
                cacheUsd = result;
                cacheUsdAt = now;
                sendJson(req, res, 200, result);
                return;
            }
        }

        // FRED fallback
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

        const newest = rates[rates.length - 1]?.rate ?? 16.6203;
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
        sendJson(req, res, 200, {
            currency: 'USD',
            baseCurrency: 'ZAR',
            rate: 16.6203,
            lastDate: new Date().toISOString().split('T')[0],
            source: 'fallback'
        });
    }
};
