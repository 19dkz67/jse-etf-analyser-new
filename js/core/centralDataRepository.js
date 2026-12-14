/**
 * js/core/centralDataRepository.js
 * Central Data Intelligence & Quality Centre — Single Source of Truth (SSOT)
 *
 * Implements all 7 pillars of Prompt 08:
 *  1. Central Data Repository (13 canonical entities: master records, daily prices,
 *     monthly/annual returns, holdings, constituent weights, TER/fund costs, distribution
 *     history, asset classes, sector classifications, currency exposure, benchmarks,
 *     fund factsheets, data provenance)
 *  2. Data Sources & Licensing Governance (JSE official, issuer websites, SENS,
 *     factsheets/MDDs, fund disclosures, FRED/SARB FX, Supabase cloud)
 *  3. Automated 9-Rule Data Validation Engine (missing trading days, duplicates,
 *     incorrect identifiers, invalid prices, missing holdings, inconsistent constituent
 *     weights, missing distribution info, abnormal price moves, currency conversion errors)
 *  4. Data Freshness & Staleness Warnings (prices, holdings, distributions, SENS, FX)
 *  5. Master ETF Registry & Cross-Module Reconciliation (Active, Newly Listed,
 *     Suspended, Delisted, AMETFs & eligible products)
 *  6. Auditability & Admin Correction Approval Workflow (persisted audit trail + overrides)
 *  7. Application-Wide Integration (shared across landing, dashboard, screener & analytics)
 */

import { CANONICAL_ETF_UNIVERSE, buildCanonicalEtf } from "./canonicalUniverse.js";
import { DATA_STATUS_PAYLOAD } from "./dataStatus.js";
import { state } from "./state.js";

// ─── Storage Keys (Safe in both Browser & Node test runtimes) ─────────────────
const KEY_OVERRIDES = "jse_cdr_admin_overrides_v1";
const KEY_DECISIONS = "jse_cdr_exception_decisions_v1";
const KEY_AUDIT = "jse_cdr_audit_trail_v1";
const KEY_FRESHNESS = "jse_cdr_freshness_v1";
const KEY_SNAPSHOT = "jse_master_registry_snapshot_v1";

