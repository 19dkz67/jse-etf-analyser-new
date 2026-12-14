/**
 * js/modules/tracker/portfolioAnalyticsEngine.js
 * Prompt 09 — Institutional Portfolio Analytics, Performance Attribution,
 * XIRR / TWR / CAGR Engine, Historical Valuation & Benchmark Attribution.
 *
 * Pure ES module (zero DOM dependency — runs identically in browser & Node tests).
 */

import { getAllCanonicalEtfs, getCanonicalEtf } from "../../core/canonicalUniverse.js";

// ─── 1. Multi-Portfolio Templates (Prompt 09 §1) ──────────────────────────────
export const PORTFOLIO_TEMPLATES = {
    retirement: {
        id: "retirement",
        category: "Retirement",
        label: "Retirement Portfolio",
        icon: "shield",
        color: "#10b981",
        riskProfile: "Balanced Growth (Reg 28 Aligned)",
        horizonYears: 20,
        defaultMonthlyZar: 5000,
        defaultBenchmark: "blend_reg28",
        description: "Long-horizon wealth accumulation balancing SA & Global equities with inflation-protected bonds.",
        targetAllocations: { STX40: 30, STXWDM: 35, STXGVI: 20, STXPRO: 10, GLD: 5 }
    },
    growth: {
        id: "growth",
        category: "Long-Term Growth",
        label: "Long-Term Growth Portfolio",
        icon: "trending-up",
        color: "#00f2fe",
        riskProfile: "Growth (High Equity)",
        horizonYears: 15,
        defaultMonthlyZar: 4000,
        defaultBenchmark: "blend_60_40_global",
        description: "Maximises long-term real compounding through broad South African & global equity index trackers.",
        targetAllocations: { STXWDM: 45, SYG500: 25, STX40: 20, STXEMG: 10 }
    },
    income: {
        id: "income",
        category: "Income",
        label: "Income Portfolio",
        icon: "coins",
        color: "#f59e0b",
        riskProfile: "Conservative Income",
        horizonYears: 10,
        defaultMonthlyZar: 3500,
        defaultBenchmark: "blend_60_40_balanced",
        description: "Engineered for regular quarterly cashflow from SA dividend equities, government bonds, and REITs.",
        targetAllocations: { STXGVI: 35, STXDIV: 30, STXPRO: 20, STXTRA: 15 }
    },
    education: {
        id: "education",
        category: "Education",
        label: "Education Portfolio",
        icon: "graduation-cap",
        color: "#a855f7",
        riskProfile: "Moderate Balanced",
        horizonYears: 10,
        defaultMonthlyZar: 2500,
        defaultBenchmark: "blend_60_40_balanced",
        description: "Targeted medium-term goal funding with inflation-linked bonds and diversified equity growth.",
        targetAllocations: { STX40: 30, STXWDM: 30, STXILB: 25, STXTRA: 15 }
    },
    speculative: {
        id: "speculative",
        category: "Speculative",
        label: "Speculative Portfolio",
        icon: "flame",
        color: "#ef4444",
        riskProfile: "Aggressive Thematic",
        horizonYears: 7,
        defaultMonthlyZar: 2000,
        defaultBenchmark: "sp500",
        description: "High-conviction thematic ETFs, Nasdaq 100, resources, and precious metals tactical sleeve.",
        targetAllocations: { STXNDQ: 40, STXRES: 25, GLD: 20, STXEMG: 15 }
    },
    tfsa: {
        id: "tfsa",
        category: "TFSA",
        label: "Tax-Free Savings (TFSA)",
        icon: "shield-check",
        color: "#34d399",
        riskProfile: "Tax-Free Long-Term Growth",
        horizonYears: 20,
        defaultMonthlyZar: 3833,
        defaultBenchmark: "msci_world",
        isTfsa: true,
        description: "SARS Section 12T tax-free wrapper (R46,000/yr & R500,000 lifetime cap · 0% CGT & 0% DWT).",
        targetAllocations: { STXWDM: 50, SYG500: 30, STX40: 20 }
    }
};

// ─── 2. Benchmark Definitions (Prompt 09 §6) ──────────────────────────────────
export const BENCHMARK_DEFINITIONS = {
    top40: {
        id: "top40",
        name: "FTSE/JSE Top 40",
        shortName: "JSE Top 40",
        components: { STX40: 1.0 },
        fallbackAnnualReturnPct: 12.2,
        fallbackVolPct: 16.4
    },
    allshare: {
        id: "allshare",
        name: "FTSE/JSE All Share",
        shortName: "JSE All Share",
        components: { STXCAP: 0.5, CTOP50: 0.5 },
        fallbackAnnualReturnPct: 11.8,
        fallbackVolPct: 15.6
    },
    sp500: {
        id: "sp500",
        name: "S&P 500 (ZAR)",
        shortName: "S&P 500",
        components: { SYG500: 1.0 },
        fallbackAnnualReturnPct: 16.5,
        fallbackVolPct: 18.2
    },
    msci_world: {
        id: "msci_world",
        name: "MSCI World (ZAR)",
        shortName: "MSCI World",
        components: { STXWDM: 1.0 },
        fallbackAnnualReturnPct: 14.8,
        fallbackVolPct: 16.9
    },
    blend_60_40_global: {
        id: "blend_60_40_global",
        name: "Blended: 60% MSCI World / 40% JSE Top 40",
        shortName: "60/40 Global/SA",
        components: { STXWDM: 0.60, STX40: 0.40 },
        fallbackAnnualReturnPct: 13.8,
        fallbackVolPct: 14.2
    },
    blend_60_40_balanced: {
        id: "blend_60_40_balanced",
        name: "Blended: 60% Equity / 40% SA Bonds",
        shortName: "60/40 Balanced",
        components: { STX40: 0.35, STXWDM: 0.25, STXGVI: 0.40 },
        fallbackAnnualReturnPct: 11.4,
        fallbackVolPct: 10.6
    },
    blend_reg28: {
        id: "blend_reg28",
        name: "Blended: Reg 28 (40% SA Eq / 35% Global / 25% Bonds)",
        shortName: "Reg 28 Blend",
        components: { STX40: 0.40, STXWDM: 0.35, STXGVI: 0.25 },
        fallbackAnnualReturnPct: 12.6,
        fallbackVolPct: 11.8
    }
};

