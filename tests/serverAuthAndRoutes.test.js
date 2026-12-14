/**
 * tests/serverAuthAndRoutes.test.js
 * Automated verification for Phase 2 backend auth middleware and modularized routes:
 * - JWT verification middleware & IDOR prevention
 * - Tracker & Workspace route ownership scoping
 * - Institutional API key validation
 * - Quant API routing
 * - Static file allowlist enforcement
 */

const path = require('path');
const { EventEmitter } = require('events');
const { authenticateUserRequest, clearJwtCache } = require('../server/lib/auth');
const { handleInstitutionalRoutes } = require('../server/routes/institutional');
const { handleQuantRoutes } = require('../server/routes/quant');
const { handleTrackerRoutes } = require('../server/routes/tracker');
const { handleWorkspaceRoutes } = require('../server/routes/workspace');
const { serveStaticAsset } = require('../server/routes/static');

let passed = 0;
let failed = 0;
function assert(cond, msg) {
    if (cond) {
        console.log(`  ✓ [PASS] ${msg}`);
        passed++;
    } else {
        console.error(`  ✗ [FAIL] ${msg}`);
        failed++;
    }
}

function makeReq(method, url, headers = {}, bodyObj = null, remoteAddress = '127.0.0.1') {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = headers;
    req.socket = { remoteAddress };
    req.destroy = () => {};
    if (bodyObj !== null) {
        const raw = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
        process.nextTick(() => {
            req.emit('data', Buffer.from(raw, 'utf8'));
            req.emit('end');
        });
    } else if (method === 'POST') {
        process.nextTick(() => req.emit('end'));
    }
    return req;
}

function makeRes() {
    let resolveDone;
    const done = new Promise(r => { resolveDone = r; });
    const res = {
        statusCode: 0,
        headers: {},
        body: '',
        headersSent: false,
        writeHead(status, headers = {}) {
            this.statusCode = status;
            this.headers = headers;
            this.headersSent = true;
        },
        end(chunk = '') {
            if (chunk) this.body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
            resolveDone(this);
        },
        json() {
            return JSON.parse(this.body || '{}');
        },
        done
    };
    return res;
}

function makeMockSupabase(validTokens = {}) {
    const recordedOps = [];
    const buildChain = (table, op, payload = null) => {
        const filters = [];
        const chain = {
            select() { return chain; },
            eq(col, val) { filters.push([col, val]); return chain; },
            order() { return chain; },
            limit() { return chain; },
            maybeSingle() {
                recordedOps.push({ table, op, payload, filters });
                return Promise.resolve({ data: null, error: null });
            },
            then(resolve, reject) {
                recordedOps.push({ table, op, payload, filters });
                return Promise.resolve({ data: [], error: null }).then(resolve, reject);
            }
        };
        return chain;
    };

    return {
        recordedOps,
        auth: {
            getUserCalls: 0,
            async getUser(token) {
                this.getUserCalls++;
                if (validTokens[token]) {
                    return { data: { user: validTokens[token] }, error: null };
                }
                return { data: { user: null }, error: { message: 'Invalid JWT' } };
            },
            admin: {
                async createUser() { return { error: null }; }
            }
        },
        from(table) {
            return {
                select: () => buildChain(table, 'select'),
                insert: (p) => buildChain(table, 'insert', p),
                upsert: (p) => buildChain(table, 'upsert', p),
                delete: () => buildChain(table, 'delete')
            };
        }
    };
}

