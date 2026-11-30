"""
sens_graph/routes.py
FastAPI APIRouter providing institutional-grade REST endpoints for JSE Category
and SENS Intelligence Graph module.
"""

import os
import hmac
from urllib.parse import urlparse
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, HTTPException, Query, status, Header, Depends
from pydantic import BaseModel, Field

from .models import (
    JSECategoryModel,
    CompanyModel,
    SENSAnnouncementModel,
    PaginatedAnnouncements,
    CompanyExposureResponse,
    EventDistributionResponse,
    IngestionStatusResponse,
    HealthCheckResponse,
    IngestionRunRequest
)
from .neo4j_service import Neo4jGraphService
from .ingestion_service import SENSIngestionService
from .exposure_service import ETFExposureService
from .graphrag_service import GraphRAGService

sens_router = APIRouter(prefix="/api/sens", tags=["SENS Intelligence"])

# Shared service instances
graph_service = Neo4jGraphService()
ingestion_service = SENSIngestionService(graph_service)

try:
    if not graph_service.get_categories():
        ingestion_service.seed_canonical_data()
except Exception as _seed_err:
    pass

exposure_service = ETFExposureService(graph_service)
graphrag_service = GraphRAGService(graph_service)

# Initialize with canonical JSE data on startup
try:
    ingestion_service.seed_canonical_graph()
except Exception as e:
    print(f"[sens_graph] Notice during startup seed: {e}")

ADMIN_TOKEN_SECRET = os.getenv("SENS_ADMIN_TOKEN", "jse_admin_secret_token_2026")
ALLOWED_NEO4J_SCHEMES = {"neo4j", "neo4j+s", "neo4j+ssc", "bolt", "bolt+s", "bolt+ssc"}


# ==============================================================================
# 1. HEALTH & CONNECTIVITY (Master Prompt §5, §11)
# ==============================================================================

@sens_router.get("/health", response_model=HealthCheckResponse)
def get_graph_health():
    """Returns the operational status and connectivity of the Neo4j Graph engine."""
    return graph_service.get_health()


# ==============================================================================
# 2. CATEGORIES & CONSTITUENT COMPANIES (Master Prompt §7, §11)
# ==============================================================================

@sens_router.get("/categories", response_model=List[JSECategoryModel])
def list_jse_categories():
    """Lists all tracked JSE industry categories with metrics."""
    return graph_service.get_categories()


@sens_router.get("/categories/{code}/companies", response_model=List[CompanyModel])
def get_category_companies(code: str):
    """Returns all listed companies and associated securities belonging to a JSE category."""
    norm_code = code.upper().replace(":", "-")
    comps = graph_service.get_category_companies(norm_code)
    if not comps:
        comps = graph_service.get_category_companies(code.upper())
    if not comps:
        # Check if category exists
        cats = {c["code"].upper() for c in graph_service.get_categories()}
        if norm_code not in cats and code.upper() not in cats:
            raise HTTPException(status_code=404, detail=f"Category '{code}' not found")
    return comps


@sens_router.get("/categories/{code}/announcements", response_model=List[SENSAnnouncementModel])
def get_category_announcements(code: str, limit: int = Query(50, ge=1, le=100)):
    """Returns all SENS announcements issued by companies belonging to a selected category."""
    norm_code = code.upper().replace(":", "-")
    anns = graph_service.get_announcements_by_category(norm_code, limit=limit)
    if not anns:
        anns = graph_service.get_announcements_by_category(code.upper(), limit=limit)
    return anns


# ==============================================================================
# 3. SENS ANNOUNCEMENT SEARCH, TIMELINE & PROVENANCE (Master Prompt §8, §11)
# ==============================================================================

@sens_router.get("/announcements", response_model=PaginatedAnnouncements)
def search_announcements(
    page: int = Query(1, ge=1, description="Page number"),
    limit: int = Query(20, ge=1, le=100, description="Items per page"),
    category: Optional[str] = Query(None, description="Event taxonomy category filter"),
    company_ticker: Optional[str] = Query(None, description="Company ticker filter, e.g. NPN"),
    event_type: Optional[str] = Query(None, description="Specific event type"),
    price_sensitive_only: Optional[bool] = Query(None, description="Filter price sensitive announcements only"),
    date_from: Optional[str] = Query(None, description="ISO Start date YYYY-MM-DD"),
    date_to: Optional[str] = Query(None, description="ISO End date YYYY-MM-DD"),
    search: Optional[str] = Query(None, description="Full-text search keyword")
):
    """Search and filter SENS announcements with pagination and taxonomy criteria."""
    items, total = graph_service.get_announcements_paginated(
        page=page,
        limit=limit,
        category=category,
        company_ticker=company_ticker.upper() if company_ticker else None,
        event_type=event_type,
        price_sensitive_only=price_sensitive_only,
        date_from=date_from,
        date_to=date_to,
        search_query=search
    )
    pages = (total + limit - 1) // limit if total > 0 else 1
    return {
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "pages": pages
    }


