/**
 * js/quant/index.js
 * JSE ETF Intelligence Platform — Master Quantitative Engine Entry Point
 *
 * Centralizes all quantitative models, linear algebra engines, and model registries:
 * - Deterministic, institutional-grade calculation routines
 * - Central Quantitative Model Registry (Spec §3, §79, §111, §113)
 * - Quant Result Standard compliance (Spec §73)
 * - Model Orchestration & Intermediate Caching (Spec §80, §81)
 */

import { quantRegistry, MODEL_TIER, MODEL_LIFECYCLE } from "./core/registry.js";
import { quantOrchestrator } from "./core/orchestrator.js";
import * as matrix from "./core/matrix.js";
import { createQuantResult, MODEL_STATUS, DATA_CONFIDENCE } from "./core/resultStandard.js";

// Import model runners
import { runTotalReturn } from "./models/performance/totalReturn.js";
import { runCagr } from "./models/performance/cagr.js";
import { runCaptureRatios } from "./models/performance/captureRatios.js";
import { runRollingReturns } from "./models/performance/rollingReturns.js";
import { runExcessReturn } from "./models/performance/excessReturn.js";

import { runVolatility } from "./models/risk/volatility.js";
import { runDrawdown } from "./models/risk/drawdown.js";
import { runUlcerIndex } from "./models/risk/ulcerIndex.js";
import { runVaR } from "./models/risk/var.js";
import { runCVaR } from "./models/risk/cvar.js";

import {
    runSharpe,
    runSortino,
    runCalmar,
    runTreynor,
    runInformationRatio,
    runOmega,
    runJensenAlpha,
    runSterling,
    runBurke
} from "./models/ratios/ratios.js";

import { runWinLoss } from "./models/performance/winLoss.js";
import { runRollingCagr } from "./models/performance/rollingCagr.js";
import { runTailRisk } from "./models/risk/tailRisk.js";
import { runOverlap } from "./models/portfolio/overlapModel.js";
import { runLookthrough } from "./models/portfolio/lookthroughModel.js";
import { runMonteCarlo } from "./models/simulation/monteCarloModel.js";
import { runStressScenario } from "./models/stress/stressModel.js";
import { runDrift } from "./models/rebalancing/driftModel.js";
import { runCostAnalytics } from "./models/costs/costModel.js";
import { runModelDisagreement } from "./models/meta/disagreementModel.js";

import { runConcentration } from "./models/portfolio/concentration.js";
import { runRiskContribution } from "./models/portfolio/riskContribution.js";
import {
    runSampleCovariance,
    runShrinkageCovariance,
    runSpearmanCorrelation,
    runEwmaCovariance
} from "./models/covariance/covariance.js";
import {
    runMinVarianceOptimizer,
    runMaxSharpeOptimizer,
    runRiskParityOptimizer,
    runMaxDiversificationOptimizer
} from "./models/optimization/optimizers.js";
import { runBlackLitterman } from "./models/optimization/blackLittermanModel.js";
import { runHierarchicalRiskParityOptimizer, runCvarOptimizer } from "./models/optimization/hrp.js";
import { evaluateRegimePerformance, evaluateAllRegimes } from "./models/regime/regimeAnalysis.js";
import { calculatePortfolioFactorExposures, calculateEtfFactorExposures } from "./models/factors/factorAnalysis.js";
import { runPCA } from "./models/factors/pcaModel.js";
import { calculatePortfolioAttribution } from "./models/attribution/portfolioAttribution.js";
import { runGarch } from "./models/research/garchModel.js";
import { runHmm } from "./models/research/hmmModel.js";
import { runSequenceRisk } from "./models/simulation/sequenceRiskModel.js";
import { runFxHedgingAnalytics } from "./models/risk/fxHedgingModel.js";
import { runFactorCrowding } from "./models/factors/factorCrowdingModel.js";
import * as quantExport from "./core/export.js";



// ============================================================================
// 1. REGISTER PERFORMANCE MODELS
// ============================================================================
quantRegistry.registerModel({
    modelId: "perf.total_return",
    name: "Total Return & Price Return",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Calculates discrete price return, cumulative wealth index, and cash distribution yield add-back.",
    requiredInputs: ["prices"],
    optionalInputs: ["distributions"],
    outputMetrics: ["priceReturn", "totalReturn", "distributionYield", "returns"],
    methodology: "Discrete periodic returns R_t = (P_t - P_{t-1}) / P_{t-1} with cash distribution add-back.",
    dependencies: []
}, runTotalReturn);

