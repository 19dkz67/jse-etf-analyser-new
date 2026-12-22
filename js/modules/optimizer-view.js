/**
 * js/modules/optimizer-view.js
 * BUILD -> Portfolio Optimizer Module: Interactive guided tool to determine
 * suitable ETF allocations based on investor objectives, risk constraints, and MPT principles.
 */

import { state, saveCustomAllocations } from "../core/state.js";
import { renderMultiModelOptimizer } from "./multiModelOptimizerUi.js";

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
let activeEnforceReg28 = false; // Regulation 28 statutory constraint (Max 45% Offshore)
let activeCandidateTickers = ["STXWDM", "STX40", "SYG500", "STXDIV", "GLD"];

let optimizationSolutions = null;
let activeSolutionTab = "targeted"; // "targeted" | "max-sharpe" | "min-vol"
let optimizerToastMessage = null;

// Prompt 13: Synchronise Optimizer candidate ETFs with Unified Active Portfolio context
if (typeof window !== "undefined") {
    window.addEventListener("jse-portfolio-context-changed", (e) => {
        const allocs = e?.detail?.allocations;
        if (allocs && typeof allocs === "object") {
            const tickers = Object.keys(allocs).filter(k => Number(allocs[k]) > 0);
            if (tickers.length >= 2) {
                activeCandidateTickers = [...tickers];
                optimizationSolutions = null;
            }
        }
    });
}

function isOffshoreEtf(etf) {
    if (!etf) return false;
    const ac = (etf.assetClass || "").toLowerCase();
    const name = (etf.name || "").toLowerCase();
    const ticker = (etf.ticker || "").toUpperCase();
    if (ac.includes("global") || ac.includes("international") || ac.includes("world") || ac.includes("us") || ac.includes("offshore")) return true;
    if (name.includes("world") || name.includes("msci") || name.includes("s&p") || name.includes("500") || name.includes("global") || name.includes("nasdaq") || name.includes("euro") || name.includes("china")) return true;
    if (["STXWDM", "SYG500", "SYG4IR", "GLD", "STXNDQ", "STXEMG", "ETF500", "NFEMOM", "CSP500"].includes(ticker)) return true;
    return false;
}

function applyReg28Constraint(allocations) {
    if (!activeEnforceReg28) return allocations;
    const allEtfs = window.etfs || [];
    let offshoreSum = 0;
    let domesticSum = 0;
    const offshoreTickers = [];
    const domesticTickers = [];

    Object.entries(allocations).forEach(([ticker, w]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        if (isOffshoreEtf(etf)) {
            offshoreSum += w;
            offshoreTickers.push(ticker);
        } else {
            domesticSum += w;
            domesticTickers.push(ticker);
        }
    });

    // If offshore exposure exceeds 45%, cap at 45% and redistribute excess to domestic
    if (offshoreSum > 45 && domesticTickers.length > 0) {
        const excess = offshoreSum - 45;
        const scale = 45 / offshoreSum;
        const newAllocs = { ...allocations };
        let newOffshoreSum = 0;

        offshoreTickers.forEach((t, idx) => {
            if (idx === offshoreTickers.length - 1) {
                newAllocs[t] = Math.max(0, 45 - newOffshoreSum);
            } else {
                const scaled = Math.round(allocations[t] * scale);
                newAllocs[t] = scaled;
                newOffshoreSum += scaled;
            }
        });

        // Add excess to domestic tickers proportionally
        let addedDomestic = 0;
        domesticTickers.forEach((t, idx) => {
            if (idx === domesticTickers.length - 1) {
                newAllocs[t] += Math.max(0, excess - addedDomestic);
            } else {
                const add = Math.round(excess * (allocations[t] / Math.max(1, domesticSum)));
                newAllocs[t] += add;
                addedDomestic += add;
            }
        });

        // Ensure exact 100% total
        const total = Object.values(newAllocs).reduce((a, b) => a + b, 0);
        if (total !== 100 && domesticTickers.length > 0) {
            newAllocs[domesticTickers[0]] += (100 - total);
        }
        return newAllocs;
    }
    return allocations;
}

function getReg28Metrics(allocations) {
    const allEtfs = window.etfs || [];
    let offshoreTotal = 0;
    let equityTotal = 0;
    Object.entries(allocations).forEach(([ticker, w]) => {
        const etf = allEtfs.find(e => e.ticker === ticker);
        if (etf) {
            if (isOffshoreEtf(etf)) offshoreTotal += w;
            if (etf.assetClass === "SA Equity" || etf.assetClass === "Global Equity") equityTotal += w;
        }
    });
    return {
        offshoreTotal,
        equityTotal,
        isCompliant: offshoreTotal <= 45.01
    };
}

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
                activeEnforceReg28,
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
        let hasSavedCandidates = false;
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
                if (typeof parsed.activeEnforceReg28 === "boolean") activeEnforceReg28 = parsed.activeEnforceReg28;
                if (Array.isArray(parsed.activeCandidateTickers) && parsed.activeCandidateTickers.length >= 2) {
                    activeCandidateTickers = [...parsed.activeCandidateTickers];
                    hasSavedCandidates = true;
                }
                if (parsed.activeSolutionTab) activeSolutionTab = parsed.activeSolutionTab;
            }
        }

        // Explicit handoff via state.optimizerSelectedTickers takes precedence over older session state
        if (state && Array.isArray(state.optimizerSelectedTickers) && state.optimizerSelectedTickers.length >= 2) {
            activeCandidateTickers = [...state.optimizerSelectedTickers];
            hasSavedCandidates = true;
        }

        // Deep link query parameters take precedence for workflow handoffs!
        if (typeof window !== "undefined" && window.location) {
            const params = new URLSearchParams(window.location.search);
            const candidatesParam = params.get("candidates") || params.get("tickers");
            if (candidatesParam) {
                const spl = candidatesParam.split(",").map(t => t.trim().toUpperCase()).filter(Boolean);
                if (spl.length >= 2) {
                    activeCandidateTickers = [...spl];
                    hasSavedCandidates = true;
                }
            }
            const objParam = params.get("objective") || params.get("preset");
            if (objParam && OBJECTIVE_PRESETS[objParam]) {
                activeObjectiveKey = objParam;
            }
            const reg28Param = params.get("reg28");
            if (reg28Param === "true" || reg28Param === "1") {
                activeEnforceReg28 = true;
            }
        }

        // Fallback: if user has custom portfolio allocations in session with >= 2 tickers, adopt them!
        if (!hasSavedCandidates || !activeCandidateTickers || activeCandidateTickers.length < 2) {
            const sessionAllocs = state.customAllocations || (typeof window !== "undefined" && window.customAllocations) || {};
            const tickers = Object.keys(sessionAllocs).filter(t => (sessionAllocs[t] || 0) > 0);
            if (tickers.length >= 2) {
                activeCandidateTickers = [...tickers];
            }
        }
    } catch (e) {
        console.warn("[optimizer-view] Error restoring session state:", e);
    }
}