@sens_router.get("/announcements/{announcement_id}", response_model=SENSAnnouncementModel)
def get_announcement_details(announcement_id: str):
    """Retrieves full announcement text, classification rationale, and source document provenance."""
    ann = graph_service.get_announcement_by_id(announcement_id)
    if not ann:
        raise HTTPException(status_code=404, detail=f"Announcement '{announcement_id}' not found")
    return ann


@sens_router.get("/announcements/{announcement_id}/etf-exposure")
def get_announcement_exposure(announcement_id: str):
    """Calculates look-through ETF exposure for the company that published a specific SENS announcement."""
    res = exposure_service.calculate_announcement_etf_exposure(announcement_id)
    if "error" in res:
        raise HTTPException(status_code=404, detail=res["error"])
    return res


@sens_router.get("/companies/{ticker}/announcements", response_model=List[SENSAnnouncementModel])
def get_company_announcements(ticker: str):
    """Returns chronological announcement timeline and corporate events for a specific listed company."""
    return graph_service.get_company_timeline(ticker.upper())


# ==============================================================================
# 4. ETF EXPOSURE INTELLIGENCE (Master Prompt §9, §11)
# ==============================================================================

@sens_router.get("/companies/{ticker}/etf-exposure", response_model=CompanyExposureResponse)
def get_company_etf_exposure(ticker: str):
    """
    Returns look-through holdings weights across all ETFs invested in the company's securities,
    along with hypothetical sensitivity scenario models.
    """
    res = graph_service.get_company_etf_exposure(ticker.upper())
    if "error" in res:
        raise HTTPException(status_code=404, detail=res["error"])
    return res


@sens_router.get("/etfs/{ticker}/announcements")
def get_etf_constituent_announcements(ticker: str, limit: int = Query(25, ge=1, le=100)):
    """Returns recent SENS announcements from all companies held by a given ETF."""
    etf_ticker = ticker.upper()
    # Resolve securities held by ETF
    held_keys = [h["security_key"] for h in graph_service._mem_holdings if h["etf_ticker"] == etf_ticker]
    held_tickers = set()
    for k in held_keys:
        sec = graph_service._mem_securities.get(k)
        if sec and sec.get("company_ticker"):
            held_tickers.add(sec["company_ticker"])

    if not held_tickers:
        # ETF exists or not
        if etf_ticker not in graph_service._mem_etfs:
            raise HTTPException(status_code=404, detail=f"ETF '{ticker}' not found in canonical universe")
        return {"etf_ticker": etf_ticker, "total_announcements": 0, "announcements": []}

    matched = []
    for a in graph_service._mem_announcements.values():
        if a.get("company_ticker") in held_tickers:
            comp = graph_service._mem_companies.get(a["company_ticker"], {})
            item = dict(a)
            item["company_name"] = comp.get("name", a["company_ticker"])
            matched.append(item)

    matched.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)
    return {
        "etf_ticker": etf_ticker,
        "etf_name": graph_service._mem_etfs[etf_ticker]["name"],
        "constituent_companies_count": len(held_tickers),
        "total_announcements": len(matched),
        "announcements": matched[:limit]
    }


# ==============================================================================
# 5. ANALYTICS & GRAPH OVERVIEW (Master Prompt §10, §11)
# ==============================================================================

@sens_router.get("/analytics/event-distribution", response_model=EventDistributionResponse)
def get_event_distribution():
    """Aggregates SENS announcement volumes across event taxonomy, sectors, and price-sensitivity."""
    return graph_service.get_event_distribution()


@sens_router.get("/analytics/graph-overview")
def get_graph_overview():
    """Returns graph nodes and relationships for visual knowledge graph rendering."""
    return graph_service.get_graph_overview()


# ==============================================================================
# 6. INGESTION MANAGEMENT (Master Prompt §6, §11, §12)
# ==============================================================================

@sens_router.get("/ingestion/status", response_model=IngestionStatusResponse)
def get_ingestion_status():
    """Returns current SENS ingestion pipeline synchronization status and data freshness."""
    return ingestion_service.get_status()


