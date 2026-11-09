"""
sens_graph/classification_service.py
LLM-powered controlled event taxonomy classification, materiality (price-sensitivity),
issuer ticker resolution, and sentiment analysis engine for JSE SENS announcements,
with persistent SHA-256 caching and deterministic JSE regulatory fallback rules.
"""

import hashlib
import json
import logging
import os
import re
import threading
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from .models import ControlledEventType

logger = logging.getLogger("sens_graph.classification")


def _load_dotenv_files() -> None:
    """Safely loads .env files from workspace and parent directories without external deps."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "..", ".env"),
        os.path.join(here, "..", "..", ".env"),
        os.path.expanduser("~/.env"),
    ]
    for path in candidates:
        norm = os.path.normpath(path)
        if not os.path.isfile(norm):
            continue
        try:
            with open(norm, "r", encoding="utf-8") as fh:
                for line in fh:
                    trimmed = line.strip()
                    if not trimmed or trimmed.startswith("#") or "=" not in trimmed:
                        continue
                    k, v = trimmed.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip("'").strip('"')
                    if k and v and not os.environ.get(k):
                        os.environ[k] = v
        except Exception:
            pass


_load_dotenv_files()

VALID_EVENT_CATEGORIES = [e.value for e in ControlledEventType]
VALID_EVENT_SET = set(VALID_EVENT_CATEGORIES)

# Case-insensitive lookup map for canonicalization
CANONICAL_EVENT_LOOKUP: Dict[str, str] = {v.lower(): v for v in VALID_EVENT_CATEGORIES}
CANONICAL_EVENT_LOOKUP.update({
    "other": ControlledEventType.OTHER_OR_UNCLASSIFIED.value,
    "unclassified": ControlledEventType.OTHER_OR_UNCLASSIFIED.value,
    "other or unclassified": ControlledEventType.OTHER_OR_UNCLASSIFIED.value,
    "dividend declarations": ControlledEventType.DIVIDEND_DECLARATIONS_AND_CHANGES.value,
    "dividends": ControlledEventType.DIVIDENDS_AND_DISTRIBUTIONS.value,
    "directorate changes": ControlledEventType.BOARD_AND_EXECUTIVE_CHANGES.value,
    "listing notices": ControlledEventType.LISTING_SUSPENSION_TERMINATION.value,
})

LLM_SYSTEM_PROMPT = """You are a senior Johannesburg Stock Exchange (JSE) SENS regulatory compliance analyst.
Classify each JSE SENS / market disclosure into EXACTLY ONE of the 16 controlled taxonomy categories below, evaluate JSE Listings Requirements §3.4 price sensitivity, financial sentiment, confidence (0.0-1.0), and resolve the JSE ticker if the raw ticker is missing or generic ('JSE').

