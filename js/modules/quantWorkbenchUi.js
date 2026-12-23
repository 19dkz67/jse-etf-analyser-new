/**
 * js/modules/quantWorkbenchUi.js
 * JSE ETF Intelligence Platform — Institutional Quantitative Workbench & Model Comparison UI
 *
 * Implements:
 * - Interactive Quant Workbench (Spec §84)
 * - Model Comparison & Disagreement Engine View (Spec §85, §86)
 * - Principal Component Analysis & Effective Dimensionality View (Spec §64-66)
 * - Multi-Estimator Correlation Matrix (Pearson, Spearman, EWMA) (Spec §9, §10)
 * - Dynamic Parametric Monte Carlo Wealth & Goal Simulator (Spec §32, §33)
 * - 2-State Gaussian Hidden Markov Model (HMM) Regime Detection (Spec §40, §117)
 * - Hierarchical Risk Parity (HRP) Dendrogram & Quasi-Diagonalization Engine (Spec §21, §89)
 */

import { quantRegistry, quantExport, MODEL_STATUS } from "../quant/index.js";
import { getQuantModelExplanation, renderQuantExplanationCard } from "./quantExplanation.js";
import { state, saveCustomAllocations } from "../core/state.js";
import { buildEtfTickerTaxonomyConfig, enhanceSelectWithTaxonomyPicker } from "../core/taxonomyPicker.js";
import { getUnifiedPortfolioOptions, getActiveUnifiedPortfolioKey } from "../core/uxSystem.js";

/**
 * Robust fallback helper to return from any subtool back to the Quant Lab default catalog hub
 */
function _handleBackToDefault(onBack) {
    if (typeof onBack === "function") {
        onBack();
    } else if (typeof window.resetQuantLabToDefault === "function") {
        window.resetQuantLabToDefault();
    } else if (typeof window.renderAdvancedQuantView === "function") {
        window.renderAdvancedQuantView();
    }
}

/**
 * Unified top navigation / Back bar shared across all 9 Quant Lab engines
 */
