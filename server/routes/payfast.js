/**
 * server/routes/payfast.js
 * PayFast South Africa Payment Gateway Integration (Custom Integration + Subscriptions + ITN)
 *
 * Supports all official PayFast South Africa payment methods:
 *   - ""   : All Enabled PayFast Methods (recommended — shows all active SA rails)
 *   - "cc" : Credit / Cheque Card (Visa, Mastercard, Amex) — recurring & once-off
 *   - "dc" : Debit Card (SA Visa/Mastercard Debit) — recurring & once-off
 *   - "ef" : Instant EFT (Capitec Pay, FNB, Standard Bank, Absa, Nedbank, Investec, TymeBank)
 *   - "ss" : SnapScan QR
 *   - "mp" : Scan to Pay / Masterpass QR
 *   - "ap" : Apple Pay
 *   - "sp" : Samsung Pay
 *   - "mc" : Mobicred (SA Revolving Credit / BNPL)
 *   - "sc" : SCode (Pay at Checkers, Shoprite, Pick n Pay, Usave)
 *
 * Environment Variables:
 *   PAYFAST_MERCHANT_ID   - Live Merchant ID (defaults to official PayFast sandbox 10000100)
 *   PAYFAST_MERCHANT_KEY  - Live Merchant Key (defaults to official PayFast sandbox 46f0cd694581a)
 *   PAYFAST_PASSPHRASE    - Passphrase configured in PayFast Dashboard (sandbox default jt7NOE43FZPn)
 *   PAYFAST_SANDBOX       - "false" for live www.payfast.co.za; defaults to "true" when live creds absent
 *   APP_BASE_URL          - Optional override for return_url / cancel_url / notify_url
 *
 * Endpoints:
 *   GET  /api/payfast/config          - Returns gateway mode & supported SA payment methods
 *   POST /api/payfast/validate-promo  - Authoritative promo validation (also /api/purchase/validate-promo)
 *   POST /api/payfast/checkout        - Builds & MD5-signs PayFast form payload
 *   POST /api/payfast/itn             - PayFast Instant Transaction Notification webhook
 *   GET  /api/payfast/status          - Lookup payment record by m_payment_id
 */

const crypto = require('crypto');
const { sendJson, readJsonBody, parseQueryParams } = require('../lib/http');
const {
    listCommercialPlans,
    getOrCreateSubscription,
    checkFeatureEntitlement,
    subscribeOrChangePlan,
    cancelSubscription,
    reconcilePayFastItn,
    listInvoices,
    getInvoiceById,
    renderTaxInvoiceMarkdown
} = require('../lib/commercialStore');

const SANDBOX_MERCHANT_ID = '10000100';
const SANDBOX_MERCHANT_KEY = '46f0cd694581a';
const SANDBOX_PASSPHRASE = 'jt7NOE43FZPn';

// Authoritative server-side ZAR pricing catalog (mirrors js/core/pricing.js)
const SERVER_PLANS = {
    investor: {
        id: 'investor',
        name: 'Investor',
        monthlyPrice: 99,
        annualPrice: 999,
        description: 'JSE ETF Analyzer Investor Tier — Look-Through X-Ray, Overlap, Tracker & Alerts'
    },
    professional: {
        id: 'professional',
        name: 'Professional',
        monthlyPrice: 249,
        annualPrice: 2499,
        description: 'JSE ETF Analyzer Professional Tier — Markowitz MPT, HRP, Black-Litterman & Reg 28'
    },
    advisor: {
        id: 'advisor',
        name: 'Advisor',
        monthlyPrice: 999,
        annualPrice: 9999,
        description: 'JSE ETF Analyzer Advisor Tier — Multi-Client Vaults, White-Label PDFs & RBAC'
    }
};

const SERVER_PROMOS = {
    LAUNCH2026: {
        code: 'LAUNCH2026',
        discountPercent: 20,
        description: 'Official Platform Launch: 20% discount across all annual and monthly tiers.',
        applicablePlans: ['investor', 'professional', 'advisor']
    },
    FPI: {
        code: 'FPI',
        discountPercent: 25,
        description: 'Financial Planning Institute (FPI) Member Rebate: 25% discount on Professional and Advisor suites.',
        applicablePlans: ['professional', 'advisor']
    },
    STUDENT: {
        code: 'STUDENT',
        discountPercent: 50,
        description: 'Academic & Student Quantitative Grant: 50% discount on Investor and Professional tiers.',
        applicablePlans: ['investor', 'professional']
    }
};