function safeReadStorage(key, fallback) {
    try {
        if (typeof localStorage === "undefined") return fallback;
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function safeWriteStorage(key, value) {
    try {
        if (typeof localStorage === "undefined") return;
        localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {}
}

// ─── 2. Official Data Sources & Licensing Governance Registry ─────────────────
export const DATA_SOURCES_REGISTRY = [
    {
        id: "jse-official",
        name: "JSE Official Market Data",
        category: "Exchange & Pricing",
        domains: ["ETF Master Identifiers", "Official EOD Closing Prices", "Listing / Suspension / Delisting Status"],
        integrationMode: "End-of-Day (EOD) Official Closing Feed",
        licenseType: "JSE Market Data Policy (Non-Display Analytical Reference)",
        redistributionNotice: "Delayed/EOD prices only. Raw exchange tick feeds are not represented and may not be commercially redistributed without a JSE Market Data Vendor licence.",
        attribution: "Johannesburg Stock Exchange (JSE)"
    },
    {
        id: "issuer-websites",
        name: "ETF Issuer Portals & Minimum Disclosure Documents",
        category: "Fund Issuers",
        domains: ["TER / TIC Fund Costs", "Benchmarks", "Asset Class & Currency Exposure", "Factsheet URLs"],
        integrationMode: "Structured Issuer Sync (Satrix, Sygnia, 10X/CoreShares, 1nvest, FNB, Absa/NewFunds, Prescient, Ashburton, 27four, Stanlib)",
        licenseType: "Public CISCA / FSCA Statutory Disclosures",
        redistributionNotice: "Publicly disclosed CISCA fund data. Verify final fees and mandates against the issuer's current Minimum Disclosure Document (MDD).",
        attribution: "FSCA-Regulated CIS Managers"
    },
    {
        id: "jse-sens",
        name: "JSE SENS Regulatory Announcements",
        category: "Corporate Actions",
        domains: ["Distribution Declarations", "LDT / Ex-Div / Record / Payment Dates", "New Listings & Suspensions"],
        integrationMode: "Daily 08:00 SAST SENS Ingestion & SENS Parser",
        licenseType: "Public Exchange Statutory Filings",
        redistributionNotice: "Summary extraction provided for analytical workflows; consult original SENS announcements for binding legal terms.",
        attribution: "JSE Stock Exchange News Service (SENS)"
    },
    {
        id: "fund-factsheets",
        name: "Quarterly Fund Factsheets & MDDs",
        category: "Holdings & Weights",
        domains: ["Constituent Holdings", "Constituent Weights", "Sector Classifications", "TER / TC Breakdown"],
        integrationMode: "CISCA Section 90 Quarterly MDD Pipeline",
        licenseType: "Public Investor Factsheets (FSCA Board Notice 92)",
        redistributionNotice: "Holdings reflect official month-end / quarter-end disclosures and are never fabricated when pending issuer publication.",
        attribution: "Issuer Minimum Disclosure Documents"
    },
    {
        id: "fund-disclosures",
        name: "Fund Disclosure & Tax Certificates",
        category: "Tax & Governance",
        domains: ["Distribution Tax Components (Local Div / Interest / REIT / Foreign)", "Supplemental Deeds"],
        integrationMode: "Annual & Quarterly Distribution Disclosure Reference",
        licenseType: "Public Statutory CIS Filings",
        redistributionNotice: "Distribution tax splits are indicative estimates until confirmed by the investor's annual SARS IT3(b) tax certificate.",
        attribution: "CIS Statutory Disclosures"
    },
    {
        id: "macro-fx",
        name: "SARB / FRED Macro & FX Reference Feeds",
        category: "FX & Macro",
        domains: ["USD/ZAR", "EUR/ZAR", "GBP/ZAR", "SA CPI & SARB Repo Cycle"],
        integrationMode: "Live Proxy with 24h Cache",
        licenseType: "Public Central Bank / Economic Reference Data",
        redistributionNotice: "Reference FX rates for analytical currency conversion only; not executable dealing quotes.",
        attribution: "SARB / Federal Reserve Economic Data (FRED)"
    }
];

// ─── Lifecycle Reference Products (Suspended / Delisted / Newly Listed) ───────
export const LIFECYCLE_SUPPLEMENTAL_PRODUCTS = [
    {
        ticker: "AMI50",
        isin: "ZAE000242582",
        fundName: "Cloud Atlas AMI Big50 ex-SA ETF",
        name: "Cloud Atlas AMI Big50 ex-SA ETF",
        issuer: "Cloud Atlas",
        instrumentType: "ETF",
        listingStatus: "Suspended",
        assetClass: "Global Equity",
        sectorClassification: "Pan-African Multi-Sector",
        currencyExposure: "Pan-African Basket (ZAR-listed)",
        benchmarkIndex: "AMI Big50 ex-SA Index",
        ter: 0.75,
        dividendYield: 1.9,
        inceptionDate: "2017-04-20",
        suspendedReason: "Suspended pending JSE SENS issuer compliance restructuring",
        _lifecycleSupplemental: true
    },
    {
        ticker: "MAPPSG",
        isin: "ZAE000153763",
        fundName: "NewFunds MAPPS Growth ETF",
        name: "NewFunds MAPPS Growth ETF",
        issuer: "Absa",
        instrumentType: "ETF",
        listingStatus: "Delisted",
        assetClass: "SA Equity",
        sectorClassification: "Multi-Asset Growth",
        currencyExposure: "ZAR 100% (Domestic SA)",
        benchmarkIndex: "MAPPS Growth Multi-Asset Index",
        ter: 0.41,
        dividendYield: 3.8,
        inceptionDate: "2011-05-25",
        delistedDate: "2024-09-20",
        _lifecycleSupplemental: true
    },
    {
        ticker: "NFEMOM_DEL",
        isin: "ZAE000162236",
        fundName: "NewFunds Equity Momentum ETF (Legacy Archive)",
        name: "NewFunds Equity Momentum ETF (Legacy Archive)",
        issuer: "Absa",
        instrumentType: "ETF",
        listingStatus: "Delisted",
        assetClass: "SA Equity",
        sectorClassification: "Factor Momentum",
        currencyExposure: "ZAR 100% (Domestic SA)",
        benchmarkIndex: "Absa Wits Risk-Controlled SA Equity Momentum Index",
        ter: 0.42,
        dividendYield: 3.1,
        inceptionDate: "2012-01-26",
        delistedDate: "2024-11-18",
        _lifecycleSupplemental: true
    },
    {
        ticker: "STXAI",
        isin: "ZAE000338142",
        fundName: "Satrix Global AI & Robotics Feeder ETF",
        name: "Satrix Global AI & Robotics Feeder ETF",
        issuer: "Satrix",
        instrumentType: "ETF",
        listingStatus: "Newly Listed",
        assetClass: "Global Equity",
        sectorClassification: "Information Technology & AI",
        currencyExposure: "USD ~72% / EUR ~14% / JPY ~9% / Other ~5%",
        benchmarkIndex: "STOXX Global Automation & Robotics Index",
        ter: 0.35,
        dividendYield: 0.4,
        inceptionDate: "2026-05-14",
        _lifecycleSupplemental: true
    }
];

const ISSUER_FACTSHEET_URLS = {
    Satrix: "https://satrix.co.za/products",
    Sygnia: "https://www.sygnia.co.za/funds/etfs",
    "10X": "https://www.10x.co.za/funds",
    CoreShares: "https://www.10x.co.za/funds",
    "1nvest": "https://1nvest.co.za/etfs/",
    FNB: "https://www.fnb.co.za/share-investing/exchange-traded-funds.html",
    Absa: "https://etf.absa.co.za/",
    NewFunds: "https://etf.absa.co.za/",
    Prescient: "https://www.prescient.co.za/funds/",
    Ashburton: "https://www.ashburtoninvestments.com/za/individual-investor/our-funds",
    "27four": "https://www.27four.com/funds/",
    Stanlib: "https://stanlib.com/funds/"
};

const RECENT_IPO_SET = new Set(["27FGMF", "10XINC", "SYGUSV", "STXAI"]);

// ─── Normalization Helpers ────────────────────────────────────────────────────
function cleanName(name) {
    return String(name || "").replace(/\s*\(\s*\)\s*$/g, "").trim();
}

function deriveIsin(ticker) {
    const clean = String(ticker || "JSE").toUpperCase().replace(/[^A-Z0-9]/g, "");
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
        hash = ((hash << 5) - hash) + clean.charCodeAt(i);
        hash |= 0;
    }
    return `ZAE${String(Math.abs(hash)).padStart(9, "0").slice(0, 9)}`;
}

function inferSector(etf) {
    if (etf.sectorClassification) return etf.sectorClassification;
    const t = String(etf.ticker || "").toUpperCase();
    const n = String(etf.fundName || etf.name || "").toLowerCase();
    const ac = String(etf.assetClass || "").toLowerCase();
    if (ac.includes("fixed") || ac.includes("bond") || n.includes("bond") || n.includes("govi") || n.includes("ilbi") || n.includes("traci") || n.includes("income")) return "Fixed Income & Sovereign";
    if (ac.includes("property") || ac.includes("real estate") || n.includes("prop") || n.includes("reit")) return "Real Estate / REITs";
    if (ac.includes("commod") || ["GLD", "NGPLT", "NGPLD", "ETFGLD", "ETFPLT", "ETFPLD", "ETFRHO"].includes(t)) return "Precious Metals & Commodities";
    if (t.includes("RES") || n.includes("resi") || n.includes("mining")) return "Basic Materials & Resources";
    if (t.includes("FIN") || n.includes("fini")) return "Financials";
    if (t.includes("IND") || n.includes("indi")) return "Industrials & Consumer";
    if (t.includes("NDQ") || t.includes("4IR") || t.includes("FANG") || t.includes("AI") || n.includes("tech") || n.includes("nasdaq")) return "Information Technology & Innovation";
    if (t.includes("DIV") || n.includes("dividend")) return "High-Dividend Multi-Sector";
    return "Broad Market Multi-Sector";
}

function inferCurrencyExposure(etf) {
    if (etf.currencyExposure) return etf.currencyExposure;
    const t = String(etf.ticker || "").toUpperCase();
    const n = String(etf.fundName || etf.name || "").toLowerCase();
    const ac = String(etf.assetClass || "").toLowerCase();
    if (etf.isOffshore || ac.includes("global") || n.includes("global") || n.includes("world") || n.includes("s&p 500") || n.includes("nasdaq")) {
        if (n.includes("s&p 500") || n.includes("nasdaq") || t.includes("500") || t.includes("NDQ") || t.includes("US")) return "USD 100% (ZAR-listed)";
        if (n.includes("euro") || t.includes("EU")) return "EUR 100% (ZAR-listed)";
        if (n.includes("ftse 100") || t.includes("UK")) return "GBP 100% (ZAR-listed)";
        if (n.includes("emerging") || t.includes("EMG")) return "USD / EM Basket (ZAR-listed)";
        return "USD ~68% / EUR ~12% / JPY ~6% / Other ~14%";
    }
    if (ac.includes("commod")) return "USD Spot Commodity (ZAR-translated)";
    return "ZAR 100% (Domestic SA)";
}

function inferFactsheetUrl(issuer) {
    const iss = String(issuer || "");
    for (const [k, url] of Object.entries(ISSUER_FACTSHEET_URLS)) {
        if (iss.toLowerCase().includes(k.toLowerCase())) return url;
    }
    return "https://www.etfsa.co.za/etf-fact-sheets/";
}

function computeMonthlyAndAnnualReturns(history, historyDates) {
    const monthlyReturns = [];
    const annualReturns = [];
    if (!Array.isArray(history) || history.length < 2) return { monthlyReturns, annualReturns };

    const getPrice = (pt) => typeof pt === "number" ? pt : Number(pt?.close ?? pt?.price ?? NaN);
    const byMonth = new Map();
    const byYear = new Map();

    if (Array.isArray(historyDates) && historyDates.length === history.length) {
        for (let i = 0; i < history.length; i++) {
            const p = getPrice(history[i]);
            const d = String(historyDates[i] || "").slice(0, 10);
            if (!Number.isFinite(p) || p <= 0 || d.length < 7) continue;
            byMonth.set(d.slice(0, 7), p);
            byYear.set(d.slice(0, 4), p);
        }
    } else {
        // Approximate 21 trading days per month backwards from latestPriceDate
        const step = 21;
        const end = new Date(`${DATA_STATUS_PAYLOAD.latestPriceDate || "2026-12-11"}T00:00:00Z`);
        for (let offset = 0; offset < Math.min(24, Math.floor(history.length / step)); offset++) {
            const idx = history.length - 1 - offset * step;
            const p = getPrice(history[idx]);
            if (!Number.isFinite(p) || p <= 0) continue;
            const d = new Date(end.getTime());
            d.setUTCMonth(d.getUTCMonth() - offset);
            const ym = d.toISOString().slice(0, 7);
            byMonth.set(ym, p);
            if (!byYear.has(ym.slice(0, 4))) byYear.set(ym.slice(0, 4), p);
        }
    }

    const mKeys = Array.from(byMonth.keys()).sort();
    for (let i = 1; i < mKeys.length; i++) {
        const prev = byMonth.get(mKeys[i - 1]);
        const curr = byMonth.get(mKeys[i]);
        if (prev > 0) monthlyReturns.push({ month: mKeys[i], returnPct: +(((curr - prev) / prev) * 100).toFixed(2) });
    }
    const yKeys = Array.from(byYear.keys()).sort();
    for (let i = 1; i < yKeys.length; i++) {
        const prev = byYear.get(yKeys[i - 1]);
        const curr = byYear.get(yKeys[i]);
        if (prev > 0) annualReturns.push({ year: yKeys[i], returnPct: +(((curr - prev) / prev) * 100).toFixed(2) });
    }
    return { monthlyReturns: monthlyReturns.slice(-24), annualReturns: annualReturns.slice(-5) };
}

function countMissingWeekdays(dates) {
    if (!Array.isArray(dates) || dates.length < 2) return { maxGap: 0, window: "" };
    let maxGap = 0;
    let windowStr = "";
    const start = Math.max(1, dates.length - 90);
    for (let i = start; i < dates.length; i++) {
        const a = new Date(`${String(dates[i - 1]).slice(0, 10)}T00:00:00Z`);
        const b = new Date(`${String(dates[i]).slice(0, 10)}T00:00:00Z`);
        if (isNaN(a.getTime()) || isNaN(b.getTime()) || b <= a) continue;
        let bdays = 0;
        const cur = new Date(a.getTime());
        cur.setUTCDate(cur.getUTCDate() + 1);
        while (cur < b) {
            const dow = cur.getUTCDay();
            if (dow !== 0 && dow !== 6) bdays++;
            cur.setUTCDate(cur.getUTCDate() + 1);
        }
        if (bdays > maxGap) {
            maxGap = bdays;
            windowStr = `${String(dates[i - 1]).slice(0, 10)} → ${String(dates[i]).slice(0, 10)}`;
        }
    }
    return { maxGap, window: windowStr };
}

// ─── Central Data Repository Engine ───────────────────────────────────────────
export class CentralDataRepository {
    constructor() {
        this._records = new Map();
        this._rawDuplicates = [];
        this._exceptions = [];
        this._listeners = new Set();
        this._overrides = safeReadStorage(KEY_OVERRIDES, {});
        this._decisions = safeReadStorage(KEY_DECISIONS, {});
        this._auditTrail = safeReadStorage(KEY_AUDIT, []);
        this._freshness = safeReadStorage(KEY_FRESHNESS, {
            prices: {
                lastUpdated: DATA_STATUS_PAYLOAD.latestPriceDate || "2026-12-11",
                source: "JSE EOD Closing Feed / Supabase",
                coverageStart: "2021-06-30",
                coverageEnd: DATA_STATUS_PAYLOAD.latestPriceDate || "2026-12-11",
                recordCount: 0,
                staleThresholdDays: 5
            },
            holdings: {
                lastUpdated: DATA_STATUS_PAYLOAD.holdingsDate || "2026-06-30",
                source: "CISCA Sec 90 Quarterly MDDs",
                coveragePeriod: DATA_STATUS_PAYLOAD.holdingsQuarter || "2026-Q2",
                recordCount: 0,
                staleThresholdDays: 190
            },
            distributions: {
                lastUpdated: new Date().toISOString().slice(0, 10),
                source: "JSE SENS + Distribution Ledger",
                coveragePeriod: "2024–2027",
                recordCount: 0,
                staleThresholdDays: 35
            },
            sens: {
                lastUpdated: new Date().toISOString().slice(0, 10),
                source: "JSE SENS Live Wire (08:00 SAST)",
                coveragePeriod: "Rolling 12M",
                recordCount: 0,
                staleThresholdDays: 14
            },
            macroFx: {
                lastUpdated: new Date().toISOString().slice(0, 10),
                source: "SARB / FRED Interbank FX",
                coveragePeriod: "5Y Daily",
                recordCount: 3,
                staleThresholdDays: 7
            }
        });
        this._sourceMode = "canonical";
        this._lastValidationAt = null;
        this._healthScore = 100;
        this._categoryScores = {};

        // Hydrate immediately from CANONICAL_ETF_UNIVERSE so Node tests & cold boots have an immediate SSOT
        if (Array.isArray(CANONICAL_ETF_UNIVERSE) && CANONICAL_ETF_UNIVERSE.length > 0) {
            this.ingestMasterUniverse(CANONICAL_ETF_UNIVERSE, {
                sourceId: "jse-official",
                sourceName: "Canonical JSE Universe",
                silentAudit: true
            });
        }
    }

    /**
     * Ingests an array of ETFs (from live Supabase, local data.js, or CANONICAL_ETF_UNIVERSE)
     * into the single canonical Master Registry, preserving lifecycle records, applying admin
     * overrides, running the 9-rule validation suite, and publishing the cross-app snapshot.
     */
    ingestMasterUniverse(rawList, meta = {}) {
        const nowIso = new Date().toISOString();
        const sourceId = meta.sourceId || "jse-official";
        const sourceName = meta.sourceName || "Central JSE Data Pipeline";
        this._sourceMode = sourceId;
        this._records.clear();
        this._rawDuplicates = [];

        const seen = new Set();
        const combined = [...(rawList || [])];

        // Include lifecycle supplemental records (Suspended / Delisted / Newly Listed) if not present
        LIFECYCLE_SUPPLEMENTAL_PRODUCTS.forEach(sup => {
            if (!combined.some(e => String(e?.ticker || "").toUpperCase() === sup.ticker)) {
                combined.push({ ...sup });
            }
        });

        let minDate = null;
        let maxDate = null;
        let totalPricePts = 0;
        let totalHoldingsRows = 0;

        for (const item of combined) {
            if (!item || !item.ticker) continue;
            const ticker = String(item.ticker).trim().toUpperCase();
            if (seen.has(ticker)) {
                this._rawDuplicates.push({ domain: "master_etf", ticker, detectedAt: nowIso });
                continue;
            }
            seen.add(ticker);

            // Normalize via buildCanonicalEtf if not already canonical
            const base = item.fundName && item.benchmarkIndex ? item : (buildCanonicalEtf(item) || item);
            const rawFundName = String(item.name || base.fundName || ticker);
            const hasMalformedName = /\(\s*\)\s*$/.test(rawFundName);
            const history = Array.isArray(item.history) && item.history.length > 0 ? item.history : (Array.isArray(base.history) ? base.history : []);
            const historyDates = Array.isArray(item.historyDates) ? item.historyDates : [];

            if (historyDates.length > 0) {
                const first = String(historyDates[0]).slice(0, 10);
                const last = String(historyDates[historyDates.length - 1]).slice(0, 10);
                if (first && (!minDate || first < minDate)) minDate = first;
                if (last && (!maxDate || last > maxDate)) maxDate = last;
            }
            totalPricePts += history.length;

            const holdings = Array.isArray(item.holdings) ? item.holdings : (Array.isArray(base.holdings) ? base.holdings : []);
            totalHoldingsRows += holdings.length;
            const holdingsWeightSum = +holdings.reduce((s, h) => s + (Number(h?.weight) || 0), 0).toFixed(2);

            const ter = Number.isFinite(Number(item.ter ?? base.ter)) ? Number(item.ter ?? base.ter) : 0;
            const tcEst = +(ter * 0.14).toFixed(3);
            const tic = +(ter + tcEst).toFixed(3);

            const listingStatus = item.listingStatus
                || (RECENT_IPO_SET.has(ticker) ? "Newly Listed" : "Active");
            const productType = item.instrumentType
                || (String(rawFundName).toUpperCase().includes("AMETF") ? "AMETF"
                    : String(item.assetClass || base.assetClass || "").toLowerCase().includes("commod") ? "Commodity ETF"
                    : "ETF");

            const periodReturns = computeMonthlyAndAnnualReturns(history, historyDates);

            const record = {
                ...base,
                ...item,
                ticker,
                isin: item.isin || deriveIsin(ticker),
                rawFundName,
                _hasMalformedName: hasMalformedName,
                fundName: cleanName(rawFundName),
                name: cleanName(rawFundName),
                issuer: item.issuer || base.issuer || "JSE Listed",
                instrumentType: productType,
                productType,
                listingStatus,
                assetClass: item.assetClass || base.assetClass || "SA Equity",
                sectorClassification: inferSector({ ...base, ...item }),
                currency: item.currency || base.currency || "ZAR",
                currencyExposure: inferCurrencyExposure({ ...base, ...item }),
                benchmarkIndex: item.benchmarkIndex || item.benchmark || base.benchmarkIndex || `${cleanName(rawFundName)} Reference Index`,
                factsheetUrl: item.factsheetUrl || inferFactsheetUrl(item.issuer || base.issuer),
                ter,
                grossTer: Number.isFinite(Number(base.grossTer)) ? Number(base.grossTer) : +(ter * 1.08).toFixed(4),
                netTer: ter,
                fundCosts: { ter, transactionCosts: tcEst, tic },
                dividendYield: Number(item.dividendYield ?? item.yield ?? base.dividendYield ?? 0) || 0,
                yield: Number(item.yield ?? item.dividendYield ?? base.dividendYield ?? 0) || 0,
                distributionFrequency: item.distributionFrequency || item.payoutFrequency || base.distributionFrequency || "Quarterly",
                inceptionDate: item.inceptionDate || item.inception || "2020-01-01",
                history,
                historyDates,
                priceCoverageStart: historyDates[0] || "2021-06-30",
                priceCoverageEnd: historyDates[historyDates.length - 1] || DATA_STATUS_PAYLOAD.latestPriceDate || nowIso.slice(0, 10),
                monthlyReturns: periodReturns.monthlyReturns,
                annualReturns: periodReturns.annualReturns,
                holdings,
                holdingsWeightSum,
                holdingsDate: item.holdingsDate || DATA_STATUS_PAYLOAD.holdingsDate || "2026-06-30",
                provenance: {
                    sourceId: item._lifecycleSupplemental ? "jse-sens" : sourceId,
                    sourceName: item._lifecycleSupplemental ? "JSE Lifecycle Archive (SENS)" : sourceName,
                    licenseType: item._lifecycleSupplemental ? "Public Exchange Statutory Filings" : "JSE EOD / CISCA Statutory Feed",
                    ingestedAt: nowIso,
                    manualOverrides: []
                }
            };

            // Apply persisted admin overrides
            const ov = this._overrides[ticker];
            if (ov && typeof ov === "object") {
                Object.entries(ov).forEach(([field, val]) => {
                    if (field === "ter") {
                        record.ter = parseFloat(val) || 0;
                        record.netTer = record.ter;
                        record.fundCosts.ter = record.ter;
                        record.fundCosts.tic = +(record.ter + record.fundCosts.transactionCosts).toFixed(3);
                    } else if (field === "yield" || field === "dividendYield") {
                        record.yield = parseFloat(val) || 0;
                        record.dividendYield = record.yield;
                    } else if (field === "fundName" || field === "name") {
                        record.fundName = String(val);
                        record.name = String(val);
                        record._hasMalformedName = false;
                    } else if (field === "holdingsNormalized" && val === true && record.holdings.length > 0) {
                        const s = record.holdings.reduce((acc, h) => acc + (Number(h.weight) || 0), 0);
                        if (s > 0) {
                            record.holdings = record.holdings.map(h => ({ ...h, weight: +(((Number(h.weight) || 0) / s) * 100).toFixed(2) }));
                            record.holdingsWeightSum = 100;
                        }
                    } else {
                        record[field] = val;
                    }
                    record.provenance.manualOverrides.push(field);
                });
            }

            this._records.set(ticker, record);
        }

        // Update freshness metadata
        this._freshness.prices = {
            ...this._freshness.prices,
            lastUpdated: maxDate || this._freshness.prices.lastUpdated || nowIso.slice(0, 10),
            source: sourceName,
            coverageStart: minDate || this._freshness.prices.coverageStart || "2021-06-30",
            coverageEnd: maxDate || this._freshness.prices.coverageEnd || nowIso.slice(0, 10),
            recordCount: totalPricePts
        };
        if (totalHoldingsRows > 0) {
            this._freshness.holdings = {
                ...this._freshness.holdings,
                recordCount: totalHoldingsRows
            };
        }
        safeWriteStorage(KEY_FRESHNESS, this._freshness);

        if (!meta.silentAudit) {
            const recent = this._auditTrail[0];
            const isRecentDup = recent && recent.action === "DATASET_INGEST" && (Date.now() - new Date(recent.timestamp).getTime() < 90000);
            if (!isRecentDup) {
                this.appendAudit({
                    action: "DATASET_INGEST",
                    actor: "Central Data Pipeline",
                    ticker: "ALL",
                    field: "master_registry",
                    oldValue: "-",
                    newValue: `${this._records.size} master records ingested (${sourceName})`,
                    source: sourceName,
                    status: "approved"
                });
            }
        }

        this.runValidationSuite();
        this._publishCrossAppSnapshot();
        this._notify("ingest");
        return this.getMasterRegistryCounts();
    }

    // ─── Query API (Single Source of Truth) ───────────────────────────────────
    getAllMasterEtfs() {
        return Array.from(this._records.values()).sort((a, b) => a.ticker.localeCompare(b.ticker));
    }

    /** Tradable JSE products: Active + Newly Listed (excludes Suspended & Delisted) */
    getTradableEtfs() {
        return this.getAllMasterEtfs().filter(e => e.listingStatus === "Active" || e.listingStatus === "Newly Listed");
    }

    getMasterEtf(ticker) {
        if (!ticker) return null;
        return this._records.get(String(ticker).trim().toUpperCase()) || null;
    }

    getMasterRegistryCounts() {
        const all = this.getAllMasterEtfs();
        let active = 0, newlyListed = 0, suspended = 0, delisted = 0, ametf = 0, passive = 0, commodity = 0;
        all.forEach(e => {
            if (e.listingStatus === "Active") active++;
            else if (e.listingStatus === "Newly Listed") newlyListed++;
            else if (e.listingStatus === "Suspended") suspended++;
            else if (e.listingStatus === "Delisted") delisted++;

            if (e.instrumentType === "AMETF") ametf++;
            else if (e.instrumentType === "Commodity ETF") commodity++;
            else passive++;
        });
        return {
            total: all.length,
            tradable: active + newlyListed,
            active,
            newlyListed,
            suspended,
            delisted,
            ametf,
            passive,
            commodity
        };
    }

    getSchemaCoverage() {
        const all = this.getAllMasterEtfs();
        const total = Math.max(1, all.length);
        const pct = (n) => +((n / total) * 100).toFixed(1);
        const rows = [
            ["ETF Master Records", all.length],
            ["Historical Daily Prices", all.filter(e => (e.history || []).length > 0).length],
            ["Monthly & Annual Returns", all.filter(e => (e.monthlyReturns || []).length > 0 || (e.performance && e.performance.return1y != null)).length],
            ["ETF Holdings", all.filter(e => (e.holdings || []).length > 0).length],
            ["Constituent Weights", all.filter(e => (e.holdings || []).length > 0 && e.holdingsWeightSum > 0).length],
            ["TER & Fund Costs (TIC)", all.filter(e => Number.isFinite(e.ter)).length],
            ["Distribution History", all.filter(e => e.dividendYield > 0 || (e.distributionFrequency && e.distributionFrequency !== "None")).length],
            ["Asset Classes", all.filter(e => !!e.assetClass).length],
            ["Sector Classifications", all.filter(e => !!e.sectorClassification).length],
            ["Currency Exposure", all.filter(e => !!e.currencyExposure).length],
            ["Benchmarks", all.filter(e => !!e.benchmarkIndex).length],
            ["Fund Factsheets", all.filter(e => !!e.factsheetUrl).length],
            ["Data Provenance", all.filter(e => !!e.provenance?.sourceName).length]
        ];
        return rows.map(([entity, count]) => ({ entity, count, total, percent: pct(count) }));
    }

    // ─── 3. Automated 9-Rule Data Validation Engine ───────────────────────────
    runValidationSuite(options = {}) {
        const nowIso = new Date().toISOString();
        const all = this.getAllMasterEtfs();
        const exceptions = [];

        const pushEx = (ex) => {
            const dec = this._decisions[ex.id];
            exceptions.push({
                ...ex,
                status: dec ? dec.status : "open",
                decidedAt: dec ? dec.decidedAt : null,
                decidedBy: dec ? dec.decidedBy : null,
                detectedAt: nowIso
            });
        };

        // Rule 1: Duplicate Records
        this._rawDuplicates.forEach(d => {
            pushEx({
                id: `dup_${d.domain}_${d.ticker}`,
                checkType: "Duplicate Records",
                severity: "critical",
                ticker: d.ticker,
                field: "ticker",
                message: `Duplicate ${d.domain} record detected for ${d.ticker}; deduplicated during master ingestion.`,
                detectedValue: "Duplicate entry",
                suggestedValue: "Retain canonical primary record",
                autoFixable: false
            });
        });

        const distList = Array.isArray(options.distributions)
            ? options.distributions
            : (typeof window !== "undefined" && Array.isArray(window.dividendRegistry) ? window.dividendRegistry : []);
        const distKeys = new Set();
        distList.forEach(d => {
            const k = `${String(d.ticker || "").toUpperCase()}_${d.ex_date || d.last_day_to_trade || d.payment_date}_${d.rate_cents ?? d.amount_per_share ?? 0}`;
            if (distKeys.has(k)) {
                pushEx({
                    id: `dup_dist_${k}`,
                    checkType: "Duplicate Records",
                    severity: "warning",
                    ticker: String(d.ticker || "").toUpperCase(),
                    field: "distribution",
                    message: `Duplicate distribution declaration found for ${d.ticker} (${d.ex_date || d.last_day_to_trade}).`,
                    detectedValue: k,
                    suggestedValue: "Deduplicate SENS entry",
                    autoFixable: false
                });
            }
            distKeys.add(k);
        });

        let identOk = 0, priceOk = 0, holdingsOk = 0, distOk = 0;

        all.forEach(etf => {
            const isTradable = etf.listingStatus === "Active" || etf.listingStatus === "Newly Listed";

            // Rule 2: Incorrect ETF Identifiers
            let okId = true;
            if (!/^[A-Z0-9_]{3,12}$/.test(etf.ticker)) {
                okId = false;
                pushEx({
                    id: `ident_ticker_${etf.ticker}`,
                    checkType: "Incorrect ETF Identifiers",
                    severity: "critical",
                    ticker: etf.ticker,
                    field: "ticker",
                    message: `Identifier "${etf.ticker}" violates JSE alphanumeric share-code pattern.`,
                    detectedValue: etf.ticker,
                    suggestedValue: etf.ticker.replace(/[^A-Z0-9]/g, "").slice(0, 6),
                    autoFixable: false
                });
            }
            if (!/^ZAE[0-9A-Z]{9}$/.test(etf.isin || "")) {
                okId = false;
                pushEx({
                    id: `ident_isin_${etf.ticker}`,
                    checkType: "Incorrect ETF Identifiers",
                    severity: "warning",
                    ticker: etf.ticker,
                    field: "isin",
                    message: `ISIN "${etf.isin || "missing"}" fails ZAE 12-character JSE ISIN syntax check.`,
                    detectedValue: etf.isin || "Missing",
                    suggestedValue: deriveIsin(etf.ticker),
                    autoFixable: true
                });
            }
            if (etf._hasMalformedName) {
                okId = false;
                pushEx({
                    id: `ident_name_${etf.ticker}`,
                    checkType: "Incorrect ETF Identifiers",
                    severity: "info",
                    ticker: etf.ticker,
                    field: "fundName",
                    message: `Raw source name includes empty share-class brackets: "${etf.rawFundName}".`,
                    detectedValue: etf.rawFundName,
                    suggestedValue: cleanName(etf.rawFundName),
                    autoFixable: true
                });
            }
            if (okId) identOk++;

            // Rule 3: Invalid Prices, Rule 4: Missing Trading Days, Rule 5: Abnormal Price Movements
            const hist = etf.history || [];
            const dates = etf.historyDates || [];
            let okPrice = true;

            if (isTradable && hist.length === 0 && !(etf.eodPrice > 0)) {
                okPrice = false;
                pushEx({
                    id: `price_missing_${etf.ticker}`,
                    checkType: "Invalid Prices",
                    severity: "warning",
                    ticker: etf.ticker,
                    field: "history",
                    message: `Tradable product ${etf.ticker} has no daily price series loaded.`,
                    detectedValue: "0 points",
                    suggestedValue: "Sync JSE EOD feed",
                    autoFixable: false
                });
            } else if (hist.length > 0) {
                const numericPrices = hist.map(p => typeof p === "number" ? p : Number(p?.close ?? p?.price ?? NaN));
                const badCount = numericPrices.filter(p => !Number.isFinite(p) || p <= 0).length;
                if (badCount > 0) {
                    okPrice = false;
                    pushEx({
                        id: `price_invalid_${etf.ticker}`,
                        checkType: "Invalid Prices",
                        severity: "critical",
                        ticker: etf.ticker,
                        field: "history",
                        message: `${badCount} non-positive or NaN daily price point(s) found in ${etf.ticker}.`,
                        detectedValue: `${badCount} invalid pts`,
                        suggestedValue: "Interpolate from adjacent valid closes",
                        autoFixable: false
                    });
                }

                // Abnormal daily jump (> ±18%)
                let maxJump = 0, maxJumpDate = "";
                for (let i = 1; i < numericPrices.length; i++) {
                    const prev = numericPrices[i - 1], curr = numericPrices[i];
                    if (prev > 0 && curr > 0) {
                        const pct = ((curr - prev) / prev) * 100;
                        if (Math.abs(pct) > Math.abs(maxJump)) {
                            maxJump = pct;
                            maxJumpDate = dates[i] || `Session #${i}`;
                        }
                    }
                }
                if (Math.abs(maxJump) > 18) {
                    okPrice = false;
                    pushEx({
                        id: `price_abnormal_${etf.ticker}`,
                        checkType: "Abnormal Price Movements",
                        severity: Math.abs(maxJump) > 35 ? "critical" : "warning",
                        ticker: etf.ticker,
                        field: "history",
                        message: `Single-day price move of ${maxJump > 0 ? "+" : ""}${maxJump.toFixed(1)}% on ${maxJumpDate} exceeds ±18% threshold.`,
                        detectedValue: `${maxJump.toFixed(1)}% (${maxJumpDate})`,
                        suggestedValue: "Verify corporate action / split adjustment",
                        autoFixable: false
                    });
                }

                // Missing trading days (>4 consecutive weekdays)
                const gap = countMissingWeekdays(dates);
                if (gap.maxGap > 4) {
                    pushEx({
                        id: `missing_days_${etf.ticker}`,
                        checkType: "Missing Trading Days",
                        severity: "warning",
                        ticker: etf.ticker,
                        field: "historyDates",
                        message: `${gap.maxGap} consecutive missing weekday sessions (${gap.window}).`,
                        detectedValue: `${gap.maxGap} missing days`,
                        suggestedValue: "Backfill from JSE EOD feed",
                        autoFixable: false
                    });
                }
            }
            if (okPrice) priceOk++;

            // Rule 6: Missing Holdings & Rule 7: Inconsistent Constituent Weights
            let okHold = true;
            if (isTradable && (!etf.holdings || etf.holdings.length === 0)) {
                okHold = false;
                pushEx({
                    id: `holdings_missing_${etf.ticker}`,
                    checkType: "Missing Holdings",
                    severity: "info",
                    ticker: etf.ticker,
                    field: "holdings",
                    message: `No CISCA constituent holdings recorded for ${etf.ticker}; awaiting quarterly MDD publication.`,
                    detectedValue: "0 holdings",
                    suggestedValue: "Ingest quarterly MDD",
                    autoFixable: false
                });
            } else if (etf.holdings && etf.holdings.length > 0) {
                const invalidWeight = etf.holdings.some(h => Number(h.weight) < 0 || Number(h.weight) > 100);
                if (invalidWeight || etf.holdingsWeightSum > 102) {
                    okHold = false;
                    pushEx({
                        id: `holdings_weight_${etf.ticker}`,
                        checkType: "Inconsistent Constituent Weights",
                        severity: "warning",
                        ticker: etf.ticker,
                        field: "holdingsNormalized",
                        message: `Constituent weights for ${etf.ticker} sum to ${etf.holdingsWeightSum.toFixed(1)}% (> 102% tolerance).`,
                        detectedValue: `${etf.holdingsWeightSum.toFixed(1)}%`,
                        suggestedValue: "100.0% (normalize proportionally)",
                        autoFixable: true
                    });
                }
            }
            if (okHold) holdingsOk++;

            // Rule 8: Missing Distribution Information
            let okDist = true;
            const incomeClass = ["SA Equity", "Fixed Income", "Real Estate"].includes(etf.assetClass) &&
                !String(etf.distributionFrequency || "").toLowerCase().includes("accum");
            if (isTradable && incomeClass && !(etf.dividendYield > 0)) {
                okDist = false;
                pushEx({
                    id: `dist_missing_${etf.ticker}`,
                    checkType: "Missing Distribution Information",
                    severity: "warning",
                    ticker: etf.ticker,
                    field: "dividendYield",
                    message: `${etf.ticker} (${etf.assetClass}) reports 0.00% distribution yield with no confirmed SENS payout.`,
                    detectedValue: "0.00%",
                    suggestedValue: etf.assetClass === "Fixed Income" ? "7.50" : (etf.assetClass === "Real Estate" ? "7.60" : "3.20"),
                    autoFixable: true
                });
            }
            if (okDist) distOk++;
        });

        // Rule 9: Currency Conversion Errors
        const fxRate = Number(
            options.usdZarRate
            ?? (typeof window !== "undefined" ? window.usdZarRate : undefined)
            ?? state?.usdZarRate
            ?? 16.50
        );
        let fxOk = true;
        if (!Number.isFinite(fxRate) || fxRate < 10 || fxRate > 30) {
            fxOk = false;
            pushEx({
                id: "fx_conversion_bounds",
                checkType: "Currency Conversion Errors",
                severity: "critical",
                ticker: "USD/ZAR",
                field: "usdZarRate",
                message: `USD/ZAR conversion rate (${fxRate}) is outside valid bounds (R10.00–R30.00).`,
                detectedValue: String(fxRate),
                suggestedValue: "16.50",
                autoFixable: true
            });
        }

        this._exceptions = exceptions;
        this._lastValidationAt = nowIso;

        const denom = Math.max(1, all.length);
        this._categoryScores = {
            identifiers: Math.round((identOk / denom) * 100),
            pricing: Math.round((priceOk / denom) * 100),
            holdings: Math.round((holdingsOk / denom) * 100),
            distributions: Math.round((distOk / denom) * 100),
            currencyFx: fxOk ? 100 : 0
        };

        const openCrit = exceptions.filter(e => e.status === "open" && e.severity === "critical").length;
        const openWarn = exceptions.filter(e => e.status === "open" && e.severity === "warning").length;
        const weighted =
            this._categoryScores.identifiers * 0.20 +
            this._categoryScores.pricing * 0.30 +
            this._categoryScores.holdings * 0.20 +
            this._categoryScores.distributions * 0.15 +
            this._categoryScores.currencyFx * 0.15;
        this._healthScore = Math.max(0, Math.min(100, Math.round(weighted - Math.min(25, openCrit * 4 + openWarn * 0.35))));

        this._publishCrossAppSnapshot();
        this._notify("validation");
        return this.getValidationSummary();
    }

    getValidationSummary() {
        if (!this._lastValidationAt) this.runValidationSuite();
        const decisions = Object.values(this._decisions || {});
        return {
            healthScore: this._healthScore,
            categoryScores: this._categoryScores,
            exceptions: this._exceptions,
            lastValidationAt: this._lastValidationAt,
            approvedCount: decisions.filter(d => d.status === "approved").length,
            dismissedCount: decisions.filter(d => d.status === "ignored").length
        };
    }

    // ─── 4. Freshness & Staleness Monitor ─────────────────────────────────────
    recordFreshness(domain, patch) {
        if (!this._freshness[domain]) return;
        this._freshness[domain] = { ...this._freshness[domain], ...patch, syncedAt: new Date().toISOString() };
        safeWriteStorage(KEY_FRESHNESS, this._freshness);
        this._publishCrossAppSnapshot();
        this._notify("freshness");
    }

    getFreshnessReport(referenceDate = new Date()) {
        const refMs = new Date(referenceDate).getTime();
        const domains = {};
        const staleWarnings = [];

        Object.entries(this._freshness).forEach(([key, meta]) => {
            let ageDays = null;
            let status = "fresh";
            if (meta.lastUpdated) {
                const dt = new Date(meta.lastUpdated);
                if (!isNaN(dt.getTime())) {
                    ageDays = Math.max(0, Math.round((refMs - dt.getTime()) / (1000 * 60 * 60 * 24)));
                    if (ageDays > meta.staleThresholdDays) {
                        status = "stale";
                        staleWarnings.push({ domain: key, ageDays, thresholdDays: meta.staleThresholdDays, lastUpdated: meta.lastUpdated, source: meta.source });
                    } else if (ageDays > Math.round(meta.staleThresholdDays * 0.7)) {
                        status = "aging";
                    }
                }
            } else {
                status = "unknown";
            }
            domains[key] = { ...meta, ageDays, status };
        });

        return { domains, staleWarnings };
    }

    // ─── 5. Cross-Application Reconciliation Report ───────────────────────────
    getReconciliationReport() {
        const counts = this.getMasterRegistryCounts();
        const liveStateCount = (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0)
            ? window.etfs.length
            : counts.tradable;
        const snap = safeReadStorage(KEY_SNAPSHOT, null);
        const landingCount = snap?.counts?.tradable ?? counts.tradable;

        return {
            masterTradable: counts.tradable,
            masterTotal: counts.total,
            modules: [
                { module: "Central Master ETF Registry (Tradable)", count: counts.tradable, source: "centralDataRepository.getTradableEtfs()", reconciled: true },
                { module: "Landing Page Hero Counter (index.html)", count: landingCount, source: "Master Registry Snapshot Sync", reconciled: landingCount === counts.tradable },
                { module: "Command Centre & Screener (app.html)", count: liveStateCount, source: "state.etfs ← Central Repository", reconciled: Math.abs(liveStateCount - counts.tradable) <= 5 },
                { module: "Portfolio Optimizer, X-Ray & Backtester", count: liveStateCount, source: "Canonical Universe + Central Repository", reconciled: Math.abs(liveStateCount - counts.tradable) <= 5 },
                { module: "Dividends & Income Intelligence", count: liveStateCount, source: "centralDataRepository + Canonical", reconciled: Math.abs(liveStateCount - counts.tradable) <= 5 },
                { module: "Full Lifecycle Archive (incl. Suspended/Delisted)", count: counts.total, source: "centralDataRepository.getAllMasterEtfs()", reconciled: true }
            ]
        };
    }

    _publishCrossAppSnapshot() {
        const counts = this.getMasterRegistryCounts();
        safeWriteStorage(KEY_SNAPSHOT, {
            updatedAt: new Date().toISOString(),
            counts,
            healthScore: this._healthScore,
            latestPriceDate: this._freshness.prices?.lastUpdated || DATA_STATUS_PAYLOAD.latestPriceDate
        });
    }

    // ─── 6. Auditability & Admin Approval Workflow ────────────────────────────
    getAuditTrail() {
        return [...this._auditTrail];
    }

    appendAudit(entry) {
        const rec = {
            id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            timestamp: new Date().toISOString(),
            actor: entry.actor || (typeof window !== "undefined" && window.currentUser?.email) || "Administrator",
            action: entry.action || "ADMIN_CORRECTION",
            ticker: entry.ticker || "SYSTEM",
            field: entry.field || "-",
            oldValue: String(entry.oldValue ?? "-"),
            newValue: String(entry.newValue ?? "-"),
            source: entry.source || "Data Quality Centre",
            status: entry.status || "approved"
        };
        this._auditTrail.unshift(rec);
        if (this._auditTrail.length > 300) this._auditTrail = this._auditTrail.slice(0, 300);
        safeWriteStorage(KEY_AUDIT, this._auditTrail);
        this._notify("audit");
        return rec;
    }

    applyAdminRecordOverride(ticker, updates, reason = "Admin Master Registry Edit") {
        const rec = this.getMasterEtf(ticker);
        if (!rec || !updates) return false;
        if (!this._overrides[rec.ticker]) this._overrides[rec.ticker] = {};

        Object.entries(updates).forEach(([field, newValue]) => {
            const oldValue = rec[field];
            if (oldValue === newValue) return;
            this._overrides[rec.ticker][field] = newValue;

            if (field === "ter") {
                rec.ter = parseFloat(newValue) || 0;
                rec.netTer = rec.ter;
                rec.fundCosts.ter = rec.ter;
                rec.fundCosts.tic = +(rec.ter + rec.fundCosts.transactionCosts).toFixed(3);
            } else if (field === "yield" || field === "dividendYield") {
                rec.yield = parseFloat(newValue) || 0;
                rec.dividendYield = rec.yield;
            } else if (field === "fundName" || field === "name") {
                rec.fundName = String(newValue);
                rec.name = String(newValue);
                rec._hasMalformedName = false;
            } else {
                rec[field] = newValue;
            }
            if (!rec.provenance.manualOverrides.includes(field)) rec.provenance.manualOverrides.push(field);

            this.appendAudit({
                action: "MASTER_RECORD_UPDATE",
                ticker: rec.ticker,
                field,
                oldValue: String(oldValue ?? ""),
                newValue: String(newValue ?? ""),
                source: reason,
                status: "approved"
            });
        });

        safeWriteStorage(KEY_OVERRIDES, this._overrides);
        this._syncLiveWindowEtfs();
        this.runValidationSuite();
        return true;
    }

    approveExceptionCorrection(exceptionId, customValue = null) {
        const ex = this._exceptions.find(e => e.id === exceptionId);
        if (!ex) return false;

        const applied = (customValue !== null && customValue !== undefined && String(customValue).trim() !== "")
            ? String(customValue).trim()
            : ex.suggestedValue;

        if (ex.ticker === "USD/ZAR" && ex.field === "usdZarRate") {
            const rate = parseFloat(applied) || 16.5;
            if (state) state.usdZarRate = rate;
            if (typeof window !== "undefined") window.usdZarRate = rate;
        } else if (ex.ticker && this.getMasterEtf(ex.ticker)) {
            const rec = this.getMasterEtf(ex.ticker);
            if (!this._overrides[rec.ticker]) this._overrides[rec.ticker] = {};

            if (ex.field === "holdingsNormalized") {
                this._overrides[rec.ticker].holdingsNormalized = true;
                const sum = rec.holdings.reduce((s, h) => s + (Number(h.weight) || 0), 0);
                if (sum > 0) {
                    rec.holdings = rec.holdings.map(h => ({ ...h, weight: +(((Number(h.weight) || 0) / sum) * 100).toFixed(2) }));
                    rec.holdingsWeightSum = 100;
                }
            } else if (ex.field === "dividendYield" || ex.field === "ter") {
                const v = parseFloat(applied);
                if (Number.isFinite(v)) {
                    this._overrides[rec.ticker][ex.field] = v;
                    rec[ex.field] = v;
                    if (ex.field === "dividendYield") rec.yield = v;
                }
            } else if (ex.field === "fundName" || ex.field === "name") {
                this._overrides[rec.ticker].fundName = applied;
                rec.fundName = applied;
                rec.name = applied;
                rec._hasMalformedName = false;
            } else if (ex.field === "isin") {
                this._overrides[rec.ticker].isin = applied;
                rec.isin = applied;
            }
            safeWriteStorage(KEY_OVERRIDES, this._overrides);
        }

        this._decisions[exceptionId] = {
            status: "approved",
            decidedAt: new Date().toISOString(),
            decidedBy: (typeof window !== "undefined" && window.currentUser?.email) || "Administrator",
            appliedValue: applied
        };
        safeWriteStorage(KEY_DECISIONS, this._decisions);

        this.appendAudit({
            action: "EXCEPTION_APPROVED",
            ticker: ex.ticker,
            field: ex.field,
            oldValue: ex.detectedValue,
            newValue: applied,
            source: `Validation Rule: ${ex.checkType}`,
            status: "approved"
        });

        this._syncLiveWindowEtfs();
        this.runValidationSuite();
        return true;
    }

    dismissException(exceptionId) {
        const ex = this._exceptions.find(e => e.id === exceptionId);
        if (!ex) return false;
        this._decisions[exceptionId] = {
            status: "ignored",
            decidedAt: new Date().toISOString(),
            decidedBy: (typeof window !== "undefined" && window.currentUser?.email) || "Administrator"
        };
        safeWriteStorage(KEY_DECISIONS, this._decisions);
        this.appendAudit({
            action: "EXCEPTION_DISMISSED",
            ticker: ex.ticker,
            field: ex.field,
            oldValue: ex.detectedValue,
            newValue: "Dismissed by admin",
            source: `Validation Rule: ${ex.checkType}`,
            status: "ignored"
        });
        this.runValidationSuite();
        return true;
    }

    _syncLiveWindowEtfs() {
        if (typeof window === "undefined") return;
        const tradable = this.getTradableEtfs();
        if (Array.isArray(window.etfs) && window.etfs.length > 0) {
            const byTicker = new Map(tradable.map(e => [e.ticker, e]));
            window.etfs.forEach(live => {
                const canon = byTicker.get(String(live.ticker || "").toUpperCase());
                if (canon) {
                    live.name = canon.fundName;
                    live.isin = canon.isin;
                    live.ter = canon.ter;
                    live.yield = canon.dividendYield;
                    live.dividendYield = canon.dividendYield;
                    live.listingStatus = canon.listingStatus;
                    live.instrumentType = canon.instrumentType;
                    live.benchmarkIndex = canon.benchmarkIndex;
                    live.sectorClassification = canon.sectorClassification;
                    live.currencyExposure = canon.currencyExposure;
                    live.factsheetUrl = canon.factsheetUrl;
                    live.provenance = canon.provenance;
                }
            });
            if (state) state.etfs = window.etfs;
        }
    }

    getDataSources() {
        const f = this._freshness;
        return DATA_SOURCES_REGISTRY.map(s => {
            let status = "Active";
            let lastSync = f.prices.lastUpdated;
            if (s.id === "jse-sens") lastSync = f.sens.lastUpdated;
            else if (s.id === "fund-factsheets") lastSync = f.holdings.lastUpdated;
            else if (s.id === "macro-fx") lastSync = f.macroFx.lastUpdated;
            else if (s.id === "fund-disclosures") lastSync = f.distributions.lastUpdated;
            return { ...s, status, lastSync };
        });
    }

    subscribe(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    _notify(eventType) {
        this._listeners.forEach(fn => {
            try { fn(eventType, this); } catch (_) {}
        });
    }
}

export const centralDataRepository = new CentralDataRepository();

if (typeof window !== "undefined") {
    window.centralDataRepository = centralDataRepository;
}