function round(v, d = 2) {
    if (!Number.isFinite(v)) return 0;
    const f = Math.pow(10, d);
    return Math.round(v * f) / f;
}

function toIsoDate(d) {
    if (!d) return new Date().toISOString().slice(0, 10);
    if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
    const dt = new Date(d);
    return isNaN(dt.getTime()) ? new Date().toISOString().slice(0, 10) : dt.toISOString().slice(0, 10);
}

function getPricePoint(p) {
    if (typeof p === "number") return p;
    if (p && typeof p === "object") return Number(p.close ?? p.price ?? p.value ?? NaN);
    return NaN;
}

export function resolveUniverseEtfs(providedEtfs) {
    if (Array.isArray(providedEtfs) && providedEtfs.length > 0) return providedEtfs;
    if (typeof window !== "undefined") {
        if (window.centralDataRepository && typeof window.centralDataRepository.getTradableEtfs === "function") {
            const list = window.centralDataRepository.getTradableEtfs();
            if (list && list.length > 0) return list;
        }
        if (Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    }
    return getAllCanonicalEtfs() || [];
}

function findEtfRecord(ticker, universe) {
    const up = String(ticker || "").trim().toUpperCase();
    const live = (universe || []).find(e => String(e.ticker || "").toUpperCase() === up);
    const canon = getCanonicalEtf(up);
    if (!live && !canon) return null;
    const hist = (Array.isArray(live?.history) && live.history.length > 0) ? live.history : (canon?.history || []);
    const histDates = (Array.isArray(live?.historyDates) && live.historyDates.length > 0) ? live.historyDates : (canon?.historyDates || []);
    const lastHist = hist.length > 0 ? getPricePoint(hist[hist.length - 1]) : NaN;
    const price = Number(live?.price) > 0
        ? Number(live.price)
        : (Number.isFinite(lastHist) && lastHist > 0 ? lastHist : (Number(canon?.eodPrice) > 0 ? Number(canon.eodPrice) : 85.0));
    return {
        ...(canon || {}),
        ...(live || {}),
        ticker: up,
        name: live?.name || canon?.fundName || up,
        assetClass: live?.assetClass || canon?.assetClass || "SA Equity",
        ter: Number.isFinite(Number(live?.ter ?? canon?.ter)) ? Number(live?.ter ?? canon?.ter) : 0.35,
        dividendYield: Number(live?.dividendYield ?? live?.yield ?? canon?.dividendYield ?? 2.8) || 0,
        price: round(price, 4),
        history: hist,
        historyDates: histDates
    };
}

/**
 * Lookup ETF closing price on or just prior to a target ISO date.
 */
export function getEtfPriceOnDate(etfRecord, targetIsoDate, fallbackPrice = null) {
    if (!etfRecord) return Number(fallbackPrice) > 0 ? Number(fallbackPrice) : 0;
    const hist = etfRecord.history || [];
    const dates = etfRecord.historyDates || [];
    if (hist.length > 0 && dates.length === hist.length) {
        let best = NaN;
        for (let i = 0; i < dates.length; i++) {
            const d = String(dates[i]).slice(0, 10);
            if (d <= targetIsoDate) {
                const p = getPricePoint(hist[i]);
                if (Number.isFinite(p) && p > 0) best = p;
            } else {
                break;
            }
        }
        if (Number.isFinite(best) && best > 0) return best;
        // If target date predates history, use earliest valid history price
        for (let i = 0; i < hist.length; i++) {
            const p = getPricePoint(hist[i]);
            if (Number.isFinite(p) && p > 0) return p;
        }
    }
    if (Number(etfRecord.price) > 0) return Number(etfRecord.price);
    return Number(fallbackPrice) > 0 ? Number(fallbackPrice) : 0;
}

// ─── 3. Exact XIRR Solver (Money-Weighted Return) ─────────────────────────────
/**
 * Computes annualized Money-Weighted Return (XIRR) for irregular dated cashflows.
 * Convention: Investor outflows (deposits / buys funded out-of-pocket) are NEGATIVE;
 *             Investor inflows (withdrawals / cash dividends / terminal value) are POSITIVE.
 *
 * @param {Array<{date: string|Date, amount: number}>} cashflows
 * @returns {number|null} Annualized rate as percentage (e.g. 14.25 for 14.25%), or null if unsolvable.
 */
export function calculateXIRR(cashflows) {
    if (!Array.isArray(cashflows) || cashflows.length < 2) return null;
    const parsed = cashflows
        .map(cf => ({
            t: new Date(toIsoDate(cf.date) + "T00:00:00Z").getTime(),
            amount: Number(cf.amount)
        }))
        .filter(cf => Number.isFinite(cf.t) && Number.isFinite(cf.amount) && Math.abs(cf.amount) > 1e-9)
        .sort((a, b) => a.t - b.t);

    if (parsed.length < 2) return null;
    const hasPos = parsed.some(c => c.amount > 0);
    const hasNeg = parsed.some(c => c.amount < 0);
    if (!hasPos || !hasNeg) return null;

    const t0 = parsed[0].t;
    const totalDays = (parsed[parsed.length - 1].t - t0) / 86400000;
    if (totalDays < 1) {
        const netOut = parsed.filter(c => c.amount < 0).reduce((s, c) => s - c.amount, 0);
        const netIn = parsed.filter(c => c.amount > 0).reduce((s, c) => s + c.amount, 0);
        return netOut > 0 ? round(((netIn - netOut) / netOut) * 100, 2) : 0;
    }

    const years = parsed.map(c => (c.t - t0) / (365.25 * 86400000));

    const npv = (r) => {
        let sum = 0;
        for (let i = 0; i < parsed.length; i++) {
            sum += parsed[i].amount / Math.pow(1 + r, years[i]);
        }
        return sum;
    };

    const dnpv = (r) => {
        let sum = 0;
        for (let i = 0; i < parsed.length; i++) {
            if (years[i] === 0) continue;
            sum -= (years[i] * parsed[i].amount) / Math.pow(1 + r, years[i] + 1);
        }
        return sum;
    };

    // 1. Newton-Raphson with safe damping
    let rate = 0.10;
    for (let iter = 0; iter < 100; iter++) {
        const f = npv(rate);
        if (Math.abs(f) < 1e-7) {
            return round(Math.max(-99.9, Math.min(500, rate * 100)), 2);
        }
        const df = dnpv(rate);
        if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
        const next = rate - f / df;
        if (!Number.isFinite(next) || next <= -0.995 || next > 10) break;
        if (Math.abs(next - rate) < 1e-8) {
            return round(Math.max(-99.9, Math.min(500, next * 100)), 2);
        }
        rate = next;
    }

    // 2. Robust bisection fallback across [-0.95, 5.0]
    let low = -0.95, high = 5.0;
    let fLow = npv(low), fHigh = npv(high);
    if (!Number.isFinite(fLow) || !Number.isFinite(fHigh) || fLow * fHigh > 0) {
        // Scan grid for a sign change
        const grid = [-0.9, -0.5, -0.2, 0, 0.05, 0.1, 0.2, 0.4, 0.8, 1.5, 3.0];
        let found = false;
        for (let i = 0; i < grid.length - 1; i++) {
            const a = npv(grid[i]), b = npv(grid[i + 1]);
            if (Number.isFinite(a) && Number.isFinite(b) && a * b <= 0) {
                low = grid[i]; high = grid[i + 1]; fLow = a; fHigh = b; found = true; break;
            }
        }
        if (!found) return null;
    }

    for (let iter = 0; iter < 100; iter++) {
        const mid = (low + high) / 2;
        const fMid = npv(mid);
        if (!Number.isFinite(fMid)) break;
        if (Math.abs(fMid) < 1e-7 || (high - low) < 1e-8) {
            return round(Math.max(-99.9, Math.min(500, mid * 100)), 2);
        }
        if (fLow * fMid <= 0) {
            high = mid; fHigh = fMid;
        } else {
            low = mid; fLow = fMid;
        }
    }
    return round(((low + high) / 2) * 100, 2);
}

// ─── 4. Complete Portfolio Performance & Attribution Engine (Prompt 09 §2, §3) ─
/**
 * Normalizes a raw transaction or cash ledger entry into a unified chronological event.
 */
export function normalizeTransactionRecord(raw) {
    const typeRaw = String(raw.type || raw.transaction_type || raw.entry_type || "BUY").toUpperCase().trim();
    const typeMap = {
        BUY: "BUY",
        PURCHASE: "BUY",
        SELL: "SELL",
        SALE: "SELL",
        DIVIDEND: "DIVIDEND",
        DISTRIBUTION: "DIVIDEND",
        DIV: "DIVIDEND",
        DRIP: "DRIP",
        REINVEST: "DRIP",
        REINVESTED_DISTRIBUTION: "DRIP",
        DEPOSIT: "DEPOSIT",
        CONTRIBUTION: "DEPOSIT",
        WITHDRAW: "WITHDRAW",
        WITHDRAWAL: "WITHDRAW"
    };
    const type = typeMap[typeRaw] || typeRaw;
    const date = toIsoDate(raw.trade_date || raw.entry_date || raw.date);
    const ticker = String(raw.ticker || "").toUpperCase().trim();
    const quantity = Number(raw.quantity ?? raw.qty ?? raw.shares ?? 0) || 0;
    const price = Number(raw.price_per_share ?? raw.price ?? 0) || 0;
    const brokerageFees = Math.max(0, Number(raw.brokerage_fees ?? raw.brokerage ?? raw.fees ?? 0) || 0);
    const otherCosts = Math.max(0, Number(raw.other_costs ?? raw.otherCosts ?? raw.tax_and_other_costs ?? 0) || 0);
    const amount = Number(raw.amount ?? raw.total_amount ?? (quantity * price)) || 0;

    return {
        id: raw.transaction_id || raw.ledger_id || raw.id || `evt_${date}_${ticker}_${type}_${Math.random().toString(36).slice(2, 6)}`,
        portfolio_id: raw.portfolio_id || "ledger",
        date,
        type,
        ticker,
        quantity,
        price,
        brokerageFees,
        otherCosts,
        totalCosts: round(brokerageFees + otherCosts, 2),
        amount: round(amount, 2),
        notes: String(raw.notes || raw.description || "")
    };
}

/**
 * Computes full institutional performance metrics for a portfolio from its transactions,
 * cash ledger, and live/historical ETF universe.
 */
export function computePortfolioPerformance({
    transactions = [],
    cashLedger = [],
    etfUniverse = null,
    asOfDate = null,
    targetAllocations = null
} = {}) {
    const universe = resolveUniverseEtfs(etfUniverse);
    const valuationDate = toIsoDate(asOfDate || new Date());

    // Merge and sort all normalized events chronologically
    const txEvents = (transactions || []).map(normalizeTransactionRecord);
    const cashEvents = (cashLedger || []).map(c => normalizeTransactionRecord({
        ...c,
        type: c.type || c.entry_type || "DEPOSIT",
        date: c.entry_date || c.date
    }));
    const allEvents = [...txEvents, ...cashEvents].sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        const order = { DEPOSIT: 1, DIVIDEND: 2, DRIP: 3, BUY: 4, SELL: 5, WITHDRAW: 6 };
        return (order[a.type] || 9) - (order[b.type] || 9);
    });

    const positions = new Map(); // ticker -> { ticker, shares, costBasis, realizedPnl, dividendsCash, dividendsDrip, totalFees, otherCosts }
    let cashBalance = 0;
    let totalDeposits = 0;
    let totalWithdrawals = 0;
    let totalBrokerageFees = 0;
    let totalOtherCosts = 0;
    let totalRealizedGain = 0;
    let totalDividendCash = 0;
    let totalDividendDrip = 0;

    // External cashflows for XIRR & TWR sub-periods
    const xirrFlows = [];
    const hasExplicitDeposits = allEvents.some(e => e.type === "DEPOSIT");

    const getPos = (ticker) => {
        if (!positions.has(ticker)) {
            positions.set(ticker, {
                ticker,
                shares: 0,
                costBasis: 0,
                realizedPnl: 0,
                dividendsCash: 0,
                dividendsDrip: 0,
                brokerageFees: 0,
                otherCosts: 0
            });
        }
        return positions.get(ticker);
    };

    for (const ev of allEvents) {
        if (ev.date > valuationDate) continue;

        if (ev.type === "DEPOSIT") {
            const amt = Math.abs(ev.amount);
            cashBalance += amt;
            totalDeposits += amt;
            xirrFlows.push({ date: ev.date, amount: -amt });
        } else if (ev.type === "WITHDRAW") {
            const amt = Math.abs(ev.amount);
            cashBalance -= amt;
            totalWithdrawals += amt;
            xirrFlows.push({ date: ev.date, amount: amt });
        } else if (ev.type === "BUY" && ev.ticker) {
            const pos = getPos(ev.ticker);
            const gross = ev.quantity * ev.price;
            const totalCost = gross + ev.brokerageFees + ev.otherCosts;
            pos.shares += ev.quantity;
            pos.costBasis += totalCost;
            pos.brokerageFees += ev.brokerageFees;
            pos.otherCosts += ev.otherCosts;
            totalBrokerageFees += ev.brokerageFees;
            totalOtherCosts += ev.otherCosts;
            cashBalance -= totalCost;
            if (!hasExplicitDeposits) {
                xirrFlows.push({ date: ev.date, amount: -totalCost });
            }
        } else if (ev.type === "SELL" && ev.ticker) {
            const pos = getPos(ev.ticker);
            const sellQty = Math.min(ev.quantity, Math.max(0, pos.shares));
            const avgCost = pos.shares > 1e-9 ? (pos.costBasis / pos.shares) : 0;
            const costSold = sellQty * avgCost;
            const grossProceeds = ev.quantity * ev.price;
            const netProceeds = grossProceeds - ev.brokerageFees - ev.otherCosts;
            const realized = netProceeds - costSold;

            pos.shares = Math.max(0, pos.shares - ev.quantity);
            pos.costBasis = Math.max(0, pos.costBasis - costSold);
            pos.realizedPnl += realized;
            pos.brokerageFees += ev.brokerageFees;
            pos.otherCosts += ev.otherCosts;

            totalRealizedGain += realized;
            totalBrokerageFees += ev.brokerageFees;
            totalOtherCosts += ev.otherCosts;
            cashBalance += netProceeds;
            if (!hasExplicitDeposits) {
                xirrFlows.push({ date: ev.date, amount: netProceeds });
            }
        } else if (ev.type === "DIVIDEND") {
            const divAmt = Math.abs(ev.amount > 0 ? ev.amount : (ev.quantity * ev.price));
            const netDiv = Math.max(0, divAmt - ev.brokerageFees - ev.otherCosts);
            totalDividendCash += netDiv;
            totalBrokerageFees += ev.brokerageFees;
            totalOtherCosts += ev.otherCosts;
            cashBalance += netDiv;
            if (ev.ticker) {
                const pos = getPos(ev.ticker);
                pos.dividendsCash += netDiv;
            }
            if (!hasExplicitDeposits) {
                xirrFlows.push({ date: ev.date, amount: netDiv });
            }
        } else if (ev.type === "DRIP" && ev.ticker) {
            const pos = getPos(ev.ticker);
            const etfRec = findEtfRecord(ev.ticker, universe);
            const dripPrice = ev.price > 0 ? ev.price : getEtfPriceOnDate(etfRec, ev.date, 85);
            let dripAmt = Math.abs(ev.amount);
            let dripShares = ev.quantity;
            if (dripShares > 0 && dripPrice > 0 && dripAmt <= 0) {
                dripAmt = dripShares * dripPrice;
            } else if (dripAmt > 0 && dripShares <= 0 && dripPrice > 0) {
                dripShares = Math.max(0, (dripAmt - ev.brokerageFees - ev.otherCosts) / dripPrice);
            }
            const netReinvested = Math.max(0, dripAmt - ev.brokerageFees - ev.otherCosts);
            pos.shares += dripShares;
            pos.costBasis += netReinvested;
            pos.dividendsDrip += netReinvested;
            pos.brokerageFees += ev.brokerageFees;
            pos.otherCosts += ev.otherCosts;

            totalDividendDrip += netReinvested;
            totalBrokerageFees += ev.brokerageFees;
            totalOtherCosts += ev.otherCosts;
        }
    }

    // Current holdings valuation & portfolio-level TER
    const holdings = [];
    let holdingsMarketValue = 0;
    let totalCostBasis = 0;
    let weightedTerNumerator = 0;
    let weightedYieldNumerator = 0;

    for (const pos of positions.values()) {
        if (pos.shares <= 1e-6) continue;
        const etfRec = findEtfRecord(pos.ticker, universe);
        const currentPrice = getEtfPriceOnDate(etfRec, valuationDate, pos.costBasis / Math.max(1e-6, pos.shares));
        const marketValue = pos.shares * currentPrice;
        const avgCost = pos.costBasis / pos.shares;
        const unrealizedGain = marketValue - pos.costBasis;
        const unrealizedGainPct = pos.costBasis > 0 ? (unrealizedGain / pos.costBasis) * 100 : 0;
        const ter = etfRec ? etfRec.ter : 0.35;
        const divYield = etfRec ? etfRec.dividendYield : 2.5;

        holdingsMarketValue += marketValue;
        totalCostBasis += pos.costBasis;
        weightedTerNumerator += marketValue * ter;
        weightedYieldNumerator += marketValue * divYield;

        holdings.push({
            ticker: pos.ticker,
            name: etfRec?.name || pos.ticker,
            assetClass: etfRec?.assetClass || "SA Equity",
            shares: round(pos.shares, 4),
            avgCost: round(avgCost, 4),
            currentPrice: round(currentPrice, 4),
            costBasis: round(pos.costBasis, 2),
            marketValue: round(marketValue, 2),
            unrealizedGain: round(unrealizedGain, 2),
            unrealizedGainPct: round(unrealizedGainPct, 2),
            realizedGain: round(pos.realizedPnl, 2),
            dividendsTotal: round(pos.dividendsCash + pos.dividendsDrip, 2),
            ter: round(ter, 2),
            dividendYield: round(divYield, 2),
            weightPct: 0 // filled below
        });
    }

    holdings.sort((a, b) => b.marketValue - a.marketValue);
    holdings.forEach(h => {
        h.weightPct = holdingsMarketValue > 0 ? round((h.marketValue / holdingsMarketValue) * 100, 2) : 0;
    });

    const effectiveCash = hasExplicitDeposits ? cashBalance : Math.max(0, cashBalance);
    const totalAssets = holdingsMarketValue + effectiveCash;
    const unrealizedGain = holdingsMarketValue - totalCostBasis;
    const unrealizedGainPct = totalCostBasis > 0 ? (unrealizedGain / totalCostBasis) * 100 : 0;
    const totalDividendIncome = totalDividendCash + totalDividendDrip;

    // Total return calculation
    const netInvestedCapital = hasExplicitDeposits
        ? Math.max(0, totalDeposits - totalWithdrawals)
        : totalCostBasis;
    const totalReturnZar = hasExplicitDeposits
        ? (totalAssets - (totalDeposits - totalWithdrawals))
        : (unrealizedGain + totalRealizedGain + totalDividendCash);
    const denominatorCapital = hasExplicitDeposits
        ? (totalDeposits > 0 ? totalDeposits : Math.max(1, totalCostBasis))
        : Math.max(1, totalCostBasis);
    const totalReturnPct = (totalDeposits > 0 || totalCostBasis > 0)
        ? (totalReturnZar / denominatorCapital) * 100
        : 0;

    // Terminal valuation cashflow for XIRR
    const terminalValForXirr = hasExplicitDeposits ? totalAssets : holdingsMarketValue;
    if (terminalValForXirr > 0) {
        xirrFlows.push({ date: valuationDate, amount: terminalValForXirr });
    }
    const xirrPct = calculateXIRR(xirrFlows);

    // Holding period & CAGR + Historical Valuation Series + True Chain-Linked TWR
    const historySeries = buildPortfolioValuationHistory({
        events: allEvents.filter(e => e.date <= valuationDate),
        etfUniverse: universe,
        asOfDate: valuationDate,
        hasExplicitDeposits,
        targetAllocations
    });

    const firstEventDate = allEvents.length > 0 ? allEvents[0].date : valuationDate;
    const elapsedDays = Math.max(1, (new Date(valuationDate + "T00:00:00Z") - new Date(firstEventDate + "T00:00:00Z")) / 86400000);
    const elapsedYears = elapsedDays / 365.25;

    const twrPct = historySeries.twrPct;
    const twrGrowthFactor = 1 + (twrPct / 100);
    const cagrPct = (elapsedYears >= 0.08 && twrGrowthFactor > 0)
        ? round((Math.pow(twrGrowthFactor, 1 / elapsedYears) - 1) * 100, 2)
        : round(twrPct, 2);

    const portfolioTerPct = holdingsMarketValue > 0 ? round(weightedTerNumerator / holdingsMarketValue, 2) : 0;
    const estimatedAnnualTerZar = round((holdingsMarketValue * portfolioTerPct) / 100, 2);
    const portfolioYieldPct = holdingsMarketValue > 0 ? round(weightedYieldNumerator / holdingsMarketValue, 2) : 0;

    // Strategy vs Actual comparison (Prompt 09 §8)
    const strategyComparison = computeStrategyVsActual({
        holdings,
        holdingsMarketValue,
        targetAllocations,
        historySeries
    });

    return {
        asOfDate: valuationDate,
        inceptionDate: firstEventDate,
        elapsedDays: Math.round(elapsedDays),
        elapsedYears: round(elapsedYears, 2),
        // Core 10 Required Investment Performance Metrics (Prompt 09 §3)
        marketValue: round(holdingsMarketValue, 2),
        cashBalance: round(effectiveCash, 2),
        totalAssets: round(totalAssets, 2),
        costBasis: round(totalCostBasis, 2),
        netInvestedCapital: round(netInvestedCapital, 2),
        realizedGain: round(totalRealizedGain, 2),
        unrealizedGain: round(unrealizedGain, 2),
        unrealizedGainPct: round(unrealizedGainPct, 2),
        totalReturnZar: round(totalReturnZar, 2),
        totalReturnPct: round(totalReturnPct, 2),
        twrPct: round(twrPct, 2),
        xirrPct: xirrPct !== null ? xirrPct : round(cagrPct, 2),
        xirrExact: xirrPct,
        cagrPct: round(cagrPct, 2),
        dividendIncome: round(totalDividendIncome, 2),
        dividendCash: round(totalDividendCash, 2),
        dividendDrip: round(totalDividendDrip, 2),
        portfolioTerPct,
        estimatedAnnualTerZar,
        portfolioYieldPct,
        // Fee & cashflow totals
        totalDeposits: round(totalDeposits, 2),
        totalWithdrawals: round(totalWithdrawals, 2),
        totalBrokerageFees: round(totalBrokerageFees, 2),
        totalOtherCosts: round(totalOtherCosts, 2),
        totalTransactionCosts: round(totalBrokerageFees + totalOtherCosts, 2),
        // Detailed arrays
        holdings,
        eventsCount: allEvents.length,
        historySeries,
        strategyComparison
    };
}

