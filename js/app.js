/**
 * js/app.js
 * Application Entry Point and DOM Event Dispatcher.
 * Wires together the core modules and triggers the initial page load.
 */

import { state, saveCustomAllocations, hydrateStateFromLocalVault } from "./core/state.js";
import { initLocalEncryptedVault } from "./core/localVault.js";
import { initDb, isDbAvailable, getSupabaseClient, resetSupabaseClient, markDbOffline, ensureClient, calculateEtfMetrics } from "./core/db.js";
import { filterPriceOutliers, resolveOutliersWithAlphaVantage, calculateYtdReturn, generateTradingDates, hexToRgb, getReturnsCutoffDateIso, sliceHistoryToTMinus1 } from "./core/utils.js";
import { getCanonicalEtf } from "./core/canonicalUniverse.js";

// Import modules to ensure they self-register on window
import "./modules/auth.js";
import "./modules/chart.js";
import "./modules/registry.js";
import "./modules/backtester.js";
import "./modules/optimizer.js";
import "./modules/tracker.js";
import "./modules/portfolioPnlView.js";
// Core always-active startup views & widgets
import { renderCommandCentreView } from "./modules/commandCentre.js";
import { renderCurrenciesMarketIntelligence } from "./modules/marketIntelligence.js";
import { initGlobalSearch, openPalette } from "./modules/globalSearch.js";
import { calculateEtfQualityScore, renderQualityScoreBadge, showQualityScoreMethodology, syncCanonicalScores } from "./modules/etfQualityScore.js";
import { findEtfAlternatives, renderAlternativeFinderWidget } from "./modules/alternativeFinder.js";
import { generateDailyBriefing, renderDailyBriefingWidget } from "./modules/dailyBriefing.js";
import "./modules/etfDna.js";
import "./modules/etfThesis.js";
import "./modules/etfRadar.js";
import "./modules/hiddenConcentration.js";
import "./modules/portfolioDrift.js";
import "./modules/rebalancingEngine.js";
import "./modules/oneClickAnalysis.js";
import "./modules/explainMetric.js";
import "./modules/alerts.js";
import "./modules/portfolioReport.js";
import "./modules/advancedOptimizer.js";
import "./modules/whatIfLab.js";
import "./modules/dividendIntelligence.js";
import "./core/dataQualityCentre.js";
import { openDataQualityCentre, computeDataQualityAudit, downloadDataQualityAuditCsv } from "./core/dataQualityCentre.js";
import { centralDataRepository } from "./core/centralDataRepository.js";
import { recordEtfHoldingsMetadata, startHoldingsAutoRefresh } from "./core/holdingsRefreshService.js";
import { initUxSystem, renderUnifiedContextBar, enhanceAccessibleCharts, enhanceMetricTooltips } from "./core/uxSystem.js";
import { renderClientBookDirectory, renderMultiClientTfsaDashboard } from "./modules/clientBookWorkspaceUi.js";
import "./modules/portfolioCaptureStudio.js";

function syncCentralDataRepository(etfList, sourceMeta = {}) {
  try {
    if (!centralDataRepository || !Array.isArray(etfList) || etfList.length === 0) return;
    centralDataRepository.ingestMasterUniverse(etfList, sourceMeta);
    const val = centralDataRepository.runValidationSuite();
    const openCrit = (val?.exceptions || []).filter(e => e.status === "open" && e.severity === "critical").length;
    const openWarn = (val?.exceptions || []).filter(e => e.status === "open" && e.severity === "warning").length;
    const openIssues = openCrit + openWarn;
    if (typeof document !== "undefined") {
      const badge = document.getElementById("dq-issues-badge");
      if (badge) {
        if (openIssues > 0) {
          badge.textContent = String(openIssues);
          badge.style.display = "inline-block";
          badge.style.background = openCrit > 0 ? "#ef4444" : "#f59e0b";
          badge.style.color = openCrit > 0 ? "#fff" : "#000";
        } else {
          badge.style.display = "none";
        }
      }
    }
  } catch (e) {
    console.warn("[CentralDataRepository] sync error:", e);
  }
}

// On-demand lazy ES module loader for heavy view & modal panels
const _lazyModuleCache = new Map();
function loadLazyModule(modulePath) {
  if (!_lazyModuleCache.has(modulePath)) {
    _lazyModuleCache.set(modulePath, import(modulePath).catch(err => {
      _lazyModuleCache.delete(modulePath);
      console.error(`[lazy-loader] Failed to load ${modulePath}:`, err);
      throw err;
    }));
  }
  return _lazyModuleCache.get(modulePath);
}

function bindLazyWindowMethods(modulePath, methodNames, initExportName = null) {
  if (typeof window === "undefined") return;
  let initialized = false;
  methodNames.forEach(name => {
    const lazyProxy = async function(...args) {
      const mod = await loadLazyModule(modulePath);
      if (initExportName && !initialized && typeof mod[initExportName] === "function") {
        initialized = true;
        mod[initExportName]();
      }
      const fn = (typeof mod[name] === "function" ? mod[name] : (typeof window[name] === "function" && window[name] !== lazyProxy ? window[name] : null));
      if (typeof fn === "function") return fn(...args);
    };
    window[name] = lazyProxy;
  });
}

if (typeof window !== "undefined") {
  window.openDataQualityCentre = openDataQualityCentre;
  window.computeDataQualityAudit = computeDataQualityAudit;
  window.downloadDataQualityAuditCsv = downloadDataQualityAuditCsv;
  window.openDataStatusModal = openDataQualityCentre;
  window.centralDataRepository = centralDataRepository;
  window.syncCentralDataRepository = syncCentralDataRepository;
  window.renderCurrenciesMarketIntelligence = renderCurrenciesMarketIntelligence;

  // Lazy-bind heavy route views & modal modules (loaded on first activation)
  bindLazyWindowMethods("./modules/black-litterman.js", ["initBlackLitterman", "renderBlackLittermanUI"]);
  bindLazyWindowMethods("./modules/compare.js", ["initCompareModule", "renderCompareView"], "initCompareModule");
  bindLazyWindowMethods("./modules/screener.js", ["initScreenerModule", "renderScreenerView"], "initScreenerModule");
  bindLazyWindowMethods("./modules/etfScanner.js", ["initEtfScannerModule", "renderEtfScannerView"], "initEtfScannerModule");
  bindLazyWindowMethods("./modules/researchDesk.js", ["initResearchDeskModule", "renderResearchDeskView", "openResearchDeskForTicker"], "initResearchDeskModule");
  bindLazyWindowMethods("./modules/analytics.js", ["initAnalyticsModule", "renderAnalyticsView", "selectAnalyticsTicker"], "initAnalyticsModule");
  bindLazyWindowMethods("./modules/xray.js", ["initXrayModule", "renderXrayView", "setXrayPortfolio"], "initXrayModule");
  bindLazyWindowMethods("./modules/overlap.js", ["initOverlapModule", "renderOverlapView", "setOverlapTickers"], "initOverlapModule");
  bindLazyWindowMethods("./modules/optimizer-view.js", ["initOptimizerViewModule", "renderOptimizerView"], "initOptimizerViewModule");
  bindLazyWindowMethods("./modules/tools.js", ["initToolsModule", "renderBacktesterView", "renderFrontierView", "renderAdvancedQuantView", "resetQuantLabToDefault", "initHelpModule", "renderHelpCenter", "openHelpDrawer", "closeHelpDrawer"], "initToolsModule");
  bindLazyWindowMethods("./modules/sensIntelligence.js", ["initSensIntelligence"]);
  bindLazyWindowMethods("./modules/dataQualityWorkspaceUi.js", ["renderDataQualityWorkspace"]);
  bindLazyWindowMethods("./modules/reporting/reportingWorkspaceUi.js", ["renderInvestmentReportingWorkspace"]);
  bindLazyWindowMethods("./modules/wizard/guidedWizardWorkspaceUi.js", ["renderGuidedWizardWorkspace"]);
  window.openGuidedWizard = function() {
    if (typeof window.switchTabTo === "function") window.switchTabTo("wizard");
    else if (typeof window.activateTabAndPanel === "function") window.activateTabAndPanel("wizard");
  };
  window.openReportStudio = function(reportType = "portfolio_performance", preset = {}) {
    if (typeof window.switchTabTo === "function") {
      window.switchTabTo("reports");
    } else if (typeof window.activateTabAndPanel === "function") {
      window.activateTabAndPanel("reports");
    }
    setTimeout(() => {
      if (typeof window.renderInvestmentReportingWorkspace === "function") {
        window.renderInvestmentReportingWorkspace("reports-workspace-container", { reportType, ...preset });
      }
    }, 60);
  };
  bindLazyWindowMethods("./modules/institutionalWorkspace.js", ["renderInstitutionalWorkspace"]);
  bindLazyWindowMethods("./modules/pricingView.js", ["renderPricingView"]);
  bindLazyWindowMethods("./modules/accountHubView.js", ["renderAccountHubView"]);
  bindLazyWindowMethods("./modules/onboardingWizard.js", ["openOnboardingWizard"]);
  bindLazyWindowMethods("./modules/currencyReport.js", ["renderCurrencyScoreReport"]);
  bindLazyWindowMethods("./quant/models/factors/factorAnalysis.js", ["openFactorAnalysisModal"]);
  window.openGoalBuilderWizard = function() {
    if (typeof window.openGuidedWizard === "function") window.openGuidedWizard();
  };
  bindLazyWindowMethods("./modules/costAnalyser.js", ["calculatePortfolioCostDrag", "openCostAnalyserModal"]);
  bindLazyWindowMethods("./modules/monteCarlo.js", ["runMonteCarloSimulation", "openMonteCarloModal"]);
  bindLazyWindowMethods("./modules/scenarioBuilder.js", ["renderScenarioBuilderModal"]);
  bindLazyWindowMethods("./modules/researchWorkspace.js", ["renderResearchWorkspaceModal"]);
  bindLazyWindowMethods("./modules/researchCopilot.js", ["queryResearchCopilot", "openResearchCopilotModal"]);
}
document.addEventListener("DOMContentLoaded", () => {

  // Set up Lucide icons safety fallback
  if (typeof lucide === "undefined" || !window.lucide) {
    window.lucide = {
      createIcons: function() {
        console.warn("[warning] Lucide icons SDK failed to load. Skipping icon creation.");
      }
    };
  }

  // Set up Chart.js safety fallback
  if (typeof Chart === "undefined" || !window.Chart) {
    class DummyChart {
      constructor() {
        console.warn("[warning] Chart.js failed to load. Chart instantiation skipped.");
      }
      destroy() {}
    }
    window.Chart = DummyChart;
  }

  // Global Helper for Context Help Guides (referenced in HTML inline onclick)
  window.toggleHelpGuide = function(cardId) {
    const card = document.getElementById(cardId);
    if (card) {
      card.classList.toggle("hide");
      if (!card.classList.contains("hide") && window.lucide) {
        window.lucide.createIcons();
      }
    }
  };
});


    // --- UI ELEMENTS BINDING ---
    const searchInput = document.getElementById("search-input");
    const classChips = document.getElementById("class-chips");
    const riskSelect = document.getElementById("risk-select");
    const issuerSelect = document.getElementById("issuer-select");
    const sortSelect = document.getElementById("sort-select");
    const rebalanceCheckbox = document.getElementById("rebalance-checkbox");
    const rebalanceToggleWrapper = document.getElementById("rebalance-toggle-wrapper");
    const filteredCount = document.getElementById("filtered-count");
    const cardsContainer = document.getElementById("etf-table-body");

    const chartMainTitle = document.getElementById("chart-main-title");
    const chartSubTitle = document.getElementById("chart-sub-title");
    const clearChartBtn = document.getElementById("clear-chart-btn");
    const comparisonChipsBar = document.getElementById("comparison-chips-bar");
    const compareChipsList = document.getElementById("compare-chips-list");
    const timeframeContainer = document.querySelector(".timeframe-buttons");
    const chartModeToggle = document.getElementById("chart-mode-toggle");
    const btnModeBacktest = document.getElementById("btn-mode-backtest");
    const btnModeFrontier = document.getElementById("btn-mode-frontier");
    const chartMsgOverlay = document.getElementById("chart-msg-overlay");
    const chartMsgTitle = document.getElementById("chart-msg-title");
    const chartMsgDesc = document.getElementById("chart-msg-desc");

    const portfolioTabs = document.querySelector(".portfolio-tabs");
    const portfolioDetailsCard = document.getElementById("portfolio-details-card");
    const customBuilderCard = document.getElementById("custom-builder-card");

    // Portfolio Details Panel Elements
    const pRiskBadge = document.getElementById("portfolio-risk-badge");
    const pName = document.getElementById("portfolio-name");
    const pTagline = document.getElementById("portfolio-tagline");
    const pTer = document.getElementById("portfolio-ter");
    const pYield = document.getElementById("portfolio-yield");
    const p1yRet = document.getElementById("portfolio-1y-ret");
    const pDesc = document.getElementById("portfolio-desc");
    const pRationale = document.getElementById("portfolio-rationale");
    const portfolioConstituentsBody = document.getElementById("portfolio-constituents-body");
    const backtestPortfolioBtn = document.getElementById("backtest-portfolio-btn");

    // Custom Portfolio Builder Elements
    const builderAddSelect = document.getElementById("builder-add-select");
    const addEtfBtn = document.getElementById("add-etf-to-portfolio-btn");
    const slidersContainer = document.getElementById("custom-sliders-container");
    const customAllocatedVal = document.getElementById("custom-allocated-val");
    const allocationTrackerBubble = document.getElementById("allocation-tracker-bubble");
    const customTer = document.getElementById("custom-ter");
    const customYield = document.getElementById("custom-yield");
    const custom1yRet = document.getElementById("custom-1y-ret");
    const customRiskLevel = document.getElementById("custom-risk-level");
    const backtestCustomBtn = document.getElementById("backtest-custom-btn");
    const optimizeCustomWeightsBtn = document.getElementById("optimize-custom-weights-btn");
    const optimizerLoadingOverlay = document.getElementById("optimizer-loading-overlay");
    const optimizerProgressFill = document.getElementById("optimizer-progress-fill");
    const portfolioHeatmapContainer = document.getElementById("portfolio-heatmap-container");
    const portfolioDendrogramContainer = document.getElementById("portfolio-dendrogram-container");
    const builderHeatmapContainer = document.getElementById("builder-heatmap-container");
    const builderDendrogramContainer = document.getElementById("builder-dendrogram-container");
    const builderAnalyticsSection = document.getElementById("builder-analytics-section");
    const builderWeightWarning = document.getElementById("builder-weight-warning");
    const customWeightChartBars = document.getElementById("custom-weight-chart-bars");

    // App Loading Overlay Elements
    const appLoadingOverlay = document.getElementById("app-loading-overlay");
    const appLoadingStatusText = document.getElementById("app-loading-status-text");
    const appLoadingProgressFill = document.getElementById("app-loading-progress-fill");

    // Selected ETF Details and Price Feed Panel Elements
    const selectedEtfDetailsPanel = document.getElementById("selected-etf-details-panel");
    const detailsPlaceholder = document.getElementById("details-placeholder");
    const detailsSkeleton = document.getElementById("details-skeleton");
    const detailsContent = document.getElementById("details-content");
    let activeDetailTicker = null; // tracks which row has the detail panel open

    // SPA Panel Switcher Elements
    const commandCentrePanel = document.getElementById("command-centre-panel");
    const explorerPanel = document.querySelector(".explorer-panel");
    const comparePanel = document.getElementById("compare-panel");
    const screenerPanel = document.getElementById("screener-panel");
    const scannerPanel = document.getElementById("scanner-panel");
    const researchPanel = document.getElementById("research-panel");
    const analyticsPanel = document.getElementById("analytics-panel");
    const xrayPanel = document.getElementById("xray-panel");
    const overlapPanel = document.getElementById("overlap-panel");
    const portfoliosPanel = document.querySelector(".portfolios-panel");
    const optimizerPanel = document.querySelector(".optimizer-panel");
    const backtesterToolPanel = document.getElementById("backtester-tool-panel");
    const frontierToolPanel = document.getElementById("frontier-tool-panel");
    const quantToolPanel = document.getElementById("quant-tool-panel");
    const currenciesIndexesPanel = document.getElementById("currencies-indexes-panel");
    const blackLittermanPanel = document.querySelector(".black-litterman-panel");
    const trackerPanel = document.getElementById("tracker-panel");
    const portfolioPnlPanel = document.getElementById("portfolio-pnl-panel");
    const dividendExplorerPanel = document.getElementById("dividend-explorer-panel");
    const helpPanel = document.getElementById("help-panel");
    const appMainNav = document.getElementById("app-main-nav");
    const sensFeedPanel = document.getElementById("sens-feed-panel");
    const dataQualityPanel = document.getElementById("data-quality-panel");
    const reportsPanel = document.getElementById("reports-panel");
    const wizardPanel = document.getElementById("wizard-panel");
    const btnToggleExplorer = document.getElementById("btn-toggle-explorer");

    // Transaction Tracker Elements
    const trackerSyncStatus = document.getElementById("tracker-sync-status");
    const recordTradeForm = document.getElementById("record-trade-form");
    const recordCashForm = document.getElementById("record-cash-form");
    const tradeTickerSelect = document.getElementById("trade-ticker");
    const tradeTypeSelect = document.getElementById("trade-type");
    const tradeDateInput = document.getElementById("trade-date");
    const tradeQtyInput = document.getElementById("trade-qty");
    const tradePriceInput = document.getElementById("trade-price");
    const tradeFeesInput = document.getElementById("trade-fees");
    const cashTypeSelect = document.getElementById("cash-type");
    const cashDateInput = document.getElementById("cash-date");
    const cashAmountInput = document.getElementById("cash-amount");
    const dripToggle = document.getElementById("drip-toggle");
    const autoFetchPriceBtn = document.getElementById("auto-fetch-price-btn");

    const trackerListTabs = document.getElementById("tracker-list-tabs");
    const holdingsTableBody = document.getElementById("holdings-table-body");
    const tradesTableBody = document.getElementById("trades-table-body");
    const cashTableBody = document.getElementById("cash-table-body");
    // KPI fields
    const trPortfolioVal = document.getElementById("tr-portfolio-val");
    const trPortfolioSub = document.getElementById("tr-portfolio-sub");
    const trCashBal = document.getElementById("tr-cash-bal");
    const trTotalAssets = document.getElementById("tr-total-assets");
    const trBookVal = document.getElementById("tr-book-val");
    const trBookSub = document.getElementById("tr-book-sub");
    const trUnrealizedPl = document.getElementById("tr-unrealized-pl");
    const trRealizedPl = document.getElementById("tr-realized-pl");
    const trDividendsVal = document.getElementById("tr-dividends-val");
    const trDividendsSub = document.getElementById("tr-dividends-sub");

    // SQL code block
    const trackerSqlHeader = document.getElementById("tracker-sql-header");
    const trackerSqlContent = document.getElementById("tracker-sql-content");
    const sqlChevron = document.getElementById("sql-chevron");
    const btnCopyTrackerSql = document.getElementById("btn-copy-tracker-sql");
    const trackerSqlCode = document.getElementById("tracker-sql-code");




// ─── DOM Elements Global Bindings ───
window.searchInput = searchInput;
window.classChips = classChips;
window.riskSelect = riskSelect;
window.issuerSelect = issuerSelect;
window.sortSelect = sortSelect;
window.rebalanceCheckbox = rebalanceCheckbox;
window.rebalanceToggleWrapper = rebalanceToggleWrapper;
window.filteredCount = filteredCount;
window.cardsContainer = cardsContainer;
window.chartMainTitle = chartMainTitle;
window.chartSubTitle = chartSubTitle;
window.clearChartBtn = clearChartBtn;
window.comparisonChipsBar = comparisonChipsBar;
window.compareChipsList = compareChipsList;
window.timeframeContainer = timeframeContainer;
window.chartModeToggle = chartModeToggle;
window.btnModeBacktest = btnModeBacktest;
window.btnModeFrontier = btnModeFrontier;
window.chartMsgOverlay = chartMsgOverlay;
window.chartMsgTitle = chartMsgTitle;
window.chartMsgDesc = chartMsgDesc;
window.portfolioTabs = portfolioTabs;
window.portfolioDetailsCard = portfolioDetailsCard;
window.customBuilderCard = customBuilderCard;
window.pRiskBadge = pRiskBadge;
window.pName = pName;
window.pTagline = pTagline;
window.pTer = pTer;
window.pYield = pYield;
window.p1yRet = p1yRet;
window.pDesc = pDesc;
window.pRationale = pRationale;
window.portfolioConstituentsBody = portfolioConstituentsBody;
window.backtestPortfolioBtn = backtestPortfolioBtn;
window.builderAddSelect = builderAddSelect;
window.addEtfBtn = addEtfBtn;
window.slidersContainer = slidersContainer;
window.customAllocatedVal = customAllocatedVal;
window.allocationTrackerBubble = allocationTrackerBubble;
window.customTer = customTer;
window.customYield = customYield;
window.custom1yRet = custom1yRet;
window.customRiskLevel = customRiskLevel;
window.backtestCustomBtn = backtestCustomBtn;
window.optimizeCustomWeightsBtn = optimizeCustomWeightsBtn;
window.optimizerLoadingOverlay = optimizerLoadingOverlay;
window.optimizerProgressFill = optimizerProgressFill;
window.portfolioHeatmapContainer = portfolioHeatmapContainer;
window.portfolioDendrogramContainer = portfolioDendrogramContainer;
window.builderHeatmapContainer = builderHeatmapContainer;
window.builderDendrogramContainer = builderDendrogramContainer;
window.builderAnalyticsSection = builderAnalyticsSection;
window.builderWeightWarning = builderWeightWarning;
window.customWeightChartBars = customWeightChartBars;
window.appLoadingOverlay = appLoadingOverlay;
window.appLoadingStatusText = appLoadingStatusText;
window.appLoadingProgressFill = appLoadingProgressFill;
window.selectedEtfDetailsPanel = selectedEtfDetailsPanel;
window.detailsPlaceholder = detailsPlaceholder;
window.detailsSkeleton = detailsSkeleton;
window.detailsContent = detailsContent;
window.activeDetailTicker = activeDetailTicker;
window.explorerPanel = explorerPanel;
window.portfoliosPanel = portfoliosPanel;
window.optimizerPanel = optimizerPanel;
window.trackerPanel = trackerPanel;
window.dividendExplorerPanel = dividendExplorerPanel;
window.dataQualityPanel = dataQualityPanel;
window.reportsPanel = reportsPanel;
window.wizardPanel = wizardPanel;
window.appMainNav = appMainNav;
window.trackerSyncStatus = trackerSyncStatus;
window.recordTradeForm = recordTradeForm;
window.recordCashForm = recordCashForm;
window.tradeTickerSelect = tradeTickerSelect;
window.tradeTypeSelect = tradeTypeSelect;
window.tradeDateInput = tradeDateInput;
window.tradeQtyInput = tradeQtyInput;
window.tradePriceInput = tradePriceInput;
window.tradeFeesInput = tradeFeesInput;
window.cashTypeSelect = cashTypeSelect;
window.cashDateInput = cashDateInput;
window.cashAmountInput = cashAmountInput;
window.dripToggle = dripToggle;
window.autoFetchPriceBtn = autoFetchPriceBtn;
window.trackerListTabs = trackerListTabs;
window.holdingsTableBody = holdingsTableBody;
window.tradesTableBody = tradesTableBody;
window.cashTableBody = cashTableBody;
window.trPortfolioVal = trPortfolioVal;
window.trPortfolioSub = trPortfolioSub;
window.trCashBal = trCashBal;
window.trTotalAssets = trTotalAssets;
window.trBookVal = trBookVal;
window.trBookSub = trBookSub;
window.trUnrealizedPl = trUnrealizedPl;
window.trRealizedPl = trRealizedPl;
window.trDividendsVal = trDividendsVal;
window.trDividendsSub = trDividendsSub;
window.trackerSqlHeader = trackerSqlHeader;
window.trackerSqlContent = trackerSqlContent;
window.sqlChevron = sqlChevron;
window.btnCopyTrackerSql = btnCopyTrackerSql;
window.trackerSqlCode = trackerSqlCode;

/**
 * Loads actual market prices, exact share volumes, turnovers, and calendar-YTD returns
 * from Yahoo Finance (/api/yahoo-market-data) across the active JSE ETF universe.
 */