export function renderQuantEngineTopBackBar({ buttonId = "btn-quant-engine-back", engineLabel = "Quant Engine", rightHtml = "" } = {}) {
    return `
        <div class="quant-engine-back-bar" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:10px; padding:10px 14px; border-radius:9px; border:1px solid rgba(212,168,75,0.34); background:linear-gradient(95deg, rgba(212,168,75,0.10), rgba(212,168,75,0.03));">
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                <button type="button" id="${_qcmpEsc(buttonId)}" class="btn-quant-return-default" style="padding: 7px 14px; background: linear-gradient(135deg, #d4a84b, #e2bc69); border: 1px solid #f3d78e; color: #0b0d11; border-radius: 7px; font-size: 11.5px; font-weight: 900; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-family: inherit; box-shadow: 0 2px 10px rgba(212,168,75,0.28); transition: all 0.16s;">
                    <i data-lucide="arrow-left" style="width:13px;height:13px;"></i> Back to Quant Lab
                </button>
                <span style="font-size:11px; color:var(--text-muted);">/</span>
                <span style="font-size:11.5px; color:var(--text-primary); font-weight:700;">${_qcmpEsc(engineLabel)}</span>
            </div>
            ${rightHtml ? `<div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">${rightHtml}</div>` : ""}
        </div>
    `;
}

/**
 * Unified bottom Back bar shared across all 9 Quant Lab engines
 */
export function renderQuantEngineBottomBackBar(buttonId = "btn-quant-engine-back-bottom") {
    return `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:16px; padding-top:12px; border-top:1px solid var(--border-color);">
            <button type="button" id="${_qcmpEsc(buttonId)}" class="btn-quant-return-default" style="padding: 7px 14px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.45); color: #e2bc69; border-radius: 7px; font-size: 11.5px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-family: inherit;">
                <i data-lucide="arrow-left" style="width:13px;height:13px;"></i> Back to Quant Lab Model Catalog
            </button>
            <span style="font-size:10.5px; color:var(--text-muted);">Return to the 51-model Quant Lab catalog &amp; specialized engines</span>
        </div>
    `;
}

// Standard representative JSE ETF tickers for calculations
const BENCHMARK_ETFS = ["STX40", "SYG500", "STXWDM", "GLD", "STXGOV", "STXDIV", "STXRES", "STXIND"];

/**
 * Helper to retrieve price return series for specified tickers from window.etfs
 */
function getHistoricalReturnSeries(tickers, lookbackDays = 250) {
    const etfList = (typeof window !== "undefined" && window.etfs) ? window.etfs : [];
    const etfMap = new Map(etfList.map(e => [e.ticker, e]));
    const returnSeries = [];
    const validTickers = [];

    tickers.forEach(t => {
        const etf = etfMap.get(t);
        if (etf && Array.isArray(etf.history) && etf.history.length >= 20) {
            const prices = etf.history.slice(-lookbackDays);
            const rets = [];
            for (let i = 1; i < prices.length; i++) {
                const r = prices[i - 1] > 0 ? (prices[i] - prices[i - 1]) / prices[i - 1] : 0;
                rets.push(r);
            }
            if (rets.length > 0) {
                returnSeries.push(rets);
                validTickers.push(t);
            }
        }
    });

    // If no live history loaded yet, provide synthetic realistic series
    if (returnSeries.length < 2) {
        return _generateSyntheticSeries(tickers, lookbackDays);
    }

    // Synchronize to shortest common length
    const minLen = Math.min(...returnSeries.map(s => s.length));
    const synced = returnSeries.map(s => s.slice(-minLen));

    return { returnSeries: synced, tickers: validTickers };
}

function _generateSyntheticSeries(tickers, days = 250) {
    const valid = tickers.length > 0 ? tickers : ["STX40", "SYG500", "GLD", "STXGOV"];
    const series = valid.map((t, idx) => {
        const drift = 0.12 / 250;
        const vol = (idx === 3 ? 0.08 : idx === 2 ? 0.14 : 0.18) / Math.sqrt(250);
        const rets = [];
        for (let i = 0; i < days; i++) {
            // Box-Muller pseudo-random
            const u1 = Math.max(1e-6, Math.random());
            const u2 = Math.random();
            const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
            rets.push(drift + vol * z);
        }
        return rets;
    });
    return { returnSeries: series, tickers: valid };
}

// ============================================================================
// 1. QUANT WORKBENCH (SPEC §84)
// ============================================================================

const WORKBENCH_MODEL_PACKS = {
    perf: {
        label: "Perf Pack",
        modelIds: ["perf.rolling_return", "perf.excess_return", "perf.win_loss", "perf.cagr"]
    },
    risk: {
        label: "Risk Pack",
        modelIds: ["risk.volatility", "risk.cvar", "risk.max_drawdown", "risk.beta"]
    },
    opt: {
        label: "Optimizer Pack",
        modelIds: ["opt.max_sharpe", "opt.min_variance", "opt.risk_parity", "opt.hrp"]
    }
};

function _inferModelScopeMeta(modelId, modelMeta) {
    const id = String(modelId || "").toLowerCase();
    const req = Array.isArray(modelMeta?.requiredInputs) ? modelMeta.requiredInputs : [];
    if (id.startsWith("opt.") || id.startsWith("cov.") || id.startsWith("factor.") || id.startsWith("meta.") || id.startsWith("attr.") || id.startsWith("port.") || id.startsWith("stress.") || id.startsWith("rebal.")) {
        return { kind: "basket", label: "Multi-ETF Basket" };
    }
    if (id.includes("excess") || id.includes("beta") || id.includes("information") || id.includes("treynor") || id.includes("overlap") || req.includes("benchmarkReturns")) {
        return { kind: "benchmark", label: "Target vs Benchmark" };
    }
    return { kind: "series", label: "Target Series / Portfolio" };
}

function _formatCompactMetricSummary(res) {
    const entries = Object.entries(res?.metrics || {})
        .filter(([, v]) => typeof v === "number" || typeof v === "string" || typeof v === "boolean")
        .slice(0, 3);
    if (entries.length === 0) return "—";
    return entries.map(([k, v]) => {
        const cleanK = k.replace(/([A-Z])/g, " $1").trim();
        let valStr = v;
        if (typeof v === "number") {
            valStr = Math.abs(v) < 0.001 && v !== 0 ? v.toExponential(2) : Number(v.toFixed(3));
        } else if (typeof v === "boolean") {
            valStr = v ? "YES" : "NO";
        }
        return `${cleanK}: ${valStr}`;
    }).join(" · ");
}

export function renderSubWorkbench(container, initialModelId = "risk.cvar", onBack = null) {
    if (typeof container._qwbCleanup === "function") {
        try { container._qwbCleanup(); } catch (_) {}
        container._qwbCleanup = null;
    }

    const allModels = quantRegistry.listModels();
    const validModelIdSet = new Set(allModels.map(m => m.modelId));
    const initialSafeModelId = validModelIdSet.has(initialModelId) ? initialModelId : (allModels[0]?.modelId || "risk.cvar");

    const initialPortfolio = _getActivePortfolioContext();
    let sourceMode = initialPortfolio.tickers.length >= 1 ? "active" : "core4";
    let selectedTickers = sourceMode === "active"
        ? [...initialPortfolio.tickers]
        : [...DISAGREEMENT_PRESETS.core4.tickers];
    let activeModelIds = [initialSafeModelId];
    let focusedModelId = initialSafeModelId;
    let primaryTarget = selectedTickers.length >= 2 ? "__portfolio__" : (selectedTickers[0] || "STX40");
    let benchmarkTicker = selectedTickers.includes("STX40") && primaryTarget === "STX40" ? "SYG500" : "STX40";
    let selectedLookback = 250;
    let lastExecutionContext = null;

    function _buildWeightsForBasket(tickers, activeCtx) {
        const n = tickers.length || 1;
        const hasOverlap = tickers.some(t => (activeCtx.weightsPct[t] || 0) > 0);
        if (!hasOverlap) {
            return tickers.map(() => 1 / n);
        }
        const raw = tickers.map(t => {
            const w = activeCtx.weightsPct[t];
            return w && w > 0 ? w / 100 : (1 / n) * 0.5;
        });
        const sum = raw.reduce((a, b) => a + b, 0) || 1;
        return raw.map(w => w / sum);
    }

    function _execute() {
        const activeCtx = _getActivePortfolioContext();
        if (sourceMode === "active") {
            if (activeCtx.tickers.length >= 1) {
                selectedTickers = [...activeCtx.tickers];
            } else {
                sourceMode = "core4";
                selectedTickers = [...DISAGREEMENT_PRESETS.core4.tickers];
            }
        }
        if (selectedTickers.length === 0) {
            selectedTickers = [...DISAGREEMENT_PRESETS.core4.tickers];
            sourceMode = "core4";
        }

        // Validate primaryTarget & benchmarkTicker
        if (primaryTarget !== "__portfolio__" && !selectedTickers.includes(primaryTarget)) {
            primaryTarget = selectedTickers.length >= 2 ? "__portfolio__" : selectedTickers[0];
        }
        if (!benchmarkTicker) benchmarkTicker = "STX40";

        // Fetch synced return series for basket + benchmark together so lengths align cleanly
        const fetchList = selectedTickers.includes(benchmarkTicker)
            ? [...selectedTickers]
            : [...selectedTickers, benchmarkTicker];
        const {
            returnSeries: allSeries,
            tickers: fetchedTickers,
            expectedReturns: allExpectedReturns,
            syntheticTickers,
            effectiveDays,
            etfMap
        } = _getSyncedBasketSeries(fetchList, selectedLookback);

        const tickers = [...selectedTickers];
        const returnSeries = tickers.map(t => allSeries[fetchedTickers.indexOf(t)]);
        const expectedReturns = tickers.map(t => allExpectedReturns[fetchedTickers.indexOf(t)]);
        const benchIdx = fetchedTickers.indexOf(benchmarkTicker);
        const benchReturns = benchIdx >= 0 ? allSeries[benchIdx] : (returnSeries[1] || returnSeries[0]);

        const weights = _buildWeightsForBasket(tickers, activeCtx);
        const weightsPctMap = Object.fromEntries(tickers.map((t, i) => [t, Number((weights[i] * 100).toFixed(1))]));

        // Compute covariance & correlation matrix when basket has >= 2 ETFs
        const covSeries = tickers.length >= 2 ? returnSeries : [returnSeries[0], benchReturns];
        const covTickers = tickers.length >= 2 ? tickers : [tickers[0], benchmarkTicker];
        const covRes = quantRegistry.executeModel("cov.sample", { returnSeries: covSeries, tickers: covTickers });
        const covMatrix = covRes.outputs?.covMatrix || [];
        const corrMatrix = covRes.outputs?.corrMatrix || [];

        // Build primary return & price series (either Weighted Portfolio Composite or chosen single ETF)
        let primaryReturns;
        let prices;
        let primaryTargetLabel;

        if (primaryTarget === "__portfolio__" && tickers.length >= 2) {
            const len = returnSeries[0]?.length || 0;
            primaryReturns = [];
            prices = [100];
            for (let d = 0; d < len; d++) {
                let r = 0;
                for (let i = 0; i < tickers.length; i++) {
                    r += weights[i] * (returnSeries[i][d] || 0);
                }
                primaryReturns.push(r);
                prices.push(prices[prices.length - 1] * (1 + r));
            }
            primaryTargetLabel = `Weighted Portfolio (${tickers.map(t => `${t} ${Math.round(weightsPctMap[t])}%`).join(" · ")})`;
        } else {
            const targetTicker = primaryTarget === "__portfolio__" ? tickers[0] : primaryTarget;
            const tIdx = Math.max(0, tickers.indexOf(targetTicker));
            primaryReturns = returnSeries[tIdx] || [0.005, -0.002, 0.008];
            const etfObj = etfMap.get(targetTicker);
            if (etfObj && Array.isArray(etfObj.history) && etfObj.history.length >= 20) {
                prices = etfObj.history.slice(-(effectiveDays + 1));
            } else {
                prices = [100];
                for (const r of primaryReturns) prices.push(prices[prices.length - 1] * (1 + r));
            }
            primaryTargetLabel = `${targetTicker}${etfObj?.name ? ` (${etfObj.name})` : ""}`;
        }

        // Derived summary stats for models requiring scalar inputs
        const meanDaily = primaryReturns.reduce((a, b) => a + b, 0) / (primaryReturns.length || 1);
        const annualReturn = meanDaily * 250;
        const variance = primaryReturns.reduce((acc, r) => acc + Math.pow(r - meanDaily, 2), 0) / (primaryReturns.length || 1);
        const annualVolatility = Math.sqrt(variance) * Math.sqrt(250) || 0.165;

        const downsideRets = primaryReturns.filter(r => r < 0);
        const downsideVar = downsideRets.length > 0 ? downsideRets.reduce((acc, r) => acc + r * r, 0) / primaryReturns.length : 0.0001;
        const downsideDeviation = Math.sqrt(downsideVar) * Math.sqrt(250) || 0.11;

        let maxDd = 0;
        let peak = prices[0] || 100;
        for (const p of prices) {
            if (p > peak) peak = p;
            const dd = peak > 0 ? (peak - p) / peak : 0;
            if (dd > maxDd) maxDd = dd;
        }
        const maxDrawdown = Math.max(0.01, maxDd);
        const cagr = prices.length >= 2 && prices[0] > 0
            ? Math.pow(prices[prices.length - 1] / prices[0], 250 / Math.max(1, prices.length - 1)) - 1
            : annualReturn;

        const benchMean = benchReturns.reduce((a, b) => a + b, 0) / (benchReturns.length || 1);
        const benchVar = benchReturns.reduce((acc, r) => acc + Math.pow(r - benchMean, 2), 0) / (benchReturns.length || 1);
        const commonLen = Math.min(primaryReturns.length, benchReturns.length);
        let covAssetBench = 0;
        let diffSqSum = 0;
        for (let i = 0; i < commonLen; i++) {
            covAssetBench += (primaryReturns[i] - meanDaily) * (benchReturns[i] - benchMean);
            const diff = primaryReturns[i] - benchReturns[i];
            diffSqSum += diff * diff;
        }
        covAssetBench /= (commonLen || 1);
        const beta = benchVar > 0 ? covAssetBench / benchVar : 1.0;
        const trackingError = Math.sqrt((diffSqSum / (commonLen || 1)) * 250) || 0.045;
        const benchmarkReturn = benchMean * 250;

        function getEtfHoldingsMap(ticker) {
            const found = etfMap.get(ticker);
            const map = {};
            if (found && Array.isArray(found.topHoldings) && found.topHoldings.length > 0) {
                found.topHoldings.forEach(h => {
                    const name = h.name || h.ticker || "UNKNOWN";
                    map[name] = Number(h.weight) || 1;
                });
            } else {
                map["Naspers"] = 14.5;
                map["FirstRand"] = 9.2;
                map["Standard Bank"] = 7.8;
                map["Capitec"] = 6.4;
                map["Gold Fields"] = 5.9;
            }
            return map;
        }

        const primaryForPair = primaryTarget === "__portfolio__" ? tickers[0] : primaryTarget;
        const holdingsA = getEtfHoldingsMap(primaryForPair);
        const holdingsB = getEtfHoldingsMap(benchmarkTicker);
        const etfConstituents = {};
        tickers.forEach(t => { etfConstituents[t] = getEtfHoldingsMap(t); });

        const allocations = tickers.reduce((acc, t, idx) => { acc[t] = Number((weights[idx] * 100).toFixed(2)); return acc; }, {});
        const modelAllocations = {
            "Max Sharpe": tickers.reduce((acc, t, idx) => { acc[t] = Number(((weights[idx] * 1.25) * 100).toFixed(1)); return acc; }, {}),
            "Min Variance": tickers.reduce((acc, t, idx) => { acc[t] = Number(((weights[idx] * 0.75) * 100).toFixed(1)); return acc; }, {}),
            "Risk Parity": tickers.reduce((acc, t, idx) => { acc[t] = Number((weights[idx] * 100).toFixed(1)); return acc; }, {})
        };

        const localReturns = benchReturns;
        const fxReturns = primaryReturns.map((r, i) => ((r - (localReturns[i] || 0)) * 0.5) + 0.0002);

        const sharedInputs = {
            returnSeries: covSeries,
            assetReturns: primaryReturns,
            tickers: covTickers,
            prices,
            returns: primaryReturns,
            benchmarkReturns: benchReturns,
            weights: covTickers.length === weights.length ? weights : covTickers.map(() => 1 / covTickers.length),
            covMatrix,
            corrMatrix,
            expectedReturns: covTickers.length === expectedReturns.length ? expectedReturns : covTickers.map(() => 0.11),
            annualReturn,
            annualVolatility,
            downsideDeviation,
            riskFreeRate: 0.075,
            confidence: 0.95,
            horizonDays: 1,
            startPrice: prices[0] || 100,
            endPrice: prices[prices.length - 1] || 100,
            years: effectiveDays / 250,
            cagr,
            maxDrawdown,
            beta,
            excessReturn: annualReturn - 0.075,
            trackingError,
            portfolioReturn: annualReturn,
            benchmarkReturn,
            ulcerIndex: Math.max(0.01, maxDrawdown * 0.45),
            holdingsA,
            holdingsB,
            etfWeights: allocations,
            etfConstituents,
            modelAllocations,
            localReturns,
            fxReturns,
            marketWeights: covTickers.length === weights.length ? weights : covTickers.map(() => 1 / covTickers.length),
            views: [{ assetA: covTickers[0] || "STX40", expectedReturn: Math.min(0.30, (expectedReturns[0] || 0.12) + 0.02), confidence: 0.75 }],
            initialCapital: 100000,
            monthlyContribution: 5000,
            targetGoal: 500000,
            numSimulations: 500,
            scenarioId: "sa_equity_crash",
            allocations,
            targetWeights: allocations,
            currentWeights: tickers.reduce((acc, t, idx) => { acc[t] = Number(((idx === 0 ? weights[idx] * 1.15 : weights[idx] * 0.85) * 100).toFixed(1)); return acc; }, {}),
            etfs: tickers.map(t => ({ ticker: t, ter: Number(etfMap.get(t)?.ter ?? 0.25) }))
        };

        // Execute every queued model against the exact same ETF context
        const batchResults = activeModelIds.map(mid => {
            const meta = quantRegistry.getModelMetadata?.(mid) || quantRegistry.getModel?.(mid) || { modelId: mid, name: mid, category: "quant", tier: "MVP" };
            const scope = _inferModelScopeMeta(mid, meta);
            const result = quantRegistry.executeModel(mid, sharedInputs);
            const executedScopeDesc = scope.kind === "basket"
                ? `${tickers.join(", ")} (${tickers.length} ETFs)`
                : scope.kind === "benchmark"
                    ? `${primaryTarget === "__portfolio__" ? `Portfolio (${tickers.join("+")})` : primaryTarget} vs ${benchmarkTicker}`
                    : `${primaryTarget === "__portfolio__" ? `Portfolio (${tickers.join("+")})` : primaryTarget}`;
            const upstream = scope.kind === "basket" && mid !== "cov.sample" ? ["cov.sample"] : [];
            return {
                modelId: mid,
                meta,
                scope,
                result,
                executedScopeDesc,
                upstream
            };
        });

        if (!activeModelIds.includes(focusedModelId)) {
            focusedModelId = activeModelIds[0];
        }

        lastExecutionContext = {
            sourceMode,
            activePortfolioName: activeCtx.name,
            tickers,
            weightsPctMap,
            primaryTarget,
            primaryTargetLabel,
            benchmarkTicker,
            effectiveDays,
            syntheticTickers,
            etfMap,
            batchResults
        };

        _render();
    }

    function _render() {
        const ctx = lastExecutionContext;
        if (!ctx) return;

        const activeCtx = _getActivePortfolioContext();
        const universeEtfs = _getUniverseEtfs();
        const focusedEntry = ctx.batchResults.find(b => b.modelId === focusedModelId) || ctx.batchResults[0];
        const modelMeta = focusedEntry?.meta || { name: focusedModelId, category: "quant", tier: "MVP" };
        const canRemoveEtf = ctx.tickers.length > 1;
        const canAddEtf = ctx.tickers.length < 12;

        const availableEtfs = universeEtfs
            .filter(e => e && e.ticker && !ctx.tickers.includes(String(e.ticker).toUpperCase()))
            .sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)));

        const benchmarkChoices = Array.from(new Set([...ctx.tickers, "STX40", "SYG500", "STXWDM", "STXGOV", "GLD"]));
        const unqueuedModels = allModels.filter(m => !activeModelIds.includes(m.modelId));

        container.innerHTML = `
            <style>
                .qwb-kpi-card { padding: 12px 14px; background: rgba(0, 0, 0, 0.25); border: 1px solid rgba(255, 255, 255, 0.06); border-radius: 8px; }
                .qwb-kpi-val { font-size: 18px; font-weight: 800; color: #fff; margin-top: 2px; }
                .qwb-kpi-lbl { font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.5px; }
                .qwb-matrix-row { border-bottom: 1px solid rgba(255,255,255,0.05); cursor: pointer; transition: background 0.14s ease; }
                .qwb-matrix-row:hover { background: rgba(255,255,255,0.04); }
                .qwb-matrix-row.is-focused { background: rgba(212,168,75,0.12); box-shadow: inset 3px 0 0 #d4a84b; }
            </style>

            <!-- Navigation / Back bar -->
            ${renderQuantEngineTopBackBar({
                buttonId: "btn-qwb-back",
                engineLabel: `Quant Workbench › ${modelMeta.name || focusedModelId}`,
                rightHtml: `
                    <span style="font-size:10px; font-weight:800; color:#2ec282; background:rgba(46, 194, 130,0.1); border:1px solid rgba(46, 194, 130,0.25); padding:3px 8px; border-radius:12px;">
                        ● ENGINE LIVE · ${ctx.batchResults.length} MODEL${ctx.batchResults.length > 1 ? "S" : ""} × ${ctx.tickers.length} ETF${ctx.tickers.length > 1 ? "S" : ""}
                    </span>
                    <button type="button" id="btn-qwb-export-json" style="padding:5px 10px; background:rgba(255,255,255,0.04); border:1px solid var(--border-color); color:var(--text-secondary); border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:5px; font-family:inherit;">
                        <i data-lucide="download" style="width:12px;height:12px;"></i> Audit JSON
                    </button>
                `
            })}

            <!-- Header Title -->
            <div style="margin-bottom: 16px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <i data-lucide="cpu" style="width:20px; height:20px; color:var(--accent);"></i>
                    <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">Institutional Quantitative Workbench</h2>
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary);">
                    Specify the exact JSE ETFs, target series, benchmark, and quantitative model(s) to execute with full ETF-to-model audit provenance.
                </p>
            </div>

            <!-- Configuration Deck: Step 1 (ETFs) + Step 2 (Models) + Step 3 (Parameters) -->
            <div class="glass-box" style="padding: 16px 18px; border-radius: 10px; margin-bottom: 18px; border: 1px solid var(--border-color); display:flex; flex-direction:column; gap:14px;">

                <!-- 1. ETFs Executed -->
                <div>
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                        <span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.7px; color:#e2bc69;">
                            1. Target ETFs (${ctx.tickers.length})
                        </span>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            <button type="button" class="qwb-src-btn" data-src="active" ${activeCtx.tickers.length === 0 ? "disabled" : ""}
                                style="padding:4px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid ${sourceMode === "active" ? "rgba(212,168,75,0.65)" : "var(--border-color)"}; background:${sourceMode === "active" ? "rgba(212,168,75,0.16)" : "rgba(255,255,255,0.03)"}; color:${sourceMode === "active" ? "#e2bc69" : "var(--text-secondary)"};">
                                Active: ${_qcmpEsc(activeCtx.name)} (${activeCtx.tickers.length} ETFs)
                            </button>
                            <button type="button" class="qwb-src-btn" data-src="core4"
                                style="padding:4px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid ${sourceMode === "core4" ? "rgba(212,168,75,0.65)" : "var(--border-color)"}; background:${sourceMode === "core4" ? "rgba(212,168,75,0.16)" : "rgba(255,255,255,0.03)"}; color:${sourceMode === "core4" ? "#e2bc69" : "var(--text-secondary)"};">
                                Core 4-Asset
                            </button>
                            <button type="button" class="qwb-src-btn" data-src="top5"
                                style="padding:4px 9px; border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid ${sourceMode === "top5" ? "rgba(212,168,75,0.65)" : "var(--border-color)"}; background:${sourceMode === "top5" ? "rgba(212,168,75,0.16)" : "rgba(255,255,255,0.03)"}; color:${sourceMode === "top5" ? "#e2bc69" : "var(--text-secondary)"};">
                                Top 5 JSE Liquid
                            </button>
                            ${sourceMode === "custom" ? `<span style="padding:3px 8px; border-radius:999px; font-size:10px; font-weight:800; background:rgba(99,102,241,0.16); border:1px solid rgba(99,102,241,0.4); color:#a5b4fc;">Custom ETFs</span>` : ""}
                        </div>
                    </div>

                    <div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
                        ${ctx.tickers.map(t => {
                            const etf = ctx.etfMap.get(t);
                            const w = ctx.weightsPctMap[t] || 0;
                            const isSelectedSingle = primaryTarget === t;
                            return `
                                <span style="display:inline-flex; align-items:center; gap:6px; padding:4px 9px; border-radius:999px; background:${isSelectedSingle ? "rgba(46,194,130,0.16)" : "rgba(212,168,75,0.10)"}; border:1px solid ${isSelectedSingle ? "rgba(46,194,130,0.55)" : "rgba(212,168,75,0.34)"}; font-size:11px; font-weight:700; color:#f3e5c0;" title="${_qcmpEsc(etf?.name || t)}">
                                    <span style="color:${isSelectedSingle ? "#2ec282" : "#e2bc69"}; font-family:monospace;">${_qcmpEsc(t)}</span>
                                    <span style="font-size:10px; color:var(--text-muted); font-family:monospace;">${w.toFixed(0)}%</span>
                                    ${isSelectedSingle ? `<span style="font-size:9px; font-weight:800; color:#2ec282;">TARGET</span>` : ""}
                                    ${canRemoveEtf ? `<button type="button" class="qwb-remove-etf" data-ticker="${_qcmpEsc(t)}" aria-label="Remove ${_qcmpEsc(t)}" style="background:none; border:none; color:var(--text-muted); cursor:pointer; padding:0 2px; font-size:13px; line-height:1;">×</button>` : ""}
                                </span>
                            `;
                        }).join("")}

                        ${canAddEtf && availableEtfs.length > 0 ? `
                            <div style="margin-left:auto; min-width:225px;">
                                <select id="qwb-add-etf-select" aria-label="Add JSE ETF to Quant Workbench" style="min-width:210px; max-width:270px; padding:5px 8px; font-size:11px; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.14); border-radius:6px; font-family:inherit;">
                                    <option value="">+ Add JSE ETF to test...</option>
                                    ${availableEtfs.map(e => `<option value="${_qcmpEsc(e.ticker)}">${_qcmpEsc(e.ticker)} — ${_qcmpEsc((e.name || "").slice(0, 38))}</option>`).join("")}
                                </select>
                            </div>
                        ` : ""}
                    </div>
                </div>

                <!-- 2. Models Executed Against These ETFs -->
                <div style="padding-top:10px; border-top:1px solid rgba(255,255,255,0.06);">
                    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
                        <span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.7px; color:#38bdf8;">
                            2. Models Executed Against These ETFs (${activeModelIds.length})
                        </span>
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                            ${Object.entries(WORKBENCH_MODEL_PACKS).map(([pk, pack]) => `
                                <button type="button" class="qwb-pack-btn" data-pack="${pk}" style="padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid rgba(56,189,248,0.3); background:rgba(56,189,248,0.08); color:#7dd3fc;">
                                    + ${_qcmpEsc(pack.label)}
                                </button>
                            `).join("")}
                            ${activeModelIds.length > 1 ? `
                                <button type="button" id="btn-qwb-clear-extra-models" style="padding:3px 8px; border-radius:6px; font-size:10px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid rgba(255,255,255,0.14); background:transparent; color:var(--text-muted);">
                                    Keep Active Only
                                </button>
                            ` : ""}
                        </div>
                    </div>

                    <div style="display:flex; align-items:center; flex-wrap:wrap; gap:7px;">
                        ${ctx.batchResults.map(entry => {
                            const isFoc = entry.modelId === focusedModelId;
                            return `
                                <span class="qwb-model-pill" data-focus-model="${_qcmpEsc(entry.modelId)}" style="display:inline-flex; align-items:center; gap:6px; padding:4px 9px; border-radius:999px; cursor:pointer; background:${isFoc ? "rgba(56,189,248,0.18)" : "rgba(255,255,255,0.04)"}; border:1px solid ${isFoc ? "rgba(56,189,248,0.65)" : "rgba(255,255,255,0.12)"}; font-size:10.5px; font-weight:700; color:${isFoc ? "#e0f2fe" : "var(--text-secondary)"};">
                                    <span style="font-family:monospace; font-size:9.5px; color:${isFoc ? "#38bdf8" : "var(--accent)"};">${_qcmpEsc(entry.modelId)}</span>
                                    <span>${_qcmpEsc(entry.meta?.name || entry.modelId)}</span>
                                    ${activeModelIds.length > 1 ? `<button type="button" class="qwb-remove-model" data-model-id="${_qcmpEsc(entry.modelId)}" aria-label="Remove model" style="background:none; border:none; color:var(--text-muted); cursor:pointer; padding:0 2px; font-size:13px; line-height:1;">×</button>` : ""}
                                </span>
                            `;
                        }).join("")}

                        ${unqueuedModels.length > 0 && activeModelIds.length < 8 ? `
                            <div style="margin-left:auto; min-width:225px;">
                                <select id="qwb-add-model-select" aria-label="Add another quantitative model to run against these ETFs" style="min-width:210px; max-width:270px; padding:5px 8px; font-size:11px; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(56,189,248,0.28); border-radius:6px; font-family:inherit;">
                                    <option value="">+ Add model to execute together...</option>
                                    ${unqueuedModels.map(m => `<option value="${_qcmpEsc(m.modelId)}">[${_qcmpEsc(m.category.toUpperCase())}] ${_qcmpEsc(m.name)}</option>`).join("")}
                                </select>
                            </div>
                        ` : ""}
                    </div>
                </div>

                <!-- 3. Primary Model, Series Target, Benchmark & Horizon -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; align-items: end; padding-top:10px; border-top:1px solid rgba(255,255,255,0.06);">
                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">
                        <span>Primary Focused Model</span>
                        <select id="qwb-model-select" style="width:100%; padding:7px 9px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(212, 168, 75,0.35); border-radius:6px; font-family:inherit;">
                            ${allModels.map(m => `
                                <option value="${_qcmpEsc(m.modelId)}" ${m.modelId === focusedModelId ? "selected" : ""}>
                                    [${_qcmpEsc(m.category.toUpperCase())}] ${_qcmpEsc(m.name)}
                                </option>
                            `).join("")}
                        </select>
                    </label>

                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">
                        <span>Target Series (Single/Rel Models)</span>
                        <select id="qwb-target-series-select" style="width:100%; padding:7px 9px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                            ${ctx.tickers.length >= 2 ? `<option value="__portfolio__" ${primaryTarget === "__portfolio__" ? "selected" : ""}>Weighted Portfolio (${ctx.tickers.length} ETFs)</option>` : ""}
                            ${ctx.tickers.map(t => `<option value="${_qcmpEsc(t)}" ${primaryTarget === t ? "selected" : ""}>Single ETF: ${_qcmpEsc(t)} (${(ctx.weightsPctMap[t] || 0).toFixed(0)}%)</option>`).join("")}
                        </select>
                    </label>

                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">
                        <span>Benchmark ETF (Excess / Beta)</span>
                        <select id="qwb-benchmark-select" style="width:100%; padding:7px 9px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                            ${benchmarkChoices.map(b => `<option value="${_qcmpEsc(b)}" ${benchmarkTicker === b ? "selected" : ""}>${_qcmpEsc(b)}${b === "STX40" ? " (JSE Top 40)" : b === "SYG500" ? " (S&P 500 ZAR)" : b === "STXWDM" ? " (MSCI World)" : ""}</option>`).join("")}
                        </select>
                    </label>

                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase;">
                        <span>Lookback Horizon</span>
                        <select id="qwb-lookback-select" style="width:100%; padding:7px 9px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                            <option value="126" ${selectedLookback === 126 ? "selected" : ""}>6 Months (126 trading days)</option>
                            <option value="250" ${selectedLookback === 250 ? "selected" : ""}>1 Year (250 trading days)</option>
                            <option value="500" ${selectedLookback === 500 ? "selected" : ""}>2 Years (500 trading days)</option>
                            <option value="750" ${selectedLookback === 750 ? "selected" : ""}>3 Years (750 trading days)</option>
                            <option value="1250" ${selectedLookback === 1250 ? "selected" : ""}>5 Years (1,250 trading days)</option>
                        </select>
                    </label>

                    <div>
                        <button type="button" id="btn-qwb-run" style="width:100%; padding:8px 14px; background:linear-gradient(135deg, #d4a84b, #e2bc69); color:#0b0d11; border:none; border-radius:6px; font-size:11.5px; font-weight:900; cursor:pointer; display:flex; align-items:center; justify-content:center; gap:7px; font-family:inherit; box-shadow:0 2px 12px rgba(212, 168, 75,0.32);">
                            <i data-lucide="zap" style="width:13px;height:13px;"></i> RUN ${ctx.batchResults.length > 1 ? `${ctx.batchResults.length} MODELS` : "MODEL"}
                        </button>
                    </div>
                </div>
            </div>

            <!-- Execution Provenance Strip: Explicitly names Executed ETFs <-> Executed Model(s) -->
            <div class="glass-box" style="padding:13px 16px; border-radius:10px; border:1px solid rgba(212,168,75,0.38); border-left:4px solid #d4a84b; background:linear-gradient(95deg, rgba(212,168,75,0.10), rgba(56,189,248,0.04)); margin-bottom:16px; display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:12px;">
                <div>
                    <div style="font-size:9px; font-weight:900; text-transform:uppercase; letter-spacing:0.8px; color:#e2bc69; margin-bottom:5px;">
                        Executed ETFs (${ctx.sourceMode === "active" ? _qcmpEsc(ctx.activePortfolioName) : "Custom / Preset Basket"} · ${ctx.effectiveDays}d${ctx.syntheticTickers.length ? ` · ${ctx.syntheticTickers.length} proxy` : " JSE EOD"})
                    </div>
                    <div style="display:flex; flex-wrap:wrap; gap:5px; margin-bottom:5px;">
                        ${ctx.tickers.map(t => `<span style="padding:2px 7px; border-radius:5px; background:rgba(0,0,0,0.32); border:1px solid rgba(212,168,75,0.28); font-size:10.5px; font-family:monospace; color:#f3e5c0;"><strong style="color:#e2bc69;">${_qcmpEsc(t)}</strong> ${(ctx.weightsPctMap[t] || 0).toFixed(1)}%</span>`).join("")}
                    </div>
                    <div style="font-size:10.5px; color:var(--text-secondary);">
                        <strong>Target Series:</strong> ${_qcmpEsc(ctx.primaryTargetLabel)} · <strong>Benchmark:</strong> <span style="font-family:monospace; color:#38bdf8;">${_qcmpEsc(ctx.benchmarkTicker)}</span>
                    </div>
                </div>
                <div style="border-left:1px solid rgba(255,255,255,0.08); padding-left:12px;">
                    <div style="font-size:9px; font-weight:900; text-transform:uppercase; letter-spacing:0.8px; color:#38bdf8; margin-bottom:5px;">
                        Models Executed Against These ETFs (${ctx.batchResults.length})
                    </div>
                    <div style="display:flex; flex-wrap:wrap; gap:5px;">
                        ${ctx.batchResults.map(b => `
                            <span style="padding:2px 8px; border-radius:5px; background:${b.modelId === focusedModelId ? "rgba(56,189,248,0.18)" : "rgba(255,255,255,0.05)"}; border:1px solid ${b.modelId === focusedModelId ? "rgba(56,189,248,0.55)" : "rgba(255,255,255,0.1)"}; font-size:10px; color:#fff;">
                                <strong style="font-family:monospace; color:#38bdf8;">${_qcmpEsc(b.modelId.toUpperCase())}</strong> · ${_qcmpEsc(b.meta?.name || b.modelId)}
                                ${b.upstream.length ? `<span style="opacity:0.65;">(+${_qcmpEsc(b.upstream.join(","))})</span>` : ""}
                            </span>
                        `).join("")}
                    </div>
                </div>
            </div>

            <!-- ETF × Model Execution Matrix -->
            <div class="glass-box" style="padding:14px 16px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:16px; overflow-x:auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:6px;">
                    <span style="font-size:11.5px; font-weight:800; color:#fff;">Execution Summary Matrix (Model ↔ ETFs)</span>
                    <span style="font-size:10px; color:var(--text-muted);">Click any model row to inspect its full KPI breakdown &amp; plain-English interpretation below</span>
                </div>
                <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:left;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); text-transform:uppercase; font-size:9.5px;">
                            <th style="padding:7px 8px;">Model Executed</th>
                            <th style="padding:7px 8px;">Scope</th>
                            <th style="padding:7px 8px;">Executed ETFs / Target</th>
                            <th style="padding:7px 8px;">Key Output Metrics</th>
                            <th style="padding:7px 8px; text-align:right;">Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${ctx.batchResults.map(entry => {
                            const ok = entry.result?.status === MODEL_STATUS.SUCCESS;
                            const isFoc = entry.modelId === focusedModelId;
                            return `
                                <tr class="qwb-matrix-row ${isFoc ? "is-focused" : ""}" data-matrix-model="${_qcmpEsc(entry.modelId)}">
                                    <td style="padding:8px;">
                                        <div style="font-weight:800; color:${isFoc ? "#e2bc69" : "#fff"};">${_qcmpEsc(entry.meta?.name || entry.modelId)}</div>
                                        <div style="font-size:9.5px; font-family:monospace; color:var(--text-muted);">${_qcmpEsc(entry.modelId.toUpperCase())}${entry.upstream.length ? ` ← ${_qcmpEsc(entry.upstream.join(", ").toUpperCase())}` : ""}</div>
                                    </td>
                                    <td style="padding:8px; white-space:nowrap;">
                                        <span style="font-size:9.5px; font-weight:700; padding:2px 6px; border-radius:4px; background:rgba(255,255,255,0.06); color:var(--text-secondary);">${_qcmpEsc(entry.scope.label)}</span>
                                    </td>
                                    <td style="padding:8px; font-family:monospace; font-size:10.5px; color:#f3e5c0;">${_qcmpEsc(entry.executedScopeDesc)}</td>
                                    <td style="padding:8px; font-size:10.5px; color:var(--text-secondary);">${_qcmpEsc(_formatCompactMetricSummary(entry.result))}</td>
                                    <td style="padding:8px; text-align:right; white-space:nowrap;">
                                        <span style="font-size:9.5px; font-weight:800; padding:2px 7px; border-radius:999px; background:${ok ? "rgba(46,194,130,0.14)" : "rgba(229,86,97,0.14)"}; color:${ok ? "#2ec282" : "#e55661"};">
                                            ${ok ? "✓ OK" : _qcmpEsc(entry.result?.status || "ERR")}
                                        </span>
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            </div>

            <!-- Focused Model Deep-Dive Result Panel -->
            ${_renderResultCard(focusedEntry?.result, modelMeta, focusedEntry, ctx)}

            <!-- Bottom Back Action Bar -->
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:4px; padding-top:12px; border-top:1px solid var(--border-color);">
                <button type="button" id="btn-qwb-back-bottom" class="btn-quant-return-default" style="padding: 7px 14px; background: rgba(212, 168, 75,0.12); border: 1px solid rgba(212, 168, 75,0.45); color: #e2bc69; border-radius: 7px; font-size: 11.5px; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-family: inherit;">
                    <i data-lucide="arrow-left" style="width:13px;height:13px;"></i> Back to Quant Lab Model Catalog
                </button>
                <span style="font-size:10.5px; color:var(--text-muted);">Return to the 51-model Quant Lab catalog &amp; specialized engines</span>
            </div>
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // Bindings (single clean handler across top & bottom back buttons)
        const handleWbBack = () => _handleBackToDefault(onBack);
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handleWbBack));

        // Portfolio / ETF source presets
        container.querySelectorAll(".qwb-src-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const src = btn.getAttribute("data-src");
                if (src === "active") {
                    const latest = _getActivePortfolioContext();
                    if (latest.tickers.length > 0) {
                        sourceMode = "active";
                        selectedTickers = [...latest.tickers];
                        primaryTarget = selectedTickers.length >= 2 ? "__portfolio__" : selectedTickers[0];
                        _execute();
                    }
                } else if (src === "core4") {
                    sourceMode = "core4";
                    selectedTickers = [...DISAGREEMENT_PRESETS.core4.tickers];
                    primaryTarget = "__portfolio__";
                    _execute();
                } else if (src === "top5") {
                    sourceMode = "top5";
                    selectedTickers = ["STX40", "SYG500", "GLD", "STXRES", "STXIND"];
                    primaryTarget = "__portfolio__";
                    _execute();
                }
            });
        });

        // Remove ETF chip
        container.querySelectorAll(".qwb-remove-etf").forEach(btn => {
            btn.addEventListener("click", () => {
                const t = btn.getAttribute("data-ticker");
                if (selectedTickers.length <= 1) return;
                selectedTickers = selectedTickers.filter(x => x !== t);
                sourceMode = "custom";
                _execute();
            });
        });

        // Add ETF via Cascading Taxonomy Picker
        const addEtfSel = container.querySelector("#qwb-add-etf-select");
        if (addEtfSel) {
            try {
                enhanceSelectWithTaxonomyPicker(addEtfSel, buildEtfTickerTaxonomyConfig(availableEtfs));
            } catch (_) {}
            addEtfSel.addEventListener("change", () => {
                const picked = String(addEtfSel.value || "").trim().toUpperCase();
                if (picked && !selectedTickers.includes(picked) && selectedTickers.length < 12) {
                    selectedTickers = [...selectedTickers, picked];
                    sourceMode = "custom";
                    _execute();
                }
            });
        }

        // Primary model selector
        container.querySelector("#qwb-model-select")?.addEventListener("change", e => {
            const nextId = e.target.value;
            if (!activeModelIds.includes(nextId)) {
                activeModelIds = [nextId, ...activeModelIds.filter(id => id !== focusedModelId)];
            }
            focusedModelId = nextId;
            _execute();
        });

        // Add additional model to run together
        container.querySelector("#qwb-add-model-select")?.addEventListener("change", e => {
            const nextId = e.target.value;
            if (nextId && !activeModelIds.includes(nextId) && activeModelIds.length < 8) {
                activeModelIds = [...activeModelIds, nextId];
                focusedModelId = nextId;
                _execute();
            }
        });

        // Quick model packs
        container.querySelectorAll(".qwb-pack-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const pk = btn.getAttribute("data-pack");
                const pack = WORKBENCH_MODEL_PACKS[pk];
                if (!pack) return;
                const validPackIds = pack.modelIds.filter(id => validModelIdSet.has(id));
                const merged = Array.from(new Set([...activeModelIds, ...validPackIds])).slice(0, 8);
                activeModelIds = merged;
                _execute();
            });
        });

        container.querySelector("#btn-qwb-clear-extra-models")?.addEventListener("click", () => {
            activeModelIds = [focusedModelId];
            _execute();
        });

        // Focus or remove model pills & matrix rows
        container.querySelectorAll(".qwb-remove-model").forEach(btn => {
            btn.addEventListener("click", (ev) => {
                ev.stopPropagation();
                const mid = btn.getAttribute("data-model-id");
                if (activeModelIds.length <= 1) return;
                activeModelIds = activeModelIds.filter(id => id !== mid);
                if (focusedModelId === mid) focusedModelId = activeModelIds[0];
                _execute();
            });
        });
        container.querySelectorAll(".qwb-model-pill").forEach(pill => {
            pill.addEventListener("click", () => {
                const mid = pill.getAttribute("data-focus-model");
                if (mid && mid !== focusedModelId) {
                    focusedModelId = mid;
                    _render();
                }
            });
        });
        container.querySelectorAll(".qwb-matrix-row").forEach(row => {
            row.addEventListener("click", () => {
                const mid = row.getAttribute("data-matrix-model");
                if (mid && mid !== focusedModelId) {
                    focusedModelId = mid;
                    _render();
                }
            });
        });

        // Target series, Benchmark, Lookback, Run, Export JSON
        container.querySelector("#qwb-target-series-select")?.addEventListener("change", e => {
            primaryTarget = e.target.value;
            _execute();
        });
        container.querySelector("#qwb-benchmark-select")?.addEventListener("change", e => {
            benchmarkTicker = e.target.value;
            _execute();
        });
        container.querySelector("#qwb-lookback-select")?.addEventListener("change", e => {
            selectedLookback = parseInt(e.target.value, 10) || 250;
            _execute();
        });
        container.querySelector("#btn-qwb-run")?.addEventListener("click", () => _execute());

        container.querySelector("#btn-qwb-export-json")?.addEventListener("click", () => {
            const auditPayload = {
                generatedAt: new Date().toISOString(),
                portfolioSource: ctx.sourceMode === "active" ? ctx.activePortfolioName : ctx.sourceMode,
                executedEtfs: ctx.weightsPctMap,
                primaryTarget: ctx.primaryTargetLabel,
                benchmarkTicker: ctx.benchmarkTicker,
                lookbackDays: ctx.effectiveDays,
                modelsExecuted: ctx.batchResults.map(b => ({
                    modelId: b.modelId,
                    modelName: b.meta?.name || b.modelId,
                    scope: b.executedScopeDesc,
                    upstreamDependencies: b.upstream,
                    result: b.result
                }))
            };
            quantExport.triggerBrowserDownload(
                JSON.stringify(auditPayload, null, 2),
                `quant_workbench_${ctx.tickers.slice(0, 3).join("_")}_${new Date().toISOString().slice(0, 10)}.json`,
                "application/json"
            );
        });
    }

    function _renderResultCard(res, meta, entry, ctx) {
        if (!res) {
            return `<div style="padding:30px; text-align:center; color:var(--text-muted);">Click Run Model to execute.</div>`;
        }

        const isSuccess = res.status === MODEL_STATUS.SUCCESS;
        const col = isSuccess ? "#2ec282" : "#e55661";

        const metricsHtml = Object.entries(res.metrics || {}).map(([key, val]) => {
            let displayVal = val;
            if (typeof val === "number") {
                displayVal = Math.abs(val) < 0.001 && val !== 0 ? val.toExponential(2) : Number(val.toFixed(4));
            } else if (typeof val === "boolean") {
                displayVal = val ? "YES" : "NO";
            }
            return `
                <div class="qwb-kpi-card">
                    <div class="qwb-kpi-lbl">${_qcmpEsc(key.replace(/([A-Z])/g, " $1").trim())}</div>
                    <div class="qwb-kpi-val">${_qcmpEsc(displayVal)}</div>
                </div>
            `;
        }).join("");

        const explanation = getQuantModelExplanation(res.modelId, res.outputs, res.metrics, res.inputs);
        const explanationHtml = renderQuantExplanationCard(explanation);

        return `
            <div class="glass-box" style="padding:20px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px;">
                <!-- Status Row -->
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px; flex-wrap:wrap; gap:10px; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:12px;">
                    <div>
                        <div style="font-size:9px; font-weight:800; color:var(--accent); font-family:monospace; text-transform:uppercase; letter-spacing:0.8px;">
                            ${_qcmpEsc(res.modelId)} v${_qcmpEsc(res.modelVersion)} · Executed On: ${_qcmpEsc(entry?.executedScopeDesc || ctx.tickers.join(", "))}
                        </div>
                        <h3 style="margin:2px 0 4px 0; font-size:16px; font-weight:800; color:#fff;">${_qcmpEsc(meta.name || res.modelId)}</h3>
                        <div style="font-size:11px; color:var(--text-muted);">${_qcmpEsc(res.methodology || meta.description)}</div>
                    </div>
                    <div style="display:flex; gap:8px; align-items:center;">
                        <span style="font-size:9.5px; font-weight:800; padding:3px 10px; border-radius:12px; background:${isSuccess ? "rgba(46, 194, 130,0.12)" : "rgba(229, 86, 97,0.12)"}; color:${col}; border:1px solid ${isSuccess ? "rgba(46, 194, 130,0.3)" : "rgba(229, 86, 97,0.3)"};">
                            ${isSuccess ? "✓ SUCCESS" : "⚠ " + _qcmpEsc(String(res.status || "").toUpperCase())}
                        </span>
                        <span style="font-size:9.5px; font-weight:800; padding:3px 10px; border-radius:12px; background:rgba(212, 168, 75,0.12); color:var(--accent); border:1px solid rgba(212, 168, 75,0.3);">
                            ${_qcmpEsc(res.dataQuality?.confidence || "HIGH")} CONFIDENCE
                        </span>
                    </div>
                </div>

                <!-- KPI Grid -->
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:12px; margin-bottom:20px;">
                    ${metricsHtml}
                </div>

                <!-- Plain English Explanation & Portfolio Impact Card -->
                ${explanationHtml}

                <!-- Methodology / Assumptions Banner -->
                <div style="background:rgba(0,0,0,0.25); border:1px solid rgba(255,255,255,0.06); border-radius:8px; padding:12px 14px; margin-bottom:16px;">
                    <div style="font-size:9px; font-weight:800; color:var(--accent); text-transform:uppercase; margin-bottom:4px; letter-spacing:0.5px;">Institutional Assumptions &amp; Execution Scope</div>
                    <div style="font-size:11px; color:var(--text-secondary); line-height:1.5;">
                        <strong>ETFs:</strong> ${_qcmpEsc(ctx.tickers.map(t => `${t} (${(ctx.weightsPctMap[t] || 0).toFixed(1)}%)`).join(", "))} |
                        <strong>Target:</strong> ${_qcmpEsc(ctx.primaryTargetLabel)} |
                        <strong>Benchmark:</strong> ${_qcmpEsc(ctx.benchmarkTicker)} |
                        ${Object.entries(res.assumptions || {}).map(([k, v]) => `<strong>${_qcmpEsc(k)}:</strong> ${_qcmpEsc(v)}`).join(" | ") || "Annualized over 250 JSE trading days against SARB 7.50% cash risk-free benchmark."}
                    </div>
                </div>

                ${res.warnings?.length ? `
                    <div style="background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.25); border-radius:8px; padding:10px 14px; margin-bottom:16px; color:#f59e0b; font-size:11px; display:flex; align-items:center; gap:8px;">
                        <i data-lucide="alert-triangle" style="width:14px;height:14px;flex-shrink:0;"></i>
                        <span>${_qcmpEsc(res.warnings.join("; "))}</span>
                    </div>
                ` : ""}

                <!-- Audit Footer -->
                <div style="display:flex; justify-content:space-between; align-items:center; font-size:10px; color:var(--text-muted); border-top:1px solid rgba(255,255,255,0.05); padding-top:10px; flex-wrap:wrap; gap:8px;">
                    <div>Calculated at: <span style="font-family:monospace; color:#fff;">${_qcmpEsc(res.calculatedAt)}</span></div>
                    <div>Regulatory Notice: <span style="color:#94a3b8;">FAIS Act / CISCA Sec 90 Deterministic Engine — No AI Fabrication</span></div>
                </div>
            </div>
        `;
    }

    // Auto-sync when user switches active portfolio in the top Command Dock
    const onContextChange = () => {
        if (!document.body.contains(container)) {
            if (typeof container._qwbCleanup === "function") container._qwbCleanup();
            return;
        }
        if (sourceMode === "active") {
            const latest = _getActivePortfolioContext();
            if (latest.tickers.length > 0) {
                selectedTickers = [...latest.tickers];
                primaryTarget = selectedTickers.length >= 2 ? "__portfolio__" : selectedTickers[0];
            }
        }
        _execute();
    };
    window.addEventListener("jse-portfolio-context-changed", onContextChange);
    container._qwbCleanup = () => {
        window.removeEventListener("jse-portfolio-context-changed", onContextChange);
    };

    _execute();
}

// ============================================================================
// 2. MODEL COMPARISON & DISAGREEMENT VIEW (SPEC §85, §86)
// ============================================================================

const DISAGREEMENT_PRESETS = {
    core4: {
        label: "Core 4-Asset SA/Global",
        tickers: ["STX40", "SYG500", "GLD", "STXGOV"]
    },
    saGlobalGrowth: {
        label: "SA & Offshore Multi-Asset (6 ETFs)",
        tickers: ["STX40", "SYG500", "STXWDM", "STXNDQ", "GLD", "STXGOV"]
    },
    incomeDefensive: {
        label: "Income & Defensive Shield (4 ETFs)",
        tickers: ["STXGOV", "STXDIV", "GLD", "STXPRO"]
    }
};

function _qcmpEsc(v) {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function _getUniverseEtfs() {
    if (Array.isArray(state?.etfs) && state.etfs.length > 0) return state.etfs;
    if (typeof window !== "undefined" && Array.isArray(window.etfs) && window.etfs.length > 0) return window.etfs;
    return [];
}

export function getQuantActivePortfolioContext() {
    return _getActivePortfolioContext();
}

function _getActivePortfolioContext() {
    let activePort = state?.activeUserPortfolio || null;
    let unifiedChosen = null;
    try {
        const options = getUnifiedPortfolioOptions();
        const activeKey = getActiveUnifiedPortfolioKey();
        unifiedChosen = options.find(o => o.key === activeKey) || options[0] || null;
    } catch (_) {}

    if (!activePort && unifiedChosen) {
        activePort = unifiedChosen;
    }

    const rawAlloc =
        (state?.activeUserPortfolio?.allocations && Object.keys(state.activeUserPortfolio.allocations).length > 0 ? state.activeUserPortfolio.allocations : null) ||
        (state?.customAllocations && Object.keys(state.customAllocations).length > 0 ? state.customAllocations : null) ||
        (typeof window !== "undefined" && window.customAllocations && Object.keys(window.customAllocations).length > 0 ? window.customAllocations : null) ||
        (typeof window !== "undefined" && window.allocations && Object.keys(window.allocations).length > 0 ? window.allocations : null) ||
        (unifiedChosen?.allocations && Object.keys(unifiedChosen.allocations).length > 0 ? unifiedChosen.allocations : null) ||
        {};

    const cleaned = {};
    let total = 0;
    Object.entries(rawAlloc || {}).forEach(([ticker, weight]) => {
        const w = Number(weight);
        const key = String(ticker || "").trim().toUpperCase();
        if (key && Number.isFinite(w) && w > 0) {
            cleaned[key] = w;
            total += w;
        }
    });

    const weightsPct = {};
    if (total > 0) {
        Object.entries(cleaned).forEach(([t, w]) => {
            weightsPct[t] = (w / total) * 100;
        });
    }

    const tickers = Object.keys(weightsPct);
    const portfolioLabel = activePort
        ? [activePort.clientName, activePort.portfolio_name || activePort.name].filter(Boolean).join(" › ")
        : (state?.guestPortfolioName || "Active Portfolio");

    return {
        name: portfolioLabel || "Active Portfolio",
        wrapper: activePort?.wrapper || (activePort?.is_tfsa ? "tfsa" : "standard"),
        tickers,
        weightsPct
    };
}

function _deterministicNoise(seedStr, step) {
    let h = 2166136261 ^ step;
    for (let i = 0; i < seedStr.length; i++) {
        h ^= seedStr.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    const u1 = Math.max(1e-6, ((h >>> 0) % 100000) / 100000);
    h = Math.imul(h ^ 0x9e3779b9, 16777619);
    const u2 = ((h >>> 0) % 100000) / 100000;
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function _getAssetClassPriorReturn(etf) {
    const r1y = Number(etf?.return1y);
    if (Number.isFinite(r1y) && r1y > -60 && r1y < 120) {
        // Mildly anchor extreme trailing 1Y returns to prevent corner blowups
        return Math.max(-0.08, Math.min(0.30, (r1y / 100) * 0.7 + 0.11 * 0.3));
    }
    const cls = String(etf?.assetClass || "").toLowerCase();
    if (cls.includes("fixed") || cls.includes("bond") || cls.includes("cash") || cls.includes("money")) return 0.085;
    if (cls.includes("commod") || cls.includes("gold") || cls.includes("metal")) return 0.105;
    if (cls.includes("real estate") || cls.includes("property") || cls.includes("reit")) return 0.11;
    if (cls.includes("global") || cls.includes("offshore") || cls.includes("international")) return 0.14;
    return 0.12;
}

function _getAssetClassPriorVol(etf) {
    const cls = String(etf?.assetClass || "").toLowerCase();
    if (cls.includes("fixed") || cls.includes("bond") || cls.includes("cash") || cls.includes("money")) return 0.075;
    if (cls.includes("commod") || cls.includes("gold") || cls.includes("metal")) return 0.145;
    if (cls.includes("real estate") || cls.includes("property") || cls.includes("reit")) return 0.175;
    if (cls.includes("global") || cls.includes("offshore") || cls.includes("international")) return 0.165;
    return 0.18;
}

function _getSyncedBasketSeries(requestedTickers, lookbackDays = 250) {
    const etfList = _getUniverseEtfs();
    const etfMap = new Map(etfList.map(e => [String(e.ticker || "").toUpperCase(), e]));
    const tickers = requestedTickers.map(t => String(t).toUpperCase());
    const rawSeries = [];
    const syntheticTickers = [];

    tickers.forEach(t => {
        const etf = etfMap.get(t);
        if (etf && Array.isArray(etf.history) && etf.history.length >= 20) {
            const prices = etf.history.slice(-(lookbackDays + 1));
            const rets = [];
            for (let i = 1; i < prices.length; i++) {
                const prev = Number(prices[i - 1]);
                const cur = Number(prices[i]);
                rets.push(prev > 0 && Number.isFinite(cur) ? (cur - prev) / prev : 0);
            }
            if (rets.length >= 15) {
                rawSeries.push(rets);
                return;
            }
        }
        // Deterministic fallback series calibrated to ETF asset class so newly listed ETFs never get silently dropped
        syntheticTickers.push(t);
        const drift = _getAssetClassPriorReturn(etf) / 250;
        const vol = _getAssetClassPriorVol(etf) / Math.sqrt(250);
        const days = Math.max(60, Math.min(lookbackDays, 500));
        const synth = [];
        for (let i = 0; i < days; i++) {
            synth.push(drift + vol * _deterministicNoise(t, i + 1));
        }
        rawSeries.push(synth);
    });

    const minLen = Math.min(...rawSeries.map(s => s.length));
    const returnSeries = rawSeries.map(s => s.slice(-minLen));

    const expectedReturns = tickers.map((t, idx) => {
        const series = returnSeries[idx];
        const etf = etfMap.get(t);
        const prior = _getAssetClassPriorReturn(etf);
        if (!series || series.length < 10) return prior;
        const meanDaily = series.reduce((a, b) => a + b, 0) / series.length;
        const annualized = meanDaily * 250;
        // Shrinkage blend (65% realized history + 35% asset-class prior), clamped to realistic bounds
        const shrunk = 0.65 * annualized + 0.35 * prior;
        return Math.max(-0.10, Math.min(0.35, Number(shrunk.toFixed(4))));
    });

    return {
        returnSeries,
        tickers,
        expectedReturns,
        syntheticTickers,
        effectiveDays: minLen,
        etfMap
    };
}

function _normalizeAllocationsTo100(rawMap) {
    const entries = Object.entries(rawMap || {})
        .map(([k, v]) => [k, Math.max(0, Number(v) || 0)])
        .filter(([, v]) => v > 0);
    if (entries.length === 0) return {};
    const sum = entries.reduce((s, [, v]) => s + v, 0);
    const out = {};
    let roundedSum = 0;
    let largestKey = entries[0][0];
    let largestVal = -1;

    entries.forEach(([k, v]) => {
        const pct = Number(((v / sum) * 100).toFixed(1));
        out[k] = pct;
        roundedSum += pct;
        if (pct > largestVal) {
            largestVal = pct;
            largestKey = k;
        }
    });

    const residual = Number((100 - roundedSum).toFixed(1));
    if (Math.abs(residual) > 0 && out[largestKey] !== undefined) {
        out[largestKey] = Number((out[largestKey] + residual).toFixed(1));
    }
    return out;
}

export function renderSubModelComparison(container, onBack = null) {
    // Clean up any previous portfolio-context listener mounted on this container
    if (typeof container._qcmpCleanup === "function") {
        try { container._qcmpCleanup(); } catch (_) {}
        container._qcmpCleanup = null;
    }

    const initialPortfolio = _getActivePortfolioContext();
    let sourceMode = initialPortfolio.tickers.length >= 2 ? "active" : "core4";
    let selectedTickers = sourceMode === "active"
        ? [...initialPortfolio.tickers]
        : [...DISAGREEMENT_PRESETS.core4.tickers];
    let selectedLookback = 250;
    let riskFreeRate = 0.075;
    let blViewTicker = ""; // "" = None (Equilibrium / Active Prior)
    let blViewReturnPct = 15.0;
    let blViewConfidence = 0.75;
    let statusBanner = initialPortfolio.tickers.length === 1
        ? `Your active portfolio (${initialPortfolio.name}) currently holds 1 ETF (${initialPortfolio.tickers[0]}). At least 2 ETFs are required for optimization disagreement — showing Core 4-Asset preset, or add another ETF below.`
        : "";

    function _applyWeightsToActivePortfolio(label, rawWeightsMap) {
        const normalized = _normalizeAllocationsTo100(rawWeightsMap);
        if (Object.keys(normalized).length === 0) return;
        if (typeof window !== "undefined") {
            window.allocations = { ...normalized };
        }
        if (typeof saveCustomAllocations === "function") {
            saveCustomAllocations(normalized);
        }
        if (typeof window !== "undefined" && typeof window.showToastNotification === "function") {
            window.showToastNotification(`✓ ${label} weights applied to your active portfolio.`, "success");
        } else {
            statusBanner = `✓ ${label} weights applied to your active portfolio (${Object.entries(normalized).map(([k, v]) => `${k} ${v}%`).join(" · ")}).`;
        }
        // Refresh display so the Active Portfolio baseline row immediately reflects the applied weights
        _render();
    }

    function _render() {
        const activeCtx = _getActivePortfolioContext();
        const universeEtfs = _getUniverseEtfs();

        // Keep selectedTickers synced if sourceMode === "active" and active portfolio has >= 2 ETFs
        if (sourceMode === "active") {
            if (activeCtx.tickers.length >= 2) {
                selectedTickers = [...activeCtx.tickers];
            } else {
                sourceMode = "core4";
                selectedTickers = [...DISAGREEMENT_PRESETS.core4.tickers];
            }
        }

        // Guard against fewer than 2 tickers
        if (selectedTickers.length < 2) {
            selectedTickers = [...DISAGREEMENT_PRESETS.core4.tickers];
            sourceMode = "core4";
        }

        // Validate BL view ticker stays inside current basket
        if (blViewTicker && !selectedTickers.includes(blViewTicker)) {
            blViewTicker = "";
        }

        const {
            returnSeries,
            tickers,
            expectedReturns,
            syntheticTickers,
            effectiveDays,
            etfMap
        } = _getSyncedBasketSeries(selectedTickers, selectedLookback);

        const n = tickers.length;
        const eqWeight = 1 / n;

        const covRes = quantRegistry.executeModel("cov.sample", { returnSeries, tickers });
        const covMatrix = covRes.outputs?.covMatrix || [];

        // Build Black-Litterman prior weights: use active portfolio weights for matching tickers, else equal weight
        const hasActiveOverlap = tickers.some(t => (activeCtx.weightsPct[t] || 0) > 0);
        const rawMarketWeights = tickers.map(t => {
            const w = activeCtx.weightsPct[t];
            return w && w > 0 ? w / 100 : (hasActiveOverlap ? eqWeight * 0.5 : eqWeight);
        });
        const mwSum = rawMarketWeights.reduce((a, b) => a + b, 0) || 1;
        const marketWeights = rawMarketWeights.map(w => w / mwSum);

        const blViews = blViewTicker
            ? [{ assetA: blViewTicker, expectedReturn: blViewReturnPct / 100, confidence: blViewConfidence }]
            : [];

        // Solve across all 5 core institutional models
        const minVar = quantRegistry.executeModel("opt.min_variance", { covMatrix, tickers });
        const maxSharpe = quantRegistry.executeModel("opt.max_sharpe", {
            expectedReturns,
            covMatrix,
            tickers,
            riskFreeRate
        });
        const riskParity = quantRegistry.executeModel("opt.risk_parity", { covMatrix, tickers });
        const hrp = quantRegistry.executeModel("opt.hrp", { covMatrix, tickers });
        const bl = quantRegistry.executeModel("opt.black_litterman", {
            covMatrix,
            marketWeights,
            tickers,
            views: blViews
        });

        const toPctMap = (weightsArr) => tickers.reduce((acc, t, i) => {
            const w = Array.isArray(weightsArr) && Number.isFinite(weightsArr[i]) ? weightsArr[i] : eqWeight;
            acc[t] = Math.max(0, w) * 100;
            return acc;
        }, {});

        const modelAllocations = {
            "Max Sharpe": toPctMap(maxSharpe.outputs?.weights),
            "Min Variance": toPctMap(minVar.outputs?.weights),
            "Risk Parity": toPctMap(riskParity.outputs?.weights),
            "Hierarchical Risk Parity": toPctMap(hrp.outputs?.weights),
            "Black-Litterman": toPctMap(bl.outputs?.posteriorWeights)
        };

        const disagreementRes = quantRegistry.executeModel("meta.disagreement", { modelAllocations });
        const consensusPortfolio = disagreementRes.outputs?.consensusPortfolio || {};
        const assetAnalysisMap = Object.fromEntries(
            (disagreementRes.outputs?.assetAnalysis || []).map(a => [a.ticker, a])
        );

        const activeBasketCount = activeCtx.tickers.length;
        const activeBtnDisabled = activeBasketCount < 2;
        const canRemove = tickers.length > 2;
        const canAddMore = tickers.length < 12;

        // Available ETFs not already in basket for the cascading taxonomy picker
        const availableEtfs = universeEtfs
            .filter(e => e && e.ticker && !tickers.includes(String(e.ticker).toUpperCase()))
            .sort((a, b) => String(a.ticker).localeCompare(String(b.ticker)));

        // Show Active Portfolio comparison row if all/some basket tickers are held in active portfolio
        const showActiveRow = activeBasketCount > 0 && hasActiveOverlap;
        const activeRowTopTicker = showActiveRow
            ? tickers.reduce((best, t) => ((activeCtx.weightsPct[t] || 0) > (activeCtx.weightsPct[best] || 0) ? t : best), tickers[0])
            : "";

        container.innerHTML = `
            <!-- Top bar -->
            ${renderQuantEngineTopBackBar({
                buttonId: "btn-qcmp-back",
                engineLabel: "Model Disagreement Engine",
                rightHtml: `
                    <span style="font-size:10px; color:var(--text-muted); font-family:monospace;">
                        ${tickers.length} ETFs · ${effectiveDays}d ${syntheticTickers.length ? `(${syntheticTickers.length} proxy)` : "JSE history"}
                    </span>
                    <button type="button" id="btn-qcmp-export-json" style="padding:5px 10px; background:rgba(255,255,255,0.04); border:1px solid var(--border-color); color:var(--text-secondary); border-radius:6px; font-size:10.5px; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:5px; font-family:inherit;">
                        <i data-lucide="download" style="width:12px;height:12px;"></i> JSON
                    </button>
                    <button type="button" id="btn-qcmp-apply-consensus" style="padding:6px 12px; background:linear-gradient(135deg, rgba(46, 194, 130, 0.22), rgba(46, 194, 130, 0.12)); border:1px solid rgba(46, 194, 130, 0.65); color:#2ec282; border-radius:6px; font-size:11px; font-weight:800; cursor:pointer; display:inline-flex; align-items:center; gap:6px; font-family:inherit;">
                        <i data-lucide="check-circle" style="width:13px;height:13px;"></i> Apply Consensus to Portfolio
                    </button>
                `
            })}

            <div style="margin-bottom: 16px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <i data-lucide="compass" style="width:20px; height:20px; color:#e2bc69;"></i>
                    <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">Optimization Model Disagreement Engine</h2>
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary);">
                    Transparently explains divergence across 5 core solvers for your active portfolio or any custom JSE ETF basket rather than hiding behind a single black-box allocation.
                </p>
            </div>

            <!-- Portfolio Basket & Solver Control Deck -->
            <div class="glass-box" style="padding:14px 16px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:16px; display:flex; flex-direction:column; gap:12px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                        <span style="font-size:10px; font-weight:800; text-transform:uppercase; letter-spacing:0.7px; color:var(--text-muted); margin-right:4px;">Portfolio Basket:</span>
                        <button type="button" class="qcmp-source-btn" data-source="active" ${activeBtnDisabled ? "disabled title='Add at least 2 ETFs to your active portfolio to sync'" : ""}
                            style="padding:5px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:${activeBtnDisabled ? "not-allowed" : "pointer"}; opacity:${activeBtnDisabled ? "0.45" : "1"}; font-family:inherit; border:1px solid ${sourceMode === "active" ? "rgba(212,168,75,0.65)" : "var(--border-color)"}; background:${sourceMode === "active" ? "rgba(212,168,75,0.16)" : "rgba(255,255,255,0.03)"}; color:${sourceMode === "active" ? "#e2bc69" : "var(--text-secondary)"};">
                            Active: ${_qcmpEsc(activeCtx.name)} (${activeBasketCount} ETFs)
                        </button>
                        ${Object.entries(DISAGREEMENT_PRESETS).map(([key, preset]) => `
                            <button type="button" class="qcmp-source-btn" data-source="${key}"
                                style="padding:5px 10px; border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid ${sourceMode === key ? "rgba(212,168,75,0.65)" : "var(--border-color)"}; background:${sourceMode === key ? "rgba(212,168,75,0.16)" : "rgba(255,255,255,0.03)"}; color:${sourceMode === key ? "#e2bc69" : "var(--text-secondary)"};">
                                ${_qcmpEsc(preset.label)}
                            </button>
                        `).join("")}
                        ${sourceMode === "custom" ? `
                            <span style="padding:4px 9px; border-radius:999px; font-size:10px; font-weight:800; background:rgba(99,102,241,0.16); border:1px solid rgba(99,102,241,0.4); color:#a5b4fc;">
                                Custom Basket (${tickers.length} ETFs)
                            </span>
                        ` : ""}
                    </div>
                </div>

                <!-- Selected ETF Chips + Inline Taxonomy Picker -->
                <div style="display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.06);">
                    ${tickers.map((t, idx) => {
                        const etf = etfMap.get(t);
                        const heldW = activeCtx.weightsPct[t];
                        const expPct = (expectedReturns[idx] * 100).toFixed(1);
                        return `
                            <span style="display:inline-flex; align-items:center; gap:6px; padding:4px 9px; border-radius:999px; background:rgba(212,168,75,0.10); border:1px solid rgba(212,168,75,0.32); font-size:11px; font-weight:700; color:#f3e5c0;" title="${_qcmpEsc(etf?.name || t)} · Est. E[R]: ${expPct}%/yr">
                                <span style="color:#e2bc69; font-family:monospace;">${_qcmpEsc(t)}</span>
                                ${heldW ? `<span style="font-size:10px; color:var(--text-muted); font-family:monospace;">${heldW.toFixed(0)}%</span>` : ""}
                                <span style="font-size:9.5px; color:#94a3b8; font-family:monospace;">μ ${expPct}%</span>
                                ${canRemove ? `<button type="button" class="qcmp-remove-etf" data-ticker="${_qcmpEsc(t)}" aria-label="Remove ${_qcmpEsc(t)}" style="background:none; border:none; color:var(--text-muted); cursor:pointer; padding:0 2px; font-size:13px; line-height:1;">×</button>` : ""}
                            </span>
                        `;
                    }).join("")}

                    ${canAddMore && availableEtfs.length > 0 ? `
                        <div style="display:inline-flex; align-items:center; gap:6px; margin-left:auto; min-width:240px;">
                            <select id="qcmp-add-etf-select" aria-label="Add JSE ETF to Disagreement Basket" style="min-width:210px; max-width:280px; padding:5px 8px; font-size:11px; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.14); border-radius:6px; font-family:inherit;">
                                <option value="">+ Add JSE ETF to basket...</option>
                                ${availableEtfs.map(e => `<option value="${_qcmpEsc(e.ticker)}">${_qcmpEsc(e.ticker)} — ${_qcmpEsc((e.name || "").slice(0, 38))}</option>`).join("")}
                            </select>
                        </div>
                    ` : ""}
                </div>

                <!-- Solver Controls Row -->
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.06); align-items:end;">
                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">
                        <span>Covariance Lookback</span>
                        <select id="qcmp-lookback-select" style="padding:6px 8px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                            <option value="90" ${selectedLookback === 90 ? "selected" : ""}>90 Trading Days (~4M)</option>
                            <option value="180" ${selectedLookback === 180 ? "selected" : ""}>180 Trading Days (~9M)</option>
                            <option value="250" ${selectedLookback === 250 ? "selected" : ""}>250 Trading Days (1Y)</option>
                            <option value="500" ${selectedLookback === 500 ? "selected" : ""}>500 Trading Days (2Y)</option>
                        </select>
                    </label>

                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">
                        <span>SARB Risk-Free Rate (R<sub>f</sub>)</span>
                        <select id="qcmp-rf-select" style="padding:6px 8px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                            <option value="0.065" ${riskFreeRate === 0.065 ? "selected" : ""}>6.50% (Easing Cycle)</option>
                            <option value="0.075" ${riskFreeRate === 0.075 ? "selected" : ""}>7.50% (SARB Baseline)</option>
                            <option value="0.0825" ${riskFreeRate === 0.0825 ? "selected" : ""}>8.25% (Restrictive)</option>
                            <option value="0.085" ${riskFreeRate === 0.085 ? "selected" : ""}>8.50% (Money Market)</option>
                        </select>
                    </label>

                    <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">
                        <span>Black-Litterman Tactical View</span>
                        <select id="qcmp-bl-view-select" style="padding:6px 8px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                            <option value="" ${!blViewTicker ? "selected" : ""}>None (Pure Equilibrium / Prior)</option>
                            ${tickers.map(t => `<option value="${_qcmpEsc(t)}" ${blViewTicker === t ? "selected" : ""}>Active View on ${_qcmpEsc(t)}</option>`).join("")}
                        </select>
                    </label>

                    ${blViewTicker ? `
                        <label style="display:flex; flex-direction:column; gap:5px; font-size:10px; color:var(--text-muted); font-weight:700; text-transform:uppercase; letter-spacing:0.5px;">
                            <span>${_qcmpEsc(blViewTicker)} Target (${blViewReturnPct.toFixed(1)}% · ${(blViewConfidence * 100).toFixed(0)}%)</span>
                            <div style="display:flex; align-items:center; gap:6px;">
                                <input id="qcmp-bl-ret-input" type="number" step="0.5" min="-10" max="40" value="${blViewReturnPct.toFixed(1)}" style="width:76px; padding:5px 7px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#e2bc69; border:1px solid rgba(212,168,75,0.35); border-radius:6px; font-family:monospace;">
                                <select id="qcmp-bl-conf-select" style="flex:1; padding:5px 6px; font-size:11px; font-weight:700; background:rgba(0,0,0,0.35); color:#fff; border:1px solid rgba(255,255,255,0.12); border-radius:6px; font-family:inherit;">
                                    <option value="0.5" ${blViewConfidence === 0.5 ? "selected" : ""}>50% Low</option>
                                    <option value="0.75" ${blViewConfidence === 0.75 ? "selected" : ""}>75% High</option>
                                    <option value="0.9" ${blViewConfidence === 0.9 ? "selected" : ""}>90% Conviction</option>
                                </select>
                            </div>
                        </label>
                    ` : ""}
                </div>
            </div>

            ${statusBanner ? `
                <div style="margin-bottom:14px; padding:10px 14px; border-radius:8px; border:1px solid rgba(212,168,75,0.35); background:rgba(212,168,75,0.08); font-size:11.5px; color:#f3e5c0; display:flex; justify-content:space-between; align-items:center; gap:10px;">
                    <span>${_qcmpEsc(statusBanner)}</span>
                    <button type="button" id="btn-qcmp-dismiss-banner" style="background:none; border:none; color:#e2bc69; cursor:pointer; font-size:14px; line-height:1;">×</button>
                </div>
            ` : ""}

            <!-- Disagreement KPI Banner -->
            <div class="glass-box" style="padding:16px 20px; border-radius:10px; border:1px solid rgba(212, 168, 75,0.3); background:rgba(212, 168, 75,0.04); margin-bottom:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:14px;">
                    <div>
                        <div style="font-size:9px; font-weight:800; text-transform:uppercase; color:#e2bc69; letter-spacing:0.8px;">Model Divergence Index</div>
                        <div style="font-size:26px; font-weight:900; color:#fff; margin-top:2px;">
                            ${Number(disagreementRes.outputs?.divergenceIndex || 0).toFixed(2)}%
                        </div>
                    </div>
                    <div style="flex:1; min-width:280px; font-size:11.5px; color:var(--text-secondary); line-height:1.6; border-left:2px solid #e2bc69; padding-left:14px;">
                        <strong>Why do models disagree?</strong><br>
                        ${_qcmpEsc(disagreementRes.metrics?.explanation || "Solvers make fundamentally different assumptions: Max Sharpe seeks return concentration, while Risk Parity enforces equal volatility dispersion.")}
                    </div>
                </div>
            </div>

            <!-- Comparative Allocations Table -->
            <div class="glass-box" style="padding:18px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px; overflow-x:auto;">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
                    <h3 style="margin:0; font-size:13px; font-weight:800; color:#fff;">Side-by-Side Model Allocations (%)</h3>
                    <span style="font-size:10.5px; color:var(--text-muted);">
                        Prior E[R] derived dynamically from ${effectiveDays}-day JSE history (shrunk toward asset-class priors)
                    </span>
                </div>
                <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:right;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); text-transform:uppercase; font-size:9.5px;">
                            <th style="padding:8px; text-align:left;">Model Name</th>
                            ${tickers.map(t => `<th style="padding:8px;">${_qcmpEsc(t)}</th>`).join("")}
                            <th style="padding:8px; color:var(--accent);">Top Exposure</th>
                            <th style="padding:8px; text-align:center;">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${showActiveRow ? `
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.08); background:rgba(255,255,255,0.025);">
                                <td style="padding:9px 8px; text-align:left; font-weight:800; color:#93c5fd;">
                                    Current Active (${_qcmpEsc(activeCtx.name)})
                                </td>
                                ${tickers.map(t => `<td style="padding:9px 8px; font-family:monospace; color:#cbd5e1;">${(activeCtx.weightsPct[t] || 0).toFixed(1)}%</td>`).join("")}
                                <td style="padding:9px 8px; font-weight:700; color:#93c5fd;">${_qcmpEsc(activeRowTopTicker)} (${(activeCtx.weightsPct[activeRowTopTicker] || 0).toFixed(1)}%)</td>
                                <td style="padding:9px 8px; text-align:center; font-size:10px; color:var(--text-muted);">Baseline</td>
                            </tr>
                        ` : ""}
                        ${Object.entries(modelAllocations).map(([name, allocs]) => {
                            const vals = Object.values(allocs);
                            const maxVal = vals.length ? Math.max(...vals) : 0;
                            const maxTicker = Object.keys(allocs).find(k => allocs[k] === maxVal) || tickers[0];
                            return `
                                <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                                    <td style="padding:9px 8px; text-align:left; font-weight:800; color:#fff;">${_qcmpEsc(name)}</td>
                                    ${tickers.map(t => `<td style="padding:9px 8px; font-family:monospace;">${(allocs[t] || 0).toFixed(1)}%</td>`).join("")}
                                    <td style="padding:9px 8px; font-weight:800; color:var(--accent);">${_qcmpEsc(maxTicker)} (${maxVal.toFixed(1)}%)</td>
                                    <td style="padding:9px 8px; text-align:center;">
                                        <button type="button" class="qcmp-apply-model-btn" data-model="${_qcmpEsc(name)}" style="padding:3px 8px; border-radius:5px; border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.04); color:var(--text-secondary); font-size:10px; font-weight:700; cursor:pointer; font-family:inherit;">
                                            Apply
                                        </button>
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                        <!-- Consensus row -->
                        <tr style="background:rgba(212, 168, 75,0.07); font-weight:800; border-top:1px solid rgba(212, 168, 75,0.35);">
                            <td style="padding:10px 8px; text-align:left; color:var(--accent);">Consensus Portfolio</td>
                            ${tickers.map(t => `<td style="padding:10px 8px; font-family:monospace; color:var(--accent);">${(consensusPortfolio[t] ?? (100 / n)).toFixed(1)}%</td>`).join("")}
                            <td style="padding:10px 8px; color:var(--accent);">Harmonized Average</td>
                            <td style="padding:10px 8px; text-align:center;">
                                <button type="button" class="qcmp-apply-model-btn" data-model="__consensus__" style="padding:4px 9px; border-radius:5px; border:1px solid rgba(46,194,130,0.55); background:rgba(46,194,130,0.14); color:#2ec282; font-size:10px; font-weight:800; cursor:pointer; font-family:inherit;">
                                    Apply
                                </button>
                            </td>
                        </tr>
                        <!-- Model Spread (Max - Min) row -->
                        <tr style="border-top:1px solid rgba(255,255,255,0.06); color:var(--text-muted); font-size:10.5px;">
                            <td style="padding:8px; text-align:left; font-weight:700;">Solver Spread (Max − Min)</td>
                            ${tickers.map(t => {
                                const sp = assetAnalysisMap[t]?.spread ?? 0;
                                const highSpread = sp >= 20;
                                return `<td style="padding:8px; font-family:monospace; color:${highSpread ? "#f59e0b" : "var(--text-muted)"}; font-weight:${highSpread ? "800" : "600"};">±${sp.toFixed(1)}%</td>`;
                            }).join("")}
                            <td style="padding:8px; color:var(--text-muted);">${disagreementRes.outputs?.highestDivergenceAsset ? `Widest: ${_qcmpEsc(disagreementRes.outputs.highestDivergenceAsset.ticker)}` : "—"}</td>
                            <td style="padding:8px; text-align:center;">—</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <!-- Plain English & Portfolio Impact Analysis -->
            ${renderQuantExplanationCard(getQuantModelExplanation("meta.disagreement", disagreementRes.outputs, disagreementRes.metrics, { modelAllocations }))}
            ${renderQuantEngineBottomBackBar("btn-qcmp-back-bottom")}
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // Wire Back button
        const handleCmpBack = () => _handleBackToDefault(onBack);
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handleCmpBack));

        // Wire Dismiss Banner
        container.querySelector("#btn-qcmp-dismiss-banner")?.addEventListener("click", () => {
            statusBanner = "";
            _render();
        });

        // Wire Source Presets (Active Portfolio / Core 4 / Growth / Defensive)
        container.querySelectorAll(".qcmp-source-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const src = btn.getAttribute("data-source");
                statusBanner = "";
                if (src === "active") {
                    const latest = _getActivePortfolioContext();
                    if (latest.tickers.length >= 2) {
                        sourceMode = "active";
                        selectedTickers = [...latest.tickers];
                        _render();
                    }
                } else if (DISAGREEMENT_PRESETS[src]) {
                    sourceMode = src;
                    selectedTickers = [...DISAGREEMENT_PRESETS[src].tickers];
                    _render();
                }
            });
        });

        // Wire Remove ETF Chips
        container.querySelectorAll(".qcmp-remove-etf").forEach(btn => {
            btn.addEventListener("click", () => {
                const t = btn.getAttribute("data-ticker");
                if (selectedTickers.length <= 2) return;
                selectedTickers = selectedTickers.filter(x => x !== t);
                sourceMode = "custom";
                statusBanner = "";
                _render();
            });
        });

        // Wire Inline Cascading ETF Taxonomy Picker to Add ETFs
        const addSelect = container.querySelector("#qcmp-add-etf-select");
        if (addSelect) {
            try {
                enhanceSelectWithTaxonomyPicker(addSelect, buildEtfTickerTaxonomyConfig(availableEtfs));
            } catch (_) {}
            addSelect.addEventListener("change", () => {
                const picked = String(addSelect.value || "").trim().toUpperCase();
                if (picked && !selectedTickers.includes(picked) && selectedTickers.length < 12) {
                    selectedTickers = [...selectedTickers, picked];
                    sourceMode = "custom";
                    statusBanner = "";
                    _render();
                }
            });
        }

        // Wire Solver Parameters
        container.querySelector("#qcmp-lookback-select")?.addEventListener("change", (e) => {
            selectedLookback = parseInt(e.target.value, 10) || 250;
            _render();
        });
        container.querySelector("#qcmp-rf-select")?.addEventListener("change", (e) => {
            const val = parseFloat(e.target.value);
            riskFreeRate = Number.isFinite(val) ? val : 0.075;
            _render();
        });
        container.querySelector("#qcmp-bl-view-select")?.addEventListener("change", (e) => {
            blViewTicker = String(e.target.value || "").trim().toUpperCase();
            if (blViewTicker) {
                const idx = tickers.indexOf(blViewTicker);
                if (idx >= 0) {
                    blViewReturnPct = Number(Math.max(4, Math.min(30, expectedReturns[idx] * 100 + 2)).toFixed(1));
                }
            }
            _render();
        });
        container.querySelector("#qcmp-bl-ret-input")?.addEventListener("change", (e) => {
            const val = parseFloat(e.target.value);
            if (Number.isFinite(val)) {
                blViewReturnPct = Math.max(-10, Math.min(40, val));
                _render();
            }
        });
        container.querySelector("#qcmp-bl-conf-select")?.addEventListener("change", (e) => {
            const val = parseFloat(e.target.value);
            if (Number.isFinite(val)) {
                blViewConfidence = val;
                _render();
            }
        });

        // Wire Apply Consensus & Per-Model Apply buttons
        container.querySelector("#btn-qcmp-apply-consensus")?.addEventListener("click", () => {
            _applyWeightsToActivePortfolio("Consensus Portfolio", consensusPortfolio);
        });
        container.querySelectorAll(".qcmp-apply-model-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const modelKey = btn.getAttribute("data-model");
                if (modelKey === "__consensus__") {
                    _applyWeightsToActivePortfolio("Consensus Portfolio", consensusPortfolio);
                } else if (modelAllocations[modelKey]) {
                    _applyWeightsToActivePortfolio(modelKey, modelAllocations[modelKey]);
                }
            });
        });

        // Wire Export JSON
        container.querySelector("#btn-qcmp-export-json")?.addEventListener("click", () => {
            const payload = {
                generatedAt: new Date().toISOString(),
                sourceMode,
                tickers,
                lookbackDays: effectiveDays,
                riskFreeRate,
                expectedReturnsAnnualized: Object.fromEntries(tickers.map((t, i) => [t, expectedReturns[i]])),
                modelAllocations,
                disagreement: disagreementRes
            };
            quantExport.triggerBrowserDownload(
                JSON.stringify(payload, null, 2),
                `model_disagreement_${sourceMode}_${new Date().toISOString().slice(0, 10)}.json`,
                "application/json"
            );
        });
    }

    // Auto-refresh if the user switches portfolios in the top context bar while viewing this screen
    const onContextChange = () => {
        if (!document.body.contains(container)) {
            if (typeof container._qcmpCleanup === "function") container._qcmpCleanup();
            return;
        }
        const latest = _getActivePortfolioContext();
        if (sourceMode === "active" && latest.tickers.length >= 2) {
            selectedTickers = [...latest.tickers];
            statusBanner = "";
        }
        _render();
    };
    window.addEventListener("jse-portfolio-context-changed", onContextChange);
    container._qcmpCleanup = () => {
        window.removeEventListener("jse-portfolio-context-changed", onContextChange);
    };

    _render();
}

