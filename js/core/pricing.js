/**
 * js/core/pricing.js
 * JSE ETF Portfolio Intelligence Platform — Monetisation & Entitlements Engine
 *
 * Implements Master Specification Requirements 35, 36 & 37:
 * - Dynamic Pricing Configuration Object (no hardcoded pricing in UI)
 * - Centralized feature gating & entitlement checks
 * - Tier levels: FREE, INVESTOR, PROFESSIONAL, ADVISOR, ENTERPRISE
 */

export const PRICING_CONFIG = {
    currency: "ZAR",
    symbol: "R",
    billingCycles: ["monthly", "annual"],
    plans: {
        free: {
            id: "free",
            name: "Free Sandbox",
            badge: "Free Tier",
            monthlyPrice: 0,
            annualPrice: 0,
            description: "Essential research and single-portfolio building for individual retail investors.",
            features: [
                "ETF Explorer (Full JSE Universe)",
                "Basic Multi-Factor Screener",
                "Basic Comparison (up to 3 ETFs)",
                "Single ETF Overview & Facts",
                "1 Local Portfolio Sandbox",
                "Basic Historical Backtesting (1Y lookback)"
            ],
            limits: {
                maxPortfolios: 1,
                maxCompareEtfs: 3,
                maxBacktestYears: 1,
                hasXRay: false,
                hasOptimizer: false,
                hasQuantLab: false,
                hasClientManagement: false,
                hasApiKeys: false
            }
        },
        investor: {
            id: "investor",
            name: "Investor",
            badge: "Popular",
            monthlyPrice: 99,
            annualPrice: 999,
            launchPromoMonthly: 79,
            description: "Comprehensive ETF intelligence, look-through X-Ray, and portfolio tracking.",
            features: [
                "Everything in Free, plus:",
                "Full Advanced Screener & Filters",
                "Full Comparison (up to 5 ETFs)",
                "Portfolio Look-Through X-Ray",
                "Holding Overlap & Duplication Matrix",
                "Portfolio Tracker & Transaction Ledger",
                "Dividends, Income & Yield Forecasts",
                "Custom Price, TER & SENS Alerts",
                "Up to 5 Persistent Cloud Portfolios",
                "Full 5Y & 10Y Backtesting Engine"
            ],
            limits: {
                maxPortfolios: 5,
                maxCompareEtfs: 5,
                maxBacktestYears: 10,
                hasXRay: true,
                hasOptimizer: false,
                hasQuantLab: false,
                hasClientManagement: false,
                hasApiKeys: false
            }
        },
        professional: {
            id: "professional",
            name: "Professional",
            badge: "Quant Specialist",
            monthlyPrice: 249,
            annualPrice: 2499,
            launchPromoMonthly: 199,
            description: "Institutional-style quantitative optimization, factor modeling, and stress testing.",
            features: [
                "Everything in Investor, plus:",
                "Markowitz Modern Portfolio Theory & Efficient Frontier",
                "Hierarchical Risk Parity (HRP) Optimizer",
                "Black-Litterman Model with Natural Language Views",
                "Monte Carlo 10,000-Path Simulations",
                "6-Factor Radar Profile & Attribution",
                "10-Regime Historical Stress Lab",
                "Portfolio Doctor 4-Quadrant Diagnostics",
                "Regulation 28 Pension Compliance Evaluator",
                "Unlimited Persistent Cloud Portfolios",
                "PDF Research Reports Export"
            ],
            limits: {
                maxPortfolios: 999,
                maxCompareEtfs: 10,
                maxBacktestYears: 20,
                hasXRay: true,
                hasOptimizer: true,
                hasQuantLab: true,
                hasClientManagement: false,
                hasApiKeys: false
            }
        },
        advisor: {
            id: "advisor",
            name: "Advisor",
            badge: "Wealth Manager",
            monthlyPrice: 999,
            annualPrice: 9999,
            description: "Multi-client management, branded compliance reports, and model portfolio publishing.",
            features: [
                "Everything in Professional, plus:",
                "Multi-Client Portfolio Vaults",
                "White-Label Branded PDF Factsheets",
                "Master Model Portfolios & Versioning",
                "Team Workspaces & Shared Sandboxes",
                "Role-Based Access Control (Admin, Analyst, Viewer)",
                "Statutory FAIS Disclosure Customization",
                "Priority Technical Support"
            ],
            limits: {
                maxPortfolios: 9999,
                maxCompareEtfs: 20,
                maxBacktestYears: 25,
                hasXRay: true,
                hasOptimizer: true,
                hasQuantLab: true,
                hasClientManagement: true,
                hasApiKeys: true
            }
        },
        enterprise: {
            id: "enterprise",
            name: "Enterprise",
            badge: "Institutional",
            monthlyPrice: null, // Custom
            annualPrice: null,
            description: "Full programmatic REST API access, SSO integration, and tamper-proof audit trails.",
            features: [
                "Everything in Advisor, plus:",
                "Institutional REST API Gateway (120 req/min)",
                "Custom API Key Issuance & Revocation",
                "Tamper-Proof Audit Logging & CSV Export",
                "Enterprise Single Sign-On (SAML / OIDC)",
                "Dedicated Private Cloud DB Instance",
                "Custom Benchmark & Index Ingestion"
            ],
            limits: {
                maxPortfolios: 99999,
                maxCompareEtfs: 50,
                maxBacktestYears: 30,
                hasXRay: true,
                hasOptimizer: true,
                hasQuantLab: true,
                hasClientManagement: true,
                hasApiKeys: true
            }
        }
    }
};

/**
 * Feature mapping to required plan tier
 */
export const FEATURE_ENTITLEMENT_MAP = {
    "etf_explorer": "free",
    "basic_screener": "free",
    "basic_compare": "free",
    "basic_backtest": "free",
    "portfolio_builder": "free",
    "portfolio_xray": "investor",
    "portfolio_overlap": "investor",
    "portfolio_tracker": "investor",
    "dividend_income": "investor",
    "portfolio_alerts": "investor",
    "multi_portfolio": "investor",
    "portfolio_optimizer": "professional",
    "markowitz_mpt": "professional",
    "black_litterman": "professional",
    "monte_carlo": "professional",
    "scenario_stress_lab": "professional",
    "factor_radar": "professional",
    "portfolio_doctor": "professional",
    "reg28_analyzer": "professional",
    "client_management": "advisor",
    "team_workspace": "advisor",
    "branded_reports": "advisor",
    "institutional_api": "enterprise",
    "audit_lineage": "enterprise"
};

const PLAN_HIERARCHY = ["free", "investor", "professional", "advisor", "enterprise"];

/**
 * Verified Promotional Codes and Discount Engine
 * Master Specification Section 37
 */
export const PROMO_CODES = {
    "LAUNCH2026": {
        code: "LAUNCH2026",
        discountPercent: 20,
        description: "Official Platform Launch: 20% discount across all annual and monthly tiers.",
        applicablePlans: ["investor", "professional", "advisor"]
    },
    "FPI": {
        code: "FPI",
        discountPercent: 25,
        description: "Financial Planning Institute (FPI) Member Rebate: 25% discount on Professional and Advisor suites.",
        applicablePlans: ["professional", "advisor"]
    },
    "STUDENT": {
        code: "STUDENT",
        discountPercent: 50,
        description: "Academic & Student Quantitative Grant: 50% discount on Investor and Professional tiers.",
        applicablePlans: ["investor", "professional"]
    }
};

/**
 * Validates a promotion coupon code
 * @param {string} code
 * @param {string} planId
 * @returns {{ valid: boolean, discountPercent: number, description: string, message: string }}
 */
export function validatePromoCode(code, planId = "") {
    if (!code || typeof code !== "string") {
        return { valid: false, discountPercent: 0, description: "", message: "Please enter a promotional code." };
    }
    const cleanCode = code.trim().toUpperCase();
    const promo = PROMO_CODES[cleanCode];

    if (!promo) {
        return { valid: false, discountPercent: 0, description: "", message: `Invalid code "${cleanCode}". Please verify spelling.` };
    }

    if (planId && promo.applicablePlans && !promo.applicablePlans.includes(planId.toLowerCase())) {
        return {
            valid: false,
            discountPercent: 0,
            description: promo.description,
            message: `Code "${cleanCode}" is only applicable to ${promo.applicablePlans.join(", ")} tiers.`
        };
    }

    return {
        valid: true,
        code: cleanCode,
        discountPercent: promo.discountPercent,
        description: promo.description,
        message: `Success! ${promo.discountPercent}% discount applied (${cleanCode}).`
    };
}

/**
 * Calculates plan price accounting for billing cycle, annual savings, and promotional discounts
 * @param {string} planId
 * @param {'monthly' | 'annual'} billingCycle
 * @param {string} promoCode
 * @returns {{ basePrice: number|null, effectivePrice: number|null, discountAmount: number, discountPercent: number, effectiveMonthly: number|null, isCustom: boolean, currency: string, symbol: string }}
 */
export function calculatePlanPrice(planId, billingCycle = "monthly", promoCode = "") {
    const plan = PRICING_CONFIG.plans[planId?.toLowerCase()] || PRICING_CONFIG.plans.free;
    const isCustom = plan.monthlyPrice === null;

    if (isCustom) {
        return {
            basePrice: null,
            effectivePrice: null,
            discountAmount: 0,
            discountPercent: 0,
            effectiveMonthly: null,
            isCustom: true,
            currency: PRICING_CONFIG.currency,
            symbol: PRICING_CONFIG.symbol
        };
    }

    const isAnnual = billingCycle.toLowerCase() === "annual";
    let basePrice = isAnnual ? plan.annualPrice : plan.monthlyPrice;

    let discountPercent = 0;
    if (promoCode) {
        const val = validatePromoCode(promoCode, planId);
        if (val.valid) {
            discountPercent = val.discountPercent;
        }
    }

    const discountAmount = Math.round((basePrice * discountPercent) / 100);
    const effectivePrice = Math.max(0, basePrice - discountAmount);
    const effectiveMonthly = isAnnual ? +(effectivePrice / 12).toFixed(2) : effectivePrice;

    return {
        basePrice,
        effectivePrice,
        discountAmount,
        discountPercent,
        effectiveMonthly,
        isCustom: false,
        currency: PRICING_CONFIG.currency,
        symbol: PRICING_CONFIG.symbol
    };
}

/**
 * Retrieves the user's active tier from local storage
 * @returns {string} 'free' | 'investor' | 'professional' | 'advisor' | 'enterprise'
 */
export function getUserPlan() {
    if (typeof localStorage !== "undefined") {
        return localStorage.getItem("jse_user_plan") || "free";
    }
    return "free";
}

/**
 * Sets the user's active plan and emits an event for reactive UI updates
 * @param {string} planId
 */
export function setUserPlan(planId) {
    const cleanId = (planId || "free").toLowerCase();
    if (typeof localStorage !== "undefined") {
        localStorage.setItem("jse_user_plan", cleanId);
    }
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        try {
            window.dispatchEvent(new CustomEvent("jse-user-plan-changed", { detail: { plan: cleanId } }));
        } catch (e) {
            // Polyfill environment fallback
        }
    }
    return cleanId;
}

/**
 * Checks whether the user's active plan has access to a specific feature
 * @param {string} userPlan - 'free' | 'investor' | 'professional' | 'advisor' | 'enterprise'
 * @param {string} [featureKey] - Key defined in FEATURE_ENTITLEMENT_MAP (if 1st arg is featureKey)
 * @returns {boolean}
 */
export function hasFeatureAccess(userPlan = "free", featureKey) {
    let plan = userPlan;
    let feat = featureKey;

    // Handle single-argument call: hasFeatureAccess("portfolio_xray")
    if (featureKey === undefined && typeof userPlan === "string" && FEATURE_ENTITLEMENT_MAP[userPlan]) {
        feat = userPlan;
        plan = getUserPlan();
    }

    const requiredPlan = FEATURE_ENTITLEMENT_MAP[feat] || "free";
    const userRank = PLAN_HIERARCHY.indexOf((plan || "free").toLowerCase());
    const reqRank = PLAN_HIERARCHY.indexOf(requiredPlan.toLowerCase());
    return userRank >= reqRank;
}

/**
 * Full Feature Comparison Matrix for all 5 Tiers
 */