quantRegistry.registerModel({
    modelId: "perf.cagr",
    name: "Compound Annual Growth Rate",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Calculates annualized geometric growth rate over configurable multi-year horizons.",
    requiredInputs: ["startPrice", "endPrice", "years"],
    outputMetrics: ["cagr", "totalReturn"],
    methodology: "CAGR = (V_T / V_0)^(1 / n) - 1.",
    dependencies: []
}, runCagr);

quantRegistry.registerModel({
    modelId: "perf.capture_ratios",
    name: "Upside & Downside Capture Ratios",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Measures benchmark participation asymmetry during benchmark up and down cycles.",
    requiredInputs: ["assetReturns", "benchmarkReturns"],
    outputMetrics: ["upsideCapture", "downsideCapture", "captureRatio"],
    methodology: "Upside = Sum(R_asset | R_bench > 0) / Sum(R_bench | R_bench > 0). Downside = Sum(R_asset | R_bench < 0) / Sum(R_bench | R_bench < 0).",
    dependencies: []
}, runCaptureRatios);

quantRegistry.registerModel({
    modelId: "perf.rolling_return",
    name: "Rolling Period Returns & Consistency",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Analyzes return distribution, persistence, and positive periods over rolling trading windows.",
    requiredInputs: ["prices"],
    optionalInputs: ["window"],
    outputMetrics: ["average", "median", "best", "worst", "pctPositive"],
    methodology: "Overlapping window holding period returns.",
    dependencies: []
}, runRollingReturns);

quantRegistry.registerModel({
    modelId: "perf.excess_return",
    name: "Excess Return & Tracking Difference",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Calculates active return over benchmark, cumulative tracking difference, and tracking error.",
    requiredInputs: ["assetReturns", "benchmarkReturns"],
    outputMetrics: ["trackingDifference", "annualizedExcessReturn", "trackingError"],
    methodology: "R_excess = R_asset - R_benchmark; Tracking Error = Annualized StdDev(R_excess).",
    dependencies: []
}, runExcessReturn);

quantRegistry.registerModel({
    modelId: "perf.win_loss",
    name: "Win/Loss Analytics & Payoff Ratio",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Evaluates win/loss rates, average gains vs losses, expectancy payoff ratio, and streaks.",
    requiredInputs: ["returns"],
    outputMetrics: ["winRate", "lossRate", "averageGain", "averageLoss", "gainLossRatio", "payoffRatio", "profitFactor"],
    methodology: "Calculates proportion of positive vs negative periods, average gain / loss magnitude, and expectancy payoff ratio.",
    dependencies: []
}, runWinLoss);

quantRegistry.registerModel({
    modelId: "perf.rolling_cagr",
    name: "Rolling CAGR Consistency",
    category: "performance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Computes rolling multi-year annualized growth rates to eliminate point-in-time endpoint bias.",
    requiredInputs: ["prices"],
    optionalInputs: ["window", "annualizationFactor"],
    outputMetrics: ["averageRollingCagr", "medianRollingCagr", "bestRollingCagr", "worstRollingCagr", "pctPositive"],
    methodology: "Rolling CAGR = (V_t / V_{t - window})^(250 / window) - 1 across overlapping observation windows.",
    dependencies: []
}, runRollingCagr);


// ============================================================================
// 2. REGISTER RISK MODELS
// ============================================================================
quantRegistry.registerModel({
    modelId: "risk.volatility",
    name: "Annualized Volatility & Semi-Deviation",
    category: "risk",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Sample standard deviation scaled by 250 JSE trading days and downside semi-deviation below threshold.",
    requiredInputs: ["returns"],
    optionalInputs: ["targetReturn", "tradingDays"],
    outputMetrics: ["annualizedVolatility", "dailyVolatility", "downsideDeviation", "skewness", "excessKurtosis"],
    methodology: "Standard deviation of daily returns multiplied by sqrt(250).",
    dependencies: []
}, runVolatility);

quantRegistry.registerModel({
    modelId: "risk.max_drawdown",
    name: "Maximum Drawdown & Underwater Profile",
    category: "risk",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Peak-to-trough drop, duration, underwater curve, and recovery analysis.",
    requiredInputs: ["prices"],
    outputMetrics: ["maxDrawdown", "currentDrawdown", "pctTimeUnderwater", "underwaterSeries"],
    methodology: "MDD = min_t (V_t / max_{s <= t} V_s) - 1.",
    dependencies: []
}, runDrawdown);

