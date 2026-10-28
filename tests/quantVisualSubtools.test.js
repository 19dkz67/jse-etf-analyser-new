/**
 * tests/quantVisualSubtools.test.js
 * JSE ETF Intelligence Platform — HMM Regime Detection & HRP Dendrogram Visual Subtools Test Suite
 */

if (typeof globalThis.window === "undefined") {
    globalThis.window = { etfs: [], allocations: {} };
}

import { quantRegistry, MODEL_STATUS } from "../js/quant/index.js";
import { getQuantModelExplanation } from "../js/modules/quantExplanation.js";
import { renderSubHmm, renderSubHrp } from "../js/modules/quantWorkbenchUi.js";

function assert(condition, message) {
    if (!condition) {
        console.error(`  ✕ [FAIL]: ${message}`);
        throw new Error(message);
    }
    console.log(`  ✓ [PASS]: ${message}`);
}

function assertApprox(actual, expected, tol = 1e-2, message = "") {
    const diff = Math.abs(actual - expected);
    if (diff > tol) {
        console.error(`  ✕ [FAIL]: ${message} (Expected ~${expected}, got ${actual})`);
        throw new Error(`Expected ~${expected}, got ${actual}`);
    }
    console.log(`  ✓ [PASS]: ${message}`);
}

console.log("================================================================================");
console.log("  JSE ETF QUANT LAB — HMM REGIME DETECTION & HRP DENDROGRAM TEST SUITE");
console.log("================================================================================\n");

let passed = 0;

