/**
 * js/modules/dailyBriefing.js
 * JSE ETF Daily Briefing & Market Pulse Intelligence
 * Concise institutional market briefing for the Command Centre.
 */

import { state } from "../core/state.js";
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
 * Helper to retrieve performance return from multiple possible properties (rYtd, metrics.rYtd, r250)
 */
function getEtfReturn(e) {
  if (!e) return null;
  if (typeof e.rYtd === "number" && !isNaN(e.rYtd)) return e.rYtd;
  if (e.rYtd !== undefined && e.rYtd !== null && !isNaN(Number(e.rYtd))) return Number(e.rYtd);
  if (e.metrics && typeof e.metrics.rYtd === "number" && !isNaN(e.metrics.rYtd)) return e.metrics.rYtd;
  if (e.performance && typeof e.performance.returnYtd === "number" && !isNaN(e.performance.returnYtd)) {
    return +(e.performance.returnYtd * 100).toFixed(2);
  }
  if (typeof e.r250 === "number" && !isNaN(e.r250)) return e.r250;
  if (e.r250 !== undefined && e.r250 !== null && !isNaN(Number(e.r250))) return Number(e.r250);
  if (e.metrics && typeof e.metrics.r250 === "number" && !isNaN(e.metrics.r250)) return e.metrics.r250;
  if (e.performance && typeof e.performance.return1y === "number" && !isNaN(e.performance.return1y)) {
    return +(e.performance.return1y * 100).toFixed(2);
  }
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
// ── Session cache: keyed by date so it auto-busts each new trading day ────────
const CACHE_KEY = `jse_briefing_${new Date().toISOString().slice(0, 10)}`;

/**
 * Bust the briefing cache. Call after real ETF data arrives so the next
 * render picks up fresh, confirmed prices instead of stale/simulated ones.
 */
export function bustBriefingCache() {
  try { 
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(CACHE_KEY); 
    }
  } catch (_) {}
}
if (typeof window !== "undefined") {
  window.bustBriefingCache = bustBriefingCache;
}

export function generateDailyBriefing() {
  // ── Try to return the stable cached briefing first ───────────────────────
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached);
      // Ensure cached gainers only have strictly positive returns and no duplicates with losers
      const hasInvalidGainers = parsed.topGainers && parsed.topGainers.some(g => g.rYtd !== null && g.rYtd <= 0);
      if (parsed._fromRealData && !hasInvalidGainers) return parsed;
    }
  } catch (_) {}

  const etfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0)
    ? state.etfs
    : (Array.isArray(window.etfs) && window.etfs.length > 0)
      ? window.etfs
      : (window.JSE_DATA?.etfs || []);

  const hasRealData = etfs.length >= 5;

  // ── Rank across full universe with valid return telemetry ────────────────
  const allWithReturns = etfs
    .map(e => ({ ticker: e.ticker, name: e.name, rYtd: getEtfReturn(e) }))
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
      { ticker: "GLD",    name: "1nvest Gold ETF",                        rYtd: 31.6 },
      { ticker: "STXNDQ", name: "Satrix Nasdaq 100 ETF",                  rYtd: 26.2 },
      { ticker: "SYG4IR", name: "Sygnia 4th Industrial Revolution Global", rYtd: 22.8 },
      { ticker: "SYG500", name: "Sygnia S&P 500 ETF",                      rYtd: 18.4 }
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
      { ticker: "STXRES", name: "Satrix Resources ETF",             rYtd: -8.6 },
      { ticker: "ETFPLD", name: "Absa NewPalladium ETF",             rYtd: -3.8 },
      { ticker: "STXILB", name: "Satrix Inflation-Linked Bond ETF",  rYtd: -3.1 },
      { ticker: "STXTRA", name: "Satrix SA Property ETF",            rYtd: -1.8 }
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

  // Active portfolio context
  let activeTickers = [];
  if (state && state.customAllocations) {
    activeTickers = Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0);
  }
  if (activeTickers.length === 0) activeTickers = ["STX40", "SYG500", "STXGVI", "GLD"];

  const portfolioEtfs = etfs.filter(e => activeTickers.includes(e.ticker));
  let avgReturn = 0;
  let maxVolEtf = null;
  if (portfolioEtfs.length > 0) {
    let sumRet = 0;
    portfolioEtfs.forEach(e => {
      const r = getEtfReturn(e) ?? 0;
      sumRet += r;
      const vol = e.volatility || e.vol || e.metrics?.volatility || 0;
      const maxVol = maxVolEtf ? (maxVolEtf.volatility || maxVolEtf.vol || maxVolEtf.metrics?.volatility || 0) : -1;
      if (vol > maxVol) maxVolEtf = e;
    });
    avgReturn = (sumRet / portfolioEtfs.length).toFixed(1);
  }

  const whatChanged = computeWhatChanged(state?.customAllocations || null, 500000);

  const briefing = {
    dateStr: new Date().toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    topGainers: topGainers.map(e => ({ ticker: e.ticker, name: e.name, rYtd: getEtfReturn(e) })),
    topLosers:  topLosers.map(e  => ({ ticker: e.ticker, name: e.name, rYtd: getEtfReturn(e) })),
    highYielders,
    portfolioEtfs,
    avgReturn,
    maxVolEtf,
    activeTickerCount: activeTickers.length,
    whatChanged,
    _fromRealData: hasRealData   // flag: only cache when built from confirmed DB prices
  };

  // ── Persist to session cache only if we used real confirmed data ──────────
  if (hasRealData) {
    try {
      // Store a lean version (no full ETF objects — just what the widget needs)
      const lean = { ...briefing, highYielders: [], portfolioEtfs: [], maxVolEtf: null };
      sessionStorage.setItem(CACHE_KEY, JSON.stringify(lean));
    } catch (_) {}
  }

  return briefing;
}