export const FEATURE_CATEGORIES_MATRIX = [
    {
        category: "ETF Discovery & Screening",
        features: [
            {
                name: "JSE Universe Access",
                tooltip: "Coverage across all primary JSE-listed ETFs and AMETFs",
                values: ["Full Universe", "Full Universe", "Full Universe", "Full Universe", "Full Universe"]
            },
            {
                name: "Screener Filters",
                tooltip: "Filter by Asset Class, TER, Yield, Risk & Benchmark",
                values: ["Basic (4 filters)", "Advanced (12 filters)", "Full Multi-Factor", "Full Multi-Factor", "Full Multi-Factor"]
            },
            {
                name: "Side-by-Side Comparison",
                tooltip: "Compare fundamentals, historical performance and correlation",
                values: ["Up to 3 ETFs", "Up to 5 ETFs", "Up to 10 ETFs", "Up to 20 ETFs", "Up to 50 ETFs"]
            },
            {
                name: "Historical Lookback Range",
                tooltip: "Lookback window for returns, risk and Sharpe calculations",
                values: ["1 Year", "10 Years", "20 Years", "25 Years", "30 Years (Full Depth)"]
            }
        ]
    },
    {
        category: "Portfolio Diagnostics & Look-Through",
        features: [
            {
                name: "Look-Through Holdings X-Ray",
                tooltip: "Constituent-level equity breakdown across all basket holdings",
                values: [false, true, true, true, true]
            },
            {
                name: "Holding Overlap & Duplication Matrix",
                tooltip: "Detect hidden concentration risk between overlapping funds",
                values: [false, true, true, true, true]
            },
            {
                name: "Effective Diversification (1/HHI)",
                tooltip: "Mathematical inverse Herfindahl-Hirschman constituent breadth index",
                values: [false, true, true, true, true]
            },
            {
                name: "Portfolio Doctor 4-Quadrant Diagnostics",
                tooltip: "Automated analysis of Concentration, Volatility, Factor Gaps & Cash Drag",
                values: [false, false, true, true, true]
            },
            {
                name: "True Cost Ratio Projections",
                tooltip: "1, 5, 10, 20-year cumulative TER fee drag compounding simulator",
                values: [false, true, true, true, true]
            },
            {
                name: "Dividend Income Forecaster",
                tooltip: "Monthly & quarterly distribution projections and cash flow calendar",
                values: [false, true, true, true, true]
            }
        ]
    },
    {
        category: "Quantitative Optimization & Stress Testing",
        features: [
            {
                name: "Markowitz MPT & Efficient Frontier",
                tooltip: "Mean-variance portfolio optimization with customizable constraints",
                values: [false, false, true, true, true]
            },
            {
                name: "Hierarchical Risk Parity (HRP)",
                tooltip: "Machine learning tree-clustering covariance allocation (López de Prado)",
                values: [false, false, true, true, true]
            },
            {
                name: "Black-Litterman Natural Language Layer",
                tooltip: "Prompt-driven Bayesian views blended with market equilibrium priors",
                values: [false, false, true, true, true]
            },
            {
                name: "10-Regime Historical Stress Lab",
                tooltip: "Simulated drawdowns across 2008 GFC, Nenegate, COVID, Rate Shock, etc.",
                values: [false, false, true, true, true]
            },
            {
                name: "Monte Carlo 10,000 Path Simulations",
                tooltip: "Probability distributions for wealth paths, ruin risk, and VaR 95%",
                values: [false, false, true, true, true]
            },
            {
                name: "6-Factor Radar Profile & Attribution",
                tooltip: "Value, Momentum, Quality, Low Vol, Size, and Dividend Yield exposures",
                values: [false, false, true, true, true]
            }
        ]
    },
    {
        category: "Statutory Compliance & Reporting",
        features: [
            {
                name: "Regulation 28 Pension Screener",
                tooltip: "Audited statutory evaluation against SARB/FSCA Regulation 28 limits",
                values: [false, false, true, true, true]
            },
            {
                name: "Foreign Limit Gating (45.0%)",
                tooltip: "Rigorous look-through validation of offshore asset thresholds",
                values: [false, false, true, true, true]
            },
            {
                name: "One-Click Institutional PDF Tear Sheet",
                tooltip: "Executive A4/Letter fact sheets with factor DNA, costs and disclosures",
                values: [false, false, true, true, true]
            },
            {
                name: "White-Label Advisory Customization",
                tooltip: "Insert advisor firm logo, custom disclosures and client details",
                values: [false, false, false, true, true]
            },
            {
                name: "Statutory FAIS Disclosure Manager",
                tooltip: "Act 37 of 2002 advisory disclaimer templates & compliance sign-offs",
                values: [false, false, false, true, true]
            }
        ]
    },
    {
        category: "Institutional Governance, Workspaces & API",
        features: [
            {
                name: "Cloud Portfolio Vaults",
                tooltip: "Maximum number of persistent cloud portfolios",
                values: ["1 Sandbox", "5 Portfolios", "Unlimited", "Unlimited", "Unlimited"]
            },
            {
                name: "Multi-Client Portfolio Vaults",
                tooltip: "Segregated client accounts with individual risk targets",
                values: [false, false, false, true, true]
            },
            {
                name: "Collaborative Team Workspaces & RBAC",
                tooltip: "Role-Based Access Control (Admin, Analyst, Viewer permissions)",
                values: [false, false, false, true, true]
            },
            {
                name: "Portfolio Versioning & Git-Style Diffing",
                tooltip: "Immutable snapshot history, delta diffing, release tagging, and rollbacks",
                values: [false, false, false, true, true]
            },
            {
                name: "Cryptographic Peer Sharing",
                tooltip: "URL-safe base64 tokens with SHA-256 tamper-proof checksums",
                values: [false, false, true, true, true]
            },
            {
                name: "Data Lineage & Audit Log (CSV Export)",
                tooltip: "Cryptographically traceable user action trail for compliance audits",
                values: [false, false, false, false, true]
            },
            {
                name: "Programmatic REST API Gateway",
                tooltip: "High-throughput API keys with real-time portfolio optimization endpoints",
                values: [false, false, false, false, "120 req/min"]
            },
            {
                name: "Enterprise Single Sign-On (SAML / OIDC)",
                tooltip: "Corporate Active Directory, Okta, and Azure AD integration",
                values: [false, false, false, false, true]
            }
        ]
    }
];

/**
 * Institutional FAQ Knowledge Base
 */
export const FAQ_ITEMS = [
    {
        q: "How does the annual billing discount work?",
        a: "Annual subscriptions provide roughly 16% to 20% discount compared to monthly billing—equivalent to 2 months free per year. You are billed once annually in South African Rand (ZAR) via secure card or EFT gateway."
    },
    {
        q: "Can I upgrade, downgrade or cancel my plan at any time?",
        a: "Yes. You can switch your tier at any point from your billing dashboard. If upgrading mid-cycle, you will only be charged the pro-rated difference. If cancelling, your access continues until the end of your prepaid period."
    },
    {
        q: "How does the Regulation 28 Compliance Evaluator function?",
        a: "Our compliance engine performs deep constituent look-through across your portfolio holdings. It evaluates aggregate equity exposure (max 75%), property (max 25%), and foreign offshore assets against the SARB/FSCA statutory 45.0% threshold."
    },
    {
        q: "What data sources power the JSE ETF Intelligence Platform?",
        a: "The platform ingests audited End-of-Day (EOD) closing prices, distributions, and SENS disclosures for all active JSE-listed ETFs and AMETFs. Factor scores and covariances are recomputed daily."
    },
    {
        q: "Is this platform compliant with the South African FAIS Act?",
        a: "Yes. The JSE ETF Portfolio Intelligence Platform provides quantitative research, empirical models, and mathematical optimization tools for analytical and decision-support purposes. It does not provide intermediary financial advice as defined under FAIS Act 37 of 2002."
    },
    {
        q: "How do institutional API keys work for automated quant pipelines?",
        a: "Enterprise subscribers can generate live API keys with 120 req/min limits. The REST API exposes programmatic endpoints for portfolio backtesting, Black-Litterman view blending, Markowitz frontiers, and Regulation 28 verification."
    }
];

/**
 * Renders an upgrade prompt modal if the user attempts to access a restricted feature
 */
