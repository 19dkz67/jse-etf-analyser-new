/**
 * js/modules/portfolioDoctor.js
 * JSE ETF Portfolio Intelligence Platform — Intelligent Portfolio Doctor UI & Orchestrator
 *
 * Wraps portfolioDoctorEngine.js to deliver:
 * - Full 7-Dimension Interactive Diagnostic Workspace inside Portfolio Intelligence
 * - Analysis of ANY portfolio from Portfolio Builder OR Portfolio Tracker
 * - Transparent explainable reasoning & provenance badges (Historical / Estimate / Model)
 * - Suggested Allocation Scenarios with Existing vs Proposed allocations, TER diff,
 *   Historical Risk/Return diff, and Underlying Company Exposure diff
 * - Non-Destructive Separate Simulation Sandbox (never modifies user's actual portfolio)
 * - Backward-compatible exports: DOCTOR_SEVERITY, diagnosePortfolio, renderPortfolioDoctor,
 *   renderPortfolioDoctorModalHtml
 */

import { state, subscribe } from "../core/state.js";
import {
    DOCTOR_REGULATORY_DISCLAIMER,
    DOCTOR_SIMULATIONS_STORAGE_KEY,
    collectDiagnosablePortfolios,
    runComprehensivePortfolioDoctor,
    createDoctorSimulation,
    getDoctorSimulations,
    deleteDoctorSimulation
} from "./portfolioDoctorEngine.js";

export {
    DOCTOR_REGULATORY_DISCLAIMER,
    DOCTOR_SIMULATIONS_STORAGE_KEY,
    collectDiagnosablePortfolios,
    runComprehensivePortfolioDoctor,
    createDoctorSimulation,
    getDoctorSimulations,
    deleteDoctorSimulation
};

export const DOCTOR_SEVERITY = {
    HIGH: { label: "High Attention", color: "#e55661", bg: "rgba(229, 86, 97, 0.12)", border: "rgba(229, 86, 97, 0.35)" },
    MEDIUM: { label: "Moderate Note", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.12)", border: "rgba(245, 158, 11, 0.35)" },
    LOW: { label: "Minor Observation", color: "#0ea5e9", bg: "rgba(14, 165, 233, 0.12)", border: "rgba(14, 165, 233, 0.35)" },
    HEALTHY: { label: "Well Balanced", color: "#2ec282", bg: "rgba(46, 194, 130, 0.12)", border: "rgba(46, 194, 130, 0.35)" }
};

// Module UI state (isolated from live Builder/Tracker allocations)
const doctorUiState = {
    activeTab: "overview",
    selectedPortfolioId: null,
    overrideAllocations: null,
    overrideMeta: null,
    capitalZar: 250000,
    activeSimulationId: null,
    lastReport: null,
    lastContainerId: "xray-portfolio-doctor-container"
};

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function fmtZar(num) {
    const n = Number(num) || 0;
    const sign = n < 0 ? "-" : "";
    return `${sign}R ${Math.abs(Math.round(n)).toLocaleString("en-ZA")}`;
}

function fmtSigned(num, suffix = "%", decimals = 2) {
    const n = Number(num) || 0;
    const sign = n > 0 ? "+" : "";
    return `${sign}${n.toFixed(decimals)}${suffix}`;
}

function provenancePill(tag) {
    const key = String(tag || "ESTIMATE").toUpperCase();
    const map = {
        HISTORICAL: { label: "Historical Data", color: "#2ec282", bg: "rgba(46, 194, 130, 0.12)", border: "rgba(46, 194, 130, 0.3)" },
        ESTIMATE: { label: "Disclosure Estimate", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.12)", border: "rgba(245, 158, 11, 0.3)" },
        MODEL: { label: "Model Simulation", color: "#d4a84b", bg: "rgba(212, 168, 75, 0.12)", border: "rgba(212, 168, 75, 0.3)" }
    };
    const p = map[key] || map.ESTIMATE;
    return `<span class="doc-prov-pill" style="color:${p.color};background:${p.bg};border:1px solid ${p.border};">${p.label}</span>`;
}

function statusBadge(text) {
    const lower = String(text || "").toLowerCase();
    let color = "#d4a84b", bg = "rgba(212, 168, 75,0.12)", border = "rgba(212, 168, 75,0.3)";
    if (lower.includes("high") || lower.includes("breach") || lower.includes("lag") || lower.includes("action") || lower.includes("elevated")) {
        color = "#e55661"; bg = "rgba(229, 86, 97,0.14)"; border = "rgba(229, 86, 97,0.35)";
    } else if (lower.includes("moderate") || lower.includes("attention")) {
        color = "#fbbf24"; bg = "rgba(245,158,11,0.14)"; border = "rgba(245,158,11,0.35)";
    } else if (lower.includes("healthy") || lower.includes("well") || lower.includes("low") || lower.includes("efficient") || lower.includes("balanced") || lower.includes("solid")) {
        color = "#2ec282"; bg = "rgba(46, 194, 130,0.14)"; border = "rgba(46, 194, 130,0.35)";
    }
    return `<span class="doc-status-badge" style="color:${color};background:${bg};border:1px solid ${border};">${esc(text)}</span>`;
}

function deltaColor(val, lowerIsBetter = false) {
    const n = Number(val) || 0;
    if (Math.abs(n) < 0.005) return "var(--text-secondary)";
    const good = lowerIsBetter ? n < 0 : n > 0;
    return good ? "#2ec282" : "#e55661";
}

function correlationCellColor(rho) {
    if (rho >= 0.85) return "rgba(229, 86, 97, 0.35)";
    if (rho >= 0.65) return "rgba(245, 158, 11, 0.28)";
    if (rho >= 0.35) return "rgba(212, 168, 75, 0.16)";
    return "rgba(46, 194, 130, 0.25)";
}

/**
 * Backward-compatible 4-quadrant diagnostic findings function.
 * Used by tests/phase2Intelligence.test.js and legacy callers.
 */
export function diagnosePortfolio(customAllocations, options = {}) {
    const allocations = customAllocations || (state && state.customAllocations) || {};
    const report = runComprehensivePortfolioDoctor(allocations, options);
    return report.findings || [];
}

/**
 * Resolves the target portfolio & metadata for the interactive Portfolio Doctor view.
 */
function resolveActiveDoctorTarget(customAllocations, options = {}) {
    const available = collectDiagnosablePortfolios();

    // Check sessionStorage handoff from Builder / Tracker / Command Centre buttons
    if (typeof sessionStorage !== "undefined") {
        try {
            const handoffRaw = sessionStorage.getItem("jse_portfolio_doctor_handoff");
            if (handoffRaw) {
                sessionStorage.removeItem("jse_portfolio_doctor_handoff");
                const handoff = JSON.parse(handoffRaw);
                if (handoff && handoff.allocations && Object.keys(handoff.allocations).length > 0) {
                    doctorUiState.overrideAllocations = handoff.allocations;
                    doctorUiState.overrideMeta = {
                        portfolioId: handoff.portfolioId || "handoff",
                        portfolioName: handoff.portfolioName || "Selected Portfolio",
                        portfolioSource: handoff.portfolioSource || "builder",
                        capitalZar: Number(handoff.capitalZar) || 250000
                    };
                    doctorUiState.selectedPortfolioId = handoff.portfolioId || "__handoff__";
                    doctorUiState.capitalZar = doctorUiState.overrideMeta.capitalZar;
                }
            }
        } catch (_) {}
    }

    // If explicitly selected from Doctor's own dropdown
    if (doctorUiState.selectedPortfolioId && doctorUiState.selectedPortfolioId !== "__current_xray__" && doctorUiState.selectedPortfolioId !== "__handoff__") {
        const match = available.find(p => p.id === doctorUiState.selectedPortfolioId);
        if (match) {
            return {
                available,
                selectedId: match.id,
                allocations: match.allocations,
                meta: {
                    portfolioId: match.id,
                    portfolioName: match.name,
                    portfolioSource: match.source,
                    capitalZar: doctorUiState.capitalZar || match.capitalZar || 250000
                }
            };
        }
    }

    if (doctorUiState.selectedPortfolioId === "__handoff__" && doctorUiState.overrideAllocations) {
        return {
            available,
            selectedId: "__handoff__",
            allocations: doctorUiState.overrideAllocations,
            meta: {
                ...(doctorUiState.overrideMeta || {}),
                capitalZar: doctorUiState.capitalZar || doctorUiState.overrideMeta?.capitalZar || 250000
            }
        };
    }

    // Always prefer active global workspace portfolio when set via Alt+P switcher
    const activeGlobal = state && state.activeUserPortfolio;
    if (activeGlobal && activeGlobal.allocations && Object.keys(activeGlobal.allocations).filter(t => Number(activeGlobal.allocations[t]) > 0).length > 0 && !doctorUiState.overrideAllocations) {
        const gName = activeGlobal.portfolio_name || activeGlobal.name || "Active Portfolio";
        const isTfsa = String(activeGlobal.account_type || activeGlobal.wrapper || "").toLowerCase().includes("tfsa");
        return {
            available,
            selectedId: activeGlobal.portfolio_id || activeGlobal.id || "active_global",
            allocations: { ...activeGlobal.allocations },
            meta: {
                portfolioId: activeGlobal.portfolio_id || activeGlobal.id || "active_global",
                portfolioName: gName,
                portfolioSource: isTfsa ? "tfsa" : "builder",
                capitalZar: doctorUiState.capitalZar || Number(activeGlobal.initialCapital || activeGlobal.capital || 250000)
            }
        };
    }

    // Default to passed allocations from X-Ray / caller
    const fallbackAlloc = (customAllocations && Object.keys(customAllocations).filter(t => Number(customAllocations[t]) > 0).length > 0)
        ? customAllocations
        : (available[0]?.allocations || state?.customAllocations || {});

    const matchingAvail = available.find(p => JSON.stringify(p.allocations) === JSON.stringify(fallbackAlloc));
    return {
        available,
        selectedId: matchingAvail ? matchingAvail.id : "__current_xray__",
        allocations: fallbackAlloc,
        meta: {
            portfolioId: options.portfolioId || matchingAvail?.id || "current_xray",
            portfolioName: options.portfolioName || matchingAvail?.name || "Active Portfolio Model",
            portfolioSource: options.portfolioSource || matchingAvail?.source || "builder",
            capitalZar: Number(options.capitalZar) || doctorUiState.capitalZar || matchingAvail?.capitalZar || 250000
        }
    };
}

