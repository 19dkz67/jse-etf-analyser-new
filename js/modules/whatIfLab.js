/**
 * js/modules/whatIfLab.js
 * JSE ETF Intelligence Platform — Interactive What-If Scenario Lab Sandbox
 *
 * Implements Section 32 of Master Architecture Specification:
 * CURRENT PORTFOLIO → SCENARIO → ALTERNATIVE ALLOCATION → COMPARE
 *
 * Features:
 * - Side-by-side comparison of Baseline vs Scenario Portfolio
 * - Asset swapping (e.g. swap STX40 for SYG500 or STXGVI for GLD)
 * - Weight adjustments with real-time normalization
 * - Cash injection modeling (e.g. +R 50,000)
 * - Real-time calculation of deltas:
 *     * Δ CAGR (Expected Return)
 *     * Δ Annualized Volatility
 *     * Δ Sharpe Ratio (SARB 7.50% Rf)
 *     * Δ Max Drawdown
 *     * Δ Dividend Yield
 *     * Δ Weighted TER (Fee Drag)
 *     * Δ Offshore vs Domestic Allocation
 *     * Δ Single-Stock Look-Through Concentration
 * - One-click "Apply Scenario to Active Portfolio"
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { evaluatePortfolioPerformance, DEFAULT_SA_RISK_FREE_RATE } from "../core/calcEngine.js";
import { analyzeHiddenConcentration } from "./hiddenConcentration.js";

/**
 * Evaluates comprehensive metrics for a given portfolio allocation
 * @param {Object} allocations - { TICKER: weightPct }
 * @param {Object[]} allEtfs - Catalog array
 * @param {Object} priceHistoryMap - { TICKER: number[] }
 * @param {number} portfolioValue - Value in ZAR (default: 100,000)
 * @returns {Object} Comprehensive portfolio metrics
 */
export function evaluatePortfolioSnapshot(allocations, allEtfs = [], priceHistoryMap = {}, portfolioValue = 100000) {
    const tickers = Object.keys(allocations).filter(t => (allocations[t] || 0) > 0);
    if (tickers.length === 0) return null;

    const totalWeight = tickers.reduce((s, t) => s + Number(allocations[t]), 0) || 100;
    const normalized = {};
    tickers.forEach(t => { normalized[t] = (Number(allocations[t]) / totalWeight) * 100; });

    // 1. Performance and Risk from CalcEngine
    let perf = evaluatePortfolioPerformance(normalized, priceHistoryMap);
    if (!perf) {
        // Fallback heuristics if historical daily matrix unavailable
        let estRet = 0;
        let estVol = 0;
        tickers.forEach(t => {
            const etf = allEtfs.find(e => e.ticker === t) || {};
            const w = normalized[t] / 100;
            estRet += w * (etf.r250 || etf.return1Y || 12.0);
            estVol += w * (etf.volatility || 14.0);
        });
        const sharpe = estVol > 0 ? (estRet - DEFAULT_SA_RISK_FREE_RATE * 100) / estVol : 0;
        perf = {
            cagr: Number(estRet.toFixed(2)),
            annualizedVol: Number(estVol.toFixed(2)),
            sharpe: Number(sharpe.toFixed(2)),
            maxDrawdown: 15.0
        };
    }

    // 2. Weighted TER & Yield
    let weightedTer = 0;
    let weightedYield = 0;
    let offshorePct = 0;
    let saPct = 0;

    tickers.forEach(t => {
        const etf = allEtfs.find(e => e.ticker === t) || {};
        const w = normalized[t] / 100;
        weightedTer += w * (etf.ter || 0.25);
        weightedYield += w * (etf.dividendYield || etf.yield || 0);

        const geo = (etf.geography || etf.geoFocus || "").toLowerCase();
        const name = (etf.name || "").toLowerCase();
        if (geo.includes("global") || geo.includes("world") || geo.includes("us") || geo.includes("offshore") || name.includes("s&p 500")) {
            offshorePct += normalized[t];
        } else {
            saPct += normalized[t];
        }
    });

    // 3. Look-Through Concentration
    const concentration = analyzeHiddenConcentration(normalized);
    const firstHolding = concentration && concentration.topHoldings && concentration.topHoldings[0];
    const topStockWeight = firstHolding 
        ? (firstHolding.totalWeight ?? firstHolding.effectiveWeight ?? firstHolding.weight ?? 0)
        : 0;
    const topStockName = firstHolding ? firstHolding.name : "N/A";

    return {
        allocations: normalized,
        cagr: perf.cagr,
        annualizedVol: perf.annualizedVol,
        sharpe: perf.sharpe,
        maxDrawdown: perf.maxDrawdown,
        weightedTer: Number(weightedTer.toFixed(2)),
        weightedYield: Number(weightedYield.toFixed(2)),
        offshorePct: Number(offshorePct.toFixed(1)),
        saPct: Number(saPct.toFixed(1)),
        topStockWeight: Number(topStockWeight.toFixed(2)),
        topStockName,
        portfolioValue
    };
}

