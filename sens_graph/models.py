"""
sens_graph/models.py
Pydantic data models for JSE Category and SENS Intelligence Knowledge Graph.
"""

from typing import Optional, List, Dict, Any
from enum import Enum
from datetime import datetime
from pydantic import BaseModel, Field


class ControlledEventType(str, Enum):
    FINANCIAL_RESULTS = "Financial results"
    TRADING_STATEMENTS = "Trading statements"
    DIVIDENDS_AND_DISTRIBUTIONS = "Dividends and distributions"
    DIVIDEND_DECLARATIONS_AND_CHANGES = "Dividend declarations and changes"
    EARNINGS_GUIDANCE = "Earnings guidance"
    CAUTIONARY_ANNOUNCEMENTS = "Cautionary announcements"
    ACQUISITIONS_AND_DISPOSALS = "Acquisitions and disposals"
    MERGERS_AND_TAKEOVERS = "Mergers and takeovers"
    RIGHTS_OFFERS_AND_CAPITAL_RAISINGS = "Rights offers and capital raisings"
    SHARE_BUYBACKS = "Share buybacks"
    BOARD_AND_EXECUTIVE_CHANGES = "Board and executive changes"
    OPERATIONAL_UPDATES = "Operational updates"
    REGULATORY_AND_LEGAL = "Regulatory and legal developments"
    DEBT_AND_FUNDING = "Debt and funding announcements"
    LISTING_SUSPENSION_TERMINATION = "Listing, suspension and termination notices"
    OTHER_OR_UNCLASSIFIED = "Other or unclassified announcements"


class JSECategoryModel(BaseModel):
    code: str = Field(..., description="Unique category code, e.g. JSE-FIN")
    name: str = Field(..., description="Category / Sector name, e.g. Financials")
    description: Optional[str] = Field(None, description="Detailed category description")
    source: str = Field("FTSE/JSE Industry Classification Benchmark (ICB)", description="Authoritative taxonomy source")
    last_updated: Optional[str] = Field(None, description="ISO-8601 timestamp of last update")
    company_count: Optional[int] = Field(0, description="Total companies belonging to category")
    security_count: Optional[int] = Field(0, description="Total listed securities in category")
    announcement_count: Optional[int] = Field(0, description="Total SENS announcements published")


class SecurityModel(BaseModel):
    key: str = Field(..., description="Unique security key, e.g. JSE:NPN")
    ticker: str = Field(..., description="Security ticker symbol")
    exchange: str = Field("JSE", description="Listing exchange")
    isin: Optional[str] = Field(None, description="International Securities Identification Number")
    currency: str = Field("ZAR", description="Trading currency")
    instrument_type: str = Field("Ordinary Share", description="Equity / Instrument type")
    status: str = Field("Active", description="Trading status")


class CompanyModel(BaseModel):
    ticker: str = Field(..., description="Primary share ticker, e.g. NPN")
    name: str = Field(..., description="Official listed corporate name")
    registration_number: Optional[str] = Field(None, description="Company registration number where licensed")
    country: str = Field("South Africa", description="Country of incorporation")
    primary_category: str = Field(..., description="Primary JSE sector code")
    website: Optional[str] = Field(None, description="Corporate URL")
    last_updated: Optional[str] = Field(None, description="ISO-8601 timestamp")
    securities: Optional[List[SecurityModel]] = Field(default_factory=list)
    categories: Optional[List[str]] = Field(default_factory=list)


class CorporateEventModel(BaseModel):
    event_id: str = Field(..., description="Unique event identifier")
    event_type: str = Field(..., description="Classified event type from taxonomy")
    event_date: str = Field(..., description="Date of the corporate event")
    effective_date: Optional[str] = Field(None, description="Effective or implementation date")
    status: str = Field("Confirmed", description="Event status: Confirmed, Provisional, Completed")
    description: Optional[str] = Field(None, description="Summary description of the corporate event")


class SourceDocumentModel(BaseModel):
    source_id: str = Field(..., description="Unique document source ID")
    source_url: str = Field(..., description="URL of the source document or official SENS notice")
    publisher: str = Field("JSE SENS", description="Publisher / regulatory feed")
    publication_datetime: str = Field(..., description="Original publication timestamp")
    retrieved_at: str = Field(..., description="Timestamp when ingested")
    content_hash: str = Field(..., description="SHA-256 hash of announcement text for deduplication")
    licensing_status: str = Field("Public Regulatory Disclosure", description="Licensing and distribution provenance")