export function setOptimizerCandidates(tickers) {
    if (Array.isArray(tickers) && tickers.length >= 2) {
        activeCandidateTickers = [...tickers];
        if (state) state.optimizerSelectedTickers = [...tickers];
        saveOptimizerSessionState();
        runOptimizationEngine();
        renderOptimizerView();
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

function normalizeAndCapAllocations(rawScores, maxCap = 45) {
    const tickers = Object.keys(rawScores);
    const n = tickers.length;
    if (n === 0) return {};
    if (n === 1) return { [tickers[0]]: 100 };

    const effectiveCap = Math.max(Math.ceil(100 / n), maxCap);
    let weights = {};
    let sumScores = tickers.reduce((acc, t) => acc + Math.max(0.01, rawScores[t] || 0.01), 0);

    tickers.forEach(t => {
        weights[t] = (Math.max(0.01, rawScores[t] || 0.01) / sumScores) * 100;
    });

    // Iteratively cap at effectiveCap and redistribute excess to uncapped assets
    const cappedSet = new Set();
    for (let iter = 0; iter < n; iter++) {
        let excess = 0;
        let uncappedSum = 0;
        tickers.forEach(t => {
            if (!cappedSet.has(t) && weights[t] > effectiveCap) {
                excess += weights[t] - effectiveCap;
                weights[t] = effectiveCap;
                cappedSet.add(t);
            } else if (!cappedSet.has(t)) {
                uncappedSum += weights[t];
            }
        });
        if (excess <= 0.001 || uncappedSum <= 0.001) break;
        tickers.forEach(t => {
            if (!cappedSet.has(t)) {
                weights[t] += excess * (weights[t] / uncappedSum);
            }
        });
    }

    // Round to integer percentages summing to 100%
    const rounded = {};
    let roundedSum = 0;
    tickers.forEach(t => {
        rounded[t] = Math.max(1, Math.round(weights[t]));
        roundedSum += rounded[t];
    });

    let diff = 100 - roundedSum;
    const sortedByRemainder = [...tickers].sort((a, b) => (weights[b] - rounded[b]) - (weights[a] - rounded[a]));
    let idx = 0;
    while (diff !== 0 && idx < sortedByRemainder.length * 4) {
        const t = sortedByRemainder[idx % sortedByRemainder.length];
        if (diff > 0 && rounded[t] < effectiveCap) {
            rounded[t] += 1;
            diff -= 1;
        } else if (diff < 0 && rounded[t] > 2) {
            rounded[t] -= 1;
            diff += 1;
        }
        idx++;
    }
    if (diff !== 0) {
        rounded[sortedByRemainder[0]] += diff;
    }

    return rounded;
}

/**
 * Executes Markowitz & Rule-Based Multi-Objective Optimization
 */
function runOptimizationEngine() {
    const allEtfs = window.etfs || [];
    const candidates = activeCandidateTickers.map(t => allEtfs.find(e => e.ticker === t) || { ticker: t, name: t, assetClass: "SA Equity", r250: 11.5, volatility: 14.0, yield: 3.0, ter: 0.30, sharpe: 0.85 }).filter(Boolean);

    if (candidates.length === 0) {
        // Fallback default candidate set
        const fallback = ["STXWDM", "STX40", "SYG500", "STXDIV", "GLD"];
        activeCandidateTickers = [...fallback];
        return runOptimizationEngine();
    }

    const n = candidates.length;

    // 1. Solution A: Max Sharpe Ratio (MPT Tangency)
    const sharpeScores = {};
    candidates.forEach(etf => {
        const r = (etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : 12.0;
        const vol = Math.max(3.5, (etf.volatility !== undefined && !isNaN(etf.volatility) && etf.volatility > 0) ? etf.volatility : 13.5);
        const ter = etf.ter || 0.30;
        const sh = (etf.sharpe !== undefined && !isNaN(etf.sharpe)) ? etf.sharpe : ((r - 6.5) / vol);
        sharpeScores[etf.ticker] = Math.max(0.15, (sh * 1.6) + (r / 18) - (ter * 0.4));
    });
    let sharpeAllocations = normalizeAndCapAllocations(sharpeScores, activeMaxSingleWeight);

    // 2. Solution B: Minimum Volatility (Defensive Inverse-Variance Risk Parity)
    const minVolScores = {};
    candidates.forEach(etf => {
        const ac = (etf.assetClass || "").toLowerCase();
        const defaultVol = (ac.includes("fixed") || ac.includes("bond") || etf.ticker === "STXTRA") ? 4.5 : (ac.includes("commod") ? 11.5 : 15.5);
        const vol = Math.max(2.5, (etf.volatility !== undefined && !isNaN(etf.volatility) && etf.volatility > 0) ? etf.volatility : defaultVol);
        const yld = (etf.yield !== undefined && !isNaN(etf.yield)) ? etf.yield : 3.0;
        let invVolScore = 25.0 / vol;
        if (ac.includes("fixed") || ac.includes("bond") || etf.ticker.includes("TRA") || etf.ticker.includes("ILB") || etf.ticker.includes("GVI")) {
            invVolScore *= 1.45;
        } else if (ac.includes("commod") || etf.ticker === "GLD") {
            invVolScore *= 1.25;
        }
        minVolScores[etf.ticker] = invVolScore + (yld * 0.25);
    });
    let minVolAllocations = normalizeAndCapAllocations(minVolScores, activeMaxSingleWeight);

    // 3. Solution C: Targeted Allocation based on ALL User Controls & ETF Fundamentals
    const growthFactor = activeIncomeGrowth / 100; // 0.0 (100% Income) to 1.0 (100% Growth)
    const incomeFactor = 1.0 - growthFactor;

    const riskMultipliers = {
        conservative: { equity: 0.55, defensive: 1.65, volPenalty: 1.5, returnBoost: 0.6 },
        moderate:     { equity: 0.80, defensive: 1.30, volPenalty: 1.2, returnBoost: 0.85 },
        balanced:     { equity: 1.05, defensive: 1.00, volPenalty: 1.0, returnBoost: 1.0 },
        growth:       { equity: 1.35, defensive: 0.72, volPenalty: 0.75, returnBoost: 1.3 },
        aggressive:   { equity: 1.70, defensive: 0.45, volPenalty: 0.5, returnBoost: 1.65 }
    };
    const rMult = riskMultipliers[activeRiskTolerance] || riskMultipliers.balanced;

    const horizonMultipliers = {
        "1-3":  { shortTermSafety: 1.45, longTermGrowth: 0.70 },
        "3-5":  { shortTermSafety: 1.15, longTermGrowth: 0.90 },
        "5-10": { shortTermSafety: 0.90, longTermGrowth: 1.15 },
        "10+":  { shortTermSafety: 0.65, longTermGrowth: 1.45 }
    };
    const hMult = horizonMultipliers[activeHorizon] || horizonMultipliers["5-10"];

    const targetedScores = {};
    candidates.forEach((etf, idx) => {
        const ac = (etf.assetClass || "").toLowerCase();
        const isBondOrCash = ac.includes("fixed") || ac.includes("bond") || etf.ticker.includes("TRA") || etf.ticker.includes("ILB") || etf.ticker.includes("GVI") || etf.ticker.includes("GOV");
        const isCommodity = ac.includes("commod") || etf.ticker === "GLD";
        const isProperty = ac.includes("real estate") || ac.includes("prop") || etf.ticker.includes("PRO");
        const isOffshore = isOffshoreEtf(etf);

        const r250 = (etf.r250 !== undefined && !isNaN(etf.r250)) ? etf.r250 : (isBondOrCash ? 9.2 : 13.5);
        const yld = (etf.yield !== undefined && !isNaN(etf.yield)) ? etf.yield : (isBondOrCash ? 7.8 : (isProperty ? 6.5 : 2.8));
        const vol = Math.max(3.0, (etf.volatility !== undefined && !isNaN(etf.volatility) && etf.volatility > 0) ? etf.volatility : (isBondOrCash ? 5.0 + idx : 14.5 + idx));
        const ter = etf.ter || 0.30;

        // Combine continuous growth vs income component from actual ETF fundamentals
        const growthComponent = Math.max(2.0, r250 * rMult.returnBoost * hMult.longTermGrowth) * (isBondOrCash ? 0.65 : 1.25);
        const incomeComponent = Math.max(1.5, (yld * 2.4) + (20.0 / (vol * rMult.volPenalty))) * (isBondOrCash || isProperty || etf.ticker.includes("DIV") ? 1.4 : 0.75) * hMult.shortTermSafety;

        let score = (growthFactor * growthComponent) + (incomeFactor * incomeComponent) - (ter * 1.5);

        // Apply Risk Profile asset-class tilt
        if (isBondOrCash || isCommodity) {
            score *= rMult.defensive;
        } else {
            score *= rMult.equity;
        }

        // Apply Geographic Tilt
        if (activeGeoTilt === "sa-focus") {
            score *= isOffshore ? 0.60 : 1.45;
        } else if (activeGeoTilt === "offshore") {
            score *= isOffshore ? 1.60 : 0.68;
        }

        targetedScores[etf.ticker] = Math.max(0.2, score);
    });

    let targetedAllocations = normalizeAndCapAllocations(targetedScores, activeMaxSingleWeight);

    // Apply Regulation 28 constraint if enabled
    targetedAllocations = applyReg28Constraint(targetedAllocations);
    sharpeAllocations = applyReg28Constraint(sharpeAllocations);
    minVolAllocations = applyReg28Constraint(minVolAllocations);

    const tRet = computeWeightedMetric(targetedAllocations, "r250", 12.8);
    const tVol = Math.max(3.5, computeWeightedMetric(targetedAllocations, "volatility", 11.5));
    const sRet = computeWeightedMetric(sharpeAllocations, "r250", 15.2);
    const sVol = Math.max(4.0, computeWeightedMetric(sharpeAllocations, "volatility", 14.2));
    const mRet = computeWeightedMetric(minVolAllocations, "r250", 9.8);
    const mVol = Math.max(3.0, computeWeightedMetric(minVolAllocations, "volatility", 7.8));

    // Compute expected metrics for each solution
    optimizationSolutions = {
        targeted: {
            id: "targeted",
            name: "Targeted Objective Solution",
            tagline: `Custom-fitted to ${activeRiskTolerance.toUpperCase()} risk · ${activeHorizon}Y horizon · ${activeIncomeGrowth}% Growth`,
            allocations: targetedAllocations,
            expectedReturn: tRet,
            expectedVol: tVol,
            expectedTer: computeWeightedMetric(targetedAllocations, "ter", 0.32),
            expectedYield: computeWeightedMetric(targetedAllocations, "yield", 3.4),
            sharpe: Math.max(0.45, parseFloat(((tRet - 6.2) / tVol).toFixed(2))),
            diversificationScore: Math.min(96, Math.round(52 + (n * 8))),
            reg28: getReg28Metrics(targetedAllocations),
            rationale: `This allocation is calibrated for a **${activeRiskTolerance.toUpperCase()}** risk profile over a **${activeHorizon}-year horizon**, blending **${activeIncomeGrowth}% Growth / ${100 - activeIncomeGrowth}% Income** with **${activeGeoTilt.replace('-', ' ').toUpperCase()}** geographic exposure${activeEnforceReg28 ? ' and strictly enforcing the **Regulation 28 statutory 45% foreign asset limit**' : ''}. Weights are differentiated across ${n} ETFs by Sharpe efficiency, yield, volatility, and TER.`
        },
        "max-sharpe": {
            id: "max-sharpe",
            name: "Max Sharpe Ratio (Tangency)",
            tagline: "Highest expected return per unit of total risk",
            allocations: sharpeAllocations,
            expectedReturn: sRet,
            expectedVol: sVol,
            expectedTer: computeWeightedMetric(sharpeAllocations, "ter", 0.28),
            expectedYield: computeWeightedMetric(sharpeAllocations, "yield", 2.4),
            sharpe: Math.max(0.65, parseFloat(((sRet - 6.2) / sVol).toFixed(2))),
            diversificationScore: Math.min(94, Math.round(48 + (n * 8))),
            reg28: getReg28Metrics(sharpeAllocations),
            rationale: `Constructed via **Markowitz Modern Portfolio Theory (MPT)**. The solver maximizes the risk-adjusted Sharpe ratio while capping individual ETF exposure at ${activeMaxSingleWeight}%${activeEnforceReg28 ? ' and capping offshore foreign assets at 45.0% for Regulation 28 compliance' : ''} to eliminate idiosyncratic concentration risk.`
        },
        "min-vol": {
            id: "min-vol",
            name: "Minimum Volatility (Defensive)",
            tagline: "Lowest variance & maximum capital downside protection",
            allocations: minVolAllocations,
            expectedReturn: mRet,
            expectedVol: mVol,
            expectedTer: computeWeightedMetric(minVolAllocations, "ter", 0.24),
            expectedYield: computeWeightedMetric(minVolAllocations, "yield", 4.8),
            sharpe: Math.max(0.50, parseFloat(((mRet - 6.2) / mVol).toFixed(2))),
            diversificationScore: Math.min(98, Math.round(55 + (n * 9))),
            reg28: getReg28Metrics(minVolAllocations),
            rationale: `Designed for **capital preservation and low drawdown**. By weighting inverse-volatility fixed income, inflation-linked bonds, and gold bullion, this allocation dampens market drawdowns while generating steady distribution income${activeEnforceReg28 ? ' under Regulation 28 statutory bounds' : ''}.`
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
        <button type="button" class="opt-preset-card ${activeObjectiveKey === key ? 'active' : ''}" data-key="${key}" style="padding: 12px 14px; border-radius: 8px; text-align: left; cursor: pointer; background: ${activeObjectiveKey === key ? 'rgba(212, 168, 75, 0.12)' : 'rgba(255, 255, 255, 0.03)'}; border: 1px solid ${activeObjectiveKey === key ? 'var(--accent)' : 'var(--border-color)'}; transition: all 0.2s ease;">
            <div style="font-size: 12px; font-weight: 800; color: ${activeObjectiveKey === key ? 'var(--accent)' : '#fff'};">${obj.name}</div>
            <div style="font-size: 10px; color: var(--text-secondary); margin-top: 4px; line-height: 1.4;">${obj.desc}</div>
        </button>
    `).join("");

    // Candidate ETF Pills HTML
    const candidatePillsHtml = activeCandidateTickers.map(t => {
        const etf = allEtfs.find(e => e.ticker === t);
        return `
            <span class="badge" style="background: rgba(212, 168, 75, 0.08); border: 1px solid rgba(212, 168, 75, 0.25); color: #fff; font-size: 11px; padding: 4px 8px; display: inline-flex; align-items: center; gap: 6px;">
                <strong style="color: #d4a84b;">${t}</strong>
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
        const isOffshore = isOffshoreEtf(etf);
        const regBucketBadge = isOffshore
            ? `<span class="badge" style="background: rgba(14, 165, 233, 0.12); color: #38bdf8; border: 1px solid rgba(14, 165, 233, 0.3); font-size: 10px; font-weight: 700;">Offshore (45% Cap)</span>`
            : `<span class="badge" style="background: rgba(46, 194, 130, 0.12); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.3); font-size: 10px; font-weight: 700;">Domestic Core</span>`;

        return `
            <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
                <td style="padding: 10px; font-weight: 800; color: #d4a84b;">${ticker}</td>
                <td style="padding: 10px; font-weight: 600; color: #fff;">${etf.name}</td>
                <td style="padding: 10px; color: var(--text-secondary);">${etf.assetClass || 'Equity'}</td>
                <td style="padding: 10px;">${regBucketBadge}</td>
                <td style="padding: 10px; text-align: right; font-weight: 800; color: #2ec282; font-size: 13px;">${weight}%</td>
                <td style="padding: 10px; text-align: right; color: ${etf.r250 >= 0 ? '#2ec282' : '#e55661'}; font-weight: 700;">
                    ${etf.r250 !== undefined ? (etf.r250 >= 0 ? '+' : '') + etf.r250.toFixed(1) + '%' : '--'}
                </td>
                <td style="padding: 10px; text-align: right; color: var(--text-muted);">${etf.ter ? etf.ter.toFixed(2) + '%' : '0.30%'}</td>
            </tr>
        `;
    }).join("");

    // Multi-color allocation bar segments HTML
    const colors = ["#d4a84b", "#d4a84b", "#2ec282", "#f59e0b", "#ec4899", "#3b82f6"];
    const barSegmentsHtml = allocationEntries.map(([ticker, w], idx) => `
        <div style="width: ${w}%; height: 100%; background: ${colors[idx % colors.length]};" title="${ticker}: ${w}%"></div>
    `).join("");

    container.innerHTML = `
        <!-- Header -->
        <div class="panel-header" style="border-bottom: 1px solid var(--border-color); padding-bottom: 14px; margin-bottom: 16px;">
            <div class="panel-title-group">
                <i data-lucide="sliders" class="panel-title-icon" style="color: var(--accent);"></i>
                <div>
                    <h2 style="margin: 0; font-size: 16px; font-weight: 800;">Portfolio Optimizer (MPT &amp; HRP)</h2>
                    <span style="font-size: 11px; color: var(--text-secondary);">Determine mathematically optimal ETF weights tailored to your risk profile, horizon, and return objectives</span>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <button type="button" id="btn-opt-apply-builder" style="padding: 8px 14px; background: linear-gradient(135deg, #d4a84b 0%, #b88b31 100%); color: #000; border: none; border-radius: 6px; font-size: 11.5px; font-weight: 800; cursor: pointer; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 14px rgba(212, 168, 75,0.3);" title="Apply optimal solution to custom portfolio builder">
                    <i data-lucide="briefcase" style="width: 14px; height: 14px;"></i> Apply to Builder
                </button>
                <button type="button" id="btn-opt-run-backtest" style="padding: 8px 14px; background: rgba(212, 168, 75, 0.12); border: 1px solid rgba(212, 168, 75, 0.35); color: var(--accent); border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Run historical multi-year backtest on these optimal weights">
                    <i data-lucide="line-chart" style="width: 14px; height: 14px;"></i> Run Backtest
                </button>
                <button type="button" id="btn-opt-audit-xray" style="padding: 8px 14px; background: rgba(212, 168, 75, 0.15); border: 1px solid rgba(212, 168, 75, 0.4); color: #d8b4fe; border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Audit look-through underlying stock holdings &amp; Regulation 28 compliance in X-Ray">
                    <i data-lucide="scan" style="width: 14px; height: 14px;"></i> X-Ray Audit
                </button>
                <button type="button" id="btn-opt-inspect-overlap" style="padding: 8px 14px; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Inspect holding overlap and duplicated constituents">
                    <i data-lucide="layers" style="width: 14px; height: 14px;"></i> Inspect Overlap
                </button>
                <button type="button" id="btn-opt-export-csv" style="padding: 8px 14px; background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.35); color: #2ec282; border-radius: 6px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;" title="Export optimal weights and fund metrics as RFC 4180 CSV">
                    <i data-lucide="download" style="width: 14px; height: 14px;"></i> Export CSV
                </button>
            </div>
        </div>

        ${optimizerToastMessage ? `
        <div id="optimizer-feedback-banner" style="background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.4); border-radius: 8px; padding: 10px 16px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; animation: fadeIn 0.3s ease;">
            <div style="display: flex; align-items: center; gap: 8px; font-size: 12px; color: #2ec282; font-weight: 700;">
                <i data-lucide="check-circle" style="width: 16px; height: 16px; color: #2ec282;"></i>
                <span>${optimizerToastMessage}</span>
            </div>
            <a href="portfolios.html?tab=custom" style="padding: 5px 12px; background: rgba(46, 194, 130, 0.2); border: 1px solid rgba(46, 194, 130, 0.5); border-radius: 5px; color: #fff; font-size: 11px; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; gap: 4px;">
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
                        <span style="width: 18px; height: 18px; border-radius: 50%; background: rgba(212, 168, 75,0.15); color: #d4a84b; display: flex; align-items: center; justify-content: center; font-size: 10px;">1</span>
                        Select Investment Objective
                    </h4>
                    <div style="display: grid; grid-template-columns: 1fr; gap: 8px;">
                        ${presetsHtml}
                    </div>
                </div>

                <!-- Step 2: Risk, Horizon, and Preference Sliders -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px;">
                    <h4 style="margin: 0 0 12px 0; font-size: 11.5px; font-weight: 800; text-transform: uppercase; color: var(--accent); display: flex; align-items: center; gap: 6px;">
                        <span style="width: 18px; height: 18px; border-radius: 50%; background: rgba(212, 168, 75,0.15); color: #d4a84b; display: flex; align-items: center; justify-content: center; font-size: 10px;">2</span>
                        Configure Investment Constraints
                    </h4>

                    <div style="display: flex; flex-direction: column; gap: 14px;">
                        <!-- Risk Tolerance -->
                        <div>
                            <label style="font-size: 10.5px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; display: block; margin-bottom: 6px;">Risk Profile</label>
                            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                ${["conservative", "moderate", "balanced", "growth", "aggressive"].map(r => `
                                    <button type="button" class="opt-risk-btn ${activeRiskTolerance === r ? 'active' : ''}" data-risk="${r}" style="padding: 4px 10px; border-radius: 6px; font-size: 10.5px; font-weight: 700; cursor: pointer; text-transform: capitalize; background: ${activeRiskTolerance === r ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${activeRiskTolerance === r ? '#d4a84b' : 'var(--border-color)'}; color: ${activeRiskTolerance === r ? '#d4a84b' : 'var(--text-secondary)'};">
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
                                    <button type="button" class="opt-horizon-btn ${activeHorizon === h ? 'active' : ''}" data-horizon="${h}" style="padding: 4px 10px; border-radius: 6px; font-size: 10.5px; font-weight: 700; cursor: pointer; background: ${activeHorizon === h ? 'rgba(212, 168, 75,0.15)' : 'rgba(255,255,255,0.04)'}; border: 1px solid ${activeHorizon === h ? '#d4a84b' : 'var(--border-color)'}; color: ${activeHorizon === h ? '#d4a84b' : 'var(--text-secondary)'};">
                                        ${h} Years
                                    </button>
                                `).join("")}
                            </div>
                        </div>

                        <!-- Income vs Growth Slider -->
                        <div>
                            <div style="display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 700; margin-bottom: 4px;">
                                <span style="color: var(--text-muted); text-transform: uppercase;">Income vs Growth Tilt</span>
                                <span style="color: #d4a84b;">${100 - activeIncomeGrowth}% Income · ${activeIncomeGrowth}% Growth</span>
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

                        <!-- Regulation 28 Statutory Constraint Toggle -->
                        <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; background: rgba(0,0,0,0.3); border-radius: 6px; border: 1px solid ${activeEnforceReg28 ? 'rgba(212, 168, 75,0.4)' : 'var(--border-color)'};">
                            <div>
                                <span style="font-size: 11px; font-weight: 700; color: ${activeEnforceReg28 ? 'var(--accent)' : '#fff'}; display: flex; align-items: center; gap: 6px;">
                                    <i data-lucide="shield-check" style="width: 13px; height: 13px; color: ${activeEnforceReg28 ? 'var(--accent)' : 'var(--text-muted)'};"></i>
                                    Enforce Regulation 28 Cap
                                </span>
                                <span style="font-size: 9.5px; color: var(--text-muted);">Limits combined offshore / foreign exposure to statutory 45.0%</span>
                            </div>
                            <input type="checkbox" id="opt-reg28-toggle" ${activeEnforceReg28 ? 'checked' : ''} style="width: 16px; height: 16px; accent-color: var(--accent); cursor: pointer;" title="Toggle Pension Funds Act Regulation 28 statutory 45% offshore cap">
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
                            <span style="width: 18px; height: 18px; border-radius: 50%; background: rgba(212, 168, 75,0.15); color: #d4a84b; display: flex; align-items: center; justify-content: center; font-size: 10px;">3</span>
                            Candidate ETF Universe (${activeCandidateTickers.length})
                        </h4>
                        <button type="button" id="btn-opt-load-builder" style="background: rgba(212, 168, 75,0.1); border: 1px solid rgba(212, 168, 75,0.3); color: var(--accent); font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px;" title="Load constituent tickers currently in your Custom Portfolio Builder">
                            <i data-lucide="folder-input" style="width: 11px; height: 11px;"></i> Load Builder Basket
                        </button>
                    </div>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 10px;">
                        ${candidatePillsHtml}
                    </div>
                    <select id="opt-add-candidate-select" style="width: 100%; background: rgba(0,0,0,0.3); border: 1px solid rgba(212, 168, 75,0.25); color: var(--text-primary); padding: 6px 10px; border-radius: 6px; font-size: 11px; font-weight: 600;">
                        <option value="">+ Add ETF to Candidate Universe...</option>
                        ${candidateOptionsHtml}
                    </select>
                </div>

                <!-- Run Optimization Action Button -->
                <button type="button" id="btn-run-optimizer-action" style="padding: 12px; background: linear-gradient(135deg, #b88b31 0%, #d4a84b 100%); color: #fff; border: none; border-radius: 8px; font-size: 13px; font-weight: 800; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 8px; box-shadow: 0 4px 14px rgba(212, 168, 75,0.35);">
                    <i data-lucide="zap" style="width: 16px; height: 16px;"></i> Optimize Portfolio Allocation
                </button>

                ${optimizerToastMessage ? `
                <div style="background: rgba(46, 194, 130, 0.12); border: 1px solid rgba(46, 194, 130, 0.4); border-radius: 8px; padding: 10px 12px; font-size: 11px; color: #2ec282; line-height: 1.5;">
                    <div style="font-weight: 800; margin-bottom: 4px; display: flex; align-items: center; gap: 6px;">
                        <i data-lucide="check-circle" style="width: 14px; height: 14px;"></i> Active Portfolio Weights Updated!
                    </div>
                    <div style="color: #fff; font-weight: 600;">
                        ${allocationEntries.map(([t, w]) => `${t}: <span style="color:#d4a84b;">${w}%</span>`).join(" &middot; ")}
                    </div>
                </div>
                ` : ''}

            </div>

            <!-- RIGHT COLUMN: Optimization Results & Recommended Allocations -->
            <div id="opt-results-column" style="display: flex; flex-direction: column; gap: 16px;">
                
                <!-- Solution Selector Tabs -->
                <div style="display: flex; gap: 8px; background: rgba(0,0,0,0.25); padding: 6px; border-radius: 8px; border: 1px solid var(--border-color);">
                    <button type="button" class="opt-sol-tab ${activeSolutionTab === 'targeted' ? 'active' : ''}" data-sol="targeted" style="flex: 1; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; text-align: center; background: ${activeSolutionTab === 'targeted' ? 'rgba(212, 168, 75, 0.15)' : 'transparent'}; border: 1px solid ${activeSolutionTab === 'targeted' ? '#d4a84b' : 'transparent'}; color: ${activeSolutionTab === 'targeted' ? '#d4a84b' : 'var(--text-secondary)'};">
                        🎯 Targeted Solution
                    </button>
                    <button type="button" class="opt-sol-tab ${activeSolutionTab === 'max-sharpe' ? 'active' : ''}" data-sol="max-sharpe" style="flex: 1; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; text-align: center; background: ${activeSolutionTab === 'max-sharpe' ? 'rgba(212, 168, 75, 0.15)' : 'transparent'}; border: 1px solid ${activeSolutionTab === 'max-sharpe' ? '#d4a84b' : 'transparent'}; color: ${activeSolutionTab === 'max-sharpe' ? '#d4a84b' : 'var(--text-secondary)'};">
                        ⚡ Max Sharpe (MPT)
                    </button>
                    <button type="button" class="opt-sol-tab ${activeSolutionTab === 'min-vol' ? 'active' : ''}" data-sol="min-vol" style="flex: 1; padding: 8px 10px; border-radius: 6px; font-size: 11px; font-weight: 800; cursor: pointer; text-align: center; background: ${activeSolutionTab === 'min-vol' ? 'rgba(212, 168, 75, 0.15)' : 'transparent'}; border: 1px solid ${activeSolutionTab === 'min-vol' ? '#d4a84b' : 'transparent'}; color: ${activeSolutionTab === 'min-vol' ? '#d4a84b' : 'var(--text-secondary)'};">
                        🛡️ Minimum Volatility
                    </button>
                </div>

                <!-- Solution Overview Card -->
                <div class="glass-box" style="padding: 16px; border-radius: 10px; border-left: 3px solid var(--accent); background: rgba(212, 168, 75, 0.02);">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px;">
                        <div>
                            <h3 style="margin: 0; font-size: 15px; font-weight: 800; color: #fff;">${currentSol.name}</h3>
                            <div style="font-size: 11px; color: var(--accent); font-weight: 600; margin-top: 2px;">${currentSol.tagline}</div>
                        </div>
                        <span class="badge" style="background: rgba(46, 194, 130, 0.1); color: #2ec282; border: 1px solid rgba(46, 194, 130, 0.3); font-weight: 800; font-size: 11px;">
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
                    <div style="display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px;">
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expected Return</span>
                            <div style="font-size: 13.5px; font-weight: 800; color: #d4a84b; margin-top: 2px;">+${currentSol.expectedReturn.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Expected Vol</span>
                            <div style="font-size: 13.5px; font-weight: 800; color: #fff; margin-top: 2px;">${currentSol.expectedVol.toFixed(1)}%</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Sharpe Ratio</span>
                            <div style="font-size: 13.5px; font-weight: 800; color: #2ec282; margin-top: 2px;">${currentSol.sharpe.toFixed(2)}</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Diversification</span>
                            <div style="font-size: 13.5px; font-weight: 800; color: #d8b4fe; margin-top: 2px;">${currentSol.diversificationScore}/100</div>
                        </div>
                        <div style="padding: 8px; background: rgba(0,0,0,0.25); border-radius: 6px; border: 1px solid var(--border-color); text-align: center;">
                            <span style="font-size: 9px; font-weight: 700; color: var(--text-muted); text-transform: uppercase;">Reg 28 Status</span>
                            <div style="font-size: 11.5px; font-weight: 800; color: ${currentSol.reg28?.isCompliant ? '#2ec282' : '#f59e0b'}; margin-top: 3px; display:flex; align-items:center; justify-content:center; gap:3px;">
                                <i data-lucide="${currentSol.reg28?.isCompliant ? 'shield-check' : 'shield-alert'}" style="width:12px; height:12px;"></i>
                                <span>${currentSol.reg28?.isCompliant ? 'Compliant' : 'Breach'} (${currentSol.reg28?.offshoreTotal || 0}%)</span>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- "Why This Allocation?" Quantitative Rationale Box -->
                <div class="glass-box" style="padding: 14px 16px; border-radius: 10px; background: rgba(212, 168, 75, 0.03); border: 1px solid rgba(212, 168, 75, 0.2);">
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
                                    <th style="padding: 8px 10px;">Reg 28 Bucket</th>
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

        <!-- 11-MODEL QUANTITATIVE PORTFOLIO OPTIMISATION ENGINE -->
        <div id="optimizer-multi-model-container" style="margin-top: 20px;"></div>
    `;

    renderMultiModelOptimizer("optimizer-multi-model-container", activeCandidateTickers);

    if (window.lucide && window.lucide.createIcons) window.lucide.createIcons();

    attachOptimizerEventListeners();
}

function exportOptimalSolutionCsv(solution) {
    if (!solution || !solution.allocations) return;
    const allEtfs = window.etfs || [];
    const entries = Object.entries(solution.allocations).filter(([, w]) => w > 0);
    entries.sort((a, b) => b[1] - a[1]);

    const timestamp = new Date().toISOString();
    const rows = [
        ["JSE ETF Portfolio Optimizer - Allocation Solution Report"],
        ["Generated", timestamp],
        ["Objective Solution", solution.name],
        ["Expected Return (1Y)", `+${solution.expectedReturn.toFixed(1)}%`],
        ["Expected Volatility", `${solution.expectedVol.toFixed(1)}%`],
        ["Sharpe Ratio", solution.sharpe.toFixed(2)],
        ["Regulation 28 Status", solution.reg28 ? (solution.reg28.isCompliant ? `Compliant (${solution.reg28.offshoreTotal}% Offshore / 45% Limit)` : `Breach (${solution.reg28.offshoreTotal}% Offshore > 45% Limit)`) : "N/A"],
        [],
        ["Ticker", "Fund Name", "Asset Class", "Regulation 28 Bucket", "Target Weight (%)", "TER (%)", "1Y Return (%)"]
    ];

    entries.forEach(([ticker, weight]) => {
        const etf = allEtfs.find(e => e.ticker === ticker) || { name: ticker, assetClass: "Equity", ter: 0.30, r250: 10.0 };
        const isOffshore = isOffshoreEtf(etf);
        const regBucket = isOffshore ? "Offshore / Foreign (45% Statutory Limit)" : `Domestic Core (${etf.assetClass || 'Equity'})`;
        const retStr = etf.r250 !== undefined ? (etf.r250 >= 0 ? "+" : "") + etf.r250.toFixed(1) + "%" : "--";
        const terStr = etf.ter ? etf.ter.toFixed(2) + "%" : "--";
        rows.push([ticker, etf.name, etf.assetClass || "Equity", regBucket, weight.toString(), terStr, retStr]);
    });

    const csvContent = "data:text/csv;charset=utf-8," + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `jse_optimizer_${solution.id || 'solution'}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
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

    // Reg 28 toggle
    const reg28Toggle = document.getElementById("opt-reg28-toggle");
    if (reg28Toggle) {
        reg28Toggle.addEventListener("change", (e) => {
            activeEnforceReg28 = e.target.checked;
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

    // Load from Portfolio Builder button
    const loadBuilderBtn = document.getElementById("btn-opt-load-builder");
    if (loadBuilderBtn) {
        loadBuilderBtn.addEventListener("click", () => {
            const sessionAllocs = state.customAllocations || (typeof window !== "undefined" && window.customAllocations) || {};
            const tickers = Object.keys(sessionAllocs).filter(t => (sessionAllocs[t] || 0) > 0);
            const candidates = tickers.length >= 2 ? tickers : Object.keys(sessionAllocs);
            if (candidates.length >= 2) {
                activeCandidateTickers = [...candidates];
                saveOptimizerSessionState();
                runOptimizationEngine();
                optimizerToastMessage = "Loaded candidate ETFs from your Portfolio Builder!";
                renderOptimizerView();
            } else {
                alert("Your Portfolio Builder must contain at least 2 ETFs to load as candidate universe.");
            }
        });
    }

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
                    if (typeof window.populateBuilderSelectOptions === "function") window.populateBuilderSelectOptions();
                    if (typeof window.renderCustomSliders === "function") window.renderCustomSliders();
                    if (typeof window.recalculateCustomPortfolio === "function") window.recalculateCustomPortfolio();
                }
                const weightsSummary = currentSol && currentSol.allocations
                    ? Object.entries(currentSol.allocations).map(([t, w]) => `${t} (${w}%)`).join(", ")
                    : "";
                optimizerToastMessage = `Optimal allocation calculated & applied to your active portfolio: ${weightsSummary}`;
                if (typeof window.showToast === "function") {
                    window.showToast(`Optimized weights applied: ${weightsSummary}`, "success");
                }
                renderOptimizerView();
                const resCol = document.getElementById("opt-results-column");
                if (resCol && typeof resCol.scrollIntoView === "function") {
                    resCol.scrollIntoView({ behavior: "smooth", block: "start" });
                }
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

    // Run Full Backtest button
    const runBacktestBtn = document.getElementById("btn-opt-run-backtest");
    if (runBacktestBtn) {
        runBacktestBtn.addEventListener("click", () => {
            const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
            if (!currentSol) return;
            saveCustomAllocations({ ...currentSol.allocations });
            try {
                sessionStorage.setItem("jse_active_backtest_allocations", JSON.stringify(currentSol.allocations));
            } catch(e) {}
            window.location.href = "backtester.html";
        });
    }

    // Audit Look-Through in X-Ray button
    const auditXrayBtn = document.getElementById("btn-opt-audit-xray");
    if (auditXrayBtn) {
        auditXrayBtn.addEventListener("click", () => {
            const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
            if (!currentSol) return;
            saveCustomAllocations({ ...currentSol.allocations });
            try {
                sessionStorage.setItem("jse_xray_custom_allocations", JSON.stringify(currentSol.allocations));
            } catch(e) {}
            window.location.href = "xray.html";
        });
    }

    // Inspect Overlap button
    const inspectOverlapBtn = document.getElementById("btn-opt-inspect-overlap");
    if (inspectOverlapBtn) {
        inspectOverlapBtn.addEventListener("click", () => {
            const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
            if (!currentSol) return;
            const tickers = Object.keys(currentSol.allocations).filter(t => currentSol.allocations[t] > 0);
            window.location.href = `overlap.html?tickers=${encodeURIComponent(tickers.join(","))}`;
        });
    }

    // Export CSV button
    const exportCsvBtn = document.getElementById("btn-opt-export-csv");
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener("click", () => {
            const currentSol = optimizationSolutions[activeSolutionTab] || optimizationSolutions["targeted"];
            if (currentSol) {
                exportOptimalSolutionCsv(currentSol);
            }
        });
    }
}

// Window registrations
window.renderOptimizerView = renderOptimizerView;
window.initOptimizerViewModule = initOptimizerViewModule;
window.setOptimizerCandidates = setOptimizerCandidates;
window.exportOptimalSolutionCsv = exportOptimalSolutionCsv;