export function renderUpgradeModal(featureName, requiredPlan = "investor") {
    if (typeof document === "undefined") return;

    const existing = document.getElementById("modal-upgrade-prompt");
    if (existing) existing.remove();

    const plan = PRICING_CONFIG.plans[requiredPlan] || PRICING_CONFIG.plans.investor;

    const modal = document.createElement("div");
    modal.id = "modal-upgrade-prompt";
    modal.className = "global-modal-overlay active";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; z-index: 10000; padding: 20px;
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 500px; padding: 28px; border: 1px solid rgba(0, 242, 254, 0.4); border-radius: 14px; box-shadow: 0 25px 60px rgba(0,0,0,0.8); position: relative; background: var(--bg-surface, #0f172a); text-align: center;">
            <button type="button" onclick="document.getElementById('modal-upgrade-prompt').remove()" style="position: absolute; top: 16px; right: 16px; background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 22px; line-height: 1;">&times;</button>
            
            <div style="width: 54px; height: 54px; border-radius: 14px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.35); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px auto; color: var(--accent);">
                <i data-lucide="lock" style="width: 26px; height: 26px;"></i>
            </div>

            <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: var(--accent); letter-spacing: 1.2px; background: rgba(0, 242, 254, 0.12); padding: 4px 12px; border-radius: 50px; border: 1px solid rgba(0, 242, 254, 0.3);">
                ${plan.name} Tier Feature
            </span>

            <h3 style="font-size: 19px; font-weight: 800; color: var(--text-primary); margin: 14px 0 6px 0;">Unlock ${featureName}</h3>
            <p style="font-size: 13px; color: var(--text-secondary); line-height: 1.5; margin: 0 0 20px 0;">
                <strong>${featureName}</strong> is part of the <strong>${plan.name}</strong> suite (${plan.monthlyPrice ? 'R' + plan.monthlyPrice + '/month' : 'Institutional'}). Upgrade your workspace to unlock advanced quantitative analytics, full historical depth, and multi-portfolio vaults.
            </p>

            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px 16px; text-align: left; margin-bottom: 22px;">
                <span style="font-size: 10.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 8px; letter-spacing: 0.5px;">Highlights in ${plan.name}:</span>
                <ul style="margin: 0; padding-left: 20px; font-size: 12.5px; color: var(--text-secondary); line-height: 1.6;">
                    ${plan.features.slice(0, 4).map(f => `<li>${f}</li>`).join("")}
                </ul>
            </div>

            <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
                <button type="button" onclick="document.getElementById('modal-upgrade-prompt').remove()" style="padding: 10px 18px; border-radius: 8px; background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 12px; font-weight: 700; cursor: pointer;">
                    Keep Free Sandbox
                </button>
                <button type="button" onclick="document.getElementById('modal-upgrade-prompt').remove(); renderPurchaseAuthModal('${plan.id}');" style="padding: 10px 22px; border-radius: 8px; background: var(--accent-gradient, #00f2fe); color: #000; font-size: 12px; font-weight: 800; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 4px 15px rgba(0, 242, 254, 0.35);">
                    <i data-lucide="shield-check" style="width: 14px; height: 14px;"></i> Authorize &amp; Upgrade (${plan.name})
                </button>
                <a href="pricing.html?plan=${plan.id}" style="padding: 10px 16px; border-radius: 8px; background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 12px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
                    Compare All Plans &rarr;
                </a>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

/**
 * Returns current plan's numerical and functional limits
 */
export function getUserLimits() {
    const plan = getUserPlan();
    return (PRICING_CONFIG.plans[plan] || PRICING_CONFIG.plans.free).limits;
}

/**
 * Returns list of feature keys unlocked under current user plan
 */
export function getUnlockedFeatures() {
    const userPlan = getUserPlan();
    return Object.keys(FEATURE_ENTITLEMENT_MAP).filter(feat => hasFeatureAccess(userPlan, feat));
}

/**
 * Validates whether a user object represents an actual registered account
 * @param {any} u
 * @returns {boolean}
 */
export function isValidRegisteredUser(u) {
    if (!u || typeof u !== "object") return false;
    if (u.isGuest === true) return false;

    // Reject if global app state marks session as guest
    if (typeof window !== "undefined" && window.state && window.state.isGuest === true) {
        return false;
    }

    const id = String(u.id || "").trim();
    if (!id || id === "local_sandbox_user" || id === "user_active_session" || id.startsWith("local-") || id.startsWith("guest-")) {
        return false;
    }

    const email = String(u.email || "").trim().toLowerCase();
    if (!email || email === "guest@sandbox" || email.endsWith("@sandbox") || !email.includes("@") || !email.includes(".")) {
        return false;
    }

    return true;
}

/**
 * Checks if the current user session is authenticated (non-guest registered user)
 * @returns {boolean}
 */
export function isUserAuthenticated() {
    // 1. Prefer authenticated user in localStorage
    if (typeof localStorage !== "undefined") {
        try {
            const stored = localStorage.getItem("auth_current_user");
            if (stored) {
                const u = JSON.parse(stored);
                if (isValidRegisteredUser(u)) return true;
            }
        } catch (e) {}
    }

    // 2. Check window.currentUser
    if (typeof window !== "undefined" && isValidRegisteredUser(window.currentUser)) {
        return true;
    }

    return false;
}

/**
 * Retrieves the currently authenticated user object, or null if guest
 * @returns {object|null}
 */
export function getAuthenticatedUser() {
    if (typeof localStorage !== "undefined") {
        try {
            const stored = localStorage.getItem("auth_current_user");
            if (stored) {
                const u = JSON.parse(stored);
                if (isValidRegisteredUser(u)) return u;
            }
        } catch (e) {}
    }

    if (typeof window !== "undefined" && isValidRegisteredUser(window.currentUser)) {
        return window.currentUser;
    }

    return null;
}

/**
 * Checks for and automatically resumes a pending plan purchase after registration or login
 */
export function checkAndResumePendingPurchase() {
    if (typeof sessionStorage === "undefined" || !isUserAuthenticated()) return;
    const raw = sessionStorage.getItem("jse_pending_plan_purchase");
    if (!raw) return;

    try {
        const pending = JSON.parse(raw);
        if (pending && pending.planId) {
            sessionStorage.removeItem("jse_pending_plan_purchase");
            setTimeout(() => {
                renderPurchaseAuthModal(
                    pending.planId,
                    pending.billingCycle || "annual",
                    pending.promoCode || "",
                    pending.paymentMethod || ""
                );
            }, 600);
        }
    } catch (e) {
        sessionStorage.removeItem("jse_pending_plan_purchase");
    }
}

/**
 * Renders the Registration Required Modal before allowing plan purchase
 * @param {string} targetPlanId
 * @param {'monthly' | 'annual'} defaultCycle
 * @param {string} initialPromo
 * @param {string} initialMethodCode
 */
export function renderRegistrationPromptModal(targetPlanId = "investor", defaultCycle = "annual", initialPromo = "", initialMethodCode = "") {
    if (typeof document === "undefined") return;

    const existingPrompt = document.getElementById("modal-registration-required");
    if (existingPrompt) existingPrompt.remove();

    const plan = PRICING_CONFIG.plans[targetPlanId] || PRICING_CONFIG.plans.investor;
    const priceInfo = calculatePlanPrice(targetPlanId, defaultCycle, initialPromo);
    const resolvedMethod = getPayFastMethodMeta(initialMethodCode);
    const normalizedMethodCode = resolvedMethod.code;

    // Save pending purchase intent (including selected payment rail) to resume automatically upon sign-up or login
    if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("jse_pending_plan_purchase", JSON.stringify({
            planId: targetPlanId,
            billingCycle: defaultCycle,
            promoCode: initialPromo,
            paymentMethod: normalizedMethodCode
        }));
    }

    const modal = document.createElement("div");
    modal.id = "modal-registration-required";
    modal.className = "global-modal-overlay active";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); backdrop-filter: blur(10px);
        display: flex; align-items: center; justify-content: center; z-index: 10003; padding: 16px;
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 500px; padding: 30px; border: 1.5px solid rgba(0, 242, 254, 0.45); border-radius: 16px; box-shadow: 0 25px 60px rgba(0,0,0,0.9); background: var(--bg-surface, #0f172a); text-align: center; position: relative; animation: fadeIn 0.25s ease;">
            <button type="button" id="btn-close-reg-prompt" style="position: absolute; top: 16px; right: 18px; background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 22px; line-height: 1;">&times;</button>

            <!-- Lock / Shield Icon -->
            <div style="width: 54px; height: 54px; border-radius: 14px; background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.35); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px auto; color: var(--accent);">
                <i data-lucide="user-plus" style="width: 26px; height: 26px;"></i>
            </div>

            <!-- Title & Subtitle -->
            <div style="display: inline-flex; align-items: center; gap: 6px; background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); border-radius: 50px; padding: 4px 14px; margin-bottom: 10px;">
                <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.8px; color: var(--accent);">Account Required to Purchase</span>
            </div>
            <h2 style="font-size: 21px; font-weight: 800; color: var(--text-primary); margin: 0 0 8px 0; letter-spacing: -0.3px;">
                Register to Subscribe to ${plan.name}
            </h2>
            <p style="font-size: 13px; color: var(--text-secondary); line-height: 1.55; margin: 0 0 20px 0;">
                To activate a commercial tier, please create a free personal account or sign in. This permanently binds your subscription, cloud vaults, and mathematical models to your verified identity.
            </p>

            <!-- Plan Summary Pill -->
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 10px; padding: 14px 16px; margin-bottom: 22px; text-align: left; display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <span style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; display: block;">Selected Plan:</span>
                    <strong style="font-size: 15px; color: var(--text-primary);">${plan.name} Tier</strong>
                    <span style="font-size: 11px; color: var(--text-muted); display: block; margin-top: 2px;">
                        ${defaultCycle === 'annual' ? 'Billed annually (~16% discount)' : 'Billed monthly'}${normalizedMethodCode ? ` &bull; ${resolvedMethod.label}` : ''}
                    </span>
                </div>
                <div style="text-align: right;">
                    <div style="font-size: 20px; font-weight: 800; color: var(--accent);">
                        R${priceInfo.effectivePrice}
                    </div>
                    <span style="font-size: 10px; color: var(--text-muted);">${defaultCycle === 'annual' ? '/year' : '/month'}</span>
                </div>
            </div>

            <!-- Value Props List -->
            <div style="text-align: left; margin-bottom: 24px; font-size: 12px; color: var(--text-secondary); display: flex; flex-direction: column; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="shield-check" style="width: 14px; height: 14px; color: #10b981; flex-shrink: 0;"></i>
                    <span><strong>Permanent Entitlements:</strong> Fast cross-device activation via Supabase auth</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="cloud" style="width: 14px; height: 14px; color: #10b981; flex-shrink: 0;"></i>
                    <span><strong>Cloud Vaults:</strong> Secure cloud syncing for custom ETF portfolios and stress tests</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="file-check" style="width: 14px; height: 14px; color: #10b981; flex-shrink: 0;"></i>
                    <span><strong>Statutory FAIS Compliance:</strong> Automated VAT receipts and institutional audit trails</span>
                </div>
            </div>

            <!-- Actions -->
            <div style="display: flex; flex-direction: column; gap: 10px;">
                <button type="button" id="btn-prompt-signup" style="width: 100%; padding: 13px; border-radius: 10px; background: var(--accent-gradient, #00f2fe); color: #000; font-size: 13.5px; font-weight: 800; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 18px rgba(0, 242, 254, 0.35); transition: transform 0.15s ease;">
                    <i data-lucide="user-plus" style="width: 16px; height: 16px;"></i>
                    <span>Create Free Account &amp; Continue &rarr;</span>
                </button>
                <button type="button" id="btn-prompt-login" style="width: 100%; padding: 11px; border-radius: 10px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 12.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px;">
                    <i data-lucide="log-in" style="width: 14px; height: 14px; color: var(--accent);"></i>
                    <span>Already Have an Account? Log In</span>
                </button>
                <button type="button" id="btn-prompt-cancel" style="background: transparent; border: none; color: var(--text-muted); font-size: 11.5px; font-weight: 600; cursor: pointer; padding: 6px; text-decoration: underline;">
                    Cancel &amp; Return to Plans
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    const closeModal = () => modal.remove();
    const btnClose = modal.querySelector("#btn-close-reg-prompt");
    if (btnClose) btnClose.onclick = closeModal;
    const btnCancel = modal.querySelector("#btn-prompt-cancel");
    if (btnCancel) btnCancel.onclick = closeModal;

    const btnSignup = modal.querySelector("#btn-prompt-signup");
    if (btnSignup) {
        btnSignup.onclick = () => {
            closeModal();
            if (typeof window.openAuthModal === "function") {
                window.openAuthModal("register");
            } else {
                const authModal = document.getElementById("auth-modal");
                if (authModal) {
                    authModal.classList.remove("hide");
                    document.getElementById("tab-register")?.click();
                } else {
                    window.location.href = "index.html#auth-register";
                }
            }
        };
    }

    const btnLogin = modal.querySelector("#btn-prompt-login");
    if (btnLogin) {
        btnLogin.onclick = () => {
            closeModal();
            if (typeof window.openAuthModal === "function") {
                window.openAuthModal("login");
            } else {
                const authModal = document.getElementById("auth-modal");
                if (authModal) {
                    authModal.classList.remove("hide");
                    document.getElementById("tab-login")?.click();
                } else {
                    window.location.href = "index.html#auth-login";
                }
            }
        };
    }
}

/**
 * Official PayFast South Africa Payment Options with Branded Visual Marks
 */
export const PAYFAST_SA_METHODS = [
    {
        code: "",
        id: "all",
        label: "All PayFast SA Methods",
        shortLabel: "All PayFast SA Methods",
        subtitle: "Pick Visa, Mastercard, Instant EFT, Capitec Pay, SnapScan, Apple Pay, Mobicred or SCode on PayFast",
        supportsRecurring: true,
        badge: "Recommended",
        category: "all",
        accentColor: "#d4a84b",
        accentBg: "rgba(212, 168, 75, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(212,168,75,0.18)" stroke="#d4a84b" stroke-width="1.4"/><path d="M9.5 14.5l3 3 6-7" stroke="#d4a84b" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        icon: "sparkles"
    },
    {
        code: "cc",
        id: "credit_card",
        label: "Credit / Cheque Card",
        shortLabel: "Credit / Cheque Card",
        subtitle: "Visa, Mastercard & Amex · 3D Secure",
        supportsRecurring: true,
        badge: "Auto-Renew",
        category: "cards",
        accentColor: "#e2bc69",
        accentBg: "rgba(212, 168, 75, 0.14)",
        svgMark: `<svg viewBox="0 0 32 22" width="26" height="18" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="20" rx="4" fill="#1b2130" stroke="#3a4559" stroke-width="1.2"/><circle cx="13" cy="11" r="5" fill="#e55661" fill-opacity="0.9"/><circle cx="19" cy="11" r="5" fill="#d4a84b" fill-opacity="0.88"/></svg>`,
        icon: "credit-card"
    },
    {
        code: "dc",
        id: "debit_card",
        label: "Debit Card",
        shortLabel: "SA Debit Card",
        subtitle: "Cheque & Debit · Visa / Mastercard",
        supportsRecurring: true,
        badge: "Auto-Renew",
        category: "cards",
        accentColor: "#93c5fd",
        accentBg: "rgba(59, 130, 246, 0.14)",
        svgMark: `<svg viewBox="0 0 32 22" width="26" height="18" fill="none" aria-hidden="true"><rect x="1" y="1" width="30" height="20" rx="4" fill="#162133" stroke="#3b82f6" stroke-opacity="0.55" stroke-width="1.2"/><rect x="4" y="6" width="7" height="5" rx="1.2" fill="#d4a84b"/><line x1="4" y1="15.5" x2="18" y2="15.5" stroke="#93c5fd" stroke-width="1.6" stroke-linecap="round"/></svg>`,
        icon: "credit-card"
    },
    {
        code: "ef",
        id: "instant_eft",
        label: "Instant EFT",
        shortLabel: "Instant EFT",
        subtitle: "Capitec Pay, FNB, Standard, Absa, Nedbank, Investec",
        supportsRecurring: false,
        badge: "SA Banks",
        category: "eft",
        accentColor: "#2ec282",
        accentBg: "rgba(46, 194, 130, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(46,194,130,0.16)" stroke="#2ec282" stroke-opacity="0.5" stroke-width="1.2"/><path d="M7 11.5L14 7.5l7 4M8.5 13v6M12.2 13v6M15.8 13v6M19.5 13v6M7 20.5h14" stroke="#2ec282" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        icon: "landmark"
    },
    {
        code: "ss",
        id: "snapscan",
        label: "SnapScan",
        shortLabel: "SnapScan",
        subtitle: "Instant QR scan from SnapScan app",
        supportsRecurring: false,
        badge: "QR Wallet",
        category: "wallets",
        accentColor: "#38bdf8",
        accentBg: "rgba(56, 189, 248, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(56,189,248,0.16)" stroke="#38bdf8" stroke-opacity="0.5" stroke-width="1.2"/><rect x="7" y="7" width="5" height="5" rx="1" stroke="#38bdf8" stroke-width="1.5"/><rect x="16" y="7" width="5" height="5" rx="1" stroke="#38bdf8" stroke-width="1.5"/><rect x="7" y="16" width="5" height="5" rx="1" stroke="#38bdf8" stroke-width="1.5"/><path d="M16 16h2v2h-2zm3 3h2v2h-2zm-3 2h2" stroke="#38bdf8" stroke-width="1.5" stroke-linecap="round"/></svg>`,
        icon: "qr-code"
    },
    {
        code: "mp",
        id: "scan_to_pay",
        label: "Scan to Pay / Masterpass",
        shortLabel: "Scan to Pay",
        subtitle: "Bank app QR & Masterpass SA",
        supportsRecurring: false,
        badge: "QR Wallet",
        category: "wallets",
        accentColor: "#2dd4bf",
        accentBg: "rgba(45, 212, 191, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(45,212,191,0.16)" stroke="#2dd4bf" stroke-opacity="0.5" stroke-width="1.2"/><path d="M8 10.5V8h2.5M17.5 8H20v2.5M20 17.5V20h-2.5M10.5 20H8v-2.5M10 14h8" stroke="#2dd4bf" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        icon: "smartphone"
    },
    {
        code: "ap",
        id: "apple_pay",
        label: "Apple Pay",
        shortLabel: "Apple Pay",
        subtitle: "Touch ID / Face ID express checkout",
        supportsRecurring: false,
        badge: "Express",
        category: "wallets",
        accentColor: "#f3f1ec",
        accentBg: "rgba(243, 241, 236, 0.10)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(243,241,236,0.12)" stroke="rgba(243,241,236,0.35)" stroke-width="1.2"/><path d="M16.5 9.2c.6-.7 1-1.6.9-2.5-.9.1-1.9.6-2.5 1.3-.5.6-1 1.5-.9 2.4 1 .1 1.9-.5 2.5-1.2zm2.8 5.2c0-1.6 1.3-2.4 1.4-2.4-.8-1.1-2-1.3-2.4-1.3-1-.1-2 .6-2.5.6-.5 0-1.3-.6-2.1-.6-1.1 0-2.1.6-2.6 1.6-1.1 2-.3 4.9.8 6.5.5.8 1.2 1.6 2 1.6.8 0 1.1-.5 2.1-.5s1.2.5 2.1.5c.9 0 1.4-.8 2-1.6.6-.9.9-1.7.9-1.8-.1 0-1.7-.7-1.7-2.6z" fill="#f3f1ec"/></svg>`,
        icon: "smartphone"
    },
    {
        code: "sp",
        id: "samsung_pay",
        label: "Samsung Pay",
        shortLabel: "Samsung Pay",
        subtitle: "Tap & Pay on Samsung Galaxy",
        supportsRecurring: false,
        badge: "Express",
        category: "wallets",
        accentColor: "#818cf8",
        accentBg: "rgba(129, 140, 248, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(129,140,248,0.16)" stroke="#818cf8" stroke-opacity="0.5" stroke-width="1.2"/><text x="14" y="17.5" text-anchor="middle" fill="#c7d2fe" font-family="sans-serif" font-size="9.5" font-weight="800">Pay</text></svg>`,
        icon: "smartphone"
    },
    {
        code: "mc",
        id: "mobicred",
        label: "Mobicred",
        shortLabel: "Mobicred",
        subtitle: "SA monthly credit instalments (BNPL)",
        supportsRecurring: false,
        badge: "Instalments",
        category: "credit",
        accentColor: "#f59e0b",
        accentBg: "rgba(245, 158, 11, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(245,158,11,0.16)" stroke="#f59e0b" stroke-opacity="0.5" stroke-width="1.2"/><path d="M7.5 18.5v-9l4 5 2.5-3.2 2.5 3.2 4-5v9" stroke="#fbbf24" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
        icon: "wallet"
    },
    {
        code: "sc",
        id: "scode",
        label: "SCode Retail Pay",
        shortLabel: "SCode Retail",
        subtitle: "Pay at Checkers, Shoprite, Pick n Pay & Usave",
        supportsRecurring: false,
        badge: "Retail Cash",
        category: "credit",
        accentColor: "#f472b6",
        accentBg: "rgba(244, 114, 182, 0.14)",
        svgMark: `<svg viewBox="0 0 28 28" width="24" height="24" fill="none" aria-hidden="true"><rect x="2" y="2" width="24" height="24" rx="7" fill="rgba(244,114,182,0.16)" stroke="#f472b6" stroke-opacity="0.5" stroke-width="1.2"/><path d="M8 9v10M11 9v10M13.5 9v10M16.5 9v10M20 9v10" stroke="#f9a8d4" stroke-width="1.6" stroke-linecap="round"/></svg>`,
        icon: "store"
    }
];

function getPayFastMethodMeta(code) {
    const clean = String(code ?? "").trim().toLowerCase();
    return PAYFAST_SA_METHODS.find(m => m.code === clean || m.id === clean) || PAYFAST_SA_METHODS[0];
}

/**
 * Submits a server-signed PayFast form payload via standard browser POST redirect
 * (PCI-DSS compliant: no card numbers ever touch our servers).
 */
function submitSignedPayFastForm(actionUrl, orderedFields) {
    const form = document.createElement("form");
    form.method = "POST";
    form.action = actionUrl;
    form.style.display = "none";

    for (const [key, val] of orderedFields) {
        if (val === undefined || val === null || String(val).trim() === "") continue;
        const input = document.createElement("input");
        input.type = "hidden";
        input.name = key;
        input.value = String(val);
        form.appendChild(input);
    }

    document.body.appendChild(form);
    form.submit();
}

/**
 * Handles return_url / cancel_url callbacks from PayFast South Africa on pricing.html
 */
export async function handlePayFastReturnCallback() {
    if (typeof window === "undefined") return null;
    const params = new URLSearchParams(window.location.search);
    const statusParam = (params.get("payfast") || "").toLowerCase();
    if (!statusParam) return null;

    const mPaymentId = params.get("m_payment_id") || "";
    const planParam = (params.get("plan") || "").toLowerCase();
    const cycleParam = (params.get("cycle") || "annual").toLowerCase();
    const methodParam = (params.get("method") || "all").toLowerCase();
    const amountParam = parseFloat(params.get("amount") || "0");

    // Clean URL immediately so refresh does not re-trigger the modal
    try {
        const cleanUrl = window.location.pathname + (window.location.hash || "");
        window.history.replaceState({}, document.title, cleanUrl);
    } catch (_) {}

    if (statusParam === "cancelled") {
        return {
            status: "cancelled",
            m_payment_id: mPaymentId,
            plan_id: planParam,
            message: "PayFast checkout was cancelled. No charge was made — you can retry or select another South African payment method anytime."
        };
    }

    if (statusParam === "success") {
        let serverStatus = null;
        if (mPaymentId) {
            try {
                const res = await fetch(`/api/payfast/status?m_payment_id=${encodeURIComponent(mPaymentId)}`);
                if (res.ok) serverStatus = await res.json();
            } catch (_) {}
        }

        let pendingLocal = null;
        try {
            const raw = sessionStorage.getItem("jse_payfast_pending");
            if (raw) {
                pendingLocal = JSON.parse(raw);
                sessionStorage.removeItem("jse_payfast_pending");
            }
        } catch (_) {}

        const resolvedPlan = (serverStatus?.plan_id || pendingLocal?.plan_id || planParam || "investor").toLowerCase();
        const plan = PRICING_CONFIG.plans[resolvedPlan] || PRICING_CONFIG.plans.investor;
        const resolvedCycle = serverStatus?.billing_cycle || pendingLocal?.billing_cycle || cycleParam || "annual";
        const resolvedMethod = getPayFastMethodMeta(serverStatus?.payment_method || pendingLocal?.payment_method || methodParam);
        const resolvedAmount = Number.isFinite(serverStatus?.effective_price)
            ? serverStatus.effective_price
            : (Number.isFinite(pendingLocal?.effective_price) ? pendingLocal.effective_price : amountParam || plan.annualPrice);

        const authResult = {
            status: serverStatus?.status === "COMPLETE" ? "COMPLETE" : "AUTHORIZED",
            gateway: "PayFast South Africa",
            mode: serverStatus?.mode || pendingLocal?.mode || "sandbox",
            authorization_code: serverStatus?.pf_payment_id ? `PF-${serverStatus.pf_payment_id}` : (mPaymentId || `PF-ZAR-${Date.now()}`),
            transaction_id: mPaymentId || serverStatus?.m_payment_id || `pf_${Date.now()}`,
            payment_method_label: resolvedMethod.label,
            plan_id: resolvedPlan,
            plan_name: plan.name,
            billing_cycle: resolvedCycle,
            effective_price: resolvedAmount,
            currency: "ZAR",
            timestamp: serverStatus?.completed_at || new Date().toISOString()
        };

        setUserPlan(resolvedPlan);
        try {
            localStorage.setItem("jse_purchase_auth", JSON.stringify(authResult));
        } catch (_) {}

        syncSidebarEntitlements();
        checkPageEntitlement();
        renderAuthSuccessModal(authResult);
        return authResult;
    }

    return null;
}

/**
 * Renders the PayFast South Africa Checkout Modal (10 SA Payment Rails + Subscriptions / Once-Off)
 * @param {string} targetPlanId - 'investor' | 'professional' | 'advisor' | 'enterprise'
 * @param {'monthly' | 'annual'} defaultCycle
 * @param {string} initialPromo
 */
export function renderPurchaseAuthModal(targetPlanId = "investor", defaultCycle = "annual", initialPromo = "", initialMethodCode = "") {
    if (typeof document === "undefined") return;

    const existing = document.getElementById("modal-purchase-auth");
    if (existing) existing.remove();

    if (targetPlanId === "enterprise") {
        if (window.renderPricingView) {
            window.location.href = "pricing.html";
        }
        return;
    }

    // MANDATORY REGISTRATION GUARD: Guests cannot purchase paid tiers without registering first
    if (targetPlanId !== "free" && !isUserAuthenticated()) {
        renderRegistrationPromptModal(targetPlanId, defaultCycle, initialPromo, initialMethodCode);
        return;
    }

    let currentPlanId = targetPlanId;
    let currentCycle = defaultCycle;
    let promoInputVal = initialPromo;
    let promoDiscountPercent = 0;
    let promoMessageText = "";
    let selectedMethodCode = getPayFastMethodMeta(initialMethodCode).code;
    let autoRenewEnabled = true;
    let gatewayMode = "sandbox";
    let checkoutError = "";

    const authUser = getAuthenticatedUser();
    let buyerNameVal = authUser?.user_metadata?.first_name
        ? `${authUser.user_metadata.first_name} ${authUser.user_metadata.last_name || ""}`.trim()
        : (authUser?.first_name || "");
    let buyerEmailVal = authUser?.email || "";

    if (initialPromo) {
        const check = validatePromoCode(initialPromo, currentPlanId);
        if (check.valid) {
            promoDiscountPercent = check.discountPercent;
            promoMessageText = check.message;
        }
    }

    const modal = document.createElement("div");
    modal.id = "modal-purchase-auth";
    modal.className = "global-modal-overlay active";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(6, 8, 12, 0.84); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; z-index: 10002; padding: 14px;
    `;

    // Fetch live PayFast gateway mode (sandbox vs live) asynchronously
    fetch("/api/payfast/config")
        .then(r => (r.ok ? r.json() : null))
        .then(cfg => {
            if (cfg && cfg.mode) {
                gatewayMode = cfg.mode;
                const badge = modal.querySelector("#pf-mode-badge");
                if (badge) {
                    badge.textContent = cfg.mode === "live" ? "PayFast Live · ZAR" : "PayFast Sandbox · ZAR";
                }
                const sandboxHint = modal.querySelector("#pf-sandbox-method-hint");
                if (sandboxHint) {
                    sandboxHint.style.display = cfg.mode === "live" ? "none" : "block";
                }
            }
        })
        .catch(() => {});

    function computeCurrentTotal() {
        return calculatePlanPrice(currentPlanId, currentCycle, promoInputVal);
    }

    function renderModalBody() {
        const prevCard = modal.querySelector(".pf-modal-card");
        const prevScrollTop = prevCard ? prevCard.scrollTop : 0;

        const plan = PRICING_CONFIG.plans[currentPlanId] || PRICING_CONFIG.plans.investor;
        const priceInfo = computeCurrentTotal();
        const activeMethod = getPayFastMethodMeta(selectedMethodCode);
        const effectiveRecurring = autoRenewEnabled && activeMethod.supportsRecurring;
        const userDisplay = buyerEmailVal || authUser?.id || "Registered User";
        const ctaLabel = selectedMethodCode
            ? `Pay with ${activeMethod.label} &bull; R${priceInfo.effectivePrice.toLocaleString("en-ZA")}.00`
            : `Pay via PayFast South Africa &bull; R${priceInfo.effectivePrice.toLocaleString("en-ZA")}.00`;
        const spinnerLabel = selectedMethodCode
            ? `Signing MD5 payload &amp; routing to ${activeMethod.label} via PayFast SA...`
            : `Signing MD5 payload &amp; redirecting to PayFast South Africa...`;

        modal.innerHTML = `
            <div class="glass-box pf-modal-card" style="width: 100%; max-width: 620px; max-height: 92vh; overflow-y: auto; padding: 22px 24px; border: 1px solid var(--border-hover, rgba(212, 168, 75, 0.35)); border-radius: 14px; box-shadow: 0 24px 60px rgba(0,0,0,0.75); position: relative; background: var(--bg-panel, #11141a); color: var(--text-primary, #f3f1ec); font-family: inherit; box-sizing: border-box;">
                <button type="button" id="btn-close-purchase-modal" aria-label="Close checkout" style="position: absolute; top: 14px; right: 16px; background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 24px; line-height: 1;">&times;</button>

                <!-- PayFast SA Gateway Header -->
                <div style="display: flex; align-items: flex-start; gap: 12px; margin-bottom: 18px; padding-right: 28px;">
                    <div style="width: 42px; height: 42px; border-radius: 10px; background: var(--accent-soft, rgba(212,168,75,0.12)); border: 1px solid var(--border-hover, rgba(212,168,75,0.34)); display: flex; align-items: center; justify-content: center; color: var(--accent); flex-shrink: 0;">
                        <i data-lucide="shield-check" style="width: 22px; height: 22px;"></i>
                    </div>
                    <div style="min-width: 0; flex: 1;">
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <h2 style="font-size: 17px; font-weight: 800; color: var(--text-primary); margin: 0;">PayFast South Africa Checkout</h2>
                            <span id="pf-mode-badge" style="font-size: 9.5px; font-weight: 800; background: var(--success-bg, rgba(46, 194, 130, 0.12)); color: var(--success, #2ec282); border: 1px solid rgba(46, 194, 130, 0.35); padding: 2px 8px; border-radius: 50px; text-transform: uppercase;">
                                ${gatewayMode === "live" ? "PayFast Live · ZAR" : "PayFast Sandbox · ZAR"}
                            </span>
                        </div>
                        <p style="font-size: 11.5px; color: var(--text-muted); margin: 3px 0 0 0;">
                            PCI-DSS Level 1 Hosted Gateway &bull; Cards, Instant EFT, Capitec Pay, SnapScan, Scan to Pay, Mobicred &amp; SCode
                        </p>
                        <div style="font-size: 11px; color: var(--success, #2ec282); font-weight: 700; display: inline-flex; align-items: center; gap: 5px; margin-top: 6px; background: var(--success-bg, rgba(46, 194, 130, 0.1)); border: 1px solid rgba(46, 194, 130, 0.28); border-radius: 4px; padding: 2px 8px;">
                            <i data-lucide="user-check" style="width: 12px; height: 12px;"></i>
                            <span>Account: <strong>${userDisplay}</strong></span>
                        </div>
                    </div>
                </div>

                <!-- Plan Selection Strip -->
                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 14px;">
                    ${["investor", "professional", "advisor"].map(pid => {
                        const p = PRICING_CONFIG.plans[pid];
                        const isSel = pid === currentPlanId;
                        return `
                            <button type="button" class="btn-select-tier-pill" data-plan="${pid}" style="padding: 9px 8px; border-radius: 8px; cursor: pointer; text-align: center; transition: background-color 160ms ease, border-color 160ms ease; ${isSel ? 'background: var(--accent-soft); border: 1.5px solid var(--accent); color: var(--accent); font-weight: 800;' : 'background: var(--bg-card); border: 1px solid var(--border-color); color: var(--text-secondary); font-weight: 600;'}">
                                <div style="font-size: 12px;">${p.name}</div>
                                <div style="font-size: 10.5px; color: ${isSel ? 'var(--text-primary)' : 'var(--text-muted)'}; margin-top: 2px; font-variant-numeric: tabular-nums;">
                                    R${currentCycle === "annual" ? p.annualPrice.toLocaleString("en-ZA") + "/yr" : p.monthlyPrice + "/mo"}
                                </div>
                            </button>
                        `;
                    }).join("")}
                </div>

                <!-- Billing Cadence & Recurring Row -->
                <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                        <span style="font-size: 12px; font-weight: 700; color: var(--text-secondary);">Billing Cadence</span>
                        <div style="display: inline-flex; background: var(--bg-main); border: 1px solid var(--border-color); border-radius: 50px; padding: 2px; gap: 4px;">
                            <button type="button" id="toggle-monthly" style="padding: 5px 13px; border-radius: 50px; font-size: 11px; font-weight: 700; border: none; cursor: pointer; ${currentCycle === "monthly" ? 'background: var(--accent); color: var(--accent-ink, #0b0d10);' : 'background: transparent; color: var(--text-muted);'}">
                                Monthly
                            </button>
                            <button type="button" id="toggle-annual" style="padding: 5px 13px; border-radius: 50px; font-size: 11px; font-weight: 700; border: none; cursor: pointer; ${currentCycle === "annual" ? 'background: var(--accent); color: var(--accent-ink, #0b0d10);' : 'background: transparent; color: var(--text-muted);'}">
                                Annual (Save ~16%)
                            </button>
                        </div>
                    </div>

                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; border-top: 1px solid var(--border-color); padding-top: 8px; flex-wrap: wrap;">
                        <label style="display: inline-flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--text-secondary); cursor: ${activeMethod.supportsRecurring ? 'pointer' : 'not-allowed'}; opacity: ${activeMethod.supportsRecurring ? '1' : '0.65'};">
                            <input type="checkbox" id="chk-pf-recurring" ${effectiveRecurring ? "checked" : ""} ${activeMethod.supportsRecurring ? "" : "disabled"} style="accent-color: var(--accent); width: 14px; height: 14px;">
                            <span><strong>Auto-renew subscription</strong> (cancel anytime via PayFast)</span>
                        </label>
                        <span style="font-size: 10px; font-weight: 700; color: ${effectiveRecurring ? 'var(--success)' : 'var(--accent)'};">
                            ${effectiveRecurring ? "PayFast Recurring Token" : "Once-Off ZAR Pass"}
                        </span>
                    </div>
                </div>

                <!-- PayFast Multiple South African Payment Options Grid -->
                <div style="margin-bottom: 14px;">
                    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
                        <label style="font-size: 11px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.45px;">
                            Choose Your South African Payment Option
                        </label>
                        <span style="font-size: 10px; font-weight: 700; color: var(--accent);">10 PayFast Rails</span>
                    </div>

                    <!-- Featured Hero Option: All PayFast SA Methods -->
                    ${(() => {
                        const allM = PAYFAST_SA_METHODS[0];
                        const isSel = selectedMethodCode === "";
                        return `
                            <button type="button" class="btn-pf-method pf-method-hero ${isSel ? 'is-selected' : ''}" data-method="" style="width: 100%; margin-bottom: 8px; padding: 11px 12px; border-radius: 10px; cursor: pointer; text-align: left; display: flex; align-items: center; gap: 11px; transition: background-color 160ms ease, border-color 160ms ease, transform 160ms ease; ${isSel ? 'background: linear-gradient(135deg, rgba(212,168,75,0.16) 0%, rgba(212,168,75,0.05) 100%); border: 1.5px solid var(--accent); box-shadow: 0 6px 18px rgba(212,168,75,0.12);' : 'background: var(--bg-card); border: 1px solid var(--border-color);'}">
                                <span style="flex-shrink: 0; display: inline-flex;">${allM.svgMark}</span>
                                <div style="min-width: 0; flex: 1;">
                                    <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                        <span style="font-size: 12.5px; font-weight: 800; color: var(--text-primary);">${allM.label}</span>
                                        <span style="font-size: 9px; font-weight: 800; padding: 2px 7px; border-radius: 50px; background: var(--accent); color: var(--accent-ink, #0b0d10); text-transform: uppercase; letter-spacing: 0.3px;">Recommended</span>
                                    </div>
                                    <div style="font-size: 10.5px; color: var(--text-secondary); margin-top: 2px; line-height: 1.3;">
                                        Visa &middot; Mastercard &middot; Instant EFT &middot; Capitec Pay &middot; SnapScan &middot; Apple Pay &middot; Mobicred &middot; SCode
                                    </div>
                                </div>
                                <span style="width: 18px; height: 18px; border-radius: 50%; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; border: 1.5px solid ${isSel ? 'var(--accent)' : 'var(--border-color)'}; background: ${isSel ? 'var(--accent)' : 'transparent'}; color: var(--accent-ink, #0b0d10); font-size: 11px; font-weight: 900;">
                                    ${isSel ? '&#10003;' : ''}
                                </span>
                            </button>
                        `;
                    })()}

                    <!-- Specific South African Rail Cards -->
                    <div class="pf-methods-grid" style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px;">
                        ${PAYFAST_SA_METHODS.slice(1).map(m => {
                            const isSel = selectedMethodCode === m.code;
                            return `
                                <button type="button" class="btn-pf-method pf-method-card ${isSel ? 'is-selected' : ''}" data-method="${m.code}" style="padding: 9px 10px; border-radius: 9px; cursor: pointer; text-align: left; display: flex; align-items: center; gap: 9px; transition: background-color 160ms ease, border-color 160ms ease, transform 160ms ease; ${isSel ? 'background: var(--accent-soft); border: 1.5px solid var(--accent); box-shadow: 0 4px 14px rgba(212,168,75,0.12);' : 'background: var(--bg-card); border: 1px solid var(--border-color);'}">
                                    <span style="flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center;">${m.svgMark}</span>
                                    <div style="min-width: 0; flex: 1;">
                                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px;">
                                            <span style="font-size: 11.5px; font-weight: 700; color: var(--text-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${m.shortLabel}</span>
                                            <span style="font-size: 8.5px; font-weight: 800; padding: 1.5px 5px; border-radius: 4px; flex-shrink: 0; background: ${m.accentBg}; color: ${m.accentColor};">${m.badge}</span>
                                        </div>
                                        <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 2px; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${m.subtitle}">
                                            ${m.subtitle}
                                        </div>
                                    </div>
                                    <span style="width: 16px; height: 16px; border-radius: 50%; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; border: 1.5px solid ${isSel ? 'var(--accent)' : 'var(--border-color)'}; background: ${isSel ? 'var(--accent)' : 'transparent'}; color: var(--accent-ink, #0b0d10); font-size: 10px; font-weight: 900;">
                                        ${isSel ? '&#10003;' : ''}
                                    </span>
                                </button>
                            `;
                        }).join("")}
                    </div>

                    ${!activeMethod.supportsRecurring ? `
                        <div style="margin-top: 8px; padding: 8px 11px; border-radius: 7px; background: var(--accent-soft); border: 1px solid var(--border-hover); font-size: 10.5px; color: var(--text-secondary); line-height: 1.35;">
                            <strong style="color: var(--accent);">${activeMethod.label}:</strong> Processed as a secure <strong>Once-Off ${currentCycle === "annual" ? "12-Month" : "1-Month"} ZAR Pass</strong> on PayFast South Africa. No recurring debit is created.
                        </div>
                    ` : ""}

                    ${selectedMethodCode && gatewayMode !== "live" ? `
                        <div id="pf-sandbox-method-hint" style="margin-top: 8px; padding: 8px 11px; border-radius: 7px; background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.28); font-size: 10.5px; color: var(--text-secondary); line-height: 1.35;">
                            <strong style="color: #93c5fd;">Sandbox Note:</strong> Signed payload sends <code>payment_method=${selectedMethodCode}</code> (${activeMethod.label}). PayFast's <em>Sandbox</em> portal simulates all rails via its test wallet; live merchant credentials enforce <strong>${activeMethod.label}</strong> directly.
                        </div>
                    ` : ""}
                </div>

                <!-- Buyer Details + Promo Code -->
                <div class="pf-buyer-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px;">
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); display: block; margin-bottom: 4px; text-transform: uppercase;">Full Name (Receipt)</label>
                        <input type="text" id="input-pf-name" value="${buyerNameVal}" placeholder="e.g. Thabo Mokoena" style="width: 100%; box-sizing: border-box; padding: 7px 10px; font-size: 12px;">
                    </div>
                    <div>
                        <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); display: block; margin-bottom: 4px; text-transform: uppercase;">Receipt Email</label>
                        <input type="email" id="input-pf-email" value="${buyerEmailVal}" placeholder="name@example.co.za" style="width: 100%; box-sizing: border-box; padding: 7px 10px; font-size: 12px;">
                    </div>
                </div>

                <!-- Promo Strip -->
                <div style="margin-bottom: 14px;">
                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); display: block; margin-bottom: 4px; text-transform: uppercase;">
                        Promotional / Member Code
                    </label>
                    <div style="display: flex; gap: 8px;">
                        <input type="text" id="auth-promo-input" value="${promoInputVal}" placeholder="LAUNCH2026, FPI, or STUDENT" style="flex: 1; padding: 7px 10px; font-size: 12px; font-weight: 700; text-transform: uppercase;">
                        <button type="button" id="btn-auth-apply-promo" style="padding: 7px 14px; border-radius: 6px; background: var(--accent-soft); border: 1px solid var(--border-hover); color: var(--accent); font-size: 11.5px; font-weight: 800; cursor: pointer;">
                            Apply
                        </button>
                    </div>
                    ${promoMessageText ? `
                        <div style="font-size: 11px; font-weight: 700; color: ${promoDiscountPercent > 0 ? 'var(--success)' : 'var(--danger)'}; margin-top: 4px;">
                            ${promoMessageText}
                        </div>
                    ` : ""}
                </div>

                <!-- Price Breakdown & Total -->
                <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 10px; padding: 12px 14px; margin-bottom: 16px;">
                    <div style="display: flex; justify-content: space-between; font-size: 12px; color: var(--text-secondary); margin-bottom: 5px;">
                        <span>${plan.name} (${currentCycle === "annual" ? "Annual" : "Monthly"} ${effectiveRecurring ? "Subscription" : "Pass"})</span>
                        <span style="font-variant-numeric: tabular-nums;">R${priceInfo.basePrice.toLocaleString("en-ZA")}.00</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; font-size: 11.5px; color: var(--text-muted); margin-bottom: 5px;">
                        <span>Payment Rail</span>
                        <span style="color: var(--text-primary); font-weight: 600;">${activeMethod.label}</span>
                    </div>
                    ${priceInfo.discountAmount > 0 ? `
                        <div style="display: flex; justify-content: space-between; font-size: 12px; color: var(--success); margin-bottom: 5px;">
                            <span>Promotional Discount (${priceInfo.discountPercent}%)</span>
                            <span style="font-variant-numeric: tabular-nums;">-R${priceInfo.discountAmount.toLocaleString("en-ZA")}.00</span>
                        </div>
                    ` : ""}
                    <div style="border-top: 1px solid var(--border-color); padding-top: 8px; margin-top: 6px; display: flex; justify-content: space-between; align-items: baseline;">
                        <span style="font-size: 13px; font-weight: 800; color: var(--text-primary);">Total Payable (ZAR)</span>
                        <div style="text-align: right;">
                            <span style="font-size: 22px; font-weight: 800; color: var(--accent); font-variant-numeric: tabular-nums;">R${priceInfo.effectivePrice.toLocaleString("en-ZA")}.00</span>
                            <span style="font-size: 10px; color: var(--text-muted); display: block;">VAT inclusive &bull; Hosted by PayFast SA</span>
                        </div>
                    </div>
                </div>

                ${checkoutError ? `
                    <div style="margin-bottom: 12px; padding: 9px 12px; border-radius: 8px; background: var(--danger-bg); border: 1px solid rgba(229,86,97,0.4); color: var(--danger); font-size: 11.5px; font-weight: 600;">
                        ${checkoutError}
                    </div>
                ` : ""}

                <!-- Submit to PayFast South Africa -->
                <div style="display: flex; flex-direction: column; gap: 8px;">
                    <button type="button" id="btn-submit-authorization" style="width: 100%; padding: 12px 14px; border-radius: 8px; background: var(--accent); color: var(--accent-ink, #0b0d10); font-size: 13.5px; font-weight: 800; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; transition: background-color 160ms ease;">
                        <i data-lucide="lock" style="width: 15px; height: 15px;"></i>
                        <span>${ctaLabel}</span>
                    </button>

                    <div id="auth-status-spinner" style="display: none; text-align: center; font-size: 12px; color: var(--accent); padding: 4px;">
                        <i data-lucide="loader-2" class="spin" style="width: 15px; height: 15px; vertical-align: middle; margin-right: 6px;"></i>
                        <span>${spinnerLabel}</span>
                    </div>

                    <div style="display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 10.5px; color: var(--text-muted); text-align: center;">
                        <i data-lucide="shield-check" style="width: 12px; height: 12px; color: var(--success); flex-shrink: 0;"></i>
                        <span>Server-signed MD5 checkout &bull; Official PayFast ITN verification &bull; Card details never stored here</span>
                    </div>
                </div>
            </div>
        `;

        const nextCard = modal.querySelector(".pf-modal-card");
        if (nextCard && prevScrollTop > 0) {
            nextCard.scrollTop = prevScrollTop;
        }

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        const syncBuyerInputs = () => {
            const nEl = modal.querySelector("#input-pf-name");
            const eEl = modal.querySelector("#input-pf-email");
            if (nEl) buyerNameVal = nEl.value;
            if (eEl) buyerEmailVal = eEl.value;
        };

        const closeBtn = modal.querySelector("#btn-close-purchase-modal");
        if (closeBtn) closeBtn.onclick = () => modal.remove();

        modal.querySelectorAll(".btn-select-tier-pill").forEach(btn => {
            btn.onclick = () => {
                syncBuyerInputs();
                currentPlanId = btn.dataset.plan;
                checkoutError = "";
                renderModalBody();
            };
        });

        const toggleM = modal.querySelector("#toggle-monthly");
        const toggleA = modal.querySelector("#toggle-annual");
        if (toggleM) toggleM.onclick = () => { syncBuyerInputs(); currentCycle = "monthly"; checkoutError = ""; renderModalBody(); };
        if (toggleA) toggleA.onclick = () => { syncBuyerInputs(); currentCycle = "annual"; checkoutError = ""; renderModalBody(); };

        const chkRec = modal.querySelector("#chk-pf-recurring");
        if (chkRec) {
            chkRec.onchange = () => {
                syncBuyerInputs();
                autoRenewEnabled = chkRec.checked;
                renderModalBody();
            };
        }

        modal.querySelectorAll(".btn-pf-method").forEach(btn => {
            btn.onclick = () => {
                syncBuyerInputs();
                selectedMethodCode = getPayFastMethodMeta(btn.dataset.method ?? "").code;
                checkoutError = "";
                renderModalBody();
            };
        });

        const promoBtn = modal.querySelector("#btn-auth-apply-promo");
        const promoInput = modal.querySelector("#auth-promo-input");
        if (promoBtn && promoInput) {
            const doApply = async () => {
                syncBuyerInputs();
                const val = promoInput.value.trim().toUpperCase();
                promoInputVal = val;
                if (!val) {
                    promoDiscountPercent = 0;
                    promoMessageText = "";
                    renderModalBody();
                    return;
                }
                try {
                    const res = await fetch("/api/payfast/validate-promo", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ code: val, plan_id: currentPlanId })
                    });
                    if (res.ok) {
                        const data = await res.json();
                        promoDiscountPercent = data.discount_percent || 0;
                        promoMessageText = data.message || "";
                    } else {
                        const localCheck = validatePromoCode(val, currentPlanId);
                        promoDiscountPercent = localCheck.discountPercent;
                        promoMessageText = localCheck.message;
                    }
                } catch (_) {
                    const localCheck = validatePromoCode(val, currentPlanId);
                    promoDiscountPercent = localCheck.discountPercent;
                    promoMessageText = localCheck.message;
                }
                renderModalBody();
            };
            promoBtn.onclick = doApply;
            promoInput.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); doApply(); } };
        }

        const submitBtn = modal.querySelector("#btn-submit-authorization");
        const statusSpinner = modal.querySelector("#auth-status-spinner");
        if (submitBtn) {
            submitBtn.onclick = async () => {
                syncBuyerInputs();
                checkoutError = "";
                submitBtn.disabled = true;
                submitBtn.style.opacity = "0.6";
                if (statusSpinner) statusSpinner.style.display = "block";

                const currentAuthUser = getAuthenticatedUser();
                const userId = currentAuthUser?.id || currentAuthUser?.email || "registered_user";
                const payload = {
                    user_id: userId,
                    user_email: buyerEmailVal.trim() || currentAuthUser?.email || "",
                    buyer_name: buyerNameVal.trim(),
                    plan_id: currentPlanId,
                    billing_cycle: currentCycle,
                    payment_method: selectedMethodCode,
                    recurring: autoRenewEnabled && activeMethod.supportsRecurring,
                    promo_code: promoInputVal || null
                };

                try {
                    const res = await fetch("/api/payfast/checkout", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload)
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.action_url || !Array.isArray(data.ordered_fields)) {
                        throw new Error(data.error || `PayFast checkout initialization failed (HTTP ${res.status})`);
                    }

                    try {
                        sessionStorage.setItem("jse_payfast_pending", JSON.stringify(data.summary || payload));
                    } catch (_) {}

                    // Submit server-signed form directly to PayFast South Africa hosted checkout
                    submitSignedPayFastForm(data.action_url, data.ordered_fields);
                } catch (err) {
                    checkoutError = err.message || "Could not initialize PayFast South Africa checkout.";
                    submitBtn.disabled = false;
                    submitBtn.style.opacity = "1";
                    if (statusSpinner) statusSpinner.style.display = "none";
                    renderModalBody();
                }
            };
        }
    }

    renderModalBody();
    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

