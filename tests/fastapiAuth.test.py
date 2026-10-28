"""
tests/fastapiAuth.test.py
Comprehensive test suite for the FastAPI Purchase Authorisation Gateway.
Tests both direct Python functions and real HTTP TestClient request-response cycles.
"""

import sys
import os
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from fastapi_app import (
    app,
    health_check,
    get_plans_catalog,
    validate_promo,
    authorize_purchase,
    get_entitlements,
    confirm_purchase,
    compute_plan_price,
    generate_signature,
    validate_card_luhn,
    PromoValidateRequest,
    PurchaseAuthorizeRequest,
    BillingCycleEnum,
    PaymentMethodEnum,
    CardDetails,
    PLANS_CONFIG,
    PROMO_CODES
)

client = TestClient(app)

print("=" * 75)
print("  FASTAPI PURCHASE AUTHORISATION GATEWAY -- COMPREHENSIVE TEST SUITE")
print("=" * 75)

# --- 1. DIRECT FUNCTION UNIT TESTS ---
print("\n--- 1. DIRECT FUNCTION & MODEL UNIT TESTS ---")

health = health_check()
assert health["status"] == "HEALTHY"
assert "FastAPI" in health["gateway"]
print("  + [PASS] Health check returns HEALTHY and gateway name")

catalog = get_plans_catalog()
assert catalog["currency"] == "ZAR"
assert catalog["symbol"] == "R"
assert "free" in catalog["plans"]
assert "investor" in catalog["plans"]
assert "professional" in catalog["plans"]
assert "advisor" in catalog["plans"]
assert "enterprise" in catalog["plans"]
print("  + [PASS] Catalog contains all 5 commercial tiers with ZAR currency")

p1 = validate_promo(PromoValidateRequest(code="LAUNCH2026", plan_id="investor"))
assert p1.valid is True and p1.discount_percent == 20
print("  + [PASS] Promo 'LAUNCH2026' yields 20% discount on Investor tier")

p2 = validate_promo(PromoValidateRequest(code="FPI", plan_id="professional"))
assert p2.valid is True and p2.discount_percent == 25
print("  + [PASS] Promo 'FPI' yields 25% discount on Professional tier")

p3 = validate_promo(PromoValidateRequest(code="FPI", plan_id="investor"))
assert p3.valid is False
print("  + [PASS] Promo 'FPI' correctly rejected for non-eligible Investor tier")

p4 = validate_promo(PromoValidateRequest(code="BOGUS_CODE"))
assert p4.valid is False
print("  + [PASS] Invalid promo code correctly rejected")

pr_inv_m = compute_plan_price("investor", "monthly")
assert pr_inv_m["effective_price"] == 99.0

pr_inv_a = compute_plan_price("investor", "annual")
assert pr_inv_a["effective_price"] == 999.0

pr_prof_promo = compute_plan_price("professional", "monthly", "LAUNCH2026")
assert pr_prof_promo["base_price"] == 249.0
assert pr_prof_promo["discount_percent"] == 20
assert pr_prof_promo["discount_amount"] == 49.8
assert pr_prof_promo["effective_price"] == 199.2
print("  + [PASS] Price computations accurate for monthly, annual, and promotional rates")

assert validate_card_luhn("49927398716") is True
assert validate_card_luhn("49927398717") is False
print("  + [PASS] Luhn mod-10 card validation functional")

# Direct authorization test
req_inv = PurchaseAuthorizeRequest(
    user_id="usr_retail_1",
    plan_id="investor",
    billing_cycle=BillingCycleEnum.ANNUAL,
    payment_method=PaymentMethodEnum.CREDIT_CARD,
    promo_code="LAUNCH2026",
    card_details=CardDetails(
        cardholder_name="Naledi Sithole",
        card_number="49927398716",
        expiry_month="08",
        expiry_year="2027",
        cvv="321"
    )
)
auth_inv = authorize_purchase(req_inv)
assert auth_inv.status == "AUTHORIZED"
assert auth_inv.plan_id == "investor"
assert auth_inv.base_price == 999.0
assert auth_inv.discount_percent == 20
assert auth_inv.discount_amount == 199.8
assert auth_inv.effective_price == 799.2
assert auth_inv.authorization_code.startswith("AUTH-ZAR-2026-")
assert len(auth_inv.signature) == 64
assert "portfolio_xray" in auth_inv.unlocked_features
assert "portfolio_overlap" in auth_inv.unlocked_features
assert "portfolio_tracker" in auth_inv.unlocked_features
assert "portfolio_optimizer" not in auth_inv.unlocked_features
print(f"  + [PASS] Authorised Investor annual subscription: {auth_inv.authorization_code} (R{auth_inv.effective_price})")

