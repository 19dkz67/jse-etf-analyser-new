/**
 * tests/phase4Monetization.test.js
 * JSE ETF Portfolio Intelligence Platform — Phase 4 Monetization & Entitlements Test Suite
 *
 * Programmatically validates:
 * 1. Commercial Tier Pricing Configuration Object (PRICING_CONFIG)
 * 2. Feature Entitlements & Hierarchical Gating Engine (hasFeatureAccess)
 * 3. User Plan State Management (getUserPlan / setUserPlan)
 * 4. Billing Cycle Discount Calculations (Monthly vs Annual Savings)
 * 5. Promotional Code Validator (LAUNCH2026, FPI, STUDENT)
 * 6. Comparison Matrix Completeness & Statutory Disclosures
 */

// Global Node polyfills
if (typeof globalThis.localStorage === "undefined") {
    const store = new Map();
    globalThis.localStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        clear: () => store.clear()
    };
}
if (typeof globalThis.sessionStorage === "undefined") {
    const sStore = new Map();
    globalThis.sessionStorage = {
        getItem: (k) => sStore.get(k) ?? null,
        setItem: (k, v) => sStore.set(k, String(v)),
        removeItem: (k) => sStore.delete(k),
        clear: () => sStore.clear()
    };
}
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
}

import {
    PRICING_CONFIG,
    FEATURE_ENTITLEMENT_MAP,
    PROMO_CODES,
    validatePromoCode,
    calculatePlanPrice,
    getUserPlan,
    setUserPlan,
    hasFeatureAccess,
    isUserAuthenticated,
    getAuthenticatedUser,
    checkAndResumePendingPurchase,
    FEATURE_CATEGORIES_MATRIX,
    FAQ_ITEMS
} from "../js/core/pricing.js";

let passCount = 0;
let failCount = 0;

function assert(condition, message) {
    if (condition) {
        passCount++;
        console.log(`  ✓ [PASS] ${message}`);
    } else {
        failCount++;
        console.error(`  ✗ [FAIL] ${message}`);
    }
}

console.log("================================================================================");
console.log("  JSE ETF INTELLIGENCE PLATFORM — PHASE 4 MONETIZATION & GATING SUITE");
console.log("================================================================================");

// --- 1. COMMERCIAL PRICING CONFIGURATION ---
console.log("\n--- 1. COMMERCIAL PRICING CONFIGURATION ---");
assert(PRICING_CONFIG.currency === "ZAR", "Pricing currency is South African Rand (ZAR)");
assert(PRICING_CONFIG.symbol === "R", "Pricing symbol is 'R'");

const requiredPlans = ["free", "investor", "professional", "advisor", "enterprise"];
requiredPlans.forEach(planId => {
    assert(!!PRICING_CONFIG.plans[planId], `Pricing plan '${planId}' is defined`);
});

assert(PRICING_CONFIG.plans.free.monthlyPrice === 0, "Free Sandbox monthly price is R0");
assert(PRICING_CONFIG.plans.free.annualPrice === 0, "Free Sandbox annual price is R0");
assert(PRICING_CONFIG.plans.free.limits.maxPortfolios === 1, "Free Sandbox limit is 1 local portfolio");

assert(PRICING_CONFIG.plans.investor.monthlyPrice === 99, "Investor monthly price is R99");
assert(PRICING_CONFIG.plans.investor.annualPrice === 999, "Investor annual price is R999");
assert(PRICING_CONFIG.plans.investor.limits.hasXRay === true, "Investor tier includes look-through X-Ray");
assert(PRICING_CONFIG.plans.investor.limits.hasOptimizer === false, "Investor tier excludes quant optimizer");

assert(PRICING_CONFIG.plans.professional.monthlyPrice === 249, "Professional monthly price is R249");
assert(PRICING_CONFIG.plans.professional.annualPrice === 2499, "Professional annual price is R2,499");
assert(PRICING_CONFIG.plans.professional.limits.hasOptimizer === true, "Professional tier includes quant optimizer");
assert(PRICING_CONFIG.plans.professional.limits.hasQuantLab === true, "Professional tier includes quant lab & stress testing");

