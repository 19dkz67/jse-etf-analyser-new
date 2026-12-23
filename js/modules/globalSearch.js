/**
 * js/modules/globalSearch.js
 * Universal Command Palette & Global Search (Ctrl+K / Cmd+K)
 * Institutional-grade search across ETFs, Portfolios, Tools, and Quick Actions.
 */

import { state } from "../core/state.js";
import { calculateEtfQualityScore } from "./etfQualityScore.js";

let paletteOverlay = null;
let paletteInput = null;
let paletteResults = null;
let activeIndex = -1;
let currentItems = [];

const WORKSTATION_TOOLS = [
  { id: "dashboard", name: "Command Centre", subtitle: "Executive Portfolio & Market Dashboard", category: "COMMAND", href: "dashboard.html", tab: "dashboard", icon: "layout-dashboard" },
  { id: "wizard", name: "Guided Investment Wizard", subtitle: "9-step portfolio builder, risk profile & historical backtest", category: "BUILD", href: "wizard.html", tab: "wizard", icon: "compass" },
  { id: "explorer", name: "ETF Explorer", subtitle: "Full JSE ETF Registry & Discovery", category: "DISCOVER", href: "explorer.html", tab: "registry", icon: "compass" },
  { id: "screener", name: "ETF Screener", subtitle: "Multi-factor filtering, cost & performance rank", category: "DISCOVER", href: "screener.html", tab: "screener", icon: "filter" },
  { id: "scanner", name: "Opportunity Scanner", subtitle: "10-factor ETF opportunity & risk radar", category: "DISCOVER", href: "scanner.html", tab: "scanner", icon: "radar" },
  { id: "compare", name: "ETF Battlecards", subtitle: "Head-to-head comparison & What Actually Matters", category: "DISCOVER", href: "compare.html", tab: "compare", icon: "columns-2" },
  { id: "portfolios", name: "Portfolio Builder", subtitle: "Custom basket allocation & factor weighting", category: "BUILD", href: "portfolios.html", tab: "portfolios", icon: "briefcase" },
  { id: "optimizer", name: "Portfolio Optimizer", subtitle: "11-model MPT, HRP, Black-Litterman & Sharpe maximization", category: "BUILD", href: "optimizer.html", tab: "optimizer", icon: "pie-chart" },
  { id: "research", name: "AI Research & Committee", subtitle: "20-agent institutional ETF research desk & debate", category: "ANALYSE", href: "research.html", tab: "research", icon: "brain" },
  { id: "analytics", name: "ETF Analytics", subtitle: "Deep-dive fund metrics, risk & history", category: "ANALYSE", href: "analytics.html", tab: "analytics", icon: "activity" },
  { id: "xray", name: "Portfolio Look-Through X-Ray", subtitle: "Aggregate underlying company ownership", category: "ANALYSE", href: "xray.html", tab: "xray", icon: "scan-search" },
  { id: "overlap", name: "Overlap Matrix", subtitle: "Constituent overlap & concentration diagnostics", category: "ANALYSE", href: "overlap.html", tab: "overlap", icon: "layers" },
  { id: "backtester", name: "Backtesting Laboratory", subtitle: "Historical compounding & drawdown simulation", category: "BACKTEST", href: "backtester.html", tab: "backtester", icon: "history" },
  { id: "frontier", name: "Efficient Frontier", subtitle: "Risk-return trade-off curve", category: "BACKTEST", href: "frontier.html", tab: "frontier", icon: "trending-up" },
  { id: "tracker", name: "Portfolio Tracker", subtitle: "Multi-portfolio ledger, XIRR, TWR, CSV import & simulator", category: "MONITOR", href: "tracker.html", tab: "tracker", icon: "wallet" },
  { id: "tfsa", name: "TFSA Tracker", subtitle: "Tax-Free Savings & R46k annual / R500k lifetime SARS audit", category: "MONITOR", href: "tfsa.html", tab: "tfsa", icon: "shield-check" },
  { id: "pnl", name: "Portfolio P&L & Holdings Pie", subtitle: "Gains, losses, holdings pie & payment-date dividends", category: "MONITOR", href: "pnl.html", tab: "pnl-report", icon: "pie-chart" },
  { id: "dividends", name: "Dividends & Income", subtitle: "12-month yield, tax analysis & 1–20Y income forecaster", category: "MONITOR", href: "dividends.html", tab: "dividends", icon: "calendar" },
  { id: "alerts", name: "Alerts & 13 Triggers", subtitle: "13-trigger JSE ETF surveillance, RRG rotation & Telegram/Email/Webhook delivery", category: "MONITOR", href: "alerts.html", tab: "alerts", icon: "bell-ring" },
  { id: "sens", name: "Portfolio SENS Feed", subtitle: "Company news & regulatory filings", category: "MONITOR", href: "sens.html", tab: "sens", icon: "bell" },
  { id: "data-quality", name: "Data Quality Centre", subtitle: "Master ETF registry, validation checks, freshness & audit trail", category: "MONITOR", href: "data-quality.html", tab: "data-quality", icon: "database" },
  { id: "reports", name: "Investment Reports Studio", subtitle: "Generate institutional PDF & Excel reports (6 report types)", category: "MONITOR", href: "reports.html", tab: "reports", icon: "file-bar-chart-2" },
  { id: "quant", name: "Advanced Quant", subtitle: "Factor analysis, correlations & risk parity", category: "QUANT", href: "quant.html", tab: "quant", icon: "cpu" },
  { id: "currencies", name: "Currencies & Macro", subtitle: "USD/ZAR rate & benchmark comparisons", category: "MARKET", href: "currencies.html", tab: "currencies", icon: "banknote" },
  { id: "institutional", name: "Institutional & API", subtitle: "Versioning, team workspaces, RBAC & API lineage", category: "WORKSPACE", href: "institutional.html", tab: "institutional", icon: "building-2" },
  { id: "help", name: "Education & Help Centre", subtitle: "Structured JSE ETF Academy, interactive labs, quiz & glossary", category: "LEARN", href: "help.html", tab: "help", icon: "book-open" }
];

