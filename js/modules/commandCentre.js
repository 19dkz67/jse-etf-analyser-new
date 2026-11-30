/**
 * js/modules/commandCentre.js
 * JSE ETF Analyzer 2.0 — Global Investment Command Centre
 *
 * Implements the flagship Dashboard experience:
 * 1. Top KPI Summary Cards (Value, P&L, YTD Return, Income, Health Score)
 * 2. Primary Performance Chart with Benchmark Overlays
 * 3. Portfolio Health Score & Recommendation Engine
 * 4. Portfolio Alerts Feed
 * 5. Quick Actions Dock
 */

import { state, saveCustomAllocations, setActiveUserPortfolio } from "../core/state.js";
import { calculatePortfolioHealth, renderHealthScoreDetailModalHtml } from "./healthScore.js";
import { renderMarketOverviewGridHtml, renderMarketRegimePanelHtml, openDataQualityModal, getMarketOverviewData, getIndexHistorySeries } from "./marketIntelligence.js";
import { runScenarioSimulation, MACRO_SCENARIOS, HISTORICAL_CRISES } from "./scenarios.js";
import { openWhatIfLabModal } from "./whatIfLab.js";
import { renderDailyBriefingWidget } from "./dailyBriefing.js";
import { openCostAnalyserModal } from "./costAnalyser.js";
import { openMonteCarloModal } from "./monteCarlo.js";
import { renderScenarioBuilderModal } from "./scenarioBuilder.js";
import { openResearchCopilotModal } from "./researchCopilot.js";
import { renderResearchWorkspaceModal } from "./researchWorkspace.js";
import { calculateYtdReturn } from "../core/utils.js";
import { renderTop10ReportHtml, initTop10Report, renderTop10Report } from "./top10Report.js";
import { renderMonthlyValueTradedReportHtml, initMonthlyValueTradedReport, renderMonthlyValueTradedReport } from "./monthlyValueTradedReport.js";
import { renderPortfolioDoctorModalHtml } from "./portfolioDoctor.js";

export function switchExecutiveTop10Report(mode) {
    const btnPerf = document.getElementById("btn-top10-view-performance");
    const btnTurnover = document.getElementById("btn-top10-view-turnover");
    const panelPerf = document.getElementById("panel-top10-performance");
    const panelTurnover = document.getElementById("panel-top10-turnover");
    const hint = document.getElementById("top10-view-mode-hint");

    if (mode === "turnover") {
        if (btnPerf) {
            btnPerf.classList.remove("active");
            btnPerf.style.background = "transparent";
            btnPerf.style.color = "var(--text-muted)";
        }
        if (btnTurnover) {
            btnTurnover.classList.add("active");
            btnTurnover.style.background = "var(--accent)";
            btnTurnover.style.color = "#000";
        }
        if (panelPerf) panelPerf.style.display = "none";
        if (panelTurnover) panelTurnover.style.display = "block";
        if (hint) hint.textContent = "Showing month-by-month JSE ETF trading turnover, market shares & capital flows";
        try {
            initMonthlyValueTradedReport();
            renderMonthlyValueTradedReport();
        } catch (e) {
            console.warn("[commandCentre] turnover switch init:", e);
        }
        if (typeof window.initMonthlyValueTradedReport === "function") {
            window.initMonthlyValueTradedReport();
        }
    } else {
        if (btnTurnover) {
            btnTurnover.classList.remove("active");
            btnTurnover.style.background = "transparent";
            btnTurnover.style.color = "var(--text-muted)";
        }
        if (btnPerf) {
            btnPerf.classList.add("active");
            btnPerf.style.background = "var(--accent)";
            btnPerf.style.color = "#000";
        }
        if (panelTurnover) panelTurnover.style.display = "none";
        if (panelPerf) panelPerf.style.display = "block";
        if (hint) hint.textContent = "Showing historical performance returns across YTD, 1Y, 3Y, and 5Y horizons";
        if (typeof window.renderTop10Report === "function") {
            window.renderTop10Report();
        }
    }
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}
if (typeof window !== "undefined") {
    window.switchExecutiveTop10Report = switchExecutiveTop10Report;
}

let commandChartInstance = null;
let activeTimeframeDays = 250;
let activeBenchmarks = ["STX40", "SYG500", "CPI"];
let showAllConstituentEtfs = true;
let activeCommandIndexId = null;
window.activeCommandIndexId = null;

/**
 * Helper to get active command centre portfolio allocations
 */
export function getActiveCommandAllocations() {
    if (state && state.customAllocations && typeof state.customAllocations === "object") {
        const activeKeys = Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0);
        if (activeKeys.length > 0) {
            return { ...state.customAllocations };
        }
    }
    try {
        const sess = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_etf_session_custom_allocations") : null;
        if (sess) {
            const parsed = JSON.parse(sess);
            if (parsed && typeof parsed === "object") {
                const keys = Object.keys(parsed).filter(t => (parsed[t] || 0) > 0);
                if (keys.length > 0) return parsed;
            }
        }
    } catch (e) {}
    return { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
}

let _cmdLastTrackerHydrateTs = 0;
let _cmdHydrationInFlight = false;

function getCommandUserUuid() {
    const u = (typeof window !== "undefined" && window.currentUser) || (state && state.currentUser) || null;
    const id = u && u.id ? String(u.id) : "";
    if (!id) return "00000000-0000-0000-0000-000000000000";
    if (id.includes("-") && id.length === 36) return id;
    const cleaned = id.replace(/[^a-f0-9]/gi, "").toLowerCase();
    const padded = cleaned.padEnd(32, "0").slice(0, 32);
    return `${padded.slice(0, 8)}-${padded.slice(8, 12)}-${padded.slice(12, 16)}-${padded.slice(16, 20)}-${padded.slice(20, 32)}`;
}

function mergeUniqueRecords(primary = [], secondary = [], idField = "transaction_id") {
    const map = new Map();
    const fallbackKey = (item, idx) => item[idField] || `${item.ticker || item.type || "entry"}_${item.trade_date || item.entry_date || ""}_${item.amount || item.quantity || idx}`;
    (Array.isArray(secondary) ? secondary : []).forEach((item, i) => {
        if (item) map.set(fallbackKey(item, "s" + i), item);
    });
    (Array.isArray(primary) ? primary : []).forEach((item, i) => {
        if (item) map.set(fallbackKey(item, "p" + i), item);
    });
    return Array.from(map.values());
}

function getCommandTrackerDataSnapshot() {
    let localTxs = [];
    let localCash = [];
    try {
        const userId = (typeof window !== "undefined" && window.currentUser?.id) || (state && state.currentUser?.id);
        if (typeof localStorage !== "undefined") {
            const keysToTry = [userId && ("tracker_transactions_" + userId), "tracker_transactions", "tracker_transactions_local_sandbox_user"].filter(Boolean);
            for (const k of keysToTry) {
                const raw = localStorage.getItem(k);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        localTxs = mergeUniqueRecords(localTxs, parsed, "transaction_id");
                    }
                }
            }
            const cashKeys = [userId && ("tracker_cash_ledger_" + userId), "tracker_cash_ledger", "tracker_cash_ledger_local_sandbox_user"].filter(Boolean);
            for (const k of cashKeys) {
                const raw = localStorage.getItem(k);
                if (raw) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed) && parsed.length > 0) {
                        localCash = mergeUniqueRecords(localCash, parsed, "ledger_id");
                    }
                }
            }
        }
    } catch (e) {}

    const winTxs = (typeof window !== "undefined" && Array.isArray(window.trackerTransactions)) ? window.trackerTransactions : [];
    const winCash = (typeof window !== "undefined" && Array.isArray(window.trackerCashLedger)) ? window.trackerCashLedger : [];

    // Prefer records with portfolio_id metadata (local/memory) over stripped cloud duplicates
    const txs = mergeUniqueRecords(localTxs, winTxs, "transaction_id");
    const cashLedger = mergeUniqueRecords(localCash, winCash, "ledger_id");
    return { txs, cashLedger };
}

async function hydrateCommandCentreTrackerData() {
    if (typeof window === "undefined" || typeof fetch !== "function") return;
    const now = Date.now();
    if (_cmdHydrationInFlight || (now - _cmdLastTrackerHydrateTs < 30000)) return;
    const u = window.currentUser || (state && state.currentUser);
    if (!u || !u.id || u.isGuest || u.id === "local_sandbox_user") return;

    _cmdHydrationInFlight = true;
    try {
        const uuid = getCommandUserUuid();
        const fetchFn = (typeof window !== 'undefined' && typeof window.authFetch === 'function') ? window.authFetch : fetch;
        const res = await fetchFn(`/api/tracker/data?user_id=${encodeURIComponent(uuid)}`);
        if (!res.ok) return;
        const data = await res.json();
        _cmdLastTrackerHydrateTs = Date.now();

        const snap = getCommandTrackerDataSnapshot();
        const mergedTxs = mergeUniqueRecords(snap.txs, Array.isArray(data.transactions) ? data.transactions : [], "transaction_id");
        const mergedCash = mergeUniqueRecords(snap.cashLedger, Array.isArray(data.cashLedger) ? data.cashLedger : [], "ledger_id");

        window.trackerTransactions = mergedTxs;
        window.trackerCashLedger = mergedCash;

        try {
            if (typeof localStorage !== "undefined") {
                if (mergedTxs.length > 0) {
                    localStorage.setItem("tracker_transactions_" + u.id, JSON.stringify(mergedTxs));
                }
                if (mergedCash.length > 0) {
                    localStorage.setItem("tracker_cash_ledger_" + u.id, JSON.stringify(mergedCash));
                }
            }
        } catch (e) {}

        const root = document.getElementById("cmd-portfolio-executive-root");
        if (root) {
            const summary = computeAllPortfoliosCommandSummary();
            root.innerHTML = renderPortfolioExecutiveSectionHtml(summary);
            const briefingEl = document.querySelector(".daily-briefing-card");
            if (briefingEl && briefingEl.parentElement) {
                briefingEl.outerHTML = renderDailyBriefingWidget(summary);
            }
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        }
    } catch (e) {
        // Silent background fallback to local snapshot
    } finally {
        _cmdHydrationInFlight = false;
    }
}

function isCommandTfsaPortfolio(p) {
    if (!p) return false;
    if (p.is_tfsa === true || String(p.account_type || "").toUpperCase() === "TFSA") return true;
    const pid = String(p.portfolio_id || p.id || "").toLowerCase();
    const pname = String(p.portfolio_name || p.name || "").toLowerCase();
    return pid === "tfsa" || pid.startsWith("tfsa_") || pid.startsWith("tfsa-") || /\btfsa\b/i.test(pname) || /tax[\s-]*free/i.test(pname);
}

function computeEtfHorizonReturn(etf, horizon) {
    if (!etf) return null;
    const hist = Array.isArray(etf.history) ? etf.history : [];
    const n = hist.length;
    const latest = n > 0 ? Number(hist[n - 1]) : Number(etf.price || etf.latestPrice || 0);

    const normPct = (val) => {
        if (val === null || val === undefined || isNaN(val)) return null;
        const num = Number(val);
        return Math.abs(num) <= 2.5 ? Number((num * 100).toFixed(2)) : Number(num.toFixed(2));
    };

    if (horizon === "1d") {
        if (n >= 2 && hist[n - 2] > 0 && latest > 0) {
            return Number((((latest - hist[n - 2]) / hist[n - 2]) * 100).toFixed(2));
        }
        if (etf.performanceMetrics?.return1d != null) {
            const v = normPct(etf.performanceMetrics.return1d);
            if (v !== null) return v;
        }
        return (typeof etf.r1d === "number" && !isNaN(etf.r1d)) ? Number(etf.r1d.toFixed(2)) : null;
    }
    if (horizon === "1w") {
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 6); // 5 trading days
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        if (etf.performanceMetrics?.return1w != null) {
            const v = normPct(etf.performanceMetrics.return1w);
            if (v !== null) return v;
        }
        return null;
    }
    if (horizon === "1m") {
        if (typeof etf.r30 === "number" && !isNaN(etf.r30)) return Number(etf.r30.toFixed(2));
        if (etf.performanceMetrics?.return1m != null) {
            const v = normPct(etf.performanceMetrics.return1m);
            if (v !== null) return v;
        }
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 22); // ~21 trading days
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        return null;
    }
    if (horizon === "3m") {
        if (typeof etf.r90 === "number" && !isNaN(etf.r90)) return Number(etf.r90.toFixed(2));
        if (etf.performanceMetrics?.return3m != null) {
            const v = normPct(etf.performanceMetrics.return3m);
            if (v !== null) return v;
        }
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 64); // ~63 trading days
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        return null;
    }
    if (horizon === "ytd") {
        if (typeof etf.rYtd === "number" && !isNaN(etf.rYtd)) return Number(etf.rYtd.toFixed(2));
        if (etf.performanceMetrics?.returnYtd != null) {
            const v = normPct(etf.performanceMetrics.returnYtd);
            if (v !== null) return v;
        }
        if (typeof etf.ytdReturn === "number" && !isNaN(etf.ytdReturn)) return Number(etf.ytdReturn.toFixed(2));
        const ytd = calculateYtdReturn(etf);
        return (ytd !== null && !isNaN(ytd)) ? Number(ytd.toFixed(2)) : null;
    }
    if (horizon === "1y" || horizon === "1a") {
        if (typeof etf.r250 === "number" && !isNaN(etf.r250)) return Number(etf.r250.toFixed(2));
        if (etf.performanceMetrics?.return1y != null) {
            const v = normPct(etf.performanceMetrics.return1y);
            if (v !== null) return v;
        }
        if (etf.return1y != null) {
            const v = normPct(etf.return1y);
            if (v !== null) return v;
        }
        if (etf.return1Y != null) {
            const v = normPct(etf.return1Y);
            if (v !== null) return v;
        }
        if (typeof etf.r1y === "number" && !isNaN(etf.r1y)) return Number(etf.r1y.toFixed(2));
        if (n >= 2 && latest > 0) {
            const idx = Math.max(0, n - 250);
            const base = Number(hist[idx]);
            if (base > 0) return Number((((latest - base) / base) * 100).toFixed(2));
        }
        const ytd = computeEtfHorizonReturn(etf, "ytd");
        if (ytd !== null && !isNaN(ytd)) return ytd;
        return null;
    }
    return null;
}

function computeWeightedPortfolioReturn(allocations, allEtfs, horizon) {
    const tickers = Object.keys(allocations || {}).filter(t => Number(allocations[t]) > 0);
    if (tickers.length === 0) return null;
    const totalW = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    let weightedSum = 0;
    let coverage = 0;
    tickers.forEach(ticker => {
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === ticker.toUpperCase());
        const ret = computeEtfHorizonReturn(etf, horizon);
        if (ret !== null && !isNaN(ret)) {
            const w = Number(allocations[ticker]) / totalW;
            weightedSum += w * ret;
            coverage += w;
        }
    });
    if (coverage > 0.05) {
        return Number((weightedSum / coverage).toFixed(2));
    }
    return null;
}