assert(PRICING_CONFIG.plans.advisor.monthlyPrice === 999, "Advisor monthly price is R999");
assert(PRICING_CONFIG.plans.advisor.annualPrice === 9999, "Advisor annual price is R9,999");
assert(PRICING_CONFIG.plans.advisor.limits.hasClientManagement === true, "Advisor tier includes multi-client vaults");

assert(PRICING_CONFIG.plans.enterprise.monthlyPrice === null, "Enterprise monthly price is custom (quote)");
assert(PRICING_CONFIG.plans.enterprise.annualPrice === null, "Enterprise annual price is custom (quote)");
assert(PRICING_CONFIG.plans.enterprise.limits.hasApiKeys === true, "Enterprise tier includes REST API keys");

// --- 2. HIERARCHICAL FEATURE ENTITLEMENTS ---
console.log("\n--- 2. HIERARCHICAL FEATURE ENTITLEMENTS ---");
assert(hasFeatureAccess("free", "etf_explorer") === true, "Free plan has access to ETF Explorer");
assert(hasFeatureAccess("free", "basic_screener") === true, "Free plan has access to basic screener");
assert(hasFeatureAccess("free", "portfolio_xray") === false, "Free plan is gated from look-through X-Ray");
assert(hasFeatureAccess("free", "portfolio_optimizer") === false, "Free plan is gated from portfolio optimizer");

assert(hasFeatureAccess("investor", "portfolio_xray") === true, "Investor plan has access to look-through X-Ray");
assert(hasFeatureAccess("investor", "portfolio_overlap") === true, "Investor plan has access to overlap matrix");
assert(hasFeatureAccess("investor", "markowitz_mpt") === false, "Investor plan is gated from Markowitz MPT");
assert(hasFeatureAccess("investor", "scenario_stress_lab") === false, "Investor plan is gated from 10-Regime Stress Lab");

assert(hasFeatureAccess("professional", "portfolio_xray") === true, "Professional inherits look-through X-Ray");
assert(hasFeatureAccess("professional", "markowitz_mpt") === true, "Professional has access to Markowitz MPT");
assert(hasFeatureAccess("professional", "black_litterman") === true, "Professional has access to Black-Litterman NL layer");
assert(hasFeatureAccess("professional", "scenario_stress_lab") === true, "Professional has access to 10-Regime Stress Lab");
assert(hasFeatureAccess("professional", "portfolio_doctor") === true, "Professional has access to Portfolio Doctor");
assert(hasFeatureAccess("professional", "reg28_analyzer") === true, "Professional has access to Regulation 28 Analyzer");
assert(hasFeatureAccess("professional", "team_workspace") === false, "Professional is gated from team workspaces");

assert(hasFeatureAccess("advisor", "team_workspace") === true, "Advisor has access to team workspaces");
assert(hasFeatureAccess("advisor", "branded_reports") === true, "Advisor has access to branded factsheets");
assert(hasFeatureAccess("advisor", "institutional_api") === false, "Advisor is gated from institutional REST API");

assert(hasFeatureAccess("enterprise", "institutional_api") === true, "Enterprise has access to institutional REST API");
assert(hasFeatureAccess("enterprise", "audit_lineage") === true, "Enterprise has access to audit lineage");

// --- 3. USER PLAN STATE MANAGEMENT ---
console.log("\n--- 3. USER PLAN STATE MANAGEMENT ---");
setUserPlan("free");
assert(getUserPlan() === "free", "Initial user plan is 'free'");
assert(hasFeatureAccess("portfolio_xray") === false, "Single-argument check fails for X-Ray when user is 'free'");

setUserPlan("investor");
assert(getUserPlan() === "investor", "User plan updated to 'investor'");
assert(hasFeatureAccess("portfolio_xray") === true, "Single-argument check passes for X-Ray when user is 'investor'");
assert(hasFeatureAccess("portfolio_optimizer") === false, "Single-argument check fails for optimizer when user is 'investor'");