const QUICK_ACTIONS = [
  { id: "action-wizard", name: "Launch Guided Investment Wizard", subtitle: "9-step portfolio constructor for beginners & intermediates", category: "ACTION", handler: () => window.openGuidedWizard ? window.openGuidedWizard() : (window.switchTabTo && window.switchTabTo("wizard")) },
  { id: "action-report-monthly", name: "Generate Executive Monthly Report (PDF/Excel)", subtitle: "Open Reporting Studio with automated monthly executive summary", category: "ACTION", handler: () => window.openReportStudio ? window.openReportStudio("executive_monthly") : (window.switchTabTo && window.switchTabTo("reports")) },
  { id: "action-beginner-mode", name: "Toggle Beginner Mode / Pro Mode", subtitle: "Simplify navigation by hiding advanced quant labs until needed", category: "ACTION", handler: () => window.toggleExperienceMode && window.toggleExperienceMode() },
  { id: "action-shortcuts", name: "Show Keyboard Shortcuts (?)", subtitle: "View all navigation chords (g+d, g+b, g+t, [, /)", category: "ACTION", handler: () => window.openShortcutsModal && window.openShortcutsModal() },
  { id: "action-health", name: "Inspect Portfolio Health", subtitle: "View 9-factor institutional audit and explanations", category: "ACTION", handler: () => window.openHealthScoreModal && window.openHealthScoreModal() },
  { id: "action-alerts", name: "Evaluate Active ETF Alerts (13 Triggers)", subtitle: "Open Alerts & Triggers workspace and sweep all 13 ETF surveillance categories", category: "ACTION", handler: () => { if (window.switchTabTo) window.switchTabTo("alerts"); setTimeout(() => window.evaluateAlertRules && window.evaluateAlertRules({ respectCooldown: false, silent: false }), 120); } },
  { id: "action-data", name: "Data Quality & Provenance", subtitle: "Open Central Data Quality Centre & validation checks", category: "ACTION", handler: () => window.switchTabTo ? window.switchTabTo("data-quality") : (window.openDataQualityCentre && window.openDataQualityCentre()) },
  { id: "action-stress", name: "Run Portfolio Stress Test", subtitle: "Simulate COVID-19 and 2008 financial shocks", category: "ACTION", handler: () => window.openStressTestModal && window.openStressTestModal() },
  { id: "action-monte-carlo", name: "Run Monte Carlo Simulation", subtitle: "1,000 statistical return trials across 10 years", category: "ACTION", handler: () => window.openMonteCarloModal && window.openMonteCarloModal() },
  { id: "action-factor", name: "Multi-Factor Institutional Exposure Model", subtitle: "6-factor Z-scores (Value, Momentum, Quality, Size, Growth, Low Vol)", category: "ACTION", handler: () => window.openFactorAnalysisModal ? window.openFactorAnalysisModal() : (window.location.href = "quant.html") },
  { id: "action-theme-toggle", name: "Toggle Visual Theme (Light/Dark)", subtitle: "Switch between Obsidian Dark and Ivory Light mode", category: "ACTION", handler: () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    if (typeof window.setTheme === "function") {
      window.setTheme(isLight ? "dark" : "light");
    } else {
      document.documentElement.setAttribute("data-theme", isLight ? "dark" : "light");
    }
  }},
  { id: "action-reset-benchmark", name: "Reset to 4-ETF Core Benchmark", subtitle: "Load STX40 (40%), SYG500 (35%), STXGVI (15%), GLD (10%)", category: "ACTION", handler: () => window.resetCommandPortfolioToDefault && window.resetCommandPortfolioToDefault() }
];