quantRegistry.registerModel({
    modelId: "risk.ulcer_index",
    name: "Ulcer Index Downside Stress",
    category: "risk",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Quadratic underwater duration weighting measuring downside persistence and stress.",
    requiredInputs: ["prices"],
    optionalInputs: ["cagr", "riskFreeRate"],
    outputMetrics: ["ulcerIndex", "ulcerIndexPercent", "martinRatio"],
    methodology: "UI = sqrt(1/N * sum(DD_t^2)). Martin Ratio = (CAGR - R_f) / UI.",
    dependencies: ["perf.cagr"]
}, runUlcerIndex);

quantRegistry.registerModel({
    modelId: "risk.var",
    name: "Value-at-Risk (Historical & Parametric)",
    category: "risk",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Percentile loss threshold at 95% and 99% confidence levels across configurable horizons.",
    requiredInputs: ["returns"],
    optionalInputs: ["confidence", "horizonDays"],
    outputMetrics: ["historicalVaR", "parametricVaR"],
    methodology: "Empirical percentile and Gaussian analytical Z_alpha * sigma.",
    dependencies: ["risk.volatility"]
}, runVaR);

quantRegistry.registerModel({
    modelId: "risk.cvar",
    name: "Conditional Value-at-Risk (Expected Shortfall)",
    category: "risk",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Expected tail loss beyond the VaR threshold (strict sub-additive coherent risk measure).",
    requiredInputs: ["returns"],
    optionalInputs: ["confidence", "horizonDays"],
    outputMetrics: ["cvar", "varThreshold", "tailMeanReturn"],
    methodology: "CVaR = E[-R | R <= -VaR_alpha].",
    dependencies: ["risk.var"]
}, runCVaR);

quantRegistry.registerModel({
    modelId: "risk.tail_risk",
    name: "Tail Risk & Higher Moments (Skew/Kurtosis)",
    category: "risk",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Evaluates empirical 1%, 5%, 10% tail percentiles, average tail loss, Fisher-Pearson skewness, and excess kurtosis.",
    requiredInputs: ["returns"],
    outputMetrics: ["worst1Pct", "worst5Pct", "worst10Pct", "averageTailLoss", "skewness", "excessKurtosis"],
    methodology: "Calculates empirical lower tail percentiles, conditional tail expectation, sample skewness, and excess kurtosis.",
    dependencies: ["risk.volatility"]
}, runTailRisk);


// ============================================================================
// 3. REGISTER RATIOS
// ============================================================================
quantRegistry.registerModel({
    modelId: "ratio.sharpe",
    name: "Sharpe Ratio",
    category: "ratios",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Excess return per unit of total risk calibrated against SARB 7.50% Rf.",
    requiredInputs: ["annualReturn", "annualVolatility"],
    optionalInputs: ["riskFreeRate"],
    outputMetrics: ["sharpe", "excessReturn"],
    methodology: "Sharpe = (R_p - R_f) / sigma_p.",
    dependencies: ["perf.cagr", "risk.volatility"]
}, runSharpe);

quantRegistry.registerModel({
    modelId: "ratio.sortino",
    name: "Sortino Ratio",
    category: "ratios",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Excess return per unit of downside semi-deviation.",
    requiredInputs: ["annualReturn", "downsideDeviation"],
    optionalInputs: ["riskFreeRate"],
    outputMetrics: ["sortino", "excessReturn"],
    methodology: "Sortino = (R_p - R_f) / sigma_downside.",
    dependencies: ["risk.volatility"]
}, runSortino);

quantRegistry.registerModel({
    modelId: "ratio.calmar",
    name: "Calmar Ratio",
    category: "ratios",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "CAGR relative to Maximum Drawdown severity.",
    requiredInputs: ["cagr", "maxDrawdown"],
    outputMetrics: ["calmar"],
    methodology: "Calmar = CAGR / |Max Drawdown|.",
    dependencies: ["perf.cagr", "risk.max_drawdown"]
}, runCalmar);

quantRegistry.registerModel({
    modelId: "ratio.treynor",
    name: "Treynor Ratio",
    category: "ratios",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Excess return per unit of systematic risk (Beta).",
    requiredInputs: ["annualReturn", "beta"],
    optionalInputs: ["riskFreeRate"],
    outputMetrics: ["treynor"],
    methodology: "Treynor = (R_p - R_f) / beta.",
    dependencies: []
}, runTreynor);

quantRegistry.registerModel({
    modelId: "ratio.info_ratio",
    name: "Information Ratio",
    category: "ratios",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Active return generated per unit of benchmark tracking error.",
    requiredInputs: ["excessReturn", "trackingError"],
    outputMetrics: ["informationRatio"],
    methodology: "IR = (R_p - R_b) / Tracking Error.",
    dependencies: ["perf.excess_return"]
}, runInformationRatio);