/**
 * Renders the celebratory receipt modal upon successful PayFast South Africa payment
 */
export function renderAuthSuccessModal(authData) {
    if (typeof document === "undefined") return;

    const existing = document.getElementById("modal-purchase-success");
    if (existing) existing.remove();

    const plan = PRICING_CONFIG.plans[authData.plan_id] || PRICING_CONFIG.plans.investor;
    const displayFeatures = (plan.features || [])
        .filter(f => !f.toLowerCase().startsWith("everything in"))
        .slice(0, 5);
    const gatewayBadge = authData.gateway
        ? `${authData.gateway}${authData.mode === "sandbox" ? " (Sandbox)" : ""} Confirmed`
        : "PayFast South Africa Confirmed";

    const modal = document.createElement("div");
    modal.id = "modal-purchase-success";
    modal.className = "global-modal-overlay active";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(6, 8, 12, 0.85); backdrop-filter: blur(10px);
        display: flex; align-items: flex-start; justify-content: center; z-index: 10003;
        padding: 16px; overflow-y: auto; box-sizing: border-box;
    `;

    modal.innerHTML = `
        <div class="glass-box" style="margin: auto; width: 100%; max-width: 490px; box-sizing: border-box; padding: 20px 22px; border: 1.5px solid var(--success, #2ec282); border-radius: 14px; background: var(--bg-panel, #11141a); text-align: center; color: var(--text-primary); position: relative;">
            <button type="button" onclick="document.getElementById('modal-purchase-success').remove()" style="position: absolute; top: 12px; right: 12px; background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 20px; line-height: 1;">&times;</button>

            <div style="width: 40px; height: 40px; border-radius: 50%; background: var(--success-bg); border: 2px solid var(--success); display: flex; align-items: center; justify-content: center; margin: 0 auto 8px auto; color: var(--success);">
                <i data-lucide="check" style="width: 22px; height: 22px; stroke-width: 3;"></i>
            </div>

            <span style="font-size: 9.5px; font-weight: 800; text-transform: uppercase; color: var(--success); letter-spacing: 0.8px; background: var(--success-bg); padding: 2.5px 9px; border-radius: 50px; border: 1px solid rgba(46, 194, 130, 0.32); display: inline-block;">
                ${gatewayBadge}
            </span>

            <h2 style="font-size: 18px; font-weight: 800; color: var(--text-primary); margin: 8px 0 4px 0;">
                Welcome to ${plan.name} Tier!
            </h2>
            <p style="font-size: 11.5px; color: var(--text-secondary); margin: 0 0 12px 0; line-height: 1.4;">
                Your PayFast South Africa payment has been received. All ${plan.name} quantitative engines and portfolio models are now unlocked.
            </p>

            <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; text-align: left; font-size: 11px; box-sizing: border-box;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; gap: 8px;">
                    <span style="color: var(--text-muted); flex-shrink: 0;">Payment Reference:</span>
                    <strong style="color: var(--accent); word-break: break-all; text-align: right;">${authData.authorization_code}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; gap: 8px;">
                    <span style="color: var(--text-muted); flex-shrink: 0;">Order ID:</span>
                    <span style="color: var(--text-secondary); word-break: break-all; text-align: right;">${authData.transaction_id}</span>
                </div>
                ${authData.payment_method_label ? `
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; gap: 8px;">
                    <span style="color: var(--text-muted); flex-shrink: 0;">Payment Method:</span>
                    <span style="color: var(--text-primary); font-weight: 600; text-align: right;">${authData.payment_method_label}</span>
                </div>
                ` : ""}
                <div style="display: flex; justify-content: space-between; margin-bottom: 4px; gap: 8px;">
                    <span style="color: var(--text-muted); flex-shrink: 0;">Amount Paid:</span>
                    <strong style="color: var(--success);">R${Number(authData.effective_price || 0).toLocaleString("en-ZA")} ${authData.currency || "ZAR"}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; gap: 8px;">
                    <span style="color: var(--text-muted); flex-shrink: 0;">Timestamp:</span>
                    <span style="color: var(--text-secondary); text-align: right;">${new Date(authData.timestamp || Date.now()).toLocaleString("en-ZA")}</span>
                </div>
            </div>

            <div style="text-align: left; margin-bottom: 14px; width: 100%; box-sizing: border-box;">
                <span style="font-size: 9.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 5px; letter-spacing: 0.5px;">
                    Features Unlocked in Your Workspace:
                </span>
                <div style="display: grid; grid-template-columns: 1fr; gap: 4px; width: 100%; box-sizing: border-box;">
                    ${displayFeatures.map(feat => `
                        <div style="display: flex; align-items: center; gap: 7px; font-size: 10.5px; color: var(--text-secondary); background: var(--bg-card); padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border-color); min-width: 0; box-sizing: border-box;">
                            <i data-lucide="check-circle" style="width: 13px; height: 13px; color: var(--success); flex-shrink: 0;"></i>
                            <span style="min-width: 0; word-break: break-word; overflow-wrap: break-word; flex: 1; text-align: left; line-height: 1.3;">${feat}</span>
                        </div>
                    `).join("")}
                </div>
            </div>

            <div style="display: flex; gap: 10px; justify-content: center;">
                <button type="button" onclick="document.getElementById('modal-purchase-success').remove()" style="padding: 8px 16px; border-radius: 7px; background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; cursor: pointer;">
                    Close
                </button>
                <a href="${authData.plan_id === "professional" ? "optimizer.html" : authData.plan_id === "investor" ? "xray.html" : "dashboard.html"}" style="padding: 8px 18px; border-radius: 7px; background: var(--accent); color: var(--accent-ink, #0b0d10); font-size: 11.5px; font-weight: 800; text-decoration: none; display: inline-flex; align-items: center; gap: 6px;">
                    <i data-lucide="sparkles" style="width: 13px; height: 13px;"></i> Explore ${plan.name} Tools &rarr;
                </a>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

/**
 * Synchronizes sidebar navigation with user entitlements:
 * - Adds workspace tier pill
 * - Decorates locked items with tier badges
 * - Intercepts locked clicks to trigger upgrade modal
 */
export function syncSidebarEntitlements() {
    if (typeof document === "undefined") return;

    const sidebar = document.getElementById("app-sidebar");
    if (!sidebar) return;

    const currentPlan = getUserPlan();
    const planInfo = PRICING_CONFIG.plans[currentPlan] || PRICING_CONFIG.plans.free;

    // 1. Update or inject Workspace Tier Pill in sidebar
    let tierPill = document.getElementById("sidebar-tier-pill");
    if (!tierPill) {
        tierPill = document.createElement("div");
        tierPill.id = "sidebar-tier-pill";
        const brandHeader = sidebar.querySelector(".sidebar-brand-header");
        if (brandHeader) {
            brandHeader.insertAdjacentElement("afterend", tierPill);
        }
    }

    if (tierPill) {
        const isFree = currentPlan === "free";
        tierPill.style.cssText = `
            margin: 8px 14px 12px 14px; padding: 7px 10px; border-radius: 8px;
            background: ${isFree ? 'rgba(255,255,255,0.03)' : 'rgba(0, 242, 254, 0.08)'};
            border: 1px solid ${isFree ? 'var(--border-color)' : 'rgba(0, 242, 254, 0.3)'};
            display: flex; align-items: center; justify-content: space-between; gap: 8px;
        `;
        tierPill.innerHTML = `
            <div style="display: flex; align-items: center; gap: 7px;">
                <div style="width: 22px; height: 22px; border-radius: 6px; background: ${isFree ? 'rgba(255,255,255,0.06)' : 'rgba(0, 242, 254, 0.18)'}; display: flex; align-items: center; justify-content: center; color: ${isFree ? 'var(--text-muted)' : 'var(--accent)'}; flex-shrink: 0;">
                    <i data-lucide="${isFree ? 'user' : 'shield-check'}" style="width: 12px; height: 12px;"></i>
                </div>
                <div>
                    <div style="font-size: 8.5px; text-transform: uppercase; color: var(--text-muted); font-weight: 800; letter-spacing: 0.5px;">Workspace Tier</div>
                    <div style="font-size: 11px; font-weight: 800; color: ${isFree ? 'var(--text-primary)' : 'var(--accent)'}; text-transform: capitalize;">
                        ${planInfo.name}
                    </div>
                </div>
            </div>
            <button type="button" onclick="if(window.renderPurchaseAuthModal) window.renderPurchaseAuthModal(); else window.location.href='pricing.html';" style="padding: 3px 8px; border-radius: 4px; background: ${isFree ? 'var(--accent-gradient, #00f2fe)' : 'rgba(255,255,255,0.08)'}; color: ${isFree ? '#000' : 'var(--text-secondary)'}; font-size: 9.5px; font-weight: 800; border: none; cursor: pointer; white-space: nowrap;">
                ${isFree ? 'Upgrade' : 'Manage'}
            </button>
        `;
    }

    // 2. Map Nav Tabs to Required Entitlements
    const tabFeatureMap = {
        "xray": { feat: "portfolio_xray", label: "Portfolio Look-Through X-Ray", tier: "investor" },
        "overlap": { feat: "portfolio_overlap", label: "Holding Overlap & Duplication Matrix", tier: "investor" },
        "tracker": { feat: "portfolio_tracker", label: "Portfolio Tracker & Transaction Ledger", tier: "investor" },
        "dividends": { feat: "dividend_income", label: "Dividend Income Forecaster", tier: "investor" },
        "optimizer": { feat: "portfolio_optimizer", label: "Portfolio Optimizer (MPT & HRP)", tier: "professional" },
        "frontier": { feat: "markowitz_mpt", label: "Markowitz Efficient Frontier Lab", tier: "professional" },
        "quant": { feat: "scenario_stress_lab", label: "Quantitative Research Lab & Factor Models", tier: "professional" },
        "institutional": { feat: "client_management", label: "Institutional Workspaces, RBAC & API", tier: "advisor" }
    };

    sidebar.querySelectorAll(".nav-tab").forEach(tab => {
        const tabKey = tab.dataset.tab;
        const config = tabFeatureMap[tabKey];
        if (!config) return;

        const isAllowed = hasFeatureAccess(currentPlan, config.feat);
        let lockBadge = tab.querySelector(".nav-tier-lock");

        if (!isAllowed) {
            if (!lockBadge) {
                lockBadge = document.createElement("span");
                lockBadge.className = "nav-tier-lock";
                lockBadge.style.cssText = `
                    margin-left: auto; font-size: 8.5px; font-weight: 800;
                    background: rgba(245, 158, 11, 0.15); color: #f59e0b;
                    border: 1px solid rgba(245, 158, 11, 0.35); padding: 2px 6px;
                    border-radius: 4px; display: inline-flex; align-items: center; gap: 3px;
                `;
                lockBadge.innerHTML = `<i data-lucide="lock" style="width: 9px; height: 9px;"></i> ${config.tier.toUpperCase()}`;
                tab.appendChild(lockBadge);
            }

            // Gated click interceptor
            if (!tab._hasGatedHandler) {
                tab.addEventListener("click", (e) => {
                    if (!hasFeatureAccess(getUserPlan(), config.feat)) {
                        e.preventDefault();
                        e.stopPropagation();
                        renderUpgradeModal(config.label, config.tier);
                    }
                }, true);
                tab._hasGatedHandler = true;
            }
        } else {
            if (lockBadge) lockBadge.remove();
        }
    });

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

/**
 * Single source of truth metadata for all platform features and tools
 */
export const FEATURE_METADATA = {
    "etf_explorer": {
        name: "ETF Explorer & Registry",
        tier: "free",
        category: "Discovery",
        description: "Full JSE-listed ETF and AMETF universe coverage with EOD pricing and factsheets."
    },
    "basic_screener": {
        name: "Multi-Factor ETF Screener",
        tier: "free",
        category: "Discovery",
        description: "Filter JSE funds by asset class, expense ratio, dividend yield, and risk."
    },
    "basic_compare": {
        name: "Side-by-Side ETF Comparison",
        tier: "free",
        category: "Discovery",
        description: "Compare fundamentals, historical returns, correlations, and costs across funds."
    },
    "basic_backtest": {
        name: "Historical Portfolio Backtester",
        tier: "free",
        category: "Testing",
        description: "Simulate compounding returns and rebalancing frequencies on real historical price streams."
    },
    "portfolio_builder": {
        name: "Portfolio Builder & Cloud Vaults",
        tier: "free",
        category: "Build",
        description: "Design custom allocation baskets, set target weights, and evaluate risk/return metrics."
    },
    "portfolio_xray": {
        name: "Portfolio Look-Through X-Ray",
        tier: "investor",
        category: "Diagnostics",
        description: "Constituent-level equity breakdown across all ETF holdings, eliminating hidden blind spots."
    },
    "portfolio_overlap": {
        name: "Holding Overlap & Duplication Matrix",
        tier: "investor",
        category: "Diagnostics",
        description: "Detect hidden concentration and duplicate holdings between overlapping ETFs."
    },
    "portfolio_tracker": {
        name: "Portfolio Tracker & Transaction Ledger",
        tier: "investor",
        category: "Monitoring",
        description: "Track real portfolios, transaction lots, cost basis, and live profit/loss."
    },
    "dividend_income": {
        name: "Dividend Income Forecaster",
        tier: "investor",
        category: "Monitoring",
        description: "Project future monthly and quarterly distribution cashflows based on trailing yields."
    },
    "portfolio_alerts": {
        name: "Custom Price, TER & SENS Alerts",
        tier: "investor",
        category: "Monitoring",
        description: "Automated thresholds and notifications for price shifts, TER updates, and SENS disclosures."
    },
    "multi_portfolio": {
        name: "Multi-Portfolio Cloud Vaults",
        tier: "investor",
        category: "Build",
        description: "Save and switch between persistent cloud portfolios with instant syncing."
    },
    "portfolio_optimizer": {
        name: "Portfolio Optimizer (MPT & HRP)",
        tier: "professional",
        category: "Optimization",
        description: "Mathematically optimal asset allocations via Modern Portfolio Theory and Hierarchical Risk Parity."
    },
    "markowitz_mpt": {
        name: "Markowitz Efficient Frontier Lab",
        tier: "professional",
        category: "Optimization",
        description: "Mean-variance optimization curve, maximum Sharpe ratio tangency, and min-volatility portfolios."
    },
    "black_litterman": {
        name: "Black-Litterman Natural Language Layer",
        tier: "professional",
        category: "Optimization",
        description: "Bayesian blending of market equilibrium priors with subjective investor outlooks."
    },
    "monte_carlo": {
        name: "Monte Carlo 10,000-Path Simulations",
        tier: "professional",
        category: "Optimization",
        description: "Simulate probability distributions for wealth trajectories, sequence-of-returns risk, and VaR."
    },
    "scenario_stress_lab": {
        name: "10-Regime Historical Stress Lab",
        tier: "professional",
        category: "Stress Testing",
        description: "Simulate portfolio drawdown resilience against 2008 GFC, Nenegate, COVID-19, and rate shock shocks."
    },
    "factor_radar": {
        name: "6-Factor Radar Profile & Attribution",
        tier: "professional",
        category: "Diagnostics",
        description: "Decompose portfolio DNA across Value, Momentum, Quality, Low Volatility, Size, and Dividend Yield."
    },
    "portfolio_doctor": {
        name: "Portfolio Doctor 4-Quadrant Diagnostics",
        tier: "professional",
        category: "Diagnostics",
        description: "Automated institutional audit of concentration, volatility drag, factor gaps, and cash drag."
    },
    "reg28_analyzer": {
        name: "Regulation 28 Pension Screener",
        tier: "professional",
        category: "Compliance",
        description: "Audited statutory evaluation against SARB/FSCA Regulation 28 asset class and offshore limits."
    },
    "client_management": {
        name: "Multi-Client Portfolio Vaults",
        tier: "advisor",
        category: "Governance",
        description: "Segregated client accounts with dedicated risk targets, mandates, and performance reporting."
    },
    "team_workspace": {
        name: "Collaborative Team Workspaces & RBAC",
        tier: "advisor",
        category: "Governance",
        description: "Role-Based Access Control (Admin, Analyst, Viewer) for advisory practices and wealth firms."
    },
    "branded_reports": {
        name: "White-Label Branded PDF Factsheets",
        tier: "advisor",
        category: "Reporting",
        description: "Institutional executive tearsheets customized with advisor firm logo and FAIS compliance disclosures."
    },
    "institutional_api": {
        name: "Programmatic REST API Gateway",
        tier: "enterprise",
        category: "API & Data",
        description: "High-throughput programmatic API keys with 120 req/min for algorithmic and pipeline integrations."
    },
    "audit_lineage": {
        name: "Data Lineage & Tamper-Proof Audit Trails",
        tier: "enterprise",
        category: "Governance",
        description: "Cryptographically traceable user audit logs and compliance change exports."
    }
};

/**
 * Checks current page / active tool against required feature entitlement and renders top entitlement notice banner
 * @param {string} [targetParam] - Optional target tab or page name to inspect
 */
export function checkPageEntitlement(targetParam) {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    // Detect target tab/page
    let target = "";
    if (typeof targetParam === "string" && targetParam.trim()) {
        target = targetParam.trim().toLowerCase();
    } else {
        const path = (window.location.pathname || "").toLowerCase();
        target = path.split("/").pop().replace(".html", "") || "dashboard";
    }

    // Normalize tab / page aliases
    if (target === "builder") target = "portfolios";
    if (target === "registry") target = "explorer";
    if (target === "command" || target === "command-centre") target = "dashboard";
    if (target === "workspace") target = "institutional";
    if (target === "sens-feed") target = "sens";
    if (target === "currencies-indexes") target = "currencies";
    if (target === "plans") target = "pricing";

    const currentPlan = getUserPlan();
    const limits = getUserLimits();

    // Unified definitions of tool status and entitlements across the platform
    const toolRules = {
        // --- 1. GATED ADVANCED QUANT & MONITORING TOOLS ---
        "optimizer": {
            feat: "portfolio_optimizer",
            name: "Portfolio Optimizer (MPT & HRP)",
            tier: "professional",
            subdesc: "Markowitz MPT mean-variance, Hierarchical Risk Parity (HRP) & Black-Litterman allocations"
        },
        "frontier": {
            feat: "markowitz_mpt",
            name: "Markowitz Efficient Frontier Lab",
            tier: "professional",
            subdesc: "Full capital market line, Sharpe tangency curves & multi-asset risk frontiers"
        },
        "quant": {
            feat: "scenario_stress_lab",
            name: "Quantitative Research Lab & Factor Models",
            tier: "professional",
            subdesc: "10-regime historical stress simulations, 6-factor radar decomposition & Monte Carlo paths"
        },
        "xray": {
            feat: "portfolio_xray",
            name: "Portfolio Look-Through X-Ray",
            tier: "investor",
            subdesc: "Constituent equity depth, effective HHI diversification, & true fee drag compounding"
        },
        "overlap": {
            feat: "portfolio_overlap",
            name: "Holding Overlap & Duplication Matrix",
            tier: "investor",
            subdesc: "Pairwise constituent overlap, concentration alerts & duplicated stock exposure"
        },
        "tracker": {
            feat: "portfolio_tracker",
            name: "Portfolio Tracker & Transaction Ledger",
            tier: "investor",
            subdesc: "Track real portfolios, transaction lots, cost basis, & live P&L reporting"
        },
        "dividends": {
            feat: "dividend_income",
            name: "Dividend Income Forecaster",
            tier: "investor",
            subdesc: "Monthly & quarterly distribution projections, dividend calendars & yield trajectories"
        },
        "institutional": {
            feat: "client_management",
            name: "Institutional Workspaces, RBAC & API",
            tier: "advisor",
            subdesc: "Multi-client segregated vaults, team role permissions, & programmatic REST API gateway"
        },

        // --- 2. TIER-SCALED TOOLS WITH DYNAMIC CAPACITY LIMITS ---
        "portfolios": {
            isScaled: true,
            name: "Portfolio Builder & Cloud Vaults",
            getNotice: (plan) => {
                if (plan === "free") {
                    return {
                        isEntitled: false,
                        title: "Portfolio Builder & Cloud Vaults • Active Plan: FREE SANDBOX",
                        desc: "Your workspace is on the <strong>FREE SANDBOX</strong> tier (1 Local Sandbox Portfolio). Upgrade to <strong>INVESTOR</strong> for 5 persistent cloud portfolios or <strong>PROFESSIONAL</strong> for unlimited vaults.",
                        btnTier: "investor",
                        btnText: "Upgrade to Investor (R99/mo) &rarr;"
                    };
                }
                const vaultDesc = (plan === "investor") ? "Up to 5 Persistent Cloud Portfolios" : "Unlimited Persistent Cloud Vaults";
                return {
                    isEntitled: true,
                    title: `Portfolio Builder & Cloud Vaults is fully enabled on your ${plan.toUpperCase()} subscription.`,
                    desc: `${vaultDesc} &bull; Factor weighting &amp; automated rebalance analytics verified.`
                };
            }
        },
        "backtester": {
            isScaled: true,
            name: "Historical Portfolio Backtester",
            getNotice: (plan) => {
                if (plan === "free") {
                    return {
                        isEntitled: false,
                        title: "Historical Portfolio Backtester • Active Plan: FREE SANDBOX",
                        desc: "Your workspace is on the <strong>FREE SANDBOX</strong> tier (1-Year Historical Backtest window). Upgrade to <strong>INVESTOR</strong> for 10-Year historical depth or <strong>PROFESSIONAL</strong> for 20-Year full quant compounding.",
                        btnTier: "investor",
                        btnText: "Upgrade to Investor (R99/mo) &rarr;"
                    };
                }
                const depthDesc = (plan === "investor") ? "10-Year Historical Backtest Depth" : `${limits.maxBacktestYears || 20}-Year Full Historical Depth`;
                return {
                    isEntitled: true,
                    title: `Historical Portfolio Backtester is fully enabled on your ${plan.toUpperCase()} subscription.`,
                    desc: `${depthDesc} &bull; Compounding return simulation, friction &amp; drawdown tracking verified.`
                };
            }
        },
        "compare": {
            isScaled: true,
            name: "Side-by-Side ETF Comparison",
            getNotice: (plan) => {
                if (plan === "free") {
                    return {
                        isEntitled: false,
                        title: "Side-by-Side ETF Comparison • Active Plan: FREE SANDBOX",
                        desc: "Your workspace allows comparison of up to <strong>3 ETFs</strong> simultaneously. Upgrade to <strong>INVESTOR</strong> for 5 ETFs, or <strong>PROFESSIONAL</strong> for 10 funds.",
                        btnTier: "investor",
                        btnText: "Upgrade to Investor (R99/mo) &rarr;"
                    };
                }
                return {
                    isEntitled: true,
                    title: `Side-by-Side ETF Comparison is fully enabled on your ${plan.toUpperCase()} subscription.`,
                    desc: `Comparing up to ${limits.maxCompareEtfs || 10} ETFs simultaneously with correlation matrix &amp; fee drag analysis.`
                };
            }
        },
        "screener": {
            isScaled: true,
            name: "Multi-Factor ETF Screener",
            getNotice: (plan) => {
                if (plan === "free") {
                    return {
                        isEntitled: false,
                        title: "Multi-Factor ETF Screener • Active Plan: FREE SANDBOX",
                        desc: "Your workspace currently has <strong>4 Basic Screener Filters</strong> active. Upgrade to <strong>INVESTOR</strong> for 12 Advanced Factor Filters, or <strong>PROFESSIONAL</strong> for full multi-factor DNA.",
                        btnTier: "investor",
                        btnText: "Upgrade to Investor (R99/mo) &rarr;"
                    };
                }
                return {
                    isEntitled: true,
                    title: `Multi-Factor ETF Screener is fully enabled on your ${plan.toUpperCase()} subscription.`,
                    desc: `${plan === "investor" ? "12 Advanced Factor Filters" : "Full Multi-Factor Screening & Custom Formulas"} verified.`
                };
            }
        }
    };

    const config = toolRules[target];
    let banner = document.getElementById("page-entitlement-banner");

    // If page is ungated / standard (e.g. dashboard, explorer, analytics, sens, currencies, help, pricing)
    if (!config) {
        if (banner) banner.remove();
        return;
    }

    if (!banner) {
        banner = document.createElement("div");
        banner.id = "page-entitlement-banner";
        const main = document.querySelector(".dashboard-workspace-main");
        if (main && main.firstChild) {
            main.insertBefore(banner, main.firstChild);
        }
    }

    if (!banner) return;

    if (config.isScaled) {
        const notice = config.getNotice(currentPlan);
        if (!notice.isEntitled) {
            banner.style.cssText = `
                margin: 12px 20px 16px 20px; padding: 12px 18px; border-radius: 10px;
                background: linear-gradient(90deg, rgba(245, 158, 11, 0.12) 0%, rgba(15, 23, 42, 0.85) 100%);
                border: 1px solid rgba(245, 158, 11, 0.4); display: flex; align-items: center;
                justify-content: space-between; flex-wrap: wrap; gap: 12px;
            `;
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(245, 158, 11, 0.4); display: flex; align-items: center; justify-content: center; color: #f59e0b; flex-shrink: 0;">
                        <i data-lucide="info" style="width: 16px; height: 16px;"></i>
                    </div>
                    <div>
                        <div style="font-size: 13px; font-weight: 800; color: #f59e0b;">${notice.title}</div>
                        <div style="font-size: 11.5px; color: var(--text-secondary); margin-top: 2px;">${notice.desc}</div>
                    </div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" onclick="renderPurchaseAuthModal('${notice.btnTier}');" style="padding: 7px 16px; border-radius: 6px; background: var(--accent-gradient, #00f2fe); color: #000; font-size: 11px; font-weight: 800; border: none; cursor: pointer; display: flex; align-items: center; gap: 5px; box-shadow: 0 2px 10px rgba(0,242,254,0.3);">
                        <i data-lucide="shield-check" style="width: 13px; height: 13px;"></i> ${notice.btnText}
                    </button>
                </div>
            `;
        } else {
            banner.style.cssText = `
                margin: 12px 20px 16px 20px; padding: 10px 16px; border-radius: 8px;
                background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.3);
                display: flex; align-items: center; justify-content: space-between; font-size: 12px;
            `;
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 8px; color: #10b981; font-weight: 700;">
                    <i data-lucide="shield-check" style="width: 15px; height: 15px;"></i>
                    <span>${notice.title} <span style="font-size: 11px; color: var(--text-secondary); font-weight: normal; margin-left: 4px;">${notice.desc}</span></span>
                </div>
                <span style="font-size: 10px; color: var(--text-muted); font-weight: 600; white-space: nowrap;">FastAPI Entitlement Verified</span>
            `;
        }
    } else {
        // Purely Gated Tools
        const isEntitled = hasFeatureAccess(currentPlan, config.feat);
        const reqPlan = PRICING_CONFIG.plans[config.tier] || PRICING_CONFIG.plans.investor;

        if (!isEntitled) {
            banner.style.cssText = `
                margin: 12px 20px 16px 20px; padding: 12px 18px; border-radius: 10px;
                background: linear-gradient(90deg, rgba(245, 158, 11, 0.12) 0%, rgba(15, 23, 42, 0.85) 100%);
                border: 1px solid rgba(245, 158, 11, 0.4); display: flex; align-items: center;
                justify-content: space-between; flex-wrap: wrap; gap: 12px;
            `;
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(245, 158, 11, 0.2); border: 1px solid rgba(245, 158, 11, 0.4); display: flex; align-items: center; justify-content: center; color: #f59e0b; flex-shrink: 0;">
                        <i data-lucide="lock" style="width: 16px; height: 16px;"></i>
                    </div>
                    <div>
                        <div style="font-size: 13px; font-weight: 800; color: #f59e0b;">
                            Preview Mode &bull; ${config.name} requires ${reqPlan.name} Plan
                        </div>
                        <div style="font-size: 11.5px; color: var(--text-secondary); margin-top: 2px;">
                            ${config.subdesc}. Your workspace is currently on the <strong>${currentPlan.toUpperCase()}</strong> tier.
                        </div>
                    </div>
                </div>
                <div style="display: flex; gap: 8px;">
                    <button type="button" onclick="renderPurchaseAuthModal('${config.tier}');" style="padding: 7px 16px; border-radius: 6px; background: var(--accent-gradient, #00f2fe); color: #000; font-size: 11px; font-weight: 800; border: none; cursor: pointer; display: flex; align-items: center; gap: 5px; box-shadow: 0 2px 10px rgba(0,242,254,0.3);">
                        <i data-lucide="shield-check" style="width: 13px; height: 13px;"></i> Authorize with FastAPI (R${reqPlan.monthlyPrice}/mo)
                    </button>
                </div>
            `;
        } else {
            banner.style.cssText = `
                margin: 12px 20px 16px 20px; padding: 10px 16px; border-radius: 8px;
                background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.3);
                display: flex; align-items: center; justify-content: space-between; font-size: 12px;
            `;
            banner.innerHTML = `
                <div style="display: flex; align-items: center; gap: 8px; color: #10b981; font-weight: 700;">
                    <i data-lucide="shield-check" style="width: 15px; height: 15px;"></i>
                    <span>${config.name} is fully enabled on your <strong>${currentPlan.toUpperCase()}</strong> subscription.</span>
                </div>
                <span style="font-size: 10px; color: var(--text-muted); font-weight: 600;">FastAPI Entitlement Verified</span>
            `;
        }
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// Reactively hook plan change events
if (typeof window !== "undefined") {
    window.addEventListener("jse-user-plan-changed", () => {
        syncSidebarEntitlements();
        checkPageEntitlement();
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            syncSidebarEntitlements();
            checkPageEntitlement();
        });
    } else {
        syncSidebarEntitlements();
        checkPageEntitlement();
    }
}

// Global window registration
if (typeof window !== "undefined") {
    window.PRICING_CONFIG = PRICING_CONFIG;
    window.PROMO_CODES = PROMO_CODES;
    window.validatePromoCode = validatePromoCode;
    window.calculatePlanPrice = calculatePlanPrice;
    window.getUserPlan = getUserPlan;
    window.setUserPlan = setUserPlan;
    window.getUserLimits = getUserLimits;
    window.getUnlockedFeatures = getUnlockedFeatures;
    window.FEATURE_ENTITLEMENT_MAP = FEATURE_ENTITLEMENT_MAP;
    window.FEATURE_METADATA = FEATURE_METADATA;
    window.hasFeatureAccess = hasFeatureAccess;
    window.isUserAuthenticated = isUserAuthenticated;
    window.getAuthenticatedUser = getAuthenticatedUser;
    window.renderRegistrationPromptModal = renderRegistrationPromptModal;
    window.checkAndResumePendingPurchase = checkAndResumePendingPurchase;
    window.renderUpgradeModal = renderUpgradeModal;
    window.renderPurchaseAuthModal = renderPurchaseAuthModal;
    window.renderAuthSuccessModal = renderAuthSuccessModal;
    window.syncSidebarEntitlements = syncSidebarEntitlements;
    window.checkPageEntitlement = checkPageEntitlement;
    window.FEATURE_CATEGORIES_MATRIX = FEATURE_CATEGORIES_MATRIX;
    window.FAQ_ITEMS = FAQ_ITEMS;

    // Listen for auth state changes to resume pending purchases
    window.addEventListener("jse-user-auth-changed", () => {
        checkAndResumePendingPurchase();
    });
}