export function initGlobalSearch() {
  injectPaletteDOM();
  bindKeyboardShortcuts();
  if (typeof window !== "undefined") {
    window.openGlobalSearchPalette = openPalette;
  }
  console.log("[GlobalSearch] Initialized universal Command Palette (Ctrl+K / /).");
}

function injectPaletteDOM() {
  if (document.getElementById("command-palette-overlay")) return;

  const overlay = document.createElement("div");
  overlay.id = "command-palette-overlay";
  overlay.className = "command-palette-overlay hide";
  overlay.innerHTML = `
    <div class="command-palette-modal" role="dialog" aria-modal="true" aria-label="Global Search and Commands">
      <div class="command-palette-input-wrap">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--accent); flex-shrink:0;">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input type="text" id="command-palette-input" class="command-palette-input" placeholder="Search 140+ ETFs, portfolios, tools, or type 'help' (Esc to exit)..." autocomplete="off" spellcheck="false" />
        <span style="font-size:11px; font-weight:700; color:var(--text-muted); background:rgba(255,255,255,0.08); padding:3px 6px; border-radius:4px;">ESC</span>
      </div>
      <div id="command-palette-results" class="command-palette-results"></div>
      <div style="padding:8px 16px; border-top:1px solid rgba(255,255,255,0.06); display:flex; justify-content:space-between; align-items:center; font-size:11px; color:var(--text-muted);">
        <span><kbd style="background:rgba(255,255,255,0.08); padding:2px 4px; border-radius:3px;">↑</kbd> <kbd style="background:rgba(255,255,255,0.08); padding:2px 4px; border-radius:3px;">↓</kbd> to navigate</span>
        <span><kbd style="background:rgba(255,255,255,0.08); padding:2px 4px; border-radius:3px;">Enter</kbd> to select</span>
        <span>JSE ETF Terminal</span>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  paletteOverlay = overlay;
  paletteInput = document.getElementById("command-palette-input");
  paletteResults = document.getElementById("command-palette-results");

  // Click outside modal to close
  paletteOverlay.addEventListener("click", (e) => {
    if (e.target === paletteOverlay) {
      closePalette();
    }
  });

  // Handle typing search
  paletteInput.addEventListener("input", () => {
    renderResults(paletteInput.value.trim());
  });

  // Handle keyboard navigation inside search input
  paletteInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closePalette();
      e.preventDefault();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      executeActive();
    }
  });
}

function bindKeyboardShortcuts() {
  window.addEventListener("keydown", (e) => {
    // Ctrl+K or Cmd+K
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      togglePalette();
    }
  });

  // Also bind any element with data-action="open-global-search"
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-action='open-global-search'], #header-search-btn, .header-search-trigger, .sidebar-search-btn");
    if (trigger) {
      e.preventDefault();
      openPalette();
    }
  });
}

export function openPalette(initialQuery = "") {
  if (!paletteOverlay) injectPaletteDOM();
  paletteOverlay.classList.remove("hide");
  paletteInput.value = initialQuery;
  paletteInput.focus();
  renderResults(initialQuery);
}

export function closePalette() {
  if (paletteOverlay) {
    paletteOverlay.classList.add("hide");
    if (paletteInput) paletteInput.value = "";
  }
}

export function togglePalette() {
  if (paletteOverlay && !paletteOverlay.classList.contains("hide")) {
    closePalette();
  } else {
    openPalette();
  }
}

function renderResults(query) {
  activeIndex = -1;
  currentItems = [];

  const q = query.toLowerCase();
  const etfs = (state && Array.isArray(state.etfs) && state.etfs.length > 0) ? state.etfs : (window.etfs || []);
  const portfolios = (state && state.predefinedPortfolios) ? Object.entries(state.predefinedPortfolios) : [];

  let html = "";

  // 1. Matched Tools
  const matchedTools = WORKSTATION_TOOLS.filter(t => 
    !q || t.name.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q) || t.id.includes(q)
  ).slice(0, 5);

  if (matchedTools.length > 0) {
    html += `<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; padding:6px 8px; letter-spacing:0.5px;">Workstation Tools</div>`;
    matchedTools.forEach(t => {
      const idx = currentItems.length;
      currentItems.push({ type: "tool", item: t });
      html += `
        <div class="command-palette-item" data-idx="${idx}">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="width:28px; height:28px; border-radius:6px; background:rgba(212, 168, 75,0.1); display:flex; align-items:center; justify-content:center; color:var(--accent); font-weight:700; font-size:12px;">
              ${t.name.charAt(0)}
            </div>
            <div>
              <div style="font-weight:600; font-size:13px;">${highlightMatch(t.name, q)}</div>
              <div style="font-size:11px; color:var(--text-muted);">${t.subtitle}</div>
            </div>
          </div>
          <span style="font-size:10px; color:var(--accent); background:rgba(212, 168, 75,0.08); padding:3px 8px; border-radius:4px; font-weight:600;">${t.category}</span>
        </div>
      `;
    });
  }

  // 2. Matched ETFs
  const matchedEtfs = etfs.filter(e => 
    !q || e.ticker.toLowerCase().includes(q) || (e.name && e.name.toLowerCase().includes(q)) || (e.issuer && e.issuer.toLowerCase().includes(q)) || (e.assetClass && e.assetClass.toLowerCase().includes(q))
  ).slice(0, 8);

  if (matchedEtfs.length > 0) {
    html += `<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; padding:10px 8px 6px 8px; letter-spacing:0.5px;">JSE ETFs (${matchedEtfs.length})</div>`;
    matchedEtfs.forEach(e => {
      const idx = currentItems.length;
      currentItems.push({ type: "etf", item: e });
      const rawTer = parseFloat(e.ter || 0);
      const ter = rawTer > 0.05 ? rawTer.toFixed(2) + "%" : (rawTer * 100).toFixed(2) + "%";
      const rawYield = parseFloat(e.yield || 0);
      const yieldPct = rawYield > 0.15 ? rawYield.toFixed(2) + "%" : (rawYield * 100).toFixed(2) + "%";
      const qScore = calculateEtfQualityScore(e);
      html += `
        <div class="command-palette-item" data-idx="${idx}">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="min-width:54px; text-align:center; padding:3px 6px; background:rgba(255,255,255,0.06); border-radius:4px; font-family:monospace; font-weight:700; font-size:12px; color:var(--accent);">
              ${highlightMatch(e.ticker, q)}
            </div>
            <div>
              <div style="font-weight:600; font-size:13px;">${highlightMatch(e.name || e.ticker, q)}</div>
              <div style="font-size:11px; color:var(--text-muted);">${e.issuer || "JSE"} · ${e.assetClass || "Equity"}</div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:12px; text-align:right;">
            <div>
              <div style="font-size:11px; font-weight:600; color:var(--text-primary);">TER: ${ter}</div>
              <div style="font-size:10px; color:var(--text-muted);">Yield: ${yieldPct}</div>
            </div>
            <div class="quality-score-badge ${qScore.tierClass}" style="padding:2px 7px; border-radius:4px; font-size:10.5px;" title="Quality Score: ${qScore.total}/100 (${qScore.grade})">
              <span>${qScore.total}</span>
              <span style="font-size:9px; opacity:0.8;">${qScore.grade}</span>
            </div>
          </div>
        </div>
      `;
    });
  }

  // 3. Matched Portfolios
  const matchedPfs = portfolios.filter(([k, p]) => 
    !q || k.toLowerCase().includes(q) || (p.name && p.name.toLowerCase().includes(q)) || (p.tagline && p.tagline.toLowerCase().includes(q))
  ).slice(0, 3);

  if (matchedPfs.length > 0) {
    html += `<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; padding:10px 8px 6px 8px; letter-spacing:0.5px;">Model Portfolios</div>`;
    matchedPfs.forEach(([k, p]) => {
      const idx = currentItems.length;
      currentItems.push({ type: "portfolio", key: k, item: p });
      html += `
        <div class="command-palette-item" data-idx="${idx}">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="width:28px; height:28px; border-radius:6px; background:rgba(212, 168, 75,0.15); display:flex; align-items:center; justify-content:center; color:#e2bc69; font-weight:700; font-size:12px;">
              P
            </div>
            <div>
              <div style="font-weight:600; font-size:13px;">${highlightMatch(p.name || k, q)}</div>
              <div style="font-size:11px; color:var(--text-muted);">${p.tagline || "Curated Portfolio"}</div>
            </div>
          </div>
          <span style="font-size:11px; color:#e2bc69; font-weight:600;">Load Strategy →</span>
        </div>
      `;
    });
  }

  // 4. Quick Actions
  const matchedActions = QUICK_ACTIONS.filter(a => 
    !q || a.name.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q) || a.id.includes(q)
  ).slice(0, 4);

  if (matchedActions.length > 0) {
    html += `<div style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; padding:10px 8px 6px 8px; letter-spacing:0.5px;">Quick Actions &amp; Tools</div>`;
    matchedActions.forEach(a => {
      const idx = currentItems.length;
      currentItems.push({ type: "action", item: a });
      html += `
        <div class="command-palette-item" data-idx="${idx}">
          <div style="display:flex; align-items:center; gap:10px;">
            <div style="width:28px; height:28px; border-radius:6px; background:rgba(46, 194, 130,0.15); display:flex; align-items:center; justify-content:center; color:#2ec282; font-weight:700; font-size:13px;">
              ⚡
            </div>
            <div>
              <div style="font-weight:600; font-size:13px;">${highlightMatch(a.name, q)}</div>
              <div style="font-size:11px; color:var(--text-muted);">${a.subtitle}</div>
            </div>
          </div>
          <span style="font-size:10px; color:#2ec282; background:rgba(46, 194, 130,0.08); padding:3px 8px; border-radius:4px; font-weight:700;">RUN</span>
        </div>
      `;
    });
  }

  if (currentItems.length === 0) {
    html = `
      <div style="padding:32px 16px; text-align:center; color:var(--text-muted);">
        <p style="font-size:14px; font-weight:600; margin-bottom:4px;">No matching results for "${query}"</p>
        <p style="font-size:12px;">Try searching for ticker symbols (e.g. STX40, SYG500), issuers, or tools like "X-Ray" or "Optimizer".</p>
      </div>
    `;
  }

  paletteResults.innerHTML = html;

  // Re-bind mouse hover / click
  paletteResults.querySelectorAll(".command-palette-item").forEach(itemEl => {
    itemEl.addEventListener("mouseenter", () => {
      const idx = parseInt(itemEl.dataset.idx, 10);
      setActive(idx);
    });
    itemEl.addEventListener("click", () => {
      const idx = parseInt(itemEl.dataset.idx, 10);
      activeIndex = idx;
      executeActive();
    });
  });

  if (currentItems.length > 0) {
    setActive(0);
  }
}