quantRegistry.registerModel({
    modelId: "ratio.omega",
    name: "Omega Ratio",
    category: "ratios",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Probability-weighted gains versus losses above a target threshold.",
    requiredInputs: ["returns"],
    optionalInputs: ["threshold"],
    outputMetrics: ["omega", "gainsSum", "lossesSum"],
    methodology: "Omega = Sum(max(0, R - threshold)) / Sum(max(0, threshold - R)).",
    dependencies: []
}, runOmega);

quantRegistry.registerModel({
    modelId: "ratio.jensen_alpha",
    name: "Jensen's Alpha",
    category: "ratios",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "CAPM risk-adjusted excess performance over benchmark.",
    requiredInputs: ["portfolioReturn", "benchmarkReturn", "beta"],
    optionalInputs: ["riskFreeRate"],
    outputMetrics: ["alpha", "expectedReturn"],
    methodology: "Alpha = R_p - [R_f + beta * (R_b - R_f)].",
    dependencies: []
}, runJensenAlpha);

quantRegistry.registerModel({
    modelId: "ratio.sterling",
    name: "Sterling Ratio",
    category: "ratios",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Excess return relative to average/maximum drawdown minus 10% threshold.",
    requiredInputs: ["annualReturn", "maxDrawdown"],
    optionalInputs: ["riskFreeRate", "threshold"],
    outputMetrics: ["sterling", "excessReturn"],
    methodology: "Sterling Ratio = (R_p - R_f) / (|Max Drawdown| - 10%).",
    dependencies: ["risk.max_drawdown"]
}, runSterling);

quantRegistry.registerModel({
    modelId: "ratio.burke",
    name: "Burke Ratio",
    category: "ratios",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Excess return divided by the quadratic Ulcer Index downside drawdown severity.",
    requiredInputs: ["annualReturn", "ulcerIndex"],
    optionalInputs: ["riskFreeRate"],
    outputMetrics: ["burke", "excessReturn"],
    methodology: "Burke = (R_p - R_f) / sqrt(1/N * sum(DD_t^2)).",
    dependencies: ["risk.ulcer_index"]
}, runBurke);


// ============================================================================
// 4. REGISTER PORTFOLIO CONCENTRATION & RISK DECOMPOSITION
// ============================================================================
quantRegistry.registerModel({
    modelId: "port.concentration",
    name: "Portfolio Concentration & HHI",
    category: "portfolio",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Herfindahl-Hirschman Index (HHI), Effective Number of Assets (N_eff), and Top-N weight concentration.",
    requiredInputs: ["weights"],
    optionalInputs: ["tickers"],
    outputMetrics: ["hhi", "effectiveAssets", "top1Weight", "top3Weight"],
    methodology: "HHI = sum(w_i^2); N_eff = 1 / HHI.",
    dependencies: []
}, runConcentration);

quantRegistry.registerModel({
    modelId: "port.risk_contrib",
    name: "Risk Decomposition & Euler Waterfall",
    category: "portfolio",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Marginal Contribution to Risk (MCR) and Component Contribution to Risk (CTR) with Euler identity.",
    requiredInputs: ["weights", "covMatrix"],
    optionalInputs: ["tickers"],
    outputMetrics: ["portfolioVolatility", "marginalRisk", "componentRisk", "percentageRisk", "waterfall"],
    methodology: "MCR_i = (Sigma * w)_i / sigma_p; CTR_i = w_i * MCR_i; Sum(CTR_i) == sigma_p.",
    dependencies: ["cov.sample"]
}, runRiskContribution);

quantRegistry.registerModel({
    modelId: "port.overlap",
    name: "ETF Holdings Overlap & Duplication Engine",
    category: "portfolio",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Weight intersection holdings overlap Overlap(A, B) = sum_i min(w_Ai, w_Bi) and duplicated holdings.",
    requiredInputs: ["holdingsA", "holdingsB"],
    outputMetrics: ["overlapPercentage", "duplicatedConstituentsCount", "largestDuplicatedExposure", "topDuplicatedHoldings"],
    methodology: "Weight Intersection Overlap: Overlap(A, B) = sum_i min(w_Ai, w_Bi) across look-through constituents.",
    dependencies: []
}, runOverlap);

