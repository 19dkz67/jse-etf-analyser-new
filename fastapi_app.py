"""
fastapi_app.py
JSE ETF Portfolio Intelligence Platform — Commercial Purchase Authorisation Gateway
Powered by FastAPI & Pydantic (Python 3.14+)

Provides institutional-grade REST endpoints for:
1. Subscription tier and commercial plan discovery
2. Real-time promotional code discount evaluation
3. Purchase authorization with card/EFT gateway simulation & Luhn validation
4. Cryptographic HMAC-SHA256 authorization code generation
5. Entitlement provisioning & feature unlocking across tiers
"""

import sys
import os
if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

import hmac
import hashlib
import uuid
import datetime
from typing import Optional, List, Dict, Any
from enum import Enum

from fastapi import FastAPI, HTTPException, status, Query, Body
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# Secret key for generating tamper-proof HMAC authorization signatures
SECRET_AUTH_KEY = os.getenv("FASTAPI_AUTH_SECRET", "jse_etf_secret_auth_sig_key_2026_za")

app = FastAPI(
    title="JSE ETF Purchase Authorisation Gateway",
    description="FastAPI service for commercial subscription purchasing, promo code evaluation, and feature entitlement authorizations.",
    version="2.0.0"
)

# Enable CORS for local dev server & production domains
_RAW_CORS_ORIGINS = os.getenv("ALLOWED_ORIGINS", "http://localhost:8080,http://localhost:8081,http://127.0.0.1:8080,http://127.0.0.1:8081")
ALLOWED_ORIGINS = [o.strip() for o in _RAW_CORS_ORIGINS.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-API-Key", "X-Admin-Key"],
)

# Mount SENS Intelligence Knowledge Graph Router (Master Prompt §5, §11)
try:
    from sens_graph.routes import sens_router
    app.include_router(sens_router)
    print(">> Mounted JSE SENS Intelligence Graph Router (/api/sens)")
except Exception as e:
    print(f">> Warning mounting sens_graph router: {e}")

# ==============================================================================
# PRICING CONFIGURATION & PROMOTIONS (Master Specification §35, §36, §37)
# ==============================================================================

CURRENCY = "ZAR"
SYMBOL = "R"

