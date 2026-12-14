/**
 * js/modules/portfolioDoctorEngine.js
 * JSE ETF Analyzer — Intelligent Portfolio Doctor Quantitative Engine
 *
 * Pure, deterministic, explainable 7-dimension portfolio diagnostic engine:
 *   1. Concentration Risk (companies, sectors, ETFs, effective underlying holdings 1/HHI)
 *   2. Duplication Risk (overlapping ETF pairs, combined company/sector/geo exposure, effective % duplicated)
 *   3. Currency Risk (direct vs indirect Rand-hedge ZAR, USD/EUR/GBP/Gold/Other FX, ZAR appreciation/depreciation shocks)
 *   4. Cost Analysis (weighted TER, annual Rand fees, multi-year drag, lower-cost JSE ETF peer swaps)
 *   5. Performance Analysis (per-ETF vs benchmark, consistent underperformers, volatility check, rolling 12M returns)
 *   6. Risk Analysis (volatility, Sharpe, Sortino, max drawdown, downside deviation, 95% VaR/CVaR, correlation concentration)
 *   7. Actionable Diagnostic Report & Non-Destructive Allocation Scenarios
 *      - Strengths, Weaknesses, Concentration Warnings, Cost Savings, Diversification, Alternative ETF Combinations
 *      - Concrete Suggested Scenarios with Existing vs Proposed weights, TER delta, Historical Risk/Return deltas,
 *        and Underlying Company Exposure changes
 *      - Isolated Simulation Sandbox store (never mutates actual Builder or Tracker portfolios)
 *
 * Regulatory Guardrail:
 * All metrics distinguish historical data, metadata estimates, and model simulations.
 * Observations explain quantitative reasoning and do NOT constitute regulated FAIS financial advice
 * or guaranteed future performance.
 */

import { getCanonicalEtf, getAllCanonicalEtfs } from "../core/canonicalUniverse.js";
import { state } from "../core/state.js";
import {
    calculateDailyReturns,
    calculateCagr,
    calculateVolatility,
    calculateDownsideDeviation,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateDrawdowns,
    calculateVaR,
    calculateRollingReturns,
    DEFAULT_SA_RISK_FREE_RATE,
    JSE_TRADING_DAYS_PER_YEAR
} from "../core/calcEngine.js";
import { calculatePairwiseOverlap } from "./overlap.js";
import { analyzeHiddenConcentration } from "./hiddenConcentration.js";
import { calculateEffectiveDiversification } from "./effectiveDiversification.js";
import { calculateEtfQualityScore } from "./etfQualityScore.js";

export const DOCTOR_SIMULATIONS_STORAGE_KEY = "jse_portfolio_doctor_simulations_v1";

export const DOCTOR_REGULATORY_DISCLAIMER =
    "Analytical & Educational Diagnostic Only: Historical returns, volatility, and scenario comparisons are computed from past JSE market data and fund disclosures and are NOT guaranteed future returns. Diagnostic observations explain mathematical portfolio properties and do NOT constitute personalised or regulated financial advice under the South African Financial Advisory and Intermediary Services (FAIS) Act.";

// ─── HELPERS & CATALOG LOOKUP ────────────────────────────────────────────────

function getCatalogEtfs(providedEtfs) {
    if (Array.isArray(providedEtfs) && providedEtfs.length > 0) return providedEtfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
    return getAllCanonicalEtfs() || [];
}

function findEtfRecord(ticker, allEtfs) {
    const upper = String(ticker || "").toUpperCase();
    const live = (allEtfs || []).find(e => String(e.ticker || "").toUpperCase() === upper);
    const canonical = getCanonicalEtf(upper);
    if (live && canonical) {
        return {
            ...canonical,
            ...live,
            ticker: upper,
            name: live.name || canonical.fundName || upper,
            fundName: live.name || canonical.fundName || upper,
            assetClass: live.assetClass || canonical.assetClass || "SA Equity",
            ter: Number.isFinite(Number(live.ter)) ? Number(live.ter) : (Number.isFinite(Number(canonical.ter)) ? Number(canonical.ter) : 0.35),
            holdings: (Array.isArray(live.holdings) && live.holdings.length > 0) ? live.holdings : (canonical.holdings || []),
            history: (Array.isArray(live.history) && live.history.length > 0) ? live.history : (canonical.history || []),
            geography: live.geography || canonical.geography || (String(live.assetClass || canonical.assetClass || "").includes("Global") ? "Global" : "South Africa"),
            riskMetrics: live.riskMetrics || canonical.riskMetrics || {}
        };
    }
    if (live) {
        return {
            ...live,
            ticker: upper,
            name: live.name || upper,
            fundName: live.name || upper,
            assetClass: live.assetClass || "SA Equity",
            ter: Number.isFinite(Number(live.ter)) ? Number(live.ter) : 0.35,
            holdings: Array.isArray(live.holdings) ? live.holdings : [],
            history: Array.isArray(live.history) ? live.history : [],
            geography: live.geography || (String(live.assetClass || "").includes("Global") ? "Global" : "South Africa"),
            riskMetrics: live.riskMetrics || {}
        };
    }
    if (canonical) {
        return {
            ...canonical,
            ticker: upper,
            name: canonical.fundName || upper,
            ter: Number.isFinite(Number(canonical.ter)) ? Number(canonical.ter) : 0.35,
            holdings: canonical.holdings || [],
            history: canonical.history || [],
            riskMetrics: canonical.riskMetrics || {}
        };
    }
    return {
        ticker: upper,
        name: upper,
        fundName: upper,
        assetClass: "SA Equity",
        ter: 0.35,
        holdings: [],
        history: [],
        geography: "South Africa",
        riskMetrics: { volatility: 0.16, maxDrawdown: -0.22, beta: 1.0 }
    };
}

function normalizeAllocations(rawAllocations) {
    const clean = {};
    let total = 0;
    Object.entries(rawAllocations || {}).forEach(([t, w]) => {
        const val = Number(w);
        if (Number.isFinite(val) && val > 0) {
            const key = String(t).toUpperCase().trim();
            clean[key] = (clean[key] || 0) + val;
            total += val;
        }
    });
    if (total <= 0) return { normalized: {}, rawTotal: 0, tickers: [] };
    const normalized = {};
    Object.entries(clean).forEach(([t, w]) => {
        normalized[t] = Number(((w / total) * 100).toFixed(2));
    });
    // Correct rounding residue on largest holding so weights sum to 100.00
    const tickers = Object.keys(normalized);
    const sumNorm = tickers.reduce((s, t) => s + normalized[t], 0);
    const diff = Number((100 - sumNorm).toFixed(2));
    if (Math.abs(diff) > 0 && tickers.length > 0) {
        const largest = tickers.reduce((a, b) => (normalized[a] >= normalized[b] ? a : b));
        normalized[largest] = Number((normalized[largest] + diff).toFixed(2));
    }
    return { normalized, rawTotal: Number(total.toFixed(2)), tickers };
}

function round(val, decimals = 2) {
    if (!Number.isFinite(val)) return 0;
    const f = Math.pow(10, decimals);
    return Math.round(val * f) / f;
}

function classifyMandate(etf) {
    const ticker = String(etf.ticker || "").toUpperCase();
    const name = `${etf.name || ""} ${etf.fundName || ""} ${etf.indexName || ""}`.toLowerCase();
    const ac = String(etf.assetClass || "").toLowerCase();

    if (ac.includes("commod") || ticker === "GLD" || ticker === "ETFGLD" || ticker === "NGPLT" || ticker === "NGPLD" || ticker === "ETFRHO" || ticker === "ETFPLT" || ticker === "ETFPLD" || name.includes("gold") || name.includes("platinum") || name.includes("rhodium") || name.includes("palladium")) {
        const isGold = ticker === "GLD" || ticker === "ETFGLD" || (name.includes("gold") && !name.includes("miner") && !name.includes("field"));
        return {
            mandate: isGold ? "Physical Gold Commodity" : "Precious Metals / Other Commodities",
            benchmark: isGold ? "GLD" : ticker,
            region: "Commodities / USD",
            isOffshore: true
        };
    }
    if (ac.includes("fixed") || ac.includes("bond") || ac.includes("money") || ac.includes("cash") || name.includes("govi") || name.includes("bond") || name.includes("traci") || name.includes("ilbi") || name.includes("income")) {
        const isGlobalBond = ac.includes("global") || name.includes("global") || name.includes("world") || name.includes("us treasury") || ticker === "ETFGGB";
        return {
            mandate: isGlobalBond ? "Global Fixed Income" : "SA Fixed Income",
            benchmark: isGlobalBond ? "ETFGGB" : "STXGVI",
            region: isGlobalBond ? "Global" : "South Africa",
            isOffshore: isGlobalBond
        };
    }
    if (ac.includes("property") || ac.includes("real estate") || name.includes("property") || name.includes("reit") || ticker === "STXPRO" || ticker === "CSPROP") {
        const isGlobalProp = ac.includes("global") || name.includes("global") || name.includes("world") || ticker === "SYGP" || ticker === "GLPROP";
        return {
            mandate: isGlobalProp ? "Global Property" : "SA Property",
            benchmark: isGlobalProp ? "SYGP" : "STXPRO",
            region: isGlobalProp ? "Global" : "South Africa",
            isOffshore: isGlobalProp
        };
    }
    if (name.includes("s&p 500") || name.includes("s&p500") || ticker === "SYG500" || ticker === "CSP500" || ticker === "ETF500" || ticker === "STX500") {
        return { mandate: "US Large-Cap Equity (S&P 500)", benchmark: "SYG500", region: "United States", isOffshore: true };
    }
    if (name.includes("nasdaq") || ticker === "STXNDQ" || ticker === "SYG4IR" || name.includes("4th industrial")) {
        return { mandate: "US Tech / Innovation Equity", benchmark: "STXNDQ", region: "United States", isOffshore: true };
    }
    if (ac.includes("global") || name.includes("msci world") || name.includes("world") || name.includes("global") || name.includes("all-world") || name.includes("emerging") || name.includes("euro") || name.includes("uk") || name.includes("japan") || name.includes("china") || etf.isOffshore) {
        if (name.includes("emerging") || ticker === "STXEMG" || ticker === "SYGEMF") {
            return { mandate: "Global Emerging Markets Equity", benchmark: "STXEMG", region: "Emerging Markets", isOffshore: true };
        }
        if (name.includes("euro") || ticker === "SYGEU") {
            return { mandate: "European Equity", benchmark: "SYGEU", region: "Europe", isOffshore: true };
        }
        if (name.includes("ftse") || name.includes("uk") || ticker === "SYGUK") {
            return { mandate: "UK Equity", benchmark: "SYGUK", region: "United Kingdom", isOffshore: true };
        }
        return { mandate: "Global Developed Equity", benchmark: "STXWDM", region: "Global Developed", isOffshore: true };
    }
    if (name.includes("divi") || name.includes("dividend") || ticker === "STXDIV" || ticker === "DIVTRX") {
        return { mandate: "SA Dividend / Income Equity", benchmark: "STX40", region: "South Africa", isOffshore: false };
    }
    if (name.includes("res") || name.includes("resource") || ticker === "STXRES") {
        return { mandate: "SA Resources Equity", benchmark: "STX40", region: "South Africa", isOffshore: false };
    }
    if (name.includes("fin") || ticker === "STXFIN") {
        return { mandate: "SA Financials Equity", benchmark: "STX40", region: "South Africa", isOffshore: false };
    }
    if (name.includes("ind") || ticker === "STXIND") {
        return { mandate: "SA Industrials Equity", benchmark: "STX40", region: "South Africa", isOffshore: false };
    }
    return { mandate: "SA Broad Equity", benchmark: "STX40", region: "South Africa", isOffshore: false };
}

// ─── PORTFOLIO DISCOVERY (BUILDER + TRACKER + REFERENCE) ─────────────────────

/**
 * Collects all portfolios diagnosable by the Portfolio Doctor from:
 * - Portfolio Builder (active custom basket + saved user portfolios)
 * - Portfolio Tracker (live brokerage transaction ledgers)
 * - Reference JSE Strategies
 */
