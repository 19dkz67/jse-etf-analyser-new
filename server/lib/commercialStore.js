/**
 * server/lib/commercialStore.js
 * Phase 5 Commercialisation Engine for JSE ETF Analyzer:
 * - Config-driven 5-tier ZAR Subscription Catalog (Free, Investor, Professional, Advisor, Enterprise)
 * - Subscription Lifecycle (14-day Free Trials, Monthly/Annual switching, Promo Discounts, Cancellation)
 * - South African 15% VAT Tax Invoice Generation & Markdown Export
 * - Per-User AI Credit Metering, Cost Analytics & Optional Quota Enforcement
 * - South African POPIA (Act 4 of 2013) Consent Audit Trail, Section 23 Data Export & Section 24 Erasure
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SA_VAT_RATE = 0.15;

const COMMERCIAL_PLANS = [
    {
        code: 'free',
        name: 'Free Sandbox',
        tagline: 'Essential JSE ETF discovery, 10-factor scorecard & local portfolio builder.',
        monthly_price_zar: 0,
        annual_price_zar: 0,
        is_custom: false,
        trial_days: 0,
        monthly_ai_credits: 20,
        max_portfolios: 1,
        max_alerts: 5,
        team_seats: 1,
        display_order: 1,
        entitlements: {
            etf_explorer: true,
            basic_screener: true,
            etf_compare: true,
            tfsa_audit: true,
            portfolio_xray: false,
            portfolio_overlap: false,
            markowitz_mpt: false,
            black_litterman: false,
            scenario_stress_lab: false,
            portfolio_doctor: false,
            reg28_analyzer: false,
            research_copilot: false,
            team_workspace: false,
            branded_reports: false,
            institutional_api: false,
            audit_lineage: false
        }
    },
    {
        code: 'investor',
        name: 'Investor',
        tagline: 'Active retail SA investor suite with Look-Through X-Ray, Overlap, TFSA & SENS alerts.',
        monthly_price_zar: 99,
        annual_price_zar: 999,
        is_custom: false,
        trial_days: 14,
        monthly_ai_credits: 150,
        max_portfolios: 5,
        max_alerts: 25,
        team_seats: 1,
        display_order: 2,
        entitlements: {
            etf_explorer: true,
            basic_screener: true,
            etf_compare: true,
            tfsa_audit: true,
            portfolio_xray: true,
            portfolio_overlap: true,
            markowitz_mpt: false,
            black_litterman: false,
            scenario_stress_lab: false,
            portfolio_doctor: true,
            reg28_analyzer: false,
            research_copilot: true,
            team_workspace: false,
            branded_reports: false,
            institutional_api: false,
            audit_lineage: false
        }
    },
    {
        code: 'professional',
        name: 'Professional',
        tagline: 'Full Quantitative Suite: Markowitz MPT, HRP, Black-Litterman, Reg 28 & 10-Regime Stress Lab.',
        monthly_price_zar: 249,
        annual_price_zar: 2499,
        is_custom: false,
        trial_days: 14,
        monthly_ai_credits: 500,
        max_portfolios: 25,
        max_alerts: 100,
        team_seats: 1,
        display_order: 3,
        entitlements: {
            etf_explorer: true,
            basic_screener: true,
            etf_compare: true,
            tfsa_audit: true,
            portfolio_xray: true,
            portfolio_overlap: true,
            markowitz_mpt: true,
            black_litterman: true,
            scenario_stress_lab: true,
            portfolio_doctor: true,
            reg28_analyzer: true,
            research_copilot: true,
            team_workspace: false,
            branded_reports: false,
            institutional_api: false,
            audit_lineage: false
        }
    },
    {
        code: 'advisor',
        name: 'Advisor',
        tagline: 'Financial Advisor & Wealth Practice suite with Multi-Client Vaults, White-Label PDFs & RBAC.',
        monthly_price_zar: 999,
        annual_price_zar: 9999,
        is_custom: false,
        trial_days: 14,
        monthly_ai_credits: 2000,
        max_portfolios: 250,
        max_alerts: 500,
        team_seats: 5,
        display_order: 4,
        entitlements: {
            etf_explorer: true,
            basic_screener: true,
            etf_compare: true,
            tfsa_audit: true,
            portfolio_xray: true,
            portfolio_overlap: true,
            markowitz_mpt: true,
            black_litterman: true,
            scenario_stress_lab: true,
            portfolio_doctor: true,
            reg28_analyzer: true,
            research_copilot: true,
            team_workspace: true,
            branded_reports: true,
            institutional_api: false,
            audit_lineage: true
        }
    },
    {
        code: 'enterprise',
        name: 'Enterprise',
        tagline: 'Institutional asset-manager licensing with REST API keys, SLA & immutable audit lineage.',
        monthly_price_zar: null,
        annual_price_zar: null,
        is_custom: true,
        trial_days: 0,
        monthly_ai_credits: 10000,
        max_portfolios: 1000,
        max_alerts: 5000,
        team_seats: 25,
        display_order: 5,
        entitlements: {
            etf_explorer: true,
            basic_screener: true,
            etf_compare: true,
            tfsa_audit: true,
            portfolio_xray: true,
            portfolio_overlap: true,
            markowitz_mpt: true,
            black_litterman: true,
            scenario_stress_lab: true,
            portfolio_doctor: true,
            reg28_analyzer: true,
            research_copilot: true,
            team_workspace: true,
            branded_reports: true,
            institutional_api: true,
            audit_lineage: true
        }
    }
];

const PLAN_BY_CODE = Object.fromEntries(COMMERCIAL_PLANS.map(p => [p.code, p]));

const CREDIT_COSTS = {
    etf_ask_ai: 1,
    sens_ai_summary: 1,
    portfolio_doctor: 2,
    research_copilot: 3,
    deep_etf_dossier: 6
};

const ALLOWED_POPIA_CONSENTS = new Set([
    'terms_and_research_disclaimer',
    'privacy_popia',
    'email_briefings',
    'sens_alerts',
    'product_updates'
]);

const STORE_FILE = path.resolve(__dirname, '..', '..', 'cached_phase5_commercial.json');

let state = {
    subscriptions: {}, // userId -> sub record
    invoices: {},      // userId -> Array<invoice>
    creditLedgers: {}, // userId -> Array<entry>
    popiaConsents: {}, // userId -> Array<consent>
    onboarding: {}     // userId -> onboarding profile
};

function loadStateFromDisk() {
    try {
        if (fs.existsSync(STORE_FILE)) {
            const raw = fs.readFileSync(STORE_FILE, 'utf8');
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                state = {
                    subscriptions: parsed.subscriptions || {},
                    invoices: parsed.invoices || {},
                    creditLedgers: parsed.creditLedgers || {},
                    popiaConsents: parsed.popiaConsents || {},
                    onboarding: parsed.onboarding || {}
                };
            }
        }
    } catch (_) {
        // Safe fallback to in-memory store (e.g. cold serverless or corrupt file)
    }
}

function persistStateToDisk() {
    if (process.env.VERCEL === '1' || process.env.DISABLE_COMMERCIAL_DISK_PERSIST === 'true') {
        return;
    }
    try {
        fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
    } catch (_) {
        // Ignore read-only FS errors in serverless environments
    }
}

loadStateFromDisk();

function normalizeUserKey(userId) {
    const clean = String(userId || '').trim();
    return clean || 'guest_sandbox';
}

function serializePlan(plan) {
    let annualSavingsPct = 0;
    if (plan.monthly_price_zar > 0 && plan.annual_price_zar > 0) {
        annualSavingsPct = Math.round((1 - (plan.annual_price_zar / (plan.monthly_price_zar * 12))) * 100);
    }
    return {
        ...plan,
        annual_savings_pct: annualSavingsPct
    };
}

function listCommercialPlans() {
    return {
        currency: 'ZAR',
        vat_included_pct: 15.0,
        credit_costs: { ...CREDIT_COSTS },
        plans: COMMERCIAL_PLANS.map(serializePlan),
        regulatory_notice:
            'JSE ETF Analyzer subscriptions provide quantitative research, portfolio X-Ray, and educational intelligence — not regulated financial advice under the South African FAIS Act.'
    };
}

function getAiCreditBalance(userId) {
    const key = normalizeUserKey(userId);
    const ledger = state.creditLedgers[key] || [];
    if (ledger.length === 0) return 0;
    return Number(ledger[0].balance_after || 0);
}

function pushCreditEntry(userId, entry) {
    const key = normalizeUserKey(userId);
    if (!state.creditLedgers[key]) state.creditLedgers[key] = [];
    const full = {
        id: `crd_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        created_at: new Date().toISOString(),
        ...entry
    };
    state.creditLedgers[key].unshift(full);
    if (state.creditLedgers[key].length > 100) {
        state.creditLedgers[key] = state.creditLedgers[key].slice(0, 100);
    }
    return full;
}

function getOrCreateSubscription(userId) {
    const key = normalizeUserKey(userId);
    let sub = state.subscriptions[key];
    if (!sub) {
        const plan = PLAN_BY_CODE.free;
        const now = new Date();
        const periodEnd = new Date(now.getTime() + 30 * 86400 * 1000);
        sub = {
            id: `sub_${crypto.randomBytes(4).toString('hex')}`,
            user_id: key,
            plan_code: plan.code,
            plan_name: plan.name,
            billing_cycle: 'monthly',
            status: 'active',
            gateway: 'payfast_za',
            trial_ends_at: null,
            current_period_start: now.toISOString(),
            current_period_end: periodEnd.toISOString(),
            cancel_at_period_end: false,
            cancelled_at: null,
            updated_at: now.toISOString()
        };
        state.subscriptions[key] = sub;
        pushCreditEntry(key, {
            action: 'monthly_grant',
            credits_delta: plan.monthly_ai_credits,
            balance_after: plan.monthly_ai_credits,
            estimated_cost_usd: 0,
            ticker: null,
            provider: 'system',
            plan_code: plan.code
        });
        persistStateToDisk();
    }
    const plan = PLAN_BY_CODE[sub.plan_code] || PLAN_BY_CODE.free;
    const balance = getAiCreditBalance(key);
    return {
        subscription: sub,
        plan: serializePlan(plan),
        entitlements: { ...plan.entitlements },
        ai_credits: {
            balance,
            monthly_allowance: plan.monthly_ai_credits,
            used_pct: Number(
                Math.max(0, Math.min(100, (1 - balance / Math.max(1, plan.monthly_ai_credits)) * 100)).toFixed(1)
            )
        }
    };
}

function checkFeatureEntitlement(userId, featureKey) {
    const { subscription, plan, entitlements } = getOrCreateSubscription(userId);
    const allowed = Boolean(entitlements[featureKey]) && ['active', 'trialing'].includes(subscription.status);
    return {
        feature: featureKey,
        allowed,
        plan_code: plan.code,
        plan_name: plan.name,
        subscription_status: subscription.status
    };
}

function subscribeOrChangePlan({
    userId,
    userEmail = '',
    planCode,
    billingCycle = 'monthly',
    gateway = 'payfast_za',
    startTrial = false,
    promoDiscountPercent = 0,
    promoCode = null
}) {
    const key = normalizeUserKey(userId);
    const code = String(planCode || '').trim().toLowerCase();
    const plan = PLAN_BY_CODE[code];
    if (!plan) {
        const err = new Error(`Unknown subscription plan '${planCode}'. Valid: ${Object.keys(PLAN_BY_CODE).join(', ')}`);
        err.statusCode = 400;
        throw err;
    }

    const cycle = String(billingCycle || '').toLowerCase() === 'annual' ? 'annual' : 'monthly';
    const current = getOrCreateSubscription(key).subscription;
    const now = new Date();

    const basePrice = plan.is_custom
        ? 0
        : Number(cycle === 'annual' ? plan.annual_price_zar : plan.monthly_price_zar);
    const discountPct = Math.max(0, Math.min(90, Number(promoDiscountPercent || 0)));
    const discountAmount = Math.round((basePrice * discountPct) / 100);
    const effectivePrice = basePrice > 0 ? Math.max(5, basePrice - discountAmount) : 0;

    const useTrial = Boolean(startTrial && plan.trial_days > 0 && effectivePrice > 0);
    const billedNow = useTrial ? 0 : effectivePrice;
    // South African VAT (15% inclusive): VAT = amount * 15 / 115
    const vatZar = billedNow > 0 ? Number((billedNow * (SA_VAT_RATE / (1 + SA_VAT_RATE))).toFixed(2)) : 0;

    const durationDays = useTrial ? plan.trial_days : (cycle === 'annual' ? 365 : 30);
    const updatedSub = {
        ...current,
        plan_code: plan.code,
        plan_name: plan.name,
        billing_cycle: cycle,
        gateway: ['payfast_za', 'payfast', 'stripe', 'sandbox'].includes(gateway) ? gateway : 'payfast_za',
        status: useTrial ? 'trialing' : 'active',
        cancel_at_period_end: false,
        cancelled_at: null,
        current_period_start: now.toISOString(),
        trial_ends_at: useTrial ? new Date(now.getTime() + plan.trial_days * 86400 * 1000).toISOString() : null,
        current_period_end: new Date(now.getTime() + durationDays * 86400 * 1000).toISOString(),
        promo_code: promoCode || null,
        updated_at: now.toISOString()
    };
    state.subscriptions[key] = updatedSub;

    const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
    const invoiceNumber = `JSE-ETF-${ymd}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const invoice = {
        id: `inv_${crypto.randomBytes(4).toString('hex')}`,
        invoice_number: invoiceNumber,
        user_id: key,
        user_email: userEmail || `${key}@jse-etf.local`,
        plan_code: plan.code,
        plan_name: plan.name,
        billing_cycle: cycle,
        base_price_zar: basePrice,
        discount_percent: discountPct,
        promo_code: promoCode || null,
        amount_zar: billedNow,
        vat_zar: vatZar,
        currency: 'ZAR',
        status: useTrial ? 'trial' : (billedNow === 0 ? 'free' : 'paid'),
        gateway: updatedSub.gateway,
        issued_at: now.toISOString(),
        paid_at: useTrial ? null : now.toISOString(),
        external_payment_id: null
    };

    if (!state.invoices[key]) state.invoices[key] = [];
    state.invoices[key].unshift(invoice);
    if (state.invoices[key].length > 50) {
        state.invoices[key] = state.invoices[key].slice(0, 50);
    }

    const prevBal = getAiCreditBalance(key);
    const nextBal = Math.max(prevBal, plan.monthly_ai_credits);
    if (nextBal !== prevBal || prevBal === 0) {
        pushCreditEntry(key, {
            action: 'plan_credit_allocation',
            credits_delta: nextBal - prevBal,
            balance_after: nextBal,
            estimated_cost_usd: 0,
            ticker: null,
            provider: 'system',
            plan_code: plan.code
        });
    }

    persistStateToDisk();

    return {
        status: 'updated',
        subscription: updatedSub,
        plan: serializePlan(plan),
        entitlements: { ...plan.entitlements },
        ai_credits_balance: nextBal,
        invoice,
        effective_price_zar: effectivePrice
    };
}

function cancelSubscription(userId, immediate = false) {
    const key = normalizeUserKey(userId);
    const { subscription } = getOrCreateSubscription(key);
    const nowIso = new Date().toISOString();
    if (immediate) {
        subscription.status = 'cancelled';
        subscription.plan_code = 'free';
        subscription.plan_name = PLAN_BY_CODE.free.name;
        subscription.cancelled_at = nowIso;
    } else {
        subscription.cancel_at_period_end = true;
        subscription.cancelled_at = nowIso;
    }
    subscription.updated_at = nowIso;
    state.subscriptions[key] = subscription;
    persistStateToDisk();
    return {
        status: immediate ? 'cancelled' : 'scheduled_cancellation',
        plan_code: subscription.plan_code,
        cancel_at_period_end: Boolean(subscription.cancel_at_period_end),
        current_period_end: subscription.current_period_end
    };
}

function reconcilePayFastItn({ mPaymentId, pfPaymentId, userId, planCode, billingCycle, amountGross, paymentStatus }) {
    const key = normalizeUserKey(userId);
    const invs = state.invoices[key] || [];
    const matched = invs.find(i => i.invoice_number === mPaymentId || i.id === mPaymentId);
    if (matched && String(paymentStatus).toUpperCase() === 'COMPLETE') {
        matched.status = 'paid';
        matched.paid_at = new Date().toISOString();
        matched.external_payment_id = pfPaymentId || null;
        persistStateToDisk();
        return matched;
    }
    if (String(paymentStatus).toUpperCase() === 'COMPLETE' && planCode && PLAN_BY_CODE[planCode]) {
        const res = subscribeOrChangePlan({
            userId: key,
            planCode,
            billingCycle: billingCycle || 'annual',
            gateway: 'payfast_za',
            startTrial: false
        });
        if (res.invoice) {
            res.invoice.external_payment_id = pfPaymentId || null;
            if (Number.isFinite(amountGross) && amountGross > 0) {
                res.invoice.amount_zar = Number(amountGross.toFixed(2));
                res.invoice.vat_zar = Number((amountGross * (SA_VAT_RATE / (1 + SA_VAT_RATE))).toFixed(2));
            }
            persistStateToDisk();
        }
        return res.invoice;
    }
    return null;
}

function listInvoices(userId) {
    const key = normalizeUserKey(userId);
    return (state.invoices[key] || []).slice(0, 50);
}

function getInvoiceById(userId, invoiceIdOrNum) {
    const key = normalizeUserKey(userId);
    const invs = state.invoices[key] || [];
    return invs.find(i => i.id === invoiceIdOrNum || i.invoice_number === invoiceIdOrNum) || null;
}

function renderTaxInvoiceMarkdown(inv) {
    const total = Number(inv.amount_zar || 0);
    const vat = Number(inv.vat_zar || 0);
    const excl = Math.max(0, total - vat);
    return [
        '# TAX INVOICE — JSE ETF Portfolio Intelligence Platform',
        '',
        `- **Invoice Number:** ${inv.invoice_number}`,
        `- **Status:** ${String(inv.status || 'issued').toUpperCase()}`,
        `- **Issued Date:** ${inv.issued_at || 'N/A'}`,
        `- **Customer:** ${inv.user_id} (${inv.user_email || 'local@workstation'})`,
        `- **Plan:** ${String(inv.plan_name || inv.plan_code).toUpperCase()} (${inv.billing_cycle})`,
        `- **Payment Gateway:** ${String(inv.gateway || 'payfast_za').toUpperCase()}`,
        inv.promo_code ? `- **Promo Code Applied:** ${inv.promo_code} (${inv.discount_percent}% off)` : null,
        '',
        '## ZAR Summary',
        `- **Subtotal (Excl. VAT):** R${excl.toFixed(2)}`,
        `- **South African VAT (15%):** R${vat.toFixed(2)}`,
        `- **Total (${inv.currency || 'ZAR'}):** R${total.toFixed(2)}`,
        '',
        '> General ETF investment research and analytical tools only — not regulated financial advice under the SA FAIS Act.'
    ]
        .filter(Boolean)
        .join('\n');
}

function consumeAiCredits({
    userId,
    action = 'etf_ask_ai',
    credits = null,
    estimatedCostUsd = 0,
    ticker = null,
    provider = 'deterministic_etf_engine',
    enforce = null
}) {
    const key = normalizeUserKey(userId);
    const { subscription, plan } = getOrCreateSubscription(key);
    const cost = Math.max(1, Number(credits != null ? credits : (CREDIT_COSTS[action] || 1)));
    const currentBalance = getAiCreditBalance(key);
    const shouldEnforce = enforce != null
        ? Boolean(enforce)
        : String(process.env.ENFORCE_SUBSCRIPTION_QUOTAS || 'false').toLowerCase() === 'true';

    if (shouldEnforce && currentBalance < cost) {
        const err = new Error(
            `Insufficient AI credits (${currentBalance} remaining; '${action}' requires ${cost}). Upgrade your tier in Account & POPIA -> Subscription & ZAR Invoices.`
        );
        err.statusCode = 402;
        throw err;
    }

    const newBalance = Math.max(0, currentBalance - cost);
    const entry = pushCreditEntry(key, {
        action,
        credits_delta: -cost,
        balance_after: newBalance,
        estimated_cost_usd: Number(Number(estimatedCostUsd || 0).toFixed(6)),
        ticker: ticker ? String(ticker).toUpperCase() : null,
        provider: String(provider || 'deterministic_etf_engine'),
        plan_code: plan.code,
        subscription_status: subscription.status
    });
    persistStateToDisk();
    return {
        action,
        credits_used: cost,
        balance_after: newBalance,
        plan_code: plan.code,
        entry
    };
}

function getAiUsageReport(userId) {
    const key = normalizeUserKey(userId);
    const { plan, ai_credits } = getOrCreateSubscription(key);
    const ledger = (state.creditLedgers[key] || []).slice(0, 40);
    const consumptionEntries = ledger.filter(e => e.credits_delta < 0);
    const totalCalls = consumptionEntries.length;
    const totalCostUsd = Number(
        consumptionEntries.reduce((sum, e) => sum + Number(e.estimated_cost_usd || 0), 0).toFixed(5)
    );
    const avgCostPerCall = totalCalls > 0 ? Number((totalCostUsd / totalCalls).toFixed(5)) : 0;

    const byProvider = {};
    for (const row of consumptionEntries) {
        const prov = row.provider || 'deterministic_etf_engine';
        if (!byProvider[prov]) byProvider[prov] = { calls: 0, credits_used: 0, cost_usd: 0 };
        byProvider[prov].calls += 1;
        byProvider[prov].credits_used += Math.abs(Number(row.credits_delta || 0));
        byProvider[prov].cost_usd = Number((byProvider[prov].cost_usd + Number(row.estimated_cost_usd || 0)).toFixed(5));
    }

    return {
        plan_code: plan.code,
        plan_name: plan.name,
        monthly_allowance: plan.monthly_ai_credits,
        credits_remaining: ai_credits.balance,
        credit_costs: { ...CREDIT_COSTS },
        ledger,
        cost_analytics: {
            total_calls_tracked: totalCalls,
            total_cost_usd: totalCostUsd,
            avg_cost_per_call_usd: avgCostPerCall,
            by_provider: byProvider
        }
    };
}

function getPopiaConsents(userId) {
    const key = normalizeUserKey(userId);
    const history = state.popiaConsents[key] || [];
    const latest = {};
    for (const row of history) {
        if (!latest[row.consent_type]) {
            latest[row.consent_type] = row;
        }
    }
    return {
        consents: latest,
        history_count: history.length,
        popia_notice:
            'Personal information is processed solely to deliver your JSE ETF portfolio intelligence workspace in accordance with the Protection of Personal Information Act (POPIA, Act 4 of 2013). You may export or erase your data at any time.'
    };
}

function recordPopiaConsent({ userId, consentType, granted, version = '2026.1', ipAddress = '' }) {
    const key = normalizeUserKey(userId);
    const ctype = String(consentType || '').trim().toLowerCase();
    if (!ALLOWED_POPIA_CONSENTS.has(ctype)) {
        const err = new Error(`Unsupported consent_type '${ctype}'`);
        err.statusCode = 400;
        throw err;
    }
    const row = {
        id: `pop_${crypto.randomBytes(4).toString('hex')}`,
        consent_type: ctype,
        granted: Boolean(granted),
        version: String(version || '2026.1'),
        ip_address: String(ipAddress || '').slice(0, 64),
        recorded_at: new Date().toISOString()
    };
    if (!state.popiaConsents[key]) state.popiaConsents[key] = [];
    state.popiaConsents[key].unshift(row);
    persistStateToDisk();
    return {
        status: 'recorded',
        ...row
    };
}

function saveOnboardingProfile(userId, profile) {
    const key = normalizeUserKey(userId);
    const saved = {
        mandate: String(profile?.mandate || 'core_tfsa'),
        experience: String(profile?.experience || 'investor'),
        completed: Boolean(profile?.completed !== false),
        updated_at: new Date().toISOString()
    };
    state.onboarding[key] = saved;
    persistStateToDisk();
    return saved;
}

function exportPopiaUserData(userId, userEmail = '') {
    const key = normalizeUserKey(userId);
    const subInfo = getOrCreateSubscription(key);
    return {
        popia_export_version: '2026.1',
        exported_at: new Date().toISOString(),
        platform: 'JSE ETF Portfolio Intelligence Platform',
        account: {
            user_id: key,
            email: userEmail || `${key}@jse-etf.local`
        },
        onboarding: state.onboarding[key] || null,
        subscription: subInfo.subscription,
        entitlements: subInfo.entitlements,
        ai_credits_balance: subInfo.ai_credits.balance,
        invoices: listInvoices(key),
        consents: state.popiaConsents[key] || []
    };
}

function erasePopiaUserData(userId, confirm = false) {
    if (!confirm) {
        const err = new Error('Set confirm=true to execute POPIA Section 24 data erasure.');
        err.statusCode = 400;
        throw err;
    }
    const key = normalizeUserKey(userId);
    const clearedConsents = (state.popiaConsents[key] || []).length;
    delete state.popiaConsents[key];
    delete state.onboarding[key];
    persistStateToDisk();
    return {
        status: 'erased',
        user_id: key,
        consents_cleared: clearedConsents,
        erased_at: new Date().toISOString()
    };
}

function __resetCommercialStoreForTests() {
    state = {
        subscriptions: {},
        invoices: {},
        creditLedgers: {},
        popiaConsents: {},
        onboarding: {}
    };
}

module.exports = {
    SA_VAT_RATE,
    COMMERCIAL_PLANS,
    CREDIT_COSTS,
    ALLOWED_POPIA_CONSENTS,
    listCommercialPlans,
    getOrCreateSubscription,
    checkFeatureEntitlement,
    subscribeOrChangePlan,
    cancelSubscription,
    reconcilePayFastItn,
    listInvoices,
    getInvoiceById,
    renderTaxInvoiceMarkdown,
    getAiCreditBalance,
    consumeAiCredits,
    getAiUsageReport,
    getPopiaConsents,
    recordPopiaConsent,
    saveOnboardingProfile,
    exportPopiaUserData,
    erasePopiaUserData,
    __resetCommercialStoreForTests
};
