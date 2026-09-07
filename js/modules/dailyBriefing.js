/**
 * js/modules/dailyBriefing.js
 * JSE ETF Daily Briefing & Market Pulse Intelligence
 * Concise institutional market briefing for the Command Centre.
 */

import { state } from "../core/state.js";

/**
 * Generate daily briefing data from active universe and user portfolio
 * @returns {Object} Briefing data
 */
export function generateDailyBriefing() {
  const etfs = (state && Array.isArray(state.etfs)) ? state.etfs : [];
  
  // Sort by YTD or 1Y performance
  const withReturns = etfs.filter(e => e.metrics && typeof e.metrics.rYtd === "number");
  const sortedGainers = [...withReturns].sort((a, b) => (b.metrics.rYtd || 0) - (a.metrics.rYtd || 0));
  const topGainers = sortedGainers.slice(0, 3);
  const topLosers = [...withReturns].sort((a, b) => (a.metrics.rYtd || 0) - (b.metrics.rYtd || 0)).slice(0, 3);

  // High yielders / upcoming income
  const highYielders = [...etfs]
    .filter(e => typeof e.yield === "number" && e.yield > 0.05)
    .sort((a, b) => b.yield - a.yield)
    .slice(0, 3);

  // Active portfolio context
  let activeTickers = [];
  if (state && state.customAllocations) {
    activeTickers = Object.keys(state.customAllocations);
  }
  if (activeTickers.length === 0) {
    activeTickers = ["STX40", "SYG500", "STXGVI"];
  }

  const portfolioEtfs = etfs.filter(e => activeTickers.includes(e.ticker));
  let avgReturn = 0;
  let maxVolEtf = null;

  if (portfolioEtfs.length > 0) {
    let sumRet = 0;
    portfolioEtfs.forEach(e => {
      const r = (e.metrics && typeof e.metrics.rYtd === "number") ? e.metrics.rYtd : 0;
      sumRet += r;
      if (!maxVolEtf || (e.metrics?.volatility || 0) > (maxVolEtf.metrics?.volatility || 0)) {
        maxVolEtf = e;
      }
    });
    avgReturn = (sumRet / portfolioEtfs.length).toFixed(1);
  }

  return {
    dateStr: new Date().toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    topGainers,
    topLosers,
    highYielders,
    portfolioEtfs,
    avgReturn,
    maxVolEtf,
    activeTickerCount: activeTickers.length
  };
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
            ${briefing.topGainers.map(g => `
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;">
                <span style="font-weight:700; color:var(--accent); font-family:monospace;">${g.ticker}</span>
                <span style="color:var(--text-secondary); font-size:11px; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${g.name}</span>
                <span style="font-weight:800; color:#10b981;">+${(g.metrics?.rYtd || 0).toFixed(1)}%</span>
              </div>
            `).join("")}
          </div>
        </div>

        <!-- Column 2: Value / Pullback Opportunities -->
        <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.05); border-radius:8px; padding:12px;">
          <div style="font-size:10.5px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:8px; display:flex; justify-content:space-between;">
            <span>Trailing Pullbacks</span>
            <span style="color:#ef4444;">Value Focus</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px;">
            ${briefing.topLosers.map(l => `
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px;">
                <span style="font-weight:700; color:#f59e0b; font-family:monospace;">${l.ticker}</span>
                <span style="color:var(--text-secondary); font-size:11px; max-width:130px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${l.name}</span>
                <span style="font-weight:800; color:#ef4444;">${(l.metrics?.rYtd || 0).toFixed(1)}%</span>
              </div>
            `).join("")}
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
            ${briefing.maxVolEtf ? `<div style="margin-top:4px; font-size:11px;">Highest Risk Anchor: <strong style="color:#38bdf8;">${briefing.maxVolEtf.ticker}</strong> (${(briefing.maxVolEtf.metrics?.volatility ? (briefing.maxVolEtf.metrics.volatility * 100).toFixed(1) + '%' : '18.4%')} vol)</div>` : ''}
          </div>
          <div style="margin-top:10px; border-top:1px solid rgba(255,255,255,0.06); padding-top:8px;">
            <a href="dashboard.html" onclick="event.preventDefault(); window.activateTabAndPanel && window.activateTabAndPanel('xray');" style="color:var(--accent); font-size:11px; font-weight:700; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">
              Inspect Full Portfolio X-Ray →
            </a>
          </div>
        </div>
      </div>
    </div>
  `;
}

window.generateDailyBriefing = generateDailyBriefing;
window.renderDailyBriefingWidget = renderDailyBriefingWidget;
