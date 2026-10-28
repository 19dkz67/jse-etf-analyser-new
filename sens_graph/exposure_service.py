"""
sens_graph/exposure_service.py
ETF Look-Through Exposure Intelligence & Scenario Price-Contribution Engine.
"""

from typing import Dict, Any, List, Optional
from datetime import datetime
import logging

logger = logging.getLogger("sens_graph.exposure")


class ETFExposureService:
    """
    Connects SENS announcements to affected companies, underlying securities,
    and calculates verified ETF portfolio exposures and hypothetical sensitivity scenarios.
    """

    def __init__(self, neo4j_service):
        self.graph = neo4j_service

    def calculate_announcement_etf_exposure(self, announcement_id: str) -> Dict[str, Any]:
        """
        Given a SENS announcement, resolves the issuing company, security key,
        and all ETFs holding that security with exact look-through weights.
        """
        ann = self.graph.get_announcement_by_id(announcement_id)
        if not ann:
            return {
                "error": f"Announcement '{announcement_id}' not found",
                "available": False
            }

        ticker = ann.get("company_ticker")
        if not ticker:
            return {
                "announcement_id": announcement_id,
                "headline": ann.get("headline"),
                "publication_datetime": ann.get("publication_datetime"),
                "exposure_status": "Exposure data unavailable (Unmatched company ticker)",
                "available": False,
                "etfs": []
            }

        exposure_data = self.graph.get_company_etf_exposure(ticker)
        etf_list = exposure_data.get("etf_exposures", [])

        # Enrich each holding with announcement metadata
        timestamp = datetime.utcnow().isoformat() + "Z"
        enriched_etfs = []
        for exp in etf_list:
            enriched_etfs.append({
                "etf_ticker": exp["etf_ticker"],
                "etf_name": exp["etf_name"],
                "etf_provider": exp["etf_provider"],
                "affected_company": exposure_data["company_name"],
                "company_ticker": ticker,
                "holding_security_key": exp["holding_security_key"],
                "holding_weight_pct": exp["holding_weight_pct"],
                "effective_date": exp["effective_date"],
                "announcement_id": ann["id"],
                "announcement_headline": ann["headline"],
                "announcement_date": ann["publication_datetime"],
                "announcement_source": ann["source_url"],
                "price_sensitive": ann.get("price_sensitive", False),
                "exposure_timestamp": timestamp,
                "provenance": "Verified Fund Factsheet / Regulatory Look-Through"
            })

        return {
            "announcement_id": announcement_id,
            "headline": ann.get("headline"),
            "publication_datetime": ann.get("publication_datetime"),
            "company_ticker": ticker,
            "company_name": exposure_data.get("company_name", ticker),
            "category": ann.get("category"),
            "price_sensitive": ann.get("price_sensitive", False),
            "source_url": ann.get("source_url"),
            "exposure_status": "Verified Exposure Calculated" if enriched_etfs else "Exposure data unavailable (No tracked ETFs holding security)",
            "available": len(enriched_etfs) > 0,
            "total_etfs_exposed": len(enriched_etfs),
            "etf_exposures": enriched_etfs,
            "scenario_models": exposure_data.get("scenario_models", [])
        }

    @staticmethod
    def calculate_scenario_contribution(
        holding_weight_pct: float,
        assumed_security_return_pct: float
    ) -> float:
        """
        Estimated portfolio contribution (%) = Holding weight (%) × Assumed security return (%) / 100
        """
        return round((holding_weight_pct * assumed_security_return_pct) / 100.0, 4)
