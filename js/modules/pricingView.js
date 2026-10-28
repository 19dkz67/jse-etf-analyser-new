/**
 * js/modules/pricingView.js
 * JSE ETF Portfolio Intelligence Platform — Commercial Monetization & Plans View
 *
 * Implements Master Specification Requirements 35, 36 & 37:
 * - 5-Tier Commercial Grid (Free, Investor, Professional, Advisor, Enterprise)
 * - Interactive Monthly / Annual Billing Toggle with ~16% Annual Savings
 * - Real-Time Promotional Code Validator (LAUNCH2026, FPI, STUDENT)
 * - Full 5-Tier Feature Comparison Matrix across 24 quantitative capabilities
 * - Interactive Accordion FAQ & Statutory FAIS Disclaimers
 */

import {
    PRICING_CONFIG,
    PROMO_CODES,
    validatePromoCode,
    calculatePlanPrice,
    getUserPlan,
    setUserPlan,
    isUserAuthenticated,
    getAuthenticatedUser,
    renderRegistrationPromptModal,
    renderPurchaseAuthModal,
    FEATURE_CATEGORIES_MATRIX,
    FAQ_ITEMS
} from "../core/pricing.js";

let activeBillingCycle = "annual"; // Default to annual with 16% savings
let activePromoCode = "";
let promoMessage = null;

/**
 * Main render function for the Pricing and Plan Comparison View
 * @param {string} containerId - DOM ID of the container element
 */
