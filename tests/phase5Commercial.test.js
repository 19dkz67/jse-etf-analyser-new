/**
 * tests/phase5Commercial.test.js
 * JSE ETF Portfolio Intelligence Platform — Phase 5 Commercialisation Test Suite
 *
 * Validates:
 * 1. Config-driven 5-tier ZAR catalog (/api/payfast/plans) & Vercel <= 12 function budget
 * 2. Free trials, promo discounts, 15% SA VAT tax invoices & .md invoice download
 * 3. Server-side entitlement gating & PayFast MD5 signature integrity
 * 4. Subscription cancellation lifecycle
 * 5. AI credit metering, usage analytics & 402 quota enforcement
 * 6. Customer onboarding, POPIA consent audit trail, Section 23 export & Section 24 erasure
 * 7. /account.html consolidated SPA shell routing
 */

process.env.DISABLE_COMMERCIAL_DISK_PERSIST = 'true';

const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const { handlePayFastRoutes, generatePayFastSignature, getPayFastConfig } = require('../server/routes/payfast');
const { handleWorkspaceRoutes } = require('../server/routes/workspace');
const { serveStaticAsset } = require('../server/routes/static');
const { __resetCommercialStoreForTests } = require('../server/lib/commercialStore');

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

function makeReq(method, url, headers = {}, bodyObj = null) {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost:3000', ...headers };
    req.socket = { remoteAddress: '127.0.0.1' };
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

async function callPayfast(method, url, body = null) {
    const safeUrl = url.split('?')[0];
    const req = makeReq(method, url, {}, body);
    const res = makeRes();
    const handled = await handlePayFastRoutes(req, res, safeUrl, { supabaseAdmin: null });
    assert(handled === true, `PayFast router handled ${method} ${safeUrl}`);
    await res.done;
    return res;
}

async function callWorkspace(method, url, body = null) {
    const safeUrl = url.split('?')[0];
    const req = makeReq(method, url, {}, body);
    const res = makeRes();
    const handled = await handleWorkspaceRoutes(req, res, safeUrl, { supabaseAdmin: null });
    assert(handled === true, `Workspace router handled ${method} ${safeUrl}`);
    await res.done;
    return res;
}

async function run() {
    console.log('================================================================================');
    console.log('  JSE ETF INTELLIGENCE PLATFORM — PHASE 5 COMMERCIALISATION TEST SUITE');
    console.log('================================================================================');

    __resetCommercialStoreForTests();
    const uid = 'usr_phase5_test_001';

    // 1. Config-driven 5 ZAR plans & Vercel function count check
    console.log('\n--- 1. CONFIG-DRIVEN ZAR PLANS & VERCEL FUNCTION BUDGET ---');
    const plansRes = await callPayfast('GET', '/api/payfast/plans');
    assert(plansRes.statusCode === 200, 'GET /api/payfast/plans returns 200');
    const plansBody = plansRes.json();
    assert(plansBody.currency === 'ZAR', 'Plans currency is ZAR');
    assert(plansBody.vat_included_pct === 15.0, 'SA VAT is 15%');
    assert(plansBody.plans.length === 5, 'All 5 commercial plans returned');
    const byCode = Object.fromEntries(plansBody.plans.map(p => [p.code, p]));
    assert(byCode.free.monthly_price_zar === 0, 'Free tier is R0/mo');
    assert(byCode.investor.monthly_price_zar === 99, 'Investor tier is R99/mo');
    assert(byCode.professional.monthly_price_zar === 249, 'Professional tier is R249/mo');
    assert(byCode.advisor.monthly_price_zar === 999, 'Advisor tier is R999/mo');
    assert(byCode.enterprise.is_custom === true, 'Enterprise tier is custom quote');

    // Count Vercel serverless functions under api/ (excluding _handlers & _lib)
    const apiDir = path.resolve(__dirname, '..', 'api');
    const countFunctions = (dir) => {
        let count = 0;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('_')) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) count += countFunctions(full);
            else if (entry.name.endsWith('.js')) count += 1;
        }
        return count;
    };
    const fnCount = countFunctions(apiDir);
    assert(fnCount <= 12, `Vercel serverless function count (${fnCount}) stays within Hobby 12-function limit`);

    // 2. Entitlement gating (free -> denied, professional -> allowed)
    console.log('\n--- 2. ENTITLEMENTS, FREE TRIAL & PROMO SUBSCRIPTION ---');
    const entFree = await callPayfast('GET', `/api/payfast/entitlement/markowitz_mpt?user_id=${uid}`);
    assert(entFree.statusCode === 200 && entFree.json().allowed === false, 'Free tier is denied markowitz_mpt');

    const trialRes = await callPayfast('POST', '/api/payfast/subscribe', {
        user_id: uid,
        user_email: 'sipho@example.co.za',
        plan_code: 'investor',
        billing_cycle: 'monthly',
        start_trial: true
    });
    assert(trialRes.statusCode === 200, '14-day free trial activation returns 200');
    const trialBody = trialRes.json();
    assert(trialBody.subscription.status === 'trialing', 'Subscription status is trialing');
    assert(Boolean(trialBody.subscription.trial_ends_at), 'trial_ends_at timestamp is set');
    assert(trialBody.invoice.amount_zar === 0 && trialBody.invoice.status === 'trial', 'Trial invoice is R0 with status=trial');

    const proRes = await callPayfast('POST', '/api/payfast/subscribe', {
        user_id: uid,
        user_email: 'sipho@example.co.za',
        plan_code: 'professional',
        billing_cycle: 'annual',
        promo_code: 'LAUNCH2026',
        start_trial: false
    });
    assert(proRes.statusCode === 200, 'Annual Professional upgrade with LAUNCH2026 returns 200');
    const proBody = proRes.json();
    assert(proBody.invoice.amount_zar === 1999, 'LAUNCH2026 (20% off R2,499) bills R1,999');
    const expectedVat = Number((1999 * (0.15 / 1.15)).toFixed(2));
    assert(proBody.invoice.vat_zar === expectedVat, `15% SA VAT calculated accurately (R${expectedVat})`);
    assert(proBody.ai_credits_balance >= 500, 'Professional upgrade allocates >= 500 AI credits');
    assert(Boolean(proBody.checkout && proBody.checkout.signed_fields), 'Signed PayFast checkout payload generated');

    const cfg = getPayFastConfig();
    const expectedSig = generatePayFastSignature(proBody.checkout.signed_fields, cfg.passphrase).signature;
    assert(proBody.checkout.signed_fields.signature === expectedSig, 'PayFast MD5 checkout signature matches official algorithm');

    const entPro = await callPayfast('GET', `/api/payfast/entitlement/markowitz_mpt?user_id=${uid}`);
    assert(entPro.json().allowed === true, 'Professional tier unlocks markowitz_mpt');

    // 3. ZAR Tax Invoice History & Markdown Download
    console.log('\n--- 3. TAX INVOICES & SUBSCRIPTION CANCELLATION ---');
    const invListRes = await callPayfast('GET', `/api/payfast/invoices?user_id=${uid}`);
    assert(invListRes.statusCode === 200 && invListRes.json().invoices.length >= 2, 'Invoice history lists trial & paid invoices');

    const invId = proBody.invoice.id;
    const dlRes = await callPayfast('GET', `/api/payfast/invoices/${invId}/download?user_id=${uid}`);
    assert(dlRes.statusCode === 200, 'Invoice download returns 200');
    assert(dlRes.body.includes('TAX INVOICE'), 'Downloaded invoice contains TAX INVOICE header');
    assert(dlRes.body.includes('South African VAT (15%)'), 'Downloaded invoice includes 15% SA VAT line');
    assert(dlRes.body.includes(proBody.invoice.invoice_number), 'Downloaded invoice contains invoice number');

    const cancelRes = await callPayfast('POST', '/api/payfast/cancel', { user_id: uid, immediate: false });
    assert(cancelRes.statusCode === 200 && cancelRes.json().cancel_at_period_end === true, 'Cancellation schedules cancel_at_period_end');

    // 4. AI Credits Metering & 402 Enforcement
    console.log('\n--- 4. AI CREDIT METERING & QUOTA ENFORCEMENT ---');
    const consumeOk = await callWorkspace('POST', '/api/user/ai-credits/consume', {
        user_id: uid,
        action: 'research_copilot',
        ticker: 'STX40',
        estimated_cost_usd: 0.0021,
        enforce: true
    });
    assert(consumeOk.statusCode === 200 && consumeOk.json().credits_used === 3, 'Consuming research_copilot deducts 3 credits');

    const consumeExhaust = await callWorkspace('POST', '/api/user/ai-credits/consume', {
        user_id: uid,
        action: 'deep_etf_dossier',
        credits: 999999,
        enforce: true
    });
    assert(consumeExhaust.statusCode === 402, 'Enforced quota exhaustion rejects with HTTP 402');

    const usageRes = await callWorkspace('GET', `/api/user/ai-usage?user_id=${uid}`);
    assert(usageRes.statusCode === 200, 'GET /api/user/ai-usage returns 200');
    const usageBody = usageRes.json();
    assert(usageBody.cost_analytics.total_calls_tracked === 1, 'Tracked AI call count is 1');
    assert(usageBody.ledger.length >= 2, 'Credit ledger records grants and consumption');

    // 5. Onboarding & POPIA Compliance
    console.log('\n--- 5. ONBOARDING & POPIA GOVERNANCE ---');
    const onbRes = await callWorkspace('POST', '/api/user/onboarding', {
        user_id: uid,
        mandate: 'core_tfsa',
        experience: 'investor',
        popia_accepted: true
    });
    assert(onbRes.statusCode === 200 && onbRes.json().onboarding.mandate === 'core_tfsa', 'Onboarding saves investor mandate');

    const popiaGet = await callWorkspace('GET', `/api/user/popia/consents?user_id=${uid}`);
    assert(popiaGet.statusCode === 200 && popiaGet.json().consents.privacy_popia.granted === true, 'Onboarding auto-recorded privacy_popia consent');

    const popiaBad = await callWorkspace('POST', '/api/user/popia/consents', {
        user_id: uid,
        consent_type: 'unknown_scope',
        granted: true
    });
    assert(popiaBad.statusCode === 400, 'Invalid POPIA consent_type rejected with 400');

    const exportRes = await callWorkspace('GET', `/api/user/popia/export-data?user_id=${uid}`);
    assert(exportRes.statusCode === 200 && exportRes.json().popia_export_version === '2026.1', 'POPIA Section 23 JSON export returns 200');
    assert(exportRes.json().invoices.length >= 2, 'POPIA export includes user invoices');

    const eraseReject = await callWorkspace('POST', '/api/user/popia/erase', { user_id: uid, confirm: false });
    assert(eraseReject.statusCode === 400, 'POPIA erasure rejects confirm=false with 400');

    const eraseOk = await callWorkspace('POST', '/api/user/popia/erase', { user_id: uid, confirm: true });
    assert(eraseOk.statusCode === 200 && eraseOk.json().status === 'erased', 'POPIA Section 24 erasure succeeds with confirm=true');

    // 6. /account.html SPA route serves app.html
    console.log('\n--- 6. SPA SHELL ROUTING FOR /account.html ---');
    const rootDir = path.resolve(__dirname, '..');
    const staticReq = makeReq('GET', '/account.html');
    const staticRes = makeRes();
    serveStaticAsset(staticReq, staticRes, '/account.html', rootDir);
    await staticRes.done;
    assert(staticRes.statusCode === 200 && staticRes.body.includes('id="account-panel"'), '/account.html serves app.html containing #account-panel');

    console.log('\n================================================================================');
    console.log(`  PHASE 5 COMMERCIALISATION SUMMARY: ${passed} passed, ${failed} failed`);
    console.log('================================================================================');
    if (failed > 0) process.exit(1);
}

run().catch(err => {
    console.error('Fatal test error:', err);
    process.exit(1);
});