# Direct quant authorization test
req_prof = PurchaseAuthorizeRequest(
    user_id="usr_quant_lead",
    plan_id="professional",
    billing_cycle=BillingCycleEnum.MONTHLY,
    payment_method=PaymentMethodEnum.INSTANT_EFT,
    eft_bank="Standard Bank"
)
auth_prof = authorize_purchase(req_prof)
assert auth_prof.status == "AUTHORIZED"
assert auth_prof.plan_id == "professional"
assert auth_prof.effective_price == 249.0
assert "portfolio_optimizer" in auth_prof.unlocked_features
assert "markowitz_mpt" in auth_prof.unlocked_features
assert "black_litterman" in auth_prof.unlocked_features
assert "scenario_stress_lab" in auth_prof.unlocked_features
assert "factor_radar" in auth_prof.unlocked_features
assert "portfolio_doctor" in auth_prof.unlocked_features
assert "reg28_analyzer" in auth_prof.unlocked_features
print(f"  + [PASS] Authorised Professional monthly subscription: {auth_prof.authorization_code} with full quant models")

# Unregistered guest rejection test
try:
    from fastapi import HTTPException
    authorize_purchase(PurchaseAuthorizeRequest(
        user_id="local_sandbox_user",
        plan_id="investor"
    ))
    assert False, "Should have raised 401 for guest user_id"
except HTTPException as e:
    assert e.status_code == 401
    print("  + [PASS] authorize_purchase correctly rejects unregistered guest user with 401 Unauthorized")

# --- 2. FASTAPI HTTP REST ENDPOINTS (TESTCLIENT) ---
print("\n--- 2. FASTAPI HTTP REST ENDPOINTS (TESTCLIENT) ---")

res = client.get("/health")
assert res.status_code == 200
assert res.json()["status"] == "HEALTHY"
print("  + [PASS] GET /health returns 200 OK")

res = client.get("/api/purchase/plans")
assert res.status_code == 200
assert "plans" in res.json()
assert "features_metadata" in res.json()
print("  + [PASS] GET /api/purchase/plans returns full catalog and features metadata")

res = client.get("/api/purchase/features")
assert res.status_code == 200
feat_data = res.json()
assert feat_data["total"] == 24
assert "portfolio_optimizer" in feat_data["features"]
assert feat_data["features"]["portfolio_optimizer"]["name"] == "Portfolio Optimizer (MPT & HRP)"
print("  + [PASS] GET /api/purchase/features returns all 24 canonical features and descriptions")

res = client.post("/api/purchase/validate-promo", json={"code": "STUDENT", "plan_id": "investor"})
assert res.status_code == 200
assert res.json()["discount_percent"] == 50
print("  + [PASS] POST /api/purchase/validate-promo validates STUDENT coupon (50% off)")

# Rejection of unauthenticated guest user via HTTP POST
res_guest = client.post("/api/purchase/authorize", json={
    "user_id": "guest-user-1",
    "plan_id": "investor",
    "billing_cycle": "annual"
})
assert res_guest.status_code == 401
print("  + [PASS] POST /api/purchase/authorize returns 401 Unauthorized for unregistered guest user")

# Authorize Advisor tier via HTTP POST
res = client.post("/api/purchase/authorize", json={
    "user_id": "fsp_advisor_firm",
    "plan_id": "advisor",
    "billing_cycle": "annual",
    "payment_method": "credit_card",
    "promo_code": "FPI"
})
assert res.status_code == 200
http_auth = res.json()
assert http_auth["status"] == "AUTHORIZED"
assert http_auth["plan_id"] == "advisor"
assert http_auth["discount_percent"] == 25
assert http_auth["effective_price"] == 7499.25
assert "client_management" in http_auth["unlocked_features"]
assert "team_workspace" in http_auth["unlocked_features"]
assert "branded_reports" in http_auth["unlocked_features"]
print(f"  + [PASS] POST /api/purchase/authorize for Advisor tier: {http_auth['authorization_code']} (R{http_auth['effective_price']})")

# Lookup entitlements via HTTP GET
res = client.get(f"/api/purchase/entitlements/{http_auth['authorization_code']}")
assert res.status_code == 200
ent_json = res.json()
assert ent_json["authorized"] is True
assert ent_json["plan"] == "advisor"
print(f"  + [PASS] GET /api/purchase/entitlements/{http_auth['authorization_code']} verified")

# Confirm purchase via HTTP POST
res = client.post("/api/purchase/confirm", json={"transaction_id": http_auth["transaction_id"]})
assert res.status_code == 200
assert res.json()["status"] == "SETTLED"
print(f"  + [PASS] POST /api/purchase/confirm settled transaction {http_auth['transaction_id']}")

print("\n" + "=" * 75)
print("  ALL FASTAPI PURCHASE AUTHORISATION SUITE TESTS PASSED (16/16)!")
print("=" * 75)
