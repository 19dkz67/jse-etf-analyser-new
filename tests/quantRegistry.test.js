/**
 * tests/quantRegistry.test.js
 * JSE ETF Intelligence Platform — Central Model Registry & Quant Result Standard Tests
 */

import { quantRegistry, quantOrchestrator, MODEL_TIER, MODEL_STATUS } from "../js/quant/index.js";

function assert(condition, message) {
    if (!condition) {
        console.error(`  FAIL: ${message}`);
        throw new Error(message);
    }
    console.log(`  PASS: ${message}`);
}

function assertApprox(actual, expected, tol = 1e-3, message = "") {
    const diff = Math.abs(actual - expected);
    if (diff > tol) {
        console.error(`  FAIL: ${message} (Expected ~${expected}, got ${actual})`);
        throw new Error(`Expected ~${expected}, got ${actual}`);
    }
    console.log(`  PASS: ${message} (Expected ~${expected}, got ${actual})`);
}

console.log("================================================================================");
console.log("  JSE ETF QUANTITATIVE PLATFORM — MODEL REGISTRY & STANDARD TEST SUITE");
console.log("================================================================================\n");

let passed = 0;

try {
    // 1. Registry Catalogue Completeness
    const allModels = quantRegistry.listModels();
    assert(allModels.length >= 20, `Registry contains complete model catalogue (Found: ${allModels.length} models)`);
    passed++;

    // 2. Filter Models by Category
    const riskModels = quantRegistry.listModels({ category: "risk" });
    assert(riskModels.length >= 5, `Risk category contains >= 5 models (Found: ${riskModels.length})`);
    const optModels = quantRegistry.listModels({ category: "optimization" });
    assert(optModels.length >= 4, `Optimization category contains >= 4 models (Found: ${optModels.length})`);
    passed++;

    // 3. Filter Models by Tier
    const mvpModels = quantRegistry.listModels({ tier: MODEL_TIER.MVP });
    assert(mvpModels.length >= 10, `Tier 1 MVP models >= 10 (Found: ${mvpModels.length})`);
    const phase2Models = quantRegistry.listModels({ tier: MODEL_TIER.PHASE_2 });
    assert(phase2Models.length >= 5, `Phase 2 models >= 5 (Found: ${phase2Models.length})`);
    passed++;

    // 4. Dependency Graph Traversal
    const sharpeDeps = quantRegistry.getDependencyGraph("ratio.sharpe");
    assert(sharpeDeps.includes("perf.cagr") && sharpeDeps.includes("risk.volatility"), "Dependency graph for ratio.sharpe includes perf.cagr and risk.volatility");
    passed++;

    // 5. Input Validation & Insufficient Data Handling
    const missingResult = quantRegistry.executeModel("perf.cagr", { startPrice: 100 }); // missing endPrice and years
    assert(missingResult.status === MODEL_STATUS.INSUFFICIENT_DATA, "Registry intercepts missing required inputs with INSUFFICIENT_DATA status");
    assert(missingResult.warnings.length > 0, "Missing input warning message generated");
    passed++;

    // 6. Quant Result Standard Schema Conformance
    const cagrResult = quantRegistry.executeModel("perf.cagr", {
        startPrice: 100,
        endPrice: 200,
        years: 5
    });

    assert(cagrResult.modelId === "perf.cagr", "Result contains valid modelId");
    assert(cagrResult.modelVersion === "1.0.0", "Result contains semantic modelVersion");
    assert(cagrResult.status === MODEL_STATUS.SUCCESS, "Result status is 'success'");
    assert(cagrResult.inputs && cagrResult.inputs.startPrice === 100, "Result encapsulates validated inputs");
    assert(cagrResult.outputs && typeof cagrResult.outputs.cagr === "number", "Result outputs contains numerical cagr");
    assert(cagrResult.assumptions && cagrResult.assumptions.annualizationFactor === 250, "Result declares standard assumptions (250 JSE days)");
    assert(cagrResult.dataQuality && cagrResult.dataQuality.confidence === "HIGH", "Result contains dataQuality grade");
    assert(typeof cagrResult.methodology === "string" && cagrResult.methodology.length > 10, "Result contains transparent methodology description");
    assert(typeof cagrResult.calculatedAt === "string", "Result contains ISO timestamp provenance");
    assertApprox(cagrResult.outputs.cagr, 0.1487, 1e-3, "Doubling in 5 years CAGR is ~14.87%");
    passed++;

    // 7. Test Capture Ratios execution
    const assetRet = [0.02, -0.01, 0.03, -0.02, 0.015, -0.005];
    const benchRet = [0.01, -0.02, 0.02, -0.01, 0.010, -0.010];
    const captureResult = quantRegistry.executeModel("perf.capture_ratios", {
        assetReturns: assetRet,
        benchmarkReturns: benchRet
    });
    assert(captureResult.status === MODEL_STATUS.SUCCESS, "Capture ratios executed successfully");
    assert(captureResult.outputs.upsideCapture > 0, "Upside capture is positive");
    assert(captureResult.outputs.downsideCapture > 0, "Downside capture is positive");
    passed++;

    // 8. Test Ulcer Index execution
    const testPrices = [100, 105, 110, 95, 90, 100, 108, 115];
    const ulcerResult = quantRegistry.executeModel("risk.ulcer_index", {
        prices: testPrices,
        cagr: 0.12,
        riskFreeRate: 0.075
    });
    assert(ulcerResult.status === MODEL_STATUS.SUCCESS, "Ulcer Index executed successfully");
    assert(ulcerResult.outputs.ulcerIndex > 0, "Ulcer Index is positive during drawdown period");
    assert(ulcerResult.outputs.martinRatio !== null, "Martin Ratio calculated against SARB 7.5% Rf");
    passed++;

    // 9. Test VaR & CVaR execution through Registry
    const retSeries = [-0.03, -0.025, -0.015, -0.008, -0.002, 0.001, 0.005, 0.01, 0.012, 0.018, 0.022, 0.025];
    const varResult = quantRegistry.executeModel("risk.var", { returns: retSeries, confidence: 0.95 });
    const cvarResult = quantRegistry.executeModel("risk.cvar", { returns: retSeries, confidence: 0.95 });

    assert(varResult.outputs.historicalVaR > 0, "Historical VaR 95% is positive");
    assert(cvarResult.outputs.cvar >= varResult.outputs.historicalVaR, "CVaR (Expected Shortfall) is >= VaR threshold");
    passed++;

    // 10. Test Concentration & HHI execution
    const concResult = quantRegistry.executeModel("port.concentration", {
        weights: [0.4, 0.3, 0.2, 0.1],
        tickers: ["STX40", "SYG500", "STXWDM", "NFEMOM"]
    });
    assert(concResult.outputs.hhi > 0, "HHI is positive");
    assertApprox(concResult.outputs.hhi, 0.16 + 0.09 + 0.04 + 0.01, 1e-4, "HHI matches analytical sum of squared weights (0.30)");
    assertApprox(concResult.outputs.effectiveAssets, 1 / 0.30, 1e-2, "Effective assets equals 1 / 0.30 = 3.33");
    passed++;

    // 11. Test Risk Parity & Max Diversification Solvers
    const cov = [
        [0.04, 0.01, 0.005],
        [0.01, 0.06, 0.015],
        [0.005, 0.015, 0.08]
    ];
    const rpResult = quantRegistry.executeModel("opt.risk_parity", { covMatrix: cov });
    assert(rpResult.status === MODEL_STATUS.SUCCESS, "Risk Parity optimizer executes successfully");
    assertApprox(rpResult.outputs.weights.reduce((a, b) => a + b, 0), 1.0, 1e-4, "Risk Parity weights sum to 1.0");

    const maxDivResult = quantRegistry.executeModel("opt.max_diversification", { covMatrix: cov });
    assert(maxDivResult.status === MODEL_STATUS.SUCCESS, "Max Diversification optimizer executes successfully");
    assert(maxDivResult.outputs.diversificationRatio >= 1.0, "Diversification ratio is >= 1.0");
    passed++;

    // 12. Test Orchestrator Pipeline & Cache
    const pipelineData = {
        holdings: [
            { ticker: "STX40", weight: 0.5, prices: [100, 102, 101, 103, 105, 104, 106, 108] },
            { ticker: "SYG500", weight: 0.5, prices: [100, 101, 103, 104, 106, 107, 109, 110] }
        ],
        riskFreeRate: 0.075
    };
    const pipelineOut = quantOrchestrator.runPortfolioPipeline(pipelineData);
    assert(pipelineOut.tickers.length === 2, "Orchestrator pipeline processed 2 assets");
    assert(pipelineOut.covariance && pipelineOut.covariance.status === MODEL_STATUS.SUCCESS, "Orchestrator cached and shared covariance matrix");
    assert(pipelineOut.riskContribution && pipelineOut.riskContribution.outputs.waterfall.length === 2, "Orchestrator produced risk waterfall table");
    assert(pipelineOut.concentration.outputs.effectiveAssets > 0, "Orchestrator produced concentration metrics");
    passed++;

    // 13. Test Win/Loss Analytics Execution (Spec §4.7)
    const winLossRes = quantRegistry.executeModel("perf.win_loss", {
        returns: [0.01, -0.005, 0.02, 0.015, -0.01, 0.008, -0.004, 0.012]
    });
    assert(winLossRes.status === MODEL_STATUS.SUCCESS, "Win/loss model executes successfully");
    assert(winLossRes.outputs.winRate > 0.5, "Win rate is > 50% for favorable test sequence");
    assert(winLossRes.outputs.profitFactor > 1.0, "Profit factor > 1.0");
    passed++;

    // 14. Test Tail Risk Execution (Spec §5.9)
    const tailRes = quantRegistry.executeModel("risk.tail_risk", {
        returns: [-0.05, -0.02, -0.01, 0.005, 0.01, 0.015, 0.02, -0.005, 0.008, 0.012, -0.018]
    });
    assert(tailRes.status === MODEL_STATUS.SUCCESS, "Tail risk model executes successfully");
    assert(typeof tailRes.outputs.skewness === "number", "Calculated Fisher-Pearson skewness");
    assert(typeof tailRes.outputs.excessKurtosis === "number", "Calculated excess kurtosis");
    passed++;

    // 15. Test Sterling & Burke Ratios (Spec §6.4, §6.5)
    const sterlingRes = quantRegistry.executeModel("ratio.sterling", {
        annualReturn: 0.16,
        maxDrawdown: -0.22,
        riskFreeRate: 0.075
    });
    assert(sterlingRes.status === MODEL_STATUS.SUCCESS, "Sterling ratio model executes successfully");
    assert(sterlingRes.outputs.sterling > 0, "Sterling ratio is positive");

    const burkeRes = quantRegistry.executeModel("ratio.burke", {
        annualReturn: 0.16,
        ulcerIndex: 0.045,
        riskFreeRate: 0.075
    });
    assert(burkeRes.status === MODEL_STATUS.SUCCESS, "Burke ratio model executes successfully");
    assert(burkeRes.outputs.burke > 0, "Burke ratio is positive");
    passed++;

    // 16. Test ETF Overlap & Look-Through (Spec §14, §15)
    const overlapRes = quantRegistry.executeModel("port.overlap", {
        holdingsA: { "NPN": 25, "CFR": 15, "PRX": 10, "FSR": 10 },
        holdingsB: { "NPN": 20, "CFR": 20, "SBK": 10, "FSR": 10 }
    });
    assert(overlapRes.status === MODEL_STATUS.SUCCESS, "Overlap model executes successfully");
    assertApprox(overlapRes.outputs.overlapPercentage, 75.0, 1.0, "Overlap percentage is 75.0% on normalized basis");


    const lookthroughRes = quantRegistry.executeModel("port.lookthrough", {
        etfWeights: { "STX40": 50, "SYG500": 50 },
        etfConstituents: {
            "STX40": { "NPN": 20, "CFR": 16, "PRX": 10 },
            "SYG500": { "AAPL": 14, "MSFT": 12, "NVDA": 10 }
        }
    });
    assert(lookthroughRes.status === MODEL_STATUS.SUCCESS, "Look-through model executes successfully");
    assert(lookthroughRes.outputs.uniqueSecuritiesCount === 6, "Found 6 unique look-through securities");
    passed++;

    // 17. Test Monte Carlo Simulation (Spec §32, §33)
    const mcRes = quantRegistry.executeModel("sim.monte_carlo", {
        initialCapital: 100000,
        monthlyContribution: 5000,
        years: 5,
        annualReturn: 0.12,
        annualVolatility: 0.15,
        targetGoal: 500000,
        numSimulations: 500
    });
    assert(mcRes.status === MODEL_STATUS.SUCCESS, "Monte Carlo simulation executes successfully");
    assert(mcRes.outputs.medianOutcome > 100000, "Median outcome exceeds initial capital");
    assert(mcRes.outputs.probabilityOfGoalSuccess >= 0, "Calculated goal probability");
    passed++;

    // 18. Test Stress Scenarios (Spec §44, §45)
    const stressRes = quantRegistry.executeModel("stress.scenarios", {
        allocations: { "STX40": 60, "GLD": 40 },
        scenarioId: "sa_equity_crash"
    });
    assert(stressRes.status === MODEL_STATUS.SUCCESS, "Stress testing executes successfully");
    assert(typeof stressRes.outputs.portfolioImpactPercentage === "number", "Calculated stress drawdown impact");
    passed++;

    // 19. Test Drift & Cost Analytics (Spec §48, §49, §57, §58)
    const driftRes = quantRegistry.executeModel("rebalance.drift", {
        targetWeights: { "STX40": 50, "SYG500": 50 },
        currentWeights: { "STX40": 62, "SYG500": 38 },
        threshold: 5.0
    });
    assert(driftRes.status === MODEL_STATUS.SUCCESS, "Drift engine executes successfully");
    assert(driftRes.outputs.rebalanceRequired === true, "Drift of 12% triggers rebalance alert");

    const costRes = quantRegistry.executeModel("cost.analytics", {
        allocations: { "STX40": 50, "SYG500": 50 },
        etfs: [
            { ticker: "STX40", ter: 0.10 },
            { ticker: "SYG500", ter: 0.20 }
        ],
        investmentAmount: 100000,
        horizonYears: 10
    });
    assert(costRes.status === MODEL_STATUS.SUCCESS, "Cost analytics executes successfully");
    assertApprox(costRes.outputs.weightedTerPercentage, 0.15, 1e-3, "Weighted TER is 0.15%");
    passed++;

    // 20. Test Model Disagreement Engine (Spec §86, §87)
    const disagreeRes = quantRegistry.executeModel("meta.disagreement", {
        modelAllocations: {
            "MaxSharpe": { "STX40": 70, "SYG500": 20, "GLD": 10 },
            "RiskParity": { "STX40": 35, "SYG500": 30, "GLD": 35 },
            "MinVariance": { "STX40": 20, "SYG500": 20, "GLD": 60 }
        }
    });
    assert(disagreeRes.status === MODEL_STATUS.SUCCESS, "Model disagreement engine executes successfully");
    assert(disagreeRes.outputs.divergenceIndex > 0, "Divergence index is positive");
    assert(typeof disagreeRes.metrics.explanation === "string", "Generates human-readable model disagreement explanation");
    passed++;

    // 21. Test Spearman Rank Correlation (Spec §9.2)
    const s1 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const s2 = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20]; // Monotonic perfect rank
    const s3 = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]; // Inverted rank
    const spearmanRes = quantRegistry.executeModel("cov.spearman", {
        returnSeries: [s1, s2, s3],
        tickers: ["AssetA", "AssetB", "AssetC"]
    });
    assert(spearmanRes.status === MODEL_STATUS.SUCCESS, "Spearman rank correlation executes successfully");
    assertApprox(spearmanRes.outputs.corrMatrix[0][1], 1.0, 1e-3, "Perfect monotonic series has rank correlation 1.0");
    assertApprox(spearmanRes.outputs.corrMatrix[0][2], -1.0, 1e-3, "Inverted series has rank correlation -1.0");
    passed++;

    // 22. Test EWMA Covariance (Spec §10.3)
    const rA = [0.01, -0.02, 0.015, -0.01, 0.03, -0.04, 0.02, 0.01, -0.005, 0.02];
    const rB = [0.005, -0.015, 0.02, -0.008, 0.025, -0.035, 0.018, 0.008, -0.002, 0.015];
    const ewmaRes = quantRegistry.executeModel("cov.ewma", {
        returnSeries: [rA, rB],
        tickers: ["ETF_A", "ETF_B"],
        decayFactor: 0.94
    });
    assert(ewmaRes.status === MODEL_STATUS.SUCCESS, "EWMA covariance executes successfully");
    assert(ewmaRes.outputs.halfLifeDays > 0, "Calculated half-life for lambda 0.94");
    assert(ewmaRes.metrics.isPositiveSemiDefinite === true, "EWMA covariance is positive semi-definite");
    passed++;

    // 23. Test Black-Litterman Solver (Spec §30)
    const mockCov = [
        [0.04, 0.01],
        [0.01, 0.09]
    ];
    const blRes = quantRegistry.executeModel("opt.black_litterman", {
        covMatrix: mockCov,
        marketWeights: [0.60, 0.40],
        tickers: ["STX40", "SYG500"],
        riskAversion: 2.5,
        tau: 0.05,
        views: [
            { assetA: "STX40", expectedReturn: 0.14, confidence: 0.80 }
        ]
    });
    assert(blRes.status === MODEL_STATUS.SUCCESS, "Black-Litterman solver executes successfully");
    assert(blRes.outputs.posteriorReturns.length === 2, "Posterior returns vector produced");
    assert(blRes.outputs.posteriorWeights.length === 2, "Posterior weights vector produced");
    assertApprox(blRes.outputs.posteriorWeights.reduce((a, b) => a + b, 0), 1.0, 1e-3, "Posterior weights sum to 100%");
    passed++;

    // 24. Test PCA & Effective Dimensionality (Spec §64, §65, §66)
    const corrMat = [
        [1.0, 0.8, 0.2],
        [0.8, 1.0, 0.1],
        [0.2, 0.1, 1.0]
    ];
    const pcaRes = quantRegistry.executeModel("factor.pca", {
        corrMatrix: corrMat,
        tickers: ["STX40", "SYG500", "GLD"]
    });
    assert(pcaRes.status === MODEL_STATUS.SUCCESS, "PCA model executes successfully");
    assert(pcaRes.outputs.components.length === 3, "3 principal components extracted");
    assert(pcaRes.outputs.effectiveDimensions > 0 && pcaRes.outputs.effectiveDimensions <= 3, "Effective dimensionality N_eff in (0, 3]");
    assert(pcaRes.outputs.dominantRiskShare > 50, "Dominant principal component explains >50% variance");
    passed++;

    // 25. Test GARCH(1,1) Volatility Forecasting (Spec §41, §42, §117)
    // Generate simulated returns with heteroskedastic volatility clustering
    const garchReturns = [];
    let vol = 0.01;
    for (let i = 0; i < 120; i++) {
        if (i % 25 === 0) vol = vol === 0.01 ? 0.025 : 0.01; // volatility regime shifts
        const sign = (i % 2 === 0) ? 1 : -1;
        garchReturns.push(sign * vol * (0.8 + 0.4 * ((i * 17) % 10) / 10));
    }
    const garchRes = quantRegistry.executeModel("research.garch", {
        returns: garchReturns
    }, { forecastHorizon: 15 });
    assert(garchRes.status === MODEL_STATUS.SUCCESS, "GARCH(1,1) model executes successfully");
    assert(garchRes.outputs.parameters.persistence > 0 && garchRes.outputs.parameters.persistence < 1, "GARCH persistence is stationary (< 1.0)");
    assert(garchRes.outputs.currentConditionalVolAnnualized > 0, "Current conditional volatility is positive");
    assert(garchRes.outputs.termStructureForecast.length === 15, "15-day forward term structure generated");
    passed++;

    // 26. Test 2-State Hidden Markov Model (Spec §40, §117)
    const hmmRes = quantRegistry.executeModel("research.hmm", {
        returns: garchReturns
    });
    assert(hmmRes.status === MODEL_STATUS.SUCCESS, "HMM Regime Detection executes successfully");
    assert(hmmRes.outputs.currentProbabilities.calmLowVol + hmmRes.outputs.currentProbabilities.turbulentHighVol > 0.99, "State probabilities sum to 100%");
    assert(hmmRes.outputs.expectedDurationTradingDays.calmLowVol >= 1, "Calm regime expected duration >= 1 day");
    assert(hmmRes.outputs.expectedDurationTradingDays.turbulentHighVol >= 1, "Crisis regime expected duration >= 1 day");
    passed++;

    // 27. Test Quant Data Snapshot & Export Engine (Spec §97, §110)
    import("../js/quant/core/export.js").then(({ createQuantSnapshot, exportMatrixToCsv, exportQuantResultJson }) => {
        const snap = createQuantSnapshot({ universe: ["STX40", "GLD"] });
        assert(snap.snapshotId.startsWith("SNAP-"), "Snapshot ID correctly generated");
        assert(snap.universeSize === 2, "Snapshot records universe size");

        const csv = exportMatrixToCsv([[1.0, 0.5], [0.5, 1.0]], ["STX40", "GLD"], "Correlation");
        assert(csv.includes("STX40") && csv.includes("1.000000"), "Matrix formatted to CSV");

        const jsonStr = exportQuantResultJson(pcaRes);
        assert(jsonStr.includes("factor.pca"), "QuantResult formatted to JSON");
    });
    passed++;

    // 28. Test quantRegistry.run & top-level run function
    import("../js/quant/index.js").then(({ run }) => {
        const directRes = quantRegistry.run("perf.cagr", { startPrice: 100, endPrice: 150, years: 3 });
        assert(directRes.status === MODEL_STATUS.SUCCESS, "quantRegistry.run alias executes successfully");
        const topRunRes = run("perf.cagr", { startPrice: 100, endPrice: 150, years: 3 });
        assert(topRunRes.status === MODEL_STATUS.SUCCESS, "Top-level run function executes successfully");
        assertApprox(directRes.outputs.cagr, topRunRes.outputs.cagr, 1e-6, "Registry run and top-level run match");
    });
    passed++;

    // 29. Test Sequence-of-Returns Risk & Decumulation Simulation (Spec §34, §35)
    const seqRiskRes = quantRegistry.executeModel("sim.sequence_risk", {
        initialCapital: 2000000,
        annualWithdrawalRate: 0.05,
        inflationRate: 0.045,
        horizonYears: 25,
        annualReturn: 0.095,
        annualVolatility: 0.14,
        numTrials: 500
    });
    assert(seqRiskRes.status === MODEL_STATUS.SUCCESS, "Sequence-of-returns model executes successfully");
    assert(typeof seqRiskRes.outputs.depletionProbability === "number", "Calculated capital depletion probability");
    assertApprox(seqRiskRes.outputs.survivalProbability + seqRiskRes.outputs.depletionProbability, 1.0, 1e-6, "Survival + depletion = 1.0");
    assert(seqRiskRes.outputs.sequenceDivergence && seqRiskRes.outputs.sequenceDivergence.divergenceRatio >= 0, "Evaluated adverse vs favorable early sequence divergence");
    passed++;

    // 30. Test FX Hedging & Currency Decomposition (Spec §37, §38)
    const mockLocal = [0.01, -0.015, 0.02, 0.005, -0.01, 0.012, -0.008, 0.015, 0.003, -0.02, 0.01, -0.005, 0.02, 0.015, -0.01, 0.008, -0.004, 0.012, 0.005, -0.015];
    const mockFx = [-0.008, 0.012, -0.015, -0.002, 0.01, -0.009, 0.007, -0.012, -0.005, 0.018, -0.008, 0.004, -0.015, -0.01, 0.009, -0.006, 0.005, -0.01, -0.004, 0.012];
    const fxHedgeRes = quantRegistry.executeModel("risk.fx_hedging", {
        localReturns: mockLocal,
        fxReturns: mockFx
    }, { localRf: 0.045, zarRf: 0.075, annualizationFactor: 250 });
    assert(fxHedgeRes.status === MODEL_STATUS.SUCCESS, "FX hedging model executes successfully");
    assert(typeof fxHedgeRes.outputs.unhedgedZarReturnAnnualized === "number", "Calculated annualized unhedged ZAR return");
    assert(typeof fxHedgeRes.outputs.hedgedZarReturnAnnualized === "number", "Calculated synthetic hedged ZAR return");
    assert(typeof fxHedgeRes.outputs.volatilityReductionPct === "number", "Calculated volatility impact of currency hedging");
    assert(fxHedgeRes.assumptions.hedgingMechanism.includes("Interest Rate Parity"), "Hedging methodology complies with Interest Rate Parity");
    passed++;

    // 31. Test Factor Crowding & Concentration Engine (Spec §60)
    const crowdingRes = quantRegistry.executeModel("factor.crowding", {
        allocations: { "STX40": 40, "SYG500": 30, "STXWDM": 20, "GLD": 10 }
    });
    assert(crowdingRes.status === MODEL_STATUS.SUCCESS, "Factor crowding model executes successfully");
    assert(crowdingRes.outputs.effectiveFactorBets > 0 && crowdingRes.outputs.effectiveFactorBets <= 6, "Effective factor bets N_factors in [1, 6]");
    assert(typeof crowdingRes.outputs.factorCrowdingScore === "number", "Calculated factor crowding score");
    assert(typeof crowdingRes.outputs.crowdingDiagnosis === "string", "Generated transparent factor crowding diagnosis");
    passed++;

    console.log("\n================================================================================");
    console.log(`  MODEL REGISTRY RESULTS: ${passed} PASSED, 0 FAILED`);
    console.log("================================================================================\n");


} catch (err) {
    console.error(`Test execution halted: ${err.message}`);
    process.exit(1);
}