export function collectDiagnosablePortfolios(options = {}) {
    const allEtfs = getCatalogEtfs(options.allEtfs);
    const results = [];
    const seenIds = new Set();

    // Helper to derive allocations & value from a transaction list
    const deriveFromTransactions = (txs) => {
        if (!Array.isArray(txs) || txs.length === 0) return null;
        const qtyMap = {};
        const costMap = {};
        txs.forEach(tx => {
            const ticker = String(tx.ticker || "").toUpperCase().trim();
            if (!ticker) return;
            const qty = Number(tx.quantity || tx.shares || 0);
            const price = Number(tx.price || tx.unit_price || 0);
            const type = String(tx.transaction_type || tx.type || "BUY").toUpperCase();
            if (type === "BUY" || type === "DEPOSIT" || type === "DRIP") {
                qtyMap[ticker] = (qtyMap[ticker] || 0) + qty;
                costMap[ticker] = (costMap[ticker] || 0) + qty * price;
            } else if (type === "SELL") {
                qtyMap[ticker] = Math.max(0, (qtyMap[ticker] || 0) - qty);
            }
        });
        const values = {};
        let totalValue = 0;
        Object.entries(qtyMap).forEach(([ticker, qty]) => {
            if (qty <= 0.0001) return;
            const etf = findEtfRecord(ticker, allEtfs);
            const lastPrice = Number(etf.price || (etf.history && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 0) || (costMap[ticker] / qty) || 100);
            // Note: JSE prices may be stored in Rands or cents; if price > 500 and cost basis implies Rands, align
            const val = qty * lastPrice;
            values[ticker] = val;
            totalValue += val;
        });
        if (totalValue <= 0) return null;
        const allocations = {};
        Object.entries(values).forEach(([ticker, val]) => {
            allocations[ticker] = round((val / totalValue) * 100, 2);
        });
        return { allocations, capitalZar: Math.round(totalValue) };
    };

    // 1. Portfolio Tracker Ledgers (live window.trackerTransactions or localStorage)
    let trackerTxs = (typeof window !== "undefined" && Array.isArray(window.trackerTransactions) && window.trackerTransactions.length > 0)
        ? window.trackerTransactions
        : [];
    if (trackerTxs.length === 0 && typeof localStorage !== "undefined") {
        try {
            const uid = (typeof window !== "undefined" && window.currentUser?.id) || state?.currentUser?.id || "guest";
            const raw = localStorage.getItem(`tracker_transactions_${uid}`) || localStorage.getItem("tracker_transactions_guest");
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) trackerTxs = parsed;
            }
        } catch (_) {}
    }

    if (trackerTxs.length > 0) {
        // Group by portfolio_id if multiple tracked portfolios exist
        const byPortId = {};
        trackerTxs.forEach(tx => {
            const pid = tx.portfolio_id || "tracker_ledger";
            if (!byPortId[pid]) byPortId[pid] = [];
            byPortId[pid].push(tx);
        });

        const overallDerived = deriveFromTransactions(trackerTxs);
        if (overallDerived && Object.keys(overallDerived.allocations).length > 0) {
            results.push({
                id: "tracker:all",
                name: "Portfolio Tracker · Consolidated Live Holdings",
                source: "tracker",
                sourceLabel: "Portfolio Tracker",
                allocations: overallDerived.allocations,
                capitalZar: overallDerived.capitalZar
            });
            seenIds.add("tracker:all");
        }

        Object.entries(byPortId).forEach(([pid, list]) => {
            if (Object.keys(byPortId).length <= 1 && pid === "tracker_ledger") return;
            const derived = deriveFromTransactions(list);
            if (derived && Object.keys(derived.allocations).length > 0) {
                const matchingUserPort = (state?.userPortfolios || []).find(p => p.id === pid);
                const id = `tracker:${pid}`;
                if (!seenIds.has(id)) {
                    results.push({
                        id,
                        name: matchingUserPort ? `${matchingUserPort.name} (Tracked)` : `Tracked Account (${pid})`,
                        source: "tracker",
                        sourceLabel: "Portfolio Tracker",
                        allocations: derived.allocations,
                        capitalZar: derived.capitalZar
                    });
                    seenIds.add(id);
                }
            }
        });
    }

    // 2. Portfolio Builder — Active Custom Basket
    const activeCustom = (state && state.customAllocations) || (typeof window !== "undefined" && window.customAllocations) || {};
    if (Object.keys(activeCustom).filter(t => Number(activeCustom[t]) > 0).length > 0) {
        const activeUserPort = (state?.userPortfolios || []).find(p => p.id === state?.activePortfolioId);
        results.push({
            id: "builder:active",
            name: activeUserPort ? `${activeUserPort.name} (Active Builder)` : "Active Custom Builder Basket",
            source: "builder",
            sourceLabel: "Portfolio Builder",
            allocations: { ...activeCustom },
            capitalZar: Number(activeUserPort?.initialCapital || activeUserPort?.capital || 250000)
        });
        seenIds.add("builder:active");
    }

    // 3. Portfolio Builder — Saved User Portfolios
    const savedPortfolios = (state && Array.isArray(state.userPortfolios)) ? state.userPortfolios : [];
    savedPortfolios.forEach(p => {
        if (!p || !p.allocations || Object.keys(p.allocations).filter(t => Number(p.allocations[t]) > 0).length === 0) return;
        const id = `builder:${p.id}`;
        if (!seenIds.has(id)) {
            results.push({
                id,
                name: p.name || "Saved Builder Portfolio",
                source: "builder",
                sourceLabel: "Portfolio Builder",
                allocations: { ...p.allocations },
                capitalZar: Number(p.initialCapital || p.capital || 250000)
            });
            seenIds.add(id);
        }
    });

    // 4. Built-in JSE Reference Models
    const presets = [
        { id: "preset:growth", name: "Reference · Growth Balanced", allocations: { STXWDM: 35, STX40: 30, SYG500: 15, STXDIV: 10, GLD: 10 }, capitalZar: 250000 },
        { id: "preset:aggressive", name: "Reference · Aggressive Equity", allocations: { STXWDM: 40, STX40: 30, SYG4IR: 15, SYG500: 15 }, capitalZar: 250000 },
        { id: "preset:stable", name: "Reference · Defensive Stable", allocations: { STXGVI: 25, STXTRA: 25, STXILB: 20, STXGOV: 15, STX40: 10, GLD: 5 }, capitalZar: 250000 },
        { id: "preset:income", name: "Reference · High Income", allocations: { STXDIV: 30, STXILB: 25, STXTRA: 25, STXPRO: 20 }, capitalZar: 250000 }
    ];
    presets.forEach(pr => {
        if (!seenIds.has(pr.id)) {
            results.push({ ...pr, source: "preset", sourceLabel: "Model Strategy" });
            seenIds.add(pr.id);
        }
    });

    return results;
}

// ─── SERIES & HISTORICAL RISK/RETURN HELPERS ─────────────────────────────────

function extractNumericPrices(history) {
    if (!Array.isArray(history) || history.length < 2) return [];
    return history
        .map(pt => {
            if (typeof pt === "number") return pt;
            if (pt && typeof pt === "object") return Number(pt.close ?? pt.price ?? pt.value ?? NaN);
            return Number(pt);
        })
        .filter(v => Number.isFinite(v) && v > 0);
}

function buildPortfolioEquityCurve(normalizedAllocations, allEtfs) {
    const entries = Object.entries(normalizedAllocations).filter(([, w]) => w > 0);
    const seriesList = [];

    entries.forEach(([ticker, weightPct]) => {
        const etf = findEtfRecord(ticker, allEtfs);
        const prices = extractNumericPrices(etf.history);
        if (prices.length >= 30) {
            seriesList.push({ ticker, weight: weightPct / 100, prices, returns: calculateDailyReturns(prices) });
        }
    });

    if (seriesList.length === 0) {
        return { curve: [], dailyReturns: [], seriesList: [], isEstimated: true, observationDays: 0 };
    }

    const totalCoveredWeight = seriesList.reduce((s, item) => s + item.weight, 0) || 1;
    const minLen = Math.min(...seriesList.map(item => item.returns.length));
    const alignedLen = Math.min(minLen, 1250); // Up to 5Y

    const portDailyReturns = [];
    for (let i = 0; i < alignedLen; i++) {
        let dayRet = 0;
        seriesList.forEach(item => {
            const idx = item.returns.length - alignedLen + i;
            dayRet += (item.weight / totalCoveredWeight) * (item.returns[idx] || 0);
        });
        portDailyReturns.push(dayRet);
    }

    const curve = [100];
    for (let i = 0; i < portDailyReturns.length; i++) {
        curve.push(curve[curve.length - 1] * (1 + portDailyReturns[i]));
    }

    return {
        curve,
        dailyReturns: portDailyReturns,
        seriesList,
        isEstimated: totalCoveredWeight < 0.75,
        observationDays: portDailyReturns.length
    };
}

function computePearsonCorrelation(arrA, arrB) {
    const n = Math.min(arrA.length, arrB.length);
    if (n < 15) return null;
    const a = arrA.slice(arrA.length - n);
    const b = arrB.slice(arrB.length - n);
    let sumA = 0, sumB = 0;
    for (let i = 0; i < n; i++) {
        sumA += a[i];
        sumB += b[i];
    }
    const meanA = sumA / n;
    const meanB = sumB / n;
    let num = 0, denA = 0, denB = 0;
    for (let i = 0; i < n; i++) {
        const da = a[i] - meanA;
        const db = b[i] - meanB;
        num += da * db;
        denA += da * da;
        denB += db * db;
    }
    const denom = Math.sqrt(denA * denB);
    if (denom <= 0) return 0;
    return Math.max(-1, Math.min(1, num / denom));
}

function proxyAssetCorrelation(etfA, etfB) {
    if (etfA.ticker === etfB.ticker) return 1.0;
    const mA = classifyMandate(etfA);
    const mB = classifyMandate(etfB);
    if (mA.mandate === mB.mandate) return 0.94;
    if (mA.region === mB.region && mA.mandate.includes("Equity") && mB.mandate.includes("Equity")) return 0.82;
    if (mA.mandate.includes("Equity") && mB.mandate.includes("Equity")) return 0.62;
    if (mA.mandate.includes("Fixed Income") && mB.mandate.includes("Fixed Income")) return 0.72;
    if ((mA.mandate.includes("Equity") && mB.mandate.includes("Fixed Income")) || (mB.mandate.includes("Equity") && mA.mandate.includes("Fixed Income"))) return 0.18;
    if (mA.mandate.includes("Commodities") || mB.mandate.includes("Commodities")) return 0.12;
    return 0.35;
}