const PAYFAST_PAYMENT_METHODS = [
    {
        code: '',
        id: 'all',
        label: 'All PayFast SA Methods',
        shortLabel: 'All SA Methods',
        subtitle: 'Choose Card, Instant EFT, Capitec Pay, SnapScan, QR, or Wallets on PayFast',
        supportsRecurring: true,
        badge: 'Recommended',
        icon: 'sparkles'
    },
    {
        code: 'cc',
        id: 'credit_card',
        label: 'Credit / Cheque Card',
        shortLabel: 'Credit Card',
        subtitle: 'Visa, Mastercard, American Express (3D Secure)',
        supportsRecurring: true,
        badge: 'Auto-Renew',
        icon: 'credit-card'
    },
    {
        code: 'dc',
        id: 'debit_card',
        label: 'Debit Card',
        shortLabel: 'Debit Card',
        subtitle: 'South African Visa & Mastercard Debit Cards',
        supportsRecurring: true,
        badge: 'Auto-Renew',
        icon: 'credit-card'
    },
    {
        code: 'ef',
        id: 'instant_eft',
        label: 'Instant EFT',
        shortLabel: 'Instant EFT',
        subtitle: 'Capitec Pay, FNB, Standard Bank, Absa, Nedbank, Investec, TymeBank',
        supportsRecurring: false,
        badge: 'No Card Needed',
        icon: 'landmark'
    },
    {
        code: 'ss',
        id: 'snapscan',
        label: 'SnapScan',
        shortLabel: 'SnapScan',
        subtitle: 'Scan QR with the SnapScan mobile app',
        supportsRecurring: false,
        badge: 'QR Wallet',
        icon: 'qr-code'
    },
    {
        code: 'mp',
        id: 'scan_to_pay',
        label: 'Scan to Pay / Masterpass',
        shortLabel: 'Scan to Pay',
        subtitle: 'Bank app QR & Masterpass South Africa',
        supportsRecurring: false,
        badge: 'QR Wallet',
        icon: 'smartphone'
    },
    {
        code: 'ap',
        id: 'apple_pay',
        label: 'Apple Pay',
        shortLabel: 'Apple Pay',
        subtitle: 'Express biometric checkout on Safari & iOS',
        supportsRecurring: false,
        badge: 'Express',
        icon: 'smartphone'
    },
    {
        code: 'sp',
        id: 'samsung_pay',
        label: 'Samsung Pay',
        shortLabel: 'Samsung Pay',
        subtitle: 'Express wallet checkout on Samsung devices',
        supportsRecurring: false,
        badge: 'Express',
        icon: 'smartphone'
    },
    {
        code: 'mc',
        id: 'mobicred',
        label: 'Mobicred',
        shortLabel: 'Mobicred',
        subtitle: 'SA revolving online credit instalments',
        supportsRecurring: false,
        badge: 'BNPL',
        icon: 'wallet'
    },
    {
        code: 'sc',
        id: 'scode',
        label: 'SCode Retail Pay',
        shortLabel: 'SCode',
        subtitle: 'Pay in-store at Checkers, Shoprite, Pick n Pay & Usave',
        supportsRecurring: false,
        badge: 'Retail Cash',
        icon: 'store'
    }
];

const VALID_METHOD_CODES = new Set(PAYFAST_PAYMENT_METHODS.map(m => m.code));
const METHOD_ID_TO_CODE = new Map(PAYFAST_PAYMENT_METHODS.map(m => [m.id, m.code]));
const RECURRING_CAPABLE_CODES = new Set(['', 'cc', 'dc']);

function normalizePaymentMethodCode(raw) {
    const clean = String(raw ?? '').trim().toLowerCase();
    if (VALID_METHOD_CODES.has(clean)) return clean;
    if (METHOD_ID_TO_CODE.has(clean)) return METHOD_ID_TO_CODE.get(clean);
    return null;
}

// In-memory store for warm instances (paired with Supabase persistence when available)
const paymentStore = new Map();