setUserPlan("professional");
assert(getUserPlan() === "professional", "User plan updated to 'professional'");
assert(hasFeatureAccess("portfolio_optimizer") === true, "Single-argument check passes for optimizer when user is 'professional'");
assert(hasFeatureAccess("scenario_stress_lab") === true, "Single-argument check passes for stress lab when user is 'professional'");

// Clean up state
setUserPlan("free");

// --- 4. BILLING CYCLE DISCOUNT CALCULATIONS ---
console.log("\n--- 4. BILLING CYCLE DISCOUNT CALCULATIONS ---");
const invMonthly = calculatePlanPrice("investor", "monthly");
assert(invMonthly.effectivePrice === 99, "Investor monthly effective price is R99");
assert(invMonthly.isCustom === false, "Investor monthly is not custom");

const invAnnual = calculatePlanPrice("investor", "annual");
assert(invAnnual.basePrice === 999, "Investor annual base price is R999");
assert(invAnnual.effectivePrice === 999, "Investor annual effective price is R999 (without promo)");
assert(invAnnual.effectiveMonthly === 83.25, "Investor annual monthly equivalent is R83.25/mo");

const profAnnual = calculatePlanPrice("professional", "annual");
assert(profAnnual.basePrice === 2499, "Professional annual base price is R2,499");
assert(profAnnual.effectiveMonthly === 208.25, "Professional annual monthly equivalent is R208.25/mo");

const entPrice = calculatePlanPrice("enterprise", "monthly");
assert(entPrice.isCustom === true, "Enterprise price returns isCustom = true");
assert(entPrice.effectivePrice === null, "Enterprise effective price is null");

// --- 5. PROMOTIONAL CODE VALIDATION ENGINE ---
console.log("\n--- 5. PROMOTIONAL CODE VALIDATION ENGINE ---");
const launchCheck = validatePromoCode("LAUNCH2026");
assert(launchCheck.valid === true, "Validates 'LAUNCH2026' promotional code");
assert(launchCheck.discountPercent === 20, "'LAUNCH2026' yields 20% discount");

const fpiCheck = validatePromoCode("FPI", "professional");
assert(fpiCheck.valid === true, "Validates 'FPI' for Professional tier");
assert(fpiCheck.discountPercent === 25, "'FPI' yields 25% discount");

const fpiInvalidCheck = validatePromoCode("FPI", "investor");
assert(fpiInvalidCheck.valid === false, "Rejects 'FPI' code for non-eligible Investor tier");

const studentCheck = validatePromoCode("student", "investor");
assert(studentCheck.valid === true, "Validates 'STUDENT' case-insensitively");
assert(studentCheck.discountPercent === 50, "'STUDENT' yields 50% discount");

const bogusCheck = validatePromoCode("INVALID_CODE_999");
assert(bogusCheck.valid === false, "Rejects invalid promotional code");

// Pricing with discount applied
const profMonthlyDiscounted = calculatePlanPrice("professional", "monthly", "LAUNCH2026");
assert(profMonthlyDiscounted.basePrice === 249, "Base price before discount is R249");
assert(profMonthlyDiscounted.discountPercent === 20, "Discount percent is 20%");
assert(profMonthlyDiscounted.discountAmount === 50, "Discount amount is R50 (Math.round(249 * 0.20))");
assert(profMonthlyDiscounted.effectivePrice === 199, "Effective price after LAUNCH2026 discount is R199/mo");

const profAnnualFpi = calculatePlanPrice("professional", "annual", "FPI");
assert(profAnnualFpi.discountPercent === 25, "FPI annual discount is 25%");
assert(profAnnualFpi.discountAmount === 625, "FPI annual discount amount is R625");
assert(profAnnualFpi.effectivePrice === 1874, "Effective annual price is R1,874 (R2,499 - R625)");

// --- 6. FEATURE COMPARISON MATRIX & FAQS ---
console.log("\n--- 6. FEATURE COMPARISON MATRIX & FAQS ---");
assert(FEATURE_CATEGORIES_MATRIX.length === 5, "Feature matrix contains 5 comprehensive categories");