function getSecurityPriceForCommand(ticker, allEtfs, fallbackPrice = 0) {
    const tk = String(ticker || "").toUpperCase();
    const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk);
    if (etf) {
        const p = Number(etf.price || etf.latestPrice || (Array.isArray(etf.history) && etf.history.length > 0 ? etf.history[etf.history.length - 1] : 0));
        if (p > 0) return p;
    }
    if (typeof window !== "undefined" && Array.isArray(window.JSE_EQUITIES_CATALOG)) {
        const eq = window.JSE_EQUITIES_CATALOG.find(c => (c.ticker || "").toUpperCase() === tk);
        if (eq && eq.price > 0) return Number(eq.price);
    }
    return Number(fallbackPrice || 0);
}

export function computePortfolioCommandMetrics(portfolioObj, transactions, cashLedger, allEtfs) {
    const pid = String(portfolioObj.portfolio_id || portfolioObj.id || "custom");
    const name = portfolioObj.portfolio_name || portfolioObj.name || "Portfolio";
    const nameLower = name.trim().toLowerCase();
    const isTfsa = isCommandTfsaPortfolio(portfolioObj);

    const doesBelong = (entry) => {
        if (!entry) return false;
        const entryPid = entry.portfolio_id ? String(entry.portfolio_id) : "ledger";
        if (entryPid === pid) return true;
        if (entry.portfolio_name && String(entry.portfolio_name).trim().toLowerCase() === nameLower) return true;
        if (pid.toLowerCase() === "tfsa") {
            return Boolean(entry.is_tfsa === true || String(entry.account_type || "").toUpperCase() === "TFSA" || String(entry.portfolio_id || "").toLowerCase() === "tfsa");
        }
        return false;
    };

    const pTxs = (transactions || []).filter(doesBelong);
    const pCash = (cashLedger || []).filter(doesBelong);

    let initialCash = 0;
    pCash.forEach(c => {
        const amt = parseFloat(c.amount) || 0;
        if (c.type === "DEPOSIT" || c.type === "DIVIDEND") initialCash += amt;
        else if (c.type === "WITHDRAW") initialCash -= amt;
    });

    let cashSpentOnBuys = 0;
    let cashEarnedFromSells = 0;
    const rawHoldings = {};

    pTxs.forEach(t => {
        const tk = String(t.ticker || "").toUpperCase();
        if (!tk) return;
        const qty = parseFloat(t.quantity || t.shares || t.units || t.qty || 0);
        const price = parseFloat(t.price_per_share || t.price || 0);
        const fees = parseFloat(t.brokerage_fees || 0);
        if (!rawHoldings[tk]) rawHoldings[tk] = { qty: 0, totalCost: 0, avgPrice: 0 };
        const h = rawHoldings[tk];

        if ((t.type || "BUY").toUpperCase() === "BUY") {
            cashSpentOnBuys += (qty * price) + fees;
            h.qty += qty;
            h.totalCost += (qty * price) + fees;
            h.avgPrice = h.qty > 0 ? (h.totalCost / h.qty) : 0;
        } else if (t.type === "SELL") {
            cashEarnedFromSells += (qty * price) - fees;
            h.qty -= qty;
            if (h.qty < 0.0001) {
                h.qty = 0;
                h.totalCost = 0;
                h.avgPrice = 0;
            } else {
                h.totalCost = h.qty * h.avgPrice;
            }
        }
    });

    let availableCash = initialCash - cashSpentOnBuys + cashEarnedFromSells;
    let holdingsMarketValue = 0;
    let totalCostBasis = 0;
    let todayHoldingsPnlZar = 0;
    const liveAllocationsFromHoldings = {};

    Object.entries(rawHoldings).forEach(([tk, h]) => {
        if (h.qty <= 0.0001) return;
        const curPrice = getSecurityPriceForCommand(tk, allEtfs, h.avgPrice);
        const mktVal = h.qty * curPrice;
        holdingsMarketValue += mktVal;
        totalCostBasis += h.totalCost;
        liveAllocationsFromHoldings[tk] = mktVal;

        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk);
        const r1d = computeEtfHorizonReturn(etf, "1d");
        if (r1d !== null) {
            todayHoldingsPnlZar += mktVal * (r1d / 100);
        }
    });

    // Normalize effective allocations for strategy analytics:
    // Prefer actual live market-value weights when tracked holdings exist so constituent table,
    // weighted YTD/1D returns, TER, yield, Reg 28, and Daily Briefing correlate 100%.
    let evalAllocations = {};
    if (holdingsMarketValue > 0 && Object.keys(liveAllocationsFromHoldings).length > 0) {
        Object.entries(liveAllocationsFromHoldings).forEach(([tk, val]) => {
            evalAllocations[tk] = Number(((val / holdingsMarketValue) * 100).toFixed(2));
        });
    } else if (portfolioObj.allocations && Object.keys(portfolioObj.allocations).filter(k => Number(portfolioObj.allocations[k]) > 0).length > 0) {
        evalAllocations = { ...portfolioObj.allocations };
    } else if (Array.isArray(portfolioObj.holdings) && portfolioObj.holdings.length > 0) {
        portfolioObj.holdings.forEach(h => {
            const tk = String(h.ticker || "").toUpperCase();
            const w = parseFloat(h.allocation !== undefined ? h.allocation : h.weight);
            if (tk && w > 0) evalAllocations[tk] = w;
        });
    }

    let safeCash = Math.max(0, availableCash);
    let hasTrackedCapital = (pTxs.length > 0 || pCash.length > 0) && (holdingsMarketValue > 0 || safeCash > 0);
    let isModeled = false;

    const getEtfModeledAnnualPct = (etf, ticker = "") => {
        if (!etf) {
            const tk = String(ticker || "").toUpperCase();
            if (tk.includes("GLD") || tk.includes("RHO") || tk.includes("PLT")) return 16.5;
            if (tk.includes("500") || tk.includes("NDQ") || tk.includes("WDM") || tk.includes("EMG") || tk.includes("GLOBAL")) return 18.2;
            if (tk.includes("GOV") || tk.includes("BND") || tk.includes("ILB") || tk.includes("TRA")) return 8.5;
            if (tk.includes("PROP") || tk.includes("DIV")) return 12.0;
            return 14.0;
        }
        const r1y = computeEtfHorizonReturn(etf, "1y");
        if (r1y !== null && !isNaN(r1y)) return r1y;
        const rYtd = computeEtfHorizonReturn(etf, "ytd");
        if (rYtd !== null && !isNaN(rYtd)) return rYtd;
        if (typeof etf.yield === "number" && etf.yield > 0) return Number((etf.yield + 7.5).toFixed(2));
        return 14.0;
    };

    // Match Portfolio Tracker (tracker.js) modeled baseline when a non-TFSA strategy has weights but 0 active tracked capital
    if (!hasTrackedCapital && Object.keys(evalAllocations).length > 0) {
        const explicitCapital = Number(
            portfolioObj.initial_capital ||
            portfolioObj.initialCapital ||
            portfolioObj.portfolio_value ||
            portfolioObj.portfolioValue ||
            portfolioObj.capital ||
            portfolioObj.target_capital ||
            portfolioObj.targetCapital ||
            portfolioObj.budget ||
            portfolioObj.value ||
            0
        );
        const simBase = explicitCapital > 0 ? explicitCapital : (!isTfsa ? 1000000 : 0);
        if (simBase > 0) {
            isModeled = true;
            safeCash = 0;
            totalCostBasis = simBase;
            holdingsMarketValue = 0;
            todayHoldingsPnlZar = 0;
            const allocKeys = Object.keys(evalAllocations).filter(t => Number(evalAllocations[t]) > 0);
            const sumAllocW = allocKeys.reduce((s, t) => s + Number(evalAllocations[t]), 0) || 100;
            allocKeys.forEach(tk => {
                const w = Number(evalAllocations[tk]) / sumAllocW;
                const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk.toUpperCase());
                const gainMult = 1.0 + (getEtfModeledAnnualPct(etf, tk) / 100);
                const mktVal = (simBase * w) * gainMult;
                holdingsMarketValue += mktVal;
                const r1d = computeEtfHorizonReturn(etf, "1d");
                if (r1d !== null) {
                    todayHoldingsPnlZar += mktVal * (r1d / 100);
                }
            });
        }
    }

    const currentValueZar = (hasTrackedCapital || isModeled) ? (holdingsMarketValue + safeCash) : 0;
    const unrealizedGainZar = (hasTrackedCapital || isModeled) ? (holdingsMarketValue - totalCostBasis) : 0;
    const unrealizedGainPct = totalCostBasis > 0 ? Number(((unrealizedGainZar / totalCostBasis) * 100).toFixed(2)) : 0;

    // Horizon returns (prefer live holding weights when tracked holdings exist)
    const retAllocations = (holdingsMarketValue > 0 && Object.keys(liveAllocationsFromHoldings).length > 0)
        ? liveAllocationsFromHoldings
        : evalAllocations;

    const ret1d = computeWeightedPortfolioReturn(retAllocations, allEtfs, "1d");
    const ret1w = computeWeightedPortfolioReturn(retAllocations, allEtfs, "1w");
    const ret1m = computeWeightedPortfolioReturn(retAllocations, allEtfs, "1m");
    const ret3m = computeWeightedPortfolioReturn(retAllocations, allEtfs, "3m");
    const retYtd = computeWeightedPortfolioReturn(retAllocations, allEtfs, "ytd");

    const health = calculatePortfolioHealth(evalAllocations);
    const grossYieldPct = Number((health.metricsSummary?.weightedYield || 0).toFixed(2));
    const netYieldPct = isTfsa ? grossYieldPct : Number((grossYieldPct * 0.80).toFixed(2));
    const weightedTerPct = Number((health.metricsSummary?.weightedTer || 0).toFixed(2));
    const annualNetIncomeZar = holdingsMarketValue > 0 ? Math.round(holdingsMarketValue * (netYieldPct / 100)) : 0;

    // Inverse HHI Effective Diversification Bets & Constituent Breakdown
    const tickers = Object.keys(evalAllocations).filter(t => Number(evalAllocations[t]) > 0);
    const totalW = tickers.reduce((s, t) => s + Number(evalAllocations[t]), 0) || 100;
    const hhi = tickers.reduce((s, t) => {
        const w = Number(evalAllocations[t]) / totalW;
        return s + (w * w);
    }, 0);
    const effectiveBets = hhi > 0 ? Number((1 / hhi).toFixed(1)) : 0;

    const constituentBreakdown = tickers.map(tk => {
        const weightPct = Number(((Number(evalAllocations[tk]) / totalW) * 100).toFixed(1));
        const normW = Number(evalAllocations[tk]) / totalW;
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk.toUpperCase());
        const trackedH = rawHoldings[tk.toUpperCase()];
        const curPrice = getSecurityPriceForCommand(tk, allEtfs, trackedH?.avgPrice || 0);

        let itemValZar = 0;
        let itemCostZar = 0;
        if (hasTrackedCapital && trackedH && trackedH.qty > 0.0001) {
            itemValZar = Math.round(trackedH.qty * curPrice);
            itemCostZar = Math.round(trackedH.totalCost);
        } else if (isModeled && totalCostBasis > 0) {
            itemCostZar = Math.round(totalCostBasis * normW);
            const gainMult = 1.0 + (getEtfModeledAnnualPct(etf, tk) / 100);
            itemValZar = Math.round(itemCostZar * gainMult);
        }

        const itemGainZar = itemValZar - itemCostZar;
        const itemGainPct = itemCostZar > 0 ? Number(((itemGainZar / itemCostZar) * 100).toFixed(2)) : 0;
        const r1d = computeEtfHorizonReturn(etf, "1d") ?? 0;
        const r1w = computeEtfHorizonReturn(etf, "1w") ?? 0;
        const r1m = computeEtfHorizonReturn(etf, "1m") ?? 0;
        const rYtd = computeEtfHorizonReturn(etf, "ytd") ?? 0;
        const ytdContrPct = Number(((normW * rYtd)).toFixed(2));
        const itemTer = Number((etf?.ter ?? 0).toFixed(2));
        const itemGrossYield = Number((etf?.yield ?? 0).toFixed(2));
        const itemNetYield = isTfsa ? itemGrossYield : Number((itemGrossYield * 0.80).toFixed(2));

        return {
            ticker: tk.toUpperCase(),
            name: etf?.name || tk.toUpperCase(),
            issuer: etf?.issuer || "JSE",
            assetClass: etf?.assetClass || "Equity",
            geography: etf?.geography || "South Africa",
            weightPct,
            valueZar: itemValZar,
            costZar: itemCostZar,
            gainZar: itemGainZar,
            gainPct: itemGainPct,
            r1d,
            r1w,
            r1m,
            rYtd,
            ytdContrPct,
            ter: itemTer,
            netYieldPct: itemNetYield
        };
    }).sort((a, b) => b.weightPct - a.weightPct);

    // Reg 28 check
    let offshorePct = 0;
    let equityPct = 0;
    tickers.forEach(tk => {
        const w = (Number(evalAllocations[tk]) / totalW) * 100;
        const etf = allEtfs.find(e => (e.ticker || "").toUpperCase() === tk.toUpperCase());
        const ac = String(etf?.assetClass || "").toLowerCase();
        const geo = String(etf?.geography || "").toLowerCase();
        if (!ac.includes("commodit") && !tk.includes("GLD") && (geo.includes("global") || geo.includes("us") || ac.includes("global") || tk.includes("500") || tk.includes("WDM") || tk.includes("EMG"))) {
            offshorePct += w;
        }
        if (ac.includes("equity") || !ac) {
            equityPct += w;
        }
    });
    const isReg28Compliant = (offshorePct <= 45.0) && (equityPct <= 75.0);

    return {
        id: pid,
        name,
        isTfsa,
        allocations: evalAllocations,
        constituentCount: tickers.length,
        constituentBreakdown,
        hasTrackedCapital,
        isModeled,
        currentValueZar: Math.round(currentValueZar),
        holdingsMarketValue: Math.round(holdingsMarketValue),
        availableCash: Math.round(safeCash),
        costBasis: Math.round(totalCostBasis),
        unrealizedGainZar: Math.round(unrealizedGainZar),
        unrealizedGainPct,
        todayHoldingsPnlZar: Math.round(todayHoldingsPnlZar),
        ret1d: ret1d !== null ? ret1d : 0,
        ret1w: ret1w !== null ? ret1w : 0,
        ret1m: ret1m !== null ? ret1m : 0,
        ret3m: ret3m !== null ? ret3m : 0,
        retYtd: retYtd !== null ? retYtd : 0,
        grossYieldPct,
        netYieldPct,
        weightedTerPct,
        annualNetIncomeZar,
        effectiveBets,
        reg28Compliant: isReg28Compliant,
        offshorePct: Math.round(offshorePct),
        equityPct: Math.round(equityPct),
        health
    };
}