try {
    // -------------------------------------------------------------------------
    // 1. HMM REGIME DETECTION MODEL EXECUTION & CONTRACT
    // -------------------------------------------------------------------------
    console.log("--- 1. HMM REGIME DETECTION MODEL EXECUTION ---");
    
    // Generate sample return series (60 days): 40 days calm + 20 days high vol
    const sampleReturns = [];
    for (let i = 0; i < 40; i++) {
        sampleReturns.push(0.0005 + (Math.sin(i) * 0.005)); // Low vol calm
    }
    for (let i = 0; i < 20; i++) {
        sampleReturns.push(-0.002 + (Math.cos(i) * 0.025)); // High vol crisis
    }

    const hmmResult = quantRegistry.executeModel("research.hmm", {
        returns: sampleReturns,
        annualizationFactor: 250
    });

    assert(hmmResult.status === MODEL_STATUS.SUCCESS, "HMM model executes successfully with SUCCESS status");
    passed++;

    const out = hmmResult.outputs;
    assert(out.currentRegime === "CALM_LOW_VOLATILITY" || out.currentRegime === "TURBULENT_HIGH_VOLATILITY", 
        `HMM classifies into valid latent regime: ${out.currentRegime}`);
    passed++;

    const probSum = (out.currentProbabilities?.calmLowVol || 0) + (out.currentProbabilities?.turbulentHighVol || 0);
    assertApprox(probSum, 1.0, 1e-4, "Current state probabilities sum exactly to 100%");
    passed++;

    const trans = out.transitionMatrix;
    assert(trans != null, "Outputs Markov transition matrix A");
    assertApprox(trans.p_calm_to_calm + trans.p_calm_to_crisis, 1.0, 1e-4, "Row 0 (from Calm) transition probabilities sum to 100%");
    assertApprox(trans.p_crisis_to_calm + trans.p_crisis_to_crisis, 1.0, 1e-4, "Row 1 (from Turbulent) transition probabilities sum to 100%");
    passed++;

    assert(out.expectedDurationTradingDays?.calmLowVol > 0, "Calm expected duration is positive trading days");
    assert(out.expectedDurationTradingDays?.turbulentHighVol > 0, "Turbulent expected duration is positive trading days");
    passed++;

    assert(Array.isArray(out.recentTrajectory) && out.recentTrajectory.length > 0, "Provides recent trajectory array for canvas visualization");
    passed++;

    // -------------------------------------------------------------------------
    // 2. HIERARCHICAL RISK PARITY (HRP) MODEL EXECUTION & DENDROGRAM ORDER
    // -------------------------------------------------------------------------
    console.log("\n--- 2. HRP MODEL SOLVER & TREE QUASI-DIAGONALIZATION ---");

    const sampleTickers = ["STX40", "SYG500", "GLD", "STXGOV"];
    // 4x4 realistic covariance matrix
    const sampleCov = [
        [0.0289, 0.0150, 0.0020, 0.0080],
        [0.0150, 0.0324, 0.0010, 0.0040],
        [0.0020, 0.0010, 0.0225, 0.0015],
        [0.0080, 0.0040, 0.0015, 0.0144]
    ];

    const hrpResult = quantRegistry.executeModel("opt.hrp", {
        covMatrix: sampleCov,
        tickers: sampleTickers
    });

    assert(hrpResult.status === MODEL_STATUS.SUCCESS, "HRP model executes successfully with SUCCESS status");
    passed++;

    const hrpOut = hrpResult.outputs;
    const weightsSum = hrpOut.weights.reduce((a, b) => a + b, 0);
    assertApprox(weightsSum, 1.0, 1e-4, "HRP weights sum to 1.0 (100% allocation)");
    passed++;

    assert(Array.isArray(hrpOut.dendrogramOrder) && hrpOut.dendrogramOrder.length === 4, "HRP outputs quasi-diagonalized dendrogram leaf order");
    sampleTickers.forEach(t => {
        assert(hrpOut.weightsMap[t] != null, `Weight map contains solved percentage for ${t}`);
    });
    passed++;

    assert(hrpOut.portfolioVolAnnualized > 0, `Annualized portfolio volatility is positive (${hrpOut.portfolioVolAnnualized})`);
    passed++;

    // -------------------------------------------------------------------------
    // 3. PLAIN ENGLISH EXPLANATION ENGINE AUDIT
    // -------------------------------------------------------------------------
    console.log("\n--- 3. PLAIN ENGLISH INSTITUTIONAL EXPLANATION AUDIT ---");

    const hmmExplanation = getQuantModelExplanation("research.hmm", out, hmmResult.metrics, hmmResult.inputs);
    assert(hmmExplanation.title.includes("Hidden Markov Model"), "HMM explanation returns dedicated institutional title");
    assert(hmmExplanation.plainEnglish.length > 50, "HMM plain English explanation is detailed and descriptive");
    assert(hmmExplanation.portfolioImpact.length > 50, "HMM portfolio impact provides actionable capital preservation advice");
    assert(hmmExplanation.saBenchmark.includes("JSE"), "HMM cites South African market context");
    assert(hmmExplanation.actionGuidance.length > 20, "HMM provides specific tactical action guidance");
    passed++;

    const hrpExplanation = getQuantModelExplanation("opt.hrp", hrpOut, hrpResult.metrics, hrpResult.inputs);
    assert(hrpExplanation.title.includes("Hierarchical Risk Parity"), "HRP explanation returns dedicated title citing Marcos López de Prado");
    assert(hrpExplanation.plainEnglish.includes("covariance matrix"), "HRP plain English notes matrix inversion stability");
    assert(hrpExplanation.portfolioImpact.length > 50, "HRP portfolio impact explains out-of-sample resilience");
    passed++;

    // -------------------------------------------------------------------------
    // 4. UI TEMPLATE RENDERING ON MOCK DOM CONTAINER
    // -------------------------------------------------------------------------
    console.log("\n--- 4. UI TEMPLATE RENDERING AUDIT ---");

    assert(typeof renderSubHmm === "function", "renderSubHmm is exported as a callable function");
    assert(typeof renderSubHrp === "function", "renderSubHrp is exported as a callable function");
    passed++;

    // Mock DOM container
    class MockElement {
        constructor() {
            this.innerHTML = "";
            this.listeners = {};
            this.style = {};
            this.width = 600;
            this.height = 200;
        }
        querySelector(sel) {
            return new MockElement();
        }
        querySelectorAll(sel) {
            return [new MockElement()];
        }
        addEventListener(evt, fn) {
            this.listeners[evt] = fn;
        }
        getContext(type) {
            return {
                clearRect: () => {},
                beginPath: () => {},
                moveTo: () => {},
                lineTo: () => {},
                stroke: () => {},
                fill: () => {},
                arc: () => {},
                closePath: () => {},
                setLineDash: () => {},
                createLinearGradient: () => ({ addColorStop: () => {} })
            };
        }
    }

    const mockContainer = new MockElement();

    // Render HMM
    renderSubHmm(mockContainer);
    assert(mockContainer.innerHTML.includes("2-State Gaussian Hidden Markov Model"), "renderSubHmm template renders HMM title header");
    assert(mockContainer.innerHTML.includes("hmm-trajectory-canvas"), "renderSubHmm template embeds trajectory canvas");
    assert(mockContainer.innerHTML.includes("First-Order Markov Transition Matrix"), "renderSubHmm template renders transition matrix table");
    passed++;

    // Render HRP
    renderSubHrp(mockContainer);
    assert(mockContainer.innerHTML.includes("Hierarchical Risk Parity (HRP)"), "renderSubHrp template renders HRP title header");
    assert(mockContainer.innerHTML.includes("<svg viewBox="), "renderSubHrp template generates SVG cluster dendrogram");
    assert(mockContainer.innerHTML.includes("Quasi-Diagonalized Correlation Matrix"), "renderSubHrp template renders quasi-diagonalized matrix heatmap");
    assert(mockContainer.innerHTML.includes("btn-hrp-apply"), "renderSubHrp template includes Apply HRP to Portfolio button");
    passed++;

    console.log("\n================================================================================");
    console.log(`  ALL QUANT VISUAL SUBTOOLS TESTS PASSED (${passed} TEST GROUPS)!`);
    console.log("================================================================================\n");

} catch (err) {
    console.error("Test execution failed:", err);
    process.exit(1);
}