quantRegistry.registerModel({
    modelId: "port.lookthrough",
    name: "Look-Through Exposure Aggregation Model",
    category: "portfolio",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Aggregates constituent company weights through multiple ETFs down to underlying single-stock exposures.",
    requiredInputs: ["etfWeights", "etfConstituents"],
    outputMetrics: ["uniqueSecuritiesCount", "top10LookthroughHoldings", "top10WeightSum", "lookthroughHhi", "effectiveNumberSecurities"],
    methodology: "Effective Exposure(Security_k) = sum_j [w(ETF_j) * w(Security_k in ETF_j)].",
    dependencies: []
}, runLookthrough);


// ============================================================================
// 5. REGISTER COVARIANCE & CORRELATION
// ============================================================================
quantRegistry.registerModel({
    modelId: "cov.sample",
    name: "Sample Covariance & Correlation Matrix",
    category: "covariance",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Annualized sample covariance matrix and Pearson correlation matrix with PSD verification.",
    requiredInputs: ["returnSeries"],
    optionalInputs: ["tickers", "tradingDays"],
    outputMetrics: ["covMatrix", "corrMatrix", "volatilities"],
    methodology: "S = 1/(T-1) * (R - mean)^T (R - mean) * 250; rho_ij = S_ij / (sigma_i * sigma_j).",
    dependencies: []
}, runSampleCovariance);

quantRegistry.registerModel({
    modelId: "cov.shrinkage",
    name: "Ledoit-Wolf Shrinkage Covariance",
    category: "covariance",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Shrinks empirical covariance matrix toward a constant-correlation target to ensure invertibility.",
    requiredInputs: ["covMatrix", "corrMatrix"],
    optionalInputs: ["shrinkageIntensity"],
    outputMetrics: ["shrunkCovMatrix", "shrinkageIntensity"],
    methodology: "Sigma_shrunk = delta * F + (1 - delta) * S.",
    dependencies: ["cov.sample"]
}, runShrinkageCovariance);

quantRegistry.registerModel({
    modelId: "cov.spearman",
    name: "Spearman Rank Correlation Matrix",
    category: "covariance",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Non-parametric monotonic rank correlation matrix, robust against outliers and non-linear dependencies (Spec §9.2).",
    requiredInputs: ["returnSeries"],
    optionalInputs: ["tickers"],
    outputMetrics: ["corrMatrix", "averageRankCorrelation"],
    methodology: "Pearson correlation on fractional rank vectors: r_s = cov(rg_X, rg_Y) / (sigma_rg_X * sigma_rg_Y).",
    dependencies: []
}, runSpearmanCorrelation);

quantRegistry.registerModel({
    modelId: "cov.ewma",
    name: "EWMA Exponentially Weighted Covariance",
    category: "covariance",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Exponentially weighted moving average covariance giving higher importance to recent market volatility shocks (Spec §10.3).",
    requiredInputs: ["returnSeries"],
    optionalInputs: ["tickers", "decayFactor", "tradingDays"],
    outputMetrics: ["covMatrix", "corrMatrix", "volatilities", "halfLifeDays"],
    methodology: "S_ij = sum w_k (r_ik - mu_i)(r_jk - mu_j) * 250 with exponential decay w_k = lambda^(T-1-k) (RiskMetrics lambda=0.94).",
    dependencies: []
}, runEwmaCovariance);

// ============================================================================
// 6. REGISTER OPTIMIZATION SOLVERS
// ============================================================================
quantRegistry.registerModel({
    modelId: "opt.min_variance",
    name: "Global Minimum Variance Optimizer",
    category: "optimization",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Solves for weights that minimize portfolio variance w^T Sigma w under long-only and regulatory constraints.",
    requiredInputs: ["covMatrix"],
    optionalInputs: ["constraints", "tickers"],
    outputMetrics: ["weights", "portfolioVolatility"],
    methodology: "argmin w^T Sigma w subject to sum(w) = 1, w >= 0.",
    dependencies: ["cov.sample"]
}, runMinVarianceOptimizer);

quantRegistry.registerModel({
    modelId: "opt.max_sharpe",
    name: "Tangency Portfolio (Max Sharpe)",
    category: "optimization",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Solves for the tangency portfolio maximizing Sharpe ratio under SARB 7.50% Rf.",
    requiredInputs: ["expectedReturns", "covMatrix"],
    optionalInputs: ["riskFreeRate", "constraints", "tickers"],
    outputMetrics: ["weights", "portfolioReturn", "portfolioVolatility", "sharpeRatio"],
    methodology: "argmax (w^T mu - R_f) / sqrt(w^T Sigma w).",
    dependencies: ["cov.sample", "ratio.sharpe"]
}, runMaxSharpeOptimizer);

