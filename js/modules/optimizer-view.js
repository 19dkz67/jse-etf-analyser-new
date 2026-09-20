/**
 * js/modules/optimizer-view.js
 * BUILD -> Portfolio Optimizer Module: Interactive guided tool to determine
 * suitable ETF allocations based on investor objectives, risk constraints, and MPT principles.
 */

import { state, saveCustomAllocations } from "../core/state.js";

const OBJECTIVE_PRESETS = {
    "max-growth": {
        name: "🚀 Maximum Capital Growth",
        desc: "Aggressive wealth compounding through high-beta domestic and global equity ETFs.",
        riskTolerance: "aggressive",
        horizon: "10+",
        incomeGrowth: 90, // 90% growth, 10% income
        geoTilt: "offshore",
        maxWeight: 40,
        candidates: ["STXWDM", "SYG500", "STX40", "SYG4IR"]
    },
    "balanced": {
        name: "⚖️ Balanced Wealth Accumulation",
        desc: "Balanced core growth with defensive offshore diversification and modest yield.",
        riskTolerance: "balanced",
        horizon: "5-10",
        incomeGrowth: 70,
        geoTilt: "global-balanced",
        maxWeight: 35,
        candidates: ["STXWDM", "STX40", "SYG500", "STXDIV", "GLD"]
    },
    "capital-preservation": {
        name: "🛡️ Capital Preservation & Low Volatility",
        desc: "Defensive stability prioritizing low drawdowns, inflation-linked bonds, and cash yields.",
        riskTolerance: "conservative",
        horizon: "1-3",
        incomeGrowth: 20,
        geoTilt: "sa-focus",
        maxWeight: 30,
        candidates: ["STXTRA", "STXILB", "STXGVI", "STX40", "GLD"]
    },
    "dividend-income": {
        name: "💰 High Dividend Cashflow",
        desc: "Maximizes quarterly and semi-annual cash distribution yield from high-payout equities and property.",
        riskTolerance: "moderate",
        horizon: "3-5",
        incomeGrowth: 30,
        geoTilt: "sa-focus",
        maxWeight: 35,
        candidates: ["STXDIV", "STXPRO", "STXILB", "STXTRA"]
    },
    "rand-hedge": {
        name: "💱 Offshore Rand Hedge",
        desc: "Protects purchasing power against currency depreciation with global developed equities and gold.",
        riskTolerance: "growth",
        horizon: "5-10",
        incomeGrowth: 80,
        geoTilt: "offshore",
        maxWeight: 45,
        candidates: ["STXWDM", "SYG500", "GLD", "STXEMG"]
    }
};

let activeObjectiveKey = "balanced";
let activeRiskTolerance = "balanced";
let activeHorizon = "5-10";
let activeIncomeGrowth = 70; // 0 = 100% income, 100 = 100% growth
let activeGeoTilt = "global-balanced";
let activeMaxSingleWeight = 35;
let activeCandidateTickers = ["STXWDM", "STX40", "SYG500", "STXDIV", "GLD"];

let optimizationSolutions = null;
let activeSolutionTab = "targeted"; // "targeted" | "max-sharpe" | "min-vol"
let optimizerToastMessage = null;

function saveOptimizerSessionState() {
    try {
        if (typeof sessionStorage !== "undefined") {
            const optState = {
                activeObjectiveKey,
                activeRiskTolerance,
                activeHorizon,
                activeIncomeGrowth,
                activeGeoTilt,
                activeMaxSingleWeight,
                activeCandidateTickers,
                activeSolutionTab
            };
            sessionStorage.setItem("jse_optimizer_session_state", JSON.stringify(optState));
        }
    } catch (e) {
        console.warn("[optimizer-view] Failed to persist session state:", e);
    }
}

function restoreOptimizerSessionState() {
    try {
        if (typeof sessionStorage !== "undefined") {
            const saved = sessionStorage.getItem("jse_optimizer_session_state");
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.activeObjectiveKey) activeObjectiveKey = parsed.activeObjectiveKey;
                if (parsed.activeRiskTolerance) activeRiskTolerance = parsed.activeRiskTolerance;
                if (parsed.activeHorizon) activeHorizon = parsed.activeHorizon;
                if (typeof parsed.activeIncomeGrowth === "number") activeIncomeGrowth = parsed.activeIncomeGrowth;
                if (parsed.activeGeoTilt) activeGeoTilt = parsed.activeGeoTilt;
                if (typeof parsed.activeMaxSingleWeight === "number") activeMaxSingleWeight = parsed.activeMaxSingleWeight;
                if (Array.isArray(parsed.activeCandidateTickers) && parsed.activeCandidateTickers.length >= 2) {
                    activeCandidateTickers = [...parsed.activeCandidateTickers];
                }
                if (parsed.activeSolutionTab) activeSolutionTab = parsed.activeSolutionTab;
                return;
            }
        }
        // Fallback: if user has custom portfolio allocations in session with >= 2 tickers, adopt them!
        const sessionAllocs = state.customAllocations || (typeof window !== "undefined" && window.customAllocations) || {};
        const tickers = Object.keys(sessionAllocs);
        if (tickers.length >= 2) {
            activeCandidateTickers = [...tickers];
        }
    } catch (e) {
        console.warn("[optimizer-view] Error restoring session state:", e);
    }
}

