"""
tests/test_sens_graph.py
Automated Test Suite for JSE Category and SENS Intelligence Knowledge Graph.
Tests Neo4j graph data models, Cypher queries, taxonomy classification,
idempotent ingestion, look-through ETF exposure, and FastAPI REST endpoints.
"""

import sys
import os

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from fastapi.testclient import TestClient
from fastapi_app import app
from sens_graph.neo4j_service import Neo4jGraphService
from sens_graph.classification_service import SENSClassificationService
from sens_graph.ingestion_service import SENSIngestionService
from sens_graph.exposure_service import ETFExposureService
from sens_graph.models import ControlledEventType

client = TestClient(app)

print("=" * 80)
print("  JSE CATEGORY & SENS INTELLIGENCE GRAPH — COMPREHENSIVE TEST SUITE")
print("=" * 80)

passed = 0
failed = 0

def check(name, condition):
    global passed, failed
    if condition:
        print(f"  ✓ [PASS] {name}")
        passed += 1
    else:
        print(f"  ❌ [FAIL] {name}")
        failed += 1


# ==============================================================================
# 1. GRAPH SERVICE & SCHEMA CONSTRAINTS
# ==============================================================================
print("\n--- 1. GRAPH SERVICE CONNECTIVITY & SCHEMA CONSTRAINTS ---")

graph = Neo4jGraphService()
health = graph.get_health()
check("Graph service returns valid health status", health["status"] in ["HEALTHY", "DEGRADED"])
check("Graph service reports operating mode", "mode" in health)

constraints = graph.init_schema_constraints()
check("Initializes constraints and indexes without errors", len(constraints) > 0)


# ==============================================================================
# 2. EVENT TAXONOMY CLASSIFICATION ENGINE
# ==============================================================================
print("\n--- 2. EVENT TAXONOMY CLASSIFICATION ENGINE ---")

c1 = SENSClassificationService.classify_announcement(
    headline="Audited Annual Consolidated Financial Results for the Year Ended 31 March 2026",
    body_text="Revenue climbed 14% to $6.8bn."
)
check("Classifies Financial Results with high confidence", c1["category"] == ControlledEventType.FINANCIAL_RESULTS.value and c1["confidence"] >= 0.90)
check("Marks Financial Results as price sensitive", c1["price_sensitive"] is True)

c2 = SENSClassificationService.classify_announcement(
    headline="Trading Statement for the Six Months Ended 30 June 2026 — HEPS Expected to Increase by 25%",
    body_text="Headline earnings per share expected to rise."
)
check("Classifies Trading Statement correctly", c2["category"] == ControlledEventType.TRADING_STATEMENTS.value)
check("Marks Trading Statement as price sensitive", c2["price_sensitive"] is True)

c3 = SENSClassificationService.classify_announcement(
    headline="Changes to Directorate — Appointment of Independent Non-Executive Director",
    body_text="In accordance with section 3.59 of the JSE Listings Requirements..."
)
check("Classifies Directorate / Board changes correctly", c3["category"] == ControlledEventType.BOARD_AND_EXECUTIVE_CHANGES.value)
check("Board appointments default to non-price sensitive", c3["price_sensitive"] is False)

c4 = SENSClassificationService.classify_announcement(
    headline="Declaration of Ordinary Cash Dividend and Gross Final Distribution",
    body_text="Gross final dividend of 215.0 cents."
)
check("Classifies Dividend Declarations correctly", c4["category"] == ControlledEventType.DIVIDEND_DECLARATIONS_AND_CHANGES.value)

c5 = SENSClassificationService.classify_announcement(
    headline="Cautionary Announcement Regarding Restructuring of Fintech Operations"
)
check("Classifies Cautionary announcements correctly", c5["category"] == ControlledEventType.CAUTIONARY_ANNOUNCEMENTS.value)