quantRegistry.registerModel({
    modelId: "opt.risk_parity",
    name: "Equal Risk Contribution (Risk Parity)",
    category: "optimization",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Solves for allocations where each asset contributes an identical amount to portfolio volatility.",
    requiredInputs: ["covMatrix"],
    optionalInputs: ["constraints", "tickers"],
    outputMetrics: ["weights", "portfolioVolatility", "pctRiskContributions"],
    methodology: "Equal Risk Contribution: CTR_i == CTR_j for all i, j.",
    dependencies: ["cov.sample", "port.risk_contrib"]
}, runRiskParityOptimizer);

quantRegistry.registerModel({
    modelId: "opt.max_diversification",
    name: "Maximum Diversification Optimizer",
    category: "optimization",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Maximizes the Choueifaty Diversification Ratio (weighted component vol / portfolio vol).",
    requiredInputs: ["covMatrix"],
    optionalInputs: ["constraints", "tickers"],
    outputMetrics: ["weights", "portfolioVolatility", "diversificationRatio"],
    methodology: "argmax (w^T sigma) / sqrt(w^T Sigma w).",
    dependencies: ["cov.sample"]
}, runMaxDiversificationOptimizer);

quantRegistry.registerModel({
    modelId: "opt.black_litterman",
    name: "Black-Litterman Asset Allocation Solver",
    category: "optimization",
    tier: MODEL_TIER.PHASE_3,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Bayesian combination of CAPM equilibrium returns with subjective investor views and confidence scaling (Spec §30).",
    requiredInputs: ["covMatrix", "marketWeights"],
    optionalInputs: ["views", "riskAversion", "tau", "constraints", "tickers"],
    outputMetrics: ["posteriorReturns", "posteriorWeights", "priorReturns", "marketWeights", "activeTilts", "portfolioReturn", "portfolioVolatility"],
    methodology: "E[R] = [(tau*Sigma)^-1 + P^T*Omega^-1*P]^-1 * [(tau*Sigma)^-1*Pi + P^T*Omega^-1*Q] and optimal Bayesian weights.",
    dependencies: ["cov.sample"]
}, runBlackLitterman);

quantRegistry.registerModel({
    modelId: "opt.hrp",
    name: "Hierarchical Risk Parity (HRP)",
    category: "optimization",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Tree-clustering covariance allocation bypassing matrix inversion using quasi-diagonalization and recursive bisection.",
    requiredInputs: ["covMatrix"],
    dependencies: ["cov.sample"]
}, runHierarchicalRiskParityOptimizer);

quantRegistry.registerModel({
    modelId: "opt.cvar",
    name: "CVaR Tail-Risk Optimization",
    category: "optimization",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Portfolio allocation minimizing 95% Expected Shortfall (tail loss).",
    requiredInputs: ["assetReturns"],
    dependencies: ["risk.cvar"]
}, runCvarOptimizer);

quantRegistry.registerModel({
    modelId: "regime.analysis",
    name: "Historical Macro Regime Analysis",
    category: "regimes",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "10-regime macroeconomic performance and risk simulation (Bull/Bear, Inflation, Rates, ZAR, Commodities).",
    requiredInputs: ["allocations"],
    dependencies: []
}, evaluateRegimePerformance);

quantRegistry.registerModel({
    modelId: "factor.multi_factor",
    name: "Multi-Factor Exposure Analysis",
    category: "factors",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Standardised factor exposures across Value, Momentum, Quality, Size, Growth, and Low Volatility.",
    requiredInputs: ["allocations"],
    dependencies: []
}, calculatePortfolioFactorExposures);

quantRegistry.registerModel({
    modelId: "factor.pca",
    name: "Principal Component Analysis & Effective Dimensionality",
    category: "factors",
    tier: MODEL_TIER.PHASE_3,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Spectral decomposition of asset return covariance into orthogonal risk drivers and effective dimensionality N_eff (Spec §64-66).",
    requiredInputs: ["corrMatrix"],
    optionalInputs: ["covMatrix", "tickers"],
    outputMetrics: ["effectiveDimensions", "totalVariance", "conditionNumber", "dominantRiskShare", "components"],
    methodology: "Spectral decomposition via Jacobi rotations: N_eff = (sum lambda_i)^2 / sum(lambda_i^2).",
    dependencies: ["cov.sample"]
}, runPCA);


quantRegistry.registerModel({
    modelId: "attr.brinson",
    name: "Portfolio Return & Risk Attribution",
    category: "attribution",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Decomposes portfolio returns (asset, sector, ETF, currency) and Euler risk contribution.",
    requiredInputs: ["allocations"],
    dependencies: ["perf.total_return", "risk.volatility"]
}, calculatePortfolioAttribution);