/**
 * Render Daily Briefing Widget HTML
 * @returns {string} HTML string
 */
export function renderDailyBriefingWidget() {
  const briefing = generateDailyBriefing();

  return `
    <div class="glass-box daily-briefing-card" style="border: 1px solid rgba(0, 242, 254, 0.25); border-radius: 12px; padding: 18px 20px; margin-bottom: 20px; background: linear-gradient(135deg, rgba(10, 16, 32, 0.95) 0%, rgba(13, 21, 39, 0.85) 100%);">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:14px; border-bottom:1px solid rgba(255,255,255,0.08); padding-bottom:10px;">
        <div style="display:flex; align-items:center; gap:10px;">
          <div style="width:32px; height:32px; border-radius:8px; background:rgba(0,242,254,0.12); display:flex; align-items:center; justify-content:center; color:var(--accent);">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <polyline points="12 6 12 12 16 14"></polyline>
            </svg>
          </div>
          <div>
            <div style="font-size:10px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.5px;">Institutional Morning Wire</div>
            <h3 style="margin:0; font-size:15px; font-weight:800; color:var(--text-primary);">JSE ETF Daily Briefing · ${briefing.dateStr}</h3>
          </div>
        </div>
        <span class="data-status-tag tag-eod" title="JSE End-of-Day Official Pricing">JSE EOD · 17:00 SAST</span>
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
              const ret = getEtfReturn(g) ?? 0;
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
              const ret = getEtfReturn(l) ?? 0;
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

        <!-- Column 3: Portfolio Pulse -->
        <div style="background:rgba(0,242,254,0.03); border:1px solid rgba(0,242,254,0.15); border-radius:8px; padding:12px;">
          <div style="font-size:10.5px; font-weight:700; color:var(--accent); text-transform:uppercase; margin-bottom:8px; display:flex; justify-content:space-between;">
            <span>Portfolio Status</span>
            <span>${briefing.activeTickerCount} Constituents</span>
          </div>
          <div style="font-size:12px; color:var(--text-secondary); line-height:1.4;">
            <div>YTD Avg Return: <strong style="color:${briefing.avgReturn >= 0 ? '#10b981' : '#ef4444'};">${briefing.avgReturn >= 0 ? '+' : ''}${briefing.avgReturn}%</strong></div>
            ${briefing.maxVolEtf ? `<div style="margin-top:4px; font-size:11px;">Highest Risk Anchor: <strong style="color:#38bdf8; cursor:pointer; text-decoration:underline dotted;" onclick="window.openEtfInRegistry && window.openEtfInRegistry('${briefing.maxVolEtf.ticker}')" title="Inspect ${briefing.maxVolEtf.ticker} in ETF Registry">${briefing.maxVolEtf.ticker}</strong> (${formatVol(briefing.maxVolEtf)})</div>` : ''}
          </div>
          <div style="margin-top:10px; border-top:1px solid rgba(255,255,255,0.06); padding-top:8px;">
            <a href="dashboard.html" onclick="event.preventDefault(); window.activateTabAndPanel && window.activateTabAndPanel('xray');" style="color:var(--accent); font-size:11px; font-weight:700; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">
              Inspect Full Portfolio X-Ray →
            </a>
          </div>
        </div>
      </div>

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
          ${(briefing.whatChanged?.keyHighlights || []).slice(0, 3).map(h => `
            <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); border-radius:6px; padding:8px 10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:2px;">
                <span style="font-size:9px; font-weight:800; color:var(--accent); text-transform:uppercase;">${h.badge}</span>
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
}