/**
 * Compares a baseline portfolio against a scenario portfolio and computes deltas
 * @param {Object} baselineAlloc - Baseline allocations { TICKER: weight }
 * @param {Object} scenarioAlloc - Scenario allocations { TICKER: weight }
 * @param {Object[]} allEtfs - Catalog
 * @param {Object} priceHistoryMap - Price streams
 * @param {number} portfolioValue - Base capital
 * @param {number} cashInjection - Additional capital
 * @returns {Object} Comparison result with metrics and deltas
 */
export function compareWhatIfScenarios(baselineAlloc, scenarioAlloc, allEtfs = [], priceHistoryMap = {}, portfolioValue = 100000, cashInjection = 0) {
    const base = evaluatePortfolioSnapshot(baselineAlloc, allEtfs, priceHistoryMap, portfolioValue);
    const scenario = evaluatePortfolioSnapshot(scenarioAlloc, allEtfs, priceHistoryMap, portfolioValue + cashInjection);

    if (!base || !scenario) return null;

    const delta = {
        cagr: Number((scenario.cagr - base.cagr).toFixed(2)),
        annualizedVol: Number((scenario.annualizedVol - base.annualizedVol).toFixed(2)),
        sharpe: Number((scenario.sharpe - base.sharpe).toFixed(2)),
        maxDrawdown: Number((scenario.maxDrawdown - base.maxDrawdown).toFixed(2)),
        weightedTer: Number((scenario.weightedTer - base.weightedTer).toFixed(2)),
        weightedYield: Number((scenario.weightedYield - base.weightedYield).toFixed(2)),
        offshorePct: Number((scenario.offshorePct - base.offshorePct).toFixed(1)),
        topStockWeight: Number((scenario.topStockWeight - base.topStockWeight).toFixed(2))
    };

    // Synthesize qualitative impact insights
    const insights = [];
    if (delta.cagr > 0.5) insights.push({ type: "positive", text: `Expected return improves by +${delta.cagr}% p.a.` });
    else if (delta.cagr < -0.5) insights.push({ type: "caution", text: `Expected return drops by ${delta.cagr}% p.a.` });

    if (delta.sharpe > 0.1) insights.push({ type: "positive", text: `Risk-adjusted efficiency (Sharpe) increases by +${delta.sharpe}.` });
    else if (delta.sharpe < -0.1) insights.push({ type: "caution", text: `Sharpe ratio declines by ${delta.sharpe}, indicating less return per unit of risk.` });

    if (delta.weightedTer < -0.05) insights.push({ type: "positive", text: `Annual fee drag reduced by ${Math.abs(delta.weightedTer * 100).toFixed(0)} bps (saving ~R ${Math.abs(delta.weightedTer * portfolioValue / 100).toFixed(0)}/yr).` });
    else if (delta.weightedTer > 0.05) insights.push({ type: "caution", text: `TER expenses increase by +${(delta.weightedTer * 100).toFixed(0)} bps.` });

    if (delta.topStockWeight < -1.5) insights.push({ type: "positive", text: `Single-stock concentration risk reduced (top holding down by ${Math.abs(delta.topStockWeight)}%).` });
    else if (delta.topStockWeight > 2.0) insights.push({ type: "warning", text: `Top company concentration (${scenario.topStockName}) increases by +${delta.topStockWeight}%.` });

    if (delta.weightedYield > 0.5) insights.push({ type: "positive", text: `Forward dividend cashflow expands by +${delta.weightedYield}% (extra ~R ${(delta.weightedYield * portfolioValue / 100).toFixed(0)}/yr).` });

    return {
        baseline: base,
        scenario: scenario,
        delta,
        cashInjection,
        insights
    };
}

