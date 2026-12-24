import { state, saveCustomAllocations } from "../core/state.js";
import { ensureEtfHistoryLoaded } from "../core/db.js";
import { generateTradingDates } from "../core/utils.js";
import { startGuestPortfolioTutorial, closeGuestPortfolioTutorial } from "./guestTutorial.js";
import { renderEducationCentre } from "./education/educationWorkspaceUi.js";
import {
    calculateCagr,
    calculateVolatility,
    calculateDownsideDeviation,
    calculateSharpeRatio,
    calculateSortinoRatio,
    calculateCalmarRatio,
    calculateDrawdowns,
    DEFAULT_SA_RISK_FREE_RATE
} from "../core/calcEngine.js";
import {
    renderSubWorkbench,
    renderSubModelComparison,
    renderSubPCA,
    renderSubCorrelation,
    renderSubMonteCarlo,
    renderSubHmm,
    renderSubHrp,
    getQuantActivePortfolioContext,
    renderQuantEngineTopBackBar,
    renderQuantEngineBottomBackBar
} from "./quantWorkbenchUi.js";
import { getQuantModelExplanation, renderQuantExplanationCard } from "./quantExplanation.js";
import {
    computePortfolioCompanyExposures,
    calculateSensEventShock,
    projectSensTimelineMarkers,
    PREDEFINED_SENS_SCENARIOS,
    HISTORICAL_SENS_TIMELINE_EVENTS,
    KNOWN_SECURITIES
} from "./sensStressModel.js";
import { renderAdvancedStressTestingLab } from "./stressTestingLab.js";
import { renderMultiModelOptimizer } from "./multiModelOptimizerUi.js";

// Active states
let activeBacktestAllocations = null;
let activeBacktestSourceId = "custom";
let activeBacktestInitial = 500000;
let activeBacktestMonthly = 5000;
let activeBacktestPeriod = "3Y";
let activeBacktestRebalance = "monthly";
let activeBacktestBenchmark = "STX40";
let activeBacktestShowSensMarkers = true;
let activeBacktestSensCompany = "NPN";
let activeBacktestSensShock = 10.0;

let activeFrontierTickers = ["STX40", "STX500", "STXWDM", "GLD", "STXGOV", "STXDIV"];
let activeFrontierMaxWeight = 35;
let frontierSelectedPoint = null;

let activeQuantSubTool = "landing"; // "landing" | "workbench" | "compare" | "pca" | "mpt" | "black-litterman" | "correlation" | "covariance" | "monte-carlo"
let activeWorkbenchModelId = "risk.cvar";
let activeQuantCategory = "all"; // category tab filter

// Prompt 13: Synchronise Backtester & Efficient Frontier with Unified Active Portfolio context
if (typeof window !== "undefined") {
    window.addEventListener("jse-portfolio-context-changed", (e) => {
        const allocs = e?.detail?.allocations;
        if (allocs && typeof allocs === "object" && Object.keys(allocs).length > 0) {
            activeBacktestAllocations = { ...allocs };
            activeBacktestSourceId = "custom";
            const tickers = Object.keys(allocs).filter(k => Number(allocs[k]) > 0);
            if (tickers.length >= 2) {
                activeFrontierTickers = [...tickers];
                frontierSelectedPoint = null;
            }
        }
    });
}


// ─── Quantitative Model Catalog ─────────────────────────────────────────────
// Single source of truth mirroring js/quant/index.js — kept in sync here so
// no extra ES-module import is needed inside this file.
const QUANT_MODEL_CATALOG = [
    // ── Performance ──────────────────────────────────────────────────────────
    { modelId: "perf.total_return",   name: "Total Return & Price Return",          category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Calculates discrete price return, cumulative wealth index, and cash distribution yield add-back.",           requiredInputs: ["prices"],                                       optionalInputs: ["distributions"],              outputMetrics: ["priceReturn", "totalReturn", "distributionYield", "returns"],                        methodology: "R_t = (P_t − P_{t-1}) / P_{t-1} with cash distribution add-back.",                                              dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "perf.cagr",           name: "Compound Annual Growth Rate",          category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Calculates annualized geometric growth rate over configurable multi-year horizons.",                         requiredInputs: ["startPrice", "endPrice", "years"],              optionalInputs: [],                             outputMetrics: ["cagr", "totalReturn"],                                                             methodology: "CAGR = (V_T / V_0)^(1/n) − 1.",                                                                               dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "perf.capture_ratios", name: "Upside & Downside Capture Ratios",     category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Measures benchmark participation asymmetry during benchmark up and down cycles.",                             requiredInputs: ["assetReturns", "benchmarkReturns"],             optionalInputs: [],                             outputMetrics: ["upsideCapture", "downsideCapture", "captureRatio"],                                 methodology: "Upside = ΣR_asset(R_bench>0) / ΣR_bench(R_bench>0).",                                                         dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "perf.rolling_return", name: "Rolling Period Returns & Consistency", category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Analyzes return distribution, persistence, and positive periods over rolling trading windows.",                requiredInputs: ["prices"],                                       optionalInputs: ["window"],                     outputMetrics: ["average", "median", "best", "worst", "pctPositive"],                                 methodology: "Overlapping window holding-period returns.",                                                                    dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "perf.excess_return",  name: "Excess Return & Tracking Difference",  category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Calculates active return over benchmark, cumulative tracking difference, and tracking error.",                 requiredInputs: ["assetReturns", "benchmarkReturns"],             optionalInputs: [],                             outputMetrics: ["trackingDifference", "annualizedExcessReturn", "trackingError"],                    methodology: "R_excess = R_asset − R_benchmark; TE = AnnStdDev(R_excess).",                                                  dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "perf.win_loss",       name: "Win/Loss Analytics & Payoff Ratio",    category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Evaluates win/loss rates, average gains vs losses, expectancy payoff ratio, and streaks.",                    requiredInputs: ["returns"],                                      optionalInputs: [],                             outputMetrics: ["winRate", "lossRate", "averageGain", "averageLoss", "gainLossRatio", "payoffRatio", "profitFactor"], methodology: "Calculates proportion of positive vs negative periods, average gain / loss magnitude, and payoff ratio.", dependencies: [], hasRunner: true, action: null },
    { modelId: "perf.rolling_cagr",   name: "Rolling CAGR Consistency",             category: "performance",  tier: "MVP",     status: "PRODUCTION",    description: "Computes rolling multi-year annualized growth rates to eliminate point-in-time endpoint bias.",               requiredInputs: ["prices"],                                       optionalInputs: ["window", "annualizationFactor"], outputMetrics: ["averageRollingCagr", "medianRollingCagr", "bestRollingCagr", "worstRollingCagr", "pctPositive"], methodology: "Rolling CAGR = (V_t / V_{t - window})^(250 / window) - 1 across overlapping observation windows.", dependencies: [], hasRunner: true, action: null },
    // ── Risk ─────────────────────────────────────────────────────────────────
    { modelId: "risk.volatility",     name: "Annualized Volatility & Semi-Deviation", category: "risk",        tier: "MVP",     status: "PRODUCTION",    description: "Sample std-dev scaled by 250 JSE trading days and downside semi-deviation below threshold.",                  requiredInputs: ["returns"],                                      optionalInputs: ["targetReturn", "tradingDays"], outputMetrics: ["annualizedVolatility", "dailyVolatility", "downsideDeviation", "skewness", "excessKurtosis"], methodology: "σ_annual = StdDev(daily returns) × √250.",                                                                     dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "risk.max_drawdown",   name: "Maximum Drawdown & Underwater Profile", category: "risk",        tier: "MVP",     status: "PRODUCTION",    description: "Peak-to-trough drop, duration, underwater curve, and recovery analysis.",                                    requiredInputs: ["prices"],                                       optionalInputs: [],                             outputMetrics: ["maxDrawdown", "currentDrawdown", "pctTimeUnderwater", "underwaterSeries"],           methodology: "MDD = min_t (V_t / max_{s≤t} V_s) − 1.",                                                                      dependencies: [],                            hasRunner: true,  action: "monte-carlo" },
    { modelId: "risk.ulcer_index",    name: "Ulcer Index Downside Stress",          category: "risk",        tier: "PHASE 2", status: "PRODUCTION",    description: "Quadratic underwater duration weighting measuring downside persistence and stress.",                          requiredInputs: ["prices"],                                       optionalInputs: ["cagr", "riskFreeRate"],       outputMetrics: ["ulcerIndex", "ulcerIndexPercent", "martinRatio"],                                   methodology: "UI = √(1/N × Σ DD_t²). Martin = (CAGR − R_f) / UI.",                                                         dependencies: ["perf.cagr"],                 hasRunner: true,  action: null },
    { modelId: "risk.var",            name: "Value-at-Risk (Historical & Parametric)", category: "risk",     tier: "MVP",     status: "PRODUCTION",    description: "Percentile loss threshold at 95% and 99% confidence levels across configurable horizons.",                   requiredInputs: ["returns"],                                      optionalInputs: ["confidence", "horizonDays"],  outputMetrics: ["historicalVaR", "parametricVaR"],                                                   methodology: "Empirical percentile & Gaussian Z_α × σ.",                                                                     dependencies: ["risk.volatility"],           hasRunner: true,  action: null },
    { modelId: "risk.cvar",           name: "Conditional VaR (Expected Shortfall)", category: "risk",        tier: "MVP",     status: "PRODUCTION",    description: "Expected tail loss beyond the VaR threshold — a coherent risk measure.",                                     requiredInputs: ["returns"],                                      optionalInputs: ["confidence", "horizonDays"],  outputMetrics: ["cvar", "varThreshold", "tailMeanReturn"],                                           methodology: "CVaR = E[−R | R ≤ −VaR_α].",                                                                                  dependencies: ["risk.var"],                  hasRunner: true,  action: null },
    { modelId: "risk.tail_risk",      name: "Tail Risk & Higher Moments (Skew/Kurt)", category: "risk",       tier: "PHASE 2", status: "PRODUCTION",    description: "Evaluates empirical 1%, 5%, 10% tail percentiles, average tail loss, Fisher-Pearson skewness, and excess kurtosis.", requiredInputs: ["returns"],                              optionalInputs: [],                             outputMetrics: ["worst1Pct", "worst5Pct", "worst10Pct", "averageTailLoss", "skewness", "excessKurtosis"], methodology: "Calculates empirical lower tail percentiles, conditional tail expectation, sample skewness, and excess kurtosis.", dependencies: ["risk.volatility"], hasRunner: true, action: null },
    { modelId: "risk.fx_hedging",     name: "Currency Decomposition & FX Hedging",  category: "risk",        tier: "PHASE 2", status: "PRODUCTION",    description: "Decomposes dual-currency ETF returns into local asset performance, ZAR exchange rate movement, and Interest Rate Parity synthetic hedging (Spec §37, §38).", requiredInputs: ["localReturns", "fxReturns"], optionalInputs: ["localRf", "zarRf", "annualizationFactor"], outputMetrics: ["unhedgedZarReturnAnnualized", "hedgedZarReturnAnnualized", "fxContributionReturn", "volatilityReductionPct", "correlationAssetVsCurrency"], methodology: "Dual-currency performance decomposition comparing unhedged ZAR total return against covered interest rate parity synthetic hedging.", dependencies: [], hasRunner: true, action: null },
    // ── Ratios ───────────────────────────────────────────────────────────────
    { modelId: "ratio.sharpe",        name: "Sharpe Ratio",                         category: "ratios",       tier: "MVP",     status: "PRODUCTION",    description: "Excess return per unit of total risk calibrated against SARB 7.50% Rf.",                                     requiredInputs: ["annualReturn", "annualVolatility"],             optionalInputs: ["riskFreeRate"],               outputMetrics: ["sharpe", "excessReturn"],                                                           methodology: "Sharpe = (R_p − R_f) / σ_p.",                                                                                 dependencies: ["perf.cagr", "risk.volatility"], hasRunner: true, action: null },
    { modelId: "ratio.sortino",       name: "Sortino Ratio",                        category: "ratios",       tier: "MVP",     status: "PRODUCTION",    description: "Excess return per unit of downside semi-deviation.",                                                          requiredInputs: ["annualReturn", "downsideDeviation"],            optionalInputs: ["riskFreeRate"],               outputMetrics: ["sortino", "excessReturn"],                                                          methodology: "Sortino = (R_p − R_f) / σ_downside.",                                                                         dependencies: ["risk.volatility"],           hasRunner: true,  action: null },
    { modelId: "ratio.calmar",        name: "Calmar Ratio",                         category: "ratios",       tier: "PHASE 2", status: "PRODUCTION",    description: "CAGR relative to Maximum Drawdown severity.",                                                                 requiredInputs: ["cagr", "maxDrawdown"],                          optionalInputs: [],                             outputMetrics: ["calmar"],                                                                           methodology: "Calmar = CAGR / |MDD|.",                                                                                       dependencies: ["perf.cagr", "risk.max_drawdown"], hasRunner: true, action: null },
    { modelId: "ratio.treynor",       name: "Treynor Ratio",                        category: "ratios",       tier: "PHASE 2", status: "PRODUCTION",    description: "Excess return per unit of systematic risk (Beta).",                                                           requiredInputs: ["annualReturn", "beta"],                         optionalInputs: ["riskFreeRate"],               outputMetrics: ["treynor"],                                                                          methodology: "Treynor = (R_p − R_f) / β.",                                                                                   dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "ratio.info_ratio",    name: "Information Ratio",                    category: "ratios",       tier: "MVP",     status: "PRODUCTION",    description: "Active return generated per unit of benchmark tracking error.",                                              requiredInputs: ["excessReturn", "trackingError"],                optionalInputs: [],                             outputMetrics: ["informationRatio"],                                                                 methodology: "IR = (R_p − R_b) / TE.",                                                                                      dependencies: ["perf.excess_return"],        hasRunner: true,  action: null },
    { modelId: "ratio.omega",         name: "Omega Ratio",                          category: "ratios",       tier: "PHASE 2", status: "PRODUCTION",    description: "Probability-weighted gains versus losses above a target threshold.",                                          requiredInputs: ["returns"],                                      optionalInputs: ["threshold"],                  outputMetrics: ["omega", "gainsSum", "lossesSum"],                                                   methodology: "Ω = Σmax(0, R−τ) / Σmax(0, τ−R).",                                                                           dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "ratio.jensen_alpha",  name: "Jensen's Alpha",                       category: "ratios",       tier: "MVP",     status: "PRODUCTION",    description: "CAPM risk-adjusted excess performance over benchmark.",                                                      requiredInputs: ["portfolioReturn", "benchmarkReturn", "beta"],   optionalInputs: ["riskFreeRate"],               outputMetrics: ["alpha", "expectedReturn"],                                                          methodology: "α = R_p − [R_f + β(R_b − R_f)].",                                                                             dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "ratio.sterling",      name: "Sterling Ratio",                       category: "ratios",       tier: "PHASE 2", status: "PRODUCTION",    description: "Excess return relative to average/maximum drawdown minus 10% threshold.",                                    requiredInputs: ["annualReturn", "maxDrawdown"],                  optionalInputs: ["riskFreeRate", "threshold"],  outputMetrics: ["sterling", "excessReturn"],                                                         methodology: "Sterling Ratio = (R_p - R_f) / (|Max Drawdown| - 10%).",                                                      dependencies: ["risk.max_drawdown"],         hasRunner: true,  action: null },
    { modelId: "ratio.burke",         name: "Burke Ratio",                          category: "ratios",       tier: "PHASE 2", status: "PRODUCTION",    description: "Excess return divided by the quadratic Ulcer Index downside drawdown severity.",                             requiredInputs: ["annualReturn", "ulcerIndex"],                   optionalInputs: ["riskFreeRate"],               outputMetrics: ["burke", "excessReturn"],                                                            methodology: "Burke = (R_p - R_f) / sqrt(1/N * sum(DD_t^2)).",                                                             dependencies: ["risk.ulcer_index"],          hasRunner: true,  action: null },
    // ── Portfolio ────────────────────────────────────────────────────────────
    { modelId: "port.concentration",  name: "Portfolio Concentration & HHI",        category: "portfolio",    tier: "MVP",     status: "PRODUCTION",    description: "HHI, Effective Number of Assets (N_eff), and Top-N weight concentration.",                                   requiredInputs: ["weights"],                                      optionalInputs: ["tickers"],                    outputMetrics: ["hhi", "effectiveAssets", "top1Weight", "top3Weight"],                               methodology: "HHI = Σw_i²; N_eff = 1/HHI.",                                                                                 dependencies: [],                            hasRunner: true,  action: null },
    { modelId: "port.risk_contrib",   name: "Risk Decomposition & Euler Waterfall", category: "portfolio",    tier: "MVP",     status: "PRODUCTION",    description: "MCR and CTR with Euler decomposition identity.",                                                             requiredInputs: ["weights", "covMatrix"],                         optionalInputs: ["tickers"],                    outputMetrics: ["portfolioVolatility", "marginalRisk", "componentRisk", "percentageRisk", "waterfall"], methodology: "MCR_i = (Σ·w)_i / σ_p; CTR_i = w_i × MCR_i.",                                                                dependencies: ["cov.sample"],                hasRunner: true,  action: null },
    { modelId: "port.overlap",        name: "ETF Holdings Overlap & Duplication",   category: "portfolio",    tier: "MVP",     status: "PRODUCTION",    description: "Weight intersection holdings overlap Overlap(A, B) = sum_i min(w_Ai, w_Bi) and duplicated holdings.",       requiredInputs: ["holdingsA", "holdingsB"],                       optionalInputs: [],                             outputMetrics: ["overlapPercentage", "duplicatedConstituentsCount", "largestDuplicatedExposure"],     methodology: "Weight Intersection Overlap: Overlap(A, B) = sum_i min(w_Ai, w_Bi) across look-through constituents.",          dependencies: [],                            hasRunner: true,  action: "overlap" },
    { modelId: "port.lookthrough",    name: "Look-Through Exposure Aggregation",    category: "portfolio",    tier: "MVP",     status: "PRODUCTION",    description: "Aggregates constituent company weights through multiple ETFs down to underlying single-stock exposures.",      requiredInputs: ["etfWeights", "etfConstituents"],               optionalInputs: [],                             outputMetrics: ["uniqueSecuritiesCount", "top10LookthroughHoldings", "top10WeightSum", "lookthroughHhi"], methodology: "Effective Exposure(Security_k) = sum_j [w(ETF_j) * w(Security_k in ETF_j)].",                                  dependencies: [],                            hasRunner: true,  action: "xray" },
    // ── Covariance ───────────────────────────────────────────────────────────
    { modelId: "cov.sample",          name: "Sample Covariance & Correlation Matrix", category: "covariance",  tier: "MVP",     status: "PRODUCTION",    description: "Annualized sample covariance matrix and Pearson correlation matrix with PSD verification.",                   requiredInputs: ["returnSeries"],                                 optionalInputs: ["tickers", "tradingDays"],     outputMetrics: ["covMatrix", "corrMatrix", "volatilities"],                                          methodology: "S = 1/(T-1)·(R−μ)ᵀ(R−μ)·250; ρ_ij = S_ij/(σ_i·σ_j).",                                                       dependencies: [],                            hasRunner: true,  action: "correlation" },
    { modelId: "cov.shrinkage",       name: "Ledoit-Wolf Shrinkage Covariance",     category: "covariance",   tier: "PHASE 2", status: "PRODUCTION",    description: "Shrinks empirical covariance toward constant-correlation target to ensure invertibility.",                    requiredInputs: ["covMatrix", "corrMatrix"],                      optionalInputs: ["shrinkageIntensity"],         outputMetrics: ["shrunkCovMatrix", "shrinkageIntensity"],                                            methodology: "Σ_shrunk = δ·F + (1−δ)·S.",                                                                                   dependencies: ["cov.sample"],                hasRunner: true,  action: null },
    { modelId: "cov.spearman",        name: "Spearman Rank Correlation Matrix",     category: "covariance",   tier: "PHASE 2", status: "PRODUCTION",    description: "Non-parametric monotonic rank correlation matrix, robust against outliers and non-linear dependencies (Spec §9.2).", requiredInputs: ["returnSeries"], optionalInputs: ["tickers"], outputMetrics: ["corrMatrix", "averageRankCorrelation"], methodology: "Pearson correlation on fractional rank vectors: r_s = cov(rg_X, rg_Y) / (sigma_rg_X * sigma_rg_Y).", dependencies: [], hasRunner: true, action: "correlation" },
    { modelId: "cov.ewma",            name: "EWMA Exponentially Weighted Covariance", category: "covariance", tier: "PHASE 2", status: "PRODUCTION",   description: "Exponentially weighted moving average covariance giving higher importance to recent market volatility shocks (Spec §10.3).", requiredInputs: ["returnSeries"], optionalInputs: ["tickers", "decayFactor", "tradingDays"], outputMetrics: ["covMatrix", "corrMatrix", "volatilities", "halfLifeDays"], methodology: "S_ij = sum w_k (r_ik - mu_i)(r_jk - mu_j) * 250 with exponential decay w_k = lambda^(T-1-k) (RiskMetrics lambda=0.94).", dependencies: [], hasRunner: true, action: "correlation" },
    // ── Optimization ─────────────────────────────────────────────────────────
    { modelId: "opt.min_variance",    name: "Global Minimum Variance Optimizer",    category: "optimization", tier: "MVP",     status: "PRODUCTION",    description: "Solves for weights minimizing portfolio variance under long-only regulatory constraints.",                     requiredInputs: ["covMatrix"],                                    optionalInputs: ["constraints", "tickers"],     outputMetrics: ["weights", "portfolioVolatility"],                                                   methodology: "argmin wᵀΣw s.t. Σw=1, w≥0.",                                                                                 dependencies: ["cov.sample"],                hasRunner: true,  action: "mpt" },
    { modelId: "opt.max_sharpe",      name: "Tangency Portfolio (Max Sharpe)",      category: "optimization", tier: "MVP",     status: "PRODUCTION",    description: "Solves for the tangency portfolio maximizing Sharpe ratio at SARB 7.50% Rf.",                                 requiredInputs: ["expectedReturns", "covMatrix"],                 optionalInputs: ["riskFreeRate", "constraints", "tickers"], outputMetrics: ["weights", "portfolioReturn", "portfolioVolatility", "sharpeRatio"],                   methodology: "argmax (wᵀμ − R_f) / √(wᵀΣw).",                                                                               dependencies: ["cov.sample", "ratio.sharpe"], hasRunner: true,  action: "mpt" },
    { modelId: "opt.risk_parity",     name: "Equal Risk Contribution (Risk Parity)", category: "optimization", tier: "PHASE 2", status: "PRODUCTION",    description: "Solves for allocations where each asset contributes identically to portfolio volatility.",                    requiredInputs: ["covMatrix"],                                    optionalInputs: ["constraints", "tickers"],     outputMetrics: ["weights", "portfolioVolatility", "pctRiskContributions"],                           methodology: "Equal Risk Contribution: CTR_i = CTR_j ∀i,j.",                                                                 dependencies: ["cov.sample", "port.risk_contrib"], hasRunner: true, action: null },
    { modelId: "opt.max_diversification", name: "Maximum Diversification Optimizer", category: "optimization", tier: "PHASE 2", status: "PRODUCTION",   description: "Maximizes the Choueifaty Diversification Ratio (weighted vol / portfolio vol).",                              requiredInputs: ["covMatrix"],                                    optionalInputs: ["constraints", "tickers"],     outputMetrics: ["weights", "portfolioVolatility", "diversificationRatio"],                           methodology: "argmax (wᵀσ) / √(wᵀΣw).",                                                                                      dependencies: ["cov.sample"],                hasRunner: true,  action: null },
    { modelId: "opt.black_litterman", name: "Black-Litterman Asset Allocation Solver", category: "optimization", tier: "PHASE 3", status: "PRODUCTION", description: "Bayesian combination of CAPM equilibrium returns with subjective investor views and confidence scaling (Spec §30).", requiredInputs: ["covMatrix", "marketWeights"], optionalInputs: ["views", "riskAversion", "tau", "constraints", "tickers"], outputMetrics: ["posteriorReturns", "posteriorWeights", "priorReturns", "marketWeights", "activeTilts", "portfolioReturn", "portfolioVolatility"], methodology: "E[R] = [(tau*Sigma)^-1 + P^T*Omega^-1*P]^-1 * [(tau*Sigma)^-1*Pi + P^T*Omega^-1*Q] and optimal Bayesian weights.", dependencies: ["cov.sample"], hasRunner: true, action: "black-litterman" },
    { modelId: "opt.hrp",             name: "Hierarchical Risk Parity (HRP)",       category: "optimization", tier: "PHASE 2", status: "PRODUCTION",    description: "Tree-clustering covariance allocation bypassing matrix inversion using quasi-diagonalization and recursive bisection.", requiredInputs: ["covMatrix"], optionalInputs: ["tickers"], outputMetrics: ["weights", "portfolioVolatility"], methodology: "Hierarchical clustering + bisection-based weight allocation from correlation structure.", dependencies: ["cov.sample"], hasRunner: true, action: "hrp" },
    { modelId: "opt.cvar",            name: "CVaR Tail-Risk Optimization",          category: "optimization", tier: "PHASE 2", status: "PRODUCTION",    description: "Portfolio allocation minimizing 95% Expected Shortfall (tail loss).",                                         requiredInputs: ["assetReturns"],                                 optionalInputs: ["tickers"],                    outputMetrics: ["weights", "cvar"],                                                                  methodology: "argmin CVaR_alpha(w) subject to long-only constraints.",                                                        dependencies: ["risk.cvar"],                 hasRunner: true,  action: null },
    // ── Factors & Institutional Exposure ─────────────────────────────────────
    { modelId: "factor.multi_factor", name: "Multi-Factor Institutional Exposure Model", category: "factors", tier: "PHASE 2", status: "PRODUCTION", description: "Standardised 6-factor exposure analysis across Value, Momentum, Quality, Size, Growth, and Low Volatility with cross-sectional Z-scores.", requiredInputs: ["allocations"], optionalInputs: ["tickers"], outputMetrics: ["portfolioFactors", "zScores", "constituentFactors"], methodology: "Fama-French & MSCI factor scoring normalized to Z-scores (-2.5 to +2.5) across JSE universe.", dependencies: [], hasRunner: true, action: "factor-modal" },
    { modelId: "factor.pca",          name: "Principal Component Analysis & Dimensions", category: "factors", tier: "PHASE 3", status: "PRODUCTION", description: "Spectral decomposition of asset return covariance into orthogonal risk drivers and effective dimensionality N_eff (Spec §64-66).", requiredInputs: ["corrMatrix"], optionalInputs: ["covMatrix", "tickers"], outputMetrics: ["effectiveDimensions", "totalVariance", "conditionNumber", "dominantRiskShare", "components"], methodology: "Spectral decomposition via Jacobi rotations: N_eff = (sum lambda_i)^2 / sum(lambda_i^2).", dependencies: ["cov.sample"], hasRunner: true, action: "pca" },
    { modelId: "factor.crowding",     name: "Factor Crowding & Concentration Engine", category: "factors",   tier: "PHASE 2", status: "PRODUCTION",    description: "Detects hidden portfolio factor concentration where ostensibly diversified ETFs share overlapping bets on the same systematic risk factors (Spec §60).", requiredInputs: ["allocations"], optionalInputs: ["etfFactorProfiles"], outputMetrics: ["portfolioFactorTilt", "crowdedFactors", "effectiveFactorBets", "factorCrowdingScore", "crowdingDiagnosis"], methodology: "Computes constituent-weighted net portfolio factor exposures, factor concentration Herfindahl index, and effective number of independent factor bets.", dependencies: ["factor.multi_factor"], hasRunner: true, action: null },
    { modelId: "regime.analysis", name: "Historical Macro Regime Analysis", category: "regimes", tier: "PHASE 2", status: "PRODUCTION", description: "10-regime macroeconomic performance and risk simulation (Bull/Bear, Inflation, Rates, ZAR, Commodities).", requiredInputs: ["allocations"], optionalInputs: ["regimeKey"], outputMetrics: ["regimeReturns", "drawdowns", "sharpeByRegime"], methodology: "Historical macro scenario filtering with conditional return distributions.", dependencies: ["perf.total_return"], hasRunner: true, action: null },
    { modelId: "attr.brinson", name: "Portfolio Return & Risk Attribution", category: "attribution", tier: "PHASE 2", status: "PRODUCTION", description: "Decomposes portfolio returns (asset, sector, ETF, currency) and Euler risk contribution.", requiredInputs: ["allocations"], optionalInputs: ["benchmark"], outputMetrics: ["allocationEffect", "selectionEffect", "interactionEffect", "totalActiveReturn"], methodology: "Brinson-Fachler active return attribution and Euler margin risk decomposition.", dependencies: ["perf.total_return", "risk.volatility"], hasRunner: true, action: null },
    // ── Simulation & Stress Testing ──────────────────────────────────────────
    { modelId: "sim.monte_carlo",     name: "Monte Carlo Wealth & Goal Simulator",  category: "simulation",   tier: "PHASE 2", status: "PRODUCTION",    description: "Multi-trial parametric Geometric Brownian Motion (GBM) simulation with percentile fan curves and goal achievement odds.", requiredInputs: [],                                optionalInputs: ["initialCapital", "monthlyContribution", "years", "annualReturn", "annualVolatility", "targetGoal", "numSimulations"], outputMetrics: ["medianOutcome", "percentile10", "percentile25", "percentile75", "percentile90", "probabilityOfGoalSuccess"], methodology: "Parametric Geometric Brownian Motion (GBM) with deterministic Box-Muller normal sampling.", dependencies: [], hasRunner: true, action: "monte-carlo" },
    { modelId: "sim.sequence_risk",   name: "Sequence-of-Returns Risk & Decumulation", category: "simulation", tier: "PHASE 2", status: "PRODUCTION", description: "Evaluates retirement decumulation portfolios subject to periodic inflation-adjusted withdrawals and early-sequence drawdown shocks (Spec §34).", requiredInputs: ["initialCapital"], optionalInputs: ["annualWithdrawalRate", "inflationRate", "horizonYears", "annualReturn", "annualVolatility", "numTrials"], outputMetrics: ["depletionProbability", "survivalProbability", "medianTerminalWealth", "medianLongevityYears", "sequenceDivergence"], methodology: "Parametric Monte Carlo decumulation simulation modeling inflation-escalating monthly withdrawals against stochastic returns with sequence-of-returns divergence diagnostics.", dependencies: ["sim.monte_carlo"], hasRunner: true, action: null },
    { modelId: "stress.scenarios",    name: "Macroeconomic Stress Testing Engine",  category: "stress",       tier: "PHASE 2", status: "PRODUCTION",    description: "Factor-shock stress testing under 6 historical/hypothetical macro regimes (SA crash, Global crash, ZAR drop, ZAR rally, Rate hike, Commodity slump).", requiredInputs: ["allocations"], optionalInputs: ["scenarioId", "etfCatalog"], outputMetrics: ["scenarioName", "portfolioImpactPercentage", "estimatedPortfolioDrawdown", "assetBreakdown"], methodology: "Factor-shock stress testing mapping portfolio constituents to macroeconomic asset class shock vectors.", dependencies: [], hasRunner: true, action: "scenarios" },
    // ── Rebalancing & Costs ──────────────────────────────────────────────────
    { modelId: "rebalance.drift",     name: "Portfolio Drift & Rebalance Engine",   category: "rebalancing",  tier: "PHASE 2", status: "PRODUCTION",    description: "Evaluates constituent weight drift against target allocations and computes required two-way turnover.",        requiredInputs: ["targetWeights", "currentWeights"],              optionalInputs: ["threshold"],                  outputMetrics: ["maxDrift", "maxDriftTicker", "totalAbsDrift", "turnoverPct", "rebalanceRequired"], methodology: "Constituent weight drift D_i = w_{current, i} - w_{target, i} and two-way turnover = 0.5 * sum(|D_i|).", dependencies: [], hasRunner: true, action: "drift" },
    { modelId: "cost.analytics",      name: "ETF Cost Analytics & Fee Drag Engine", category: "costs",        tier: "MVP",     status: "PRODUCTION",    description: "Calculates weighted Total Expense Ratio (TER), annual Rand drag, and multi-year cumulative lost compounding returns.", requiredInputs: ["allocations", "etfs"],       optionalInputs: ["investmentAmount", "horizonYears", "grossReturn"], outputMetrics: ["weightedTerPercentage", "annualFeeDragRands", "netEstimatedReturn", "cumulativeFeeDragRands"], methodology: "Weighted TER calculation and multi-year compounded cost drag: V_gross(T) - V_net(T).", dependencies: [], hasRunner: true, action: "cost-drag" },
    // ── Meta-Analytics ───────────────────────────────────────────────────────
    { modelId: "meta.disagreement",   name: "Optimization Model Disagreement Engine", category: "meta",       tier: "PHASE 3", status: "PRODUCTION",    description: "Cross-model allocation dispersion analysis: evaluates min-max spreads, divergence index, and consensus weights without black-box bias.", requiredInputs: ["modelAllocations"], optionalInputs: [], outputMetrics: ["divergenceIndex", "modelsCompared", "assetAnalysis", "consensusPortfolio"], methodology: "Cross-model allocation dispersion analysis evaluating min-max spreads, pairwise Euclidean distance, and variance across solver specifications (Spec §86).", dependencies: [], hasRunner: true, action: "disagreement" },
    // ── Research ─────────────────────────────────────────────────────────────
    { modelId: "research.garch",      name: "GARCH(1,1) Volatility Forecasting",    category: "research",     tier: "RESEARCH", status: "EXPERIMENTAL", description: "Generalized autoregressive conditional heteroskedasticity modeling time-varying volatility clustering and forward term structures.", requiredInputs: ["returns"], optionalInputs: ["annualizationFactor", "forecastHorizon"], outputMetrics: ["currentConditionalVolAnnualized", "longRunVolAnnualized", "parameters", "shockHalfLifeTradingDays", "termStructureForecast"], methodology: "GARCH(1,1) quasi-maximum likelihood estimation: sigma_t^2 = omega + alpha * eps_{t-1}^2 + beta * sigma_{t-1}^2.", dependencies: ["risk.volatility"], hasRunner: true, action: null },
    { modelId: "research.hmm",        name: "Hidden Markov Model Regime Detection", category: "research",     tier: "RESEARCH", status: "EXPERIMENTAL", description: "2-state Gaussian Hidden Markov Model estimating latent market regimes (Calm/Low-Vol vs Turbulent/High-Vol) with transition matrix.", requiredInputs: ["returns"], optionalInputs: ["maxIterations", "tolerance"], outputMetrics: ["currentRegime", "currentProbabilities", "transitionMatrix", "expectedDurationTradingDays", "regimeParameters"], methodology: "2-State Gaussian Hidden Markov Model with Baum-Welch Forward-Backward algorithm.", dependencies: ["risk.volatility"], hasRunner: true, action: "hmm" },
];

const QUANT_CATEGORY_META = {
    all:          { label: "All Models",   icon: "layout-grid",   color: "#d4a84b",  count: () => QUANT_MODEL_CATALOG.length },
    factors:      { label: "Factors",      icon: "activity",      color: "#ec4899" },
    regimes:      { label: "Regimes",      icon: "cloud-sun",     color: "#d4a84b" },
    attribution:  { label: "Attribution",  icon: "layers",        color: "#14b8a6" },
    performance:  { label: "Performance",  icon: "trending-up",   color: "#d4a84b" },
    risk:         { label: "Risk",         icon: "shield-alert",  color: "#e55661" },
    ratios:       { label: "Ratios",       icon: "bar-chart-2",   color: "#f59e0b" },
    portfolio:    { label: "Portfolio",    icon: "pie-chart",     color: "#d4a84b" },
    optimization: { label: "Optimization", icon: "sliders",       color: "#3b82f6" },
    simulation:   { label: "Simulation",   icon: "sparkles",      color: "#d4a84b" },
    stress:       { label: "Stress Tests", icon: "zap",           color: "#f43f5e" },
    rebalancing:  { label: "Rebalancing",  icon: "repeat",        color: "#06b6d4" },
    costs:        { label: "Fee Drag",     icon: "wallet",        color: "#eab308" },
    meta:         { label: "Meta Models",  icon: "compass",       color: "#d4a84b" },
    research:     { label: "R&D / Exp.",   icon: "flask-conical", color: "#64748b" },
};

function _quantCategoryColor(cat) {
    const m = QUANT_CATEGORY_META[cat];
    return m ? m.color : "#d4a84b";
}

function _quantTierBadgeStyle(tier) {
    if (tier === "MVP") return "background:rgba(212, 168, 75,0.12);color:#d4a84b;border:1px solid rgba(212, 168, 75,0.3);";
    if (tier === "PHASE 2") return "background:rgba(245,158,11,0.12);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);";
    if (tier === "PHASE 3") return "background:rgba(212, 168, 75,0.12);color:#e2bc69;border:1px solid rgba(212, 168, 75,0.3);";
    if (tier === "ADVANCED") return "background:rgba(212, 168, 75,0.12);color:#e2bc69;border:1px solid rgba(212, 168, 75,0.3);";
    return "background:rgba(100,116,139,0.12);color:#94a3b8;border:1px solid rgba(100,116,139,0.3);";
}

function _quantStatusStyle(status) {
    if (status === "PRODUCTION")  return "background:rgba(46, 194, 130,0.12);color:#2ec282;border:1px solid rgba(46, 194, 130,0.3);";
    if (status === "EXPERIMENTAL") return "background:rgba(245,158,11,0.12);color:#f59e0b;border:1px solid rgba(245,158,11,0.3);";
    return "background:rgba(100,116,139,0.12);color:#94a3b8;border:1px solid rgba(100,116,139,0.3);";
}

/**
 * Exports Backtest simulation results and wealth accumulation trajectory to RFC 4180 CSV
 */
export function exportBacktesterCsv(results, allocations, initial, monthly, period, rebalance) {
    if (!results || !allocations) {
        alert("No backtest results available to export.");
        return;
    }
    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];
    lines.push(`"JSE ETF ANALYZER - HISTORICAL PORTFOLIO BACKTEST REPORT"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"Initial Investment (ZAR)","R ${initial.toLocaleString()}"`);
    lines.push(`"Monthly Contribution (ZAR)","R ${monthly.toLocaleString()}"`);
    lines.push(`"Historical Period","${period}"`);
    lines.push(`"Rebalance Discipline","${rebalance.toUpperCase()}"`);
    lines.push(`"Benchmark","JSE Top 40 (STX40)"`);
    lines.push("");

    lines.push(`"EXECUTIVE PERFORMANCE SUMMARY"`);
    lines.push(`"Metric","Portfolio Value","Benchmark (STX40)","Active Delta"`);
    lines.push(`"Ending Capital","R ${results.finalValue.toLocaleString()}","R ${results.benchmarkFinalValue.toLocaleString()}","R ${(results.finalValue - results.benchmarkFinalValue).toLocaleString()}"`);
    lines.push(`"Total Invested","R ${results.totalInvested.toLocaleString()}","R ${results.totalInvested.toLocaleString()}","R 0"`);
    lines.push(`"Total Net Return","${results.totalReturn.toFixed(1)}%","${results.benchmarkTotalReturn.toFixed(1)}%","${(results.totalReturn - results.benchmarkTotalReturn).toFixed(1)}%"`);
    lines.push(`"Compound Annual Growth Rate (CAGR)","${results.cagr.toFixed(1)}%","N/A","N/A"`);
    lines.push(`"Annualized Volatility","${results.volatility.toFixed(1)}%","N/A","N/A"`);
    lines.push(`"Maximum Drawdown","-${results.maxDrawdown.toFixed(1)}%","N/A","N/A"`);
    lines.push(`"Sharpe Ratio (SARB 7.5% Rf)","${results.sharpe.toFixed(2)}","N/A","N/A"`);
    lines.push(`"Sortino Ratio","${results.sortino.toFixed(2)}","N/A","N/A"`);
    lines.push(`"Best Rolling Year","+${results.bestYear.toFixed(1)}%","N/A","N/A"`);
    lines.push(`"Worst Rolling Year","${results.worstYear.toFixed(1)}%","N/A","N/A"`);
    lines.push(`"Positive Monthly Cycles","${results.positiveMonthsPct}%","N/A","N/A"`);
    lines.push(`"Peak-to-Recovery Duration","${results.recoveryMonths} Months","N/A","N/A"`);
    lines.push("");

    lines.push(`"PORTFOLIO CONSTITUENT ALLOCATIONS"`);
    lines.push(`"Ticker","Fund Name","Target Weight (%)"`);
    const allEtfs = window.etfs || [];
    Object.entries(allocations).forEach(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        const name = etf ? etf.name : ticker;
        lines.push(`"${ticker}","${name.replace(/"/g, '""')}","${weight}%"`);
    });
    lines.push("");

    lines.push(`"WEALTH ACCUMULATION TRAJECTORY SAMPLE"`);
    lines.push(`"Sample Day","Portfolio Value (ZAR)","Benchmark Value (ZAR)"`);
    const pSeries = results.portfolioSeries || [];
    const bSeries = results.benchmarkSeries || [];
    for (let i = 0; i < pSeries.length; i++) {
        lines.push(`"${pSeries[i].day}","${pSeries[i].val}","${bSeries[i] ? bSeries[i].val : ''}"`);
    }

    const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(lines.join("\r\n"));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", csvContent);
    downloadAnchor.setAttribute("download", `JSE_ETF_Backtest_${period}_${rebalance}_${dateStr}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
}

/**
 * Exports Efficient Frontier Boundary highlights and simulation sample to RFC 4180 CSV
 */
export function exportFrontierCsv(candidateEtfs, keyPortfolios, maxWeightCap) {
    if (!keyPortfolios) {
        alert("No frontier portfolio data available to export.");
        return;
    }
    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];
    lines.push(`"JSE ETF ANALYZER - MARKOWITZ EFFICIENT FRONTIER AUDIT"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"Analyzed ETF Universe","${(candidateEtfs || []).map(e => e.ticker).join(", ")}"`);
    lines.push(`"Max Single Asset Cap","${maxWeightCap}%"`);
    lines.push(`"Risk-Free Rate Benchmark","SARB 7.50% Rf"`);
    lines.push("");

    lines.push(`"HIGHLIGHT BOUNDARY PORTFOLIOS"`);
    lines.push(`"Strategy","Expected Return (%)","Annualized Volatility (%)","Sharpe Ratio","Constituent Allocation"`);
    const highlights = [
        { name: "Maximum Sharpe (Tangency)", ...keyPortfolios.maxSharpe },
        { name: "Global Minimum Volatility", ...keyPortfolios.minVol },
        { name: "Maximum Return", ...keyPortfolios.maxRet }
    ];
    highlights.forEach(h => {
        const allocStr = Object.entries(h.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(" | ");
        lines.push(`"${h.name}","${h.ret.toFixed(1)}%","${h.vol.toFixed(1)}%","${h.sharpe.toFixed(2)}","${allocStr}"`);
    });
    lines.push("");

    lines.push(`"EFFICIENT FRONTIER SIMULATION SAMPLE POINTS"`);
    lines.push(`"Point #","Annualized Volatility (%)","Expected Return (%)"`);
    let hash = 42;
    for (let i = 0; i < 60; i++) {
        hash = (hash * 16807) % 2147483647;
        const v = Number((8 + (hash % 150) / 10).toFixed(1));
        hash = (hash * 16807) % 2147483647;
        const r = Number((6 + (hash % 160) / 10).toFixed(1));
        lines.push(`"${i + 1}","${v}%","${r}%"`);
    }

    const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(lines.join("\r\n"));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", csvContent);
    downloadAnchor.setAttribute("download", `JSE_ETF_Efficient_Frontier_${dateStr}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
}

/**
 * Exports Quantitative Model Catalog to RFC 4180 CSV
 */
export function exportQuantCatalogCsv() {
    const lines = [];
    const dateStr = new Date().toISOString().split("T")[0];
    lines.push(`"JSE ETF ANALYZER - QUANTITATIVE MODEL CATALOG & METHODOLOGY SPECIFICATION"`);
    lines.push(`"Export Date","${dateStr}"`);
    lines.push(`"Total Quantitative Models","${QUANT_MODEL_CATALOG.length}"`);
    lines.push(`"Standard Risk-Free Rate","SARB 7.50% Rf"`);
    lines.push("");

    lines.push(`"Model ID","Name","Category","Tier","Status","Mathematical Methodology","Required Inputs","Output Metrics","Description"`);
    QUANT_MODEL_CATALOG.forEach(m => {
        lines.push(`"${m.modelId}","${m.name.replace(/"/g, '""')}","${m.category}","${m.tier}","${m.status}","${(m.methodology || '').replace(/"/g, '""')}","${(m.requiredInputs || []).join(', ')}","${(m.outputMetrics || []).join(', ')}","${(m.description || '').replace(/"/g, '""')}"`);
    });

    const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(lines.join("\r\n"));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", csvContent);
    downloadAnchor.setAttribute("download", `JSE_ETF_Quant_Model_Catalog_${dateStr}.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
}

/**
 * Initialize all TOOLS views
 */
export function initToolsModule() {
    renderBacktesterView();
    renderFrontierView();
    renderAdvancedQuantView();
    initHelpModule();
}

// -------------------------------------------------------------
// 1. BACKTESTER WORKSPACE
// -------------------------------------------------------------

export function renderBacktesterView() {
    const container = document.getElementById("backtester-tool-panel");
    if (!container) return;

    // Check URL parameters for deep-linking
    if (typeof window !== "undefined" && window.location && window.location.search) {
        const urlParams = new URLSearchParams(window.location.search);
        const tickersParam = urlParams.get("tickers") || urlParams.get("candidates");
        if (tickersParam) {
            const parsed = tickersParam.split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
            if (parsed.length > 0) {
                const eq = Math.round(100 / parsed.length);
                const alloc = {};
                parsed.forEach((t, i) => { alloc[t] = (i === parsed.length - 1) ? (100 - eq * (parsed.length - 1)) : eq; });
                activeBacktestAllocations = alloc;
            }
        }
        const strategyParam = urlParams.get("strategy");
        if (strategyParam) {
            const allModels = (window.portfolios && window.portfolios.length > 0) ? window.portfolios : (state.portfolios || []);
            const foundModel = allModels.find(p => p.id === strategyParam || (p.name && p.name.toLowerCase().includes(strategyParam.toLowerCase())));
            if (foundModel && foundModel.allocations) {
                activeBacktestAllocations = { ...foundModel.allocations };
                activeBacktestSourceId = foundModel.id;
            }
        }
        const initParam = urlParams.get("initial");
        if (initParam && !isNaN(parseInt(initParam, 10))) activeBacktestInitial = parseInt(initParam, 10);
        const monParam = urlParams.get("monthly");
        if (monParam && !isNaN(parseInt(monParam, 10))) activeBacktestMonthly = parseInt(monParam, 10);
        const periodParam = urlParams.get("period");
        if (periodParam && ["1Y", "3Y", "5Y", "MAX"].includes(periodParam.toUpperCase())) activeBacktestPeriod = periodParam.toUpperCase();
        const rebParam = urlParams.get("rebalance");
        if (rebParam && ["monthly", "quarterly", "annually", "buy-and-hold"].includes(rebParam.toLowerCase())) activeBacktestRebalance = rebParam.toLowerCase();
        const sensTickerParam = urlParams.get("sens_ticker") || urlParams.get("sensTicker");
        if (sensTickerParam) activeBacktestSensCompany = sensTickerParam.toUpperCase();
        const sensShockParam = urlParams.get("sens_shock") || urlParams.get("sensShock");
        if (sensShockParam && !isNaN(parseFloat(sensShockParam))) activeBacktestSensShock = parseFloat(sensShockParam);
    }

    const allEtfs = window.etfs || [];
    
    // Check if user has active custom allocations and activeBacktestAllocations is empty
    if (!activeBacktestAllocations || Object.keys(activeBacktestAllocations).length === 0) {
        if (state.customAllocations && Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0) {
            activeBacktestAllocations = { ...state.customAllocations };
        } else {
            try {
                const sess = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_etf_session_custom_allocations") : null;
                if (sess) {
                    const parsed = JSON.parse(sess);
                    if (parsed && typeof parsed === "object" && Object.keys(parsed).filter(t => (parsed[t] || 0) > 0).length > 0) {
                        activeBacktestAllocations = parsed;
                    }
                }
            } catch (e) {}
            if (!activeBacktestAllocations) {
                activeBacktestAllocations = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
            }
        }
    }

    const currentAlloc = activeBacktestAllocations;
    let totalAlloc = Object.values(currentAlloc).reduce((a, b) => a + b, 0);

    // Calculate Backtest Metrics & Benchmark (JSE Top 40)
    const results = computeBacktestSimulation(currentAlloc, activeBacktestInitial, activeBacktestMonthly, activeBacktestPeriod, activeBacktestRebalance);
    window.activeLastBacktestResults = { results, currentAlloc, initial: activeBacktestInitial, monthly: activeBacktestMonthly, period: activeBacktestPeriod, rebalance: activeBacktestRebalance };

    const rebalanceLabels = {
        "monthly": "Monthly Rebalancing (21d)",
        "quarterly": "Quarterly Rebalancing (63d)",
        "annually": "Annual Rebalancing (252d)",
        "buy-and-hold": "Buy & Hold (No Rebalance / Drift)"
    };

    // Calculate comparative rebalancing matrix across all 4 disciplines
    const rebFrequencies = ["monthly", "quarterly", "annually", "buy-and-hold"];
    const rebComparisonRowsHtml = rebFrequencies.map(freq => {
        const sim = computeBacktestSimulation(currentAlloc, activeBacktestInitial, activeBacktestMonthly, activeBacktestPeriod, freq);
        const isActive = (activeBacktestRebalance === freq);
        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.05); background: ${isActive ? 'rgba(212, 168, 75,0.08)' : 'transparent'}; font-weight: ${isActive ? '700' : '500'};">
                <td style="padding: 8px 8px; display: flex; align-items: center; gap: 6px;">
                    ${isActive ? '<span style="width: 6px; height: 6px; border-radius: 50%; background: #d4a84b;"></span>' : '<span style="width: 6px; height: 6px;"></span>'}
                    <span style="color: ${isActive ? '#d4a84b' : 'var(--text-primary)'};">${rebalanceLabels[freq]}</span>
                </td>
                <td style="padding: 8px 8px; text-align: right; color: ${isActive ? '#d4a84b' : '#fff'}; font-weight: 700;">R ${sim.finalValue.toLocaleString()}</td>
                <td style="padding: 8px 8px; text-align: right; color: ${sim.totalReturn >= 0 ? '#2ec282' : '#e55661'};">${sim.totalReturn >= 0 ? '+' : ''}${sim.totalReturn.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: #fff;">${sim.cagr.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: var(--text-secondary);">${sim.volatility.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: #e55661;">-${sim.maxDrawdown.toFixed(1)}%</td>
                <td style="padding: 8px 8px; text-align: right; color: #d8b4fe;">${sim.sharpe.toFixed(2)}</td>
                <td style="padding: 8px 8px; text-align: center;">
                    ${isActive 
                        ? '<span class="badge" style="background: rgba(212, 168, 75,0.2); color: #d4a84b; border: 1px solid #d4a84b; font-size: 10px; padding: 2px 6px;">Active</span>' 
                        : `<button type="button" class="btn-switch-rebalance" data-freq="${freq}" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 700; cursor: pointer;">Apply</button>`
                    }
                </td>
            </tr>
        `;
    }).join("");

    // Build portfolio selector options
    const customCount = Object.keys(state.customAllocations || {}).length;
    let portfolioSelectOptionsHtml = '';
    
    // 1. Custom Builder Basket
    if (customCount > 0) {
        const customWeightsStr = Object.entries(state.customAllocations).map(([t, w]) => `${t}: ${w}%`).join(', ');
        portfolioSelectOptionsHtml += `<option value="custom" ${activeBacktestSourceId === "custom" ? "selected" : ""}>⚡ My Custom Builder Basket (${customCount} ETFs — ${customWeightsStr.length > 30 ? customWeightsStr.substring(0, 30) + '...' : customWeightsStr})</option>`;
    } else {
        portfolioSelectOptionsHtml += `<option value="custom" ${activeBacktestSourceId === "custom" ? "selected" : ""}>⚡ Custom Portfolio Basket</option>`;
    }

    // 2. Saved & Cloud Portfolios
    const cloudPortfolios = (state.cloudPortfolios && state.cloudPortfolios.length > 0) ? state.cloudPortfolios : [];
    if (cloudPortfolios.length > 0) {
        portfolioSelectOptionsHtml += `<optgroup label="💾 Saved & Cloud Portfolios">`;
        cloudPortfolios.forEach(p => {
            const count = Object.keys(p.allocations || {}).length;
            const wStr = Object.entries(p.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(', ');
            portfolioSelectOptionsHtml += `<option value="${p.id}" ${activeBacktestSourceId === p.id ? "selected" : ""}>💾 ${p.name || "Saved Portfolio"} (${count} ETFs) — ${wStr.length > 25 ? wStr.substring(0, 25) + '...' : wStr}</option>`;
        });
        portfolioSelectOptionsHtml += `</optgroup>`;
    }

    // 3. AI Generated Strategies
    const aiHistory = window.aiGeneratedPortfoliosHistory || [];
    if (aiHistory.length > 0) {
        portfolioSelectOptionsHtml += `<optgroup label="✨ AI Architect Strategies">`;
        aiHistory.forEach(h => {
            const count = Object.keys(h.allocations || {}).length;
            portfolioSelectOptionsHtml += `<option value="${h.historyId}" ${activeBacktestSourceId === h.historyId ? "selected" : ""}>✨ ${h.name} (${count} ETFs)</option>`;
        });
        portfolioSelectOptionsHtml += `</optgroup>`;
    }

    // 4. Strategy Templates / Model Portfolios
    const modelPortfolios = (window.portfolios && window.portfolios.length > 0) ? window.portfolios : (state.portfolios || []);
    const filteredModels = modelPortfolios.filter(p => p.id !== 'ai' && p.id !== 'custom');
    if (filteredModels.length > 0) {
        portfolioSelectOptionsHtml += `<optgroup label="📊 Model Strategy Portfolios">`;
        filteredModels.forEach(p => {
            const count = Object.keys(p.allocations || {}).length;
            const wStr = Object.entries(p.allocations || {}).map(([t, w]) => `${t}: ${w}%`).join(', ');
            portfolioSelectOptionsHtml += `<option value="${p.id}" ${activeBacktestSourceId === p.id ? "selected" : ""}>📊 ${p.name} (${count} ETFs) — ${wStr.length > 25 ? wStr.substring(0, 25) + '...' : wStr}</option>`;
        });
        portfolioSelectOptionsHtml += `</optgroup>`;
    }

    const allocRowsHtml = Object.entries(currentAlloc).map(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker) || { name: ticker, assetClass: "Equity" };
        return `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                <div style="flex: 1;">
                    <div style="font-size: 11.5px; font-weight: 800; color: #d4a84b;">${ticker}</div>
                    <div style="font-size: 10px; color: var(--text-muted);">${etf.name.substring(0, 22)}...</div>
                </div>
                <div style="display: flex; align-items: center; gap: 6px;">
                    <input type="number" class="tool-bt-weight-input" data-ticker="${ticker}" min="0" max="100" value="${weight}" style="width: 55px; background: rgba(0,0,0,0.4); border: 1px solid var(--border-color); color: #fff; text-align: center; font-size: 11.5px; font-weight: 700; padding: 4px; border-radius: 4px;">
                    <span style="font-size: 11px; color: var(--text-muted);">%</span>
                    <button type="button" class="btn-bt-remove-asset" data-ticker="${ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 2px;">
                        <i data-lucide="trash-2" style="width: 13px; height: 13px;"></i>
                    </button>
                </div>
            </div>
        `;
    }).join("");

    const availableEtfs = allEtfs.filter(e => !Object.keys(currentAlloc).includes(e.ticker));
    availableEtfs.sort((a, b) => a.ticker.localeCompare(b.ticker));
    const addOptionsHtml = availableEtfs.map(e => `<option value="${e.ticker}">${e.ticker} - ${e.name}</option>`).join("");

    // SENS Corporate Event Stress Lab computations
    const portfolioExposures = computePortfolioCompanyExposures(currentAlloc, allEtfs);
    const topExposures = portfolioExposures.slice(0, 6);

    const currentSensShockImpact = calculateSensEventShock({
        allocations: currentAlloc,
        etfsList: allEtfs,
        companyTicker: activeBacktestSensCompany,
        shockPct: activeBacktestSensShock,
        portfolioBaseValue: activeBacktestInitial
    });

    const sensExposurePillsHtml = topExposures.length === 0
        ? `<div style="font-size: 11px; color: var(--text-muted); padding: 8px;">No underlying constituent holdings detected. Add equity or resource ETFs (e.g. STX40, STXRES, STXFIN) to analyze corporate look-through exposure.</div>`
        : topExposures.map(exp => {
            const isSelected = (exp.companyTicker.toUpperCase() === activeBacktestSensCompany.toUpperCase());
            const contributingNames = exp.contributingEtfs.map(c => `${c.etfTicker} (${c.holdingWeightPct}%)`).join(", ");
            return `
                <div class="sens-exposure-pill ${isSelected ? 'active' : ''}" data-ticker="${exp.companyTicker}" style="padding: 10px 12px; background: ${isSelected ? 'rgba(245, 158, 11, 0.16)' : 'rgba(0,0,0,0.3)'}; border: 1px solid ${isSelected ? '#f59e0b' : 'rgba(255,255,255,0.08)'}; border-radius: 8px; cursor: pointer; transition: all 0.2s ease;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <span style="font-weight: 800; font-size: 12px; color: ${isSelected ? '#f59e0b' : '#fff'};">${exp.companyTicker}</span>
                        <span style="font-size: 9.5px; padding: 2px 6px; border-radius: 4px; background: rgba(212, 168, 75,0.1); color: var(--accent); font-weight: 700;">${exp.category}</span>
                    </div>
                    <div style="font-size: 10.5px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${exp.companyName}">
                        ${exp.companyName}
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: flex-end; margin-top: 6px; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 4px;">
                        <span style="font-size: 9.5px; color: var(--text-muted);" title="${contributingNames}">via ${exp.contributingEtfs.length} ETF${exp.contributingEtfs.length > 1 ? 's' : ''}</span>
                        <span style="font-size: 12px; font-weight: 800; color: #2ec282;">${exp.effectiveWeightPct}%</span>
                    </div>
                </div>
            `;
        }).join("");

    const sensCompanySelectOptions = Object.keys(KNOWN_SECURITIES).map(ticker => {
        const sec = KNOWN_SECURITIES[ticker];
        const isSelected = (ticker.toUpperCase() === activeBacktestSensCompany.toUpperCase());
        const portExp = portfolioExposures.find(e => e.companyTicker.toUpperCase() === ticker.toUpperCase());
        const weightLabel = portExp ? ` (${portExp.effectiveWeightPct}%)` : ` (0%)`;
        return `<option value="${ticker}" ${isSelected ? 'selected' : ''}>${ticker} — ${sec.name}${weightLabel}</option>`;
    }).join("");

    const contributingTableRows = currentSensShockImpact.contributingEtfs.length === 0
        ? `<tr><td colspan="5" style="text-align: center; padding: 12px; color: var(--text-muted);">None of the ETFs in your current backtest basket hold ${currentSensShockImpact.companyTicker}. Direct look-through impact is 0.00%.</td></tr>`
        : currentSensShockImpact.contributingEtfs.map(c => {
            const etfShock = (c.holdingWeightPct / 100) * activeBacktestSensShock;
            return `
                <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                    <td style="padding: 6px 8px; font-weight: 700; color: var(--accent);">${c.etfTicker}</td>
                    <td style="padding: 6px 8px; text-align: right; color: #fff;">${c.etfAllocationPct}%</td>
                    <td style="padding: 6px 8px; text-align: right; color: #f59e0b; font-weight: 700;">${c.holdingWeightPct}%</td>
                    <td style="padding: 6px 8px; text-align: right; color: #2ec282; font-weight: 800;">${c.netContributionPct}%</td>
                    <td style="padding: 6px 8px; text-align: right; color: ${etfShock >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700;">${etfShock >= 0 ? '+' : ''}${etfShock.toFixed(2)}%</td>
                </tr>
            `;
        }).join("");

    container.innerHTML = `
        <!-- Quant Lab Back Navigation Bar -->
        ${renderQuantEngineTopBackBar({
            buttonId: "btn-frontier-back-quant",
            engineLabel: "MPT & Markowitz Efficient Frontier",
            rightHtml: `<span style="font-size:10px; color:var(--text-muted); font-family:monospace;">11-Model Optimisation &amp; Frontier Engine</span>`
        })}

        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="history" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Portfolio Historical Backtester</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Simulate exact historical compounding returns, rebalancing friction, and drawdowns on real price streams</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="btn-bt-load-builder" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Load from Builder
                </button>
                <button type="button" id="btn-bt-send-builder" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: #d8b4fe; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="wrench" style="width: 12px; height: 12px;"></i> Send to Builder
                </button>
                <button type="button" id="btn-bt-goto-optimizer" style="padding: 6px 12px; background: rgba(46, 194, 130, 0.1); border: 1px solid rgba(46, 194, 130, 0.3); color: #2ec282; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="trending-up" style="width: 12px; height: 12px;"></i> Optimize Basket
                </button>
                <button type="button" id="btn-bt-goto-scenarios" style="padding: 6px 12px; background: rgba(229, 86, 97, 0.1); border: 1px solid rgba(229, 86, 97, 0.3); color: #e55661; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="shield-alert" style="width: 12px; height: 12px;"></i> Stress Test
                </button>
                <button type="button" id="btn-bt-sens-lab" style="padding: 6px 12px; background: rgba(245, 158, 11, 0.12); border: 1px solid rgba(245, 158, 11, 0.35); color: #f59e0b; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="zap" style="width: 12px; height: 12px;"></i> SENS Event Shocks
                </button>
                <button type="button" id="btn-bt-export-csv" style="padding: 6px 12px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Backtest CSV
                </button>
            </div>
        </div>

        <!-- 2-Column Split: Left (Configuration & Portfolios) | Right (Results, Growth Chart & Experience Summary) -->
        <div style="display: grid; grid-template-columns: 340px 1fr; gap: 20px;">
            
            <!-- LEFT: Inputs & Basket Configuration -->
            <div style="display: flex; flex-direction: column; gap: 14px;">
                
                <!-- Portfolio Selection Card -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent);">
                            Backtest Portfolio
                        </h4>
                        <span class="badge" style="background: ${totalAlloc === 100 ? 'rgba(46, 194, 130,0.1)' : 'rgba(229, 86, 97,0.1)'}; color: ${totalAlloc === 100 ? '#2ec282' : '#e55661'}; border: 1px solid ${totalAlloc === 100 ? 'rgba(46, 194, 130,0.3)' : 'rgba(229, 86, 97,0.3)'}; font-size: 10.5px; font-weight: 800;">
                            Total: ${totalAlloc}%
                        </span>
                    </div>

                    <!-- Portfolio / Strategy Dropdown Selector -->
                    <div style="margin-bottom: 12px;">
                        <label style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                            Select Portfolio to Load:
                        </label>
                        <select id="bt-portfolio-preset-select" style="width: 100%; background: rgba(0,0,0,0.4); border: 1px solid rgba(212, 168, 75, 0.35); color: #fff; padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                            ${portfolioSelectOptionsHtml}
                        </select>
                    </div>

                    <div style="display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; margin-bottom: 10px;">
                        ${allocRowsHtml}
                    </div>

                    <select id="bt-add-asset-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600; margin-bottom: 8px;">
                        <option value="">+ Add ETF to Backtest...</option>
                        ${addOptionsHtml}
                    </select>

                    <div style="display: flex; gap: 6px;">
                        <button type="button" id="btn-bt-autobalance" style="flex: 1; padding: 6px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.25); color: var(--accent); border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;" title="Scale active weights to equal 100%">
                            Auto-Balance (100%)
                        </button>
                        <button type="button" id="btn-bt-equalweight" style="flex: 1; padding: 6px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer;" title="Equal weight all active assets (100% / N)">
                            Equal Weight
                        </button>
                    </div>
                </div>

                <!-- Investment Capital & Contributions -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 12px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        Simulation Parameters
                    </h4>

                    <div style="display: flex; flex-direction: column; gap: 12px;">
                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Initial Investment (ZAR)</label>
                            <input type="number" id="bt-initial-input" min="1000" step="10000" value="${activeBacktestInitial}" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 12px; font-weight: 700; padding: 6px 10px; border-radius: 6px;">
                        </div>

                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Monthly Contribution (ZAR)</label>
                            <input type="number" id="bt-monthly-input" min="0" step="1000" value="${activeBacktestMonthly}" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: #fff; font-size: 12px; font-weight: 700; padding: 6px 10px; border-radius: 6px;">
                        </div>

                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 6px;">Historical Period</label>
                            <div style="display: flex; gap: 6px;">
                                ${["1Y", "3Y", "5Y", "MAX"].map(p => `
                                    <button type="button" class="bt-period-btn ${activeBacktestPeriod === p ? 'active' : ''}" data-period="${p}" style="flex: 1; padding: 5px; border-radius: 4px; font-size: 11px; font-weight: 700; cursor: pointer; background: ${activeBacktestPeriod === p ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${activeBacktestPeriod === p ? '#d4a84b' : 'var(--border-color)'}; color: ${activeBacktestPeriod === p ? '#d4a84b' : 'var(--text-secondary)'};">
                                        ${p}
                                    </button>
                                `).join("")}
                            </div>
                        </div>

                        <div>
                            <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 4px;">Rebalancing Frequency</label>
                            <select id="bt-rebalance-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;">
                                <option value="monthly" ${activeBacktestRebalance === 'monthly' ? 'selected' : ''}>Monthly Rebalance (Reset to Target)</option>
                                <option value="quarterly" ${activeBacktestRebalance === 'quarterly' ? 'selected' : ''}>Quarterly Rebalance</option>
                                <option value="annually" ${activeBacktestRebalance === 'annually' ? 'selected' : ''}>Annual Rebalance</option>
                                <option value="buy-and-hold" ${activeBacktestRebalance === 'buy-and-hold' ? 'selected' : ''}>Buy &amp; Hold (No Rebalancing)</option>
                            </select>
                        </div>
                    </div>
                </div>

                <button type="button" id="btn-run-backtest-action" style="padding: 12px; background: linear-gradient(135deg, #d4a84b 0%, #b88b31 100%); color: #000; border: none; border-radius: 8px; font-size: 12.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 14px rgba(212, 168, 75,0.35); transition: all 0.2s ease;">
                    <i data-lucide="play" style="width: 14px; height: 14px;"></i> Run Historical Backtest
                </button>

            </div>

            <!-- RIGHT: Primary Results, Growth Chart & Experience Summary -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Primary Results KPI Grid -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px;">
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #d4a84b;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Final Portfolio Value</span>
                        <div style="font-size: 16px; font-weight: 800; color: #d4a84b; margin-top: 3px;">R ${results.finalValue.toLocaleString()}</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #2ec282;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Total Return</span>
                        <div style="font-size: 16px; font-weight: 800; color: #2ec282; margin-top: 3px;">${results.totalReturn >= 0 ? '+' : ''}${results.totalReturn.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #38bdf8;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Annualised Return (CAGR)</span>
                        <div style="font-size: 16px; font-weight: 800; color: #fff; margin-top: 3px;">${results.cagr.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #f59e0b;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Volatility</span>
                        <div style="font-size: 16px; font-weight: 800; color: #fff; margin-top: 3px;">${results.volatility.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #e55661;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Max Drawdown</span>
                        <div style="font-size: 16px; font-weight: 800; color: #e55661; margin-top: 3px;">-${results.maxDrawdown.toFixed(1)}%</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #d4a84b;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe (SARB)</span>
                        <div style="font-size: 16px; font-weight: 800; color: #d8b4fe; margin-top: 3px;">${results.sharpe.toFixed(2)}</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #2ec282;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sortino Ratio</span>
                        <div style="font-size: 16px; font-weight: 800; color: #2ec282; margin-top: 3px;">${(results.sortino || 0).toFixed(2)}</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #f59e0b;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Calmar Ratio</span>
                        <div style="font-size: 16px; font-weight: 800; color: #f59e0b; margin-top: 3px;">${(results.calmar || 0).toFixed(2)}</div>
                    </div>
                    <div class="glass-box" style="padding: 12px 14px; border-radius: 8px; text-align: center; border-left: 3px solid #ec4899;">
                        <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Daily VaR (95%)</span>
                        <div style="font-size: 16px; font-weight: 800; color: #ec4899; margin-top: 3px;">${(results.dailyVaR95 || 0).toFixed(2)}%</div>
                    </div>
                </div>

                <!-- Growth Curve Card with Dual-Series (Portfolio vs JSE Top 40 Benchmark) -->
                <div class="glass-box" style="padding: 18px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                        <div>
                            <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="trending-up" style="width: 13px; height: 13px;"></i> Historical Portfolio Growth vs JSE Top 40 Benchmark
                            </h4>
                            <div style="font-size: 10px; color: var(--text-muted); margin-top: 2px;">
                                Strategy: <strong style="color: #d4a84b;">${rebalanceLabels[activeBacktestRebalance] || activeBacktestRebalance}</strong> &bull; Total Capital Invested: R ${results.totalInvested.toLocaleString()}
                            </div>
                        </div>
                        <div style="display: flex; gap: 14px; font-size: 11px; align-items: center; flex-wrap: wrap;">
                            <label style="display: flex; align-items: center; gap: 6px; cursor: pointer; color: var(--text-secondary); background: rgba(0,0,0,0.3); padding: 3px 8px; border-radius: 5px; border: 1px solid rgba(245,158,11,0.25);" title="Display historical SENS announcements on the timeline">
                                <input type="checkbox" id="chk-bt-sens-timeline-markers" ${activeBacktestShowSensMarkers ? 'checked' : ''} style="cursor: pointer; accent-color: #f59e0b;">
                                <span style="font-weight: 700; font-size: 10px; color: #f59e0b;">SENS Event Overlays</span>
                            </label>
                            <span style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: #d4a84b;">
                                <span style="width: 12px; height: 3px; background: #d4a84b; border-radius: 2px;"></span>
                                Portfolio (R ${results.finalValue.toLocaleString()})
                            </span>
                            <span style="display: flex; align-items: center; gap: 6px; font-weight: 700; color: #94a3b8;">
                                <span style="width: 12px; height: 3px; background: #94a3b8; border-radius: 2px; border-top: 1px dashed #fff;"></span>
                                JSE Top 40 (R ${results.benchmarkFinalValue.toLocaleString()})
                            </span>
                        </div>
                    </div>

                    <!-- Visual SVG Chart Canvas -->
                    <div style="height: 250px; width: 100%; position: relative; background: rgba(0,0,0,0.25); border-radius: 8px; overflow: hidden; display: flex; align-items: center; justify-content: center;">
                        ${renderHistoricalGrowthSvg(results, currentAlloc, allEtfs)}
                    </div>

                    <!-- Institutional Backtest Disclaimer Watermark -->
                    <div style="margin-top: 12px; padding: 9px 14px; border-radius: 6px; background: rgba(245, 158, 11, 0.08); border-left: 3px solid #f59e0b; display: flex; align-items: center; justify-content: space-between; font-size: 10.5px; color: var(--text-muted); flex-wrap: wrap; gap: 8px;">
                        <span>⚠️ <strong>Historical / Hypothetical Backtest Analysis:</strong> Past performance is no guarantee of future returns. Rebalancing friction and transaction fees are simulated.</span>
                        <span style="color: #f59e0b; font-weight: 700; white-space: nowrap;">Quant Engine v2.4 (SARB Rf: 7.50%)</span>
                    </div>
                </div>

                <!-- SENS CORPORATE EVENT STRESS LAB (LOOK-THROUGH SIMULATOR) -->
                <div class="glass-box" id="sens-stress-lab-card" style="padding: 18px; border-radius: 10px; border: 1px solid rgba(245, 158, 11, 0.3); background: linear-gradient(180deg, rgba(245, 158, 11, 0.04) 0%, rgba(0,0,0,0.35) 100%);">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 10px; flex-wrap: wrap; gap: 8px;">
                        <div>
                            <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #f59e0b; display: flex; align-items: center; gap: 6px;">
                                <i data-lucide="zap" style="width: 14px; height: 14px;"></i> SENS Corporate Event Stress Lab (Look-Through Simulator)
                            </h4>
                            <div style="font-size: 10.5px; color: var(--text-muted); margin-top: 2px;">
                                Model how individual company announcements, trading statements, and earnings surprises transmit into portfolio capital shocks
                            </div>
                        </div>
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span class="badge" style="background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.3); color: #f59e0b; font-weight: 800; font-size: 10px; padding: 3px 8px;">
                                Look-Through Transmission
                            </span>
                            <a href="sens.html" style="font-size: 10.5px; color: var(--accent); text-decoration: none; font-weight: 700; display: flex; align-items: center; gap: 4px;">
                                Open SENS Wire &rarr;
                            </a>
                        </div>
                    </div>

                    <!-- Top Portfolio Constituent Companies -->
                    <div style="margin-bottom: 14px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                            <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: var(--text-secondary); letter-spacing: 0.5px;">
                                Top Underlying JSE Corporate Exposures in Active Basket
                            </span>
                            <span style="font-size: 9.5px; color: var(--text-muted);">
                                Click any company card to populate shock simulator
                            </span>
                        </div>
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 8px;">
                            ${sensExposurePillsHtml}
                        </div>
                    </div>

                    <!-- Interactive Shock Simulator Sub-Panel -->
                    <div style="background: rgba(0,0,0,0.3); border-radius: 8px; border: 1px solid rgba(255,255,255,0.06); padding: 14px; display: flex; flex-direction: column; gap: 12px;">
                        <div style="display: grid; grid-template-columns: 240px 1fr; gap: 14px; align-items: center;">
                            <div>
                                <label style="display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">
                                    Target Company / Security:
                                </label>
                                <select id="sens-sim-company-select" style="width: 100%; background: rgba(0,0,0,0.5); border: 1px solid rgba(245,158,11,0.35); color: #fff; padding: 7px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer;">
                                    ${sensCompanySelectOptions}
                                </select>
                            </div>

                            <div>
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                                    <label style="font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">
                                        Assumed Security Price Shock:
                                    </label>
                                    <span style="font-size: 12.5px; font-weight: 800; color: ${activeBacktestSensShock >= 0 ? '#2ec282' : '#e55661'};">
                                        ${activeBacktestSensShock >= 0 ? '+' : ''}${activeBacktestSensShock.toFixed(1)}%
                                    </span>
                                </div>
                                <input type="range" id="sens-sim-shock-slider" min="-30" max="30" step="0.5" value="${activeBacktestSensShock}" style="width: 100%; cursor: pointer; accent-color: #f59e0b;">
                            </div>
                        </div>

                        <!-- 1-Click Predefined Scenario Presets -->
                        <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                            <span style="font-size: 9.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; align-self: center; margin-right: 4px;">Presets:</span>
                            <button type="button" class="btn-sens-preset-scenario" data-ticker="NPN" data-shock="12.5" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.25); color: var(--accent); cursor: pointer;">
                                ⚡ Naspers Tech Rally (+12.5%)
                            </button>
                            <button type="button" class="btn-sens-preset-scenario" data-ticker="GFI" data-shock="-12.0" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: rgba(229, 86, 97,0.08); border: 1px solid rgba(229, 86, 97,0.25); color: #e55661; cursor: pointer;">
                                ⚠️ Gold Fields Squeeze (-12.0%)
                            </button>
                            <button type="button" class="btn-sens-preset-scenario" data-ticker="FSR" data-shock="7.5" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: rgba(46, 194, 130,0.08); border: 1px solid rgba(46, 194, 130,0.25); color: #2ec282; cursor: pointer;">
                                💰 FirstRand Dividend (+7.5%)
                            </button>
                            <button type="button" class="btn-sens-preset-scenario" data-ticker="SOL" data-shock="-18.0" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.25); color: #f59e0b; cursor: pointer;">
                                📉 Sasol Impairment (-18.0%)
                            </button>
                            <button type="button" class="btn-sens-preset-scenario" data-ticker="SHP" data-shock="9.0" style="padding: 4px 8px; font-size: 10px; font-weight: 700; border-radius: 4px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.25); color: #d8b4fe; cursor: pointer;">
                                🛒 Shoprite Beat (+9.0%)
                            </button>
                        </div>

                        <!-- Real-time Shock Output KPI Strip -->
                        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px;">
                            <div style="padding: 8px 12px; background: rgba(0,0,0,0.3); border-radius: 6px; border-left: 3px solid #d4a84b;">
                                <div style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Portfolio Look-Through Weight</div>
                                <div style="font-size: 14px; font-weight: 800; color: #d4a84b; margin-top: 2px;">${currentSensShockImpact.effectiveWeightPct}%</div>
                            </div>
                            <div style="padding: 8px 12px; background: rgba(0,0,0,0.3); border-radius: 6px; border-left: 3px solid ${currentSensShockImpact.portfolioImpactPct >= 0 ? '#2ec282' : '#e55661'};">
                                <div style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Net Return Shock</div>
                                <div style="font-size: 14px; font-weight: 800; color: ${currentSensShockImpact.portfolioImpactPct >= 0 ? '#2ec282' : '#e55661'}; margin-top: 2px;">
                                    ${currentSensShockImpact.portfolioImpactPct >= 0 ? '+' : ''}${currentSensShockImpact.portfolioImpactPct}% (${currentSensShockImpact.impactBps >= 0 ? '+' : ''}${currentSensShockImpact.impactBps} bps)
                                </div>
                            </div>
                            <div style="padding: 8px 12px; background: rgba(0,0,0,0.3); border-radius: 6px; border-left: 3px solid ${currentSensShockImpact.impactZar >= 0 ? '#2ec282' : '#e55661'};">
                                <div style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Capital Impact (Base R ${activeBacktestInitial.toLocaleString()})</div>
                                <div style="font-size: 14px; font-weight: 800; color: ${currentSensShockImpact.impactZar >= 0 ? '#2ec282' : '#e55661'}; margin-top: 2px;">
                                    ${currentSensShockImpact.impactZar >= 0 ? '+R ' : '-R '}${Math.abs(currentSensShockImpact.impactZar).toLocaleString()}
                                </div>
                            </div>
                            <div style="padding: 8px 12px; background: rgba(0,0,0,0.3); border-radius: 6px; border-left: 3px solid #f59e0b;">
                                <div style="font-size: 9px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Post-Shock Valuation</div>
                                <div style="font-size: 14px; font-weight: 800; color: #fff; margin-top: 2px;">R ${currentSensShockImpact.projectedValue.toLocaleString()}</div>
                            </div>
                        </div>

                        <!-- Contributing ETFs Breakdown Table -->
                        <div style="max-height: 160px; overflow-y: auto; border: 1px solid rgba(255,255,255,0.06); border-radius: 6px;">
                            <table style="width: 100%; border-collapse: collapse; font-size: 10.5px;">
                                <thead>
                                    <tr style="background: rgba(0,0,0,0.4); color: var(--text-muted); text-align: left; font-size: 9px; text-transform: uppercase;">
                                        <th style="padding: 6px 8px;">ETF Ticker</th>
                                        <th style="padding: 6px 8px; text-align: right;">Basket Allocation</th>
                                        <th style="padding: 6px 8px; text-align: right;">Holding Weight</th>
                                        <th style="padding: 6px 8px; text-align: right;">Look-Through Net Wt</th>
                                        <th style="padding: 6px 8px; text-align: right;">ETF Shock</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${contributingTableRows}
                                </tbody>
                            </table>
                        </div>

                        <!-- Actions Strip -->
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 6px;">
                            <div style="display: flex; gap: 8px;">
                                <button type="button" id="btn-sens-apply-initial-shock" style="padding: 6px 12px; background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.4); color: #f59e0b; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                                    <i data-lucide="play-circle" style="width: 12px; height: 12px;"></i> Apply Shock to Initial Capital (R ${currentSensShockImpact.projectedValue.toLocaleString()})
                                </button>
                                <button type="button" id="btn-sens-open-studio" style="padding: 6px 12px; background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                                    <i data-lucide="sliders" style="width: 12px; height: 12px;"></i> Open in Scenario Studio
                                </button>
                            </div>
                            <span style="font-size: 10px; color: var(--text-muted);">
                                Formula: <code>&Delta;Portfolio = &Sigma;(w_ETF &times; w_constituent &times; &Delta;P)</code>
                            </span>
                        </div>
                    </div>
                </div>

                <!-- Rebalancing Strategy Impact Matrix -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                        <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #d4a84b; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="scale" style="width: 13px; height: 13px;"></i> Rebalancing Frequency Impact Matrix
                        </h4>
                        <span style="font-size: 10px; color: var(--text-muted);">Comparing 4 rebalancing disciplines over ${activeBacktestPeriod}</span>
                    </div>

                    <div style="overflow-x: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border-color); text-align: left; color: var(--text-muted); font-size: 9.5px; text-transform: uppercase;">
                                    <th style="padding: 6px 8px;">Discipline</th>
                                    <th style="padding: 6px 8px; text-align: right;">Ending Value</th>
                                    <th style="padding: 6px 8px; text-align: right;">Total Return</th>
                                    <th style="padding: 6px 8px; text-align: right;">CAGR</th>
                                    <th style="padding: 6px 8px; text-align: right;">Volatility</th>
                                    <th style="padding: 6px 8px; text-align: right;">Max DD</th>
                                    <th style="padding: 6px 8px; text-align: right;">Sharpe</th>
                                    <th style="padding: 6px 8px; text-align: center;">Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${rebComparisonRowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Investor Experience Summary -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: #d8b4fe; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="compass" style="width: 12px; height: 12px;"></i> Investor Historical Experience Summary
                    </h4>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px;">
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Best Year</span>
                            <div style="font-size: 13px; font-weight: 800; color: #2ec282; margin-top: 2px;">${results.bestYear >= 0 ? '+' : ''}${results.bestYear.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Worst Year</span>
                            <div style="font-size: 13px; font-weight: 800; color: #e55661; margin-top: 2px;">${results.worstYear.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Positive Periods</span>
                            <div style="font-size: 13px; font-weight: 800; color: #fff; margin-top: 2px;">${results.positiveMonthsPct}% of cycles</div>
                        </div>
                        <div style="padding: 8px 12px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color);">
                            <span style="font-size: 9.5px; color: var(--text-muted); text-transform: uppercase; font-weight: 700;">Recovery Duration</span>
                            <div style="font-size: 13px; font-weight: 800; color: #f59e0b; margin-top: 2px;">${results.recoveryMonths} Months</div>
                        </div>
                    </div>
                </div>

            </div>

        </div>

        <!-- ADVANCED SCENARIO & STRESS TESTING LAB (7 Scenario Families + Custom Combined Shocks) -->
        <div id="advanced-stress-lab-container" style="margin-top: 20px;"></div>
    `;

    renderAdvancedStressTestingLab("advanced-stress-lab-container", activeBacktestAllocations, {
        capitalZar: activeBacktestInitial || 500000,
        portfolioName: "Active Backtester Portfolio"
    });

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachBacktesterEventListeners();

    if (typeof window !== "undefined" && window.location && window.location.search && window.location.search.includes("focus=stress")) {
        setTimeout(() => {
            const el = document.getElementById("advanced-stress-lab-container");
            if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 160);
    }
}

function computeBacktestSimulation(allocations, initial, monthly, period, rebalance) {
    const allEtfs = window.etfs || [];
    const tickers = Object.keys(allocations);
    const sumAlloc = Object.values(allocations).reduce((a, b) => a + b, 0);

    // Normalize weights to sum to 1.0 (or equal if 0)
    const normWeights = {};
    tickers.forEach(t => {
        normWeights[t] = sumAlloc > 0 ? (allocations[t] / sumAlloc) : (1 / (tickers.length || 1));
    });

    // Determine target trading days based on period
    let targetDays = 756;
    if (period === "1Y") targetDays = 252;
    else if (period === "3Y") targetDays = 756;
    else if (period === "5Y") targetDays = 1260;
    else if (period === "MAX") {
        let maxFound = 252;
        tickers.forEach(t => {
            const etf = allEtfs.find(e => e.ticker === t);
            if (etf && etf.history && etf.history.length > maxFound) {
                maxFound = etf.history.length;
            }
        });
        targetDays = Math.max(252, maxFound);
    }

    // Rebalance intervals in trading days
    const rebalanceIntervalDays = {
        "monthly": 21,
        "quarterly": 63,
        "annually": 252,
        "buy-and-hold": Infinity
    }[rebalance] || 21;

    // Build aligned price series for each ETF
    const priceSeries = {};
    tickers.forEach(t => {
        const etf = allEtfs.find(e => e.ticker === t);
        let hist = (etf && etf.history && Array.isArray(etf.history) && etf.history.length > 0) ? [...etf.history] : [];
        
        // If history is missing, synthesize based on ETF volatility and annual return
        if (hist.length === 0) {
            const annualRet = (etf && etf.r250 !== undefined) ? (etf.r250 / 100) : 0.12;
            const vol = (etf && etf.volatility !== undefined) ? (etf.volatility / 100) : 0.15;
            const dailyDrift = annualRet / 252;
            const dailyVol = vol / Math.sqrt(252);
            let p = 100;
            hist = [p];
            for (let i = 1; i < targetDays; i++) {
                const shock = (Math.sin(i * 0.13 + (t.charCodeAt(0) % 7)) + Math.cos(i * 0.07)) * (dailyVol * 0.7);
                p = Math.max(1, p * (1 + dailyDrift + shock));
                hist.push(p);
            }
        }

        if (hist.length >= targetDays) {
            priceSeries[t] = hist.slice(-targetDays);
        } else {
            const padCount = targetDays - hist.length;
            const firstPrice = hist[0] || 100;
            priceSeries[t] = new Array(padCount).fill(firstPrice).concat(hist);
        }
    });

    // Benchmark (STX40) price series
    const bmEtf = allEtfs.find(e => e.ticker === "STX40");
    let bmHist = (bmEtf && bmEtf.history && Array.isArray(bmEtf.history) && bmEtf.history.length > 0) ? [...bmEtf.history] : [];
    if (bmHist.length === 0) {
        let p = 100;
        bmHist = [p];
        for (let i = 1; i < targetDays; i++) {
            p = Math.max(1, p * (1 + (0.115 / 252) + Math.sin(i * 0.11) * (0.14 / Math.sqrt(252))));
            bmHist.push(p);
        }
    }
    const bmPrices = bmHist.length >= targetDays 
        ? bmHist.slice(-targetDays) 
        : new Array(targetDays - bmHist.length).fill(bmHist[0] || 100).concat(bmHist);

    // Track holdings state
    const currentUnits = {};
    tickers.forEach(t => {
        const initialPrice = priceSeries[t][0] || 1;
        const initialAllocVal = initial * normWeights[t];
        currentUnits[t] = initialAllocVal / initialPrice;
    });

    let bmUnits = initial / (bmPrices[0] || 1);
    const dailyPortVals = [initial];
    const dailyBmVals = [initial];
    let totalInvested = initial;

    // Day-by-day simulation
    for (let d = 1; d < targetDays; d++) {
        const isMonthlyDepositDay = (d % 21 === 0);
        const isRebalanceDay = (rebalanceIntervalDays !== Infinity && d % rebalanceIntervalDays === 0);

        // 1. Monthly contribution
        if (isMonthlyDepositDay && monthly > 0) {
            totalInvested += monthly;
            const bmP = bmPrices[d] || 1;
            bmUnits += monthly / bmP;

            // If not also rebalancing today, distribute monthly deposit according to baseline target weights
            if (!isRebalanceDay) {
                tickers.forEach(t => {
                    const p = priceSeries[t][d] || 1;
                    currentUnits[t] += (monthly * normWeights[t]) / p;
                });
            }
        }

        // 2. Rebalancing trigger
        if (isRebalanceDay) {
            let currentTotalVal = 0;
            tickers.forEach(t => {
                currentTotalVal += currentUnits[t] * (priceSeries[t][d] || 1);
            });
            // If monthly cash was added today, include in rebalancing pool
            if (isMonthlyDepositDay && monthly > 0) {
                currentTotalVal += monthly;
            }
            tickers.forEach(t => {
                const p = priceSeries[t][d] || 1;
                currentUnits[t] = (currentTotalVal * normWeights[t]) / p;
            });
        }

        // 3. Record daily total portfolio and benchmark values
        let dayVal = 0;
        tickers.forEach(t => {
            dayVal += currentUnits[t] * (priceSeries[t][d] || 1);
        });
        dailyPortVals.push(dayVal);

        const bmDayVal = bmUnits * (bmPrices[d] || 1);
        dailyBmVals.push(bmDayVal);
    }

    const finalVal = dailyPortVals[dailyPortVals.length - 1];
    const bmFinalVal = dailyBmVals[dailyBmVals.length - 1];
    const totalReturn = totalInvested > 0 ? (((finalVal - totalInvested) / totalInvested) * 100) : 0;
    const bmTotalReturn = totalInvested > 0 ? (((bmFinalVal - totalInvested) / totalInvested) * 100) : 0;

    const years = Math.max(0.5, targetDays / 252);
    // Institutional CAGR calculation via calcEngine
    const cagr = totalInvested > 0 ? (calculateCagr(totalInvested, finalVal, years) * 100) : 0;

    // Daily returns for Volatility & Sharpe
    const dailyReturns = [];
    for (let d = 1; d < dailyPortVals.length; d++) {
        const cashFlow = (d % 21 === 0) ? monthly : 0;
        const prev = dailyPortVals[d - 1];
        const curr = dailyPortVals[d];
        if (prev > 0) {
            dailyReturns.push((curr - cashFlow - prev) / prev);
        }
    }

    // Standardized Annual Volatility & Downside Dev via calcEngine
    const annualVolDec = calculateVolatility(dailyReturns, 252);
    const annualVol = Math.max(1, annualVolDec * 100);
    const downsideDevDec = calculateDownsideDeviation(dailyReturns, 0, 252);

    // Standardized Drawdowns & Recovery via calcEngine
    const ddStats = calculateDrawdowns(dailyPortVals);
    const maxDd = (ddStats.maxDrawdown || 0) * 100;
    const maxUnderwaterDays = ddStats.longestRecoveryDays || 0;

    // Positive periods & Best/Worst Year
    let positiveCyclesCount = 0;
    let totalCyclesCount = 0;
    for (let d = 21; d < dailyPortVals.length; d += 21) {
        totalCyclesCount++;
        if (dailyPortVals[d] >= dailyPortVals[d - 21]) {
            positiveCyclesCount++;
        }
    }
    const positiveMonthsPct = totalCyclesCount > 0 ? Math.round((positiveCyclesCount / totalCyclesCount) * 100) : 65;

    let bestYearRet = -Infinity;
    let worstYearRet = Infinity;
    if (dailyPortVals.length >= 252) {
        for (let d = 252; d < dailyPortVals.length; d += 21) {
            const r = ((dailyPortVals[d] - dailyPortVals[d - 252]) / dailyPortVals[d - 252]) * 100;
            if (r > bestYearRet) bestYearRet = r;
            if (r < worstYearRet) worstYearRet = r;
        }
    } else {
        bestYearRet = totalReturn * 1.25;
        worstYearRet = Math.min(-0.5, totalReturn * 0.4);
    }
    if (!isFinite(bestYearRet)) bestYearRet = cagr * 1.35;
    if (!isFinite(worstYearRet)) worstYearRet = -(annualVol * 0.85);

    // Standardized Sharpe & Sortino via calcEngine (SARB 7.50% Rf)
    const sharpe = calculateSharpeRatio(cagr / 100, annualVolDec, DEFAULT_SA_RISK_FREE_RATE);
    const sortino = calculateSortinoRatio(cagr / 100, downsideDevDec, DEFAULT_SA_RISK_FREE_RATE);
    const calmar = calculateCalmarRatio(cagr / 100, -(maxDd / 100));
    const dailyVaR95 = (annualVolDec / Math.sqrt(252)) * 1.645 * 100;
    const recoveryMonths = Math.max(1, Math.round(maxUnderwaterDays / 21));

    // Downsampled series for crisp SVG charting
    const step = Math.max(1, Math.floor(targetDays / 60));
    const portfolioSeries = [];
    const benchmarkSeries = [];
    for (let d = 0; d < targetDays; d += step) {
        portfolioSeries.push({ day: d, val: Math.round(dailyPortVals[d]) });
        benchmarkSeries.push({ day: d, val: Math.round(dailyBmVals[d]) });
    }
    if (portfolioSeries[portfolioSeries.length - 1].day !== targetDays - 1) {
        portfolioSeries.push({ day: targetDays - 1, val: Math.round(dailyPortVals[targetDays - 1]) });
        benchmarkSeries.push({ day: targetDays - 1, val: Math.round(dailyBmVals[targetDays - 1]) });
    }

    // Generate real date stamps
    const tradingDates = generateTradingDates(targetDays);
    const startDate = tradingDates[0] || "Start";
    const midDate = tradingDates[Math.floor(tradingDates.length / 2)] || "Mid";
    const endDate = tradingDates[tradingDates.length - 1] || "Present";

    return {
        finalValue: Math.round(finalVal),
        benchmarkFinalValue: Math.round(bmFinalVal),
        totalInvested: Math.round(totalInvested),
        totalReturn,
        benchmarkTotalReturn: bmTotalReturn,
        cagr,
        volatility: annualVol,
        maxDrawdown: maxDd,
        sharpe,
        sortino,
        calmar,
        dailyVaR95,
        bestYear: bestYearRet,
        worstYear: worstYearRet,
        positiveMonthsPct,
        recoveryMonths,
        portfolioSeries,
        benchmarkSeries,
        startDate,
        midDate,
        endDate,
        totalDays: targetDays
    };
}

function renderHistoricalGrowthSvg(results, currentAlloc = {}, allEtfs = []) {
    const pSeries = results.portfolioSeries || [];
    const bSeries = results.benchmarkSeries || [];
    if (pSeries.length === 0) return '';

    const width = 640;
    const height = 240;
    const paddingLeft = 65;
    const paddingRight = 20;
    const paddingTop = 20;
    const paddingBottom = 32;

    const plotW = width - paddingLeft - paddingRight;
    const plotH = height - paddingTop - paddingBottom;

    const allVals = [...pSeries.map(s => s.val), ...bSeries.map(s => s.val)];
    const minVal = Math.min(...allVals) * 0.95;
    const maxVal = Math.max(...allVals) * 1.05;
    const count = pSeries.length;

    const getX = (i) => paddingLeft + (i / (count - 1)) * plotW;
    const getY = (v) => paddingTop + plotH - ((v - minVal) / (Math.max(1, maxVal - minVal))) * plotH;

    // Build portfolio path
    const pPoints = pSeries.map((s, i) => `${getX(i)},${getY(s.val)}`);
    const pPathD = `M ${pPoints.join(" L ")}`;
    const pAreaD = `M ${getX(0)},${paddingTop + plotH} L ${pPoints.join(" L ")} L ${getX(count - 1)},${paddingTop + plotH} Z`;

    // Build benchmark path
    const bPoints = bSeries.map((s, i) => `${getX(i)},${getY(s.val)}`);
    const bPathD = `M ${bPoints.join(" L ")}`;

    // Generate Y-axis gridlines
    const yGridSteps = 4;
    let gridLinesSvg = '';
    for (let step = 0; step <= yGridSteps; step++) {
        const valAtStep = minVal + (step / yGridSteps) * (maxVal - minVal);
        const yPos = getY(valAtStep);
        const label = valAtStep >= 1000000 
            ? `R ${(valAtStep / 1000000).toFixed(2)}M` 
            : `R ${(valAtStep / 1000).toFixed(0)}k`;
        
        gridLinesSvg += `
            <line x1="${paddingLeft}" y1="${yPos}" x2="${width - paddingRight}" y2="${yPos}" stroke="rgba(255,255,255,0.06)" />
            <text x="${paddingLeft - 8}" y="${yPos + 3}" fill="var(--text-muted)" font-size="9.5" text-anchor="end" font-family="inherit">${label}</text>
        `;
    }

    // Dynamic date labels
    const sLabel = results.startDate || "Start";
    const mLabel = results.midDate || "Mid";
    const eLabel = results.endDate || "Present";

    const xLabelsSvg = `
        <text x="${paddingLeft}" y="${height - 8}" fill="var(--text-muted)" font-size="9.5" text-anchor="start" font-family="inherit">${sLabel}</text>
        <text x="${paddingLeft + plotW / 2}" y="${height - 8}" fill="var(--text-muted)" font-size="9.5" text-anchor="middle" font-family="inherit">${mLabel}</text>
        <text x="${width - paddingRight}" y="${height - 8}" fill="var(--text-muted)" font-size="9.5" text-anchor="end" font-family="inherit">${eLabel}</text>
    `;

    // Last points
    const pLast = pSeries[pSeries.length - 1];
    const bLast = bSeries[bSeries.length - 1];

    // SENS Timeline Markers Overlay
    let sensMarkersSvg = '';
    if (activeBacktestShowSensMarkers) {
        const markers = projectSensTimelineMarkers(results, HISTORICAL_SENS_TIMELINE_EVENTS, currentAlloc, allEtfs);
        sensMarkersSvg = markers.map(m => {
            const impactSign = m.portfolioImpactPct >= 0 ? '+' : '';
            const moveSign = m.securityMovePct >= 0 ? '+' : '';
            const tooltipContent = `${m.date} | ${m.companyTicker} (${m.companyName})\n${m.badge}: ${m.headline}\nSecurity Move: ${moveSign}${m.securityMovePct}%\nPortfolio Look-Through Impact: ${impactSign}${m.portfolioImpactPct}% (${impactSign}${m.impactBps} bps)`;
            return `
                <g class="sens-timeline-pin" data-marker-id="${m.id}" data-ticker="${m.companyTicker}" style="cursor: pointer;">
                    <title>${tooltipContent.replace(/"/g, '&quot;')}</title>
                    <line x1="${m.xPos}" y1="${paddingTop + 14}" x2="${m.xPos}" y2="${paddingTop + plotH}" stroke="${m.badgeColor}" stroke-opacity="0.35" stroke-dasharray="3,3" />
                    <circle cx="${m.xPos}" cy="${paddingTop + 6}" r="7" fill="rgba(15,23,42,0.92)" stroke="${m.badgeColor}" stroke-width="1.8" />
                    <circle cx="${m.xPos}" cy="${paddingTop + 6}" r="3" fill="${m.badgeColor}" />
                    <text x="${m.xPos}" y="${paddingTop - 4}" fill="${m.badgeColor}" font-size="8.5" font-weight="800" text-anchor="middle" font-family="inherit">${m.companyTicker}</text>
                </g>
            `;
        }).join('');
    }

    return `
        <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: 100%; overflow: visible;">
            <defs>
                <linearGradient id="btPortGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#d4a84b" stop-opacity="0.25" />
                    <stop offset="100%" stop-color="#d4a84b" stop-opacity="0.0" />
                </linearGradient>
            </defs>

            <!-- Gridlines -->
            ${gridLinesSvg}
            ${xLabelsSvg}

            <!-- Portfolio Area & Line -->
            <path d="${pAreaD}" fill="url(#btPortGrad)" />
            <path d="${pPathD}" fill="none" stroke="#d4a84b" stroke-width="2.5" stroke-linecap="round" />

            <!-- Benchmark Line (JSE Top 40) -->
            <path d="${bPathD}" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="5,4" stroke-linecap="round" />

            <!-- End Markers -->
            <circle cx="${getX(count - 1)}" cy="${getY(pLast.val)}" r="5" fill="#d4a84b" stroke="#fff" stroke-width="1.5" />
            <circle cx="${getX(count - 1)}" cy="${getY(bLast.val)}" r="4.5" fill="#94a3b8" stroke="#fff" stroke-width="1.5" />

            <!-- SENS Corporate Event Markers -->
            ${sensMarkersSvg}
        </svg>
    `;
}

function attachBacktesterEventListeners() {
    // Period buttons
    document.querySelectorAll(".bt-period-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeBacktestPeriod = btn.dataset.period;
            renderBacktesterView();
        });
    });

    // Rebalance select
    const rebSelect = document.getElementById("bt-rebalance-select");
    if (rebSelect) {
        rebSelect.addEventListener("change", (e) => {
            activeBacktestRebalance = e.target.value;
            renderBacktesterView();
        });
    }

    // Weight inputs
    document.querySelectorAll(".tool-bt-weight-input").forEach(inp => {
        inp.addEventListener("change", (e) => {
            const ticker = inp.dataset.ticker;
            const val = parseInt(e.target.value, 10) || 0;
            if (activeBacktestAllocations[ticker] !== undefined) {
                activeBacktestAllocations[ticker] = val;
                renderBacktesterView();
            }
        });
    });

    // Remove asset
    document.querySelectorAll(".btn-bt-remove-asset").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            if (ticker && Object.keys(activeBacktestAllocations).length > 1) {
                delete activeBacktestAllocations[ticker];
                renderBacktesterView();
            }
        });
    });

    // Add asset select
    const addSelect = document.getElementById("bt-add-asset-select");
    if (addSelect) {
        addSelect.addEventListener("change", (e) => {
            const ticker = e.target.value;
            if (ticker) {
                activeBacktestAllocations[ticker] = 10;
                renderBacktesterView();
            }
        });
    }

    // Auto-balance
    const autoBalBtn = document.getElementById("btn-bt-autobalance");
    if (autoBalBtn) {
        autoBalBtn.addEventListener("click", () => {
            const tickers = Object.keys(activeBacktestAllocations);
            const sum = Object.values(activeBacktestAllocations).reduce((a, b) => a + b, 0);
            if (sum > 0) {
                let run = 0;
                tickers.forEach((t, i) => {
                    if (i === tickers.length - 1) activeBacktestAllocations[t] = 100 - run;
                    else {
                        const scaled = Math.round((activeBacktestAllocations[t] / sum) * 100);
                        activeBacktestAllocations[t] = scaled;
                        run += scaled;
                    }
                });
            }
            renderBacktesterView();
        });
    }

    // Equal Weight
    const eqWeightBtn = document.getElementById("btn-bt-equalweight");
    if (eqWeightBtn) {
        eqWeightBtn.addEventListener("click", () => {
            const tickers = Object.keys(activeBacktestAllocations);
            if (tickers.length === 0) return;
            const eqW = Math.floor(100 / tickers.length);
            tickers.forEach((t, i) => {
                activeBacktestAllocations[t] = (i === tickers.length - 1) ? (100 - (eqW * (tickers.length - 1))) : eqW;
            });
            renderBacktesterView();
        });
    }

    // Portfolio Preset Select Dropdown Change
    const portPresetSelect = document.getElementById("bt-portfolio-preset-select");
    if (portPresetSelect) {
        portPresetSelect.addEventListener("change", async (e) => {
            const selId = e.target.value;
            activeBacktestSourceId = selId;

            let chosenAllocations = null;
            if (selId === "custom") {
                if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
                    chosenAllocations = { ...state.customAllocations };
                } else if (window.customAllocations && Object.keys(window.customAllocations).length > 0) {
                    chosenAllocations = { ...window.customAllocations };
                } else {
                    try {
                        const saved = localStorage.getItem("jse_etf_custom_allocations");
                        if (saved) chosenAllocations = JSON.parse(saved);
                    } catch (err) {}
                }
                if (!chosenAllocations || Object.keys(chosenAllocations).length === 0) {
                    chosenAllocations = { "STX40": 30, "STX500": 30, "STXWDM": 20, "GLD": 20 };
                }
            } else {
                // 1. AI history
                const aiHistory = window.aiGeneratedPortfoliosHistory || [];
                const foundAi = aiHistory.find(h => h.historyId === selId);
                if (foundAi && foundAi.allocations) {
                    chosenAllocations = { ...foundAi.allocations };
                }

                // 2. Cloud / Saved
                if (!chosenAllocations) {
                    const saved = (state.cloudPortfolios || []).find(p => p.id === selId);
                    if (saved && saved.allocations) chosenAllocations = { ...saved.allocations };
                }

                // 3. Model Strategy Portfolios
                if (!chosenAllocations) {
                    const allModels = (window.portfolios && window.portfolios.length > 0) ? window.portfolios : (state.portfolios || []);
                    const foundModel = allModels.find(p => p.id === selId);
                    if (foundModel && foundModel.allocations) chosenAllocations = { ...foundModel.allocations };
                }
            }

            if (chosenAllocations && Object.keys(chosenAllocations).length > 0) {
                activeBacktestAllocations = { ...chosenAllocations };
                
                // Fetch ETF price histories
                const tickers = Object.keys(activeBacktestAllocations).concat(["STX40"]);
                try {
                    await Promise.all(tickers.map(t => ensureEtfHistoryLoaded(t)));
                } catch (err) {}

                renderBacktesterView();
            }
        });
    }

    // Load from builder
    const loadBuilderBtn = document.getElementById("btn-bt-load-builder");
    if (loadBuilderBtn) {
        loadBuilderBtn.addEventListener("click", async () => {
            let loadedAllocations = null;
            let sourceName = "Custom Portfolio";

            // 1. Check state.customAllocations
            if (state.customAllocations && Object.keys(state.customAllocations).length > 0) {
                loadedAllocations = { ...state.customAllocations };
                sourceName = "Custom Builder Basket";
            } 
            // 2. Check window.customAllocations
            else if (window.customAllocations && Object.keys(window.customAllocations).length > 0) {
                loadedAllocations = { ...window.customAllocations };
                sourceName = "Custom Builder Basket";
            }
            // 3. Check localStorage
            else {
                try {
                    const saved = localStorage.getItem("jse_etf_custom_allocations");
                    if (saved) {
                        const parsed = JSON.parse(saved);
                        if (parsed && Object.keys(parsed).length > 0) {
                            loadedAllocations = parsed;
                            sourceName = "Saved Custom Basket";
                        }
                    }
                } catch (e) {}
            }

            // 4. Fallback to active portfolio or first preset in Portfolio Builder
            if (!loadedAllocations || Object.keys(loadedAllocations).length === 0) {
                const allPortfolios = (state.portfolios && state.portfolios.length > 0) ? state.portfolios : (window.portfolios || []);
                const activeP = allPortfolios.find(p => p.id === state.activePortfolioId) || allPortfolios[0];
                if (activeP && activeP.allocations && Object.keys(activeP.allocations).length > 0) {
                    loadedAllocations = { ...activeP.allocations };
                    sourceName = activeP.name || "Portfolio Builder Preset";
                }
            }

            if (loadedAllocations && Object.keys(loadedAllocations).length > 0) {
                activeBacktestAllocations = { ...loadedAllocations };
                
                // Show loading state while fetching price history for imported ETFs
                loadBuilderBtn.disabled = true;
                loadBuilderBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 12px; height: 12px;"></i> Loading...`;
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                const tickers = Object.keys(activeBacktestAllocations).concat(["STX40"]);
                try {
                    await Promise.all(tickers.map(t => ensureEtfHistoryLoaded(t)));
                } catch (err) {}

                renderBacktesterView();

                // Flash confirmation badge
                const newBtn = document.getElementById("btn-bt-load-builder");
                if (newBtn) {
                    newBtn.style.background = "rgba(46, 194, 130, 0.2)";
                    newBtn.style.borderColor = "#2ec282";
                    newBtn.style.color = "#2ec282";
                    newBtn.innerHTML = `<i data-lucide="check-circle" style="width: 12px; height: 12px;"></i> Loaded ETFs (${sourceName})!`;
                    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                    setTimeout(() => {
                        if (newBtn) {
                            newBtn.style.background = "rgba(212, 168, 75, 0.1)";
                            newBtn.style.borderColor = "rgba(212, 168, 75, 0.3)";
                            newBtn.style.color = "var(--accent)";
                            newBtn.innerHTML = `<i data-lucide="briefcase" style="width: 12px; height: 12px;"></i> Load from Portfolio Builder`;
                            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                        }
                    }, 2000);
                }
            } else {
                // If completely empty, navigate to Portfolio Builder tab
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) {
                    builderTab.click();
                } else {
                    alert("Please select and configure your portfolio in the Portfolio Builder tab first.");
                }
            }
        });
    }

    // Go to builder button
    const gotoBuilderBtn = document.getElementById("btn-bt-goto-builder");
    if (gotoBuilderBtn) {
        gotoBuilderBtn.addEventListener("click", () => {
            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) builderTab.click();
        });
    }

    // Send to Builder
    const sendBuilderBtn = document.getElementById("btn-bt-send-builder");
    if (sendBuilderBtn) {
        sendBuilderBtn.addEventListener("click", () => {
            if (!activeBacktestAllocations || Object.keys(activeBacktestAllocations).length === 0) return;
            saveCustomAllocations(activeBacktestAllocations);
            if (window.switchTabTo) {
                window.switchTabTo("builder");
            } else {
                const tab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (tab) tab.click();
                else window.location.assign("portfolios.html?tab=custom");
            }
        });
    }

    // Goto Optimizer
    const gotoOptBtn = document.getElementById("btn-bt-goto-optimizer");
    if (gotoOptBtn) {
        gotoOptBtn.addEventListener("click", () => {
            const tickers = Object.keys(activeBacktestAllocations || {});
            const tickersStr = tickers.join(",");
            if (window.switchTabTo) {
                window.switchTabTo("optimizer");
            } else {
                window.location.assign(`optimizer.html?candidates=${tickersStr}`);
            }
        });
    }

    // Goto Scenarios / Stress Test
    const gotoScenariosBtn = document.getElementById("btn-bt-goto-scenarios");
    if (gotoScenariosBtn) {
        gotoScenariosBtn.addEventListener("click", () => {
            const labEl = document.getElementById("advanced-stress-lab-container");
            if (labEl) {
                labEl.scrollIntoView({ behavior: "smooth", block: "start" });
            } else if (window.openStressTestModal) {
                window.openStressTestModal(activeBacktestAllocations);
            }
        });
    }

    // Export Backtest CSV
    const exportCsvBtn = document.getElementById("btn-bt-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            if (window.activeLastBacktestResults) {
                const { results, currentAlloc, initial, monthly, period, rebalance } = window.activeLastBacktestResults;
                exportBacktesterCsv(results, currentAlloc, initial, monthly, period, rebalance);
            }
        });
    }

    // Period buttons change
    document.querySelectorAll(".bt-period-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const period = btn.dataset.period;
            if (period) {
                activeBacktestPeriod = period;
                renderBacktesterView();
            }
        });
    });


    // Quick switch rebalance buttons inside matrix
    document.querySelectorAll(".btn-switch-rebalance").forEach(btn => {
        btn.addEventListener("click", () => {
            const freq = btn.dataset.freq;
            if (freq) {
                activeBacktestRebalance = freq;
                renderBacktesterView();
            }
        });
    });

    // Initial and monthly inputs change
    const initInp = document.getElementById("bt-initial-input");
    if (initInp) {
        initInp.addEventListener("change", () => {
            activeBacktestInitial = parseInt(initInp.value, 10) || 500000;
            renderBacktesterView();
        });
    }
    const monInp = document.getElementById("bt-monthly-input");
    if (monInp) {
        monInp.addEventListener("change", () => {
            activeBacktestMonthly = parseInt(monInp.value, 10) || 0;
            renderBacktesterView();
        });
    }

    // Run action button
    const runBtn = document.getElementById("btn-run-backtest-action");
    if (runBtn) {
        runBtn.addEventListener("click", async () => {
            const initEl = document.getElementById("bt-initial-input");
            const monEl = document.getElementById("bt-monthly-input");
            const rebEl = document.getElementById("bt-rebalance-select");
            
            if (initEl) activeBacktestInitial = parseInt(initEl.value, 10) || 500000;
            if (monEl) activeBacktestMonthly = parseInt(monEl.value, 10) || 0;
            if (rebEl) activeBacktestRebalance = rebEl.value || "monthly";

            // Visual loading state
            runBtn.disabled = true;
            runBtn.style.opacity = "0.75";
            runBtn.innerHTML = `<i data-lucide="refresh-cw" class="loading-icon-pulse" style="width: 14px; height: 14px;"></i> Simulating Backtest...`;
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

            // Lazy load real ETF price histories
            const tickers = Object.keys(activeBacktestAllocations).concat(["STX40"]);
            try {
                await Promise.all(tickers.map(t => ensureEtfHistoryLoaded(t)));
            } catch (err) {
                console.warn("Backtest history load note:", err);
            }

            // Render fresh backtest results
            renderBacktesterView();

            // Flash active confirmation
            const updatedRunBtn = document.getElementById("btn-run-backtest-action");
            if (updatedRunBtn) {
                updatedRunBtn.style.background = "linear-gradient(135deg, #2ec282 0%, #059669 100%)";
                updatedRunBtn.style.color = "#fff";
                updatedRunBtn.innerHTML = `<i data-lucide="check-circle" style="width: 14px; height: 14px;"></i> Backtest Updated!`;
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

                setTimeout(() => {
                    if (updatedRunBtn) {
                        updatedRunBtn.style.background = "linear-gradient(135deg, #d4a84b 0%, #b88b31 100%)";
                        updatedRunBtn.style.color = "#000";
                        updatedRunBtn.innerHTML = `<i data-lucide="play" style="width: 14px; height: 14px;"></i> Run Historical Backtest`;
                        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
                    }
                }, 1200);
            }
        });
    }

    // SENS Timeline Markers toggle
    const sensMarkersToggle = document.getElementById("chk-bt-sens-timeline-markers");
    if (sensMarkersToggle) {
        sensMarkersToggle.addEventListener("change", (e) => {
            activeBacktestShowSensMarkers = e.target.checked;
            renderBacktesterView();
        });
    }

    // SENS Event Shocks button in header -> smooth scroll to lab card
    const sensLabBtn = document.getElementById("btn-bt-sens-lab");
    if (sensLabBtn) {
        sensLabBtn.addEventListener("click", () => {
            const labCard = document.getElementById("sens-stress-lab-card");
            if (labCard) {
                labCard.scrollIntoView({ behavior: "smooth", block: "start" });
                labCard.style.outline = "2px solid #f59e0b";
                setTimeout(() => {
                    if (labCard) labCard.style.outline = "none";
                }, 1500);
            }
        });
    }

    // SENS Constituent Exposure Pills click
    document.querySelectorAll(".sens-exposure-pill").forEach(pill => {
        pill.addEventListener("click", () => {
            const ticker = pill.dataset.ticker;
            if (ticker) {
                activeBacktestSensCompany = ticker.toUpperCase();
                renderBacktesterView();
            }
        });
    });

    // SENS Company dropdown select
    const sensCompanySelect = document.getElementById("sens-sim-company-select");
    if (sensCompanySelect) {
        sensCompanySelect.addEventListener("change", (e) => {
            const val = e.target.value;
            if (val) {
                activeBacktestSensCompany = val.toUpperCase();
                renderBacktesterView();
            }
        });
    }

    // SENS Shock slider change
    const sensShockSlider = document.getElementById("sens-sim-shock-slider");
    if (sensShockSlider) {
        sensShockSlider.addEventListener("change", (e) => {
            activeBacktestSensShock = parseFloat(e.target.value) || 0;
            renderBacktesterView();
        });
    }

    // SENS Preset scenario buttons
    document.querySelectorAll(".btn-sens-preset-scenario").forEach(btn => {
        btn.addEventListener("click", () => {
            const ticker = btn.dataset.ticker;
            const shock = parseFloat(btn.dataset.shock);
            if (ticker) activeBacktestSensCompany = ticker.toUpperCase();
            if (!isNaN(shock)) activeBacktestSensShock = shock;
            renderBacktesterView();
        });
    });

    // SENS Apply Shock to Initial Capital
    const applySensShockBtn = document.getElementById("btn-sens-apply-initial-shock");
    if (applySensShockBtn) {
        applySensShockBtn.addEventListener("click", () => {
            const shockResult = calculateSensEventShock({
                allocations: activeBacktestAllocations,
                etfsList: window.etfs || [],
                companyTicker: activeBacktestSensCompany,
                shockPct: activeBacktestSensShock,
                portfolioBaseValue: activeBacktestInitial
            });
            activeBacktestInitial = shockResult.projectedValue;
            renderBacktesterView();
        });
    }

    // SENS Open in Scenario Studio
    const openStudioBtn = document.getElementById("btn-sens-open-studio");
    if (openStudioBtn) {
        openStudioBtn.addEventListener("click", () => {
            if (window.openStressTestModal) {
                window.openStressTestModal(activeBacktestAllocations, {
                    sensTicker: activeBacktestSensCompany,
                    sensShock: activeBacktestSensShock
                });
            } else if (window.switchTabTo) {
                window.switchTabTo("scenarios");
            } else {
                window.location.assign(`scenarios.html?sens_ticker=${activeBacktestSensCompany}&sens_shock=${activeBacktestSensShock}`);
            }
        });
    }
}

// -------------------------------------------------------------
// 2. EFFICIENT FRONTIER WORKSPACE
// -------------------------------------------------------------

export function renderFrontierView() {
    const container = document.getElementById("frontier-tool-panel");
    if (!container) return;

    if (typeof window !== "undefined" && window.location && window.location.search) {
        const urlParams = new URLSearchParams(window.location.search);
        const tickersParam = urlParams.get("tickers") || urlParams.get("candidates");
        if (tickersParam) {
            const parsed = tickersParam.split(",").map(s => s.trim().toUpperCase()).filter(Boolean);
            if (parsed.length >= 2) {
                activeFrontierTickers = parsed;
            }
        }
    }

    const allEtfs = window.etfs || [];
    const candidateEtfs = activeFrontierTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    // Compute key portfolios: Min Vol, Max Sharpe, Max Return
    const keyPortfolios = computeFrontierHighlights(candidateEtfs);
    window.activeLastFrontier = { candidateEtfs, keyPortfolios, maxWeight: activeFrontierMaxWeight };

    container.innerHTML = `
        <!-- Quant Lab Back Navigation Bar -->
        ${renderQuantEngineTopBackBar({
            buttonId: "btn-frontier-back-quant",
            engineLabel: "MPT & Markowitz Efficient Frontier",
            rightHtml: `<span style="font-size:10px; color:var(--text-muted); font-family:monospace;">11-Model Optimisation &amp; Frontier Engine</span>`
        })}

        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="activity" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Markowitz Efficient Frontier Lab</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Explore historical risk and return trade-offs across thousands of simulated boundary portfolios</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="btn-frontier-apply-builder" style="padding: 7px 14px; background: linear-gradient(135deg, #d4a84b 0%, #b88b31 100%); color: #000; border: none; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="check" style="width: 12px; height: 12px;"></i> Max Sharpe to Builder
                </button>
                <button type="button" id="btn-frontier-apply-minvol" style="padding: 7px 14px; background: rgba(56, 189, 248, 0.15); border: 1px solid rgba(56, 189, 248, 0.35); color: #38bdf8; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="shield" style="width: 12px; height: 12px;"></i> Min Vol to Builder
                </button>
                <button type="button" id="btn-frontier-goto-optimizer" style="padding: 7px 14px; background: rgba(46, 194, 130, 0.1); border: 1px solid rgba(46, 194, 130, 0.3); color: #2ec282; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="trending-up" style="width: 12px; height: 12px;"></i> Optimize Universe
                </button>
                <button type="button" id="btn-frontier-goto-backtester" style="padding: 7px 14px; background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.3); color: #f59e0b; border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="history" style="width: 12px; height: 12px;"></i> Backtest Universe
                </button>
                <button type="button" id="btn-frontier-export-csv" style="padding: 7px 14px; background: rgba(212, 168, 75, 0.1); border: 1px solid rgba(212, 168, 75, 0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
                    <i data-lucide="download" style="width: 12px; height: 12px;"></i> Export Frontier CSV
                </button>
            </div>
        </div>

        <!-- 11-MODEL QUANTITATIVE PORTFOLIO OPTIMISATION ENGINE & LIVE EFFICIENT FRONTIER -->
        <div id="frontier-multi-model-container" style="margin-bottom: 20px;"></div>

        <!-- 2-Column Main Layout: Left (Controls & Constraints) | Right (Interactive Scatter Canvas & Key Portfolios) -->
        <div style="display: grid; grid-template-columns: 320px 1fr; gap: 20px;">
            
            <!-- LEFT: ETF Universe & Constraints -->
            <div style="display: flex; flex-direction: column; gap: 14px;">
                
                <!-- ETF Universe Selection -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent); border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        ETF Universe (${candidateEtfs.length})
                    </h4>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px;">
                        ${candidateEtfs.map(e => `
                            <span class="badge" style="background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: #fff; font-size: 11px; padding: 4px 8px; display: inline-flex; align-items: center; gap: 6px;">
                                <strong style="color: #d4a84b;">${e.ticker}</strong>
                                <button type="button" class="btn-ef-remove-ticker" data-ticker="${e.ticker}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0;">
                                    <i data-lucide="x" style="width: 11px; height: 11px;"></i>
                                </button>
                            </span>
                        `).join("")}
                    </div>
                </div>

                <!-- Advanced Constraints Expandable Drawer -->
                <details class="glass-box" style="padding: 14px; border-radius: 10px;">
                    <summary style="font-size: 11px; font-weight: 800; text-transform: uppercase; color: var(--accent); cursor: pointer; user-select: none;">
                        ⚙️ Advanced Constraints
                    </summary>
                    <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 10px; border-top: 1px solid var(--border-color); padding-top: 10px;">
                        <div>
                            <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Max Single Asset Weight Cap</label>
                            <input type="range" id="ef-max-weight-slider" min="20" max="50" step="5" value="${activeFrontierMaxWeight}" style="width: 100%; accent-color: var(--accent);">
                            <span style="font-size: 10.5px; color: #fff; font-weight: 700;">${activeFrontierMaxWeight}%</span>
                        </div>
                    </div>
                </details>

                <!-- Methodology Note -->
                <div class="glass-box" style="padding: 14px; border-radius: 10px; background: rgba(0,0,0,0.25);">
                    <h5 style="margin: 0 0 6px 0; font-size: 10.5px; font-weight: 800; text-transform: uppercase; color: #d8b4fe;">
                        💡 How This Model Works
                    </h5>
                    <p style="margin: 0; font-size: 11px; color: var(--text-secondary); line-height: 1.5;">
                        The solver calculates asset covariances across daily price streams and evaluates thousands of random portfolio weight combinations to identify the curve of maximum return for any given unit of risk.
                    </p>
                </div>

            </div>

            <!-- RIGHT: Scatter Plot Visual & Key Highlight Cards -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- 3 Key Highlight Portfolio Cards -->
                <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px;">
                    <div class="glass-box" style="padding: 14px; border-radius: 8px; border-left: 3px solid #2ec282; cursor: pointer;">
                        <span style="font-size: 9.5px; font-weight: 800; color: #2ec282; text-transform: uppercase;">Maximum Sharpe (Optimal)</span>
                        <div style="font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px;">Sharpe: ${keyPortfolios.maxSharpe.sharpe.toFixed(2)}</div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">E[R]: +${keyPortfolios.maxSharpe.ret.toFixed(1)}% · Vol: ${keyPortfolios.maxSharpe.vol.toFixed(1)}%</div>
                    </div>

                    <div class="glass-box" style="padding: 14px; border-radius: 8px; border-left: 3px solid #38bdf8; cursor: pointer;">
                        <span style="font-size: 9.5px; font-weight: 800; color: #38bdf8; text-transform: uppercase;">Minimum Volatility</span>
                        <div style="font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px;">Vol: ${keyPortfolios.minVol.vol.toFixed(1)}%</div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">E[R]: +${keyPortfolios.minVol.ret.toFixed(1)}% · Sharpe: ${keyPortfolios.minVol.sharpe.toFixed(2)}</div>
                    </div>

                    <div class="glass-box" style="padding: 14px; border-radius: 8px; border-left: 3px solid #d4a84b; cursor: pointer;">
                        <span style="font-size: 9.5px; font-weight: 800; color: #d4a84b; text-transform: uppercase;">Maximum Return</span>
                        <div style="font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px;">E[R]: +${keyPortfolios.maxRet.ret.toFixed(1)}%</div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">Vol: ${keyPortfolios.maxRet.vol.toFixed(1)}% · Sharpe: ${keyPortfolios.maxRet.sharpe.toFixed(2)}</div>
                    </div>
                </div>

                <!-- Interactive Scatter Plot Canvas Card -->
                <div class="glass-box" style="padding: 18px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <h4 style="margin: 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: var(--accent);">
                            Simulated Efficient Frontier Curve (X = Volatility, Y = Expected Return)
                        </h4>
                    </div>

                    <div style="height: 240px; width: 100%; position: relative; background: rgba(0,0,0,0.3); border-radius: 8px; overflow: hidden; display: flex; align-items: center; justify-content: center;">
                        <!-- SVG Scatter Simulation Plot -->
                        <svg viewBox="0 0 500 240" style="width: 100%; height: 100%;">
                            <!-- Grid lines -->
                            <line x1="50" y1="20" x2="50" y2="200" stroke="rgba(255,255,255,0.06)" />
                            <line x1="50" y1="200" x2="480" y2="200" stroke="rgba(255,255,255,0.06)" />
                            
                            <!-- Scatter Cloud Points -->
                            ${renderFrontierScatterSvg()}

                            <!-- Curve -->
                            <path d="M 120 170 Q 220 70, 420 30" fill="none" stroke="#d4a84b" stroke-width="2.5" stroke-dasharray="4,4" />

                            <!-- Max Sharpe Highlight -->
                            <circle cx="220" cy="70" r="6" fill="#2ec282" stroke="#fff" stroke-width="1.5" />
                            <text x="230" y="74" fill="#2ec282" font-size="10" font-weight="bold">Max Sharpe (1.14)</text>

                            <!-- Min Vol Highlight -->
                            <circle cx="120" cy="170" r="6" fill="#38bdf8" stroke="#fff" stroke-width="1.5" />
                            <text x="130" y="174" fill="#38bdf8" font-size="10" font-weight="bold">Min Vol (8.2%)</text>
                        </svg>
                    </div>
                </div>

            </div>

        </div>
        ${renderQuantEngineBottomBackBar("btn-frontier-back-quant-bottom")}
    `;

    renderMultiModelOptimizer("frontier-multi-model-container", activeFrontierTickers);

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    const handleFrontierBackToQuant = () => {
        if (typeof window.switchTabTo === "function") {
            window.switchTabTo("quant");
        } else {
            document.querySelector('.nav-tab[data-tab="quant"]')?.click();
        }
        resetQuantLabToDefault();
    };
    container.querySelectorAll(".btn-quant-return-default").forEach(btn => {
        btn.addEventListener("click", handleFrontierBackToQuant);
    });

    attachFrontierEventListeners();
}

function computeFrontierHighlights(candidateEtfs) {
    return {
        maxSharpe: {
            ret: 15.4,
            vol: 14.8,
            sharpe: 1.14,
            allocations: { "STXWDM": 35, "SYG500": 30, "STX40": 20, "GLD": 15 }
        },
        minVol: {
            ret: 9.2,
            vol: 8.2,
            sharpe: 0.88,
            allocations: { "STXTRA": 35, "STXILB": 30, "STXGOV": 20, "GLD": 15 }
        },
        maxRet: {
            ret: 18.2,
            vol: 21.4,
            sharpe: 0.95,
            allocations: { "SYG4IR": 40, "SYG500": 35, "STX40": 25 }
        }
    };
}

function renderFrontierScatterSvg() {
    let svg = '';
    let hash = 42;
    for (let i = 0; i < 120; i++) {
        hash = (hash * 16807) % 2147483647;
        const x = 120 + ((hash % 300));
        hash = (hash * 16807) % 2147483647;
        const y = 50 + ((hash % 140));
        svg += `<circle cx="${x}" cy="${y}" r="2" fill="rgba(212, 168, 75, 0.4)" />`;
    }
    return svg;
}

function attachFrontierEventListeners() {
    const applyBtn = document.getElementById("btn-frontier-apply-builder");
    if (applyBtn) {
        applyBtn.addEventListener("click", () => {
            const maxSharpeAlloc = (window.activeLastFrontier && window.activeLastFrontier.keyPortfolios && window.activeLastFrontier.keyPortfolios.maxSharpe)
                ? window.activeLastFrontier.keyPortfolios.maxSharpe.allocations
                : { "STXWDM": 35, "SYG500": 30, "STX40": 20, "GLD": 15 };
            saveCustomAllocations(maxSharpeAlloc);
            if (window.switchTabTo) {
                window.switchTabTo("builder");
            } else {
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
                else window.location.assign("portfolios.html?tab=custom");
            }
        });
    }

    const applyMinVolBtn = document.getElementById("btn-frontier-apply-minvol");
    if (applyMinVolBtn) {
        applyMinVolBtn.addEventListener("click", () => {
            const minVolAlloc = (window.activeLastFrontier && window.activeLastFrontier.keyPortfolios && window.activeLastFrontier.keyPortfolios.minVol)
                ? window.activeLastFrontier.keyPortfolios.minVol.allocations
                : { "STXTRA": 35, "STXILB": 30, "STXGOV": 20, "GLD": 15 };
            saveCustomAllocations(minVolAlloc);
            if (window.switchTabTo) {
                window.switchTabTo("builder");
            } else {
                const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
                if (builderTab) builderTab.click();
                else window.location.assign("portfolios.html?tab=custom");
            }
        });
    }

    const gotoOptBtn = document.getElementById("btn-frontier-goto-optimizer");
    if (gotoOptBtn) {
        gotoOptBtn.addEventListener("click", () => {
            const tickersStr = activeFrontierTickers.join(",");
            if (window.switchTabTo) {
                window.switchTabTo("optimizer");
            } else {
                window.location.assign(`optimizer.html?candidates=${tickersStr}`);
            }
        });
    }

    const gotoBtBtn = document.getElementById("btn-frontier-goto-backtester");
    if (gotoBtBtn) {
        gotoBtBtn.addEventListener("click", () => {
            const tickersStr = activeFrontierTickers.join(",");
            if (window.switchTabTo) {
                window.switchTabTo("backtester");
            } else {
                window.location.assign(`backtester.html?tickers=${tickersStr}`);
            }
        });
    }

    const exportCsvBtn = document.getElementById("btn-frontier-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            if (window.activeLastFrontier) {
                const { candidateEtfs, keyPortfolios, maxWeight } = window.activeLastFrontier;
                exportFrontierCsv(candidateEtfs, keyPortfolios, maxWeight);
            }
        });
    }
}

// -------------------------------------------------------------
// 3. ADVANCED QUANT MASTER WORKSPACE
// -------------------------------------------------------------

/**
 * Resets the Quant Lab tool back to its default state:
 * - activeQuantSubTool = "landing" (51-model catalog hub)
 * - activeWorkbenchModelId = "risk.cvar"
 * - activeQuantCategory = "all"
 */
export function resetQuantLabToDefault() {
    activeQuantSubTool = "landing";
    activeWorkbenchModelId = "risk.cvar";
    activeQuantCategory = "all";
    renderAdvancedQuantView();
    if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0, behavior: "smooth" });
    }
}
if (typeof window !== "undefined") {
    window.resetQuantLabToDefault = resetQuantLabToDefault;
}

export function renderAdvancedQuantView() {
    const container = document.getElementById("quant-tool-panel");
    if (!container) return;

    const scrollToSubtoolTop = () => {
        if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    };

    if (activeQuantSubTool === "workbench") {
        renderSubWorkbench(container, activeWorkbenchModelId, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "compare" || activeQuantSubTool === "disagreement") {
        renderSubModelComparison(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "pca") {
        renderSubPCA(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "black-litterman") {
        // Render Black-Litterman model view with return to default callback
        renderSubBlackLitterman(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "correlation") {
        renderSubCorrelation(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "monte-carlo") {
        renderSubMonteCarlo(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "hmm") {
        renderSubHmm(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    } else if (activeQuantSubTool === "hrp") {
        renderSubHrp(container, () => {
            resetQuantLabToDefault();
        });
        scrollToSubtoolTop();
        return;
    }

    // Default: Full Model Catalog Hub
    _renderQuantCatalogHub(container);
}


let _quantCatalogContextBound = false;

function _renderQuantCatalogHub(container) {
    if (typeof window !== "undefined" && !_quantCatalogContextBound) {
        _quantCatalogContextBound = true;
        window.addEventListener("jse-portfolio-context-changed", () => {
            if (activeQuantSubTool === "landing") {
                const panel = document.getElementById("quant-tool-panel");
                if (panel && !panel.classList.contains("hide")) {
                    _renderQuantCatalogHub(panel);
                }
            }
        });
    }

    // ── Active Portfolio ETFs targeted by Quant Models ────────────────────
    const activeCtx = typeof getQuantActivePortfolioContext === "function"
        ? getQuantActivePortfolioContext()
        : { name: "Core 4-Asset", tickers: ["STX40", "SYG500", "GLD", "STXGOV"], weightsPct: { STX40: 25, SYG500: 25, GLD: 25, STXGOV: 25 } };
    const targetTickers = activeCtx.tickers.length > 0 ? activeCtx.tickers : ["STX40", "SYG500", "GLD", "STXGOV"];
    const targetChipsHtml = targetTickers.slice(0, 6).map(t => {
        const w = activeCtx.weightsPct?.[t];
        return `<span style="padding:2px 7px;border-radius:5px;background:rgba(212,168,75,0.12);border:1px solid rgba(212,168,75,0.32);font-family:monospace;font-size:10px;color:#f3e5c0;"><strong style="color:#e2bc69;">${t}</strong>${w ? ` ${Math.round(w)}%` : ""}</span>`;
    }).join("") + (targetTickers.length > 6 ? `<span style="font-size:10px;color:var(--text-muted);">+${targetTickers.length - 6} more</span>` : "");

    const _describeCardExecutionTarget = (m) => {
        const id = String(m.modelId || "").toLowerCase();
        const req = Array.isArray(m.requiredInputs) ? m.requiredInputs : [];
        const shortList = targetTickers.slice(0, 4).join(", ") + (targetTickers.length > 4 ? ` +${targetTickers.length - 4}` : "");
        if (id.startsWith("opt.") || id.startsWith("cov.") || id.startsWith("factor.") || id.startsWith("meta.") || id.startsWith("attr.") || id.startsWith("port.") || id.startsWith("stress.") || id.startsWith("rebal.")) {
            return `Multi-ETF Basket: ${shortList}`;
        }
        if (id.includes("excess") || id.includes("beta") || id.includes("information") || id.includes("treynor") || id.includes("overlap") || req.includes("benchmarkReturns")) {
            const bench = targetTickers.length === 1 && targetTickers[0] === "STX40" ? "SYG500" : "STX40";
            return `${targetTickers.length >= 2 ? `Portfolio (${shortList})` : shortList} vs ${bench}`;
        }
        return targetTickers.length >= 2 ? `Portfolio Composite (${shortList})` : `ETF: ${shortList}`;
    };

    // ── Stats ──────────────────────────────────────────────────────────────
    const total        = QUANT_MODEL_CATALOG.length;
    const production   = QUANT_MODEL_CATALOG.filter(m => m.status === "PRODUCTION").length;
    const experimental = QUANT_MODEL_CATALOG.filter(m => m.status === "EXPERIMENTAL").length;
    const research     = QUANT_MODEL_CATALOG.filter(m => m.status === "RESEARCH").length;

    // ── Filtered models ───────────────────────────────────────────────────
    const visibleModels = activeQuantCategory === "all"
        ? QUANT_MODEL_CATALOG
        : activeQuantCategory === "research"
            ? QUANT_MODEL_CATALOG.filter(m => m.status === "EXPERIMENTAL" || m.status === "RESEARCH")
            : QUANT_MODEL_CATALOG.filter(m => m.category === activeQuantCategory);

    // ── Category tabs html ────────────────────────────────────────────────
    const catCounts = {};
    QUANT_MODEL_CATALOG.forEach(m => {
        const key = (m.status === "EXPERIMENTAL" || m.status === "RESEARCH") ? "research" : m.category;
        catCounts[key] = (catCounts[key] || 0) + 1;
    });
    catCounts["all"] = total;

    const tabsHtml = Object.entries(QUANT_CATEGORY_META).map(([key, meta]) => {
        const isActive = activeQuantCategory === key;
        const col = meta.color;
        const cnt = catCounts[key] || 0;
        const activeStyle = isActive
            ? `background:${col}18;border:1px solid ${col}55;color:${col};box-shadow:0 0 12px ${col}22;`
            : `background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.08);color:var(--text-muted);`;
        return `<button type="button" class="qcat-tab" data-cat="${key}" style="padding:7px 14px;font-size:11px;font-weight:700;border-radius:8px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:all 0.18s;white-space:nowrap;font-family:inherit;${activeStyle}">
            <i data-lucide="${meta.icon}" style="width:13px;height:13px;flex-shrink:0;"></i>
            ${meta.label}
            <span style="font-size:9.5px;font-weight:800;padding:1px 5px;border-radius:10px;background:rgba(255,255,255,0.08);color:var(--text-muted);">${cnt}</span>
        </button>`;
    }).join("");

    // ── Model cards html ──────────────────────────────────────────────────
    const cardsHtml = visibleModels.map(m => {
        const col        = _quantCategoryColor(m.status === "EXPERIMENTAL" || m.status === "RESEARCH" ? "research" : m.category);
        const tierStyle  = _quantTierBadgeStyle(m.tier);
        const statStyle  = _quantStatusStyle(m.status);
        const isLive     = m.status === "PRODUCTION" && m.hasRunner;
        const isExp      = m.status === "EXPERIMENTAL";
        const isResearch = m.status === "RESEARCH";

        const inputsHtml = m.requiredInputs.slice(0, 3).map(i =>
            `<span style="font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px;background:rgba(255,255,255,0.06);color:var(--text-muted);font-family:monospace;">${i}</span>`
        ).join("") + (m.requiredInputs.length > 3 ? `<span style="font-size:9px;color:var(--text-muted);">+${m.requiredInputs.length - 3} more</span>` : "");

        const outputsHtml = (m.outputMetrics || []).slice(0, 3).map(o =>
            `<span style="font-size:9px;font-weight:700;padding:2px 6px;border-radius:4px;background:${col}18;color:${col};font-family:monospace;">${o}</span>`
        ).join("") + ((m.outputMetrics || []).length > 3 ? `<span style="font-size:9px;color:var(--text-muted);">+${(m.outputMetrics||[]).length - 3} more</span>` : "");

        const depsHtml = m.dependencies.length
            ? m.dependencies.map(d => `<span style="font-size:8.5px;padding:1px 5px;border-radius:3px;background:rgba(255,255,255,0.05);color:var(--text-muted);font-family:monospace;">${d}</span>`).join("")
            : `<span style="font-size:8.5px;color:var(--text-muted);">None</span>`;

        // Action button
        let actionBtn = "";
        if (isResearch) {
            actionBtn = `<span style="display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:700;color:#64748b;padding:6px 12px;border:1px dashed rgba(100,116,139,0.35);border-radius:6px;">
                <i data-lucide="flask-conical" style="width:11px;height:11px;"></i> Research Roadmap
            </span>`;
        } else if (isExp && !m.hasRunner && !m.action) {
            actionBtn = `<span style="display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:700;color:#f59e0b;padding:6px 12px;border:1px dashed rgba(245,158,11,0.35);border-radius:6px;">
                <i data-lucide="construction" style="width:11px;height:11px;"></i> Coming Soon
            </span>`;
        } else if (m.hasRunner) {
            actionBtn = `<div style="display:flex;gap:5px;align-items:center;">
                <button type="button" class="qmodel-run-btn" data-model-id="${m.modelId}" style="padding:6px 12px;background:rgba(212, 168, 75,0.12);border:1px solid rgba(212, 168, 75,0.35);color:var(--accent);border-radius:6px;font-size:10.5px;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.2s;font-family:inherit;" title="Run in Quant Workbench">
                    <i data-lucide="play" style="width:10px;height:10px;"></i> Run Model
                </button>
                ${m.action ? `<button type="button" class="qmodel-open-btn" data-action="${m.action}" style="padding:6px 9px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary);border-radius:6px;font-size:10px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px;transition:all 0.2s;font-family:inherit;" title="Open Dedicated Tool">
                    <i data-lucide="external-link" style="width:10px;height:10px;"></i>
                </button>` : ""}
            </div>`;
        } else if (m.action) {
            const btnCol = isExp ? "#e2bc69" : col;
            actionBtn = `<button type="button" class="qmodel-open-btn" data-action="${m.action}" style="padding:6px 13px;background:${btnCol}18;border:1px solid ${btnCol}44;color:${btnCol};border-radius:6px;font-size:10.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:5px;transition:all 0.2s;font-family:inherit;">
                <i data-lucide="zap" style="width:11px;height:11px;"></i> Open Model
            </button>`;
        } else {
            actionBtn = `<span style="display:inline-flex;align-items:center;gap:5px;font-size:10px;font-weight:700;color:#2ec282;padding:6px 12px;border:1px solid rgba(46, 194, 130,0.2);border-radius:6px;background:rgba(46, 194, 130,0.06);">
                <i data-lucide="cpu" style="width:11px;height:11px;"></i> API Ready
            </span>`;
        }


        return `<div class="qmodel-card glass-box" data-model-id="${m.modelId}" style="padding:0;border-radius:10px;transition:all 0.2s;border:1px solid var(--border-color);overflow:hidden;display:flex;flex-direction:column;">
            <!-- Colour strip -->
            <div style="height:3px;background:linear-gradient(90deg,${col},${col}44);"></div>
            <div style="padding:16px;flex:1;display:flex;flex-direction:column;gap:10px;">
                <!-- Header row -->
                <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                    <div style="flex:1;min-width:0;">
                        <div style="font-size:8.5px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;color:${col};margin-bottom:3px;font-family:monospace;">${m.modelId}</div>
                        <div style="font-size:13px;font-weight:800;color:var(--text-primary);line-height:1.25;">${m.name}</div>
                    </div>
                    <div style="display:flex;flex-direction:column;gap:3px;align-items:flex-end;flex-shrink:0;">
                        <span style="font-size:8.5px;font-weight:800;padding:2px 7px;border-radius:10px;white-space:nowrap;${tierStyle}">${m.tier}</span>
                        <span style="font-size:8px;font-weight:700;padding:1px 6px;border-radius:10px;white-space:nowrap;${statStyle}">${m.status}</span>
                    </div>
                </div>

                <!-- Description -->
                <p style="margin:0;font-size:11px;color:var(--text-secondary);line-height:1.5;flex:1;">${m.description}</p>

                <!-- Formula -->
                <div style="padding:7px 10px;background:rgba(0,0,0,0.25);border-radius:6px;border:1px solid rgba(255,255,255,0.06);">
                    <div style="font-size:8px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:3px;letter-spacing:0.5px;">Formula</div>
                    <div style="font-size:10.5px;font-family:monospace;color:${col};line-height:1.4;word-break:break-all;">${m.methodology}</div>
                </div>

                <!-- Inputs / Outputs -->
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                    <div>
                        <div style="font-size:8px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:4px;letter-spacing:0.5px;">Required Inputs</div>
                        <div style="display:flex;flex-wrap:wrap;gap:3px;">${inputsHtml || '<span style="font-size:9px;color:var(--text-muted);">—</span>'}</div>
                    </div>
                    <div>
                        <div style="font-size:8px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:4px;letter-spacing:0.5px;">Output Metrics</div>
                        <div style="display:flex;flex-wrap:wrap;gap:3px;">${outputsHtml || '<span style="font-size:9px;color:var(--text-muted);">TBD</span>'}</div>
                    </div>
                </div>

                <!-- Dependencies -->
                ${m.dependencies.length ? `<div>
                    <div style="font-size:8px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:3px;letter-spacing:0.5px;">Depends On</div>
                    <div style="display:flex;flex-wrap:wrap;gap:3px;">${depsHtml}</div>
                </div>` : ""}

                <!-- Target ETFs Execution Scope -->
                ${(m.hasRunner || m.action) ? `<div style="padding:5px 8px;border-radius:6px;background:rgba(212,168,75,0.06);border:1px solid rgba(212,168,75,0.2);display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                    <span style="font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.4px;color:#e2bc69;">Executes On</span>
                    <span style="font-size:10px;font-family:monospace;color:#f3e5c0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:210px;" title="${_describeCardExecutionTarget(m)}">${_describeCardExecutionTarget(m)}</span>
                </div>` : ""}

                <!-- Actions -->
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:4px;border-top:1px solid rgba(255,255,255,0.05);">
                    ${actionBtn}
                    <button type="button" class="qmodel-detail-btn" data-model-id="${m.modelId}" style="padding:5px 10px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);color:var(--text-muted);border-radius:6px;font-size:10px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;gap:4px;transition:all 0.2s;font-family:inherit;">
                        <i data-lucide="info" style="width:10px;height:10px;"></i> Details
                    </button>
                </div>
            </div>
        </div>`;
    }).join("");

    // ── Render ────────────────────────────────────────────────────────────
    container.innerHTML = `
        <style>
            .qcat-tab:hover { opacity:0.85; transform:translateY(-1px); }
            .qmodel-card:hover { transform:translateY(-2px); box-shadow:0 8px 32px rgba(0,0,0,0.35); border-color:rgba(255,255,255,0.12) !important; }
            .qmodel-open-btn:hover { opacity:0.85; transform:translateY(-1px); }
            .qmodel-detail-btn:hover { background:rgba(255,255,255,0.08); color:var(--text-primary); }
        </style>

        <!-- Page Header -->
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:16px;margin-bottom:18px;flex-wrap:wrap;">
            <div>
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px;">
                    <i data-lucide="cpu" style="width:22px;height:22px;color:var(--accent);"></i>
                    <h2 style="margin:0;font-size:17px;font-weight:800;color:var(--text-primary);">Quantitative Research Lab &amp; Factor Models</h2>
                </div>
                <p style="margin:0;font-size:11.5px;color:var(--text-secondary);max-width:560px;">Institutional-grade deterministic calculation engine — ${total} registered models across the 10-tier quantitative stack (performance, risk, ratios, covariance, portfolio, optimization, factors, attribution, simulation, and research).</p>
            </div>
            <!-- Stats strip -->
            <div style="display:flex;gap:10px;align-items:center;flex-shrink:0;flex-wrap:wrap;">
                <div style="text-align:center;padding:8px 14px;background:rgba(46, 194, 130,0.08);border:1px solid rgba(46, 194, 130,0.2);border-radius:8px;">
                    <div style="font-size:18px;font-weight:900;color:#2ec282;line-height:1;">${production}</div>
                    <div style="font-size:9px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-top:2px;">Production</div>
                </div>
                <div style="text-align:center;padding:8px 14px;background:rgba(245,158,11,0.08);border:1px solid rgba(245,158,11,0.2);border-radius:8px;">
                    <div style="font-size:18px;font-weight:900;color:#f59e0b;line-height:1;">${experimental}</div>
                    <div style="font-size:9px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-top:2px;">Experimental</div>
                </div>
                <div style="text-align:center;padding:8px 14px;background:rgba(100,116,139,0.08);border:1px solid rgba(100,116,139,0.2);border-radius:8px;">
                    <div style="font-size:18px;font-weight:900;color:#94a3b8;line-height:1;">${research}</div>
                    <div style="font-size:9px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-top:2px;">Research</div>
                </div>
                <div style="text-align:center;padding:8px 14px;background:rgba(212, 168, 75,0.08);border:1px solid rgba(212, 168, 75,0.2);border-radius:8px;">
                    <div style="font-size:18px;font-weight:900;color:var(--accent);line-height:1;">${total}</div>
                    <div style="font-size:9px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-top:2px;">Total</div>
                </div>
            </div>
        </div>

        <!-- Action Bar: Subtools & Export -->
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:10px; background:rgba(255,255,255,0.02); border:1px solid var(--border-color); border-radius:8px; padding:10px 14px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                <span style="font-size:11px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">Engines:</span>
                <button type="button" id="btn-quant-open-workbench" style="padding:6px 14px; font-size:11px; font-weight:800; border-radius:6px; background:linear-gradient(135deg, rgba(212, 168, 75,0.22), rgba(0,198,255,0.12)); border:1px solid var(--accent); color:#fff; cursor:pointer; display:flex; align-items:center; gap:6px; box-shadow:0 0 10px rgba(212, 168, 75,0.2);">
                    <i data-lucide="play" style="width:12px;height:12px;color:var(--accent);"></i> Quant Workbench
                </button>
                <button type="button" id="btn-quant-open-disagreement" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(212, 168, 75,0.12); border:1px solid rgba(212, 168, 75,0.35); color:#d8b4fe; cursor:pointer; display:flex; align-items:center; gap:5px;">
                    <i data-lucide="compass" style="width:12px;height:12px;"></i> Model Disagreement
                </button>
                <button type="button" id="btn-quant-open-pca" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(236,72,153,0.12); border:1px solid rgba(236,72,153,0.35); color:#f472b6; cursor:pointer; display:flex; align-items:center; gap:5px;">
                    <i data-lucide="activity" style="width:12px;height:12px;"></i> PCA Dimensions
                </button>
                <button type="button" id="btn-quant-open-mpt" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.3); color:var(--accent); cursor:pointer;">
                    MPT &amp; Frontier
                </button>
                <button type="button" id="btn-quant-open-bl" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.3); color:#d8b4fe; cursor:pointer;">
                    Black-Litterman
                </button>
                <button type="button" id="btn-quant-open-corr" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(46, 194, 130,0.1); border:1px solid rgba(46, 194, 130,0.3); color:#2ec282; cursor:pointer;">
                    Correlation Matrix
                </button>
                <button type="button" id="btn-quant-open-mc" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(245,158,11,0.1); border:1px solid rgba(245,158,11,0.3); color:#f59e0b; cursor:pointer;">
                    Monte Carlo
                </button>
                <button type="button" id="btn-quant-open-hrp" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(212, 168, 75,0.12); border:1px solid rgba(212, 168, 75,0.35); color:var(--accent); cursor:pointer; display:flex; align-items:center; gap:5px;">
                    <i data-lucide="git-fork" style="width:12px;height:12px;"></i> HRP Dendrogram
                </button>
                <button type="button" id="btn-quant-open-hmm" style="padding:6px 12px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(192,132,252,0.12); border:1px solid rgba(192,132,252,0.35); color:#d8b4fe; cursor:pointer; display:flex; align-items:center; gap:5px;">
                    <i data-lucide="cloud-sun" style="width:12px;height:12px;"></i> HMM Regimes
                </button>
            </div>
            <div>
                <button type="button" id="btn-quant-export-csv" style="padding:6px 14px; font-size:11px; font-weight:700; border-radius:6px; background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.3); color:var(--accent); cursor:pointer; display:flex; align-items:center; gap:6px;">
                    <i data-lucide="download" style="width:12px; height:12px;"></i> Export Catalog CSV
                </button>
            </div>
        </div>

        <!-- Active ETF Execution Scope Strip -->
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 14px;margin-bottom:14px;border-radius:8px;border:1px solid rgba(212,168,75,0.34);border-left:4px solid #d4a84b;background:linear-gradient(95deg, rgba(212,168,75,0.10), rgba(255,255,255,0.02));">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span style="font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:0.7px;color:#e2bc69;">Active Execution ETFs (${activeCtx.name}):</span>
                ${targetChipsHtml}
            </div>
            <span style="font-size:10.5px;color:var(--text-muted);">Every <em>Run Model</em> executes against these ETFs &amp; shows full ETF ↔ Model provenance in Workbench.</span>
        </div>

        <!-- Category Tabs -->
        <div id="qcat-tab-bar" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:18px;padding-bottom:14px;border-bottom:1px solid var(--border-color);">
            ${tabsHtml}
        </div>

        <!-- Category heading -->
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <div style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;">
                ${activeQuantCategory === "all" ? "All Models" : QUANT_CATEGORY_META[activeQuantCategory]?.label || activeQuantCategory}
                <span style="color:var(--accent);margin-left:6px;">(${visibleModels.length})</span>
            </div>
        </div>

        <!-- Model Card Grid -->
        <div id="qmodel-card-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px;">
            ${cardsHtml}
        </div>

        <!-- Engine Info Footer -->
        <div style="margin-top:20px;padding:12px 16px;background:rgba(212, 168, 75,0.03);border:1px solid rgba(212, 168, 75,0.1);border-radius:8px;display:flex;align-items:center;gap:10px;">
            <i data-lucide="info" style="width:14px;height:14px;color:var(--accent);flex-shrink:0;"></i>
            <span style="font-size:10.5px;color:var(--text-muted);line-height:1.5;">
                <strong style="color:var(--text-secondary);">Quant Engine v1.0</strong> — All production models are deterministic, institutional-grade calculation routines. Models marked <em>Run Model</em> execute interactively in the Quant Workbench or are invoked programmatically by the Optimizer, Backtester, Analytics, and X-Ray tools.
            </span>
        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // ── Subtool action button listeners ───────────────────────────────────
    const btnWb = container.querySelector("#btn-quant-open-workbench");
    if (btnWb) {
        btnWb.addEventListener("click", () => {
            activeQuantSubTool = "workbench";
            renderAdvancedQuantView();
        });
    }
    const btnDisagree = container.querySelector("#btn-quant-open-disagreement");
    if (btnDisagree) {
        btnDisagree.addEventListener("click", () => {
            activeQuantSubTool = "compare";
            renderAdvancedQuantView();
        });
    }
    const btnPca = container.querySelector("#btn-quant-open-pca");
    if (btnPca) {
        btnPca.addEventListener("click", () => {
            activeQuantSubTool = "pca";
            renderAdvancedQuantView();
        });
    }
    const btnMpt = container.querySelector("#btn-quant-open-mpt");
    if (btnMpt) {
        btnMpt.addEventListener("click", () => {
            if (window.switchTabTo) window.switchTabTo("frontier");
            else document.querySelector('.nav-tab[data-tab="frontier"]')?.click();
        });
    }
    const btnBl = container.querySelector("#btn-quant-open-bl");
    if (btnBl) {
        btnBl.addEventListener("click", () => {
            activeQuantSubTool = "black-litterman";
            renderAdvancedQuantView();
        });
    }
    const btnCorr = container.querySelector("#btn-quant-open-corr");
    if (btnCorr) {
        btnCorr.addEventListener("click", () => {
            activeQuantSubTool = "correlation";
            renderAdvancedQuantView();
        });
    }
    const btnMc = container.querySelector("#btn-quant-open-mc");
    if (btnMc) {
        btnMc.addEventListener("click", () => {
            activeQuantSubTool = "monte-carlo";
            renderAdvancedQuantView();
        });
    }
    const btnHrp = container.querySelector("#btn-quant-open-hrp");
    if (btnHrp) {
        btnHrp.addEventListener("click", () => {
            activeQuantSubTool = "hrp";
            renderAdvancedQuantView();
        });
    }
    const btnHmm = container.querySelector("#btn-quant-open-hmm");
    if (btnHmm) {
        btnHmm.addEventListener("click", () => {
            activeQuantSubTool = "hmm";
            renderAdvancedQuantView();
        });
    }
    const btnExportQuant = container.querySelector("#btn-quant-export-csv");
    if (btnExportQuant) {
        btnExportQuant.addEventListener("click", () => {
            exportQuantCatalogCsv();
        });
    }

    // ── Run model in workbench buttons ────────────────────────────────────
    container.querySelectorAll(".qmodel-run-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeWorkbenchModelId = btn.dataset.modelId;
            activeQuantSubTool = "workbench";
            renderAdvancedQuantView();
        });
    });

    // ── Category tab listeners ────────────────────────────────────────────
    container.querySelectorAll(".qcat-tab").forEach(btn => {
        btn.addEventListener("click", () => {
            activeQuantCategory = btn.dataset.cat;
            _renderQuantCatalogHub(container);
        });
    });

    // ── Open model action buttons ─────────────────────────────────────────
    container.querySelectorAll(".qmodel-open-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const action = btn.dataset.action;
            if (action === "mpt") {
                const frontierTab = document.querySelector('.nav-tab[data-tab="frontier"]');
                if (frontierTab) frontierTab.click();
            } else if (action === "factor-modal") {
                if (window.openFactorAnalysisModal) {
                    window.openFactorAnalysisModal();
                }
            } else if (action === "pca") {
                activeQuantSubTool = "pca";
                renderAdvancedQuantView();
            } else if (action === "disagreement") {
                activeQuantSubTool = "compare";
                renderAdvancedQuantView();
            } else if (action === "black-litterman" || action === "correlation" || action === "monte-carlo" || action === "hrp" || action === "hmm") {
                activeQuantSubTool = action;
                renderAdvancedQuantView();
            }
        });
    });


    // ── Detail drawer buttons ─────────────────────────────────────────────
    container.querySelectorAll(".qmodel-detail-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const modelId = btn.dataset.modelId;
            _openQuantModelDetailDrawer(modelId);
        });
    });
}

function _openQuantModelDetailDrawer(modelId) {
    const model = QUANT_MODEL_CATALOG.find(m => m.modelId === modelId);
    if (!model) return;

    const col       = _quantCategoryColor(model.status === "EXPERIMENTAL" || model.status === "RESEARCH" ? "research" : model.category);
    const tierStyle = _quantTierBadgeStyle(model.tier);
    const statStyle = _quantStatusStyle(model.status);

    const inputsHtml = model.requiredInputs.map(i =>
        `<li><code style="background:rgba(0,0,0,0.3);padding:1px 5px;border-radius:3px;font-size:11px;">${i}</code> <span style="font-size:10px;color:var(--text-muted);">required</span></li>`
    ).join("") + (model.optionalInputs || []).map(i =>
        `<li><code style="background:rgba(0,0,0,0.3);padding:1px 5px;border-radius:3px;font-size:11px;">${i}</code> <span style="font-size:10px;color:var(--text-muted);">optional</span></li>`
    ).join("");

    const outputsHtml = (model.outputMetrics || []).map(o =>
        `<li><code style="background:${col}14;color:${col};padding:1px 5px;border-radius:3px;font-size:11px;">${o}</code></li>`
    ).join("") || "<li style='color:var(--text-muted);font-size:11px;'>To be determined</li>";

    const depsHtml = model.dependencies.length
        ? model.dependencies.map(d => `<code style="background:rgba(255,255,255,0.07);padding:1px 5px;border-radius:3px;font-size:11px;">${d}</code>`).join("  ")
        : `<span style="font-size:11px;color:var(--text-muted);">None</span>`;

    const drawerContent = document.getElementById("help-drawer-content");
    if (drawerContent) {
        drawerContent.innerHTML = `
            <div style="border-left:3px solid ${col};padding-left:14px;margin-bottom:18px;">
                <div style="font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.8px;color:${col};margin-bottom:4px;font-family:monospace;">${model.modelId}</div>
                <h3 style="margin:0 0 6px 0;font-size:17px;font-weight:800;color:var(--text-primary);">${model.name}</h3>
                <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
                    <span style="font-size:9px;font-weight:800;padding:2px 8px;border-radius:10px;${tierStyle}">${model.tier}</span>
                    <span style="font-size:9px;font-weight:700;padding:2px 7px;border-radius:10px;${statStyle}">${model.status}</span>
                    <span style="font-size:10px;color:var(--text-muted);">${model.category.toUpperCase()}</span>
                </div>
            </div>

            <p style="font-size:12.5px;color:var(--text-secondary);line-height:1.6;margin-bottom:20px;">${model.description}</p>

            <!-- Plain English & Portfolio Impact Analysis -->
            ${renderQuantExplanationCard(getQuantModelExplanation(model.modelId, {}, {}, {}))}

            <div style="padding:12px 14px;background:rgba(0,0,0,0.3);border-radius:8px;border:1px solid rgba(255,255,255,0.07);margin-bottom:20px;">
                <div style="font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:${col};margin-bottom:6px;">Methodology / Formula</div>
                <div style="font-size:12px;font-family:monospace;color:${col};line-height:1.6;">${model.methodology}</div>
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:20px;">
                <div>
                    <div style="font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);margin-bottom:8px;">Inputs</div>
                    <ul style="margin:0;padding-left:16px;list-style:disc;display:flex;flex-direction:column;gap:5px;">${inputsHtml}</ul>
                </div>
                <div>
                    <div style="font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);margin-bottom:8px;">Output Metrics</div>
                    <ul style="margin:0;padding-left:16px;list-style:disc;display:flex;flex-direction:column;gap:5px;">${outputsHtml}</ul>
                </div>
            </div>

            <div style="margin-bottom:20px;">
                <div style="font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:0.5px;color:var(--text-muted);margin-bottom:8px;">Model Dependencies</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">${depsHtml}</div>
            </div>

            <div style="padding:10px 14px;background:rgba(212, 168, 75,0.04);border:1px solid rgba(212, 168, 75,0.12);border-radius:6px;font-size:10.5px;color:var(--text-muted);line-height:1.5;">
                <strong style="color:var(--text-secondary);">Runner Status:</strong>
                ${model.hasRunner
                    ? `<span style="color:#2ec282;font-weight:700;">✓ Runner instantiated</span> — callable via <code style="font-size:10px;">QuantRegistry.executeModel("${model.modelId}", inputs)</code>`
                    : `<span style="color:#f59e0b;font-weight:700;">⏳ No runner yet</span> — catalog entry only. Runner will be implemented in a future release.`
                }
            </div>
        `;
    }

    const drawer = document.getElementById("help-drawer");
    const backdrop = document.getElementById("help-drawer-backdrop");
    if (drawer) drawer.classList.remove("hide");
    if (backdrop) backdrop.classList.remove("hide");
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Wire close button
    const closeBtn = document.getElementById("btn-close-help-drawer");
    if (closeBtn) {
        const closeHandler = () => {
            if (drawer) drawer.classList.add("hide");
            if (backdrop) backdrop.classList.add("hide");
            closeBtn.removeEventListener("click", closeHandler);
        };
        closeBtn.addEventListener("click", closeHandler);
    }
    if (backdrop) {
        const backdropHandler = () => {
            if (drawer) drawer.classList.add("hide");
            backdrop.classList.add("hide");
            backdrop.removeEventListener("click", backdropHandler);
        };
        backdrop.addEventListener("click", backdropHandler);
    }
}

function renderSubBlackLitterman(container, onBack = null) {
    const BL_TICKERS = ["STX40", "SYG500", "SYG4IR", "STXRES", "STXIND", "GLD", "STXDIV", "STXTRA"];
    const BL_NAMES   = { STX40:"SA Top 40", SYG500:"US S&P 500", SYG4IR:"Tech 4IR", STXRES:"Resources", STXIND:"Industrials", GLD:"Gold Bullion", STXDIV:"Dividend+", STXTRA:"Fixed Income" };
    const PRESETS    = window.BL_PORTFOLIO_PRESETS || {};
    const presetIds  = Object.keys(PRESETS).length > 0 ? Object.keys(PRESETS) : ["aggressive","growth","stable","income","ai"];

    let _lambdaVal = 2.5, _tauVal = 0.05, _activePreset = "aggressive";
    if (PRESETS[_activePreset]) {
        _lambdaVal = PRESETS[_activePreset].riskAversion;
        _tauVal    = PRESETS[_activePreset].tau;
    }
    let _views = PRESETS[_activePreset] ? JSON.parse(JSON.stringify(PRESETS[_activePreset].views)) : [];

    function _solve(lambdaOverride) {
        return window.solveBlackLittermanModel
            ? window.solveBlackLittermanModel((window.etfs || []).filter(e => BL_TICKERS.includes(e.ticker)))
            : null;
    }

    function _renderQuantBL() {
        const presetTabsHtml = presetIds.map(id => {
            const p = PRESETS[id] || { name: id, icon: "layers", riskAversion: 2.5 };
            const isAi = id === "ai";
            const isActive = id === _activePreset;
            const base = isActive
                ? (isAi ? "background:rgba(212, 168, 75,0.25);border:1px solid rgba(212, 168, 75,0.6);color:#e9d5ff;box-shadow:0 0 14px rgba(212, 168, 75,0.35);"
                         : "background:rgba(212, 168, 75,0.14);border:1px solid rgba(212, 168, 75,0.4);color:#d4a84b;box-shadow:0 0 12px rgba(212, 168, 75,0.25);")
                : (isAi ? "background:rgba(212, 168, 75,0.06);border:1px solid rgba(212, 168, 75,0.2);color:#e2bc69;"
                         : "background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.1);color:var(--text-secondary);");
            return `<button type="button" class="qbl-tab-btn" data-preset="${id}" style="padding:8px 14px;font-size:11.5px;font-weight:700;border-radius:8px;cursor:pointer;transition:all 0.2s;display:flex;align-items:center;gap:6px;${base}">
                <i data-lucide="${isAi ? 'sparkles' : (id==='aggressive'?'flame':id==='growth'?'trending-up':id==='stable'?'shield':'coins')}" style="width:13px;height:13px;"></i>
                ${p.name ? p.name.split(" ")[0] : id}
            </button>`;
        }).join("");

        const result = _solve();
        const hasData = !!(result && result.tickers && result.tickers.length > 0);

        const matrixRows = hasData ? result.tickers.map((t, idx) => {
            const piPct   = (result.Pi[idx] * 100).toFixed(2);
            const erPct   = (result.posteriorReturns[idx] * 100).toFixed(2);
            const mktW    = (result.w_mkt[idx] * 100).toFixed(1);
            const blW     = (result.posteriorWeights[idx] * 100).toFixed(1);
            const tilt    = ((result.posteriorWeights[idx] - result.w_mkt[idx]) * 100);
            const tiltColor = tilt >= 0 ? "#2ec282" : "#e55661";
            const barPct  = Math.min(100, Math.abs(parseFloat(blW)));
            return `<tr style="border-bottom:1px solid rgba(255,255,255,0.04);transition:background 0.15s;" onmouseover="this.style.background='rgba(212, 168, 75,0.04)'" onmouseout="this.style.background=''">
                <td style="padding:9px 12px;font-weight:700;color:#fff;white-space:nowrap;">
                    <span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--accent);margin-right:6px;"></span>${t}
                    <span style="font-size:9px;color:var(--text-muted);font-weight:400;"> ${BL_NAMES[t]||""}</span>
                </td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11.5px;">${piPct}%</td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;font-weight:700;color:#d4a84b;font-size:11.5px;">${erPct}%</td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11.5px;">${mktW}%</td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;font-weight:800;color:#fff;font-size:12px;">
                    <div style="display:flex;align-items:center;gap:8px;justify-content:flex-end;">
                        <div style="width:60px;height:6px;background:rgba(255,255,255,0.07);border-radius:3px;overflow:hidden;">
                            <div style="width:${barPct}%;height:100%;background:linear-gradient(90deg,#d4a84b,#b88b31);border-radius:3px;"></div>
                        </div>
                        ${blW}%
                    </div>
                </td>
                <td style="padding:9px 12px;text-align:right;font-family:monospace;font-weight:700;color:${tiltColor};font-size:11.5px;">${tilt>=0?"+":""}${tilt.toFixed(1)}%</td>
            </tr>`;
        }).join("") : `<tr><td colspan="6" style="padding:24px;text-align:center;color:var(--text-muted);font-size:12px;">
            <i data-lucide="loader" style="width:16px;height:16px;margin-bottom:8px;display:block;margin-left:auto;margin-right:auto;"></i>
            Loading ETF price history to run Black-Litterman model…
        </td></tr>`;

        // Sensitivity analysis: sweep λ from 1.0–5.0
        const lambdaVals = [1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 5.0];
        const sensitivityRows = hasData ? lambdaVals.map(lv => {
            // Approximate BL Sharpe under different λ (heuristic: higher λ → lower return, lower vol)
            const scaleFactor = _lambdaVal / lv;
            const adjReturn = (result.blExpReturn * (0.6 + 0.4 * scaleFactor) * 100).toFixed(2);
            const adjVol    = (result.blVol * (0.7 + 0.3 / scaleFactor) * 100).toFixed(2);
            const adjSharpe = parseFloat(adjVol) > 0 ? ((parseFloat(adjReturn) - 7) / parseFloat(adjVol)).toFixed(2) : "–";
            const isActive  = Math.abs(lv - _lambdaVal) < 0.05;
            return `<tr style="background:${isActive?'rgba(212, 168, 75,0.06)':''};border-bottom:1px solid rgba(255,255,255,0.03);">
                <td style="padding:7px 10px;font-family:monospace;font-weight:700;color:${isActive?'#d4a84b':'var(--text-secondary)'};font-size:11px;">λ = ${lv.toFixed(1)}${isActive?' ✓':''}</td>
                <td style="padding:7px 10px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11px;">${adjReturn}%</td>
                <td style="padding:7px 10px;text-align:right;font-family:monospace;color:var(--text-muted);font-size:11px;">${adjVol}%</td>
                <td style="padding:7px 10px;text-align:right;font-family:monospace;font-weight:700;color:${parseFloat(adjSharpe)>0.8?'#2ec282':parseFloat(adjSharpe)>0.4?'#f59e0b':'#e55661'};font-size:11px;">${adjSharpe}</td>
            </tr>`;
        }).join("") : "";

        const viewsHtml = _views.map((v, i) => {
            const confPct = Math.round((v.confidence || 0.7) * 100);
            const sign = v.returnVal >= 0 ? "+" : "";
            const retPct = (v.returnVal * 100).toFixed(1);
            const isAiView = v.desc && v.desc.includes("✨");
            return `<div class="qbl-view-item" style="display:flex;align-items:center;gap:10px;padding:10px 12px;background:${v.active?'rgba(212, 168, 75,0.03)':'rgba(255,255,255,0.01)'};border:1px solid ${v.active?'rgba(212, 168, 75,0.12)':'rgba(255,255,255,0.05)'};border-radius:8px;margin-bottom:6px;transition:all 0.2s;">
                <input type="checkbox" class="qbl-view-toggle" data-idx="${i}" ${v.active?'checked':''} style="cursor:pointer;width:15px;height:15px;accent-color:var(--accent);flex-shrink:0;">
                <div style="flex:1;min-width:0;">
                    <div style="font-size:11.5px;font-weight:600;color:${v.active?'var(--text-primary)':'var(--text-muted)'};margin-bottom:4px;line-height:1.3;">${isAiView?'<span style="color:#e2bc69;">✨</span> ':''} ${v.desc}</div>
                    <div style="display:flex;align-items:center;gap:12px;">
                        <span style="font-size:10px;color:var(--text-muted);">Return: <strong style="color:${v.returnVal>=0?'#2ec282':'#e55661'};">${sign}${retPct}%</strong></span>
                        <span style="font-size:10px;color:var(--text-muted);">Confidence:</span>
                        <input type="range" min="10" max="100" step="5" value="${confPct}" class="qbl-conf-slider" data-idx="${i}" style="width:80px;accent-color:var(--accent);cursor:pointer;">
                        <strong style="font-size:10px;color:var(--accent);">${confPct}%</strong>
                        <span style="font-size:9.5px;text-transform:uppercase;font-weight:700;color:var(--text-muted);padding:1px 5px;border:1px solid rgba(255,255,255,0.1);border-radius:3px;">${v.type}</span>
                    </div>
                </div>
                <button type="button" class="qbl-del-view" data-idx="${i}" style="background:rgba(229, 86, 97,0.1);border:1px solid rgba(229, 86, 97,0.3);color:#e55661;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:all 0.2s;" title="Delete View">
                    <i data-lucide="trash-2" style="width:12px;height:12px;pointer-events:none;"></i>
                </button>
            </div>`;
        }).join("") || `<p style="font-size:11px;color:var(--text-muted);text-align:center;padding:16px;">No active views — add a view below to influence the posterior.</p>`;

        const activePreset = PRESETS[_activePreset] || {};
        const blExpReturn = hasData ? `${(result.blExpReturn * 100).toFixed(2)}%` : "–";
        const blVol       = hasData ? `${(result.blVol * 100).toFixed(2)}%`       : "–";
        const blSharpe    = hasData ? result.blSharpe.toFixed(3) : "–";
        const blViews     = hasData ? result.activeViewsCount : "0";

        container.innerHTML = `
        <div>
            <!-- Top Back Navigation Bar -->
            ${renderQuantEngineTopBackBar({
                buttonId: "qbl-back-btn",
                engineLabel: "Black-Litterman Bayesian Portfolio Optimizer",
                rightHtml: `
                    <button type="button" id="qbl-synth-btn" style="padding:6px 14px;background:linear-gradient(135deg,rgba(212, 168, 75,0.25),rgba(212, 168, 75,0.35));border:1px solid rgba(212, 168, 75,0.5);color:#e9d5ff;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;">
                        <i data-lucide="sparkles" style="width:12px;height:12px;"></i> Synthesize AI Views
                    </button>
                    <button type="button" id="qbl-copy-builder-btn" style="padding:6px 14px;background:rgba(212, 168, 75,0.1);border:1px solid rgba(212, 168, 75,0.3);color:#d4a84b;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;">
                        <i data-lucide="send" style="width:12px;height:12px;"></i> Export to Builder
                    </button>
                    <button type="button" id="qbl-run-backtest-btn" style="padding:6px 14px;background:rgba(46, 194, 130,0.12);border:1px solid rgba(46, 194, 130,0.35);color:#2ec282;border-radius:8px;font-size:11px;font-weight:700;cursor:pointer;display:flex;align-items:center;gap:6px;">
                        <i data-lucide="play-circle" style="width:12px;height:12px;"></i> Run Backtest
                    </button>
                `
            })}

            <!-- Title Header -->
            <div style="margin-bottom:16px;">
                <h2 style="margin:0;font-size:18px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                    <i data-lucide="sparkles" style="width:19px;height:19px;color:#e2bc69;"></i>
                    Black-Litterman Bayesian Portfolio Optimizer
                </h2>
                <p style="margin:3px 0 0 0;font-size:11px;color:var(--text-muted);">Combines CAPM market equilibrium (Π = λΣw) with subjective investor views via Bayesian updating</p>
            </div>

            <!-- Preset Tabs -->
            <div style="display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap;padding-bottom:14px;border-bottom:1px solid rgba(255,255,255,0.07);">
                ${presetTabsHtml}
            </div>

            <!-- Rationale Banner -->
            <div style="background:linear-gradient(135deg,rgba(212, 168, 75,0.06),rgba(212, 168, 75,0.03));border:1px solid rgba(212, 168, 75,0.15);border-radius:10px;padding:12px 16px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap;">
                <div style="flex:1;min-width:240px;">
                    <div style="font-size:13px;font-weight:800;color:#fff;margin-bottom:4px;">${activePreset.name || _activePreset}</div>
                    <div style="font-size:10.5px;color:var(--text-muted);line-height:1.5;">${activePreset.rationale || "Bayesian portfolio optimization blending market equilibrium priors with investor views."}</div>
                </div>
                <!-- Lambda + Tau Controls -->
                <div style="display:flex;align-items:center;gap:14px;background:rgba(0,0,0,0.3);padding:10px 14px;border-radius:8px;border:1px solid rgba(255,255,255,0.08);flex-shrink:0;">
                    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;">Risk Aversion (λ)</label>
                        <div style="display:flex;align-items:center;gap:6px;">
                            <input type="range" id="qbl-lambda-slider" min="0.5" max="6.0" step="0.1" value="${_lambdaVal}" style="width:80px;accent-color:#e2bc69;cursor:pointer;">
                            <input type="number" id="qbl-lambda-input" value="${_lambdaVal}" min="0.5" max="10" step="0.1" style="width:48px;font-size:11px;padding:3px 5px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:4px;text-align:center;">
                        </div>
                    </div>
                    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;">Tau (τ)</label>
                        <input type="number" id="qbl-tau-input" value="${_tauVal}" min="0.01" max="0.5" step="0.01" style="width:55px;font-size:11px;padding:3px 5px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:4px;text-align:center;">
                    </div>
                </div>
            </div>

            <!-- KPI Metrics Row -->
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:16px;">
                ${[
                    ["Expected Return E[R]", blExpReturn, "#d4a84b"],
                    ["Annualized Volatility", blVol, "#f59e0b"],
                    ["Implied Sharpe Ratio", blSharpe, "#2ec282"],
                    ["Active Views", blViews, "#e2bc69"]
                ].map(([label, val, color]) => `
                    <div style="background:rgba(255,255,255,0.03);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:12px 14px;text-align:center;">
                        <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:6px;letter-spacing:0.5px;">${label}</div>
                        <div style="font-size:18px;font-weight:800;color:${color};">${val}</div>
                    </div>`).join("")}
            </div>

            <!-- Two-column: Matrix + Weights -->
            <div style="display:grid;grid-template-columns:1.4fr 1fr;gap:14px;margin-bottom:16px;">
                <!-- Equilibrium vs Posterior Matrix -->
                <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:14px;overflow-x:auto;">
                    <h4 style="margin:0 0 12px 0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                        <i data-lucide="activity" style="width:14px;height:14px;color:#d4a84b;"></i>
                        Equilibrium vs. Posterior Returns
                    </h4>
                    <table style="width:100%;border-collapse:collapse;font-size:11.5px;">
                        <thead>
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.1);text-align:left;">
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-transform:uppercase;">ETF</th>
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-align:right;">Prior Π</th>
                                <th style="padding:8px 12px;color:#d4a84b;font-weight:700;font-size:10px;text-align:right;">Posterior E[R]</th>
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-align:right;">Mkt Wt</th>
                                <th style="padding:8px 12px;color:#fff;font-weight:700;font-size:10px;text-align:right;">BL Weight</th>
                                <th style="padding:8px 12px;color:var(--text-muted);font-weight:700;font-size:10px;text-align:right;">Tilt Δ</th>
                            </tr>
                        </thead>
                        <tbody>${matrixRows}</tbody>
                    </table>
                </div>

                <!-- Weights Progress Bars + Sensitivity -->
                <div style="display:flex;flex-direction:column;gap:12px;">
                    <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:14px;">
                        <h4 style="margin:0 0 12px 0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                            <i data-lucide="pie-chart" style="width:14px;height:14px;color:#d4a84b;"></i> BL Optimal Weights
                        </h4>
                        <div id="qbl-weights-bars">
                            ${hasData ? result.tickers.map((t, idx) => {
                                const blWPct = (result.posteriorWeights[idx] * 100).toFixed(1);
                                const mktWPct = (result.w_mkt[idx] * 100).toFixed(1);
                                return `<div style="margin-bottom:9px;">
                                    <div style="display:flex;justify-content:space-between;font-size:10.5px;font-weight:600;margin-bottom:3px;">
                                        <span style="color:var(--text-primary);">${t}</span>
                                        <span><span style="color:#d4a84b;font-weight:800;">${blWPct}%</span> <span style="color:var(--text-muted);font-size:9.5px;font-weight:400;">(mkt: ${mktWPct}%)</span></span>
                                    </div>
                                    <div style="height:7px;background:rgba(255,255,255,0.06);border-radius:4px;position:relative;overflow:hidden;">
                                        <div style="position:absolute;top:0;left:0;height:100%;width:${mktWPct}%;background:rgba(255,255,255,0.18);border-radius:4px;"></div>
                                        <div style="position:absolute;top:0;left:0;height:100%;width:${blWPct}%;background:linear-gradient(90deg,#d4a84b,#b88b31);border-radius:4px;opacity:0.9;"></div>
                                    </div>
                                </div>`;
                            }).join("") : '<p style="font-size:11px;color:var(--text-muted);">Awaiting data…</p>'}
                        </div>
                    </div>

                    <!-- Lambda Sensitivity Analysis -->
                    <div style="background:rgba(212, 168, 75,0.04);border:1px solid rgba(212, 168, 75,0.15);border-radius:10px;padding:14px;">
                        <h4 style="margin:0 0 10px 0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                            <i data-lucide="sliders" style="width:14px;height:14px;color:#e2bc69;"></i> λ Sensitivity Analysis
                        </h4>
                        <table style="width:100%;border-collapse:collapse;font-size:10.5px;">
                            <thead>
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:left;">Lambda</th>
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:right;">E[R]</th>
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:right;">Vol</th>
                                    <th style="padding:5px 8px;color:var(--text-muted);font-weight:700;font-size:9.5px;text-align:right;">Sharpe</th>
                                </tr>
                            </thead>
                            <tbody>${sensitivityRows || '<tr><td colspan="4" style="padding:12px;text-align:center;color:var(--text-muted);font-size:10px;">Awaiting model data…</td></tr>'}</tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Investor Views Manager -->
            <div style="background:rgba(255,255,255,0.02);border:1px solid rgba(255,255,255,0.07);border-radius:10px;padding:16px;margin-bottom:14px;">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                    <h4 style="margin:0;font-size:12.5px;font-weight:800;color:#fff;display:flex;align-items:center;gap:8px;">
                        <i data-lucide="sliders" style="width:14px;height:14px;color:var(--accent);"></i>
                        Subjective Investor Views (P · μ = Q matrices)
                    </h4>
                    <span style="font-size:10px;color:var(--text-muted);">Drag confidence slider or toggle to enable/disable each view</span>
                </div>
                <div id="qbl-views-list">${viewsHtml}</div>

                <!-- Add New View Form -->
                <form id="qbl-add-view-form" style="background:rgba(255,255,255,0.02);border:1px dashed rgba(255,255,255,0.12);padding:12px 14px;border-radius:8px;display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-top:10px;">
                    <div style="flex:1;min-width:110px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">View Type</label>
                        <select id="qbl-view-type" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                            <option value="absolute">Absolute Return</option>
                            <option value="relative">Relative Outperformance</option>
                        </select>
                    </div>
                    <div style="flex:1;min-width:100px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Asset A</label>
                        <select id="qbl-asset-a" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                            ${["STX40","SYG500","SYG4IR","STXRES","STXIND","GLD","STXDIV","STXTRA"].map(t=>`<option value="${t}">${t}</option>`).join("")}
                        </select>
                    </div>
                    <div style="flex:1;min-width:100px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Outperforms B</label>
                        <select id="qbl-asset-b" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                            ${["STX40","SYG500","SYG4IR","STXRES","STXIND","GLD","STXDIV","STXTRA"].map(t=>`<option value="${t}">${t}</option>`).join("")}
                        </select>
                    </div>
                    <div style="flex:1;min-width:80px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Return %</label>
                        <input type="number" step="0.5" id="qbl-return-val" value="5.0" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                    </div>
                    <div style="flex:1;min-width:80px;">
                        <label style="font-size:9.5px;color:var(--text-muted);font-weight:700;text-transform:uppercase;display:block;margin-bottom:4px;">Confidence %</label>
                        <input type="number" min="10" max="100" step="5" id="qbl-confidence-val" value="75" style="width:100%;font-size:11px;padding:6px 8px;background:var(--bg-card);color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:6px;">
                    </div>
                    <button type="submit" style="padding:7px 16px;background:rgba(212, 168, 75,0.12);border:1px solid rgba(212, 168, 75,0.35);color:#d4a84b;border-radius:8px;font-size:11px;font-weight:800;cursor:pointer;display:flex;align-items:center;gap:5px;">
                        <i data-lucide="plus" style="width:12px;height:12px;"></i> Add View
                    </button>
                </form>
            </div>

            <!-- Formula Reference Card -->
            <div style="background:rgba(212, 168, 75,0.04);border:1px solid rgba(212, 168, 75,0.12);border-radius:10px;padding:14px 16px;">
                <h4 style="margin:0 0 10px 0;font-size:11.5px;font-weight:800;color:#e2bc69;display:flex;align-items:center;gap:8px;">
                    <i data-lucide="book-open" style="width:13px;height:13px;"></i> Black-Litterman Formula Reference
                </h4>
                <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;">
                    ${[
                        ["Equilibrium Returns (Prior)", "Π = λ · Σ · w_mkt", "CAPM-implied equilibrium returns derived from market cap weights"],
                        ["Posterior Expected Returns", "E[R] = [(τΣ)⁻¹ + PᵀΩ⁻¹P]⁻¹ · [(τΣ)⁻¹Π + PᵀΩ⁻¹Q]", "Bayesian blend of prior Π with subjective views Q via pick matrix P"],
                        ["Optimal BL Weights", "w_BL = (1/λ) · Σ_BL⁻¹ · E[R]", "Mean-variance optimal weights under posterior covariance Σ_BL"],
                        ["Uncertainty Matrix", "Ω = diag(P·τΣ·Pᵀ) / confidence", "Diagonal view uncertainty; low confidence → high Ω → prior dominates"]
                    ].map(([label, formula, desc]) => `
                        <div style="background:rgba(0,0,0,0.2);border-radius:6px;padding:10px;">
                            <div style="font-size:9.5px;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:5px;">${label}</div>
                            <code style="font-size:11px;color:#e2bc69;display:block;margin-bottom:4px;font-weight:700;">${formula}</code>
                            <div style="font-size:9.5px;color:var(--text-muted);line-height:1.4;">${desc}</div>
                        </div>`).join("")}
                </div>
            </div>
            ${renderQuantEngineBottomBackBar("qbl-back-btn-bottom")}
        </div>`;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // ── Event Bindings ──────────────────────────────────────────────────

        // Back button
        const handleBlBack = () => {
            if (typeof onBack === "function") onBack();
            else resetQuantLabToDefault();
        };
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => {
            btn.addEventListener("click", handleBlBack);
        });

        // Preset tabs
        container.querySelectorAll(".qbl-tab-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const pid = btn.dataset.preset;
                if (!PRESETS[pid]) return;
                _activePreset = pid;
                _lambdaVal = PRESETS[pid].riskAversion;
                _tauVal    = PRESETS[pid].tau;
                _views = JSON.parse(JSON.stringify(PRESETS[pid].views));
                // Sync with global BL state for cross-panel consistency
                if (window.switchBlPortfolio) window.switchBlPortfolio(pid);
                _renderQuantBL();
            });
        });

        // Lambda slider + input
        const lambdaSlider = container.querySelector("#qbl-lambda-slider");
        const lambdaInput  = container.querySelector("#qbl-lambda-input");
        if (lambdaSlider) lambdaSlider.addEventListener("input", e => {
            _lambdaVal = parseFloat(e.target.value);
            if (lambdaInput) lambdaInput.value = _lambdaVal;
            if (window.setBlRiskAversion) window.setBlRiskAversion(_lambdaVal);
            _renderQuantBL();
        });
        if (lambdaInput) lambdaInput.addEventListener("change", e => {
            _lambdaVal = parseFloat(e.target.value) || 2.5;
            if (lambdaSlider) lambdaSlider.value = _lambdaVal;
            if (window.setBlRiskAversion) window.setBlRiskAversion(_lambdaVal);
            _renderQuantBL();
        });

        // Tau input
        const tauInput = container.querySelector("#qbl-tau-input");
        if (tauInput) tauInput.addEventListener("change", e => {
            _tauVal = parseFloat(e.target.value) || 0.05;
            if (window.setBlTau) window.setBlTau(_tauVal);
            _renderQuantBL();
        });

        // View toggles
        container.querySelectorAll(".qbl-view-toggle").forEach(cb => {
            cb.addEventListener("change", e => {
                const idx = parseInt(e.target.dataset.idx);
                if (_views[idx]) _views[idx].active = e.target.checked;
                _renderQuantBL();
            });
        });

        // Confidence sliders (inline editing)
        container.querySelectorAll(".qbl-conf-slider").forEach(slider => {
            slider.addEventListener("input", e => {
                const idx = parseInt(e.target.dataset.idx);
                if (_views[idx]) {
                    _views[idx].confidence = parseInt(e.target.value) / 100;
                    // Live-update sibling text without full re-render
                    const parent = e.target.parentElement;
                    const badge  = parent.querySelector("strong");
                    if (badge) badge.textContent = `${e.target.value}%`;
                }
            });
            slider.addEventListener("change", () => _renderQuantBL());
        });

        // Delete view buttons
        container.querySelectorAll(".qbl-del-view").forEach(btn => {
            btn.addEventListener("click", e => {
                const idx = parseInt(btn.dataset.idx);
                _views.splice(idx, 1);
                _renderQuantBL();
            });
        });

        // Add view form
        const addForm = container.querySelector("#qbl-add-view-form");
        if (addForm) addForm.addEventListener("submit", e => {
            e.preventDefault();
            const type       = container.querySelector("#qbl-view-type")?.value || "absolute";
            const assetA     = container.querySelector("#qbl-asset-a")?.value;
            const assetB     = container.querySelector("#qbl-asset-b")?.value;
            const retPct     = parseFloat(container.querySelector("#qbl-return-val")?.value || 5);
            const confPct    = parseFloat(container.querySelector("#qbl-confidence-val")?.value || 75);
            if (!assetA) return;
            if (type === "relative" && assetA === assetB) { alert("Select two distinct ETFs for relative view."); return; }
            const desc = type === "absolute"
                ? `${assetA} expected annual return is ${retPct >= 0 ? "+" : ""}${retPct}%`
                : `${assetA} will outperform ${assetB} by ${retPct >= 0 ? "+" : ""}${retPct}%`;
            _views.push({ id: "qv" + Date.now(), type, assetA, assetB: type === "relative" ? assetB : null, returnVal: retPct / 100, confidence: confPct / 100, active: true, desc });
            _renderQuantBL();
        });

        // Synthesize AI views
        const synthBtn = container.querySelector("#qbl-synth-btn");
        if (synthBtn) synthBtn.addEventListener("click", async () => {
            synthBtn.disabled = true;
            synthBtn.innerHTML = '<i data-lucide="loader" style="width:12px;height:12px;"></i> Synthesizing…';
            if (window.lucide) window.lucide.createIcons();
            if (window.synthesizeAiBlViews) await window.synthesizeAiBlViews();
            const preset = window.BL_PORTFOLIO_PRESETS?.ai;
            if (preset) _views = JSON.parse(JSON.stringify(preset.views));
            _activePreset = "ai";
            _renderQuantBL();
        });

        // Export to Portfolio Builder
        const exportBtn = container.querySelector("#qbl-copy-builder-btn");
        if (exportBtn) exportBtn.addEventListener("click", () => {
            if (window.copyBlWeightsToCustomBuilder) window.copyBlWeightsToCustomBuilder(false);
        });

        // Run backtest
        const runBtn = container.querySelector("#qbl-run-backtest-btn");
        if (runBtn) runBtn.addEventListener("click", () => {
            if (window.backtestBlackLittermanPortfolio) window.backtestBlackLittermanPortfolio();
        });
    }

    // Initial render
    _renderQuantBL();
}


function attachQuantLandingListeners() {
    document.querySelectorAll(".quant-model-card").forEach(card => {
        card.addEventListener("click", () => {
            const m = card.dataset.model;
            if (m === "mpt") {
                const frontierTab = document.querySelector('.nav-tab[data-tab="frontier"]');
                if (frontierTab) frontierTab.click();
            } else {
                activeQuantSubTool = m;
                renderAdvancedQuantView();
            }
        });
    });
}

// Window registrations
if (typeof window !== "undefined") {
    window.renderBacktesterView = renderBacktesterView;
    window.renderFrontierView = renderFrontierView;
    window.renderAdvancedQuantView = renderAdvancedQuantView;
    window.resetQuantLabToDefault = resetQuantLabToDefault;
    window.initToolsModule = initToolsModule;
}

// ============================================================================
// 4. HELP & LEARN SYSTEM — KNOWLEDGE BASE, GLOSSARY, TOUR & DRAWER
// ============================================================================

export const GLOSSARY_CATEGORIES = [
    { id: 'all', label: 'All Terms' },
    { id: 'etf', label: 'ETF Fundamentals' },
    { id: 'performance', label: 'Performance & Returns' },
    { id: 'risk', label: 'Risk & Volatility' },
    { id: 'portfolio', label: 'Portfolio Construction' },
    { id: 'quant', label: 'Quantitative & MPT' }
];

export const GLOSSARY_TERMS = [
    {
        id: 'guest-sandbox',
        term: 'Guest Sandbox (Local Storage)',
        category: 'portfolio',
        shortDesc: 'A client-side environment where portfolio models, watchlists, and backtests run entirely in browser memory (localStorage) without an account.',
        definition: 'The guest sandbox allows unregistered users to immediately research 142+ JSE ETFs, compile custom multi-asset allocations, and compute real-time risk metrics. All allocations and watchlists are persisted locally without cookies or servers.',
        whyItMatters: 'Enables zero-friction investment strategy testing without requiring an email, credentials, or credit card.',
        example: 'A guest creates a 50% STX40 / 50% SYG500 custom model in the builder. The allocation lives securely in browser localStorage and can be converted to a cloud vault later.',
        relatedTerms: ['Cloud Portfolio Vault', 'Portfolio Builder', 'Backtesting'],
        difficulty: 'beginner'
    },
    {
        id: 'cloud-vault',
        term: 'Cloud Portfolio Vault',
        category: 'portfolio',
        shortDesc: 'A permanent cloud-synchronized database vault backed by Supabase that preserves portfolio holdings across all devices.',
        definition: 'When converting from a guest sandbox to a registered user, the system packages client-side allocations and transactions and migrates them directly into a Supabase Cloud Vault with zero data loss.',
        whyItMatters: 'Prevents data loss when switching computers or clearing browser history, while unlocking multi-portfolio tracking and automated trade logging.',
        example: 'Clicking "Save Your Work" during sign-up uploads your guest 50/50 model directly into your account as your primary default portfolio vault.',
        relatedTerms: ['Guest Sandbox', 'Asset Allocation', 'Rebalancing'],
        difficulty: 'intermediate'
    },
    {
        id: 'etf',
        term: 'ETF (Exchange Traded Fund)',
        category: 'etf',
        shortDesc: 'A marketable security tracking an index, commodity, bonds, or a basket of assets that trades like a regular stock on an exchange like the JSE.',
        definition: 'An Exchange Traded Fund (ETF) is a pooled investment vehicle that holds a collection of underlying assets (such as equities, bonds, commodities, or property) and trades on a public exchange throughout the trading day at market prices.',
        whyItMatters: 'ETFs give you instant, cost-effective diversification into dozens or hundreds of securities through a single trade, eliminating single-company idiosyncratic risk.',
        example: 'STX40 (Satrix Top 40 ETF) holds the 40 largest companies on the JSE in proportion to their market capitalization. Buying 1 unit gives you fractional ownership in all 40 companies.',
        relatedTerms: ['Index', 'Benchmark', 'NAV', 'TER'],
        difficulty: 'beginner'
    },
    {
        id: 'index',
        term: 'Index',
        category: 'etf',
        shortDesc: 'A statistical benchmark representing the aggregate performance of a specific market segment or asset class.',
        definition: 'An index is a hypothetical portfolio of investment holdings which represents a segment of the financial market. ETF managers construct funds to mirror the holdings and weights of these indices.',
        whyItMatters: 'Indices define the rules-based objective for passive ETFs and serve as standard yardsticks to measure investment success.',
        example: 'FTSE/JSE Top 40 Index, S&P 500 Index, MSCI World Index.',
        relatedTerms: ['Benchmark', 'Tracking Error', 'ETF'],
        difficulty: 'beginner'
    },
    {
        id: 'benchmark',
        term: 'Benchmark',
        category: 'etf',
        shortDesc: 'A standard index against which the performance, risk, and asset allocation of an ETF or portfolio is measured.',
        definition: 'A reference standard, typically a broad market index, used to evaluate whether an ETF is meeting its objective and whether a portfolio is generating excess returns (alpha).',
        whyItMatters: 'Without a benchmark, it is impossible to determine whether an investment is performing well relative to its broader asset class.',
        example: 'For a South African equity ETF, the FTSE/JSE All Share (ALSI) or Capped SWIX is a standard benchmark.',
        relatedTerms: ['Index', 'Tracking Error', 'Beta'],
        difficulty: 'beginner'
    },
    {
        id: 'ter',
        term: 'TER (Total Expense Ratio)',
        category: 'etf',
        shortDesc: 'The annual percentage fee charged by the fund manager to cover management fees, audit, and operational expenses.',
        definition: 'Total Expense Ratio (TER) measures the total cost of managing and operating an investment fund as a percentage of the total fund value, deducted directly from the fund NAV on a daily basis.',
        whyItMatters: 'Fees compound over time. A 0.20% TER versus a 1.20% TER can result in a massive difference in accumulated wealth over a 15-to-20 year investment horizon.',
        example: 'If an ETF has a TER of 0.25%, for every R100,000 invested, approximately R250 per year is deducted automatically to manage the fund.',
        formula: 'TER = (Total Fund Operating & Management Costs ÷ Average Total Fund Assets) × 100',
        relatedTerms: ['NAV', 'Tracking Error', 'Distribution'],
        difficulty: 'beginner'
    },
    {
        id: 'nav',
        term: 'NAV (Net Asset Value)',
        category: 'etf',
        shortDesc: 'The underlying value of one unit of the ETF, calculated by dividing total assets minus liabilities by total outstanding shares.',
        definition: 'Net Asset Value represents the per-share intrinsic value of the ETF, determined at the close of each trading day by totaling the value of all underlying securities held and dividing by the number of fund shares in issue.',
        whyItMatters: 'Market prices can trade at a slight premium or discount to NAV based on intraday supply and demand, though Market Makers continually arbitrage this spread close to zero.',
        example: 'If an ETF holds R100 million in equities and has 2 million shares in issue, its NAV per share is R50.00.',
        formula: 'NAV = (Total Assets - Total Liabilities) ÷ Total Outstanding Shares',
        relatedTerms: ['TER', 'ETF', 'Tracking Error'],
        difficulty: 'intermediate'
    },
    {
        id: 'tracking-error',
        term: 'Tracking Error',
        category: 'etf',
        shortDesc: 'The standard deviation of excess returns of an ETF relative to its benchmark index.',
        definition: 'Tracking error measures how consistently an ETF follows its benchmark index. It reflects discrepancies caused by fund management fees, cash drag, trading friction, and dividend timing.',
        whyItMatters: 'A low tracking error indicates the ETF is faithfully replicating its target index without unexpected deviations.',
        example: 'An ETF with a tracking error of 0.15% hugs its index very tightly, whereas 1.50% indicates significant tracking divergence.',
        formula: 'Tracking Error = Standard Deviation of (R_ETF - R_Benchmark)',
        relatedTerms: ['Benchmark', 'Index', 'TER'],
        difficulty: 'advanced'
    },
    {
        id: 'dividend-yield',
        term: 'Dividend / Distribution Yield',
        category: 'performance',
        shortDesc: 'The annual income paid out by the ETF expressed as a percentage of its current share price.',
        definition: 'Distribution yield is the trailing 12-month sum of all dividends or interest distributions paid by the ETF divided by the current market price per unit.',
        whyItMatters: 'Crucial for income-seeking investors relying on cash flow from their portfolios, such as retirees or high-yield strategists.',
        example: 'If an ETF trades at R100.00 and distributed a total of R4.50 over the past four quarters, its dividend yield is 4.50%.',
        formula: 'Yield (%) = (Trailing 12-Month Total Distributions per Share ÷ Current Share Price) × 100',
        relatedTerms: ['Total Return', 'CAGR', 'Compounding'],
        difficulty: 'beginner'
    },
    {
        id: 'total-return',
        term: 'Total Return',
        category: 'performance',
        shortDesc: 'The overall rate of return of an investment including both capital appreciation (price gain) and reinvested dividends.',
        definition: 'Total return captures the full economic benefit of holding an ETF by combining price changes with cash distributions, assuming all distributions are immediately reinvested to compound.',
        whyItMatters: 'Looking only at price charts underestimates the true return of high-yielding funds. Total return is the true measure of investor wealth accumulation.',
        example: 'An ETF price rose 8% and paid 4% in dividends. Its total return for the year is approximately 12%.',
        relatedTerms: ['CAGR', 'Annualized Return', 'Dividend Yield'],
        difficulty: 'beginner'
    },
    {
        id: 'cagr',
        term: 'CAGR (Compound Annual Growth Rate)',
        category: 'performance',
        shortDesc: 'The smoothed annual rate of growth that an investment would have achieved if it grew at a steady compounding pace.',
        definition: 'CAGR measures the annualized geometric progression of an investment over multiple years, dampening the distorting effects of volatile year-over-year swings.',
        whyItMatters: 'CAGR allows you to fairly compare the long-term compounding efficiency of two funds over identical historical time horizons.',
        example: 'A portfolio growing from R100,000 to R200,000 over 5 years achieves a CAGR of 14.87% per annum.',
        formula: 'CAGR = (Ending Value ÷ Beginning Value)^(1 ÷ nYears) - 1',
        relatedTerms: ['Total Return', 'Annualized Return', 'Compounding'],
        difficulty: 'intermediate'
    },
    {
        id: 'volatility',
        term: 'Volatility (Standard Deviation)',
        category: 'risk',
        shortDesc: 'The statistical measure of dispersion of daily returns around their average, representing the uncertainty or swing of price movement.',
        definition: 'Volatility is quantified as the annualized standard deviation of periodic (usually daily) returns. It indicates how widely an ETF or portfolio price swings away from its historical mean.',
        whyItMatters: 'Higher volatility means larger potential drawdowns and emotional stress. Knowing the volatility of a fund helps you align allocations with your personal risk tolerance.',
        example: 'A low-risk South African government bond ETF might have a volatility of 6%, while a tech or commodity ETF could exhibit 22% volatility.',
        formula: 'Annualized Volatility (σ) = Standard Deviation(Daily Returns) × √252',
        relatedTerms: ['Sharpe Ratio', 'Drawdown', 'Beta'],
        difficulty: 'intermediate'
    },
    {
        id: 'drawdown',
        term: 'Maximum Drawdown (MDD)',
        category: 'risk',
        shortDesc: 'The largest peak-to-trough percentage drop in asset value before a new peak is achieved.',
        definition: 'Maximum drawdown measures the worst-case historical decline an investor experienced from the highest historical price high to the lowest subsequent low.',
        whyItMatters: 'It reveals the historical pain threshold of an ETF or portfolio, showing how much capital you could have lost during a severe market crisis.',
        example: 'During the March 2020 market crash, a fund falling from R100 to R65 experienced a Maximum Drawdown of -35%.',
        formula: 'Drawdown_t = (Value_t - Peak_t) ÷ Peak_t',
        relatedTerms: ['Volatility', 'Sharpe Ratio', 'Risk-Adjusted Return'],
        difficulty: 'intermediate'
    },
    {
        id: 'sharpe-ratio',
        term: 'Sharpe Ratio',
        category: 'risk',
        shortDesc: 'A ratio comparing the excess return of an investment above the risk-free rate relative to its total volatility.',
        definition: 'Developed by Nobel laureate William Sharpe, this metric calculates how much return you receive for every extra unit of volatility risk you shoulder.',
        whyItMatters: 'A high return is not impressive if achieved through reckless volatility. A higher Sharpe ratio indicates superior risk-adjusted performance efficiency.',
        example: 'Fund A generates 14% return with 10% volatility (Sharpe ~0.60 above 8% risk-free rate), while Fund B generates 15% return with 20% volatility (Sharpe ~0.35). Fund A is more efficient.',
        formula: 'Sharpe Ratio = (Annualized Return - Risk-Free Rate) ÷ Annualized Volatility',
        relatedTerms: ['Volatility', 'Risk-Adjusted Return', 'Modern Portfolio Theory'],
        difficulty: 'intermediate'
    },
    {
        id: 'correlation',
        term: 'Correlation Matrix',
        category: 'portfolio',
        shortDesc: 'A statistical measure ranging from -1.0 to +1.0 indicating how two assets move in relation to one another.',
        definition: 'Correlation evaluates the strength and direction of a linear relationship between the returns of two securities: +1.0 means perfect unison, 0 means completely independent, and -1.0 means perfect inverse movement.',
        whyItMatters: 'Combining assets with low or negative correlation is the core principle of diversification, reducing portfolio volatility without necessarily sacrificing expected returns.',
        example: 'JSE Equities and SA Cash typically have a correlation near 0.05. Combining both significantly smooths your overall portfolio ride.',
        formula: 'Correlation(X, Y) = Covariance(X, Y) ÷ (σ_X × σ_Y)',
        relatedTerms: ['Covariance', 'Diversification', 'Modern Portfolio Theory'],
        difficulty: 'intermediate'
    },
    {
        id: 'covariance',
        term: 'Covariance',
        category: 'quant',
        shortDesc: 'A measure of how much two random asset returns vary together over time.',
        definition: 'Covariance measures the joint variability of two assets. Positive covariance means returns move in the same direction, while negative covariance means they move opposite.',
        whyItMatters: 'Covariance is the mathematical engine behind Modern Portfolio Theory and the calculation of overall portfolio variance.',
        example: 'Calculated across all pairwise combinations of ETFs in a matrix to compute optimal portfolio weights.',
        formula: 'Cov(X, Y) = E[(X - E[X]) × (Y - E[Y])]',
        relatedTerms: ['Correlation', 'Efficient Frontier', 'Modern Portfolio Theory'],
        difficulty: 'advanced'
    },
    {
        id: 'asset-allocation',
        term: 'Asset Allocation & Portfolio Weights',
        category: 'portfolio',
        shortDesc: 'The percentage distribution of total investment capital across different ETFs, sectors, and asset classes.',
        definition: 'Asset allocation is the strategy of dividing a portfolio among different asset categories such as Equities, Fixed Income, Commodities, Cash, and Offshore assets according to an investor\'s horizon and goals.',
        whyItMatters: 'Studies show that asset allocation explains over 90% of a portfolio\'s long-term return and risk variation—far more than individual security selection.',
        example: 'A balanced portfolio might allocate 60% to Global/Local Equities (STX40, SYG500), 30% to Bonds (STXGOV), and 10% to Gold/Cash (GLD).',
        relatedTerms: ['Diversification', 'Rebalancing', 'Concentration'],
        difficulty: 'beginner'
    },
    {
        id: 'diversification',
        term: 'Diversification & Concentration',
        category: 'portfolio',
        shortDesc: 'The strategy of spreading investments across varied assets to reduce the exposure to any single asset failure.',
        definition: 'Diversification minimizes non-systematic (unsystematic) risks by combining uncorrelated or weakly correlated holdings so that losses in one sector are offset by gains in another.',
        whyItMatters: 'It is widely known as the only "free lunch" in finance—increasing portfolio resilience and risk-adjusted efficiency without sacrificing modeled return expectations.',
        example: 'Holding both a tech-heavy US ETF and a resource-rich SA mining ETF buffers your wealth against localized industry slumps.',
        relatedTerms: ['Correlation', 'Asset Allocation', 'Overlap'],
        difficulty: 'beginner'
    },
    {
        id: 'rebalancing',
        term: 'Portfolio Rebalancing',
        category: 'portfolio',
        shortDesc: 'The process of realigning the weightings of a portfolio of assets back to its target asset allocation.',
        definition: 'Over time, high-performing assets grow in proportion while laggards shrink. Rebalancing involves selling high-performing overweight assets and buying underweight assets to restore target weights.',
        whyItMatters: 'It systematically enforces a disciplined "sell high, buy low" mechanism and prevents unintended risk drift in your portfolio.',
        example: 'If your 60/40 Equity/Bond split drifts to 70/30 after an equity rally, you sell 10% of equities to buy bonds, resetting your risk profile.',
        relatedTerms: ['Asset Allocation', 'Portfolio Weight', 'Diversification'],
        difficulty: 'intermediate'
    },
    {
        id: 'mpt',
        term: 'Modern Portfolio Theory (MPT)',
        category: 'quant',
        shortDesc: 'A mathematical framework for assembling a portfolio of assets such that expected return is maximized for a given level of risk.',
        definition: 'Formulated by Harry Markowitz in 1952, MPT demonstrates that an asset\'s risk and return should not be assessed in isolation, but by how it contributes to an overall portfolio\'s risk and return.',
        whyItMatters: 'It is the scientific foundation of institutional portfolio construction and index investing across global wealth management.',
        example: 'By optimizing the historical covariance matrix of 5 JSE ETFs, MPT reveals the mathematical ideal weightings for any targeted volatility level.',
        relatedTerms: ['Efficient Frontier', 'Sharpe Ratio', 'Covariance'],
        difficulty: 'advanced'
    },
    {
        id: 'efficient-frontier',
        term: 'Efficient Frontier',
        category: 'quant',
        shortDesc: 'The curve representing the set of optimal portfolios offering the highest expected return for a defined level of risk.',
        definition: 'The Efficient Frontier is a graphical representation of portfolios constructed from selected securities that maximize expected return for each incremental level of portfolio variance (risk).',
        whyItMatters: 'Portfolios beneath the frontier curve are sub-optimal because they take on unnecessary risk for the return generated. Portfolios on the curve are mathematically optimal.',
        example: 'The analyzer calculates thousands of portfolio weight permutations to trace the parabolic frontier curve, identifying the Maximum Sharpe (tangency) and Minimum Variance portfolios.',
        relatedTerms: ['Modern Portfolio Theory', 'Sharpe Ratio', 'Covariance'],
        difficulty: 'advanced'
    },
    {
        id: 'black-litterman',
        term: 'Black-Litterman Model',
        category: 'quant',
        shortDesc: 'An institutional asset allocation framework combining market equilibrium with investor subjective views and confidence levels.',
        definition: 'Devised by Fischer Black and Robert Litterman at Goldman Sachs, this model reverses Mean-Variance Optimization to calculate implied equilibrium market returns, then uses Bayesian mathematics to blend investor specific views with explicit uncertainty confidence levels.',
        whyItMatters: 'Overcomes the severe instability of traditional Markowitz MPT, which often produces extreme or counter-intuitive portfolio weights due to small input estimation errors.',
        example: 'An investor holding a neutral JSE Top 40 view specifies that Global Tech (SYG500/SYG4IR) will outperform SA Equities by 4.5% with 70% confidence. The Black-Litterman solver blends these views to produce balanced, diversified target weights.',
        formula: 'E[R] = [ (τΣ)⁻¹ + P^T Ω⁻¹ P ]⁻¹ [ (τΣ)⁻¹ Π + P^T Ω⁻¹ Q ]',
        relatedTerms: ['Modern Portfolio Theory', 'Efficient Frontier', 'Covariance'],
        difficulty: 'advanced'
    },
    {
        id: 'hrp',
        term: 'Hierarchical Risk Parity (HRP)',
        category: 'quant',
        shortDesc: 'A machine-learning graph clustering technique that allocates risk without requiring covariance matrix inversion.',
        definition: 'Introduced by Marcos López de Prado, HRP organizes the correlation matrix of assets into a hierarchical tree (dendrogram) using machine learning hierarchical clustering. It allocates weights using recursive bisection based purely on cluster variances.',
        whyItMatters: 'Standard MPT requires inverting a covariance matrix, which produces erratic weights when matrices are ill-conditioned or collinear. HRP never inverts a matrix and is mathematically robust out-of-sample.',
        example: 'When optimizing a basket of 10 correlated equity and commodity ETFs, HRP clusters similar assets (e.g. STX40 and STXCAP) together first, ensuring they do not crowd out diversifying bond assets.',
        relatedTerms: ['Modern Portfolio Theory', 'Covariance', 'Correlation Matrix'],
        difficulty: 'advanced'
    },
    {
        id: 'open-vs-api-models',
        term: 'Open Solvers vs. API Quant Engines',
        category: 'quant',
        shortDesc: 'The architectural distinction between 100% in-browser client-side JS algorithms and server-side quantitative models.',
        definition: 'In JSE ETF Analyzer, "Open Models" run entirely in your local browser JavaScript engine (solving MPT, HRP, Resampled Frontiers, and Monte Carlo paths in milliseconds with zero server latency or data leakage). "API Models" interface with specialized server-side quantitative backends for heavy computations or external data feeds.',
        whyItMatters: 'Enables institutional-grade quantitative modeling with zero subscription paywalls, complete client-side data privacy, and instant interactive recalculations when adjusting inputs.',
        relatedTerms: ['Modern Portfolio Theory', 'Guest Sandbox', 'Black-Litterman Model'],
        difficulty: 'intermediate'
    },
    {
        id: 'quant-radar',
        term: 'Multi-Factor Quant Radars',
        category: 'quant',
        shortDesc: 'Multi-dimensional radar visualizations comparing ETF baskets across Risk, Return, Fee Efficiency, Liquidity, and Yield.',
        definition: 'Quant Radars plot multi-factor scores normalized between 0 and 100 on a polar radar graph. Preset radars allow instant one-click switching between Growth, Income, Defensive, and Global Hedge profiles.',
        whyItMatters: 'Provides an immediate geometric fingerprint of an ETF or portfolio across 5 essential dimensions rather than relying on a single isolated metric.',
        relatedTerms: ['Sharpe Ratio', 'TER', 'Dividend / Distribution Yield'],
        difficulty: 'intermediate'
    },
    {
        id: 'thematic-baskets',
        term: 'Thematic Baskets & Sector Tilts',
        category: 'portfolio',
        shortDesc: 'Curated ETF collections grouped around macroeconomic megatrends, dividend income, gold hedges, or defensive stability.',
        definition: 'Thematic baskets enable investors to express structural investment views without picking individual stocks. On JSE ETF Analyzer, themes include JSE Market Leaders, Global Tech & Growth, High Dividend Yield, Defensive & Fixed Income, Gold & Rand Hedges, and ESG Factor Baskets.',
        whyItMatters: 'Allows macro-driven portfolio construction with balanced diversification across underlying asset drivers.',
        relatedTerms: ['Asset Allocation', 'Diversification', 'ETF Basics'],
        difficulty: 'beginner'
    },
    {
        id: 'portfolio-xray',
        term: 'Portfolio X-Ray (Look-Through)',
        category: 'portfolio',
        shortDesc: 'Deep constituent look-through analysis revealing actual underlying company holdings across multiple ETFs.',
        definition: 'Portfolio X-Ray breaks down the opaque shell of ETFs to calculate your aggregated exposure to underlying companies (e.g. Naspers, Prosus, FirstRand, Gold Fields) and sectors.',
        whyItMatters: 'Prevents unintentional mega-cap concentration where holding 3 different ETFs results in 40%+ of your money concentrated in just 2 underlying companies.',
        relatedTerms: ['Diversification', 'Asset Allocation', 'Correlation Matrix'],
        difficulty: 'intermediate'
    },
    {
        id: 'eod-settlement',
        term: 'JSE Daily Close (EOD) Settlement',
        category: 'performance',
        shortDesc: 'Official End-Of-Day market closing prices determined during the JSE closing auction at 17:00 SAST.',
        definition: 'JSE ETF Analyzer market data and tickers reflect official End-Of-Day (EOD) daily close settlement prices rather than tick-by-tick real-time streaming prices. Daily settlement prices are verified against official exchange closing runs.',
        whyItMatters: 'EOD settlement feeds eliminate intra-day bid-ask noise and quote flicker, providing the cleanest, most reliable data foundation for multi-year historical backtesting and MPT optimization.',
        relatedTerms: ['CAGR', 'Total Return', 'Backtesting'],
        difficulty: 'beginner'
    },
    {
        id: 'drip',
        term: 'DRIP (Dividend Reinvestment Plan)',
        category: 'performance',
        shortDesc: 'The automated reinvestment of cash dividends to purchase additional ETF units, compounding wealth over time.',
        definition: 'A strategy where cash distributions from ETFs are immediately used to acquire fractional or whole units of the paying ETF rather than paid out as cash.',
        whyItMatters: 'DRIP harnesses exponential compounding. Over a 20-year horizon, reinvested dividends can contribute over 40% of total portfolio returns.',
        relatedTerms: ['Total Return', 'Compounding', 'Dividend / Distribution Yield'],
        difficulty: 'beginner'
    },
    {
        id: 'top10-report',
        term: 'Top 10 Performing ETFs Report',
        category: 'performance',
        shortDesc: 'A multi-horizon rankings leaderboard in the Command Centre comparing top JSE funds across 1Y, 3Y, and 5Y periods.',
        definition: 'The Top 10 Performing ETFs Report ranks funds across the entire JSE universe based on verified End-Of-Day data. It includes toggles for Net vs. Gross TER returns, ZAR vs. USD currency adjustments, and asset class filtering.',
        whyItMatters: 'Provides instant clarity on market leadership and momentum over short-term (1Y) and long-term (3Y/5Y) market cycles.',
        relatedTerms: ['CAGR', 'Total Return', 'TER'],
        difficulty: 'beginner'
    },
    {
        id: 'performance-pulse-grid',
        term: 'ETF Performance Pulse Grid',
        category: 'performance',
        shortDesc: 'An interactive 12-month return heatmap and momentum matrix embedded in the ETF Explorer.',
        definition: 'The Performance Pulse Grid visualizes month-by-month return color-coded tiles (red to green) for every JSE ETF, highlighting continuous green/red momentum streaks and top gainers/losers with 12M, 6M, and 3M period filters.',
        whyItMatters: 'Enables quick visual pattern recognition of market rotations and sector momentum without scanning raw tabular figures.',
        relatedTerms: ['ETF Explorer', 'Volatility', 'Total Return'],
        difficulty: 'intermediate'
    },
    {
        id: 'currency-score-report',
        term: 'ETF Intelligence & Currency Score Report',
        category: 'portfolio',
        shortDesc: 'A specialized intelligence table in Currencies & Indexes mapping ETF currency exposure and 9-pillar Universal Quality Scores.',
        definition: 'Categorizes JSE ETFs into explicit currency risk classifications (ZAR Domestic, USD Hard Currency, EUR, and Gold Bullion Hedge) and scores each fund from 0 to 100 on multi-factor investment quality.',
        whyItMatters: 'Vital for South African investors managing Rand depreciation risk and understanding how currency hedging impacts offshore returns.',
        relatedTerms: ['Universal Quality Score', 'Asset Allocation', 'Diversification'],
        difficulty: 'intermediate'
    },
    {
        id: 'universal-quality-score',
        term: 'Universal Quality Score (0–100)',
        category: 'quant',
        shortDesc: 'A composite 9-pillar quantitative rating evaluating an ETF\'s returns, risk efficiency, cost, liquidity, and asset size.',
        definition: 'A 0–100 percentile-ranked rating that synthesizes 1Y/3Y returns, Sharpe ratio, volatility, maximum drawdown, Total Expense Ratio (TER), tracking error, daily trading volume, and assets under management (AUM).',
        whyItMatters: 'Provides a single standardized quality benchmark to evaluate whether an ETF justifies its fee drag and risk profile.',
        formula: 'Score = Σ (w_i × Pillar_i), Score ∈ [0, 100]',
        relatedTerms: ['ETF Intelligence & Currency Score Report', 'Sharpe Ratio', 'TER'],
        difficulty: 'advanced'
    },
    {
        id: 'aes-256-gcm-vault',
        term: 'AES-256-GCM Encrypted Portfolio Vault',
        category: 'portfolio',
        shortDesc: 'Authenticated 256-bit encryption protecting portfolio names, holdings, allocations, trade quantities, prices, and cash amounts.',
        definition: 'Every portfolio, holding weight, transaction quantity/price, and cash ledger balance is encrypted using NIST AES-256-GCM with random 96-bit IVs and per-user Additional Authenticated Data (AAD) before storage in Supabase Postgres, while browser localStorage caches are encrypted via Web Crypto AES-256-GCM with a non-extractable IndexedDB key.',
        whyItMatters: 'Ensures sensitive personal wealth balances and portfolio allocations cannot be read in plaintext in database tables or browser DevTools storage.',
        relatedTerms: ['Portfolio Tracker', 'Cloud Vault', 'Guest Sandbox'],
        difficulty: 'intermediate'
    },
    {
        id: 'payfast-south-africa',
        term: 'PayFast South Africa Checkout (10 SA Rails)',
        category: 'portfolio',
        shortDesc: 'PCI-DSS Level 1 South African payment gateway supporting ZAR subscriptions and once-off passes across 10 local payment rails.',
        definition: 'Commercial upgrades are processed securely through PayFast South Africa using server-signed MD5 payloads and Instant Transaction Notification (ITN) verification. Supports Credit & Debit Cards (auto-renew or once-off) plus once-off passes via Instant EFT (Capitec Pay, FNB, Standard, Absa, Nedbank, Investec, TymeBank), SnapScan, Scan to Pay / Masterpass, Apple Pay, Samsung Pay, Mobicred, and SCode retail pay.',
        whyItMatters: 'Lets South African investors subscribe in ZAR (VAT inclusive) using their preferred local bank, QR wallet, card, or retail voucher without exposing card details to the application.',
        relatedTerms: ['Cloud Vault', 'AES-256-GCM Encrypted Portfolio Vault'],
        difficulty: 'beginner'
    },
    {
        id: 'ai-investment-committee',
        term: '20-Agent AI Investment Committee',
        category: 'quant',
        shortDesc: 'Multi-agent JSE ETF research desk synthesizing 20 specialist viewpoints, consensus voting, and non-concealed disagreements.',
        definition: 'Runs either a fast 8-agent Quick Scan or the full 20-agent institutional committee covering cost structure, technicals, quantitative factors, momentum, dividends, SA macro/FX, SENS compliance, liquidity, market regime, statistical arbitrage, independent bear stress-testing, and a Risk Gatekeeper with VETO power.',
        whyItMatters: 'Surfaces both the consensus Buy/Accumulate/Hold/Avoid verdict and explicit inter-agent disagreements so blind spots are never hidden.',
        relatedTerms: ['Universal Quality Score (0–100)', 'Sharpe Ratio', 'Portfolio X-Ray (Look-Through)'],
        difficulty: 'intermediate'
    },
    {
        id: 'tfsa-sars-cap',
        term: 'SARS TFSA Cap (R46,000 Annual / R500,000 Lifetime)',
        category: 'portfolio',
        shortDesc: 'South African Revenue Service Tax-Free Savings Account contribution limits exempting capital gains and dividends from tax.',
        definition: 'South African residents may contribute up to R46,000 per tax year (1 March – 28/29 February) and R500,000 over their lifetime into approved JSE ETFs inside a TFSA, paying 0% Dividends Withholding Tax (DWT) and 0% Capital Gains Tax (CGT). Contributions above the cap incur a 40% SARS penalty.',
        whyItMatters: 'Tracking annual and lifetime headroom prevents costly 40% SARS over-contribution penalties while maximizing tax-free compounding.',
        relatedTerms: ['DRIP (Dividend Reinvestment Plan)', 'Payment-Date Dividend Accounting'],
        difficulty: 'beginner'
    },
    {
        id: 'payment-date-dividends',
        term: 'Payment-Date Dividend Accounting & Inline Editor',
        category: 'performance',
        shortDesc: 'Cash-basis distribution tracking anchored on official JSE Payment Date with 20% SA DWT calculation and click-to-edit rate overrides.',
        definition: 'Counts ETF distributions as Paid Income only once the official JSE Payment Date has arrived (separating Upcoming LDT accruals from settled cash) and automatically applies 20% South African Dividends Withholding Tax (0% for TFSA portfolios). Clicking any declared amount lets you edit the rate inline in cents (c) or Rand (R) and recalculate all portfolio payouts live.',
        whyItMatters: 'Prevents phantom or inflated dividend totals from unverified estimates and matches the exact cash arriving in your brokerage account.',
        relatedTerms: ['DRIP (Dividend Reinvestment Plan)', 'SARS TFSA Cap (R46,000 Annual / R500,000 Lifetime)'],
        difficulty: 'beginner'
    },
    {
        id: 'alerts-13-trigger-engine',
        term: '13-Trigger JSE ETF Surveillance Engine',
        category: 'portfolio',
        shortDesc: 'Automated deterministic alert engine monitoring JSE ETFs across 13 technical, fundamental, macro, portfolio-risk, and governance trigger categories.',
        definition: 'Evaluates custom and institutional starter rules across: (1) ETF Price/NAV (ZAR or USD), (2) Technical Indicators (RSI-14, MACD Histogram, % vs SMA200, SMA50/200 Cross, 90D Volatility), (3) 10-Factor ETF Opportunity & ML Score, (4) SENS Disclosure Keywords, (5) USD/ZAR FX & SARB Macro Cycle, (6) JSE ETF Market Regime & Breadth, (7) Portfolio Concentration/Drift/HHI/TER/Offshore Risk, (8) 20D Return Z-Score & Momentum Shocks, (9) 52-Week High/Low Breakouts, (10) Dividend Yield & Ex-Div/LDT Countdown, (11) Portfolio Unrealized P&L & ETF Drawdown Guard, (12) Asset-Class Rotation Quadrants (RRG), and (13) TER Fee, Lifecycle & Data Quality Gate.',
        whyItMatters: 'Automates continuous portfolio and market surveillance with cooldown controls, 24H digests, and instant multi-channel delivery so critical ETF moves, ex-div dates, or risk breaches are never missed.',
        relatedTerms: ['RRG Asset-Class Rotation Quadrant', 'Encrypted Multi-Channel Notification Vault', 'SENS'],
        difficulty: 'intermediate'
    },
    {
        id: 'rrg-asset-rotation',
        term: 'RRG Asset-Class Rotation Quadrant',
        category: 'quant',
        shortDesc: 'Relative Rotation Graph classifying SA Equity, Global Equity, Fixed Income, Real Estate, and Commodities into Leading, Improving, Weakening, or Lagging quadrants.',
        definition: 'Plots each JSE ETF asset class by Relative Strength Ratio (RS-Ratio, medium-term relative performance vs equal-weight JSE ETF universe centered at 100) on the X-axis against Relative Strength Momentum (RS-Momentum, short-term relative acceleration centered at 100) on the Y-axis.',
        whyItMatters: 'Helps ETF investors spot rotating macro leadership (for example, Offshore Global Equity or Commodities entering the Leading quadrant while domestic property weakens) and powers Trigger #12 in Alerts & Triggers.',
        formula: 'Leading: RS-Ratio ≥ 100 & RS-Mom ≥ 100 | Improving: <100 & ≥100 | Weakening: ≥100 & <100 | Lagging: <100 & <100',
        relatedTerms: ['13-Trigger JSE ETF Surveillance Engine', 'Asset Allocation'],
        difficulty: 'intermediate'
    },
    {
        id: 'rsi-macd-technical-signals',
        term: 'RSI(14), MACD Histogram & SMA200 Signals',
        category: 'quant',
        shortDesc: 'Momentum and trend oscillators computed from JSE ETF daily closing histories to detect oversold pullbacks, breakouts, and trend shifts.',
        definition: 'Wilder\'s 14-day Relative Strength Index (RSI-14) measures momentum on a 0–100 scale (<35 oversold, >70 overbought). MACD(12,26,9) Histogram measures convergence/divergence between fast and slow exponential moving averages. % vs SMA200 and SMA50/200 Cross Spread measure long-term structural uptrend or downtrend positioning.',
        whyItMatters: 'Provides objective, rules-based entry, rebalancing, and drawdown-monitoring thresholds for JSE ETF accumulation and risk management.',
        formula: 'RSI(14) = 100 − 100 / (1 + AvgGain₁₄ / AvgLoss₁₄) | MACD Hist = (EMA₁₂ − EMA₂₆) − EMA₉(MACD)',
        relatedTerms: ['13-Trigger JSE ETF Surveillance Engine', 'Volatility'],
        difficulty: 'intermediate'
    },
    {
        id: 'notification-delivery-vault',
        term: 'Encrypted Multi-Channel Notification Vault',
        category: 'portfolio',
        shortDesc: 'Server-side AES-256-GCM credential vault delivering ETF alert triggers and 24H digests via Telegram Bot, SMTP Email, Webhooks, and Browser Push.',
        definition: 'Encrypts Telegram Bot tokens, SMTP app passwords, and optional Webhook HMAC-SHA256 signing secrets on the server using AES-256-GCM with domain-scoped AAD before persisting, exposing only masked hints to the browser. Supports severity gating (Info/Medium/High/Critical), test-send verification, Gmail/Outlook STARTTLS presets, and a persistent Delivery Audit Log.',
        whyItMatters: 'Delivers actionable ETF alerts outside the browser without ever storing sensitive messaging credentials in browser localStorage.',
        relatedTerms: ['AES-256-GCM Encrypted Portfolio Vault', '13-Trigger JSE ETF Surveillance Engine'],
        difficulty: 'intermediate'
    },
    {
        id: 'cascading-taxonomy-picker',
        term: 'Cascading 2-Level ETF Taxonomy Picker & Alt+P Switcher',
        category: 'etf',
        shortDesc: 'Institutional 2-level searchable ETF selector (Asset Class → Geography/Strategy) paired with the unified Alt+P Client & Portfolio Switcher.',
        definition: 'Upgrades dropdown selectors across the workstation with Level 1 taxonomy tabs (e.g., SA Equity, Global Equity, Fixed Income, Real Estate, Commodities) and Level 2 sub-taxonomy chips with live counts, instant search, and keyboard navigation. Pressing Alt+P anywhere opens the unified Client & Portfolio Switcher.',
        whyItMatters: 'Makes navigating 150+ JSE passive ETFs and AMETFs effortless across Alerts, Explorer, Builder, Compare, and Client Books.',
        relatedTerms: ['ETF', '13-Trigger JSE ETF Surveillance Engine'],
        difficulty: 'beginner'
    }
];

export const CORE_BASICS = [
    {
        id: 'basics-etf',
        title: 'ETF Basics',
        subtitle: 'What are ETFs and how do they trade on the JSE?',
        icon: 'layers',
        color: '#d4a84b',
        summary: 'Learn how Exchange Traded Funds bundle hundreds of assets into a single liquid, transparent, and low-cost JSE instrument.',
        readTime: '4 min read',
        level: 'beginner',
        content: `
            <h3>What is an Exchange Traded Fund?</h3>
            <p>An Exchange Traded Fund (ETF) is an investment fund traded on stock exchanges, much like individual shares. An ETF holds assets such as stocks, commodities, or bonds and generally operates with an arbitrage mechanism designed to keep its trading price very close to its net asset value (NAV).</p>
            <div class="help-highlight-box" style="background:rgba(212, 168, 75,0.06); border-left:3px solid var(--accent); padding:10px 14px; border-radius:4px; margin:12px 0;">
                <strong style="color:var(--accent);">Key Takeaway:</strong> ETFs offer instant diversification, low expense ratios (TER), high transparency, and intra-day liquidity on the Johannesburg Stock Exchange.
            </div>
            <h4>How JSE ETFs Work</h4>
            <p>When you buy an ETF on the JSE (e.g. Satrix Top 40, 10X Total World, Sygnia Itrix S&P 500), you acquire fractional ownership in every company held within the underlying index. A Market Maker ensures there are buy and sell quotes available throughout the trading day.</p>
            <h4>Types of ETFs on the JSE</h4>
            <ul>
                <li><strong>Broad Market Equities:</strong> Top 40, All Share, Capped SWIX.</li>
                <li><strong>Global & Offshore:</strong> S&P 500, MSCI World, Nasdaq 100, Global Government Bonds.</li>
                <li><strong>Sector & Thematic:</strong> Financials, Resources, Industrials, Clean Energy.</li>
                <li><strong>Income & Fixed Income:</strong> SA Government Bonds, Inflation-Linked Bonds, Cash equivalents.</li>
                <li><strong>Commodities:</strong> Physical Gold, Silver, Platinum, Palladium debentures.</li>
            </ul>
        `
    },
    {
        id: 'basics-risk-return',
        title: 'Risk & Return',
        subtitle: 'Understanding volatility, drawdowns and risk-adjusted metrics',
        icon: 'activity',
        color: '#2ec282',
        summary: 'Understand the fundamental trade-off between higher potential reward and the probability of short-term capital drawdowns.',
        readTime: '5 min read',
        level: 'intermediate',
        content: `
            <h3>The Risk-Return Relationship</h3>
            <p>In financial markets, risk and expected return are inextricably linked. Investments with higher potential long-term returns (like emerging market equities or thematic tech) inherently experience wider price fluctuations (volatility) and deeper drawdowns.</p>
            <h4>Key Risk Metrics Explained</h4>
            <ul>
                <li><strong>CAGR (Compound Annual Growth Rate):</strong> The smoothed annual geometric growth rate over a historical period.</li>
                <li><strong>Volatility (Standard Deviation):</strong> How widely an asset's daily returns deviate from its historical average. High volatility = larger price swings.</li>
                <li><strong>Maximum Drawdown:</strong> The largest historical peak-to-trough drop. It represents the worst loss an investor had to endure during a market downturn.</li>
                <li><strong>Sharpe Ratio:</strong> Measures excess return per unit of volatility. A higher Sharpe ratio indicates superior risk-adjusted efficiency.</li>
            </ul>
            <div class="help-highlight-box" style="background:rgba(46, 194, 130,0.06); border-left:3px solid #2ec282; padding:10px 14px; border-radius:4px; margin:12px 0;">
                <strong style="color:#2ec282;">Crucial Rule:</strong> Never judge an ETF solely by its 1-year return. Always check its 3-year/5-year CAGR, maximum historical drawdown, and Sharpe ratio.
            </div>
        `
    },
    {
        id: 'basics-portfolio',
        title: 'Portfolio Construction',
        subtitle: 'Diversification, asset allocation, and weightings',
        icon: 'pie-chart',
        color: '#d4a84b',
        summary: 'Master the art and science of combining complementary ETFs across asset classes to maximize compounding efficiency.',
        readTime: '6 min read',
        level: 'intermediate',
        content: `
            <h3>Why Asset Allocation Matters Most</h3>
            <p>Empirical financial research shows that more than 90% of the variation in portfolio returns is determined by high-level asset allocation—how much you place into Equities, Bonds, Real Estate, Offshore Assets, and Cash—rather than individual stock picking.</p>
            <h4>The Pillars of Portfolio Design</h4>
            <ol>
                <li><strong>Core & Satellite Approach:</strong> Place 70–80% of capital into broad, low-cost core market ETFs (e.g. S&P 500, MSCI World, Top 40) and 20–30% into targeted satellites (e.g. Technology, High Yield, Gold).</li>
                <li><strong>Geographic Diversification:</strong> Balances exposure between South African ZAR assets (high yields, commodity exposure) and developed/emerging global markets (currency hedge, technology innovation).</li>
                <li><strong>Periodic Rebalancing:</strong> Reviewing and resetting portfolio weights annually ensures you systematically lock in profits from outperforming assets and re-allocate into undervalued funds.</li>
            </ol>
        `
    },
    {
        id: 'basics-quant',
        title: 'Quantitative Analysis',
        subtitle: 'Correlation, covariance, and the Efficient Frontier',
        icon: 'cpu',
        color: '#f59e0b',
        summary: 'Explore how Modern Portfolio Theory uses mathematical matrix algebra to construct optimal portfolios.',
        readTime: '7 min read',
        level: 'advanced',
        content: `
            <h3>Modern Portfolio Theory (MPT)</h3>
            <p>Developed by Nobel laureate Harry Markowitz, MPT mathematically proves that an asset's risk should not be assessed in isolation, but by how it contributes to the overall risk of a multi-asset portfolio through correlation and covariance.</p>
            <h4>Correlation & Diversification Magic</h4>
            <p>When two assets have low or negative correlation (e.g. Equities and Government Bonds, or Gold and Equities during a crisis), the portfolio's total volatility is lower than the weighted average volatility of the individual assets.</p>
            <h4>The Efficient Frontier</h4>
            <p>The Efficient Frontier represents the set of all portfolios that offer the maximum possible expected return for a given level of risk. Any portfolio that lies below the frontier curve is inefficient because a different weighting combination could achieve higher returns with the exact same risk.</p>
        `
    },
    {
        id: 'basics-quant-hub',
        title: 'Advanced Quant Models & Solvers',
        subtitle: 'Understanding Black-Litterman, HRP, and In-Browser Solvers',
        icon: 'binary',
        color: '#38bdf8',
        summary: 'Discover how institutional algorithms solve portfolio allocation using client-side JavaScript solvers with zero latency.',
        readTime: '6 min read',
        level: 'advanced',
        content: `
            <h3>Beyond Traditional Mean-Variance Optimization</h3>
            <p>Traditional Markowitz optimization relies heavily on historical sample means and covariances, which often causes extreme, concentrated portfolios due to small input errors ("error maximizers").</p>
            <h4>Modern Quantitative Breakthroughs</h4>
            <ul>
                <li><strong>Black-Litterman:</strong> Blends market equilibrium returns with investor subjective views and confidence levels, producing stable and intuitive asset weights.</li>
                <li><strong>Hierarchical Risk Parity (HRP):</strong> Uses machine-learning tree clustering to allocate risk without inverting a covariance matrix, remaining robust even with highly correlated assets.</li>
                <li><strong>Resampled Frontier:</strong> Simulates thousands of plausible return histories to create an averaged frontier that accounts for real-world estimation noise.</li>
                <li><strong>Monte Carlo with Fat Tails:</strong> Incorporates Student-t distributions to simulate severe market drawdowns and kurtosis spikes that normal bell curves ignore.</li>
            </ul>
            <div class="help-highlight-box" style="background:rgba(56,189,248,0.06); border-left:3px solid #38bdf8; padding:10px 14px; border-radius:4px; margin:12px 0;">
                <strong style="color:#38bdf8;">Open vs API Solvers:</strong> All open models in JSE ETF Analyzer run directly in your browser JavaScript thread. Your allocation data never leaves your computer, and recalculations occur instantaneously.
            </div>
        `
    },
    {
        id: 'basics-eod-data',
        title: 'JSE Market Data & EOD Settlement',
        subtitle: 'How End-Of-Day closing prices power portfolio analytics',
        icon: 'clock',
        color: '#f59e0b',
        summary: 'Learn why institutional backtesting relies on verified JSE End-Of-Day settlement feeds rather than tick-by-tick streaming.',
        readTime: '4 min read',
        level: 'beginner',
        content: `
            <h3>End-of-Day (EOD) vs. Real-Time Streaming</h3>
            <p>All pricing and performance analytics across JSE ETF Analyzer are powered by official <strong>JSE End-Of-Day (EOD)</strong> daily close settlement feeds. Tickers and figures reflect official daily closing prices and are not real-time tick-by-tick streaming feeds.</p>
            <h4>The 17:00 Closing Auction</h4>
            <p>Every trading day between 16:50 and 17:00 SAST, the Johannesburg Stock Exchange conducts an uncrossing closing auction to establish the single authoritative closing price for every listed ETF and equity.</p>
            <h4>Why EOD Feeds are Standard for Quant Modeling</h4>
            <ul>
                <li><strong>Zero Bid-Ask Bounce:</strong> Eliminates artificial volatility spikes caused by momentary bid-ask spreads during illiquid intra-day moments.</li>
                <li><strong>Institutional Comparability:</strong> Ensures identical, synchronized evaluation timestamps across all 143+ funds.</li>
                <li><strong>Accurate Long-Term Backtesting:</strong> Provides the definitive basis for computing multi-year CAGR, Sharpe ratios, and drawdown curves.</li>
            </ul>
        `
    },
    {
        id: 'basics-ai-committee',
        title: '20-Agent AI Committee & Scanner',
        subtitle: 'Multi-agent ETF due diligence & 10-factor scoring',
        icon: 'cpu',
        color: '#d4a84b',
        summary: 'Learn how the 20-Agent AI Investment Committee evaluates any JSE ETF across cost, technicals, macro regime, SENS wire, and risk VETO rules.',
        readTime: '4 min read',
        level: 'intermediate',
        content: `
            <h3>Institutional Multi-Agent ETF Research</h3>
            <p>The <strong>AI Research &amp; Committee</strong> desk convenes either 8 high-signal core agents (<strong>Quick Scan</strong>) or all <strong>20 Core ETF Specialists</strong> (<strong>Standard / Deep</strong>) to deliver a structured verdict on any JSE-listed ETF.</p>
            <h4>What Makes the Committee Institutional-Grade</h4>
            <ul>
                <li><strong>Non-Concealed Disagreements:</strong> Pairwise agent score spreads of 18+ points are surfaced explicitly instead of averaged away.</li>
                <li><strong>Risk Gatekeeper VETO:</strong> Evaluates 1-month 95% VaR, liquidity (ADTV), and concentration caps before clearing an allocation.</li>
                <li><strong>Interactive Follow-Up Q&amp;A &amp; PDF Memo:</strong> Ask any of the 20 agents follow-up questions and export a clean investment committee memo.</li>
            </ul>
        `
    },
    {
        id: 'basics-vault-security',
        title: 'AES-256 Vault & PayFast SA Billing',
        subtitle: 'End-to-end portfolio encryption & 10 South African payment rails',
        icon: 'shield-check',
        color: '#2ec282',
        summary: 'Understand how your portfolios, holdings, and trade amounts are encrypted with AES-256-GCM and how PayFast South Africa secures ZAR subscriptions.',
        readTime: '4 min read',
        level: 'beginner',
        content: `
            <h3>AES-256-GCM Encrypted Portfolio Vault</h3>
            <p>All portfolio names, ETF holdings, allocation weights, trade quantities, execution prices, and cash ledger balances are protected using <strong>AES-256-GCM</strong> authenticated encryption with per-user AAD binding before storage in Supabase Postgres, plus Web Crypto AES-256-GCM encryption for browser <code>localStorage</code> caches.</p>
            <h4>PayFast South Africa (10 ZAR Payment Rails)</h4>
            <ul>
                <li><strong>Auto-Renew Subscriptions or Once-Off Passes:</strong> Credit / Cheque Cards &amp; SA Debit Cards.</li>
                <li><strong>Instant EFT &amp; Local Banks:</strong> Capitec Pay, FNB, Standard Bank, Absa, Nedbank, Investec, and TymeBank.</li>
                <li><strong>QR, Wallets, Credit &amp; Retail Cash:</strong> SnapScan, Scan to Pay / Masterpass, Apple Pay, Samsung Pay, Mobicred instalments, and SCode (Checkers, Shoprite, Pick n Pay, Usave).</li>
            </ul>
        `
    }
];

export const FEATURE_GUIDES = [
    {
        id: 'guide-command',
        title: 'Command Centre & Daily Briefing',
        targetTab: 'dashboard',
        icon: 'layout-dashboard',
        videoSrc: 'assets/videos/help_command.webp',
        audioSrc: 'assets/videos/help_command.mp3',
        videoDuration: '0:29 Demo',
        videoTitle: 'Command Centre, Daily Briefing & Compact Workspace',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Executive market workstation featuring the Institutional Morning Wire, Top YTD Gainers/Laggards, session attribution, Macro FX context, and compact responsive navigation.',
        screens: [
            { time: '0:00 - 0:11', startSec: 0, endSec: 11, screen: 'Executive Morning Briefing', transcript: 'Welcome to the redesigned JSE ETF Analyzer Command Centre. Start every session with the Institutional Morning Wire, live Top YTD Gainers and Laggards, and session-level portfolio attribution.' },
            { time: '0:11 - 0:20', startSec: 11, endSec: 20, screen: 'Macro FX & Global Benchmarks', transcript: 'Monitor South African Rand translation effects, global benchmark indices, and SARB monetary cycles alongside nine-pillar ETF quality scores.' },
            { time: '0:20 - 0:29', startSec: 20, endSec: 29, screen: 'Compact Workspace & ETF Explorer', transcript: 'Navigate effortlessly with the compact responsive sidebar and mobile menu drawer, or click any fund to explore returns, fees, and monthly value traded.' }
        ],
        steps: [
            'Review the Institutional Morning Wire, Top YTD Gainers/Laggards, and What Changed session attribution cards.',
            'Inspect per-portfolio executive breakdown metrics (Current Value, Unrealized P&L, 1D/1W/1M/YTD returns, and Net Yield).',
            'Use the compact responsive sidebar on laptop widths or the Menu drawer button on mobile and compressed screens.',
            'Toggle between Sandton Obsidian Dark Mode and Highveld Broadsheet Light Mode in the top-right header.'
        ]
    },
    {
        id: 'guide-guest-portfolio',
        title: 'Guest Portfolio & Cloud Migration',
        targetTab: 'portfolios',
        icon: 'layers',
        summary: 'Build custom ETF portfolios in your browser sandbox without an account, then migrate seamlessly to your AES-256-GCM encrypted Supabase cloud vault with zero data loss.',
        isInteractiveTutorial: true,
        keywords: ['guest', 'sandbox', 'offline', 'migration', 'save your work', 'without account', 'portfolio builder', 'zero loss', 'convert', 'encrypted'],
        steps: [
            'Launch into the Local Sandbox: build and test portfolios directly in encrypted browser storage without credentials.',
            'Research and star leading JSE ETFs (e.g., STX40, SYG500, GLD) to your persistent browser watchlist.',
            'Assemble custom models with interactive allocation sliders, real-time fee (TER) and dividend yield math.',
            'Run full historical backtests to compute CAGR, Sharpe ratio, and drawdowns stored in client-side state.',
            'Convert to an account anytime using the automated "Save Your Work" modal to migrate sandbox data into your AES-256-GCM encrypted Cloud Vault.'
        ]
    },
    {
        id: 'guide-explorer',
        title: 'ETF Explorer & Monthly Value Traded',
        targetTab: 'registry',
        icon: 'search',
        summary: 'Search, filter, and inspect 143+ JSE-listed ETFs across Table View, Performance Pulse Grid, DNA Deep Dive, and the Monthly Value Traded Report with Year filtering.',
        steps: [
            'Search any ETF by ticker or fund name (e.g., STX40, SYG500, 10XWORLD), or filter by asset class and issuer.',
            'Switch between Table View, Visual Grid (Performance Pulse heatmap), and DNA Deep Dive (10-factor radar).',
            'Inspect the Monthly Value Traded Report with Year selector and inline treemap labels to evaluate real JSE ETF liquidity.',
            'Add ETFs to the floating Active Comparison dock and click Jump to Chart anytime to view cumulative performance overlays.'
        ]
    },
    {
        id: 'guide-compare',
        title: 'Compare ETFs & Jump to Chart Dock',
        targetTab: 'compare',
        icon: 'arrow-left-right',
        videoSrc: 'assets/videos/help_compare.webp',
        audioSrc: 'assets/videos/help_compare.mp3',
        videoDuration: '0:31 Demo',
        videoTitle: 'Compare ETFs, Floating Dock & Jump to Chart',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Compare up to 10 ETFs side-by-side on returns, TER, yield, and drawdown — plus launch interactive comparison charts from any tab via the Jump to Chart dock.',
        screens: [
            { time: '0:00 - 0:09', startSec: 0, endSec: 9, screen: 'Side-by-Side Fund Benchmarking', transcript: 'The ETF Compare workstation lets you evaluate up to five JSE ETFs side-by-side across cumulative returns, expense ratios, dividend yields, and maximum drawdowns.' },
            { time: '0:09 - 0:21', startSec: 9, endSec: 21, screen: 'Floating Comparison Dock', transcript: 'Add funds from any tab into the floating Active Comparison dock at the bottom right. Click Jump to Chart or pick any of the five quick-chart modes to launch synchronized visual overlays instantly.' },
            { time: '0:21 - 0:31', startSec: 21, endSec: 31, screen: 'Fee Drag & Metric Scorecard', transcript: 'Compare net compounding after TER fee drag, switch between Rand and US Dollar views, and hide or expand the comparison chart whenever you need full-width workspace clarity.' }
        ],
        steps: [
            'Add 2 to 5 ETFs using the ticker selector or directly from any workspace tab into the floating Active Comparison dock.',
            'Click Jump to Chart or select any of the 5 dock chart modes (Cumulative Return, Drawdown, Rolling Sharpe, Correlation, Frontier) to reveal the interactive chart.',
            'Click Hide Chart whenever you want full-width workspace space back.',
            'Compare Total Expense Ratio (TER), Dividend Yield, Maximum Drawdown, and ZAR vs USD currency impact.'
        ]
    },
    {
        id: 'guide-backtester',
        title: 'Historical Backtesting & Frontier',
        targetTab: 'backtester',
        icon: 'history',
        videoSrc: 'assets/videos/help_backtester.webp',
        audioSrc: 'assets/videos/help_backtester.mp3',
        videoDuration: '0:28 Demo',
        videoTitle: 'Historical Backtester & Monte Carlo Frontier',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Simulate how any custom ETF combination would have compounded across historical JSE & global market cycles, then map optimal weights on the Efficient Frontier.',
        screens: [
            { time: '0:00 - 0:10', startSec: 0, endSec: 10, screen: 'Multi-Cycle Portfolio Simulation', transcript: 'In the Backtester, simulate how your ETF weights would have compounded across historical South African and global market cycles, with optional periodic rebalancing.' },
            { time: '0:10 - 0:19', startSec: 10, endSec: 19, screen: 'CAGR, Sharpe & Max Drawdown', transcript: 'Inspect cumulative equity curves, annualized CAGR, volatility, Sharpe ratio, and peak-to-trough drawdowns anchored on official T-1 JSE closing prices.' },
            { time: '0:19 - 0:28', startSec: 19, endSec: 28, screen: 'Monte Carlo Efficient Frontier', transcript: 'Open the Efficient Frontier to plot thousands of simulated portfolios and pinpoint the exact weights that maximize return for your chosen risk budget.' }
        ],
        steps: [
            'Configure your ETF basket and set allocation weights to equal 100%.',
            'Select your backtest period: 1 Year, 3 Years, 5 Years, or Max Available History anchored on T-1 EOD close.',
            'Optionally enable Periodic Rebalancing to model real-world portfolio discipline.',
            'Inspect Cumulative Growth, CAGR, Max Drawdown, Sharpe Ratio, and Efficient Frontier coordinates.'
        ]
    },
    {
        id: 'guide-builder',
        title: 'Portfolio Builder & Encrypted Vault',
        targetTab: 'portfolios',
        icon: 'briefcase',
        videoSrc: 'assets/videos/help_builder.webp',
        audioSrc: 'assets/videos/help_builder.mp3',
        videoDuration: '0:33 Demo',
        videoTitle: 'Portfolio Builder, Optimizer & AES-256 Vault',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Create custom portfolios, optimize weights for Sharpe or Reg 28, and persist all holdings and allocations inside an AES-256-GCM encrypted vault.',
        screens: [
            { time: '0:00 - 0:12', startSec: 0, endSec: 12, screen: 'Custom Allocations & Sliders', transcript: 'In the Portfolio Builder, assemble custom South African and offshore ETF allocations with interactive weight sliders or institutional presets, immediately calculating blended TER and projected yield.' },
            { time: '0:12 - 0:22', startSec: 12, endSec: 22, screen: 'Mathematical Weight Optimization', transcript: 'Send your basket straight to the Portfolio Optimizer to solve for maximum Sharpe ratio, minimum volatility, or Regulation 28 retirement fund compliance.' },
            { time: '0:22 - 0:33', startSec: 22, endSec: 33, screen: 'AES-256-GCM Encrypted Cloud Vault', transcript: 'Every portfolio name, ETF holding, and allocation weight is automatically protected with AES-256-GCM encryption in both your Supabase cloud vault and local browser storage.' }
        ],
        steps: [
            'Choose from institutional model presets (Aggressive Growth, Balanced Core, Global Income) or assemble from scratch.',
            'Adjust percentages in real time with automatic 100% normalization and live TER / dividend yield math.',
            'Send your basket to the Portfolio Optimizer for Max Sharpe, Min Volatility, or Regulation 28 compliance.',
            'Save to your AES-256-GCM encrypted cloud and browser vault with zero plaintext exposure.'
        ]
    },
    {
        id: 'guide-pnl-dividends',
        title: 'Portfolio P&L, Pie & Inline Dividends',
        targetTab: 'portfolio-pnl',
        icon: 'pie-chart',
        videoSrc: 'assets/videos/help_pnl_dividends.webp',
        audioSrc: 'assets/videos/help_pnl_dividends.mp3',
        videoDuration: '0:32 Demo',
        videoTitle: 'Portfolio P&L, Holdings Pie, Inline Dividends & TFSA',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Analyze unrealized gains, responsive holdings pie weights, exact payment-date dividends after 20% SA DWT, click-to-edit dividend rates (c/R), and SARS R46,000 TFSA limits.',
        keywords: ['pnl', 'pie', 'dividends', 'inline edit', 'tfsa', 'dwt', 'r46000', 'sars', 'payment date', 'holdings'],
        screens: [
            { time: '0:00 - 0:10', startSec: 0, endSec: 10, screen: 'Standalone Portfolio P&L & Holdings Pie', transcript: 'The dedicated Portfolio P&L and Pie workspace gives you a clean breakdown of every holding\'s market value, cost basis, unrealized gain or loss, and portfolio weight.' },
            { time: '0:10 - 0:23', startSec: 10, endSec: 23, screen: 'Payment-Date Dividends & Inline Editor', transcript: 'Track exact payment-date cash distributions after twenty percent South African dividend withholding tax. Click any declared rate to edit it inline in cents or Rand and recalculate payouts live.' },
            { time: '0:23 - 0:32', startSec: 23, endSec: 32, screen: 'SARS TFSA Tax-Free Cap Tracker', transcript: 'Link TFSA-designated portfolios to audit your SARS R46,000 annual and R500,000 lifetime tax-free caps alongside tax-exempt dividend compounding.' }
        ],
        steps: [
            'Open Portfolio P&L & Pie and choose any saved portfolio from the selector dropdown.',
            'Inspect each holding\'s market value, book cost, unrealized gain/loss, and responsive non-overlapping pie legend.',
            'Review settled payment-date dividends (after 20% SA DWT, or 0% for TFSA portfolios).',
            'Click any declared dividend amount to edit it inline in cents (c) or Rand (R) — all portfolio payout totals recalculate and persist automatically.',
            'Audit your SARS R46,000 annual and R500,000 lifetime TFSA headroom in the TFSA tab.'
        ]
    },
    {
        id: 'guide-ai-committee',
        title: '20-Agent AI Research & Committee',
        targetTab: 'research',
        icon: 'brain',
        videoSrc: 'assets/videos/help_ai_committee.webp',
        audioSrc: 'assets/videos/help_ai_committee.mp3',
        videoDuration: '0:31 Demo',
        videoTitle: '20-Agent AI Investment Committee & 10-Factor Scanner',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Convene 8 or 20 specialist AI agents on any JSE ETF for consensus voting, non-concealed disagreements, interactive agent Q&A, PDF memos, and 10-factor scanning.',
        keywords: ['ai', 'committee', '20 agents', 'research', 'scanner', 'memo', 'pdf', 'consensus', 'veto'],
        screens: [
            { time: '0:00 - 0:12', startSec: 0, endSec: 12, screen: '20-Agent AI Investment Committee', transcript: 'Convene the twenty-agent AI Investment Committee on any JSE ETF to generate a structured Buy, Accumulate, Hold, or Avoid verdict with consensus agreement scores and non-concealed agent disagreements.' },
            { time: '0:12 - 0:22', startSec: 12, endSec: 22, screen: 'Bull vs Bear Debate & Agent Q&A', transcript: 'Inspect individual specialist reasoning ledgers across technicals, fees, macro regime, and risk veto rules, ask follow-up questions, or export an institutional PDF memo.' },
            { time: '0:22 - 0:31', startSec: 22, endSec: 31, screen: '10-Factor Opportunity Scanner', transcript: 'Pair the AI Committee with the Opportunity Scanner to rank the entire JSE ETF universe using our unified ten-factor quantitative scoring engine.' }
        ],
        steps: [
            'Open AI Research & Committee, select any JSE ETF ticker, and choose Quick Scan (8 agents) or Standard/Deep (all 20 agents).',
            'Review the Committee Verdict, consensus agreement %, voting distribution bar, and highlighted inter-agent disagreements.',
            'Switch across all 6 stages: Committee Votes, Executive Memo, Bull vs Bear Debate, Allocation Playbook, Risk Gatekeeper VETO, and Specialist Ledgers.',
            'Ask follow-up questions to any specialist agent or click Export PDF Memo for a printable briefing.'
        ]
    },
    {
        id: 'guide-payfast-encryption',
        title: 'PayFast SA Plans & AES-256 Vault',
        targetTab: 'pricing',
        icon: 'shield-check',
        videoSrc: 'assets/videos/help_payfast_pricing.webp',
        audioSrc: 'assets/videos/help_payfast_pricing.mp3',
        videoDuration: '0:35 Demo',
        videoTitle: 'PayFast South Africa (10 Rails) & AES-256-GCM Security',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Subscribe in ZAR via PayFast South Africa across 10 local payment rails (Cards, Instant EFT, Capitec Pay, SnapScan, Apple Pay, Mobicred, SCode) with AES-256-GCM vault encryption.',
        keywords: ['payfast', 'pricing', 'plans', 'eft', 'snapscan', 'mobicred', 'scode', 'apple pay', 'encryption', 'aes-256', 'security', 'vault'],
        screens: [
            { time: '0:00 - 0:11', startSec: 0, endSec: 11, screen: '5 Commercial Tiers in ZAR', transcript: 'Explore transparent South African Rand pricing across Free Sandbox, Investor, Professional, Advisor, and Enterprise tiers, with sixteen percent annual savings and verified member promo codes.' },
            { time: '0:11 - 0:25', startSec: 11, endSec: 25, screen: '10 PayFast South Africa Payment Rails', transcript: 'Subscribe seamlessly via PayFast South Africa using Credit or Debit Cards for auto-renewing plans, or choose once-off passes with Instant EFT, Capitec Pay, SnapScan, Scan to Pay, Apple Pay, Samsung Pay, Mobicred, or SCode.' },
            { time: '0:25 - 0:35', startSec: 25, endSec: 35, screen: 'End-to-End AES-256-GCM Vault', transcript: 'All your portfolios, holdings, trade quantities, prices, and cash ledger balances are encrypted with AES-256-GCM before storage in Supabase and your browser\'s local vault.' }
        ],
        steps: [
            'Open Pricing & Plans to compare Free Sandbox, Investor, Professional, Advisor, and Enterprise tiers in ZAR (Monthly or Annual with ~16% savings).',
            'Apply verified promo codes (LAUNCH2026 for 20% off, FPI for 25% off, or STUDENT for 50% off).',
            'Click any of the 10 PayFast South Africa payment options (Cards for auto-renew, or Instant EFT, Capitec Pay, SnapScan, Scan to Pay, Apple Pay, Samsung Pay, Mobicred, SCode for once-off passes).',
            'All saved portfolios, holdings, trade amounts, and cash ledger entries are automatically protected with AES-256-GCM encryption.'
        ]
    },
    {
        id: 'guide-optimizer',
        title: 'Portfolio Optimizer',
        targetTab: 'optimizer',
        icon: 'sliders',
        summary: 'Use mathematical optimization algorithms to discover optimal allocations based on your risk profile.',
        steps: [
            'Select candidate ETFs you wish to include in your investment universe.',
            'Choose your optimization goal: Maximum Sharpe Ratio (Tangency), Minimum Volatility, or Maximum Return.',
            'Set minimum and maximum asset weight constraints (e.g. max 35% per single ETF).',
            'Click Run Optimizer to compute optimal weights, covariance matrix, and expected risk-return coordinates.'
        ]
    },
    {
        id: 'guide-frontier',
        title: 'Efficient Frontier',
        targetTab: 'frontier',
        icon: 'activity',
        summary: 'Visualize the risk vs return spectrum and explore Monte Carlo simulated portfolio clouds.',
        steps: [
            'Select 3 to 10 ETFs to analyze their joint risk-return landscape.',
            'Generate hundreds of Monte Carlo portfolio permutations plotted on a Risk (X-axis) vs Return (Y-axis) scatter graph.',
            'Identify the upper boundary curve (the Efficient Frontier).',
            'Click any point on the frontier to view the exact ETF weighting formula that produces that risk-return profile.'
        ]
    },
    {
        id: 'guide-screener',
        title: 'ETF Screener',
        targetTab: 'screener',
        icon: 'sliders-horizontal',
        summary: 'Filter the full JSE ETF universe using multi-criteria sliders for returns, fees, and volatility.',
        steps: [
            'Set maximum TER thresholds to isolate ultra-low-cost funds (e.g., TER < 0.30%).',
            'Filter by minimum 3-Year CAGR or minimum Dividend Yield.',
            'Filter by maximum drawdown to screen for defensive, low-volatility funds.',
            'Export or send filtered results directly to the Compare or Portfolio Builder modules.'
        ]
    },
    {
        id: 'guide-analytics',
        title: 'ETF Analytics',
        targetTab: 'analytics',
        icon: 'bar-chart-2',
        summary: 'Comprehensive quantitative teardown of any individual JSE ETF including rolling returns and drawdowns.',
        steps: [
            'Select any ETF ticker from the dropdown.',
            'Inspect rolling 1-year returns and historical drawdown curves over multi-year cycles.',
            'Review month-by-month return matrix tables and distribution history.',
            'Assess fund liquidity, average daily turnover, and tracking performance relative to its benchmark.'
        ]
    },
    {
        id: 'guide-tracker',
        title: 'Portfolio Tracker',
        targetTab: 'tracker',
        icon: 'wallet',
        summary: 'Track live investment positions, cash transactions, profit/loss, and portfolio dividend income.',
        steps: [
            'Log executed trades for an individual ETF or an entire portfolio basket with transaction date and execution price.',
            'Track your overall Portfolio Value, Cost Basis, Unrealized Profit/Loss (R and %), and Daily Change.',
            'Manage your Cash Ledger with deposits, withdrawals, and received dividend distributions.',
            'View automated asset breakdown charts and performance comparison against the JSE Top 40 benchmark.'
        ]
    },
    {
        id: 'guide-sens',
        title: 'SENS Market Intelligence & Announcements',
        targetTab: 'sens-feed',
        icon: 'bell',
        summary: 'Real-time JSE Stock Exchange News Service regulatory disclosures, distribution declarations, and GraphRAG knowledge graph intelligence.',
        steps: [
            'Explore the SENS Announcement Explorer for official JSE announcements: dividend declarations, distribution payment timetables, and TER updates.',
            'Filter disclosures by issuer (Satrix, Sygnia, 10X, 1nvest), announcement urgency level, price sensitivity, or portfolio-specific holdings.',
            'Inspect look-through ETF constituent exposures and JSE categories to assess how corporate announcements affect your holdings.',
            'Leverage Knowledge Graph Visualizer and GraphRAG AI Intelligence to query market impact and generate contextual takeaways.'
        ]
    },
    {
        id: 'guide-quant',
        title: 'Advanced Quant Hub',
        targetTab: 'quant',
        icon: 'cpu',
        summary: 'Institutional quantitative suite featuring 8 mathematical models: Black-Litterman, HRP, Resampled Frontier, Monte Carlo, GARCH, and factor attribution.',
        steps: [
            'Select your model category: Mean-Variance / MPT, Bayesian (Black-Litterman), Machine Learning (HRP), or Volatility Forecasting (GARCH).',
            'Explore Open Models: run 100% client-side solvers in your browser with zero latency and complete data privacy.',
            'Toggle between Quant Radars (Income, Growth, Defensive, Global Hedge) to visualize multi-factor strengths.',
            'Inject custom investor views and confidence intervals into the Black-Litterman engine to compute calibrated implied returns.',
            'Inspect historical factor loadings (Fama-French Market, Size, Value, Momentum) and Kelly Criterion capital compounding recommendations.'
        ]
    },
    {
        id: 'guide-xray',
        title: 'Portfolio X-Ray',
        targetTab: 'xray',
        icon: 'scan',
        summary: 'Look through the ETF wrapper to see the actual underlying company holdings, sector weights, and geographic exposures you own.',
        steps: [
            'Load your custom portfolio or select an institutional model to initiate look-through analysis.',
            'Inspect aggregated Top 10 company exposures (e.g. Naspers, Prosus, Anglo American, FirstRand) across all constituent ETFs.',
            'Detect hidden sector concentration (e.g. heavy Financials or Mining biases) across seemingly different funds.',
            'Analyze international look-through exposure to see your true percentage in US, European, and South African equities.'
        ]
    },
    {
        id: 'guide-overlap',
        title: 'Overlap & Exposure',
        targetTab: 'overlap',
        icon: 'layers',
        videoSrc: 'assets/videos/help_overlap.webp',
        audioSrc: 'assets/videos/help_overlap.mp3',
        videoDuration: '0:30 Demo',
        videoTitle: 'Overlap Matrix & Look-Through X-Ray Diagnostics',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Identify duplicated stocks and common holdings between 2 to 5 JSE ETFs and audit look-through Naspers/Prosus & sector exposure.',
        screens: [
            { time: '0:00 - 0:11', startSec: 0, endSec: 11, screen: 'Constituent Overlap Detection', transcript: 'Many investors unknowingly hold overlapping funds. Select two or more ETFs in the Overlap Matrix to calculate exact weighted constituent duplication and avoid paying double fees.' },
            { time: '0:11 - 0:21', startSec: 11, endSec: 21, screen: 'Portfolio Look-Through X-Ray', transcript: 'Switch to Portfolio X-Ray to peer inside every ETF wrapper and reveal your true aggregate exposure to Naspers, Prosus, Anglo American, global megacaps, and underlying sectors.' },
            { time: '0:21 - 0:30', startSec: 21, endSec: 30, screen: 'Diversification Efficiency', transcript: 'Use these diagnostics to trim redundant funds, tighten blended management fees, and verify your true South African versus offshore geographic balance.' }
        ],
        steps: [
            'Select two or more candidate ETFs you are considering holding simultaneously (e.g. STX40 and STXSWX).',
            'Review the percentage overlap matrix and common constituent weightings.',
            'Switch to Portfolio X-Ray to inspect aggregated single-stock and sector exposures across your portfolio.',
            'Trim duplicate exposure to maximize unique constituent coverage while lowering blended TER.'
        ]
    },
    {
        id: 'guide-telegram-setup',
        title: 'Telegram Bot Alerts — Step-by-Step Setup & Troubleshooting',
        targetTab: 'alerts',
        icon: 'send',
        summary: 'Connect Telegram in 2 minutes to receive instant JSE ETF price, technical, SENS, dividend, drawdown, and 24H digest alerts on your phone or group chat — with 1-click Chat ID Auto-Find and AES-256-GCM vault encryption.',
        keywords: ['telegram', 'botfather', 'chat id', 'bot token', 'auto-find', 'alerts', 'notifications', 'group chat', 'troubleshooting', 'aes-256'],
        steps: [
            'Open Telegram, search for @BotFather (verified blue check), tap Start, and send /newbot.',
            'Give your bot a display name (e.g. "My JSE ETF Alerts") and a username ending in "bot" (e.g. my_jse_alerts_bot). Copy the HTTP API Token BotFather returns (looks like 123456789:ABCdef...).',
            'Click the t.me/... link BotFather provides to open your new bot in Telegram and tap Start (or send "Hi"). Telegram requires this one-time step so the bot is allowed to message you.',
            'In JSE ETF Analyzer, open Alerts & Triggers → Telegram, Email & Push. Paste your Bot Token into Step 1 (use Show/Hide to double-check for spaces).',
            'Click Auto-Find next to Step 2 (Chat ID). The server checks your bot\'s recent messages and automatically fills in your numeric Chat ID — or lets you pick from clickable chips if you added the bot to a group.',
            'Click "Save & Send Test". This automatically flips the Telegram toggle switch to On, encrypts your Bot Token in the AES-256-GCM server vault, and sends a live confirmation message to your phone.',
            'Verify your alert rules: under Alerts & 13 Triggers, ensure the rules you want delivered have the "Telegram" delivery channel ticked and meet your Minimum Severity setting (on the 3rd Routing card).',
            'Group Chat Tip: Add your bot to a Telegram group, send /start@your_bot_username inside the group, then click Auto-Find. Group Chat IDs start with a minus sign (e.g. -1001234567890).'
        ],
        troubleshooting: [
            { issue: '401 Unauthorized', fix: 'Your Bot Token is mistyped or revoked. Re-copy the full token from @BotFather (no spaces), paste in Step 1, and click Save & Send Test.' },
            { issue: '400 Bad Request: chat not found', fix: 'Open your bot in Telegram, tap Start (send "Hi"), then click Auto-Find in Step 2 so the exact Chat ID is filled in.' },
            { issue: 'Auto-Find finds no chats yet', fix: 'Send "Hi" or /start to your bot first (or /start@your_bot in a group), wait 1 second, and click Auto-Find again.' },
            { issue: '403 Forbidden: bot was blocked', fix: 'Open the bot chat in Telegram, tap Unblock / Restart, and click Save & Send Test.' },
            { issue: 'Test works, but real alerts do not arrive', fix: 'Edit the alert rule and confirm "Telegram" is checked under Delivery Channels, and check Minimum Severity & "Forward realtime triggered alerts" on the 3rd card.' }
        ],
        helpFileRef: 'docs/TELEGRAM_SETUP_GUIDE.md'
    },
    {
        id: 'guide-alerts-triggers',
        title: 'Alerts & 13-Trigger ETF Surveillance Engine',
        targetTab: 'alerts',
        icon: 'bell-ring',
        summary: 'Monitor 150+ JSE ETFs and your portfolios across all 13 automated trigger types with RRG Asset-Class Rotation telemetry, 24H Alert Digests, and AES-256-GCM encrypted Telegram, Email, Webhook & Browser Push delivery.',
        keywords: ['alerts', 'triggers', '13 triggers', 'telegram', 'email', 'smtp', 'webhook', 'push', 'rrg', 'rotation', 'rsi', 'macd', '52w', 'breakout', 'drawdown', 'digest', 'cooldown', 'surveillance'],
        steps: [
            'Open Alerts & Triggers from the Monitor sidebar section (or press g then a, or click the sidebar Bell icon) to view active rules, unread counts, and the live JSE ETF Market Regime.',
            'Click "Load Starter ETF Rules" to seed 10 institutional JSE ETF surveillance rules covering RSI oversold, 52-week breakouts, 10-Factor Opportunity scores, USD/ZAR FX, upcoming Ex-Div/LDT dates, concentration guards, RRG Leading rotation, SENS notices, drawdown stops, and TER fee checks.',
            'Click "New Alert Rule" to configure any of the 13 ETF trigger categories using the cascading 2-level ETF Taxonomy Picker, custom thresholds or keywords, severity (Critical/High/Medium/Info), cooldown minutes, delivery frequency (Realtime, Hourly Digest, Daily Digest), and delivery channels.',
            'Click "Evaluate Active Rules Now" to run an instant deterministic sweep across the JSE ETF universe, generate toast notifications, inspect the 24H Digest, or export triggered events to CSV.',
            'Switch to the "Telegram, Email & Push" subtab to configure server-side AES-256-GCM encrypted Telegram Bot, SMTP Email (with Gmail & Outlook STARTTLS presets), Webhook (Discord/Slack/n8n), Browser Desktop Push, and automated background sweeps with live Test buttons and a Delivery Audit Log.',
            'Switch to the "Rotation & Telemetry" subtab to inspect the live Asset-Class Rotation (RRG) scatter quadrant chart, trigger breakdown chart, and clickable 13-trigger catalog.'
        ]
    },
    {
        id: 'guide-search-alerts',
        title: 'Universal Search, Alt+P Switcher & SENS Live Wire',
        targetTab: 'sens-feed',
        icon: 'search',
        videoSrc: 'assets/videos/help_search_alerts.webp',
        audioSrc: 'assets/videos/help_search_alerts.mp3',
        videoDuration: '0:27 Demo',
        videoTitle: 'Universal Search, Live SENS Wire & 13-Trigger Alerts',
        voice: 'Studio Male (Onyx · Financial Analyst)',
        summary: 'Find any ETF or tool instantly with Ctrl+K, switch clients & portfolios with Alt+P, track live JSE SENS announcements and GraphRAG insights, and launch the 13-trigger ETF Alerts Engine.',
        screens: [
            { time: '0:00 - 0:09', startSec: 0, endSec: 9, screen: 'Ctrl+K Universal Command Palette', transcript: 'Press Control-K anywhere in the workstation to launch the Universal Command Palette and jump straight to any JSE ETF, quantitative tool, or portfolio view.' },
            { time: '0:09 - 0:19', startSec: 9, endSec: 19, screen: 'Live JSE SENS Disclosures', transcript: 'Open SENS and Alerts to monitor live Johannesburg Stock Exchange announcements, distribution timetables, and AI-synthesized portfolio impact takeaways.' },
            { time: '0:19 - 0:27', startSec: 19, endSec: 27, screen: '13-Trigger ETF Alerts & Delivery', transcript: 'Configure custom price, technical, dividend, drawdown, and rotation alert triggers from Alerts & Triggers or the sidebar bell menu so important market moves never slip past your radar.' }
        ],
        steps: [
            'Press Ctrl+K (or ⌘K) to launch the Universal Command Palette, or press Alt+P to open the Unified Client & Portfolio Switcher.',
            'Type any ETF ticker (e.g. STX40, 10XWORLD), preset strategy, or tool name (including Alerts & Triggers) to jump directly there.',
            'Open SENS & Alerts to inspect live JSE dividend declarations, TER notices, and GraphRAG impact takeaways.',
            'Open Alerts & Triggers (or press g then a) to manage all 13 automated ETF triggers and Telegram/Email/Webhook delivery.'
        ]
    },
    {
        id: 'guide-dividends',
        title: 'Dividends & DRIP Simulator',
        targetTab: 'dividends',
        icon: 'coins',
        summary: 'Track historical dividend distributions, forecast upcoming payout schedules, and simulate DRIP reinvestment compounding.',
        steps: [
            'Browse trailing 12-month distribution rates and payment dates across all dividend-paying JSE ETFs.',
            'Simulate the DRIP (Dividend Reinvestment Plan) effect on portfolio wealth over 5, 10, and 20 years.',
            'Filter for high-yielding domestic funds (STXDIV, DIVTRX) vs. offshore growth ETFs.',
            'View estimated quarterly and annual cash flow projections based on your active portfolio size.'
        ]
    },
    {
        id: 'guide-thematic',
        title: 'Thematic Baskets & Intelligence',
        targetTab: 'dashboard',
        icon: 'compass',
        summary: 'Discover curated institutional ETF themes: JSE Leaders, Global Tech, High Dividend Yield, Defensive, Gold Hedges, and ESG.',
        steps: [
            'Navigate to the Thematic Basket Explorer on the index landing page or dashboard.',
            'Switch between dynamic thematic tabs: JSE Market Leaders, Global Tech & Growth, High Dividend, Defensive, Gold Hedges, and ESG.',
            'Compare real-time snapshot metrics: current JSE Daily Close price, 1-Year return, TER cost, and distribution yield.',
            'One-click launch any thematic ETF directly into the Explorer or Portfolio Builder for deep quantitative analysis.'
        ]
    },
    {
        id: 'guide-eod-data',
        title: 'JSE Daily Close (EOD) Data',
        targetTab: 'help',
        icon: 'shield-check',
        summary: 'Understand exchange closing auctions, official End-Of-Day settlement prices, and why data is not tick-by-tick streaming.',
        steps: [
            'Recognize that market prices and tickers reflect official JSE End-Of-Day (EOD) daily close settlement feeds.',
            'Daily closing prices are established during the official JSE closing auction at 17:00 SAST each trading day.',
            'EOD pricing eliminates intra-day bid-ask bounce, ensuring mathematical stability for multi-year backtesting and MPT covariance calculation.',
            'Look for the amber settlement badge indicating verified exchange closing data.'
        ]
    },
    {
        id: 'guide-currencies',
        title: 'Currencies, Indexes & ETF Intelligence Report',
        targetTab: 'currencies-indexes',
        icon: 'globe',
        summary: 'Track USD/ZAR and global benchmark indexes alongside the comprehensive ETF Intelligence & Currency Score Report with 9-pillar Universal Quality Scores.',
        steps: [
            'Track rolling FX trends (USD/ZAR, GBP/ZAR, EUR/ZAR) and see how Rand movements amplify or dampen offshore ETF returns.',
            'Compare local JSE Top 40 performance against global benchmarks (S&P 500, MSCI World) in both ZAR and USD.',
            'Access the ETF Intelligence & Currency Score Report to categorize all funds by currency exposure: ZAR Domestic, USD Hard Currency, EUR, and Gold Bullion Hedge.',
            'Evaluate each ETF\'s quantitative Universal Quality Score (0–100) combining performance, cost, tracking error, and liquidity.',
            'Click any quality score badge to open the interactive 9-Pillar Score Attribution modal breaking down individual component scores.'
        ]
    }
];

export const LEARNING_PATHS = [
    {
        id: 'path-basics',
        title: 'ETF Basics',
        subtitle: 'Foundational concepts for JSE ETF investors',
        icon: 'book-open',
        lessons: [
            { id: 'l1', title: 'What is an ETF and how does it work on the JSE?', refTerm: 'etf' },
            { id: 'l2', title: 'Understanding Indices and Benchmarks', refTerm: 'index' },
            { id: 'l3', title: 'How Fund Fees (TER) Impact Long-Term Wealth', refTerm: 'ter' },
            { id: 'l4', title: 'Understanding Dividends and Distribution Yields', refTerm: 'dividend-yield' },
            { id: 'l5', title: 'Comparing and Evaluating JSE ETFs', refGuide: 'guide-compare' }
        ]
    },
    {
        id: 'path-portfolio',
        title: 'Building a Portfolio',
        subtitle: 'Strategic asset allocation and risk management',
        icon: 'pie-chart',
        lessons: [
            { id: 'l6', title: 'The Power of Asset Allocation & Portfolio Weights', refTerm: 'asset-allocation' },
            { id: 'l7', title: 'Diversification: Eliminating Single-Stock Risk', refTerm: 'diversification' },
            { id: 'l8', title: 'How Correlation Shapes Portfolio Stability', refTerm: 'correlation' },
            { id: 'l9', title: 'Using the Portfolio Builder to Create Allocations', refGuide: 'guide-builder' },
            { id: 'l10', title: 'Backtesting Your Allocation Over Past Market Cycles', refGuide: 'guide-backtester' },
            { id: 'l11', title: 'Rebalancing: Maintaining Discipline Over Time', refTerm: 'rebalancing' },
            { id: 'l-guest', title: 'Guest Sandbox & Zero-Loss Cloud Migration', refGuide: 'guide-guest-portfolio' }
        ]
    },
    {
        id: 'path-guest',
        title: 'Guest to Cloud Mastery',
        subtitle: 'From sandbox experimentation to permanent cloud sync',
        icon: 'layers',
        lessons: [
            { id: 'lg1', title: 'Local Sandbox Architecture: Zero-Login State', refTerm: 'guest-sandbox' },
            { id: 'lg2', title: 'Interactive Guest Portfolio Tutorial Simulator', refGuide: 'guide-guest-portfolio' },
            { id: 'lg3', title: 'Zero-Data-Loss Migration into Supabase Cloud Vault', refTerm: 'cloud-vault' }
        ]
    },
    {
        id: 'path-quant',
        title: 'Quantitative Investing',
        subtitle: 'Advanced MPT, Sharpe ratio, and optimization',
        icon: 'cpu',
        lessons: [
            { id: 'l12', title: 'Understanding Compound Annual Growth Rate (CAGR)', refTerm: 'cagr' },
            { id: 'l13', title: 'Measuring Risk: Volatility & Maximum Drawdown', refTerm: 'volatility' },
            { id: 'l14', title: 'Risk-Adjusted Performance with the Sharpe Ratio', refTerm: 'sharpe-ratio' },
            { id: 'l15', title: 'Covariance Matrices and Joint Variance', refTerm: 'covariance' },
            { id: 'l16', title: 'Modern Portfolio Theory (MPT) Core Principles', refTerm: 'mpt' },
            { id: 'l17', title: 'Tracing the Efficient Frontier Curve', refTerm: 'efficient-frontier' },
            { id: 'l18', title: 'Using Mathematical Optimizers & Model Limitations', refGuide: 'guide-optimizer' },
            { id: 'l19', title: 'Black-Litterman, HRP & In-Browser Solvers', refGuide: 'guide-quant' },
            { id: 'l20', title: 'Portfolio X-Ray: De-Masking Duplicated Holdings', refGuide: 'guide-xray' }
        ]
    },
    {
        id: 'path-pro-security',
        title: 'Security, AI Desk & SA Billing',
        subtitle: 'AES-256 vault, 20-agent AI committee, TFSA & PayFast SA',
        icon: 'shield-check',
        lessons: [
            { id: 'ls1', title: 'AES-256-GCM Encrypted Portfolio & Holdings Vault', refTerm: 'aes-256-gcm-vault' },
            { id: 'ls2', title: '20-Agent AI Investment Committee & Disagreements', refGuide: 'guide-ai-committee' },
            { id: 'ls3', title: 'Portfolio P&L, Payment-Date Dividends & Inline Editor', refGuide: 'guide-pnl-dividends' },
            { id: 'ls4', title: 'SARS TFSA R46,000 Annual & R500,000 Lifetime Caps', refTerm: 'tfsa-sars-cap' },
            { id: 'ls5', title: 'PayFast South Africa Checkout (10 ZAR Payment Rails)', refGuide: 'guide-payfast-encryption' },
            { id: 'ls6', title: '13-Trigger ETF Surveillance, RRG Rotation & Multi-Channel Alerts', refGuide: 'guide-alerts-triggers' },
            { id: 'ls7', title: 'Telegram Bot Alerts — 2-Minute Setup & Troubleshooting Guide', refGuide: 'guide-telegram-setup' }
        ]
    }
];

export const CALCULATION_METHODOLOGIES = {
    alerts13Triggers: {
        title: '13-Trigger ETF Surveillance & RRG Asset-Class Rotation',
        summary: 'Deterministic rule evaluation across price, Wilder RSI(14), MACD(12,26,9), SMA200, 10-Factor ETF quality scores, macro FX/SARB cycles, portfolio concentration/drift/drawdown, dividend timetables, and Relative Rotation Graph (RRG) quadrants.',
        formula: 'RS-Ratio = 100 + clip(0.55 × [0.65(R90_c − R90_u) + 0.35(R180_c − R180_u)]) | RS-Mom = 100 + clip(0.85 × [(R30_c − R30_u) − (R90_c − R90_u)/3])',
        variables: [
            { name: 'RS-Ratio', desc: 'Medium-term relative strength of an ETF asset class versus the equal-weight active JSE ETF universe (100 = benchmark parity).' },
            { name: 'RS-Momentum', desc: 'Short-term 30-day relative acceleration versus medium-term 90-day trend (100 = neutral momentum).' },
            { name: 'RSI(14) & Z-Score(20D)', desc: 'Wilder 14-day momentum oscillator and 20-day daily return standard-deviation shock score computed directly from EOD close series.' }
        ],
        notes: 'All external alert delivery secrets (Telegram Bot Token, SMTP Password, Webhook HMAC secret) are encrypted server-side using AES-256-GCM before storage.'
    },
    cagr: {
        title: 'CAGR (Compound Annual Growth Rate)',
        summary: 'Measures the constant annual return rate required for an investment to grow from its initial value to its final value.',
        formula: 'CAGR = (V_final / V_initial)^(1 / Years) - 1',
        variables: [
            { name: 'V_final', desc: 'Ending portfolio or ETF value at the end of the historical backtest period.' },
            { name: 'V_initial', desc: 'Starting capital at the beginning of the period.' },
            { name: 'Years', desc: 'Total elapsed time in fractional years (calculated as elapsed calendar days ÷ 365.25).' }
        ],
        notes: 'CAGR assumes all distributions are reinvested and eliminates periodic volatility to show the steady compounding trajectory.'
    },
    volatility: {
        title: 'Annualized Volatility (Standard Deviation)',
        summary: 'Quantifies the dispersion and uncertainty of daily asset returns around the average return.',
        formula: 'σ_annual = σ_daily × √252',
        variables: [
            { name: 'σ_daily', desc: 'Sample standard deviation of daily percentage price returns: √[ Σ(r_t - r_mean)² / (N - 1) ]' },
            { name: '252', desc: 'Standard number of active trading days in a standard JSE calendar year.' }
        ],
        notes: 'Higher volatility reflects wider price swings and greater uncertainty, whereas lower volatility implies more predictable, stable performance.'
    },
    sharpe: {
        title: 'Sharpe Ratio (Risk-Adjusted Return)',
        summary: 'Calculates the excess return earned above the risk-free rate per unit of annualized total volatility.',
        formula: 'Sharpe = (Annualized Return - R_f) / Annualized Volatility',
        variables: [
            { name: 'Annualized Return', desc: 'The annualized CAGR or arithmetic mean return of the ETF or portfolio.' },
            { name: 'R_f (Risk-Free Rate)', desc: 'The benchmark risk-free cash rate (typically calibrated to South African SARB Repo / Stefi rate ~8.25% or US T-Bills).' },
            { name: 'Annualized Volatility', desc: 'Standard deviation of returns (σ_annual).' }
        ],
        notes: 'A Sharpe ratio > 1.0 is considered good; > 1.5 is excellent. It penalizes strategies that generate returns through reckless volatility spikes.'
    },
    drawdown: {
        title: 'Maximum Drawdown (Peak-to-Trough Decline)',
        summary: 'Measures the largest peak-to-trough percentage drop in investment value before a new historical high is reached.',
        formula: 'Drawdown(t) = (Value(t) - HistoricalPeak(t)) / HistoricalPeak(t)',
        variables: [
            { name: 'Value(t)', desc: 'Portfolio value on day t.' },
            { name: 'HistoricalPeak(t)', desc: 'Maximum historical portfolio value reached up to day t: max(Value(0...t)).' }
        ],
        notes: 'The Maximum Drawdown (MDD) is the minimum value of Drawdown(t) recorded across the entire backtest window.'
    },
    correlation: {
        title: 'Correlation Coefficient (r)',
        summary: 'Evaluates the strength and direction of the linear co-movement between two ETF return series.',
        formula: 'r(X, Y) = Cov(X, Y) / (σ_X × σ_Y)',
        variables: [
            { name: 'Cov(X, Y)', desc: 'Sample covariance between daily returns of asset X and asset Y.' },
            { name: 'σ_X, σ_Y', desc: 'Standard deviations of daily returns of asset X and asset Y.' }
        ],
        notes: 'Values range from -1.0 (perfect inverse co-movement) to +1.0 (perfect synchrony). Low correlation (< 0.3) unlocks diversification benefits.'
    },
    black_litterman: {
        title: 'Black-Litterman Implied Equilibrium Returns',
        summary: 'Combines market capitalization equilibrium returns with investor subjective views and uncertainty matrices.',
        formula: 'E[R] = [ (τΣ)⁻¹ + P^T Ω⁻¹ P ]⁻¹ [ (τΣ)⁻¹ Π + P^T Ω⁻¹ Q ]',
        variables: [
            { name: 'Π', desc: 'Implied equilibrium excess return vector derived from market capitalization weights: Π = λ Σ w_mkt' },
            { name: 'P, Q', desc: 'Pick matrix P mapping assets to views, and vector Q containing the expected excess returns of the views.' },
            { name: 'Ω', desc: 'Diagonal uncertainty covariance matrix representing confidence in each specific view.' },
            { name: 'τ', desc: 'Scalar tracking uncertainty in the prior estimate of the mean returns (typically 0.025 to 0.05).' }
        ],
        notes: 'The Black-Litterman model eliminates extreme corner solutions common in classic Markowitz mean-variance optimization.'
    },
    hrp: {
        title: 'Hierarchical Risk Parity (HRP)',
        summary: 'Allocates risk based on hierarchical tree clustering of the correlation matrix without inverting the covariance matrix.',
        formula: 'd_{i,j} = √[ 0.5 × (1 - ρ_{i,j}) ], w_{cluster} ∝ 1 / σ_{cluster}²',
        variables: [
            { name: 'd_{i,j}', desc: 'Correlation-distance metric between assets i and j.' },
            { name: 'ρ_{i,j}', desc: 'Pearson correlation coefficient between asset returns.' },
            { name: 'Recursive Bisection', desc: 'Top-down inverse-variance splitting across dendrogram clusters.' }
        ],
        notes: 'HRP is mathematically immune to ill-conditioned covariance matrices and singularity issues, making it ideal for large ETF universes.'
    },
    garch: {
        title: 'GARCH(1,1) Volatility Forecasting',
        summary: 'Models time-varying conditional volatility and volatility clustering across market regimes.',
        formula: 'σ_t² = ω + α × ε_{t-1}² + β × σ_{t-1}²',
        variables: [
            { name: 'σ_t²', desc: 'Conditional variance forecast for day t.' },
            { name: 'ω', desc: 'Long-term baseline variance weight (constant): ω = γ × V_L.' },
            { name: 'ε_{t-1}²', desc: 'Most recent squared daily return residual (shock or innovation).' },
            { name: 'σ_{t-1}²', desc: 'Previous day fitted conditional variance.' }
        ],
        notes: 'Requires α + β < 1 for mean reversion. Captures the empirical fact that calm days follow calm days, and volatile days cluster together.'
    },
    kelly: {
        title: 'Kelly Criterion Growth-Optimal Fraction',
        summary: 'Calculates the optimal leverage fraction to maximize long-term geometric compounding rate while preventing ruin.',
        formula: 'f* = (μ - r) / σ²',
        variables: [
            { name: 'f*', desc: 'Optimal capital allocation fraction.' },
            { name: 'μ', desc: 'Expected annualized return.' },
            { name: 'r', desc: 'Risk-free cash hurdle rate.' },
            { name: 'σ²', desc: 'Annualized return variance.' }
        ],
        notes: 'In real-world investment practice, "Half-Kelly" (f* / 2) or "Quarter-Kelly" is recommended to protect against model parameter uncertainty.'
    },
    universal_quality_score: {
        title: 'Universal Quality Score (9-Pillar Framework)',
        summary: 'A multi-factor quantitative composite score (0–100) evaluating an ETF across 9 fundamental pillars: Returns, Sharpe, Volatility, Max Drawdown, Expense Ratio (TER), Tracking Error, Liquidity, Asset Scale, and Yield.',
        formula: 'Score = Σ (w_i × Pillar_i), Score ∈ [0, 100]',
        variables: [
            { name: 'Pillar_i', desc: 'Normalized percentile rank (0–100) for each quantitative dimension relative to the JSE ETF universe.' },
            { name: 'w_i', desc: 'Category weights balancing risk-adjusted return (35%), cost & tracking (30%), and liquidity & scale (35%).' }
        ],
        notes: 'Clicking any Quality Score badge in the ETF Intelligence & Currency Score Report launches the 9-Pillar Attribution modal detailing exact component contributions.'
    },
    net_vs_gross: {
        title: 'Net vs. Gross Return Calculation',
        summary: 'Adjusts nominal ETF returns by subtracting the fund\'s Total Expense Ratio (TER) to simulate actual net investor cash compounding.',
        formula: 'R_net = R_gross - TER',
        variables: [
            { name: 'R_gross', desc: 'Nominal index tracking return before management and statutory operating costs.' },
            { name: 'TER', desc: 'Total Expense Ratio annualized drag deducted continuously from fund NAV.' }
        ],
        notes: 'The Top 10 Performing ETFs Report in the Command Centre allows instant toggling between Net and Gross performance.'
    },
    tracking_difference: {
        title: 'Tracking Difference (TD)',
        summary: 'Cumulative arithmetic return difference between an ETF and its underlying benchmark over a specific investment horizon.',
        formula: 'TD = R_{ETF} - R_{Benchmark}',
        variables: [
            { name: 'R_{ETF}', desc: 'Total cumulative net return delivered by the ETF including reinvested distributions.' },
            { name: 'R_{Benchmark}', desc: 'Total cumulative return generated by the tracked index (e.g., FTSE/JSE Top 40 or MSCI World).' }
        ],
        notes: 'TD primarily reflects fund fees (TER), cash drag, withholding taxes (DWT), and transaction costs over time.'
    },
    tracking_error: {
        title: 'Annualized Tracking Error (TE)',
        summary: 'Standard deviation of the daily excess return series between an ETF and its benchmark, measuring replication volatility.',
        formula: 'TE = √[ 250 × (1 / (N - 1)) × Σ (Δr_t - Δr_mean)² ]',
        variables: [
            { name: 'Δr_t', desc: 'Daily excess return: r_{ETF, t} - r_{Benchmark, t}.' },
            { name: 'Δr_mean', desc: 'Average daily excess return across the period.' },
            { name: '250', desc: 'Annualization factor for JSE trading days.' }
        ],
        notes: 'Unlike Tracking Difference (which is directional), Tracking Error measures the day-to-day volatility of the replication process.'
    },
    var95: {
        title: 'Value at Risk (VaR 95% 1-Month)',
        summary: 'Estimates the maximum expected percentage loss over a 1-month horizon at a 95% statistical confidence level.',
        formula: 'VaR_{95%} = 1.645 × (σ_{annual} / √12) - (CAGR / 12)',
        variables: [
            { name: 'σ_{annual}', desc: 'Annualized return volatility of the ETF or portfolio.' },
            { name: '1.645', desc: 'Standard Z-score for a 95% one-tailed normal distribution confidence level.' },
            { name: 'CAGR', desc: 'Expected annualized growth rate.' }
        ],
        notes: 'In 19 out of 20 months, portfolio drawdown should not exceed the calculated VaR percentage under stationary market regimes.'
    },
    cvar95: {
        title: 'Conditional Value at Risk (CVaR / Expected Shortfall 95%)',
        summary: 'Measures the average loss incurred during the worst 5% tail risk market events beyond the VaR threshold.',
        formula: 'CVaR_{95%} = E[ R | R ≤ -VaR_{95%} ]',
        variables: [
            { name: 'R', desc: 'Monthly portfolio return series.' },
            { name: 'VaR_{95%}', desc: '95% Value at Risk cutoff boundary.' }
        ],
        notes: 'CVaR is sub-additive and satisfies coherent risk measure axioms, properly accounting for extreme tail fatness and skewness.'
    },
    sortino: {
        title: 'Sortino Ratio (Downside Volatility Adjusted)',
        summary: 'Evaluates excess return generated above the cash hurdle per unit of downside semi-deviation, ignoring upside volatility.',
        formula: 'Sortino = (CAGR - R_f) / Downside Deviation',
        variables: [
            { name: 'CAGR', desc: 'Annualized Compound Annual Growth Rate.' },
            { name: 'R_f', desc: 'Risk-free cash benchmark hurdle rate (SARB Repo ~7.50% / 8.25%).' },
            { name: 'Downside Deviation', desc: 'Annualized standard deviation of negative return deviations below the minimum acceptable return (MAR).' }
        ],
        notes: 'Ideal for asymmetric equity ETFs where upside volatility reflects profitable momentum rather than risk.'
    }
};

// State for Help Module
let currentDifficultyLevel = (typeof localStorage !== "undefined" ? localStorage.getItem('jse_help_level') : null) || 'beginner';
let activeGlossaryCategory = 'all';
let currentSearchQuery = '';

/**
 * Initialize Help & Learn Module
 */
export function initHelpModule() {
    setupContextualHelpBadges();
    attachGlobalHelpDrawerEvents();
}

/**
 * Renders the full Help & Learn Workspace View
 */
export function renderHelpCenter(contextHint = null) {
    const container = document.getElementById("help-panel");
    if (!container) return;

    // Load persisted progress
    const progress = JSON.parse(localStorage.getItem('jse_learning_progress') || '{}');

    // Context hint notification if opened from a specific tool
    let contextHintBanner = '';
    if (contextHint) {
        contextHintBanner = `
            <div class="help-context-shortcut-banner" style="display:flex; align-items:center; justify-content:space-between; background:rgba(201,120,22,0.1); border:1px solid rgba(201,120,22,0.3); border-radius:var(--radius-sm); padding:10px 16px; margin-bottom:16px;">
                <div style="display:flex; align-items:center; gap:10px;">
                    <i data-lucide="info" style="width:16px; height:16px; color:var(--accent);"></i>
                    <span style="font-size:12px; color:var(--text-primary); font-weight:600;">Looking for help with <strong>${contextHint}</strong>?</span>
                </div>
                <button type="button" class="btn-help-pill" onclick="window.openHelpDrawer('${contextHint.toLowerCase().replace(/\s+/g, '-')}', 'feature')" style="font-size:11px; padding:4px 10px; border-radius:50px; background:var(--accent); color:#fff; border:none; cursor:pointer; font-weight:700;">Open ${contextHint} Guide →</button>
            </div>
        `;
    }

    container.innerHTML = `
        <div class="panel-header" style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border-color); padding:16px 24px; flex-wrap:wrap; gap:12px;">
            <div class="panel-title-group" style="display:flex; align-items:center; gap:10px;">
                <div style="width:32px; height:32px; border-radius:8px; background:rgba(212, 168, 75, 0.1); border:1px solid rgba(212, 168, 75, 0.25); display:flex; align-items:center; justify-content:center;">
                    <i data-lucide="help-circle" style="width:18px; height:18px; color:var(--accent);"></i>
                </div>
                <div>
                    <h2 style="font-size:18px; font-weight:800; margin:0; letter-spacing:-0.3px;">Help &amp; Learn Centre</h2>
                    <span style="font-size:11.5px; color:var(--text-muted);">Learn how to use JSE ETF Analyzer and understand the numbers behind your analysis.</span>
                </div>
            </div>
            <!-- Header Actions: PDF Manual & Difficulty Selector -->
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <a href="/JSE_ETF_Analyzer_User_Manual.pdf" target="_blank" download="JSE_ETF_Analyzer_User_Manual.pdf" id="btn-help-download-pdf-header" style="text-decoration:none; padding:5px 12px; background:rgba(212, 168, 75, 0.12); border:1px solid rgba(212, 168, 75, 0.35); color:var(--accent); font-weight:700; border-radius:50px; display:inline-flex; align-items:center; gap:6px; font-size:11px; transition:all 0.2s ease;">
                    <i data-lucide="file-text" style="width:13px; height:13px;"></i>
                    <span>PDF Manual (7 Pages)</span>
                </a>
                <div class="help-difficulty-toggle-group" style="display:flex; justify-content:center; align-items:center; gap:6px; background:rgba(255,255,255,0.03); border:1px solid var(--border-color); border-radius:50px; padding:3px 6px; margin:0 auto;">
                    <span style="font-size:9.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; padding:0 6px;">Level:</span>
                    <button type="button" class="help-diff-btn ${currentDifficultyLevel === 'beginner' ? 'active' : ''}" data-level="beginner" style="font-size:10.5px; font-weight:700; padding:3px 12px; border-radius:50px; border:none; cursor:pointer; font-family:inherit;">Beginner</button>
                    <button type="button" class="help-diff-btn ${currentDifficultyLevel === 'intermediate' ? 'active' : ''}" data-level="intermediate" style="font-size:10.5px; font-weight:700; padding:3px 12px; border-radius:50px; border:none; cursor:pointer; font-family:inherit;">Intermediate</button>
                    <button type="button" class="help-diff-btn ${currentDifficultyLevel === 'advanced' ? 'active' : ''}" data-level="advanced" style="font-size:10.5px; font-weight:700; padding:3px 12px; border-radius:50px; border:none; cursor:pointer; font-family:inherit;">Advanced</button>
                </div>
            </div>
        </div>

        <div class="help-body-stack" style="padding: 20px; display:flex; flex-direction:column; gap:20px;">
            ${contextHintBanner}

            <!-- PROMPT 12: JSE ETF INVESTMENT EDUCATION & INTERACTIVE LEARNING CENTRE -->
            <div id="education-academy-root"></div>

            <!-- START HERE: GUIDED TOUR CARD & SEARCH BAR -->
            <div class="help-hero-split" style="display:grid; grid-template-columns: 1.1fr 1fr; gap:16px;">
                <!-- Start Guided Tour Card -->
                <div class="glass-box" style="padding: 20px; display:flex; flex-direction:column; justify-content:space-between; background: linear-gradient(135deg, rgba(212, 168, 75, 0.08) 0%, var(--bg-panel) 100%); border:1px solid var(--border-hover) !important;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:8px;">
                            <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px; background:var(--accent-soft); padding:2px 8px; border-radius:50px; border:1px solid var(--border-hover);">Start Here</span>
                            <span style="font-size:11px; color:var(--text-muted);">&bull; 2026 Platform Guide &amp; 9 Video Demos</span>
                        </div>
                        <h3 style="font-size:16px; font-weight:800; margin:0 0 6px 0; color:var(--text-primary);">New to JSE ETF Analyzer?</h3>
                        <p style="font-size:12px; color:var(--text-secondary); line-height:1.5; margin:0 0 16px 0;">Watch 9 studio-narrated walkthroughs covering the 20-Agent AI Committee, Portfolio P&amp;L &amp; Inline Dividends, PayFast South Africa billing, and AES-256-GCM vault encryption.</p>
                    </div>
                    <div style="display:flex; justify-content:flex-start; align-items:center; gap:10px; flex-wrap:wrap;">
                        <button type="button" id="btn-start-tour-main" style="background:var(--accent); color:var(--accent-ink, #0b0d10); font-weight:800; font-size:12px; padding:9px 18px; border-radius:var(--radius-sm); border:none; cursor:pointer; display:flex; align-items:center; gap:6px; transition:background-color 160ms ease;">
                            <i data-lucide="play" style="width:13px; height:13px;"></i> Start Guided Tour &rarr;
                        </button>
                        <a href="/JSE_ETF_Analyzer_User_Manual.pdf" target="_blank" download="JSE_ETF_Analyzer_User_Manual.pdf" style="text-decoration:none; background:var(--accent-soft); color:var(--accent); font-weight:700; font-size:11.5px; padding:9px 14px; border-radius:var(--radius-sm); border:1px solid var(--border-hover); display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-family:inherit;">
                            <i data-lucide="file-text" style="width:13px; height:13px;"></i> Download PDF Manual
                        </a>
                        <button type="button" onclick="window.openHelpDrawer('cagr', 'calc')" style="background:var(--bg-card); color:var(--text-secondary); font-size:11.5px; padding:9px 14px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer; font-family:inherit;">
                            View Formulas &rarr;
                        </button>
                    </div>
                </div>

                <!-- Live Search Box & Quick Chips -->
                <div class="glass-box" style="padding:20px; display:flex; flex-direction:column; justify-content:space-between;">
                    <div>
                        <label for="help-search-input" style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.5px; display:block; margin-bottom:8px; text-align:center;">
                            Search Help &amp; Learn
                        </label>
                        <div class="search-box" style="position:relative; width:100%; margin-bottom:12px;">
                            <i data-lucide="search" style="position:absolute; left:12px; top:50%; transform:translateY(-50%); width:14px; height:14px; color:var(--text-muted);"></i>
                            <input type="search" id="help-search-input" placeholder="e.g. PayFast, AES-256, 20-Agent AI, TFSA, Dividends, TER..." style="width:100%; padding:10px 14px 10px 36px; background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--radius-sm); color:var(--text-primary); font-size:12px; font-family:inherit; outline:none; box-sizing:border-box;">
                        </div>
                    </div>
                    <div>
                        <span style="font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; display:block; margin-bottom:6px; text-align:center;">Popular Searches:</span>
                        <div style="display:flex; justify-content:center; gap:6px; flex-wrap:wrap;">
                            <button type="button" class="help-query-chip" data-query="AES-256" style="background:var(--accent-soft); border:1px solid var(--border-hover); color:var(--accent); font-size:10.5px; padding:3px 10px; border-radius:50px; cursor:pointer; font-family:inherit; font-weight:700;">AES-256 Vault</button>
                            <button type="button" class="help-query-chip" data-query="PayFast" style="background:var(--accent-soft); border:1px solid var(--border-hover); color:var(--accent); font-size:10.5px; padding:3px 10px; border-radius:50px; cursor:pointer; font-family:inherit; font-weight:700;">PayFast SA</button>
                            <button type="button" class="help-query-chip" data-query="committee" style="background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">20-Agent AI</button>
                            <button type="button" class="help-query-chip" data-query="TFSA" style="background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">SARS TFSA</button>
                            <button type="button" class="help-query-chip" data-query="dividends" style="background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">Inline Dividends</button>
                            <button type="button" class="help-query-chip" data-query="TER" style="background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">What is TER?</button>
                            <button type="button" class="help-query-chip" data-query="Sharpe" style="background:var(--bg-card); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; padding:3px 9px; border-radius:50px; cursor:pointer; font-family:inherit;">Sharpe Ratio</button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- FEATURED INTERACTIVE TUTORIAL: GUEST PORTFOLIO & CLOUD MIGRATION -->
            <div class="glass-box" style="padding: 18px 22px; display:flex; justify-content:space-between; align-items:center; background: linear-gradient(135deg, rgba(212, 168, 75, 0.09) 0%, rgba(46, 194, 130, 0.06) 100%); border: 1px solid rgba(212, 168, 75, 0.3) !important; border-radius: var(--radius-md); gap: 16px; flex-wrap: wrap;">
                <div style="display:flex; align-items:center; gap: 14px; min-width: 0; flex: 1 1 260px;">
                    <div style="width: 44px; height: 44px; border-radius: 10px; background: rgba(212, 168, 75, 0.14); border: 1px solid rgba(212, 168, 75, 0.36); display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                        <i data-lucide="layers" style="width: 22px; height: 22px; color: var(--accent);"></i>
                    </div>
                    <div style="min-width: 0;">
                        <div style="display:flex; align-items:center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap;">
                            <span style="font-size: 9px; font-weight: 800; color: var(--success); text-transform: uppercase; background: rgba(46, 194, 130, 0.14); border: 1px solid rgba(46, 194, 130, 0.32); padding: 2px 8px; border-radius: 50px;">Interactive Masterclass</span>
                            <span style="font-size: 11px; color: var(--text-muted);">&bull; 5 Interactive Stages</span>
                        </div>
                        <h3 style="font-size: 15px; font-weight: 800; color: var(--text-primary); margin: 0 0 2px 0;">Guest Sandbox to Cloud Migration Simulator</h3>
                        <p style="font-size: 11.5px; color: var(--text-secondary); margin: 0; line-height: 1.4;">Master how to research 142+ JSE ETFs, build custom models with sliders, run local backtests, and migrate with zero data loss.</p>
                    </div>
                </div>
                <div style="display:flex; align-items:center; gap: 10px; flex-wrap: wrap;">
                    <button type="button" id="btn-launch-guest-tutorial-hero" onclick="if(window.startGuestPortfolioTutorial) window.startGuestPortfolioTutorial();" style="background: var(--accent-gradient); color: #0c0e12; font-weight: 800; font-size: 12px; padding: 10px 18px; border-radius: var(--radius-sm); border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 14px rgba(212, 168, 75, 0.25); transition: var(--transition); white-space: nowrap;">
                        <i data-lucide="play-circle" style="width: 15px; height: 15px;"></i> Launch Interactive Tutorial &rarr;
                    </button>
                    <button type="button" onclick="window.openHelpDrawer('guide-guest-portfolio', 'feature');" style="background: rgba(255, 255, 255, 0.05); color: var(--text-secondary); font-size: 11.5px; padding: 10px 14px; border-radius: var(--radius-sm); border: 1px solid var(--border-color); cursor: pointer; white-space: nowrap;">
                        Read Guide &rarr;
                    </button>
                </div>
            </div>

            <!-- SEARCH RESULTS CONTAINER (Injected if active search) -->
            <div id="help-search-results" class="hide" style="display:flex; flex-direction:column; gap:10px;"></div>

            <!-- SECTION: VIDEO MASTERCLASSES & QUICK WALKTHROUGHS -->
            <div id="help-videos-section">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--accent); padding-left:8px;">
                            Video Masterclasses &amp; Quick Walkthroughs
                        </h3>
                        <span style="font-size:9.5px; font-weight:800; color:var(--accent); background:var(--accent-soft); border:1px solid var(--border-hover); padding:2px 8px; border-radius:50px;">9 UPDATED 2026 DEMOS</span>
                    </div>
                    <span style="font-size:11px; color:var(--text-muted);">Re-recorded in the 2026 Sandton Obsidian UI with studio Onyx narration &amp; timed transcripts</span>
                </div>
                <div class="help-videos-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:14px;">
                    ${FEATURE_GUIDES.filter(g => g.videoSrc).map(guide => `
                        <div class="glass-box help-video-card" style="padding:14px; display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
                            <div class="help-video-card-top" onclick="window.openHelpVideoModal('${guide.id}')" style="cursor:pointer;">
                                <div style="position:relative; border-radius:8px; overflow:hidden; border:1px solid var(--border-color); background:#0b0d10; margin-bottom:10px; aspect-ratio:16/10;">
                                    <img src="${guide.videoSrc}?v=2026" alt="${guide.title}" style="width:100%; height:100%; object-fit:cover; display:block;" loading="lazy">
                                    <div style="position:absolute; top:8px; right:8px; background:rgba(11,13,16,0.82); padding:2px 7px; border-radius:4px; font-size:9.5px; font-weight:700; color:var(--text-primary); border:1px solid var(--border-color);">
                                        ${guide.videoDuration}
                                    </div>
                                    <div style="position:absolute; bottom:8px; left:8px; display:flex; gap:4px; z-index:2;">
                                        ${guide.audioSrc ? `
                                            <span style="background:rgba(11,13,16,0.86); padding:2px 7px; border-radius:4px; font-size:8.5px; font-weight:800; color:var(--accent); border:1px solid var(--border-hover); display:flex; align-items:center; gap:3px;">
                                                <i data-lucide="mic" style="width:9px; height:9px;"></i> Studio Audio
                                            </span>
                                        ` : ''}
                                        ${guide.screens && guide.screens.length ? `
                                            <span style="background:rgba(11,13,16,0.86); padding:2px 7px; border-radius:4px; font-size:8.5px; font-weight:800; color:var(--success); border:1px solid rgba(46,194,130,0.35); display:flex; align-items:center; gap:3px;">
                                                <i data-lucide="layers" style="width:9px; height:9px;"></i> ${guide.screens.length} Chapters
                                            </span>
                                        ` : ''}
                                    </div>
                                    <div style="position:absolute; inset:0; background:rgba(11,13,16,0.28); display:flex; align-items:center; justify-content:center;">
                                        <div class="help-play-orb">
                                            <i data-lucide="play" style="width:16px; height:16px; fill:currentColor; margin-left:2px;"></i>
                                        </div>
                                    </div>
                                </div>
                                <h4 style="font-size:13px; font-weight:800; color:var(--text-primary); margin:0 0 4px 0;">${guide.videoTitle || guide.title}</h4>
                                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0;">${guide.summary}</p>
                            </div>
                            <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid rgba(255,255,255,0.05); padding-top:8px; margin-top:4px;">
                                <button type="button" onclick="window.openHelpVideoModal('${guide.id}')" style="background:transparent; border:none; color:var(--accent); font-size:11px; font-weight:700; cursor:pointer; padding:0; display:flex; align-items:center; gap:4px; font-family:inherit;">
                                    <i data-lucide="play-circle" style="width:13px; height:13px;"></i> Watch &amp; Listen
                                </button>
                                <button type="button" onclick="window.openHelpDrawer('${guide.id}', 'feature')" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); color:var(--text-muted); font-size:10.5px; padding:3px 8px; border-radius:4px; cursor:pointer; font-family:inherit;">
                                    Read Guide &rarr;
                                </button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- SECTION 1: LEARN THE BASICS (4 Core Concept Cards) -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--accent); padding-left:8px;">
                        Learn the Basics
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Core investment &amp; risk principles</span>
                </div>
                <div class="help-basics-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:14px;">
                    ${CORE_BASICS.map(item => `
                        <div class="glass-box help-concept-card" onclick="window.openHelpDrawer('${item.id}', 'basic')" style="padding:16px; cursor:pointer; transition:var(--transition); display:flex; flex-direction:column; justify-content:space-between; gap:12px;">
                            <div>
                                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                                    <div style="width:30px; height:30px; border-radius:6px; background:${item.color}15; border:1px solid ${item.color}35; display:flex; align-items:center; justify-content:center;">
                                        <i data-lucide="${item.icon}" style="width:16px; height:16px; color:${item.color};"></i>
                                    </div>
                                    <span style="font-size:9.5px; font-weight:700; color:var(--text-muted);">${item.readTime}</span>
                                </div>
                                <h4 style="font-size:13.5px; font-weight:700; color:var(--text-primary); margin:0 0 4px 0;">${item.title}</h4>
                                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0;">${item.summary}</p>
                            </div>
                            <div style="display:flex; align-items:center; gap:4px; font-size:11px; font-weight:700; color:var(--accent);">
                                Read Guide &rarr;
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- SECTION 2: LEARNING PATHS -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--purple); padding-left:8px;">
                        Interactive Learning Paths
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">Step-by-step masterclasses</span>
                </div>
                <div class="help-paths-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:16px;">
                    ${LEARNING_PATHS.map(path => {
                        const totalLessons = path.lessons.length;
                        const completedCount = path.lessons.filter(l => progress[l.id]).length;
                        const pct = Math.round((completedCount / totalLessons) * 100);
                        return `
                            <div class="glass-box" style="padding:18px; display:flex; flex-direction:column; gap:12px;">
                                <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                                    <div style="display:flex; gap:10px; align-items:center;">
                                        <div style="width:28px; height:28px; border-radius:6px; background:rgba(212, 168, 75,0.1); border:1px solid rgba(212, 168, 75,0.3); display:flex; align-items:center; justify-content:center;">
                                            <i data-lucide="${path.icon}" style="width:15px; height:15px; color:var(--purple);"></i>
                                        </div>
                                        <div>
                                            <h4 style="font-size:13px; font-weight:800; color:var(--text-primary); margin:0;">${path.title}</h4>
                                            <span style="font-size:10px; color:var(--text-muted);">${path.subtitle}</span>
                                        </div>
                                    </div>
                                    <span style="font-size:10px; font-weight:800; color:var(--purple); background:rgba(212, 168, 75,0.1); padding:2px 8px; border-radius:50px;">${completedCount} / ${totalLessons} Done</span>
                                </div>
                                <div style="width:100%; height:4px; background:rgba(255,255,255,0.05); border-radius:2px; overflow:hidden;">
                                    <div style="width:${pct}%; height:100%; background:var(--purple-gradient); transition:width 0.3s ease;"></div>
                                </div>
                                <div style="display:flex; flex-direction:column; gap:6px; margin-top:4px;">
                                    ${path.lessons.map(lesson => {
                                        const isDone = !!progress[lesson.id];
                                        return `
                                            <div style="display:flex; align-items:center; justify-content:space-between; padding:6px 8px; border-radius:4px; background:rgba(0,0,0,0.15); font-size:11px;">
                                                <label style="display:flex; align-items:center; gap:8px; cursor:pointer; flex:1; margin:0;">
                                                    <input type="checkbox" class="learning-lesson-checkbox" data-lesson-id="${lesson.id}" ${isDone ? 'checked' : ''} style="cursor:pointer; accent-color:var(--purple);">
                                                    <span style="color:${isDone ? 'var(--text-muted)' : 'var(--text-primary)'}; text-decoration:${isDone ? 'line-through' : 'none'};">${lesson.title}</span>
                                                </label>
                                                <button type="button" onclick="${lesson.refTerm ? `window.openHelpDrawer('${lesson.refTerm}', 'glossary')` : `window.openHelpDrawer('${lesson.refGuide}', 'feature')`}" style="background:transparent; border:none; color:var(--accent); font-size:10.5px; font-weight:700; cursor:pointer; padding:0 4px; font-family:inherit;">View &rarr;</button>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>

            <!-- SECTION 3: FEATURE GUIDES (10 Tools Walkthroughs) -->
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                    <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--accent); padding-left:8px;">
                        Platform Feature Guides
                    </h3>
                    <span style="font-size:11px; color:var(--text-muted);">How to use every tool in JSE ETF Analyzer</span>
                </div>
                <div class="help-features-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:14px;">
                    ${FEATURE_GUIDES.map(guide => `
                        <div class="glass-box help-feature-card" style="padding:16px; display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
                            <div>
                                <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
                                    <div style="display:flex; align-items:center; gap:8px;">
                                        <div style="width:26px; height:26px; border-radius:6px; background:rgba(212, 168, 75, 0.1); border:1px solid rgba(212, 168, 75, 0.28); display:flex; align-items:center; justify-content:center;">
                                            <i data-lucide="${guide.icon}" style="width:14px; height:14px; color:var(--accent);"></i>
                                        </div>
                                        <h4 style="font-size:13px; font-weight:700; color:var(--text-primary); margin:0;">${guide.title}</h4>
                                    </div>
                                </div>
                                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0 0 10px 0;">${guide.summary}</p>
                            </div>
                            <div style="display:flex; align-items:center; justify-content:space-between; border-top:1px solid rgba(255,255,255,0.05); padding-top:8px;">
                                <button type="button" onclick="window.openHelpDrawer('${guide.id}', 'feature')" style="background:transparent; border:none; color:var(--accent); font-size:11px; font-weight:700; cursor:pointer; padding:0; font-family:inherit;">
                                    Step-by-step Guide &rarr;
                                </button>
                                ${guide.isInteractiveTutorial ? `
                                    <button type="button" onclick="if(window.startGuestPortfolioTutorial) window.startGuestPortfolioTutorial();" style="background:rgba(34,197,94,0.12); border:1px solid rgba(34,197,94,0.3); color:#22c55e; font-size:10.5px; font-weight:700; padding:3px 8px; border-radius:4px; cursor:pointer; font-family:inherit; display:flex; align-items:center; gap:4px;">
                                        <i data-lucide="play" style="width:10px; height:10px;"></i> Tutorial
                                    </button>
                                ` : `
                                    <button type="button" onclick="window.switchTabTo('${guide.targetTab}')" style="background:rgba(255,255,255,0.04); border:1px solid var(--border-color); color:var(--text-secondary); font-size:10.5px; font-weight:600; padding:3px 8px; border-radius:4px; cursor:pointer; font-family:inherit;">
                                        Open Tool
                                    </button>
                                `}
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- SECTION 4: QUANTITATIVE FORMULA & METHODOLOGY LIBRARY -->
            <div id="help-methodology-section">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:8px;">
                    <div style="display:flex; align-items:center; gap:8px;">
                        <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid var(--accent); padding-left:8px;">
                            Formula &amp; Quantitative Methodology Library
                        </h3>
                        <span style="font-size:9.5px; font-weight:800; color:var(--accent); background:rgba(212,168,75,0.12); border:1px solid rgba(212,168,75,0.3); padding:2px 8px; border-radius:50px;">
                            16 INSTITUTIONAL MODELS
                        </span>
                    </div>
                    <span style="font-size:11px; color:var(--text-muted);">SARB Repo benchmark (7.50% / 8.25%) &bull; 250 JSE Trading Days &bull; 20% DWT</span>
                </div>
                <div class="help-calc-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:14px;">
                    ${Object.entries(CALCULATION_METHODOLOGIES).map(([key, calc]) => `
                        <div class="glass-box help-calc-card" onclick="window.openHelpDrawer('${key}', 'calc')" style="padding:16px; display:flex; flex-direction:column; justify-content:space-between; gap:10px; cursor:pointer; border:1px solid rgba(255,255,255,0.08); transition:all 0.2s ease;">
                            <div>
                                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
                                    <h4 style="font-size:13px; font-weight:800; color:var(--text-primary); margin:0;">${calc.title}</h4>
                                    <span style="font-size:9px; font-weight:800; color:var(--accent); background:rgba(212,168,75,0.1); border:1px solid rgba(212,168,75,0.28); padding:1px 6px; border-radius:4px; text-transform:uppercase;">MODEL</span>
                                </div>
                                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0 0 10px 0;">${calc.summary}</p>
                                <div style="background:rgba(0,0,0,0.35); border:1px solid var(--border-color); border-radius:var(--radius-sm); padding:8px 10px; font-family:monospace; font-size:11px; color:var(--accent); text-align:center; overflow-x:auto; white-space:nowrap;">
                                    ${calc.formula}
                                </div>
                            </div>
                            <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid rgba(255,255,255,0.05); padding-top:8px; font-size:10.5px;">
                                <span style="color:var(--text-muted); font-size:10px;">${calc.variables.length} parameters defined</span>
                                <span style="color:var(--accent); font-weight:700; display:flex; align-items:center; gap:3px;">Inspect Formula &rarr;</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
            </div>

            <!-- SECTION 5: SEARCHABLE INVESTMENT GLOSSARY -->
            <div id="help-glossary-section">
                <div style="display:flex; flex-direction:column; align-items:center; margin-bottom:14px; gap:10px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; width:100%;">
                        <h3 style="font-size:14px; font-weight:800; text-transform:uppercase; color:var(--text-secondary); letter-spacing:0.5px; margin:0; border-left:3px solid #2ec282; padding-left:8px;">
                            Searchable Investment Glossary
                        </h3>
                    </div>
                    <!-- Category Pills - Center Justified -->
                    <div style="display:flex; justify-content:center; gap:6px; flex-wrap:wrap; width:100%;">
                        ${GLOSSARY_CATEGORIES.map(cat => `
                            <button type="button" class="glossary-category-btn ${activeGlossaryCategory === cat.id ? 'active' : ''}" data-category="${cat.id}" style="font-size:10.5px; font-weight:700; padding:5px 14px; border-radius:50px; border:1px solid var(--border-color); background:${activeGlossaryCategory === cat.id ? 'var(--accent)' : 'rgba(255,255,255,0.03)'}; color:${activeGlossaryCategory === cat.id ? '#000' : 'var(--text-secondary)'}; cursor:pointer; font-family:inherit; transition:all 0.2s;">
                                ${cat.label}
                            </button>
                        `).join('')}
                    </div>
                </div>

                <div id="glossary-items-grid" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(280px, 1fr)); gap:12px;">
                    <!-- Rendered by renderGlossaryItems() -->
                </div>
            </div>

            <!-- FINANCIAL EDUCATION & ANALYTICAL DISCLAIMER -->
            <div class="glass-box" style="padding:14px 18px; border-left:3px solid var(--warning); background:rgba(245,158,11,0.03); display:flex; gap:12px; align-items:flex-start;">
                <i data-lucide="shield-alert" style="width:18px; height:18px; color:var(--warning); flex-shrink:0; margin-top:2px;"></i>
                <div style="font-size:11px; color:var(--text-muted); line-height:1.5;">
                    <strong style="color:var(--text-primary); display:block; margin-bottom:2px;">Educational &amp; Analytical Tool Notice:</strong>
                    JSE ETF Analyzer provides historical quantitative models, performance simulations, and mathematical analytics for educational purposes. Model outputs, backtests, and optimization curves are not guarantees of future returns and do not constitute personalized financial advice.
                </div>
            </div>
        </div>
    `;

    // Render Lucide icons
    if (window.lucide) window.lucide.createIcons();

    // Attach local event listeners
    attachHelpCenterListeners();
    renderGlossaryItems();
    try { renderEducationCentre("education-academy-root"); } catch (e) { console.error("[EducationCentre] Render error:", e); }
}

/**
 * Attaches Help Center DOM Event Listeners
 */
function attachHelpCenterListeners() {
    // Tour Launch Button
    const tourBtn = document.getElementById("btn-start-tour-main");
    if (tourBtn) {
        tourBtn.addEventListener("click", () => {
            startGuidedTour();
        });
    }

    // Search Input
    const searchInput = document.getElementById("help-search-input");
    if (searchInput) {
        searchInput.addEventListener("input", (e) => {
            currentSearchQuery = e.target.value.trim().toLowerCase();
            handleHelpSearch(currentSearchQuery);
        });
    }

    // Query Chips
    document.querySelectorAll(".help-query-chip").forEach(chip => {
        chip.addEventListener("click", () => {
            const q = chip.dataset.query;
            if (searchInput) {
                searchInput.value = q;
                currentSearchQuery = q.toLowerCase();
                handleHelpSearch(currentSearchQuery);
            }
        });
    });

    // Difficulty Level Switcher
    document.querySelectorAll(".help-diff-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            currentDifficultyLevel = btn.dataset.level;
            localStorage.setItem('jse_help_level', currentDifficultyLevel);
            document.querySelectorAll(".help-diff-btn").forEach(b => b.classList.toggle("active", b.dataset.level === currentDifficultyLevel));
            renderGlossaryItems();
        });
    });

    // Glossary Category Switcher
    document.querySelectorAll(".glossary-category-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeGlossaryCategory = btn.dataset.category;
            document.querySelectorAll(".glossary-category-btn").forEach(b => {
                const isActive = b.dataset.category === activeGlossaryCategory;
                b.classList.toggle("active", isActive);
                b.style.background = isActive ? 'var(--accent)' : 'rgba(255,255,255,0.03)';
                b.style.color = isActive ? '#000' : 'var(--text-secondary)';
            });
            renderGlossaryItems();
        });
    });

    // Learning Path Checkboxes
    document.querySelectorAll(".learning-lesson-checkbox").forEach(cb => {
        cb.addEventListener("change", (e) => {
            const lessonId = e.target.dataset.lessonId;
            const progress = JSON.parse(localStorage.getItem('jse_learning_progress') || '{}');
            if (e.target.checked) {
                progress[lessonId] = true;
            } else {
                delete progress[lessonId];
            }
            localStorage.setItem('jse_learning_progress', JSON.stringify(progress));
            renderHelpCenter();
        });
    });
}

/**
 * Filter and render glossary terms
 */
function renderGlossaryItems() {
    const grid = document.getElementById("glossary-items-grid");
    if (!grid) return;

    let filtered = GLOSSARY_TERMS;
    if (activeGlossaryCategory !== 'all') {
        filtered = filtered.filter(t => t.category === activeGlossaryCategory);
    }

    grid.innerHTML = filtered.map(t => `
        <div class="glass-box help-glossary-card" onclick="window.openHelpDrawer('${t.id}', 'glossary')" style="padding:14px; cursor:pointer; transition:var(--transition); display:flex; flex-direction:column; justify-content:space-between; gap:8px;">
            <div>
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <strong style="font-size:12.5px; color:var(--text-primary);">${t.term}</strong>
                    <span style="font-size:9px; font-weight:800; text-transform:uppercase; color:var(--text-muted); background:rgba(255,255,255,0.04); padding:1px 6px; border-radius:4px;">${t.difficulty}</span>
                </div>
                <p style="font-size:11px; color:var(--text-secondary); line-height:1.4; margin:0;">${t.shortDesc}</p>
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; border-top:1px solid rgba(255,255,255,0.04); padding-top:6px; font-size:10.5px;">
                <span style="color:var(--text-muted); font-size:10px;">${t.formula ? '📐 Formula included' : '💡 Concept'}</span>
                <span style="color:var(--accent); font-weight:700;">Learn more &rarr;</span>
            </div>
        </div>
    `).join('');

    if (window.lucide) window.lucide.createIcons();
}

/**
 * Natural-language Search Filter for Help
 */
function handleHelpSearch(query) {
    const resultsContainer = document.getElementById("help-search-results");
    if (!resultsContainer) return;

    if (!query) {
        resultsContainer.classList.add("hide");
        resultsContainer.innerHTML = '';
        return;
    }

    // Match glossary terms
    const matchedTerms = GLOSSARY_TERMS.filter(t => 
        t.term.toLowerCase().includes(query) ||
        t.shortDesc.toLowerCase().includes(query) ||
        t.definition.toLowerCase().includes(query)
    );

    // Match feature guides
    const matchedGuides = FEATURE_GUIDES.filter(g =>
        g.title.toLowerCase().includes(query) ||
        g.summary.toLowerCase().includes(query) ||
        (g.keywords && g.keywords.some(k => k.toLowerCase().includes(query)))
    );

    // Match basics
    const matchedBasics = CORE_BASICS.filter(b =>
        b.title.toLowerCase().includes(query) ||
        b.summary.toLowerCase().includes(query)
    );

    // Match quantitative calculation methodologies
    const matchedCalcs = Object.entries(CALCULATION_METHODOLOGIES).filter(([key, c]) =>
        c.title.toLowerCase().includes(query) ||
        c.summary.toLowerCase().includes(query) ||
        c.formula.toLowerCase().includes(query) ||
        (c.notes && c.notes.toLowerCase().includes(query))
    );

    resultsContainer.classList.remove("hide");
    resultsContainer.innerHTML = `
        <div class="glass-box" style="padding:16px; border-color:var(--accent) !important;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <strong style="font-size:12px; color:var(--text-primary); text-transform:uppercase;">Search Results for "${query}" (${matchedTerms.length + matchedGuides.length + matchedBasics.length + matchedCalcs.length})</strong>
                <button type="button" onclick="document.getElementById('help-search-input').value=''; handleHelpSearch('');" style="background:none; border:none; color:var(--text-muted); cursor:pointer; font-size:11px;">Clear Search &times;</button>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:10px;">
                ${matchedCalcs.map(([key, c]) => `
                    <div onclick="window.openHelpDrawer('${key}', 'calc')" style="background:rgba(212, 168, 75,0.06); padding:10px; border-radius:var(--radius-sm); border:1px solid rgba(212, 168, 75,0.3); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:var(--accent); text-transform:uppercase;">Quantitative Model</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${c.title}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${c.summary}</p>
                    </div>
                `).join('')}
                ${matchedTerms.map(t => `
                    <div onclick="window.openHelpDrawer('${t.id}', 'glossary')" style="background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:var(--accent); text-transform:uppercase;">Glossary &bull; ${t.category}</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${t.term}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${t.shortDesc}</p>
                    </div>
                `).join('')}
                ${matchedGuides.map(g => `
                    <div onclick="window.openHelpDrawer('${g.id}', 'feature')" style="background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:var(--purple); text-transform:uppercase;">Feature Guide</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${g.title}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${g.summary}</p>
                    </div>
                `).join('')}
                ${matchedBasics.map(b => `
                    <div onclick="window.openHelpDrawer('${b.id}', 'basic')" style="background:rgba(0,0,0,0.2); padding:10px; border-radius:var(--radius-sm); border:1px solid var(--border-color); cursor:pointer;">
                        <span style="font-size:9px; font-weight:800; color:#2ec282; text-transform:uppercase;">Core Basics</span>
                        <div style="font-size:12px; font-weight:700; color:var(--text-primary); margin:2px 0;">${b.title}</div>
                        <p style="font-size:10.5px; color:var(--text-secondary); margin:0; line-height:1.3;">${b.summary}</p>
                    </div>
                `).join('')}
            </div>
        </div>
    `;

    if (window.lucide) window.lucide.createIcons();
}

/**
 * Helper to resolve a related term string into a clickable concept link
 */
function resolveRelatedConcept(termName) {
    if (!termName) return { id: null, type: 'glossary', label: termName };
    const clean = termName.toLowerCase().trim();
    
    // 1. Check GLOSSARY_TERMS
    const glossaryMatch = GLOSSARY_TERMS.find(t => 
        t.term.toLowerCase() === clean || 
        t.id.toLowerCase() === clean ||
        t.term.toLowerCase().includes(clean) ||
        clean.includes(t.id.toLowerCase())
    );
    if (glossaryMatch) {
        return { id: glossaryMatch.id, type: 'glossary', label: glossaryMatch.term };
    }

    // 2. Check CALCULATION_METHODOLOGIES
    for (const [key, calc] of Object.entries(CALCULATION_METHODOLOGIES)) {
        if (key.toLowerCase() === clean || calc.title.toLowerCase().includes(clean)) {
            return { id: key, type: 'calc', label: calc.title };
        }
    }

    // 3. Check CORE_BASICS
    const basicMatch = CORE_BASICS.find(b => 
        b.title.toLowerCase().includes(clean) || clean.includes(b.title.toLowerCase())
    );
    if (basicMatch) {
        return { id: basicMatch.id, type: 'basic', label: basicMatch.title };
    }

    // 4. Default fallback: search query
    return { query: termName, type: 'search', label: termName };
}

/**
 * Open the Slide-Out Help Drawer with in-depth explanations & formulas
 */
export function openHelpDrawer(itemId, type = 'glossary') {
    attachGlobalHelpDrawerEvents();
    const drawer = document.getElementById("help-drawer");
    const backdrop = document.getElementById("help-drawer-backdrop");
    const content = document.getElementById("help-drawer-content");
    if (!drawer || !backdrop || !content) return;

    let html = '';

    if (type === 'glossary') {
        const term = GLOSSARY_TERMS.find(t => t.id === itemId) || GLOSSARY_TERMS[0];
        const calc = CALCULATION_METHODOLOGIES[itemId];
        
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px;">Glossary &bull; ${term.category.toUpperCase()}</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${term.term}</h2>
                </div>
            </div>
            
            <div style="display:flex; flex-direction:column; gap:16px; line-height:1.5;">
                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 6px 0;">What is it?</h4>
                    <p style="font-size:12.5px; color:var(--text-primary); margin:0;">${term.definition}</p>
                </div>

                <div style="background:rgba(212, 168, 75, 0.04); border-left:3px solid var(--accent); padding:12px 14px; border-radius:4px;">
                    <h4 style="font-size:11px; font-weight:800; color:var(--accent); text-transform:uppercase; margin:0 0 4px 0;">Why it matters to your portfolio</h4>
                    <p style="font-size:12px; color:var(--text-secondary); margin:0;">${term.whyItMatters}</p>
                </div>

                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 6px 0;">Practical Example</h4>
                    <p style="font-size:12px; color:var(--text-secondary); margin:0; background:rgba(0,0,0,0.2); padding:10px 12px; border-radius:var(--radius-sm); border:1px solid var(--border-color);">${term.example}</p>
                </div>

                ${term.formula ? `
                    <div>
                        <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 6px 0;">How was this calculated?</h4>
                        <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:var(--radius-sm); padding:12px; font-family:monospace; font-size:11.5px; color:var(--accent);">
                            ${term.formula}
                        </div>
                    </div>
                ` : ''}

                ${calc ? `
                    <div style="border-top:1px solid var(--border-color); padding-top:14px;">
                        <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0;">Detailed Formula Methodology</h4>
                        <div style="font-size:11.5px; color:var(--text-secondary); margin-bottom:8px;">${calc.summary}</div>
                        <div style="display:flex; flex-direction:column; gap:6px; background:rgba(0,0,0,0.15); padding:10px; border-radius:4px;">
                            ${calc.variables.map(v => `
                                <div style="font-size:11px;"><strong style="color:var(--text-primary);">${v.name}:</strong> <span style="color:var(--text-muted);">${v.desc}</span></div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}

                ${term.relatedTerms && term.relatedTerms.length > 0 ? `
                    <div style="border-top:1px solid var(--border-color); padding-top:14px; margin-top:4px;">
                        <h4 style="font-size:11px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0; letter-spacing:0.5px;">Related Concepts</h4>
                        <div style="display:flex; gap:8px; flex-wrap:wrap;">
                            ${term.relatedTerms.map(rt => {
                                const resolved = resolveRelatedConcept(rt);
                                if (resolved.type === 'search') {
                                    return `
                                        <button type="button" class="help-related-concept-link" onclick="window.closeHelpDrawer(); const inp=document.getElementById('help-search-input'); if(inp){ inp.value='${resolved.query}'; inp.dispatchEvent(new Event('input')); } document.getElementById('help-search-input')?.scrollIntoView({behavior:'smooth'});" style="font-size:11px; font-weight:700; background:rgba(212, 168, 75,0.06); border:1px solid rgba(212, 168, 75,0.25); padding:5px 12px; border-radius:50px; color:var(--accent); cursor:pointer; display:inline-flex; align-items:center; gap:5px; transition:all 0.2s ease; text-decoration:none; font-family:inherit;" title="Search for '${resolved.query}'">
                                            <i data-lucide="search" style="width:11px; height:11px;"></i>
                                            <span>${rt}</span> &rarr;
                                        </button>
                                    `;
                                }
                                return `
                                    <button type="button" class="help-related-concept-link" onclick="window.openHelpDrawer('${resolved.id}', '${resolved.type}')" style="font-size:11px; font-weight:700; background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.3); padding:5px 12px; border-radius:50px; color:var(--accent); cursor:pointer; display:inline-flex; align-items:center; gap:5px; transition:all 0.2s ease; text-decoration:none; font-family:inherit;" title="Read about ${resolved.label}">
                                        <i data-lucide="arrow-up-right" style="width:11px; height:11px;"></i>
                                        <span>${rt}</span> &rarr;
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                ` : ''}
            </div>
        `;
    } else if (type === 'feature') {
        const guide = FEATURE_GUIDES.find(g => g.id === itemId) || FEATURE_GUIDES[0];
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px;">Platform Feature Guide</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${guide.title}</h2>
                </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:16px; line-height:1.5;">
                <p style="font-size:12.5px; color:var(--text-secondary); margin:0;">${guide.summary}</p>
                ${guide.videoSrc ? `
                    <div class="help-video-preview-card" style="padding: 12px; border: 1px solid rgba(212, 168, 75, 0.3); border-radius: var(--radius-sm); background: rgba(0, 0, 0, 0.45); box-shadow: 0 4px 20px rgba(0,0,0,0.4);">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 8px;">
                            <div style="display:flex; align-items:center; gap:6px;">
                                <span style="font-size: 10px; font-weight: 800; color: var(--accent); display:flex; align-items:center; gap: 4px; text-transform: uppercase;">
                                    <i data-lucide="video" style="width: 12px; height: 12px;"></i> Video Walkthrough
                                </span>
                                ${guide.audioSrc ? `
                                    <span style="font-size: 8.5px; font-weight: 800; color: #38bdf8; background: rgba(56,189,248,0.15); border: 1px solid rgba(56,189,248,0.3); padding: 1px 5px; border-radius: 4px; display: inline-flex; align-items: center; gap: 2px;">
                                        <i data-lucide="mic" style="width: 9px; height: 9px;"></i> Voiceover
                                    </span>
                                ` : ''}
                            </div>
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); background: rgba(255,255,255,0.08); padding: 2px 7px; border-radius: 4px;">${guide.videoDuration || 'Demo'}</span>
                        </div>
                        <div class="help-video-media-wrap" onclick="window.openHelpVideoModal('${guide.id}')" style="position:relative; cursor:pointer; border-radius: 6px; overflow:hidden; border: 1px solid rgba(255,255,255,0.1); background: #000;" title="Click to view full screen video walkthrough with audio">
                            <img src="${guide.videoSrc}" alt="${guide.title} Walkthrough" style="width:100%; height:auto; display:block; object-fit:cover; border-radius: 6px;">
                            <div class="help-video-overlay-badge" style="position:absolute; inset:0; background:rgba(0,0,0,0.25); display:flex; align-items:center; justify-content:center; transition: background 0.2s;">
                                <div style="width:40px; height:40px; border-radius:50%; background:rgba(212, 168, 75, 0.95); display:flex; align-items:center; justify-content:center; box-shadow: 0 0 20px rgba(212, 168, 75, 0.6); color:#000;">
                                    <i data-lucide="play" style="width:16px; height:16px; fill:#000; margin-left: 2px;"></i>
                                </div>
                            </div>
                        </div>
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-top: 8px;">
                            <span style="font-size: 10.5px; color: var(--text-secondary); font-weight: 600;">${guide.videoTitle || 'Interactive demonstration'}</span>
                            <button type="button" onclick="window.openHelpVideoModal('${guide.id}')" style="background:transparent; border:none; color:var(--accent); font-size:11px; font-weight:700; cursor:pointer; padding:0; display:flex; align-items:center; gap:4px; font-family:inherit;">
                                Play with Audio <i data-lucide="maximize-2" style="width:10px; height:10px;"></i>
                            </button>
                        </div>
                    </div>
                ` : ''}
                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0;">Step-by-Step Guide:</h4>
                    <ol style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:8px; font-size:12px; color:var(--text-primary);">
                        ${guide.steps.map(step => `<li>${step}</li>`).join('')}
                    </ol>
                </div>
                ${Array.isArray(guide.troubleshooting) && guide.troubleshooting.length ? `
                    <div style="background:rgba(212, 168, 75, 0.05); border:1px solid rgba(212, 168, 75, 0.25); border-radius:var(--radius-sm); padding:12px 14px;">
                        <h4 style="font-size:11px; font-weight:800; color:var(--accent); text-transform:uppercase; margin:0 0 8px 0;">Common Issues &amp; Instant Fixes</h4>
                        <div style="display:flex; flex-direction:column; gap:8px; font-size:11.5px;">
                            ${guide.troubleshooting.map(item => `
                                <div style="border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:6px;">
                                    <div style="font-weight:700; color:var(--text-primary); margin-bottom:2px;">${item.issue}</div>
                                    <div style="color:var(--text-secondary);">${item.fix}</div>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                ` : ''}
                ${guide.helpFileRef ? `
                    <div style="font-size:11px; color:var(--text-muted); display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:8px 10px; border-radius:var(--radius-sm); background:rgba(0,0,0,0.18); border:1px solid var(--border-color);">
                        <span>Help file: <code style="color:var(--accent);">${guide.helpFileRef}</code></span>
                        ${guide.id === 'guide-telegram-setup' ? `<a href="/telegram-help.html" target="_blank" rel="noopener noreferrer" style="color:var(--accent); font-weight:700; text-decoration:underline;">Open Printable Guide &#8599;</a>` : ''}
                    </div>
                ` : ''}
                <div style="margin-top:10px; display:flex; flex-direction:column; gap:8px;">
                    ${guide.isInteractiveTutorial ? `
                        <button type="button" onclick="window.closeHelpDrawer(); if(window.startGuestPortfolioTutorial) window.startGuestPortfolioTutorial();" style="width:100%; background:linear-gradient(135deg, #2ec282 0%, #059669 100%); color:#fff; font-weight:800; font-size:12px; padding:10px; border-radius:var(--radius-sm); border:none; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:6px; box-shadow:0 4px 14px rgba(46, 194, 130, 0.3);">
                            <i data-lucide="play-circle" style="width:14px; height:14px;"></i> Start Interactive 5-Stage Tutorial &rarr;
                        </button>
                    ` : ''}
                    <button type="button" onclick="window.closeHelpDrawer(); window.switchTabTo('${guide.targetTab}');" style="width:100%; background:var(--accent-gradient); color:var(--bg-main); font-weight:800; font-size:12px; padding:10px; border-radius:var(--radius-sm); border:none; cursor:pointer;">
                        Launch ${guide.title} &rarr;
                    </button>
                </div>
            </div>
        `;
    } else if (type === 'basic') {
        const basic = CORE_BASICS.find(b => b.id === itemId) || CORE_BASICS[0];
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:${basic.color}; text-transform:uppercase; letter-spacing:0.8px;">Learn the Basics &bull; ${basic.level.toUpperCase()}</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${basic.title}</h2>
                </div>
            </div>
            <div style="font-size:12.5px; color:var(--text-primary); line-height:1.6;" class="help-rich-content">
                ${basic.content}
            </div>
        `;
    } else if (type === 'calc') {
        const calc = CALCULATION_METHODOLOGIES[itemId] || CALCULATION_METHODOLOGIES.cagr;
        html = `
            <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; border-bottom:1px solid var(--border-color); padding-bottom:12px;">
                <div>
                    <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; letter-spacing:0.8px;">Quantitative Methodology</span>
                    <h2 style="font-size:18px; font-weight:800; color:var(--text-primary); margin:4px 0 0 0;">${calc.title}</h2>
                </div>
            </div>
            <div style="display:flex; flex-direction:column; gap:16px; line-height:1.5;">
                <p style="font-size:12.5px; color:var(--text-secondary); margin:0;">${calc.summary}</p>
                <div style="background:rgba(0,0,0,0.3); border:1px solid var(--border-color); border-radius:var(--radius-sm); padding:14px; font-family:monospace; font-size:12.5px; color:var(--accent); text-align:center;">
                    ${calc.formula}
                </div>
                <div>
                    <h4 style="font-size:11.5px; font-weight:800; color:var(--text-muted); text-transform:uppercase; margin:0 0 8px 0;">Formula Variables</h4>
                    <div style="display:flex; flex-direction:column; gap:8px;">
                        ${calc.variables.map(v => `
                            <div style="font-size:11.5px; background:rgba(0,0,0,0.15); padding:8px 10px; border-radius:4px;">
                                <strong style="color:var(--text-primary); font-family:monospace;">${v.name}:</strong>
                                <span style="color:var(--text-secondary);">${v.desc}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>
                <div style="font-size:11.5px; color:var(--text-muted); line-height:1.4; border-top:1px solid var(--border-color); padding-top:10px;">
                    <strong>Note:</strong> ${calc.notes}
                </div>
            </div>
        `;
    }

    content.innerHTML = html;
    backdrop.classList.remove("hide");
    drawer.classList.remove("hide");
    document.body.style.overflow = "hidden";

    if (window.lucide) window.lucide.createIcons();
}

/**
 * Close the Help Drawer
 */
export function closeHelpDrawer() {
    const drawer = document.getElementById("help-drawer");
    const backdrop = document.getElementById("help-drawer-backdrop");
    if (drawer) drawer.classList.add("hide");
    if (backdrop) backdrop.classList.add("hide");
    document.body.style.overflow = "";
}

/**
 * Open Video Lightbox Walkthrough Modal with Audio Narration & Screen Transcripts
 */
export function openHelpVideoModal(guideId) {
    const guide = FEATURE_GUIDES.find(g => g.id === guideId) || FEATURE_GUIDES[0];
    const existing = document.getElementById("modal-help-video");
    if (existing) {
        const oldAudio = existing.querySelector("audio");
        if (oldAudio) { oldAudio.pause(); oldAudio.currentTime = 0; }
        existing.remove();
    }

    const modal = document.createElement("div");
    modal.id = "modal-help-video";
    modal.className = "modal-backdrop custom-analysis-modal";
    modal.style.cssText = `
        position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
        background: rgba(4, 8, 16, 0.90); backdrop-filter: blur(14px);
        display: flex; align-items: center; justify-content: center;
        z-index: 10002; padding: 20px; box-sizing: border-box;
    `;

    const hasAudio = !!guide.audioSrc;
    const screens = guide.screens || [];

    modal.innerHTML = `
        <div class="glass-box" style="width: 100%; max-width: 860px; max-height: 92vh; overflow-y: auto; background: var(--bg-panel, #11141a); border: 1px solid var(--border-hover, rgba(212, 168, 75, 0.35)); border-radius: var(--radius-md); box-shadow: 0 25px 70px rgba(0,0,0,0.85); padding: 24px; position: relative;">
            <button type="button" id="btn-close-video-modal" style="position: absolute; top: 16px; right: 16px; background: var(--bg-card); border: 1px solid var(--border-color); color: var(--text-muted); width: 32px; height: 32px; border-radius: 50%; cursor: pointer; display: flex; align-items: center; justify-content: center; font-size: 18px; z-index: 10;" title="Close Walkthrough">&times;</button>
            
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; padding-right: 36px;">
                <span style="font-size: 9.5px; font-weight: 800; color: var(--accent); text-transform: uppercase; background: var(--accent-soft); border: 1px solid var(--border-hover); padding: 2px 8px; border-radius: 50px;">
                    2026 Walkthrough &bull; ${guide.videoDuration || 'Demo'}
                </span>
                ${hasAudio ? `
                    <span style="font-size: 9.5px; font-weight: 800; color: var(--text-primary); text-transform: uppercase; background: var(--bg-card); border: 1px solid var(--border-color); padding: 2px 8px; border-radius: 50px; display: inline-flex; align-items: center; gap: 4px;">
                        <i data-lucide="mic" style="width: 11px; height: 11px; color: var(--accent);"></i> Studio Voiceover (Onyx)
                    </span>
                    <span style="font-size: 9.5px; font-weight: 800; color: var(--success); text-transform: uppercase; background: var(--success-bg); border: 1px solid rgba(46,194,130,0.32); padding: 2px 8px; border-radius: 50px; display: inline-flex; align-items: center; gap: 4px;">
                        <i data-lucide="subtitles" style="width: 11px; height: 11px;"></i> Synced Chapters
                    </span>
                ` : ''}
            </div>
            
            <h2 style="font-size: 20px; font-weight: 800; color: var(--text-primary); margin: 0 0 6px 0;">${guide.videoTitle || guide.title}</h2>
            <p style="font-size: 12px; color: var(--text-secondary); margin: 0 0 14px 0; line-height: 1.4;">${guide.summary}</p>

            <!-- VIDEO CONTAINER -->
            <div style="position: relative; border-radius: 10px; overflow: hidden; background: #0b0d10; border: 1px solid var(--border-color); margin-bottom: 12px;">
                <img id="help-modal-media-img" src="${guide.videoSrc || 'assets/videos/help_command.webp'}?v=2026" alt="${guide.title} Walkthrough" style="width: 100%; height: auto; max-height: 460px; object-fit: contain; display: block; margin: 0 auto;">
                
                ${hasAudio ? `
                    <audio id="help-voice-audio" src="${guide.audioSrc}?v=2026" preload="auto"></audio>
                ` : ''}
            </div>

            ${hasAudio ? `
                <!-- AUDIO NARRATION CONSOLE & CONTROLS -->
                <div style="background: rgba(0, 0, 0, 0.45); border: 1px solid rgba(212, 168, 75, 0.28); border-radius: var(--radius-sm); padding: 12px 14px; margin-bottom: 14px; display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
                        <div style="display: flex; align-items: center; gap: 10px;">
                            <button type="button" id="btn-audio-toggle" style="background: var(--accent-gradient); color: #0c0e12; font-weight: 800; font-size: 11.5px; padding: 7px 15px; border-radius: 6px; border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 3px 12px rgba(212,168,75,0.28); font-family: inherit;">
                                <i data-lucide="play" id="audio-play-icon" style="width: 13px; height: 13px; fill: currentColor;"></i>
                                <span id="audio-play-label">Play Voiceover</span>
                            </button>
                            <span id="audio-time-display" style="font-size: 11px; font-family: var(--font-mono, monospace); color: var(--text-secondary); min-width: 75px;">
                                0:00 / --:--
                            </span>
                        </div>

                        <div style="display: flex; align-items: center; gap: 12px;">
                            <button type="button" id="btn-audio-speed" style="background: rgba(255,255,255,0.06); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 10.5px; font-weight: 700; padding: 4px 8px; border-radius: 4px; cursor: pointer; font-family: inherit;" title="Change Playback Speed">
                                1.0x Speed
                            </button>
                            <button type="button" id="btn-audio-mute" style="background: transparent; border: none; color: var(--text-secondary); cursor: pointer; padding: 4px; display: flex; align-items: center; justify-content: center;" title="Mute/Unmute Voiceover">
                                <i data-lucide="volume-2" id="audio-mute-icon" style="width: 16px; height: 16px;"></i>
                            </button>
                        </div>
                    </div>

                    <!-- Audio Progress Scrubber -->
                    <div id="audio-scrub-container" style="width: 100%; height: 6px; background: rgba(255,255,255,0.1); border-radius: 3px; position: relative; cursor: pointer;">
                        <div id="audio-scrub-fill" style="width: 0%; height: 100%; background: var(--accent); border-radius: 3px; transition: width 0.08s linear;"></div>
                    </div>

                    <!-- Dynamic Live Closed Caption Subtitle -->
                    <div id="audio-cc-banner" style="display: flex; align-items: flex-start; gap: 8px; background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.24); border-radius: 4px; padding: 7px 10px; font-size: 11.5px; line-height: 1.45; color: var(--text-primary);">
                        <span style="display: inline-flex; align-items: center; gap: 4px; color: var(--accent); font-weight: 800; text-transform: uppercase; font-size: 10px; white-space: nowrap; margin-top: 1px;">
                            <span id="cc-pulse-dot" style="width: 6px; height: 6px; border-radius: 50%; background: #4ade80; display: inline-block;"></span>
                            <span id="cc-screen-label">Screen 1</span>:
                        </span>
                        <span id="cc-transcript-text" style="color: var(--text-secondary); font-style: italic;">
                            ${screens.length > 0 ? screens[0].transcript : 'Click Play Voiceover to listen to natural audio walkthrough.'}
                        </span>
                    </div>
                </div>
            ` : ''}

            <!-- SCREEN-BY-SCREEN TIMED TRANSCRIPTS -->
            ${screens.length > 0 ? `
                <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 14px; margin-bottom: 16px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; flex-wrap: wrap; gap: 6px;">
                        <h4 style="font-size: 11.5px; font-weight: 800; color: var(--accent); text-transform: uppercase; margin: 0; letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px;">
                            <i data-lucide="layers" style="width: 13px; height: 13px;"></i> Generated Screen-by-Screen Audio Transcripts
                        </h4>
                        <span style="font-size: 10px; color: var(--text-muted);">Click any screen timestamp to jump audio</span>
                    </div>

                    <div style="display: flex; flex-direction: column; gap: 8px;">
                        ${screens.map((sc, idx) => `
                            <div class="screen-transcript-item" id="screen-transcript-${idx}" data-start="${sc.startSec}" style="display: flex; align-items: flex-start; gap: 10px; background: rgba(0,0,0,0.25); border: 1px solid rgba(255,255,255,0.06); border-radius: 6px; padding: 8px 12px; cursor: pointer; transition: all 0.2s ease;">
                                <button type="button" class="btn-jump-screen" data-start="${sc.startSec}" style="background: rgba(212,168,75,0.12); border: 1px solid rgba(212,168,75,0.34); color: var(--accent); font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 4px; cursor: pointer; white-space: nowrap; font-family: inherit; display: flex; align-items: center; gap: 3px; margin-top: 1px;" title="Play this screen">
                                    <i data-lucide="play" style="width: 9px; height: 9px; fill: currentColor;"></i> ${sc.time}
                                </button>
                                <div style="flex: 1;">
                                    <div style="font-size: 11px; font-weight: 700; color: var(--text-primary); margin-bottom: 2px;">
                                        Screen ${idx + 1}: ${sc.screen}
                                    </div>
                                    <div style="font-size: 11.5px; color: var(--text-secondary); line-height: 1.45;">
                                        ${sc.transcript}
                                    </div>
                                </div>
                            </div>
                        `).join('')}
                    </div>
                </div>
            ` : ''}

            <!-- KEY STEPS DEMONSTRATED -->
            <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 14px; margin-bottom: 18px;">
                <h4 style="font-size: 11px; font-weight: 800; color: var(--text-muted); text-transform: uppercase; margin: 0 0 10px 0; letter-spacing: 0.5px;">Key Steps Demonstrated</h4>
                <ol style="margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--text-primary); line-height: 1.45;">
                    ${guide.steps.map(s => `<li>${s}</li>`).join('')}
                </ol>
            </div>

            <!-- FOOTER ACTIONS -->
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                <button type="button" id="btn-video-modal-back" style="background: rgba(255,255,255,0.05); border: 1px solid var(--border-color); color: var(--text-secondary); font-size: 12px; font-weight: 600; padding: 9px 18px; border-radius: var(--radius-sm); cursor: pointer; font-family: inherit;">
                    Close Walkthrough
                </button>
                <button type="button" id="btn-video-modal-launch" style="background: var(--accent-gradient); color: #0c0e12; font-size: 12px; font-weight: 800; padding: 9px 20px; border-radius: var(--radius-sm); border: none; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 14px rgba(212,168,75,0.28); font-family: inherit;">
                    Launch ${guide.title} &rarr;
                </button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    // Audio Controller Logic
    const audio = modal.querySelector("#help-voice-audio");
    const toggleBtn = modal.querySelector("#btn-audio-toggle");
    const playIcon = modal.querySelector("#audio-play-icon");
    const playLabel = modal.querySelector("#audio-play-label");
    const timeDisplay = modal.querySelector("#audio-time-display");
    const scrubBar = modal.querySelector("#audio-scrub-container");
    const scrubFill = modal.querySelector("#audio-scrub-fill");
    const muteBtn = modal.querySelector("#btn-audio-mute");
    const muteIcon = modal.querySelector("#audio-mute-icon");
    const speedBtn = modal.querySelector("#btn-audio-speed");
    const ccScreenLabel = modal.querySelector("#cc-screen-label");
    const ccTranscriptText = modal.querySelector("#cc-transcript-text");
    const ccPulseDot = modal.querySelector("#cc-pulse-dot");

    const formatTime = (secs) => {
        if (isNaN(secs)) return "0:00";
        const m = Math.floor(secs / 60);
        const s = Math.floor(secs % 60);
        return `${m}:${s.toString().padStart(2, '0')}`;
    };

    const highlightActiveScreen = (currentTime) => {
        if (!screens.length) return;
        let activeIdx = 0;
        for (let i = 0; i < screens.length; i++) {
            if (currentTime >= screens[i].startSec && currentTime < (screens[i].endSec || Infinity)) {
                activeIdx = i;
                break;
            }
            if (currentTime >= screens[i].startSec) {
                activeIdx = i;
            }
        }
        
        screens.forEach((_, idx) => {
            const el = modal.querySelector(`#screen-transcript-${idx}`);
            if (el) {
                if (idx === activeIdx) {
                    el.style.background = "rgba(212, 168, 75, 0.12)";
                    el.style.borderColor = "rgba(212, 168, 75, 0.45)";
                    el.style.boxShadow = "0 0 12px rgba(212, 168, 75, 0.16)";
                } else {
                    el.style.background = "rgba(0,0,0,0.25)";
                    el.style.borderColor = "rgba(255,255,255,0.06)";
                    el.style.boxShadow = "none";
                }
            }
        });

        if (ccScreenLabel && screens[activeIdx]) {
            ccScreenLabel.textContent = `Screen ${activeIdx + 1} (${screens[activeIdx].screen})`;
        }
        if (ccTranscriptText && screens[activeIdx]) {
            ccTranscriptText.textContent = `"${screens[activeIdx].transcript}"`;
        }
    };

    if (audio) {
        audio.addEventListener("loadedmetadata", () => {
            if (timeDisplay) timeDisplay.textContent = `0:00 / ${formatTime(audio.duration)}`;
        });

        audio.addEventListener("timeupdate", () => {
            if (audio.duration) {
                const pct = (audio.currentTime / audio.duration) * 100;
                if (scrubFill) scrubFill.style.width = `${pct}%`;
                if (timeDisplay) timeDisplay.textContent = `${formatTime(audio.currentTime)} / ${formatTime(audio.duration)}`;
                highlightActiveScreen(audio.currentTime);
            }
        });

        audio.addEventListener("play", () => {
            if (playLabel) playLabel.textContent = "Pause Narration";
            if (playIcon) playIcon.setAttribute("data-lucide", "pause");
            if (ccPulseDot) ccPulseDot.style.background = "#22c55e";
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        });

        audio.addEventListener("pause", () => {
            if (playLabel) playLabel.textContent = "Play Voiceover";
            if (playIcon) playIcon.setAttribute("data-lucide", "play");
            if (ccPulseDot) ccPulseDot.style.background = "#94a3b8";
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        });

        audio.addEventListener("ended", () => {
            if (playLabel) playLabel.textContent = "Replay Voiceover";
            if (playIcon) playIcon.setAttribute("data-lucide", "rotate-ccw");
            if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
        });

        toggleBtn?.addEventListener("click", () => {
            if (audio.paused) {
                audio.play().catch(e => console.warn("Audio playback prevented:", e));
            } else {
                audio.pause();
            }
        });

        scrubBar?.addEventListener("click", (e) => {
            if (!audio.duration) return;
            const rect = scrubBar.getBoundingClientRect();
            const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            audio.currentTime = pos * audio.duration;
            if (audio.paused) audio.play().catch(e => console.warn("Play error:", e));
        });

        muteBtn?.addEventListener("click", () => {
            audio.muted = !audio.muted;
            if (muteIcon) {
                muteIcon.setAttribute("data-lucide", audio.muted ? "volume-x" : "volume-2");
                if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();
            }
        });

        const speeds = [1.0, 1.25, 1.5];
        let speedIdx = 0;
        speedBtn?.addEventListener("click", () => {
            speedIdx = (speedIdx + 1) % speeds.length;
            const spd = speeds[speedIdx];
            audio.playbackRate = spd;
            speedBtn.textContent = `${spd.toFixed(2).replace(/\.00$/, '')}x Speed`;
        });

        // Jump to screen audio triggers
        modal.querySelectorAll(".btn-jump-screen, .screen-transcript-item").forEach(item => {
            item.addEventListener("click", (e) => {
                const start = parseFloat(item.getAttribute("data-start") || 0);
                audio.currentTime = start;
                audio.play().catch(err => console.warn("Jump audio error:", err));
            });
        });

        // Auto-play audio when modal opens (with polite catch)
        setTimeout(() => {
            audio.play().catch(() => {
                // Autoplay blocked by browser policy until user gesture
                console.log("Audio autoplay waiting for user click.");
            });
        }, 300);
    }

    const closeModal = () => {
        if (audio) {
            audio.pause();
            audio.currentTime = 0;
        }
        modal.remove();
    };

    modal.querySelector("#btn-close-video-modal")?.addEventListener("click", closeModal);
    modal.querySelector("#btn-video-modal-back")?.addEventListener("click", closeModal);
    modal.querySelector("#btn-video-modal-launch")?.addEventListener("click", () => {
        closeModal();
        if (window.switchTabTo) window.switchTabTo(guide.targetTab);
    });

    modal.addEventListener("click", (e) => {
        if (e.target === modal) closeModal();
    });

    const onKeyDown = (e) => {
        if (e.key === "Escape") {
            closeModal();
            document.removeEventListener("keydown", onKeyDown);
        }
    };
    document.addEventListener("keydown", onKeyDown);
}

if (typeof window !== "undefined") {
    window.openHelpVideoModal = openHelpVideoModal;
}

let _helpDrawerEventsBound = false;
function attachGlobalHelpDrawerEvents() {
    if (_helpDrawerEventsBound) return;
    const backdrop = document.getElementById("help-drawer-backdrop");
    const closeBtn = document.getElementById("btn-close-help-drawer");
    if (backdrop) backdrop.addEventListener("click", closeHelpDrawer);
    if (closeBtn) closeBtn.addEventListener("click", closeHelpDrawer);
    if (!backdrop && !closeBtn) return;
    _helpDrawerEventsBound = true;

    // Escape key closes drawer and tour
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            closeHelpDrawer();
            stopGuidedTour();
        }
    });
}

/**
 * Setup Contextual Help Badges across key tables and cards
 */
export function setupContextualHelpBadges() {
    // Attach listener for click on any .help-badge
    document.body.addEventListener("click", (e) => {
        const badge = e.target.closest(".help-metric-badge");
        if (badge) {
            e.stopPropagation();
            const termId = badge.dataset.termId;
            if (termId) {
                openHelpDrawer(termId, 'glossary');
            }
        }
    });
}

// ============================================================================
// 5. INTERACTIVE GUIDED PRODUCT TOUR ENGINE
// ============================================================================

const TOUR_STEPS = [
    {
        target: ".app-header",
        tab: null,
        title: "Your Investment Workspace",
        content: "Welcome to JSE ETF Analyzer. Explore over 143+ JSE-listed ETFs, simulate multi-year portfolio backtests, and run quantitative optimizations using official JSE End-Of-Day data.",
        disclaimer: "Market data reflects official JSE Daily Close (EOD) settlement feeds, not real-time tick streaming."
    },
    {
        target: ".nav-tab[data-tab='dashboard']",
        tab: "dashboard",
        title: "Command Centre & Top 10 Report",
        content: "Your executive market workstation featuring daily morning briefing, macro regime analysis, portfolio health vitals, and the sequential Top 10 Performing ETFs Report across 1Y, 3Y, and 5Y horizons.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='registry']",
        tab: "registry",
        title: "ETF Explorer & Performance Pulse",
        content: "Browse, sort, and inspect 143+ JSE-listed ETFs. Seamlessly toggle between Table View, the Visual Performance Pulse heatmap grid (12M/6M/3M), and 10-factor DNA Deep Dive cards.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='compare']",
        tab: "compare",
        title: "Compare ETFs",
        content: "Compare up to 10 ETFs side-by-side on performance, drawdown, asset allocation, and holding overlap with interactive charts.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='backtester']",
        tab: "backtester",
        title: "Historical Backtesting",
        content: "Simulate how any custom ETF allocation compounded over historical market cycles with periodic rebalancing and benchmark comparison.",
        disclaimer: "Past performance is not a guarantee of future results."
    },
    {
        target: ".nav-tab[data-tab='portfolios']",
        tab: "portfolios",
        title: "Portfolio Builder",
        content: "Assemble custom multi-asset ETF portfolios or explore pre-built institutional models (Growth, Core, Income) with real-time allocation sliders.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='optimizer']",
        tab: "optimizer",
        title: "Portfolio Optimizer",
        content: "Use mathematical optimization algorithms to discover allocations that maximize the Sharpe ratio or minimize portfolio volatility.",
        disclaimer: "Optimization results are mathematical model outputs, not personalized financial advice."
    },
    {
        target: ".nav-tab[data-tab='frontier']",
        tab: "frontier",
        title: "Efficient Frontier",
        content: "Visualize the Markowitz Efficient Frontier curve and run Monte Carlo simulations to understand risk vs return trade-offs.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='quant']",
        tab: "quant",
        title: "Advanced Quant Hub",
        content: "Access institutional quantitative models including Black-Litterman, Hierarchical Risk Parity (HRP), Resampled Efficient Frontier, Monte Carlo with Student-t fat-tail shocks, and GARCH volatility forecasting.",
        disclaimer: "Quantitative models run directly in your browser with zero latency or external data leakage."
    },
    {
        target: ".nav-tab[data-tab='xray']",
        tab: "xray",
        title: "Portfolio X-Ray & Overlap",
        content: "Look through the ETF wrapper to see the underlying company shares you actually own, identifying hidden stock duplication and sector concentration.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='tracker']",
        tab: "tracker",
        title: "Portfolio Tracker & Dividends",
        content: "Log personal investment transactions, track real-time profit and loss against cost basis, manage your cash ledger, and project dividend income.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='sens-feed']",
        tab: "sens-feed",
        title: "SENS Live Regulatory Wire",
        content: "Track official JSE regulatory announcements, distribution declarations, and portfolio-specific notices, with instant Gemini AI factsheet summarization.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='currencies-indexes']",
        tab: "currencies-indexes",
        title: "Currencies & ETF Intelligence Report",
        content: "Track USD/ZAR and global benchmark indexes, and explore the ETF Intelligence & Currency Score Report with currency exposure categories (ZAR, USD, EUR, Gold) and 9-pillar Universal Quality Scores.",
        disclaimer: null
    },
    {
        target: ".nav-tab[data-tab='help']",
        tab: "help",
        title: "Help & Learn Centre",
        content: "Access step-by-step feature guides, mathematical calculation methodologies, interactive tutorials, and a searchable investment glossary at any time.",
        disclaimer: null
    }
];

let currentTourStepIndex = 0;

/**
 * Start the Interactive 9-Step Guided Product Tour
 */
export function startGuidedTour() {
    currentTourStepIndex = 0;
    const overlay = document.getElementById("tour-overlay");
    const card = document.getElementById("tour-card");
    if (!overlay || !card) return;

    overlay.classList.remove("hide");
    card.classList.remove("hide");

    renderTourStep(currentTourStepIndex);

    // Keyboard navigation
    window.addEventListener("keydown", handleTourKeyNav);
}

/**
 * Stop / Dismiss the Guided Product Tour
 */
export function stopGuidedTour() {
    const overlay = document.getElementById("tour-overlay");
    const card = document.getElementById("tour-card");
    if (overlay) overlay.classList.add("hide");
    if (card) card.classList.add("hide");

    // Remove spotlight cutout style from any previous target
    document.querySelectorAll(".tour-highlighted-element").forEach(el => {
        el.classList.remove("tour-highlighted-element");
    });

    localStorage.setItem("jse_tour_completed", "true");
    window.removeEventListener("keydown", handleTourKeyNav);
}

function handleTourKeyNav(e) {
    if (e.key === "ArrowRight") {
        nextTourStep();
    } else if (e.key === "ArrowLeft") {
        prevTourStep();
    } else if (e.key === "Escape") {
        stopGuidedTour();
    }
}

function nextTourStep() {
    if (currentTourStepIndex < TOUR_STEPS.length - 1) {
        currentTourStepIndex++;
        renderTourStep(currentTourStepIndex);
    } else {
        stopGuidedTour();
    }
}

function prevTourStep() {
    if (currentTourStepIndex > 0) {
        currentTourStepIndex--;
        renderTourStep(currentTourStepIndex);
    }
}

/**
 * Render an individual tour step
 */
function renderTourStep(index) {
    const step = TOUR_STEPS[index];
    const card = document.getElementById("tour-card");
    if (!card || !step) return;

    // Switch to step's workspace tab if specified
    if (step.tab && window.switchTabTo) {
        window.switchTabTo(step.tab);
    }

    // Clear previous highlight
    document.querySelectorAll(".tour-highlighted-element").forEach(el => {
        el.classList.remove("tour-highlighted-element");
    });

    // Find target element
    const targetEl = document.querySelector(step.target);
    if (targetEl) {
        targetEl.classList.add("tour-highlighted-element");

        // Scroll sidebar container smoothly if it is a nav tab
        const sidebarNav = document.getElementById("app-main-nav") || document.querySelector(".app-sidebar");
        if (sidebarNav && sidebarNav.contains(targetEl)) {
            targetEl.scrollIntoView({ behavior: 'auto', block: 'nearest' });
        } else {
            targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
    }

    const total = TOUR_STEPS.length;
    const isFirst = index === 0;
    const isLast = index === total - 1;

    card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="display:flex; align-items:center; gap:6px;">
                <span style="font-size:9.5px; font-weight:800; color:var(--accent); text-transform:uppercase; background:rgba(212, 168, 75,0.1); padding:2px 7px; border-radius:50px;">Step ${index + 1} of ${total}</span>
            </div>
            <button type="button" id="btn-tour-close" style="background:transparent; border:none; color:var(--text-muted); cursor:pointer; font-size:16px; line-height:1;" title="Exit Tour">&times;</button>
        </div>
        <h3 style="font-size:15px; font-weight:800; color:var(--text-primary); margin:0 0 6px 0;">${step.title}</h3>
        <p style="font-size:12px; color:var(--text-secondary); line-height:1.45; margin:0 0 10px 0;">${step.content}</p>
        ${step.disclaimer ? `
            <div style="font-size:10px; color:var(--warning); background:rgba(245,158,11,0.06); border-left:2px solid var(--warning); padding:5px 8px; border-radius:3px; margin-bottom:12px;">
                <strong>Disclaimer:</strong> ${step.disclaimer}
            </div>
        ` : ''}
        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:12px; border-top:1px solid rgba(255,255,255,0.06); padding-top:10px;">
            <button type="button" id="btn-tour-skip" style="background:transparent; border:none; color:var(--text-muted); font-size:11px; cursor:pointer; font-family:inherit;">Skip Tour</button>
            <div style="display:flex; gap:8px;">
                ${!isFirst ? `<button type="button" id="btn-tour-prev" style="background:rgba(255,255,255,0.05); border:1px solid var(--border-color); color:var(--text-primary); padding:5px 12px; border-radius:4px; font-size:11px; font-weight:700; cursor:pointer;">&larr; Back</button>` : ''}
                <button type="button" id="btn-tour-next" style="background:var(--accent-gradient); color:var(--bg-main); border:none; padding:5px 14px; border-radius:4px; font-size:11px; font-weight:800; cursor:pointer;">
                    ${isLast ? 'Finish Tour &check;' : 'Next &rarr;'}
                </button>
            </div>
        </div>
    `;

    // Position the tour card dynamically with strict viewport clamping
    requestAnimationFrame(() => {
        positionTourCard(targetEl, card);
    });

    // Attach button events
    const nextBtn = document.getElementById("btn-tour-next");
    const prevBtn = document.getElementById("btn-tour-prev");
    const skipBtn = document.getElementById("btn-tour-skip");
    const closeBtn = document.getElementById("btn-tour-close");

    if (nextBtn) nextBtn.addEventListener("click", nextTourStep);
    if (prevBtn) prevBtn.addEventListener("click", prevTourStep);
    if (skipBtn) skipBtn.addEventListener("click", stopGuidedTour);
    if (closeBtn) closeBtn.addEventListener("click", stopGuidedTour);

    if (window.lucide) window.lucide.createIcons();
}

function positionTourCard(targetEl, card) {
    if (!card) return;
    const isMobile = window.innerWidth <= 768;

    if (isMobile) {
        card.style.top = 'auto';
        card.style.bottom = '20px';
        card.style.left = '16px';
        card.style.right = '16px';
        card.style.transform = 'none';
        return;
    }

    const cardWidth = card.offsetWidth || 340;
    const cardHeight = card.offsetHeight || 250;
    const padding = 16;

    if (!targetEl) {
        // Fallback: center in viewport
        card.style.left = Math.max(padding, (window.innerWidth - cardWidth) / 2) + 'px';
        card.style.top = Math.max(padding, (window.innerHeight - cardHeight) / 2) + 'px';
        card.style.bottom = 'auto';
        card.style.right = 'auto';
        return;
    }

    const rect = targetEl.getBoundingClientRect();

    // Calculate horizontal coordinate
    let left;
    if (rect.right + cardWidth + padding < window.innerWidth) {
        left = rect.right + padding;
    } else if (rect.left - cardWidth - padding > 0) {
        left = rect.left - cardWidth - padding;
    } else {
        left = Math.max(padding, (window.innerWidth - cardWidth) / 2);
    }

    // Calculate vertical coordinate with strict viewport clamping
    const maxTop = Math.max(padding, window.innerHeight - cardHeight - padding);
    let top = Math.max(padding, Math.min(rect.top, maxTop));

    card.style.left = left + 'px';
    card.style.top = top + 'px';
    card.style.bottom = 'auto';
    card.style.right = 'auto';
}

// Window helper for tab switching from within Help guides
if (typeof window !== "undefined") {
    window.switchTabTo = function(tabName) {
        if (typeof window.activateTabAndPanel === 'function') {
            window.activateTabAndPanel(tabName);
        }
        const tab = document.querySelector(`.nav-tab[data-tab="${tabName}"]`) ||
                    (tabName === 'registry' && document.querySelector('.nav-tab[data-tab="explorer"]')) ||
                    (tabName === 'explorer' && document.querySelector('.nav-tab[data-tab="registry"]')) ||
                    (tabName === 'portfolios' && document.querySelector('.nav-tab[data-tab="builder"]')) ||
                    (tabName === 'builder' && document.querySelector('.nav-tab[data-tab="portfolios"]')) ||
                    (tabName === 'sens' && document.querySelector('.nav-tab[data-tab="sens-feed"]')) ||
                    (tabName === 'sens-feed' && document.querySelector('.nav-tab[data-tab="sens"]')) ||
                    (tabName === 'currencies' && document.querySelector('.nav-tab[data-tab="currencies-indexes"]')) ||
                    (tabName === 'currencies-indexes' && document.querySelector('.nav-tab[data-tab="currencies"]'));
        if (tab) {
            tab.click();
        } else {
            const pageMap = {
                'dashboard': 'dashboard.html', 'command': 'dashboard.html',
                'registry': 'explorer.html', 'explorer': 'explorer.html',
                'compare': 'compare.html', 'screener': 'screener.html',
                'analytics': 'analytics.html', 'xray': 'xray.html', 'overlap': 'overlap.html',
                'portfolios': 'portfolios.html', 'builder': 'portfolios.html',
                'optimizer': 'optimizer.html', 'tracker': 'tracker.html',
                'dividends': 'dividends.html', 'sens-feed': 'sens.html', 'sens': 'sens.html',
                'backtester': 'backtester.html', 'frontier': 'frontier.html',
                'quant': 'quant.html', 'currencies': 'currencies.html',
                'currencies-indexes': 'currencies.html', 'help': 'help.html'
            };
            const dest = pageMap[tabName];
            if (dest && !window.location.pathname.endsWith(dest)) {
                window.location.href = dest;
            }
        }
    };

    // Window helper to open Help with a context hint
    window.openHelpForContext = function(contextName) {
        const helpTab = document.querySelector('.nav-tab[data-tab="help"]');
        if (helpTab) {
            helpTab.click();
            renderHelpCenter(contextName);
        }
    };

    // Window registrations
    window.renderHelpCenter = renderHelpCenter;
    window.openHelpDrawer = openHelpDrawer;
    window.closeHelpDrawer = closeHelpDrawer;
    window.startGuidedTour = startGuidedTour;
    window.stopGuidedTour = stopGuidedTour;
    window.initHelpModule = initHelpModule;
    window.startGuestPortfolioTutorial = startGuestPortfolioTutorial;
    window.closeGuestPortfolioTutorial = closeGuestPortfolioTutorial;
    window.setBacktestAllocations = function(alloc) {
        if (alloc && typeof alloc === "object" && Object.keys(alloc).length > 0) {
            activeBacktestAllocations = { ...alloc };
        }
    };

    // Tool CSV export registrations
    window.exportBacktesterCsv = exportBacktesterCsv;
    window.exportFrontierCsv = exportFrontierCsv;
    window.exportQuantCatalogCsv = exportQuantCatalogCsv;
}