function evaluateCoreMetrics(normalizedAllocations, allEtfs, capitalZar = 250000) {
    const tickers = Object.keys(normalizedAllocations).filter(t => normalizedAllocations[t] > 0);
    const etfRecords = tickers.map(t => ({ ticker: t, weightPct: normalizedAllocations[t], etf: findEtfRecord(t, allEtfs) }));

    // Weighted TER
    let weightedTerPct = 0;
    let estReturn = 0;
    let estVol = 0;
    let estMaxDd = 0;

    etfRecords.forEach(({ weightPct, etf }) => {
        const w = weightPct / 100;
        weightedTerPct += w * (Number(etf.ter) || 0.35);
        const r1 = Number(etf.r250 ?? etf.return1Y ?? etf.returns?.oneYear ?? 11.5);
        const v = Number(etf.volatility ?? (etf.riskMetrics?.volatility ? etf.riskMetrics.volatility * 100 : 15.0));
        const dd = Math.abs(Number(etf.maxDrawdown ?? (etf.riskMetrics?.maxDrawdown ? etf.riskMetrics.maxDrawdown * 100 : 18.0)));
        estReturn += w * r1;
        estVol += w * v;
        estMaxDd += w * dd;
    });

    const { curve, dailyReturns, seriesList, isEstimated, observationDays } = buildPortfolioEquityCurve(normalizedAllocations, allEtfs);

    let cagrPct = estReturn;
    let volatilityPct = estVol * 0.88; // slight diversification credit if estimated
    let downsideDevPct = volatilityPct * 0.72;
    let sharpe = volatilityPct > 0 ? (cagrPct - DEFAULT_SA_RISK_FREE_RATE * 100) / volatilityPct : 0;
    let sortino = downsideDevPct > 0 ? (cagrPct - DEFAULT_SA_RISK_FREE_RATE * 100) / downsideDevPct : 0;
    let maxDrawdownPct = -Math.abs(estMaxDd * 0.85);
    let var95DailyPct = -(volatilityPct / Math.sqrt(JSE_TRADING_DAYS_PER_YEAR)) * 1.645;
    let cvar95DailyPct = var95DailyPct * 1.25;
    let rolling12M = { windowCount: 0, latestPct: null, medianPct: null, bestPct: null, worstPct: null, positiveWindowsPct: null, series: [] };
    let provenance = "ESTIMATE";

    if (dailyReturns.length >= 40 && curve.length >= 41) {
        provenance = isEstimated ? "ESTIMATE" : "HISTORICAL";
        const years = dailyReturns.length / JSE_TRADING_DAYS_PER_YEAR;
        const cagrDec = calculateCagr(curve[0], curve[curve.length - 1], years);
        const volDec = calculateVolatility(dailyReturns);
        const downsideDevDec = calculateDownsideDeviation(dailyReturns, 0);
        cagrPct = cagrDec * 100;
        volatilityPct = volDec * 100;
        downsideDevPct = downsideDevDec * 100;
        sharpe = calculateSharpeRatio(cagrDec, volDec, DEFAULT_SA_RISK_FREE_RATE);
        sortino = calculateSortinoRatio(cagrDec, downsideDevDec, DEFAULT_SA_RISK_FREE_RATE);
        const ddInfo = calculateDrawdowns(curve);
        maxDrawdownPct = -Math.abs((ddInfo?.maxDrawdown || 0) * 100);
        const varObj = calculateVaR(dailyReturns, 0.95);
        var95DailyPct = -Math.abs((varObj?.historicalVaR || varObj?.parametricVaR || 0) * 100);
        cvar95DailyPct = -Math.abs((varObj?.cVaR || varObj?.historicalVaR || 0) * 100);

        // Rolling 12-month returns
        if (curve.length > 252) {
            const rollObj = calculateRollingReturns(curve, 250);
            if (rollObj && rollObj.periodsCount > 0) {
                const rollSeries = Array.isArray(rollObj.series) ? rollObj.series : [];
                const latestVal = rollSeries.length > 0 ? rollSeries[rollSeries.length - 1] * 100 : rollObj.medianPeriod;
                rolling12M = {
                    windowCount: rollObj.periodsCount,
                    latestPct: round(latestVal, 2),
                    medianPct: round(rollObj.medianPeriod, 2),
                    bestPct: round(rollObj.bestPeriod, 2),
                    worstPct: round(rollObj.worstPeriod, 2),
                    positiveWindowsPct: round(rollObj.percentPositive, 1),
                    series: rollSeries.slice(-60).map(v => round(v * 100, 2))
                };
            }
        }
    }

    // Look-through concentration & duplication snapshot
    const hiddenConc = analyzeHiddenConcentration(normalizedAllocations);
    const effDiv = calculateEffectiveDiversification(normalizedAllocations);

    const topCompanies = (hiddenConc.topHoldings || []).map(h => ({
        name: h.name,
        totalWeight: round(h.totalWeight, 2),
        effectiveZar: Math.round((h.totalWeight / 100) * capitalZar),
        count: h.count || (h.sources ? h.sources.length : 1),
        sources: (h.sources || []).map(s => ({
            ticker: s.ticker,
            contrib: round(s.contrib ?? s.weight ?? 0, 2)
        })),
        severity: h.totalWeight >= 10 ? "HIGH" : (h.totalWeight >= 6 ? "MEDIUM" : "LOW")
    }));

    const duplicatedCompanies = topCompanies
        .filter(c => c.sources.length >= 2)
        .map(c => {
            const sortedSources = [...c.sources].sort((a, b) => b.contrib - a.contrib);
            // Duplicated portion = total combined weight minus the single largest source contribution
            const redundantWeight = sortedSources.slice(1).reduce((s, src) => s + src.contrib, 0);
            return {
                name: c.name,
                combinedWeight: c.totalWeight,
                redundantWeight: round(redundantWeight, 2),
                effectiveZar: c.effectiveZar,
                redundantZar: Math.round((redundantWeight / 100) * capitalZar),
                contributingEtfs: sortedSources
            };
        })
        .sort((a, b) => b.combinedWeight - a.combinedWeight);

    // Effective underlying holdings via inverse HHI on look-through companies (fallback to effectiveDiversification)
    let effectiveUnderlyingHoldings = effDiv?.effective?.effectiveConstituents || 0;
    if (topCompanies.length > 0 && effectiveUnderlyingHoldings <= 0) {
        const sumW = topCompanies.reduce((s, c) => s + c.totalWeight, 0) || 100;
        const hhi = topCompanies.reduce((s, c) => s + Math.pow(c.totalWeight / sumW, 2), 0);
        effectiveUnderlyingHoldings = hhi > 0 ? round(1 / hhi, 1) : 0;
    }

    // Pairwise overlap & weighted duplication
    const overlappingPairs = [];
    let weightedPairOverlapSum = 0;
    let totalPairWeight = 0;

    for (let i = 0; i < etfRecords.length; i++) {
        for (let j = i + 1; j < etfRecords.length; j++) {
            const a = etfRecords[i];
            const b = etfRecords[j];
            let rawOverlap = calculatePairwiseOverlap(a.etf, b.etf);
            // If factsheet holdings only disclose top-N (summing < 65%), scale partial overlap or recognise identical index mandate
            const mA = classifyMandate(a.etf).mandate;
            const mB = classifyMandate(b.etf).mandate;
            const sumHoldA = (a.etf.holdings || []).reduce((s, h) => s + (Number(h.weight) || 0), 0);
            const sumHoldB = (b.etf.holdings || []).reduce((s, h) => s + (Number(h.weight) || 0), 0);
            if (mA === mB && (mA === "US Large-Cap Equity (S&P 500)" || mA === "SA Broad Equity" || mA === "Global Developed Equity")) {
                rawOverlap = Math.max(rawOverlap, mA === "US Large-Cap Equity (S&P 500)" ? 96 : 85);
            } else if (rawOverlap > 0 && sumHoldA > 0 && sumHoldB > 0 && Math.min(sumHoldA, sumHoldB) < 65) {
                const coverage = Math.max(20, Math.min(sumHoldA, sumHoldB));
                rawOverlap = Math.min(95, (rawOverlap / coverage) * 100 * 0.85);
            }
            const overlapPct = round(rawOverlap, 1);
            const pairMinWeight = Math.min(a.weightPct, b.weightPct);
            const pairAvgWeight = (a.weightPct + b.weightPct) / 2;
            totalPairWeight += pairAvgWeight;
            weightedPairOverlapSum += (overlapPct / 100) * pairMinWeight * 2;

            if (overlapPct >= 10) {
                const sharedCompanies = duplicatedCompanies
                    .filter(dc => dc.contributingEtfs.some(s => s.ticker === a.ticker) && dc.contributingEtfs.some(s => s.ticker === b.ticker))
                    .slice(0, 6)
                    .map(dc => dc.name);

                overlappingPairs.push({
                    etfA: a.ticker,
                    etfB: b.ticker,
                    nameA: a.etf.name,
                    nameB: b.etf.name,
                    weightA: a.weightPct,
                    weightB: b.weightPct,
                    terA: round(a.etf.ter, 2),
                    terB: round(b.etf.ter, 2),
                    feeSpreadBps: Math.round(Math.abs(a.etf.ter - b.etf.ter) * 100),
                    overlapPct,
                    combinedPortfolioWeight: round(a.weightPct + b.weightPct, 1),
                    sharedCount: sharedCompanies.length,
                    sharedCompanies
                });
            }
        }
    }
    overlappingPairs.sort((a, b) => b.overlapPct - a.overlapPct);

    // Quantify % of portfolio effectively invested in the same underlying assets:
    // Use the max of look-through redundant company weights and pairwise overlap-weighted capital (capped at 100%)
    const companyDupSum = duplicatedCompanies.reduce((s, c) => s + c.combinedWeight, 0);
    const effectiveDuplicatedPct = round(Math.min(100, Math.max(companyDupSum, Math.min(95, weightedPairOverlapSum))), 1);

    return {
        etfRecords,
        weightedTerPct: round(weightedTerPct, 2),
        annualCostZar: Math.round((weightedTerPct / 100) * capitalZar),
        cagrPct: round(cagrPct, 2),
        volatilityPct: round(volatilityPct, 2),
        downsideDevPct: round(downsideDevPct, 2),
        sharpe: round(sharpe, 2),
        sortino: round(sortino, 2),
        maxDrawdownPct: round(maxDrawdownPct, 2),
        var95DailyPct: round(var95DailyPct, 2),
        cvar95DailyPct: round(cvar95DailyPct, 2),
        rolling12M,
        provenance,
        observationDays,
        seriesList,
        hiddenConc,
        effDiv,
        topCompanies,
        duplicatedCompanies,
        overlappingPairs,
        effectiveUnderlyingHoldings: round(effectiveUnderlyingHoldings, 1),
        effectiveDuplicatedPct
    };
}

// ─── DIMENSION 3: CURRENCY RISK (DIRECT + INDIRECT ZAR & FX SHOCKS) ──────────

function computeCurrencyDimension(etfRecords, capitalZar) {
    const fx = {
        ZAR_DIRECT: 0,
        ZAR_RAND_HEDGE: 0,
        USD: 0,
        EUR: 0,
        GBP: 0,
        JPY_ASIA: 0,
        GOLD_USD: 0,
        OTHER_FX: 0
    };

    etfRecords.forEach(({ ticker, weightPct, etf }) => {
        const m = classifyMandate(etf);
        const name = `${etf.name || ""} ${etf.fundName || ""}`.toLowerCase();

        if (m.mandate === "Physical Gold Commodity" || m.mandate === "Precious Metals / Other Commodities") {
            fx.GOLD_USD += weightPct;
        } else if (m.mandate === "SA Fixed Income" || m.mandate === "SA Property") {
            fx.ZAR_DIRECT += weightPct;
        } else if (m.mandate === "Global Fixed Income") {
            fx.USD += weightPct * 0.50;
            fx.EUR += weightPct * 0.25;
            fx.GBP += weightPct * 0.10;
            fx.JPY_ASIA += weightPct * 0.10;
            fx.OTHER_FX += weightPct * 0.05;
        } else if (m.mandate === "US Large-Cap Equity (S&P 500)" || m.mandate === "US Tech / Innovation Equity") {
            fx.USD += weightPct;
        } else if (m.mandate === "European Equity") {
            fx.EUR += weightPct * 0.85;
            fx.GBP += weightPct * 0.05;
            fx.OTHER_FX += weightPct * 0.10;
        } else if (m.mandate === "UK Equity") {
            fx.GBP += weightPct;
        } else if (m.mandate === "Global Emerging Markets Equity") {
            fx.JPY_ASIA += weightPct * 0.65;
            fx.USD += weightPct * 0.15;
            fx.OTHER_FX += weightPct * 0.17;
            fx.ZAR_DIRECT += weightPct * 0.03;
        } else if (m.mandate === "Global Developed Equity" || m.mandate === "Global Property") {
            fx.USD += weightPct * 0.68;
            fx.EUR += weightPct * 0.11;
            fx.GBP += weightPct * 0.05;
            fx.JPY_ASIA += weightPct * 0.09;
            fx.OTHER_FX += weightPct * 0.07;
        } else {
            // South African Equities: decompose Direct SA ZAR vs Indirect Rand-Hedge offshore earnings
            if (m.mandate === "SA Resources Equity") {
                fx.ZAR_DIRECT += weightPct * 0.20;
                fx.ZAR_RAND_HEDGE += weightPct * 0.80;
            } else if (m.mandate === "SA Financials Equity" || m.mandate === "SA Dividend / Income Equity") {
                fx.ZAR_DIRECT += weightPct * 0.82;
                fx.ZAR_RAND_HEDGE += weightPct * 0.18;
            } else if (m.mandate === "SA Industrials Equity") {
                fx.ZAR_DIRECT += weightPct * 0.35;
                fx.ZAR_RAND_HEDGE += weightPct * 0.65;
            } else if (name.includes("swix") || name.includes("capped")) {
                fx.ZAR_DIRECT += weightPct * 0.60;
                fx.ZAR_RAND_HEDGE += weightPct * 0.40;
            } else {
                // JSE Top 40 / All Share (~52% offshore earnings via Naspers/Prosus, Richemont, BHP, BAT, AB InBev)
                fx.ZAR_DIRECT += weightPct * 0.48;
                fx.ZAR_RAND_HEDGE += weightPct * 0.52;
            }
        }
    });

    const directZarPct = round(fx.ZAR_DIRECT, 1);
    const indirectZarRandHedgePct = round(fx.ZAR_RAND_HEDGE, 1);
    const totalJseLocalPct = round(directZarPct + indirectZarRandHedgePct, 1);
    const directOffshoreFxPct = round(100 - totalJseLocalPct, 1);
    // Effective FX beta to ZAR weakness: direct offshore = 1.0x FX sensitivity, Rand-hedges = ~0.65x FX sensitivity
    const effectiveHardCurrencyBeta = round((directOffshoreFxPct + indirectZarRandHedgePct * 0.65) / 100, 3);
    const economicHardCurrencyPct = round(effectiveHardCurrencyBeta * 100, 1);

    const breakdown = [
        { code: "ZAR_DIRECT", label: "Direct ZAR (SA Domestic Economy)", pct: directZarPct, zar: Math.round((directZarPct / 100) * capitalZar), color: "#10b981" },
        { code: "ZAR_RAND_HEDGE", label: "Indirect ZAR (JSE Rand-Hedge Earnings)", pct: indirectZarRandHedgePct, zar: Math.round((indirectZarRandHedgePct / 100) * capitalZar), color: "#34d399" },
        { code: "USD", label: "US Dollar (USD)", pct: round(fx.USD, 1), zar: Math.round((fx.USD / 100) * capitalZar), color: "#00f2fe" },
        { code: "EUR", label: "Euro (EUR)", pct: round(fx.EUR, 1), zar: Math.round((fx.EUR / 100) * capitalZar), color: "#60a5fa" },
        { code: "GBP", label: "British Pound (GBP)", pct: round(fx.GBP, 1), zar: Math.round((fx.GBP / 100) * capitalZar), color: "#a855f7" },
        { code: "GOLD_USD", label: "Gold / USD Commodities", pct: round(fx.GOLD_USD, 1), zar: Math.round((fx.GOLD_USD / 100) * capitalZar), color: "#f59e0b" },
        { code: "JPY_ASIA", label: "JPY & Asia-Pacific FX", pct: round(fx.JPY_ASIA, 1), zar: Math.round((fx.JPY_ASIA / 100) * capitalZar), color: "#f472b6" },
        { code: "OTHER_FX", label: "Other Hard / EM Currencies", pct: round(fx.OTHER_FX, 1), zar: Math.round((fx.OTHER_FX / 100) * capitalZar), color: "#94a3b8" }
    ].filter(row => row.pct > 0);

    // Rand appreciation / depreciation sensitivity table
    // Note: If ZAR strengthens by +10% (USD/ZAR drops 10%), foreign assets translated to ZAR fall by ~1/(1+0.10)-1 = -9.09%
    // If ZAR weakens by -10% (USD/ZAR rises 10%), foreign assets translated to ZAR rise by +10%
    const shockDefs = [
        { id: "zar_app_20", label: "Strong Rand Appreciation (+20% ZAR)", fxShock: +0.20, translationMult: (1 / 1.20) - 1, direction: "Appreciation" },
        { id: "zar_app_10", label: "Moderate Rand Appreciation (+10% ZAR)", fxShock: +0.10, translationMult: (1 / 1.10) - 1, direction: "Appreciation" },
        { id: "zar_dep_10", label: "Moderate Rand Depreciation (-10% ZAR)", fxShock: -0.10, translationMult: +0.10, direction: "Depreciation" },
        { id: "zar_dep_20", label: "Sharp Rand Depreciation (-20% ZAR)", fxShock: -0.20, translationMult: +0.20, direction: "Depreciation" }
    ];

    const randShockScenarios = shockDefs.map(s => {
        const impactPct = round(effectiveHardCurrencyBeta * s.translationMult * 100, 2);
        const zarDelta = Math.round((impactPct / 100) * capitalZar);
        return {
            id: s.id,
            label: s.label,
            direction: s.direction,
            fxMovePct: Math.round(s.fxShock * 100),
            estimatedPortfolioImpactPct: impactPct,
            estimatedZarDelta: zarDelta,
            postShockValueZar: Math.round(capitalZar + zarDelta),
            provenance: "MODEL",
            mechanism: s.fxShock > 0
                ? `Foreign FX (${directOffshoreFxPct}% direct + ${indirectZarRandHedgePct}% Rand-hedge @ 0.65x) loses ZAR translation value when the Rand strengthens.`
                : `Foreign FX (${directOffshoreFxPct}% direct + ${indirectZarRandHedgePct}% Rand-hedge @ 0.65x) gains ZAR translation value when the Rand weakens.`
        };
    });

    let status = "Balanced";
    if (directOffshoreFxPct > 75 || economicHardCurrencyPct > 85) status = "High Foreign FX Sensitivity";
    else if (directZarPct > 75) status = "High Domestic ZAR Concentration";

    const reasoning = `Direct domestic ZAR exposure is ${directZarPct}%, with an additional ${indirectZarRandHedgePct}% in JSE Rand-hedge equities earning foreign revenues and ${directOffshoreFxPct}% in direct foreign-currency ETFs (USD ${round(fx.USD, 1)}%, EUR ${round(fx.EUR, 1)}%, GBP ${round(fx.GBP, 1)}%). Effective hard-currency sensitivity is ${economicHardCurrencyPct}%, meaning a 10% Rand move shifts ZAR portfolio value by roughly ${Math.abs(randShockScenarios[1].estimatedPortfolioImpactPct)}%–${Math.abs(randShockScenarios[2].estimatedPortfolioImpactPct)}%.`;

    return {
        directZarPct,
        indirectZarRandHedgePct,
        totalJseLocalPct,
        directOffshoreFxPct,
        economicHardCurrencyPct,
        effectiveHardCurrencyBeta,
        usdPct: round(fx.USD, 1),
        eurPct: round(fx.EUR, 1),
        gbpPct: round(fx.GBP, 1),
        goldUsdPct: round(fx.GOLD_USD, 1),
        otherFxPct: round(fx.JPY_ASIA + fx.OTHER_FX, 1),
        breakdown,
        randShockScenarios,
        status,
        provenance: "ESTIMATE",
        reasoning
    };
}

