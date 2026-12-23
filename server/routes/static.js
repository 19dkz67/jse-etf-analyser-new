/**
 * server/routes/static.js
 * FastAPI gateway proxy (/api/purchase*, /api/sens*), SPA shell routing (app.html),
 * and allowlisted static file server.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { MIME_TYPES, buildSecurityHeaders, sendJson } = require('../lib/http');

const ALLOWED_ROOT_FILES = new Set([
    'data.js',
    'landing.js',
    'favicon.ico',
    'manifest.json',
    'robots.txt',
    'local_historical_holdings.json',
    'etf_database_holdings.json'
]);
const ALLOWED_ROOT_EXTS = new Set(['.html', '.css', '.pdf']);
const ALLOWED_PUBLIC_DIRS = new Set(['js', 'css', 'assets', 'images', 'img', 'fonts', 'icons', 'docs', 'media']);
const NO_CACHE_EXTS = new Set(['.js', '.css', '.html', '.pdf']);

// Canonical single-shell SPA routes served by app.html
const SPA_SHELL_ROUTES = new Set([
    '/app.html',
    '/dashboard.html',
    '/explorer.html',
    '/compare.html',
    '/screener.html',
    '/scanner.html',
    '/research.html',
    '/analytics.html',
    '/xray.html',
    '/overlap.html',
    '/portfolios.html',
    '/optimizer.html',
    '/backtester.html',
    '/frontier.html',
    '/quant.html',
    '/currencies.html',
    '/tracker.html',
    '/tfsa.html',
    '/pnl.html',
    '/dividends.html',
    '/alerts.html',
    '/sens.html',
    '/data-quality.html',
    '/reports.html',
    '/wizard.html',
    '/help.html',
    '/institutional.html',
    '/pricing.html',
    '/account.html'
]);

function proxyToFastApi(req, res, safeUrl) {
    if (!safeUrl.startsWith('/api/purchase') && !safeUrl.startsWith('/api/sens')) return false;

    const fastApiPort = parseInt(process.env.FASTAPI_PORT || '8005', 10);
    const fastApiReq = http.request({
        hostname: '127.0.0.1',
        port: fastApiPort,
        path: req.url,
        method: req.method,
        timeout: 90000,
        headers: {
            ...req.headers,
            host: `127.0.0.1:${fastApiPort}`
        }
    }, (fastApiRes) => {
        res.writeHead(fastApiRes.statusCode, fastApiRes.headers);
        fastApiRes.pipe(res);
    });

    fastApiReq.on('timeout', () => {
        fastApiReq.destroy(new Error('Upstream FastAPI gateway timed out after 90s'));
    });

    fastApiReq.on('error', (err) => {
        console.error('[fastapi-proxy] Gateway connection error:', err.message);
        if (!res.headersSent) {
            sendJson(req, res, 503, {
                error: 'FastAPI Purchase Authorisation & SENS Graph Gateway Unreachable',
                detail: err.message,
                hint: `Ensure fastapi_app.py is running on port ${fastApiPort}`
            });
        }
    });

    req.pipe(fastApiReq);
    return true;
}

function serveStaticAsset(req, res, safeUrl, rootDir) {
    let targetUrl = safeUrl === '/' ? '/index.html' : safeUrl;

    let decodedUrl = targetUrl;
    try {
        decodedUrl = decodeURIComponent(targetUrl);
    } catch (_) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad Request');
        return;
    }

    if (decodedUrl.includes('\0')) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Bad Request');
        return;
    }

    // Serve canonical app.html shell for all consolidated SPA routes
    if (SPA_SHELL_ROUTES.has(decodedUrl.toLowerCase())) {
        decodedUrl = '/app.html';
    }

    const filePath = path.join(rootDir, decodedUrl);
    const resolvedPath = path.resolve(filePath);
    const resolvedBase = path.resolve(rootDir);
    const relPath = path.relative(resolvedBase, resolvedPath).replace(/\\/g, '/');
    const segments = relPath.split('/').filter(Boolean);
    const hasDotSegment = segments.some(seg => seg.startsWith('.'));
    const rootExt = segments.length === 1 ? path.extname(segments[0]).toLowerCase() : '';
    const isAllowedRootPublicExt = segments.length === 1 && ALLOWED_ROOT_EXTS.has(rootExt);
    const isAllowedRootAsset = segments.length === 1 && ALLOWED_ROOT_FILES.has(segments[0]);
    const isAllowedSubdirAsset = segments.length >= 2 && ALLOWED_PUBLIC_DIRS.has(segments[0]);
    const isPublicStaticPath = !hasDotSegment && (isAllowedRootPublicExt || isAllowedRootAsset || isAllowedSubdirAsset);

    if (!resolvedPath.startsWith(resolvedBase + path.sep) || !isPublicStaticPath) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
    }

    const extname = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';
    const cacheHeader = NO_CACHE_EXTS.has(extname)
        ? { 'Cache-Control': 'no-store, no-cache, must-revalidate', 'Pragma': 'no-cache' }
        : {};

    fs.readFile(filePath, (error, content) => {
        if (error) {
            if (error.code === 'ENOENT') {
                res.writeHead(404, { 'Content-Type': 'text/html' });
                res.end('<h1>404 Not Found</h1>', 'utf-8');
            } else {
                res.writeHead(500);
                res.end(`Server Error: ${error.code}\n`);
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType, ...buildSecurityHeaders(req), ...cacheHeader });
            res.end(content);
        }
    });
}

module.exports = {
    SPA_SHELL_ROUTES,
    proxyToFastApi,
    serveStaticAsset
};
