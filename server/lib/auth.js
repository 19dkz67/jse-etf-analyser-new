/**
 * server/lib/auth.js
 * Authentication, Supabase JWT verification middleware, API key validation,
 * and local dev-mode identity normalization for /api/user/*, /api/tracker/*, and /api/v1/*.
 */

const crypto = require('crypto');

const DEV_ONLY_API_KEYS = new Set([
    'jse_live_demo',
    'jse_live_9f8a2b3c4d5e6f7a8b9c0d1e2f3a4b5c',
    'jse_test_institutional_key_2026'
]);

const VALID_API_KEYS = new Set([
    ...(process.env.NODE_ENV !== 'production' ? [...DEV_ONLY_API_KEYS] : []),
    ...(process.env.INSTITUTIONAL_API_KEYS
        ? process.env.INSTITUTIONAL_API_KEYS.split(',').map(k => k.trim()).filter(Boolean)
        : [])
]);

// Short-lived cache of verified Supabase JWTs (keyed by SHA-256 hash of token)
const _jwtCache = new Map();
const JWT_CACHE_TTL_MS = 60 * 1000;

/**
 * Generates a cryptographically strong institutional API key and registers it.
 */
function generateApiKey() {
    const randomHex = crypto.randomBytes(24).toString('hex');
    const newKey = `jse_live_${randomHex}`;
    VALID_API_KEYS.add(newKey);
    return newKey;
}

/**
 * Validates an Institutional API v1 key strictly against registered keys.
 * Rejects dev/demo keys automatically in production unless explicitly allowlisted via env.
 */
function isAuthorizedApiKey(req) {
    const key = req.headers['x-api-key'] || (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim();
    if (!key) return false;
    if (process.env.NODE_ENV === 'production' && DEV_ONLY_API_KEYS.has(key) && !(process.env.INSTITUTIONAL_API_KEYS || '').includes(key)) {
        return false;
    }
    for (const candidate of VALID_API_KEYS) {
        const a = Buffer.from(String(key));
        const b = Buffer.from(String(candidate));
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
    }
    return false;
}

/**
 * Normalizes any string user ID (including mock/local session IDs) into a valid 36-char PostgreSQL UUID.
 */
function getDbUserId(userId) {
    if (!userId) return '00000000-0000-0000-0000-000000000000';
    const str = String(userId).trim();
    if (str.includes('-') && str.length === 36) {
        return str;
    }
    const cleaned = str.replace(/[^a-f0-9]/gi, '').toLowerCase();
    const padded = cleaned.padEnd(32, '0').slice(0, 32);
    return `${padded.slice(0, 8)}-${padded.slice(8, 12)}-${padded.slice(12, 16)}-${padded.slice(16, 20)}-${padded.slice(20, 32)}`;
}

/**
 * Ensures that the given UUID exists in auth.users in Supabase (for local-handle accounts).
 */
async function ensureDbUserExists(supabaseAdmin, userId) {
    if (!userId || !supabaseAdmin) return;
    try {
        const { error } = await supabaseAdmin.auth.admin.createUser({
            id: userId,
            email: `mock_${userId.slice(0, 8)}@mock-tracker.com`,
            password: crypto.randomBytes(16).toString('hex') + 'A1!',
            email_confirm: true
        });
        if (error) {
            console.log(`[auth-sync] checked/existing user: ${userId} (${error.message})`);
        } else {
            console.log(`[auth-sync] created mock user record: ${userId}`);
        }
    } catch (e) {
        console.error('[auth-sync] failed to ensure user exists:', e.message);
    }
}

function isLocalhostRequest(req) {
    const addr = (req && req.socket && req.socket.remoteAddress) || '';
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1' || addr === '';
}

function isDevLocalFallbackAllowed(req) {
    if (process.env.ALLOW_LOCAL_DEV_AUTH === 'false') return false;
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_DEV_AUTH !== 'true') {
        return false;
    }
    return process.env.ALLOW_LOCAL_DEV_AUTH === 'true' || isLocalhostRequest(req);
}

/**
 * Verifies the caller's identity for /api/user/* and /api/tracker/* endpoints.
 *
 * 1. If `Authorization: Bearer <jwt>` is present, validates the token via `supabaseAdmin.auth.getUser(token)`
 *    and returns the verified `user.id` (ignoring any caller-supplied `user_id` to prevent IDOR).
 * 2. If no Bearer token is provided:
 *    - In production (or when `ALLOW_LOCAL_DEV_AUTH=false`), rejects with 401 Unauthorized.
 *    - In local development on localhost, accepts an explicit `fallbackUserId` (e.g. local sandbox handle
 *      or locally cached dev session), rejecting anonymous empty requests with 401.
 *    - For `requireStrictForUuid: true` (e.g. account deletion), rejects unauthenticated requests targeting
 *      non-local UUID accounts.
 */
async function authenticateUserRequest(req, supabaseAdmin, fallbackUserId, options = {}) {
    const authHeader = (req && req.headers && req.headers['authorization']) || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);

    if (bearerMatch) {
        const token = bearerMatch[1].trim();
        if (!token) {
            return { ok: false, status: 401, error: 'Empty Bearer authorization token.' };
        }

        const cacheKey = crypto.createHash('sha256').update(token).digest('hex');
        const cached = _jwtCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
            return { ok: true, userId: cached.userId, email: cached.email, source: 'jwt' };
        }

        try {
            if (!supabaseAdmin || !supabaseAdmin.auth || typeof supabaseAdmin.auth.getUser !== 'function') {
                return { ok: false, status: 503, error: 'Auth verification service unavailable.' };
            }
            const { data, error } = await supabaseAdmin.auth.getUser(token);
            if (error || !data || !data.user || !data.user.id) {
                return { ok: false, status: 401, error: 'Invalid or expired authorization token.' };
            }
            _jwtCache.set(cacheKey, {
                userId: data.user.id,
                email: data.user.email || null,
                expiresAt: Date.now() + JWT_CACHE_TTL_MS
            });
            // Keep cache bounded
            if (_jwtCache.size > 500) {
                const firstKey = _jwtCache.keys().next().value;
                _jwtCache.delete(firstKey);
            }
            return { ok: true, userId: data.user.id, email: data.user.email || null, source: 'jwt' };
        } catch (err) {
            return { ok: false, status: 401, error: `Token verification failed: ${err.message}` };
        }
    }

    // No Bearer token provided — check local dev fallback policy
    if (!isDevLocalFallbackAllowed(req)) {
        return { ok: false, status: 401, error: 'Authorization Bearer token required.' };
    }

    const rawFallback = (fallbackUserId !== undefined && fallbackUserId !== null) ? String(fallbackUserId).trim() : '';
    if (!rawFallback) {
        return { ok: false, status: 401, error: 'User authentication required (missing Authorization header or user_id).' };
    }

    if (options.requireStrictForUuid) {
        const isLocalHandle = rawFallback.startsWith('local_') || rawFallback.startsWith('local-');
        if (!isLocalHandle) {
            return { ok: false, status: 401, error: 'Verified Authorization Bearer token required for this action.' };
        }
    }

    return {
        ok: true,
        userId: getDbUserId(rawFallback),
        rawUserId: rawFallback,
        source: 'local_dev'
    };
}

function clearJwtCache() {
    _jwtCache.clear();
}

module.exports = {
    VALID_API_KEYS,
    generateApiKey,
    isAuthorizedApiKey,
    getDbUserId,
    ensureDbUserExists,
    authenticateUserRequest,
    clearJwtCache
};