// ─── DIMENSION 4: COST ANALYSIS & LOWER-COST ALTERNATIVES ────────────────────

function computeCostDimension(etfRecords, allEtfs, capitalZar) {
    const weightedTerPct = round(etfRecords.reduce((s, r) => s + (r.weightPct / 100) * (Number(r.etf.ter) || 0.35), 0), 2);
    const annualCostZar = Math.round((weightedTerPct / 100) * capitalZar);
    // Estimate compounded fee drag assuming 10% gross nominal annual return
    const grossRate = 0.10;
    const netRate = grossRate - weightedTerPct / 100;
    const fiveYearCostDragZar = Math.round(capitalZar * (Math.pow(1 + grossRate, 5) - Math.pow(1 + netRate, 5)));
    const tenYearCostDragZar = Math.round(capitalZar * (Math.pow(1 + grossRate, 10) - Math.pow(1 + netRate, 10)));

    const etfCostBreakdown = etfRecords.map(({ ticker, weightPct, etf }) => {
        const ter = round(Number(etf.ter) || 0.35, 2);
        const mandate = classifyMandate(etf).mandate;
        return {
            ticker,
            name: etf.name,
            weightPct,
            ter,
            mandate,
            annualZar: Math.round((weightPct / 100) * (ter / 100) * capitalZar),
            isHighCost: ter >= 0.45
        };
    }).sort((a, b) => b.ter - a.ter);

    // Find genuine lower-cost JSE alternatives in the exact same mandate
    const alternativeComparisons = [];
    const seenTickers = new Set(etfRecords.map(r => r.ticker));

    etfRecords.forEach(({ ticker, weightPct, etf }) => {
        const currentTer = Number(etf.ter) || 0.35;
        const currentMandate = classifyMandate(etf).mandate;

        const candidates = allEtfs
            .filter(cand => {
                if (!cand || !cand.ticker) return false;
                const candTicker = String(cand.ticker).toUpperCase();
                if (candTicker === ticker) return false;
                // Exclude unverified newly-synced funds with placeholder metadata or missing history
                if (cand.isNewlySynced && (!Array.isArray(cand.history) || cand.history.length < 30)) return false;
                if (cand.terEstimated || cand.terSource === "default") return false;
                const candNameLower = `${cand.name || ""} ${cand.fundName || ""}`.toLowerCase();
                if (candNameLower.includes("amets") || candNameLower.includes("am-etf") || candNameLower.includes("actively managed") || candNameLower.includes("am etf")) return false;
                const candTer = Number(cand.ter);
                if (!Number.isFinite(candTer) || candTer <= 0.05) return false;
                if (candTer >= currentTer - 0.05) return false; // Need at least 5 bps reduction
                // Require substantial history or canonical presence so we only suggest verified liquid peers
                const hasRealData = (Array.isArray(cand.history) && cand.history.length >= 30) || Boolean(getCanonicalEtf(candTicker));
                if (!hasRealData) return false;
                return classifyMandate(cand).mandate === currentMandate;
            })
            .map(cand => {
                let qScore = null;
                try {
                    const q = calculateEtfQualityScore(cand, allEtfs);
                    qScore = q ? q.overallScore : null;
                } catch (_) {}
                return { cand, ter: Number(cand.ter), qScore: qScore ?? 60 };
            })
            .sort((a, b) => (a.ter - b.ter) || (b.qScore - a.qScore));

        if (candidates.length > 0) {
            const best = candidates[0];
            const terSavingsBps = Math.round((currentTer - best.ter) * 100);
            const annualSavingsZar = Math.round((weightPct / 100) * ((currentTer - best.ter) / 100) * capitalZar);
            alternativeComparisons.push({
                currentTicker: ticker,
                currentName: etf.name,
                currentTer: round(currentTer, 2),
                alternativeTicker: String(best.cand.ticker).toUpperCase(),
                alternativeName: best.cand.name || best.cand.ticker,
                alternativeTer: round(best.ter, 2),
                alternativeQualityScore: round(best.qScore, 1),
                mandate: currentMandate,
                weightPct,
                terSavingsBps,
                annualSavingsZar,
                alreadyHeld: seenTickers.has(String(best.cand.ticker).toUpperCase()),
                rationale: `Tracks the same ${currentMandate} segment at ${best.ter.toFixed(2)}% TER vs ${currentTer.toFixed(2)}% (-${terSavingsBps} bps), saving an estimated R ${annualSavingsZar.toLocaleString("en-ZA")}/yr on your ${weightPct}% slice.`
            });
        }
    });

    const totalAnnualSavingsZar = alternativeComparisons.reduce((s, c) => s + c.annualSavingsZar, 0);
    const totalBpsSavings = Math.round(alternativeComparisons.reduce((s, c) => s + (c.weightPct / 100) * c.terSavingsBps, 0));
    const potentialOptimizedTerPct = round(Math.max(0.05, weightedTerPct - totalBpsSavings / 100), 2);

    const status = weightedTerPct > 0.55 ? "High Fee Drag" : (weightedTerPct > 0.35 ? "Moderate Cost" : "Cost Efficient");
    const reasoning = `Weighted portfolio TER is ${weightedTerPct.toFixed(2)}% (~R ${annualCostZar.toLocaleString("en-ZA")}/year on R ${capitalZar.toLocaleString("en-ZA")}), compared to the JSE passive peer median of 0.28%. ${alternativeComparisons.length > 0 ? `Switching ${alternativeComparisons.length} higher-fee holding(s) to lower-cost same-mandate peers could lower TER to ${potentialOptimizedTerPct.toFixed(2)}% (-${totalBpsSavings} bps, saving ~R ${totalAnnualSavingsZar.toLocaleString("en-ZA")}/yr).` : "Your current ETFs are already close to the lowest-cost options in their respective mandates."}`;

    return {
        weightedTerPct,
        annualCostZar,
        fiveYearCostDragZar,
        tenYearCostDragZar,
        benchmarkMedianTerPct: 0.28,
        etfCostBreakdown,
        alternativeComparisons,
        potentialOptimizedTerPct,
        totalAnnualSavingsZar,
        totalBpsSavings,
        status,
        provenance: "HISTORICAL",
        reasoning
    };
}

// ─── DIMENSION 5: PERFORMANCE ANALYSIS (BENCHMARKS + UNDERPERFORMERS + ROLLING)

function computeTrailingReturn(prices, tradingDays) {
    if (!Array.isArray(prices) || prices.length < 10) return null;
    if (prices.length <= tradingDays) {
        const yrs = (prices.length - 1) / JSE_TRADING_DAYS_PER_YEAR;
        if (yrs < 0.2) return null;
        return round(calculateCagr(prices[0], prices[prices.length - 1], yrs) * 100, 2);
    }
    const start = prices[prices.length - 1 - tradingDays];
    const end = prices[prices.length - 1];
    const yrs = tradingDays / JSE_TRADING_DAYS_PER_YEAR;
    return round(calculateCagr(start, end, yrs) * 100, 2);
}

function computePerformanceDimension(etfRecords, core, allEtfs) {
    const etfBenchmarks = etfRecords.map(({ ticker, weightPct, etf }) => {
        const mandateInfo = classifyMandate(etf);
        let benchTicker = mandateInfo.benchmark;
        let benchEtf = findEtfRecord(benchTicker, allEtfs);
        if (extractNumericPrices(benchEtf.history).length < 30 && mandateInfo.isOffshore) {
            const fallbackBench = findEtfRecord("SYG500", allEtfs);
            if (extractNumericPrices(fallbackBench.history).length >= 30) {
                benchTicker = "SYG500";
                benchEtf = fallbackBench;
            }
        }

        const etfPrices = extractNumericPrices(etf.history);
        const benchPrices = extractNumericPrices(benchEtf.history);

        const return1Y = computeTrailingReturn(etfPrices, 250) ?? round(Number(etf.r250 ?? etf.return1Y ?? etf.returns?.oneYear ?? 10.0), 2);
        const return3Y = computeTrailingReturn(etfPrices, 750) ?? round(Number(etf.return3Y ?? etf.returns?.threeYear ?? return1Y * 0.95), 2);
        const benchReturn1Y = computeTrailingReturn(benchPrices, 250) ?? round(Number(benchEtf.r250 ?? benchEtf.return1Y ?? 10.5), 2);
        const benchReturn3Y = computeTrailingReturn(benchPrices, 750) ?? round(Number(benchEtf.return3Y ?? benchReturn1Y * 0.95), 2);

        const excess1Y = round(return1Y - benchReturn1Y, 2);
        const excess3Y = round(return3Y - benchReturn3Y, 2);

        const etfDaily = etfPrices.length >= 30 ? calculateDailyReturns(etfPrices) : [];
        const etfVolatility = etfDaily.length >= 30
            ? round(calculateVolatility(etfDaily) * 100, 2)
            : round(Number(etf.volatility ?? (etf.riskMetrics?.volatility ? etf.riskMetrics.volatility * 100 : 16.0)), 2);

        const isSelfBenchmark = ticker === benchTicker;
        const isConsistentlyUnderperforming = !isSelfBenchmark && (
            (excess1Y < -1.5 && excess3Y < -1.0) ||
            (excess1Y < -4.0 && excess3Y <= 0)
        );

        return {
            ticker,
            name: etf.name,
            weightPct,
            mandate: mandateInfo.mandate,
            benchmarkTicker: benchTicker,
            return1Y,
            benchmarkReturn1Y: benchReturn1Y,
            excess1Y,
            return3Y,
            benchmarkReturn3Y: benchReturn3Y,
            excess3Y,
            etfVolatility,
            isConsistentlyUnderperforming,
            status: isSelfBenchmark ? "Core Benchmark" : (isConsistentlyUnderperforming ? "Consistently Lagging" : (excess1Y >= 0.5 ? "Outperforming" : "In Line")),
            provenance: etfPrices.length >= 60 ? "HISTORICAL" : "ESTIMATE"
        };
    });

    const consistentlyUnderperforming = etfBenchmarks.filter(b => b.isConsistentlyUnderperforming);
    const excessiveVolatilityFlag = core.volatilityPct > 18.0;

    const status = consistentlyUnderperforming.length > 0 || excessiveVolatilityFlag
        ? (consistentlyUnderperforming.length > 0 && excessiveVolatilityFlag ? "Underperformance & High Volatility" : (consistentlyUnderperforming.length > 0 ? "Laggard Holdings Detected" : "Elevated Volatility"))
        : "Solid Historical Tracking";

    const rollingSummary = core.rolling12M.windowCount > 0
        ? `Across ${core.rolling12M.windowCount} rolling 12-month windows, the portfolio returned a median of ${core.rolling12M.medianPct}% (range ${core.rolling12M.worstPct}% to +${core.rolling12M.bestPct}%, positive ${core.rolling12M.positiveWindowsPct}% of periods).`
        : "Insufficient overlapping 12-month history to compute rolling windows; metrics reflect available period data.";

    const reasoning = `Historical portfolio CAGR is ${core.cagrPct}% p.a. with ${core.volatilityPct}% annualised volatility (${core.provenance.toLowerCase()}). ${consistentlyUnderperforming.length > 0 ? `${consistentlyUnderperforming.length} holding(s) (${consistentlyUnderperforming.map(u => u.ticker).join(", ")}) lagged their category benchmarks over both 1Y and 3Y horizons.` : "No constituents show persistent multi-period benchmark underperformance."} ${rollingSummary}`;

    return {
        portfolioHistorical: {
            cagrPct: core.cagrPct,
            volatilityPct: core.volatilityPct,
            observationDays: core.observationDays,
            provenance: core.provenance
        },
        etfBenchmarks,
        consistentlyUnderperforming,
        excessiveVolatilityFlag,
        rolling12M: core.rolling12M,
        status,
        reasoning
    };
}

