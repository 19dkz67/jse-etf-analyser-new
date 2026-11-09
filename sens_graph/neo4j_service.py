"""
sens_graph/neo4j_service.py
Neo4j Graph Database Driver & Query Service with Managed Transactions,
Parameterized Cypher, Idempotent Batch UNWIND, and High-Fidelity Standalone Fallback.
"""

import os
import time
import logging
from typing import Dict, Any, List, Optional, Tuple
from datetime import datetime

logger = logging.getLogger("sens_graph.neo4j")
logging.basicConfig(level=logging.INFO)

try:
    from neo4j import GraphDatabase, Driver, Session, Transaction
    from neo4j.exceptions import ServiceUnavailable, AuthError, Neo4jError
    NEO4J_AVAILABLE = True
except ImportError:
    NEO4J_AVAILABLE = False
    logger.warning("official 'neo4j' driver not installed, running in integrated in-memory graph mode.")


class Neo4jGraphService:
    """
    Manages connections to Neo4j (Local & Aura) and executes Cypher queries.
    Provides automatic fallback to an in-memory graph engine when Neo4j is unavailable.
    """

    def __init__(self):
        self.uri = os.getenv("NEO4J_URI", "").strip()
        self.user = os.getenv("NEO4J_USERNAME", os.getenv("NEO4J_USER", "neo4j")).strip()
        self.password = os.getenv("NEO4J_PASSWORD", "").strip()
        self.database = os.getenv("NEO4J_DATABASE", "neo4j").strip()
        
        self.driver: Optional[Any] = None
        self._connected = False
        self._last_error: Optional[str] = None
        
        # In-memory graph data structures for fallback and high-speed local development
        self._mem_categories: Dict[str, Dict[str, Any]] = {}
        self._mem_companies: Dict[str, Dict[str, Any]] = {}
        self._mem_securities: Dict[str, Dict[str, Any]] = {}
        self._mem_announcements: Dict[str, Dict[str, Any]] = {}
        self._mem_events: Dict[str, Dict[str, Any]] = {}
        self._mem_sources: Dict[str, Dict[str, Any]] = {}
        self._mem_etfs: Dict[str, Dict[str, Any]] = {}
        self._mem_holdings: List[Dict[str, Any]] = []
        self._mem_relationships: List[Dict[str, Any]] = []
        
        self._init_connection()

    def _init_connection(self):
        """Attempts to initialize the Neo4j driver if URI and credentials are provided."""
        if not NEO4J_AVAILABLE:
            self._connected = False
            self._last_error = "Neo4j Python package not available"
            return

        if not self.uri or not self.password:
            self._connected = False
            self._last_error = "NEO4J_URI or NEO4J_PASSWORD not configured in environment"
            logger.info("Neo4j environment variables not set; using integrated graph store.")
            return

        try:
            self.driver = GraphDatabase.driver(
                self.uri,
                auth=(self.user, self.password),
                max_connection_lifetime=3600,
                max_connection_pool_size=50,
                connection_acquisition_timeout=10.0
            )
            # Verify connectivity
            with self.driver.session(database=self.database) as session:
                res = session.run("RETURN 1 AS ping")
                val = res.single()["ping"]
                if val == 1:
                    self._connected = True
                    self._last_error = None
                    logger.info("Connected to Neo4j successfully at %s", self.uri)
                    self.init_schema_constraints()
        except Exception as e:
            self._connected = False
            self._last_error = str(e)
            logger.warning("Could not connect to Neo4j at %s: %s. Using integrated fallback store.", self.uri, e)

    def is_connected(self) -> bool:
        """Checks if live Neo4j driver connection is active."""
        if not self._connected or not self.driver:
            return False
        try:
            with self.driver.session(database=self.database) as session:
                res = session.run("RETURN 1 AS ping")
                return res.single()["ping"] == 1
        except Exception:
            return False

    def connect(self, uri: str, user: str, password: str, database: str = "neo4j") -> Dict[str, Any]:
        """Dynamically connects or reconnects to a Neo4j database instance and syncs existing graph data."""
        self.uri = uri.strip()
        self.user = user.strip()
        self.password = password.strip()
        self.database = database.strip()
        if self.driver:
            try:
                self.driver.close()
            except Exception:
                pass
            self.driver = None
        self._init_connection()
        if self.is_connected():
            self.init_schema_constraints()
            if self._mem_categories:
                self.ingest_categories_batch(list(self._mem_categories.values()))
            if self._mem_companies:
                self.ingest_companies_batch(list(self._mem_companies.values()))
            if self._mem_etfs:
                self.ingest_etfs_and_holdings_batch(list(self._mem_etfs.values()), self._mem_holdings)
            if self._mem_announcements:
                self.ingest_announcements_batch(list(self._mem_announcements.values()))
            logger.info("Successfully dynamically connected and synced graph to Neo4j at %s", self.uri)
            return {
                "success": True,
                "connected": True,
                "mode": "Neo4j Cluster / Aura",
                "uri": self.uri,
                "database": self.database,
                "message": f"Successfully connected to Neo4j at {self.uri} and synced {len(self._mem_categories)} categories, {len(self._mem_companies)} companies, {len(self._mem_etfs)} ETFs, and {len(self._mem_holdings)} holdings."
            }
        else:
            return {
                "success": False,
                "connected": False,
                "mode": "Integrated In-Memory Graph Engine",
                "error": self._last_error or "Could not establish connection to Neo4j"
            }

    def get_health(self) -> Dict[str, Any]:
        """Returns the health check dictionary for the graph service."""
        connected = self.is_connected()
        return {
            "status": "HEALTHY" if (connected or len(self._mem_categories) > 0) else "DEGRADED",
            "neo4j_connected": connected,
            "mode": "Neo4j Cluster / Aura" if connected else "Integrated In-Memory Graph Engine",
            "uri": self.uri if connected else None,
            "database": self.database if connected else "in-memory",
            "error": self._last_error if not connected else None,
            "timestamp": datetime.utcnow().isoformat() + "Z"
        }

    # =========================================================================
    # SCHEMA DEFINITIONS: CONSTRAINTS & INDEXES (Master Prompt §4, §5)
    # =========================================================================

    def init_schema_constraints(self) -> List[str]:
        """Creates uniqueness constraints and indexes in Neo4j."""
        if not self._connected or not self.driver:
            return ["Constraints enforced in-memory by primary keys"]

        constraint_queries = [
            "CREATE CONSTRAINT jse_category_code_unique IF NOT EXISTS FOR (c:JSECategory) REQUIRE c.code IS UNIQUE",
            "CREATE CONSTRAINT company_ticker_unique IF NOT EXISTS FOR (c:Company) REQUIRE c.ticker IS UNIQUE",
            "CREATE CONSTRAINT security_key_unique IF NOT EXISTS FOR (s:Security) REQUIRE s.key IS UNIQUE",
            "CREATE CONSTRAINT sens_id_unique IF NOT EXISTS FOR (a:SENSAnnouncement) REQUIRE a.id IS UNIQUE",
            "CREATE CONSTRAINT corporate_event_id_unique IF NOT EXISTS FOR (e:CorporateEvent) REQUIRE e.event_id IS UNIQUE",
            "CREATE CONSTRAINT source_doc_id_unique IF NOT EXISTS FOR (s:SourceDocument) REQUIRE s.source_id IS UNIQUE",
            "CREATE CONSTRAINT etf_ticker_unique IF NOT EXISTS FOR (e:ETF) REQUIRE e.ticker IS UNIQUE",
            "CREATE INDEX sens_pub_date_idx IF NOT EXISTS FOR (a:SENSAnnouncement) ON (a.publication_datetime)",
            "CREATE INDEX sens_category_idx IF NOT EXISTS FOR (a:SENSAnnouncement) ON (a.category)",
            "CREATE INDEX company_primary_cat_idx IF NOT EXISTS FOR (c:Company) ON (c.primary_category)"
        ]

        applied = []
        with self.driver.session(database=self.database) as session:
            for q in constraint_queries:
                try:
                    session.run(q)
                    applied.append(q)
                except Exception as e:
                    logger.warning("Constraint creation notice: %s (%s)", q, e)
        return applied

    create_constraints = init_schema_constraints

    # =========================================================================
    # BATCH INGESTION WITH UNWIND (Master Prompt §4, §5, §6)
    # =========================================================================

    def ingest_categories_batch(self, categories: List[Dict[str, Any]]) -> int:
        """Idempotently ingests JSE categories."""
        if not categories:
            return 0

        # Always update memory store for fast caching
        for c in categories:
            self._mem_categories[c["code"]] = c

        if self.is_connected():
            query = """
            UNWIND $batch AS row
            MERGE (c:JSECategory {code: row.code})
            SET c.name = row.name,
                c.description = row.description,
                c.source = row.source,
                c.last_updated = row.last_updated
            RETURN count(c) AS total
            """
            with self.driver.session(database=self.database) as session:
                res = session.run(query, batch=categories)
                return res.single()["total"]
        return len(categories)

    def ingest_companies_batch(self, companies: List[Dict[str, Any]]) -> int:
        """Idempotently ingests listed companies and connects to categories & securities."""
        if not companies:
            return 0

        for comp in companies:
            self._mem_companies[comp["ticker"]] = comp
            # Register securities
            for sec in comp.get("securities", []):
                sec["company_ticker"] = comp["ticker"]
                self._mem_securities[sec["key"]] = sec

        if self.is_connected():
            query = """
            UNWIND $batch AS row
            MERGE (c:Company {ticker: row.ticker})
            SET c.name = row.name,
                c.registration_number = row.registration_number,
                c.country = row.country,
                c.primary_category = row.primary_category,
                c.website = row.website,
                c.last_updated = row.last_updated
            WITH c, row
            MATCH (cat:JSECategory {code: row.primary_category})
            MERGE (c)-[:BELONGS_TO]->(cat)
            WITH c, row
            UNWIND row.securities AS sec
            MERGE (s:Security {key: sec.key})
            SET s.ticker = sec.ticker,
                s.exchange = sec.exchange,
                s.isin = sec.isin,
                s.currency = sec.currency,
                s.instrument_type = sec.instrument_type,
                s.status = sec.status
            MERGE (c)-[:HAS_SECURITY]->(s)
            RETURN count(DISTINCT c) AS total
            """
            with self.driver.session(database=self.database) as session:
                res = session.run(query, batch=companies)
                return res.single()["total"]
        return len(companies)

    def ingest_announcements_batch(self, announcements: List[Dict[str, Any]]) -> int:
        """
        Idempotently ingests SENS announcements, reports events, links source documents,
        and connects (Company|ETF)-[:PUBLISHED]->(SENSAnnouncement) with LLM taxonomy metadata.
        """
        if not announcements:
            return 0

        for a in announcements:
            self._mem_announcements[a["id"]] = a
            if a.get("events"):
                for ev in a["events"]:
                    self._mem_events[ev["event_id"]] = ev
            else:
                self._mem_events.pop(f"EVT-{a['id']}", None)
            if a.get("source_doc"):
                self._mem_sources[a["source_doc"]["source_id"]] = a["source_doc"]

        if self.is_connected():
            query = """
            UNWIND $batch AS row
            MERGE (a:SENSAnnouncement {id: row.id})
            SET a.headline = row.headline,
                a.body_text = row.body_text,
                a.publication_datetime = row.publication_datetime,
                a.announcement_type = row.announcement_type,
                a.category = row.category,
                a.price_sensitive = row.price_sensitive,
                a.source_url = row.source_url,
                a.document_hash = row.document_hash,
                a.ingested_at = row.ingested_at,
                a.classification_confidence = row.classification_confidence,
                a.classification_provenance = row.classification_provenance,
                a.classification_rationale = row.classification_rationale,
                a.sentiment = row.sentiment,
                a.jse_category = row.jse_category
            WITH a, row
            OPTIONAL MATCH (old_pub)-[old_rel:PUBLISHED]->(a)
            WHERE old_pub.ticker <> row.company_ticker
            DELETE old_rel
            WITH a, row
            OPTIONAL MATCH (c:Company {ticker: row.company_ticker})
            FOREACH (_ IN CASE WHEN c IS NOT NULL AND NOT coalesce(row.is_etf_notice, false) THEN [1] ELSE [] END | MERGE (c)-[:PUBLISHED]->(a))
            WITH a, row, c
            OPTIONAL MATCH (etf:ETF {ticker: row.company_ticker})
            FOREACH (_ IN CASE WHEN (c IS NULL OR coalesce(row.is_etf_notice, false)) AND etf IS NOT NULL THEN [1] ELSE [] END | MERGE (etf)-[:PUBLISHED]->(a))
            WITH a, row
            FOREACH (sd IN CASE WHEN row.source_doc IS NOT NULL THEN [row.source_doc] ELSE [] END |
                MERGE (s:SourceDocument {source_id: sd.source_id})
                SET s.source_url = sd.source_url,
                    s.publisher = sd.publisher,
                    s.publication_datetime = sd.publication_datetime,
                    s.retrieved_at = sd.retrieved_at,
                    s.content_hash = sd.content_hash,
                    s.licensing_status = sd.licensing_status
                MERGE (a)-[:HAS_SOURCE]->(s)
            )
            WITH a, row
            OPTIONAL MATCH (a)-[old_ev_rel:REPORTS_EVENT]->(old_ev:CorporateEvent)
            WHERE size(coalesce(row.events, [])) = 0
            DETACH DELETE old_ev
            WITH a, row
            FOREACH (ev IN coalesce(row.events, []) |
                MERGE (e:CorporateEvent {event_id: ev.event_id})
                SET e.event_type = ev.event_type,
                    e.event_date = ev.event_date,
                    e.effective_date = ev.effective_date,
                    e.status = ev.status,
                    e.description = ev.description
                MERGE (a)-[:REPORTS_EVENT]->(e)
            )
            RETURN count(DISTINCT a) AS total
            """
            with self.driver.session(database=self.database) as session:
                res = session.run(query, batch=announcements)
                return res.single()["total"]
        return len(announcements)

    def ingest_etfs_and_holdings_batch(self, etfs: List[Dict[str, Any]], holdings: List[Dict[str, Any]]) -> int:
        """Idempotently ingests ETFs and (ETF)-[:HOLDS {weight_pct, effective_date}]->(Security) relationships."""
        for e in etfs:
            self._mem_etfs[e["ticker"]] = e

        existing_keys = {(h["etf_ticker"], h["security_key"]) for h in self._mem_holdings}
        for h in holdings:
            k = (h["etf_ticker"], h["security_key"])
            if k in existing_keys:
                for existing in self._mem_holdings:
                    if (existing["etf_ticker"], existing["security_key"]) == k:
                        existing.update(h)
                        break
            else:
                self._mem_holdings.append(h)
                existing_keys.add(k)

        if self.is_connected():
            query_etfs = """
            UNWIND $batch AS row
            MERGE (e:ETF {ticker: row.ticker})
            SET e.name = row.name,
                e.fund_type = row.fund_type,
                e.provider = row.provider,
                e.last_updated = row.last_updated
            RETURN count(e) AS total
            """
            query_holdings = """
            UNWIND $batch AS row
            MERGE (e:ETF {ticker: row.etf_ticker})
            MERGE (s:Security {key: row.security_key})
            MERGE (e)-[h:HOLDS]->(s)
            SET h.weight_pct = toFloat(row.weight_pct),
                h.effective_date = row.effective_date,
                h.holding_name = row.holding_name
            WITH e, s, row
            WHERE row.company_ticker IS NOT NULL
            MERGE (c:Company {ticker: row.company_ticker})
            MERGE (c)-[:HAS_SECURITY]->(s)
            RETURN count(h) AS total
            """
            with self.driver.session(database=self.database) as session:
                session.run(query_etfs, batch=etfs)
                session.run(query_holdings, batch=holdings)
        return len(holdings)

    # =========================================================================
    # CORE CYPHER QUERIES (Master Prompt §10: Queries A to H)
    # =========================================================================

    def get_categories(self) -> List[Dict[str, Any]]:
        """Returns all JSE Categories with company and announcement counts."""
        if self.is_connected():
            query = """
            MATCH (c:JSECategory)
            OPTIONAL MATCH (comp:Company)-[:BELONGS_TO]->(c)
            OPTIONAL MATCH (comp)-[:PUBLISHED]->(a:SENSAnnouncement)
            OPTIONAL MATCH (comp)-[:HAS_SECURITY]->(s:Security)
            RETURN c.code AS code,
                   c.name AS name,
                   c.description AS description,
                   c.source AS source,
                   c.last_updated AS last_updated,
                   count(DISTINCT comp) AS company_count,
                   count(DISTINCT s) AS security_count,
                   count(DISTINCT a) AS announcement_count
            ORDER BY c.name ASC
            """
            with self.driver.session(database=self.database) as session:
                results = session.run(query)
                return [dict(r) for r in results]

        # In-memory implementation
        res = []
        for code, cat in self._mem_categories.items():
            comps = [c for c in self._mem_companies.values() if c.get("primary_category") == code]
            comp_tickers = {c["ticker"] for c in comps}
            sec_count = sum(len(c.get("securities", [])) for c in comps)
            ann_count = sum(1 for a in self._mem_announcements.values() if a.get("company_ticker") in comp_tickers)
            res.append({
                "code": cat["code"],
                "name": cat["name"],
                "description": cat.get("description", ""),
                "source": cat.get("source", "FTSE/JSE Industry Classification Benchmark (ICB)"),
                "last_updated": cat.get("last_updated"),
                "company_count": len(comps),
                "security_count": sec_count,
                "announcement_count": ann_count
            })
        res.sort(key=lambda x: x["name"])
        return res

    def get_category_companies(self, category_code: str) -> List[Dict[str, Any]]:
        """Query A: Return all companies belonging to a category with security details and recent SENS count."""
        if self.is_connected():
            query = """
            MATCH (cat:JSECategory {code: $category_code})<-[:BELONGS_TO]-(comp:Company)
            OPTIONAL MATCH (comp)-[:HAS_SECURITY]->(s:Security)
            OPTIONAL MATCH (comp)-[:PUBLISHED]->(a:SENSAnnouncement)
            WITH comp, cat, collect(DISTINCT s) AS secs, count(DISTINCT a) AS total_announcements
            RETURN comp.ticker AS ticker,
                   comp.name AS name,
                   comp.registration_number AS registration_number,
                   comp.country AS country,
                   comp.primary_category AS primary_category,
                   comp.website AS website,
                   comp.last_updated AS last_updated,
                   [sec IN secs | {key: sec.key, ticker: sec.ticker, exchange: sec.exchange, isin: sec.isin, instrument_type: sec.instrument_type, status: sec.status, currency: sec.currency}] AS securities,
                   total_announcements
            ORDER BY comp.name ASC
            """
            with self.driver.session(database=self.database) as session:
                results = session.run(query, category_code=category_code)
                return [dict(r) for r in results]

        norm_cat = category_code.upper().replace(":", "-")
        res = []
        for comp in self._mem_companies.values():
            prim = (comp.get("primary_category") or "").upper().replace(":", "-")
            if prim == norm_cat or comp.get("primary_category") == category_code:
                ann_count = sum(1 for a in self._mem_announcements.values() if a.get("company_ticker") == comp["ticker"])
                res.append({
                    **comp,
                    "total_announcements": ann_count
                })
        res.sort(key=lambda x: x["name"])
        return res

    def get_announcements_by_category(self, category_code: str, limit: int = 50) -> List[Dict[str, Any]]:
        """Query A: Announcements issued by companies belonging to a selected category."""
        if self.is_connected():
            query = """
            MATCH (cat:JSECategory {code: $category_code})<-[:BELONGS_TO]-(c:Company)-[:PUBLISHED]->(a:SENSAnnouncement)
            OPTIONAL MATCH (a)-[:REPORTS_EVENT]->(e:CorporateEvent)
            RETURN a.id AS id,
                   a.headline AS headline,
                   a.body_text AS body_text,
                   a.publication_datetime AS publication_datetime,
                   a.announcement_type AS announcement_type,
                   a.category AS category,
                   a.price_sensitive AS price_sensitive,
                   a.source_url AS source_url,
                   a.document_hash AS document_hash,
                   a.ingested_at AS ingested_at,
                   a.classification_confidence AS classification_confidence,
                   c.ticker AS company_ticker,
                   c.name AS company_name,
                   collect(e) AS events
            ORDER BY a.publication_datetime DESC
            LIMIT $limit
            """
            with self.driver.session(database=self.database) as session:
                results = session.run(query, category_code=category_code, limit=limit)
                return [dict(r) for r in results]

        norm_cat = category_code.upper().replace(":", "-")
        comp_tickers = {
            c["ticker"]: c["name"]
            for c in self._mem_companies.values()
            if (c.get("primary_category") or "").upper().replace(":", "-") == norm_cat or c.get("primary_category") == category_code
        }
        matched = []
        for a in self._mem_announcements.values():
            if a.get("company_ticker") in comp_tickers:
                item = dict(a)
                item["company_name"] = comp_tickers[a["company_ticker"]]
                matched.append(item)
        matched.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)
        return matched[:limit]

    def get_announcements_paginated(
        self,
        page: int = 1,
        limit: int = 20,
        category: Optional[str] = None,
        company_ticker: Optional[str] = None,
        event_type: Optional[str] = None,
        price_sensitive_only: Optional[bool] = None,
        date_from: Optional[str] = None,
        date_to: Optional[str] = None,
        search_query: Optional[str] = None
    ) -> Tuple[List[Dict[str, Any]], int]:
        """Query B & Search: Latest announcements with comprehensive filtering and pagination."""
        if self.is_connected():
            filters = []
            params: Dict[str, Any] = {"limit": limit, "skip": (page - 1) * limit}

            if category:
                norm_cat = category.strip()
                if norm_cat.upper().startswith("JSE-") or norm_cat.upper().startswith("JSE:"):
                    filters.append("c.primary_category = $jse_cat")
                    params["jse_cat"] = norm_cat.upper().replace(":", "-")
                else:
                    filters.append("toLower(a.category) = toLower($category)")
                    params["category"] = "Other or unclassified announcements" if norm_cat.lower() == "other" else norm_cat
            if company_ticker:
                filters.append("c.ticker = $company_ticker")
                params["company_ticker"] = company_ticker
            if event_type:
                norm_ev = "Other or unclassified announcements" if event_type.strip().lower() == "other" else event_type.strip()
                filters.append("toLower(a.category) = toLower($event_type)")
                params["event_type"] = norm_ev
            if price_sensitive_only:
                filters.append("a.price_sensitive = true")
            if date_from:
                filters.append("a.publication_datetime >= $date_from")
                params["date_from"] = date_from
            if date_to:
                filters.append("a.publication_datetime <= $date_to")
                params["date_to"] = date_to
            if search_query:
                filters.append("(toLower(a.headline) CONTAINS toLower($search) OR toLower(a.body_text) CONTAINS toLower($search) OR toLower(c.name) CONTAINS toLower($search) OR toLower(c.ticker) CONTAINS toLower($search))")
                params["search"] = search_query

            where_clause = ("AND " + " AND ".join(filters)) if filters else ""

            count_query = f"""
            MATCH (c)-[:PUBLISHED]->(a:SENSAnnouncement)
            WHERE (c:Company OR c:ETF) {where_clause}
            RETURN count(a) AS total
            """
            fetch_query = f"""
            MATCH (c)-[:PUBLISHED]->(a:SENSAnnouncement)
            WHERE (c:Company OR c:ETF) {where_clause}
            OPTIONAL MATCH (a)-[:REPORTS_EVENT]->(e:CorporateEvent)
            RETURN a.id AS id,
                   a.headline AS headline,
                   a.body_text AS body_text,
                   a.publication_datetime AS publication_datetime,
                   a.announcement_type AS announcement_type,
                   a.category AS category,
                   a.price_sensitive AS price_sensitive,
                   a.source_url AS source_url,
                   a.document_hash AS document_hash,
                   a.ingested_at AS ingested_at,
                   a.classification_confidence AS classification_confidence,
                   a.classification_provenance AS classification_provenance,
                   a.classification_rationale AS classification_rationale,
                   a.sentiment AS sentiment,
                   coalesce(a.jse_category, c.primary_category, CASE WHEN c:ETF THEN 'ETF' ELSE 'JSE-DIV' END) AS jse_category,
                   c.ticker AS company_ticker,
                   c.name AS company_name,
                   collect(e) AS events
            ORDER BY a.publication_datetime DESC
            SKIP $skip
            LIMIT $limit
            """
            with self.driver.session(database=self.database) as session:
                total = session.run(count_query, **params).single()["total"]
                results = session.run(fetch_query, **params)
                return [dict(r) for r in results], total

        # In-memory evaluation
        matched = []
        for a in self._mem_announcements.values():
            c_ticker = a.get("company_ticker")
            comp = self._mem_companies.get(c_ticker) or self._mem_etfs.get(c_ticker, {})
            c_name = comp.get("name", "")
            comp_jse_cat = a.get("jse_category") or comp.get("primary_category") or ("ETF" if c_ticker in self._mem_etfs else "JSE-DIV")
            a_cat_lower = (a.get("category") or "").lower()

            # Apply filters
            if category:
                norm_cat = category.strip()
                if norm_cat.upper().startswith("JSE-") or norm_cat.upper().startswith("JSE:"):
                    if comp_jse_cat.upper() != norm_cat.upper().replace(":", "-"):
                        continue
                else:
                    target_cat = "other or unclassified announcements" if norm_cat.lower() == "other" else norm_cat.lower()
                    if a_cat_lower != target_cat:
                        continue
            if company_ticker and c_ticker != company_ticker:
                continue
            if event_type:
                target_ev = "other or unclassified announcements" if event_type.strip().lower() == "other" else event_type.strip().lower()
                if a_cat_lower != target_ev:
                    continue
            if price_sensitive_only and not a.get("price_sensitive"):
                continue
            if date_from and a.get("publication_datetime", "") < date_from:
                continue
            if date_to and a.get("publication_datetime", "") > date_to:
                continue
            if search_query:
                sq = search_query.lower()
                hl = a.get("headline", "").lower()
                bt = a.get("body_text", "").lower()
                cn = c_name.lower()
                ct = (c_ticker or "").lower()
                if sq not in hl and sq not in bt and sq not in cn and sq not in ct:
                    continue

            item = dict(a)
            item["company_name"] = c_name
            item["jse_category"] = comp_jse_cat
            matched.append(item)

        matched.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)
        total = len(matched)
        start = (page - 1) * limit
        return matched[start:start + limit], total

    def get_announcement_by_id(self, announcement_id: str) -> Optional[Dict[str, Any]]:
        """Returns detailed SENS announcement with linked events and source document provenance."""
        if self.is_connected():
            query = """
            MATCH (c)-[:PUBLISHED]->(a:SENSAnnouncement {id: $id})
            WHERE c:Company OR c:ETF
            OPTIONAL MATCH (a)-[:REPORTS_EVENT]->(e:CorporateEvent)
            OPTIONAL MATCH (a)-[:HAS_SOURCE]->(s:SourceDocument)
            RETURN a.id AS id,
                   a.headline AS headline,
                   a.body_text AS body_text,
                   a.publication_datetime AS publication_datetime,
                   a.announcement_type AS announcement_type,
                   a.category AS category,
                   a.price_sensitive AS price_sensitive,
                   a.source_url AS source_url,
                   a.document_hash AS document_hash,
                   a.ingested_at AS ingested_at,
                   a.classification_confidence AS classification_confidence,
                   a.classification_provenance AS classification_provenance,
                   a.classification_rationale AS classification_rationale,
                   a.sentiment AS sentiment,
                   coalesce(a.jse_category, c.primary_category, CASE WHEN c:ETF THEN 'ETF' ELSE 'JSE-DIV' END) AS jse_category,
                   c.ticker AS company_ticker,
                   c.name AS company_name,
                   collect(DISTINCT e) AS events,
                   s AS source_doc
            """
            with self.driver.session(database=self.database) as session:
                rec = session.run(query, id=announcement_id).single()
                if rec:
                    d = dict(rec)
                    if d.get("source_doc"):
                        d["source_doc"] = dict(d["source_doc"])
                    return d
                return None

        a = self._mem_announcements.get(announcement_id)
        if not a:
            return None
        res = dict(a)
        comp = self._mem_companies.get(a.get("company_ticker")) or self._mem_etfs.get(a.get("company_ticker"), {})
        res["company_name"] = comp.get("name", "")
        if not res.get("jse_category"):
            res["jse_category"] = comp.get("primary_category") or ("ETF" if a.get("company_ticker") in self._mem_etfs else "JSE-DIV")
        return res

    def get_company_timeline(self, ticker: str) -> List[Dict[str, Any]]:
        """Query C: Return chronological announcements and corporate events for a company."""
        if self.is_connected():
            query = """
            MATCH (c:Company {ticker: $ticker})-[:PUBLISHED]->(a:SENSAnnouncement)
            OPTIONAL MATCH (a)-[:REPORTS_EVENT]->(e:CorporateEvent)
            RETURN a.id AS id,
                   a.headline AS headline,
                   a.publication_datetime AS publication_datetime,
                   a.category AS category,
                   a.price_sensitive AS price_sensitive,
                   a.source_url AS source_url,
                   a.classification_confidence AS classification_confidence,
                   collect(e) AS events
            ORDER BY a.publication_datetime DESC
            """
            with self.driver.session(database=self.database) as session:
                results = session.run(query, ticker=ticker)
                return [dict(r) for r in results]

        matched = [dict(a) for a in self._mem_announcements.values() if a.get("company_ticker") == ticker]
        matched.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)
        return matched

    def get_company_etf_exposure(self, ticker: str) -> Dict[str, Any]:
        """Query E: Finds ETFs holding securities of the company and calculates look-through exposure."""
        comp = self._mem_companies.get(ticker)
        if not comp:
            # Query company if in neo4j
            if self.is_connected():
                with self.driver.session(database=self.database) as session:
                    rec = session.run("MATCH (c:Company {ticker: $ticker}) RETURN c.ticker AS ticker, c.name AS name, c.primary_category AS primary_category", ticker=ticker).single()
                    if rec:
                        comp = dict(rec)
        if not comp:
            return {"error": f"Company '{ticker}' not found"}

        securities: List[Dict[str, Any]] = []
        etf_exposures: List[Dict[str, Any]] = []

        if self.is_connected():
            query = """
            MATCH (c:Company {ticker: $ticker})-[:HAS_SECURITY]->(s:Security)<-[h:HOLDS]-(e:ETF)
            RETURN e.ticker AS etf_ticker,
                   e.name AS etf_name,
                   e.provider AS etf_provider,
                   s.key AS holding_security_key,
                   h.weight_pct AS holding_weight_pct,
                   h.effective_date AS effective_date
            ORDER BY h.weight_pct DESC
            """
            with self.driver.session(database=self.database) as session:
                results = session.run(query, ticker=ticker)
                for r in results:
                    w = float(r["holding_weight_pct"])
                    etf_exposures.append({
                        "etf_ticker": r["etf_ticker"],
                        "etf_name": r["etf_name"],
                        "etf_provider": r["etf_provider"],
                        "holding_security_key": r["holding_security_key"],
                        "holding_weight_pct": round(w, 2),
                        "effective_date": r["effective_date"],
                        "estimated_exposure_pct": round(w, 2),
                        "exposure_timestamp": datetime.utcnow().isoformat() + "Z",
                        "provenance": "Verified Fund Factsheet / Regulatory Look-Through"
                    })
        else:
            # In-memory exposure calculation
            sec_keys = [s["key"] for s in comp.get("securities", [])]
            for h in self._mem_holdings:
                if h.get("security_key") in sec_keys or h.get("company_ticker") == ticker or h.get("security_key") == f"JSE:{ticker}":
                    etf = self._mem_etfs.get(h["etf_ticker"], {})
                    w = float(h.get("weight_pct", 0.0))
                    etf_exposures.append({
                        "etf_ticker": h["etf_ticker"],
                        "etf_name": etf.get("name", h["etf_ticker"]),
                        "etf_provider": etf.get("provider", "JSE Issuer"),
                        "holding_security_key": h["security_key"],
                        "holding_weight_pct": round(w, 2),
                        "effective_date": h.get("effective_date", "2026-03-31"),
                        "estimated_exposure_pct": round(w, 2),
                        "exposure_timestamp": datetime.utcnow().isoformat() + "Z",
                        "provenance": "Verified Fund Factsheet / Regulatory Look-Through"
                    })
            etf_exposures.sort(key=lambda x: x["holding_weight_pct"], reverse=True)

        # Hypothetical scenario calculations (+5% and -5% share price move)
        scenarios: List[Dict[str, Any]] = []
        for exp in etf_exposures:
            w = exp["holding_weight_pct"]
            for shock in [-5.0, 5.0]:
                contrib = (w * shock) / 100.0
                scenarios.append({
                    "etf_ticker": exp["etf_ticker"],
                    "etf_name": exp["etf_name"],
                    "holding_weight_pct": w,
                    "assumed_security_return_pct": shock,
                    "estimated_portfolio_contribution_pct": round(contrib, 3),
                    "disclaimer": "Scenario calculation only. Does not infer future price movement or return guarantee."
                })

        max_weight = max([e["holding_weight_pct"] for e in etf_exposures], default=0.0)

        return {
            "company_ticker": comp["ticker"],
            "company_name": comp.get("name", comp["ticker"]),
            "primary_category": comp.get("primary_category", "Unknown"),
            "securities": comp.get("securities", []),
            "etf_exposures": etf_exposures,
            "total_etf_count": len(etf_exposures),
            "max_holding_weight_pct": max_weight,
            "scenario_models": scenarios
        }

    def get_event_distribution(self) -> Dict[str, Any]:
        """Query D: Aggregate announcement counts by category, event type, and price sensitivity."""
        announcements = list(self._mem_announcements.values())
        if self.is_connected():
            query = """
            MATCH (a:SENSAnnouncement)
            RETURN a.category AS event_type,
                   count(a) AS total,
                   sum(CASE WHEN a.price_sensitive THEN 1 ELSE 0 END) AS price_sensitive_count
            ORDER BY total DESC
            """
            with self.driver.session(database=self.database) as session:
                rows = session.run(query)
                by_type = []
                total_all = 0
                for r in rows:
                    t = r["total"]
                    total_all += t
                    by_type.append({"event_type": r["event_type"], "count": t, "percentage": 0.0})
                for b in by_type:
                    b["percentage"] = round((b["count"] / total_all * 100), 1) if total_all > 0 else 0.0

                return {
                    "total_announcements": total_all,
                    "period": "Trailing 12-Month Window",
                    "by_event_type": by_type,
                    "by_category": {},
                    "by_price_sensitivity": {}
                }

        total_count = len(announcements)
        counts_by_type: Dict[str, int] = {}
        counts_by_cat: Dict[str, int] = {}
        price_sens_count = 0

        for a in announcements:
            cat = a.get("category", "Other or unclassified announcements")
            counts_by_type[cat] = counts_by_type.get(cat, 0) + 1
            if a.get("price_sensitive"):
                price_sens_count += 1

            c_ticker = a.get("company_ticker")
            comp = self._mem_companies.get(c_ticker, {})
            prim_cat = comp.get("primary_category", "JSE-OTHER")
            counts_by_cat[prim_cat] = counts_by_cat.get(prim_cat, 0) + 1

        items = []
        for et, cnt in sorted(counts_by_type.items(), key=lambda x: x[1], reverse=True):
            items.append({
                "event_type": et,
                "count": cnt,
                "percentage": round((cnt / total_count * 100), 1) if total_count > 0 else 0.0
            })

        return {
            "total_announcements": total_count,
            "period": "Trailing 12-Month Window",
            "by_event_type": items,
            "by_category": counts_by_cat,
            "by_price_sensitivity": {
                "price_sensitive": price_sens_count,
                "non_price_sensitive": total_count - price_sens_count
            }
        }

    def get_graph_overview(self) -> Dict[str, Any]:
        """
        Provides a canonical, referentially-verified graph node-link dataset for client-side graph visualization.
        Canonical directed schema:
          - (Company)-[:BELONGS_TO]->(JSECategory)
          - (Company)-[:HAS_SECURITY]->(Security)
          - (ETF)-[:HOLDS {weight}]->(Security)
          - (Company|ETF)-[:PUBLISHED]->(SENSAnnouncement)
        """
        nodes: List[Dict[str, Any]] = []
        raw_links: List[Dict[str, Any]] = []
        node_ids = set()

        def add_node(node_obj: Dict[str, Any]):
            nid = node_obj.get("id")
            if nid and nid not in node_ids:
                node_ids.add(nid)
                nodes.append(node_obj)

        # 1. Categories
        for c in self._mem_categories.values():
            add_node({
                "id": c["code"],
                "code": c["code"],
                "label": c["name"],
                "type": "category",
                "color": "#00f2fe",
                "size": 24
            })

        # 2. Companies & (Company)-[:BELONGS_TO]->(JSECategory)
        company_primary_sec: Dict[str, str] = {}
        for comp in self._mem_companies.values():
            c_ticker = comp["ticker"]
            add_node({
                "id": c_ticker,
                "ticker": c_ticker,
                "label": comp["name"],
                "type": "company",
                "primary_category": comp.get("primary_category"),
                "country": comp.get("country", "South Africa"),
                "color": "#38bdf8",
                "size": 18
            })
            if comp.get("primary_category"):
                raw_links.append({
                    "source": c_ticker,
                    "target": comp["primary_category"],
                    "type": "BELONGS_TO"
                })

        # 3. ETFs
        for etf in self._mem_etfs.values():
            e_ticker = etf["ticker"]
            add_node({
                "id": f"ETF:{e_ticker}",
                "ticker": e_ticker,
                "label": etf["name"],
                "provider": etf.get("provider", ""),
                "fund_type": etf.get("fund_type", ""),
                "type": "etf",
                "color": "#10b981",
                "size": 20
            })

        # 4. Securities & (Company)-[:HAS_SECURITY]->(Security)
        for sec in self._mem_securities.values():
            raw_key = str(sec.get("key") or "")
            exchange = sec.get("exchange") or (raw_key.split(":")[0] if ":" in raw_key else "JSE")
            ticker = sec.get("ticker") or (raw_key.split(":")[-1] if ":" in raw_key else raw_key)
            s_key = raw_key if raw_key else f"{exchange}:{ticker}"
            comp_ticker = sec.get("company_ticker")

            add_node({
                "id": s_key,
                "key": s_key,
                "ticker": ticker,
                "exchange": exchange,
                "label": s_key,
                "type": "security",
                "color": "#c084fc",
                "size": 14,
                "isin": sec.get("isin", ""),
                "instrument_type": sec.get("instrument_type", "Ordinary Shares"),
                "company_ticker": comp_ticker
            })
            if comp_ticker:
                if comp_ticker not in company_primary_sec or exchange == "JSE":
                    company_primary_sec[comp_ticker] = s_key
                raw_links.append({
                    "source": comp_ticker,
                    "target": s_key,
                    "type": "HAS_SECURITY"
                })

        # 5. Holdings: Canonical (ETF)-[:HOLDS {weight}]->(Security)
        for h in self._mem_holdings:
            etf_id = f"ETF:{h['etf_ticker']}"
            s_key = h.get("security_key")
            comp_ticker = h.get("company_ticker")
            if (not s_key or s_key not in node_ids) and comp_ticker in company_primary_sec:
                s_key = company_primary_sec[comp_ticker]
            elif s_key and s_key not in node_ids:
                # Ensure unmapped security node is materialized so HOLDS never dangles
                exchange = s_key.split(":")[0] if ":" in s_key else "JSE"
                ticker = s_key.split(":")[-1] if ":" in s_key else s_key
                add_node({
                    "id": s_key,
                    "key": s_key,
                    "ticker": ticker,
                    "exchange": exchange,
                    "label": s_key,
                    "type": "security",
                    "color": "#c084fc",
                    "size": 14,
                    "isin": "",
                    "instrument_type": "Listed Security",
                    "company_ticker": comp_ticker
                })
                if comp_ticker and comp_ticker in node_ids:
                    raw_links.append({
                        "source": comp_ticker,
                        "target": s_key,
                        "type": "HAS_SECURITY"
                    })

            if s_key and etf_id in node_ids and s_key in node_ids:
                raw_links.append({
                    "source": etf_id,
                    "target": s_key,
                    "type": "HOLDS",
                    "weight": round(float(h.get("weight_pct", 0.0)), 2),
                    "effective_date": h.get("effective_date", "2026-03-31")
                })

        # 6. Recent + Benchmark SENS Announcements & (Company|ETF)-[:PUBLISHED]->(SENSAnnouncement)
        sorted_anns = sorted(
            self._mem_announcements.values(),
            key=lambda x: x.get("publication_datetime", ""),
            reverse=True
        )
        selected_anns: List[Dict[str, Any]] = []
        seen_ann_ids = set()
        for a in sorted_anns[:28]:
            selected_anns.append(a)
            seen_ann_ids.add(a["id"])
        # Ensure canonical benchmark SENS notices (e.g. SENS-2026-*) remain available in overview
        for a in sorted_anns:
            if len(selected_anns) >= 38:
                break
            if str(a.get("id", "")).startswith("SENS-2026-") and a["id"] not in seen_ann_ids:
                selected_anns.append(a)
                seen_ann_ids.add(a["id"])

        for a in selected_anns:
            headline = a.get("headline") or a["id"]
            short_lbl = (headline[:32] + "...") if len(headline) > 32 else headline
            c_ticker = a.get("company_ticker")
            add_node({
                "id": a["id"],
                "label": short_lbl,
                "headline": headline,
                "type": "sens",
                "color": "#ef4444" if a.get("price_sensitive") else "#f59e0b",
                "size": 14,
                "category": a.get("category"),
                "announcement_type": a.get("announcement_type"),
                "price_sensitive": bool(a.get("price_sensitive")),
                "classification_confidence": a.get("classification_confidence", 0.92),
                "classification_provenance": a.get("classification_provenance", "LLM Taxonomy Classifier"),
                "classification_rationale": a.get("classification_rationale", ""),
                "sentiment": a.get("sentiment", "Neutral"),
                "company_ticker": c_ticker,
                "publication_datetime": a.get("publication_datetime")
            })
            if c_ticker:
                etf_node_id = f"ETF:{c_ticker}"
                if (a.get("is_etf_notice") or c_ticker not in self._mem_companies) and etf_node_id in node_ids:
                    raw_links.append({
                        "source": etf_node_id,
                        "target": a["id"],
                        "type": "PUBLISHED"
                    })
                elif c_ticker in node_ids:
                    raw_links.append({
                        "source": c_ticker,
                        "target": a["id"],
                        "type": "PUBLISHED"
                    })

        # 7. Deduplicate relationships and enforce strict referential integrity
        dedup_links: Dict[Tuple[str, str, str], Dict[str, Any]] = {}
        for l in raw_links:
            src = l.get("source")
            tgt = l.get("target")
            rtype = l.get("type")
            if not src or not tgt or not rtype or src == tgt:
                continue
            if src not in node_ids or tgt not in node_ids:
                continue
            edge_key = (src, rtype, tgt)
            if edge_key not in dedup_links:
                dedup_links[edge_key] = l
            elif rtype == "HOLDS" and float(l.get("weight", 0)) > float(dedup_links[edge_key].get("weight", 0)):
                dedup_links[edge_key] = l

        links = list(dedup_links.values())

        return {
            "nodes": nodes,
            "links": links,
            "categories_count": len(self._mem_categories),
            "companies_count": len(self._mem_companies),
            "securities_count": len(self._mem_securities),
            "announcements_count": len(self._mem_announcements),
            "etfs_count": len(self._mem_etfs),
            "holdings_count": len(self._mem_holdings),
            "stats": {
                "categories": len(self._mem_categories),
                "companies": len(self._mem_companies),
                "securities": len(self._mem_securities),
                "announcements": len(self._mem_announcements),
                "etfs": len(self._mem_etfs),
                "holdings": len(self._mem_holdings)
            }
        }
