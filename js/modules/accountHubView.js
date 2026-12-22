/**
 * js/modules/accountHubView.js
 * Phase 5 Commercial Account, Subscriptions, ZAR Tax Invoices, AI Credits & POPIA Governance Hub.
 * Strictly config-driven (loads ZAR plans & entitlements from GET /api/payfast/plans).
 */

import {
    getAuthenticatedUser,
    isUserAuthenticated,
    setUserPlan
} from "../core/pricing.js";
import { openOnboardingWizard } from "./onboardingWizard.js";

let activeSubTab = "security"; // security | subscription | ai_usage | popia | profile
let activeBillingCycle = "monthly";
let promoInput = "";
let hubBanner = null;
let latestCheckout = null;
let latestMfaEnrollment = null;
let hubCache = {
    plansRes: null,
    subRes: null,
    invoices: [],
    aiUsage: null,
    popiaRes: null,
    securityRes: null,
    rolesRes: null
};

const POPIA_ITEMS = [
    {
        key: "terms_and_research_disclaimer",
        title: "Research-Only Terms & FAIS Act Disclaimer",
        desc: "Acknowledge that JSE ETF Analyzer provides quantitative research and educational tools, not regulated financial advice."
    },
    {
        key: "privacy_popia",
        title: "POPIA Personal Information Processing Consent",
        desc: "Consent to processing of workspace preferences, encrypted portfolios, and audit logs under POPIA (Act 4 of 2013)."
    },
    {
        key: "email_briefings",
        title: "Daily JSE ETF Briefings & Portfolio Digests",
        desc: "Receive opt-in morning JSE market briefings, dividend ex-date reminders, and portfolio drift summaries."
    },
    {
        key: "sens_alerts",
        title: "SENS Corporate Action & Distribution Alerts",
        desc: "Receive real-time notifications for material JSE ETF SENS announcements and distribution declarations."
    },
    {
        key: "product_updates",
        title: "Quant Engine & Platform Feature Releases",
        desc: "Receive occasional announcements about new JSE ETF coverage, factor models, and platform updates."
    }
];

function getActiveUserId() {
    const u = getAuthenticatedUser();
    return u?.id || localStorage.getItem("jse_guest_session_id") || "guest_sandbox";
}

function getActiveUserEmail() {
    const u = getAuthenticatedUser();
    return u?.email || `${getActiveUserId()}@jse-etf.local`;
}

