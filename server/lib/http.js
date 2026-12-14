/**
 * server/lib/http.js
 * Shared HTTP utilities: MIME types, gzipped JSON responses, bounded JSON body reader,
 * and safe query string parsing.
 */

const zlib = require('zlib');

function buildSecurityHeaders(req = null) {
    const origin = req && req.headers && req.headers.origin;
    const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    let allowOrigin = '*';
    if (process.env.NODE_ENV === 'production' && allowedOrigins.length > 0) {
        allowOrigin = origin && allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
    } else if (origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        allowOrigin = origin;
    }
    return {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
        'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
        'X-XSS-Protection': '0',
        'Access-Control-Allow-Origin': allowOrigin,
        'Vary': 'Origin'
    };
}

function sanitizeParsedJson(val) {
    if (Array.isArray(val)) return val.map(sanitizeParsedJson);
    if (!val || typeof val !== 'object') return val;
    const out = {};
    for (const [k, v] of Object.entries(val)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        out[k] = sanitizeParsedJson(v);
    }
    return out;
}

const MIME_TYPES = {
    '.html':  'text/html',
    '.css':   'text/css',
    '.js':    'text/javascript',
    '.json':  'application/json',
    '.png':   'image/png',
    '.jpg':   'image/jpeg',
    '.jpeg':  'image/jpeg',
    '.gif':   'image/gif',
    '.svg':   'image/svg+xml',
    '.webp':  'image/webp',
    '.ico':   'image/x-icon',
    '.woff':  'font/woff',
    '.woff2': 'font/woff2',
    '.pdf':   'application/pdf',
    '.mp3':   'audio/mpeg'
};

/**
 * Sends a JSON response with optional gzip compression.
 */
function sendJson(req, res, statusCode, data) {
    if (!res || res.headersSent || res.writableEnded) return;
    const body = JSON.stringify(data);
    const secHeaders = buildSecurityHeaders(req);
    const acceptEncoding = (req && req.headers && req.headers['accept-encoding']) || '';
    if (acceptEncoding.includes('gzip')) {
        zlib.gzip(Buffer.from(body, 'utf8'), (err, compressed) => {
            if (res.headersSent || res.writableEnded) return;
            if (err) {
                res.writeHead(statusCode, { 'Content-Type': 'application/json', ...secHeaders });
                res.end(body);
            } else {
                res.writeHead(statusCode, {
                    'Content-Type': 'application/json',
                    'Content-Encoding': 'gzip',
                    ...secHeaders
                });
                res.end(compressed);
            }
        });
    } else {
        res.writeHead(statusCode, { 'Content-Type': 'application/json', ...secHeaders });
        res.end(body);
    }
}

/**
 * Reads and parses a JSON request body with strict byte limit (default 1 MB).
 * Supports both raw Node.js HTTP streams (local server.js) and pre-parsed Vercel req.body.
 */
function readJsonBody(req, maxBytes = 1024 * 1024) {
    if (req && req.body !== undefined && req.body !== null) {
        if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
            return Promise.resolve(req.body);
        }
        try {
            const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
            if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
                const err = new Error('Payload Too Large');
                err.statusCode = 413;
                return Promise.reject(err);
            }
            return Promise.resolve(raw ? sanitizeParsedJson(JSON.parse(raw)) : {});
        } catch (err) {
            err.statusCode = 400;
            return Promise.reject(err);
        }
    }
    return new Promise((resolve, reject) => {
        let body = '';
        let settled = false;
        const fail = (err) => {
            if (!settled) {
                settled = true;
                reject(err);
            }
        };
        req.on('error', fail);
        req.on('data', chunk => {
            if (settled) return;
            body += chunk.toString('utf8');
            if (Buffer.byteLength(body, 'utf8') > maxBytes) {
                if (typeof req.destroy === 'function') req.destroy();
                const err = new Error('Payload Too Large');
                err.statusCode = 413;
                fail(err);
            }
        });
        req.on('end', () => {
            if (settled) return;
            settled = true;
            try {
                resolve(body ? sanitizeParsedJson(JSON.parse(body)) : {});
            } catch (err) {
                err.statusCode = 400;
                reject(err);
            }
        });
    });
}

/**
 * Parses URL query parameters safely without throwing on malformed percent-encoding.
 */
function parseQueryParams(reqUrl) {
    const query = {};
    if (!reqUrl || typeof reqUrl !== 'string') return query;
    const qIdx = reqUrl.indexOf('?');
    if (qIdx === -1) return query;
    const qStr = reqUrl.substring(qIdx + 1);
    for (const pair of qStr.split('&')) {
        if (!pair) continue;
        const eqIdx = pair.indexOf('=');
        const rawK = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
        const rawV = eqIdx === -1 ? '' : pair.slice(eqIdx + 1);
        try {
            const k = decodeURIComponent(rawK);
            const v = decodeURIComponent(rawV);
            if (k) query[k] = v;
        } catch (_) {
            if (rawK) query[rawK] = rawV;
        }
    }
    return query;
}

module.exports = {
    MIME_TYPES,
    buildSecurityHeaders,
    sendJson,
    readJsonBody,
    parseQueryParams
};