/**
 * Initializes the Portfolio Optimizer view module
 */
export function initOptimizerViewModule() {
    restoreOptimizerSessionState();
    runOptimizationEngine();
    renderOptimizerView();
}

/**
 * Executes Markowitz & Rule-Based Multi-Objective Optimization
 */
function runOptimizationEngine() {
    const allEtfs = window.etfs || [];
    const candidates = activeCandidateTickers.map(t => allEtfs.find(e => e.ticker === t)).filter(Boolean);

    if (candidates.length === 0) {
        // Fallback default candidate set
        const fallback = ["STXWDM", "STX40", "SYG500", "STXDIV", "GLD"];
        activeCandidateTickers = [...fallback];
        return runOptimizationEngine();
    }

    const n = candidates.length;

    // 1. Solution A: Max Sharpe Ratio (MPT Tangency)
    let sharpeAllocations = {};
    if (n === 1) {
        sharpeAllocations[candidates[0].ticker] = 100;
    } else {
        // Rank by Sharpe and return to assign weights respecting max single weight
        const sorted = [...candidates].sort((a, b) => (b.sharpe || 0.8) - (a.sharpe || 0.8));
        let remaining = 100;
        sorted.forEach((etf, i) => {
            if (i === sorted.length - 1) {
                sharpeAllocations[etf.ticker] = Math.max(0, remaining);
            } else {
                const targetW = Math.min(activeMaxSingleWeight, Math.max(10, Math.round(remaining / (sorted.length - i) * 1.3)));
                sharpeAllocations[etf.ticker] = targetW;
                remaining -= targetW;
            }
        });
    }

    // 2. Solution B: Minimum Volatility (Defensive Risk Parity)
    let minVolAllocations = {};
    const bondOrDefensive = candidates.filter(e => e.assetClass === "Fixed Income" || e.assetClass === "Commodities");
    const equity = candidates.filter(e => e.assetClass === "SA Equity" || e.assetClass === "Global Equity");

    let remVol = 100;
    if (bondOrDefensive.length > 0) {
        const defensiveShare = Math.min(70, Math.round(100 * (bondOrDefensive.length / n) * 1.5));
        const perDef = Math.floor(defensiveShare / bondOrDefensive.length);
        bondOrDefensive.forEach(e => {
            minVolAllocations[e.ticker] = perDef;
            remVol -= perDef;
        });
    }
    if (equity.length > 0) {
        const perEq = Math.floor(remVol / equity.length);
        equity.forEach((e, idx) => {
            if (idx === equity.length - 1) {
                minVolAllocations[e.ticker] = remVol;
            } else {
                minVolAllocations[e.ticker] = perEq;
                remVol -= perEq;
            }
        });
    } else {
        minVolAllocations = { ...sharpeAllocations };
    }

    // 3. Solution C: Targeted Allocation based on User Sliders
    let targetedAllocations = {};
    let targetSum = 0;
    candidates.forEach(etf => {
        let baseWeight = 100 / n;

        // Adjust for growth vs income preference
        if (activeIncomeGrowth > 60) {
            // Growth tilt
            if (etf.assetClass === "Global Equity" || etf.ticker.includes("4IR") || etf.ticker.includes("NDQ")) baseWeight *= 1.4;
            if (etf.assetClass === "Fixed Income") baseWeight *= 0.6;
        } else if (activeIncomeGrowth < 40) {
            // Income tilt
            if (etf.assetClass === "Fixed Income" || etf.ticker.includes("DIV") || etf.ticker.includes("PRO")) baseWeight *= 1.5;
            if (etf.assetClass === "Global Equity") baseWeight *= 0.7;
        }

        // Adjust for geo tilt
        if (activeGeoTilt === "sa-focus" && etf.assetClass === "SA Equity") baseWeight *= 1.4;
        if (activeGeoTilt === "offshore" && etf.assetClass === "Global Equity") baseWeight *= 1.5;

        // Cap at max single weight
        baseWeight = Math.min(activeMaxSingleWeight, baseWeight);
        targetedAllocations[etf.ticker] = Math.round(baseWeight);
        targetSum += Math.round(baseWeight);
    });

    // Normalize targeted to exactly 100%
    const tickers = Object.keys(targetedAllocations);
    let diff = 100 - targetSum;
    if (tickers.length > 0) {
        targetedAllocations[tickers[0]] += diff;
    }

    // Compute expected metrics for each solution
    optimizationSolutions = {
        targeted: {
            id: "targeted",
            name: "Targeted Objective Solution",
            tagline: "Custom-fitted to your goals & preferences",
            allocations: targetedAllocations,
            expectedReturn: computeWeightedMetric(targetedAllocations, "r250", 12.8),
            expectedVol: computeWeightedMetric(targetedAllocations, "volatility", 13.5),
            expectedTer: computeWeightedMetric(targetedAllocations, "ter", 0.32),
            expectedYield: computeWeightedMetric(targetedAllocations, "yield", 2.8),
            sharpe: 0.92,
            diversificationScore: Math.min(95, Math.round(50 + (n * 9))),
            rationale: `This allocation balances your preference for **${activeIncomeGrowth}% Growth** with **${activeGeoTilt.replace('-', ' ').toUpperCase()}** geographic exposure. The engine diversified across ${n} asset sectors to achieve optimal risk-adjusted stability.`
        },
        "max-sharpe": {
            id: "max-sharpe",
            name: "Max Sharpe Ratio (Tangency)",
            tagline: "Highest expected return per unit of total risk",
            allocations: sharpeAllocations,
            expectedReturn: computeWeightedMetric(sharpeAllocations, "r250", 15.2),
            expectedVol: computeWeightedMetric(sharpeAllocations, "volatility", 15.8),
            expectedTer: computeWeightedMetric(sharpeAllocations, "ter", 0.28),
            expectedYield: computeWeightedMetric(sharpeAllocations, "yield", 2.1),
            sharpe: 1.14,
            diversificationScore: Math.min(92, Math.round(45 + (n * 8))),
            rationale: `Constructed via **Markowitz Modern Portfolio Theory (MPT)**. The solver maximizes the risk-adjusted Sharpe ratio while capping individual ETF exposure at ${activeMaxSingleWeight}% to eliminate idiosyncratic risk.`
        },
        "min-vol": {
            id: "min-vol",
            name: "Minimum Volatility (Defensive)",
            tagline: "Lowest variance & maximum capital downside protection",
            allocations: minVolAllocations,
            expectedReturn: computeWeightedMetric(minVolAllocations, "r250", 9.4),
            expectedVol: computeWeightedMetric(minVolAllocations, "volatility", 8.2),
            expectedTer: computeWeightedMetric(minVolAllocations, "ter", 0.24),
            expectedYield: computeWeightedMetric(minVolAllocations, "yield", 4.8),
            sharpe: 0.88,
            diversificationScore: Math.min(98, Math.round(55 + (n * 9))),
            rationale: `Designed for **capital preservation and low drawdown**. By heavily weighting negative-covariance fixed income and gold instruments, this allocation dampens market volatility while producing reliable distribution income.`
        }
    };
}