CONTROLLED 16-CLASS SENS TAXONOMY (category MUST match one exact string):
1. "Trading statements" — JSE §3.4(b) initial/further/updated trading statements (>=20% EPS/HEPS change) or combined trading statement & operational update. (Usually price_sensitive: true)
2. "Financial results" — Audited annual financial statements (AFS), reviewed/unreviewed condensed interim/quarterly results, short-form financial results, preliminary results, restatements, or notice of availability of AFS/Integrated Annual Report. (price_sensitive: true for actual results releases/restatements; false for routine notice of availability of IAR/AFS with no changes)
3. "Earnings guidance" — Forward HEPS/EPS/earnings range guidance or profit outlook outside a formal trading statement. (price_sensitive: true)
4. "Dividend declarations and changes" — Declaration, revision, or cancellation of cash/scrip/special dividends or ETF/REIT distributions stating a payout rate per share/unit. (price_sensitive: true)
5. "Dividends and distributions" — Dividend currency conversion/FX rates, scrip reinvestment prices, distribution of circulars, or routine distribution payment mechanics after declaration. (price_sensitive: false)
6. "Cautionary announcements" — New cautionary, renewal of cautionary, withdrawal of cautionary, or odd-lot offer. (price_sensitive: true)
7. "Mergers and takeovers" — Firm intention (TRP Reg 101), scheme of arrangement, mandatory/general takeover offer, merger, or amalgamation. (price_sensitive: true)
8. "Acquisitions and disposals" — JSE Sec 9 Category 1 or Category 2 acquisitions/disposals of businesses/assets/properties, related-party asset deals, or major shareholding notifications (Companies Act s122 / TRP121.1 / TR-1). (price_sensitive: true for corporate M&A/asset deals; false for routine institutional s122 shareholding filings)
9. "Rights offers and capital raisings" — Rights offers, claw-back offers, accelerated bookbuilds, vendor placings, private placements, or exempt equity offerings (Form D). (price_sensitive: true)
10. "Share buybacks" — General/specific share repurchases, 'Transactions in own shares' / 'Transaction in Own Shares', or treasury share buyback cancellations. (price_sensitive: true for launching/completing major buyback programmes; false for routine daily 'transactions in own shares' execution filings)
11. "Board and executive changes" — JSE §3.59 board/directorate/committee/company secretary/sponsor changes, CEO/CFO appointments/extensions/resignations, §3.63 director/associate/share-scheme/PDMR dealings in securities, B-BBEE compliance reports, and Notice or Results of AGM/EGM/General Meetings. (price_sensitive: false unless sudden unexpected CEO/CFO exit)
12. "Operational updates" — Quarterly production/sales reports, drilling/exploration results, mine suspensions/restarts, business/operational updates, or structured fund quarterly investor reports. (price_sensitive: true for mine suspensions, major operational halts, or major discoveries; false for routine quarterly reports)
13. "Regulatory and legal developments" — Competition Commission/Tribunal rulings, material litigation, SARB/regulatory approvals, licence grants/revocations, or regulatory enforcement. (price_sensitive: true if company-specific and material; false if general macro policy news)
14. "Debt and funding announcements" — DMTN note issuances/taps, bond interest payment notifications, early/final/partial redemptions of notes/debentures/ETFs ('Partial Redemption of ... Securities'), credit facilities, Tier 1/2 notes, or credit ratings. (price_sensitive: false)
15. "Listing, suspension and termination notices" — New financial instrument listings, 'Listing of Additional ... Securities', inward/secondary listings, cancellation of listing notices, trading suspensions, or full/partial delistings ('Partial de-listing of ...'). (price_sensitive: false for routine additional ETF/note/AMC unit listings; true for corporate IPOs, trading suspensions, or corporate delistings)
16. "Other or unclassified announcements" — General market/macro news articles not representing a JSE issuer SENS filing (e.g. general AI, wealth, or political news) or miscellaneous notices outside classes 1-15. (price_sensitive: false, confidence <= 0.45)

TICKER RESOLUTION RULES:
- If raw ticker is 'JSE' or empty, inspect the company/ETF name in the headline (e.g. 'NINETY ONE PLC' -> 'N91', 'SOUTH32 LIMITED' -> 'S32', 'Tsogo Sun Limited' -> 'TSG', 'Listing Of Additional Satrix 40' -> 'STX40', 'Satrix Property' -> 'STXPRO', 'Satrix Msci World' -> 'STXWDM', 'Satrix Govi' -> 'STXGVI', 'Satrix Nasdaq 100' -> 'STXNDQ', 'Satrix S&P 500' -> 'STX500', 'Satrix Resi' -> 'STXRES', 'Satrix Indi' -> 'STXIND', 'Satrix Fini' -> 'STXFIN', 'Satrix Divi' -> 'STXDIV', '1nvestGold' -> 'ETFGLD', 'NewGold' -> 'GLD', 'Partial Redemption of ETF5IT Securities' -> 'ETF5IT', 'ETFEMA Securities' -> 'ETFEMA'). If it is a general news article, note programme without an equity ticker, or JSE exchange notice, keep 'JSE'.