function formatZar(amount) {
    if (amount === null || amount === undefined) return "Custom";
    return `R${Number(amount).toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

async function fetchCommercialState() {
    const uid = encodeURIComponent(getActiveUserId());
    const fetchFn = (typeof window !== "undefined" && typeof window.authFetch === "function") ? window.authFetch : fetch;
    const [plansRes, subRes, invRes, aiUsage, popiaRes, securityRes, rolesRes] = await Promise.all([
        fetch("/api/payfast/plans").then(r => r.json()).catch(() => ({ plans: [] })),
        fetch(`/api/payfast/subscription?user_id=${uid}`).then(r => r.json()).catch(() => ({})),
        fetch(`/api/payfast/invoices?user_id=${uid}`).then(r => r.json()).catch(() => ({ invoices: [] })),
        fetch(`/api/user/ai-usage?user_id=${uid}`).then(r => r.json()).catch(() => ({})),
        fetch(`/api/user/popia/consents?user_id=${uid}`).then(r => r.json()).catch(() => ({})),
        fetchFn(`/api/security/overview?user_id=${uid}`).then(r => r.json()).catch(() => ({})),
        fetchFn(`/api/security/roles?user_id=${uid}`).then(r => r.json()).catch(() => ({}))
    ]);
    hubCache = {
        plansRes,
        subRes,
        invoices: invRes?.invoices || [],
        aiUsage,
        popiaRes,
        securityRes,
        rolesRes
    };
    if (subRes?.subscription?.plan_code) {
        try {
            setUserPlan(subRes.subscription.plan_code);
        } catch (_) {}
    }
    return hubCache;
}

export async function renderAccountHubView(containerId = "account-panel", requestedSubTab = null) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (requestedSubTab) activeSubTab = requestedSubTab;

    if (!hubCache.plansRes) {
        container.innerHTML = `
            <div style="max-width:1280px;margin:0 auto;padding:36px 20px;text-align:center;color:var(--text-muted);font-size:13.5px;">
                Loading Account, ZAR Subscriptions, AI Credits &amp; POPIA Governance...
            </div>
        `;
    }

    try {
        await fetchCommercialState();
    } catch (err) {
        hubBanner = { type: "error", text: `Unable to load commercial account state: ${err.message}` };
    }

    paintAccountHub(containerId);
}

function paintAccountHub(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const { plansRes, subRes, invoices, aiUsage, popiaRes } = hubCache;
    const sub = subRes?.subscription || {};
    const credits = subRes?.ai_credits || { balance: 0, monthly_allowance: 20, used_pct: 0 };
    const plans = plansRes?.plans || [];
    const consentsMap = popiaRes?.consents || {};
    const authed = isUserAuthenticated();
    const userObj = getAuthenticatedUser();

    const subTabs = [
        { id: "security", label: "Security, MFA & Access", icon: "lock" },
        { id: "subscription", label: "Subscription & ZAR Invoices", icon: "credit-card" },
        { id: "ai_usage", label: "AI Credits & Cost", icon: "cpu" },
        { id: "popia", label: "POPIA & Privacy", icon: "shield-check" },
        { id: "profile", label: "Account & Onboarding", icon: "user" }
    ];

    container.innerHTML = `
        <div class="account-hub-wrapper" style="max-width:1320px;width:100%;min-width:0;margin:0 auto;padding:18px 12px 60px 12px;box-sizing:border-box;overflow-x:hidden;">
            <!-- Header -->
            <div style="display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:14px;padding-bottom:18px;border-bottom:1px solid var(--border-color);margin-bottom:20px;min-width:0;max-width:100%;">
                <div style="min-width:0;max-width:100%;">
                    <div style="display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.8px;color:var(--accent);flex-wrap:wrap;">
                        <i data-lucide="sparkles" style="width:13px;height:13px;flex-shrink:0;"></i>
                        <span>Phase 5 Commercial Account Hub &bull; South African ZAR &amp; POPIA</span>
                    </div>
                    <h1 style="margin:6px 0 4px 0;font-size:clamp(20px,5vw,26px);font-weight:800;color:var(--text-primary);letter-spacing:-0.02em;word-break:break-word;">
                        Account, Subscriptions, AI Credits &amp; POPIA
                    </h1>
                    <p style="margin:0;font-size:13.5px;color:var(--text-secondary);">
                        Manage live ZAR plans, 14-day free trials, 15% SA VAT tax invoices, AI credit quotas, and POPIA privacy rights.
                    </p>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <button type="button" id="btn-hub-onboarding" style="padding:8px 13px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                        <i data-lucide="compass" style="width:14px;height:14px;color:var(--accent);"></i>
                        <span>Onboarding Wizard</span>
                    </button>
                    <button type="button" id="btn-hub-refresh" style="padding:8px 13px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-secondary);font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:6px;">
                        <i data-lucide="refresh-cw" style="width:14px;height:14px;"></i>
                        <span>Refresh</span>
                    </button>
                </div>
            </div>

            <!-- Sub-Tab Navigation -->
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:18px;">
                ${subTabs.map(t => {
                    const active = activeSubTab === t.id;
                    return `
                        <button type="button" class="hub-subtab-btn" data-subtab="${t.id}" style="padding:9px 15px;border-radius:8px;border:1px solid ${active ? "var(--accent)" : "var(--border-color)"};background:${active ? "var(--accent)" : "var(--bg-panel)"};color:${active ? "#0b0d10" : "var(--text-secondary)"};font-size:12.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:7px;">
                            <i data-lucide="${t.icon}" style="width:14px;height:14px;"></i>
                            <span>${t.label}</span>
                        </button>
                    `;
                }).join("")}
            </div>

            ${hubBanner ? `
                <div style="margin-bottom:18px;padding:12px 15px;border-radius:10px;font-size:12.5px;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:10px;background:${hubBanner.type === "error" ? "rgba(229, 86, 97,0.12)" : "rgba(46, 194, 130,0.12)"};border:1px solid ${hubBanner.type === "error" ? "rgba(229, 86, 97,0.4)" : "rgba(46, 194, 130,0.4)"};color:${hubBanner.type === "error" ? "#e55661" : "#2ec282"};">
                    <span>${hubBanner.text}</span>
                    <button type="button" id="btn-dismiss-hub-banner" style="background:transparent;border:none;color:inherit;font-size:16px;cursor:pointer;">&times;</button>
                </div>
            ` : ""}

            ${activeSubTab === "security" ? renderSecurityTab(hubCache.securityRes, hubCache.rolesRes) : ""}
            ${activeSubTab === "subscription" ? renderSubscriptionTab(sub, credits, plans, invoices, plansRes) : ""}
            ${activeSubTab === "ai_usage" ? renderAiUsageTab(aiUsage) : ""}
            ${activeSubTab === "popia" ? renderPopiaTab(popiaRes, consentsMap) : ""}
            ${activeSubTab === "profile" ? renderProfileTab(sub, credits, authed, userObj) : ""}
        </div>
    `;

    bindHubEvents(container, containerId);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

function renderSubscriptionTab(sub, credits, plans, invoices, plansRes) {
    return `
        <!-- Active Subscription Banner -->
        <div class="glass-box" style="padding:18px 20px;border-radius:12px;border:1px solid var(--border-hover);margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:14px;">
            <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.6px;">Active Subscription</span>
                    <span style="padding:2px 8px;border-radius:50px;font-size:10.5px;font-weight:800;text-transform:uppercase;background:var(--accent-soft);color:var(--accent);">${sub.status || "active"}</span>
                    ${sub.cancel_at_period_end ? `<span style="padding:2px 8px;border-radius:50px;font-size:10.5px;font-weight:800;background:rgba(229, 86, 97,0.16);color:#e55661;">Cancels at period end</span>` : ""}
                </div>
                <div style="font-size:20px;font-weight:800;color:var(--text-primary);margin-top:4px;">
                    ${sub.plan_name || "Free Sandbox"} (${sub.billing_cycle || "monthly"})
                </div>
                <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">
                    Gateway: <strong>${String(sub.gateway || "payfast_za").toUpperCase()}</strong>
                    ${sub.current_period_end ? ` &bull; Renews/ends ${new Date(sub.current_period_end).toLocaleDateString("en-ZA")}` : ""}
                    ${sub.trial_ends_at ? ` &bull; Trial ends ${new Date(sub.trial_ends_at).toLocaleDateString("en-ZA")}` : ""}
                </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                <div style="padding:8px 14px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);">
                    <div style="font-size:10.5px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">AI Credits</div>
                    <div style="font-size:15px;font-weight:800;color:var(--accent);font-variant-numeric:tabular-nums;">
                        ${Number(credits.balance || 0).toLocaleString("en-ZA")} / ${Number(credits.monthly_allowance || 0).toLocaleString("en-ZA")}
                    </div>
                </div>
                ${sub.plan_code && sub.plan_code !== "free" && !sub.cancel_at_period_end ? `
                    <button type="button" id="btn-hub-cancel-sub" style="padding:9px 14px;border-radius:8px;border:1px solid rgba(229, 86, 97,0.45);background:rgba(229, 86, 97,0.08);color:#e55661;font-size:12px;font-weight:700;cursor:pointer;">
                        Cancel at Period End
                    </button>
                ` : ""}
            </div>
        </div>

        <!-- Billing Cycle & Promo Controls -->
        <div class="glass-box" style="padding:14px 16px;border-radius:10px;border:1px solid var(--border-color);margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;">
            <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:12.5px;font-weight:700;color:var(--text-secondary);">Cycle:</span>
                <div style="display:inline-flex;background:var(--bg-card);border:1px solid var(--border-color);border-radius:8px;padding:3px;gap:3px;">
                    <button type="button" id="btn-hub-cycle-monthly" style="padding:6px 12px;border-radius:6px;border:none;font-size:12px;font-weight:700;cursor:pointer;background:${activeBillingCycle === "monthly" ? "var(--accent)" : "transparent"};color:${activeBillingCycle === "monthly" ? "#0b0d10" : "var(--text-secondary)"};">Monthly (ZAR)</button>
                    <button type="button" id="btn-hub-cycle-annual" style="padding:6px 12px;border-radius:6px;border:none;font-size:12px;font-weight:700;cursor:pointer;background:${activeBillingCycle === "annual" ? "var(--accent)" : "transparent"};color:${activeBillingCycle === "annual" ? "#0b0d10" : "var(--text-secondary)"};">Annual (Save ~16%)</button>
                </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <input type="text" id="input-hub-promo" value="${promoInput}" placeholder="Promo code (LAUNCH2026 / FPI)" style="padding:7px 11px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;width:210px;text-transform:uppercase;">
            </div>
        </div>

        <!-- Config-Driven 5-Tier ZAR Grid -->
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(225px,100%),1fr));gap:14px;margin-bottom:22px;min-width:0;max-width:100%;">
            ${plans.map(p => {
                const isCurrent = sub.plan_code === p.code;
                const price = activeBillingCycle === "annual" ? p.annual_price_zar : p.monthly_price_zar;
                const isPopular = p.code === "professional";
                return `
                    <div class="glass-box" style="padding:16px;border-radius:12px;border:1px solid ${isPopular ? "var(--accent)" : "var(--border-color)"};display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
                        <div>
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
                                <h3 style="margin:0;font-size:16px;font-weight:800;color:var(--text-primary);">${p.name}</h3>
                                ${isPopular ? `<span style="padding:2px 7px;border-radius:50px;font-size:10px;font-weight:800;background:var(--accent);color:#0b0d10;">Popular</span>` : isCurrent ? `<span style="padding:2px 7px;border-radius:50px;font-size:10px;font-weight:800;background:rgba(46, 194, 130,0.2);color:#2ec282;">Active</span>` : ""}
                            </div>
                            <p style="margin:6px 0 12px 0;font-size:12px;color:var(--text-muted);line-height:1.45;min-height:36px;">${p.tagline}</p>
                            <div style="padding-bottom:10px;border-bottom:1px solid var(--border-color);">
                                <span style="font-size:22px;font-weight:800;color:var(--text-primary);font-variant-numeric:tabular-nums;">${formatZar(price)}</span>
                                ${!p.is_custom ? `<span style="font-size:11.5px;color:var(--text-muted);">/${activeBillingCycle === "annual" ? "year" : "month"}</span>` : ""}
                                <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">
                                    ${p.is_custom ? "Custom SLA & REST API" : (price > 0 ? "Incl. 15% SA VAT" : "Free forever")}
                                </div>
                            </div>
                            <div style="margin-top:10px;font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px;">
                                <div><strong style="color:var(--text-primary);">${Number(p.monthly_ai_credits).toLocaleString("en-ZA")}</strong> AI credits / month</div>
                                <div>${p.max_portfolios} portfolios &bull; ${p.max_alerts} alerts &bull; ${p.team_seats} seat${p.team_seats > 1 ? "s" : ""}</div>
                            </div>
                        </div>
                        <div style="display:flex;flex-direction:column;gap:7px;">
                            <button type="button" class="btn-hub-subscribe" data-plan="${p.code}" data-trial="false" style="width:100%;padding:8px 10px;border-radius:8px;font-size:12px;font-weight:800;cursor:pointer;border:1px solid ${isPopular ? "var(--accent)" : "var(--border-color)"};background:${isPopular ? "var(--accent)" : isCurrent ? "var(--accent-soft)" : "var(--bg-card)"};color:${isPopular ? "#0b0d10" : isCurrent ? "var(--accent)" : "var(--text-primary)"};">
                                ${isCurrent ? `Current (${activeBillingCycle})` : p.is_custom ? "Activate Enterprise Preview" : (price === 0 ? "Switch to Free" : `Select ${p.name}`)}
                            </button>
                            ${p.trial_days > 0 && !isCurrent ? `
                                <button type="button" class="btn-hub-subscribe" data-plan="${p.code}" data-trial="true" style="width:100%;padding:7px 10px;border-radius:8px;font-size:11.5px;font-weight:700;cursor:pointer;border:1px solid var(--border-color);background:transparent;color:var(--text-secondary);">
                                    Start ${p.trial_days}-Day Free Trial
                                </button>
                            ` : ""}
                        </div>
                    </div>
                `;
            }).join("")}
        </div>

        ${latestCheckout ? `
            <div class="glass-box" style="padding:14px 18px;border-radius:10px;border:1px solid var(--border-hover);margin-bottom:20px;font-size:12.5px;">
                <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
                    <strong style="color:var(--text-primary);">PayFast South Africa Signed Checkout Payload Ready</strong>
                    <span style="padding:2px 8px;border-radius:50px;font-size:10.5px;font-weight:800;background:var(--accent-soft);color:var(--accent);">${latestCheckout.sandbox_mode ? "SANDBOX" : "LIVE"}</span>
                </div>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:8px;color:var(--text-secondary);min-width:0;">
                    <div style="min-width:0;word-break:break-word;">Invoice: <strong style="color:var(--text-primary);">${latestCheckout.signed_fields?.m_payment_id}</strong></div>
                    <div style="min-width:0;">Amount: <strong style="color:var(--text-primary);">R${latestCheckout.signed_fields?.amount}</strong></div>
                    <div style="min-width:0;word-break:break-all;">MD5 Signature: <code style="color:var(--accent);">${latestCheckout.signed_fields?.signature}</code></div>
                </div>
            </div>
        ` : ""}

        <!-- ZAR Tax Invoice History -->
        <div class="glass-box" style="padding:18px 16px;border-radius:12px;border:1px solid var(--border-color);margin-bottom:16px;min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                <h2 style="margin:0;font-size:16px;font-weight:800;color:var(--text-primary);">ZAR Tax Invoice History</h2>
                <span style="font-size:11.5px;color:var(--text-muted);">15% South African VAT included</span>
            </div>
            ${invoices.length === 0 ? `
                <p style="margin:0;font-size:12.5px;color:var(--text-muted);">No tax invoices issued yet. Select a tier or start a 14-day trial above to issue your first ZAR tax invoice.</p>
            ` : `
                <div style="width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;">
                    <table style="width:100%;border-collapse:collapse;font-size:12.5px;text-align:left;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border-color);color:var(--text-muted);font-size:11px;text-transform:uppercase;">
                                <th style="padding:8px 10px 8px 0;">Invoice #</th>
                                <th style="padding:8px 10px;">Plan</th>
                                <th style="padding:8px 10px;">Cycle</th>
                                <th style="padding:8px 10px;text-align:right;">Total (ZAR)</th>
                                <th style="padding:8px 10px;text-align:right;">VAT (15%)</th>
                                <th style="padding:8px 10px;">Status</th>
                                <th style="padding:8px 0 8px 10px;text-align:right;">Download</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${invoices.map(inv => `
                                <tr style="border-bottom:1px solid var(--border-color);">
                                    <td style="padding:9px 10px 9px 0;font-family:monospace;color:var(--text-primary);">${inv.invoice_number}</td>
                                    <td style="padding:9px 10px;font-weight:700;color:var(--accent);text-transform:uppercase;">${inv.plan_code}</td>
                                    <td style="padding:9px 10px;color:var(--text-secondary);text-transform:capitalize;">${inv.billing_cycle}</td>
                                    <td style="padding:9px 10px;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;">${formatZar(inv.amount_zar)}</td>
                                    <td style="padding:9px 10px;text-align:right;color:var(--text-muted);font-variant-numeric:tabular-nums;">${formatZar(inv.vat_zar)}</td>
                                    <td style="padding:9px 10px;"><span style="padding:2px 7px;border-radius:50px;font-size:10.5px;font-weight:800;text-transform:uppercase;background:rgba(46, 194, 130,0.16);color:#2ec282;">${inv.status}</span></td>
                                    <td style="padding:9px 0 9px 10px;text-align:right;">
                                        <a href="/api/payfast/invoices/${encodeURIComponent(inv.id)}/download?user_id=${encodeURIComponent(getActiveUserId())}" download="${inv.invoice_number}.md" style="color:var(--accent);font-weight:700;text-decoration:none;">Tax Invoice (.md)</a>
                                    </td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
            `}
        </div>

        ${plansRes?.regulatory_notice ? `
            <div style="padding:12px 15px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);font-size:12px;color:var(--text-muted);">
                <strong style="color:var(--text-secondary);">Regulatory Notice:</strong> ${plansRes.regulatory_notice}
            </div>
        ` : ""}
    `;
}