export function renderPricingView(containerId = "pricing-panel") {
    const container = document.getElementById(containerId);
    if (!container) return;

    // Check for query parameter pre-selections
    if (typeof window !== "undefined") {
        const urlParams = new URLSearchParams(window.location.search);
        const codeParam = urlParams.get("code") || urlParams.get("promo");
        if (codeParam && !activePromoCode) {
            const check = validatePromoCode(codeParam);
            if (check.valid) {
                activePromoCode = check.code;
                promoMessage = { text: check.message, success: true };
            }
        }
    }

    const currentPlan = getUserPlan();

    container.innerHTML = `
        <div class="pricing-page-wrapper" style="max-width: 1320px; margin: 0 auto; padding: 24px 20px 60px 20px;">
            
            <!-- Hero Header Section -->
            <div class="pricing-hero" style="text-align: center; margin-bottom: 36px; position: relative;">
                <div style="display: inline-flex; align-items: center; gap: 8px; background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); border-radius: 50px; padding: 5px 16px; margin-bottom: 14px;">
                    <i data-lucide="sparkles" style="width: 14px; height: 14px; color: var(--accent);"></i>
                    <span style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; color: var(--accent);">
                        Commercial Licensing &bull; 2026 Institutional Release
                    </span>
                </div>
                <h1 style="font-size: 32px; font-weight: 800; color: var(--text-primary); margin: 0 0 12px 0; letter-spacing: -0.5px;">
                    Quantitative ETF Intelligence <span style="background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent;">Built for Precision</span>
                </h1>
                <p style="font-size: 14.5px; color: var(--text-secondary); max-width: 760px; margin: 0 auto 20px auto; line-height: 1.6;">
                    From retail portfolio diagnostics to institutional factor radar models, Black-Litterman optimization, and programmatic REST API integrations. Choose the tier engineered for your investment mandate.
                </p>

                <!-- Billing Cycle Segmented Switch -->
                <div style="display: inline-flex; align-items: center; background: rgba(0,0,0,0.35); border: 1px solid var(--border-color); border-radius: 50px; padding: 4px; margin-top: 10px; gap: 4px;">
                    <button type="button" id="btn-billing-monthly" style="padding: 8px 20px; border-radius: 50px; font-size: 12px; font-weight: 700; border: none; cursor: pointer; transition: all 0.2s; ${activeBillingCycle === 'monthly' ? 'background: var(--accent-gradient, #00f2fe); color: #000; box-shadow: 0 2px 10px rgba(0,242,254,0.3);' : 'background: transparent; color: var(--text-muted);'}">
                        Monthly Billing
                    </button>
                    <button type="button" id="btn-billing-annual" style="padding: 8px 20px; border-radius: 50px; font-size: 12px; font-weight: 700; border: none; cursor: pointer; transition: all 0.2s; display: flex; align-items: center; gap: 6px; ${activeBillingCycle === 'annual' ? 'background: var(--accent-gradient, #00f2fe); color: #000; box-shadow: 0 2px 10px rgba(0,242,254,0.3);' : 'background: transparent; color: var(--text-muted);'}">
                        <span>Annual Billing</span>
                        <span style="font-size: 10px; font-weight: 800; background: ${activeBillingCycle === 'annual' ? 'rgba(0,0,0,0.2)' : 'rgba(16,185,129,0.18)'}; color: ${activeBillingCycle === 'annual' ? '#000' : '#10b981'}; padding: 2px 7px; border-radius: 50px; border: 1px solid ${activeBillingCycle === 'annual' ? 'rgba(0,0,0,0.1)' : 'rgba(16,185,129,0.3)'};">
                            Save ~16%
                        </span>
                    </button>
                </div>

                <!-- Promo Code Strip -->
                <div style="margin-top: 18px; display: flex; justify-content: center; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 4px 6px; max-width: 320px; width: 100%;">
                        <i data-lucide="tag" style="width: 14px; height: 14px; color: var(--text-muted); margin: 0 6px;"></i>
                        <input type="text" id="input-promo-code" value="${activePromoCode}" placeholder="Promo / Voucher Code" style="background: transparent; border: none; color: var(--text-primary); font-size: 12px; font-weight: 700; outline: none; width: 100%; text-transform: uppercase;">
                        <button type="button" id="btn-apply-promo" style="padding: 5px 12px; border-radius: 6px; background: rgba(0, 242, 254, 0.15); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 800; cursor: pointer; white-space: nowrap;">
                            Apply
                        </button>
                        ${activePromoCode ? `
                            <button type="button" id="btn-clear-promo" style="background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 4px 6px;" title="Remove code">
                                &times;
                            </button>
                        ` : ''}
                    </div>
                    <div style="font-size: 11px; color: var(--text-muted);">
                        Available: <button type="button" class="promo-hint-chip" data-code="LAUNCH2026" style="background: transparent; border: none; color: var(--accent); cursor: pointer; text-decoration: underline; font-weight: 700;">LAUNCH2026</button> (20% off), <button type="button" class="promo-hint-chip" data-code="FPI" style="background: transparent; border: none; color: var(--accent); cursor: pointer; text-decoration: underline; font-weight: 700;">FPI</button> (25% off)
                    </div>
                </div>

                ${promoMessage ? `
                    <div style="margin-top: 10px; font-size: 12px; font-weight: 700; color: ${promoMessage.success ? '#10b981' : '#ef4444'};">
                        ${promoMessage.text}
                    </div>
                ` : ''}
            </div>

            <!-- Active User Plan Status Banner -->
            <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: 12px; padding: 12px 20px; margin-bottom: 28px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.25); display: flex; align-items: center; justify-content: center; color: var(--accent);">
                        <i data-lucide="shield-check" style="width: 16px; height: 16px;"></i>
                    </div>
                    <div>
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; font-weight: 800; letter-spacing: 0.5px;">Current Workspace Tier</div>
                        <div style="font-size: 14px; font-weight: 800; color: var(--text-primary); text-transform: capitalize;">
                            ${currentPlan} Tier
                            <span style="font-size: 11px; font-weight: normal; color: var(--text-secondary); margin-left: 6px;">(Instant access to entitled modules)</span>
                        </div>
                    </div>
                </div>
                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    ${isUserAuthenticated() ? `
                        <div style="font-size: 11.5px; color: #10b981; font-weight: 700; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 50px; padding: 4px 12px; display: inline-flex; align-items: center; gap: 6px;">
                            <i data-lucide="user-check" style="width: 13px; height: 13px;"></i>
                            <span>Account: <strong>${getAuthenticatedUser()?.email || getAuthenticatedUser()?.id}</strong></span>
                        </div>
                    ` : `
                        <div style="font-size: 11.5px; color: #f59e0b; font-weight: 700; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); border-radius: 50px; padding: 4px 12px; display: inline-flex; align-items: center; gap: 6px;">
                            <i data-lucide="lock" style="width: 13px; height: 13px;"></i>
                            <span>Guest Sandbox &bull; <button type="button" onclick="if(window.openAuthModal) window.openAuthModal('register');" style="background: transparent; border: none; color: var(--accent); font-weight: 800; cursor: pointer; text-decoration: underline; padding: 0;">Sign Up to Subscribe</button></span>
                        </div>
                    `}
                    <button type="button" id="btn-quick-reset-free" style="padding: 6px 12px; border-radius: 6px; background: transparent; border: 1px solid var(--border-color); color: var(--text-muted); font-size: 11px; font-weight: 600; cursor: pointer;">
                        Reset to Free
                    </button>
                    <a href="#matrix-section" style="padding: 6px 14px; border-radius: 6px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 11px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
                        <i data-lucide="table" style="width: 12px; height: 12px;"></i> View Full Matrix
                    </a>
                </div>
            </div>

            <!-- 5-Tier Commercial Grid -->
            <div class="pricing-cards-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 18px; margin-bottom: 50px;">
                ${renderTierCard("free", currentPlan)}
                ${renderTierCard("investor", currentPlan)}
                ${renderTierCard("professional", currentPlan, true)}
                ${renderTierCard("advisor", currentPlan)}
                ${renderTierCard("enterprise", currentPlan)}
            </div>

            <!-- Full Feature Comparison Matrix Section -->
            <div id="matrix-section" class="pricing-matrix-container glass-box" style="padding: 30px; border-radius: 16px; border: 1px solid var(--border-color); margin-bottom: 50px; background: rgba(15, 23, 42, 0.65);">
                <div style="text-align: center; margin-bottom: 28px;">
                    <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--accent); letter-spacing: 1px; margin-bottom: 6px;">
                        Side-by-Side Entitlements
                    </div>
                    <h2 style="font-size: 24px; font-weight: 800; color: var(--text-primary); margin: 0 0 8px 0;">
                        Feature &amp; Quantitative Engine Comparison Matrix
                    </h2>
                    <p style="font-size: 13px; color: var(--text-secondary); max-width: 650px; margin: 0 auto;">
                        Review comprehensive functional depth, mathematical models, portfolio limits, and institutional compliance standards across all five tiers.
                    </p>
                </div>

                <div style="overflow-x: auto;">
                    <table style="width: 100%; border-collapse: collapse; min-width: 820px; font-size: 12px;">
                        <thead>
                            <tr style="border-bottom: 2px solid var(--border-color);">
                                <th style="text-align: left; padding: 14px 12px; font-weight: 800; color: var(--text-primary); width: 34%;">Capability / Metric</th>
                                <th style="text-align: center; padding: 14px 10px; font-weight: 800; color: var(--text-secondary); width: 13%;">Free Sandbox</th>
                                <th style="text-align: center; padding: 14px 10px; font-weight: 800; color: var(--text-secondary); width: 13%;">Investor</th>
                                <th style="text-align: center; padding: 14px 10px; font-weight: 800; color: var(--accent); width: 14%; background: rgba(0, 242, 254, 0.04); border-left: 1px solid rgba(0, 242, 254, 0.15); border-right: 1px solid rgba(0, 242, 254, 0.15);">Professional</th>
                                <th style="text-align: center; padding: 14px 10px; font-weight: 800; color: var(--text-secondary); width: 13%;">Advisor</th>
                                <th style="text-align: center; padding: 14px 10px; font-weight: 800; color: var(--text-secondary); width: 13%;">Enterprise</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${renderMatrixRows()}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- FAQ Section -->
            <div class="pricing-faq-section" style="max-width: 860px; margin: 0 auto 50px auto;">
                <div style="text-align: center; margin-bottom: 30px;">
                    <h2 style="font-size: 22px; font-weight: 800; color: var(--text-primary); margin: 0 0 8px 0;">
                        Frequently Asked Questions
                    </h2>
                    <p style="font-size: 13px; color: var(--text-secondary); margin: 0;">
                        Clear, transparent terms regarding billing, methodology, Regulation 28, and statutory licensing.
                    </p>
                </div>

                <div class="faq-accordion-list" style="display: flex; flex-direction: column; gap: 12px;">
                    ${FAQ_ITEMS.map((faq, idx) => `
                        <div class="faq-item glass-box" style="border: 1px solid var(--border-color); border-radius: 10px; overflow: hidden; background: rgba(255,255,255,0.02);">
                            <button type="button" class="faq-question-btn" data-index="${idx}" style="width: 100%; text-align: left; padding: 16px 20px; background: transparent; border: none; color: var(--text-primary); font-size: 13.5px; font-weight: 700; display: flex; justify-content: space-between; align-items: center; cursor: pointer; gap: 12px;">
                                <span>${faq.q}</span>
                                <i data-lucide="chevron-down" class="faq-arrow-icon" style="width: 16px; height: 16px; color: var(--accent); transition: transform 0.25s ease;"></i>
                            </button>
                            <div class="faq-answer-panel" id="faq-answer-${idx}" style="display: none; padding: 0 20px 16px 20px; font-size: 12.5px; color: var(--text-secondary); line-height: 1.6; border-top: 1px solid rgba(255,255,255,0.04);">
                                ${faq.a}
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>

            <!-- Statutory Compliance Notice & Legal Footer -->
            <div class="pricing-disclaimer-box" style="background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 10px; padding: 20px; font-size: 11px; color: var(--text-muted); line-height: 1.6; text-align: justify;">
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: var(--text-secondary); font-weight: 700;">
                    <i data-lucide="shield-alert" style="width: 16px; height: 16px; color: #f59e0b;"></i>
                    <span>Statutory Regulatory Notice &bull; FAIS Act 37 of 2002</span>
                </div>
                <p style="margin: 0 0 8px 0;">
                    The <strong>JSE ETF Portfolio Intelligence Platform</strong> is a quantitative analytical tool and financial modeling software suite. All calculations, Markowitz modern portfolio theory frontiers, Hierarchical Risk Parity allocations, Black-Litterman Bayesian forecasts, and 10-regime historical stress tests are provided solely for quantitative research, algorithmic simulation, and educational analysis.
                </p>
                <p style="margin: 0;">
                    Subscriptions to commercial tiers grant software access and compute entitlements; they do not constitute financial advice, an offer to buy or sell securities, or an intermediary financial service as contemplated by the Financial Advisory and Intermediary Services (FAIS) Act, 2002 (Act No. 37 of 2002). Users are advised to review the Minimum Disclosure Document (MDD) of individual ETFs and consult an accredited, licensed Financial Services Provider (FSP) before executing capital allocations.
                </p>
            </div>
        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Attach Event Listeners
    attachEventListeners(container);
}

