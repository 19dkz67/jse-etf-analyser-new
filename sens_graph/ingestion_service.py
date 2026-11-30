"""
sens_graph/ingestion_service.py
SENS Announcement Ingestion Pipeline, Deduplication, Audit Tracking,
and Canonical JSE Category & Holdings Seed Fixtures.
"""

import hashlib
import html as html_lib
import json
import logging
import os
import re
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone

from .classification_service import SENSClassificationService
from .models import ControlledEventType

logger = logging.getLogger("sens_graph.ingestion")

# Authoritative metadata for listed JSE issuers frequently disclosing on SENS
KNOWN_TICKER_META = {
    "HAR": {"name": "Harmony Gold Mining Company Ltd", "category": "JSE-RES", "isin": "ZAE000015228"},
    "ARI": {"name": "African Rainbow Minerals Ltd", "category": "JSE-RES", "isin": "ZAE000054045"},
    "ANG": {"name": "AngloGold Ashanti plc", "category": "JSE-RES", "isin": "GB00BRXH2664"},
    "AMS": {"name": "Anglo American Platinum Ltd", "category": "JSE-RES", "isin": "ZAE000013181"},
    "IMP": {"name": "Impala Platinum Holdings Ltd", "category": "JSE-RES", "isin": "ZAE000083648"},
    "NPH": {"name": "Northam Platinum Holdings Ltd", "category": "JSE-RES", "isin": "ZAE000298253"},
    "SSW": {"name": "Sibanye Stillwater Ltd", "category": "JSE-RES", "isin": "ZAE000259701"},
    "GLN": {"name": "Glencore plc", "category": "JSE-RES", "isin": "JE00B4T3BW64"},
    "BHP": {"name": "BHP Group Limited", "category": "JSE-RES", "isin": "AU000000BHP4"},
    "KIO": {"name": "Kumba Iron Ore Ltd", "category": "JSE-RES", "isin": "ZAE000085346"},
    "EXX": {"name": "Exxaro Resources Ltd", "category": "JSE-RES", "isin": "ZAE000084992"},
    "S32": {"name": "South32 Limited", "category": "JSE-RES", "isin": "AU000000S320"},
    "DRD": {"name": "DRDGOLD Limited", "category": "JSE-RES", "isin": "ZAE000058723"},
    "PAN": {"name": "Pan African Resources plc", "category": "JSE-RES", "isin": "GB0004300496"},
    "THA": {"name": "Thungela Resources Ltd", "category": "JSE-ENGY", "isin": "ZAE000296554"},
    "MNP": {"name": "Mondi plc", "category": "JSE-IND", "isin": "GB00BMWC6P49"},
    "SAP": {"name": "Sappi Limited", "category": "JSE-IND", "isin": "ZAE000006284"},
    "PRX": {"name": "Prosus N.V.", "category": "JSE-TECH", "isin": "NL0013654783"},
    "BYI": {"name": "Bytes Technology Group Plc", "category": "JSE-TECH", "isin": "GB00BMH18Q19"},
    "IOC": {"name": "IOCO Ltd", "category": "JSE-TECH", "isin": "ZAE000259701"},
    "DTC": {"name": "Datatec Limited", "category": "JSE-TECH", "isin": "ZAE000017745"},
    "KRO": {"name": "Karooooo Ltd", "category": "JSE-TECH", "isin": "SGXZ19450089"},
    "HLM": {"name": "Hulamin Ltd", "category": "JSE-IND", "isin": "ZAE000096210"},
    "MPT": {"name": "Mpact Ltd", "category": "JSE-IND", "isin": "ZAE000156501"},
    "BVT": {"name": "The Bidvest Group Limited", "category": "JSE-IND", "isin": "ZAE000117321"},
    "BAW": {"name": "Barloworld Limited", "category": "JSE-IND", "isin": "ZAE000026639"},
    "WBO": {"name": "Wilson Bayly Holmes-Ovcon Ltd", "category": "JSE-IND", "isin": "ZAE000009932"},
    "RBX": {"name": "Raubex Group Ltd", "category": "JSE-IND", "isin": "ZAE000093100"},
    "KAP": {"name": "KAP Limited", "category": "JSE-IND", "isin": "ZAE000171963"},
    "SPG": {"name": "Super Group Ltd", "category": "JSE-IND", "isin": "ZAE000161832"},
    "RMH": {"name": "RMB Holdings Ltd", "category": "JSE-FIN", "isin": "ZAE000014050"},
    "KST": {"name": "PSG Financial Services Ltd", "category": "JSE-FIN", "isin": "ZAE000213880"},
    "FGL": {"name": "Finbond Group Ltd", "category": "JSE-FIN", "isin": "ZAE000138095"},
    "JSE": {"name": "JSE Limited", "category": "JSE-FIN", "isin": "ZAE000079711"},
    "DSY": {"name": "Discovery Limited", "category": "JSE-FIN", "isin": "ZAE000022331"},
    "OUT": {"name": "OUTsurance Group Limited", "category": "JSE-FIN", "isin": "ZAE000314084"},
    "OMU": {"name": "Old Mutual Limited", "category": "JSE-FIN", "isin": "ZAE000255360"},
    "INL": {"name": "Investec Limited", "category": "JSE-FIN", "isin": "ZAE000081949"},
    "INP": {"name": "Investec plc", "category": "JSE-FIN", "isin": "GB00B17BBQ50"},
    "SNT": {"name": "Santam Limited", "category": "JSE-FIN", "isin": "ZAE000093779"},
    "MTM": {"name": "Momentum Group Limited", "category": "JSE-FIN", "isin": "ZAE000269890"},
    "QLT": {"name": "Quilter plc", "category": "JSE-FIN", "isin": "GB00BNHSJN34"},
    "N91": {"name": "Ninety One plc", "category": "JSE-FIN", "isin": "GB00BJHPLV88"},
    "CML": {"name": "Coronation Fund Managers Ltd", "category": "JSE-FIN", "isin": "ZAE000047353"},
    "ISO": {"name": "ASP Isotopes Inc.", "category": "JSE-ENGY", "isin": "US00191L1089"},
    "MKR": {"name": "Montauk Renewables Inc.", "category": "JSE-ENGY", "isin": "US61218C1036"},
    "CLS": {"name": "Clicks Group Ltd", "category": "JSE-CONS", "isin": "ZAE000134854"},
    "PIK": {"name": "Pick n Pay Stores Ltd", "category": "JSE-CONS", "isin": "ZAE000005443"},
    "LEW": {"name": "Lewis Group Ltd", "category": "JSE-CONS", "isin": "ZAE000058236"},
    "BTI": {"name": "British American Tobacco plc", "category": "JSE-CONS", "isin": "GB0002875804"},
    "MRP": {"name": "Mr Price Group Ltd", "category": "JSE-CONS", "isin": "ZAE000200457"},
    "WHL": {"name": "Woolworths Holdings Limited", "category": "JSE-CONS", "isin": "ZAE000063863"},
    "TFG": {"name": "The Foschini Group Limited", "category": "JSE-CONS", "isin": "ZAE000148466"},
    "TRU": {"name": "Truworths International Ltd", "category": "JSE-CONS", "isin": "ZAE000028296"},
    "PPH": {"name": "Pepkor Holdings Limited", "category": "JSE-CONS", "isin": "ZAE000259479"},
    "SPP": {"name": "The SPAR Group Ltd", "category": "JSE-CONS", "isin": "ZAE000058517"},
    "TBS": {"name": "Tiger Brands Limited", "category": "JSE-CONS", "isin": "ZAE000071080"},
    "AVI": {"name": "AVI Limited", "category": "JSE-CONS", "isin": "ZAE000049433"},
    "ANH": {"name": "Anheuser-Busch InBev SA/NV", "category": "JSE-CONS", "isin": "BE0974293251"},
    "APN": {"name": "Aspen Pharmacare Holdings Ltd", "category": "JSE-HEALTH", "isin": "ZAE000066692"},
    "NTC": {"name": "Netcare Limited", "category": "JSE-HEALTH", "isin": "ZAE000011953"},
    "LHC": {"name": "Life Healthcare Group Holdings Ltd", "category": "JSE-HEALTH", "isin": "ZAE000145892"},
    "ADC": {"name": "Adcock Ingram Holdings Ltd", "category": "JSE-HEALTH", "isin": "ZAE000123436"},
    "SRI": {"name": "Supermarket Income REIT plc", "category": "JSE-PROP", "isin": "GB00BF3CRW59"},
    "PHP": {"name": "Primary Health Properties plc", "category": "JSE-PROP", "isin": "GB00BYMTC585"},
    "SRE": {"name": "Sirius Real Estate Ltd", "category": "JSE-PROP", "isin": "GG00B1W3VF54"},
    "HYP": {"name": "Hyprop Investments Ltd", "category": "JSE-PROP", "isin": "ZAE000190724"},
    "EQU": {"name": "Equites Property Fund Ltd", "category": "JSE-PROP", "isin": "ZAE000188843"},
    "FFB": {"name": "Fortress Real Estate Investments Ltd", "category": "JSE-PROP", "isin": "ZAE000248506"},
    "EMI": {"name": "Emira Property Fund Ltd", "category": "JSE-PROP", "isin": "ZAE000203063"},
    "SAC": {"name": "SA Corporate Real Estate Ltd", "category": "JSE-PROP", "isin": "ZAE000203238"},
    "MSP": {"name": "MAS P.L.C.", "category": "JSE-PROP", "isin": "VGG5884M1041"},
    "SSS": {"name": "Stor-Age Property REIT Ltd", "category": "JSE-PROP", "isin": "ZAE000208963"},
    "TKG": {"name": "Telkom SA SOC Limited", "category": "JSE-TEL", "isin": "ZAE000044897"},
    "BLU": {"name": "Blue Label Telecoms Ltd", "category": "JSE-TEL", "isin": "ZAE000109088"},
    "MCG": {"name": "MultiChoice Group Limited", "category": "JSE-TEL", "isin": "ZAE000265971"},
    "REM": {"name": "Remgro Limited", "category": "JSE-DIV", "isin": "ZAE000026480"},
    "RNI": {"name": "Reinet Investments S.C.A.", "category": "JSE-DIV", "isin": "LU0383812293"},
    "HCI": {"name": "Hosken Consolidated Investments Ltd", "category": "JSE-DIV", "isin": "ZAE000003257"},
    "TSG": {"name": "Tsogo Sun Limited", "category": "JSE-CONS", "isin": "ZAE000273116"},
    "IVT": {"name": "Invicta Holdings Limited", "category": "JSE-IND", "isin": "ZAE000029773"},
    "ART": {"name": "Argent Industrial Limited", "category": "JSE-IND", "isin": "ZAE000019188"},
    "ISA": {"name": "ISA Holdings Limited", "category": "JSE-TECH", "isin": "ZAE000067344"},
    "WEZ": {"name": "Wesizwe Platinum Limited", "category": "JSE-RES", "isin": "ZAE000075859"},
    "SKA": {"name": "Shuka Minerals plc", "category": "JSE-RES", "isin": "GB00BN47NP01"},
    "XII": {"name": "Numeral Limited", "category": "JSE-TECH", "isin": "ZAE000334439"},
    "GCT": {"name": "Greencoat Renewables plc", "category": "JSE-ENGY", "isin": "IE00BF2NR112"}
}