function getPayFastConfig() {
    const hasLiveCreds = Boolean(process.env.PAYFAST_MERCHANT_ID && process.env.PAYFAST_MERCHANT_KEY);
    const sandboxFlag = process.env.PAYFAST_SANDBOX;
    const isSandbox = sandboxFlag !== undefined
        ? String(sandboxFlag).toLowerCase() !== 'false'
        : !hasLiveCreds;

    const merchantId = isSandbox
        ? (process.env.PAYFAST_SANDBOX_MERCHANT_ID || SANDBOX_MERCHANT_ID)
        : String(process.env.PAYFAST_MERCHANT_ID).trim();

    const merchantKey = isSandbox
        ? (process.env.PAYFAST_SANDBOX_MERCHANT_KEY || SANDBOX_MERCHANT_KEY)
        : String(process.env.PAYFAST_MERCHANT_KEY).trim();

    const passphrase = isSandbox
        ? (process.env.PAYFAST_SANDBOX_PASSPHRASE !== undefined ? process.env.PAYFAST_SANDBOX_PASSPHRASE : SANDBOX_PASSPHRASE)
        : (process.env.PAYFAST_PASSPHRASE || '');

    const host = isSandbox ? 'sandbox.payfast.co.za' : 'www.payfast.co.za';

    return {
        isSandbox,
        mode: isSandbox ? 'sandbox' : 'live',
        hasLiveCreds,
        merchantId,
        merchantKey,
        passphrase: String(passphrase || '').trim(),
        processUrl: `https://${host}/eng/process`,
        validateUrl: `https://${host}/eng/query/validate`,
        host
    };
}

/**
 * PHP-compatible URL encoding required by PayFast South Africa MD5 signature specification:
 * - Spaces encoded as '+'
 * - Uppercase percent-encoding hex digits
 * - Encodes ! ' ( ) * to match PHP urlencode()
 */