// ─── DIMENSION 6: RISK ANALYSIS & CORRELATION CONCENTRATION ──────────────────

function computeRiskDimension(etfRecords, core, capitalZar) {
    const tickers = etfRecords.map(r => r.ticker);
    const n = tickers.length;
    const returnsByTicker = {};
    core.seriesList.forEach(s => { returnsByTicker[s.ticker] = s.returns; });

    const matrixValues = Array.from({ length: n }, () => Array(n).fill(1));
    const pairCorrelations = [];
    let isCorrelationEstimated = false;

    for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
            const tA = tickers[i];
            const tB = tickers[j];
            let rho = null;
            if (returnsByTicker[tA] && returnsByTicker[tB]) {
                rho = computePearsonCorrelation(returnsByTicker[tA], returnsByTicker[tB]);
            }
            let source = "HISTORICAL";
            if (rho === null) {
                rho = proxyAssetCorrelation(etfRecords[i].etf, etfRecords[j].etf);
                source = "ESTIMATE";
                isCorrelationEstimated = true;
            }
            const roundedRho = round(rho, 2);
            matrixValues[i][j] = roundedRho;
            matrixValues[j][i] = roundedRho;
            pairCorrelations.push({
                etfA: tA,
                etfB: tB,
                correlation: roundedRho,
                combinedWeight: round(etfRecords[i].weightPct + etfRecords[j].weightPct, 1),
                source
            });
        }
    }

    const avgPairwiseCorrelation = pairCorrelations.length > 0
        ? round(pairCorrelations.reduce((s, p) => s + p.correlation, 0) / pairCorrelations.length, 2)
        : 1.0;

    const highCorrelationPairs = pairCorrelations
        .filter(p => p.correlation >= 0.75)
        .sort((a, b) => b.correlation - a.correlation);

    const correlationRiskLevel = n <= 1 || avgPairwiseCorrelation >= 0.75 ? "High"
        : (avgPairwiseCorrelation >= 0.55 ? "Moderate" : "Low");

    const downsideRiskLevel = (Math.abs(core.maxDrawdownPct) >= 25 || core.downsideDevPct >= 14) ? "High"
        : ((Math.abs(core.maxDrawdownPct) >= 15 || core.downsideDevPct >= 10) ? "Moderate" : "Low");

    const var95DailyZar = Math.round((Math.abs(core.var95DailyPct) / 100) * capitalZar);
    const cvar95DailyZar = Math.round((Math.abs(core.cvar95DailyPct) / 100) * capitalZar);

    const status = (downsideRiskLevel === "High" || correlationRiskLevel === "High")
        ? "Elevated Risk Profile"
        : (downsideRiskLevel === "Moderate" || correlationRiskLevel === "Moderate" ? "Moderate Risk" : "Well Controlled");

    const reasoning = `Portfolio volatility is ${core.volatilityPct}% with a Sharpe ratio of ${core.sharpe} and Sortino ratio of ${core.sortino} (using ${(DEFAULT_SA_RISK_FREE_RATE * 100).toFixed(1)}% SA risk-free rate). Worst historical peak-to-trough drawdown is ${core.maxDrawdownPct}%, with 95% 1-day VaR of ${core.var95DailyPct}% (~R ${var95DailyZar.toLocaleString("en-ZA")}). Average pairwise return correlation across ETFs is ${avgPairwiseCorrelation} (${highCorrelationPairs.length} highly correlated pair(s) ≥ 0.75).`;

    return {
        annualizedVolatilityPct: core.volatilityPct,
        downsideDeviationPct: core.downsideDevPct,
        sharpeRatio: core.sharpe,
        sortinoRatio: core.sortino,
        maxDrawdownPct: core.maxDrawdownPct,
        var95DailyPct: core.var95DailyPct,
        cvar95DailyPct: core.cvar95DailyPct,
        var95DailyZar,
        cvar95DailyZar,
        correlationConcentration: {
            tickers,
            matrix: matrixValues,
            averagePairwiseCorrelation: avgPairwiseCorrelation,
            highCorrelationPairs,
            correlationRiskLevel,
            provenance: isCorrelationEstimated ? "ESTIMATE" : "HISTORICAL"
        },
        downsideRiskLevel,
        status,
        provenance: core.provenance,
        reasoning
    };
}

// ─── DIMENSION 7: ACTIONABLE SCENARIOS & SIDE-BY-SIDE COMPARISON ─────────────

function buildScenarioComparison(id, title, category, tagline, reasoning, existingAlloc, proposedRawAlloc, existingCore, allEtfs, capitalZar) {
    const { normalized: proposedAlloc } = normalizeAllocations(proposedRawAlloc);
    const proposedCore = evaluateCoreMetrics(proposedAlloc, allEtfs, capitalZar);

    const allTickers = Array.from(new Set([...Object.keys(existingAlloc), ...Object.keys(proposedAlloc)]));
    const allocationDiffs = allTickers.map(ticker => {
        const ex = round(existingAlloc[ticker] || 0, 2);
        const pr = round(proposedAlloc[ticker] || 0, 2);
        const delta = round(pr - ex, 2);
        const etf = findEtfRecord(ticker, allEtfs);
        let action = "Keep";
        if (ex === 0 && pr > 0) action = "Add";
        else if (ex > 0 && pr === 0) action = "Remove";
        else if (delta > 0.25) action = "Increase";
        else if (delta < -0.25) action = "Reduce";
        return { ticker, name: etf.name, existingPct: ex, proposedPct: pr, deltaPct: delta, action };
    }).sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

    // Underlying company exposure changes
    const exCompMap = new Map(existingCore.topCompanies.map(c => [c.name, c.totalWeight]));
    const prCompMap = new Map(proposedCore.topCompanies.map(c => [c.name, c.totalWeight]));
    const allCompNames = Array.from(new Set([...exCompMap.keys(), ...prCompMap.keys()]));
    const topCompanyChanges = allCompNames.map(name => {
        const exW = round(exCompMap.get(name) || 0, 2);
        const prW = round(prCompMap.get(name) || 0, 2);
        return { name, existingPct: exW, proposedPct: prW, deltaPct: round(prW - exW, 2) };
    }).filter(c => Math.abs(c.deltaPct) >= 0.15)
      .sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct))
      .slice(0, 6);

    const exTop = existingCore.topCompanies[0] || { name: "N/A", totalWeight: 0 };
    const prTop = proposedCore.topCompanies[0] || { name: "N/A", totalWeight: 0 };

    const terDeltaPct = round(proposedCore.weightedTerPct - existingCore.weightedTerPct, 2);
    const terDeltaBps = Math.round(terDeltaPct * 100);
    const annualSavingsZar = Math.round(((-terDeltaPct) / 100) * capitalZar);

    return {
        id,
        title,
        category,
        tagline,
        reasoning,
        existingAllocation: existingAlloc,
        proposedAllocation: proposedAlloc,
        allocationDiffs,
        terComparison: {
            existingTerPct: existingCore.weightedTerPct,
            proposedTerPct: proposedCore.weightedTerPct,
            terDeltaPct,
            terDeltaBps,
            annualSavingsZar
        },
        historicalRiskReturnComparison: {
            isHistoricalBacktest: true,
            notGuaranteed: true,
            provenance: proposedCore.provenance,
            existingCagrPct: existingCore.cagrPct,
            proposedCagrPct: proposedCore.cagrPct,
            cagrDeltaPct: round(proposedCore.cagrPct - existingCore.cagrPct, 2),
            existingVolPct: existingCore.volatilityPct,
            proposedVolPct: proposedCore.volatilityPct,
            volDeltaPct: round(proposedCore.volatilityPct - existingCore.volatilityPct, 2),
            existingSharpe: existingCore.sharpe,
            proposedSharpe: proposedCore.sharpe,
            sharpeDelta: round(proposedCore.sharpe - existingCore.sharpe, 2),
            existingSortino: existingCore.sortino,
            proposedSortino: proposedCore.sortino,
            sortinoDelta: round(proposedCore.sortino - existingCore.sortino, 2),
            existingMaxDrawdownPct: existingCore.maxDrawdownPct,
            proposedMaxDrawdownPct: proposedCore.maxDrawdownPct,
            maxDrawdownDeltaPct: round(proposedCore.maxDrawdownPct - existingCore.maxDrawdownPct, 2)
        },
        companyExposureChange: {
            existingTopCompany: exTop.name,
            existingTopCompanyPct: exTop.totalWeight,
            proposedTopCompany: prTop.name,
            proposedTopCompanyPct: prTop.totalWeight,
            topCompanyDeltaPct: round(prTop.totalWeight - exTop.totalWeight, 2),
            existingEffectiveHoldings: existingCore.effectiveUnderlyingHoldings,
            proposedEffectiveHoldings: proposedCore.effectiveUnderlyingHoldings,
            effectiveHoldingsDelta: round(proposedCore.effectiveUnderlyingHoldings - existingCore.effectiveUnderlyingHoldings, 1),
            existingDuplicationPct: existingCore.effectiveDuplicatedPct,
            proposedDuplicationPct: proposedCore.effectiveDuplicatedPct,
            duplicationDeltaPct: round(proposedCore.effectiveDuplicatedPct - existingCore.effectiveDuplicatedPct, 1),
            topCompanyChanges
        }
    };
}