/**
 * Renders individual pricing tier cards
 */
function renderTierCard(planId, currentPlan, isFeatured = false) {
    const plan = PRICING_CONFIG.plans[planId];
    if (!plan) return "";

    const priceInfo = calculatePlanPrice(planId, activeBillingCycle, activePromoCode);
    const isCurrent = currentPlan.toLowerCase() === planId.toLowerCase();

    let priceDisplay = "";
    if (priceInfo.isCustom) {
        priceDisplay = `
            <div style="margin: 16px 0 6px 0;">
                <span style="font-size: 26px; font-weight: 800; color: var(--text-primary);">Custom</span>
                <span style="font-size: 11px; color: var(--text-muted); display: block; margin-top: 2px;">Institutional mandate</span>
            </div>
        `;
    } else if (priceInfo.basePrice === 0) {
        priceDisplay = `
            <div style="margin: 16px 0 6px 0;">
                <span style="font-size: 30px; font-weight: 800; color: var(--text-primary);">R0</span>
                <span style="font-size: 11px; color: var(--text-muted); display: block; margin-top: 2px;">Forever free sandbox</span>
            </div>
        `;
    } else {
        const hasDiscount = priceInfo.discountAmount > 0;
        priceDisplay = `
            <div style="margin: 16px 0 6px 0;">
                ${hasDiscount ? `
                    <div style="font-size: 12px; color: var(--text-muted); text-decoration: line-through;">
                        R${priceInfo.basePrice}${activeBillingCycle === 'annual' ? '/yr' : '/mo'}
                    </div>
                ` : ''}
                <div style="display: flex; align-items: baseline; gap: 4px;">
                    <span style="font-size: 30px; font-weight: 800; color: var(--text-primary);">
                        R${priceInfo.effectivePrice}
                    </span>
                    <span style="font-size: 12px; color: var(--text-secondary); font-weight: 600;">
                        ${activeBillingCycle === 'annual' ? '/year' : '/month'}
                    </span>
                </div>
                ${activeBillingCycle === 'annual' ? `
                    <span style="font-size: 10.5px; color: #10b981; font-weight: 700; display: block; margin-top: 2px;">
                        ~R${priceInfo.effectiveMonthly}/mo &bull; Save 16%
                    </span>
                ` : `
                    <span style="font-size: 10.5px; color: var(--text-muted); display: block; margin-top: 2px;">
                        Billed monthly, cancel anytime
                    </span>
                `}
            </div>
        `;
    }

    const borderStyle = isFeatured
        ? "border: 2px solid var(--accent); box-shadow: 0 0 25px rgba(0, 242, 254, 0.2); background: linear-gradient(180deg, rgba(0, 242, 254, 0.08) 0%, rgba(15, 23, 42, 0.8) 100%);"
        : "border: 1px solid var(--border-color); background: rgba(15, 23, 42, 0.5);";

    return `
        <div class="pricing-card glass-box" style="padding: 24px; border-radius: 14px; display: flex; flex-direction: column; justify-content: space-between; position: relative; ${borderStyle}">
            ${isFeatured ? `
                <div style="position: absolute; top: -11px; left: 50%; transform: translateX(-50%); background: var(--accent-gradient, #00f2fe); color: #000; font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 1px; padding: 3px 12px; border-radius: 50px; box-shadow: 0 2px 10px rgba(0, 242, 254, 0.4); white-space: nowrap;">
                    Most Popular &bull; Quant Specialist
                </div>
            ` : ''}

            <div>
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
                    <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: ${isFeatured ? 'var(--accent)' : 'var(--text-muted)'}; letter-spacing: 0.8px;">
                        ${plan.badge}
                    </span>
                    ${isCurrent ? `
                        <span style="font-size: 9px; font-weight: 800; background: rgba(16, 185, 129, 0.2); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.4); padding: 2px 8px; border-radius: 50px; text-transform: uppercase;">
                            Active Plan
                        </span>
                    ` : ''}
                </div>

                <h3 style="font-size: 18px; font-weight: 800; color: var(--text-primary); margin: 0 0 6px 0;">
                    ${plan.name}
                </h3>
                <p style="font-size: 12px; color: var(--text-secondary); line-height: 1.5; margin: 0; min-height: 48px;">
                    ${plan.description}
                </p>

                ${priceDisplay}

                <div style="border-top: 1px solid rgba(255,255,255,0.06); padding-top: 14px; margin-top: 14px;">
                    <span style="font-size: 10.5px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 10px; letter-spacing: 0.5px;">
                        Key Capabilities:
                    </span>
                    <ul style="list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px;">
                        ${plan.features.slice(0, 6).map(feat => `
                            <li style="display: flex; align-items: flex-start; gap: 8px; font-size: 12px; color: var(--text-secondary); line-height: 1.4;">
                                <i data-lucide="check" style="width: 14px; height: 14px; color: #10b981; flex-shrink: 0; margin-top: 2px;"></i>
                                <span>${feat}</span>
                            </li>
                        `).join("")}
                    </ul>
                </div>
            </div>

            <div style="margin-top: 24px;">
                ${isCurrent ? `
                    <button type="button" disabled style="width: 100%; padding: 11px; border-radius: 8px; background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-muted); font-size: 12px; font-weight: 700; cursor: not-allowed;">
                        Current Active Plan
                    </button>
                ` : planId === 'enterprise' ? `
                    <button type="button" class="btn-select-plan" data-plan="enterprise" style="width: 100%; padding: 11px; border-radius: 8px; background: rgba(91, 138, 240, 0.15); border: 1px solid rgba(91, 138, 240, 0.4); color: #5b8af0; font-size: 12px; font-weight: 800; cursor: pointer; transition: all 0.2s;">
                        Contact Institutional Desk
                    </button>
                ` : `
                    <button type="button" class="btn-select-plan" data-plan="${planId}" style="width: 100%; padding: 11px; border-radius: 8px; background: ${isFeatured ? 'var(--accent-gradient, #00f2fe)' : 'rgba(255,255,255,0.08)'}; border: 1px solid ${isFeatured ? 'transparent' : 'var(--border-color)'}; color: ${isFeatured ? '#000' : 'var(--text-primary)'}; font-size: 12px; font-weight: 800; cursor: pointer; transition: all 0.2s; box-shadow: ${isFeatured ? '0 4px 15px rgba(0,242,254,0.3)' : 'none'};">
                        ${planId === 'free' ? 'Switch to Free Sandbox' : `Upgrade to ${plan.name}`}
                    </button>
                `}
            </div>
        </div>
    `;
}

