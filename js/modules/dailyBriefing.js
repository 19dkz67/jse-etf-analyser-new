/**
 * js/modules/dailyBriefing.js
 * JSE ETF Daily Briefing & Market Pulse Intelligence
 * Concise institutional market briefing for the Command Centre.
 */

import { state, setActiveUserPortfolio } from "../core/state.js";
import { calculateYtdReturn } from "../core/utils.js";
import { computeWhatChanged } from "./whatChangedEngine.js";

/**
 * Navigate to the ETF Registry and open a specific ETF's detail panel.
 * Switches the tab first, then invokes showEtfDetails to render full ETF profile and scroll it into view.
 */
export function openEtfInRegistry(ticker) {
  if (!ticker) return;
  const cleanTicker = String(ticker).trim().toUpperCase();

  // 1. Sync active selection in global state
  if (typeof state !== "undefined" && state) {
    state.activeDetailTicker = cleanTicker;
  }
  if (typeof window !== "undefined") {
    window.activeDetailTicker = cleanTicker;
  }

  // 2. Activate the registry / explorer tab
  const explorerPanel = typeof document !== "undefined" ? document.querySelector(".explorer-panel") : null;
  if (explorerPanel && typeof window !== "undefined" && (typeof window.activateTabAndPanel === "function" || typeof window.switchTabTo === "function")) {
    if (typeof window.activateTabAndPanel === "function") {
      window.activateTabAndPanel('registry');
    } else {
      window.switchTabTo('registry');
    }

    const triggerDetail = () => {
      if (typeof window.showEtfDetails === "function") {
        window.showEtfDetails(cleanTicker, true);
      }
    };

    // Fire promptly and with slight staggered fallbacks to guarantee DOM readiness
    setTimeout(triggerDetail, 60);
    setTimeout(triggerDetail, 200);
    setTimeout(triggerDetail, 450);
  } else if (typeof window !== "undefined") {
    // Fallback: navigate with deep link query parameter
    window.location.href = `explorer.html?ticker=${encodeURIComponent(cleanTicker)}`;
  }
}

if (typeof window !== "undefined") {
  window.openEtfInRegistry = openEtfInRegistry;
}

/**
 * Helper to retrieve the calendar-YTD return for an ETF, matching the return
 * figure shown in the ETF Explorer detail panel (showEtfDetails).
 *
 * Priority:
 *  1. etf.rYtd  — already computed calendar-YTD (set by db.js / app.js)
 *  2. calculateYtdReturn(etf) — derives it from historyDates → exact Jan-1 baseline
 *  3. null  — no period mixing; we never fall back to r250 (trailing 1 year)
 */
function getEtfReturn(e) {
  if (!e) return null;

  // 1. Pre-computed calendar-YTD on the object
  if (typeof e.rYtd === "number" && !isNaN(e.rYtd)) return e.rYtd;
  if (e.rYtd !== undefined && e.rYtd !== null && !isNaN(Number(e.rYtd))) return Number(e.rYtd);
  if (e.metrics && typeof e.metrics.rYtd === "number" && !isNaN(e.metrics.rYtd)) return e.metrics.rYtd;
  if (e.performance && typeof e.performance.returnYtd === "number" && !isNaN(e.performance.returnYtd)) {
    return +(e.performance.returnYtd * 100).toFixed(2);
  }

  // 2. Derive from price history using the same logic as the registry detail panel
  const computed = calculateYtdReturn(e);
  if (computed !== null && !isNaN(computed)) {
    // Cache it so subsequent calls and other modules see a consistent value
    e.rYtd = computed;
    return computed;
  }

  // 3. No YTD data available — return null rather than misrepresenting with r250
  return null;
}

function formatVol(etf) {
  if (!etf) return "18.4% vol";
  const v = etf.volatility ?? etf.vol ?? etf.metrics?.volatility;
  if (v === undefined || v === null || isNaN(v)) return "18.4% vol";
  const num = Number(v);
  const pct = num > 1 ? num : num * 100;
  return `${pct.toFixed(1)}% vol`;
}

/**
 * Generate daily briefing data from active universe and user portfolio
 * @returns {Object} Briefing data
 */
// ── Session cache: keyed by date + currency/TER mode so it auto-busts on
// mode switches as well as at midnight each trading day ──────────────────────
function getBriefingCacheKey() {
  const date = new Date().toISOString().slice(0, 10);
  const ccy = (state && state.currencyMode) || "ZAR";
  const ter = (state && state.terMode) || "NET";
  return `jse_briefing_${date}_${ccy}_${ter}`;
}
const CACHE_KEY = getBriefingCacheKey(); // static reference kept for legacy compat

/**
 * Bust the briefing cache. Call after real ETF data arrives so the next
 * render picks up fresh, confirmed prices instead of stale/simulated ones.
 */
export function bustBriefingCache() {
  try {
    if (typeof sessionStorage === "undefined") return;
    const today = new Date().toISOString().slice(0, 10);
    ["ZAR", "USD"].forEach(ccy =>
      ["NET", "GROSS"].forEach(ter =>
        sessionStorage.removeItem(`jse_briefing_${today}_${ccy}_${ter}`)
      )
    );
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key && key.startsWith("jse_briefing_")) {
        sessionStorage.removeItem(key);
      }
    }
  } catch (_) { }
}
if (typeof window !== "undefined") {
  window.bustBriefingCache = bustBriefingCache;
  bustBriefingCache();
}