// ─── TAB RENDERERS ───────────────────────────────────────────────────────────

function renderScenarioCardHtml(sc, capitalZar) {
    const ter = sc.terComparison;
    const hr = sc.historicalRiskReturnComparison;
    const co = sc.companyExposureChange;

    return `
        <div class="doc-scenario-card" data-scenario-id="${esc(sc.id)}">
            <div class="doc-scenario-head">
                <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:4px;">
                        <span class="doc-category-tag">${esc(sc.category)}</span>
                        ${provenancePill(hr.provenance)}
                        <span class="doc-not-guaranteed-pill">Historical Backtest &bull; Not Guaranteed</span>
                    </div>
                    <h4 style="margin:0; font-size:14px; font-weight:800; color:var(--text-primary);">${esc(sc.title)}</h4>
                    <p style="margin:4px 0 0 0; font-size:11.5px; color:var(--text-secondary);">${esc(sc.tagline)}</p>
                </div>
                <button type="button" class="doc-sim-apply-btn" data-scenario-id="${esc(sc.id)}" title="Creates an isolated simulation copy without changing your actual portfolio">
                    <i data-lucide="flask-conical" style="width:13px;height:13px;"></i> Apply to Separate Simulation
                </button>
            </div>

            <div class="doc-reasoning-box">
                <strong>Diagnostic Reasoning:</strong> ${esc(sc.reasoning)}
            </div>

            <!-- Existing vs Proposed Allocation Table -->
            <div class="doc-scenario-grid">
                <div class="doc-subpanel">
                    <div class="doc-subpanel-title">Existing vs Proposed Allocation</div>
                    <table class="doc-mini-table">
                        <thead>
                            <tr>
                                <th>ETF</th>
                                <th class="num">Existing</th>
                                <th class="num">Proposed</th>
                                <th class="num">Change</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${sc.allocationDiffs.map(d => `
                                <tr>
                                    <td><strong>${esc(d.ticker)}</strong> <span class="doc-action-chip doc-act-${d.action.toLowerCase()}">${d.action}</span></td>
                                    <td class="num">${d.existingPct.toFixed(1)}%</td>
                                    <td class="num" style="font-weight:700;color:var(--text-primary);">${d.proposedPct.toFixed(1)}%</td>
                                    <td class="num" style="font-weight:700;color:${d.deltaPct > 0 ? '#2ec282' : (d.deltaPct < 0 ? '#e55661' : 'var(--text-muted)')};">${fmtSigned(d.deltaPct, "%", 1)}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>

                <!-- TER, Historical Risk/Return, and Company Exposure Deltas -->
                <div class="doc-subpanel">
                    <div class="doc-subpanel-title">Quantified Impact (Before → After)</div>
                    <div class="doc-delta-metrics">
                        <div class="doc-delta-row">
                            <span>Weighted TER</span>
                            <span>${ter.existingTerPct.toFixed(2)}% → <strong>${ter.proposedTerPct.toFixed(2)}%</strong></span>
                            <strong style="color:${deltaColor(ter.terDeltaPct, true)};">${fmtSigned(ter.terDeltaBps, " bps", 0)} (${ter.annualSavingsZar >= 0 ? `Save ${fmtZar(ter.annualSavingsZar)}/yr` : `+${fmtZar(Math.abs(ter.annualSavingsZar))}/yr`})</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Historical CAGR (p.a.)</span>
                            <span>${hr.existingCagrPct.toFixed(2)}% → <strong>${hr.proposedCagrPct.toFixed(2)}%</strong></span>
                            <strong style="color:${deltaColor(hr.cagrDeltaPct, false)};">${fmtSigned(hr.cagrDeltaPct, "%")}</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Annualised Volatility</span>
                            <span>${hr.existingVolPct.toFixed(2)}% → <strong>${hr.proposedVolPct.toFixed(2)}%</strong></span>
                            <strong style="color:${deltaColor(hr.volDeltaPct, true)};">${fmtSigned(hr.volDeltaPct, "%")}</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Sharpe / Sortino</span>
                            <span>${hr.existingSharpe} → <strong>${hr.proposedSharpe}</strong> / ${hr.existingSortino} → <strong>${hr.proposedSortino}</strong></span>
                            <strong style="color:${deltaColor(hr.sharpeDelta, false)};">${fmtSigned(hr.sharpeDelta, " Sharpe")}</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Historical Max Drawdown</span>
                            <span>${hr.existingMaxDrawdownPct.toFixed(1)}% → <strong>${hr.proposedMaxDrawdownPct.toFixed(1)}%</strong></span>
                            <strong style="color:${deltaColor(hr.maxDrawdownDeltaPct, false)};">${fmtSigned(hr.maxDrawdownDeltaPct, "%", 1)}</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Top Company Exposure</span>
                            <span>${esc(co.existingTopCompany)} (${co.existingTopCompanyPct}%) → <strong>${esc(co.proposedTopCompany)} (${co.proposedTopCompanyPct}%)</strong></span>
                            <strong style="color:${deltaColor(co.topCompanyDeltaPct, true)};">${fmtSigned(co.topCompanyDeltaPct, "%", 1)}</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Eff. Underlying Holdings</span>
                            <span>${co.existingEffectiveHoldings} → <strong>${co.proposedEffectiveHoldings}</strong></span>
                            <strong style="color:${deltaColor(co.effectiveHoldingsDelta, false)};">${fmtSigned(co.effectiveHoldingsDelta, "", 1)}</strong>
                        </div>
                        <div class="doc-delta-row">
                            <span>Effective Duplication</span>
                            <span>${co.existingDuplicationPct}% → <strong>${co.proposedDuplicationPct}%</strong></span>
                            <strong style="color:${deltaColor(co.duplicationDeltaPct, true)};">${fmtSigned(co.duplicationDeltaPct, "%", 1)}</strong>
                        </div>
                    </div>

                    ${co.topCompanyChanges.length > 0 ? `
                        <div style="margin-top:10px; padding-top:8px; border-top:1px solid rgba(255,255,255,0.06);">
                            <div style="font-size:10px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:6px;">Key Underlying Company Exposure Shifts</div>
                            <div style="display:flex;flex-wrap:wrap;gap:6px;">
                                ${co.topCompanyChanges.slice(0, 5).map(c => `
                                    <span class="doc-co-shift-chip">
                                        ${esc(c.name)}: ${c.existingPct}% → ${c.proposedPct}% (<strong style="color:${c.deltaPct < 0 ? '#2ec282' : '#60a5fa'};">${fmtSigned(c.deltaPct, "%", 1)}</strong>)
                                    </span>
                                `).join("")}
                            </div>
                        </div>
                    ` : ""}
                </div>
            </div>
        </div>
    `;
}

function renderOverviewTab(report) {
    const rec = report.dimensions.recommendations;
    return `
        <div class="doc-section-grid-2">
            <!-- Strengths -->
            <div class="doc-card">
                <div class="doc-card-head">
                    <h4 style="color:#2ec282;"><i data-lucide="check-circle-2" style="width:15px;height:15px;"></i> Portfolio Strengths (${rec.strengths.length})</h4>
                </div>
                <div class="doc-list">
                    ${rec.strengths.map(s => `
                        <div class="doc-list-item doc-item-good">
                            <div class="doc-list-top">
                                <strong>${esc(s.title)}</strong>
                                <span class="doc-metric-pill good">${esc(s.metric)}</span>
                            </div>
                            <p>${esc(s.detail)}</p>
                        </div>
                    `).join("")}
                </div>
            </div>

            <!-- Weaknesses -->
            <div class="doc-card">
                <div class="doc-card-head">
                    <h4 style="color:#e55661;"><i data-lucide="alert-triangle" style="width:15px;height:15px;"></i> Portfolio Weaknesses (${rec.weaknesses.length})</h4>
                </div>
                <div class="doc-list">
                    ${rec.weaknesses.length === 0
                        ? `<div class="doc-list-item doc-item-good"><strong>No major structural weaknesses flagged.</strong><p>All 7 diagnostic checks fell within standard diversification and cost thresholds.</p></div>`
                        : rec.weaknesses.map(w => `
                            <div class="doc-list-item doc-item-${w.severity === 'HIGH' ? 'bad' : 'warn'}">
                                <div class="doc-list-top">
                                    <strong>${esc(w.title)}</strong>
                                    <span class="doc-metric-pill ${w.severity === 'HIGH' ? 'bad' : 'warn'}">${esc(w.metric)}</span>
                                </div>
                                <p>${esc(w.detail)}</p>
                            </div>
                        `).join("")}
                </div>
            </div>
        </div>

        <!-- Warnings + Opportunities 3-Column Row -->
        <div class="doc-section-grid-3">
            <div class="doc-card">
                <div class="doc-card-head">
                    <h4><i data-lucide="target" style="width:14px;height:14px;color:#f59e0b;"></i> Concentration Warnings</h4>
                </div>
                <div class="doc-list">
                    ${rec.concentrationWarnings.length === 0
                        ? `<p class="doc-empty-note">No ETF (&gt;35%), company (&gt;8%), or sector (&gt;35%) concentration breaches detected.</p>`
                        : rec.concentrationWarnings.map(cw => `
                            <div class="doc-list-item doc-item-warn">
                                <div class="doc-list-top"><strong>${esc(cw.title)}</strong><span class="doc-metric-pill warn">${esc(cw.metric)}</span></div>
                                <p>${esc(cw.detail)}</p>
                                <small class="doc-why">Why: ${esc(cw.reasoning)}</small>
                            </div>
                        `).join("")}
                </div>
            </div>

            <div class="doc-card">
                <div class="doc-card-head">
                    <h4><i data-lucide="coins" style="width:14px;height:14px;color:#2ec282;"></i> Cost-Saving Opportunities</h4>
                </div>
                <div class="doc-list">
                    ${rec.costSavingOpportunities.length === 0
                        ? `<p class="doc-empty-note">Your current ETFs are already near the lowest available TERs for their respective JSE mandates.</p>`
                        : rec.costSavingOpportunities.map(cs => `
                            <div class="doc-list-item doc-item-good">
                                <div class="doc-list-top"><strong>${esc(cs.title)}</strong><span class="doc-metric-pill good">-${cs.bpsSaved} bps</span></div>
                                <p>${esc(cs.detail)}</p>
                                <small class="doc-why">Why: ${esc(cs.reasoning)}</small>
                            </div>
                        `).join("")}
                </div>
            </div>

            <div class="doc-card">
                <div class="doc-card-head">
                    <h4><i data-lucide="network" style="width:14px;height:14px;color:#d4a84b;"></i> Diversification &amp; Alternatives</h4>
                </div>
                <div class="doc-list">
                    ${rec.diversificationOpportunities.slice(0, 3).map(d => `
                        <div class="doc-list-item">
                            <strong>${esc(d.title)}</strong>
                            <p>${esc(d.detail)}</p>
                            <small class="doc-why">Why: ${esc(d.reasoning)}</small>
                        </div>
                    `).join("")}
                    ${rec.alternativeEtfCombinations.slice(0, 2).map(alt => `
                        <div class="doc-list-item doc-item-info">
                            <div class="doc-list-top"><strong>Alt Combo: ${esc(alt.title)}</strong><span class="doc-metric-pill info">${fmtSigned(alt.expectedTerDeltaBps, " bps", 0)}</span></div>
                            <p>${esc(alt.rationale)}</p>
                        </div>
                    `).join("")}
                </div>
            </div>
        </div>

        <!-- Suggested Allocation Scenarios -->
        <div class="doc-scenarios-wrap">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                <div>
                    <h4 style="margin:0;font-size:15px;font-weight:800;color:var(--text-primary);">
                        Suggested Allocation Scenarios (Non-Destructive What-If Comparisons)
                    </h4>
                    <span style="font-size:11.5px;color:var(--text-muted);">
                        Compare existing vs proposed allocations, TER difference, historical risk/return shifts, and underlying company exposure changes. Applying any scenario creates a separate simulation only.
                    </span>
                </div>
            </div>
            <div style="display:flex;flex-direction:column;gap:14px;">
                ${rec.scenarios.map(sc => renderScenarioCardHtml(sc, report.meta.capitalZar)).join("")}
            </div>
        </div>
    `;
}

function renderConcentrationTab(report) {
    const c = report.dimensions.concentration;
    return `
        <div class="doc-dim-header">
            <div>
                <h4>1. Concentration Risk Audit ${statusBadge(c.status)} ${provenancePill(c.provenance)}</h4>
                <p class="doc-dim-reason">${esc(c.reasoning)}</p>
            </div>
            <div class="doc-dim-stats">
                <div class="doc-stat-box"><span>Eff. Underlying Holdings</span><strong>${c.effectiveUnderlyingHoldings}</strong><small>Nominal: ${c.nominalUnderlyingHoldings}+</small></div>
                <div class="doc-stat-box"><span>Eff. ETF Count</span><strong>${c.effectiveEtfCount}</strong><small>of ${c.etfWeights.length} held</small></div>
                <div class="doc-stat-box"><span>Top 10 Companies</span><strong>${c.top10CompanyWeight}%</strong><small>Top 5: ${c.top5CompanyWeight}%</small></div>
            </div>
        </div>

        <div class="doc-section-grid-2">
            <div class="doc-card">
                <div class="doc-card-head"><h4>Individual ETF Concentration (Threshold: 35%)</h4></div>
                <table class="doc-table">
                    <thead><tr><th>ETF</th><th>Mandate</th><th class="num">Weight</th><th class="num">Capital</th><th>Status</th></tr></thead>
                    <tbody>
                        ${c.etfWeights.map(e => `
                            <tr>
                                <td><strong>${esc(e.ticker)}</strong><div class="doc-subtext">${esc(e.name)}</div></td>
                                <td>${esc(e.mandate)}</td>
                                <td class="num" style="font-weight:700;color:${e.isConcentrated ? '#e55661' : 'var(--text-primary)'};">${e.weightPct.toFixed(1)}%</td>
                                <td class="num">${fmtZar(e.capitalZar)}</td>
                                <td>${e.isConcentrated ? statusBadge("Concentrated") : statusBadge("Balanced")}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>

            <div class="doc-card">
                <div class="doc-card-head"><h4>Sector Exposure Breakdown (Threshold: 35%)</h4></div>
                <div style="display:flex;flex-direction:column;gap:10px;">
                    ${c.sectors.map(s => `
                        <div>
                            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                                <span><strong>${esc(s.sector)}</strong> ${s.isConcentrated ? '<span style="color:#e55661;font-size:10px;font-weight:700;">(Over 35%)</span>' : ''}</span>
                                <strong>${s.weightPct.toFixed(1)}%</strong>
                            </div>
                            <div class="doc-bar-track">
                                <div class="doc-bar-fill" style="width:${Math.min(100, s.weightPct)}%;background:${s.isConcentrated ? '#e55661' : 'var(--accent)'};"></div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>
        </div>

        <div class="doc-card" style="margin-top:14px;">
            <div class="doc-card-head"><h4>Top Individual Look-Through Company Exposures</h4></div>
            <table class="doc-table">
                <thead><tr><th>Company</th><th class="num">Combined Exposure</th><th class="num">Est. Rand Value</th><th>Contributing ETFs</th><th>Risk Tier</th></tr></thead>
                <tbody>
                    ${c.topCompanies.map(co => `
                        <tr>
                            <td><strong>${esc(co.name)}</strong></td>
                            <td class="num" style="font-weight:800;color:${co.totalWeight >= 10 ? '#e55661' : (co.totalWeight >= 6 ? '#fbbf24' : '#d4a84b')};">${co.totalWeight.toFixed(2)}%</td>
                            <td class="num">${fmtZar(co.effectiveZar)}</td>
                            <td>${co.sources.map(s => `<span class="doc-chip">${esc(s.ticker)} (${s.contrib}%)</span>`).join(" ")}</td>
                            <td>${statusBadge(co.severity === "HIGH" ? "High (>10%)" : (co.severity === "MEDIUM" ? "Elevated (6-10%)" : "Healthy"))}</td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>
    `;
}

function renderDuplicationTab(report) {
    const d = report.dimensions.duplication;
    return `
        <div class="doc-dim-header">
            <div>
                <h4>2. Duplication &amp; Overlap Audit ${statusBadge(d.status)} ${provenancePill(d.provenance)}</h4>
                <p class="doc-dim-reason">${esc(d.reasoning)}</p>
            </div>
            <div class="doc-dim-stats">
                <div class="doc-stat-box"><span>Effective Duplication</span><strong style="color:${d.effectiveDuplicatedPct >= 25 ? '#e55661' : '#2ec282'};">${d.effectiveDuplicatedPct}%</strong><small>${fmtZar(d.duplicatedCapitalZar)} capital</small></div>
                <div class="doc-stat-box"><span>Overlapping Pairs</span><strong>${d.overlappingPairs.length}</strong><small>&ge;10% shared holdings</small></div>
                <div class="doc-stat-box"><span>Shared Companies</span><strong>${d.duplicatedCompanies.length}</strong><small>held by &ge;2 ETFs</small></div>
            </div>
        </div>

        <div class="doc-section-grid-2">
            <div class="doc-card">
                <div class="doc-card-head"><h4>Overlapping ETF Pairs</h4></div>
                ${d.overlappingPairs.length === 0
                    ? `<p class="doc-empty-note">No ETF pairs exceed 10% underlying constituent overlap.</p>`
                    : `<table class="doc-table">
                        <thead><tr><th>ETF Pair</th><th class="num">Overlap %</th><th class="num">TER Spread</th><th>Shared Companies</th></tr></thead>
                        <tbody>
                            ${d.overlappingPairs.map(p => `
                                <tr>
                                    <td><strong>${esc(p.etfA)}</strong> &amp; <strong>${esc(p.etfB)}</strong><div class="doc-subtext">Combined ${p.combinedPortfolioWeight}% weight</div></td>
                                    <td class="num" style="font-weight:800;color:${p.overlapPct >= 50 ? '#e55661' : '#fbbf24'};">${p.overlapPct}%</td>
                                    <td class="num">${p.terA}% vs ${p.terB}% (${p.feeSpreadBps} bps)</td>
                                    <td>${p.sharedCompanies.length > 0 ? p.sharedCompanies.map(s => `<span class="doc-chip">${esc(s)}</span>`).join(" ") : `<span class="doc-subtext">Index-level overlap</span>`}</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>`}
            </div>

            <div class="doc-card">
                <div class="doc-card-head"><h4>Duplicated Sector &amp; Geographic Exposure</h4></div>
                <div style="margin-bottom:12px;">
                    <div class="doc-subpanel-title">Geographies Covered by Multiple ETFs</div>
                    ${d.duplicatedGeographies.length === 0
                        ? `<p class="doc-empty-note">Each region is represented by a single ETF.</p>`
                        : d.duplicatedGeographies.map(g => `
                            <div class="doc-dup-row">
                                <span><strong>${esc(g.geography)}</strong> (${g.combinedWeight}%)</span>
                                <span>${g.contributingEtfs.map(e => `<span class="doc-chip">${esc(e.ticker)} ${e.weightPct}%</span>`).join(" ")}</span>
                            </div>
                        `).join("")}
                </div>
                <div>
                    <div class="doc-subpanel-title">Sectors Covered by Multiple ETFs</div>
                    ${d.duplicatedSectors.slice(0, 6).map(s => `
                        <div class="doc-dup-row">
                            <span><strong>${esc(s.sector)}</strong> (${s.combinedWeight}%)</span>
                            <span>${s.contributingEtfs.map(e => `<span class="doc-chip">${esc(e.ticker)} ${e.contrib}%</span>`).join(" ")}</span>
                        </div>
                    `).join("")}
                </div>
            </div>
        </div>

        <div class="doc-card" style="margin-top:14px;">
            <div class="doc-card-head"><h4>Combined Effective Exposure to Duplicated Companies</h4></div>
            ${d.duplicatedCompanies.length === 0
                ? `<p class="doc-empty-note">Zero individual companies are duplicated across multiple ETFs in this portfolio.</p>`
                : `<table class="doc-table">
                    <thead><tr><th>Company</th><th class="num">Combined Weight</th><th class="num">Effective Value</th><th>Held Inside</th></tr></thead>
                    <tbody>
                        ${d.duplicatedCompanies.map(c => `
                            <tr>
                                <td><strong>${esc(c.name)}</strong></td>
                                <td class="num" style="font-weight:800;color:#d4a84b;">${c.combinedWeight.toFixed(2)}%</td>
                                <td class="num">${fmtZar(c.effectiveZar)}</td>
                                <td>${c.contributingEtfs.map(s => `<span class="doc-chip">${esc(s.ticker)} (${s.contrib}%)</span>`).join(" ")}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>`}
        </div>
    `;
}

function renderCurrencyTab(report) {
    const fx = report.dimensions.currency;
    return `
        <div class="doc-dim-header">
            <div>
                <h4>3. Currency Risk &amp; Rand Sensitivity Audit ${statusBadge(fx.status)} ${provenancePill(fx.provenance)}</h4>
                <p class="doc-dim-reason">${esc(fx.reasoning)}</p>
            </div>
            <div class="doc-dim-stats">
                <div class="doc-stat-box"><span>Direct ZAR</span><strong>${fx.directZarPct}%</strong><small>Local SA economy</small></div>
                <div class="doc-stat-box"><span>Indirect Rand-Hedge</span><strong>${fx.indirectZarRandHedgePct}%</strong><small>JSE offshore earners</small></div>
                <div class="doc-stat-box"><span>Direct Foreign FX</span><strong>${fx.directOffshoreFxPct}%</strong><small>USD ${fx.usdPct}% &bull; EUR ${fx.eurPct}% &bull; GBP ${fx.gbpPct}%</small></div>
            </div>
        </div>

        <div class="doc-section-grid-2">
            <div class="doc-card">
                <div class="doc-card-head"><h4>Direct &amp; Indirect Currency Decomposition</h4></div>
                <div style="display:flex;flex-direction:column;gap:10px;">
                    ${fx.breakdown.map(b => `
                        <div>
                            <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                                <span><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${b.color};margin-right:6px;"></span><strong>${esc(b.label)}</strong></span>
                                <span><strong>${b.pct}%</strong> (${fmtZar(b.zar)})</span>
                            </div>
                            <div class="doc-bar-track">
                                <div class="doc-bar-fill" style="width:${Math.min(100, b.pct)}%;background:${b.color};"></div>
                            </div>
                        </div>
                    `).join("")}
                </div>
            </div>

            <div class="doc-card">
                <div class="doc-card-head"><h4>Estimated Impact of Rand Appreciation &amp; Depreciation ${provenancePill("MODEL")}</h4></div>
                <table class="doc-table">
                    <thead><tr><th>ZAR Scenario</th><th class="num">Est. Portfolio %</th><th class="num">Est. Rand Impact</th><th class="num">Projected Value</th></tr></thead>
                    <tbody>
                        ${fx.randShockScenarios.map(s => `
                            <tr>
                                <td><strong>${esc(s.label)}</strong><div class="doc-subtext">${esc(s.mechanism)}</div></td>
                                <td class="num" style="font-weight:800;color:${s.estimatedPortfolioImpactPct >= 0 ? '#2ec282' : '#e55661'};">${fmtSigned(s.estimatedPortfolioImpactPct, "%")}</td>
                                <td class="num" style="font-weight:700;color:${s.estimatedZarDelta >= 0 ? '#2ec282' : '#e55661'};">${s.estimatedZarDelta >= 0 ? '+' : ''}${fmtZar(s.estimatedZarDelta)}</td>
                                <td class="num">${fmtZar(s.postShockValueZar)}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

function renderCostTab(report) {
    const cost = report.dimensions.cost;
    return `
        <div class="doc-dim-header">
            <div>
                <h4>4. Cost Analysis &amp; Lower-Fee Peer Audit ${statusBadge(cost.status)} ${provenancePill(cost.provenance)}</h4>
                <p class="doc-dim-reason">${esc(cost.reasoning)}</p>
            </div>
            <div class="doc-dim-stats">
                <div class="doc-stat-box"><span>Weighted TER</span><strong>${cost.weightedTerPct.toFixed(2)}%</strong><small>Peer median: ${cost.benchmarkMedianTerPct}%</small></div>
                <div class="doc-stat-box"><span>Annual Fee (ZAR)</span><strong>${fmtZar(cost.annualCostZar)}/yr</strong><small>10Y drag: ${fmtZar(cost.tenYearCostDragZar)}</small></div>
                <div class="doc-stat-box"><span>Optimisable Savings</span><strong style="color:#2ec282;">${fmtZar(cost.totalAnnualSavingsZar)}/yr</strong><small>-${cost.totalBpsSavings} bps potential</small></div>
            </div>
        </div>

        <div class="doc-section-grid-2">
            <div class="doc-card">
                <div class="doc-card-head"><h4>Per-ETF Annual Management Costs</h4></div>
                <table class="doc-table">
                    <thead><tr><th>ETF</th><th class="num">Weight</th><th class="num">TER</th><th class="num">Annual Cost</th></tr></thead>
                    <tbody>
                        ${cost.etfCostBreakdown.map(e => `
                            <tr>
                                <td><strong>${esc(e.ticker)}</strong><div class="doc-subtext">${esc(e.mandate)}</div></td>
                                <td class="num">${e.weightPct.toFixed(1)}%</td>
                                <td class="num" style="font-weight:700;color:${e.isHighCost ? '#e55661' : '#2ec282'};">${e.ter.toFixed(2)}%</td>
                                <td class="num">${fmtZar(e.annualZar)}/yr</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            </div>

            <div class="doc-card">
                <div class="doc-card-head"><h4>Lower-Cost Same-Mandate JSE Alternatives</h4></div>
                ${cost.alternativeComparisons.length === 0
                    ? `<p class="doc-empty-note">No materially lower-cost (&ge;5 bps cheaper) same-mandate JSE ETF swaps detected.</p>`
                    : `<table class="doc-table">
                        <thead><tr><th>Current → Alternative</th><th class="num">TER Change</th><th class="num">Est. Savings</th></tr></thead>
                        <tbody>
                            ${cost.alternativeComparisons.map(a => `
                                <tr>
                                    <td><strong>${esc(a.currentTicker)}</strong> → <strong style="color:#2ec282;">${esc(a.alternativeTicker)}</strong><div class="doc-subtext">${esc(a.mandate)} &bull; Quality Score ${a.alternativeQualityScore}/100</div></td>
                                    <td class="num">${a.currentTer}% → ${a.alternativeTer}% (<strong style="color:#2ec282;">-${a.terSavingsBps} bps</strong>)</td>
                                    <td class="num" style="font-weight:800;color:#2ec282;">${fmtZar(a.annualSavingsZar)}/yr</td>
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>`}
            </div>
        </div>
    `;
}

function renderPerformanceTab(report) {
    const p = report.dimensions.performance;
    const r12 = p.rolling12M;
    return `
        <div class="doc-dim-header">
            <div>
                <h4>5. Performance &amp; Rolling Return Analysis ${statusBadge(p.status)} ${provenancePill(p.portfolioHistorical.provenance)}</h4>
                <p class="doc-dim-reason">${esc(p.reasoning)}</p>
            </div>
            <div class="doc-dim-stats">
                <div class="doc-stat-box"><span>Historical CAGR</span><strong>${p.portfolioHistorical.cagrPct}%</strong><small>${p.portfolioHistorical.observationDays} trading days</small></div>
                <div class="doc-stat-box"><span>Rolling 12M Median</span><strong>${r12.medianPct !== null ? `${r12.medianPct}%` : "N/A"}</strong><small>${r12.positiveWindowsPct !== null ? `${r12.positiveWindowsPct}% positive` : "Short history"}</small></div>
                <div class="doc-stat-box"><span>Consistent Laggards</span><strong style="color:${p.consistentlyUnderperforming.length > 0 ? '#e55661' : '#2ec282'};">${p.consistentlyUnderperforming.length}</strong><small>vs category benchmark</small></div>
            </div>
        </div>

        <div class="doc-card">
            <div class="doc-card-head"><h4>Individual ETF vs Appropriate Benchmark Comparison</h4></div>
            <table class="doc-table">
                <thead>
                    <tr>
                        <th>ETF</th>
                        <th>Benchmark</th>
                        <th class="num">1Y Return</th>
                        <th class="num">1Y Excess</th>
                        <th class="num">3Y CAGR</th>
                        <th class="num">3Y Excess</th>
                        <th class="num">Volatility</th>
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
                    ${p.etfBenchmarks.map(b => `
                        <tr>
                            <td><strong>${esc(b.ticker)}</strong><div class="doc-subtext">${esc(b.mandate)} (${b.weightPct}%)</div></td>
                            <td><strong>${esc(b.benchmarkTicker)}</strong></td>
                            <td class="num">${b.return1Y.toFixed(1)}%</td>
                            <td class="num" style="font-weight:700;color:${b.excess1Y >= 0 ? '#2ec282' : '#e55661'};">${fmtSigned(b.excess1Y, "%", 1)}</td>
                            <td class="num">${b.return3Y.toFixed(1)}%</td>
                            <td class="num" style="font-weight:700;color:${b.excess3Y >= 0 ? '#2ec282' : '#e55661'};">${fmtSigned(b.excess3Y, "%", 1)}</td>
                            <td class="num">${b.etfVolatility.toFixed(1)}%</td>
                            <td>${statusBadge(b.status)}</td>
                        </tr>
                    `).join("")}
                </tbody>
            </table>
        </div>

        <div class="doc-card" style="margin-top:14px;">
            <div class="doc-card-head"><h4>Rolling 12-Month Return Distribution (Historical — Not Guaranteed)</h4></div>
            ${r12.windowCount === 0
                ? `<p class="doc-empty-note">At least 252 overlapping trading days are required to compute rolling 12-month windows.</p>`
                : `<div class="doc-rolling-grid">
                    <div class="doc-stat-box"><span>Latest Rolling 12M</span><strong>${fmtSigned(r12.latestPct, "%", 1)}</strong></div>
                    <div class="doc-stat-box"><span>Median Rolling 12M</span><strong>${fmtSigned(r12.medianPct, "%", 1)}</strong></div>
                    <div class="doc-stat-box"><span>Best 12M Window</span><strong style="color:#2ec282;">${fmtSigned(r12.bestPct, "%", 1)}</strong></div>
                    <div class="doc-stat-box"><span>Worst 12M Window</span><strong style="color:#e55661;">${fmtSigned(r12.worstPct, "%", 1)}</strong></div>
                    <div class="doc-stat-box"><span>Positive 12M Periods</span><strong>${r12.positiveWindowsPct}%</strong><small>${r12.windowCount} windows</small></div>
                </div>`}
        </div>
    `;
}

function renderRiskTab(report) {
    const r = report.dimensions.risk;
    const cc = r.correlationConcentration;
    return `
        <div class="doc-dim-header">
            <div>
                <h4>6. Risk &amp; Correlation Concentration Audit ${statusBadge(r.status)} ${provenancePill(r.provenance)}</h4>
                <p class="doc-dim-reason">${esc(r.reasoning)}</p>
            </div>
            <div class="doc-dim-stats">
                <div class="doc-stat-box"><span>Volatility / Downside Dev</span><strong>${r.annualizedVolatilityPct}%</strong><small>Downside: ${r.downsideDeviationPct}%</small></div>
                <div class="doc-stat-box"><span>Sharpe / Sortino</span><strong>${r.sharpeRatio} / ${r.sortinoRatio}</strong><small>SARB 7.5% Rf</small></div>
                <div class="doc-stat-box"><span>Max Drawdown</span><strong style="color:#e55661;">${r.maxDrawdownPct}%</strong><small>95% 1D VaR: ${r.var95DailyPct}%</small></div>
            </div>
        </div>

        <div class="doc-section-grid-2">
            <div class="doc-card">
                <div class="doc-card-head"><h4>Downside &amp; Tail Risk Profile</h4></div>
                <div class="doc-delta-metrics">
                    <div class="doc-delta-row"><span>Annualised Volatility</span><strong>${r.annualizedVolatilityPct}%</strong></div>
                    <div class="doc-delta-row"><span>Downside Deviation (MAR 0%)</span><strong>${r.downsideDeviationPct}%</strong></div>
                    <div class="doc-delta-row"><span>Historical Max Drawdown</span><strong style="color:#e55661;">${r.maxDrawdownPct}%</strong></div>
                    <div class="doc-delta-row"><span>95% 1-Day Value at Risk (VaR)</span><strong>${r.var95DailyPct}% (${fmtZar(r.var95DailyZar)})</strong></div>
                    <div class="doc-delta-row"><span>95% 1-Day Expected Shortfall (CVaR)</span><strong>${r.cvar95DailyPct}% (${fmtZar(r.cvar95DailyZar)})</strong></div>
                    <div class="doc-delta-row"><span>Average Pairwise Correlation</span><strong>ρ = ${cc.averagePairwiseCorrelation} (${cc.correlationRiskLevel})</strong></div>
                </div>
            </div>

            <div class="doc-card">
                <div class="doc-card-head"><h4>Pairwise Return Correlation Matrix ${provenancePill(cc.provenance)}</h4></div>
                <div style="overflow-x:auto;">
                    <table class="doc-corr-table">
                        <thead>
                            <tr>
                                <th></th>
                                ${cc.tickers.map(t => `<th>${esc(t)}</th>`).join("")}
                            </tr>
                        </thead>
                        <tbody>
                            ${cc.tickers.map((tRow, i) => `
                                <tr>
                                    <th>${esc(tRow)}</th>
                                    ${cc.tickers.map((tCol, j) => {
                                        const val = cc.matrix[i][j];
                                        return `<td style="background:${i === j ? 'rgba(255,255,255,0.06)' : correlationCellColor(val)};">${val.toFixed(2)}</td>`;
                                    }).join("")}
                                </tr>
                            `).join("")}
                        </tbody>
                    </table>
                </div>
                ${cc.highCorrelationPairs.length > 0 ? `
                    <div style="margin-top:10px;font-size:11px;color:#fbbf24;">
                        <strong>High-Correlation Pairs (&rho; &ge; 0.75):</strong>
                        ${cc.highCorrelationPairs.map(p => `${esc(p.etfA)}–${esc(p.etfB)} (${p.correlation})`).join(", ")}
                    </div>
                ` : `<div style="margin-top:10px;font-size:11px;color:#2ec282;">No ETF pairs show excessive return correlation (&rho; &ge; 0.75).</div>`}
            </div>
        </div>
    `;
}

function renderSimulationTab(report) {
    const sims = getDoctorSimulations();
    const activeSim = sims.find(s => s.simulationId === doctorUiState.activeSimulationId) || sims[0] || null;

    return `
        <div class="doc-sim-guardrail-banner">
            <i data-lucide="shield-check" style="width:18px;height:18px;color:#2ec282;flex-shrink:0;"></i>
            <div>
                <strong>Isolated Non-Destructive Simulation Sandbox:</strong>
                Applying any scenario creates a separate simulation record only. Your actual <strong>Portfolio Builder</strong> and <strong>Portfolio Tracker</strong> portfolios remain completely untouched.
            </div>
        </div>

        ${sims.length === 0 ? `
            <div class="doc-card" style="text-align:center;padding:28px;">
                <p style="margin:0 0 10px 0;font-size:13px;color:var(--text-secondary);">No separate simulations created yet.</p>
                <p style="margin:0 0 14px 0;font-size:11.5px;color:var(--text-muted);">Click <strong>"Apply to Separate Simulation"</strong> on any suggested scenario in the Overview tab to create a side-by-side non-destructive sandbox comparison.</p>
                <button type="button" class="doc-sim-apply-btn" data-jump-tab="overview">Browse Suggested Scenarios →</button>
            </div>
        ` : `
            <div class="doc-sim-list-bar">
                ${sims.map(s => `
                    <div class="doc-sim-pill ${activeSim && s.simulationId === activeSim.simulationId ? 'active' : ''}" data-select-sim="${esc(s.simulationId)}">
                        <span>${esc(s.name)}</span>
                        <small>${esc(s.basePortfolioName)}</small>
                        <button type="button" class="doc-sim-del-btn" data-delete-sim="${esc(s.simulationId)}" title="Remove simulation">&times;</button>
                    </div>
                `).join("")}
            </div>

            ${activeSim ? `
                <div class="doc-card" style="margin-top:12px;">
                    <div class="doc-scenario-head" style="margin-bottom:12px;">
                        <div>
                            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                                <span class="doc-metric-pill good">SIMULATION ONLY &bull; LIVE PORTFOLIO UNCHANGED</span>
                                <span class="doc-subtext">Base: ${esc(activeSim.basePortfolioName)} (${fmtZar(activeSim.capitalZar)})</span>
                            </div>
                            <h4 style="margin:0;font-size:15px;font-weight:800;">${esc(activeSim.name)}</h4>
                        </div>
                        <button type="button" class="doc-secondary-btn" id="btn-doc-open-whatif" data-sim-id="${esc(activeSim.simulationId)}">
                            <i data-lucide="sliders" style="width:13px;height:13px;"></i> Fine-Tune in What-If Lab
                        </button>
                    </div>
                    ${renderScenarioCardHtml(activeSim.comparison, activeSim.capitalZar)}
                </div>
            ` : ""}
        `}
    `;
}

// ─── MAIN WORKSPACE RENDERER ─────────────────────────────────────────────────

export function renderPortfolioDoctor(containerId = "xray-portfolio-doctor-container", customAllocations, options = {}) {
    const container = document.getElementById(containerId);
    if (!container) return;
    doctorUiState.lastContainerId = containerId;

    const target = resolveActiveDoctorTarget(customAllocations, options);
    const report = runComprehensivePortfolioDoctor(target.allocations, target.meta);
    doctorUiState.lastReport = report;

    const sims = getDoctorSimulations();

    const isTfsaTarget = String(report.meta?.portfolioSource || "").toLowerCase().includes("tfsa");
    const sourceSelectHtml = `
        <button type="button" id="doc-portfolio-switcher-pill" class="pcs-quick-pill active" style="--pcol:${isTfsaTarget ? '#2ec282' : '#d4a84b'};" title="Click or press Alt+P to switch active portfolio">
            <span class="pcs-qp-dot" style="background:${isTfsaTarget ? '#2ec282' : '#d4a84b'};"></span>
            <span class="pcs-qp-name">${esc(target.meta.portfolioName || "Active Portfolio")}</span>
            <span class="pcs-qp-tag">${esc(String(target.meta.portfolioSource || "STD").toUpperCase())}</span>
            <span style="font-size: 9.5px; opacity: 0.75; margin-left: 2px;">Switch Alt+P</span>
        </button>
    `;

    if (report.isEmpty) {
        container.innerHTML = `
            <div class="glass-box doc-shell">
                <div class="doc-top-bar">
                    <div>
                        <h3 style="margin:0;font-size:17px;font-weight:800;">Intelligent Portfolio Doctor</h3>
                        <span style="font-size:11.5px;color:var(--text-muted);">Select a portfolio from Builder or Tracker to run the 7-dimension diagnostic audit.</span>
                    </div>
                    ${sourceSelectHtml}
                </div>
                <p style="font-size:12.5px;color:var(--text-secondary);margin-top:14px;">No active ETF weights detected in the selected portfolio. Add ETFs in Portfolio Builder or import holdings in Portfolio Tracker.</p>
            </div>
        `;
        bindDoctorEvents(container, customAllocations, options);
        return;
    }

    const d = report.dimensions;
    const scoreColor = report.overallScore >= 80 ? "#2ec282" : (report.overallScore >= 62 ? "#fbbf24" : "#e55661");

    const tabs = [
        { id: "overview", label: "Diagnostic Report & Scenarios", icon: "sparkles" },
        { id: "concentration", label: "1. Concentration", icon: "pie-chart" },
        { id: "duplication", label: "2. Duplication", icon: "copy" },
        { id: "currency", label: "3. Currency Risk", icon: "globe" },
        { id: "cost", label: "4. Cost Analysis", icon: "coins" },
        { id: "performance", label: "5. Performance", icon: "trending-up" },
        { id: "risk", label: "6. Risk & Correlation", icon: "shield-alert" },
        { id: "simulations", label: `Simulations (${sims.length})`, icon: "flask-conical" }
    ];

    let activeBodyHtml = "";
    switch (doctorUiState.activeTab) {
        case "concentration": activeBodyHtml = renderConcentrationTab(report); break;
        case "duplication": activeBodyHtml = renderDuplicationTab(report); break;
        case "currency": activeBodyHtml = renderCurrencyTab(report); break;
        case "cost": activeBodyHtml = renderCostTab(report); break;
        case "performance": activeBodyHtml = renderPerformanceTab(report); break;
        case "risk": activeBodyHtml = renderRiskTab(report); break;
        case "simulations": activeBodyHtml = renderSimulationTab(report); break;
        default: activeBodyHtml = renderOverviewTab(report); break;
    }

    container.innerHTML = `
        <div class="glass-box doc-shell" id="intelligent-portfolio-doctor-workspace">
            <!-- Header & Portfolio Picker -->
            <div class="doc-top-bar">
                <div style="display:flex;align-items:center;gap:12px;">
                    <div class="doc-hero-icon">
                        <i data-lucide="stethoscope" style="width:22px;height:22px;"></i>
                    </div>
                    <div>
                        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                            <h3 style="margin:0;font-size:17px;font-weight:800;color:var(--text-primary);">Intelligent Portfolio Doctor</h3>
                            <span class="doc-source-badge">${esc(report.meta.portfolioSource.toUpperCase())}</span>
                            ${statusBadge(report.statusLabel)}
                        </div>
                        <span style="font-size:11.5px;color:var(--text-muted);">
                            7-Dimension Quantitative Diagnostic &amp; Non-Destructive Improvement Assistant &bull; ${report.meta.etfCount} ETFs Analysed
                        </span>
                    </div>
                </div>

                <div class="doc-controls">
                    <div class="doc-control-group">
                        <label>Active Portfolio</label>
                        ${sourceSelectHtml}
                    </div>
                    <div class="doc-control-group">
                        <label for="doc-capital-input">Capital (ZAR)</label>
                        <input id="doc-capital-input" type="number" min="1000" step="10000" value="${Math.round(report.meta.capitalZar)}" class="doc-input" />
                    </div>
                    <div class="doc-score-ring" style="border-color:${scoreColor};">
                        <strong style="color:${scoreColor};">${report.overallScore}</strong>
                        <span>/100</span>
                    </div>
                </div>
            </div>

            <!-- 7-Dimension KPI Strip -->
            <div class="doc-kpi-strip">
                <div class="doc-kpi" data-jump-tab="concentration">
                    <span>Eff. Holdings</span>
                    <strong>${d.concentration.effectiveUnderlyingHoldings}</strong>
                    <small>Top ETF: ${d.concentration.etfWeights[0]?.ticker} (${d.concentration.etfWeights[0]?.weightPct}%)</small>
                </div>
                <div class="doc-kpi" data-jump-tab="duplication">
                    <span>Duplication</span>
                    <strong style="color:${d.duplication.effectiveDuplicatedPct >= 25 ? '#e55661' : '#2ec282'};">${d.duplication.effectiveDuplicatedPct}%</strong>
                    <small>${d.duplication.duplicatedCompanies.length} shared companies</small>
                </div>
                <div class="doc-kpi" data-jump-tab="currency">
                    <span>Direct / Indirect FX</span>
                    <strong>${d.currency.directOffshoreFxPct}% / ${d.currency.indirectZarRandHedgePct}%</strong>
                    <small>Direct ZAR: ${d.currency.directZarPct}%</small>
                </div>
                <div class="doc-kpi" data-jump-tab="cost">
                    <span>Weighted TER</span>
                    <strong>${d.cost.weightedTerPct.toFixed(2)}%</strong>
                    <small>${fmtZar(d.cost.annualCostZar)}/yr</small>
                </div>
                <div class="doc-kpi" data-jump-tab="performance">
                    <span>Hist. CAGR</span>
                    <strong>${d.performance.portfolioHistorical.cagrPct}%</strong>
                    <small>${d.performance.consistentlyUnderperforming.length} laggard(s)</small>
                </div>
                <div class="doc-kpi" data-jump-tab="risk">
                    <span>Sharpe / Sortino</span>
                    <strong>${d.risk.sharpeRatio} / ${d.risk.sortinoRatio}</strong>
                    <small>Max DD: ${d.risk.maxDrawdownPct}%</small>
                </div>
                <div class="doc-kpi" data-jump-tab="risk">
                    <span>Avg Correlation</span>
                    <strong>&rho; = ${d.risk.correlationConcentration.averagePairwiseCorrelation}</strong>
                    <small>Vol: ${d.risk.annualizedVolatilityPct}%</small>
                </div>
            </div>

            <!-- Dimension Navigation Tabs -->
            <div class="doc-tabs" role="tablist">
                ${tabs.map(t => `
                    <button type="button" class="doc-tab-btn ${doctorUiState.activeTab === t.id ? 'active' : ''}" data-doc-tab="${t.id}" role="tab" aria-selected="${doctorUiState.activeTab === t.id}">
                        <i data-lucide="${t.icon}" style="width:13px;height:13px;"></i> ${esc(t.label)}
                    </button>
                `).join("")}
            </div>

            <!-- Active Tab Body -->
            <div class="doc-tab-body">
                ${activeBodyHtml}
            </div>

            <!-- Mandatory FAIS & Non-Guarantee Statutory Notice -->
            <div class="doc-statutory-footer">
                <i data-lucide="shield-alert" style="width:15px;height:15px;color:#f59e0b;flex-shrink:0;"></i>
                <span><strong>Analytical &amp; Regulatory Disclosure:</strong> ${esc(DOCTOR_REGULATORY_DISCLAIMER)}</span>
            </div>
        </div>
    `;

    bindDoctorEvents(container, customAllocations, options);
    if (typeof window !== "undefined" && window.lucide && window.lucide.createIcons) {
        window.lucide.createIcons();
    }
}

function bindDoctorEvents(container, customAllocations, options) {
    const rerender = () => renderPortfolioDoctor(doctorUiState.lastContainerId, customAllocations, options);

    const switchPill = container.querySelector("#doc-portfolio-switcher-pill");
    if (switchPill) {
        switchPill.addEventListener("click", () => {
            doctorUiState.overrideAllocations = null;
            doctorUiState.selectedPortfolioId = null;
            if (typeof window !== "undefined" && typeof window.openPortfolioSwitcherModal === "function") {
                window.openPortfolioSwitcherModal("all");
            }
        });
    }

    const capInput = container.querySelector("#doc-capital-input");
    if (capInput) {
        capInput.addEventListener("change", (e) => {
            const val = Number(e.target.value);
            if (Number.isFinite(val) && val >= 1000) {
                doctorUiState.capitalZar = val;
                rerender();
            }
        });
    }

    container.querySelectorAll("[data-doc-tab]").forEach(btn => {
        btn.addEventListener("click", () => {
            doctorUiState.activeTab = btn.getAttribute("data-doc-tab");
            rerender();
        });
    });

    container.querySelectorAll("[data-jump-tab]").forEach(el => {
        el.addEventListener("click", () => {
            doctorUiState.activeTab = el.getAttribute("data-jump-tab");
            rerender();
        });
    });

    container.querySelectorAll(".doc-sim-apply-btn[data-scenario-id]").forEach(btn => {
        btn.addEventListener("click", () => {
            const scId = btn.getAttribute("data-scenario-id");
            const report = doctorUiState.lastReport;
            if (!report || !report.dimensions) return;
            const scenario = report.dimensions.recommendations.scenarios.find(s => s.id === scId);
            if (!scenario) return;

            const sim = createDoctorSimulation(report.allocations, scenario.proposedAllocation, {
                scenarioId: scenario.id,
                name: scenario.title,
                category: scenario.category,
                tagline: scenario.tagline,
                reasoning: scenario.reasoning,
                basePortfolioId: report.meta.portfolioId,
                basePortfolioName: report.meta.portfolioName,
                basePortfolioSource: report.meta.portfolioSource,
                capitalZar: report.meta.capitalZar
            });
            doctorUiState.activeSimulationId = sim.simulationId;
            doctorUiState.activeTab = "simulations";
            rerender();
        });
    });

    container.querySelectorAll("[data-select-sim]").forEach(pill => {
        pill.addEventListener("click", (e) => {
            if (e.target.closest("[data-delete-sim]")) return;
            doctorUiState.activeSimulationId = pill.getAttribute("data-select-sim");
            rerender();
        });
    });

    container.querySelectorAll("[data-delete-sim]").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const sid = btn.getAttribute("data-delete-sim");
            deleteDoctorSimulation(sid);
            if (doctorUiState.activeSimulationId === sid) doctorUiState.activeSimulationId = null;
            rerender();
        });
    });

    const openWhatIfBtn = container.querySelector("#btn-doc-open-whatif");
    if (openWhatIfBtn) {
        openWhatIfBtn.addEventListener("click", () => {
            const sid = openWhatIfBtn.getAttribute("data-sim-id");
            const sim = getDoctorSimulations().find(s => s.simulationId === sid);
            if (sim && typeof window !== "undefined" && typeof window.openWhatIfLabModal === "function") {
                window.openWhatIfLabModal(sim.proposedAllocation);
            }
        });
    }
}

/**
 * Navigates to the Intelligent Portfolio Doctor inside Portfolio Intelligence
 * pre-loaded with a specific portfolio from Builder, Tracker, or Command Centre.
 */
export function launchPortfolioDoctorForPortfolio(allocations, meta = {}) {
    if (typeof sessionStorage !== "undefined" && allocations && Object.keys(allocations).length > 0) {
        try {
            sessionStorage.setItem("jse_portfolio_doctor_handoff", JSON.stringify({
                allocations,
                portfolioId: meta.portfolioId || "handoff",
                portfolioName: meta.portfolioName || "Selected Portfolio",
                portfolioSource: meta.portfolioSource || "builder",
                capitalZar: Number(meta.capitalZar) || 250000
            }));
        } catch (_) {}
    }
    doctorUiState.activeTab = "overview";
    if (typeof window !== "undefined") {
        if (typeof window.closeCommandGlobalModal === "function") window.closeCommandGlobalModal();
        if (typeof window.activateTabAndPanel === "function") {
            window.activateTabAndPanel("xray");
            setTimeout(() => {
                const el = document.getElementById("xray-portfolio-doctor-container");
                if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
            }, 180);
        } else {
            window.location.href = "xray.html?focus=doctor";
        }
    }
}

/**
 * Upgraded Command Centre modal HTML — presents the 7-dimension diagnostic summary,
 * top scenarios, and direct launcher to the full Portfolio Doctor & Simulation Sandbox.
 */
export function renderPortfolioDoctorModalHtml(customAllocations, options = {}) {
    const allocations = customAllocations || (state && state.customAllocations) || {};
    const report = runComprehensivePortfolioDoctor(allocations, options);

    if (report.isEmpty) {
        return `<div style="padding:14px;font-size:12px;color:var(--text-secondary);">No active ETF holdings found to diagnose. Add ETFs in Portfolio Builder or Portfolio Tracker first.</div>`;
    }

    const d = report.dimensions;
    const rec = d.recommendations;
    const findings = report.findings || [];
    const topScenario = rec.scenarios[0];

    return `
        <div style="padding:4px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
                <div>
                    <strong style="font-size:13.5px;color:var(--text-primary);">${esc(report.meta.portfolioName)}</strong>
                    <div style="font-size:11px;color:var(--text-muted);">7-Dimension Quantitative Audit &bull; ${report.meta.etfCount} ETFs &bull; Capital Basis ${fmtZar(report.meta.capitalZar)}</div>
                </div>
                <div style="display:flex;align-items:center;gap:8px;">
                    ${statusBadge(`Score ${report.overallScore}/100 · ${report.statusLabel}`)}
                </div>
            </div>

            <!-- 7-Dimension Quick Metrics -->
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:14px;">
                <div style="background:rgba(0,0,0,0.22);padding:8px 10px;border-radius:6px;border:1px solid var(--border-color);">
                    <div style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Eff. Holdings</div>
                    <strong style="font-size:14px;color:var(--accent);">${d.concentration.effectiveUnderlyingHoldings}</strong>
                </div>
                <div style="background:rgba(0,0,0,0.22);padding:8px 10px;border-radius:6px;border:1px solid var(--border-color);">
                    <div style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Duplication</div>
                    <strong style="font-size:14px;color:${d.duplication.effectiveDuplicatedPct >= 25 ? '#e55661' : '#2ec282'};">${d.duplication.effectiveDuplicatedPct}%</strong>
                </div>
                <div style="background:rgba(0,0,0,0.22);padding:8px 10px;border-radius:6px;border:1px solid var(--border-color);">
                    <div style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Direct FX / ZAR</div>
                    <strong style="font-size:14px;">${d.currency.directOffshoreFxPct}% / ${d.currency.directZarPct}%</strong>
                </div>
                <div style="background:rgba(0,0,0,0.22);padding:8px 10px;border-radius:6px;border:1px solid var(--border-color);">
                    <div style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Weighted TER</div>
                    <strong style="font-size:14px;">${d.cost.weightedTerPct.toFixed(2)}%</strong>
                </div>
                <div style="background:rgba(0,0,0,0.22);padding:8px 10px;border-radius:6px;border:1px solid var(--border-color);">
                    <div style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Sharpe / Sortino</div>
                    <strong style="font-size:14px;">${d.risk.sharpeRatio} / ${d.risk.sortinoRatio}</strong>
                </div>
                <div style="background:rgba(0,0,0,0.22);padding:8px 10px;border-radius:6px;border:1px solid var(--border-color);">
                    <div style="font-size:9.5px;color:var(--text-muted);text-transform:uppercase;">Max Drawdown</div>
                    <strong style="font-size:14px;color:#e55661;">${d.risk.maxDrawdownPct}%</strong>
                </div>
            </div>

            <!-- Key 4-Quadrant Findings -->
            <div style="display:flex;flex-direction:column;gap:10px;max-height:46vh;overflow-y:auto;padding-right:4px;">
                ${findings.map((f, i) => {
                    const sev = DOCTOR_SEVERITY[f.severity] || DOCTOR_SEVERITY.LOW;
                    return `
                        <div style="background:rgba(255,255,255,0.02);border:1px solid ${sev.border};border-radius:8px;padding:12px;">
                            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:8px;">
                                <span style="font-size:10px;font-weight:800;color:${sev.color};background:${sev.bg};padding:2px 8px;border-radius:50px;border:1px solid ${sev.border};">${sev.label} &bull; ${esc(f.category)}</span>
                                <span style="font-size:10px;color:var(--text-muted);font-family:monospace;">#${i + 1}</span>
                            </div>
                            <strong style="font-size:12px;color:var(--text-primary);display:block;margin-bottom:4px;">${esc(f.finding)}</strong>
                            <p style="font-size:11px;color:var(--text-secondary);margin:0 0 4px 0;"><strong>Evidence:</strong> ${esc(f.evidence)}</p>
                            <p style="font-size:11px;color:var(--text-muted);margin:0;"><strong>Reasoning:</strong> ${esc(f.whyItMatters)}</p>
                        </div>
                    `;
                }).join("")}

                ${topScenario ? `
                    <div style="background:rgba(212, 168, 75,0.05);border:1px solid rgba(212, 168, 75,0.28);border-radius:8px;padding:12px;">
                        <div style="font-size:10px;font-weight:800;color:var(--accent);text-transform:uppercase;margin-bottom:4px;">Top Improvement Scenario (Non-Destructive Simulation Available)</div>
                        <strong style="font-size:12.5px;color:var(--text-primary);">${esc(topScenario.title)}</strong>
                        <p style="font-size:11px;color:var(--text-secondary);margin:4px 0;">${esc(topScenario.reasoning)}</p>
                        <div style="font-size:11px;color:var(--text-secondary);">
                            TER: <strong>${topScenario.terComparison.existingTerPct}% → ${topScenario.terComparison.proposedTerPct}%</strong> &bull;
                            Hist. Vol: <strong>${topScenario.historicalRiskReturnComparison.existingVolPct}% → ${topScenario.historicalRiskReturnComparison.proposedVolPct}%</strong> &bull;
                            Top Stock: <strong>${topScenario.companyExposureChange.existingTopCompanyPct}% → ${topScenario.companyExposureChange.proposedTopCompanyPct}%</strong>
                        </div>
                    </div>
                ` : ""}
            </div>

            <div style="margin-top:14px;padding-top:10px;border-top:1px solid var(--border-color);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
                <div style="font-size:10px;color:var(--text-muted);max-width:440px;line-height:1.35;">
                    <strong>FAIS Notice:</strong> Analytical diagnostics &amp; historical backtests only — not guaranteed returns or regulated financial advice.
                </div>
                <button type="button" onclick="window.launchPortfolioDoctorFromModal && window.launchPortfolioDoctorFromModal()" style="background:rgba(212, 168, 75,0.14);border:1px solid rgba(212, 168, 75,0.38);color:var(--accent);font-size:11.5px;font-weight:800;padding:6px 12px;border-radius:6px;cursor:pointer;">
                    Open Full 7-Dimension Portfolio Doctor &amp; Simulator →
                </button>
            </div>
        </div>
    `;
}

// Keep Portfolio Doctor automatically synced when user switches portfolios via Alt+P switcher
if (typeof subscribe === "function") {
    try {
        subscribe("activeUserPortfolio", () => {
            doctorUiState.overrideAllocations = null;
            doctorUiState.selectedPortfolioId = null;
            if (typeof document !== "undefined" && document.getElementById(doctorUiState.lastContainerId)) {
                renderPortfolioDoctor(doctorUiState.lastContainerId);
            }
        });
    } catch (_) {}
}

// Global window registration
if (typeof window !== "undefined") {
    window.diagnosePortfolio = diagnosePortfolio;
    window.runComprehensivePortfolioDoctor = runComprehensivePortfolioDoctor;
    window.renderPortfolioDoctor = renderPortfolioDoctor;
    window.renderPortfolioDoctorModalHtml = renderPortfolioDoctorModalHtml;
    window.launchPortfolioDoctorForPortfolio = launchPortfolioDoctorForPortfolio;
    window.launchPortfolioDoctorFromModal = function() {
        const last = doctorUiState.lastReport;
        launchPortfolioDoctorForPortfolio(
            window.__lastModalDoctorAllocations || last?.allocations || state?.customAllocations || {},
            window.__lastModalDoctorMeta || { portfolioName: "Active Portfolio", portfolioSource: "builder" }
        );
    };
}
