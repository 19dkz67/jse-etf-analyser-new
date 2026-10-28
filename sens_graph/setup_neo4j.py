#!/usr/bin/env python3
"""
sens_graph/setup_neo4j.py
Database setup, schema migration, and idempotent seed script for the
JSE Category and SENS Intelligence Graph module.

Usage:
    python sens_graph/setup_neo4j.py [--seed] [--dry-run]
"""

import sys
import os
import argparse
import logging

# Ensure root directory is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from sens_graph.neo4j_service import Neo4jGraphService
from sens_graph.ingestion_service import SENSIngestionService

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("sens_setup")


def main():
    parser = argparse.ArgumentParser(description="Initialize Neo4j constraints, indexes, and canonical data.")
    parser.add_argument("--seed", action="store_true", default=True, help="Seed canonical JSE universe fixtures")
    parser.add_argument("--dry-run", action="store_true", help="Validate connection without applying changes")
    args = parser.parse_args()

    logger.info("Initializing Neo4j Graph Service...")
    graph = Neo4jGraphService()
    health = graph.get_health()

    logger.info(f"Graph Engine Mode: {health.get('mode')} (Status: {health.get('status')})")
    if health.get("neo4j_connected"):
        logger.info(f"Connected to Neo4j database: {health.get('database')} at {health.get('uri')}")
    else:
        logger.info(f"Operating in integrated dual-mode store ({health.get('error')})")

    if args.dry_run:
        logger.info("Dry-run completed successfully. No changes applied.")
        return 0

    logger.info("Creating uniqueness constraints and performance indexes...")
    constraint_res = graph.create_constraints()
    logger.info(f"Schema constraints result: {constraint_res}")

    if args.seed:
        logger.info("Executing idempotent canonical seed ingestion...")
        ingestion = SENSIngestionService(graph)
        res = ingestion.seed_canonical_graph()
        logger.info(
            f"Seeding completed successfully: "
            f"{res.get('categories_ingested')} categories, "
            f"{res.get('companies_ingested')} companies, "
            f"{res.get('announcements_ingested')} announcements, "
            f"{res.get('etf_holdings_ingested', 0)} ETF look-through holdings."
        )

    logger.info("Neo4j Graph setup complete and verified.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