# Complete authoritative mapping of constituent holding names in the JSE ETF database
# to listed Securities, Issuers/Companies, Exchanges, and ICB Categories.
HOLDING_TO_SECURITY_MAP = {
    "ASML Holding NV": {"ticker": "ASML", "security_key": "NASDAQ:ASML", "exchange": "NASDAQ", "isin": "NL0010273215", "currency": "USD", "company_name": "ASML Holding N.V.", "category": "JSE-TECH", "instrument_type": "Ordinary Shares", "country": "Netherlands"},
    "Absa Bank NCD (Cash Certificate)": {"ticker": "NCD-ABG", "security_key": "JSE:NCD-ABG", "exchange": "JSE", "isin": "ZAG000100001", "currency": "ZAR", "company_name": "Absa Bank Negotiable Certificate of Deposit", "category": "JSE-FIN", "instrument_type": "Money Market Instrument", "country": "South Africa"},
    "Absa Group Ltd": {"ticker": "ABG", "security_key": "JSE:ABG", "exchange": "JSE", "isin": "ZAE000255915", "currency": "ZAR", "company_name": "Absa Group Limited", "category": "JSE-FIN", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Alibaba Group Holding Ltd": {"ticker": "BABA", "security_key": "NYSE:BABA", "exchange": "NYSE", "isin": "US01609W1027", "currency": "USD", "company_name": "Alibaba Group Holding Limited", "category": "JSE-TECH", "instrument_type": "American Depositary Share", "country": "Cayman Islands"},
    "Alphabet Inc Class A": {"ticker": "GOOGL", "security_key": "NASDAQ:GOOGL", "exchange": "NASDAQ", "isin": "US02079K3059", "currency": "USD", "company_name": "Alphabet Inc.", "category": "JSE-TECH", "instrument_type": "Class A Common Stock", "country": "United States"},
    "Amazon.com Inc": {"ticker": "AMZN", "security_key": "NASDAQ:AMZN", "exchange": "NASDAQ", "isin": "US0231351067", "currency": "USD", "company_name": "Amazon.com, Inc.", "category": "JSE-CONS", "instrument_type": "Common Stock", "country": "United States"},
    "Anglo American PLC": {"ticker": "AGL", "security_key": "JSE:AGL", "exchange": "JSE", "isin": "GB00B1XZS820", "currency": "ZAR", "company_name": "Anglo American plc", "category": "JSE-RES", "instrument_type": "Ordinary Shares", "country": "United Kingdom"},
    "Apple Inc": {"ticker": "AAPL", "security_key": "NASDAQ:AAPL", "exchange": "NASDAQ", "isin": "US0378331005", "currency": "USD", "company_name": "Apple Inc.", "category": "JSE-TECH", "instrument_type": "Common Stock", "country": "United States"},
    "Attacq Ltd": {"ticker": "ATT", "security_key": "JSE:ATT", "exchange": "JSE", "isin": "ZAE000177218", "currency": "ZAR", "company_name": "Attacq Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"},
    "Berkshire Hathaway Inc Class B": {"ticker": "BRK.B", "security_key": "NYSE:BRK.B", "exchange": "NYSE", "isin": "US0846707026", "currency": "USD", "company_name": "Berkshire Hathaway Inc.", "category": "JSE-DIV", "instrument_type": "Class B Common Stock", "country": "United States"},
    "Bid Corp Ltd": {"ticker": "BID", "security_key": "JSE:BID", "exchange": "JSE", "isin": "ZAE000216537", "currency": "ZAR", "company_name": "Bid Corporation Limited", "category": "JSE-CONS", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Broadcom Inc": {"ticker": "AVGO", "security_key": "NASDAQ:AVGO", "exchange": "NASDAQ", "isin": "US11135F1012", "currency": "USD", "company_name": "Broadcom Inc.", "category": "JSE-TECH", "instrument_type": "Common Stock", "country": "United States"},
    "Capitec Bank Holdings Ltd": {"ticker": "CPI", "security_key": "JSE:CPI", "exchange": "JSE", "isin": "ZAE000035861", "currency": "ZAR", "company_name": "Capitec Bank Holdings Limited", "category": "JSE-FIN", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Cie Financiere Richemont SA": {"ticker": "CFR", "security_key": "JSE:CFR", "exchange": "JSE", "isin": "CH0210483332", "currency": "ZAR", "company_name": "Compagnie Financière Richemont SA", "category": "JSE-CONS", "instrument_type": "Depository Receipts", "country": "Switzerland"},
    "Eli Lilly & Co": {"ticker": "LLY", "security_key": "NYSE:LLY", "exchange": "NYSE", "isin": "US5324571083", "currency": "USD", "company_name": "Eli Lilly and Company", "category": "JSE-HEALTH", "instrument_type": "Common Stock", "country": "United States"},
    "Equinix Inc REIT (US)": {"ticker": "EQIX", "security_key": "NASDAQ:EQIX", "exchange": "NASDAQ", "isin": "US29444U7000", "currency": "USD", "company_name": "Equinix, Inc.", "category": "JSE-PROP", "instrument_type": "REIT Common Stock", "country": "United States"},
    "Equites Land Corp Ltd": {"ticker": "EQU", "security_key": "JSE:EQU", "exchange": "JSE", "isin": "ZAE000188843", "currency": "ZAR", "company_name": "Equites Property Fund Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"},
    "FirstRand Bank NCD (Cash Certificate)": {"ticker": "NCD-FSR", "security_key": "JSE:NCD-FSR", "exchange": "JSE", "isin": "ZAG000100002", "currency": "ZAR", "company_name": "FirstRand Bank Negotiable Certificate of Deposit", "category": "JSE-FIN", "instrument_type": "Money Market Instrument", "country": "South Africa"},
    "FirstRand Ltd": {"ticker": "FSR", "security_key": "JSE:FSR", "exchange": "JSE", "isin": "ZAE000066304", "currency": "ZAR", "company_name": "FirstRand Limited", "category": "JSE-FIN", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Fortress Real Estate Inv B": {"ticker": "FFB", "security_key": "JSE:FFB", "exchange": "JSE", "isin": "ZAE000248506", "currency": "ZAR", "company_name": "Fortress Real Estate Investments Limited B", "category": "JSE-PROP", "instrument_type": "B Ordinary Shares", "country": "South Africa"},
    "Gold Fields Ltd": {"ticker": "GFI", "security_key": "JSE:GFI", "exchange": "JSE", "isin": "ZAE000018123", "currency": "ZAR", "company_name": "Gold Fields Limited", "category": "JSE-RES", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Growthpoint Properties Ltd": {"ticker": "GRT", "security_key": "JSE:GRT", "exchange": "JSE", "isin": "ZAE000179420", "currency": "ZAR", "company_name": "Growthpoint Properties Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"},
    "Hyprop Investments Ltd": {"ticker": "HYP", "security_key": "JSE:HYP", "exchange": "JSE", "isin": "ZAE000190724", "currency": "ZAR", "company_name": "Hyprop Investments Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"},
    "Impala Platinum Holdings Ltd": {"ticker": "IMP", "security_key": "JSE:IMP", "exchange": "JSE", "isin": "ZAE000083648", "currency": "ZAR", "company_name": "Impala Platinum Holdings Limited", "category": "JSE-RES", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "JPMorgan Chase & Co": {"ticker": "JPM", "security_key": "NYSE:JPM", "exchange": "NYSE", "isin": "US46625H1005", "currency": "USD", "company_name": "JPMorgan Chase & Co.", "category": "JSE-FIN", "instrument_type": "Common Stock", "country": "United States"},
    "Liquid Settlement Cash Reserve": {"ticker": "CASH", "security_key": "JSE:CASH", "exchange": "JSE", "isin": "ZAE000000000", "currency": "ZAR", "company_name": "Liquid Settlement Cash Reserve", "category": "JSE-FIN", "instrument_type": "Cash & Call Deposits", "country": "South Africa"},
    "MTN Group Ltd": {"ticker": "MTN", "security_key": "JSE:MTN", "exchange": "JSE", "isin": "ZAE000042164", "currency": "ZAR", "company_name": "MTN Group Limited", "category": "JSE-TEL", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Meta Platforms Inc Class A": {"ticker": "META", "security_key": "NASDAQ:META", "exchange": "NASDAQ", "isin": "US30303M1027", "currency": "USD", "company_name": "Meta Platforms, Inc.", "category": "JSE-TECH", "instrument_type": "Class A Common Stock", "country": "United States"},
    "Microsoft Corp": {"ticker": "MSFT", "security_key": "NASDAQ:MSFT", "exchange": "NASDAQ", "isin": "US5949181045", "currency": "USD", "company_name": "Microsoft Corporation", "category": "JSE-TECH", "instrument_type": "Common Stock", "country": "United States"},
    "NEPI Rockcastle N.V.": {"ticker": "NRP", "security_key": "JSE:NRP", "exchange": "JSE", "isin": "NL0015000RT3", "currency": "ZAR", "company_name": "NEPI Rockcastle N.V.", "category": "JSE-PROP", "instrument_type": "Ordinary Shares", "country": "Netherlands"},
    "NVIDIA Corp": {"ticker": "NVDA", "security_key": "NASDAQ:NVDA", "exchange": "NASDAQ", "isin": "US67066G1040", "currency": "USD", "company_name": "NVIDIA Corporation", "category": "JSE-TECH", "instrument_type": "Common Stock", "country": "United States"},
    "Naspers Ltd": {"ticker": "NPN", "security_key": "JSE:NPN", "exchange": "JSE", "isin": "ZAE000158888", "currency": "ZAR", "company_name": "Naspers Limited", "category": "JSE-TECH", "instrument_type": "N Ordinary Shares", "country": "South Africa"},
    "Nedbank Group Ltd": {"ticker": "NED", "security_key": "JSE:NED", "exchange": "JSE", "isin": "ZAE000004875", "currency": "ZAR", "company_name": "Nedbank Group Limited", "category": "JSE-FIN", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Nedbank Group NCD (Cash Certificate)": {"ticker": "NCD-NED", "security_key": "JSE:NCD-NED", "exchange": "JSE", "isin": "ZAG000100003", "currency": "ZAR", "company_name": "Nedbank Group Negotiable Certificate of Deposit", "category": "JSE-FIN", "instrument_type": "Money Market Instrument", "country": "South Africa"},
    "Physical Gold London Good Delivery Bars (Vaulted)": {"ticker": "GLD-BAR", "security_key": "JSE:GLD", "exchange": "JSE", "isin": "ZAE000600001", "currency": "ZAR", "company_name": "Physical Gold London Good Delivery Bars (Vaulted)", "category": "JSE-RES", "instrument_type": "Physical Vaulted Bullion", "country": "South Africa"},
    "Physical Palladium London Good Delivery Bars (Vaulted)": {"ticker": "1NVPLL", "security_key": "JSE:1NVPLL", "exchange": "JSE", "isin": "ZAE000600003", "currency": "ZAR", "company_name": "Physical Palladium London Good Delivery Bars (Vaulted)", "category": "JSE-RES", "instrument_type": "Physical Vaulted Bullion", "country": "South Africa"},
    "Physical Platinum London Good Delivery Bars (Vaulted)": {"ticker": "1NVPLT", "security_key": "JSE:1NVPLT", "exchange": "JSE", "isin": "ZAE000600002", "currency": "ZAR", "company_name": "Physical Platinum London Good Delivery Bars (Vaulted)", "category": "JSE-RES", "instrument_type": "Physical Vaulted Bullion", "country": "South Africa"},
    "Prologis Inc REIT (US)": {"ticker": "PLD", "security_key": "NYSE:PLD", "exchange": "NYSE", "isin": "US74340W1036", "currency": "USD", "company_name": "Prologis, Inc.", "category": "JSE-PROP", "instrument_type": "REIT Common Stock", "country": "United States"},
    "RSA Sovereign Bond R186 (10.5% coupon)": {"ticker": "R186", "security_key": "JSE:R186", "exchange": "JSE", "isin": "ZAG000016320", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R186", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "RSA Sovereign Bond R2030 (8.0% coupon)": {"ticker": "R2030", "security_key": "JSE:R2030", "exchange": "JSE", "isin": "ZAG000106998", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R2030", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "RSA Sovereign Bond R2032 (8.25% coupon)": {"ticker": "R2032", "security_key": "JSE:R2032", "exchange": "JSE", "isin": "ZAG000107004", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R2032", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "RSA Sovereign Bond R2035 (8.875% coupon)": {"ticker": "R2035", "security_key": "JSE:R2035", "exchange": "JSE", "isin": "ZAG000115437", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R2035", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "RSA Sovereign Bond R2040 (9.0% coupon)": {"ticker": "R2040", "security_key": "JSE:R2040", "exchange": "JSE", "isin": "ZAG000125972", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R2040", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "RSA Sovereign Bond R2044 (8.75% coupon)": {"ticker": "R2044", "security_key": "JSE:R2044", "exchange": "JSE", "isin": "ZAG000106972", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R2044", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "RSA Sovereign Bond R2048 (8.75% coupon)": {"ticker": "R2048", "security_key": "JSE:R2048", "exchange": "JSE", "isin": "ZAG000096173", "currency": "ZAR", "company_name": "Republic of South Africa Government Bond R2048", "category": "JSE-FIN", "instrument_type": "Government Bond", "country": "South Africa"},
    "Redefine Properties Ltd": {"ticker": "RDF", "security_key": "JSE:RDF", "exchange": "JSE", "isin": "ZAE000190252", "currency": "ZAR", "company_name": "Redefine Properties Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"},
    "Refined Spot Gold Custodian Reserves": {"ticker": "KROGLD", "security_key": "JSE:KROGLD", "exchange": "JSE", "isin": "ZAE000600010", "currency": "ZAR", "company_name": "Refined Spot Gold Custodian Reserves", "category": "JSE-RES", "instrument_type": "Gold Custodian Receipts", "country": "South Africa"},
    "Refined Spot Palladium Custodian Reserves": {"ticker": "KROPLL", "security_key": "JSE:KROPLL", "exchange": "JSE", "isin": "ZAE000600012", "currency": "ZAR", "company_name": "Refined Spot Palladium Custodian Reserves", "category": "JSE-RES", "instrument_type": "Palladium Custodian Receipts", "country": "South Africa"},
    "Refined Spot Platinum Custodian Reserves": {"ticker": "KROPLT", "security_key": "JSE:KROPLT", "exchange": "JSE", "isin": "ZAE000600011", "currency": "ZAR", "company_name": "Refined Spot Platinum Custodian Reserves", "category": "JSE-RES", "instrument_type": "Platinum Custodian Receipts", "country": "South Africa"},
    "Resilient REIT Ltd": {"ticker": "RES", "security_key": "JSE:RES", "exchange": "JSE", "isin": "ZAE000209557", "currency": "ZAR", "company_name": "Resilient REIT Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"},
    "Samsung Electronics Co Ltd": {"ticker": "005930", "security_key": "KRX:005930", "exchange": "KRX", "isin": "KR7005930003", "currency": "KRW", "company_name": "Samsung Electronics Co., Ltd.", "category": "JSE-TECH", "instrument_type": "Ordinary Shares", "country": "South Korea"},
    "Sanlam Ltd": {"ticker": "SLM", "security_key": "JSE:SLM", "exchange": "JSE", "isin": "ZAE000070660", "currency": "ZAR", "company_name": "Sanlam Limited", "category": "JSE-FIN", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Sasol Ltd": {"ticker": "SOL", "security_key": "JSE:SOL", "exchange": "JSE", "isin": "ZAE000006896", "currency": "ZAR", "company_name": "Sasol Limited", "category": "JSE-ENGY", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Shoprite Holdings Ltd": {"ticker": "SHP", "security_key": "JSE:SHP", "exchange": "JSE", "isin": "ZAE000012084", "currency": "ZAR", "company_name": "Shoprite Holdings Limited", "category": "JSE-CONS", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Sibanye Stillwater Ltd": {"ticker": "SSW", "security_key": "JSE:SSW", "exchange": "JSE", "isin": "ZAE000259701", "currency": "ZAR", "company_name": "Sibanye Stillwater Limited", "category": "JSE-RES", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Sirius Real Estate Ltd": {"ticker": "SRE", "security_key": "JSE:SRE", "exchange": "JSE", "isin": "GG00B1W3VF54", "currency": "ZAR", "company_name": "Sirius Real Estate Limited", "category": "JSE-PROP", "instrument_type": "Ordinary Shares", "country": "Guernsey"},
    "Standard Bank Group Ltd": {"ticker": "SBK", "security_key": "JSE:SBK", "exchange": "JSE", "isin": "ZAE000109815", "currency": "ZAR", "company_name": "Standard Bank Group Limited", "category": "JSE-FIN", "instrument_type": "Ordinary Shares", "country": "South Africa"},
    "Standard Bank NCD (Cash Certificate)": {"ticker": "NCD-SBK", "security_key": "JSE:NCD-SBK", "exchange": "JSE", "isin": "ZAG000100004", "currency": "ZAR", "company_name": "Standard Bank Negotiable Certificate of Deposit", "category": "JSE-FIN", "instrument_type": "Money Market Instrument", "country": "South Africa"},
    "Taiwan Semiconductor Mfg Co": {"ticker": "TSM", "security_key": "NYSE:TSM", "exchange": "NYSE", "isin": "US8740391003", "currency": "USD", "company_name": "Taiwan Semiconductor Manufacturing Co Ltd", "category": "JSE-TECH", "instrument_type": "American Depositary Share", "country": "Taiwan"},
    "Tencent Holdings Ltd": {"ticker": "0700", "security_key": "HKEX:0700", "exchange": "HKEX", "isin": "KYG875721634", "currency": "HKD", "company_name": "Tencent Holdings Limited", "category": "JSE-TECH", "instrument_type": "Ordinary Shares", "country": "Cayman Islands"},
    "Tesla Inc": {"ticker": "TSLA", "security_key": "NASDAQ:TSLA", "exchange": "NASDAQ", "isin": "US88160R1014", "currency": "USD", "company_name": "Tesla, Inc.", "category": "JSE-CONS", "instrument_type": "Common Stock", "country": "United States"},
    "US 10-Year Government Notes (USD)": {"ticker": "UST10Y", "security_key": "US:UST10Y", "exchange": "US", "isin": "US912828ZT38", "currency": "USD", "company_name": "US 10-Year Treasury Notes", "category": "JSE-FIN", "instrument_type": "Sovereign Debt", "country": "United States"},
    "US short-term Treasury Bills (USD)": {"ticker": "USTB", "security_key": "US:USTB", "exchange": "US", "isin": "US912797FP35", "currency": "USD", "company_name": "US Short-Term Treasury Bills", "category": "JSE-FIN", "instrument_type": "Treasury Bills", "country": "United States"},
    "Vukile Property Fund Ltd": {"ticker": "VKE", "security_key": "JSE:VKE", "exchange": "JSE", "isin": "ZAE000180865", "currency": "ZAR", "company_name": "Vukile Property Fund Limited", "category": "JSE-PROP", "instrument_type": "REIT Ordinary Shares", "country": "South Africa"}
}


class SENSIngestionService:
    """
    Ingestion engine for JSE SENS disclosures.
    Supports cryptographic deduplication via SHA-256, classification tagging,
    and relationship linking into the Neo4j graph.
    """

    def __init__(self, neo4j_service):
        self.graph = neo4j_service
        self.last_sync_time: Optional[str] = None
        self.sync_errors: List[str] = []
        self.seen_hashes: set = set()

    @staticmethod
    def compute_content_hash(ticker: str, headline: str, publication_datetime: str) -> str:
        """Computes a unique SHA-256 hash for deduplication."""
        raw = f"{ticker}|{headline.strip().lower()}|{publication_datetime.strip()}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()

    def get_status(self) -> Dict[str, Any]:
        """Returns the ingestion service status and data freshness."""
        now = datetime.utcnow()
        freshness_secs = None
        if self.last_sync_time:
            try:
                sync_dt = datetime.fromisoformat(self.last_sync_time.replace("Z", ""))
                freshness_secs = int((now - sync_dt).total_seconds())
            except Exception:
                freshness_secs = None

        return {
            "status": "IDLE" if not self.sync_errors else "ERROR_RECOVERED",
            "last_sync": self.last_sync_time,
            "total_categories": len(self.graph._mem_categories),
            "total_companies": len(self.graph._mem_companies),
            "total_securities": len(self.graph._mem_securities),
            "total_announcements": len(self.graph._mem_announcements),
            "total_events": len(self.graph._mem_events),
            "total_etf_holdings": len(self.graph._mem_holdings),
            "recent_errors": self.sync_errors[-5:],
            "freshness_seconds": freshness_secs
        }

    @staticmethod
    def load_etf_metadata_dict() -> Dict[str, Dict[str, Any]]:
        """Loads ETF metadata (name, issuer, asset class) from local etf_database_holdings.json fixture."""
        candidates = [
            "etf_database_holdings.json",
            os.path.join(os.path.dirname(__file__), "..", "etf_database_holdings.json"),
            os.path.join(os.getcwd(), "etf_database_holdings.json")
        ]
        meta = {}
        for p in candidates:
            if os.path.isfile(p):
                try:
                    with open(p, "r", encoding="utf-8") as f:
                        data = json.load(f)
                        for item in data:
                            meta[item["ticker"]] = item
                        return meta
                except Exception as e:
                    logger.warning("Error reading ETF metadata from %s: %s", p, e)
        return meta

    def fetch_database_etf_holdings(self) -> List[Any]:
        """
        Pulls ETF constituent holdings from the application database API (/api/etf-holdings).
        Falls back to local verified etf_database_holdings.json fixture if API is unreachable.
        """
        api_url = "http://127.0.0.1:8080/api/etf-holdings"
        try:
            req = urllib.request.Request(api_url, headers={"User-Agent": "JSE-SENS-Graph/1.0"})
            with urllib.request.urlopen(req, timeout=3.0) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    if isinstance(data, list) and len(data) > 0:
                        logger.info("Successfully pulled %d constituent holdings from database API (%s)", len(data), api_url)
                        return data
        except Exception as e:
            logger.info("Database API %s not reachable (%s); falling back to verified local dump.", api_url, e)

        candidates = [
            "etf_database_holdings.json",
            os.path.join(os.path.dirname(__file__), "..", "etf_database_holdings.json"),
            os.path.join(os.getcwd(), "etf_database_holdings.json")
        ]
        for p in candidates:
            if os.path.isfile(p):
                try:
                    with open(p, "r", encoding="utf-8") as f:
                        data = json.load(f)
                        logger.info("Loaded ETF constituent holdings from verified local dump: %s", p)
                        return data
                except Exception as e:
                    logger.error("Failed to parse %s: %s", p, e)

        logger.error("Could not locate etf_database_holdings.json or query database API.")
        return []

    @staticmethod
    def _normalize_headline_key(headline: Optional[str]) -> str:
        """Exact canonicalizer from jse ai agents (unifies unicode dashes/punctuation across Moneyweb & Sharenet)."""
        raw = str(headline or "").strip().lower()
        cleaned = re.sub(r"[\u2010-\u2015\u2212\-:;|/]+", " ", raw)
        cleaned = re.sub(r"[^a-z0-9\s]", "", cleaned)
        return " ".join(cleaned.split())

    @staticmethod
    def _fetch_wire_html(url: str, timeout: int = 10) -> str:
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", errors="ignore")

    @classmethod
    def _fetch_direct_jse_ai_wires(cls, pages: int = 2, enrich_summaries: int = 10) -> List[Dict[str, Any]]:
        """
        Direct fallback using the exact `jse ai agents` Moneyweb + Sharenet live wire method
        when the Node /api/sens-data server is not yet reachable (e.g. cold boot or standalone tests).
        """
        candidates: List[Dict[str, Any]] = []
        seen_urls = set()

        # 1. Primary live wire: Moneyweb JSE SENS
        for page in range(1, max(1, pages) + 1):
            url = "https://www.moneyweb.co.za/mny_sens/" if page == 1 else f"https://www.moneyweb.co.za/mny_sens/page/{page}/"
            try:
                body = cls._fetch_wire_html(url, timeout=8)
            except Exception:
                break
            rows = re.split(r'<div\s+class="sens-row"[^>]*>', body)[1:]
            if not rows:
                break
            for row in rows:
                tm = re.search(r'<time[^>]+datetime="([^"]+)"', row)
                tk_m = re.search(r'click-a-company/([A-Z0-9]+)/', row)
                a_m = re.search(r'href="(https://www\.moneyweb\.co\.za/mny_sens/[^"]+)"[^>]*>(.*?)</a>', row, re.S)
                if not a_m:
                    continue
                link = a_m.group(1).strip()
                if link in seen_urls:
                    continue
                seen_urls.add(link)
                ticker = tk_m.group(1).upper().strip() if tk_m else ""
                headline = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", a_m.group(2))).split())
                if not ticker or not headline:
                    continue
                pub_dt = None
                if tm:
                    raw_dt = tm.group(1).strip()[:19].replace("T", " ")
                    try:
                        pub_dt = datetime.strptime(raw_dt, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
                    except ValueError:
                        pub_dt = None
                candidates.append({
                    "ticker": ticker,
                    "headline": headline,
                    "published_dt": pub_dt,
                    "url": link,
                    "wire": "Moneyweb JSE SENS",
                })

        # 2. Secondary live wire: Sharenet JSE SENS
        try:
            sn_body = cls._fetch_wire_html("https://www.sharenet.co.za/v3/sens.php", timeout=8)
            for tr in re.findall(r"<tr[^>]*>.*?</tr>", sn_body, re.S | re.I):
                m_date = re.search(r"(\d{2}:\d{2}\s*-\s*\d{1,2}\s+[A-Za-z]{3}\s+\d{4})", tr)
                m_code = re.search(r"quickshare\.php\?scode=([A-Z0-9]+)", tr)
                m_hl = re.search(r'href="(/v3/sens_display\.php[^"]+)"[^>]*>(.*?)</a>', tr, re.S)
                if not (m_date and m_code and m_hl):
                    continue
                ticker = m_code.group(1).upper().strip()
                headline = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", m_hl.group(2))).split())
                if not ticker or not headline:
                    continue
                pub_dt = None
                try:
                    raw_d = re.sub(r"\s+", " ", m_date.group(1).strip())
                    pub_dt = datetime.strptime(raw_d, "%H:%M - %d %b %Y").replace(tzinfo=timezone.utc)
                except ValueError:
                    pub_dt = None
                candidates.append({
                    "ticker": ticker,
                    "headline": headline,
                    "published_dt": pub_dt,
                    "url": "https://www.sharenet.co.za" + m_hl.group(1),
                    "wire": "Sharenet JSE SENS",
                })
        except Exception:
            pass

        # Deduplicate across wires (Moneyweb takes precedence over Sharenet)
        deduped: List[Dict[str, Any]] = []
        seen_keys = set()
        for c in candidates:
            key = (c["ticker"], cls._normalize_headline_key(c["headline"]))
            if key in seen_keys:
                continue
            seen_keys.add(key)
            deduped.append(c)

        # Concurrent Moneyweb detail excerpt enrichment
        def _grab_excerpt(entry: Dict[str, Any]):
            try:
                page_html = cls._fetch_wire_html(entry["url"], timeout=6)
                paras = re.findall(r"<p[^>]*>(.*?)</p>", page_html, re.S | re.I)
                skip_terms = ("cookie", "subscribe", "sign in", "newsletter", "all rights reserved", "disclaimer")
                useful: List[str] = []
                for p in paras:
                    txt = " ".join(html_lib.unescape(re.sub(r"<[^>]+>", " ", p)).split())
                    if len(txt) < 45 or any(st in txt.lower() for st in skip_terms):
                        continue
                    if txt not in useful:
                        useful.append(txt)
                    if len(" ".join(useful)) >= 320 or len(useful) >= 2:
                        break
                if useful:
                    return entry["url"], " ".join(useful)[:480]
            except Exception:
                pass
            return entry["url"], None

        excerpts: Dict[str, str] = {}
        mw_targets = [c for c in deduped if "moneyweb.co.za/mny_sens/" in c.get("url", "")][:max(0, enrich_summaries)]
        if mw_targets:
            with ThreadPoolExecutor(max_workers=6) as ex:
                for u, exc in ex.map(_grab_excerpt, mw_targets):
                    if exc:
                        excerpts[u] = exc

        now_dt = datetime.now(timezone.utc)
        stories: List[Dict[str, Any]] = []
        for c in deduped:
            pub = c.get("published_dt") or now_dt
            tk_val = c["ticker"]
            norm_h = cls._normalize_headline_key(c["headline"])
            sid = f"live-sens-{hashlib.sha256(f'{tk_val}:{norm_h}'.encode('utf-8')).hexdigest()[:20]}"
            summary = excerpts.get(c["url"]) or (
                f"Official JSE SENS continuous disclosure for {c['ticker']}.JO: {c['headline']}. "
                f"Retrieved live from {c['wire']}."
            )
            stories.append({
                "id": sid,
                "companyTicker": c["ticker"],
                "ticker": c["ticker"],
                "title": c["headline"],
                "headline": c["headline"],
                "summary": summary,
                "content": summary,
                "date": pub.strftime("%Y-%m-%d"),
                "timestamp": int(pub.timestamp() * 1000),
                "url": c["url"],
                "sourceName": c["wire"],
            })
        return stories

    def fetch_live_sens_data(self, force_refresh: bool = False) -> List[Dict[str, Any]]:
        """
        Pulls live SENS disclosures using the unified `jse ai agents` Moneyweb + Sharenet wire method:
          1. Unified Node API (/api/sens-data, with ?refresh=1 when force_refresh=True)
          2. Local persisted live-wire archive (cached_sens_live.json)
          3. Direct Python Moneyweb + Sharenet live-wire scrape (same method as jse ai agents)
        """
        app_port = os.getenv("PORT", "8080")
        api_url = f"http://127.0.0.1:{app_port}/api/sens-data" + ("?refresh=1" if force_refresh else "")
        try:
            req = urllib.request.Request(api_url, headers={"User-Agent": "JSE-SENS-Graph/1.0"})
            with urllib.request.urlopen(req, timeout=20.0 if force_refresh else 6.0) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    if isinstance(data, list) and len(data) > 0:
                        logger.info("Successfully pulled %d live SENS announcements from unified API (%s)", len(data), api_url)
                        return data
        except Exception as e:
            logger.info("Unified SENS API %s not reachable (%s); trying cached_sens_live.json / direct live wire.", api_url, e)

        # Fallback 1: Read shared persisted live-wire cache (cached_sens_live.json)
        if not force_refresh:
            cache_candidates = [
                os.path.join(os.path.dirname(__file__), "..", "cached_sens_live.json"),
                os.path.join(os.getcwd(), "cached_sens_live.json"),
            ]
            for p in cache_candidates:
                if os.path.isfile(p):
                    try:
                        with open(p, "r", encoding="utf-8") as f:
                            parsed = json.load(f)
                            stories = parsed.get("stories") if isinstance(parsed, dict) else parsed
                            if isinstance(stories, list) and len(stories) > 0:
                                logger.info("Loaded %d live SENS announcements from shared cache: %s", len(stories), p)
                                return stories
                    except Exception as ex:
                        logger.warning("Error reading shared SENS cache %s: %s", p, ex)

        # Fallback 2: Direct Moneyweb + Sharenet live wire scrape (exact jse ai agents method)
        if os.getenv("DISABLE_LIVE_SENS_AUTO_REFRESH", "0") != "1" and not os.getenv("PYTEST_CURRENT_TEST"):
            try:
                direct_stories = self._fetch_direct_jse_ai_wires(pages=2, enrich_summaries=10)
                if direct_stories:
                    logger.info("Fetched %d live SENS announcements directly from Moneyweb + Sharenet wires.", len(direct_stories))
                    return direct_stories
            except Exception as wire_err:
                logger.warning("Direct live SENS wire fetch failed: %s", wire_err)

        return []

    def seed_canonical_graph(self, force_refresh: bool = False) -> Dict[str, Any]:
        """
        Seeds the Neo4j graph with the 10 authoritative JSE Categories,
        all listed constituent companies and securities, SENS announcements,
        and verified top 10 ETF holdings pulled from the application database.
        """
        logger.info("Executing repeatable, idempotent canonical JSE SENS graph seeding...")

        # 1. Authoritative JSE Categories
        categories = [
            {
                "code": "JSE-RES",
                "name": "Mining & Resources",
                "description": "Precious metals, platinum group metals, base metals, diversified mining, and mineral extraction enterprises listed on the JSE.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-FIN",
                "name": "Banking & Financial Services",
                "description": "Retail banking, commercial banking, life insurance, asset management, and specialized financial institutions.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-TECH",
                "name": "Technology & Internet",
                "description": "Global internet investment trusts, e-commerce, software development, cloud services, and digital platforms.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-TEL",
                "name": "Telecommunications",
                "description": "Mobile telecommunications network providers, digital fiber operators, and sub-Saharan African connectivity services.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-CONS",
                "name": "Retail & Consumer Goods",
                "description": "Food retailers, supermarket chains, apparel merchants, fast-moving consumer goods (FMCG), and wholesale distributors.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-PROP",
                "name": "Real Estate & Property",
                "description": "South African Real Estate Investment Trusts (REITs), listed commercial property, shopping centres, and industrial logistics parks.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-IND",
                "name": "Industrials & Logistics",
                "description": "Freight forwarding, automotive services, electrical engineering, industrial equipment, and diversified commercial logistics.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-HEALTH",
                "name": "Healthcare & Pharmaceuticals",
                "description": "Private hospital networks, clinical diagnostic groups, pharmaceutical manufacturing, and wellness enterprises.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-ENGY",
                "name": "Energy & Chemicals",
                "description": "Synthetic fuels production, specialty chemicals, green hydrogen, and renewable energy infrastructure.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            },
            {
                "code": "JSE-DIV",
                "name": "Diversified Investment Holdings",
                "description": "Strategic holding companies investing across consumer products, financial services, logistics, and industrial assets.",
                "source": "FTSE/JSE Industry Classification Benchmark (ICB)",
                "last_updated": "2026-10-25T16:00:00Z"
            }
        ]

        # 2. Listed Companies & Securities (base blue-chips + all holding entities)
        companies_dict: Dict[str, Dict[str, Any]] = {
            "NPN": {
                "ticker": "NPN",
                "name": "Naspers Limited",
                "registration_number": "1925/001431/06",
                "country": "South Africa",
                "primary_category": "JSE-TECH",
                "website": "https://www.naspers.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:NPN",
                    "ticker": "NPN",
                    "exchange": "JSE",
                    "isin": "ZAE000158888",
                    "currency": "ZAR",
                    "instrument_type": "N Ordinary Shares",
                    "status": "Active"
                }]
            },
            "FSR": {
                "ticker": "FSR",
                "name": "FirstRand Limited",
                "registration_number": "1966/010753/06",
                "country": "South Africa",
                "primary_category": "JSE-FIN",
                "website": "https://www.firstrand.co.za",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:FSR",
                    "ticker": "FSR",
                    "exchange": "JSE",
                    "isin": "ZAE000066304",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "SBK": {
                "ticker": "SBK",
                "name": "Standard Bank Group Limited",
                "registration_number": "1969/017128/06",
                "country": "South Africa",
                "primary_category": "JSE-FIN",
                "website": "https://www.standardbank.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:SBK",
                    "ticker": "SBK",
                    "exchange": "JSE",
                    "isin": "ZAE000109815",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "CPI": {
                "ticker": "CPI",
                "name": "Capitec Bank Holdings Limited",
                "registration_number": "1999/025903/06",
                "country": "South Africa",
                "primary_category": "JSE-FIN",
                "website": "https://www.capitecbank.co.za",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:CPI",
                    "ticker": "CPI",
                    "exchange": "JSE",
                    "isin": "ZAE000035861",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "GFI": {
                "ticker": "GFI",
                "name": "Gold Fields Limited",
                "registration_number": "1968/004880/06",
                "country": "South Africa",
                "primary_category": "JSE-RES",
                "website": "https://www.goldfields.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:GFI",
                    "ticker": "GFI",
                    "exchange": "JSE",
                    "isin": "ZAE000018123",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "AGL": {
                "ticker": "AGL",
                "name": "Anglo American plc",
                "registration_number": "BR004659",
                "country": "United Kingdom",
                "primary_category": "JSE-RES",
                "website": "https://www.angloamerican.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:AGL",
                    "ticker": "AGL",
                    "exchange": "JSE",
                    "isin": "GB00B1XZS820",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "SOL": {
                "ticker": "SOL",
                "name": "Sasol Limited",
                "registration_number": "1979/003231/06",
                "country": "South Africa",
                "primary_category": "JSE-ENGY",
                "website": "https://www.sasol.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:SOL",
                    "ticker": "SOL",
                    "exchange": "JSE",
                    "isin": "ZAE000006896",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "MTN": {
                "ticker": "MTN",
                "name": "MTN Group Limited",
                "registration_number": "1994/009584/06",
                "country": "South Africa",
                "primary_category": "JSE-TEL",
                "website": "https://www.mtn.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:MTN",
                    "ticker": "MTN",
                    "exchange": "JSE",
                    "isin": "ZAE000042164",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "VOD": {
                "ticker": "VOD",
                "name": "Vodacom Group Limited",
                "registration_number": "1993/005461/06",
                "country": "South Africa",
                "primary_category": "JSE-TEL",
                "website": "https://www.vodacom.com",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:VOD",
                    "ticker": "VOD",
                    "exchange": "JSE",
                    "isin": "ZAE000132577",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "SHP": {
                "ticker": "SHP",
                "name": "Shoprite Holdings Limited",
                "registration_number": "1936/007721/06",
                "country": "South Africa",
                "primary_category": "JSE-CONS",
                "website": "https://www.shopriteholdings.co.za",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:SHP",
                    "ticker": "SHP",
                    "exchange": "JSE",
                    "isin": "ZAE000012084",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            },
            "GRT": {
                "ticker": "GRT",
                "name": "Growthpoint Properties Limited",
                "registration_number": "1987/004988/06",
                "country": "South Africa",
                "primary_category": "JSE-PROP",
                "website": "https://www.growthpoint.co.za",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:GRT",
                    "ticker": "GRT",
                    "exchange": "JSE",
                    "isin": "ZAE000179420",
                    "currency": "ZAR",
                    "instrument_type": "REIT Ordinary Shares",
                    "status": "Active"
                }]
            },
            "BVT": {
                "ticker": "BVT",
                "name": "The Bidvest Group Limited",
                "registration_number": "1946/021180/06",
                "country": "South Africa",
                "primary_category": "JSE-IND",
                "website": "https://www.bidvest.co.za",
                "last_updated": "2026-10-25T17:00:00Z",
                "securities": [{
                    "key": "JSE:BVT",
                    "ticker": "BVT",
                    "exchange": "JSE",
                    "isin": "ZAE000117321",
                    "currency": "ZAR",
                    "instrument_type": "Ordinary Shares",
                    "status": "Active"
                }]
            }
        }

        # Merge all mapped holding companies & securities into universe
        for m in HOLDING_TO_SECURITY_MAP.values():
            c_ticker = m["ticker"]
            if c_ticker not in companies_dict:
                companies_dict[c_ticker] = {
                    "ticker": c_ticker,
                    "name": m["company_name"],
                    "registration_number": f"REG-{c_ticker}",
                    "country": m["country"],
                    "primary_category": m["category"],
                    "website": f"https://www.jse.co.za/companies/{c_ticker.lower()}",
                    "last_updated": "2026-10-25T17:00:00Z",
                    "securities": [{
                        "key": m["security_key"],
                        "ticker": c_ticker,
                        "exchange": m["exchange"],
                        "isin": m["isin"],
                        "currency": m["currency"],
                        "instrument_type": m["instrument_type"],
                        "status": "Active"
                    }]
                }
            else:
                existing_keys = {s["key"] for s in companies_dict[c_ticker].get("securities", [])}
                if m["security_key"] not in existing_keys:
                    companies_dict[c_ticker].setdefault("securities", []).append({
                        "key": m["security_key"],
                        "ticker": c_ticker,
                        "exchange": m["exchange"],
                        "isin": m["isin"],
                        "currency": m["currency"],
                        "instrument_type": m["instrument_type"],
                        "status": "Active"
                    })

        # 3. Pull Top 10 Holdings of ETFs directly from Database
        raw_db_holdings = self.fetch_database_etf_holdings()
        etfs_dict: Dict[str, Dict[str, Any]] = {}
        holdings_list: List[Dict[str, Any]] = []

        if raw_db_holdings and isinstance(raw_db_holdings, list):
            first_row = raw_db_holdings[0]
            if "holdings" in first_row:
                # Grouped ETF structure from database dump:
                for etf_item in raw_db_holdings:
                    t = etf_item["ticker"]
                    etfs_dict[t] = {
                        "ticker": t,
                        "name": etf_item.get("name", f"{t} ETF"),
                        "fund_type": etf_item.get("asset_class", "Equity ETF"),
                        "provider": etf_item.get("issuer", "JSE Issuer"),
                        "last_updated": "2026-10-25T17:00:00Z"
                    }
                    for h in etf_item.get("holdings", []):
                        h_name = h["name"].strip()
                        m = HOLDING_TO_SECURITY_MAP.get(h_name)
                        sec_key = m["security_key"] if m else f"JSE:{h_name.split()[0].upper()[:6]}"
                        c_ticker = m["ticker"] if m else h_name.split()[0].upper()[:6]
                        holdings_list.append({
                            "etf_ticker": t,
                            "security_key": sec_key,
                            "company_ticker": c_ticker,
                            "holding_name": h_name,
                            "weight_pct": round(float(h.get("weight", 0.0)), 2),
                            "effective_date": "2026-03-31"
                        })
            elif "holding_name" in first_row:
                # Flat database rows from Supabase etf_holdings table (/api/etf-holdings):
                etf_meta = self.load_etf_metadata_dict()
                for r in raw_db_holdings:
                    t = r["etf_ticker"]
                    if t not in etfs_dict:
                        meta = etf_meta.get(t, {})
                        etfs_dict[t] = {
                            "ticker": t,
                            "name": meta.get("name", f"{t} ETF"),
                            "fund_type": meta.get("asset_class", "Equity ETF"),
                            "provider": meta.get("issuer", "JSE Issuer"),
                            "last_updated": "2026-10-25T17:00:00Z"
                        }
                    h_name = r["holding_name"].strip()
                    m = HOLDING_TO_SECURITY_MAP.get(h_name)
                    sec_key = m["security_key"] if m else f"JSE:{h_name.split()[0].upper()[:6]}"
                    c_ticker = m["ticker"] if m else h_name.split()[0].upper()[:6]
                    holdings_list.append({
                        "etf_ticker": t,
                        "security_key": sec_key,
                        "company_ticker": c_ticker,
                        "holding_name": h_name,
                        "weight_pct": round(float(r.get("weight", 0.0)), 2),
                        "effective_date": "2026-03-31"
                    })

        etfs = list(etfs_dict.values())
        holdings = holdings_list
        logger.info("Compiled %d ETFs and %d constituent holdings from database", len(etfs), len(holdings))

        # 4. Realistic SENS Announcements
        raw_announcements = [
            {
                "id": "SENS-2026-NPN-001",
                "ticker": "NPN",
                "headline": "Audited Annual Consolidated Financial Results for the Year Ended 31 March 2026",
                "body": "Naspers delivered solid operational momentum across its core consolidated ecommerce portfolio, with revenue climbing 14% to $6.8bn and consolidated ecommerce trading profit reaching $480m.",
                "pub_datetime": "2026-06-23T07:05:00Z",
                "type": "Financial Results",
                "url": "https://www.jse.co.za/sens/2026-npn-results"
            },
            {
                "id": "SENS-2026-FSR-001",
                "ticker": "FSR",
                "headline": "Declaration of Ordinary Cash Dividend and Gross Final Dividend Distribution Rate",
                "body": "FirstRand board declared a gross final dividend of 215.0 cents per ordinary share for the period ended 30 June 2026, payable to shareholders registered on 21 August 2026.",
                "pub_datetime": "2026-09-10T08:00:00Z",
                "type": "Dividend Declaration",
                "url": "https://www.jse.co.za/sens/2026-fsr-dividend"
            },
            {
                "id": "SENS-2026-GFI-001",
                "ticker": "GFI",
                "headline": "Trading Statement for the Six Months Ended 30 June 2026 — HEPS Expected to Increase by up to 28%",
                "body": "Gold Fields advises that headline earnings per share (HEPS) for the six months ended 30 June 2026 are expected to range between $0.62 and $0.68 per share, representing an increase of 24% to 28%.",
                "pub_datetime": "2026-08-14T07:15:00Z",
                "type": "Trading Statement",
                "url": "https://www.jse.co.za/sens/2026-gfi-trading-statement"
            },
            {
                "id": "SENS-2026-AGL-001",
                "ticker": "AGL",
                "headline": "Firm Intention Announcement Regarding Strategic Portfolio Reorganization and Demerger",
                "body": "Anglo American plc announces a comprehensive simplification strategy focused on core copper, premium iron ore, and crop nutrients, alongside the planned demerger of its steelmaking coal and platinum interests.",
                "pub_datetime": "2026-05-18T07:30:00Z",
                "type": "Cautionary / Strategic Announcement",
                "url": "https://www.jse.co.za/sens/2026-agl-portfolio-reorg"
            },
            {
                "id": "SENS-2026-CPI-001",
                "ticker": "CPI",
                "headline": "Reviewed Condensed Interim Financial Results for the Half-Year Ended 31 August 2026",
                "body": "Capitec reported headline earnings growth of 25% to R6.4bn, driven by client adoption of digital value-added payment channels and active banking customer expansion to 23.2 million.",
                "pub_datetime": "2026-09-29T07:00:00Z",
                "type": "Financial Results",
                "url": "https://www.jse.co.za/sens/2026-cpi-interim-results"
            },
            {
                "id": "SENS-2026-SBK-001",
                "ticker": "SBK",
                "headline": "Changes to Directorate — Appointment of Independent Non-Executive Director",
                "body": "In accordance with section 3.59 of the JSE Listings Requirements, Standard Bank Group announces the appointment of Ms. Thandiwe Nkabinde as an independent non-executive director with effect from 1 November 2026.",
                "pub_datetime": "2026-10-12T11:30:00Z",
                "type": "Directorate Changes",
                "url": "https://www.jse.co.za/sens/2026-sbk-directorate"
            },
            {
                "id": "SENS-2026-SOL-001",
                "ticker": "SOL",
                "headline": "Operational Update on Secunda Petrochemical Operations and Renewable Power Wheeling",
                "body": "Sasol provides a quarterly business update confirming the successful commissioning of a 69MW private solar installation at the Sasolburg facility and stabilized synfuels volume at Secunda.",
                "pub_datetime": "2026-10-21T08:15:00Z",
                "type": "Operational Update",
                "url": "https://www.jse.co.za/sens/2026-sol-operations-update"
            },
            {
                "id": "SENS-2026-MTN-001",
                "ticker": "MTN",
                "headline": "Cautionary Announcement Regarding Restructuring of Fintech Subsidiary Equity Interests",
                "body": "MTN Group shareholders are advised that negotiations are ongoing regarding a proposed minority strategic equity investment into MTN Mobile Money (MoMo) operations across sub-Saharan Africa.",
                "pub_datetime": "2026-07-28T09:45:00Z",
                "type": "Cautionary Announcement",
                "url": "https://www.jse.co.za/sens/2026-mtn-cautionary"
            },
            {
                "id": "SENS-2026-SHP-001",
                "ticker": "SHP",
                "headline": "Audited Annual Results for the 52 Weeks Ended 28 June 2026 and Ordinary Cash Dividend Declaration",
                "body": "Shoprite Supermarkets recorded total sale of merchandise growth of 12.0% to R240.7bn. Diluted headline earnings per share increased by 7.2%, and a final dividend of 448 cents was declared.",
                "pub_datetime": "2026-09-03T07:05:00Z",
                "type": "Financial Results & Dividend",
                "url": "https://www.jse.co.za/sens/2026-shp-annual-results"
            },
            {
                "id": "SENS-2026-GRT-001",
                "ticker": "GRT",
                "headline": "Notice of General Repurchase of Ordinary Shares on the Open Market",
                "body": "Growthpoint Properties announces that it has acquired 14,250,000 ordinary shares under the general authority granted by shareholders, representing 0.42% of issued share capital.",
                "pub_datetime": "2026-08-30T14:20:00Z",
                "type": "Share Buyback",
                "url": "https://www.jse.co.za/sens/2026-grt-share-buyback"
            }
        ]

        # Process and classify announcements via LLM Taxonomy Engine (merging live SENS feed with canonical benchmarks)
        SENSClassificationService.reload_cache()
        live_stories = self.fetch_live_sens_data(force_refresh=force_refresh)

        batch_inputs: List[Dict[str, Any]] = []
        for s in live_stories:
            hl = (s.get("title") or s.get("headline") or "").strip()
            bt = (s.get("content") or s.get("summary") or "").strip()
            tk = (s.get("companyTicker") or s.get("ticker") or "").strip().upper()
            batch_inputs.append({
                "headline": hl,
                "body_text": bt,
                "ticker": tk,
                "source": s.get("sourceName") or s.get("source") or "JSE SENS"
            })
        for raw in raw_announcements:
            batch_inputs.append({
                "headline": raw["headline"],
                "body_text": raw["body"],
                "ticker": raw["ticker"],
                "source": "JSE SENS"
            })

        llm_batch_map = SENSClassificationService.classify_announcements_batch(batch_inputs)

        announcements = []
        seen_ann_ids = set()

        # 4a. Live SENS News Feed (classified via LLM taxonomy engine)
        for s in live_stories:
            sid = s.get("id") or f"ANN-{len(announcements)}"
            if sid in seen_ann_ids:
                continue
            seen_ann_ids.add(sid)

            title = (s.get("title") or s.get("headline") or "").strip()
            content = (s.get("content") or s.get("summary") or "").strip()
            raw_ticker = (s.get("companyTicker") or s.get("ticker") or "").strip().upper()
            ckey = SENSClassificationService.make_cache_key(title, raw_ticker)
            cls_res = llm_batch_map.get(ckey) or SENSClassificationService.classify_announcement(
                headline=title,
                body_text=content,
                ticker=raw_ticker
            )

            if (not raw_ticker or raw_ticker == "JSE") and title:
                m_tkr = re.search(r"\(([A-Z0-9]{2,6})\)", title)
                if m_tkr and m_tkr.group(1).upper() != "JSE":
                    raw_ticker = m_tkr.group(1).upper()

            # Apply LLM-resolved ticker when raw feed defaulted to generic "JSE"
            llm_resolved = (cls_res.get("resolved_ticker") or "").strip().upper()
            if (not raw_ticker or raw_ticker == "JSE") and llm_resolved and llm_resolved != "JSE":
                if llm_resolved in etfs_dict or llm_resolved in companies_dict or llm_resolved in KNOWN_TICKER_META:
                    raw_ticker = llm_resolved

            t = raw_ticker or "JSE"
            is_etf_notice = (t in etfs_dict) and (t not in companies_dict) and (t not in KNOWN_TICKER_META)
            dt_str = s.get("date") or "2026-10-26"
            ts = s.get("timestamp")
            if ts:
                try:
                    pub_dt = datetime.fromtimestamp(ts / 1000.0, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                except Exception:
                    pub_dt = f"{dt_str}T09:00:00Z"
            else:
                pub_dt = f"{dt_str}T09:00:00Z"

            # Auto-register corporate issuer into companies_dict only if not an ETF fund
            if t and not is_etf_notice and t not in companies_dict:
                meta = KNOWN_TICKER_META.get(t, {
                    "name": s.get("companyName") or f"{t} Limited",
                    "category": "JSE-DIV",
                    "isin": f"ZAE{hashlib.md5(t.encode()).hexdigest()[:9].upper()}"
                })
                companies_dict[t] = {
                    "ticker": t,
                    "name": meta["name"],
                    "registration_number": "1990/000000/06",
                    "country": "South Africa",
                    "primary_category": meta["category"],
                    "website": f"https://www.jse.co.za/companies/{t.lower()}",
                    "last_updated": "2026-10-25T17:00:00Z",
                    "securities": [{
                        "key": f"JSE:{t}",
                        "ticker": t,
                        "exchange": "JSE",
                        "isin": meta.get("isin", "ZAE000000000"),
                        "currency": "ZAR",
                        "instrument_type": "Ordinary Shares",
                        "status": "Active"
                    }]
                }

            doc_hash = self.compute_content_hash(t, title, pub_dt)
            jse_cat = "ETF" if is_etf_notice else companies_dict.get(t, {}).get("primary_category", "JSE-DIV")

            events = []
            if cls_res["category"] != ControlledEventType.OTHER_OR_UNCLASSIFIED.value:
                events.append({
                    "event_id": f"EVT-{sid}",
                    "event_type": cls_res["category"],
                    "event_date": pub_dt[:10],
                    "effective_date": pub_dt[:10],
                    "status": "Confirmed",
                    "description": title
                })

            announcements.append({
                "id": sid,
                "company_ticker": t,
                "is_etf_notice": is_etf_notice,
                "jse_category": jse_cat,
                "headline": title,
                "body_text": content,
                "publication_datetime": pub_dt,
                "announcement_type": cls_res["category"],
                "category": cls_res["category"],
                "price_sensitive": cls_res["price_sensitive"],
                "source_url": s.get("url") or f"https://www.jse.co.za/sens/{sid}",
                "document_hash": doc_hash,
                "ingested_at": datetime.utcnow().isoformat() + "Z",
                "classification_confidence": cls_res["confidence"],
                "classification_provenance": cls_res.get("provenance", "LLM Taxonomy Classifier"),
                "classification_rationale": cls_res.get("rationale", ""),
                "sentiment": cls_res.get("sentiment") or s.get("sentiment") or "Neutral",
                "events": events,
                "source_doc": {
                    "source_id": f"DOC-{sid}",
                    "source_url": s.get("url") or f"https://www.jse.co.za/sens/{sid}",
                    "publisher": s.get("sourceName") or "JSE SENS",
                    "publication_datetime": pub_dt,
                    "retrieved_at": datetime.utcnow().isoformat() + "Z",
                    "content_hash": doc_hash,
                    "licensing_status": "Public Regulatory Disclosure"
                }
            })

        # 4b. Canonical Benchmark Announcements (classified via LLM taxonomy engine)
        for raw in raw_announcements:
            if raw["id"] in seen_ann_ids:
                continue
            seen_ann_ids.add(raw["id"])
            ckey = SENSClassificationService.make_cache_key(raw["headline"], raw["ticker"])
            cls_res = llm_batch_map.get(ckey) or SENSClassificationService.classify_announcement(
                headline=raw["headline"],
                body_text=raw["body"],
                ticker=raw["ticker"]
            )
            doc_hash = self.compute_content_hash(raw["ticker"], raw["headline"], raw["pub_datetime"])
            jse_cat = companies_dict.get(raw["ticker"], {}).get("primary_category", "JSE-DIV")

            events = []
            if cls_res["category"] != ControlledEventType.OTHER_OR_UNCLASSIFIED.value:
                events.append({
                    "event_id": f"EVT-{raw['id']}",
                    "event_type": cls_res["category"],
                    "event_date": raw["pub_datetime"][:10],
                    "effective_date": raw["pub_datetime"][:10],
                    "status": "Confirmed",
                    "description": raw["headline"]
                })

            announcements.append({
                "id": raw["id"],
                "company_ticker": raw["ticker"],
                "jse_category": jse_cat,
                "headline": raw["headline"],
                "body_text": raw["body"],
                "publication_datetime": raw["pub_datetime"],
                "announcement_type": cls_res["category"],
                "category": cls_res["category"],
                "price_sensitive": cls_res["price_sensitive"],
                "source_url": raw["url"],
                "document_hash": doc_hash,
                "ingested_at": datetime.utcnow().isoformat() + "Z",
                "classification_confidence": cls_res["confidence"],
                "classification_provenance": cls_res.get("provenance", "LLM Taxonomy Classifier"),
                "classification_rationale": cls_res.get("rationale", ""),
                "sentiment": cls_res.get("sentiment") or "Neutral",
                "events": events,
                "source_doc": {
                    "source_id": f"DOC-{raw['id']}",
                    "source_url": raw["url"],
                    "publisher": "JSE SENS",
                    "publication_datetime": raw["pub_datetime"],
                    "retrieved_at": datetime.utcnow().isoformat() + "Z",
                    "content_hash": doc_hash,
                    "licensing_status": "Public Regulatory Disclosure"
                }
            })

        # Sort all announcements chronologically descending (most recent first)
        announcements.sort(key=lambda a: a.get("publication_datetime", ""), reverse=True)

        # Clear stale pre-LLM in-memory artifacts so removed bogus tickers do not linger
        self.graph._mem_companies.clear()
        self.graph._mem_securities.clear()
        self.graph._mem_announcements.clear()
        self.graph._mem_events.clear()

        # Ingest batches
        cat_count = self.graph.ingest_categories_batch(categories)
        comp_count = self.graph.ingest_companies_batch(list(companies_dict.values()))
        hold_count = self.graph.ingest_etfs_and_holdings_batch(etfs, holdings)
        ann_count = self.graph.ingest_announcements_batch(announcements)

        self.last_sync_time = datetime.utcnow().isoformat() + "Z"
        self.sync_errors.clear()

        logger.info(
            "Successfully seeded canonical graph: %d categories, %d companies, %d announcements, %d ETF holdings",
            cat_count, comp_count, ann_count, hold_count
        )

        return {
            "status": "SUCCESS",
            "success": True,
            "categories_ingested": cat_count,
            "companies_ingested": comp_count,
            "announcements_ingested": ann_count,
            "etf_holdings_ingested": hold_count,
            "total_ingested": ann_count + hold_count,
            "duplicates_skipped": 0,
            "last_sync": self.last_sync_time
        }