function generateRecommendationsDimension(normalizedAlloc, core, concentration, duplication, currency, cost, performance, risk, allEtfs, capitalZar) {
    const strengths = [];
    const weaknesses = [];
    const concentrationWarnings = [];
    const costSavingOpportunities = [];
    const diversificationOpportunities = [];
    const alternativeEtfCombinations = [];

    // 1. Portfolio Strengths
    if (cost.weightedTerPct <= 0.32) {
        strengths.push({
            title: "Low Institutional Fee Drag",
            metric: `${cost.weightedTerPct.toFixed(2)}% TER`,
            detail: `Weighted TER of ${cost.weightedTerPct.toFixed(2)}% (R ${cost.annualCostZar.toLocaleString("en-ZA")}/yr) is competitive with low-cost passive JSE core trackers.`
        });
    }
    if (concentration.effectiveUnderlyingHoldings >= 20) {
        strengths.push({
            title: "Broad Underlying Company Spread",
            metric: `${concentration.effectiveUnderlyingHoldings} eff. holdings`,
            detail: `Effective look-through holding count of ${concentration.effectiveUnderlyingHoldings} avoids extreme single-company fragility.`
        });
    }
    if (duplication.effectiveDuplicatedPct <= 15 && duplication.overlappingPairs.length === 0) {
        strengths.push({
            title: "Clean Non-Redundant ETF Structure",
            metric: `${duplication.effectiveDuplicatedPct}% overlap`,
            detail: "Held ETFs exhibit minimal constituent duplication, meaning every fund contributes distinct risk/return exposure."
        });
    }
    if (currency.directOffshoreFxPct >= 25 && currency.directOffshoreFxPct <= 60) {
        strengths.push({
            title: "Balanced ZAR & Hard-Currency Hedge",
            metric: `${currency.directOffshoreFxPct}% direct FX`,
            detail: `Combines domestic ZAR assets (${currency.totalJseLocalPct}%) with ${currency.directOffshoreFxPct}% direct hard-currency exposure to buffer currency swings.`
        });
    }
    if (risk.sharpeRatio >= 0.45) {
        strengths.push({
            title: "Positive Risk-Adjusted Efficiency",
            metric: `Sharpe ${risk.sharpeRatio}`,
            detail: `Historical Sharpe (${risk.sharpeRatio}) and Sortino (${risk.sortinoRatio}) ratios show positive excess return over the ${(DEFAULT_SA_RISK_FREE_RATE * 100).toFixed(1)}% SA risk-free benchmark.`
        });
    }
    if (risk.correlationConcentration.averagePairwiseCorrelation < 0.55 && core.etfRecords.length >= 2) {
        strengths.push({
            title: "Genuine Cross-Asset Uncorrelated Buffers",
            metric: `Avg ρ = ${risk.correlationConcentration.averagePairwiseCorrelation}`,
            detail: "Low average pairwise correlation between constituents helps smooth historical drawdowns."
        });
    }
    if (strengths.length === 0) {
        strengths.push({
            title: "Liquid JSE Exchange-Traded Structure",
            metric: `${core.etfRecords.length} JSE ETF(s)`,
            detail: "Portfolio uses transparent, exchange-traded funds with daily JSE pricing and clear cost visibility."
        });
    }

    // 2. Weaknesses & Concentration Warnings
    if (concentration.excessiveEtfs.length > 0) {
        const topEtf = concentration.excessiveEtfs[0];
        weaknesses.push({
            title: `Single-ETF Weight Concentration (${topEtf.ticker})`,
            severity: topEtf.weightPct > 55 ? "HIGH" : "MEDIUM",
            metric: `${topEtf.weightPct.toFixed(1)}%`,
            detail: `${topEtf.ticker} carries ${topEtf.weightPct.toFixed(1)}% of total capital, dominating portfolio variance.`
        });
        concentrationWarnings.push({
            title: `ETF Cap Exceeded: ${topEtf.ticker} at ${topEtf.weightPct.toFixed(1)}%`,
            metric: `>${35}% threshold`,
            detail: `${topEtf.ticker} (${topEtf.name}) exceeds the 35% single-fund concentration guideline.`,
            reasoning: "Concentrating capital in one tracker increases exposure to a single index methodology, rebalance cycle, and asset class regime."
        });
    }
    if (concentration.excessiveCompanies.length > 0) {
        const topCo = concentration.excessiveCompanies[0];
        weaknesses.push({
            title: `Look-Through Single-Company Concentration (${topCo.name})`,
            severity: topCo.totalWeight >= 10 ? "HIGH" : "MEDIUM",
            metric: `${topCo.totalWeight.toFixed(1)}%`,
            detail: `${topCo.name} accounts for ${topCo.totalWeight.toFixed(1)}% effective weight (R ${topCo.effectiveZar.toLocaleString("en-ZA")}) across your ETFs.`
        });
        concentrationWarnings.push({
            title: `Company Exposure Warning: ${topCo.name} (${topCo.totalWeight.toFixed(1)}%)`,
            metric: `R ${topCo.effectiveZar.toLocaleString("en-ZA")}`,
            detail: `Held via ${topCo.sources.map(s => `${s.ticker} (${s.contrib}%)`).join(", ")}.`,
            reasoning: "Even when holding ETFs, >8–10% look-through exposure to one stock re-introduces single-company idiosyncratic risk."
        });
    }
    if (concentration.excessiveSectors.length > 0) {
        const topSec = concentration.excessiveSectors[0];
        concentrationWarnings.push({
            title: `Sector Concentration: ${topSec.sector} (${topSec.weightPct.toFixed(1)}%)`,
            metric: `>35% threshold`,
            detail: `${topSec.sector} represents ${topSec.weightPct.toFixed(1)}% of look-through sector exposure.`,
            reasoning: "Heavy sector tilts leave performance highly sensitive to sector-specific interest rate, commodity, or valuation cycles."
        });
    }
    if (duplication.effectiveDuplicatedPct >= 20 || duplication.overlappingPairs.length > 0) {
        const topPair = duplication.overlappingPairs[0];
        weaknesses.push({
            title: "Underlying Holdings Duplication",
            severity: duplication.effectiveDuplicatedPct >= 35 ? "HIGH" : "MEDIUM",
            metric: `${duplication.effectiveDuplicatedPct}% duplicated`,
            detail: topPair
                ? `${topPair.etfA} and ${topPair.etfB} share ${topPair.overlapPct}% constituent overlap; ~${duplication.effectiveDuplicatedPct}% of the portfolio overlaps across shared underlying companies.`
                : `~${duplication.effectiveDuplicatedPct}% of look-through exposure is duplicated across multiple ETFs.`
        });
    }
    if (cost.weightedTerPct > 0.40) {
        weaknesses.push({
            title: "Above-Median Portfolio Fee Drag",
            severity: cost.weightedTerPct > 0.60 ? "HIGH" : "MEDIUM",
            metric: `${cost.weightedTerPct.toFixed(2)}% TER`,
            detail: `Estimated annual fees of R ${cost.annualCostZar.toLocaleString("en-ZA")}/yr exceed the 0.28% JSE passive peer median.`
        });
    }
    if (risk.correlationConcentration.highCorrelationPairs.length > 0) {
        const topCorr = risk.correlationConcentration.highCorrelationPairs[0];
        weaknesses.push({
            title: "High Return Correlation Between Holdings",
            severity: topCorr.correlation >= 0.88 ? "HIGH" : "MEDIUM",
            metric: `ρ = ${topCorr.correlation}`,
            detail: `${topCorr.etfA} and ${topCorr.etfB} move tightly together (correlation ${topCorr.correlation}), limiting true drawdown protection.`
        });
    }
    if (performance.consistentlyUnderperforming.length > 0) {
        weaknesses.push({
            title: "Persistent Benchmark Lag Identified",
            severity: "MEDIUM",
            metric: `${performance.consistentlyUnderperforming.length} ETF(s)`,
            detail: `${performance.consistentlyUnderperforming.map(u => `${u.ticker} (${u.excess1Y}% vs ${u.benchmarkTicker})`).join(", ")} trailed category benchmarks across multiple horizons.`
        });
    }
    if (currency.directZarPct > 75 || currency.directOffshoreFxPct > 80) {
        weaknesses.push({
            title: currency.directZarPct > 75 ? "Heavy Domestic ZAR Concentration" : "Heavy Unhedged Offshore FX Tilt",
            severity: "MEDIUM",
            metric: currency.directZarPct > 75 ? `${currency.directZarPct}% Direct ZAR` : `${currency.directOffshoreFxPct}% Direct FX`,
            detail: currency.reasoning
        });
    }

    // 3. Cost-Saving Opportunities
    cost.alternativeComparisons.forEach(alt => {
        costSavingOpportunities.push({
            title: `Replace ${alt.currentTicker} (${alt.currentTer}%) with ${alt.alternativeTicker} (${alt.alternativeTer}%)`,
            annualSavingsZar: alt.annualSavingsZar,
            bpsSaved: alt.terSavingsBps,
            detail: alt.rationale,
            reasoning: `Both funds cover ${alt.mandate}; lowering ongoing TER by ${alt.terSavingsBps} bps compounds directly into net investor returns without altering market segment exposure.`
        });
    });

    // 4. Diversification Opportunities
    const hasBonds = core.etfRecords.some(r => classifyMandate(r.etf).mandate.includes("Fixed Income"));
    const hasGold = core.etfRecords.some(r => classifyMandate(r.etf).mandate.includes("Gold") || classifyMandate(r.etf).mandate.includes("Commodities"));
    const hasGlobal = core.etfRecords.some(r => classifyMandate(r.etf).isOffshore && classifyMandate(r.etf).mandate.includes("Equity"));
    const hasSaEquity = core.etfRecords.some(r => !classifyMandate(r.etf).isOffshore && classifyMandate(r.etf).mandate.includes("Equity"));

    if (!hasBonds) {
        diversificationOpportunities.push({
            title: "Add Uncorrelated Fixed Income Stabiliser (e.g. STXGVI / STXILB)",
            detail: "Portfolio holds 0% Fixed Income. Adding 15–20% SA Government Bonds or Inflation-Linked Bonds historically reduces peak drawdowns and lowers pairwise correlation.",
            reasoning: "Sovereign bonds have low historical correlation (~0.15–0.25) with equities and generate contractual coupon cashflows during equity contractions."
        });
    }
    if (!hasGlobal) {
        diversificationOpportunities.push({
            title: "Introduce Broad Global Equity Exposure (e.g. STXWDM / SYG500)",
            detail: "Portfolio lacks direct offshore equity exposure, leaving purchasing power concentrated in South African GDP and ZAR cycles.",
            reasoning: "Global developed indices add technology, healthcare, and hard-currency earnings largely absent from the JSE."
        });
    }
    if (!hasGold) {
        diversificationOpportunities.push({
            title: "Consider Defensive Commodity / Rand-Hedge Sleeve (e.g. GLD)",
            detail: "A 5–10% physical gold allocation acts as a crisis and Rand-depreciation buffer with minimal equity overlap.",
            reasoning: "Physical gold ETFs share 0% underlying company overlap with equity indices and historically cushion ZAR weakness."
        });
    }
    if (!hasSaEquity && currency.directOffshoreFxPct > 70) {
        diversificationOpportunities.push({
            title: "Balance Offshore Tilt with Domestic SA Core Equity (e.g. STX40)",
            detail: "Adding a domestic JSE anchor cushions portfolio volatility during cyclical Rand appreciation rallies.",
            reasoning: "When the Rand strengthens by 10–20%, pure offshore portfolios experience immediate ZAR translation drawdowns."
        });
    }
    if (duplication.overlappingPairs.length > 0) {
        const pair = duplication.overlappingPairs[0];
        diversificationOpportunities.push({
            title: `Consolidate Overlapping Pair (${pair.etfA} & ${pair.etfB})`,
            detail: `${pair.etfA} and ${pair.etfB} have ${pair.overlapPct}% overlap. Consolidating into the lower-cost tracker frees capital for an uncorrelated asset class.`,
            reasoning: "Replacing duplicated holdings with a distinct asset class increases effective holdings count and lowers correlation concentration."
        });
    }

    // 5. Alternative ETF Combinations
    if (duplication.overlappingPairs.length > 0) {
        const pair = duplication.overlappingPairs[0];
        const keep = pair.terA <= pair.terB ? pair.etfA : pair.etfB;
        const drop = pair.terA <= pair.terB ? pair.etfB : pair.etfA;
        alternativeEtfCombinations.push({
            title: `Streamline Redundant Trackers into ${keep} + Uncorrelated Stabiliser`,
            replaceTickers: [pair.etfA, pair.etfB],
            withTickers: [keep, hasBonds ? "GLD" : "STXGVI"],
            expectedTerDeltaBps: -pair.feeSpreadBps,
            rationale: `Consolidates ${pair.overlapPct}% overlapping exposure into lower-TER ${keep} (${Math.min(pair.terA, pair.terB)}%) and redirects redundant weight into ${hasBonds ? "GLD (0% equity overlap)" : "STXGVI (SA Sovereign Bonds)"}.`
        });
    }
    if (cost.alternativeComparisons.length > 0) {
        const swaps = cost.alternativeComparisons.slice(0, 3);
        alternativeEtfCombinations.push({
            title: "Fee-Optimised Same-Mandate Core Combination",
            replaceTickers: swaps.map(s => s.currentTicker),
            withTickers: swaps.map(s => s.alternativeTicker),
            expectedTerDeltaBps: -cost.totalBpsSavings,
            rationale: `Maintains identical asset-class and geographic exposures while trimming weighted TER from ${cost.weightedTerPct.toFixed(2)}% to ${cost.potentialOptimizedTerPct.toFixed(2)}%.`
        });
    }
    alternativeEtfCombinations.push({
        title: "Institutional 4-Pillar All-Weather JSE Core",
        replaceTickers: Object.keys(normalizedAlloc),
        withTickers: ["STX40", "STXWDM", "STXGVI", "GLD"],
        expectedTerDeltaBps: Math.round((0.23 - cost.weightedTerPct) * 100),
        rationale: "Combines SA Top 40 (30%), MSCI World (35%), SA Government Bonds (25%), and Physical Gold (10%) for multi-asset, multi-currency balance with ~0.23% TER."
    });

    // 6. Concrete Suggested Allocation Scenarios (2–4 tailored scenarios with full before/after delta math)
    const scenarios = [];

    // Scenario A: Cost & Duplication Consolidation (if fee swaps or overlapping pairs exist)
    if (cost.alternativeComparisons.length > 0 || duplication.overlappingPairs.length > 0) {
        const proposedA = { ...normalizedAlloc };
        const notesA = [];

        // Consolidate highest-overlap duplicate pair first
        if (duplication.overlappingPairs.length > 0) {
            const pair = duplication.overlappingPairs[0];
            if (pair.overlapPct >= 45 && proposedA[pair.etfA] && proposedA[pair.etfB]) {
                const keep = pair.terA <= pair.terB ? pair.etfA : pair.etfB;
                const drop = pair.terA <= pair.terB ? pair.etfB : pair.etfA;
                const dropW = proposedA[drop];
                delete proposedA[drop];
                // Keep 60% in lower-TER tracker and route 40% into uncorrelated stabiliser if missing bonds
                const toStabiliser = !hasBonds ? round(dropW * 0.4, 2) : 0;
                proposedA[keep] = round((proposedA[keep] || 0) + (dropW - toStabiliser), 2);
                if (toStabiliser > 0) {
                    proposedA["STXGVI"] = round((proposedA["STXGVI"] || 0) + toStabiliser, 2);
                    notesA.push(`Consolidated ${drop} (${pair.overlapPct}% overlap with ${keep}) into ${keep} and routed ${toStabiliser}% to STXGVI bonds.`);
                } else {
                    notesA.push(`Consolidated overlapping ${drop} into lower-cost ${keep} (${pair.overlapPct}% shared holdings).`);
                }
            }
        }

        // Apply lower-cost same-mandate swaps
        cost.alternativeComparisons.slice(0, 2).forEach(alt => {
            if (proposedA[alt.currentTicker]) {
                const w = proposedA[alt.currentTicker];
                delete proposedA[alt.currentTicker];
                proposedA[alt.alternativeTicker] = round((proposedA[alt.alternativeTicker] || 0) + w, 2);
                notesA.push(`Swapped ${alt.currentTicker} (${alt.currentTer}%) → ${alt.alternativeTicker} (${alt.alternativeTer}%, -${alt.terSavingsBps} bps).`);
            }
        });

        scenarios.push(buildScenarioComparison(
            "fee_and_overlap_cleanup",
            "Scenario 1 · Fee & Overlap Consolidation",
            "Cost & Duplication",
            "Eliminates redundant trackers and trims ongoing TER drag without abandoning core market mandates.",
            notesA.join(" ") || "Replaces higher-fee holdings with lower-cost same-mandate JSE trackers.",
            normalizedAlloc,
            proposedA,
            core,
            allEtfs,
            capitalZar
        ));
    }

    // Scenario B: De-Concentrated & Multi-Asset Diversifier
    {
        const proposedB = { ...normalizedAlloc };
        const tickersB = Object.keys(proposedB);
        let freedWeight = 0;

        // Cap any single ETF above 32%
        tickersB.forEach(t => {
            if (proposedB[t] > 32) {
                const excess = proposedB[t] - 32;
                proposedB[t] = 32;
                freedWeight += excess;
            }
        });

        // If nothing exceeded 32%, trim 15% proportionally to inject uncorrelated diversifiers
        if (freedWeight < 10) {
            const targetTrim = 18 - freedWeight;
            const currentSum = Object.values(proposedB).reduce((s, v) => s + v, 0) || 100;
            Object.keys(proposedB).forEach(t => {
                const cut = (proposedB[t] / currentSum) * targetTrim;
                proposedB[t] = round(Math.max(0, proposedB[t] - cut), 2);
                freedWeight += cut;
            });
        }

        // Allocate freed weight to missing diversifiers (Bonds, Global World, Gold)
        const adds = [];
        if (!hasBonds) adds.push({ ticker: "STXGVI", share: 0.50 });
        if (!hasGlobal) adds.push({ ticker: "STXWDM", share: 0.35 });
        if (!hasGold) adds.push({ ticker: "GLD", share: 0.25 });
        if (adds.length === 0) {
            adds.push({ ticker: "STXGVI", share: 0.55 }, { ticker: "GLD", share: 0.45 });
        }
        const shareSum = adds.reduce((s, a) => s + a.share, 0);
        adds.forEach(a => {
            const allocAdd = round((a.share / shareSum) * freedWeight, 2);
            proposedB[a.ticker] = round((proposedB[a.ticker] || 0) + allocAdd, 2);
        });

        scenarios.push(buildScenarioComparison(
            "deconcentrated_diversifier",
            "Scenario 2 · De-Concentrated Multi-Asset Balance",
            "Concentration & Risk",
            "Caps single-ETF concentration at ≤32% and introduces uncorrelated fixed income / global / gold stabilisers.",
            `Reduces single-fund and single-company concentration while adding low-correlation sleeves (${adds.map(a => a.ticker).join(", ")}) to cushion drawdowns and raise effective underlying holdings.`,
            normalizedAlloc,
            proposedB,
            core,
            allEtfs,
            capitalZar
        ));
    }

    // Scenario C: Reg 28 & Currency-Resilient All-Weather Core
    {
        const proposedC = {
            STX40: 30,
            STXWDM: 30,
            SYG500: 12,
            STXGVI: 20,
            GLD: 8
        };
        scenarios.push(buildScenarioComparison(
            "reg28_all_weather_core",
            "Scenario 3 · Currency-Balanced & Reg 28 Compliant Core",
            "Currency & Resilience",
            "42% direct offshore equity + 30% SA Top 40 + 20% SA Bonds + 8% Gold — balanced against both ZAR rallies and depreciation.",
            "Keeps foreign equity below the 45% Regulation 28 ceiling, retains hard-currency purchasing power protection, and incorporates a 28% defensive bond + gold sleeve to improve historical risk-adjusted resilience.",
            normalizedAlloc,
            proposedC,
            core,
            allEtfs,
            capitalZar
        ));
    }

    return {
        strengths,
        weaknesses,
        concentrationWarnings,
        costSavingOpportunities,
        diversificationOpportunities,
        alternativeEtfCombinations,
        scenarios
    };
}