export function computeAllPortfoliosCommandSummary() {
    const allEtfs = (typeof window !== "undefined" && window.etfs) || (state && state.etfs) || [];
    const { txs, cashLedger } = getCommandTrackerDataSnapshot();

    const userPortfolios = (state && Array.isArray(state.userPortfolios)) ? state.userPortfolios : [];
    const activePid = (state && (state.activePortfolioId || state.activeUserPortfolio?.portfolio_id || state.activeUserPortfolio?.id)) || "custom";

    const list = [];
    const seenIds = new Set();

    userPortfolios.forEach(p => {
        const pid = String(p.portfolio_id || p.id);
        if (!pid || seenIds.has(pid)) return;
        seenIds.add(pid);
        list.push(p);
    });

    // Check if there are standalone Tracker transactions/cash entries not linked to any saved portfolio
    const hasUnlinkedLedger = txs.some(t => !t.portfolio_id || t.portfolio_id === "ledger") ||
                              cashLedger.some(c => !c.portfolio_id || c.portfolio_id === "ledger");
    if (hasUnlinkedLedger && !seenIds.has("ledger")) {
        seenIds.add("ledger");
        list.push({
            id: "ledger",
            portfolio_id: "ledger",
            portfolio_name: "General Tracker Ledger",
            is_tfsa: false,
            account_type: "STANDARD",
            allocations: {}
        });
    }

    const hasUnlinkedTfsa = (txs.some(t => String(t.portfolio_id || "").toLowerCase() === "tfsa") ||
                             cashLedger.some(c => String(c.portfolio_id || "").toLowerCase() === "tfsa")) &&
                            !Array.from(seenIds).some(id => id.toLowerCase() === "tfsa");
    if (hasUnlinkedTfsa) {
        seenIds.add("tfsa");
        list.push({
            id: "tfsa",
            portfolio_id: "tfsa",
            portfolio_name: "Tax-Free Savings (TFSA)",
            is_tfsa: true,
            account_type: "TFSA",
            allocations: {}
        });
    }

    // Fallback for guest mode (no saved portfolios and no tracker entries)
    if (list.length === 0) {
        list.push({
            id: "custom",
            portfolio_id: "custom",
            portfolio_name: (state && state.guestPortfolioName) || "Active Strategy",
            is_tfsa: false,
            account_type: "STANDARD",
            allocations: getActiveCommandAllocations()
        });
    }

    const portfolios = list.map(p => {
        const metrics = computePortfolioCommandMetrics(p, txs, cashLedger, allEtfs);
        metrics.isActive = (metrics.id === String(activePid)) || (list.length === 1);
        return metrics;
    });

    const activeSummary = portfolios.find(p => p.isActive) || portfolios[0];

    // Combined / Total metrics across all portfolios
    const totalCurrentValue = portfolios.reduce((s, p) => s + p.currentValueZar, 0);
    const totalCostBasis = portfolios.reduce((s, p) => s + p.costBasis, 0);
    const totalHoldingsVal = portfolios.reduce((s, p) => s + p.holdingsMarketValue, 0);
    const totalCash = portfolios.reduce((s, p) => s + p.availableCash, 0);
    const totalGainZar = portfolios.reduce((s, p) => s + p.unrealizedGainZar, 0);
    const totalGainPct = totalCostBasis > 0 ? Number(((totalGainZar / totalCostBasis) * 100).toFixed(2)) : 0;
    const totalTodayPnlZar = portfolios.reduce((s, p) => s + p.todayHoldingsPnlZar, 0);
    const totalAnnualNetIncomeZar = portfolios.reduce((s, p) => s + p.annualNetIncomeZar, 0);

    // Value-weighted (or equal-weighted if 0 capital) returns for total row
    const weightBasis = totalCurrentValue > 0
        ? portfolios.map(p => p.currentValueZar)
        : portfolios.map(() => 1);
    const sumW = weightBasis.reduce((a, b) => a + b, 0) || 1;
    const weightedAvg = (prop) => Number((portfolios.reduce((s, p, idx) => s + (p[prop] * weightBasis[idx]), 0) / sumW).toFixed(2));

    const avgHealthScore = Math.round(portfolios.reduce((s, p) => s + p.health.overallScore, 0) / portfolios.length);

    return {
        portfolios,
        activeSummary,
        totals: {
            count: portfolios.length,
            currentValueZar: totalCurrentValue,
            holdingsMarketValue: totalHoldingsVal,
            availableCash: totalCash,
            costBasis: totalCostBasis,
            unrealizedGainZar: totalGainZar,
            unrealizedGainPct: totalGainPct,
            todayPnlZar: totalTodayPnlZar,
            ret1d: weightedAvg("ret1d"),
            ret1w: weightedAvg("ret1w"),
            ret1m: weightedAvg("ret1m"),
            retYtd: weightedAvg("retYtd"),
            annualNetIncomeZar: totalAnnualNetIncomeZar,
            avgHealthScore
        }
    };
}