function renderAiUsageTab(aiUsage) {
    const u = aiUsage || { credits_remaining: 0, monthly_allowance: 20, plan_name: "Free", credit_costs: {}, ledger: [], cost_analytics: {} };
    const analytics = u.cost_analytics || {};
    return `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:14px;margin-bottom:20px;min-width:0;">
            <div class="glass-box" style="padding:16px;border-radius:10px;border:1px solid var(--border-color);">
                <div style="font-size:11.5px;color:var(--text-muted);">Credits Remaining</div>
                <div style="font-size:24px;font-weight:800;color:var(--accent);margin-top:4px;font-variant-numeric:tabular-nums;">${Number(u.credits_remaining || 0).toLocaleString("en-ZA")}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">of ${Number(u.monthly_allowance || 0).toLocaleString("en-ZA")} monthly (${u.plan_name || "Free"})</div>
            </div>
            <div class="glass-box" style="padding:16px;border-radius:10px;border:1px solid var(--border-color);">
                <div style="font-size:11.5px;color:var(--text-muted);">Tracked AI Calls</div>
                <div style="font-size:24px;font-weight:800;color:var(--text-primary);margin-top:4px;font-variant-numeric:tabular-nums;">${Number(analytics.total_calls_tracked || 0)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">Metered per user</div>
            </div>
            <div class="glass-box" style="padding:16px;border-radius:10px;border:1px solid var(--border-color);">
                <div style="font-size:11.5px;color:var(--text-muted);">Estimated Inference Spend</div>
                <div style="font-size:24px;font-weight:800;color:var(--text-primary);margin-top:4px;font-variant-numeric:tabular-nums;">$${Number(analytics.total_cost_usd || 0).toFixed(4)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">USD across tracked runs</div>
            </div>
            <div class="glass-box" style="padding:16px;border-radius:10px;border:1px solid var(--border-color);">
                <div style="font-size:11.5px;color:var(--text-muted);">Avg Cost / Call</div>
                <div style="font-size:24px;font-weight:800;color:#2ec282;margin-top:4px;font-variant-numeric:tabular-nums;">$${Number(analytics.avg_cost_per_call_usd || 0).toFixed(5)}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">Deterministic math first</div>
            </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px;margin-bottom:20px;min-width:0;">
            <div class="glass-box" style="padding:16px 18px;border-radius:12px;border:1px solid var(--border-color);">
                <h2 style="margin:0 0 12px 0;font-size:15px;font-weight:800;color:var(--text-primary);">AI Credit Cost Schedule</h2>
                ${Object.entries(u.credit_costs || {}).map(([action, cost]) => `
                    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color);font-size:12.5px;">
                        <span style="font-family:monospace;color:var(--text-secondary);">${action}</span>
                        <strong style="color:var(--accent);">${cost} credit${cost > 1 ? "s" : ""}</strong>
                    </div>
                `).join("")}
            </div>
            <div class="glass-box" style="padding:16px 18px;border-radius:12px;border:1px solid var(--border-color);display:flex;flex-direction:column;justify-content:space-between;">
                <div>
                    <h2 style="margin:0 0 8px 0;font-size:15px;font-weight:800;color:var(--text-primary);">Inference Cost Optimisation</h2>
                    <p style="margin:0;font-size:12.5px;color:var(--text-secondary);line-height:1.55;">
                        All ETF quantitative scoring, Look-Through X-Ray, MPT/HRP optimisation, and Regulation 28 checks run deterministically at $0.00 inference cost. Credits apply only to natural-language AI Copilot and SENS summarisation workflows.
                    </p>
                </div>
                <button type="button" id="btn-hub-test-credit" style="margin-top:14px;align-self:flex-start;padding:8px 14px;border-radius:8px;border:1px solid var(--border-hover);background:var(--accent-soft);color:var(--accent);font-size:12px;font-weight:700;cursor:pointer;">
                    Test Credit Metering (-1 credit)
                </button>
            </div>
        </div>

        <div class="glass-box" style="padding:16px 16px;border-radius:12px;border:1px solid var(--border-color);min-width:0;max-width:100%;box-sizing:border-box;overflow:hidden;">
            <h2 style="margin:0 0 12px 0;font-size:15px;font-weight:800;color:var(--text-primary);">Recent AI Credit Ledger</h2>
            <div style="width:100%;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;">
                <table style="width:100%;border-collapse:collapse;font-size:12.5px;text-align:left;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color);color:var(--text-muted);font-size:11px;text-transform:uppercase;">
                            <th style="padding:8px 10px 8px 0;">Action</th>
                            <th style="padding:8px 10px;">Ticker</th>
                            <th style="padding:8px 10px;text-align:right;">Delta</th>
                            <th style="padding:8px 10px;text-align:right;">Balance After</th>
                            <th style="padding:8px 0 8px 10px;">Timestamp</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(u.ledger || []).map(row => `
                            <tr style="border-bottom:1px solid var(--border-color);">
                                <td style="padding:8px 10px 8px 0;font-family:monospace;color:var(--text-primary);">${row.action}</td>
                                <td style="padding:8px 10px;color:var(--text-secondary);">${row.ticker || "—"}</td>
                                <td style="padding:8px 10px;text-align:right;font-weight:800;color:${row.credits_delta >= 0 ? "#2ec282" : "#e55661"};">${row.credits_delta >= 0 ? `+${row.credits_delta}` : row.credits_delta}</td>
                                <td style="padding:8px 10px;text-align:right;font-variant-numeric:tabular-nums;">${row.balance_after}</td>
                                <td style="padding:8px 0 8px 10px;color:var(--text-muted);">${row.created_at ? new Date(row.created_at).toLocaleString("en-ZA") : "—"}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderPopiaTab(popiaRes, consentsMap) {
    return `
        <div class="glass-box" style="padding:18px 20px;border-radius:12px;border:1px solid var(--border-color);margin-bottom:18px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:16px;">
                <div style="max-width:720px;">
                    <h2 style="margin:0 0 4px 0;font-size:16px;font-weight:800;color:var(--text-primary);">POPIA Consent &amp; Communication Governance</h2>
                    <p style="margin:0;font-size:12.5px;color:var(--text-secondary);line-height:1.5;">
                        ${popiaRes?.popia_notice || "Manage explicit consent records under South Africa's Protection of Personal Information Act (POPIA, Act 4 of 2013)."}
                    </p>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                    <button type="button" id="btn-hub-popia-export" style="padding:9px 14px;border-radius:8px;border:none;background:var(--accent);color:#0b0d10;font-size:12px;font-weight:800;cursor:pointer;">
                        Export POPIA Data (JSON)
                    </button>
                </div>
            </div>

            <div>
                ${POPIA_ITEMS.map(item => {
                    const rec = consentsMap[item.key];
                    const granted = Boolean(rec?.granted);
                    return `
                        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;padding:13px 0;border-top:1px solid var(--border-color);">
                            <div style="max-width:680px;">
                                <div style="font-size:13.5px;font-weight:700;color:var(--text-primary);">${item.title}</div>
                                <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${item.desc}</div>
                                ${rec?.recorded_at ? `<div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Recorded: ${new Date(rec.recorded_at).toLocaleString("en-ZA")} (v${rec.version})</div>` : ""}
                            </div>
                            <button type="button" class="btn-hub-popia-toggle" data-consent="${item.key}" data-next="${!granted}" style="padding:7px 13px;border-radius:8px;font-size:12px;font-weight:700;cursor:pointer;border:1px solid ${granted ? "rgba(46, 194, 130,0.45)" : "var(--border-color)"};background:${granted ? "rgba(46, 194, 130,0.14)" : "var(--bg-card)"};color:${granted ? "#2ec282" : "var(--text-secondary)"};">
                                ${granted ? "Granted &bull; Revoke" : "Not Granted &bull; Grant"}
                            </button>
                        </div>
                    `;
                }).join("")}
            </div>
        </div>

        <div class="glass-box" style="padding:16px 20px;border-radius:12px;border:1px solid var(--border-hover);font-size:12.5px;color:var(--text-secondary);line-height:1.55;">
            <strong style="color:var(--text-primary);display:block;margin-bottom:4px;">South African Regulatory Boundary (FAIS Act &amp; CISCA Disclosures)</strong>
            JSE ETF Portfolio Intelligence Platform provides independent quantitative analysis, look-through X-Ray, and educational tools. Outputs do not constitute personalised financial advice under the South African Financial Advisory and Intermediary Services (FAIS) Act.
        </div>
    `;
}

