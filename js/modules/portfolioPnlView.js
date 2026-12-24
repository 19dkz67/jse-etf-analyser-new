/**
 * js/modules/portfolioPnlView.js
 * Standalone MONITOR -> "Portfolio P&L & Holdings" Section
 *
 * Provides a dedicated, focused view where the user selects any portfolio from a dropdown
 * (Saved Standard, TFSA, Personal Ledger, All Portfolios Combined, Custom Builder, or Model)
 * and inspects:
 *   1. Detailed Portfolio Gains & Losses (KPI strip + per-holding P&L table with contribution bars)
 *   2. Interactive Holdings Pie / Doughnut Chart (Chart.js) by ETF Holding or Asset Class
 *   3. Dividends Paid Out (exact Units held on Payment Date × Declared Rate, 0% DWT for TFSA / 20% DWT for Standard)
 */

import { state, setActiveUserPortfolio, subscribe } from "../core/state.js";
import { escapeHtml } from "../core/utils.js";
import { isTfsaPortfolioObj } from "./tracker/tfsa.js";
import { listBookPortfoliosRaw, listClients } from "../core/clientBookEngine.js";
import { buildPortfolioQuickStripHtml, bindPortfolioQuickStripEvents } from "./portfolioCaptureStudio.js";
import { renderUnifiedContextBar } from "../core/uxSystem.js";
import { renderHoldingsRefreshBarHtml, bindHoldingsRefreshButtons } from "../core/holdingsRefreshService.js";

const PIE_PALETTE = [
    "#D4A853", "#2EA977", "#5B9A94", "#6B8EAE", "#C98A3A",
    "#C96858", "#88A46C", "#B08D57", "#4D7C8A", "#9E7B66",
    "#E5BE70", "#3D9970", "#7D98A1", "#BA7E4E", "#6F8B74"
];

let pnlSelectedPortfolioId = null;
let pnlChartType = "pie";       // "pie" | "doughnut"
let pnlChartGroupBy = "etf";    // "etf" | "assetClass"
let pnlSortCol = "marketValue"; // "ticker" | "units" | "bookCost" | "marketValue" | "pnl" | "returnPct" | "divPaidNet" | "totalReturnZar"
let pnlSortAsc = false;
let pnlDivFilter = "all";       // "all" | "paid" | "upcoming"
let pnlPieChartInstance = null;
let _syncingGlobalFromPnl = false;
let _pnlCloudBootstrapped = false;

function formatZar(val) {
    const n = Number(val) || 0;
    const abs = Math.abs(n).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return n < 0 ? `-R ${abs}` : `R ${abs}`;
}

function formatDivRate(rateZar) {
    const r = Number(rateZar) || 0;
    if (r > 0 && r < 1) return `R ${r.toFixed(4)} (${(r * 100).toFixed(2)}c)`;
    return `R ${r.toFixed(2)}`;
}

function getAllSavedPortfolios() {
    const list = [];
    const seenIds = new Set();
    const seenNames = new Set();
    const pushIfNew = (p) => {
        if (!p || typeof p !== "object") return;
        const id = String(p.portfolio_id || p.id || "");
        const name = String(p.portfolio_name || p.name || "").trim();
        if (!id && !name) return;
        if (id && seenIds.has(id)) return;
        if (name && seenNames.has(name.toLowerCase()) && id.startsWith("local_")) return;
        if (id) seenIds.add(id);
        if (name) seenNames.add(name.toLowerCase());
        list.push(p);
    };

    if (state && state.activeUserPortfolio) pushIfNew(state.activeUserPortfolio);
    if (state && Array.isArray(state.userPortfolios)) state.userPortfolios.forEach(pushIfNew);
    if (state && Array.isArray(state.savedPortfolios)) state.savedPortfolios.forEach(pushIfNew);
    try {
        const raw = localStorage.getItem("jse_etf_user_portfolios");
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) parsed.forEach(pushIfNew);
        }
        const uid = (typeof window !== "undefined" && window.currentUser && window.currentUser.id) ? window.currentUser.id : null;
        if (uid) {
            const rawU = localStorage.getItem(`local_portfolios_${uid}`);
            if (rawU) {
                const parsedU = JSON.parse(rawU);
                if (Array.isArray(parsedU)) parsedU.forEach(pushIfNew);
            }
        }
    } catch (_) {}
    try {
        const clientsById = new Map((listClients() || []).map(c => [c.clientId, c]));
        (listBookPortfoliosRaw() || []).forEach(bp => {
            const client = clientsById.get(bp.clientId);
            const isTfsa = bp.wrapper === "tfsa";
            pushIfNew({
                portfolio_id: bp.portfolioId,
                id: bp.portfolioId,
                portfolio_name: client && !client.isSelf ? `${bp.name} — ${client.name}` : bp.name,
                name: client && !client.isSelf ? `${bp.name} — ${client.name}` : bp.name,
                clientId: bp.clientId,
                clientName: client?.name || "Client",
                wrapper: bp.wrapper || "standard",
                is_tfsa: isTfsa,
                account_type: isTfsa ? "TFSA" : String(bp.wrapper || "STANDARD").toUpperCase(),
                allocations: bp.allocations ? { ...bp.allocations } : {},
                initial_capital: Number(bp.aumZar || 0),
                aumZar: Number(bp.aumZar || 0),
                source: "clientbook"
            });
        });
    } catch (_) {}
    return list;
}

function isPortfolioIdTfsa(pid, savedList) {
    const clean = String(pid || "").trim().toLowerCase();
    if (!clean) return false;
    if (clean === "tfsa" || clean.startsWith("tfsa_") || clean.startsWith("tfsa-")) return true;
    const match = (savedList || []).find(p => String(p.portfolio_id || p.id) === String(pid));
    return match ? isTfsaPortfolioObj(match) : false;
}

function isTxTfsa(entry, savedList) {
    if (!entry) return false;
    if (entry.is_tfsa === true || String(entry.account_type || "").toUpperCase() === "TFSA") return true;
    if (isPortfolioIdTfsa(entry.portfolio_id, savedList)) return true;
    if (/\btfsa\b|tax[\s-]*free/i.test(String(entry.portfolio_name || ""))) return true;
    return false;
}

function doesTxBelongToPortfolio(entry, pid, savedList) {
    if (!entry) return false;
    const target = String(pid || "ledger");
    if (target === "all") return true;
    if (target.toLowerCase() === "tfsa") return isTxTfsa(entry, savedList);
    const entryPid = entry.portfolio_id ? String(entry.portfolio_id) : "ledger";
    return entryPid === target;
}

function getEtfUniverseSafe() {
    if (state && Array.isArray(state.etfs) && state.etfs.length > 0) return state.etfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    if (typeof window !== "undefined" && typeof window.getAllCanonicalEtfs === "function") return window.getAllCanonicalEtfs();
    return [];
}

function resolveEtfAnnReturnPct(etf, ticker) {
    if (etf) {
        if (typeof etf.r250 === "number" && !isNaN(etf.r250)) return etf.r250;
        if (typeof etf.rYtd === "number" && !isNaN(etf.rYtd)) return etf.rYtd;
        if (etf.performanceMetrics?.return1y != null && !isNaN(etf.performanceMetrics.return1y)) {
            const v = Number(etf.performanceMetrics.return1y);
            return Math.abs(v) <= 2.5 ? v * 100 : v;
        }
        const hist = Array.isArray(etf.history) ? etf.history : [];
        if (hist.length >= 2) {
            const cur = Number(hist[hist.length - 1]);
            const base = Number(hist.length >= 250 ? hist[hist.length - 250] : hist[0]);
            if (base > 0 && cur > 0) return ((cur - base) / base) * 100;
        }
    }
    const tk = String(ticker || "").toUpperCase();
    if (tk.includes("4IR") || tk.includes("AI")) return 18.0;
    if (tk.includes("500") || tk.includes("WDM")) return 14.0;
    if (tk.includes("GOV") || tk.includes("BND") || tk.includes("TRA")) return 8.5;
    return 11.0;
}

function getPortfolioAllocMap(p) {
    if (!p || typeof p !== "object") return {};
    if (p.allocations && Object.keys(p.allocations).length > 0) return { ...p.allocations };
    const map = {};
    if (Array.isArray(p.holdings)) {
        p.holdings.forEach(h => {
            const tk = String(h.ticker || h.symbol || "").trim().toUpperCase();
            const w = parseFloat(h.allocation ?? h.weight ?? 0);
            if (tk && w > 0) map[tk] = w;
        });
    }
    return map;
}

function getUnitsHeldOnPaymentDate(ticker, payDate, txsList, fallbackUnits = 0) {
    const tk = String(ticker || "").toUpperCase();
    const tkTxs = (txsList || []).filter(tx => String(tx.ticker || "").toUpperCase() === tk);
    if (tkTxs.length > 0) {
        let units = 0;
        tkTxs.forEach(tx => {
            const txDate = String(tx.trade_date || tx.date || "").split("T")[0];
            if (!payDate || txDate <= payDate) {
                const txType = String(tx.type || tx.transaction_type || "BUY").toUpperCase();
                const q = parseFloat(tx.quantity || tx.shares || tx.qty || 0);
                if (txType === "BUY") units += q;
                else if (txType === "SELL") units -= q;
            }
        });
        return Math.max(0, units);
    }
    return Math.max(0, Number(fallbackUnits) || 0);
}

/**
 * Computes complete portfolio Gains/Losses, Holdings, and Dividends Paid Out for the selected portfolio.
 */
