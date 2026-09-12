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

    console.log("\n================================================================================");
    console.log(`  MODEL REGISTRY RESULTS: ${passed} PASSED, 0 FAILED`);
    console.log("================================================================================\n");

} catch (err) {
    console.error(`Test execution halted: ${err.message}`);
    process.exit(1);
}
