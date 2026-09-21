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
    runJensenAlpha
} from "./models/ratios/ratios.js";

import { runConcentration } from "./models/portfolio/concentration.js";
import { runRiskContribution } from "./models/portfolio/riskContribution.js";
import { runSampleCovariance, runShrinkageCovariance } from "./models/covariance/covariance.js";
import {
    runMinVarianceOptimizer,
    runMaxSharpeOptimizer,
    runRiskParityOptimizer,
    runMaxDiversificationOptimizer
} from "./models/optimization/optimizers.js";
import { runHierarchicalRiskParityOptimizer, runCvarOptimizer } from "./models/optimization/hrp.js";
import { evaluateRegimePerformance, evaluateAllRegimes } from "./models/regime/regimeAnalysis.js";
import { calculatePortfolioFactorExposures, calculateEtfFactorExposures } from "./models/factors/factorAnalysis.js";
import { calculatePortfolioAttribution } from "./models/attribution/portfolioAttribution.js";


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

// ============================================================================
// 7. REGISTER PHASE 3 & ADVANCED SPECIFICATION ENTRIES (CATALOG ONLY)
// ============================================================================
quantRegistry.registerModel({
    modelId: "opt.black_litterman",
    name: "Black-Litterman Asset Allocation",
    category: "optimization",
    tier: MODEL_TIER.PHASE_3,
    status: MODEL_LIFECYCLE.EXPERIMENTAL,
    description: "Bayesian combination of market equilibrium expected returns with investor views and confidence intervals.",
    requiredInputs: ["marketEquilibriumReturns", "covMatrix", "views", "viewConfidences"],
    dependencies: ["cov.sample"]
});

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
    modelId: "research.garch",
    name: "GARCH(1,1) Volatility Forecasting",
    category: "forecasting",
    tier: MODEL_TIER.ADVANCED,
    status: MODEL_LIFECYCLE.RESEARCH,
    description: "Generalized autoregressive conditional heteroskedasticity modeling time-varying volatility clustering.",
    requiredInputs: ["returns"],
    dependencies: ["risk.volatility"]
});

quantRegistry.registerModel({
    modelId: "research.hmm",
    name: "Hidden Markov Model Regime Detection",
    category: "regimes",
    tier: MODEL_TIER.ADVANCED,
    status: MODEL_LIFECYCLE.RESEARCH,
    description: "Latent state market regime identification (Bull, Bear, Crisis, High-Vol) with transition matrix.",
    requiredInputs: ["returns", "volatility"],
    dependencies: ["risk.volatility"]
});

// Browser window exposure
if (typeof window !== "undefined") {
    window.QuantRegistry = quantRegistry;
    window.QuantOrchestrator = quantOrchestrator;
    window.QuantMatrix = matrix;
}

export {
    quantRegistry,
    quantOrchestrator,
    matrix,
    createQuantResult,
    MODEL_TIER,
    MODEL_LIFECYCLE,
    MODEL_STATUS,
    DATA_CONFIDENCE
};