function computePortfolioPnlSnapshot(portfolioId) {
    const savedList = getAllSavedPortfolios();
    const etfUniverse = getEtfUniverseSafe();
    const allTxs = Array.isArray(window.trackerTransactions) ? window.trackerTransactions : [];
    const allCash = Array.isArray(window.trackerCashLedger) ? window.trackerCashLedger : [];
    const registeredDivs = Array.isArray(window.dividendRegistry) ? window.dividendRegistry : [];
    const todayIso = new Date().toISOString().split("T")[0];

    const pid = String(portfolioId || "ledger");
    const isTfsa = isPortfolioIdTfsa(pid, savedList);
    const dwtRate = isTfsa ? 0 : 0.20;

    const portTxs = allTxs
        .filter(t => doesTxBelongToPortfolio(t, pid, savedList))
        .sort((a, b) => String(a.trade_date || a.date || "").localeCompare(String(b.trade_date || b.date || "")));
    const portCash = allCash.filter(c => doesTxBelongToPortfolio(c, pid, savedList));

    // Available cash calculation
    let cashBalance = 0;
    let manualCashDivs = 0;
    portCash.forEach(c => {
        const amt = parseFloat(c.amount) || 0;
        const tp = String(c.type || "").toUpperCase();
        if (tp === "DEPOSIT") cashBalance += amt;
        else if (tp === "DIVIDEND") {
            cashBalance += amt;
            if (!c.entry_date || c.entry_date <= todayIso) manualCashDivs += amt;
        } else if (tp === "WITHDRAW") cashBalance -= amt;
    });
    portTxs.forEach(t => {
        const q = parseFloat(t.quantity || t.shares || t.qty || 0);
        const p = parseFloat(t.price_per_share || t.price || 0);
        const f = parseFloat(t.brokerage_fees || t.fees || 0);
        const tp = String(t.type || t.transaction_type || "BUY").toUpperCase();
        if (tp === "BUY") cashBalance -= ((q * p) + f);
        else if (tp === "SELL") cashBalance += ((q * p) - f);
    });

    let portfolioName = "Live Transaction Ledger";
    let holdings = [];
    let totalRealisedPnl = 0;
    let dataBasis = "Executed Trades";

    const buildFromTxs = (txList) => {
        const raw = {};
        let realised = 0;
        txList.forEach(t => {
            const tk = String(t.ticker || "").trim().toUpperCase();
            if (!tk) return;
            const tp = String(t.type || t.transaction_type || "BUY").toUpperCase();
            const q = parseFloat(t.quantity || t.shares || t.qty || 0);
            const p = parseFloat(t.price_per_share || t.price || 0);
            const f = parseFloat(t.brokerage_fees || t.fees || 0);
            if (!raw[tk]) raw[tk] = { qty: 0, totalCost: 0, avgPrice: 0, realisedPnl: 0, tradeCount: 0 };
            const h = raw[tk];
            h.tradeCount += 1;
            if (tp === "BUY") {
                h.qty += q;
                h.totalCost += (q * p) + f;
                h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
            } else if (tp === "SELL") {
                const proceeds = (q * p) - f;
                const soldCost = q * h.avgPrice;
                const rGain = proceeds - soldCost;
                h.realisedPnl += rGain;
                realised += rGain;
                h.qty = Math.max(0, h.qty - q);
                h.totalCost = h.qty < 0.0001 ? 0 : h.qty * h.avgPrice;
                if (h.qty < 0.0001) { h.qty = 0; h.avgPrice = 0; }
            }
        });
        return { raw, realised };
    };

    const matchedSaved = (state?.activeUserPortfolio && String(state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id) === pid)
        ? state.activeUserPortfolio
        : savedList.find(p => String(p.portfolio_id || p.id) === pid);

    if (pid === "all" || pid === "ledger" || pid.toLowerCase() === "tfsa") {
        portfolioName = pid === "all"
            ? "All Portfolios (Combined Sum)"
            : (pid.toLowerCase() === "tfsa" ? "My TFSA Portfolio (Tax-Free)" : "My Active Ledger (Personal Trades)");
        const { raw, realised } = buildFromTxs(portTxs);
        totalRealisedPnl = realised;

        // For "All Portfolios (Combined Sum)", also merge modeled saved portfolios that have no executed trades yet
        if (pid === "all") {
            savedList.forEach(sp => {
                const spId = String(sp.portfolio_id || sp.id || "");
                const spTxs = allTxs.filter(t => doesTxBelongToPortfolio(t, spId, savedList));
                if (spTxs.length > 0) return;
                const alloc = getPortfolioAllocMap(sp);
                const entries = Object.entries(alloc).filter(([_, w]) => (parseFloat(w) || 0) > 0);
                const sumW = entries.reduce((s, [_, w]) => s + (parseFloat(w) || 0), 0) || 100;
                const spCap = parseFloat(sp.initial_capital ?? sp.investment_amount ?? sp.starting_capital ?? 0) || (isTfsaPortfolioObj(sp) ? 46000 : 1000000);
                entries.forEach(([tkRaw, wRaw]) => {
                    const tk = String(tkRaw).trim().toUpperCase();
                    const w = (parseFloat(wRaw) || 0) / sumW;
                    const etf = etfUniverse.find(e => String(e.ticker || "").toUpperCase() === tk) || {};
                    const curPrice = etf.price || (etf.history?.length ? etf.history[etf.history.length - 1] : 100);
                    const annPct = resolveEtfAnnReturnPct(etf, tk);
                    const gainMult = Math.max(0.15, 1 + (annPct / 100));
                    const bCost = spCap * w;
                    const mVal = bCost * gainMult;
                    const uQty = curPrice > 0 ? (mVal / curPrice) : 0;
                    if (!raw[tk]) raw[tk] = { qty: 0, totalCost: 0, avgPrice: 0, realisedPnl: 0, tradeCount: 0 };
                    raw[tk].qty += uQty;
                    raw[tk].totalCost += bCost;
                    raw[tk].avgPrice = raw[tk].qty > 0 ? (raw[tk].totalCost / raw[tk].qty) : 0;
                });
            });
        }

        Object.entries(raw).forEach(([tk, h]) => {
            if (h.qty <= 0.0001) return;
            const etf = etfUniverse.find(e => String(e.ticker || "").toUpperCase() === tk) || {};
            const curPrice = etf.price || (etf.history?.length ? etf.history[etf.history.length - 1] : h.avgPrice || 100);
            const marketValue = h.qty * curPrice;
            const bookCost = h.totalCost;
            const pnl = marketValue - bookCost;
            const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
            holdings.push({
                ticker: tk,
                name: (etf.name || tk).replace(/\s*\(\s*\)\s*$/, ""),
                assetClass: etf.assetClass || "SA Equity",
                issuer: etf.issuer || "JSE",
                units: h.qty,
                avgPrice: h.avgPrice,
                curPrice,
                bookCost,
                marketValue,
                pnl,
                returnPct,
                realisedPnl: h.realisedPnl || 0,
                tradeCount: h.tradeCount || 0
            });
        });
    } else {
        let alloc = {};
        if (matchedSaved) {
            portfolioName = matchedSaved.portfolio_name || matchedSaved.name || "Saved Portfolio";
            alloc = getPortfolioAllocMap(matchedSaved);
        } else if (pid === "custom") {
            portfolioName = "Custom Builder Portfolio";
            alloc = (state?.customAllocations && Object.keys(state.customAllocations).length > 0)
                ? state.customAllocations
                : { STX40: 30, SYG500: 30, SYG4IR: 20, GLD: 20 };
        } else {
            const builtIn = (window.JSE_DATA?.portfolios || []).find(x => x.id === pid);
            portfolioName = builtIn?.name || `${pid.toUpperCase()} Portfolio`;
            alloc = builtIn?.allocations || { STX40: 35, SYG500: 30, STXIND: 15, STXRES: 10, GLD: 10 };
        }

        if (portTxs.length > 0) {
            const { raw, realised } = buildFromTxs(portTxs);
            totalRealisedPnl = realised;
            Object.entries(raw).forEach(([tk, h]) => {
                if (h.qty <= 0.0001) return;
                const etf = etfUniverse.find(e => String(e.ticker || "").toUpperCase() === tk) || {};
                const curPrice = etf.price || (etf.history?.length ? etf.history[etf.history.length - 1] : h.avgPrice || 100);
                const marketValue = h.qty * curPrice;
                const bookCost = h.totalCost;
                const pnl = marketValue - bookCost;
                const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
                holdings.push({
                    ticker: tk,
                    name: (etf.name || tk).replace(/\s*\(\s*\)\s*$/, ""),
                    assetClass: etf.assetClass || "SA Equity",
                    issuer: etf.issuer || "JSE",
                    units: h.qty,
                    avgPrice: h.avgPrice,
                    curPrice,
                    bookCost,
                    marketValue,
                    pnl,
                    returnPct,
                    realisedPnl: h.realisedPnl || 0,
                    tradeCount: h.tradeCount || 0
                });
            });
        } else {
            dataBasis = "Modelled Allocation";
            const entries = Object.entries(alloc).filter(([_, w]) => (parseFloat(w) || 0) > 0);
            const sumW = entries.reduce((s, [_, w]) => s + (parseFloat(w) || 0), 0) || 100;
            const savedCap = parseFloat(
                matchedSaved?.initial_capital ??
                matchedSaved?.investment_amount ??
                matchedSaved?.starting_capital ??
                matchedSaved?.capital ?? 0
            );
            const simBase = entries.length > 0
                ? (savedCap > 0 ? savedCap : (isTfsa ? (cashBalance > 0 ? cashBalance : 46000) : 1000000))
                : 0;

            entries.forEach(([tkRaw, wRaw]) => {
                const tk = String(tkRaw).trim().toUpperCase();
                const w = (parseFloat(wRaw) || 0) / sumW;
                const etf = etfUniverse.find(e => String(e.ticker || "").toUpperCase() === tk) || {};
                const curPrice = etf.price || (etf.history?.length ? etf.history[etf.history.length - 1] : 100);
                const bookCost = simBase * w;
                const annPct = resolveEtfAnnReturnPct(etf, tk);
                const gainMult = Math.max(0.15, 1 + (annPct / 100));
                const marketValue = bookCost * gainMult;
                const units = curPrice > 0 ? (marketValue / curPrice) : 0;
                const avgPrice = curPrice / gainMult;
                const pnl = marketValue - bookCost;
                const returnPct = bookCost > 0 ? (pnl / bookCost) * 100 : 0;
                holdings.push({
                    ticker: tk,
                    name: (etf.name || tk).replace(/\s*\(\s*\)\s*$/, ""),
                    assetClass: etf.assetClass || "SA Equity",
                    issuer: etf.issuer || "JSE",
                    units,
                    avgPrice,
                    curPrice,
                    bookCost,
                    marketValue,
                    pnl,
                    returnPct,
                    realisedPnl: 0,
                    tradeCount: 0
                });
            });
        }
    }

    const totalMarketValue = holdings.reduce((s, h) => s + h.marketValue, 0);
    const totalBookCost = holdings.reduce((s, h) => s + h.bookCost, 0);
    const totalUnrealisedPnl = totalMarketValue - totalBookCost;
    const totalCapitalReturnPct = totalBookCost > 0 ? (totalUnrealisedPnl / totalBookCost) * 100 : 0;

    // Exact Dividends Paid Out on Payment Date (Units held on Payment Date × Declared Rate)
    const dividendRows = [];
    const divPaidByTickerGross = {};
    const divPaidByTickerNet = {};
    const divUpcomingByTickerNet = {};

    let totalDivPaidGross = 0;
    let totalDivPaidDwt = 0;
    let totalDivPaidNet = 0;
    let totalDivUpcomingGross = 0;
    let totalDivUpcomingNet = 0;

    registeredDivs.forEach(div => {
        const tk = String(div.ticker || "").toUpperCase();
        const payDate = div.payment_date;
        const rateZar = (parseFloat(div.rate_cents) || 0) / 100;
        if (!payDate || rateZar <= 0) return;

        const isPaid = payDate <= todayIso;
        const held = holdings.find(h => h.ticker === tk);
        const unitsOnPayDate = isPaid
            ? (portTxs.length > 0 ? getUnitsHeldOnPaymentDate(tk, payDate, portTxs, 0) : (held ? held.units : 0))
            : (held ? held.units : 0);

        if (unitsOnPayDate <= 0.0001) return;

        const grossZar = unitsOnPayDate * rateZar;
        const dwtZar = grossZar * dwtRate;
        const netZar = grossZar - dwtZar;

        if (isPaid) {
            totalDivPaidGross += grossZar;
            totalDivPaidDwt += dwtZar;
            totalDivPaidNet += netZar;
            divPaidByTickerGross[tk] = (divPaidByTickerGross[tk] || 0) + grossZar;
            divPaidByTickerNet[tk] = (divPaidByTickerNet[tk] || 0) + netZar;
        } else {
            totalDivUpcomingGross += grossZar;
            totalDivUpcomingNet += netZar;
            divUpcomingByTickerNet[tk] = (divUpcomingByTickerNet[tk] || 0) + netZar;
        }

        dividendRows.push({
            dividendId: div.dividend_id || `div_${tk}_${payDate}`,
            ticker: tk,
            name: held?.name || div.company_name || tk,
            type: div.dividend_type || "Distribution",
            ldt: div.last_day_to_trade || "-",
            payDate,
            unitsOnPayDate,
            rateCents: parseFloat(div.rate_cents) || 0,
            rateZar,
            grossZar,
            dwtZar,
            netZar,
            isPaid
        });
    });

    // Include any manual cash-ledger dividends
    if (manualCashDivs > 0) {
        totalDivPaidGross += manualCashDivs;
        totalDivPaidNet += manualCashDivs;
    }

    dividendRows.sort((a, b) => String(b.payDate).localeCompare(String(a.payDate)));

    // Enrich holdings with weights, dividends paid, and total return
    holdings.forEach(h => {
        h.weight = totalMarketValue > 0 ? (h.marketValue / totalMarketValue) * 100 : 0;
        h.divPaidGross = divPaidByTickerGross[h.ticker] || 0;
        h.divPaidNet = divPaidByTickerNet[h.ticker] || 0;
        h.divUpcomingNet = divUpcomingByTickerNet[h.ticker] || 0;
        h.totalReturnZar = h.pnl + h.realisedPnl + h.divPaidNet;
        h.totalReturnPct = h.bookCost > 0 ? (h.totalReturnZar / h.bookCost) * 100 : 0;
    });

    const totalWealthGainZar = totalUnrealisedPnl + totalRealisedPnl + totalDivPaidNet;
    const totalWealthGainPct = totalBookCost > 0 ? (totalWealthGainZar / totalBookCost) * 100 : 0;

    return {
        pid,
        portfolioName,
        isTfsa,
        dwtRate,
        dataBasis,
        savedList,
        holdings,
        dividendRows,
        cashBalance,
        totalBookCost,
        totalMarketValue,
        totalNav: totalMarketValue + cashBalance,
        totalUnrealisedPnl,
        totalCapitalReturnPct,
        totalRealisedPnl,
        totalDivPaidGross,
        totalDivPaidDwt,
        totalDivPaidNet,
        totalDivUpcomingGross,
        totalDivUpcomingNet,
        totalWealthGainZar,
        totalWealthGainPct
    };
}