/**
 * Renders table rows for the comparison matrix
 */
function renderMatrixRows() {
    let rowsHtml = "";

    FEATURE_CATEGORIES_MATRIX.forEach(cat => {
        rowsHtml += `
            <tr style="background: rgba(255,255,255,0.02); border-top: 1px solid var(--border-color); border-bottom: 1px solid var(--border-color);">
                <td colspan="6" style="padding: 10px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--accent); letter-spacing: 0.8px;">
                    ${cat.category}
                </td>
            </tr>
        `;

        cat.features.forEach((feat, fIdx) => {
            const rowBg = fIdx % 2 === 0 ? "transparent" : "rgba(255,255,255,0.01)";
            rowsHtml += `
                <tr style="background: ${rowBg}; border-bottom: 1px solid rgba(255,255,255,0.04);">
                    <td style="padding: 10px 12px; color: var(--text-primary); font-weight: 600;">
                        <span title="${feat.tooltip}" style="cursor: help; border-bottom: 1px dotted rgba(255,255,255,0.3);">
                            ${feat.name}
                        </span>
                    </td>
                    ${feat.values.map((val, vIdx) => {
                        const isProf = vIdx === 2;
                        const cellStyle = isProf
                            ? "text-align: center; padding: 10px; background: rgba(0, 242, 254, 0.03); border-left: 1px solid rgba(0, 242, 254, 0.1); border-right: 1px solid rgba(0, 242, 254, 0.1);"
                            : "text-align: center; padding: 10px;";

                        if (typeof val === "boolean") {
                            return `
                                <td style="${cellStyle}">
                                    ${val ? `
                                        <i data-lucide="check" style="width: 15px; height: 15px; color: #10b981; margin: 0 auto; display: block;"></i>
                                    ` : `
                                        <span style="color: var(--text-muted);">&mdash;</span>
                                    `}
                                </td>
                            `;
                        } else {
                            return `
                                <td style="${cellStyle} font-size: 11px; font-weight: 700; color: ${isProf ? 'var(--accent)' : 'var(--text-secondary)'};">
                                    ${val}
                                </td>
                            `;
                        }
                    }).join("")}
                </tr>
            `;
        });
    });

    return rowsHtml;
}

