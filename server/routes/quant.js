/**
 * server/routes/quant.js
 * Quantitative Model Discovery & Execution API (/api/quant/*).
 */

const path = require('path');
const { pathToFileURL } = require('url');
const { sendJson, readJsonBody } = require('../lib/http');

async function handleQuantRoutes(req, res, safeUrl, ctx) {
    if (!safeUrl.startsWith('/api/quant/')) return false;

    const quantModuleUrl = pathToFileURL(path.resolve(__dirname, '../../js/quant/index.js')).href;

    // GET /api/quant/benchmarks
    if (safeUrl === '/api/quant/benchmarks' && req.method === 'GET') {
        sendJson(req, res, 200, {
            success: true,
            benchmarks: [
                { id: 'JSE_TOP40', name: 'FTSE/JSE Top 40 Index', proxyTicker: 'STX40', currency: 'ZAR', assetClass: 'SA Equity', source: 'JSE / FTSE' },
                { id: 'JSE_ALLSHARE', name: 'FTSE/JSE All Share Index (ALSI)', proxyTicker: 'SWX40', currency: 'ZAR', assetClass: 'SA Equity', source: 'JSE / FTSE' },
                { id: 'GLOBAL_SP500', name: 'S&P 500 Net Total Return Index', proxyTicker: 'SYG500', currency: 'USD', assetClass: 'Global Equity', source: 'S&P Dow Jones' },
                { id: 'GLOBAL_MSCI_WORLD', name: 'MSCI World Net TR Index', proxyTicker: 'STXWDM', currency: 'USD', assetClass: 'Global Equity', source: 'MSCI' },
                { id: 'SA_GOV_BONDS', name: 'JSE Government Bond Index (GOVI)', proxyTicker: 'STXGOV', currency: 'ZAR', assetClass: 'Fixed Income', source: 'JSE' },
                { id: 'GOLD_COMMODITY', name: 'Spot Gold ZAR / 1oz Rhodium', proxyTicker: 'GLD', currency: 'ZAR', assetClass: 'Commodities', source: 'Absa Capital' }
            ],
            timestamp: new Date().toISOString()
        });
        return true;
    }

    // GET /api/quant/risk-free-rate
    if (safeUrl === '/api/quant/risk-free-rate' && req.method === 'GET') {
        sendJson(req, res, 200, {
            success: true,
            riskFreeRate: 0.075,
            riskFreeRatePercentage: 7.50,
            benchmarkName: 'SARB Policy Repo Rate',
            stefiRate: 0.0825,
            currency: 'ZAR',
            effectiveDate: '2026-10-15',
            source: 'South African Reserve Bank (SARB)',
            convention: 'Annualized simple money market discount rate',
            timestamp: new Date().toISOString()
        });
        return true;
    }

    // Ensure quant engine is loaded
    let quantEngine = ctx.getQuantEngine();
    if (!quantEngine) {
        try {
            const mod = await import(quantModuleUrl);
            quantEngine = mod.quantRegistry;
            ctx.setQuantEngine(quantEngine);
        } catch (e) {
            sendJson(req, res, 503, { error: 'Quant engine is initializing, please retry shortly.' });
            return true;
        }
    }

    // GET /api/quant/models
    if (safeUrl === '/api/quant/models' && req.method === 'GET') {
        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const category = urlObj.searchParams.get('category');
        const tier = urlObj.searchParams.get('tier');
        const status = urlObj.searchParams.get('status');

        const filter = {};
        if (category) filter.category = category;
        if (tier) filter.tier = tier;
        if (status) filter.status = status;

        const models = quantEngine.listModels(filter);
        sendJson(req, res, 200, {
            success: true,
            count: models.length,
            timestamp: new Date().toISOString(),
            models
        });
        return true;
    }

    // GET /api/quant/models/:id
    if (safeUrl.startsWith('/api/quant/models/') && req.method === 'GET') {
        const modelId = safeUrl.replace('/api/quant/models/', '').trim();
        const model = quantEngine.getModel(modelId);
        if (!model) {
            sendJson(req, res, 404, { error: `Model '${modelId}' not found in registry.` });
            return true;
        }
        sendJson(req, res, 200, {
            success: true,
            model,
            dependencies: quantEngine.getDependencyGraph(modelId)
        });
        return true;
    }

    // POST /api/quant/run
    if (safeUrl === '/api/quant/run' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const { modelId, inputs, options } = body || {};
            if (!modelId) {
                sendJson(req, res, 400, { error: "Missing required parameter 'modelId'." });
                return true;
            }
            const result = quantEngine.executeModel(modelId, inputs || {}, options || {});
            sendJson(req, res, 200, {
                success: result.status === 'success',
                result
            });
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: `Execution failed: ${err.message}` });
        }
        return true;
    }

    // GET /api/quant/snapshot
    if (safeUrl === '/api/quant/snapshot' && req.method === 'GET') {
        const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const universeParam = urlObj.searchParams.get('universe');
        const universe = universeParam ? universeParam.split(',').map(s => s.trim().toUpperCase()).filter(Boolean) : undefined;
        const startDate = urlObj.searchParams.get('startDate') || '2020-01-01';
        const endDate = urlObj.searchParams.get('endDate');

        try {
            const mod = await import(quantModuleUrl);
            const snapshot = mod.quantExport.createQuantSnapshot({
                universe,
                startDate,
                endDate
            });
            sendJson(req, res, 200, {
                success: true,
                snapshot
            });
        } catch (err) {
            sendJson(req, res, 500, { error: `Snapshot creation failed: ${err.message}` });
        }
        return true;
    }

    // POST /api/quant/export
    if (safeUrl === '/api/quant/export' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const { format = 'csv', type = 'matrix', data = {}, filename = 'quant_export' } = body || {};
            const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_') || 'quant_export';
            const safeFmt = format === 'json' ? 'json' : 'csv';
            const mod = await import(quantModuleUrl);

            let content = '';
            let mimeType = 'text/plain';

            if (safeFmt === 'json') {
                content = mod.quantExport.exportQuantResultJson(data);
                mimeType = 'application/json';
            } else if (type === 'matrix') {
                content = mod.quantExport.exportMatrixToCsv(data.matrix || [], data.labels || [], data.title || 'Matrix');
                mimeType = 'text/csv';
            } else if (type === 'allocations') {
                content = mod.quantExport.exportAllocationsToCsv(data.allocations || {}, data.metrics || {});
                mimeType = 'text/csv';
            } else {
                content = mod.quantExport.exportTableToCsv(data.rows || [], data.headers || null);
                mimeType = 'text/csv';
            }

            res.writeHead(200, {
                'Content-Type': `${mimeType}; charset=utf-8`,
                'Content-Disposition': `attachment; filename="${safeName}.${safeFmt}"`,
                'Access-Control-Allow-Origin': '*'
            });
            res.end(content);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: `Export failed: ${err.message}` });
        }
        return true;
    }

    return false;
}

module.exports = { handleQuantRoutes };