function renderProfileTab(sub, credits, authed, userObj) {
    return `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px;min-width:0;">
            <div class="glass-box" style="padding:18px 20px;border-radius:12px;border:1px solid var(--border-color);">
                <h2 style="margin:0 0 12px 0;font-size:16px;font-weight:800;color:var(--text-primary);">Account Identity</h2>
                <div style="font-size:13px;display:flex;flex-direction:column;gap:8px;">
                    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color);">
                        <span style="color:var(--text-muted);">Session Status</span>
                        <strong style="color:${authed ? "#2ec282" : "var(--accent)"};">${authed ? "Authenticated Account" : "Guest Sandbox"}</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color);">
                        <span style="color:var(--text-muted);">User Identifier</span>
                        <strong style="color:var(--text-primary);">${userObj?.email || getActiveUserId()}</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--border-color);">
                        <span style="color:var(--text-muted);">Active Tier</span>
                        <strong style="color:var(--accent);">${sub.plan_name || "Free Sandbox"}</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between;padding:7px 0;">
                        <span style="color:var(--text-muted);">AI Credits</span>
                        <strong>${credits.balance} / ${credits.monthly_allowance}</strong>
                    </div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;">
                    <button type="button" id="btn-hub-auth" style="padding:8px 14px;border-radius:8px;border:none;background:var(--accent);color:#0b0d10;font-size:12px;font-weight:800;cursor:pointer;">
                        ${authed ? "Manage Login Session" : "Sign In / Create Account"}
                    </button>
                    <button type="button" id="btn-hub-replay-onb" style="padding:8px 14px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;font-weight:700;cursor:pointer;">
                        Replay Onboarding Wizard
                    </button>
                </div>
            </div>

            <div class="glass-box" style="padding:18px 20px;border-radius:12px;border:1px solid var(--border-color);">
                <h2 style="margin:0 0 10px 0;font-size:16px;font-weight:800;color:var(--text-primary);">Commercial Quick Links</h2>
                <p style="margin:0 0 14px 0;font-size:12.5px;color:var(--text-secondary);line-height:1.5;">
                    Jump directly to full 24-feature tier comparison, PayFast SA payment rails, or Institutional API &amp; RBAC governance.
                </p>
                <div style="display:flex;flex-direction:column;gap:8px;">
                    <button type="button" id="btn-hub-goto-pricing" style="text-align:left;padding:10px 13px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12.5px;font-weight:700;cursor:pointer;">
                        View Full Pricing Matrix &amp; 10 PayFast SA Rails &rarr;
                    </button>
                    <button type="button" id="btn-hub-goto-institutional" style="text-align:left;padding:10px 13px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12.5px;font-weight:700;cursor:pointer;">
                        Open Institutional Workspaces, Versioning &amp; REST API &rarr;
                    </button>
                </div>
            </div>
        </div>
    `;
}