quantRegistry.registerModel({
    modelId: "sim.monte_carlo",
    name: "Monte Carlo Wealth & Goal Simulator",
    category: "simulation",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Multi-trial parametric Geometric Brownian Motion (GBM) simulation with percentile fan curves and goal achievement odds.",
    requiredInputs: [],
    optionalInputs: ["initialCapital", "monthlyContribution", "years", "annualReturn", "annualVolatility", "targetGoal", "numSimulations"],
    outputMetrics: ["medianOutcome", "percentile10", "percentile25", "percentile75", "percentile90", "probabilityOfGoalSuccess", "probabilityOfCapitalPreservation"],
    methodology: "Parametric Geometric Brownian Motion (GBM) with deterministic Box-Muller normal sampling and monthly DCA contributions.",
    dependencies: []
}, runMonteCarlo);

quantRegistry.registerModel({
    modelId: "stress.scenarios",
    name: "Macroeconomic Stress Testing Engine",
    category: "stress",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Factor-shock stress testing under 6 historical/hypothetical macro regimes (SA crash, Global crash, ZAR drop, ZAR rally, Rate hike, Commodity slump).",
    requiredInputs: ["allocations"],
    optionalInputs: ["scenarioId", "etfCatalog"],
    outputMetrics: ["scenarioName", "portfolioImpactPercentage", "estimatedPortfolioDrawdown", "assetBreakdown"],
    methodology: "Factor-shock stress testing mapping portfolio constituents to macroeconomic asset class shock vectors.",
    dependencies: []
}, runStressScenario);

quantRegistry.registerModel({
    modelId: "rebalance.drift",
    name: "Portfolio Drift & Rebalance Engine",
    category: "rebalancing",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Evaluates constituent weight drift against target allocations and computes required two-way turnover.",
    requiredInputs: ["targetWeights", "currentWeights"],
    optionalInputs: ["threshold"],
    outputMetrics: ["maxDrift", "maxDriftTicker", "totalAbsDrift", "turnoverPct", "rebalanceRequired"],
    methodology: "Constituent weight drift D_i = w_{current, i} - w_{target, i} and two-way turnover = 0.5 * sum(|D_i|).",
    dependencies: []
}, runDrift);

quantRegistry.registerModel({
    modelId: "cost.analytics",
    name: "ETF Cost Analytics & Fee Drag Engine",
    category: "costs",
    tier: MODEL_TIER.MVP,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Calculates weighted Total Expense Ratio (TER), annual Rand drag, and multi-year cumulative lost compounding returns.",
    requiredInputs: ["allocations", "etfs"],
    optionalInputs: ["investmentAmount", "horizonYears", "grossReturn"],
    outputMetrics: ["weightedTerPercentage", "annualFeeDragRands", "netEstimatedReturn", "cumulativeFeeDragRands"],
    methodology: "Weighted TER calculation and multi-year compounded cost drag: V_gross(T) - V_net(T).",
    dependencies: []
}, runCostAnalytics);

quantRegistry.registerModel({
    modelId: "meta.disagreement",
    name: "Optimization Model Disagreement Engine",
    category: "meta",
    tier: MODEL_TIER.PHASE_3,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Cross-model allocation dispersion analysis: evaluates min-max spreads, divergence index, and consensus weights without black-box bias.",
    requiredInputs: ["modelAllocations"],
    outputMetrics: ["divergenceIndex", "modelsCompared", "assetAnalysis", "consensusPortfolio"],
    methodology: "Cross-model allocation dispersion analysis evaluating min-max spreads, pairwise Euclidean distance, and variance across solver specifications (Spec §86).",
    dependencies: []
}, runModelDisagreement);



quantRegistry.registerModel({
    modelId: "research.garch",
    name: "GARCH(1,1) Volatility Forecasting",
    category: "forecasting",
    tier: MODEL_TIER.RESEARCH,
    status: MODEL_LIFECYCLE.EXPERIMENTAL,
    description: "Generalized autoregressive conditional heteroskedasticity modeling time-varying volatility clustering and multi-step forward volatility term structures.",
    requiredInputs: ["returns"],
    optionalInputs: ["annualizationFactor", "forecastHorizon"],
    outputMetrics: ["currentConditionalVolAnnualized", "longRunVolAnnualized", "parameters", "shockHalfLifeTradingDays", "termStructureForecast"],
    methodology: "GARCH(1,1) quasi-maximum likelihood estimation: sigma_t^2 = omega + alpha * eps_{t-1}^2 + beta * sigma_{t-1}^2.",
    dependencies: ["risk.volatility"]
}, runGarch);