Return STRICT JSON:
{
  "results": [
    {
      "idx": 0,
      "category": "<exact string from 1..16>",
      "price_sensitive": true,
      "confidence": 0.95,
      "sentiment": "Positive" | "Neutral" | "Negative",
      "resolved_ticker": "NPN",
      "issuer_type": "company" | "etf" | "debt_vehicle" | "market_news",
      "rationale": "Concise 1-sentence regulatory justification."
    }
  ]
}"""


class SENSClassificationService:
    """
    Classifies SENS announcements into the 16 controlled taxonomy classifications
    using an LLM (OpenAI gpt-4.1-mini / Google Gemini) backed by a persistent
    content-addressed cache and deterministic JSE regulatory fallback rules.
    """

    CACHE_FILE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "llm_classifications_cache.json")
    _cache_lock = threading.Lock()
    _cache_loaded = False
    _mem_cache: Dict[str, Dict[str, Any]] = {}

    TAXONOMY_RULES = [
        (
            ControlledEventType.TRADING_STATEMENTS,
            r"\b(trading statement|initial trading statement|further trading statement|trading update|trading update and operational|trading statement for the (six|year|period))\b",
            0.98,
            True
        ),
        (
            ControlledEventType.FINANCIAL_RESULTS,
            r"\b(financial results|audited financial statements|annual financial statements|reviewed condensed|audited (annual|consolidated)|unreviewed condensed|preliminary results|interim results|annual financial results|short form sens announcement|availability of integrated annual report|results for the (six|year|quarter|period))\b",
            0.95,
            True
        ),
        (
            ControlledEventType.DIVIDEND_DECLARATIONS_AND_CHANGES,
            r"\b(dividend declaration|declaration of .*?dividend|distribution declaration|gross dividend|dividend distribution|scrip dividend|cash dividend|ordinary dividend|interim dividend|final dividend)\b",
            0.95,
            True
        ),
        (
            ControlledEventType.DIVIDENDS_AND_DISTRIBUTIONS,
            r"\b(distribution of (circular|notice)|interest distribution|capital distribution|coupon distribution|distribution payment|distribution rate|reinvestment price|distributions to shareholders|dividend currency exchange rate|dividend foreign exchange)\b",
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
            r"\b(acquisition of|disposal of|category 1 (transaction|acquisition|disposal)|category 2 (transaction|acquisition|disposal)|sale of shares|purchase of|notification of major holdings|beneficial interest in securities|disclosures of acquisitions|tr[-–]1)\b",
            0.92,
            True
        ),
        (
            ControlledEventType.RIGHTS_OFFERS_AND_CAPITAL_RAISINGS,
            r"\b(rights offer|claw-back offer|equity raise|capital raising|accelerated bookbuild|vendor placing|exempt offering of securities|form d)\b",
            0.94,
            True
        ),
        (
            ControlledEventType.SHARE_BUYBACKS,
            r"\b(share buyback|repurchase of shares|general authority to repurchase|specific repurchase|transactions? in own shares)\b",
            0.93,
            True
        ),
        (
            ControlledEventType.BOARD_AND_EXECUTIVE_CHANGES,
            r"\b(appointment of|resignation of|retirement of|directorate changes|board change|changes to the board|executive director|changes to board|chief executive officer|chief financial officer|non-executive director|dealings in securities|dealings by (a|an)|director's declaration|company secretary|change in sponsor|b-bbee|pdmr|persons discharging managerial|annual general meeting|extraordinary general meeting|general meeting|notice of agm|results of the (annual|extraordinary|general))\b",
            0.92,
            False
        ),
        (
            ControlledEventType.OPERATIONAL_UPDATES,
            r"\b(operational update|quarterly production|production and sales report|quarterly report|quarterly investor report|drilling results|mining production|fleet update|production report|business update|commercial update|suspension of operations|liquid helium production)\b",
            0.88,
            False
        ),
        (
            ControlledEventType.REGULATORY_AND_LEGAL,
            r"\b(competition commission|tribunal|litigation|legal proceedings|regulatory approval|sanction|sarb approval|stablecoin regulation|licence|investigation)\b",
            0.89,
            True
        ),
        (
            ControlledEventType.DEBT_AND_FUNDING,
            r"\b(domestic medium term note|dmtn|bond tap|refinancing|credit facility|revolving credit|syndicated loan|debt maturity|note issuance|tier 1|tier 2|tier-1|tier-2|notes|debentures|partial redemption|final redemption|redemption of|early redemption|interest payment|interest notification)\b",
            0.90,
            False
        ),
        (
            ControlledEventType.LISTING_SUSPENSION_TERMINATION,
            r"\b(termination of listing|suspension of (trading|listing)|delisting|de[- ]listing|partial de[- ]listing|new listing|inward listing|secondary listing|listing of new financial instrument|new financial instrument listing|listing of additional)\b",
            0.96,
            True
        )
    ]

    DATE_PATTERNS = [
        r"\b(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})\b",
        r"\b(\d{4}-\d{2}-\d{2})\b"
    ]

    @classmethod
    def make_cache_key(cls, headline: str, ticker: str = "") -> str:
        norm_hl = re.sub(r"\s+", " ", (headline or "").strip().lower())
        norm_tk = (ticker or "").strip().upper()
        payload = f"{norm_tk}||{norm_hl}"
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]

    @classmethod
    def make_headline_only_key(cls, headline: str) -> str:
        norm_hl = re.sub(r"\s+", " ", (headline or "").strip().lower())
        return "hl_" + hashlib.sha256(norm_hl.encode("utf-8")).hexdigest()[:24]

    @classmethod
    def _ensure_cache_loaded(cls) -> None:
        if cls._cache_loaded:
            return
        with cls._cache_lock:
            if cls._cache_loaded:
                return
            if os.path.isfile(cls.CACHE_FILE_PATH):
                try:
                    with open(cls.CACHE_FILE_PATH, "r", encoding="utf-8") as fh:
                        data = json.load(fh)
                        if isinstance(data, dict):
                            cls._mem_cache = data.get("entries", data)
                except Exception as exc:
                    logger.warning("Could not read LLM classification cache: %s", exc)
            cls._cache_loaded = True

    @classmethod
    def reload_cache(cls) -> int:
        with cls._cache_lock:
            cls._cache_loaded = False
            cls._mem_cache = {}
        cls._ensure_cache_loaded()
        return len(cls._mem_cache)

    @classmethod
    def _save_cache(cls) -> None:
        with cls._cache_lock:
            tmp_path = cls.CACHE_FILE_PATH + ".tmp"
            payload = {
                "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "taxonomy_version": "2.0-llm",
                "total_cached": len(cls._mem_cache),
                "entries": cls._mem_cache,
            }
            try:
                with open(tmp_path, "w", encoding="utf-8") as fh:
                    json.dump(payload, fh, indent=2, ensure_ascii=False)
                os.replace(tmp_path, cls.CACHE_FILE_PATH)
            except Exception as exc:
                logger.warning("Could not persist LLM classification cache: %s", exc)

    @classmethod
    def normalize_category(cls, raw_cat: Optional[str]) -> str:
        if not raw_cat:
            return ControlledEventType.OTHER_OR_UNCLASSIFIED.value
        cleaned = str(raw_cat).strip()
        if cleaned in VALID_EVENT_SET:
            return cleaned
        mapped = CANONICAL_EVENT_LOOKUP.get(cleaned.lower())
        if mapped:
            return mapped
        for valid in VALID_EVENT_CATEGORIES:
            if valid.lower() in cleaned.lower() or cleaned.lower() in valid.lower():
                return valid
        return ControlledEventType.OTHER_OR_UNCLASSIFIED.value

    @classmethod
    def has_llm_credentials(cls) -> bool:
        if os.environ.get("SENS_DISABLE_LIVE_LLM", "").strip() in ("1", "true", "TRUE", "yes"):
            return False
        return bool(os.environ.get("OPENAI_API_KEY") or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY"))

    @classmethod
    def _call_openai_batch(cls, batch: List[Dict[str, Any]], timeout_sec: int = 35) -> Optional[Tuple[List[Dict[str, Any]], str]]:
        api_key = os.environ.get("OPENAI_API_KEY", "").strip()
        if not api_key:
            return None
        model = os.environ.get("SENS_OPENAI_MODEL", "gpt-4.1-mini").strip()
        user_items = []
        for idx, item in enumerate(batch):
            hl = (item.get("headline") or item.get("title") or "").strip()
            bt = (item.get("body_text") or item.get("content") or item.get("summary") or "").strip()
            user_items.append({
                "idx": idx,
                "ticker": (item.get("ticker") or item.get("companyTicker") or "").strip(),
                "source": (item.get("source") or item.get("sourceName") or "JSE SENS").strip(),
                "headline": hl[:300],
                "excerpt": bt[:320]
            })

        body = json.dumps({
            "model": model,
            "temperature": 0.0,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": LLM_SYSTEM_PROMPT},
                {"role": "user", "content": json.dumps({"announcements": user_items}, ensure_ascii=False)}
            ]
        }).encode("utf-8")

        req = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=body,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            resp_json = json.loads(resp.read().decode("utf-8"))
            content_str = resp_json["choices"][0]["message"]["content"]
            parsed = json.loads(content_str)
            results = parsed.get("results") if isinstance(parsed, dict) else parsed
            if isinstance(results, list):
                return results, f"OpenAI {model}"
        return None

    @classmethod
    def _call_gemini_batch(cls, batch: List[Dict[str, Any]], timeout_sec: int = 35) -> Optional[Tuple[List[Dict[str, Any]], str]]:
        api_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        if not api_key:
            return None
        model = os.environ.get("SENS_GEMINI_MODEL", "gemini-3.8-flash").strip()
        user_items = []
        for idx, item in enumerate(batch):
            hl = (item.get("headline") or item.get("title") or "").strip()
            bt = (item.get("body_text") or item.get("content") or item.get("summary") or "").strip()
            user_items.append({
                "idx": idx,
                "ticker": (item.get("ticker") or item.get("companyTicker") or "").strip(),
                "source": (item.get("source") or item.get("sourceName") or "JSE SENS").strip(),
                "headline": hl[:300],
                "excerpt": bt[:320]
            })

        prompt_text = f"{LLM_SYSTEM_PROMPT}\n\nINPUT ANNOUNCEMENTS:\n{json.dumps({'announcements': user_items}, ensure_ascii=False)}"
        body = json.dumps({
            "contents": [{"parts": [{"text": prompt_text}]}],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.0
            }
        }).encode("utf-8")

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        req = urllib.request.Request(
            url,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST"
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            resp_json = json.loads(resp.read().decode("utf-8"))
            text = resp_json["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(text)
            results = parsed.get("results") if isinstance(parsed, dict) else parsed
            if isinstance(results, list):
                return results, f"Gemini {model}"
        return None

    @classmethod
    def _invoke_llm_batch(cls, batch: List[Dict[str, Any]]) -> Optional[Tuple[List[Dict[str, Any]], str]]:
        """Invokes primary configured LLM provider with automatic secondary provider failover."""
        providers = [cls._call_openai_batch, cls._call_gemini_batch]
        if os.environ.get("SENS_PREFERRED_LLM", "").lower() == "gemini":
            providers = [cls._call_gemini_batch, cls._call_openai_batch]

        for call_fn in providers:
            try:
                out = call_fn(batch)
                if out and out[0]:
                    return out
            except Exception as exc:
                logger.warning("LLM batch provider notice (%s): %s", call_fn.__name__, exc)
        return None

    @classmethod
    def _classify_by_rules(
        cls,
        headline: str,
        body_text: str = "",
        source_flag_price_sensitive: Optional[bool] = None
    ) -> Dict[str, Any]:
        """Deterministic JSE regulatory fallback rules when LLM is disabled or unreachable."""
        combined_text = f"{headline}\n{body_text}".lower()
        hl_lower = (headline or "").lower()

        # Subtle JSE materiality refinements for routine notices
        is_routine_listing = bool(re.search(r"\b(listing of additional|partial de[- ]listing of actively managed|cancellation of s\d+\s+new financial instrument)\b", hl_lower))
        is_routine_availability = bool(re.search(r"\bnotice of availability of (integrated annual report|annual financial statements)\b", hl_lower))
        is_daily_own_shares = bool(re.search(r"\btransactions? in own shares\b", hl_lower))
        is_mine_halt = bool(re.search(r"\b(suspension of operations|temporary suspension)\b", hl_lower))

        for event_type, pattern, confidence, default_price_sens in cls.TAXONOMY_RULES:
            if re.search(pattern, hl_lower):
                ps = default_price_sens
                if is_routine_listing or is_routine_availability or is_daily_own_shares:
                    ps = False
                elif is_mine_halt:
                    ps = True
                if source_flag_price_sensitive is not None:
                    ps = source_flag_price_sensitive
                return {
                    "category": event_type.value,
                    "confidence": confidence,
                    "price_sensitive": bool(ps),
                    "sentiment": "Neutral",
                    "rationale": f"Matched JSE regulatory headline pattern for {event_type.value}.",
                    "provenance": "Headline Regex Rule Match",
                    "extracted_dates": cls.extract_dates(combined_text)
                }

        for event_type, pattern, confidence, default_price_sens in cls.TAXONOMY_RULES:
            if re.search(pattern, combined_text):
                ps = source_flag_price_sensitive if source_flag_price_sensitive is not None else default_price_sens
                return {
                    "category": event_type.value,
                    "confidence": round(confidence * 0.88, 2),
                    "price_sensitive": bool(ps),
                    "sentiment": "Neutral",
                    "rationale": f"Matched JSE disclosure body text pattern for {event_type.value}.",
                    "provenance": "Body Text Pattern Match (Provisional)",
                    "extracted_dates": cls.extract_dates(combined_text)
                }

        price_sens = bool(source_flag_price_sensitive) if source_flag_price_sensitive is not None else False
        return {
            "category": ControlledEventType.OTHER_OR_UNCLASSIFIED.value,
            "confidence": 0.40,
            "price_sensitive": price_sens,
            "sentiment": "Neutral",
            "rationale": "No specific structured JSE corporate event trigger identified.",
            "provenance": "Unclassified Fallback",
            "extracted_dates": cls.extract_dates(combined_text)
        }

    @classmethod
    def classify_announcements_batch(
        cls,
        items: List[Dict[str, Any]],
        force_llm: bool = False,
        batch_size: int = 35,
        max_workers: int = 6
    ) -> Dict[str, Dict[str, Any]]:
        """
        Classifies a list of SENS announcements using the LLM taxonomy classifier.
        Uses persistent SHA-256 caching so previously classified announcements resolve
        instantly while all new/future SENS announcements are classified in parallel LLM batches.
        Returns a dict mapping item cache_key -> classification result dict.
        """
        cls._ensure_cache_loaded()
        results_by_key: Dict[str, Dict[str, Any]] = {}
        uncached_by_key: Dict[str, Dict[str, Any]] = {}

        for item in items:
            hl = (item.get("headline") or item.get("title") or "").strip()
            tk = (item.get("ticker") or item.get("companyTicker") or item.get("company_ticker") or "").strip()
            bt = (item.get("body_text") or item.get("content") or item.get("summary") or "").strip()
            ckey = cls.make_cache_key(hl, tk)
            hl_key = cls.make_headline_only_key(hl)

            if not force_llm:
                cached = cls._mem_cache.get(ckey) or cls._mem_cache.get(hl_key)
                if cached and cached.get("category") in VALID_EVENT_SET:
                    entry = dict(cached)
                    entry["extracted_dates"] = cls.extract_dates(f"{hl}\n{bt}".lower())
                    results_by_key[ckey] = entry
                    continue

            if ckey not in uncached_by_key:
                uncached_by_key[ckey] = {
                    "cache_key": ckey,
                    "hl_key": hl_key,
                    "headline": hl,
                    "body_text": bt,
                    "ticker": tk,
                    "source": item.get("sourceName") or item.get("source") or "JSE SENS"
                }

        if uncached_by_key and cls.has_llm_credentials():
            pending_list = list(uncached_by_key.values())
            batches = [pending_list[i:i + batch_size] for i in range(0, len(pending_list), batch_size)]
            logger.info(
                "Classifying %d new SENS announcements via LLM taxonomy engine (%d batch(es))...",
                len(pending_list), len(batches)
            )
            cache_mutated = False

            with ThreadPoolExecutor(max_workers=min(max_workers, max(1, len(batches)))) as pool:
                future_to_batch = {pool.submit(cls._invoke_llm_batch, b): b for b in batches}
                for fut in as_completed(future_to_batch):
                    batch = future_to_batch[fut]
                    llm_out = None
                    try:
                        llm_out = fut.result()
                    except Exception as exc:
                        logger.warning("LLM batch worker exception: %s", exc)

                    if llm_out:
                        llm_rows, model_label = llm_out
                        idx_map = {}
                        for r in llm_rows:
                            if isinstance(r, dict) and "idx" in r:
                                try:
                                    idx_map[int(r["idx"])] = r
                                except Exception:
                                    pass

                        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                        for i, src_item in enumerate(batch):
                            r = idx_map.get(i)
                            if not r:
                                continue
                            cat = cls.normalize_category(r.get("category"))
                            raw_conf = float(r.get("confidence", 0.92))
                            conf = min(max(raw_conf, 0.0), 1.0)
                            if cat == ControlledEventType.OTHER_OR_UNCLASSIFIED.value:
                                conf = min(conf, 0.45)

                            sent = str(r.get("sentiment") or "Neutral").strip().capitalize()
                            if sent not in ("Positive", "Neutral", "Negative"):
                                sent = "Neutral"

                            entry = {
                                "category": cat,
                                "confidence": round(conf, 2),
                                "price_sensitive": False if cat == ControlledEventType.OTHER_OR_UNCLASSIFIED.value else bool(r.get("price_sensitive", False)),
                                "sentiment": sent,
                                "resolved_ticker": str(r.get("resolved_ticker") or src_item["ticker"] or "").strip().upper(),
                                "issuer_type": str(r.get("issuer_type") or "company").strip().lower(),
                                "rationale": str(r.get("rationale") or "").strip(),
                                "model": model_label,
                                "provenance": f"LLM Taxonomy Classifier ({model_label})",
                                "classified_at": now_iso,
                            }
                            with cls._cache_lock:
                                cls._mem_cache[src_item["cache_key"]] = entry
                                cls._mem_cache[src_item["hl_key"]] = entry
                            cache_mutated = True

                            full_entry = dict(entry)
                            full_entry["extracted_dates"] = cls.extract_dates(f"{src_item['headline']}\n{src_item['body_text']}".lower())
                            results_by_key[src_item["cache_key"]] = full_entry

            if cache_mutated:
                cls._save_cache()

        # Fallback for any remaining items (e.g. offline mode or transient timeout)
        for ckey, src_item in uncached_by_key.items():
            if ckey not in results_by_key:
                results_by_key[ckey] = cls._classify_by_rules(
                    headline=src_item["headline"],
                    body_text=src_item["body_text"]
                )

        return results_by_key

    @classmethod
    def classify_announcement(
        cls,
        headline: str,
        body_text: str = "",
        source_flag_price_sensitive: Optional[bool] = None,
        ticker: str = "",
        use_llm: Optional[bool] = None
    ) -> Dict[str, Any]:
        """
        Classifies a single SENS announcement against the 16-class controlled taxonomy.
        Checks persistent LLM cache first, invokes LLM when enabled, and falls back to rules if offline.
        """
        cls._ensure_cache_loaded()
        ckey = cls.make_cache_key(headline, ticker)
        hl_key = cls.make_headline_only_key(headline)

        cached = cls._mem_cache.get(ckey) or cls._mem_cache.get(hl_key)
        if cached and cached.get("category") in VALID_EVENT_SET:
            res = dict(cached)
            if source_flag_price_sensitive is not None:
                res["price_sensitive"] = bool(source_flag_price_sensitive)
            if res["category"] == ControlledEventType.OTHER_OR_UNCLASSIFIED.value:
                res["confidence"] = min(float(res.get("confidence", 0.40)), 0.48)
            res["extracted_dates"] = cls.extract_dates(f"{headline}\n{body_text}".lower())
            return res

        allow_llm = cls.has_llm_credentials() if use_llm is None else (bool(use_llm) and cls.has_llm_credentials())
        if allow_llm:
            batch_res = cls.classify_announcements_batch([{
                "headline": headline,
                "body_text": body_text,
                "ticker": ticker
            }], batch_size=1, max_workers=1)
            if ckey in batch_res:
                res = dict(batch_res[ckey])
                if source_flag_price_sensitive is not None:
                    res["price_sensitive"] = bool(source_flag_price_sensitive)
                return res

        return cls._classify_by_rules(headline, body_text, source_flag_price_sensitive)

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