function buildPortfolioDropdownHtml(savedList, selectedPid) {
    const sel = String(selectedPid || "");
    const tfsaSaved = savedList.filter(p => isTfsaPortfolioObj(p));
    const stdSaved = savedList.filter(p => !isTfsaPortfolioObj(p));
    const hasGenericTfsa = tfsaSaved.some(p => String(p.portfolio_id || p.id).toLowerCase() === "tfsa");

    const tfsaOpts = [];
    if (!hasGenericTfsa) {
        tfsaOpts.push(`<option value="tfsa" ${sel === "tfsa" ? "selected" : ""}>🛡️ My TFSA Portfolio (0% DWT · R46k Cap)</option>`);
    }
    tfsaSaved.forEach(p => {
        const id = String(p.portfolio_id || p.id);
        const nm = escapeHtml(p.portfolio_name || p.name || "TFSA Portfolio");
        const cnt = Math.max(Object.keys(p.allocations || {}).length, Array.isArray(p.holdings) ? p.holdings.length : 0);
        tfsaOpts.push(`<option value="${escapeHtml(id)}" ${sel === id ? "selected" : ""}>🛡️ ${nm} [TFSA${cnt > 0 ? ` · ${cnt} ETFs` : ""}]</option>`);
    });

    const stdOpts = stdSaved.map(p => {
        const id = String(p.portfolio_id || p.id);
        const nm = escapeHtml(p.portfolio_name || p.name || "Saved Portfolio");
        const cnt = Math.max(Object.keys(p.allocations || {}).length, Array.isArray(p.holdings) ? p.holdings.length : 0);
        return `<option value="${escapeHtml(id)}" ${sel === id ? "selected" : ""}>💼 ${nm} (Standard${cnt > 0 ? ` · ${cnt} ETFs` : ""})</option>`;
    });

    return `
        <option value="all" ${sel === "all" ? "selected" : ""}>📊 All Portfolios (Combined Sum)</option>
        <option value="ledger" ${sel === "ledger" ? "selected" : ""}>📒 My Active Ledger (Personal Trades)</option>
        ${stdOpts.length > 0 ? `<optgroup label="💼 My Saved Portfolios (Standard)">${stdOpts.join("")}</optgroup>` : ""}
        <optgroup label="🛡️ TFSA — Tax-Free Accounts (0% DWT)">${tfsaOpts.join("")}</optgroup>
        <optgroup label="🏛️ Model & Builder Portfolios">
            <option value="custom" ${sel === "custom" ? "selected" : ""}>Custom Builder Portfolio</option>
            <option value="aggressive" ${sel === "aggressive" ? "selected" : ""}>Aggressive Portfolio</option>
            <option value="growth" ${sel === "growth" ? "selected" : ""}>Growth Portfolio</option>
            <option value="stable" ${sel === "stable" ? "selected" : ""}>Stable Portfolio</option>
            <option value="income" ${sel === "income" ? "selected" : ""}>Income Portfolio</option>
            <option value="ai" ${sel === "ai" ? "selected" : ""}>AI Architect Portfolio</option>
        </optgroup>
    `;
}