/**
 * Attaches event listeners to the view
 */
function attachEventListeners(container) {
    // Billing Cycle Toggle
    const btnMonthly = container.querySelector("#btn-billing-monthly");
    const btnAnnual = container.querySelector("#btn-billing-annual");

    if (btnMonthly && btnAnnual) {
        btnMonthly.addEventListener("click", () => {
            activeBillingCycle = "monthly";
            renderPricingView(container.id);
        });
        btnAnnual.addEventListener("click", () => {
            activeBillingCycle = "annual";
            renderPricingView(container.id);
        });
    }

    // Promo Code Application
    const btnApplyPromo = container.querySelector("#btn-apply-promo");
    const inputPromo = container.querySelector("#input-promo-code");
    const btnClearPromo = container.querySelector("#btn-clear-promo");

    if (btnApplyPromo && inputPromo) {
        const handleApply = () => {
            const val = inputPromo.value.trim();
            if (!val) {
                promoMessage = { text: "Please enter a coupon code.", success: false };
                renderPricingView(container.id);
                return;
            }
            const check = validatePromoCode(val);
            if (check.valid) {
                activePromoCode = check.code;
                promoMessage = { text: check.message, success: true };
            } else {
                activePromoCode = "";
                promoMessage = { text: check.message, success: false };
            }
            renderPricingView(container.id);
        };

        btnApplyPromo.addEventListener("click", handleApply);
        inputPromo.addEventListener("keydown", (e) => {
            if (e.key === "Enter") handleApply();
        });
    }

    if (btnClearPromo) {
        btnClearPromo.addEventListener("click", () => {
            activePromoCode = "";
            promoMessage = null;
            renderPricingView(container.id);
        });
    }

    // Promo hint chips
    container.querySelectorAll(".promo-hint-chip").forEach(chip => {
        chip.addEventListener("click", () => {
            const code = chip.dataset.code;
            activePromoCode = code;
            const check = validatePromoCode(code);
            promoMessage = { text: check.message, success: true };
            renderPricingView(container.id);
        });
    });

    // Reset to free button
    const btnResetFree = container.querySelector("#btn-quick-reset-free");
    if (btnResetFree) {
        btnResetFree.addEventListener("click", () => {
            setUserPlan("free");
            showToast("Workspace downgraded to Free Sandbox tier.");
            renderPricingView(container.id);
        });
    }

    // Plan selection buttons
    container.querySelectorAll(".btn-select-plan").forEach(btn => {
        btn.addEventListener("click", () => {
            const planId = btn.dataset.plan;
            if (planId === "enterprise") {
                showContactSalesModal();
                return;
            }
            if (planId === "free") {
                setUserPlan("free");
                showToast("Workspace downgraded to Free Sandbox tier.");
                renderPricingView(container.id);
                return;
            }
            // Mandatory Registration Guard: check if user is authenticated before opening purchase
            if (!isUserAuthenticated()) {
                renderRegistrationPromptModal(planId, activeBillingCycle, activePromoCode);
                return;
            }
            // Trigger FastAPI Purchase Authorisation Flow
            renderPurchaseAuthModal(planId, activeBillingCycle, activePromoCode);
        });
    });

    // Accordion FAQ Buttons
    container.querySelectorAll(".faq-question-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const idx = btn.dataset.index;
            const panel = container.querySelector(`#faq-answer-${idx}`);
            const arrow = btn.querySelector(".faq-arrow-icon");
            if (!panel) return;

            const isHidden = panel.style.display === "none";
            panel.style.display = isHidden ? "block" : "none";
            if (arrow) {
                arrow.style.transform = isHidden ? "rotate(180deg)" : "rotate(0deg)";
            }
        });
    });
}