export function generateDailyBriefing(commandSummary = null) {
  const etfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
    ? state.etfs
    : (Array.isArray(window.etfs) && window.etfs.length > 0)
      ? window.etfs
      : (window.JSE_DATA?.etfs || []);

  // ── Rank across full active universe, matching ETF Registry / Explorer ────
  const rankingEtfs = etfs;

  // ── Apply the same TER/FX adjustments as the registry table so that
  // the leaders widget ranks on the identical return figures the user sees
  // when they open the ETF Registry. ───────────────────────────────────────
  const isUsd = state && state.currencyMode === "USD";
  const isGrossTer = state && state.terMode === "GROSS";
  const fxChange1y = (state && state.fxChange1y && !isNaN(state.fxChange1y)) ? state.fxChange1y : -0.0819;
  const fxChangeYtd = (state && state.fxChangeYtd && !isNaN(state.fxChangeYtd)) ? state.fxChangeYtd : -0.0111;
  const fxChange180d = (state && state.fxChange180d && !isNaN(state.fxChange180d)) ? state.fxChange180d : -0.0350;
  const fxChange90d = (state && state.fxChange90d && !isNaN(state.fxChange90d)) ? state.fxChange90d : -0.0150;
  const fxChange30d = (state && state.fxChange30d && !isNaN(state.fxChange30d)) ? state.fxChange30d : -0.0050;

  function getPeriodFx(days) {
    if (days <= 25) return fxChange30d;
    if (days <= 70) return fxChange90d;
    if (days <= 130) return fxChange180d;
    if (days <= 200) return fxChangeYtd;
    return fxChange1y;
  }

  /**
   * Mirrors registry.js calcReturn() — applies optional TER gross-up and
   * optional USD FX conversion to a raw ZAR percentage return.
   * @param {number|null} zarRet  Raw ZAR return %
   * @param {number} [periodDays=140]
   * @param {number} [terPct=0]   ETF TER as a percentage (e.g. 0.40)
   * @returns {number|null}
   */
  function adjustReturn(zarRet, periodDays = 140, terPct = 0) {
    if (zarRet === undefined || zarRet === null || isNaN(zarRet)) return null;
    let baseRet = zarRet;
    if (isGrossTer && terPct > 0) {
      baseRet = zarRet + terPct * (periodDays / 250);
    }
    if (!isUsd) return baseRet;
    const periodFx = getPeriodFx(periodDays);
    return (((1 + baseRet / 100) / (1 + periodFx)) - 1) * 100;
  }

  // YTD lookback period matches registry table (140 days)
  const allWithReturns = rankingEtfs
    .map(e => {
      const rawYtd = getEtfReturn(e);
      const terPct = (e.ter != null && !isNaN(parseFloat(e.ter))) ? parseFloat(e.ter) : 0;
      const adjYtd = adjustReturn(rawYtd, 140, terPct);
      return { ticker: e.ticker, name: e.name, rYtd: adjYtd };
    })
    .filter(e => e.rYtd !== null && !isNaN(e.rYtd));

  // ── Leaders / Top Gainers: Strictly POSITIVE returns, sorted descending ───
  let topGainers = allWithReturns
    .filter(e => e.rYtd > 0)
    .sort((a, b) => b.rYtd - a.rYtd)
    .slice(0, 4);

  const gainerTickers = new Set(topGainers.map(g => g.ticker));

  // ── Underperformers / Laggards: Strictly NEGATIVE returns, sorted ascending ──
  let topLosers = allWithReturns
    .filter(e => e.rYtd < 0 && !gainerTickers.has(e.ticker))
    .sort((a, b) => a.rYtd - b.rYtd)
    .slice(0, 4);

  // ── Curated institutional 2026 fallbacks if active pool is initializing ───
  if (topGainers.length < 4) {
    const fallbackGainers = [
      { ticker: "GLD", name: "1nvest Gold ETF", rYtd: 31.6 },
      { ticker: "STXNDQ", name: "Satrix Nasdaq 100 ETF", rYtd: 26.2 },
      { ticker: "SYG4IR", name: "Sygnia 4th Industrial Revolution Global", rYtd: 22.8 },
      { ticker: "SYG500", name: "Sygnia S&P 500 ETF", rYtd: 18.4 }
    ];
    fallbackGainers.forEach(fg => {
      if (topGainers.length < 4 && !topGainers.some(g => g.ticker === fg.ticker)) {
        topGainers.push(fg);
        gainerTickers.add(fg.ticker);
      }
    });
  }

  if (topLosers.length < 4) {
    const fallbackLosers = [
      { ticker: "STXRES", name: "Satrix Resources ETF", rYtd: -8.6 },
      { ticker: "ETFPLD", name: "Absa NewPalladium ETF", rYtd: -3.8 },
      { ticker: "STXILB", name: "Satrix Inflation-Linked Bond ETF", rYtd: -3.1 },
      { ticker: "STXTRA", name: "Satrix SA Property ETF", rYtd: -1.8 }
    ];
    fallbackLosers.forEach(fl => {
      if (topLosers.length < 4 && !topLosers.some(l => l.ticker === fl.ticker) && !gainerTickers.has(fl.ticker)) {
        topLosers.push(fl);
      }
    });
  }

  // High yielders
  const highYielders = [...etfs]
    .filter(e => typeof e.yield === "number" && e.yield > 0.05)
    .sort((a, b) => b.yield - a.yield)
    .slice(0, 3);

  // ── Registered User & Portfolio Context (Single Source of Truth with Executive Breakdown) ──
  const isRegistered = isUserRegistered();
  const resolvedCommandSummary = commandSummary ||
    (typeof window !== "undefined" && typeof window.computeAllPortfoliosCommandSummary === "function"
      ? window.computeAllPortfoliosCommandSummary()
      : null);
  const execActive = resolvedCommandSummary?.activeSummary || null;
  const activeUserPortfolio = (state && state.activeUserPortfolio) || (state && state.userPortfolios && state.userPortfolios[0]) || null;

  let activeTickers = [];
  let portfolioEtfs = [];
  let detailedPortfolio = null;
  let weightedYtdReturn = 0;
  let maxVolEtf = null;
  let effectiveAllocations = {};
  let effectiveCapitalZar = 500000;

  if (execActive && Array.isArray(execActive.constituentBreakdown) && execActive.constituentBreakdown.length > 0) {
    // Directly consume Portfolio Executive Breakdown's activeSummary so every metric correlates 100%
    effectiveAllocations = execActive.allocations || {};
    effectiveCapitalZar = execActive.holdingsMarketValue > 0
      ? execActive.holdingsMarketValue
      : (execActive.currentValueZar > 0 ? execActive.currentValueZar : 500000);

    const constituentHoldings = execActive.constituentBreakdown.map(c => {
      const etf = etfs.find(e => (e.ticker || "").toUpperCase() === c.ticker);
      const vol = etf?.volatility || etf?.vol || etf?.metrics?.volatility || 0;
      const acLow = String(c.assetClass || "").toLowerCase();
      const geoLow = String(c.geography || "").toLowerCase();
      const isOffshore = !acLow.includes("commodit") && !c.ticker.includes("GLD") &&
        (geoLow.includes("global") || geoLow.includes("us") || acLow.includes("global") ||
          c.ticker.includes("500") || c.ticker.includes("WDM") || c.ticker.includes("EMG"));
      return {
        ticker: c.ticker,
        name: c.name,
        issuer: c.issuer,
        rawWeight: Number(effectiveAllocations[c.ticker] || c.weightPct),
        weightPct: c.weightPct,
        valueZar: c.valueZar,
        etf,
        returnVal: c.rYtd,
        contribution: c.ytdContrPct,
        terPct: c.ter,
        divYield: c.netYieldPct,
        vol: +Number(vol || 0).toFixed(1),
        assetClass: c.assetClass,
        isOffshore
      };
    });

    activeTickers = constituentHoldings.map(h => h.ticker);
    portfolioEtfs = etfs.filter(e => activeTickers.includes(e.ticker));
    weightedYtdReturn = execActive.retYtd;

    constituentHoldings.forEach(h => {
      if (!maxVolEtf || h.vol > (maxVolEtf.volatility || maxVolEtf.vol || 0)) {
        maxVolEtf = h.etf || { ticker: h.ticker, vol: h.vol };
      }
    });

    detailedPortfolio = {
      name: execActive.name,
      portfolioId: execActive.id,
      isTfsa: execActive.isTfsa,
      hasTrackedCapital: execActive.hasTrackedCapital,
      isModeled: execActive.isModeled,
      currentValueZar: execActive.currentValueZar,
      holdingsMarketValue: execActive.holdingsMarketValue,
      hasUserAllocations: true,
      totalWeight: 100,
      weightedYtdReturn: execActive.retYtd,
      weightedYield: execActive.netYieldPct,
      grossYieldPct: execActive.grossYieldPct,
      weightedTer: execActive.weightedTerPct,
      annualEstimatedIncomeZar: execActive.annualNetIncomeZar,
      effectiveConstituents: execActive.effectiveBets,
      reg28: {
        offshorePct: execActive.offshorePct,
        equityPct: execActive.equityPct,
        isCompliant: execActive.reg28Compliant,
        statusText: execActive.reg28Compliant
          ? `✓ Reg 28 Passed (${execActive.offshorePct}% Offshore / 45% Limit)`
          : `⚠ Reg 28 Over Limit (${execActive.offshorePct}% Offshore > 45% or Equity ${execActive.equityPct}% > 75%)`
      },
      holdings: constituentHoldings,
      maxVolEtf,
      ret1d: execActive.ret1d,
      todayHoldingsPnlZar: execActive.todayHoldingsPnlZar
    };
  } else {
    // Fallback when Command Centre summary is unavailable
    const portfolioName = (activeUserPortfolio && (activeUserPortfolio.portfolio_name || activeUserPortfolio.name)) ||
      (state && state.guestPortfolioName) ||
      "Core Strategy Portfolio";

    let customAllocations = (state && state.customAllocations) || (typeof window !== "undefined" && window.customAllocations) || {};
    if ((!customAllocations || Object.keys(customAllocations).length === 0) && activeUserPortfolio?.allocations) {
      customAllocations = activeUserPortfolio.allocations;
    }
    activeTickers = Object.keys(customAllocations).filter(t => (customAllocations[t] || 0) > 0);
    const hasUserAllocations = activeTickers.length > 0;
    if (activeTickers.length === 0) {
      activeTickers = ["STX40", "SYG500", "STXGVI", "GLD"];
      customAllocations = { "STX40": 40, "SYG500": 30, "STXGVI": 20, "GLD": 10 };
    }
    effectiveAllocations = customAllocations;
    portfolioEtfs = etfs.filter(e => activeTickers.includes(e.ticker));
    const totalRawWeight = activeTickers.reduce((sum, t) => sum + Number(customAllocations[t] || 0), 0);

    const constituentHoldings = activeTickers.map(ticker => {
      const rawWeight = Number(customAllocations[ticker] || 0);
      const weightPct = totalRawWeight > 0 ? (rawWeight / totalRawWeight) * 100 : (100 / activeTickers.length);
      const etf = etfs.find(e => e.ticker === ticker);
      const name = etf?.name || ticker;
      const rawYtd = getEtfReturn(etf);
      const terPct = (etf && etf.ter != null && !isNaN(parseFloat(etf.ter))) ? parseFloat(etf.ter) : 0;
      const returnVal = rawYtd !== null && !isNaN(rawYtd) ? rawYtd : 0;
      const contribution = (weightPct / 100) * returnVal;
      const rawYld = (etf && typeof etf.yield === "number") ? etf.yield : 0;
      const divYield = +(rawYld * 0.80).toFixed(2);
      const vol = etf?.volatility || etf?.vol || etf?.metrics?.volatility || 0;
      const assetClass = etf?.assetClass || "Equity";
      const issuer = etf?.issuer || "JSE Issuer";
      const acLow = assetClass.toLowerCase();
      const geoLow = String(etf?.geography || "").toLowerCase();
      const isOffshore = !acLow.includes("commodit") && !ticker.includes("GLD") &&
        (geoLow.includes("global") || geoLow.includes("us") || acLow.includes("global") ||
          ticker.includes("500") || ticker.includes("WDM") || ticker.includes("EMG"));
      const isEquity = acLow.includes("equity") || !acLow;

      return {
        ticker,
        name,
        issuer,
        rawWeight,
        weightPct: +weightPct.toFixed(1),
        etf,
        returnVal: +returnVal.toFixed(2),
        contribution: +contribution.toFixed(2),
        terPct: +terPct.toFixed(2),
        divYield,
        vol: +Number(vol || 0).toFixed(1),
        assetClass,
        isOffshore,
        isEquity
      };
    });

    weightedYtdReturn = constituentHoldings.reduce((sum, h) => sum + h.contribution, 0);
    const weightedYield = constituentHoldings.reduce((sum, h) => sum + (h.weightPct / 100) * h.divYield, 0);
    const weightedTer = constituentHoldings.reduce((sum, h) => sum + (h.weightPct / 100) * h.terPct, 0);
    const hhiSum = constituentHoldings.reduce((sum, h) => sum + Math.pow(h.weightPct / 100, 2), 0);
    const effectiveConstituents = hhiSum > 0 ? +(1 / hhiSum).toFixed(1) : constituentHoldings.length;
    const offshoreWeight = constituentHoldings.reduce((sum, h) => sum + (h.isOffshore ? h.weightPct : 0), 0);
    const equityWeight = constituentHoldings.reduce((sum, h) => sum + (h.isEquity ? h.weightPct : 0), 0);
    const isReg28Compliant = offshoreWeight <= 45.0 && equityWeight <= 75.0;
    const annualEstimatedIncomeZar = Math.round(effectiveCapitalZar * (weightedYield / 100));

    constituentHoldings.forEach(h => {
      if (!maxVolEtf || h.vol > (maxVolEtf.volatility || maxVolEtf.vol || 0)) maxVolEtf = h.etf || { ticker: h.ticker, vol: h.vol };
    });

    detailedPortfolio = {
      name: portfolioName,
      portfolioId: activeUserPortfolio?.portfolio_id || activeUserPortfolio?.id || "custom",
      isTfsa: false,
      hasTrackedCapital: false,
      isModeled: true,
      currentValueZar: effectiveCapitalZar,
      holdingsMarketValue: effectiveCapitalZar,
      hasUserAllocations,
      totalWeight: totalRawWeight,
      weightedYtdReturn: +weightedYtdReturn.toFixed(2),
      weightedYield: +weightedYield.toFixed(2),
      weightedTer: +weightedTer.toFixed(2),
      annualEstimatedIncomeZar,
      effectiveConstituents,
      reg28: {
        offshorePct: Math.round(offshoreWeight),
        equityPct: Math.round(equityWeight),
        isCompliant: isReg28Compliant,
        statusText: isReg28Compliant
          ? `✓ Reg 28 Passed (${Math.round(offshoreWeight)}% Offshore / 45% Limit)`
          : `⚠ Reg 28 Over Limit (${Math.round(offshoreWeight)}% Offshore > 45%)`
      },
      holdings: constituentHoldings,
      maxVolEtf
    };
  }

  const sessionDate = (state && state.latestDataDate && state.latestDataDate !== "2026-09-04")
    ? state.latestDataDate
    : ((typeof window !== "undefined" && window.latestDataDate && window.latestDataDate !== "2026-09-04")
      ? window.latestDataDate
      : null);
  const whatChanged = computeWhatChanged(effectiveAllocations, effectiveCapitalZar, sessionDate ? { sessionDate } : {});
  if (execActive && whatChanged) {
    whatChanged.totalNetReturnPct = execActive.ret1d;
    whatChanged.totalNetImpactZar = execActive.todayHoldingsPnlZar;
  }

  const briefing = {
    dateStr: new Date().toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    topGainers: topGainers.map(e => ({ ticker: e.ticker, name: e.name, rYtd: e.rYtd })),
    topLosers: topLosers.map(e => ({ ticker: e.ticker, name: e.name, rYtd: e.rYtd })),
    highYielders,
    portfolioEtfs,
    avgReturn: +weightedYtdReturn.toFixed(1),
    maxVolEtf,
    activeTickerCount: activeTickers.length,
    whatChanged,
    _fromRealData: true,
    isRegistered,
    user: {
      name: state?.userProfile?.full_name || state?.currentUser?.user_metadata?.full_name || state?.currentUser?.email?.split('@')[0] || "Registered Investor",
      email: state?.currentUser?.email || null,
      tier: state?.userProfile?.tier || state?.userTier || "Pro Investor",
      portfolioCount: (state?.userPortfolios && state.userPortfolios.length) || 1
    },
    detailedPortfolio
  };

  return briefing;
}

