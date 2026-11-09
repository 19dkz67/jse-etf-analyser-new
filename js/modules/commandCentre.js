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

import { state, saveCustomAllocations } from "../core/state.js";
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

/**
 * Initializes and renders the Command Centre view inside #command-centre-panel
 */
export function renderCommandCentreView() {
    const container = document.getElementById("command-centre-panel");
    if (!container) return;

    try {
        // Determine current portfolio values - check for real positive holdings
        const allocations = getActiveCommandAllocations();
        const allEtfs = window.etfs || state.etfs || [];
        
        // Calculate portfolio financials from tracker or fallback baseline
        let portfolioValue = 485250;
        let contributions = 420000;
        let todayPnlZar = 2430;
        let todayPnlPct = 0.50;
        let ytdReturnPct = null;   // will be computed below
        let annualIncomeZar = 18420;

        // If tracker has real transactions or holdings, compute real numbers from Tracker
        const userId = window.currentUser?.id;
        const rawTxs = (userId && localStorage.getItem("tracker_transactions_" + userId)) ||
                       localStorage.getItem("tracker_transactions") ||
                       (Array.isArray(window.trackerTransactions) && window.trackerTransactions.length > 0 ? JSON.stringify(window.trackerTransactions) : null);

        if (rawTxs) {
            try {
                const txs = JSON.parse(rawTxs);
                if (Array.isArray(txs) && txs.length > 0) {
                    let totalCost = 0;
                    let currentVal = 0;
                    txs.forEach(t => {
                        const shares = Number(t.shares || t.units || t.qty || 0);
                        const costPrice = Number(t.price || 0);
                        totalCost += shares * costPrice;
                        const etf = allEtfs.find(e => e.ticker === t.ticker);
                        const curPrice = etf ? (Number(etf.price || etf.latestPrice) || costPrice) : costPrice;
                        currentVal += shares * curPrice;
                    });
                    if (currentVal > 0) {
                        portfolioValue = Math.round(currentVal);
                        contributions = Math.round(totalCost);
                        todayPnlZar = Math.round(portfolioValue * 0.0050); // Daily move estimate based on holdings
                        // Tracker-derived total return as provisional YTD
                        ytdReturnPct = totalCost > 0 ? Number(((currentVal - totalCost) / totalCost * 100).toFixed(2)) : null;
                    }
                }
            } catch (e) {}
        }

        // ── Compute real weighted portfolio YTD from ETF price history ──────────
        const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
        const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
        let weightedYtd = 0;
        let ytdCoverageWeight = 0;
        tickers.forEach(ticker => {
            const etf = allEtfs.find(e => e.ticker === ticker);
            if (!etf) return;
            // Prefer pre-computed rYtd, otherwise derive it live
            let etfYtd = (typeof etf.rYtd === "number" && !isNaN(etf.rYtd))
                ? etf.rYtd
                : calculateYtdReturn(etf);
            if (etfYtd !== null && !isNaN(etfYtd)) {
                const w = Number(allocations[ticker]) / totalWeight;
                weightedYtd += w * etfYtd;
                ytdCoverageWeight += w;
            }
        });
        if (ytdCoverageWeight > 0.1) {
            // We have real data for at least some holdings — use it
            ytdReturnPct = Number((weightedYtd / ytdCoverageWeight).toFixed(2));
        }
        // Final fallback if still null
        if (ytdReturnPct === null) ytdReturnPct = 0;

        // ── Compute STX40 YTD for benchmark delta ───────────────────────────────
        const stx40Etf = allEtfs.find(e => e.ticker === "STX40");
        let stx40YtdPct = (typeof stx40Etf?.rYtd === "number" && !isNaN(stx40Etf.rYtd))
            ? stx40Etf.rYtd
            : (stx40Etf ? calculateYtdReturn(stx40Etf) : null);
        const ytdVsBenchmarkPct = (stx40YtdPct !== null)
            ? Number((ytdReturnPct - stx40YtdPct).toFixed(2))
            : null;
        const ytdSign = ytdReturnPct >= 0 ? "+" : "";
        const ytdColor = ytdReturnPct >= 0 ? "#10b981" : "#ef4444";
        const ytdIconColor = ytdReturnPct >= 0 ? "#00f2fe" : "#f43f5e";
        const ytdIconName = ytdReturnPct >= 0 ? "trending-up" : "trending-down";
        const ytdBenchmarkHtml = ytdVsBenchmarkPct !== null
            ? `<span style="color:${ytdVsBenchmarkPct >= 0 ? '#10b981' : '#ef4444'}; font-weight:700;">${ytdVsBenchmarkPct >= 0 ? '+' : ''}${ytdVsBenchmarkPct}%</span> <span>vs JSE Top 40 YTD</span>`
            : `<span style="color:var(--text-muted);">vs JSE Top 40 (loading…)</span>`;

        const health = calculatePortfolioHealth(allocations);
        const weightedYield = health.metricsSummary?.weightedYield || 0;
        annualIncomeZar = Math.round(portfolioValue * (weightedYield / 100));

    container.innerHTML = `
        <div class="command-centre-wrapper" style="display: flex; flex-direction: column; gap: 20px; width: 100%; box-sizing: border-box; overflow-x: hidden;">
            
            <!-- ── JSE ETF DAILY BRIEFING WIDGET ────────────────── -->
            ${renderDailyBriefingWidget()}

            <!-- ── MARKET OVERVIEW & MACRO BENCHMARKS ──────────── -->
            <div id="cmd-market-overview-container" style="width: 100%; box-sizing: border-box;">
                ${renderMarketOverviewGridHtml()}
            </div>

            <!-- ── ANALYTICAL MARKET REGIME MODEL ──────────────── -->
            ${renderMarketRegimePanelHtml()}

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

            <!-- ── 1. PORTFOLIO KPI SUMMARY CARDS (Top Strip) ────────────────── -->
            <section class="command-kpi-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; width: 100%; box-sizing: border-box;">
                
                <!-- Card 1: Portfolio Value -->
                <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo('tracker')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                        <span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Portfolio Value</span>
                        <i data-lucide="wallet" style="width: 16px; height: 16px; color: var(--accent);"></i>
                    </div>
                    <div style="font-size: 24px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                        R ${portfolioValue.toLocaleString()}
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary);">
                        <span style="color: #10b981; font-weight: 700;">+R ${(portfolioValue - contributions).toLocaleString()}</span>
                        <span>invested gain</span>
                    </div>
                </div>

                <!-- Card 2: Today's P&L -->
                <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo('tracker')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                        <span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Today's P&L</span>
                        <i data-lucide="activity" style="width: 16px; height: 16px; color: #10b981;"></i>
                    </div>
                    <div style="font-size: 24px; font-weight: 800; color: #10b981; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                        +R ${todayPnlZar.toLocaleString()}
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary);">
                        <span style="color: #10b981; font-weight: 700;">+${todayPnlPct}%</span>
                        <span>vs previous close</span>
                    </div>
                </div>

                <!-- Card 3: YTD Return -->
                <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo('backtester')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                        <span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">YTD Return</span>
                        <i id="cmd-ytd-icon" data-lucide="${ytdIconName}" style="width: 16px; height: 16px; color: ${ytdIconColor};"></i>
                    </div>
                    <div id="cmd-ytd-value" style="font-size: 24px; font-weight: 800; color: ${ytdColor}; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                        ${ytdSign}${ytdReturnPct}%
                    </div>
                    <div id="cmd-ytd-benchmark" style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary);">
                        ${ytdBenchmarkHtml}
                    </div>
                </div>

                <!-- Card 4: Investment Income -->
                <div class="command-kpi-card glass-box clickable" onclick="window.switchTabTo('dividends')" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid var(--border-color); transition: all 0.2s ease;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                        <span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Annual Income</span>
                        <i data-lucide="coins" style="width: 16px; height: 16px; color: #f59e0b;"></i>
                    </div>
                    <div style="font-size: 24px; font-weight: 800; color: #f59e0b; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                        R ${annualIncomeZar.toLocaleString()}
                    </div>
                    <div style="display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--text-secondary);">
                        <span style="font-weight: 700; color: #f59e0b;">${health.metricsSummary.weightedYield}% yield</span>
                        <span>trailing 12M</span>
                    </div>
                </div>

                <!-- Card 5: Portfolio Health Score -->
                <div class="command-kpi-card glass-box clickable" onclick="window.openHealthScoreModal()" style="padding: 16px; border-radius: var(--radius-md); position: relative; overflow: hidden; cursor: pointer; border: 1px solid rgba(0, 242, 254, 0.3); background: rgba(0, 242, 254, 0.03); transition: all 0.2s ease;">
                    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom: 8px;">
                        <span style="font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px;">Portfolio Health</span>
                        <span class="badge" style="background: rgba(0, 242, 254, 0.15); color: ${health.statusColor}; font-size: 10px; font-weight: 800; padding: 2px 7px; border-radius: 4px;">${health.letterGrade}</span>
                    </div>
                    <div style="display: flex; align-items: baseline; gap: 8px;">
                        <span style="font-size: 24px; font-weight: 800; color: ${health.statusColor}; letter-spacing: -0.5px; font-family: 'Outfit', sans-serif;">
                            ${health.overallScore}
                        </span>
                        <span style="font-size: 13px; color: var(--text-muted); font-weight: 600;">/ 100</span>
                        <span style="font-size: 11px; font-weight: 700; color: ${health.statusColor}; text-transform: uppercase; margin-left: auto;">${health.statusText}</span>
                    </div>
                    <div style="display: flex; align-items: center; gap: 4px; margin-top: 6px; font-size: 10.5px; color: var(--accent);">
                        <span>View 9 Health Factors</span>
                        <i data-lucide="chevron-right" style="width: 12px; height: 12px;"></i>
                    </div>
                </div>

            </section>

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

                <!-- Right: Portfolio Health Breakdown & Recommendations -->
                <div style="display: flex; flex-direction: column; gap: 16px; width: 100%; box-sizing: border-box; min-width: 0;">
                    
                    <!-- Health Factor Breakdown Card -->
                    <div class="glass-box" style="padding: 16px; border-radius: var(--radius-md); border: 1px solid var(--border-color); width: 100%; box-sizing: border-box; overflow: hidden;">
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
                        <div style="display: flex; flex-direction: column; gap: 9px; width: 100%; box-sizing: border-box;">
                            ${renderFactorBar("Diversification", health.components?.diversification?.score || 0, health.components?.diversification?.value || "N/A")}
                            ${renderFactorBar("Concentration", health.components?.concentration?.score || 0, health.components?.concentration?.value || "N/A")}
                            ${renderFactorBar("Cost Efficiency", health.components?.costEfficiency?.score || 0, health.components?.costEfficiency?.value || "N/A")}
                            ${renderFactorBar("Risk-Adjusted", health.components?.riskQuality?.score || 0, health.components?.riskQuality?.value || "N/A")}
                            ${renderFactorBar("Income Yield", health.components?.incomeYield?.score || 0, health.components?.incomeYield?.value || "N/A")}
                            ${renderFactorBar("Geographic", health.components?.geographicBalance?.score || 0, health.components?.geographicBalance?.value || "N/A")}
                        </div>
                    </div>

                    <!-- Improvement Recommendations ("Improve Your Portfolio") -->
                    <div class="glass-box" style="padding: 16px; border-radius: var(--radius-md); border: 1px solid rgba(16, 185, 129, 0.25); background: rgba(16, 185, 129, 0.02); width: 100%; box-sizing: border-box; overflow: hidden;">
                        <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 8px;">
                            <i data-lucide="sparkles" style="width: 14px; height: 14px; color: #10b981;"></i>
                            <h4 style="margin: 0; font-size: 12px; font-weight: 700; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px;">
                                Improve Your Portfolio
                            </h4>
                        </div>
                        
                        ${(health.recommendations || []).map(rec => `
                            <div style="margin-bottom: 10px; padding: 10px; background: rgba(0,0,0,0.2); border-radius: var(--radius-sm); border: 1px solid rgba(255,255,255,0.04); width: 100%; box-sizing: border-box; overflow: hidden;">
                                <div style="font-size: 11.5px; font-weight: 700; color: var(--text-primary); margin-bottom: 3px; word-break: break-word;">
                                    ${rec.title}
                                </div>
                                <div style="font-size: 10.5px; color: var(--text-muted); line-height: 1.4; margin-bottom: 8px; word-break: break-word;">
                                    ${rec.desc}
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

                    <!-- Portfolio Alerts Card -->
                    <div class="glass-box" style="padding: 16px; border-radius: var(--radius-md); border: 1px solid var(--border-color); width: 100%; box-sizing: border-box; overflow: hidden;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                            <h4 style="margin: 0; font-size: 12px; font-weight: 700; color: var(--text-primary); text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 5px;">
                                <i data-lucide="bell" style="width: 13px; height: 13px; color: #f59e0b;"></i>
                                Portfolio Alerts
                            </h4>
                            <span class="badge" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b; font-size: 9.5px; font-weight: 800; padding: 2px 6px; border-radius: 4px;">2 Active</span>
                        </div>
                        <div style="display: flex; flex-direction: column; gap: 6px; font-size: 10.5px; width: 100%; box-sizing: border-box;">
                            <div class="alert-item clickable" onclick="window.switchTabTo('dividends')" style="padding: 7px 10px; background: rgba(0,0,0,0.15); border-radius: var(--radius-sm); border-left: 2px solid #10b981; cursor: pointer; word-break: break-word;">
                                <span style="font-weight: 700; color: #10b981;">💰 Dividend Approaching:</span> Satrix 40 (STX40) LDT approaching on next cycle.
                            </div>
                            <div class="alert-item clickable" onclick="window.switchTabTo('sens')" style="padding: 7px 10px; background: rgba(0,0,0,0.15); border-radius: var(--radius-sm); border-left: 2px solid #38bdf8; cursor: pointer; word-break: break-word;">
                                <span style="font-weight: 700; color: #38bdf8;">📢 SENS Notice:</span> Satrix issues updated quarterly factsheets.
                            </div>
                        </div>
                    </div>

                </div>

            </div>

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

    // 1. Update market overview grid in Command Centre
    const gridContainer = document.getElementById("cmd-market-overview-container");
    if (gridContainer) {
        gridContainer.innerHTML = renderMarketOverviewGridHtml();
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    }

    // 2. Update market overview grid in Currencies & Indexes panel
    const currenciesGrid = document.getElementById("currencies-market-overview-container");
    if (currenciesGrid) {
        currenciesGrid.innerHTML = renderMarketOverviewGridHtml();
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
window.openHealthScoreModal = function() {
    const content = renderHealthScoreDetailModalHtml(state.customAllocations);
    if (window.openHelpDrawerWithContent) {
        window.openHelpDrawerWithContent("Portfolio Health Methodology & 9 Factors", content);
    } else if (window.openHelpDrawer) {
        window.openHelpDrawer("health-score");
    }
};
window.openHealthModal = window.openHealthScoreModal;

// Global modal trigger for Stress Test
window.openStressTestModal = function(customAlloc = null) {
    const allocations = (customAlloc && typeof customAlloc === "object" && Object.keys(customAlloc).filter(t => (customAlloc[t] || 0) > 0).length > 0)
        ? customAlloc
        : getActiveCommandAllocations();
    window.activeStressAllocations = allocations;
    const sim = runScenarioSimulation("market_drop_20", allocations, 500000);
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
    if (typeof window.switchTabTo === "function") {
        window.switchTabTo("backtester");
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
    window.activeLastStressSim = sim;
    const color = sim.isPositive ? "#10b981" : "#ef4444";
    return `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px;">
            <div style="padding: 12px; background: rgba(0,0,0,0.2); border-radius: 6px; border: 1px solid var(--border-color);">
                <span style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Simulated Impact</span>
                <div style="font-size: 20px; font-weight: 800; color: ${color}; font-family: 'Outfit';">
                    ${sim.isPositive ? '+' : ''}${sim.percentageImpact}%
                </div>
                <div style="font-size: 11px; color: ${color}; font-weight: 600;">
                    ${sim.isPositive ? '+' : ''}R ${sim.netImpactZar.toLocaleString()}
                </div>
            </div>
            <div style="padding: 12px; background: rgba(0,0,0,0.2); border-radius: 6px; border: 1px solid var(--border-color);">
                <span style="font-size: 10px; color: var(--text-muted); text-transform: uppercase;">Post-Shock Value</span>
                <div style="font-size: 20px; font-weight: 800; color: var(--text-primary); font-family: 'Outfit';">
                    R ${sim.postShockValue.toLocaleString()}
                </div>
                <div style="font-size: 11px; color: var(--text-muted);">From R ${sim.baseValue.toLocaleString()} base</div>
            </div>
        </div>

        <div style="padding: 10px; background: rgba(255,255,255,0.03); border-radius: 6px; font-size: 11px; color: var(--text-secondary); margin-bottom: 12px; line-height: 1.4;">
            <strong>Assumptions:</strong> ${sim.scenario.description}
        </div>

        <h5 style="margin: 0 0 8px 0; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Constituent Impact Breakdown</h5>
        <div style="display: flex; flex-direction: column; gap: 6px;">
            ${sim.constituentImpacts.map(c => `
                <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 8px; background: rgba(0,0,0,0.15); border-radius: 4px; font-size: 11px;">
                    <div>
                        <strong style="color: var(--text-primary);">${c.ticker}</strong>
                        <span style="color: var(--text-muted); font-size: 10px; margin-left: 4px;">(${c.weight}%)</span>
                    </div>
                    <div style="text-align: right;">
                        <span style="font-weight: 700; color: ${c.expectedChangePct >= 0 ? '#10b981' : '#ef4444'};">
                            ${c.expectedChangePct >= 0 ? '+' : ''}${c.expectedChangePct}%
                        </span>
                        <span style="font-size: 10px; color: var(--text-muted); margin-left: 6px;">
                            (${c.zarValueChange >= 0 ? '+' : ''}R ${c.zarValueChange.toLocaleString()})
                        </span>
                    </div>
                </div>
            `).join('')}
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
            <div class="glass-box" style="position:relative; width:100%; max-width:680px; max-height:85vh; display:flex; flex-direction:column; border-radius:var(--radius-lg, 16px); border:1px solid var(--border-color); background:var(--bg-panel); box-shadow:0 24px 60px rgba(0,0,0,0.8); overflow:hidden; animation:modalPopIn 0.25s cubic-bezier(0.16, 1, 0.3, 1);">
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
    const valueEl     = document.getElementById("cmd-ytd-value");
    const benchmarkEl = document.getElementById("cmd-ytd-benchmark");
    const iconEl      = document.getElementById("cmd-ytd-icon");
    if (!valueEl || !benchmarkEl) return; // card not rendered yet — skip

    // Real data just arrived — bust the briefing cache so gainers/laggards
    // re-rank from confirmed DB prices on the next Command Centre render.
    if (window.bustBriefingCache) window.bustBriefingCache();

    const allEtfs = window.etfs || state.etfs || [];
    if (allEtfs.length === 0) return;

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

if (typeof window !== "undefined") {
    window.addEventListener("portfolioUpdated", () => {
        const cmdPanel = document.getElementById("command-centre-panel");
        if (cmdPanel && !cmdPanel.classList.contains("hide")) {
            renderCommandCentreView();
        }
    });
}