// ─── 5. Historical Portfolio Valuation Series & Chain-Linked TWR (Prompt 09 §8) ─
export function buildPortfolioValuationHistory({
    events = [],
    etfUniverse = null,
    asOfDate = null,
    hasExplicitDeposits = false,
    targetAllocations = null
} = {}) {
    const universe = resolveUniverseEtfs(etfUniverse);
    const endIso = toIsoDate(asOfDate || new Date());
    if (!events || events.length === 0) {
        return { points: [], twrPct: 0, maxDrawdownPct: 0, annualizedVolPct: 0 };
    }

    const startIso = events[0].date;
    // Build month-end + event dates timeline between startIso and endIso
    const dateSet = new Set();
    events.forEach(e => { if (e.date <= endIso) dateSet.add(e.date); });
    dateSet.add(endIso);

    const cur = new Date(startIso + "T00:00:00Z");
    const endDt = new Date(endIso + "T00:00:00Z");
    let guard = 0;
    while (cur <= endDt && guard < 240) {
        // Month-end checkpoint
        const me = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 0));
        const iso = (me > endDt ? endDt : me).toISOString().slice(0, 10);
        if (iso >= startIso && iso <= endIso) dateSet.add(iso);
        cur.setUTCMonth(cur.getUTCMonth() + 1);
        guard++;
    }

    const timeline = Array.from(dateSet).sort();
    const etfCache = new Map();
    const getEtf = (tk) => {
        if (!etfCache.has(tk)) etfCache.set(tk, findEtfRecord(tk, universe));
        return etfCache.get(tk);
    };

    const sharesMap = new Map();
    let cash = 0;
    let netContrib = 0;
    let cumDivs = 0;
    let evIdx = 0;

    // Chain-linked TWR index (starts at 100)
    let twrIndex = 100;
    let prevTotalVal = 0;

    // Strategy benchmark index (starts at 100 on first event date)
    const stratEntries = targetAllocations && Object.keys(targetAllocations).length > 0
        ? Object.entries(targetAllocations).filter(([, w]) => Number(w) > 0)
        : [];
    const stratTotalW = stratEntries.reduce((s, [, w]) => s + Number(w), 0);
    const stratBasePrices = new Map();
    if (stratTotalW > 0) {
        stratEntries.forEach(([tk]) => {
            stratBasePrices.set(tk.toUpperCase(), getEtfPriceOnDate(getEtf(tk), startIso, 100));
        });
    }

    const points = [];
    const periodReturns = [];

    for (const dt of timeline) {
        let externalFlowToday = 0;

        while (evIdx < events.length && events[evIdx].date <= dt) {
            const ev = events[evIdx++];
            if (ev.type === "DEPOSIT") {
                const a = Math.abs(ev.amount);
                cash += a; netContrib += a; externalFlowToday += a;
            } else if (ev.type === "WITHDRAW") {
                const a = Math.abs(ev.amount);
                cash -= a; netContrib -= a; externalFlowToday -= a;
            } else if (ev.type === "BUY" && ev.ticker) {
                const cost = ev.quantity * ev.price + ev.brokerageFees + ev.otherCosts;
                sharesMap.set(ev.ticker, (sharesMap.get(ev.ticker) || 0) + ev.quantity);
                cash -= cost;
                if (!hasExplicitDeposits) { netContrib += cost; externalFlowToday += cost; }
            } else if (ev.type === "SELL" && ev.ticker) {
                const proceeds = ev.quantity * ev.price - ev.brokerageFees - ev.otherCosts;
                sharesMap.set(ev.ticker, Math.max(0, (sharesMap.get(ev.ticker) || 0) - ev.quantity));
                cash += proceeds;
                if (!hasExplicitDeposits) { netContrib -= proceeds; externalFlowToday -= proceeds; }
            } else if (ev.type === "DIVIDEND") {
                const netDiv = Math.max(0, Math.abs(ev.amount) - ev.brokerageFees - ev.otherCosts);
                cash += netDiv; cumDivs += netDiv;
            } else if (ev.type === "DRIP" && ev.ticker) {
                const etfRec = getEtf(ev.ticker);
                const p = ev.price > 0 ? ev.price : getEtfPriceOnDate(etfRec, ev.date, 85);
                const qty = ev.quantity > 0 ? ev.quantity : (p > 0 ? Math.max(0, (Math.abs(ev.amount) - ev.brokerageFees - ev.otherCosts) / p) : 0);
                sharesMap.set(ev.ticker, (sharesMap.get(ev.ticker) || 0) + qty);
                cumDivs += Math.max(0, Math.abs(ev.amount) - ev.brokerageFees - ev.otherCosts);
            }
        }

        let holdingsVal = 0;
        for (const [tk, qty] of sharesMap.entries()) {
            if (qty <= 1e-6) continue;
            holdingsVal += qty * getEtfPriceOnDate(getEtf(tk), dt, 0);
        }

        const totalVal = hasExplicitDeposits ? (holdingsVal + cash) : (holdingsVal + Math.max(0, cash));

        // Sub-period Modified Dietz return for chain-linked TWR
        if (prevTotalVal > 1) {
            const denom = prevTotalVal + 0.5 * externalFlowToday;
            if (denom > 1) {
                const r = (totalVal - prevTotalVal - externalFlowToday) / denom;
                if (Number.isFinite(r) && r > -0.95 && r < 2.0) {
                    twrIndex *= (1 + r);
                    periodReturns.push(r);
                }
            }
        }
        prevTotalVal = Math.max(0, totalVal);

        // Compute original strategy indexed performance on dt
        let strategyIndex = null;
        if (stratTotalW > 0) {
            let sum = 0;
            for (const [tk, w] of stratEntries) {
                const up = tk.toUpperCase();
                const baseP = stratBasePrices.get(up) || 100;
                const curP = getEtfPriceOnDate(getEtf(up), dt, baseP);
                sum += (Number(w) / stratTotalW) * (baseP > 0 ? (curP / baseP) * 100 : 100);
            }
            strategyIndex = round(sum, 2);
        }

        points.push({
            date: dt,
            holdingsValue: round(holdingsVal, 2),
            cashValue: round(hasExplicitDeposits ? cash : Math.max(0, cash), 2),
            totalValue: round(totalVal, 2),
            netContributed: round(netContrib, 2),
            cumulativeDividends: round(cumDivs, 2),
            twrIndex: round(twrIndex, 2),
            strategyIndex
        });
    }

    // Drawdown & Volatility from twrIndex series
    let peak = 100;
    let maxDd = 0;
    points.forEach(pt => {
        if (pt.twrIndex > peak) peak = pt.twrIndex;
        const dd = peak > 0 ? ((pt.twrIndex - peak) / peak) * 100 : 0;
        if (dd < maxDd) maxDd = dd;
    });

    let annualizedVolPct = 0;
    if (periodReturns.length >= 2) {
        const mean = periodReturns.reduce((s, r) => s + r, 0) / periodReturns.length;
        const variance = periodReturns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (periodReturns.length - 1);
        annualizedVolPct = round(Math.sqrt(variance) * Math.sqrt(12) * 100, 2);
    }

    return {
        points,
        twrPct: round(twrIndex - 100, 2),
        maxDrawdownPct: round(maxDd, 2),
        annualizedVolPct
    };
}