// ─── MAIN 7-DIMENSION DIAGNOSTIC ORCHESTRATOR ────────────────────────────────

/**
 * Executes the complete 7-dimension Intelligent Portfolio Doctor analysis.
 * @param {Object} rawAllocations - Map of { TICKER: weightPct }
 * @param {Object} options - { portfolioId, portfolioName, portfolioSource, capitalZar, allEtfs }
 */
export function runComprehensivePortfolioDoctor(rawAllocations, options = {}) {
    const allEtfs = getCatalogEtfs(options.allEtfs);
    const capitalZar = Number(options.capitalZar) > 0 ? Number(options.capitalZar) : 250000;
    const { normalized, rawTotal, tickers } = normalizeAllocations(rawAllocations);

    const meta = {
        portfolioId: options.portfolioId || "active",
        portfolioName: options.portfolioName || "Active Portfolio",
        portfolioSource: options.portfolioSource || "builder",
        capitalZar,
        etfCount: tickers.length,
        rawWeightTotal: rawTotal,
        generatedAt: new Date().toISOString(),
        dataSource: "JSE EOD Market History + Statutory ETF Factsheet Disclosures",
        disclaimer: DOCTOR_REGULATORY_DISCLAIMER
    };

    if (tickers.length === 0) {
        return {
            isEmpty: true,
            meta,
            overallScore: 0,
            statusLabel: "No Active Holdings",
            allocations: {},
            dimensions: null,
            findings: [{
                id: "empty_portfolio",
                category: "Portfolio Structure",
                severity: "HIGH",
                finding: "Empty Portfolio Structure",
                evidence: "Zero active ETF constituents detected in the current allocation model.",
                whyItMatters: "A portfolio cannot be analyzed for risk, factor exposures, look-through holdings, or compounding performance without allocated constituents.",
                investigationOptions: [
                    "Select 2 to 5 core index ETFs covering distinct asset classes (e.g. STX40, SYG500, STXGVI).",
                    "Apply an institutional starter model from the Portfolio Builder (Aggressive, Growth, Stable, or Income).",
                    "Import an existing investment ledger or CSV from your local brokerage."
                ]
            }]
        };
    }

    const core = evaluateCoreMetrics(normalized, allEtfs, capitalZar);

    // ── DIMENSION 1: CONCENTRATION RISK ──────────────────────────────────────
    const etfWeights = core.etfRecords
        .map(({ ticker, weightPct, etf }) => ({
            ticker,
            name: etf.name,
            weightPct,
            capitalZar: Math.round((weightPct / 100) * capitalZar),
            assetClass: etf.assetClass,
            mandate: classifyMandate(etf).mandate,
            isConcentrated: weightPct > 35
        }))
        .sort((a, b) => b.weightPct - a.weightPct);

    const excessiveEtfs = etfWeights.filter(e => e.isConcentrated);
    const excessiveCompanies = core.topCompanies.filter(c => c.totalWeight >= 8.0);

    const sectorEntries = Object.entries(core.hiddenConc?.sectorConcentration || {})
        .map(([sector, weightPct]) => ({
            sector,
            weightPct: round(Number(weightPct) || 0, 1),
            isConcentrated: (Number(weightPct) || 0) > 35
        }))
        .filter(s => s.weightPct > 0.1)
        .sort((a, b) => b.weightPct - a.weightPct);
    const excessiveSectors = sectorEntries.filter(s => s.isConcentrated);

    const etfHhi = etfWeights.reduce((s, e) => s + Math.pow(e.weightPct / 100, 2), 0);
    const effectiveEtfCount = etfHhi > 0 ? round(1 / etfHhi, 2) : 0;

    const concentration = {
        etfWeights,
        excessiveEtfs,
        topCompanies: core.topCompanies.slice(0, 15),
        excessiveCompanies,
        sectors: sectorEntries,
        excessiveSectors,
        effectiveUnderlyingHoldings: core.effectiveUnderlyingHoldings,
        nominalUnderlyingHoldings: core.effDiv?.nominal?.underlyingCompanyCount || core.topCompanies.length,
        effectiveEtfCount,
        top5CompanyWeight: round(core.topCompanies.slice(0, 5).reduce((s, c) => s + c.totalWeight, 0), 1),
        top10CompanyWeight: round(core.topCompanies.slice(0, 10).reduce((s, c) => s + c.totalWeight, 0), 1),
        hhiCompanies: core.effDiv?.effective?.hhiConstituents || 0,
        status: (excessiveEtfs.some(e => e.weightPct > 55) || excessiveCompanies.some(c => c.totalWeight >= 12))
            ? "High Concentration"
            : (excessiveEtfs.length > 0 || excessiveCompanies.length > 0 || excessiveSectors.length > 0 ? "Moderate Concentration" : "Well Diversified"),
        provenance: "ESTIMATE",
        reasoning: `Across ${tickers.length} ETF(s) (effective ETF count ${effectiveEtfCount}), your inverse-HHI effective number of underlying holdings is ${core.effectiveUnderlyingHoldings}. Top ETF is ${etfWeights[0].ticker} (${etfWeights[0].weightPct}%), top underlying company is ${core.topCompanies[0]?.name || "N/A"} (${core.topCompanies[0]?.totalWeight || 0}%), and largest sector is ${sectorEntries[0]?.sector || "N/A"} (${sectorEntries[0]?.weightPct || 0}%).`
    };

    // ── DIMENSION 2: DUPLICATION RISK ────────────────────────────────────────
    // Track duplicated sectors & geographies contributed by ≥2 ETFs
    const sectorContributors = {};
    const geoContributors = {};

    core.etfRecords.forEach(({ ticker, weightPct, etf }) => {
        const m = classifyMandate(etf);
        const geo = m.region;
        if (!geoContributors[geo]) geoContributors[geo] = { geography: geo, combinedWeight: 0, contributingEtfs: [] };
        geoContributors[geo].combinedWeight = round(geoContributors[geo].combinedWeight + weightPct, 1);
        geoContributors[geo].contributingEtfs.push({ ticker, weightPct });

        // Primary sector driver per ETF
        const ac = String(etf.assetClass || "");
        const primarySectors = ac.includes("Fixed") ? [["Fixed Income / Cash", 1.0]]
            : ac.includes("Commodit") ? [["Commodities", 1.0]]
            : ac.includes("Global") ? [["Technology", 0.36], ["Consumer / Retail", 0.18], ["Financials", 0.16]]
            : [["Financials", 0.34], ["Resources", 0.28], ["Industrials", 0.18]];

        primarySectors.forEach(([sec, ratio]) => {
            if (!sectorContributors[sec]) sectorContributors[sec] = { sector: sec, combinedWeight: 0, contributingEtfs: [] };
            const contrib = round(weightPct * ratio, 1);
            sectorContributors[sec].combinedWeight = round(sectorContributors[sec].combinedWeight + contrib, 1);
            sectorContributors[sec].contributingEtfs.push({ ticker, contrib });
        });
    });

    const duplicatedSectors = Object.values(sectorContributors)
        .filter(s => s.contributingEtfs.length >= 2)
        .sort((a, b) => b.combinedWeight - a.combinedWeight);

    const duplicatedGeographies = Object.values(geoContributors)
        .filter(g => g.contributingEtfs.length >= 2)
        .sort((a, b) => b.combinedWeight - a.combinedWeight);

    const duplication = {
        overlappingPairs: core.overlappingPairs,
        duplicatedCompanies: core.duplicatedCompanies.slice(0, 15),
        duplicatedSectors,
        duplicatedGeographies,
        effectiveDuplicatedPct: core.effectiveDuplicatedPct,
        duplicatedCapitalZar: Math.round((core.effectiveDuplicatedPct / 100) * capitalZar),
        status: core.effectiveDuplicatedPct >= 35 || core.overlappingPairs.some(p => p.overlapPct >= 60)
            ? "High Duplication"
            : (core.effectiveDuplicatedPct >= 15 || core.overlappingPairs.length > 0 ? "Moderate Overlap" : "Low Duplication"),
        provenance: "ESTIMATE",
        reasoning: `Approximately ${core.effectiveDuplicatedPct}% of portfolio capital (~R ${Math.round((core.effectiveDuplicatedPct / 100) * capitalZar).toLocaleString("en-ZA")}) is effectively exposed to overlapping underlying assets across ${core.duplicatedCompanies.length} shared company holding(s) and ${core.overlappingPairs.length} overlapping ETF pair(s).`
    };

    // ── DIMENSIONS 3, 4, 5, 6 ────────────────────────────────────────────────
    const currency = computeCurrencyDimension(core.etfRecords, capitalZar);
    const cost = computeCostDimension(core.etfRecords, allEtfs, capitalZar);
    const performance = computePerformanceDimension(core.etfRecords, core, allEtfs);
    const risk = computeRiskDimension(core.etfRecords, core, capitalZar);

    // ── DIMENSION 7: ACTIONABLE RECOMMENDATIONS & SCENARIOS ──────────────────
    const recommendations = generateRecommendationsDimension(
        normalized, core, concentration, duplication, currency, cost, performance, risk, allEtfs, capitalZar
    );

    // ── OVERALL DIAGNOSTIC SCORE (0–100) ─────────────────────────────────────
    let score = 100;
    if (concentration.excessiveEtfs.length > 0) score -= Math.min(18, (concentration.etfWeights[0].weightPct - 35) * 0.5 + 6);
    if (concentration.excessiveCompanies.length > 0) score -= Math.min(14, concentration.excessiveCompanies.length * 5);
    if (duplication.effectiveDuplicatedPct > 15) score -= Math.min(18, (duplication.effectiveDuplicatedPct - 15) * 0.45);
    if (cost.weightedTerPct > 0.35) score -= Math.min(14, (cost.weightedTerPct - 0.35) * 30);
    if (risk.correlationConcentration.averagePairwiseCorrelation > 0.65 && tickers.length > 1) score -= 10;
    if (risk.downsideRiskLevel === "High") score -= 12;
    else if (risk.downsideRiskLevel === "Moderate") score -= 5;
    if (performance.consistentlyUnderperforming.length > 0) score -= Math.min(10, performance.consistentlyUnderperforming.length * 5);
    if (currency.directZarPct > 80 || currency.directOffshoreFxPct > 85) score -= 8;

    const overallScore = Math.max(15, Math.min(98, Math.round(score)));
    const statusLabel = overallScore >= 80 ? "Healthy & Resilient"
        : (overallScore >= 62 ? "Attention Warranted" : "Structural Action Recommended");

    // ── BACKWARD-COMPATIBLE 4-QUADRANT FINDINGS LIST ─────────────────────────
    const findings = buildLegacyCompatibleFindings(normalized, core, concentration, duplication, currency, cost, performance, risk);

    return {
        isEmpty: false,
        meta,
        overallScore,
        statusLabel,
        allocations: normalized,
        dimensions: {
            concentration,
            duplication,
            currency,
            cost,
            performance,
            risk,
            recommendations
        },
        findings
    };
}