async function runTests() {
    console.log('================================================================================');
    console.log('  PHASE 2 SERVER AUTH MIDDLEWARE & MODULAR ROUTES TEST SUITE');
    console.log('================================================================================');

    const VERIFIED_UID = '11111111-2222-3333-4444-555555555555';
    const VICTIM_UID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const mockSb = makeMockSupabase({
        'valid-jwt-token-abc': { id: VERIFIED_UID, email: 'alice@example.com' }
    });

    // --- 1. JWT Auth Middleware Tests ---
    console.log('\n--- 1. JWT AUTHENTICATION MIDDLEWARE ---');
    clearJwtCache();

    const a1 = await authenticateUserRequest(
        makeReq('GET', '/api/user/profile', { authorization: 'Bearer valid-jwt-token-abc' }),
        mockSb,
        VICTIM_UID // attacker tries to spoof victim's user_id
    );
    assert(a1.ok === true && a1.userId === VERIFIED_UID && a1.source === 'jwt', 'Verified JWT overrides spoofed fallback user_id (IDOR prevented)');

    // Second call with same token hits cache
    const callsBefore = mockSb.auth.getUserCalls;
    await authenticateUserRequest(
        makeReq('GET', '/api/user/profile', { authorization: 'Bearer valid-jwt-token-abc' }),
        mockSb,
        VICTIM_UID
    );
    assert(mockSb.auth.getUserCalls === callsBefore, 'JWT verification cache prevents redundant Supabase auth calls');

    const a2 = await authenticateUserRequest(
        makeReq('GET', '/api/user/profile', { authorization: 'Bearer forged-jwt-token' }),
        mockSb,
        VERIFIED_UID
    );
    assert(a2.ok === false && a2.status === 401, 'Invalid Bearer token rejected with 401 Unauthorized');

    const a3 = await authenticateUserRequest(makeReq('GET', '/api/user/profile'), mockSb, '');
    assert(a3.ok === false && a3.status === 401, 'Anonymous request without token or user_id rejected with 401');

    const a4 = await authenticateUserRequest(
        makeReq('POST', '/api/user/delete-account'),
        mockSb,
        VICTIM_UID,
        { requireStrictForUuid: true }
    );
    assert(a4.ok === false && a4.status === 401, 'Unauthenticated destructive action on UUID account rejected with 401');

    const a5 = await authenticateUserRequest(
        makeReq('GET', '/api/user/portfolios', {}, null, '127.0.0.1'),
        mockSb,
        'local_testuser'
    );
    assert(a5.ok === true && a5.source === 'local_dev' && a5.userId.length === 36, 'Localhost dev fallback accepts local_ handle and normalizes UUID');

    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const a6 = await authenticateUserRequest(
        makeReq('GET', '/api/user/portfolios', {}, null, '127.0.0.1'),
        mockSb,
        'local_testuser'
    );
    process.env.NODE_ENV = prevNodeEnv || '';
    assert(a6.ok === false && a6.status === 401, 'Production mode disables local dev fallback and requires Bearer JWT');

    // --- 2. Tracker Routes Ownership Scoping ---
    console.log('\n--- 2. TRACKER ROUTES (/api/tracker/*) ---');
    mockSb.recordedOps.length = 0;
    const resDelTx = makeRes();
    await handleTrackerRoutes(
        makeReq('POST', '/api/tracker/transaction/delete', { authorization: 'Bearer valid-jwt-token-abc' }, { transaction_id: 'tx-99', user_id: VICTIM_UID }),
        resDelTx,
        '/api/tracker/transaction/delete',
        { supabaseAdmin: mockSb }
    );
    await resDelTx.done;
    const delOp = mockSb.recordedOps.find(o => o.table === 'user_transactions' && o.op === 'delete');
    assert(resDelTx.statusCode === 200 && delOp && delOp.filters.some(([c, v]) => c === 'user_id' && v === VERIFIED_UID),
        'POST /api/tracker/transaction/delete enforces verified JWT user_id filter (blocks cross-user delete)');

    const resUnauthTracker = makeRes();
    await handleTrackerRoutes(
        makeReq('GET', '/api/tracker/data', { authorization: 'Bearer bad-token' }),
        resUnauthTracker,
        '/api/tracker/data',
        { supabaseAdmin: mockSb }
    );
    await resUnauthTracker.done;
    assert(resUnauthTracker.statusCode === 401, 'GET /api/tracker/data rejects invalid Bearer token with 401');

    // --- 3. Workspace Routes Ownership Scoping ---
    console.log('\n--- 3. WORKSPACE ROUTES (/api/user/*) ---');
    mockSb.recordedOps.length = 0;
    const resDelAccUnauth = makeRes();
    await handleWorkspaceRoutes(
        makeReq('POST', '/api/user/delete-account', {}, { user_id: VICTIM_UID, confirm: 'DELETE' }),
        resDelAccUnauth,
        '/api/user/delete-account',
        { supabaseAdmin: mockSb }
    );
    await resDelAccUnauth.done;
    assert(resDelAccUnauth.statusCode === 401 && mockSb.recordedOps.length === 0,
        'POST /api/user/delete-account blocks unauthenticated wipe of UUID account');

    mockSb.recordedOps.length = 0;
    const resPortfolios = makeRes();
    await handleWorkspaceRoutes(
        makeReq('GET', `/api/user/portfolios?user_id=${VICTIM_UID}`, { authorization: 'Bearer valid-jwt-token-abc' }),
        resPortfolios,
        '/api/user/portfolios',
        { supabaseAdmin: mockSb }
    );
    await resPortfolios.done;
    assert(resPortfolios.statusCode === 200 && mockSb.recordedOps.every(o => o.filters.some(([c, v]) => c === 'user_id' && v === VERIFIED_UID)),
        'GET /api/user/portfolios queries strictly verified JWT user_id (ignores query spoof)');

    // --- 4. Institutional & Quant Routes ---
    console.log('\n--- 4. INSTITUTIONAL (/api/v1/*) & QUANT (/api/quant/*) ROUTES ---');
    const mockEtfs = [{ ticker: 'STX40', name: 'Satrix 40', issuer: 'Satrix', assetClass: 'SA Equity', ter: 0.1, yield: 3.4 }];

    const resFakeKey = makeRes();
    await handleInstitutionalRoutes(
        makeReq('GET', '/api/v1/etfs', { 'x-api-key': 'jse_live_fabricated_bypass_attempt' }),
        resFakeKey,
        '/api/v1/etfs',
        { getEtfsData: () => mockEtfs }
    );
    await resFakeKey.done;
    assert(resFakeKey.statusCode === 401, 'GET /api/v1/etfs rejects fabricated jse_live_* key with 401');

    const resGenKey = makeRes();
    await handleInstitutionalRoutes(
        makeReq('POST', '/api/v1/api-keys', {}, { name: 'Audit Client' }),
        resGenKey,
        '/api/v1/api-keys',
        { getEtfsData: () => mockEtfs }
    );
    await resGenKey.done;
    const generatedKey = resGenKey.json().apiKey;
    assert(resGenKey.statusCode === 201 && generatedKey && generatedKey.startsWith('jse_live_'), 'POST /api/v1/api-keys registers a fresh cryptographic key');

    const resValidKey = makeRes();
    await handleInstitutionalRoutes(
        makeReq('GET', '/api/v1/etfs', { 'x-api-key': generatedKey }),
        resValidKey,
        '/api/v1/etfs',
        { getEtfsData: () => mockEtfs }
    );
    await resValidKey.done;
    assert(resValidKey.statusCode === 200 && resValidKey.json().count === 1, 'GET /api/v1/etfs accepts registered key and returns ETFs');

    const resQuant = makeRes();
    await handleQuantRoutes(
        makeReq('GET', '/api/quant/benchmarks'),
        resQuant,
        '/api/quant/benchmarks',
        { getQuantEngine: () => null, setQuantEngine: () => {} }
    );
    await resQuant.done;
    assert(resQuant.statusCode === 200 && resQuant.json().benchmarks.length >= 5, 'GET /api/quant/benchmarks returns benchmark catalog');

    // --- 5. Static Allowlist Route ---
    console.log('\n--- 5. STATIC FILE ALLOWLIST ---');
    const rootDir = path.resolve(__dirname, '..');
    for (const blocked of ['/.env', '/server.js', '/server/lib/auth.js', '/fastapi_app.py', '/.git/config']) {
        const r = makeRes();
        serveStaticAsset(makeReq('GET', blocked), r, blocked, rootDir);
        await r.done;
        assert(r.statusCode === 403, `Static route blocks ${blocked} with 403 Forbidden`);
    }
    const rOk = makeRes();
    serveStaticAsset(makeReq('GET', '/js/core/utils.js'), rOk, '/js/core/utils.js', rootDir);
    await rOk.done;
    assert(rOk.statusCode === 200 && rOk.body.includes('escapeHtml'), 'Static route serves allowlisted /js/core/utils.js with 200 OK');

    // --- 6. Consolidated SPA Shell Routing (Phase 3) ---
    console.log('\n--- 6. CONSOLIDATED SPA SHELL ROUTING (app.html) ---');
    const spaSamples = ['/dashboard.html', '/tracker.html', '/sens.html', '/data-quality.html', '/reports.html', '/wizard.html', '/explorer.html', '/optimizer.html', '/portfolios.html', '/backtester.html', '/currencies.html', '/institutional.html', '/pricing.html'];
    for (const route of spaSamples) {
        const rSpa = makeRes();
        serveStaticAsset(makeReq('GET', route), rSpa, route, rootDir);
        await rSpa.done;
        assert(
            rSpa.statusCode === 200 &&
            rSpa.body.includes('id="tracker-panel"') &&
            rSpa.body.includes('id="command-centre-panel"') &&
            rSpa.body.includes('id="data-quality-panel"') &&
            rSpa.body.includes('id="reports-panel"') &&
            rSpa.body.includes('id="wizard-panel"') &&
            rSpa.body.includes('id="opt-objective-function"') &&
            rSpa.body.includes('id="floating-compare-dock"'),
            `SPA route ${route} serves unified canonical app.html shell with all panels`
        );
    }

    console.log('\n================================================================================');
    console.log(`  PHASE 2 TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
    console.log('================================================================================');
    if (failed > 0) process.exit(1);
}

runTests().catch(err => {
    console.error('Phase 2 test suite crashed:', err);
    process.exit(1);
});