export async function syncYahooMarketData(forceRefresh = false) {
    try {
        const res = await fetch(forceRefresh ? '/api/yahoo-market-data?refresh=true' : '/api/yahoo-market-data');
        if (!res.ok) return;
        const json = await res.json();
        const yahooData = json.data || {};
        const tickers = Object.keys(yahooData);
        if (tickers.length === 0) return;

        let latestTMinus1Date = null;
        const etfLists = [window.etfs, state.etfs].filter(Boolean);
        etfLists.forEach(list => {
            list.forEach(etf => {
                const y = yahooData[etf.ticker];
                if (y) {
                    // Today's ~15m delayed live price
                    etf.price = y.latestPrice;
                    etf.latestPrice = y.latestPrice;
                    etf.intradayPrice = y.intradayPrice ?? y.latestPrice;
                    etf.eodClosePrice = y.eodClosePrice ?? y.latestPrice;
                    etf.intradayChangeZar = y.intradayChangeZar ?? 0;
                    etf.intradayChangePct = y.intradayChangePct ?? 0;
                    etf.priceDelayMinutes = y.priceDelayMinutes ?? 15;
                    etf.priceAsOfDate = y.priceAsOfDate || json.priceAsOfDate || null;
                    etf.priceTimestamp = y.priceTimestamp || json.timestamp || null;
                    etf.returnsAnchorDate = y.returnsAnchorDate || json.returnsCutoffDate || null;

                    etf.volume = y.latestVolume;
                    etf.dailyVolume = y.latestVolume;
                    etf.dailyVolumeZar = y.turnoverZar;
                    etf.adtvZar = y.turnoverZar;

                    // All returns strictly anchored on T-1 (current date - 1) settled close.
                    // Explicitly assign null when Yahoo history is shorter than the horizon so
                    // newly listed funds never inherit stale seed 3Y/5Y or partial-year YTD numbers.
                    etf.rYtd = y.ytdReturn ?? null;
                    etf.ytdBaselineDate = y.ytdBaselineDate || null;
                    etf.ytdBaselinePrice = y.ytdBaselinePrice ?? null;
                    etf.r30 = y.r30 ?? null;
                    etf.r90 = y.r90 ?? null;
                    etf.r180 = y.r180 ?? null;
                    etf.r250 = y.r250 ?? null;
                    etf.r750 = y.r750 ?? null;
                    etf.r1250 = y.r1250 ?? null;

                    if (y.history && y.history.length > 0) {
                        const sliced = sliceHistoryToTMinus1(y.history, y.historyDates);
                        etf.history = sliced.history;
                        etf.historyDates = sliced.historyDates;
                        etf.historyVolumes = Array.isArray(y.historyVolumes) ? y.historyVolumes.slice(0, sliced.history.length) : [];
                        const lastD = sliced.historyDates[sliced.historyDates.length - 1];
                        if (lastD && (!latestTMinus1Date || lastD > latestTMinus1Date)) latestTMinus1Date = lastD;
                    }
                    etf.isActualYahooData = true;
                }
            });
        });

        const anchorDate = latestTMinus1Date || json.returnsCutoffDate || getReturnsCutoffDateIso();
        window.returnsAnchorDate = anchorDate;
        window.priceAsOfDate = json.priceAsOfDate || null;
        window.priceDelayMinutes = json.priceDelayMinutes || 15;
        window.latestDataDate = anchorDate;
        if (state) state.latestDataDate = anchorDate;
        if (typeof updateSidebarDataStatus === "function") updateSidebarDataStatus(anchorDate);

        console.log(`[yahoo-market] Hydrated ${tickers.length} ETFs (~15m delayed live prices · returns anchored T-1: ${anchorDate}).`);

        // Prompt 08: Record live market price freshness & refresh Central Data Repository
        try {
            if (window.etfs && window.etfs.length > 0) {
                syncCentralDataRepository(window.etfs, {
                    sourceId: "jse_eod",
                    sourceName: "JSE EOD + Yahoo Delayed Market Feed",
                    asOf: anchorDate
                });
            }
            centralDataRepository.recordFreshness("prices", {
                source: "JSE EOD + Yahoo Market Feed",
                lastUpdated: json.priceAsOfDate || anchorDate,
                coverageEnd: anchorDate,
                recordCount: tickers.length
            });
        } catch (_) {}

        if (!window._jseYahoo15mInterval) {
            window._jseYahoo15mInterval = setInterval(() => {
                syncYahooMarketData(false).catch(() => {});
            }, 15 * 60 * 1000);
        }

        try {
            if (typeof sessionStorage !== "undefined" && window.etfs && window.etfs.length > 0) {
                sessionStorage.setItem('jse_cached_etfs', JSON.stringify(window.etfs));
            }
        } catch (_) {}

        // Force cache bust on daily briefing so Command Centre shows actual Yahoo gainers
        if (window.bustBriefingCache) window.bustBriefingCache();
        if (window.renderDailyBriefingWidget) {
            try { window.renderDailyBriefingWidget(); } catch(e) {}
        }
        if (window.renderCommandCentreView) {
            try { window.renderCommandCentreView(); } catch(e) {}
        }
        if (window.refreshCommandCentreYtd) {
            try { window.refreshCommandCentreYtd(); } catch(e) {}
        }
        if (window.renderEtfRegistry) {
            try { window.renderEtfRegistry(); } catch(e) {}
        }
        if (window.renderTop10Report && document.getElementById("top10-report-card")) {
            try { window.renderTop10Report(); } catch(e) {}
        }
        if (window.showEtfDetails && window.activeDetailTicker) {
            try { window.showEtfDetails(window.activeDetailTicker); } catch(e) {}
        }
        window.dispatchEvent(new CustomEvent('jse-yahoo-synced'));
        // Sync single canonical 10-factor scores across Screener, Explorer, Compare, Scanner & Committee
        syncCanonicalScores(false).catch(() => {});
    } catch (e) {
        console.warn('[yahoo-market] Sync notice:', e.message);
    }
}
if (typeof window !== "undefined") {
    window.syncYahooMarketData = syncYahooMarketData;
}

    async function init() {
        window.init = init;
        window.initApp = init;

        // ── PHASE 1: STARTUP HYDRATION ───────────────────────────────────────
        // Schedule splash dismissal via __dismissOverlay (respects 5s minimum display)
        // while local & cloud data hydrate cleanly in the background.
        if (window.__dismissOverlay) window.__dismissOverlay(false);
        if (window.hideChartOverlay) window.hideChartOverlay();
        document.documentElement.style.cursor = "default";

        // Decrypt AES-256-GCM browser localStorage vault before auth/tracker read local caches
        try {
            await initLocalEncryptedVault();
            hydrateStateFromLocalVault();
        } catch (vaultErr) {
            console.warn("[local-vault] Init notice:", vaultErr);
        }

        // ── PHASE 2: RENDER LOCAL DATA IMMEDIATELY ───────────────────────────
        // Use bundled static data to populate the UI while Supabase loads
        if (window.JSE_DATA && window.JSE_DATA.etfs && window.JSE_DATA.etfs.length > 0) {
            if (!window.etfs || window.etfs.length === 0) {
                window.etfs = [...window.JSE_DATA.etfs];
                window.etfs.forEach(calculateEtfMetrics);
                state.etfs = window.etfs;
            }
            if (!window.portfolios || window.portfolios.length === 0) {
                window.portfolios = window.JSE_DATA.portfolios || [];
                state.portfolios = window.portfolios;
            }
        }

        // Attach interaction listeners and core UI
        try { setupEventListeners(); } catch (e) { console.warn("[init] setupEventListeners:", e); }
        try { initUxSystem(); } catch (e) { console.warn("[init] initUxSystem:", e); }
        try { if (window.lucide && window.lucide.createIcons) window.lucide.createIcons(); } catch(e) {}
        try { if (window.initTickerTape) window.initTickerTape(); } catch(e) {}
        try { updateJseMarketStatus(); setInterval(updateJseMarketStatus, 30000); } catch(e) {}
        try { syncYahooMarketData(); } catch(e) {}

        // ── PHASE 3: BACKGROUND SUPABASE SYNC (non-blocking) ─────────────────
        // All Supabase network calls run here, after UI is already interactive.
        // Any errors here are safe — they only affect live data quality, not usability.
        function setProgress(pct, text) {
            if (appLoadingProgressFill) appLoadingProgressFill.style.width = `${pct}%`;
            if (appLoadingStatusText) appLoadingStatusText.textContent = text;
        }

        setProgress(3, "Loading application configuration...");
        try {
            const configRes = await fetch('/api/config');
            if (configRes.ok) {
                const configData = await configRes.json();
                if (configData.SUPABASE_URL && configData.SUPABASE_KEY) {
                    await initDb(configData.SUPABASE_URL, configData.SUPABASE_KEY);
                }
                window.serverHasOpenaiKey = !!configData.hasOpenaiKey;
                window.serverHasExaKey = !!configData.hasExaKey;
                console.log("[sync] Loaded database credentials dynamically from config API. Key flags:", { hasOpenaiKey: window.serverHasOpenaiKey, hasExaKey: window.serverHasExaKey });
            }
            
            setProgress(4, "Initializing user session and auth portals...");
            const authTimeout = new Promise(resolve => setTimeout(resolve, 2000));
            await Promise.race([initAuth(), authTimeout]);
        } catch (e) {
            console.log("[info] Could not load config API, using default database credentials.", e);
        }

        
        if (window.__databaseLoaded) {
            console.log("[db-init] Database already loaded into memory. Skipping fetch.");
            return;
        }

        // Check sessionStorage cache for instant load
        try {
            const cachedEtfs = sessionStorage.getItem('jse_cached_etfs');
            const cachedHoldings = sessionStorage.getItem('jse_cached_holdings');
            if (cachedEtfs && cachedHoldings) {
                const parsedEtfs = JSON.parse(cachedEtfs);
                const parsedHoldings = JSON.parse(cachedHoldings);
                if (parsedEtfs && parsedEtfs.length > 0) {
                    parsedEtfs.forEach(calculateEtfMetrics);
                    window.etfs = parsedEtfs;
                    window.etfHoldings = parsedHoldings;
                    state.etfs = parsedEtfs;
                    window.__databaseLoaded = true;
                    console.log("[db-init] Restored ETFs instantly from sessionStorage.");
                    const dbBadge = document.getElementById("db-status-badge");
                    if (dbBadge) {
                        dbBadge.innerHTML = '<span class="pulse-dot" style="background-color: #10b981;"></span> Cloud Synced';
                        dbBadge.style.color = '#10b981';
                    }
                    if (window.renderEtfRegistry) window.renderEtfRegistry();
                    try { syncYahooMarketData(); } catch(e) {}
                    // Ensure Tracker, Dividend registries, and per-ETF factsheet dates hydrate even on sessionStorage cache hits
                    (async () => {
                        try {
                            const statusRes = await fetch('/api/etf-holdings/status');
                            if (statusRes.ok) {
                                const statusJson = await statusRes.json();
                                if (statusJson && typeof statusJson === 'object') {
                                    recordEtfHoldingsMetadata({
                                        lastUpdatedAt: statusJson.lastUpdatedAt || undefined,
                                        lastUpdatedDate: statusJson.lastUpdatedDate || undefined,
                                        holdingsAsOfDate: statusJson.holdingsAsOfDate || undefined,
                                        holdingsCount: statusJson.holdingsCount || undefined,
                                        etfCount: statusJson.etfCount || undefined,
                                        perTickerDates: statusJson.perTickerDates || {},
                                        replacePerTickerDates: true,
                                        source: statusJson.source || undefined
                                    });
                                }
                            }
                        } catch (e) {}
                        try { if (window.loadLocalHistoricalHoldings) await window.loadLocalHistoricalHoldings(); } catch (e) {}
                        try { if (window.initTrackerSyncMode) await window.initTrackerSyncMode(); } catch (e) {}
                        try { if (window.syncDividendRegistryFromModal) await window.syncDividendRegistryFromModal(true); } catch (e) {}
                        try { if (window.renderDividendRegistry) window.renderDividendRegistry(); } catch (e) {}
                        try {
                            const tp = document.getElementById("tracker-panel");
                            if (tp && !tp.classList.contains("hide") && window.renderPortfolioTrackerView) {
                                window.renderPortfolioTrackerView();
                            }
                        } catch (e) {}
                        try {
                            const sp = document.getElementById("sens-feed-panel");
                            if (sp && !sp.classList.contains("hide") && window.initSensIntelligence) {
                                window.initSensIntelligence("sens-intelligence-root");
                            }
                        } catch (e) {}
                    })();
                    return;
                }
            }
        } catch (e) {
            console.warn('[db-init] sessionStorage cache read error:', e);
        }

        setProgress(5, "Establishing secure connection to Supabase cloud database...");


        try {
            const hasDatabase = isDbAvailable();
            console.log(`[db-init] isDbAvailable=${hasDatabase}`);
            if (hasDatabase) {
                setProgress(15, "Connecting to PostgreSQL cloud database...");

                const dbFetchPromise = (async () => {
                setProgress(35, "Fetching active JSE ETF catalog list...");
                const fetchWithTimeout = (url, ms = 10000) => {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), ms);
                    return fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
                };

                // Fetch registry and holdings in parallel with 10s timeout guard
                const [etfsProxyRes, holdingsProxyRes] = await Promise.all([
                    fetchWithTimeout('/api/etfs', 10000),
                    fetchWithTimeout('/api/etf-holdings', 10000)
                ]);

                if (!etfsProxyRes.ok) throw new Error(`ETFs proxy failed: ${etfsProxyRes.status}`);
                if (!holdingsProxyRes.ok) throw new Error(`Holdings proxy failed: ${holdingsProxyRes.status}`);

                const etfsData = await etfsProxyRes.json();
                const holdingsData = await holdingsProxyRes.json();

                try {
                    const hdrUpdatedAt = holdingsProxyRes.headers?.get?.('X-Holdings-Last-Updated');
                    const hdrUpdatedDate = holdingsProxyRes.headers?.get?.('X-Holdings-Last-Updated-Date');
                    const hdrAsOf = holdingsProxyRes.headers?.get?.('X-Holdings-As-Of');
                    const etfTickersInHoldings = new Set((holdingsData || []).map(h => h?.etf_ticker).filter(Boolean));
                    const perTickerDates = {};
                    for (const h of (holdingsData || [])) {
                        const tk = String(h?.etf_ticker || '').trim().toUpperCase();
                        const dt = h?.as_of_date || h?.quarter_date;
                        if (tk && dt) perTickerDates[tk] = String(dt).slice(0, 10);
                    }
                    recordEtfHoldingsMetadata({
                        lastUpdatedAt: hdrUpdatedAt || new Date().toISOString(),
                        lastUpdatedDate: hdrUpdatedDate || undefined,
                        holdingsAsOfDate: hdrAsOf || undefined,
                        holdingsCount: Array.isArray(holdingsData) ? holdingsData.length : 0,
                        etfCount: etfTickersInHoldings.size,
                        perTickerDates,
                        source: "Supabase etf_holdings"
                    });
                } catch (_) {}

                    setProgress(45, "Patching performance returns from database...");

                    // Fetch and patch real 1-year (r250), 3-year (r750), and 5-year (r1250) returns inline from 5Y price history
                    try {
                        const patchPromise = (async () => {
                            const supabase = await ensureClient();
                            if (supabase) {
                                // 1. Get latest settled EOD date <= T-1 (current date - 1) in price history
                                const tMinus1Cutoff = getReturnsCutoffDateIso();
                                const { data: latestDateRow } = await supabase
                                    .from('etf_price_history')
                                    .select('trading_date')
                                    .lte('trading_date', tMinus1Cutoff)
                                    .order('trading_date', { ascending: false })
                                    .limit(1);
                                if (latestDateRow && latestDateRow.length > 0) {
                                    const latestDate = latestDateRow[0].trading_date;

                                    // 2. Fetch prices on T-1 date in bulk & 1300 dates of 5-year benchmark history <= T-1
                                    const [latestPricesRes, datesRes] = await Promise.all([
                                        supabase.from('etf_price_history').select('etf_ticker, close_price').eq('trading_date', latestDate).limit(1000),
                                        supabase.from('etf_price_history').select('trading_date').eq('etf_ticker', 'STX40').lte('trading_date', tMinus1Cutoff).order('trading_date', { ascending: false }).limit(1300)
                                    ]);

                                    const latestPrices = latestPricesRes.data;
                                    const allDates = datesRes.data;

                                    if (latestPrices && allDates && allDates.length > 0) {
                                        const latestMap = {};
                                        latestPrices.forEach(r => { latestMap[r.etf_ticker] = parseFloat(r.close_price); });

                                        const date250 = allDates.length >= 250 ? allDates[249].trading_date : allDates[allDates.length - 1].trading_date;
                                        const date750 = allDates.length >= 750 ? allDates[749].trading_date : allDates[allDates.length - 1].trading_date;
                                        const date1250 = allDates.length >= 1250 ? allDates[1249].trading_date : allDates[allDates.length - 1].trading_date;

                                        // 3. Fetch prices on reference dates in bulk (1Y, 3Y, 5Y)
                                        const [oldPrices250Res, oldPrices750Res, oldPrices1250Res] = await Promise.all([
                                            supabase.from('etf_price_history').select('etf_ticker, close_price').eq('trading_date', date250).limit(1000),
                                            supabase.from('etf_price_history').select('etf_ticker, close_price').eq('trading_date', date750).limit(1000),
                                            supabase.from('etf_price_history').select('etf_ticker, close_price').eq('trading_date', date1250).limit(1000)
                                        ]);

                                        const oldMap250 = {}, oldMap750 = {}, oldMap1250 = {};
                                        if (oldPrices250Res.data) oldPrices250Res.data.forEach(r => { oldMap250[r.etf_ticker] = parseFloat(r.close_price); });
                                        if (oldPrices750Res.data) oldPrices750Res.data.forEach(r => { oldMap750[r.etf_ticker] = parseFloat(r.close_price); });
                                        if (oldPrices1250Res.data) oldPrices1250Res.data.forEach(r => { oldMap1250[r.etf_ticker] = parseFloat(r.close_price); });

                                        // 4. Patch etfsData r250 (1Y), r750 (3Y), and r1250 (5Y) returns
                                        etfsData.forEach(etf => {
                                            const current = latestMap[etf.ticker];
                                            const old250 = oldMap250[etf.ticker];
                                            const old750 = oldMap750[etf.ticker];
                                            const old1250 = oldMap1250[etf.ticker];

                                            if (current !== undefined && !isNaN(current) && current > 0) {
                                                etf.price = current;
                                                etf.latestPrice = current;
                                            }
                                            if (current !== undefined && old250 !== undefined && old250 > 0) {
                                                etf.r250 = parseFloat(((current - old250) / old250 * 100).toFixed(2));
                                            }
                                            if (current !== undefined && old750 !== undefined && old750 > 0) {
                                                etf.r750 = parseFloat(((current - old750) / old750 * 100).toFixed(2));
                                            }
                                            if (current !== undefined && old1250 !== undefined && old1250 > 0) {
                                                etf.r1250 = parseFloat(((current - old1250) / old1250 * 100).toFixed(2));
                                            }
                                        });
                                        console.log("[db-init] Successfully inline patched 1Y, 3Y, and 5Y returns from 5-year price history.");
                                    }
                                }
                            }
                        })();

                        const patchTimeout = new Promise(resolve => setTimeout(resolve, 2000));
                        await Promise.race([patchPromise, patchTimeout]);
                    } catch (e) {
                        console.warn('[db-init] Failed to inline patch 5-year returns:', e);
                    }

                    setProgress(55, "Mapping relational constituent holdings weightings...");

                    // Core anchor tickers for fast initial startup calendar alignment
                    const coreTickersSet = new Set(["STX40", "SYG500", "STXRES", "GLD", "STXGVI", "STXWDM"]);
                    
                    // Add saved custom allocations tickers if present
                    if (typeof customAllocations === "object" && customAllocations) {
                        Object.keys(customAllocations).slice(0, 4).forEach(t => coreTickersSet.add(t));
                    }

                    const queryTickers = Array.from(coreTickersSet);

                    setProgress(65, "Downloading verified price history feeds...");

                    // Fetch via local server-side proxy with fallback
                    let pricesData = [];
                    try {
                        const priceRes = await fetch('/api/price-history', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ tickers: queryTickers })
                        });
                        if (priceRes.ok) {
                            pricesData = await priceRes.json();
                            console.log(`[sync] Loaded ${pricesData.length} price records across startup ETFs.`);
                        }
                    } catch (priceErr) {
                        console.warn('[sync] Initial price history batch notice (will lazy load on demand):', priceErr.message);
                    }

                    return { etfsData, holdingsData, pricesData };
                })();

                // Resilient timeout to accommodate real cloud PostgreSQL latency
                const timeoutPromise = new Promise((_, reject) => 
                    setTimeout(() => reject(new Error("Database fetch timed out after 25 seconds")), 25000)
                );

                const dbResult = await Promise.race([dbFetchPromise, timeoutPromise]);
                const etfsData = dbResult.etfsData;
                const holdingsData = dbResult.holdingsData;
                const pricesData = dbResult.pricesData || [];
                window.pricesData = pricesData;

                if (etfsData && etfsData.length > 0) {
                    setProgress(90, "Aligning JSE trading calendars and computing indices...");

                    // Align the chart's date labels anchor strictly to the latest settled EOD date <= T-1 (current date - 1)
                    const tMinus1Limit = getReturnsCutoffDateIso();
                    let maxDateFound = null;
                    if (pricesData && pricesData.length > 0) {
                        for (let i = 0; i < pricesData.length; i++) {
                            const d = pricesData[i].trading_date;
                            if (d && d <= tMinus1Limit && (!maxDateFound || d > maxDateFound)) maxDateFound = d;
                        }
                    }
                    if (!maxDateFound) {
                        maxDateFound = tMinus1Limit;
                    }
                    window.chartAnchorDate = maxDateFound;
                    state.chartAnchorDate = maxDateFound;
                    window.latestDataDate = maxDateFound;
                    state.latestDataDate = maxDateFound;
                    console.log(`[date] Chart calendar anchor dynamically aligned to latest DB date: ${maxDateFound}`);
                    if (typeof updateSidebarDataStatus === "function") updateSidebarDataStatus(maxDateFound);

                    // Index holdings by ETF ticker first for O(1) lookup
                    const holdingsMap = {};
                    for (const h of holdingsData) {
                        if (!holdingsMap[h.etf_ticker]) {
                            holdingsMap[h.etf_ticker] = [];
                        }
                        holdingsMap[h.etf_ticker].push({
                            name: h.holding_name,
                            weight: parseFloat(h.weight)
                        });
                    }

                    // Index prices by normalized ETF ticker for O(1) lookup
                    const priceMap = {};
                    for (const p of pricesData) {
                        const key = (p.etf_ticker || '').trim().toUpperCase();
                        if (key) {
                            if (!priceMap[key]) {
                                priceMap[key] = [];
                            }
                            priceMap[key].push(p);
                        }
                    }

                    // Map relational rows back to standard client schema
                    const mappedEtfs = [];
                    for (const etf of etfsData) {
                        try {
                        const etfHoldings = holdingsMap[etf.ticker] || holdingsMap[etf.ticker.toUpperCase()] || [];

                        const tickerKey = (etf.ticker || '').trim().toUpperCase();
                        const tickerPrices = priceMap[tickerKey];
                        const hasDbHistory = tickerPrices && tickerPrices.length > 0;
                        let etfHistory = [];
                        let etfHistoryDates = [];
                        let needsDbHistoryFetch;

                        if (hasDbHistory) {
                            const rawHistory = tickerPrices.map(p => parseFloat(p.close_price));
                            const rawDates = tickerPrices.map(p => p.trading_date);
                            const sliced = sliceHistoryToTMinus1(filterPriceOutliers(rawHistory), rawDates);
                            etfHistory = sliced.history;
                            etfHistoryDates = sliced.historyDates;

                            // Cap any forward-fill strictly at T-1 (current SAST date - 1) so today's intraday session never distorts returns
                            const tMinus1Str = getReturnsCutoffDateIso();
                            const lastDbDate = etfHistoryDates[etfHistoryDates.length - 1];
                            if (lastDbDate && lastDbDate < tMinus1Str) {
                                const lastPrice = etfHistory[etfHistory.length - 1];
                                let curr = new Date(lastDbDate);
                                curr.setDate(curr.getDate() + 1);
                                const cutoffObj = new Date(tMinus1Str);

                                while (curr <= cutoffObj) {
                                    const day = curr.getDay();
                                    if (day !== 0 && day !== 6) {
                                        const iso = curr.toISOString().split('T')[0];
                                        etfHistoryDates.push(iso);
                                        etfHistory.push(lastPrice);
                                    }
                                    curr.setDate(curr.getDate() + 1);
                                }
                            }

                            needsDbHistoryFetch = false;
                        } else {
                            needsDbHistoryFetch = true;
                            // Look up precomputed calibrated fallback data from JSE_DATA rather than flat constant array
                            const localEtf = (window.JSE_DATA && window.JSE_DATA.etfs)
                                ? window.JSE_DATA.etfs.find(e => (e.ticker || '').trim().toUpperCase() === tickerKey)
                                : (window.etfs ? window.etfs.find(e => (e.ticker || '').trim().toUpperCase() === tickerKey) : null);

                            if (localEtf && Array.isArray(localEtf.history) && localEtf.history.length > 1) {
                                etfHistory = [...localEtf.history];
                                etfHistoryDates = localEtf.historyDates && localEtf.historyDates.length === localEtf.history.length 
                                    ? [...localEtf.historyDates] 
                                    : [];
                            } else {
                                const startPrice = (localEtf && localEtf.startPrice) ? localEtf.startPrice : (parseFloat(etf.start_price) || 50.0);
                                const historyLen = 250;
                                const tempEtf = {
                                    ticker: etf.ticker,
                                    assetClass: etf.asset_class || (localEtf ? localEtf.assetClass : 'SA Equity'),
                                    startPrice: startPrice
                                };
                                if (window.JSE_DATA && typeof window.JSE_DATA.generatePriceHistory === 'function') {
                                    etfHistory = window.JSE_DATA.generatePriceHistory(tempEtf);
                                } else {
                                    etfHistory = [];
                                    let p = startPrice * 0.92;
                                    for (let i = 0; i < historyLen; i++) {
                                        p = p * (1 + (0.09 / 250) + (Math.sin(i * 0.08) * 0.005));
                                        etfHistory.push(parseFloat(p.toFixed(2)));
                                    }
                                }
                            }

                            if (!etfHistoryDates || etfHistoryDates.length === 0) {
                                const historyLen = etfHistory.length;
                                const anchor = state.chartAnchorDate || window.chartAnchorDate || new Date().toISOString().split('T')[0];
                                etfHistoryDates = Array(historyLen).fill(null).map((_, idx) => {
                                    const d = new Date(anchor);
                                    d.setDate(d.getDate() - (historyLen - 1 - idx) * 1.4);
                                    return d.toISOString().split('T')[0];
                                });
                            }
                        }

                        const localEtfMatch = (window.JSE_DATA && window.JSE_DATA.etfs)
                            ? window.JSE_DATA.etfs.find(e => (e.ticker || '').trim().toUpperCase() === tickerKey)
                            : (window.etfs ? window.etfs.find(e => (e.ticker || '').trim().toUpperCase() === tickerKey) : null);
                        const cleanName = (localEtfMatch && localEtfMatch.name)
                            ? localEtfMatch.name
                            : (etf.name || '').replace(/\s*\(\s*\)$/, '').trim();
                        const realTer = (tickerKey === "SYGCN")
                            ? 0.51
                            : ((localEtfMatch && localEtfMatch.ter !== undefined && localEtfMatch.ter !== null)
                                ? localEtfMatch.ter
                                : (parseFloat(etf.ter) || 0.25));

                        const canonicalEtf = getCanonicalEtf(tickerKey);
                        const rawVol = etf.volume ?? etf.daily_volume ?? etf.dailyVolume;
                        let initialVol = (rawVol !== undefined && rawVol !== null && !isNaN(rawVol))
                            ? Number(rawVol)
                            : (localEtfMatch && (localEtfMatch.volume || localEtfMatch.dailyVolume))
                                || (canonicalEtf && (canonicalEtf.volume || canonicalEtf.dailyVolume))
                                || 0;

                        const rawTurnover = etf.daily_volume_zar ?? etf.dailyVolumeZar ?? etf.turnover_zar;
                        let initialTurnover = (rawTurnover !== undefined && rawTurnover !== null && !isNaN(rawTurnover))
                            ? Number(rawTurnover)
                            : (localEtfMatch && (localEtfMatch.dailyVolumeZar || localEtfMatch.adtvZar))
                                || (canonicalEtf && (canonicalEtf.dailyVolumeZar || canonicalEtf.adtvZar))
                                || 0;

                        const rawAum = etf.aum ?? etf.aum_zar_millions ?? etf.aumZarMillions;
                        const resolvedAum = (rawAum !== undefined && rawAum !== null && !isNaN(rawAum))
                            ? Number(rawAum)
                            : (localEtfMatch && (localEtfMatch.aum || localEtfMatch.aumZarMillions))
                                || (canonicalEtf && canonicalEtf.aum)
                                || 0;

                        const rawYield = etf.yield ?? etf.dividend_yield ?? etf.dividendYield;
                        const realYield = (rawYield !== undefined && rawYield !== null && !isNaN(rawYield) && parseFloat(rawYield) > 0)
                            ? parseFloat(rawYield)
                            : ((localEtfMatch && localEtfMatch.yield !== undefined && localEtfMatch.yield !== null && !isNaN(localEtfMatch.yield) && parseFloat(localEtfMatch.yield) > 0)
                                ? parseFloat(localEtfMatch.yield)
                                : (canonicalEtf && canonicalEtf.dividendYield ? canonicalEtf.dividendYield : (parseFloat(rawYield) || 0.0)));

                        const obj = {
                            ticker: etf.ticker,
                            name: cleanName,
                            issuer: etf.issuer,
                            assetClass: etf.asset_class || (localEtfMatch ? localEtfMatch.assetClass : 'SA Equity'),
                            risk: etf.risk || (localEtfMatch ? localEtfMatch.risk : 'Medium'),
                            ter: realTer,
                            yield: realYield,
                            dividendYield: realYield,
                            inception: etf.inception,
                            description: etf.description || (localEtfMatch ? localEtfMatch.description : ''),
                            payoutFrequency: etf.payout_frequency || (localEtfMatch ? localEtfMatch.payoutFrequency : 'Quarterly'),
                            payoutMonths: etf.payout_months || (localEtfMatch ? localEtfMatch.payoutMonths : []),
                            holdings: (etfHoldings && etfHoldings.length > 0) ? etfHoldings : ((localEtfMatch && localEtfMatch.holdings) ? localEtfMatch.holdings : []),
                            history: etfHistory,
                            historyDates: etfHistoryDates,
                            needsDbHistoryFetch: needsDbHistoryFetch,
                            volume: initialVol,
                            dailyVolume: initialVol,
                            dailyVolumeZar: initialTurnover,
                            adtvZar: initialTurnover,
                            aum: resolvedAum,
                            aumZarMillions: resolvedAum
                        };

                        // Enrich statistics dynamically based on fetched or calibrated price history
                        if (obj.history && obj.history.length > 1) {
                            const current = obj.history[obj.history.length - 1];
                            obj.price = current;
                            obj.latestPrice = current;

                            const d30 = obj.history[obj.history.length - 21] || obj.history[0];
                            const d90 = obj.history[obj.history.length - 63] || obj.history[0];
                            const d180 = obj.history[obj.history.length - 126] || obj.history[0];

                            obj.r30 = parseFloat(((current - d30) / d30 * 100).toFixed(2));
                            obj.r90 = parseFloat(((current - d90) / d90 * 100).toFixed(2));
                            obj.r180 = parseFloat(((current - d180) / d180 * 100).toFixed(2));
                            obj.rYtd = calculateYtdReturn(obj);

                            if (obj.history.length >= 250) {
                                const d250 = obj.history[obj.history.length - 250];
                                obj.r250 = parseFloat(((current - d250) / d250 * 100).toFixed(2));
                            } else {
                                obj.r250 = (etf.r250 !== undefined && etf.r250 !== null && !isNaN(etf.r250))
                                    ? etf.r250
                                    : (localEtfMatch && localEtfMatch.r250 !== undefined ? localEtfMatch.r250 : null);
                            }
                            if (obj.history.length >= 750) {
                                const d750 = obj.history[obj.history.length - 750];
                                obj.r750 = parseFloat(((current - d750) / d750 * 100).toFixed(2));
                            } else {
                                obj.r750 = null;
                            }
                        }

                        // Calibrate volume & turnover if missing or zero
                        const currentPrice = obj.price || (obj.history && obj.history.length > 0 ? obj.history[obj.history.length - 1] : 50);
                        if (!obj.volume || obj.volume <= 0) {
                            if (obj.dailyVolumeZar && obj.dailyVolumeZar > 0 && currentPrice > 0) {
                                obj.volume = Math.round(obj.dailyVolumeZar / currentPrice);
                                obj.dailyVolume = obj.volume;
                            } else {
                                const estAum = obj.aum > 0 ? obj.aum : 500;
                                const fallbackTurnover = Math.round(estAum * 0.005 * 1000000);
                                obj.volume = Math.max(1500, Math.round(fallbackTurnover / (currentPrice || 50)));
                                obj.dailyVolume = obj.volume;
                                obj.dailyVolumeZar = fallbackTurnover;
                                obj.adtvZar = fallbackTurnover;
                            }
                        }
                        if (!obj.dailyVolumeZar || obj.dailyVolumeZar <= 0) {
                            obj.dailyVolumeZar = Math.round(obj.volume * (currentPrice || 50));
                            obj.adtvZar = obj.dailyVolumeZar;
                        }

                        calculateEtfMetrics(obj);
                        const perfSource = canonicalEtf?.performanceMetrics || canonicalEtf?.performance;
                        if (obj.rYtd === undefined || obj.rYtd === null || isNaN(obj.rYtd)) {
                            if (perfSource?.returnYtd !== undefined) {
                                obj.rYtd = +(perfSource.returnYtd * 100).toFixed(2);
                            }
                        }
                        if (obj.r250 === undefined || obj.r250 === null || isNaN(obj.r250)) {
                            if (perfSource?.return1y !== undefined) {
                                obj.r250 = +(perfSource.return1y * 100).toFixed(2);
                            }
                        }
                        if (obj.r750 === undefined || obj.r750 === null || isNaN(obj.r750)) {
                            if (perfSource?.return3y !== undefined) {
                                obj.r750 = +(perfSource.return3y * 100).toFixed(2);
                            }
                        }
                        if (obj.r1250 === undefined || obj.r1250 === null || isNaN(obj.r1250)) {
                            if (perfSource?.return5y !== undefined) {
                                obj.r1250 = +(perfSource.return5y * 100).toFixed(2);
                            }
                        }
                        mappedEtfs.push(obj);
                        } catch (etfMapErr) {
                            console.error(`[db-init] ❌ Failed to map ETF ${etf ? etf.ticker : '?'}:`, etfMapErr.message);
                        }
                    }
                    console.log("[db-init] ✅ Mapped ETFs from Supabase.");
                    window.etfs = mappedEtfs;
                    state.etfs = mappedEtfs;
                    syncCentralDataRepository(mappedEtfs, { sourceId: "supabase_cloud", sourceName: "Supabase Cloud Master DB" });
                    try { syncYahooMarketData(); } catch(e) {}

                    // Immediately re-render Command Centre & Briefing with live Supabase ETF prices.
                    // Bust the briefing session cache FIRST so the re-render ranks leaders from
                    // confirmed DB prices, not stale synthetic data.js returns.
                    if (window.bustBriefingCache) window.bustBriefingCache();
                    if (window.renderCommandCentreView) {
                        try { window.renderCommandCentreView(); } catch(e) { console.warn('[db-init] CC view render:', e); }
                    }
                    if (window.refreshCommandCentreYtd) {
                        try { window.refreshCommandCentreYtd(); } catch(e) {}
                    }
                    if (window.renderCurrencyScoreReport && document.getElementById("currency-score-report-container")) {
                        try { window.renderCurrencyScoreReport(); } catch(e) {}
                    }
                    if (window.renderTop10Report && document.getElementById("top10-report-card")) {
                        try { window.renderTop10Report(); } catch(e) {}
                    }
                    window.dispatchEvent(new CustomEvent('jse-etfs-loaded', { detail: { count: mappedEtfs.length } }));

                    loadCustomLocalRegistryEtfs();

                    // Dynamically retrieve and set SARB rate cycle badge in UI
                    if (window.initSarbBadge) {
                        window.initSarbBadge().catch(e => console.warn('[sarb-init] Error:', e));
                    }

                    setProgress(95, "Compiling predefined risk portfolios & MPT boundary matrices...");

                    // Build predefined portfolios from fetched prices dynamically
                    try {
                        await compileDynamicPredefinedPortfolios();
                    } catch (pErr) {
                        console.warn('[db-init] Error compiling predefined portfolios:', pErr);
                    }

                    // Programmatically compile dynamic AI portfolio from Supabase price streams
                    try {
                        await computeAiPortfolioData();
                    } catch (aiErr) {
                        console.warn('[db-init] Error compiling AI portfolio data:', aiErr);
                    }

                    // Update UI Database Badge
                    const dbStatusBadge = document.getElementById("db-status-badge");
                    if (dbStatusBadge) {
                        dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: var(--success); box-shadow: none;"></span> Supabase Cloud`;
                        dbStatusBadge.style.color = "var(--success)";
                    }
                } else {
                    throw new Error("ETFs table is empty");
                }
            } else {
                throw new Error("Supabase credentials not configured in app.js");
            }
        } catch (err) {
            const errMsg = err ? (err.message || String(err)) : "Unknown connection error";
            console.error("[db-init] ❌ Database Connection Notice:", errMsg, err);

            markDbOffline();
            const dbStatusBadge = document.getElementById("db-status-badge");
            if (dbStatusBadge) {
                dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: var(--accent); box-shadow: none;"></span> Local Sandbox`;
                dbStatusBadge.style.color = "var(--accent)";
            }

            // Ensure local fallback dataset is fully synchronized to state.etfs with complete dates and metrics
            const localEtfs = (window.etfs && window.etfs.length > 0)
                ? window.etfs
                : ((window.JSE_DATA && window.JSE_DATA.etfs) || []);
            const anchorDate = state.chartAnchorDate || window.chartAnchorDate || "2026-09-04";
            localEtfs.forEach(etf => {
                if (etf.history && (!etf.historyDates || etf.historyDates.length === 0)) {
                    etf.historyDates = Array(etf.history.length).fill(null).map((_, idx) => {
                        const d = new Date(anchorDate);
                        d.setDate(d.getDate() - (etf.history.length - 1 - idx) * 1.4);
                        return d.toISOString().split('T')[0];
                    });
                }
                if (!etf.volume && etf.dailyVolume) etf.volume = etf.dailyVolume;
                if (!etf.dailyVolume && etf.volume) etf.dailyVolume = etf.volume;
                if (!etf.dailyVolumeZar && etf.adtvZar) etf.dailyVolumeZar = etf.adtvZar;
                if (!etf.adtvZar && etf.dailyVolumeZar) etf.adtvZar = etf.dailyVolumeZar;
                etf.needsDbHistoryFetch = true;
                etf.rYtd = calculateYtdReturn(etf);
                calculateEtfMetrics(etf);
            });
            window.etfs = localEtfs;
            state.etfs = localEtfs;
            syncCentralDataRepository(localEtfs, { sourceId: "local_canonical", sourceName: "Local Canonical ETF Registry" });
            try { syncYahooMarketData(); } catch(e) {}
            window.portfolios = (window.JSE_DATA && window.JSE_DATA.portfolios) || [];
            loadCustomLocalRegistryEtfs();

            // Fail-safe: If window.etfs is still empty, load direct fallback from JSE_DATA window object
            if ((!window.etfs || window.etfs.length === 0) && window.JSE_DATA && window.JSE_DATA.etfs) {
                console.warn("[init] Utilizing ultimate JSE_DATA offline fallback for ETF universe.");
                window.etfs = window.JSE_DATA.etfs;
                state.etfs = window.JSE_DATA.etfs;
                window.portfolios = window.JSE_DATA.portfolios || [];
            }

            // Fallback when even local data is missing (show error screen)
            if (!window.etfs || window.etfs.length === 0) {
                const dbStatusBadge = document.getElementById("db-status-badge");
                if (dbStatusBadge) {
                    dbStatusBadge.innerHTML = `<span class="pulse-dot" style="background-color: #ef4444; box-shadow: 0 0 8px #ef4444;"></span> Connection Error`;
                    dbStatusBadge.style.color = "#ef4444";
                }

                showChartOverlay("Database Connection Error", "Could not load live ETF data from Supabase: " + errMsg + ". Showing local sandbox data instead.");
                
                // Render error feedback inside the splash screen
                if (appLoadingStatusText) {
                    appLoadingStatusText.innerHTML = `<span style="color:#f59e0b; font-weight:700;">Database Offline:</span> ${errMsg}<br><span style="font-size:10px; color:var(--text-muted); margin-top:6px; display:inline-block;">Loading local sandbox data...</span>`;
                }
                if (appLoadingProgressFill) {
                    appLoadingProgressFill.style.background = "#f59e0b";
                    appLoadingProgressFill.style.width = "100%";
                }
                // Do NOT return - fall through to render with local data

            }
        }

        // --- UI RENDER & INTERACTIVE INITIALIZATION (Always runs for both DB & fallback) ---
        // Dismiss the loading overlay once the 5-second minimum boot display completes
        if (window.__dismissOverlay) {
            window.__dismissOverlay(false);
        } else {
            const _overlayEl = document.getElementById("app-loading-overlay") || appLoadingOverlay;
            if (_overlayEl) { _overlayEl.classList.add("hide"); _overlayEl.style.display = "none"; _overlayEl.style.opacity = "0"; _overlayEl.style.visibility = "hidden"; }
        }
        document.documentElement.style.cursor = "default";

        if (window.hideChartOverlay) window.hideChartOverlay();
        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        if (window.populateIssuerDropdowns) window.populateIssuerDropdowns();
        if (window.loadLocalHistoricalHoldings) {
            try { await window.loadLocalHistoricalHoldings(); } catch (hErr) { console.warn('[init] Holdings load notice:', hErr); }
        }
        if (window.renderEtfCards) window.renderEtfCards();
        if (window.populateBuilderSelectOptions) window.populateBuilderSelectOptions();
        if (window.renderCustomSliders) window.renderCustomSliders();
        if (window.recalculateCustomPortfolio) window.recalculateCustomPortfolio();
        try { renderClientBookDirectory("client-book-directory-root"); } catch (_) {}
        if (window.renderPortfolioPanel) {
            try { await window.renderPortfolioPanel("aggressive"); } catch(e) {}
        }
        if (window.backtestPortfolio) {
            try { await window.backtestPortfolio("aggressive"); } catch(e) {}
        }
        const urlParams = (typeof window !== "undefined" && window.location) ? new URLSearchParams(window.location.search) : null;
        const requestedTicker = (urlParams && (urlParams.get('ticker') || urlParams.get('etf'))) || null;
        const activeTicker = window.activeDetailTicker 
            || (typeof activeDetailTicker !== "undefined" && activeDetailTicker) 
            || (state && state.activeDetailTicker) 
            || (window.getActiveDetailTicker && window.getActiveDetailTicker())
            || requestedTicker 
            || "STX40";
        if (window.showEtfDetails) window.showEtfDetails(activeTicker, false);
        if (window.bustBriefingCache) window.bustBriefingCache();
        if (window.renderCommandCentreView) {
            try { window.renderCommandCentreView(); } catch(e) {}
        }

        // Pre-load chart on startup: if an ETF was requested/active, graph that ETF; otherwise top 3 performers
        (function preloadTopPerformers() {
            const targetTicker = requestedTicker || window.activeDetailTicker || null;
            if (targetTicker) {
                const clean = targetTicker.trim().toUpperCase();
                window.chartMode = "comparison";
                window.selectedEtfs = [clean];
                if (typeof state !== "undefined" && state) {
                    state.chartMode = "comparison";
                    state.selectedEtfs = [clean];
                }
                if (window.updateComparisonChips) window.updateComparisonChips();
                const mainTitleEl = document.getElementById("chart-main-title");
                if (mainTitleEl) mainTitleEl.textContent = `ETF Cumulative Return: ${clean}`;
                if (window.drawComparisonChart) window.drawComparisonChart();
                return;
            }

            const currentEtfs = window.etfs || [];
            const ranked = currentEtfs
                .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250) && e.history && e.history.length >= 100)
                .sort((a, b) => b.r250 - a.r250)
                .slice(0, 3);
            if (ranked.length > 0) {
                window.chartMode = "comparison";
                window.selectedEtfs = ranked.map(e => e.ticker);
                if (window.updateComparisonChips) window.updateComparisonChips();
                if (window.chartMainTitle) chartMainTitle.textContent = "Top 3 Best-Performing ETFs (1-Year)";
                if (window.drawComparisonChart) window.drawComparisonChart();
            } else if (window.drawDefaultChart) {
                window.drawDefaultChart();
            }
        })();

        // Post-Supabase background services (safe to run after UI is ready)
        try { if (window.initTrackerSyncMode) await window.initTrackerSyncMode(); } catch (e) {}
        try { if (window.syncDividendRegistryFromModal) await window.syncDividendRegistryFromModal(true); } catch (e) {}
        try { if (window.renderDividendRegistry) window.renderDividendRegistry(); } catch (e) {}
        try {
            const tp = document.getElementById("tracker-panel");
            if (tp && !tp.classList.contains("hide") && window.renderPortfolioTrackerView) {
                window.renderPortfolioTrackerView();
            }
        } catch (e) {}

        // Restore saved API key inputs
        const savedKey = localStorage.getItem("gemini_api_key");
        if (savedKey) {
            const pKeyInput = document.getElementById("portfolio-gemini-key");
            const bKeyInput = document.getElementById("builder-gemini-key");
            const aKeyInput = document.getElementById("ai-architect-gemini-key");
            if (pKeyInput) pKeyInput.value = savedKey;
            if (bKeyInput) bKeyInput.value = savedKey;
            if (aKeyInput) aKeyInput.value = savedKey;
        }

        if (typeof updateSidebarDataStatus === "function") updateSidebarDataStatus();

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        sessionStorage.setItem("jse_initialized", "true");
    }

    // --- DYNAMIC JSE MARKET STATUS ---
    function updateJseMarketStatus() {
        const statusEl = document.getElementById("market-status");
        if (!statusEl) return;

        // Get current time in Johannesburg (SAST = UTC+2)
        const now = new Date();
        const joburgTime = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Johannesburg" }));
        const day = joburgTime.getDay();
        const hour = joburgTime.getHours();
        const minute = joburgTime.getMinutes();
        const timeStr = joburgTime.toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });

        const isWeekday = day >= 1 && day <= 5;
        const isPreMarket = isWeekday && hour >= 7 && hour < 9;
        const isMarketOpen = isWeekday && ((hour === 9 && minute >= 0) || (hour > 9 && hour < 17) || (hour === 17 && minute === 0));
        const isAfterHours = isWeekday && hour >= 17 && hour < 19;

        if (isMarketOpen) {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #10b981; box-shadow: 0 0 6px #10b981;"></span>Open - ${timeStr} SAST`;
            statusEl.className = "stat-val status-open";
            statusEl.style.color = "#10b981";
        } else if (isPreMarket) {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #f59e0b; box-shadow: 0 0 6px #f59e0b;"></span>Pre-Market - ${timeStr}`;
            statusEl.className = "stat-val";
            statusEl.style.color = "#f59e0b";
        } else if (isAfterHours) {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #8b5cf6; box-shadow: 0 0 6px #8b5cf6;"></span>After Hours - ${timeStr}`;
            statusEl.className = "stat-val";
            statusEl.style.color = "#8b5cf6";
        } else {
            statusEl.innerHTML = `<span class="pulse-dot" style="background-color: #ef4444;"></span>Closed`;
            statusEl.className = "stat-val";
            statusEl.style.color = "#ef4444";
        }
    }

    function loadCustomLocalRegistryEtfs() {
        try {
            const localCustoms = JSON.parse(localStorage.getItem("custom_registry_etfs") || "[]");
            localCustoms.forEach(newEtf => {
                if (!etfs.some(e => e.ticker === newEtf.ticker)) {
                    etfs.push(newEtf);
                }
            });
        } catch (e) {
            console.error("Failed to load custom local registry ETFs:", e);
        }
    }

    function setupEventListeners() {
        // Helper: toggle chart between sidebar & full-width banner
        const dashContainer = document.querySelector(".dashboard-main-container");
        function setChartExpanded(expanded) {
            if (!dashContainer) return;
            if (expanded) {
                dashContainer.classList.add("chart-expanded");
            } else {
                dashContainer.classList.remove("chart-expanded");
            }
            // Give browser a frame to apply layout, then resize the Chart.js instance
            requestAnimationFrame(() => {
                if (typeof chartInstance !== "undefined" && chartInstance) chartInstance.resize();
            });
        }

        // SPA App Main Nav Tabs Switcher
        if (appMainNav) {
            const chartAside = document.querySelector(".dashboard-chart-aside");
            const hideAllWorkspacePanels = () => {
                if (chartAside) chartAside.classList.remove("hide");
                if (commandCentrePanel) commandCentrePanel.classList.add("hide");
                if (portfoliosPanel) portfoliosPanel.classList.add("hide");
                if (blackLittermanPanel) blackLittermanPanel.classList.add("hide");
                if (optimizerPanel) optimizerPanel.classList.add("hide");
                if (trackerPanel) trackerPanel.classList.add("hide");
        const _tfsaRootHide = document.getElementById("multi-client-tfsa-root");
        if (_tfsaRootHide) _tfsaRootHide.classList.add("hide");
                if (portfolioPnlPanel) portfolioPnlPanel.classList.add("hide");
                if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
                if (sensFeedPanel) sensFeedPanel.classList.add("hide");
                const _alertsPanelHide = document.getElementById("alerts-triggers-panel");
                if (_alertsPanelHide) _alertsPanelHide.classList.add("hide");
                if (dataQualityPanel) dataQualityPanel.classList.add("hide");
                if (reportsPanel) reportsPanel.classList.add("hide");
                if (wizardPanel) wizardPanel.classList.add("hide");
                if (comparePanel) comparePanel.classList.add("hide");
                if (screenerPanel) screenerPanel.classList.add("hide");
                if (scannerPanel) scannerPanel.classList.add("hide");
                if (researchPanel) researchPanel.classList.add("hide");
                if (analyticsPanel) analyticsPanel.classList.add("hide");
                if (xrayPanel) xrayPanel.classList.add("hide");
                if (overlapPanel) overlapPanel.classList.add("hide");
                if (backtesterToolPanel) backtesterToolPanel.classList.add("hide");
                if (frontierToolPanel) frontierToolPanel.classList.add("hide");
                if (quantToolPanel) quantToolPanel.classList.add("hide");
                if (currenciesIndexesPanel) currenciesIndexesPanel.classList.add("hide");
                if (helpPanel) helpPanel.classList.add("hide");
            };

            appMainNav.addEventListener("click", (e) => {
                const tabLink = e.target.closest(".nav-tab");
                if (tabLink && tabLink.getAttribute("href")) {
                    // Let natural link navigation happen
                    return;
                }
                const tab = e.target.closest(".nav-tab");
                if (!tab) return;

                appMainNav.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
                tab.classList.add("active");

                const targetTab = tab.dataset.tab;
                if (targetTab === "portfolios" || targetTab === "builder") {
                    if (window.selectedEtfs) window.selectedEtfs = [];
                    if (window.updateComparisonChips) window.updateComparisonChips();
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");
                    
                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    portfoliosPanel.classList.remove("hide");
                    
                    if (chartModeToggle) chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(false);
                    const dashContainerEl = document.querySelector(".dashboard-main-container");
                    if (dashContainerEl) {
                        dashContainerEl.classList.remove("chart-expanded");
                        dashContainerEl.classList.add("full-width-mode");
                    }

                    // Reset toggle button highlights
                    btnModeBacktest.classList.add("active");
                    btnModeFrontier.classList.remove("active");

                    // Activate Custom Builder portfolio tab directly
                    const customTabBtn = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                    if (customTabBtn) customTabBtn.click();
                    
                    if (typeof window.populateBuilderSelectOptions === "function") window.populateBuilderSelectOptions();
                    if (typeof window.renderCustomSliders === "function") window.renderCustomSliders();
                    if (typeof window.recalculateCustomPortfolio === "function") window.recalculateCustomPortfolio();

                    const allocatedEl = document.getElementById("custom-allocated-val");
                    if (allocatedEl && parseInt(allocatedEl.textContent) === 100) {
                        if (typeof window.backtestCustomPortfolio === "function") window.backtestCustomPortfolio();
                    } else {
                        if (typeof window.drawDefaultChart === "function") window.drawDefaultChart();
                    }
                } else if (targetTab === "xray") {
                    // ANALYSE -> Portfolio Look-Through X-Ray (no graph)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (xrayPanel) xrayPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderXrayView) window.renderXrayView();
                } else if (targetTab === "overlap") {
                    // ANALYSE -> Overlap & Exposure Intelligence (no graph)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (overlapPanel) overlapPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderOverlapView) window.renderOverlapView();
                } else if (targetTab === "analytics") {
                    // ANALYSE -> ETF Analytics Deep Dive (no graph)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (analyticsPanel) analyticsPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderAnalyticsView) window.renderAnalyticsView();
                } else if (targetTab === "compare") {
                    // DISCOVER -> Compare ETFs: Show Compare Matrix & Comparison Chart
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (comparePanel) comparePanel.classList.remove("hide");

                    chartModeToggle.classList.remove("hide");
                    setChartExpanded(true);

                    if (window.renderCompareView) window.renderCompareView();
                    if (window.drawComparisonChart) window.drawComparisonChart();
                } else if (targetTab === "screener") {
                    // DISCOVER -> ETF Screener: Show Multi-Factor Screener Workspace (no graph)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (screenerPanel) screenerPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderScreenerView) window.renderScreenerView();
                } else if (targetTab === "scanner") {
                    // DISCOVER -> Advanced ETF Opportunity Scanner 2.0
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (scannerPanel) scannerPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderEtfScannerView) window.renderEtfScannerView();
                } else if (targetTab === "research") {
                    // ANALYSE -> Institutional AI Research Desk
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (researchPanel) researchPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderResearchDeskView) window.renderResearchDeskView();
                } else if (targetTab === "dividends") {
                    // MONITOR -> Dividends & Income
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (dividendExplorerPanel) dividendExplorerPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(false);

                    if (window.renderDividendsIncomeView) {
                        window.renderDividendsIncomeView();
                    } else if (window.renderDividendRegistry) {
                        window.renderDividendRegistry();
                    }
                } else if (targetTab === "frontier") {
                    // TOOLS -> Efficient Frontier
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (frontierToolPanel) frontierToolPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(false);
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderFrontierView) window.renderFrontierView();
                } else if (targetTab === "backtester") {
                    // TOOLS -> Backtester
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (backtesterToolPanel) backtesterToolPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(false);
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderBacktesterView) window.renderBacktesterView();
                } else if (targetTab === "black-litterman" || targetTab === "quant") {
                    // TOOLS -> Advanced Quant
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (quantToolPanel) quantToolPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(false);
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.resetQuantLabToDefault) window.resetQuantLabToDefault();
                    else if (window.renderAdvancedQuantView) window.renderAdvancedQuantView();
                } else if (targetTab === "currencies-indexes" || targetTab === "currencies") {
                    // TOOLS -> Currencies & Indexes
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (currenciesIndexesPanel) currenciesIndexesPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    // Trigger macro chart load on first visit
                    if (window.renderCurrenciesMarketIntelligence) window.renderCurrenciesMarketIntelligence();
                    if (window.renderUsdZar12mChart) window.renderUsdZar12mChart();
                    if (window.lucide) window.lucide.createIcons();
                } else if (targetTab === "data-quality" || targetTab === "data-quality-centre") {
                    // MONITOR -> Central Data Intelligence & Quality Centre (Prompt 08)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (dataQualityPanel) dataQualityPanel.classList.remove("hide");

                    if (chartModeToggle) chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderDataQualityWorkspace) window.renderDataQualityWorkspace("data-quality-workspace-container");
                } else if (targetTab === "reports" || targetTab === "reporting") {
                    // WORKSPACE -> Professional Investment Reporting Studio (Prompt 10)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (reportsPanel) reportsPanel.classList.remove("hide");

                    if (chartModeToggle) chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderInvestmentReportingWorkspace) window.renderInvestmentReportingWorkspace("reports-workspace-container");
                } else if (targetTab === "wizard" || targetTab === "goal-builder") {
                    // BUILD -> Guided Investment & Portfolio Builder Wizard (Prompt 11)
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (wizardPanel) wizardPanel.classList.remove("hide");

                    if (chartModeToggle) chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderGuidedWizardWorkspace) window.renderGuidedWizardWorkspace("wizard-workspace-container");
                } else if (targetTab === "help") {
                    // LEARN -> Help & Learn Centre
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (helpPanel) helpPanel.classList.remove("hide");

                    chartModeToggle.classList.add("hide");
                    setChartExpanded(true);

                    if (window.renderHelpCenter) window.renderHelpCenter();
                    if (window.lucide) window.lucide.createIcons();
                } else if (targetTab === "optimizer") {
                    // BUILD -> Portfolio Optimizer
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (optimizerPanel) optimizerPanel.classList.remove("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    if (dashContainer) {
                        dashContainer.classList.remove("chart-expanded");
                        dashContainer.classList.add("full-width-mode");
                    }

                    if (window.renderOptimizerView) window.renderOptimizerView();
                } else if (targetTab === "tracker") {
                    // MONITOR -> Portfolio Tracker
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    if (trackerPanel) trackerPanel.classList.remove("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    if (window.renderPortfolioTrackerView) {
                        window.renderPortfolioTrackerView();
                    } else if (window.calculateAndRenderTracker) {
                        window.calculateAndRenderTracker();
                    }
                } else if (targetTab === "sens-feed") {
                    // MONITOR -> SENS & Alerts
                    explorerPanel.classList.add("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.remove("active-btn");

                    hideAllWorkspacePanels();
                    if (sensFeedPanel) sensFeedPanel.classList.remove("hide");
                    if (window.initSensIntelligence) {
                        try { window.initSensIntelligence("sens-intelligence-root"); } catch (e) {}
                    }
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(true);

                    if (window.renderSensFeedPanel) {
                        window.renderSensFeedPanel();
                    }
                    if (window.initSensOverlapReport) {
                        window.initSensOverlapReport();
                    }
                    setTimeout(() => {
                        if (window.renderUsdZar12mChart) {
                            window.renderUsdZar12mChart();
                        }
                    }, 50);
                } else if (targetTab === "registry") {
                    explorerPanel.classList.remove("hide");
                    const splitGrid = document.querySelector(".dashboard-split-grid");
                    if (splitGrid) splitGrid.classList.remove("show-explorer");
                    if (btnToggleExplorer) btnToggleExplorer.classList.add("active-btn");

                    hideAllWorkspacePanels();
                    if (chartAside) chartAside.classList.add("hide");
                    
                    chartModeToggle.classList.add("hide");
                    if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
                    setChartExpanded(false);
                    const dashContainerEl = document.querySelector(".dashboard-main-container");
                    if (dashContainerEl) {
                        dashContainerEl.classList.remove("chart-expanded");
                        dashContainerEl.classList.add("full-width-mode");
                    }
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
            });
        }

        // Sidebar Collapse Toggle & Responsive Off-Canvas Drawer Listener
        const collapseBtn = document.getElementById("btn-sidebar-collapse");
        const sidebarEl = document.getElementById("app-sidebar");
        const mobileMenuBtn = document.getElementById("btn-mobile-menu");
        const drawerBackdrop = document.getElementById("sidebar-drawer-backdrop");
        const isCompactViewport = () => window.matchMedia && window.matchMedia("(max-width: 992px)").matches;

        const setMobileDrawerOpen = (open) => {
            if (!sidebarEl) return;
            sidebarEl.classList.toggle("drawer-open", Boolean(open));
            if (drawerBackdrop) drawerBackdrop.classList.toggle("open", Boolean(open));
            if (mobileMenuBtn) mobileMenuBtn.setAttribute("aria-expanded", open ? "true" : "false");
            document.body.classList.toggle("sidebar-drawer-locked", Boolean(open));
        };

        if (mobileMenuBtn && sidebarEl) {
            mobileMenuBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                setMobileDrawerOpen(!sidebarEl.classList.contains("drawer-open"));
            });
        }
        if (drawerBackdrop) {
            drawerBackdrop.addEventListener("click", () => setMobileDrawerOpen(false));
        }
        document.addEventListener("keydown", (e) => {
            if (e.key === "Escape" && sidebarEl && sidebarEl.classList.contains("drawer-open")) {
                setMobileDrawerOpen(false);
            }
        });
        if (sidebarEl) {
            sidebarEl.addEventListener("click", (e) => {
                if (isCompactViewport() && e.target.closest(".nav-tab")) {
                    setMobileDrawerOpen(false);
                }
            });
            window.addEventListener("resize", () => {
                if (!isCompactViewport() && sidebarEl.classList.contains("drawer-open")) {
                    setMobileDrawerOpen(false);
                }
            });
        }

        if (collapseBtn && sidebarEl) {
            collapseBtn.addEventListener("click", () => {
                if (isCompactViewport()) {
                    setMobileDrawerOpen(false);
                    return;
                }
                sidebarEl.classList.toggle("collapsed");
                const isCollapsed = sidebarEl.classList.contains("collapsed");
                localStorage.setItem("jse_sidebar_collapsed", isCollapsed ? "true" : "false");
                const icon = collapseBtn.querySelector("i");
                if (icon) {
                    icon.setAttribute("data-lucide", isCollapsed ? "panel-left-open" : "panel-left-close");
                    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                }
                setTimeout(() => {
                    if (typeof chartInstance !== "undefined" && chartInstance) chartInstance.resize();
                }, 300);
            });

            if (!isCompactViewport() && localStorage.getItem("jse_sidebar_collapsed") === "true") {
                sidebarEl.classList.add("collapsed");
                const icon = collapseBtn.querySelector("i");
                if (icon) icon.setAttribute("data-lucide", "panel-left-open");
            }
        }

        // Toggle JSE Directory Sidebar / Tab click listener
        if (btnToggleExplorer) {
            btnToggleExplorer.addEventListener("click", () => {
                const regTab = appMainNav ? appMainNav.querySelector(`.nav-tab[data-tab="registry"]`) : null;
                if (regTab) {
                    regTab.click();
                } else {
                    gotoEtfRegistry();
                }
            });
        }

        // Explorer filters inputs
        if (searchInput) {
            searchInput.addEventListener("input", () => {
                renderEtfCards();
                const clearBtn = document.getElementById("search-clear-btn");
                if (clearBtn) clearBtn.classList.toggle("hide", searchInput.value === "");
            });
        }
        const searchClearBtn = document.getElementById("search-clear-btn");
        if (searchClearBtn) {
            searchClearBtn.addEventListener("click", () => {
                if (searchInput) { searchInput.value = ""; searchInput.focus(); }
                searchClearBtn.classList.add("hide");
                renderEtfCards();
            });
        }
        if (riskSelect) riskSelect.addEventListener("change", renderEtfCards);
        if (issuerSelect) issuerSelect.addEventListener("change", renderEtfCards);
        if (sortSelect) sortSelect.addEventListener("change", renderEtfCards);

        // Bind table header clicks for sorting
        const headers = document.querySelectorAll(".etf-registry-table thead th[data-sort-key]");
        
        function updateHeaderSortingIndicators(activeKey, activeVal) {
            headers.forEach(th => {
                const indicator = th.querySelector(".sort-indicator");
                if (indicator) {
                    if (th.dataset.sortKey === activeKey) {
                        const isAsc = activeVal.endsWith("-asc");
                        indicator.textContent = isAsc ? " ▲" : " ▼";
                        indicator.style.opacity = "1";
                        indicator.style.color = "var(--accent)";
                    } else {
                        indicator.textContent = " ↕";
                        indicator.style.opacity = "0.3";
                        indicator.style.color = "inherit";
                    }
                }
            });
        }

        headers.forEach(th => {
            th.style.cursor = "pointer";
            th.addEventListener("click", () => {
                const key = th.dataset.sortKey;
                const currentVal = sortSelect ? sortSelect.value : "ticker-asc";
                let newVal = "";
                
                // Toggle sorting direction or set default direction
                if (key === "ticker") {
                    newVal = currentVal === "ticker-asc" ? "ticker-desc" : "ticker-asc";
                } else if (key === "volume") {
                    newVal = currentVal === "volume-desc" ? "volume-asc" : "volume-desc";
                } else if (key === "ter") {
                    newVal = currentVal === "ter-asc" ? "ter-desc" : "ter-asc";
                } else if (key === "yield") {
                    newVal = currentVal === "yield-desc" ? "yield-asc" : "yield-desc";
                } else if (key === "r30") {
                    newVal = currentVal === "r30-desc" ? "r30-asc" : "r30-desc";
                } else if (key === "r90") {
                    newVal = currentVal === "r90-desc" ? "r90-asc" : "r90-desc";
                } else if (key === "r180") {
                    newVal = currentVal === "r180-desc" ? "r180-asc" : "r180-desc";
                } else if (key === "rYtd") {
                    newVal = currentVal === "rYtd-desc" ? "rYtd-asc" : "rYtd-desc";
                } else if (key === "r250") {
                    newVal = currentVal === "r250-desc" ? "r250-asc" : "r250-desc";
                }
                
                if (sortSelect) sortSelect.value = newVal;
                // Dispatch event to trigger renderEtfCards and sort indicators
                if (sortSelect) sortSelect.dispatchEvent(new Event("change"));
            });
        });

        // Whenever sortSelect changes, update indicators as well
        if (sortSelect) sortSelect.addEventListener("change", () => {
            const val = sortSelect.value;
            const dashIndex = val.lastIndexOf("-");
            if (dashIndex !== -1) {
                const key = val.substring(0, dashIndex);
                updateHeaderSortingIndicators(key, val);
            }
        });

        // Backtester quickstart banner dismiss
        const qsBanner = document.getElementById("backtest-quickstart-banner");
        const qsDismissBtn = document.getElementById("backtest-qs-dismiss");
        if (qsBanner) {
            // Hide if previously dismissed
            if (localStorage.getItem("bt_qs_dismissed") === "1") {
                qsBanner.classList.add("hide");
            }
            if (qsDismissBtn) {
                qsDismissBtn.addEventListener("click", () => {
                    qsBanner.style.transition = "opacity 0.3s ease, transform 0.3s ease";
                    qsBanner.style.opacity = "0";
                    qsBanner.style.transform = "translateY(-8px)";
                    setTimeout(() => qsBanner.classList.add("hide"), 320);
                    localStorage.setItem("bt_qs_dismissed", "1");
                });
            }
        }

        // Class Chips click handlers
        if (classChips) classChips.addEventListener("click", (e) => {
            const chip = e.target.closest(".chip");
            if (!chip) return;

            classChips.querySelectorAll(".chip").forEach(c => c.classList.remove("active"));
            chip.classList.add("active");
            if (typeof window.setActiveClassFilter === "function") {
                window.setActiveClassFilter(chip.dataset.class);
            }

            renderEtfCards();
        });

        // Rebalance Checkbox change listener
        if (rebalanceCheckbox) {
            rebalanceCheckbox.addEventListener("change", () => {
                if (window.chartMode === "backtest") {
                    if (window.activePortfolioId === "custom") {
                        backtestCustomPortfolio();
                    } else {
                        backtestPortfolio(activePortfolioId);
                    }
                }
            });
        }

        // Timeframe selector
        if (timeframeContainer) timeframeContainer.addEventListener("click", (e) => {
            const btn = e.target.closest(".time-btn");
            if (!btn) return;

            timeframeContainer.querySelectorAll(".time-btn").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            window.timeframeDays = parseInt(btn.dataset.days);

            // Re-render whichever chart mode is active
            if (window.chartMode === "comparison") {
                drawComparisonChart();
            } else if (window.chartMode === "backtest") {
                if (window.activePortfolioId === "custom") {
                    backtestCustomPortfolio();
                } else {
                    backtestPortfolio(activePortfolioId);
                }
            }
        });

        // Clear selection button
        if (clearChartBtn) clearChartBtn.addEventListener("click", drawDefaultChart);

        // Portfolio Tabs switching
        if (portfolioTabs) portfolioTabs.addEventListener("click", (e) => {
            const tab = e.target.closest(".portfolio-tab");
            if (!tab) return;

            const pId = tab.dataset.portfolio;
            if (!pId) return;

            portfolioTabs.querySelectorAll(".portfolio-tab").forEach(t => t.classList.remove("active"));
            tab.classList.add("active");
            window.activePortfolioId = pId;
            if (window.state) window.state.activePortfolioId = pId;

            // Reset chart mode visual toggles to Backtest Returns Curve by default
            if (btnModeBacktest) btnModeBacktest.classList.add("active");
            if (btnModeFrontier) btnModeFrontier.classList.remove("active");

            const aiArchitectCard = document.getElementById("ai-architect-card");
            const portfolioDetailsCard = document.getElementById("portfolio-details-card");
            const customBuilderCard = document.getElementById("custom-builder-card");

            if (pId === "custom") {
                if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");
                if (customBuilderCard) customBuilderCard.classList.remove("hide");
                if (aiArchitectCard) aiArchitectCard.classList.add("hide");

                if (window.populateBuilderPresetSelect) window.populateBuilderPresetSelect();

                // Set default custom chart backtest if balanced
                recalculateCustomPortfolio();

                // If custom builder already balanced, auto plot
                if (parseInt(customAllocatedVal.textContent) === 100) {
                    backtestCustomPortfolio();
                } else {
                    drawDefaultChart();
                }

                if (window.generateAiPortfolioRationale) {
                    window.generateAiPortfolioRationale();
                }
            } else if (pId === "ai") {
                // AI Portfolio Architect — show prompt card, hide others & details card
                if (customBuilderCard) customBuilderCard.classList.add("hide");
                if (aiArchitectCard) aiArchitectCard.classList.remove("hide");
                if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");
                
                const creationForm = document.getElementById("ai-architect-creation-form");
                if (creationForm) creationForm.classList.remove("hide");

                // Check if we already have a generated AI portfolio — if so, show summary inside architect card
                const existingAiPortfolio = (window.portfolios || []).find(p => p.id === "ai" && p.aiGenerated);
                if (existingAiPortfolio) {
                    if (window.renderAiPortfolioSummary) window.renderAiPortfolioSummary(existingAiPortfolio);
                } else {
                    showChartOverlay(
                        "AI Portfolio Architect",
                        "Describe your investment goals below and click \"Generate Portfolio\" to create a custom AI-optimized JSE ETF strategy."
                    );
                }

                // Auto-check rebalancing for the AI Portfolio
                if (rebalanceCheckbox) rebalanceCheckbox.checked = true;

            } else {
                if (customBuilderCard) customBuilderCard.classList.add("hide");
                if (aiArchitectCard) aiArchitectCard.classList.add("hide");
                if (portfolioDetailsCard) portfolioDetailsCard.classList.remove("hide");

                renderPortfolioPanel(pId);

                // Auto trigger backtest for selected standard portfolio
                backtestPortfolio(pId);

                // Auto trigger AI holdings analysis for predefined portfolios!
                triggerAiHoldingsAnalysis("portfolio");

                if (window.generateAiPortfolioRationale) {
                    window.generateAiPortfolioRationale();
                }
            }

            // Sync SENS Feed if currently active
            if (sensFeedPanel && !sensFeedPanel.classList.contains("hide")) {
                if (window.renderSensFeedPanel) {
                    window.renderSensFeedPanel();
                }
            }
        });

        // Add interactive click behavior to Quick User Guide steps
        const helpStep1 = document.getElementById("help-step-1");
        const helpStep2 = document.getElementById("help-step-2");
        const helpStep3 = document.getElementById("help-step-3");

        if (helpStep1) {
            helpStep1.addEventListener("click", () => {
                const regNav = document.querySelector('.nav-tab[data-tab="registry"]');
                if (regNav) regNav.click();
            });
        }
        if (helpStep2) {
            helpStep2.addEventListener("click", () => {
                const backtestNav = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (backtestNav) backtestNav.click();
                const aggTab = document.querySelector('.portfolio-tab[data-portfolio="aggressive"]');
                if (aggTab) aggTab.click();
            });
        }
        if (helpStep3) {
            helpStep3.addEventListener("click", () => {
                const backtestNav = document.querySelector('.nav-tab[data-tab="backtester"]');
                if (backtestNav) backtestNav.click();
                const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                if (customTab) customTab.click();
            });
        }

        // Backtest standard predefined portfolio click
        if (backtestPortfolioBtn) {
            backtestPortfolioBtn.addEventListener("click", async () => {
                // Button click feedback animation
                backtestPortfolioBtn.classList.add("btn-action-success");
                const originalHtml = backtestPortfolioBtn.innerHTML;
                backtestPortfolioBtn.innerHTML = `<i data-lucide="check" style="width:14px;height:14px;"></i> Backtesting Portfolio...`;
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                setTimeout(() => {
                    backtestPortfolioBtn.classList.remove("btn-action-success");
                    backtestPortfolioBtn.innerHTML = originalHtml;
                    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                }, 1600);

                const currentPortfolioId = window.activePortfolioId || "aggressive";
                if (typeof window.backtestPortfolio === "function") {
                    await window.backtestPortfolio(currentPortfolioId);
                }

                // Scroll to performance section or backtest chart
                const perfSection = document.getElementById("portfolio-perf-section") || document.getElementById("builder-perf-section") || document.getElementById("backtest-chart-container");
                if (perfSection) {
                    perfSection.scrollIntoView({ behavior: "smooth", block: "start" });
                }
            });
        }

        // Load predefined portfolio weights click
        const loadPortfolioWeightsBtn = document.getElementById("load-portfolio-weights-btn");
        if (loadPortfolioWeightsBtn) {
            loadPortfolioWeightsBtn.addEventListener("click", () => {
                const portfolio = (window.portfolios || []).find(p => p.id === window.activePortfolioId);
                if (!portfolio || !portfolio.allocations) return;

                // Copy allocations
                const newAllocations = { ...portfolio.allocations };
                window.customAllocations = newAllocations;
                saveCustomAllocations();

                // Switch portfolio tab view to custom
                const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                if (customTab) {
                    portfolioTabs.querySelectorAll(".portfolio-tab").forEach(t => t.classList.remove("active"));
                    customTab.classList.add("active");
                    window.activePortfolioId = "custom";
                    
                    // Show Custom Builder UI and hide standard portfolio details card
                    portfolioDetailsCard.classList.add("hide");
                    customBuilderCard.classList.remove("hide");

                    if (window.populateBuilderPresetSelect) window.populateBuilderPresetSelect();
                    if (window.handlePresetSelection) window.handlePresetSelection(portfolio.id);

                    // Render panel details
                    renderPortfolioPanel("custom");
                }

                // Trigger custom backtest
                backtestCustomPortfolio();

                alert(`Successfully loaded ${portfolio.name} weights into the Custom Builder portfolio! Feel free to modify the allocations.`);
            });

            // Auto-inject "Analyse Portfolio" button into Standard Portfolio view
            if (!document.getElementById("btn-analyse-portfolio-standard")) {
                const analyseStdBtn = document.createElement("button");
                analyseStdBtn.id = "btn-analyse-portfolio-standard";
                analyseStdBtn.className = "action-btn";
                analyseStdBtn.style.cssText = "margin-top: 8px; background: linear-gradient(135deg, rgba(0, 242, 254, 0.2), rgba(168, 85, 247, 0.2)); border: 1px solid var(--accent); color: #fff; display: flex; align-items: center; justify-content: center; gap: 8px; font-weight: 800; cursor: pointer; box-shadow: 0 0 12px rgba(0, 242, 254, 0.25);";
                analyseStdBtn.innerHTML = `<i data-lucide="sparkles" style="width: 14px; height: 14px; color: var(--accent);"></i> Analyse Portfolio (One-Click)`;
                analyseStdBtn.addEventListener("click", () => {
                    const portfolio = (window.portfolios || []).find(p => p.id === window.activePortfolioId);
                    if (window.openOneClickAnalysisModal) {
                        window.openOneClickAnalysisModal(portfolio ? portfolio.allocations : null);
                    }
                });
                loadPortfolioWeightsBtn.parentNode.insertBefore(analyseStdBtn, loadPortfolioWeightsBtn.nextSibling);
                if (window.lucide) window.lucide.createIcons();
            }
        }

        // Auto-inject "Analyse Portfolio" and "Rebalance" buttons into Custom Builder view
        const saveCloudBtn = document.getElementById("btn-builder-save-cloud");
        if (saveCloudBtn && !document.getElementById("btn-builder-oneclick-analyse")) {
            const builderAnalyseBtn = document.createElement("button");
            builderAnalyseBtn.id = "btn-builder-oneclick-analyse";
            builderAnalyseBtn.className = "action-btn";
            builderAnalyseBtn.style.cssText = "background: linear-gradient(135deg, rgba(0, 242, 254, 0.2), rgba(168, 85, 247, 0.2)); border: 1px solid var(--accent); color: #fff; font-size: 11px; font-weight: 800; padding: 7px 12px; border-radius: var(--radius-sm); cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 0 12px rgba(0, 242, 254, 0.25);";
            builderAnalyseBtn.innerHTML = `<i data-lucide="sparkles" style="width: 13px; height: 13px; color: var(--accent);"></i> Analyse Portfolio`;
            builderAnalyseBtn.addEventListener("click", () => {
                if (window.openOneClickAnalysisModal) {
                    window.openOneClickAnalysisModal(window.customAllocations || state?.customAllocations);
                }
            });
            saveCloudBtn.parentNode.insertBefore(builderAnalyseBtn, saveCloudBtn);

            const builderRebalanceBtn = document.createElement("button");
            builderRebalanceBtn.id = "btn-builder-rebalance";
            builderRebalanceBtn.className = "action-btn";
            builderRebalanceBtn.style.cssText = "background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); color: #10b981; font-size: 11px; font-weight: 700; padding: 7px 12px; border-radius: var(--radius-sm); cursor: pointer; display: flex; align-items: center; gap: 6px;";
            builderRebalanceBtn.innerHTML = `<i data-lucide="git-branch" style="width: 13px; height: 13px; color: #10b981;"></i> Rebalance`;
            builderRebalanceBtn.addEventListener("click", () => {
                if (window.openRebalancingModal) {
                    window.openRebalancingModal(window.customAllocations || state?.customAllocations);
                }
            });
            saveCloudBtn.parentNode.insertBefore(builderRebalanceBtn, saveCloudBtn);
            if (window.lucide) window.lucide.createIcons();
        }

        // Add ETF Custom Portfolio trigger
        addEtfBtn.addEventListener("click", addEtfToCustomPortfolio);

        // Optimize custom weights click listener
        optimizeCustomWeightsBtn.addEventListener("click", () => {
            if (typeof optimizeCustomWeights === 'function') {
                optimizeCustomWeights(true);
            } else if (window.optimizeCustomWeights) {
                window.optimizeCustomWeights(true);
            }
        });

        // Paste custom weights click listener
        const pasteCustomWeightsBtn = document.getElementById("paste-custom-weights-btn");
        if (pasteCustomWeightsBtn) {
            pasteCustomWeightsBtn.addEventListener("click", pasteCopiedWeightsIntoBuilder);
        }

        // Backtest custom portfolio click
        backtestCustomBtn.addEventListener("click", backtestCustomPortfolio);

        // ─── AI Portfolio Architect: event listeners ───

        // Save API key to localStorage whenever user types it in AI Architect panel
        const aiArchitectKeyInput = document.getElementById("ai-architect-gemini-key");
        if (aiArchitectKeyInput) {
            aiArchitectKeyInput.addEventListener("input", () => {
                const val = aiArchitectKeyInput.value.trim();
                if (val.length > 10) {
                    localStorage.setItem("gemini_api_key", val);
                    // Also sync with other key inputs
                    const pKey = document.getElementById("portfolio-gemini-key");
                    const bKey = document.getElementById("builder-gemini-key");
                    if (pKey) pKey.value = val;
                    if (bKey) bKey.value = val;
                }
            });
        }

        // Prompt chips: clicking a chip populates the textarea
        const aiPromptChipsContainer = document.getElementById("ai-prompt-chips");
        if (aiPromptChipsContainer) {
            aiPromptChipsContainer.addEventListener("click", (e) => {
                const chip = e.target.closest(".ai-prompt-chip");
                if (!chip) return;
                const promptTextarea = document.getElementById("ai-architect-prompt");
                if (promptTextarea) {
                    promptTextarea.value = chip.dataset.prompt || "";
                    promptTextarea.focus();
                    // Highlight active chip
                    aiPromptChipsContainer.querySelectorAll(".ai-prompt-chip").forEach(c => c.style.background = "");
                    chip.style.background = "rgba(168,85,247,0.25)";
                    chip.style.borderColor = "rgba(168,85,247,0.6)";
                    chip.style.color = "#c084fc";
                }
            });
        }

        // Sub-Navigation Mode Toggle between Creation Process & Created Portfolio Analytics
        const navCreationBtn = document.getElementById("ai-nav-creation-btn");
        const navResultsBtn = document.getElementById("ai-nav-results-btn");
        const navBothBtn = document.getElementById("ai-nav-both-btn");
        const creationForm = document.getElementById("ai-architect-creation-form");
        const portfolioDetailsCard = document.getElementById("portfolio-details-card");

        // AI Architect tab initialization
        window.setAiArchitectMode = function() {
            const aiArchitectCard = document.getElementById("ai-architect-card");
            if (aiArchitectCard) aiArchitectCard.classList.remove("hide");
            const portfolioDetailsCard = document.getElementById("portfolio-details-card");
            if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");
        };

        // Generate Portfolio button
        const aiGenerateBtn = document.getElementById("ai-architect-generate-btn");
        if (aiGenerateBtn) {
            aiGenerateBtn.addEventListener("click", async () => {
                const promptTextarea = document.getElementById("ai-architect-prompt");
                const keyInput = document.getElementById("ai-architect-gemini-key");
                const errorEl = document.getElementById("ai-architect-error");
                const loadingOverlay = document.getElementById("ai-architect-loading-overlay");
                const loadingStep = document.getElementById("ai-architect-loading-step");
                const loadingProg = document.getElementById("ai-architect-progress");
                const loadingProgPct = document.getElementById("ai-architect-progress-pct");
                const aiArchitectCard = document.getElementById("ai-architect-card");
                const rederiveCheckbox = document.getElementById("ai-architect-rederive");
                const rederiveLabel = document.getElementById("ai-architect-rederive-label");

                const prompt = promptTextarea ? promptTextarea.value.trim() : "";
                const apiKey = keyInput ? keyInput.value.trim() : (localStorage.getItem("gemini_api_key") || "");

                // Clear error
                if (errorEl) { errorEl.textContent = ""; errorEl.classList.add("hide"); }

                // Basic validation
                if (!prompt || prompt.length < 10) {
                    if (errorEl) {
                        errorEl.textContent = "⚠ Please describe your investment goals in more detail before generating.";
                        errorEl.classList.remove("hide");
                    }
                    if (promptTextarea) promptTextarea.focus();
                    return;
                }
                if (!apiKey || apiKey.length < 10) {
                    if (errorEl) {
                        errorEl.textContent = "⚠ A Gemini API key is required. Enter your key above.";
                        errorEl.classList.remove("hide");
                    }
                    if (keyInput) keyInput.focus();
                    return;
                }

                // If Re-derive is checked, clear the cached weights for this prompt
                if (rederiveCheckbox && rederiveCheckbox.checked && window.clearMandateWeightsCache) {
                    window.clearMandateWeightsCache(prompt);
                    rederiveCheckbox.checked = false;
                }

                // Show loading overlay & lock page scroll
                if (loadingOverlay) loadingOverlay.classList.remove("hide");
                document.body.style.overflow = "hidden";
                if (loadingProg) loadingProg.style.width = "0%";
                if (loadingProgPct) loadingProgPct.textContent = "0%";
                aiGenerateBtn.disabled = true;
                aiGenerateBtn.style.opacity = "0.6";
                aiGenerateBtn.style.cursor = "not-allowed";

                const onProgress = (step, pct) => {
                    if (loadingStep) loadingStep.textContent = step;
                    if (loadingProg) loadingProg.style.width = `${pct}%`;
                    if (loadingProgPct) loadingProgPct.textContent = `${Math.round(pct)}%`;
                };

                try {
                    const portfolio = await window.generateAiDescribedPortfolio(prompt, apiKey, onProgress);

                    // Success — hide loading overlay
                    if (loadingOverlay) loadingOverlay.classList.add("hide");

                    // Keep standard portfolio details card hidden (AI Architect uses lean summary card)
                    const portfolioDetailsCard = document.getElementById("portfolio-details-card");
                    if (portfolioDetailsCard) portfolioDetailsCard.classList.add("hide");

                    // Show the Re-derive toggle now that weights are cached
                    if (rederiveLabel) rederiveLabel.style.display = "flex";

                    // Auto-run backtest
                    backtestPortfolio("ai");

                    // Switch view to Created Portfolio Analytics mode
                    if (typeof setAiArchitectMode === "function") setAiArchitectMode("results");

                    // Trigger AI holdings analysis
                    triggerAiHoldingsAnalysis("portfolio");

                    // Make sure rebalance is checked
                    if (rebalanceCheckbox) rebalanceCheckbox.checked = true;

                    // Move AI Portfolio Card to top of viewport
                    setTimeout(() => {
                        const aiCardEl = document.getElementById("ai-architect-card");
                        if (aiCardEl) {
                            aiCardEl.scrollIntoView({ behavior: "smooth", block: "start" });
                        }
                    }, 100);

                } catch (err) {
                    // Hide loading overlay
                    if (loadingOverlay) loadingOverlay.classList.add("hide");

                    // Show error message
                    if (errorEl) {
                        errorEl.textContent = `❌ ${err.message}`;
                        errorEl.classList.remove("hide");
                    }
                    console.error("[ai-architect] Generation failed:", err);
                } finally {
                    document.body.style.overflow = "";
                    if (loadingOverlay) loadingOverlay.classList.add("hide");
                    aiGenerateBtn.disabled = false;
                    aiGenerateBtn.style.opacity = "1";
                    aiGenerateBtn.style.cursor = "pointer";
                    if (loadingProg) loadingProg.style.width = "0%";
                    if (loadingProgPct) loadingProgPct.textContent = "0%";
                }
            });
        }



        // Chart Mode buttons click listeners
        btnModeBacktest.addEventListener("click", () => {
            if (window.selectedEtfs) window.selectedEtfs = [];
            if (window.updateComparisonChips) window.updateComparisonChips();
            btnModeBacktest.classList.add("active");
            btnModeFrontier.classList.remove("active");
            if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.remove("hide");
            if (window.activePortfolioId === "custom") {
                backtestCustomPortfolio();
            } else {
                backtestPortfolio(activePortfolioId);
            }
        });

        btnModeFrontier.addEventListener("click", () => {
            if (window.selectedEtfs) window.selectedEtfs = [];
            if (window.updateComparisonChips) window.updateComparisonChips();
            btnModeFrontier.classList.add("active");
            btnModeBacktest.classList.remove("active");
            if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");

            const activeId = window.activePortfolioId || "custom";

            const runMptForPortfolio = (portObj) => {
                if (portObj && portObj.frontierPoints && portObj.frontierPoints.length > 0) {
                    drawEfficientFrontier(portObj.frontierPoints, portObj.optimalPoint, portObj.currentPoint || window.customCurrentPoint, portObj.minVolPoint);
                    return;
                }

                // Extract allocations for this portfolio
                let allocs = {};
                if (portObj && portObj.allocations) {
                    allocs = { ...portObj.allocations };
                } else if (portObj && portObj.weights) {
                    if (Array.isArray(portObj.weights)) {
                        portObj.weights.forEach(w => {
                            if (w && w.ticker) allocs[w.ticker] = Math.round((w.weight || w.pct || 0) * 100);
                        });
                    }
                } else if (window.customAllocations) {
                    allocs = { ...window.customAllocations };
                }

                const tickers = Object.keys(allocs);
                if (tickers.length >= 2) {
                    showChartOverlay("Compiling MPT Frontier", "Solving daily covariance matrices and simulating 3,000 Markowitz frontier boundary points...");
                    setTimeout(() => {
                        const savedCustom = { ...window.customAllocations };
                        window.customAllocations = allocs;
                        if (window.optimizeCustomWeights) window.optimizeCustomWeights(false);
                        window.customAllocations = savedCustom;

                        if (portObj) {
                            portObj.frontierPoints = window.customFrontierPoints;
                            portObj.optimalPoint = window.customOptimalPoint;
                            portObj.minVolPoint = window.customMinVolPoint;
                            portObj.currentPoint = window.customCurrentPoint;
                        }

                        const targetPoint = (portObj && portObj.currentPoint) ? portObj.currentPoint : window.customCurrentPoint;

                        if (window.customFrontierPoints && window.customFrontierPoints.length > 0) {
                            drawEfficientFrontier(window.customFrontierPoints, window.customOptimalPoint, targetPoint, window.customMinVolPoint);
                        }
                    }, 50);
                } else {
                    showChartOverlay("Portfolio Frontier Requires 2+ Assets", "Add at least 2 assets to your portfolio to compute the Markowitz Efficient Frontier scatter plot.");
                }
            };

            if (activeId === "ai") {
                const aiPortfolio = (window.portfolios || portfolios || []).find(p => p.id === "ai") || window.activeAiPortfolio;
                runMptForPortfolio(aiPortfolio);
            } else if (activeId === "custom") {
                runMptForPortfolio(null);
            } else {
                const port = (window.portfolios || portfolios || []).find(p => p.id === activeId);
                runMptForPortfolio(port);
            }
        });

        // Rebalance Checkbox change listener
        if (rebalanceCheckbox) {
            rebalanceCheckbox.addEventListener("change", () => {
                if (window.chartMode === "backtest") {
                    if (window.activePortfolioId === "custom") {
                        backtestCustomPortfolio();
                    } else {
                        backtestPortfolio(activePortfolioId);
                    }
                }
            });
        }

        // Log Scale Checkbox change listener
        const logScaleCheckbox = document.getElementById("log-scale-checkbox");
        if (logScaleCheckbox) {
            logScaleCheckbox.addEventListener("change", () => {
                if (window.chartMode === "backtest") {
                    if (window.activePortfolioId === "custom") {
                        backtestCustomPortfolio();
                    } else {
                        backtestPortfolio(activePortfolioId);
                    }
                }
            });
        }

        // Custom Portfolio Builder Issuer Filter trigger
        const builderIssuerFilter = document.getElementById("builder-issuer-filter");
        builderIssuerFilter.addEventListener("change", populateBuilderSelectOptions);




        // Download Daily & Monthly Historical price logs
        const downloadDailyBtn = document.getElementById("download-daily-btn");
        if (downloadDailyBtn) {
            downloadDailyBtn.addEventListener("click", () => {
                downloadHistoricalData("daily");
            });
        }

        const downloadMonthlyBtn = document.getElementById("download-monthly-btn");
        if (downloadMonthlyBtn) {
            downloadMonthlyBtn.addEventListener("click", () => {
                downloadHistoricalData("monthly");
            });
        }

        // Bind AI Analyst Click Listeners
        const portfolioAiBtn = document.getElementById("portfolio-ai-btn");
        if (portfolioAiBtn) {
            portfolioAiBtn.addEventListener("click", () => triggerAiHoldingsAnalysis("portfolio"));
        }

        const builderAiBtn = document.getElementById("builder-ai-btn");
        if (builderAiBtn) {
            builderAiBtn.addEventListener("click", () => triggerAiHoldingsAnalysis("builder"));
        }

        const portfolioAiDownloadBtn = document.getElementById("portfolio-ai-download-btn");
        if (portfolioAiDownloadBtn) {
            portfolioAiDownloadBtn.addEventListener("click", () => downloadAiReport("portfolio"));
        }

        const builderAiDownloadBtn = document.getElementById("builder-ai-download-btn");
        if (builderAiDownloadBtn) {
            builderAiDownloadBtn.addEventListener("click", () => downloadAiReport("builder"));
        }

        const portfolioKeyInput = document.getElementById("portfolio-gemini-key");
        const builderKeyInput = document.getElementById("builder-gemini-key");

        async function handleGeminiKeyChange(value) {
            window.handleGeminiKeyChange = handleGeminiKeyChange;
            localStorage.setItem("gemini_api_key", value);

            const pKey = document.getElementById("portfolio-gemini-key");
            if (pKey && pKey.value !== value) pKey.value = value;

            const bKey = document.getElementById("builder-gemini-key");
            if (bKey && bKey.value !== value) bKey.value = value;

            const rKey = document.getElementById("registry-gemini-key");
            if (rKey && rKey.value !== value) rKey.value = value;

            const sensKey = document.getElementById("sens-gemini-key");
            if (sensKey && sensKey.value !== value) sensKey.value = value;

            const sensFeedKey = document.getElementById("sens-feed-gemini-key");
            if (sensFeedKey && sensFeedKey.value !== value) sensFeedKey.value = value;

            const ratingKey = document.getElementById("issuer-rating-gemini-key");
            if (ratingKey && ratingKey.value !== value) ratingKey.value = value;

            const optKey = document.getElementById("optimizer-gemini-key");
            if (optKey && optKey.value !== value) optKey.value = value;

            console.log("[app] Gemini key updated, re-compiling predefined portfolios...");
            try {
                await compileDynamicPredefinedPortfolios();
                await computeAiPortfolioData();
                if (window.state && window.state.activePortfolioId) {
                    await renderPortfolioPanel(window.state.activePortfolioId);
                }
                console.log("[app] Predefined portfolios re-compiled successfully.");
            } catch (e) {
                console.error("[app] Failed to re-compile predefined portfolios:", e);
            }
        }
        window.handleGeminiKeyChange = handleGeminiKeyChange;
        
        if (portfolioKeyInput) {
            portfolioKeyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                handleGeminiKeyChange(value);
            });
        }
        
        if (builderKeyInput) {
            builderKeyInput.addEventListener("input", (e) => {
                const value = e.target.value.trim();
                handleGeminiKeyChange(value);
            });
        }

        // Markowitz Optimizer Event Listeners
        const optRunBtn = document.getElementById("opt-run-btn");
        if (optRunBtn) {
            optRunBtn.addEventListener("click", runMarkowitzOptimization);
        }

        const optMsLoadBtn = document.getElementById("opt-ms-load-btn");
        if (optMsLoadBtn) {
            optMsLoadBtn.addEventListener("click", () => loadOptimizerWeightsIntoBuilder("ms"));
        }

        const optMsCopyBtn = document.getElementById("opt-ms-copy-btn");
        if (optMsCopyBtn) {
            optMsCopyBtn.addEventListener("click", () => copyOptimizerWeights("ms"));
        }

        const optMvLoadBtn = document.getElementById("opt-mv-load-btn");
        if (optMvLoadBtn) {
            optMvLoadBtn.addEventListener("click", () => loadOptimizerWeightsIntoBuilder("mv"));
        }

        const optMvCopyBtn = document.getElementById("opt-mv-copy-btn");
        if (optMvCopyBtn) {
            optMvCopyBtn.addEventListener("click", () => copyOptimizerWeights("mv"));
        }

        const optSbLoadBtn = document.getElementById("opt-sb-load-btn");
        if (optSbLoadBtn) {
            optSbLoadBtn.addEventListener("click", () => loadOptimizerWeightsIntoBuilder("sb"));
        }

        const optSbCopyBtn = document.getElementById("opt-sb-copy-btn");
        if (optSbCopyBtn) {
            optSbCopyBtn.addEventListener("click", () => copyOptimizerWeights("sb"));
        }

        // ─── 1-Click Allocation Portability Handoff Handlers ───
        const btnOptHandoffBuilder = document.getElementById("btn-opt-handoff-builder");
        if (btnOptHandoffBuilder && !btnOptHandoffBuilder._wired) {
            btnOptHandoffBuilder._wired = true;
            btnOptHandoffBuilder.addEventListener("click", () => {
                if (typeof window.sendOptimizerAllocationsTo === "function") {
                    window.sendOptimizerAllocationsTo("builder");
                } else if (typeof loadOptimizerWeightsIntoBuilder === "function") {
                    loadOptimizerWeightsIntoBuilder("ms");
                    window.location.href = "portfolios.html";
                }
            });
        }

        const btnOptHandoffBacktester = document.getElementById("btn-opt-handoff-backtester");
        if (btnOptHandoffBacktester && !btnOptHandoffBacktester._wired) {
            btnOptHandoffBacktester._wired = true;
            btnOptHandoffBacktester.addEventListener("click", () => {
                if (typeof window.sendOptimizerAllocationsTo === "function") {
                    window.sendOptimizerAllocationsTo("backtester");
                } else if (typeof loadOptimizerWeightsIntoBuilder === "function") {
                    loadOptimizerWeightsIntoBuilder("ms");
                    window.location.href = "backtester.html";
                }
            });
        }

        const btnPortfoliosSendMpt = document.getElementById("btn-portfolios-send-mpt");
        if (btnPortfoliosSendMpt && !btnPortfoliosSendMpt._wired) {
            btnPortfoliosSendMpt._wired = true;
            btnPortfoliosSendMpt.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                if (Object.keys(allocs).length === 0) {
                    if (typeof showToast === "function") showToast("Add at least one ETF to optimize in MPT.", "warning");
                    return;
                }
                saveCustomAllocations(allocs);
                window.location.href = "optimizer.html";
            });
        }

        const btnPortfoliosSendBacktest = document.getElementById("btn-portfolios-send-backtest");
        if (btnPortfoliosSendBacktest && !btnPortfoliosSendBacktest._wired) {
            btnPortfoliosSendBacktest._wired = true;
            btnPortfoliosSendBacktest.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                if (Object.keys(allocs).length === 0) {
                    if (typeof showToast === "function") showToast("Add at least one ETF to run in Backtester.", "warning");
                    return;
                }
                saveCustomAllocations(allocs);
                window.location.href = "backtester.html";
            });
        }

        const btnBacktestToBuilder = document.getElementById("btn-backtest-to-builder");
        if (btnBacktestToBuilder && !btnBacktestToBuilder._wired) {
            btnBacktestToBuilder._wired = true;
            btnBacktestToBuilder.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                saveCustomAllocations(allocs);
                window.location.href = "portfolios.html";
            });
        }

        const btnBacktestToOptimizer = document.getElementById("btn-backtest-to-optimizer");
        if (btnBacktestToOptimizer && !btnBacktestToOptimizer._wired) {
            btnBacktestToOptimizer._wired = true;
            btnBacktestToOptimizer.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                saveCustomAllocations(allocs);
                window.location.href = "optimizer.html";
            });
        }

        // Phase 2 Onboarding & Cloud Vault Save buttons
        const btnBuilderSaveCloud = document.getElementById("btn-builder-save-cloud");
        if (btnBuilderSaveCloud) {
            btnBuilderSaveCloud.addEventListener("click", () => {
                if (window.openClaimPortfolioModal) {
                    window.openClaimPortfolioModal({
                        name: "Custom Portfolio Strategy",
                        allocations: state.customAllocations
                    });
                }
            });
        }

        const btnBuilderVersioning = document.getElementById("btn-builder-versioning");
        if (btnBuilderVersioning) {
            btnBuilderVersioning.addEventListener("click", () => {
                if (window.switchTabTo) {
                    window.switchTabTo("institutional");
                    setTimeout(() => {
                        if (window.switchInstitutionalTab) {
                            window.switchInstitutionalTab("versioning");
                        }
                    }, 80);
                } else {
                    window.location.href = "institutional.html#versioning";
                }
            });
        }

        const createAndActivateNewPortfolio = async (defaultPromptName = "My Custom Strategy") => {
            const portName = prompt("Name your new ETF Portfolio:", defaultPromptName);
            if (!portName || !portName.trim()) return;
            const cleanName = portName.trim();
            const pid = "p-" + Date.now();
            const uid = (window.currentUser && window.currentUser.id) ? window.currentUser.id : "guest";
            const newP = {
                id: pid,
                portfolio_id: pid,
                user_id: uid,
                portfolio_name: cleanName,
                name: cleanName,
                description: "Custom JSE ETF Portfolio",
                risk_profile: "Balanced",
                strategy: "custom",
                allocations: {},
                is_default: false,
                created_at: new Date().toISOString()
            };

            if (!Array.isArray(state.userPortfolios)) state.userPortfolios = [];
            state.userPortfolios.push(newP);
            state.guestPortfolioName = cleanName;
            window.customPortfolioName = cleanName;

            try {
                if (typeof localStorage !== "undefined") {
                    localStorage.setItem("jse_etf_user_portfolios", JSON.stringify(state.userPortfolios));
                    if (uid && uid !== "guest") {
                        localStorage.setItem(`local_portfolios_${uid}`, JSON.stringify(state.userPortfolios));
                    }
                }
            } catch (_) {}

            if (!state.isGuest && typeof window.saveUserPortfolio === "function") {
                try { await window.saveUserPortfolio(newP); } catch (_) {}
            }

            if (typeof window.setActiveUserPortfolio === "function") {
                window.setActiveUserPortfolio(pid);
            } else {
                state.activeUserPortfolio = newP;
                state.activePortfolioId = pid;
                saveCustomAllocations({});
            }

            const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
            if (customTab && !customTab.classList.contains("active")) {
                customTab.click();
            }

            const titleEl = document.getElementById("custom-builder-title");
            if (titleEl) titleEl.textContent = cleanName;
            if (typeof window.updatePortfolioSwitcherUI === "function") window.updatePortfolioSwitcherUI();
            if (typeof window.populateBuilderPresetSelect === "function") window.populateBuilderPresetSelect();
            if (typeof window.renderCustomSliders === "function") window.renderCustomSliders();
            recalculateCustomPortfolio();
            if (typeof window.showToast === "function") {
                window.showToast(`Created and activated portfolio "${cleanName}"!`, "success");
            }
        };

        const btnAddSlot = document.getElementById("btn-add-portfolio-slot");
        if (btnAddSlot) {
            btnAddSlot.addEventListener("click", () => {
                createAndActivateNewPortfolio("TFSA Growth Strategy");
            });
        }

        const btnCreateNew = document.getElementById("btn-create-new-portfolio");
        if (btnCreateNew) {
            btnCreateNew.addEventListener("click", () => {
                createAndActivateNewPortfolio("My Custom Strategy");
            });
        }

        const btnAutoBalance = document.getElementById("btn-auto-balance-100");
        if (btnAutoBalance) {
            btnAutoBalance.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const tickers = Object.keys(allocs);
                if (tickers.length === 0) return alert("Add at least one ETF to your portfolio first.");
                const currentSum = Object.values(allocs).reduce((a, b) => a + Number(b || 0), 0);
                let newAlloc = {};
                if (currentSum === 0) {
                    const eqW = Math.floor(100 / tickers.length);
                    tickers.forEach((t, i) => {
                        newAlloc[t] = (i === tickers.length - 1) ? (100 - (eqW * (tickers.length - 1))) : eqW;
                    });
                } else {
                    let runningSum = 0;
                    tickers.forEach((t, i) => {
                        if (i === tickers.length - 1) {
                            newAlloc[t] = Math.max(0, 100 - runningSum);
                        } else {
                            const scaled = Math.round((Number(allocs[t] || 0) / currentSum) * 100);
                            newAlloc[t] = scaled;
                            runningSum += scaled;
                        }
                    });
                }
                saveCustomAllocations(newAlloc);
                if (window.renderCustomSliders) window.renderCustomSliders();
                recalculateCustomPortfolio();
                if (window.backtestCustomPortfolio) window.backtestCustomPortfolio();
            });
        }

        const btnEqualWeight = document.getElementById("btn-equal-weight");
        if (btnEqualWeight) {
            btnEqualWeight.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const tickers = Object.keys(allocs);
                if (tickers.length === 0) return alert("Add at least one ETF to your portfolio first.");
                const eqW = Math.floor(100 / tickers.length);
                const newAlloc = {};
                tickers.forEach((t, i) => {
                    newAlloc[t] = (i === tickers.length - 1) ? (100 - (eqW * (tickers.length - 1))) : eqW;
                });
                saveCustomAllocations(newAlloc);
                if (window.renderCustomSliders) window.renderCustomSliders();
                recalculateCustomPortfolio();
                if (window.backtestCustomPortfolio) window.backtestCustomPortfolio();
            });
        }

        // --- Institutional Workflow Handoffs for Portfolio Builder ---
        const btnBuilderSendOptimizer = document.getElementById("btn-builder-send-optimizer");
        if (btnBuilderSendOptimizer) {
            btnBuilderSendOptimizer.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const activeTickers = Object.keys(allocs).filter(t => (allocs[t] || 0) > 0);
                const candidates = activeTickers.length >= 2 ? activeTickers : (Object.keys(allocs).length >= 2 ? Object.keys(allocs) : ["STX40", "STXWDM", "SYG500", "STXDIV", "GLD"]);
                window.location.href = `optimizer.html?candidates=${encodeURIComponent(candidates.join(","))}`;
            });
        }

        const btnBuilderDoctor = document.getElementById("btn-builder-doctor");
        if (btnBuilderDoctor) {
            btnBuilderDoctor.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const activePort = (state.userPortfolios || []).find(p => p.id === state.activePortfolioId);
                const payload = {
                    allocations: allocs,
                    portfolioId: activePort ? `builder:${activePort.id}` : "builder:active",
                    portfolioName: activePort ? activePort.name : "Custom Builder Portfolio",
                    portfolioSource: "builder",
                    capitalZar: Number(activePort?.initialCapital || activePort?.capital || 250000)
                };
                try {
                    sessionStorage.setItem("jse_portfolio_doctor_handoff", JSON.stringify(payload));
                    sessionStorage.setItem("jse_xray_custom_allocations", JSON.stringify(allocs));
                } catch (_) {}
                if (typeof window.activateTabAndPanel === "function") {
                    window.activateTabAndPanel("xray");
                    setTimeout(() => {
                        const el = document.getElementById("xray-portfolio-doctor-container");
                        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 180);
                } else {
                    window.location.href = "xray.html?focus=doctor";
                }
            });
        }

        const btnBuilderStressLab = document.getElementById("btn-builder-stress-lab");
        if (btnBuilderStressLab) {
            btnBuilderStressLab.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const activePort = (state.userPortfolios || []).find(p => p.id === state.activePortfolioId);
                try {
                    sessionStorage.setItem("jse_stress_lab_handoff", JSON.stringify({
                        allocations: allocs,
                        portfolioName: activePort ? activePort.name : "Custom Builder Portfolio",
                        capitalZar: Number(activePort?.initialCapital || activePort?.capital || 500000)
                    }));
                } catch (_) {}
                if (typeof window.activateTabAndPanel === "function") {
                    window.activateTabAndPanel("backtester");
                    setTimeout(() => {
                        const el = document.getElementById("advanced-stress-lab-container");
                        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 220);
                } else {
                    window.location.href = "backtester.html?focus=stress";
                }
            });
        }

        const btnTrackerDoctor = document.getElementById("btn-tracker-doctor");
        if (btnTrackerDoctor) {
            btnTrackerDoctor.addEventListener("click", () => {
                import("./modules/portfolioDoctor.js").then(mod => {
                    const ports = mod.collectDiagnosablePortfolios();
                    const tracked = ports.find(p => p.source === "tracker") || ports[0];
                    if (tracked) {
                        mod.launchPortfolioDoctorForPortfolio(tracked.allocations, {
                            portfolioId: tracked.id,
                            portfolioName: tracked.name,
                            portfolioSource: tracked.source,
                            capitalZar: tracked.capitalZar
                        });
                    } else if (typeof window.activateTabAndPanel === "function") {
                        window.activateTabAndPanel("xray");
                    } else {
                        window.location.href = "xray.html?focus=doctor";
                    }
                }).catch(() => {
                    window.location.href = "xray.html?focus=doctor";
                });
            });
        }

        const btnBuilderXray = document.getElementById("btn-builder-xray");
        if (btnBuilderXray) {
            btnBuilderXray.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                try {
                    sessionStorage.setItem("jse_xray_custom_allocations", JSON.stringify(allocs));
                } catch(e) {}
                window.location.href = "xray.html";
            });
        }

        const btnBuilderOverlap = document.getElementById("btn-builder-overlap");
        if (btnBuilderOverlap) {
            btnBuilderOverlap.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const activeTickers = Object.keys(allocs).filter(t => (allocs[t] || 0) > 0);
                const candidates = activeTickers.length >= 2 ? activeTickers : Object.keys(allocs);
                if (candidates.length >= 2) {
                    window.location.href = `overlap.html?tickers=${encodeURIComponent(candidates.join(","))}`;
                } else {
                    window.location.href = "overlap.html";
                }
            });
        }

        const btnBuilderTrack = document.getElementById("btn-builder-track");
        if (btnBuilderTrack) {
            btnBuilderTrack.addEventListener("click", () => {
                if (window.switchTabTo) {
                    window.switchTabTo("tracker", "?portfolio=custom");
                } else {
                    window.location.href = "tracker.html?portfolio=custom";
                }
            });
        }

        const btnBuilderExportCsv = document.getElementById("btn-builder-export-csv");
        if (btnBuilderExportCsv) {
            btnBuilderExportCsv.addEventListener("click", () => {
                const allocs = window.customAllocations || state.customAllocations || {};
                const tickers = Object.keys(allocs).filter(t => (allocs[t] || 0) > 0);
                if (tickers.length === 0) {
                    alert("Portfolio has no allocated assets to export. Add ETFs and slide weights first.");
                    return;
                }
                const allEtfs = window.etfs || [];
                const timestamp = new Date().toISOString();
                const totalAlloc = document.getElementById("custom-allocated-val")?.textContent || "100%";
                const terVal = document.getElementById("custom-ter")?.textContent || "--";
                const yieldVal = document.getElementById("custom-yield")?.textContent || "--";
                const retVal = document.getElementById("custom-1y-ret")?.textContent || "--";
                const reg28Val = document.getElementById("custom-reg28-status")?.textContent?.trim() || "--";

                const isOffshore = (etf) => {
                    if (!etf) return false;
                    const ac = (etf.assetClass || "").toLowerCase();
                    const name = (etf.name || "").toLowerCase();
                    const ticker = (etf.ticker || "").toUpperCase();
                    if (ac.includes("global") || ac.includes("international") || ac.includes("world") || ac.includes("us") || ac.includes("offshore")) return true;
                    if (name.includes("world") || name.includes("msci") || name.includes("s&p") || name.includes("500") || name.includes("global") || name.includes("nasdaq") || name.includes("euro") || name.includes("china")) return true;
                    if (["STXWDM", "SYG500", "SYG4IR", "GLD", "STXNDQ", "STXEMG", "ETF500", "NFEMOM", "CSP500"].includes(ticker)) return true;
                    return false;
                };

                const rows = [
                    ["JSE ETF Portfolio Builder - Custom Portfolio Report"],
                    ["Generated", timestamp],
                    ["Total Allocated", totalAlloc],
                    ["Weighted TER", terVal],
                    ["Weighted Dividend Yield", yieldVal],
                    ["Estimated 1Y Return", retVal],
                    ["Regulation 28 Status", reg28Val],
                    [],
                    ["Ticker", "Fund Name", "Asset Class", "Weight (%)", "TER (%)", "Dividend Yield (%)", "1Y Return (%)", "Regulation 28 Classification"]
                ];

                tickers.forEach(t => {
                    const etf = allEtfs.find(e => e.ticker === t) || { name: t, assetClass: "Equity", ter: 0.3, yield: 2.0, r250: 10.0 };
                    const w = allocs[t];
                    const off = isOffshore(etf);
                    const regBucket = off ? "Offshore / Foreign (45% Statutory Limit)" : `Domestic Core (${etf.assetClass || 'Equity'})`;
                    const retStr = etf.r250 !== undefined ? (etf.r250 >= 0 ? "+" : "") + etf.r250.toFixed(1) + "%" : "--";
                    const terStr = etf.ter ? etf.ter.toFixed(2) + "%" : "--";
                    const yldStr = etf.yield ? etf.yield.toFixed(2) + "%" : "--";
                    rows.push([t, etf.name, etf.assetClass || "Equity", w.toString(), terStr, yldStr, retStr, regBucket]);
                });

                const csvContent = "data:text/csv;charset=utf-8," + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
                const encodedUri = encodeURI(csvContent);
                const link = document.createElement("a");
                link.setAttribute("href", encodedUri);
                link.setAttribute("download", `jse_custom_portfolio_${new Date().toISOString().slice(0, 10)}.csv`);
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
            });
        }

        // Call module-specific event listener setups
        if (window.initRegistryEventListeners) window.initRegistryEventListeners();
        if (window.initTrackerEventListeners) window.initTrackerEventListeners();
        if (window.initMptOverlapEventListeners) window.initMptOverlapEventListeners();
        initOnboardingMicroBanner();
        initSharePortfolioModal();
    }

    function initOnboardingMicroBanner() {
        // Quick-start onboarding banner removed per user preference
    }

    
