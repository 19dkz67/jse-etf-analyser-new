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

            <div style="display: flex; gap: 12px; justify-content: center;">
                <button type="button" onclick="document.getElementById('modal-upgrade-prompt').remove()" style="padding: 10px 18px; border-radius: 8px; background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 12px; font-weight: 700; cursor: pointer;">
                    Keep Free Sandbox
                </button>
                <a href="pricing.html?plan=${plan.id}" style="padding: 10px 22px; border-radius: 8px; background: var(--accent-gradient, #00f2fe); color: #000; font-size: 12px; font-weight: 800; text-decoration: none; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 4px 15px rgba(0, 242, 254, 0.35);">
                    <i data-lucide="sparkles" style="width: 14px; height: 14px;"></i> View Plans &amp; Pricing
                </a>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// Global window registration
if (typeof window !== "undefined") {
    window.PRICING_CONFIG = PRICING_CONFIG;
    window.PROMO_CODES = PROMO_CODES;
    window.validatePromoCode = validatePromoCode;
    window.calculatePlanPrice = calculatePlanPrice;
    window.getUserPlan = getUserPlan;
    window.setUserPlan = setUserPlan;
    window.FEATURE_ENTITLEMENT_MAP = FEATURE_ENTITLEMENT_MAP;
    window.hasFeatureAccess = hasFeatureAccess;
    window.renderUpgradeModal = renderUpgradeModal;
    window.FEATURE_CATEGORIES_MATRIX = FEATURE_CATEGORIES_MATRIX;
    window.FAQ_ITEMS = FAQ_ITEMS;
}