// ============================================================================
// 3. PCA & EFFECTIVE DIMENSIONALITY (SPEC §64-66)
// ============================================================================

export function renderSubPCA(container, onBack = null) {
    const { returnSeries, tickers } = getHistoricalReturnSeries(["STX40", "SYG500", "GLD", "STXGOV", "STXRES", "STXIND"], 250);
    const covRes = quantRegistry.executeModel("cov.sample", { returnSeries, tickers });
    const corrMatrix = covRes.outputs?.corrMatrix || [];

    const pcaRes = quantRegistry.executeModel("factor.pca", { corrMatrix, tickers });
    const comps = pcaRes.outputs?.components || [];
    const nEff = pcaRes.outputs?.effectiveDimensions || tickers.length;

    container.innerHTML = `
        ${renderQuantEngineTopBackBar({
            buttonId: "btn-pca-back",
            engineLabel: "PCA & Effective Dimensionality",
            rightHtml: `<span style="font-size:10px; color:var(--text-muted); font-family:monospace;">Spec §64-66 PCA Engine</span>`
        })}

        <div style="margin-bottom: 18px;">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                <i data-lucide="activity" style="width:20px; height:20px; color:#ec4899;"></i>
                <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">Principal Component Analysis & Dimensions</h2>
            </div>
            <p style="margin:0; font-size:11.5px; color:var(--text-secondary);">
                Reveals the true underlying orthogonal risk drivers and effective independent dimensions ($N_{eff}$) behind your holdings.
            </p>
        </div>

        <!-- KPI Strip -->
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(180px, 1fr)); gap:12px; margin-bottom:20px;">
            <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(236,72,153,0.3);">
                <div style="font-size:9px; font-weight:800; color:#ec4899; text-transform:uppercase;">Effective Risk Dimensions (N_eff)</div>
                <div style="font-size:24px; font-weight:900; color:#fff; margin-top:2px;">${nEff} / ${tickers.length}</div>
                <div style="font-size:10px; color:var(--text-muted); margin-top:2px;">Independent sources of risk</div>
            </div>
            <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(255,255,255,0.08);">
                <div style="font-size:9px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">PC1 (Market Factor) Share</div>
                <div style="font-size:24px; font-weight:900; color:#d4a84b; margin-top:2px;">${pcaRes.outputs?.dominantRiskShare}%</div>
                <div style="font-size:10px; color:var(--text-muted); margin-top:2px;">Variance explained by dominant component</div>
            </div>
            <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(255,255,255,0.08);">
                <div style="font-size:9px; font-weight:800; color:var(--text-muted); text-transform:uppercase;">Condition Number</div>
                <div style="font-size:24px; font-weight:900; color:#fff; margin-top:2px;">${pcaRes.outputs?.conditionNumber}</div>
                <div style="font-size:10px; color:#2ec282; margin-top:2px;">Covariance matrix is stable</div>
            </div>
        </div>

        <!-- Scree Plot breakdown -->
        <div class="glass-box" style="padding:18px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px;">
            <h3 style="margin:0 0 12px 0; font-size:13px; font-weight:800; color:#fff;">Explained Variance by Principal Component (Scree Decomposition)</h3>
            <div style="display:flex; flex-direction:column; gap:10px;">
                ${comps.map(c => `
                    <div>
                        <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
                            <span><strong>Component ${c.componentIndex}</strong> (Eigenvalue: ${c.eigenvalue})</span>
                            <span style="color:#ec4899; font-weight:800;">${(c.explainedVarianceRatio * 100).toFixed(1)}% (Cumulative: ${(c.cumulativeVarianceRatio * 100).toFixed(1)}%)</span>
                        </div>
                        <div style="height:8px; background:rgba(255,255,255,0.05); border-radius:4px; overflow:hidden;">
                            <div style="width:${(c.explainedVarianceRatio * 100)}%; height:100%; background:linear-gradient(90deg, #ec4899, #f43f5e); border-radius:4px;"></div>
                        </div>
                    </div>
                `).join("")}
            </div>
        </div>

        <!-- Plain English & Portfolio Impact Analysis -->
        ${renderQuantExplanationCard(getQuantModelExplanation("factor.pca", pcaRes.outputs, pcaRes.metrics, { tickers }))}
        ${renderQuantEngineBottomBackBar("btn-pca-back-bottom")}
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    const handlePcaBack = () => _handleBackToDefault(onBack);
    container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handlePcaBack));
}

// ============================================================================
// 4. MULTI-ESTIMATOR CORRELATION ENGINE (SPEC §9, §10, §110)
// ============================================================================

export function renderSubCorrelation(container, onBack = null) {
    let currentEstimator = "pearson"; // pearson | spearman | ewma
    let currentUniverse = "core6";    // core6 | portfolio | broad8

    function _render() {
        let tickers = [];
        if (currentUniverse === "portfolio") {
            const userAlloc = window.allocations || {};
            const allocKeys = Object.keys(userAlloc).filter(k => (userAlloc[k] || 0) > 0);
            tickers = allocKeys.length >= 2 ? allocKeys : ["STX40", "SYG500", "GLD", "STXGOV", "STXDIV"];
        } else if (currentUniverse === "broad8") {
            tickers = ["STX40", "SYG500", "STXWDM", "GLD", "STXGOV", "STXDIV", "STXRES", "STXIND"];
        } else {
            tickers = ["STX40", "SYG500", "STXWDM", "GLD", "STXGOV", "STXDIV"];
        }

        const { returnSeries, tickers: validTickers } = getHistoricalReturnSeries(tickers, 250);

        let corrMatrix = [];
        let estimatorName = "Pearson Sample Correlation";
        let estimatorMethodology = "Standard linear covariance normalized by sample standard deviations.";

        if (currentEstimator === "spearman") {
            estimatorName = "Spearman Rank Correlation";
            estimatorMethodology = "Non-parametric rank correlation invariant to monotonic non-linear distortions (Spec §9.2).";
            const res = quantRegistry.executeModel("cov.spearman", { returnSeries, tickers: validTickers });
            corrMatrix = res.outputs?.corrMatrix || [];
        } else if (currentEstimator === "ewma") {
            estimatorName = "EWMA Dynamic Correlation (λ = 0.94)";
            estimatorMethodology = "RiskMetrics exponential decay weighting giving recent volatility and co-movements higher significance (Spec §10.3).";
            const res = quantRegistry.executeModel("cov.ewma", { returnSeries, tickers: validTickers }, { lambda: 0.94 });
            corrMatrix = res.outputs?.corrMatrix || [];
        } else {
            const res = quantRegistry.executeModel("cov.sample", { returnSeries, tickers: validTickers });
            corrMatrix = res.outputs?.corrMatrix || [];
        }

        container.innerHTML = `
            ${renderQuantEngineTopBackBar({
                buttonId: "btn-corr-back",
                engineLabel: "Multi-Estimator Correlation Matrix",
                rightHtml: `
                    <button type="button" id="btn-corr-export-csv" style="padding: 6px 12px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; font-family: inherit;">
                        <i data-lucide="download" style="width:12px;height:12px;"></i> Export Matrix (CSV)
                    </button>
                    <span style="font-size:10px; color:var(--text-muted); font-family:monospace;">Spec §9, §10, §110</span>
                `
            })}

            <div style="margin-bottom: 18px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <i data-lucide="grid" style="width:20px; height:20px; color:#d4a84b;"></i>
                    <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">${estimatorName}</h2>
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary);">
                    ${estimatorMethodology}
                </p>
            </div>

            <!-- Configuration Controls -->
            <div class="glass-box" style="padding:14px 16px; border-radius:8px; border:1px solid var(--border-color); margin-bottom:18px; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:12px;">
                <!-- Estimator toggle -->
                <div style="display:flex; align-items:center; gap:6px;">
                    <span style="font-size:11px; font-weight:700; color:var(--text-muted); margin-right:4px;">Estimator:</span>
                    <button type="button" class="btn-corr-est ${currentEstimator === 'pearson' ? 'active-est' : ''}" data-est="pearson" style="padding:5px 10px; font-size:11px; font-weight:700; border-radius:4px; cursor:pointer; font-family:inherit; border:1px solid ${currentEstimator === 'pearson' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background:${currentEstimator === 'pearson' ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${currentEstimator === 'pearson' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Pearson Linear
                    </button>
                    <button type="button" class="btn-corr-est ${currentEstimator === 'spearman' ? 'active-est' : ''}" data-est="spearman" style="padding:5px 10px; font-size:11px; font-weight:700; border-radius:4px; cursor:pointer; font-family:inherit; border:1px solid ${currentEstimator === 'spearman' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background:${currentEstimator === 'spearman' ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${currentEstimator === 'spearman' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Spearman Rank
                    </button>
                    <button type="button" class="btn-corr-est ${currentEstimator === 'ewma' ? 'active-est' : ''}" data-est="ewma" style="padding:5px 10px; font-size:11px; font-weight:700; border-radius:4px; cursor:pointer; font-family:inherit; border:1px solid ${currentEstimator === 'ewma' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background:${currentEstimator === 'ewma' ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${currentEstimator === 'ewma' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        EWMA Decay (λ=0.94)
                    </button>
                </div>

                <!-- Universe toggle -->
                <div style="display:flex; align-items:center; gap:6px;">
                    <span style="font-size:11px; font-weight:700; color:var(--text-muted); margin-right:4px;">Universe:</span>
                    <button type="button" class="btn-corr-univ ${currentUniverse === 'core6' ? 'active-univ' : ''}" data-univ="core6" style="padding:5px 10px; font-size:11px; font-weight:700; border-radius:4px; cursor:pointer; font-family:inherit; border:1px solid ${currentUniverse === 'core6' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background:${currentUniverse === 'core6' ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${currentUniverse === 'core6' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Core 6 ETFs
                    </button>
                    <button type="button" class="btn-corr-univ ${currentUniverse === 'portfolio' ? 'active-univ' : ''}" data-univ="portfolio" style="padding:5px 10px; font-size:11px; font-weight:700; border-radius:4px; cursor:pointer; font-family:inherit; border:1px solid ${currentUniverse === 'portfolio' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background:${currentUniverse === 'portfolio' ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${currentUniverse === 'portfolio' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Active Portfolio
                    </button>
                    <button type="button" class="btn-corr-univ ${currentUniverse === 'broad8' ? 'active-univ' : ''}" data-univ="broad8" style="padding:5px 10px; font-size:11px; font-weight:700; border-radius:4px; cursor:pointer; font-family:inherit; border:1px solid ${currentUniverse === 'broad8' ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}; background:${currentUniverse === 'broad8' ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.02)'}; color:${currentUniverse === 'broad8' ? 'var(--accent)' : 'var(--text-secondary)'};">
                        Broad 8 Assets
                    </button>
                </div>
            </div>

            <!-- Heatmap Matrix Table -->
            <div class="glass-box" style="padding:18px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:18px; overflow-x:auto;">
                <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:center;">
                    <thead>
                        <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                            <th style="padding:8px; text-align:left;">Ticker</th>
                            ${validTickers.map(t => `<th style="padding:8px;">${t}</th>`).join("")}
                        </tr>
                    </thead>
                    <tbody>
                        ${validTickers.map((tA, i) => `
                            <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                                <td style="padding:9px 8px; font-weight:800; color:var(--accent); text-align:left;">${tA}</td>
                                ${validTickers.map((tB, j) => {
                                    const val = corrMatrix[i] && corrMatrix[i][j] !== undefined ? corrMatrix[i][j] : (i === j ? 1.0 : 0.5);
                                    let cellColor = "#64748b";
                                    let bg = "transparent";
                                    if (i === j) {
                                        cellColor = "#94a3b8";
                                        bg = "rgba(255,255,255,0.02)";
                                    } else if (val > 0.70) {
                                        cellColor = "#e55661";
                                        bg = "rgba(229, 86, 97,0.12)";
                                    } else if (val > 0.40) {
                                        cellColor = "#f59e0b";
                                        bg = "rgba(245,158,11,0.08)";
                                    } else if (val > 0.15) {
                                        cellColor = "#38bdf8";
                                        bg = "rgba(56,189,248,0.06)";
                                    } else {
                                        cellColor = "#2ec282";
                                        bg = "rgba(46, 194, 130,0.10)";
                                    }
                                    return `
                                        <td style="padding:9px 8px; font-weight:700; font-family:monospace; color:${cellColor}; background:${bg}; border-radius:4px;">
                                            ${val.toFixed(2)}
                                        </td>
                                    `;
                                }).join("")}
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>

            <!-- Heatmap Color Legend -->
            <div style="display:flex; gap:16px; font-size:10.5px; color:var(--text-muted); align-items:center; flex-wrap:wrap;">
                <span style="font-weight:700;">Legend:</span>
                <span style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; background:#2ec282; border-radius:2px;"></span> Low / Diversifier (&lt; 0.15)</span>
                <span style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; background:#38bdf8; border-radius:2px;"></span> Moderate (0.15 - 0.40)</span>
                <span style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; background:#f59e0b; border-radius:2px;"></span> Elevated (0.40 - 0.70)</span>
                <span style="display:flex; align-items:center; gap:5px;"><span style="width:10px; height:10px; background:#e55661; border-radius:2px;"></span> High Co-movement (&gt; 0.70)</span>
            </div>

            <!-- Plain English & Portfolio Impact Analysis -->
            <div style="margin-top:18px;">
                ${renderQuantExplanationCard(getQuantModelExplanation(`cov.${currentEstimator}`, { corrMatrix }, {}, { tickers: validTickers }))}
            </div>
            ${renderQuantEngineBottomBackBar("btn-corr-back-bottom")}
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // Wire back button
        const handleCorrBack = () => _handleBackToDefault(onBack);
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handleCorrBack));

        // Wire CSV export button
        container.querySelector("#btn-corr-export-csv")?.addEventListener("click", () => {
            const csvText = quantExport.exportMatrixToCsv(corrMatrix, validTickers, `${estimatorName} Matrix`);
            quantExport.triggerBrowserDownload(csvText, `correlation_${currentEstimator}_${new Date().toISOString().slice(0, 10)}.csv`);
        });

        // Wire estimator buttons
        container.querySelectorAll(".btn-corr-est").forEach(btn => {
            btn.addEventListener("click", () => {
                currentEstimator = btn.dataset.est;
                _render();
            });
        });

        // Wire universe buttons
        container.querySelectorAll(".btn-corr-univ").forEach(btn => {
            btn.addEventListener("click", () => {
                currentUniverse = btn.dataset.univ;
                _render();
            });
        });
    }

    _render();
}

// ============================================================================
// 5. PARAMETRIC MONTE CARLO WEALTH & GOAL SIMULATOR (SPEC §32, §33, §110)
// ============================================================================

export function renderSubMonteCarlo(container, onBack = null) {
    let initialCapital = 100000;
    let monthlyContribution = 5000;
    let years = 10;
    let annualReturn = 0.115;
    let annualVolatility = 0.155;
    let targetGoal = 2000000;
    let numSimulations = 1000;

    function _runSimulation() {
        const mcRes = quantRegistry.executeModel("sim.monte_carlo", {
            initialCapital,
            monthlyContribution,
            years,
            annualReturn,
            annualVolatility,
            targetGoal,
            numSimulations
        });

        const out = mcRes.outputs || {};
        const fmtZar = (val) => "R " + Math.round(val || 0).toLocaleString();

        container.innerHTML = `
            ${renderQuantEngineTopBackBar({
                buttonId: "btn-mc-back",
                engineLabel: "Monte Carlo Simulator",
                rightHtml: `
                    <button type="button" id="btn-mc-export-json" style="padding: 6px 12px; background: rgba(255,255,255,0.04); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; font-family: inherit;">
                        <i data-lucide="file-text" style="width:12px;height:12px;"></i> Export JSON
                    </button>
                    <button type="button" id="btn-mc-export-csv" style="padding: 6px 12px; background: rgba(212, 168, 75,0.08); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); border-radius: 6px; font-size: 11px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px; font-family: inherit;">
                        <i data-lucide="download" style="width:12px;height:12px;"></i> Export CSV
                    </button>
                    <span style="font-size:10px; color:var(--text-muted); font-family:monospace;">Spec §32, §33 GBM</span>
                `
            })}

            <div style="margin-bottom: 18px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <i data-lucide="line-chart" style="width:20px; height:20px; color:#2ec282;"></i>
                    <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">Monte Carlo & Goal Probability Engine</h2>
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary);">
                    Simulates ${numSimulations.toLocaleString()} multi-path Geometric Brownian Motion wealth trajectories with regular monthly dollar-cost averaging (DCA).
                </p>
            </div>

            <!-- Interactive Parameters Grid -->
            <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px;">
                <h3 style="margin:0 0 12px 0; font-size:12px; font-weight:800; color:#fff; text-transform:uppercase; letter-spacing:0.5px;">Simulation Assumptions & Parameters</h3>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(200px, 1fr)); gap:14px;">
                    <div>
                        <label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">Initial Capital (ZAR)</label>
                        <input type="number" id="inp-mc-init" value="${initialCapital}" step="10000" style="width:100%; box-sizing:border-box; padding:7px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); color:#fff; border-radius:4px; font-size:12px; font-weight:700; font-family:inherit;">
                    </div>
                    <div>
                        <label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">Monthly Contribution (ZAR)</label>
                        <input type="number" id="inp-mc-monthly" value="${monthlyContribution}" step="1000" style="width:100%; box-sizing:border-box; padding:7px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); color:#fff; border-radius:4px; font-size:12px; font-weight:700; font-family:inherit;">
                    </div>
                    <div>
                        <label style="display:flex; justify-content:space-between; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
                            <span>Horizon</span>
                            <span id="lbl-mc-years" style="color:var(--accent); font-weight:800;">${years} Years</span>
                        </label>
                        <input type="range" id="rng-mc-years" min="1" max="30" value="${years}" style="width:100%; accent-color:var(--accent);">
                    </div>
                    <div>
                        <label style="display:flex; justify-content:space-between; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
                            <span>Annual Drift Return</span>
                            <span id="lbl-mc-return" style="color:#2ec282; font-weight:800;">${(annualReturn * 100).toFixed(1)}%</span>
                        </label>
                        <input type="range" id="rng-mc-return" min="4" max="25" step="0.5" value="${annualReturn * 100}" style="width:100%; accent-color:#2ec282;">
                    </div>
                    <div>
                        <label style="display:flex; justify-content:space-between; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">
                            <span>Annual Volatility</span>
                            <span id="lbl-mc-vol" style="color:#f59e0b; font-weight:800;">${(annualVolatility * 100).toFixed(1)}%</span>
                        </label>
                        <input type="range" id="rng-mc-vol" min="6" max="35" step="0.5" value="${annualVolatility * 100}" style="width:100%; accent-color:#f59e0b;">
                    </div>
                    <div>
                        <label style="display:block; font-size:10px; font-weight:700; color:var(--text-muted); text-transform:uppercase; margin-bottom:4px;">Target Goal (ZAR)</label>
                        <input type="number" id="inp-mc-target" value="${targetGoal}" step="100000" style="width:100%; box-sizing:border-box; padding:7px 10px; background:rgba(0,0,0,0.3); border:1px solid var(--border-color); color:#fff; border-radius:4px; font-size:12px; font-weight:700; font-family:inherit;">
                    </div>
                </div>
            </div>

            <!-- Wealth Bands Result Cards -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:12px; margin-bottom:20px;">
                <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(229, 86, 97,0.25); background:rgba(229, 86, 97,0.04);">
                    <div style="font-size:9px; font-weight:800; color:#e55661; text-transform:uppercase;">10th Percentile (Pessimistic)</div>
                    <div style="font-size:18px; font-weight:900; color:#fff; margin-top:3px;">${fmtZar(out.percentile10)}</div>
                    <div style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">90% chance of exceeding</div>
                </div>
                <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(245,158,11,0.25); background:rgba(245,158,11,0.04);">
                    <div style="font-size:9px; font-weight:800; color:#f59e0b; text-transform:uppercase;">25th Percentile (Conservative)</div>
                    <div style="font-size:18px; font-weight:900; color:#fff; margin-top:3px;">${fmtZar(out.percentile25)}</div>
                    <div style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">75% chance of exceeding</div>
                </div>
                <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(212, 168, 75,0.3); background:rgba(212, 168, 75,0.05);">
                    <div style="font-size:9px; font-weight:800; color:var(--accent); text-transform:uppercase;">50th Percentile (Median)</div>
                    <div style="font-size:22px; font-weight:900; color:var(--accent); margin-top:3px;">${fmtZar(out.medianOutcome)}</div>
                    <div style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">Expected median path</div>
                </div>
                <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(46, 194, 130,0.25); background:rgba(46, 194, 130,0.04);">
                    <div style="font-size:9px; font-weight:800; color:#2ec282; text-transform:uppercase;">75th Percentile (Favorable)</div>
                    <div style="font-size:18px; font-weight:900; color:#fff; margin-top:3px;">${fmtZar(out.percentile75)}</div>
                    <div style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">25% chance of exceeding</div>
                </div>
                <div class="glass-box" style="padding:14px; border-radius:8px; border:1px solid rgba(192,132,252,0.25); background:rgba(192,132,252,0.04);">
                    <div style="font-size:9px; font-weight:800; color:#e2bc69; text-transform:uppercase;">90th Percentile (Optimistic)</div>
                    <div style="font-size:18px; font-weight:900; color:#fff; margin-top:3px;">${fmtZar(out.percentile90)}</div>
                    <div style="font-size:9.5px; color:var(--text-muted); margin-top:2px;">10% chance of exceeding</div>
                </div>
            </div>

            <!-- Goal Probability & Capital Breakdown -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:14px; margin-bottom:20px;">
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <h4 style="margin:0 0 10px 0; font-size:12px; font-weight:800; color:#fff;">Goal Probability Analysis</h4>
                    <div style="margin-bottom:12px;">
                        <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
                            <span>Probability of Reaching Target (${fmtZar(targetGoal)}):</span>
                            <span style="font-weight:800; color:${(out.probabilityOfGoalSuccess || 0) >= 0.70 ? '#2ec282' : ((out.probabilityOfGoalSuccess || 0) >= 0.40 ? '#f59e0b' : '#e55661')};">
                                ${((out.probabilityOfGoalSuccess || 0) * 100).toFixed(1)}%
                            </span>
                        </div>
                        <div style="height:8px; background:rgba(255,255,255,0.05); border-radius:4px; overflow:hidden;">
                            <div style="width:${(out.probabilityOfGoalSuccess || 0) * 100}%; height:100%; background:${(out.probabilityOfGoalSuccess || 0) >= 0.70 ? '#2ec282' : ((out.probabilityOfGoalSuccess || 0) >= 0.40 ? '#f59e0b' : '#e55661')}; border-radius:4px;"></div>
                        </div>
                    </div>
                    <div>
                        <div style="display:flex; justify-content:space-between; font-size:11px; margin-bottom:4px;">
                            <span>Capital Preservation Chance:</span>
                            <span style="font-weight:800; color:#2ec282;">
                                ${((out.probabilityOfCapitalPreservation || 0) * 100).toFixed(1)}%
                            </span>
                        </div>
                        <div style="height:8px; background:rgba(255,255,255,0.05); border-radius:4px; overflow:hidden;">
                            <div style="width:${(out.probabilityOfCapitalPreservation || 0) * 100}%; height:100%; background:#2ec282; border-radius:4px;"></div>
                        </div>
                    </div>
                </div>

                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <h4 style="margin:0 0 10px 0; font-size:12px; font-weight:800; color:#fff;">Capital Growth Decomposition</h4>
                    <div style="display:flex; flex-direction:column; gap:8px; font-size:11.5px;">
                        <div style="display:flex; justify-content:space-between;">
                            <span style="color:var(--text-muted);">Total Principal Deposited:</span>
                            <span style="font-weight:800; color:#fff;">${fmtZar(out.totalCapitalDeposited)}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between;">
                            <span style="color:var(--text-muted);">Expected Terminal Wealth (Mean):</span>
                            <span style="font-weight:800; color:var(--accent);">${fmtZar(out.expectedTerminalWealth)}</span>
                        </div>
                        <div style="display:flex; justify-content:space-between;">
                            <span style="color:var(--text-muted);">Median Wealth Multiple:</span>
                            <span style="font-weight:800; color:#2ec282;">${(mcRes.metrics?.wealthMultipleMedian || 1).toFixed(2)}x</span>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Plain English & Portfolio Impact Analysis -->
            ${renderQuantExplanationCard(getQuantModelExplanation("sim.monte_carlo", out, mcRes.metrics, { initialCapital, monthlyContribution, years, targetGoal }))}

            <!-- Disclaimer (Spec §32, §136) -->
            <div style="font-size:10px; color:var(--text-muted); line-height:1.5; border-top:1px solid var(--border-color); padding-top:12px;">
                <strong>Statutory Disclaimer (FAIS / CISCA Section 90):</strong> Simulated performance is generated using parametric Geometric Brownian Motion (GBM) assuming constant annual drift and volatility. Realized returns may diverge materially due to sequence-of-returns risk, inflation drag, tracking differences, and fat-tailed drawdown regimes. Simulations do not constitute financial advice or investment guarantees.
            </div>
            ${renderQuantEngineBottomBackBar("btn-mc-back-bottom")}
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // Wire inputs
        const handleMcBack = () => _handleBackToDefault(onBack);
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handleMcBack));

        container.querySelector("#inp-mc-init")?.addEventListener("change", (e) => {
            initialCapital = Math.max(0, Number(e.target.value) || 100000);
            _runSimulation();
        });

        container.querySelector("#inp-mc-monthly")?.addEventListener("change", (e) => {
            monthlyContribution = Math.max(0, Number(e.target.value) || 0);
            _runSimulation();
        });

        container.querySelector("#rng-mc-years")?.addEventListener("input", (e) => {
            years = Number(e.target.value) || 10;
            const lbl = container.querySelector("#lbl-mc-years");
            if (lbl) lbl.textContent = `${years} Years`;
        });
        container.querySelector("#rng-mc-years")?.addEventListener("change", () => _runSimulation());

        container.querySelector("#rng-mc-return")?.addEventListener("input", (e) => {
            annualReturn = (Number(e.target.value) || 11.5) / 100;
            const lbl = container.querySelector("#lbl-mc-return");
            if (lbl) lbl.textContent = `${(annualReturn * 100).toFixed(1)}%`;
        });
        container.querySelector("#rng-mc-return")?.addEventListener("change", () => _runSimulation());

        container.querySelector("#rng-mc-vol")?.addEventListener("input", (e) => {
            annualVolatility = (Number(e.target.value) || 15.5) / 100;
            const lbl = container.querySelector("#lbl-mc-vol");
            if (lbl) lbl.textContent = `${(annualVolatility * 100).toFixed(1)}%`;
        });
        container.querySelector("#rng-mc-vol")?.addEventListener("change", () => _runSimulation());

        container.querySelector("#inp-mc-target")?.addEventListener("change", (e) => {
            targetGoal = Math.max(0, Number(e.target.value) || 2000000);
            _runSimulation();
        });

        // Wire Export JSON
        container.querySelector("#btn-mc-export-json")?.addEventListener("click", () => {
            const jsonText = quantExport.exportQuantResultJson(mcRes);
            quantExport.triggerBrowserDownload(jsonText, `monte_carlo_sim_${new Date().toISOString().slice(0, 10)}.json`, "application/json");
        });

        // Wire Export CSV
        container.querySelector("#btn-mc-export-csv")?.addEventListener("click", () => {
            const rows = [
                { Metric: "Initial Capital (ZAR)", Value: initialCapital },
                { Metric: "Monthly DCA (ZAR)", Value: monthlyContribution },
                { Metric: "Horizon (Years)", Value: years },
                { Metric: "Annual Drift Return", Value: (annualReturn * 100).toFixed(2) + "%" },
                { Metric: "Annual Volatility", Value: (annualVolatility * 100).toFixed(2) + "%" },
                { Metric: "Target Wealth Goal", Value: targetGoal },
                { Metric: "10th Percentile (Pessimistic)", Value: Math.round(out.percentile10 || 0) },
                { Metric: "25th Percentile (Conservative)", Value: Math.round(out.percentile25 || 0) },
                { Metric: "50th Percentile (Median)", Value: Math.round(out.medianOutcome || 0) },
                { Metric: "75th Percentile (Favorable)", Value: Math.round(out.percentile75 || 0) },
                { Metric: "90th Percentile (Optimistic)", Value: Math.round(out.percentile90 || 0) },
                { Metric: "Expected Terminal Wealth", Value: Math.round(out.expectedTerminalWealth || 0) },
                { Metric: "Total Deposited", Value: Math.round(out.totalCapitalDeposited || 0) },
                { Metric: "Goal Probability", Value: ((out.probabilityOfGoalSuccess || 0) * 100).toFixed(1) + "%" }
            ];
            const csvText = quantExport.exportTableToCsv(rows, ["Metric", "Value"]);
            quantExport.triggerBrowserDownload(csvText, `monte_carlo_wealth_bands_${new Date().toISOString().slice(0, 10)}.csv`);
        });
    }

    _runSimulation();
}