function pfUrlEncode(value) {
    return encodeURIComponent(String(value).trim())
        .replace(/%20/g, '+')
        .replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

/**
 * Builds PayFast parameter string in exact insertion order and computes MD5 signature.
 * @param {Array<[string, string]> | Record<string, string>} fields
 * @param {string} passphrase
 * @returns {{ paramString: string, signature: string }}
 */
function generatePayFastSignature(fields, passphrase = '') {
    const entries = Array.isArray(fields) ? fields : Object.entries(fields);
    const parts = [];
    for (const [key, rawVal] of entries) {
        if (key === 'signature') continue;
        if (rawVal === undefined || rawVal === null) continue;
        const trimmed = String(rawVal).trim();
        if (trimmed === '') continue;
        parts.push(`${key}=${pfUrlEncode(trimmed)}`);
    }
    let paramString = parts.join('&');
    if (passphrase && String(passphrase).trim() !== '') {
        paramString += `&passphrase=${pfUrlEncode(passphrase)}`;
    }
    const signature = crypto.createHash('md5').update(paramString).digest('hex');
    return { paramString, signature };
}

function validatePromoServer(code, planId = '') {
    const clean = String(code || '').trim().toUpperCase();
    if (!clean) {
        return { valid: false, discount_percent: 0, code: '', message: 'Please enter a promotional code.' };
    }
    const promo = SERVER_PROMOS[clean];
    if (!promo) {
        return { valid: false, discount_percent: 0, code: clean, message: `Invalid code "${clean}". Please verify spelling.` };
    }
    const cleanPlan = String(planId || '').trim().toLowerCase();
    if (cleanPlan && !promo.applicablePlans.includes(cleanPlan)) {
        return {
            valid: false,
            discount_percent: 0,
            code: clean,
            message: `Code "${clean}" is only applicable to ${promo.applicablePlans.join(', ')} tiers.`
        };
    }
    return {
        valid: true,
        code: promo.code,
        discount_percent: promo.discountPercent,
        description: promo.description,
        message: `Success! ${promo.discountPercent}% discount applied (${promo.code}).`
    };
}

function resolveBaseUrl(req) {
    if (process.env.APP_BASE_URL) {
        return String(process.env.APP_BASE_URL).replace(/\/+$/, '');
    }
    const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    const host = (req.headers['x-forwarded-host'] || req.headers.host || 'localhost:8080').split(',')[0].trim();
    return `${proto}://${host}`;
}

function readRawBody(req, maxBytes = 256 * 1024) {
    if (req && req.body !== undefined && req.body !== null) {
        if (typeof req.body === 'string') return Promise.resolve(req.body);
        if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
        if (typeof req.body === 'object') {
            return Promise.resolve(new URLSearchParams(req.body).toString());
        }
    }
    return new Promise((resolve, reject) => {
        let data = '';
        req.on('data', chunk => {
            data += chunk.toString('utf8');
            if (Buffer.byteLength(data, 'utf8') > maxBytes) {
                if (typeof req.destroy === 'function') req.destroy();
                reject(new Error('Payload Too Large'));
            }
        });
        req.on('end', () => resolve(data));
        req.on('error', reject);
    });
}

function parseFormUrlEncodedOrdered(raw) {
    const entries = [];
    if (!raw) return entries;
    for (const pair of String(raw).split('&')) {
        if (!pair) continue;
        const eqIdx = pair.indexOf('=');
        const k = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
        const v = eqIdx === -1 ? '' : pair.slice(eqIdx + 1);
        const decodedKey = decodeURIComponent(k.replace(/\+/g, ' '));
        const decodedVal = decodeURIComponent(v.replace(/\+/g, ' '));
        entries.push([decodedKey, decodedVal]);
    }
    return entries;
}

function getNextBillingDateIso(cycle) {
    const d = new Date();
    if (cycle === 'annual') {
        d.setFullYear(d.getFullYear() + 1);
    } else {
        d.setMonth(d.getMonth() + 1);
    }
    return d.toISOString().slice(0, 10);
}

async function persistSubscriptionToSupabase(supabaseAdmin, record) {
    if (!supabaseAdmin || !record?.user_id) return;
    const uid = String(record.user_id).trim();
    // Only persist to Supabase preferences when user_id is a valid UUID
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(uid)) return;
    try {
        const { data: existing } = await supabaseAdmin
            .from('user_preferences')
            .select('preferences')
            .eq('user_id', uid)
            .maybeSingle();
        const prevPrefs = (existing && existing.preferences && typeof existing.preferences === 'object')
            ? existing.preferences
            : {};
        const nextPrefs = {
            ...prevPrefs,
            subscription: {
                plan_id: record.plan_id,
                plan_name: record.plan_name,
                billing_cycle: record.billing_cycle,
                status: record.status,
                gateway: 'payfast_za',
                mode: record.mode,
                m_payment_id: record.m_payment_id,
                pf_payment_id: record.pf_payment_id || null,
                token: record.token || null,
                payment_method: record.payment_method,
                amount_zar: record.effective_price,
                updated_at: new Date().toISOString()
            }
        };
        await supabaseAdmin
            .from('user_preferences')
            .upsert({ user_id: uid, preferences: nextPrefs, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    } catch (e) {
        console.warn('[payfast] Non-fatal Supabase preference sync error:', e.message);
    }
}

async function handlePayFastRoutes(req, res, safeUrl, ctx = {}) {
    if (!safeUrl.startsWith('/api/payfast') && !safeUrl.startsWith('/api/purchase')) {
        return false;
    }

    const cfg = getPayFastConfig();

    // 1. GET /api/payfast/config
    if (safeUrl === '/api/payfast/config' && req.method === 'GET') {
        sendJson(req, res, 200, {
            gateway: 'payfast_za',
            mode: cfg.mode,
            is_sandbox: cfg.isSandbox,
            currency: 'ZAR',
            process_url: cfg.processUrl,
            payment_methods: PAYFAST_PAYMENT_METHODS,
            plans: SERVER_PLANS
        });
        return true;
    }

    // 1B. Phase 5 — GET /api/payfast/plans (authoritative config-driven 5-tier ZAR catalog)
    if (safeUrl === '/api/payfast/plans' && req.method === 'GET') {
        sendJson(req, res, 200, {
            ...listCommercialPlans(),
            gateway: 'payfast_za',
            mode: cfg.mode,
            payment_methods: PAYFAST_PAYMENT_METHODS
        });
        return true;
    }

    // 1C. Phase 5 — GET /api/payfast/subscription
    if (safeUrl === '/api/payfast/subscription' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const userId = String(query.user_id || req.headers['x-user-id'] || 'guest_sandbox').trim();
        sendJson(req, res, 200, getOrCreateSubscription(userId));
        return true;
    }

    // 1D. Phase 5 — GET /api/payfast/entitlement/:feature
    if (safeUrl.startsWith('/api/payfast/entitlement/') && req.method === 'GET') {
        const featureKey = decodeURIComponent(safeUrl.slice('/api/payfast/entitlement/'.length)).trim();
        const query = parseQueryParams(req.url);
        const userId = String(query.user_id || req.headers['x-user-id'] || 'guest_sandbox').trim();
        sendJson(req, res, 200, checkFeatureEntitlement(userId, featureKey));
        return true;
    }

    // 1E. Phase 5 — POST /api/payfast/subscribe (trials, plan switching, 15% SA VAT invoice + signed PayFast payload)
    if (safeUrl === '/api/payfast/subscribe' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const userId = String(body?.user_id || req.headers['x-user-id'] || 'guest_sandbox').trim();
            const userEmail = String(body?.user_email || '').trim();
            const planCode = String(body?.plan_code || body?.plan_id || 'investor').trim().toLowerCase();
            const billingCycle = String(body?.billing_cycle || 'monthly').trim().toLowerCase() === 'annual' ? 'annual' : 'monthly';
            const promoCode = String(body?.promo_code || '').trim().toUpperCase();
            const promoCheck = promoCode ? validatePromoServer(promoCode, planCode) : { valid: false, discount_percent: 0 };

            const resObj = subscribeOrChangePlan({
                userId,
                userEmail,
                planCode,
                billingCycle,
                gateway: String(body?.gateway || 'payfast_za'),
                startTrial: Boolean(body?.start_trial),
                promoDiscountPercent: promoCheck.valid ? promoCheck.discount_percent : 0,
                promoCode: promoCheck.valid ? promoCheck.code : null
            });

            let checkout = null;
            if (resObj.effective_price_zar > 0 && SERVER_PLANS[planCode]) {
                const amountFormatted = resObj.effective_price_zar.toFixed(2);
                const mPaymentId = resObj.invoice.invoice_number;
                const orderedFields = [
                    ['merchant_id', cfg.merchantId],
                    ['merchant_key', cfg.merchantKey],
                    ['m_payment_id', mPaymentId],
                    ['amount', amountFormatted],
                    ['item_name', `JSE ETF Analyzer — ${resObj.plan.name} (${billingCycle === 'annual' ? 'Annual' : 'Monthly'})`],
                    ['email_address', userEmail || `${userId}@jse-etf.local`],
                    ['subscription_type', '1'],
                    ['frequency', billingCycle === 'annual' ? '6' : '3'],
                    ['cycles', '0']
                ];
                const { signature } = generatePayFastSignature(orderedFields, cfg.passphrase);
                orderedFields.push(['signature', signature]);
                checkout = {
                    gateway: 'payfast_za',
                    sandbox_mode: cfg.isSandbox,
                    checkout_url: cfg.processUrl,
                    signed_fields: Object.fromEntries(orderedFields)
                };
            }

            if (ctx.supabaseAdmin && userId) {
                await persistSubscriptionToSupabase(ctx.supabaseAdmin, {
                    user_id: userId,
                    plan_id: resObj.subscription.plan_code,
                    plan_name: resObj.subscription.plan_name,
                    billing_cycle: resObj.subscription.billing_cycle,
                    status: resObj.subscription.status,
                    mode: cfg.mode,
                    m_payment_id: resObj.invoice.invoice_number,
                    payment_method: 'all',
                    effective_price: resObj.invoice.amount_zar
                });
            }

            sendJson(req, res, 200, { ...resObj, checkout });
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // 1F. Phase 5 — POST /api/payfast/cancel
    if (safeUrl === '/api/payfast/cancel' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const userId = String(body?.user_id || req.headers['x-user-id'] || 'guest_sandbox').trim();
            sendJson(req, res, 200, cancelSubscription(userId, Boolean(body?.immediate)));
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { error: err.message });
        }
        return true;
    }

    // 1G. Phase 5 — GET /api/payfast/invoices & /api/payfast/invoices/:id/download
    if (safeUrl === '/api/payfast/invoices' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const userId = String(query.user_id || req.headers['x-user-id'] || 'guest_sandbox').trim();
        sendJson(req, res, 200, { invoices: listInvoices(userId) });
        return true;
    }

    const invoiceDlMatch = safeUrl.match(/^\/api\/payfast\/invoices\/([^/]+)\/download$/);
    if (invoiceDlMatch && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const userId = String(query.user_id || req.headers['x-user-id'] || 'guest_sandbox').trim();
        const invoiceId = decodeURIComponent(invoiceDlMatch[1]);
        const inv = getInvoiceById(userId, invoiceId);
        if (!inv) {
            sendJson(req, res, 404, { error: 'Invoice not found' });
            return true;
        }
        const md = renderTaxInvoiceMarkdown(inv);
        res.writeHead(200, {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': `attachment; filename="${inv.invoice_number}.md"`
        });
        res.end(md);
        return true;
    }

    // 2. POST /api/payfast/validate-promo & legacy /api/purchase/validate-promo
    if ((safeUrl === '/api/payfast/validate-promo' || safeUrl === '/api/purchase/validate-promo') && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const result = validatePromoServer(body?.code, body?.plan_id);
            sendJson(req, res, 200, result);
        } catch (err) {
            sendJson(req, res, err.statusCode || 400, { valid: false, discount_percent: 0, message: err.message });
        }
        return true;
    }

    // 3. POST /api/payfast/checkout
    if (safeUrl === '/api/payfast/checkout' && req.method === 'POST') {
        try {
            const body = await readJsonBody(req);
            const planId = String(body?.plan_id || 'investor').trim().toLowerCase();
            const plan = SERVER_PLANS[planId];
            if (!plan) {
                sendJson(req, res, 400, { error: `Unknown plan "${planId}". Choose investor, professional, or advisor.` });
                return true;
            }

            const billingCycle = String(body?.billing_cycle || 'annual').trim().toLowerCase() === 'monthly' ? 'monthly' : 'annual';
            const paymentMethod = normalizePaymentMethodCode(body?.payment_method);
            if (paymentMethod === null) {
                sendJson(req, res, 400, { error: `Unsupported PayFast payment_method "${body?.payment_method}".` });
                return true;
            }

            const basePrice = billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
            const promoCode = String(body?.promo_code || '').trim().toUpperCase();
            const promoCheck = promoCode ? validatePromoServer(promoCode, planId) : { valid: false, discount_percent: 0 };
            const discountPercent = promoCheck.valid ? promoCheck.discount_percent : 0;
            const discountAmount = Math.round((basePrice * discountPercent) / 100);
            const effectivePrice = Math.max(5, basePrice - discountAmount); // PayFast minimum R5.00
            const amountFormatted = effectivePrice.toFixed(2);

            const wantsRecurring = body?.recurring !== false;
            const isRecurring = wantsRecurring && RECURRING_CAPABLE_CODES.has(paymentMethod);

            const userId = String(body?.user_id || 'registered_user').trim();
            const userEmail = String(body?.user_email || '').trim();
            const fullName = String(body?.buyer_name || '').trim();
            const nameParts = fullName ? fullName.split(/\s+/) : [];
            const nameFirst = String(body?.name_first || nameParts[0] || '').trim().slice(0, 100);
            const nameLast = String(body?.name_last || nameParts.slice(1).join(' ') || '').trim().slice(0, 100);

            const suffix = crypto.randomBytes(4).toString('hex').toUpperCase();
            const mPaymentId = `JSE-${planId.toUpperCase()}-${Date.now()}-${suffix}`;

            const baseUrl = resolveBaseUrl(req);
            const returnParams = new URLSearchParams({
                payfast: 'success',
                m_payment_id: mPaymentId,
                plan: planId,
                cycle: billingCycle,
                method: paymentMethod || 'all',
                amount: amountFormatted
            });
            const cancelParams = new URLSearchParams({
                payfast: 'cancelled',
                m_payment_id: mPaymentId,
                plan: planId
            });

            const returnUrl = `${baseUrl}/pricing.html?${returnParams.toString()}`;
            const cancelUrl = `${baseUrl}/pricing.html?${cancelParams.toString()}`;
            const notifyUrl = `${baseUrl}/api/payfast/itn`;

            // Build PayFast fields in EXACT official specification order
            const orderedFields = [
                // 1. Merchant Details
                ['merchant_id', cfg.merchantId],
                ['merchant_key', cfg.merchantKey],
                ['return_url', returnUrl],
                ['cancel_url', cancelUrl],
                ['notify_url', notifyUrl]
            ];

            // 2. Buyer Details
            if (nameFirst) orderedFields.push(['name_first', nameFirst]);
            if (nameLast) orderedFields.push(['name_last', nameLast]);
            if (userEmail && userEmail.includes('@')) orderedFields.push(['email_address', userEmail]);

            // 3. Transaction Details
            const cycleLabel = billingCycle === 'annual' ? 'Annual' : 'Monthly';
            const modeLabel = isRecurring ? 'Subscription' : 'Pass';
            orderedFields.push(['m_payment_id', mPaymentId]);
            orderedFields.push(['amount', amountFormatted]);
            orderedFields.push(['item_name', `JSE ETF Analyzer — ${plan.name} (${cycleLabel} ${modeLabel})`]);
            orderedFields.push(['item_description', plan.description]);
            orderedFields.push(['custom_str1', userId.slice(0, 255)]);
            orderedFields.push(['custom_str2', planId]);
            orderedFields.push(['custom_str3', billingCycle]);
            if (promoCheck.valid) orderedFields.push(['custom_str4', promoCheck.code]);
            orderedFields.push(['custom_str5', paymentMethod || 'all']);

            // 4. Recurring Billing Details (only when recurring-capable & enabled)
            if (isRecurring) {
                orderedFields.push(['subscription_type', '1']);
                orderedFields.push(['billing_date', getNextBillingDateIso(billingCycle)]);
                orderedFields.push(['recurring_amount', amountFormatted]);
                orderedFields.push(['frequency', billingCycle === 'annual' ? '6' : '3']);
                orderedFields.push(['cycles', '0']);
            }

            // 5. Payment Method Pre-Selection (omit when "" to show all enabled PayFast SA methods)
            if (paymentMethod) {
                orderedFields.push(['payment_method', paymentMethod]);
            }

            const { signature } = generatePayFastSignature(orderedFields, cfg.passphrase);
            orderedFields.push(['signature', signature]);

            const fieldsObj = Object.fromEntries(orderedFields);

            const record = {
                m_payment_id: mPaymentId,
                user_id: userId,
                user_email: userEmail,
                plan_id: planId,
                plan_name: plan.name,
                billing_cycle: billingCycle,
                payment_method: paymentMethod || 'all',
                is_recurring: isRecurring,
                base_price: basePrice,
                discount_percent: discountPercent,
                discount_amount: discountAmount,
                effective_price: effectivePrice,
                promo_code: promoCheck.valid ? promoCheck.code : null,
                currency: 'ZAR',
                mode: cfg.mode,
                status: 'PENDING',
                created_at: new Date().toISOString()
            };
            paymentStore.set(mPaymentId, record);

            sendJson(req, res, 200, {
                gateway: 'payfast_za',
                mode: cfg.mode,
                is_sandbox: cfg.isSandbox,
                action_url: cfg.processUrl,
                m_payment_id: mPaymentId,
                fields: fieldsObj,
                ordered_fields: orderedFields,
                summary: record
            });
        } catch (err) {
            console.error('[payfast/checkout] Error:', err.message);
            sendJson(req, res, err.statusCode || 500, { error: err.message });
        }
        return true;
    }

    // 4. POST /api/payfast/itn — Official PayFast Instant Transaction Notification Webhook
    if (safeUrl === '/api/payfast/itn' && req.method === 'POST') {
        try {
            const rawBody = await readRawBody(req);
            const orderedEntries = parseFormUrlEncodedOrdered(rawBody);
            const data = Object.fromEntries(orderedEntries);

            const receivedSig = String(data.signature || '').trim().toLowerCase();
            const { paramString, signature: expectedSig } = generatePayFastSignature(orderedEntries, cfg.passphrase);

            if (!receivedSig || receivedSig !== expectedSig.toLowerCase()) {
                console.warn('[payfast/itn] Invalid MD5 signature rejected.');
                sendJson(req, res, 400, { error: 'Invalid PayFast signature' });
                return true;
            }

            if (String(data.merchant_id || '').trim() !== cfg.merchantId) {
                console.warn('[payfast/itn] Merchant ID mismatch rejected.');
                sendJson(req, res, 400, { error: 'Merchant ID mismatch' });
                return true;
            }

            // Server-to-server validation check with PayFast
            let pfValidated = false;
            try {
                const validateRes = await fetch(cfg.validateUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: paramString,
                    signal: AbortSignal.timeout(8000)
                });
                const validateText = (await validateRes.text()).trim();
                pfValidated = validateRes.ok && validateText === 'VALID';
            } catch (valErr) {
                console.warn('[payfast/itn] Validation host unreachable:', valErr.message);
            }

            const mPaymentId = data.m_payment_id || '';
            const planId = String(data.custom_str2 || 'investor').toLowerCase();
            const billingCycle = String(data.custom_str3 || 'annual').toLowerCase();
            const plan = SERVER_PLANS[planId] || SERVER_PLANS.investor;
            const amountGross = parseFloat(data.amount_gross || '0');

            // Verify amount against expected record if present
            const existing = paymentStore.get(mPaymentId);
            if (existing && Math.abs(existing.effective_price - amountGross) > 0.05) {
                console.warn('[payfast/itn] Amount mismatch:', existing.effective_price, 'vs', amountGross);
                sendJson(req, res, 400, { error: 'Amount mismatch' });
                return true;
            }

            const paymentStatus = String(data.payment_status || '').toUpperCase();
            const updatedRecord = {
                ...(existing || {}),
                m_payment_id: mPaymentId,
                pf_payment_id: data.pf_payment_id || null,
                token: data.token || null,
                user_id: data.custom_str1 || existing?.user_id || null,
                user_email: data.email_address || existing?.user_email || null,
                plan_id: planId,
                plan_name: plan.name,
                billing_cycle: billingCycle,
                payment_method: data.custom_str5 || existing?.payment_method || 'all',
                effective_price: amountGross,
                amount_fee: parseFloat(data.amount_fee || '0'),
                amount_net: parseFloat(data.amount_net || '0'),
                currency: 'ZAR',
                mode: cfg.mode,
                pf_validated: pfValidated,
                status: paymentStatus === 'COMPLETE' ? 'COMPLETE' : paymentStatus || 'RECEIVED',
                completed_at: new Date().toISOString()
            };

            if (mPaymentId) paymentStore.set(mPaymentId, updatedRecord);

            if (paymentStatus === 'COMPLETE') {
                reconcilePayFastItn({
                    mPaymentId,
                    pfPaymentId: data.pf_payment_id || null,
                    userId: updatedRecord.user_id,
                    planCode: planId,
                    billingCycle,
                    amountGross,
                    paymentStatus
                });
            }

            if (paymentStatus === 'COMPLETE' && pfValidated) {
                await persistSubscriptionToSupabase(ctx.supabaseAdmin, updatedRecord);
            }

            res.writeHead(200, { 'Content-Type': 'text/plain' });
            res.end('OK');
        } catch (err) {
            console.error('[payfast/itn] Error:', err.message);
            sendJson(req, res, 500, { error: err.message });
        }
        return true;
    }

    // 5. GET /api/payfast/status?m_payment_id=...
    if (safeUrl === '/api/payfast/status' && req.method === 'GET') {
        const query = parseQueryParams(req.url);
        const mPaymentId = String(query.m_payment_id || '').trim();
        const found = mPaymentId ? paymentStore.get(mPaymentId) : null;
        if (!found) {
            sendJson(req, res, 200, {
                found: false,
                m_payment_id: mPaymentId,
                mode: cfg.mode,
                status: 'RETURNED'
            });
            return true;
        }
        sendJson(req, res, 200, { found: true, ...found });
        return true;
    }

    return false;
}

module.exports = {
    handlePayFastRoutes,
    generatePayFastSignature,
    pfUrlEncode,
    PAYFAST_PAYMENT_METHODS,
    SERVER_PLANS,
    getPayFastConfig
};