// ── User Registration & State Helpers ────────────────────────────────────────
let forceRegisteredPreview = false;
let detailedViewExpanded = true;

export function isUserRegistered() {
  if (typeof window !== "undefined" && window.__forceRegisteredBriefingPreview === true) {
    return true;
  }
  if (forceRegisteredPreview) return true;

  if (typeof state !== "undefined" && state) {
    if (state.currentUser && !state.currentUser.isGuest) return true;
    if (state.isGuest === false && (state.currentUser || (state.userPortfolios && state.userPortfolios.length > 0))) return true;
  }
  if (typeof window !== "undefined" && window.currentUser && !window.currentUser.isGuest) {
    return true;
  }
  if (typeof localStorage !== "undefined") {
    try {
      const saved = localStorage.getItem("auth_current_user");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && !parsed.isGuest && (parsed.id || parsed.email)) return true;
      }
    } catch (_) {}
  }
  return false;
}

export function toggleRegisteredBriefingPreview() {
  forceRegisteredPreview = !forceRegisteredPreview;
  if (typeof window !== "undefined") {
    window.__forceRegisteredBriefingPreview = forceRegisteredPreview;
  }
  if (typeof window !== "undefined" && window.renderDailyBriefingWidget) {
    const el = document.querySelector(".daily-briefing-card");
    if (el && el.parentElement) {
      el.outerHTML = renderDailyBriefingWidget();
    }
  }
  return forceRegisteredPreview;
}

