"""
sens_graph/graphrag_service.py
GraphRAG (Knowledge Graph Augmented Retrieval) Intelligence Engine.

Combines Neo4j / in-memory graph traversals (Company -> Category, Company -> Security <- ETF,
Company -> SENS announcements) with LLM synthesis to produce factual, explainable multi-hop
graph intelligence for SENS announcements, portfolio alerts, and natural-language queries.
"""

from typing import Dict, Any, List, Optional, Tuple
import os
import re
import json
import logging
import urllib.request
import urllib.error
from datetime import datetime, timezone

from .models import ControlledEventType

logger = logging.getLogger("sens_graph.graphrag")


class GraphRAGService:
    """
    Executes Graph-Augmented Retrieval queries over the JSE Knowledge Graph.
    Extracts subgraphs (announcements, issuers, sectors, peer competitors, ETF exposures),
    assembles an enriched structured context, and synthesizes answers using LLM (with fallback).
    """

    def __init__(self, neo4j_service):
        self.graph = neo4j_service

    # =========================================================================
    # 1. SUBGRAPH CONTEXT RETRIEVAL (Graph Traversal Engine)
    # =========================================================================

    def retrieve_announcement_subgraph(self, announcement_id: str) -> Optional[Dict[str, Any]]:
        """
        Retrieves a 2-hop to 3-hop subgraph centered on a specific SENS announcement:
        (Announcement) <-[:PUBLISHED]- (Company) -[:BELONGS_TO]-> (Category)
        (Company) -[:HAS_SECURITY]-> (Security) <-[:HOLDS]- (ETF)
        (Company)-[:PUBLISHED]-> (Other Announcements) [recent history]
        (Category) <-[:BELONGS_TO]- (Peer Companies) [sector context]
        """
        ann = self.graph.get_announcement_by_id(announcement_id)
        if not ann:
            return None

        ticker = ann.get("company_ticker") or ""
        company = self.graph._mem_companies.get(ticker) or {}
        category_code = ann.get("jse_category") or company.get("primary_category") or "Unknown"
        cat_info = self.graph._mem_categories.get(category_code) or {}

        # 1. Look-through ETF exposures
        exposure_data = self.graph.get_company_etf_exposure(ticker) if ticker else {}
        etf_exposures = exposure_data.get("etf_exposures", [])

        # 2. Historical announcements for same company (up to 5 recent)
        company_history = []
        if ticker:
            all_co_anns = [
                a for a in self.graph._mem_announcements.values()
                if a.get("company_ticker") == ticker and a.get("id") != announcement_id
            ]
            all_co_anns.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)
            company_history = all_co_anns[:5]

        # 3. Peer companies in same JSE category
        peers = []
        if category_code and category_code != "Unknown":
            cat_companies = self.graph.get_category_companies(category_code)
            peers = [
                {"ticker": c["ticker"], "name": c.get("name", c["ticker"])}
                for c in cat_companies if c["ticker"] != ticker
            ][:6]

        # 4. Same-category recent price-sensitive notices
        peer_recent_alerts = []
        if category_code:
            cat_anns = [
                a for a in self.graph._mem_announcements.values()
                if (a.get("jse_category") == category_code or a.get("category_code") == category_code)
                and a.get("price_sensitive") and a.get("id") != announcement_id
            ]
            cat_anns.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)
            peer_recent_alerts = cat_anns[:3]

        return {
            "target_announcement": {
                "id": ann["id"],
                "headline": ann.get("headline", ""),
                "body_text": (ann.get("body_text") or "")[:1200],
                "publication_datetime": ann.get("publication_datetime", ""),
                "category": ann.get("category", "Other or unclassified announcements"),
                "price_sensitive": ann.get("price_sensitive", False),
                "classification_confidence": ann.get("classification_confidence", 0.85),
                "classification_rationale": ann.get("classification_rationale", ""),
                "sentiment": ann.get("sentiment", "Neutral"),
                "source_url": ann.get("source_url", "")
            },
            "issuer": {
                "ticker": ticker,
                "name": company.get("name", ann.get("company_name", ticker)),
                "sector_code": category_code,
                "sector_name": cat_info.get("name", category_code)
            },
            "etf_lookthrough": [
                {
                    "etf_ticker": e.get("etf_ticker"),
                    "etf_name": e.get("etf_name"),
                    "weight_pct": e.get("holding_weight_pct", 0.0),
                    "provider": e.get("etf_provider", "")
                }
                for e in etf_exposures[:8]
            ],
            "issuer_recent_history": [
                {
                    "date": h.get("publication_datetime", "")[:10],
                    "headline": h.get("headline", ""),
                    "category": h.get("category", ""),
                    "price_sensitive": h.get("price_sensitive", False)
                }
                for h in company_history
            ],
            "sector_peers": peers,
            "sector_recent_alerts": [
                {
                    "ticker": pa.get("company_ticker", ""),
                    "date": pa.get("publication_datetime", "")[:10],
                    "headline": pa.get("headline", "")
                }
                for pa in peer_recent_alerts
            ]
        }

    def retrieve_portfolio_subgraph(self, tickers: List[str]) -> Dict[str, Any]:
        """
        Retrieves full look-through graph context for a list of portfolio tickers:
        Resolves ETFs -> constituent companies, direct company shares -> their sectors,
        and aggregates active SENS announcements, price-sensitive disclosures, and event distributions.
        """
        clean_tickers = [t.strip().upper() for t in tickers if t and t.strip()]
        etf_nodes = []
        direct_companies = set()
        indirect_companies = {}  # company_ticker -> list of ETF holding weights

        for t in clean_tickers:
            if t in self.graph._mem_etfs:
                etf = self.graph._mem_etfs[t]
                etf_nodes.append(etf)
                holdings = [h for h in self.graph._mem_holdings if h.get("etf_ticker") == t]
                for h in holdings:
                    sec_key = h.get("security_key", "")
                    sec = self.graph._mem_securities.get(sec_key, {})
                    co_ticker = sec.get("company_ticker") or h.get("company_ticker") or sec_key.replace("JSE:", "")
                    if co_ticker:
                        if co_ticker not in indirect_companies:
                            indirect_companies[co_ticker] = []
                        indirect_companies[co_ticker].append({
                            "etf_ticker": t,
                            "weight_pct": h.get("weight_pct", 0.0)
                        })
            else:
                direct_companies.add(t)

        all_relevant_companies = set(direct_companies).union(set(indirect_companies.keys()))

        # Match announcements for all portfolio-exposed companies
        matched_anns = []
        for a in self.graph._mem_announcements.values():
            co = a.get("company_ticker")
            if co in all_relevant_companies or a.get("ticker") in clean_tickers:
                matched_anns.append(a)

        matched_anns.sort(key=lambda x: x.get("publication_datetime", ""), reverse=True)

        # Categorize price-sensitive / material notices
        price_sensitive = [a for a in matched_anns if a.get("price_sensitive")]

        # Group by category
        cat_counts = {}
        for a in matched_anns:
            c = a.get("category", "Other or unclassified announcements")
            cat_counts[c] = cat_counts.get(c, 0) + 1

        return {
            "portfolio_tickers": clean_tickers,
            "etf_count": len(etf_nodes),
            "etfs": [{"ticker": e["ticker"], "name": e.get("name", e["ticker"])} for e in etf_nodes],
            "total_exposed_companies": len(all_relevant_companies),
            "top_indirect_holdings": [
                {"company_ticker": k, "held_by": v}
                for k, v in sorted(indirect_companies.items(), key=lambda item: len(item[1]), reverse=True)[:10]
            ],
            "total_announcements": len(matched_anns),
            "price_sensitive_count": len(price_sensitive),
            "category_distribution": cat_counts,
            "recent_disclosures": [
                {
                    "id": a["id"],
                    "ticker": a.get("company_ticker") or a.get("ticker"),
                    "headline": a.get("headline"),
                    "category": a.get("category"),
                    "price_sensitive": a.get("price_sensitive", False),
                    "date": a.get("publication_datetime", "")[:10],
                    "sentiment": a.get("sentiment", "Neutral"),
                    "rationale": a.get("classification_rationale", "")
                }
                for a in matched_anns[:15]
            ]
        }

    # =========================================================================
    # 2. LLM GRAPH SYNTHESIS (Graph Context -> Grounded Answer)
    # =========================================================================

    def _call_llm_synthesis(self, system_prompt: str, user_prompt: str) -> Optional[Tuple[str, str]]:
        """Invokes configured LLM (OpenAI / Gemini) with graceful failover."""
        # 1. Try OpenAI if key is present
        openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
        if openai_key and os.environ.get("SENS_DISABLE_LIVE_LLM", "").strip() not in ("1", "true"):
            model = os.environ.get("SENS_OPENAI_MODEL", "gpt-4.1-mini").strip()
            try:
                body = json.dumps({
                    "model": model,
                    "temperature": 0.2,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt}
                    ]
                }).encode("utf-8")
                req = urllib.request.Request(
                    "https://api.openai.com/v1/chat/completions",
                    data=body,
                    headers={
                        "Content-Type": "application/json",
                        "Authorization": f"Bearer {openai_key}"
                    },
                    method="POST"
                )
                with urllib.request.urlopen(req, timeout=30) as resp:
                    resp_json = json.loads(resp.read().decode("utf-8"))
                    text = resp_json["choices"][0]["message"]["content"]
                    return text, f"OpenAI {model} (GraphRAG)"
            except Exception as e:
                logger.warning("[graphrag] OpenAI synthesis notice: %s", e)

        # 2. Try Gemini
        gemini_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        if gemini_key and os.environ.get("SENS_DISABLE_LIVE_LLM", "").strip() not in ("1", "true"):
            model = os.environ.get("SENS_GEMINI_MODEL", "gemini-3.8-flash").strip()
            try:
                prompt_text = f"{system_prompt}\n\nUSER REQUEST:\n{user_prompt}"
                body = json.dumps({
                    "contents": [{"parts": [{"text": prompt_text}]}],
                    "generationConfig": {"temperature": 0.2}
                }).encode("utf-8")
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={gemini_key}"
                req = urllib.request.Request(
                    url,
                    data=body,
                    headers={"Content-Type": "application/json"},
                    method="POST"
                )
                with urllib.request.urlopen(req, timeout=30) as resp:
                    resp_json = json.loads(resp.read().decode("utf-8"))
                    text = resp_json["candidates"][0]["content"]["parts"][0]["text"]
                    return text, f"Gemini {model} (GraphRAG)"
            except Exception as e:
                logger.warning("[graphrag] Gemini synthesis notice: %s", e)

        return None

    # =========================================================================
    # 3. PUBLIC GRAPHRAG INTELLIGENCE ENDPOINTS
    # =========================================================================

    def explain_announcement_with_graph(self, announcement_id: str) -> Dict[str, Any]:
        """
        Deep GraphRAG analysis of a specific SENS notice:
        traverses the Knowledge Graph, extracts issuer metadata, look-through ETF holdings,
        and peer context, and generates a structured institutional analysis.
        """
        subgraph = self.retrieve_announcement_subgraph(announcement_id)
        if not subgraph:
            return {
                "announcement_id": announcement_id,
                "available": False,
                "error": f"Announcement '{announcement_id}' not found in knowledge graph"
            }

        ann = subgraph["target_announcement"]
        issuer = subgraph["issuer"]
        etfs = subgraph["etf_lookthrough"]

        system_prompt = (
            "You are the JSE Institutional Graph Intelligence Analyst. You analyze JSE SENS disclosures "
            "by connecting corporate regulatory filings to the Johannesburg Stock Exchange Knowledge Graph, "
            "including sector classifications, peer activity, and ETF look-through exposures. "
            "Provide a crisp, factual, 3-section report:\n"
            "1. Regulatory & Materiality Analysis (Explain the disclosure in terms of JSE Listings Requirements)\n"
            "2. Knowledge Graph Context (Sector classification, peers, and recent issuer trajectory)\n"
            "3. Portfolio & ETF Look-Through Impact (Which ETFs hold this share and how much exposure they carry)\n"
            "Write in clean Markdown. Be precise, avoid speculation, and cite exact graph relationships."
        )

        user_prompt = (
            f"KNOWLEDGE GRAPH CONTEXT:\n{json.dumps(subgraph, indent=2, ensure_ascii=False)}\n\n"
            f"Analyze SENS Notice ID '{announcement_id}': {ann['headline']} ({issuer['ticker']})."
        )

        llm_result = self._call_llm_synthesis(system_prompt, user_prompt)

        if llm_result:
            insight_markdown, provenance = llm_result
        else:
            # Deterministic, grounded fallback synthesis
            etf_summary = ", ".join([f"{e['etf_ticker']} ({e['weight_pct']}%)" for e in etfs[:4]]) or "None tracked"
            insight_markdown = (
                f"### Regulatory & Materiality Analysis\n"
                f"**{ann['headline']}** is classified under the canonical JSE taxonomy as **{ann['category']}** "
                f"({round(ann['classification_confidence'] * 100) if isinstance(ann.get('classification_confidence'), (int, float)) else 85}% confidence). "
                f"This filing is designated **{'PRICE SENSITIVE' if ann['price_sensitive'] else 'STANDARD'}**.\n\n"
                f"**Rationale:** {ann['classification_rationale'] or 'Direct corporate disclosure to the JSE.'}\n\n"
                f"### Knowledge Graph Context\n"
                f"The issuer **{issuer['name']} ({issuer['ticker']})** is categorized in **{issuer['sector_name']} ({issuer['sector_code']})**. "
                f"Related sector peers include: {', '.join([p['ticker'] for p in subgraph['sector_peers'][:5]]) or 'None'}.\n\n"
                f"### Portfolio & ETF Look-Through Impact\n"
                f"Constituent holdings in the JSE ETF universe: {etf_summary}."
            )
            provenance = "Integrated Knowledge Graph Engine (Rule Synthesis)"

        return {
            "announcement_id": announcement_id,
            "available": True,
            "headline": ann["headline"],
            "ticker": issuer["ticker"],
            "company_name": issuer["name"],
            "category": ann["category"],
            "price_sensitive": ann["price_sensitive"],
            "sentiment": ann["sentiment"],
            "etf_exposures_count": len(etfs),
            "etfs": etfs,
            "graph_context": subgraph,
            "graphrag_insight": insight_markdown,
            "provenance": provenance,
            "generated_at": datetime.now(timezone.utc).isoformat()
        }

    def generate_portfolio_alerts_summary(self, tickers: List[str]) -> Dict[str, Any]:
        """
        GraphRAG intelligence across a portfolio: analyzes all direct and look-through
        holdings in the JSE knowledge graph, detects material developments, and produces
        an executive alert briefing.
        """
        subgraph = self.retrieve_portfolio_subgraph(tickers)
        if not subgraph.get("portfolio_tickers"):
            return {
                "available": False,
                "error": "No valid tickers provided."
            }

        system_prompt = (
            "You are the JSE ETF Portfolio Sentinel. You perform GraphRAG (Knowledge Graph Augmented Retrieval) "
            "across South African listed ETF portfolios and their look-through underlying equity holdings. "
            "Analyze the retrieved graph subgraph of recent SENS notices and summarize material portfolio risks, "
            "corporate actions (dividends, results, trading statements), and look-through constituent impacts. "
            "Format your answer as a clear executive briefing with bullet points and bold tickers."
        )

        user_prompt = (
            f"RETRIEVED PORTFOLIO SUBGRAPH:\n{json.dumps(subgraph, indent=2, ensure_ascii=False)}\n\n"
            f"Provide an executive SENS & Alerts summary for this portfolio."
        )

        llm_result = self._call_llm_synthesis(system_prompt, user_prompt)

        if llm_result:
            briefing_markdown, provenance = llm_result
        else:
            ps_count = subgraph["price_sensitive_count"]
            tot_count = subgraph["total_announcements"]
            briefing_markdown = (
                f"### Portfolio SENS & Knowledge Graph Intelligence\n"
                f"Across **{len(subgraph['portfolio_tickers'])}** tracked assets and **{subgraph['total_exposed_companies']}** look-through constituent companies, "
                f"the knowledge graph identified **{tot_count}** recent SENS filings (**{ps_count}** price-sensitive).\n\n"
                f"**Key Event Breakdown:**\n" +
                "\n".join([f"- **{cat}**: {count} notice(s)" for cat, count in subgraph["category_distribution"].items()]) +
                "\n\n**Recent High-Impact Notices:**\n" +
                "\n".join([
                    f"- **{a['ticker']}** ({a['date']}): {a['headline']} *[{a['category']}]*"
                    for a in subgraph["recent_disclosures"][:5]
                ])
            )
            provenance = "Integrated Knowledge Graph Engine (Rule Synthesis)"

        return {
            "available": True,
            "portfolio_tickers": subgraph["portfolio_tickers"],
            "total_announcements": subgraph["total_announcements"],
            "price_sensitive_count": subgraph["price_sensitive_count"],
            "exposed_companies_count": subgraph["total_exposed_companies"],
            "category_distribution": subgraph["category_distribution"],
            "recent_disclosures": subgraph["recent_disclosures"],
            "graphrag_briefing": briefing_markdown,
            "provenance": provenance,
            "generated_at": datetime.now(timezone.utc).isoformat()
        }

    def query_graphrag(self, query_text: str, focus_ticker: Optional[str] = None) -> Dict[str, Any]:
        """
        General natural-language GraphRAG query over the SENS and JSE Knowledge Graph:
        answers questions such as:
        - 'What are the main trading statements affecting STX40 constituents this month?'
        - 'How does Northam Platinum debt update affect resources ETFs?'
        - 'Explain dividend declarations in JSE-FIN banks'
        """
        clean_query = query_text.strip()
        tokens = re.findall(r"\b[A-Za-z0-9]{2,8}\b", clean_query)
        extracted_tickers = []
        for tok in tokens:
            t = tok.upper()
            if t in self.graph._mem_companies or t in self.graph._mem_etfs:
                if t not in extracted_tickers:
                    extracted_tickers.append(t)

        # Also match company names and ETF names against query text
        query_lower = clean_query.lower()
        for ticker, comp in self.graph._mem_companies.items():
            name = (comp.get("name") or "").lower()
            if not name:
                continue
            # Match full name or first primary distinctive word (>= 4 chars)
            first_word = re.split(r"[\s,\.\-]+", name)[0]
            if (name in query_lower or (len(first_word) >= 4 and first_word in query_lower)) and ticker not in extracted_tickers:
                extracted_tickers.append(ticker)

        for etf_ticker, etf_obj in self.graph._mem_etfs.items():
            etf_name = (etf_obj.get("name") or "").lower()
            if etf_name and etf_name in query_lower and etf_ticker not in extracted_tickers:
                extracted_tickers.append(etf_ticker)

        if focus_ticker:
            ft = focus_ticker.strip().upper()
            if ft not in extracted_tickers:
                extracted_tickers.insert(0, ft)

        # 1. Retrieve matching announcements
        anns, _ = self.graph.get_announcements_paginated(
            page=1,
            limit=15,
            search_query=clean_query if not extracted_tickers else None,
            company_ticker=extracted_tickers[0] if extracted_tickers and extracted_tickers[0] in self.graph._mem_companies else None
        )

        # 2. Extract ETF exposures for any identified companies
        exposure_map = {}
        for t in extracted_tickers:
            if t in self.graph._mem_companies:
                exp = self.graph.get_company_etf_exposure(t)
                exposure_map[t] = exp.get("etf_exposures", [])[:5]

        # 3. Retrieve event distribution context
        dist = self.graph.get_event_distribution()

        subgraph_context = {
            "query": clean_query,
            "extracted_entities": extracted_tickers,
            "matched_announcements": [
                {
                    "id": a["id"],
                    "ticker": a.get("company_ticker") or a.get("ticker"),
                    "headline": a.get("headline"),
                    "category": a.get("category"),
                    "price_sensitive": a.get("price_sensitive", False),
                    "rationale": a.get("classification_rationale", "")
                }
                for a in anns[:10]
            ],
            "etf_exposures": exposure_map,
            "knowledge_graph_events_total": dist.get("total_announcements", 0)
        }

        system_prompt = (
            "You are the JSE GraphRAG Knowledge Assistant. You answer questions about JSE SENS disclosures, "
            "corporate actions, company sector classifications, and ETF look-through exposures using "
            "verified knowledge graph subgraphs. Be concise, institutional, accurate, and cite relevant tickers and percentages."
        )

        user_prompt = (
            f"SUBGRAPH CONTEXT:\n{json.dumps(subgraph_context, indent=2, ensure_ascii=False)}\n\n"
            f"USER QUERY: {clean_query}"
        )

        llm_result = self._call_llm_synthesis(system_prompt, user_prompt)
        if llm_result:
            answer_markdown, provenance = llm_result
        else:
            answer_markdown = (
                f"### JSE Knowledge Graph Answer\n"
                f"Found **{len(anns)}** related SENS announcements for query *'{clean_query}'* "
                f"across entities: {', '.join(extracted_tickers) or 'Entire Market'}.\n\n" +
                "\n".join([f"- **{a.get('company_ticker') or a.get('ticker')}**: {a.get('headline')} (*{a.get('category')}*)" for a in anns[:5]])
            )
            provenance = "Integrated Knowledge Graph Engine (Direct Graph Retrieval)"

        return {
            "query": clean_query,
            "entities": extracted_tickers,
            "matched_count": len(anns),
            "answer": answer_markdown,
            "provenance": provenance,
            "subgraph": subgraph_context,
            "generated_at": datetime.now(timezone.utc).isoformat()
        }
