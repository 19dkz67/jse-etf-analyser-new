/**
 * server/routes/ai.js
 * Server-side AI proxy routes:
 * - POST /api/ai/gemini  (keeps GEMINI_API_KEY server-side or forwards header without URL leakage)
 */

const { sendJson, readJsonBody } = require('../lib/http');

const ALLOWED_GEMINI_MODELS = new Set([
    'gemini-2.0-flash',
    'gemini-2.5-flash',
    'gemini-3.6-flash',
    'gemini-1.5-flash',
    'gemini-1.5-pro'
]);

async function handleAiRoutes(req, res, safeUrl) {
    // POST /api/ai/gemini — server-side proxy avoiding API key leakage in browser URLs
    if (safeUrl === '/api/ai/gemini' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
            if (!prompt) {
                sendJson(req, res, 400, { error: 'Missing required prompt string.' });
                return true;
            }
            if (prompt.length > 32000) {
                sendJson(req, res, 400, { error: 'Prompt exceeds maximum length (32,000 characters).' });
                return true;
            }

            const headerKey = (req.headers['x-gemini-api-key'] || '').trim();
            const apiKey = headerKey || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '';
            if (!apiKey) {
                sendJson(req, res, 503, {
                    error: 'Gemini API key not configured. Set GEMINI_API_KEY on the server or provide one in settings.'
                });
                return true;
            }

            const requestedModel = typeof body.model === 'string' ? body.model.trim() : '';
            const model = ALLOWED_GEMINI_MODELS.has(requestedModel)
                ? requestedModel
                : (process.env.GEMINI_MODEL || 'gemini-2.5-flash');

            const upstreamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
            const response = await fetch(upstreamUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }]
                }),
                signal: AbortSignal.timeout(25000)
            });

            if (!response.ok) {
                sendJson(req, res, response.status, {
                    error: `Gemini upstream error (${response.status})`
                });
                return true;
            }

            const data = await response.json();
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
            if (!text) {
                sendJson(req, res, 502, { error: 'Empty response received from Gemini.' });
                return true;
            }

            sendJson(req, res, 200, { success: true, model, text });
        } catch (err) {
            console.error('[ai-gemini] Proxy error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = {
    handleAiRoutes
};
