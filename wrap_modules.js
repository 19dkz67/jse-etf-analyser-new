/**
 * wrap_modules.js
 * Wraps each extracted stub into a proper ES module file.
 * Replaces bare closure variable references with state.xxx imports.
 */
const fs = require("fs");
const path = require("path");

function readStub(name) {
    return fs.readFileSync(path.join(__dirname, name), "utf8");
}

function writeModule(relPath, content) {
    fs.writeFileSync(path.join(__dirname, relPath), content, "utf8");
    const lines = content.split("\n").length;
    console.log(`Written: ${relPath} (${lines} lines)`);
}

// ──────────────────────────────────────────────────────────────────────────
// OPTIMIZER MODULE
// ──────────────────────────────────────────────────────────────────────────
const optimizerStub = readStub("js/modules/_optimizer.stub.js");
const optimizerModule = `/**
 * js/modules/optimizer.js
 * Modern Portfolio Theory engine: Markowitz efficient frontier simulation,
 * optimizer checklist UI, and copy/paste weight utilities.
 *
 * Exports: populateOptimizerChecklist, runMarkowitzOptimization, setupRiskSlider,
 *          loadOptimizerWeightsIntoBuilder, copyOptimizerWeights,
 *          parseWeightsText, applyAllocationsToBuilder, promptManualPaste,
 *          pasteCopiedWeightsIntoBuilder, computeAiPortfolioData
 */
import { state, saveCustomAllocations } from '../core/state.js';
import { drawEfficientFrontier, showChartOverlay } from './chart.js';

// Expose module-level variables that the stub references as closures
// They are stored on state for cross-module visibility
let etfs;
let portfolios;
let selectedEtfs;
let customAllocations;
let optimizerFrontierPoints;
let optimizerOptimalPoint;
let optimizerMinVolPoint;
let optimizerCurrentPoint;
let optimizerSelectedTickers;
let optimizerResultsTickers;
let optimizerSimulations;
let optimizerOptimalWeights;
let optimizerMinVolWeights;
let optimizerCurrentWeights;

// Re-exported callbacks injected from backtester module
let _populateBuilderSelectOptions = null;
let _renderCustomSliders = null;
let _recalculateCustomPortfolio = null;

export function initOptimizerCallbacks({ populate, renderSliders, recalculate }) {
    _populateBuilderSelectOptions = populate;
    _renderCustomSliders = renderSliders;
    _recalculateCustomPortfolio = recalculate;
}

function syncState() {
    etfs = state.etfs;
    portfolios = state.portfolios;
    selectedEtfs = state.selectedEtfs;
    customAllocations = state.customAllocations;
    optimizerFrontierPoints = state.optimizerFrontierPoints;
    optimizerOptimalPoint = state.optimizerOptimalPoint;
    optimizerMinVolPoint = state.optimizerMinVolPoint;
    optimizerCurrentPoint = state.optimizerCurrentPoint;
    optimizerSelectedTickers = state.optimizerSelectedTickers;
    optimizerResultsTickers = state.optimizerResultsTickers;
    optimizerSimulations = state.optimizerSimulations;
    optimizerOptimalWeights = state.optimizerOptimalWeights;
    optimizerMinVolWeights = state.optimizerMinVolWeights;
    optimizerCurrentWeights = state.optimizerCurrentWeights;
}

// ── Extracted body ─────────────────────────────────────────────────────────
${optimizerStub.replace(/\/\/ AUTO-EXTRACTED STUB.*\n\/\/ TODO.*\n\n/, '')}

// ── Sync state mutations back after each exported call ─────────────────────
function writeback() {
    state.optimizerFrontierPoints = optimizerFrontierPoints;
    state.optimizerOptimalPoint = optimizerOptimalPoint;
    state.optimizerMinVolPoint = optimizerMinVolPoint;
    state.optimizerCurrentPoint = optimizerCurrentPoint;
    state.optimizerSelectedTickers = optimizerSelectedTickers;
    state.optimizerResultsTickers = optimizerResultsTickers;
    state.optimizerSimulations = optimizerSimulations;
    state.optimizerOptimalWeights = optimizerOptimalWeights;
    state.optimizerMinVolWeights = optimizerMinVolWeights;
    state.optimizerCurrentWeights = optimizerCurrentWeights;
    state.customAllocations = customAllocations;
}
`;
writeModule("js/modules/_optimizer_wrapped.js", optimizerModule);

console.log("Wrapping complete.");