c6 = SENSClassificationService.classify_announcement(
    headline="Unrelated Miscellaneous Notice",
    body_text="No specific financial or corporate trigger."
)
check("Assigns provisional unclassified fallback with lower confidence", c6["category"] == ControlledEventType.OTHER_OR_UNCLASSIFIED.value and c6["confidence"] <= 0.50)

c7 = SENSClassificationService.classify_announcement(
    headline="QUILTER PLC (QLT) - Transactions in own shares",
    body_text="Quilter plc announces that it purchased 450,000 ordinary shares on the London Stock Exchange and JSE.",
    ticker="QLT"
)
check("LLM classifies 'Transactions in own shares' as Share buybacks", c7["category"] == ControlledEventType.SHARE_BUYBACKS.value)
check("Classification returns provenance and rationale", bool(c7.get("provenance")) and bool(c7.get("rationale")))

c8 = SENSClassificationService.classify_announcement(
    headline="Listing Of Additional Satrix 40 (JSE)",
    body_text="The JSE Limited has granted a listing to Satrix Managers for additional Satrix 40 ETF securities.",
    ticker="JSE"
)
check("LLM classifies routine ETF unit issuance under Listing notices and non-price-sensitive",
      c8["category"] == ControlledEventType.LISTING_SUSPENSION_TERMINATION.value and c8["price_sensitive"] is False)


# ==============================================================================
# 3. IDEMPOTENT INGESTION & DEDUPLICATION
# ==============================================================================
print("\n--- 3. IDEMPOTENT INGESTION & DEDUPLICATION ---")

ingestor = SENSIngestionService(graph)
seed1 = ingestor.seed_canonical_graph()
check("Seed canonical graph execution succeeds", seed1["status"] == "SUCCESS")
check("Ingests 10 core JSE categories", seed1["categories_ingested"] >= 10)
check("Ingests 10+ blue-chip companies", seed1["companies_ingested"] >= 10)
check("Ingests SENS announcements", seed1["announcements_ingested"] >= 10)
check("Ingests verified ETF holdings", seed1["etf_holdings_ingested"] >= 10)

# Re-run seed immediately to test idempotence (no duplicates)
seed2 = ingestor.seed_canonical_graph()
status_after = ingestor.get_status()
check("Repeat seed is idempotent and does not create duplicate categories", status_after["total_categories"] == seed1["categories_ingested"])
check("Repeat seed does not duplicate companies", status_after["total_companies"] == seed1["companies_ingested"])
check("Data freshness tracking is active", status_after["freshness_seconds"] is not None and status_after["freshness_seconds"] >= 0)


# ==============================================================================
# 4. GRAPH CYPHER QUERIES (Prompt §10: A to H)
# ==============================================================================
print("\n--- 4. GRAPH CYPHER QUERIES (A to H) ---")

# Query A: Categories & Companies
categories = graph.get_categories()
check("Returns all JSE Categories", len(categories) >= 10)
tech_cat = next((c for c in categories if c["code"] == "JSE-TECH"), None)
check("Technology category has tracked companies", tech_cat is not None and tech_cat["company_count"] >= 1)

tech_companies = graph.get_category_companies("JSE-TECH")
check("Returns companies belonging to JSE-TECH", any(c["ticker"] == "NPN" for c in tech_companies))
npn_comp = next(c for c in tech_companies if c["ticker"] == "NPN")
check("Company has associated Security JSE:NPN", any(s["key"] == "JSE:NPN" for s in npn_comp.get("securities", [])))

# Query B: Announcements by Category & Filtering
cat_anns = graph.get_announcements_by_category("JSE-TECH")
check("Announcements by category returns Naspers results", len(cat_anns) >= 1 and any(a["company_ticker"] == "NPN" for a in cat_anns))

p_items, p_total = graph.get_announcements_paginated(page=1, limit=5, price_sensitive_only=True)
check("Filter by price-sensitive only works", p_total > 0 and all(a["price_sensitive"] for a in p_items))

search_items, search_total = graph.get_announcements_paginated(search_query="Capitec")
check("Keyword search finds matching announcements across headline, body, and company",
      search_total >= 1 and any("Capitec" in (a.get("company_name", "") + a.get("body_text", "") + a.get("headline", "")) for a in search_items))