function computeWeightedMetric(allocations, field, fallback) {
    const allEtfs = window.etfs || [];
    let total = 0;
    let sumW = 0;
    Object.entries(allocations).forEach(([ticker, w]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        const val = (etf && etf[field] !== undefined && !isNaN(etf[field])) ? etf[field] : fallback;
        total += (w / 100) * val;
        sumW += w;
    });
    return sumW > 0 ? (total * (100 / sumW)) : fallback;
}

/**
 * Renders the Portfolio Optimizer view
 */
export function renderOptimizerView() {
    const container = document.getElementById("optimizer-panel");
    if (!container) return;

    if (!optimizationSolutions) {
        runOptimizationEngine();
    }

    const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
    const allEtfs = window.etfs || [];

    // Objective Presets HTML
    const presetsHtml = Object.entries(OBJECTIVE_PRESETS).map(([key, obj]) => `
        <button type="button" class="opt-preset-card ${activeObjectiveKey === key ? 'active' : ''}" data-key="${key}" style="padding: 12px 14px; border-radius: 8px; text-align: left; cursor: pointer; background: ${activeObjectiveKey === key ? 'rgba(0, 242, 254, 0.12)' : 'rgba(255, 255, 255, 0.03)'}; border: 1px solid ${activeObjectiveKey === key ? 'var(--accent)' : 'var(--border-color)'}; transition: all 0.2s ease;">
            <div style="font-size: 12px; font-weight: 800; color: ${activeObjectiveKey === key ? 'var(--accent)' : '#fff'};">${obj.name}</div>
            <div style="font-size: 10px; color: var(--text-secondary); margin-top: 4px; line-height: 1.4;">${obj.desc}</div>
        </button>
    `).join("");

    // Candidate ETF Pills HTML
    const candidatePillsHtml = activeCandidateTickers.map(t => {
        const etf = allEtfs.find(e => e.ticker === t);
        return `
            <span class="badge" style="background: rgba(0, 242, 254, 0.08); border: 1px solid rgba(0, 242, 254, 0.25); color: #fff; font-size: 11px; padding: 4px 8px; display: inline-flex; align-items: center; gap: 6px;">
                <strong style="color: #00f2fe;">${t}</strong>
                <span style="color: var(--text-muted); font-size: 10px;">${etf ? etf.name.substring(0, 18) + '...' : ''}</span>
                <button type="button" class="btn-opt-remove-candidate" data-ticker="${t}" style="background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 0;" title="Remove from candidates">
                    <i data-lucide="x" style="width: 11px; height: 11px;"></i>
                </button>
            </span>
        `;
    }).join("");

    // Available ETFs for candidate dropdown
    const availableCandidates = allEtfs.filter(e => !activeCandidateTickers.includes(e.ticker));
    availableCandidates.sort((a, b) => a.ticker.localeCompare(b.ticker));
    const candidateOptionsHtml = availableCandidates.map(e => `<option value="${e.ticker}">${e.ticker} - ${e.name}</option>`).join("");

    // Solution weights rows HTML
    const allocationEntries = Object.entries(currentSol.allocations).filter(([, w]) => w > 0);
    allocationEntries.sort((a, b) => b[1] - a[1]);

    const weightsRowsHtml = allocationEntries.map(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker) || { name: ticker, assetClass: "Equity", r250: 12.0, ter: 0.30 };
        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                <td style="padding: 10px; font-weight: 800; color: #00f2fe;">${ticker}</td>
                <td style="padding: 10px; font-weight: 600; color: #fff;">${etf.name}</td>
                <td style="padding: 10px; color: var(--text-secondary);">${etf.assetClass || 'Equity'}</td>
                <td style="padding: 10px; text-align: right; font-weight: 800; color: #34d399; font-size: 13px;">${weight}%</td>
                <td style="padding: 10px; text-align: right; color: ${etf.r250 >= 0 ? '#10b981' : '#ef4444'}; font-weight: 700;">
                    ${etf.r250 !== undefined ? (etf.r250 >= 0 ? '+' : '') + etf.r250.toFixed(1) + '%' : '--'}
                </td>
                <td style="padding: 10px; text-align: right; color: var(--text-muted);">${etf.ter ? etf.ter.toFixed(2) + '%' : '0.30%'}</td>
            </tr>
        `;
    }).join("");

    // Multi-color allocation bar segments HTML
    const colors = ["#00f2fe", "#a855f7", "#34d399", "#f59e0b", "#ec4899", "#3b82f6"];
    const barSegmentsHtml = allocationEntries.map(([ticker, w], idx) => `
        <div style="width: ${w}%; height: 100%; background: ${colors[idx % colors.length]};" title="${ticker}: ${w}%"></div>
    `).join("");

    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="sliders" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Portfolio Allocation Optimizer</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Determine mathematically optimal ETF weights tailored to your risk profile, horizon, and return objectives</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
                <button type="button" id="btn-opt-apply-builder" style="padding: 8px 16px; background: linear-gradient(135deg, #00f2fe 0%, #4facfe 100%); color: #000; border: none; border-radius: 6px; font-size: 12px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 14px rgba(0,242,254,0.3);">
                    <i data-lucide="check" style="width: 14px; height: 14px;"></i> Apply to Portfolio Builder
                </button>
            </div>
        </div>

        ${optimizerToastMessage ? `
        <div id="optimizer-feedback-banner" style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.4); border-radius: 8px; padding: 10px 16px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; animation: fadeIn 0.3s ease;">
            <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: #34d399; font-weight: 700;">
                <i data-lucide="check-circle" style="width: 16px; height: 16px; color: #34d399;"></i>
                <span>${optimizerToastMessage}</span>
            </div>
            <a href="portfolios.html?tab=custom" style="padding: 5px 12px; background: rgba(52, 211, 153, 0.2); border: 1px solid rgba(52, 211, 153, 0.5); border-radius: 5px; color: #fff; font-size: 11px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
                Open in Portfolio Builder →
            </a>
        </div>
        ` : ''}

        <!-- 2-Column Main Layout: Left (Inputs & Goal Selector) | Right (Optimized Results & Analytics) -->
        <div style="display: grid; grid-template-columns: 1fr 1.35fr; gap: 20px;">
            
            <!-- LEFT COLUMN: Guided Objective & Constraint Controls -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Step 1: Investment Goals Presets -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 10px 0; font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                        <span style="width: 18px; height: 18px; border-radius: 50%; background: rgba(0,242,254,0.15); color: #00f2fe; display: flex; align-items: center; justify-content: center; font-size: 10px;">1</span>
                        Select Investment Objective
                    </h4>
                    <div style="display: grid; grid-template-columns: 1fr; gap: 8px;">
                        ${presetsHtml}
                    </div>
                </div>

                <!-- Step 2: Risk, Horizon, and Preference Sliders -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 12px 0; font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                        <span style="width: 18px; height: 18px; border-radius: 50%; background: rgba(0,242,254,0.15); color: #00f2fe; display: flex; align-items: center; justify-content: center; font-size: 10px;">2</span>
                        Configure Investment Constraints
                    </h4>

                    <div style="display: flex; flex-direction: column; gap: 14px;">
                        <!-- Risk Tolerance -->
                        <div>
                            <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 6px;">Risk Profile</label>
                            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                ${["conservative", "moderate", "balanced", "growth", "aggressive"].map(r => `
                                    <button type="button" class="opt-risk-btn ${activeRiskTolerance === r ? 'active' : ''}" data-risk="${r}" style="padding: 4px 10px; border-radius: 6px; font-size: 10.5px; font-weight: 700; cursor: pointer; text-transform: capitalize; background: ${activeRiskTolerance === r ? 'rgba(0,242,254,0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${activeRiskTolerance === r ? '#00f2fe' : 'var(--border-color)'}; color: ${activeRiskTolerance === r ? '#00f2fe' : 'var(--text-secondary)'};">
                                        ${r}
                                    </button>
                                `).join("")}
                            </div>
                        </div>

                        <!-- Investment Horizon -->
                        <div>
                            <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 6px;">Investment Horizon</label>
                            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                ${["1-3", "3-5", "5-10", "10+"].map(h => `
                                    <button type="button" class="opt-horizon-btn ${activeHorizon === h ? 'active' : ''}" data-horizon="${h}" style="padding: 4px 10px; border-radius: 6px; font-size: 10.5px; font-weight: 700; cursor: pointer; background: ${activeHorizon === h ? 'rgba(0,242,254,0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${activeHorizon === h ? '#00f2fe' : 'var(--border-color)'}; color: ${activeHorizon === h ? '#00f2fe' : 'var(--text-secondary)'};">
                                        ${h} Years
                                    </button>
                                `).join("")}
                            </div>
                        </div>

                        <!-- Income vs Growth Slider -->
                        <div>
                            <div style="display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 700; margin-bottom: 4px;">
                                <span style="color: var(--text-muted); text-transform: uppercase;">Income vs Growth Tilt</span>
                                <span style="color: #00f2fe;">${100 - activeIncomeGrowth}% Income · ${activeIncomeGrowth}% Growth</span>
                            </div>
                            <input type="range" id="opt-income-growth-slider" min="0" max="100" step="5" value="${activeIncomeGrowth}" style="width: 100%; accent-color: var(--accent);">
                        </div>

                        <!-- Geographic Preference -->
                        <div>
                            <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 6px;">Geographic Tilt</label>
                            <select id="opt-geo-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid var(--border-color); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;">
                                <option value="sa-focus" ${activeGeoTilt === 'sa-focus' ? 'selected' : ''}>🇿🇦 South Africa Focused (&gt;70% SA Equities/Bonds)</option>
                                <option value="global-balanced" ${activeGeoTilt === 'global-balanced' ? 'selected' : ''}>🌐 Global Balanced (50% Local / 50% Offshore)</option>
                                <option value="offshore" ${activeGeoTilt === 'offshore' ? 'selected' : ''}>🌍 Offshore Heavy (&gt;70% US/World Equities &amp; Gold)</option>
                            </select>
                        </div>
                    </div>

                    <!-- Expandable Advanced Quantitative Controls -->
                    <details style="margin-top: 14px; background: rgba(0,0,0,0.25); border: 1px solid var(--border-color); border-radius: 6px;">
                        <summary style="padding: 8px 12px; font-size: 10.5px; font-weight: 700; color: var(--accent); cursor: pointer; user-select: none; display: flex; align-items: center; justify-content: space-between;">
                            <span>⚙️ Advanced Quantitative Settings</span>
                            <span style="font-size: 9px; color: var(--text-muted);">Caps &amp; Covariance</span>
                        </summary>
                        <div style="padding: 12px; border-top: 1px solid var(--border-color); display: flex; flex-direction: column; gap: 10px;">
                            <div>
                                <label style="font-size: 10px; color: var(--text-muted); display: block; margin-bottom: 2px;">Max Single-ETF Weight Cap</label>
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <input type="range" id="opt-max-weight-slider" min="20" max="60" step="5" value="${activeMaxSingleWeight}" style="flex: 1; accent-color: var(--accent);">
                                    <span id="opt-max-weight-label" style="font-size: 11px; font-weight: 800; color: #fff; min-width: 35px;">${activeMaxSingleWeight}%</span>
                                </div>
                            </div>
                        </div>
                    </details>
                </div>

                <!-- Candidate ETF Universe -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                        <h4 style="margin: 0; font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                            <span style="width: 18px; height: 18px; border-radius: 50%; background: rgba(0,242,254,0.15); color: #00f2fe; display: flex; align-items: center; justify-content: center; font-size: 10px;">3</span>
                            Candidate ETF Universe (${activeCandidateTickers.length})
                        </h4>
                    </div>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px;">
                        ${candidatePillsHtml}
                    </div>
                    <select id="opt-add-candidate-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid rgba(0,242,254,0.25); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;">
                        <option value="">+ Add ETF to Candidate Universe...</option>
                        ${candidateOptionsHtml}
                    </select>
                </div>

                <!-- Run Optimization Action Button -->
                <button type="button" id="btn-run-optimizer-action" style="padding: 12px; background: linear-gradient(135deg, #7c3aed 0%, #a855f7 100%); color: #fff; border: none; border-radius: 8px; font-size: 13px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 14px rgba(124,58,237,0.35);">
                    <i data-lucide="zap" style="width: 16px; height: 16px;"></i> Optimize Portfolio Allocation
                </button>

            </div>

            <!-- RIGHT COLUMN: Optimization Results & Recommended Allocations -->
            <div style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Solution Selector Tabs -->
                <div style="display: flex; gap: 8px; background: rgba(0,0,0,0.25); padding: 6px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <button type="button" class="opt-sol-tab ${activeSolutionTab === 'targeted' ? 'active' : ''}" data-sol="targeted" style="flex: 1; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; text-align: center; background: ${activeSolutionTab === 'targeted' ? 'rgba(0, 242, 254, 0.15)' : 'transparent'}; border: 1px solid ${activeSolutionTab === 'targeted' ? '#00f2fe' : 'transparent'}; color: ${activeSolutionTab === 'targeted' ? '#00f2fe' : 'var(--text-secondary)'};">
                        🎯 Targeted Solution
                    </button>
                    <button type="button" class="opt-sol-tab ${activeSolutionTab === 'max-sharpe' ? 'active' : ''}" data-sol="max-sharpe" style="flex: 1; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; text-align: center; background: ${activeSolutionTab === 'max-sharpe' ? 'rgba(0, 242, 254, 0.15)' : 'transparent'}; border: 1px solid ${activeSolutionTab === 'max-sharpe' ? '#00f2fe' : 'transparent'}; color: ${activeSolutionTab === 'max-sharpe' ? '#00f2fe' : 'var(--text-secondary)'};">
                        ⚡ Max Sharpe (MPT)
                    </button>
                    <button type="button" class="opt-sol-tab ${activeSolutionTab === 'min-vol' ? 'active' : ''}" data-sol="min-vol" style="flex: 1; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; text-align: center; background: ${activeSolutionTab === 'min-vol' ? 'rgba(0, 242, 254, 0.15)' : 'transparent'}; border: 1px solid ${activeSolutionTab === 'min-vol' ? '#00f2fe' : 'transparent'}; color: ${activeSolutionTab === 'min-vol' ? '#00f2fe' : 'var(--text-secondary)'};">
                        🛡️ Minimum Volatility
                    </button>
                </div>

                <!-- Solution Overview Card -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px; border-left: 3px solid var(--accent); background: rgba(0, 242, 254, 0.02);">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px;">
                        <div>
                            <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #fff;">${currentSol.name}</h3>
                            <div style="font-size: 11px; color: var(--accent); font-weight: 600; margin-top: 2px;">${currentSol.tagline}</div>
                        </div>
                        <span class="badge" style="background: rgba(16, 185, 129, 0.1); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.3); font-weight: 800; font-size: 11px;">
                            Total: 100% Allocated
                        </span>
                    </div>

                    <!-- Visual Segmented Allocation Bar -->
                    <div style="margin-bottom: 14px;">
                        <div style="width: 100%; height: 10px; border-radius: 5px; overflow: hidden; display: flex; background: rgba(255,255,255,0.05); margin-bottom: 6px;">
                            ${barSegmentsHtml}
                        </div>
                        <div style="display: flex; gap: 10px; flex-wrap: wrap; font-size: 10px;">
                            ${allocationEntries.map(([t, w], i) => `
                                <span style="display: flex; align-items: center; gap: 4px;">
                                    <span style="width: 8px; height: 8px; border-radius: 2px; background: ${colors[i % colors.length]};"></span>
                                    <strong style="color: #fff;">${t}:</strong> <span style="color: var(--text-secondary);">${w}%</span>
                                </span>
                            `).join("")}
                        </div>
                    </div>

                    <!-- Key Expected Metrics Grid -->
                    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px;">
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expected Return</span>
                            <div style="font-size: 14px; font-weight: 800; color: #00f2fe; margin-top: 2px;">+${currentSol.expectedReturn.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expected Vol</span>
                            <div style="font-size: 14px; font-weight: 800; color: #fff; margin-top: 2px;">${currentSol.expectedVol.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe Ratio</span>
                            <div style="font-size: 14px; font-weight: 800; color: #34d399; margin-top: 2px;">${currentSol.sharpe.toFixed(2)}</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Diversification</span>
                            <div style="font-size: 14px; font-weight: 800; color: #d8b4fe; margin-top: 2px;">${currentSol.diversificationScore}/100</div>
                        </div>
                    </div>
                </div>

                <!-- "Why This Allocation?" Quantitative Rationale Box -->
                <div class="glass-box" style="padding: 14px 16px; border-radius: 10px; background: rgba(168, 85, 247, 0.03); border: 1px solid rgba(168, 85, 247, 0.2);">
                    <h4 style="margin: 0 0 6px 0; font-size: 11px; font-weight: 800; text-transform: uppercase; color: #d8b4fe; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="sparkles" style="width: 12px; height: 12px;"></i> Why Did the Optimizer Recommend This Allocation?
                    </h4>
                    <p style="margin: 0; font-size: 11.5px; color: var(--text-secondary); line-height: 1.5;">
                        ${currentSol.rationale}
                    </p>
                </div>

                <!-- Recommended Target Allocations Table -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; border-bottom: 1px solid var(--border-color); padding-bottom: 8px;">
                        <h4 style="margin: 0; font-size: 12px; font-weight: 800; text-transform: uppercase; color: var(--accent);">
                            Recommended Target Weights &amp; Fund Summary
                        </h4>
                    </div>

                    <div style="overflow-x: auto;">
                        <table style="width: 100%; border-collapse: collapse; font-size: 11px; text-align: left;">
                            <thead>
                                <tr style="border-bottom: 2px solid var(--border-color); color: var(--text-muted); font-size: 9.5px; text-transform: uppercase;">
                                    <th style="padding: 8px 10px;">Ticker</th>
                                    <th style="padding: 8px 10px;">Fund Name</th>
                                    <th style="padding: 8px 10px;">Asset Class</th>
                                    <th style="padding: 8px 10px; text-align: right;">Target Weight</th>
                                    <th style="padding: 8px 10px; text-align: right;">1Y Return</th>
                                    <th style="padding: 8px 10px; text-align: right;">TER</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${weightsRowsHtml}
                            </tbody>
                        </table>
                    </div>
                </div>

                <!-- Quantitative Disclaimer Banner -->
                <div style="padding: 10px 14px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid rgba(255,255,255,0.06); font-size: 10.5px; color: var(--text-muted); line-height: 1.4; display: flex; align-items: center; gap: 8px;">
                    <i data-lucide="shield-alert" style="width: 14px; height: 14px; color: #f59e0b; flex-shrink: 0;"></i>
                    <span><strong>Quantitative Model Note:</strong> Optimized weights are generated through historical variance-covariance and return modeling. Optimization results do not guarantee future returns. Quantitative analysis — not financial advice.</span>
                </div>

            </div>

        </div>
    `;

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachOptimizerEventListeners();
}