function renderPortfolioExecutiveSectionHtml(summaryData) {
    const allEtfs = (typeof window !== "undefined" && window.etfs) || (state && state.etfs) || [];
    const active = summaryData.activeSummary;
    const totals = summaryData.totals;
    const portfolios = summaryData.portfolios;

    // STX40 YTD benchmark comparison for active portfolio
    const stx40Etf = allEtfs.find(e => e.ticker === "STX40");
    const stx40YtdPct = stx40Etf ? computeEtfHorizonReturn(stx40Etf, "ytd") : null;
    const ytdVsBenchmarkPct = (stx40YtdPct !== null) ? Number((active.retYtd - stx40YtdPct).toFixed(2)) : null;

    const ytdSign = active.retYtd >= 0 ? "+" : "";
    const ytdColor = active.retYtd >= 0 ? "#10b981" : "#ef4444";
    const ytdIconColor = active.retYtd >= 0 ? "#00f2fe" : "#f43f5e";
    const ytdIconName = active.retYtd >= 0 ? "trending-up" : "trending-down";
    const ytdBenchmarkHtml = ytdVsBenchmarkPct !== null
        ? `<span style="color:${ytdVsBenchmarkPct >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">${ytdVsBenchmarkPct >= 0 ? '+' : ''}${ytdVsBenchmarkPct}%</span> <span>vs JSE Top 40 YTD</span>`
        : `<span style="color:var(--text-muted);">vs JSE Top 40 (loading…)</span>`;

    const fmtRet = (val) => {
        const num = Number(val || 0);
        const col = num > 0 ? "#10b981" : (num < 0 ? "#ef4444" : "var(--text-muted)");
        return `<span style="color:${col}; font-weight:700;">${num > 0 ? '+' : ''}${num.toFixed(2)}%</span>`;
    };

    const gainColor = active.unrealizedGainZar >= 0 ? "#10b981" : "#ef4444";
    const gainSign = active.unrealizedGainZar >= 0 ? "+" : "";
    const dayColor = active.ret1d >= 0 ? "#10b981" : "#ef4444";
    const daySign = active.ret1d >= 0 ? "+" : "";
    const dayZarSign = active.todayHoldingsPnlZar >= 0 ? "+" : "";

    return `
        <!-- ── 1. ACTIVE PORTFOLIO KPI SUMMARY CARDS ────────────────── -->
        <section class="command-kpi-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(185px, 1fr)); gap: 12px; width: 100%; box-sizing: border-box;">
            
            <!-- Card 1: Current Portfolio Value -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('tracker')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px; gap: 6px;">
                    <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        Value · ${active.name}
                    </span>
                    <span style="font-size: 9px; font-weight: 800; padding: 1px 6px; border-radius: 4px; background: ${active.isTfsa ? 'rgba(16,185,129,0.14)' : 'rgba(56,189,248,0.12)'}; color: ${active.isTfsa ? '#34d399' : '#38bdf8'};">${active.isTfsa ? 'TFSA' : 'STD'}</span>
                </div>
                <div style="font-size: 24px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                    R ${active.currentValueZar.toLocaleString()}
                </div>
                <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary); flex-wrap: wrap;">
                    ${active.hasTrackedCapital ? `
                        <span style="color: ${gainColor}; font-weight: 700;">${gainSign}R ${active.unrealizedGainZar.toLocaleString()} (${gainSign}${active.unrealizedGainPct}%)</span>
                        ${active.availableCash > 0 ? `<span style="color: var(--text-muted);">• Cash: R ${active.availableCash.toLocaleString()}</span>` : ''}
                    ` : active.isModeled ? `
                        <span style="color: ${gainColor}; font-weight: 700;">${gainSign}R ${active.unrealizedGainZar.toLocaleString()} (${gainSign}${active.unrealizedGainPct}%)</span>
                        <span style="color: var(--text-muted);">• Modeled (R1M base)</span>
                    ` : `
                        <span style="color: #f59e0b; font-weight: 600;">No trades logged yet</span>
                        <span style="color: var(--accent);">→ Log in Tracker</span>
                    `}
                </div>
            </div>

            <!-- Card 2: Short-Term Returns (1D / 1W / 1M) -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('tracker')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                    <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px;">Short-Term (1D • 1W • 1M)</span>
                    <i data-lucide="activity" style="width: 16px; height: 16px; color: ${dayColor};"></i>
                </div>
                <div style="font-size: 24px; font-weight: 800; color: ${dayColor}; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                    ${active.holdingsMarketValue > 0 ? `${dayZarSign}R ${active.todayHoldingsPnlZar.toLocaleString()}` : `${daySign}${active.ret1d.toFixed(2)}%`}
                </div>
                <div style="display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 11px; color: var(--text-secondary); flex-wrap: wrap;">
                    <span>1D: ${fmtRet(active.ret1d)}</span>
                    <span>•</span>
                    <span>1W: ${fmtRet(active.ret1w)}</span>
                    <span>•</span>
                    <span>1M: ${fmtRet(active.ret1m)}</span>
                </div>
            </div>

            <!-- Card 3: YTD Return -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('backtester')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                    <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px;">YTD Return</span>
                    <i id="cmd-ytd-icon" data-lucide="${ytdIconName}" style="width: 16px; height: 16px; color: ${ytdIconColor};"></i>
                </div>
                <div id="cmd-ytd-value" style="font-size: 24px; font-weight: 800; color: ${ytdColor}; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                    ${ytdSign}${active.retYtd}%
                </div>
                <div id="cmd-ytd-benchmark" style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary);">
                    ${ytdBenchmarkHtml}
                </div>
            </div>

            <!-- Card 4: Net Annual Income & Yield -->
            <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo && window.switchTabTo('dividends')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                    <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px;">Est. Net Income</span>
                    <i data-lucide="coins" style="width: 16px; height: 16px; color: #f59e0b;"></i>
                </div>
                <div style="font-size: 24px; font-weight: 800; color: #f59e0b; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                    R ${active.annualNetIncomeZar.toLocaleString()}
                </div>
                <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary); flex-wrap: wrap;">
                    <span style="font-weight: 700; color: #f59e0b;">${active.netYieldPct}% net yield</span>
                    <span style="color: var(--text-muted);">(${active.isTfsa ? '0% DWT' : 'after 20% DWT'} · ${active.weightedTerPct}% TER)</span>
                </div>
            </div>

            <!-- Card 5: Portfolio Health Score -->
            <div class="command-kpi-card glass-box clickable" onclick="window.openHealthScoreModal()" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid rgba(0, 242, 254, 0.3); background: rgba(0, 242, 254, 0.03); transition: all 0.2s ease;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                    <span style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.4px;">Portfolio Health</span>
                    <span class="badge" style="background: rgba(0, 242, 254, 0.15); color: ${active.health.statusColor}; font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 4px;">${active.health.letterGrade}</span>
                </div>
                <div style="display: flex; align-items: baseline; gap: 8px;">
                    <span style="font-size: 24px; font-weight: 800; color: ${active.health.statusColor}; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                        ${active.health.overallScore}
                    </span>
                    <span style="font-size: 13px; color: var(--text-muted); font-weight: 600;">/ 100</span>
                    <span style="font-size: 11px; font-weight: 700; color: ${active.health.statusColor}; text-transform: uppercase; margin-left: auto;">${active.health.statusText}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 10.5px; color: var(--accent);">
                    <span>View 9 Health Factors</span>
                    <i data-lucide="chevron-right" style="width: 12px; height: 12px;"></i>
                </div>
            </div>

        </section>

        <!-- ── 1B. PER-PORTFOLIO COMMAND MATRIX (ALL ACCOUNTS OVERVIEW) ─────────── -->
        <section class="glass-box" style="margin-top: 14px; padding: 16px 18px; border-radius: var(--radius-md); border: 1px solid var(--border-color); width: 100%; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <i data-lucide="layers" style="width: 16px; height: 16px; color: var(--accent);"></i>
                    <h3 style="margin: 0; font-size: 13px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                        Per-Portfolio Executive Breakdown
                    </h3>
                    <span style="font-size: 10px; font-weight: 700; background: rgba(0, 242, 254, 0.1); color: var(--accent); border: 1px solid rgba(0, 242, 254, 0.25); padding: 2px 8px; border-radius: 50px;">
                        ${totals.count} ${totals.count === 1 ? 'Portfolio' : 'Portfolios'}
                    </span>
                    <button type="button" onclick="window.toggleAllCommandBreakdowns && window.toggleAllCommandBreakdowns()" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 10px; font-weight: 700; padding: 3px 9px; border-radius: 50px; cursor: pointer;">
                        ${(typeof window !== 'undefined' && window._cmdExpandedPortfolios && window._cmdExpandedPortfolios.size > 0) ? 'Collapse Breakdowns ▲' : 'Expand All Breakdowns ▼'}
                    </button>
                </div>
                <div style="font-size: 11px; color: var(--text-secondary); display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <span>Combined Tracked Value: <strong style="color: var(--text-primary);">R ${totals.currentValueZar.toLocaleString()}</strong></span>
                    ${totals.availableCash > 0 ? `<span>Cash: <strong style="color: #38bdf8;">R ${totals.availableCash.toLocaleString()}</strong></span>` : ''}
                    <span>Total Est. Net Income: <strong style="color: #f59e0b;">R ${totals.annualNetIncomeZar.toLocaleString()}/yr</strong></span>
                </div>
            </div>

            <div style="overflow-x: auto;">
                <table style="width: 100%; border-collapse: collapse; font-size: 11.5px; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.1); color: var(--text-muted); font-size: 9.5px; text-transform: uppercase; letter-spacing: 0.4px;">
                            <th style="padding: 8px 6px;">Portfolio</th>
                            <th style="padding: 8px 6px; text-align: right;">Current Value</th>
                            <th style="padding: 8px 6px; text-align: right;">Unrealized P&amp;L</th>
                            <th style="padding: 8px 6px; text-align: right;">1D</th>
                            <th style="padding: 8px 6px; text-align: right;">1W</th>
                            <th style="padding: 8px 6px; text-align: right;">1M</th>
                            <th style="padding: 8px 6px; text-align: right;">YTD Return</th>
                            <th style="padding: 8px 6px; text-align: right;">Net Yield / Income</th>
                            <th style="padding: 8px 6px; text-align: center;">Cost / Risk</th>
                            <th style="padding: 8px 6px; text-align: center;">Health</th>
                            <th style="padding: 8px 6px; text-align: right;">Quick Actions</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${portfolios.map(p => {
                            const pGainCol = p.unrealizedGainZar > 0 ? "#10b981" : (p.unrealizedGainZar < 0 ? "#ef4444" : "var(--text-muted)");
                            const pGainSign = p.unrealizedGainZar > 0 ? "+" : "";
                            const rowBg = p.isActive ? "rgba(0, 242, 254, 0.06)" : "transparent";
                            const safePid = String(p.id).replace(/'/g, "\\'");
                            const isExpanded = (typeof window !== 'undefined' && window._cmdExpandedPortfolios && window._cmdExpandedPortfolios.has(String(p.id)));
                            const constituents = Array.isArray(p.constituentBreakdown) ? p.constituentBreakdown : [];
                            return `
                                <tr onclick="window.selectCommandPortfolio && window.selectCommandPortfolio('${safePid}')" style="border-bottom: 1px solid rgba(255,255,255,0.05); background: ${rowBg}; cursor: pointer; transition: background 0.15s ease;">
                                    <td style="padding: 9px 6px;">
                                        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                                            <span style="font-weight: 800; color: ${p.isActive ? 'var(--accent)' : 'var(--text-primary)'};">${p.name}</span>
                                            <span style="font-size: 9px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: ${p.isTfsa ? 'rgba(16,185,129,0.14)' : 'rgba(56,189,248,0.1)'}; color: ${p.isTfsa ? '#34d399' : '#38bdf8'};">${p.isTfsa ? 'TFSA' : 'STD'}</span>
                                            ${p.isActive ? `<span style="font-size: 8.5px; font-weight: 800; padding: 1px 5px; border-radius: 4px; background: rgba(0,242,254,0.18); color: var(--accent);">ACTIVE</span>` : ''}
                                        </div>
                                        <div style="font-size: 9.5px; color: var(--text-muted); margin-top: 2px;">${p.constituentCount} constituents · ${p.effectiveBets} eff. bets</div>
                                    </td>
                                    <td style="padding: 9px 6px; text-align: right;">
                                        <div style="font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif;">R ${p.currentValueZar.toLocaleString()}</div>
                                        <div style="font-size: 9.5px; color: var(--text-muted);">
                                            ${p.hasTrackedCapital ? `Cost: R ${p.costBasis.toLocaleString()}${p.availableCash > 0 ? ` • Cash: R ${p.availableCash.toLocaleString()}` : ''}` : (p.isModeled ? 'Modeled (R1M base)' : (p.isTfsa ? 'TFSA Cap: R46k/yr' : 'Strategy Only (0 trades)'))}
                                        </div>
                                    </td>
                                    <td style="padding: 9px 6px; text-align: right;">
                                        ${(p.hasTrackedCapital || p.isModeled) ? `
                                            <div style="font-weight: 700; color: ${pGainCol};">${pGainSign}R ${p.unrealizedGainZar.toLocaleString()}</div>
                                            <div style="font-size: 9.5px; color: ${pGainCol};">${pGainSign}${p.unrealizedGainPct}%</div>
                                        ` : `<span style="color: var(--text-muted); font-size: 10.5px;">—</span>`}
                                    </td>
                                    <td style="padding: 9px 6px; text-align: right;">${fmtRet(p.ret1d)}</td>
                                    <td style="padding: 9px 6px; text-align: right;">${fmtRet(p.ret1w)}</td>
                                    <td style="padding: 9px 6px; text-align: right;">${fmtRet(p.ret1m)}</td>
                                    <td style="padding: 9px 6px; text-align: right; font-size: 12px;">${fmtRet(p.retYtd)}</td>
                                    <td style="padding: 9px 6px; text-align: right;">
                                        <div style="font-weight: 700; color: #f59e0b;">${p.netYieldPct}% net</div>
                                        <div style="font-size: 9.5px; color: var(--text-muted);">${p.holdingsMarketValue > 0 ? `R ${p.annualNetIncomeZar.toLocaleString()}/yr` : `${p.isTfsa ? '0% DWT' : '20% DWT'}`}</div>
                                    </td>
                                    <td style="padding: 9px 6px; text-align: center;">
                                        <div style="font-weight: 700; color: var(--text-secondary);">${p.weightedTerPct}% TER</div>
                                        <div style="font-size: 9px; font-weight: 700; color: ${p.reg28Compliant ? '#10b981' : '#f59e0b'};">${p.reg28Compliant ? '✓ Reg 28' : '⚠ Non-Reg 28'}</div>
                                    </td>
                                    <td style="padding: 9px 6px; text-align: center;">
                                        <button type="button" onclick="event.stopPropagation(); window.openHealthScoreModal && window.openHealthScoreModal('${safePid}')" style="background: rgba(0,242,254,0.08); border: 1px solid rgba(0,242,254,0.25); color: ${p.health.statusColor}; font-size: 10.5px; font-weight: 800; padding: 3px 8px; border-radius: 50px; cursor: pointer; white-space: nowrap;" title="Inspect 9-Factor Health Audit for ${p.name}">
                                            ${p.health.overallScore}/100 · ${p.health.letterGrade}
                                        </button>
                                    </td>
                                    <td style="padding: 9px 6px; text-align: right; white-space: nowrap;">
                                        <button type="button" onclick="event.stopPropagation(); window.toggleCommandPortfolioBreakdown && window.toggleCommandPortfolioBreakdown('${safePid}')" style="background: ${isExpanded ? 'rgba(0,242,254,0.18)' : 'rgba(255,255,255,0.06)'}; border: 1px solid ${isExpanded ? 'var(--accent)' : 'var(--border-color)'}; color: ${isExpanded ? 'var(--accent)' : 'var(--text-primary)'}; font-size: 9.5px; font-weight: 700; padding: 3px 7px; border-radius: 4px; cursor: pointer;" title="Show constituent ETF breakdown">${isExpanded ? 'Hide ▲' : 'Breakdown ▼'}</button>
                                        <button type="button" onclick="event.stopPropagation(); window.location.href='tracker.html?portfolio=' + encodeURIComponent('${safePid}')" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 9.5px; font-weight: 700; padding: 3px 7px; border-radius: 4px; cursor: pointer;" title="Open in Portfolio Tracker">Tracker</button>
                                        <button type="button" onclick="event.stopPropagation(); window.openPortfolioDoctorForId && window.openPortfolioDoctorForId('${safePid}')" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 9.5px; font-weight: 700; padding: 3px 7px; border-radius: 4px; cursor: pointer;" title="Run 4-Quadrant Doctor Audit">Doctor</button>
                                        <button type="button" onclick="event.stopPropagation(); window.openStressTestForId && window.openStressTestForId('${safePid}')" style="background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.25); color: #f87171; font-size: 9.5px; font-weight: 700; padding: 3px 7px; border-radius: 4px; cursor: pointer;" title="Run Macro Stress Test">Stress</button>
                                    </td>
                                </tr>
                                ${isExpanded ? `
                                    <tr style="background: rgba(0,0,0,0.28); border-bottom: 1px solid rgba(0,242,254,0.18);">
                                        <td colspan="11" style="padding: 10px 14px;">
                                            ${constituents.length > 0 ? `
                                                <div style="font-size: 10px; font-weight: 800; color: var(--accent); text-transform: uppercase; letter-spacing: 0.4px; margin-bottom: 6px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
                                                    <span>Constituent Breakdown — ${p.name} (${constituents.length} holdings)</span>
                                                    <span style="color: var(--text-muted); font-weight: 600; text-transform: none;">Offshore: ${p.offshorePct}% (Max 45%) • Equity: ${p.equityPct}% (Max 75%)</span>
                                                </div>
                                                <table style="width: 100%; border-collapse: collapse; font-size: 10.5px;">
                                                    <thead>
                                                        <tr style="border-bottom: 1px solid rgba(255,255,255,0.08); color: var(--text-muted); font-size: 9px; text-transform: uppercase;">
                                                            <th style="padding: 5px 4px;">Ticker</th>
                                                            <th style="padding: 5px 4px;">Fund Name</th>
                                                            <th style="padding: 5px 4px;">Asset Class</th>
                                                            <th style="padding: 5px 4px; text-align: right;">Weight</th>
                                                            <th style="padding: 5px 4px; text-align: right;">Value</th>
                                                            <th style="padding: 5px 4px; text-align: right;">1D</th>
                                                            <th style="padding: 5px 4px; text-align: right;">1M</th>
                                                            <th style="padding: 5px 4px; text-align: right;">YTD</th>
                                                            <th style="padding: 5px 4px; text-align: right;">YTD Contr.</th>
                                                            <th style="padding: 5px 4px; text-align: right;">TER</th>
                                                            <th style="padding: 5px 4px; text-align: right;">Net Yield</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        ${constituents.map(c => `
                                                            <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                                                                <td style="padding: 5px 4px; font-weight: 800; color: var(--accent);">${c.ticker}</td>
                                                                <td style="padding: 5px 4px; color: var(--text-primary);">${c.name} <span style="color: var(--text-muted); font-size: 9.5px;">(${c.issuer})</span></td>
                                                                <td style="padding: 5px 4px; color: var(--text-secondary);">${c.assetClass} · ${c.geography}</td>
                                                                <td style="padding: 5px 4px; text-align: right; font-weight: 700;">${c.weightPct.toFixed(1)}%</td>
                                                                <td style="padding: 5px 4px; text-align: right; font-weight: 700; color: var(--text-primary);">${c.valueZar > 0 ? 'R ' + c.valueZar.toLocaleString() : '—'}</td>
                                                                <td style="padding: 5px 4px; text-align: right;">${fmtRet(c.r1d)}</td>
                                                                <td style="padding: 5px 4px; text-align: right;">${fmtRet(c.r1m)}</td>
                                                                <td style="padding: 5px 4px; text-align: right;">${fmtRet(c.rYtd)}</td>
                                                                <td style="padding: 5px 4px; text-align: right;">${fmtRet(c.ytdContrPct)}</td>
                                                                <td style="padding: 5px 4px; text-align: right; color: var(--text-secondary);">${c.ter.toFixed(2)}%</td>
                                                                <td style="padding: 5px 4px; text-align: right; color: #f59e0b;">${c.netYieldPct.toFixed(2)}%</td>
                                                            </tr>
                                                        `).join('')}
                                                    </tbody>
                                                </table>
                                            ` : `<div style="font-size: 11px; color: var(--text-muted); padding: 6px 0;">No constituents assigned to this portfolio yet. Open <strong>Portfolio Builder</strong> or <strong>Portfolio Tracker</strong> to add ETFs.</div>`}
                                        </td>
                                    </tr>
                                ` : ''}
                            `;
                        }).join("")}
                    </tbody>
                    ${portfolios.length > 1 ? `
                        <tfoot>
                            <tr style="border-top: 2px solid rgba(255,255,255,0.12); background: rgba(255,255,255,0.02); font-weight: 800;">
                                <td style="padding: 9px 6px; color: var(--accent);">COMBINED TOTAL (${totals.count})</td>
                                <td style="padding: 9px 6px; text-align: right; color: var(--text-primary); font-family: 'Outfit', sans-serif;">R ${totals.currentValueZar.toLocaleString()}</td>
                                <td style="padding: 9px 6px; text-align: right; color: ${totals.unrealizedGainZar >= 0 ? '#10b981' : '#ef4444'};">
                                    ${totals.costBasis > 0 ? `${totals.unrealizedGainZar >= 0 ? '+' : ''}R ${totals.unrealizedGainZar.toLocaleString()} (${totals.unrealizedGainPct}%)` : '—'}
                                </td>
                                <td style="padding: 9px 6px; text-align: right;">${fmtRet(totals.ret1d)}</td>
                                <td style="padding: 9px 6px; text-align: right;">${fmtRet(totals.ret1w)}</td>
                                <td style="padding: 9px 6px; text-align: right;">${fmtRet(totals.ret1m)}</td>
                                <td style="padding: 9px 6px; text-align: right;">${fmtRet(totals.retYtd)}</td>
                                <td style="padding: 9px 6px; text-align: right; color: #f59e0b;">R ${totals.annualNetIncomeZar.toLocaleString()}/yr</td>
                                <td style="padding: 9px 6px; text-align: center; color: var(--text-muted); font-size: 10px;">Weighted Avg</td>
                                <td style="padding: 9px 6px; text-align: center; color: var(--accent);">${totals.avgHealthScore}/100 avg</td>
                                <td style="padding: 9px 6px; text-align: right;"></td>
                            </tr>
                        </tfoot>
                    ` : ''}
                </table>
            </div>
        </section>
    `;
}