# Query C: Company Timeline
timeline = graph.get_company_timeline("FSR")
check("Company timeline returns chronological FirstRand announcements", len(timeline) >= 1 and any("Dividend" in a["headline"] for a in timeline))

# Query D: Event Distribution Analytics
dist = graph.get_event_distribution()
check("Event distribution aggregates total announcements", dist["total_announcements"] >= 10)
check("Event distribution breaks down by event type", len(dist["by_event_type"]) >= 5)
check("Event distribution tracks price-sensitive split", "price_sensitive" in dist["by_price_sensitivity"])

# Query E: ETF Exposure Look-Through
exposure_svc = ETFExposureService(graph)
exp_data = exposure_svc.calculate_announcement_etf_exposure("SENS-2026-NPN-001")
check("Announcement exposure resolves affected company", exp_data["company_ticker"] == "NPN")
check("Identifies STX40 holding Naspers", any(e["etf_ticker"] == "STX40" for e in exp_data["etf_exposures"]))
stx40_exp = next(e for e in exp_data["etf_exposures"] if e["etf_ticker"] == "STX40")
check("Accurately reflects verified database STX40 holding weight", stx40_exp["holding_weight_pct"] > 0)
expected_contrib = round(stx40_exp["holding_weight_pct"] * 5.0 / 100.0, 3)
check(f"Calculates hypothetical scenario contribution ({stx40_exp['holding_weight_pct']}% * +5% = +{expected_contrib}%)",
      any(s["assumed_security_return_pct"] == 5.0 and s["estimated_portfolio_contribution_pct"] == expected_contrib for s in exp_data["scenario_models"]))

# Honest handling of unavailable data
unavail = exposure_svc.calculate_announcement_etf_exposure("NON-EXISTENT-ID")
check("Returns clear unavailable state for missing announcement", unavail["available"] is False)

# Query: Graph Overview
graph_data = graph.get_graph_overview()
check("Graph overview returns nodes array", len(graph_data["nodes"]) >= 20)
check("Graph overview returns links array", len(graph_data["links"]) >= 20)
check("Graph overview includes category, company, security, ETF, and SENS nodes",
      any(n["type"] == "category" for n in graph_data["nodes"]) and
      any(n["type"] == "company" for n in graph_data["nodes"]) and
      any(n["type"] == "security" for n in graph_data["nodes"]) and
      any(n["type"] == "etf" for n in graph_data["nodes"]) and
      any(n["type"] == "sens" for n in graph_data["nodes"]))

node_by_id = {n["id"]: n for n in graph_data["nodes"]}
check("Graph overview has zero dangling or self-loop links",
      all(l["source"] in node_by_id and l["target"] in node_by_id and l["source"] != l["target"]
          for l in graph_data["links"]))
check("Every HOLDS link connects ETF -> Security (canonical schema)",
      any(l["type"] == "HOLDS" for l in graph_data["links"]) and
      all(node_by_id[l["source"]]["type"] == "etf" and node_by_id[l["target"]]["type"] == "security"
          for l in graph_data["links"] if l["type"] == "HOLDS"))
check("Every HAS_SECURITY link connects Company -> Security",
      any(l["type"] == "HAS_SECURITY" for l in graph_data["links"]) and
      all(node_by_id[l["source"]]["type"] == "company" and node_by_id[l["target"]]["type"] == "security"
          for l in graph_data["links"] if l["type"] == "HAS_SECURITY"))
check("Every BELONGS_TO link connects Company -> Category",
      any(l["type"] == "BELONGS_TO" for l in graph_data["links"]) and
      all(node_by_id[l["source"]]["type"] == "company" and node_by_id[l["target"]]["type"] == "category"
          for l in graph_data["links"] if l["type"] == "BELONGS_TO"))