function renderHoldingsPieChart(snap) {
    const canvas = document.getElementById("pnl-holdings-pie-canvas");
    if (!canvas || typeof Chart === "undefined") return;

    if (pnlPieChartInstance) {
        pnlPieChartInstance.destroy();
        pnlPieChartInstance = null;
    }

    let slices = [];
    if (pnlChartGroupBy === "assetClass") {
        const map = {};
        snap.holdings.forEach(h => {
            const k = h.assetClass || "Other";
            if (!map[k]) map[k] = { label: k, value: 0, pnl: 0, bookCost: 0 };
            map[k].value += h.marketValue;
            map[k].pnl += h.pnl;
            map[k].bookCost += h.bookCost;
        });
        slices = Object.values(map).sort((a, b) => b.value - a.value);
    } else {
        slices = [...snap.holdings]
            .sort((a, b) => b.marketValue - a.marketValue)
            .map(h => ({
                label: h.ticker,
                sublabel: h.name,
                value: h.marketValue,
                pnl: h.pnl,
                bookCost: h.bookCost,
                returnPct: h.returnPct
            }));
    }

    if (slices.length === 0) return;
    const totalVal = slices.reduce((s, x) => s + x.value, 0) || 1;
    const isLight = document.documentElement.getAttribute("data-theme") === "light";

    pnlPieChartInstance = new Chart(canvas.getContext("2d"), {
        type: pnlChartType,
        data: {
            labels: slices.map(s => s.label),
            datasets: [{
                data: slices.map(s => Number(s.value.toFixed(2))),
                backgroundColor: slices.map((_, i) => PIE_PALETTE[i % PIE_PALETTE.length]),
                borderColor: isLight ? "#ffffff" : "#0b1222",
                borderWidth: 2,
                hoverOffset: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: pnlChartType === "doughnut" ? "58%" : "0%",
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: isLight ? "rgba(15, 23, 42, 0.94)" : "rgba(7, 12, 24, 0.96)",
                    titleColor: "#f8fafc",
                    bodyColor: "#cbd5e1",
                    borderColor: "rgba(212, 168, 75, 0.35)",
                    borderWidth: 1,
                    padding: 10,
                    callbacks: {
                        label: (ctx) => {
                            const s = slices[ctx.dataIndex];
                            const pct = ((s.value / totalVal) * 100).toFixed(1);
                            const retPct = s.bookCost > 0 ? ((s.pnl / s.bookCost) * 100) : 0;
                            const sign = s.pnl >= 0 ? "+" : "";
                            return [
                                ` ${s.label}${s.sublabel ? ` — ${s.sublabel}` : ""}`,
                                ` Value: ${formatZar(s.value)} (${pct}%)`,
                                ` Gain/Loss: ${sign}${formatZar(s.pnl)} (${sign}${retPct.toFixed(2)}%)`
                            ];
                        }
                    }
                }
            }
        }
    });
}