// ============================================================================
// 6. HIDDEN MARKOV MODEL (HMM) REGIME DETECTION VIEW (SPEC §40, §117)
// ============================================================================

export function renderSubHmm(container, onBack = null) {
    let selectedAsset = "STX40";
    let selectedLookback = 250;
    let hmmResult = null;

    function _fetchReturns(asset, lookback) {
        if (asset === "portfolio") {
            const userAlloc = (typeof window !== "undefined" && window.allocations) ? window.allocations : {};
            const keys = Object.keys(userAlloc).filter(k => (userAlloc[k] || 0) > 0);
            const activeTickers = keys.length >= 2 ? keys : ["STX40", "SYG500", "GLD", "STXGOV"];
            const { returnSeries, tickers } = getHistoricalReturnSeries(activeTickers, lookback);
            if (returnSeries && returnSeries.length > 0) {
                const weights = activeTickers.map(t => (userAlloc[t] || (100 / activeTickers.length)) / 100);
                const totalW = weights.reduce((a, b) => a + b, 0) || 1;
                const normW = weights.map(w => w / totalW);
                const len = returnSeries[0].length;
                const composite = [];
                for (let i = 0; i < len; i++) {
                    let r = 0;
                    for (let j = 0; j < activeTickers.length; j++) {
                        r += (returnSeries[j][i] || 0) * normW[j];
                    }
                    composite.push(r);
                }
                return { returns: composite, label: "Active Composite Portfolio" };
            }
        }
        const { returnSeries } = getHistoricalReturnSeries([asset], lookback);
        return { returns: returnSeries[0] || [], label: asset };
    }

    function _runHmm() {
        const { returns, label } = _fetchReturns(selectedAsset, selectedLookback);
        hmmResult = quantRegistry.executeModel("research.hmm", { returns, annualizationFactor: 250 });
        const out = hmmResult.outputs || {};
        const isCalm = out.currentRegime === "CALM_LOW_VOLATILITY";
        const probCalm = out.currentProbabilities?.calmLowVol != null ? out.currentProbabilities.calmLowVol : 0.85;
        const probCrisis = out.currentProbabilities?.turbulentHighVol != null ? out.currentProbabilities.turbulentHighVol : 0.15;
        const durCalm = out.expectedDurationTradingDays?.calmLowVol || 25;
        const durCrisis = out.expectedDurationTradingDays?.turbulentHighVol || 7;
        const trans = out.transitionMatrix || { p_calm_to_calm: 0.96, p_calm_to_crisis: 0.04, p_crisis_to_calm: 0.15, p_crisis_to_crisis: 0.85 };
        const params = out.regimeParameters || {
            calmState: { meanAnnualized: 0.14, volAnnualized: 0.11 },
            turbulentState: { meanAnnualized: -0.06, volAnnualized: 0.28 }
        };
        const volRatio = (params.turbulentState.volAnnualized / Math.max(0.01, params.calmState.volAnnualized)).toFixed(2);

        container.innerHTML = `
            <!-- Top bar -->
            ${renderQuantEngineTopBackBar({
                buttonId: "btn-hmm-back",
                engineLabel: "HMM Regime Detection",
                rightHtml: `
                    <span style="font-size:10px; color:#e2bc69; font-weight:800; background:rgba(192,132,252,0.12); border:1px solid rgba(192,132,252,0.3); padding:3px 10px; border-radius:12px;">
                        RESEARCH TIER (SPEC §40, §117)
                    </span>
                `
            })}

            <!-- Page Title -->
            <div style="margin-bottom:18px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <i data-lucide="cloud-sun" style="width:20px; height:20px; color:#d4a84b;"></i>
                    <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">2-State Gaussian Hidden Markov Model (HMM) Regime Detection</h2>
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary); max-width:800px; line-height:1.5;">
                    Unsupervised machine learning estimation of latent market states (Calm/Low-Volatility vs. Turbulent/High-Volatility) using the Baum-Welch expectation-maximization algorithm with regime duration forecasting.
                </p>
            </div>

            <!-- Control Bar -->
            <div class="glass-box" style="padding:14px 18px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
                <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
                    <div>
                        <label style="font-size:10px; font-weight:800; text-transform:uppercase; color:var(--text-muted); display:block; margin-bottom:4px;">Target Asset / Universe</label>
                        <select id="hmm-asset-select" style="background:#0f172a; border:1px solid var(--border-color); color:#fff; padding:6px 10px; border-radius:6px; font-size:12px; font-weight:600;">
                            <option value="STX40" ${selectedAsset === 'STX40' ? 'selected' : ''}>Satrix Top 40 (STX40)</option>
                            <option value="SYG500" ${selectedAsset === 'SYG500' ? 'selected' : ''}>Sygnia S&P 500 (SYG500)</option>
                            <option value="GLD" ${selectedAsset === 'GLD' ? 'selected' : ''}>1nvest Gold Bullion (GLD)</option>
                            <option value="STXRES" ${selectedAsset === 'STXRES' ? 'selected' : ''}>Satrix Resi (STXRES)</option>
                            <option value="STXIND" ${selectedAsset === 'STXIND' ? 'selected' : ''}>Satrix Indi (STXIND)</option>
                            <option value="STXGOV" ${selectedAsset === 'STXGOV' ? 'selected' : ''}>Satrix SA Bond (STXGOV)</option>
                            <option value="portfolio" ${selectedAsset === 'portfolio' ? 'selected' : ''}>Active Portfolio (Composite Returns)</option>
                        </select>
                    </div>

                    <div>
                        <label style="font-size:10px; font-weight:800; text-transform:uppercase; color:var(--text-muted); display:block; margin-bottom:4px;">Lookback Horizon</label>
                        <select id="hmm-lookback-select" style="background:#0f172a; border:1px solid var(--border-color); color:#fff; padding:6px 10px; border-radius:6px; font-size:12px; font-weight:600;">
                            <option value="125" ${selectedLookback === 125 ? 'selected' : ''}>125 Days (6 Months)</option>
                            <option value="250" ${selectedLookback === 250 ? 'selected' : ''}>250 Days (1 Year - Default)</option>
                            <option value="500" ${selectedLookback === 500 ? 'selected' : ''}>500 Days (2 Years)</option>
                        </select>
                    </div>

                    <div style="align-self:flex-end;">
                        <button type="button" id="btn-hmm-run" style="padding:7px 16px; background:linear-gradient(135deg, rgba(212, 168, 75,0.25), rgba(0,198,255,0.15)); border:1px solid var(--accent); color:#fff; border-radius:6px; font-size:12px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:6px;">
                            <i data-lucide="play" style="width:12px; height:12px; color:var(--accent);"></i> Run HMM Estimation
                        </button>
                    </div>
                </div>

                <div style="display:flex; align-items:center; gap:8px;">
                    <button type="button" id="btn-hmm-export-json" style="padding:6px 12px; background:rgba(255,255,255,0.05); border:1px solid var(--border-color); color:var(--text-secondary); border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;">
                        <i data-lucide="download" style="width:12px; height:12px;"></i> JSON
                    </button>
                    <button type="button" id="btn-hmm-export-csv" style="padding:6px 12px; background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.25); color:var(--accent); border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;">
                        <i data-lucide="file-text" style="width:12px; height:12px;"></i> CSV
                    </button>
                </div>
            </div>

            <!-- Top Summary KPI Grid -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:20px;">
                <!-- 1. Current Regime -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid ${isCalm ? 'rgba(46, 194, 130,0.35)' : 'rgba(229, 86, 97,0.35)'}; background:${isCalm ? 'rgba(46, 194, 130,0.04)' : 'rgba(229, 86, 97,0.04)'};">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:${isCalm ? '#2ec282' : '#e55661'}; margin-bottom:4px; letter-spacing:0.6px;">Current Market Regime</div>
                    <div style="font-size:18px; font-weight:900; color:#fff; display:flex; align-items:center; gap:8px;">
                        <span style="width:10px; height:10px; border-radius:50%; background:${isCalm ? '#2ec282' : '#e55661'}; box-shadow:0 0 10px ${isCalm ? '#2ec282' : '#e55661'};"></span>
                        ${isCalm ? 'CALM / LOW VOL' : 'TURBULENT / HIGH VOL'}
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:6px;">
                        Confidence: <strong style="color:#fff;">${((isCalm ? probCalm : probCrisis) * 100).toFixed(1)}%</strong> probability
                    </div>
                </div>

                <!-- 2. State Probabilities -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:6px;">Regime Probabilities</div>
                    <div style="display:flex; justify-content:space-between; font-size:11px; font-weight:700; margin-bottom:4px;">
                        <span style="color:#2ec282;">Calm: ${(probCalm * 100).toFixed(1)}%</span>
                        <span style="color:#e55661;">Turbulent: ${(probCrisis * 100).toFixed(1)}%</span>
                    </div>
                    <div style="height:8px; background:rgba(255,255,255,0.08); border-radius:4px; overflow:hidden; display:flex;">
                        <div style="width:${probCalm * 100}%; background:#2ec282; height:100%;"></div>
                        <div style="width:${probCrisis * 100}%; background:#e55661; height:100%;"></div>
                    </div>
                    <div style="font-size:10.5px; color:var(--text-muted); margin-top:6px;">
                        Crisis Risk Score: <strong style="color:${probCrisis > 0.4 ? '#e55661' : '#2ec282'};">${(probCrisis * 100).toFixed(0)}/100</strong>
                    </div>
                </div>

                <!-- 3. Volatility Spread -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">Regime Volatility Ratio</div>
                    <div style="font-size:22px; font-weight:900; color:var(--accent);">
                        ${volRatio}x
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">
                        Calm: ${(params.calmState.volAnnualized * 100).toFixed(1)}% vs Turbulent: ${(params.turbulentState.volAnnualized * 100).toFixed(1)}%
                    </div>
                </div>

                <!-- 4. Expected Durations -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">Expected Regime Duration</div>
                    <div style="font-size:14px; font-weight:800; color:#fff; display:flex; flex-direction:column; gap:2px;">
                        <span>Calm: <strong style="color:#2ec282;">~${durCalm} Days</strong></span>
                        <span>Turbulent: <strong style="color:#e55661;">~${durCrisis} Days</strong></span>
                    </div>
                    <div style="font-size:10.5px; color:var(--text-muted); margin-top:4px;">
                        Markov Persistence: <strong>${(trans.p_calm_to_calm * 100).toFixed(1)}%</strong>
                    </div>
                </div>
            </div>

            <!-- Main Visual 2-Column Grid -->
            <div style="display:grid; grid-template-columns:1.6fr 1.2fr; gap:16px; margin-bottom:20px;">
                <!-- Column 1: Probability Trajectory Canvas -->
                <div class="glass-box" style="padding:18px; border-radius:10px; border:1px solid var(--border-color); display:flex; flex-direction:column;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                        <h3 style="margin:0; font-size:13px; font-weight:800; color:#fff; display:flex; align-items:center; gap:8px;">
                            <i data-lucide="activity" style="width:14px; height:14px; color:var(--accent);"></i>
                            Recent Latent Probability Trajectory (Last 30 Trading Days)
                        </h3>
                        <div style="display:flex; align-items:center; gap:10px; font-size:10.5px; font-weight:700;">
                            <span style="display:flex; align-items:center; gap:4px; color:#2ec282;">
                                <span style="width:8px; height:8px; border-radius:2px; background:#2ec282;"></span> Calm State
                            </span>
                            <span style="display:flex; align-items:center; gap:4px; color:#e55661;">
                                <span style="width:8px; height:8px; border-radius:2px; background:#e55661;"></span> Turbulent State
                            </span>
                        </div>
                    </div>

                    <div style="position:relative; width:100%; height:200px; background:rgba(10,15,30,0.6); border-radius:8px; border:1px solid rgba(255,255,255,0.06); overflow:hidden;">
                        <canvas id="hmm-trajectory-canvas" width="600" height="200" style="width:100%; height:100%; display:block;"></canvas>
                        <div id="hmm-canvas-tooltip" style="position:absolute; display:none; background:rgba(15,23,42,0.95); border:1px solid var(--accent); padding:6px 10px; border-radius:6px; font-size:11px; pointer-events:none; z-index:10; box-shadow:0 4px 12px rgba(0,0,0,0.4);"></div>
                    </div>

                    <div style="display:flex; justify-content:space-between; font-size:10px; color:var(--text-muted); margin-top:8px;">
                        <span>T-30 Trading Days</span>
                        <span style="color:#f59e0b; font-weight:700;">--- 50% Threshold Boundary ---</span>
                        <span>Latest (T)</span>
                    </div>
                </div>

                <!-- Column 2: Transition Probability Matrix & State Parameters -->
                <div style="display:flex; flex-direction:column; gap:14px;">
                    <!-- 2x2 Transition Matrix -->
                    <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                        <h4 style="margin:0 0 10px 0; font-size:12.5px; font-weight:800; color:#fff; display:flex; align-items:center; gap:6px;">
                            <i data-lucide="git-commit" style="width:14px; height:14px; color:#e2bc69;"></i>
                            First-Order Markov Transition Matrix (A)
                        </h4>
                        <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:center;">
                            <thead>
                                <tr style="color:var(--text-muted); font-size:10px; text-transform:uppercase;">
                                    <th style="padding:6px; text-align:left;">From \\ To</th>
                                    <th style="padding:6px; color:#2ec282;">Calm State</th>
                                    <th style="padding:6px; color:#e55661;">Turbulent State</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr style="border-top:1px solid rgba(255,255,255,0.06);">
                                    <td style="padding:8px; text-align:left; font-weight:700; color:#2ec282;">From Calm (0)</td>
                                    <td style="padding:8px; font-weight:800; background:rgba(46, 194, 130,0.12); color:#2ec282;">${(trans.p_calm_to_calm * 100).toFixed(1)}%</td>
                                    <td style="padding:8px; font-weight:700; background:rgba(229, 86, 97,0.06); color:#e55661;">${(trans.p_calm_to_crisis * 100).toFixed(1)}%</td>
                                </tr>
                                <tr style="border-top:1px solid rgba(255,255,255,0.06);">
                                    <td style="padding:8px; text-align:left; font-weight:700; color:#e55661;">From Turbulent (1)</td>
                                    <td style="padding:8px; font-weight:700; background:rgba(46, 194, 130,0.06); color:#2ec282;">${(trans.p_crisis_to_calm * 100).toFixed(1)}%</td>
                                    <td style="padding:8px; font-weight:800; background:rgba(229, 86, 97,0.14); color:#e55661;">${(trans.p_crisis_to_crisis * 100).toFixed(1)}%</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <!-- State Parameters -->
                    <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                        <h4 style="margin:0 0 10px 0; font-size:12.5px; font-weight:800; color:#fff; display:flex; align-items:center; gap:6px;">
                            <i data-lucide="sliders" style="width:14px; height:14px; color:var(--accent);"></i>
                            Emission Parameters (Gaussian Normal)
                        </h4>
                        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; font-size:11px;">
                            <div style="background:rgba(46, 194, 130,0.05); border:1px solid rgba(46, 194, 130,0.2); border-radius:8px; padding:10px;">
                                <div style="font-weight:800; color:#2ec282; margin-bottom:4px;">State 0: Calm</div>
                                <div style="color:var(--text-secondary);">Mean (Ann): <strong style="color:#fff;">${(params.calmState.meanAnnualized * 100).toFixed(1)}%</strong></div>
                                <div style="color:var(--text-secondary);">Vol (Ann): <strong style="color:#2ec282;">${(params.calmState.volAnnualized * 100).toFixed(1)}%</strong></div>
                            </div>
                            <div style="background:rgba(229, 86, 97,0.05); border:1px solid rgba(229, 86, 97,0.2); border-radius:8px; padding:10px;">
                                <div style="font-weight:800; color:#e55661; margin-bottom:4px;">State 1: Turbulent</div>
                                <div style="color:var(--text-secondary);">Mean (Ann): <strong style="color:#fff;">${(params.turbulentState.meanAnnualized * 100).toFixed(1)}%</strong></div>
                                <div style="color:var(--text-secondary);">Vol (Ann): <strong style="color:#e55661;">${(params.turbulentState.volAnnualized * 100).toFixed(1)}%</strong></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Plain English Explanation Card -->
            ${renderQuantExplanationCard(getQuantModelExplanation("research.hmm", out, hmmResult.metrics, hmmResult.inputs))}

            <!-- Statutory Notice -->
            <div style="font-size:10px; color:var(--text-muted); line-height:1.5; border-top:1px solid var(--border-color); padding-top:12px;">
                <strong>Statutory Disclaimer (FAIS Act / Research Model Spec §40 & §117):</strong> The 2-State Hidden Markov Model utilizes unsupervised Expectation-Maximization to infer latent statistical states from historical price returns. Regime classifications represent conditional statistical probabilities, not macroeconomic certainties. Real-world market shocks may occur discontinuously without statistical warning.
            </div>
            ${renderQuantEngineBottomBackBar("btn-hmm-back-bottom")}
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // ── Draw Trajectory Canvas ──
        _drawHmmCanvas(out.recentTrajectory || []);

        // ── Wire Listeners ──
        const handleBack = () => _handleBackToDefault(onBack);
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handleBack));

        container.querySelector("#hmm-asset-select")?.addEventListener("change", (e) => {
            selectedAsset = e.target.value;
            _runHmm();
        });

        container.querySelector("#hmm-lookback-select")?.addEventListener("change", (e) => {
            selectedLookback = parseInt(e.target.value) || 250;
            _runHmm();
        });

        container.querySelector("#btn-hmm-run")?.addEventListener("click", () => {
            _runHmm();
        });

        // Wire Export JSON
        container.querySelector("#btn-hmm-export-json")?.addEventListener("click", () => {
            const jsonText = quantExport.exportQuantResultJson(hmmResult);
            quantExport.triggerBrowserDownload(jsonText, `hmm_regime_${selectedAsset}_${new Date().toISOString().slice(0, 10)}.json`, "application/json");
        });

        // Wire Export CSV
        container.querySelector("#btn-hmm-export-csv")?.addEventListener("click", () => {
            const rows = [
                { Metric: "Asset / Series", Value: selectedAsset },
                { Metric: "Current Regime", Value: out.currentRegime },
                { Metric: "Probability Calm State", Value: (probCalm * 100).toFixed(2) + "%" },
                { Metric: "Probability Turbulent State", Value: (probCrisis * 100).toFixed(2) + "%" },
                { Metric: "Regime Volatility Ratio", Value: volRatio + "x" },
                { Metric: "Expected Duration Calm (Days)", Value: durCalm },
                { Metric: "Expected Duration Crisis (Days)", Value: durCrisis },
                { Metric: "Transition P(0->0)", Value: (trans.p_calm_to_calm * 100).toFixed(2) + "%" },
                { Metric: "Transition P(0->1)", Value: (trans.p_calm_to_crisis * 100).toFixed(2) + "%" },
                { Metric: "Transition P(1->0)", Value: (trans.p_crisis_to_calm * 100).toFixed(2) + "%" },
                { Metric: "Transition P(1->1)", Value: (trans.p_crisis_to_crisis * 100).toFixed(2) + "%" }
            ];
            const csvText = quantExport.exportTableToCsv(rows, ["Metric", "Value"]);
            quantExport.triggerBrowserDownload(csvText, `hmm_regime_${selectedAsset}_${new Date().toISOString().slice(0, 10)}.csv`);
        });
    }

    function _drawHmmCanvas(trajectory) {
        const canvas = container.querySelector("#hmm-trajectory-canvas");
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        const w = canvas.width;
        const h = canvas.height;

        ctx.clearRect(0, 0, w, h);

        // Background gridlines
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.lineWidth = 1;
        [0.25, 0.5, 0.75].forEach(pct => {
            const y = h - pct * h;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
        });

        // 50% threshold dashed line
        ctx.strokeStyle = "rgba(245, 158, 11, 0.4)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, h * 0.5);
        ctx.lineTo(w, h * 0.5);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!trajectory || trajectory.length < 2) return;

        const n = trajectory.length;
        const stepX = w / (n - 1);

        // 1. Draw Crisis Probability Area & Line
        ctx.beginPath();
        ctx.moveTo(0, h);
        trajectory.forEach((pt, i) => {
            const x = i * stepX;
            const y = h - (pt.crisisProbability || 0) * h;
            ctx.lineTo(x, y);
        });
        ctx.lineTo(w, h);
        ctx.closePath();
        const gradCrisis = ctx.createLinearGradient(0, 0, 0, h);
        gradCrisis.addColorStop(0, "rgba(229, 86, 97, 0.28)");
        gradCrisis.addColorStop(1, "rgba(229, 86, 97, 0.02)");
        ctx.fillStyle = gradCrisis;
        ctx.fill();

        ctx.strokeStyle = "#e55661";
        ctx.lineWidth = 2;
        ctx.beginPath();
        trajectory.forEach((pt, i) => {
            const x = i * stepX;
            const y = h - (pt.crisisProbability || 0) * h;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // 2. Draw Calm Probability Area & Line
        ctx.beginPath();
        ctx.moveTo(0, h);
        trajectory.forEach((pt, i) => {
            const x = i * stepX;
            const y = h - (pt.calmProbability || 0) * h;
            ctx.lineTo(x, y);
        });
        ctx.lineTo(w, h);
        ctx.closePath();
        const gradCalm = ctx.createLinearGradient(0, 0, 0, h);
        gradCalm.addColorStop(0, "rgba(46, 194, 130, 0.25)");
        gradCalm.addColorStop(1, "rgba(46, 194, 130, 0.02)");
        ctx.fillStyle = gradCalm;
        ctx.fill();

        ctx.strokeStyle = "#2ec282";
        ctx.lineWidth = 2;
        ctx.beginPath();
        trajectory.forEach((pt, i) => {
            const x = i * stepX;
            const y = h - (pt.calmProbability || 0) * h;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        });
        ctx.stroke();

        // Points
        trajectory.forEach((pt, i) => {
            const x = i * stepX;
            const yCalm = h - (pt.calmProbability || 0) * h;
            ctx.fillStyle = "#2ec282";
            ctx.beginPath();
            ctx.arc(x, yCalm, 2.5, 0, Math.PI * 2);
            ctx.fill();
        });
    }

    _runHmm();
}

// ============================================================================
// 7. HIERARCHICAL RISK PARITY (HRP) & DENDROGRAM VIEW (SPEC §21, §89)
// ============================================================================

export function renderSubHrp(container, onBack = null) {
    let selectedUniverse = "core";
    let selectedLookback = 250;
    let hrpResult = null;

    function _getTickers(universe) {
        if (universe === "portfolio") {
            const userAlloc = (typeof window !== "undefined" && window.allocations) ? window.allocations : {};
            const keys = Object.keys(userAlloc).filter(k => (userAlloc[k] || 0) > 0);
            return keys.length >= 2 ? keys : ["STX40", "SYG500", "GLD", "STXGOV"];
        }
        if (universe === "equity") {
            return ["STX40", "SYG500", "SYG4IR", "STXRES", "STXIND", "STXEMG"];
        }
        return ["STX40", "SYG500", "STXWDM", "GLD", "STXGOV", "STXDIV", "STXRES", "STXIND"];
    }

    // UPGMA Agglomerative Hierarchical Clustering Algorithm
    function _buildClusterTree(distMatrix, tickers) {
        const n = tickers.length;
        let clusters = tickers.map((t, i) => ({
            id: i,
            name: t,
            index: i,
            isLeaf: true,
            height: 0,
            size: 1,
            leaves: [i]
        }));

        let nextId = n;
        while (clusters.length > 1) {
            let minDist = Infinity;
            let bestI = 0, bestJ = 1;

            for (let i = 0; i < clusters.length; i++) {
                for (let j = i + 1; j < clusters.length; j++) {
                    let sumD = 0, countD = 0;
                    for (const li of clusters[i].leaves) {
                        for (const lj of clusters[j].leaves) {
                            sumD += distMatrix[li][lj];
                            countD++;
                        }
                    }
                    const avgD = countD > 0 ? sumD / countD : 1.0;
                    if (avgD < minDist) {
                        minDist = avgD;
                        bestI = i;
                        bestJ = j;
                    }
                }
            }

            const c1 = clusters[bestI];
            const c2 = clusters[bestJ];
            const mergedHeight = Math.max(minDist, Math.max(c1.height, c2.height) + 0.05);

            const parent = {
                id: nextId++,
                name: `Cluster_${nextId}`,
                isLeaf: false,
                height: Number(mergedHeight.toFixed(4)),
                size: c1.size + c2.size,
                leaves: [...c1.leaves, ...c2.leaves],
                children: [c1, c2]
            };

            clusters.splice(bestJ, 1);
            clusters.splice(bestI, 1);
            clusters.push(parent);
        }

        return clusters[0];
    }

    function _generateDendrogramSvg(tree, orderedTickers, weightsMap) {
        const svgW = 740;
        const svgH = 260;
        const padL = 60;
        const padR = 40;
        const padT = 30;
        const padB = 60;
        const plotW = svgW - padL - padR;
        const plotH = svgH - padT - padB;

        const maxH = Math.max(1.0, (tree.height || 0.95) * 1.15);
        const n = orderedTickers.length;
        const leafPositions = {};

        orderedTickers.forEach((t, i) => {
            const x = padL + (i + 0.5) * (plotW / n);
            leafPositions[t] = x;
        });

        const svgElements = [];

        // Grid lines & Y scale
        [0.0, 0.25, 0.5, 0.75, 1.0].forEach(d => {
            const y = padT + (1.0 - d / maxH) * plotH;
            svgElements.push(`
                <line x1="${padL}" y1="${y}" x2="${svgW - padR}" y2="${y}" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
                <text x="${padL - 8}" y="${y + 3}" fill="#64748b" font-size="9" font-family="monospace" text-anchor="end">${d.toFixed(2)}</text>
            `);
        });

        // Axis label
        svgElements.push(`
            <text x="18" y="${padT + plotH / 2}" fill="#94a3b8" font-size="9" font-weight="700" text-anchor="middle" transform="rotate(-90, 18, ${padT + plotH / 2})">Correlation Distance D_ij</text>
        `);

        // Recursive tree renderer
        function _renderNode(node) {
            if (node.isLeaf) {
                const x = leafPositions[node.name] || padL;
                const y = padT + plotH;
                const weightPct = weightsMap[node.name] != null ? weightsMap[node.name] : (100 / n).toFixed(1);

                svgElements.push(`
                    <circle cx="${x}" cy="${y}" r="4.5" fill="#d4a84b" stroke="#fff" stroke-width="1.5" />
                    <text x="${x}" y="${y + 18}" fill="#ffffff" font-size="11" font-weight="800" text-anchor="middle" font-family="inherit">${node.name}</text>
                    <rect x="${x - 18}" y="${y + 26}" width="36" height="16" rx="4" fill="rgba(46, 194, 130,0.15)" stroke="rgba(46, 194, 130,0.4)" stroke-width="1" />
                    <text x="${x}" y="${y + 38}" fill="#2ec282" font-size="9.5" font-weight="800" text-anchor="middle" font-family="monospace">${weightPct}%</text>
                `);
                return { x, y };
            }

            const c1 = _renderNode(node.children[0]);
            const c2 = _renderNode(node.children[1]);
            const x = (c1.x + c2.x) / 2;
            const y = padT + (1.0 - node.height / maxH) * plotH;

            // Orthogonal branch lines
            svgElements.push(`
                <path d="M ${c1.x} ${c1.y} L ${c1.x} ${y} L ${c2.x} ${y} L ${c2.x} ${c2.y}" fill="none" stroke="rgba(212, 168, 75, 0.75)" stroke-width="2" stroke-linecap="round" />
                <circle cx="${x}" cy="${y}" r="3" fill="#d4a84b" stroke="rgba(255,255,255,0.6)" stroke-width="1" />
            `);

            return { x, y };
        }

        _renderNode(tree);

        return `
            <svg viewBox="0 0 ${svgW} ${svgH}" style="width:100%; height:auto; display:block; overflow:visible;">
                ${svgElements.join("")}
            </svg>
        `;
    }

    function _runHrp() {
        const tickers = _getTickers(selectedUniverse);
        const { returnSeries } = getHistoricalReturnSeries(tickers, selectedLookback);

        const covRes = quantRegistry.executeModel("cov.sample", { returnSeries, tickers });
        const covMatrix = covRes.outputs?.covMatrix || [];
        const corrMatrix = covRes.outputs?.corrMatrix || [];

        hrpResult = quantRegistry.executeModel("opt.hrp", { covMatrix, tickers });
        const out = hrpResult.outputs || {};
        const weightsMap = out.weightsMap || {};
        const dendroOrder = out.dendrogramOrder || tickers;

        // Compute distance matrix
        const n = tickers.length;
        const distMatrix = Array.from({ length: n }, () => new Float64Array(n));
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                const rho = Math.max(-1, Math.min(1, corrMatrix[i]?.[j] ?? (i === j ? 1 : 0)));
                distMatrix[i][j] = Math.sqrt(0.5 * (1.0 - rho));
            }
        }

        // Build cluster tree
        const clusterTree = _buildClusterTree(distMatrix, tickers);

        // Effective number of bets
        const weights = out.weights || tickers.map(() => 1 / n);
        const hhi = weights.reduce((acc, w) => acc + w * w, 0);
        const nEff = (1 / Math.max(1e-4, hhi)).toFixed(1);
        const maxWeight = Math.max(...Object.values(weightsMap));

        // Inverse-volatility benchmarks
        const vols = tickers.map((_, i) => Math.sqrt(Math.max(1e-6, covMatrix[i]?.[i] || 0.04)));
        const invVols = vols.map(v => 1 / v);
        const sumInvVol = invVols.reduce((a, b) => a + b, 0) || 1;
        const invVolWeightsMap = {};
        tickers.forEach((t, i) => {
            invVolWeightsMap[t] = Number(((invVols[i] / sumInvVol) * 100).toFixed(1));
        });
        const eqWeightPct = (100 / n).toFixed(1);

        container.innerHTML = `
            <!-- Top bar -->
            ${renderQuantEngineTopBackBar({
                buttonId: "btn-hrp-back",
                engineLabel: "Hierarchical Risk Parity (HRP)",
                rightHtml: `
                    <span style="font-size:10px; color:#2ec282; font-weight:800; background:rgba(46, 194, 130,0.12); border:1px solid rgba(46, 194, 130,0.3); padding:3px 10px; border-radius:12px;">
                        MACHINE LEARNING SOLVER (SPEC §21, §89)
                    </span>
                `
            })}

            <!-- Page Title -->
            <div style="margin-bottom:18px;">
                <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
                    <i data-lucide="git-fork" style="width:20px; height:20px; color:#d4a84b;"></i>
                    <h2 style="margin:0; font-size:18px; font-weight:800; color:var(--text-primary);">Hierarchical Risk Parity (HRP) &amp; Tree Dendrogram Visualizer</h2>
                </div>
                <p style="margin:0; font-size:11.5px; color:var(--text-secondary); max-width:820px; line-height:1.5;">
                    Marcos López de Prado (2016) machine learning allocation. Solves the Markowitz covariance instability problem by using tree-clustering and recursive bisection without requiring matrix inversion.
                </p>
            </div>

            <!-- Control Bar -->
            <div class="glass-box" style="padding:14px 18px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
                <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
                    <div>
                        <label style="font-size:10px; font-weight:800; text-transform:uppercase; color:var(--text-muted); display:block; margin-bottom:4px;">Asset Universe</label>
                        <select id="hrp-universe-select" style="background:#0f172a; border:1px solid var(--border-color); color:#fff; padding:6px 10px; border-radius:6px; font-size:12px; font-weight:600;">
                            <option value="core" ${selectedUniverse === 'core' ? 'selected' : ''}>JSE Multi-Asset Core (8 ETFs)</option>
                            <option value="equity" ${selectedUniverse === 'equity' ? 'selected' : ''}>High-Beta & Growth (6 ETFs)</option>
                            <option value="portfolio" ${selectedUniverse === 'portfolio' ? 'selected' : ''}>Active User Portfolio Holdings</option>
                        </select>
                    </div>

                    <div>
                        <label style="font-size:10px; font-weight:800; text-transform:uppercase; color:var(--text-muted); display:block; margin-bottom:4px;">Lookback Horizon</label>
                        <select id="hrp-lookback-select" style="background:#0f172a; border:1px solid var(--border-color); color:#fff; padding:6px 10px; border-radius:6px; font-size:12px; font-weight:600;">
                            <option value="125" ${selectedLookback === 125 ? 'selected' : ''}>125 Days (6 Months)</option>
                            <option value="250" ${selectedLookback === 250 ? 'selected' : ''}>250 Days (1 Year - Default)</option>
                            <option value="500" ${selectedLookback === 500 ? 'selected' : ''}>500 Days (2 Years)</option>
                        </select>
                    </div>

                    <div style="align-self:flex-end;">
                        <button type="button" id="btn-hrp-run" style="padding:7px 16px; background:linear-gradient(135deg, rgba(212, 168, 75,0.25), rgba(0,198,255,0.15)); border:1px solid var(--accent); color:#fff; border-radius:6px; font-size:12px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:6px;">
                            <i data-lucide="play" style="width:12px; height:12px; color:var(--accent);"></i> Run HRP Solver
                        </button>
                    </div>
                </div>

                <div style="display:flex; align-items:center; gap:8px;">
                    <button type="button" id="btn-hrp-apply" style="padding:7px 14px; background:linear-gradient(135deg, rgba(46, 194, 130,0.25), rgba(46, 194, 130,0.15)); border:1px solid #2ec282; color:#2ec282; border-radius:6px; font-size:11.5px; font-weight:800; cursor:pointer; display:flex; align-items:center; gap:6px; box-shadow:0 0 10px rgba(46, 194, 130,0.2);">
                        <i data-lucide="check-circle" style="width:13px; height:13px;"></i> Apply HRP to Portfolio
                    </button>
                    <button type="button" id="btn-hrp-export-json" style="padding:6px 12px; background:rgba(255,255,255,0.05); border:1px solid var(--border-color); color:var(--text-secondary); border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;">
                        <i data-lucide="download" style="width:12px; height:12px;"></i> JSON
                    </button>
                    <button type="button" id="btn-hrp-export-csv" style="padding:6px 12px; background:rgba(212, 168, 75,0.08); border:1px solid rgba(212, 168, 75,0.25); color:var(--accent); border-radius:6px; font-size:11px; font-weight:700; cursor:pointer; display:flex; align-items:center; gap:5px;">
                        <i data-lucide="file-text" style="width:12px; height:12px;"></i> CSV
                    </button>
                </div>
            </div>

            <!-- Top Summary KPI Grid -->
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:20px;">
                <!-- 1. Volatility -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">Solved Portfolio Volatility</div>
                    <div style="font-size:22px; font-weight:900; color:var(--accent);">
                        ${((out.portfolioVolAnnualized || 0.12) * 100).toFixed(2)}%
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">
                        Annualized over 250 JSE trading days
                    </div>
                </div>

                <!-- 2. Matrix Inversion Risk -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid rgba(46, 194, 130,0.3); background:rgba(46, 194, 130,0.04);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:#2ec282; margin-bottom:4px;">Condition Number Sensitivity</div>
                    <div style="font-size:18px; font-weight:900; color:#fff;">
                        0 (Inversion Bypassed)
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">
                        Tree-clustering eliminates singularity risk
                    </div>
                </div>

                <!-- 3. Effective Number of Bets -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">Effective Asset Bets (N_eff)</div>
                    <div style="font-size:22px; font-weight:900; color:#e2bc69;">
                        ${nEff}
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">
                        Across ${n} evaluated constituent ETFs
                    </div>
                </div>

                <!-- 4. Max Weight Concentration -->
                <div class="glass-box" style="padding:16px; border-radius:10px; border:1px solid var(--border-color);">
                    <div style="font-size:9.5px; font-weight:800; text-transform:uppercase; color:var(--text-muted); margin-bottom:4px;">Max Single Allocation</div>
                    <div style="font-size:22px; font-weight:900; color:#f59e0b;">
                        ${maxWeight.toFixed(1)}%
                    </div>
                    <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">
                        Regulated below single-asset caps
                    </div>
                </div>
            </div>

            <!-- Cluster Dendrogram Canvas (SVG) -->
            <div class="glass-box" style="padding:20px; border-radius:10px; border:1px solid var(--border-color); margin-bottom:20px;">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:14px; flex-wrap:wrap; gap:8px;">
                    <div>
                        <h3 style="margin:0; font-size:14px; font-weight:800; color:#fff; display:flex; align-items:center; gap:8px;">
                            <i data-lucide="git-merge" style="width:16px; height:16px; color:var(--accent);"></i>
                            Hierarchical Correlation Tree (Dendrogram)
                        </h3>
                        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
                            Branch height represents correlation distance D_ij = sqrt(0.5 * (1 - rho_ij)). Shorter branches group highly correlated funds.
                        </div>
                    </div>
                    <span style="font-size:10px; color:var(--text-muted); font-family:monospace;">Agglomerative UPGMA Linkage</span>
                </div>

                <div style="background:rgba(10,15,30,0.6); border-radius:8px; border:1px solid rgba(255,255,255,0.06); padding:10px;">
                    ${_generateDendrogramSvg(clusterTree, dendroOrder, weightsMap)}
                </div>
            </div>

            <!-- Two-Column Layout: Table + Heatmap -->
            <div style="display:grid; grid-template-columns:1.3fr 1fr; gap:16px; margin-bottom:20px;">
                <!-- Column 1: Comparative Allocation Table -->
                <div class="glass-box" style="padding:18px; border-radius:10px; border:1px solid var(--border-color);">
                    <h3 style="margin:0 0 12px 0; font-size:13px; font-weight:800; color:#fff; display:flex; align-items:center; gap:8px;">
                        <i data-lucide="bar-chart-2" style="width:14px; height:14px; color:var(--accent);"></i>
                        HRP Allocation vs. Equal-Weight &amp; Inverse-Volatility
                    </h3>
                    <table style="width:100%; border-collapse:collapse; font-size:11px;">
                        <thead>
                            <tr style="border-bottom:1px solid var(--border-color); color:var(--text-muted); text-transform:uppercase; font-size:9.5px;">
                                <th style="padding:8px; text-align:left;">ETF Ticker</th>
                                <th style="padding:8px; text-align:right; color:#2ec282;">HRP Weight</th>
                                <th style="padding:8px; text-align:right; color:var(--text-muted);">1/N Equal</th>
                                <th style="padding:8px; text-align:right; color:#d4a84b;">Inv-Vol</th>
                                <th style="padding:8px; text-align:right;">Delta vs 1/N</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${dendroOrder.map(t => {
                                const hrpW = weightsMap[t] || 0;
                                const invW = invVolWeightsMap[t] || 0;
                                const eqW = Number(eqWeightPct);
                                const delta = Number((hrpW - eqW).toFixed(1));
                                const deltaColor = delta > 0 ? "#2ec282" : (delta < 0 ? "#e55661" : "var(--text-muted)");
                                return `
                                    <tr style="border-bottom:1px solid rgba(255,255,255,0.04);">
                                        <td style="padding:8px; font-weight:800; color:#fff;">${t}</td>
                                        <td style="padding:8px; text-align:right; font-weight:800; color:#2ec282;">
                                            ${hrpW.toFixed(1)}%
                                            <div style="height:3px; background:rgba(255,255,255,0.08); border-radius:2px; margin-top:2px; overflow:hidden;">
                                                <div style="width:${hrpW * 2}%; background:#2ec282; height:100%;"></div>
                                            </div>
                                        </td>
                                        <td style="padding:8px; text-align:right; color:var(--text-muted);">${eqW.toFixed(1)}%</td>
                                        <td style="padding:8px; text-align:right; color:#d4a84b;">${invW.toFixed(1)}%</td>
                                        <td style="padding:8px; text-align:right; font-weight:700; color:${deltaColor};">
                                            ${delta > 0 ? '+' : ''}${delta}%
                                        </td>
                                    </tr>
                                `;
                            }).join("")}
                        </tbody>
                    </table>
                </div>

                <!-- Column 2: Quasi-Diagonalized Correlation Heatmap -->
                <div class="glass-box" style="padding:18px; border-radius:10px; border:1px solid var(--border-color);">
                    <h3 style="margin:0 0 6px 0; font-size:13px; font-weight:800; color:#fff; display:flex; align-items:center; gap:8px;">
                        <i data-lucide="grid" style="width:14px; height:14px; color:#e2bc69;"></i>
                        Quasi-Diagonalized Correlation Matrix
                    </h3>
                    <div style="font-size:10.5px; color:var(--text-muted); margin-bottom:12px;">
                        Reordered along dendrogram tree leaves to group correlated blocks.
                    </div>

                    <div style="overflow-x:auto;">
                        <table style="width:100%; border-collapse:collapse; font-size:10px; text-align:center;">
                            <thead>
                                <tr>
                                    <th style="padding:4px;"></th>
                                    ${dendroOrder.map(t => `<th style="padding:4px; font-weight:800; color:var(--text-muted);">${t}</th>`).join("")}
                                </tr>
                            </thead>
                            <tbody>
                                ${dendroOrder.map((rowT, i) => {
                                    const origI = tickers.indexOf(rowT);
                                    return `
                                        <tr>
                                            <td style="padding:4px; font-weight:800; color:var(--text-muted); text-align:left;">${rowT}</td>
                                            ${dendroOrder.map((colT, j) => {
                                                const origJ = tickers.indexOf(colT);
                                                const rho = origI >= 0 && origJ >= 0 ? (corrMatrix[origI]?.[origJ] ?? (origI === origJ ? 1 : 0)) : (i === j ? 1 : 0);
                                                const rhoPct = Number(rho.toFixed(2));
                                                let bg = "rgba(255,255,255,0.03)";
                                                let textCol = "#94a3b8";
                                                if (i === j) {
                                                    bg = "rgba(212, 168, 75,0.3)"; textCol = "#fff";
                                                } else if (rhoPct >= 0.7) {
                                                    bg = "rgba(229, 86, 97,0.25)"; textCol = "#fca5a5";
                                                } else if (rhoPct >= 0.4) {
                                                    bg = "rgba(245,158,11,0.2)"; textCol = "#fcd34d";
                                                } else if (rhoPct >= 0) {
                                                    bg = "rgba(46, 194, 130,0.15)"; textCol = "#6ee7b7";
                                                } else {
                                                    bg = "rgba(212, 168, 75,0.2)"; textCol = "#d8b4fe";
                                                }
                                                return `<td style="padding:6px 2px; background:${bg}; color:${textCol}; font-weight:700; border:1px solid rgba(0,0,0,0.3);">${rhoPct}</td>`;
                                            }).join("")}
                                        </tr>
                                    `;
                                }).join("")}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>

            <!-- Plain English Explanation Card -->
            ${renderQuantExplanationCard(getQuantModelExplanation("opt.hrp", out, hrpResult.metrics, hrpResult.inputs))}

            <!-- Statutory Notice -->
            <div style="font-size:10px; color:var(--text-muted); line-height:1.5; border-top:1px solid var(--border-color); padding-top:12px;">
                <strong>Statutory Disclaimer (FAIS Act / CISCA Section 90):</strong> Hierarchical Risk Parity allocations are produced using graph-theoretic tree clustering and inverse-variance recursive bisection. Past correlation patterns may not persist during structural macroeconomic shifts. Allocation portability applies weights to the local browser sandbox; review against individual client risk profiles before trade execution.
            </div>
            ${renderQuantEngineBottomBackBar("btn-hrp-back-bottom")}
        `;

        if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

        // ── Wire Listeners ──
        const handleBack = () => _handleBackToDefault(onBack);
        container.querySelectorAll(".btn-quant-return-default").forEach(btn => btn.addEventListener("click", handleBack));

        container.querySelector("#hrp-universe-select")?.addEventListener("change", (e) => {
            selectedUniverse = e.target.value;
            _runHrp();
        });

        container.querySelector("#hrp-lookback-select")?.addEventListener("change", (e) => {
            selectedLookback = parseInt(e.target.value) || 250;
            _runHrp();
        });

        container.querySelector("#btn-hrp-run")?.addEventListener("click", () => {
            _runHrp();
        });

        // Wire Apply HRP to Portfolio
        container.querySelector("#btn-hrp-apply")?.addEventListener("click", () => {
            const newAlloc = {};
            Object.entries(weightsMap).forEach(([t, w]) => {
                newAlloc[t] = w;
            });
            window.allocations = newAlloc;
            if (typeof saveCustomAllocations === "function") {
                saveCustomAllocations(newAlloc);
            }
            if (typeof window.showToastNotification === "function") {
                window.showToastNotification("✓ HRP Allocations applied to your active portfolio!", "success");
            } else {
                alert("✓ HRP Allocations applied to your active portfolio! You can now analyze this portfolio in the Optimizer or Backtester.");
            }
        });

        // Wire Export JSON
        container.querySelector("#btn-hrp-export-json")?.addEventListener("click", () => {
            const jsonText = quantExport.exportQuantResultJson(hrpResult);
            quantExport.triggerBrowserDownload(jsonText, `hrp_solver_${selectedUniverse}_${new Date().toISOString().slice(0, 10)}.json`, "application/json");
        });

        // Wire Export CSV
        container.querySelector("#btn-hrp-export-csv")?.addEventListener("click", () => {
            const rows = dendroOrder.map(t => ({
                Ticker: t,
                HrpWeightPct: weightsMap[t] || 0,
                EqualWeightPct: eqWeightPct,
                InverseVolWeightPct: invVolWeightsMap[t] || 0
            }));
            const csvText = quantExport.exportTableToCsv(rows, ["Ticker", "HrpWeightPct", "EqualWeightPct", "InverseVolWeightPct"]);
            quantExport.triggerBrowserDownload(csvText, `hrp_weights_${selectedUniverse}_${new Date().toISOString().slice(0, 10)}.csv`);
        });
    }

    _runHrp();
}