// ─── 6. Strategy vs Actual Comparison (Prompt 09 §8) ──────────────────────────
export function computeStrategyVsActual({ holdings = [], holdingsMarketValue = 0, targetAllocations = null, historySeries = null } = {}) {
    if (!targetAllocations || Object.keys(targetAllocations).length === 0) {
        return { hasStrategy: false, rows: [], totalAbsDriftPct: 0, actualReturnPct: historySeries?.twrPct ?? 0, strategyReturnPct: null, strategyAlphaPct: null };
    }

    const totalTargetW = Object.values(targetAllocations).reduce((s, v) => s + (Number(v) || 0), 0) || 100;
    const allTickers = new Set([
        ...Object.keys(targetAllocations).map(t => t.toUpperCase()),
        ...holdings.map(h => h.ticker.toUpperCase())
    ]);

    const rows = [];
    let sumAbsDrift = 0;
    for (const tk of allTickers) {
        const targetPct = round(((Number(targetAllocations[tk] || 0)) / totalTargetW) * 100, 2);
        const h = holdings.find(x => x.ticker.toUpperCase() === tk);
        const actualPct = h ? h.weightPct : 0;
        const driftPct = round(actualPct - targetPct, 2);
        sumAbsDrift += Math.abs(driftPct);
        const rebalanceZar = round(((targetPct - actualPct) / 100) * holdingsMarketValue, 2);
        rows.push({
            ticker: tk,
            name: h?.name || tk,
            targetPct,
            actualPct,
            driftPct,
            rebalanceZar,
            action: Math.abs(driftPct) < 1.5 ? "On Target" : (rebalanceZar > 0 ? "Buy to Target" : "Trim Overweight")
        });
    }
    rows.sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct));

    const pts = historySeries?.points || [];
    const lastPt = pts.length > 0 ? pts[pts.length - 1] : null;
    const actualReturnPct = round(historySeries?.twrPct ?? 0, 2);
    const strategyReturnPct = lastPt && lastPt.strategyIndex !== null ? round(lastPt.strategyIndex - 100, 2) : null;
    const strategyAlphaPct = strategyReturnPct !== null ? round(actualReturnPct - strategyReturnPct, 2) : null;

    return {
        hasStrategy: true,
        rows,
        totalAbsDriftPct: round(sumAbsDrift / 2, 2),
        actualReturnPct,
        strategyReturnPct,
        strategyAlphaPct
    };
}