/**
 * Toast Notification Helper
 */
function showToast(message) {
    const existing = document.getElementById("pricing-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "pricing-toast";
    toast.style.cssText = `
        position: fixed; bottom: 24px; right: 24px; background: #0f172a; border: 1px solid #10b981;
        box-shadow: 0 10px 30px rgba(0,0,0,0.6); border-radius: 8px; padding: 12px 18px;
        color: #fff; font-size: 13px; font-weight: 700; z-index: 10001; display: flex; align-items: center; gap: 8px;
        animation: fadeIn 0.3s ease;
    `;
    toast.innerHTML = `
        <i data-lucide="check-circle" style="width: 16px; height: 16px; color: #10b981;"></i>
        <span>${message}</span>
    `;
    document.body.appendChild(toast);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3500);
}

/**
 * Contact Institutional Desk Modal
 */
function showContactSalesModal() {
    const existing = document.getElementById("modal-contact-sales");
    if (existing) existing.remove();

    const modal = document.createElement("div");
    modal.id = "modal-contact-sales";
    modal.className = "global-modal-overlay active";
    modal.style.cssText = `
        position: fixed; inset: 0; background: rgba(0,0,0,0.85); backdrop-filter: blur(8px);
        display: flex; align-items: center; justify-content: center; z-index: 10000; padding: 20px;
    `;

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 460px; padding: 28px; border: 1px solid rgba(91,138,240,0.4); border-radius: 14px; box-shadow: 0 25px 60px rgba(0,0,0,0.8); background: var(--bg-surface, #0f172a); text-align: center;">
            <div style="width: 50px; height: 50px; border-radius: 12px; background: rgba(91,138,240,0.15); border: 1px solid rgba(91,138,240,0.4); display: flex; align-items: center; justify-content: center; margin: 0 auto 16px auto; color: #5b8af0;">
                <i data-lucide="building-2" style="width: 24px; height: 24px;"></i>
            </div>
            <h3 style="font-size: 19px; font-weight: 800; color: var(--text-primary); margin: 0 0 6px 0;">Institutional Enterprise Licensing</h3>
            <p style="font-size: 12.5px; color: var(--text-secondary); line-height: 1.5; margin: 0 0 20px 0;">
                Connect directly with our quantitative solutions team for private REST API tokens, dedicated database instances, custom benchmark ingestion, and institutional SLAs.
            </p>
            <div style="background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px; margin-bottom: 20px; text-align: left; font-size: 12px; color: var(--text-secondary);">
                <div><strong>Email:</strong> institutional@jse-etf-intelligence.co.za</div>
                <div style="margin-top: 4px;"><strong>Telephone:</strong> +27 (0) 11 520 7000 (Sandton, JHB)</div>
                <div style="margin-top: 4px;"><strong>Hours:</strong> Mon - Fri 08:00 - 17:00 SAST</div>
            </div>
            <div style="display: flex; gap: 10px; justify-content: center;">
                <button type="button" onclick="document.getElementById('modal-contact-sales').remove()" style="padding: 10px 18px; border-radius: 8px; background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 12px; font-weight: 700; cursor: pointer;">
                    Close
                </button>
                <button type="button" onclick="setUserPlan('enterprise'); document.getElementById('modal-contact-sales').remove(); if(window.renderPricingView) window.renderPricingView();" style="padding: 10px 20px; border-radius: 8px; background: #5b8af0; color: #fff; font-size: 12px; font-weight: 800; border: none; cursor: pointer;">
                    Activate Demo Enterprise
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// Global window registration
if (typeof window !== "undefined") {
    window.renderPricingView = renderPricingView;
    window.addEventListener("jse-user-plan-changed", () => {
        const p = document.getElementById("pricing-panel");
        if (p) renderPricingView("pricing-panel");
    });
    window.addEventListener("jse-user-auth-changed", () => {
        const p = document.getElementById("pricing-panel");
        if (p) renderPricingView("pricing-panel");
    });
}