function exportPortfolioPnlCsv(snap) {
    const lines = [
        `"PORTFOLIO GAINS, LOSSES, HOLDINGS & DIVIDENDS REPORT"`,
        `"Portfolio","${snap.portfolioName.replace(/"/g, '""')}"`,
        `"Account Type","${snap.isTfsa ? 'TFSA (0% DWT)' : 'Standard (20% DWT)'}"`,
        `"Invested Cost Basis","${snap.totalBookCost.toFixed(2)}"`,
        `"Current Market Value","${snap.totalMarketValue.toFixed(2)}"`,
        `"Capital Gain / Loss","${snap.totalUnrealisedPnl.toFixed(2)}"`,
        `"Dividends Paid Out (Net)","${snap.totalDivPaidNet.toFixed(2)}"`,
        `"Total Wealth Gain / Loss","${snap.totalWealthGainZar.toFixed(2)}"`,
        "",
        `"HOLDINGS BREAKDOWN"`,
        `"Ticker","Fund Name","Asset Class","Units","Avg Cost","Live Price","Cost Basis","Market Value","Weight %","Gain/Loss (ZAR)","Gain/Loss %","Dividends Paid (Net)","Total Return (ZAR)"`
    ];
    snap.holdings.forEach(h => {
        lines.push(`"${h.ticker}","${h.name.replace(/"/g, '""')}","${h.assetClass}",${h.units.toFixed(4)},${h.avgPrice.toFixed(2)},${h.curPrice.toFixed(2)},${h.bookCost.toFixed(2)},${h.marketValue.toFixed(2)},${h.weight.toFixed(2)},${h.pnl.toFixed(2)},${h.returnPct.toFixed(2)},${h.divPaidNet.toFixed(2)},${h.totalReturnZar.toFixed(2)}`);
    });
    lines.push("", `"DIVIDENDS PAID OUT & DECLARED"`, `"Ticker","Type","Payment Date","Units on Pay Date","Declared Rate (ZAR)","Gross Payout","DWT Tax","Net Payout","Status"`);
    snap.dividendRows.forEach(d => {
        lines.push(`"${d.ticker}","${d.type}","${d.payDate}",${d.unitsOnPayDate.toFixed(4)},${d.rateZar.toFixed(4)},${d.grossZar.toFixed(2)},${d.dwtZar.toFixed(2)},${d.netZar.toFixed(2)},"${d.isPaid ? 'Paid' : 'Upcoming'}"`);
    });
    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `portfolio_pnl_${snap.portfolioName.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}

export function setPortfolioPnlSelection(pid, syncGlobal = true) {
    if (!pid) return;
    pnlSelectedPortfolioId = String(pid);
    if (syncGlobal) {
        const savedList = getAllSavedPortfolios();
        const match = savedList.find(p => String(p.portfolio_id || p.id) === pnlSelectedPortfolioId);
        if (match) {
            _syncingGlobalFromPnl = true;
            try {
                if (!Array.isArray(state.userPortfolios) || !state.userPortfolios.some(p => String(p.portfolio_id || p.id) === String(match.portfolio_id || match.id))) {
                    state.userPortfolios = [...(state.userPortfolios || []), match];
                }
                setActiveUserPortfolio(match.portfolio_id || match.id);
                state._selectedUnifiedPortfolioKey = match.source === "clientbook"
                    ? `clientbook:${match.portfolio_id || match.id}`
                    : `user:${match.portfolio_id || match.id}`;
                if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();
                try { renderUnifiedContextBar(); } catch (_) {}
            } finally {
                _syncingGlobalFromPnl = false;
            }
        }
    }
    renderPortfolioPnlView();
}

export function renderPortfolioPnlView() {
    const container = document.getElementById("portfolio-pnl-panel");
    if (!container) return;

    const chartAside = document.querySelector(".dashboard-chart-aside");
    if (chartAside) chartAside.classList.add("hide");

    // Ensure dividend registry & tracker ledger are loaded & sanitized even if user opens /pnl.html directly
    if ((!Array.isArray(window.dividendRegistry) || window.dividendRegistry.length === 0 || !window._pnlDividendsSanitized) && typeof window.loadDividendRegistryLocal === "function") {
        window._pnlDividendsSanitized = true;
        try { window.loadDividendRegistryLocal(); } catch (_) {}
    }
    if ((!Array.isArray(window.trackerTransactions) || window.trackerTransactions.length === 0) && typeof window.loadTrackerDataLocal === "function") {
        try { window.loadTrackerDataLocal(); } catch (_) {}
    }
    if (!_pnlCloudBootstrapped && typeof window.loadTrackerData === "function") {
        _pnlCloudBootstrapped = true;
        Promise.resolve().then(() => window.loadTrackerData()).then(() => {
            const p = document.getElementById("portfolio-pnl-panel");
            if (p && !p.classList.contains("hide")) renderPortfolioPnlView();
        }).catch(() => {});
    }

    const savedList = getAllSavedPortfolios();
    if (!pnlSelectedPortfolioId) {
        const globalPid = state?.activePortfolioId || (state?.activeUserPortfolio && (state.activeUserPortfolio.portfolio_id || state.activeUserPortfolio.id));
        if (globalPid && (savedList.some(p => String(p.portfolio_id || p.id) === String(globalPid)) || ["all", "ledger", "tfsa", "custom", "aggressive", "growth", "stable", "income", "ai"].includes(String(globalPid).toLowerCase()))) {
            pnlSelectedPortfolioId = String(globalPid);
        } else if (savedList.length > 0) {
            pnlSelectedPortfolioId = String(savedList[0].portfolio_id || savedList[0].id);
        } else {
            pnlSelectedPortfolioId = "all";
        }
    }

    const snap = computePortfolioPnlSnapshot(pnlSelectedPortfolioId);

    const sortedHoldings = [...snap.holdings].sort((a, b) => {
        const va = a[pnlSortCol];
        const vb = b[pnlSortCol];
        if (typeof va === "string") return pnlSortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
        return pnlSortAsc ? ((va || 0) - (vb || 0)) : ((vb || 0) - (va || 0));
    });

    const maxAbsPnl = Math.max(1, ...snap.holdings.map(h => Math.abs(h.pnl)));
    const winner = snap.holdings.length > 0 ? [...snap.holdings].sort((a, b) => b.pnl - a.pnl)[0] : null;
    const drag = snap.holdings.length > 0 ? [...snap.holdings].sort((a, b) => a.pnl - b.pnl)[0] : null;

    const filteredDivs = snap.dividendRows.filter(d => {
        if (pnlDivFilter === "paid") return d.isPaid;
        if (pnlDivFilter === "upcoming") return !d.isPaid;
        return true;
    });
    const paidDivCount = snap.dividendRows.filter(d => d.isPaid).length;
    const upcomingDivCount = snap.dividendRows.filter(d => !d.isPaid).length;

    // Dividends paid by ETF summary bars
    const divByEtfMap = {};
    snap.dividendRows.filter(d => d.isPaid).forEach(d => {
        divByEtfMap[d.ticker] = (divByEtfMap[d.ticker] || 0) + d.netZar;
    });
    const divByEtfList = Object.entries(divByEtfMap).sort((a, b) => b[1] - a[1]);
    const maxEtfDiv = divByEtfList.length > 0 ? divByEtfList[0][1] : 1;

    // Pie legend slices
    let legendSlices = [];
    if (pnlChartGroupBy === "assetClass") {
        const map = {};
        snap.holdings.forEach(h => {
            const k = h.assetClass || "Other";
            if (!map[k]) map[k] = { label: k, sub: "", value: 0, pnl: 0, bookCost: 0 };
            map[k].value += h.marketValue;
            map[k].pnl += h.pnl;
            map[k].bookCost += h.bookCost;
        });
        legendSlices = Object.values(map).sort((a, b) => b.value - a.value).map(s => ({
            ...s,
            weight: snap.totalMarketValue > 0 ? (s.value / snap.totalMarketValue) * 100 : 0,
            returnPct: s.bookCost > 0 ? (s.pnl / s.bookCost) * 100 : 0
        }));
    } else {
        legendSlices = [...snap.holdings].sort((a, b) => b.marketValue - a.marketValue).map(h => ({
            label: h.ticker,
            sub: h.name,
            value: h.marketValue,
            weight: h.weight,
            pnl: h.pnl,
            returnPct: h.returnPct
        }));
    }

    const sortArrow = (col) => pnlSortCol === col ? (pnlSortAsc ? " ▲" : " ▼") : " ⇅";

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px; width: 100%; box-sizing: border-box;">
            <!-- Header & Portfolio Selector Dropdown -->
            <div class="glass-box" style="padding: 16px 20px; border-radius: 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; border: 1px solid ${snap.isTfsa ? 'rgba(46, 194, 130,0.4)' : 'var(--border-color)'};">
                <div style="display: flex; align-items: center; gap: 12px;">
                    <div style="width: 40px; height: 40px; border-radius: 10px; background: ${snap.isTfsa ? 'rgba(46, 194, 130,0.14)' : 'rgba(212, 168, 75,0.12)'}; border: 1px solid ${snap.isTfsa ? 'rgba(46, 194, 130,0.35)' : 'rgba(212, 168, 75,0.3)'}; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i data-lucide="pie-chart" style="width: 20px; height: 20px; color: ${snap.isTfsa ? '#2ec282' : 'var(--accent)'};"></i>
                    </div>
                    <div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <h2 style="margin: 0; font-size: 16px; font-weight: 800; color: var(--text-primary);">Portfolio Gains &amp; Losses, Holdings Pie &amp; Dividends</h2>
                            <span style="font-size: 9.5px; font-weight: 800; padding: 2px 8px; border-radius: 999px; background: ${snap.isTfsa ? 'rgba(46, 194, 130,0.16)' : 'rgba(212, 168, 75,0.12)'}; color: ${snap.isTfsa ? '#2ec282' : 'var(--accent)'}; border: 1px solid ${snap.isTfsa ? 'rgba(46, 194, 130,0.35)' : 'rgba(212, 168, 75,0.3)'};">
                                ${snap.isTfsa ? '🛡️ TFSA · 0% DWT' : '💼 Standard · 20% DWT'} &middot; ${snap.dataBasis}
                            </span>
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                            Viewing <strong style="color: var(--text-primary);">${escapeHtml(snap.portfolioName)}</strong> — ${snap.holdings.length} holding${snap.holdings.length === 1 ? '' : 's'}, live valuation &amp; payment-date dividends
                        </div>
                    </div>
                </div>

                <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                    ${renderHoldingsRefreshBarHtml({ idPrefix: "pnl", scope: "all", portfolioId: snap.pid, tickers: snap.holdings.map(h => h.ticker) })}
                    <button type="button" id="pnl-portfolio-switcher-pill" class="pcs-quick-pill active" onclick="window.openPortfolioSwitcherModal && window.openPortfolioSwitcherModal('all')" title="Click or press Alt+P to switch active client or portfolio" style="padding: 6px 12px; font-size: 11.5px;">
                        <span class="pcs-qp-dot" style="background: ${snap.isTfsa ? '#2ec282' : 'var(--accent)'};"></span>
                        <span>${escapeHtml(snap.portfolioName)}</span>
                        <span style="opacity:0.75; font-size:10px; margin-left:4px;">Switch Alt+P</span>
                    </button>
                    <button type="button" id="btn-pnl-export-csv" class="action-btn" style="background: rgba(46, 194, 130,0.14); border: 1px solid rgba(46, 194, 130,0.38); color: #2ec282; font-size: 11px; font-weight: 700; padding: 7px 12px; border-radius: 7px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="download" style="width: 13px; height: 13px;"></i> Export CSV
                    </button>
                </div>
            </div>

            <!-- Instant 1-Click Portfolio Quick-Select Ribbon -->
            ${buildPortfolioQuickStripHtml({
                wrapperFilter: "all",
                activePortfolioId: snap.pid,
                stripId: "pnl-quick-portfolio-strip"
            })}

            <!-- 6-Card Executive Gains, Losses & Dividends KPI Strip -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px;">
                <div class="glass-box" style="padding: 12px 14px; border-radius: 10px; border-left: 3px solid #38bdf8;">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Invested Cost Basis</div>
                    <div style="font-size: 17px; font-weight: 800; color: var(--text-primary); font-family: monospace; margin-top: 4px;">${formatZar(snap.totalBookCost)}</div>
                    <div style="font-size: 10px; color: var(--text-secondary); margin-top: 2px;">Across ${snap.holdings.length} ETF position${snap.holdings.length === 1 ? '' : 's'}</div>
                </div>

                <div class="glass-box" style="padding: 12px 14px; border-radius: 10px; border-left: 3px solid var(--accent);">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Current Market Value</div>
                    <div style="font-size: 17px; font-weight: 800; color: var(--accent); font-family: monospace; margin-top: 4px;">${formatZar(snap.totalMarketValue)}</div>
                    <div style="font-size: 10px; color: var(--text-secondary); margin-top: 2px;">+ Cash ${formatZar(snap.cashBalance)} &rarr; NAV <strong>${formatZar(snap.totalNav)}</strong></div>
                </div>

                <div class="glass-box" style="padding: 12px 14px; border-radius: 10px; border-left: 3px solid ${snap.totalUnrealisedPnl >= 0 ? '#2ec282' : '#e55661'};">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Unrealised Gain / Loss</div>
                    <div style="font-size: 17px; font-weight: 800; color: ${snap.totalUnrealisedPnl >= 0 ? '#2ec282' : '#e55661'}; font-family: monospace; margin-top: 4px;">
                        ${snap.totalUnrealisedPnl >= 0 ? '+' : ''}${formatZar(snap.totalUnrealisedPnl)}
                    </div>
                    <div style="font-size: 10px; color: ${snap.totalCapitalReturnPct >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700; margin-top: 2px;">
                        ${snap.totalCapitalReturnPct >= 0 ? '▲ +' : '▼ '}${snap.totalCapitalReturnPct.toFixed(2)}% capital return
                    </div>
                </div>

                <div class="glass-box" style="padding: 12px 14px; border-radius: 10px; border-left: 3px solid var(--purple, #6FA39B);">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Dividends Paid Out</div>
                    <div style="font-size: 17px; font-weight: 800; color: var(--purple, #6FA39B); font-family: monospace; margin-top: 4px;">+${formatZar(snap.totalDivPaidNet)}</div>
                    <div style="font-size: 10px; color: var(--text-secondary); margin-top: 2px;">
                        ${snap.isTfsa ? `0% DWT (Tax-Free) · ${paidDivCount} paid` : `Gross ${formatZar(snap.totalDivPaidGross)} (-20% DWT)`}
                    </div>
                </div>

                <div class="glass-box" style="padding: 12px 14px; border-radius: 10px; border-left: 3px solid ${snap.totalWealthGainZar >= 0 ? '#2ec282' : '#e55661'};">
                    <div style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Total Gain / Loss (Incl. Divs)</div>
                    <div style="font-size: 17px; font-weight: 800; color: ${snap.totalWealthGainZar >= 0 ? '#2ec282' : '#e55661'}; font-family: monospace; margin-top: 4px;">
                        ${snap.totalWealthGainZar >= 0 ? '+' : ''}${formatZar(snap.totalWealthGainZar)}
                    </div>
                    <div style="font-size: 10px; color: ${snap.totalWealthGainPct >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700; margin-top: 2px;">
                        ${snap.totalWealthGainPct >= 0 ? '▲ +' : '▼ '}${snap.totalWealthGainPct.toFixed(2)}% total return${snap.totalRealisedPnl !== 0 ? ` · Realised ${formatZar(snap.totalRealisedPnl)}` : ''}
                    </div>
                </div>
            </div>

            <!-- Main Row: Interactive Holdings Pie Chart (Left) + Winners/Losers & Dividend Income Bars (Right) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 460px), 1fr)); gap: 16px; align-items: stretch;">
                <!-- Holdings Pie Chart Card -->
                <div class="glass-box" style="padding: 18px; border-radius: 12px; display: flex; flex-direction: column; gap: 14px; min-width: 0; overflow: hidden;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                        <div>
                            <h3 style="margin: 0; font-size: 13.5px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="pie-chart" style="width: 15px; height: 15px; color: var(--accent);"></i>
                                Holdings Allocation Chart
                            </h3>
                            <span style="font-size: 10.5px; color: var(--text-muted);">Hover any slice to view value, weight &amp; gain/loss</span>
                        </div>
                        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                            <div style="display: inline-flex; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 6px; padding: 2px;">
                                <button type="button" class="pnl-chart-group-btn" data-group="etf" style="padding: 3px 9px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; cursor: pointer; background: ${pnlChartGroupBy === 'etf' ? 'var(--accent)' : 'transparent'}; color: ${pnlChartGroupBy === 'etf' ? '#000' : 'var(--text-secondary)'};">Holdings</button>
                                <button type="button" class="pnl-chart-group-btn" data-group="assetClass" style="padding: 3px 9px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; cursor: pointer; background: ${pnlChartGroupBy === 'assetClass' ? 'var(--accent)' : 'transparent'}; color: ${pnlChartGroupBy === 'assetClass' ? '#000' : 'var(--text-secondary)'};">Asset Class</button>
                            </div>
                            <div style="display: inline-flex; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 6px; padding: 2px;">
                                <button type="button" class="pnl-chart-type-btn" data-ctype="pie" style="padding: 3px 9px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; cursor: pointer; background: ${pnlChartType === 'pie' ? 'var(--purple, #6FA39B)' : 'transparent'}; color: ${pnlChartType === 'pie' ? '#080D0B' : 'var(--text-secondary)'};">Pie</button>
                                <button type="button" class="pnl-chart-type-btn" data-ctype="doughnut" style="padding: 3px 9px; font-size: 10px; font-weight: 700; border: none; border-radius: 4px; cursor: pointer; background: ${pnlChartType === 'doughnut' ? 'var(--purple, #6FA39B)' : 'transparent'}; color: ${pnlChartType === 'doughnut' ? '#080D0B' : 'var(--text-secondary)'};">Doughnut</button>
                            </div>
                        </div>
                    </div>

                    ${snap.holdings.length > 0 ? `
                    <div style="display: flex; flex-wrap: wrap; gap: 18px; align-items: center; flex: 1; min-width: 0;">
                        <div style="position: relative; flex: 0 0 215px; width: 215px; height: 215px; margin: 0 auto;">
                            <canvas id="pnl-holdings-pie-canvas"></canvas>
                        </div>
                        <div style="flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 8px; max-height: 270px; overflow-y: auto; padding-right: 4px;">
                            ${legendSlices.map((s, idx) => `
                                <div title="${escapeHtml(s.sub ? `${s.label} — ${s.sub}` : s.label)}" style="display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; background: rgba(0,0,0,0.24); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; min-width: 0;">
                                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0;">
                                        <div style="display: flex; align-items: center; gap: 7px; min-width: 0; overflow: hidden;">
                                            <span style="width: 10px; height: 10px; border-radius: 3px; background: ${PIE_PALETTE[idx % PIE_PALETTE.length]}; flex-shrink: 0;"></span>
                                            <strong style="color: var(--text-primary); font-family: monospace; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(s.label)}</strong>
                                        </div>
                                        <span style="font-family: monospace; font-size: 12px; font-weight: 800; color: var(--accent); flex-shrink: 0;">${s.weight.toFixed(1)}%</span>
                                    </div>
                                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-left: 17px; font-family: monospace; font-size: 11px;">
                                        <span style="color: var(--text-secondary); white-space: nowrap;">${formatZar(s.value)}</span>
                                        <span style="font-weight: 700; color: ${s.pnl >= 0 ? '#2ec282' : '#e55661'}; white-space: nowrap;">${s.pnl >= 0 ? '+' : ''}${s.returnPct.toFixed(1)}%</span>
                                    </div>
                                    ${s.sub ? `<div style="padding-left: 17px; font-size: 10px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(s.sub)}</div>` : ''}
                                </div>
                            `).join("")}
                        </div>
                    </div>
                    ` : `
                    <div style="padding: 40px 20px; text-align: center; color: var(--text-muted); font-size: 12px;">
                        No holdings recorded in <strong>${escapeHtml(snap.portfolioName)}</strong> yet. Log a trade in Portfolio Tracker or select another portfolio above.
                    </div>
                    `}
                </div>

                <!-- Right Card: Gain/Loss Attribution & Dividends Paid by ETF -->
                <div class="glass-box" style="padding: 18px; border-radius: 12px; display: flex; flex-direction: column; gap: 14px;">
                    <div style="border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                        <h3 style="margin: 0; font-size: 13.5px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="trending-up" style="width: 15px; height: 15px; color: #2ec282;"></i>
                            Gain / Loss Attribution &amp; Cash Distributions
                        </h3>
                        <span style="font-size: 10.5px; color: var(--text-muted);">Top contributors, drags, and dividends paid out per holding</span>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
                        <div style="padding: 10px 12px; border-radius: 8px; background: rgba(46, 194, 130,0.07); border: 1px solid rgba(46, 194, 130,0.28);">
                            <div style="font-size: 9.5px; font-weight: 700; color: #2ec282; text-transform: uppercase;">Top Gainer</div>
                            ${winner ? `
                                <div style="font-size: 14px; font-weight: 800; color: var(--text-primary); font-family: monospace; margin-top: 3px;">${escapeHtml(winner.ticker)}</div>
                                <div style="font-size: 11px; font-weight: 700; color: ${winner.pnl >= 0 ? '#2ec282' : '#e55661'}; font-family: monospace;">${winner.pnl >= 0 ? '+' : ''}${formatZar(winner.pnl)} (${winner.returnPct >= 0 ? '+' : ''}${winner.returnPct.toFixed(1)}%)</div>
                            ` : `<div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">—</div>`}
                        </div>
                        <div style="padding: 10px 12px; border-radius: 8px; background: rgba(229, 86, 97,0.07); border: 1px solid rgba(229, 86, 97,0.28);">
                            <div style="font-size: 9.5px; font-weight: 700; color: #e55661; text-transform: uppercase;">Biggest Drag / Lowest</div>
                            ${drag ? `
                                <div style="font-size: 14px; font-weight: 800; color: var(--text-primary); font-family: monospace; margin-top: 3px;">${escapeHtml(drag.ticker)}</div>
                                <div style="font-size: 11px; font-weight: 700; color: ${drag.pnl >= 0 ? '#2ec282' : '#e55661'}; font-family: monospace;">${drag.pnl >= 0 ? '+' : ''}${formatZar(drag.pnl)} (${drag.returnPct >= 0 ? '+' : ''}${drag.returnPct.toFixed(1)}%)</div>
                            ` : `<div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">—</div>`}
                        </div>
                    </div>

                    <div style="flex: 1; display: flex; flex-direction: column; gap: 8px;">
                        <div style="font-size: 10.5px; font-weight: 800; color: var(--purple, #6FA39B); text-transform: uppercase; display: flex; justify-content: space-between;">
                            <span>Dividends Paid Out by ETF (${snap.isTfsa ? '0% DWT' : 'Net of 20% DWT'})</span>
                            <span>Total: +${formatZar(snap.totalDivPaidNet)}</span>
                        </div>
                        ${divByEtfList.length > 0 ? divByEtfList.map(([tk, amt]) => {
                            const barPct = Math.max(6, Math.round((amt / maxEtfDiv) * 100));
                            return `
                                <div style="display: flex; flex-direction: column; gap: 3px;">
                                    <div style="display: flex; justify-content: space-between; font-size: 11px; font-family: monospace;">
                                        <strong style="color: var(--text-primary);">${escapeHtml(tk)}</strong>
                                        <span style="color: #2ec282; font-weight: 700;">+${formatZar(amt)}</span>
                                    </div>
                                    <div style="height: 6px; border-radius: 3px; background: rgba(255,255,255,0.07); overflow: hidden;">
                                        <div style="height: 100%; width: ${barPct}%; background: linear-gradient(90deg, #d4a84b, #2ec282); border-radius: 3px;"></div>
                                    </div>
                                </div>
                            `;
                        }).join("") : `
                            <div style="padding: 14px; border-radius: 8px; background: rgba(0,0,0,0.18); border: 1px dashed var(--border-color); font-size: 11px; color: var(--text-muted); text-align: center;">
                                No paid distributions recorded yet for the holdings in <strong>${escapeHtml(snap.portfolioName)}</strong>.
                                ${snap.totalDivUpcomingNet > 0 ? `<div style="color: #f59e0b; margin-top: 4px;">Upcoming declared payout: <strong>+${formatZar(snap.totalDivUpcomingNet)}</strong></div>` : ''}
                            </div>
                        `}
                    </div>
                </div>
            </div>

            <!-- Detailed Portfolio Gains & Losses Table -->
            <div class="glass-box" style="padding: 18px; border-radius: 12px; overflow-x: auto;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
                    <h3 style="margin: 0; font-size: 13.5px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="bar-chart-3" style="width: 15px; height: 15px; color: var(--accent);"></i>
                        Detailed Holding Gains &amp; Losses (${snap.holdings.length} Holdings)
                    </h3>
                    <span style="font-size: 10.5px; color: var(--text-muted);">Click any column header to sort</span>
                </div>
                <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); background: rgba(0,0,0,0.22); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th class="pnl-sort-th" data-col="ticker" style="padding: 9px 8px; cursor: pointer;">ETF Holding${sortArrow("ticker")}</th>
                            <th class="pnl-sort-th" data-col="units" style="padding: 9px 8px; text-align: right; cursor: pointer;">Units${sortArrow("units")}</th>
                            <th style="padding: 9px 8px; text-align: right;">Avg Cost / Live</th>
                            <th class="pnl-sort-th" data-col="bookCost" style="padding: 9px 8px; text-align: right; cursor: pointer;">Cost Basis${sortArrow("bookCost")}</th>
                            <th class="pnl-sort-th" data-col="marketValue" style="padding: 9px 8px; text-align: right; cursor: pointer;">Market Value${sortArrow("marketValue")}</th>
                            <th class="pnl-sort-th" data-col="pnl" style="padding: 9px 8px; text-align: right; cursor: pointer;">Gain / Loss (R &amp; %)${sortArrow("pnl")}</th>
                            <th class="pnl-sort-th" data-col="divPaidNet" style="padding: 9px 8px; text-align: right; cursor: pointer;">Dividends Paid${sortArrow("divPaidNet")}</th>
                            <th class="pnl-sort-th" data-col="totalReturnZar" style="padding: 9px 8px; text-align: right; cursor: pointer;">Total Return${sortArrow("totalReturnZar")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${sortedHoldings.length > 0 ? sortedHoldings.map(h => {
                            const barW = Math.max(4, Math.min(100, Math.round((Math.abs(h.pnl) / maxAbsPnl) * 100)));
                            const pnlColor = h.pnl >= 0 ? "#2ec282" : "#e55661";
                            const totColor = h.totalReturnZar >= 0 ? "#2ec282" : "#e55661";
                            return `
                                <tr style="border-bottom: 1px solid rgba(255,255,255,0.05);">
                                    <td style="padding: 9px 8px;">
                                        <div style="display: flex; align-items: center; gap: 6px;">
                                            <strong style="font-family: monospace; color: var(--accent);">${escapeHtml(h.ticker)}</strong>
                                            <span style="font-size: 9px; padding: 1px 5px; border-radius: 4px; background: rgba(255,255,255,0.05); color: var(--text-secondary);">${escapeHtml(h.assetClass)}</span>
                                        </div>
                                        <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">${escapeHtml(h.name)}</div>
                                    </td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace; color: var(--text-primary);">${h.units.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace;">
                                        <div style="color: var(--text-primary);">${formatZar(h.curPrice)}</div>
                                        <div style="font-size: 9.5px; color: var(--text-muted);">Avg: ${formatZar(h.avgPrice)}</div>
                                    </td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace; color: var(--text-secondary);">${formatZar(h.bookCost)}</td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace;">
                                        <strong style="color: var(--text-primary);">${formatZar(h.marketValue)}</strong>
                                        <div style="font-size: 9.5px; color: var(--accent);">${h.weight.toFixed(1)}% wt</div>
                                    </td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace; min-width: 150px;">
                                        <strong style="color: ${pnlColor};">${h.pnl >= 0 ? '+' : ''}${formatZar(h.pnl)}</strong>
                                        <span style="font-size: 10px; color: ${pnlColor}; margin-left: 4px;">(${h.returnPct >= 0 ? '+' : ''}${h.returnPct.toFixed(2)}%)</span>
                                        <div style="height: 4px; border-radius: 2px; background: rgba(255,255,255,0.06); margin-top: 4px; overflow: hidden;">
                                            <div style="height: 100%; width: ${barW}%; background: ${pnlColor}; margin-left: ${h.pnl >= 0 ? 'auto' : '0'}; border-radius: 2px;"></div>
                                        </div>
                                    </td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace;">
                                        ${h.divPaidNet > 0 ? `<strong style="color: #e2bc69;">+${formatZar(h.divPaidNet)}</strong>` : `<span style="color: var(--text-muted);">R 0.00</span>`}
                                        ${h.divUpcomingNet > 0 ? `<div style="font-size: 9px; color: #f59e0b;">Next: +${formatZar(h.divUpcomingNet)}</div>` : ''}
                                    </td>
                                    <td style="padding: 9px 8px; text-align: right; font-family: monospace;">
                                        <strong style="color: ${totColor};">${h.totalReturnZar >= 0 ? '+' : ''}${formatZar(h.totalReturnZar)}</strong>
                                        <div style="font-size: 9.5px; color: ${totColor};">${h.totalReturnPct >= 0 ? '+' : ''}${h.totalReturnPct.toFixed(2)}%</div>
                                    </td>
                                </tr>
                            `;
                        }).join("") : `
                            <tr><td colspan="8" style="padding: 24px; text-align: center; color: var(--text-muted);">No holdings in the selected portfolio.</td></tr>
                        `}
                    </tbody>
                    ${sortedHoldings.length > 0 ? `
                    <tfoot style="background: rgba(212, 168, 75,0.06); border-top: 2px solid rgba(212, 168, 75,0.28); font-family: monospace; font-weight: 800;">
                        <tr>
                            <td style="padding: 10px 8px; color: var(--accent);">Σ Total (${snap.holdings.length} Holdings)</td>
                            <td style="padding: 10px 8px; text-align: right; color: var(--text-primary);">${snap.holdings.reduce((s, h) => s + h.units, 0).toLocaleString(undefined, { maximumFractionDigits: 1 })}</td>
                            <td style="padding: 10px 8px; text-align: right; color: var(--text-muted);">—</td>
                            <td style="padding: 10px 8px; text-align: right; color: var(--text-primary);">${formatZar(snap.totalBookCost)}</td>
                            <td style="padding: 10px 8px; text-align: right; color: var(--accent);">${formatZar(snap.totalMarketValue)}</td>
                            <td style="padding: 10px 8px; text-align: right; color: ${snap.totalUnrealisedPnl >= 0 ? '#2ec282' : '#e55661'};">${snap.totalUnrealisedPnl >= 0 ? '+' : ''}${formatZar(snap.totalUnrealisedPnl)} (${snap.totalCapitalReturnPct >= 0 ? '+' : ''}${snap.totalCapitalReturnPct.toFixed(2)}%)</td>
                            <td style="padding: 10px 8px; text-align: right; color: #e2bc69;">+${formatZar(snap.totalDivPaidNet)}</td>
                            <td style="padding: 10px 8px; text-align: right; color: ${snap.totalWealthGainZar >= 0 ? '#2ec282' : '#e55661'};">${snap.totalWealthGainZar >= 0 ? '+' : ''}${formatZar(snap.totalWealthGainZar)} (${snap.totalWealthGainPct >= 0 ? '+' : ''}${snap.totalWealthGainPct.toFixed(2)}%)</td>
                        </tr>
                    </tfoot>
                    ` : ''}
                </table>
            </div>

            <!-- Dividends Paid Out Ledger (Exact Units on Payment Date × Declared Rate) -->
            <div class="glass-box" style="padding: 18px; border-radius: 12px; overflow-x: auto;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 12px;">
                    <div>
                        <h3 style="margin: 0; font-size: 13.5px; font-weight: 800; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="coins" style="width: 15px; height: 15px; color: #e2bc69;"></i>
                            Dividends Paid Out on Payment Date (Units &times; Declared Rate)
                        </h3>
                        <span style="font-size: 10.5px; color: var(--text-muted);">
                            ${snap.isTfsa ? 'TFSA account: 0% South African Dividend Withholding Tax (100% tax-free payout)' : 'Standard account: Gross payout shown alongside 20% SA Dividend Withholding Tax (DWT)'} &middot; <span style="color: var(--accent);">Click any Declared Amount to edit &amp; recalculate paid amounts live</span>
                        </span>
                    </div>
                    <div style="display: inline-flex; gap: 5px; background: rgba(0,0,0,0.28); border: 1px solid var(--border-color); border-radius: 7px; padding: 3px;">
                        ${[
                            { id: "all", label: `All (${snap.dividendRows.length})` },
                            { id: "paid", label: `Paid Out (${paidDivCount})` },
                            { id: "upcoming", label: `Upcoming (${upcomingDivCount})` }
                        ].map(b => `
                            <button type="button" class="pnl-div-filter-btn" data-dfilter="${b.id}" style="padding: 4px 10px; font-size: 10.5px; font-weight: 700; border: none; border-radius: 5px; cursor: pointer; background: ${pnlDivFilter === b.id ? 'var(--accent)' : 'transparent'}; color: ${pnlDivFilter === b.id ? '#000' : 'var(--text-secondary)'};">${b.label}</button>
                        `).join("")}
                    </div>
                </div>

                <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color); background: rgba(0,0,0,0.22); color: var(--text-muted); font-size: 10px; text-transform: uppercase;">
                            <th style="padding: 8px;">ETF</th>
                            <th style="padding: 8px;">Distribution</th>
                            <th style="padding: 8px;">Payment Date</th>
                            <th style="padding: 8px; text-align: right;">Units on Pay Date</th>
                            <th style="padding: 8px; text-align: right;">Declared Amount (Editable)</th>
                            <th style="padding: 8px; text-align: right;">Gross (Units &times; Rate)</th>
                            <th style="padding: 8px; text-align: right;">DWT (${snap.isTfsa ? '0%' : '20%'})</th>
                            <th style="padding: 8px; text-align: right;">Net Paid Out</th>
                            <th style="padding: 8px; text-align: right;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filteredDivs.length > 0 ? filteredDivs.map(d => `
                            <tr class="pnl-div-row" data-div-id="${escapeHtml(d.dividendId)}" data-ticker="${escapeHtml(d.ticker)}" data-pay-date="${escapeHtml(d.payDate)}" data-units="${d.unitsOnPayDate}" data-dwt-rate="${snap.dwtRate}" data-rate-cents="${d.rateCents}" data-is-tfsa="${snap.isTfsa ? '1' : '0'}" style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                <td style="padding: 8px; font-weight: 800; font-family: monospace; color: var(--accent);">${escapeHtml(d.ticker)}</td>
                                <td style="padding: 8px; color: var(--text-secondary);">${escapeHtml(d.type)}</td>
                                <td style="padding: 8px; font-family: monospace; font-weight: 700; color: var(--text-primary);">${escapeHtml(d.payDate)}</td>
                                <td style="padding: 8px; text-align: right; font-family: monospace; color: var(--text-primary);">${d.unitsOnPayDate.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                                <td class="pnl-div-rate-cell" style="padding: 8px; text-align: right; font-family: monospace; color: var(--text-secondary);">
                                    <button type="button" class="pnl-edit-div-btn" title="Click to edit declared dividend amount" style="background: rgba(212, 168, 75,0.07); border: 1px dashed rgba(212, 168, 75,0.35); border-radius: 5px; padding: 3px 7px; color: var(--text-primary); font-family: monospace; font-size: 11px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                                        <span>${formatDivRate(d.rateZar)}</span>
                                        <span style="color: var(--accent); font-size: 10px;">✎</span>
                                    </button>
                                </td>
                                <td class="pnl-div-gross-cell" style="padding: 8px; text-align: right; font-family: monospace; font-weight: 700; color: var(--text-primary);">${formatZar(d.grossZar)}</td>
                                <td class="pnl-div-dwt-cell" style="padding: 8px; text-align: right; font-family: monospace; color: ${snap.isTfsa ? '#2ec282' : '#e55661'};">${snap.isTfsa ? 'R 0.00 (Exempt)' : `-${formatZar(d.dwtZar)}`}</td>
                                <td class="pnl-div-net-cell" style="padding: 8px; text-align: right; font-family: monospace; font-weight: 800; color: ${d.isPaid ? '#2ec282' : '#f59e0b'};">+${formatZar(d.netZar)}</td>
                                <td style="padding: 8px; text-align: right;">
                                    <span style="font-size: 9.5px; font-weight: 800; padding: 2px 7px; border-radius: 4px; ${d.isPaid ? 'background: rgba(46, 194, 130,0.16); color: #2ec282; border: 1px solid rgba(46, 194, 130,0.35);' : 'background: rgba(245,158,11,0.16); color: #f59e0b; border: 1px solid rgba(245,158,11,0.35);'}">${d.isPaid ? 'Paid Out' : 'Upcoming'}</span>
                                </td>
                            </tr>
                        `).join("") : `
                            <tr><td colspan="9" style="padding: 24px; text-align: center; color: var(--text-muted);">No declared dividend payouts match this filter for <strong>${escapeHtml(snap.portfolioName)}</strong>.</td></tr>
                        `}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // Bind interactive controls
    const selectEl = container.querySelector("#pnl-portfolio-select");
    if (selectEl) {
        selectEl.addEventListener("change", (e) => {
            setPortfolioPnlSelection(e.target.value, true);
        });
    }
    const pnlQuickStrip = container.querySelector("#pnl-quick-portfolio-strip");
    if (pnlQuickStrip) {
        bindPortfolioQuickStripEvents(pnlQuickStrip, {
            onSelectId: (pid) => setPortfolioPnlSelection(pid, false)
        });
    }

    container.querySelectorAll(".pnl-chart-type-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            pnlChartType = btn.dataset.ctype || "pie";
            renderPortfolioPnlView();
        });
    });

    container.querySelectorAll(".pnl-chart-group-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            pnlChartGroupBy = btn.dataset.group || "etf";
            renderPortfolioPnlView();
        });
    });

    container.querySelectorAll(".pnl-div-filter-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            pnlDivFilter = btn.dataset.dfilter || "all";
            renderPortfolioPnlView();
        });
    });

    container.querySelectorAll(".pnl-sort-th").forEach(th => {
        th.addEventListener("click", () => {
            const col = th.dataset.col;
            if (!col) return;
            if (pnlSortCol === col) pnlSortAsc = !pnlSortAsc;
            else {
                pnlSortCol = col;
                pnlSortAsc = col === "ticker";
            }
            renderPortfolioPnlView();
        });
    });

    const expBtn = container.querySelector("#btn-pnl-export-csv");
    if (expBtn) expBtn.addEventListener("click", () => exportPortfolioPnlCsv(snap));

    // Inline Declared Dividend Editor with live Gross/DWT/Net Paid Out preview
    container.querySelectorAll(".pnl-edit-div-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const tr = btn.closest("tr.pnl-div-row");
            if (!tr || tr.dataset.editing === "1") return;
            tr.dataset.editing = "1";

            const divId = tr.dataset.divId || "";
            const ticker = tr.dataset.ticker || "";
            const payDate = tr.dataset.payDate || "";
            const units = parseFloat(tr.dataset.units || "0") || 0;
            const dwtRate = parseFloat(tr.dataset.dwtRate || "0.2") || 0;
            const isTfsaRow = tr.dataset.isTfsa === "1";
            const origRateCents = parseFloat(tr.dataset.rateCents || "0") || 0;

            const rateCell = tr.querySelector(".pnl-div-rate-cell");
            const grossCell = tr.querySelector(".pnl-div-gross-cell");
            const dwtCell = tr.querySelector(".pnl-div-dwt-cell");
            const netCell = tr.querySelector(".pnl-div-net-cell");

            let unitMode = "cents"; // "cents" | "rand"
            rateCell.innerHTML = `
                <div style="display: inline-flex; align-items: center; gap: 4px; justify-content: flex-end; flex-wrap: nowrap;">
                    <input type="number" class="pnl-div-rate-input" step="0.01" min="0" value="${Number(origRateCents.toFixed(4))}" style="width: 78px; padding: 3px 6px; font-size: 11px; font-family: monospace; font-weight: 700; text-align: right; background: rgba(0,0,0,0.55); border: 1px solid var(--accent); border-radius: 5px; color: var(--text-primary); outline: none;">
                    <button type="button" class="pnl-div-unit-toggle" title="Switch between cents (c) and Rand (R)" style="padding: 3px 6px; font-size: 10px; font-weight: 800; border-radius: 4px; border: 1px solid rgba(212, 168, 75,0.45); background: rgba(212, 168, 75,0.18); color: #e9d5ff; cursor: pointer;">c</button>
                    <button type="button" class="pnl-div-save-btn" title="Save & recalculate all payouts" style="padding: 3px 7px; font-size: 10.5px; font-weight: 800; border-radius: 4px; border: none; background: #2ec282; color: #000; cursor: pointer;">✓</button>
                    <button type="button" class="pnl-div-cancel-btn" title="Cancel edit" style="padding: 3px 6px; font-size: 10.5px; font-weight: 800; border-radius: 4px; border: 1px solid var(--border-color); background: transparent; color: var(--text-secondary); cursor: pointer;">✕</button>
                </div>
            `;

            const inp = rateCell.querySelector(".pnl-div-rate-input");
            const toggleBtn = rateCell.querySelector(".pnl-div-unit-toggle");
            const saveBtn = rateCell.querySelector(".pnl-div-save-btn");
            const cancelBtn = rateCell.querySelector(".pnl-div-cancel-btn");

            const getCentsValue = () => {
                const raw = parseFloat(inp.value);
                if (!Number.isFinite(raw) || raw < 0) return null;
                return unitMode === "rand" ? raw * 100 : raw;
            };

            const updateLivePreview = () => {
                const c = getCentsValue();
                if (c === null) return;
                const rZar = c / 100;
                const gross = units * rZar;
                const dwt = gross * dwtRate;
                const net = gross - dwt;
                if (grossCell) {
                    grossCell.textContent = formatZar(gross);
                    grossCell.style.color = "var(--accent)";
                }
                if (dwtCell) {
                    dwtCell.textContent = isTfsaRow ? "R 0.00 (Exempt)" : `-${formatZar(dwt)}`;
                }
                if (netCell) {
                    netCell.textContent = `+${formatZar(net)}`;
                    netCell.style.color = "#d4a84b";
                }
            };

            inp.addEventListener("input", updateLivePreview);
            toggleBtn.addEventListener("click", () => {
                const cur = parseFloat(inp.value);
                if (unitMode === "cents") {
                    unitMode = "rand";
                    toggleBtn.textContent = "R";
                    inp.step = "0.0001";
                    if (Number.isFinite(cur)) inp.value = Number((cur / 100).toFixed(4));
                } else {
                    unitMode = "cents";
                    toggleBtn.textContent = "c";
                    inp.step = "0.01";
                    if (Number.isFinite(cur)) inp.value = Number((cur * 100).toFixed(4));
                }
                updateLivePreview();
                inp.focus();
            });

            const commitEdit = async () => {
                const newCents = getCentsValue();
                if (newCents === null) return;
                saveBtn.disabled = true;
                if (typeof window.updateDeclaredDividendRate === "function") {
                    await window.updateDeclaredDividendRate(divId, newCents, { ticker, payment_date: payDate });
                } else if (Array.isArray(window.dividendRegistry)) {
                    const idx = window.dividendRegistry.findIndex(d => String(d.dividend_id) === String(divId) || (String(d.ticker).toUpperCase() === ticker && d.payment_date === payDate));
                    if (idx !== -1) {
                        window.dividendRegistry[idx].rate_cents = Number(newCents.toFixed(4));
                        window.dividendRegistry[idx].user_edited = true;
                        try { localStorage.setItem("etf_dividend_registry", JSON.stringify(window.dividendRegistry)); } catch (_) {}
                    }
                    renderPortfolioPnlView();
                }
            };

            saveBtn.addEventListener("click", commitEdit);
            cancelBtn.addEventListener("click", () => renderPortfolioPnlView());
            inp.addEventListener("keydown", (ev) => {
                if (ev.key === "Enter") { ev.preventDefault(); commitEdit(); }
                else if (ev.key === "Escape") { ev.preventDefault(); renderPortfolioPnlView(); }
            });

            inp.focus();
            inp.select();
        });
    });

    renderHoldingsPieChart(snap);
    bindHoldingsRefreshButtons(container);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}

// Keep in sync when user switches active portfolio in the global top header or when Yahoo prices refresh
if (typeof subscribe === "function") {
    try {
        subscribe("activeUserPortfolio", (p) => {
            if (_syncingGlobalFromPnl || !p) return;
            const pid = p.portfolio_id || p.id;
            if (pid) {
                pnlSelectedPortfolioId = String(pid);
                const panel = document.getElementById("portfolio-pnl-panel");
                if (panel && !panel.classList.contains("hide")) {
                    renderPortfolioPnlView();
                }
            }
        });
    } catch (_) {}
}

if (typeof window !== "undefined") {
    window.renderPortfolioPnlView = renderPortfolioPnlView;
    window.setPortfolioPnlSelection = setPortfolioPnlSelection;
    window.addEventListener("jse-yahoo-synced", () => {
        const panel = document.getElementById("portfolio-pnl-panel");
        if (panel && !panel.classList.contains("hide")) renderPortfolioPnlView();
    });
    window.addEventListener("jse-portfolio-holdings-refreshed", () => {
        const panel = document.getElementById("portfolio-pnl-panel");
        if (panel && !panel.classList.contains("hide")) renderPortfolioPnlView();
    });
    window.addEventListener("jse-etf-holdings-refreshed", () => {
        const panel = document.getElementById("portfolio-pnl-panel");
        if (panel && !panel.classList.contains("hide")) renderPortfolioPnlView();
    });
}