// ─── 7. Benchmark Comparison Engine (Prompt 09 §6) ────────────────────────────
export function comparePortfolioAgainstBenchmark({
    historySeries,
    benchmarkId = "top40",
    customBlendWeights = null,
    etfUniverse = null
} = {}) {
    const universe = resolveUniverseEtfs(etfUniverse);
    const def = BENCHMARK_DEFINITIONS[benchmarkId] || BENCHMARK_DEFINITIONS.top40;
    const components = (benchmarkId === "custom_blend" && customBlendWeights && Object.keys(customBlendWeights).length > 0)
        ? customBlendWeights
        : def.components;

    const totalW = Object.values(components).reduce((s, v) => s + (Number(v) || 0), 0) || 1;
    const normalizedComp = {};
    Object.entries(components).forEach(([k, v]) => {
        if (Number(v) > 0) normalizedComp[k.toUpperCase()] = Number(v) / totalW;
    });

    const pts = historySeries?.points || [];
    if (pts.length === 0) {
        return {
            benchmarkId,
            benchmarkName: benchmarkId === "custom_blend" ? "Custom Blended Benchmark" : def.name,
            series: [],
            portfolioReturnPct: 0,
            benchmarkReturnPct: 0,
            alphaPct: 0,
            portfolioVolPct: 0,
            benchmarkVolPct: def.fallbackVolPct,
            trackingErrorPct: 0,
            informationRatio: 0,
            portfolioMaxDrawdownPct: 0,
            benchmarkMaxDrawdownPct: 0
        };
    }

    const startIso = pts[0].date;
    const basePrices = {};
    const etfMap = {};
    Object.keys(normalizedComp).forEach(tk => {
        etfMap[tk] = findEtfRecord(tk, universe);
        basePrices[tk] = getEtfPriceOnDate(etfMap[tk], startIso, 100);
    });

    const series = [];
    const benchReturns = [];
    const excessReturns = [];
    let prevBenchIdx = 100;
    let prevPortIdx = pts[0].twrIndex || 100;
    let benchPeak = 100;
    let benchMaxDd = 0;

    pts.forEach((pt, i) => {
        let benchIdx = 0;
        let usedRealPrice = false;
        Object.entries(normalizedComp).forEach(([tk, w]) => {
            const bp = basePrices[tk];
            const cp = getEtfPriceOnDate(etfMap[tk], pt.date, bp);
            if (bp > 0 && cp > 0 && cp !== bp) usedRealPrice = true;
            benchIdx += w * (bp > 0 ? (cp / bp) * 100 : 100);
        });

        // If history dates had identical flat prices (e.g. brand new synthetic), apply elapsed fallback return smoothly
        if (!usedRealPrice && i > 0) {
            const elapsedY = Math.max(0, (new Date(pt.date + "T00:00:00Z") - new Date(startIso + "T00:00:00Z")) / (365.25 * 86400000));
            benchIdx = 100 * Math.pow(1 + (def.fallbackAnnualReturnPct / 100), elapsedY);
        }

        if (benchIdx > benchPeak) benchPeak = benchIdx;
        const dd = benchPeak > 0 ? ((benchIdx - benchPeak) / benchPeak) * 100 : 0;
        if (dd < benchMaxDd) benchMaxDd = dd;

        if (i > 0 && prevBenchIdx > 0 && prevPortIdx > 0) {
            const br = (benchIdx - prevBenchIdx) / prevBenchIdx;
            const pr = (pt.twrIndex - prevPortIdx) / prevPortIdx;
            benchReturns.push(br);
            excessReturns.push(pr - br);
        }
        prevBenchIdx = benchIdx;
        prevPortIdx = pt.twrIndex;

        series.push({
            date: pt.date,
            portfolioIndex: round(pt.twrIndex, 2),
            benchmarkIndex: round(benchIdx, 2)
        });
    });

    const last = series[series.length - 1];
    const portfolioReturnPct = round(last.portfolioIndex - 100, 2);
    const benchmarkReturnPct = round(last.benchmarkIndex - 100, 2);
    const alphaPct = round(portfolioReturnPct - benchmarkReturnPct, 2);

    const stdDev = (arr) => {
        if (arr.length < 2) return 0;
        const m = arr.reduce((s, x) => s + x, 0) / arr.length;
        const v = arr.reduce((s, x) => s + Math.pow(x - m, 2), 0) / (arr.length - 1);
        return Math.sqrt(v);
    };

    const benchmarkVolPct = benchReturns.length >= 2 ? round(stdDev(benchReturns) * Math.sqrt(12) * 100, 2) : def.fallbackVolPct;
    const trackingErrorPct = excessReturns.length >= 2 ? round(stdDev(excessReturns) * Math.sqrt(12) * 100, 2) : 0;
    const informationRatio = trackingErrorPct > 0.1 ? round(alphaPct / trackingErrorPct, 2) : 0;

    return {
        benchmarkId,
        benchmarkName: benchmarkId === "custom_blend" ? "Custom Blended Benchmark" : def.name,
        series,
        portfolioReturnPct,
        benchmarkReturnPct,
        alphaPct,
        portfolioVolPct: historySeries.annualizedVolPct || 0,
        benchmarkVolPct,
        trackingErrorPct,
        informationRatio,
        portfolioMaxDrawdownPct: historySeries.maxDrawdownPct || 0,
        benchmarkMaxDrawdownPct: round(benchMaxDd, 2)
    };
}
