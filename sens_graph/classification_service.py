"""
sens_graph/classification_service.py
Controlled event taxonomy classification and price-sensitivity analysis engine
for JSE SENS announcements.
"""

import re
from typing import Dict, Any, Tuple, Optional
from datetime import datetime
from .models import ControlledEventType


class SENSClassificationService:
    """
    Classifies SENS announcements into the 16 controlled taxonomy classifications,
    evaluates price-sensitivity provenance, and assigns classification confidence.
    """

    TAXONOMY_RULES = [
        (
            ControlledEventType.TRADING_STATEMENTS,
            r"\b(trading statement|trading update|trading update and operational|trading statement for the (six|year|period))\b",
            0.98,
            True
        ),
        (
            ControlledEventType.FINANCIAL_RESULTS,
            r"\b(financial results|reviewed condensed|audited (annual|consolidated)|unreviewed condensed|preliminary results|interim results|annual financial results|results for the (six|year|quarter|period))\b",
            0.95,
            True
        ),
        (
            ControlledEventType.DIVIDEND_DECLARATIONS_AND_CHANGES,
            r"\b(dividend declaration|declaration of .*?dividend|gross dividend|dividend distribution|scrip dividend|cash dividend|ordinary dividend|interim dividend|final dividend)\b",
            0.95,
            True
        ),
        (
            ControlledEventType.DIVIDENDS_AND_DISTRIBUTIONS,
            r"\b(distribution of (circular|notice)|interest distribution|capital distribution|coupon distribution|distribution payment|distribution rate|reinvestment price|distributions to shareholders|dividend currency exchange rate)\b",
            0.90,
            False
        ),
        (
            ControlledEventType.EARNINGS_GUIDANCE,
            r"\b(earnings guidance|heps expected|headline earnings per share|earnings per share (expected|forecast|guidance))\b",
            0.92,
            True
        ),
        (
            ControlledEventType.CAUTIONARY_ANNOUNCEMENTS,
            r"\b(cautionary announcement|renewal of cautionary|withdrawal of cautionary|cautionary update|odd[- ]lot offer)\b",
            0.99,
            True
        ),
        (
            ControlledEventType.MERGERS_AND_TAKEOVERS,
            r"\b(scheme of arrangement|takeover|mandatory offer|general offer|merger|firm intention|amalgamation)\b",
            0.95,
            True
        ),
        (
            ControlledEventType.ACQUISITIONS_AND_DISPOSALS,
            r"\b(acquisition of|disposal of|category 1 (transaction|acquisition|disposal)|category 2 (transaction|acquisition|disposal)|sale of shares|purchase of|notification of major holdings|disclosures of acquisitions|tr[-–]1)\b",
            0.92,
            True
        ),
        (
            ControlledEventType.RIGHTS_OFFERS_AND_CAPITAL_RAISINGS,
            r"\b(rights offer|claw-back offer|equity raise|capital raising|accelerated bookbuild|vendor placing)\b",
            0.94,
            True
        ),
        (
            ControlledEventType.SHARE_BUYBACKS,
            r"\b(share buyback|repurchase of shares|general authority to repurchase|specific repurchase)\b",
            0.93,
            True
        ),
        (
            ControlledEventType.BOARD_AND_EXECUTIVE_CHANGES,
            r"\b(appointment of|resignation of|retirement of|directorate changes|board change|executive director|changes to board|chief executive officer|chief financial officer|non-executive director|dealings in securities|dealings by (a|an)|director's declaration|company secretary|pdmr|persons discharging managerial|annual general meeting|extraordinary general meeting|notice of agm|results of the (annual|extraordinary))\b",
            0.92,
            False
        ),
        (
            ControlledEventType.OPERATIONAL_UPDATES,
            r"\b(operational update|quarterly production|mining production|fleet update|production report|business update|commercial update|liquid helium production)\b",
            0.88,
            False
        ),
        (
            ControlledEventType.REGULATORY_AND_LEGAL,
            r"\b(competition commission|tribunal|litigation|legal proceedings|regulatory approval|sanction|sarbb approval|licence|investigation)\b",
            0.89,
            True
        ),
        (
            ControlledEventType.DEBT_AND_FUNDING,
            r"\b(domestic medium term note|dmtn|bond tap|refinancing|credit facility|revolving credit|syndicated loan|debt maturity|note issuance|tier 1|tier 2|tier-1|tier-2|notes|redemption of|early redemption|interest payment and capital redemption)\b",
            0.90,
            False
        ),
        (
            ControlledEventType.LISTING_SUSPENSION_TERMINATION,
            r"\b(termination of listing|suspension of (trading|listing)|delisting|de[- ]listing|partial de[- ]listing|new listing|inward listing|secondary listing|listing of new financial instrument)\b",
            0.96,
            True
        )
    ]

    DATE_PATTERNS = [
        r"\b(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b",
        r"\b(\d{4}-\d{2}-\d{2})\b"
    ]

    @classmethod
    def classify_announcement(
        cls,
        headline: str,
        body_text: str = "",
        source_flag_price_sensitive: Optional[bool] = None
    ) -> Dict[str, Any]:
        """
        Classifies an announcement against the controlled taxonomy.
        Returns:
            category: ControlledEventType value
            confidence: float (0.0 - 1.0)
            price_sensitive: bool
            provenance: str describing classification origin
            extracted_dates: list of detected dates
        """
        combined_text = f"{headline}\n{body_text}".lower()

        # Check headline first (highest weight)
        for event_type, pattern, confidence, default_price_sens in cls.TAXONOMY_RULES:
            if re.search(pattern, headline.lower()):
                price_sens = source_flag_price_sensitive if source_flag_price_sensitive is not None else default_price_sens
                return {
                    "category": event_type.value,
                    "confidence": confidence,
                    "price_sensitive": price_sens,
                    "provenance": "Headline Regex Rule Match",
                    "extracted_dates": cls.extract_dates(combined_text)
                }

        # Check body text if headline didn't yield an exact match
        for event_type, pattern, confidence, default_price_sens in cls.TAXONOMY_RULES:
            if re.search(pattern, combined_text):
                price_sens = source_flag_price_sensitive if source_flag_price_sensitive is not None else default_price_sens
                return {
                    "category": event_type.value,
                    "confidence": round(confidence * 0.88, 2),
                    "price_sensitive": price_sens,
                    "provenance": "Body Text Pattern Match (Provisional)",
                    "extracted_dates": cls.extract_dates(combined_text)
                }

        # Fallback category
        price_sens = bool(source_flag_price_sensitive) if source_flag_price_sensitive is not None else False
        return {
            "category": ControlledEventType.OTHER_OR_UNCLASSIFIED.value,
            "confidence": 0.40,
            "price_sensitive": price_sens,
            "provenance": "Unclassified Fallback",
            "extracted_dates": cls.extract_dates(combined_text)
        }

    @classmethod
    def extract_dates(cls, text: str) -> list:
        """Extracts date mentions found in the text."""
        found = []
        for pat in cls.DATE_PATTERNS:
            matches = re.findall(pat, text, re.IGNORECASE)
            for m in matches:
                if m not in found:
                    found.append(m)
        return found[:5]