if (typeof window !== "undefined") {
    if (!window._cmdExpandedPortfolios) {
        window._cmdExpandedPortfolios = new Set();
    }

    window.toggleCommandPortfolioBreakdown = function(portfolioId) {
        const pid = String(portfolioId || "");
        if (!pid) return;
        if (window._cmdExpandedPortfolios.has(pid)) {
            window._cmdExpandedPortfolios.delete(pid);
        } else {
            window._cmdExpandedPortfolios.add(pid);
        }
        const root = document.getElementById("cmd-portfolio-executive-root");
        if (root) {
            const summary = computeAllPortfoliosCommandSummary();
            root.innerHTML = renderPortfolioExecutiveSectionHtml(summary);
            const briefingEl = document.querySelector(".daily-briefing-card");
            if (briefingEl && briefingEl.parentElement) {
                briefingEl.outerHTML = renderDailyBriefingWidget(summary);
            }
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        }
    };

    window.toggleAllCommandBreakdowns = function() {
        const summary = computeAllPortfoliosCommandSummary();
        if (window._cmdExpandedPortfolios.size > 0) {
            window._cmdExpandedPortfolios.clear();
        } else {
            summary.portfolios.forEach(p => window._cmdExpandedPortfolios.add(String(p.id)));
        }
        const root = document.getElementById("cmd-portfolio-executive-root");
        if (root) {
            root.innerHTML = renderPortfolioExecutiveSectionHtml(summary);
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        }
    };

    window.selectCommandPortfolio = function(portfolioId) {
        if (!portfolioId) return;
        if (portfolioId === "ledger" || portfolioId === "tfsa" || portfolioId === "custom") {
            const summary = computeAllPortfoliosCommandSummary();
            const found = summary.portfolios.find(p => p.id === portfolioId);
            if (found && found.allocations && Object.keys(found.allocations).length > 0) {
                state.customAllocations = { ...found.allocations };
                state.activePortfolioId = portfolioId;
            }
            renderCommandCentreView();
            return;
        }
        setActiveUserPortfolio(portfolioId);
    };

    window.openPortfolioDoctorForId = function(portfolioId) {
        const summary = computeAllPortfoliosCommandSummary();
        const found = summary.portfolios.find(p => p.id === portfolioId);
        if (window.openPortfolioDoctorModal) {
            window.openPortfolioDoctorModal(found ? found.allocations : null);
        }
    };

    window.openStressTestForId = function(portfolioId) {
        const summary = computeAllPortfoliosCommandSummary();
        const found = summary.portfolios.find(p => p.id === portfolioId);
        if (window.openStressTestModal) {
            window.openStressTestModal(found ? found.allocations : null);
        }
    };
}

/**
 * Initializes and renders the Command Centre view inside #command-centre-panel
 */
export function renderCommandCentreView() {
    const container = document.getElementById("command-centre-panel");
    if (!container) return;

    try {
        const allocations = getActiveCommandAllocations();
        const summaryData = computeAllPortfoliosCommandSummary();
        const activeSummary = summaryData.activeSummary;
        const health = activeSummary.health;
        const portfolioValue = activeSummary.currentValueZar > 0 ? activeSummary.currentValueZar : 500000;
        const executiveHtml = renderPortfolioExecutiveSectionHtml(summaryData);

        // Kick off non-blocking background hydration of Supabase Tracker transactions
        hydrateCommandCentreTrackerData();

    container.innerHTML = `
        <div class="command-centre-wrapper" style="display: flex; flex-direction: column; gap: 20px; width: 100%; box-sizing: border-box; overflow-x: hidden;">
            
            <!-- ── JSE ETF DAILY BRIEFING WIDGET ────────────────── -->
            ${renderDailyBriefingWidget(summaryData)}

            <!-- ── 1. PORTFOLIO KPI SUMMARY & PER-PORTFOLIO COMMAND MATRIX ── -->
            <div id="cmd-portfolio-executive-root">
                ${executiveHtml}
            </div>

            <!-- ── EXECUTIVE TOP 10 REPORT SUITE ─────────────────── -->
            <div id="executive-top10-suite-container" style="display: flex; flex-direction: column; gap: 12px; width: 100%;">
                <!-- Segmented Switcher -->
                <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 12px; flex-wrap: wrap; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <span style="font-size: 11px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">EXECUTIVE REPORTS:</span>
                        <div class="top10-view-mode-group" style="display: inline-flex; background: rgba(255,255,255,0.03); border: 1px solid var(--border-color); border-radius: 6px; padding: 2px;">
                            <button type="button" id="btn-top10-view-performance" class="active" onclick="window.switchExecutiveTop10Report && window.switchExecutiveTop10Report('performance')" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border: none; background: var(--accent); color: #000; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;">
                                <i data-lucide="trophy" style="width: 13px; height: 13px;"></i> Top 10 Performance (YTD • 1Y • 3Y • 5Y)
                            </button>
                            <button type="button" id="btn-top10-view-turnover" onclick="window.switchExecutiveTop10Report && window.switchExecutiveTop10Report('turnover')" style="padding: 5px 12px; font-size: 11px; font-weight: 700; border: none; background: transparent; color: var(--text-muted); border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 6px; transition: all 0.2s ease;">
                                <i data-lucide="flame" style="width: 13px; height: 13px;"></i> Top 10 by Value Traded (Monthly Flows)
                            </button>
                        </div>
                    </div>
                    <span style="font-size: 10.5px; color: var(--text-secondary);"><span id="top10-view-mode-hint">Showing historical performance returns across YTD, 1Y, 3Y, and 5Y horizons</span></span>
                </div>

                <!-- Panel 1: Performance Report -->
                <div id="panel-top10-performance" style="display: block; width: 100%;">
                    ${renderTop10ReportHtml()}
                </div>

                <!-- Panel 2: Monthly Value Traded Report -->
                <div id="panel-top10-turnover" style="display: none; width: 100%;">
                    ${renderMonthlyValueTradedReportHtml()}
                </div>
            </div>

            <!-- ── 2. QUICK ACTIONS DOCK ──────────────────────────────────────── -->
            <section class="command-quick-actions glass-box" style="padding: 10px 14px; border-radius: var(--radius-md); display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; border: 1px solid var(--border-color); width: 100%; box-sizing: border-box; overflow: visible;">
                <span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; white-space: nowrap; margin-right: 4px; display: flex; align-items: center; gap: 4px;">
                    <i data-lucide="zap" style="width: 13px; height: 13px; color: var(--accent);"></i> Actions:
                </span>
                <button type="button" class="command-action-pill" onclick="if(window.openOneClickAnalysisModal) window.openOneClickAnalysisModal();" style="background: linear-gradient(135deg, rgba(0, 242, 254, 0.18), rgba(168, 85, 247, 0.18)); border: 1px solid var(--accent); color: #fff; font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease; box-shadow: 0 0 10px rgba(0, 242, 254, 0.25);">
                    <i data-lucide="sparkles" style="width: 12px; height: 12px; color: var(--accent);"></i> Analyse Portfolio
                </button>
                <button type="button" class="command-action-pill" onclick="if(window.openRebalancingModal) window.openRebalancingModal();" style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); color: #10b981; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="git-branch" style="width: 12px; height: 12px; color: #10b981;"></i> Rebalance
                </button>
                <button type="button" class="command-action-pill" onclick="if(window.openPortfolioReportModal) window.openPortfolioReportModal();" style="background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.3); color: #38bdf8; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="file-text" style="width: 12px; height: 12px; color: #38bdf8;"></i> Portfolio Report
                </button>
                <button type="button" class="command-action-pill" onclick="if(window.openWhatIfLabModal) window.openWhatIfLabModal();" style="background: rgba(168, 85, 247, 0.12); border: 1px solid rgba(168, 85, 247, 0.35); color: #c084fc; font-size: 11px; font-weight: 700; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="shuffle" style="width: 12px; height: 12px; color: #c084fc;"></i> What-If Lab
                </button>
                <button type="button" class="command-action-pill" onclick="if(window.openMonteCarloModal) window.openMonteCarloModal();" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="trending-up" style="width: 12px; height: 12px; color: var(--accent);"></i> Monte Carlo
                </button>
                <button type="button" class="command-action-pill" onclick="if(window.openDividendIntelligenceModal) window.openDividendIntelligenceModal();" style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.35); color: #34d399; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="coins" style="width: 12px; height: 12px; color: #34d399;"></i> Dividend Intel
                </button>
                <button type="button" class="command-action-pill" onclick="if(window.openAlertsModal) window.openAlertsModal();" style="background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); color: #f59e0b; font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="bell" style="width: 12px; height: 12px; color: #f59e0b;"></i> Alerts
                </button>
                <button type="button" class="command-action-pill" onclick="window.switchTabTo('analytics')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="bar-chart-2" style="width: 12px; height: 12px; color: #00f2fe;"></i> Analyse ETF
                </button>
                <button type="button" class="command-action-pill" onclick="window.switchTabTo('portfolios')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="briefcase" style="width: 12px; height: 12px; color: #10b981;"></i> Build Portfolio
                </button>
                <button type="button" class="command-action-pill" onclick="window.switchTabTo('optimizer')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="sliders" style="width: 12px; height: 12px; color: #a855f7;"></i> Optimise Portfolio
                </button>
                <button type="button" class="command-action-pill" onclick="window.switchTabTo('backtester')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="history" style="width: 12px; height: 12px; color: #f59e0b;"></i> Backtest Strategy
                </button>
                <button type="button" class="command-action-pill" onclick="window.openStressTestModal()" style="background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); color: #ef4444; font-size: 11px; font-weight: 700; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="shield-alert" style="width: 12px; height: 12px;"></i> Stress Test
                </button>
                <button type="button" class="command-action-pill" onclick="window.switchTabTo('tracker')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="wallet" style="width: 12px; height: 12px; color: #00f2fe;"></i> Track Portfolio
                </button>
                <button type="button" class="command-action-pill" onclick="window.switchTabTo('compare')" style="background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-primary); font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 50px; cursor: pointer; display: flex; align-items: center; gap: 5px; white-space: nowrap; transition: all 0.2s ease;">
                    <i data-lucide="arrow-left-right" style="width: 12px; height: 12px; color: #38bdf8;"></i> Compare ETFs
                </button>
            </section>

            <!-- ── 3. MIDDLE DUAL-COLUMN: PRIMARY PERFORMANCE + HEALTH & ALERTS ─── -->
            <div class="command-middle-grid">
                
                <!-- Left: Primary Performance Chart & Benchmarks -->
                <div id="command-primary-chart-card" class="glass-box" style="padding: 20px; border-radius: var(--radius-md); border: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 14px; width: 100%; box-sizing: border-box; overflow: hidden; min-width: 0;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                        <div id="cmd-chart-header-group">
                            <h3 id="cmd-chart-title" style="margin: 0; font-size: 16px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="line-chart" style="width: 16px; height: 16px; color: var(--accent);"></i>
                                <span>Portfolio Performance vs Benchmark</span>
                            </h3>
                            <p id="cmd-chart-subtitle" style="margin: 2px 0 0 0; font-size: 11px; color: var(--text-muted);">Cumulative return indexed to R10,000 baseline (daily close)</p>
                        </div>
                        
                        <!-- Header Action Controls & Timeframe Selector -->
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <button id="cmd-reset-portfolio-chart-btn" type="button" onclick="window.selectCommandMarketIndex(null)" style="display: none; background: rgba(0, 242, 254, 0.12); border: 1px solid var(--accent); color: var(--accent); font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 4px; cursor: pointer; align-items: center; gap: 5px;" title="Switch back to Portfolio performance graph">
                                <i data-lucide="rotate-ccw" style="width: 12px; height: 12px;"></i> Back to Portfolio
                            </button>
                            <div class="timeframe-buttons" id="command-timeframe-buttons" style="display: flex; gap: 4px;">
                                <button class="time-btn" data-days="21">1M</button>
                                <button class="time-btn" data-days="63">3M</button>
                                <button class="time-btn" data-days="126">6M</button>
                                <button class="time-btn" data-days="180">YTD</button>
                                <button class="time-btn active" data-days="250">1Y</button>
                                <button class="time-btn" data-days="750">3Y</button>
                                <button class="time-btn" data-days="1250">5Y</button>
                            </div>
                        </div>
                    </div>

                    <!-- Benchmark Selection Bar & Strategy Controls -->
                    <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; padding: 8px 12px; background: rgba(0,0,0,0.2); border-radius: var(--radius-sm); font-size: 11px; width: 100%; box-sizing: border-box;">
                        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                            <span style="color: var(--text-muted); font-weight: 700; font-size: 11px;">Benchmarks:</span>
                            <label style="display: flex; align-items: center; gap: 4px; cursor: pointer; color: #f59e0b; font-size: 11px; font-weight: 600;" title="JSE Top 40 Total Return Benchmark">
                                <input type="checkbox" name="cmd-benchmark" value="STX40" ${activeBenchmarks.includes('STX40') ? 'checked' : ''} style="accent-color: #f59e0b; width: 12px; height: 12px;"> JSE Top 40 (STX40)
                            </label>
                            <label style="display: flex; align-items: center; gap: 4px; cursor: pointer; color: #f43f5e; font-size: 11px; font-weight: 600;" title="S&P 500 Index (ZAR) Benchmark">
                                <input type="checkbox" name="cmd-benchmark" value="SYG500" ${activeBenchmarks.includes('SYG500') ? 'checked' : ''} style="accent-color: #f43f5e; width: 12px; height: 12px;"> S&P 500 (SYG500)
                            </label>
                            <label style="display: flex; align-items: center; gap: 4px; cursor: pointer; color: #94a3b8; font-size: 11px; font-weight: 600;" title="South African Headline CPI Inflation Rate (4.4%) Baseline">
                                <input type="checkbox" name="cmd-benchmark" value="CPI" ${activeBenchmarks.includes('CPI') ? 'checked' : ''} style="accent-color: #94a3b8; width: 12px; height: 12px;"> SA CPI (4.4%)
                            </label>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                            <label style="display: flex; align-items: center; gap: 4px; font-size: 10.5px; color: var(--text-secondary); cursor: pointer; user-select: none;" title="Toggle plotting individual constituent ETF curves">
                                <input type="checkbox" id="cmd-show-all-etfs" ${showAllConstituentEtfs ? 'checked' : ''} style="accent-color: var(--accent); width: 12px; height: 12px;">
                                <span>Constituent ETFs</span>
                            </label>
                            <span style="font-size: 10px; color: var(--text-muted);">|</span>
                            <span style="font-size: 10px; color: var(--text-muted);">Strategy: <strong style="color: var(--text-primary);">${health.metricsSummary.totalHoldings} ETFs</strong></span>
                            <button type="button" onclick="window.resetCommandPortfolioToDefault()" style="background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: var(--accent); font-size: 9.5px; font-weight: 700; padding: 2px 7px; border-radius: 4px; cursor: pointer;" title="Reset to standard 4-ETF diversified model (STX40, SYG500, STXGVI, GLD)">
                                Core 4-ETF
                            </button>
                        </div>
                    </div>

                    <!-- Canvas -->
                    <div style="position: relative; height: 320px; width: 100%; box-sizing: border-box;">
                        <canvas id="commandCentreChart"></canvas>
                    </div>
                </div>

                <!-- Right: Portfolio Health Breakdown -->
                <div style="display: flex; flex-direction: column; gap: 16px; width: 100%; height: 100%; box-sizing: border-box; min-width: 0;">
                    
                    <!-- Health Factor Breakdown Card -->
                    <div class="glass-box" style="padding: 16px; border-radius: var(--radius-md); border: 1px solid var(--border-color); width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; overflow: hidden;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 8px;">
                            <h4 style="margin: 0; font-size: 13px; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="shield-check" style="width: 14px; height: 14px; color: var(--accent);"></i>
                                Health Score Factors
                            </h4>
                            <button type="button" onclick="window.openHelpDrawer('health-score')" style="background: transparent; border: none; color: var(--accent); font-size: 10px; font-weight: 700; cursor: pointer; white-space: nowrap;">
                                Methodology ⓘ
                            </button>
                        </div>

                        <!-- Progress Bars for Components -->
                        <div style="display: flex; flex-direction: column; gap: 12px; flex: 1; justify-content: center; width: 100%; box-sizing: border-box;">
                            ${renderFactorBar("Diversification", health.components?.diversification?.score || 0, health.components?.diversification?.value || "N/A")}
                            ${renderFactorBar("Concentration", health.components?.concentration?.score || 0, health.components?.concentration?.value || "N/A")}
                            ${renderFactorBar("Cost Efficiency", health.components?.costEfficiency?.score || 0, health.components?.costEfficiency?.value || "N/A")}
                            ${renderFactorBar("Risk-Adjusted", health.components?.riskQuality?.score || 0, health.components?.riskQuality?.value || "N/A")}
                            ${renderFactorBar("Income Yield", health.components?.incomeYield?.score || 0, health.components?.incomeYield?.value || "N/A")}
                            ${renderFactorBar("Geographic", health.components?.geographicBalance?.score || 0, health.components?.geographicBalance?.value || "N/A")}
                        </div>
                    </div>

                </div>

            </div>

            <!-- ── 3B. FULL-WIDTH ROW: IMPROVE YOUR PORTFOLIO + PORTFOLIO ALERTS (SIDEBAR INTACT) ─── -->
            <section class="command-insights-alerts-row">
                <!-- Improvement Recommendations ("Improve Your Portfolio") -->
                <div id="cmd-improve-portfolio-card" class="glass-box" style="padding: 16px 18px; border-radius: var(--radius-md); border: 1px solid rgba(16, 185, 129, 0.25); background: rgba(16, 185, 129, 0.02); width: 100%; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="sparkles" style="width: 14px; height: 14px; color: #10b981;"></i>
                            <h4 style="margin: 0; font-size: 12px; font-weight: 700; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                                Improve Your Portfolio
                            </h4>
                        </div>
                        <span class="badge" style="background: rgba(16, 185, 129, 0.14); color: #10b981; font-size: 9.5px; font-weight: 800; padding: 2px 7px; border-radius: 4px;">
                            ${(health.recommendations || []).length} Action${(health.recommendations || []).length === 1 ? '' : 's'}
                        </span>
                    </div>

                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; flex: 1; width: 100%; box-sizing: border-box;">
                        ${(health.recommendations || []).map(rec => `
                            <div style="padding: 11px 12px; background: rgba(0,0,0,0.2); border-radius: var(--radius-sm); border: 1px solid rgba(255,255,255,0.05); width: 100%; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; gap: 8px;">
                                <div>
                                    <div style="font-size: 11.5px; font-weight: 700; color: var(--text-primary); margin-bottom: 4px; word-break: break-word;">
                                        ${rec.title}
                                    </div>
                                    <div style="font-size: 10.5px; color: var(--text-muted); line-height: 1.45; word-break: break-word;">
                                        ${rec.desc}
                                    </div>
                                </div>
                                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                    <button type="button" onclick="window.handleImprovePortfolioAction('${rec.actionText || 'Action'}', '${rec.actionTab || 'portfolios'}')" style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #10b981; font-size: 10px; font-weight: 700; padding: 4px 9px; border-radius: 4px; cursor: pointer;">
                                        ${rec.actionText || 'Action'}
                                    </button>
                                    <button type="button" onclick="window.handleImproveSimulateChange()" style="background: transparent; border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 10px; font-weight: 600; padding: 4px 9px; border-radius: 4px; cursor: pointer;">
                                        Simulate Change
                                    </button>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <!-- Portfolio Alerts Card -->
                <div id="cmd-portfolio-alerts-card" class="glass-box" style="padding: 16px 18px; border-radius: var(--radius-md); border: 1px solid var(--border-color); width: 100%; box-sizing: border-box; overflow: hidden; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <h4 style="margin: 0; font-size: 12px; font-weight: 700; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 5px;">
                            <i data-lucide="bell" style="width: 13px; height: 13px; color: #f59e0b;"></i>
                            Portfolio Alerts
                        </h4>
                        <span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; font-size: 9.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px;">2 Active</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 8px; font-size: 10.5px; flex: 1; justify-content: flex-start; width: 100%; box-sizing: border-box;">
                        <div class="alert-item clickable" onclick="window.switchTabTo('dividends')" style="padding: 9px 12px; background: rgba(0,0,0,0.18); border-radius: var(--radius-sm); border-left: 2px solid #10b981; cursor: pointer; word-break: break-word; line-height: 1.45;">
                            <span style="font-weight: 700; color: #10b981;">💰 Dividend Approaching:</span> Satrix 40 (STX40) LDT approaching on next cycle.
                        </div>
                        <div class="alert-item clickable" onclick="window.switchTabTo('sens')" style="padding: 9px 12px; background: rgba(0,0,0,0.18); border-radius: var(--radius-sm); border-left: 2px solid #38bdf8; cursor: pointer; word-break: break-word; line-height: 1.45;">
                            <span style="font-weight: 700; color: #38bdf8;">📢 SENS Notice:</span> Satrix issues updated quarterly factsheets.
                        </div>
                    </div>
                </div>
            </section>

            <!-- ── 4. INSTITUTIONAL WORKSTATION ACTION DOCK ────────────────── -->
            <section class="command-quick-dock glass-box" style="padding: 14px 18px; border-radius: var(--radius-md); border: 1px solid rgba(0, 242, 254, 0.2); background: rgba(0, 242, 254, 0.02); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px;">
                <div style="display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="zap" style="width: 14px; height: 14px; color: var(--accent);"></i>
                    <span style="font-size: 11px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">Institutional Workstation Quick Launch:</span>
                </div>
                <div style="display: flex; flex-wrap: wrap; gap: 8px;">
                    <button type="button" onclick="window.openCostAnalyserModal && window.openCostAnalyserModal(${portfolioValue})" class="action-btn" style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); color: #10b981; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="percent" style="width: 12px; height: 12px;"></i> Fee Drag Analyser
                    </button>
                    <button type="button" onclick="window.openMonteCarloModal && window.openMonteCarloModal({ initialCapital: ${portfolioValue} })" class="action-btn" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="dices" style="width: 12px; height: 12px;"></i> Monte Carlo 1,000 Runs
                    </button>
                    <button type="button" onclick="window.renderScenarioBuilderModal && window.renderScenarioBuilderModal()" class="action-btn" style="background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); color: #f59e0b; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="shield-alert" style="width: 12px; height: 12px;"></i> Scenario &amp; Stress Studio
                    </button>
                    <button type="button" onclick="window.openResearchCopilotModal && window.openResearchCopilotModal()" class="action-btn" style="background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.3); color: #c084fc; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="bot" style="width: 12px; height: 12px;"></i> Research Copilot
                    </button>
                    <button type="button" onclick="window.renderResearchWorkspaceModal && window.renderResearchWorkspaceModal()" class="action-btn" style="background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;">
                        <i data-lucide="file-text" style="width: 12px; height: 12px;"></i> Research Notes
                    </button>
                </div>
            </section>

        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Initialize Top 10 Leaderboard & Monthly Value Traded Reports in Command Centre
    try {
        initTop10Report();
        renderTop10Report();
        initMonthlyValueTradedReport();
    } catch (e) {
        console.warn("[commandCentre] Top 10 report init:", e);
    }

    // Attach timeframe button listeners
    const tfBtns = container.querySelectorAll("#command-timeframe-buttons .time-btn");
    tfBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            tfBtns.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            activeTimeframeDays = parseInt(btn.dataset.days, 10);
            renderCommandChart();
        });
    });

    // Attach benchmark listeners (checkboxes for multi-benchmark comparison)
    const bmarkInputs = container.querySelectorAll("input[name='cmd-benchmark']");
    bmarkInputs.forEach(input => {
        input.addEventListener("change", () => {
            const val = input.value;
            if (input.checked) {
                if (!activeBenchmarks.includes(val)) activeBenchmarks.push(val);
            } else {
                activeBenchmarks = activeBenchmarks.filter(b => b !== val);
            }
            renderCommandChart();
        });
    });

    // Attach Show All ETFs toggle listener
    const toggleEtfCheckbox = container.querySelector("#cmd-show-all-etfs");
    if (toggleEtfCheckbox) {
        toggleEtfCheckbox.checked = showAllConstituentEtfs;
        toggleEtfCheckbox.addEventListener("change", (e) => {
            showAllConstituentEtfs = e.target.checked;
            renderCommandChart();
        });
    }

    // Render the chart
    renderCommandChart();
    } catch (renderErr) {
        console.error("[CommandCentre] Render error:", renderErr);
        container.innerHTML = `
            <div style="padding: 30px; text-align: center; background: rgba(239, 68, 68, 0.05); border: 1px solid rgba(239, 68, 68, 0.2); border-radius: 12px; margin: 20px 0;">
                <i data-lucide="alert-triangle" style="width: 36px; height: 36px; color: #ef4444; margin-bottom: 12px;"></i>
                <h3 style="color: #ef4444; margin: 0 0 8px 0; font-size: 18px;">Command Centre Initialization</h3>
                <p style="color: var(--text-muted); font-size: 13px; max-width: 500px; margin: 0 auto 16px auto;">
                    We encountered an issue preparing the portfolio analytics dashboard.
                </p>
                <div style="display: flex; justify-content: center; gap: 10px;">
                    <button type="button" onclick="window.resetCommandPortfolioToDefault()" class="action-btn" style="background: var(--accent); color: #000; font-weight: 700; padding: 8px 16px; border-radius: 8px;">
                        Reset to Core 4-ETF Model
                    </button>
                    <button type="button" onclick="window.renderCommandCentreView()" class="action-btn" style="background: rgba(255,255,255,0.08); color: var(--text-primary); font-weight: 600; padding: 8px 16px; border-radius: 8px;">
                        Retry
                    </button>
                </div>
            </div>
        `;
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }
}