/**
 * Opens the Interactive What-If Lab Sandbox Modal
 */
export function openWhatIfLabModal(customAlloc = null) {
    const modalId = "what-if-lab-modal";
    let modal = document.getElementById(modalId);
    if (!modal) {
        modal = document.createElement("div");
        modal.id = modalId;
        modal.className = "command-palette-overlay";
        document.body.appendChild(modal);
    }

    const allEtfs = window.etfs || [];
    const priceHistoryMap = {};
    allEtfs.forEach(e => { if (e.history) priceHistoryMap[e.ticker] = e.history; });

    // Default baseline allocations
    let baselineAlloc = null;
    if (customAlloc && typeof customAlloc === "object" && Object.keys(customAlloc).filter(t => (customAlloc[t] || 0) > 0).length > 0) {
        baselineAlloc = { ...customAlloc };
    } else if (state && state.customAllocations && typeof state.customAllocations === "object" && Object.keys(state.customAllocations).filter(t => (state.customAllocations[t] || 0) > 0).length > 0) {
        baselineAlloc = { ...state.customAllocations };
    } else {
        try {
            const sess = typeof sessionStorage !== "undefined" ? sessionStorage.getItem("jse_etf_session_custom_allocations") : null;
            if (sess) {
                const parsed = JSON.parse(sess);
                if (parsed && Object.keys(parsed).filter(t => (parsed[t] || 0) > 0).length > 0) {
                    baselineAlloc = parsed;
                }
            }
        } catch (e) {}
    }
    if (!baselineAlloc) {
        baselineAlloc = { "STX40": 40, "SYG500": 35, "STXGVI": 15, "GLD": 10 };
    }

    // Working copy for scenario
    let scenarioAlloc = { ...baselineAlloc };
    let cashInjection = 0;
    let portfolioCapital = 100000;

    const renderLab = () => {
        const comparison = compareWhatIfScenarios(baselineAlloc, scenarioAlloc, allEtfs, priceHistoryMap, portfolioCapital, cashInjection);
        if (!comparison) return;

        const { baseline, scenario, delta, insights } = comparison;

        const scenarioTickers = Object.keys(scenarioAlloc);

        modal.innerHTML = `
            <div class="command-palette-modal" style="max-width:920px; padding:24px; max-height:92vh; overflow-y:auto; background:var(--card-bg, #111827); border:1px solid var(--border-color, rgba(255,255,255,0.1)); border-radius:12px;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:16px;">
                    <div>
                        <div style="display:flex; align-items:center; gap:8px;">
                            <span style="font-size:11px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase; letter-spacing:0.5px;">POST-MVP 1 • What-If Lab</span>
                            <span style="font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; background:rgba(212, 168, 75,0.1); color:var(--accent, #d4a84b); border:1px solid rgba(212, 168, 75,0.3);">
                                Interactive Sandbox
                            </span>
                        </div>
                        <h3 style="margin:4px 0 0 0; font-size:22px; font-weight:800; color:var(--text-primary, #fff);">Portfolio Scenario Sandbox</h3>
                    </div>
                    <button id="btn-close-whatif" style="background:none; border:none; color:var(--text-muted, #9ca3af); cursor:pointer; font-size:22px; padding:4px;">✕</button>
                </div>

                <!-- Side-by-Side Delta KPI Grid -->
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(130px, 1fr)); gap:10px; margin-bottom:20px;">
                    <!-- CAGR -->
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Expected Return</div>
                        <div style="font-size:15px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${scenario.cagr}%
                        </div>
                        <div style="font-size:11px; font-weight:700; color:${delta.cagr >= 0 ? '#2ec282' : '#e55661'}; margin-top:2px;">
                            ${delta.cagr >= 0 ? '+' : ''}${delta.cagr}% Δ
                        </div>
                    </div>

                    <!-- Volatility -->
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Annual Volatility</div>
                        <div style="font-size:15px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${scenario.annualizedVol}%
                        </div>
                        <div style="font-size:11px; font-weight:700; color:${delta.annualizedVol <= 0 ? '#2ec282' : '#f59e0b'}; margin-top:2px;">
                            ${delta.annualizedVol >= 0 ? '+' : ''}${delta.annualizedVol}% Δ
                        </div>
                    </div>

                    <!-- Sharpe Ratio -->
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Sharpe (SARB 7.5%)</div>
                        <div style="font-size:15px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${scenario.sharpe}
                        </div>
                        <div style="font-size:11px; font-weight:700; color:${delta.sharpe >= 0 ? '#2ec282' : '#e55661'}; margin-top:2px;">
                            ${delta.sharpe >= 0 ? '+' : ''}${delta.sharpe} Δ
                        </div>
                    </div>

                    <!-- Yield -->
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Dividend Yield</div>
                        <div style="font-size:15px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${scenario.weightedYield}%
                        </div>
                        <div style="font-size:11px; font-weight:700; color:${delta.weightedYield >= 0 ? '#2ec282' : '#e55661'}; margin-top:2px;">
                            ${delta.weightedYield >= 0 ? '+' : ''}${delta.weightedYield}% Δ
                        </div>
                    </div>

                    <!-- Cost / TER -->
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Weighted TER</div>
                        <div style="font-size:15px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${scenario.weightedTer}%
                        </div>
                        <div style="font-size:11px; font-weight:700; color:${delta.weightedTer <= 0 ? '#2ec282' : '#e55661'}; margin-top:2px;">
                            ${delta.weightedTer >= 0 ? '+' : ''}${delta.weightedTer}% Δ
                        </div>
                    </div>

                    <!-- Offshore % -->
                    <div style="background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px;">
                        <div style="font-size:10px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Offshore Exposure</div>
                        <div style="font-size:15px; font-weight:800; color:var(--text-primary, #fff); margin-top:2px;">
                            ${scenario.offshorePct}%
                        </div>
                        <div style="font-size:11px; font-weight:700; color:var(--accent, #d4a84b); margin-top:2px;">
                            ${delta.offshorePct >= 0 ? '+' : ''}${delta.offshorePct}% Δ
                        </div>
                    </div>
                </div>

                <!-- Insights Callout -->
                ${insights.length > 0 ? `
                    <div style="background:rgba(212, 168, 75,0.05); border:1px solid rgba(212, 168, 75,0.2); border-radius:8px; padding:12px 16px; margin-bottom:20px;">
                        <div style="font-size:11px; font-weight:700; color:var(--accent, #d4a84b); text-transform:uppercase; margin-bottom:6px;">Scenario Delta Insights</div>
                        <ul style="margin:0; padding-left:18px; font-size:12.5px; color:var(--text-primary, #fff); line-height:1.6;">
                            ${insights.map(ins => `<li>${ins.text}</li>`).join('')}
                        </ul>
                    </div>
                ` : ''}

                <!-- Scenario Sandbox Controls -->
                <div style="background:rgba(255,255,255,0.02); border:1px solid rgba(255,255,255,0.06); border-radius:10px; padding:16px; margin-bottom:20px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
                        <h4 style="margin:0; font-size:14px; font-weight:700; color:var(--text-primary, #fff);">Scenario Asset Allocation</h4>
                        <div style="display:flex; gap:8px;">
                            <button id="btn-whatif-add-etf" style="font-size:11px; font-weight:700; background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.15); color:var(--text-primary, #fff); padding:4px 10px; border-radius:4px; cursor:pointer;">
                                + Add ETF
                            </button>
                            <button id="btn-whatif-reset" style="font-size:11px; font-weight:700; background:none; border:1px solid rgba(255,255,255,0.15); color:var(--text-muted, #9ca3af); padding:4px 10px; border-radius:4px; cursor:pointer;">
                                Reset to Baseline
                            </button>
                        </div>
                    </div>

                    <!-- Constituent Slider List -->
                    <div id="whatif-sliders-container" style="display:flex; flex-direction:column; gap:10px;">
                        ${scenarioTickers.map(t => {
                            const etf = allEtfs.find(e => e.ticker === t) || { name: t };
                            const weight = scenarioAlloc[t] || 0;
                            return `
                                <div style="display:grid; grid-template-columns:100px 1fr 60px 30px; align-items:center; gap:12px; background:rgba(0,0,0,0.25); padding:8px 12px; border-radius:6px;">
                                    <div>
                                        <b style="color:var(--accent, #d4a84b); font-size:13px;">${t}</b>
                                        <div style="font-size:10px; color:var(--text-muted, #9ca3af); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100px;">${etf.name}</div>
                                    </div>
                                    <input type="range" class="whatif-slider" data-ticker="${t}" min="0" max="100" value="${weight}" style="cursor:pointer;" />
                                    <input type="number" class="whatif-num" data-ticker="${t}" min="0" max="100" value="${weight}" style="background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:#fff; text-align:center; padding:3px; font-size:12px; font-weight:700; width:55px;" />
                                    <button class="whatif-remove-btn" data-ticker="${t}" style="background:none; border:none; color:#e55661; font-size:16px; cursor:pointer;">×</button>
                                </div>
                            `;
                        }).join('')}
                    </div>

                    <!-- Cash Injection Control -->
                    <div style="margin-top:14px; padding-top:12px; border-top:1px solid rgba(255,255,255,0.06); display:flex; align-items:center; gap:12px;">
                        <label style="font-size:11px; font-weight:700; color:var(--text-muted, #9ca3af); text-transform:uppercase;">Cash Injection (ZAR):</label>
                        <input type="number" id="whatif-cash-injection" value="${cashInjection}" step="10000" style="background:rgba(0,0,0,0.3); border:1px solid rgba(255,255,255,0.15); border-radius:4px; color:#fff; padding:4px 8px; font-size:12px; font-weight:700; width:130px;" />
                        <span style="font-size:11px; color:var(--text-muted, #9ca3af);">Models portfolio expansion with new liquidity</span>
                    </div>
                </div>

                <!-- Footer Commit Actions -->
                <div style="display:flex; justify-content:space-between; align-items:center; border-top:1px solid rgba(255,255,255,0.08); padding-top:16px;">
                    <div style="font-size:11px; color:var(--text-muted, #9ca3af);">
                        Allocated Total: <b style="color:${Object.values(scenarioAlloc).reduce((a,b)=>a+b, 0) === 100 ? '#2ec282' : '#f59e0b'};">${Object.values(scenarioAlloc).reduce((a,b)=>a+b, 0)}%</b>
                    </div>
                    <div style="display:flex; gap:10px; flex-wrap:wrap;">
                        <button id="btn-whatif-normalize" style="background:rgba(255,255,255,0.08); border:1px solid rgba(255,255,255,0.2); color:#fff; font-size:12px; font-weight:700; padding:8px 14px; border-radius:6px; cursor:pointer;">
                            Auto-Normalize 100%
                        </button>
                        <button id="btn-whatif-optimizer" style="background:rgba(212, 168, 75,0.15); border:1px solid rgba(212, 168, 75,0.35); color:#e2bc69; font-size:12px; font-weight:700; padding:8px 14px; border-radius:6px; cursor:pointer;">
                            Optimize in Optimizer →
                        </button>
                        <button id="btn-whatif-apply" style="background:var(--accent-gradient, linear-gradient(135deg, #d4a84b 0%, #b88b31 100%)); border:none; color:#000; font-size:12px; font-weight:800; padding:8px 18px; border-radius:6px; cursor:pointer;">
                            Apply Scenario to Active Portfolio
                        </button>
                    </div>
                </div>
            </div>
        `;

        modal.classList.remove("hide");

        // Event wiring
        const closeBtn = document.getElementById("btn-close-whatif");
        if (closeBtn) closeBtn.onclick = () => modal.classList.add("hide");

        const resetBtn = document.getElementById("btn-whatif-reset");
        if (resetBtn) {
            resetBtn.onclick = () => {
                scenarioAlloc = { ...baselineAlloc };
                cashInjection = 0;
                renderLab();
            };
        }

        // Sliders & inputs
        modal.querySelectorAll(".whatif-slider").forEach(slider => {
            slider.oninput = (e) => {
                const ticker = e.target.dataset.ticker;
                const val = parseInt(e.target.value, 10) || 0;
                scenarioAlloc[ticker] = val;
                renderLab();
            };
        });

        modal.querySelectorAll(".whatif-num").forEach(input => {
            input.onchange = (e) => {
                const ticker = e.target.dataset.ticker;
                const val = parseInt(e.target.value, 10) || 0;
                scenarioAlloc[ticker] = val;
                renderLab();
            };
        });

        modal.querySelectorAll(".whatif-remove-btn").forEach(btn => {
            btn.onclick = (e) => {
                const ticker = e.target.dataset.ticker;
                delete scenarioAlloc[ticker];
                renderLab();
            };
        });

        const cashInput = document.getElementById("whatif-cash-injection");
        if (cashInput) {
            cashInput.onchange = (e) => {
                cashInjection = parseFloat(e.target.value) || 0;
                renderLab();
            };
        }

        const normBtn = document.getElementById("btn-whatif-normalize");
        if (normBtn) {
            normBtn.onclick = () => {
                const tickers = Object.keys(scenarioAlloc);
                const sum = tickers.reduce((s, t) => s + (scenarioAlloc[t] || 0), 0) || 1;
                let running = 0;
                tickers.forEach((t, i) => {
                    const norm = Math.round((scenarioAlloc[t] / sum) * 100);
                    scenarioAlloc[t] = norm;
                    running += norm;
                });
                if (running !== 100 && tickers.length > 0) {
                    scenarioAlloc[tickers[0]] += (100 - running);
                }
                renderLab();
            };
        }

        const applyBtn = document.getElementById("btn-whatif-apply");
        if (applyBtn) {
            applyBtn.onclick = () => {
                // Ensure 100% normalization
                const tickers = Object.keys(scenarioAlloc);
                const sum = tickers.reduce((s, t) => s + (scenarioAlloc[t] || 0), 0) || 1;
                let running = 0;
                tickers.forEach((t, i) => {
                    const norm = Math.round((scenarioAlloc[t] / sum) * 100);
                    scenarioAlloc[t] = norm;
                    running += norm;
                });
                if (running !== 100 && tickers.length > 0) {
                    scenarioAlloc[tickers[0]] += (100 - running);
                }

                saveCustomAllocations(scenarioAlloc);
                if (typeof window.showToast === "function") {
                    window.showToast("What-If Scenario applied successfully to Active Portfolio!", "success");
                }
                modal.classList.add("hide");

                // Dispatch global update event
                window.dispatchEvent(new CustomEvent("portfolioUpdated", { detail: scenarioAlloc }));
            };
        }

        const optBtn = document.getElementById("btn-whatif-optimizer");
        if (optBtn) {
            optBtn.onclick = () => {
                saveCustomAllocations(scenarioAlloc);
                if (state) {
                    state.optimizerSelectedTickers = Object.keys(scenarioAlloc);
                }
                modal.classList.add("hide");
                if (typeof window.switchTabTo === "function") {
                    window.switchTabTo("optimizer");
                }
            };
        }

        const addEtfBtn = document.getElementById("btn-whatif-add-etf");
        if (addEtfBtn) {
            addEtfBtn.onclick = () => {
                const unused = allEtfs.find(e => !scenarioAlloc[e.ticker]);
                if (unused) {
                    scenarioAlloc[unused.ticker] = 10;
                    renderLab();
                }
            };
        }
    };

    renderLab();

    modal.onclick = (e) => {
        if (e.target === modal) modal.classList.add("hide");
    };
}

if (typeof window !== "undefined") {
    window.compareWhatIfScenarios = compareWhatIfScenarios;
    window.openWhatIfLabModal = openWhatIfLabModal;
}