function bindHubEvents(container, containerId) {
    container.querySelectorAll(".hub-subtab-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeSubTab = btn.dataset.subtab;
            paintAccountHub(containerId);
        });
    });

    container.querySelector("#btn-dismiss-hub-banner")?.addEventListener("click", () => {
        hubBanner = null;
        paintAccountHub(containerId);
    });

    container.querySelector("#btn-hub-refresh")?.addEventListener("click", () => renderAccountHubView(containerId));
    container.querySelector("#btn-hub-onboarding")?.addEventListener("click", () => openOnboardingWizard(true));
    container.querySelector("#btn-hub-replay-onb")?.addEventListener("click", () => openOnboardingWizard(true));

    container.querySelector("#btn-hub-cycle-monthly")?.addEventListener("click", () => {
        activeBillingCycle = "monthly";
        paintAccountHub(containerId);
    });
    container.querySelector("#btn-hub-cycle-annual")?.addEventListener("click", () => {
        activeBillingCycle = "annual";
        paintAccountHub(containerId);
    });
    container.querySelector("#input-hub-promo")?.addEventListener("input", (e) => {
        promoInput = e.target.value.toUpperCase();
    });

    container.querySelectorAll(".btn-hub-subscribe").forEach(btn => {
        btn.addEventListener("click", async () => {
            const planCode = btn.dataset.plan;
            const startTrial = btn.dataset.trial === "true";
            btn.disabled = true;
            try {
                const res = await fetch("/api/payfast/subscribe", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user_id: getActiveUserId(),
                        user_email: getActiveUserEmail(),
                        plan_code: planCode,
                        billing_cycle: activeBillingCycle,
                        promo_code: promoInput.trim() || undefined,
                        start_trial: startTrial,
                        gateway: "payfast_za"
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || "Subscription update failed");
                latestCheckout = data.checkout || null;
                hubBanner = {
                    type: "success",
                    text: startTrial
                        ? `Started 14-day free trial on ${data.subscription?.plan_name || planCode} (${activeBillingCycle}). Invoice ${data.invoice?.invoice_number || ""} recorded.`
                        : `Updated subscription to ${data.subscription?.plan_name || planCode} (${activeBillingCycle}). Tax Invoice ${data.invoice?.invoice_number || ""} issued.`
                };
                await renderAccountHubView(containerId);
            } catch (err) {
                hubBanner = { type: "error", text: err.message };
                paintAccountHub(containerId);
            }
        });
    });

    container.querySelector("#btn-hub-cancel-sub")?.addEventListener("click", async () => {
        try {
            const res = await fetch("/api/payfast/cancel", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ user_id: getActiveUserId(), immediate: false })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Cancel failed");
            hubBanner = { type: "success", text: "Subscription scheduled to cancel at the end of the current period." };
            await renderAccountHubView(containerId);
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelector("#btn-hub-test-credit")?.addEventListener("click", async () => {
        try {
            const res = await fetch("/api/user/ai-credits/consume", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    user_id: getActiveUserId(),
                    action: "etf_ask_ai",
                    ticker: "STX40",
                    estimated_cost_usd: 0.0008
                })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Credit metering failed");
            hubBanner = { type: "success", text: `Metered 1 AI credit (STX40). Balance remaining: ${data.balance_after}.` };
            await renderAccountHubView(containerId);
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelectorAll(".btn-hub-popia-toggle").forEach(btn => {
        btn.addEventListener("click", async () => {
            const consentType = btn.dataset.consent;
            const granted = btn.dataset.next === "true";
            btn.disabled = true;
            try {
                const res = await fetch("/api/user/popia/consents", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user_id: getActiveUserId(),
                        consent_type: consentType,
                        granted,
                        version: "2026.1"
                    })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || "Consent update failed");
                hubBanner = {
                    type: "success",
                    text: `POPIA consent '${consentType}' ${granted ? "granted" : "revoked"} and logged to audit trail.`
                };
                await renderAccountHubView(containerId);
            } catch (err) {
                hubBanner = { type: "error", text: err.message };
                paintAccountHub(containerId);
            }
        });
    });

    container.querySelector("#btn-hub-popia-export")?.addEventListener("click", async () => {
        try {
            const uid = encodeURIComponent(getActiveUserId());
            const res = await fetch(`/api/user/popia/export-data?user_id=${uid}`);
            const data = await res.json();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `jse-etf-popia-export-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            hubBanner = { type: "success", text: "POPIA Section 23 personal data export downloaded." };
            paintAccountHub(containerId);
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelector("#btn-hub-auth")?.addEventListener("click", () => {
        if (window.openAuthModal) window.openAuthModal("login");
    });
    container.querySelector("#btn-hub-goto-pricing")?.addEventListener("click", () => {
        if (window.switchTabTo) window.switchTabTo("pricing");
    });
    container.querySelector("#btn-hub-goto-institutional")?.addEventListener("click", () => {
        if (window.switchTabTo) window.switchTabTo("institutional");
    });

    // ─── PROMPT 15: ENTERPRISE SECURITY, MFA, SESSIONS & AI KEY VAULT HANDLERS ─
    const secFetch = (typeof window !== "undefined" && typeof window.authFetch === "function") ? window.authFetch : fetch;

    container.querySelector("#btn-sec-mfa-enroll")?.addEventListener("click", async () => {
        try {
            const res = await secFetch("/api/security/mfa/enroll", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ user_id: getActiveUserId(), email: getActiveUserEmail() })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "MFA enrollment failed");
            latestMfaEnrollment = data;
            hubBanner = { type: "success", text: "TOTP secret generated. Scan or enter the secret in your authenticator app, then verify with a 6-digit code." };
            await renderAccountHubView(containerId, "security");
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelector("#btn-sec-mfa-verify")?.addEventListener("click", async () => {
        const code = (container.querySelector("#input-sec-mfa-code")?.value || "").trim();
        try {
            const res = await secFetch("/api/security/mfa/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ user_id: getActiveUserId(), code })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "MFA verification failed");
            latestMfaEnrollment = null;
            hubBanner = { type: "success", text: "Multi-Factor Authentication (TOTP) is now active on your account." };
            await renderAccountHubView(containerId, "security");
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelector("#btn-sec-mfa-disable")?.addEventListener("click", async () => {
        try {
            const res = await secFetch("/api/security/mfa/disable", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ user_id: getActiveUserId() })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to disable MFA");
            latestMfaEnrollment = null;
            hubBanner = { type: "success", text: "MFA has been disabled and logged to your security audit trail." };
            await renderAccountHubView(containerId, "security");
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelectorAll(".btn-sec-revoke-session").forEach(btn => {
        btn.addEventListener("click", async () => {
            try {
                const res = await secFetch("/api/security/sessions/revoke", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ user_id: getActiveUserId(), session_id: btn.dataset.sid })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || "Session revoke failed");
                hubBanner = { type: "success", text: `Session ${btn.dataset.sid.slice(0, 14)}… revoked.` };
                await renderAccountHubView(containerId, "security");
            } catch (err) {
                hubBanner = { type: "error", text: err.message };
                paintAccountHub(containerId);
            }
        });
    });

    container.querySelector("#btn-sec-revoke-all-sessions")?.addEventListener("click", async () => {
        try {
            const res = await secFetch("/api/security/sessions/revoke-all", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ user_id: getActiveUserId() })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Sign out all devices failed");
            hubBanner = { type: "success", text: `Signed out all active sessions (${data.revokedCount || 0} revoked).` };
            await renderAccountHubView(containerId, "security");
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelector("#btn-sec-save-ai-key")?.addEventListener("click", async () => {
        const provider = container.querySelector("#select-sec-ai-provider")?.value || "gemini";
        const apiKey = (container.querySelector("#input-sec-ai-key")?.value || "").trim();
        try {
            const res = await secFetch("/api/security/ai-keys", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ user_id: getActiveUserId(), provider, api_key: apiKey })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Failed to encrypt AI key");
            hubBanner = { type: "success", text: `${provider.toUpperCase()} key encrypted in server AES-256-GCM vault (${data.maskedKey}). Never stored in browser localStorage.` };
            await renderAccountHubView(containerId, "security");
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });

    container.querySelectorAll(".btn-sec-revoke-ai-key").forEach(btn => {
        btn.addEventListener("click", async () => {
            try {
                const res = await secFetch("/api/security/ai-keys/revoke", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ user_id: getActiveUserId(), provider: btn.dataset.provider })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || "Revoke failed");
                hubBanner = { type: "success", text: `${String(btn.dataset.provider).toUpperCase()} key permanently purged from server vault.` };
                await renderAccountHubView(containerId, "security");
            } catch (err) {
                hubBanner = { type: "error", text: err.message };
                paintAccountHub(containerId);
            }
        });
    });

    container.querySelector("#btn-sec-export-archive")?.addEventListener("click", async () => {
        try {
            const uid = encodeURIComponent(getActiveUserId());
            const res = await secFetch(`/api/security/export-data?user_id=${uid}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Export failed");
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `jse-etf-security-archive-${new Date().toISOString().slice(0, 10)}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            hubBanner = { type: "success", text: "Complete personal security & account archive exported (JSON)." };
            await renderAccountHubView(containerId, "security");
        } catch (err) {
            hubBanner = { type: "error", text: err.message };
            paintAccountHub(containerId);
        }
    });
}

function renderSecurityTab(sec = {}, rolesRes = {}) {
    const roleLabel = sec?.roleLabel || rolesRes?.currentRoleLabel || "Guest";
    const perms = Array.isArray(sec?.permissions) ? sec.permissions : (rolesRes?.permissions || []);
    const allRoles = Array.isArray(rolesRes?.availableRoles) ? rolesRes.availableRoles : [];
    const mfa = sec?.mfa || { enabled: false, pending: false, remainingBackupCodes: 0 };
    const sessions = Array.isArray(sec?.sessions) ? sec.sessions : [];
    const aiKeys = Array.isArray(sec?.aiKeys) ? sec.aiKeys : [];
    const audit = sec?.auditLogs || { entries: [], total: 0, chainIntegrity: { valid: true } };
    const dr = sec?.drObjectives || { rpoMinutes: 15, rtoMinutes: 30, encryptionStandard: "AES-256-GCM + SHA-256" };

    return `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:16px;margin-bottom:18px;">
            <!-- RBAC Role & Isolation Card -->
            <div class="glass-box" style="padding:18px;border-radius:12px;border:1px solid var(--border-color);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--accent);letter-spacing:0.6px;">Role-Based Access Control (RBAC)</span>
                    <span style="padding:3px 10px;border-radius:999px;font-size:11px;font-weight:800;background:rgba(212,168,75,0.16);color:var(--accent);border:1px solid rgba(212,168,75,0.38);">${roleLabel}</span>
                </div>
                <p style="margin:0 0 10px 0;font-size:12px;color:var(--text-secondary);line-height:1.5;">
                    Strict PostgreSQL Row-Level Security (<code>auth.uid() = user_id</code>) and AES-256-GCM envelope encryption isolate your portfolios, transactions, preferences, and reports from every other user.
                </p>
                <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;">
                    ${allRoles.map(r => `
                        <span style="font-size:10.5px;padding:3px 8px;border-radius:6px;border:1px solid ${r.id === sec?.role ? "var(--accent)" : "var(--border-color)"};background:${r.id === sec?.role ? "rgba(212,168,75,0.14)" : "var(--bg-card)"};color:${r.id === sec?.role ? "var(--text-primary)" : "var(--text-muted)"};font-weight:700;">
                            ${r.label}
                        </span>
                    `).join("")}
                </div>
                <div style="font-size:11px;color:var(--text-muted);">
                    Active scopes (${perms.length}): <code style="font-size:10.5px;color:var(--text-secondary);">${perms.slice(0, 6).join(", ")}${perms.length > 6 ? ` +${perms.length - 6} more` : ""}</code>
                </div>
            </div>

            <!-- Multi-Factor Authentication (RFC 6238 TOTP) -->
            <div class="glass-box" style="padding:18px;border-radius:12px;border:1px solid var(--border-color);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--accent);letter-spacing:0.6px;">Multi-Factor Authentication (TOTP)</span>
                    <span style="padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:800;background:${mfa.enabled ? "rgba(46, 194, 130,0.16)" : "rgba(245,158,11,0.14)"};color:${mfa.enabled ? "#2ec282" : "#f59e0b"};">
                        ${mfa.enabled ? "Enabled" : (mfa.pending ? "Pending Verification" : "Not Enabled")}
                    </span>
                </div>
                <p style="margin:0 0 12px 0;font-size:12px;color:var(--text-secondary);line-height:1.5;">
                    Protect your account with RFC 6238 6-digit authenticator codes (Google Authenticator, Authy, 1Password) plus 8 single-use hashed recovery codes.
                </p>
                ${latestMfaEnrollment ? `
                    <div style="padding:10px 12px;border-radius:8px;border:1px solid rgba(212,168,75,0.35);background:rgba(212,168,75,0.06);margin-bottom:12px;font-size:11.5px;">
                        <div style="font-weight:700;color:var(--text-primary);margin-bottom:4px;">Setup Key (Base32): <code style="color:var(--accent);">${latestMfaEnrollment.secret}</code></div>
                        <div style="font-size:10.5px;color:var(--text-muted);margin-bottom:8px;">Backup Recovery Codes (save securely): <code>${(latestMfaEnrollment.backupCodes || []).join(" · ")}</code></div>
                        <div style="display:flex;gap:8px;align-items:center;">
                            <input type="text" id="input-sec-mfa-code" placeholder="Enter 6-digit code" maxlength="10" style="padding:6px 10px;border-radius:6px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;width:155px;">
                            <button type="button" id="btn-sec-mfa-verify" style="padding:6px 12px;border-radius:6px;border:none;background:var(--accent);color:#0b0d10;font-size:12px;font-weight:700;cursor:pointer;">Verify &amp; Activate</button>
                        </div>
                    </div>
                ` : ""}
                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
                    ${!mfa.enabled ? `
                        <button type="button" id="btn-sec-mfa-enroll" style="padding:8px 13px;border-radius:8px;border:1px solid var(--accent);background:rgba(212,168,75,0.14);color:var(--text-primary);font-size:12px;font-weight:700;cursor:pointer;">
                            Enroll Authenticator (TOTP)
                        </button>
                    ` : `
                        <span style="font-size:11.5px;color:var(--text-secondary);">Recovery codes left: <strong>${mfa.remainingBackupCodes}</strong></span>
                        <button type="button" id="btn-sec-mfa-disable" style="padding:7px 12px;border-radius:8px;border:1px solid rgba(229, 86, 97,0.45);background:rgba(229, 86, 97,0.08);color:#e55661;font-size:11.5px;font-weight:700;cursor:pointer;">
                            Disable MFA
                        </button>
                    `}
                </div>
            </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(360px,100%),1fr));gap:16px;margin-bottom:18px;">
            <!-- Server-Side Encrypted AI Provider Key Vault -->
            <div class="glass-box" style="padding:18px;border-radius:12px;border:1px solid var(--border-color);">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--accent);letter-spacing:0.6px;margin-bottom:6px;">Server-Side Encrypted AI Provider Key Vault</div>
                <p style="margin:0 0 12px 0;font-size:12px;color:var(--text-secondary);line-height:1.5;">
                    API keys are encrypted server-side with <strong>AES-256-GCM</strong> and per-user AAD. Plaintext credentials are never stored in browser <code>localStorage</code> or returned to client JavaScript.
                </p>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
                    <select id="select-sec-ai-provider" style="padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;">
                        <option value="gemini">Google Gemini</option>
                        <option value="openai">OpenAI</option>
                        <option value="anthropic">Anthropic</option>
                    </select>
                    <input type="password" id="input-sec-ai-key" placeholder="Paste provider API key (min 16 chars)" autocomplete="off" style="flex:1;min-width:160px;padding:7px 10px;border-radius:7px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);font-size:12px;">
                    <button type="button" id="btn-sec-save-ai-key" style="padding:7px 12px;border-radius:7px;border:none;background:var(--accent);color:#0b0d10;font-size:12px;font-weight:700;cursor:pointer;">Encrypt &amp; Store</button>
                </div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                    ${aiKeys.map(k => `
                        <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:7px;background:var(--bg-card);border:1px solid var(--border-color);font-size:12px;">
                            <span><strong>${String(k.provider).toUpperCase()}</strong> &middot; ${k.userKeyConfigured ? `Vault: <code>${k.maskedKey}</code>` : (k.serverEnvConfigured ? "Server Environment Key Active" : "Not configured")}</span>
                            ${k.userKeyConfigured ? `<button type="button" class="btn-sec-revoke-ai-key" data-provider="${k.provider}" style="padding:3px 8px;border-radius:5px;border:1px solid rgba(229, 86, 97,0.4);background:transparent;color:#e55661;font-size:11px;cursor:pointer;">Revoke</button>` : ""}
                        </div>
                    `).join("")}
                </div>
            </div>

            <!-- Active Sessions & DR Card -->
            <div class="glass-box" style="padding:18px;border-radius:12px;border:1px solid var(--border-color);">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
                    <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--accent);letter-spacing:0.6px;">Active Sessions (${sessions.length})</span>
                    <button type="button" id="btn-sec-revoke-all-sessions" style="padding:5px 10px;border-radius:6px;border:1px solid rgba(229, 86, 97,0.4);background:rgba(229, 86, 97,0.08);color:#e55661;font-size:11px;font-weight:700;cursor:pointer;">Sign Out All Devices</button>
                </div>
                <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:14px;max-height:150px;overflow-y:auto;">
                    ${sessions.length > 0 ? sessions.map(s => `
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border-radius:7px;background:var(--bg-card);border:1px solid var(--border-color);font-size:11.5px;">
                            <div style="min-width:0;">
                                <div style="font-weight:700;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${s.ip} &middot; ${s.mfaVerified ? "MFA Verified" : "Standard Session"}</div>
                                <div style="font-size:10.5px;color:var(--text-muted);">Last active: ${new Date(s.lastActivityAt).toLocaleString("en-ZA")}</div>
                            </div>
                            <button type="button" class="btn-sec-revoke-session" data-sid="${s.sessionId}" style="padding:3px 8px;border-radius:5px;border:1px solid var(--border-color);background:transparent;color:var(--text-secondary);font-size:11px;cursor:pointer;">Revoke</button>
                        </div>
                    `).join("") : `<div style="font-size:12px;color:var(--text-muted);">Sign in to track and revoke active device sessions.</div>`}
                </div>
                <div style="padding-top:10px;border-top:1px solid var(--border-color);font-size:11.5px;color:var(--text-secondary);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
                    <span>DR Policy: <strong>RPO ${dr.rpoMinutes}m / RTO ${dr.rtoMinutes}m</strong> (${dr.encryptionStandard})</span>
                    <button type="button" id="btn-sec-export-archive" style="padding:6px 11px;border-radius:7px;border:1px solid var(--accent);background:rgba(212,168,75,0.12);color:var(--text-primary);font-size:11.5px;font-weight:700;cursor:pointer;">Export Personal Archive (JSON)</button>
                </div>
            </div>
        </div>

        <!-- Immutable Hash-Chained Security Audit Trail -->
        <div class="glass-box" style="padding:18px;border-radius:12px;border:1px solid var(--border-color);">
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:10px;">
                <span style="font-size:11px;font-weight:800;text-transform:uppercase;color:var(--accent);letter-spacing:0.6px;">Hash-Chained Security Audit Log (${audit.total || 0} events)</span>
                <span style="padding:3px 9px;border-radius:999px;font-size:10.5px;font-weight:800;background:${audit.chainIntegrity?.valid ? "rgba(46, 194, 130,0.16)" : "rgba(229, 86, 97,0.16)"};color:${audit.chainIntegrity?.valid ? "#2ec282" : "#e55661"};">
                    ${audit.chainIntegrity?.valid ? "SHA-256 Chain Integrity Verified" : "Integrity Alert"}
                </span>
            </div>
            <div style="overflow-x:auto;max-height:220px;overflow-y:auto;">
                <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color);color:var(--text-muted);text-align:left;">
                            <th style="padding:6px 8px;">Timestamp</th>
                            <th style="padding:6px 8px;">Action</th>
                            <th style="padding:6px 8px;">Resource</th>
                            <th style="padding:6px 8px;">Outcome</th>
                            <th style="padding:6px 8px;">Severity</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(audit.entries || []).length > 0 ? audit.entries.slice(0, 15).map(e => `
                            <tr style="border-bottom:1px solid var(--border-color);">
                                <td style="padding:6px 8px;color:var(--text-muted);white-space:nowrap;">${new Date(e.timestamp).toLocaleString("en-ZA")}</td>
                                <td style="padding:6px 8px;color:var(--text-primary);font-weight:600;">${e.action}</td>
                                <td style="padding:6px 8px;color:var(--text-secondary);">${e.resource}</td>
                                <td style="padding:6px 8px;color:${e.outcome === "denied" ? "#e55661" : "#2ec282"};font-weight:700;">${e.outcome}</td>
                                <td style="padding:6px 8px;color:var(--text-muted);text-transform:uppercase;font-size:10.5px;">${e.severity}</td>
                            </tr>
                        `).join("") : `<tr><td colspan="5" style="padding:12px 8px;color:var(--text-muted);">No security events recorded for this session yet.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

if (typeof window !== "undefined") {
    window.renderAccountHubView = renderAccountHubView;
}