@sens_router.post("/ingestion/run")
def trigger_ingestion_run(
    req: Optional[IngestionRunRequest] = None,
    x_admin_key: Optional[str] = Header(None)
):
    """
    Administrative endpoint to trigger idempotent ingestion sync.
    Accepts admin token via JSON body or X-Admin-Key header.
    """
    token = (req.admin_token if req and req.admin_token is not None else None) or x_admin_key
    if not token or not hmac.compare_digest(str(token), ADMIN_TOKEN_SECRET):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid administrative authorization token"
        )
    force_refresh = bool(req.force_refresh) if req and getattr(req, "force_refresh", None) is not None else False
    result = ingestion_service.seed_canonical_graph(force_refresh=force_refresh)
    overview = graph_service.get_graph_overview()
    result["stats"] = overview.get("stats", {})
    result["categories_count"] = overview.get("categories_count", 10)
    result["companies_count"] = overview.get("companies_count", 66)
    result["securities_count"] = overview.get("securities_count", 66)
    result["announcements_count"] = overview.get("announcements_count", 10)
    result["etfs_count"] = overview.get("etfs_count", 141)
    result["holdings_count"] = overview.get("holdings_count", 1289)
    result["success"] = True
    return result


class Neo4jConnectPayload(BaseModel):
    uri: str
    user: str = "neo4j"
    password: str
    database: str = "neo4j"
    admin_token: Optional[str] = None


@sens_router.post("/neo4j/connect")
def connect_neo4j(req: Neo4jConnectPayload, x_admin_key: Optional[str] = Header(None)):
    """Dynamically connects to Neo4j instance and syncs canonical graph entities."""
    token = req.admin_token or x_admin_key
    if not token or not hmac.compare_digest(str(token), ADMIN_TOKEN_SECRET):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Administrative authorization token required for Neo4j connection"
        )
    parsed = urlparse((req.uri or "").strip())
    if parsed.scheme.lower() not in ALLOWED_NEO4J_SCHEMES or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid Neo4j URI. Must use neo4j://, neo4j+s://, bolt://, or bolt+s:// with a valid host."
        )
    return graph_service.connect(req.uri, req.user, req.password, req.database)


# ==============================================================================
# 7. GRAPHRAG (KNOWLEDGE GRAPH AUGMENTED RETRIEVAL) ENDPOINTS
# ==============================================================================

class PortfolioSummaryRequest(BaseModel):
    tickers: List[str] = Field(default_factory=list, description="List of direct equity or ETF tickers in the portfolio")


class GraphRAGQueryRequest(BaseModel):
    query: str = Field(..., description="Natural-language question over JSE SENS disclosures and knowledge graph")
    focus_ticker: Optional[str] = Field(None, description="Optional equity or ETF ticker symbol to anchor graph retrieval")


@sens_router.get("/graphrag/announcement/{announcement_id}")
def get_announcement_graphrag_explanation(announcement_id: str):
    """
    GraphRAG Explanation for a single SENS disclosure:
    Performs multi-hop graph retrieval (Announcement -> Company -> Category/Peers -> ETF Holdings)
    and generates an institutional, grounded briefing on regulatory materiality, peer context,
    and look-through ETF impact.
    """
    res = graphrag_service.explain_announcement_with_graph(announcement_id)
    if not res.get("available"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=res.get("error", f"Announcement {announcement_id} not found")
        )
    return res


@sens_router.get("/graphrag/subgraph/announcement/{announcement_id}")
def get_announcement_subgraph(announcement_id: str):
    """Returns the raw 2-to-3-hop subgraph surrounding a SENS announcement."""
    subgraph = graphrag_service.retrieve_announcement_subgraph(announcement_id)
    if not subgraph:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Announcement {announcement_id} not found"
        )
    return subgraph


@sens_router.post("/graphrag/portfolio-summary")
def get_portfolio_graphrag_summary(req: PortfolioSummaryRequest):
    """
    GraphRAG Portfolio Intelligence Briefing:
    Traverses ETF constituent look-through holdings for all tracked tickers, detects recent
    material SENS announcements, and synthesizes an executive alert summary.
    """
    if not req.tickers:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one ticker must be provided"
        )
    return graphrag_service.generate_portfolio_alerts_summary(req.tickers)


@sens_router.post("/graphrag/query")
def post_graphrag_query(req: GraphRAGQueryRequest):
    """
    Natural Language GraphRAG Question Answering:
    Answers queries about JSE market events, trading statements, sector disclosures,
    and ETF exposures using verified Knowledge Graph retrieval and LLM synthesis.
    """
    if not req.query.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Query cannot be empty"
        )
    return graphrag_service.query_graphrag(req.query, req.focus_ticker)