quantRegistry.registerModel({
    modelId: "research.hmm",
    name: "Hidden Markov Model Regime Detection",
    category: "regimes",
    tier: MODEL_TIER.RESEARCH,
    status: MODEL_LIFECYCLE.EXPERIMENTAL,
    description: "2-state Gaussian Hidden Markov Model estimating latent market regimes (Calm/Low-Vol vs Turbulent/High-Vol) with transition matrix and expected durations.",
    requiredInputs: ["returns"],
    optionalInputs: ["maxIterations", "tolerance", "annualizationFactor"],
    outputMetrics: ["currentRegime", "currentProbabilities", "transitionMatrix", "expectedDurationTradingDays", "regimeParameters"],
    methodology: "2-State Gaussian Hidden Markov Model with Baum-Welch Forward-Backward algorithm, state transition probabilities, and expected regime persistence duration.",
    dependencies: ["risk.volatility"]
}, runHmm);

quantRegistry.registerModel({

    modelId: "sim.sequence_risk",
    name: "Sequence-of-Returns Risk & Decumulation Engine",
    category: "simulation",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Evaluates retirement decumulation portfolios subject to periodic inflation-adjusted withdrawals and early-sequence drawdown shocks (Spec §34).",
    requiredInputs: ["initialCapital"],
    optionalInputs: ["annualWithdrawalRate", "inflationRate", "horizonYears", "annualReturn", "annualVolatility", "numTrials"],
    outputMetrics: ["depletionProbability", "survivalProbability", "medianTerminalWealth", "medianLongevityYears", "sequenceDivergence"],
    methodology: "Parametric Monte Carlo decumulation simulation modeling inflation-escalating monthly withdrawals against stochastic returns with sequence-of-returns divergence diagnostics.",
    dependencies: ["sim.monte_carlo"]
}, runSequenceRisk);

quantRegistry.registerModel({
    modelId: "risk.fx_hedging",
    name: "Currency Decomposition & FX Hedging Analytics",
    category: "risk",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Decomposes dual-currency ETF returns into local asset performance, ZAR exchange rate movement, and Interest Rate Parity synthetic hedging (Spec §37, §38).",
    requiredInputs: ["localReturns", "fxReturns"],
    optionalInputs: ["localRf", "zarRf", "annualizationFactor"],
    outputMetrics: ["unhedgedZarReturnAnnualized", "hedgedZarReturnAnnualized", "fxContributionReturn", "volatilityReductionPct", "correlationAssetVsCurrency"],
    methodology: "Dual-currency performance decomposition comparing unhedged ZAR total return against covered interest rate parity synthetic hedging.",
    dependencies: []
}, runFxHedgingAnalytics);

quantRegistry.registerModel({
    modelId: "factor.crowding",
    name: "Factor Crowding & Concentration Engine",
    category: "factors",
    tier: MODEL_TIER.PHASE_2,
    status: MODEL_LIFECYCLE.PRODUCTION,
    description: "Detects hidden portfolio factor concentration where ostensibly diversified ETFs share overlapping bets on the same systematic risk factors (Spec §60).",
    requiredInputs: ["allocations"],
    optionalInputs: ["etfFactorProfiles"],
    outputMetrics: ["portfolioFactorTilt", "crowdedFactors", "effectiveFactorBets", "factorCrowdingScore", "crowdingDiagnosis"],
    methodology: "Computes constituent-weighted net portfolio factor exposures, factor concentration Herfindahl index, and effective number of independent factor bets.",
    dependencies: ["factor.multi_factor"]
}, runFactorCrowding);

// Top-level ergonomic runner function
export const run = (modelId, inputs = {}, options = {}) => quantRegistry.run(modelId, inputs, options);


// Browser window exposure
if (typeof window !== "undefined") {
    window.QuantRegistry = quantRegistry;
    window.QuantOrchestrator = quantOrchestrator;
    window.QuantMatrix = matrix;
    window.QuantExport = quantExport;
    window.QuantEngine = {
        run,
        executeModel: (modelId, inputs, options) => quantRegistry.executeModel(modelId, inputs, options),
        registry: quantRegistry,
        matrix,
        orchestrator: quantOrchestrator,
        export: quantExport
    };
}

export {
    quantRegistry,
    quantOrchestrator,
    matrix,
    quantExport,
    createQuantResult,
    MODEL_TIER,
    MODEL_LIFECYCLE,
    MODEL_STATUS,
    DATA_CONFIDENCE
};