function buildLegacyCompatibleFindings(normalized, core, concentration, duplication, currency, cost, performance, risk) {
    const findings = [];
    const tickers = Object.keys(normalized);

    // 1. Excessive ETF concentration (> 40%) — preserves exact ID & evidence format for phase2Intelligence.test.js
    const topEtf = concentration.etfWeights[0];
    if (topEtf && topEtf.weightPct > 40) {
        findings.push({
            id: "excessive_etf_concentration",
            category: "Concentration Risk",
            severity: topEtf.weightPct > 60 ? "HIGH" : "MEDIUM",
            finding: `High Capital Concentration in ${topEtf.ticker}`,
            evidence: `${topEtf.ticker} represents ${topEtf.weightPct.toFixed(1)}% of total portfolio capital.`,
            whyItMatters: "Heavy reliance on a single fund exposes the entire portfolio to that fund's idiosyncratic index rebalancing, issuer methodology, and single-asset cycle.",
            investigationOptions: [
                `Evaluate distributing allocation between complementary market segments (e.g. combining ${topEtf.ticker} with a broad bond or global equity ETF).`,
                `Review look-through underlying stock holdings (effective holdings count: ${concentration.effectiveUnderlyingHoldings}).`,
                "Test a de-concentrated allocation in the non-destructive Simulation Sandbox below."
            ]
        });
    }

    // 2. Duplicate S&P 500 or high overlap ETF exposure — preserves exact ID `duplicate_etf_exposure`
    const s500Held = ["SYG500", "CSP500", "ETF500", "STX500"].filter(t => tickers.includes(t));
    if (s500Held.length > 1) {
        findings.push({
            id: "duplicate_etf_exposure",
            category: "Duplication Risk",
            severity: "HIGH",
            finding: "Duplicated S&P 500 Index Trackers",
            evidence: `Portfolio holds multiple funds tracking identical or near-identical S&P 500 benchmarks (${s500Held.join(", ")}).`,
            whyItMatters: "Holding multiple ETFs that track the identical index creates unnecessary administrative complexity, duplicate brokerage ticket costs, and zero diversification benefit.",
            investigationOptions: [
                "Compare Total Expense Ratios (TER) and tracking differences between the held S&P 500 funds.",
                "Consolidate holdings into the lowest-cost, highest-liquidity tracker in a simulation.",
                "Reallocate redundant capital toward non-correlated asset classes (e.g. SA bonds or physical gold)."
            ]
        });
    } else if (duplication.overlappingPairs.length > 0 && duplication.overlappingPairs[0].overlapPct >= 35) {
        const pair = duplication.overlappingPairs[0];
        findings.push({
            id: "overlapping_underlying_etfs",
            category: "Duplication Risk",
            severity: pair.overlapPct >= 60 ? "HIGH" : "MEDIUM",
            finding: `High Constituent Overlap (${pair.etfA} & ${pair.etfB})`,
            evidence: `${pair.etfA} and ${pair.etfB} share ${pair.overlapPct}% underlying constituent overlap; ~${duplication.effectiveDuplicatedPct}% of total capital is duplicated across shared companies.`,
            whyItMatters: "Overlapping ETFs create an illusion of diversification while compounding single-company risk and fee redundancy.",
            investigationOptions: [
                `Inspect the ${duplication.duplicatedCompanies.length} shared companies in the Duplication Risk tab.`,
                "Simulate consolidating into the lower-cost tracker using Scenario 1 below."
            ]
        });
    }

    // 3. Single-company look-through concentration (>10%)
    if (concentration.excessiveCompanies.length > 0 && concentration.excessiveCompanies[0].totalWeight >= 10) {
        const co = concentration.excessiveCompanies[0];
        findings.push({
            id: "single_company_concentration",
            category: "Concentration Risk",
            severity: co.totalWeight >= 12 ? "HIGH" : "MEDIUM",
            finding: `Elevated Single-Company Exposure: ${co.name}`,
            evidence: `${co.name} accounts for ${co.totalWeight.toFixed(1)}% of total portfolio capital across ${co.sources.map(s => s.ticker).join(", ")}.`,
            whyItMatters: "Exceeding a 10% single-stock threshold exposes an index portfolio to company-specific earnings or governance shocks.",
            investigationOptions: [
                "Review look-through company weights in the Concentration Risk panel.",
                "Test capping single-region equity exposure in the Simulation Sandbox."
            ]
        });
    }

    // 4. Currency concentration
    if (currency.totalJseLocalPct > 80) {
        findings.push({
            id: "currency_concentration_zar",
            category: "Currency Risk",
            severity: "MEDIUM",
            finding: "High South African Rand (ZAR) Concentration",
            evidence: `${currency.totalJseLocalPct.toFixed(1)}% of portfolio assets are JSE domestic (${currency.directZarPct.toFixed(1)}% direct ZAR, ${currency.indirectZarRandHedgePct.toFixed(1)}% Rand-hedge).`,
            whyItMatters: "High domestic currency concentration leaves real purchasing power vulnerable to sustained Rand depreciation against hard currencies (USD, EUR, GBP).",
            investigationOptions: [
                "Inspect the Rand Appreciation/Depreciation shock table in the Currency Risk tab.",
                "Simulate adding direct global equity (e.g. STXWDM or SYG500) to balance hard-currency exposure."
            ]
        });
    } else if (currency.directOffshoreFxPct > 85) {
        findings.push({
            id: "currency_concentration_offshore",
            category: "Currency Risk",
            severity: "LOW",
            finding: "Predominantly Direct Offshore FX Asset Base",
            evidence: `${currency.directOffshoreFxPct.toFixed(1)}% of assets are direct foreign-currency holdings (USD ${currency.usdPct}%, EUR ${currency.eurPct}%, GBP ${currency.gbpPct}%).`,
            whyItMatters: "Heavy direct offshore exposure introduces short-term ZAR translation drawdowns whenever the Rand rallies.",
            investigationOptions: [
                "Check the +10% and +20% Strong ZAR shock estimates in the Currency Risk tab.",
                "Confirm alignment with your future Rand-denominated expenditure horizon."
            ]
        });
    }

    // 5. Regulation 28 compliance — preserves exact ID `reg28_non_compliance` & `45.0%` text
    let commodityWeight = 0;
    let propWeight = 0;
    core.etfRecords.forEach(({ weightPct, etf }) => {
        const ac = String(etf.assetClass || "");
        if (ac.includes("Commodit") || etf.ticker === "GLD") commodityWeight += weightPct;
        if (ac.includes("Property") || ac.includes("Real Estate")) propWeight += weightPct;
    });
    const offshoreWeight = currency.directOffshoreFxPct;
    if (offshoreWeight > 45.0 || commodityWeight > 10.0 || propWeight > 25.0) {
        findings.push({
            id: "reg28_non_compliance",
            category: "Regulatory & Compliance",
            severity: offshoreWeight > 45.0 ? "HIGH" : "MEDIUM",
            finding: "Exceeds Regulation 28 Statutory Pension Limits",
            evidence: `Offshore exposure is ${offshoreWeight.toFixed(1)}% (statutory limit: 45.0%). Commodities: ${commodityWeight.toFixed(1)}% (limit: 10.0%).`,
            whyItMatters: "Retirement annuities, pension funds, and preservation funds in South Africa are legally bound by Regulation 28 asset limits under the Pension Funds Act.",
            investigationOptions: [
                "If managing retirement money, simulate Scenario 3 (Reg 28 Compliant Core) to bring offshore exposure <= 45.0%.",
                "If this is a discretionary Tax-Free Savings Account (TFSA) or taxable account, Regulation 28 caps do not apply."
            ]
        });
    }

    // 6. High TER drag
    if (cost.weightedTerPct > 0.45) {
        findings.push({
            id: "high_ter_drag",
            category: "Cost Analysis",
            severity: cost.weightedTerPct > 0.65 ? "HIGH" : "MEDIUM",
            finding: `Elevated Portfolio TER (${cost.weightedTerPct.toFixed(2)}%)`,
            evidence: `Weighted average TER is ${cost.weightedTerPct.toFixed(2)}% (R ${cost.annualCostZar.toLocaleString("en-ZA")}/yr) vs JSE passive peer median of 0.28%.`,
            whyItMatters: "Management fees compound negatively every year regardless of market direction.",
            investigationOptions: [
                cost.alternativeComparisons.length > 0
                    ? `Inspect ${cost.alternativeComparisons.length} lower-cost same-mandate peer swap(s) saving up to R ${cost.totalAnnualSavingsZar.toLocaleString("en-ZA")}/yr.`
                    : "Review constituent TERs in the Cost Analysis panel.",
                "Simulate the Fee & Overlap Consolidation scenario to compare 10-year fee drag."
            ]
        });
    }

    // 7. Correlation concentration
    if (risk.correlationConcentration.highCorrelationPairs.length > 0) {
        const pair = risk.correlationConcentration.highCorrelationPairs[0];
        findings.push({
            id: "correlation_concentration",
            category: "Risk Analysis",
            severity: pair.correlation >= 0.88 ? "HIGH" : "MEDIUM",
            finding: `High Correlation Concentration (${pair.etfA} vs ${pair.etfB})`,
            evidence: `Pairwise return correlation is ${pair.correlation} (portfolio average ρ = ${risk.correlationConcentration.averagePairwiseCorrelation}).`,
            whyItMatters: "Highly correlated funds fall together during market sell-offs, providing limited drawdown cushioning.",
            investigationOptions: [
                "Inspect the full pairwise correlation matrix in the Risk Analysis tab.",
                "Simulate adding uncorrelated SA Sovereign Bonds (STXGVI) or Gold (GLD)."
            ]
        });
    }

    // 8. Consistent underperformance
    if (performance.consistentlyUnderperforming.length > 0) {
        const u = performance.consistentlyUnderperforming[0];
        findings.push({
            id: "consistent_underperformance",
            category: "Performance Analysis",
            severity: "MEDIUM",
            finding: `Consistent Benchmark Lag in ${u.ticker}`,
            evidence: `${u.ticker} lagged ${u.benchmarkTicker} by ${u.excess1Y}% (1Y) and ${u.excess3Y}% (3Y).`,
            whyItMatters: "Sustained multi-year underperformance against a liquid low-cost benchmark may indicate high fee drag, factor headwinds, or tracking friction.",
            investigationOptions: [
                "Compare 1Y/3Y excess returns and rolling 12-month stability in the Performance Analysis tab.",
                "Evaluate whether the ETF's factor or thematic tilt remains intentional."
            ]
        });
    }

    if (findings.length === 0) {
        findings.push({
            id: "well_balanced_structure",
            category: "Portfolio Health",
            severity: "HEALTHY",
            finding: "Well-Balanced Portfolio Structure",
            evidence: `Diversified across ${tickers.length} ETFs (${concentration.effectiveUnderlyingHoldings} effective holdings), TER ${cost.weightedTerPct.toFixed(2)}%, and average correlation ${risk.correlationConcentration.averagePairwiseCorrelation}.`,
            whyItMatters: "The allocation avoids severe concentration, redundant index tracking, and excessive fee drag.",
            investigationOptions: [
                "Review rolling 12-month performance and ZAR shock sensitivity periodically.",
                "Use the Simulation Sandbox to test incremental adjustments without modifying your live portfolio."
            ]
        });
    }

    return findings;
}

// ─── NON-DESTRUCTIVE SIMULATION SANDBOX STORE ────────────────────────────────

function loadSimulationsFromStorage() {
    if (typeof localStorage === "undefined") return [];
    try {
        const raw = localStorage.getItem(DOCTOR_SIMULATIONS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}

function persistSimulations(list) {
    if (state) state.doctorSimulations = list;
    if (typeof localStorage !== "undefined") {
        try {
            localStorage.setItem(DOCTOR_SIMULATIONS_STORAGE_KEY, JSON.stringify(list.slice(0, 15)));
        } catch (_) {}
    }
}

/**
 * Retrieves all saved Portfolio Doctor simulations (isolated from actual portfolios).
 */
export function getDoctorSimulations() {
    if (state && Array.isArray(state.doctorSimulations) && state.doctorSimulations.length > 0) {
        return state.doctorSimulations;
    }
    const stored = loadSimulationsFromStorage();
    if (state) state.doctorSimulations = stored;
    return stored;
}

/**
 * Applies a proposed allocation to a SEPARATE Portfolio Doctor simulation
 * WITHOUT modifying state.customAllocations, state.userPortfolios, or Tracker holdings.
 */
export function createDoctorSimulation(baseAllocations, proposedAllocations, meta = {}) {
    const allEtfs = getCatalogEtfs(meta.allEtfs);
    const capitalZar = Number(meta.capitalZar) > 0 ? Number(meta.capitalZar) : 250000;
    const { normalized: baseNorm } = normalizeAllocations(baseAllocations);
    const { normalized: propNorm } = normalizeAllocations(proposedAllocations);

    const baseCore = evaluateCoreMetrics(baseNorm, allEtfs, capitalZar);
    const comparison = buildScenarioComparison(
        meta.scenarioId || `sim_${Date.now()}`,
        meta.name || "Custom Doctor Simulation",
        meta.category || "Simulation Sandbox",
        meta.tagline || "Isolated what-if portfolio simulation — actual portfolio untouched.",
        meta.reasoning || "Simulated adjustment evaluated against baseline portfolio metrics.",
        baseNorm,
        propNorm,
        baseCore,
        allEtfs,
        capitalZar
    );

    const simulation = {
        simulationId: `docsim_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        isSimulationOnly: true,
        mutatesActualPortfolio: false,
        basePortfolioId: meta.basePortfolioId || "active",
        basePortfolioName: meta.basePortfolioName || "Active Portfolio",
        basePortfolioSource: meta.basePortfolioSource || "builder",
        capitalZar,
        name: meta.name || comparison.title,
        scenarioId: comparison.id,
        existingAllocation: comparison.existingAllocation,
        proposedAllocation: comparison.proposedAllocation,
        comparison
    };

    const existingList = getDoctorSimulations().filter(s => s.simulationId !== simulation.simulationId);
    const updated = [simulation, ...existingList].slice(0, 15);
    persistSimulations(updated);
    return simulation;
}

export function deleteDoctorSimulation(simulationId) {
    const updated = getDoctorSimulations().filter(s => s.simulationId !== simulationId);
    persistSimulations(updated);
    return updated;
}