check("Every PUBLISHED link connects Company or ETF -> SENSAnnouncement",
      any(l["type"] == "PUBLISHED" for l in graph_data["links"]) and
      all(node_by_id[l["source"]]["type"] in ("company", "etf") and node_by_id[l["target"]]["type"] == "sens"
          for l in graph_data["links"] if l["type"] == "PUBLISHED"))
check("Offshore Security labels preserve canonical exchange prefix (no false .JSE suffix)",
      all(not n["label"].endswith(".JSE")
          for n in graph_data["nodes"]
          if n["type"] == "security" and not n["id"].startswith("JSE:")))


# ==============================================================================
# 5. FASTAPI REST API CONTRACT ENDPOINTS (TESTCLIENT)
# ==============================================================================
print("\n--- 5. FASTAPI REST API CONTRACT ENDPOINTS ---")

r_health = client.get("/api/sens/health")
check("GET /api/sens/health returns 200 OK", r_health.status_code == 200 and r_health.json()["status"] == "HEALTHY")

r_cats = client.get("/api/sens/categories")
check("GET /api/sens/categories returns list of categories", r_cats.status_code == 200 and len(r_cats.json()) >= 10)

r_cat_comps = client.get("/api/sens/categories/JSE-FIN/companies")
check("GET /api/sens/categories/{code}/companies returns banks", r_cat_comps.status_code == 200 and any(c["ticker"] == "FSR" for c in r_cat_comps.json()))

r_anns = client.get("/api/sens/announcements?limit=5")
check("GET /api/sens/announcements returns paginated response", r_anns.status_code == 200 and r_anns.json()["total"] >= 10)

r_ann_detail = client.get("/api/sens/announcements/SENS-2026-NPN-001")
check("GET /api/sens/announcements/{id} returns details and provenance",
      r_ann_detail.status_code == 200 and
      r_ann_detail.json()["headline"].startswith("Audited") and
      bool(r_ann_detail.json().get("classification_provenance")) and
      bool(r_ann_detail.json().get("classification_rationale")))

r_ann_exp = client.get("/api/sens/announcements/SENS-2026-NPN-001/etf-exposure")
check("GET /api/sens/announcements/{id}/etf-exposure returns ETF look-through list", r_ann_exp.status_code == 200 and r_ann_exp.json()["available"] is True)

r_comp_exp = client.get("/api/sens/companies/GFI/etf-exposure")
check("GET /api/sens/companies/{ticker}/etf-exposure returns Gold Fields ETF holdings (STX40 & STXRES)",
      r_comp_exp.status_code == 200 and len(r_comp_exp.json()["etf_exposures"]) >= 2)

r_etf_anns = client.get("/api/sens/etfs/STX40/announcements")
check("GET /api/sens/etfs/{ticker}/announcements returns announcements for STX40 constituents",
      r_etf_anns.status_code == 200 and r_etf_anns.json()["total_announcements"] > 0)

r_dist = client.get("/api/sens/analytics/event-distribution")
check("GET /api/sens/analytics/event-distribution returns distribution breakdown", r_dist.status_code == 200 and len(r_dist.json()["by_event_type"]) > 0)

r_graph = client.get("/api/sens/analytics/graph-overview")
check("GET /api/sens/analytics/graph-overview returns graph dataset", r_graph.status_code == 200 and len(r_graph.json()["nodes"]) > 0)

r_status = client.get("/api/sens/ingestion/status")
check("GET /api/sens/ingestion/status returns pipeline metrics", r_status.status_code == 200 and r_status.json()["status"] == "IDLE")

# Test ingestion admin security
r_admin_unauth = client.post("/api/sens/ingestion/run", json={"admin_token": "wrong_key"})
check("POST /api/sens/ingestion/run rejects invalid token with 403 Forbidden", r_admin_unauth.status_code == 403)

r_admin_auth = client.post("/api/sens/ingestion/run", json={"admin_token": "jse_admin_secret_token_2026"})
check("POST /api/sens/ingestion/run succeeds with valid admin token", r_admin_auth.status_code == 200 and r_admin_auth.json()["status"] == "SUCCESS")


