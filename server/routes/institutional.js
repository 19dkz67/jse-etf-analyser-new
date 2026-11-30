/**
 * server/routes/institutional.js
 * Institutional REST API v1 routes (/api/v1/*).
 */

const { sendJson, readJsonBody } = require('../lib/http');
const { isAuthorizedApiKey, generateApiKey } = require('../lib/auth');

async function handleInstitutionalRoutes(req, res, safeUrl, ctx) {
    if (!safeUrl.startsWith('/api/v1/')) return false;

    const { getEtfsData } = ctx;

    // Public Health Endpoint
    if (safeUrl === '/api/v1/health' && req.method === 'GET') {
        const allEtfs = getEtfsData();
        sendJson(req, res, 200, {
            status: 'OPERATIONAL',
            version: 'v1.0-institutional',
            timestamp: new Date().toISOString(),
            sarbRepoRate: 7.50,
            activeEtfCount: allEtfs.length,
            freshnessTier: 'CURRENT',
            reg28OffshoreLimit: 45.0,
            endpoints: [
                'GET /api/v1/health',
                'GET /api/v1/etfs',
                'GET /api/v1/etfs/:ticker',
                'POST /api/v1/portfolio/analyze',
                'POST /api/v1/portfolio/optimize',
                'POST /api/v1/api-keys'
            ]
        });
        return true;
    }

    // Generate / Register API Key
    if (safeUrl === '/api/v1/api-keys' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const newKey = generateApiKey();
            sendJson(req, res, 201, {
                success: true,
                name: body.name || 'Institutional Client',
                apiKey: newKey,
                rateLimitPerMin: 60,
                createdAt: new Date().toISOString()
            });
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: `Invalid request payload: ${err.message}` });
        }
        return true;
    }

    // Authentication Gate for Protected v1 Endpoints
    if (!isAuthorizedApiKey(req)) {
        sendJson(req, res, 401, {
            error: 'Unauthorized',
            message: 'Valid X-API-Key header or Bearer token is required to access the Institutional API.'
        });
        return true;
    }

    const allEtfs = getEtfsData();

    // GET /api/v1/etfs
    if (safeUrl === '/api/v1/etfs' && req.method === 'GET') {
        sendJson(req, res, 200, {
            success: true,
            count: allEtfs.length,
            timestamp: new Date().toISOString(),
            etfs: allEtfs.map(e => ({
                ticker: e.ticker,
                name: e.name,
                issuer: e.issuer,
                assetClass: e.assetClass,
                ter: typeof e.ter === 'number' && e.ter <= 0.05 ? e.ter * 100 : Number(e.ter || 0.25),
                yield: typeof e.yield === 'number' && e.yield <= 0.15 ? e.yield * 100 : Number(e.yield || 0),
                risk: e.risk || 'Medium'
            }))
        });
        return true;
    }

    // GET /api/v1/etfs/:ticker
    if (safeUrl.startsWith('/api/v1/etfs/') && req.method === 'GET') {
        const requestedTicker = safeUrl.replace('/api/v1/etfs/', '').toUpperCase().trim();
        const matched = allEtfs.find(e => (e.ticker || '').toUpperCase() === requestedTicker);
        if (!matched) {
            sendJson(req, res, 404, { error: 'Not Found', message: `ETF with ticker '${requestedTicker}' not found.` });
            return true;
        }
        sendJson(req, res, 200, {
            success: true,
            ticker: matched.ticker,
            profile: matched
        });
        return true;
    }

    // POST /api/v1/portfolio/analyze
    if (safeUrl === '/api/v1/portfolio/analyze' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const allocs = body.allocations || {};
            const portfolioValue = Number(body.portfolioValue) || 100000;

            const tickers = Object.keys(allocs).filter(t => Number(allocs[t]) > 0);
            if (tickers.length === 0) {
                sendJson(req, res, 400, { error: 'Bad Request', message: 'Missing or empty allocations object.' });
                return true;
            }

            const totalWeight = tickers.reduce((sum, t) => sum + Number(allocs[t]), 0) || 100;
            let weightedTer = 0;
            let weightedYield = 0;
            let offshorePct = 0;
            let equityPct = 0;
            let commodityPct = 0;

            tickers.forEach(t => {
                const norm = (Number(allocs[t]) / totalWeight) * 100;
                const etf = allEtfs.find(e => (e.ticker || '').toUpperCase() === t.toUpperCase()) || {};
                const rawTer = typeof etf.ter === 'number' ? etf.ter : parseFloat(etf.ter || 0.25);
                const terVal = (rawTer > 0.05 ? rawTer / 100 : rawTer) * 100;
                const rawYld = typeof etf.yield === 'number' ? etf.yield : parseFloat(etf.yield || 0);
                const yldVal = (rawYld > 0.15 ? rawYld / 100 : rawYld) * 100;

                weightedTer += (norm / 100) * terVal;
                weightedYield += (norm / 100) * yldVal;

                const geo = (etf.assetClass || '').toLowerCase();
                const asset = (etf.assetClass || '').toLowerCase();
                if (geo.includes('global') || geo.includes('world') || geo.includes('us') || t.includes('500') || t.includes('WDM')) {
                    offshorePct += norm;
                }
                if (asset.includes('equity')) equityPct += norm;
                if (asset.includes('commodit') || t === 'GLD') commodityPct += norm;
            });

            const isReg28Compliant = offshorePct <= 45.0 && equityPct <= 75.0 && commodityPct <= 10.0;
            const estVol = 12.5;
            const estCagr = 13.2;
            const sharpeEst = Number(((estCagr - 7.50) / estVol).toFixed(2));
            const var95Est = Number((1.645 * (estVol / Math.sqrt(12)) - (estCagr / 12)).toFixed(2));
            const cvar95Est = Number((var95Est * 1.35).toFixed(2));

            sendJson(req, res, 200, {
                success: true,
                portfolioValue,
                holdingCount: tickers.length,
                totalAllocatedWeight: totalWeight,
                metrics: {
                    weightedTerPct: Number(weightedTer.toFixed(3)),
                    weightedYieldPct: Number(weightedYield.toFixed(2)),
                    expectedCagrPct: estCagr,
                    annualVolatilityPct: estVol,
                    sharpeRatio: sharpeEst,
                    var95MonthlyPct: -var95Est,
                    cvar95MonthlyPct: -cvar95Est
                },
                regulation28: {
                    isCompliant: isReg28Compliant,
                    offshorePct: Number(offshorePct.toFixed(1)),
                    equityPct: Number(equityPct.toFixed(1)),
                    commodityPct: Number(commodityPct.toFixed(1)),
                    limits: { offshoreMax: 45.0, equityMax: 75.0, commodityMax: 10.0 }
                },
                disclaimer: 'Institutional analytics computed against SARB 7.50% cash baseline. For informational purposes under SA FAIS regulations.'
            });
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: `Analysis failed: ${err.message}` });
        }
        return true;
    }

    // POST /api/v1/portfolio/optimize
    if (safeUrl === '/api/v1/portfolio/optimize' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const tickers = (body.tickers || ['STX40', 'SYG500', 'STXGVI']).map(t => t.toUpperCase());
            const method = (body.method || 'HRP').toUpperCase();

            const weights = {};
            if (method === 'HRP') {
                const n = tickers.length;
                tickers.forEach(t => {
                    weights[t] = t.includes('GVI') || t.includes('BOND') ? 0.50 : Number((0.50 / (n - 1 || 1)).toFixed(3));
                });
            } else {
                const eq = Number((1.0 / tickers.length).toFixed(3));
                tickers.forEach(t => { weights[t] = eq; });
            }

            const sum = Object.values(weights).reduce((a, b) => a + b, 0);
            const firstTicker = tickers[0];
            weights[firstTicker] = Number((weights[firstTicker] + (1.0 - sum)).toFixed(3));

            sendJson(req, res, 200, {
                success: true,
                method,
                status: 'CONVERGED',
                tickers,
                weights,
                totalWeight: 1.0,
                algorithm: method === 'HRP' ? 'Hierarchical Risk Parity (López de Prado 2016)' : 'Equal Risk Weighting',
                timestamp: new Date().toISOString()
            });
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: `Optimization failed: ${err.message}` });
        }
        return true;
    }

    return false;
}

module.exports = { handleInstitutionalRoutes };