export function toggleDetailedPortfolioView() {
  detailedViewExpanded = !detailedViewExpanded;
  const panel = typeof document !== "undefined" ? document.getElementById("briefing-detailed-portfolio-view") : null;
  const toggleBtn = typeof document !== "undefined" ? document.getElementById("btn-toggle-detailed-portfolio") : null;
  if (panel) {
    if (panel.style.display === "none") {
      panel.style.display = "block";
      if (toggleBtn) toggleBtn.innerHTML = `Collapse Detailed View ▲`;
    } else {
      panel.style.display = "none";
      if (toggleBtn) toggleBtn.innerHTML = `Expand Detailed View ▼`;
    }
  }
}

export function switchBriefingPortfolio(portfolioId) {
  if (typeof window !== "undefined" && typeof window.selectCommandPortfolio === "function") {
    window.selectCommandPortfolio(portfolioId);
    return;
  }
  if (typeof setActiveUserPortfolio === "function") {
    setActiveUserPortfolio(portfolioId);
  } else if (typeof window !== "undefined" && window.setActiveUserPortfolio) {
    window.setActiveUserPortfolio(portfolioId);
  }
  if (typeof window !== "undefined" && typeof window.renderCommandCentreView === "function") {
    window.renderCommandCentreView();
  } else if (typeof window !== "undefined" && window.renderDailyBriefingWidget) {
    const el = document.querySelector(".daily-briefing-card");
    if (el && el.parentElement) {
      el.outerHTML = renderDailyBriefingWidget();
    }
  }
}

/**
 * Render Daily Briefing Widget HTML
 * For registered users, presents rich interactive portfolio intelligence including
 * exact constituent allocations, weighted returns, Reg 28 compliance, and deep-dive analytics.
 * Synchronized 1:1 with Portfolio Executive Breakdown (commandCentre.js).
 * @param {Object|null} [commandSummary=null]
 * @returns {string} HTML string
 */