# ==============================================================================
# 6. GRAPHRAG (KNOWLEDGE GRAPH AUGMENTED RETRIEVAL) ENGINE & ENDPOINTS
# ==============================================================================
print("\n--- 6. GRAPHRAG (KNOWLEDGE GRAPH AUGMENTED RETRIEVAL) ENGINE & ENDPOINTS ---")

from sens_graph.graphrag_service import GraphRAGService

rag_service = GraphRAGService(graph)

# Direct Subgraph Retrieval
subgraph = rag_service.retrieve_announcement_subgraph("SENS-2026-NPN-001")
check("GraphRAG retrieves 2-3 hop announcement subgraph",
      subgraph is not None and
      subgraph["target_announcement"]["headline"].startswith("Audited") and
      subgraph["issuer"]["ticker"] == "NPN" and
      len(subgraph["etf_lookthrough"]) > 0)

# Deep Multi-Hop Announcement Explanation
explanation = rag_service.explain_announcement_with_graph("SENS-2026-NPN-001")
check("GraphRAG synthesizes structured multi-hop announcement briefing",
      explanation.get("available") is True and
      "Regulatory & Materiality Analysis" in explanation.get("graphrag_insight", "") and
      "Portfolio & ETF Look-Through Impact" in explanation.get("graphrag_insight", ""))

# Portfolio Subgraph & Executive Alerts
port_summary = rag_service.generate_portfolio_alerts_summary(["STX40", "GFI"])
check("GraphRAG generates portfolio look-through alert briefing",
      port_summary.get("available") is True and
      port_summary.get("total_announcements", 0) > 0 and
      "graphrag_briefing" in port_summary)

# Free-form Question Answering
qa_res = rag_service.query_graphrag("What financial results were released for Naspers?")
check("GraphRAG answers natural-language queries with grounded graph facts",
      qa_res.get("matched_count", 0) > 0 and
      "NPN" in qa_res.get("entities", []) and
      len(qa_res.get("answer", "")) > 10)

# REST Endpoint: GET /api/sens/graphrag/announcement/{id}
r_rag_ann = client.get("/api/sens/graphrag/announcement/SENS-2026-NPN-001")
check("GET /api/sens/graphrag/announcement/{id} returns 200 OK with briefing",
      r_rag_ann.status_code == 200 and
      r_rag_ann.json()["available"] is True and
      "graphrag_insight" in r_rag_ann.json())

# REST Endpoint: GET /api/sens/graphrag/subgraph/announcement/{id}
r_rag_sub = client.get("/api/sens/graphrag/subgraph/announcement/SENS-2026-NPN-001")
check("GET /api/sens/graphrag/subgraph/announcement/{id} returns 200 with raw subgraph",
      r_rag_sub.status_code == 200 and
      "target_announcement" in r_rag_sub.json() and
      "etf_lookthrough" in r_rag_sub.json())

# REST Endpoint: POST /api/sens/graphrag/portfolio-summary
r_rag_port = client.post("/api/sens/graphrag/portfolio-summary", json={"tickers": ["STX40", "GFI"]})
check("POST /api/sens/graphrag/portfolio-summary returns 200 with look-through analysis",
      r_rag_port.status_code == 200 and
      r_rag_port.json()["available"] is True and
      r_rag_port.json()["exposed_companies_count"] > 0)

# REST Endpoint: POST /api/sens/graphrag/query
r_rag_qa = client.post("/api/sens/graphrag/query", json={"query": "trading statement gold fields", "focus_ticker": "GFI"})
check("POST /api/sens/graphrag/query returns 200 with graph-grounded response",
      r_rag_qa.status_code == 200 and
      "answer" in r_rag_qa.json() and
      "subgraph" in r_rag_qa.json())


# ==============================================================================
# SUMMARY
# ==============================================================================
print("\n" + "=" * 80)
print(f"  TEST RESULTS: {passed} PASSED, {failed} FAILED")
print("=" * 80 + "\n")

if failed > 0:
    sys.exit(1)