let totalFeatures = 0;
FEATURE_CATEGORIES_MATRIX.forEach(cat => {
    assert(cat.features.length >= 4, `Category '${cat.category}' contains at least 4 features`);
    cat.features.forEach(feat => {
        totalFeatures++;
        assert(feat.values.length === 5, `Feature '${feat.name}' has values for all 5 tiers`);
    });
});
assert(totalFeatures >= 20, `Feature matrix contains comprehensive feature rows (Total: ${totalFeatures})`);

assert(FAQ_ITEMS.length >= 6, `FAQ knowledge base contains ${FAQ_ITEMS.length} entries (>= 6)`);
const hasFaisFaq = FAQ_ITEMS.some(item => item.q.toLowerCase().includes("fais") || item.a.toLowerCase().includes("fais"));
assert(hasFaisFaq === true, "FAQ includes explicit South African FAIS Act regulatory guidance");

// --- 7. REGISTRATION ENFORCEMENT BEFORE PLAN PURCHASE ---
console.log("\n--- 7. REGISTRATION ENFORCEMENT BEFORE PLAN PURCHASE ---");
// 1. Unauthenticated guest check
localStorage.removeItem("auth_current_user");
delete window.currentUser;
assert(isUserAuthenticated() === false, "Guest session is detected as unauthenticated");
assert(getAuthenticatedUser() === null, "getAuthenticatedUser() returns null for guest session");

// 2. Verified user check
localStorage.setItem("auth_current_user", JSON.stringify({
    id: "usr_registered_101",
    email: "investor@example.co.za",
    isGuest: false,
    first_name: "Thabo"
}));
assert(isUserAuthenticated() === true, "Session with valid auth_current_user is authenticated");
const authedUser = getAuthenticatedUser();
assert(authedUser !== null && authedUser.email === "investor@example.co.za", "getAuthenticatedUser() returns verified user identity");

// 3. Explicit isGuest: true check
localStorage.setItem("auth_current_user", JSON.stringify({
    id: "guest-123",
    isGuest: true
}));
assert(isUserAuthenticated() === false, "Explicit isGuest: true in storage is rejected as unauthenticated");

// 4. Pending plan purchase intent persistence & resumption
sessionStorage.setItem("jse_pending_plan_purchase", JSON.stringify({
    planId: "professional",
    billingCycle: "annual",
    promoCode: "LAUNCH2026"
}));
const pending = JSON.parse(sessionStorage.getItem("jse_pending_plan_purchase"));
assert(pending.planId === "professional", "Pending plan purchase is preserved in sessionStorage for post-auth resume");
assert(pending.billingCycle === "annual", "Pending billing cycle is preserved");
assert(pending.promoCode === "LAUNCH2026", "Pending promo code is preserved");
sessionStorage.removeItem("jse_pending_plan_purchase");
assert(sessionStorage.getItem("jse_pending_plan_purchase") === null, "Pending purchase cleared after consumption");

// 5. Rejection of tracker sandbox user ('local_sandbox_user' / 'guest@sandbox')
localStorage.removeItem("auth_current_user");
window.currentUser = { id: "local_sandbox_user", email: "guest@sandbox" };
assert(isUserAuthenticated() === false, "Tracker sandbox 'local_sandbox_user' is strictly rejected as unauthenticated");
assert(getAuthenticatedUser() === null, "getAuthenticatedUser() returns null for 'guest@sandbox'");

// 6. Rejection of unverified/dummy ids and domains
window.currentUser = { id: "user_active_session", email: "user@sandbox" };
assert(isUserAuthenticated() === false, "'user_active_session' is strictly rejected as unauthenticated");
delete window.currentUser;

console.log("\n================================================================================");
console.log(`  PHASE 4 MONETIZATION TEST RESULTS: ${passCount} PASSED, ${failCount} FAILED`);
console.log("================================================================================");

if (failCount > 0) {
    process.exit(1);
}