function setActive(idx) {
  activeIndex = idx;
  const items = paletteResults.querySelectorAll(".command-palette-item");
  items.forEach((el, i) => {
    el.classList.toggle("active", i === activeIndex);
    if (i === activeIndex) {
      el.scrollIntoView({ block: "nearest" });
    }
  });
}

function moveActive(delta) {
  if (currentItems.length === 0) return;
  let next = activeIndex + delta;
  if (next < 0) next = currentItems.length - 1;
  if (next >= currentItems.length) next = 0;
  setActive(next);
}

function executeActive() {
  if (activeIndex < 0 || activeIndex >= currentItems.length) return;
  const selected = currentItems[activeIndex];
  closePalette();

  if (selected.type === "tool") {
    if (typeof window.activateTabAndPanel === "function") {
      window.activateTabAndPanel(selected.item.tab);
      history.pushState({ tab: selected.item.tab }, "", selected.item.href);
    } else {
      window.location.href = selected.item.href;
    }
  } else if (selected.type === "etf") {
    const ticker = selected.item.ticker;
    if (typeof window.activateTabAndPanel === "function") {
      window.activateTabAndPanel("analytics");
      history.pushState({ tab: "analytics" }, "", "analytics.html?ticker=" + ticker);
      if (typeof window.selectAnalyticsTicker === "function") {
        window.selectAnalyticsTicker(ticker);
      }
    } else {
      window.location.href = "analytics.html?ticker=" + ticker;
    }
  } else if (selected.type === "portfolio") {
    if (typeof window.setActiveUserPortfolio === "function") {
      window.setActiveUserPortfolio(selected.key);
    }
    if (typeof window.activateTabAndPanel === "function") {
      window.activateTabAndPanel("portfolios");
      history.pushState({ tab: "portfolios" }, "", "portfolios.html");
    } else {
      window.location.href = "portfolios.html";
    }
  } else if (selected.type === "action") {
    if (typeof selected.item.handler === "function") {
      selected.item.handler();
    }
  }
}

function highlightMatch(text, query) {
  if (!text || !query) return text || "";
  const index = text.toLowerCase().indexOf(query);
  if (index === -1) return text;
  const match = text.substr(index, query.length);
  return `${text.substring(0, index)}<mark style="background:rgba(212, 168, 75,0.25); color:var(--accent); padding:0 1px; border-radius:2px;">${match}</mark>${text.substring(index + query.length)}`;
}

// Make accessible globally
window.initGlobalSearch = initGlobalSearch;
window.openGlobalSearch = openPalette;
window.toggleGlobalSearch = togglePalette;