function renderFactorBar(label, score = 0, valueText = "N/A") {
    let barColor = "#10b981";
    const numScore = Number(score) || 0;
    if (numScore <= 0) barColor = "var(--text-muted)";
    else if (numScore < 60) barColor = "#ef4444";
    else if (numScore < 75) barColor = "#f59e0b";

    return `
        <div style="display: flex; flex-direction: column; gap: 3px; width: 100%; box-sizing: border-box;">
            <div style="display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; gap: 6px;">
                <span style="color: var(--text-secondary); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${label}</span>
                <div style="display: flex; align-items: baseline; gap: 3px; flex-shrink: 0;">
                    <span style="color: ${barColor}; font-weight: 800; font-size: 11.5px; font-family: 'Outfit', sans-serif;">${numScore}</span>
                    <span style="font-size: 9px; color: var(--text-muted); font-weight: 600;">/100</span>
                </div>
            </div>
            <div style="width: 100%; height: 5px; background: rgba(255,255,255,0.06); border-radius: 4px; overflow: hidden;">
                <div style="width: ${numScore}%; height: 100%; background: ${barColor}; border-radius: 4px; transition: width 0.3s ease;"></div>
            </div>
            <div style="font-size: 9px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${valueText}">
                ${valueText}
            </div>
        </div>
    `;
}

