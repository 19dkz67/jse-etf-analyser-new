/**
 * server/routes/ai.js
 * Server-side AI Investment Research Analyst (RAG) & Secure AI Proxy Routes:
 * - POST /api/ai/analyst/query                  (RAG query with deterministic quant + server-side LLM)
 * - POST /api/ai/analyst/report                 (Full grounded portfolio research report)
 * - GET  /api/ai/analyst/conversations          (List saved conversations for authenticated user)
 * - POST /api/ai/analyst/conversations          (Save/update a research conversation to user account)
 * - DELETE /api/ai/analyst/conversations/:id    (Delete a saved conversation)
 * - POST /api/ai/analyst/conversations/delete   (CORS-safe delete alias)
 * - GET  /api/ai/analyst/usage                  (Current rate limit & daily usage quota status)
 * - POST /api/ai/gemini                         (Rate-limited server-side Gemini proxy)
 *
 * SECURITY:
 * - Provider API keys live ONLY in server environment variables (process.env.GEMINI_API_KEY).
 * - Never exposes API keys to the client; rejects oversized payloads; enforces per-minute and
 *   per-day rate limits; authenticates account conversation operations via authenticateUserRequest.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { sendJson, readJsonBody } = require('../lib/http');
const { authenticateUserRequest } = require('../lib/auth');
const { resolveServerAiProviderKey } = require('../lib/enterpriseSecurity');
const { answerResearchQuery } = require('../lib/aiResearchAnalyst');
const { getYahooMarketDataCache } = require('./marketData');

const ROOT_DIR = path.resolve(__dirname, '../..');
const CONVERSATIONS_FILE = process.env.VERCEL
    ? path.join(os.tmpdir(), 'cached_ai_research_conversations.json')
    : path.join(ROOT_DIR, 'cached_ai_research_conversations.json');

const ALLOWED_GEMINI_MODELS = new Set([
    'gemini-2.0-flash',
    'gemini-2.5-flash',
    'gemini-3.6-flash',
    'gemini-1.5-flash',
    'gemini-1.5-pro'
]);

// ─── RATE LIMITING & USAGE CONTROLS ──────────────────────────────────────────

const RATE_LIMIT_PER_MINUTE = Number(process.env.AI_RATE_LIMIT_PER_MINUTE) || 20;
const DAILY_QUERY_LIMIT = Number(process.env.AI_DAILY_QUERY_LIMIT) || 100;
const _usageBuckets = new Map(); // identityKey -> { minuteTimestamps: number[], dayKey: string, dayCount: number }

function getClientIp(req) {
    const fwd = req && req.headers && req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',')[0].trim();
    return (req && req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

function getIdentityKey(req, userId = null) {
    if (userId) return `user:${userId}`;
    return `ip:${getClientIp(req)}`;
}

function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
}

function getUsageSnapshot(identityKey) {
    const now = Date.now();
    const today = getTodayKey();
    let bucket = _usageBuckets.get(identityKey);
    if (!bucket) {
        bucket = { minuteTimestamps: [], dayKey: today, dayCount: 0 };
        _usageBuckets.set(identityKey, bucket);
    }
    if (bucket.dayKey !== today) {
        bucket.dayKey = today;
        bucket.dayCount = 0;
    }
    bucket.minuteTimestamps = bucket.minuteTimestamps.filter(ts => now - ts < 60 * 1000);
    return {
        minuteUsed: bucket.minuteTimestamps.length,
        minuteLimit: RATE_LIMIT_PER_MINUTE,
        remainingMinute: Math.max(0, RATE_LIMIT_PER_MINUTE - bucket.minuteTimestamps.length),
        dailyUsed: bucket.dayCount,
        dailyLimit: DAILY_QUERY_LIMIT,
        remainingDaily: Math.max(0, DAILY_QUERY_LIMIT - bucket.dayCount),
        dayKey: today,
        llmConfigured: Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim())
    };
}

function consumeRateQuota(identityKey) {
    const snap = getUsageSnapshot(identityKey);
    const bucket = _usageBuckets.get(identityKey);

    if (bucket.minuteTimestamps.length >= RATE_LIMIT_PER_MINUTE) {
        const oldest = bucket.minuteTimestamps[0] || Date.now();
        const retryAfterSec = Math.max(1, Math.ceil((60000 - (Date.now() - oldest)) / 1000));
        return { allowed: false, reason: 'Per-minute rate limit exceeded. Please wait before sending another research query.', retryAfterSec, usage: snap };
    }
    if (bucket.dayCount >= DAILY_QUERY_LIMIT) {
        return { allowed: false, reason: `Daily AI Research Analyst quota (${DAILY_QUERY_LIMIT} queries/day) reached. Resets at midnight UTC.`, retryAfterSec: 3600, usage: snap };
    }

    bucket.minuteTimestamps.push(Date.now());
    bucket.dayCount += 1;

    // Keep map bounded
    if (_usageBuckets.size > 2000) {
        const firstKey = _usageBuckets.keys().next().value;
        _usageBuckets.delete(firstKey);
    }

    return { allowed: true, usage: getUsageSnapshot(identityKey) };
}

function resetAiRateLimitsForTesting() {
    _usageBuckets.clear();
}

// ─── ACCOUNT CONVERSATION VAULT (PER-USER PERSISTENCE) ───────────────────────

let _convStoreCache = null;

function loadConversationStore() {
    if (_convStoreCache && typeof _convStoreCache === 'object') return _convStoreCache;
    try {
        if (fs.existsSync(CONVERSATIONS_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(CONVERSATIONS_FILE, 'utf8'));
            if (parsed && typeof parsed === 'object' && parsed.byUser) {
                _convStoreCache = parsed;
                return _convStoreCache;
            }
        }
    } catch (e) {
        console.warn('[ai-analyst] Failed to load conversation vault:', e.message);
    }
    _convStoreCache = { byUser: {} };
    return _convStoreCache;
}

function saveConversationStore(store) {
    _convStoreCache = store;
    const json = JSON.stringify(store, null, 2);
    const tmp = `${CONVERSATIONS_FILE}.tmp`;
    try {
        fs.writeFileSync(tmp, json, 'utf8');
        fs.renameSync(tmp, CONVERSATIONS_FILE);
    } catch (_) {
        try { fs.writeFileSync(CONVERSATIONS_FILE, json, 'utf8'); } catch (__) {}
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (__) {}
    }
}

function getUserConversations(userId) {
    const store = loadConversationStore();
    const list = store.byUser[userId];
    return Array.isArray(list) ? list : [];
}

function upsertUserConversation(userId, conversation) {
    const store = loadConversationStore();
    if (!Array.isArray(store.byUser[userId])) store.byUser[userId] = [];
    const now = new Date().toISOString();
    const convId = String(conversation.id || `conv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`);
    const existingIdx = store.byUser[userId].findIndex(c => c.id === convId);

    const sanitizedMessages = Array.isArray(conversation.messages) ? conversation.messages.slice(-50) : [];
    const title = String(conversation.title || (sanitizedMessages[0]?.query) || 'JSE ETF Research Thread').slice(0, 120);

    const record = {
        id: convId,
        userId,
        title,
        portfolioContext: conversation.portfolioContext || null,
        messages: sanitizedMessages,
        createdAt: existingIdx >= 0 ? store.byUser[userId][existingIdx].createdAt : now,
        updatedAt: now
    };

    if (existingIdx >= 0) {
        store.byUser[userId][existingIdx] = record;
    } else {
        store.byUser[userId].unshift(record);
    }
    store.byUser[userId] = store.byUser[userId].slice(0, 40);
    saveConversationStore(store);
    return record;
}

function deleteUserConversation(userId, convId) {
    const store = loadConversationStore();
    if (!Array.isArray(store.byUser[userId])) return false;
    const before = store.byUser[userId].length;
    store.byUser[userId] = store.byUser[userId].filter(c => c.id !== convId);
    const removed = store.byUser[userId].length < before;
    if (removed) saveConversationStore(store);
    return removed;
}

// ─── CATALOG + LIVE MARKET HYDRATION HELPER ──────────────────────────────────

function getHydratedEtfs(routeCtx) {
    const base = (routeCtx && typeof routeCtx.getEtfsData === 'function') ? routeCtx.getEtfsData() : [];
    const yahooCache = typeof getYahooMarketDataCache === 'function' ? getYahooMarketDataCache() : null;
    if (!yahooCache || typeof yahooCache.get !== 'function') return base;

    return base.map(etf => {
        const y = yahooCache.get(etf.ticker);
        if (!y) return etf;
        return {
            ...etf,
            price: Number.isFinite(Number(y.price)) && Number(y.price) > 0 ? Number(y.price) : etf.price,
            history: (Array.isArray(y.history) && y.history.length >= 20) ? y.history : etf.history
        };
    });
}

// ─── ROUTE HANDLER ───────────────────────────────────────────────────────────

async function handleAiRoutes(req, res, safeUrl, routeCtx = {}) {
    const supabaseAdmin = routeCtx.supabaseAdmin || null;
    const parsedUrl = new URL(req.url, 'http://localhost');

    // 1. GET /api/ai/analyst/usage — rate limit & quota status (no secrets exposed)
    if (safeUrl === '/api/ai/analyst/usage' && req.method === 'GET') {
        const queryUserId = parsedUrl.searchParams.get('user_id');
        const auth = await authenticateUserRequest(req, supabaseAdmin, queryUserId || 'guest_session');
        const identity = getIdentityKey(req, auth.ok ? auth.userId : null);
        sendJson(req, res, 200, {
            success: true,
            authenticated: auth.ok && auth.userId !== 'guest_session',
            usage: getUsageSnapshot(identity)
        });
        return true;
    }

    // 2. POST /api/ai/analyst/query & POST /api/ai/analyst/report
    if ((safeUrl === '/api/ai/analyst/query' || safeUrl === '/api/ai/analyst/report') && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const isReport = safeUrl === '/api/ai/analyst/report';
            const query = typeof body.query === 'string' ? body.query.trim() : (isReport ? 'Generate a comprehensive portfolio analysis report' : '');

            if (!query) {
                sendJson(req, res, 400, { error: 'Please enter a research question.' });
                return true;
            }
            if (query.length > 2000) {
                sendJson(req, res, 400, { error: 'Query exceeds maximum length of 2,000 characters.' });
                return true;
            }

            // Identify user for rate limits & optional account conversation saving
            const auth = await authenticateUserRequest(req, supabaseAdmin, body.user_id || null);
            const verifiedUserId = auth.ok ? auth.userId : null;
            const identity = getIdentityKey(req, verifiedUserId);

            const quota = consumeRateQuota(identity);
            if (!quota.allowed) {
                res.setHeader('Retry-After', String(quota.retryAfterSec));
                sendJson(req, res, 429, {
                    error: quota.reason,
                    retryAfterSec: quota.retryAfterSec,
                    usage: quota.usage
                });
                return true;
            }

            const etfs = getHydratedEtfs(routeCtx);
            let freshnessTs = new Date().toISOString();
            try {
                const yCache = typeof getYahooMarketDataCache === 'function' ? getYahooMarketDataCache() : null;
                if (yCache && typeof yCache.values === 'function') {
                    for (const entry of yCache.values()) {
                        if (entry && entry.updatedAt) {
                            freshnessTs = new Date(entry.updatedAt).toISOString();
                            break;
                        }
                    }
                }
            } catch (_) {}

            const answer = await answerResearchQuery({
                query,
                portfolioAllocations: body.portfolioAllocations || body.allocations || null,
                capitalZar: Number(body.capitalZar) || 250000,
                etfs,
                freshnessTimestamp: freshnessTs,
                forceFullReport: isReport
            });

            // Optionally persist turn to user's saved conversation
            let savedConversation = null;
            if (verifiedUserId && body.saveToAccount !== false) {
                const existingConvs = getUserConversations(verifiedUserId);
                const existing = body.conversationId ? existingConvs.find(c => c.id === body.conversationId) : null;
                const messages = existing ? [...existing.messages, answer] : [answer];
                savedConversation = upsertUserConversation(verifiedUserId, {
                    id: existing ? existing.id : body.conversationId,
                    title: existing ? existing.title : (body.conversationTitle || answer.title),
                    portfolioContext: body.portfolioContext || existing?.portfolioContext || null,
                    messages
                });
            }

            sendJson(req, res, 200, {
                success: true,
                answer,
                conversation: savedConversation ? {
                    id: savedConversation.id,
                    title: savedConversation.title,
                    updatedAt: savedConversation.updatedAt,
                    messageCount: savedConversation.messages.length
                } : null,
                usage: quota.usage
            });
        } catch (err) {
            console.error('[ai-analyst] Query error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 3. GET /api/ai/analyst/conversations — list user's saved research conversations
    if (safeUrl === '/api/ai/analyst/conversations' && req.method === 'GET') {
        const queryUserId = parsedUrl.searchParams.get('user_id');
        const auth = await authenticateUserRequest(req, supabaseAdmin, queryUserId);
        if (!auth.ok) {
            sendJson(req, res, auth.status || 401, { error: auth.error });
            return true;
        }
        const conversations = getUserConversations(auth.userId);
        sendJson(req, res, 200, { success: true, conversations });
        return true;
    }

    // 4. POST /api/ai/analyst/conversations — save/update a conversation in user's account
    if (safeUrl === '/api/ai/analyst/conversations' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const auth = await authenticateUserRequest(req, supabaseAdmin, body.user_id);
            if (!auth.ok) {
                sendJson(req, res, auth.status || 401, { error: auth.error });
                return true;
            }
            const record = upsertUserConversation(auth.userId, body.conversation || body);
            sendJson(req, res, 200, { success: true, conversation: record });
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 5. DELETE /api/ai/analyst/conversations/:id or POST /api/ai/analyst/conversations/delete
    if ((safeUrl.startsWith('/api/ai/analyst/conversations/') && req.method === 'DELETE') ||
        (safeUrl === '/api/ai/analyst/conversations/delete' && req.method === 'POST')) {
        try {
            const body = req.method === 'POST' ? await readJsonBody(req) : {};
            const queryUserId = parsedUrl.searchParams.get('user_id') || body.user_id;
            const auth = await authenticateUserRequest(req, supabaseAdmin, queryUserId);
            if (!auth.ok) {
                sendJson(req, res, auth.status || 401, { error: auth.error });
                return true;
            }
            const convId = req.method === 'POST'
                ? String(body.id || body.conversationId || '')
                : decodeURIComponent(safeUrl.slice('/api/ai/analyst/conversations/'.length));
            if (!convId) {
                sendJson(req, res, 400, { error: 'Missing conversation id.' });
                return true;
            }
            const deleted = deleteUserConversation(auth.userId, convId);
            sendJson(req, res, 200, { success: true, deleted, id: convId });
        } catch (err) {
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 6. Legacy POST /api/ai/gemini — rate-limited server-side proxy (uses server env GEMINI_API_KEY only)
    if (safeUrl === '/api/ai/gemini' && req.method === 'POST') {
        try {
            const identity = getIdentityKey(req, null);
            const quota = consumeRateQuota(identity);
            if (!quota.allowed) {
                res.setHeader('Retry-After', String(quota.retryAfterSec));
                sendJson(req, res, 429, { error: quota.reason, retryAfterSec: quota.retryAfterSec });
                return true;
            }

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

            const optAuth = await authenticateUserRequest(req, routeCtx?.supabaseAdmin, body?.user_id).catch(() => ({ ok: false }));
            const apiKey = resolveServerAiProviderKey(optAuth?.ok ? optAuth.userId : null, 'gemini');
            if (!apiKey) {
                sendJson(req, res, 503, {
                    error: 'Server-side Gemini API key not configured. Store your key in Account -> Security Vault or set GEMINI_API_KEY on the server.'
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

            sendJson(req, res, 200, { success: true, model, text, usage: quota.usage });
        } catch (err) {
            console.error('[ai-gemini] Proxy error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    return false;
}

module.exports = {
    handleAiRoutes,
    resetAiRateLimitsForTesting,
    getUsageSnapshot
};