PLANS_CONFIG: Dict[str, Dict[str, Any]] = {
    "free": {
        "id": "free",
        "name": "Free Sandbox",
        "badge": "Free Tier",
        "monthlyPrice": 0,
        "annualPrice": 0,
        "description": "Essential research and single-portfolio building for individual retail investors.",
        "features": [
            "ETF Explorer (Full JSE Universe)",
            "Basic Multi-Factor Screener",
            "Basic Comparison (up to 3 ETFs)",
            "Single ETF Overview & Facts",
            "1 Local Portfolio Sandbox",
            "Basic Historical Backtesting (1Y lookback)"
        ],
        "limits": {
            "maxPortfolios": 1,
            "maxCompareEtfs": 3,
            "maxBacktestYears": 1,
            "hasXRay": False,
            "hasOptimizer": False,
            "hasQuantLab": False,
            "hasClientManagement": False,
            "hasApiKeys": False
        },
        "unlocked_features": [
            "etf_explorer",
            "basic_screener",
            "basic_compare",
            "basic_backtest",
            "portfolio_builder"
        ]
    },
    "investor": {
        "id": "investor",
        "name": "Investor",
        "badge": "Popular",
        "monthlyPrice": 99,
        "annualPrice": 999,
        "description": "Comprehensive ETF intelligence, look-through X-Ray, and portfolio tracking.",
        "features": [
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
        "limits": {
            "maxPortfolios": 5,
            "maxCompareEtfs": 5,
            "maxBacktestYears": 10,
            "hasXRay": True,
            "hasOptimizer": False,
            "hasQuantLab": False,
            "hasClientManagement": False,
            "hasApiKeys": False
        },
        "unlocked_features": [
            "etf_explorer",
            "basic_screener",
            "basic_compare",
            "basic_backtest",
            "portfolio_builder",
            "portfolio_xray",
            "portfolio_overlap",
            "portfolio_tracker",
            "dividend_income",
            "portfolio_alerts",
            "multi_portfolio"
        ]
    },
    "professional": {
        "id": "professional",
        "name": "Professional",
        "badge": "Quant Specialist",
        "monthlyPrice": 249,
        "annualPrice": 2499,
        "description": "Institutional-style quantitative optimization, factor modeling, and stress testing.",
        "features": [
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
        "limits": {
            "maxPortfolios": 999,
            "maxCompareEtfs": 10,
            "maxBacktestYears": 20,
            "hasXRay": True,
            "hasOptimizer": True,
            "hasQuantLab": True,
            "hasClientManagement": False,
            "hasApiKeys": False
        },
        "unlocked_features": [
            "etf_explorer",
            "basic_screener",
            "basic_compare",
            "basic_backtest",
            "portfolio_builder",
            "portfolio_xray",
            "portfolio_overlap",
            "portfolio_tracker",
            "dividend_income",
            "portfolio_alerts",
            "multi_portfolio",
            "portfolio_optimizer",
            "markowitz_mpt",
            "black_litterman",
            "monte_carlo",
            "scenario_stress_lab",
            "factor_radar",
            "portfolio_doctor",
            "reg28_analyzer"
        ]
    },
    "advisor": {
        "id": "advisor",
        "name": "Advisor",
        "badge": "Wealth Manager",
        "monthlyPrice": 999,
        "annualPrice": 9999,
        "description": "Multi-client management, branded compliance reports, and model portfolio publishing.",
        "features": [
            "Everything in Professional, plus:",
            "Multi-Client Portfolio Vaults",
            "White-Label Branded PDF Factsheets",
            "Master Model Portfolios & Versioning",
            "Team Workspaces & Shared Sandboxes",
            "Role-Based Access Control (Admin, Analyst, Viewer)",
            "Statutory FAIS Disclosure Customization",
            "Priority Technical Support"
        ],
        "limits": {
            "maxPortfolios": 9999,
            "maxCompareEtfs": 20,
            "maxBacktestYears": 25,
            "hasXRay": True,
            "hasOptimizer": True,
            "hasQuantLab": True,
            "hasClientManagement": True,
            "hasApiKeys": True
        },
        "unlocked_features": [
            "etf_explorer",
            "basic_screener",
            "basic_compare",
            "basic_backtest",
            "portfolio_builder",
            "portfolio_xray",
            "portfolio_overlap",
            "portfolio_tracker",
            "dividend_income",
            "portfolio_alerts",
            "multi_portfolio",
            "portfolio_optimizer",
            "markowitz_mpt",
            "black_litterman",
            "monte_carlo",
            "scenario_stress_lab",
            "factor_radar",
            "portfolio_doctor",
            "reg28_analyzer",
            "client_management",
            "team_workspace",
            "branded_reports"
        ]
    },
    "enterprise": {
        "id": "enterprise",
        "name": "Enterprise",
        "badge": "Institutional",
        "monthlyPrice": None,
        "annualPrice": None,
        "description": "Full programmatic REST API access, SSO integration, and tamper-proof audit trails.",
        "features": [
            "Everything in Advisor, plus:",
            "Institutional REST API Gateway (120 req/min)",
            "Custom API Key Issuance & Revocation",
            "Tamper-Proof Audit Logging & CSV Export",
            "Enterprise Single Sign-On (SAML / OIDC)",
            "Dedicated Private Cloud DB Instance",
            "Custom Benchmark & Index Ingestion"
        ],
        "limits": {
            "maxPortfolios": 99999,
            "maxCompareEtfs": 50,
            "maxBacktestYears": 30,
            "hasXRay": True,
            "hasOptimizer": True,
            "hasQuantLab": True,
            "hasClientManagement": True,
            "hasApiKeys": True
        },
        "unlocked_features": [
            "etf_explorer",
            "basic_screener",
            "basic_compare",
            "basic_backtest",
            "portfolio_builder",
            "portfolio_xray",
            "portfolio_overlap",
            "portfolio_tracker",
            "dividend_income",
            "portfolio_alerts",
            "multi_portfolio",
            "portfolio_optimizer",
            "markowitz_mpt",
            "black_litterman",
            "monte_carlo",
            "scenario_stress_lab",
            "factor_radar",
            "portfolio_doctor",
            "reg28_analyzer",
            "client_management",
            "team_workspace",
            "branded_reports",
            "institutional_api",
            "audit_lineage"
        ]
    }
}

PROMO_CODES: Dict[str, Dict[str, Any]] = {
    "LAUNCH2026": {
        "code": "LAUNCH2026",
        "discountPercent": 20,
        "description": "Official Platform Launch: 20% discount across all annual and monthly tiers.",
        "applicablePlans": ["investor", "professional", "advisor"]
    },
    "FPI": {
        "code": "FPI",
        "discountPercent": 25,
        "description": "Financial Planning Institute (FPI) Member Rebate: 25% discount on Professional and Advisor suites.",
        "applicablePlans": ["professional", "advisor"]
    },
    "STUDENT": {
        "code": "STUDENT",
        "discountPercent": 50,
        "description": "Academic & Student Quantitative Grant: 50% discount on Investor and Professional tiers.",
        "applicablePlans": ["investor", "professional"]
    }
}

FEATURE_METADATA: Dict[str, Dict[str, str]] = {
    "etf_explorer": {
        "name": "ETF Explorer & Registry",
        "tier": "free",
        "category": "Discovery",
        "description": "Full JSE-listed ETF and AMETF universe coverage with EOD pricing and factsheets."
    },
    "basic_screener": {
        "name": "Multi-Factor ETF Screener",
        "tier": "free",
        "category": "Discovery",
        "description": "Filter JSE funds by asset class, expense ratio, dividend yield, and risk."
    },
    "basic_compare": {
        "name": "Side-by-Side ETF Comparison",
        "tier": "free",
        "category": "Discovery",
        "description": "Compare fundamentals, historical returns, correlations, and costs across funds."
    },
    "basic_backtest": {
        "name": "Historical Portfolio Backtester",
        "tier": "free",
        "category": "Testing",
        "description": "Simulate compounding returns and rebalancing frequencies on real historical price streams."
    },
    "portfolio_builder": {
        "name": "Portfolio Builder & Cloud Vaults",
        "tier": "free",
        "category": "Build",
        "description": "Design custom allocation baskets, set target weights, and evaluate risk/return metrics."
    },
    "portfolio_xray": {
        "name": "Portfolio Look-Through X-Ray",
        "tier": "investor",
        "category": "Diagnostics",
        "description": "Constituent-level equity breakdown across all ETF holdings, eliminating hidden blind spots."
    },
    "portfolio_overlap": {
        "name": "Holding Overlap & Duplication Matrix",
        "tier": "investor",
        "category": "Diagnostics",
        "description": "Detect hidden concentration and duplicate holdings between overlapping ETFs."
    },
    "portfolio_tracker": {
        "name": "Portfolio Tracker & Transaction Ledger",
        "tier": "investor",
        "category": "Monitoring",
        "description": "Track real portfolios, transaction lots, cost basis, and live profit/loss."
    },
    "dividend_income": {
        "name": "Dividend Income Forecaster",
        "tier": "investor",
        "category": "Monitoring",
        "description": "Project future monthly and quarterly distribution cashflows based on trailing yields."
    },
    "portfolio_alerts": {
        "name": "Custom Price, TER & SENS Alerts",
        "tier": "investor",
        "category": "Monitoring",
        "description": "Automated thresholds and notifications for price shifts, TER updates, and SENS disclosures."
    },
    "multi_portfolio": {
        "name": "Multi-Portfolio Cloud Vaults",
        "tier": "investor",
        "category": "Build",
        "description": "Save and switch between persistent cloud portfolios with instant syncing."
    },
    "portfolio_optimizer": {
        "name": "Portfolio Optimizer (MPT & HRP)",
        "tier": "professional",
        "category": "Optimization",
        "description": "Mathematically optimal asset allocations via Modern Portfolio Theory and Hierarchical Risk Parity."
    },
    "markowitz_mpt": {
        "name": "Markowitz Efficient Frontier Lab",
        "tier": "professional",
        "category": "Optimization",
        "description": "Mean-variance optimization curve, maximum Sharpe ratio tangency, and min-volatility portfolios."
    },
    "black_litterman": {
        "name": "Black-Litterman Natural Language Layer",
        "tier": "professional",
        "category": "Optimization",
        "description": "Bayesian blending of market equilibrium priors with subjective investor outlooks."
    },
    "monte_carlo": {
        "name": "Monte Carlo 10,000-Path Simulations",
        "tier": "professional",
        "category": "Optimization",
        "description": "Simulate probability distributions for wealth trajectories, sequence-of-returns risk, and VaR."
    },
    "scenario_stress_lab": {
        "name": "10-Regime Historical Stress Lab",
        "tier": "professional",
        "category": "Stress Testing",
        "description": "Simulate portfolio drawdown resilience against 2008 GFC, Nenegate, COVID-19, and rate shock shocks."
    },
    "factor_radar": {
        "name": "6-Factor Radar Profile & Attribution",
        "tier": "professional",
        "category": "Diagnostics",
        "description": "Decompose portfolio DNA across Value, Momentum, Quality, Low Volatility, Size, and Dividend Yield."
    },
    "portfolio_doctor": {
        "name": "Portfolio Doctor 4-Quadrant Diagnostics",
        "tier": "professional",
        "category": "Diagnostics",
        "description": "Automated institutional audit of concentration, volatility drag, factor gaps, and cash drag."
    },
    "reg28_analyzer": {
        "name": "Regulation 28 Pension Screener",
        "tier": "professional",
        "category": "Compliance",
        "description": "Audited statutory evaluation against SARB/FSCA Regulation 28 asset class and offshore limits."
    },
    "client_management": {
        "name": "Multi-Client Portfolio Vaults",
        "tier": "advisor",
        "category": "Governance",
        "description": "Segregated client accounts with dedicated risk targets, mandates, and performance reporting."
    },
    "team_workspace": {
        "name": "Collaborative Team Workspaces & RBAC",
        "tier": "advisor",
        "category": "Governance",
        "description": "Role-Based Access Control (Admin, Analyst, Viewer) for advisory practices and wealth firms."
    },
    "branded_reports": {
        "name": "White-Label Branded PDF Factsheets",
        "tier": "advisor",
        "category": "Reporting",
        "description": "Institutional executive tearsheets customized with advisor firm logo and FAIS compliance disclosures."
    },
    "institutional_api": {
        "name": "Programmatic REST API Gateway",
        "tier": "enterprise",
        "category": "API & Data",
        "description": "High-throughput programmatic API keys with 120 req/min for algorithmic and pipeline integrations."
    },
    "audit_lineage": {
        "name": "Data Lineage & Tamper-Proof Audit Trails",
        "tier": "enterprise",
        "category": "Governance",
        "description": "Cryptographically traceable user audit logs and compliance change exports."
    }
}

# In-memory transaction registry (persisted during process lifetime)
TRANSACTION_REGISTRY: Dict[str, Dict[str, Any]] = {}

# ==============================================================================
# PYDANTIC DATA MODELS
# ==============================================================================

class BillingCycleEnum(str, Enum):
    MONTHLY = "monthly"
    ANNUAL = "annual"

class PaymentMethodEnum(str, Enum):
    CREDIT_CARD = "credit_card"
    INSTANT_EFT = "instant_eft"
    VOUCHER = "voucher"

class CardDetails(BaseModel):
    cardholder_name: Optional[str] = Field(default="Investor", description="Name on card")
    card_number: Optional[str] = Field(default=None, description="Card number or token")
    expiry_month: Optional[str] = Field(default="12", description="Expiry month MM")
    expiry_year: Optional[str] = Field(default="2028", description="Expiry year YYYY")
    cvv: Optional[str] = Field(default="123", description="Security code CVV")

class PurchaseAuthorizeRequest(BaseModel):
    user_id: str = Field(default="guest-user-1", description="User ID or Email")
    plan_id: str = Field(..., description="Target plan: investor | professional | advisor | enterprise")
    billing_cycle: BillingCycleEnum = Field(default=BillingCycleEnum.ANNUAL, description="monthly or annual")
    payment_method: PaymentMethodEnum = Field(default=PaymentMethodEnum.CREDIT_CARD, description="credit_card | instant_eft | voucher")
    promo_code: Optional[str] = Field(default=None, description="Optional coupon code (e.g. LAUNCH2026, FPI, STUDENT)")
    card_details: Optional[CardDetails] = None
    eft_bank: Optional[str] = Field(default=None, description="Bank name for Instant EFT (e.g. Capitec, FNB, Standard Bank)")
    client_ip: Optional[str] = Field(default="127.0.0.1", description="Client IP address")

class PurchaseAuthorizeResponse(BaseModel):
    status: str = Field(..., description="AUTHORIZED | APPROVED | ERROR")
    authorization_code: str = Field(..., description="FastAPI Cryptographic Auth Code e.g. AUTH-ZAR-2026-XXXX")
    transaction_id: str = Field(..., description="Unique transaction UUID")
    user_id: str
    plan_id: str
    plan_name: str
    billing_cycle: str
    base_price: float
    discount_amount: float
    effective_price: float
    discount_percent: int
    promo_code_applied: Optional[str]
    currency: str = "ZAR"
    timestamp: str
    unlocked_features: List[str]
    limits: Dict[str, Any]
    signature: str = Field(..., description="HMAC-SHA256 signature for verification")
    message: str

class PromoValidateRequest(BaseModel):
    code: str
    plan_id: Optional[str] = None

class PromoValidateResponse(BaseModel):
    valid: bool
    code: str
    discount_percent: int
    description: str
    message: str

# ==============================================================================
# HELPER UTILITIES
# ==============================================================================

def compute_plan_price(plan_id: str, billing_cycle: str, promo_code: Optional[str] = None):
    clean_plan = (plan_id or "").lower()
    plan = PLANS_CONFIG.get(clean_plan)
    if not plan:
        raise HTTPException(status_code=400, detail=f"Invalid plan '{plan_id}'. Available: free, investor, professional, advisor, enterprise")

    if plan["monthlyPrice"] is None:
        # Enterprise tier
        return {
            "base_price": 0.0,
            "discount_amount": 0.0,
            "effective_price": 0.0,
            "discount_percent": 0,
            "promo_applied": None,
            "is_custom": True
        }

    is_annual = billing_cycle.lower() == "annual"
    base_price = float(plan["annualPrice"] if is_annual else plan["monthlyPrice"])

    discount_percent = 0
    promo_applied = None

    if promo_code:
        clean_code = promo_code.strip().upper()
        promo = PROMO_CODES.get(clean_code)
        if promo:
            if not promo.get("applicablePlans") or clean_plan in promo["applicablePlans"]:
                discount_percent = promo["discountPercent"]
                promo_applied = clean_code

    discount_amount = round((base_price * discount_percent) / 100.0, 2)
    effective_price = max(0.0, round(base_price - discount_amount, 2))

    return {
        "base_price": base_price,
        "discount_amount": discount_amount,
        "effective_price": effective_price,
        "discount_percent": discount_percent,
        "promo_applied": promo_applied,
        "is_custom": False
    }

def generate_signature(transaction_id: str, plan_id: str, amount: float, auth_code: str) -> str:
    payload = f"{transaction_id}|{plan_id}|{amount:.2f}|{auth_code}"
    return hmac.new(SECRET_AUTH_KEY.encode(), payload.encode(), hashlib.sha256).hexdigest()

def validate_card_luhn(card_number: Optional[str]) -> bool:
    """Validates card number via Luhn mod-10 algorithm. Allows dummy test cards."""
    if not card_number:
        return True  # Default simulated fallback
    clean = "".join(filter(str.isdigit, str(card_number)))
    if not clean or len(clean) < 8:
        return False
    digits = [int(d) for d in clean]
    checksum = 0
    reverse_digits = digits[::-1]
    for i, d in enumerate(reverse_digits):
        if i % 2 == 1:
            doubled = d * 2
            checksum += doubled - 9 if doubled > 9 else doubled
        else:
            checksum += d
    return checksum % 10 == 0

# ==============================================================================
# FASTAPI ENDPOINTS
# ==============================================================================

@app.get("/health", tags=["System"])
@app.get("/api/health", tags=["System"])
def health_check():
    """Health telemetry for the FastAPI purchase authorization gateway."""
    return {
        "status": "HEALTHY",
        "gateway": "FastAPI JSE ETF Purchase Authorisation Service",
        "version": "2.0.0",
        "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "active_transactions": len(TRANSACTION_REGISTRY)
    }

@app.get("/api/purchase/plans", tags=["Catalog"])
def get_plans_catalog():
    """Returns the comprehensive commercial plans catalog and active promotional discount schedules."""
    return {
        "currency": CURRENCY,
        "symbol": SYMBOL,
        "plans": PLANS_CONFIG,
        "promo_codes": PROMO_CODES,
        "features_metadata": FEATURE_METADATA
    }

@app.get("/api/purchase/features", tags=["Catalog"])
def get_features_catalog():
    """Returns the canonical single source of truth for all 24 platform feature authorizations and descriptions."""
    return {
        "total": len(FEATURE_METADATA),
        "features": FEATURE_METADATA
    }

@app.post("/api/purchase/validate-promo", response_model=PromoValidateResponse, tags=["Pricing"])
def validate_promo(req: PromoValidateRequest):
    """Validates coupon code eligibility for the selected commercial tier."""
    clean_code = (req.code or "").strip().upper()
    promo = PROMO_CODES.get(clean_code)

    if not promo:
        return PromoValidateResponse(
            valid=False,
            code=clean_code,
            discount_percent=0,
            description="",
            message=f"Invalid promo code '{clean_code}'. Please check spelling."
        )

    clean_plan = (req.plan_id or "").strip().lower()
    if clean_plan and promo.get("applicablePlans") and clean_plan not in promo["applicablePlans"]:
        return PromoValidateResponse(
            valid=False,
            code=clean_code,
            discount_percent=0,
            description=promo["description"],
            message=f"Code '{clean_code}' is only applicable to: {', '.join(promo['applicablePlans'])}."
        )

    return PromoValidateResponse(
        valid=True,
        code=clean_code,
        discount_percent=promo["discountPercent"],
        description=promo["description"],
        message=f"Success! {promo['discountPercent']}% discount applied ({clean_code})."
    )

@app.post("/api/purchase/authorize", response_model=PurchaseAuthorizeResponse, tags=["Authorisation"])
def authorize_purchase(req: PurchaseAuthorizeRequest):
    """
    Authorizes a commercial tier subscription purchase using FastAPI.
    Performs pricing calculation, discount deductions, payment validation,
    cryptographic HMAC-SHA256 signature generation, and returns unlocked feature entitlements.
    """
    clean_plan = req.plan_id.strip().lower()
    if clean_plan not in PLANS_CONFIG:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Plan '{clean_plan}' does not exist. Choose from: {', '.join(PLANS_CONFIG.keys())}"
        )

    plan_info = PLANS_CONFIG[clean_plan]

    # Enforce user registration: Unregistered guest sessions cannot purchase paid commercial plans
    clean_user = (req.user_id or "").strip().lower()
    if clean_plan != "free":
        if (
            not clean_user
            or clean_user in ["guest", "guest-user-1", "local_sandbox_user", "user_active_session", "guest@sandbox"]
            or clean_user.startswith("guest-")
            or clean_user.startswith("local-")
            or clean_user.endswith("@sandbox")
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User registration required before purchasing a commercial plan. Please register or sign in to continue."
            )

    # Validate payment credentials if credit card
    if req.payment_method == PaymentMethodEnum.CREDIT_CARD and req.card_details and req.card_details.card_number:
        if not validate_card_luhn(req.card_details.card_number):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Payment card number failed Luhn validation. Please provide a valid card."
            )

    # Compute pricing and discounts
    pricing = compute_plan_price(clean_plan, req.billing_cycle.value, req.promo_code)

    # Generate unique transaction identifiers
    tx_id = f"tx_{uuid.uuid4().hex[:16]}"
    auth_suffix = uuid.uuid4().hex[:8].upper()
    auth_code = f"AUTH-ZAR-2026-{auth_suffix}"
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

    # Generate HMAC-SHA256 signature
    sig = generate_signature(tx_id, clean_plan, pricing["effective_price"], auth_code)

    # Record transaction in memory store
    record = {
        "transaction_id": tx_id,
        "authorization_code": auth_code,
        "user_id": req.user_id,
        "plan_id": clean_plan,
        "plan_name": plan_info["name"],
        "billing_cycle": req.billing_cycle.value,
        "payment_method": req.payment_method.value,
        "base_price": pricing["base_price"],
        "discount_amount": pricing["discount_amount"],
        "effective_price": pricing["effective_price"],
        "discount_percent": pricing["discount_percent"],
        "promo_code_applied": pricing["promo_applied"],
        "currency": CURRENCY,
        "timestamp": now_iso,
        "status": "AUTHORIZED",
        "signature": sig,
        "unlocked_features": plan_info["unlocked_features"],
        "limits": plan_info["limits"]
    }
    TRANSACTION_REGISTRY[tx_id] = record
    TRANSACTION_REGISTRY[auth_code] = record

    success_msg = f"Payment of R{pricing['effective_price']:.2f} {CURRENCY} successfully authorized for {plan_info['name']} tier."

    return PurchaseAuthorizeResponse(
        status="AUTHORIZED",
        authorization_code=auth_code,
        transaction_id=tx_id,
        user_id=req.user_id,
        plan_id=clean_plan,
        plan_name=plan_info["name"],
        billing_cycle=req.billing_cycle.value,
        base_price=pricing["base_price"],
        discount_amount=pricing["discount_amount"],
        effective_price=pricing["effective_price"],
        discount_percent=pricing["discount_percent"],
        promo_code_applied=pricing["promo_applied"],
        currency=CURRENCY,
        timestamp=now_iso,
        unlocked_features=plan_info["unlocked_features"],
        limits=plan_info["limits"],
        signature=sig,
        message=success_msg
    )