function renderCommandChart() {
    const canvas = document.getElementById("commandCentreChart");
    if (!canvas || !window.Chart) return;

    if (commandChartInstance) {
        commandChartInstance.destroy();
        commandChartInstance = null;
    }

    try {
        const allEtfs = window.etfs || state.etfs || [];
        const hasCustomAllocations = state.customAllocations && Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0;
        const allocations = hasCustomAllocations 
            ? state.customAllocations 
            : { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
        const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);

    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    const len = activeTimeframeDays;

    // Generate date labels
    const labels = [];
    const now = new Date();
    for (let i = len - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - (i * 1.4));
        labels.push(d.toISOString().split('T')[0]);
    }

    const baseline = 10000;

    // 1. Build portfolio synthesized curve
    const portfolioCurve = [];
    for (let i = 0; i < len; i++) {
        let weightedIndex = 0;
        tickers.forEach(t => {
            const etf = allEtfs.find(e => e.ticker === t);
            const w = (Number(allocations[t]) || 0) / totalWeight;
            if (etf && etf.history && etf.history.length > 0) {
                const hist = etf.history;
                const p = hist[Math.max(0, hist.length - len + i)] || hist[0];
                const baseP = hist[Math.max(0, hist.length - len)] || hist[0];
                weightedIndex += w * (p / baseP);
            } else {
                // Synthetic growth curve fallback
                const dailyReturn = 0.00045 + (Math.sin(i / 15) * 0.003);
                weightedIndex += w * (1 + (dailyReturn * i));
            }
        });
        portfolioCurve.push(parseFloat((baseline * weightedIndex).toFixed(2)));
    }

    // 2. Build Individual Constituent ETF Curves (plotting ALL ETFs in active strategy)
    const etfColors = [
        '#a855f7', // purple
        '#10b981', // emerald
        '#38bdf8', // sky blue
        '#ec4899', // pink
        '#eab308', // yellow
        '#f97316', // orange
        '#06b6d4', // cyan
        '#8b5cf6'  // violet
    ];

    const etfDatasets = tickers.map((t, idx) => {
        const etf = allEtfs.find(e => e.ticker === t);
        const curve = [];
        for (let i = 0; i < len; i++) {
            if (etf && etf.history && etf.history.length > 0) {
                const hist = etf.history;
                const p = hist[Math.max(0, hist.length - len + i)] || hist[0];
                const baseP = hist[Math.max(0, hist.length - len)] || hist[0];
                curve.push(parseFloat((baseline * (p / baseP)).toFixed(2)));
            } else {
                const dailyReturn = 0.0004 + (Math.sin(i / 16 + idx) * 0.0028);
                curve.push(parseFloat((baseline * (1 + (dailyReturn * i))).toFixed(2)));
            }
        }
        return {
            label: `${t} (${allocations[t]}%)`,
            data: curve,
            borderColor: etfColors[idx % etfColors.length],
            borderWidth: 1.6,
            borderDash: [3, 2],
            fill: false,
            tension: 0.15,
            pointRadius: 0,
            pointHoverRadius: 4,
            hidden: !showAllConstituentEtfs
        };
    });

    // 3. Build Benchmark Curves for all active benchmarks
    const benchmarkConfigs = [
        {
            key: 'STX40',
            label: 'JSE Top 40 (STX40 Benchmark)',
            color: '#f59e0b', // gold / amber
            dash: [6, 4]
        },
        {
            key: 'SYG500',
            label: 'S&P 500 (SYG500 Benchmark)',
            color: '#f43f5e', // coral rose
            dash: [4, 4]
        },
        {
            key: 'CPI',
            label: 'SA CPI Inflation Baseline (4.4%)',
            color: '#94a3b8', // slate gray
            dash: [2, 3]
        }
    ];

    const benchmarkDatasets = [];
    benchmarkConfigs.forEach(cfg => {
        if (!activeBenchmarks.includes(cfg.key)) return;

        const curve = [];
        if (cfg.key === 'CPI') {
            const annualRate = 0.044;
            for (let i = 0; i < len; i++) {
                const dailyRate = Math.pow(1 + annualRate, i / 250);
                curve.push(parseFloat((baseline * dailyRate).toFixed(2)));
            }
        } else {
            const bmarkEtf = allEtfs.find(e => e.ticker === cfg.key);
            for (let i = 0; i < len; i++) {
                if (bmarkEtf && bmarkEtf.history && bmarkEtf.history.length > 0) {
                    const hist = bmarkEtf.history;
                    const p = hist[Math.max(0, hist.length - len + i)] || hist[0];
                    const baseP = hist[Math.max(0, hist.length - len)] || hist[0];
                    curve.push(parseFloat((baseline * (p / baseP)).toFixed(2)));
                } else {
                    const rate = cfg.key === 'STX40' ? 0.00038 : 0.00055;
                    const wave = cfg.key === 'STX40' ? Math.sin(i / 18) * 0.003 : Math.sin(i / 14) * 0.0025;
                    curve.push(parseFloat((baseline * (1 + (rate + wave) * i)).toFixed(2)));
                }
            }
        }

        benchmarkDatasets.push({
            label: cfg.label,
            data: curve,
            borderColor: cfg.color,
            borderWidth: 2,
            borderDash: cfg.dash,
            fill: false,
            tension: 0.15,
            pointRadius: 0,
            pointHoverRadius: 4
        });
    });

    const isDark = document.documentElement.getAttribute("data-theme") !== "light";

    let allDatasets = [];

    if (activeCommandIndexId) {
        // Selected Index Mode:
        const seriesObj = (typeof getIndexHistorySeries === "function") 
            ? getIndexHistorySeries(activeCommandIndexId, len) 
            : (window.getIndexHistorySeries ? window.getIndexHistorySeries(activeCommandIndexId, len) : null);
        
        const overviewItems = (typeof getMarketOverviewData === "function") 
            ? getMarketOverviewData() 
            : (window.getMarketOverviewData ? window.getMarketOverviewData() : []);
        const activeMeta = overviewItems.find(i => i.id === activeCommandIndexId) || { name: activeCommandIndexId.toUpperCase(), symbol: activeCommandIndexId };
        const indexCurve = (seriesObj && Array.isArray(seriesObj.normalizedCurve)) ? seriesObj.normalizedCurve : portfolioCurve;

        allDatasets = [
            {
                label: `${activeMeta.name} (${activeMeta.symbol})`,
                data: indexCurve,
                borderColor: '#00f2fe',
                backgroundColor: 'rgba(0, 242, 254, 0.08)',
                borderWidth: 3.2,
                fill: true,
                tension: 0.15,
                pointRadius: 0,
                pointHoverRadius: 5
            },
            {
                label: 'Your Active Portfolio',
                data: portfolioCurve,
                borderColor: '#10b981',
                borderWidth: 2,
                borderDash: [5, 4],
                fill: false,
                tension: 0.15,
                pointRadius: 0,
                pointHoverRadius: 4
            },
            ...benchmarkDatasets
        ];
    } else {
        allDatasets = [
            {
                label: 'Your Portfolio (Total)',
                data: portfolioCurve,
                borderColor: '#00f2fe',
                backgroundColor: 'rgba(0, 242, 254, 0.04)',
                borderWidth: 2.8,
                fill: true,
                tension: 0.15,
                pointRadius: 0,
                pointHoverRadius: 5
            },
            ...etfDatasets,
            ...benchmarkDatasets
        ];
    }

    commandChartInstance = new window.Chart(canvas, {
        type: 'line',
        data: {
            labels,
            datasets: allDatasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: {
                    position: 'top',
                    align: 'end',
                    labels: {
                        color: isDark ? '#94a3b8' : '#475569',
                        boxWidth: 12,
                        font: { family: 'Outfit', size: 10.5 },
                        usePointStyle: true,
                        pointStyle: 'line'
                    }
                },
                tooltip: {
                    callbacks: {
                        label: (ctx) => `${ctx.dataset.label}: R ${Number(ctx.raw).toLocaleString()} (${(((ctx.raw - baseline) / baseline) * 100).toFixed(2)}%)`
                    }
                }
            },
            scales: {
                x: {
                    grid: { color: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)' },
                    ticks: {
                        color: isDark ? '#64748b' : '#94a3b8',
                        maxTicksLimit: 7,
                        font: { family: 'Outfit', size: 10 }
                    }
                },
                y: {
                    grid: { color: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.05)' },
                    ticks: {
                        color: isDark ? '#64748b' : '#94a3b8',
                        font: { family: 'Outfit', size: 10 },
                        callback: (val) => `R ${val.toLocaleString()}`
                    }
                }
            }
        }
    });
    } catch (chartErr) {
        console.warn("[CommandCentre] Chart rendering warning:", chartErr);
    }

    if (window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

export function updateCommandChartHeader() {
    const titleEl = document.getElementById("cmd-chart-title");
    const subEl = document.getElementById("cmd-chart-subtitle");
    const resetBtn = document.getElementById("cmd-reset-portfolio-chart-btn");
    
    if (!titleEl || !subEl) return;

    if (activeCommandIndexId) {
        const items = typeof getMarketOverviewData === "function" ? getMarketOverviewData() : (window.getMarketOverviewData ? window.getMarketOverviewData() : []);
        const item = items.find(i => i.id === activeCommandIndexId);
        const name = item ? item.name : activeCommandIndexId.toUpperCase();
        const symbol = item ? item.symbol : "";
        const levelStr = item ? item.levelStr : "";
        const changePct = (item && typeof item.changePct === "number") ? item.changePct : 0;
        const sign = changePct >= 0 ? "+" : "";

        titleEl.innerHTML = `
            <i data-lucide="trending-up" style="width: 16px; height: 16px; color: var(--accent);"></i>
            <span>${name} (${symbol}) Trajectory</span>
        `;
        subEl.innerHTML = `
            Current Level: <strong style="color: var(--text-primary);">${levelStr}</strong> (<span style="color: ${changePct >= 0 ? '#10b981' : '#ef4444'}; font-weight: 700;">${sign}${changePct.toFixed(2)}%</span>) · Daily trajectory indexed to R10,000 baseline
        `;
        if (resetBtn) resetBtn.style.display = "inline-flex";
    } else {
        titleEl.innerHTML = `
            <i data-lucide="line-chart" style="width: 16px; height: 16px; color: var(--accent);"></i>
            <span>Portfolio Performance vs Benchmark</span>
        `;
        subEl.innerHTML = `Cumulative return indexed to R10,000 baseline (daily close)`;
        if (resetBtn) resetBtn.style.display = "none";
    }

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
}
window.updateCommandChartHeader = updateCommandChartHeader;

export function selectCommandMarketIndex(indexId) {
    if (activeCommandIndexId === indexId) {
        activeCommandIndexId = null;
    } else {
        activeCommandIndexId = indexId;
    }
    window.activeCommandIndexId = activeCommandIndexId;
    if (typeof state !== "undefined" && state) {
        state.activeCommandIndexId = activeCommandIndexId;
    }

    // 1. Update market overview grid in Command Centre if present
    const gridContainer = document.getElementById("cmd-market-overview-container");
    if (gridContainer) {
        gridContainer.innerHTML = renderMarketOverviewGridHtml();
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }

    // 3. Sync macro chart in Macro Hub
    if (typeof window.switchMacroBenchmarkMode === "function") {
        const modeMap = {
            "top40": "JSE40",
            "jse40": "JSE40",
            "alsi": "ALSI",
            "usdzar": "USDZAR",
            "eurzar": "EURZAR",
            "gold": "GOLD",
            "global-eq": "GLOBALEQ",
            "globaleq": "GLOBALEQ",
            "midcap": "MIDCAP",
            "smallcap": "SMALLCAP",
            "property": "PROPERTY",
            "global-bond": "GLOBALBOND",
            "globalbond": "GLOBALBOND",
            "nasdaq": "NASDAQ",
            "dow": "DOW",
            "eurusd": "EURUSD",
            "gbpzar": "GBPZAR",
            "silver": "SILVER",
            "sacpi": "SACPI"
        };
        const rawKey = String(activeCommandIndexId || '').toLowerCase().trim();
        const cleanKey = rawKey.replace(/[^a-z0-9]/g, '');
        const targetMode = activeCommandIndexId
            ? (modeMap[rawKey] || modeMap[cleanKey] || String(activeCommandIndexId).toUpperCase())
            : "JSE40";
        try {
            window.switchMacroBenchmarkMode(targetMode);
        } catch (e) {
            console.warn("[commandCentre] Macro mode switch warning:", e);
        }
    }

    // 4. Update chart title and subtitle in Command Centre
    if (typeof updateCommandChartHeader === "function") {
        updateCommandChartHeader();
    }

    // 5. Re-render the Command Centre primary chart if present
    if (typeof renderCommandChart === "function" && document.getElementById("commandCentreChart")) {
        renderCommandChart();
    }

    // 5b. Re-render performanceChart if present
    if (typeof window.drawComparisonChart === "function" && document.getElementById("performanceChart")) {
        window.drawComparisonChart();
    }

    // 6. Smooth scroll chart into view if an index was selected
    if (activeCommandIndexId) {
        const chartCard = document.getElementById("command-primary-chart-card") || document.getElementById("sens-usdzar-card");
        if (chartCard) {
            chartCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
}
window.selectCommandMarketIndex = selectCommandMarketIndex;


// Global reset to standard flagship 4-ETF benchmark portfolio
window.resetCommandPortfolioToDefault = function() {
    state.customAllocations = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
    try {
        localStorage.setItem("customAllocations", JSON.stringify(state.customAllocations));
    } catch (e) {}
    renderCommandCentreView();
};

// Global modal trigger for Data Quality & Provenance
window.openDataQualityModal = openDataQualityModal;

// Global modal trigger for Health Score
window.openHealthScoreModal = function(portfolioIdOrAlloc = null) {
    let targetAlloc = state.customAllocations;
    let titleSuffix = "";

    if (typeof portfolioIdOrAlloc === "string" && portfolioIdOrAlloc.trim()) {
        const summary = computeAllPortfoliosCommandSummary();
        const found = summary.portfolios.find(p => p.id === portfolioIdOrAlloc);
        if (found) {
            targetAlloc = found.allocations;
            titleSuffix = ` · ${found.name}`;
        }
    } else if (portfolioIdOrAlloc && typeof portfolioIdOrAlloc === "object") {
        targetAlloc = portfolioIdOrAlloc;
    }

    const content = renderHealthScoreDetailModalHtml(targetAlloc);
    if (window.openHelpDrawerWithContent) {
        window.openHelpDrawerWithContent(`Portfolio Health Methodology & 9 Factors${titleSuffix}`, content);
    } else if (window.openHelpDrawer) {
        window.openHelpDrawer("health-score");
    }
};
window.openHealthModal = window.openHealthScoreModal;

// Global modal trigger for Portfolio Doctor 4-Quadrant Diagnostics
window.openPortfolioDoctorModal = function(customAlloc = null) {
    let allocations = (customAlloc && typeof customAlloc === "object" && Object.keys(customAlloc).filter(t => (customAlloc[t] || 0) > 0).length > 0)
        ? customAlloc
        : null;

    if (!allocations && window.state) {
        if (state.activePortfolioId && state.namedPortfolios && state.namedPortfolios[state.activePortfolioId]) {
            allocations = state.namedPortfolios[state.activePortfolioId].allocations;
        } else if (state.activePortfolioId && state.portfolios) {
            const p = state.portfolios.find(x => x.id === state.activePortfolioId);
            if (p && p.allocations) allocations = p.allocations;
        } else if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
            allocations = state.customAllocations;
        }
    }

    if (!allocations) {
        allocations = getActiveCommandAllocations();
    }

    let content = "";
    if (typeof renderPortfolioDoctorModalHtml === "function") {
        content = renderPortfolioDoctorModalHtml(allocations);
    } else if (typeof window.renderPortfolioDoctorModalHtml === "function") {
        content = window.renderPortfolioDoctorModalHtml(allocations);
    }

    if (window.openHelpDrawerWithContent) {
        window.openHelpDrawerWithContent("Portfolio Doctor · 4-Quadrant Diagnostic Audit", content);
    }
};

// Global modal trigger for Stress Test
window.openStressTestModal = function(customAlloc = null) {
    let allocations = (customAlloc && typeof customAlloc === "object" && Object.keys(customAlloc).filter(t => (customAlloc[t] || 0) > 0).length > 0)
        ? customAlloc
        : null;

    if (!allocations && window.state) {
        if (state.activePortfolioId && state.namedPortfolios && state.namedPortfolios[state.activePortfolioId]) {
            allocations = state.namedPortfolios[state.activePortfolioId].allocations;
        } else if (state.activePortfolioId && state.portfolios) {
            const p = state.portfolios.find(x => x.id === state.activePortfolioId);
            if (p && p.allocations) allocations = p.allocations;
        } else if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
            allocations = state.customAllocations;
        }
    }

    if (!allocations) {
        allocations = getActiveCommandAllocations();
    }
    window.activeStressAllocations = allocations;

    const initialScenarioId = (Array.isArray(MACRO_SCENARIOS) && MACRO_SCENARIOS.length > 0) ? MACRO_SCENARIOS[0].id : "sa_equity_crash";
    const sim = runScenarioSimulation(initialScenarioId, allocations, 500000);
    const content = `
        <div style="padding: 10px;">
            <div style="margin-bottom: 14px;">
                <h3 style="margin: 0; font-size: 15px; font-weight: 700; color: #ef4444;">Portfolio Stress Test Simulation</h3>
                <p style="margin: 3px 0 0 0; font-size: 11px; color: var(--text-muted);">Simulate extreme macroeconomic shocks and historical financial crises with your active portfolio.</p>
            </div>

            <!-- Scenario Selection Dropdown -->
            <div style="margin-bottom: 14px;">
                <label style="font-size: 11px; font-weight: 700; color: var(--text-secondary); display: block; margin-bottom: 4px;">Select Shock Scenario:</label>
                <select id="stress-scenario-select" onchange="window.updateStressTestModal(this.value)" style="width: 100%; padding: 8px; background: var(--bg-panel); border: 1px solid var(--border-color); color: var(--text-primary); border-radius: 6px; font-size: 12px; font-family: inherit;">
                    <optgroup label="Hypothetical Macro Shocks">
                        ${MACRO_SCENARIOS.map(s => `<option value="${s.id}">${s.name}</option>`).join('')}
                    </optgroup>
                    <optgroup label="Historical Crisis Replays">
                        ${HISTORICAL_CRISES.map(s => `<option value="${s.id}">${s.name} (${s.period})</option>`).join('')}
                    </optgroup>
                </select>
            </div>

            <div id="stress-test-results-body">
                ${renderStressTestResults(sim)}
            </div>
        </div>
    `;
    if (window.openHelpDrawerWithContent) {
        window.openHelpDrawerWithContent("Portfolio Stress Testing", content);
    }
};

window.updateStressTestModal = function(scenarioId) {
    const allocations = window.activeStressAllocations || getActiveCommandAllocations();
    const sim = runScenarioSimulation(scenarioId, allocations, 500000);
    const body = document.getElementById("stress-test-results-body");
    if (body) {
        body.innerHTML = renderStressTestResults(sim);
        if (window.lucide) window.lucide.createIcons();
    }
};

window.launchBacktesterWithAllocations = function(alloc) {
    const targetAlloc = alloc || window.activeStressAllocations || getActiveCommandAllocations();
    if (targetAlloc) {
        saveCustomAllocations(targetAlloc);
        if (typeof window.setBacktestAllocations === "function") {
            window.setBacktestAllocations(targetAlloc);
        }
    }
    if (typeof window.closeHelpDrawer === "function") {
        window.closeHelpDrawer();
    }
    if (typeof window.closeCommandGlobalModal === "function") {
        window.closeCommandGlobalModal();
    }
    if (typeof window.switchTabTo === "function") {
        window.switchTabTo("backtester");
    } else if (typeof window.activateTabAndPanel === "function") {
        window.activateTabAndPanel("backtester");
    } else {
        window.location.href = "backtester.html";
    }
};

window.handleImprovePortfolioAction = function(actionText, actionTab) {
    const allocations = getActiveCommandAllocations();
    saveCustomAllocations(allocations);
    if (typeof window.setBacktestAllocations === "function") {
        window.setBacktestAllocations(allocations);
    }

    const lower = (actionText || "").toLowerCase();
    if (lower.includes("stress test")) {
        window.openStressTestModal(allocations);
    } else {
        if (typeof window.switchTabTo === "function") {
            window.switchTabTo(actionTab || "portfolios");
        }
    }
};

window.handleImproveSimulateChange = function() {
    const allocations = getActiveCommandAllocations();
    saveCustomAllocations(allocations);
    if (state) {
        state.optimizerSelectedTickers = Object.keys(allocations);
    }
    if (typeof window.openWhatIfLabModal === "function") {
        window.openWhatIfLabModal(allocations);
    } else if (typeof window.switchTabTo === "function") {
        window.switchTabTo("optimizer");
    }
};

function renderStressTestResults(sim) {
    if (!sim) {
        return `<div style="padding: 20px; text-align: center; color: var(--text-muted);">No simulation data available.</div>`;
    }
    window.activeLastStressSim = sim;

    const returnPct = Number(sim.portfolioReturnPct !== undefined ? sim.portfolioReturnPct : (sim.percentageImpact || 0));
    const isPositive = sim.isPositive !== undefined ? sim.isPositive : (returnPct >= 0);
    const color = isPositive ? "#10b981" : "#ef4444";
    
    const impactZar = Number(sim.totalImpactZar !== undefined ? sim.totalImpactZar : (sim.netImpactZar || 0));
    const postShockVal = Number(sim.projectedValue !== undefined ? sim.projectedValue : (sim.postShockValue || 0));
    const baseVal = Number(sim.portfolioBaseValue !== undefined ? sim.portfolioBaseValue : (sim.baseValue || 500000));
    const description = sim.description || (sim.scenario && sim.scenario.description) || "Hypothetical macroeconomic shock simulation.";
    const constituents = Array.isArray(sim.constituentImpacts) ? sim.constituentImpacts : [];

    return `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px;">
            <div style="padding: 12px; background: rgba(0,0,0,0.2); border-radius: 6px; border: 1px solid var(--border-color);">
                <span style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Simulated Impact</span>
                <div style="font-size: 20px; font-weight: 800; color: ${color}; font-family: 'Outfit', sans-serif;">
                    ${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(1)}%
                </div>
                <div style="font-size: 11px; color: ${color}; font-weight: 600;">
                    ${impactZar >= 0 ? '+' : ''}R ${Math.round(impactZar).toLocaleString()}
                </div>
            </div>
            <div style="padding: 12px; background: rgba(0,0,0,0.2); border-radius: 6px; border: 1px solid var(--border-color);">
                <span style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Post-Shock Value</span>
                <div style="font-size: 20px; font-weight: 800; color: var(--text-primary); font-family: 'Outfit', sans-serif;">
                    R ${Math.round(postShockVal).toLocaleString()}
                </div>
                <div style="font-size: 11px; color: var(--text-muted);">From R ${Math.round(baseVal).toLocaleString()} base</div>
            </div>
        </div>

        <div style="padding: 10px; background: rgba(255,255,255,0.03); border-radius: 6px; font-size: 11px; color: var(--text-secondary); margin-bottom: 12px; line-height: 1.4;">
            <strong>Scenario Impact Profile:</strong> ${description}
            ${sim.assumptions ? `<div style="margin-top: 4px; font-size: 10px; color: var(--text-muted);"><strong>Asset Shocks:</strong> ${sim.assumptions}</div>` : ''}
            ${sim.historicalPrecedent || sim.historicalNotes ? `<div style="margin-top: 3px; font-size: 10px; color: #a5b4fc;"><strong>Historical Precedent:</strong> ${sim.historicalPrecedent || sim.historicalNotes}</div>` : ''}
        </div>

        <h5 style="margin: 0 0 8px 0; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Constituent Impact Breakdown</h5>
        <div style="display: flex; flex-direction: column; gap: 6px; max-height: 220px; overflow-y: auto; padding-right: 4px;">
            ${constituents.map(c => {
                const shock = Number(c.shockPct !== undefined ? c.shockPct : (c.expectedChangePct || 0));
                const zarChange = Number(c.impactZar !== undefined ? c.impactZar : (c.zarValueChange || 0));
                const weight = Number(c.weight || 0);
                return `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; background: rgba(0,0,0,0.15); border-radius: 4px; font-size: 11px;">
                    <div>
                        <strong style="color: var(--text-primary);">${c.ticker}</strong>
                        <span style="color: var(--text-muted); font-size: 10px; margin-left: 4px;">(${weight.toFixed(1)}%)</span>
                        ${c.assetClass ? `<span style="font-size: 9.5px; color: var(--text-secondary); margin-left: 6px;">${c.assetClass}</span>` : ''}
                    </div>
                    <div style="text-align: right;">
                        <span style="font-weight: 700; color: ${shock >= 0 ? '#10b981' : '#ef4444'};">
                            ${shock >= 0 ? '+' : ''}${shock.toFixed(1)}%
                        </span>
                        <span style="font-size: 10px; color: var(--text-muted); margin-left: 6px;">
                            (${zarChange >= 0 ? '+' : ''}R ${Math.round(zarChange).toLocaleString()})
                        </span>
                    </div>
                </div>
            `;}).join('')}
        </div>

        <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; gap: 8px;">
            <button type="button" onclick="window.exportActiveStressTestCsv && window.exportActiveStressTestCsv()" style="background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); font-size: 11px; font-weight: 700; padding: 5px 11px; border-radius: 4px; cursor: pointer; display: flex; align-items: center; gap: 4px;">
                <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Stress CSV
            </button>
            <button type="button" onclick="window.launchBacktesterWithAllocations()" style="background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.3); color: #10b981; font-size: 11px; font-weight: 700; padding: 5px 11px; border-radius: 4px; cursor: pointer;">
                Full Historical Backtest →
            </button>
        </div>
    `;
}

window.exportActiveStressTestCsv = function() {
    if (window.exportScenarioAuditCsv && window.activeLastStressSim) {
        window.exportScenarioAuditCsv(window.activeLastStressSim);
    }
};

// Global modal close helper for Command Centre drawers
window.closeCommandGlobalModal = function(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    const modal = document.getElementById("command-global-modal");
    if (modal) {
        modal.classList.add("hide");
        modal.style.setProperty("display", "none", "important");
    }
};

// Global modal display helper for Command Centre drawers
window.openHelpDrawerWithContent = function(title, content) {
    let modal = document.getElementById("command-global-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "command-global-modal";
        modal.className = "auth-modal-overlay hide";
        modal.style.cssText = "position:fixed; inset:0; z-index:10008; background:rgba(0,0,0,0.8); backdrop-filter:blur(8px); display:none; align-items:center; justify-content:center; padding:16px;";
        modal.innerHTML = `
            <div class="glass-box" style="position:relative; width:100%; max-width:880px; max-height:88vh; display:flex; flex-direction:column; border-radius:var(--radius-lg, 16px); border:1px solid var(--border-color); background:var(--bg-panel); box-shadow:0 24px 60px rgba(0,0,0,0.8); overflow:hidden; animation:modalPopIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);">
                <div style="display:flex; justify-content:space-between; align-items:center; padding:16px 20px; border-bottom:1px solid var(--border-color); background:rgba(255,255,255,0.02);">
                    <h3 id="cmd-modal-title" style="margin:0; font-size:15px; font-weight:800; color:var(--text-primary); text-transform:uppercase; letter-spacing:0.5px;"></h3>
                    <button type="button" id="btn-close-cmd-modal" onclick="window.closeCommandGlobalModal(event)" style="background:rgba(255,255,255,0.08); border:1px solid var(--border-color); color:var(--text-primary); cursor:pointer; font-size:16px; width:32px; height:32px; border-radius:50%; display:flex; align-items:center; justify-content:center; transition:all 0.2s ease; z-index:10;" title="Close (Esc)" aria-label="Close dialog">✕</button>
                </div>
                <div id="cmd-modal-body" style="padding:16px 20px; overflow-y:auto; flex:1;"></div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.addEventListener("click", (e) => {
            if (e.target === modal) {
                window.closeCommandGlobalModal(e);
            }
        });

        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && modal && !modal.classList.contains("hide")) {
                window.closeCommandGlobalModal(e);
            }
        });
    }

    const titleEl = modal.querySelector("#cmd-modal-title");
    const bodyEl = modal.querySelector("#cmd-modal-body");
    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.innerHTML = content;

    modal.classList.remove("hide");
    modal.style.setProperty("display", "flex", "important");
    if (window.lucide) window.lucide.createIcons();
};

window.renderCommandCentreView = renderCommandCentreView;

/**
 * Patch only the YTD KPI card in-place with live ETF data.
 * Call this after ETF data (rYtd / history) is available without triggering a full re-render.
 */
export function refreshCommandCentreYtd() {
    // Real data just arrived — bust the briefing cache so gainers/laggards
    // re-rank from confirmed DB prices on the next Command Centre render.
    if (window.bustBriefingCache) window.bustBriefingCache();

    const allEtfs = window.etfs || state.etfs || [];
    if (allEtfs.length === 0) return;

    // Refresh executive KPI strip & per-portfolio matrix first (even if active portfolio has 0 constituents)
    const execRoot = document.getElementById("cmd-portfolio-executive-root");
    if (execRoot) {
        const summary = computeAllPortfoliosCommandSummary();
        execRoot.innerHTML = renderPortfolioExecutiveSectionHtml(summary);
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }

    const valueEl     = document.getElementById("cmd-ytd-value");
    const benchmarkEl = document.getElementById("cmd-ytd-benchmark");
    const iconEl      = document.getElementById("cmd-ytd-icon");
    if (!valueEl || !benchmarkEl) return; // card not rendered yet — skip

    const hasCustomAllocations = state.customAllocations &&
        Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0;
    const allocations = hasCustomAllocations
        ? state.customAllocations
        : { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };

    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    let weightedYtd = 0;
    let ytdCoverage = 0;
    tickers.forEach(ticker => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        if (!etf) return;
        const etfYtd = (typeof etf.rYtd === "number" && !isNaN(etf.rYtd))
            ? etf.rYtd
            : calculateYtdReturn(etf);
        if (etfYtd !== null && !isNaN(etfYtd)) {
            const w = Number(allocations[ticker]) / totalWeight;
            weightedYtd += w * etfYtd;
            ytdCoverage += w;
        }
    });
    if (ytdCoverage < 0.1) return; // not enough data yet

    const ytdReturnPct     = Number((weightedYtd / ytdCoverage).toFixed(2));
    const stx40Etf         = allEtfs.find(e => e.ticker === "STX40");
    const stx40YtdPct      = stx40Etf
        ? ((typeof stx40Etf.rYtd === "number" && !isNaN(stx40Etf.rYtd))
            ? stx40Etf.rYtd
            : calculateYtdReturn(stx40Etf))
        : null;
    const ytdVsBenchmark   = stx40YtdPct !== null ? Number((ytdReturnPct - stx40YtdPct).toFixed(2)) : null;
    const ytdSign          = ytdReturnPct >= 0 ? "+" : "";
    const ytdColor         = ytdReturnPct >= 0 ? "#10b981" : "#ef4444";
    const ytdIconColor     = ytdReturnPct >= 0 ? "#00f2fe" : "#f43f5e";
    const ytdIconName      = ytdReturnPct >= 0 ? "trending-up" : "trending-down";

    // Patch value
    valueEl.style.color   = ytdColor;
    valueEl.textContent   = `${ytdSign}${ytdReturnPct}%`;

    // Patch icon
    if (iconEl) {
        iconEl.setAttribute("data-lucide", ytdIconName);
        iconEl.style.color = ytdIconColor;
        if (window.lucide) window.lucide.createIcons({ nodes: [iconEl] });
    }

    // Patch benchmark sub-label
    benchmarkEl.innerHTML = ytdVsBenchmark !== null
        ? `<span style="color:${ytdVsBenchmark >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">${ytdVsBenchmark >= 0 ? '+' : ''}${ytdVsBenchmark}%</span> <span>vs JSE Top 40 YTD</span>`
        : `<span style="color:var(--text-muted);">vs JSE Top 40 (no data)</span>`;
}

window.refreshCommandCentreYtd = refreshCommandCentreYtd;
window.getActiveCommandAllocations = getActiveCommandAllocations;
window.computeAllPortfoliosCommandSummary = computeAllPortfoliosCommandSummary;

if (typeof window !== "undefined") {
    window.addEventListener("portfolioUpdated", () => {
        const cmdPanel = document.getElementById("command-centre-panel");
        if (cmdPanel && !cmdPanel.classList.contains("hide")) {
            renderCommandCentreView();
        }
    });
}