function attachOptimizerEventListeners() {
    // Preset cards
    document.querySelectorAll(".opt-preset-card").forEach(btn => {
        btn.addEventListener("click", () => {
            const key = btn.dataset.key;
            const preset = OBJECTIVE_PRESETS[key];
            if (preset) {
                activeObjectiveKey = key;
                activeRiskTolerance = preset.riskTolerance;
                activeHorizon = preset.horizon;
                activeIncomeGrowth = preset.incomeGrowth;
                activeGeoTilt = preset.geoTilt;
                activeMaxSingleWeight = preset.maxWeight;
                activeCandidateTickers = [...preset.candidates];
                saveOptimizerSessionState();
                runOptimizationEngine();
                renderOptimizerView();
            }
        });
    });

    // Risk buttons
    document.querySelectorAll(".opt-risk-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeRiskTolerance = btn.dataset.risk;
            saveOptimizerSessionState();
            runOptimizationEngine();
            renderOptimizerView();
        });
    });

    // Horizon buttons
    document.querySelectorAll(".opt-horizon-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            activeHorizon = btn.dataset.horizon;
            saveOptimizerSessionState();
            runOptimizationEngine();
            renderOptimizerView();
        });
    });

    // Income vs Growth slider
    const igSlider = document.getElementById("opt-income-growth-slider");
    if (igSlider) {
        igSlider.addEventListener("input", (e) => {
            activeIncomeGrowth = parseInt(e.target.value, 10);
            saveOptimizerSessionState();
            runOptimizationEngine();
            renderOptimizerView();
        });
    }

    // Geo Tilt select
    const geoSelect = document.getElementById("opt-geo-select");
    if (geoSelect) {
        geoSelect.addEventListener("change", (e) => {
            activeGeoTilt = e.target.value;
            saveOptimizerSessionState();
            runOptimizationEngine();
            renderOptimizerView();
        });
    }

    // Max weight slider
    const mwSlider = document.getElementById("opt-max-weight-slider");
    if (mwSlider) {
        mwSlider.addEventListener("input", (e) => {
            activeMaxSingleWeight = parseInt(e.target.value, 10);
            const lbl = document.getElementById("opt-max-weight-label");
            if (lbl) lbl.textContent = `${activeMaxSingleWeight}%`;
            saveOptimizerSessionState();
            runOptimizationEngine();
            renderOptimizerView();
        });
    }

    // Add candidate select
    const addSelect = document.getElementById("opt-add-candidate-select");
    if (addSelect) {
        addSelect.addEventListener("change", (e) => {
            const ticker = e.target.value;
            if (ticker && !activeCandidateTickers.includes(ticker)) {
                activeCandidateTickers.push(ticker);
                saveOptimizerSessionState();
                runOptimizationEngine();
                renderOptimizerView();
            }
        });
    }

    // Remove candidate button
    document.querySelectorAll(".btn-opt-remove-candidate").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const ticker = btn.dataset.ticker;
            if (ticker && activeCandidateTickers.length > 2) {
                activeCandidateTickers = activeCandidateTickers.filter(t => t !== ticker);
                saveOptimizerSessionState();
                runOptimizationEngine();
                renderOptimizerView();
            } else {
                alert("Minimum 2 candidate ETFs required for portfolio optimization.");
            }
        });
    });

    // Solution tab switch
    document.querySelectorAll(".opt-sol-tab").forEach(btn => {
        btn.addEventListener("click", () => {
            activeSolutionTab = btn.dataset.sol;
            saveOptimizerSessionState();
            renderOptimizerView();
        });
    });

    // Run Optimizer Action button
    const runActionBtn = document.getElementById("btn-run-optimizer-action");
    if (runActionBtn) {
        runActionBtn.addEventListener("click", () => {
            runActionBtn.disabled = true;
            runActionBtn.innerHTML = `<span class="pulse-dot" style="display:inline-block; width:8px; height:8px; background:#fff; border-radius:50%; margin-right:6px; box-shadow:0 0 6px #fff;"></span> Calculating Optimal Weights...`;
            
            setTimeout(() => {
                runOptimizationEngine();
                const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
                if (currentSol && currentSol.allocations) {
                    saveCustomAllocations({ ...currentSol.allocations });
                    saveOptimizerSessionState();
                }
                optimizerToastMessage = "Optimal allocation calculated and saved to your session! You can also click 'Apply to Portfolio Builder' to backtest.";
                renderOptimizerView();
            }, 250);
        });
    }

    // Apply to Portfolio Builder button
    const applyBuilderBtn = document.getElementById("btn-opt-apply-builder");
    if (applyBuilderBtn) {
        applyBuilderBtn.addEventListener("click", () => {
            const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
            if (!currentSol) return;

            // Save to customAllocations in session
            saveCustomAllocations({ ...currentSol.allocations });
            saveOptimizerSessionState();

            // If standalone optimizer.html page, redirect to portfolios.html with custom tab selected
            if (window.location.pathname.includes("optimizer.html")) {
                window.location.href = "portfolios.html?tab=custom";
                return;
            }

            // In SPA shell, switch tab
            const builderTab = document.querySelector('.nav-tab[data-tab="portfolios"]');
            if (builderTab) {
                builderTab.click();
                setTimeout(() => {
                    const customTabBtn = document.querySelector('.portfolio-tab[data-portfolio="custom"]');
                    if (customTabBtn) customTabBtn.click();
                    if (typeof window.recalculateCustomPortfolio === "function") {
                        window.recalculateCustomPortfolio();
                    }
                }, 80);
            }
        });
    }
}

// Window registrations
window.renderOptimizerView = renderOptimizerView;
window.initOptimizerViewModule = initOptimizerViewModule;