@app.get("/api/purchase/entitlements/{identifier}", tags=["Authorisation"])
def get_entitlements(identifier: str):
    """
    Retrieves entitlement and feature gating telemetry by plan name or authorization code.
    """
    clean_id = identifier.strip().lower()

    # 1. Check if identifier is an existing auth code
    if identifier.strip() in TRANSACTION_REGISTRY:
        tx = TRANSACTION_REGISTRY[identifier.strip()]
        return {
            "authorized": True,
            "plan": tx["plan_id"],
            "plan_name": tx["plan_name"],
            "authorization_code": tx["authorization_code"],
            "unlocked_features": tx["unlocked_features"],
            "limits": tx["limits"]
        }

    # 2. Check if identifier is a valid tier name
    if clean_id in PLANS_CONFIG:
        plan = PLANS_CONFIG[clean_id]
        return {
            "authorized": True,
            "plan": clean_id,
            "plan_name": plan["name"],
            "authorization_code": f"STATIC-TIER-{clean_id.upper()}",
            "unlocked_features": plan["unlocked_features"],
            "limits": plan["limits"]
        }

    raise HTTPException(status_code=404, detail=f"No active entitlements or plan found for '{identifier}'")

@app.post("/api/purchase/confirm", tags=["Authorisation"])
def confirm_purchase(payload: Dict[str, Any] = Body(...)):
    """
    Confirms an authorization and transitions status to SETTLED.
    """
    tx_id = payload.get("transaction_id") or payload.get("authorization_code")
    if not tx_id or tx_id not in TRANSACTION_REGISTRY:
        raise HTTPException(status_code=404, detail="Transaction not found for confirmation.")

    tx = TRANSACTION_REGISTRY[tx_id]
    tx["status"] = "SETTLED"
    tx["settled_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()

    return {
        "status": "SETTLED",
        "transaction_id": tx["transaction_id"],
        "authorization_code": tx["authorization_code"],
        "plan_id": tx["plan_id"],
        "message": f"Subscription to {tx['plan_name']} tier confirmed and activated."
    }

if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("FASTAPI_PORT", "8005"))
    print("=" * 70)
    print(f">> Starting FastAPI Purchase Authorisation & SENS Graph Gateway on http://127.0.0.1:{port}")
    print(f"   OpenAPI Documentation: http://127.0.0.1:{port}/docs")
    print("=" * 70)
    uvicorn.run(app, host="127.0.0.1", port=port, reload=False)