/**
 * Opens and displays the Full 36-ETF Overlap & Correlation Network Report in an in-app viewer modal
 */
export function showOverlapReportModal(e) {
    if (e && e.preventDefault) e.preventDefault();
    let modal = document.getElementById("overlap-report-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "overlap-report-modal";
        modal.className = "auth-modal-overlay";
        modal.style.cssText = "position: fixed; inset: 0; background: rgba(0,0,0,0.85); backdrop-filter: blur(12px); z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 20px; box-sizing: border-box; animation: fadeIn 0.25s ease;";
        modal.innerHTML = `
            <div class="glass-box" style="width: 100%; max-width: 1150px; height: 90vh; max-height: 900px; background: #0b1329; border: 1px solid rgba(168, 85, 247, 0.4); border-radius: 12px; display: flex; flex-direction: column; box-shadow: 0 20px 60px rgba(0,0,0,0.7); overflow: hidden;">
                <!-- Modal Header -->
                <div style="padding: 12px 18px; border-bottom: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; background: rgba(15, 23, 42, 0.95); flex-shrink: 0; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 12px;">
                        <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(168, 85, 247, 0.2); border: 1px solid rgba(168, 85, 247, 0.4); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                            <i data-lucide="file-text" style="color: #c084fc; width: 16px; height: 16px;"></i>
                        </div>
                        <div>
                            <h3 style="margin: 0; font-size: 14px; font-weight: 800; color: #fff; display: flex; align-items: center; gap: 8px;">
                                36-ETF Overlap &amp; Correlation Network Report
                                <span style="font-size: 9.5px; font-weight: 700; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); padding: 1px 6px; border-radius: 10px;">PDF Document</span>
                            </h3>
                            <p style="margin: 1px 0 0 0; font-size: 10.5px; color: var(--text-secondary);">36-fund cross-holdings matrix, graph network clusters, duplicated stock concentration, and pairwise fee redundancy.</p>
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                        <a href="/overlap_report.pdf" download="overlap_report.pdf" class="ai-download-btn" style="text-decoration: none; padding: 5px 11px; background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.3); color: var(--accent); border-radius: 6px; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;">
                            <i data-lucide="download" style="width: 12px; height: 12px;"></i> Download PDF
                        </a>
                        <a href="/overlap_report.pdf" target="_blank" class="ai-download-btn" style="text-decoration: none; padding: 5px 11px; background: linear-gradient(135deg, #a855f7, #7c3aed); border: none; color: #fff; border-radius: 6px; font-size: 10.5px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px; cursor: pointer;">
                            <i data-lucide="external-link" style="width: 12px; height: 12px;"></i> New Tab
                        </a>
                        <button type="button" id="btn-close-overlap-modal" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-muted); border-radius: 6px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s;">
                            <i data-lucide="x" style="width: 14px; height: 14px;"></i>
                        </button>
                    </div>
                </div>
                <!-- Embedded PDF Frame -->
                <div style="flex: 1; width: 100%; height: 100%; position: relative; background: #1e293b;">
                    <iframe src="/overlap_report.pdf" style="width: 100%; height: 100%; border: none; background: #fff;" title="36-ETF Overlap Report"></iframe>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector("#btn-close-overlap-modal").addEventListener("click", () => {
            modal.style.display = "none";
        });
        modal.addEventListener("click", (e) => {
            if (e.target === modal) modal.style.display = "none";
        });
    }

    modal.style.display = "flex";
    if (window.lucide) lucide.createIcons();
}
window.showOverlapReportModal = showOverlapReportModal;

    function initSharePortfolioModal() {
        const modal = document.getElementById("share-portfolio-modal");
        if (!modal) return;

        const btnClose = document.getElementById("btn-close-share-modal");
        if (btnClose) {
            btnClose.addEventListener("click", () => modal.classList.add("hide"));
        }

        const btnBuilderShare = document.getElementById("btn-builder-share");
        if (btnBuilderShare) {
            btnBuilderShare.addEventListener("click", () => {
                const urlInput = document.getElementById("share-url-input");
                const summaryArea = document.getElementById("share-summary-textarea");
                const statusMsg = document.getElementById("share-status-message");

                if (urlInput && window.generateShareablePortfolioUrl) {
                    urlInput.value = window.generateShareablePortfolioUrl(state.customAllocations, state.guestPortfolioName);
                }
                if (summaryArea && window.exportPortfolioAsText) {
                    summaryArea.value = window.exportPortfolioAsText(state.customAllocations, state.guestPortfolioName);
                }
                if (statusMsg) {
                    statusMsg.className = "auth-status hide";
                }

                modal.classList.remove("hide");
                if (window.lucide) lucide.createIcons();
            });
        }

        const btnCopyUrl = document.getElementById("btn-copy-share-url");
        if (btnCopyUrl) {
            btnCopyUrl.addEventListener("click", async () => {
                const urlInput = document.getElementById("share-url-input");
                const statusMsg = document.getElementById("share-status-message");
                if (!urlInput || !urlInput.value) return;

                try {
                    await navigator.clipboard.writeText(urlInput.value);
                    if (statusMsg) {
                        statusMsg.className = "auth-status success";
                        statusMsg.textContent = "Shareable link copied to clipboard!";
                        statusMsg.classList.remove("hide");
                    }
                } catch (err) {
                    urlInput.select();
                    document.execCommand("copy");
                    if (statusMsg) {
                        statusMsg.className = "auth-status success";
                        statusMsg.textContent = "Link copied!";
                        statusMsg.classList.remove("hide");
                    }
                }
            });
        }

        const btnCopySummary = document.getElementById("btn-copy-share-summary");
        if (btnCopySummary) {
            btnCopySummary.addEventListener("click", async () => {
                const summaryArea = document.getElementById("share-summary-textarea");
                const statusMsg = document.getElementById("share-status-message");
                if (!summaryArea || !summaryArea.value) return;

                try {
                    await navigator.clipboard.writeText(summaryArea.value);
                    if (statusMsg) {
                        statusMsg.className = "auth-status success";
                        statusMsg.textContent = "Portfolio summary copied for WhatsApp / Reddit!";
                        statusMsg.classList.remove("hide");
                    }
                } catch (err) {
                    summaryArea.select();
                    document.execCommand("copy");
                    if (statusMsg) {
                        statusMsg.className = "auth-status success";
                        statusMsg.textContent = "Summary copied!";
                        statusMsg.classList.remove("hide");
                    }
                }
            });
        }

        // Shared Strategy Banner Actions
        const sharedBanner = document.getElementById("shared-portfolio-banner");
        const btnShareClone = document.getElementById("btn-share-clone");
        const btnShareSaveCloud = document.getElementById("btn-share-save-cloud");
        const btnShareDismiss = document.getElementById("btn-share-dismiss");

        if (btnShareClone && sharedBanner) {
            btnShareClone.addEventListener("click", () => {
                sharedBanner.classList.add("hide");
            });
        }

        if (btnShareSaveCloud) {
            btnShareSaveCloud.addEventListener("click", () => {
                if (window.openClaimPortfolioModal) {
                    window.openClaimPortfolioModal({
                        name: state.guestPortfolioName || "Shared Portfolio Strategy",
                        allocations: state.customAllocations
                    });
                }
            });
        }

        if (btnShareDismiss && sharedBanner) {
            btnShareDismiss.addEventListener("click", () => {
                sharedBanner.classList.add("hide");
            });
        }
    }

    function checkAndApplySharedPortfolioUrl() {
        if (!window.parseSharedPortfolioUrl) return;
        const shared = window.parseSharedPortfolioUrl();
        if (!shared || !shared.allocations || Object.keys(shared.allocations).length === 0) return;

        console.log("[share] Loaded shared portfolio strategy:", shared);

        state.customAllocations = shared.allocations;
        state.guestPortfolioName = shared.name;

        // Show shared banner
        const sharedBanner = document.getElementById("shared-portfolio-banner");
        const bannerTitle = document.getElementById("shared-banner-title");
        if (sharedBanner) sharedBanner.classList.remove("hide");
        if (bannerTitle) bannerTitle.textContent = shared.name;

        // Navigate to Custom Portfolio view
        setTimeout(() => {
            const mptTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (mptTab) mptTab.click();
            const customTab = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
            if (customTab) customTab.click();

            if (typeof window.recalculateCustomPortfolio === "function") {
                window.recalculateCustomPortfolio();
            }
        }, 400);
    }

    function gotoEtfRegistry(tickerSymbol) {
        const ticker = tickerSymbol ? tickerSymbol.toUpperCase().trim() : "";
        
        const explorerPanel = document.querySelector(".explorer-panel");
        const splitGrid = document.querySelector(".dashboard-split-grid");
        const btnToggleExplorer = document.getElementById("btn-toggle-explorer");
        const appMainNav = document.getElementById("app-main-nav");

        const portfoliosPanel = document.querySelector(".portfolios-panel");
        const optimizerPanel = document.querySelector(".optimizer-panel");
        const trackerPanel = document.getElementById("tracker-panel");
        const dividendExplorerPanel = document.getElementById("dividend-explorer-panel");
        const sensFeedPanel = document.getElementById("sens-feed-panel");
        const chartModeToggle = document.getElementById("chart-mode-toggle");
        const rebalanceToggleWrapper = document.getElementById("rebalance-toggle-wrapper");

        // 1. Activate registry tab in main nav so ONLY ETF Registry is displayed
        if (appMainNav) {
            appMainNav.querySelectorAll(".nav-tab").forEach(t => {
                if (t.dataset.tab === "registry") {
                    t.classList.add("active");
                } else {
                    t.classList.remove("active");
                }
            });
        }

        // Hide ALL other workspace panels
        const chartAside = document.querySelector(".dashboard-chart-aside");
        if (chartAside) chartAside.classList.remove("hide");
        if (portfoliosPanel) portfoliosPanel.classList.add("hide");
        if (optimizerPanel) optimizerPanel.classList.add("hide");
        if (trackerPanel) trackerPanel.classList.add("hide");
        const _tfsaRootHide = document.getElementById("multi-client-tfsa-root");
        if (_tfsaRootHide) _tfsaRootHide.classList.add("hide");
        if (portfolioPnlPanel) portfolioPnlPanel.classList.add("hide");
        if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
        if (sensFeedPanel) sensFeedPanel.classList.add("hide");
        const alertsPanelRef = document.getElementById("alerts-triggers-panel");
        if (alertsPanelRef) alertsPanelRef.classList.add("hide");
        const dqPanelRef = document.getElementById("data-quality-panel");
        if (dqPanelRef) dqPanelRef.classList.add("hide");
        const rptPanelRef = document.getElementById("reports-panel");
        if (rptPanelRef) rptPanelRef.classList.add("hide");
        const wizPanelRef = document.getElementById("wizard-panel");
        if (wizPanelRef) wizPanelRef.classList.add("hide");
        const comparePanel = document.getElementById("compare-panel");
        const screenerPanel = document.getElementById("screener-panel");
        const scannerPanel = document.getElementById("scanner-panel");
        const researchPanel = document.getElementById("research-panel");
        const analyticsPanel = document.getElementById("analytics-panel");
        const xrayPanel = document.getElementById("xray-panel");
        const overlapPanel = document.getElementById("overlap-panel");
        if (comparePanel) comparePanel.classList.add("hide");
        if (screenerPanel) screenerPanel.classList.add("hide");
        if (scannerPanel) scannerPanel.classList.add("hide");
        if (researchPanel) researchPanel.classList.add("hide");
        if (analyticsPanel) analyticsPanel.classList.add("hide");
        if (xrayPanel) xrayPanel.classList.add("hide");
        if (overlapPanel) overlapPanel.classList.add("hide");

        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");

        // 2. Display ONLY explorerPanel (ETF Registry) full-width without the benchmark chart aside
        if (chartAside) chartAside.classList.add("hide");
        if (explorerPanel) {
            explorerPanel.classList.remove("hide");
            if (splitGrid) splitGrid.classList.remove("show-explorer");
            if (btnToggleExplorer) btnToggleExplorer.classList.add("active-btn");

            const dashContainer = document.querySelector(".dashboard-main-container");
            if (dashContainer) {
                dashContainer.classList.remove("chart-expanded");
                dashContainer.classList.add("full-width-mode");
            }

            if (!ticker) {
                window.scrollTo({ top: 0, behavior: "smooth" });
            }
        }

        if (!ticker) return;

        // 3. Search or filter for this ticker in registry if needed
        const etfTableBody = document.getElementById("etf-table-body");
        let targetRow = etfTableBody ? etfTableBody.querySelector(`tr[data-ticker="${ticker}"]`) : null;

        // If row isn't visible in DOM because of filter/search, set search input to this ticker
        if (!targetRow && window.searchInput) {
            window.searchInput.value = ticker;
            window.searchInput.dispatchEvent(new Event("input", { bubbles: true }));
            targetRow = etfTableBody ? etfTableBody.querySelector(`tr[data-ticker="${ticker}"]`) : null;
        }

        // 4. Trigger row click and highlight
        if (targetRow) {
            targetRow.click();
            targetRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
        } else if (typeof window.showEtfDetails === "function") {
            window.showEtfDetails(ticker);
        }
    }

    function initTickerTape() {
        const tickerContent = document.getElementById("etf-ticker-content");
        if (!tickerContent) return;

        const etfsList = window.etfs || [];
        if (etfsList.length === 0) return;

        const isUsd = (window.state && window.state.currencyMode === "USD") || (typeof state !== "undefined" && state.currencyMode === "USD");
        const rate = (window.state && window.state.usdZarRate) || (typeof state !== "undefined" && state.usdZarRate) || 16.6203;
        const prefix = isUsd ? "$" : "R";

        // Display the top 20 performing ETFs by 1-year return (r250) for readable, smooth speed
        const sortedEtfs = [...etfsList]
            .filter(e => e.r250 !== null && e.r250 !== undefined && !isNaN(e.r250))
            .sort((a, b) => b.r250 - a.r250)
            .slice(0, 20);

        const items = sortedEtfs.map(etf => {
            const history = etf.history || [];
            const latestZar = history.length > 0 ? history[history.length - 1] : 100.0;
            const yesterdayZar = history.length > 1 ? history[history.length - 2] : latestZar;

            const latestPrice = isUsd ? (latestZar / rate) : latestZar;
            const yesterdayPrice = isUsd ? (yesterdayZar / rate) : yesterdayZar;
            const diff = latestPrice - yesterdayPrice;
            const pct = yesterdayZar !== 0 ? ((latestZar - yesterdayZar) / yesterdayZar) * 100 : 0.0;
            return {
                ticker: etf.ticker,
                price: latestPrice,
                diff: diff,
                pct: pct
            };
        });

        const buildItemsHtml = (list) => {
            return list.map(item => {
                const sign = item.diff >= 0 ? "+" : "";
                const changeClass = item.diff >= 0 ? "pos" : "neg";
                const icon = item.diff >= 0 ? "▲" : "▼";
                return `
                    <div class="ticker-item" data-ticker="${item.ticker}" title="Click to view ${item.ticker} in ETF Registry">
                        <span class="ticker-ticker">${item.ticker}</span>
                        <span class="ticker-price">${prefix}${item.price.toFixed(2)}</span>
                        <span class="ticker-change ${changeClass}">${icon} ${sign}${item.pct.toFixed(2)}%</span>
                    </div>
                `;
            }).join("");
        };

        const singleSetHtml = buildItemsHtml(items);
        tickerContent.innerHTML = singleSetHtml + singleSetHtml + singleSetHtml;

        // Attach click listener for ticker tape items
        if (!tickerContent.dataset.listenerAttached) {
            tickerContent.dataset.listenerAttached = "true";
            tickerContent.addEventListener("click", (e) => {
                const item = e.target.closest(".ticker-item");
                if (item) {
                    const ticker = item.dataset.ticker || (item.querySelector(".ticker-ticker") ? item.querySelector(".ticker-ticker").textContent.trim() : "");
                    gotoEtfRegistry(ticker);
                }
            });
        }
    }

// ─── Global Bindings ───
window.init = init;
window.updateJseMarketStatus = updateJseMarketStatus;
window.loadCustomLocalRegistryEtfs = loadCustomLocalRegistryEtfs;
window.setupEventListeners = setupEventListeners;
window.gotoEtfRegistry = gotoEtfRegistry;
window.initTickerTape = initTickerTape;





const TAB_PAGE_MAP = {
    'dashboard': 'dashboard.html',
    'command-centre': 'dashboard.html',
    'command': 'dashboard.html',
    'registry': 'explorer.html',
    'explorer': 'explorer.html',
    'compare': 'compare.html',
    'screener': 'screener.html',
    'scanner': 'scanner.html',
    'radar': 'scanner.html',
    'research': 'research.html',
    'research-desk': 'research.html',
    'analytics': 'analytics.html',
    'xray': 'xray.html',
    'overlap': 'overlap.html',
    'portfolios': 'portfolios.html',
    'builder': 'portfolios.html',
    'optimizer': 'optimizer.html',
    'tracker': 'tracker.html',
    'tfsa': 'tfsa.html',
    'pnl-report': 'pnl.html',
    'pnl': 'pnl.html',
    'dividends': 'dividends.html',
    'alerts': 'alerts.html',
    'triggers': 'alerts.html',
    'sens-feed': 'sens.html',
    'sens': 'sens.html',
    'data-quality': 'data-quality.html',
    'data-quality-centre': 'data-quality.html',
    'reports': 'reports.html',
    'reporting': 'reports.html',
    'wizard': 'wizard.html',
    'goal-builder': 'wizard.html',
    'backtester': 'backtester.html',
    'frontier': 'frontier.html',
    'quant': 'quant.html',
    'currencies-indexes': 'currencies.html',
    'currencies': 'currencies.html',
    'help': 'help.html',
    'institutional': 'institutional.html',
    'workspace': 'institutional.html',
    'pricing': 'pricing.html',
    'plans': 'pricing.html',
    'account': 'account.html',
    'billing': 'account.html',
    'popia': 'account.html'
};

function getTabFromPath(path) {
    const clean = path.split('/').pop().toLowerCase().replace('.html', '');
    if (clean === 'dashboard' || clean === 'command-centre' || clean === 'command') return 'dashboard';
    for (const [tab, file] of Object.entries(TAB_PAGE_MAP)) {
        if (file.replace('.html', '') === clean || tab === clean) return tab;
    }
    return 'dashboard';
}

function activateTabAndPanel(targetTab, queryParams = '') {
    const cleanTab = targetTab || 'dashboard';
    
    // 1. Highlight active tab in sidebar & scroll into view
    const appMainNav = document.getElementById("app-main-nav");
    if (appMainNav) {
        let activeNavTab = null;
        appMainNav.querySelectorAll(".nav-tab").forEach(t => {
            const matches = t.dataset.tab === cleanTab || 
                            (cleanTab === 'explorer' && t.dataset.tab === 'registry') ||
                            (cleanTab === 'sens' && t.dataset.tab === 'sens-feed') ||
                            (cleanTab === 'triggers' && t.dataset.tab === 'alerts') ||
                            (cleanTab === 'data-quality-centre' && t.dataset.tab === 'data-quality') ||
                            (cleanTab === 'reporting' && t.dataset.tab === 'reports') ||
                            (cleanTab === 'goal-builder' && t.dataset.tab === 'wizard') ||
                            (cleanTab === 'currencies' && t.dataset.tab === 'currencies-indexes') ||
                            (cleanTab === 'builder' && t.dataset.tab === 'portfolios') ||
                            (cleanTab === 'pnl' && t.dataset.tab === 'pnl-report') ||
                            (cleanTab === 'workspace' && t.dataset.tab === 'institutional') ||
                            ((cleanTab === 'billing' || cleanTab === 'popia') && t.dataset.tab === 'account');
            t.classList.toggle("active", matches);
            if (matches) activeNavTab = t;
        });
        if (activeNavTab) {
            activeNavTab.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    // 2. Panels reference lookup
    const commandCentrePanel = document.getElementById("command-centre-panel");
    const explorerPanel = document.querySelector(".explorer-panel");
    const comparePanel = document.getElementById("compare-panel");
    const screenerPanel = document.getElementById("screener-panel");
    const scannerPanel = document.getElementById("scanner-panel");
    const researchPanel = document.getElementById("research-panel");
    const analyticsPanel = document.getElementById("analytics-panel");
    const xrayPanel = document.getElementById("xray-panel");
    const overlapPanel = document.getElementById("overlap-panel");
    const portfoliosPanel = document.querySelector(".portfolios-panel");
    const optimizerPanel = document.querySelector(".optimizer-panel");
    const trackerPanel = document.getElementById("tracker-panel");
    const portfolioPnlPanel = document.getElementById("portfolio-pnl-panel");
    const dividendExplorerPanel = document.getElementById("dividend-explorer-panel");
    const alertsPanel = document.getElementById("alerts-triggers-panel");
    const sensFeedPanel = document.getElementById("sens-feed-panel");
    const dataQualityPanel = document.getElementById("data-quality-panel");
    const reportsPanel = document.getElementById("reports-panel");
    const wizardPanel = document.getElementById("wizard-panel");
    const backtesterToolPanel = document.getElementById("backtester-tool-panel");
    const frontierToolPanel = document.getElementById("frontier-tool-panel");
    const quantToolPanel = document.getElementById("quant-tool-panel");
    const currenciesIndexesPanel = document.getElementById("currencies-indexes-panel");
    const helpPanel = document.getElementById("help-panel");
    const institutionalPanel = document.getElementById("institutional-panel");
    const pricingPanel = document.getElementById("pricing-panel");
    const accountPanel = document.getElementById("account-panel");
    const chartAside = document.querySelector(".dashboard-chart-aside");
    const chartModeToggle = document.getElementById("chart-mode-toggle");
    const rebalanceToggleWrapper = document.getElementById("rebalance-toggle-wrapper");
    const dashContainer = document.querySelector(".dashboard-main-container");

    const hideAll = () => {
        if (commandCentrePanel) commandCentrePanel.classList.add("hide");
        if (explorerPanel) explorerPanel.classList.add("hide");
        if (comparePanel) comparePanel.classList.add("hide");
        if (screenerPanel) screenerPanel.classList.add("hide");
        if (scannerPanel) scannerPanel.classList.add("hide");
        if (researchPanel) researchPanel.classList.add("hide");
        if (analyticsPanel) analyticsPanel.classList.add("hide");
        if (xrayPanel) xrayPanel.classList.add("hide");
        if (overlapPanel) overlapPanel.classList.add("hide");
        if (portfoliosPanel) portfoliosPanel.classList.add("hide");
        if (optimizerPanel) optimizerPanel.classList.add("hide");
        if (trackerPanel) trackerPanel.classList.add("hide");
        const _tfsaRootHide = document.getElementById("multi-client-tfsa-root");
        if (_tfsaRootHide) _tfsaRootHide.classList.add("hide");
        if (portfolioPnlPanel) portfolioPnlPanel.classList.add("hide");
        if (dividendExplorerPanel) dividendExplorerPanel.classList.add("hide");
        if (alertsPanel) alertsPanel.classList.add("hide");
        if (sensFeedPanel) sensFeedPanel.classList.add("hide");
        if (dataQualityPanel) dataQualityPanel.classList.add("hide");
        if (reportsPanel) reportsPanel.classList.add("hide");
        if (wizardPanel) wizardPanel.classList.add("hide");
        if (backtesterToolPanel) backtesterToolPanel.classList.add("hide");
        if (frontierToolPanel) frontierToolPanel.classList.add("hide");
        if (quantToolPanel) quantToolPanel.classList.add("hide");
        if (currenciesIndexesPanel) currenciesIndexesPanel.classList.add("hide");
        if (helpPanel) helpPanel.classList.add("hide");
        if (institutionalPanel) institutionalPanel.classList.add("hide");
        if (pricingPanel) pricingPanel.classList.add("hide");
        if (accountPanel) accountPanel.classList.add("hide");
    };

    hideAll();

    // Sync Header Pillar Nav active state
    const pillarNav = document.getElementById("header-pillar-nav");
    if (pillarNav) {
        let activePillar = "command";
        if (['registry', 'explorer', 'screener', 'scanner', 'radar', 'compare'].includes(cleanTab)) activePillar = "discover";
        else if (['research', 'research-desk', 'analytics', 'xray', 'overlap'].includes(cleanTab)) activePillar = "analyse";
        else if (['portfolios', 'builder', 'optimizer', 'goal-builder', 'wizard'].includes(cleanTab)) activePillar = "build";
        else if (['backtester', 'frontier', 'stress'].includes(cleanTab)) activePillar = "test";
        else if (['tracker', 'tfsa', 'pnl-report', 'pnl', 'dividends', 'alerts', 'triggers', 'sens-feed', 'sens', 'data-quality', 'data-quality-centre', 'reports', 'reporting'].includes(cleanTab)) activePillar = "monitor";
        else if (['quant', 'currencies-indexes', 'currencies'].includes(cleanTab)) activePillar = "quant";
        
        pillarNav.querySelectorAll(".header-pillar-btn").forEach(btn => {
            btn.classList.toggle("active", btn.dataset.pillar === activePillar);
        });
    }

    // 3. Activate specific panel & run its initialization function
    if (cleanTab === 'dashboard' || cleanTab === 'command-centre' || cleanTab === 'command') {
        const cmdPanel = commandCentrePanel || document.getElementById("command-centre-panel");
        if (!cmdPanel) {
            window.location.href = "dashboard.html";
            return;
        }
        if (chartAside) chartAside.classList.add("hide");
        cmdPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.bustBriefingCache) window.bustBriefingCache();
        if (window.renderCommandCentreView) window.renderCommandCentreView();
    } else if (cleanTab === 'registry' || cleanTab === 'explorer') {
        if (chartAside) chartAside.classList.add("hide");
        if (explorerPanel) explorerPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderEtfCards) window.renderEtfCards();
    } else if (cleanTab === 'compare') {
        if (chartAside) chartAside.classList.add("hide");
        if (comparePanel) comparePanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderCompareView) window.renderCompareView();
    } else if (cleanTab === 'screener') {
        if (chartAside) chartAside.classList.add("hide");
        if (screenerPanel) screenerPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderScreenerView) window.renderScreenerView();
    } else if (cleanTab === 'scanner' || cleanTab === 'radar') {
        if (chartAside) chartAside.classList.add("hide");
        if (scannerPanel) scannerPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderEtfScannerView) window.renderEtfScannerView();
    } else if (cleanTab === 'research' || cleanTab === 'research-desk') {
        if (chartAside) chartAside.classList.add("hide");
        if (researchPanel) researchPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderResearchDeskView) window.renderResearchDeskView();
    } else if (cleanTab === 'analytics') {
        if (chartAside) chartAside.classList.add("hide");
        if (analyticsPanel) analyticsPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderAnalyticsView) window.renderAnalyticsView();
    } else if (cleanTab === 'xray') {
        if (chartAside) chartAside.classList.add("hide");
        if (xrayPanel) xrayPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderXrayView) window.renderXrayView();
    } else if (cleanTab === 'overlap') {
        if (chartAside) chartAside.classList.add("hide");
        if (overlapPanel) overlapPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderOverlapView) window.renderOverlapView();
    } else if (cleanTab === 'portfolios' || cleanTab === 'builder') {
        if (chartAside) chartAside.classList.add("hide");
        if (portfoliosPanel) portfoliosPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.populateBuilderSelectOptions) window.populateBuilderSelectOptions();
        if (window.renderCustomSliders) window.renderCustomSliders();
        if (window.recalculateCustomPortfolio) window.recalculateCustomPortfolio();
        try { renderClientBookDirectory("client-book-directory-root"); } catch (_) {}
    } else if (cleanTab === 'optimizer') {
        if (chartAside) chartAside.classList.add("hide");
        if (optimizerPanel) optimizerPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (document.getElementById("opt-objective-function")) {
            if (window.populateOptimizerChecklist) window.populateOptimizerChecklist();
            if (window.wireOptimizerHandoffButtons) window.wireOptimizerHandoffButtons();
        } else if (window.renderOptimizerView) {
            window.renderOptimizerView();
        }
    } else if (cleanTab === 'tracker') {
        if (chartAside) chartAside.classList.add("hide");
        if (trackerPanel) trackerPanel.classList.remove("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        const tfsaBookRoot = document.getElementById("multi-client-tfsa-root");
        if (tfsaBookRoot) tfsaBookRoot.classList.add("hide");
        if (window.setTrackerViewMode) window.setTrackerViewMode('standard', false);
        if (window.renderPortfolioTrackerView) window.renderPortfolioTrackerView();
    } else if (cleanTab === 'tfsa') {
        if (chartAside) chartAside.classList.add("hide");
        if (trackerPanel) trackerPanel.classList.remove("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        const tfsaBookRoot = document.getElementById("multi-client-tfsa-root");
        if (tfsaBookRoot) {
            tfsaBookRoot.classList.remove("hide");
            try { renderMultiClientTfsaDashboard("multi-client-tfsa-root"); } catch (_) {}
        }
        if (window.setTrackerViewMode) window.setTrackerViewMode('tfsa', false);
        if (window.renderPortfolioTrackerView) window.renderPortfolioTrackerView();
    } else if (cleanTab === 'pnl-report' || cleanTab === 'pnl') {
        if (chartAside) chartAside.classList.add("hide");
        if (portfolioPnlPanel) portfolioPnlPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderPortfolioPnlView) window.renderPortfolioPnlView();
    } else if (cleanTab === 'dividends') {
        if (chartAside) chartAside.classList.add("hide");
        if (dividendExplorerPanel) dividendExplorerPanel.classList.remove("hide");
        if (dashContainer) dashContainer.classList.remove("chart-expanded");
        if (window.renderDividendExplorer) window.renderDividendExplorer();
    } else if (cleanTab === 'alerts' || cleanTab === 'triggers') {
        if (chartAside) chartAside.classList.add("hide");
        if (alertsPanel) alertsPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderAlertsWorkspace) window.renderAlertsWorkspace("alerts-workspace-container");
    } else if (cleanTab === 'sens-feed' || cleanTab === 'sens') {
        if (chartAside) chartAside.classList.add("hide");
        if (sensFeedPanel) sensFeedPanel.classList.remove("hide");
        if (dashContainer) dashContainer.classList.remove("chart-expanded");
        if (window.initSensIntelligence) {
            try { window.initSensIntelligence("sens-intelligence-root"); } catch (e) {}
        }
        if (window.renderSensFeedPanel) window.renderSensFeedPanel();
        if (window.renderUsdZar12mChart) window.renderUsdZar12mChart();
    } else if (cleanTab === 'data-quality' || cleanTab === 'data-quality-centre') {
        if (chartAside) chartAside.classList.add("hide");
        if (dataQualityPanel) dataQualityPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderDataQualityWorkspace) window.renderDataQualityWorkspace("data-quality-workspace-container");
    } else if (cleanTab === 'reports' || cleanTab === 'reporting') {
        if (chartAside) chartAside.classList.add("hide");
        if (reportsPanel) reportsPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderInvestmentReportingWorkspace) window.renderInvestmentReportingWorkspace("reports-workspace-container");
    } else if (cleanTab === 'wizard' || cleanTab === 'goal-builder') {
        if (chartAside) chartAside.classList.add("hide");
        if (wizardPanel) wizardPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderGuidedWizardWorkspace) window.renderGuidedWizardWorkspace("wizard-workspace-container");
    } else if (cleanTab === 'backtester') {
        if (chartAside) chartAside.classList.add("hide");
        if (backtesterToolPanel) backtesterToolPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderBacktesterView) window.renderBacktesterView();
    } else if (cleanTab === 'frontier') {
        if (chartAside) chartAside.classList.add("hide");
        if (frontierToolPanel) frontierToolPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderFrontierView) window.renderFrontierView();
    } else if (cleanTab === 'quant') {
        if (chartAside) chartAside.classList.add("hide");
        if (quantToolPanel) quantToolPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.resetQuantLabToDefault) window.resetQuantLabToDefault();
        else if (window.renderAdvancedQuantView) window.renderAdvancedQuantView();
    } else if (cleanTab === 'currencies-indexes' || cleanTab === 'currencies') {
        if (chartAside) chartAside.classList.add("hide");
        if (currenciesIndexesPanel) currenciesIndexesPanel.classList.remove("hide");
        if (chartModeToggle) chartModeToggle.classList.add("hide");
        if (rebalanceToggleWrapper) rebalanceToggleWrapper.classList.add("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderCurrenciesMarketIntelligence) window.renderCurrenciesMarketIntelligence();
        if (window.renderUsdZar12mChart) window.renderUsdZar12mChart();
    } else if (cleanTab === 'help') {
        if (chartAside) chartAside.classList.add("hide");
        if (helpPanel) helpPanel.classList.remove("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderHelpCenter) window.renderHelpCenter();
    } else if (cleanTab === 'institutional' || cleanTab === 'workspace') {
        if (chartAside) chartAside.classList.add("hide");
        if (institutionalPanel) institutionalPanel.classList.remove("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderInstitutionalWorkspace) window.renderInstitutionalWorkspace();
    } else if (cleanTab === 'pricing' || cleanTab === 'plans') {
        if (chartAside) chartAside.classList.add("hide");
        if (pricingPanel) pricingPanel.classList.remove("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        if (window.renderPricingView) window.renderPricingView();
    } else if (cleanTab === 'account' || cleanTab === 'billing' || cleanTab === 'popia') {
        if (chartAside) chartAside.classList.add("hide");
        if (accountPanel) accountPanel.classList.remove("hide");
        if (dashContainer) {
            dashContainer.classList.remove("chart-expanded");
            dashContainer.classList.add("full-width-mode");
        }
        const sub = cleanTab === 'popia' ? 'popia' : null;
        if (window.renderAccountHubView) window.renderAccountHubView('account-panel', sub);
    }

    // 4. Dynamically synchronize document title with active tool
    const tabTitles = {
        'dashboard': 'JSE ETF Investment Dashboard & Command Centre',
        'command': 'JSE ETF Investment Dashboard & Command Centre',
        'command-centre': 'JSE ETF Investment Dashboard & Command Centre',
        'explorer': 'ETF Explorer & Registry | JSE ETF Analyzer',
        'registry': 'ETF Explorer & Registry | JSE ETF Analyzer',
        'screener': 'ETF Screener & Multi-Factor Filters | JSE ETF Analyzer',
        'compare': 'Compare ETFs Side-by-Side | JSE ETF Analyzer',
        'analytics': 'ETF Analytics & Factsheets | JSE ETF Analyzer',
        'xray': 'Portfolio Look-Through X-Ray | JSE ETF Analyzer',
        'overlap': 'Holding Overlap Matrix | JSE ETF Analyzer',
        'portfolios': 'Portfolio Builder & Vaults | JSE ETF Analyzer',
        'builder': 'Portfolio Builder & Vaults | JSE ETF Analyzer',
        'optimizer': 'Portfolio Optimizer (MPT & HRP) | JSE ETF Analyzer',
        'tracker': 'Portfolio Tracker & Ledger | JSE ETF Analyzer',
        'tfsa': 'TFSA Tracker & SARS Cap Audit | JSE ETF Analyzer',
        'pnl-report': 'Portfolio P&L, Holdings Pie & Dividends | JSE ETF Analyzer',
        'pnl': 'Portfolio P&L, Holdings Pie & Dividends | JSE ETF Analyzer',
        'dividends': 'Dividends & Income Forecaster | JSE ETF Analyzer',
        'alerts': 'Alerts & 13-Trigger ETF Surveillance Engine | JSE ETF Analyzer',
        'triggers': 'Alerts & 13-Trigger ETF Surveillance Engine | JSE ETF Analyzer',
        'backtester': 'Historical Portfolio Backtester | JSE ETF Analyzer',
        'frontier': 'Efficient Frontier Lab | JSE ETF Analyzer',
        'quant': 'Quant Lab & Factor Models | JSE ETF Analyzer',
        'currencies': 'Currencies & Global Benchmarks | JSE ETF Analyzer',
        'currencies-indexes': 'Currencies & Global Benchmarks | JSE ETF Analyzer',
        'sens': 'SENS Market Announcements & Alerts | JSE ETF Analyzer',
        'sens-feed': 'SENS Market Announcements & Alerts | JSE ETF Analyzer',
        'data-quality': 'Central Data Intelligence & Quality Centre | JSE ETF Analyzer',
        'data-quality-centre': 'Central Data Intelligence & Quality Centre | JSE ETF Analyzer',
        'reports': 'Professional Investment Reporting Studio | JSE ETF Analyzer',
        'reporting': 'Professional Investment Reporting Studio | JSE ETF Analyzer',
        'wizard': 'Guided Investment & Portfolio Builder Wizard | JSE ETF Analyzer',
        'goal-builder': 'Guided Investment & Portfolio Builder Wizard | JSE ETF Analyzer',
        'institutional': 'Institutional Workspaces & API | JSE ETF Analyzer',
        'workspace': 'Institutional Workspaces & API | JSE ETF Analyzer',
        'pricing': 'Plans & Pricing | JSE ETF Portfolio Intelligence',
        'plans': 'Plans & Pricing | JSE ETF Portfolio Intelligence',
        'account': 'Account, Subscriptions, AI Credits & POPIA | JSE ETF Analyzer',
        'billing': 'Account, Subscriptions, AI Credits & POPIA | JSE ETF Analyzer',
        'popia': 'POPIA Privacy & Consent Governance | JSE ETF Analyzer',
        'help': 'Help & Learn Center | JSE ETF Analyzer'
    };
    if (tabTitles[cleanTab] && typeof document !== "undefined") {
        document.title = tabTitles[cleanTab];
    }

    // 5. Synchronize top page entitlement banner with active tool
    if (typeof window !== "undefined" && window.checkPageEntitlement) {
        window.checkPageEntitlement(cleanTab);
    }

    // 6. Synchronize Unified Portfolio Context Bar, Related-Module Pills, Metric Tooltips & Accessible Chart Tables
    try { renderUnifiedContextBar(cleanTab); } catch (_) {}
    setTimeout(() => {
        try { enhanceAccessibleCharts(); } catch (_) {}
        try { enhanceMetricTooltips(); } catch (_) {}
    }, 380);

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
    if (window.checkUserAlerts) window.checkUserAlerts();
    window.scrollTo({ top: 0, behavior: 'instant' });
}

window.activateTabAndPanel = activateTabAndPanel;

window.switchTabTo = function(tabName, queryParams = '') {
    if (tabName === 'quant') {
        if (window.resetQuantLabToDefault) window.resetQuantLabToDefault();
    }
    const targetFile = TAB_PAGE_MAP[tabName] || `${tabName}.html`;
    const targetUrl = targetFile + (queryParams ? (queryParams.startsWith('?') ? queryParams : '?' + queryParams) : '');
    history.pushState({ tab: tabName }, '', targetUrl);
    activateTabAndPanel(tabName, queryParams);
};

window.init = init;
window.initApp = init;

function setupNavigationRouter() {
    const appMainNav = document.getElementById("app-main-nav");
    if (appMainNav) {
        appMainNav.addEventListener("click", (e) => {
            const tabLink = e.target.closest(".nav-tab");
            if (!tabLink) return;
            const targetTab = tabLink.dataset.tab;
            const targetHref = tabLink.getAttribute("href") || (TAB_PAGE_MAP[targetTab] || "dashboard.html");

            // Safety check: if the target panel doesn't exist on this page, do full page navigation
            const panelCheckMap = {
                'dashboard': 'command-centre-panel',
                'command-centre': 'command-centre-panel',
                'command': 'command-centre-panel',
                'pricing': 'pricing-panel',
                'plans': 'pricing-panel',
                'account': 'account-panel',
                'billing': 'account-panel',
                'popia': 'account-panel',
                'help': 'help-panel',
                'data-quality': 'data-quality-panel',
                'data-quality-centre': 'data-quality-panel',
                'reports': 'reports-panel',
                'reporting': 'reports-panel',
                'wizard': 'wizard-panel',
                'goal-builder': 'wizard-panel',
                'institutional': 'institutional-panel',
                'workspace': 'institutional-panel'
            };
            const expectedPanelId = panelCheckMap[targetTab];
            if (expectedPanelId && !document.getElementById(expectedPanelId)) {
                window.location.href = targetHref;
                return;
            }

            if (targetTab === 'quant') {
                if (window.resetQuantLabToDefault) window.resetQuantLabToDefault();
            }

            e.preventDefault();
            history.pushState({ tab: targetTab }, '', targetHref);
            activateTabAndPanel(targetTab);
        });
    }

    // Handle Top Header Operational Pillars navigation
    const pillarNav = document.getElementById("header-pillar-nav");
    if (pillarNav) {
        pillarNav.addEventListener("click", (e) => {
            const link = e.target.closest(".header-pillar-btn");
            if (!link) return;
            const pillar = link.dataset.pillar;
            const targetMap = {
                'command': 'dashboard',
                'discover': 'registry',
                'analyse': 'analytics',
                'build': 'portfolios',
                'test': 'backtester',
                'monitor': 'tracker',
                'quant': 'quant'
            };
            const targetTab = targetMap[pillar] || 'dashboard';
            const targetHref = link.getAttribute("href") || (TAB_PAGE_MAP[targetTab] || "dashboard.html");

            if (targetTab === 'dashboard' && !document.getElementById('command-centre-panel')) {
                window.location.href = targetHref;
                return;
            }

            if (targetTab === 'quant') {
                if (window.resetQuantLabToDefault) window.resetQuantLabToDefault();
            }

            e.preventDefault();
            history.pushState({ tab: targetTab }, '', targetHref);
            activateTabAndPanel(targetTab);
        });
    }

    // Handle browser back/forward history buttons
    window.addEventListener("popstate", (e) => {
        const curPath = window.location.pathname.split('/').pop().toLowerCase() || 'dashboard.html';
        const tab = (e.state && e.state.tab) ? e.state.tab : getTabFromPath(curPath);
        activateTabAndPanel(tab);
    });
}


/**
 * refreshFxRates() — Fetches live ZAR/USD and ZAR/EUR exchange rates.
 * Pipeline: Yahoo Finance USDZAR=X (intraday, primary) → ECB Frankfurt (daily fix, secondary) → FRED (fallback).
 * Updates all period FX change state variables (30d, 90d, 180d, YTD, 1Y) and
 * triggers a full recalculation of all ETF USD returns across the registry.
 *
 * Called once at startup and then every 30 minutes so USD return figures stay
 * current throughout the trading day with intraday Yahoo Finance spot rates.
 */
async function refreshFxRates() {
    console.log('[FX] Refreshing exchange rates from ECB Frankfurt...');
    try {
        const [usdData, eurData] = await Promise.all([
            fetch('/api/exchange-rate').then(r => r.ok ? r.json() : null).catch(() => null),
            fetch('/api/exchange-rate?currency=EUR').then(r => r.ok ? r.json() : null).catch(() => null)
        ]);

        let fxUpdated = false;

        // ── USD/ZAR ──────────────────────────────────────────────────────────────
        if (usdData && usdData.rate) {
            const liveFx = parseFloat(usdData.rate);
            if (!isNaN(liveFx)) {
                const setS = (k, v) => {
                    if (typeof state !== 'undefined') state[k] = v;
                    if (window.state) window.state[k] = v;
                };

                setS('usdZarRate', liveFx);
                try {
                    centralDataRepository.recordFreshness("macroFx", {
                        source: "ECB / SARB FX Feed",
                        lastUpdated: new Date().toISOString().split("T")[0],
                        latestRate: liveFx
                    });
                } catch (_) {}

                const hist = usdData.history12m || [];
                if (hist.length > 0) {
                    // 1-year FX change
                    const startFx = parseFloat(hist[0].rate);
                    if (!isNaN(startFx) && startFx > 0) {
                        setS('fxChange1y', (liveFx - startFx) / startFx);
                    }

                    // Period-matched FX changes — aligned to calendar trading days
                    const histLen = hist.length;
                    const currentYear = new Date().getFullYear();

                    const priorYearFx = [...hist].reverse().find(x => x.date && x.date <= `${currentYear - 1}-12-31`);
                    const ytdEntry  = priorYearFx || hist.find(x => x.date >= `${currentYear}-01-01`);
                    const fxYtdRate = ytdEntry
                        ? parseFloat(ytdEntry.rate)
                        : (hist[Math.max(0, histLen - 140)]?.rate ?? liveFx);
                    setS('fxChangeYtd',  fxYtdRate  > 0 ? (liveFx - fxYtdRate)  / fxYtdRate  : -0.0111);

                    const r180Entry = hist[Math.max(0, histLen - 127)];
                    setS('fxChange180d', r180Entry?.rate > 0 ? (liveFx - r180Entry.rate) / r180Entry.rate : -0.035);

                    const r90Entry  = hist[Math.max(0, histLen - 64)];
                    setS('fxChange90d',  r90Entry?.rate  > 0 ? (liveFx - r90Entry.rate)  / r90Entry.rate  : -0.015);

                    const r30Entry  = hist[Math.max(0, histLen - 22)];
                    setS('fxChange30d',  r30Entry?.rate  > 0 ? (liveFx - r30Entry.rate)  / r30Entry.rate  : -0.005);

                    // Daily change (last close → today)
                    if (hist.length > 1) {
                        const prev = parseFloat(hist[hist.length - 2].rate);
                        setS('usdZarDailyChange',    liveFx - prev);
                        setS('usdZarDailyChangePct', ((liveFx - prev) / prev) * 100);
                        setS('usdZarHistory', hist.slice(-21).map(x => x.rate));
                    }

                    fxUpdated = true;
                    console.log(`[FX] USD/ZAR: ${liveFx.toFixed(4)} (${usdData.lastDate}) | src: ${usdData.source}`);
                }
            }
        }

        // ── EUR/ZAR ──────────────────────────────────────────────────────────────
        if (eurData && eurData.rate) {
            const liveEur = parseFloat(eurData.rate);
            if (!isNaN(liveEur)) {
                const setS = (k, v) => {
                    if (typeof state !== 'undefined') state[k] = v;
                    if (window.state) window.state[k] = v;
                };

                setS('eurZarRate', liveEur);

                const hist = eurData.history12m || eurData.history5y || [];
                if (hist.length > 1) {
                    const prev = parseFloat(hist[hist.length - 2].rate);
                    setS('eurZarDailyChange',    liveEur - prev);
                    setS('eurZarDailyChangePct', ((liveEur - prev) / prev) * 100);
                    setS('eurZarHistory', hist.slice(-21).map(x => x.rate));
                    fxUpdated = true;
                    console.log(`[FX] EUR/ZAR: ${liveEur.toFixed(4)} (${eurData.lastDate}) | src: ${eurData.source}`);
                }
            }
        }

        // ── Re-render all FX-dependent panels ───────────────────────────────────
        if (fxUpdated) {
            // ETF Registry — recalculates all USD return columns
            if (window.renderEtfRegistry) window.renderEtfRegistry();
            // Ticker tape — shows live USD/ZAR spot
            if (window.initTickerTape) window.initTickerTape();
            // Market overview grid — currency cycle widgets
            const overviewContainer = document.getElementById('cmd-market-overview-container');
            if (overviewContainer && window.renderMarketOverviewGridHtml) {
                overviewContainer.innerHTML = window.renderMarketOverviewGridHtml();
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            }
            // Bust the daily briefing cache so next render picks up fresh FX-adjusted leaders
            if (window.bustBriefingCache) window.bustBriefingCache();
        }

    } catch (err) {
        console.warn('[FX] refreshFxRates error:', err.message);
    }
}

if (typeof window !== 'undefined') window.refreshFxRates = refreshFxRates;

function startDashboard() {
  init();
  initGlobalSearch();
  // tools.js & help center initialize lazily on first tab activation
  if (window.checkUserAlerts) window.checkUserAlerts();

  // Route and render current page (default to Executive Investment Intelligence Command Centre)
  setupNavigationRouter();
  const initialPath = window.location.pathname.split('/').pop().toLowerCase() || 'dashboard.html';
  const initialTab = getTabFromPath(initialPath);
  activateTabAndPanel(initialTab);

  // ── Live ECB Frankfurt FX rates: fetch immediately on startup, then refresh every 30 minutes.
  // ECB publishes a daily reference fix at ~16:00 CET; the 30-min poll ensures the rate and all
  // USD-adjusted ETF return columns are updated the moment the new fix becomes available.
  refreshFxRates();
  setInterval(refreshFxRates, 30 * 60 * 1000); // 30-minute intraday refresh

  // ── Automatic background refresh for portfolio & ETF constituent holdings (every 15 minutes).
  startHoldingsAutoRefresh(15 * 60 * 1000);

  // Check for shared portfolio deep link
  checkAndApplySharedPortfolioUrl();

  // Check for direct ETF inspection deep link (e.g. ?ticker=STX40 or ?etf=STX40)
  try {
      const urlParams = new URLSearchParams(window.location.search);
      const deepTicker = urlParams.get('ticker') || urlParams.get('etf');
      if (deepTicker) {
          const cleanTicker = deepTicker.trim().toUpperCase();
          window.activeDetailTicker = cleanTicker;
          if (typeof state !== "undefined" && state) state.activeDetailTicker = cleanTicker;
          window.chartMode = "comparison";
          window.selectedEtfs = [cleanTicker];
          if (typeof state !== "undefined" && state) {
              state.chartMode = "comparison";
              state.selectedEtfs = [cleanTicker];
          }
          setTimeout(() => {
              if (typeof window.showEtfDetails === "function") {
                  window.showEtfDetails(cleanTicker, false); // DO NOT auto-scroll down to ETF DNA
              }
              if (window.updateComparisonChips) window.updateComparisonChips();
              const mainTitleEl = document.getElementById("chart-main-title");
              if (mainTitleEl) mainTitleEl.textContent = `ETF Cumulative Return: ${cleanTicker}`;
              if (window.drawComparisonChart) window.drawComparisonChart();
          }, 300);
      }

      // Check for custom portfolio tab deep link (e.g. ?tab=custom or ?portfolio=custom)
      const deepTab = urlParams.get('tab') || urlParams.get('portfolio');
      if (deepTab === 'custom') {
          setTimeout(() => {
              const customTabBtn = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
              if (customTabBtn) {
                  customTabBtn.click();
                  if (typeof window.recalculateCustomPortfolio === "function") {
                      window.recalculateCustomPortfolio();
                  }
              }
          }, 300);
      }
  } catch (err) {
      console.debug('[app.js] Deep param check note:', err);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startDashboard);
} else {
  startDashboard();
}

/* ================================================================
   CHART THEME SYSTEM — getChartTheme() / applyChartTheme()
   Called by setTheme() in dashboard.html when user switches theme.
   ================================================================ */

/**
 * Returns theme-appropriate Chart.js colour tokens.
 * @param {string} [theme] - 'dark' or 'light'. Defaults to current html attr.
 */
window.getChartTheme = function(theme) {
    const t = theme || document.documentElement.getAttribute('data-theme') || 'dark';
    if (t === 'light') {
        return {
            background:   '#ffffff',
            gridColor:    'rgba(19, 22, 28, 0.08)',
            textColor:    '#585f6d',
            textPrimary:  '#13161c',
            primary:      '#9a6c14',
            secondary:    '#353b47',
            positive:     '#15803d',
            negative:     '#be123c',
            benchmark:    '#4338ca',
            accent2:      '#7d560e',
            tooltipBg:    'rgba(255, 255, 255, 0.98)',
            tooltipBorder:'#dad5ca',
            tooltipText:  '#13161c',
        };
    }
    // dark (Sandton Obsidian & Sovereign Gold — exact jse-ai-trading-agents match)
    return {
        background:   'transparent',
        gridColor:    'rgba(255, 255, 255, 0.06)',
        textColor:    '#9299a6',
        textPrimary:  '#f3f1ec',
        primary:      '#d4a84b',
        secondary:    '#c7cad1',
        positive:     '#2ec282',
        negative:     '#e55661',
        benchmark:    '#6b8eae',
        accent2:      '#e2bc69',
        tooltipBg:    'rgba(17, 20, 26, 0.96)',
        tooltipBorder:'rgba(212, 168, 75, 0.34)',
        tooltipText:  '#f3f1ec',
    };
};

/**
 * Re-applies theme colours to all active Chart.js instances.
 * Called automatically when user switches themes via setTheme().
 * @param {string} theme - 'dark' or 'light'
 */
window.applyChartTheme = function(theme) {
    const ct = window.getChartTheme(theme);

    // Update Chart.js global defaults for future chart renders
    if (window.Chart) {
        Chart.defaults.color = ct.textColor;
        Chart.defaults.borderColor = ct.gridColor;
        if (Chart.defaults.plugins) {
            if (Chart.defaults.plugins.tooltip) {
                Chart.defaults.plugins.tooltip.backgroundColor = ct.tooltipBg;
                Chart.defaults.plugins.tooltip.borderColor      = ct.tooltipBorder;
                Chart.defaults.plugins.tooltip.titleColor       = ct.textPrimary;
                Chart.defaults.plugins.tooltip.bodyColor        = ct.textColor;
            }
        }
    }

    // Re-render all registered Chart instances
    if (window.Chart && Chart.instances) {
        Object.values(Chart.instances).forEach(function(chart) {
            try {
                if (!chart || !chart.options) return;

                // Update scale grid/tick colours
                if (chart.options.scales) {
                    Object.values(chart.options.scales).forEach(function(scale) {
                        if (scale.grid) {
                            scale.grid.color = ct.gridColor;
                        }
                        if (scale.ticks) {
                            scale.ticks.color = ct.textColor;
                        }
                    });
                }

                // Update tooltip colours
                if (chart.options.plugins && chart.options.plugins.tooltip) {
                    chart.options.plugins.tooltip.backgroundColor = ct.tooltipBg;
                    chart.options.plugins.tooltip.borderColor      = ct.tooltipBorder;
                    chart.options.plugins.tooltip.titleColor       = ct.textPrimary;
                    chart.options.plugins.tooltip.bodyColor        = ct.textColor;
                }

                // Update legend label colour
                if (chart.options.plugins && chart.options.plugins.legend &&
                    chart.options.plugins.legend.labels) {
                    chart.options.plugins.legend.labels.color = ct.textColor;
                }

                chart.update('none');
            } catch (e) {
                // Ignore individual chart errors
            }
        });
    }

    // Re-render macro/SENS chart with new theme if available
    if (window.renderUsdZar12mChart) {
        try { window.renderUsdZar12mChart(); } catch(e) {}
    }

    // Re-render Tracker chart if currently active
    const trackerPanel = document.getElementById("tracker-panel");
    if (trackerPanel && trackerPanel.style.display !== "none" && window.renderPortfolioTrackerView) {
        try { window.renderPortfolioTrackerView(); } catch(e) {}
    }
};

// ─── Sidebar EOD Data Status Helper ──────────────────────────────────────────
export function formatDataDate(isoDateStr) {
    if (!isoDateStr) return "";
    try {
        const parts = isoDateStr.split("-");
        if (parts.length === 3) {
            const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
            const m = parseInt(parts[1], 10) - 1;
            const d = parseInt(parts[2], 10);
            const y = parts[0];
            if (m >= 0 && m < 12) {
                return `${String(d).padStart(2, '0')} ${months[m]} ${y}`;
            }
        }
        return new Date(isoDateStr + 'T12:00:00Z').toLocaleDateString("en-ZA", { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) {
        return isoDateStr;
    }
}

export function updateSidebarDataStatus(customDate) {
    const badge = document.getElementById("sidebar-live-status");
    if (!badge) return;

    let lastDate = customDate || (state && state.latestDataDate) || window.latestDataDate;
    if (!lastDate && window.pricesData && window.pricesData.length > 0) {
        for (let i = 0; i < window.pricesData.length; i++) {
            const d = window.pricesData[i].trading_date;
            if (d && (!lastDate || d > lastDate)) lastDate = d;
        }
    }
    if (!lastDate && window.etfs && window.etfs.length > 0) {
        for (const etf of window.etfs) {
            if (etf.historyDates && etf.historyDates.length > 0) {
                const d = etf.historyDates[etf.historyDates.length - 1];
                if (d && (!lastDate || d > lastDate)) lastDate = d;
            }
        }
    }
    if (!lastDate) {
        lastDate = (state && state.chartAnchorDate) || "2026-09-04";
    }

    const tMinus1Cutoff = getReturnsCutoffDateIso();
    if (lastDate && lastDate > tMinus1Cutoff) {
        lastDate = tMinus1Cutoff;
    }

    if (state) state.latestDataDate = lastDate;
    window.latestDataDate = lastDate;

    const formattedDate = formatDataDate(lastDate);
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const hasDelayedQuotes = Boolean(window.priceDelayMinutes || (window.etfs && window.etfs.some(e => e.isActualYahooData)));
    const primaryColor = hasDelayedQuotes
        ? (isLight ? '#15803d' : '#2ec282')
        : (isLight ? '#9a6c14' : '#d4a84b');

    badge.setAttribute(
        "title",
        `Today's spot prices are ~15-minute delayed live JSE quotes (auto-refreshed every 15m). All return calculations are strictly anchored on T-1 settled EOD close (${formattedDate}).`
    );

    const dotEl = badge.querySelector(".pulse-dot, .status-dot, .eod-dot");
    if (dotEl) {
        dotEl.className = hasDelayedQuotes ? "pulse-dot" : "eod-dot";
        dotEl.style.backgroundColor = primaryColor;
        dotEl.style.boxShadow = "none";
    }

    const primaryEl = badge.querySelector(".status-primary");
    if (primaryEl) {
        primaryEl.style.color = primaryColor;
        primaryEl.textContent = "Prices Delayed ~15m (JSE)";
    }

    const secondaryEl = badge.querySelector(".status-secondary, #sidebar-etf-count-status");
    if (secondaryEl) {
        secondaryEl.textContent = `Returns: T-1 Close (${formattedDate})`;
    }
}
window.formatDataDate = formatDataDate;
window.updateSidebarDataStatus = updateSidebarDataStatus;

/* Set chart defaults on initial load */
(function() {
    var theme = document.documentElement.getAttribute('data-theme') || 'dark';
    if (window.Chart) window.applyChartTheme(theme);
    updateSidebarDataStatus();
    document.addEventListener('DOMContentLoaded', function() {
        if (window.Chart) window.applyChartTheme(
            document.documentElement.getAttribute('data-theme') || 'dark'
        );
        updateSidebarDataStatus();
    });
})();