class SENSAnnouncementModel(BaseModel):
    id: str = Field(..., description="Unique announcement ID")
    headline: str = Field(..., description="Headline of the SENS notice")
    body_text: str = Field(..., description="Body content or extract of announcement")
    publication_datetime: str = Field(..., description="ISO publication datetime")
    announcement_type: str = Field(..., description="Authoritative source notice type")
    category: str = Field(..., description="Classified category from event taxonomy")
    price_sensitive: bool = Field(False, description="Flag indicating price-sensitive disclosure")
    source_url: str = Field(..., description="Official announcement link")
    document_hash: str = Field(..., description="Cryptographic SHA-256 hash")
    ingested_at: str = Field(..., description="Ingestion timestamp")
    classification_confidence: float = Field(1.0, ge=0.0, le=1.0, description="Confidence score (0.0 to 1.0)")
    classification_provenance: Optional[str] = Field(None, description="LLM or rule classification provenance")
    classification_rationale: Optional[str] = Field(None, description="Concise justification for taxonomy classification")
    sentiment: Optional[str] = Field(None, description="Financial sentiment: Positive, Neutral, or Negative")
    jse_category: Optional[str] = Field(None, description="Primary JSE sector code or ETF")
    company_ticker: Optional[str] = None
    company_name: Optional[str] = None
    events: Optional[List[CorporateEventModel]] = Field(default_factory=list)
    source_doc: Optional[SourceDocumentModel] = None


class ETFModel(BaseModel):
    ticker: str = Field(..., description="ETF ticker, e.g. STX40")
    name: str = Field(..., description="ETF fund name, e.g. Satrix Top 40 ETF")
    fund_type: str = Field("Index Tracking ETF", description="Fund type")
    provider: str = Field("Satrix", description="Fund manager / Issuer")
    last_updated: Optional[str] = None


class ETFHoldingExposure(BaseModel):
    etf_ticker: str
    etf_name: str
    etf_provider: str
    holding_security_key: str
    holding_weight_pct: float
    effective_date: str
    estimated_exposure_pct: float
    exposure_timestamp: str
    provenance: str = "Verified Fund Factsheet / Regulatory Look-Through"


class ScenarioImpactModel(BaseModel):
    etf_ticker: str
    etf_name: str
    holding_weight_pct: float
    assumed_security_return_pct: float
    estimated_portfolio_contribution_pct: float
    disclaimer: str = "Scenario calculation only. Does not infer future price movement or return guarantee."


class CompanyExposureResponse(BaseModel):
    company_ticker: str
    company_name: str
    primary_category: str
    securities: List[SecurityModel]
    etf_exposures: List[ETFHoldingExposure]
    total_etf_count: int
    max_holding_weight_pct: float
    scenario_models: Optional[List[ScenarioImpactModel]] = None


class PaginationParams(BaseModel):
    page: int = Field(1, ge=1)
    limit: int = Field(20, ge=1, le=100)


class PaginatedAnnouncements(BaseModel):
    items: List[SENSAnnouncementModel]
    total: int
    page: int
    limit: int
    pages: int


class EventDistributionItem(BaseModel):
    event_type: str
    count: int
    percentage: float


class EventDistributionResponse(BaseModel):
    total_announcements: int
    period: str
    by_event_type: List[EventDistributionItem]
    by_category: Dict[str, int]
    by_price_sensitivity: Dict[str, int]


class IngestionRunRequest(BaseModel):
    admin_token: str = "jse_admin_secret_token_2026"
    force_refresh: bool = False
    max_announcements: int = 50


class IngestionStatusResponse(BaseModel):
    status: str
    last_sync: Optional[str]
    total_categories: int
    total_companies: int
    total_securities: int
    total_announcements: int
    total_events: int
    total_etf_holdings: int
    recent_errors: List[str]
    freshness_seconds: Optional[int]


class HealthCheckResponse(BaseModel):
    status: str
    neo4j_connected: bool
    mode: str
    uri: Optional[str] = None
    database: Optional[str] = None
    error: Optional[str] = None
    timestamp: str