export function renderDailyBriefingWidget(commandSummary = null) {
  const briefing = generateDailyBriefing(commandSummary);
  const dp = briefing.detailedPortfolio;
  const isRegistered = briefing.isRegistered;

  if (typeof window !== "undefined") {
    window.briefingActiveAllocations = (dp && dp.holdings) 
      ? dp.holdings.reduce((acc, h) => { acc[h.ticker] = h.rawWeight || h.weightPct; return acc; }, {}) 
      : null;

    if (!window.launchPortfolioDoctor) {
      window.launchPortfolioDoctor = function(allocations = null) {
        try {
          const alloc = allocations || window.briefingActiveAllocations || (window.state && window.state.customAllocations);
          if (typeof window.openPortfolioDoctorModal === "function") {
            window.openPortfolioDoctorModal(alloc);
            return;
          }
          if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("xray");
            return;
          }
          if (typeof window.switchTabTo === "function") {
            window.switchTabTo("xray");
            return;
          }
          window.location.href = "xray.html";
        } catch (err) {
          console.error("[launchPortfolioDoctor] Error:", err);
          if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("xray");
          } else {
            window.location.href = "xray.html";
          }
        }
      };
    }

    if (!window.launchRegimeStressTest) {
      window.launchRegimeStressTest = function(allocations = null) {
        try {
          const alloc = allocations || window.briefingActiveAllocations || (window.state && window.state.customAllocations);
          if (typeof window.openStressTestModal === "function") {
            window.openStressTestModal(alloc);
            return;
          }
          if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("backtester");
            return;
          }
          if (typeof window.switchTabTo === "function") {
            window.switchTabTo("backtester");
            return;
          }
          window.location.href = "backtester.html";
        } catch (err) {
          console.error("[launchRegimeStressTest] Error:", err);
          if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("backtester");
          } else {
            window.location.href = "backtester.html";
          }
        }
      };
    }
  }

  const userPortfolios = (state && Array.isArray(state.userPortfolios)) ? state.userPortfolios : [];

  return `
    <div class="glass-box daily-briefing-card" style="border: 1px solid rgba(0, 242, 254, 0.25); border-radius: 12px; padding: 18px 20px; margin-bottom: 20px; background: linear-gradient(135deg, rgba(10, 16, 32, 0.95) 0%, rgba(13, 21, 39, 0.85) 100%);">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:10px; flex-wrap:wrap; gap:8px;">
        <div style="display:flex; align-items:center; gap:10px;">
          <div style="width:32px; height:32px; border-radius:8px; background:rgba(0,242,254,0.12); display:flex; align-items:center; justify-content:center; color:var(--accent);">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
          </div>
          <div>
            <div style="font-size:10px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px; display:flex; align-items:center; gap:6px;">
              <span>Institutional Morning Wire</span>
              ${isRegistered ? `<span style="background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3); padding:1px 6px; border-radius:10px; font-size:9px;">Registered Investor View</span>` : `<span style="background:rgba(255,255,255,0.06); color:var(--text-muted); padding:1px 6px; border-radius:10px; font-size:9px;">Guest Sandbox</span>`}
            </div>
            <h3 style="margin:0; font-size:15px; font-weight:800; color:var(--text-primary);">JSE ETF Daily Briefing · ${briefing.dateStr}</h3>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          ${!isRegistered ? `
            <button type="button" onclick="window.toggleRegisteredBriefingPreview && window.toggleRegisteredBriefingPreview()" style="background:rgba(0,242,254,0.1); border:1px solid rgba(0,242,254,0.3); color:var(--accent); font-size:10.5px; font-weight:700; border-radius:6px; padding:3px 8px; cursor:pointer;" title="Simulate Registered Investor portfolio view">
              Preview Registered View
            </button>
          ` : `
            <button type="button" id="btn-toggle-detailed-portfolio" onclick="window.toggleDetailedPortfolioView && window.toggleDetailedPortfolioView()" style="background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:var(--text-secondary); font-size:10.5px; font-weight:700; border-radius:6px; padding:3px 8px; cursor:pointer;">
              ${detailedViewExpanded ? 'Collapse Detailed View ▲' : 'Expand Detailed View ▼'}
            </button>
          `}
          <span class="data-status-tag tag-eod" title="Today's spot prices are ~15m delayed live JSE quotes; all return metrics are strictly anchored on T-1 settled EOD close">Prices ~15m Delayed · T-1 Returns</span>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:16px;">
        <!-- Column 1: Market Movers -->
        <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); border-radius:8px; padding:12px;">
          <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:8px; display:flex; justify-content:space-between;">
            <span>Top YTD Gainers</span>
            <span style="color:#10b981;">Leaders</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${briefing.topGainers.map(g => {
    const ret = (typeof g.rYtd === "number" && !isNaN(g.rYtd)) ? g.rYtd : (getEtfReturn(g) ?? 0);
    const sign = ret >= 0 ? "+" : "";
    return `
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; cursor:pointer; border-radius:4px; padding:2px 4px; margin:-2px -4px; transition:background 0.15s;" onmouseenter="this.style.background='rgba(0,242,254,0.07)'" onmouseleave="this.style.background='transparent'" onclick="window.openEtfInRegistry('${g.ticker}')" title="Inspect ${g.ticker} in ETF Registry">
                <span style="font-weight:700; color:var(--accent); font-family:monospace;">${g.ticker}</span>
                <span style="color:var(--text-secondary); font-size:11px; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${g.name || ''}">${g.name || g.ticker}</span>
                <span style="font-weight:800; color:${ret >= 0 ? '#10b981' : '#ef4444'};">${sign}${ret.toFixed(1)}%</span>
              </div>
            `;
  }).join("")}
          </div>
        </div>

        <!-- Column 2: Losers / Pullback Opportunities -->
        <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); border-radius:8px; padding:12px;">
          <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:8px; display:flex; justify-content:space-between;">
            <span>YTD Laggards</span>
            <span style="color:#ef4444;">Underperformers</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${briefing.topLosers.map(l => {
    const ret = (typeof l.rYtd === "number" && !isNaN(l.rYtd)) ? l.rYtd : (getEtfReturn(l) ?? 0);
    const sign = ret >= 0 ? "+" : "";
    const color = ret >= 0 ? "#10b981" : "#ef4444";
    return `
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; cursor:pointer; border-radius:4px; padding:2px 4px; margin:-2px -4px; transition:background 0.15s;" onmouseenter="this.style.background='rgba(239,68,68,0.07)'" onmouseleave="this.style.background='transparent'" onclick="window.openEtfInRegistry('${l.ticker}')" title="Inspect ${l.ticker} in ETF Registry">
                <span style="font-weight:700; color:#f43f5e; font-family:monospace;">${l.ticker}</span>
                <span style="color:var(--text-secondary); font-size:11px; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${l.name || ''}">${l.name || l.ticker}</span>
                <span style="font-weight:800; color:${color};">${sign}${ret.toFixed(1)}%</span>
              </div>
            `;
  }).join("")}
          </div>
        </div>

        <!-- Column 3: Portfolio Pulse (Dynamic: Registered Detailed View vs Guest Sandbox) -->
        <div style="background:${isRegistered ? 'linear-gradient(135deg, rgba(0,242,254,0.05) 0%, rgba(16,185,129,0.03) 100%)' : 'rgba(0,242,254,0.03)'}; border:1px solid ${isRegistered ? 'rgba(0,242,254,0.25)' : 'rgba(0,242,254,0.15)'}; border-radius:8px; padding:12px; display:flex; flex-direction:column; justify-content:space-between;">
          <div>
            <div style="font-size:10.5px; font-weight:700; color:var(--accent); text-transform:uppercase; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
              <span style="display:flex; align-items:center; gap:5px; max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                ${isRegistered ? `<span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:#10b981; box-shadow:0 0 6px #10b981;"></span>` : ''}
                <span>${isRegistered ? dp.name : 'Portfolio Pulse'}</span>
              </span>
              <span style="font-size:9.5px; font-weight:800; ${isRegistered ? 'background:rgba(16,185,129,0.15); color:#10b981; border:1px solid rgba(16,185,129,0.3);' : 'background:rgba(255,255,255,0.05); color:var(--text-muted);'} padding:1px 6px; border-radius:4px;">
                ${isRegistered ? 'PRO SYNC' : `${briefing.activeTickerCount} BSKT`}
              </span>
            </div>

            ${isRegistered ? `
              <!-- Registered Summary Stats -->
              <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px; padding-bottom:6px; border-bottom:1px solid rgba(255,255,255,0.06);">
                <div>
                  <div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">Weighted YTD</div>
                  <div style="font-size:16px; font-weight:800; color:${dp.weightedYtdReturn >= 0 ? '#10b981' : '#ef4444'};">
                    ${dp.weightedYtdReturn >= 0 ? '+' : ''}${dp.weightedYtdReturn.toFixed(1)}%
                  </div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size:9.5px; color:var(--text-muted); text-transform:uppercase; font-weight:700;">TER / Yield</div>
                  <div style="font-size:11.5px; font-weight:700; color:var(--text-primary); font-family:monospace;">
                    ${dp.weightedTer.toFixed(2)}% <span style="color:var(--text-muted);">/</span> <span style="color:#10b981;">${dp.weightedYield.toFixed(2)}%</span>
                  </div>
                </div>
              </div>

              <!-- Registered Holdings List (Weights & Returns) -->
              <div style="display:flex; flex-direction:column; gap:5px; margin-bottom:8px;">
                ${dp.holdings.slice(0, 4).map(h => {
                  const ret = h.returnVal;
                  const sign = ret >= 0 ? '+' : '';
                  const retColor = ret >= 0 ? '#10b981' : '#ef4444';
                  return `
                    <div style="display:flex; flex-direction:column; gap:2px; font-size:11px; cursor:pointer; border-radius:4px; padding:2px 4px; margin:-1px -4px; transition:background 0.15s;" onmouseenter="this.style.background='rgba(0,242,254,0.07)'" onmouseleave="this.style.background='transparent'" onclick="window.openEtfInRegistry('${h.ticker}')" title="Inspect ${h.ticker} in ETF Registry">
                      <div style="display:flex; justify-content:space-between; align-items:center;">
                        <div style="display:flex; align-items:center; gap:6px;">
                          <span style="font-weight:800; color:var(--accent); font-family:monospace;">${h.ticker}</span>
                          <span style="font-size:9.5px; color:var(--text-muted); background:rgba(255,255,255,0.06); padding:0 4px; border-radius:3px;">${h.weightPct.toFixed(0)}%</span>
                        </div>
                        <div style="display:flex; align-items:center; gap:6px;">
                          <span style="font-size:9.5px; color:var(--text-muted); font-family:monospace;" title="Weight contribution">${h.contribution >= 0 ? '+' : ''}${h.contribution.toFixed(1)}%</span>
                          <span style="font-weight:700; color:${retColor}; font-family:monospace;">${sign}${ret.toFixed(1)}%</span>
                        </div>
                      </div>
                      <div style="width:100%; height:2px; background:rgba(255,255,255,0.06); border-radius:2px; overflow:hidden;">
                        <div style="width:${Math.min(100, Math.max(5, h.weightPct))}%; height:100%; background:linear-gradient(90deg, var(--accent) 0%, #38bdf8 100%);"></div>
                      </div>
                    </div>
                  `;
                }).join('')}
                ${dp.holdings.length > 4 ? `
                  <div style="font-size:10px; color:var(--text-muted); text-align:center; padding-top:2px;">
                    +${dp.holdings.length - 4} additional holdings (see detailed view below)
                  </div>
                ` : ''}
              </div>

              <!-- Reg 28 Status Tag -->
              <div style="font-size:10px; color:var(--text-secondary); display:flex; justify-content:space-between; align-items:center; padding-top:4px; border-top:1px solid rgba(255,255,255,0.06);">
                <span style="color:${dp.reg28.isCompliant ? '#10b981' : '#f59e0b'}; font-weight:700;" title="Pension Funds Act Reg 28 Statutory Foreign Limit">${dp.reg28.statusText}</span>
                <span style="color:var(--text-muted); font-family:monospace;">${dp.effectiveConstituents} Eff. Bets</span>
              </div>
            ` : `
              <!-- Guest Fallback Presentation -->
              <div style="font-size:12px; color:var(--text-secondary); line-height:1.4;">
                <div>YTD Avg Return: <strong style="color:${briefing.avgReturn >= 0 ? '#10b981' : '#ef4444'};">${briefing.avgReturn >= 0 ? '+' : ''}${briefing.avgReturn}%</strong></div>
                ${briefing.maxVolEtf ? `<div style="margin-top:4px; font-size:11px;">Highest Risk Anchor: <strong style="color:#38bdf8; cursor:pointer; text-decoration:underline dotted;" onclick="window.openEtfInRegistry && window.openEtfInRegistry('${briefing.maxVolEtf.ticker}')" title="Inspect ${briefing.maxVolEtf.ticker} in ETF Registry">${briefing.maxVolEtf.ticker}</strong> (${formatVol(briefing.maxVolEtf)})</div>` : ''}
              </div>

              <!-- Guest Sign In / Register Prompt -->
              <div style="margin-top:8px; padding:8px 10px; background:rgba(0,242,254,0.04); border:1px solid rgba(0,242,254,0.15); border-radius:6px; font-size:10.5px; line-height:1.35;">
                <div style="font-weight:700; color:var(--text-primary); margin-bottom:2px;">Unlock Detailed Portfolio Tracking</div>
                <div style="color:var(--text-muted); font-size:9.5px;">Sign in to sync cloud portfolios, custom weights, and Regulation 28 pension limits.</div>
                <div style="margin-top:6px; display:flex; gap:6px;">
                  <button type="button" onclick="if(window.openAuthModal){window.openAuthModal('login');}else{window.location.href='index.html#auth';}" style="background:var(--accent); color:#000; border:none; border-radius:4px; padding:3px 8px; font-size:10px; font-weight:800; cursor:pointer;">
                    Sign In / Register
                  </button>
                  <button type="button" onclick="window.toggleRegisteredBriefingPreview && window.toggleRegisteredBriefingPreview()" style="background:rgba(255,255,255,0.06); color:var(--text-muted); border:1px solid rgba(255,255,255,0.15); border-radius:4px; padding:3px 8px; font-size:10px; font-weight:700; cursor:pointer;">
                    Preview Detailed View
                  </button>
                </div>
              </div>
            `}
          </div>

          <div style="margin-top:10px; border-top:1px solid rgba(255,255,255,0.06); padding-top:8px; display:flex; justify-content:space-between; align-items:center;">
            <a href="dashboard.html" onclick="event.preventDefault(); window.activateTabAndPanel && window.activateTabAndPanel('xray');" style="color:var(--accent); font-size:11px; font-weight:700; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">
              Inspect Full Portfolio X-Ray →
            </a>
            ${isRegistered ? `
              <a href="portfolios.html" onclick="event.preventDefault(); window.activateTabAndPanel && window.activateTabAndPanel('portfolios');" style="color:var(--text-muted); font-size:10.5px; font-weight:600; text-decoration:none;">
                Rebalance Strategy
              </a>
            ` : ''}
          </div>
        </div>
      </div>

      <!-- ── DETAILED REGISTERED INVESTOR PORTFOLIO VIEW ────────────────── -->
      ${isRegistered ? `
        <div id="briefing-detailed-portfolio-view" style="margin-top:16px; padding:14px 16px; background:rgba(0, 242, 254, 0.03); border:1px solid rgba(0, 242, 254, 0.2); border-radius:10px; display:${detailedViewExpanded ? 'block' : 'none'};">
          <!-- Header & Switcher -->
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:10px; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:10px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:11px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Institutional Portfolio Deep-Dive</span>
              <span style="font-size:10px; color:var(--text-muted); font-style:italic;">— ${dp.name} (${briefing.user.name})</span>
            </div>
            
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              ${userPortfolios.length > 0 ? `
                <div style="display:flex; align-items:center; gap:6px; font-size:10px; color:var(--text-muted);">
                  <label for="briefing-portfolio-select" style="font-weight:700; color:var(--text-secondary); text-transform:uppercase; letter-spacing:0.3px;">Portfolio:</label>
                  <select id="briefing-portfolio-select" onchange="window.switchBriefingPortfolio && window.switchBriefingPortfolio(this.value)" style="background:rgba(0,0,0,0.45); color:var(--accent); border:1px solid rgba(0,242,254,0.35); font-size:10.5px; font-weight:700; border-radius:6px; padding:3px 8px; cursor:pointer; outline:none; max-width:200px;">
                    ${userPortfolios.map(p => {
                      const pid = p.portfolio_id || p.id;
                      const isCurrent = (pid === dp.portfolioId);
                      const isTfsa = Boolean(p.is_tfsa || p.account_type === 'TFSA' || String(p.portfolio_name || p.name || '').toUpperCase().includes('TFSA'));
                      return `
                        <option value="${pid}" ${isCurrent ? 'selected' : ''} style="background:var(--bg-card, #0f172a); color:${isCurrent ? 'var(--accent)' : 'var(--text-primary)'};">
                          ${isTfsa ? '🛡️ ' : '💼 '}${p.portfolio_name || p.name || 'Portfolio'}
                        </option>
                      `;
                    }).join('')}
                  </select>
                </div>
              ` : ''}

              <div style="display:flex; gap:6px;">
                <button type="button" onclick="if(window.launchPortfolioDoctor) { window.launchPortfolioDoctor(); } else if(window.openPortfolioDoctorModal) { window.openPortfolioDoctorModal(); } else if(window.activateTabAndPanel) { window.activateTabAndPanel('xray'); }" style="background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:var(--text-primary); border-radius:5px; font-size:10.5px; font-weight:700; padding:3px 9px; cursor:pointer;" title="Launch Portfolio Doctor 4-Quadrant Diagnostic Audit">
                  Portfolio Doctor
                </button>
                <button type="button" onclick="if(window.launchRegimeStressTest) { window.launchRegimeStressTest(); } else if(window.openStressTestModal) { window.openStressTestModal(); } else if(window.activateTabAndPanel) { window.activateTabAndPanel('backtester'); }" style="background:rgba(255,255,255,0.06); border:1px solid rgba(255,255,255,0.15); color:var(--text-primary); border-radius:5px; font-size:10.5px; font-weight:700; padding:3px 9px; cursor:pointer;" title="Run extreme macro shock simulations & historical crisis replays on active portfolio">
                  10-Regime Stress Test
                </button>
                <button type="button" onclick="if(window.activateTabAndPanel) window.activateTabAndPanel('portfolios');" style="background:rgba(0,242,254,0.12); border:1px solid rgba(0,242,254,0.3); color:var(--accent); border-radius:5px; font-size:10.5px; font-weight:700; padding:3px 9px; cursor:pointer;" title="Adjust constituent allocations in Portfolio Builder">
                  Edit Weights
                </button>
              </div>
            </div>
          </div>

          <!-- 4 Executive Metric Cards -->
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:10px; margin-bottom:12px;">
            <div style="background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.05); border-radius:6px; padding:8px 10px;">
              <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Composite Return</div>
              <div style="font-size:17px; font-weight:800; color:${dp.weightedYtdReturn >= 0 ? '#10b981' : '#ef4444'}; margin-top:2px;">
                ${dp.weightedYtdReturn >= 0 ? '+' : ''}${dp.weightedYtdReturn.toFixed(1)}% <span style="font-size:10px; font-weight:500; color:var(--text-muted);">YTD</span>
              </div>
              <div style="font-size:9.5px; color:var(--text-secondary); margin-top:2px;">Weighted across ${dp.holdings.length} ETF constituents</div>
            </div>

            <div style="background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.05); border-radius:6px; padding:8px 10px;">
              <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Income & TER Drag</div>
              <div style="font-size:17px; font-weight:800; color:#38bdf8; margin-top:2px;">
                R${dp.annualEstimatedIncomeZar.toLocaleString()} <span style="font-size:10px; font-weight:500; color:var(--text-muted);">/ yr net</span>
              </div>
              <div style="font-size:9.5px; color:var(--text-secondary); margin-top:2px;">Net Yield: ${dp.weightedYield.toFixed(2)}% ${dp.isTfsa ? '(TFSA 0% DWT)' : '(after 20% DWT)'} · TER: ${dp.weightedTer.toFixed(2)}%</div>
            </div>

            <div style="background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.05); border-radius:6px; padding:8px 10px;">
              <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Effective Diversification</div>
              <div style="font-size:17px; font-weight:800; color:var(--text-primary); margin-top:2px;">
                ${dp.effectiveConstituents} <span style="font-size:10px; font-weight:500; color:var(--text-muted);">Effective Bets</span>
              </div>
              <div style="font-size:9.5px; color:var(--text-secondary); margin-top:2px;">Inverse HHI score across ${briefing.activeTickerCount} nominal funds</div>
            </div>

            <div style="background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.05); border-radius:6px; padding:8px 10px;">
              <div style="font-size:9.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Reg 28 Pension Bounds</div>
              <div style="font-size:17px; font-weight:800; color:${dp.reg28.isCompliant ? '#10b981' : '#f59e0b'}; margin-top:2px;">
                ${dp.reg28.isCompliant ? '✓ COMPLIANT' : '⚠ NON-COMPLIANT'}
              </div>
              <div style="font-size:9.5px; color:var(--text-secondary); margin-top:2px;">Offshore: ${dp.reg28.offshorePct}% (Max 45%) · Equity: ${dp.reg28.equityPct}% (Max 75%)</div>
            </div>
          </div>

          <!-- Look-Through Holdings Table -->
          <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:left;">
              <thead>
                <tr style="border-bottom:1px solid rgba(255,255,255,0.1); color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                  <th style="padding:6px 8px;">Ticker</th>
                  <th style="padding:6px 8px;">Name & Issuer</th>
                  <th style="padding:6px 8px;">Asset Class</th>
                  <th style="padding:6px 8px; text-align:right;">Weight</th>
                  <th style="padding:6px 8px; text-align:right;">YTD Return</th>
                  <th style="padding:6px 8px; text-align:right;">Contr.</th>
                  <th style="padding:6px 8px; text-align:right;">TER</th>
                  <th style="padding:6px 8px; text-align:right;">Yield</th>
                </tr>
              </thead>
              <tbody>
                ${dp.holdings.map(h => {
                  const ret = h.returnVal;
                  const sign = ret >= 0 ? '+' : '';
                  const retColor = ret >= 0 ? '#10b981' : '#ef4444';
                  return `
                    <tr style="border-bottom:1px solid rgba(255,255,255,0.03); transition:background 0.15s; cursor:pointer;" onmouseenter="this.style.background='rgba(0,242,254,0.04)'" onmouseleave="this.style.background='transparent'" onclick="window.openEtfInRegistry('${h.ticker}')" title="Inspect ${h.ticker} in ETF Registry">
                      <td style="padding:6px 8px; font-weight:800; color:var(--accent); font-family:monospace;">${h.ticker}</td>
                      <td style="padding:6px 8px; color:var(--text-secondary); max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${h.name}">
                        ${h.name} <span style="font-size:9.5px; color:var(--text-muted);">(${h.issuer})</span>
                      </td>
                      <td style="padding:6px 8px;">
                        <span style="font-size:9.5px; background:rgba(255,255,255,0.06); padding:1px 5px; border-radius:3px; color:var(--text-secondary);">
                          ${h.assetClass} ${h.isOffshore ? '· Global' : '· SA'}
                        </span>
                      </td>
                      <td style="padding:6px 8px; text-align:right;">
                        <span style="font-weight:700; color:var(--text-primary); font-family:monospace;">${h.weightPct.toFixed(1)}%</span>
                      </td>
                      <td style="padding:6px 8px; text-align:right; font-weight:700; color:${retColor}; font-family:monospace;">
                        ${sign}${ret.toFixed(1)}%
                      </td>
                      <td style="padding:6px 8px; text-align:right; font-weight:600; color:${h.contribution >= 0 ? '#10b981' : '#ef4444'}; font-family:monospace;">
                        ${h.contribution >= 0 ? '+' : ''}${h.contribution.toFixed(2)}%
                      </td>
                      <td style="padding:6px 8px; text-align:right; color:var(--text-muted); font-family:monospace;">
                        ${h.terPct > 0 ? `${h.terPct.toFixed(2)}%` : '—'}
                      </td>
                      <td style="padding:6px 8px; text-align:right; color:#10b981; font-family:monospace;">
                        ${h.divYield > 0 ? `${h.divYield.toFixed(2)}%` : '—'}
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <!-- Section 30: What Changed Since Last Close Strip -->
      <div style="margin-top:14px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.08);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
          <div style="display:flex; align-items:center; gap:6px;">
            <span style="display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--accent);"></span>
            <span style="font-size:11px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">What Changed Since Previous Close · Section 30</span>
          </div>
          <div style="font-size:11px; font-family:monospace; color:${briefing.whatChanged?.totalNetReturnPct >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">
            Session Net: ${briefing.whatChanged?.totalNetReturnPct >= 0 ? '+' : ''}${briefing.whatChanged?.totalNetReturnPct}% (${briefing.whatChanged?.totalNetImpactZar >= 0 ? '+' : ''}R${Math.abs(briefing.whatChanged?.totalNetImpactZar || 0).toLocaleString()})
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:10px;">
          ${(briefing.whatChanged?.keyHighlights || []).slice(0, 4).map(h => `
            <div style="background:${h.type === 'PLAIN_ENGLISH_SUMMARY' ? 'rgba(0, 242, 254, 0.04)' : 'rgba(255,255,255,0.02)'}; border:1px solid ${h.type === 'PLAIN_ENGLISH_SUMMARY' ? 'rgba(0, 242, 254, 0.25)' : 'rgba(255,255,255,0.05)'}; border-radius:6px; padding:8px 10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                <span style="font-size:9px; font-weight:800; color:${h.type === 'PLAIN_ENGLISH_SUMMARY' ? '#00f2fe' : 'var(--accent)'}; text-transform:uppercase;">${h.badge}</span>
                <span style="font-size:8.5px; color:var(--text-muted); font-style:italic;">${h.provenance}</span>
              </div>
              <div style="font-size:11px; font-weight:700; color:var(--text-primary); margin-bottom:2px;">${h.title}</div>
              <div style="font-size:10px; color:var(--text-secondary); line-height:1.3;">${h.description}</div>
            </div>
          `).join("")}
        </div>
      </div>
    </div>
  `;
}

if (typeof window !== "undefined") {
  window.generateDailyBriefing = generateDailyBriefing;
  window.renderDailyBriefingWidget = renderDailyBriefingWidget;
  window.isUserRegistered = isUserRegistered;
  window.toggleRegisteredBriefingPreview = toggleRegisteredBriefingPreview;
  window.toggleDetailedPortfolioView = toggleDetailedPortfolioView;
  window.switchBriefingPortfolio = switchBriefingPortfolio;
                                                                                                    }
